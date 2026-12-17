// Roadmap acceptance test: "Make a drivable car out of scaled-down buildings with pink windows."
//   node tools/acceptance/car-from-buildings.mjs [--stage N] [--keep | --dry]
// A successful mechanical run still needs visual review; it does not exit zero.
// Runs stages 1..N (default 6) against the running game through the same LanguageHost as tools/gta-run.mjs,
// then stage 7 (remove the assembly, restore camera and player) unless --keep. Every stage reports pass/fail with
// evidence; a failing stage stops the later build stages but never skips cleanup. Pictures and measurements go to
// .local/acceptance/<timestamp>/ (git-ignored).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncFunction, acceptanceOutcome, hasEvidence } from './evidence.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Building pieces with glass, tried in order; the first whose live materials show a glass shader is used.
// The shell's scale can only be confirmed for a piece standing on its origin (top at least 0.2 m up, see
// measureScale in addon/src/engine/prefab.cpp), so framed building fronts come first. On build 1794606036
// td_resi_wall_windows_a_3 shows no glass shader, and ds_13_bglass02 is a bare pane hanging below its origin
// (scale unconfirmable, and uniform scaling leaves a 0.3 m strip per face): both stay only as last resorts.
const CANDIDATES = ['prop_am_shopfront_01b', 'mint_wall_glass_01a_4m2_2m6', 'td_resi_wall_windows_a_3', 'ds_13_bglass02'];
const SHELL_FACES = ['front', 'back', 'left', 'right', 'top'];
// entity.attachments reports a ledger ID for a tracked parent, a raw handle otherwise.
// Await entity(...) in the stage so stale references and name aliases cannot count as a match.
const ATTACHED_TO_CAR = `
const attachedToCar = async part => {
  const r = await part.attachments();
  const ref = r?.value?.parent;
  if (r?.ok === false || r?.value?.attached !== true || typeof ref !== "string" || !ref) return false;
  try {
    const parent = await entity(ref);
    return parent.handle === car.handle && (ref === parent.handle || ref === parent.id);
  } catch { return false; }
};`;
// Each stage is one script body run in the game. It returns { pass, evidence }.
export function buildingCarStages(outDir, K) {
  return {
  1: { name: 'spawn a car near the player and find building props with windows', timeoutS: 60, code: `
const p = await me.pos(); const h = await me.heading();
const rad = h * Math.PI / 180, at = [p[0] - Math.sin(rad) * 7, p[1] + Math.cos(rad) * 7, p[2]];
const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at, heading: h });
await state.set(${JSON.stringify(K)} + 'car', car.handle);
await car.freeze(true);
const tried = [];
let chosen = null;
for (const model of ${JSON.stringify(CANDIDATES)}) {
  let probe = null;
  try {
    probe = await spawn.model(model, { at: [at[0], at[1], at[2] + 25] });
    await state.set(${JSON.stringify(K)} + 'probes', [...(await state.get(${JSON.stringify(K)} + 'probes') || []), probe.handle]);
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
const order = ${JSON.stringify(SHELL_FACES)};
const r = await place.around(parts, car, order);
const faces = Object.fromEntries(order.map((f, i) => {
  const x = r.placed?.[f] || {};
  return [f, { handle: parts[i].handle, state: x.state, scale: x.scale, scaleApplied: x.scaleApplied ?? x.scale, measured: x.measured }];
}));
await shot({ focus: car, distance: 9, height: 3, angleDeg: 150 });
const ok = r.ok && Object.values(faces).every(x => x.measured && x.measured.gapM < 0.1 && x.measured.overlapM < 0.1 &&
  Number.isFinite(x.scaleApplied) && x.scaleApplied > 0 && x.scaleApplied < 2);
if (ok) await state.set(${JSON.stringify(K)} + 'scales', Object.fromEntries(Object.values(faces).map(x => [x.handle, x.scaleApplied])));
return { pass: ok, evidence: { state: r.state, problems: r.problems, faces } };
` },

  3: { name: 'recolour the windows pink, per instance', timeoutS: 90, code: `
const parts = (await state.get(${JSON.stringify(K)} + 'parts')).map(h => entity(h));
// The unmodified glass texture while the fitted parts keep the model streamed in. The stage 1 probe's texture
// object is not comparable: the model is released when that probe is deleted and gets new objects when reloaded.
const glassTexOf = async e => { const m = await e.materials(); const g = (m.shaders || []).find(s => s.role === "glass"); return g && g.textures && g.textures[0] ? g.textures[0].texObj : null; };
const before = [];
for (const part of parts) before.push(await glassTexOf(part));
const baseTex = before.every(t => t != null && t === before[0]) ? before[0] : null;
await state.set(${JSON.stringify(K)} + 'baseTex', baseTex);
const rows = [];
for (const part of parts) {
  try { const s = await part.setMaterial({ shader: "glass", color: "pink", scope: "instance" }); rows.push({ handle: part.handle, state: s.state, scope: s.scope, route: s.route, confirmed: s.confirmed }); }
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
const scales = await state.get(${JSON.stringify(K)} + 'scales');
const fitted = parts.map(entity => ({ entity, scale: scales?.[entity.handle] }));
if (parts.length !== 5 || new Set(parts.map(p => p.handle)).size !== 5 || fitted.some(p => !Number.isFinite(p.scale) || p.scale <= 0 || p.scale >= 2))
  return { pass: false, evidence: { reason: "missing parts or fitted scales" } };
${ATTACHED_TO_CAR}
const order = ${JSON.stringify(SHELL_FACES)};
// Match the flush fit tolerance in place.around. Scales are the stage-2 estimates,
// not new scale measurements. Recheck all faces at each bearing, not just at spawn.
const touchM = 0.05;
const measureShell = async () => {
  const rows = [];
  for (const [i, part] of fitted.entries()) {
    const face = order[i];
    const r = await spatial.relation(part, car, { touchM });
    // relationOf allows 1 mm slack for "inside"; a wafer on the outer face
    // can fall in that band. Do not count a thin panel buried deeper in the car.
    const onFace = r?.contact === true && r.suppliedScales?.a === part.scale &&
      (r.inside === false || (r.inside === true && Math.abs(r.separationM) <= 0.001)) &&
      Number.isFinite(r.separationM) && Math.abs(r.separationM) <= touchM &&
      Array.isArray(r.touching) && r.touching.includes(face);
    rows.push({ handle: part.entity.handle, face, scale: part.scale, onFace, axes: r?.axes,
      touching: r?.touching, separationM: r?.separationM, inside: r?.inside });
  }
  return rows;
};
// Reject all-speck views: one clear projected hull per view must cover at least
// 8x8 pixels' worth of area in the saved still. Other parts can be tiny or edge-on.
// These are estimated box footprints, never evidence of visible mesh or colour.
const minProjectedPx = 64;
const angles = [];
let lastClock = 0;
try {
  for (const angleDeg of [30, 150, 270]) {
    let pose = await cam.lookAt(car, { distance: 9, height: 3, angleDeg });
    const fixed = await intent.correct([
      { name: "car in shot", read: intent.reads.inShot(car), want: true,
        fix: async (got, n) => { pose = await cam.lookAt(car, { distance: 9 + n * 3, height: 3 + n, angleDeg }); } },
      ...parts.map((part, i) => ({ name: "part " + i + " attached to car", read: () => attachedToCar(part), want: true })),
    ], { budgetMs: 4000, settleMs: 300 });
    const relations = await measureShell();
    const offFace = relations.filter(r => !r.onFace).map(r => r.handle);
    const shotRows = await spatial.inShot([car, ...fitted]);
    const pos = shotRows.camera?.pos, pivot = await car.pos();
    const dx = pos?.[0] - pivot[0], dy = pos?.[1] - pivot[1];
    const bearing = (Math.atan2(-dx, dy) * 180 / Math.PI + 360) % 360;
    const distinct = pose?.state === "verified" && pose.value?.rendering === true &&
      Number.isFinite(bearing) && Math.hypot(dx, dy) > 0.5 &&
      angles.every(a => Math.abs((bearing - a.bearing + 540) % 360 - 180) >= 60);
    const picture = await shot({ fresh: true, overlay: false });
    const { width, height } = picture;
    const pixels = [width, height].every(x => Number.isSafeInteger(x) && x > 0) ? width * height : 0;
    const shell = shotRows.slice(1).map((r, i) => {
      const area = r.silhouetteCoverage;
      const projectedPx = Number.isFinite(area) && area > 0 && area <= 1 ? area * pixels : 0;
      const handle = parts[i]?.handle;
      const matched = !!handle && r.entity?.handle === handle && r.scale === fitted[i].scale;
      const framed = matched && r.onScreen === true && r.centreOnScreen === true && !r.cameraInside &&
        r.coverageConfidence === "projected" && projectedPx > 0 && r.occluded === false;
      return { handle, matched, scale: r.scale, screenBox: r.screenBox, onScreen: r.onScreen,
        coverage: r.coverage, silhouetteCoverage: area, occluded: r.occluded, projectedPx, framed };
    });
    const visible = shell.filter(r => r.framed).map(r => r.handle);
    const reviewable = shell.some(r => r.framed && r.projectedPx >= minProjectedPx);
    const clock = picture.frame?.clockMs;
    const fresh = picture.via === "helper" && !picture.freshNote && picture.window?.minimized === false
      && Number.isFinite(clock) && clock > lastClock;
    if (Number.isFinite(clock)) lastClock = Math.max(lastClock, clock);
    angles.push({ angleDeg, bearing, distinct,
      ok: fixed.ok && distinct && !offFace.length && shell.length === 5 && shell.every(r => r.matched) && reviewable && fresh,
      relations, offFace, visible, wrong: fixed.wrong || fixed.failed, shell, width, height, reviewable, fresh, clock });
  }
} finally { await cam.release(); }
const seen = new Set(angles.flatMap(a => a.visible));
return { pass: angles.length === 3 && angles.every(a => a.ok) && parts.every(p => seen.has(p.handle)),
  evidence: { visualConfirmed: null, touchM, minProjectedPx, relations: angles[0]?.relations, angles,
    missing: parts.filter(p => !seen.has(p.handle)).map(p => p.handle) } };
` },

  5: { name: 'drive and turn the car, filmed', timeoutS: 120, code: `
// Awaiting entity() resolves the typed Vehicle; ped.drive refuses a bare Entity.
const car = await entity(await state.get(${JSON.stringify(K)} + 'car'));
const guard = await spawn.bodyguard({});
await state.set(${JSON.stringify(K)} + 'driver', guard.handle);
const parts = (await state.get(${JSON.stringify(K)} + 'parts')).map(h => entity(h));
const measure = async () => {
  const [pos, rot, ...positions] = await native.batch([
    ["GET_ENTITY_COORDS", car, false], ["GET_ENTITY_ROTATION", car, 2],
    ...parts.map(part => ["GET_ENTITY_COORDS", part, false]),
  ]);
  if (![pos, rot, ...positions].every(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) {
    throw new Error("could not read the assembly in one frame");
  }
  // The supported build returns radians from this native; spatial axes expect degrees.
  const degrees = rot.map(r => r * 180 / Math.PI);
  const frame = { pos, ...spatial.axesFromRotation(degrees) };
  return { pos, heading: degrees[2], offsets: positions.map(v => spatial.toLocal(frame, v)) };
};
let before, after, take = null, film = null, filmError = null, follow = null;
try {
  follow = await timeline.start({ duration: 30, tracks: [
    { name: "chase", kind: "camera", follow: car, aim: car,
      keys: [{ at: 0, pos: [6, -9, 4], fov: 50 }, { at: 30, pos: [6, -9, 4], fov: 50 }] },
  ] });
  take = await capture.start({ maxSeconds: 30, out: ${JSON.stringify(path.join(outDir, 'drive.mp4'))} });
  before = await measure();
  await car.freeze(false);
  await guard.drive(car, { style: "calm" });
  await sleep(8000);
  after = await measure();
} catch (e) { filmError = String(e.message || e); }
finally {
  try {
    if (take) film = await capture.stop(take, { sheetFrames: 9 });
  } catch (e) { filmError ||= String(e.message || e); }
  finally { if (follow) await follow.stop(); }
}
if (!before || !after || filmError) return { pass: false, evidence: { filmError, videoFrames: film?.file?.videoFrames ?? 0 } };
const moved = Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1]);
const turned = Math.abs((((after.heading - before.heading) % 360) + 540) % 360 - 180);
${ATTACHED_TO_CAR}
const partsAttached = [];
for (const part of parts) partsAttached.push(await attachedToCar(part));
const localDriftM = before.offsets.map((b, i) => Math.hypot(...b.map((v, k) => v - after.offsets[i][k])));
return { pass: moved > 10 && turned >= 10 && partsAttached.length === 5 && partsAttached.every(Boolean)
    && localDriftM.every(n => n <= 0.35) && Number(film?.file?.videoFrames) > 1,
  evidence: { movedM: moved, turnedDeg: turned, partsAttached, localDriftM, filmError,
    videoFrames: film?.file?.videoFrames ?? 0 } };
` },

  6: { name: 'a second instance of the building piece keeps its original materials', timeoutS: 60, code: `
const chosen = await state.get(${JSON.stringify(K)} + 'model');
const p = await me.pos();
const other = await spawn.model(chosen.model, { at: [p[0] + 4, p[1] + 4, p[2] + 15] });
await state.set(${JSON.stringify(K)} + 'probes', [...(await state.get(${JSON.stringify(K)} + 'probes') || []), other.handle]);
await other.freeze(true);
let glassTex = null;
try { const m = await other.materials(); const g = (m.shaders || []).find(s => s.role === "glass"); glassTex = g && g.textures && g.textures[0] ? g.textures[0].texObj : null; }
finally { await other.delete().catch(() => {}); }
const pinkedTex = [];
for (const h of (await state.get(${JSON.stringify(K)} + 'pinked')) || []) { const m = await entity(h).materials(); const g = (m.shaders || []).find(s => s.role === "glass"); pinkedTex.push(g && g.textures && g.textures[0] ? g.textures[0].texObj : null); }
const baseTex = await state.get(${JSON.stringify(K)} + 'baseTex');
return { pass: baseTex != null && glassTex !== null && glassTex === baseTex && pinkedTex.length === 5 && pinkedTex.every(t => t != null && t !== baseTex), evidence: { original: baseTex, probeOriginal: chosen.glassTex, secondInstance: glassTex, pinked: pinkedTex } };
` },

  7: { name: 'remove trial entities and release the camera', timeoutS: 90, code: `
const K = ${JSON.stringify(K)}; const done = [], errors = [];
const step = async (what, fn) => {
  try {
    const r = await fn();
    if (r?.ok === false || (r?.state && r.state !== "verified")) {
      throw new Error(r.reason || r.state || "failed");
    }
    done.push(what);
  } catch (e) { errors.push(what + ": " + (e.message || e)); }
};
const remove = async h => {
  const e = entity(h);
  if (!(await e.exists())) return;
  await e.delete();
  if (await e.exists()) throw new Error("entity still exists: " + h);
};
const car = await state.get(K + 'car');
const driver = await state.get(K + 'driver');
const parts = (await state.get(K + 'parts')) || [];
const probes = (await state.get(K + 'probes')) || [];
if (car) await step("camera", () => cam.release());
if (driver) await step("driver", () => remove(driver));
for (const h of parts) await step("part " + h, () => remove(h));
for (const h of probes) await step("probe " + h, () => remove(h));
if (car) await step("car", () => remove(car));
// These are disposable spawned objects, so delete them rather than replaying
// a placement undo token from a different script or moving the player.
if (!errors.length) for (const k of ['car', 'model', 'parts', 'scales', 'pinked', 'baseTex', 'driver', 'probes']) await state.delete(K + k);
return { pass: errors.length === 0, evidence: { done, errors, remainingState: errors.length ? K : null } };
` },
  };
}

