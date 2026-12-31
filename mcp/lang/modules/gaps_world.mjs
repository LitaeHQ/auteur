// The dials of the world that players ask for: how fast the day goes or that it stands still, when the sun comes up, wind,
// the level of the sea and its waves, whether it is going to rain, and the game's own autosave.
import { onOff } from '../onoff.mjs';
import { tidy } from '../check_tidy.mjs';
const USUAL_MS = 5000;  // a game minute lasts five seconds, so a day two hours (read in the game after a reset)
const time = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m) % 60).padStart(2, '0')}`;

export const api = [
  { name: 'game.daySpeed', sig: 'game.daySpeed({ dayMinutes } | { stopped: true } | "normal")  |  game.daySpeed()', returns: '{ dayMinutes, stopped, state, reason? }', changes: 'time of day',
    tags: ['freeze the time', 'stop the clock', 'keep it night', 'keep it sunset', 'stay noon', 'always day', 'always night', 'time stands still', 'longer days', 'shorter days', 'make the day last longer', 'speed up the day', 'time lapse', 'day and night cycle', 'golden hour forever'],
    summary: 'How long a day of the game takes. dayMinutes: real minutes for 24 hours (120 is usual; 2 lets the sun race, 1440 is real time). stopped: true keeps the time of day where it is, while everything else goes on; false lets it run. "normal" puts both back. Set the hour first with game.setClock(19, 45). It lasts until it is put back. Without options it only reads. Slow motion of everything is world.slowMotion.',
    example: 'await game.setClock(19, 45); const r = await game.daySpeed({ stopped: true }); await sleep(1000); await game.daySpeed("normal"); return r' },
  { name: 'game.sun', sig: 'game.sun()', returns: '{ sunrise: "HH:MM", sunset: "HH:MM", now: "HH:MM", up }',
    tags: ['when is sunset', 'when is sunrise', 'what time does the sun set', 'how long until dark', 'golden hour', 'when does it get dark'],
    summary: 'When the sun rises and sets today in the game\'s own time, and whether it is up now. For a sunset scene: game.setClock to a little before sunset, then game.daySpeed({ stopped: true }).',
    example: 'return await game.sun()' },
  { name: 'world.wind', sig: 'world.wind({ atLeastKmh, toward: degrees } | "normal")  |  world.wind()', returns: '{ kmh, atLeastKmh, toward?, state, reason? }', changes: 'wind',
    tags: ['wind', 'windy', 'make it windy', 'stronger wind', 'no wind', 'storm wind', 'blow', 'breeze', 'gust'],
    summary: 'How hard the wind blows at the least, and where to. atLeastKmh: 1 to 43; the game takes the stronger of this and what the weather brings, so it can be made windier, never calmer: for still air choose a calm weather (game.weather("CLEAR")). toward: the heading in degrees it blows to. "normal" gives both back to the weather. kmh is the wind that blows now. What is set is read back at once, but the wind follows slowly: it went from 3.8 to 4.7 km/h in 15 seconds when it was tried, so set it well before a scene. For a gale right away: game.weather("HURRICANE").',
    example: 'const r = await world.wind({ atLeastKmh: 40, toward: 90 }); await sleep(1500); await world.wind("normal"); return r' },
  { name: 'world.water', sig: 'world.water({ levelM, waves } | "normal")  |  world.water()', returns: '{ levelM, waves, state, reason? }', changes: 'all water',
    tags: ['flood', 'flood the city', 'raise the sea', 'sea level', 'drain the ocean', 'empty the sea', 'lower the water', 'rising water', 'tsunami', 'big waves', 'rough sea', 'calm sea', 'flat water', 'storm at sea', 'surf'],
    summary: 'All water of the world at once. levelM: metres higher (3 floods the streets by the shore) or lower (-10 empties the bays); 0 is usual. A change goes on at once; for a slow rise, a few steps in game.every. waves: how rough the sea is, 0 (a mirror) to 12 (a hurricane), or "weather" as it was. "normal" puts both back. Without options it only reads. People and cars under water drown as in the sea.',
    example: 'const r = await world.water({ levelM: 1, waves: 8 }); await sleep(2000); await world.water("normal"); return r' },
  { name: 'world.lightning', sig: 'world.lightning(where)', returns: '{ at, health?: { before, after }, state }', changes: 'world',
    tags: ['lightning', 'lightning strike', 'strike him with lightning', 'thunderbolt', 'call down lightning', 'bolt from the sky', 'smite', 'zeus', 'thor'],
    summary: 'One bolt of lightning that strikes at a place, a person or a thing, in any weather, with its flash. It is a real one: it can kill who stands within a few metres, the player too. For a person health says what it did, and "verified" means that it hurt them; a bolt at a place is "dispatched". For a storm that lasts: game.weather("THUNDERSTORM").',
    example: 'const p = await me.pos(); return await world.lightning([p[0] + 40, p[1] + 20, p[2]])' },
  { name: 'game.forecast', sig: 'game.forecast({ hours = 24 } = {})', returns: '{ now, rainNow, next: { inHours, at } | null, hours: [{ inHours, rain }] }',
    tags: ['weather forecast', 'when will it rain', 'is it going to rain', 'will it rain tomorrow', 'next rain', 'weather later'],
    summary: 'Whether and when it is going to rain, from the game\'s own forecast, hour by hour of game time (rain 0 to 1). It holds only while the weather is left alone: game.weather(name) overrules it.',
    example: 'return await game.forecast({ hours: 12 })' },
  { name: 'game.save', sig: 'game.save()', returns: '{ asked, saving, state, reason? }', changes: 'the save file',
    tags: ['save the game', 'save my game', 'save my progress', 'autosave', 'autosave now', 'save now', 'quick save'],
    summary: 'Asks the game for its own autosave, as it makes them after a mission, and says whether it was taken up. It goes to the autosave slot and replaces what is there: use it only when the user asks to save. No call picks one of the other slots: that is the pause menu. While story.holdSaves holds the saves it asks for nothing and says so. For trying something out and going back: game.snapshot().',
    example: 'const r = await game.save(); return r' },
];

export function install(ctx) {
  const { GtaError, call1, op, round, sleep } = ctx;
  const dials = () => op('dials.read', {}).catch(() => null);  // read where the natives write it: none says it back
  const known = (o, list, call) => { if (typeof o !== 'object' || o === null) throw new GtaError(`${call}: options in braces (${list.join(', ')}), or "normal".`); const extra = Object.keys(o).filter(k => !list.includes(k)); if (extra.length) throw new GtaError(`${call}: unknown option ${extra.join(', ')}. Allowed: ${list.join(', ')}.`); };
  const between = (v, lo, hi, what) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) throw new GtaError(`${what} is a number from ${lo} to ${hi}.`); return v; };
  const minutes = async () => Number(await call1('GET_CLOCK_HOURS')) * 60 + Number(await call1('GET_CLOCK_MINUTES'));
  const near = (a, b, by) => Math.abs(a - b) <= by;
  const game = {
    async daySpeed(o) {
      if (o === 'normal') o = { dayMinutes: 120, stopped: false };
      if (o !== undefined) known(o, ['dayMinutes', 'stopped'], 'game.daySpeed');
      const read = async () => ({ dayMinutes: round(Number(await call1('GET_MILLISECONDS_PER_GAME_MINUTE')) * 1440 / 60000, 1), stopped: !!await call1('_IS_CLOCK_PAUSED') });
      if (o?.dayMinutes !== undefined) {
        const ms = Math.round(between(o.dayMinutes, 0.5, 14400, 'game.daySpeed: dayMinutes') * 60000 / 1440);
        await (ms === USUAL_MS ? call1('_RESET_MILLISECONDS_PER_GAME_MINUTE') : call1('_SET_MILLISECONDS_PER_GAME_MINUTE', ms));
      }
      if (o?.stopped !== undefined) await call1('PAUSE_CLOCK', onOff(o.stopped, 'game.daySpeed: stopped', GtaError), false);
      const now = await read(), ok = (o?.dayMinutes === undefined || near(now.dayMinutes, o.dayMinutes, 0.05 + o.dayMinutes * 0.02)) && (o?.stopped === undefined || now.stopped === onOff(o.stopped, 'game.daySpeed: stopped', GtaError));
      return { ...now, state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the game reads otherwise' }) };
    },
    async sun() {
      const [rise, set, now] = [Number(await call1('_GET_SUNRISE_TIME')), Number(await call1('_GET_SUNSET_TIME')), await minutes()], m = v => v * 60;
      return { sunrise: time(m(rise)), sunset: time(m(set)), now: time(now), up: now >= m(rise) && now < m(set) };
    },
    async forecast({ hours = 24, ...rest } = {}) {
      known(rest, [], 'game.forecast'); between(hours, 1, 48, 'game.forecast: hours');
      const now = Number(await call1('GET_RAIN_LEVEL')), list = await Promise.all(Array.from({ length: Math.round(hours) }, async (_, i) => ({ inHours: i + 1, rain: round(Number(await call1('_GET_RAINFALL_FORECAST_IN_HOURS', i + 1)) || 0, 2) })));
      const wet = list.find(h => h.rain > 0.05);
      return { now: time(await minutes()), rainNow: round(now, 2), next: wet ? { inHours: wet.inHours, at: time(await minutes() + wet.inHours * 60) } : null, hours: list };
    },
    async save() {
      // A save asked for while they are held is not made now: the answer says what has to go first.
      const held = await op('saves.hold', {}).catch(() => null);
      if (held?.savesHeld) return { asked: false, saving: false, state: 'failed', reason: held.storyChanged ? 'the saves are held for a changed story: story.holdSaves(0, { keepStory: true }) lets it into the save, when the user wants that' : held.heldForPhone && !held.savesHeldForS ? `the saves are held: ${held.heldForPhone}. phone.clear() and phone.hangUp() put the phone back and end that` : `the saves are held for another ${held.savesHeldForS} s: story.holdSaves(0, { everyone: true }) ends that` };
      const asked = !!await call1('_REQUEST_AUTO_SAVE');
      let saving = false;
      for (let i = 0; i < 15 && !saving; i++) { saving = !!await call1('_IS_AUTO_SAVE_PENDING'); if (!saving) await sleep(100); }
      return { asked, saving, state: asked && saving ? 'verified' : asked ? 'dispatched' : 'failed', ...(asked ? {} : { reason: 'the game takes no save now (a mission or a cutscene)' }) };
    },
  };
  const world = {
    async wind(o) {
      const kmh = async () => round(Number(await call1('GET_WIND_SPEED')) * 3.6, 1);
      const held = async () => { const d = await dials(); return d && { least: round(d.windLeastMs * 3.6, 1), way: d.windDirectionRad }; };
      if (o === undefined) { const h = await held(); return { kmh: await kmh(), atLeastKmh: h?.least ?? null, ...(h?.way >= 0 && { toward: round(h.way * 180 / Math.PI, 1) }), state: 'verified' }; }
      const back = o === 'normal';
      if (back) { await call1('SET_WIND_SPEED', -1); await call1('_CLEAR_WIND_DIRECTION'); o = {}; } else known(o, ['atLeastKmh', 'toward'], 'world.wind');
      if (o.atLeastKmh !== undefined) await call1('SET_WIND_SPEED', between(o.atLeastKmh, 1, 43.2, 'world.wind: atLeastKmh') / 3.6);
      if (o.toward !== undefined) await call1('SET_WIND_DIRECTION', between(o.toward, -360, 360, 'world.wind: toward') * Math.PI / 180);
      const h = await held(), off = h && [back ? h.least !== 0 && 'the speed' : o.atLeastKmh !== undefined && !near(h.least, o.atLeastKmh, 0.2) && 'the speed', o.toward !== undefined && Math.cos(h.way - o.toward * Math.PI / 180) < 0.999 && 'the direction'].filter(Boolean);
      return { kmh: await kmh(), atLeastKmh: h ? h.least : back ? 0 : o.atLeastKmh ?? null, ...(o.toward !== undefined && { toward: o.toward }), state: !h ? 'dispatched' : off.length ? 'partial' : 'verified', ...(!h ? { reason: 'it cannot be read back here' } : off.length ? { reason: `the game reads ${off.join(' and ')} otherwise` } : {}) };
    },
    async water(o) {
      const read = async () => { const d = await dials(); return d && { levelM: round(d.waterLevelM, 2), waves: d.wavesForced ? round(d.waves, 1) : 'weather' }; };
      if (o === undefined) return (await read().then(r => r && { ...r, state: 'verified' })) ?? { levelM: null, waves: null, state: 'unsupported', reason: 'it cannot be read here' };
      if (o === 'normal') o = { levelM: 0, waves: 'weather' };
      known(o, ['levelM', 'waves'], 'world.water');
      if (o.levelM !== undefined) { await call1('_SET_GLOBAL_WATER_HEIGHT_OFFSET', between(o.levelM, -200, 200, 'world.water: levelM')); }
      if (o.waves !== undefined) {
        const w = ['weather', 'normal'].includes(o.waves) ? -1 : Math.round(between(o.waves, 0, 12, 'world.water: waves (or "weather")'));
        await call1('_OVERRIDE_OCEAN_BEAUFORT_SCALE', w, w >= 0);
      }
      const now = await read(), want = { ...(o.levelM !== undefined && { levelM: round(o.levelM, 2) }), ...(o.waves !== undefined && { waves: typeof o.waves === 'number' ? Math.round(o.waves) : 'weather' }) };
      const off = now && Object.keys(want).filter(k => now[k] !== want[k]);
      return { ...want, ...now, state: !now ? 'dispatched' : off.length ? 'partial' : 'verified', ...(!now ? { reason: 'it cannot be read back here' } : off.length ? { reason: `${off.join(' and ')} reads otherwise` } : {}) };
    },
  };
  world.lightning = async where => {
    if (where === undefined || where === null) throw new GtaError('world.lightning: where it strikes, a position [x, y, z], a person or a thing.');
    const at = await ctx.point(where), person = where instanceof ctx.Ped, before = person ? await where.health() : undefined;
    await call1('FORCE_LIGHTNING_FLASH');
    await call1('_FORCE_LIGHTNING_STRIKE_AT_COORDS', at);
    if (!person) return { at, state: 'dispatched' };
    let after = before;
    for (let i = 0; i < 15 && after >= before; i++) { await sleep(100); after = await where.health(); }
    const hurt = after < before;
    return { at, health: { before, after }, state: hurt ? 'verified' : 'dispatched', ...(hurt ? {} : { reason: 'it did not hurt them: a roof over them, or they cannot be hurt' }) };
  };
  return { into: { game, world } };
}

export const checks = [
  { name: 'the day goes faster, stands still and is as usual again', in: ['game'], changes: true, code: `const min = async () => { const c = await game.clock(); return c.hours * 60 + c.minutes; }, was = await game.clock(), stood = await native._IS_CLOCK_PAUSED();
      const moved = async ms => { const a = await min(), t = Date.now(); await sleep(ms); return ((await min() - a + 1440) % 1440) / (Date.now() - t) * 1000; };
      try { const a = await game.daySpeed({ dayMinutes: 4, stopped: false }), fast = await moved(2000), b = await game.daySpeed({ stopped: true }), still = await moved(1500), c = await game.daySpeed("normal"); log(a, fast, b, still, c);
        await expect("a day of 4 minutes: about 6 game minutes a second", a.state === "verified" && fast >= 4 && fast <= 8); await expect("stopped", b.stopped && still === 0); await expect("as usual", c.dayMinutes === 120 && !c.stopped); return true
      } finally { await game.daySpeed("normal"); await game.setClock(was.hours, was.minutes); if (stood) await game.daySpeed({ stopped: true }); }` },
  { name: 'sunrise comes before sunset', in: ['game'], code: `const s = await game.sun(); log(s); return s.sunrise < s.sunset && /^0[4-8]:/.test(s.sunrise) && /^(1[6-9]|2[0-2]):/.test(s.sunset)` },
  { name: 'the least wind is held as asked and given back', in: ['game'], changes: true, code: `try { const a = await world.wind({ atLeastKmh: 36, toward: 90 }), b = await world.wind("normal"); log(a, b); return a.state === "verified" && a.atLeastKmh === 36 && b.state === "verified" && b.atLeastKmh === 0 } finally { await world.wind("normal") }` },
  { name: 'the sea rises by three metres and goes back', in: ['game'], changes: true, code: `const sea = async () => { const r = await native.call("GET_WATER_HEIGHT_NO_WAVES", [[2300, 1290, 2], { buf: 8, name: "z" }], { read: { z: { v: [0, "float"] } } }); return JSON.stringify(r); };
      try { const a = await world.water(), b = await world.water({ levelM: 3, waves: 9 }), c = await world.water("normal"); log(a, b, c, await sea()); return b.levelM === 3 && b.waves === 9 && b.state === "verified" && c.levelM === 0 && c.waves === "weather" } finally { await world.water("normal") }` },
  { name: 'a bolt of lightning strikes a person', in: ['game'], changes: true, code: tidy(`const at = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [at[0] + 25, at[1] + 10, at[2]], hold: true }), r = await world.lightning(p); log(r); return r.state === "verified" && r.health.after < r.health.before`) },
  { name: 'the forecast tells rain by the hour', in: ['game'], code: `const f = await game.forecast({ hours: 12 }); log(f.now, f.next); return f.hours.length === 12 && f.hours.every(h => h.rain >= 0 && h.rain <= 1)` },
  { name: 'numbers out of range are refused', code: `let n = 0; for (const f of [() => game.daySpeed({ dayMinutes: 0 }), () => game.daySpeed({ day: 3 }), () => world.wind({ atLeastKmh: 500 }), () => world.water({ waves: 13 }), () => game.forecast({ hours: 0 })]) try { await f() } catch { n++ } return n === 5` },
];
