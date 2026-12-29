// node --test tools/tests/placement.test.mjs
// Exercise the installed language calls, substituting only entities and their I/O. No game or local data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '../../mcp/lang/modules/placement.mjs';

const RAD = Math.PI / 180;
const add = (a, b) => a.map((v, i) => v + b[i]);
function turn([x, y, z], degrees) {
  const c = Math.cos(degrees * RAD), s = Math.sin(degrees * RAD);
  return [x * c - y * s, x * s + y * c, z];
}

function scene() {
  const writes = [];
  function panel(handle) {
    return {
      handle, xyz: [12, 4, 8], deg: [0, 0, 30], factor: 1, parent: null,
      // Deliberately off-centre so a flipped normal or a lost rotation affects the reported gap.
      box: { min: [-3, -0.3, 0], max: [1, 0.1, 2] },
      async exists() { return true; },
      async pos() { return [...this.xyz]; },
      async attachments() { return { value: { attached: !!this.parent, parent: this.parent?.handle ?? '' } }; },
      async detach() { writes.push(['detach', handle]); this.parent = null; },
      async scale(n) {
        writes.push(['scale', handle]);
        this.factor = n;
        return { settings: { scale: { asked: n, read: n, confirmed: true } } };
      },
      async attachTo(parent, { offset, rot }) {
        writes.push(['attach', handle]);
        this.parent = parent;
        this.xyz = add(parent.xyz, turn(offset, parent.deg[2]));
        this.deg = add(rot, parent.deg);
        this.afterAttach?.();
        return { attached: true, toParent: true, parent: parent.handle };
      },
    };
  }
  const car = Object.assign(panel('car'), {
    xyz: [8, 11, 3], deg: [0, 0, 90], box: { min: [-1, -2, -0.5], max: [1, 2, 1.5] },
  });
  const read = async ({ name, args: [e] }) => {
    switch (name) {
      case 'DOES_ENTITY_EXIST': return await e.exists();
      case 'GET_ENTITY_COORDS': return await e.pos();
      case 'GET_ENTITY_ROTATION': return e.deg.map(x => x * RAD);
      case 'IS_ENTITY_ATTACHED': return !!e.parent;
      case 'GET_ENTITY_ATTACHED_TO': return e.parent && { handle: e.parent.handle };
      default: throw Error('unexpected call: ' + name);
    }
  };
  const { globals: { place } } = install({
    GtaError: Error, handleOf: async e => e.handle, sleep: async () => { car.settle?.(); },
    calls: async list => { const out = await Promise.all(list.map(read)); car.drop?.(); return out; },
    round: (x, n) => Number(x.toFixed(n)), vec: v => v,
    globals: { spatial: { modelBox: async e => e.box } },
    async call1(name, e, v) {
      switch (name) {
        case 'GET_ENTITY_ROTATION': return e.deg.map(x => x * RAD);
        case 'GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS':
          return turn(v.map((x, i) => x - e.xyz[i]), -e.deg[2]);
        case 'SET_ENTITY_ROTATION': e.deg = v.map(x => x / RAD); return;
        case 'SET_ENTITY_COORDS_NO_OFFSET': e.xyz = [...v]; e.afterMove?.(); return;
        default: throw Error('unexpected call: ' + name);
      }
    },
  });
  return { place, panel, car, writes };
}

test('five parts fit a turned parent and one undo restores all five in reverse order', async () => {
  const { place, panel, car, writes } = scene();
  const parts = ['a', 'b', 'c', 'd', 'e'].map(panel);
  const r = await place.around(parts, car, 'shell');
  assert.equal(r.state, 'verified', r.problems.join('; '));
  assert.deepEqual(Object.keys(r.placed), ['front', 'back', 'left', 'right', 'top']);
  for (const x of Object.values(r.placed)) {
    assert.equal(x.attached, true);
    assert.equal(x.measured.gapM, 0);
    assert.equal(x.measured.overlapM, 0);
    assert.equal(x.measured.rotErrDeg, 0);
    assert.equal(x.measured.posErrorM, 0);
    assert.ok(!('undo' in x));
  }
  assert.equal(r.placed.front.scale, 0.5);
  assert.equal(r.placed.left.scale, 1);
  assert.deepEqual(r.placed.front.offset, [0.5, 2.15, 0]);
  const u = await place.undo(r.undo);
  assert.equal(u.restored, 5);
  assert.deepEqual(writes.filter(([op]) => op === 'detach').map(([, h]) => h), ['e', 'd', 'c', 'b', 'a']);
  for (const part of parts) {
    assert.deepEqual(part.xyz, [12, 4, 8]);
    assert.equal(part.parent, null);
    assert.equal(part.factor, 1);
  }
  await assert.rejects(place.undo(r.undo), /no token/);
});