// A helper can return the same frozen picture under three increasing clocks.
// Reject byte-identical stills; different bytes still require visual review.
export function shellFrameHashes(directory, files) {
  if (files.length !== 3 || !files.every(f => hasEvidence(directory, f))) return null;
  const hashes = files.map(f => createHash('sha256').update(fs.readFileSync(path.join(directory, f))).digest('hex'));
  return new Set(hashes).size === 3 ? hashes : null;
}

function main() {
  const argv = process.argv.slice(2);
  const stageArg = argv.indexOf('--stage');
  const upTo = stageArg >= 0 ? Number(argv[stageArg + 1]) : 6;
  const keep = argv.includes('--keep');
  if (!Number.isInteger(upTo) || !(upTo >= 1 && upTo <= 7)) { console.error('--stage must be 1..7'); process.exit(2); }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(root, '.local', 'acceptance', stamp);
  const STAGES = buildingCarStages(outDir, `acc.cfb.${stamp}.`);
  return runAcceptance({ STAGES, argv, upTo, keep, outDir });
}

async function runAcceptance({ STAGES, argv, upTo, keep, outDir }) {
  if (argv.includes('--dry')) {
    for (const { code } of Object.values(STAGES)) new AsyncFunction(code);
    console.log('Parsed all seven acceptance stages without contacting the game.');
    process.exit(0);
  }
  fs.mkdirSync(outDir, { recursive: true });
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
    if (n === 4) row.pictureSha256 = shellFrameHashes(outDir, row.pictures);
    const needed = n === 4 ? !!row.pictureSha256
      : n === 5 ? hasEvidence(outDir, 'drive.mp4') : true;
    if (row.pass && !needed) {
      row.pass = false;
      row.error = n === 4 ? 'Expected three distinct nonempty shell stills.' : 'Required visual evidence was not saved.';
    }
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
  const outcome = acceptanceOutcome(results);
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ upTo, keep, outcome,
    visualReview: { required: ['shell visible from multiple angles', 'windows visibly pink', 'shell stays with the car during the turn'],
      stills: results.find(r => r.stage === 4)?.pictures ?? [], video: hasEvidence(outDir, 'drive.mp4') ? 'drive.mp4' : null },
    results: results.map(({ logs, ...r }) => r) }, null, 1));
  console.log(`${outcome}: ${outDir}`);
  process.exit(outcome === 'failed' ? 1 : 3);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
