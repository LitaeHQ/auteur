// Animation clips of one's own in a running game: from a clip dictionary file (.zcd), or from plain data (degrees of bones, values
// of a face, over time).
//
// How it works. The game looks a clip up by the names of a dictionary and a clip in a table in memory. The addon (clips.cpp) adds a clip
// to a dictionary that is loaded, made of the tracks and values given here, and the game finds it like any other. No file of
// the game is read differently or written, and nothing is left once the clip is taken out, the connection ends or the addon unloads.
// clip-pack.mjs reads, checks and makes the bytes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ClipError, KINDS, animationOf, clipOf, describeClip, joaat, pack, readClips, writeInto } from '../clip-pack.mjs';
import { DIR, clipSource } from '../clip-source.mjs';
import { ONE_ARM, bonesUnder, cutTo } from '../part-clip.mjs';
import { BONES } from './dynamics.mjs';

// Where clips of one's own live, and what one made from data begins as: a man who stands still, and a face at rest. Both are
// small, and their clips are of the kind the addon can copy. A face is moved by the animation of that dictionary with the most channels.
export const BODY = { dict: 'gameplay@locomotion@male_character@jason@unenthused@standing@idle@stance_neutral@idle_base', clip: 'idle' };
export const FACE = { dict: 'face@face_human@jason@moods@layering', clip: 'ja_browsnervous_01_u' };
// The channels of a face. The game's files have only hashes of these names; each name here gives the hash of a channel that is there.
const SIDES = ('eye eyelid eye_squint eyepupil brow_in outerbrow_raiser cheek_raiser nasolabial_crease lipcorner_puller lipcorner_depressor lipcorner_dimpler upperlip_raiser lowerlip_depressor ' +
  'upperlip_funnel lowerlip_funnel upperlip_pucker lowerlip_pucker upperlip_press lowerlip_press upperlip_suck lowerlip_suck upperlip_tightener lowerlip_tightener upperlip_together_part lowerlip_together_part ' +
  'upperlipchin_raiser lowerlipchin_raiser').split(' ');
const MIDDLE = 'jaw mouth tongue01 tongue02 tongueaim tongue_root tonguefold tonguepress tonguethickness tonguetwist neck_swallow'.split(' ');
export const FACE_NAMES = [...MIDDLE, ...SIDES.flatMap(n => ['l_' + n, 'r_' + n])];
const MOVES = new Set(['pelvis', 'SKEL_PELVIS']);

