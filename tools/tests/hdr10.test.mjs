// The game's own HDR10 frames through the capture helper's own code: made-up frames of known nits in, and out come the
// measured peak, a tone-mapped picture and a PNG that still holds the nits. Skipped without Visual Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { measureHdr, nitsToPq, pqToNits, readHdrPng } from '../../mcp/lang/hdr_png.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.join(ROOT, 'capture');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const near = (a, b, share, what) => assert.ok(Math.abs(a - b) <= Math.max(0.02, b * share), `${what}: ${a}, not ${b}`);

test('the PQ curve has the values of the standard', () => {
  for (const [nits, e] of [[0, 0], [100, 0.5081], [203, 0.5807], [1000, 0.7518], [4000, 0.9026], [10000, 1]]) {
    assert.ok(Math.abs(nitsToPq(nits) - e) < 1e-4, `${nits} nits: ${nitsToPq(nits)}`);
    near(pqToNits(nitsToPq(nits)), nits, 1e-6, 'and back');
  }
});

test('HDR10 frames of known nits', { skip: studio ? false : 'no Visual Studio compiler here' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-hdr10-')), exe = path.join(dir, 'hdr10.exe'), bat = path.join(dir, 'build.bat');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /MP /std:c++20 /O2 /EHsc /MT /utf-8 /W3 /permissive- /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /I"${SRC}" "${path.join(import.meta.dirname, 'native/hdr10.cpp')}" "${path.join(SRC, 'common.cpp')}" /Fe:hdr10.exe /link user32.lib gdi32.lib ole32.lib oleaut32.lib windowscodecs.lib runtimeobject.lib winmm.lib`].join('\r\n'));
  const made = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  assert.ok(fs.existsSync(exe), 'it does not build: ' + (made.stdout + made.stderr).slice(-3000));
  let k = 0;
  // pixels: [r, g, b] in nits of BT.2020 light
  const run = (pixels, w, white = 203) => {
    const raw = Buffer.alloc(pixels.length * 4), file = path.join(dir, `f${++k}`);
    pixels.forEach((p, i) => { const [r, g, b] = p.map(n => Math.round(nitsToPq(n) * 1023)); raw.writeUInt32LE((0xC0000000 | b << 20 | g << 10 | r) >>> 0, i * 4); });
    fs.writeFileSync(file, raw);
    const out = spawnSync(exe, [file, w, pixels.length / w, white, file + '.png'].map(String), { encoding: 'utf8', timeout: 20000 });
    assert.equal(out.status, 0, out.stderr);
    const rows = out.stdout.trim().split(/\r?\n/).map(l => l.split(' ').map(Number));
    return { peak: rows[0][0], above: rows[0][1], averaged: rows[1][0], sdr: rows.slice(2), file: readHdrPng(file + '.png'), bytes: fs.readFileSync(file + '.png') };
  };
  const grey = n => [n, n, n];

  for (const top of [1000, 4000]) await t.test(`a ramp to ${top} nits is measured, kept and shown`, () => {
    const nits = Array.from({ length: 64 }, (_, i) => top * (i / 63) ** 3), r = run(nits.map(grey), 64);
    near(r.peak, top, 0.006, 'the peak');  // half a step of 10 bits
    assert.equal(r.above, Math.round(nits.filter(n => n > 204).length / 64 * 1e6) / 1e6);
    nits.forEach((n, i) => near(pqToNits(r.file.px[i * 3] / 65535), n, 0.012, `pixel ${i} in the file`));
    const m = measureHdr(r.file);
    near(m.peakNits, r.peak, 0.001, 'the file and the measurement agree');
    assert.deepEqual([m.aboveWhite, m.brightestAt[0] > 0.98], [r.above, true]);
    assert.ok(r.sdr.every((p, i) => !i || p[0] >= r.sdr[i - 1][0]), 'brighter is never shown darker');
    assert.ok(r.sdr.every(([a, b, c]) => Math.max(a, b, c) - Math.min(a, b, c) <= 1), 'grey stays grey');
    assert.equal(r.sdr.at(-1)[0], 255);
  });

  await t.test('a frame no brighter than SDR white has nothing above it', () => {
    const r = run([0, 1, 50, 100, 150, 202, 203, 203].map(grey), 8);
    near(r.peak, 203, 0.006, 'the peak');
    assert.equal(r.above, 0);
    assert.equal(measureHdr(r.file).aboveWhite, 0);
  });
  await t.test('below 80% of white it looks as SDR does', () => {
    const list = [2, 10, 40, 80, 120, 160], srgb = v => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), r = run(list.map(grey), 6);
    list.forEach((n, i) => assert.ok(Math.abs(r.sdr[i][0] - srgb(n / 203)) <= 1.5, `${n} nits became ${r.sdr[i][0]}, not ${srgb(n / 203)}`));
  });
  await t.test('the red of an SDR screen, written in BT.2020, comes back as that red', () => {
    const r = run(Array(2).fill([0.627404, 0.069097, 0.016391].map(v => v * 150)), 2), [a, b, c] = r.sdr[0];
    assert.ok(a > 215 && b <= 12 && c <= 12, `${a} ${b} ${c}`);
  });
  await t.test('made smaller, light is averaged and not its steps', () => near(run([1000, 0].map(grey), 2).averaged, 500, 0.01, 'half of 1000 nits'));
  await t.test('the file says what it is', () => {
    const { bytes, file } = run([grey(500), grey(5)], 2), at = bytes.indexOf('cICP');
    assert.deepEqual(file.cicp, [9, 16, 0, 1]);
    assert.ok(at > 0 && at < bytes.indexOf('IDAT') && bytes.indexOf('gAMA') < 0 && bytes.indexOf('sRGB') < 0);
    assert.equal(bytes.readUInt32BE(at + 8), zlib.crc32(bytes.subarray(at, at + 8)), 'its checksum');
  });
});
