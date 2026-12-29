// Proves the capture helper without the game, against test windows of its own (auteur-testwin.exe): stills and how
// fast they are once warm, the client-area crop and orientation, the overlay path against a layered window made the
// way ViceHook makes its overlay, bursts, contact sheets, a clip with sound that plays back, sound alone, a covered
// window, a resized one and a minimised one. Only windows this script starts are captured.
//
//   capture\build.bat
//   node capture\test.mjs            (writes capture\build\test-result.json)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as cap from '../mcp/capture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'build', 'test');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const wins = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`);
}

async function testWindow(args) {
  const p = spawn(path.join(HERE, 'build', 'auteur-testwin.exe'), args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const rl = readline.createInterface({ input: p.stdout });
  const lines = [];
  let wake = null;
  rl.on('line', l => { lines.push(l); wake?.(); });
  const next = async prefix => {
    for (;;) {
      const i = lines.findIndex(l => l.startsWith(prefix));
      if (i >= 0) return lines.splice(i, 1)[0];
      await new Promise(r => { wake = r; });
    }
  };
  const ready = await next('ready');
  const w = { proc: p, pid: +/pid=(\d+)/.exec(ready)[1], hwnd: /hwnd=(\S+)/.exec(ready)[1],
    send: async cmd => { p.stdin.write(cmd + '\n'); await next('done ' + cmd); await sleep(250); } };
  wins.push(w);
  await sleep(300);
  return w;
}

// A PNG as RGB rows (8-bit, colour type 2 or 6, no interlace: what WIC writes).
function readPng(file) {
  const b = fs.readFileSync(file);
  let o = 8, w = 0, h = 0, type = 0;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), kind = b.toString('latin1', o + 4, o + 8), data = b.subarray(o + 8, o + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; }
    if (kind === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0, up = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      px[y * stride + x] = v & 255;
    }
  }
  return { w, h, at: (x, y) => { const i = y * stride + x * bpp; return [px[i], px[i + 1], px[i + 2]]; } };
}
const near = (rgb, want, tol = 40) => rgb.every((v, i) => Math.abs(v - want[i]) <= tol);
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

