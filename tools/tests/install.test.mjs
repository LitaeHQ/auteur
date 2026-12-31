// tools/sync.ps1 as a newcomer with a release meets it: made-up program files and a made-up game folder, no game, no
// compiler, no git. Every case runs in Windows PowerShell 5.1 and, when it is there, in PowerShell 7.
// AUTEUR_SYNC names another copy of the script to test before it replaces the one in tools; AUTEUR_SHELL=5.1 or 7 runs one half.
import assert from 'node:assert/strict';
import test, { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SYNC = process.env.AUTEUR_SYNC || path.join(ROOT, 'tools', 'sync.ps1');
const WIN = process.env.SystemRoot || 'C:\\Windows';
const PS51 = path.join(WIN, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const where = name => (process.env.PATH || '').split(';').map(d => path.join(d.trim(), name)).find(f => fs.existsSync(f));
const shells = process.platform !== 'win32' ? [] : [['Windows PowerShell 5.1', PS51], ['PowerShell 7', where('pwsh.exe')]].filter(([label, f]) => f && fs.existsSync(f) && label.endsWith(process.env.AUTEUR_SHELL || ''));
const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

// A folder with spaces and letters outside ASCII, an unpacked release in it and a game with ViceHook.
function site(t, { asi = 'addon of this release', cap = 'capture helper of this release' } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur install é ñ 日本 '));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const rel = path.join(base, 'auteur-1.0.0-win64'), game = path.join(base, 'Jeux à moi'), mods = path.join(game, 'mods');
  fs.mkdirSync(path.join(rel, 'tools'), { recursive: true });
  fs.copyFileSync(SYNC, path.join(rel, 'tools', 'sync.ps1'));
  const files = {};
  for (const [name, text] of [['Auteur.asi', asi], ['auteur-capture.exe', cap]]) files[name] = sha(put(path.join(rel, 'prebuilt', name), text));
  put(path.join(rel, 'prebuilt', 'manifest.json'), JSON.stringify({ version: '1.0.0', vicehookSdk: 'v0.35.0', files }));
  put(path.join(mods, 'ViceHook.dll'), 'ViceHook'); put(path.join(mods, 'Other.asi'), 'somebody else\'s mod');
  return { base, rel, game, mods, addon: path.join(mods, 'Auteur.asi'), local: path.join(rel, 'auteur.local.json'), helper: path.join(rel, 'capture', 'build', 'auteur-capture.exe'), empty: path.join(base, 'no programs') };
}
// Only what Windows itself brings, plus what a case asks for: no git, no cl.exe, and an empty Program Files (x86), so
// vswhere is not found either. The pipe name is nobody's, so a game that runs on this computer is never spoken to.
function env(s, { node = true, more = {} } = {}) {
  const e = {};
  for (const k of ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']) if (process.env[k]) e[k] = process.env[k];
  return { ...e, 'ProgramFiles(x86)': s.empty, PATH: [path.join(WIN, 'System32'), WIN, ...(node ? [path.dirname(process.execPath)] : [])].join(';'), AUTEUR_PIPE: 'auteur-test-' + randomUUID(), ...more };
}
// One run of the script. The cases do not depend on each other, so a few go at once (starting PowerShell is most of the
// time), and never more than four, so the computer stays usable.
let free = 4; const queue = [];
async function sync(...a) {
  if (free) free--; else await new Promise(ok => queue.push(ok));
  try { return await runSync(...a); } finally { if (queue.length) queue.shift()(); else free++; }
}
async function runSync(shell, s, args = ['-GameDir', s.game], opts = {}) {
  const p = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(s.rel, 'tools', 'sync.ps1'), ...args], { env: env(s, opts), cwd: s.rel, windowsHide: true, timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; for (const o of [p.stdout, p.stderr]) o.setEncoding('utf8').on('data', d => { out += d; });
  const code = await new Promise((ok, no) => { p.once('close', ok); p.once('error', no); });
  // PowerShell breaks an error over lines, with bars and colours.
  return { code, out: out.replace(/\x1b\[[0-9;]*m/g, '').replace(/\s*\r?\n\s*(\|\s*)?/g, ' ').replace(/ {2,}/g, ' ') };
}
// Ends a program this started, also one that has ended by itself: its exit is not announced twice.
const end = p => (p.exitCode !== null || p.signalCode !== null ? null : new Promise(ok => { p.once('exit', ok); p.kill(); }));
const settled = s => fs.readdirSync(s.mods).sort().join();
const cases = [];
const each = (name, fn) => cases.push([name, fn]);

each('a release installs without a compiler and says why it did not build', async (t, shell) => {
  const s = site(t), r = await sync(shell, s);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Using the prebuilt addon of Auteur 1\.0\.0 \(ViceHook SDK v0\.35\.0\): no Visual C\+\+ on this machine/);
  assert.match(r.out, /Installed Auteur\.asi\./);
  assert.equal(fs.readFileSync(s.addon, 'utf8'), 'addon of this release');
  assert.equal(fs.readFileSync(s.helper, 'utf8'), 'capture helper of this release');
  assert.equal(settled(s), 'Auteur.asi,Other.asi,ViceHook.dll', 'nothing else in the mods folder is touched');
  assert.doesNotMatch(r.out, /Node\.js/);
  // The server reads this file with JSON.parse: no byte order mark, and the folder name letter for letter.
  assert.equal(JSON.parse(fs.readFileSync(s.local, 'utf8')).gameDir, s.game);
  const again = await sync(shell, s, []);
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /Auteur\.asi is up to date\. Nothing changed\..*Capture helper is up to date/, 'the folder is remembered');
});

each('a release goes in over an older version and keeps other settings', async (t, shell) => {
  const s = site(t);
  put(s.addon, 'addon of last month'); put(s.helper, 'old helper'); put(path.join(s.mods, 'Auteur.ledger'), 'names');
  put(s.local, '\ufeff' + JSON.stringify({ gameDir: 'C:\\gone', gameFiles: 'D:/Spiele/é', crashLog: 'x.log' }));
  const r = await sync(shell, s);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Installed Auteur\.asi over the one that was there/);
  assert.equal(fs.readFileSync(s.addon, 'utf8'), 'addon of this release');
  assert.equal(fs.readFileSync(s.helper, 'utf8'), 'capture helper of this release');
  assert.equal(fs.readFileSync(path.join(s.mods, 'Auteur.ledger'), 'utf8'), 'names');
  assert.deepEqual(JSON.parse(fs.readFileSync(s.local, 'utf8')), { gameDir: s.game, gameFiles: 'D:/Spiele/é', crashLog: 'x.log' });
});

// A stand-in for the game with the addon in it: a process of its own that answers hello, and on "reload" closes the pipe
// without an answer and lives on, as the game does once Auteur.asi is gone. With STAYS it closes and serves again.
const STAND_IN = `
  const net = require('node:net'), open = new Set();
  const serve = () => { const s = net.createServer(c => { open.add(c); c.on('error', () => {}); c.on('close', () => open.delete(c)); let buf = ''; c.setEncoding('utf8'); c.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) {
    const q = JSON.parse(buf.slice(0, i));
    if (q.op === 'reload') { console.log('reload'); s.close(() => { if (process.env.STAYS) serve(); }); for (const o of open) o.destroy(); }
    else c.write(JSON.stringify({ id: q.id, ok: true, result: { mods_dir: process.env.MODS, vicehook: 0x1D02, instance: 'i' + Date.now(), pid: process.pid, protocol: 4 } }) + '\\n');
  } }); }); s.listen(process.env.PIPE, () => console.log('serving')); };
  serve(); setTimeout(() => {}, 120000);`;
each('-RemoveAddon in a running game says that the addon left and the game runs on, and does not say so when it still answers', async (t, shell) => {
  for (const stays of ['', '1']) {
    const s = site(t), pipe = 'auteur-test-' + randomUUID();
    for (const f of ['tools/reload.mjs', 'mcp/bridge.mjs', 'mcp/gamefiles.mjs', 'mcp/setup.mjs', 'mcp/pipes.mjs', 'mcp/preferences.mjs', 'mcp/natives.mjs', 'mcp/word_search.mjs', 'mcp/native_words.mjs', 'mcp/knowledge/kept.mjs']) put(path.join(s.rel, f), fs.readFileSync(path.join(ROOT, f), 'utf8'));
    put(s.addon, 'addon');
    const game = spawn(process.execPath, ['-e', STAND_IN], { env: { ...process.env, MODS: s.mods, PIPE: '\\\\.\\pipe\\' + pipe, STAYS: stays }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(() => end(game));
    let said = ''; game.stdout.on('data', d => { said += d; });
    await new Promise(ok => game.stdout.once('data', ok));
    const r = await sync(shell, s, ['-GameDir', s.game, '-RemoveAddon'], { more: { AUTEUR_PIPE: '\\\\.\\pipe\\' + pipe } });
    assert.match(said, /reload/, r.out);
    assert.equal(fs.existsSync(s.addon), false);
    assert.equal(game.exitCode, null);
    if (stays) { assert.match(r.out, /still answers/); assert.match(r.out, /unconfirmed/); }
    else { assert.match(r.out, new RegExp(`Auteur has left process ${game.pid}, and the game runs on`)); assert.doesNotMatch(r.out, /unconfirmed|gone/); }
  }
});
each('-RemoveAddon takes out Auteur.asi and nothing else, also after ViceHook is gone', async (t, shell) => {
  const s = site(t);
  assert.equal((await sync(shell, s)).code, 0);
  let r = await sync(shell, s, ['-RemoveAddon']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Auteur\.asi removed/);
  assert.equal(settled(s), 'Other.asi,ViceHook.dll');
  r = await sync(shell, s, ['-RemoveAddon']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /not installed/);
  put(s.addon, 'left over'); fs.rmSync(path.join(s.mods, 'ViceHook.dll'));
  r = await sync(shell, s, ['-RemoveAddon']);
  assert.equal(r.code, 0, r.out);
  assert.equal(settled(s), 'Other.asi');
  r = await sync(shell, s);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /No mods\\ViceHook\.dll.*Install ViceHook there first/);
  assert.equal(settled(s), 'Other.asi');
});

each('a missing or changed prebuilt file stops before anything is copied', async (t, shell) => {
  const pre = (s, f) => path.join(s.rel, 'prebuilt', f);
  await Promise.all([
    [s => fs.rmSync(pre(s, 'Auteur.asi')), /Auteur\.asi is missing.*Unpack the release again/],
    [s => fs.appendFileSync(pre(s, 'Auteur.asi'), '!'), /Auteur\.asi is not the file the release was made with.*Unpack the release again/],
    [s => fs.rmSync(pre(s, 'auteur-capture.exe')), /auteur-capture\.exe is missing/],
    [s => fs.appendFileSync(pre(s, 'auteur-capture.exe'), '!'), /auteur-capture\.exe is not the file/],
    [s => fs.rmSync(pre(s, 'manifest.json')), /manifest\.json is missing.*Unpack the release again/],
    [s => fs.writeFileSync(pre(s, 'manifest.json'), '{"version":"1.0.0","files":{}}'), /names no Auteur\.asi/],
  ].map(async ([damage, words]) => {
    const s = site(t);
    put(s.addon, 'the one that worked'); put(s.helper, 'old helper');
    damage(s);
    const r = await sync(shell, s);
    assert.notEqual(r.code, 0, String(words));
    assert.match(r.out, words);
    assert.equal(fs.readFileSync(s.addon, 'utf8'), 'the one that worked');
    assert.equal(fs.readFileSync(s.helper, 'utf8'), 'old helper');
  }));
});

each('without Node the addon goes in and the missing thing is named', async (t, shell) => {
  const s = site(t), r = await sync(shell, s, undefined, { node: false });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Installed Auteur\.asi.*Node\.js was not found.*Install Node\.js 22\.\d+ or newer/);
  // A Node that is too old is named with its number.
  put(path.join(s.empty, 'node.cmd'), '@echo 20.11.1\r\n');
  const old = await sync(shell, s, undefined, { node: false, more: { PATH: [path.join(WIN, 'System32'), WIN, s.empty].join(';') } });
  assert.match(old.out, /Node\.js 20\.11\.1 is too old/);
});

each('neither a release nor a compiler: the message names both ways out', async (t, shell) => {
  const s = site(t);
  fs.rmSync(path.join(s.rel, 'prebuilt'), { recursive: true }); fs.mkdirSync(path.join(s.rel, 'addon'));
  let r = await sync(shell, s);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /no Visual C\+\+.*Build Tools.*or use a release/);
  r = await sync(shell, s, ['-GameDir', s.game, '-Prebuilt']);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /-Prebuilt needs a release/);
  assert.equal(settled(s), 'Other.asi,ViceHook.dll');
});

