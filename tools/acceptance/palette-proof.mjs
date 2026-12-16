// One LanguageHost call: palette undo tokens and capture.observe originals cannot
// cross scripts/hosts. No scripted visual verdict, no shared edits or global cleanup.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { AsyncFunction } from './evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const usage = `node tools/acceptance/palette-proof.mjs --dry
node tools/acceptance/palette-proof.mjs --live --expect <full checked-out Git SHA>
Live: Windows, visible unpaused OFFLINE Story Mode only. Confirm exclusive control
and a clear open area on foot first. Spawns two glass panels, holds one camera,
edits one panel, compares three helper PNGs, undoes and removes the test entities.
Keep .local/acceptance/palette-*/ private. Inspect summary.json even on failure.
Exit 0 = help/dry parse only; 1 = unsuccessful or uncertain cleanup;
2 = blocked before mutation; 3 = pending_visual_review (NOT a visual pass).`;

async function collect() {
  const owner = 'palette-proof:' + Date.now(), parts = [];
  const cleanup = { state: 'not_needed', panels: [], problems: [] };
  const report = { owner, stage: 'preflight', shots: {}, projections: {}, cleanup };
  const check = (condition, why) => { if (!condition) throw Error(why); };
  const verified = r => r?.ok === true && r.state === 'verified';
  const free = c => verified(c) && c.value?.leaseHeld === false && c.value.active === false &&
    c.value.exists === false && c.value.rendering === false && c.value.ownedCamCount === 0;
  const clear = m => verified(m) && m.count === 0 && m.clonedInstances === 0 && m.overrides?.length === 0;
  const running = async () => (await game.jobs()).filter(j => j.state === 'running').map(j => j.name);
  const own = c => verified(c) && c.value?.leaseHeld === true && c.value.leaseOwner === owner;
  // Do not let a failed delete or readback skip the remaining cleanup.
  async function attempt(name, fn) {
    try { return await fn(); }
    catch (e) { cleanup.problems.push(name + ': ' + e.message); return null; }
  }

  async function sample(label, previous) {
    report.stage = label;
    await sleep(350);
    const c = await cam.status(), id = report.camera.camId;
    check(own(c) && c.value.camId === id && c.value.rendering, 'lost the test camera');
    const rows = await spatial.inShot(parts, { camera: id });
    report.projections[label] = rows;
    check(rows.camera?.rendering && rows.camera.camera === id && rows.length === 2, 'missing projection camera');
    for (const [i, r] of rows.entries()) {
      const box = r.screenBox;
      check(r.entity.handle === parts[i].handle && r.onScreen && r.centreOnScreen && !r.cameraInside &&
        !r.cameraWarning && !r.partial && r.cornersVisible === 1 && r.coverageConfidence === 'projected' &&
        r.occluded === false && box?.length === 4 && box.every(x => Number.isFinite(x) && x >= 0 && x <= 1) &&
        box[2] > box[0] && box[3] > box[1], 'need two fully projected panels with clear centre probes');
      check(box.every((v, k) => Math.abs(v - report.projections.before[i].screenBox[k]) <= 0.002),
        'panel projection moved');
    }
    const shot = report.shots[label] = await capture.observe({ frames: 1, overlay: false, maxWidth: 640, previous });
    const f = shot.frames[0];
    check(shot.state === 'captured' && shot.attached === 1 && f.fresh && f.camera.camId === id &&
      f.camera.rendering, shot.stopped || 'unreliable helper frame');
    return shot;
  }

  try {
    const status = report.initial = await game.status();
    check(status.simulator === false && status.build && status.instance && status.protocol >= 4, 'need a live protocol 4 game');
    check(!await me.vehicle(), 'start on foot');
    const helper = await capture.status();
    check(helper.built && Array.isArray(helper.clips) && !helper.clips.length, 'need idle capture helper');
    check(!(report.running = await running()).length, 'active jobs');
    check(free(report.initialCamera = await cam.status()), 'camera not idle');
    check(clear(report.initialMaterials = await materials.overrides()), 'active or unknown overrides');

    const p = await me.pos(), heading = await me.heading(), a = heading * Math.PI / 180;
    const centre = [p[0] - 10 * Math.sin(a), p[1] + 10 * Math.cos(a), p[2] + 0.6];
    check(centre.every(Number.isFinite), 'unknown player pose');
    report.stage = 'setup';
    cleanup.state = 'unknown';
    const lease = report.lease = await cam.acquire({ owner });
    check(verified(lease) && lease.value.acquired && lease.value.leaseOwner === owner, 'lease not confirmed');
    for (const side of [-2.5, 2.5]) {
      const at = [centre[0] + side * Math.cos(a), centre[1] + side * Math.sin(a), centre[2] - 1];
      cleanup.unconfirmedSpawn = { model: 'ds_13_bglass02', at, heading };
      const part = await spawn.model('ds_13_bglass02', { at, heading });
      parts.push(part);
      delete cleanup.unconfirmedSpawn;
      await part.freeze(true);
    }
    const edits = [{ target: parts[0], shader: 'glass', color: 'pink' }], controls = [parts[1]];
    report.preview = await materials.palette(edits, { controls });
    check(report.preview.state === 'planned', 'palette preview refused');
    const view = await cam.lookAt(centre, { owner, distance: 12, height: 2, angleDeg: heading, fov: 48, frame: false });
    report.camera = view.value;
    check(own(view) && view.value.rendering && Number.isInteger(view.value.camId) && view.value.camId >= 0,
      'camera not confirmed');
    const before = await sample('before');
    // Centre half of each projected MODEL box, not a glass mask. Never infer
    // target identity from which side of the picture it happens to occupy.
    const [target, control] = report.projections.before.map(({ screenBox: [l, t, r, b] }) =>
      [(3 * l + r) / 4, (3 * t + b) / 4, (l + 3 * r) / 4, (t + 3 * b) / 4]);
    check(target[2] <= control[0] || control[2] <= target[0], 'cannot separate panel regions');
    check(own(await cam.status()) && !(await running()).length, 'session no longer exclusively idle');
    report.stage = 'apply';
    let after;
    try {
      const edit = report.edit = await materials.palette(edits, { controls, apply: true });
      check(verified(edit) && edit.undo && edit.isolationConfirmed === true && edit.visualConfirmed === null &&
        edit.controls[0].unchanged && edit.edits.length && edit.edits.every(e => e.changed && e.confirmed),
        'isolated binding change not verified');
      after = await sample('applied', before);
    } finally {
      if (report.edit?.undo) cleanup.undo = await attempt('undo', () => materials.undoPalette(report.edit));
      else cleanup.undo = report.edit?.rollback;
      if (report.edit?.temporarySource) cleanup.temporarySource = report.edit.temporarySource;
      const u = cleanup.undo;
      if (!verified(u) || u.pending?.length !== 0 || u.restored?.length !== 1 || u.restored[0] !== parts[0].handle)
        cleanup.problems.push('target restoration not confirmed');
    }
    check(!cleanup.problems.length, 'undo failed');
    const restored = await sample('restored', after);
    report.stage = 'comparison';
    report.measurement = capture.colourChange({ before, after, restored, target, control, colour: 'pink' });
  } catch (e) {
    report.error = e.message;
  } finally {
    if (cleanup.state === 'unknown') {
      for (const panel of parts) {
        const removal = await attempt('delete ' + panel.handle, () => panel.delete());
        const exists = await attempt('exists ' + panel.handle, () => panel.exists());
        cleanup.panels.push({ handle: panel.handle, removal, exists });
        if (!removal?.deleted || removal.state !== 'verified' || exists !== false)
          cleanup.problems.push('deletion not confirmed: ' + panel.handle);
      }
      cleanup.lease = await attempt('lease', () => cam.status());
      if (own(cleanup.lease)) cleanup.release = await attempt('release', () => cam.release());
      const rel = cleanup.release;
      if (!verified(rel) || rel.value?.released !== true || rel.value.rendering !== false || rel.value.ownedCamCount !== 0)
        cleanup.problems.push('own camera release not confirmed');
      cleanup.camera = await attempt('camera', () => cam.status());
      cleanup.materials = await attempt('materials', () => materials.overrides());
      cleanup.running = await attempt('jobs', running);
      cleanup.final = await attempt('game', () => game.status());
      if (!free(cleanup.camera) || !clear(cleanup.materials) || cleanup.running?.length !== 0 ||
          cleanup.final?.instance !== report.initial.instance || cleanup.final?.build !== report.initial.build)
        cleanup.problems.push('idle state in the original game session not confirmed');
      if (cleanup.unconfirmedSpawn || cleanup.temporarySource) cleanup.problems.push('unresolved prop');
      cleanup.state = cleanup.problems.length ? 'unconfirmed' : 'verified';
    }
  }
  return report;
}

export const paletteProofScript = 'return await (' + collect.toString() + ')();';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const exits = { unsuccessful: 1, blocked: 2, pending_visual_review: 3 };

export function writeProof(dir, revision, result) {
  const { images = [], value: run, ok, error, ms, calls, logs, left, unconfirmed } = result;
  const files = [], issues = [], measurement = run?.measurement;
  const labels = ['before', 'applied', 'restored'];
  for (const label of labels) {
    const frame = run?.shots?.[label]?.frames[0];
    if (!frame) continue;
    const n = frame.image, image = images[n - 1];
    if (image?.mimeType !== 'image/png' || image.via !== 'helper' || !image.data) {
      issues.push(label + ': missing helper PNG');
      continue;
    }
    const bytes = Buffer.from(image.data, 'base64'), name = label + '.png';
    if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      issues.push(label + ': invalid PNG signature');
      continue;
    }
    fs.writeFileSync(path.join(dir, name), bytes, { flag: 'wx', mode: 0o600 });
    const hash = sha256(fs.readFileSync(path.join(dir, name)));
    files.push({ name, image: n, bytes: bytes.length, sha256: hash });
    const ref = measurement?.frames?.[labels.indexOf(label)];
    if (hash !== frame.sha256 || n !== files.length || (measurement?.state === 'measured' &&
        (ref?.image !== n || ref?.sha256 !== hash || ref.clockMs !== frame.clockMs)))
      issues.push(label + ': original PNG or frame reference mismatch');
  }
  const blocked = ok && run?.stage === 'preflight' && run.cleanup?.state === 'not_needed' && !images.length;
  if (!blocked) {
    if (!ok || run?.error || run?.stage !== 'comparison') issues.push('incomplete run');
    if (files.length !== 3 || images.length !== 3) issues.push('need three original PNGs');
    if (measurement?.state !== 'measured' || measurement.isolatedGain !== true || measurement.backToBaseline !== true)
      issues.push('isolated tint and return to baseline not both measured');
    if (run?.cleanup?.state !== 'verified' || run.cleanup.panels.length !== 2) issues.push('cleanup not verified');
  }
  const outcome = blocked ? 'blocked' : issues.length ? 'unsuccessful' : 'pending_visual_review';
  const summary = { revision, outcome, exitCode: exits[outcome], semanticVerdict: null,
    review: 'Exit 3 is NOT a visual pass. Compare originals: confirm alignment, glass in both projected model regions, only the target turning pink and full restoration. Centre probes do not prove pixel visibility.',
    issues, files, cleanupState: run?.cleanup?.state ?? 'unknown', run,
    host: { ok, error, ms, calls, logs, left, unconfirmed } };
  const file = path.join(dir, 'summary.json');
  fs.writeFileSync(file, JSON.stringify(summary, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return { outcome, exitCode: exits[outcome], dir, summarySha256: sha256(fs.readFileSync(file)) };
}

async function main(args) {
  if (!args.length || (args.length === 1 && args[0] === '--help')) { console.log(usage); return 0; }
  new AsyncFunction(paletteProofScript);
  if (args.length === 1 && args[0] === '--dry') { console.log('Parsed only. No game connection.'); return 0; }
  if (args.length !== 3 || args[0] !== '--live' || args[1] !== '--expect' || !/^[a-f0-9]{40}$/.test(args[2])) {
    console.error(usage); return 2;
  }
  const git = (...argv) => execFileSync('git', argv, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  let ready = false;
  try { ready = process.platform === 'win32' && git('rev-parse', 'HEAD') === args[2] && !git('status', '--porcelain', '-uall'); }
  catch { /* Missing Git or unreadable checkout: refuse to run. */ }
  if (!ready) {
    console.error('Blocked: need Windows and a clean checkout at the exact requested SHA.'); return 2;
  }
  const parent = path.join(root, '.local', 'acceptance');
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(parent, 'palette-'));
  const result = await new LanguageHost().run(paletteProofScript, { timeoutMs: 180000 })
    .catch(e => ({ ok: false, error: e.message }));
  const proof = writeProof(dir, args[2], result);
  console.log(JSON.stringify(proof));
  return proof.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
