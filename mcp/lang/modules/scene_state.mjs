// Scene state: the weather by name, and a snapshot of what a scene usually disturbs that can honestly be put back
// (clock, weather, the player's place and health, the wanted level). What cannot be put back (wrecked cars, dead
// peds, fires and scorch marks, where traffic went) is counted and said, never pretended.
//
// Natives, as this build's scripts call them: SET_WEATHER_TYPE(hash, true, true, transition, transitionSeconds,
// false, true) (28 calls with (hash, true, true, false, 0.0f, false, true) for an instant change; a transition passes
// true and its seconds); GET_PREV_WEATHER_TYPE_HASH_NAME is the weather shown, GET_NEXT_... the one it is moving to;
// CLEAR_OVERRIDE_WEATHER and CLEAR_WEATHER_TYPE_PERSIST undo a mission's hold on the weather.
import { onOff } from '../onoff.mjs';
import { joaat } from '../../natives.mjs';
import { sceneBook } from '../scene_book.mjs';

// The base weathers, for when the knowledge base is not there; the full list (168, with the game's "am_*" variants)
// comes from facts ("weather" kind).
export const BASE_WEATHER = Object.freeze(['HIGHPRESSURE', 'SUNNY', 'MISTY', 'FOG', 'CLOUDS', 'OVERCAST', 'OVERCASTDARK', 'DRIZZLE', 'RAIN', 'THUNDER', 'THUNDERSTORM', 'HURRICANE', 'SHOWER', 'HAIL', 'SANDSTORM']);
const BASE = BASE_WEATHER;
const NEARBY_M = 120;
// A hash as the getters return it: a number, or a sign-extended 64-bit hex string ("0xFFFFFFFFFA4D667F").
const u32 = v => (typeof v === 'string' && /^-?0x/i.test(v) ? Number(BigInt.asUintN(32, BigInt(v))) : Number(v) >>> 0);
// The game shows its own variant of a base weather (asked THUNDER, it shows AM_THUNDER_STORM; SUNNY gives AM_SUNNY,
// or AM_SUNNY_W in another season). Exact variant requests stay exact. A substring is not evidence:
// e.g. OVERCASTDARK is a separate base weather, not a readback of OVERCAST.
export function sameWeather(asked, shown) {
  if (asked === shown) return true;
  if (!BASE.includes(asked) || !shown?.startsWith('AM_')) return false;
  const variant = shown.slice(3).replace(/_W$/, '').replace(/_/g, '');
  return variant === asked || (asked === 'THUNDER' && variant === 'THUNDERSTORM');
}

