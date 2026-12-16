// Roadmap acceptance test: "Make a drivable car out of scaled-down buildings with pink windows."
//   node tools/acceptance/car-from-buildings.mjs [--stage N] [--keep]
// Runs stages 1..N (default 6) against the running game through the same LanguageHost as tools/gta-run.mjs,
// then stage 7 (remove the assembly, restore camera and player) unless --keep. Every stage reports pass/fail with
// evidence; a failing stage stops the later build stages but never skips cleanup. Pictures and measurements go to
// .local/acceptance/<timestamp>/ (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const stageArg = argv.indexOf('--stage');
const upTo = stageArg >= 0 ? Number(argv[stageArg + 1]) : 6;
const keep = argv.includes('--keep');
if (!Number.isInteger(upTo) || !(upTo >= 1 && upTo <= 7)) { console.error('--stage must be 1..7'); process.exit(2); }
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(root, '.local', 'acceptance', stamp);
fs.mkdirSync(outDir, { recursive: true });

// Building pieces with glass, tried in order; the first whose live materials show a glass shader is used.
const CANDIDATES = ['td_resi_wall_windows_a_3', 'ds_13_bglass02'];
const K = 'acc.cfb.'; // state keys shared between the stage scripts

// Each stage is one script body run in the game. It returns { pass, evidence }.
const STAGES = {
  1: { name: 'spawn a car near the player and find building props with windows', timeoutS: 60, code: `
const p = await me.pos(); const h = await me.heading();
await state.set(${JSON.stringify(K)} + 'start', { pos: p, heading: h });
const rad = h * Math.PI / 180, at = [p[0] - Math.sin(rad) * 7, p[1] + Math.cos(rad) * 7, p[2]];
const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at, heading: h });
await car.freeze(true);
await state.set(${JSON.stringify(K)} + 'car', car.handle);
const tried = [];
let chosen = null;
for (const model of ${JSON.stringify(CANDIDATES)}) {
  let probe = null;
  try {
    probe = await spawn.model(model, { at: [at[0], at[1], at[2] + 25] });
    await probe.freeze(true);
    const m = await probe.materials();
    const glass = (m.shaders || []).filter(s => s.role === "glass");
    const box = await spatial.box(probe);
    const row = { model, shaders: (m.shaders || []).length, glass: glass.length, size: box.size, glassTex: glass[0] && glass[0].textures && glass[0].textures[0] ? glass[0].textures[0].texObj : null };
    tried.push(row);
    if (!chosen && glass.length) chosen = row;
  } catch (e) { tried.push({ model, error: String(e.message || e) }); }
  finally { if (probe) await probe.delete().catch(() => {}); }
}
if (chosen) await state.set(${JSON.stringify(K)} + 'model', chosen);
const carBox = await spatial.box(car);
await shot({ focus: car, distance: 9, height: 3, angleDeg: 150 });
return { pass: !!(await car.exists()) && !!chosen, evidence: { car: car.handle, carSize: carBox.size, chosen: chosen && chosen.model, tried } };
` },

  2: { name: 'scale and fit building pieces around the car and attach them', timeoutS: 90, code: `
const car = entity(await state.get(${JSON.stringify(K)} + 'car'));
const model = (await state.get(${JSON.stringify(K)} + 'model')).model;
const p = await car.pos();
const parts = [];
for (let i = 0; i < 5; i++) {
  parts.push(await spawn.model(model, { at: [p[0], p[1], p[2] + 20 + i * 6] }));
  await state.set(${JSON.stringify(K)} + 'parts', parts.map(x => x.handle));
}
const r = await place.around(parts, car, "shell");
await state.set(${JSON.stringify(K)} + 'undo', r.undo);
const faces = Object.fromEntries(Object.entries(r.placed || {}).map(([f, x]) => [f, { state: x.state, scale: x.scale, measured: x.measured }]));
await shot({ focus: car, distance: 9, height: 3, angleDeg: 150 });
const ok = r.ok && Object.keys(faces).length === 5 && Object.values(faces).every(x => x.measured && x.measured.gapM < 0.1 && x.measured.overlapM < 0.1);
return { pass: ok, evidence: { state: r.state, problems: r.problems, faces } };
` },

  3: { name: 'recolour the windows pink, per instance', timeoutS: 90, code: `
const parts = (await state.get(${JSON.stringify(K)} + 'parts')).map(h => entity(h));
const rows = [];
for (const part of parts) {
  try { const s = await part.setMaterial({ shader: "glass", color: "pink" }); rows.push({ handle: part.handle, state: s.state, scope: s.scope, route: s.route, confirmed: s.confirmed }); }
  catch (e) { rows.push({ handle: part.handle, error: String(e.message || e) }); }
}
await state.set(${JSON.stringify(K)} + 'pinked', rows.filter(r => r.state === "verified").map(r => r.handle));
const car = entity(await state.get(${JSON.stringify(K)} + 'car'));
await shot({ focus: car, distance: 8, height: 2.5, angleDeg: 120 });
return { pass: rows.length > 0 && rows.every(r => r.state === "verified" && r.scope === "per_instance"), evidence: rows };
` },

  4: { name: 'check the assembly in shot and in place from several angles', timeoutS: 120, code: `
const car = entity(await state.get(${JSON.stringify(K)} + 'car'));
const parts = (await state.get(${JSON.stringify(K)} + 'parts')).map(h => entity(h));
const relations = [];
for (const part of parts) { const r = await spatial.relation(part, car); relations.push({ handle: part.handle, side: r.side, touching: r.touching, gap: r.gap, overlap: r.overlap, inside: r.inside }); }
const angles = [];
for (const angleDeg of [30, 150, 270]) {
  await cam.lookAt(car, { distance: 9, height: 3, angleDeg });
  const fixed = await intent.correct([
    { name: "car in shot", read: intent.reads.inShot(car), want: true,
      fix: async (got, n) => { await cam.lookAt(car, { distance: 9 + n * 3, height: 3 + n, angleDeg }); } },
    ...parts.map((part, i) => ({ name: "part " + i + " attached to car", read: async () => (await part.attachments()).value?.parent, want: car.handle })),
  ], { budgetMs: 4000, settleMs: 300 });
  const shotRows = await spatial.inShot([car, ...parts]);
  await shot();
  const visible = shotRows.slice(1).filter(r => r.onScreen && r.coverage > 0 && r.occluded !== true).length;
  angles.push({ angleDeg, ok: fixed.ok && visible > 0, visible, wrong: fixed.wrong || fixed.failed, inShot: (shotRows.rows || shotRows).map(r => ({ onScreen: r.onScreen, coverage: r.coverage, occluded: r.occluded })) });
}
await cam.release();
return { pass: angles.every(a => a.ok), evidence: { relations, angles } };
` },

  5: { name: 'drive and turn the car, filmed', timeoutS: 120, code: `
const car = entity(await state.get(${JSON.stringify(K)} + 'car'));
await car.freeze(false);
const guard = await spawn.bodyguard({});
await state.set(${JSON.stringify(K)} + 'driver', guard.handle);
const p0 = await car.pos(), h0 = await car.heading();
await guard.drive(car, { style: "calm" });
await cam.lookAt(car, { distance: 10, height: 3.5, angleDeg: 160 });
let film = null;
try { film = await capture.clip({ seconds: 8, sheetFrames: 9 }); }
catch (e) { log("clip unavailable, sheet instead: " + (e.message || e)); film = await capture.sheet({ frames: 12, everyMs: 600 }); }
const p1 = await car.pos(), h1 = await car.heading(), v = await car.speed();
const moved = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
const turned = Math.abs((((h1 - h0) % 360) + 540) % 360 - 180);
const partsAttached = [];
for (const h of await state.get(${JSON.stringify(K)} + 'parts')) partsAttached.push((await entity(h).attachments()).value?.parent === car.handle);
await cam.release();
return { pass: moved > 10 && turned >= 10 && partsAttached.length === 5 && partsAttached.every(Boolean), evidence: { movedM: moved, turnedDeg: turned, speed: v, partsAttached, film: film && (film.out || film.path || film.file || true) } };
` },

  6: { name: 'a second instance of the building piece keeps its original materials', timeoutS: 60, code: `
const chosen = await state.get(${JSON.stringify(K)} + 'model');
const p = await me.pos();
const other = await spawn.model(chosen.model, { at: [p[0] + 4, p[1] + 4, p[2] + 15] });
await other.freeze(true);
let glassTex = null;
try { const m = await other.materials(); const g = (m.shaders || []).find(s => s.role === "glass"); glassTex = g && g.textures && g.textures[0] ? g.textures[0].texObj : null; }
finally { await other.delete().catch(() => {}); }
const pinkedTex = [];
for (const h of (await state.get(${JSON.stringify(K)} + 'pinked')) || []) { const m = await entity(h).materials(); const g = (m.shaders || []).find(s => s.role === "glass"); pinkedTex.push(g && g.textures && g.textures[0] ? g.textures[0].texObj : null); }
return { pass: glassTex !== null && glassTex === chosen.glassTex && pinkedTex.length === 5 && pinkedTex.every(t => t != null && t !== chosen.glassTex), evidence: { original: chosen.glassTex, secondInstance: glassTex, pinked: pinkedTex } };
` },

  7: { name: 'remove the assembly and restore camera and player', timeoutS: 90, code: `
const K = ${JSON.stringify(K)}; const done = [], errors = [];
const step = async (what, fn) => { try { const r = await fn(); if (r?.ok === false) throw new Error(r.reason || r.state || "failed"); done.push(what); } catch (e) { errors.push(what + ": " + (e.message || e)); } };
await step("camera", () => cam.release());
const undo = await state.get(K + 'undo'); if (undo) await step("place.undo", () => place.undo(undo));
for (const h of (await state.get(K + 'pinked')) || []) await step("restoreMaterials " + h, () => entity(h).restoreMaterials());
const driver = await state.get(K + 'driver'); if (driver) await step("driver", () => entity(driver).delete());
const start = await state.get(K + 'start');
if (start && await me.vehicle()) await step("leave car", () => me.leave());
for (const h of (await state.get(K + 'parts')) || []) await step("part " + h, () => entity(h).delete());
const car = await state.get(K + 'car'); if (car) await step("car", () => entity(car).delete());
if (start) await step("player back", async () => { await me.teleport(start.pos, { exact: true }); await me.setHeading(start.heading); });
for (const k of ['start', 'car', 'model', 'parts', 'undo', 'pinked', 'driver']) await state.delete(K + k);
return { pass: errors.length === 0, evidence: { done, errors } };
` },
};

