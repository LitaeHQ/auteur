// The car made of buildings: the cabin sits on the roof of the body. The numbers are measured on the models' own geometry in the
// game's files (vicerpf's glTF of each .zdr), denser than the few points mcp/lang/modules/prefab.mjs keeps. No game runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabinHeight, SHAPES, CAR } from '../../mcp/lang/modules/prefab.mjs';

// Wide, long, tall, in metres at the building's own size: the box the game answers, which leaves out part of the eaves.
const BOX = {
  tw2_05_apartment_02: [11.325, 34.001, 7.062],
  tw2_05_apartment_03: [11.402, 34, 7.066],
  tw2_05_apartment_01: [11.374, 33.994, 7.112],
  tw2_06_building_04: [10.541, 19.222, 6.49],
  tw2_06_building_19: [10.986, 21.106, 6.016],
  tw2_05_house_05: [14.691, 18.794, 6.562],
};
// Across the car: [from the middle, height of the roof], as shares of the body's width and height.
const ROOF = {
  tw2_05_apartment_02: [[-0.4, 0.871], [-0.35, 0.89], [-0.3, 0.906], [-0.25, 0.923], [-0.2, 0.939], [-0.15, 0.956], [-0.1, 0.97], [-0.05, 0.976], [0, 0.96], [0.05, 0.945], [0.1, 0.931], [0.15, 0.917], [0.2, 0.902], [0.25, 0.887], [0.3, 0.874], [0.35, 0.861], [0.4, 0.848]],
  tw2_05_apartment_03: [[-0.4, 0.873], [-0.35, 0.891], [-0.3, 0.907], [-0.25, 0.924], [-0.2, 0.941], [-0.15, 0.958], [-0.1, 0.973], [-0.05, 0.977], [0, 0.963], [0.05, 0.947], [0.1, 0.932], [0.15, 0.915], [0.2, 0.9], [0.25, 0.886], [0.3, 0.873], [0.35, 0.86], [0.4, 0.844]],
  tw2_05_apartment_01: [[-0.4, 0.876], [-0.35, 0.892], [-0.3, 0.908], [-0.25, 0.925], [-0.2, 0.941], [-0.15, 0.958], [-0.1, 0.975], [-0.05, 0.978], [0, 0.962], [0.05, 0.947], [0.1, 0.931], [0.15, 0.916], [0.2, 0.902], [0.25, 0.887], [0.3, 0.874], [0.35, 0.86], [0.4, 0.847]],
};
// Round the outer walls of the cabin: [from the middle, height of the wall's foot], as shares of its width and height.
const FEET = {
  tw2_06_building_04: [[-0.49, 0.04], [-0.48, 0.04], [-0.47, 0.04], [-0.46, 0.04], [-0.45, 0.04], [-0.44, 0.04], [-0.42, 0.04], [-0.4, 0.092], [-0.39, 0.04], [-0.37, 0.04], [-0.36, 0.04], [-0.35, 0.001], [-0.33, 0.001], [-0.32, 0.04], [-0.28, 0.048], [-0.24, 0.048], [-0.2, 0.048], [-0.16, 0.048], [-0.12, 0.048], [-0.08, 0.048], [-0.04, 0.048], [0, 0.148], [0.04, 0.148], [0.08, 0.047], [0.12, 0.047], [0.16, 0.047], [0.2, 0.047], [0.24, 0.047], [0.28, 0.148], [0.3, 0.04], [0.32, 0.148], [0.33, 0.04], [0.35, 0.04], [0.36, 0.148], [0.38, 0.04], [0.4, 0.148], [0.41, 0.04], [0.42, 0.001], [0.43, 0.04], [0.44, 0.04], [0.45, 0.04]],
  tw2_06_building_19: [[-0.47, 0.116], [-0.46, 0.093], [-0.45, 0.093], [-0.44, 0.116], [-0.43, 0.093], [-0.42, 0.093], [-0.41, 0.093], [-0.4, 0.116], [-0.39, 0.093], [-0.38, 0.093], [-0.37, 0.093], [-0.36, 0.093], [-0.34, 0.093], [-0.33, 0.093], [-0.32, 0.138], [-0.3, 0.092], [-0.29, 0.092], [-0.28, 0.316], [-0.24, 0.093], [-0.2, 0.093], [-0.16, 0.118], [-0.12, 0.124], [-0.08, 0.124], [-0.04, 0.124], [0, 0.093], [0.03, 0.091], [0.04, 0.16], [0.08, 0.16], [0.12, 0.16], [0.16, 0.164], [0.2, 0.123], [0.24, 0.123], [0.27, 0.093], [0.28, 0.124], [0.29, 0.124], [0.3, 0.124], [0.31, 0.124], [0.32, 0.124], [0.33, 0.124], [0.34, 0.124], [0.35, 0.124], [0.36, 0.124], [0.38, 0.124], [0.4, 0.208], [0.41, 0.124], [0.42, 0.208], [0.44, 0.123], [0.45, 0.123]],
  tw2_05_house_05: [[-0.46, 0.056], [-0.16, 0.051], [-0.12, 0.051], [-0.11, 0.142], [-0.1, 0.051], [-0.08, 0.157], [-0.04, 0.157], [0, 0.157], [0.04, 0.157], [0.08, 0.157], [0.12, 0.157], [0.16, 0.051], [0.2, 0.157], [0.24, 0.157], [0.28, 0.157], [0.32, 0.157], [0.36, 0.157], [0.4, 0.051], [0.43, 0.051], [0.44, 0.117], [0.45, 0.096], [0.46, 0.051], [0.48, 0.051]],
};
const size = (model, longM) => { const [wide, long, tall] = BOX[model], k = longM / long; return { wide: wide * k, tall: tall * k }; };
const line = (points, x) => { const i = Math.max(1, points.findIndex(p => p[0] >= x) < 0 ? points.length - 1 : points.findIndex(p => p[0] >= x)), [a, b] = [points[i - 1], points[i]]; return a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]); };
// How far each foot hangs over the roof when the cabin's box starts this high.
const gaps = (low, top, height) => { const b = size(low, 5), c = size(top, 5 * 0.56); return FEET[top].map(([x, z]) => height + z * c.tall - line(ROOF[low], x * c.wide / b.wide) * b.tall); };

