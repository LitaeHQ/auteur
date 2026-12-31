#!/usr/bin/env node
// What stays in the game without an agent: one small program for each running game. It is started by the first call that asks for
// something to stay (client.mjs), lives as long as that game process and ends with it. docs/resident.md says what it keeps and costs.
//
// Only one can be there: it listens on a pipe named after the game process, and Windows gives a name to one program. A script and
// a mission each have a language thread and a connection of their own, named "stay:...", so that one that hangs, eats memory or
// fails takes nobody with it, and what each made is known by its name. A rule (game.every, game.when) runs in the addon and
// costs no thread: it is held there for LEASE_MS at a time, so it ends by itself when this program is gone.
import { spawn } from 'node:child_process';

if (process.argv[2] === '--launch') {  // the step in between: see client.mjs
  spawn(process.execPath, [import.meta.filename], { detached: true, windowsHide: true, stdio: 'ignore', cwd: process.cwd(), env: process.env }).unref();
  process.exit(0);
}
const { createHash } = await import('node:crypto');
const net = await import('node:net');
const { alive, failedStart, lastGame, load, pipeOf, save, take } = await import('./store.mjs');

const KEY = process.env.AUTEUR_STAYS_GAME, PID = parseInt(KEY, 10);
const number = (name, fallback) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);
const THREADS = 6;                                           // scripts and missions at once; rules are free
const HEAP_MB = number('AUTEUR_STAYS_HEAP_MB', 512);         // what one of them may hold in JavaScript
const BUSY = 0.25, BUSY_S = number('AUTEUR_STAYS_BUSY_S', 30);  // this share of one processor core, for so long, is too much
const TRIES = 3, TRIES_MS = 10 * 60000;                      // so many failures within so long: switched off
const LEASE_MS = 120000, TICK_MS = 1000, FOREVER_MS = 20 * 86400000;  // setTimeout takes no more than 24 days
const NO_ADDON_MS = number('AUTEUR_STAYS_NO_ADDON_MS', 300000);
const STOP_KEY = { vk: 8, name: 'Backspace', heldMs: 3000 };
if (!KEY || !(PID > 0)) { process.stderr.write('Started by Auteur itself: see docs/resident.md.\n'); process.exit(2); }
const notStarted = why => { failedStart(KEY, why); process.exit(1); };
const early = e => notStarted(e?.stack?.split('\n').slice(0, 3).join(' ') || String(e));
process.on('uncaughtException', early);

// ---- the pipe: whoever has it is the resident of this game ----
// It is taken before the language is loaded, which takes seconds on a busy computer: questions wait until isReady.
let ready; const isReady = new Promise(r => { ready = r; });
const server = net.createServer(sock => {
  let buf = '';
  sock.setEncoding('utf8'); sock.on('error', () => {});
  sock.on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      let m; try { m = JSON.parse(buf.slice(0, i)); } catch { sock.destroy(); return; }
      buf = buf.slice(i + 1);
      const say = x => { if (!sock.destroyed) sock.write(JSON.stringify({ id: m.id, ...x }) + '\n'); };
      isReady.then(() => answer(m)).then(result => say({ result: result ?? null }), e => say({ error: e.message || String(e) }));
    }
  });
});
server.on('error', e => (e.code === 'EADDRINUSE' ? process.exit(0) : early(e)));  // the name is taken: somebody else was first
await new Promise(r => server.listen(pipeOf(KEY), r));

process.env.AUTEUR_CLIENT = 'stay:resident';
process.env.AUTEUR_STAYS = '';
delete process.env.AUTEUR_AGENT;
const { Bridge } = await import('../bridge.mjs');
const { LanguageHost } = await import('../lang/host.mjs');
const { preferences } = await import('../setup.mjs');
const files = await import('../gamefiles.mjs');

