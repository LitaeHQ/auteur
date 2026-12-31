// Which way a thing faces: learned from rooms, judged for others, and used by the calls. Made-up models, no game and no local data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { judge, features, frontOfUses, familyOf, bareSides, useFronts, frontOf, turnOf, usesOf, CELLS } from '../../mcp/knowledge/fronts.mjs';
import { learn, limit } from '../../mcp/knowledge/fronts_learn.mjs';
import { sitTurn } from '../../mcp/lang/modules/handy.mjs';
import { fromFront } from '../../mcp/lang/judge/decide.mjs';
import { install } from '../../mcp/lang/modules/fronts.mjs';
import { install as placement } from '../../mcp/lang/modules/placement.mjs';

// A look: a box whose side `front` has a relief of its own (null: all sides alike).
function look(front, { bare = [] } = {}) {
  const depth = new Uint8Array(CELLS * 5), mat = new Uint8Array(CELLS * 5), place = new Float32Array(CELLS * 8);
  if (front !== null) for (let k = 0; k < CELLS; k++) { depth[front * CELLS + k] = k % 3 ? 40 : 0; mat[front * CELLS + k] = k % 5 ? 0 : 1; }
  for (const b of bare) mat.fill(130, b * CELLS, (b + 1) * CELLS);
  return { min: [-0.5, -0.5, 0], max: [0.5, 0.5, 1], depth, mat, place, bottom: 1, facing: Array(6).fill(1), count: [0, 1, 2, 3, 4, 5].map(i => (i === front ? 60 : 2)), triangles: 70 };
}
const row = (name, front, walls = null) => ({ name, kind: 'k', ...features(look(front)), walls });
const letters = i => String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + Math.floor(i / 26));
const rooms = () => Array.from({ length: 60 }, (_, i) => { const f = i % 2 ? [2, 2, 2, 0, 1, 3][i % 6] : null, w = [0, 0, 0, 0, 0]; if (f === null) w.fill(3, 0, 4); else w[(f + 2) % 4] = 9; return row(`thing_${letters(i)}`, f, w); });

test('from the rooms alone it learns what a front looks like, whichever side it is', () => {
  const { learned, families, means } = learn(rooms()), says = r => judge(r, learned, families, null, means);
  for (const f of [0, 1, 2, 3]) assert.equal(says(row('new_one', f)).front, f * 90, `front on side ${f}`);
  assert.equal(says(row('new_box', null)).front, null);
  assert.equal(learn(rooms().slice(0, 5)), null, 'too little to learn from');
});

test('use goes before shape: who sits looks out of the front, who stands there looks at it', () => {
  assert.equal(frontOfUses([{ what: 'DPS_sit_chair', deg: 180 }]), 2);
  assert.equal(frontOfUses([{ what: 'prop_cashdrawer_teller', deg: 0 }]), 2);
  assert.equal(frontOfUses([{ what: 'DPS_sit_chair', deg: 0 }, { what: 'DPS_sit_chair', deg: 90 }]), null);
  assert.equal(frontOfUses([{ what: 'Animal_crow_perched', deg: 90 }]), null);
  assert.deepEqual(judge(row('seat', 1), null, new Map(), [{ what: 'DPS_sit_sofa_middle', deg: 180 }]), { front: 180, sure: 0.97, from: 'use', best: 180 });
});

test('a side seen only from behind has no surface; variants are one family', () => {
  assert.deepEqual(bareSides(look(2, { bare: [0] })), [0]);
  assert.equal(familyOf('prop_x_chair_04a'), familyOf('prop_x_chair_12b'));
});

class Entity { constructor(name, heading = 0) { this.name_ = name; this.h = heading; this.handle = name; } async model() { return this.name_; } async heading() { return this.h; } }
class Ped extends Entity {} class Vehicle extends Entity {}
const { into } = install({ Ped, Vehicle, files: { modelName: k => k } });
Object.assign(Entity.prototype, into.Entity);
const data = { learned: null, models: { screen: [2, 95, 1, [0]], crate: [-4, 93, 1], sideways: [1, 70, 2] } };

test('entity.front gives the way in the world, says "no front", and says when nothing is known', async () => {
  useFronts(data);
  const f = await new Entity('screen', 30).front({ look: false });
  assert.deepEqual([f.front, f.headingDeg, f.turnDeg, f.bareDeg], ['known', 210, 180, [30]]);
  assert.match(f.says, /210°/);
  assert.equal((await new Entity('crate').front({ look: false })).front, 'none');
  assert.match((await new Entity('crate').front({ look: false })).says, /no front/);
  assert.equal((await new Entity('other').front({ look: false })).front, 'unknown');
  assert.equal((await new Ped('screen', 40).front()).headingDeg, 40);
  assert.equal(frontOf('SCREEN').front, 180); assert.equal(turnOf('other'), 0);
  useFronts({ ...data, uses: { screen: [{ what: 'DPS_sit_chair', at: [0, 0, 0.5], deg: 180 }] } });
  assert.equal(usesOf('Screen')[0].at[2], 0.5); assert.equal(usesOf('crate'), null);
});