try {
  // ---- the helper and its clock -------------------------------------------------------------------------------
  const before = cap.clockMs();
  const ping = await cap.call('ping');
  const after = cap.clockMs();
  record('helper starts and its clock is process.hrtime\'s', ping.graphicsCapture && ping.clockMs >= before - 2 && ping.clockMs <= after + 2,
    { helperClockMs: ping.clockMs, nodeBefore: Math.round(before * 10) / 10, nodeAfter: Math.round(after * 10) / 10, startMs: Math.round(after - before), initSteps: ping.initSteps });

  // ---- stills ------------------------------------------------------------------------------------------------------
  const a = await testWindow(['--overlay', '--tone', '440', '--size', '1600x900', '--at', '60,60']);
  let t = cap.clockMs();
  const cold = await cap.call('still', { pid: a.pid, out: path.join(OUT, 'cold.jpg') });
  const coldMs = cap.clockMs() - t;
  const warm = [];
  let last;
  for (let i = 0; i < 20; i++) {
    t = cap.clockMs();
    last = await cap.call('still', { pid: a.pid, maxWidth: 1280 });  // returned as bytes (base64), as shot() takes it
    warm.push(cap.clockMs() - t);
  }
  record('warm still under 150 ms (1600x900 window, 1280 wide JPEG, bytes returned)', Math.max(...warm) < 150,
    { coldMs: Math.round(coldMs), coldSteps: cold.steps, coldWarmupMs: cold.warmupMs, warmMedianMs: Math.round(median(warm) * 10) / 10, warmMaxMs: Math.round(Math.max(...warm) * 10) / 10, steps: last.steps, jpegBytes: last.bytes });
  const full = [];
  for (let i = 0; i < 5; i++) { t = cap.clockMs(); await cap.call('still', { pid: a.pid, maxWidth: 1600, quality: 90 }); full.push(cap.clockMs() - t); }
  record('warm still at full size (1600 wide)', Math.max(...full) < 150, { medianMs: Math.round(median(full) * 10) / 10 });

  // A window the size the game runs at here (near 4K): the GPU halves the frame before it is read back.
  const big = await testWindow(['--overlay', '--size', '3200x1700', '--at', '20,20']);
  await cap.call('still', { pid: big.pid });
  const bigMs = [];
  let bigLast;
  for (let i = 0; i < 10; i++) { t = cap.clockMs(); bigLast = await cap.call('still', { pid: big.pid, maxWidth: 1280, out: path.join(OUT, 'big.jpg') }); bigMs.push(cap.clockMs() - t); }
  record('warm still of a 3200x1700 window, 1280 wide, under 150 ms', Math.max(...bigMs) < 150,
    { medianMs: Math.round(median(bigMs) * 10) / 10, maxMs: Math.round(Math.max(...bigMs) * 10) / 10, steps: bigLast.steps, size: [bigLast.width, bigLast.height], overlay: bigLast.overlay.included });
  // The game here is 3840x2160 with HDR on: 16-bit float frames, tone-mapped. Forced on this SDR display to time it.
  await cap.call('still', { pid: big.pid, hdr: 'force' });
  const hdrMs = [];
  let hdrLast;
  for (let i = 0; i < 8; i++) { t = cap.clockMs(); hdrLast = await cap.call('still', { pid: big.pid, maxWidth: 1280, hdr: 'force' }); hdrMs.push(cap.clockMs() - t); }
  record('warm HDR (16-bit float, tone-mapped) still of a 3200x1700 window under 150 ms', Math.max(...hdrMs) < 150 && hdrLast.hdr.toneMapped,
    { medianMs: Math.round(median(hdrMs) * 10) / 10, maxMs: Math.round(Math.max(...hdrMs) * 10) / 10, steps: hdrLast.steps });
  await big.send('quit');

  // ---- crop, orientation and the overlay ------------------------------------------------------------------------
  const withOv = await cap.call('still', { pid: a.pid, format: 'png', maxWidth: 1600, out: path.join(OUT, 'overlay-on.png') });
  const noOv = await cap.call('still', { pid: a.pid, format: 'png', maxWidth: 1600, overlay: false, out: path.join(OUT, 'overlay-off.png') });
  const on = readPng(withOv.path), off = readPng(noOv.path);
  record('client area only, top-down', on.w === 1600 && on.h === 900 && near(on.at(10, 40), [0, 0, 255]) && near(on.at(10, 860), [0, 255, 0]),
    { size: [on.w, on.h], topLeft: on.at(10, 40), bottomLeft: on.at(10, 860) });
  record('overlay window composited (opaque and half-transparent parts)', withOv.overlay.included && near(on.at(280, 80), [255, 0, 255]) && !near(off.at(280, 80), [255, 0, 255])
    && on.at(280, 140)[1] > off.at(280, 140)[1] + 40,
    { included: withOv.overlay.included, detail: withOv.overlay.detail, withOverlay: on.at(280, 80), without: off.at(280, 80), band: [on.at(280, 140), off.at(280, 140)] });
  record('overlay: false reports it left out', noOv.overlay.included === false && /left out/.test(noOv.overlay.note || ''), noOv.overlay);
  await a.send('overlay off');
  const hidden = await cap.call('still', { pid: a.pid, format: 'png', out: path.join(OUT, 'overlay-hidden.png') });
  record('a hidden overlay is reported as not shown', !hidden.overlay.included && /no overlay window/.test(hidden.overlay.note || ''), hidden.overlay);
  await a.send('overlay on');

  // ---- HDR path (forced on this display: 16-bit float frames, tone-mapped) ------------------------------------
  const hdr = await cap.call('still', { pid: a.pid, format: 'png', hdr: 'force', out: path.join(OUT, 'hdr-forced.png') });
  const hp = readPng(hdr.path);
  record('16-bit float capture is tone-mapped and says so', hdr.hdr.toneMapped && near(hp.at(10, 40), [0, 0, 255], 60) && near(hp.at(280, 80), [255, 0, 255], 60),
    { hdr: hdr.hdr, topLeft: hp.at(10, 40), overlay: hp.at(280, 80), ms: hdr.ms });

  // ---- burst ---------------------------------------------------------------------------------------------------
  const burst = await cap.call('burst', { pid: a.pid, count: 8, intervalMs: 100, maxWidth: 640, outDir: OUT, prefix: 'burst' }, { timeoutMs: 20000 });
  const offsets = burst.frames.map(f => f.offsetMs);
  const spacingOk = burst.frames.every((f, i) => Math.abs(f.offsetMs - i * 100) < 30);
  record('burst: 8 frames 100 ms apart, files written', burst.frames.length === 8 && spacingOk && burst.frames.every(f => fs.existsSync(f.path)),
    { offsets, frameClock: burst.frames.map(f => Math.round(f.clockMs - burst.frames[0].clockMs)), stats: burst.stats });
  const burst0 = await cap.call('burst', { pid: a.pid, count: 10, intervalMs: 0, maxWidth: 480, outDir: OUT, prefix: 'every' }, { timeoutMs: 20000 });
  record('burst every new frame: no repeats', burst0.frames.length === 10 && burst0.stats.repeated === 0, burst0.stats);

  // ---- contact sheet -------------------------------------------------------------------------------------------
  const sheet = await cap.call('sheet', { pid: a.pid, count: 9, intervalMs: 150, width: 1500, out: path.join(OUT, 'sheet.jpg') }, { timeoutMs: 20000 });
  record('contact sheet: 9 frames in one 3x3 picture', sheet.columns === 3 && sheet.rows === 3 && sheet.frames.length === 9 && fs.existsSync(sheet.path),
    { size: [sheet.width, sheet.height], bytes: sheet.bytes, ms: sheet.ms, stats: sheet.stats });

  // ---- sound alone ---------------------------------------------------------------------------------------------
  const snd = await cap.call('sound', { pid: a.pid, seconds: 2, out: path.join(OUT, 'sound.wav') }, { timeoutMs: 20000 });
  record('sound of the process alone (440 Hz at about -26 dBFS)', snd.sound.present && Math.abs(snd.sound.peakDb + 26) < 3 && fs.statSync(snd.path).size > 300000,
    { sound: snd.sound, ms: snd.ms, packets: snd.packets });

  // ---- clip ------------------------------------------------------------------------------------------------------
  const clipPath = path.join(OUT, 'clip.mp4');
  const st = await cap.call('clipStart', { pid: a.pid, out: clipPath, fps: 30, maxSeconds: 20, maxWidth: 1280 });
  await sleep(1500);
  const mid = await cap.call('still', { pid: a.pid, maxWidth: 320 });  // a still while recording
  await sleep(1500);
  const stop = (await cap.call('clipStop', { clip: st.clip }, { timeoutMs: 60000 })).result;
  record('clip: MP4 with H.264 and AAC, about 3 s at 30 fps, sound heard', stop.file.ok && stop.file.hasAudio && Math.abs(stop.file.videoFrames - 90) <= 8
    && stop.sound.present && Math.abs(stop.file.durationMs - 3000) < 300 && Math.abs(stop.file.audioMs - stop.file.durationMs) < 200,
    { start: { size: [st.width, st.height], sound: st.sound, encoder: st.encoder }, frames: stop.frames, sound: stop.sound, file: stop.file, bytes: stop.bytes, stillWhileRecordingMs: mid.ms });
  const cs = await cap.call('clipSheet', { path: clipPath, out: path.join(OUT, 'clip-sheet.png'), format: 'png', sheetFrames: 4, sheetWidth: 1300 }, { timeoutMs: 60000 });
  const csp = readPng(cs.path);
  // Tile 1 starts at (4, 4) and is about 362 high: its bottom-left corner holds the green block (the clip is not
  // upside down), and the overlay's magenta block was recorded too.
  record('clip decodes: contact sheet from the file, the right way up, overlay recorded', cs.decodedFrames === 4 && near(csp.at(10, 350), [0, 255, 0], 60)
    && near(csp.at(110, 30), [255, 0, 255], 60),
    { decodedFrames: cs.decodedFrames, atMs: cs.atMs, tileBottomLeft: csp.at(10, 350), tileOverlay: csp.at(110, 30) });
  const auto = await cap.call('clipStart', { pid: a.pid, out: path.join(OUT, 'clip-auto.mp4'), fps: 15, maxSeconds: 1, audio: false });
  await sleep(2500);
  const autoStop = (await cap.call('clipStop', { clip: auto.clip }, { timeoutMs: 60000 })).result;
  record('a clip that reaches its maximum ends by itself and plays', /maximum/.test(autoStop.stopped) && autoStop.file.ok && !autoStop.file.hasAudio && Math.abs(autoStop.file.videoFrames - 15) <= 2,
    { stopped: autoStop.stopped, file: autoStop.file, sound: autoStop.sound });

  // 800x600 with the 16:9 picture in its middle: 75 black rows above and below are not the picture. The same window without them is whole.
  // In a window of its own: Windows does not bring a part up to date that another window covers.
  const d = await testWindow(['--size', '800x600', '--at', '60,60']);
  await d.send('bars on');
  await sleep(300);
  const barred = await cap.call('still', { pid: d.pid, format: 'png', maxWidth: 2000, overlay: false, out: path.join(OUT, 'bars.png') });
  const small = await cap.call('still', { pid: d.pid, format: 'png', maxWidth: 200, overlay: false });
  await d.send('bars off');
  await sleep(300);
  const bare = await cap.call('still', { pid: d.pid, format: 'png', maxWidth: 2000, overlay: false });
  const bp = readPng(barred.path);
  record('black bars around the picture are cut away, and only those', barred.sourceWidth === 800 && barred.sourceHeight === 450 && barred.bars?.top === 75 && barred.bars.bottom === 75 && barred.window.height === 600 &&
    !near(bp.at(400, 1), [0, 0, 0], 20) && !near(bp.at(400, 448), [0, 0, 0], 20) && small.height === 113 && !bare.bars && bare.sourceHeight === 600,
    { source: [barred.sourceWidth, barred.sourceHeight], bars: barred.bars, small: [small.width, small.height], bare: bare.sourceHeight });
  await d.send('quit');

  // ---- a covered window, a resized one, a minimised one -------------------------------------------------------
  const b = await testWindow(['--size', '700x500', '--at', '400,300']);
  await sleep(400);
  const covered = await cap.call('still', { pid: a.pid, format: 'png', maxWidth: 1600, overlay: false, out: path.join(OUT, 'covered.png') });
  const cp = readPng(covered.path);
  // The other test window lies over (about) client (330..1030, 210..710); the picture still shows window A there
  // (coveredBy names the first window found above it, which may be another program's on this desktop).
  record('a covered window is reported, and its own picture is taken', covered.window.occluded && !near(cp.at(500, 400), [0, 0, 255], 30),
    { window: covered.window, under: cp.at(500, 400) });
  await b.send('quit');

  await a.send('resize 1024 576');
  await sleep(300);
  const resized = await cap.call('still', { pid: a.pid, format: 'png', maxWidth: 2000, out: path.join(OUT, 'resized.png') });
  const rp = readPng(resized.path);
  record('a resized window gives the new size', resized.sourceWidth === 1024 && resized.sourceHeight === 576 && rp.w === 1024 && near(rp.at(10, 540), [0, 255, 0]),
    { source: [resized.sourceWidth, resized.sourceHeight], notes: resized.notes });

  await a.send('min');
  await sleep(300);
  const mini = await cap.call('still', { pid: a.pid, maxWidth: 320 });
  record('a minimised window (warm capture) is reported as such, with its last picture', mini.window.minimized === true && /minimised/.test((mini.notes || []).join(' ')),
    { window: mini.window, frameAgeMs: mini.frame.ageMs, notes: mini.notes });
  await a.send('restore');

  const c = await testWindow(['--size', '640x360', '--at', '200,200']);
  await c.send('min');
  await sleep(300);
  let coldMin = null;
  try { await cap.call('still', { pid: c.pid }); } catch (e) { coldMin = e.message; }
  record('a minimised window never captured says to restore it', /minimised/.test(coldMin || ''), { error: coldMin });
  await c.send('quit');

  // ---- through the language's client, as shot() uses it: the window gone --------------------------------------
  await a.send('quit');
  await sleep(300);
  let gone = null;
  try { await cap.call('still', { pid: a.pid }); } catch (e) { gone = e.message; }
  record('a closed window gives a reason', /no visible window|does not exist|gone/.test(gone || ''), { error: gone });
} catch (e) {
  record('test run', false, { error: e.stack || e.message });
} finally {
  for (const w of wins) { try { w.proc.stdin.write('quit\n'); } catch { /* gone */ } }
  cap.shutdown();
}
const passed = results.filter(r => r.ok).length;
fs.writeFileSync(path.join(HERE, 'build', 'test-result.json'), JSON.stringify({ at: new Date().toISOString(), passed, failed: results.length - passed, results }, null, 2));
console.log(`\n${passed} of ${results.length} passed`);
process.exitCode = passed === results.length ? 0 : 1;
