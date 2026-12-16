// Blind trials (roadmap item 4): a fresh headless agent gets only a task's sentence and the Auteur MCP server.
//   node tools/bench/blind.mjs --dry                       validate task files + parse the canned stream fixture (seconds, no game)
//   node tools/bench/blind.mjs --task orbit-camera         one blind trial against the running game (long: minutes)
//   node tools/bench/blind.mjs --check-only <id> [--setup <js>] [--cleanup]
//                                                          run only the task's check against the live game (seconds), no agent;
//                                                          --setup makes a success state by hand first (positive control)
//     [--mode blind|rehearsed] [--model <id>] [--build <game build>] [--tasks <file>] [--timeout-min 15] [--no-check] [--record]
// Results are appended to .local/bench/trials.jsonl (git-ignored). Compare with tools/bench/compare.mjs.
import fs from 'node:fs';
import { beginRecording } from './record.mjs';
import { assertExternalTrial, assertIdle, finishTrial } from './trial-state.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tasksDir = path.join(root, 'tools/bench/tasks');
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
      for (const k of ['check', 'cleanup', 'prepare']) { if (k === 'prepare' && t[k] == null) continue; try { new (Object.getPrototypeOf(async function () {}).constructor)(t[k]); } catch (e) { problems.push(`${t.id}: ${k} does not parse: ${e.message}`); } }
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

// One MCP connection for the whole process (mcp-call.mjs is a module singleton: closing it ends it for good).
let mcp = null;
const closeGame = () => mcp?.close();
async function gameRun(code, timeout_s = 60) {
  mcp ??= await import('../mcp-call.mjs');
  {
    const r = await mcp.call('run', { code, timeout_s });
    const text = resultText(r?.content).trim();
    // run answers "=> <json>\n(N ms; ...)": strip the arrow and the timing line
    const body = text.replace(/^=>\s*/, '').replace(/\n\(\d[^\n]*\)\s*$/, '');
    let value = null; try { value = JSON.parse(body); } catch { const m = text.match(/\{[\s\S]*\}/); try { value = m && JSON.parse(m[0]); } catch {} }
    return { error: r?.isError ? text.slice(0, 400) : null, value, text: text.slice(0, 400),
      ...(r?.content?.some(c => c.type === 'image') ? { images: r.content.filter(c => c.type === 'image') } : {}) };
  }
}

