// One description of a shot for every way it can be played: a rehearsal, live, or frame by frame. This file knows no game.
//   readShot     what an agent wrote -> the shot, with every mistake said by its place
//   compileShot  the shot and what was looked up for it (clips, voices, drivers) -> the plan of film_plan.mjs, its cues, and
//                what has to be put back
//   chooseWay    which way fits, and why
//   judge        what the frames that were played say: who was out of the picture, who came too late, what stood in the way
// modules/film.mjs does the looking up and the playing.
import { LIMITS } from './film_plan.mjs';

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isVec = v => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isThing = x => !!x && typeof x === 'object' && !Array.isArray(x);
const show = v => { try { return JSON.stringify(v)?.slice(0, 80) ?? String(v); } catch { return String(v); } };
const list = v => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
export class ShotError extends Error {}
const wrong = text => { throw new ShotError(text); };
const only = (o, names, where) => {
  if (!isThing(o)) wrong(`${where} is an object with ${names.join(', ')}, not ${show(o)}`);
  const other = Object.keys(o).filter(k => !names.includes(k));
  if (other.length) wrong(`${where} takes ${names.join(', ')}, not ${other.join(', ')}`);
};
const text = (v, where) => (typeof v === 'string' && v.trim() ? v : wrong(`${where} is words, got ${show(v)}`));
const within = (v, lo, hi, where) => (isNum(v) && v >= lo && v <= hi ? v : wrong(`${where} is ${lo} to ${hi}, got ${show(v)}`));
const oneOf = (v, names, where) => (names.includes(v) ? v : wrong(`${where} is ${names.join(', ')}, not ${show(v)}`));

// What an actor can do. The key that names it holds the main thing; the others are its options.
const PACE = { walk: 1, jog: 2, run: 3 };
export const PACE_MS = { walk: 1.4, jog: 2.9, run: 4.6 };  // metres a second, to tell beforehand what cannot be in time
const PARTS = { full: null, upper: 'Upperbody_filter', arms: '0x52768EF6' };
export const DOES = {
  walk: ['to a point or somebody', ['pace', 'by', 'withinM']],
  turn: ['degrees, a point or somebody', []],
  gesture: ['words, or { dict, clip }', ['seconds', 'part', 'rate', 'loop']],
  say: ['a sentence', ['voice', 'rate', 'volume', 'range']],
  drive: ['to a point', ['speedKmh', 'style', 'route', 'by', 'rolling', 'withinM']],
  lights: ['"on", "off" or "auto"', []],
  getIn: ['a vehicle', ['seat', 'pace', 'by']],
  getOut: ['true', []],
  stop: ['true', []],
};
export const SHOT = ['seconds', 'frames', 'fps', 'world', 'camera', 'spline', 'actors', 'time', 'weather', 'values', 'sound', 'cues', 'hud'];
export const WAYS = ['rehearse', 'live', 'exact'];

