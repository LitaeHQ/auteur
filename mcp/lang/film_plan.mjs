// A shot for filming frame by frame, worked out without the game: what an agent hands over (keys, or the state of each
// frame) becomes the whole state of every frame, and what is wrong with it is said before anything in the game is touched.
// modules/film.mjs turns the result into requests.
import { createHash } from 'node:crypto';
import { BONES } from './modules/dynamics.mjs';
import { faceAt, faceKeys, faceNext, faceOf } from './face_film.mjs';

export const LIMITS = { frames: 20000, who: 64, bones: 64, fov: [10, 130], move: 1, scale: [0.1, 4] };
const EASES = ['linear', 'smooth', 'in', 'out'];

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(isNum);
const show = v => { try { return JSON.stringify(v)?.slice(0, 80) ?? String(v); } catch { return String(v); } };
const list = v => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
class Wrong extends Error {}
const wrong = text => { throw new Wrong(text); };
const only = (o, names, where) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) wrong(`${where} is an object with ${names.join(', ')}, not ${show(o)}`);
  const other = Object.keys(o).filter(k => !names.includes(k));
  if (other.length) wrong(`${where} takes ${names.join(', ')}, not ${other.join(', ')}`);
};

export const boneName = b => BONES[b] || (/^[A-Z]{2,8}_[A-Z0-9_]+$/i.test(String(b)) ? String(b).toUpperCase() : null);

// Pitch and yaw (degrees) of a camera at `from` that looks at `to`; a roll goes beside them.
export function aimed(from, to, roll = 0) {
  const d = to.map((v, i) => v - from[i]), far = Math.hypot(...d);
  if (!(far > 1e-4)) return null;
  const deg = 180 / Math.PI;
  return [Math.asin(Math.max(-1, Math.min(1, d[2] / far))) * deg, roll, Math.atan2(-d[0], d[1]) * deg];
}

// ---- Keys ------------------------------------------------------------------------------------
const turnTo = (from, to) => from + ((((to - from) % 360) + 540) % 360) - 180;  // the short way round
const eased = { linear: u => u, smooth: u => u * u * (3 - 2 * u), in: u => u * u, out: u => u * (2 - u) };

// One channel (a vector or a number) through its keys [{ at, v, ease, cut }], as the timeline does it: before the first
// key the first, after the last the last; ease belongs to the key that is reached; a cut jumps to it.
export function sample(keys, t, { spline = false } = {}) {
  let i = keys.findIndex(k => k.at > t + 1e-9);
  if (i === 0) return keys[0].v;
  if (i < 0) i = keys.length;
  const a = keys[i - 1], b = keys[i];
  if (!b || b.cut) return a.v;
  const u = eased[b.ease || 'linear']((t - a.at) / (b.at - a.at));
  const p = i < 2 || a.cut ? a : keys[i - 2], q = !keys[i + 1] || keys[i + 1].cut ? b : keys[i + 1];
  const mix = n => {
    const [x, y] = [n(a.v), n(b.v)];
    if (!spline) return x + (y - x) * u;
    const [m, o] = [n(p.v), n(q.v)];
    return x + 0.5 * u * ((y - m) + u * ((2 * m - 5 * x + 4 * y - o) + u * (3 * (x - y) + o - m)));
  };
  return Array.isArray(a.v) ? a.v.map((_, k) => mix(v => v[k])) : mix(v => v);
}

const timing = ['at', 'frame', 'ease', 'cut'];
function timed(keys, fps, where, last) {
  let before = -1;
  return keys.map((k, i) => {
    const at = k.frame !== undefined ? k.frame / fps : k.at ?? (i ? undefined : 0);
    if (k.frame !== undefined && k.at !== undefined) wrong(`${where}[${i}]: at (seconds) or frame, not both`);
    if (!isNum(at) || at < 0) wrong(`${where}[${i}]: at is the time in seconds (or frame: its number), got ${show(k.at ?? k.frame)}`);
    if (at <= before) wrong(`${where}[${i}]: keys go on in time, and ${at} s is not after ${before} s`);
    if (k.ease !== undefined && !EASES.includes(k.ease)) wrong(`${where}[${i}]: ease is ${EASES.join(', ')}, not ${show(k.ease)}`);
    if (at > last + 1e-6) wrong(`${where}[${i}]: ${at} s is after the last frame (${Math.round(last * 1000) / 1000} s)`);
    before = at;
    return { ...k, at };
  });
}
// The keys that say something about one channel. Angles go the short way from key to key.
function channel(keys, pick, turns = false) {
  const out = [];
  for (const k of keys) {
    let v = pick(k);
    if (v === undefined) continue;
    const was = out.at(-1)?.v;
    if (turns && was !== undefined && !k.cut) v = Array.isArray(v) ? v.map((x, i) => turnTo(was[i], x)) : turnTo(was, v);
    out.push({ at: k.at, v, ease: k.ease, cut: k.cut });
  }
  return out.length ? out : null;
}

