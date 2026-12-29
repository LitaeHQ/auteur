// No game assets, starter scene or running pipe required.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install, checks } from '../../mcp/lang/modules/scout.mjs';

const name = 'auteur-scout-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { Engine } = await import('../../mcp/lang/engine.mjs');
const { plan } = install({ GtaError: Error }).globals.scout;

test('all 3x3 floor masks: offline route iff four-neighbour flood reaches the end', () => {
  for (let mask = 0; mask < 512; mask++) {
    const rows = Array.from({ length: 3 }, (_, y) =>
      Array.from({ length: 3 }, (_, x) => (mask & 1 << (3*y+x)) ? 0 : null));
    const r = plan(rows, { from:[0,0], to:[2,2] });
    const depth = Array(9).fill(Infinity);
    if (mask & 1) depth[0] = 0;
    for (let pass = 0; pass < 9; pass++) for (let i = 0; i < 9; i++) {
      if (!(mask & 1 << i)) continue;
      for (let j = 0; j < 9; j++)
        if (Math.abs(i%3-j%3) + Math.abs(Math.floor(i/3)-Math.floor(j/3)) === 1)
          depth[i] = Math.min(depth[i], depth[j] + 1);
    }
    assert.equal(r.source, 'supplied');
    assert.equal(r.route.points.length, isFinite(depth[8]) ? depth[8]+1 : 0, 'mask ' + mask);
    for (const [x,y,z] of r.route.points) assert.equal(rows[y][x], z);
    assert.equal(r.coverage.rays, 0);
  }
});

test('patch span is sample-centre distance; steep edges split a floor without interpolation', () => {
  const rows = Array.from({ length:5 }, () => [0,0,0,0,0.3]);
  const r = plan(rows, { origin:[-30,7], stepM:1.5, from:[0,1], to:[4,1] });
  assert.equal(r.route.state, 'none');
  assert.deepEqual(r.patches[0], { cell:[2,2], at:[-27,10,0], spanM:3, samples:9, reliefM:0 });
  const a = plan(rows, { maxStepM:0.3, to:[4,1] });
  assert.equal(a.route.state, 'inferred');
  assert.equal(a.patches[0].samples, 25);
  for (const bad of [[], [[0],[]], [[,]], [[NaN]], [[false]], [[{ z:1 }]]]) assert.throws(() => plan(bad));
  assert.throws(() => plan(rows, { side:3 }), /unknown option/);
});

const normal = [0,0,1];
const layer = (z = 0, details = {}) => ({ z, normal, kind:'ground', headroomM:4, standable:true, ...details });
const stack = (layers = [layer()], extra = {}) => ({ layers, probe:{ capped:false }, collisionLoaded:true, ...extra });
const ok = (value, extra = {}) => ({ ok:true, state:'verified', value, ...extra });
const clear = ({ from, to, flags }) => flags === 'all' ? ok({ hit:false, collisionLoaded:true })
  : ok({ hit:true, pos:from.map((n,i) => (n+to[i])/2), collisionLoaded:true, normal });

// Exercise module auto-registration, actual world.surfaces, envelope handling,
// request validation and serialization; replace only the game endpoint.
function simulator({ floor = () => ok(stack()), ray = clear } = {}) {
  const engine = new Engine(), ops = [];
  engine.hello = async () => ({ pid:123, protocol:4 });
  engine.bridge.connect = async () => {};
  engine.bridge.request = async (op, body) => {
    ops.push({ op, body });
    if (op === 'world.surfaces') {
      assert.deepEqual(Object.keys(body).sort(), ['load','pos']);
      assert.equal(body.load, false);
      return floor(body.pos);
    }
    assert.equal(op, 'world.raycast');
    return ray(body);
  };
  return { ops, engine, async run(code) {
    const r = await engine.run(code);
    assert.equal(r.ok, true, r.error);
    assert.ok(r.invoked.includes('scout.scan'));
    assert.ok(r.invoked.includes('world.surfaces'));
    return r.value;
  } };
}

test('choose the close interior floor not its roof; never promote nearby, incomplete or wet layers', async () => {
  const inside = layer(10, { kind:'interior', interior:42, interiorReady:true });
  const floor = [
    ok(stack([layer(14,{ kind:'roof' }),inside])), ok(stack([layer(10,{ standAt:[2,4] })])),
    ok(stack([layer(10,{ headroomM:null })])), ok(stack([layer(10)],{ collisionLoaded:null })),
    ok(stack([layer(10)]), { state:'partial' }), ok(stack([layer(10),layer(12)])),
    ok(stack([layer(10,{ headroomM:1.8 })])), ok(stack([layer(10)],{ waterZ:10.1 })),
    ok(stack([layer(10,{ normal:[0,0.8,0.6] })])),
  ];
  const { ops, run } = simulator({ floor: () => floor.shift() });
  const r = await run('return await scout.scan([10,20,11], { side:3 })');
  assert.equal(ops.length, 9);
  assert.deepEqual(ops[0].body.pos, [9,19,11]);
  assert.equal(r.coverage.usable, 1);
  assert.deepEqual(r.patches[0].at, [9,19,10]);
  assert.equal(r.columns[0].kind, 'interior');
  assert.deepEqual(r.coverage.unknown, { 'missing-clearance':1, collision:1, 'incomplete-stack':1, 'ambiguous-layer':1 });
  assert.deepEqual(r.coverage.excluded, { 'not-standable-here':2, 'low-ceiling':1, 'slope-or-normal':1 });
  assert.equal(r.route, null);
});