test('the last attachment can disturb earlier parts, even without changing a position', async () => {
  const { place, panel, car } = scene();
  const parts = ['a', 'b', 'c', 'd', 'e'].map(panel);
  parts[4].afterAttach = () => {
    parts[0].xyz[0] -= 0.4;  // +Y in the parent frame
    parts[1].parent = null;
    parts[2].parent = panel('wrong');
    parts[3].deg[2] += 15;
  };
  const r = await place.around(parts, car);
  assert.equal(r.state, 'partial');
  assert.equal(r.problems.length, 4);
  assert.equal(r.placed.front.measured.gapM, 0.4);
  assert.equal(r.placed.back.attached, false);
  assert.match(r.placed.left.reason, /wrong/);
  assert.equal(r.placed.right.measured.rotErrDeg, 15);
  assert.equal(r.placed.top.state, 'verified');
  assert.equal((await place.undo(r.undo)).restored, 5);
});

test('undo includes parts that failed during writes and during final readback', async () => {
  const { place, panel, car } = scene();
  const a = panel('a'), b = panel('b'), c = panel('c');
  const read = a.pos;
  b.afterAttach = () => { throw Error('lost reply'); };
  c.afterAttach = () => { a.pos = async () => { throw Error('missing pose'); }; };
  const r = await place.around({ front: a, back: b, top: c, right: { entity: panel('d'), scale: -1 } }, car);
  assert.equal(r.state, 'partial');
  assert.match(r.placed.front.error, /missing pose/);
  assert.equal(r.placed.front.moved, true);
  assert.match(r.placed.back.error, /lost reply/);
  assert.equal(r.placed.back.moved, true);
  assert.equal(r.placed.top.ok, true);
  assert.equal(r.placed.right.moved, false);
  a.pos = read;
  assert.equal((await place.undo(r.undo)).restored, 3);
});

test('signed target separation includes only the normal component of the requested offset', async () => {
  const { place, car, panel } = scene();
  for (const [face, axis, sign] of [['front', 1, 1], ['back', 1, -1], ['right', 0, 1], ['left', 0, -1], ['top', 2, 1], ['bottom', 2, -1]]) {
    const offset = [0.1, -0.1, 0.1];
    offset[axis] = 0.25;
    const r = await place.align(panel(face), car, { face, gap: 0.2, inset: 0.1, offset });
    assert.equal(r.state, 'verified', face + ': ' + r.reason);
    assert.equal(r.measured.separationM, sign === 1 ? 0.35 : -0.15);
    assert.equal(r.measured.targetSeparationM, r.measured.separationM);
  }
});

test('detached placement measures the pose after the final write, not the temporary attachment', async () => {
  const { place, car, panel } = scene();
  const a = panel('a');
  a.afterMove = () => { a.xyz[2] += 0.4; };
  const r = await place.align(a, car, { face: 'top', attach: false });
  assert.equal(r.state, 'partial');
  assert.equal(r.measured.gapM, 0.4);
  assert.equal(r.attached, false);
  a.afterMove = undefined;
  assert.equal((await place.undo(r.undo)).restored, 1);
  a.detach = async () => {}; // acknowledged, but still attached
  const stuck = await place.align(a, car, { attach: false });
  assert.equal(stuck.state, 'partial');
  assert.equal(stuck.attached, true);
});

test('ambiguous assignments, self-attachment and invalid tolerances fail before writes', async () => {
  const { place, car, panel, writes } = scene();
  await assert.rejects(place.around([panel('a'), panel('b')], car, ['top', 'top']), /face/);
  await assert.rejects(place.around([panel('a'), panel('a')], car), /part/);
  await assert.rejects(place.around([panel('a'), car], car), /parent/);
  await assert.rejects(place.align(car, car), /parent/);
  await assert.rejects(place.align(panel('a'), car, { face: 'constructor' }), /face/);
  for (const tolM of [-1, Infinity, NaN]) await assert.rejects(place.fit(panel('a'), car, { tolM }), /tolM/);
  assert.deepEqual(writes, []);
});

