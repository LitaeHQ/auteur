// A clip comes to rest on a seat by its body, wherever the clip has its origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { legsOf, piece, qrot, yawed } from '../../mcp/lang/performance-plan.mjs';
import { onSeat, rest, resting } from '../../mcp/lang/seat-fit.mjs';

const I = [0, 0, 0, 1], bone = (name, t) => ({ name, t, r: I }), near = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${what}: ${a} against ${b}`));
// Somebody who sits: thighs ahead, shins down.
const legs = legsOf([bone('SKEL_ROOT', [0, 0, 0]), bone('SKEL_PELVIS', [0, 0, 0]), ...['L', 'R'].flatMap((s, i) => [bone(`SKEL_${s}_THIGH`, [i ? 0.1 : -0.1, 0, -0.05]), bone(`SKEL_${s}_CALF`, [0, 0.45, 0]), bone(`SKEL_${s}_FOOT`, [0, 0, -0.42]), bone(`SKEL_${s}_TOE0`, [0, 0.14, -0.06])])]);
const clip = (at, n = 25) => piece({ name: 'sits', tracks: new Map(), seconds: (n - 1) / 30, move: Array.from({ length: n }, (_, k) => at(k)) }, legs), bench = clip(() => ({ p: [0, 0, 0], h: 0 })), HOW = { high: 0.5, stands: 0.5 };

test('the same body rests on the same place of the seat, whatever the origin of its clip', () => {
  for (const [p, h] of [[[0, 0, 0], 0], [[0, 0, 0.576], 0], [[0.4, -0.2, 1], 90], [[0, 0, -0.03], -135]]) {
    const on = onSeat(clip(() => ({ p, h })), legs, bench, HOW);
    for (const k of [0, 12, 24]) { near(rest(legs, on.src.pose(k)), rest(legs, bench.pose(0)), `origin ${p}`); near(on.src.at(k).p, [0, 0, 0], 'its origin'); }
    assert.equal(on.hangs, false);
  }
});
test('a clip that rocks is placed by its middle, and says how far it goes', () => {
  const on = onSeat(clip(k => ({ p: [0, 0, 1 + 0.02 * Math.sin(k / 24 * 2 * Math.PI)], h: 0 })), legs, bench, HOW), now = resting(on.src, legs);
  near([now.p[2]], [resting(bench, legs).p[2]], 'the middle'); assert.ok(on.sways > 0.018 && on.sways < 0.022 && Math.abs(now.sways - on.sways) < 1e-9);
});
test('feet go to a floor within reach, and hang from a high stool', () => {
  assert.equal(onSeat(bench, legs, bench, { high: 0.42, stands: 0.5 }).hangs, false);
  assert.equal(onSeat(bench, legs, bench, { high: 0.8, stands: 0.5 }).hangs, true);
});
