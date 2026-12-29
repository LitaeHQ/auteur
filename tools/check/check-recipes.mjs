// Does a script that help writes for a request run as it is written? Every request of the lists gets its script from the same function
// help uses, and each is played in the simulator (docs/simulator.md): did it end, did its checks hold, and are all steps in it?
//   node tools/check/check-recipes.mjs [--only words] [--list name] [--every n] [--at-once 4] [--out file.json] [--all] [--again]
// --all: requests of one step too. --again: only those that did not go well in the last run, to look at a repair in seconds. A script that waits for something of the game (a rule) has its wait cut short and goes round once:
// what is shown of a rule is its effect, not that the wait ends. Build once first: addon\build.bat, then tools\sim\build.bat.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';

const here = fileURLToPath(import.meta.url), root = path.join(path.dirname(here), '..', '..');
const arg = (n, or) => { const i = process.argv.indexOf('--' + n); return i < 0 ? or : process.argv[i + 1] ?? true; };

// Somebody, a car and a thing stand near, as they do on a street: "that guy" and "this car" are looked up.
const STAGE = `await spawn.ped("a_m_x_aa_daywear_casual_mixed_mid_00", { at: await me.spot({ ahead: 6, right: 3 }), hold: true }); await spawn.ped("a_f_x_aa_daywear_casual_mixed_mid_00", { at: await me.spot({ ahead: 7, right: 5 }), hold: true }); await spawn.vehicle("bogan", { at: await me.spot({ ahead: 8, right: -6 }), inside: false }); return true;`;
const CLEAN = 'await cam.release().catch(() => {}); if (await me.vehicle()) await me.leave().catch(() => {}); for (const e of await world.find({ limit: 200 })) await e.delete().catch(() => {}); return true;';
const shortened = code => code.replace(/await until\((.+), \{ timeout: 3500000 \}\);/g, 'await until($1, { timeout: 300 }).catch(() => {});').replace(/for \(;;\) \{/g, 'for (let once = 0; once < 1; once++) {').replace(/await sleep\((\d{4,})\)/g, 'await sleep(200)')
  .replace(/n <= \d+; n\+\+/g, 'n <= 2; n++')  // a clock on the screen counts to two
  // A drive across the map takes minutes: here it is enough that it is under way.
  .replace(/timeoutMs: 900000/g, 'timeoutMs: 12000')
  // The simulator has no window to record: a film is only the calls between its start and its end there.
  .replace(/await capture\.start\([^)]*\)/g, '({ clip: "none" })').replace(/await capture\.stop\([^)]*\)/g, '({ path: "none", file: { ok: true } })');

if (process.argv[2] === '--worker') {
  // Whoever is free gets the next script, so that the slow ones do not wait for each other.
  const waiting = [], came = [];
  process.on('message', j => { const f = waiting.shift(); f ? f(j) : came.push(j); });
  const next = () => { process.send({ free: true }); return came.length ? came.shift() : new Promise(f => waiting.push(f)); };
  const files = ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi'];
  const slot = process.env.AUTEUR_SLOT = `recipes-${process.pid}`, base = path.join(root, 'build', 'sim'), dir = path.join(root, 'build', 'sim-' + slot);
  fs.mkdirSync(dir, { recursive: true }); for (const f of files) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  const { startSim } = await import('../sim/session.mjs'), { LanguageHost } = await import('../../mcp/lang/host.mjs');
  let sim = null, host = null;
  const open = async (more = 2) => { try { sim = await startSim(); } catch (e) { if (!more) throw e; return open(more - 1); } host = new LanguageHost(); };  // four that start at once may miss the first try
  try {
    await open();
    for (let i = 0, j; (j = await next()); i++) {
      // A game of its own now and then: what one script leaves behind is not to fail the next.
      if (i && i % 25 === 0) { await sim.stop().catch(() => {}); await open(); }
      await host.run(CLEAN, { timeoutMs: 30000 }).catch(() => {});
      await host.run(STAGE, { timeoutMs: 30000 }).catch(() => {});
      const t = Date.now(), r = await host.run(shortened(j.script), { timeoutMs: 25000, whole: true }).catch(e => ({ ok: false, error: e.message }));
      process.send({ row: { ...j, ms: Date.now() - t, ran: r.ok !== false && !r.error, error: r.error ?? null, checks: r.checks ?? [], value: JSON.stringify(r.value ?? r.result ?? null)?.slice(0, 600) } });
      if (/stopped|took longer|did not answer/.test(r.error ?? '')) { await sim.stop().catch(() => {}); await open(); }
    }
  } finally { await sim?.stop().catch(() => {}); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch { /* left for the next clean-up */ } }
  process.exit(0);
}

const { recipeOf, ready } = await import('../../mcp/knowledge/index.mjs'); await ready();
const { ROUNDS } = await import('./lookup-requests.mjs'), { ASKED } = await import('../../mcp/knowledge/player_asks.mjs'), { MORE } = await import('./more-player-asks.mjs');
const lists = { asked: ASKED, more: MORE, ...ROUNDS }, only = arg('only'), every = +arg('every', 1);
let list = Object.entries(lists).filter(([n]) => !arg('list') || n === String(arg('list'))).flatMap(([n, l]) => l.map(x => [x[0], x[1], n]));
if (!process.argv.includes('--all')) list = list.filter(x => / [>+] /.test(x[1]));
if (only) list = list.filter(x => x[0].toLowerCase().includes(String(only).toLowerCase()));
list = list.filter((_, i) => i % every === 0);
const out = arg('out', path.join(root, 'build', 'recipes.json')), went = r => r.ran && r.checks.every(c => c.ok);
if (process.argv.includes('--again')) { const last = JSON.parse(fs.readFileSync(out, 'utf8')).rows.filter(r => !went(r)).map(r => r.ask); list = list.filter(x => last.includes(x[0])); }
const jobs = [], none = [], rows = [];
for (const [ask, want, from] of list) { const w = recipeOf(ask); if (w) jobs.push({ ask, want, from, script: w.script, calls: w.calls, unsure: w.unsure, open: w.open.length }); else none.push(ask); }
const left = [...jobs];
await Promise.all(Array.from({ length: Math.min(4, +arg('at-once', 4), jobs.length) }, () => new Promise(done => {
  const c = fork(here, ['--worker'], { cwd: root, windowsHide: true });
  c.on('message', m => { if (m.row) rows.push(m.row); else c.send(left.shift() ?? null); });
  c.on('exit', done);
})));
const only1 = r => /the simulator (?:has none|does not)|simulator has no/i.test(r.error ?? '');  // what only the game can show
fs.writeFileSync(out, JSON.stringify({ rows, none }, null, 1));
const ran = rows.filter(r => r.ran), held = ran.filter(went), whole = held.filter(r => !r.open);
console.log(`${list.length} requests: ${jobs.length} scripts, ${none.length} without one, ${jobs.length - rows.length} not played\nran to the end: ${ran.length}\nnot to be shown here, only in the game: ${rows.filter(r => !r.ran && only1(r)).length}\nran, and every check held: ${held.length}\nand no step left open: ${whole.length}`);
for (const r of rows.filter(r => !r.ran)) console.log(`FAILED  ${r.ask}\n        ${String(r.error).split('\n')[0].slice(0, 260)}`);
for (const r of ran.filter(r => !held.includes(r))) console.log(`CHECK   ${r.ask}\n        ${r.checks.filter(c => !c.ok).map(c => `${c.label}: ${JSON.stringify(c.got)}`).join(' | ').slice(0, 320)}`);
