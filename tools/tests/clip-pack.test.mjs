// Clips of one's own (mcp/lang/clip-pack.mjs, mcp/lang/modules/own_clips.mjs): what is made reads back as it was asked for, and a
// broken file is refused with its reason, as the game would end on it. The dictionary here is built by the test: nothing of the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FOOT, KINDS, animationOf, clipOf, decode, describeClip, footTag, joaat, pack, readClips, travelOf, writeInto } from '../../mcp/lang/clip-pack.mjs';
import { FACE_NAMES, install, make, timed, turned } from '../../mcp/lang/modules/own_clips.mjs';

const TOP = 0x5000_0000;
// A dictionary's file with these clips: { name, seconds, animations }.
function fileOf(clips, name = 'test@dictionary') {
  const chunks = [];
  let size = 0;
  const add = b => { const at = size; chunks.push(b, Buffer.alloc(-b.length & 15)); size += b.length + (-b.length & 15); return BigInt(TOP + at); };
  const text = s => add(Buffer.from(s + '\0', 'latin1')), words = (...v) => { const b = Buffer.alloc(8 * v.length); v.forEach((x, i) => b.writeBigUInt64LE(BigInt(x), 8 * i)); return b; };
  const head = Buffer.alloc(0xb0);
  add(head);
  const links = clips.map(c => {
    const items = c.animations.map(a => {
      const o = Buffer.alloc(0x70), it = Buffer.alloc(0x38);
      o.writeUInt32LE(a.flags, 0x20); o.writeUInt16LE(a.frames, 0x24); o.writeUInt16LE(a.perSequence, 0x26); o.writeFloatLE(a.seconds, 0x28); o.writeUInt32LE(a.signature, 0x2c);
      o.writeBigUInt64LE(text(a.name), 0x30); o.writeUInt32LE(a.longest, 0x48);
      o.writeBigUInt64LE(add(words(add(a.sequences[0].raw))), 0x50); o.writeUInt16LE(1, 0x58);
      o.writeBigUInt64LE(add(a.tracksRaw), 0x60); o.writeUInt16LE(a.tracks.length, 0x68);
      it.writeBigUInt64LE(add(o), 0); it.writeUInt32LE(joaat(a.name), 8); it.writeFloatLE(a.seconds, 0x2c); it.writeFloatLE(1, 0x30);
      return it;
    });
    const group = Buffer.alloc(0x18), o = Buffer.alloc(0x90), key = BigInt(joaat(name)) << 32n | BigInt(joaat(c.name));
    group.writeBigUInt64LE(add(Buffer.concat(items)), 0); group.writeUInt16LE(items.length, 8); group.writeFloatLE(c.seconds, 0x10);
    o.writeUInt32LE(c.kind ?? 2, 0x20); o.writeBigUInt64LE(text(`pack:/${c.name}.clip`), 0x28); o.writeBigUInt64LE(key, 0x58);
    o.writeBigUInt64LE(add(group), 0x68); o.writeUInt16LE(1, 0x70); o.writeFloatLE(c.seconds, 0x78);
    return [key, add(o)];
  });
  const count = 3, buckets = Array(count).fill(0n);
  for (const [key, at] of links) { const b = Number(key % BigInt(count)); buckets[b] = add(words(key, at, buckets[b], 0)); }
  head.writeBigUInt64LE(text(name), 0x38); head.writeBigUInt64LE(add(words(...buckets)), 0x48); head.writeUInt32LE(count, 0x50); head.writeUInt32LE(clips.length, 0x58); head.writeUInt32LE(joaat(name), 0x68); head.writeUInt32LE(2, 0x6c);
  const body = Buffer.concat(chunks), rsc = Buffer.from('52534338411f00000000000001000000', 'hex');
  rsc.writeUInt32LE(body.length | 4, 8);
  return Buffer.concat([rsc, body]);
}
const track = (bone, kind, type) => ({ bone: typeof bone === 'string' ? joaat(bone) : bone, kind, type });
const BODY = [track(0, KINDS.moverotation, 0), track(0, KINDS.movetranslation, 2), track('SKEL_R_UPPERARM', KINDS.bonerotation, 0), track('SKEL_HEAD', KINDS.bonerotation, 0), track('SKEL_PELVIS', KINDS.bonetranslation, 2)];
const FACE = [...FACE_NAMES.map(n => track('face_' + n, KINDS.face, /^(jaw|mouth|tongue0[12]|tongueaim|[lr]_eye)$/.test(n) ? 3 : 4))];
const REST = [{ still: [0, 0, 0, 1] }, { still: [0, 0, 0] }, { still: [0.5, 0.5, 0.5, 0.5] }, { still: [0, 0, 0, 1] }, { still: [0, 0, 1] }];
const bodyBase = [{ tracks: BODY, values: REST, signature: 0x1234, flags: 0x150 }], faceBase = [{ tracks: FACE, values: FACE.map(t => ({ still: Array(t.type === 3 ? 2 : 1).fill(0.3) })), signature: 0x99, flags: 0x140 }];
const near = (a, b, e = 1e-3) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < e), `${a} is not ${b}`);
const same = (a, b, e) => near(a.reduce((s, x, i) => s + x * b[i], 0) < 0 ? a.map(x => -x) : a, b, e);  // a rotation and its opposite are one
const wave = make({ seconds: 2, bones: { rightUpperArm: { 0: [0, 0, 0], 1: [0, -80, 0], 2: [0, 0, 0] } }, move: { pelvis: { 0: [0, 0, 0], 2: [0, 0, -0.5] } } }, bodyBase);