for (const low of Object.keys(ROOF)) for (const top of Object.keys(FEET)) test(`${top} sits on ${low} without a gap`, () => {
  const b = size(low, 5), c = size(top, 5 * 0.56), height = cabinHeight(b, c, SHAPES.body[low].roof, SHAPES.cabin[top].feet);
  const worst = Math.max(...gaps(low, top, height));
  assert.ok(worst < 0.03, `a wall hangs ${worst.toFixed(3)} m over the roof`);
  assert.ok(height > b.tall * 0.6, `the cabin is sunk to ${height.toFixed(3)} m`);
});

test('a cabin on the top of the body\'s box hangs over the roof, as it did before', () => {
  const b = size('tw2_05_apartment_02', 5), before = gaps('tw2_05_apartment_02', 'tw2_06_building_04', b.tall - 0.03);
  assert.ok(Math.max(...before) > 0.2 && before.filter(g => g > 0.05).length > before.length / 2, before.map(g => g.toFixed(2)).join(' '));
});

test('a roof nobody measured is taken to be flat', () => {
  assert.ok(Math.abs(cabinHeight({ wide: 2, tall: 1 }, { wide: 1.5, tall: 0.9 }) - 0.99) < 1e-9);
});

// The car that is made without a body or cabin of the caller's own. Sizes at the building's own size, from the game.
const SIZE = { tw2_12_structure06: [16.09, 18.83, 6.45], tw2_08_resident_08: [52.37, 20.87, 9.31], prop_am_skylight_03a: [1.7, 2.74, 0.62] };
test('the car has the measures and the three volumes of a car', () => {
  const lo = [9, 9, 9], hi = [-9, -9, -9], at = {};
  for (const p of CAR) {
    const [w, l, t] = SIZE[p.model] ?? [0, 0, 0], across = Math.abs(p.rot?.[2] ?? 0) === 90, half = [across ? l : w, across ? w : l, t].map(x => x * p.scale / 2);
    at[p.name] = { lo: p.centre.map((c, i) => c - half[i]), hi: p.centre.map((c, i) => c + half[i]) };
    if (!SIZE[p.model]) continue;
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], at[p.name].lo[i]); hi[i] = Math.max(hi[i], at[p.name].hi[i]); }
  }
  const [wide, long, tall] = hi.map((x, i) => x - lo[i]);
  assert.ok(long > 4.5 && long < 5.4 && wide > 1.7 && wide < 2.2 && tall > 1 && tall < 1.5, [wide, long, tall].map(x => x.toFixed(2)).join(' x '));
  assert.ok(at.cabin.hi[2] > at.lids.hi[2] + 0.3, 'the cabin stands out above hood and boot');
  const hood = at.hood_left.hi[1] - at.cabin.hi[1], boot = at.cabin.lo[1] - at.boot_left.lo[1];
  assert.ok(hood > 1.1 && boot > 0.5 && hood > boot, `hood ${hood.toFixed(2)} m, boot ${boot.toFixed(2)} m`);
  assert.equal(new Set(CAR.map(p => p.name)).size, CAR.length);
});
