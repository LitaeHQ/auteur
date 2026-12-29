// node --test tools/tests/scaled-framing.test.mjs
// Only the game requests, camera lease and pictures are fixtures. No game files or captures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install as spatialInstall } from '../../mcp/lang/modules/spatial.mjs';
import { install as timelineInstall } from '../../mcp/lang/modules/timeline.mjs';

class Entity {
  constructor(handle, pos, yaw = 0, type = 3) { Object.assign(this, { handle, pos, yaw, type }); }
  scale() { throw Error('A read must never call the scale setter'); }
}

function scene() {
  const prop = new Entity('0x1:0x9', [-1, 4, 0]);
  const car = new Entity('0x2:0x9', [0, 0, 0], 0, 2);
  const io = { probes: [], clock: 10, batches: 0 };
  const globals = {
    world: { raycast: async () => ({ hit: false, collisionLoaded: true }) },
    shot: async () => ({ via: 'helper', frame: { clockMs: io.clock }, window: { minimized: false } }),
    native: { batch: async calls => {
      io.batches++;
      return calls.map(call => {
        const [name, arg, to] = Array.isArray(call) ? call : [call.name, ...call.args];
        switch (name) {
          case 'GET_ENTITY_MODEL': return 123;
          case 'GET_MODEL_DIMENSIONS': {
            const e = calls[Number(arg.slice(1)) - 1][1];
            // Off-centre pivot: scaling only its width about the centre would leave this panel far to the right.
            const bounds = e === car ? [[-1,-2,-1], [1,2,1]] : [[0,0,-4], [8,2,4]];
            return { bufs: bounds.map(floats => ({ floats })) };
          }
          case 'GET_ENTITY_COORDS': return arg.pos;
          case 'GET_ENTITY_ROTATION': return [0, 0, arg.yaw * Math.PI / 180];
          case 'GET_ENTITY_TYPE': return arg.type;
          case 'DOES_ENTITY_EXIST': return true;
          case 'GET_FINAL_RENDERED_CAM_COORD': return [0,0,0];
          case 'GET_CAM_COORD': return io.pos;
          case 'GET_CAM_ROT': return [0,0,0];
          case 'GET_CAM_FOV': return 90;
          case 'IS_CAM_RENDERING': return true;
          case 'PLAYER_PED_ID': return '0x3:0x9';
          case 'IS_ENTITY_ON_SCREEN': return true;
          case 'GET_SCREEN_COORD_FROM_WORLD_COORD': {
            const [x,y,z] = arg;
            const u = 0.5 + x / (2 * y), v = 0.5 - z / (2 * y);
            return { value: y > 0 && u >= 0 && u <= 1 && v >= 0 && v <= 1, bufs: [{ floats: [u] }, { floats: [v] }] };
          }
          case 'START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE': io.probes.push(to); return 1;
          case 'GET_SHAPE_TEST_RESULT': return { value: 2, bufs: [{ cells: ['0x0'] }] };
          default: throw Error('unexpected native ' + name);
        }
      });
    } },
  };
  const op = async (name, args) => {
    switch (name) {
      case 'camera.status': return { leaseHeld: !!io.owner, leaseOwner: io.owner };
      case 'camera.acquire': io.owner = args.owner; return { acquired: true, leaseOwner: io.owner };
      case 'camera.lookAt': io.pos = args.pos; return { camId: 7, rendering: true, state: 'verified', leaseOwner: io.owner };
      case 'camera.release': io.owner = null; return { released: true, rendering: false, ownedCamCount: 0 };
      default: throw Error('unexpected operation ' + name);
    }
  };
  const readScale = async (name, { entity }) => { assert.equal(name, 'bounds.get'); if (entity.reads === undefined) throw Error('no such read'); return { scale: entity.reads }; };
  const { spatial } = spatialInstall({ globals, GtaError: Error, op: readScale, handleOf: async e => e }).globals;
  globals.spatial = spatial;
  const { cam } = timelineInstall({ Entity, globals, op }).into;
  return { prop, car, spatial, cam, io };
}

test('object size, offset, corners and box contact all use the same local scale around a rotated pivot', async () => {
  const { prop, car, spatial } = scene();
  prop.yaw = 90;
  prop.pos = [1, 2, 0];
  const b = await spatial.box(prop, { scale: 0.25 });
  assert.equal(b.scaleSource, 'supplied');
  assert.deepEqual(b.size, [2,0.5,2]);
  assert.deepEqual(b.pivot, [1,2,0]);
  assert.deepEqual(b.centre, [0.75,3,0]);
  assert.deepEqual(b.corners[7], [0.5,4,1]);
  assert.deepEqual((await spatial.box(prop)).size, [8,2,8]);
  const r = await spatial.relation({ entity: prop, scale: 0.25 }, car);
  assert.equal(r.contact, true);
  assert.deepEqual(r.suppliedScales, { a: 0.25, b: null });
  assert.deepEqual((await spatial.relation(car, { entity: prop, scale: 0.25 })).suppliedScales, { a: null, b: 0.25 });
});

test('a scaled screen region and both centre probes use the new pivot-relative centre, not the original wall', async () => {
  const { prop, spatial, io } = scene();
  const [r, normal] = await spatial.inShot([{ entity: prop, scale: 0.25 }, new Entity('0x7:0x1', [-4, 8, 0])]);
  assert.equal(r.entity, prop);
  assert.equal(r.scaleSource, 'supplied');
  assert.equal(r.scale, 0.25);
  assert.equal(normal.scale, undefined);
  assert.deepEqual(r.screenBox, [0.375,0.375,0.625,0.625]);
  assert.equal(r.silhouetteCoverage, 1 / 16);
  assert.equal(r.coverageConfidence, 'projected');
  assert.equal(r.distanceM, 4.25);
  assert.deepEqual(io.probes, [[0,4.25,0], [0,4.25,0], [0,9,0], [0,9,0]]);
  assert.equal(io.batches, 3);
});

