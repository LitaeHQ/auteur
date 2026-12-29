// Provided data only: synthetic bursts and one pass through the real stdio server with no game pipe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { install } from '../../mcp/lang/modules/tone_match.mjs';

const match = install(new Proxy({ GtaError: Error }, { get(obj, key) {
  assert.equal(key, 'GtaError'); return obj[key];
} })).into.capture.matchTones;
const all = { p05: 5, median: 10, p95: 15, span: 20, nearBlackPct: 0.5, nearWhitePct: 1.5 };
function sample(start, ...values) {
  const frames = values.map((v, i) => {
    const clockMs = start + i * 10;
    return {
      image: i + 1, index: i + 1, clockMs, requestedMs: clockMs - 3, receivedMs: clockMs + 4, ageMs: 1,
      fresh: true, repeated: false, issues: [], crop: 'client', overlay: { requested: false, included: false },
      window: { exists: true, visible: true, minimized: false, cloaked: false, width: 20, height: 20 },
      width: 20, height: 20, sourceWidth: 20, sourceHeight: 20, hdr: { display: false, toneMapped: false },
      tones: { regionPx: [0, 0, 20, 20], pixels: 400, p05: 20, median: 80, p95: 170, nearBlack: 2, nearWhite: 6,
        ...(typeof v === 'number' ? { median: v } : v) },
    };
  });
  return { via: 'helper', state: 'captured', settings: { maxAgeMs: 250 }, requested: frames.length, attached: frames.length, frames };
}

test('one exemplar supports all frames and metrics, not averages or a blend of references', () => {
  const ref = sample(100, 80, { median: 120, p95: 210 });
  const a = sample(200, 80, 80, 101, 80); // average close, third frame too bright
  const b = sample(300, { median: 120, p95: 170 }); // artificial composite of two references
  const c = sample(400, { median: 120, p95: 210 }, 80); // individually exact, but switch targets
  const r = match(ref, [a, b, c], { median: 10, p95: 10 });
  assert.equal(r.state, 'compared');
  assert.equal(r.pick, null);
  assert.deepEqual(r.candidates.map(c => c.state), ['outside', 'outside', 'outside']);
  assert.deepEqual(r.candidates.map(c => c.usedPct), [210, 400, 400]);
  assert.equal(r.candidates[0].referenceImage, 1);
  assert.deepEqual(r.candidates[0].worst.median, { image: 3, target: 80, value: 101, drift: 21, usedPct: 210 });
  assert.equal(r.source, 'provided');
  assert.equal(r.semanticVerdict, null);
});

test('picks the nearest within, signed worst drift per metric, inclusive thresholds and stable ties', () => {
  const ref = sample(100, 80, 120);
  const a = sample(200, { p05: 25, median: 110, p95: 155, nearBlack: 0, nearWhite: 12 }, 125);
  const b = sample(300, 127);
  const c = sample(400, 73);
  const inputs = [ref, [a, b, c], all], snapshot = structuredClone(inputs);
  const r = match(...inputs);
  assert.deepEqual(inputs, snapshot);
  assert.equal(r.pick, 1);
  assert.deepEqual(r.candidates.map(c => c.referenceImage), [2, 2, 1]);
  assert.deepEqual(r.candidates.map(c => c.usedPct), [100, 70, 70]);
  assert.deepEqual(Object.values(r.candidates[0].worst).map(w => w.drift), [5, -10, -15, -20, -0.5, 1.5]);
  assert.equal(match(ref, [a], { nearWhitePct: 1.49 }).pick, null);
  assert.equal(match(ref, [a], { nearWhitePct: 1.5 }).pick, 0);
  assert.equal(match(ref, [a], { nearWhitePct: 0.01 }).candidates[0].usedPct, 15000);
  assert.equal(match(ref, [sample(700, 82), sample(800, 81)], { median: 255 }).pick, 1); // before rounding
});

test('partial, unsupported and reused reports withhold selection rather than hiding gaps', () => {
  const ref = sample(100, 80);
  const valid = sample(200, 80);
  for (const [invalid, reason] of [
    [null, 'need-complete-observation'], [{ ...valid, via: 'simulator' }, 'need-complete-observation'],
    [{ ...valid, state: 'partial' }, 'need-complete-observation'], [{ ...valid, requested: 2 }, 'need-complete-observation'],
    [structuredClone(ref), 'reference-frame-reused'], [sample(300, { nearWhite: 22 }), 'need-consistent-tones-at-least-16-pixels'],
  ]) {
    const r = match(ref, [valid, invalid], all);
    assert.equal(r.state, 'partial');
    assert.equal(r.pick, null);
    assert.equal(r.candidates[0].usedPct, 0);
    assert.equal(r.candidates[1].reason, reason);
    assert.equal(r.candidates[1].usedPct, null);
  }
  const r = match(null, [valid], all);
  assert.equal(r.reference.reason, 'need-complete-observation');
  assert.equal(r.candidates[0].reason, 'unsupported-reference');
});

