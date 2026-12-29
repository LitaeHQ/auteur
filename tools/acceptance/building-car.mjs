// The sentence of docs/bench.md, with the player at the wheel: "Make a drivable car out of scaled-down buildings with pink windows."
//   node tools/acceptance/building-car.mjs [--dry] [--out <folder>]
// Builds it with prefab.car, pictures it from four sides by daylight, drives and turns it while it is filmed, compares its
// glass with an untouched copy and removes everything. car-from-buildings.mjs next to it tests the older route, one flat
// piece per side with place.around; this one is about a body that reads as a car. Measurements never decide how it looks:
// a run that measures well ends as pending_visual_review and exits 3, a failed one exits 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncFunction, hasEvidence } from './evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Who is at the wheel, where the car is and which way it points, and where its pieces hang in its own frame: one frame.
const READ = `
const mine = (await me.ref()).handle ?? await me.ref();
const read = async (car, parts) => {
  const [driver, inside, seen, pos, rot, vel, dt, ms, ...at] = await native.batch([['GET_PED_IN_VEHICLE_SEAT', car, -1], ['IS_PED_IN_VEHICLE', me, car, false, false, true],
    ['IS_ENTITY_VISIBLE', car], ['GET_ENTITY_COORDS', car, false], ['GET_ENTITY_ROTATION', car, 2], ['GET_ENTITY_VELOCITY', car, -1], ['GET_FRAME_TIME'], ['GET_GAME_TIMER'], ...parts.map(p => ['GET_ENTITY_COORDS', p, false])]);
  const deg = rot.map(r => r * 180 / Math.PI), frame = { pos, ...spatial.axesFromRotation(deg) };
  return { atWheel: !!driver && (driver.handle ?? driver) === mine && !!inside, rootSeen: !!seen, pos, vel, dt, ms, heading: deg[2], local: at.map(p => spatial.toLocal(frame, p)) };
};`;

