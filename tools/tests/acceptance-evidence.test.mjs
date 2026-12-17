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

const contact = (i, scale) => ({ contact: true, inside: false, separationM: 0, suppliedScales: { a: scale },
  touching: [['front', 'back', 'left', 'right', 'top'][i]] });

test('a visible chassis cannot pass the framing stage without a visible shell', async () => {
  const handles = ['a', 'b', 'c', 'd', 'e'];
  const car = { handle: 'car', pos: async () => [0, 0, 0] };
  const yes = { onScreen: true, centreOnScreen: true, scale: 0.25, coverage: 0.1, occluded: false,
    silhouetteCoverage: 0.09, coverageConfidence: 'projected' };
  let release = 0;
  let shots = 0;
  let visible = false;
  let stale = false;
  const env = {
    state: new Map([['test.parts', handles], ['test.car', 'car'], ['test.scales', Object.fromEntries(handles.map(h => [h, 0.25]))]]),
    entity: handle => handle === 'car' ? car : { handle, attachments: async () => ({ value: { parent: 'car' } }) },
    spatial: { relation: async ({ entity, scale }) => contact(handles.indexOf(entity.handle), scale),
      inShot: async () => Object.assign([yes, ...handles.map(handle => ({ ...yes, entity: { handle }, occluded: visible ? false : null }))],
      { camera: { pos: [[0, 9, 3], [9, 0, 3], [0, -9, 3]][shots % 3] } }) },
    intent: { correct: async () => ({ ok: true }), reads: { inShot: () => true } },
    cam: { lookAt: async () => ({ state: 'verified', value: { rendering: true } }), release: async () => { release++; } },
    shot: async () => { shots++; return { width: 1280, height: 720, via: stale ? 'powershell' : 'helper', window: { minimized: false }, frame: { clockMs: shots } }; },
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
test('fit scales follow each handle into three distinct rendered views; stale parents and substituted boxes fail', async () => {
  const car = { handle: '0x1:0x9', pos: async () => [0,0,0] };
  const state = new Map([['test.car', car.handle], ['test.model', { model: 'panel' }]]);
  let count = 0, clock = 0, angle, stale = false, stuck = false, wrongScale = false;
  const env = {
    state,
    entity: handle => {
      if (handle === car.handle) return car;
      if (handle === 'veh:2') {
        if (stale) throw Error('parent gone');
        return { ...car, id: handle };
      }
      return { handle, attachments: async () => ({ ok: true, value: { attached: true, parent: 'veh:2' } }) };
    },
    spawn: { model: async () => ({ handle: 'p' + ++count }) },
    place: { around: async (parts, vehicle, faces) => {
      assert.equal(vehicle, car);
      assert.deepEqual(faces, ['front','back','left','right','top']);
      // The response's property order need not match the face layout.
      return { ok: true, placed: Object.fromEntries(faces.map((face, i) => [face, {
        state: 'verified', scale: 0.5, ...(i === 0 ? { scaleApplied: 0.25 } : {}), measured: { gapM: 0, overlapM: 0 },
      }]).reverse()) };
    } },
    shot: async () => ({ width: 1280, height: 720, via: 'helper', window: { minimized: false }, frame: { clockMs: ++clock } }),
    spatial: {
      relation: async ({ entity, scale }) => { assert.equal(scale, entity.handle === 'p1' ? 0.25 : 0.5); return contact(state.get('test.parts').indexOf(entity.handle), scale); },
      inShot: async ([vehicle, ...shell]) => {
        assert.equal(vehicle, car);
        assert.deepEqual(shell.map(p => p.scale), [0.25, 0.5, 0.5, 0.5, 0.5]);
        const rows = shell.map(({ entity, scale }, i) => ({ entity, scale: wrongScale && i === 0 ? 1 : scale, onScreen: true,
          centreOnScreen: true, coverageConfidence: 'projected', silhouetteCoverage: 0.01, occluded: false }));
        return Object.assign([{}, ...rows], { camera: { pos: [-9 * Math.sin(angle), 9 * Math.cos(angle), 3] } });
      },
    },
    intent: { reads: { inShot: () => () => true }, correct: async checks => {
      for (const c of checks) if (await c.read() !== c.want) return { ok: false };
      return { ok: true };
    } },
    cam: { release: async () => {}, lookAt: async (vehicle, { angleDeg }) => {
      angle = stuck ? 0 : angleDeg * Math.PI / 180;
      return { state: 'verified', value: { rendering: true } };
    } },
  };
  assert.equal((await runStage(2, env)).pass, true);
  assert.deepEqual(state.get('test.scales'), { p1: 0.25, p2: 0.5, p3: 0.5, p4: 0.5, p5: 0.5 });
  assert.equal((await runStage(4, env)).pass, true);
  stale = true;
  assert.equal((await runStage(4, env)).pass, false);
  stale = false; stuck = true;
  assert.equal((await runStage(4, env)).pass, false);
  stuck = false; wrongScale = true;
  assert.deepEqual((await runStage(4, env)).evidence.missing, ['p1']);
  state.delete('test.scales');
  assert.match((await runStage(4, env)).evidence.reason, /missing/);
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
  const makeEnv = ({ turned = 30, drift = 0, parent = 'car', stale = false } = {}) => {
    let calls = 0;
    return {
      state: new Map([['test.car', 'car'], ['test.parts', handles]]),
      entity: handle => {
        if (handle === 'car') return car;
        if (handle === 'veh:2' || handle === 'alias') {
          if (stale) throw Error('parent gone');
          return { ...car, id: 'veh:2' };
        }
        return { handle, attachments: async () => ({ value: { attached: true, parent } }) };
      },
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
  assert.equal((await runStage(5, makeEnv({ parent: 'veh:2' }))).pass, true);
  assert.equal((await runStage(5, makeEnv({ parent: 'veh:2', stale: true }))).pass, false);
  assert.equal((await runStage(5, makeEnv({ parent: 'alias' }))).pass, false);
  assert.equal((await runStage(5, makeEnv({ parent: 'veh:3' }))).pass, false);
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
      materials: async () => ({ shaders: [{ role: 'glass', textures: [{ texObj: '0xbase' }] }] }),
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

test('the second-instance check compares against the texture the fitted parts had, not the deleted probe', async () => {
  const glass = tex => async () => ({ shaders: [{ role: 'glass', textures: [{ texObj: tex }] }] });
  const run = async ({ base, twin, pinked }) => {
    const state = new Map([['test.model', { model: 'prop_am_shopfront_01b', glassTex: '0xstaleprobe' }],
      ['test.pinked', ['a', 'b', 'c', 'd', 'e']], ['test.baseTex', base]]);
    let deleted = 0;
    const env = {
      state, me: { pos: async () => [0, 0, 0] },
      spawn: { model: async () => ({ handle: 'twin', freeze: async () => {}, materials: glass(twin), delete: async () => { deleted++; } }) },
      entity: () => ({ materials: glass(pinked) }),
    };
    const r = await runStage(6, env);
    assert.equal(deleted, 1);
    return r;
  };
  // Reloading the model gives its texture a new object: the stale probe value must not decide the result.
  assert.equal((await run({ base: '0xbase', twin: '0xbase', pinked: '0xpink' })).pass, true);
  assert.equal((await run({ base: '0xbase', twin: '0xpink', pinked: '0xpink' })).pass, false);
  assert.equal((await run({ base: '0xbase', twin: '0xbase', pinked: '0xbase' })).pass, false);
  assert.equal((await run({ base: null, twin: '0xbase', pinked: '0xpink' })).pass, false);
});