// ---- What one state may say ------------------------------------------------------------------
const CAM = ['pos', 'from', 'target', 'rot', 'fov', 'roll'];
// Somebody a camera goes by: an entity, or { entity, bone?, offset? }. Where they are is read in the game, in every frame.
const isThing = x => !!x && typeof x === 'object' && !Array.isArray(x);
// A plain object, also one of a script: that runs in a realm with an Object.prototype of its own.
export const bareObject = x => { const p = isThing(x) && Object.getPrototypeOf(x); return p === null || (!!p && Object.getPrototypeOf(p) === null); };
function byWhom(x, where) {
  if (!bareObject(x) || !('entity' in x)) {
    if (bareObject(x) && Object.keys(x).some(k => ['x', 'bone', 'offset', 'pos'].includes(k))) wrong(`${where} is a point [x, y, z], an entity, or { entity, bone, offset }, got ${show(x)}`);
    return { entity: x, bone: undefined, offset: [0, 0, 0] };
  }
  only(x, ['entity', 'bone', 'offset'], where);
  if (!isThing(x.entity)) wrong(`${where}: entity is a person, vehicle or prop, got ${show(x.entity)}`);
  if (x.offset !== undefined && !isVec(x.offset)) wrong(`${where}: offset is [x, y, z] in metres of the world, got ${show(x.offset)}`);
  if (x.bone !== undefined && typeof x.bone !== 'string') wrong(`${where}: bone is a name ("head"), got ${show(x.bone)}`);
  return { entity: x.entity, bone: x.bone, offset: x.offset ?? [0, 0, 0] };
}
function camera(c, where) {
  if (c.pos !== undefined && !isVec(c.pos)) wrong(`${where}: pos is [x, y, z], got ${show(c.pos)}${isThing(c.pos) ? ' (from: the entity, and pos how far from it)' : ''}`);
  if (c.from !== undefined && !isThing(c.from)) wrong(`${where}: from is an entity (pos is then how far from it, in metres of the world), got ${show(c.from)}`);
  if (c.from !== undefined && !c.pos) wrong(`${where}: from goes with pos: how far from it the camera stands`);
  if (c.target !== undefined && !isVec(c.target) && !isThing(c.target)) wrong(`${where}: target is a point [x, y, z], an entity, or { entity, bone, offset }, got ${show(c.target)}`);
  if (c.rot !== undefined && !isVec(c.rot)) wrong(`${where}: rot is [pitch, roll, yaw] in degrees, got ${show(c.rot)}`);
  if (c.target && c.rot) wrong(`${where}: target or rot, not both`);
  if (c.fov !== undefined && !(isNum(c.fov) && c.fov >= LIMITS.fov[0] && c.fov <= LIMITS.fov[1])) wrong(`${where}: fov is ${LIMITS.fov.join(' to ')} degrees, got ${show(c.fov)}`);
  if (c.roll !== undefined && !isNum(c.roll)) wrong(`${where}: roll is degrees, got ${show(c.roll)}`);
}
function bonesOf(spec, where) {
  only(spec, Object.keys(spec || {}), where);
  const out = {};
  for (const [b, v] of Object.entries(spec)) {
    const name = boneName(b);
    if (!name) wrong(`${where}: no bone "${b}". Names: ${Object.keys(BONES).join(', ')}, or a bone of the body (SKEL_...)`);
    if (out[name]) wrong(`${where}: ${name} is given twice`);
    const s = Array.isArray(v) ? { rot: v } : v;
    only(s, ['rot', 'move', 'scale'], `${where}.${b}`);
    if (s.rot === undefined && s.move === undefined && s.scale === undefined) wrong(`${where}.${b}: give rot, move or scale`);
    if (s.rot !== undefined && !isVec(s.rot)) wrong(`${where}.${b}: rot is [x, y, z] degrees about the bone's own axes, got ${show(s.rot)}`);
    if (s.move !== undefined && !(isVec(s.move) && Math.hypot(...s.move) <= LIMITS.move)) wrong(`${where}.${b}: move is [x, y, z] metres, ${LIMITS.move} at most, got ${show(s.move)}`);
    const scale = isNum(s.scale) ? [s.scale, s.scale, s.scale] : s.scale;
    if (scale !== undefined && !(isVec(scale) && scale.every(x => x >= LIMITS.scale[0] && x <= LIMITS.scale[1]))) wrong(`${where}.${b}: scale is ${LIMITS.scale.join(' to ')}, got ${show(s.scale)}`);
    out[name] = { ...(s.rot ? { rot: s.rot } : {}), ...(s.move ? { move: s.move } : {}), ...(scale ? { scale } : {}) };
  }
  return out;
}
const ACTOR = ['pos', 'rot', 'heading', 'bones', 'face'];
function actor(a, where) {
  if (a.pos !== undefined && !isVec(a.pos)) wrong(`${where}: pos is [x, y, z], got ${show(a.pos)}`);
  if (a.rot !== undefined && !isVec(a.rot)) wrong(`${where}: rot is [pitch, roll, yaw] in degrees, got ${show(a.rot)}`);
  if (a.heading !== undefined && !isNum(a.heading)) wrong(`${where}: heading is degrees, got ${show(a.heading)}`);
  if (a.rot && a.heading !== undefined) wrong(`${where}: rot or heading, not both`);
  return { ...(a.pos ? { pos: a.pos } : {}), ...(a.rot ? { rot: a.rot } : a.heading !== undefined ? { rot: [0, 0, a.heading] } : {}), ...(a.bones ? { bones: bonesOf(a.bones, `${where}.bones`) } : {}), ...(a.face !== undefined ? { face: faceOf(a.face, `${where}: face`, wrong) } : {}) };
}
const hour = (h, where) => (isNum(h) && h >= 0 && h <= 48 ? h : wrong(`${where} is the hour of the day, 0 to 24 (18.5 is half past six; past 24 is the next day), got ${show(h)}`));