export function readShot(desc) {
  only(desc, SHOT, 'the shot');
  const fps = desc.fps ?? 30;
  within(fps, 1, 120, 'fps');
  if (desc.hud !== undefined && typeof desc.hud !== 'boolean') wrong(`hud: true keeps the game's own signs in the picture (stars, texts, the small map), got ${show(desc.hud)}`);
  if ((desc.seconds === undefined) === (desc.frames === undefined)) wrong('the length: seconds, or frames');
  const count = desc.frames ?? Math.round(within(desc.seconds, 1 / fps, 3600, 'seconds') * fps);
  if (!Number.isInteger(count) || count < 1 || count > LIMITS.frames) wrong(`the length: 1 to ${LIMITS.frames} frames, got ${show(count)}`);
  const seconds = count / fps;
  const when = (o, where) => {
    if (!isNum(o.at) || o.at < 0) wrong(`${where}: at is the second at which it happens, got ${show(o.at)}`);
    if (o.at >= seconds) wrong(`${where}: ${o.at} s is not in a shot of ${r3(seconds)} s`);
    return o.at;
  };
  const world = desc.world ?? 'runs';
  oneOf(world, ['runs', 'held'], 'world');
  const actions = [];
  const actors = list(desc.actors).map((a, i) => {
    const where = `actors[${i}]`;
    only(a, ['who', 'name', 'start', 'do', 'keys', 'pos', 'rot', 'heading', 'bones', 'face', 'spline', 'see'], where);
    if (!isThing(a.who)) wrong(`${where}: who is a person, vehicle or prop (what spawn or entity() gave), got ${show(a.who)}`);
    if (a.start !== undefined) {
      only(a.start, ['pos', 'heading'], `${where}.start`);
      if (a.start.pos !== undefined && !isVec(a.start.pos)) wrong(`${where}.start: pos is [x, y, z], got ${show(a.start.pos)}`);
      if (a.start.heading !== undefined && !isNum(a.start.heading)) wrong(`${where}.start: heading is degrees, got ${show(a.start.heading)}`);
    }
    const name = a.name ?? `actor ${i}`;
    let last = -1;
    for (const [k, d] of list(a.do).entries()) {
      const at = `${where}.do[${k}]`;
      if (!isThing(d)) wrong(`${at} is { at, ${Object.keys(DOES).join(' | ')} }, not ${show(d)}`);
      const verbs = Object.keys(d).filter(x => x in DOES);
      if (verbs.length !== 1) wrong(`${at}: ${verbs.length ? `one thing at a time, not ${verbs.join(' and ')}` : `what they do: ${Object.entries(DOES).map(([v, [what]]) => `${v} (${what})`).join(', ')}`}. Anything else goes in cues`);
      const [verb] = verbs, x = { ...d, verb, who: a.who, actor: i, name, where: at };
      only(d, ['at', verb, ...DOES[verb][1]], at);
      when(d, at);
      if (d.at < last) wrong(`${at}: what one actor does goes on in time, and ${d.at} s is before ${last} s`);
      last = d.at;
      check(x, at, seconds);
      actions.push(x);
    }
    const moved = a.keys !== undefined || a.pos !== undefined || a.rot !== undefined || a.heading !== undefined;
    if (moved && a.start) wrong(`${where}: start is for who acts by themselves; keys say where they are from the first frame on`);
    const goes = actions.find(x => x.actor === i && ['walk', 'drive', 'getIn', 'getOut'].includes(x.verb));
    if (moved && goes) wrong(`${where}: keys put them somewhere in every frame, so they cannot ${goes.verb} as well: one or the other`);
    if (a.keys === undefined && !moved && a.bones === undefined && a.face === undefined && !list(a.do).length && !a.start) wrong(`${where}: do (what they do), or keys`);
    return { ...a, name, index: i, acts: list(a.do).length > 0, keyed: moved || a.bones !== undefined };
  });
  const sound = list(desc.sound).map((x, i) => {
    const where = `sound[${i}]`;
    only(x, ['at', 'file', 'on', 'pos', 'volume', 'range', 'loop'], where);
    when(x, where); text(x.file, `${where}: file`);
    if (x.on !== undefined && x.pos !== undefined) wrong(`${where}: on somebody, or at pos, not both`);
    if (x.pos !== undefined && !isVec(x.pos)) wrong(`${where}: pos is [x, y, z], got ${show(x.pos)}`);
    return x;
  });
  const weather = desc.weather === undefined ? [] : list(typeof desc.weather === 'string' ? { at: 0, value: desc.weather } : desc.weather).map((x, i) => {
    only(x, ['at', 'value', 'over'], `weather[${i}]`);
    when(x, `weather[${i}]`); text(x.value, `weather[${i}]: value`);
    if (x.over !== undefined) within(x.over, 0, 600, `weather[${i}]: over`);
    return x;
  });
  for (const [i, c] of list(desc.cues).entries()) if (isThing(c) && c.at !== undefined) when(c, `cues[${i}]`);
  if (world === 'held') {
    const lives = actions[0] ? `${actions[0].where} (${actions[0].verb})` : sound.length ? 'sound' : null;
    if (lives) wrong(`world: "held" stops time for the whole take, and ${lives} needs it to go on: leave world out`);
  }
  return { fps, count, seconds, world, camera: desc.camera, spline: desc.spline, actors, actions, sound, weather, time: desc.time, values: desc.values, cues: list(desc.cues), hud: desc.hud === true };
}
function check(x, at, seconds) {
  const v = x[x.verb];
  if (x.by !== undefined && !(isNum(x.by) && x.by > x.at)) wrong(`${at}: by is the second they are there, after ${x.at}, got ${show(x.by)}`);
  if (x.by > seconds) wrong(`${at}: by ${x.by} s is after the end (${r3(seconds)} s)`);
  if (x.pace !== undefined) oneOf(x.pace, Object.keys(PACE), `${at}: pace`);
  if (x.withinM !== undefined) within(x.withinM, 0.2, 50, `${at}: withinM`);
  if (x.verb === 'walk' && !isVec(v) && !isThing(v)) wrong(`${at}: walk is a point [x, y, z] or somebody, got ${show(v)}`);
  if (x.verb === 'turn' && !isNum(v) && !isVec(v) && !isThing(v)) wrong(`${at}: turn is a heading in degrees, a point or somebody, got ${show(v)}`);
  if (x.verb === 'gesture') {
    if (typeof v !== 'string' && !(isThing(v) && v.dict && v.clip)) wrong(`${at}: gesture is words ("wave hello") or { dict, clip }, got ${show(v)}`);
    if (x.seconds !== undefined) within(x.seconds, 0.1, 600, `${at}: seconds`);
    if (x.rate !== undefined) within(x.rate, 0.05, 10, `${at}: rate`);
    if (x.part !== undefined) oneOf(x.part, Object.keys(PARTS), `${at}: part`);
  }
  if (x.verb === 'say') text(v, `${at}: say`);
  if (x.verb === 'drive') {
    if (!isVec(v)) wrong(`${at}: drive is the point [x, y, z] to drive to, got ${show(v)}`);
    if (x.speedKmh !== undefined) within(x.speedKmh, 3, 400, `${at}: speedKmh`);
    if (x.style !== undefined) oneOf(x.style, Object.keys(STYLES), `${at}: style`);
    if (x.route !== undefined) oneOf(x.route, ['straight', 'road'], `${at}: route`);
  }
  if (x.verb === 'lights') oneOf(v, ['on', 'off', 'auto'], `${at}: lights`);
  if (x.verb === 'getIn' && !isThing(v)) wrong(`${at}: getIn is a vehicle, got ${show(v)}`);
  if (['stop', 'getOut'].includes(x.verb) && v !== true) wrong(`${at}: ${x.verb}: true`);
}
// calm goes round cars and people and does not wait at a red light: which light is on is another one in every take. lawful waits.
const STYLES = { calm: 786475, lawful: 786603, fast: 786468 };
// By the road's lanes a driver turns round when the car stands in the lane of the others, and goes another way in every take. To a
// point that lies ahead he goes straight, which is what "drives in" means and comes out the same each time.
const AHEAD_M = 150, AHEAD_DEG = 35;
const ahead = (from, heading, to) => {
  if (!from || dist(from, to) > AHEAD_M) return false;
  if (heading === undefined) return false;
  const off = Math.atan2(-(to[0] - from[0]), to[1] - from[1]) * 180 / Math.PI - heading;
  return Math.abs(((off + 180) % 360 + 360) % 360 - 180) <= AHEAD_DEG;
};

