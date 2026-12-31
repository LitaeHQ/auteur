// A face held at any moment: a clip of the game or of one's own at an exact time, single channels, and a mouth
// that speaks a line or follows a sound file.
//
// The addon (face_hold.cpp) writes the values a face is made of, after mood, clips, speech and blinks are put together, so nothing of
// the game comes over them. Here are the names, the units and what is read back.
import { nearestOf } from '../options.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tidy } from '../check_tidy.mjs';
import { joaat } from '../clip-pack.mjs';
import { faceRows } from '../face_film.mjs';
import { fromSound, joined, overTime, rowsOf, save } from '../mouth.mjs';
import { faceClip } from './faces.mjs';
import { FACE_NAMES, timed } from './own_clips.mjs';

const TWO = new Set(['jaw', 'mouth', 'l_eye', 'r_eye', 'tongue01', 'tongue02', 'tongueaim', 'tongue_root']);
const SIDED = new Set(FACE_NAMES.filter(n => n.startsWith('l_')).map(n => n.slice(2)));
const TOGETHER = FACE_NAMES.filter(n => n.endsWith('lip_together_part'));
// Words people use for a channel, or for several at once, each with its share.
const WORDS = {
  eyelids: { eyelid: 1 }, eyes: { eye: 1 }, gaze: { eye: 1 }, smile: { lipcorner_puller: 1, cheek_raiser: 0.4 }, frown: { lipcorner_depressor: 1 }, brows: { outerbrow_raiser: 1, brow_in: 0 },
  squint: { eye_squint: 1 }, pucker: { upperlip_pucker: 1, lowerlip_pucker: 1 }, 'open mouth': { jaw: 1 }, mouthopen: { jaw: 1 }, tongue: { tongue01: 1 },
};
// How many samples a second a WAV has: where a sound is comes in samples.
const rateOf = file => { const b = Buffer.alloc(4096), f = fs.openSync(file, 'r'); try { fs.readSync(f, b, 0, 4096, 0); } finally { fs.closeSync(f); } const at = b.indexOf('fmt '); return at < 0 ? 48000 : b.readUInt32LE(at + 12); };
const NAMES = new Map(FACE_NAMES.map(n => [joaat('face_' + n) >>> 0, n]));
const OWN = ['clip', 'dict', 'phase', 'time', 'step', 'speed', 'loop', 'rest', 'fade', 'weight', 'over', 'seconds', 'fps', 'look', 'state'];
const EYEBALL = 6354;   // the tag of the left one
const FACE_BONES = 84;  // so many after the head bone are the face's; then come hair and earrings, which swing
const DIR = path.join(os.tmpdir(), 'auteur-face');
let count = 0;

// { jaw: 0.5, eyelid: -1, eye: [0.2, 0] } -> [[channel's name, numbers in the game's own way]]
export function channelsOf(values, fail) {
  const out = new Map();
  const put = (name, v, share = 1) => {
    const n = String(name).toLowerCase().replace(/^face_/, '');
    if (WORDS[n] && !FACE_NAMES.includes(n)) { for (const [c, s] of Object.entries(WORDS[n])) if (s) put(c, v, share * s); return; }
    const list = SIDED.has(n) ? ['l_' + n, 'r_' + n] : FACE_NAMES.includes(n) ? [n] : null;
    if (!list) fail(`no channel "${name}". There are: ${[...Object.keys(WORDS), ...new Set(FACE_NAMES.map(x => x.replace(/^[lr]_/, '')))].join(', ')} (l_ or r_ before one for one side)`);
    for (const c of list) {
      const l = [v].flat().map(Number), two = TWO.has(c);
      if (!l.length || l.length > (two ? 2 : 1) || !l.every(q => Number.isFinite(q) && Math.abs(q) <= 1.5)) fail(`${name}: ${JSON.stringify(v)} is not ${two && c !== 'jaw' ? 'a number or [sideways, up]' : 'a number'} from -1 to 1`);
      out.set(c, (c === 'jaw' && l.length === 1 ? [0, -l[0]] : two && l.length === 1 ? [l[0], 0] : l).map(q => q * share));
    }
  };
  for (const [k, v] of Object.entries(values)) put(k, v);
  // The game keeps the lips together by a value of its own, whatever the jaw does: who sets the jaw lets go of them, unless they are given.
  if (out.has('jaw')) for (const c of TOGETHER) if (!out.has(c)) out.set(c, [0]);
  return [...out];
}
const round = v => Math.round(v * 1000) / 1000;
// The game's numbers of a channel, said the way they are given.
const said = (name, v) => (name === 'jaw' && !v[0] ? round(-v[1]) : v.length === 1 ? round(v[0]) : v.map(round));

