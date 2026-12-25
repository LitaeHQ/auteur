// Which jobs stand in the way of a stage-motion take: one that runs, or a list that cannot be read. The game keeps ended
// jobs in its list and has no way to clear it, so a take that wanted an empty list would never start again in a session.
import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '../../mcp/lang/modules/stage_motion.mjs';

const player = '0xAA:0xA';
const spec = { origin: [10, 0, 2], props: { panel: { model: 'mint_am_junction_box', offset: [0, 0, 0], radiusM: 1 } }, beats: [{ poses: { panel: { offset: [2, 0, 0] } } }] };

// Answers only what comes before the first spawn; the ledger is the operation right after the look at the jobs.
async function take(list) {
  const ops = [], h = { protocol: 4, pid: 42, game_build: 1794606036, instance: 'one', simulator: true, player };
  const { motionTake } = install({
    GtaError: Error, Entity: class { constructor(handle) { this.handle = handle; } }, E: { bridge: { hello: h, connect: async () => {} } }, s: { h, player }, globals: {}, sleep: async () => {},
    req: async op => {
      ops.push(op);
      if (op === 'camera.status') return { ok: true, state: 'verified', value: { active: false, exists: false, rendering: false, leaseHeld: false, ownedCamCount: 0 } };
      if (op === 'job.list') return list;
      throw new Error('stop here: ' + op);
    },
  }).globals.stage;
  const r = await motionTake(spec, { confirmClearStage: true });
  assert.equal(r.ok, false);
  assert.equal(ops.includes('spawn.many'), false);
  return { reason: String(r.reason), passed: ops.includes('ledger.list') };
}

test('jobs that have ended do not stop a take', async () => {
  for (const state of ['done', 'fired', 'timed_out', 'stopped', 'failed', 'replaced'])
    assert.equal((await take({ jobs: [{ name: 'old', state }] })).passed, true, state);
  assert.equal((await take({ jobs: [] })).passed, true);
});

test('a running job, also among ended ones, and a list that cannot be read do', async () => {
  for (const list of [{ jobs: [{ name: 'a', state: 'running' }] }, { jobs: [{ name: 'old', state: 'done' }, { name: 'a', state: 'running' }] }, { jobs: [{ name: 'a' }] }, { jobs: [null] }, { jobs: [{ name: 'a', state: '' }] }, {}, null]) {
    const r = await take(list);
    assert.equal(r.passed, false, JSON.stringify(list));
    assert.match(r.reason, /other jobs are active or unreadable/);
    assert.equal(/: a \(/.test(r.reason), JSON.stringify(list).includes('running'), 'it names the job that runs: ' + r.reason);
  }
});
