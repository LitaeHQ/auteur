// The game's clip dictionaries (.zcd): reading one and saying what is wrong with it, and making the tracks and values of
// a clip of one's own. The game does not check such a file: one wrong offset ends it. So everything is checked here,
// before a byte goes to the game.
//
// The layout was read from the game's files on build 1794606036 and is written down in docs/own-clips.md. What the kinds of
// channels hold was compared with vicerpf's reading of the same files (tools/tests/clip-pack.test.mjs has the test).
import { joaatExact } from './method_names.mjs';

const MAGIC = 'RSC8', TYPE = 0x1f41, TOP = 0x5000_0000;
export const joaat = s => joaatExact(String(s).toLowerCase()) >>> 0;
const hex = v => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');

// What a track moves, by the hash the file has, and how many numbers it takes.
export const KINDS = { bonerotation: 0x98e1750c, bonetranslation: 0xf791a95f, moverotation: 0x103ca38a, movetranslation: 0x7e58c0a0, face: 0x364d3bdb };
const PARTS = { 0: 4, 2: 3, 3: 2, 4: 1 };   // of a rotation three are written and the fourth follows
// The eleven kinds of channel, in the order they stand in: bytes each takes in the values. The ones without a number
// are of a length that only the game's own reader knows; a clip of the game may hold them, one made here never does.
const CHANNEL = [12, 12, 4, null, 12, null, null, 0, 0, null, null];
const STILL_TURN = 0, STILL_PLACE = 1, STILL = 2, STEPS = 4, FOURTH = 7, ALL_FOUR = 8;

export class ClipError extends Error {}
const bad = why => { throw new ClipError(why); };

