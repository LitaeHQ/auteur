// A held face (mcp/lang/modules/face_hold.mjs) and a mouth that speaks (mcp/lang/mouth.mjs): what is worked out before the game is asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { channelsOf } from '../../mcp/lang/modules/face_hold.mjs';
import { faceAt, faceKeys, faceNext, faceOf, faceRows } from '../../mcp/lang/face_film.mjs';
import { CHANNELS, SHAPES, fromSound, joined, overTime, placed, rowsOf } from '../../mcp/lang/mouth.mjs';
import { planFilm } from '../../mcp/lang/film_plan.mjs';

const fail = why => { throw new Error(why); };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);

test('channels go by plain words, one side or both, and the jaw opens with a positive number', () => {
  const c = Object.fromEntries(channelsOf({ jaw: 0.5, smile: 1, eyes: [0.2, -0.1], l_eyelid: -1 }, fail));
  assert.deepEqual(c.jaw, [0, -0.5]);
  assert.deepEqual([c.l_lipcorner_puller, c.r_lipcorner_puller], [[1], [1]]);
  // Lips stay shut over an open jaw unless they are let go of.
  assert.deepEqual([c.l_upperlip_together_part, c.r_lowerlip_together_part], [[0], [0]]);
  const chews = Object.fromEntries(channelsOf({ jaw: 0.5, upperlip_together_part: 1, lowerlip_together_part: 1 }, fail));
  assert.deepEqual([chews.l_upperlip_together_part, chews.r_lowerlip_together_part, channelsOf({ smile: 1 }, fail).some(([n]) => /together/.test(n))], [[1], [1], false]);
  assert.deepEqual([c.l_eye, c.r_eye], [[0.2, -0.1], [0.2, -0.1]], 'to their left and up, as the game has them');
  assert.deepEqual([c.l_eyelid, c.r_eyelid], [[-1], undefined]);
  // The later word wins, so a smile can be corrected on one side.
  assert.deepEqual(Object.fromEntries(channelsOf({ smile: 1, l_lipcorner_puller: 0 }, fail)).l_lipcorner_puller, [0]);
  for (const [bad, says] of [[{ jw: 1 }, /no channel "jw".*jaw/], [{ jaw: 9 }, /from -1 to 1/], [{ eyelid: [1, 2] }, /not a number/], [{ jaw: 'open' }, /not a number/]]) assert.throws(() => channelsOf(bad, fail), says);
});

test('the shapes a voice names are laid over the length of its sound', () => {
  const l = placed([[0, 100], [21, 100], [2, 200], [0, 600]], 1);
  assert.deepEqual(l.map(x => Math.round(x[0] * 1000)), [0, 100, 200, 400]);
  assert.deepEqual(placed([[1, 100]], 30)[0], [0, 1, 0.1]);  // a length that cannot belong to them is not believed
});

test('lips close for p, open for ah, and the mouth is the face\'s own in a pause', () => {
  const m = overTime([[0, 0, 0.5], [0.5, 21, 0.1], [0.6, 2, 0.2], [0.8, 0, 1.2]], 2), at = t => m.frames[Math.round(t * m.fps)];
  assert.equal(m.frames.length, 121);
  assert.equal(at(0.2).w, 0);
  near(at(0.54).press, SHAPES[21].press, 0.02, 'pressed'); near(at(0.54).jaw, 0, 0.02, 'shut'); near(at(0.68).jaw, SHAPES[2].jaw, 0.02, 'open');
  assert.equal(at(1.5).w, 0);
  // What is seen is the shape by how much of it shows: in a pause the shape changes where nothing of it does.
  for (let i = 1; i < m.frames.length; i++) for (const k of Object.keys(SHAPES[0])) { const [a, b] = [m.frames[i - 1], m.frames[i]]; assert.ok(Math.abs(b[k] * b.w - a[k] * a.w) < 0.4, `${k} jumps at frame ${i}`); }
});

