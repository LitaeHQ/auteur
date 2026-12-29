// "The nearest gun shop" finds gun shops: a kind of place is no name.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { placeKind } from '../../mcp/knowledge/place_words.mjs';

test('a phrase is a kind of place only as a whole', () => {
  for (const s of ['gun shop', 'the nearest gun shop', 'gas stations', 'a pharmacy', 'police station near me', 'Weapon Store']) assert.ok(placeKind(s), s);
  for (const s of ['Lombank', 'Vice City Hospital', 'gun', '', 'hotel california']) assert.equal(placeKind(s), null, s);
});
test('facts.query("place") gives every place of a kind, nearest first, and a name still its own place', async t => {
  await K.ready(); if (!K.all('place').length) return t.skip('no places on this machine');
  for (const q of ['gun shop', 'gas station', 'clothes shop', 'police station', 'barber', 'hotel']) {
    const rows = K.all('place', { query: q, near: [-2548, -3213, 6], limit: 5 });
    assert.ok(rows.length >= 2, q); assert.ok(rows.every((r, i) => Array.isArray(r.pos) && (!i || r.distanceM >= rows[i - 1].distanceM)), q);
  }
  assert.equal(K.all('place', { query: 'Vice City Hospital', limit: 1 })[0].name, 'Vice City Hospital');
});