// ---- Reading ---------------------------------------------------------------------------------------------------------
export function readClips(file) {
  if (!Buffer.isBuffer(file)) file = Buffer.from(file);
  const kind = file.toString('latin1', 0, 4);
  if (file.length < 0xd0) bad(`the file is ${file.length} bytes: too short for a clip dictionary`);
  if (kind !== MAGIC) bad(`the file begins with ${JSON.stringify(kind.replace(/[^ -~]/g, '.'))}, not with RSC8: a clip dictionary for this game is an RSC8 file (as "vicerpf cat --loose" writes it). GTA V's .ycd begins with RSC7 and is built another way`);
  if (file.readUInt32LE(4) !== TYPE) bad(`the file is a resource of another type or version (${hex(file.readUInt32LE(4))}); a clip dictionary of this game is ${hex(TYPE)}`);
  const b = file.subarray(16);
  if ((file.readUInt32LE(8) & ~15) !== b.length) bad(`the file says it holds ${file.readUInt32LE(8) & ~15} bytes and has ${b.length}: it was cut off or changed`);
  const at = (p, n, what) => { const o = Number(p) - TOP; if (!(o >= 0 && o + n <= b.length)) bad(`${what} lies outside the file`); return o; };
  const u16 = o => b.readUInt16LE(o), u32 = o => b.readUInt32LE(o), f32 = o => b.readFloatLE(o), ptr = o => b.readBigUInt64LE(o);
  const text = (p, what) => { const o = at(p, 1, what), end = b.indexOf(0, o); if (end < 0 || end - o > 512) bad(`${what} has no end`); return b.toString('latin1', o, end); };
  const table = (o, what) => {
    const count = u32(o + 8), out = [];
    if (!count || count > 1 << 20) bad(`${what}: its table has ${count} places`);
    const list = at(ptr(o), 8 * count, what);
    for (let i = 0; i < count; i++) for (let e = ptr(list + 8 * i), n = 0; e; n++) {
      const l = at(e, 24, what);
      if (n > 1 << 16) bad(`${what}: its table runs in a circle`);
      out.push({ key: ptr(l), at: at(ptr(l + 8), 16, what) });
      e = ptr(l + 16);
    }
    return out;
  };
  const dict = text(ptr(0x38), 'the dictionary\'s name'), hash = u32(0x68), known = new Map(), clips = [];
  const animationAt = o => {
    if (known.has(o)) return known.get(o);
    at(TOP + o, 0x70, 'an animation');
    const name = text(ptr(o + 0x30), 'an animation\'s name'), tracks = u16(o + 0x68), count = u16(o + 0x58);
    const a = { name, flags: u32(o + 0x20), frames: u16(o + 0x24), perSequence: u16(o + 0x26), seconds: f32(o + 0x28), signature: u32(o + 0x2c), longest: u32(o + 0x48), tracks: [], sequences: [] };
    if (a.frames < 1 || !(a.seconds >= 0 && a.seconds < 3600)) bad(`${name}: ${a.frames} frames in ${a.seconds} s`);
    if (!tracks || !count) bad(`${name}: it has ${tracks} tracks and ${count} sequences`);
    const t = at(ptr(o + 0x60), 12 * tracks, `${name}: its tracks`), list = at(ptr(o + 0x50), 8 * count, `${name}: its sequences`);
    for (let i = 0; i < tracks; i++) {
      const track = { bone: u32(t + 12 * i), kind: u32(t + 12 * i + 4), type: u32(t + 12 * i + 8) };
      a.tracks.push(track);
    }
    a.tracksRaw = b.subarray(t, t + 12 * tracks);
    for (let i = 0; i < count; i++) {
      const s = at(ptr(list + 8 * i), 0x20, `${name}: a sequence`);
      a.sequences.push(sequenceAt(b, s, `${name}: sequence ${i + 1}`, tracks, a.longest));
    }
    known.set(o, a);
    return a;
  };
  // What happens at a moment (a foot comes down, a sound). Lists stand at a distance from the field that names them. tagsLost: how many
  // values of a kind longer than four bytes were left out.
  const tagsAt = (o, what) => {
    if (!ptr(o + 0x40)) return { tags: [], tagsLost: 0 };
    const t = at(ptr(o + 0x40), 0x28, `${what}: its tags`), n = u32(t + 0x18), tags = [];
    const list = (field, count, size) => { const o = field + Number(b.readBigInt64LE(field)); if (!count || !(o >= 0 && o + count * size <= b.length)) bad(`${what}: a list of its tags lies outside the file`); return o; };
    let tagsLost = 0;
    for (let i = 0, l = n ? list(t + 0x20, n, 0x50) : 0; i < n; i++, l += 0x50) {
      const count = u32(l + 0x10), values = [], from = f32(l + 0x48), to = f32(l + 0x4c);
      if (count > 4096 || !(from >= 0 && to >= from && to <= 1.001)) bad(`${what}: a tag from ${from} to ${to}`);
      for (let k = 0, v = count ? list(l + 0x18, count, 12) : 0; k < count; k++, v += 12) values.push({ name: u32(v), type: u16(v + 4), value: u32(v + 8) });
      tagsLost += u32(l + 0x20);
      tags.push({ name: u32(l + 0x40), from, to: Math.min(1, to), values });
    }
    return { tags, tagsLost };
  };
  for (const { key, at: o } of table(0x48, 'the list of clips')) {
    at(TOP + o, 0x90, 'a clip');
    const full = text(ptr(o + 0x28), 'a clip\'s name'), name = full.replace(/^pack:\//i, '').replace(/\.clip$/i, '').replace(/^.*\//, ''), form = u32(o + 0x20), seconds = f32(o + 0x78);
    // In the file of a "mega" dictionary a clip's name holds the dictionary it belongs to.
    const within = (/^(?:pack:\/)?(.+)\/[^/]*$/i.exec(full)?.[1] ?? '').toLowerCase() || undefined;
    if (Number(key & 0xffffffffn) !== joaat(name)) bad(`clip ${name}: the table has it under ${hex(Number(key & 0xffffffffn))}, the name is ${hex(joaat(name))}: the game would not find it`);
    if (key !== ptr(o + 0x58)) bad(`clip ${name}: the clip and the table do not have the same key`);
    if (form !== 2) { clips.push({ name, within, seconds, unread: `it is of kind ${form}, only 2 (a list of animations) can be loaded` }); continue; }
    const count = u16(o + 0x70), groups = at(ptr(o + 0x68), 0x18 * count, `clip ${name}: its groups`), parts = [];
    if (!count || !(seconds > 0 && seconds < 3600)) bad(`clip ${name}: ${count} groups of animations in ${seconds} s`);
    for (let g = 0; g < count; g++) {
      const n = u16(groups + 0x18 * g + 8), items = at(ptr(groups + 0x18 * g), 0x38 * n, `clip ${name}: its animations`);
      if (!n) bad(`clip ${name}: a group without an animation`);
      for (let i = 0; i < n; i++) {
        const p = items + 0x38 * i, part = { group: g, nameHash: u32(p + 8), from: f32(p + 0x28), to: f32(p + 0x2c), rate: f32(p + 0x30), animation: animationAt(at(ptr(p), 0x70, `clip ${name}: an animation`)) };
        if (![part.from, part.to, part.rate].every(Number.isFinite) || part.from < 0 || part.to < part.from || part.to > part.animation.seconds + 0.05) bad(`clip ${name}: it plays ${part.from} to ${part.to} s of an animation of ${part.animation.seconds} s`);
        parts.push(part);
      }
    }
    clips.push({ name, within, seconds, parts, ...tagsAt(o, `clip ${name}`) });
  }
  if (!clips.length) bad('the dictionary has no clips');
  return { dict, hash, clips, body: b };
}

// A sequence: 0x20 bytes that say how it is laid out, the values, one row of bits a frame, and which channel belongs to which
// track. Everything is counted again from the lists.
function sequenceAt(b, s, what, tracks, longest) {
  const u16 = o => b.readUInt16LE(o), u32 = o => b.readUInt32LE(o);
  const length = u32(s + 4) + 0x20, values = u32(s + 0xc), frames = u16(s + 0x16), row = u16(s + 0x18), bits = u16(s + 0x1c), kinds = b[s + 0x1e], mover = (b[s + 0x1f] & 15) + (b[s + 0x1f] >> 4);
  if (s + length > b.length) bad(`${what} is ${length} bytes and does not fit in the file`);
  if (length > longest) bad(`${what} is ${length} bytes, longer than its animation says (${longest})`);
  if (kinds !== CHANNEL.length) bad(`${what} has ${kinds} kinds of channel, not ${CHANNEL.length}`);
  const lists = [];
  let p = s + 0x20 + values + frames * row;
  p = (p + 3) & ~3;
  if (!frames || p + 22 > s + length) bad(`${what}: its ${frames} frames of ${row} bytes do not fit in it`);
  if (bits > row * 8) bad(`${what}: a frame needs ${bits} bits and has ${row * 8}`);
  const counts = CHANNEL.map((_, i) => u16(p + 2 * i));
  p += 22;
  for (const n of counts) {
    const room = (n + 3) & ~3, list = [];
    if (p + 2 * room > s + length) bad(`${what}: its list of channels runs past its end`);
    for (let i = 0; i < n; i++) { const v = u16(p + 2 * i); if (v >> 2 >= tracks) bad(`${what}: a channel belongs to track ${v >> 2} of ${tracks}`); list.push(v); }
    lists.push(list);
    p += 2 * room;
  }
  if (p - s !== u32(s + 0x10) || u32(s + 0x10) + 6 * mover > length) bad(`${what}: its lists end at ${p - s} and should end at ${u32(s + 0x10)}`);
  let least = 0;
  for (let i = 0; i < CHANNEL.length; i++) least += (CHANNEL[i] ?? 0) * counts[i];
  if (least > values) bad(`${what}: its channels need ${least} bytes of values and it has ${values}`);
  return { raw: b.subarray(s, s + length), frames, row, bits, values, lists, mover };
}

// The values of each track, frame by frame: { still: [..] } or { frames: [[..]] }; null for a track with a channel of a kind that is not read here.
export function decode(animation) {
  const out = animation.tracks.map(t => ({ parts: Array(PARTS[t.type] ?? 4).fill(null) }));
  if (animation.sequences.length !== 1) return out.map(() => null);
  const { raw, frames, row, lists } = animation.sequences[0], rows = 0x20 + animation.sequences[0].values, f = o => raw.readFloatLE(o);
  let v = 0x20, bit = 0;
  const lost = new Set(), put = (item, value) => { out[item >> 2].parts[item & 3] = value; };
  for (const kind of [STILL_TURN, STILL_PLACE]) for (const item of lists[kind]) { for (let c = 0; c < 3; c++) put((item & ~3) | c, f(v + 4 * c)); if (kind === STILL_TURN) put(item | 3, 'fourth'); v += 12; }
  for (const item of lists[STILL]) { put(item, f(v)); v += 4; }
  if (lists[3].length) for (const item of lists.slice(3).flat()) lost.add(item >> 2);
  else for (const item of lists[STEPS]) {
    const wide = raw.readUInt32LE(v), step = f(v + 4), low = f(v + 8), list = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      let n = 0;
      for (let k = 0; k < wide; k++) { const q = i * row * 8 + bit + k; n += (raw[rows + (q >> 3)] >> (q & 7) & 1) * 2 ** k; }
      list[i] = low + n * step;
    }
    put(item, list);
    v += 12; bit += wide;
  }
  for (const item of lists[FOURTH]) put(item, 'fourth');
  const whole = new Set(lists[ALL_FOUR].map(item => item >> 2));  // all four numbers of a rotation are there: made one long, as the game does
  for (const k of [3, 5, 6, 9, 10]) for (const item of lists[k]) lost.add(item >> 2);
  return out.map(({ parts }, i) => {
    if (lost.has(i) || parts.includes(null)) return null;
    const one = k => { const q = parts.map(x => x === 'fourth' ? 0 : typeof x === 'number' ? x : x[k]); const w = parts.indexOf('fourth'); if (w >= 0) q[w] = Math.sqrt(Math.max(0, 1 - q.reduce((s, x) => s + x * x, 0))); if (!whole.has(i)) return q; const l = Math.hypot(...q) || 1; return q.map(x => x / l); };
    return parts.some(x => typeof x === 'object') ? { frames: Array.from({ length: frames }, (_, k) => one(k)) } : { still: one(0) };
  });
}

