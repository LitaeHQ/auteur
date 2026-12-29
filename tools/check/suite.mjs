// Every check of the game in one run that can be trusted: divided over two games, taken up again after a stop, one report at the end.
//
//   node tools/check/suite.mjs run                 goes on with the run under way, or begins one when there is none
//   node tools/check/suite.mjs run --new           begins a new one
//   node tools/check/suite.mjs run --games 1       one game at a time (default 2: one for pictures, one for the rest)
//   node tools/check/suite.mjs run --only garage,film --times 5    only checks whose name holds one of these words, five times each
//   node tools/check/suite.mjs status | report     how far it is | the report again
//
// A check passes when it returned true AND left the world as it found it: the runner reads the world before and after each one.
// Nothing is tried again. Only a game that was closed from outside in the middle of a check costs that check a second turn, and
// the report says so. A run belongs to one state of the code: it takes a copy of it when it begins, so that files can be edited and
// others can land while it goes on. Only a newly built addon ends it, because the game loads the one that lies here.
//
// Where the games come from: tools/game.ps1, lanes 2 and 3 (AUTEUR_SUITE_LANES="2,3"). Where games are shared, give the command
// that gets one: AUTEUR_SUITE_GAME='<command> --profile {profile} --minutes {minutes} --'; it runs what follows with AUTEUR_PIPE set.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CORE_CHECKS } from '../lib/core-checks.mjs';
import { entriesOf, coverage } from '../lib/coverage.mjs';
import { READ, HOLD, GO, differences, onlyEnding, repairOf, saidOf, profileOf } from '../lib/world-keeper.mjs';
import { freeze } from '../lib/frozen-copy.mjs';
import { planOf, nextChunk, claim, release, readResults, openChunks, verdict, textOf } from '../lib/suite-plan.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), base = path.join(root, 'build', 'suite');
const [cmd = 'status', ...rest] = process.argv.slice(2);
const option = (n, d) => { const i = rest.indexOf('--' + n); return i < 0 ? d : rest.splice(i, 2)[1]; };
const flag = n => { const i = rest.indexOf('--' + n); if (i < 0) return false; rest.splice(i, 1); return true; };
const stop = (code, text) => { console.error(text); process.exit(code); };
const json = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

const { MODULES, MODULE_PROBLEMS } = await import('../../mcp/lang/modules.mjs');
if (MODULE_PROBLEMS.length) stop(2, 'Part of the language did not load, so its checks are missing: ' + MODULE_PROBLEMS.join('; '));
const ALL = [...CORE_CHECKS, ...MODULES.flatMap(m => m.checks.map(c => ({ ...c, name: `${m.name}: ${c.name}`, module: m.name })))].filter(c => !c.in || c.in.includes('game'));
const byName = new Map(ALL.map(c => [c.name, c]));

// What a result is a result of: the language, the checks and the addon, byte for byte.
function codeOf() {
  const h = crypto.createHash('sha256'), add = d => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = d + '/' + e.name;
    if (e.isDirectory()) { if (!/^(data|raw|node_modules)$/.test(e.name)) add(p); } else if (/\.mjs$/.test(e.name)) h.update(p).update(fs.readFileSync(path.join(root, p))); } };
  add('mcp'); add('tools/lib'); h.update(fs.readFileSync(path.join(root, 'addon/build/Auteur.asi')));
  return h.digest('hex').slice(0, 12);
}
const addonOf = at => crypto.createHash('sha256').update(fs.readFileSync(path.join(at, 'addon/build/Auteur.asi'))).digest('hex').slice(0, 12);
const runs = () => (fs.existsSync(base) ? fs.readdirSync(base).filter(d => fs.existsSync(path.join(base, d, 'plan.json'))).sort() : []);
const latest = () => { const r = runs().at(-1); return r ? path.join(base, r) : null; };
const load = dir => { const plan = json(path.join(dir, 'plan.json')); return { dir, plan, ...readResults(path.join(dir, 'results.jsonl')) }; };

if (cmd === 'work') await work(); else if (cmd === 'run') await run(); else if (cmd === 'report' || cmd === 'status') { const d = latest(); if (!d) stop(2, 'No run yet: node tools/check/suite.mjs run'); await report(load(d), cmd === 'report'); }
else stop(2, 'suite.mjs run | status | report');

