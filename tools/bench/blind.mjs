// Blind trials (docs/bench.md): a fresh headless agent gets only a task's sentence and the Auteur MCP server.
//   node tools/bench/blind.mjs --dry                       validate task files + parse the canned stream fixture (seconds, no game)
//   node tools/bench/blind.mjs --task orbit-camera         one blind trial against the running game (long: minutes)
//   node tools/bench/blind.mjs --control <id>|all          the task's negative control (nothing done: the check must say no), its
//                                                          positive control (tools/bench/rehearsed/<id>.js run as a named client: the
//                                                          check must say yes) and the check again after cleanup (no again)
//   node tools/bench/blind.mjs --check-only <id> [--setup <js or file>]
//                                                          run only the task's check against the live game (seconds), no agent;
//                                                          --setup runs first as a named client, the way an agent's server would
//     [--mode blind|rehearsed] [--model <id>] [--build <game build>] [--tasks <file>] [--timeout-min 15] [--no-check] [--record]
// Results are appended to .local/bench/trials.jsonl (git-ignored). Compare with tools/bench/compare.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { beginRecording } from './record.mjs';
import { assertIdle, beginClientTrial, clientPrelude, finishTrial, newTrialClient } from './trial-state.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tasksDir = path.join(root, 'tools/bench/tasks');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
export const controlsFile = path.join(root, '.local/bench/controls.jsonl');
export const resultsFile = path.join(root, '.local/bench/trials.jsonl');

export function loadTasks(file) {
  const files = file ? [file] : fs.readdirSync(tasksDir).filter(f => f.endsWith('.json')).map(f => path.join(tasksDir, f));
  const tasks = [], problems = [];
  for (const f of files) {
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const t of doc.tasks || []) {
      for (const k of ['id', 'sentence', 'check', 'cleanup', 'category']) if (typeof t[k] !== 'string' || !t[k]) problems.push(`${path.basename(f)}:${t.id ?? '?'} missing ${k}`);
      if (!(Number.isInteger(t.difficulty) && t.difficulty >= 1 && t.difficulty <= 5)) problems.push(`${t.id}: difficulty must be 1-5`);
      if ('requiresReview' in t && typeof t.requiresReview !== 'boolean') problems.push(`${t.id}: requiresReview must be boolean`);
      if (t.reviewMedia != null && (!t.requiresReview || !['image-or-clip', 'clip'].includes(t.reviewMedia)))
        problems.push(`${t.id}: reviewMedia needs requiresReview and must be image-or-clip or clip`);
      for (const k of ['check', 'cleanup', 'prepare', 'stage', 'watch', 'reduce']) { if (!['check', 'cleanup'].includes(k) && t[k] == null) continue; try { new AsyncFunction(k === 'reduce' ? 'samples' : '', t[k]); } catch (e) { problems.push(`${t.id}: ${k} does not parse: ${e.message}`); } }
      if (t.reduce != null && t.watch == null) problems.push(`${t.id}: reduce needs watch`);
      if (/\b(help\(|find\(|Vehicle\.|Ped\.|me\.\w|spawn\.\w|facts\.\w)/.test(t.sentence)) problems.push(`${t.id}: sentence leaks API hints`);
      if (tasks.some(x => x.id === t.id)) problems.push(`duplicate task id ${t.id}`);
      tasks.push({ ...t, file: path.relative(root, f) });
    }
  }
  return { tasks, problems };
}

const isAuteur = name => /^mcp__auteur__/.test(name);
const resultText = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x.text ?? '').join('\n') : JSON.stringify(c ?? '');