// ---- To natives and operations -----------------------------------------------------------------
const TALK = 'gm_talking_01_m', TALK_S = 2.7, SHUT = 'gm_mouthup_01';  // as Ped.say: the clip's last second hardly moves the lips
const GO = 0x00104083;
const rad = d => ((((d + 180) % 360) + 360) % 360 - 180) * Math.PI / 180;

// found: { clips: Map(action -> { dict, clip, duration }), voices: Map(action -> { file, seconds, lips: their mouth can follow the words exactly }), mouth: its dictionary,
//          drivers: Map(action -> { ped, car, pos, heading: where the car stands before the shot }), points: Map(action -> [x, y, z]), at: Map(actor index -> [x, y, z]), weather: Map(entry -> hash) }
export function compileShot(shot, found) {
  const cues = [], events = [], after = [], back = [], watch = [], hold = [], loose = new Set(), arrivals = [], near = [], dicts = new Set(), warnings = [], end = shot.seconds;
  const cue = (at, name, c, x) => { if (at < end) { cues.push({ at, name, ...c }); if (x) events.push({ at, name, what: x.verb ?? x.what, ...(x.verb === 'say' ? { seconds: r2(found.voices.get(x).seconds) } : {}), ...(x.who ? { who: x.who, actor: x.actor } : {}) }); } };
  // One car is found twice, as an actor and as what a driver sits in: they are the same by their handle, not as objects.
  const key = x => x.handle ?? x, has = (set, x) => set.some(y => key(y) === key(x)), add = (set, x) => { if (!has(set, x)) set.push(x); };
  for (const a of shot.actors) if (a.see !== false) add(watch, a.who);
  // Until their first step everybody is held at their mark: somebody left alone wanders off before the shot has begun.
  const held = x => found.inside.get(x.actor ?? x.index) ?? x.who;
  for (const a of shot.actors) if ((a.acts || a.start) && !a.keyed) add(hold, held(a));
  const MOVES = ['walk', 'turn', 'drive', 'getIn', 'getOut'];
  const speak = new Map();  // who speaks -> their lines, which the frames themselves show on the lips (face_film.mjs)
  const drove = new Map();  // car -> where its last drive ends
  const free = new Map();  // the last thing that has the whole of each actor, to say when one ends another
  for (const x of shot.actions) {
    const { who, at } = x, label = `${x.name}: ${x.verb}`, still = x.verb === 'drive' ? found.drivers.get(x).car : held(x);
    if ((MOVES.includes(x.verb) || x.part === 'full') && has(hold, still) && !loose.has(key(still))) { loose.add(key(still)); cue(at, `${x.name}: off the mark`, { calls: [['FREEZE_ENTITY_POSITION', still, false]] }); }
    if (x.verb === 'walk') {
      const to = found.points.get(x);
      add(back, who);
      if (!isVec(x.walk)) add(near, x.walk);
      arrivals.push({ who, actor: x.actor, name: label, at, by: x.by, to: isVec(x.walk) ? to : { who: x.walk }, withinM: (x.withinM ?? 1.5) + 0.7 });
      cue(at, label, { calls: [isVec(x.walk) ? ['TASK_GO_TO_COORD_ANY_MEANS', who, to, PACE[x.pace ?? 'walk'], 'none', false, GO, -1] : ['TASK_GO_TO_ENTITY', who, x.walk, -1, x.withinM ?? 1.5, PACE[x.pace ?? 'walk']]] }, x);
      const from = found.at.get(x.actor), far = from && to && dist(from, to) - (x.withinM ?? 1.6), need = far / PACE_MS[x.pace ?? 'walk'];
      const earlier = shot.actions.some(y => y.actor === x.actor && y.at < at && ['walk', 'getIn', 'getOut'].includes(y.verb));
      if (x.by && from && !earlier && need > (x.by - at) * 1.05) warnings.push(`${label}: ${r2(dist(from, to))} m from ${at} s to ${x.by} s is more than they can ${x.pace ?? 'walk'} (about ${r2(at + need)} s): ${x.pace === 'run' ? 'start nearer or earlier' : 'a faster pace, or start nearer or earlier'}`);
    } else if (x.verb === 'turn') {
      cue(at, label, { calls: [isNum(x.turn) ? ['TASK_ACHIEVE_HEADING', who, rad(x.turn), 0] : isVec(x.turn) ? ['TASK_TURN_PED_TO_FACE_COORD', who, x.turn, 0] : ['TASK_TURN_PED_TO_FACE_ENTITY', who, x.turn, -1, -1, -1, -1]] }, x);
    } else if (x.verb === 'gesture') {
      const c = found.clips.get(x), part = x.part ?? 'upper', rate = x.rate ?? 1, long = c.duration ? c.duration / rate : 3, lasts = x.seconds ?? long;
      dicts.add(c.dict);
      cue(at, label, { op: 'anim.play', args: { ped: who, dict: c.dict, clip: c.clip, durationMs: Math.max(1, Math.round(lasts * 1000)), blendIn: 0.2, blendOut: 0.25, rate, flags: [x.loop || lasts > long + 0.05 ? 1 : 0, 1, 0], ...(PARTS[part] ? { filter: PARTS[part] } : {}) } }, x);
      const busy = free.get(x.actor);
      if (part === 'full' && busy && busy.verb === 'walk') warnings.push(`${label} takes the whole body and ends the walk of ${busy.at} s: part: "upper" leaves the legs to it`);
      if (at + lasts > end + 0.05) warnings.push(`${label} lasts ${r2(lasts)} s and the shot ends at ${r2(end)} s, in the middle of it`);
    } else if (x.verb === 'say') {
      const v = found.voices.get(x);
      cue(at, label, { op: 'sound.play', args: { path: v.file, volume: x.volume ?? 1, range: x.range ?? 30, entity: who, offset: [0, 0, 0.7] }, liveOnly: true }, x);
      if (v.lips) speak.set(key(who), { who, lines: [...(speak.get(key(who))?.lines ?? []), { file: v.file, from: at }] });
      else {
        dicts.add(found.mouth);
        for (let t = 0; t < v.seconds - 0.2; t += TALK_S) cue(r3(at + t), `${x.name}: lips`, { op: 'face.play', args: { entity: who, dict: found.mouth, clip: TALK, rank: 10, stands: 1 } });
        cue(r3(at + v.seconds), `${x.name}: lips close`, { calls: [['PLAY_FACIAL_ANIM', who, { joaat: SHUT }, { joaat: found.mouth }]] });
      }
      if (at + v.seconds > end + 0.05) warnings.push(`${label}: the sentence lasts ${r2(v.seconds)} s and the shot ends at ${r2(end)} s, in the middle of it`);
    } else if (x.verb === 'drive') {
      const { ped, car, pos, heading } = found.drivers.get(x), flags = STYLES[x.style ?? 'calm'], last = drove.get(key(car));
      // A second drive begins where the first one ended, with the car pointing the way it came.
      const from = last ? last.to : pos, faces = last ? last.faces : heading, straight = x.route ? x.route === 'straight' : ahead(from, faces, x.drive);
      const far = from && dist(from, x.drive), fits = x.by && far && straight ? Math.min(200, Math.max(5, far / (x.by - at) * 3.6)) : 40;
      const speed = (x.speedKmh ?? fits) / 3.6, stopM = Math.min(7.5, x.withinM ?? 4);
      drove.set(key(car), { to: x.drive, faces: straight && from ? Math.atan2(-(x.drive[0] - from[0]), x.drive[1] - from[1]) * 180 / Math.PI : undefined });
      add(back, car);
      arrivals.push({ who: car, actor: x.actor, name: label, at, by: x.by, to: x.drive, withinM: (x.withinM ?? 4) + 3 });
      after.push([['SET_VEHICLE_FORWARD_SPEED', car, 0, false]]);
      cue(at, label, { calls: [['SET_VEHICLE_ENGINE_ON', car, true, true, false], ...(x.rolling ? [['SET_VEHICLE_FORWARD_SPEED', car, speed, false]] : []),
        ...(straight ? [['TASK_VEHICLE_DRIVE_STRAIGHT_TO_POINT', ped, car, x.drive, speed, stopM, flags, false]]
          : [['TASK_VEHICLE_DRIVE_TO_COORD', ped, car, x.drive, speed, 1, 0, flags, stopM, -1], ['SET_DRIVE_TASK_DRIVING_STYLE', ped, flags]]), ['SET_DRIVE_TASK_CRUISE_SPEED', ped, speed]] }, x);
      after.push([['CLEAR_PED_TASKS', ped, true, true], ['TASK_STAND_STILL', ped, -1]]);
      if (x.by && far && far / speed > (x.by - at) * 1.01) warnings.push(`${label}: ${r2(far)} m from ${at} s to ${x.by} s is more than ${r2(speed * 3.6)} km/h gives (${r2(at + far / speed)} s at the earliest)`);
    } else if (x.verb === 'lights') {
      cue(at, label, { calls: [['SET_VEHICLE_LIGHTS', found.drivers.get(x)?.car ?? who, { on: 2, off: 1, auto: 0 }[x.lights]]] }, x);
      after.push([['SET_VEHICLE_LIGHTS', found.drivers.get(x)?.car ?? who, 0]]);
    } else if (x.verb === 'getIn') {
      add(back, who);
      const seat = x.seat === undefined || x.seat === 'driver' ? -1 : x.seat === 'passenger' ? 0 : x.seat;
      cue(at, label, { calls: [['TASK_ENTER_VEHICLE', who, x.getIn, 20000, seat, PACE[x.pace ?? 'walk'], 1]] }, x);
    } else if (x.verb === 'getOut') {
      add(back, who);
      cue(at, label, { calls: [['TASK_LEAVE_VEHICLE', who, found.drivers.get(x).car, 0, 'none', 0, 0]] }, x);
    } else if (x.verb === 'stop') cue(at, label, { calls: [['CLEAR_PED_TASKS', who, true, true]] }, x);
    if (!['gesture', 'say', 'lights'].includes(x.verb) || x.part === 'full') free.set(x.actor, x);
  }
  for (const a of shot.actors) if (a.acts && !shot.actions.some(x => x.actor === a.index && x.verb === 'drive') && found.people?.has(a.index)) after.push([['CLEAR_PED_TASKS', a.who, true, true], ['TASK_STAND_STILL', a.who, -1]]);
  for (const a of shot.actors) if (a.start && !a.keyed) add(back, a.who);
  for (const w of shot.weather) {
    const hash = found.weather.get(w), over = w.over ?? (w.at ? 2 : 0);
    if (w.at > 0) cue(w.at, `weather ${w.value}`, { calls: [['CLEAR_OVERRIDE_WEATHER'], ['CLEAR_WEATHER_TYPE_PERSIST'], ['SET_WEATHER_TYPE', hash, true, true, over > 0, over, false, true]] }, { what: 'weather' });
  }
  for (const s of shot.sound) cue(s.at, `sound ${s.name ?? String(s.file).split(/[\\/]/).at(-1)}`, { op: 'sound.play', args: { path: s.file, volume: s.volume ?? 1, range: s.range ?? 25, loop: !!s.loop, ...(s.on ? { entity: s.on } : s.pos ? { at: s.pos } : {}) }, liveOnly: true }, { what: 'sound', ...(s.on ? { who: s.on } : {}) });
  for (const c of shot.cues) { cues.push(c); if (isNum(c?.at)) events.push({ at: c.at, name: String(c.name ?? c.op ?? c.call?.[0] ?? c.calls?.[0]?.[0]), what: 'cue' }); }
  cues.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));  // the order of those at one time stays
  events.sort((a, b) => a.at - b.at);
  const film = { frames: shot.count, fps: shot.fps, world: shot.world, ...(shot.camera !== undefined ? { camera: shot.camera } : {}), ...(shot.spline ? { spline: true } : {}),
    actors: [...shot.actors.filter(a => a.keyed || a.face !== undefined).map(a => Object.fromEntries(['who', 'keys', 'pos', 'rot', 'heading', 'bones', 'face', 'spline'].filter(k => a[k] !== undefined).map(k => [k, a[k]]))),
      ...[...speak.values()].map(({ who, lines }) => ({ who, face: { lips: lines } }))],
    ...(shot.time !== undefined ? { time: shot.time } : {}), ...(shot.values !== undefined ? { values: shot.values } : {}), cues, watch: [...new Set([...shot.actors.map(a => a.who), ...back, ...near])] };
  return { film, events, arrivals, after, back, hold, watch, dicts: [...dicts], warnings, hasSound: shot.sound.length > 0 || shot.actions.some(x => x.verb === 'say') };
}