export const api = [
  {
    name: 'scene.keep',
    sig: 'await scene.keep(name, { around } = {})  |  scene.back(name, { added = "remove" } = {})',
    returns: '{ scene, people, vehicles, things, jobs, effects, camera, replaced, ms, state, notRead? }  |  { scene, same?, asItself?, madeAnew?, removed?, addedStays?, world?, left?, cannot?, before, ms, state, reason? }',
    tags: ['try again', 'another take', 'retry', 'reset the scene', 'put the scene back', 'as it was', 'save the scene', 'checkpoint', 'start over', 'rewind', 'undo everything', 'scene state', 'same again', 'after a restart', 'back to before', 'save this scene'],
    required: ['state'], changes: 'back: everything in the scene',
    summary:
      'Keeps the whole scene under a name, and puts exactly it back, as often as wanted: await scene.keep("before the crash"), try something, await scene.back("before the crash"), try again. ' +
      'The scene is everything Auteur made or a script named, the player and the car they sit in, the camera, clock and weather, wanted level, speed of time, the look of the picture, running jobs, lasting effects, a timeline of this session, and the values in state. around: metres; also the passers-by and cars within that distance. ' +
      'People come back with place, clothes, mood, condition, walk, seat, weapons and rounds, health, settings, side and what they did (a clip goes on from the same moment); vehicles with place, speed, paint, parts, damage, doors, windows, lights, engine, dirt, handling; things with place, size, materials and what they hang on. ' +
      'back touches only what differs, so a small change is quick. asItself: changed and put right, the same handle. madeAnew: gone (deleted, or the game was restarted) and made again, an equal one with the same name but a new handle: use entity("name"). removed: made since then (added: "keep" leaves it; what another client made always stays). ' +
      'left: what is not as it was, and why; state is verified only when everything was read back as it was. cannot: what no call can put back (the dents a car had when it was kept, once it was repaired or made anew). Just before it changes anything, back keeps what stands then as "before the last back", so scene.back("before the last back") undoes it. ' +
      'It is a file: it works in a later session and after a restart of the game. Not put back: dents, blood and marks on the ground, how far they were in a task without a clip (they start it again), traffic and passers-by unless around was given.',
    example: 'await scene.keep("before the crash"); const [car] = await world.find({ kind: "vehicle", limit: 1 }); if (car) await car.push({ forward: 20 }); await sleep(3000); const r = await scene.back("before the crash"); return [r.state, r.asItself, r.left]',
  },
  {
    name: 'scene.changes',
    sig: 'await scene.changes(name)  |  scene.kept()  |  scene.forget(name)',
    returns: '{ scene, same, changed?: { who: what }, added?, world?, cannot?, ms, state }  |  [{ scene, keptAt, people, vehicles, things, thisSession }]  |  { forgotten, left, state }',
    tags: ['what changed', 'difference', 'compare the scene', 'is it still the same', 'kept scenes', 'saved scenes', 'list scenes', 'forget a scene', 'delete a kept scene'],
    required: ['state'],
    summary: 'changes: what is different now from the scene kept under that name, without touching anything: who moved, changed clothes, was damaged or is gone, what was added, and what of clock, weather, camera, jobs and the rest. kept: the scenes there are, newest first. forget: drops one; nothing in the world changes.',
    example: 'await scene.keep("start"); await game.setClock(3, 0); const c = await scene.changes("start"); await scene.back("start"); return [c.world, await scene.kept()]',
  },
  {
    name: 'game.weather',
    knows: [{ name: "a held weather can let go", with: ['film.take', 'film.shoot'], when: "together weather 'keep|'stay|'hold|'always|until|long",
      say: 'The game changes the weather by itself, and a held one (freeze: true) is not held for certain: now and then it is let go after some 30 seconds, cause unknown. For longer than that read game.weather().frozen on the way, for instance from a routine, and set it again when it is false.' }],
    sig: 'await game.weather() | await game.weather(name, { transitionS = 0, freeze? })',
    returns: '{ name, hash, next, nextHash, transitioning, frozen?, state } (reading) | { name, hash, asked, transitionS, shown, next, frozen, state: "verified" | "dispatched" | "partial", holds?, note? } (setting)',
    tags: ['weather', 'set weather', 'storm', 'thunder', 'rain', 'fog', 'sunny', 'clear sky', 'hurricane', 'sandstorm', 'change the weather', 'what weather'],
    summary:
      'Reads the weather the game shows (GET_PREV_WEATHER_TYPE_HASH_NAME) and the one it is moving to (GET_NEXT_...), by name; or sets it by name: one of the 168 weather types in facts ("weather" kind; base ones: ' + BASE.join(', ') + ', and "am_*" variants), case-insensitive. ' +
      'The game shows its own seasonal variant of a base weather (THUNDER shows as AM_THUNDER_STORM, SUNNY as AM_SUNNY or AM_SUNNY_W): the answer names what is shown and counts the variant as done; reading gives the variant\'s name, which can be set back exactly. ' +
      'transitionS: 0 changes it at once, more blends over that many seconds ("dispatched": the game names the new weather only when the blend is over; ask game.weather() then). The change is read back a few frames later: "verified" when the game shows it (or moves to it), "partial" with a note when not. ' +
      'The game\'s own weather cycle and missions may change it again later; freeze: true holds it. game.snapshot() / game.restore() put the weather back.',
    example: 'const was = await game.weather(); const now = await game.weather("THUNDER"); await sleep(3000); await game.weather(was.name); return { was: was.name, set: now.state, shown: now.shown };',
  },
  {
    name: 'game.snapshot',
    sig: 'await game.snapshot({ nearbyM = 120 } = {})',
    returns: '{ takenAtMs, clock: { hours, minutes }, weather: { name, hash, next, nextHash }, player: { pos, heading, health, inVehicle }, wanted, nearby: { radiusM, center, vehicles, wrecked, peds, dead } }',
    tags: ['snapshot', 'save state', 'put everything back', 'undo', 'restore', 'reset the scene', 'before and after', 'scene state'],
    summary:
      'Remembers what a scene usually disturbs and what can honestly be put back: the clock, the weather, the player\'s position, heading and health, the wanted level. It also counts, within nearbyM metres of the player, the vehicles and how many are wrecked and the peds and how many are dead, so game.restore can say what it could NOT undo. Keep it in state.set(...) to restore in a later script.',
    example: 'const snap = await game.snapshot(); await game.setClock(0, 0); await game.weather("THUNDER"); await sleep(2000); return await game.restore(snap);',
  },
  {
    name: 'game.restore',
    sig: 'await game.restore(snapshot, { only?: ["clock", "weather", "player", "health", "wanted"] })',
    returns: '{ restored: [what, ...], failed: [what: why, ...], cannot: [what could not be undone, ...], checks: { clock, weather, player, health, wanted }, state: "verified" | "partial" }',
    tags: ['restore', 'put everything back', 'undo', 'reset', 'rollback', 'clean up after', 'scene state', 'snapshot'],
    summary:
      'Puts back what game.snapshot() saved, and reads each back: clock (SET_CLOCK_TIME, within a minute), weather (clears a mission hold, sets it at once, checks the game shows it), the player (exact teleport to the saved position, with the vehicle if in one, and heading, within 1.5 m), health, and a wanted level of 0 (CLEAR_PLAYER_WANTED_LEVEL; a non-zero saved level is not set back: this build has no named setter, and it says so). ' +
      'cannot lists what is beyond undoing, counted against the snapshot: vehicles wrecked and peds dead since, and always fires, scorch marks and broken glass, and where traffic and pedestrians went. state is "verified" when everything asked was read back as restored, "partial" otherwise. timeline.start({ restoreScene: true }) uses this pair: its stop() restores.',
    example: 'const snap = await game.snapshot(); await me.setHealth(150); await game.setClock(3, 0); const r = await game.restore(snap); return { restored: r.restored, cannot: r.cannot, state: r.state };',
  },
];

