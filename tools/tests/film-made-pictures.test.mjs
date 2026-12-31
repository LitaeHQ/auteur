// Filming frame by frame while the game shows more pictures than it works out (frame generation): the real capture helper
// against a stand-in for the game (native/filmtap.cpp). Every picture on the disk must be of its own state, and never one that
// was mixed from two. The same without frame generation. Needs Visual Studio's compiler and a built capture helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { buildOnceSync } from '../lib/build-once.mjs';
import { HELPER } from '../../mcp/capture.mjs';
import { decodePng } from '../../mcp/lang/modules/capture.mjs';

const vswhere = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio/Installer/vswhere.exe');
const studio = fs.existsSync(vswhere) ? spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim() : '';
const skip = !studio ? 'no Visual Studio compiler here' : !fs.existsSync(HELPER) ? 'the capture helper is not built' : false;
const STATES = 12;

test('every film frame is a picture the game worked out, with frame generation on and off', { skip }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-made-')), bat = path.join(dir, 'build.bat'), exe = path.join(dir, 'filmtap.exe');
  const helper = spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), waiting = new Map();
  readline.createInterface({ input: helper.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
  let id = 0;
  const call = q => new Promise((done, no) => { waiting.set(++id, done); setTimeout(no, 60000, new Error('no answer')).unref(); helper.stdin.write(JSON.stringify({ id, ...q }) + '\n'); });
  t.after(async () => { helper.stdin.end(); await new Promise(r => helper.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(bat, ['@echo off', `call "${studio}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul`, 'cd /d "%~dp0"',
    `cl /nologo /std:c++20 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS "${path.join(import.meta.dirname, 'native/filmtap.cpp')}" /Fe:filmtap.exe /link d3d11.lib dxgi.lib dxguid.lib`].join('\r\n'));
  const made = buildOnceSync(bat);
  assert.ok(fs.existsSync(exe), 'it does not build: ' + (made.stdout + made.stderr).slice(-3000));
  for (const per of [1, 2, 4]) {
    const out = path.join(dir, `take${per}`);
    fs.mkdirSync(out);
    const game = spawn(exe, [String(per), String(STATES)], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    try {
      const lines = readline.createInterface({ input: game.stdout })[Symbol.asyncIterator](), pid = Number((await lines.next()).value);
      const f = await call({ cmd: 'filmStart', pid, take: 7, dir: out, format: 'png' });
      assert.ok(f.ok, JSON.stringify(f));
      const told = (await lines.next()).value, r = await call({ cmd: 'filmStop', film: f.film, over: true, waitMs: 10000 });
      assert.equal(told, `${STATES} states`, JSON.stringify(r));
      const rows = fs.readFileSync(path.join(out, 'frames.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
      assert.equal(rows.length, STATES);
      for (const row of rows) {
        const p = decodePng(fs.readFileSync(path.join(out, row.file))), grey = p.px[(p.width * 90 + 40) * p.channels];
        assert.ok(Math.abs(grey - (40 + 60 * (row.frame % 3))) <= 1, `${per} pictures to a frame: film frame ${row.frame} shows ${grey}`);
      }
      t.diagnostic(`${per} to a frame: ${r.measured.cutsSeen} of ${r.measured.cuts} cuts seen, lag ${r.measured.lag}, mean settle ${r.meanSettle}, ${r.msPerFrame} ms each`);
    } finally { game.stdin.end(); await new Promise(r => (game.exitCode !== null ? r() : game.once('exit', r))); }
  }
});
