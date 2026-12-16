// Offline only: exercise the CLI with synthetic logs and file signatures, not game captures.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTasks, trialOutcome } from './blind.mjs';

const car = 'car-from-buildings', handshake = 'peds-shake-hands', orbit = 'orbit-camera', paint = 'paint-street-pink';
const sample = { at: '2025-01-01T00:00:00Z', task: car, mode: 'blind', build: 1, auteurCommit: 'fixture',
  agentEnded: 'success', outcome: 'review', check: { pass: true } };
const jsonl = rows => rows.map(row => JSON.stringify(row) + '\n').join('');

function fixture(t, rows) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'trials.jsonl');
  fs.writeFileSync(file, jsonl(rows));
  fs.writeFileSync(path.join(dir, 'still.png'), Buffer.from('89504e470d0a1a0a0000000d', 'hex'));
  fs.writeFileSync(path.join(dir, 'orbit.mp4'), Buffer.concat([Buffer.from('000000206674797069736f6d', 'hex'), Buffer.alloc(80000)]));
  const run = (script, args, error) => {
    const cli = fileURLToPath(new URL(script + '.mjs', import.meta.url));
    const r = spawnSync(process.execPath, [cli, '--file', file, ...args], { encoding: 'utf8' });
    assert.equal(r.status, error ? 1 : 0, r.stderr || r.stdout);
    if (error) assert.match(r.stderr, error);
    return r;
  };
  const list = (...args) => run('review', args).stdout.split('\n').filter(Boolean).map(s => JSON.parse(s));
  const decide = (id, verdict, media, error) => run('review', ['--id', id, '--verdict', verdict, '--note', 'Fixture observation',
    ...(media ? ['--evidence', media] : [])], error);
  const compare = (...args) => {
    const { stdout } = run('compare', args);
    const [header, ...lines] = stdout.trim().split('\n').map(l => l.trim().split(/\s+/));
    return lines.map(cols => Object.fromEntries(header.map((k, i) => [k, cols[i]])));
  };
  return { dir, file, run, list, decide, compare };
}

test('both proxy values need review for all three visual tasks; errors never pass', () => {
  const { tasks, problems } = loadTasks();
  assert.deepEqual(problems, []);
  for (const id of [car, handshake, orbit, paint]) {
    const task = tasks.find(t => t.id === id);
    for (const pass of [false, true])
      assert.equal(trialOutcome(task, { value: { pass } }), id === paint ? (pass ? 'pass' : 'fail') : 'review');
    assert.equal(trialOutcome(task, { ok: false, value: { pass: true } }), 'check-error');
    assert.equal(trialOutcome(task, null), 'unchecked');
    assert.equal(trialOutcome(task, null, true), 'timeout');
    assert.equal(trialOutcome(task, null, true, 'failed to start'), 'launch-error');
  }
});

test('legacy proxy passes stay pending; a partial replay never certifies a blind run', t => {
  const rows = [{ ...sample, outcome: 'pass' }, { ...sample, mode: 'rehearsed' }, { ...sample, task: paint, outcome: 'pass' }];
  const { file, list, compare, decide } = fixture(t, rows);
  const [blind, replay] = list('--task', car);
  assert.notEqual(blind.id, replay.id);
  assert.equal(blind.proxy, true);
  assert.equal(blind.outcome, 'review');
  decide(replay.id, 'partial', 'still.png');
  assert.deepEqual(compare().map(r => [r.task, r.mode, r.pass, r.partial, r.review]), [
    [car, 'blind', '0/1', '0', '1'], [car, 'rehearsed', '0/1', '1', '0'], [paint, 'blind', '1/1', '0', '0'],
  ]);
  decide(blind.id, 'pass', 'still.png', /different trial/);
  decide(replay.id, 'fail', 'still.png');
  assert.equal(list('--all').find(r => r.id === replay.id).outcome, 'fail');
  decide(replay.id, 'review');
  assert.equal(list().length, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), jsonl(rows));
  assert.equal(fs.readFileSync(file + '.reviews.jsonl', 'utf8').trim().split('\n').length, 3);
});