const OPTIONS = ['watch', 'frames', 'seconds', 'fps', 'camera', 'spline', 'actors', 'time', 'values', 'cues', 'each', 'world'];

// The whole shot. `view` is the camera as it is now, for a shot that gives none (null: it is not known here).
// Gives { ok, errors, warnings, fps, count, frames: [{ cam, who: [{ pos?, rot?, bones? }], time?, set }], who, values, cues, world, hash }.
export function planFilm(shot, { view = null } = {}) {
  const warnings = [];
  try {
    only(shot, OPTIONS, 'the shot');
    const fps = shot.fps ?? 30, world = shot.world ?? 'held';
    if (!(isNum(fps) && fps >= 1 && fps <= 120)) wrong(`fps is 1 to 120, got ${show(fps)}`);
    if (!['held', 'runs'].includes(world)) wrong(`world is "held" (time stands still for the whole take) or "runs" (it goes on by one frame of the film at a time), not ${show(world)}`);
    if (shot.frames !== undefined && shot.seconds !== undefined) wrong('frames or seconds, not both');
    const each = shot.each, given = Array.isArray(each) ? each.length : undefined;
    if (each !== undefined && typeof each !== 'function' && !Array.isArray(each)) wrong('each is a list with the state of every frame, or a function ({ frame, t, u }) => state');
    const count = shot.frames ?? (shot.seconds !== undefined ? Math.round(shot.seconds * fps) : given);
    if (!Number.isInteger(count) || count < 1 || count > LIMITS.frames) wrong(`the length: frames (1 to ${LIMITS.frames}) or seconds, got ${show(shot.frames ?? shot.seconds)}`);
    if (given !== undefined && given !== count) wrong(`each has ${given} states for ${count} frames`);
    if (each && ['camera', 'actors', 'time'].some(k => shot[k] !== undefined)) wrong('each gives the camera, the actors and the time of every frame itself: not beside camera, actors or time');
    const last = (count - 1) / fps;

    const who = [], index = new Map();
    const person = (x, where) => {
      if (!isThing(x)) wrong(`${where}: who is a person, vehicle or prop (what spawn or entity() gave), got ${show(x)}`);
      const id = x.handle ?? x;  // two objects can stand for one entity
      if (!index.has(id)) { if (who.length >= LIMITS.who) wrong(`at most ${LIMITS.who} actors`); index.set(id, who.length); who.push(x); }
      return index.get(id);
    };
    for (const [i, x] of list(shot.watch).entries()) person(x, `watch[${i}]`);
    // What the camera goes by. A place by somebody is a vector too: a point, and after it how much of each anchor is added.
    // So everything between two keys (ease, spline, from one person to another) is worked out as for a point.
    const anchors = [], anchorOf = (x, where) => {
      const { entity, bone, offset } = byWhom(x, where), at = person(entity, where);
      let i = anchors.findIndex(a => a.who === at && a.bone === bone);
      if (i < 0) { if (anchors.length >= 16) wrong('the camera goes by at most 16 people or things'); i = anchors.push({ who: at, ...(bone !== undefined ? { bone } : {}) }) - 1; }
      return { i, offset };
    };
    const spot = (point, thing, where) => {
      if (thing === undefined) return { at: point, on: [] };
      const { i, offset } = anchorOf(thing, where);
      return { at: point ? point.map((v, k) => v + offset[k]) : offset, on: [[i, 1]] };
    };
    const standOf = (c, where) => c.pos && spot(c.pos, c.from, `${where}: from`);
    const lookOf = (c, where) => c.target && (isVec(c.target) ? spot(c.target, undefined, where) : spot(null, c.target, `${where}: target`));
    const flat = p => p && [...p.at, ...anchors.map((_, i) => p.on.find(o => o[0] === i)?.[1] ?? 0)];
    const back = v => v && (Array.isArray(v) ? { at: v.slice(0, 3), on: v.slice(3).flatMap((w, i) => (Math.abs(w) > 1e-6 ? [[i, w]] : [])) } : v);

    const values = list(shot.values).map((v, i) => {
      const where = `values[${i}]`;
      only(v, ['name', 'call', 'read', 'restore', 'tolerance', 'keys', 'value'], where);
      if (!Array.isArray(v.call) || v.call.filter(a => a === '$value').length !== 1) wrong(`${where}: call is ["NATIVE", ...arguments] with "$value" once`);
      if (!isNum(v.restore)) wrong(`${where}: restore is the number to put back afterwards`);
      if (v.read !== undefined && !Array.isArray(v.read)) wrong(`${where}: read is ["NATIVE", ...arguments]`);
      const keys = v.keys ? timed(v.keys, fps, `${where}.keys`, last) : v.value !== undefined ? [{ at: 0, value: v.value }] : null;
      if (!keys && !each) wrong(`${where}: keys: [{ at, value }]`);
      for (const [k, x] of (keys || []).entries()) { only(x, [...timing, 'value'], `${where}.keys[${k}]`); if (!isNum(x.value)) wrong(`${where}.keys[${k}]: value is a number, got ${show(x.value)}`); }
      return { name: String(v.name ?? v.call[0]), call: v.call, read: v.read, restore: v.restore, tolerance: v.tolerance ?? 0.01, keys: keys && channel(keys, k => k.value) };
    });
    if (new Set(values.map(v => v.name)).size !== values.length) wrong('values: every one has a name of its own');

    let states;
    if (each) {
      let was = null;
      states = Array.from({ length: count }, (_, n) => {
        const where = `frame ${n}`, t = n / fps;
        const s = typeof each === 'function' ? each({ frame: n, t, u: count > 1 ? n / (count - 1) : 0, fps }) : each[n];
        if (s && typeof s.then === 'function') wrong('each answers at once: look things up before the shot, not in it');
        only(s, ['camera', 'actors', 'time', 'values'], where);
        if (s.camera) { only(s.camera, CAM, `${where}: camera`); camera(s.camera, `${where}: camera`); }
        const cam = { ...was?.cam, ...s.camera };
        delete cam.from;
        if (s.camera?.pos) cam.pos = standOf(s.camera, `${where}: camera`);
        if (s.camera?.target) cam.target = lookOf(s.camera, `${where}: camera`);
        if (s.camera?.rot) delete cam.target;
        if (s.camera?.target) delete cam.rot;
        const parts = [...(was?.who ?? [])], faces = new Map();
        for (const [i, a] of list(s.actors).entries()) {
          only(a, ['who', ...ACTOR], `${where}: actors[${i}]`);
          const at = person(a.who, `${where}: actors[${i}]`), now = actor(a, `${where}: actors[${i}]`);
          for (const k of ['pos', 'rot']) if (n && now[k] && !parts[at]?.[k]) wrong(`${where}: actors[${i}] begins to have ${k} here: give it from frame 0 on, or the frames before are not said`);
          for (const b of Object.keys(now.bones ?? {})) if (n && !parts[at]?.bones?.[b]) wrong(`${where}: actors[${i}] begins to turn ${b} here: give it from frame 0 on ([0, 0, 0] leaves it as it is)`);
          if (now.face) faces.set(at, now.face);
          parts[at] = { ...parts[at], ...now, ...(now.bones || parts[at]?.bones ? { bones: { ...parts[at]?.bones, ...now.bones } } : {}) };
        }
        for (const [at, p] of parts.entries()) if (p && (faces.has(at) || was?.who[at]?.face)) parts[at] = { ...p, face: faceNext(was?.who[at]?.face, faces.get(at), n, t, `${where}: actor ${at}`, wrong) };
        const set = { ...was?.set };
        for (const [name, v] of Object.entries(s.values ?? {})) {
          if (!values.some(x => x.name === name)) wrong(`${where}: values.${name} is not among the shot's values`);
          if (!isNum(v)) wrong(`${where}: values.${name} is a number, got ${show(v)}`);
          set[name] = v;
        }
        if (s.time !== undefined) hour(s.time, `${where}: time`);
        return (was = { cam, who: parts, time: s.time ?? was?.time, set });
      });
      for (const v of values) if (v.keys) for (const [n, s] of states.entries()) s.set[v.name] = sample(v.keys, n / fps);
      if (states.some(s => s.time !== undefined) && states[0].time === undefined) wrong('time begins after frame 0: give it from frame 0 on');
    } else {
      const cams = shot.camera === undefined ? null : timed(list(shot.camera), fps, 'camera', last);
      for (const [i, c] of (cams ?? []).entries()) { only(c, [...timing, ...CAM], `camera[${i}]`); camera(c, `camera[${i}]`); }
      if (cams && new Set(cams.flatMap(c => (c.target ? ['target'] : c.rot ? ['rot'] : []))).size > 1) wrong('camera: all keys have a target, or all have a rot');
      const stands = cams?.map((c, i) => standOf(c, `camera[${i}]`)), looks = cams?.map((c, i) => lookOf(c, `camera[${i}]`));
      const lens = cams && { pos: channel(cams, k => flat(stands[cams.indexOf(k)])), target: channel(cams, k => flat(looks[cams.indexOf(k)])), rot: channel(cams, k => k.rot, true), fov: channel(cams, k => k.fov), roll: channel(cams, k => k.roll) };
      const spline = !!shot.spline;
      const actors = list(shot.actors).map((a, i) => {
        const where = `actors[${i}]`;
        only(a, ['who', 'keys', 'spline', ...ACTOR], where);
        if (a.keys && ACTOR.some(k => a[k] !== undefined)) wrong(`${where}: keys, or one state, not both`);
        const at = person(a.who, where), raw = a.keys ?? [Object.fromEntries(ACTOR.filter(k => a[k] !== undefined).map(k => [k, a[k]]))];
        if (!Array.isArray(raw) || !raw.length) wrong(`${where}: keys: [{ at, pos, rot | heading, bones, face }]`);
        const keys = timed(raw, fps, `${where}.keys`, last).map((k, n) => { only(k, [...timing, ...ACTOR], `${where}.keys[${n}]`); return { at: k.at, ease: k.ease, cut: k.cut, ...actor(k, `${where}.keys[${n}]`) }; });
        const bones = [...new Set(keys.flatMap(k => Object.keys(k.bones ?? {})))];
        return { at, spline: a.spline ?? spline, pos: channel(keys, k => k.pos), rot: channel(keys, k => k.rot, true), face: faceKeys(keys, channel, where, wrong),
          bones: Object.fromEntries(bones.map(b => [b, Object.fromEntries(['rot', 'move', 'scale'].map(c => [c, channel(keys, k => k.bones?.[b]?.[c])]).filter(([, v]) => v))])) };
      });
      const times = shot.time === undefined ? null : isNum(shot.time) ? [{ at: 0, v: hour(shot.time, 'time') }]
        : channel(timed(list(shot.time), fps, 'time', last).map((k, i) => { only(k, [...timing, 'value'], `time[${i}]`); hour(k.value, `time[${i}].value`); return k; }), k => k.value);
      states = Array.from({ length: count }, (_, n) => {
        const t = n / fps, cam = {}, parts = [];
        if (n && cams?.some(k => k.cut && k.at <= t + 1e-9 && k.at > (n - 1) / fps + 1e-9)) cam.cut = true;
        for (const [k, keys] of Object.entries(lens ?? {})) if (keys) cam[k] = sample(keys, t, { spline: spline && (k === 'pos' || k === 'target') });
        for (const a of actors) {
          const was = parts[a.at] ?? {};
          const now = { ...(a.pos ? { pos: sample(a.pos, t, a) } : {}), ...(a.rot ? { rot: sample(a.rot, t) } : {}), ...(a.face ? { face: { ...was.face, ...faceAt(a.face, t, sample) } } : {}) };
          const bones = Object.fromEntries(Object.entries(a.bones).map(([b, chans]) => [b, Object.fromEntries(Object.entries(chans).map(([c, keys]) => [c, sample(keys, t)]))]));
          parts[a.at] = { ...was, ...now, ...(Object.keys(bones).length || was.bones ? { bones: { ...was.bones, ...bones } } : {}) };
        }
        return { cam, who: parts, ...(times ? { time: sample(times, t) } : {}), set: Object.fromEntries(values.map(v => [v.name, sample(v.keys, t)])) };
      });
    }

    // The camera of every frame, whole: what the shot leaves out is as it is now.
    let lookFrom = false;
    for (const [n, s] of states.entries()) {
      const c = s.cam, from = back(c.pos), to = back(c.target), pos = from?.at ?? view?.pos, fov = c.fov ?? view?.fov ?? 50, cut = c.cut ? { cut: true } : {};
      if (!pos) wrong('the camera has no pos (outside the game the view is not known)');
      if (to && (to.on.length || from?.on.length)) {
        s.cam = { pos, rot: [0, 0, 0], fov, ...(from?.on.length ? { on: from.on } : {}), aim: to.at, aimOn: to.on, roll: c.roll ?? 0, ...cut };
        continue;
      }
      const rot = to ? aimed(pos, to.at, c.roll ?? 0) : c.rot ? [c.rot[0], c.roll ?? c.rot[1], c.rot[2]] : view?.rot && [view.rot[0], c.roll ?? view.rot[1], view.rot[2]];
      if (!rot) wrong(c.target ? `frame ${n}: the camera is in its own target` : 'the camera needs a target or a rot');
      if (Math.abs(rot[0]) > 89.5 && !lookFrom) { lookFrom = true; warnings.push(`frame ${n}: the camera looks straight up or down, where its yaw means nothing`); }
      s.cam = { pos, rot, fov, ...(from?.on.length ? { on: from.on } : {}), ...cut };
    }
    if (values.some(v => states.some(s => s.set[v.name] === undefined))) wrong('values: every one has a number from frame 0 on');
    const acting = new Set(states.flatMap(s => s.who.flatMap((a, i) => (a ? [i] : []))));
    for (const [i] of who.entries()) {
      if (!acting.has(i)) continue;  // only looked at
      const n = Object.keys(states[0].who[i]?.bones ?? {}).length;
      if (n > LIMITS.bones) wrong(`actors: at most ${LIMITS.bones} bones of one body, not ${n}`);
      if (!['pos', 'rot', 'bones', 'face'].some(k => states[0].who[i]?.[k])) wrong('actors: every one has a pos, a rot, a heading, bones or a face');
    }
    // A step no film makes: mostly a typing error in one key.
    for (let n = 1; n < states.length; n++) for (const [i, a] of states[n].who.entries()) {
      const b = states[n - 1].who[i], far = a?.pos && b?.pos ? Math.hypot(...a.pos.map((v, k) => v - b.pos[k])) : 0;
      if (far * fps > 150 && warnings.length < 12) warnings.push(`frame ${n}: actor ${i} goes ${Math.round(far * 10) / 10} m in one frame`);
    }
    const cues = list(shot.cues).map((c, i) => {
      only(c, ['at', 'frame', 'call', 'calls', 'op', 'args', 'liveOnly', 'name'], `cues[${i}]`);
      const [k] = timed([c], fps, `cues[${i}]`, last);
      const frame = Math.min(count - 1, Math.ceil(k.at * fps - 1e-6));
      if (c.op !== undefined) {
        if (typeof c.op !== 'string' || c.call || c.calls) wrong(`cues[${i}]: op is an operation of the addon with args, and not beside call`);
        return { frame, name: String(c.name ?? c.op), op: c.op, args: c.args ?? {}, ...(c.liveOnly ? { liveOnly: true } : {}) };
      }
      const calls = c.calls ?? [c.call];
      if ((c.calls && c.call) || !Array.isArray(calls) || !calls.length || calls.length > 8 || calls.some(q => !Array.isArray(q) || typeof q[0] !== 'string')) wrong(`cues[${i}]: call is ["NATIVE", ...arguments] (calls: 1 to 8 of them)`);
      return { frame, name: String(c.name ?? calls[0][0]), calls };
    });
    if (cues.length && world === 'held') warnings.push('the world is held, so what a cue starts (a face clip, a sound, an effect) stands still too: world: "runs" lets it go on');
    // Handles differ from one start of the game to the next, the shot does not: it is known by its numbers.
    const hash = createHash('sha256').update(JSON.stringify({ fps, world, states, values: values.map(v => [v.name, v.call[0]]), cues: cues.map(c => [c.frame, c.name]) }, (k, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v))).digest('hex').slice(0, 16);
    return { ok: true, errors: [], warnings, fps, world, count, seconds: count / fps, frames: states, who, anchors, values, cues, hash };
  } catch (e) {
    if (!(e instanceof Wrong)) throw e;
    return { ok: false, errors: [e.message], warnings };
  }
}