// ---- Which way -----------------------------------------------------------------------------------
// Live has the game's own sound and takes as long as the shot. Exact has every picture right, whatever the game's speed, and no
// time that a sound could be in: it gets the sound of a live take under it.
export function chooseWay(shot, { hasSound = false, final = false, gameFps = null, simulator = false } = {}) {
  if (simulator) return { way: 'rehearse', why: 'the simulator draws nothing: a rehearsal plays the shot and reads it back' };
  const posed = shot.actors.filter(a => a.bones !== undefined || list(a.keys).some(k => k?.bones !== undefined));
  if (final) return { way: 'exact', why: `a final was asked for: every picture is confirmed${hasSound ? ', and the sound of a live take is laid under it' : ''}` };
  if (shot.world === 'held') return { way: 'exact', why: 'time stands still in it (world: "held"), which only exact can do' };
  if (posed.length) return { way: 'exact', why: `the bones of ${posed.map(a => a.name).join(' and ')} are given frame by frame: exact sets them for every picture${hasSound ? ', and lays the sound of a live take under it' : ''}` };
  if (gameFps && gameFps < shot.fps * 0.95) return { way: 'exact', why: `the game runs at ${Math.round(gameFps)} frames a second here and the film has ${shot.fps}: live would repeat pictures` };
  if (shot.fps > 40) return { way: 'exact', why: `${shot.fps} frames a second is more than a live recording gets from the game for certain` };
  if (hasSound) return { way: 'live', why: 'somebody speaks or a sound plays, and live has it as it is heard (final: true films it frame by frame with that sound under it)' };
  if (shot.actions.length) return { way: 'live', why: 'people or cars act by themselves, and live shows that at its own speed with the game\'s sound (final: true for exact pictures)' };
  return { way: 'exact', why: 'a camera and things that are placed for every frame, without a sound of their own: exact gives each picture right' };
}