const bridge = new Bridge(), things = new Map();
const wait = ms => new Promise(r => setTimeout(r, ms));
const ask = (op, params, opts) => bridge.request(op, params, opts);
const quietly = async f => { try { return await f(); } catch { return null; } };
const running = t => t.state === 'running' || t.state === 'starting';
const today = () => new Date().toISOString();
const note = text => quietly(() => ask('journal.note', { text: `stays: ${text}` }, { timeout: 5000 }));
const show = text => quietly(() => ask('hud.show', { kind: 'tip', text, seconds: 8 }, { timeout: 5000 }));
// The name a thing has in the game: what it makes is recorded under it. The addon takes letters, digits and - _ . : only.
const clientOf = name => { const plain = name.replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 40); return 'stay:' + (plain === name ? name : `${plain}-${createHash('sha1').update(name).digest('hex').slice(0, 6)}`); };

let instance = null, ending = false, keySeen = 0, silentSince = 0, noticed = 0;

const record = t => ({ name: t.name, kind: t.kind, spec: t.spec, by: t.by, since: t.since, forMs: t.forMs ?? null, undo: t.undo ?? null, again: t.again, why: t.why, player: t.player ?? null, off: t.state === 'off' ? t.error : null, crashes: t.crashes || 0 });
const write = ended => { try { save(KEY, { game: { pid: PID, build: bridge.last?.game_build ?? null }, ended: ended ?? null, things: [...things.values()].filter(t => running(t) || t.state === 'off').map(record) }); } catch (e) { process.stderr.write(`[stays] ${e.message}\n`); } };

// ---- what a thing holds in the game, and taking it back ----
const owned = async t => {
  if (t.kind === 'rule') return { entities: [], jobs: running(t) ? [t.name] : [] };
  const [l, j] = [await ask('ledger.list', { client: t.client }), await ask('job.list', {})];
  return { entities: l.entities ?? [], jobs: j.jobs.filter(x => x.client === t.client && x.state === 'running').map(x => x.name) };
};
async function takeBack(t) {
  const has = await quietly(() => owned(t)), left = [];
  let removed = 0;
  if (!has) return { removed, left: ['the game did not answer, so nothing was taken back'] };
  for (const name of has.jobs) await quietly(() => ask('job.stop', { name, force: true }));
  const done = await Promise.all(has.entities.map(async e => [e, await quietly(() => ask('entity.delete', { entity: e.handle, force: true }))]));
  for (const [e, r] of done) if (r?.value?.deleted) removed++; else left.push(`${e.id}${e.name ? ` "${e.name}"` : ''}: ${r?.reason || 'the game keeps it'}`);
  await quietly(() => ask('blip.remove', { client: t.client }));
  return { removed, left };
}

