// The simulator's map (tools/sim/truth/map.mjs) from a few made-up placements, and what a run says only the game can show.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mapFrom, squares } from '../sim/truth/map.mjs';
import { doubts, mark } from '../sim/truth/unmodelled.mjs';
import { SCRIPTS, isHeld } from '../sim/truth/scripts.mjs';

const root = path.join(import.meta.dirname, '..', '..');
const joaat = s => { let h = 0; for (const c of Buffer.from(s)) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
const BOXES = { zz_tower_01: [-20, -20, 0, 20, 20, 90], zz_yard_01: [-50, -50, 0, 50, 50, 9], zz_shop_01: [0, 0, 0, 20, 10, 5], prop_zz_gate_01: [0, -0.1, 0, 1, 0.1, 1.2], prop_zz_gate_01_post: [0, -0.1, 0, 1, 0.1, 1.2], prefab_am_reflector_red_01: [0, 0, 0, 0.1, 0.1, 0.1] };
const names = Object.keys(BOXES), OUTSIDE = 65535, put = (name, x, y) => [x, y, 0, names.indexOf(name), 0, 0, 0, OUTSIDE];
const made = list => mapFrom({ models: names.map(n => [n, 'object', BOXES[n][2], BOXES[n][5]]), archetypes: names.map(n => ['0x' + joaat(n).toString(16).toUpperCase().padStart(8, '0'), 0, 0, ...BOXES[n]]), instances: list, interiors: {}, placed: {}, venues: null });

test('a road through a yard shows that it is no house, a tower over a road stays one, and a gate is a door but its post is not', () => {
  const road = (x0, y) => Array.from({ length: 6 }, (_, i) => put('prefab_am_reflector_red_01', x0 + i * 6, y));
  const m = made([put('zz_tower_01', 0, 0), ...road(-15, 0), put('zz_yard_01', 500, 0), ...road(485, 0), put('zz_shop_01', 900, 0), put('prop_zz_gate_01', 910, 20), put('prop_zz_gate_01_post', 911, 20)]);
  const houses = m.solids.filter(o => !o.prop).map(o => o.name);
  assert.deepEqual(houses.sort(), ['zz_shop_01', 'zz_tower_01']);
  assert.deepEqual(m.doors.map(o => o.name), ['prop_zz_gate_01']);
  assert.equal(m.roads.length, 12);
  const shop = m.solids.find(o => o.name === 'zz_shop_01');
  assert.deepEqual([shop.x, shop.y, shop.lo[0], shop.hi[0]], [910, 5, -10, 10], 'a house is on file by where its middle is');
});

test('every row lies in the square of its place', () => {
  const rows = [{ x: 5, y: 5, v: 1 }, { x: 70, y: 5, v: 2 }, { x: 6, y: 90, v: 3 }, { x: 8, y: 9, v: 4 }], b = squares(rows, 4, (b, at, r) => b.writeInt32LE(r.v, at), 32);
  const cols = b.readInt32LE(12), high = b.readInt32LE(16), head = 28 + (cols * high + 1) * 4;
  assert.deepEqual([b.readFloatLE(0), cols, high, b.readInt32LE(20), b.readInt32LE(24)], [32, 3, 3, 4, 4]);
  const at = (c, r) => { const i = r * cols + c, l = []; for (let k = b.readUInt32LE(28 + i * 4); k < b.readUInt32LE(32 + i * 4); k++) l.push(b.readInt32LE(head + k * 4)); return l; };
  assert.deepEqual([at(0, 0), at(2, 0), at(0, 2), at(1, 1)], [[1, 4], [2], [3], []]);
});

test('what only the game can show is told for the script that touched it, not for the one before', { skip: !fs.existsSync(path.join(root, 'upstream', 'vicehook', 'data')) && 'no names of natives here' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-doubts-')), file = path.join(dir, 'doubts.txt');
  try {
    assert.deepEqual(doubts(root, dir), { natives: [], about: [] });
    fs.writeFileSync(file, 'looks\n'); const from = mark(dir); fs.appendFileSync(file, 'physics\nphysics\n');
    assert.deepEqual(doubts(root, dir, from).about.length, 1); assert.match(doubts(root, dir, from).about[0], /falls/); assert.equal(doubts(root, dir).about.length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the held-back scripts are there, and none of them is a check of the language', () => {
  const held = SCRIPTS.filter(isHeld);
  assert.ok(held.length >= 80 && held.length < SCRIPTS.length / 5, String(held.length)); assert.ok(held.every(s => !s.id.startsWith('check: ')));
});
