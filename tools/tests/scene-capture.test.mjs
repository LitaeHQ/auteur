// node --test tools/tests/scene-capture.test.mjs
// Synthetic pixels and helper clocks only. Exercise the language and its attachment transport without
// a game, an addon, any windows or access to a local capture directory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { Engine } from '../../mcp/lang/engine.mjs';
import { byName } from '../../mcp/lang/api.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install } from '../../mcp/lang/modules/capture.mjs';

function chunk(name, body) {
  const b = Buffer.alloc(body.length + 12);
  b.writeUInt32BE(body.length);
  b.write(name, 4);
  body.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
  return b;
}

// A small RGB test pattern. Each of five rows uses a different PNG predictor; the control
// uses no predictors and RGBA, so blindly comparing encoded bytes gives a false difference.
function picture({ w = 4, h = 5, control = false, change = () => {} } = {}) {
  const channels = control ? 4 : 3, stride = w * channels;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w); header.writeUInt32BE(h, 4);
  header[8] = 8; header[9] = control ? 6 : 2;
  const pixels = Buffer.from(Array.from({ length: stride * h }, (_, i) =>
    i % channels === 3 ? 255 : (Math.floor(i / channels) * 13 + (i % channels) * 7) % 180));
  change(pixels);
  const bytes = [];
  for (let y = 0; y < h; y++) {
    const filter = control ? 0 : y % 5;
    bytes.push(filter);
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const left = x >= channels ? pixels[i - channels] : 0, up = pixels[i - stride] ?? 0;
      const corner = x >= channels ? pixels[i - stride - channels] ?? 0 : 0;
      const d = n => Math.abs(n - (left + up - corner));
      const paeth = [left, up, corner].sort((a, b) => d(a) - d(b))[0];
      bytes.push(pixels[i] - [0, left, up, Math.floor((left + up) / 2), paeth][filter]);
    }
  }
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(bytes))), chunk('IEND', Buffer.alloc(0))]);
  return { data: png.toString('base64'), bytes: png.length, width: w, height: h, sourceWidth: w, sourceHeight: h };
}

const status = () => ({ ok: true, state: 'verified', value: { exists: false, rendering: false, camId: -1,
  pos: [1, 2, 3], rot: [0, 0, 0], fov: 50 } });

function fixture(sequence = [], cameras = []) {
  let now = 1000;
  const s = { h: { pid: 123 }, images: [] }, requests = [], waits = [];
  const cap = {
    built: () => true, clockMs: () => now,
    ping: () => ({ graphicsCapture: true, clockMs: now, version: 'fixture' }),
    async call(cmd, q) {
      if (cmd === 'ping') return cap.ping();
      if (cmd === 'still' && q.maxWidth === 160 && !q.fresh) return { black: false };   // the look at whether the window gives a picture
      requests.push({ cmd, ...q });
      const i = requests.length, item = sequence[i - 1];
      if (item instanceof Error) throw item;
      const r = { ...picture(), mimeType: 'image/png',
        frame: { index: 10 + i, clockMs: now + 4, ageMs: 2 },
        overlay: { requested: q.overlay, included: q.overlay },
        hdr: { display: false, toneMapped: false },
        window: { hwnd: '0x1', exists: true, minimized: false, visible: true, cloaked: false, occluded: false, width: 4, height: 5 } };
      now += 10;
      item?.(r, s, ms => { now += ms; });
      return r;
    },
  };
  const req = async op => {
    assert.equal(op, 'camera.status');
    const r = cameras.shift();
    if (r instanceof Error) throw r;
    return r ?? status();
  };
  const { globals: { capture } } = install({ s, GtaError: Error, req, sleep: async ms => { waits.push(ms); now += ms; } }, cap);
  return { s, requests, waits, cap, req, observe: capture.observe };
}