// events: [{t: ms since launch, msg: parsed stream-json line}]
export function parseStream(events) {
  const pending = new Map(), calls = [];
  let userMessages = 0, firstUseful = null, final = null, init = null, lastT = 0;
  for (const { t, msg } of events) {
    lastT = Math.max(lastT, t);
    if (msg.type === 'system' && msg.subtype === 'init') init = msg;
    if (msg.type === 'assistant') for (const c of msg.message?.content || []) if (c.type === 'tool_use') pending.set(c.id, { name: c.name, input: c.input, t });
    if (msg.type === 'user') {
      const content = msg.message?.content;
      const results = Array.isArray(content) ? content.filter(c => c.type === 'tool_result') : [];
      if (!results.length) userMessages++;
      for (const r of results) {
        const call = pending.get(r.tool_use_id); if (!call) continue;
        const text = resultText(r.content);
        const failed = !!r.is_error || /"ok"\s*:\s*false/.test(text);
        calls.push({ name: call.name, failed, ms: t - call.t, at: t });
        if (!failed && firstUseful == null && call.name === 'mcp__auteur__run') firstUseful = t;
      }
    }
    if (msg.type === 'result') final = msg;
  }
  const auteur = calls.filter(c => isAuteur(c.name));
  // retries: a failed Auteur call followed by another call of the same tool
  const retries = auteur.filter((c, i) => c.failed && auteur.slice(i + 1).some(d => d.name === c.name)).length;
  return {
    model: init?.model ?? null,
    mcpConnected: !!init?.mcp_servers?.some(s => s.name === 'auteur' && s.status === 'connected'),
    timeToFirstUsefulMs: firstUseful,
    totalMs: final?.duration_ms ?? lastT,
    toolCalls: calls.length,
    auteurCalls: auteur.length,
    failedCalls: calls.filter(c => c.failed).length,
    retries,
    interventions: userMessages, // -p does not echo the opening prompt, so every plain user message is an intervention
    turns: final?.num_turns ?? null,
    costUsd: final?.total_cost_usd ?? null,
    agentEnded: final ? (final.is_error ? 'error' : final.subtype) : 'no-result',
    agentSummary: (final?.result ?? '').slice(0, 500),
  };
}

// The harness talks to the game through the language host itself: structured values, never a text result that
// can be cut short (a paint snapshot of thirty cars is long). Its connection carries no client name.
const hosts = [];
export async function newRun() {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
  const host = new LanguageHost(); hosts.push(host);
  const run = async (code, timeout_s = 60) => {
    const r = await host.run(code, { timeoutMs: timeout_s * 1000 }).catch(e => ({ ok: false, error: e.message }));
    const failed = !r || r.ok === false;
    return { ok: !failed, error: failed ? String(r?.error ?? 'no result').slice(0, 400) : null, value: failed ? null : r.value,
      ...(r?.images?.length ? { images: r.images } : {}) };
  };
  // A connection that is done with is given back: the game serves twelve at once, and a run of controls that kept
  // one per watch had none left for the thirteenth step's client ("the game is not answering").
  run.close = async () => { const w = host.worker; host.worker = null; hosts.splice(hosts.indexOf(host), 1); try { await w?.terminate(); } catch { /* already ended */ } };
  return run;
}
let mainRun = null;
export const gameRun = async (code, timeout_s) => (mainRun ??= await newRun())(code, timeout_s);

// What check, cleanup and watch scripts see: `baseline` (handles spawn.recent() listed before the trial, for
// exclusion only, never ownership), `prepared` (the task's prepare value), `staged` (its stage value) and
// `watched` (what the task's watcher measured while the trial ran).
export const withBaseline = (code, baseline, prepared = null, extra = {}) =>
  `const baseline = new Set(${JSON.stringify(baseline)}); const prepared = ${JSON.stringify(prepared)}; const staged = ${JSON.stringify(extra.staged ?? null)}; const watched = ${JSON.stringify(extra.watched ?? null)};\n${code}`;
export async function prepare(task, run = gameRun) {
  if (!task.prepare) return null;
  const r = await run(task.prepare);
  if (r.error || r.ok === false || r.value == null || (Array.isArray(r.value) && !r.value.length))
    throw new Error('Task preparation failed: ' + (r.error || 'no baseline data'));
  return r.value;
}

