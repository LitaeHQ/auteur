// Fixed-pose synthetic PNGs, not footage or a renderer. The same script receives
// ordinary capture.observe attachments; no colour data comes from the game bridge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { Engine } from '../../mcp/lang/engine.mjs';
import { byName } from '../../mcp/lang/api.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install } from '../../mcp/lang/modules/capture.mjs';

const width = 20, height = 10, grey = [100, 100, 100], pink = [240, 48, 168], red = [255, 0, 0];
const boxes = { target: [0, 0, 0.5, 1], control: [0.5, 0, 1, 1], colour: 'pink' };
function png(target = grey, control = grey, rgba = false) {
  function chunk(name, body) {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length); b.write(name, 4); body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  }
  const header = Buffer.alloc(13), rows = [];
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = rgba ? 6 : 2;
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) {
      const swatch = x < width / 2 ? target : control;
      rows.push(...(typeof swatch === 'function' ? swatch(y * 10 + x % 10) : swatch));
      if (rgba) rows.push(255);
    }
  }
  const b = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
  return { data: b.toString('base64'), bytes: b.length, width, height, sourceWidth: width, sourceHeight: height };
}

function fixture(sequence) {
  const s = { h: { pid: 7, instance: 'a', game_build: 123 }, images: [] };
  let now = 1000, i = 0;
  const cap = {
    built: () => true, clockMs: () => now,
    async call(cmd, q) {
      if (cmd === 'ping') return { graphicsCapture: true, clockMs: now };
      assert.equal(cmd, 'still');
      if (q.maxWidth === 160 && !q.fresh) return { black: false };   // the look at whether the window gives a picture
      const sample = sequence[i++];
      if (sample instanceof Error) throw sample;
      const r = { ...png(sample.target, sample.control, i % 2 === 0), mimeType: 'image/png',
        frame: { index: i, clockMs: now + 5, ageMs: 1 },
        window: { hwnd: '0x1', exists: true, minimized: false, visible: true, cloaked: false, width, height },
        overlay: { requested: q.overlay, included: q.overlay }, hdr: { display: false, toneMapped: false } };
      now += 10;
      sample.tweak?.(r);
      return r;
    },
  };
  const req = async op => {
    assert.equal(op, 'camera.status');
    return { ok: true, state: 'verified', value: { exists: true, rendering: true, camId: 7,
      pos: [1, 2, 3], rot: [0, 0, sequence[i]?.yaw ?? 0], fov: 50 } };
  };
  const { globals: { capture } } = install({ s, GtaError: Error, req }, cap);
  function engine(t) {
    const e = new Engine();
    e.hello = async () => s.h;
    e.bridge.connect = async () => {};
    e.bridge.request = req;
    t.mock.method(MODULES.find(m => m.name === 'capture'), 'install', ctx => install(ctx, cap));
    return e;
  }
  return { s, engine, shot: (opts = {}) => capture.observe({ frames: 1, ...opts }), compare: capture.colourChange };
}

