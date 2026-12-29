// How tools/check/check-sim-truth.mjs compares an answer of the simulator with the game's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { alike, clean, differences, honest, record, why } from '../sim/truth/compare.mjs';

const of = (value, ms = 100) => record({ ok: true, value, ms }), bad = error => record({ ok: false, error, ms: 5 });
const kinds = (a, b) => differences(a, b).map(d => `${d.what} ${d.path}`);

test('the same answer with other handles, times and a little other numbers is the same', () => {
  const a = { state: 'verified', handle: '0x1:0x2', seconds: 7.1, pos: [10, 20, 5], at: 1, note: 'took 7 s' }, b = { state: 'verified', handle: '0x9:0x2', seconds: 8, pos: [11, 20.5, 5.4], at: 99, note: 'took 8 s' };
  assert.deepEqual(differences(of(a), of(b)), []);
});
test('each kind of difference has its name and its place', () => {
  assert.deepEqual(kinds(of({ r: { state: 'verified' } }), of({ r: { state: 'partial' } })), ['state .r.state']);
  assert.deepEqual(kinds(of({ a: 1, b: 2 }), of({ a: 1 })), ['shape .b']);
  assert.deepEqual(kinds(of({ on: true }), of({ on: false })), ['value .on']);
  assert.deepEqual(kinds(of({ kmh: 40 }), of({ kmh: 0 })), ['number .kmh']);
  assert.deepEqual(kinds(of({ p: [0, 0, 5] }), of({ p: [0, 9, 5] })), ['place .p']);
  assert.deepEqual(kinds(of([1]), of([])), ['value the answer']);
  assert.deepEqual(kinds(of(1), bad('It broke.')), ['outcome the answer']);
});
test('a height, a turn and a wait are compared as what they are', () => {
  assert.deepEqual(differences(of({ pos: [0, 0, 9.4], z: 8.4, rot: [0, 0, -94], waitedMs: 30 }), of({ pos: [0, 0, 8], z: 7, rot: [0, 0, 266], waitedMs: 900 })), []);
  assert.deepEqual(kinds(of({ pos: [0, 0, 9.4], z: 8.4, rot: [0, 0, 0], waitedMs: 30 }), of({ pos: [0, 0, 1], z: 0, rot: [0, 0, 90], waitedMs: 9000 })), ['place .pos', 'place .rot', 'number .waitedMs', 'number .z']);
  assert.deepEqual(differences(of({ found: { peds: 9 } }), of({ found: { peds: 0 } })), []);
});
test('two failures are the same only for the same reason', () => {
  assert.deepEqual(differences(bad('There is no weather "RAINING". Try: await game.weather()'), bad('There is no weather "CATS".  [line 3]')), []);
  assert.deepEqual(kinds(bad('The entity is gone: it was deleted.'), bad('Expected a position with three numbers.')), ['reason the answer']);
  assert.ok(alike('', ''));
});
test('nothing of a computer or of the game is kept', () => {
  assert.equal(clean('C:/Some/where/file.txt had "a name" and s_m_x_aa_worker_00 at 0x12:0x34, 5.5 m'), '<path> had "" and ~ at #, # m');
  assert.equal(why('No such thing 12. Try: help("x")  [line 2: secret]'), 'No such thing #.');
  assert.equal(JSON.stringify(record({ ok: true, value: { name: 'Somebody', label: 'a_b_c_d' }, ms: 1 })).includes('Somebody'), false);
});
test('the simulator saying that it has no part for something is known as that', () => {
  assert.ok(honest({ ok: false, error: 'the simulator has no particle effects' }));
  assert.ok(honest({ ok: true, value: { state: 'unsupported', reason: 'the simulator has no window' } }));
  assert.ok(!honest({ ok: true, value: { state: 'verified' } }));
});