export const api = [
  { name: 'Ped.holdFace', sig: 'ped.holdFace({ clip, phase, time: number, step: number, speed, loop, jaw: number, eyelid: number, brows: number, smile: number, eyes: list, ..., look: any, rest: name, fade } )  |  ped.holdFace("still")  |  ped.holdFace()  |  ped.holdFace(null, { fade })', returns: '{ held, clip?, phase?, time?, seconds?, speed?, channels: { name: value }, state }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['face', 'facial', 'hold a face', 'freeze a face', 'freeze expression', 'pause expression', 'hold expression', 'scrub', 'step a face clip', 'face frame by frame', 'stop blinking', 'no blinking', 'keep eyes open', 'close eyes', 'open mouth', 'jaw', 'eyelids', 'eyebrows', 'eyes follow', 'look with the eyes', 'gaze', 'look at the camera', 'eye contact', 'blendshape', 'facial rig', 'photo expression', 'slow motion face'],
    summary: 'Hold a face at any moment, for as long as wanted: blinks, small looks, moods and speech of the game do not get through until ped.holdFace(null). ' +
      'clip: an expression ("smile", "yawn"; anim.faces lists them), or { dict, clip } (what anim.load gives), stopped at phase (0 to 1) or time (seconds), moved on by step (seconds), or run at speed (1 as made, 0.25 slow, -1 backwards; loop). ' +
      'Single channels, alone or on top of the clip, -1 to 1, 0 at rest: jaw (1 open), eyelid (-1 closed), brows, smile, squint, pucker, eyes: [to their left, up] (1 is 40 degrees to the side, 30 up), and every channel anim.load has; l_ or r_ before one for one side. null gives one back. ' +
      'look: a point [x, y, z], somebody, { entity, bone, offset } or "camera": the eyes stay on it, also when it or the head moves; look in the answer says when it is more to the side than eyes turn (the head does not turn). ' +
      'A call adds to what is held; what it does not name stays. rest: what the other channels show: "live" (the game\'s own, blinks and mood too; without a clip), "none" (a blank face; with a clip, so it is the same each time) or "still" (as they were). ped.holdFace("still") freezes the face as it is now. fade: seconds to get there. With nothing it reads the face: channels are the values it is made of.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const r = await p.holdFace({ clip: "smile", phase: 0.5, eyelid: 0 }); await p.holdFace(null); return r' },
  { name: 'Ped.lips', sig: 'ped.lips(file | { seconds, jaw: { 0: 0, 0.5: 1 }, ... }, { at: seconds, speed, loop, sound: object | number, strength = 1 } = {})', returns: '{ seconds, time, from, state }', changes: 'ped', subject: ['ped', 'player'], required: ['state'],
    tags: ['lip sync', 'lipsync', 'lips', 'mouth', 'mouth movement', 'visemes', 'talk to a sound file', 'speak along', 'sing along', 'dub', 'facial performance', 'animate a face', 'mouth at a time'],
    summary: 'A mouth that follows a sound file (what ped.say answers as file: then it is exact to the words; any other WAV: from its sound), or a face of your own over time: per channel { seconds: value }, as anim.load takes them. It runs at once (speed 1), or stands at a time: { at: 1.25 }, which a film sets frame by frame (film.shoot actors: face: { lips: file, at }). sound: what sound.play answered, and the mouth stays with it. Eyes, brows and smile stay the mood\'s. ped.say speaks and moves the lips by itself. ped.lips(null) ends it.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const s = await p.say("Is this your car?", { face: false }); return await p.lips(s.file, { at: 0.4 })' },
  { name: 'Ped.faceBones', sig: 'ped.faceBones()', returns: '{ bones: { index: [x, y, z] }, eyes?: { left: [deg to their left, deg up], right }, lipsAt?, clipAt?, state }', changes: 'none', subject: ['ped', 'player'], required: ['state'],
    tags: ['measure a face', 'compare faces', 'face bones', 'lip position', 'jaw position', 'same face'],
    summary: 'Where the bones of a face are, in millimetres from the head bone and turned with it, by bone index (up, forward, to their left): to compare two moments of a face exactly (a held face stays within 0.01). Jaw, tongue and lip corners are bones; lids, brows and the rest of the lips shape the skin alone and show in ped.holdFace() and in a picture. lipsAt, clipAt: the second of the lips or the clip this very face was made of.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); await p.holdFace({ jaw: 1 }); return await p.faceBones()' },
];

