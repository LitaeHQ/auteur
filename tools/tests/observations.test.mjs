import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/observations.mjs';
import { ser } from '../../mcp/lang/engine.mjs';
import { sameData } from '../lib/same-data.mjs';

const fresh = () => install({ GtaError: Error }).globals.observations;

// Rebuild using only the on-wire fields. Preserve even unusual keys as data.
function recover(pages) {
  const box = {};
  const root = 'input';
  for (const [i, p] of pages.entries()) {
    assert.equal(p.snapshot, pages[0].snapshot);
    assert.equal(p.page, i + 1);
    assert.equal(p.pages, pages.length);
    assert.equal(p.worldComplete, null);
    assert.equal(p.next === null, i === pages.length - 1);
    for (const row of p.records) {
      let parent = box, key = root;
      for (const step of row.path) {
        if (!Object.hasOwn(parent, key)) Object.defineProperty(parent, key,
          { value: typeof step === 'number' ? [] : {}, enumerable: true });
        parent = parent[key];
        key = step;
      }
      if ('text' in row) {
        if (!Object.hasOwn(parent, key)) Object.defineProperty(parent, key, { value: '', writable: true, enumerable: true });
        assert.equal(parent[key].length, row.offset);
        parent[key] += row.text;
        assert.ok(parent[key].length <= row.length);
      } else {
        assert.ok(!Object.hasOwn(parent, key));
        Object.defineProperty(parent, key, { value: 'json' in row ? JSON.parse(row.json) : row.value, enumerable: true });
      }
    }
  }
  const input = JSON.stringify(box.input);
  assert.equal(Buffer.byteLength(input), pages[0].inputBytes);
  assert.equal(createHash('sha256').update(input).digest('hex'), pages[0].sha256);
  return box.input;
}

test('payload survives engine limits, escaping, deep values, precision and UTF-16 boundaries', async () => {
  const obs = fresh();
  const data = {
    vector: [0.0000413, 184.777771], samples: Array(301).fill(0),
    nested: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } },
    notes: 'x'.repeat(1499) + '🎬'.repeat(3000) + '\n\t\u0000"\\'.repeat(1400),
    tricky: JSON.parse('{"__proto__":{"bad":true},"0":"zero","message":"hi","stack":"not an error"}'),
    ok: false, value: null, empty: [[], {}],
  };
  const expected = structuredClone(data);
  const pending = obs.open(data);
  data.vector[0] = 9;
  const pages = [];
  for (let p = await pending; p; p = p.next ? obs.page(p.next) : null) {
    const wire = JSON.stringify(ser(p), null, 1);
    assert.ok(wire.length < 14000);
    pages.push(JSON.parse(wire));
  }
  assert.ok(pages.length > 1);
  sameData(recover(pages), expected);
  const first = pages[0];
  obs.read(first.snapshot).vector[0] = 20;
  obs.page(first.snapshot).records.splice(0);
  sameData(obs.read(first.snapshot), expected);
  assert.deepEqual(obs.page(first.snapshot), first);
});

test('rejects lossy input before display, without calling code or evicting valid pages', async () => {
  const obs = fresh();
  const good = await obs.open([]);
  let invoked = false;
  const cyclic = {}; cyclic.self = cyclic;
  const tooBig = { note: 'x'.repeat(1024 * 1024) };
  for (const value of [
    cyclic, new Date(), new Map(), new Array(4), Object.assign([1], { truncated: true }),
    { a: undefined }, { a: 10n }, NaN, Infinity, Symbol('x'), () => {}, Promise.resolve(1),
    { get current() { invoked = true; } }, { toJSON() { invoked = true; } },
    new Proxy({}, { ownKeys() { invoked = true; return []; } }),
    [tooBig, tooBig], Array(34).fill(0).reduce(v => [v], true), Array(100001).fill(1),
  ]) await assert.rejects(() => obs.open(value), /observations:/);
  assert.equal(invoked, false);
  assert.deepEqual(obs.page(good.snapshot), good);
});

test('cursors are worker-local, bounded, expiring, and fail closed', async t => {
  const obs = fresh();
  const saved = await obs.open('test');
  assert.throws(() => fresh().page(saved.snapshot), /unknown or expired/);
  assert.throws(() => obs.page(saved.snapshot + ':2'), /no such page/);
  for (const cursor of [null, {}, 1, saved.snapshot + ':0', 'x']) assert.throws(() => obs.page(cursor), /pass next/);
  for (let i = 0; i < 3; i++) await obs.open(i);
  assert.equal(obs.read(saved.snapshot), 'test');
  const latest = await obs.open('test');
  assert.notEqual(latest.snapshot, saved.snapshot);
  assert.equal(latest.sha256, saved.sha256);
  assert.throws(() => obs.read(saved.snapshot), /unknown or expired/);
  t.mock.method(Date, 'now', () => latest.openedAt + 600000);
  assert.throws(() => obs.page(latest.snapshot), /expired/);
});
