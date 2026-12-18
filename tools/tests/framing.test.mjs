// node --test tools/tests/framing.test.mjs
// Geometry and installed spatial API with a fake batch transport only. No live camera, mesh or pixel evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { axesFromRotation, obbCorners, modelScreenBox, modelScreenFootprint, install } from '../../mcp/lang/modules/spatial.mjs';

const origin = [0, 0, 0];
const camera = { ...axesFromRotation(origin), hfov: 90, vfov: 90 };
const close = (x, y, tolerance = 1e-10) => assert.ok(Math.abs(x - y) < tolerance, x + ' != ' + y);
const box = (pos, min, max, rot = origin) => obbCorners({ pos, ...axesFromRotation(rot) }, min, max);
const diamond = (x, z, radius) => {
  const d = radius / Math.SQRT2;
  return box([x, 2, z], [-d, 0, -d], [d, 0, d], [0, 45, 0]);
};

test('a rotated prop beyond a viewport corner has no area even if both screen intervals overlap', () => {
  for (const x of [-3, 3]) for (const z of [-3, 3]) {
    const corners = box([x, 2, z], [-1, 0, -1], [1, 0.1, 1], [0, 45, 0]);
    assert.ok(corners.some(([a, b]) => Math.abs(a) < b));
    assert.ok(corners.some(([, b, c]) => Math.abs(c) < b));
    assert.equal(modelScreenFootprint(corners, origin, camera), null);
    assert.equal(modelScreenBox(corners, origin, camera), null);
  }
  assert.equal(modelScreenFootprint(diamond(3, 3, 2), origin, camera), null); // point contact
});

test('the clipped triangle has half its rectangle area, with no projected vertex on screen', () => {
  const corners = diamond(2.5, 2.5, 1.5);
  const fp = modelScreenFootprint(corners, origin, camera);
  assert.equal(fp.polygon.length, 3);
  assert.deepEqual(modelScreenBox(corners, origin, camera), fp.screenBox);
  fp.screenBox.forEach((v, i) => close(v, [0.875, 0, 1, 0.125][i]));
  close(fp.coverage, 1 / 64);
  close(fp.silhouetteCoverage, 1 / 128);
});

test('near clipping creates new vertices before projection; a box can surround the viewport', () => {
  const cut = box(origin, [0.25, -1, -0.1], [0.5, 3, 0.1]);
  const fp = modelScreenFootprint(cut, origin, camera, 1);
  fp.screenBox.forEach((v, i) => close(v, [0.5 + 1 / 24, 0.45, 0.75, 0.55][i]));
  const full = modelScreenFootprint(box(origin, [-4, -1, -4], [4, 1, 4]), origin, camera);
  assert.deepEqual(full.screenBox, [0, 0, 1, 1]);
  assert.equal(full.coverage, 1);
  assert.equal(full.silhouetteCoverage, 1);
  assert.equal(modelScreenBox(cut, origin, camera, 4), null);
  assert.equal(modelScreenBox(cut, origin, camera, 0), null);
  assert.equal(modelScreenBox(cut, origin, { ...camera, vfov: 180 }), null);
  assert.equal(modelScreenBox(cut, origin, { ...camera, up: camera.right }), null);
  assert.equal(modelScreenBox(new Array(8), origin, camera), null);
  assert.equal(modelScreenBox(box(origin, [-1, -4, -1], [1, -1, 1]), origin, camera), null);
  assert.equal(modelScreenBox(box(origin, [-1, 2, 0], [1, 2, 0]), origin, camera), null);
});