test('a body made of degrees reads back from its file, and the rest stands still', () => {
  const { dict, clips } = readClips(fileOf([{ name: 'wave', seconds: 2, animations: wave }, { name: 'other', seconds: 2, animations: wave }]));
  assert.equal(dict, 'test@dictionary');
  assert.deepEqual(clips.map(c => c.name).sort(), ['other', 'wave']);
  const c = clips.find(x => x.name === 'wave'), v = decode(c.parts[0].animation);
  assert.deepEqual(describeClip(c), { clip: 'wave', seconds: 2, frames: 61, moves: 'body', bones: 2, faceChannels: 0 });
  same(v[2].frames[0], REST[2].still);
  same(v[2].frames[30], turned(REST[2].still, [0, -80, 0]));
  near(v[4].frames[60], [0, 0, 0.5]);
  near(v[3].still, [0, 0, 0, 1]);
  assert.equal(c.parts[0].animation.sequences[0].mover, 2, 'where the body stands is said by a place and a turn');
});

test('a face: both sides at once, the jaw as one number, an eye as two, everything else at rest', () => {
  const [a] = make({ seconds: 1, fps: 60, face: { jaw: { 0: 0, 0.5: 0.7, 1: 0 }, eyelid: [0, -1, 0], l_eye: [[0, 0], [0.5, -0.2]] } }, faceBase), v = decode(a), of = n => v[FACE.findIndex(t => t.bone === joaat('face_' + n))];
  assert.equal(a.frames, 61);
  near(of('jaw').frames[30], [0, -0.7]);
  near(of('l_eyelid').frames[30], [-1]); near(of('r_eyelid').frames[30], [-1]);
  near(of('l_eye').frames[60], [0.5, -0.2]);
  near(of('r_eye').still ?? of('r_eye').frames[0], [0, 0]);
});

test('whole rotations go in as they are, also past half a turn', () => {
  const list = Array.from({ length: 31 }, (_, i) => { const h = i * Math.PI / 30; return [0, 0, Math.sin(h), Math.cos(h)]; }), [a] = make({ seconds: 1, bones: { head: list } }, bodyBase), v = decode(a);
  for (const i of [0, 7, 14, 22, 30]) same(v[3].frames[i], list[i], 6e-3);
});

test('values over time: smooth between keys, straight between captured frames', () => {
  const keyed = timed({ 0: 0, 1: 10 }, 1, [1], 'x'), list = timed([0, 10], 1, [1], 'x');
  assert.ok(keyed(0.25)[0] < 2 && Math.abs(keyed(0.5)[0] - 5) < 1e-9);
  assert.equal(list(0.25)[0], 2.5);
  assert.deepEqual(timed([1, 2, 3], 1, [3, 4], 'x')(0.5), [1, 2, 3], 'one value for all of it');
  assert.throws(() => timed({ 0: [0, 0], 1: [0, 0] }, 1, [3, 4], 'bones.head'), /bones\.head: \[0,0\] is not 3 numbers or 4 numbers/);
  assert.throws(() => timed({ 0: 0, 5: 1 }, 1, [1], 'x'), /seconds from 0 to 1/);
});