export function install(ctx) {
  const { call1, calls, me, sleep, globals, GtaError } = ctx;
  let names = null;  // hash -> NAME
  const weatherNames = async () => {
    if (names) return names;
    names = new Map(BASE.map(n => [joaat(n), n]));
    try {
      const recs = await globals.facts.query('weather', { limit: 400 });
      for (const r of recs || []) if (r && r.name) names.set(joaat(r.name), String(r.name).toUpperCase());
    } catch { /* the base names stay */ }
    return names;
  };
  const nameOf = async h => (await weatherNames()).get(h >>> 0) || `0x${(h >>> 0).toString(16).padStart(8, '0')}`;
  const readWeather = async () => {
    const [prev, next] = await calls([{ name: 'GET_PREV_WEATHER_TYPE_HASH_NAME', args: [] }, { name: 'GET_NEXT_WEATHER_TYPE_HASH_NAME', args: [] }]);
    const hash = u32(prev), nextHash = u32(next);
    return { name: await nameOf(hash), hash, next: await nameOf(nextHash), nextHash, transitioning: hash !== nextHash };
  };
  const resolveWeather = async name => {
    if (typeof name === 'number') return { hash: name >>> 0, name: await nameOf(name) };
    const want = String(name || '').trim().toUpperCase();
    const all = await weatherNames();
    for (const [h, n] of all) if (n === want) return { hash: h, name: n };
    const near = [...all.values()].filter(n => n.includes(want) || want.includes(n)).slice(0, 8);
    throw new GtaError(`No weather "${name}". ${near.length ? 'Close: ' + near.join(', ') + '. ' : ''}Base weathers: ${BASE.join(', ')}; facts.query("weather") lists all ${all.size}.`);
  };
  const setWeather = async (hash, transitionS = 0) => {
    await calls([
      { name: 'CLEAR_OVERRIDE_WEATHER', args: [] },
      { name: 'CLEAR_WEATHER_TYPE_PERSIST', args: [] },
      { name: 'SET_WEATHER_TYPE', args: [hash, true, true, transitionS > 0, transitionS, false, true] },
    ]);
  };

  const weather = async (name, { transitionS = 0, freeze } = {}) => {
    if (name === undefined) { const [now, frozen] = await Promise.all([readWeather(), weatherHeld()]); return { ...now, ...(frozen === undefined ? {} : { frozen }), state: 'verified' }; }
    if (typeof transitionS !== 'number' || !(transitionS >= 0 && transitionS <= 600)) throw new GtaError('transitionS: seconds from 0 to 600.');
    const asked = freeze === undefined ? undefined : onOff(freeze, 'game.weather: freeze', GtaError);  // refused before anything changes
    const w = await resolveWeather(name), was = transitionS > 0 ? (await readWeather()).hash : null;
    // Left out, it stays as it is. Setting a weather lets a held one go (measured on December 27), so what stood is read first and set again.
    const stood = asked === undefined && globals.world?.field ? await globals.world.field('weather.frozen').then(r => !!r.value, () => false) : false;
    const hold = asked ?? (stood || undefined);
    await setWeather(w.hash, transitionS);
    if (hold !== undefined) await call1('_SET_WEATHER_TYPE_FROZEN', hold);
    // Read until the game names it twice in a row; for 150 ms at least before it is said not to.
    let now, frozen, kept, shownName, ok;
    for (let t0 = Date.now(), good = 0; good < 2 && (good || Date.now() - t0 < 200);) {
      [now, frozen] = await Promise.all([readWeather(), globals.world?.field ? globals.world.field('weather.frozen').then(r => !!r.value, () => undefined) : undefined]);
      kept = hold === undefined || frozen === undefined || frozen === hold;
      shownName = transitionS > 0 ? now.next : now.name;
      ok = sameWeather(w.name, shownName) || (transitionS > 0 && sameWeather(w.name, now.name));
      good = ok && kept ? good + 1 : 0;
    }
    // A blend cannot be seen under way: the game goes on naming the old weather, and names the new one when it is over
    // (measured with 4 and 5 seconds). Until then nothing can be verified, and nothing is wrong either.
    const blending = !ok && transitionS > 0 && now.hash === was;
    return {
      name: w.name, hash: w.hash, asked: name, transitionS, shown: now.name, shownHash: now.hash, next: now.next, frozen: frozen ?? !!hold,
      state: ok && kept ? 'verified' : blending && kept ? 'dispatched' : 'partial', ...(kept ? {} : { reason: `the weather reads ${frozen ? 'still held' : 'not held'}` }),
      ...(asked && kept && frozen ? { holds: 'now; it can end by itself after 30 s: game.weather().frozen says whether it still does' } : {}),
      ...(ok && shownName !== w.name ? { note: `the game shows its own variant ${shownName} of ${w.name} (game.weather() reads that name back)` } : {}),
      ...(ok ? {} : blending ? { note: `blending over ${transitionS} s: the game names the new weather when that is over, so ask game.weather() then` } : { note: `the game shows ${now.name}${now.transitioning ? ' moving to ' + now.next : ''}, not ${w.name}: a mission or the weather cycle may hold it` }),
    };
  };

  const wantedLevel = async () => Number(await call1('GET_PLAYER_WANTED_LEVEL', 'player')) || 0;
  const nearby = async (radiusM, center) => {
    try {
      const sc = await globals.world.scan({ radius: radiusM });
      const vehicles = sc.vehicles || [], peds = sc.peds || [];
      return {
        radiusM, center,
        vehicles: vehicles.length, wrecked: vehicles.filter(v => v.seen && (v.seen.dead || (v.seen.health ?? 1000) <= 0)).length,
        peds: peds.length, dead: peds.filter(p => p.seen && p.seen.dead).length,
      };
    } catch (e) {
      return { radiusM, center, error: String(e.message || e).slice(0, 160) };
    }
  };

  const weatherHeld = async () => !globals.world?.field ? undefined : await globals.world.field('weather.frozen').then(r => !!r.value, () => undefined);
  const snapshot = async ({ nearbyM = NEARBY_M } = {}) => {
    const pos = await me.pos();
    const [clock, w, heading, health, veh, wanted] = [
      await globals.game.clock(), await readWeather(), await me.heading(), await me.health(), await me.vehicle(), await wantedLevel(),
    ];
    return {
      takenAtMs: Date.now(),
      clock,
      weather: { name: w.name, hash: w.hash, next: w.next, nextHash: w.nextHash, held: await weatherHeld() },
      player: { pos, heading, health, inVehicle: !!veh },
      wanted,
      nearby: nearbyM > 0 ? await nearby(nearbyM, pos) : null,
    };
  };

  const restore = async (snap, { only } = {}) => {
    if (!snap || !snap.clock || !snap.player) throw new GtaError('game.restore(snapshot): pass what game.snapshot() returned (state.get(...) keeps it between scripts).');
    const kinds = ['clock', 'weather', 'player', 'health', 'wanted'];
    if (only !== undefined && !(Array.isArray(only) && only.length && only.every(k => kinds.includes(k))))
      throw new GtaError(`game.restore: only is a list of ${kinds.join(', ')}, not ${JSON.stringify(only)}. Leave it out to put everything back.`);
    const want = k => !only || only.includes(k);
    const restored = [], failed = [], cannot = [], checks = {};
    const step = async (what, fn) => {
      try {
        const r = await fn();
        checks[what] = r;
        (r.ok ? restored : failed).push(r.ok ? r.said : `${what}: ${r.why}`);
      } catch (e) {
        checks[what] = { ok: false, why: String(e.message || e).slice(0, 200) };
        failed.push(`${what}: ${checks[what].why}`);
      }
    };
    if (want('clock')) await step('clock', async () => {
      const { hours, minutes } = snap.clock;
      await globals.game.setClock(hours, minutes);
      const c = await globals.game.clock();
      const d = Math.abs((c.hours * 60 + c.minutes) - (hours * 60 + minutes));
      const off = Math.min(d, 1440 - d);
      return { ok: off <= 1, now: c, said: `clock ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`, why: `reads ${c.hours}:${c.minutes} after setting ${hours}:${minutes}` };
    });
    if (want('weather') && snap.weather) await step('weather', async () => {
      await call1('_SET_WEATHER_TYPE_FROZEN', false).catch(() => {});
      await setWeather(snap.weather.hash, 0);
      // One that was held is held again: let go, the game's own cycle had another weather up within the minute.
      if (snap.weather.held) await call1('_SET_WEATHER_TYPE_FROZEN', true);
      await sleep(150);
      const now = await readWeather(), held = await weatherHeld();
      if (snap.weather.held && held === false) return { ok: false, now: now.name, why: 'it was held, and the game let it go again' };
      return { ok: now.hash === snap.weather.hash, now: now.name, said: `weather ${snap.weather.name}`, why: `the game shows ${now.name}, not ${snap.weather.name}` };
    });
    if (want('player')) await step('player', async () => {
      const p = snap.player.pos;
      await me.teleport(p, { exact: true });
      await me.setHeading(snap.player.heading);
      await sleep(100);
      const q = await me.pos();
      const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      const inVehicle = !!(await me.vehicle());
      const note = inVehicle !== snap.player.inVehicle ? (inVehicle ? ' (now in a vehicle, which was not the case)' : ' (was in a vehicle, now on foot)') : '';
      return { ok: d <= 1.5, offM: Math.round(d * 100) / 100, said: `player back at its position (${Math.round(d * 100) / 100} m off)${note}`, why: `${Math.round(d * 10) / 10} m from the saved position` };
    });
    if (want('health')) await step('health', async () => {
      await me.setHealth(snap.player.health);
      const h = await me.health();
      return { ok: Math.abs(h - snap.player.health) <= 1, now: h, said: `health ${snap.player.health}`, why: `reads ${h}, saved ${snap.player.health}` };
    });
    if (want('wanted')) {
      const nowLevel = await wantedLevel();
      if (nowLevel === snap.wanted) { checks.wanted = { ok: true, now: nowLevel }; restored.push(`wanted level ${snap.wanted} (unchanged)`); }
      else if (snap.wanted === 0) await step('wanted', async () => {
        await call1('CLEAR_PLAYER_WANTED_LEVEL', 'player');
        await sleep(100);
        const l = await wantedLevel();
        return { ok: l === 0, now: l, said: 'wanted level cleared', why: `still ${l} after CLEAR_PLAYER_WANTED_LEVEL` };
      });
      else { checks.wanted = { ok: false, now: nowLevel, saved: snap.wanted }; cannot.push(`wanted level ${snap.wanted} (now ${nowLevel}): this build has no named native that sets a wanted level`); }
    }
    if (snap.nearby && !snap.nearby.error) {
      const after = await nearby(snap.nearby.radiusM, snap.nearby.center);
      checks.nearby = after;
      if (!after.error) {
        if (after.wrecked > snap.nearby.wrecked) cannot.push(`${after.wrecked - snap.nearby.wrecked} vehicle(s) wrecked within ${snap.nearby.radiusM} m since the snapshot`);
        if (after.dead > snap.nearby.dead) cannot.push(`${after.dead - snap.nearby.dead} ped(s) dead within ${snap.nearby.radiusM} m since the snapshot`);
      }
    }
    cannot.push('fires, scorch marks and broken glass, and where traffic and pedestrians went: not tracked, not undone');
    return { restored, failed, cannot, checks, state: failed.length ? 'partial' : 'verified' };
  };

  const { keep, back, changes, kept, forget } = sceneBook(ctx, { read: readWeather, set: setWeather });
  return { into: { game: { weather, snapshot, restore }, scene: { keep, back, changes, kept, forget } } };
}