const host = new LanguageHost();
const results = [];
async function runStage(n) {
  const st = STAGES[n];
  const t0 = Date.now();
  const r = await host.run(st.code, { timeoutMs: st.timeoutS * 1000 }).catch(e => ({ ok: false, error: e.message, logs: [], images: [] }));
  const v = r.ok ? r.value || {} : {};
  const row = { stage: n, name: st.name, pass: !!(r.ok && v.pass), error: r.ok ? undefined : r.error, evidence: v.evidence, logs: r.logs, ms: Date.now() - t0, calls: r.calls, pictures: [] };
  (r.images || []).forEach((im, i) => {
    const file = `stage${n}-${i}.${/png/.test(im.mimeType || '') ? 'png' : 'jpg'}`;
    fs.writeFileSync(path.join(outDir, file), Buffer.from(im.data, 'base64'));
    row.pictures.push(file);
  });
  fs.writeFileSync(path.join(outDir, `stage${n}.json`), JSON.stringify(row, null, 1));
  results.push(row);
  console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${n}. ${st.name}  (${row.ms} ms, ${row.pictures.length} picture(s))${row.error ? '  ' + row.error : ''}`);
  return row.pass;
}

try {
  const last = Math.min(upTo, 6);
  for (let n = 1; n <= last; n++) if (!(await runStage(n))) { console.log(`stage ${n} failed; later build stages skipped`); break; }
} finally {
  if (upTo === 7 || !keep) await runStage(7);
  else console.log('--keep: assembly left in the world. Remove it before starting a new run.');
}
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ upTo, keep, results: results.map(({ logs, ...r }) => r) }, null, 1));
console.log(`report: ${outDir}`);
process.exit(results.every(r => r.pass) ? 0 : 1);
