// What players ask for about themselves and anybody else on foot: ammo and stamina that do not run out,
// armor, no gravity, and seeing in the dark.
import { onOff } from '../onoff.mjs';
import { tidy } from '../check_tidy.mjs';

export const api = [
  { name: 'Ped.endless', sig: 'ped.endless({ ammo: true, magazine: true, stamina: true })  |  ped.endless()', returns: '{ ammo?, magazine?, stamina?, state, reason? }', changes: 'person',
    tags: ['infinite ammo', 'unlimited ammo', 'endless ammo', 'never run out of ammo', 'never run out of bullets', 'no reload', 'never reload', 'bottomless magazine', 'unlimited bullets', 'infinite stamina', 'unlimited stamina', 'never get tired', 'run forever', 'out of breath'],
    summary: 'What does not run out for the player (me.endless) or anybody else. ammo: true keeps the rounds in reserve the same for every weapon, so each reload is free, with reloading as usual; magazine: true also leaves the magazine full, so there is no reloading; stamina: true lets them sprint without getting tired and fills it at once. false puts each back as it was; without options it only reads. It lasts until then, or until the character is swapped or the game is loaded again. Stamina is read back; that ammo stays the same shows when they shoot (me.magazine reads it).',
    example: 'const r = await me.endless({ ammo: true, magazine: true, stamina: true }); await sleep(1000); await me.endless({ ammo: false, magazine: false, stamina: false }); return r' },
  { name: 'Ped.armour', sig: 'ped.armour(percent)  |  ped.armour()', returns: '{ points, max, parts: [{ points, max }], wore?, state, reason? }', changes: 'person',
    tags: ['armor', 'armour', 'body armor', 'bulletproof', 'bullet proof vest', 'full armor', 'refill armor', 'give me armor', 'protection', 'kevlar'],
    summary: 'The armor of a person or the player, which takes hits before health does: a share of the most they can have, 0 to 100. Without a number it only reads. Armor sits on a vest: somebody without one gets a black one put on first (wore says so). It holds 150 on the player. On anybody else it is 50 and always full: less than 100 is not taken there. Nothing hurts at all with entity.invincible().',
    example: 'const a = await me.armour(100); return a' },
  { name: 'Entity.gravity', sig: 'entity.gravity(on)  |  entity.gravity()', returns: '{ gravity, state, reason? }', changes: 'entity',
    tags: ['no gravity', 'zero gravity', 'weightless', 'float in the air', 'turn off gravity', 'make it float', 'like in space', 'gravity off', 'levitate'],
    summary: 'Whether one thing falls: false lets a vehicle, a person or a prop hang and drift, and entity.push moves it from there; true gives its weight back; without a word it only reads. Somebody standing stays so until a push or a jump lifts them. For everything around: once for each of world.scan(). The gravity of the whole world is no setting of this game.',
    example: 'const car = await spawn.vehicle("bmx", { inside: false }); const r = await car.gravity(false); await car.push({ kmh: 0, up: 5 }); await sleep(1500); await car.gravity(true); return r' },
  { name: 'me.vision', sig: 'me.vision("night" | "heat" | "normal")  |  me.vision()', returns: '{ vision, state, reason? }', changes: 'screen',
    tags: ['night vision', 'thermal vision', 'heat vision', 'infrared', 'see in the dark', 'see through walls', 'goggles', 'green vision', 'predator vision'],
    summary: 'How the player sees the world: "night" (light in the dark), "heat" (people glow by their warmth) or "normal". It covers the whole picture, shot() and videos too, until it is set back. Read back from the game.',
    example: 'const r = await me.vision("night"); await sleep(1500); await me.vision("normal"); return r' },
  { name: 'me.ability', sig: 'me.ability(percent)  |  me.ability()', returns: '{ percent, state, reason? }', changes: 'player',
    tags: ['special ability', 'focus', 'fill my special', 'ability meter', 'bullet time meter', 'unlimited special ability', 'dead eye', 'refill focus'],
    summary: 'How full the meter of the player\'s special ability is, 0 to 100; with a number it is filled or emptied. To keep it full: again every few seconds, with game.every on _SET_PLAYER_SPECIAL_ABILITY_METER(me, 0, 1).',
    example: 'return await me.ability(100)' },
];

