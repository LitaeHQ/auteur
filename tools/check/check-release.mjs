// Installs a packed release the way a newcomer does, on a computer that (as far as the programs can see) has no compiler
// and no git, and tries what works without the game. About half a minute.
//   node tools/check/check-release.mjs build/release/auteur-1.0.0-win64.zip --vicehook C:/path/to/ViceHook.dll
//     --game <folder>   install into this game folder (it needs mods\ViceHook.dll) instead of a made-up one
//     --keep <folder>   work in this new folder and leave everything installed there
//     --node <folder>   use the node.exe in this folder
//     --data            also run the documented data step (a real download from public sites: many minutes)
// Nothing outside the folder it makes (and the one after --game) is written, and no running game is spoken to.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf('--' + n); return i < 0 ? null : path.resolve(argv.splice(i, 2)[1]); };
const flag = n => { const i = argv.indexOf('--' + n); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const vicehook = opt('vicehook'), gameGiven = opt('game'), keep = opt('keep'), nodeDir = opt('node') || path.dirname(process.execPath), data = flag('data');
const zip = argv[0] && path.resolve(argv[0]);
if (!zip || !fs.existsSync(zip) || !(gameGiven || (vicehook && fs.existsSync(vicehook)))) { console.error('usage: node tools/check/check-release.mjs <zip> --vicehook <ViceHook.dll> [--game <folder>] [--keep <new folder>] [--node <folder>] [--data]'); process.exit(2); }
if (keep && fs.existsSync(keep) && fs.readdirSync(keep).length) { console.error(`${keep} is not empty`); process.exit(2); }

let failed = 0;
const expect = (label, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${more ? '  | ' + String(more).replace(/\s+/g, ' ').trim().slice(0, 500) : ''}`); return ok; };
const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const base = keep || fs.mkdtempSync(path.join(os.tmpdir(), 'auteur release é '));
fs.mkdirSync(base, { recursive: true });

// What a clean Windows has, and Node. Program Files (x86) is an empty folder, so vswhere is hidden without touching the
// real one. The pipe name is nobody's.
const WIN = process.env.SystemRoot, PS51 = path.join(WIN, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), empty = path.join(base, 'empty');
fs.mkdirSync(empty, { recursive: true });
const env = {};
for (const k of ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']) if (process.env[k]) env[k] = process.env[k];
Object.assign(env, { 'ProgramFiles(x86)': empty, PATH: [path.join(WIN, 'System32'), WIN, path.dirname(PS51), nodeDir].join(';'), AUTEUR_PIPE: 'auteur-check-' + randomUUID() });
function run(cmd, args, { cwd = base, ms = 90000 } = {}) {
  return new Promise(ok => {
    const p = spawn(cmd, args, { cwd, env, windowsHide: true, timeout: ms, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    for (const o of [p.stdout, p.stderr]) o.setEncoding('utf8').on('data', d => { out += d; });
    p.once('error', e => ok({ code: -1, out: e.message })); p.once('close', code => ok({ code, out: out.replace(/\x1b\[[0-9;]*m/g, '') }));
  });
}

const sumFile = zip + '.sha256';
if (fs.existsSync(sumFile)) expect('the zip has the sum written beside it', fs.readFileSync(sumFile, 'latin1').startsWith(sha(zip)));
const [un, ...none] = await Promise.all([run(path.join(WIN, 'System32', 'tar.exe'), ['-xf', zip], { ms: 180000 }), ...['cl.exe', 'git.exe', 'vswhere.exe', 'pwsh.exe'].map(n => run(path.join(WIN, 'System32', 'where.exe'), [n]))]);
const top = fs.readdirSync(base).filter(n => /^auteur-.*-win64$/.test(n));
if (!expect('the zip unpacks into one folder', un.code === 0 && top.length === 1, un.out)) process.exit(1);
expect('no compiler, git, vswhere or PowerShell 7 can be found', none.every(r => r.code === 1), none.map(r => r.code).join());
console.log(`NOTE  Node ${(await run(path.join(nodeDir, 'node.exe'), ['-v'])).out.trim()}, from ${nodeDir}`);
const dir = path.join(base, top[0]), manifest = JSON.parse(fs.readFileSync(path.join(dir, 'prebuilt', 'manifest.json'), 'utf8'));
if (manifest.rehearsal) console.log(`NOTE  this is a rehearsal zip: ${manifest.rehearsal}`);
expect('no local settings, notes, game data or build output came along', ['auteur.local.json', '.local', '.git', 'build', 'addon/build', 'mcp/data', 'mcp/knowledge/raw', 'mcp/knowledge/data'].every(f => !fs.existsSync(path.join(dir, f))));
// The mark Explorer puts on every file it unpacks from a downloaded zip. PowerShell refuses such scripts by default.
for (const f of ['tools/sync.ps1', 'tools/reload.mjs', 'mcp/screenshot.ps1', 'prebuilt/Auteur.asi', 'prebuilt/auteur-capture.exe']) fs.writeFileSync(path.join(dir, f) + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n');

const game = gameGiven || path.join(base, 'game'), mods = path.join(game, 'mods');
if (!gameGiven) { fs.mkdirSync(mods, { recursive: true }); fs.copyFileSync(vicehook, path.join(mods, 'ViceHook.dll')); }
const before = fs.readdirSync(mods).filter(n => n !== 'Auteur.asi').sort().join();
// The command is taken from the packed guide itself, so the guide cannot say one thing and this check another.
const guide = fs.readFileSync(path.join(dir, 'docs', 'install.md'), 'utf8').replace(/\r/g, '');
const line = /### From a release[\s\S]*?```powershell\n([^\n#]*sync\.ps1)/.exec(guide)?.[1].trim();
if (!expect('docs/install.md gives the install command', !!line, line)) process.exit(1);
const typed = cmd => run(PS51, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-Command', cmd + `; exit $LASTEXITCODE`], { cwd: dir });
// Control: the mark is there and matters, so the "-ExecutionPolicy Bypass" of the guide is not for show.
const refused = await run(PS51, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(dir, 'tools', 'sync.ps1'), '-GameDir', game], { cwd: dir });
expect('without the policy in that command Windows refuses the downloaded script', refused.code !== 0 && /UnauthorizedAccess|not digitally signed/.test(refused.out) && !fs.existsSync(path.join(dir, 'auteur.local.json')), refused.out);
const quoted = `'${game.replace(/'/g, "''")}'`;
const [r, helper] = [await typed(`${line} -GameDir ${quoted}`), path.join(dir, 'capture', 'build', 'auteur-capture.exe')];
expect('the documented command installs', r.code === 0, r.out);
expect('sync.ps1 found no compiler and said so', /no Visual C\+\+ on this machine/.test(r.out));
expect('Auteur.asi in the mods folder is the packed one', fs.existsSync(path.join(mods, 'Auteur.asi')) && sha(path.join(mods, 'Auteur.asi')) === manifest.files['Auteur.asi']);
expect('the capture helper is the packed one', fs.existsSync(helper) && sha(helper) === manifest.files['auteur-capture.exe']);
expect('nothing else in the mods folder came or went', fs.readdirSync(mods).filter(n => n !== 'Auteur.asi').sort().join() === before, before);

// The server the way an agent's client starts it: node with the absolute path, from another folder, over stdio.
async function server() {
  const p = spawn(path.join(nodeDir, 'node.exe'), [path.join(dir, 'mcp', 'server.mjs')], { cwd: base, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', err = '', id = 0; const waiting = new Map();
  p.stderr.setEncoding('utf8').on('data', d => { err += d; });
  p.stdout.setEncoding('utf8').on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const rpc = (method, params) => new Promise((ok, no) => { const n = ++id, t = setTimeout(() => no(Error(`${method}: no answer in 60 s. ${err.slice(-400)}`)), 60000); waiting.set(n, m => { clearTimeout(t); ok(m); }); p.once('exit', c => no(Error(`the server ended with ${c}. ${err.slice(-400)}`))); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const call = async (name, args = {}) => { const m = await rpc('tools/call', { name, arguments: args }); return { error: !!(m.error || m.result.isError), text: m.error ? m.error.message : m.result.content.filter(c => c.type === 'text').map(c => c.text).join('\n') }; };
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '0' } });
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    expect('the server starts and names itself', init.result.serverInfo.name === 'auteur' && init.result.serverInfo.version === manifest.version, JSON.stringify(init.result.serverInfo));
    const tools = (await rpc('tools/list', {})).result.tools.map(t => t.name);
    expect('it lists its tools', ['help', 'run', 'status', 'screenshot'].every(n => tools.includes(n)), tools.join(', '));
    const [status, help, plan, act] = await Promise.all([call('status'), call('help', { goal: 'spawn.vehicle' }), call('run', { code: 'return (await journey.plan([[0,40,0],[0,90,0]])).stops.length' }), call('run', { code: 'return await me.pos()' })]);
    expect('status says that no game answers, without an error', !status.error && /can't reach|not running|no game|not connected/i.test(status.text), status.text);
    expect('help explains a call', !help.error && help.text.includes('spawn.vehicle'), help.text.slice(0, 200));
    expect('a script that needs no game runs', !plan.error && /=> 2/.test(plan.text), plan.text);
    expect('a script that needs the game says what is missing', act.error && /Can't reach the game/.test(act.text), act.text);
  } catch (e) { expect('the server answers', false, e.message); }
  p.stdin.end(); setTimeout(() => p.kill(), 3000).unref();
}
async function capture() {
  const p = spawn(helper, [], { cwd: base, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; if (out.includes('\n')) p.stdin.end(); });
  const t = setTimeout(() => p.kill(), 40000); p.stdin.write('{"id":1,"cmd":"ping"}\n');
  const code = await new Promise(ok => { p.once('error', e => ok(e.message)); p.once('close', ok); }); clearTimeout(t);
  expect('the capture helper starts and can capture windows', /"ok":true/.test(out) && /"graphicsCapture":true/.test(out), `${out} ended ${code}`);
}
// The names of the game's materials come from the user's own files: not in the zip, but the step that makes them is, the
// install guide gives it, and until it was run a colour is refused with that step and not put where it never shows.
async function materialNames() {
  const step = 'tools/data/extract-material-names.mjs', guide = fs.readFileSync(path.join(dir, 'docs', 'install.md'), 'utf8');
  const all = fs.readdirSync(dir, { recursive: true }).map(String);
  expect('no list of the game\'s material names came along', !all.some(f => /material-names\.json$/i.test(f)), all.filter(f => /material-names\.json$/i.test(f)).join());
  expect('the step that makes it did, and the guide gives it', fs.existsSync(path.join(dir, step)) && guide.includes('node tools\\data\\extract-material-names.mjs'));
  const ask = "import('./mcp/lang/modules/materials.mjs').then(m => console.log(JSON.stringify([m.colourPlan({ hash: '0x12345678', textures: [{ paramHash: '0x346394EA', bound: true }] }), m.colourPlan({ name: 'standard_glass_breakable', textures: [{ paramHash: '0xC8E8C282', bound: true }] })])))";
  const r = await run(path.join(nodeDir, 'node.exe'), ['-e', ask], { cwd: dir }); let a = []; try { a = JSON.parse(r.out.trim()); } catch { /* the line below says what came */ }
  expect('without it an unnamed material is refused and the step named; one with a known name still takes a colour', a[0]?.via === null && a[0].why.includes(step) && a[1]?.via === 'texture', r.out);
}
await Promise.all([server(), capture(), materialNames()]);
if (data) {
  const t0 = Date.now(), d = await run(path.join(nodeDir, 'node.exe'), ['mcp\\knowledge\\build.mjs', '--all'], { cwd: dir, ms: 1500000 });
  console.log(d.out.trim().slice(-3000));
  expect('the documented data step', d.code === 0, `${Math.round((Date.now() - t0) / 1000)} s`);
}
if (keep) console.log(`INSTALLED  ${dir}`);
else {
  const u = await typed(`${line} -RemoveAddon`);
  expect('-RemoveAddon takes it out again', u.code === 0 && !fs.existsSync(path.join(mods, 'Auteur.asi')) && fs.readdirSync(mods).sort().join() === before, u.out);
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