test('fit compares unrounded errors and does not infer a detached state from a failed read', async () => {
  const { place, car, panel } = scene();
  const a = panel('a');
  a.afterAttach = () => { a.xyz[2] += 0.0504; };
  const r = await place.align(a, car);
  assert.equal(r.state, 'partial');
  a.attachments = async () => ({ ok: false, reason: 'no read' });
  assert.equal((await place.undo(r.undo)).state, 'partial');
  await assert.rejects(place.fit(a, car), /attachment/i);
});

test('single-part readback errors carry an undo token', async () => {
  const { place, car, panel } = scene();
  const a = panel('a'), read = a.pos;
  a.afterAttach = () => { a.pos = async () => { throw Error('missing pose'); }; };
  let token;
  await assert.rejects(place.fit(a, car), err => {
    token = err.undo;
    return /missing pose/.test(err.message) && !!token;
  });
  a.pos = read;
  assert.equal((await place.undo(token)).restored, 1);
});

test('the scale probe, not dispatch, determines the box and whether a fit or undo is verified', async () => {
  const { place, panel, car } = scene();
  const a = panel('a');
  a.scale = async () => ({ settings: { scale: { confirmed: false, read: 1 } } });
  const r = await place.fit(a, car); // 0.5 requested; the panel stayed full size
  assert.equal(r.state, 'partial');
  assert.equal(r.scaleApplied, 1);
  assert.equal(r.measured.overlapM, 0.15);
  a.scale = async () => ({ settings: { scale: { confirmed: null, note: 'no measurement' } } });
  const u = await place.undo(r.undo);
  assert.equal(u.state, 'partial');
  assert.match(u.reason, /scale/);
  const unknown = await place.fit(a, car);
  assert.equal(unknown.state, 'partial');
  assert.match(unknown.reason, /no measurement/);
});

test('a lost scale reply after a change still triggers scale restoration', async () => {
  const { place, panel, car } = scene();
  const a = panel('a'), setter = a.scale;
  a.scale = async n => { a.factor = n; throw Error('lost scale reply'); };
  const r = await place.fit(a, car);
  assert.equal(r.state, 'partial');
  assert.equal(a.factor, 0.5);
  a.scale = setter;
  assert.equal((await place.undo(r.undo)).state, 'verified');
  assert.equal(a.factor, 1);
});

test('round-off at the boundary does not reject the requested pose', async () => {
  const { place, panel, car } = scene();
  const a = panel('a');
  const r = await place.align(a, car, { face: 'left', tolM: 0 });
  assert.equal(r.state, 'verified', r.reason);
  const b = panel('b');
  b.afterAttach = () => { b.xyz[2] += 0.05; };
  const s = await place.align(b, car, { face: 'top', tolM: 0.05 });
  assert.equal(s.state, 'verified', s.reason);
});

test('a fit is read in one frame, so a car that is still dropping does not leave its part behind', async () => {
  const { place, car, panel } = scene(), a = panel('a');
  // After every request the car is lower, and the part on it with it. Asked one after the other they were 0.67 m apart.
  car.drop = () => { car.xyz[2] -= 0.3; if (a.parent) a.xyz[2] -= 0.3; };
  const r = await place.fit(a, car, { face: 'top', scale: 'none' });
  assert.deepEqual([r.state, r.measured.posErrorM], ['verified', 0]);
});

test('a part that takes a frame to follow its new parent is waited for, one that never does is not called fitted', async () => {
  for (const [frames, state] of [[2, 'verified'], [99, 'partial']]) {
    const { place, car, panel } = scene(), a = panel('a'); let left = frames, there;
    a.afterAttach = () => { there = a.xyz; a.xyz = [12, 4, 8]; };
    car.settle = () => { if (!--left) a.xyz = there; };
    assert.equal((await place.fit(a, car, { face: 'top', scale: 'none' })).state, state);
  }
});
