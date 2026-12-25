// The offline test suite within a budget the whole computer shares.
//
//   node tools/test.mjs                     every test (tools/tests/*.test.mjs and tools/bench/review.test.mjs)
//   node tools/test.mjs palette set-        only files whose name holds one of these words
//   node tools/test.mjs --shard 2/4         one share of the files
//   node tools/test.mjs --jobs 4            at most 4 files at once in this run
//   node tools/test.mjs --slots 6           the computer's budget (AUTEUR_TEST_SLOTS; half of the logical processors if not given)
//
// `node --test` starts one file per processor, and most files start an MCP server with a language thread of its own.
// Two or three of those beside each other (agents, a game, a build) are several times more work than there are
// processors: tests then miss their own time limits and are run again. Here every file first takes one of a fixed
// number of slots, and all runs on this computer, from any checkout, take them from the same place. No test is left
// out and no time limit is changed. A file that passes is one line; one that fails is printed in full.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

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

function runFile(file, env) {
  return new Promise(done => {
    const t = Date.now(), out = [];
    const p = spawn(process.execPath, ['--test-reporter=spec', file], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => out.push(d));
    p.on('error', e => done({ file, code: 1, text: e.message, ms: Date.now() - t }));
    p.on('close', code => done({ file, code: code ?? 1, text: Buffer.concat(out).toString('utf8'), ms: Date.now() - t }));
  });
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { shard: { type: 'string' }, jobs: { type: 'string' }, slots: { type: 'string' } } });
  const count = (name, v, d) => { const n = v === undefined ? d : Number(v); if (!Number.isInteger(n) || n < 1) throw Error(name + ' is a whole number from 1; got ' + v); return n; };
  const slots = count('--slots', values.slots ?? process.env.AUTEUR_TEST_SLOTS, Math.max(2, os.availableParallelism() >> 1));
  const jobs = count('--jobs', values.jobs, slots);
  const all = [...fs.readdirSync(path.join(root, 'tools/tests')).filter(f => f.endsWith('.test.mjs')).sort().map(f => 'tools/tests/' + f), 'tools/bench/review.test.mjs'];
  const queue = select(all, positionals, values.shard);
  if (!queue.length) throw Error('No test file matches ' + positionals.join(', '));
  const dir = process.env.AUTEUR_TEST_SLOT_DIR || path.join(os.tmpdir(), 'auteur-test-slots');
  const env = { ...process.env };
  env.AUTEUR_OFFLINE ??= '1';  // no game is meant to answer these: look for one once, do not wait (mcp/bridge.mjs)
  delete env.NODE_TEST_CONTEXT;  // set when this runs inside a test: the files would then answer in another format
  const total = queue.length, failed = [], times = [], t0 = Date.now();
  const held = new Set();
  process.on('exit', () => { for (const free of held) free(); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
  const work = async () => {
    while (queue.length) {
      const free = takeSlot(dir, slots);
      if (!free) { await new Promise(r => setTimeout(r, 150 + Math.random() * 150)); continue; }
      held.add(free);
      const file = queue.shift();
      const r = file && await runFile(file, env);
      free(); held.delete(free);
      if (!r) return;
      times.push(r);
      if (r.code) { failed.push(r.file); console.log(`FAIL  ${r.file} (${(r.ms / 1000).toFixed(1)} s)\n${r.text}`); }
      else console.log(`pass  ${r.file} (${(r.ms / 1000).toFixed(1)} s)`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, total) }, work));
  const slow = times.sort((a, b) => b.ms - a.ms).slice(0, 3).map(r => `${path.basename(r.file)} ${(r.ms / 1000).toFixed(0)} s`).join(', ');
  console.log(`\n${total - failed.length} of ${total} test files passed in ${((Date.now() - t0) / 1000).toFixed(0)} s, at most ${Math.min(jobs, slots)} at once. Slowest: ${slow}.`);
  if (failed.length) console.log('Failed:\n' + failed.map(f => '  ' + f).join('\n'));
  process.exitCode = failed.length ? 1 : 0;
}

if (import.meta.main) await main().catch(e => { console.error(e.message); process.exitCode = 2; });