// ---- What the frames say ---------------------------------------------------------------------------
const AXES = ([p, r, y]) => {
  const [sx, cx, sy, cy, sz, cz] = [p, r, y].flatMap(d => [Math.sin(d * Math.PI / 180), Math.cos(d * Math.PI / 180)]);
  // Order 2: about z, then x, then y. Its columns are right, forward and up.
  return { right: [cz * cy - sz * sx * sy, sz * cy + cz * sx * sy, -cx * sy], forward: [-sz * cx, cz * cx, sx], up: [cz * sy + sz * sx * cy, sz * sy - cz * sx * cy, cx * cy] };
};
// Where a point is in the picture: [x, y] from 0 to 1, or null behind the camera. cam: [x, y, z, pitch, roll, yaw, fov], fov up and down.
export function onScreen(cam, p, aspect = 16 / 9) {
  const { right, forward, up } = AXES(cam.slice(3, 6)), d = p.map((v, i) => v - cam[i]), dot = a => a[0] * d[0] + a[1] * d[1] + a[2] * d[2], deep = dot(forward);
  if (deep < 0.05) return null;
  const h = Math.tan(cam[6] * Math.PI / 360);
  return [0.5 + dot(right) / (deep * h * aspect) / 2, 0.5 - dot(up) / (deep * h) / 2];
}
// Where people and cars are in a frame, a little larger than they are: [left, top, right, bottom] from 0 to 1. row: as below.
export function bodiesIn(row, isCar, aspect = 16 / 9) {
  if (!row?.where || !row.cam) return [];
  return row.where.flatMap((p, i) => {
    if (!p) return [];
    const [long, wide, low, high] = isCar[i] ? [2.7, 1.1, -1, 1.3] : [0.45, 0.45, -1.1, 1], a = (p[3] ?? 0) * Math.PI / 180, dots = [];
    for (const l of [-long, long]) for (const w of [-wide, wide]) for (const z of [low, high]) dots.push(onScreen(row.cam, [p[0] - Math.sin(a) * l + Math.cos(a) * w, p[1] + Math.cos(a) * l + Math.sin(a) * w, p[2] + z], aspect));
    if (dots.some(d => !d)) return dots.some(d => d) ? [[0, 0, 1, 1]] : [];  // partly behind the camera: so near that it may be anywhere
    const box = [Math.min(...dots.map(d => d[0])), Math.min(...dots.map(d => d[1])), Math.max(...dots.map(d => d[0])), Math.max(...dots.map(d => d[1]))].map(v => Math.round(v * 1e4) / 1e4);
    return box[2] < 0 || box[0] > 1 || box[3] < 0 || box[1] > 1 ? [] : [box];
  });
}
const spans = (rows, fits, fps) => {
  const out = [];
  let on = null;
  for (const r of rows) {
    const f = fits(r);
    if (f === undefined) continue;
    if (f) { if (on && on.what === f) on.to = r.frame; else out.push(on = { from: r.frame, to: r.frame, what: f }); } else on = null;
  }
  return out.map(s => ({ fromS: r2(s.from / fps), toS: r2((s.to + 1) / fps), what: s.what }));
};
// rows: { frame, at, cam, where: [[x, y, z, heading]], seen: [[who, clear, by]], through?, confirmed, why? } as the game gave them.
// arrivals: [{ who (its place in rows.where), name, at, by, to: point | { who }, withinM }]
export function judge({ rows, fps, seconds, watch, names, events = [], arrivals = [], cues = [], missed = 0, way = 'rehearse', heights = [] }) {
  const problems = [], say = (at, text) => problems.push({ at, text }), seen = rows.filter(r => r.where && r.cam).sort((a, b) => a.frame - b.frame);
  const ok = p => p && p[0] > 0.02 && p[0] < 0.98 && p[1] > 0.02 && p[1] < 0.98, up = (p, z) => [p[0], p[1], p[2] + z];
  const visible = [];
  const outside = (r, w) => { const p = r.where[w]; return !p || ![0, heights[w] ?? 0.6].some(z => ok(onScreen(r.cam, up(p, z)))); };
  for (const w of watch) {
    const out = spans(seen, r => (outside(r, w) ? 'out of the picture' : null), fps), hid = spans(seen, r => { const s = r.seen?.find(q => q[0] === w); return s ? (s[1] || outside(r, w) ? null : `behind ${s[2]}`) : undefined; }, fps);
    const inS = seconds - out.reduce((n, s) => n + s.toS - s.fromS, 0);
    visible.push({ name: names[w], inPictureS: r2(Math.max(0, inS)), out: out.map(({ fromS, toS }) => [fromS, toS]), hidden: hid.map(({ fromS, toS, what }) => [fromS, toS, what]) });
    if (seen.length && inS < 0.05) { say(0, `${names[w]} is never in the picture`); continue; }
    // Coming in from the side is what a car does; going out while there is something to see is what goes wrong.
    for (const s of out) if (s.fromS > 0.05 && s.toS < seconds - 0.05 && s.toS - s.fromS > 0.3) say(s.fromS, `${names[w]} is out of the picture from ${s.fromS} to ${s.toS} s`);
    for (const s of hid) if (s.toS - s.fromS > 0.4) say(s.fromS, `${names[w]} stands ${s.what} from ${s.fromS} to ${s.toS} s: the camera does not see them`);
  }
  for (const e of events) {
    if (e.index === undefined || !['gesture', 'say', 'getIn', 'getOut'].includes(e.what)) continue;
    const r = seen.find(q => q.at >= e.at + 0.3) ?? seen.at(-1), s = r && [...seen].reverse().find(q => q.frame <= r.frame && q.seen?.some(k => k[0] === e.index))?.seen.find(k => k[0] === e.index);
    if (r && outside(r, e.index)) say(e.at, `${e.name} (${e.at} s) happens out of the picture`);
    else if (s && !s[1]) say(e.at, `${e.name} (${e.at} s) happens behind ${s[2]}`);
  }
  for (const s of spans(seen, r => r.through || null, fps)) say(s.fromS, `the camera goes through ${s.what} at ${s.fromS} s`);
  const came = arrivals.map(a => {
    const from = seen.filter(r => r.at >= a.at), off = r => { const to = Array.isArray(a.to) ? a.to : r.where[a.to.who]; return Math.hypot(r.where[a.who][0] - to[0], r.where[a.who][1] - to[1]); };
    const there = from.find(r => off(r) <= a.withinM), left = from.length ? r2(Math.min(...from.map(off))) : null, at = there ? r2(there.at) : null;
    if (from.length && !there && a.by) say(a.by, `${a.name} is not there at ${a.by} s, nor later: ${left} m short`);
    else if (a.by && at > a.by + 0.1) say(a.by, `${a.name} arrives at ${at} s, ${r2(at - a.by)} s late`);
    // Nobody said when, but somebody who has not got nearer in all that time did not set off.
    else if (from.length && !there && from.at(-1).at - a.at >= 2 && off(from[0]) - left < 1) say(a.at, `${a.name} (${a.at} s) does not get under way: ${left} m short to the end`);
    return { name: a.name, ...(a.by ? { by: a.by } : {}), arrivedAt: at, nearestM: left };
  });
  for (const c of cues) if (c.state === 'failed' || c.state === 'refused' || c.state === 'unsupported') say(c.at, `${c.cue} (${c.at} s) did not happen: ${c.reason || c.state}`);
  if (missed > rows.length * 0.03 && way !== 'exact') say(0, `the game was slower than the film: ${missed} of ${rows.length} frames have no moment of their own. Exact has every one`);
  const bad = rows.filter(r => !r.confirmed && !/slower than the film/.test(r.why ?? ''));
  if (bad.length) say(bad[0].frame / fps, `${bad.length} frame${bad.length > 1 ? 's do' : ' does'} not stand as asked, the first at ${r2(bad[0].frame / fps)} s: ${bad[0].why ?? 'not read back'}`);
  return { problems: problems.sort((a, b) => a.at - b.at).map(p => p.text), visible, arrivals: came };
}

