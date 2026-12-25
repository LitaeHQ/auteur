// Synthetic bridge, projected boxes and helper PNGs. The palette, observation,
// comparison, worker-side script and original-file/report writer are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install } from '../../mcp/lang/modules/capture.mjs';
import { paletteProofScript, writeProof } from '../acceptance/palette-proof.mjs';

const width = 40, height = 20;
function png(right, left) {
  function chunk(name, body) {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length); b.write(name, 4); body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  }
  const header = Buffer.alloc(13), rows = [];
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) rows.push(...((x < width/2 ? left : right) ? [240, 48, 168] : [100, 100, 100]));
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const engine = new Engine();
async function fixture(t, fault = '') {
  engine._shared = null; // fresh language scope per fixture, only one worker exit handler
  let index = 0, now = 1000, owner = fault === 'busy' ? 'other' : '', rendering = false, tinted = false;
  const ops = [];
  const cap = {
    built: () => true, clockMs: () => now, status: () => ({ built: true, running: false }),
    async call(op, options) {
      if (op === 'ping') return { version: 1, graphicsCapture: true, clockMs: now };
      assert.equal(op, 'still');
      assert.equal(options.overlay, false);
      if (++index === 2 && fault === 'throw') throw Error('helper stopped');
      const b = png(tinted || (fault === 'stuck' && index === 3), tinted && fault === 'both');
      now += 10;
      if (fault === 'replaced' && index === 2) owner = 'replacement';
      return { data: b.toString('base64'), bytes: b.length, mimeType: 'image/png',
        width, height, sourceWidth: width, sourceHeight: height,
        window: { hwnd: '0x1', exists: true, visible: true, cloaked: false, minimized: false, width, height },
        overlay: { requested: false, included: false }, hdr: { display: false, toneMapped: false },
        frame: { index, clockMs: now - (fault === 'stale' && index === 2 ? 20 : 5), ageMs: 1 } };
    },
  };
  t.mock.method(MODULES.find(m => m.name === 'capture'), 'install', ctx => install(ctx, cap));
  engine.hello = async () => ({ game_build: 123, instance: 'test', protocol: 4, pid: 7, player: 'stub' });
  engine.bridge.connect = async () => {};
  const target = '0x1:0x1';
  let spawns = 0;
  engine.bridge.request = async (name, p) => {
    ops.push(name);
    const ok = value => ({ ok: true, state: 'verified', value });
    if (name === 'camera.acquire') {
      owner = p.owner;
      if (fault === 'lost-reply') throw Error('acquire reply lost');
      return ok({ acquired: true, leaseOwner: owner });
    }
    if (name === 'camera.release') {
      owner = ''; rendering = false;
      return ok({ released: true, rendering, ownedCamCount: 0 });
    }
    if (name === 'camera.lookAt') rendering = true;
    if (name === 'camera.status' || name === 'camera.lookAt')
      return ok({ active: rendering, leaseHeld: !!owner, leaseOwner: owner, ownedCamCount: rendering ? 1 : 0,
        rendering, exists: rendering, camId: rendering ? 7 : -1, pos: [1, 2, 3], rot: [0, 0, 0], fov: 48 });
    if (name === 'spawn') return { cells: ['0x' + (++spawns), '0x1'] };
    if (name === 'entity.delete') return ok({ deleted: !(fault === 'swatch' && p.entity === '0x3:0x1') });
    if (name === 'materials.overrides') return ok({ count: +tinted, clonedInstances: +tinted,
      overrides: tinted ? [{ scope: 'per_instance', entity: target }] : [] });
    if (name === 'materials.inspect') {
      const changed = tinted && p.entity === target;
      return ok({ entity: p.entity, modelKey: '0xA', drawable: '0xA', sharedShaderGroup: '0xA',
        shaderGroup: changed ? '0xB' : '0xA', clonedInstance: changed, perInstance: { canCloneShaderGroup: true },
        shaderCount: 1, shaders: [{ index: 0, hash: '0x60', name: 'standard_glass_breakable', role: 'glass', params: [],
          textures: [{ bound: true, paramHash: '0xC8E8C282', texObj: changed ? '0xFF' : '0xD0' }] }] });
    }
    if (name === 'materials.set') {
      assert.equal(p.entity, target); assert.equal(p.scope, 'instance');
      tinted = true;
      return ok({ entity: p.entity, path: 'stub', scope: 'per_instance', clonedInstance: true,
        confirmed: 1, changedCount: 1, source: { texObj: '0xFF' },
        changes: [{ shaderIndex: 0, paramHash: '0xC8E8C282', askedTexObj: '0xFF', afterTexObj: '0xFF', confirmed: true }] });
    }
    if (name === 'materials.restore') {
      if (fault === 'undo') throw Error('undo failed');
      tinted = false;
      return ok({ restored: 1, stale: 0, failed: 0 });
    }
    throw Error('unexpected bridge op ' + name);
  };
  const result = await engine.run(`
    const fault = ${JSON.stringify(fault)}, sleep = async () => {};
    me.pos = async () => [0, 0, 0]; me.heading = async () => 0; me.vehicle = async () => null;
    game.jobs = async () => [];
    game.status = async () => ({ simulator: fault === 'sim', build: 123, instance: 'test', protocol: 4 });
    const model = spawn.model;
    spawn.model = async (...args) => {
      const e = await model(...args);
      e.freeze = async () => {};
      e.exists = async () => fault === 'leak' && e.handle === '0x1:0x1';
      return e;
    };
    spatial.inShot = async (parts, { camera }) => {
      const rows = parts.map((entity, i) => ({ entity, onScreen: true, centreOnScreen: true, cornersVisible: 1,
        coverageConfidence: 'projected', occluded: fault === 'blocked-view' ? null : false,
        screenBox: i ? [0.05, 0.1, 0.45, 0.9] : [0.55, 0.1, 0.95, 0.9] }));
      rows.camera = { rendering: true, camera };
      return rows;
    };
    ${paletteProofScript}`);
  assert.equal(result.ok, true, result.error);
  return { result, ops };
}

