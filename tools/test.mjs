// The offline test suite within a budget the whole computer shares.
//
//   node tools/test.mjs                     every test (tools/tests/*.test.mjs and tools/bench/review.test.mjs)
//   node tools/test.mjs palette set-        only files whose name holds one of these words
//   node tools/test.mjs --shard 2/4         one share of the files
//   node tools/test.mjs --jobs 4            at most 4 files at once in this run
//   node tools/test.mjs --own-servers    every file starts its own MCP server and every program its own console, as for a user
//   node tools/test.mjs --slots 6           the computer's budget (AUTEUR_TEST_SLOTS; half of the logical processors if not given)
//
// `node --test` starts one file per processor, and most files start an MCP server with a language thread of its own.
// Two or three of those beside each other (agents, a game, a build) are several times more work than there are
// processors: tests then miss their own time limits and are run again. Here every file first takes one of a fixed
// number of slots, and all runs on this computer, from any checkout, take them from the same place. No test is left
// out and no time limit is changed. No program of a test gets more than 3 GB of memory. A file that passes is one line; one that fails is printed in full.
//
// What the files would each start or look up again is there once: a server for the files of four jobs (lib/test-server.mjs),
// Node's compiled code, a console (lib/one-console.cjs), the programs behind a package manager's stand-ins. The files that took longest the last time go first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/test-server.mjs';
import { limitMemory, outOfMemory } from './lib/memory-limit.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export function select(files, words, shard) {
  let list = words.length ? files.filter(f => words.some(w => path.basename(f).includes(w))) : files;
  if (shard) {
    const m = /^(\d+)\/(\d+)$/.exec(shard), k = Number(m?.[1]), n = Number(m?.[2]);
    if (!m || k < 1 || k > n) throw Error('--shard is k/n, with k from 1 to n; got ' + shard);
    list = list.filter((_, i) => i % n === k - 1);
  }
  return list;
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// A slot is a file made with 'wx', which only one process can do. It names its owner, so one left behind by a run that
// was killed is taken over. Gives what frees the slot, or null when all are taken.
export function takeSlot(dir, slots) {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < slots; i++) {
    const file = path.join(dir, 'slot-' + i);
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); return () => fs.rmSync(file, { force: true }); }
    catch (e) { if (!['EEXIST', 'EPERM', 'EBUSY'].includes(e.code)) throw e; }
    let owner; try { owner = Number(fs.readFileSync(file, 'utf8')); } catch { continue; }
    // An empty file is one that is being written right now.
    if (owner && !alive(owner)) {
      // Renaming succeeds for one of those that see it at once; the slot is then free for the next look.
      const old = `${file}.${process.pid}.old`;
      try { fs.renameSync(file, old); fs.rmSync(old, { force: true }); i--; } catch { /* somebody else did */ }
    }
  }
  return null;
}

// A package manager (Scoop) puts a small program named ffmpeg.exe on PATH that only starts the real one, whose path is in
// the .shim beside it: two programs for each call, and the tests make some two thousand. The folders of the real ones.
export function behindShims(names, search) {
  const found = names.map(name => {
    const dir = search.split(path.delimiter).find(d => d && fs.existsSync(path.join(d, name + '.exe')));
    const shim = dir && path.join(dir, name + '.shim');
    if (!shim || !fs.existsSync(shim)) return null;
    const text = fs.readFileSync(shim, 'utf8'), real = /^path\s*=\s*"?([^"\r\n]+)"?/m.exec(text)?.[1].trim();
    return real && !/^args\s*=/m.test(text) && path.basename(real).toLowerCase() === name + '.exe' && fs.existsSync(real) ? path.dirname(real) : null;
  });
  return [...new Set(found.filter(Boolean))];
}

// How long each file took the last time, on this computer: a long one that starts last keeps everybody waiting.
const TIMES = path.join(os.tmpdir(), 'auteur-test-times.json');
const lastTimes = () => { try { return JSON.parse(fs.readFileSync(TIMES, 'utf8')); } catch { return {}; } };
export const longFirst = (files, times) => files.map((f, i) => [f, times[path.basename(f)] ?? Infinity, i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]);

