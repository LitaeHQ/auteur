// Auteur's own game beside the user's: which one an agent is told to start, which one a session speaks to, and that making
// one ready only reads the launcher's files (tools/game.ps1, with a made-up launcher).
import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-own-'));
delete process.env.AUTEUR_PIPE; delete process.env.AUTEUR_OFFLINE;
const S = await import('../../mcp/setup.mjs'), P = await import('../../mcp/pipes.mjs'), { Bridge } = await import('../../mcp/bridge.mjs');

let dir, n = 0;
const put = (base, name, text = '') => { const f = path.join(base, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
beforeEach(() => { dir = path.join(BASE, String(++n)); fs.mkdirSync(dir); process.env.AUTEUR_SETUP = dir; S.gameAnswered(); });
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

const known = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/launchers.json'), 'utf8')).launchers[0];
const install = () => { for (const p of known.programs) put(dir, 'launcher/' + p); return path.join(dir, 'launcher'); };

test('a launcher Auteur knows: its own game comes first, nothing is asked before it, and what the user likes is in the command', async () => {
  put(dir, 'auteur.local.json', JSON.stringify({ gameDir: install() }));
  const text = S.guide();
  assert.ok(text.includes(known.start) && text.includes(known.stop));
  assert.match(text, /own game only when they mean theirs or want to play/);
  assert.match(text, /How the user starts theirs is not saved\. Ask only when you need it/);
  await S.saveSetup({ start: 'press Play' });
  assert.ok(S.guide().indexOf(known.start) < S.guide().indexOf('press Play'));
  S.closedText(1);
  assert.match(S.closedText(2), /^No game is running\. Start Auteur's own: /);
  await S.savePreferences({ sound: 'on' });
  assert.equal(S.getSetup().own.start, `${known.start} ${known.prefer.sound.on}`);
});

test('a launcher nobody knows: the agent looks and saves what it found; one that cannot is said to be one, and the user is asked', async () => {
  await S.saveSetup({ name: 'A', location: dir, start: 'press Play' });
  assert.equal(S.getSetup().own.state, 'unknown');
  assert.match(S.guide(), /Not known yet: whether this launcher can start a game of Auteur's own.*setup\.save\(\{ own: false \}\).*Ask the user before you start theirs/s);
  await S.saveSetup({ own: false });
  assert.match(S.guide(), /This launcher cannot start a second set of settings.*Ask the user before you start theirs/s);
  assert.match(S.otherGame('HDR is on.', P.USERS), /cannot start a second set of settings: ask them whether to change the setting themselves/);
  await S.savePreferences({ ask: 'never' });
  assert.match(S.guide(), /The user wants no questions: start theirs, change none of its settings/);
  await S.saveSetup({ own: 'play.exe --home D:/own' });
  assert.match(S.guide(), /Start Auteur's own game.*\n {2}play\.exe --home D:\/own/);
  await S.saveSetup({ own: null });
  assert.equal(S.getSetup().own.state, 'unknown');
  await assert.rejects(S.saveSetup({ own: true }), /own is text/);
});

test('a running game that is not set for a film: the user is asked about theirs, and Auteur\'s own is started again without', async () => {
  put(dir, 'auteur.local.json', JSON.stringify({ gameDir: install() }));
  const theirs = S.otherGame('HDR is on.', P.USERS);
  assert.match(theirs, /^HDR is on\. .*ask them before you close it or start another/);
  assert.ok(theirs.includes(known.start) && theirs.includes(known.beside));
  assert.match(S.otherGame('HDR is on.', P.OWN), /without asking/);
  await S.savePreferences({ ask: 'never' });
  assert.match(S.otherGame('HDR is on.', P.USERS), /go on in it as it is, do not close it or start another/);
  assert.match(S.gameLine(P.USERS, true), /user's own game.*setup\.use\("own"\)/);
  assert.match(S.gameLine(P.OWN), /Auteur's own game/);
});

// ---- two games: the real pipe names lead to pipes of this test, so a game on this computer is never met ----------------
const connect = net.connect, readdir = fs.readdirSync, live = new Map();
afterEach(async () => { net.connect = connect; fs.readdirSync = readdir; for (const g of [...live.values()]) await g.stop(); });
function redirect() {
  net.connect = p => connect(live.get(p)?.at ?? '\\\\.\\pipe\\auteur-none-' + randomUUID());
  fs.readdirSync = (d, ...more) => (d === '//./pipe/' ? [...live.keys()].map(P.nameOf) : readdir(d, ...more));
}
async function game(pipe, pid) {
  const at = '\\\\.\\pipe\\auteur-own-test-' + randomUUID(), socks = new Set();
  const server = net.createServer(s => { socks.add(s); s.setEncoding('utf8'); s.on('error', () => {}); s.on('data', d => { for (const l of d.split('\n').filter(Boolean)) s.write(JSON.stringify({ id: JSON.parse(l).id, ok: true, result: { pid, instance: String(pid) } }) + '\n'); }); });
  await new Promise(r => server.listen(at, r));
  const g = { at, stop: () => { live.delete(pipe); for (const s of socks) s.destroy(); return new Promise(r => server.close(r)); } };
  live.set(pipe, g);
  return g;
}
const gone = async b => { while (b.connected()) await new Promise(r => setTimeout(r, 5)); };
const windows = { skip: process.platform !== 'win32' };

test('the user\'s game is found first, and Auteur\'s own when it is the only one', windows, async () => {
  redirect();
  const own = await game(P.OWN, 999001), a = new Bridge();
  await a.connect();
  assert.equal(P.whose(a.pipe), 'own');
  await game(P.USERS, 999002);
  const b = new Bridge();
  await b.connect();
  assert.equal(P.whose(b.pipe), 'user');
  b.use('own'); await b.connect();
  assert.equal(b.hello.pid, 999001);
  await own.stop(); a.close(); b.close();
});

test('what began in Auteur\'s own game never goes on in the user\'s by itself', windows, async () => {
  redirect();
  const own = await game(P.OWN, 999001), b = new Bridge();
  await b.connect();
  await game(P.USERS, 999002);
  await own.stop(); await gone(b);
  await assert.rejects(b.connect(), /That was Auteur's own game\. The user's own runs too, and nothing was done in it.*setup\.use\("user"\)/s);
  assert.throws(() => b.use('own'), /does not run/);
  b.use('user'); await b.connect();
  assert.equal(b.hello.pid, 999002);
  b.close();
});

test('the user closed theirs for a film: the session goes on in Auteur\'s own', windows, async () => {
  redirect();
  const theirs = await game(P.USERS, 999002), b = new Bridge();
  await b.connect();
  await theirs.stop(); await gone(b);
  await game(P.OWN, 999001); await b.connect();
  assert.equal(P.whose(b.pipe), 'own');
  b.close();
});

// ---- making it ready reads the launcher and writes none of it -----------------------------------------------------------
const hashes = base => Object.fromEntries(readdir(base, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort()
  .map(f => [path.relative(base, f), createHash('sha256').update(fs.readFileSync(f)).digest('hex') + ':' + fs.statSync(f).mtimeMs]));

for (const shell of ['powershell', 'pwsh']) test(`a game of its own is made ready, and every file of the launcher stays as it was (${shell})`, { skip: process.platform !== 'win32' || spawnSync(shell, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status !== 0 }, () => {
  const auteur = path.join(dir, 'Auteur é'), launcher = path.join(dir, 'launcher'), app = path.join(dir, 'app'), home = path.join(app, 'app.tequila.launcher');
  install();
  put(launcher, 'mods/ViceHook.dll', 'hook'); put(launcher, 'mods/Auteur.asi', 'older'); put(launcher, 'mods/Another.asi', 'the user\'s');
  put(launcher, 'native/bindings.ini', 'Headlights = H');
  put(home, 'launcher-config.json', JSON.stringify({ paths: { gameDir: path.join(dir, 'gamé'), dataDir: path.join(home, 'data'), cacheDir: path.join(home, 'cache') }, launch: { console: 'series-x', rt: 'hardware' } }));
  put(home, 'data/7952987A/settings.ini', '[picture]\nframe_generation = 2x\nupscaler = fsr\nmotion_blur = on\nhdr = on\n\n[untested]\nhair_quality = high\n');
  put(home, 'data/7952987A/saves/1/save.dat', 'progress'); put(home, 'cache/pipelines/pc/pipelines.bin', 'compiled');
  for (const f of ['tools/game.ps1', 'tools/launchers.json']) put(auteur, f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  put(auteur, 'prebuilt/Auteur.asi', 'this release'); put(auteur, 'auteur.local.json', JSON.stringify({ gameDir: launcher }));
  // Compiled pipelines are there already: copying them is refused while any game runs on this computer.
  const own = path.join(auteur, '.local/lanes/own'); put(own, 'cache/pipelines/pc/pipelines.bin', 'copied before');
  const before = [hashes(launcher), hashes(home)], env = { ...process.env, APPDATA: app }; delete env.AUTEUR_LANES; delete env.AUTEUR_SETUP;
  const r = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(auteur, 'tools/game.ps1'), 'prepare', '-Lane', 'own', '-Set', 'hair_quality=low; crowd_density=50%'], { env, encoding: 'utf8', windowsHide: true });
  assert.match(r.stdout, /lane own: ready for film/, r.stdout + r.stderr);
  const ini = fs.readFileSync(path.join(own, 'data/7952987A/settings.ini'), 'utf8');
  assert.ok(ini.startsWith('[picture]'), 'nothing before the first line');
  for (const [k, v] of Object.entries({ frame_generation: 'off', motion_blur: 'off', hdr: 'off', upscaler: 'fsr', hair_quality: 'low', crowd_density: '50%' })) assert.deepEqual(ini.match(new RegExp(`^${k} = .*`, 'gm')), [`${k} = ${v}`]);
  assert.equal(fs.readFileSync(path.join(own, 'data/7952987A/saves/1/save.dat'), 'utf8'), 'progress');
  assert.equal(fs.readFileSync(path.join(own, 'mods/Auteur.asi'), 'utf8'), 'this release');
  assert.equal(fs.existsSync(path.join(own, 'mods/Another.asi')), false);
  assert.equal(fs.readFileSync(path.join(own, 'bindings.ini'), 'utf8'), 'Headlights = H');
  assert.deepEqual([hashes(launcher), hashes(home)], before);
});

// A game that has just been stopped is listed by Windows for a while and PowerShell 7 does not find it by its number. Taken for the user's, it kept the next one from starting.
for (const shell of ['powershell', 'pwsh']) test(`a lane's game that is still closing is the lane's, and another program under an old number is not (${shell})`, { skip: process.platform !== 'win32' || spawnSync(shell, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status !== 0 }, () => {
  // Process 0 is always there and never tells when it began.
  const script = put(dir, 'seen.ps1', `param([string]$Script, [string]$Dir)
$tree = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$null, [ref]$null)
foreach ($f in $tree.FindAll({ param($x) $x -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -in 'Get-SeenFile', 'Add-Seen', 'Get-Seen' }, $true)) { . ([scriptblock]::Create($f.Extent.Text)) }
function Get-LaneDir($n) { $Dir }
$me = Get-Process -Id $PID; $none = Get-Process -Id 0; $file = Join-Path $Dir 'processes.txt'
Add-Seen 1 @($me, $none)
"noted: $(@(Get-Content -LiteralPath $file).Count)"
Set-Content -LiteralPath $file -Value '0 639343451951090766', "$PID 639343451951090766"
"closing: $(@(Get-Seen 1 -Closing | ForEach-Object Id) -join ',')"
"running: $(@(Get-Seen 1 | ForEach-Object Id) -join ',')"
Set-Content -LiteralPath $file -Value "$PID $($me.StartTime.Ticks)"
"itself: $(@(Get-Seen 1 | ForEach-Object Id) -join ',')" -replace "$PID", 'yes'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class Held {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct SI { public int cb; public string a,b,c; public int d,e,f,g,h,i,j,k; public short l,m; public IntPtr n,o,p,q; }
  [StructLayout(LayoutKind.Sequential)] public struct PI { public IntPtr p,t; public int pid,tid; }
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessW(string app, string cmd, IntPtr a, IntPtr b, bool i, uint fl, IntPtr env, string dir, ref SI si, out PI pi);
  [DllImport("kernel32")] static extern bool TerminateProcess(IntPtr h, uint c);
  [DllImport("kernel32")] static extern bool WaitForDebugEvent(byte[] ev, uint ms);
  [DllImport("kernel32")] static extern bool ContinueDebugEvent(int pid, int tid, uint st);
  static PI pi;
  // A hidden process, ended while its debugger does not let it go: it stays listed as one that is closing.
  public static int Start(string exe, string args) { var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); if (!CreateProcessW(exe, "x " + args, IntPtr.Zero, IntPtr.Zero, false, 0x08000002, IntPtr.Zero, null, ref si, out pi)) throw new System.ComponentModel.Win32Exception(); Pump(false); return pi.pid; }
  static void Pump(bool end) { var ev = new byte[256]; while (WaitForDebugEvent(ev, 1500)) { int code = BitConverter.ToInt32(ev, 0); if (code == 5 && !end) return; ContinueDebugEvent(BitConverter.ToInt32(ev,4), BitConverter.ToInt32(ev,8), 0x00010002); if (code == 5) return; } }
  public static void End() { TerminateProcess(pi.p, 1); System.Threading.Thread.Sleep(500); }
  public static void Free() { Pump(true); }
}
"@
$id = [Held]::Start("$env:SystemRoot\\System32\\PING.EXE", '-n 60 127.0.0.1')
try {
    Set-Content -LiteralPath $file -Value "$id $((Get-Process -Id $id).StartTime.Ticks)"
    [Held]::End()
    "ended, closing: $(@(Get-Seen 1 -Closing | ForEach-Object Id) -join ',')" -replace "$id", 'yes'
    "ended, running: $(@(Get-Seen 1 | ForEach-Object Id) -join ',')"
} finally { [Held]::End(); [Held]::Free() }
`);
  const r = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, path.join(ROOT, 'tools/game.ps1'), dir], { encoding: 'utf8', windowsHide: true });
  assert.deepEqual(r.stdout.trim().split(/\r?\n/).map(l => l.trim()), ['noted: 1', 'closing: 0', 'running:', 'itself: yes', 'ended, closing: yes', 'ended, running:'], r.stdout + r.stderr);
});