test('lateral obstacle leads to a measured detour. A replay of heights alone forgets the obstacle, not its evidence level', async () => {
  const { ops, run } = simulator({ ray: body => {
    const { from:[x,y,z], to:[u] } = body;
    if (x === 0 && u === 1 && y === 0.3 && z > 1)
      return ok({ hit:true, pos:[0.5,y,z], collisionLoaded:true });
    return clear(body);
  } });
  const { r, replay } = await run(
    'const opts = { from:[0,1], to:[2,1] }; const r = await scout.scan([0,0,0], { ...opts, side:3, ignore:entity("0x1:0x2") });' +
    'return { r, replay:scout.plan(r.heights, { ...opts, origin:r.origin }) }');
  assert.equal(r.source, 'addon-samples');
  assert.equal(r.route.state, 'sampled');
  assert.equal(r.route.rejected[0].why, 'obstacle');
  assert.equal(r.route.rejected[0].laneM, 0.3);
  assert.equal(r.route.points.length, 5);
  assert.equal(r.coverage.rays, 4*9+8); // six successful rays, then shin miss and head hit on final lane
  assert.equal(ops.length, r.coverage.rays+9);
  for (const { body } of ops.slice(9)) assert.equal(body.ignore, body.flags === 'all' ? '0x1:0x2' : undefined);
  assert.equal(replay.route.state, 'inferred');
  assert.equal(replay.route.points.length, 3);
});

test('gaps, partial rays, unknown collision and an exhausted budget cannot yield a sampled path', async () => {
  const code = 'return await scout.scan([0,0,0], { side:3, from:[0,1], to:[2,1] })';
  for (const [why, ray] of [
    ['support-unconfirmed', () => ok({ hit:false, collisionLoaded:true })],
    ['support-unconfirmed', b => b.flags === 'all' ? clear(b) : ok({ hit:true, pos:[0,0,0.6], normal, collisionLoaded:true })],
    ['unknown-ray', b => ({ ...clear(b), state:'partial' })],
    ['unknown-ray', () => ok({ hit:false, collisionLoaded:null })],
  ]) {
    const r = await simulator({ ray }).run(code);
    assert.equal(r.route.state, 'none');
    assert.deepEqual(r.route.points, []);
    assert.ok(r.route.rejected.length && r.route.rejected.every(x => x.why === why));
  }
  const r = await simulator().run(code.replace('side:3', 'side:3, rayBudget:9'));
  assert.equal(r.route.state, 'incomplete');
  assert.equal(r.route.reason, 'ray-budget');
  assert.equal(r.coverage.rays, 9);
  assert.deepEqual(r.route.points, []);
});

test('unknown floor at a required mark stops route sampling and does not pass the live verifier', async () => {
  const { run } = simulator({ floor: () => ok(stack([], { collisionLoaded:null })) });
  const a = await run('return await scout.scan([0,0,0], { side:3, to:[2,1] })');
  assert.equal(a.route.reason, 'endpoint-unavailable');
  assert.equal(a.coverage.rays, 0);
  assert.deepEqual(a.patches, []);
  assert.equal(await run(checks[1].code.replace('await me.pos()', '[0,0,0]')), false);
});

test('validation runs before probes; changing a caller-owned vector during the first await cannot redirect the scan', async () => {
  const { engine, ops, run } = simulator();
  for (const opts of ['{ side:9 }','{ to:[1,3], side:3 }','{ from:[0,0] }','{ to:[2,2] }',
    '{ radiusM:0 }','{ maxStepM:Infinity }','{ to:[4,2], rayBudget:9000 }','{ visit:true }']) {
    const r = await engine.run('return await scout.scan([0,0,0], ' + opts + ')');
    assert.equal(r.ok, false, opts);
    assert.match(r.error, /scout:/);
  }
  assert.equal(ops.length, 0);
  const a = await run('const center=[0,0,0], to=[2,1]; const p=scout.scan(center,{ side:3, to }); center[2]=80; to[0]=0; return await p');
  assert.deepEqual(a.route.points, [[0,0,0],[1,0,0]]);
  assert.ok(ops.slice(0,9).every(x => x.body.pos[2] === 0));
  assert.equal(await run(checks[1].code.replace('await me.pos()', '[0,0,0]')), true);
});

test('stdio: discover both calls and plan a detour without any game requests', { timeout:300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    for (const goal of ['scout.scan','scout.plan']) {
      const r = await call('help', { goal });
      assert.ok(r.content[0].text.includes(goal), r.content[0].text);
    }
    const r = await call('run', { code:checks[0].code });
    assert.ok(!r.isError, r.content[0].text);
    assert.equal(r._meta.requests, 0);
    assert.match(r.content[0].text, /=> true/);
  } finally { close(); }
});
