import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { audit as inspect, template, manifest as load } from '../transfer.mjs';

const cli = fileURLToPath(new URL('../transfer.mjs', import.meta.url));
function invoke(status, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 300000 });
  assert.ifError(r.error);
  assert.equal(r.status, status, r.stderr + r.stdout);
  return status === 1 && !r.stdout ? r.stderr : args.includes('--prompt') ? r.stdout.trim() : JSON.parse(r.stdout);
}

test('discovery via actual MCP stdio only, and the blind export gives no rubric or commands', () => {
  const report = invoke(0, '--dry');
  const template = invoke(0, '--template');
  assert.equal(report.mode, 'discovery-only');
  assert.equal(report.gameRequests, 0);
  assert.equal(report.liveTrials, 0);
  assert.equal(report.cases.length, 10);
  assert.equal(report.manifest, template.manifest);
  assert.equal(template.trials.length, 20);
  assert.deepEqual(report.noScenePath, report.cases.filter(c => !c.paths.length).map(c => c.id));
  assert.ok(report.cases.some(c => c.alsoInHelp.length && c.paths.some(p => p.verify.length)));
  assert.ok(report.cases.every(c => c.plan === null || c.plan.executed === false));
  const tasks = JSON.parse(fs.readFileSync(new URL('../transfer-cases.json', import.meta.url))).tasks;
  assert.equal(invoke(0, '--prompt', tasks[0].id), tasks[0].prompt);
  assert.match(invoke(1, '--prompt', 'missing'), /Unknown task/);
});

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'auteur-transfer-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'packet.json'), manifest = join(dir, 'tasks.json');
  const task = { id: 'local', family: 'staging', media: 'clip', prompt: 'Keep both in view then turn the camera.',
    criteria: ['Both subjects visible.', 'View turns.'] };
  const write = data => fs.writeFileSync(manifest, JSON.stringify(data));
  write({ version: 1, repeats: 2, tasks: [task] });
  const packet = { ...template(load(manifest)), build: 'fixture', commit: 'a'.repeat(40), model: 'test' };
  const audit = (status = 3, cli = false) => {
    fs.writeFileSync(file, JSON.stringify(packet));
    if (cli) return invoke(status, '--audit', file, '--manifest', manifest);
    const result = inspect(load(manifest), file);
    assert.equal(result.stopForCleanup ? 1 : result.reviewedPasses === result.planned ? 0 : 3, status);
    return result;
  };
  // Signature-only, not a decodable movie. No assertion here represents game proof.
  function capture(name, startMs) {
    const clip = name.endsWith('.mp4');
    const data = Buffer.concat([Buffer.from(clip ? '000000186674797069736f6d' : '89504e470d0a1a0a0000000d', 'hex'), Buffer.from(name)]);
    fs.writeFileSync(join(dir, name), data);
    return { name, startMs, sha256: createHash('sha256').update(data).digest('hex'),
      ...(clip && { endMs: startMs + 50, frames: 3 }) };
  }
  const idle = { jobs: [], camera: { active: false, leaseHeld: false, rendering: false, ownedCamCount: 0 }, tracked: { cast: [] } };
  function complete(take) {
    return { task: task.id, take, source: 'game', outcome: 'completed', session: 'actor-' + take, fresh: true,
      interventions: 0, elapsedMs: 2000, gameRequests: 12, claimed: true, before: idle, after: structuredClone(idle),
      cleanup: { ok: true, errors: [], remaining: [] },
      observations: [{ method: 'cam.status', source: 'game', clockMs: 150, value: { active: true } },
        { method: 'Entity.pos', source: 'game', clockMs: 152, value: { pos: [0,0,1] } }],
      media: { before: capture(take + '-before.png', 100), effect: capture(take + '.mp4', 130), after: capture(take + '-after.png', 200) },
      review: null };
  }
  const decide = digest => ({ digest, reviewer: 'second-session', restored: true, restorationNote: 'Test only', criteria: task.criteria.map((criterion, observation) =>
    ({ criterion, observation, verdict: 'pass', note: 'Fixture review only' })) });
  return { dir, packet, task, write, audit, complete, decide };
}

test('held-out manifest is data only; no embedded scripts, duplicate prompts or mixed cohorts', t => {
  const { task, write, audit } = fixture(t);
  write({ version: 1, repeats: 1, tasks: [{ ...task, check: 'return true' }] });
  assert.throws(() => audit(1), /Invalid task/);
  write({ version: 1, repeats: 1, tasks: [task, { ...task, id: 'duplicate' }] });
  assert.throws(() => audit(1), /Duplicate task/);
  write({ version: 1, repeats: 1, tasks: [task] });
  assert.throws(() => audit(1), /manifest mismatch/);
});

