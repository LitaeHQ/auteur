// What a run of checks in the game does around each check: the world is read before and after it in one request each, what is
// different is named and put back, and it is read again. So no check decides the result of a later one, and the run can prove it.
// The reading runs in the game; what counts as different and how it is put back is decided here, where tests can reach it.

// One light and one place for a whole run. The clock is held: a run is longer than a day of the game, and a picture taken at
// whatever hour it happened to be passed or failed by that hour.
export const LIGHT = { weather: 'SUNNY', hours: 12, minutes: 0 };

// Where checks can take place. The stage is a level street corner, dry and among houses: near a bar no weapon can be had, near
// water a car drives in. A check says `place` (a name from here), or the first fixed place it goes to by itself counts.
export const PLACES = {
  stage: { pos: [-2548, -3208.3], heading: 265.3 },
  track: { goto: 'Boone Speedway' },
};
export const placeOf = c => c.place ?? (/me\.goto\(\s*(["'])Boone Speedway\1/.test(c.code) ? 'track' : 'stage');

// Pictures need the `look` game; everything else is content with the small one. A check says `profile`, or its text decides.
const PICTURE = /\bshot\s*\(|\bcapture\.(?!status)\w+\s*\(|\bvision\.|\bspatial\.inPicture|\bfilm\.shoot|\bsheet:|\bcam\.orbit\(|\bpicture:\s*true|\blook:\s*true/;
export const profileOf = c => c.profile ?? (c.image || PICTURE.test(c.code) ? 'look' : 'state');

// stay:key is no leftover: the resident's own key, which it watches for as long as it lives.
// Read in one go: every part is on its way before the first answer is back, which costs a frame or two and not one each.
export const READ = `const soft = p => p.catch(() => null);
const [n, frozen, jobs, made, fxs] = await Promise.all([
  native.batch([["GET_ENTITY_COORDS", "player", false], ["GET_ENTITY_HEADING", "player"], ["GET_ENTITY_HEALTH", "player"], ["GET_ENTITY_MODEL", "player"],
    ["GET_PLAYER_WANTED_LEVEL", "player"], ["GET_MAX_WANTED_LEVEL"], ["GET_PREV_WEATHER_TYPE_HASH_NAME"], ["GET_NEXT_WEATHER_TYPE_HASH_NAME"], ["GET_CLOCK_HOURS"], ["GET_CLOCK_MINUTES"],
    ["IS_GAMEPLAY_CAM_RENDERING"], ["GET_TIMECYCLE_MODIFIER_INDEX"], ["IS_ENTITY_VISIBLE", "player"], ["_IS_ENTITY_FROZEN", "player"], ["IS_SCREEN_FADED_IN"], ["GET_VEHICLE_PED_IS_USING", "player", false]]),
  soft(world.field("weather.frozen").then(r => !!r.value)), soft(game.jobs()), soft(spawn.recent()), soft(fx.playing())]);
return { pos: n[0], heading: n[1], health: n[2], model: String(n[3]), wanted: n[4], cap: n[5], weather: String(n[6]), weatherNext: String(n[7]), clock: n[8] * 60 + n[9],
  playersView: !!n[10], tint: n[11], visible: !!n[12], frozen: !!n[13], fadedIn: !!n[14], vehicle: n[15] ? String(n[15]) : null, weatherHeld: frozen,
  jobs: (jobs || []).filter(j => j.state === "running" && !(j.name === "stay:key" && j.client === "stay:resident")).map(j => j.name), made: (made || []).map(e => String(e.handle)), fx: (fxs || []).filter(f => f.playing).map(f => f.fx) };`;

const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const turned = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
// Kept by the run itself; a check that tests this very thing ends the run's hold, and gets it back without a word.
const OWN_JOBS = ['world:population'];

// What a check left other than it was: [{ what, was, is }]. `quiet` ones are put back and not held against the check.
export function differences(was, is) {
  const out = [], add = (what, a, b, quiet) => out.push({ what, was: a, is: b, ...(quiet && { quiet: true }) });
  const moved = apart(was.pos, is.pos);
  if (moved > 3) add('place', was.pos, is.pos);
  if (turned(was.heading, is.heading) > 15) add('heading', was.heading, is.heading, true);
  if (is.vehicle && is.vehicle !== was.vehicle) add('in a vehicle', was.vehicle, is.vehicle);
  if (is.health < was.health - 5) add('health', was.health, is.health);
  if (is.wanted > was.wanted) add('stars', was.wanted, is.wanted);
  if (is.cap !== was.cap) add('limit of stars', was.cap, is.cap, true);
  // The game tints the picture by itself in some places; a check that took that off leaves the plain picture, which is no leftover.
  if (was.tint !== is.tint && is.tint !== -1) add('tint', was.tint, is.tint);
  for (const k of ['model', 'visible', 'frozen', 'playersView', 'fadedIn']) if (was[k] !== is[k]) add(k, was[k], is[k]);
  if (was.weather !== is.weather || was.weatherNext !== is.weatherNext) add('weather', was.weather, is.weather);
  if (was.weatherHeld !== is.weatherHeld) add('hold on the weather', was.weatherHeld, is.weatherHeld);
  const late = Math.abs(was.clock - is.clock);
  if (Math.min(late, 1440 - late) > 2) add('clock', was.clock, is.clock);
  const made = is.made.filter(h => !was.made.includes(h)); if (made.length) add('things', 0, made);
  const jobs = is.jobs.filter(j => !was.jobs.includes(j)); if (jobs.length) add('jobs', 0, jobs);
  const lost = was.jobs.filter(j => !is.jobs.includes(j)); if (lost.length) add('jobs of the run', lost, 0, lost.every(j => OWN_JOBS.includes(j)));
  const fx = is.fx.filter(f => !was.fx.includes(f)); if (fx.length) add('effects', 0, fx);
  return out;
}

// A job whose thing was just deleted ends at its next turn, half a second later at most: only that is looked at once more.
export const onlyEnding = loud => loud.length === 1 && loud[0].what === 'jobs';

export const saidOf = d => d.map(x => x.what === 'place' ? `the player ${apart(x.was, x.is).toFixed(0)} m away` : Array.isArray(x.is) && x.was === 0 ? `${x.is.length} ${x.what}${x.what === 'things' ? '' : ' (' + x.is.join(', ').slice(0, 80) + ')'}`
  : `${x.what} ${JSON.stringify(x.is)} (was ${JSON.stringify(x.was)})`).join('; ');

// To the place and into the light, and only then on: waited for is that the ground there is solid and the player stands on it.
// The game goes on placing somebody for a moment after a long way, so the place is read twice.
export const GO = place => `const P = ${JSON.stringify(PLACES[place])}; if (await me.vehicle()) await me.leave();
if (P.goto) await me.goto(P.goto); else await me.teleport(P.pos); if (P.heading !== undefined) await me.setHeading(P.heading);
const solid = async () => { const [on, falls, speed] = await native.batch([["HAS_COLLISION_LOADED_AROUND_ENTITY", "player"], ["IS_PED_FALLING", "player"], ["GET_ENTITY_SPEED", "player"]]); return !!on && !falls && speed < 0.2; };
await until(async () => await solid() && (await sleep(300), await solid()), { timeout: 15000, every: 200, soft: true });
return { solid: await solid(), pos: await me.pos(), heading: await me.heading() };`;

// The run's own hold on the world, made once for each game: no stars, no saves, no traffic, one weather and one hour, both held.
export const HOLD = `const said = [];
// A fresh game can go dark once more for a second, about 7 s after it first answers (2026-12-28): not in the middle of the first check.
// Whether the scene that loads the player in is over cannot be read, and the phone it locks can stay away for over 40 s; me.press sees to that itself.
let dark = false, lit = 0; await until(async () => { const on = (await native.batch([["IS_SCREEN_FADED_IN"]]))[0] === true; if (!on) dark = true; lit = on ? lit + 1 : 0; return lit >= (dark ? 5 : 50); }, { timeout: 30000, every: 200, soft: true });
if (!lit) said.push("the picture was still dark after 30 s");
// A test game is closed from outside many times a day. What ran just then was refused in every later game of the lane by addons from before 2026-12-29.
const refused = ((await native.refusals().catch(() => null))?.natives ?? []).filter(n => !/^(GET_CLOSEST_(PED|VEHICLE)|_GET_DOOR_FROM_HASH|0x.*)$/i.test(n));
if (refused.length) { await native.refusals({ remove: refused }); said.push("allowed again, refused since an earlier game ended inside it: " + refused.join(", ")); }
await native.batch([["SET_MAX_WANTED_LEVEL", 0], ["CLEAR_PLAYER_WANTED_LEVEL", "player"]]);
await until(async () => (await native.batch([["GET_PLAYER_WANTED_LEVEL", "player"]]))[0] === 0, { timeout: 8000, every: 250, soft: true });
// An autosave that fails puts up a dialog that stops the game's scripts, and with them the run, until somebody presses a key.
const saves = await story.holdSaves(3600).catch(e => ({ state: e.message })); if (saves.state !== "verified") said.push("the saves are not held: " + (saves.reason || saves.state));
const sky = await game.weather(${JSON.stringify(LIGHT.weather)}, { freeze: true }); if (sky.state !== "verified") said.push("the weather is " + sky.shown + ", not held");
await game.setClock(${LIGHT.hours}, ${LIGHT.minutes}); await native.batch([["PAUSE_CLOCK", true, false]]);
await world.population({ traffic: 0, seconds: 3600 }); await world.clear({ radius: 1000, kinds: ["vehicles"] });
await me.heal(); return said;`;

// Puts back what differences() named, one step for each: a step that fails leaves the others to be done, and the reading after it tells.
export function repairOf(diff, was, place) {
  // Who died wakes up elsewhere, at a later hour and with the hold on both gone, whatever the reading before that said.
  const died = diff.some(d => d.what === 'health' && d.is <= 0), after = ['clock', 'weather', 'place', 'health', 'playersView'];
  const has = w => diff.some(d => d.what === w) || died && after.includes(w), steps = [], step = (what, code) => steps.push(`try { ${code} } catch (e) { said.push(${JSON.stringify(what)} + ": " + String(e.message).slice(0, 120)); }`);
  const of = w => diff.find(d => d.what === w)?.is;
  // Somebody who died is brought back by the game itself, some ten seconds later and somewhere else: nothing holds before that.
  if (died) step('death', 'let up = 0; await until(async () => { const [h, on] = await native.batch([["GET_ENTITY_HEALTH", "player"], ["IS_SCREEN_FADED_IN"]]); up = h > 0 && on === true ? up + 1 : 0; return up >= 8; }, { timeout: 60000, every: 250, soft: true });');
  if (has('jobs')) step('jobs', of('jobs').map(j => `await game.stopJob(${JSON.stringify(j)});`).join(' '));
  if (has('effects')) step('effects', 'await fx.stop("all", { now: true });');
  if (has('playersView')) step('view', 'await cam.release();');
  if (has('in a vehicle')) step('vehicle', 'await me.leave();');
  if (has('things')) step('things', `const gone = new Set(${JSON.stringify(of('things'))}); await Promise.all((await spawn.recent()).filter(e => gone.has(String(e.handle))).map(e => e.delete().catch(() => {})));`);
  if (has('visible')) step('visible', `await native.batch([["SET_ENTITY_VISIBLE", "player", ${was.visible}]]);`);
  if (has('frozen')) step('frozen', `await native.batch([["FREEZE_ENTITY_POSITION", "player", ${was.frozen}]]);`);
  if (has('tint')) step('tint', 'await world.look(null);');
  if (has('health')) step('health', 'await me.heal();');
  if (has('stars') || has('limit of stars')) step('stars', 'await native.batch([["SET_MAX_WANTED_LEVEL", 0], ["CLEAR_PLAYER_WANTED_LEVEL", "player"]]); await until(async () => (await native.batch([["GET_PLAYER_WANTED_LEVEL", "player"]]))[0] === 0, { timeout: 8000, every: 250, soft: true });');
  if (has('weather') || has('hold on the weather')) step('weather', `await game.weather(${JSON.stringify(LIGHT.weather)}, { freeze: true });`);
  if (has('clock')) step('clock', `await game.setClock(${LIGHT.hours}, ${LIGHT.minutes});`);
  if (has('clock')) step('clock hold', 'await native.batch([["PAUSE_CLOCK", true, false]]);');
  if (has('jobs of the run')) step('traffic', 'await world.population({ traffic: 0, seconds: 3600 }); await world.clear({ radius: 1000, kinds: ["vehicles"] });');
  if (has('place')) step('place', `await (async () => { ${GO(place)} })();`);
  else if (has('heading')) step('heading', `await me.setHeading(${was.heading});`);
  return steps.length ? `const said = []; ${steps.join('\n')} return said;` : null;
}
