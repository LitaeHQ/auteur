// How long the calls agents use most take in the running game, and what each waits in.
//
//   node tools/bench/call-times.mjs [--out file.json] [--only words] [--runs 3] [--minutes 3]     measures, in one short turn
//   node tools/bench/call-times.mjs --compare before.json after.json [--markdown]                   the two side by side, by time won
//   node tools/bench/call-times.mjs --keep file.json                                                these numbers become the known ones (tools/data/call-times.json)
//   node tools/bench/call-times.mjs --sim                                                           against the simulator: are the cases themselves right
//
// The cases are in tools/lib/call-cases.mjs. Each is run a few times; the median and the slowest are kept, with the requests, the frames
// of the game that went by, the state each answer gave (a quicker call must still say "verified") and the request it was longest in.
import fs from 'node:fs';
import { CASES, SCENE, MAKE } from '../lib/call-cases.mjs';
import { summary, compared, tableOf, slower, kept } from '../lib/call-table.mjs';

const args = process.argv.slice(2), option = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
if (args.includes('--compare')) {
  const [a, b] = args.slice(args.indexOf('--compare') + 1).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
  console.log(tableOf(compared(a, b), args.includes('--markdown'))); process.exit(0);
}
const KNOWN = new URL('../data/call-times.json', import.meta.url), known = fs.existsSync(KNOWN) ? JSON.parse(fs.readFileSync(KNOWN, 'utf8')) : {};
if (args.includes('--keep')) {
  const a = JSON.parse(fs.readFileSync(option('keep'), 'utf8')), where = a.simulator ? 'simulator' : 'game';
  known[where] = { ...known[where], ...kept(a.calls) }; fs.writeFileSync(KNOWN, `{\n${Object.entries(known).map(([w, l]) => ` ${JSON.stringify(w)}: {\n${Object.entries(l).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n }`).join(',\n')}\n}` + '\n'); process.exit(0);
}
process.env.AUTEUR_SPENT = '1';
const out = option('out', 'build/call-times.json'), only = option('only')?.split(','), runs = Number(option('runs', 3)), end = Date.now() + Number(option('minutes', 3)) * 60000;
const sim = args.includes('--sim') ? await (await import('../sim/session.mjs')).startSim() : null;
const { LanguageHost } = await import('../../mcp/lang/host.mjs'), host = new LanguageHost();
const ask = (code, s = 40) => host.run(code, { timeoutMs: s * 1000 }).catch(e => ({ ok: false, error: e.message }));
const hello = await ask('return await game.status()'); if (!hello.ok) { console.error(hello.error); process.exit(3); }
const go = await ask('if (await me.vehicle()) await me.leave(); await me.teleport([-2548, -3208.3]); await me.setHeading(265.3); await game.weather("SUNNY"); await game.clock(12, 0); await world.clear({ radius: 60 }); ' + MAKE, 90);
if (!go.ok) { console.error('the scene could not be made: ' + go.error); await sim?.stop(); process.exit(3); }

const result = { at: new Date().toISOString(), build: hello.value.build, simulator: !!sim, calls: {} };
const save = () => fs.writeFileSync(out, JSON.stringify(result, null, 1));
for (const c of CASES) {
  if (only && !only.some(w => c.call.includes(w))) continue;
  if (Date.now() > end) { result.cut = c.call; console.log('the time is up at ' + c.call); break; }
  const rows = [], t0 = Date.now(); let error = null;
  // A slow one is not repeated for ever: at least twice, then as long as it stays under three seconds together.
  for (let i = 0; i < runs && (i < 2 || Date.now() - t0 < 3000); i++) {
    const r = await ask(`${c.far ? '' : SCENE} const i = ${i}; ${c.before} const f = async () => (await native.batch([["GET_FRAME_COUNT"]]))[0];
const f0 = await f(), t0 = Date.now(); let result, failed = null; try { result = await ${c.run}; } catch (e) { failed = e.message; } const ms = Date.now() - t0, f1 = await f();
if (!failed) { ${c.after} } return { ms, frames: f1 - f0 - 1, state: failed ? "error" : result?.state ?? null, failed, reason: result?.reason ?? null, timings: result?.timings ?? null }`);
    if (!r.ok) { error = r.error; break; }
    const name = c.run.split('(')[0], took = Object.entries(r.took ?? {}).filter(([k]) => k.split('.').pop() === name.split('.').pop()).flatMap(([, l]) => l).filter(x => Math.abs(x.ms - r.value.ms) < 60).at(-1);
    rows.push({ ...r.value, ...(took && { requests: took.requests, in: took.in }) });
  }
  // Every run as it was, to see why one took long or was not verified.
  (result.runs ??= {})[c.call] = rows.map(({ ms, frames, state, reason, timings, in: spent }) => ({ ms, frames, ...(state && { state }), ...(reason && { reason: String(reason).slice(0, 400) }), ...(timings && { timings }), ...(spent && { in: spent }) }));
  result.calls[c.call] = { ...summary(rows), ...(error && { error: String(error).slice(0, 300) }) }; save();
  const s = result.calls[c.call]; console.log(`${c.call.padEnd(22)} ${String(s.ms ?? '-').padStart(6)} ms, slowest ${s.slowest ?? '-'}, ${s.requests ?? '?'} requests, ${s.frames ?? '?'} frames, ${s.states?.join('/') ?? ''} ${s.waitsIn ?? ''}${s.failed ? ' FAILED ' + s.failed : ''}${error ? ' ERROR ' + error.slice(0, 160) : ''}`);
}
await ask('for (const n of ["ct-car", "ct-ped", "ct-box"]) await (await entity(n)).delete().catch(() => {}); await world.population(null).catch(() => {}); return true');
// Much slower than known is a warning and no failure: a busy computer can do that once. Seen twice, it is the call.
const late = slower(known[sim ? 'simulator' : 'game'], result.calls); result.slower = late;
for (const l of late) console.log(`SLOWER  ${l.call}: ${l.why}`);
if (late.length) console.log('Slower than docs/speed.md says. Measure again; when it stays, look at what the call waits in.');
save(); await sim?.stop(); process.exit(args.includes('--strict') && late.length ? 1 : 0);
