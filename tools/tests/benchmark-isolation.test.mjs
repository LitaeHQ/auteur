import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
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

test('no deletion from a ledger difference, guessed setup claims or missing receipts', async () => {
  const e = env();
  const attempted = [];
  const spawned = ['before', 'other'].map(handle => ({
    handle,
    exists: async () => true,
    delete: async () => { attempted.push(handle); return { deleted: true }; },
  }));
  e.spawn = { recent: async () => spawned };
  for (const id of ['car-from-buildings', 'peds-shake-hands']) {
    const r = await finishTrial(script(e), withBaseline(task(id).cleanup, ['before'], { owned: ['other'] }));
    assert.deepEqual(attempted, []);
    assert.equal(r.cleanup.value.deleted, 0);
    assert.ok(r.cleanupError);
  }
});

function fixtureRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-scope-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(new URL('../bench/', import.meta.url), path.join(root, 'tools/bench'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tools/mcp-call.mjs'), "throw Error('must not connect');");
  return root;
}

test('external trials without trusted receipts or complete paint snapshots stop before connecting', t => {
  const cli = path.join(fixtureRoot(t), 'tools/bench/blind.mjs');
  for (const id of ['car-from-buildings', 'peds-shake-hands', 'paint-street-pink']) {
    for (const args of [['--task', id, '--mode', 'rehearsed'], ['--check-only', id, '--setup', 'return true', '--cleanup']]) {
      const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, id === 'paint-street-pink' ? /truncate the paint baseline/ : /trusted spawn receipts/);
    }
  }
});

// Run the actual reference programs, task JSON and CLI, not a reconstruction of cleanup.
// A second client spawns while the trial is running. It shares the ledger and owner.
function fixture() {
  const entities = new Map(), attempts = [];
  let instance = 'original';
  function make(n, kind = 'object') {
    const handle = '0x1:0x' + n.toString(16);
    let exists = true, reads = 0;
    const e = {
      handle, kind, pos: async () => [0, 0, 0], exists: async () => exists,
      inspect: async () => {
        reads++;
        if (process.env.SCENARIO === 'reload' && n === 3 && reads === 2) instance = 'new session';
        const replaced = process.env.SCENARIO === 'reused' && n === 3 && reads > 1;
        return ok({ handle, kind, exists, model: '0x123', owner: 'auteur', source: 'direct_spawn',
          id: (kind === 'ped' ? 'ped:' : 'obj:') + (replaced ? 100 : n) });
      },
      delete: async () => {
        attempts.push(n);
        if (process.env.SCENARIO === 'errors' && n === 3) throw Error('failed delete');
        if (process.env.SCENARIO === 'reconnect' && n === 3) instance = 'new session';
        if (process.env.SCENARIO !== 'errors' || n !== 4) exists = false;
        return { deleted: true, state: 'verified' };
      },
    };
    entities.set(handle, e);
    return e;
  }
  make(1);
  function create(kind) {
    if (entities.size === 1) make(2, kind); // foreign client, after baseline
    return make(entities.size + 1, kind);
  }
  process.on('exit', () => fs.writeFileSync('attempts.json', JSON.stringify(attempts)));
  return {
    ...env(), me: { pos: async () => [0, 0, 0] },
    game: { jobs: async () => [], status: async () => ({ build: 1, instance, protocol: 4, simulator: false }) },
    entity: async handle => entities.get(handle),
    spawn: { recent: async () => [...entities.values()], model: async () => create('object'), ped: async () => create('ped') },
    anim: {
      resolve: async () => ({ animscene: { hash: '0xabc' } }),
      scene: {
        planCast: async () => ({ sites: [{ missing: ['a', 'b'] }] }),
        play: async () => { throw Error('interrupted handshake'); },
      },
    },
  };
}

test('rehearsed CLI counts and deletes only verified trial IDs; stale, incomplete and interrupted runs fail closed', t => {
  const root = fixtureRoot(t);
  fs.mkdirSync(path.join(root, 'mcp/lang'), { recursive: true });
  fs.writeFileSync(path.join(root, 'mcp/lang/host.mjs'), `
    import fs from 'node:fs';
    const ok = ${ok}, free = ${JSON.stringify(free)}, env = ${env};
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const execute = ${execute}, e = (${fixture})();
    export class LanguageHost {
      async run(code) { return ok(await execute(code, e)); }
    }
  `);
  const run = (scenario, id = 'car-from-buildings') => {
    const r = spawnSync(process.execPath, ['tools/bench/rehearsed/run.mjs', id], {
      cwd: root, encoding: 'utf8', env: { ...process.env, SCENARIO: scenario },
    });
    assert.equal(r.status, scenario === 'ok' ? 0 : 1, r.stderr + r.stdout);
    return { ...JSON.parse(r.stdout), attempts: JSON.parse(fs.readFileSync(path.join(root, 'attempts.json'))) };
  };
  const clean = run('ok');
  assert.equal(clean.check.count, 6);
  assert.equal(clean.cleanup.deleted, 6);
  assert.deepEqual(clean.attempts, [3, 4, 5, 6, 7, 8]);
  const stale = run('reused');
  assert.equal(stale.outcome, 'cleanup-error');
  assert.deepEqual(stale.attempts, [4, 5, 6, 7, 8]);
  const errors = run('errors');
  assert.equal(errors.cleanup.deleted, 4);
  assert.equal(errors.cleanup.failed, 2);
  assert.equal(errors.outcome, 'cleanup-error');
  const reload = run('reload');
  assert.match(reload.cleanupError, /session changed/);
  assert.deepEqual(reload.attempts, []);
  const reconnect = run('reconnect');
  assert.match(reconnect.cleanupError, /session changed/);
  assert.deepEqual(reconnect.attempts, [3]);
  const interrupted = run('interrupted', 'peds-shake-hands');
  assert.equal(interrupted.outcome, 'fail');
  assert.deepEqual(interrupted.attempts, [3, 4]);
  assert.equal(interrupted.cleanupError, null);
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
