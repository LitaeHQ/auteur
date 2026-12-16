import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../../mcp/lang/engine.mjs';
import { install, checks } from '../../mcp/lang/modules/correct.mjs';

// The garage envelope reports ok:true for dispatched and partial as well as verified.
function fixture() {
  const intent = install({ globals: {}, GtaError: Error }).globals.intent;
  let takenMs = 0;
  const car = {
    handle: '0x1:0x2',
    look: { vehicle: 'veh:1', kit: null, slots: { primary: 'red', tint: 'normal' },
      parts: ['roof', 'door'], partsSource: 'engine', unread: [] },
    snapshot() {
      return { ok: true, state: 'verified', warnings: [], value: {
        slots: 2, parts: 2, snapshot: { ...this.look, takenMs: ++takenMs },
      }, ...this.read };
    },
    restore(look) {
      this.writes++;
      if (!this.stuck) this.look = { ...look, parts: [...look.parts].reverse() };
      return { ok: true, state: 'verified', value: { took: 0, missed: 0, unknown: 0 }, ...this.write };
    },
    writes: 0,
  };
  return { intent, car, j: intent.journal() };
}

test('do not authorize edits from an unverified, incomplete or unread vehicle baseline', async () => {
  for (const patch of [
    { state: 'partial' }, { state: 'dispatched' }, { state: undefined },
    { warnings: ['incomplete list'] }, { value: {} },
    { value: { snapshot: { slots: {}, parts: [] } } },
  ]) {
    const { car, j } = fixture();
    car.read = patch;
    await assert.rejects(j.vehicle(car), /could not be read/);
    assert.deepEqual(j.entries(), []);
    assert.equal(car.writes, 0);
  }
  for (const patch of [
    { unread: ['primary'] }, { slots: { primary: 'unknown', tint: 'normal' } },
    { slots: { tint: 'normal' } }, { partsSource: '' }, { partsSource: 'native' },
  ]) {
    const { car, j } = fixture();
    Object.assign(car.look, patch);
    await assert.rejects(j.vehicle(car), /could not be read/);
    assert.deepEqual(j.entries(), []);
  }
});

test('vehicle restore requires a verified answer and an independent final read of slots, parts and kit', async () => {
  const { car, j, intent } = fixture();
  await j.vehicle(car);
  car.look.slots.primary = 'pink'; // a getter can return a mutable reference
  for (const write of [{ state: 'partial' }, { state: 'dispatched' }, { state: undefined },
    { value: { missed: 1 } }, { value: { unknown: 1 } }]) {
    car.write = write;
    const r = await intent.undo(j.token);
    assert.equal(r.ok, false);
    assert.deepEqual(r.undone, []);
    assert.equal(j.entries().length, 1);
  }
  car.write = {};
  car.stuck = true;
  for (const change of [{ slots: { primary: 'pink', tint: 'normal' } }, { parts: ['roof', 'boot'] }, { kit: 'other' }]) {
    const last = car.look;
    car.look = { ...last, ...change };
    const r = await intent.undo(j.token);
    assert.equal(r.ok, false);
    assert.match(r.failed[0], /not confirmed/);
    assert.deepEqual(r.checked, []);
    car.look = last;
  }
  car.stuck = false;
  car.read = { state: 'partial' };
  assert.equal((await intent.undo(j.token)).ok, false);
  car.read = {};
  const ok = await intent.undo(j.token);
  assert.equal(ok.ok, true, ok.failed.join('; '));
  assert.equal(ok.checked.length, 1);
  assert.equal(car.look.slots.primary, 'red');
  assert.equal(j.closed, true);
});

test('a later callback breaking an already verified vehicle restore leaves only that vehicle retryable', async () => {
  const { car, j, intent } = fixture();
  let called = 0;
  j.add('older change', () => { called++; car.look.slots.primary = 'pink'; });
  await j.vehicle(car);
  const failed = await intent.undo(j.token);
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.undone, ['older change']);
  assert.equal((await intent.undo(j.token)).ok, true);
  assert.equal(car.look.slots.primary, 'red');
  assert.equal(called, 1);
});

test('custom restores with an explicit unverified state stay open; plain callbacks still work', async () => {
  const { j, intent } = fixture();
  j.add('plain', () => {});
  j.add('ack', () => ({ ok: true }));
  let state;
  j.add('wrapped', () => ({ ok: true, state }));
  for (state of ['dispatched', 'partial', 'queued', 'unknown', null]) {
    const r = await intent.undo(j.token);
    assert.equal(r.ok, false);
    assert.equal(r.failed.length, 1);
    assert.deepEqual(j.entries(), ['wrapped']);
  }
  state = 'verified';
  const ok = await intent.undo(j.token);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.checked, []); // not independently checked by Auteur
  assert.deepEqual(ok.undone, ['wrapped']);
});

test('embedded vehicle verifier still works through the real language entry point without the game', async () => {
  const engine = new Engine();
  engine.hello = async () => ({ pid: 1, instance: 'fixture', game_build: 123 });
  const result = await engine.run(checks.find(x => x.name.includes('journal.vehicle')).code);
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.calls, 0);
  assert.equal(result.value, true);
});
