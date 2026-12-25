// The bookkeeping behind an exact paint (addon/src/engine/paint_orders.h), compiled alone. Skipped without Visual
// Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-paint-')), exe = path.join(dir, 'paint_orders.exe');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let built = '';
if (studio) {
  const bat = path.join(dir, 'build.bat');
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /I"${path.join(ROOT, 'addon/src')}" "${path.join(ROOT, 'tools/tests/native/paint_orders.cpp')}" /Fe:paint_orders.exe`].join('\r\n'));
  const r = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  if (!fs.existsSync(exe)) built = (r.stdout + r.stderr).slice(-3000) || 'nothing was built';
}
for (const [name, what] of Object.entries({
  twice: 'a car that comes round twice in a frame gets its colour each time its jobs end',
  apart: 'two cars at once keep apart, whichever ends first',
  again: 'a block used again belongs to the new car',
  unseen: 'jobs that were not seen to start give nothing',
  full: 'one block too many is refused',
  left: 'a colour the catalogue has is not counted as the old paint',
  orders: 'an order lapses unless it is kept, and ends when the car gets another paint',
})) test(what, { skip: studio ? false : 'no Visual Studio compiler here' }, () => {
  assert.equal(built, '', 'it does not build');
  const r = spawnSync(exe, [name], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stdout);
});