test('oblique silhouettes agree with an independent grid of camera ray / box intersections', () => {
  const n = 180;
  for (const [pos, rot] of [[[0.6, 2, 1], [30, 20, -40]], [[1, 0.5, -0.3], [40, -60, 10]], [[-2, 2, 0], [5, 25, 55]]]) {
    const half = [0.8, 1.1, 0.45], axes = Object.values(axesFromRotation(rot));
    const fp = modelScreenFootprint(box(pos, half.map(x => -x), half, rot), origin, camera, 0.2);
    let count = 0;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
      let lo = 0.2, hi = Infinity;
      for (let k = 0; k < 3; k++) {
        const [a, b, c] = axes[k];
        const d = a * ((2 * x + 1) / n - 1) + b + c * (1 - (2 * y + 1) / n);
        const mid = a * pos[0] + b * pos[1] + c * pos[2];
        lo = Math.max(lo, mid / d - half[k] / Math.abs(d));
        hi = Math.min(hi, mid / d + half[k] / Math.abs(d));
      }
      if (hi > lo) count++;
    }
    close(fp.silhouetteCoverage, count / (n * n), 0.002);
    assert.ok(fp.silhouetteCoverage <= fp.coverage && fp.coverage <= 1);
    assert.ok(fp.polygon.flat().every(v => v >= 0 && v <= 1));
  }
});

const prop = (opts = {}) => ({ handle: '0x1:0x9', pos: [0, 2, 0], rot: origin,
  min: [-1, -0.5, -1], max: [1, 0.5, 1], on: true, ...opts });
const projection = (value, x, y) => ({ value, bufs: [{ floats: [x] }, { floats: [y] }] });
function scene({ simulator = false, rendering = true, yaw = 0, samples, calibrate = false, rendered } = {}) {
  const batches = [];
  const native = { async batch(list) {
    batches.push(list);
    const ring = list.length === 36 && list[0].name === 'GET_SCREEN_COORD_FROM_WORLD_COORD';
    return list.map((call, i) => {
      const [name, arg] = Array.isArray(call) ? call : [call.name, ...call.args];
      switch (name) {
        case 'GET_ENTITY_MODEL': return 123;
        case 'GET_MODEL_DIMENSIONS': {
          const e = list[Number(arg.slice(1)) - 1][1];
          return { bufs: [{ floats: e.min }, { floats: e.max }] };
        }
        case 'GET_ENTITY_COORDS': return arg.pos;
        case 'GET_ENTITY_ROTATION': return arg.rot;
        case 'GET_ENTITY_TYPE': return 3;
        case 'DOES_ENTITY_EXIST': return true;
        case 'GET_FINAL_RENDERED_CAM_COORD':
        case 'GET_CAM_COORD': return origin;
        case 'GET_CAM_ROT': return [0, 0, yaw];
        case 'GET_CAM_FOV': return 90;
        case 'IS_CAM_RENDERING': return rendering;
        case 'PLAYER_PED_ID': return '0x2:0x3';
        case 'IS_ENTITY_ON_SCREEN': return arg.on;
        case 'START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE': return 123;
        case 'GET_SHAPE_TEST_RESULT': return { value: 1 }; // pending
        case 'GET_SCREEN_COORD_FROM_WORLD_COORD': {
          if (rendered) {
            const { right, forward, up } = axesFromRotation(rendered.rot);
            const dot = v => arg.reduce((sum, x, j) => sum + x * v[j], 0);
            const depth = dot(forward), tanV = Math.tan(rendered.vfov * Math.PI / 360);
            const u = 0.5 + dot(right) * 9 / (32 * tanV * depth), v = 0.5 - dot(up) / (2 * tanV * depth);
            const ok = depth > 0.05 && u >= 0 && u <= 1 && v >= 0 && v <= 1;
            const y = rendered.invalid && ring && i === 1 ? 0.9 : v;
            return projection(ok, Number(u.toFixed(4)), Number(y.toFixed(4))); // engine buffer precision
          }
          if (ring && !calibrate) return projection(false, -1, -1);
          if (!ring && samples) return samples[i - 1] ?? projection(false, -1, -1);
          const [x, y, z] = arg;
          const depth = y * Math.cos(yaw) - x * Math.sin(yaw);
          const u = 0.5 + (x * Math.cos(yaw) + y * Math.sin(yaw)) * 9 / (32 * depth);
          const v = 0.5 - z / (2 * depth);
          return projection(depth > 0.05 && u >= 0 && u <= 1 && v >= 0 && v <= 1, u, v);
        }
        default: throw Error('unexpected call: ' + name);
      }
    });
  } };
  const { globals: { spatial } } = install({ globals: { native }, GtaError: Error, s: { h: { simulator } } });
  return { spatial, batches };
}

