// Breaks a packed release in the ways a newcomer's computer does, one at a time, and shows what the installer and
// setup.check() say about each: a table for docs/install.md, and a failure when one is not named. About a minute.
//   node tools/check/check-broken-installs.mjs <zip> --vicehook <ViceHook.dll> [--old-node <folder with an old node.exe>]
// Every case has an unpacked release, a made-up game folder and a new, empty user profile of its own, and sees only what
// Windows brings, plus Node: no compiler, no git. Nothing outside those folders is written; one case gives a free drive
// letter to its folder for a few seconds. No running game is spoken to.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const argv = process.argv.slice(2), opt = n => { const i = argv.indexOf('--' + n); return i < 0 ? null : path.resolve(argv.splice(i, 2)[1]); };
const vicehook = opt('vicehook'), oldNode = opt('old-node'), zip = argv[0] && path.resolve(argv[0]);
if (!zip || !fs.existsSync(zip) || !vicehook || !fs.existsSync(vicehook)) { console.error('usage: node tools/check/check-broken-installs.mjs <zip> --vicehook <ViceHook.dll> [--old-node <folder>]'); process.exit(2); }
const SYS = path.join(process.env.SystemRoot, 'System32'), PS = path.join(SYS, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur broken é 日本 ')), NODE = path.dirname(process.execPath);
const put = (f, d = '') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };

