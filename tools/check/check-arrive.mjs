// node tools/check/check-arrive.mjs [--seed 1] [--from 1] [--count 300] [--seconds 60] [--only n,n] [--with car|people] [--walk] [--quick] [--out file.jsonl]
// node tools/check/check-arrive.mjs report <file.jsonl> ...
//
// Goes to points drawn by a seed (tools/lib/arrive-targets.mjs) the way an agent does, one me.goto each, and asks
// world.footing, which knows nothing of how the player came there, whether they stand well. A line per visit goes to
// the file, and a run goes on where the file ends, so a long list can be done in parts. Needs the game.
//   --with car      the player drives a car there     --with people   three people come along
//   --walk          where the way out was only felt out with probes, the player walks it, to see that it is one
//   --behind        --count places by name, arrived at behind them
// Whether standing is possible at all there is said beforehand from the map files (tools/lib/arrive-possible.mjs). An
// answer is untrue when it says "verified" and the player does not stand well or not where was asked for (in a room, under
// something, on that storey), when it refuses a place where the map has room to stand, or when it finds no way out and there is one.
//   --quick         only the visits and their time, and the floor under the feet: for how the game's store holds out
import fs from 'node:fs';
import { targets, random } from '../lib/arrive-targets.mjs';
import { impossible } from '../lib/arrive-possible.mjs';

const args = process.argv.slice(2);
const median = l => l.slice().sort((a, b) => a - b)[Math.floor(l.length / 2)];
// Why an answer was not true, or null.
function untrue(r) {
  if (r.error) return r.impossible ? null : 'refused, and the map has room to stand';
  if (r.state === 'verified' && !r.good) return `verified, and ${r.problems.join('; ')}`;
  if (r.state === 'verified' && r.arrive === 'inside' && r.inRoom === false) return 'verified, and not in a room';
  if (r.state === 'verified' && r.arrive === 'inside' && Math.abs(r.at[2] - 1 - r.pos[2]) > 3.5) return `verified, and ${(r.at[2] - 1 - r.pos[2]).toFixed(1)} m from the storey asked for`;
  if (r.state === 'verified' && r.arrive === 'roof' && Math.abs(r.at[2] - 1 - r.pos[2]) > 3.5) return `verified, and ${(r.at[2] - 1 - r.pos[2]).toFixed(1)} m from the height of the roof asked for`;
  if (r.state === 'verified' && r.arrive === 'under' && r.overhead === false) return 'verified, and nothing overhead';
  if (r.state === 'verified' && r.arrive === 'behind' && r.behind === false) return 'verified, and not behind it';
  if (r.good && !r.way && r.footing?.way) return 'no way out, and there is one';
  return null;
}
if (args[0] === 'report') {
  const rows = args.slice(1).flatMap(f => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l))), kinds = [...new Set(rows.map(r => r.kind))];
  for (const k of [...kinds, 'all']) { const l = rows.filter(r => k === 'all' || r.kind === k), ok = l.filter(r => r.good), ms = l.map(r => r.ms); console.log(`${k.padEnd(16)} ${String(ok.length).padStart(3)} of ${String(l.length).padStart(3)}  middle ${(median(ms) / 1000).toFixed(1)} s, mean ${(ms.reduce((a, b) => a + b, 0) / ms.length / 1000).toFixed(1)} s, longest ${(Math.max(...ms) / 1000).toFixed(1)} s`); }
  const judged = rows.filter(r => r.impossible !== undefined);
  if (judged.length) {
    const can = judged.filter(r => !r.impossible), lies = judged.filter(r => untrue(r)), good = l => l.filter(r => r.good).length, pc = (a, b) => `${a} of ${b} (${(100 * a / b).toFixed(1)} %)`;
    console.log(`1. stood well: ${pc(good(judged), judged.length)}\n2. of those where the map has room to stand: ${pc(good(can), can.length)}; stood well where it said there is none: ${good(judged) - good(can)}\n3. answers that were not true: ${lies.length}`);
    for (const r of lies) console.log('   untrue', r.n, r.kind, r.near, '|', untrue(r));
    for (const r of judged.filter(r => r.impossible)) console.log('   not possible', r.n, r.kind, r.near, '|', r.impossible, r.good ? '| but stood well' : '');
    console.log(`stood well, but the answer says it is not the layer or storey asked for: ${judged.filter(r => r.good && (r.warnings || []).some(w => /not inside|not under|another storey/.test(w))).length}`);
  }
  const room = rows.filter(r => r.room); if (room.length) console.log('store: left at least', Math.min(...room.map(r => r.room[0])), 'longest run at least', Math.min(...room.map(r => r.room[1])));
  const by = rows.filter(r => r.footing?.by === 'probes'), wk = rows.filter(r => r.walked); console.log(`way out known to the game's navigation at ${rows.filter(r => r.good && r.footing?.way && !r.footing.by).length}, only felt out with probes at ${by.length}; walked ${wk.filter(r => r.walked.all).length} of ${wk.length} to the end`);
  const ck = rows.filter(r => r.control); console.log(`control, ways the game knows: walked ${ck.filter(r => r.control.all).length} of ${ck.length} to the end`);
  for (const r of wk.filter(r => !r.walked.all)) console.log('  walk stopped', r.n, r.kind, JSON.stringify(r.walked), r.walkError || '');
  const far = rows.filter(r => r.good && r.offM > 25); console.log(`more than 25 m from the point: ${far.length} (${far.map(r => `${r.n}: ${Math.round(r.offM)}`).join(', ')})`);
  for (const r of rows.filter(r => !r.good)) console.log(r.n, r.kind, r.pos.join(','), r.arrive || '', r.near, '|', r.error || r.problems?.join('; '));
  process.exit(0);
}
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
// Places with an entrance and the side of the street on file, by the seed. Behind is: outdoors, away from the
// entrance on the axis through it, and with something solid between the player and the door (at one of three heights: a lobby is open).
async function behindList() {
  const f = JSON.parse(fs.readFileSync(new URL('../../mcp/knowledge/data/facts.json', import.meta.url), 'utf8')), all = (Array.isArray(f) ? f : f.records || Object.values(f).flat()).filter(r => r.kind === 'place' && r.coords && Array.isArray(r.entrance) && Array.isArray(r.streetSide)).sort((a, b) => (a.id < b.id ? -1 : 1)), rnd = random(Number(opt('seed', 1)));
  return Array.from({ length: Number(opt('count', 5)) }, (_, i) => { const p = all[Math.floor(rnd() * all.length)], d = [0, 1].map(k => p.entrance[k] - p.streetSide[k]), m = Math.hypot(...d); return { n: i + 1, kind: 'behind', arrive: 'behind', id: p.id, pos: p.coords, entrance: p.entrance, inward: d.map(v => v / m), near: p.name }; });
}
const seed = Number(opt('seed', 1)), seconds = Number(opt('seconds', 60)), out = opt('out', `build/arrive/visits-${seed}.jsonl`), company = opt('with', ''), quick = args.includes('--quick'), walk = args.includes('--walk'), from = Number(opt('from', 1)), count = Number(opt('count', 300));
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l).n) : []);
const only = opt('only', '').split(',').filter(Boolean).map(Number), behindN = args.includes('--behind') ? count : 0, list = (behindN ? await behindList() : targets(seed)).filter(t => t.n >= from && t.n < from + count && !done.has(t.n) && (!only.length || only.includes(t.n)));
if (!list.length) { console.log('nothing left to do'); process.exit(0); }
for (const t of list) t.impossible = t.kind === 'behind' ? null : impossible(t);
if (args.includes('--list')) { for (const t of list) console.log(JSON.stringify(t)); process.exit(0); }
const { LanguageHost } = await import('../../mcp/lang/host.mjs');
const host = new LanguageHost(), end = Date.now() + seconds * 1000;

