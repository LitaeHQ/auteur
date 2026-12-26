// The table of all kinds of material: the counts, the rule it takes from setMaterial, and what counts as seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { families, table } from '../data/material-families.mjs';

const props = { 'a/crate.zdr': ['standard', 'signs'], 'a/crate_hi.zdr': ['standard', 'signs'], 'a/box.zdr': ['standard'], 'b/map_arrow.zdr': ['radar'], 'b/van_batchlod.zdr': ['prop_batch_slod'] };
const slots = { standard: { textures: ['DiffuseTex'], values: [] }, signs: { textures: ['0x0149D3C3'], values: ['0xB3A79C9A'] }, radar: { textures: [], values: [] }, prop_batch_slod: { textures: ['TintPaletteTex'], values: [] } };
const run = seen => families({ props, slots, seen, hashOf: { DiffuseTex: '0xC8E8C282' } });

test('each prop counts once, whatever versions of it lie in the files', () => {
  const r = run([]); assert.deepEqual(r.share.all, { props: 4, every: 2, some: 1, none: 1 }); assert.deepEqual(r.share.withoutStandIns, { props: 3, every: 1, some: 1, none: 1 });
  assert.equal(r.list.find(x => x.type === 'signs').props, 1); assert.equal(r.settable, 2);
});
test('a refusal carries its reason, a way its name', () => {
  const r = run([]), of = t => r.list.find(x => x.type === t);
  assert.match(of('signs').why, /ink/); assert.match(of('radar').why, /icon of the map/); assert.match(of('prop_batch_slod').way, /plain material/);
});
test('seen means the colour came and went again: neither a colour that was there before nor one that stayed counts', () => {
  const one = s => run([{ type: 'standard', model: 'box', ...s }]).list.find(x => x.type === 'standard').seen;
  assert.equal(one({ before: 0, colour: 0.3, back: 0 }), 'yes'); assert.equal(one({ before: 0.3, colour: 0.3, back: 0.3 }), 'no');
  assert.equal(one({ before: 0, colour: 0.3, back: 0.3 }), 'colour yes, not measured back'); assert.equal(one({ note: 'failed' }), 'no');
  assert.match(table(run([])), /\| signs \| 1 \| no \|/);
});