function save(t, result) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palette-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const proof = writeProof(dir, 'a'.repeat(40), result);
  const bytes = fs.readFileSync(path.join(dir, 'summary.json'));
  assert.equal(proof.summarySha256, createHash('sha256').update(bytes).digest('hex'));
  assert.doesNotMatch(bytes.toString(), /iVBOR/);
  return JSON.parse(bytes);
}

test('one camera, three original PNGs, target on the right, checked undo: visual judgement still pending', async t => {
  const { result, ops } = await fixture(t);
  const r = result.value;
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(ops.filter(op => op === 'camera.lookAt').length, 1);
  assert.equal(ops.filter(op => op === 'materials.restore').length, 1);
  assert.equal(r.measurement.score, 1);
  assert.equal(r.cleanup.state, 'verified');
  assert.equal(r.cleanup.panels.length, 2);
  assert.equal(r.cleanup.release.value.released, true);
  const summary = save(t, result);
  assert.equal(summary.outcome, 'pending_visual_review');
  assert.equal(summary.exitCode, 3);
  assert.equal(summary.semanticVerdict, null);
  assert.deepEqual(summary.files.map(f => f.name), ['before.png', 'applied.png', 'restored.png']);
  assert.deepEqual(summary.files.map(f => f.sha256), [false, true, false].map(pink =>
    createHash('sha256').update(png(pink, false)).digest('hex')));
  result.images[1] = result.images[0];
  assert.equal(save(t, result).outcome, 'unsuccessful');
});

for (const fault of ['busy', 'sim', 'blocked-view', 'lost-reply', 'both', 'stuck', 'throw', 'stale', 'undo', 'swatch', 'leak', 'replaced']) {
  test('controlled proof fails closed: ' + fault, async t => {
    const { result, ops } = await fixture(t, fault);
    const r = result.value, summary = save(t, result);
    if (fault === 'busy' || fault === 'sim') {
      assert.equal(summary.exitCode, 2);
      assert.equal(summary.outcome, 'blocked');
      assert.equal(ops.some(op => ['camera.acquire', 'camera.release', 'spawn'].includes(op)), false);
      return;
    }
    assert.equal(summary.exitCode, 1);
    assert.equal(summary.outcome, 'unsuccessful');
    assert.equal(ops.includes('camera.release'), fault !== 'replaced');
    assert.equal(r.cleanup.panels.length, fault === 'lost-reply' ? 0 : 2);
    assert.equal(ops.includes('materials.restore'), !['lost-reply', 'blocked-view'].includes(fault));
    assert.equal(r.cleanup.state, ['replaced', 'undo', 'swatch', 'leak'].includes(fault) ? 'unconfirmed' : 'verified');
    if (fault === 'both') assert.equal(r.measurement.isolatedGain, false);
    if (fault === 'stuck') assert.equal(r.measurement.backToBaseline, false);
    if (fault === 'swatch') assert.equal(r.cleanup.temporarySource, '0x3:0x1');
    if (fault === 'throw') assert.deepEqual(summary.files.map(f => f.name), ['before.png']);
  });
}

test('host timeout cannot certify cleanup; CLI defaults to no connection and rejects ambiguous live invocations', t => {
  assert.equal(save(t, { ok: false, error: 'timeout' }).cleanupState, 'unknown');
  const cli = fileURLToPath(new URL('../acceptance/palette-proof.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.match(run().stdout, /3 = pending_visual_review/);
  assert.match(run('--dry').stdout, /No game connection/);
  assert.equal(run('--live').status, 2);
  assert.equal(run('--dry', '--live').status, 2);
});