test('spatial.box and axes expose degrees for the raw game and simulator conventions', async () => {
  for (const simulator of [true, false]) {
    const { spatial } = scene({ simulator, yaw: Math.PI / 2 });
    const e = prop({ rot: [0, 0, simulator ? 90 : Math.PI / 2] });
    const b = await spatial.box(e);
    assert.equal(b.frame.rot[2], 90);
    close(b.frame.forward[0], -1);
    close((await spatial.axes(e)).forward[0], -1);
    const v = await spatial.view({ camera: 42 });
    assert.equal(v.rot[2], 90);
    close(v.forward[0], -1);
  }
});

test('fully projected boxes preserve rectangle coverage and expose the tighter silhouette, even for tiny props', async () => {
  const { spatial, batches } = scene();
  const tiny = prop({ handle: '0x3:0x4', pos: [0, 10000, 0], on: false });
  const [a, b] = await spatial.inShot([prop({ rot: [0, Math.PI / 4, 0] }), tiny]);
  assert.equal(a.coverageConfidence, 'projected');
  assert.equal(a.cornersVisible, 1);
  close(a.silhouetteCoverage, a.coverage / 2);
  assert.equal(a.occluded, null);
  assert.equal(b.onScreen, false); // native status independent of geometry
  assert.ok(b.coverage > 0 && b.coverage < 1e-7);
  assert.equal(b.coverageConfidence, 'projected');
  assert.equal(batches.length, 3); // no calibration
});

test('a rendering, rotated camera estimates a full close-up from only the centre projection', async () => {
  const { spatial } = scene({ yaw: Math.PI / 2 });
  const e = prop({ pos: [-2, 0, 0], min: [-1, -6, -6], max: [1, 6, 6] });
  const [r] = await spatial.inShot(e, { camera: 42, occlusion: false });
  assert.equal(r.partial, true);
  assert.equal(r.cornersVisible, 0);
  assert.equal(r.centreOnScreen, true);
  assert.equal(r.screenBoxFrom, 'camera model');
  assert.equal(r.coverageConfidence, 'estimated');
  assert.equal(r.silhouetteCoverage, 1);
  assert.equal(r.coverageLowerBound, undefined);
  assert.equal(r.occluded, null);
});

test('gameplay model calibration is shared; no-corner estimates leave no stale warning', async () => {
  const { spatial, batches } = scene({ calibrate: true });
  const e = prop({ min: [-10, -0.5, -6], max: [10, 0.5, 6], pos: [6, 2, 0] });
  const rows = await spatial.inShot([e, prop({ pos: [3, 2, 0] })], { occlusion: false });
  assert.equal(batches.filter(b => b.length === 36).length, 1);
  assert.equal(rows[0].centreOnScreen, false);
  assert.equal(rows[0].warning, undefined);
  assert.equal(rows[0].coverageConfidence, 'estimated');
  assert.equal(rows[0].coverage, 1);
  assert.equal(rows[1].coverageConfidence, 'estimated');
  assert.ok(rows[1].coverage > 0 && rows[1].coverage < 1);
});

test('a false-positive onScreen beyond a viewport corner does not fabricate a screen box', async () => {
  const { spatial } = scene();
  const e = prop({ pos: [4.55, 2, 3], min: [-1, 0, -1], max: [1, 0.02, 1], rot: [0, Math.PI / 4, 0] });
  const [r] = await spatial.inShot(e, { camera: 1 });
  assert.equal(r.onScreen, true);
  assert.equal(r.coverageConfidence, 'unknown');
  assert.equal(r.screenBox, null);
  assert.equal(r.coverage, 0);
  assert.equal(r.silhouetteCoverage, null);
  assert.ok(r.warning);
});