// ---- Gestures ------------------------------------------------------------------------------------
// The game's own gestures of people who stand and talk, half a second to some seconds long. Their names say mood, movement and
// where the hands go (neutr_wave_frontmid_r_001). Everything else in the game's files under such a word belongs to a story scene.
export const GESTURES = ['male', 'kai', 'wyman', 'dj'].map(n => `gameplay@gestures@scripted@${n}@generic@standing`);
const MOVES = { wave: ['wave', 'hello', 'greet', 'greeting', 'goodbye', 'bye', 'hi'], shrug: ['shrug', 'dunno', 'whatever'], point: ['point', 'pointing', 'there', 'show'], punct: ['talk', 'talking', 'explain', 'explaining', 'emphasis', 'emphasize', 'speak', 'speaking', 'gesture', 'gesturing', 'argue'],
  appease: ['calm', 'appease', 'sorry', 'relax', 'easy', 'apologize'], dismiss: ['dismiss', 'refuse', 'reject'], nod: ['nod', 'agree'], laugh: ['laugh'], fistpump: ['fistpump', 'cheer', 'pump'], handsup: ['surrender', 'handsup'], open_arms: ['welcome', 'open'], facescratch: ['think', 'thinking', 'ponder'], nosescratch: ['nose'], bellyscratch: ['belly'], leanback: ['surprised', 'surprise', 'startled'], hand_chest: ['chest', 'grateful', 'thank', 'thanks'], pointself: ['myself'], pointup: ['up'], look_left: ['left'], look_right: ['right'] };