export const checks = [
  {
    name: 'scene.keep and scene.back: moved, killed, deleted and added things are as they were, and again',
    in: ['sim', 'game'],
    changes: true,
    code: `
      const NAME = 'check: scene back', BEFORE = 'before the last back', had = (await scene.kept()).some(k => k.scene === BEFORE), p = await me.pos(), at = (x, y) => [p[0] + x, p[1] + y, p[2]];
      const [a, b] = await Promise.all([spawn.ped('a_m_x_aa_daywear_casual_mixed_mid_00', { at: at(2, 4), hold: true }), spawn.ped('a_f_x_aa_daywear_casual_mixed_mid_00', { at: at(4, 4), hold: true })]);
      const [box, car] = await Promise.all([spawn.model('prop_am_con_crate_01a', { at: at(-3, 4) }), spawn.vehicle('emerus', { inside: false, at: at(-7, 8) })]);
      let extra = null;
      try {
        await Promise.all([a.name('check-a'), b.name('check-b'), box.name('check-box'), car.name('check-car'), box.freeze(true)]); await sleep(1500);
        const kept = await scene.keep(NAME), was = await Promise.all([a, box, car].map(e => e.pos())), clock = await game.clock();
        const tries = [];
        for (let i = 0; i < 2; i++) {
          await (await entity('check-a')).setHealth(0); await (await entity('check-b')).delete(); await (await entity('check-box')).setPos(at(-3, 9)); await (await entity('check-car')).setPos(at(-12, 8), { exact: true });
          extra = await spawn.model('prop_am_con_crate_01a', { at: at(6, 6) }); await game.setClock((clock.hours + 5) % 24, 10);
          const diff = await scene.changes(NAME), r = await scene.back(NAME), now = await Promise.all(['check-a', 'check-box', 'check-car'].map(async n => await (await entity(n)).pos()));
          const off = now.map((q, k) => Math.hypot(...q.map((v, j) => v - was[k][j]))), h = await game.clock();
          tries.push({ diff: Object.keys(diff.changed ?? {}).sort().join(), state: r.state, left: r.left, anew: r.madeAnew, removed: r.removed?.length, off, health: await (await entity('check-a')).health(), minutes: Math.abs(h.hours * 60 + h.minutes - clock.hours * 60 - clock.minutes), extra: await extra.exists(), ms: r.ms });
        }
        const again = await scene.back(NAME); log({ kept, tries, again });
        return kept.people >= 2 && again.ok !== false && tries.every(t => /check-a.*check-b.*check-box.*check-car/.test(t.diff) && t.anew?.includes('check-b') && t.removed >= 1 && !t.extra && t.health > 0 && t.off[0] < 0.4 && t.off[1] < 0.05 && t.off[2] < 0.2 && (t.minutes < 4 || t.minutes > 1436)
          && !Object.keys(t.left ?? {}).some(k => /^check-/.test(k)));
      } finally {
        await scene.forget(NAME).catch(() => {}); if (!had) await scene.forget(BEFORE).catch(() => {});
        for (const n of ['check-a', 'check-b', 'check-box', 'check-car']) await entity(n).then(e => e.delete({ force: true })).catch(() => {}); if (extra) await extra.delete().catch(() => {});
      }`,
  },
  {
    name: 'scene state: weather by name, snapshot and restore',
    in: ['sim', 'game'],
    changes: true,
    code: `
      const snap = await game.snapshot();
      let r;
      try {
        const set = await game.weather('thunder');
        const read = await game.weather();
        await game.setClock((snap.clock.hours + 6) % 24, 15);
        const p = snap.player.pos;
        await me.teleport([p[0] + 6, p[1], p[2]], { exact: true });
        await me.setHealth(Math.max(120, snap.player.health - 40));
        let bad = '';
        try { await game.weather('no such weather'); } catch (e) { bad = e.message; }
        r = await game.restore(snap);
        const w = await game.weather();
        const c = await game.clock();
        const q = await me.pos();
        log({ set, read: read.name, restored: r.restored, failed: r.failed, cannot: r.cannot, w: w.name, c });
        return set.state === 'verified' && set.name === 'THUNDER' && /THUNDER/.test(read.name) && /No weather/.test(bad) &&
          r.state === 'verified' && w.hash === snap.weather.hash && Math.abs((c.hours * 60 + c.minutes) - (snap.clock.hours * 60 + snap.clock.minutes)) % 1438 <= 2 &&
          Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5 && (await me.health()) === snap.player.health &&
          r.cannot.some(x => /fires/.test(x));
      } finally { if (!r) await game.restore(snap).catch(() => {}); }`,
  },
  {
    name: 'timeline restoreScene puts the clock and weather back on stop',
    in: ['sim'],
    changes: true,
    code: `
      const before = { w: await game.weather(), c: await game.clock() };
      const h = await timeline.start({ duration: 1, restoreScene: true, tracks: [{ name: 'v', kind: 'value', value: 't' }] });
      await game.weather('fog');
      await game.setClock((before.c.hours + 3) % 24, 0);
      await sleep(200);
      const end = await h.stop();
      const w = await game.weather(), c = await game.clock();
      log(end.sceneRestored && end.sceneRestored.restored);
      return end.sceneRestored.state === 'verified' && w.hash === before.w.hash && c.hours === before.c.hours;`,
  },
];