// ---- What a frame's picture hangs on -----------------------------------------------------------
// One short mark for each frame, over everything that decides its picture: two frames with one mark are one picture, and where a
// changed shot gives another mark the frame has to be filmed again. Where time stands still that is the frame's own state and
// what was started before it. Where the world runs everything before it counts too, but for the camera: it changes nothing in
// the world, so another camera move touches only the frames it moves in. A sound is in no picture. People are known by their
// place in the shot, because a handle is another one in every game; `about` says who they are and how the scene begins.
export const fingerprints = (plan, about = null) => marksOf(plan, about).marks;
// Also `scenes`: the same without the camera. Frames with one scene have everybody in the same place doing the same, whoever looks.
// And `sounds`: one mark over what is heard and in no picture.
export function marksOf(plan, about = null) {
  const id = new Map(plan.who.map((w, i) => [w.handle ?? w, i]));
  // What stands there itself, not its toJSON: that tells more of somebody just spawned than of the same one looked up later.
  const text = v => JSON.stringify(v, function (k) {
    const x = this[k];
    if (typeof x === 'number') return Math.round(x * 1e5) / 1e5;
    if (isThing(x) && !bareObject(x)) return id.has(x.handle ?? x) ? `#${id.get(x.handle ?? x)}` : '#other';
    return x;
  });
  const mark = (...parts) => createHash('sha256').update(parts.map(text).join('|')).digest('hex').slice(0, 16);
  let so = mark(plan.fps, plan.world, about, plan.anchors, plan.values.map(v => [v.name, v.call]));
  const at = new Map();
  for (const c of plan.cues) if (!c.liveOnly) at.set(c.frame, [...(at.get(c.frame) ?? []), c.op ? [c.op, c.args] : c.calls]);
  const scenes = [], marks = plan.frames.map((f, n) => {
    // A face is held in each frame by itself: another one is in the pictures of those frames, and changes nothing after them.
    const { cut, ...cam } = f.cam, own = [f.who.map(w => w && { ...w, face: undefined }), f.time, f.set], faces = f.who.some(w => w?.face) ? [f.who.map(w => w?.face ?? null)] : [];
    if (at.has(n)) so = mark(so, n, at.get(n));
    if (plan.world === 'runs') so = mark(so, own);
    scenes.push(mark(so, own));
    return mark(so, cam, own, ...faces);
  });
  return { marks, scenes, sounds: mark(plan.cues.filter(c => c.liveOnly).map(c => [c.frame, c.op, c.args])) };
}
// The frames that differ, as stretches [first, last].
export function stretches(frames) {
  const out = [];
  for (const n of frames) if (out.length && out.at(-1)[1] === n - 1) out.at(-1)[1] = n; else out.push([n, n]);
  return out;
}

