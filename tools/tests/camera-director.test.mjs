// node --test tools/tests/camera-director.test.mjs
// Install the public language call. No game, capture helper, native catalogue or local data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { operations } from '../../mcp/lang/api.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { axesFromRotation, obbCorners, toLocal, toWorld } from '../../mcp/lang/modules/spatial.mjs';
import { RUNNING } from './fake-bridge.mjs';

class Entity {
  constructor(handle, pivot, rot = [0, 0, 0]) {
    this.handle = handle;
    this.box = { pivot, corners: obbCorners({ pos: pivot, ...axesFromRotation(rot) }, [-3, -1, 0], [1, 2, 1]) };
  }
}
class Group { constructor(members) { this.members = members; } }
const clear = { hit: false, collisionLoaded: true };
function scene() {
  const a = new Entity('a', [5, -2, 18], [18, 30, 42]);
  const b = new Entity('b', [-3, 5, 15], [0, 0, -80]);
  const ops = [], probes = [], images = [];
  const io = { owner: null, cuts: 0 };
  const globals = {
    world: {
      async raycast(from, to) {
        probes.push({ from, to });
        return io.ray?.(probes.length) ?? clear;
      },
    },
    spatial: {
      axesFromRotation, toLocal, toWorld, box: async e => e.box,
      async inShot(list, { camera }) {
        assert.equal(camera, 42);
        const rows = list.map((entity, i) => ({
          entity, onScreen: true, centreOnScreen: true, cornersVisible: 1, occluded: false,
          coverage: 0.1, screenBox: [0.3, 0.2, 0.55, 0.6], ...io.row?.(io.cuts, i),
        }));
        rows.camera = { rendering: true, pos: io.pos, camera, ...io.camera };
        return rows;
      },
    },
    async shot(opts) {
      images.push(opts);
      return io.picture?.() ?? { via: 'helper', frame: { clockMs: io.cuts * 100 } };
    },
  };
  const op = async (name, args) => {
    ops.push({ name, ...args });
    if (name === 'camera.status') return { leaseHeld: !!io.owner, leaseOwner: io.owner, ownedCamCount: io.owner ? 1 : 0, pos: io.pos };
    if (name === 'camera.acquire') {
      assert.equal(io.owner, null);
      io.owner = args.owner;
      io.acquire?.();
      return { acquired: true, leaseOwner: io.owner };
    }
    if (name === 'camera.lookAt') {
      assert.equal(args.owner, io.owner);
      io.cuts++;
      io.pos = args.pos;
      return { ...args, leaseOwner: io.owner, camId: 42, rendering: true, state: 'verified', ...io.move?.() };
    }
    if (name === 'camera.release') {
      assert.match(io.owner, /^cam\.inspect:/);
      io.owner = null;
      return { released: true, rendering: false, ownedCamCount: 0, ...io.release };
    }
    throw Error('unexpected operation ' + name);
  };
  const { into: { cam } } = MODULES.find(m => m.name === 'timeline').install({ Entity, Group, globals, op });
  return { a, b, cam, ops, probes, images, io, op };
}

test('the public verifier script runs through the language engine with a synthetic bridge and projected box', async () => {
  const { op, ops } = scene();
  const engine = new Engine();
  engine.hello = async () => ({ simulator: true, player: 'stub' });
  engine.bridge = {
    ...RUNNING,
    connect: async () => {}, notices: [], noticesTold: 0,
    async request(name, args) {
      const value = name === 'world.raycast' ? clear : await op(name, args);
      return { value, state: 'verified', ok: true };
    },
  };
  const check = MODULES.find(m => m.name === 'timeline').checks.find(c => c.name.startsWith('cam.inspect '));
  const result = await engine.run(`
    spatial.box = async () => ({ corners: spatial.obbCorners({pos: [0,0,0], ...spatial.axesFromRotation([0,0,10])}, [-1,-1,0], [1,1,1]) });
    spatial.inShot = async (list, { camera }) => {
      const rows = list.map(entity => ({entity, onScreen: true, centreOnScreen: true, cornersVisible: 1,
        coverage: 0.36, screenBox: [0.2,0.2,0.8,0.8], occluded: false, coverageConfidence: 'projected'}));
      rows.camera = { rendering: true, camera, pos: (await cam.status()).value.pos };
      return rows;
    };
    ${check.code}`);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.value, true, result.logs.join(' '));
  assert.ok(result.invoked.includes('cam.inspect'));
  assert.ok(ops.some(o => o.name === 'camera.release'));
});