each('a release on a machine with a compiler still uses its own programs: it has no SDK to build with', async (t, shell) => {
  const s = site(t);
  put(path.join(s.empty, 'cl.exe'), '');
  const r = await sync(shell, s, undefined, { more: { PATH: env(s).PATH + ';' + s.empty } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /a release has no SDK to build with/);
  assert.equal(fs.readFileSync(s.addon, 'utf8'), 'addon of this release');
});

each('a clone with a compiler builds, installs what it built and says when a build fails', async (t, shell) => {
  const s = site(t), bat = path.join(s.rel, 'addon', 'build.bat'), helper = path.join(s.rel, 'capture', 'build.bat');
  fs.rmSync(path.join(s.rel, 'prebuilt'), { recursive: true });
  put(path.join(s.empty, 'cl.exe'), ''); put(path.join(s.rel, 'upstream', 'vicehook', 'sdk', 'inc', 'main.h'), '');
  put(bat, '@echo off\r\nif not exist "%~dp0build" mkdir "%~dp0build"\r\n>"%~dp0build\\Auteur.asi" echo built here\r\n');
  put(helper, '@echo off\r\nif not exist "%~dp0build" mkdir "%~dp0build"\r\n>"%~dp0build\\auteur-capture.exe" echo helper built here\r\n');
  const args = ['-GameDir', s.game, '-NoReload'], opts = { more: { PATH: env(s).PATH + ';' + s.empty } };
  let r = await sync(shell, s, args, opts);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Building Auteur\.asi.*Installed Auteur\.asi.*Building the capture helper.*Capture helper ready/);
  assert.match(fs.readFileSync(s.addon, 'utf8'), /built here/);
  assert.match(fs.readFileSync(s.helper, 'utf8'), /helper built here/);
  put(bat, '@echo off\r\necho x.cpp(1): error C2065: nope\r\nexit /b 1\r\n');
  r = await sync(shell, s, args, opts);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /The addon didn't build:.*error C2065/);
  assert.match(fs.readFileSync(s.addon, 'utf8'), /built here/, 'the one that worked stays');
});

