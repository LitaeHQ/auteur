import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '../../mcp/lang/modules/placement.mjs';

const RAD = Math.PI / 180;
const turn = ([x, y, z], d) => [x * Math.cos(d * RAD) - y * Math.sin(d * RAD),
  x * Math.sin(d * RAD) + y * Math.cos(d * RAD), z];
const plus = (a, b) => a.map((n, i) => n + b[i]);

function assembly(simulator = false) {
  const calls = [], writes = [], s = { controller: {}, h: { simulator } };
  function piece(handle) {
    return {
      handle, xyz: [0, 0, 8], angle: 0, parent: null, active: true,
      async pos() { return [...this.xyz]; },
      async exists() { return this.active; },
      async attachments() { return { value: { attached: !!this.parent, parent: this.parent?.id || this.parent?.handle || '' } }; },
      async attachTo(parent, { offset, rot }) {
        writes.push(['attach', handle]);
        this.parent = parent; this.local = [...offset]; this.yaw = rot[2]; this.follow();
        return { attached: true, toParent: true };
      },
      follow() {
        this.xyz = plus(this.parent.xyz, turn(this.local, this.parent.angle));
        this.angle = this.parent.angle + this.yaw;
      },
      async detach() { writes.push(['detach', handle]); this.parent = null; },
    };
  }
  const car = Object.assign(piece('0x123:0x5'), { id: 'veh:3', xyz: [4, 1, 0] });
  const a = piece('a'), b = piece('b');
  function io(name, e, arg) {
    switch (name) {
      case 'GET_ENTITY_ROTATION': return [0, 0, simulator ? e.angle : e.angle * RAD];
      case 'DOES_ENTITY_EXIST': return e.active;
      case 'GET_ENTITY_COORDS': return [...e.xyz];
      case 'IS_ENTITY_ATTACHED': return !!e.parent;
      case 'GET_ENTITY_ATTACHED_TO': return e.parent && { handle: e.parent.handle };
      case 'GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS': return turn(arg.map((n, i) => n - e.xyz[i]), -e.angle);
      case 'SET_ENTITY_ROTATION': writes.push(['turn', e.handle]); e.angle = arg[2] / RAD; return;
      case 'SET_ENTITY_COORDS_NO_OFFSET': writes.push(['move', e.handle]); e.xyz = [...arg]; e.onMove?.(); return;
      default: throw Error('unexpected ' + name);
    }
  }
  const { globals: { place } } = install({
    s, GtaError: Error, handleOf: e => e.handle,
    round: (x, n) => Number(x.toFixed(n)), vec: v => v, call1: io,
    sleep: async () => {},
    async calls(rows) { calls.push(rows); return rows.map(({ name, args }) => io(name, ...args)); },
    globals: {
      entity: h => { assert.ok(h === car.id || h === car.handle); return car; },
      spatial: { modelBox: () => ({ min: [-1, -1, -1], max: [1, 1, 1] }) },
    },
  });
  const build = () => place.around({ front: a, left: b }, car, 'shell', { scale: 'none' });
  return { place, a, b, car, s, calls, writes, build };
}

test('recheck a turned, moving assembly in one frame without making more changes or consuming undo', async () => {
  for (const simulator of [false, true]) {
    const { place, a, b, car, calls, writes, build } = assembly(simulator);
    const r = await build(); calls.length = 0;
    assert.equal(r.ok, true, r.problems.join('; ')); // attachment parent is the ledger id, not the raw handle
    const before = writes.length;
    car.xyz = [-43, 320, 3]; car.angle = 155; a.follow(); b.follow();
    const moved = await place.recheck(r.undo);
    assert.equal(moved.ok, true, moved.problems.join('; '));
    assert.equal(moved.placed.left.measured.posErrorM, 0);
    assert.equal(calls.length, 1);
    assert.equal(writes.length, before);
    a.parent = null;
    b.xyz = plus(b.xyz, turn([-0.15, 0, 0], car.angle)); b.angle -= 4;
    const broken = await place.recheck(r.undo);
    assert.equal(broken.state, 'partial');
    assert.equal(broken.placed.front.attached, false);
    // Rotating the 2 m cube 4° adds ~0.067 m of reach to the displaced face.
    assert.equal(broken.placed.left.measured.posErrorM, 0.15);
    assert.equal(broken.placed.left.measured.gapM, 0.083);
    assert.equal(broken.placed.left.measured.rotErrDeg, 4);
    assert.equal(broken.problems.length, 2);
    assert.equal(calls.length, 2);
    assert.equal(writes.length, before);
    assert.equal((await place.undo(r.undo)).ok, true);
    await assert.rejects(place.recheck(r.undo), /no token/);
  }
});

