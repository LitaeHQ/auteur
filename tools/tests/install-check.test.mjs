// setup.check() on installs that are broken on purpose, each in one way: it has to name that thing and a next step.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur check é 日本 '));
process.env.AUTEUR_OFFLINE = '1';
delete process.env.AUTEUR_PIPE;
const { checkInstall, installLines } = await import('../../mcp/install_check.mjs');
const { fileVersion, peImports } = await import('../../mcp/pe.mjs');
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const put = (f, data = 'x') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };

// The smallest file with an import table and a version: enough for whoever reads it, nothing Windows would run.
function program(libraries, version, extra = '') {
  const b = Buffer.alloc(4096), pe = 0x80, opt = pe + 24, table = opt + 240, rva = 0x1000, raw = 0x400;
  b.write('MZ'); b.writeUInt32LE(pe, 0x3c); b.write('PE\0\0', pe, 'latin1'); b.writeUInt16LE(0x8664, pe + 4); b.writeUInt16LE(1, pe + 6); b.writeUInt16LE(240, pe + 20);
  b.writeUInt16LE(0x20b, opt); b.writeUInt32LE(16, opt + 108); b.writeUInt32LE(rva, opt + 112 + 8);
  b.writeUInt32LE(rva, table + 12); b.writeUInt32LE(2048, table + 16); b.writeUInt32LE(raw, table + 20);
  let text = raw + 20 * (libraries.length + 1);
  libraries.forEach((n, i) => { b.writeUInt32LE(text - raw + rva, raw + 20 * i + 12); text += b.write(n + '\0', text, 'latin1'); });
  if (version) b.write(`FileVersion\0\0${version}\0`, 3000, 'utf16le');
  b.write(extra, 3600, 'latin1');
  return b;
}
let n = 0;
function site() {
  const root = path.join(BASE, String(++n)), game = path.join(root, 'Jeux à moi'), mods = path.join(game, 'mods'), system = path.join(root, 'system');
  for (const f of ['kernel32.dll', 'ole32.dll']) put(path.join(system, f));
  const asi = program(['ViceHook.dll', 'KERNEL32.dll'], null, 'built today');
  put(path.join(mods, 'ViceHook.dll'), program(['KERNEL32.dll', 'api-ms-win-core-x-l1-1-0.dll'], '0.35.0')); put(path.join(mods, 'Auteur.asi'), asi);
  put(path.join(root, 'prebuilt', 'manifest.json'), JSON.stringify({ files: { 'Auteur.asi': createHash('sha256').update(asi).digest('hex') } }));
  put(path.join(root, 'mcp', 'server.mjs'), "const VERSION = '1.0.0';");
  put(path.join(root, 'capture', 'build', 'auteur-capture.exe'), program(['KERNEL32.dll']));
  for (const f of ['facts.json', 'wiki.sqlite', 'natives.json']) put(path.join(root, 'mcp', 'knowledge', 'data', f), 'data');
  put(path.join(root, 'upstream', 'vicehook', 'data', 'natives-1.json'), '{}');
  put(path.join(root, 'auteur.local.json'), JSON.stringify({ gameDir: game }));
  process.env.AUTEUR_SETUP = root;
  return { root, game, mods, system, check: (more = {}) => checkInstall({ root, system, ...more }) };
}
const HELLO = s => ({ mods_dir: s.mods, auteur: '1.0.0', protocol: 4, built: 'built today', pid: 1 });

test('an install with nothing wrong is said to be right, with and without a game, and status stays quiet', () => {
  const s = site();
  for (const r of [s.check(), s.check({ hello: HELLO(s) })]) { assert.deepEqual(r.problems, []); assert.equal(r.ok, true); assert.ok(r.fine.length > 5); }
  assert.deepEqual(installLines({ root: s.root, system: s.system }), []);
});

