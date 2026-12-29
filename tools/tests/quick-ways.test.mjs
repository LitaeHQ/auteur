// What was made faster still gives what the plain way gives: masks of pixels, records by a value, the table of natives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { insidePolygon, polygonMask, widen } from '../../mcp/lang/judge/pixels.mjs';
import * as K from '../../mcp/knowledge/index.mjs';
import { sameData } from '../lib/same-data.mjs';
import { Natives } from '../../mcp/natives.mjs';

let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const maskOf = (w, h, is) => Uint8Array.from({ length: w * h }, (_, k) => +is(k % w, Math.floor(k / w)));

test('a polygon as a mask holds the pixels whose middle is inside it', () => {
  for (let i = 0; i < 40; i++) {
    // Also ones that cross themselves, that stand partly outside the picture, and with corners on the middle of a pixel.
    const w = 20 + i, h = 50 - i, poly = Array.from({ length: 3 + i % 7 }, () => [random() * 1.6 - 0.3, random() * 1.6 - 0.3].map((v, k) => (i % 4 ? v : (Math.round(v * [w, h][k]) + 0.5) / [w, h][k])));
    const pts = poly.map(([x, y]) => [x * w, y * h]);
    sameData(polygonMask(poly, w, h), maskOf(w, h, (x, y) => insidePolygon(pts, x + 0.5, y + 0.5)), `polygon ${i}`);
  }
});

test('a mask widened by a radius holds what is at most that far across and down', () => {
  for (let i = 0; i < 24; i++) {
    const w = 18 + i, h = 40 - i, r = i % 6, mask = maskOf(w, h, () => random() < [0, 0.002, 0.02, 0.3][i % 4]), on = [];
    mask.forEach((v, k) => { if (v) on.push([k % w, Math.floor(k / w)]); });
    sameData(widen(mask, w, h, r), maskOf(w, h, (x, y) => on.some(([a, b]) => Math.abs(a - x) <= r && Math.abs(b - y) <= r)), `mask ${i}`);
  }
});

test('records asked for by a value are those that a look at every record finds', async t => {
  await K.ready();
  if (!K.status().built) return t.skip('the knowledge base is not built');
  let found = 0;
  for (const kind of ['vehicle', 'ped', 'weapon', 'place', 'interior', 'clothing', 'object']) {
    const every = K.select(kind, {}).rows, fields = new Set(every.slice(0, 40).flatMap(r => Object.keys(r).filter(f => typeof r[f] === 'string' || Array.isArray(r[f]) && typeof r[f][0] === 'string')));
    assert.ok(every.length > 20, kind);
    for (const f of [...fields, 'tag']) {
      const have = every.map(r => (f === 'tag' ? r.tags : r[f])).flat().filter(v => typeof v === 'string' && v);
      for (const v of [have[0], have.at(-1), have[have.length >> 1]?.toUpperCase(), '', 'nothing of the kind'].filter(v => v !== undefined)) {
        const where = { [f]: v }, rows = K.select(kind, { where }).rows;
        sameData(rows, every.filter(r => K.holds(r, where)), `${kind} ${f} "${v}"`);
        found += rows.length;
      }
    }
  }
  assert.ok(found > 1000, String(found));
});

test('a second table of natives is the first one again, and its own', t => {
  const [a, b] = [new Natives(), new Natives()]; if (!a.load()) return t.skip('no table of natives here');
  const names = n => [...n.byName].map(([k, x]) => `${k} ${x?.id}`), count = a.list.length, was = names(a);
  b.load();
  assert.equal(b.list.length, count); sameData(names(b), was, 'the second'); assert.equal(b.build, a.build); assert.equal(b.dbBuild, a.dbBuild);
  b.byName.clear(); b.list.length = 0;
  const c = new Natives(); c.load(); assert.equal(c.list.length, count); sameData(names(c), was, 'the third');
});