// ---- Making ----------------------------------------------------------------------------------------------------------
const STEADY = 1e-6;
// tracks: [{ bone, kind, type }]; values: for each { still } or { frames } as decode gives them. Rotations are [x, y, z, w].
export function encode({ tracks, values, frames, signature, bits = 16 }) {
  if (!(frames >= 2 && frames <= 65535)) bad(`${frames} frames: from 2 to 65535 can be made`);
  const lists = CHANNEL.map(() => []), still = [[], [], []], steps = [];
  tracks.forEach((t, i) => {
    const size = PARTS[t.type], v = values[i];
    if (!size) bad(`a track of type ${t.type} cannot be made`);
    let rows = v.still ? [v.still] : v.frames;
    if (rows.length !== 1 && rows.length !== frames) bad(`the track of ${hex(t.bone)} has ${rows.length} values for ${frames} frames`);
    if (rows.some(r => r.length !== size || !r.every(Number.isFinite))) bad(`the track of ${hex(t.bone)} takes ${size} numbers a frame`);
    let left = 3;
    if (t.type === 0) {
      rows = rows.map(q => { const l = Math.hypot(...q); if (l < 1e-6) bad(`the track of ${hex(t.bone)}: [0, 0, 0, 0] is no rotation`); return q.map(x => x / l); });
      // A turn and its opposite are the same rotation, but between the two the game goes through every other one: a body was drawn turned by 90
      // degrees for a frame. So the signs go on from frame to frame.
      for (let k = 1; k < rows.length; k++) if (rows[k].reduce((n, x, c) => n + x * rows[k - 1][c], 0) < 0) rows[k] = rows[k].map(x => -x);
      // One of the four is left out and worked out from the others, as what is above 0: one that never changes its sign, the last if it can be.
      const clear = c => { const l = rows.map(q => q[c]), lo = Math.min(...l), hi = Math.max(...l); return lo > 0 ? lo : hi < 0 ? -hi : 0; };
      left = rows.length === 1 || clear(3) > 0.02 ? 3 : [0, 1, 2].reduce((a, c) => (clear(c) > clear(a) ? c : a), 3);
      if (rows.length > 1 && clear(left) <= 0.02) left = null;
      if (left !== null && rows[0][left] < 0) rows = rows.map(q => q.map(x => -x));
    }
    const shown = t.type === 0 ? [0, 1, 2, 3].filter(c => c !== left) : [0, 1, 2].slice(0, size), moving = [];
    for (const c of shown) { let lo = Infinity, hi = -Infinity; for (const r of rows) { if (r[c] < lo) lo = r[c]; if (r[c] > hi) hi = r[c]; } moving.push(hi - lo > STEADY ? [lo, hi] : null); }
    if (!moving.some(Boolean) && shown.join() === '0,1,2') { const k = t.type === 0 ? STILL_TURN : STILL_PLACE; lists[k].push(4 * i); still[k].push(...rows[0].slice(0, 3)); return; }
    moving.forEach((m, j) => {
      const c = shown[j];
      if (!m) { lists[STILL].push(4 * i + c); still[STILL].push(rows[0][c]); return; }
      lists[STEPS].push(4 * i + c);
      steps.push({ low: m[0], step: (m[1] - m[0]) / (2 ** bits - 1), of: k => rows[k][c] });
    });
    if (t.type === 0) lists[left === null ? ALL_FOUR : FOURTH].push(4 * i + (left ?? 0));
  });
  const wide = bits * steps.length, row = Math.ceil(wide / 32) * 4;
  if (wide > 65535) bad('too many channels move at once');
  const flat = still.flat(), head = 4 * flat.length + 12 * steps.length, tail = 22 + lists.reduce((n, l) => n + 2 * ((l.length + 3) & ~3), 0);
  // Which channels say where the whole body goes, first its place and then its turn: the kind and part of each, where its value
  // stands (counted in fours of bytes over all kinds) and at which bit of a frame. The game reads the path of a clip from this list alone.
  const starts = [];
  lists.reduce((n, l, k) => { starts[k] = n; return n + (CHANNEL[k] ?? 0) / 4 * l.length; }, 0);
  const mover = [KINDS.movetranslation, KINDS.moverotation].map(kind => lists.flatMap((l, k) => l.map((x, n) => (tracks[x >> 2].kind === kind ? [k, x & 3, starts[k] + (CHANNEL[k] ?? 0) / 4 * n, k < STEPS ? 0 : k === STEPS ? bits * n : wide] : null)).filter(Boolean)));
  const refs = mover.every(l => l.length) ? mover.flat() : [], end = 0x20 + head + row * frames + tail, length = end + 6 * refs.length, b = Buffer.alloc((length + 3) & ~3);
  b.writeUInt32LE(signature >>> 0, 0); b.writeUInt32LE(b.length - 0x20, 4); b.writeUInt32LE(head, 0xc); b.writeUInt32LE(end, 0x10);
  b.writeUInt16LE(2, 0x14); b.writeUInt16LE(frames, 0x16); b.writeUInt16LE(row, 0x18); b.writeUInt16LE(wide, 0x1c); b[0x1e] = CHANNEL.length; b[0x1f] = refs.length ? mover[0].length << 4 | mover[1].length : 0;
  let p = 0x20;
  for (const x of flat) p = b.writeFloatLE(x, p);
  for (const s of steps) { p = b.writeUInt32LE(bits, p); p = b.writeFloatLE(s.step, p); p = b.writeFloatLE(s.low, p); }
  for (let k = 0; k < frames; k++, p += row) steps.forEach((s, i) => {
    let n = Math.max(0, Math.min(2 ** bits - 1, Math.round((s.of(k) - s.low) / s.step)));
    for (let q = i * bits; n; q++, n >>>= 1) if (n & 1) b[p + (q >> 3)] |= 1 << (q & 7);
  });
  for (const l of lists) p = b.writeUInt16LE(l.length, p);
  for (const l of lists) for (let i = 0; i < ((l.length + 3) & ~3); i++) p = b.writeUInt16LE(l[i] ?? 4 * tracks.length, p);
  for (const [k, part, place, bit] of refs) { b[p] = k; b[p + 1] = part; b.writeUInt16LE(place, p + 2); b.writeUInt16LE(bit, p + 4); p += 6; }
  return b;
}
// An animation as readClips gives them, made of values.
export function animationOf({ name = 'own', tracks, values, frames, seconds, signature, flags, bits }) {
  const raw = encode({ tracks, values, frames, signature, bits }), tracksRaw = Buffer.alloc(12 * tracks.length);
  tracks.forEach((t, i) => { tracksRaw.writeUInt32LE(t.bone, 12 * i); tracksRaw.writeUInt32LE(t.kind, 12 * i + 4); tracksRaw.writeUInt32LE(t.type, 12 * i + 8); });
  const a = { name, flags, frames, perSequence: frames - 1, seconds, signature, longest: raw.length, tracks, tracksRaw, sequences: [] };
  a.sequences.push(sequenceAt(raw, 0, name, tracks.length, raw.length));
  return a;
}
export const clipOf = (name, animations, tags = []) => ({ name, seconds: animations[0].seconds, tags, parts: animations.map(animation => ({ group: 0, nameHash: joaat(animation.name), from: 0, to: animation.seconds, rate: 1, animation })) });