export const api = [
  { name: 'anim.load', sig: 'await anim.load(file | { seconds, fps = 30, bones: object, face: object, move: object, path: any, base: name }, { as: name, clip, instead: { dict, clip }, save } = {})',
    returns: '{ dict, clip, seconds, frames, moves: "body" | "face", bones, faceChannels, version, replaced?, clips?, saved?, state }', changes: 'adds a clip to a loaded animation dictionary, in memory only', required: ['state', 'dict', 'clip'],
    tags: ['custom animation', 'own animation', 'own clip', 'import animation', 'load zcd', 'zcd', 'load an animation file', 'lip sync', 'face capture', 'motion capture', 'mocap', 'make an animation', 'create animation', 'keyframes', 'animate bones', 'animate a face', 'facial performance', 'clip dictionary', 'mod animation', 'replace an animation'],
    summary: 'Load an animation of your own into the running game and play it like any other: anim.play(ped, r.dict, r.clip) and anim.layer for a body, ped.expression(r) for a face. From a clip dictionary file (.zcd, RSC8), or from data. The file is checked first, and what is wrong with it is said, as a bad one would end the game. ' +
      `Data: seconds, and per bone or face channel its values: { 0: [0, 0, 0], 0.5: [0, -80, 0] } (seconds: value, smooth between), or a list of values spread evenly over the time (a capture), or one value for all of it. Thousands of values belong in a file: anim.load(await file.read("walk.json")). bones: [x, y, z] degrees about the bone's own axes on top of the standing pose, as ped.pose takes them, or [x, y, z, w], the bone's whole rotation in its parent. Names as in ped.pose or SKEL_. move: { pelvis: [x, y, z] } metres. face: a channel's value, -1 to 1, 0 at rest: jaw 1 is open, eyelid -1 closed, lipcorner_puller 1 a smile, outerbrow_raiser 1 a raised brow; eye, mouth and the tongue\'s take [sideways, up]. Channels: ${[...MIDDLE, ...SIDES].join(', ')}; "eyelid" is both sides, "l_eyelid" one. ` +
      'path: { 0: [0, 0, 0, 0], 3: [0, 4, 0, 90] } carries the person over the ground: right, ahead, up in metres and degrees to the left, from where they stand (anim.compose makes whole walks). '+
      'base: { dict, clip }, a clip of the game whose first frame is the pose the rest keeps. as: its name (default "own_" and a number of the content). The same name again puts the new version in, without a restart; what plays the old one plays it to its end. instead: stand in for a clip of the game until unload. save: also write a .zcd. A clip stays until anim.unload, the end of your connection or the game.',
    example: 'const r = await anim.load({ seconds: 2, bones: { rightUpperArm: { 0: [0, 0, 0], 0.4: [0, -80, 0], 1.6: [0, -80, 0], 2: [0, 0, 0] } } }, { as: "arm_up" }); const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return [r, await anim.play(p, r.dict, r.clip, { durationMs: 2000 })]' },
  { name: 'anim.unload', sig: 'await anim.unload(loaded | name | { all: true })', returns: '{ removed: [clip], left, state }', changes: 'takes clips of your own out again', required: ['state', 'removed'],
    tags: ['custom animation', 'own clip', 'remove', 'restore animation', 'unload', 'original animation back'],
    summary: 'Take a clip of your own out: what anim.load gave, or its name, or { all: true }. A clip of the game it stood in for is back at once. Whoever still plays it finishes with it.',
    example: 'const r = await anim.load({ seconds: 1, face: { jaw: { 0: 0, 0.5: 0.7, 1: 0 } } }, { as: "say_ah" }); return await anim.unload(r)' },
  { name: 'anim.loaded', sig: 'await anim.loaded()', returns: '[{ dict, clip, version, seconds, inUse, ageS }]', tags: ['custom animation', 'own clip', 'which clips', 'is my clip playing'],
    summary: 'The clips of your own in the game now. inUse is how many players in the game hold exactly this version: more than 0 while it plays.', example: 'return await anim.loaded()' },
];

// ---- Values over time ------------------------------------------------------------------------------------------------
const plain = v => (Array.isArray(v) ? v : [v]).map(Number);
const ease = x => x * x * (3 - 2 * x);
// A track as asked for: the value at a time. Lists of numbers of one length, checked.
export function timed(track, seconds, sizes, what) {
  const fail = why => { throw new ClipError(`${what}: ${why}`); };
  const check = v => { const p = plain(v); if (!sizes.includes(p.length) || !p.every(Number.isFinite)) fail(`${JSON.stringify(v)} is not ${sizes.map(n => (n === 1 ? 'a number' : n + ' numbers')).join(' or ')}`); return p; };
  let keys;
  if (track && typeof track === 'object' && !Array.isArray(track)) {
    keys = Object.entries(track).map(([t, v]) => [Number(t), check(v)]).sort((a, b) => a[0] - b[0]);
    if (!keys.length) fail('no values');
    if (keys.some(([t]) => !(t >= 0 && t <= seconds + 1e-6))) fail(`its times are seconds from 0 to ${seconds}`);
  } else if (Array.isArray(track) && (Array.isArray(track[0]) || sizes.includes(1))) {
    if (sizes.length === 1 && sizes[0] !== 1 && !Array.isArray(track[0])) return () => check(track);
    if (track.length < 2) return () => check(track[0]);
    keys = track.map((v, i) => [i * seconds / (track.length - 1), check(v)]);
    keys.even = true;
  } else { const v = check(track); return () => v; }
  if (new Set(keys.map(k => k[1].length)).size > 1) fail('its values are not all of one length');
  return t => {
    let lo = 0, hi = keys.length - 1;
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[hi][0]) return keys[hi][1];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid][0] <= t) lo = mid; else hi = mid; }
    const [a, u] = keys[lo], [b, v] = keys[hi], x = (t - a) / (b - a), f = keys.even ? x : ease(x);
    // A turn and its opposite are the same rotation: the way between two of them is the short one.
    const s = u.length === 4 && u.reduce((n, q, i) => n + q * v[i], 0) < 0 ? -1 : 1;
    return u.map((q, i) => q + (s * v[i] - q) * f);
  };
}
// A path as asked for: through every key without a halt, and past none of them on the way (a value that turns back at a key is level there).
export function smooth(track, seconds, sizes, what) {
  if (!track || typeof track !== 'object' || Array.isArray(track) || Object.keys(track).length < 3) return timed(track, seconds, sizes, what);
  timed(track, seconds, sizes, what);
  const keys = Object.entries(track).map(([t, v]) => [Number(t), plain(v)]).sort((a, b) => a[0] - b[0]), n = keys.length;
  const pace = i => keys[0][1].map((_, c) => (keys[i + 1][1][c] - keys[i][1][c]) / (keys[i + 1][0] - keys[i][0])), paces = Array.from({ length: n - 1 }, (_, i) => pace(i));
  const slope = keys.map((_, i) => (i === 0 ? paces[0] : i === n - 1 ? paces[n - 2] : paces[i - 1].map((a, c) => { const b = paces[i][c]; return a * b <= 0 ? 0 : 2 * a * b / (a + b); })));
  return t => {
    let i = 0;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const [a, u] = keys[i], [b, v] = keys[i + 1], h = b - a, x = Math.max(0, Math.min(1, (t - a) / h)), y = x * x, z = y * x;
    return u.map((p, c) => (2 * z - 3 * y + 1) * p + (z - 2 * y + x) * h * slope[i][c] + (3 * y - 2 * z) * v[c] + (z - y) * h * slope[i + 1][c]);
  };
}
const times = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const about = (k, deg) => { const q = [0, 0, 0, Math.cos(deg * Math.PI / 360)]; q[k] = Math.sin(deg * Math.PI / 360); return q; };
// Degrees about the bone's own axes, x, then y, then z, as ped.pose has them.
export const turned = (base, [x, y, z]) => times(times(times(base, about(0, x)), about(1, y)), about(2, z));