test('Engine.run: two observations are paired across script steps and mapped to their actual attachments', async t => {
  const f = fixture([null, r => Object.assign(r, picture({ change(p) {
    p[0] += 60;                 // outside the region
    p[3 * 5 + 2] += 12;        // blue, exactly the threshold
    p[3 * 6 + 1] += 11;        // green, below threshold
  } }))]);
  assert.match(byName.get('capture.observe').summary, /not aligned or interpreted/);
  const engine = new Engine();
  engine.hello = async () => f.s.h;
  engine.bridge.connect = async () => {};
  engine.bridge.request = f.req;
  t.mock.method(MODULES.find(m => m.name === 'capture'), 'install', ctx => install(ctx, f.cap));
  const result = await engine.run(`
    const before = await capture.observe({ frames: 1 });
    before.frames[0].clockMs = -100; before.frames[0].image = 400; before.frames[0].camera.pos[0] = 99;
    return await capture.observe({ frames: 1, previous: before, region: [0.25, 0.2, 0.75, 0.8] });
  `);
  assert.equal(result.ok, true, result.error);
  assert.ok(result.invoked.includes('capture.observe'));
  assert.equal(result.images.length, 2);
  assert.ok(result.images.every(im => im.mimeType === 'image/png'));
  assert.equal(result.value.state, 'captured');
  assert.equal(result.value.semanticVerdict, null);
  const [frame] = result.value.frames;
  assert.equal(frame.image, 2);
  assert.equal(frame.fresh, true);
  assert.equal(frame.repeated, false);
  assert.equal(frame.ageAtReceiptMs, 6);
  assert.match(frame.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(frame.delta, { fromImage: 1, sameEncodedBytes: false, poseChanged: false,
    gapMs: 10, regionPx: [1, 1, 3, 4], pixels: 6, changed: 1, peak: 12, changedBox: null }); // one pixel forms no group: there is no box to give
  assert.doesNotMatch(JSON.stringify(result.value), /iVBOR/);
  assert.ok(f.requests.every(q => q.cmd === 'still' && q.area === 'client' && q.pid === 123 && q.fresh && !q.overlay && q.format === 'png'));
});

test('same pixels in new frames, different encodings, different camera, and a covered window', async () => {
  const moved = status(); moved.value.rot[2] = 90;
  const f = fixture([null, r => { Object.assign(r, picture({ control: true })); r.window.occluded = true; }], [status(), moved]);
  const r = await f.observe({ frames: 4, everyMs: 10 });
  assert.equal(r.state, 'captured');
  assert.deepEqual(f.waits, [10, 10, 10]);
  assert.equal(r.frames[1].delta.poseChanged, true);
  assert.equal(r.frames[1].delta.sameEncodedBytes, false);
  assert.equal(r.frames[3].delta.sameEncodedBytes, true);
  for (const sample of r.frames.slice(1)) {
    assert.equal(sample.repeated, false);
    assert.equal(sample.delta.gapMs, 20);
    assert.equal(sample.delta.changed, 0);
    assert.equal(sample.delta.peak, 0);
  }
});

test('repeated or invalidated evidence is reported, not counted as zero change', async () => {
  const cases = [
    [r => { r.frame = { index: 11, ageMs: 12, clockMs: 1004 }; }, 'repeated-clock'],
    [r => { r.frame.index = 11; }, 'frame-index-not-advanced'],
    [r => { r.frame.clockMs = 900; }, 'clock-regressed'],
    [r => { r.frame.clockMs = 9999; }, 'freshness-unconfirmed'],
    [(r, s, delay) => { delay(1000); r.frame.clockMs += 1000; }, 'camera-status-too-old'],
    [r => { r.freshNote = 'no new frame'; }, 'freshness-unconfirmed'],
    [r => { delete r.frame; }, 'freshness-unconfirmed'],
    [r => { r.window.minimized = true; }, 'minimized'],
    [r => { r.window.cloaked = true; }, 'window-unavailable'],
    [r => { delete r.window; }, 'window-unavailable'],
    [r => { r.sourceWidth = 9; }, 'uncertain-client-crop'],
    [r => { r.notes = ['the crop is approximate for this frame']; }, 'uncertain-client-crop'],
    [r => { r.overlay.included = true; }, 'overlay-mismatch'],
    [r => { delete r.hdr; }, 'unknown-hdr'],
  ];
  for (const [change, issue] of cases) {
    // A picture that is only late is taken again, twice at most: here all three are.
    const r = await fixture([null, change, ...(issue === 'camera-status-too-old' ? [change, change] : [])]).observe();
    assert.equal(r.state, 'partial', issue);
    assert.equal(r.attached, 2);
    assert.ok(r.frames[1].issues.includes(issue), issue);
    assert.equal(r.frames[1].delta.skipped, 'unreliable-frame');
    assert.equal(r.frames[1].delta.changed, undefined);
  }
  const stale = await fixture().observe({ maxAgeMs: 5 });
  assert.equal(stale.state, 'partial');  // 2 ms at the helper, 6 ms at receipt
  assert.ok(stale.frames.every(f => !f.fresh));
});

test('a picture that came late on a busy computer is taken again, with the camera of its own moment', async () => {
  const r = await fixture([null, (p, s, delay) => { delay(1000); p.frame.clockMs += 1000; }]).observe();
  assert.equal(r.state, 'captured', JSON.stringify(r.frames.map(f => f.issues)));
  assert.equal(r.attached, 2);
  assert.ok(r.frames.every(f => f.fresh && !f.issues.length));
});

test('unavailable camera or a nonrendering director prevents an unqualified comparison', async () => {
  const inactive = status(); inactive.value.exists = true; inactive.value.camId = 3;
  for (const cam of [new Error('unavailable'), { state: 'verified', value: {} }, inactive, { ...status(), state: 'partial' }]) {
    const f = fixture([], [cam]);
    const before = await f.observe({ frames: 1 });
    assert.equal(before.state, 'partial');
    assert.ok(before.frames[0].issues.includes('camera-unconfirmed'));
    before.frames[0].issues.length = 0;
    const after = await f.observe({ frames: 1, previous: before });
    assert.equal(after.state, 'partial');
    assert.equal(after.frames[0].delta.skipped, 'unreliable-frame');
  }
});

test('a different window, size, overlay or tone map is not compared', async () => {
  for (const [change, issue] of [
    [r => { r.window.hwnd = '0x2'; }, 'window-or-size-changed'],
    [r => { Object.assign(r, picture({ w: 5 })); r.window.width = 5; }, 'window-or-size-changed'],
    [r => { r.hdr = { display: true, toneMapped: true, sdrWhiteNits: 80, peakNits: 500 }; }, 'composition-changed'],
  ]) {
    const r = await fixture([null, change]).observe();
    assert.equal(r.state, 'partial');
    assert.equal(r.frames[1].delta.skipped, issue);
  }
  const f = fixture();
  const previous = await f.observe({ frames: 1 });
  const result = await f.observe({ previous, frames: 1, overlay: true });
  assert.equal(result.frames[0].delta.skipped, 'composition-changed');
});

test('bad PNG or helper failure retains earlier attachments but does not silently reuse the last good sample', async () => {
  for (const failure of [Error('lost helper'), r => { r.data = ''; }, r => { r.width = 2000; },
    r => { const b = Buffer.from(r.data, 'base64'); b[44] ^= 32; r.data = b.toString('base64'); }]) {
    const f = fixture([null, failure]);
    const previous = await f.observe({ frames: 4 });
    assert.equal(previous.state, 'partial');
    assert.ok(previous.stopped);
    assert.equal(f.s.images.length, 1);
    assert.equal(f.requests.length, 2);
    const result = await f.observe({ previous, frames: 1 });
    assert.equal(result.state, 'partial');
    assert.equal(result.frames[0].delta.skipped, 'previous-capture-incomplete');
  }
});

test('bounds are enforced before I/O, and attachment limits are rechecked after I/O', async () => {
  const f = fixture();
  for (const options of [{ frames: 0 }, { frames: 5 }, { everyMs: 2001 }, { threshold: 0 }, { region: [0, 0, 0, 1] },
    { region: [0, 0, NaN, 1] }, { overlay: 'true' }, { maxWidth: Infinity }, { maxAgeMs: -1 }, { previous: {} }, { focus: 1 }])
    await assert.rejects(f.observe(options), /capture.observe/);
  assert.equal(f.requests.length, 0);
  f.s.images.push(...Array(11).fill({ data: 'abcd' }));
  const r = await f.observe();
  assert.equal(r.state, 'partial');
  assert.equal(r.frames[0].image, 12);
  assert.equal(f.s.images.length, 12);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.waits, []);
  const concurrent = fixture([(r, s) => s.images.push({ data: 'A'.repeat(8 * 1024 * 1024 - 4) })]);
  const capped = await concurrent.observe();
  assert.equal(capped.state, 'partial');
  assert.match(capped.stopped, /budget/);
  assert.equal(capped.attached, 0);
  assert.equal(concurrent.s.images.length, 1);
});