const BROKEN = [
  ['an old Node', () => ({ node: '20.11.1' }), /Node\.js 20\.11\.1/, /Install the current one from https:\/\/nodejs\.org/],
  ['settings that are no JSON', s => { put(path.join(s.root, 'auteur.local.json'), '{ "gameDir": '); }, /auteur\.local\.json is not valid JSON/, /delete it and run tools\\sync\.ps1/],
  ['no game folder known', s => fs.rmSync(path.join(s.root, 'auteur.local.json')), /does not know where the game is/, /Start the game.*sync\.ps1/],
  ['a game folder that moved', s => fs.renameSync(s.game, s.game + ' 2'), /game folder is gone/, /-GameDir/],
  ['no ViceHook', s => fs.rmSync(path.join(s.mods, 'ViceHook.dll')), /ViceHook is not installed/, /install ViceHook there/],
  ['an old ViceHook', s => { put(path.join(s.mods, 'ViceHook.dll'), program(['KERNEL32.dll'], '0.29.1')); }, /ViceHook 0\.29\.1 is too old/, /0x000NULL\/vicehook/],
  ['a ViceHook that was cut off', s => { put(path.join(s.mods, 'ViceHook.dll'), 'MZ'); }, /ViceHook\.dll is damaged/, /Install ViceHook again/],
  ['no Visual C++ runtime for a ViceHook that needs one', s => { put(path.join(s.mods, 'ViceHook.dll'), program(['KERNEL32.dll', 'VCRUNTIME140.dll'], '0.35.0')); }, /ViceHook\.dll cannot be loaded.*VCRUNTIME140/, /vc_redist\.x64\.exe/],
  ['no addon', s => fs.rmSync(path.join(s.mods, 'Auteur.asi')), /Auteur\.asi is not in/, /sync\.ps1 -GameDir ".*Jeux à moi"/],
  ['the addon of another release', s => { put(path.join(s.mods, 'Auteur.asi'), program(['KERNEL32.dll'])); }, /another build than the one this Auteur brought/, /sync\.ps1/],
  ['an addon set aside after a crash', s => { put(path.join(s.mods, 'ViceHook-setaside.txt'), 'Auteur.asi|-|crash|10:00|x\n'); }, /set Auteur aside after a crash \(10:00\)/, /mods on Auteur\.asi/],
  ['an addon ViceHook would not load', s => { put(path.join(s.mods, 'ViceHook.log'), '[1:00:00.000] plugin Auteur.asi loaded\n[2:00:00.000] plugin Auteur.asi did not load (Windows error 127): it needs vhNew, which this ViceHook doesn\'t have\n'); }, /did not load the addon.*vhNew/, /newer ViceHook/],
  ['an addon that was replaced while the game ran', s => ({ hello: { ...HELLO(s), built: 'built last week' } }), /runs an older Auteur\.asi \(built last week\)/, /Press Insert/],
  ['an addon of another version than the server', s => ({ hello: { ...HELLO(s), auteur: '0.9.0' } }), /\(0\.9\.0, protocol 4\) and this server \(1\.0\.0/, /sync\.ps1/],
  ['no capture helper', s => fs.rmSync(path.join(s.root, 'capture'), { recursive: true }), /capture helper is missing/, /antivirus/],
  ['an N edition of Windows', s => { put(path.join(s.root, 'capture', 'build', 'auteur-capture.exe'), program(['KERNEL32.dll', 'MFPlat.DLL'])); }, /has no MFPlat\.DLL/, /Media Feature Pack/],
  ['no downloaded data', s => fs.rmSync(path.join(s.root, 'mcp', 'knowledge'), { recursive: true }), /Downloaded data is missing: .*facts\.json.*wiki\.sqlite/, /node mcp\\knowledge\\build\.mjs --all/],
  ['no list of natives', s => fs.rmSync(path.join(s.root, 'upstream'), { recursive: true }), /list of the game's natives is missing/, /Unpack the whole release again/],
  ['a part of the language that does not load', () => ({ parts: ['film.mjs: gone'] }), /did not load: film\.mjs/, /Unpack the release again/],
];
for (const [name, damage, what, next] of BROKEN) test(name, () => {
  const s = site(), given = damage(s), r = s.check(given && typeof given === 'object' ? given : {});
  assert.equal(r.ok, false);
  const p = r.problems.find(x => what.test(x.what));
  assert.ok(p, JSON.stringify(r.problems));
  assert.match(p.next, next);
  assert.equal(r.problems.length, 1, 'one cause is one problem: ' + JSON.stringify(r.problems));
});

test('a real program: its libraries are all in this Windows, and its version is read', { skip: process.platform !== 'win32' }, () => {
  assert.ok(peImports(process.execPath).length > 3);
  assert.equal(fileVersion(process.execPath), process.versions.node);
});