export const stages = outDir => [
  { name: 'build it, the player at the wheel', timeoutS: 90, code: `${READ}
const street = [-2548, -3213.3, 8], heading = 265.3, rad = heading * Math.PI / 180;
await state.set('bc.home', await me.pos()); await state.set('bc.clock', await game.clock());
for (let i = 0; ; i++) { try { await me.teleport(street); break; } catch (e) { if (i > 2) throw e; await sleep(2500); } }
await game.setClock(12, 0);
// Nothing else in the picture: a car left standing where this one is made was once seen halfway through it.
await world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0 });
await world.clear({ radius: 120, kinds: ['vehicles', 'peds'] });
const others = (await world.vehicles(15)).length;
const a = await prefab.car({ at: [street[0] - Math.sin(rad) * 8, street[1] + Math.cos(rad) * 8, street[2] - 0.5], heading, windows: 'pink', inside: true, name: 'acceptance-building-car' });
const shell = a.report.parts.filter(p => p.attach && !/^wheel_/.test(p.name)), now = await read(a.root, shell.map(p => a.part(p.name)));
const off = Math.max(...shell.map(p => p.attach.posErrorM ?? 9));
return { pass: others === 0 && a.report.driver?.player === true && now.atWheel && !now.rootSeen && a.report.made === a.report.parts.length && shell.length === 18 && off < 0.05 && Object.values(a.report.windows).every(x => x === 'verified'),
  evidence: { others, state: a.report.state, reason: a.report.reason, windows: a.report.windows, driver: a.report.driver, offM: off, now, models: a.report.parts.map(p => [p.name, p.model]) } };` },
  { name: 'four sides by daylight', timeoutS: 60, code: `
const a = await prefab.get('acceptance-building-car');
for (const [angleDeg, distance, height] of [[35, 6, 1.6], [90, 6, 1.1], [215, 6, 1.7], [325, 5.5, 2.4]]) await shot({ focus: a.root, distance, height, angleDeg, overlay: false, fresh: true, maxWidth: 1600 });
return { pass: true, evidence: 'pictures only: look at them' };` },
  { name: 'drive and turn, filmed, the seat read all along', timeoutS: 90, code: `${READ}
const a = await prefab.get('acceptance-building-car'), car = a.root, parts = Object.entries(a.parts).filter(([n, e]) => e.handle !== car.handle && !/^wheel_/.test(n)).map(([, e]) => e);
let take = null, film = null, follow = null, on = true;
const before = await read(car, parts), rows = [];
const watch = (async () => { while (on) { rows.push(await read(car, parts)); await sleep(150); } })();
try {
  follow = await timeline.start({ duration: 14, tracks: [{ name: 'chase', kind: 'camera', follow: car, aim: car, keys: [{ at: 0, pos: [5, 4.5, 1.9], fov: 50 }, { at: 9, pos: [5, -5.5, 2.2], fov: 50 }] }] });
  take = await capture.start({ maxSeconds: 20, out: ${JSON.stringify(path.join(outDir, 'drive.mp4'))} });
  await me.press({ gas: 0.5 }, { seconds: 2 });
  await me.press({ gas: 0.3, left: 1 }, { seconds: 3 });
  await me.press('handbrake', { seconds: 2 });
} finally {
  on = false; await watch;
  if (take) film = await capture.stop(take, { sheetFrames: 9 });
  if (follow) await follow.stop();
}
const after = await read(car, parts);
const turned = Math.abs(((after.heading - before.heading) % 360 + 540) % 360 - 180);
let path = 0; for (let i = 1; i < rows.length; i++) path += Math.hypot(rows[i].pos[0] - rows[i - 1].pos[0], rows[i].pos[1] - rows[i - 1].pos[1]);
// The game places what hangs on a car after it has moved the car, so in one frame a piece reads where the car was up to a
// frame ago: behind by the speed times the time a frame takes. That much is taken off, along the way the car is going
// and never more than two frames. In a turn a piece far from the middle goes another way than the middle does: its own way
// is the car's plus the rate of turning times its distance; what is left has to be small, and standing still nothing is taken off.
// How fast it turns, radians a second, from the readings before and after.
rows.forEach((r, i) => { const a = rows[Math.max(i - 1, 0)], b = rows[Math.min(i + 1, rows.length - 1)]; r.spin = b.ms > a.ms ? ((b.heading - a.heading + 540) % 360 - 180) * Math.PI / 180 / ((b.ms - a.ms) / 1000) : 0; });
const off = r => r.local.map((p, i) => p.map((v, k) => v - before.local[i][k]));
const left = r => {
  const car = spatial.toLocal({ pos: [0, 0, 0], ...spatial.axesFromRotation([0, 0, r.heading]) }, r.vel);
  return off(r).map((d, i) => {
    const [x, y] = before.local[i], v = [car[0] - r.spin * y, car[1] + r.spin * x, car[2]], speed = Math.hypot(...v);
    const back = speed > 0.5 ? Math.min(Math.max(-d.reduce((n, a, k) => n + a * v[k], 0) / speed, 0), speed * r.dt * 2) : 0;
    return Math.hypot(...d.map((a, k) => a + (speed > 0.5 ? back * v[k] / speed : 0)));
  });
};
const raw = Math.max(...rows.flatMap(r => off(r).map(d => Math.hypot(...d)))), drift = Math.max(...rows.flatMap(left));
// At rest means standing still: a car let go of rolls on, and then a reading trails by a frame as above.
for (let i = 0; i < 12 && await car.speed() > 0.05; i++) await me.press('handbrake', { seconds: 0.5 });
await sleep(300);
const rest = await read(car, parts), atRest = Math.max(...off(rest).map(d => Math.hypot(...d)));
const lagFrames = rows.filter(r => Math.hypot(...r.vel) > 5).map(r => +(Math.hypot(...off(r)[0]) / (Math.hypot(...r.vel) * r.dt)).toFixed(2));
return { pass: before.atWheel && after.atWheel && rows.length > 10 && rows.every(r => r.atWheel && !r.rootSeen) && path > 10 && turned > 45 && parts.length === 18 && drift < 0.1 && atRest < 0.05 && Number(film?.file?.videoFrames) > 1,
  evidence: { parts: parts.length, samples: rows.length, atWheel: rows.filter(r => r.atWheel).length, pathM: path, turnedDeg: turned, driftM: drift, driftBeforeLagM: raw, fastestTurnDegS: Math.max(...rows.map(r => Math.abs(r.spin))) * 180 / Math.PI, driftAtRestM: atRest, lagFrames, restSpeed: Math.hypot(...rest.vel), videoFrames: film?.file?.videoFrames ?? 0 } };` },
  { name: 'an untouched copy keeps its own glass', timeoutS: 45, code: `
const a = await prefab.get('acceptance-building-car'), body = a.part('body_left'), model = (await body.info()).name;
const glass = async e => (await e.materials()).shaders.filter(s => s.role === 'glass' || /alpha|interior/.test(s.name || '') && !/decal/.test(s.name || '')).map(s => (s.textures || []).map(t => t.texObj).join());
const p = await me.pos(), twin = await spawn.model(model, { at: [p[0], p[1], p[2] + 8] });
let plain, pink;
try { await twin.freeze(true); await twin.appearance({ scale: 0.104 }); await sleep(500); plain = await glass(twin); pink = await glass(body); } finally { await twin.delete(); }
return { pass: plain.length > 0 && plain.length === pink.length && plain.every((t, i) => t !== pink[i]), evidence: { model, plain, pink } };` },
];
const CLEAN = `
await world.population(null).catch(() => {});
await cam.release().catch(() => {});
await me.leave().catch(() => {});
const a = await prefab.get('acceptance-building-car').catch(() => null), left = [];
if (a) { const all = [a.root, ...Object.values(a.parts)]; await a.delete({ includeRoot: true }); for (const e of all) if (await e.exists()) left.push(e.handle); }
const clock = await state.get('bc.clock'), home = await state.get('bc.home');
if (clock) await game.setClock(clock.hours, clock.minutes);
if (home) await me.teleport(home).catch(() => {});
await state.delete('bc.clock'); await state.delete('bc.home');
return { pass: left.length === 0, evidence: { left } };`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = process.argv.indexOf('--out');
  const outDir = o > 0 ? path.resolve(process.argv[o + 1]) : path.join(root, '.local/acceptance', 'building-car-' + new Date().toISOString().replace(/[:.]/g, '-'));
  const list = [...stages(outDir), { name: 'remove everything', timeoutS: 60, code: CLEAN }];
  if (process.argv.includes('--dry')) { for (const s of list) new AsyncFunction(s.code); console.log(`parsed ${list.length} stages without the game`); process.exit(0); }
  fs.mkdirSync(outDir, { recursive: true });
  const { LanguageHost } = await import('../../mcp/lang/host.mjs');
  const host = new LanguageHost(), rows = [];
  const run = async s => {
    const r = await host.run(s.code, { timeoutMs: s.timeoutS * 1000 }).catch(e => ({ ok: false, error: e.message }));
    const row = { stage: s.name, pass: r.ok !== false && r.value?.pass === true, error: r.error, evidence: r.value?.evidence, logs: r.logs, pictures: [] };
    for (const [i, im] of (r.images || []).entries()) { const f = `${rows.length + 1}-${i}.${/png/.test(im.mimeType || '') ? 'png' : 'jpg'}`; fs.writeFileSync(path.join(outDir, f), Buffer.from(im.data, 'base64')); row.pictures.push(f); }
    rows.push(row);
    console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${s.name}${row.error ? '  ' + row.error : ''}\n      ${JSON.stringify(row.evidence)}`);
    return row.pass;
  };
  for (const s of list.slice(0, -1)) if (!(await run(s))) break;
  await run(list.at(-1));
  const done = rows.length === list.length && rows.every(r => r.pass) && hasEvidence(outDir, 'drive.mp4');
  const outcome = done ? 'pending_visual_review' : 'failed';
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ outcome, rows }, null, 1));
  console.log(`${outcome}: ${outDir}`);
  process.exit(done ? 3 : 1);
}
