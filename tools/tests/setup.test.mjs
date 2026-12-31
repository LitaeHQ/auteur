// The way an agent gets from "no game is running" to a started game, and what is kept of it: mcp/setup.mjs, in a folder of
// its own. No launcher is named, started or changed.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-setup-'));
process.env.AUTEUR_OFFLINE = '1';
process.env.AUTEUR_PIPE = '\\\\.\\pipe\\auteur-setup-none-' + process.pid;
delete process.env.AUTEUR_CRASH_LOG;
const S = await import('../../mcp/setup.mjs');
const files = await import('../../mcp/gamefiles.mjs');

let dir, n = 0;
const put = (name, text = '') => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const stored = () => JSON.parse(fs.readFileSync(S.setupFile(), 'utf8'));
beforeEach(() => { dir = path.join(BASE, String(++n)); fs.mkdirSync(dir); process.env.AUTEUR_SETUP = dir; S.gameAnswered(); });
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

// An MCP client in a few lines: the server as an agent has it.
function agent() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'mcp/server.mjs')], { env: process.env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let buf = '', id = 0;
  srv.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); waiting.get(m.id)?.(m.result); } });
  const rpc = (method, params) => new Promise(r => { waiting.set(++id, r); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).content.at(-1).text;
  return { rpc, call, run: code => call('run', { code }), close: () => new Promise(r => { srv.once('exit', r); srv.stdin.end(); }) };
}