test('a prop that was made smaller is looked for as it is drawn, and a given scale goes before the one read', async () => {
  const { prop, car, spatial } = scene(); prop.reads = [0.25, 0.25]; car.reads = [3, 3];
  const [r, given, vehicle] = await spatial.inShot([prop, { entity: prop, scale: 0.5 }, car]);
  assert.deepEqual([r.scale, r.scaleSource, r.screenBox], [0.25, 'read', [0.375,0.375,0.625,0.625]]);
  assert.deepEqual([given.scale, given.scaleSource], [0.5, 'supplied']);
  assert.equal(vehicle.scale, undefined);
  for (const same of [[1, 1], [2, 1], [0, 0], undefined]) { prop.reads = same; assert.equal((await spatial.inShot([prop]))[0].scale, undefined); }
});

test('scaled descriptors and measured assembly parts fit tightly and remain estimates, while unknown writes fit both sizes', async () => {
  const { prop, cam } = scene();
  const opts = { planOnly: true, angles: [180], elevationDeg: 0 };
  const assembly = scale => ({ parts: { wall: prop }, inspect: async () => ({
    partsRead: [{ name: 'wall', exists: true, kind: 'object', handle: prop.handle, settings: { scale } }],
  }) });
  const original = await cam.inspect(prop, opts);
  const estimated = await cam.inspect({ entity: prop, scale: 0.25 }, opts);
  const measured = await cam.inspect(assembly({ read: 0.25, asked: 0.24, confirmed: true }), opts);
  const uncertain = await cam.inspect(assembly({ asked: 0.25, confirmed: null }), opts);
  assert.equal(estimated.subjects[0].scaleSource, 'supplied');
  assert.equal(measured.subjects[0].scaleSource, 'collision probe');
  assert.equal(uncertain.subjects[0].scaleSource, 'requested');
  assert.deepEqual(measured.views, estimated.views);
  assert.deepEqual(uncertain.views, original.views);
  assert.deepEqual(estimated.views[0].target, [0,4.25,0]);
  assert.ok(estimated.views[0].distanceM < original.views[0].distanceM * 0.26);
  const r = await cam.inspect([{ entity: prop, scale: 0.25 }], { angles: [180] });
  assert.equal(r.state, 'partial');
  assert.equal(r.views[0].members[0].coverage, 1 / 16);
  assert.equal(r.views[0].members[0].scaleSource, 'supplied');
  assert.equal(r.released, true);
});

test('bad descriptors fail before reading the game and non-props cannot claim applied scale', async () => {
  const { prop, car, spatial, cam, io } = scene();
  for (const scale of [undefined, null, 0, -1, 21, '0.5', NaN, Infinity]) {
    const input = { entity: prop, scale };
    await assert.rejects(spatial.inShot([prop, input]), /scale/);
    await assert.rejects(spatial.box(prop, { scale }), /scale/);
    await assert.rejects(cam.inspect([prop, input]), /scale/);
  }
  await assert.rejects(spatial.box(prop, { sclae: 1 }), /scale/);
  await assert.rejects(spatial.inShot({ entity: prop, scale: 0.5, size: 2 }), /scale/);
  assert.equal(io.batches, 0);
  await assert.rejects(cam.inspect({ entity: car, scale: 0.4 }), /scale/);
  await assert.rejects(spatial.inShot({ entity: car, scale: 0.4 }), /scale/);
  assert.equal(io.owner, undefined);
});

test('an untimed or repeated picture cannot confirm a new camera cut, even with clear geometry', async () => {
  const { prop, cam, io } = scene();
  prop.pos = [-4, 12, 0];
  const repeated = await cam.inspect(prop, { angles: [180,90], pictures: true });
  assert.deepEqual(repeated.views.map(v => v.pictureConfirmed), [true, false]);
  assert.equal(repeated.state, 'partial');
  assert.equal(repeated.released, true);
  io.clock = undefined;
  const missing = await cam.inspect(prop, { angles: [180], pictures: true });
  assert.equal(missing.views[0].pictureConfirmed, false);
  assert.equal(missing.state, 'partial');
});

test('MCP can plan a scaled shot through run, without moving the camera or contacting a game', { timeout: 300000 }, async () => {
  const name = 'auteur-scale-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const result = await call('run', { code: `
      spatial.box = async e => ({
        kind: "object", pivot: [0,0,0],
        corners: spatial.obbCorners({pos: [0,0,0], ...spatial.axesFromRotation([0,0,0])}, [0,0,0], [8,2,4]),
      });
      world.raycast = async () => ({hit:false, collisionLoaded:true});
      const p = await cam.inspect([{entity: entity("0x1:0x9"), scale:0.25}], {angles:[30], planOnly:true});
      return [p.state, p.views[0].target, p.subjects[0].scaleSource];` });
    const output = result.content.find(c => c.type === 'text').text;
    assert.equal(!!result.isError, false, output);
    assert.equal(result._meta.requests, 0);
    assert.deepEqual(JSON.parse(output.slice(output.indexOf('=> ') + 3, output.lastIndexOf('\n('))), ['planned', [1,0.25,0.5], 'supplied']);
  } finally { close(); }
});