export const boneOf = name => BONES[name] ?? (/^(SKEL|MH|RB|IK|PH|FB)_/i.test(name) ? name.toUpperCase() : /^0x[0-9a-f]{1,8}$/i.test(name) ? name : null);
const hashOf = name => (/^0x/i.test(name) ? Number(name) >>> 0 : joaat(name));
const channels = name => { const n = String(name).toLowerCase().replace(/^face_/, ''); return /^0x/.test(n) ? [n] : SIDES.includes(n) ? ['l_' + n, 'r_' + n] : FACE_NAMES.includes(n) ? [n] : null; };

// base: the animations of the clip whose skeleton and pose this begins with, each { tracks, values ({ still } for each), signature, flags }.
// A clip of the game may spread its bones over several; a bone in two of them is changed in both.
export function make(spec, base) {
  const extra = Object.keys(spec).filter(k => !['seconds', 'fps', 'bones', 'face', 'move', 'path', 'base'].includes(k)), { seconds, fps = 30 } = spec;
  if (extra.length) throw new ClipError(`unknown field ${extra.join(', ')}. A clip from data is { seconds, fps, bones or face, move, path, base }`);
  if (!(seconds > 0 && seconds <= 600)) throw new ClipError('seconds: how long it lasts, up to 600');
  if (!(fps >= 1 && fps <= 120)) throw new ClipError('fps: 1 to 120 frames a second');
  const frames = Math.round(seconds * fps) + 1, at = k => k * seconds / (frames - 1), all = f => ({ frames: Array.from({ length: frames }, (_, k) => f(at(k))) });
  if (frames < 2) throw new ClipError(`${seconds} s at ${fps} frames a second is less than two frames`);
  const parts = base.map(b => ({ ...b, values: b.values.map(v => ({ still: v.still })) }));
  const set = (bone, kind, f) => { let n = 0; for (const p of parts) p.tracks.forEach((t, i) => { if (t.bone === bone && t.kind === kind) { p.values[i] = f(p.values[i].still); n++; } }); return n; };
  for (const [name, track] of Object.entries(spec.bones ?? {})) {
    const bone = boneOf(name), of = timed(track, seconds, [3, 4], `bones.${name}`);
    if (!bone || !set(hashOf(bone), KINDS.bonerotation, rest => all(t => { const v = of(t); return v.length === 4 ? v : turned(rest, v); }))) throw new ClipError(`bones: ${bone ? `the clip it begins with does not turn ${name}` : `no bone "${name}"`}. Names: ${Object.keys(BONES).join(', ')}, or a SKEL_ name`);
  }
  for (const [name, track] of Object.entries(spec.move ?? {})) {
    const of = timed(track, seconds, [3], `move.${name}`);
    if (!MOVES.has(name) || !set(hashOf('SKEL_PELVIS'), KINDS.bonetranslation, rest => all(t => of(t).map((v, k) => v + rest[k])))) throw new ClipError(`move: "${name}" cannot be moved, only the pelvis (and the body with it)`);
  }
  if (spec.path !== undefined) {
    const of = smooth(spec.path, seconds, [2, 3, 4], 'path'), v = t => { const [x, y, z = 0, h = 0] = of(t); return [x, y, z, h]; };
    const put = set(0, KINDS.movetranslation, () => all(t => v(t).slice(0, 3))) && set(0, KINDS.moverotation, () => all(t => about(2, v(t)[3])));
    if (!put) throw new ClipError('path: the clip it begins with does not say where the person goes, so another base is needed');
    for (const p of parts) if (p.tracks.some(t => t.kind === KINDS.movetranslation)) p.flags |= 0x10;
  }
  if (spec.face) {
    for (const p of parts) p.tracks.forEach((t, i) => { if (t.kind === KINDS.face) p.values[i] = { still: p.values[i].still.map(() => 0) }; });
    for (const [name, track] of Object.entries(spec.face)) {
      const list = channels(name);
      if (!list) throw new ClipError(`face: no channel "${name}". There are: ${[...MIDDLE, ...SIDES].join(', ')} (l_ or r_ before it for one side)`);
      for (const c of list) {
        const n = set(/^0x/.test(c) ? Number(c) >>> 0 : joaat('face_' + c), KINDS.face, rest => {
          const jaw = c === 'jaw', of = timed(track, seconds, jaw ? [1, 2] : [rest.length], `face.${name}`);
          return all(t => (jaw && of(t).length === 1 ? [0, -of(t)[0]] : of(t)).map(v => { if (Math.abs(v) > 1.5) throw new ClipError(`face.${name}: ${v} is outside -1 to 1`); return v; }));
        });
        if (!n) throw new ClipError(`face: the clip it begins with has no channel ${c}`);
      }
    }
  }
  if (!parts.some(p => p.values.some(v => v.frames))) throw new ClipError('nothing moves: give bones or face');
  return parts.map((p, i) => animationOf({ name: `pack:/own_${i}.anim`, tracks: p.tracks, values: p.values, frames, seconds, signature: p.signature, flags: p.flags }));
}