const MOODS = { pos: ['happy', 'friendly', 'glad', 'positive', 'yes'], neg: ['negative', 'annoyed', 'no'], ang: ['angry', 'furious'], frustr: ['frustrated'], con: ['confused', 'unsure'], neutr: [] };
// dicts: [{ dict, clips: [{ clip, duration }] }] of GESTURES. The best clip for the words, or null.
export function pickGesture(words, dicts) {
  const said = String(words).toLowerCase().match(/[a-z]+/g) ?? [], has = l => l.some(w => said.includes(w));
  const moves = Object.keys(MOVES).filter(m => said.includes(m.replace('_', '')) || has(MOVES[m])), moods = Object.keys(MOODS).filter(m => has(MOODS[m]));
  // "Wave hello" is one movement; where the words name two, the one that is not just talking.
  const want = moves.length > 1 ? moves.filter(m => m !== 'punct') : moves;
  if (!want.length && moods.length) want.push('punct');
  let best = null;
  for (const [i, d] of dicts.entries()) for (const c of d.clips) {
    const parts = `_${c.clip.toLowerCase()}_`, hit = want.filter(m => parts.includes(`_${m}`)).length;
    if (!hit) continue;
    const plain = (parts.match(/_[a-z]+/g) ?? []).length, score = hit * 10 + (moods.some(m => parts.includes(`_${m}_`)) ? 6 : /_neutr_/.test(parts) && !moods.length ? 2 : 0) - i - plain * 0.1 - (/dismiss/.test(parts) && !want.includes('dismiss') ? 5 : 0);
    if (!best || score > best.score) best = { dict: d.dict, clip: c.clip, duration: c.duration, score };
  }
  return best && { dict: best.dict, clip: best.clip, duration: best.duration };
}

