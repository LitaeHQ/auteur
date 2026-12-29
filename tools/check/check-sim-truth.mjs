// Does the simulator answer like the game? The same scripts run in both, and the answers are compared: whether it works and
// why not, the shape, the status words, numbers and places within a tolerance, and roughly the time.
//
//   node tools/check/check-sim-truth.mjs [words] [--area people] [--parts 4] [--all] [--natives] [--out file.json]
//       in simulators side by side, against the game's answers in tools/sim/truth/game-answers.json. Needs no game.
//   node tools/check/check-sim-truth.mjs --record [words] [--minutes 3.3] [--again]
//       in the running test game: takes the answers that are not there yet, or whose script changed, and stops in time.
//       It goes on where it was. --again takes them anew.
//       --natives also lists what the scripts used and the simulator ignores; --sim <folder> takes another build of it.
//       --at-least 90: fails when fewer than 90% answer the same (what says that it cannot is not counted).
//       --rerun last.json: only those that did not answer the same in the --out file of an earlier run (never the held-back ones).
//       With --record it takes those again, held-back ones too, and keeps what the game said before beside it: where the game
//       itself does not always answer the same, either of its answers is right.
//       --only checks: the language's own checks that passed in the game; --only scripts: the rest.
//       The held-back scripts (tools/sim/truth/held.json) are counted in a table of their own and never named.
//   node tools/check/check-sim-truth.mjs --owed        how many answers of the game are still missing
//
// Scripts: tools/sim/truth/scripts.mjs. What counts as different: tools/sim/truth/compare.mjs. docs/simulator.md has the results.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { differences, honest, record, sameTime } from '../sim/truth/compare.mjs';
import { isHeld, SCRIPTS } from '../sim/truth/scripts.mjs';
import { doubts, mark, notActedOut } from '../sim/truth/unmodelled.mjs';
import { GO, HOLD } from '../lib/world-keeper.mjs';

const root = path.join(import.meta.dirname, '..', '..'), ANSWERS = path.join(root, 'tools/sim/truth/game-answers.json'), args = process.argv.slice(2);
const take = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args.splice(i, 2)[1]; }, flag = n => { const i = args.indexOf('--' + n); return i >= 0 && !!args.splice(i, 1); };
const minutes = Number(take('minutes', 3.3)), parts = Number(take('parts', 4)), part = take('part'), out = take('out'), area = take('area'), again = flag('again'), recording = flag('record'), owed = flag('owed'), all = flag('all'), natives = flag('natives'), from = take('sim'), least = Number(take('at-least', 0)), only = take('only'), rerun = take('rerun');
const words = args.join(' ').toLowerCase(), raw = path.join(root, 'build', 'sim-truth');
const known = fs.existsSync(ANSWERS) ? JSON.parse(fs.readFileSync(ANSWERS, 'utf8')) : {}, isCheck = s => s.id.startsWith('check: ');
for (const s of SCRIPTS.filter(isCheck)) known[s.id] = { ...record({ ok: true, value: true, logs: [] }, s.ms), sha: s.sha };   // they passed in the game
const last = rerun && new Set(JSON.parse(fs.readFileSync(rerun, 'utf8')).filter(r => /^(different|says it cannot)$/.test(r.verdict) && (recording || !r.held)).map(r => r.id));
const wanted = SCRIPTS.filter(s => (!last || last.has(s.id)) && (!area || s.area === area) && (!words || s.id.toLowerCase().includes(words)) && (!only || isCheck(s) === (only === 'checks')));
const missing = s => known[s.id]?.sha !== s.sha;

// Between two scripts: what one made is gone, the player is on foot at the corner, and sky, hour, view and stars are as at the start.
const TIDY = `await cam.release().catch(() => {}); if (await me.vehicle()) await me.leave().catch(() => {});
await Promise.all((await game.jobs().catch(() => [])).filter(j => j.state === "running" && !/^world:population/.test(j.name)).map(j => game.stopJob(j.name).catch(() => {})));
await Promise.all((await spawn.recent().catch(() => [])).map(e => e.delete().catch(() => {})));
await fx.stop("all", { now: true }).catch(() => {}); await law.clear().catch(() => {}); await me.heal().catch(() => {});
if ((await game.weather()).name !== "SUNNY") await game.weather("SUNNY", { freeze: true }).catch(() => {}); if ((await game.clock()).hours !== 12) await game.setClock(12, 0);
if (await me.distance([-2548, -3208.3, (await me.pos())[2]]) > 1.5) { ${GO('stage').replace(/return \{[^}]*\};\s*$/, '')} } else await me.setHeading(265.3);
return await me.pos()`;

