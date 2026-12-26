// What the addon takes for the known game with sections added:
// tools/tests/native/image.cpp, built with addon/src/engine/image.h and store_pieces.h. Skipped without Visual Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';

test("the native engine's program is known by what it adds, and another program is not; the pieces of a texture store", { skip: !studio && 'no Visual C++ here' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-image-')), exe = path.join(dir, 'image.exe'), bat = path.join(dir, 'build.bat');
  try {
    fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
      `cl /nologo /std:c++17 /EHsc /MT /utf-8 /W3 /DNOMINMAX /I"${path.join(ROOT, 'addon/src')}" "${path.join(import.meta.dirname, 'native/image.cpp')}" /Fe:image.exe`].join('\r\n'));
    const built = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
    assert.ok(fs.existsSync(exe), (built.stdout + built.stderr).slice(-3000));
    const r = spawnSync(exe, { encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.match(/^ok/gm).length, 19, r.stdout);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