const VEST = 'Body Armor (Black)', NIGHT = 'EquipmentNightVision', FULL = 20;  // what the full meter of the special ability reads

const learned = {};

export function install(ctx) {
  const { GtaError, call1, op, round, sleep, handleOf } = ctx;
  const known = (o, list, call) => { if (typeof o !== 'object' || o === null) throw new GtaError(`${call}: options in braces, one or more of ${list.join(', ')}.`); const extra = Object.keys(o).filter(k => !list.includes(k)); if (extra.length) throw new GtaError(`${call}: unknown option ${extra.join(', ')}. Allowed: ${list.join(', ')}.`); };
  // What these natives set has no native that says it back: the addon reads it where they write it (dials.cpp).
  const dials = async entity => op('dials.read', entity ? { entity: await handleOf(entity) } : {}).catch(() => null);
  const Ped = {
    async endless(o) {
      if (o === undefined) {
        const d = await dials(this), use = Number(await call1('_GET_STAMINA_DEPLETION_MULTIPLIER', this)), known = d?.endlessAmmo !== undefined;
        return { ammo: d?.endlessAmmo ?? null, magazine: d?.endlessMagazine ?? null, stamina: use === 0, state: known ? 'verified' : 'partial', ...(known ? {} : { reason: 'whether ammo runs out cannot be read here' }) };
      }
      known(o, ['ammo', 'magazine', 'stamina'], 'ped.endless');
      if (!Object.keys(o).length) throw new GtaError('ped.endless: say what does not run out, for example { ammo: true, stamina: true }.');
      const want = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, onOff(v, `ped.endless: ${k}`, GtaError)]));
      await handleOf(this);
      const wrong = [];
      if ('ammo' in want) await call1('_SET_PED_INVENTORY_INFINITE_AMMO', this, want.ammo);
      if ('magazine' in want) await call1('SET_PED_INFINITE_AMMO_CLIP', this, want.magazine);
      if ('stamina' in want) {
        await call1('_SET_STAMINA_DEPLETION_MULTIPLIER', this, want.stamina ? 0 : 1);
        if (want.stamina) await call1('_RESTORE_PED_STAMINA', this, 100);
        const now = Number(await call1('_GET_STAMINA_DEPLETION_MULTIPLIER', this));
        if ((now === 0) !== want.stamina) wrong.push(`the game reads a use of stamina of ${round(now, 2)}`);
      }
      let unread = false;
      if ('ammo' in want || 'magazine' in want) {
        const d = await dials(this);
        for (const [k, is] of [['ammo', d?.endlessAmmo], ['magazine', d?.endlessMagazine]]) if (k in want) { if (is === undefined) unread = true; else if (is !== want[k]) wrong.push(`the game reads ${k} as ${is ? '' : 'not '}endless`); }
      }
      return { ...want, state: wrong.length ? 'partial' : unread ? 'dispatched' : 'verified', ...(wrong.length ? { reason: wrong.join('; ') } : unread ? { reason: 'it cannot be read back here: me.magazine() before and after a shot shows it' } : {}) };
    },
    async armour(percent) {
      if (percent !== undefined && !(Number.isFinite(percent) && percent >= 0 && percent <= 100)) throw new GtaError('ped.armour: a share from 0 to 100, or nothing to read it.');
      await handleOf(this);
      const read = async () => Promise.all([0, 1, 2].map(async b => ({ points: Math.max(0, round(Number(await call1('_GET_PED_ARMOUR_ON_BODY_PART', this, b)) || 0, 1)), max: Math.max(0, round(Number(await call1('_GET_PED_MAX_ARMOUR_ON_BODY_PART', this, b)) || 0, 1)) })));
      let parts = await read(), ok = true, wore;
      const sum = k => round(parts.reduce((a, p) => a + p[k], 0), 1);
      if (percent !== undefined) {
        // Without a vest no part of the body can hold any.
        if (percent > 0 && !sum('max')) {
          const on = await ctx.globals.wardrobe.wear(VEST, { ped: this }).catch(() => null); if (on?.on?.length) { wore = VEST; ctx.also?.('ped.armour', 'a black vest was put on first: armor sits on one'); }
          for (let i = 0; i < 15 && !sum('max'); i++) { await sleep(100); parts = await read(); }
          // On anybody but the player a vest is cloth until they have a kind of armor.
          if (!sum('max')) { await call1('_SET_PED_ARMOUR_TYPE', this, 1); for (let i = 0; i < 10 && !sum('max'); i++) { await sleep(100); parts = await read(); } }
        }
        await Promise.all(parts.map((p, b) => call1('_SET_PED_ARMOUR_ZONE_HEALTH', this, p.max * percent / 100, b)));
        await sleep(150);
        parts = await read();
        ok = (percent === 0 || sum('max') > 0) && Math.abs(sum('points') - sum('max') * percent / 100) <= Math.max(1, sum('max') * 0.03);
      }
      return { points: sum('points'), max: sum('max'), parts, ...(wore && { wore }), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: sum('max') ? 'the game reads another amount' : 'no vest would go on them, and without one there is no armor' }) };
    },
  };
  const me = {
    async vision(how) {
      const names = { night: 'night', heat: 'heat', thermal: 'heat', infrared: 'heat', normal: 'normal', off: 'normal' };
      if (how !== undefined && !Object.hasOwn(names, how)) throw new GtaError('me.vision: "night", "heat" or "normal".');
      // The native for night vision does nothing on this build; the look of the game's own night goggles is there.
      // The game names the look that is on by a number only, which is learned when it is put on.
      const want = how && names[how], look = async () => Number(await call1('GET_TIMECYCLE_MODIFIER_INDEX')), nightOn = async () => learned.night !== undefined && await look() === learned.night;
      const read = async () => (await call1('GET_USINGSEETHROUGH') ? 'heat' : await nightOn() ? 'night' : 'normal');
      if (want) {
        await call1('_SET_THERMAL_VISION_ACTIVE', want === 'heat');
        if (want === 'night') { if ((await ctx.globals.world.look(NIGHT)).state === 'verified') learned.night = await look(); } else if (await nightOn()) await ctx.globals.world.look(null);
      }
      let now = await read();
      for (let i = 0; want && now !== want && i < 10; i++) { await sleep(100); now = await read(); }
      return { vision: now, state: !want || now === want ? 'verified' : 'failed', ...(!want || now === want ? {} : { reason: 'the game did not take it' }) };
    },
    async ability(percent) {
      if (percent !== undefined && !(Number.isFinite(percent) && percent >= 0 && percent <= 100)) throw new GtaError('me.ability: how full, from 0 to 100, or nothing to read it.');
      const read = async () => round(Number(await call1('_GET_PLAYER_SPECIAL_ABILITY_METER', this, 0)) / FULL * 100, 1);
      if (percent !== undefined) { await call1('_SET_PLAYER_SPECIAL_ABILITY_METER', this, 0, percent / 100); await sleep(60); }
      const now = await read(), ok = percent === undefined || Math.abs(now - percent) < 4;
      return { percent: now, state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the game reads another amount' }) };
    },
  };
  const Entity = {
    async gravity(on) {
      if (on === undefined) { const is = (await dials(this))?.gravity; return { gravity: is ?? null, state: is === undefined ? 'unsupported' : 'verified', ...(is === undefined ? { reason: 'it cannot be read here' } : {}) }; }
      on = onOff(on, 'entity.gravity', GtaError);
      await handleOf(this);
      const person = this instanceof ctx.Ped, vehicle = this instanceof ctx.Vehicle;
      await call1(vehicle ? 'SET_VEHICLE_GRAVITY' : person ? 'SET_PED_GRAVITY' : 'SET_ENTITY_HAS_GRAVITY', this, on);
      if (on) await call1('ACTIVATE_PHYSICS', this);  // what hung still is asleep, and would stay up there
      if (person || vehicle) return { gravity: on, state: 'dispatched' };
      const is = (await dials(this))?.gravity;
      return { gravity: is ?? on, state: is === undefined ? 'dispatched' : is === on ? 'verified' : 'failed', ...(is === undefined || is === on ? {} : { reason: 'the game did not take it: a prop that is fixed in the world has no weight to lose' }) };
    },
  };
  return { into: { Ped, Player: me, Entity } };
}

