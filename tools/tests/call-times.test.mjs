// The numbers of tools/bench/call-times.mjs, and its warning when a call becomes much slower.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { summary, slower, compared, kept } from '../lib/call-table.mjs';
import { CASES } from '../lib/call-cases.mjs';

const known = { a: { ms: 100, frames: 3, requests: 1, states: ['verified'] } }, now = o => ({ a: { ms: 100, frames: 3, requests: 1, states: ['verified'], ...o } });

test('a few runs become their median, their slowest and what they waited in', () => {
  const s = summary([{ ms: 10, frames: 1, state: 'verified', requests: 1, in: { batch: [1, 8] } }, { ms: 30, frames: 3, state: 'verified', requests: 1, in: { batch: [1, 20] } }, { ms: 12, frames: 1, state: 'verified', requests: 1, in: { sleep: [1, 2] } }]);
  assert.equal(s.ms, 12); assert.equal(s.slowest, 30); assert.match(s.waitsIn, /^batch 9 ms/); assert.deepEqual(s.states, ['verified']);
});
test('much slower, many more requests or no longer verified is a warning', () => {
  assert.deepEqual(slower(known, now({})), []);
  assert.match(slower(known, now({ ms: 900, frames: 28 }))[0].why, /900 ms in 28 frames, known: 100 ms in 3/);
  assert.match(slower(known, now({ requests: 9 }))[0].why, /9 requests/);
  assert.match(slower(known, now({ states: ['partial'] }))[0].why, /answers partial/);
});
test('long frames of a busy computer, or a call nobody knows, are no warning', () => {
  assert.deepEqual(slower(known, now({ ms: 900, frames: 4 })), []);
  assert.deepEqual(slower({}, now({ ms: 900, frames: 40 })), []);
  assert.deepEqual(slower(known, { a: { states: [], error: 'x' } }), []);
});
test('the known numbers are of calls that are still measured', () => {
  const names = new Set(CASES.map(c => c.call)), all = JSON.parse(fs.readFileSync(new URL('../data/call-times.json', import.meta.url), 'utf8'));
  for (const [where, calls] of Object.entries(all)) for (const k of Object.keys(calls)) assert.ok(names.has(k), `${where}: ${k}`);
  assert.equal(names.size, CASES.length);
  assert.deepEqual(Object.keys(kept({ x: { ms: 1, states: [] }, y: { states: [] } })), ['x']);
  assert.equal(compared({ calls: { x: { ms: 4, states: [] } } }, { calls: { x: { ms: 2, states: [] } } })[0].times, 2);
});
