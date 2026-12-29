// Where a colour goes in a shader (colourPlan) and what must never be written for one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { colourPlan, COLOUR_SLOTS } from '../../mcp/lang/modules/materials.mjs';

const tex = (...hashes) => hashes.map(paramHash => ({ paramHash, bound: true }));

test('a plain material takes the colour in its texture, dirt included, and its tint palette is a slot of its own kind', () => {
  const p = colourPlan({ name: 'standard_dirt', textures: tex('0xC8E8C282', '0x2C8D7182', '0x0DF47048'), params: [] });
  assert.deepEqual(p, { via: 'texture', base: ['0xC8E8C282'], overlay: ['0x0DF47048'], factor: ['0x2C8D7182'] });
  // Measured in the game: the palette is one-dimensional, and a flat picture in it turns the prop black.
  assert.ok(!('0x2C8D7182' in COLOUR_SLOTS.base) && !('0x2C8D7182' in COLOUR_SLOTS.overlay));
});

test('every layer of a layered material gets the colour', () => {
  const p = colourPlan({ name: 'standard_4lyr', textures: tex('0x346394EA', '0x4D56D7FE', '0x7D4F12E2', '0x1BFEA9D3', '0x694D88E2', '0x7485DAFB'), params: [] });
  assert.deepEqual(p.base, ['0x346394EA', '0x7D4F12E2', '0x1BFEA9D3', '0x694D88E2']);
  assert.deepEqual(p.overlay, ['0x7485DAFB']);
});

test('an unbound slot is not a way in', () => {
  assert.equal(colourPlan({ name: 'standard', textures: [{ paramHash: '0xC8E8C282', bound: false }], params: [] }).via, null);
});

test('a light takes the colour in its own value, with white in the pictures that would multiply it', () => {
  // Measured in the game: a green sign stayed green under pink until its pictures were white, a yellow tube turned red until its
  // palette was. White in EmissiveTex (0x8E0D63EE) burnt a sign out: it stays, but for this kind, whose own is blue.
  const p = colourPlan({ name: 'standard_emissive_animated_3lyr', textures: tex('0xC8E8C282', '0x0149D3C3', '0x2C8D7182', '0xE5B043D3', '0x5737DCCA', '0x8E0D63EE'), params: [{ hash: '0x7AB0FD74' }] });
  assert.deepEqual(p, { via: 'glow', base: ['0xC8E8C282', '0xE5B043D3', '0x5737DCCA'], overlay: [], factor: ['0x2C8D7182'], grey: '0x8E0D63EE' });
});

test('a part of a car that is a prop is told to use its textures, a real car is left to vehicle.paint', () => {
  const s = { name: 'standard_vehicle_2lyr_prop', textures: tex('0x346394EA', '0x7D4F12E2', '0x7485DAFB', '0xFA0446C7', '0x3C4AF3D4', '0x2BB2EDE8', '0x2C8D7182'), params: [{ hash: '0x5F88DAE9' }] };
  // Measured in the game: at 0 the colour is not seen at all, and 0x2BB2EDE8 is a mask: red in it made the paint black.
  assert.deepEqual(colourPlan(s), { via: 'texture', base: ['0x346394EA', '0x7D4F12E2'], overlay: ['0x7485DAFB'], factor: ['0x2C8D7182'], set: ['0x5F88DAE9'] });
  assert.equal(colourPlan({ name: 'standard_vehicle_glass', textures: tex('0xC8E8C282'), params: [] }).set, undefined);
  const car = colourPlan({ ...s, of: 'vehicle' }); assert.equal(car.via, null); assert.match(car.why, /vehicle\.paint/);
});

test('what holds no colour gets a plain material in its place, on a prop and not on a person', () => {
  for (const name of ['prop_batch_slod', 'prop_batch_slod_regiontint_cpv', 'standard_uber_4lyr_pxm_hbb', 'ped_standard_muv', 'ped_standard_muv_anisotropy_sheen_secmo', 'ped_standard_lod_muv'])
    assert.deepEqual(colourPlan({ name, textures: tex('0x0149D3C3'), params: [] }), { via: 'replace', base: ['0xC8E8C282'], overlay: [], factor: [] }, name);
  // Seen in the game: a shirt loses its shape under a plain material.
  const shirt = colourPlan({ name: 'ped_standard_muv_secmo', textures: tex('0x0149D3C3'), params: [] }, true, 'ped'); assert.equal(shirt.via, null); assert.match(shirt.why, /woven cloth/);
});

test('letters take the colour in their palette, a liquid in what it scatters', () => {
  assert.deepEqual(colourPlan({ name: 'distance_map', textures: tex('0x0DBC5A4E', '0x2C8D7182'), params: [] }), { via: 'palette', base: [], overlay: [], factor: ['0x2C8D7182'] });
  assert.equal(colourPlan({ name: 'water_bucket', textures: [], params: [{ hash: '0x2C64469D' }, { hash: '0x701C8911' }] }).via, 'liquid');
});

test('what cannot take a colour says why', () => {
  for (const [name, why] of [['signs', /ink stored in the points/], ['signs_emissive', /ink stored in the points/], ['signs_emissive_inst', /ink stored in the points/], ['radar', /icon of the map/], ['water_bucket', /water/], ['distance_map', /without a palette/]]) {
    const p = colourPlan({ name, textures: tex('0x0149D3C3'), params: [] });
    assert.equal(p.via, null); assert.match(p.why, why);
  }
});

test('a material without a name is refused, and the step that gives names is named and exists', () => {
  const s = { hash: '0x476AC73A', name: null, textures: tex('0x346394EA', '0x7D4F12E2'), params: [] };
  const p = colourPlan(s, false);
  assert.equal(p.via, null); assert.match(p.why, /node tools\/data\/extract-material-names\.mjs/);
  assert.ok(existsSync(new URL('../data/extract-material-names.mjs', import.meta.url)));
  assert.match(readFileSync(new URL('../../docs/install.md', import.meta.url), 'utf8'), /node tools\\data\\extract-material-names\.mjs/);
  // With the list in place such a one is a material nobody knows: refused too, without a step that would not help.
  assert.equal(colourPlan(s, true).via, null); assert.doesNotMatch(colourPlan(s, true).why, /extract/);
  // Control: the few names the addon itself knows are enough.
  assert.equal(colourPlan({ name: 'standard_glass_breakable', textures: tex('0xC8E8C282'), params: [] }, false).via, 'texture');
});
