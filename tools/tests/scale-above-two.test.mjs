// A prop at three times its size through every planner that used to stop below 2: the size has to arrive in what each hands
// on, up to the input of prefab.build, and what lies outside 0.01 to 20 has to be refused still.
import assert from 'node:assert/strict';
import test from 'node:test';
import { install as backdropInstall } from '../../mcp/lang/modules/backdrop.mjs';
import { install as dressInstall } from '../../mcp/lang/modules/set_dress.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';
import { boxSubject } from '../../mcp/lang/modules/spatial.mjs';

const { setLayout } = layoutInstall({ GtaError: Error }).globals;
const { backdrop } = backdropInstall({ GtaError: Error, globals: { setLayout } }).globals;
const { setDress } = dressInstall({ GtaError: Error }).globals;
const near = (a, b) => assert.ok(a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < 1e-6), `${a} != ${b}`);

test('a layout keeps a prop at 3 and hands it to prefab.build', () => {
  const spec = scale => ({ anchors: { floor: { pos: [10, 20, 1] } }, assets: { crate: { model: 'crate', source: 'model', box: { min: [-.5, -.5, 0], max: [.5, .5, 1] } } },
    props: { big: { asset: 'crate', anchor: 'floor', offset: [0, 0, 0], scale }, top: { asset: 'crate', anchor: 'floor', offset: [0, 0, 0], on: 'big' } } });
  const plan = setLayout.plan(spec(3)); assert.equal(plan.state, 'planned'); assert.equal(plan.marks.big.scale, 3);
  near(plan.marks.top.pos, [10, 20, 4]);  // it stands on the grown crate, 3 m up
  const { spec: out } = setLayout.export(spec(3), { anchor: 'floor' }); assert.equal(out.parts.find(p => p.name === 'big').scale, 3);
  for (const bad of [0, 20.1]) assert.throws(() => setLayout.plan(spec(bad)));
});

test('a backdrop that only covers its subject at 3 is planned at 3', () => {
  const spec = scales => ({ panel: { model: 'panel', source: 'model', box: { min: [-.7, -.03, -.7], max: [.7, .03, .7] } }, planes: [{ id: 'rear', pos: [0, 3, 1], envelope: [-5, -4, 5, 4] }], scales,
    shots: [{ id: 'wide', view: { pos: [0, -5, 1], target: [0, 0, 1], fov: 48 }, subjects: { subject: { min: [-.4, -.2, 0], max: [.4, .2, 2], frame: { pos: [0, 0, 0], rot: [0, 0, 0] } } } }] });
  assert.equal(backdrop.plan(spec([1, 1.99])).state, 'blocked');
  const plan = backdrop.plan(spec([1, 1.99, 3])); assert.equal(plan.state, 'planned'); assert.equal(plan.panel.scale, 3); assert.equal(plan.spec.props.backdrop.scale, 3);
  assert.equal(setLayout.export(plan.spec, { anchor: 'backdropPlane' }).spec.parts[0].scale, 3);
  assert.throws(() => backdrop.plan(spec([20.1])), /0\.01 to 20/);
});

test('set dressing places a stock at 3 with room for its grown box', () => {
  const layout = { anchors: { deck: { pos: [0, 0, 0] } }, assets: { stock: { model: 'crate', source: 'model', box: { min: [-.1, -.1, 0], max: [.1, .1, .2] } } }, props: { control: { asset: 'stock', anchor: 'deck', offset: [-4, 0, 0] } } };
  const brief = (scale, half) => ({ anchor: 'deck', seed: 'three', grid: { stepM: .4, jitter: 0 }, zones: { bay: { polygon: [[-half, -half], [half, -half], [half, half], [-half, half]], z: 0, count: 1, uses: ['crate'] } }, stocks: { crate: { asset: 'stock', scale, headings: [0], maxCount: 1 } } });
  const plan = setDress.plan(layout, brief(3, 1)); assert.equal(plan.state, 'planned', plan.reason);
  const placed = Object.entries(setDress.handoff(plan).layout?.props ?? {}).filter(([k]) => k !== 'control'); assert.deepEqual(placed.map(([, p]) => p.scale), [3]);
  assert.equal(setDress.plan(layout, brief(1, .5)).state, 'planned'); assert.equal(setDress.plan(layout, brief(3, .5)).state, 'blocked');  // off the middle, 20 cm fit where 60 do not
  assert.throws(() => setDress.plan(layout, brief(20.1, 1)));
});

test('a scaled subject is taken up to 20', () => {
  const entity = { handle: 'x' };
  for (const scale of [.5, 3, 20]) assert.deepEqual(boxSubject({ entity, scale }), { entity, scale });
  for (const scale of [0, -1, 20.1, NaN, '3']) assert.throws(() => boxSubject({ entity, scale }), /at most 20/);
});