// A task's `watch` script runs again and again on a connection of the harness's own while the trial runs, and
// its `reduce` (plain JavaScript, here in the harness) turns the samples into what the check reads as `watched`.
// An orbit or a handshake is over by the time the agent says it is done: only watching it happen can check it.
export async function startWatch(task, script, run) {
  if (!task.watch) return { stop: async () => null };
  const samples = []; let on = true, errors = 0, lastError = null;
  const code = script(task.watch), t0 = Date.now();
  const loop = (async () => {
    while (on && samples.length < 50000) {
      const r = await run(code, 30);
      if (r.error) { errors++; lastError = r.error; }
      else for (const v of [].concat(r.value ?? [])) if (v != null) samples.push({ t: Date.now() - t0, ...v });
      await new Promise(res => setTimeout(res, task.watchMs ?? 400));
    }
  })();
  return { stop: async () => {
    on = false; await loop;
    const reduced = task.reduce ? await new AsyncFunction('samples', task.reduce)(samples) : { rows: samples.slice(0, 200) };
    return { samples: samples.length, watchErrors: errors, ...(lastError && { lastWatchError: String(lastError).slice(0, 160) }), ...reduced };
  } };
}

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const git = c => { try { return execSync(c, { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; } };

// A proxy like an active camera cannot establish that an orbit was filmed.
// What a result is a result of: a change to a task's sentence, stage, check or cleanup makes it another task.
export const taskRev = task => crypto.createHash('sha256').update(JSON.stringify(task)).digest('hex').slice(0, 10);

export function trialOutcome(task, check, timedOut, spawnError, { agentEnded, cleanupError, recording } = {}) {
  if (spawnError) return 'launch-error';
  if (timedOut) return 'timeout';
  if (agentEnded && agentEnded !== 'success') return 'agent-error';
  if (cleanupError) return 'cleanup-error';
  if (recording?.error) return 'capture-error';
  if (check == null) return 'unchecked';
  if (check.ok === false || check.error || typeof check.value?.pass !== 'boolean') return 'check-error';
  if (task.requiresReview) return 'review';
  return check.value.pass ? 'pass' : 'fail';
}

// A fresh trial must not inherit saved recipe solutions or publish its own extensions back into the
// workstation's normal MCP state. AUTEUR_CLIENT names the agent's server to the game: what it creates is
// recorded under that name, and that record is what the check counts and the cleanup removes.
export function trialMcpConfig(work, mode = 'blind', client = null) {
  const env = { ...(mode === 'blind' && { AUTEUR_DATA: path.join(work, 'auteur-data') }), ...(client && { AUTEUR_CLIENT: client }), ...(process.env.AUTEUR_PIPE && { AUTEUR_PIPE: process.env.AUTEUR_PIPE }) };
  return { mcpServers: { auteur: { command: process.execPath, args: [path.join(root, 'mcp/server.mjs')], cwd: root, ...(Object.keys(env).length && { env }) } } };
}

// After the task's own cleanup: remove whatever the trial's client made (and stop its jobs), remove the stage
// dressing the harness itself placed, and put the player and the clock back where the trial found them.
export const cleanupCode = task => `
const out = { task: null, sweep: null, unstaged: 0, home: null, errors: [] };
try { out.task = await (async () => { ${task.cleanup}
})(); } catch (e) { out.errors.push('task cleanup: ' + String(e).slice(0, 200)); }
try { out.sweep = await trial.resolve(true); } catch (e) { out.errors.push('sweep: ' + String(e).slice(0, 200)); }
for (const h of staged?.handles || []) {
  try {
    let e = null;
    try { e = await entity(h); } catch (err) { if (/not in the world/.test(String(err))) continue; throw err; }
    if (!(await e.exists())) continue;
    const i = (await e.inspect())?.value;
    if (i?.owner !== 'auteur' || i.client) throw Error('not stage dressing placed by the harness');
    const d = await e.delete();
    if (d?.deleted !== true) throw Error(d?.reason || 'deletion unconfirmed');
    out.unstaged++;
  } catch (e) { out.errors.push('unstage ' + h + ': ' + String(e).slice(0, 120)); }
}
try {
  const home = staged?.home;
  if (home) {
    const veh = await me.vehicle?.();
    if (veh) await me.leave();
    const p = await me.pos();
    // A far place loads only once the player is near it: the first landing can find no floor yet.
    if (Math.hypot(p[0] - home.pos[0], p[1] - home.pos[1], p[2] - home.pos[2]) > 2) {
      for (let i = 0; ; i++) { try { await me.teleport(home.pos); break; } catch (e) { if (i >= 3) throw e; await sleep(3000); } }
    }
    await game.setClock(home.clock.hours, home.clock.minutes);
    const q = await me.pos();
    out.home = { movedBackM: +Math.hypot(p[0] - home.pos[0], p[1] - home.pos[1]).toFixed(1), offM: +Math.hypot(q[0] - home.pos[0], q[1] - home.pos[1]).toFixed(1) };
    // The wanted level was held at zero for the trial (see the stage); the limit the game had goes back now.
    if (typeof home.wanted === 'number') { const cap = Number.isFinite(home.wantedCap) ? home.wantedCap : 5; await native.batch([['SET_MAX_WANTED_LEVEL', cap]]); out.wanted = { capRestored: cap, ...(home.wanted > 0 && { clearedAtStart: home.wanted }) }; }
  }
} catch (e) { out.errors.push('home: ' + String(e).slice(0, 160)); }
const bad = v => v == null || v === false || v.ok === false || v.pass === false || !!v.error || !!v.errors?.length || Number(v.failed) > 0;
out.failed = (bad(out.task) ? 1 : 0) + (bad(out.sweep) ? 1 : 0) + out.errors.length;
return out;`;

// The stage every trial starts from. Where the player stands and what time it is are read first, to put back
// afterwards; then the task's optional stage script runs (it may move the player to where the sentence makes
// sense, and what it places is the harness's own dressing).
export const stageCode = task => `
const clock = await game.clock(), from = await me.pos();
// The player's wanted level is held at zero while a trial runs: several stages are closed places where standing
// still brings the police, and a chase is not part of any of the sentences.
let wanted = null, wantedCap = null; try { const r = await native.batch([['GET_PLAYER_WANTED_LEVEL', 'player'], ['GET_MAX_WANTED_LEVEL']]); wanted = Number(r[0]) || 0; wantedCap = Number.isFinite(Number(r[1])) ? Number(r[1]) : 5; await native.batch([['SET_MAX_WANTED_LEVEL', 0], ['CLEAR_PLAYER_WANTED_LEVEL', 'player']]); } catch { /* a host without natives */ }
const made = await (async () => { ${task.stage ?? 'return null;'}
})();
return { ...(made || {}), handles: made?.handles || [], home: { pos: from, clock: { hours: clock.hours, minutes: clock.minutes }, ...(wanted !== null && { wanted, wantedCap }) } };`;

// A script run as a named client in a process of its own, the way an agent's server is one: its connection
// to the game carries the trial's client name, and it ends (camera lease and all) when the script does.
export function runAsClient(client, code, timeoutSec = 120, started) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--as-client'], {
      cwd: root, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, AUTEUR_CLIENT: client, AUTEUR_AS_CLIENT_TIMEOUT: String(timeoutSec) } });
    let out = ''; started?.(child);
    child.stdout.setEncoding('utf8'); child.stdout.on('data', d => { out += d; });
    child.on('error', e => resolve({ ok: false, error: String(e) }));
    child.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop())); } catch { resolve({ ok: false, error: 'no result from the client script: ' + out.slice(-200) }); } });
    child.stdin.end(code);
  });
}