// ---- one thing: its beginning, its end ----
const hostOf = t => {
  const env = { ...process.env, AUTEUR_CLIENT: t.client, AUTEUR_STAYS: t.name, AUTEUR_MAX_PAUSE_MS: String(FOREVER_MS) };
  const host = new LanguageHost({ env, limits: { maxOldGenerationSizeMb: HEAP_MB } });
  host.onGone = why => { if (t.host === host && running(t) && !t.stopping) void switchOff(t, /memory limit|out of memory/i.test(why) ? `it used more than ${HEAP_MB} MB of memory` : why); };
  return host;
};
const close = t => { const h = t.host; t.host = null; t.usage = null; h?.close(); };
// An end that nobody asked for. off: it did harm, and does not start again by itself, not in this game and not in the next.
async function over(t, state, error) {
  if (!running(t)) return;
  t.state = state; t.ended = Date.now(); if (error) t.error = error;
  close(t); write();
  await note(`"${t.name}" ${state}${error ? `: ${error}` : ''}`);
}
async function switchOff(t, why) {
  if (!running(t)) return;
  await over(t, 'off', why);
  const back = await takeBack(t);
  t.takenBack = back.removed;
  await show(`Auteur switched off "${t.name}": ${why.split('\n')[0].slice(0, 120)}`);
}
async function begin(t) {
  if (t.kind === 'rule') {
    // A rule about the player: they are another ped in the next game, and after a switch of character.
    const me = (await ask('hello', {})).player?.split(':');
    if (t.player && me && me.join() !== t.player.join()) { t.spec = JSON.parse(JSON.stringify(t.spec).replaceAll(`"${t.player[0]}","${t.player[1]}"`, `"${me[0]}","${me[1]}"`)); t.player = me; }
    t.job = await ask('job.start', { ...t.spec, name: t.name, for_ms: LEASE_MS }); return;
  }
  t.host = hostOf(t);
  if (t.kind === 'mission') {
    const r = await t.host.run(`return await mission.play(${JSON.stringify(t.spec.data)}, ${JSON.stringify(t.spec.options ?? {})})`, { timeoutMs: 120000 });
    if (!r.ok) throw new Error(r.error);
    t.first = r.value; t.routine = `mission ${r.value.name}`;
  } else {
    t.routine = 'main';
    await t.host.start('main', t.spec.code, { timeoutMs: t.forMs ? Math.max(1000, t.forMs - (Date.now() - Date.parse(t.since))) : FOREVER_MS, file: t.spec.file, folder: t.spec.folder });
  }
}
async function failed(t, error) {
  t.error = error;
  const now = Date.now();
  t.failures = [...(t.failures || []).filter(x => now - x < TRIES_MS), now];
  if (t.kind !== 'script' || t.failures.length >= TRIES) return await switchOff(t, t.kind === 'script' ? `it failed ${TRIES} times in ${Math.max(1, Math.round((now - t.failures[0]) / 1000))} s. The last time: ${error}` : error);
  // What the try before made is taken back first, or every failure would leave another car.
  close(t); t.state = 'starting';
  await takeBack(t);
  await wait(2000 * 4 ** (t.failures.length - 1));
  if (t.stopping || ending || t.state !== 'starting') return;
  try { await begin(t); t.state = 'running'; } catch (e) { await failed(t, e.message); }
}
const routine = async t => (await t.host.routines()).find(r => r.name === t.routine);

