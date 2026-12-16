// Offline human review. Keep raw trial logs immutable, including their proxy check.
import fs from 'node:fs';
import { cleanupProblem } from './trial-state.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { loadTasks, resultsFile, trialOutcome } from './blind.mjs';

const tasks = new Map(loadTasks().tasks.map(t => [t.id, t]));
const verdicts = ['pass', 'partial', 'fail', 'review'];
const journal = file => file + '.reviews.jsonl';

function readRows(file) {
  if (!fs.lstatSync(file).isFile()) throw Error(`Not a regular file: ${file}`);
  const rows = [];
  for (const [i, line] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error();
      rows.push(row);
    } catch { throw Error(`${file}:${i + 1}: expected a JSON object`); }
  }
  return rows;
}

// Only sibling media files, not paths supplied by a log. Stream long clips in bounded chunks.
// This checks the container signature and identity, not decodability or what the picture shows.
function fingerprint(file, name, media) {
  if (typeof name !== 'string' || /[\\/:]/.test(name) || !/\.(jpe?g|png|mp4)$/i.test(name))
    throw Error('Use --evidence <filename> for a JPEG, PNG or MP4 beside the trial log');
  const source = path.join(path.dirname(file), name);
  if (!fs.lstatSync(source).isFile()) throw Error('Evidence must be a regular file');
  const fd = fs.openSync(source, 'r');
  try {
    const hash = createHash('sha256'), buf = Buffer.alloc(65536);
    let n = fs.readSync(fd, buf);
    const clip = /\.mp4$/i.test(name) && buf.toString('ascii', 4, 8) === 'ftyp';
    const image = (/\.png$/i.test(name) && buf.toString('hex', 0, 8) === '89504e470d0a1a0a') ||
      (/\.jpe?g$/i.test(name) && buf.toString('hex', 0, 3) === 'ffd8ff');
    if (n < 12 || !(clip || (image && media !== 'clip')))
      throw Error(media === 'clip' ? 'This task needs an MP4 clip' : 'Expected a JPEG, PNG or MP4 signature');
    while (n) {
      hash.update(buf.subarray(0, n));
      n = fs.readSync(fd, buf);
    }
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

export function reviewedTrials(file, { taskId, verify = true } = {}) {
  const latest = new Map();
  if (fs.lstatSync(journal(file), { throwIfNoEntry: false })) for (const entry of readRows(journal(file))) {
    if (!/^[0-9a-f]{64}$/.test(entry.trial) || !verdicts.includes(entry.verdict) || typeof entry.note !== 'string' || !entry.note.trim())
      throw Error(`Invalid decision in ${journal(file)}`);
    latest.set(entry.trial, entry);
  }
  const seen = new Set();
  return readRows(file).filter(raw => !taskId || raw.task === taskId).map(raw => {
    const task = tasks.get(raw.task);
    // Older logs could label a proxy pass (or a camera that had stopped) as final.
    const visual = task ? task.requiresReview : raw.outcome === 'review' || raw.reviewMedia;
    const error = raw.cleanupError || ('cleanup' in raw && cleanupProblem({ value: raw.cleanup }));
    if (error && ['pass', 'fail', 'review'].includes(raw.outcome))
      return { ...raw, outcome: 'cleanup-error', cleanupError: error, visual: null };
    if (raw.agentEnded && raw.agentEnded !== 'success' && ['pass', 'review'].includes(raw.outcome)) return { ...raw, outcome: 'agent-error', visual: null };
    if (!visual || !['pass', 'fail', 'review'].includes(raw.outcome)) return { ...raw, visual: null };
    const proxy = trialOutcome({ requiresReview: true }, { value: raw.check }, raw.timedOut, raw.spawnError);
    if (proxy !== 'review') return { ...raw, outcome: proxy, visual: null };
    if (raw.agentEnded && raw.agentEnded !== 'success') return { ...raw, outcome: 'fail', visual: null };

    // Bind to the entire run (including mode, commit and check), not a mutable row number.
    const trial = createHash('sha256').update(JSON.stringify(raw)).digest('hex');
    if (seen.has(trial)) throw Error(`Duplicate visual trial ${trial.slice(0, 16)} in ${file}`);
    seen.add(trial);
    const media = [task?.reviewMedia, raw.reviewMedia].includes('clip') ? 'clip' : 'image-or-clip';
    const decision = latest.get(trial);
    const row = { ...raw, outcome: 'review', visual: { trial, media, hint: task?.reviewHint, decision } };
    if (verify && decision && decision.verdict !== 'review') {
      try {
        if (fingerprint(file, decision.evidence, media) !== decision.sha256) throw Error('Evidence changed');
        row.outcome = decision.verdict;
      } catch (e) { row.visual.problem = e.message; }
    }
    return row;
  });
}

function main() {
  const string = { type: 'string' };
  const { values: { file = resultsFile, task, all, id, verdict, note, evidence } } = parseArgs({
    options: { file: string, task: string, all: { type: 'boolean' }, id: string, verdict: string, note: string, evidence: string },
  });
  const listing = [id, verdict, note, evidence].every(v => v == null);
  if (listing && file === resultsFile && !fs.existsSync(file)) {
    console.error('No trial log yet.');
    return;
  }
  const rows = reviewedTrials(file, { taskId: task, verify: listing }).filter(r => r.visual);
  if (listing) {
    for (const r of rows) {
      if (!all && r.outcome !== 'review') continue;
      const { trial, media, hint, decision, problem } = r.visual;
      console.log(JSON.stringify({ id: trial.slice(0, 16), at: r.at, task: r.task, mode: r.mode, build: r.build,
        commit: r.auteurCommit, model: r.model, proxy: r.check.pass, outcome: r.outcome, media, hint, decision, problem }));
    }
    return;
  }
  if (all || task || !id || !verdicts.includes(verdict) || !note?.trim())
    throw Error('Use --id <id> --verdict pass|partial|fail|review --note <observation> [--evidence <filename>]');
  const matches = rows.filter(r => r.visual.trial.slice(0, 16) === id);
  if (matches.length !== 1) throw Error('Expected one reviewable trial with that ID');
  const { trial, media } = matches[0].visual;
  const entry = { trial, at: new Date().toISOString(), verdict, note: note.trim() };
  if (verdict === 'review') {
    if (evidence != null) throw Error('Omit --evidence when reopening a review');
  } else {
    entry.evidence = evidence;
    entry.sha256 = fingerprint(file, evidence, media);
    if (rows.some(r => r.visual.trial !== trial && r.visual.decision?.sha256 === entry.sha256))
      throw Error('Evidence already used for a different trial');
  }
  fs.appendFileSync(journal(file), JSON.stringify(entry) + '\n');
  console.log(JSON.stringify(entry));
}

if (import.meta.main) {
  try { main(); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