// One trial from an idle game to a cleaned-up one. `act(client)` is the part that differs: an agent, a control
// script, or nothing at all.
export async function conduct(task, act, { record = false, timeoutSec = 900, noCheck = false } = {}) {
  await assertIdle(gameRun);
  const client = newTrialClient();
  const stagedR = await gameRun(stageCode(task), 120);
  if (stagedR.error || !stagedR.value?.home) throw new Error('Could not set the stage: ' + (stagedR.error || 'no home state'));
  const staged = stagedR.value;
  let scope = null, prepared = null, watched = null, check = null, acted = null, recording, cleanup = null, cleanupError = null;
  const script = (src, extra = {}) => withBaseline(clientPrelude(scope) + src, scope.baseline, prepared, { staged, ...extra });
  const t0 = Date.now();
  try {
    scope = await beginClientTrial(gameRun, client);
    prepared = await prepare(task, code => gameRun(script(code)));
    const finishRecording = record ? await beginRecording(gameRun, task, resultsFile, timeoutSec, task.reviewFrame ? () => gameRun(script(task.reviewFrame)) : null) : null;
    const watchRun = task.watch ? await newRun() : null;
    const watch = await startWatch(task, script, watchRun);
    try {
      acted = await act(client);
    } finally {
      watched = await watch.stop().catch(e => ({ samples: 0, watchErrors: 1, lastWatchError: String(e).slice(0, 160) }));
      await watchRun?.close();
      try { check = noCheck ? null : await gameRun(script(task.check, { watched })).catch(e => ({ error: String(e) })); }
      finally { recording = await finishRecording?.(); }
    }
  } finally {
    if (scope) ({ cleanup, cleanupError } = await finishTrial(gameRun, script(cleanupCode(task))));
    else {
      // The trial never began: only the harness's own stage dressing and the player's place are there to undo.
      scope = { session: null, client, baseline: [] };
      const undo = await gameRun(withBaseline('const trial = { resolve: async () => ({ deleted: 0, failed: 0 }) };' + cleanupCode({ cleanup: 'return { failed: 0 };' }), [], null, { staged }));
      cleanupError = undo.error || (undo.value?.failed ? 'stage not undone: ' + JSON.stringify(undo.value.errors) : null);
    }
  }
  return { client, build: scope.build ?? null, addonBuilt: scope.addonBuilt ?? null, acted, watched, check, recording, cleanup, cleanupError, wallMs: Date.now() - t0 };
}