async function keep(q) {
  const name = String(q.name ?? '').trim(), old = things.get(name);
  if (!name || name.length > 60 || /[\x00-\x1f"]/.test(name) || name === 'all' || /^stay:/.test(name)) throw new Error('What stays needs a name of its own: 1 to 60 characters, without quotes, and not "all".');
  if (old && running(old) && !q.replace) throw new Error(`"${name}" stays in the game already (a ${old.kind}, by ${old.by}, since ${old.since.slice(11, 16)} UTC). Take another name, or replace: true, or routines.stop("${name}") first.`);
  const threads = [...things.values()].filter(t => running(t) && t.kind !== 'rule' && t !== old);
  if (q.kind !== 'rule' && threads.length >= THREADS) throw new Error(`${THREADS} scripts and missions stay already, which is the most: ${threads.map(t => `"${t.name}"`).join(', ')}. routines.stop(name) ends one. Rules (game.every, game.when) do not count.`);
  const t = { name, kind: q.kind, spec: q.spec, by: String(q.by || 'an agent').slice(0, 80), since: today(), forMs: q.forMs ?? null, undo: q.undo ?? null, again: q.again !== false, why: q.why, player: q.player ?? null, client: clientOf(name), state: 'starting', crashes: q.crashes || 0 };
  things.set(name, t);  // before anything is waited for: who asks for the same name now is told
  try {
    if (old && running(old)) await stop(old, {});
    else if (q.kind !== 'rule') await takeBack(t);  // what a keeper that was ended from outside left under this name
    await begin(t);
    // A script that is wrong fails at once: then it is told like any other error, and nothing stays.
    let now = null;
    if (t.kind === 'script') for (const at of [150, 350, 1000]) { await wait(at); if (!t.host) throw new Error(t.error || 'it ended at once'); now = await routine(t); if (now.state !== 'running') break; }
    if (now?.state === 'failed') throw new Error(now.result.error);
    if (running(t)) t.state = 'running';
    t.fresh = now;
    write();
    await note(`"${name}" began (${t.kind}, by ${t.by})`);
    if (!q.quiet) await show(`"${name}" stays in the game. Hold ${STOP_KEY.name} for ${STOP_KEY.heldMs / 1000} seconds to end everything that stays.`);
    if (now?.state === 'finished') { t.result = now.result; await over(t, 'finished'); }
    return { name, kind: t.kind, state: t.state, ...(t.first ?? {}), ...(t.result ? { value: t.result.value } : {}), stays: t.forMs ? `for ${Math.round(t.forMs / 1000)} s` : 'as long as this game runs' };
  } catch (e) {
    if (things.get(name) === t) things.delete(name);
    t.state = 'failed'; close(t);
    await takeBack(t); write();
    throw new Error(`"${name}" does not stay: ${e.message}`);
  }
}

async function stop(t, { keep: leave = false } = {}) {
  if (t.stopping) { await t.stopping; return { name: t.name, state: t.state, removed: 0 }; }
  let done; t.stopping = new Promise(r => { done = r; });
  try {
    const was = running(t); let removed = 0; const left = [];
    if (was && t.kind === 'rule') await quietly(() => ask('job.stop', { name: t.name }));
    if (was && t.host && !leave) {
      if (t.kind === 'mission') removed += (await quietly(() => t.host.run(`return await mission.stop(${JSON.stringify(t.first?.name ?? t.name)})`, { timeoutMs: 40000 })))?.value?.removed ?? 0;
      else await quietly(() => t.host.stop('main'));
      if (t.undo) { const r = await quietly(() => t.host.run(t.undo, { timeoutMs: 20000, folder: t.spec.folder })); if (!r?.ok) left.push(`its undo failed: ${r?.error ?? 'it did not answer'}`); }
    }
    if (!leave && t.kind !== 'rule') { const b = await takeBack(t); removed += b.removed; left.push(...b.left); }
    close(t);
    if (was) { t.state = 'stopped'; t.ended = Date.now(); await note(`"${t.name}" stopped`); }
    else if (t.state === 'off') t.state = 'stopped';  // looked at and dismissed
    write();
    return { name: t.name, state: t.state, removed, ...(left.length ? { left } : {}), ...(leave ? { kept: 'what it made stays in the world' } : {}) };
  } finally { t.stopping = null; done(); }
}
const stopAll = async opts => await Promise.all([...things.values()].filter(t => running(t) || t.state === 'off').map(t => stop(t, opts)));

// Started anew from what is on file: a thing of this game that ended or lost its keeper, or one of the game before.
async function again(names, by) {
  const last = lastGame(KEY), from = new Map();
  for (const x of last?.things ?? []) from.set(x.name, { ...x, old: true });
  for (const x of before) from.set(x.name, x);
  for (const t of things.values()) if (!running(t)) from.set(t.name, record(t));
  const want = names?.length ? names : [...from.keys()], out = [];
  for (const name of want) {
    const x = from.get(name);
    if (!x) { out.push({ name, state: 'failed', error: `nothing called "${name}" is on file. There is: ${[...from.keys()].join(', ') || 'nothing'}` }); continue; }
    if (x.old && x.again === false) { out.push({ name, state: 'failed', error: x.why || 'it is about something of a game that is gone' }); continue; }
    try { out.push(await keep({ ...x, by: by || x.by, quiet: true })); before = before.filter(b => b.name !== name); }
    catch (e) { out.push({ name, state: 'failed', error: e.message }); }
  }
  return out;
}

// ---- what is told ----
async function row(t) {
  const out = { name: t.name, kind: t.kind, state: t.state, by: t.by, since: t.since, seconds: Math.round(((t.ended || Date.now()) - Date.parse(t.since)) / 1000) };
  if (t.forMs && running(t)) out.leftS = Math.max(0, Math.round((Date.parse(t.since) + t.forMs - Date.now()) / 1000));
  if (t.error) out.error = t.error;
  if (t.failures?.length && running(t)) out.failures = t.failures.length;
  if (t.kind === 'rule') { if (t.job?.fires !== undefined) out.fires = t.job.fires; out.ticks = t.job?.ticks; if (running(t)) out.owns = { jobs: [t.name] }; return out; }
  if (t.host && running(t)) {
    const [r, m] = await Promise.all([quietly(() => routine(t)), t.kind === 'mission' ? quietly(() => t.host.run('return (await mission.list())[0]', { timeoutMs: 8000 })) : null]);
    if (r) { t.last = { logs: r.logs, checks: r.checks }; }
    if (m?.value) out.mission = { state: m.value.state, stage: m.value.stage, objective: m.value.objective, tries: m.value.tries };
    if (t.usage) out.uses = t.usage;
  }
  const has = await quietly(() => owned(t));
  if (has) {
    const kinds = {}; for (const e of has.entities) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
    out.owns = { ...kinds, ...(has.jobs.length ? { jobs: has.jobs } : {}), ...(has.entities.length ? { entities: has.entities.slice(0, 12).map(e => e.name || e.id) } : {}) };
  }
  if (t.last?.logs?.length) out.logs = t.last.logs;
  if (t.last?.checks?.length) out.checks = t.last.checks;
  if (t.result) out.result = t.result;
  if (t.again === false && t.why) out.nextGame = t.why;
  return out;
}
const info = () => ({ pid: process.pid, game: PID, memoryMB: Math.round(process.memoryUsage().rss / 1048576), limits: { threads: THREADS, heapMB: HEAP_MB, busy: BUSY, busyS: BUSY_S, tries: TRIES }, stopKey: STOP_KEY });

async function answer(m) {
  const named = () => { const t = things.get(m.name); if (!t) throw new Error(`Nothing called "${m.name}" stays in this game. There is: ${[...things.keys()].join(', ') || 'nothing'}.`); return t; };
  switch (m.cmd) {
    case 'keep': return await keep(m.thing);
    case 'list': return [...await Promise.all([...things.values()].map(row)), ...before.map(x => ({ name: x.name, kind: x.kind, state: 'lost', by: x.by, since: x.since }))];
    case 'info': return info();
    case 'stop': {
      const lost = before.find(x => x.name === m.name);
      if (lost && !things.has(m.name)) { before = before.filter(x => x !== lost); const r = await takeBack({ ...lost, client: clientOf(lost.name) }); write(); return { name: m.name, state: 'stopped', ...r }; }
      return await stop(named(), m);
    }
    case 'stopAll': before = []; return await stopAll(m);
    case 'again': return await again(m.names, m.by);
    // A question to the language of one thing: how its mission stands, the answer to a choice.
    case 'run': { const t = named(); if (!t.host) throw new Error(`"${t.name}" has ended (${t.state}${t.error ? `: ${t.error}` : ''}).`); const r = await t.host.run(m.code, { timeoutMs: m.timeoutMs ?? 60000, whole: true }); if (!r.ok) throw new Error(r.error); return r.value; }
    default: throw new Error(`the resident does not know "${m.cmd}" (another version of Auteur started it; it goes with the game)`);
  }
}

// ---- once a second ----
async function rules() {
  const h = bridge.hello;
  const r = await ask('job.list', { mine: true, renew_ms: LEASE_MS }, { timeout: 15000 });
  if (bridge.hello && instance !== bridge.hello.instance) {
    // The first look, or the plugins were loaded again and the addon forgot its jobs.
    instance = bridge.hello.instance; keySeen = 0;
    await ask('job.start', { name: 'stay:key', steps: [], every: 100, for_ms: LEASE_MS, when: { conds: [{ key: STOP_KEY.vk, held: true }], times: 0, held_ms: STOP_KEY.heldMs, cooldown_ms: 1000 } });
    if (h) for (const t of things.values()) if (t.kind === 'rule' && t.state === 'running' && !r.jobs.some(j => j.name === t.name)) await begin(t).catch(e => switchOff(t, e.message));
    return;
  }
  const said = bridge.notices.at(-1)?.seq ?? 0, switched = bridge.notices.some(n => n.seq > noticed && n.kind === 'player'); noticed = said;
  if (switched) for (const t of things.values()) if (t.kind === 'rule' && t.player && t.state === 'running') { await ask('job.stop', { name: t.name }); await begin(t).catch(e => switchOff(t, e.message)); }
  if (switched) return;
  const jobs = new Map(r.jobs.map(j => [j.name, j])), key = jobs.get('stay:key');
  if (!key || key.state !== 'running') instance = null;  // somebody stopped it: set again at the next look
  else if (key.fires > keySeen) { keySeen = key.fires; const n = (await stopAll({})).length; await note(`the player held ${STOP_KEY.name}: ${n} ended`); await show(n ? `Auteur ended everything that stayed: ${n}.` : 'Nothing of Auteur stays in the game.'); }
  for (const t of things.values()) {
    if (t.kind !== 'rule' || t.state !== 'running') continue;
    const j = jobs.get(t.name); if (!j) continue;
    t.job = j;
    if (t.forMs && Date.now() - Date.parse(t.since) > t.forMs) { await ask('job.stop', { name: t.name }); await over(t, 'finished'); }
    else if (j.state === 'failed') await switchOff(t, j.error || 'its calls failed');
    else if (j.state !== 'running') await over(t, j.state === 'stopped' ? 'stopped' : 'finished');
  }
}
// Each thread is looked at by itself, so that one that hangs keeps nobody waiting: not the others, and not the player's key.
const once = (t, flag, f) => { if (t[flag]) return; t[flag] = true; f(t).catch(() => {}).finally(() => { t[flag] = false; }); };
async function look(t) {
  let r; try { r = await routine(t); } catch (e) { return /never gave control back/.test(e.message) ? await switchOff(t, 'it never gave control back (a loop without an await)') : undefined; }
  if (!r || r.state === 'running' || t.state !== 'running') return;
  t.last = { logs: r.logs, checks: r.checks }; t.result = r.result;
  if (r.state === 'finished') { const broken = t.kind === 'mission' && r.result?.value?.state === 'broken'; return broken ? await switchOff(t, r.result.value.error || 'the mission broke') : await over(t, 'finished'); }
  if (t.forMs && Date.now() - Date.parse(t.since) >= t.forMs - 1000) return await over(t, 'finished');
  // The pipe went away under it, because the plugins were loaded again: that is no failure of the script.
  const lost = await quietly(() => t.host.ask('lost', {}, 5000));
  if (lost && Date.now() - lost.at < 30000 && alive(PID)) { t.failures = []; t.error = 'the connection to the game was lost, so it was started anew'; close(t); await wait(1500); await takeBack(t); try { return await begin(t); } catch { /* counted below */ } }
  await failed(t, r.result?.error || 'it failed');
}
// Processor time and memory of a thread, over the last few seconds.
async function meter(t) {
  const w = t.host?.worker; if (!w) return;
  const now = w.cpuUsage ? await quietly(() => w.cpuUsage()) : null, heap = w.getHeapStatistics ? await quietly(() => w.getHeapStatistics()) : null, loop = w.performance.eventLoopUtilization();
  const sent = await quietly(() => t.host?.ask('requests', {}, 20000));
  const was = t.meter, at = Date.now(), seconds = (at - (was?.at ?? at)) / 1000; t.meter = { w, now, loop, sent, at };
  if (was?.w !== w || !running(t) || seconds < 1) { t.busyS = 0; return; }  // its first look: starting costs a second of work
  const share = now && was.now ? (now.user + now.system - was.now.user - was.now.system) / 1e6 / seconds : w.performance.eventLoopUtilization(loop, was.loop).utilization;
  t.usage = { processorPct: Math.round(share * 1000) / 10, ...(heap ? { memoryMB: Math.round((heap.total_physical_size + heap.external_memory) / 1048576) } : {}), ...(sent !== null && was.sent !== null ? { requestsPerS: Math.round((sent - was.sent) / seconds * 10) / 10 } : {}) };
  t.busyS = share > BUSY ? (t.busyS || 0) + seconds : 0;
  if (t.busyS >= BUSY_S) await switchOff(t, `it used ${Math.round(share * 100)}% of a processor core for ${Math.round(t.busyS)} s`);
}

// ---- the end of the game ----
const WAITING = new Set(['until', 'wait', 'hud.ask', 'journal.note', 'job.list']);
async function gameOver(why) {
  if (ending) return; ending = true;
  const h = bridge.last ?? {}, native = files.insideNative(h);
  await wait(1200);  // the launcher writes its crash log after the end
  const crash = files.crashes().filter(c => c.pid === PID && Date.now() - c.atMs < 600000).pop(), crashed = !!(crash || native);
  for (const t of things.values()) {
    if (!running(t)) continue;
    // What was under way at that moment: a request of a thread that had no answer, or a rule with the native the game stopped in.
    const lost = t.host ? await quietly(() => t.host.ask('lost', {}, 3000)) : null;
    const open = (lost?.inFlight ?? []).filter(op => !WAITING.has(op)), native_ = native && t.kind === 'rule' && JSON.stringify(t.spec).toUpperCase().includes(`"${native.toUpperCase()}"`);
    if (!crashed) continue;
    t.crashes++;
    if (open.length || native_ || t.crashes >= 2) { t.state = 'off'; t.error = `the game crashed ${open.length ? `while ${[...new Set(open)].join(', ')} of it was under way` : native_ ? `inside ${native}, which it calls` : `while it ran, ${t.crashes} times`}${crash ? ` (${crash.what})` : ''}`; }
  }
  write({ at: today(), crashed, why, ...(crash ? { what: crash.what } : {}) });
  process.exit(0);
}

async function loop() {
  for (let n = 1; !ending; n++) {
    await wait(TICK_MS);
    if (!alive(PID)) return await gameOver('the game ended');
    try {
      if (!bridge.connected()) await bridge.connect();
      if (bridge.hello.pid !== PID) return await gameOver('another game answers now');
      await rules();
      silentSince = 0;
    } catch {
      silentSince ||= Date.now();
      if (!alive(PID)) return await gameOver('the game ended');
      if (Date.now() - silentSince > NO_ADDON_MS && !bridge.connected() && bridge.absent) return await gameOver('Auteur is not in the game any more');
    }
    for (const t of things.values()) {
      if (!t.host || t.state !== 'running') continue;
      if (n % 2 === 0) once(t, 'looking', look);
      if (n % 5 === 0) once(t, 'metering', meter);
    }
  }
}

// ---- at work ----
let before = load(KEY)?.things ?? [];  // of a resident of this same game that was ended from outside
const ownFile = !!load(KEY);
process.off('uncaughtException', early);
process.on('unhandledRejection', () => {});
try {
  await bridge.connect();
  if (bridge.hello.pid !== PID) notStarted(`${process.env.AUTEUR_PIPE} is answered by another game (process ${bridge.hello.pid}, not ${PID})`);
  await rules();
  // The player's yes for every game: what stayed in the last one begins again, and that is shown.
  const last = !ownFile && preferences().stays === 'every game' ? lastGame(KEY) : null, taken = last && take(last.key);
  ready();
  if (taken) {
    const back = [];
    for (const x of taken.things) if (x.again !== false && !x.off) await keep({ ...x, quiet: true }).then(() => back.push(x.name), e => note(`"${x.name}" did not begin again: ${e.message}`));
    if (back.length) await show(`Auteur began again: ${back.join(', ')}. Hold ${STOP_KEY.name} for ${STOP_KEY.heldMs / 1000} seconds to end it.`);
  }
} catch { ready(); }
await loop();