test('a mouth from a sound opens where it is loud, shuts where it is silent, and tells dark from bright', () => {
  const rate = 16000, mono = new Float32Array(rate * 2);
  const tone = (from, to, hz) => { for (let i = Math.round(from * rate); i < to * rate; i++) for (const [f, a] of hz) mono[i] += a * Math.sin(2 * Math.PI * f * i / rate); };
  tone(0.3, 0.8, [[150, 0.3], [600, 0.2], [900, 0.1]]); tone(1.2, 1.7, [[150, 0.3], [350, 0.2], [2500, 0.1]]);
  const m = fromSound({ rate, mono }), at = t => m.frames[Math.round(t * m.fps)];
  assert.ok(at(0.55).jaw > 0.12 && at(1.45).jaw > 0.08, 'open where it sounds');
  assert.ok(at(1.0).jaw < 0.02 && at(1.0).w < 0.05, 'still in the silence');
  assert.ok(at(0.55).round > at(0.55).wide && at(1.45).wide > at(1.45).round, 'dark is round, bright is wide');
});

test('the rows for the addon have how much shows first and every channel once', () => {
  const r = rowsOf(overTime([[0, 0, 0.1], [0.1, 2, 0.4]], 0.5)), width = CHANNELS.reduce((n, c) => n + c[1] + 1, 0);
  assert.equal(r.values.length, r.frames * width);
  assert.equal(new Set(r.channels.map(c => c[0])).size, r.channels.length);
  const i = Math.round(0.26 * r.fps) * width;
  near(r.values[i], 1, 0.01, 'shows'); near(r.values[i + 2], -SHAPES[2].jaw, 0.02, 'the jaw opens downwards');
  // The lips are let go of in a vowel and pressed in a p.
  const p = rowsOf(overTime([[0, 21, 0.2], [0.2, 2, 0.4]], 0.6)), lips = CHANNELS.slice(0, CHANNELS.findIndex(c => c[0] === 'l_upperlip_together_part')).reduce((n, c) => n + c[1] + 1, 0);
  near(p.values[Math.round(0.08 * p.fps) * width + lips + 1], 1, 0.05, 'together in a p'); near(p.values[Math.round(0.36 * p.fps) * width + lips + 1], 0, 0.02, 'apart in ah');
});

// A shot's own way to sample keys, straight from one to the next.
const between = (keys, t) => { let i = keys.findIndex(k => k.at > t + 1e-9); if (!i) return keys[0].v; if (i < 0) return keys.at(-1).v; const [a, b] = [keys[i - 1], keys[i]], u = (t - a.at) / (b.at - a.at); return Array.isArray(a.v) ? a.v.map((v, k) => v + (b.v[k] - v) * u) : a.v + (b.v - a.v) * u; };
const only = (keys, pick) => { const l = keys.filter(k => pick(k) !== undefined).map(k => ({ at: k.at, v: pick(k) })); return l.length ? l : null; };

