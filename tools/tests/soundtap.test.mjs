// The addon's sound tap against streams and objects that come and go: tools/tests/native/soundtap.cpp, built with the
// real source file. Skipped without Visual Studio's compiler. SOUNDTAP_SRC names another folder with soundtap.h and
// engine/soundtap.cpp, to see what an older version does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.resolve(process.env.SOUNDTAP_SRC || path.join(ROOT, 'addon/src'));
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-soundtap-')), exe = path.join(dir, 'soundtap.exe');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let built = '';
if (studio) {
  const code = fs.readFileSync(path.join(SRC, 'engine/soundtap.cpp'), 'utf8'), counts = fs.readFileSync(path.join(SRC, 'soundtap.h'), 'utf8').includes('kLostStream'), passes = code.includes('onBegin(');
  const bat = path.join(dir, 'build.bat');
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS ${counts ? '/DSOUNDTAP_LOST' : ''} ${passes ? '/DSOUNDTAP_PASSES' : ''} ${code.includes('askSound(') ? '/DSOUNDTAP_COPY' : ''} ${code.includes('g_silent') ? '/DSOUNDTAP_SILENT' : ''} /I"${SRC}" /I"${path.join(ROOT, 'addon/src')}" /I"${path.join(ROOT, 'upstream/vicehook/sdk/inc')}" "${path.join(import.meta.dirname, 'native/soundtap.cpp')}" /Fe:soundtap.exe /link user32.lib`].join('\r\n'));
  const r = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  if (!fs.existsSync(exe)) built = (r.stdout + r.stderr).slice(-3000) || 'nothing was built';
}
for (const [name, what] of Object.entries({
  control: 'an object let go after a recorded pass does no harm, and the samples are right',
  silent: 'a silent game hands Windows nothing to hear, and is recorded as it is',
  'ran-out': 'a recording that runs out inside a pass leaves nothing behind for the next one',
  abandoned: 'a pass that never ends, on a stream that is gone, is not read by another stream',
  'same-thread': 'nor by the next stream on the same thread, and what is lost with it is counted',
  'same-address': 'nor by a new stream at the address of the one that was destroyed',
  'begun-twice': 'a pass begun twice is only the second one',
  'joined-inside': 'a pass the tap did not see begin (a reload, a recording that starts) is not read',
  'object-released': 'an object released inside its pass gives its last block and is not touched after that',
  'address-again': 'a new object at an old address inherits nothing',
  'two-streams': 'two streams at once keep apart',
  'mixed-ran-out': 'a mixed stream whose buffer went while nobody recorded is not read',
  'streams-in-turn': 'twelve streams one after the other are all kept',
  'streams-at-once': 'more streams at once than there are rings: the first are whole, the rest is counted as lost',
})) test(what, { skip: studio ? false : 'no Visual Studio compiler here' }, () => {
  assert.equal(built, '', 'it does not build');
  const r = spawnSync(exe, [name], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.status === 1 ? r.stdout : `it crashed: 0x${(r.status >>> 0).toString(16).toUpperCase()}`);
});