// What the agent ran against when the tree is not committed: a hash of the changed and new files of the language,
// the server, the addon's source and this harness. Trials on different code are different trials, also between two
// commits. It is read when a trial starts (the agent's server loads the code then), not when its row is written.
// The addon binary the game has loaded is told apart by its own build stamp (addonBuilt in each row).
export function treeRev() {
  // Changed against HEAD, staged or not, and new files.
  const files = [git('git diff HEAD --name-only -- mcp addon/src tools/bench'), git('git ls-files -o --exclude-standard -- mcp addon/src tools/bench')].filter(Boolean).join('\n');
  if (!files) return null;
  const h = crypto.createHash('sha256');
  for (const f of [...new Set(files.split(/\r?\n/).filter(Boolean))].sort()) { h.update(f + '\0'); try { h.update(fs.readFileSync(path.join(root, f))); } catch { h.update('gone'); } }
  return h.digest('hex').slice(0, 8);
}
export const stamp = () => { const dirty = !!git('git status --porcelain'), tree = dirty ? treeRev() : null; return { auteurCommit: git('git rev-parse --short HEAD'), dirty, ...(tree && { tree }) }; };
export const append = (file, row) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, JSON.stringify(row) + '\n'); };
const setupCode = v => /\.js$/.test(v) && fs.existsSync(v) ? fs.readFileSync(v, 'utf8') : v;

// The newest full set of controls recorded for this revision of a task on this build, commit, (when the tree is
// not committed) this state of the tree and (when the trial knows it) this build of the addon binary: a trial's check means something only when the same check, on the same code,
// has said no to nothing and yes to a known solution.
export function latestControls(taskId, build, { auteurCommit, dirty, tree = null, addonBuilt = null }, file = controlsFile, rev = null) {
  if (!fs.existsSync(file)) return null;
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(r => r && r.task === taskId && String(r.build) === String(build) && r.auteurCommit === auteurCommit && !!r.dirty === !!dirty && (!dirty || (r.tree ?? null) === tree) && (!addonBuilt || r.addonBuilt === addonBuilt) && (!rev || r.taskRev === rev));
  const last = rows.at(-1);
  return last ? { at: last.at, ok: last.ok === true, steps: last.steps?.map(s => `${s.kind}:${s.ok ? 'ok' : 'WRONG'}`).join(' ') } : null;
}

// A misspelt flag (--dry-run for --dry) must not start a trial: that runs a real agent for minutes, at a price.
export const FLAGS = { dry: 0, 'as-client': 0, 'check-only': 1, control: 1, task: 1, setup: 1, mode: 1, model: 1, build: 1, tasks: 1, 'timeout-min': 1, 'no-check': 0, record: 0 };
export function unknownFlags(argv) {
  const bad = [];
  for (let i = 0; i < argv.length; i++) { const k = argv[i].startsWith('--') ? argv[i].slice(2) : null; if (k !== null && Object.hasOwn(FLAGS, k)) i += FLAGS[k]; else bad.push(argv[i]); }
  return bad;
}