test('cam.inspect is discoverable; the dry run fits all corners, not just pivots, without leasing a camera', async () => {
  assert.match(operations.get('cam.inspect').example, /await cam\.inspect/);
  const { cam, a, b, ops, probes } = scene();
  const opts = { angles: [0, 90, 180, -90, 27], elevationDeg: 31, aspect: 9 / 16, fov: 51, margin: 0.15, planOnly: true };
  const r = await cam.inspect(new Group([a, b]), opts);
  assert.equal(r.state, 'planned');
  assert.equal(r.released, false);
  assert.deepEqual(r.views.map(v => v.angleDeg), [0, 90, 180, 270, 27]);
  assert.equal(probes.length, 20);
  assert.deepEqual(ops, []);
  assert.ok(r.views[0].pos[1] > r.views[0].target[1]);
  assert.ok(r.views[1].pos[0] < r.views[1].target[0]);
  for (const v of r.views) {
    // Independent pinhole projection from the returned world positions (portrait aspect ratio).
    const d = v.target.map((x, i) => x - v.pos[i]);
    const f = d.map(x => x / Math.hypot(...d)), h = Math.hypot(...f.slice(0, 2));
    const right = [f[1] / h, -f[0] / h, 0], up = [-f[2] * f[0] / h, -f[2] * f[1] / h, h];
    let edge = 1;
    for (const corner of [...a.box.corners, ...b.box.corners]) {
      const along = axis => corner.reduce((sum, x, i) => sum + (x - v.pos[i]) * axis[i], 0);
      assert.ok(along(f) >= 0.5);
      const half = along(f) * Math.tan(v.fov * Math.PI / 360);
      edge = Math.min(edge, 0.5 - Math.abs(along(right)) / (2 * half * opts.aspect), 0.5 - Math.abs(along(up)) / (2 * half));
    }
    assert.ok(edge >= opts.margin && edge < opts.margin + 0.002, 'tight padded fit, not a distant fallback');
  }
  assert.deepEqual(await cam.inspect([a, b], opts), r);
});

test('each member gets its best confirmed angle, not its largest blocked, clipped or unknown view', async () => {
  const { a, b, cam, io, ops, images } = scene();
  io.row = (cut, i) => i ? [
    { coverage: 0.8, occluded: true, occludedBy: 'world' }, { coverage: 0.3 }, { coverage: 0.5 }, { occluded: null },
  ][cut - 1] : [
    { coverage: 0.1 }, { coverage: 0.5, screenBox: [0.01, 0.2, 0.9, 0.9] }, { cornersVisible: 0.875 }, { coverage: 0.2 },
  ][cut - 1];
  const r = await cam.inspect([a, b], { pictures: true });
  assert.equal(r.state, 'verified', r.problems.join('; '));
  assert.deepEqual(r.subjects.map(s => s.seenFrom), [[0, 270], [90, 180]]);
  assert.deepEqual(r.subjects.map(s => s.bestAngleDeg), [270, 180]);
  assert.equal(r.views[0].members[1].by, 'world');
  assert.equal(r.views[3].members[1].occluded, null);
  assert.equal(r.views[2].picture.frame.clockMs, 300);
  assert.equal(images.length, 4);
  assert.ok(images.every(x => x.fresh && !x.focus));
  assert.deepEqual(ops.filter(o => o.name === 'camera.lookAt').map(o => o.pos), r.views.map(v => v.pos));
  assert.equal(ops.at(-1).name, 'camera.release');
  assert.equal(r.released, true);
});