each('the game folder: the mods folder itself, a closing backslash, runtime\\mods, a wrong folder', async (t, shell) => {
  const s = site(t);
  for (const dir of [s.mods, s.game + '\\', path.relative(s.rel, s.game)]) {
    fs.rmSync(s.addon, { force: true }); fs.rmSync(s.local, { force: true });
    const r = await sync(shell, s, ['-GameDir', dir]);
    assert.equal(r.code, 0, r.out);
    assert.equal(JSON.parse(fs.readFileSync(s.local, 'utf8')).gameDir, s.game, dir);
    assert.ok(fs.existsSync(s.addon), dir);
  }
  const larp = path.join(s.base, 'larp');
  put(path.join(larp, 'runtime', 'mods', 'ViceHook.dll'), 'ViceHook');
  assert.equal((await sync(shell, s, ['-GameDir', larp])).code, 0);
  assert.ok(fs.existsSync(path.join(larp, 'runtime', 'mods', 'Auteur.asi')));
  const r = await sync(shell, s, ['-GameDir', path.join(s.base, 'nowhere')]);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /There is no folder/);
});

// Windows itself refuses here: the folder's own access list denies this user the right to make and change files in it.
const icacls = (...a) => new Promise((ok, no) => { const p = spawn(path.join(WIN, 'System32', 'icacls.exe'), a, { windowsHide: true, stdio: 'ignore' }); p.once('error', no); p.once('close', c => (c ? no(Error('icacls ended with ' + c)) : ok())); });
const deny = async dir => { const me = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`; await icacls(dir, '/deny', `${me}:(OI)(CI)(WD,AD,DC,DE)`); return () => icacls(dir, '/remove:d', me); };
each('a game folder this user may not write to is told from a game that runs; so is an Auteur folder', async (t, shell) => {
  const s = site(t), allow = await deny(s.mods);
  const r = await sync(shell, s).finally(allow);
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /You may not write to .*mods.*as administrator.*Nothing was changed in the game/);
  assert.equal(settled(s), 'Other.asi,ViceHook.dll');
  const u = site(t), free = await deny(u.rel);
  const q = await sync(shell, u).finally(free);
  assert.notEqual(q.code, 0, q.out);
  assert.match(q.out, /auteur\.local\.json could not be written.*Move it to a folder of yours/);
  assert.equal(settled(u), 'Other.asi,ViceHook.dll');
});

each('an older addon marked read-only is replaced; a part of the zip and a restricted PowerShell are said', async (t, shell) => {
  const s = site(t); put(s.addon, 'old'); fs.chmodSync(s.addon, 0o444);
  const r = await sync(shell, s);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(s.addon, 'utf8'), 'addon of this release');
  const u = site(t); fs.rmSync(path.join(u.rel, 'prebuilt'), { recursive: true });
  assert.match((await sync(shell, u)).out, /holds only a part of Auteur\. Unpack the whole zip/);
  const p = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'; & '${path.join(s.rel, 'tools', 'sync.ps1')}'`], { env: env(s), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; for (const o of [p.stdout, p.stderr]) o.setEncoding('utf8').on('data', d => { out += d; });
  await new Promise(ok => p.once('close', ok));
  assert.match(out.replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' '), /ConstrainedLanguage mode only/);
});