test('what cannot be made is said', () => {
  assert.throws(() => make({ seconds: 1, bones: { elbow: [0, 0, 0] } }, bodyBase), /no bone "elbow"/);
  assert.throws(() => make({ seconds: 1, bones: { leftHand: [0, 0, 0] } }, bodyBase), /does not turn leftHand/);
  assert.throws(() => make({ seconds: 1, face: { smile: 1 } }, faceBase), /no channel "smile"/);
  assert.throws(() => make({ seconds: 1, face: { jaw: [0, 9] } }, faceBase), /outside -1 to 1/);
  assert.throws(() => make({ seconds: 1, bones: { head: [0, 0, 0] }, speed: 2 }, bodyBase), /unknown field speed/);
  assert.throws(() => make({ seconds: 1 }, bodyBase), /nothing moves/);
});

test('a broken file is refused with its reason', () => {
  const good = fileOf([{ name: 'wave', seconds: 2, animations: wave }]), change = (at, bytes) => { const b = Buffer.from(good); Buffer.from(bytes).copy(b, at); return b; };
  const seq = good.indexOf(wave[0].sequences[0].raw), lists = seq + 0x20 + wave[0].sequences[0].values + 61 * wave[0].sequences[0].row;
  assert.throws(() => readClips(Buffer.from('nothing')), /too short/);
  assert.throws(() => readClips(change(0, 'RSC7')), /GTA V's \.ycd/);
  assert.throws(() => readClips(change(4, [0x0d, 0, 0, 0])), /another type or version \(0x0000000D\)/);
  assert.throws(() => readClips(good.subarray(0, good.length - 64)), /cut off or changed/);
  assert.throws(() => readClips(change(seq + 0x16, [0xff, 0xff])), /do not fit/);
  assert.throws(() => readClips(change(seq + 4, [0xff, 0xff, 0xff, 0])), /does not fit in the file/);
  assert.throws(() => readClips(change(lists + 22, [0xf0, 0xff])), /a channel belongs to track/);
  assert.throws(() => readClips(change(good.indexOf('pack:/wave.clip') + 6, 'rave')), /the game would not find it/);
  assert.throws(() => readClips(change(16 + 0x48, [0, 0, 0, 0x60])), /lies outside the file/);
});

test('a clip is written into a file of the game without touching the others', () => {
  const nod = make({ seconds: 1, bones: { head: { 0: [0, 0, 0], 1: [20, 0, 0] } } }, bodyBase), out = readClips(writeInto(fileOf([{ name: 'wave', seconds: 2, animations: wave }, { name: 'other', seconds: 2, animations: wave }]), 'wave', nod));
  assert.equal(out.clips.find(c => c.name === 'wave').seconds, 1);
  same(decode(out.clips.find(c => c.name === 'wave').parts[0].animation)[3].frames[30], turned([0, 0, 0, 1], [20, 0, 0]));
  assert.equal(out.clips.find(c => c.name === 'other').parts[0].animation.frames, 61);
});

test('what goes to the addon lies whole in its file', () => {
  const { file, parts, seconds } = pack(clipOf('wave', wave));
  assert.equal(seconds, 2);
  for (const p of parts) { assert.ok(p.sequences.every(s => s.at % 16 === 0 && s.at + s.length <= file.length)); assert.ok(p.tracksAt + 12 * p.tracks <= file.length); assert.equal(p.tracks, BODY.length); }
});

test('anim.load: a file, a clip of several, a name taken over, and what it refuses', async () => {
  const sent = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-clip-test-')), one = path.join(dir, 'one.zcd'), two = path.join(dir, 'two.zcd');
  const { load, unload } = install({ GtaError: Error, globals: { anim: { dictionary: async () => ({ state: 'verified', value: { loaded: true } }) } },
    op: async (name, p) => { sent.push([name, p, p.file && fs.statSync(p.file).size]); return name === 'clip.list' ? { clips: [{ id: 3, dict: 'd', clip: 'mine' }] } : name === 'clip.remove' ? { state: 'verified', removed: [{ clip: 'mine' }], left: 0 } : { state: 'verified' }; } }).into.anim;
  try {
    fs.writeFileSync(one, fileOf([{ name: 'wave', seconds: 2, animations: wave }]));
    fs.writeFileSync(two, fileOf([{ name: 'wave', seconds: 2, animations: wave }, { name: 'nod', seconds: 2, animations: wave }, { name: 'odd', kind: 1, seconds: 2, animations: wave }]));
    const r = await load(one, { as: 'hello' });
    assert.deepEqual([r.clip, r.moves, r.seconds, r.state], ['hello', 'body', 2, 'verified']);
    assert.equal(sent[0][0], 'clip.add');
    assert.ok(sent[0][1].as === 'hello' && sent[0][2] > 0 && !sent[0][1].over && !fs.existsSync(sent[0][1].file), 'the file for the addon is there while it reads, and not after');
    assert.equal((await load(two)).clips.length, 2);
    sent.length = 0;
    await load(two, { clip: 'nod', instead: { dict: 'some@dict', clip: 'idle' } });
    assert.ok(sent[0][1].over === true && sent[0][1].dict === 'some@dict' && sent[0][1].as === 'idle' && sent[0][1].like === 'idle');
    await assert.rejects(load(two, { as: 'x' }), /say which with clip/);
    await assert.rejects(load(two, { clip: 'odd' }), /of kind 1/);
    await assert.rejects(load(path.join(dir, 'none.zcd')), /there is no file/);
    await assert.rejects(load({ seconds: 1, bones: {}, face: {} }), /two clips/);
    assert.deepEqual((await unload('mine')).removed, ['mine']);
    await assert.rejects(unload('yours'), /There are: mine/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a path and its steps come back from a file: where the person goes, and which foot when', () => {
  const walk = make({ seconds: 3, bones: { head: [0, 0, 5] }, path: { 0: [0, 0, 0, 0], 1.5: [0, 2, 0, 0], 3: [-1, 3, 0.2, 90] } }, bodyBase), tags = [footTag(0.75, false), footTag(0.25, true)];
  const back = readClips(writeInto(fileOf([{ name: 'wave', seconds: 2, animations: wave }, { name: 'other', seconds: 2, animations: wave }]), 'wave', walk, tags)).clips, c = back.find(x => x.name === 'wave');
  assert.deepEqual(travelOf(c), { metres: 3.17, to: [-1, 3, 0.2], turned: 90 });
  assert.equal(c.parts[0].animation.flags & 0x10, 0x10);
  assert.deepEqual(c.tags.map(t => [t.name, t.from, t.values.find(v => v.name === FOOT.right).value]), [[FOOT.tag, 0.25, 1], [FOOT.tag, 0.75, 0]]);
  assert.equal(back.find(x => x.name === 'other').tags?.length ?? 0, 0);
  // The game reads the path from a list of its own at the end of the values: each part of place and turn once.
  const { raw } = walk[0].sequences[0];
  assert.equal(raw[0x1f] >> 4, 3); assert.equal(raw[0x1f] & 15, 4);
  assert.deepEqual(pack(clipOf('x', walk, tags)).tags.map(t => t.from), [0.25, 0.75]);
});

test('a turn that goes on past 180 degrees has no jump of its signs, whichever way it is kept', () => {
  const about = (axis, deg) => { const q = [0, 0, 0, Math.cos(deg * Math.PI / 360)]; q[axis] = Math.sin(deg * Math.PI / 360); return q; }, n = 61;
  const mix = k => { const a = about(2, 400 * k / (n - 1) - 20); return a.map((v, i) => v + (i === 0 ? 0.01 : 0)); };
  const turns = [k => about(2, 150 + k), k => about(0, -k * 6), mix, k => about(1, k)].map((f, i) => ({ bone: 100 + i, frames: Array.from({ length: n }, (_, k) => { const q = f(k), l = Math.hypot(...q), s = k % 7 === 3 ? -1 : 1; return q.map(x => x * s / l); }) }));
  const a = animationOf({ tracks: turns.map(t => ({ bone: t.bone, kind: KINDS.bonerotation, type: 0 })), values: turns.map(t => ({ frames: t.frames })), frames: n, seconds: 2, signature: 1, flags: 0 }), read = decode(a), lists = a.sequences[0].lists;
  assert.deepEqual([lists[7], lists[8]], [[2, 15], [4, 8]], 'which of the four is left out, or none');
  read.forEach((t, i) => t.frames.forEach((q, k) => {
    const dot = (u, v) => u.reduce((m, x, c) => m + x * v[c], 0);
    assert.ok(Math.abs(dot(q, turns[i].frames[k])) > 0.99999, `track ${i} frame ${k}`);
    if (k) assert.ok(dot(q, t.frames[k - 1]) > 0.9, `track ${i} jumps in frame ${k}`);
  }));
});