// A foot that comes down, as the game's own walks have it: which foot, and that it is a step.
export const FOOT = { tag: joaat('foot'), right: 0x39c3ccb8, step: 0x2438c02b };
export const footTag = (phase, right) => ({ name: FOOT.tag, from: phase, to: phase, values: [{ name: FOOT.step, type: 3, value: 1 }, { name: FOOT.right, type: 3, value: right ? 1 : 0 }] });

// What a clip moves, in words.
export function describeClip(clip) {
  const kinds = clip.parts.flatMap(p => p.animation.tracks), way = travelOf(clip), n = k => kinds.filter(t => t.kind === k).length, bones = n(KINDS.bonerotation), face = n(KINDS.face);
  return { clip: clip.name, seconds: Math.round(clip.seconds * 1000) / 1000, frames: Math.max(...clip.parts.map(p => p.animation.frames)), moves: bones && face ? 'body and face' : bones ? 'body' : face ? 'face' : 'other', bones, faceChannels: face, ...(way && { travels: way }), ...(clip.tags?.length && { tags: clip.tags.length }) };
}
// Whether a clip carries the person along, and where to at its end: { metres: from begin to end, to: [right, ahead, up], turned: degrees };
// null when it stays; { unread: true } when its values are of a kind that only the game reads.
export function travelOf(clip) {
  for (const { animation: a, from, to } of clip.parts ?? []) {
    const i = a.tracks.findIndex(t => t.kind === KINDS.movetranslation), j = a.tracks.findIndex(t => t.kind === KINDS.moverotation);
    if (i < 0) continue;
    const v = decode(a), at = (t, s) => v[t].still ?? v[t].frames[Math.max(0, Math.min(a.frames - 1, Math.round(s / a.seconds * (a.frames - 1))))];
    if (!v[i] || (j >= 0 && !v[j])) return { unread: true };
    const p = at(i, from), q = at(i, to), yaw = r => 2 * Math.atan2(r[2], r[3]), h = j < 0 ? 0 : yaw(at(j, from)), g = j < 0 ? 0 : yaw(at(j, to)), d = q.map((x, k) => x - p[k]), c = Math.cos(h), s = Math.sin(h);
    const way = [d[0] * c + d[1] * s, d[1] * c - d[0] * s, d[2]], turned = ((g - h) * 180 / Math.PI % 360 + 540) % 360 - 180, cm = x => Math.round(x * 100) / 100 + 0;
    if (Math.hypot(...way) < 0.02 && Math.abs(turned) < 1) return null;
    return { metres: cm(Math.hypot(...way)), to: way.map(cm), turned: Math.round(turned) };
  }
  return null;
}