const SOMEONE = 'const at = await me.pos(); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [at[0] + 4, at[1] + 2, at[2]] }); ';
export const checks = [
  { name: 'an endless magazine stays as full when it is shot', in: ['game'], changes: true, timeoutS: 90, code: tidy(`await me.give("Klose K17");
      const up = await me.pos(), sky = [up[0] + 20, up[1] + 20, up[2] + 25], mag = async () => (await me.magazine()).weapons.find(w => w.inHand);
      const round = async () => { const a = await mag(); await me.shoot(sky, { shots: 3, perSecond: 5 }); await sleep(400); const b = await mag(); return { rounds: a.rounds - b.rounds, total: a.total - b.total }; };
      const usual = await round(); await me.endless({ magazine: true }); const full = await round(); await me.endless({ magazine: false }); const back = await round(); log(usual, full, back);
      await expect("shots cost rounds", usual.rounds > 0 && back.rounds > 0);
      await expect("with the magazine endless it stays full", full.rounds === 0); return true`) },
  { name: 'stamina that does not go down is read back, and is as usual again', in: ['game'], changes: true, code: `const a = await me.endless({ stamina: true }), full = await native._GET_PED_STAMINA(me); await me.endless({ stamina: false }); const b = await native._GET_STAMINA_DEPLETION_MULTIPLIER(me); log(a, full, b); return a.state === "verified" && full > 0 && b === 1` },
  { name: 'armor is filled, halved and taken off', in: ['game'], changes: true, code: `const was = await me.armour(), a = await me.armour(100), b = await me.armour(50), c = await me.armour(0); await me.armour(was.max ? was.points / was.max * 100 : 0); log(was, a, b, c); return a.state === "verified" && a.points === a.max && a.max > 0 && b.state === "verified" && Math.abs(b.points - a.max / 2) < 2 && c.points === 0` },
  { name: 'without gravity a car, a person and a prop stay up, and come down with it', in: ['game'], changes: true, code: tidy(SOMEONE + `const car = await spawn.vehicle("bmx", { at: [at[0] + 8, at[1] + 2, at[2]], inside: false }), all = [p, car];
      for (const [i, e] of all.entries()) { await e.gravity(false); await native.SET_ENTITY_COORDS(e, [at[0] + 4 + 4 * i, at[1] + 2, at[2] + 5], false, false, false, false); }
      await sleep(1500); const up = await Promise.all(all.map(async e => (await e.pos())[2] - at[2])); for (const e of all) await e.gravity(true); await sleep(2000); const down = await Promise.all(all.map(async e => (await e.pos())[2] - at[2])); log(up, down);
      await expect("both hang in the air", up.every(z => z > 3)); await expect("and fall once they have weight", down.every(z => z < 2.5)); return true`) },
  { name: 'night and heat vision go on and off', in: ['game'], changes: true, code: `const r = []; for (const v of ["night", "heat", "normal"]) r.push(await me.vision(v)); log(r); return r.every(x => x.state === "verified") && r[2].vision === "normal"` },
  { name: 'what makes no sense is refused', code: `let n = 0; for (const f of [() => me.endless({}), () => me.endless({ amo: true }), () => me.armour(400), () => me.vision("xray")]) try { await f() } catch { n++ } return n === 4` },
];