// The handles spawn.recent() lists now; checks and cleanups see them as `baseline` and leave them out.
async function takeBaseline() {
  const r = await gameRun('return ((await spawn.recent()) || []).map(e => e.handle)');
  if (r.error || !Array.isArray(r.value)) throw new Error('baseline failed: ' + (r.error ?? r.text));
  return r.value;
}
// A task's optional `prepare` script runs before the agent; its return value reaches check and cleanup as `prepared`.
export const withBaseline = (code, baseline, prepared = null) => `const baseline = new Set(${JSON.stringify(baseline)}); const prepared = ${JSON.stringify(prepared)};\n${code}`;
export async function prepare(task, run = gameRun) {
  if (!task.prepare) return null;
  const r = await run(task.prepare);
  if (r.error || r.ok === false || r.value == null || (Array.isArray(r.value) && !r.value.length))
    throw new Error('Task preparation failed: ' + (r.error || 'no baseline data'));
  return r.value;
}
const gameBuild = async () => (await gameRun('return (await game.status()).build ?? null').catch(() => ({})))?.value ?? null;

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const git = c => { try { return execSync(c, { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; } };

// A proxy like an active camera cannot establish that an orbit was filmed.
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

// A fresh trial must not inherit saved recipe solutions or publish its own
// extensions back into the workstation's normal MCP state.
export function trialMcpConfig(work, mode = 'blind') {
  const localState = mode === 'blind' ? { env: { AUTEUR_DATA: path.join(work, 'auteur-data') } } : {};
  return { mcpServers: { auteur: { command: process.execPath, args: [path.join(root, 'mcp/server.mjs')], cwd: root, ...localState } } };
}

if (import.meta.main) {
  const { tasks, problems } = loadTasks(arg('--tasks'));
  if (process.argv.includes('--dry')) {
    console.log(`tasks: ${tasks.length} (${tasks.map(t => t.id).join(', ')})`);
    if (problems.length) { console.error('problems:\n  ' + problems.join('\n  ')); process.exitCode = 1; }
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
    else if (!problems.length) console.log('dry run ok: task files valid, parser matches fixture');
  } else if (process.argv.includes('--check-only')) {
    const task = tasks.find(t => t.id === arg('--check-only'));
    if (!task) { console.error('--check-only <id>: one of ' + tasks.map(t => t.id).join(', ')); process.exit(2); }
    assertExternalTrial(task);
    // [--setup <js>] makes a success state by hand first (a positive control); [--cleanup] runs the task's cleanup after.
    const baseline = await takeBaseline(); const prepared = await prepare(task);
    if (arg('--setup')) console.log('setup:', JSON.stringify(await gameRun(arg('--setup'))));
    console.log(JSON.stringify(await gameRun(withBaseline(task.check, baseline, prepared)), null, 1));
    if (process.argv.includes('--cleanup')) console.log('cleanup:', JSON.stringify(await gameRun(withBaseline(task.cleanup, baseline, prepared))));
    closeGame();
  } else {
    const id = arg('--task'); const task = tasks.find(t => t.id === id);
    if (!task) { console.error(`--task <id> required; one of: ${tasks.map(t => t.id).join(', ')}`); process.exit(2); }
    assertExternalTrial(task);
    const mode = arg('--mode', 'blind'), model = arg('--model', null);
    // A clean working directory: no repo, no CLAUDE.md, no prior solutions; only the Auteur MCP server.
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-blind-'));
    const mcpConfig = path.join(work, 'mcp.json');
    if (!['blind', 'rehearsed'].includes(mode)) throw new Error('--mode must be blind or rehearsed');
    fs.writeFileSync(mcpConfig, JSON.stringify(trialMcpConfig(work, mode)));
    const args = ['-p', task.sentence, '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--mcp-config', mcpConfig,
      '--setting-sources', 'project', '--no-session-persistence', '--allowedTools', 'mcp__auteur', '--disallowedTools', 'Bash,PowerShell,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Agent'];
    if (model) args.push('--model', model);
    await assertIdle(gameRun).catch(e => { closeGame(); throw e; });
    const build = await gameBuild(); const baseline = await takeBaseline(); const prepared = await prepare(task);
    const timeoutSec = Number(arg('--timeout-min', 15)) * 60;
    const finishRecording = process.argv.includes('--record')
      ? await beginRecording(gameRun, task, resultsFile, timeoutSec).catch(e => { closeGame(); throw e; }) : null;
    let recording;
    const t0 = Date.now(); const events = []; let buf = '';
    let timedOut = false, spawnError = null, check = null, cleanup = null, cleanupError = null, metrics = null;
    // Kill the whole tree (claude and the MCP server it started), not only claude.exe.
    const killTree = pid => { try { process.platform === 'win32' ? execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' }) : process.kill(-pid, 'SIGKILL'); } catch {} };
    const child = spawn('claude', args, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], shell: false, detached: process.platform !== 'win32' });
    child.on('error', e => { spawnError = String(e); });
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutSec * 1000);
    const onInt = () => { killTree(child.pid); }; process.once('SIGINT', onInt);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { events.push({ t: Date.now() - t0, msg: JSON.parse(l) }); } catch {} } });
    try {
      await new Promise(r => { child.on('close', r); child.on('error', r); }); clearTimeout(timer); process.off('SIGINT', onInt);
      if (buf.trim()) { try { events.push({ t: Date.now() - t0, msg: JSON.parse(buf) }); } catch {} }
      fs.writeFileSync(path.join(work, 'stream.jsonl'), events.map(e => JSON.stringify(e)).join('\n'));
      metrics = parseStream(events);
      check = process.argv.includes('--no-check') ? null : await gameRun(withBaseline(task.check, baseline, prepared)).catch(e => ({ error: String(e) }));
    } finally {
      recording = await finishRecording?.();
      ({ cleanup, cleanupError } = await finishTrial(gameRun, withBaseline(task.cleanup, baseline, prepared)));
    }
    const wallMs = Date.now() - t0;
    const outcome = trialOutcome(task, check, timedOut, spawnError, { agentEnded: metrics?.agentEnded, cleanupError, recording });
    const row = { at: new Date().toISOString(), task: task.id, category: task.category, difficulty: task.difficulty, mode,
      build: arg('--build', build), auteurCommit: git('git rev-parse --short HEAD'), dirty: !!git('git status --porcelain'),
      reviewMedia: task.reviewMedia, recording, ...metrics, model: metrics.model ?? model, timedOut, wallMs, spawnError, outcome, check: check?.value ?? check?.error ?? null, cleanupError, cleanup: cleanup?.value ?? null, stream: path.join(work, 'stream.jsonl') };
    fs.mkdirSync(path.dirname(resultsFile), { recursive: true });
    fs.appendFileSync(resultsFile, JSON.stringify(row) + '\n');
    closeGame();
    console.log(JSON.stringify(row, null, 1));
    if (cleanupError || recording?.error) process.exitCode = 1;
  }
}