test('assembly hidden anchors are excluded; missing parts and scales do not receive a false verification', async () => {
  const { a, b, cam } = scene();
  const partsRead = [
    { name: 'root', handle: 'a', exists: true, kind: 'anchor' },
    { name: 'panel', handle: 'b', exists: true, settings: { scale: { asked: 1.8 } } },
    { name: 'lamp', exists: false },
  ];
  const r = await cam.inspect({ parts: { root: a, panel: b }, inspect: async () => ({ partsRead }) }, { angles: [90] });
  assert.equal(r.state, 'partial');
  assert.deepEqual(r.omitted.map(p => p.name), ['root', 'lamp']);
  assert.deepEqual(r.subjects.map(s => s.name), ['panel']);
  assert.match(r.problems.join(' '), /scaled part/);
  const single = await cam.inspect(b, { angles: [90], planOnly: true });
  assert.ok(r.views[0].distanceM > single.views[0].distanceM);
});

test('known and unknown obstructions both skip cuts; no usable views means no acquisition', async () => {
  const { a, cam, ops, io } = scene();
  io.ray = n => n === 4 ? { hit: true, entity: { handle: 'wall' } } : n === 5 ? { hit: false, collisionLoaded: false } : clear;
  const r = await cam.inspect(a, { angles: [0, 90, 180] });
  assert.equal(r.state, 'partial');
  assert.deepEqual(r.views.map(v => v.clearance.clear), [false, null, true]);
  assert.equal(r.views[0].clearance.line, 'approach');
  assert.equal(r.views[0].clearance.by, 'wall');
  assert.deepEqual(r.subjects[0].seenFrom, [180]);
  assert.equal(io.cuts, 1);
  ops.length = 0;
  io.ray = () => ({ hit: false });
  assert.equal((await cam.inspect(a)).state, 'partial');
  assert.deepEqual(ops, []);
});

test('unconfirmed camera poses, missing probes and stale pictures are not verified', async () => {
  for (const overrides of [
    { move: () => ({ state: 'partial' }) }, { camera: { rendering: false } }, { row: () => ({ occluded: null }) },
    { row: () => ({ coverageConfidence: 'estimated' }) }, { camera: { pos: [0, 0, 0] } }, { camera: { camera: 43 } },
    { picture: () => ({ via: 'helper', freshNote: 'last known frame' }) }, { release: { ownedCamCount: 1 } },
  ]) {
    const { cam, a, io } = scene();
    Object.assign(io, overrides);
    const r = await cam.inspect(a, { angles: [0], pictures: true });
    assert.equal(r.state, 'partial');
    assert.ok(r.problems.length);
    assert.equal(io.owner, null);
  }
});

test('busy or superseding camera owners are left alone, even on the same connection', async () => {
  const { cam, a, ops, io } = scene();
  io.owner = 'existing';
  await assert.rejects(cam.inspect(a), /in use/);
  assert.deepEqual(ops.map(o => o.name), ['camera.status']);
  io.owner = null;
  io.row = () => { io.owner = 'replacement'; };
  const r = await cam.inspect(a, { angles: [90] });
  assert.equal(r.state, 'partial');
  assert.equal(r.released, false);
  assert.equal(io.owner, 'replacement');
  assert.ok(!ops.some(o => o.name === 'camera.release'));
});

test('a lost acquire reply, failed move, measurement or capture still releases exactly once', async () => {
  for (const stage of ['acquire', 'move', 'row', 'picture']) {
    const { cam, a, ops, io } = scene();
    io[stage] = () => { throw Error('interrupted ' + stage); };
    await assert.rejects(cam.inspect(a, { pictures: true }), new RegExp('interrupted ' + stage));
    assert.equal(ops.filter(o => o.name === 'camera.release').length, 1);
    assert.equal(io.owner, null);
  }
});

test('rejects invalid limits and misspelled planOnly before any camera or world request', async () => {
  const { cam, a, ops, probes } = scene();
  for (const opts of [{ planonly: true }, { planOnly: true, pictures: true }, { angles: [360, 0] }, { angles: [] },
    { angles: [NaN] }, { angles: Array(9).fill(1) }, { fov: 5 }, { margin: 0.5 }, { aspect: Infinity }, { elevationDeg: 90 }]) {
    await assert.rejects(cam.inspect(a, opts));
  }
  await assert.rejects(cam.inspect([]));
  await assert.rejects(cam.inspect(Array(65).fill(a)));
  await assert.rejects(cam.inspect([1, 2, 3]));
  assert.deepEqual(ops, []);
  assert.deepEqual(probes, []);
});