export function install({ E, op, GtaError, globals, handleOf, sleep }) {
  const files = clipSource({ GtaError }), mine = (E.ownClips ??= new Map());

  const loadDict = async dict => { const r = await globals.anim.dictionary(dict, 'load'); if (!r.value?.loaded) throw new GtaError(`anim.load: the dictionary "${dict}" did not load: ${r.reason ?? r.state}`); return r; };
  const keep = async (dict, f) => { const r = await loadDict(dict); try { return await f(); } finally { if (r.value.waitedMs != null) await globals.anim.dictionary(dict, 'remove').catch(() => {}); } };

  async function load(source, opts = {}) {
    const extra = Object.keys(opts).filter(k => !['as', 'clip', 'instead', 'save'].includes(k));
    if (extra.length) throw new GtaError(`anim.load: unknown option ${extra.join(', ')}. There are as, clip, instead and save.`);
    const { as, clip: which, instead, save } = opts;
    if (as !== undefined && !/^[\w@.-]{1,80}$/.test(as)) throw new GtaError('anim.load: as is the clip\'s name: letters, numbers and _, up to 80');
    if (instead && !(instead.dict && instead.clip)) throw new GtaError('anim.load: instead is { dict, clip }, a clip of the game to stand in for');
    if (instead && as) throw new GtaError('anim.load: as and instead both name it: give one');
    let clips, saved;
    try {
      if (typeof source === 'string') {
        if (!fs.existsSync(source)) throw new ClipError(`there is no file ${source}`);
        if (fs.statSync(source).size > 256 << 20) throw new ClipError('the file is over 256 MB');
        if (save) throw new ClipError('save goes with data: this is a file already');
        if (/\.(?:json|csv|npy)$/i.test(source)) throw new ClipError('a path is that of a .zcd file. Data is read first: anim.load(await file.read(path))');
        const read = readClips(fs.readFileSync(source)), usable = read.clips.filter(c => c.parts), names = read.clips.map(c => c.name).slice(0, 30).join(', ');
        clips = which ? read.clips.filter(c => c.name.toLowerCase() === String(which).toLowerCase()) : usable;
        if (!clips.length) throw new ClipError(which ? `the file has no clip "${which}". It has: ${names}` : `no clip in it can be loaded: ${read.clips[0].unread}`);
        if (clips[0].unread) throw new ClipError(`clip ${clips[0].name}: ${clips[0].unread}`);
        if ((as || instead) && clips.length > 1) throw new ClipError(`the file has ${clips.length} clips: say which with clip. It has: ${names}`);
      } else if (source && typeof source === 'object' && !Array.isArray(source)) {
        if (source.face && (source.bones || source.move)) throw new ClipError('a body and a face are two clips: load each, and play both');
        if (source.base && !source.base.dict) throw new ClipError('base is { dict, clip }, a clip of the game');
        const home = source.face ? FACE : BODY, base = await files.base(source.base ?? home, !!source.face), animations = make(source, base.parts);
        clips = [clipOf('own_' + crypto.createHash('sha256').update(Buffer.concat(animations.map(a => a.sequences[0].raw))).digest('hex').slice(0, 8), animations)];
        if (save) { const bytes = writeInto(base.file, base.clip, animations); readClips(bytes); fs.mkdirSync(path.dirname(path.resolve(save)), { recursive: true }); fs.writeFileSync(save, bytes); saved = { file: path.resolve(save), dict: (source.base ?? home).dict, clip: base.clip }; }
      } else throw new ClipError('give a .zcd file, or { seconds, bones } or { seconds, face }');
    } catch (e) { if (e instanceof ClipError) throw new GtaError('anim.load: ' + e.message); throw e; }

    const out = [];
    for (const c of clips) out.push(await add(c, { as, instead }));
    return { ...out[0], ...(out.length > 1 ? { clips: out } : {}), ...(saved ? { saved } : {}) };
  }
  async function add(c, { as, instead } = {}) {
      const about = describeClip(c), home = instead ?? { dict: (about.moves === 'face' ? FACE : BODY).dict }, name = instead?.clip ?? as ?? c.name;
      const { file, parts, seconds, tags } = pack(c), version = crypto.createHash('sha256').update(file).digest('hex').slice(0, 12), at = path.join(DIR, `load-${process.pid}-${version}.bin`);
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(at, file);
      try {
        const r = await keep(home.dict, () => op('clip.add', { dict: home.dict, as: name, like: instead?.clip ?? (about.moves === 'face' ? FACE : BODY).clip, seconds, parts, ...(tags.length ? { tags } : {}), file: at, version, ...(instead ? { over: true } : {}) }));
        mine.delete(name); mine.set(name, { dict: home.dict, clip: c }); if (mine.size > 60) mine.delete(mine.keys().next().value);
        return { dict: home.dict, ...about, clip: name, version, ...(r.replaced ? { replaced: true } : {}), ...(r.over ? { instead: true } : {}), state: r.state };
      } finally { fs.rmSync(at, { force: true }); }
  }
  // The same clip with one arm in it (anim.layer): made once, and kept under a name of its own.
  async function oneArm(dict, clip, arm) {
    const from = mine.get(clip), own = from?.dict === dict ? from.clip : null, name = `${arm}_` + crypto.createHash('sha256').update(`${dict}/${clip}/${own ? own.parts.map(p => p.animation.sequences[0].raw.length + ':' + crypto.createHash('sha256').update(p.animation.sequences[0].raw).digest('hex')).join() : ''}`).digest('hex').slice(0, 10), there = mine.get(name);
    if (there && (await op('clip.list', {})).clips.some(c => c.clip === name)) return { dict: there.dict, clip: name };
    try {
      const keep = bonesUnder(await files.skeleton('male'), ONE_ARM[arm]);
      if (own) return await add(cutTo(own, keep, { name, arm }));
      const c = (await files.dictionary(dict)).clips.find(c => c.name.toLowerCase() === String(clip).toLowerCase() && c.parts);
      if (!c) throw new ClipError(`"${dict}" has no clip "${clip}" that can be read`);
      return await add(cutTo(c, keep, { name, arm, rows: (await files.clip({ dict, clip })).tracks }));
    } catch (e) { if (e instanceof ClipError) throw new GtaError(`anim.layer, ${arm}: ${e.message}`); throw e; }
  }
  E.oneArm = oneArm;
  return { into: { anim: {
    load,
    async loaded() { return (await op('clip.list', {})).clips.map(({ dict, clip, version, seconds, holders, ageS }) => ({ dict, clip, version, seconds, inUse: holders, ageS })); },
    async unload(what) {
      const all = what?.all === true, names = all ? [] : [].concat(what?.clips ?? what).map(x => (typeof x === 'string' ? { clip: x } : x));
      if (!all && !names.every(x => x?.clip)) throw new GtaError('anim.unload: what anim.load gave, a clip\'s name, or { all: true }');
      if (all) { const r = await op('clip.remove', { all: true }); return { removed: r.removed.map(c => c.clip), left: r.left, state: r.state }; }
      const there = (await op('clip.list', {})).clips, removed = [];
      let left = there.length, state = 'verified';
      for (const x of names) for (const c of there.filter(c => c.clip === x.clip && (!x.dict || c.dict === x.dict))) { const r = await op('clip.remove', { dict: c.dict, clip: c.clip }); removed.push(...r.removed.map(q => q.clip)); left = r.left; if (state === 'verified') state = r.state; }
      if (!removed.length) throw new GtaError(`anim.unload: no clip of your own is called ${names.map(x => x.clip).join(', ')}. ${there.length ? 'There are: ' + there.map(c => c.clip).join(', ') : 'None is loaded'}`);
      return { removed, left, state };
    },
  } } };
}