// ---- For the addon (clip.add) ----------------------------------------------------------------------------------------
export function pack(clip) {
  if (clip.unread) bad(`clip ${clip.name}: ${clip.unread}`);
  const chunks = [];
  let size = 0;
  const add = raw => { const at = size; chunks.push(raw); size += raw.length; const pad = -size & 15; if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; } return at; };
  const parts = clip.parts.map(({ group, nameHash, from, to, rate, animation: a }) => ({ group, name: nameHash, from, to, rate, frames: a.frames, perSequence: a.perSequence, seconds: a.seconds, signature: a.signature, flags: a.flags,
    sequences: a.sequences.map(s => ({ at: add(s.raw), length: s.raw.length })), tracksAt: add(a.tracksRaw), tracks: a.tracks.length }));
  return { seconds: clip.seconds, parts, tags: [...(clip.tags ?? [])].sort((x, y) => x.from - y.from), file: Buffer.concat(chunks) };
}

// ---- A file of it ----------------------------------------------------------------------------------------------------
// A dictionary's file with other animations in one of its clips: the new values go at the end, and the clip points there.
// The other clips stay as they are.
export function writeInto(file, name, animations, tags = []) {
  const { body, clips } = readClips(file);
  if (!clips.find(c => c.name === name)?.parts) bad(`the file has no clip ${name} that can be written`);
  const to = o => Number(body.readBigUInt64LE(o)) - TOP, count = body.readUInt32LE(0x50), list = to(0x48);
  let c = -1;
  for (let i = 0; i < count && c < 0; i++) for (let e = to(list + 8 * i); e >= 0; e = to(e + 16)) if (body.readUInt32LE(e) === joaat(name)) { c = to(e + 8); break; }
  const items = to(to(c + 0x68)), old = to(items), seconds = animations[0].seconds, chunks = [Buffer.from(body), Buffer.alloc(-body.length & 15)];
  let size = body.length + chunks[1].length;
  const add = raw => { const at = size; chunks.push(raw, Buffer.alloc(-raw.length & 15)); size += raw.length + (-raw.length & 15); return BigInt(TOP + at); };
  const rows = animations.map(animation => {
    const a = Buffer.from(body.subarray(old, old + 0x70)), item = Buffer.alloc(0x38), pointer = Buffer.alloc(8), title = Buffer.from(animation.name + '\0', 'latin1');
    a.writeUInt32LE(animation.flags, 0x20); a.writeUInt16LE(animation.frames, 0x24); a.writeUInt16LE(animation.perSequence, 0x26); a.writeFloatLE(animation.seconds, 0x28); a.writeUInt32LE(animation.signature, 0x2c);
    a.writeBigUInt64LE(add(title), 0x30); a.writeUInt16LE(title.length - 1, 0x38); a.writeUInt16LE(title.length, 0x3a);
    a.writeUInt32LE(animation.sequences[0].raw.length, 0x48);
    pointer.writeBigUInt64LE(add(animation.sequences[0].raw));
    a.writeBigUInt64LE(add(pointer), 0x50); a.writeUInt16LE(1, 0x58); a.writeUInt16LE(1, 0x5a);
    a.writeBigUInt64LE(add(animation.tracksRaw), 0x60); a.writeUInt16LE(animation.tracks.length, 0x68); a.writeUInt16LE(animation.tracks.length, 0x6a);
    item.writeBigUInt64LE(add(a), 0); item.writeUInt32LE(joaat(animation.name), 8); item.writeFloatLE(animation.seconds, 0x2c); item.writeFloatLE(1, 0x30);
    return item;
  });
  const group = Buffer.alloc(0x18);
  group.writeBigUInt64LE(add(Buffer.concat(rows)), 0); group.writeUInt16LE(rows.length, 8); group.writeUInt16LE(rows.length, 10); group.writeFloatLE(seconds, 0x10);
  const row = [...tags].sort((x, y) => x.from - y.from), head28 = Buffer.alloc(0x28), values = Buffer.alloc(12 * row.reduce((n, t) => n + t.values.length, 0)), items50 = Buffer.alloc(0x50 * row.length);
  // The list, its tags and their values stand behind each other, so the distances are known.
  const tagsAt = size, itemsAt = tagsAt + 0x30, valuesAt = itemsAt + items50.length;
  head28.writeBigUInt64LE(BigInt(TOP + c), 0x10); head28.writeUInt32LE(row.length, 0x18); head28.writeUInt32LE(row.length, 0x1c); head28.writeBigInt64LE(BigInt(row.length ? itemsAt - (tagsAt + 0x20) : 1), 0x20);
  row.reduce((n, t, i) => {
    const o = 0x50 * i, k = t.values.length;
    items50.writeUInt32LE(k, o + 0x10); items50.writeUInt32LE(k, o + 0x14); items50.writeBigInt64LE(BigInt(k ? valuesAt + 12 * n - (itemsAt + o + 0x18) : 1), o + 0x18); items50.writeBigInt64LE(1n, o + 0x28);
    items50.writeBigUInt64LE(BigInt(TOP + tagsAt), o + 0x30); items50.writeUInt16LE(2, o + 0x38); items50.writeUInt16LE(i, o + 0x3a); items50.writeUInt32LE((t.name * 31 + i) >>> 0, o + 0x3c);
    items50.writeUInt32LE(t.name, o + 0x40); items50.writeFloatLE(t.from, o + 0x48); items50.writeFloatLE(t.to, o + 0x4c);
    t.values.forEach((v, j) => { const p = 12 * (n + j); values.writeUInt32LE(v.name, p); values.writeUInt16LE(v.type, p + 4); values.writeUInt16LE(0xffff, p + 6); values.writeUInt32LE(v.value >>> 0, p + 8); });
    return n + k;
  }, 0);
  add(Buffer.concat([head28, Buffer.alloc(8), items50, values]));
  const groupAt = add(group), out = Buffer.concat(chunks), head = Buffer.from(file.subarray(0, 16));
  out.writeBigUInt64LE(BigInt(TOP + tagsAt), c + 0x40);
  out.writeBigUInt64LE(groupAt, c + 0x68); out.writeUInt16LE(1, c + 0x70); out.writeUInt16LE(1, c + 0x72); out.writeFloatLE(seconds, c + 0x78);
  head.writeUInt32LE(out.length | file.readUInt32LE(8) & 15, 8);
  return Buffer.concat([head, out]);
}