const CODE = part => `
  const list = ${JSON.stringify(part)}, out = [], company = ${JSON.stringify(company)}, quick = ${quick}, walk = ${walk};
  let party = [], car = null;
  // The player walks the way by the stick, against whatever really stands there: a wall or a fence the probes missed stops them.
  const along = async path => {
    const p0 = await me.pos(), goals = path.filter((_, i) => i && (i % 4 === 0 || i === path.length - 1)); let k = 0;
    for (const q of goals) {
      let there = false;
      for (let i = 0; i < 7 && !there; i++) {
        const p = await me.pos(), d = Math.hypot(q[0] - p[0], q[1] - p[1]); there = d < 1.1 && Math.abs(p[2] - 1 - q[2]) < 1.5; if (there) break;
        await me.setHeading(Math.atan2(-(q[0] - p[0]), q[1] - p[1]) * 180 / Math.PI); await native.call("_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH").catch(() => {});
        await me.press("forward", { seconds: Math.max(0.25, Math.min(1.2, d / 3)) });
      }
      if (!there) break; k++;
    }
    const p1 = await me.pos(); return { gotM: Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 10) / 10, legs: k, of: goals.length, all: k === goals.length };
  };
  let controls = 0;
  for (const t of list) {
    const row = { ...t }, t0 = Date.now();
    try {
      const r = await me.goto(t.id ? (await facts.query("place", { limit: 5000 })).find(p => p.id === t.id) : t.pos, { ...(t.arrive ? { arrive: t.arrive } : {}), ...(party.length ? { with: party } : {}) });
      Object.assign(row, { ms: Date.now() - t0, at: r.pos, surface: r.surface, offM: r.offM, because: r.insteadBecause, way: r.way && [r.way.to, r.way.lengthM], state: r.state, took: r.timings, warnings: r.warnings, opened: r.opened?.door, layers: r.layers });
      if (t.arrive === "inside") { let i = 0; for (let k = 0; k < 5 && !i; k++) { i = await native.call("GET_INTERIOR_FROM_ENTITY", me); if (!i) await sleep(120); } row.inRoom = !!i; }
      if (t.arrive === "under") { const p = await me.pos(); row.overhead = (await world.raycast([p[0], p[1], p[2] + 1.2], [p[0], p[1], p[2] + 60], { flags: "map,objects", ignore: me })).hit; }
      if (t.arrive === "behind") { const p = await me.pos(), e = t.entrance, u = t.inward; const far = [e[0] - u[0] * 0.5, e[1] - u[1] * 0.5]; row.between = []; for (const h of [1.6, 3.5, 6]) row.between.push((await world.raycast([p[0], p[1], e[2] + h], [...far, e[2] + h], { flags: "map", ignore: me })).hit); row.indoors = !!(await native.call("GET_INTERIOR_FROM_ENTITY", me)); row.behind = !row.indoors && row.between.some(Boolean) && Math.abs((p[0] - e[0]) * u[0] + (p[1] - e[1]) * u[1]) > 3; row.pastM = Math.round((p[0] - e[0]) * u[0] + (p[1] - e[1]) * u[1]); }
      if (car) { const v = await me.vehicle(), at = await car.pos(), x = await me.pos(); row.car = { inside: v?.handle === car.handle, fromM: Math.round(Math.hypot(at[0] - x[0], at[1] - x[1])), row: r.vehicle }; const [up] = await native.batch([{ name: "GET_ENTITY_UPRIGHT_VALUE", args: [car] }]).catch(() => [null]); row.car.up = up?.value ?? up; row.car.wet = await native.call("IS_ENTITY_IN_WATER", car); row.car.speed = await car.speed(); }
      if (party.length) { row.party = []; for (const p of party) { const f = await world.footing(p, { settleS: 0, way: false }); const x = await me.pos(); row.party.push({ good: f.good, problems: f.problems, fromM: Math.round(Math.hypot(f.pos[0] - x[0], f.pos[1] - x[1])) }); } }
      if (car && row.car.inside) { row.good = !row.car.wet && row.car.speed < 3 && row.car.up !== false; row.problems = row.good ? [] : ["the car does not stand well: " + JSON.stringify(row.car)]; }
      else { const f = await world.footing(me, { settleS: quick ? 0 : 1, way: !quick }); row.good = f.good; row.problems = f.problems; row.footing = { floor: f.floor, way: f.way && [f.way.to, f.way.lengthM], by: f.way?.by, jumpDownM: f.way?.jumpDownM, tried: f.way ? undefined : f.tried, blocked: f.blockedSides, headroomM: f.headroomM };
        if (walk && f.good && f.way?.path) row.walked = await along(f.way.path);
        // The same walk where the game itself knows the way: what it says of the walking, not of the place.
        else if (walk && f.good && f.way?.pos && f.way.lengthM < 30 && controls++ < 1) { const w = await world.path(me, f.way.pos).catch(() => null); if (w?.points?.length > 1) row.control = await along(w.points.flatMap((p, i, l) => (i ? [1, 2, 3, 4].map(n => p.map((v, c) => l[i - 1][c] + (v - l[i - 1][c]) * n / 4)) : [p]))); } }
      if (party.length && !row.party.every(p => p.good && p.fromM < 30)) { row.good = false; row.problems.push("somebody of the company does not stand well: " + JSON.stringify(row.party)); }
    } catch (e) { Object.assign(row, { ms: Date.now() - t0, good: false, error: e.message.slice(0, 700) }); }
    row.room = await world.drawnRoom().then(d => [d.left, d.largest, d.ranges]).catch(() => null);
    out.push(row);
    if (/^the game went away|^The game is gone/.test(row.error || '')) break;
  }
  return out;`;
