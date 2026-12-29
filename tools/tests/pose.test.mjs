// A posed bone in the values of an animation: tools/tests/native/pose.cpp, built with addon/src/engine/posetable.h.
// Skipped without Visual Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { BONES } from '../../mcp/lang/modules/dynamics.mjs';
import { buildOnceSync } from '../lib/build-once.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';

test('a pose is written once into the value a bone has of its own, and never adds up', { skip: !studio && 'no Visual C++ here' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-pose-')), exe = path.join(dir, 'pose.exe'), bat = path.join(dir, 'build.bat');
  try {
    fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
      `cl /nologo /std:c++17 /EHsc /MT /utf-8 /W3 /DNOMINMAX /I"${path.join(ROOT, 'addon/src')}" "${path.join(import.meta.dirname, 'native/pose.cpp')}" /Fe:pose.exe`].join('\r\n'));
    const built = buildOnceSync(bat);
    assert.ok(fs.existsSync(exe), (built.stdout + built.stderr).slice(0, 3000));
    const r = spawnSync(exe, { encoding: 'utf8', timeout: 300000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.match(/^ok/gm).length, 17, r.stdout);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the neck goes by the name this game has for it', () => {
  assert.equal(BONES.neck, 'SKEL_NECK1');
});