if (import.meta.main) {
  const bad = unknownFlags(process.argv.slice(2));
  if (bad.length) { console.error(`unknown: ${bad.join(' ')}. Nothing was started. Known: ${Object.keys(FLAGS).map(k => '--' + k).join(' ')}`); process.exit(2); }
  const { tasks, problems } = loadTasks(arg('--tasks'));
  const pick = (flag) => { const t = tasks.find(t => t.id === arg(flag)); if (!t) { console.error(`${flag} <id>: one of ${tasks.map(t => t.id).join(', ')}`); process.exit(2); } return t; };
  if (process.argv.includes('--as-client')) {
    let code = ''; process.stdin.setEncoding('utf8'); for await (const d of process.stdin) code += d;
    if (!process.env.AUTEUR_CLIENT) { console.log(JSON.stringify({ ok: false, error: 'no client name' })); process.exit(1); }
    const r = await (await newRun())(`if ((await game.status()).client !== ${JSON.stringify(process.env.AUTEUR_CLIENT)}) throw Error('the game did not take this client name');\n` + code,
      Number(process.env.AUTEUR_AS_CLIENT_TIMEOUT || 120));
    console.log(JSON.stringify({ ok: r.ok, error: r.error, value: r.value ?? null, pictures: r.images?.length ?? 0 }));
    process.exit(0);
  } else if (process.argv.includes('--dry')) {
    console.log(`tasks: ${tasks.length} (${tasks.map(t => t.id).join(', ')})`);
    if (problems.length) { console.error('problems:\n  ' + problems.join('\n  ')); process.exitCode = 1; }
    const missing = tasks.filter(t => !fs.existsSync(path.join(root, 'tools/bench/rehearsed', t.id + '.js'))).map(t => t.id);
    if (missing.length) { console.error('no reference solution (the positive control) for: ' + missing.join(', ')); process.exitCode = 1; }
    const fixture = path.join(root, 'tools/bench/fixtures/blind-stream.jsonl');
    const events = fs.readFileSync(fixture, 'utf8').split('\n').filter(Boolean).map((l, i) => ({ t: i * 1000, msg: JSON.parse(l) }));
    const m = parseStream(events);
    const success = { value: { pass: true } };
    if (trialOutcome({}, success) !== 'pass' || trialOutcome({ requiresReview: true }, success) !== 'review' ||
        trialOutcome({}, success, true) !== 'timeout' || trialOutcome({}, {}) !== 'check-error')
      throw new Error('Unexpected outcome classification');
    console.log('fixture metrics:', JSON.stringify(m));
    const want = { toolCalls: 3, auteurCalls: 3, failedCalls: 1, retries: 1, interventions: 0, timeToFirstUsefulMs: 6000, totalMs: 41000, agentEnded: 'success', mcpConnected: true };
    const bad = Object.entries(want).filter(([k, v]) => m[k] !== v);
    if (bad.length) { console.error('parser mismatch:', bad.map(([k, v]) => `${k}=${m[k]} want ${v}`).join(', ')); process.exitCode = 1; }
    else if (!problems.length && !missing.length) console.log('dry run ok: task files valid, parser matches fixture');
  } else if (process.argv.includes('--control')) {
    // Three runs per task, each from an idle game to a cleaned-up one: nothing done (the check must say no),
    // the known solution run as a named client (yes), and nothing again (no: the cleanup really undid it). A task
    // with a known wrong solution (rehearsed/<id>.foul.js: the job done, with the mistake its check exists to
    // catch) gets a run between them, which must run to its end and still be refused; one with a second right
    // solution of another kind (rehearsed/<id>.alt.js) gets a run that must be accepted. Either may need the scene
    // dressed first (rehearsed/<id>.alt.stage.js or <id>.foul.stage.js, run on the harness's own connection before the
    // run and returning { handles }): what it places is there before the trial begins and is taken away after it. A dressing may also
    // return `during`, a script the harness runs on its own connection while the control's script runs: the scene
    // doing something by itself that the trial must not get credit for.
    const ids = arg('--control') === 'all' ? tasks.map(t => t.id) : [pick('--control').id];
    let allOk = true, ranOn = null;
    for (const id of ids) {
      const task = tasks.find(t => t.id === id);
      const file = path.join(root, 'tools/bench/rehearsed', id + '.js');
      if (!fs.existsSync(file)) { console.error(id + ': no reference solution to use as the positive control'); allOk = false; continue; }
      const idle = async () => { await new Promise(r => setTimeout(r, task.watch ? 4000 : 500)); return { ok: true, value: 'nothing done' }; };
      const steps = [], began = stamp();
      let build = null, addonBuilt = null;
      const foulFile = path.join(root, 'tools/bench/rehearsed', id + '.foul.js'), altFile = path.join(root, 'tools/bench/rehearsed', id + '.alt.js');
      const plan = [['negative', false, idle], ['positive', true, c => runAsClient(c, fs.readFileSync(file, 'utf8'), 180)],
        ...(fs.existsSync(altFile) ? [['alt', true, c => runAsClient(c, fs.readFileSync(altFile, 'utf8'), 180)]] : []),
        ...(fs.existsSync(foulFile) ? [['foul', false, c => runAsClient(c, fs.readFileSync(foulFile, 'utf8'), 180)]] : []), ['after-cleanup', false, idle]];
      for (const [kind, expected, act] of plan) {
        let dressed = [], during = null, beside = null;
        const stageFile = path.join(root, 'tools/bench/rehearsed', id + '.' + kind + '.stage.js');
        if ((kind === 'alt' || kind === 'foul') && fs.existsSync(stageFile)) {
          const d = await gameRun(fs.readFileSync(stageFile, 'utf8'), 90);
          dressed = d.value?.handles || []; during = typeof d.value?.during === 'string' ? d.value.during : null;
          if (d.error || !dressed.length) { steps.push({ kind, expected, pass: null, ok: false, error: 'the dressing for this run failed: ' + (d.error || 'no handles') }); console.log(`${id}  ${kind.padEnd(13)} the dressing failed: ${d.error || 'no handles'}`); break; }
        }
        // What the dressing does while the run is on (its `during` script) goes on the harness's own connection,
        // beside the client's script: somebody else acting in the scene at the same time.
        const r = await conduct(task, during ? async c => { const [a, b] = await Promise.all([act(c), gameRun(during, 90)]); beside = b; return a; } : act).catch(e => ({ error: String(e.message || e) }));
        if (dressed.length) await gameRun(`let n = 0; for (const h of ${JSON.stringify(dressed)}) { try { const e = await entity(h); if (await e.exists()) { await e.delete(); n++; } } catch {} } return n;`, 30).catch(() => {});
        build ??= r.build ?? null; addonBuilt ??= r.addonBuilt ?? null;
        const pass = r.check?.value?.pass;
        const ok = !r.error && pass === expected && !r.cleanupError && (!['positive', 'alt', 'foul'].includes(kind) || r.acted?.ok === true) && (!during || beside?.value?.ok === true);
        steps.push({ kind, expected, pass: pass ?? null, ok, check: r.check?.value ?? r.check?.error ?? null, acted: r.acted ?? null,
          cleanup: r.cleanup?.value ?? null, cleanupError: r.cleanupError ?? null, error: r.error ?? null, client: r.client, wallMs: r.wallMs, ...(during && { beside: beside?.value ?? beside?.error ?? null }) });
        console.log(`${id}  ${kind.padEnd(13)} expected ${String(expected).padEnd(5)} got ${String(pass).padEnd(5)} ${ok ? 'ok' : 'WRONG'}${r.cleanupError ? '  cleanup: ' + r.cleanupError : ''}${r.error ? '  ' + r.error : ''}${during && beside?.value?.ok !== true ? '  the dressing did not do its part: ' + JSON.stringify(beside?.value ?? beside?.error ?? null).slice(0, 160) : ''}`);
        if (r.error) break;
      }
      const ok = steps.length === plan.length && steps.every(s => s.ok);
      allOk &&= ok;
      ranOn = { ...began, addonBuilt };
      append(controlsFile, { at: new Date().toISOString(), task: id, taskRev: taskRev(task), mode: 'control', build: arg('--build', build), ...began, ...(addonBuilt && { addonBuilt }), ok, steps });
    }
    // A saved log says what it ran on: a log without that cannot be matched to a tree afterwards.
    console.log(`${allOk ? 'controls ok' : 'controls FAILED'}  (${new Date().toISOString()}, commit ${ranOn?.auteurCommit ?? '?'}${ranOn?.dirty ? '+' : ''}, tree ${ranOn?.tree ?? '?'}, addon ${ranOn?.addonBuilt ?? '?'})`);
    process.exit(allOk ? 0 : 1);
  } else if (process.argv.includes('--check-only')) {
    const task = pick('--check-only');
    const setup = arg('--setup');
    const r = await conduct(task, c => setup ? runAsClient(c, setupCode(setup), 180) : new Promise(res => setTimeout(() => res(null), task.watch ? 4000 : 0)));
    console.log(JSON.stringify({ client: r.client, setup: r.acted, watched: r.watched, check: r.check, cleanup: r.cleanup?.value ?? null, cleanupError: r.cleanupError }, null, 1));
    process.exit(r.cleanupError ? 1 : 0);
  } else {
    const task = pick('--task');
    const mode = arg('--mode', 'blind'), model = arg('--model', null);
    if (!['blind', 'rehearsed'].includes(mode)) throw new Error('--mode must be blind or rehearsed');
    // A clean working directory: no repo, no CLAUDE.md, no prior solutions; only the Auteur MCP server.
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-blind-'));
    const mcpConfig = path.join(work, 'mcp.json');
    const timeoutSec = Number(arg('--timeout-min', 15)) * 60;
    let timedOut = false, spawnError = null, metrics = null;
    // Kill the whole tree (claude and the MCP server it started), not only claude.exe.
    const killTree = pid => { try { process.platform === 'win32' ? execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' }) : process.kill(-pid, 'SIGKILL'); } catch {} };
    const agent = client => new Promise(done => {
      fs.writeFileSync(mcpConfig, JSON.stringify(trialMcpConfig(work, mode, client)));
      const args = ['-p', task.sentence, '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--mcp-config', mcpConfig,
        '--setting-sources', 'project', '--no-session-persistence', '--allowedTools', 'mcp__auteur', '--disallowedTools', 'Bash,PowerShell,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Agent'];
      if (model) args.push('--model', model);
      const t0 = Date.now(); const events = []; let buf = '';
      const child = spawn('claude', args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], shell: false, detached: process.platform !== 'win32' });
      child.on('error', e => { spawnError = String(e); });
      const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutSec * 1000);
      const onInt = () => { killTree(child.pid); }; process.once('SIGINT', onInt);
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { events.push({ t: Date.now() - t0, msg: JSON.parse(l) }); } catch {} } });
      let ended = false;
      const end = () => {
        if (ended) return; ended = true;
        clearTimeout(timer); process.off('SIGINT', onInt);
        if (buf.trim()) { try { events.push({ t: Date.now() - t0, msg: JSON.parse(buf) }); } catch {} }
        fs.writeFileSync(path.join(work, 'stream.jsonl'), events.map(e => JSON.stringify(e)).join('\n'));
        metrics = parseStream(events);
        done({ ok: !spawnError, agentEnded: metrics.agentEnded });
      };
      child.on('close', end); child.on('error', end);
    });
    const began = stamp();
    const r = await conduct(task, agent, { record: process.argv.includes('--record'), timeoutSec, noCheck: process.argv.includes('--no-check') });
    const { check, cleanup, cleanupError, recording } = r;
    const outcome = trialOutcome(task, check, timedOut, spawnError, { agentEnded: metrics?.agentEnded, cleanupError, recording });
    const build = arg('--build', r.build);
    const row = { at: new Date().toISOString(), task: task.id, taskRev: taskRev(task), category: task.category, difficulty: task.difficulty, mode,
      build, ...began, ...(r.addonBuilt && { addonBuilt: r.addonBuilt }), client: r.client,
      controls: latestControls(task.id, build, { ...began, addonBuilt: r.addonBuilt ?? null }, controlsFile, taskRev(task)),
      reviewMedia: task.reviewMedia, recording, ...metrics, model: metrics?.model ?? model, timedOut, wallMs: r.wallMs, spawnError, outcome,
      check: check?.value ?? check?.error ?? null, watched: r.watched, cleanupError, cleanup: cleanup?.value ?? null, stream: path.join(work, 'stream.jsonl') };
    append(resultsFile, row);
    console.log(JSON.stringify(row, null, 1));
    process.exit(cleanupError || recording?.error ? 1 : 0);
  }
}