fs.mkdirSync(out.replace(/[\\/][^\\/]*$/, ''), { recursive: true });
let n = 0, good = 0;
while (list.length && Date.now() < end) {
  const part = list.splice(0, 4), r = await host.run(CODE(part), { timeoutMs: 240000, whole: true }).catch(e => ({ ok: false, error: e.message }));
  if (!r.ok) { console.log('the script failed at', part.map(t => t.n).join(), r.error); process.exitCode = 1; if (/not running|gone|ended|pipe/i.test(r.error)) break; continue; }
  const lost = r.value.findIndex(v => /^the game went away|^The game is gone/.test(v.error || ''));
  if (lost >= 0) { console.log('THE GAME ENDED at', JSON.stringify(r.value[lost]).slice(0, 900)); process.exitCode = 1; list.length = 0; r.value.length = lost; }
  for (const v of r.value) { fs.appendFileSync(out, JSON.stringify(v) + '\n'); n++; good += !!v.good; console.log(v.n, v.kind, v.good ? 'good' : 'NOT GOOD', v.ms, 'ms', v.offM ?? '', v.way?.join(' ') ?? '', v.error?.slice(0, 260) || v.problems?.join('; ') || '', JSON.stringify(v.room)); }
}
console.log(`${good} of ${n} good, ${list.length} left to do`);
process.exit(process.exitCode || 0);