export const checks = [
  { name: 'a file that is no clip dictionary, a bone and an option that do not exist are refused with a reason', in: ['sim', 'game'], code: `
      const why = async (...a) => await anim.load(...a).then(() => 'accepted', e => e.message);
      const none = await why('no-such-file.zcd'), option = await why({ seconds: 1, bones: {} }, { nmae: 'x' }), both = await why({ seconds: 1, face: { jaw: 1 }, bones: { head: [0, 0, 9] } });
      log(none, option, both);
      return none.includes('there is no file') && /no option "nmae"/.test(option) && both.includes('two clips');` },
  { name: 'game: a body clip of its own moves an arm, a second version moves the other, and it goes', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
      const hands = async () => { const b = (await p.bones(["SKEL_R_HAND", "SKEL_L_HAND", "SKEL_PELVIS"])).bones; return [b[0].pos[2] - b[2].pos[2], b[1].pos[2] - b[2].pos[2]]; };
      const raise = bone => anim.load({ seconds: 3, bones: { [bone]: { 0: [0, 0, 0], 0.5: [0, -80, 0], 3: [0, -80, 0] } } }, { as: "auteur_check_body" });
      const users = async v => (await anim.loaded()).find(c => c.clip === "auteur_check_body" && c.version === v)?.inUse ?? 0;
      try {
        const rest = await hands(), a = await raise("rightUpperArm");
        await anim.play(p, a.dict, a.clip, { durationMs: 6000 }); await sleep(1200);
        const one = await hands(), useOne = await users(a.version);
        await anim.stop(p, a.dict, a.clip);
        const b = await raise("leftUpperArm");
        await anim.play(p, b.dict, b.clip, { durationMs: 6000 }); await sleep(1200);
        const two = await hands(), useTwo = await users(b.version);
        await anim.stop(p, b.dict, b.clip);
        const off = await anim.unload(b), again = await anim.play(p, b.dict, b.clip, { durationMs: 500 }).then(r => r.state, () => "refused");
        log({ rest, one, two, useOne, useTwo, off, again });
        return a.version !== b.version && one[0] - rest[0] > 0.25 && two[1] - rest[1] > 0.25 && useOne > 0 && useTwo > 0 && off.removed.length === 1 && again !== "verified";
      } finally { await anim.unload({ all: true }).catch(() => {}); await p.delete(); }` },
  { name: 'game: a face clip of its own opens the mouth and plays to its end', in: ['game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
      try {
        await sleep(1500);
        const a = await anim.load({ seconds: 4, face: { jaw: { 0: 0, 0.4: 0.9, 3.6: 0.9, 4: 0 } } }, { as: "auteur_check_face" }), r = await p.expression(a, { over: true });
        const users = async () => (await anim.loaded())[0]?.inUse ?? 0;
        await sleep(600); const early = await users(); await sleep(2400); const late = await users();
        await until(async () => (await users()) === 0, { timeout: 5000 }).catch(() => {}); const after = await users();
        log({ r, early, late, after });
        return r.state === "verified" && early > 0 && late > 0 && after === 0;
      } finally { await anim.unload({ all: true }).catch(() => {}); await p.delete(); }` },
];
