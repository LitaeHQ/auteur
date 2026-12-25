// What a picture of an HDR screen becomes: the capture helper's own code (capture/common.cpp) on a made-up HDR frame, see
// tools/tests/native/hdr.cpp. The computer Auteur is made on has no HDR screen, so this is the evidence there is for that
// path: the arithmetic, not a picture taken from such a screen. Skipped without Visual Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.join(ROOT, 'capture');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';

test('an HDR frame becomes a picture that looks as SDR does up to 80% of white and keeps its highlights apart', { skip: studio ? false : 'no Visual Studio compiler here' }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-hdr-')), exe = path.join(dir, 'hdr.exe'), bat = path.join(dir, 'build.bat');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++20 /O2 /EHsc /MT /utf-8 /W3 /permissive- /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /I"${SRC}" "${path.join(import.meta.dirname, 'native/hdr.cpp')}" "${path.join(SRC, 'common.cpp')}" /Fe:hdr.exe /link user32.lib gdi32.lib ole32.lib oleaut32.lib windowscodecs.lib runtimeobject.lib winmm.lib`].join('\r\n'));
  const made = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  assert.ok(fs.existsSync(exe), 'it does not build: ' + (made.stdout + made.stderr).slice(-3000));
  const run = spawnSync(exe, { encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 0, run.stderr);
  const rows = run.stdout.trim().split(/\r?\n/).map(l => l.split(' ').map(Number)), WHITE = 200;
  const srgb = v => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  const grey = rows.filter(r => r[0] === r[1] && r[1] === r[2]);
  assert.equal(grey.length, 10);
  // Up to 80% of white: what an SDR screen shows for the same share of white.
  for (const r of grey.filter(r => r[0] <= 0.8 * WHITE)) assert.ok(Math.abs(r[3] - srgb(r[0] / WHITE)) <= 1, `${r[0]} nits became ${r[3]}, not ${srgb(r[0] / WHITE)}`);
  // Above it: brighter stays brighter, up to the screen's peak. Cut off at white these four would all be 255.
  const bright = grey.filter(r => r[0] >= WHITE).map(r => r[3]);
  assert.ok(bright.every((v, i) => !i || v > bright[i - 1]), 'highlights run together: ' + bright);
  assert.ok(bright.at(-1) >= 253 && bright[0] >= 235, 'white and the peak: ' + bright);
  // Colour: an orange below white keeps its proportions in linear light (2 to 1 to a half).
  const linear = v => (v /= 255, v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), near2 = v => Math.abs(v - 2) < 0.1;
  const [bright3, dim] = [600, 60].map(n => rows.find(r => r[0] === n && r[1] !== n).slice(3)), [a, b, c] = dim.map(linear);
  assert.ok(near2(a / b) && near2(b / c), 'a dim orange became ' + dim);
  // A limit, written down so that it is known: one of three times white is brought down by its luminance, its red still
  // does not fit and is cut off. It stays a warm colour but turns paler: 255 234 172, where its own hue would be 255 188 137.
  const [r, g, u] = bright3;
  assert.ok(r === 255 && r > g && g > u && near2(linear(g) / linear(u)), 'a bright orange became ' + bright3);
});
