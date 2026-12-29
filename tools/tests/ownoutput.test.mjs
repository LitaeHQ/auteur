// A sound output of the game's own, for a computer without one: tools/tests/native/ownoutput.cpp, a stand-in game and
// Windows' own XAudio2 around the addon's real sound files. Nothing can be heard: Windows' outputs play no part in it.
// Skipped without Visual Studio's compiler, or without the MinHook of a ViceHook build (build/vicehook-*).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { buildOnce } from '../lib/build-once.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.join(ROOT, 'addon/src'), NATIVE = path.join(import.meta.dirname, 'native');
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const builds = fs.existsSync(path.join(ROOT, 'build')) ? fs.readdirSync(path.join(ROOT, 'build')).filter(n => /^vicehook-/.test(n)).map(n => path.join(ROOT, 'build', n)) : [];
const hook = builds.find(b => fs.existsSync(path.join(b, 'minhook.lib')) && fs.existsSync(path.join(b, '_deps/minhook-src/include/MinHook.h')));
const skip = !studio ? 'no Visual Studio compiler here' : !hook ? 'no ViceHook build with its MinHook here' : false;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-ownoutput-'));
test.after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  // The copies these runs made of the addon. One a running game holds cannot be removed, and stays.
  for (const f of fs.readdirSync(os.tmpdir()).filter(n => /^auteur-(sound|output)-[\d-]+\.dll$/.test(n))) try { fs.rmSync(path.join(os.tmpdir(), f)); } catch { /* in use */ }
});
const run = (file, args, ms) => new Promise(done => {
  let out = '';
  const p = spawn(file, args, { cwd: dir, windowsHide: true }), t = setTimeout(() => p.kill(), ms);
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { clearTimeout(t); done({ code, out }); });
});
let built = '';
if (!skip) {
  const cl = '/nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS', mh = `/I"${path.join(hook, '_deps/minhook-src/include')}"`, lib = `/link /LIBPATH:"${hook}"`, inc = `/I"${SRC}" /I"${path.join(ROOT, 'upstream/vicehook/sdk/inc')}"`;
  const parts = { 'ViceHook.dll': `cl ${cl} /LD "${NATIVE}\\ownoutput_vicehook.cpp" ${mh} /Fo1\\ /Fe:ViceHook.dll ${lib} minhook.lib`,
    'addon.dll': `cl ${cl} /MP /LD "${NATIVE}\\ownoutput_addon.cpp" "${SRC}\\engine\\soundtap.cpp" "${SRC}\\engine\\ownoutput.cpp" "${SRC}\\engine\\ownoutput_objects.cpp" ${inc} /Fo2\\ /Fe:addon.dll /link user32.lib`,
    'windows.dll': `cl ${cl} /LD "${NATIVE}\\ownoutput_windows.cpp" ${inc} /Fo4\\ /Fe:windows.dll /link /OPT:NOICF`,
    'own.exe': `cl ${cl} "${NATIVE}\\ownoutput.cpp" ${mh} ${inc} /Fo3\\ /Fe:own.exe ${lib} minhook.lib` };
  const outs = await Promise.all(Object.entries(parts).map(async ([file, line], i) => {
    const bat = path.join(dir, `build${i + 1}.bat`);
    fs.mkdirSync(path.join(dir, String(i + 1)));
    fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"', line].join('\r\n'));
    const r = await buildOnce(bat);
    return fs.existsSync(path.join(dir, file)) ? '' : `${file}: ${r.out.slice(-2000)}`;
  }));
  built = outs.filter(Boolean).join('\n');
}
// How long a case may take says nothing about the addon: the limit is only for one that hangs. What a case says about time it
// measures against a clock of its own.
test('without an output in Windows', { skip, concurrency: 2 }, async t => {
  assert.equal(built, '', 'it does not build');
  await Promise.all(Object.entries({
    plays: 'the game gets one on the first recording, every pass is made or told as late, every sample is recorded as it was',
    files: 'XAudio2, which plays sound files, gets it too',
    comes: 'a headset put on while a recording runs: it goes on with the real output, and back',
    goes: 'a headset taken off while a recording runs: it goes on with ours, and back',
    slow: 'the addon can be unloaded while Windows takes long to answer, inside each kind of hook',
    older: 'after another build was loaded the answers say that the sound part is the old one',
    nocopy: 'when the copy cannot be made the output is not known, which is not the same as none',
    owner: 'turning it off belongs to the client that did, and ends when that one leaves',
    off: 'turned off there is none, and nothing is recorded',
    reload: 'the addon can be unloaded and loaded again while the game and XAudio2 play',
    chance: 'sixty changes at random moments leave the game playing',
  }).map(([name, what]) => t.test(what, async () => {
    const r = await run(path.join(dir, 'own.exe'), [name], 300000);
    assert.equal(r.code, 0, r.code === 1 ? r.out : `it crashed (${r.code})\n${r.out}`);
  })));
});

test('the hash of the sound part covers every file of it', () => {
  const bat = fs.readFileSync(path.join(ROOT, 'addon/build.bat'), 'utf8'), listed = [...(/\$t=\(@\(([^)]*)\)/.exec(bat)?.[1] || '').matchAll(/'src\\([^']+)'/g)].map(m => m[1].replaceAll('\\', '/')).sort();
  // What the copy is made of: its three sources and what those include, without what only the addon's side of them uses.
  const addonOnly = ['engine/builds/build.h', 'engine/engine.h', 'runtime/runtime.h'], parts = new Set(['engine/ownoutput.cpp', 'engine/ownoutput_objects.cpp', 'engine/soundtap.cpp']);
  for (const f of parts) for (const [, inc] of fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/^#include "([^"]+)"/gm)) {
    const at = [path.join(SRC, path.dirname(f), inc), path.join(SRC, inc)].find(p => fs.existsSync(p)), name = path.relative(SRC, at).replaceAll('\\', '/');
    if (!addonOnly.includes(name)) parts.add(name);
  }
  assert.deepEqual(listed, [...parts].sort());
});