// How far two plays of one shot are apart: where everybody and the camera were at the same second.
export function apart(a, b, names) {
  const at = (rows, t, pick) => {
    const i = rows.findIndex(r => r.at >= t), y = rows[i], x = rows[Math.max(0, i - 1)];
    if (i < 0) return null;
    const p = pick(x), q = pick(y), u = y.at > x.at ? (t - x.at) / (y.at - x.at) : 0;
    return p && q && p.map((v, k) => v + (q[k] - v) * Math.max(0, Math.min(1, u)));
  };
  const sort = r => r.filter(q => q.where && q.cam).sort((m, n) => m.at - n.at), x = sort(a), y = sort(b);
  const worst = pick => {
    let m = 0, when = 0, sum = 0, n = 0;
    for (const r of x) { const q = at(y, r.at, pick), p = pick(r); if (!p || !q) continue; const d = dist(p, q); sum += d; ++n; if (d > m) m = d, when = r.at; }
    return n ? { worstM: r3(m), atS: r2(when), meanM: r3(sum / n) } : null;
  };
  if (!x.length || !y.length) return null;
  return { camera: worst(r => r.cam.slice(0, 3)), who: Object.fromEntries(names.map((n, i) => [n, worst(r => r.where[i]?.slice(0, 3))])) };
}