// ---- One game's share of the work: takes chunks until there are none or its time is up ----------------------------------------
async function work() {
  const dir = path.resolve(option('run')), profile = option('profile', 'state'), until = Date.now() + Number(option('minutes', 12)) * 60000;
  const { plan } = load(dir); if (plan.addon !== addonOf(plan.root)) stop(8, 'The addon was built anew since this run began: begin a new one with --new.');
  const out = path.join(dir, 'results.jsonl'), put = o => fs.appendFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');
  process.env.AUTEUR_SPENT = '1';
  const { LanguageHost } = await import('../../mcp/lang/host.mjs'), host = new LanguageHost();
  const ask = (code, timeoutMs = 60000) => host.run(code, { timeoutMs }).catch(e => ({ ok: false, error: e.message, checks: [], logs: [], images: [] }));
  const closed = r => !r.ok && /game went away|game is (gone|not (reachable|running))|Can't reach the game|No game is running|script engine stopped/.test(r.error ?? '');
  const t0 = Date.now(), hello = await ask('return await game.status()', 20000);
  if (!hello.ok || hello.value.simulator) stop(3, 'No game to check against: ' + (hello.error ?? 'this is the simulator'));
  const held = await ask(HOLD, 90000); if (!held.ok) stop(3, 'The world could not be held still: ' + held.error);
  for (const s of held.value) console.log('note  ' + s);
  let place = null, was = null, unsettled = true; const session = `${process.pid}-${Date.now()}`; put({ session, profile, build: hello.value.build, setupMs: Date.now() - t0 });
  const go = async to => { const r = await ask(GO(to)); if (!r.ok) return r; place = to; const s = await ask(READ); if (s.ok) was = s.value; unsettled = true; return s; };
  for (;;) {
    const { results } = load(dir), chunk = nextChunk(plan.chunks, openChunks(plan.chunks, results), { profile, place }), tried = new Set();
    let mine = chunk; const open = openChunks(plan.chunks, results);
    while (mine && !claim(dir, mine.id)) { tried.add(mine.id); open.delete(mine.id); mine = nextChunk(plan.chunks, open, { profile, place }); }
    if (!mine) { console.log(open.size || tried.size ? 'nothing left that this game can take' : 'every check has been run'); process.exit(0); }
    try {
      if (mine.place !== place) { const g = await go(mine.place); if (!g.ok) { console.log('the place could not be reached: ' + g.error); process.exit(closed(g) ? 4 : 5); } }
      for (const id of mine.checks) {
        if (load(dir).results.has(id)) continue;
        const c = byName.get(id.replace(/ #\d+$/, '')), need = (plan.times[c.name] ?? 4000) + 5000;
        if (Date.now() + need > until) { console.log('the time is up; the rest is for the next turn'); process.exit(10); }
        // The light goes on settling after another hour, weather or place, and that must not be the next picture's trouble.
        if (unsettled && profileOf(c) === 'look') { await ask('return await cam.steady()', 30000); unsettled = false; }
        put({ began: id, session });
        // The limit is there to end a check that hangs. On a busy computer one takes twice as long as alone, and that is no fault of what it checks.
        const limit = Math.max((c.timeoutS ?? 90) * 1000, 60000 + 3 * (plan.times[c.name] ?? 0));
        const t1 = Date.now(), r = await ask(c.code, limit), ms = Date.now() - t1;
        if (closed(r)) { put({ interrupted: id, session, why: r.error }); console.log(`the game ended during: ${id}`); process.exit(4); }
        const na = r.ok && r.value?.notApplicable && r.checks.every(x => x.ok), ok = r.ok && r.value === true && r.checks.every(x => x.ok) && (!c.image || r.images.some(x => x.data));
        unsettled ||= (r.methods ?? []).concat(r.invoked ?? []).some(m => /^game\.(setClock|clock|weather|restore)|^me\.(teleport|goto)|^world\.(look|slowMotion)/.test(m));
        const t2 = Date.now(); let after = await ask(READ);
        if (after.ok && onlyEnding(differences(was, after.value).filter(d => !d.quiet))) after = await ask('await sleep(700); ' + READ);
        if (closed(after)) { put({ interrupted: id, session, why: after.error }); process.exit(4); }
        const diff = after.ok ? differences(was, after.value) : [{ what: 'the world could not be read', was: '', is: after.error }], loud = diff.filter(d => !d.quiet);
        let stuck = null;
        if (diff.length) {
          const fix = repairOf(diff, was, place); const said = fix ? await ask(fix, 150000) : null, again = await ask(READ);
          const still = again.ok ? differences(was, again.value).filter(d => !d.quiet) : [{ what: 'the world could not be read', was: '', is: again.error }];
          if (still.length) stuck = saidOf(still) + (said?.value?.length ? ' | ' + said.value.join(' | ') : '');
        }
        const result = na ? 'n/a' : !ok ? 'fail' : loud.length ? 'leak' : 'pass';
        const why = na ? String(r.value.notApplicable) : !ok ? (r.ok ? (r.value === true ? 'a check or the picture was not so' : `returned ${JSON.stringify(r.value)}`) : r.error) : undefined;
        put({ check: id, name: c.name, code: textOf(c), result, ms, aroundMs: Date.now() - t2, requests: r.calls, session, profile, place, methods: r.methods, invoked: r.invoked, spent: r.spent,
          ...(why && { why: String(why).slice(0, 900) }), ...(loud.length && { left: saidOf(loud) }), ...(stuck && { stuck }), ...(result !== 'pass' && { logs: (r.logs ?? []).join(' | ').slice(0, 4000) }) });
        console.log(`${{ pass: 'pass', fail: 'FAIL', leak: 'LEFT', 'n/a': 'n/a ' }[result]}  ${String(ms).padStart(6)} ms  ${id}${loud.length ? '\n        left behind: ' + saidOf(loud) : ''}${why ? '\n        ' + String(why).slice(0, 400) : ''}`);
        if (stuck) { console.log('        and it could not be put back, so this game is not used any more: ' + stuck); process.exit(6); }
      }
    } finally { release(dir, mine.id); }
  }
}

// ---- The run: games side by side until every check has its result --------------------------------------------------------------
async function run() {
  const fresh = flag('new'), games = Number(option('games', 2)), minutes = Number(option('minutes', 12)), only = option('only')?.split(','), times = Number(option('times', 1));
  if (![1, 2].includes(games) || !(times >= 1 && times <= 20) || rest.length) stop(2, 'suite.mjs run [--new] [--games 1|2] [--minutes 12] [--only words] [--times n]' + (rest.length ? '; not known: ' + rest.join(' ') : ''));
  const code = codeOf(), picked = ALL.filter(c => !only || only.some(w => c.name.includes(w))); if (!picked.length) stop(2, 'No check has such a name.');
  const what = JSON.stringify([only ?? null, times]); let dir = latest(), now = dir && load(dir);
  if (now && !fresh && now.plan.what === what && now.plan.addon === addonOf(root) && verdict(now.plan.chunks, now).open) console.log(`going on with ${path.basename(dir)}${now.plan.code === code ? '' : `, which checks the code as it was then (${now.plan.code}); it is now ${code}, and --new begins a run for that`}`);
  else {
    const took = json(path.join(base, 'times.json'), {}), old = json(path.join(root, 'mcp', 'data', 'verified-1794606036.json'), {}).checks ?? {};
    const t = Object.fromEntries(picked.map(c => [c.name, took[c.name] ?? old[c.name]?.ms ?? 5000]));
    const list = times === 1 ? picked : Array.from({ length: times }, (_, k) => picked.map(c => ({ ...c, name: `${c.name} #${k + 1}` }))).flat();
    // What did not pass the last time it ran, in whichever run that was, and what never ran.
    const last = new Map(); for (const d of runs()) for (const [n, r] of readResults(path.join(base, d, 'results.jsonl')).results) last.set(n.replace(/ #\d+$/, ''), r.result);
    const doubt = new Set(list.map(c => c.name).filter(n => !['pass', 'n/a'].includes(last.get(n.replace(/ #\d+$/, '')))));
    const chunks = planOf(list, { doubt, times: Object.fromEntries(list.map(c => [c.name, t[c.name.replace(/ #\d+$/, '')]])) });
    dir = path.join(base, new Date().toISOString().slice(0, 19).replaceAll(':', '-')); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ code, addon: addonOf(root), root, what, only, repeats: times, head: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).stdout.trim(), at: new Date().toISOString(), times: t, chunks }, null, 1));
    // The copies of earlier runs stay until here, with the pictures their failed checks took.
    for (const d of runs()) if (path.join(base, d) !== dir) fs.rmSync(path.join(base, d, 'code'), { recursive: true, force: true });
    const f = freeze(root, path.join(dir, 'code'));
    console.log(`run ${path.basename(dir)}: ${list.length} checks in ${chunks.length} chunks, of a copy of the code (${f.copied} files, ${f.linked} links)`);
  }
  const template = process.env.AUTEUR_SUITE_GAME, lanes = (process.env.AUTEUR_SUITE_LANES ?? '2,3').split(',');
  const one = (k, profile) => new Promise(done => {
    const self = [path.relative(root, path.join(dir, 'code', 'tools/check/suite.mjs')).replaceAll('\\', '/'), 'work', '--run', path.relative(root, dir).replaceAll('\\', '/'), '--profile', profile, '--minutes', String(minutes)];
    // The turn is a little longer than the work in it, so that the work ends by itself and not in the middle of a check.
    const child = template ? spawn(`${template.replaceAll('{profile}', profile).replaceAll('{minutes}', String(minutes + 2))} node ${self.join(' ')}`, { cwd: root, shell: true, windowsHide: true })
      : spawn('pwsh', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; & tools/game.ps1 start -Lane ${lanes[k]} -Profile ${profile} -Wait; $env:AUTEUR_PIPE = '\\\\.\\pipe\\auteur-${lanes[k]}'; & node ${self.join(' ')}; $c = $LASTEXITCODE; & tools/game.ps1 stop -Lane ${lanes[k]}; exit $c`], { cwd: root, windowsHide: true });
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', t => { fs.appendFileSync(path.join(dir, `game-${k + 1}.log`), t); for (const l of t.split(/\r?\n/)) if (/^(FAIL|LEFT|note|lane|THE GAME|NO GAME)|left behind|could not|ended during/.test(l)) console.log(`${k + 1}| ${l.slice(0, 300)}`); }); }
    child.on('close', c => done(c ?? 1)); child.on('error', e => { console.log(e.message); done(127); });
  });
  const tailOf = k => { try { return fs.readFileSync(path.join(dir, `game-${k + 1}.log`), 'utf8').slice(-600); } catch { return ''; } };
  // A game that did not start, or was closed from outside, is asked for again; several times in a row without one result means that something is wrong.
  await Promise.all(Array.from({ length: games }, async (_, k) => {
    let missed = 0; for (let idle = 0; idle < 4;) {
      const s = load(dir), open = openChunks(s.plan.chunks, s.results); if (!open.size) return;
      const left = s.plan.chunks.filter(c => open.has(c.id)), pictures = left.some(c => c.profile === 'look'), profile = k === 0 && pictures ? 'look' : games === 1 && pictures && !left.some(c => c.profile === 'state') ? 'look' : 'state';
      if (profile === 'state' && !left.some(c => c.profile === 'state')) return;
      const began = s.sessions.length, done = s.results.size, ended = await one(k, profile), now = load(dir);
      if (ended === 8 && now.sessions.length === began && /addon was built anew/.test(tailOf(k))) { console.log(`${k + 1}| the addon was built anew since this run began: --new begins one for it`); return; }
      // No game to be had (somebody plays, or there is no room for one): that says nothing about the checks, so it is waited for, for up to an hour.
      if (now.sessions.length === began) { if (++missed > 60) { console.log(`${k + 1}| no game for an hour`); return; } await new Promise(r => setTimeout(r, 60000)); continue; }
      missed = 0; idle = now.results.size > done ? 0 : idle + 1;
    }
    console.log(`${k + 1}| no result in four turns: look at ${path.join(dir, `game-${k + 1}.log`)}`);
  }));
  const end = load(dir), v = await report(end, true);
  if (v.green) fs.rmSync(path.join(dir, 'code'), { recursive: true, force: true });
  process.exit(v.green ? 0 : v.open ? 3 : 1);
}

// ---- One report ---------------------------------------------------------------------------------------------------------------
async function report(s, full) {
  const v = verdict(s.plan.chunks, s), all = [...s.results.values()], bad = all.filter(x => x.result === 'fail' || x.result === 'leak'), first = s.sessions[0]?.at, last = all.at(-1)?.at;
  const wall = first && last ? Math.round((Date.parse(last) - Date.parse(first)) / 60000) : 0;
  const lines = [`# ${path.basename(s.dir)}: ${v.green ? 'EVERY CHECK PASSED' : v.open ? 'not finished' : 'NOT GREEN'}`, '',
    `${v.checks} checks: ${v.passed} passed, ${v.failed} failed, ${v.leaked} left something behind, ${v.notApplicable} not applicable here, ${v.open} still to run.`,
    `${v.checkS} s in the checks, ${v.aroundS} s around them, ${wall} minutes from the first game to the last result, ${s.sessions.length} games. Code ${s.plan.code} at ${s.plan.head}.`,
    ...(s.interrupted.length ? [`${s.interrupted.length} check(s) ran again because the game was closed under them: ${s.interrupted.map(x => x.interrupted).join(' | ')}`] : []), ''];
  if (bad.length) lines.push('## Not passed', '', ...bad.map(x => `- **${x.check}** (${x.result}, ${x.profile}): ${x.why ?? ''}${x.left ? ` left behind: ${x.left}` : ''}${x.logs ? `\n  - ${x.logs.slice(0, 1500)}` : ''}`), '');
  if (s.plan.repeats > 1) { const by = new Map(); for (const x of all) (by.get(x.name) ?? by.set(x.name, []).get(x.name)).push(x); lines.push('## Each check, over its turns', '', ...[...by].map(([n, l]) => `- ${l.filter(x => x.result === 'pass').length} of ${l.length}, ${Math.min(...l.map(x => x.ms))} to ${Math.max(...l.map(x => x.ms))} ms: ${n}`), ''); }
  else lines.push('## The slowest', '', ...all.toSorted((a, b) => b.ms - a.ms).slice(0, 25).map(x => `- ${(x.ms / 1000).toFixed(1)} s, ${x.requests} requests: ${x.check}`), '');
  const spent = new Map(); for (const x of all) for (const [op, [n, ms]] of Object.entries(x.spent ?? {})) { const at = spent.get(op) ?? [0, 0]; spent.set(op, [at[0] + n, at[1] + ms]); }
  if (spent.size) lines.push('## Where the time went (requests side by side count each)', '', ...[...spent].sort((a, b) => b[1][1] - a[1][1]).slice(0, 20).map(([op, [n, ms]]) => `- ${(ms / 1000).toFixed(0)} s in ${n} times ${op}`), '');
  const na = all.filter(x => x.result === 'n/a'); if (na.length) lines.push('## Not applicable', '', ...na.map(x => `- ${x.check}: ${x.why}`), '');
  // A picture taken in the small game proves little: such a check belongs to the other one.
  const wrong = all.filter(x => x.profile === 'state' && (x.methods ?? []).some(m => /^(shot|capture\.(?!status)|spatial\.inPicture)/.test(m))); if (wrong.length) lines.push('## Took a picture in the state game: give them profile: "look"', '', ...wrong.map(x => `- ${x.check}`), '');
  fs.writeFileSync(path.join(s.dir, 'report.md'), lines.join('\n'));
  if (full && !s.plan.only && !v.open) {
    // The record the rest of the project reads: what passed, on which build, and the time it took.
    const build = s.sessions.find(x => x.build)?.build, file = path.join(root, 'mcp', 'data', `verified-${build}.json`), old = json(file, { checks: {}, notApplicable: {} });
    const checks = Object.fromEntries(all.filter(x => x.result !== 'n/a').map(x => [x.name, { code: x.code, methods: x.methods, invoked: x.invoked, ok: x.result === 'pass', at: x.at, where: 'game', ms: x.ms, requests: x.requests, ...(x.why && { note: x.why.slice(0, 300) }), ...(x.left && { left: x.left }) }]));
    for (const x of na) if (old.checks[x.name]) checks[x.name] = old.checks[x.name];
    const evidence = { format: 2, game_build: build, entries: entriesOf(checks), checks, notApplicable: Object.fromEntries(na.map(x => [x.name, { at: x.at, where: 'game', code: x.code, why: x.why }])) };
    fs.writeFileSync(file, JSON.stringify(evidence, null, 1));
    const c = await coverage(root, evidence.entries, 'game'); fs.appendFileSync(path.join(s.dir, 'report.md'), '\n' + c.text + '\n');
    fs.writeFileSync(path.join(base, 'times.json'), JSON.stringify(Object.fromEntries(all.map(x => [x.name, x.ms])), null, 1));
  }
  console.log(lines.slice(0, full ? 60 : 5).join('\n')); console.log(`report: ${path.relative(root, path.join(s.dir, 'report.md'))}`);
  return v;
}