function run(s, cmd, args, { cwd = s.dir, input, ms = 90000 } = {}) {
  return new Promise(ok => {
    const p = spawn(cmd, args, { cwd, env: s.env, windowsHide: true, timeout: ms, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '';
    for (const o of [p.stdout, p.stderr]) o.setEncoding('utf8').on('data', d => { out += d; });
    p.once('error', e => ok({ code: -1, out: e.message })); p.once('close', code => ok({ code, out: out.replace(/\x1b\[[0-9;]*m/g, '') }));
    p.stdin.on('error', () => {}); p.stdin.end(input);
  });
}
const flat = t => t.replace(/\s*\r?\n\s*(\|\s*)?/g, ' ').replace(/ {2,}/g, ' ').trim();
// The game folder's settings are saved unless a case is about that.
async function site(name, { node = NODE, installed = false } = {}) {
  const base = path.join(BASE, name), home = path.join(base, 'Zoë Müller'), game = path.join(base, 'Jeux à moi'), mods = path.join(game, 'mods'), temp = path.join(home, 'Temp');
  fs.mkdirSync(temp, { recursive: true }); fs.mkdirSync(mods, { recursive: true }); fs.copyFileSync(vicehook, path.join(mods, 'ViceHook.dll'));
  const env = { SystemRoot: process.env.SystemRoot, windir: process.env.SystemRoot, SystemDrive: process.env.SystemDrive, ComSpec: path.join(SYS, 'cmd.exe'), PATHEXT: '.COM;.EXE;.BAT;.CMD', 'ProgramFiles(x86)': path.join(base, 'none'),
    USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TEMP: temp, TMP: temp, PATH: [SYS, process.env.SystemRoot, path.dirname(PS), ...(node ? [node] : [])].join(';'), AUTEUR_PIPE: 'auteur-broken-' + randomUUID(), AUTEUR_OFFLINE: '1' };
  const s = { base, game, mods, env, node, dir: base };
  const un = await run(s, path.join(SYS, 'tar.exe'), ['-xf', zip]);
  if (un.code) throw Error('the zip did not unpack: ' + un.out);
  s.dir = path.join(base, fs.readdirSync(base).find(n => /^auteur-.*-win64$/.test(n)));
  s.asi = path.join(mods, 'Auteur.asi'); s.helper = path.join(s.dir, 'capture', 'build', 'auteur-capture.exe'); s.local = path.join(s.dir, 'auteur.local.json');
  if (installed) { const r = await sync(s); if (r.code) throw Error(r.out); }
  return s;
}
const sync = async (s, args = ['-GameDir', s.game], dir = s.dir) => { const r = await run(s, PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'tools', 'sync.ps1'), ...args]); return { ...r, out: flat(r.out) }; };
// As an agent has it: the server over stdio, one script.
async function check(s, node = s.node || NODE, dir = s.dir) {
  const line = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
  // The server's folder can be cleared only once it has ended, so its end is waited for.
  return await new Promise((done, no) => {
    let answer; const ok = v => { answer = v; };
    const p = spawn(path.join(node, 'node.exe'), [path.join(dir, 'mcp', 'server.mjs')], { cwd: s.base, env: s.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = '';
    const t = setTimeout(() => { p.kill(); no(Error('setup.check gave no answer. ' + err)); }, 60000);
    p.once('error', no); p.once('close', () => { clearTimeout(t); answer === undefined ? no(Error('the server ended without an answer. ' + err)) : done(answer); }); p.stderr.on('data', d => { err += d; });
    p.stdout.setEncoding('utf8').on('data', d => { out += d; const l = out.split('\n').slice(0, -1).map(x => JSON.parse(x)).find(x => x.id === 2); if (!l) return; clearTimeout(t); p.stdin.end();
      const text = l.result.content.at(-1).text, at = text.indexOf('{'); if (l.result.isError) return ok(text); try { ok(JSON.parse(text.slice(at, text.lastIndexOf('}') + 1))); } catch { ok(text); } });
    p.stdin.write(line(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '0' } }) + line(2, 'tools/call', { name: 'run', arguments: { code: 'return await setup.check()' } }));
  });
}
const deny = async (s, dir) => { const me = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`; await run(s, path.join(SYS, 'icacls.exe'), [dir, '/deny', `${me}:(OI)(CI)(WD,AD,DC,DE)`]); return () => run(s, path.join(SYS, 'icacls.exe'), [dir, '/remove:d', me]); };

const NO_DATA = /Downloaded data is missing/, OK = /Installed Auteur\.asi/;
// name, what is done, what the installer has to say, what setup.check has to say.
const CASES = [
  ['A new user, nothing but Windows and Node', async () => { const s = await site('clean'); return { said: await sync(s), found: await check(s) }; }, [0, OK], NO_DATA],
  ['Another drive letter', async () => {
    const s = await site('drive'), used = 'ZYXWVUTSRQPONMLKJIHG'.split('').find(l => !fs.existsSync(l + ':\\')); if (!used) throw Error('no free drive letter');
    await run(s, path.join(SYS, 'subst.exe'), [used + ':', s.base], { cwd: BASE });
    try { const dir = used + ':\\' + path.basename(s.dir), said = await sync(s, ['-GameDir', used + ':\\Jeux à moi'], dir); return { said, found: await check(s, undefined, dir) }; }
    finally { await run(s, path.join(SYS, 'subst.exe'), [used + ':', '/d'], { cwd: BASE }); }
  }, [0, OK], NO_DATA],
  ['No Node.js', async () => { const s = await site('nonode', { node: null }); return { said: await sync(s) }; }, [0, /Installed Auteur\.asi.*Node\.js was not found\..*Install Node/], null],
  ...(oldNode ? [['An old Node.js', async () => { const s = await site('oldnode', { node: oldNode }); return { said: await sync(s), found: await check(s) }; }, [0, /Installed Auteur\.asi.*is too old for Auteur/], /that is too old: it needs 22\.13/]] : []),
  ['A game folder that may not be changed', async () => {
    const s = await site('readonly'), undo = await deny(s, s.mods); fs.writeFileSync(s.local, JSON.stringify({ gameDir: s.game }));
    try { return { said: await sync(s), found: await check(s) }; } finally { await undo(); }
  }, [1, /You may not write to .* as administrator/], /This user may not write to that folder/],
  ['An Auteur folder that may not be changed', async () => { const s = await site('ownfolder'), undo = await deny(s, s.dir); try { return { said: await sync(s) }; } finally { await undo(); } }, [1, /could not be written.*Move it to a folder of yours/], null],
  ['An older Auteur is installed', async () => {
    const s = await site('older'); put(s.asi, fs.readFileSync(path.join(s.dir, 'prebuilt', 'Auteur.asi')).subarray(0, -16)); fs.chmodSync(s.asi, 0o444); fs.writeFileSync(s.local, JSON.stringify({ gameDir: s.game }));
    const found = await check(s); return { said: await sync(s), found };
  }, [0, /over the one that was there/], /another build than the one this Auteur brought/],
  ['ViceHook is too old', async () => {
    const s = await site('oldhook'), f = path.join(s.mods, 'ViceHook.dll'), b = fs.readFileSync(f), at = b.indexOf(Buffer.from('FileVersion\0', 'utf16le')); b.write('0.29.1', b.indexOf(Buffer.from('0.', 'utf16le'), at + 24), 'utf16le'); fs.writeFileSync(f, b);
    return { said: await sync(s), found: await check(s) };
  }, [0, /ViceHook 0\.29\.1 is too old/], /ViceHook 0\.29\.1 is too old/],
  ['No ViceHook', async () => { const s = await site('nohook'); fs.rmSync(path.join(s.mods, 'ViceHook.dll')); fs.writeFileSync(s.local, JSON.stringify({ gameDir: s.game })); return { said: await sync(s), found: await check(s) }; }, [1, /No mods\\ViceHook\.dll.*Install ViceHook/], /ViceHook is not installed/],
  ['The game folder is not known', async () => { const s = await site('nogame'); return { said: await sync(s, ['-GameDir', path.join(s.base, 'nowhere')]), found: await check(s) }; }, [1, /There is no folder/], /does not know where the game is/],
  ['The game folder was moved', async () => { const s = await site('moved', { installed: true }); fs.renameSync(s.game, s.game + ' 2'); return { said: await sync(s, []), found: await check(s) }; }, [1, /There is no folder/], /game folder is gone/],
  ['Only a part of the zip was unpacked', async () => { const s = await site('part'); for (const n of fs.readdirSync(s.dir)) if (n !== 'tools') fs.rmSync(path.join(s.dir, n), { recursive: true }); return { said: await sync(s) }; }, [1, /Unpack the whole zip/], null],
  ['An antivirus took the addon, before and after', async () => { const s = await site('virus', { installed: true }); fs.rmSync(s.asi); const found = await check(s); fs.rmSync(path.join(s.dir, 'prebuilt', 'Auteur.asi')); return { said: await sync(s), found }; }, [1, /Auteur\.asi is missing \(an antivirus/], /The addon is not installed/],
  ['An antivirus took the capture helper', async () => { const s = await site('helper', { installed: true }); fs.rmSync(s.helper); const found = await check(s); return { said: await sync(s), found }; }, [0, /Capture helper ready/], /capture helper is missing/],
  ['ViceHook set the addon aside after a crash', async () => { const s = await site('aside', { installed: true }); put(path.join(s.mods, 'ViceHook-setaside.txt'), 'Auteur.asi|-|crash|10:00|\n'); return { said: await sync(s), found: await check(s) }; }, [0, /set Auteur aside after a crash/], /set Auteur aside after a crash/],
  ['A damaged settings file', async () => { const s = await site('json'); fs.writeFileSync(s.local, '{ "gameDir": "C:\\'); return { said: await sync(s), found: await check(s) }; }, [1, /auteur\.local\.json is not valid JSON/], /auteur\.local\.json is not valid JSON/],
  ['PowerShell restricted by the computer\'s rules', async () => { const s = await site('mode'), r = await run(s, PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'; & '${path.join(s.dir, 'tools', 'sync.ps1')}' -GameDir '${s.game}'`]); return { said: { code: r.code, out: flat(r.out) } }; }, [1, /ConstrainedLanguage mode only/], null],
];