test('no simulator fallback or cross-script and copied baselines', async () => {
  const f = fixture();
  const previous = await f.observe({ frames: 1 });
  await assert.rejects(f.observe({ previous: { ...previous } }), /original/);
  f.s.images = [];
  await assert.rejects(f.observe({ previous }), /this script/);
  f.s.h.simulator = true;
  await assert.rejects(f.observe(), /simulator/);
  assert.equal(f.requests.length, 1);
  assert.equal(f.s.images.length, 0);
});

test('cancellation while waiting for a still does not attach it or start more work', async () => {
  const f = fixture([(r, s) => s.controller.abort(Error('script stopped'))]);
  f.s.controller = new AbortController();
  await assert.rejects(f.observe({ frames: 4 }), /script stopped/);
  assert.equal(f.requests.length, 1);
  assert.equal(f.s.images.length, 0);
});

test('a clock mismatch stops sampling before requesting any images', async () => {
  const f = fixture();
  f.cap.ping = () => ({ graphicsCapture: true, clockMs: 6000 });
  const r = await f.observe();
  assert.equal(r.state, 'partial');
  assert.match(r.stopped, /clock/);
  assert.equal(f.requests.length, 0);
  assert.equal(f.s.images.length, 0);
});

test('region tones use only reliable pixels and the same bounds as the change count', async () => {
  const swatches = [[0, 0, 0], [8, 8, 8], [255, 255, 255], [247, 247, 247],
    [255, 0, 0], [0, 255, 0], [0, 0, 255], [100, 100, 100]];
  const draw = control => r => Object.assign(r, picture({ control, change(pixels) {
    swatches.forEach((rgb, i) => pixels.set(rgb, (4 + i) * (control ? 4 : 3)));
  } }));
  const r = await fixture([draw(false), draw(true), r => { r.window.minimized = true; }])
    .observe({ frames: 3, region: [0, 0.21, 1, 0.59] });
  const [rgb, rgba, stale] = r.frames;
  assert.deepEqual(rgb.tones, { regionPx: [0, 1, 4, 3], pixels: 8, p05: 0, median: 54, p95: 255, nearBlack: 2, nearWhite: 2 });
  assert.deepEqual(rgba.tones, rgb.tones);
  assert.deepEqual(rgba.tones.regionPx, rgba.delta.regionPx);
  assert.equal(stale.tones, undefined);
});
