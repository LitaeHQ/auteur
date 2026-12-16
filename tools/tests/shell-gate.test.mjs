import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as acceptance from '../acceptance/car-from-buildings.mjs';
import { AsyncFunction } from '../acceptance/evidence.mjs';
import { axesFromRotation, obbCorners, relationOf, toWorld } from '../../mcp/lang/modules/spatial.mjs';

const stage = acceptance.buildingCarStages('/not-used', 'test.')[4];
const carBox = { frame: { pos: [8, 10, 4], ...axesFromRotation([0, 0, 35]) }, min: [-1, -2, -1], max: [1, 2, 1] };
const centres = [[0, 2.1, 0], [0, -2.1, 0], [-1.1, 0, 0], [1.1, 0, 0], [0, 0, 1.1]];
const parts = centres.map((_, i) => 'p' + i);

async function run({ offset = 0, onlyAt, area = () => 100, amend = r => r, width = 1280, substitute = false } = {}) {
  const car = { handle: 'car', pos: async () => carBox.frame.pos };
  let bearing, clock = 0, releases = 0;
  const env = {
    state: new Map([['test.car', car.handle], ['test.parts', parts], ['test.scales', Object.fromEntries(parts.map(h => [h, 0.2]))]]),
    entity: handle => handle === car.handle ? car : { handle, attachments: async () => ({ ok: true, value: { attached: true, parent: 'car' } }) },
    spatial: {
      relation: async ({ entity, scale }, vehicle, opts) => {
        assert.equal(vehicle, car);
        const i = parts.indexOf(entity.handle);
        const pos = [...centres[i]];
        if (i === 0 && (!onlyAt || onlyAt === bearing)) pos[1] += offset;
        const frame = { ...carBox.frame, pos: toWorld(carBox.frame, pos) };
        const corners = obbCorners(frame, [-0.1, -0.1, -0.1], [0.1, 0.1, 0.1]);
        return amend(relationOf({ corners, scaleSource: 'supplied', scale }, carBox, opts), i);
      },
      inShot: async ([, ...shell]) => {
        const [x, y, z] = carBox.frame.pos, rad = bearing * Math.PI / 180;
        return Object.assign([{}, ...shell.map(({ entity, scale }, i) => ({
          entity: substitute && !i && bearing === 270 ? car : entity, scale, onScreen: true, centreOnScreen: true,
          occluded: false, coverageConfidence: 'projected', silhouetteCoverage: area(i, bearing) / (1280 * 720),
        }))], { camera: { pos: [x - 9 * Math.sin(rad), y + 9 * Math.cos(rad), z + 3] } });
      },
    },
    intent: { reads: { inShot: () => () => true }, correct: async checks => {
      for (const c of checks) assert.equal(await c.read(), c.want);
      return { ok: true };
    } },
    cam: {
      lookAt: async (target, { angleDeg }) => { bearing = angleDeg; return { state: 'verified', value: { rendering: true } }; },
      release: async () => { releases++; },
    },
    shot: async () => ({ width, height: 720, via: 'helper', window: { minimized: false }, frame: { clockMs: ++clock } }),
  };
  const result = await new AsyncFunction(...Object.keys(env), stage.code)(...Object.values(env));
  assert.equal(releases, 1);
  return result;
}

test('attached but floating or buried shell fails even when every panel projects', async () => {
  const floating = await run({ offset: 2, area: () => 1 });
  assert.equal(floating.pass, false);
  assert.equal((await run({ offset: 2 })).pass, false);
  assert.equal((await run({ offset: -0.051 })).pass, false);
  assert.equal((await run({ offset: 0.051 })).pass, false);
  assert.equal((await run({ offset: 0.049 })).pass, true);
  assert.equal((await run({ offset: -0.049 })).pass, true);
});

test('each bearing requires fresh scaled contact at the assigned face, not just a parent ID', async () => {
  const drift = await run({ offset: 2, onlyAt: 150 });
  assert.equal(drift.pass, false);
  assert.deepEqual(drift.evidence.angles.map(a => a.offFace), [[], ['p0'], []]);
  assert.equal((await run({ offset: -4.2 })).pass, false); // front panel now touches back
  for (const change of [{}, { contact: false }, { separationM: NaN }, { suppliedScales: { a: 1 } }, { touching: null }]) {
    const amend = (r, i) => i ? r : Object.keys(change).length ? { ...r, ...change } : {};
    assert.equal((await run({ amend })).pass, false);
  }
  assert.equal((await run({ substitute: true })).pass, false);
  const buried = separationM => (r, i) => i ? r : { ...r, inside: true, separationM };
  assert.equal((await run({ amend: buried(-0.02) })).pass, false);
  assert.equal((await run({ amend: buried(-0.001) })).pass, true);
});

test('one reviewable projection per view; a legitimate tiny part does not veto its peers', async () => {
  const ok = await run({ area: i => i ? 64 : 0.5 });
  assert.equal(ok.pass, true);
  assert.equal(ok.evidence.visualConfirmed, null);
  assert.deepEqual(ok.evidence.missing, []);
  assert.equal((await run({ area: () => 1 })).pass, false);
  assert.equal((await run({ area: (i, angle) => angle === 270 ? 63 : 64 })).pass, false);
  assert.equal((await run({ area: () => Infinity })).pass, false);
  assert.equal((await run({ width: null })).pass, false);
});

test('three saved views must have different nonempty payloads, not just distinct filenames and clocks', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-views-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = ['a.jpg', 'b.jpg', 'c.jpg'];
  files.forEach(f => fs.writeFileSync(path.join(dir, f), f));
  const check = () => acceptance.shellFrameHashes(dir, files);
  assert.equal(new Set(check()).size, 3);
  assert.equal(acceptance.shellFrameHashes(dir, files.slice(1)), null);
  fs.writeFileSync(path.join(dir, files[2]), files[1]);
  assert.equal(check(), null);
  fs.writeFileSync(path.join(dir, files[2]), '');
  assert.equal(check(), null);
});
