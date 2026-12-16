import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { acceptanceOutcome, hasEvidence } from '../acceptance/evidence.mjs';

const all = Array.from({ length: 7 }, (_, i) => ({ stage: i + 1, pass: true }));
test('even a clean mechanical run still needs visual review', () => {
  assert.equal(acceptanceOutcome(all), 'pending_visual_review');
  assert.equal(acceptanceOutcome(all.slice(0, -1)), 'incomplete');
  assert.equal(acceptanceOutcome([{ stage: 7, pass: true }]), 'incomplete');
  assert.equal(acceptanceOutcome([...all.slice(0, -1), { stage: 7, pass: false }]), 'failed');
});
test('review material must actually be present and nonempty', t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-evidence-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  assert.equal(hasEvidence(d, 'drive.mp4'), false);
  fs.writeFileSync(path.join(d, 'drive.mp4'), '');
  assert.equal(hasEvidence(d, 'drive.mp4'), false);
  fs.writeFileSync(path.join(d, 'drive.mp4'), 'fixture');
  assert.equal(hasEvidence(d, 'drive.mp4'), true);
  assert.equal(hasEvidence(d, '.'), false);
  assert.equal(hasEvidence(d, '../drive.mp4'), false);
});
test('the actual acceptance command parses all stages without the game', () => {
  const r = spawnSync(process.execPath, ['tools/acceptance/car-from-buildings.mjs', '--dry'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Parsed all seven acceptance stages without contacting the game/);
});

import { AsyncFunction } from '../acceptance/evidence.mjs';
import { buildingCarStages } from '../acceptance/car-from-buildings.mjs';
import { axesFromRotation, toLocal } from '../../mcp/lang/modules/spatial.mjs';
const stages = buildingCarStages('/not-used', 'test.');
const runStage = (n, env) => new AsyncFunction(...Object.keys(env), stages[n].code)(...Object.values(env));

test('a visible chassis cannot pass the framing stage without a visible shell', async () => {
  const handles = ['a', 'b', 'c', 'd', 'e'];
  const car = { handle: 'car' };
  const yes = { onScreen: true, coverage: 0.1, occluded: false };
  let release = 0;
  let shots = 0;
  let visible = false;
  let stale = false;
  const env = {
    state: { get: k => k.endsWith('parts') ? handles : 'car' },
    entity: handle => handle === 'car' ? car : { handle, attachments: async () => ({ value: { parent: 'car' } }) },
    spatial: { relation: async () => ({}), inShot: async () => [yes, ...handles.map(() => visible ? yes : { ...yes, occluded: null })] },
    intent: { correct: async () => ({ ok: true }), reads: { inShot: () => true } },
    cam: { lookAt: async () => {}, release: async () => { release++; } },
    shot: async () => { shots++; return { via: stale ? 'powershell' : 'helper', window: { minimized: false }, frame: { clockMs: shots } }; },
  };
  const missing = await runStage(4, env);
  assert.equal(missing.pass, false);
  assert.deepEqual(missing.evidence.missing, handles);
  visible = true;
  const framed = await runStage(4, env);
  assert.equal(framed.pass, true);
  stale = true;
  assert.equal((await runStage(4, env)).pass, false);
  assert.equal(release, 3);
  assert.equal(shots, 9);
});
test('cleanup reads back deletion and keeps failed cleanup state for recovery', async () => {
  const data = new Map([['test.car', 'car'], ['test.parts', ['stuck', 'gone']], ['test.probes', ['probe']]]);
  const existing = new Set(['car', 'stuck', 'gone', 'probe']);
  const deleted = [];
  let releasing = 0;
  const r = await runStage(7, {
    state: data,
    cam: { release: async () => { releasing++; return { ok: true }; } },
    entity: handle => ({
      exists: async () => existing.has(handle),
      delete: async () => { deleted.push(handle); return { deleted: handle === 'stuck' ? false : existing.delete(handle) }; },
    }),
  });
  assert.equal(r.pass, false);
  assert.match(r.evidence.errors.join(), /stuck/);
  assert.equal(r.evidence.remainingState, 'test.');
  assert.equal(releasing, 1);
  assert.deepEqual(deleted, ['stuck', 'gone', 'probe', 'car']);
  assert.ok(data.has('test.parts'));
});

test('drive stage rejects a straight run or shell drift even if a clip exists', async () => {
  const handles = ['a', 'b', 'c', 'd', 'e'];
  const car = { handle: 'car', freeze: async () => {} };
  const makeEnv = ({ turned = 30, drift = 0 } = {}) => {
    let calls = 0;
    return {
      state: new Map([['test.car', 'car'], ['test.parts', handles]]),
      entity: handle => handle === 'car' ? car : { handle, attachments: async () => ({ value: { attached: true, parent: 'car' } }) },
      spawn: { bodyguard: async () => ({ handle: 'guard', drive: async () => {} }) },
      timeline: { start: async () => ({ stop: async () => {} }) },
      capture: { start: async () => ({ clip: 'trial' }), stop: async () => ({ file: { videoFrames: 100 } }) },
      sleep: async () => {},
      native: { batch: async () => calls++ === 0
        ? [[0, 0, 0], [0, 0, 0], ...handles.map(() => [1, 0, 0])]
        : [[12, 0, 0], [0, 0, turned * Math.PI / 180], ...handles.map((_, i) => [12 + Math.cos(turned * Math.PI / 180) + (i === 0 ? drift : 0), Math.sin(turned * Math.PI / 180), 0])] },
      spatial: { axesFromRotation, toLocal },
    };
  };
  assert.equal((await runStage(5, makeEnv())).pass, true);
  assert.equal((await runStage(5, makeEnv({ turned: 0 }))).pass, false);
  assert.equal((await runStage(5, makeEnv({ drift: 0.75 }))).pass, false);
});

test('the colour stage requests the per-instance path before editing', async () => {
  const handles = ['a', 'b', 'c', 'd', 'e'];
  const state = new Map([['test.parts', handles], ['test.car', 'car']]);
  let requests = 0;
  let sharedEdits = 0;
  let mayEdit = true;
  const env = {
    state, shot: async () => {},
    entity: handle => ({
      handle,
      setMaterial: async ({ scope }) => {
        requests++;
        if (scope !== 'instance') sharedEdits++;
        return mayEdit ? { state: 'verified', scope: 'per_instance' } : { state: 'refused', scope: 'none' };
      },
    }),
  };
  assert.equal((await runStage(3, env)).pass, true);
  mayEdit = false;
  assert.equal((await runStage(3, env)).pass, false);
  assert.equal(requests, 10);
  assert.equal(sharedEdits, 0);
});