// Each simulator gets about the same waiting: the longest scripts first, each to the one that has the least so far. The times
// are those of the last run (a file every part reads and only the whole run writes), or the game's.
const TIMES = path.join(raw, 'times.json');
function share(list, n) {
  const last = fs.existsSync(TIMES) ? JSON.parse(fs.readFileSync(TIMES, 'utf8')) : {}, ms = s => (last[s.id] ?? known[s.id]?.ms ?? 2000) + 300, bins = Array.from({ length: n }, () => ({ ms: 0, of: [] }));
  for (const s of [...list].sort((a, b) => ms(b) - ms(a) || (a.id < b.id ? -1 : 1))) { const b = bins.reduce((x, y) => y.ms < x.ms ? y : x); b.of.push(s); b.ms += ms(s); }
  return bins.map(b => b.of);
}

if (owed) { console.log(`${wanted.filter(missing).length} of ${wanted.length} scripts have no answer of the game yet`); process.exit(0); }
if (recording || part) {
  const sim = recording ? null : await (await import('../sim/session.mjs')).startSim({ map: !process.env.AUTEUR_SIM_PLAIN }), { LanguageHost } = await import('../../mcp/lang/host.mjs'), host = new LanguageHost(), t0 = Date.now(), end = recording ? t0 + minutes * 60000 : Infinity;
  const run = (code, s) => host.run(code, { timeoutMs: s * 1000, whole: true }).catch(e => ({ ok: false, error: e.message, logs: [] }));
  const status = await run('const s = await game.status(); return s.simulator', 20);
  if (!status.ok || status.value !== !recording) { console.error(status.ok ? 'This is the wrong one of the two: --record needs the game.' : status.error); process.exit(2); }
  const ready = await run(HOLD, 60); if (!ready.ok || ready.value.length) console.log('note  ' + (ready.error ?? ready.value.join('; ')));
  const [k, n] = part ? part.split('/').map(Number) : [0, 1], list = recording ? wanted.filter(s => again || last || missing(s)) : share(wanted, n)[k], got = {};
  await run(TIDY, 40);
  let done = 0;
  const simDir = recording ? null : sim.dir;
  for (const s of list) {
    if (Date.now() + 12000 > end) break;
    const from0 = recording ? 0 : mark(simDir), began = Date.now(), r = await run(s.code, recording ? Math.max(5, Math.min(s.seconds, (end - began) / 1000)) : s.seconds), ms = Date.now() - began;
    // Cut off by the end of the turn and not by itself: left for the next one.
    if (recording && !r.ok && /The script was stopped after/.test(r.error) && ms < s.seconds * 1000 - 500) break;
    if (!r.ok && /game is (?:gone|not (?:reachable|running))|pipe is closed|The game is not/.test(r.error)) { console.log(`stopped at ${s.id}: ${r.error.slice(0, 300)}`); process.exitCode = 3; break; }
    got[s.id] = { sha: s.sha, ...record(r, ms), ...(honest(r) && { honest: true }), ...(!recording && { doubts: doubts(root, simDir, from0) }), raw: JSON.stringify(r.ok ? r.value : r.error)?.slice(0, 1500) }; done++;
    await run(TIDY, 40);
  }
  fs.mkdirSync(raw, { recursive: true });
  if (recording) {
    fs.writeFileSync(path.join(raw, `game-${Date.now()}.json`), JSON.stringify(got, null, 1));   // with the words of the game: stays here
    for (const [id, { raw: _, honest: __, ...a }] of Object.entries(got)) {
      const was = known[id]?.sha === a.sha ? [known[id], ...known[id].also ?? []].map(({ also, ...o }) => o).filter(o => differences(o, a).length) : [];
      known[id] = { ...a, ...(was.length && { also: was.slice(0, 2) }) };
    }
    const ids = new Set(SCRIPTS.map(s => s.id));
    fs.writeFileSync(ANSWERS, '{\n' + Object.keys(known).filter(id => ids.has(id) && !id.startsWith('check: ')).sort().map(id => `${JSON.stringify(id)}: ${JSON.stringify(known[id])}`).join(',\n') + '\n}\n');
    console.log(`${done} answers of the game taken in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${SCRIPTS.filter(missing).length} of ${SCRIPTS.length} are left`);
  } else { fs.writeFileSync(out, JSON.stringify(got)); await sim.stop(); }
  process.exit();
}