let failed = 0; const rows = [], queue = [...CASES.entries()], cut = t => (t.length > 330 ? t.slice(0, 327) + '...' : t).replaceAll('|', '\\|');
// Without the paths of this computer, so that the table can be shown.
// (Windows PowerShell writes to a pipe in the console's old letters, so its paths are found by their shape.) Nor with the place
// in the script that PowerShell adds to an error.
const plain = t => flat(t).replace(/[A-Z]:\\[^"'|:]*?auteur broken \S+ \S+ \w{6}\\\w+/g, 'C:').replaceAll(oldNode ?? '\0', 'C:\\node').replaceAll(os.homedir(), '~').replace(/ At [A-Z]:\\[^:]*sync\.ps1:\d+ char:.*$/, '').replace(/Jeux \S+ moi/g, 'Game').replace(/^Game: \S+Game (Using the prebuilt.*?needed\. )?/, '');
await Promise.all(Array.from({ length: Math.max(2, Math.min(6, os.availableParallelism() >> 2)) }, async () => {
  for (let c; (c = queue.shift());) {
    const [i, [name, fn, [code, says], finds]] = c;
    try {
      const { said, found } = await fn(), problems = typeof found === 'string' ? [{ what: found, next: '' }] : found?.problems ?? [], hit = finds && problems.find(p => finds.test(p.what + ' ' + p.next));
      const good = !!said.code === !!code && says.test(said.out) && (!finds || !!hit); if (!good) failed++;

      rows[i] = `| ${good ? '' : 'FAIL '}${name} | ${cut(plain(said.out).slice(code ? 0 : Math.max(0, plain(said.out).search(says))))} | ${finds ? cut(plain(hit ? `${hit.what} **Next:** ${hit.next}` : JSON.stringify(found))) : '(the server cannot be asked in this case)'} |`;
    } catch (e) { failed++; rows[i] = `| FAIL ${name} | ${cut(plain(String(e.message)))} | |`; }
  }
}));
console.log('| What is broken | The installer | setup.check() |\n|---|---|---|\n' + rows.join('\n'));
fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
console.log(failed ? `\n${failed} of ${CASES.length} FAILED` : `\nall ${CASES.length} named`);
process.exit(failed ? 1 : 0);
