// The addon's answer about the screen (addon/src/engine/hdrframes.cpp), in a process of its own with a stand-in for ViceHook
// that loads and unloads plugins in ViceHook's order. An addon that goes must leave no hook behind, however soon it goes, and
// one that was not asked for HDR frames must do nothing. Its clients (the pipe server of addon/src/auteur.cpp, cut out of that
// file) must hear at once that it goes, also when its DLL has to stay in the process. Needs Visual Studio's compiler and a build of ViceHook (its MinHook).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { buildOnce } from '../lib/build-once.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.join(ROOT, 'addon/src'), NATIVE = path.join(import.meta.dirname, 'native/hdrframes.cpp');
// A folder with an older engine/hdrframes.cpp and .h, or an older auteur.cpp: shows that this test finds their faults.
const OLD = process.env.AUTEUR_HDRFRAMES_OLD, old = f => !!OLD && fs.existsSync(path.join(OLD, f)), BEFORE = old('engine/hdrframes.cpp');
const cut = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); assert.ok(a >= 0 && b > a, `auteur.cpp has no "${from.trim()}" any more: cut it anew here`); return text.slice(a, b + to.length); };
const pipes = () => {
  const s = fs.readFileSync(path.join(old('auteur.cpp') ? OLD : SRC, 'auteur.cpp'), 'utf8').replace(/\r/g, '');
  return ['namespace {', ...s.match(/^constexpr .*\b(kPipeName|kConns|kPipeBuffer|kMaxLine)\b = .*$/gm), cut(s, 'struct Conn {', '\n};'), cut(s, 'Conn g_conns[kConns];', '\n// ------'),
    'void onReload() {', cut(s, '        if (g_reload) {', '\n        }\n'), '}', '}', cut(s, 'BOOL APIENTRY DllMain', '\n}\n')].join('\n').replace('scriptRegister(module, scriptMain)', 'scriptRegister(module)');
};
const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const builds = path.join(ROOT, 'build');
const hook = (fs.existsSync(builds) ? fs.readdirSync(builds) : []).filter(n => /^vicehook-/.test(n)).map(n => path.join(builds, n)).find(b => fs.existsSync(path.join(b, 'minhook.lib')) && fs.existsSync(path.join(b, '_deps/minhook-src/include/MinHook.h')));
const skip = !studio ? 'no Visual Studio compiler here' : !hook ? 'no build of ViceHook here (its MinHook is used)' : false;
const run = (file, args, dir, ms) => new Promise(done => {
  let out = '';
  const p = spawn(file, args, { cwd: dir, windowsHide: true }), t = setTimeout(() => p.kill(), ms);
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; });
  p.on('close', code => { clearTimeout(t); done({ code, out }); });
});

test('the answer about the screen comes and goes with the addon', { skip, concurrency: true }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-hdrframes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cl = 'cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS', from = BEFORE ? path.resolve(OLD) : SRC;
  fs.writeFileSync(path.join(dir, 'pipes.inc'), pipes());
  const outs = await Promise.all(Object.entries({
    'ViceHook.dll': `${cl} /LD /DVICEHOOK "${NATIVE}" /I"${path.join(hook || '', '_deps/minhook-src/include')}" /Fo1\\ /Fe:ViceHook.dll /link /LIBPATH:"${hook}" minhook.lib`,
    'addon.dll': `${cl} /LD /DADDON ${BEFORE ? '/DBEFORE' : ''} "${NATIVE}" /I. /I"${from}" /I"${SRC}" /I"${path.join(ROOT, 'upstream/vicehook/sdk/inc')}" /Fo2\\ /c && ${cl} /LD "${path.join(from, 'engine/hdrframes.cpp')}" 2\\hdrframes.obj /I"${from}" /I"${SRC}" /I"${path.join(ROOT, 'upstream/vicehook/sdk/inc')}" /Fo2\\real.obj /Fe:addon.dll /link user32.lib dxguid.lib`,
    'game.exe': `${cl} "${NATIVE}" /Fo3\\ /Fe:game.exe`,
  }).map(async ([file, line], i) => {
    const bat = path.join(dir, `build${i + 1}.bat`);
    fs.mkdirSync(path.join(dir, String(i + 1)));
    fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"', line].join('\r\n'));
    const r = await buildOnce(bat);
    return fs.existsSync(path.join(dir, file)) ? '' : `${file}: ${r.out.slice(-2000)}`;
  }));
  assert.equal(outs.filter(Boolean).join('\n'), '', 'it does not build');
  fs.copyFileSync(path.join(dir, 'addon.dll'), path.join(dir, 'addon2.dll'));  // ViceHook too loads each time a new copy
  await Promise.all(Object.entries({
    off: 'without the variable: no hook, no thread, DXGI is not even loaded',
    answers: 'the game hears of an HDR screen while the addon is there, and of its own when it is gone',
    early: 'an addon that is unloaded the moment it was loaded leaves no hook behind',
    slow: 'unloaded while Windows takes a second to answer: it waits',
    stuck: 'unloaded while Windows takes longer than it waits: its code stays, and the game goes on',
    clients: 'its code stays: a connected client hears at once that it goes, and the next one meets the new addon',
    asked: 'the same when that client asked for the reload: it still gets its answer',
  }).map(([name, what]) => t.test(what, async t => {
    const r = await run(path.join(dir, 'game.exe'), [name], dir, 300000);
    if (r.code === 77) return t.skip(r.out.trim());
    assert.equal(r.code, 0, r.code === 1 ? r.out : `it ended with 0x${(r.code >>> 0).toString(16)}\n${r.out}`);
  })));
});
