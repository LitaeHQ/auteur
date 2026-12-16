// The language engine, module registration and request envelopes are real.
// The endpoint is a synthetic floor, never an installed game or simulator.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { routeCost } from '../../mcp/lang/modules/scout.mjs';

const id = 'auteur-scout-budget-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : join(tmpdir(), id);
process.env.AUTEUR_DATA = join(tmpdir(), id + '-absent');
process.env.AUTEUR_BENCH = '1';
const { Engine } = await import('../../mcp/lang/engine.mjs');
const corners = { side:7, from:[0,0], to:[6,6] };

function fixture({ loaded = () => true, uncertainAt } = {}) {
  const engine = new Engine(), normal = [0,0,1];
  let columns, rays, supports;
  engine.hello = async () => ({ pid:123, protocol:4 });
  engine.bridge.connect = async () => {};
  engine.bridge.request = async (op, body) => {
    if (op === 'world.surfaces') {
      columns++;
      assert.equal(body.load, false);
      return { ok:true, state:'verified', value:{ probe:{ capped:false }, collisionLoaded:loaded(...body.pos),
        layers:[{ z:0, normal, kind:'ground', headroomM:4, standable:true }] } };
    }
    assert.equal(op, 'world.raycast');
    rays++;
    const hit = body.flags === 'map,objects';
    if (hit) supports++;
    return { ok:true, state:rays === uncertainAt ? 'partial' : 'verified', value:{ hit, collisionLoaded:true,
      ...(hit && { normal, pos:body.from.map((n,i) => (n + body.to[i])/2) }) } };
  };
  return async options => {
    columns = rays = supports = 0;
    const r = await engine.run('return await scout.scan([3,3,0], ' + JSON.stringify(options) + ')');
    assert.equal(r.ok, true, r.error);
    assert.equal(columns, (options.side ?? 5)**2);
    assert.equal(columns, r.value.coverage.columnsProbed);
    assert.equal(rays, r.value.coverage.rays);
    assert.ok(rays <= (options.rayBudget ?? 144));
    return { ...r.value.route, rays, supports };
  };
}

test('every allowed endpoint has a bounded default that can cover a clear shortest route', () => {
  assert.deepEqual(routeCost([3,3]), { minRays:0, defaultRayBudget:0 });
  for (const side of [3,5,7]) {
    const cells = Array.from({length:side**2}, (_,i) => [i % side, Math.floor(i / side)]);
    for (const a of cells) for (const b of cells) if (a !== b) {
      const { minRays, defaultRayBudget } = routeCost(a,b);
      const distance = Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]);
      assert.equal(minRays, 9 * distance);
      assert.equal(defaultRayBudget, distance <= 10 ? 90 : distance === 11 ? 99 : 108);
    }
  }
});

test('flat 7×7 corner route no longer drops the last two edges; shorter routes keep the previous default', async () => {
  const scan = fixture();
  for (const [options, edges, budget] of [
    [corners, 12, 108],
    [{...corners, from:[6,6], to:[0,1], stepM:0.5}, 11, 99],
    [{side:7, to:[6,6]}, 6, 90],
    [{from:[0,0], to:[4,4]}, 8, 90],
    [{...corners, rayBudget:144}, 12, 144],
  ]) {
    const r = await scan(options);
    assert.equal(r.state, 'sampled');
    assert.equal(r.rayBudget, budget);
    assert.equal(r.minRays, edges * 9);
    assert.equal(r.rays, edges * 9);
    assert.equal(r.supports, edges * 3);
    assert.equal(r.points.length, edges + 1);
    assert.equal(r.retry, undefined);
  }
});

test('explicit budgets never grow, even one ray short. Retry estimates count a partial edge only once', async () => {
  const scan = fixture();
  for (const rayBudget of [9,90,107]) {
    const r = await scan({ ...corners, rayBudget });
    assert.equal(r.state, 'incomplete');
    assert.equal(r.reason, 'ray-budget');
    assert.equal(r.rays, rayBudget);
    assert.equal(r.rayBudget, rayBudget);
    assert.equal(r.edgesSampled, Math.floor(rayBudget / 9));
    assert.deepEqual(r.points, []);
    assert.equal(r.retry.rayBudget, 108);
  }
});

test('an uncertain last support ray still forces a detour, accounting for cached edges and rejected work', async () => {
  const scan = fixture({ uncertainAt:108 });
  const r = await scan(corners);
  assert.equal(r.state, 'incomplete');
  assert.equal(r.rejected[0].why, 'unknown-ray');
  assert.deepEqual(r.points, []);
  assert.equal(r.rays, 108);
  assert.equal(r.minRays, 108);
  // A shorter route leaves room for a retry within the cap.
  const short = { ...corners, to:[6,2] };
  const again = fixture({ uncertainAt:72 });
  const first = await again(short);
  assert.equal(first.state, 'incomplete');
  assert.equal(first.retry.candidateRays, 99); // 72 before rerouting plus three new edges
  const retry = await again({ ...short, rayBudget:first.retry.rayBudget });
  assert.equal(retry.state, 'sampled');
  assert.equal(retry.rays, first.retry.candidateRays);
  assert.equal(retry.rejectedCount, 1);
});

test('detour beyond the hard cap gives no invalid budget or route prefix', async () => {
  // Two walls with gates at opposite ends force 24 steps rather than 12.
  const scan = fixture({ loaded:(x,y) => (x !== 1 || y === 6) && (x !== 3 || y === 0) });
  const r = await scan({ ...corners, rayBudget:144 });
  assert.equal(r.state, 'incomplete');
  assert.equal(r.rays, 144);
  assert.deepEqual(r.points, []);
  assert.equal(r.retry.candidateRays, 216);
  assert.equal(r.retry.rayBudget, null);
  assert.match(r.retry.note, /closer endpoints/);
});