test('missing takes stay in denominator, proxies never pass, human misses and false claims count', t => {
  const { packet, audit, complete, decide } = fixture(t);
  const a = complete(1);
  packet.trials = [a];
  const pending = audit(3, true);
  assert.equal(pending.planned, 2);
  assert.deepEqual(pending.rows.map(r => r.state), ['pending-review', 'missing']);
  assert.equal(pending.reviewedPasses, 0);
  a.review = decide(pending.rows[0].digest);
  assert.equal(audit().reviewedPasses, 1);
  const b = complete(2);
  packet.trials.push(b);
  b.review = decide(audit().rows[1].digest);
  assert.equal(audit(0, true).reviewedPasses, 2);
  b.review.criteria[1].verdict = 'partial';
  const review = audit();
  assert.equal(review.falseClaims, 1);
  assert.deepEqual(review.families, [{ family: 'staging', planned: 2, reviewedPasses: 1 }]);
  assert.equal(review.rows[1].state, 'reviewed-miss');
  packet.trials.push(b);
  assert.throws(() => audit(1), /Duplicate or unknown/);
});

test('stale reviews, missing checks, helper failures and synthetic readbacks stay inconclusive', t => {
  const { packet, audit, complete, decide } = fixture(t);
  const a = packet.trials[0] = complete(1);
  a.review = decide(audit().rows[0].digest);
  for (const edit of [
    r => { r.elapsedMs++; }, r => { r.review.reviewer = r.session; }, r => { r.review.criteria.pop(); },
    r => { r.review.criteria[0].observation = 20; }, r => { r.review.criteria[0].criterion = 'Different goal'; }, r => { r.media.effect.frames = 1; },
    r => { r.source = 'simulator'; }, r => { r.interventions++; }, r => { r.fresh = false; },
    r => { r.media.effect.endMs = r.media.after.startMs; }, r => { r.observations[0].source = 'provided'; },
    r => { r.observations[0].value.ok = false; }, r => { r.observations[0].method = r.observations[1].method; },
    r => { r.media.effect.name = '../1.mp4'; }, r => { r.media.effect.error = 'helper lost'; },
  ]) {
    const row = packet.trials[0] = structuredClone(a);
    edit(row);
    const result = audit().rows[0];
    assert.equal(result.state, 'inconclusive', String(edit));
    if (row.elapsedMs === a.elapsedMs && JSON.stringify(row.review) === JSON.stringify(a.review))
      assert.equal(result.digest, undefined, String(edit));
  }
});

test('no review can override a busy scene, changed baseline, failed take or cleanup error', t => {
  const { packet, audit, complete, decide } = fixture(t);
  const a = packet.trials[0] = complete(1);
  a.review = decide(audit().rows[0].digest);
  for (const edit of [
    r => { r.after.camera.leaseHeld = true; }, r => { r.after.tracked.cast.push(7); },
    r => { r.before.jobs.push('busy'); }, r => { r.cleanup.errors.push('restore failed'); },
    r => { r.cleanup.remaining.push(7); }, r => { delete r.cleanup; }, r => { r.review.restored = false; },
  ]) {
    edit(packet.trials[0] = structuredClone(a));
    const r = audit(1);
    assert.ok(r.stopForCleanup);
    assert.equal(r.rows[0].state, 'cleanup-unconfirmed');
  }
  packet.trials[0] = { ...a, outcome: 'timeout' };
  assert.equal(audit().rows[0].state, 'failed-run');
});

test('duplicate sessions, copied or changed footage and stale cohort decisions fail closed', t => {
  const { packet, audit, complete, decide, dir } = fixture(t);
  const a = packet.trials[0] = complete(1), b = packet.trials[1] = complete(2);
  const rows = audit().rows;
  a.review = decide(rows[0].digest); b.review = decide(rows[1].digest);
  packet.build = 'other';
  assert.equal(audit().reviewedPasses, 0);
  packet.build = 'fixture';
  packet.trials[1] = { ...b, session: a.session };
  assert.equal(audit().reviewedPasses, 0);
  packet.trials[1] = { ...b, media: { ...b.media, effect: a.media.effect } };
  assert.equal(audit().reviewedPasses, 0);
  packet.trials[1] = b;
  fs.appendFileSync(join(dir, a.media.effect.name), 'modified');
  assert.match(audit().rows[0].reason, /Changed effect/);
});
