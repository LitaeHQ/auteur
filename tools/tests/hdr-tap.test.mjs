// The whole way of a game's own frame, without a game: a stand-in shares made-up frames as the addon does, and the capture
// helper itself (capture/build, or the program AUTEUR_CAPTURE_EXE names) takes a still of them. HDR10 frames must keep
// their nits; SDR frames must come out as they went in, to the bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { measureHdr, nitsToPq, pqToNits, readHdrPng } from '../../mcp/lang/hdr_png.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..'), HELPER = process.env.AUTEUR_CAPTURE_EXE || path.join(ROOT, 'capture/build/auteur-capture.exe');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const PQ = 13, SDR = 1, UNKNOWN = 0, RGBA8 = 28, RGB10 = 24;

// An 8-bit RGB PNG, as [r, g, b] triples in a row.
function png8(b) {
  let w, h, data = [];
  for (let i = 8; i + 12 <= b.length; i += b.readUInt32BE(i) + 12) {
    const kind = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + b.readUInt32BE(i));
    if (kind === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); assert.deepEqual([d[8], d[9]], [8, 2]); }
    if (kind === 'IDAT') data.push(d);
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), row = w * 3, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < row; x++) {
    const f = raw[y * (row + 1)], a = x > 2 ? out[y * row + x - 3] : 0, u = y ? out[(y - 1) * row + x] : 0, c = x > 2 && y ? out[(y - 1) * row + x - 3] : 0;
    const p = a + u - c, [pa, pb, pc] = [a, u, c].map(v => Math.abs(p - v));
    out[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
  }
  return { w, h, px: out };
}

test('the game\'s own frames, HDR and SDR, through the capture helper', { skip: !studio ? 'no Visual Studio compiler here' : !fs.existsSync(HELPER) ? 'the capture helper is not built' : false }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-taptest-')), exe = path.join(dir, 'faketap.exe'), bat = path.join(dir, 'build.bat');
  const helper = spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), waiting = new Map();
  readline.createInterface({ input: helper.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
  let id = 0;
  const call = q => new Promise((done, no) => { waiting.set(++id, done); setTimeout(no, 15000, new Error('no answer')).unref(); helper.stdin.write(JSON.stringify({ id, ...q }) + '\n'); });
  t.after(async () => { helper.stdin.end(); await new Promise(r => helper.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++20 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS "${path.join(import.meta.dirname, 'native/faketap.cpp')}" /Fe:faketap.exe /link d3d11.lib dxgi.lib dxguid.lib`].join('\r\n'));
  const made = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  assert.ok(fs.existsSync(exe), 'it does not build: ' + (made.stdout + made.stderr).slice(-3000));

  const W = 64, H = 32;
  let n = 0;
  const still = async (words, format, space, q = {}) => {
    const raw = path.join(dir, `in${++n}`), out = path.join(dir, `out${n}.png`), hdrOut = path.join(dir, `hdr${n}.png`);
    fs.writeFileSync(raw, Buffer.from(Uint32Array.from(words).buffer));
    const game = spawn(exe, [raw, W, H, format, space].map(String), { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    try {
      const pid = Number(await new Promise((r, no) => { game.stdout.once('data', d => r(String(d))); game.once('exit', c => no(new Error('the stand-in ended: ' + c))); }));
      const r = await call({ cmd: 'still', pid, tap: true, overlay: false, format: 'png', maxWidth: 4096, out, hdrOut, ...q });
      assert.ok(r.ok !== false, JSON.stringify(r));
      return { r, sdr: png8(fs.readFileSync(out)), hdrOut };
    } finally { game.stdin.end(); await new Promise(r => game.exitCode !== null ? r() : game.once('exit', r)); }
  };
  const pq = nits => { const v = Math.round(nitsToPq(nits) * 1023); return (0xC0000000 | v << 20 | v << 10 | v) >>> 0; };
  const spread = i => (i * 2654435761) >>> 0;  // every pixel another colour

  for (const top of [1000, 4000]) await t.test(`HDR10: a ramp to ${top} nits`, async () => {
    const nits = Array.from({ length: W * H }, (_, i) => top * ((i % W) / (W - 1)) ** 3), { r, hdrOut } = await still(nits.map(pq), RGB10, PQ);
    const { display, frames, toneMapped, sdrWhiteNits, peakNits, kept } = r.hdr;
    assert.deepEqual([typeof display, frames, toneMapped, sdrWhiteNits, kept.saved, kept.width], ['boolean', true, true, 203, true, W]);
    assert.ok(Math.abs(peakNits - top) < top * 0.006, 'the peak: ' + peakNits);
    const file = readHdrPng(hdrOut), m = measureHdr(file);
    assert.ok(Math.abs(m.peakNits - peakNits) < 1 && Math.abs(m.aboveWhite - r.hdr.aboveWhite) < 1e-5, JSON.stringify(m));
    nits.forEach((v, i) => { const got = pqToNits(file.px[i * 3] / 65535); assert.ok(Math.abs(got - v) <= Math.max(0.02, v * 0.012), `pixel ${i}: ${got}, not ${v}`); });
  });
  await t.test('SDR, 8 bits a colour: unchanged to the bit, and no HDR is claimed', async () => {
    const words = Array.from({ length: W * H }, (_, i) => (spread(i) | 0xFF000000) >>> 0), { r, sdr, hdrOut } = await still(words, RGBA8, SDR);
    assert.deepEqual([r.hdr.frames, r.hdr.toneMapped, 'peakNits' in r.hdr, r.hdr.kept.saved, fs.existsSync(hdrOut)], [false, false, false, false, false]);
    assert.deepEqual([sdr.w, sdr.h], [W, H]);
    words.forEach((v, i) => assert.deepEqual([...sdr.px.subarray(i * 3, i * 3 + 3)], [v & 255, v >>> 8 & 255, v >>> 16 & 255]));
  });
  await t.test('on a screen in HDR mode, 10 bits of a colour space nobody saw being set are read as HDR10, and that is said', async () => {
    const { r } = await still(Array.from({ length: W * H }, () => pq(600)), RGB10, UNKNOWN, { hdr: 'force' });
    assert.deepEqual([r.hdr.frames, Math.round(r.hdr.peakNits / 10), r.notes.length], [true, 60, 1]);
    assert.match(r.notes[0], /nobody saw .* HDR10, because/);
    // One that was seen to be SDR stays SDR there.
    assert.equal((await still(Array.from({ length: W * H }, () => pq(600)), RGB10, SDR, { hdr: 'force' })).r.hdr.frames, false);
  });
  await t.test('SDR in 10 bits a colour is no HDR: its upper 8 bits come out', async () => {
    for (const space of [SDR, UNKNOWN]) {
      const words = Array.from({ length: W * H }, (_, i) => spread(i)), { r, sdr } = await still(words, RGB10, space);
      assert.deepEqual([r.hdr.frames, r.hdr.toneMapped, (r.notes || []).some(x => /colour space/.test(x))], [false, false, space === UNKNOWN]);
      words.forEach((v, i) => assert.deepEqual([...sdr.px.subarray(i * 3, i * 3 + 3)], [v >>> 2 & 255, v >>> 12 & 255, v >>> 22 & 255]));
    }
  });
});
