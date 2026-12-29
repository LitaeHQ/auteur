// Whether an agent that meets an error knows what to do next. Runs scripts with a typical mistake in them
// (tools/lib/wrong-scripts.mjs) and every everyday call with wrong values, in the simulator, and judges each answer:
// it works all the same, or the error says what was wrong and has a call behind "Try:" that runs as it is.
//
//   node tools/check/check-errors.mjs [words] [--scripts | --calls] [--parts 4] [--all] [--out file.json]
//   node tools/check/check-errors.mjs --texts [words] [--all]     every error text in the source, judged without a game
//   node tools/check/check-errors.mjs --game      in the running game: what the simulator has no part for
//
// --quick takes two wrong values for each call in place of six. tools/tests/errors.test.mjs keeps all of it so.
// Build first: addon\build.bat, then tools\sim\build.bat. Every part has a simulator of its own, side by side.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), args = process.argv.slice(2);
const take = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args.splice(i, 2)[1]; }, flag = n => { const i = args.indexOf('--' + n); return i >= 0 && !!args.splice(i, 1); };
const part = take('part'), out = take('out'), parts = Number(take('parts', 4)), all = flag('all'), onlyScripts = flag('scripts'), onlyCalls = flag('calls'), onlyTexts = flag('texts'), quick = flag('quick'), inGame = flag('game');
const words = args.join(' ').toLowerCase();

if (onlyTexts) {
  const { texts, judged } = await import('../lib/error-texts.mjs'), list = texts(root).map(judged).filter(t => !words || (t.where + ' ' + t.text).toLowerCase().includes(words)), bad = list.filter(t => t.bad);
  for (const t of all ? list : bad) console.log(`${t.bad ? 'BAD ' : 'good'}  ${t.where}${t.bad ? `: ${t.bad}` : ''}\n      ${t.said}`);
  const by = k => `${list.filter(t => t.of === k && !t.bad).length} of ${list.filter(t => t.of === k).length}`;
  console.log(`\nerror texts with a next step: the language ${by('language')}, the addon ${by('addon')}.`);
  process.exit(bad.length ? 1 : 0);
}
if (inGame) {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs'), { WRONG } = await import('../lib/wrong-scripts.mjs'), { howTo } = await import('../../mcp/lang/mistakes.mjs');
  const host = new LanguageHost(), rows = [], run = async (code, s = 40) => await host.run(code, { timeoutMs: s * 1000 }).catch(e => ({ ok: false, error: e.message, logs: [] }));
  const clear = 'try { await cam.release() } catch {}; try { await me.leave() } catch {}; for (const e of await spawn.recent()) await e.delete().catch(() => {});';
  const own = [{ name: 'a name with other capitals', works: true }, { name: 'position for at' }, { name: 'ped.teleport' }].flatMap(w => WRONG.filter(x => x.name === w.name));
  for (const w of [...WRONG.filter(x => x.inGame), ...own]) {
    const r = await run(w.code), fix = /\bTry: (.+?)(?=  \[line \d|\n|$)/.exec(r.error)?.[1], t = !r.ok && fix ? await run(fix) : null;
    rows.push({ name: w.name, good: r.ok ? !w.inGame : !!t?.ok, said: r.ok ? 'works' : r.error, then: t && (t.ok ? 'runs' : t.error) }); await run(clear);
  }
  for (const key of ['game.resume', 'Vehicle.sirenForTraffic', 'weapons.stats', 'fx.play', 'fx.stop', 'me.shoot', 'Ped.aim', 'Ped.shoot', 'hud.objective', 'Entity.setPicture', 'Entity.restoreMaterials', 'anim.unload', 'Vehicle.lights', 'events.recent']) {
    const code = howTo(key), r = await run(code); // It has to do it too: an answer that says "failed" is not a step forward.
    const no = r.ok && /^(?:failed|refused|unsupported)$/.test(r.value?.state) ? `${r.value.state}: ${r.value.reason ?? ''}` : null;
    rows.push({ name: `what is suggested for ${key}`, good: r.ok && !no, said: code, then: no ?? (r.ok ? 'runs' : r.error) }); await run(clear);
  }
  for (const r of rows) console.log(`${r.good ? 'good' : 'BAD '}  ${r.name}\n      ${r.said}${r.then ? `\n      then: ${r.then}` : ''}`);
  console.log(`\nin the game: ${rows.filter(r => r.good).length} of ${rows.length} good.`);
  if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  process.exit(rows.every(r => r.good) ? 0 : 1);
}
if (part === undefined) {
  const t0 = Date.now(), base = path.join(root, 'build', 'sim'), found = [];
  await Promise.all(Array.from({ length: parts }, async (_, k) => {
    const slot = `errors-${process.pid}-${k + 1}`, dir = path.join(root, 'build', 'sim-' + slot), file = path.join(dir, 'errors.json');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(base, f), path.join(dir, f));
    fs.rmSync(file, { force: true });
    let said = '';
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...(words ? [words] : []), '--part', `${k}/${parts}`, '--out', file, ...(onlyScripts ? ['--scripts'] : []), ...(onlyCalls ? ['--calls'] : []), ...(quick ? ['--quick'] : [])],
      { cwd: root, windowsHide: true, env: { ...process.env, AUTEUR_SILENT: 'on', AUTEUR_SLOT: slot, AUTEUR_PIPE: undefined, AUTEUR_DATA: undefined } });
    for (const s of [child.stdout, child.stderr]) s.on('data', t => { said += t; });
    const code = await new Promise(done => child.on('close', done));
    if (!fs.existsSync(file)) { console.error(`part ${k + 1} ended without a result (exit ${code}): ${said.slice(-1500)}`); process.exitCode = 1; return; }
    found.push(...JSON.parse(fs.readFileSync(file, 'utf8')));
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the simulator has not let go of it yet */ }
  }));
  found.sort((a, b) => a.n - b.n);
  const bad = found.filter(r => r.bad);
  for (const r of all ? found : bad) console.log(`${r.bad ? 'BAD ' : 'good'}  ${r.name}${r.bad ? `: ${r.bad}` : ''}\n      ${r.ok ? 'works' + (r.logs?.length ? ': ' + r.logs.join(' | ') : '') : r.error}${r.tried ? `\n      then: ${r.tried}` : ''}`.slice(0, 1200));
  const count = list => `${list.filter(r => !r.bad).length} of ${list.length}`;
  console.log(`\nscripts: ${count(found.filter(r => r.script))} good; calls with wrong values: ${count(found.filter(r => !r.script))} good (${found.filter(r => r.unseen).length} of them suggest what only the game can show). ${((Date.now() - t0) / 1000).toFixed(0)} s in ${parts} simulators.`);
  if (out) fs.writeFileSync(out, JSON.stringify(found, null, 1));
  process.exit(bad.length ? 1 : process.exitCode ?? 0);
}