each('a file in use is said plainly; a running capture helper is replaced for the next session', async (t, shell) => {
  const s = site(t);
  put(s.addon, 'loaded by a game');
  // Held open the way a loaded library is: others may read it, nobody may write or delete it.
  const holder = spawn(PS51, ['-NoProfile', '-Command', `$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'Read'); 'held'; Start-Sleep 600`], { env: { ...env(s), HELD: s.addon }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    await new Promise((ok, no) => { holder.stdout.once('data', ok); holder.once('exit', c => no(Error(`the program that holds the file ended with ${c}`))); });
    for (const args of [['-GameDir', s.game], ['-GameDir', s.game, '-RemoveAddon']]) {
      const r = await sync(shell, s, args);
      assert.notEqual(r.code, 0, r.out);
      assert.match(r.out, /could not be changed.*Close the game/);
      assert.equal(fs.readFileSync(s.addon, 'utf8'), 'loaded by a game');
    }
  } finally { await end(holder); }
  // The helper as a program that really runs.
  fs.mkdirSync(path.dirname(s.helper), { recursive: true });
  fs.copyFileSync(path.join(WIN, 'System32', 'PING.EXE'), s.helper);
  const old = spawn(s.helper, ['-n', '600', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
  await new Promise((ok, no) => { old.once('spawn', ok); old.once('error', no); });
  try {
    const r = await sync(shell, s);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Capture helper ready/);
    assert.equal(fs.readFileSync(s.helper, 'utf8'), 'capture helper of this release');
    assert.equal(old.exitCode, null, 'the session that uses the old one goes on');
  } finally { await end(old); }
  assert.equal((await sync(shell, s)).code, 0);
  assert.deepEqual(fs.readdirSync(path.dirname(s.helper)), ['auteur-capture.exe'], 'the old one is cleared away later');
});

if (!shells.length) test('install: Windows only', { skip: true }, () => {});
else describe('install', { concurrency: true }, () => { for (const [label, exe] of shells) for (const [name, fn] of cases) it(`${name} (${label})`, { timeout: 300000 }, t => fn(t, exe)); });
