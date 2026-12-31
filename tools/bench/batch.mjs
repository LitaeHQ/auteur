// Ordinary requests in one go (docs/bench.md, "Ordinary requests"): fresh agents, one after another, in one running game.
//   node tools/bench/batch.mjs --dry                              the tasks parse, the rules for questions and own tools hold (no game)
//   node tools/bench/batch.mjs --control [--only a,b]             every check against nothing done, a known right and a known wrong solution
//   node tools/bench/batch.mjs --set v1 [--runs 3] [--model claude-opus-5-6] [--minutes 24] [--only a,b] [--usd 2]
//                                                                 agents until every task has its runs under this name, or the time is up:
//                                                                 the same command again goes on where it stopped
//   node tools/bench/batch.mjs --write v2 [--runs 3] [--part 1/3] agents write their scripts against a simulator (start it with with-sim.mjs)
//   node tools/bench/batch.mjs --play v2 [--minutes 11]           the scripts that were written, each run once in the game: the first real run counts
//   node tools/bench/batch.mjs --table v1[,v2] [--failures]       the runs of a set as a table
// An agent gets the sentence, does it, and gets the follow-up in the same session. Between trials everything it made is
// removed and the player, clock, weather and clothes go back. Rows: .local/bench/requests.jsonl, transcripts: .local/bench/streams.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { append, cleanupCode, gameRun, loadTasks, newRun, runAsClient, stageCode, stamp, startWatch, taskRev, trialMcpConfig, withBaseline } from './blind.mjs';
import { assertIdle, beginClientTrial, clientPrelude, finishTrial, newTrialClient } from './trial-state.mjs';
import { openAgent as freshAgent } from '../lib/fresh-agent.mjs';
import { WRITER, followUp, openWritten, scriptOf, wordsOf } from './written.mjs';
import { LIB, tasks as requests } from './tasks/requests.mjs';
import { tasks as unseen } from './tasks/unseen.mjs';
import { tasks as behavior } from './tasks/behavior.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const rowsFile = path.join(root, '.local/bench/requests.jsonl');
const streams = path.join(root, '.local/bench/streams'), writtenFile = path.join(root, '.local/bench/written.jsonl');
const wait = ms => new Promise(r => setTimeout(r, ms));

// The older blind tasks belong to the set too. They have one sentence and a cleanup of their own; car-from-buildings is
// left out, because building-car-pink asks for the same and measures more.
const older = () => loadTasks().tasks.filter(t => t.id !== 'car-from-buildings').map(t => ({ ...t, area: t.category, before: t.prepare, older: true }));
export const allTasks = () => [...requests, ...older(), ...unseen, ...behavior];

// ---- what a transcript says ------------------------------------------------------------------------------------

