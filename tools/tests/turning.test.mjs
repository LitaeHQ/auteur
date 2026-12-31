// The one reading of how a thing is turned, and its arithmetic: what every call that takes a heading relies on.
import test from 'node:test';
import { tiltIn } from '../../mcp/lang/attitude.mjs';
import { recipeOf } from '../../mcp/knowledge/index.mjs';
import assert from 'node:assert/strict';
import { anglesOf, apart, attitude, lowest, matrixOf, times } from '../../mcp/lang/attitude.mjs';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test('one attitude written in several ways is the same one, also straight up and down', () => {
  near(apart([120, 10, 20], [60, 190, 200]), 0);
  near(apart([90, 30, 0], [90, 0, 30]), 0);
  near(apart([-90, 30, 0], [-90, 0, -30]), 0);
  near(apart([0, 0, 359.9], [0, 0, 0.1]), 0.2);
  near(apart([0, 0, 0], [0, 180, 0]), 180);
  near(apart([0, 0, 0], [0, 0, 5]), 5);
});

test('the axes are those the game showed: pitch + lifts the nose, roll + lowers the right side, heading 90 is west', () => {
  const column = (m, k) => m.map(r => Math.round(r[k] * 1000) / 1000 + 0);
  assert.deepEqual(column(matrixOf([30, 0, 0]), 1), [0, 0.866, 0.5]);
  assert.deepEqual(column(matrixOf([0, 30, 0]), 0), [0.866, 0, -0.5]);
  assert.deepEqual(column(matrixOf([0, 0, 90]), 1), [-1, 0, 0]);
  // Read in the game on 2026-12-31 for [30, 40, 70].
  assert.deepEqual(column(matrixOf([30, 40, 70]), 1), [-0.814, 0.296, 0.5]);
});

test('angles come back from the axes, and a turn on a turn adds up', () => {
  for (const r of [[20, -30, 70], [90, 0, 30], [-90, 40, 10], [120, 10, 20], [0, 180, 45], [-60, 170, 300]]) near(apart(anglesOf(matrixOf(r)), r), 0, 1e-3);
  near(apart(anglesOf(times(matrixOf([0, 0, 40]), matrixOf([25, 0, 0]))), [25, 0, 40]), 0);
});

test('the lowest edge of a box that is turned', () => {
  near(lowest([-1, -2, -0.5], [1, 2, 1], [0, 0, 77]), -0.5);
  near(lowest([-1, -2, -0.5], [1, 2, 1], [0, 180, 0]), -1);
  near(lowest([-1, -2, 0], [1, 2, 1], [90, 0, 0]), -2);
});

test('only a heading goes the old way; what is wrong, empty or said twice is refused', () => {
  assert.equal(attitude({ heading: 90 }, 'x'), null);
  assert.equal(attitude({}, 'x'), null);
  assert.deepEqual(attitude({ rot: [1, 2, 3], hold: true }, 'x'), { pitch: 1, roll: 2, heading: 3, hold: true });
  assert.deepEqual(attitude({ pitch: 5 }, 'x'), { pitch: 5 });
  for (const [bad, says] of [[{ rot: [1, 2] }, /pitch, roll, heading/], [{ rot: [1, 2, 3], roll: 1 }, /twice/], [{ pitch: 'up' }, /number/], [{ roll: NaN }, /number/], [{ pitch: null }, /empty/], [{ hold: 'yes', pitch: 1 }, /true or false/]])
    assert.throws(() => attitude(bad, 'x'), says);
});

test('a tilt said in words becomes the angles that are meant', () => {
  const car = { vehicle: true }, man = { alive: true };
  assert.deepEqual(tiltIn('stand the car on its nose', car), { pitch: -90, roll: 0, hold: true });
  assert.deepEqual(tiltIn('flip my car back on its wheels', car), { pitch: 0, roll: 0 });
  assert.deepEqual(tiltIn('put the car on its left side', car), { pitch: 0, roll: -90, hold: true });
  assert.deepEqual(tiltIn('put the car on its back', car), { pitch: 0, roll: 180 });
  assert.deepEqual(tiltIn('a man flat on his back', man), { pitch: 90, roll: 0, hold: true });
  assert.deepEqual(tiltIn('lean that sign 15 degrees forward'), { pitch: -15, hold: true });
  assert.deepEqual(tiltIn('tilt the sign 20 degrees to the left'), { roll: -20, hold: true });
  assert.equal(tiltIn('paint the car red', car), null);
  assert.match(recipeOf('lean that sign 15 degrees forward').script, /sign\.turn\(\{ pitch: -15, hold: true \}\)/);
  assert.match(recipeOf('flip my car back on its wheels').script, /car\.turn\(\{ pitch: 0, roll: 0 \}\)/);
});