export function install({ op, handleOf, GtaError, Entity, Ped, globals, sleep }) {
  const NOT_SEEN = 'the game does not work their face out now: out of the picture, or too far away. It shows as soon as it does';
  const tell = r => {
    const channels = {};
    for (const c of r.list ?? []) { const n = NAMES.get(Number(c.name) >>> 0); if (n && c.shown.some(v => Math.abs(v) > 0.002)) channels[n] = said(n, c.shown); }
    return { held: !!r.held, ...(r.clip ? { phase: r.seconds > 0 ? round(r.time / r.seconds) : 0, time: round(r.time), seconds: round(r.seconds), speed: round(r.rate) } : {}), ...(r.gaze ? { look: !r.gaze.sees ? 'not found yet' : r.gaze.wide ? 'as far as eyes turn: it is more to the side' : 'on it' } : {}), ...(r.curve ? { lips: { time: round(r.curve.time), seconds: round(r.curve.seconds) } } : {}), channels };
  };
  const boneOf = async (who, name) => Number(await globals.native.GET_ENTITY_BONE_INDEX_BY_NAME(who, { joaat: name }));
  // What a request for the addon is, from what a script gives. Also for film.mjs: { hold, check: [[channel, numbers]] }.
  async function requestOf(ped, spec, fail) {
    const strange = Object.keys(spec).filter(k => k === 'dict' || k === 'state');
    if (strange.length && !spec.clip) fail(`${strange[0]} goes with clip`);
    const req = {}, set = {}, unset = [];
    for (const [k, v] of Object.entries(spec)) if (!OWN.includes(k)) { if (v === null) unset.push(k); else set[k] = v; }
    for (const k of ['phase', 'time', 'step', 'speed', 'fade', 'weight']) if (spec[k] !== undefined && !Number.isFinite(spec[k])) fail(`${k} is a number`);
    if (spec.phase !== undefined && !(spec.phase >= 0 && spec.phase <= 1)) fail('phase is 0 (its start) to 1 (its end)');
    if (spec.clip === null) req.clip = null;
    else if (spec.clip !== undefined) {
      const c = typeof spec.clip === 'object' ? spec.clip : spec.dict ? { dict: spec.dict, clip: spec.clip } : await faceClip(ped, (await op('face.read', { entity: await handleOf(ped) })).group, spec.clip);
      if (!c?.dict || !c?.clip) fail(`no expression "${typeof spec.clip === 'object' ? JSON.stringify(spec.clip) : spec.clip}" for them.${nearestOf(spec.clip, globals.anim ? (await globals.anim.faces()).expressions : [])} anim.faces() lists them; or give { dict, clip }`);
      await globals.anim.dictionary(c.dict, 'load');
      Object.assign(req, { dict: c.dict, clip: c.clip });
    }
    const list = channelsOf(set, fail);
    if (list.length) req.set = list.map(([n, v]) => ['face_' + n, ...v]);
    if (unset.length) req.unset = channelsOf(Object.fromEntries(unset.map(k => [k, 0])), fail).map(([n]) => 'face_' + n);
    if (spec.look && list.some(([n]) => /^[lr]_eye$/.test(n))) fail('look or eyes, not both: both say where the eyes go');
    if (spec.look === null) req.gaze = null;
    else if (spec.look !== undefined) {
      const head = await boneOf(ped, 'skel_head'), l = spec.look;
      if (!(head >= 0)) fail('this body has no skel_head to look from');
      if (l === 'camera') req.gaze = { head, camera: true };
      else if (Array.isArray(l) && l.length === 3 && l.every(Number.isFinite)) req.gaze = { head, at: l };
      else {
        const more = l && typeof l === 'object' && !(l instanceof Entity) ? l : {}, who = more.entity ?? l, at = more.offset;
        if (!who || typeof who !== 'object' || Array.isArray(who)) fail('look is a point [x, y, z], an entity, { entity, bone, offset } or "camera"');
        // Somebody is looked in the eyes, anything else in its middle.
        const eye = more.bone === undefined && who instanceof Ped ? Number(await globals.native.GET_PED_BONE_INDEX(who, EYEBALL)) : -1;
        const bone = more.bone ?? (who instanceof Ped ? 'skel_head' : undefined), index = eye >= 0 ? eye : bone === undefined ? -1 : await boneOf(who, bone === 'head' ? 'skel_head' : bone);
        if (more.bone !== undefined && !(index >= 0)) fail(`look: there is no bone ${JSON.stringify(more.bone)}`);
        req.gaze = { head, entity: await handleOf(who), ...(index >= 0 ? { bone: index } : {}), ...(at ? { at } : {}) };
      }
    }
    if (spec.phase !== undefined) req.phase = spec.phase;
    if (spec.time !== undefined) req.time = spec.time;
    if (spec.step !== undefined) req.step = spec.step;
    if (spec.speed !== undefined) req.rate = spec.speed;
    if (spec.loop !== undefined) req.loop = !!spec.loop;
    if (spec.weight !== undefined) req.weight = spec.weight;
    if (spec.fade !== undefined) req.fadeMs = spec.fade * 1000;
    const rest = spec.rest ?? (req.clip ? 'none' : undefined);
    if (rest !== undefined) { if (!['live', 'none', 'still'].includes(rest)) fail('rest is "live", "none" or "still"'); req.base = rest === 'none' ? 'rest' : rest; }
    return { req, list };
  }
  // Do the values the face is made of have what was asked for?
  const off = (r, list) => list.filter(([n, v]) => { const c = r.list?.find(x => (Number(x.name) >>> 0) === joaat('face_' + n) >>> 0); return !c || v.some((q, i) => Math.abs((c.shown[i] ?? 0) - q) > 0.01); }).map(x => x[0]);

  async function holdFace(ped, spec, { fade } = {}) {
    const fail = why => { throw new GtaError('ped.holdFace: ' + why + '.'); }, entity = await handleOf(ped);
    if (spec === undefined) { const r = await op('face.channels', { entity }); return { ...tell(r), state: r.state, ...(r.state !== 'verified' ? { reason: NOT_SEEN } : {}) }; }
    if (spec === null) { const r = await op('face.free', { entity, ...(fade ? { fadeMs: fade * 1000 } : {}) }); return { held: false, was: r.was, channels: {}, state: r.state }; }
    if (spec === 'still') spec = { rest: 'still' };
    if (typeof spec === 'string') spec = { clip: spec, phase: 0.5 };
    if (typeof spec !== 'object' || Array.isArray(spec)) fail('give { clip, phase } or channels ({ jaw: 0.5, eyelid: -1 }), "still", or null to let go');
    const { req, list } = await requestOf(ped, spec, fail);
    const r = await op('face.hold', { entity, ...req, list: true });
    if (r.state !== 'verified') return { ...tell(r), state: r.state, reason: r.reason ?? NOT_SEEN };
    const lost = spec.fade || spec.weight !== undefined ? [] : off(r, list);
    return { ...tell(r), ...(req.clip ? { clip: req.clip, dict: req.dict } : {}), state: lost.length ? 'partial' : 'verified', ...(lost.length ? { reason: `this face has no channel ${lost.join(', ')}` } : {}) };
  }

  // Values over time of one's own, or a mouth from a sound: rows the addon takes.
  function rowsFrom(source, strength, fail) {
    if (typeof source === 'string') {
      const file = path.resolve(source);
      if (!fs.existsSync(file)) fail(`there is no file ${file}`);
      let words = null;
      try { words = JSON.parse(fs.readFileSync(file + '.lips.json', 'utf8')); } catch { /* a sound nobody named the shapes of */ }
      if (words) return { from: 'words', ...rowsOf(overTime(words.shapes, words.seconds), { strength }) };
      try { return { from: 'sound', ...rowsOf(fromSound(file), { strength }) }; } catch (e) { fail(`${e.message}. Make it a WAV first`); }
    }
    const { seconds, fps = 60, ...tracks } = source ?? {};
    if (!(seconds > 0 && seconds <= 600)) fail('give a sound file, or { seconds, jaw: { 0: 0, 0.5: 1 } }');
    const frames = Math.round(seconds * fps) + 1, parts = [];
    for (const [name, track] of Object.entries(tracks)) {
      const first = Array.isArray(track) ? track[0] : track && typeof track === 'object' ? Object.values(track)[0] : track, of = timed(track, seconds, [[first].flat().length], name);
      const at = t => channelsOf({ [name]: of(t).length === 1 ? of(t)[0] : of(t) }, fail);
      at(0).forEach(([n, v], i) => parts.push({ n, size: v.length, given: !/^jaw|open/i.test(name), at: t => at(t)[i][1] }));
    }
    // What comes along with the jaw gives way to a track of its own.
    for (let i = parts.length; i-- > 0;) if (!parts[i].given && parts.some(p => p.given && p.n === parts[i].n)) parts.splice(i, 1);
    if (!parts.length) fail('no channel is given');
    const width = parts.reduce((n, p) => n + p.size + 1, 0), values = new Float32Array(frames * width);
    for (let i = 0; i < frames; i++) { let k = i * width; for (const p of parts) { values[k++] = 1; for (const v of p.at(i / fps)) values[k++] = v; } }
    return { from: 'values', fps, seconds: (frames - 1) / fps, frames, channels: parts.map(p => ['face_' + p.n, p.size]), values };
  }
  async function lips(ped, source, { at, speed, loop = false, strength = 1, sound } = {}) {
    const fail = why => { throw new GtaError('ped.lips: ' + why + '.'); }, entity = await handleOf(ped);
    if (source === null) { const r = await op('face.hold', { entity, curve: null, wait: false }); return { ended: true, state: r.state === 'dispatched' ? 'verified' : r.state }; }
    if (sound && typeof source !== 'string') fail('sound goes with the file that it plays');
    if (sound !== undefined && !Number.isFinite(Number(sound?.sound ?? sound))) fail(`sound is what sound.play answered, a sound that plays now; it got ${JSON.stringify(sound)}`);
    if (at !== undefined && !(at >= 0)) fail('at is seconds from its start');
    const rows = rowsFrom(source, strength, fail), file = path.join(DIR, `${process.pid}-${++count}.bin`);
    fs.mkdirSync(DIR, { recursive: true });
    save(rows, file);
    try {
      const r = await op('face.hold', { entity, curve: { file, fps: rows.fps, frames: rows.frames, channels: rows.channels }, curveTime: at ?? 0, curveRate: speed ?? (at === undefined && !sound ? 1 : 0), curveLoop: loop, curveLeaves: at === undefined && !loop, ...(sound ? { sound: Number(sound.sound ?? sound), soundRate: rateOf(source) } : {}), list: true });
      return { seconds: round(rows.seconds), time: round(r.curve?.time ?? at ?? 0), from: rows.from, state: r.state, ...(r.state !== 'verified' ? { reason: r.reason ?? NOT_SEEN } : {}) };
    } finally { fs.rmSync(file, { force: true }); }
  }
  async function faceBones(ped) {
    const entity = await handleOf(ped), [head, end] = await Promise.all(['skel_head', 'skel_r_clavicle'].map(async n => Number(await globals.native.GET_ENTITY_BONE_INDEX_BY_NAME(ped, { joaat: n }))));
    if (!(head >= 0)) throw new GtaError('ped.faceBones: this body has no skel_head.');
    const r = await op('face.bones', { entity, head, from: head + 1, count: end > head ? Math.min(FACE_BONES, end - head - 1) : FACE_BONES });
    return { ...(r.made?.curve >= 0 ? { lipsAt: r.made.curve } : {}), ...(r.made?.clip >= 0 ? { clipAt: r.made.clip } : {}), ...(r.eyes?.length === 2 ? { eyes: { left: r.eyes[0], right: r.eyes[1] } } : {}), bones: Object.fromEntries((r.list ?? []).flatMap((v, i) => (v ? [[head + 1 + i, v.slice(0, 3)]] : []))), state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
  }
  // For film.mjs: this person's face in every frame of a take. Holds the first one; what comes back is the moment of each frame.
  async function filmFace(ped, states, fps) {
    const fail = why => { throw new GtaError('film.shoot: face: ' + why + '.'); }, entity = await handleOf(ped), first = states[0];
    const { req } = await requestOf(ped, { ...(first.clip !== undefined ? { clip: first.clip, time: 0, speed: 0 } : {}), ...(first.rest !== undefined ? { rest: first.rest } : {}), look: first.look ?? null }, fail);
    const of = file => rowsFrom(file, first.strength ?? 1, fail);
    const lips = Array.isArray(first.lips) ? joined(first.lips.map(l => ({ from: l.from, rows: of(l.file) })), states.length / fps) : first.lips ? of(first.lips) : null;
    const start = await op('face.hold', { entity, clearSet: true, curve: null, ...(req.clip ? {} : { clip: null }), ...req });
    if (start.state === 'failed') fail(start.reason);
    const { rows, moments } = faceRows(states, fps, { lips, seconds: start.seconds ?? 0 });
    if (rows) {
      const file = path.join(DIR, `${process.pid}-${++count}.bin`);
      fs.mkdirSync(DIR, { recursive: true });
      save(rows, file);
      try { const r = await op('face.hold', { entity, curve: { file, fps: rows.fps, frames: rows.frames, channels: rows.channels }, curveTime: 0, curveRate: 0, time: moments[0][0] < 0 ? undefined : moments[0][0], wait: false }); if (r.state === 'failed') fail(r.reason); } finally { fs.rmSync(file, { force: true }); }
    }
    return moments;
  }
  return { into: { Ped: {
    async _filmFace(states, fps) { return await filmFace(this, states, fps); },
    async faceBones() { return await faceBones(this); },
    async holdFace(spec, options) { return await holdFace(this, spec, options); },
    async lips(source, options) { return await lips(this, source, options); },
  } } };
}
// How far the bones of two faces are apart, in mm. Left out are the few that swing by themselves on a blank face too, and where a hat and
// glasses hang (72 to 80), which move when somebody touches them.
const APART = `const SWING = [3, 8, 9, 10, 72, 74, 76, 80, 83], head = Number(await native.GET_ENTITY_BONE_INDEX_BY_NAME(p, { joaat: "skel_head" }));
  const bones = async () => (await p.faceBones()).bones, apart = (a, b) => Math.max(...Object.keys(a).filter(k => b[k] && !SWING.includes(k - head - 1)).map(k => Math.hypot(...a[k].map((v, i) => v - b[k][i]))));
  const close = async () => { const h = (await p.bone("skel_head")).pos, f = await p.heading() * Math.PI / 180; await cam.set({ pos: [h[0] - Math.sin(f) * 0.9, h[1] + Math.cos(f) * 0.9, h[2]], target: h, fov: 35 }); await sleep(1200); };`;
export const checks = [
  { name: 'holdFace and lips say what is wrong with what they are given', in: ['sim', 'game'], changes: true, code: tidy(`
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }), no = f => f().then(() => "accepted", e => e.message);
      const said = [await no(() => p.holdFace({ jw: 1 })), await no(() => p.holdFace({ jaw: 9 })), await no(() => p.holdFace({ clip: "smile", phase: 2 })), await no(() => p.holdFace({ look: "up" })), await no(() => p.holdFace({ look: "camera", eyes: [1, 0] })), await no(() => p.holdFace({ rest: "gone" })), await no(() => p.lips("C:/no/such.wav")), await no(() => p.lips({ jaw: { 0: 1 } }))];
      log(said); return ['no channel "jw"', "from -1 to 1", "phase is 0", "look is a point", "not both", "rest is", "there is no file", "seconds"].every((t, i) => said[i].includes(t))`) },
  { name: 'game: a face held at a phase is the same face each time, whatever the game does with it', in: ['game'], changes: true, timeoutS: 60, code: tidy(`
      const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 2, y, z] }); ${APART}
      try {
        await close(); const first = {}, worst = {}; let seen = true;
        for (const phase of [0.1, 0.3, 0.5, 0.7, 0.9]) { const r = await p.holdFace({ clip: "yawn", phase }); seen &&= r.state === "verified" && Math.abs(r.phase - phase) < 0.001; await sleep(150); first[phase] = await bones(); }
        await p.mood("angry"); const talk = p.say("One two three four five.", { volume: 0.2, face: false }).catch(() => {}); await p.expression("smile", { seconds: 2 }).catch(() => {});
        for (let n = 0; n < 3; n++) for (const phase of [0.9, 0.1, 0.5, 0.3, 0.7]) { await p.holdFace({ phase }); await sleep(150); worst[phase] = Math.max(worst[phase] ?? 0, apart(first[phase], await bones())); }
        await talk; const span = apart(first[0.1], first[0.5]), free = await p.holdFace(null), after = await p.holdFace();
        log({ worst, span, free, held: after.held }); return seen && span > 5 && Object.values(worst).every(v => v < 0.5) && free.held === false && after.held === false;
      } finally { await cam.release(); }`) },
  { name: 'game: single channels are what the face is made of, blinks and moods stay out, and one is given back', in: ['game'], changes: true, timeoutS: 45, code: tidy(`
      const [x, y, z] = await me.pos(), p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 2, y, z] }); ${APART}
      try {
        await close(); const a = await p.holdFace({ rest: "none", jaw: 0.5, eyelid: 0, smile: 0.6, mouth: [0.3, 0.2] }), open = await bones(), lids = [];
        await p.mood("happy"); for (let i = 0; i < 40; i++) { lids.push((await p.holdFace()).channels.l_eyelid ?? 0); await sleep(60); }
        const b = await p.holdFace({ jaw: 0 }), shut = await bones(), c = await p.holdFace({ smile: null }); await p.holdFace(null);
        log(a, b.channels, c.channels, apart(open, shut), Math.max(...lids.map(Math.abs)));
        return a.state === "verified" && a.channels.jaw === 0.5 && a.channels.l_lipcorner_puller === 0.6 && a.channels.mouth?.join() === "0.3,0.2" && lids.every(v => v === 0) && !b.channels.jaw && b.channels.l_lipcorner_puller === 0.6 && !c.channels.l_lipcorner_puller && apart(open, shut) > 10;
      } finally { await cam.release(); }`) },
  { name: 'game: eyes stay where they are put and on what they look at, and look about again when let go of', in: ['game'], changes: true, timeoutS: 60, code: tidy(`
      const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 2, y, z] }); ${APART}
      const eyes = async () => (await p.faceBones()).eyes, off = (a, b) => Math.max(...["left", "right"].map(k => Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1])));
      try {
        await close(); await p.holdFace({ rest: "none", eyes: [0, 0] }); await sleep(100); const rest = await eyes(); await p.holdFace({ eyes: [0.5, -0.3] }); await sleep(100); const put = await eyes(), turned = [put.left[0] - rest.left[0], put.left[1] - rest.left[1]];
        await p.mood("angry"); let stray = 0; for (let i = 0; i < 25; i++) { stray = Math.max(stray, off(await eyes(), put)); await sleep(80); }
        // Two points 1.5 m away, 15 degrees to the left and to the right of where they face: the eyes go 30 degrees from one to the other.
        const h = (await p.bone("skel_head")).pos, f = await p.heading(), to = d => { const a = (f + d) * Math.PI / 180; return [h[0] - Math.sin(a) * 1.5, h[1] + Math.cos(a) * 1.5, h[2]]; }, way = [];
        for (let i = 0; i < 4; i++) { await p.holdFace({ look: to(i % 2 ? -15 : 15) }); await sleep(250); way.push((await eyes()).left[0]); }
        const across = (way[0] - way[1] + way[2] - way[3]) / 2; await p.holdFace(null); const first = await eyes(); let free = 0; for (let i = 0; i < 40; i++) { free = Math.max(free, off(await eyes(), first)); await sleep(80); }
        log({ turned, stray, way, across, free }); return Math.abs(turned[0] - 20) < 0.3 && Math.abs(turned[1] + 9) < 0.3 && stray < 0.05 && Math.abs(across - 30) < 5 && free > 0.5;
      } finally { await cam.release(); }`) },
  { name: 'game: every frame of a film has the lips of its moment, the same as in the live line', in: ['game'], changes: true, timeoutS: 90, code: tidy(`
      const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 2, y, z] }); ${APART}
      try {
        await close(); await p.holdFace({ rest: "none" }); const live = []; let said = null; const talk = p.say("My brother bought a big map of the farm.", { volume: 0.2 }).then(r => { said = r; });
        while (!said) { const r = await p.faceBones(); if (r.lipsAt > 0.1) live.push([r.lipsAt, r.bones]); await sleep(20); } await talk; await cam.release();
        const film = await film_(p, said.file), off = [], open = []; let shut = null;
        await close(); await p.holdFace({ rest: "none" }); await p.lips(said.file, { at: 0 }); await sleep(100); shut = await bones();
        for (const [t, b] of live.filter((_, i) => i % 6 === 0).slice(0, 20)) { await p.lips(said.file, { at: t }); await sleep(60); off.push(apart(b, await bones())); open.push(apart(b, shut)); }
        await p.lips(null); log({ film: [film.state, film.confirmed, film.problems.slice(0, 3)], off, open });
        return film.state === "verified" && film.confirmed === film.frames && live.length > 20 && Math.max(...open) > 8 && off.filter(v => v < 1.5).length >= off.length - 1;
      } finally { await cam.release(); }
      async function film_(who, lips) { const at = await who.pos(); return await film.shoot({ seconds: 1, camera: [{ at: 0, pos: [at[0] + 1.5, at[1], at[2] + 0.6], target: { entity: who, bone: "head" } }], actors: [{ who, face: { lips } }], rehearse: true }); }`) },
];