test('read-only recheck rejects nonexistent, reparented and invalid measurements', async () => {
  const { place, a, b, car, build } = assembly();
  const r = await build();
  a.parent = { handle: 'other' }; b.active = false;
  const bad = await place.recheck(r.undo);
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join(' '), /other/);
  assert.match(bad.problems.join(' '), /exist|gone/);
  b.active = true; b.xyz[0] = NaN;
  assert.equal((await place.recheck(r.undo)).placed.left.ok, false);
  car.active = false;
  assert.equal((await place.recheck(r.undo)).state, 'partial');
});

test('a later restore can disturb an earlier one; retry only the unconfirmed part', async () => {
  const { place, a, b, writes, build } = assembly();
  const r = await build();
  a.onMove = () => { b.xyz[0] = 4; };
  const failed = await place.undo(r.undo);
  assert.equal(failed.ok, false);
  assert.equal(failed.restored, 1);
  assert.equal(failed.undo, r.undo);
  const from = writes.length;
  const retry = await place.undo(failed.undo);
  assert.equal(retry.ok, true);
  assert.equal(retry.restored, 2);
  assert.equal(retry.undo, null);
  assert.deepEqual(writes.slice(from).map(w => w[1]), ['b', 'b', 'b']);
});

test('a shared host never borrows tokens from another active script', async () => {
  const { place, a, car, s, writes } = assembly();
  const r = await place.align(a, car);
  const first = s.controller;
  s.controller = {};
  await assert.rejects(place.undo(r.undo), /no token/);
  await assert.rejects(place.recheck(r.undo), /no token/);
  assert.equal(writes.length, 1);
  s.controller = first;
  assert.equal((await place.undo(r.undo)).ok, true);
});

test('a single fit can be rechecked; concurrent undo cannot race that read', async () => {
  const { place, a, car, calls, writes } = assembly();
  const r = await place.align(a, car, { face: 'right', attach: false }); calls.length = 0;
  const first = place.recheck(r.undo);
  await assert.rejects(place.undo(r.undo), /already in use/);
  const again = await first;
  assert.equal(again.ok, true, again.problems.join('; '));
  assert.equal(again.placed.right.attached, false);
  assert.equal(again.visualConfirmed, null);
  assert.equal(again.scaleEvidence, 'original placement only');
  assert.equal(calls.length, 1);
  const n = writes.length;
  car.xyz[1] += 1;
  assert.equal((await place.recheck(r.undo)).ok, false);
  assert.equal(writes.length, n);
  assert.equal((await place.undo(r.undo)).ok, true);
});

test('a recheck retains faces that never fitted, without inventing a measurement', async () => {
  const { place, a, b, car } = assembly();
  const r = await place.around({ front: a, left: { entity: b, scale: -1 } }, car, 'shell', { scale: 'none' });
  assert.equal(r.ok, false);
  const check = await place.recheck(r.undo);
  assert.equal(check.ok, false);
  assert.equal(check.placed.front.ok, true);
  assert.equal(check.placed.left.moved, false);
  assert.match(check.placed.left.error, /scale/);
  assert.equal((await place.undo(r.undo)).restored, 1);
  await assert.rejects(place.around([], car), /at least one/);
});

test('do not detach an already-mounted child whose original mount cannot be reconstructed', async () => {
  const { place, a, car, writes } = assembly();
  a.parent = car;
  await assert.rejects(place.align(a, car), /offset is unknown/);
  await assert.rejects(place.snap(a, [0, 0, 0]), /offset is unknown/);
  assert.deepEqual(writes, []);
});