// Far above what any test needs. One that runs away then fails alone, and not with the computer (lib/memory-limit.mjs).
const MEMORY_GB = 3;
// Only for a file that never ends: the longest takes about a minute, and whoever lands waits for all of them.
// hidden: with a console of its own. Only a run that has a hidden one itself (inOneConsole) lets its files share that.
export function runFile(file, env, hangMs = 20 * 60000, hidden = true) {
  return new Promise(done => {
    const t = Date.now(), out = [];
    const p = spawn(process.execPath, ['--test-reporter=spec', file], { cwd: root, env, windowsHide: hidden, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => out.push(d));
    const hung = setTimeout(() => {
      out.push(Buffer.from(`\nThis file hung: it had not ended after ${Math.round(hangMs / 60000)} minutes, and was stopped with all it had started.\n`));
      if (process.platform === 'win32') spawn('taskkill', ['/F', '/T', '/PID', String(p.pid)], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.kill('SIGKILL'));
      else p.kill('SIGKILL');
    }, hangMs);
    p.on('close', () => clearTimeout(hung)).on('error', () => clearTimeout(hung));
    p.on('error', e => done({ file, code: 1, text: e.message, ms: Date.now() - t }));
    p.on('close', code => {
      let text = Buffer.concat(out).toString('utf8');
      if (code && outOfMemory(text)) text += `\nTOO MUCH MEMORY: this file, or a program it started, asked for more than the ${MEMORY_GB} GB one may have, and ended. A comparison of thousands of records that differ does that: compare their number, and name the first that differs.\n`;
      done({ file, code: code ?? 1, text, ms: Date.now() - t });
    });
  });
}

// Windows gives every hidden program a console, conhost.exe. This starts the same run again with one hidden console, which
// all its files share: nothing of it can appear on the screen, also when this one was started without a console. When this
// one is ended, Windows ends that one and its files with it.
function inOneConsole() {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env: { ...process.env, AUTEUR_TEST_HIDDEN: '1' }, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
  p.on('error', e => { console.error(e.message); process.exitCode = 2; }).on('exit', code => { process.exitCode = code ?? 1; });
}

async function main() {
  const hidden = process.env.AUTEUR_TEST_HIDDEN === '1';
  delete process.env.AUTEUR_TEST_HIDDEN;
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { shard: { type: 'string' }, jobs: { type: 'string' }, slots: { type: 'string' }, 'own-servers': { type: 'boolean' } } });
  const count = (name, v, d) => { const n = v === undefined ? d : Number(v); if (!Number.isInteger(n) || n < 1) throw Error(name + ' is a whole number from 1; got ' + v); return n; };
  const slots = count('--slots', values.slots ?? process.env.AUTEUR_TEST_SLOTS, Math.max(2, os.availableParallelism() >> 1));
  const jobs = count('--jobs', values.jobs, slots);
  const all = [...fs.readdirSync(path.join(root, 'tools/tests')).filter(f => f.endsWith('.test.mjs')).sort().map(f => 'tools/tests/' + f), 'tools/bench/review.test.mjs'];
  const known = lastTimes(), queue = longFirst(select(all, positionals, values.shard), known);
  if (!queue.length) throw Error('No test file matches ' + positionals.join(', '));
  if (process.platform === 'win32' && !values['own-servers'] && !hidden && queue.length > 1) return inOneConsole();
  const dir = process.env.AUTEUR_TEST_SLOT_DIR || path.join(os.tmpdir(), 'auteur-test-slots');
  const env = { ...process.env };
  // The user's own setup and notes (auteur.setup.json) are neither read nor written by a test.
  env.AUTEUR_SETUP = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-test-setup-'));
  process.on('exit', () => fs.rmSync(env.AUTEUR_SETUP, { recursive: true, force: true }));
  env.AUTEUR_OFFLINE ??= '1';  // no game is meant to answer these: look for one once, do not wait (mcp/bridge.mjs)
  env.NODE_COMPILE_CACHE ??= path.join(os.tmpdir(), 'node-compile-cache');  // where mcp/lang/host.mjs keeps it too
  const PATH = Object.keys(env).find(k => k.toUpperCase() === 'PATH');
  if (process.platform === 'win32' && PATH) env[PATH] = [...behindShims(['ffmpeg', 'ffprobe'], env[PATH]), env[PATH]].join(path.delimiter);
  if (process.platform === 'win32' && !values['own-servers']) {
    env.AUTEUR_ONE_CONSOLE = `--require ${JSON.stringify(path.join(root, 'tools/lib/one-console.cjs').replace(/\\/g, '/'))}`;
    env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} ${env.AUTEUR_ONE_CONSOLE}`;
  }
  if (values['own-servers']) env.AUTEUR_TEST_BUILDS = '0';
  delete env.NODE_TEST_CONTEXT;  // set when this runs inside a test: the files would then answer in another format
  const unlimited = limitMemory(MEMORY_GB * 2 ** 30);
  if (unlimited && process.platform === 'win32') console.log(`Note: the tests run without a limit on their memory: ${unlimited}`);
  const total = queue.length, failed = [], times = [], t0 = Date.now();
  const held = new Set();
  process.on('exit', () => { for (const free of held) free(); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
  // One file alone starts its own server, and so does every file whose surroundings are not the usual ones.
  const asks = file => !values['own-servers'] && total > 1 && fs.readFileSync(path.join(root, file), 'utf8').includes('mcp-call.mjs');
  // Four jobs ask one server: it waits most of the time, and what it reads and indexes is the dearest part of a question.
  const servers = [], serverOf = async k => {
    const old = await servers[k];
    if (old?.alive) return old;
    // Another job may have started the next one while this looked.
    const now = servers[k]; if (now && await now !== old) return serverOf(k);
    return servers[k] = startServer(env);
  };
  const work = async (_, job) => {
    let server = null;
    while (queue.length) {
      const free = takeSlot(dir, slots);
      if (!free) { await new Promise(r => setTimeout(r, 150 + Math.random() * 150)); continue; }
      held.add(free);
      const file = queue.shift();
      if (file && asks(file)) server = await serverOf(job >> 2);
      const r = file && await runFile(file, server?.alive ? { ...env, ...server.env } : env, undefined, !hidden);
      if (r && server) r.text += server.said();
      free(); held.delete(free);
      if (!r) return;
      times.push(r);
      if (r.code) { failed.push(r.file); console.log(`FAIL  ${r.file} (${(r.ms / 1000).toFixed(1)} s)\n${r.text}`); }
      else console.log(`pass  ${r.file} (${(r.ms / 1000).toFixed(1)} s)`);
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(jobs, total) }, work)); }
  finally { for (const s of servers) (await s)?.end(); }
  try { const old = `${TIMES}.${process.pid}`; fs.writeFileSync(old, JSON.stringify({ ...lastTimes(), ...Object.fromEntries(times.map(r => [path.basename(r.file), r.ms])) })); fs.renameSync(old, TIMES); } catch { /* another run writes it too */ }
  const slow = times.sort((a, b) => b.ms - a.ms).slice(0, 3).map(r => `${path.basename(r.file)} ${(r.ms / 1000).toFixed(0)} s`).join(', ');
  console.log(`\n${total - failed.length} of ${total} test files passed in ${((Date.now() - t0) / 1000).toFixed(0)} s, at most ${Math.min(jobs, slots)} at once. Slowest: ${slow}.`);
  if (failed.length) console.log('Failed:\n' + failed.map(f => '  ' + f).join('\n'));
  process.exitCode = failed.length ? 1 : 0;
}

if (import.meta.main) await main().catch(e => { console.error(e.message); process.exitCode = 2; });