test('a finished orbit can pass on footage; a still cannot establish motion', t => {
  const rows = [{ ...sample, task: orbit, check: { pass: false }, outcome: 'fail' }, { ...sample, task: handshake }];
  const { dir, file, list, decide, compare, run } = fixture(t, rows);
  const [cam, actors] = list();
  for (const r of [cam, actors]) decide(r.id, 'pass', 'still.png', /MP4 clip/);
  decide(cam.id, 'pass', 'orbit.mp4');
  fs.writeFileSync(file, jsonl(rows.toReversed()));
  assert.equal(compare('--task', orbit)[0].pass, '1/1');
  assert.deepEqual(list().map(r => r.id), [actors.id]);
  fs.appendFileSync(path.join(dir, 'orbit.mp4'), 'replacement tail');
  assert.match(run('compare', []).stderr, /Evidence changed/);
  assert.equal(compare('--task', orbit)[0].pass, '0/1');
  fs.unlinkSync(path.join(dir, 'orbit.mp4'));
  assert.equal(compare('--task', orbit)[0].review, '1');
});

test('errors and unchecked trials cannot be promoted; reject invalid evidence and stale IDs', t => {
  const rows = ['unchecked', 'timeout', 'launch-error', 'check-error'].map(outcome => ({ ...sample, outcome }));
  const { dir, file, list, run, decide } = fixture(t, [...rows, { ...sample, agentEnded: 'error' }, sample]);
  const pending = list();
  assert.equal(pending.length, 1);
  const { id } = pending[0];
  decide(id, 'pass', undefined, /--evidence/);
  decide(id, 'pass', '../still.png', /--evidence/);
  fs.writeFileSync(path.join(dir, 'invalid.png'), 'not a screenshot');
  decide(id, 'pass', 'invalid.png', /signature/);
  run('review', ['--id', id, '--verdict', 'pass', '--note', ' ', '--evidence', 'still.png'], /--note/);
  fs.writeFileSync(file, jsonl([{ ...sample, build: 2 }]));
  decide(id, 'pass', 'still.png', /one reviewable trial/);
  assert.ok(!fs.existsSync(file + '.reviews.jsonl'));
});

test('legacy negative cleanup readbacks cannot be promoted by an otherwise successful proxy', t => {
  const { list, compare } = fixture(t, [
    { ...sample, outcome: 'fail', cleanupError: 'retained camera' },
    { ...sample, outcome: 'review', cleanup: { deleted: 1, failed: 1 } },
    { ...sample, task: paint, outcome: 'pass', cleanup: { restored: 2, failed: 1 } },
  ]);
  assert.deepEqual(list('--all'), []);
  assert.deepEqual(compare().map(r => [r.pass, r.review]), [['0/2', '0'], ['0/1', '0']]);
});

test('recorded evidence is bound before the decision: cannot swap takes or bless changed bytes', async t => {
  const { fingerprint } = await import('./record.mjs');
  const { file, dir, list, decide, compare } = fixture(t, []);
  const recording = { name: 'still.png', sha256: fingerprint(file, 'still.png', 'image-or-clip') };
  fs.writeFileSync(file, jsonl([{ ...sample, recording }, { ...sample, recording: { error: 'stale frame' } }]));
  const [pending] = list();
  assert.equal(compare()[0].captureErr, '1');
  assert.equal(pending.recording.name, 'still.png');
  assert.equal(list().length, 1);
  decide(pending.id, 'pass', 'orbit.mp4', /recorded for this trial/);
  decide(pending.id, 'pass');
  assert.equal(compare()[0].pass, '1/2');
  fs.appendFileSync(path.join(dir, 'still.png'), 'changed');
  assert.match(list()[0].problem, /Recorded evidence changed/);
  decide(pending.id, 'pass', 'still.png', /Recorded evidence changed/);
  assert.equal(compare()[0].pass, '0/2');
});