// ---- Bodies ----------------------------------------------------------------------------------
// The bones above a bone, the nearest first. Not every body has all of them (some have one neck bone, some three).
const SPINE = ['SKEL_SPINE4', 'SKEL_SPINE3', 'SKEL_SPINE2', 'SKEL_SPINE1', 'SKEL_SPINE0', 'SKEL_SPINE_ROOT', 'SKEL_PELVIS', 'SKEL_ROOT'];
const NECK = ['SKEL_NECK2', 'SKEL_NECK_2', 'SKEL_NECK1', 'SKEL_NECK_1', 'SKEL_NECK0'];
const LIMB = { CLAVICLE: null, UPPERARM: 'CLAVICLE', FOREARM: 'UPPERARM', HAND: 'FOREARM', THIGH: null, CALF: 'THIGH', FOOT: 'CALF', TOE0: 'FOOT' };
export function bonesAbove(bone) {
  if (bone === 'SKEL_HEAD') return [...NECK, ...SPINE];
  if (NECK.includes(bone)) return [...NECK.slice(NECK.indexOf(bone) + 1).filter(b => !/NECK_/.test(b) === !/NECK_/.test(bone) || b === 'SKEL_NECK0'), ...SPINE];
  if (SPINE.includes(bone)) return SPINE.slice(SPINE.indexOf(bone) + 1);
  let m = /^SKEL_([LR])_FINGER(\d)(\d)$/.exec(bone);
  if (m) return [...Array.from({ length: Number(m[3]) }, (_, i) => `SKEL_${m[1]}_FINGER${m[2]}${m[3] - 1 - i}`), `SKEL_${m[1]}_HAND`, ...bonesAbove(`SKEL_${m[1]}_HAND`)];
  m = /^SKEL_([LR])_(\w+)$/.exec(bone);
  if (!m || !(m[2] in LIMB)) return [];
  const up = LIMB[m[2]];
  return up ? [`SKEL_${m[1]}_${up}`, ...bonesAbove(`SKEL_${m[1]}_${up}`)] : /CLAVICLE/.test(bone) ? SPINE : ['SKEL_PELVIS', 'SKEL_ROOT'];
}
// The name a body has for a bone: the neck is called one thing in some skeletons and another in others.
export const alsoCalled = bone => ({ SKEL_NECK_1: ['SKEL_NECK1', 'SKEL_NECK0'], SKEL_NECK_2: ['SKEL_NECK2'] }[bone] ?? []);

// The game's tag of a bone (addon/src/engine/hostsdk.cpp has the same).
export function boneTag(name) {
  let h = 0;
  for (const c of name.toUpperCase()) {
    h = ((h << 4) >>> 0) + c.charCodeAt(0) >>> 0;
    const g = (h & 0xF0000000) >>> 0;
    if (g) h = ((h ^ (g >>> 24)) & ~g) >>> 0;
  }
  return (h % 0xFE8F) + 0x170;
}

// Which posed bones can be read back, for one body: has = { name: index } of the bones it has.
export function joints(posed, has) {
  return posed.map(bone => {
    const above = bonesAbove(bone).find(b => has[b] !== undefined);
    return above === undefined || has[bone] === undefined ? null : { bone, above };
  }).filter(Boolean);
}

// ---- A folder of pictures --------------------------------------------------------------------
// What is done of a take, from the lines the capture helper wrote: the last line of a frame counts.
export function doneFrames(text) {
  const out = new Map();
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (Number.isInteger(r.frame)) out.set(r.frame, r); } catch { /* the line a crash cut off */ }
  }
  return out;
}