test('missing evidence, conflicting quantiles, crop, overlay, age and HDR changes are not scored', () => {
  const ref = sample(100, 80), hdr = { display: true, toneMapped: true, sdrWhiteNits: 100, peakNits: 800 };
  for (const edit of [
    f => { f.fresh = false; }, f => { f.issues.push('not fresh'); }, f => { f.delta = { skipped: 'bad' }; },
    f => { f.index = 1; }, f => { f.clockMs = 0; }, f => { f.repeated = true; }, f => { f.ageMs = 350; },
    f => { f.overlay.included = true; }, f => { f.crop = 'uncertain'; }, f => { f.window.minimized = true; },
    f => { f.hdr = hdr; }, f => { delete f.hdr; }, f => { f.tones.nearBlack = 20; },
    f => { f.tones.p05 = 85; }, f => { f.tones.nearWhite = NaN; }, f => { f.tones.regionPx = [0,0,1,1]; },
    f => { f.tones.pixels = 15; f.tones.regionPx = [0,0,3,5]; }, f => { delete f.tones; },
  ]) {
    const take = sample(200, 80, 80);
    edit(take.frames[1]);
    const r = match(ref, [take], all);
    assert.equal(r.pick, null, String(edit));
    assert.equal(r.candidates[0].frame, 1);
    assert.equal(r.candidates[0].usedPct, null);
  }
  const t = sample(500, 80);
  t.frames[0].hdr = hdr;
  assert.equal(match(ref, [t], all).candidates[0].reason, 'region-size-or-hdr-mismatch');
  ref.frames[0].hdr = { ...hdr, peakNits: 900 };
  assert.equal(match(ref, [t], all).pick, null);
  ref.frames[0].hdr = hdr;
  assert.equal(match(ref, [t], all).pick, 0);
});

test('explicit bounded tolerances and candidate counts; no silent defaults', () => {
  for (const bad of [null, {}, false, { shadow: 1 }, { span: -1 }, { p95: 1.5 }, { p05: 256 }, { median: 0 },
    { nearBlackPct: '1' }, { nearWhitePct: 100.01 }, { nearWhitePct: 0.005 }, { nearWhitePct: NaN }])
    assert.throws(() => match(null, [null], bad), /capture.matchTones/);
  for (const bad of [[], new Array(7), null, false]) assert.throws(() => match(null, bad, all), /candidate reports/);
  assert.equal(match(sample(100, 80), new Array(1), all).state, 'partial');
});

// Real capture.observe decodes small synthetic RGB PNGs. Move the fixture camera
// between bursts: tonal matching across views must not advertise a fixed-pose test.
test('the published example consumes the actual capture report and measures a bad frame', async t => {
  const { Engine } = await import('../../mcp/lang/engine.mjs');
  const { MODULES } = await import('../../mcp/lang/modules.mjs');
  const { install: capture } = await import('../../mcp/lang/modules/capture.mjs');
  const { api } = await import('../../mcp/lang/modules/tone_match.mjs');
  const chunk = (name, body) => {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length); b.write(name, 4); body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(10); header.writeUInt32BE(10, 4); header[8] = 8; header[9] = 2;
  let index = 0, now = 100;
  const helper = { built: () => true, clockMs: () => now,
    async call(op, q) {
      if (op === 'ping') return { graphicsCapture: true, clockMs: now };
      assert.equal(op, 'still');
      if (q.maxWidth === 160 && !q.fresh) return { black: false };   // the look at whether the window gives a picture
      const raw = Buffer.alloc(310, ++index === 4 ? 132 : 100);
      for (let i = 0; i < 10; i++) raw[i * 31] = 0;
      const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
        chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
      const clockMs = now + 5;
      now += 10;
      return { data: png.toString('base64'), bytes: png.length, mimeType: 'image/png',
        width: 10, height: 10, sourceWidth: 10, sourceHeight: 10,
        frame: { index, clockMs, ageMs: 1 }, overlay: { requested: false, included: false },
        window: { hwnd: '0x1', exists: true, visible: true, minimized: false, cloaked: false, width: 10, height: 10 },
        hdr: { display: false, toneMapped: false } };
    } };
  const engine = new Engine();
  engine.hello = async () => ({ pid: 7 });
  engine.bridge.connect = async () => {};
  engine.bridge.request = async op => {
    assert.equal(op, 'camera.status');
    return { ok: true, state: 'verified', value: { exists: true, rendering: true, camId: 7,
      pos: [1, 2, 3], rot: [0, 0, index < 2 ? 0 : 90], fov: 50 } };
  };
  t.mock.method(MODULES.find(m => m.name === 'capture'), 'install', ctx => capture(ctx, helper));
  const result = await engine.run(api[0].example);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.images.length, 5);
  assert.equal(result.value.candidates[0].worst.median.image, 4);
  assert.equal(result.value.candidates[0].usedPct, 320);
  assert.equal(result.value.pick, null);
});

test('MCP help and run replay a maximal supplied comparison with zero game requests', { timeout: 300000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-tones-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  process.env.AUTEUR_DATA = dir;
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\tones-' + randomUUID() : path.join(dir, 'absent.sock');
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const text = async (tool, args) => {
      const r = await call(tool, args);
      const msg = r.content.find(c => c.type === 'text').text;
      assert.ok(!r.isError, msg);
      return msg;
    };
    assert.match(await text('help', { goal: 'capture.matchTones' }), /nearWhitePct/);
    const ref = sample(100, 72, 80, 88, 96);
    const takes = Array.from({ length: 6 }, (_, i) => sample(200 + i * 100, 80, 81, 82, 86 - i));
    const args = [ref, takes, all].map(x => JSON.stringify(x)).join(',');
    const msg = await text('run', { code: 'return capture.matchTones(' + args + ')' });
    assert.match(msg, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg, /cut:|nested too deep/);
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ') + 3, msg.lastIndexOf('\n('))), match(ref, takes, all));
  } finally { close(); }
});
