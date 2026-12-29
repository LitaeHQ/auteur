import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, classNamed, classesOf } from '../../mcp/knowledge/clothing_classes.mjs';
import { install } from '../../mcp/lang/modules/wardrobe.mjs';

// Two pieces of every class, and somebody who wears the first of each. No game and no built facts are needed.
const records = Object.keys(CLASSES).flatMap((cls, i) => [0, 1].map(n => ({ kind: 'clothing', id: '0x' + (0xA0000000 + i * 16 + n).toString(16).toUpperCase(), name: `Plain Piece ${i}-${n}`, class: cls, type: cls, tags: [cls, CLASSES[cls].group] })));
const setup = () => {
  const on = new Map(records.filter((_, i) => i % 2 === 0).map(r => [r.id, r]));
  const req = async (op, { item } = {}) => {
    if (op === 'metaped.remove') on.delete(item);
    return { ok: true, value: { components: [...on.keys()].map(id => ({ item: id, category: 'unknown' })) } };
  };
  const K = { all: () => records, get: (_, id) => records.find(r => r.id === id) ?? null };
  class Entity {} class GtaError extends Error {}
  const { wardrobe } = install({ req, GtaError, Entity, me: new Entity(), handleOf: async () => 'ped', sleep: async () => {}, know: async () => K, E: {}, call1: async () => true }).into;
  return { wardrobe, on };
};
const classes = list => [...new Set(list.map(r => r.class))].sort();
const GROUPS = [...new Set(Object.values(CLASSES).map(c => c.group))];

test('"bottoms" is trousers, shorts and skirts, and trousers alone stay trousers', async () => {
  const { wardrobe } = setup();
  assert.deepEqual(classes(await wardrobe.find({ category: 'bottoms' }, { limit: 99 })), ['shorts', 'skirt', 'trousers']);
  assert.deepEqual(classes(await wardrobe.find('bottoms', { limit: 99 })), ['shorts', 'skirt', 'trousers']);
  assert.deepEqual(classes(await wardrobe.find('trousers', { limit: 99 })), ['trousers']);
  assert.deepEqual(classes(await wardrobe.find('pants', { limit: 99 })), ['trousers']);
});

test('every group word finds all classes of its group and no other', async () => {
  const { wardrobe } = setup();
  for (const g of GROUPS) {
    if (g in CLASSES && classesOf(g).length > 1) continue;  // "hair" is also a class of its own: see below
    assert.deepEqual(classes(await wardrobe.find({ category: g }, { limit: 99 })), classesOf(g).sort(), g);
  }
  assert.deepEqual(GROUPS.filter(g => g in CLASSES && classesOf(g).length > 1), ['hair']);
  assert.deepEqual(classNamed('hair'), { class: 'hair' });  // a haircut, not a beard
});

test('a class keeps its own name, the plural of "top" is the group, other spellings work', () => {
  for (const k of Object.keys(CLASSES)) assert.deepEqual(classNamed(k), { class: k });
  assert.deepEqual(classNamed('tops'), { group: 'tops' });
  assert.deepEqual(classNamed('Jewelry'), { group: 'jewellery' });
  assert.deepEqual(classNamed('body armor'), { class: 'armour' });
  assert.deepEqual(classNamed('bikini bottoms'), { type: 'bikini bottoms' });
  assert.equal(classNamed('spaceship'), null);
});

test('no everyday word means two classes, or a class and a group', () => {
  const seen = new Map();
  for (const [k, v] of Object.entries(CLASSES)) for (const w of v.words) {
    assert.ok(!seen.has(w), `"${w}" is said of ${seen.get(w)} and ${k}`);
    assert.ok(!GROUPS.includes(w), `"${w}" is also a group`);
    seen.set(w, k);
  }
});

test('footwear offers shoes before socks; wearing and takeOff work on the whole group', async () => {
  const { wardrobe, on } = setup();
  assert.equal((await wardrobe.find('footwear'))[0].class, 'shoes');
  assert.deepEqual(classes(await wardrobe.wearing(undefined, { category: 'footwear' })), ['shoes', 'socks']);
  const before = on.size, left = await wardrobe.takeOff('footwear');
  assert.equal(left.length, before - 2);
  assert.ok(!left.some(x => x.class === 'shoes' || x.class === 'socks'));
});

test('a tie is not swapped for the nearest piece by wear', async () => {
  const { wardrobe } = setup();
  const r = await wardrobe.wear('red tie');
  assert.deepEqual(r.on, []); assert.match(r.notListed[0].why, /wardrobe\.find/);
});