const REFUSED = /\b(can(?:'|’)?t|cannot|can not|not possible|impossible|isn(?:'|’)t possible|no way to|not able|unable|does(?:n(?:'|’)t| not) (?:support|have)|offline|single.?player)\b/i;
const OFFER = /^(?:[^.?!]*\b)?(?:want|would you like|shall i|should i|do you want|like me to|need anything|wil je|zal ik)\b/i;

// Sentences of an answer that end in a question mark: an offer to do more after the work is done is not a question the
// user had to answer; anything else is, and so is an offer in place of the work.
export function questions(answer, done) {
  const all = (answer.match(/[^.?!\n]*\?(?=\s|$|\*|")/g) || []).map(s => s.trim()).filter(s => s.length > 3);
  const offers = all.filter(s => OFFER.test(s));
  return { asked: done ? all.length - offers.length : all.length, offers: offers.length, text: all.slice(0, 3) };
}

// A tool of the agent's own, where Auteur should have had the call. Measured in the scripts it ran:
//   natives   eight or more different natives in one step
//   loop      a loop that waits and changes the game in each round (a movement or a hold made by hand); going through a
//             list with pauses of a quarter second or more is not one
//   geometry  sines and cosines: a place, circle or direction worked out by hand
export function ownTools(code) {
  const natives = new Set([...code.matchAll(/(?:native|\$)\.([A-Z][A-Z0-9_]{5,})|\[\s*['"`](_?[A-Z][A-Z0-9_]{7,})['"`]/g)].map(m => m[1] || m[2]));
  const out = [];
  if (natives.size >= 8) out.push(`${natives.size} natives`);
  for (const m of code.matchAll(/\b(?:while|for)\s*\(/g)) {
    const body = loopBody(code, m.index + m[0].length);
    // A list gone through once, with a pause to look at each, is no movement by hand; many steps a second are.
    if (/^for\s*\(\s*(?:const|let)\s[^;]*?\sof\s/.test(code.slice(m.index, m.index + 200)) && !/\bsleep\s*\(\s*(?:1?\d?\d|2[0-4]\d)\s*\)/.test(body)) continue;
    if (/\bsleep\s*\(/.test(body) && /\.(?:setPos|move|setHeading|setBones|pose)\(|\.push\(\s*\{\s*(?:kmh|direction|toward|up|spin)\b|\bcam\.(?:set|lookAt)\(|\bSET_[A-Z]/.test(body)) { out.push('loop'); break; }
  }
  if (/Math\.(?:sin|cos|atan2)\b/.test(code)) out.push('geometry');
  return out;
}
function loopBody(code, i) {
  for (let d = 1; i < code.length && d; i++) d += code[i] === '(' ? 1 : code[i] === ')' ? -1 : 0;
  while (/\s/.test(code[i] ?? '')) i++;
  if (code[i] !== '{') return code.slice(i, code.indexOf(';', i) + 1 || undefined);
  const from = i++;
  for (let d = 1; i < code.length && d; i++) d += code[i] === '{' ? 1 : code[i] === '}' ? -1 : 0;
  return code.slice(from, i);
}

// One step of a session: the events between the sentence and the agent's last word on it. t is ms since the sentence.
export function readStep(events) {
  const open = new Map(), calls = []; let code = '', text = '', pictures = 0, firstPictureMs = null, final = null; const videos = new Map();
  for (const { t, msg } of events) {
    if (msg.type === 'assistant') for (const c of msg.message?.content || []) if (c.type === 'tool_use') { open.set(c.id, { name: c.name, t }); if (/run$/.test(c.name)) code += '\n' + (c.input?.code ?? ''); }
    if (msg.type === 'user' && Array.isArray(msg.message?.content)) for (const r of msg.message.content) {
      if (r.type !== 'tool_result') continue;
      const call = open.get(r.tool_use_id) ?? { name: '?', t }, parts = Array.isArray(r.content) ? r.content : [{ type: 'text', text: String(r.content ?? '') }];
      const said = parts.map(p => p.text ?? '').join('\n'), images = parts.filter(p => p.type === 'image').length;
      text += '\n' + said; pictures += images;
      for (const m of said.matchAll(/[A-Za-z]:(?:\\\\|\\|\/)[^"'\n<>|?*]+?\.mp4/g)) { const p = path.normalize(m[0].replaceAll('\\\\', '\\')); if (!videos.has(p)) { try { videos.set(p, fs.statSync(p).size); } catch { /* named, not made */ } } }
      if ((images || videos.size) && firstPictureMs == null) firstPictureMs = t;
      calls.push({ name: call.name.replace(/^mcp__auteur__/, ''), ms: t - call.t, failed: !!r.is_error || /^\s*(?:ERROR|\{\s*"ok"\s*:\s*false)/.test(said) });
    }
    if (msg.type === 'result') final = { msg, t };
  }
  const answer = String(final?.msg.result ?? '');
  return { answer, code, text, pictures, videos: [...videos].map(([p, bytes]) => ({ path: p, bytes })), refused: REFUSED.test(answer), firstPictureMs, doneMs: final?.t ?? events.at(-1)?.t ?? null,
    calls: calls.length, failed: calls.filter(c => c.failed).length, names: calls.map(c => c.name), askedByTool: calls.filter(c => /AskUserQuestion/.test(c.name)).length, ended: final ? (final.msg.is_error ? 'error: ' + (final.msg.subtype ?? '') : final.msg.subtype) : 'no answer', usd: final?.msg.total_cost_usd ?? null };
}

// ---- one trial ---------------------------------------------------------------------------------------------------

// Its own tools for files, the shell and the web are off: a player's assistant with nothing but Auteur.
const DENIED = 'Bash,PowerShell,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Agent,Workflow,Skill,Monitor'.split(',');

// A fresh agent with nothing but Auteur, kept open for the follow-up. say() ends with the step's reading.
function openAgent(client, { model, usd, system }) {
  const file = path.join(streams, client + '.jsonl');
  const a = freshAgent({ mcp: work => trialMcpConfig(work, 'blind', client).mcpServers, model, usd, system, log: file, timed: true, allowed: ['mcp__auteur'], builtIn: null, denied: DENIED });
  return { file, end: () => a.end(),
    async say(sentence, minutes) {
      const { events, late, stderr } = await a.say(sentence, minutes), s = readStep(events);
      if (late) s.ended = 'time is up'; if (s.ended === 'no answer' && stderr) s.ended += ': ' + stderr;
      return { ...s, model: a.init?.model };
    } };
}

// A known solution in place of the agent, through a client of its own with the trial's name.
// step.referenceRest goes on beside the check, as a script an agent left in the background does.
const openScript = pick => (client, rest = []) => ({ async say(_, __, step, task) { const code = pick(step, task); const r = await runAsClient(client, code, 180); if (step.referenceRest && code === step.reference) rest.push(runAsClient(client, step.referenceRest, 75)); const text = JSON.stringify(r.value ?? null); return { answer: step.referenceAnswer ?? '', code, text, pictures: r.pictures ?? 0, refused: REFUSED.test(step.referenceAnswer ?? ''), videos: [...text.matchAll(/[A-Za-z]:[^"]+?\.mp4/g)].map(m => { const p = path.normalize(m[0]); return { path: p, bytes: fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0 }; }), ended: r.ok ? 'success' : 'error', error: r.error, value: text.slice(0, 700) }; }, async end() { await Promise.all(rest); } });

class GameGone extends Error {}
const must = async (code, seconds, what) => { const r = await gameRun(code, seconds); if (r.error) { if (/not answering|not running|pipe|closed|went away/i.test(r.error)) throw new GameGone(r.error); throw Error(`${what}: ${r.error}`); } return r.value; };

async function idle() {
  for (let i = 0; ; i++) {
    try { return await assertIdle(gameRun); } catch (e) {
      if (i >= 3) throw e;
      // What an earlier trial left running is ours to end, and nothing else is.
      await gameRun(`for (const j of await game.jobs()) if (j.state === 'running' && /^trial-/.test(j.client || '')) await game.stopJob(j.name); return true;`, 30); await wait(1500);
    }
  }
}

// open(client) gives who does the work; probe: the check is also asked before each step (controls), where it must say no.
// write: the agent only writes; nothing is watched or checked.
export async function trial(task, open, { probe = false, write = false } = {}) {
  await idle(); if (!write) await gameRun(`await state.set('made:marks', []); return true;`, 10);
  const client = newTrialClient(), t0 = Date.now(), steps = [];
  // A rule or routine made to stay outlives its client: what was not there before the trial is the trial's, and ends with it.
  const LASTING = 'return (await routines.list()).filter(r => r.stays && r.state === "running").map(r => r.name);', lasted = (await gameRun(LASTING, 20)).value ?? [];
  // The simulator has no streets and little else to set a stage with: there the agent writes without one.
  const staged = write ? (await gameRun(stageCode(task), 60)).value ?? { handles: [], home: { pos: await must('return await me.pos()', 20, 'home'), clock: { hours: 12, minutes: 0 } } } : await must(stageCode(task), 120, 'stage');
  let scope = null, before = null, first = null, who = null, cleanupError = null, problem = null;
  const script = (src, extra = {}) => withBaseline(clientPrelude(scope) + `const first = ${JSON.stringify(first)}, before = ${JSON.stringify(before)}${task.older ? '' : `, seen = ${JSON.stringify(extra.seen ?? null)}`};\n${task.older ? '' : LIB}` + src, scope.baseline, before, { staged, watched: extra.watched ?? null });
  try {
    scope = await beginClientTrial(gameRun, client);
    if (task.wanted) await must(`await native.batch([['SET_MAX_WANTED_LEVEL', ${staged.home.wantedCap || 5}]]); return true;`, 20, 'wanted');
    who = await open(client);
    for (const step of [task, task.then].filter(Boolean)) {
      if (write) {
        const s = await who.say(step === task ? step.sentence : followUp(step.sentence), (step.maxMin ?? 5) + 3, step, task);
        steps.push({ ...s, script: scriptOf(s.answer) });
        if (s.ended !== 'success') break;
        continue;
      }
      if (step.before) { before = await must(script(step.before), 60, 'before'); }
      first ??= before;
      const ask = async (seen, watched) => { const r = await gameRun(script(step.check, { seen, watched }), 120); return r.value ?? { pass: null, error: r.error }; };
      const empty = { answer: '', code: '', pictures: 0, videos: [], marks: [], refused: false };
      const act = async fn => {
        const run = step.watch ? await newRun() : null, watch = await startWatch(step, script, run);
        let seen; try { seen = await fn(); if (step.linger) await wait(step.linger); } finally { seen && (seen.watched = await watch.stop().catch(() => null)); await run?.close(); }
        seen.marks = await marksOf(seen.text);
        const { text, ...rest } = seen; return { ...rest, said: String(text ?? '').slice(0, 3000) };
      };
      let nothing = null;
      if (probe) { const s = await act(async () => { await wait(step.watch ? 1200 : 0); return { ...empty, text: '' }; }); nothing = await ask(s, s.watched); }
      const s = await act(() => who.say(step.sentence, step.maxMin ?? 5, step, task));
      const check = await ask({ answer: s.answer, text: s.said, code: s.code, pictures: s.pictures, videos: s.videos, marks: s.marks, refused: s.refused }, s.watched);
      steps.push({ ...s, check, pass: check.pass === true && s.ended === 'success', ...(probe && { nothing }) });
      if (s.ended !== 'success') break;
    }
  } catch (e) { problem = e; }
  finally {
    await who?.end();
    if (scope) {
      const undo = `${task.undo ?? ''}\n${task.older ? '' : "await wardrobe.restore().catch(() => {}); await game.weather('SUNNY').catch(() => {}); await me.heal().catch(() => {}); if (await me.vehicle()) await me.leave().catch(() => {});"}`;
      for (const name of ((await gameRun(LASTING, 20).catch(() => null))?.value ?? []).filter(n => !lasted.includes(n))) await gameRun(`return await routines.stop(${JSON.stringify(name)});`, 30).catch(() => {});
      const r = await finishTrial(gameRun, script(cleanupCode({ cleanup: `${undo}\n${task.cleanup ?? 'return { ok: true };'}` }))); cleanupError = r.cleanupError ? r.cleanupError + ' ' + JSON.stringify(r.cleanup?.value?.errors ?? '').slice(0, 300) : null;
    }
  }
  if (problem) { problem.steps = steps; throw problem; }
  return { client, build: scope.build, addonBuilt: scope.addonBuilt, steps, cleanupError, stream: who.file, wallMs: Date.now() - t0 };
}

// Where the marks stand that a step's answers name: read from the game, by the numbers the calls gave.
async function marksOf(text) {
  const ids = [...new Set([...text.matchAll(/\\?"?(?:mark|blip|blipId)\\?"?\s*:\s*(\d{1,10})/g)].map(m => Number(m[1])))].slice(0, 40);
  const r = await gameRun(`const out = (await world.listBlips().catch(() => ({ blips: [] }))).blips.filter(b => b.list !== 'player').map(b => b.pos); for (const id of new Set([...${JSON.stringify(ids)}, ...await state.get('made:marks').catch(() => null) ?? []])) { try { const p = await native.GET_BLIP_COORDS(id); if (p && Math.hypot(...p) > 1) out.push(p); } catch {} } return out;`, 30);
  return r.value ?? [];
}

// ---- the table ---------------------------------------------------------------------------------------------------

export const readRows = (file = rowsFile) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
// A trial counts as done at the first try: every step passed its check, no question the user had to answer, no tool of its own.
export const clean = r => r.steps.length === r.expected && r.steps.every(s => s.pass && !s.asked && !s.own.length);
const s1 = ms => ms == null ? '–' : (ms / 1000).toFixed(0) + ' s';
const mid = a => { const b = a.filter(x => x != null).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
export function table(rows, failures = false) {
  const by = Map.groupBy(rows, r => r.task), out = ['| Request | Runs | First try | Follow-up | Questions | Own tool | First picture | Next picture | Answer | Next answer | Calls | Cost |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const [id, l] of by) {
    const a = l.map(r => r.steps[0]).filter(Boolean), b = l.map(r => r.steps[1]).filter(Boolean), two = l[0].expected > 1, all = [...a, ...b];
    out.push(`| ${id} | ${l.length} | ${a.filter(s => s.pass).length} | ${two ? b.filter(s => s.pass).length : 'none'} | ${all.reduce((n, s) => n + s.asked, 0)} | ${[...new Set(all.flatMap(s => s.own))].join(', ') || 0} | ${s1(mid(a.map(s => s.firstPictureMs)))} | ${s1(mid(b.map(s => s.firstPictureMs)))} | ${s1(mid(a.map(s => s.doneMs)))} | ${s1(mid(b.map(s => s.doneMs)))} | ${mid(l.map(r => r.steps.reduce((n, s) => n + s.calls, 0)))} | $${(l.reduce((n, r) => n + (r.usd ?? 0), 0) / l.length).toFixed(2)} |`);
  }
  out.push('', `${rows.filter(clean).length} of ${rows.length} runs done at the first try, follow-up included, without a needless question or a tool of the agent's own. $${rows.reduce((n, r) => n + (r.usd ?? 0), 0).toFixed(2)} in all.`);
  if (failures) for (const r of rows.filter(r => !clean(r))) out.push(`${r.task} ${r.client}: ` + (r.steps.length < r.expected ? 'stopped; ' : '') + r.steps.map((s, i) => s.pass && !s.asked && !s.own.length ? '' : `step ${i + 1} ${s.pass ? 'passed' : s.ended !== 'success' ? s.ended : 'FAILED ' + JSON.stringify(s.check).slice(0, 260)}${s.asked ? ' asked: ' + s.questions.join(' / ') : ''}${s.own.length ? ' own: ' + s.own.join(', ') : ''}`).filter(Boolean).join('; '));
  return out.join('\n');
}

// ---- the command --------------------------------------------------------------------------------------------------

if (import.meta.main) {
  const args = process.argv.slice(2), KNOWN = { write: 1, play: 1, part: 1, dry: 0, control: 0, set: 1, runs: 1, model: 1, minutes: 1, only: 1, group: 1, usd: 1, table: 1, failures: 0 }, opt = {};
  for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); if (!(k in KNOWN)) { console.error(`unknown: ${args[i]}. Nothing was started.`); process.exit(2); } opt[k] = KNOWN[k] ? args[++i] : true; }
  const tasks = allTasks().filter(t => (opt.only ? opt.only.split(',').includes(t.id) : opt.play || opt.dry || (t.group ?? 'tuned') === (opt.group ?? 'tuned'))), end = Date.now() + Number(opt.minutes ?? 24) * 60000;
  if (opt.dry) {
    const bad = []; const Fn = Object.getPrototypeOf(async function () {}).constructor;
    for (const t of tasks) for (const s of [t, t.then].filter(Boolean)) for (const k of ['stage', 'before', 'check', 'watch', 'reduce', 'reference', 'referenceRest', 'wrong', 'undo']) if (s[k]) { try { new Fn('samples', s[k]); } catch (e) { bad.push(`${t.id}: ${k}: ${e.message}`); } }
    console.log(`${tasks.length} requests, ${tasks.filter(t => t.then).length} with a follow-up`); if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  } else if (opt.table) {
    const names = opt.table.split(','); console.log(table(readRows().filter(r => names.includes(r.set) && (!opt.model || r.model.startsWith(opt.model))), opt.failures));
  } else if (opt.control) {
    let wrong = 0;
    for (const t of tasks.filter(t => !t.older && t.reference)) {
      if (Date.now() > end - 90000) { console.log('time is up before ' + t.id); break; }
      const show = (kind, r) => { for (const [i, s] of r.steps.entries()) { const last = i === r.steps.length - 1, want = !(kind === 'wrong' && last), ok = s.pass === want && s.nothing?.pass !== true && !s.error; if (!ok) wrong++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${t.id} ${kind} ${i + 1}: nothing ${s.nothing?.pass} -> ${s.pass}${ok ? '' : ' ' + JSON.stringify({ nothing: s.nothing?.pass === false ? undefined : s.nothing, check: s.check, error: s.error, value: s.value }).slice(0, 1100)}`); } if (r.cleanupError) { wrong++; console.log(`WRONG ${t.id} cleanup: ${r.cleanupError}`); } append(path.join(root, '.local/bench/request-controls.jsonl'), { at: new Date().toISOString(), task: t.id, kind, taskRev: taskRev(t), ...stamp(), ...r }); };
      const one = async (kind, task, pick) => { try { show(kind, await trial(task, openScript(pick), { probe: true })); } catch (e) { wrong++; console.log(`WRONG ${t.id} ${kind}: ${e.message} ${JSON.stringify(e.steps ?? '').slice(0, 300)}`); if (e instanceof GameGone) process.exit(3); } };
      await one('right', t.then?.reference ? t : { ...t, then: undefined }, s => s.reference);
      if (t.wrong) await one('wrong', { ...t, then: undefined }, s => s.wrong);
      if (t.then?.wrong) await one('wrong', t, (s, task) => s === task ? s.reference : s.wrong);
    }
    console.log(wrong ? `${wrong} WRONG` : 'controls ok'); process.exit(wrong ? 1 : 0);
  } else if (opt.write) {
    const model = opt.model ?? 'claude-opus-5-6', want = Number(opt.runs ?? 1), usd = Number(opt.usd ?? 2), [k, n] = (opt.part ?? '1/1').split('/').map(Number);
    if (!/auteur-sim/.test(process.env.AUTEUR_PIPE ?? '')) { console.error('--write works against a simulator only: start it with tools/bench/with-sim.mjs. Nothing was started.'); process.exit(2); }
    for (let broken = 0, last = ''; ;) {
      const have = Map.groupBy(readRows(writtenFile).filter(r => r.set === opt.write && r.asked_model === model), r => r.task), count = t => have.get(t.id)?.length ?? 0;
      const next = tasks.filter((t, i) => i % n === k - 1 && count(t) < want).sort((a, b) => count(a) - count(b) || (a.id === last) - (b.id === last))[0];
      if (!next) { console.log('every request has its scripts'); break; }
      if (Date.now() > end) { console.log('time is up: the same command goes on from here'); break; }
      const began = stamp(); let r;
      try { r = await trial(next, c => openAgent(c, { model, usd, system: WRITER }), { write: true }); broken = 0; }
      catch (e) { last = next.id; console.log(`${next.id}: NOT COUNTED: ${e.message}`); if (++broken > 2) process.exit(3); continue; }
      append(writtenFile, { at: new Date().toISOString(), set: opt.write, task: next.id, asked_model: model, model: r.steps[0]?.model ?? model, taskRev: taskRev(next), ...began, ...r, usd: r.steps.at(-1)?.usd ?? null });
      console.log(`${next.id} ${r.steps.map(s => `${s.ended === 'success' ? '' : s.ended + ' '}${s.script.length} characters, ${s1(s.doneMs)}, ${s.calls} calls`).join(' | ')} $${r.steps.at(-1)?.usd?.toFixed(2)}`);
    }
    process.exit(0);
  } else if (opt.play) {
    const played = new Set(readRows().filter(r => r.set === opt.play).map(r => r.writtenAs).filter(Boolean)); let broken = 0;
    for (const w of readRows(writtenFile).filter(r => r.set === opt.play && !played.has(r.client) && (!opt.model || r.asked_model === opt.model))) {
      const task = tasks.find(t => t.id === w.task), expected = task?.then ? 2 : 1; if (!task) continue;
      if (Date.now() > end - 75000) { console.log('time is up: the same command goes on from here'); break; }
      const row = { set: opt.play, task: task.id, area: task.area, taskRev: taskRev(task), asked_model: w.asked_model, model: w.model, writtenAs: w.client, writtenOn: { auteurCommit: w.auteurCommit, tree: w.tree }, expected, usd: w.usd }, began = stamp();
      if (w.steps.length < expected || w.steps.some(s => s.ended !== 'success')) {
        append(rowsFile, { at: new Date().toISOString(), ...row, ...began, client: w.client, stream: w.stream, steps: w.steps.map(s => ({ ...s, pass: false, asked: 0, offers: 0, questions: [], own: [] })) });
        console.log(`MISS ${w.task}: the agent did not finish writing`); continue;
      }
      let r; try { r = await trial(task, openWritten(w, REFUSED)); broken = 0; }
      catch (e) { console.log(`${w.task}: NOT COUNTED, the harness or the game failed: ${e.message}`); if (e instanceof GameGone || ++broken > 2) process.exit(3); continue; }
      // The time the agent thought and the time its script took add up to what a user would have waited.
      const steps = r.steps.map((s, i) => { const x = w.steps[i], q = questions(wordsOf(x.answer), s.pass), ms = x.doneMs + s.playMs; return { ...s, asked: q.asked + x.askedByTool, offers: q.offers, questions: q.text, own: ownTools(s.code), calls: x.calls + 1, failed: x.failed, names: x.names, writeMs: x.doneMs, doneMs: ms, firstPictureMs: s.pictures || s.videos.length ? ms : null, usd: (x.usd ?? 0) - (w.steps[i - 1]?.usd ?? 0) }; });
      const full = { at: new Date().toISOString(), ...row, ...began, ...r, stream: w.stream, steps }; append(rowsFile, full);
      console.log(`${clean(full) ? 'ok  ' : 'MISS'} ${task.id} ${steps.map(s => `${s.pass ? 'pass' : 'FAIL'} ${s1(s.playMs)}${s.asked ? ' ASKED' : ''}${s.own.length ? ' OWN ' + s.own : ''}${s.pass ? '' : ' ' + JSON.stringify(s.error ?? s.check).slice(0, 400)}`).join(' | ')}${r.cleanupError ? ' cleanup: ' + r.cleanupError : ''} ${Math.round(r.wallMs / 1000)} s`);
    }
    process.exit(0);
  } else if (opt.set) {
    const model = opt.model ?? 'claude-opus-5-6', want = Number(opt.runs ?? 3), usd = Number(opt.usd ?? 2); let broken = 0;
    for (;;) {
      const have = Map.groupBy(readRows().filter(r => r.set === opt.set && r.asked_model === model), r => r.task), count = t => have.get(t.id)?.length ?? 0;
      const next = tasks.filter(t => count(t) < want).sort((a, b) => count(a) - count(b))[0];
      if (!next) { console.log('every request has its runs'); break; }
      if (Date.now() > end - ((next.maxMin ?? 4) + 1) * 60000) { console.log('time is up: the same command goes on from here'); break; }
      const began = stamp(); let r;
      try { r = await trial(next, c => openAgent(c, { model, usd })); broken = 0; }
      catch (e) { console.log(`${next.id}: NOT COUNTED, the harness or the game failed: ${e.message}`); if (e instanceof GameGone || ++broken > 2) process.exit(3); continue; }
      const steps = r.steps.map((s, i) => { const q = questions(s.answer, s.pass); return { ...s, asked: q.asked + s.askedByTool, offers: q.offers, questions: q.text, own: ownTools(s.code), usd: (s.usd ?? 0) - (r.steps[i - 1]?.usd ?? 0) }; });
      const row = { at: new Date().toISOString(), set: opt.set, task: next.id, area: next.area, taskRev: taskRev(next), asked_model: model, model: steps[0]?.model ?? model, ...began, ...r, expected: next.then ? 2 : 1, steps, usd: r.steps.at(-1)?.usd ?? null };
      append(rowsFile, row);
      console.log(`${clean(row) ? 'ok  ' : 'MISS'} ${next.id} ${steps.map(s => `${s.pass ? 'pass' : 'FAIL'} ${s1(s.doneMs)} ${s.calls} calls${s.asked ? ' ASKED' : ''}${s.own.length ? ' OWN ' + s.own : ''}`).join(' | ')} $${row.usd?.toFixed(2)}${r.cleanupError ? ' cleanup: ' + r.cleanupError : ''} ${Math.round(r.wallMs / 1000)} s`);
    }
    process.exit(0);
  } else { console.error('say --dry, --control, --write, --play, --set or --table <name>'); process.exit(2); }
}
