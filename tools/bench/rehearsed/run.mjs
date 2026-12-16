// Rehearsed replays (roadmap item 4): a scripted reference solution per blind task, kept apart from blind trials.
//   node tools/bench/rehearsed/run.mjs <task-id> [--timeout-s 90] [--no-check] [--tasks <file>]
// Runs tools/bench/rehearsed/<task-id>.js through the same LanguageHost as tools/gta-run.mjs, then the task's
// check and cleanup from tools/bench/tasks/*.json (with the same `baseline` prelude blind.mjs uses), and appends
// a row with mode:"rehearsed" to .local/bench/trials.jsonl in blind.mjs's schema.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanguageHost } from '../../../mcp/lang/host.mjs';
import { loadTasks, resultsFile, prepare, withBaseline, trialOutcome } from '../blind.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const git = c => { try { return execSync(c, { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; } };

const id = process.argv[2];
const { tasks } = loadTasks(arg('--tasks'));
const task = tasks.find(t => t.id === id);
const file = task && path.join(root, 'tools/bench/rehearsed', `${id}.js`);
if (!task || !fs.existsSync(file)) { console.error(`usage: run.mjs <task-id>; one of: ${tasks.map(t => t.id).join(', ')}`); process.exit(2); }

const host = new LanguageHost();
const run = (code, s = 60) => host.run(code, { timeoutMs: s * 1000 }).catch(e => ({ ok: false, error: e.message }));


const build = (await run('return (await game.status()).build ?? null')).value ?? null;
const b = await run('return ((await spawn.recent()) || []).map(e => e.handle)');
if (!b.ok || !Array.isArray(b.value)) { console.error('baseline failed:', b.error); process.exit(1); }
const baseline = b.value;
const prepared = await prepare(task, run);

const t0 = Date.now();
const sol = await run(withBaseline(fs.readFileSync(file, 'utf8'), baseline, prepared), Number(arg('--timeout-s', 90)));
const totalMs = Date.now() - t0;
let check = null, cleanup = null;
try {
  check = process.argv.includes('--no-check') ? null : await run(withBaseline(task.check, baseline, prepared));
} finally {
  cleanup = await run(withBaseline(task.cleanup, baseline, prepared)); // always, even if the check throws
}
const outcome = sol.ok ? trialOutcome(task, check) : 'fail';
const row = { at: new Date().toISOString(), task: task.id, category: task.category, difficulty: task.difficulty, mode: 'rehearsed',
  build: arg('--build', build), auteurCommit: git('git rev-parse --short HEAD'), dirty: !!git('git status --porcelain'),
  model: null, mcpConnected: true, timeToFirstUsefulMs: sol.ok ? totalMs : null, totalMs, toolCalls: 1, auteurCalls: 1,
  failedCalls: sol.ok ? 0 : 1, retries: 0, interventions: 0, turns: null, costUsd: null,
  agentEnded: sol.ok ? 'success' : 'error', agentSummary: JSON.stringify(sol.ok ? sol.value : sol.error ?? null)?.slice(0, 500) ?? '',
  outcome, reviewMedia: task.reviewMedia, check: check ? (check.ok ? check.value : check.error) : null, cleanupError: cleanup?.ok ? null : (cleanup?.error ?? 'cleanup failed'),
  cleanup: cleanup?.ok ? cleanup.value : null, script: path.relative(root, file), gameCalls: sol.calls ?? null };
fs.mkdirSync(path.dirname(resultsFile), { recursive: true });
fs.appendFileSync(resultsFile, JSON.stringify(row) + '\n');
console.log(JSON.stringify(row, null, 1));
process.exit(0);
