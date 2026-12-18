// Compares blind-trial results across builds, Auteur commits and modes.
//   node tools/bench/compare.mjs [--task <id>] [--file .local/bench/trials.jsonl]
// One row per (task, task revision, mode, build, commit, model): a task whose stage, check or sentence changed is
// another task as far as its results go (taskRev is a hash of the task's definition; '-' on rows from before it was recorded).
// A commit shown as abc1234+<tree> is that commit with uncommitted changes; <tree> tells one state of them from another.
// Per row: runs, pass rate, median time to first useful action, total time, calls, failed calls, retries, interventions.
// Blind and rehearsed runs are always separate rows: a rehearsed replay never counts toward a blind number.
import fs from 'node:fs';
import { resultsFile } from './blind.mjs';
import { reviewedTrials } from './review.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const file = arg('--file', resultsFile), task = arg('--task');
if (!fs.existsSync(file)) { console.log(`no results yet (${file})`); process.exit(0); }
let rows;
try { rows = reviewedTrials(file, { taskId: task }); }
catch (e) { console.error(e.message); process.exit(1); }
for (const r of rows) if (r.visual?.problem)
  console.error(`${r.visual.trial.slice(0, 16)} pending review: ${r.visual.problem}`);
const med = xs => { xs = xs.filter(x => x != null).sort((a, b) => a - b); return xs.length ? xs[(xs.length - 1) >> 1] : null; };
const s = ms => ms == null ? '-' : (ms / 1000).toFixed(1) + 's';
const groups = new Map();
for (const r of rows) { const k = [r.task, r.taskRev ?? '-', r.mode, r.build ?? '?', (r.auteurCommit ?? '?') + (r.dirty ? '+' + (r.tree ?? '') : ''), r.model ?? '?'].join('\t'); (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
const table = [['task', 'taskRev', 'mode', 'build', 'commit', 'model', 'runs', 'pass', 'partial', 'review', 'cleanupErr', 'captureErr', 'first', 'total', 'calls', 'failed', 'retries', 'interv']];
for (const [k, rs] of [...groups].sort()) table.push([...k.split('\t'), rs.length, `${rs.filter(r => r.outcome === 'pass').length}/${rs.length}`,
  rs.filter(r => r.outcome === 'partial').length, rs.filter(r => r.outcome === 'review').length,
  rs.filter(r => r.cleanupError || r.outcome === 'cleanup-error').length, rs.filter(r => r.recording?.error || r.outcome === 'capture-error').length,
  s(med(rs.map(r => r.timeToFirstUsefulMs))), s(med(rs.map(r => r.totalMs))), med(rs.map(r => r.toolCalls)), med(rs.map(r => r.failedCalls)), med(rs.map(r => r.retries)), med(rs.map(r => r.interventions))].map(String));
const w = table[0].map((_, i) => Math.max(...table.map(r => r[i].length)));
for (const r of table) console.log(r.map((c, i) => c.padEnd(w[i])).join('  '));