test('failed or malformed points cannot enlarge a lower bound, even with an inactive or contradictory camera', async () => {
  const samples = [projection(true, 0.25, 0.25), projection(1, 0.5, 0.25), projection(true, 0.25, 0.5),
    projection(false, 0.99, 0.99), projection(false, -1, -1), projection(true, NaN, 0), { value: true, bufs: [] },
    projection(true, 5, 6), projection(false, 1, 1)];
  for (const [camera, rendering] of [[undefined, true], [2, false], [3, true]]) {
    const { spatial } = scene({ samples, rendering });
    const [r] = await spatial.inShot(prop(), { camera, occlusion: false });
    assert.equal(r.coverageConfidence, 'lower bound');
    assert.equal(r.coverageLowerBound, true);
    assert.equal(r.cornersVisible, 3 / 8);
    assert.deepEqual(r.screenBox, [0.25, 0.25, 0.5, 0.5]);
    assert.equal(r.coverage, 1 / 16);
    assert.equal(r.silhouetteCoverage, 1 / 32);
    assert.equal(!!r.cameraWarning, !rendering);
  }
});

// Every view ray from a point inside a box leaves through one of its faces, so the box is the whole frame even
// when the game projects none of its points. That is a statement about the box, labelled as such: it is not a
// measurement of the mesh, and the answer says so.
test('an inside camera with no valid projections gives the box as the whole frame, labelled, with a warning about the mesh', async () => {
  const { spatial } = scene({ samples: [] });
  const [r] = await spatial.inShot(prop({ pos: origin }), { camera: 3 });
  assert.equal(r.cameraInside, true);
  assert.equal(r.coverageConfidence, 'camera inside');
  assert.equal(r.screenBoxFrom, 'camera inside the box');
  assert.deepEqual(r.screenBox, [0, 0, 1, 1]);
  assert.equal(r.partial, undefined);
  assert.match(r.warning, /not known from the box/);
});

test('a camera just outside a face of the box is not called inside: the box is modelled where it lies, not as the whole frame', async () => {
  const { spatial } = scene({ samples: [] });
  const [r] = await spatial.inShot(prop({ pos: [1.02, 0, 0] }), { camera: 3 });
  assert.equal(r.cameraInside, true); // within 5 cm of the box
  assert.equal(r.coverageConfidence, 'estimated');
  assert.equal(r.screenBoxFrom, 'camera model');
  assert.ok(r.screenBox[0] > 0.45 && r.coverage < 0.6, JSON.stringify(r.screenBox)); // the box lies to the right of the lens
});

test('a pitched and rolled horizon recovers field of view, including headings across 360 degrees', async () => {
  for (const rot of [[22, -28, 355], [-15, 42, 137], [12, 90, 2], [-10, -156, 80], [25, 0, 0]]) {
    const { spatial } = scene({ rendered: { rot, vfov: 60 } });
    const v = await spatial.view();
    assert.ok(v.forward, v.warning);
    close(v.pitch, rot[0], 0.03);
    close(v.roll, rot[1], 0.03);
    close((v.heading - rot[2] + 540) % 360, 180, 0.03);
    close(v.fovEstimate.vertical, 60, 0.1);
    close(v.fovEstimate.horizontal, 91.49, 0.1);
  }
});

test('a steep or corrupt horizon cannot supply a camera model', async () => {
  for (const rendered of [{ rot: [80, 0, 0], vfov: 50 }, { rot: origin, vfov: 60, invalid: true }]) {
    const { spatial } = scene({ rendered });
    const v = await spatial.view();
    assert.ok(v.warning);
    assert.equal(v.fovEstimate, null);
    assert.equal(v.forward, null);
  }
});

test('inShot applies gameplay roll to partially visible subjects', async () => {
  const rot = [15, 30, 0], vfov = 60;
  const { spatial } = scene({ rendered: { rot, vfov } });
  const e = prop({ pos: [1, 2, 0] });
  const [r] = await spatial.inShot(e, { occlusion: false });
  const hfov = 360 * Math.atan(16 / 9 * Math.tan(Math.PI / 6)) / Math.PI;
  const fp = modelScreenFootprint(box(e.pos, e.min, e.max), origin, { ...axesFromRotation(rot), hfov, vfov });
  assert.equal(r.coverageConfidence, 'estimated');
  close(r.silhouetteCoverage, fp.silhouetteCoverage, 0.001);
});
