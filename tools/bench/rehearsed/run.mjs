// Rehearsed replays (roadmap item 4): a scripted reference solution per blind task, kept apart from blind trials.
//   node tools/bench/rehearsed/run.mjs <task-id> [--timeout-s 90] [--no-check] [--record] [--tasks <file>]
// Runs tools/bench/rehearsed/<task-id>.js as a named client in a process of its own, the way an agent's server
// is one, inside the same trial blind.mjs conducts (stage, watcher, check, cleanup), and appends a row with
// mode:"rehearsed" to .local/bench/trials.jsonl in blind.mjs's schema.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { conduct, controlsFile, latestControls, loadTasks, resultsFile, runAsClient, stamp as stampNow, taskRev, trialOutcome } from '../blind.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const git = c => { try { return execSync(c, { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; } };

const id = process.argv[2];
const { tasks } = loadTasks(arg('--tasks'));
const task = tasks.find(t => t.id === id);
const file = task && path.join(root, 'tools/bench/rehearsed', `${id}.js`);
if (!task || !fs.existsSync(file)) { console.error(`usage: run.mjs <task-id>; one of: ${tasks.map(t => t.id).join(', ')}`); process.exit(2); }

const timeout = Number(arg('--timeout-s', 90));
let totalMs = null;
// What the tree was when the run began, not when its row is written.
const stamp = stampNow();
const r = await conduct(task, async client => {
  const t0 = Date.now();
  const sol = await runAsClient(client, fs.readFileSync(file, 'utf8'), timeout);
  totalMs = Date.now() - t0;
  return sol;
}, { record: process.argv.includes('--record'), timeoutSec: timeout, noCheck: process.argv.includes('--no-check') });
const sol = r.acted || { ok: false, error: 'the reference script did not run' };
const { check, cleanup, cleanupError, recording } = r;
const success = sol.ok === true && !sol.value?.error && sol.value?.ok !== false && sol.value !== false;
const outcome = success ? trialOutcome(task, check, false, null, { cleanupError, recording }) : 'fail';
const build = arg('--build', r.build);
const row = { at: new Date().toISOString(), task: task.id, taskRev: taskRev(task), category: task.category, difficulty: task.difficulty, mode: 'rehearsed',
  build, ...stamp, ...(r.addonBuilt && { addonBuilt: r.addonBuilt }), client: r.client,
  controls: latestControls(task.id, build, { ...stamp, addonBuilt: r.addonBuilt ?? null }, controlsFile, taskRev(task)),
  model: null, mcpConnected: true, timeToFirstUsefulMs: success ? totalMs : null, totalMs, toolCalls: 1, auteurCalls: 1,
  failedCalls: success ? 0 : 1, retries: 0, interventions: 0, turns: null, costUsd: null,
  agentEnded: success ? 'success' : 'error', agentSummary: JSON.stringify(sol.ok ? sol.value : sol.error ?? null)?.slice(0, 500) ?? '',
  outcome, recording, reviewMedia: task.reviewMedia, check: check ? (check.error ?? check.value) : null, watched: r.watched, cleanupError,
  cleanup: cleanup?.value ?? null, script: path.relative(root, file) };
fs.mkdirSync(path.dirname(resultsFile), { recursive: true });
fs.appendFileSync(resultsFile, JSON.stringify(row) + '\n');
console.log(JSON.stringify(row, null, 1));
process.exit(success && !cleanupError && !recording?.error && outcome !== 'check-error' && outcome !== 'fail' ? 0 : 1);
