// A wrong name names the ones that come nearest, and a value of a planning call that cannot be used is said by its place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestOf } from '../../mcp/lang/options.mjs';
import { judged } from '../../mcp/lang/accepts.mjs';

test('the nearest names stand in the text, and nothing where none is near', () => {
  assert.match(nearestOf('fireorks', ['smoke', 'fireworks', 'fog']), /^ Nearest: "fireworks"/);
  assert.equal(nearestOf('zzqx nothing', ['smoke', 'fog']), '');
});

test('a planning call that falls over a value says which one; a null that counts for nothing is said, one that is an answer is not', () => {
  const notes = [], ctx = { note: t => notes.push(t), shown: v => JSON.stringify(v), Err: Error }, call = (args, make) => judged(function plan() {}, 'zoneDesk.plan', args, make, ctx);
  assert.throws(() => call([{ a: { b: NaN } }], () => { throw new TypeError('x is undefined'); }), /zoneDesk\.plan cannot use what it was given: .*a\.b/);
  call([{ size: null }], () => 1); assert.match(notes.join(), /size was given as null/);
  notes.length = 0; call([{ state: 'planned', visualConfirmed: null, best: null }], () => 1); assert.deepEqual(notes, []);
});