test('nothing saved: ask the user, with the exact call; no secrets are asked for', () => {
  assert.equal(S.known().state, 'nothing');
  const text = S.guide();
  assert.match(text, /^No game is running and no setup is saved\. Look for likely installs with your own tools, ask the user/);
  assert.match(text, /await setup\.save\(\{ name: .*location: .*start: /);
  assert.match(text, /Do not ask for or save passwords or tokens/);
  assert.doesNotMatch(text.replace(/Do not ask for or save passwords or tokens/, ''), /password|token|credential|account/i);
});

test('only the game folder is known: asks for the start alone, and saving that is enough', async () => {
  fs.writeFileSync(path.join(dir, 'auteur.local.json'), '\ufeff' + JSON.stringify({ gameDir: dir, gameFiles: 'x' }));
  assert.equal(S.known().state, 'partly');
  const text = S.guide();
  assert.ok(text.includes(`Location: ${dir}`));
  assert.match(text, /Not known yet: how the user starts the game\./);
  assert.match(text, /await setup\.save\(\{ start: "[^"]*" \}\)/);
  const before = fs.readFileSync(path.join(dir, 'auteur.local.json'));
  const r = await S.saveSetup({ start: 'run play.exe' });
  assert.equal(r.stillMissing, undefined);
  assert.equal(S.getSetup().location, dir);
  assert.equal(S.known().state, 'saved');
  assert.deepEqual(fs.readFileSync(path.join(dir, 'auteur.local.json')), before, 'the other settings are not touched');
});

test('saved: start, wishes and short notes in full, long ones by title', async () => {
  put('play.exe', 'x');
  await S.saveSetup({ name: 'Mine', location: dir, start: 'Open play.exe\nPress Play', preferences: 'Windowed', version: '1.0' });
  await S.saveNote({ title: 'Graphics presets', text: 'Low, Medium, High' });
  await S.saveNote({ title: 'All settings', text: 'long '.repeat(200) });
  const text = S.guide();
  for (const part of ['saved setup "Mine"', 'Press Play', 'The user wants: Windowed', 'Version: 1.0', 'Low, Medium, High', 'More notes: "All settings"', 'your own tools']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('long long') && !text.includes('outdated'));
  assert.deepEqual(S.findNotes('graphics ultra').map(x => x.title), []);
  assert.deepEqual(S.findNotes('which graphics preset is there').map(x => x.title), ['Graphics presets']);
  assert.equal(S.getSetup().notes[1].text.length, 999);
});

test('a second setup leaves the default alone; what is forgotten is given back in the answer', async () => {
  await S.saveSetup({ name: 'A', location: dir, start: 'a' });
  assert.equal((await S.saveSetup({ name: 'B', location: dir, start: 'b' })).default, false);
  assert.equal(S.getSetup().name, 'A');
  assert.deepEqual(S.getSetup().otherSetups, ['B']);
  assert.equal(S.getSetup('b').start, 'b');
  await S.saveNote({ title: 'N', text: 'one', setup: 'B' });
  assert.equal((await S.saveNote({ title: 'n', text: 'two', setup: 'B' })).replaced, 'one');
  assert.equal((await S.saveNote({ title: 'n', setup: 'B' })).confirmed, true);
  assert.equal(S.findNotes('two')[0].setup, 'B');
  assert.equal((await S.forget({ note: 'N', setup: 'B' })).text, 'two');
  await S.saveSetup({ name: 'B', default: true });
  assert.equal(S.getSetup().name, 'B');
  assert.equal((await S.forget({ setup: 'B' })).default, 'A');
  await assert.rejects(S.saveSetup({ password: 'x' }), /there is no password/);
  await assert.rejects(S.saveNote({ title: 'nowhere' }), /no note "nowhere"/);
  await assert.rejects(S.forget({}), /note: "title"/);
});

test('a note and the version are marked once the launcher changed, and not after they were looked at again', async () => {
  const exe = put('app/launch.exe', 'one'), version = put('app/version.txt', '1');
  await S.saveSetup({ name: 'A', location: path.join(dir, 'app'), start: 'a', version: '1' });
  await S.saveNote({ title: 'Presets', text: 'three' });
  assert.equal(S.findNotes()[0].outdated, undefined);
  fs.writeFileSync(exe, 'other');
  assert.match(S.findNotes()[0].outdated, /may be outdated: check it again \(changed since it was written: launch\.exe\)/);
  assert.match(S.guide(), /but launch\.exe changed since/);
  assert.match(S.getSetup().versionOutdated, /launch\.exe/);
  await S.saveNote({ title: 'Presets' });
  await S.saveSetup({ version: '2', files: ['version.txt'] });
  assert.match(S.findNotes()[0].outdated, /seen on version 1, now 2/);
  await S.saveNote({ title: 'Presets', text: 'four' });
  assert.ok(!S.guide().includes('outdated'));
  // The named version file counts by what is in it, and the program does not count any more.
  fs.writeFileSync(exe, 'again'); fs.writeFileSync(version, '1');
  assert.equal(S.findNotes()[0].outdated, undefined);
  fs.writeFileSync(version, '3');
  assert.match(S.findNotes()[0].outdated, /version\.txt/);
  fs.rmSync(path.join(dir, 'app'), { recursive: true });
  assert.match(S.guide(), /nothing is there right now/);
});

test('processes that write at once lose nothing, also after a writer died with the lock', async () => {
  await S.saveSetup({ name: 'A', location: dir, start: 'a' });
  const dead = spawn(process.execPath, ['-e', '']);
  await new Promise(r => dead.once('exit', r));
  fs.writeFileSync(S.setupFile() + '.lock', dead.pid + ' gone');
  const code = `const S = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'mcp/setup.mjs')).href)}); await Promise.all(Array.from({ length: 12 }, (_, i) => S.saveNote({ title: process.argv[1] + i, text: 'x' })));`;
  const ends = await Promise.all(['p', 'q', 'r'].map(id => new Promise(r => { const p = spawn(process.execPath, ['--input-type=module', '-e', code, id], { env: process.env, stdio: 'inherit' }); p.once('exit', r); })));
  assert.deepEqual(ends, [0, 0, 0]);
  assert.equal(new Set(stored().setups[0].notes.map(x => x.title)).size, 36);
  assert.deepEqual(fs.readdirSync(dir), ['auteur.setup.json'], 'no lock or temporary file stays');
});

test('a damaged file is reported and kept to the byte', async () => {
  for (const bad of ['{ "format": 1, "setups": [ {"name": "A"', '{}', '{"format":2,"setups":[]}', '{"format":1,"setups":[{"name":"A"}]}', '']) {
    fs.writeFileSync(S.setupFile(), bad);
    S.gameAnswered();
    assert.equal(S.known().state, 'unreadable');
    assert.match(S.closedText(), /damaged.*kept exactly as it is/s);
    assert.match(S.getSetup().problem, /cannot be read/);
    for (const f of [() => S.saveSetup({ start: 'x' }), () => S.saveNote({ title: 'a', text: 'b' }), () => S.forget({ setup: 'A' })]) await assert.rejects(f(), /cannot be read/);
    assert.equal(fs.readFileSync(S.setupFile(), 'utf8'), bad);
    assert.deepEqual(fs.readdirSync(dir), ['auteur.setup.json']);
  }
});

test('told in full once, then in a line; in full again when it changed, a game answered, or time went by', async () => {
  const full = S.closedText(1000);
  assert.ok(full.includes('\n'));
  assert.doesNotMatch(S.closedText(2000), /\n/);
  await S.saveSetup({ name: 'A', location: dir, start: 'press Play' });
  assert.match(S.closedText(3000), /saved setup "A"/);
  assert.match(S.closedText(4000), /^No game is running\. The user starts theirs like this \(ask before you do\): press Play \(setup\.get\(\) has the rest\)\.$/);
  assert.match(S.closedText(4500, true), /^Saved setup "A"/);
  for (const text of [S.guide(S.known(), true), S.closedText(4600, true)]) assert.doesNotMatch(text, /No game is running|Start the game/);
  S.gameAnswered();
  assert.match(S.closedText(5000), /saved setup "A"/);
  assert.match(S.closedText(5000 + 600001), /saved setup "A"/);
});

test('the reason: a game that is still starting is not started twice, a missing addon is named', () => {
  const e = { first: true, message: 'plain' };
  assert.equal(files.closedReason(e, { running: null }), 'plain');
  assert.match(files.closedReason(e, { mods: dir, running: null }), /game is not running, and Auteur\.asi is not in .*sync\.ps1/);
  assert.match(files.closedReason(e, { mods: dir, running: 7 }), /process 7 .*still be starting.*sync\.ps1.*do not start the game twice/);
  assert.match(files.closedReason(e, { mods: dir, running: undefined }), /did not say in time.*do not start the game twice/);
  put('Auteur.asi');
  assert.equal(files.closedReason(e, { mods: dir, running: null }), "Can't reach the game (the game is not running).");
  assert.equal(files.closedReason({ message: 'The game is gone: ...' }, { mods: dir, running: 7 }), 'The game is gone: ...');
});

test('the mods folder and the crash log come from the setup too, the local file first', async () => {
  put('launcher/mods/ViceHook.dll'); put('other/mods/ViceHook.dll');
  const crash = pid => `unix time 1700000000, process ${pid}\nlarp: unhandled exception\n`;
  put('logs/title/crashes.log', crash(424242)); const single = put('own.log', crash(434343));
  await S.saveSetup({ name: 'A', location: path.join(dir, 'launcher'), start: 'a', crashLog: '../logs' });
  assert.equal(files.configuredModsDir().mods_dir, path.join(dir, 'launcher', 'mods'));
  assert.ok(files.crashes().some(c => c.pid === 424242));
  put('auteur.local.json', JSON.stringify({ gameDir: path.join(dir, 'other'), crashLog: single }));
  assert.equal(files.configuredModsDir().mods_dir, path.join(dir, 'other', 'mods'));
  await S.saveSetup({ crashLog: single });
  assert.equal(files.crashes().filter(c => c.pid === 434343).length, 1, 'one file named twice is read once');
});

test('a program of the saved folder that runs is found', { skip: process.platform !== 'win32' }, async () => {
  put('mods/ViceHook.dll');
  const exe = path.join(dir, `auteur-test-${process.pid}.exe`);
  fs.copyFileSync(process.execPath, exe);
  await S.saveSetup({ name: 'A', location: dir, start: 'a' });
  const p = spawn(exe, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
  try { await new Promise((r, no) => { p.once('spawn', r); p.once('error', no); }); assert.equal(files.runningGame(), p.pid); }
  finally { const end = new Promise(r => p.once('exit', r)); p.kill(); await end; }
  assert.equal(files.runningGame(), null);
});

// ---- preferences: each session below is a server of its own, as a new agent has it -----------------------------------
const QUESTION = /Put one short question to them/;
async function session(work) {
  const a = agent();
  try { const told = (await a.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).instructions; return await work(a, told); } finally { await a.close(); }
}
test('first ask: the question comes when the game is needed, once, and no later session has it, answered or not', async () => {
  await session(async (a, told) => {
    assert.doesNotMatch(told, QUESTION);
    assert.doesNotMatch(await a.run('return await setup.get()'), QUESTION);
    assert.doesNotMatch(await a.call('help', { goal: 'spawn.vehicle' }), QUESTION, 'nothing that needs no game asks');
    const first = await a.run('return await me.pos()');
    assert.match(first, QUESTION);
    assert.match(first, /setup\.prefer\(\{ window: .*No answer.*go on with the defaults/s);
    assert.doesNotMatch(await a.call('status'), QUESTION);
  });
  await session(async (a, told) => {
    assert.doesNotMatch(told + await a.call('status') + await a.run('return await me.pos()'), QUESTION);
    const p = JSON.parse((await a.run('return await setup.prefer()')).match(/\{.*\}/s)[0]);
    assert.equal(p.asked, true);
    assert.deepEqual([p.preferences.sound.value, p.preferences.show.value, p.preferences.ask.value, p.preferences.show.from], ['on', 'pictures', 'when unclear', 'default']);
  });
});
test('two sessions that need the game at the same moment: one of them asks', async () => {
  const seen = await Promise.all([1, 2, 3].map(() => session(a => a.call('status'))));
  assert.equal(seen.filter(t => QUESTION.test(t)).length, 1);
});
test('no ask: who saved a wish, in words or as a value, is not asked', async () => {
  await S.saveSetup({ name: 'A', location: dir, start: 'a', preferences: 'Windowed' });
  assert.doesNotMatch(await session(a => a.call('status')), QUESTION);
  await S.saveSetup({ preferences: null }); await S.savePreferences({ overlay: false });
  assert.doesNotMatch(await session(a => a.call('status')), QUESTION);
  assert.equal(fs.existsSync(S.setupFile() + '.asked'), false);
});
test('never ask: a later session is told so on connecting, and is not sent to ask about the setup either', async () => {
  await session(a => a.run('await setup.prefer({ ask: "never" })'));
  await session(async (a, told) => {
    assert.match(told.slice(0, 2000), /saved preferences: never ask questions/);
    const text = await a.call('status');
    assert.doesNotMatch(text, QUESTION);
    assert.match(text, /find out yourself what is used/);
    assert.match(text, /Questions: none\. Decide yourself/);
  });
});
test('follow: a later session starts the game as saved, and wrong values are refused by name', async () => {
  await session(async a => {
    await a.run(`await setup.save({ name: "A", location: ${JSON.stringify(dir)}, start: "press Play" }); await setup.prefer({ window: "windowed", sound: "silent", show: "video" })`);
    assert.match(await a.run('await setup.prefer({ sound: "loud" })'), /sound is "on" \| "silent"/);
    assert.match(await a.run('await setup.prefer({ colour: 1 })'), /there is no "colour"/);
    assert.match(await a.run('await setup.save({ preferences: { sound: "silent" } })'), /setup\.prefer/);
  });
  await session(async (a, told) => {
    assert.match(told, /saved preferences: windowed, silent, show video/);
    assert.match(await a.call('status'), /press Play.*window: windowed.*AUTEUR_SILENT=on.*as video/s);
    await a.run('await setup.prefer({ window: null })');
  });
  await session(async (a, told) => assert.match(told, /saved preferences: silent, show video/));
});
test('follow: clips, sheets and capture.show take what the script leaves out, say so, and go to the folder of the user', async () => {
  const { install } = await import('../../mcp/lang/modules/capture.mjs'), real = await import('../../mcp/capture.mjs'), sent = [];
  const answers = { clipStart: q => ({ clip: 7, path: q.out, width: q.maxWidth, fps: q.fps }), clipStop: () => ({ result: { path: sent.findLast(x => x.cmd === 'clipStart').out, sound: 'none: test' } }), still: () => ({ data: 'eA==', mimeType: 'image/jpeg', width: 1, height: 1 }) };
  const cap = { built: () => true, status: () => ({ running: true }), stamp: () => 'now', clockMs: () => 0, outPath: real.outPath, call: async (cmd, q) => { sent.push({ cmd, ...q }); return cmd === 'clipStatus' ? { clips: [{ clip: 7, path: 'x' }] } : answers[cmd]?.(q) ?? { path: q.out }; } };
  const s = { h: { pid: 1 }, images: [], controller: new AbortController() };
  class None {}
  const { shot, capture } = install({ s, req: async () => ({ ok: false, reason: 'test' }), sleep: async () => {}, log() {}, GtaError: Error, Entity: None, Group: None, Ped: None, Vehicle: None, handleOf: x => x, me: {}, globals: {} }, cap).globals;
  const folder = path.join(dir, 'Mijn vidéos');
  await S.savePreferences({ show: 'video', overlay: false, videoWidth: 640, videoFps: 24, folder });
  const r = await capture.show({ seconds: 1 }), started = sent.find(x => x.cmd === 'clipStart');
  assert.deepEqual([r.as, started.maxWidth, started.fps, started.overlay, path.dirname(started.out)], ['video', 640, 24, false, folder]);
  assert.deepEqual(r.fromPreferences, { overlay: false, maxWidth: 640, fps: 24, folder, show: 'video' });
  assert.equal(r.shown[0], started.out);
  sent.length = 0;
  const own = await capture.clip({ seconds: 1, fps: 60, maxWidth: 1920, overlay: true, out: path.join(dir, 'a.mp4') });
  assert.equal(own.fromPreferences, undefined);
  assert.equal(sent.find(x => x.cmd === 'clipStart').fps, 60);
  assert.deepEqual((await shot()).fromPreferences, { overlay: false });
  assert.equal((await capture.show({ as: 'pictures' })).as, 'pictures');
  put('a file'); await S.savePreferences({ folder: path.join(dir, 'a file', 'x') });
  await assert.rejects(capture.sheet(), /folder the user prefers.*cannot be used.*setup\.prefer\(\{ folder: null \}\)/);
});
test('a game that already runs: the question comes with the first result that is shown, once', async () => {
  assert.equal(S.closedText(1000, true).includes('one short question'), false, 'not while a game may be starting');
  assert.match(S.questionOnce(), QUESTION);
  assert.equal(S.questionOnce(), null);
});
test('the line on connecting stays in its room whatever is saved', async () => {
  const { brief } = await import('../../mcp/preferences.mjs');
  const all = { window: 'fullscreen', sound: 'silent', show: 'pictures', ask: 'before big changes', overlay: false, videoWidth: 3840, videoFps: 60, folder: 'D:/' + 'x'.repeat(300) };
  assert.ok(brief(all).length <= 150 && brief({ folder: all.folder }).length <= 150);
  assert.equal(brief({}), '');
});

test('which questions are about the launcher', () => {
  for (const q of ['start the game', 'launch gta 6', 'how do I start the game?', 'start the game in windowed mode', 'graphics presets', 'launcher settings', 'change the graphics quality', 'is the game running']) assert.ok(S.asksSetup(q), q);
  for (const q of ['rocket launcher', 'grenade launcher ammo', 'how does the game start a handshake', 'start a mission', 'run the game in slow motion', 'where is the player running', 'capture quality', 'fastest motorcycle', 'open the car door']) assert.ok(!S.asksSetup(q), q);
});

test('the whole way, as a new agent goes it through the server', async () => {
  put('launcher/start-game.exe', 'v1');
  const log = [], say = (who, what) => log.push(`${who}: ${what}`);
  let a = agent();
  const run = async code => { const out = await a.run(code); say('run', code + '\n' + out); return out; };
  const ask = async (tool, args) => { const out = await a.call(tool, args); say(tool, JSON.stringify(args || {}) + '\n' + out); return out; };
  try {
    const told = (await a.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).instructions;
    assert.match(told, /With no game running, status says how to start one: Auteur's own, or the user's if they mean theirs/);
    const first = await run('return await me.pos()');
    assert.match(first, /game is not running.*no setup is saved.*await setup\.save\(/s);
    const second = await run('return await me.pos()');
    assert.match(second, /No game is running\. What the user starts it with is not saved/);
    assert.ok(second.length < first.length);
    assert.match(await run(`return await setup.save({ name: "Example launcher", location: ${JSON.stringify(path.join(dir, 'launcher'))}, start: "Run start-game.exe, then press Play", preferences: "Windowed, medium graphics", version: "1.0" })`), /"saved":"Example launcher"/);
    await run('await setup.note({ title: "Graphics presets", text: "Low, Medium, High: the box at the top of Settings" }); await setup.note({ title: "Window mode", text: "Settings > Display, needs a restart" })');
  } finally { await a.close(); }
  say('---', 'a new session');
  a = agent();
  try {
    assert.match(await ask('status'), /not reachable.*saved setup "Example launcher".*press Play.*Windowed, medium.*Low, Medium, High/s);
    assert.match(await ask('help', { goal: 'graphics presets' }), /Noted earlier about it:\n"Graphics presets".*The user starts theirs like this.*Run start-game/s);
    assert.match(await ask('help', { goal: 'start the game' }), /Ask the user before you start theirs.*press Play.*Start the game with your own tools/s);
    fs.writeFileSync(path.join(dir, 'launcher', 'start-game.exe'), 'v2');
    assert.match(await ask('help', { goal: 'launcher settings' }), /may be outdated: check it again/);
    assert.match(await ask('capabilities'), /"reachable": false/);
    assert.match(await ask('help', { goal: 'setup.save' }), /setup\.save\(\{ name/);
    assert.match(await run('return await setup.notes("window")'), /"title":"Window mode"/);
    assert.match(await run('return await setup.notes("window", { setups: "x" })'), /setup/);
    assert.match(await ask('inspect'), /No game is running/);
  } finally {
    await a.close();
    if (process.env.AUTEUR_TRANSCRIPT) fs.writeFileSync(process.env.AUTEUR_TRANSCRIPT, log.join('\n\n').replaceAll(JSON.stringify(dir).slice(1, -1), 'D:').replaceAll(dir, 'D:'));
  }
});
