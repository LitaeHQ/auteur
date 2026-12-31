// Exercise the picture path, not lightStudy's custom-take shortcut. No game,
// capture helper or catalogue. Pass the resulting attachments to both CLIs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { decodePng } from '../../mcp/lang/modules/capture.mjs';
import { joaat } from '../../mcp/natives.mjs';

// The subject is the middle two columns on rows 1..4. The rest of the
// frame favours the wrong time if ranking ignores the requested region.
function png(subject, background) {
  function chunk(type, bytes) {
    const b = Buffer.alloc(bytes.length + 12);
    b.writeUInt32BE(bytes.length);
    b.write(type, 4);
    bytes.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
    return b;
  }
  const header = Buffer.from('00000004000000050802000000', 'hex');
  const raw = Buffer.alloc(5 * 13);
  for (let y = 0; y < 5; y++) {
    raw.fill(background, y * 13 + 1, y * 13 + 13);
    if (y) raw.fill(subject, y * 13 + 4, y * 13 + 10);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function study(t, stale = false) {
  let now = 1000, hours = 10, minutes = 42, index = 0;
  const writes = [], images = [png(70, 50), png(30, 120), png(119, 240)];
  const helper = {
    built: () => true, clockMs: () => now,
    async call(cmd, q) {
      if (cmd === 'ping') return { graphicsCapture: true, clockMs: now };
      assert.equal(cmd, 'still');
      if (q.maxWidth === 160 && !q.fresh) return { black: false };   // the look at whether the window gives a picture
      const b = images[index++];
      now += 20;
      return { data: b.toString('base64'), bytes: b.length, mimeType: 'image/png',
        width: 4, height: 5, sourceWidth: 4, sourceHeight: 5,
        frame: { index: stale && index === 3 ? 2 : index, clockMs: now - 2, ageMs: 1 },
        overlay: { requested: false, included: false }, hdr: { display: false, toneMapped: false },
        window: { hwnd: '0x1', exists: true, visible: true, minimized: false, cloaked: false, width: 4, height: 5 } };
    },
  };
  const engine = new Engine();
  engine.hello = async () => ({ pid: 123 });
  engine.bridge.connect = async () => {};
  engine.bridge.request = async op => {
    assert.equal(op, 'camera.status');
    return { state: 'verified', value: { exists: true, rendering: true, camId: 7,
      pos: [1, 2, 3], rot: [0, 0, 0], fov: 50 } };
  };
  const sleep = async ms => { now += ms; };
  for (const name of ['capture', 'lighting', 'scene_state']) {
    const mod = MODULES.find(m => m.name === name), install = mod.install;
    t.mock.method(mod, 'install', ctx => {
      if (name === 'capture') return install(ctx, helper);
      if (name === 'lighting') return install({ ...ctx, sleep });
      ctx.globals.game.clock = async () => ({ hours, minutes });
      ctx.globals.game.setClock = async (h, m) => { hours = h; minutes = m; writes.push([h, m]); };
      ctx.globals.facts.query = async () => [];
      const calls = async rows => {
        assert.deepEqual(rows.map(x => x.name), ['GET_PREV_WEATHER_TYPE_HASH_NAME', 'GET_NEXT_WEATHER_TYPE_HASH_NAME']);
        return [joaat('SUNNY'), joaat('SUNNY')];
      };
      return install({ ...ctx, calls, sleep });
    });
  }
  const r = await engine.run(`
    return await game.lightStudy([{ time: "06:15" }, { time: "12:00" }], {
      region: [0.25, 0.2, 0.75, 0.85], targetLuma: 120
    });
  `);
  assert.equal(r.ok, true, r.error);
  for (const key of ['game.lightStudy', 'game.weather', 'capture.observe']) assert.ok(r.invoked.includes(key), key);
  assert.deepEqual(writes, [[6, 15], [12, 0], [10, 42]]);
  assert.equal(r.value.restore.state, 'verified');
  assert.equal(r.value.restore.time, '10:42');
  assert.equal(r.value.semanticVerdict, null);
  assert.deepEqual(r.images.slice(0, 3).map(x => Buffer.from(x.data, 'base64')), images);
  return r;
}

test('Engine.run: a nonadvancing final helper frame cancels ranking but not clock restoration', async t => {
  const { value: r } = await study(t, true);
  assert.equal(r.state, 'partial');
  assert.equal(r.nearest, null);
  assert.equal(r.sheet, undefined);
  assert.match(r.stopped, /frame-index-not-advanced/);
  assert.deepEqual(r.takes.map(x => x.ok), [true, false]);
  assert.equal(r.takes[1].frame.delta.skipped, 'unreliable-frame');
});

test('Engine.run: regional light ranking and both terminal commands preserve numbered PNGs', async t => {
  const { value: r, images: all } = await study(t);
  assert.equal(r.state, 'verified', r.stopped);
  // After the pictures one with both hours side by side: the darker one on the left.
  assert.deepEqual(r.sheet, { image: 4, columns: 2, order: ['06:15', '12:00'] });
  const both = decodePng(Buffer.from(all[3].data, 'base64')), at = (x, y) => both.px[(y * both.width + x) * both.channels];
  assert.deepEqual([both.width, both.height, at(6, 6), at(16, 6), at(7, 7), at(17, 7)], [26, 17, 120, 240, 30, 119]);
  const images = all.slice(0, 3);
  assert.equal(r.baseline.frame.image, 1);
  assert.deepEqual(r.takes.map(x => [x.frame.image, x.frame.delta.fromImage, x.frame.delta.changed,
    x.frame.tones.median]), [[2, 1, 8, 30], [3, 2, 8, 119]]);
  assert.deepEqual([r.nearest.look.time, r.nearest.image, r.nearest.error], ['12:00', 3, 1]);

  // Replay these exact images through the terminal entry points with local
  // substitutes for the language worker and stdio server, never a live pipe.
  const cwd = mkdtempSync(join(tmpdir(), 'auteur-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'tools'));
  mkdirSync(join(cwd, 'mcp/lang'), { recursive: true });
  for (const file of ['gta-run.mjs', 'mcp-call.mjs', 'save-image.mjs'])
    copyFileSync(new URL('../' + file, import.meta.url), join(cwd, 'tools', file));
  mkdirSync(join(cwd, 'tools/lib'));
  copyFileSync(new URL('../lib/run-print.mjs', import.meta.url), join(cwd, 'tools/lib/run-print.mjs'));
  copyFileSync(new URL('../../mcp/lang/data_files.mjs', import.meta.url), join(cwd, 'mcp/lang/data_files.mjs'));
  writeFileSync(join(cwd, 'mcp/lang/host.mjs'), `
    export class LanguageHost { async run() { return { ok: true, value: {}, images: ${JSON.stringify(images)} }; } }
  `);
  writeFileSync(join(cwd, 'mcp/server.mjs'), `
    import { createInterface } from 'node:readline';
    const content = ${JSON.stringify(images.map(im => ({ type: 'image', ...im })))};
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method } = JSON.parse(line);
      if (id) console.log(JSON.stringify({ id, result: method === 'tools/call' ? { content } : {} }));
    }
  `);
  const files = new Set();
  for (const args of [['tools/gta-run.mjs', 'return 1'], ['tools/mcp-call.mjs', 'run', '{}', 'run', '{}']]) {
    const run = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 300000 });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const matches = [...run.stdout.matchAll(/image (\d+), image\/png, .*? -> (auteur-shot-[\w-]+\.png)/g)];
    assert.equal(matches.length, args.length === 2 ? 3 : 6, run.stdout);
    matches.forEach(([, number, file], i) => {
      assert.equal(Number(number), i % 3 + 1);
      assert.ok(file.endsWith('-' + number + '.png'));
      assert.deepEqual(readFileSync(join(cwd, file)), Buffer.from(images[i % 3].data, 'base64'));
      files.add(file);
    });
  }
  assert.equal(files.size, 9);
});
