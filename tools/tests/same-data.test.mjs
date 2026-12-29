// tools/lib/same-data.mjs tells apart what assert.deepEqual tells apart, and stays small when a great deal differs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from '../lib/same-data.mjs';

const fails = f => { try { f(); return null; } catch (e) { assert.equal(e.code, 'ERR_ASSERTION'); return e.message; } };
test('it passes and fails as deepEqual does', () => {
  const pairs = [[[1, 2], [1, 2]], [[1, 2], [1, 3]], [[1], [1, 2]], [[1, 2], [2, 1]], [Buffer.from('ab'), Buffer.from('ab')], [Buffer.from('ab'), Buffer.from('ac')], [Buffer.from('a'), new Uint8Array([97])],
    [{ a: 1 }, { a: 1, b: undefined }], [{ a: [{ b: 1 }] }, { a: [{ b: 2 }] }], [[NaN], [NaN]], [[0], [-0]], ['1', 1], [null, undefined], [[], {}], [new Map([[1, 2]]), new Map([[1, 3]])], [[, 1], [undefined, 1]]];
  for (const [a, b] of pairs) for (const [x, y] of [[a, b], [b, a]]) assert.equal(fails(() => sameData(x, y)) === null, fails(() => assert.deepEqual(x, y)) === null);
});
test('the first difference is named, also when all of a large list differs', () => {
  assert.equal(fails(() => sameData({ a: [{ b: 1 }, { b: 2 }] }, { a: [{ b: 1 }, { b: 3 }] }, 'the plan')), 'the plan: the first difference: .a[1].b is 2 instead of 3');
  const big = v => Array.from({ length: 30000 }, (_, i) => ({ id: v + i, text: 'some words ' + i })), before = process.memoryUsage().rss;
  assert.match(fails(() => sameData(big('a'), big('b'))), /^the first difference: \[0\]\.id is 'a0' instead of 'b0'$/);
  assert.match(fails(() => sameData([], big('b'))), /it has 0 elements instead of 30000/);
  assert.match(fails(() => sameData(Buffer.alloc(3e6), Buffer.alloc(3e6, 1))), /^the first difference: \[0\] is 0 instead of 1$/);
  assert.ok(process.memoryUsage().rss - before < 500 * 2 ** 20);
});
