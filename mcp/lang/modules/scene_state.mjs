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
    name: 'game.weather',
    sig: 'await game.weather() | await game.weather(name, { transitionS = 0, freeze? })',
    returns: '{ name, hash, next, nextHash, transitioning, state } (reading) | { name, hash, asked, transitionS, shown, next, state: "verified" | "dispatched" | "partial", note? } (setting)',
    tags: ['weather', 'set weather', 'storm', 'thunder', 'rain', 'fog', 'sunny', 'clear sky', 'hurricane', 'sandstorm', 'change the weather', 'what weather'],
    summary:
      'Reads the weather the game shows (GET_PREV_WEATHER_TYPE_HASH_NAME) and the one it is moving to (GET_NEXT_...), by name; or sets it by name: one of the 168 weather types in facts ("weather" kind; base ones: ' + BASE.join(', ') + ', and "am_*" variants), case-insensitive. ' +
      'The game shows its own seasonal variant of a base weather (THUNDER shows as AM_THUNDER_STORM, SUNNY as AM_SUNNY or AM_SUNNY_W): the answer names what is shown and counts the variant as done; reading gives the variant\'s name, which can be set back exactly. ' +
      'transitionS: 0 changes it at once, more blends over that many seconds ("dispatched": the game names the new weather only when the blend is over; ask game.weather() then). The change is read back a few frames later: "verified" when the game shows it (or moves to it), "partial" with a note when not. ' +
      'The game\'s own weather cycle and missions may change it again later; freeze: true also calls _SET_WEATHER_TYPE_FROZEN(true) (unproven on this build: its name is a third-party guide name). game.snapshot() / game.restore() put the weather back.',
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

export function install({ call1, calls, me, sleep, globals, GtaError }) {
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
    if (name === undefined) return { ...(await readWeather()), state: 'verified' };
    if (typeof transitionS !== 'number' || !(transitionS >= 0 && transitionS <= 600)) throw new GtaError('transitionS: seconds from 0 to 600.');
    const asked = freeze === undefined ? undefined : onOff(freeze, 'game.weather: freeze', GtaError);  // refused before anything changes
    const w = await resolveWeather(name), was = transitionS > 0 ? (await readWeather()).hash : null;
    // Left out, it stays as it is. Setting a weather lets a held one go (measured on December 27), so what stood is read first and set again.
    const stood = asked === undefined && globals.world?.field ? await globals.world.field('weather.frozen').then(r => !!r.value, () => false) : false;
    const hold = asked ?? (stood || undefined);
    await setWeather(w.hash, transitionS);
    if (hold !== undefined) await call1('_SET_WEATHER_TYPE_FROZEN', hold);
    await sleep(150);
    const now = await readWeather();
    const frozen = !globals.world?.field ? undefined : await globals.world.field('weather.frozen').then(r => !!r.value, () => undefined), kept = hold === undefined || frozen === undefined || frozen === hold;
    const shownName = transitionS > 0 ? now.next : now.name;
    const ok = sameWeather(w.name, shownName) || (transitionS > 0 && sameWeather(w.name, now.name));
    // A blend cannot be seen under way: the game goes on naming the old weather, and names the new one when it is over
    // (measured with 4 and 5 seconds). Until then nothing can be verified, and nothing is wrong either.
    const blending = !ok && transitionS > 0 && now.hash === was;
    return {
      name: w.name, hash: w.hash, asked: name, transitionS, shown: now.name, shownHash: now.hash, next: now.next, frozen: frozen ?? !!hold,
      state: ok && kept ? 'verified' : blending && kept ? 'dispatched' : 'partial', ...(kept ? {} : { reason: `the weather reads ${frozen ? 'still held' : 'not held'}` }),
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

  const snapshot = async ({ nearbyM = NEARBY_M } = {}) => {
    const pos = await me.pos();
    const [clock, w, heading, health, veh, wanted] = [
      await globals.game.clock(), await readWeather(), await me.heading(), await me.health(), await me.vehicle(), await wantedLevel(),
    ];
    return {
      takenAtMs: Date.now(),
      clock,
      weather: { name: w.name, hash: w.hash, next: w.next, nextHash: w.nextHash },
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
      await sleep(150);
      const now = await readWeather();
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

  return { into: { game: { weather, snapshot, restore } } };
}

export const checks = [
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