test('a face in a shot goes from key to key, and its clip runs with the film unless it is given a place', () => {
  const keys = [{ at: 0, face: { jaw: 0, eyes: [0, 0] } }, { at: 0.5, face: { clip: 'yawn' } }, { at: 1, face: { jaw: 1, eyes: [0.4, 0], look: 'camera' } }], f = faceKeys(keys, only, 'actor', fail);
  const s = faceAt(f, 0.75, between);
  near(s.jaw, 0.75, 1e-9, 'jaw'); near(s.eyes[0], 0.3, 1e-9, 'eyes'); assert.equal(s.look, 'camera'); near(s.time, 0.25, 1e-9, 'the clip began at its key');
  assert.equal(faceAt(f, 0.2, between).time, 0);
  const at = faceKeys([{ at: 0, face: { clip: 'yawn', phase: 0.2 } }, { at: 1, face: { phase: 0.6 } }], only, 'actor', fail);
  near(faceAt(at, 0.5, between).phase, 0.4, 1e-9, 'phase'); assert.equal(faceAt(at, 0.5, between).time, undefined);
  assert.throws(() => faceKeys([{ at: 0, face: { clip: 'yawn' } }, { at: 1, face: { clip: 'smile' } }], only, 'actor', fail), /one for the whole take/);
  assert.throws(() => faceKeys([{ at: 0, face: { phase: 0.5 } }], only, 'actor', fail), /go with clip/);
  for (const [bad, says] of [[{ phase: 2 }, /phase is 0/], [{ phase: 0, time: 1 }, /not both/], [{ jw: 1 }, /no channel "jw"/], [{ rest: 'gone' }, /rest is/], [7, /is \{ clip/]]) assert.throws(() => faceOf(bad, 'face', fail), says);
});

test('a face given frame by frame keeps what a frame leaves out, and the clip goes on', () => {
  const a = faceNext(undefined, { clip: 'yawn', jaw: 0.2 }, 0, 0, 'actor', fail), b = faceNext(a, undefined, 1, 0.1, 'actor', fail), c = faceNext(b, { jaw: 0.5 }, 2, 0.2, 'actor', fail), d = faceNext(c, { phase: 0.5 }, 3, 0.3, 'actor', fail);
  assert.deepEqual([a.time, b.time, c.time, d.time, d.phase], [0, 0.1, 0.2, undefined, 0.5]);
  assert.deepEqual([b.jaw, c.jaw, d.jaw], [0.2, 0.5, 0.5]);
  assert.throws(() => faceNext(undefined, { jaw: 1 }, 4, 0.4, 'actor', fail), /from frame 0 on/);
});

test('every frame of a take has its row: the mouth of the sound at that time, and over it what the frame says', () => {
  const mouth = rowsOf(overTime([[0, 0, 0.1], [0.1, 2, 0.4]], 0.5)), states = Array.from({ length: 13 }, (_, n) => ({ lips: 'x.wav', at: n / 24, smile: n / 12 }));
  const { rows, moments } = faceRows(states, 24, { lips: mouth }), width = rows.channels.reduce((n, c) => n + c[1] + 1, 0);
  assert.equal(rows.frames, 13); assert.equal(rows.values.length, 13 * width); assert.deepEqual(moments[6], [-1, 0.25]);
  const at = name => { let k = 0; for (const [n, z] of rows.channels) { if (n === 'face_' + name) return k; k += z + 1; } return -1; };
  near(rows.values[6 * width + at('jaw') + 2], -SHAPES[2].jaw, 0.03, 'the jaw of the word');
  near(rows.values[6 * width + at('l_lipcorner_puller') + 1], 0.5, 1e-6, 'the smile');
  const clip = faceRows([{ clip: 'yawn', phase: 0.5 }, { clip: 'yawn', phase: 1 }], 24, { seconds: 3 });
  assert.equal(clip.rows, null); assert.deepEqual(clip.moments, [[1.5, -1], [3, -1]]);
});

test('lines of one speaker lie on the time of the film, and a face alone is enough for an actor', () => {
  const line = rowsOf(overTime([[0, 0, 0.05], [0.05, 2, 0.4]], 0.5)), all = joined([{ from: 1, rows: line }, { from: 2, rows: line }], 3), width = CHANNELS.reduce((n, c) => n + c[1] + 1, 0);
  const jaw = t => all.values[Math.round(t * all.fps) * width + 2];
  assert.equal(all.frames, 3 * all.fps + 1);
  near(jaw(1.2), jaw(2.2), 1e-6, 'the same line twice'); near(jaw(1.2), -SHAPES[2].jaw, 0.05, 'the open word'); assert.equal(jaw(0.5), 0);
  const who = { handle: 5 }, shot = { seconds: 1, fps: 10, camera: { pos: [0, 0, 1], rot: [0, 0, 0] } };
  const plan = planFilm({ ...shot, actors: [{ who, face: { lips: [{ file: 'a.wav', from: 0.2 }] } }, { who, keys: [{ at: 0, face: { smile: 0 } }, { at: 0.9, face: { smile: 0.9 } }] }] });
  assert.deepEqual(plan.errors, []); near(plan.frames[5].who[0].face.at, 0.5, 1e-9, 'the time of the film'); near(plan.frames[5].who[0].face.smile, 0.5, 1e-9, 'beside the lips');
  const each = planFilm({ ...shot, camera: undefined, each: ({ frame }) => ({ ...(frame ? {} : { camera: shot.camera, actors: [{ who, face: { clip: 'yawn', jaw: 0.1 } }] }) }) });
  assert.deepEqual(each.errors, []); near(each.frames[7].who[0].face.time, 0.7, 1e-9, 'it runs on in frames that say nothing');
  assert.match(planFilm({ ...shot, actors: [{ who, face: { lips: [{ file: 'a.wav' }] } }] }).errors[0], /lips is a sound file/);
});
