// Which game processes count as ended (gamefiles.deadProcesses), and what is learned from it (learned.takeEndings).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-endings-'));
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_CRASH_LOG = path.join(dir, 'crashes.log');
const files = await import('../../mcp/gamefiles.mjs'), { Learned } = await import('../../mcp/lang/learned.mjs');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const h = { mods_dir: dir }, ask = '{"op":"world.teleport","params":{}}';
const journal = lines => fs.writeFileSync(path.join(dir, 'Auteur.journal'), lines.join('\n') + '\n');
const crashed = text => fs.writeFileSync(process.env.AUTEUR_CRASH_LOG, text);
const gone = () => { const p = spawnSync(process.execPath, ['-e', '']); return p.pid; };

test('a game that still runs beside this one has not ended; one that is gone has', () => {
  crashed('');
  const dead = gone();
  journal([`2026-12-24 13:00:00.000 ${process.pid} > 1 ${ask}`, `2026-12-24 13:00:00.000 ${dead} > 1 ${ask}`]);
  assert.deepEqual(files.deadProcesses(h, { exceptPid: 1 }).map(d => d.pid), [dead]);
});

test('a note that calls a process ended is void when the process wrote on after it', () => {
  const note = pid => `2026-12-24 13:00:01.000 9 # ended process ${pid} with operations in flight: world.teleport x build 1794606036`;
  journal([`2026-12-24 13:00:00.000 71 > 1 ${ask}`, note(71), '2026-12-24 13:00:02.000 71 < 1 ok', `2026-12-24 13:00:00.000 72 > 1 ${ask}`, note(72)]);
  assert.deepEqual(files.deadProcesses(h, { isRunning: () => false }).map(d => d.pid), [72]);
});

test('a crash in the log counts although another program has the number now; an older crash does not', () => {
  const at = Math.floor(Date.parse('2026-12-24T13:00:00') / 1000), log = t => crashed(`unix time ${t}, process ${process.pid}\n  larp: unhandled exception 0xc0000005\n`);
  journal([`2026-12-24 13:00:00.500 ${process.pid} > 1 ${ask}`]);
  log(at); assert.equal(files.deadProcesses(h).length, 1);
  log(at - 3600); assert.equal(files.deadProcesses(h).length, 0);
});

test('a game that ended itself because it stood still is told from one that crashed', () => {
  const at = Math.floor(Date.parse('2026-12-24T13:00:30') / 1000), still = pid => fs.writeFileSync(path.join(dir, 'Auteur.stall.txt'), `2026-12-24 13:00:20 process ${pid}: no frame of ours for 20.4 s. Memory free: 3.1 GB\n`);
  const what = () => files.deadProcesses(h, { isRunning: () => false })[0].crash.what;
  journal([`2026-12-24 13:00:00.000 71 > 1 ${ask}`]); crashed(`unix time ${at}, process 71\n  larp: unhandled exception 0xc0000005\n`);
  still(71); assert.match(what(), /stood still for 20 s .*Auteur\.stall\.txt/);
  still(72); assert.doesNotMatch(what(), /stood still/);
  fs.rmSync(path.join(dir, 'Auteur.stall.txt'));
});

test('counts from before the rule are taken back once; confirmed crashes stay', () => {
  const file = path.join(dir, 'learned-7.json');
  fs.writeFileSync(file, JSON.stringify({ game_build: '7', ran: { A: 3 }, endings: { 'world.teleport': { ended: 138, crashed: 0 }, 'ped.giveWeapon': { ended: 4, crashed: 1 } } }));
  const a = new Learned(7); a.save();
  assert.equal(a.endings('world.teleport'), null);
  assert.deepEqual(a.endings('ped.giveWeapon'), { ended: 1, crashed: 1 });
  assert.equal(a.runs('A'), 3);
  a.takeEndings([{ pid: 5, lastAt: 'x', unfinished: [{ op: { op: 'world.teleport' } }], inFlight: [], crash: null }]);
  assert.equal(new Learned(7).endings('world.teleport').ended, 1);
});