const t0 = Date.now(), base = path.resolve(from ?? path.join(root, 'build', 'sim')), got = {}, ignored = new Map();
if (!fs.existsSync(path.join(base, 'auteur-sim.exe'))) { console.error('Run addon\\build.bat then tools\\sim\\build.bat first.'); process.exit(2); }
await Promise.all(Array.from({ length: Math.min(parts, wanted.length) }, async (_, k, n = Math.min(parts, wanted.length)) => {
  const slot = `truth-${process.pid}-${k + 1}`, dir = path.join(root, 'build', 'sim-' + slot), file = path.join(dir, 'truth.json'); let said = '';
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(base, f), path.join(dir, f));
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...(words ? [words] : []), ...(area ? ['--area', area] : []), ...(only ? ['--only', only] : []), ...(rerun ? ['--rerun', rerun] : []), '--part', `${k}/${n}`, '--out', file], { cwd: root, windowsHide: true, env: { ...process.env, AUTEUR_SLOT: slot, AUTEUR_PIPE: undefined, AUTEUR_DATA: undefined } });
  for (const s of [child.stdout, child.stderr]) s.on('data', t => { said += t; });
  const code = await new Promise(done => child.on('close', done));
  if (!fs.existsSync(file)) { console.error(`part ${k + 1} ended without a result (exit ${code}): ${said.slice(-800)}`); process.exitCode = 1; return; }
  if (all && said.trim()) console.log(said.trim());
  Object.assign(got, JSON.parse(fs.readFileSync(file, 'utf8')));
  for (const name of notActedOut(root, dir)) ignored.set(name, (ignored.get(name) ?? 0) + 1);
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch { /* Windows has not let go of it yet */ }
}));
const rows = wanted.filter(s => got[s.id]).map(s => { const g = missing(s) ? null : known[s.id], a = got[s.id], d = g ? [g, ...g.also ?? []].map(x => differences(x, a)).reduce((x, y) => y.length < x.length ? y : x) : []; return { id: s.id, area: s.area, verdict: !g ? 'no answer of the game' : !d.length ? 'same' : a.honest || a.doubts?.about.length || a.doubts?.natives.length ? 'says it cannot' : 'different', differences: d, doubts: a.doubts, time: g ? sameTime(g.ms, a.ms) : null, gameMs: g?.ms, simMs: a.ms, sim: a.raw, answer: a }; });
const byId = new Map(wanted.map(s => [s.id, s])), held = r => isHeld(byId.get(r.id));
for (const r of rows) if (!held(r) && (all || r.verdict === 'different')) {
  console.log(`${r.verdict.padEnd(9)}  ${r.id}  (game ${r.gameMs ?? '-'} ms, simulator ${r.simMs} ms)`);
  for (const d of r.differences.slice(0, 6)) console.log(`      ${d.what} ${d.path}: game ${JSON.stringify(d.game)}, simulator ${JSON.stringify(d.sim)}`.slice(0, 330));
}
fs.mkdirSync(raw, { recursive: true }); fs.writeFileSync(TIMES, JSON.stringify({ ...(fs.existsSync(TIMES) ? JSON.parse(fs.readFileSync(TIMES, 'utf8')) : {}), ...Object.fromEntries(rows.map(r => [r.id, r.simMs])) }));
const judged = rows.filter(r => r.verdict !== 'no answer of the game'), n = (l, v) => l.filter(r => r.verdict === v).length, pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const line = (name, l) => console.log(`${name.padEnd(10)} ${String(l.length).padStart(7)}  ${pct(n(l, 'same'), l.length).padStart(4)}  ${String(n(l, 'says it cannot')).padStart(14)}  ${String(n(l, 'different')).padStart(9)}  ${pct(l.filter(r => r.time).length, l.length).padStart(10)}`);
function table(title, l) {
  if (!l.length) return;
  console.log(`\n${title}\n${'area'.padEnd(10)} scripts  same  says it cannot  different  time alike`);
  for (const a of [...new Set(l.map(r => r.area))].sort()) line(a, l.filter(r => r.area === a));
  line('all', l);
}
table('Everyday scripts', judged.filter(r => !held(r) && !isCheck(r)));
table('Held back: not looked at while repairing', judged.filter(held));
table("The language's own checks", judged.filter(isCheck));
console.log(`${rows.length - judged.length} scripts have no answer of the game yet. ${((Date.now() - t0) / 1000).toFixed(0)} s in ${Math.min(parts, wanted.length)} simulators.`);
const doubted = l => l.filter(r => r.verdict === 'same' && (r.doubts?.about.length || r.doubts?.natives.length)).length;
console.log(`${doubted(judged)} of the ${n(judged, 'same')} that answer the same said too that something of it only the game can show.`);
const able = judged.length - n(judged, 'says it cannot'), share100 = able ? 100 * n(judged, 'same') / able : 0;
if (least && share100 < least) { console.log(`${share100.toFixed(0)}% answer like the game, asked for at least ${least}%`); process.exitCode = 1; }
if (natives) console.log('\naccepted and not acted out: ' + [...ignored].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(', '));
// Of the held-back ones only the verdict is written, so that nobody reads them by accident.
if (out) fs.writeFileSync(out, JSON.stringify(rows.map(r => held(r) ? { id: r.id, area: r.area, verdict: r.verdict, held: true } : r), null, 1));
