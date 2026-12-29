// What a recording of the game's sound says it lacks: the capture helper's own reader (capture/soundtap.cpp) against a made-up
// game, tools/tests/native/sound_reader.cpp. Nothing is played. Skipped without Visual Studio's compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-soundreader-')), exe = path.join(dir, 'reader.exe');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let built = '';
if (studio) {
  const bat = path.join(dir, 'build.bat');
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++20 /O2 /EHsc /MT /utf-8 /W3 /permissive- /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS "${path.join(import.meta.dirname, 'native/sound_reader.cpp')}" /Fe:reader.exe`].join('\r\n'));
  const r = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', timeout: 120000 });
  if (!fs.existsSync(exe)) built = (r.stdout + r.stderr).slice(-3000) || 'nothing was built';
}
// The gap as the recording tells it lies within a quarter of a second of the one the test made.
const gap = (out, end) => {
  const [, off, on] = /silent: ([\d.]+) to ([\d.]+)/.exec(out).map(Number), told = /lost: from ([\d.]+)(?: to ([\d.]+))? s/.exec(out);
  assert.ok(told, out);
  assert.ok(Math.abs(told[1] - off) < 0.25, out);
  if (end) assert.ok(Math.abs(told[2] - on) < 0.25, out);
};
test('a recording says from when to when it has nothing of the game', { skip: studio ? false : 'no Visual Studio compiler here', concurrency: true }, async t => {
  assert.equal(built, '', 'it does not build');
  const cases = {
    whole: ['one that has everything says nothing', out => assert.match(out, /lost: \r?\n/)],
    brief: ['nor one whose output changed within a moment', out => assert.match(out, /lost: \r?\n/)],
    gap: ['the output is away for a while: from when to when', out => gap(out, true)],
    files: ['also while sound files play on', out => gap(out, true)],
    gone: ['it goes and nothing comes back: from when', out => { gap(out, false); assert.match(out, /s to the end: nothing of the game's own sound/); }],
    never: ['only sound files, nothing of the game', out => assert.match(out, /lost: the game's own sound: nothing of it came in the whole recording/)],
    late: ['passes the game came too late for, only those of this recording', out => assert.match(out, /lost: 37 passes of 10 ms/)],
  };
  await Promise.all(Object.entries(cases).map(([name, [what, holds]]) => t.test(what, async () => holds((await promisify(execFile)(exe, [name], { timeout: 60000 })).stdout))));
});