const [k, n] = part.split('/').map(Number), { startSim } = await import('../sim/session.mjs'), sim = await startSim();
const { Engine } = await import('../../mcp/lang/engine.mjs'), { WRONG } = await import('../lib/wrong-scripts.mjs');
const { saysWhat } = await import('../../mcp/lang/mistakes.mjs'), engine = new Engine(), results = [], fixed = new Map();
const TRY = /\bTry: (.+?)(?=  \[line \d|\n|$)/;
// As in mcp/lang/worker.mjs: a failure that reaches nobody would end the thread the scripts run in, with all of them.
let lost = null;
process.on('unhandledRejection', e => { if (engine.lateFailure) engine.lateFailure(e); else lost = e.message; });
const jobs = [];
if (!onlyCalls) for (const w of WRONG) if (!w.inGame) jobs.push({ ...w, script: true });
if (!onlyScripts) jobs.push(...await wrongCalls());
// Every call of the everyday language with a value it cannot use. What takes it anyway is not judged here.
// Left out: what says nothing of the game and takes any value. (The simulator plays no sound and records nothing.)
async function wrongCalls() {
  const { API } = await import('../../mcp/lang/api.mjs'), { isCore, callsOf } = await import('../../mcp/lang/areas.mjs');
  const LEFT_OUT = /^(?:log|check|expect|sleep)$/;
  const ON = { Ped: 'const it = await spawn.ped("businessman"); ', Vehicle: 'const it = await spawn.vehicle("sultan", { inside: false }); ', Entity: 'const it = await spawn.vehicle("sultan", { inside: false }); ', Group: 'const it = await spawn.peds("businessman", 2); ' };
  const VALUES = { nothing: [], undefined: [undefined], 'a word': ['zzz nothing of the kind'], 'no number': [NaN], 'a strange option': [{ zzz: 1 }], 'a list': [['zzz']] };
  const names = [...new Set(API.filter(a => isCore(a.name) && !a.dynamic).flatMap(callsOf))].filter(n => !LEFT_OUT.test(n) && !/ /.test(n)), out = [];
  for (const n of names) {
    const [owner, ...rest] = n.split('.'); if (/^[A-Z]/.test(owner) && !(ON[owner] && rest.length === 1)) continue;
    const call = ON[owner] ? 'it.' + rest[0] : n;
    for (const [how, given] of Object.entries(VALUES).slice(0, quick ? 3 : 6).filter(([h]) => !quick || h !== 'undefined')) out.push({ name: `${n} given ${how}`, given, timeoutS: 1.5,
      code: `if (typeof ${call.replace(/\.(\w+)$/, '?.$1').replace(/^it\?\..*/, '""')} === "object") return "no call";\n${ON[owner] ?? ''}\nreturn typeof (await ${call}(${given.map(v => v === undefined ? 'undefined' : typeof v === 'number' ? 'NaN' : JSON.stringify(v)).join(', ')}))` });
  }
  return out;
}
// On a busy computer the simulator may get no time for ten seconds, and a call that met that ends in "Next: call status",
// as it should. That says nothing about the call: it is made again when the simulator answers. If it goes on, it counts.
const AWAY = /Next: (?:call status|run the script again)/;
const answers = async () => { for (const end = Date.now() + 60000; Date.now() < end;) { if (await engine.hello().then(() => true, () => false)) return; await new Promise(r => setTimeout(r, 200)); } };
const run = async (code, limit) => { for (let i = 0; ; i++) { const r = await engine.run(code, limit); if (r.ok || i === 3 || !AWAY.test(r.error)) return r; await answers(); } };
const mine = jobs.map((j, i) => ({ ...j, n: i })).filter(j => !words || j.name.toLowerCase().includes(words)).filter((_, i) => i % n === k);
// Scripts one after the other, in a world cleared between them; the calls only look at what they were given, several at once.
const queue = mine.filter(j => !j.script), one = async j => {
  if (j.script) await run('for (const m of await mission.list()) if (m.state === "playing") await mission.stop(m.name).catch(() => {}); try { await cam.release() } catch {}; try { await me.leave() } catch {}; for (const e of await spawn.recent()) await e.delete().catch(() => {});', { timeoutMs: 20000 });
  const r = await run(j.code, { timeoutMs: (j.timeoutS ?? 25) * 1000 }), row = { n: j.n, name: j.name, script: j.script, ms: r.ms, ok: r.ok, error: r.error, logs: r.logs, value: r.value };
  if (r.ok) row.bad = j.says && !j.says.test(r.logs.join('\n')) ? `it says nothing of ${j.says}` : j.script && r.value === undefined && !r.logs.length ? 'it returned nothing' : undefined;
  else {
    const fix = TRY.exec(r.error)?.[1], line = Number(/\[line (\d+)/.exec(r.error)?.[1] ?? 1);
    if (j.works) row.bad = 'this has one clear meaning and should work';
    else if (!fix) row.bad = 'no next step';
    else if (j.given && !saysWhat(r.error.split(' Try: ')[0], j.given)) row.bad = 'it does not say what was wrong with the value';
    else if (fixed.has(fix)) { row.tried = fixed.get(fix) ?? 'runs'; if (fixed.get(fix)) row.bad = 'what it says to try does not run'; }
    else {
      // As it is; and where it speaks of what the script made, in the place of the line that failed.
      let t = await run(fix, { timeoutMs: 25000 });
      if (!t.ok && /is not defined|before init/.test(t.error)) t = await run([...j.code.split('\n').slice(0, line - 1), fix].join('\n'), { timeoutMs: 25000 });
      const asked = /^return await help\("([^"]+)"\)$/.exec(fix)?.[1];
      if (t.ok && !j.script && asked && !String(t.value).includes(asked.split('.').at(-1))) t = { ok: false, error: `help knows nothing of ${asked}` };
      row.tried = t.ok ? 'runs' : t.error;
      if (!t.ok) row.bad = 'what it says to try does not run';
      if (!j.script) fixed.set(fix, t.ok ? null : t.error);
    }
    if (!row.bad && r.error.split('\n')[0].replace(/  \[line.*/, '').length > 420) row.bad = 'too long to be read';
  }
  await new Promise(r => setTimeout(r, 20));
  if (lost) { row.bad = `it ends the script engine: ${lost}`; lost = null; }
  // What the simulator has no part for, only the game can show: counted apart, with the line to try there.
  if (/does not run/.test(row.bad) && /the simulator|is older than|no description of build 1 |the game has no story loaded yet/.test(row.tried)) { row.bad = undefined; row.unseen = TRY.exec(r.error)[1]; }
  if (!j.script && /The script was stopped after/.test(row.error)) { row.ok = true; row.bad = undefined; }  // it took the value and went to work
  results.push(row);
};
for (const j of mine.filter(j => j.script)) await one(j);
const again = [], alone = () => engine.run('for (const m of await mission.list()) if (m.state === "playing") await mission.stop(m.name).catch(() => {}); try { await cam.release() } catch {}; try { await me.leave() } catch {}; await me.teleport([-3096, -409, 6]).catch(() => {})', { timeoutMs: 9000 });
await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await one(queue.shift()); }));
// They share one player: what failed beside the others gets its one real try alone.
for (const row of results.filter(r => /does not run|does not say|no next step/.test(r.bad)).slice(0, 40)) { again.push(mine.find(j => j.n === row.n)); results.splice(results.indexOf(row), 1); }
fixed.clear();
for (const j of again) { if (!fixed.has(TRY.exec(j.name)?.[1])) await alone(); await one(j); }
fs.writeFileSync(out, JSON.stringify(results));
await sim.stop();
process.exit(0);
