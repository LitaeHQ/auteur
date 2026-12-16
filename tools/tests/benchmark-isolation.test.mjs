import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTasks, withBaseline, trialOutcome } from '../bench/blind.mjs';
import { assertIdle, finishTrial } from '../bench/trial-state.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const execute = (code, env) => new AsyncFunction(...Object.keys(env), code)(...Object.values(env));
const reference = id => fs.readFileSync(new URL('../bench/rehearsed/' + id + '.js', import.meta.url), 'utf8');
const task = id => loadTasks().tasks.find(t => t.id === id);
const ok = value => ({ ok: true, state: 'verified', value });
const free = { leaseHeld: false, active: false, rendering: false, ownedCamCount: 0 };
const env = () => ({
  game: { jobs: async () => [] },
  cam: { status: async () => ok(free) },
});
const script = e => async code => ok(await execute(code, e));

test('guard the whole session; never stop unrelated jobs, not even after a failed cleanup', async () => {
  const e = env();
  await assertIdle(script(e));
  let stops = 0;
  e.game.stopJob = async () => { stops++; };
  e.game.jobs = async () => [{ name: 'other', state: 'running' }];
  await assert.rejects(assertIdle(script(e)), /other/);
  e.spawn = { recent: async () => [] };
  for (const id of ['peds-shake-hands', 'orbit-camera']) {
    const { cleanupError } = await finishTrial(script(e), withBaseline(task(id).cleanup, []));
    assert.match(cleanupError, /other/);
  }
  assert.equal(stops, 0);
  e.game.jobs = async () => [];
  e.cam.status = async () => ok({ ...free, leaseHeld: true });
  await assert.rejects(assertIdle(script(e)), /idle/);
  e.cam.status = async () => ({ ok: false });
  await assert.rejects(assertIdle(script(e)), /cannot check camera lease/);
});

test('failed restores, exceptions or an unconfirmed readback defeat an otherwise passing check', async () => {
  const run = script(env());
  for (const code of ['return {failed: 2}', 'return false', 'return {ok:false}', 'return {pass:false}', 'throw Error("broken")', 'return null']) {
    const result = await finishTrial(run, code);
    assert.ok(result.cleanupError, code);
    assert.equal(trialOutcome({}, { value: { pass: true } }, false, null, result), 'cleanup-error');
  }
  const done = await finishTrial(run, 'return {failed: 0, restored: 2}');
  assert.equal(done.cleanupError, null);
});

test('cleanup skips baseline handles and verifies each trial deletion rather than counting attempts', async () => {
  const e = env();
  const attempted = [];
  const spawned = ['mine', 'stuck', 'gone', 'ok', 'throws'].map(handle => ({
    handle,
    exists: async () => handle !== 'gone' && !(handle === 'ok' && attempted.includes(handle)),
    delete: async () => {
      attempted.push(handle);
      if (handle === 'throws') throw Error('failed delete');
      return { deleted: true };
    },
  }));
  e.spawn = { recent: async () => spawned };
  for (const id of ['car-from-buildings', 'peds-shake-hands']) {
    attempted.length = 0;
    const r = await finishTrial(script(e), withBaseline(task(id).cleanup, ['mine']));
    assert.deepEqual(attempted, ['stuck', 'ok', 'throws']);
    assert.equal(r.cleanup.value.deleted, 1);
    assert.equal(r.cleanup.value.failed, 2);
    assert.match(r.cleanupError, /failure/);
  }
});

test('orbit rehearsal releases only its own camera on success or exception', async () => {
  const e = { ...env(), me: {}, sleep: async () => {} };
  let releases = 0, views = 0;
  e.cam.acquire = async () => ok({ acquired: true });
  e.cam.release = async () => { releases++; return ok({ released: true }); };
  e.cam.lookAt = async () => { views++; return ok({}); };
  const run = () => execute(reference('orbit-camera'), e);
  assert.equal((await run()).orbit, '360 deg');
  assert.equal(views, 121);
  e.cam.lookAt = async () => ({ ok: false, reason: 'cut refused' });
  await assert.rejects(run(), /cut refused/);
  e.cam.acquire = async () => ({ ok: false, reason: 'busy' });
  await assert.rejects(run(), /busy/);
  assert.equal(releases, 2);
});

test('handshake rehearsal requires one indexed role pair and verified playback, cast and release', async () => {
  const sites = [{ missing: ['a'] }, { missing: ['b'] }];
  let made = 0;
  const e = {
    spawn: { ped: async () => ({ handle: ++made, pos: async () => [0, 0, 0] }) },
    anim: {
      resolve: async () => ({ animscene: { sceneHash: '0xABC12345' } }),
      scene: {
        planCast: async scene => { assert.equal(scene, '0xABC12345'); return { sites }; },
        play: async (scene, { roles, checkCast, wait }) => {
          assert.deepEqual(Object.keys(roles), ['guest', 'host']);
          assert.equal(checkCast, true);
          assert.equal(wait, 'end');
          return { state: 'completed', cast: { state: 'verified' }, released: true };
        },
      },
    },
  };
  const run = () => execute(reference('peds-shake-hands'), e);
  await assert.rejects(run(), /two direct roles/);
  assert.equal(made, 0);
  sites.push({ missing: ['guest', 'host'] });
  assert.equal((await run()).released, true);
  e.anim.scene.play = async () => ({ state: 'completed', cast: { state: 'verified' }, released: false });
  await assert.rejects(run(), /unconfirmed/);
});