test('Engine.run: the published example compares three originals across RGB and RGBA without a semantic verdict', async t => {
  const f = fixture([{}, { target: pink }, {}]);
  const result = await f.engine(t).run(byName.get('capture.colourChange').example);
  assert.equal(result.ok, true, result.error);
  assert.ok(result.invoked.includes('capture.colourChange'));
  assert.equal(result.images.length, 3);
  const r = result.value;
  assert.equal(r.state, 'measured');
  assert.equal(r.semanticVerdict, null);
  assert.deepEqual(r.images, [1, 2, 3]);
  assert.deepEqual(r.frames.map(frame => frame.image), r.images);
  assert.match(r.frames[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.score, 1);
  assert.equal(r.isolatedGain, true);
  assert.equal(r.backToBaseline, true);
  assert.equal(r.applied.target.gained, 16);
  assert.equal(r.applied.control.drifted, 0);
  assert.equal(r.restoration.target.drifted, 0);
  assert.doesNotMatch(JSON.stringify(r), /iVBOR/);
});

test('responsive to tint, not brightness, pre-existing hue, removed complementary tint, or the wrong direction', async () => {
  for (const [from, to] of [[grey, [220,220,220]], [pink, pink], [[120,24,84], pink], [grey, red], [[0,230,0], grey], [grey, [104,98,102]]]) {
    const f = fixture([{ target: from }, { target: to }]);
    const r = f.compare({ ...boxes, before: await f.shot(), after: await f.shot() });
    assert.equal(r.score, 0, String(to));
    assert.equal(r.isolatedGain, false);
    assert.equal(r.backToBaseline, null);
  }
  const f = fixture([{}, { target: i => i < 24 ? pink : grey, control: i => i < 5 ? pink : grey }]);
  const options = { ...boxes, before: await f.shot(), after: await f.shot() };
  const r = f.compare(options);
  assert.equal(r.applied.target.gained, 24);
  assert.equal(r.applied.control.gained, 5);
  assert.equal(r.score, 0.19);
  assert.equal(r.isolatedGain, false);
  assert.equal(f.compare({ ...options, minFraction: 0.19 }).isolatedGain, true);
  assert.equal(f.compare({ ...options, maxDrift: 0.04 }).score, null);
  assert.equal(f.compare({ ...options, colour: '#ff33b3' }).score, 0.19);
});

test('the threshold includes exactly a 20 percentage-point advantage after subtracting the witness', async () => {
  const f = fixture([{}, { target: i => i < 21 ? pink : grey, control: i => i < 1 ? pink : grey }]);
  const r = f.compare({ ...boxes, before: await f.shot(), after: await f.shot() });
  assert.equal(r.isolatedGain, true);
  assert.equal(r.score, 0.2);
});

test('global changes, witness movement and failed undo are not usable gains', async () => {
  for (const control of [pink, [130, 130, 130], red]) {
    const f = fixture([{}, { target: pink, control }, {}]);
    const r = f.compare({ ...boxes, before: await f.shot(), after: await f.shot(), restored: await f.shot() });
    assert.equal(r.state, 'measured');
    assert.equal(r.score, null);
    assert.equal(r.isolatedGain, false);
    assert.equal(r.backToBaseline, true);
    assert.match(r.issues[0], /control drifted/);
  }
  for (const restored of [{ target: pink }, { control: red }]) {
    const f = fixture([{}, { target: pink }, restored]);
    const r = f.compare({ ...boxes, before: await f.shot(), after: await f.shot(), restored: await f.shot() });
    assert.equal(r.backToBaseline, false);
    assert.equal(r.score, null);
    assert.equal(r.isolatedGain, false);
    assert.match(r.issues[0], /baseline/);
  }
});

test('clock, pose, crop, process, tone-map and overlay guards fail closed even for tampered reports', async () => {
  for (const [sample, opts, issue] of [
    [{ yaw: 2 }, {}, /camera-pose/],
    [{ tweak: r => { r.frame.index = 1; } }, {}, /sequential/],
    [{ tweak: r => { r.frame.ageMs = 501; } }, {}, /unreliable/],
    [{ tweak: r => { r.window.hwnd = '0x2'; } }, {}, /window/],
    [{ tweak: r => { r.hdr = { display: true, toneMapped: true, sdrWhiteNits: 80, peakNits: 500 }; } }, {}, /composition/],
    [{}, { overlay: true }, /overlay/],
    [Error('lost helper'), {}, /incomplete/],
  ]) {
    const f = fixture([{}, sample instanceof Error ? sample : { ...sample, target: pink }]);
    const before = await f.shot(), after = await f.shot(opts);
    after.state = 'captured'; after.frames = before.frames;
    const r = f.compare({ before, after, ...boxes });
    assert.equal(r.score, null);
    assert.equal(r.isolatedGain, null);
    assert.equal(r.state, 'partial');
    assert.match(r.issues[0], issue);
  }
  const f = fixture([{}, { target: pink }, {}]);
  const before = await f.shot(), after = await f.shot();
  f.s.h.instance = 'b';
  const restored = await f.shot();
  assert.match(f.compare({ before, after, restored, ...boxes }).issues[0], /session/);
  assert.match(f.compare({ before: after, after: before, ...boxes }).issues[0], /sequential/);
  assert.match(f.compare({ before, after: before, ...boxes }).issues[0], /sequential/);
});

test('requires original script identities, disjoint pixel boxes and meaningful chroma and thresholds', async () => {
  const f = fixture([{}, { target: pink }]);
  const before = await f.shot(), after = await f.shot();
  for (const bad of [{ before: { ...before } }, { restored: null }, { colour: 'white' }, { colour: [1, 0, 0, 0.5] },
    { colour: [999, 0, 0] }, { colour: [1,,0] }, { minGain: 11 }, { minFraction: Infinity }, { maxDrift: NaN },
    { minFraction: 0.03 }, { target: [0, 0, 0.01, 1] }, { control: [0, 0, 1, 1] }, { control: [,,1,1] },
    { target: [0, 0, 0.51, 1], control: [0.53, 0, 1, 1] }, { color: 'pink' }, { unknown: true }])
    assert.throws(() => f.compare({ before, after, ...boxes, ...bad }), /capture.colourChange/);
  const alias = f.compare({ before, after, target: boxes.target, control: boxes.control, color: [255,51,179] });
  assert.equal(alias.isolatedGain, true);
  f.s.images = [];
  assert.throws(() => f.compare({ before, after, ...boxes }), /this script/);
});

test('real intent.correct keeps a local gain only after restoring a candidate that also tinted its control', async t => {
  const f = fixture([{}, {}, { target: pink, control: pink }, {}, { target: pink }, {}]);
  const result = await f.engine(t).run(`
    const before = await capture.observe({ frames: 1 });
    const spec = { before, target: [0,0,0.5,1], control: [0.5,0,1,1], colour: "pink" };
    let choice = 0;
    const read = async () => {
      const after = await capture.observe({ frames: 1, previous: before });
      const r = capture.colourChange({ ...spec, after });
      if (r.score === null) throw Error(r.issues.join(", "));
      return r.score;
    };
    const r = await intent.correct([{ name: "target tint", read, want: { min: 0.2 },
      fix: (got, n, { journal }) => {
        const old = choice; journal.add("edit", () => { choice = old }); choice = n;
      }
    }], { keepBest: true, settleMs: 0, maxAttempts: 2 });
    const kept = choice; await intent.undo(r.undo);
    return [r.ok, r.bestAttempt, r.rounds[0].accepted, r.rounds[0].rollback.ok, kept, choice, await read()];
  `);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual([...result.value], [true, 2, false, true, 2, 0, 0]);
  assert.equal(result.images.length, 6);
});