test('below the certainty at which it is reliable it says it is not sure, for a side and for "none"', async () => {
  useFronts({ ...data, least: 0.94 });
  const e = new Entity('sideways', 10), f = await e.front({ look: false });
  assert.deepEqual([f.front, f.headingDeg, f.turnDeg, f.sure], ['unsure', null, 90, 0.7]); assert.match(f.says, /^Not sure .* 100°/);
  assert.equal((await new Entity('screen').front({ look: false })).front, 'known');
  const none = await new Entity('crate').front({ look: false }); assert.equal(none.front, 'unsure'); assert.match(none.says, /it has none/);
  assert.deepEqual([frontOf('sideways').front, frontOf('sideways').likely, turnOf('sideways')], [undefined, 90, 90], 'the calls still turn it by the likeliest side');
  // As right as it is sure: 0.95 on the mean lies near 0.9. Never wrong: no limit is needed. Always half wrong: nothing is sure enough.
  const tried = ok => Array.from({ length: 1000 }, (_, i) => { const sure = 0.5 + i / 2000; return { sure, ok: ok(sure, i) }; });
  const l = limit(tried((sure, i) => (i * 0.618034) % 1 < sure)); assert.ok(l > 0.86 && l < 0.94, String(l));
  assert.ok(limit(tried(() => true)) < 0.55); assert.equal(limit(tried((_, i) => i % 2 === 0)), 1);
});

test('who sits down looks as the game marks it, else away from the back, else out of the front', () => {
  assert.equal(sitTurn({ front: 'known', turnDeg: 180, from: 'use' }, 0), 180);
  assert.equal(sitTurn({ front: 'known', turnDeg: 90, from: 'shape' }, 0), 0);
  assert.equal(sitTurn({ front: 'known', turnDeg: 90, from: 'shape' }, null), 90);
  for (const f of [{ front: 'unsure', turnDeg: 90, from: 'shape' }, { front: 'none', turnDeg: 180, from: 'rooms' }, null]) assert.equal(sitTurn(f, null), null);
});

test('"in front of" a prop is before its front, however its model is laid', () => {
  const box = { min: [-1, -0.2, 0], max: [1, 0.2, 1] }, near = (a, b) => a.flat().forEach((v, i) => assert.ok(Math.abs(v - b.flat()[i]) < 1e-9, `${a} is not ${b}`));
  near(fromFront({ ...box }, [0.5, 2, 0]), [[0.5, 2, 0], 1, 0.2]);
  near(fromFront({ ...box, faces: 180 }, [0.5, 2, 0]), [[-0.5, -2, 0], 1, 0.2]);
  near(fromFront({ ...box, faces: 90 }, [-3, 0, 0]), [[0, 3, 0], 0.2, 1]);
});

test('place.fit turns the front out of the face, and "front" is the parent\'s own', async () => {
  useFronts(data);
  const put = [];
  const thing = (name, box) => Object.assign(new Entity(name), { box, at: [0, 0, 0], rot: [0, 0, 0], parent: null, async exists() { return true; }, async pos() { return this.at; }, async attachments() { return { value: { attached: !!this.parent, parent: this.parent?.handle ?? '' } }; }, async detach() {}, async scale(n) { return { settings: { scale: { read: n, confirmed: true } } }; }, async attachTo(p, o) { this.parent = p; this.at = o.offset; this.rot = o.rot; put.push(o); return { attached: true, toParent: true, parent: p.handle }; } });
  const read = ({ name, args: [e] }) => ({ DOES_ENTITY_EXIST: true, GET_ENTITY_COORDS: e.at, GET_ENTITY_ROTATION: e.rot.map(v => v * Math.PI / 180), IS_ENTITY_ATTACHED: !!e.parent, GET_ENTITY_ATTACHED_TO: e.parent && { handle: e.parent.handle } })[name];
  const { globals: { place } } = placement({ GtaError: Error, handleOf: async e => e.handle, sleep: async () => {}, calls: async l => l.map(read), call1: async (name, e) => read({ name, args: [e] }), round: (x, n) => Number(x.toFixed(n)), vec: v => v, globals: { spatial: { modelBox: async e => e.box } } });
  const flat = { min: [-1, -0.1, -0.5], max: [1, 0.1, 0.5] }, big = { min: [-2, -3, -1], max: [2, 3, 1] };
  const turned = r => ((Math.round(r.rot[2]) % 360) + 360) % 360;
  await place.align(thing('screen', flat), thing('car', big), { face: 'front' });
  assert.equal(turned(put.at(-1)), 180); assert.ok(put.at(-1).offset[1] > 3);
  await place.align(thing('crate', flat), thing('screen2', big), { face: 'front' });
  assert.equal(turned(put.at(-1)), 0);
  data.models.wall = [2, 90, 2];
  await place.align(thing('crate', flat), thing('wall', big), { face: 'front' });
  assert.ok(put.at(-1).offset[1] < -3, 'the front of a parent that looks back is its -Y side');
  await place.align(thing('screen', flat), thing('car', big), { face: 'front', rot: [0, 0, 0] });
  assert.equal(turned(put.at(-1)), 0, 'a rot that is given is used as it is');
});
