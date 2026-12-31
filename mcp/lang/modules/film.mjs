// Filming frame by frame: a shot given as data becomes numbered pictures and a video, each picture taken only when its
// frame was read back from the game. The shot is worked out in ../film_plan.mjs, the game is held and set by
// addon/src/engine/film.cpp, the pictures are taken by capture/film.inl.
import fs from 'node:fs';
import path from 'node:path';
import * as captureHelper from '../../capture.mjs';
import { buildCalls } from '../../natives.mjs';
import { alsoCalled, bareObject, boneTag, bonesAbove, doneFrames, joints, marksOf, planFilm, stretches } from '../film_plan.mjs';
import { joiner } from '../film_join.mjs';
import { aimHeld, weighTints } from '../film_reuse.mjs';
import { readyToRecord } from '../ready_to_record.mjs';
import { bodiesIn } from '../shot_plan.mjs';
import { api as takesApi, checks as takesChecks, shotTakes } from '../shot_takes.mjs';

const OWN = ['hud', 'dryRun', 'rehearse', 'out', 'resume', 'settle', 'maxSettle', 'format', 'quality', 'maxWidth', 'video', 'attach', 'shows'];
// A picture on the screen shows what the game worked out this many of its frames ago: at 40 frames a second every cut
// of the camera was seen 0.1 s late (December 28).
const LAG_FRAMES = 4;
const GUESS_MS = 150;  // a frame at 2560 x 1440, beside some seconds to begin with
const KEYS = `{ seconds | frames, fps = 30, camera: [{ at | frame, pos, target: any, rot, fov, roll, ease: name, cut }], actors: [{ who, keys: [{ at | frame, pos, rot | heading, bones: object, face: object, ease: name, cut }] }], time: hour | [{ at | frame, value: hour }], values: list, cues, each: function, spline: true, world = "held" }`;

export const api = [
  ...takesApi,
  { name: 'film.shoot', sig: `film.shoot(${KEYS} and { hud = false, dryRun, rehearse, out, resume, settle = "auto", format = "jpeg", quality = 92, maxWidth, video = true, attach, shows: text })`,
    returns: '{ state, dir, frames, confirmed, problems: [{ frame, why }], steady, notReadBack, video, width, height, seconds, msPerFrame, settle, again, report, restored, warnings }',
    changes: 'camera, actors, time', required: ['state', 'frames'],
    tags: ['film frame by frame', 'stop motion', 'render an animation', 'exact frames', 'bone animation to video', 'frame by frame', 'animate a person', 'keyframes', 'key frames', 'numbered frames', 'image sequence', 'offline render', 'no dropped frames', 'deterministic', 'perfect frames', 'camera move to video', 'cutscene', 'cinematic', 'still'],
    summary: 'Film a shot given as data, exactly: for every frame time stands still, camera, positions, rotations, bones and values are set and read back from the game, and only then the picture is taken. Gives numbered pictures (00000.jpg...) and film.mp4. at is seconds (or frame: n); between keys everything is interpolated (ease linear | smooth | in | out, cut jumps; spline: true rounds the paths). '
      + 'bones are those of ped.pose: { rightUpperArm: [0, -80, 0] } degrees on top of the pose they have. face: { clip, phase } | { lips: file } | { jaw, eyelid, smile, eyes: [to their left, up], look: "camera" } holds the face of each frame, as ped.holdFace and ped.lips. Instead of keys, each: ({ frame, t, u }) => ({ camera, actors: [{ who, pos, heading, bones }], time }) or a list with one such state a frame. dryRun: true checks the shot and touches nothing. rehearse: true plays it in the game and reads it back without pictures. '
      + 'world: "runs" lets time go on by exactly 1/fps between the pictures, for clips that play, cloth and water; moving a person ends its clip, so then move what they are attached to. The game\'s own signs (stars, texts, the small map) are not in the pictures; hud: true keeps them. values: [{ name, call: ["NATIVE", "$value"], read: ["NATIVE"], restore, keys: [{ at, value }] }]; cues: [{ at, call: ["NATIVE", ...] }]. '
      + 'A take that was cut off goes on with the same shot, out and resume: true. problems names every frame that was not confirmed, and why. Camera, actors, bones, time and speed are put back. shows: a sentence the film should show: verdict in the answer says what is right, what is wrong, where and what repairs it. Frame generation may stay on. Over about 500 frames: run with background: true and look with film.status().',
    example: 'const p = await spawn.ped("s_m_x_aa_officeworkermid_00", { hold: true }); const at = await p.pos(); return await film.shoot({ seconds: 2, camera: [{ at: 0, pos: [at[0] + 2.5, at[1], at[2] + 0.6], target: at, fov: 40 }, { at: 1.9, pos: [at[0], at[1] + 2.5, at[2] + 0.6], target: at, ease: "smooth" }], actors: [{ who: p, keys: [{ at: 0, bones: { rightUpperArm: [0, 0, 0] } }, { at: 1.5, bones: { rightUpperArm: [0, -80, 0] }, ease: "smooth" }] }] })' },
  { name: 'film.status', sig: 'film.status()  |  film.stop()', returns: '{ film, state, total, done, confirmed, again, msPerFrame, secondsLeft, frames: [the last 5], measured? }', tags: ['progress', 'filming', 'how far', 'stop filming', 'take'],
    summary: 'How far the take is that is being filmed, also from another script than the one that films. film.stop() ends it: the scene is put back, and the pictures there are stay (film.shoot with resume: true goes on).', example: 'const s = await film.status(); return s.done + " of " + s.total' },
  { name: 'film.video', sig: 'film.video(folder, { fps, out, maxWidth, megabits, sound: file } = {})', returns: '{ path, width, height, fps, pictures, file, ms }', tags: ['pictures to video', 'image sequence to mp4', 'encode', 'assemble video', 'mp4'],
    summary: 'Make the .mp4 of a folder of numbered pictures again (film.shoot makes it by itself): every picture is one frame of it. sound: a recording or sound file whose sound goes under it, both from second 0.', example: 'const list = (await film.takes()).takes; return list.length ? await film.video(list[0].dir, { fps: 24 }) : "nothing filmed yet"' },
  { name: 'film.compare', sig: 'film.compare(folderA, folderB)  |  film.takes()', returns: 'compare: { frames, mean, worstFrame, psnr: { least, middle }, perFrame: [{ frame, mean, worst, psnr }] }; takes: { takes: [{ dir, way, frames, done, confirmed, fps, described }] }', tags: ['compare takes', 'same frames', 'repeat pass', 'difference', 'psnr'],
    summary: 'compare: how far two takes of one shot are apart, picture by picture: mean difference of the colours (0 to 255), of the worst hundredth, and psnr in dB (over 40 nobody sees it). takes: the folders filmed so far, newest first (described: film.shotOf gives its description back).', example: 'const [a, b] = (await film.takes()).takes; return a && b ? await film.compare(a.dir, b.dir) : "two takes are needed"' },
];

export function install(ctx, cap = captureHelper) {
  const { s, E, req, GtaError, Ped, Entity, handleOf, sleep, log, globals } = ctx;
  const fail = (what, why) => { throw new GtaError(`${what}: ${why}`); };
  const steps = (call, value) => buildCalls(E.natives, [{ name: call[0], args: call.slice(1).map(a => (a === '$value' ? value : a)) }]).steps;
  const wire = async call => Promise.all(call.map(a => (a instanceof Entity ? handleOf(a) : a)));
  const ask = async (op, params, opts) => {
    const r = await req(op, params, opts);
    if (r.ok === false || ['failed', 'refused', 'unsupported', 'unavailable'].includes(r.state)) fail(op, r.reason || r.state);
    return r.value;
  };
  const ready = (call, job) => readyToRecord(ctx, cap, job, why => fail(call, why));
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const json = f => { try { return JSON.parse(read(f)); } catch { return null; } };
  const pictures = dir => { try { return fs.readdirSync(dir).filter(f => /^\d{5,}\.(jpg|png)$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)); } catch { return []; } };

  // The bones the shot turns, under the names this body has, and which of them can be read back.
  async function bodies(plan) {
    const out = plan.who.map(() => ({ call: {}, joints: [] })), not = [];
    for (const [i, ped] of plan.who.entries()) {
      const asked = Object.keys(plan.frames[0].who[i]?.bones ?? {});
      if (!asked.length) continue;
      if (!(ped instanceof Ped)) fail('film.shoot', `actor ${i} is no person, and only a person's bones can be turned`);
      const names = [...new Set(asked.flatMap(b => [b, ...alsoCalled(b)]).flatMap(b => [b, ...bonesAbove(b)]))];
      const r = await ped.bones(names), has = Object.fromEntries((r.bones ?? []).filter(b => b.index >= 0).map(b => [b.name.toUpperCase(), b.index]));
      const missing = [];
      for (const b of asked) {
        const name = [b, ...alsoCalled(b)].find(n => has[n] !== undefined);
        if (name) out[i].call[b] = name; else missing.push(b);
      }
      if (missing.length) fail('film.shoot', `this body has no ${missing.join(', ')} (ped.bones() lists what it has)`);
      const can = joints(Object.values(out[i].call), has);
      out[i].joints = can.map(j => ({ ...j, index: has[j.bone], aboveIndex: has[j.above] }));
      for (const [b, name] of Object.entries(out[i].call)) {
        const chans = plan.frames[0].who[i].bones[b];
        if (!can.some(j => j.bone === name)) not.push(`${name} of actor ${i}`);
        else if (chans.move || chans.scale) not.push(`move and scale of ${name} of actor ${i}`);
      }
      if (plan.world === 'runs') not.push(`bones of actor ${i} (their clip turns them too while the world runs)`);
    }
    return { out, not };
  }

  // An entity, also deep in the arguments of an operation, as the addon knows it.
  const deep = async v => (v instanceof Entity ? handleOf(v) : Array.isArray(v) ? Promise.all(v.map(deep)) : bareObject(v)
    ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await deep(x)]))) : v);
  const stepsOf = async (calls, name) => {
    const st = (await Promise.all(calls.map(wire))).flatMap(c => steps(c));
    if (st.length !== calls.length) fail('film.shoot', `cues: ${name}: give every argument explicitly (an entity, not "player")`);
    return st;
  };

  // The plan as the addon takes it, the same for a take frame by frame and one at its own speed.
  // x: { back, watch: entities, after: lists of natives, witness }.
  async function setup(plan, x = {}) {
    const { out: body, not: notReadBack } = await bodies(plan);
    const values = await Promise.all(plan.values.map(async v => {
      const call = await wire(v.call), a = steps(call, 0), b = steps(call, 1);
      const slot = a.at(-1).args.findIndex((q, i) => JSON.stringify(q) !== JSON.stringify(b.at(-1).args[i]));
      if (a.length !== 1 || slot < 0) fail('film.shoot', `values: ${v.name}: "$value" stands for a number, and everything else is an explicit argument`);
      const back = v.read && steps(await wire(v.read));
      if (back && back.length !== 1) fail('film.shoot', `values: ${v.name}: read is one native with explicit arguments`);
      if (!back) notReadBack.push(v.name);
      return { name: v.name, steps: a, slot, integer: typeof a[0].args[slot] === 'number', restore: v.restore, tolerance: v.tolerance, ...(back ? { read: back, readsFloat: E.natives.find(v.read[0]).ret === 'float' } : {}) };
    }));
    if (plan.frames[0].time !== undefined) values.push({ name: 'time', clock: true });
    const cues = await Promise.all(plan.cues.map(async c => (c.op ? { name: c.name, op: c.op, args: await deep(c.args), ...(c.liveOnly ? { liveOnly: true } : {}) } : { name: c.name, steps: await stepsOf(c.calls, c.name) })));
    const at = new Map(plan.who.map((w, i) => [w.handle ?? w, i])), places = list => (list ?? []).map(w => at.get(w.handle ?? w)).filter(i => i !== undefined);
    const params = { fps: plan.fps, who: await Promise.all(plan.who.map(w => handleOf(w))),
      joints: body.flatMap((b, i) => b.joints.map(j => [i, boneTag(j.bone), j.index, boneTag(j.above), j.aboveIndex])), values, cues,
      ...(plan.anchors.length ? { anchors: plan.anchors } : {}), ...(x.witness ? { witness: true, watch: places(x.watch) } : {}), ...(x.back?.length ? { back: places(x.back) } : {}),
      ...(x.after?.length ? { after: await Promise.all(x.after.map(c => stepsOf(c, 'afterwards'))) } : {}) };
    // A face is held from here on, and the frames only say at which moment of it (face_hold.mjs). film.stop lets it go.
    const faces = new Map();
    for (const [i, w] of plan.who.entries()) if (plan.frames[0].who[i]?.face) {
      if (!(w instanceof Ped)) fail('film.shoot', `actors: only a person has a face`);
      (s.onFail ??= []).push(async () => { if (!plan.begun) await w.holdFace(null).catch(() => {}); });
      faces.set(i, await w._filmFace(plan.frames.map(f => f.who[i].face), plan.fps));
    }
    plan.faces = faces;
    return { body, notReadBack, params };
  }

  // One frame as the addon takes it.
  function wired(plan, body, n, skip, more = {}) {
    const f = plan.frames[n], r3 = v => Math.round(v * 1e5) / 1e5;
    const c = f.cam, o = { n, cam: [...c.pos, ...c.rot, c.fov].map(r3), ...(c.on ? { camOn: c.on } : {}), ...(c.aim ? { aim: c.aim.map(r3), aimOn: c.aimOn, roll: c.roll } : {}), ...(c.cut ? { cut: true } : {}) };
    const move = [], turn = [], pose = [], js = [];
    let joint = 0;
    for (const [i, a] of f.who.entries()) {
      if (a?.pos) move.push([i, ...a.pos.map(r3)]);
      if (a?.rot) turn.push([i, ...a.rot.map(r3)]);
      if (a?.bones) {
        pose.push([i, Object.entries(a.bones).map(([b, v]) => ({ bone: body[i].call[b], ...v }))]);
        for (const j of body[i].joints) { const b = Object.keys(body[i].call).find(k => body[i].call[k] === j.bone); js.push([joint++, ...(a.bones[b].rot ?? [0, 0, 0]).map(r3)]); }
      }
    }
    const set = plan.values.map((v, k) => [k, f.set[v.name]]);
    if (f.time !== undefined) set.push([plan.values.length, Math.round(f.time * 3600)]);
    const cue = plan.cues.flatMap((c, k) => (c.frame === n ? [k] : [])), face = [...(plan.faces ?? [])].map(([i, at]) => [i, ...at[n]]);
    return { ...o, ...(move.length ? { move } : {}), ...(turn.length ? { turn } : {}), ...(pose.length ? { pose, joints: js } : {}), ...(face.length ? { face } : {}), ...(set.length ? { set } : {}), ...(cue.length ? { cue } : {}), ...(skip ? { skip: true } : {}), ...more };
  }

  // Every frame, from both sides: what the game read back, and what is on the disk.
  function everyFrame(plan, { rows, files, dir, share, about }) {
    const all = [], problems = [], { marks, scenes, sounds } = marksOf(plan, about);
    for (let n = 0; n < plan.count; n++) {
      const g = rows.get(n), f = files.get(n), isThere = !dir || !!(f?.saved && fs.existsSync(path.join(dir, f.file)));
      const confirmed = isThere && (dir ? f.confirmed : !!g?.confirmed);
      const row = { frame: n, ...(dir ? { file: f?.file ?? null, steady: f?.steady ?? null, settle: f?.settle } : {}), confirmed, offMm: g?.offMm ?? f?.offMm, offDeg: g?.offDeg ?? f?.offDeg, ...(g?.offMs !== undefined ? { offMs: g.offMs } : {}) };
      row.mark = marks[n];
      if (share && share[n] < 1) row[share[n] ? 'mixed' : 'kept'] = share[n] || true;
      if (g?.at !== undefined) Object.assign(row, { at: g.at, clockMs: g.clockMs, where: g.where, cam: g.cam });
      if (!confirmed) { row.why = g?.why || (!g && !f ? 'not filmed' : f?.error || 'no picture of it'); problems.push({ frame: n, why: row.why }); }
      all.push(row);
    }
    return { all, problems, scenes, sounds };
  }

  // Everything the old take still has goes into the new folder, and the list of frames says from where each one is.
  async function takeOver(over, joins, { list, about, head, rows, still }) {
    fs.mkdirSync(path.dirname(list), { recursive: true });
    if (still) fs.writeFileSync(about, JSON.stringify(head));
    const share = await joins.finish(), had = doneFrames(read(path.join(over.dir, 'frames.jsonl')));
    fs.appendFileSync(list, share.flatMap((v, n) => (v < 1 ? [JSON.stringify({ ...had.get(n), frame: n, ...(v ? { mixed: Math.round(v * 100) / 100 } : { kept: true }) }) + '\n'] : [])).join(''));
    for (const [n, v] of share.entries()) if (!v && over.rows.has(n)) rows.set(n, over.rows.get(n));
    return share;
  }

  // The way somebody went in the take before, for a frame in which the world is still the same: where, how turned and how fast.
  function rails(plan, over, n) {
    if (n >= over.follows) return {};
    const a = over.rows.get(n)?.where, b = over.rows.get(n + 1)?.where, before = over.rows.get(n - 1)?.where, out = [];
    for (const i of a ? over.rails : []) {
      if (!a[i] || a[i].length < 6 || plan.frames[n].who[i]?.pos) continue;
      const [p, q] = b?.[i] ? [a[i], b[i]] : before?.[i] ? [before[i], a[i]] : [a[i], a[i]];
      out.push([i, ...a[i].slice(0, 3), a[i][4], a[i][5], a[i][3], ...[0, 1, 2].map(k => Math.round((q[k] - p[k]) * plan.fps * 1000) / 1000)]);
    }
    return out.length ? { rail: out } : {};
  }

  // The point the camera looked at in the take before, where both follow the same one.
  function aims(plan, over, n) {
    const c = plan.frames[n].cam, on = over.sameAim && c.aimOn?.length === 1 ? plan.who.indexOf(plan.anchors[c.aimOn[0][0]].who) : -1, held = on < 0 ? null : aimHeld(c, over.rows, n, over.follows, on);
    return held ? { aim: held.aim.map(v => Math.round(v * 1e5) / 1e5), aimOn: held.aimOn } : {};
  }

  // Whether the whole picture takes on another colour at once somewhere in the new pictures, or where they meet old ones.
  async function tints(plan, dir, files, again) {
    const free = [...plan.cues.map(c => c.frame), ...plan.frames.flatMap((f, n) => { const b = plan.frames[n - 1]; return n && (f.cam.cut || Math.abs((f.time ?? 0) - (b.time ?? 0)) > 0.05 || JSON.stringify(f.set) !== JSON.stringify(b.set)) ? [n] : []; })], out = [];
    for (const [a, b] of stretches(again)) {
      const x = Math.max(0, a - 2), y = Math.min(plan.count - 1, b + 2), l = Array.from({ length: y - x + 1 }, (_, i) => files.get(x + i)?.file);
      if (l.length > 1 && l.every(Boolean)) out.push(...weighTints((await cap.call('filmTints', { files: l.map(f => path.join(dir, f)) }, { timeoutMs: 30000 + l.length * 200 })).steps ?? [], x, free));
    }
    return out.sort((p, q) => q.by - p.by);
  }

  const estimate = (n, ms = GUESS_MS) => Math.ceil(4 + n * ms / 1000);

  // x: what film.take adds to it: { back, watch, after, witness, sound: a file whose sound goes under the video, about,
  // over: { dir, plan: of film_reuse.mjs, rows: of that take, follows, rails: [who], sameAim: both cameras follow the same one, cuts } to take over what did not change in another take }.
  async function shoot(spec, x = {}) {
    if (!spec || typeof spec !== 'object') fail('film.shoot', KEYS);
    const { dryRun = false, rehearse = false, resume = false, settle = 'auto', maxSettle = 24, format = 'jpeg', quality = 92, maxWidth, attach, out, shows, hud = false } = spec;
    if (typeof hud !== 'boolean') fail('film.shoot', 'hud: true keeps the game\'s own signs in the pictures');
    const shot = Object.fromEntries(Object.entries(spec).filter(([k]) => !OWN.includes(k)));
    if (settle !== 'auto' && !(Number.isInteger(settle) && settle >= 0 && settle <= 240)) fail('film.shoot', 'settle is "auto" (until the picture stands still) or 0 to 240 game frames');
    if (!['jpeg', 'png'].includes(format)) fail('film.shoot', 'format is "jpeg" or "png"');
    // Only a shot that leaves the camera open needs the game to be asked what it sees now.
    let plan = planFilm(shot), view = null;
    if (!plan.ok && /^the camera (has no pos|needs a target)/.test(plan.errors[0] ?? '') && !s.offline) {
      const st = (await req('camera.status', {})).value;
      if (st?.pos && st?.rot) { view = { pos: st.pos, rot: st.rot, fov: st.fov ?? 50 }; plan = planFilm(shot, { view }); }
    }
    if (dryRun) {
      return plan.ok ? { state: 'valid', frames: plan.count, seconds: plan.seconds, fps: plan.fps, actors: plan.who.length, estimateS: estimate(plan.count), first: plan.frames[0].cam, last: plan.frames.at(-1).cam, warnings: plan.warnings }
        : { state: 'invalid', frames: 0, errors: plan.errors, warnings: plan.warnings };
    }
    if (!plan.ok) fail('film.shoot', plan.errors.join('; '));
    for (const w of plan.warnings) log(`film.shoot: ${w}`);
    const drawn = !rehearse;
    if (drawn && s.h?.simulator) fail('film.shoot', 'the simulator draws nothing: rehearse: true plays the shot and reads it back');
    if (drawn && !cap.built()) fail('film.shoot', 'the capture helper is not built (capture\\build.bat)');

    // What is there already.
    const dir = drawn ? path.resolve(String(out ?? cap.outPath(`film-${cap.stamp()}`))) : null;
    const list = dir && path.join(dir, 'frames.jsonl'), about = dir && path.join(dir, 'shot.json');
    const key = { hash: plan.hash, format, maxWidth: maxWidth ?? null, ...(hud ? { hud } : {}) };
    let done = new Map();
    if (dir) {
      const had = json(about);
      if (resume && !had) fail('film.shoot', `there is no take in ${dir} to go on with`);
      if (!resume && (had || pictures(dir).length)) fail('film.shoot', `${dir} has a take already: resume: true goes on with it, another out starts a new one`);
      if (had && JSON.stringify(had.key) !== JSON.stringify(key)) fail('film.shoot', `the take in ${dir} is of another shot (or another format or maxWidth), so its frames do not belong to this one`);
      done = new Map([...doneFrames(read(list))].filter(([, r]) => r.saved && r.confirmed && fs.existsSync(path.join(dir, r.file))));
    }
    const over = drawn && x.over || null, spans = over?.plan.film ?? [], from = spans[0]?.[0] ?? plan.count;
    const missing = plan.frames.map((_, n) => n).filter(n => !done.has(n) && (!over || n >= from));
    // Where the world runs, frame 100 is what the 99 before it have led to: they are played again, without pictures. Where it
    // stands still, the first one is: the camera gets used to the light there. And so are those that start something.
    const starts = new Set([0, ...plan.cues.map(c => c.frame)]);
    const play = !missing.length ? [] : plan.world === 'runs' ? plan.frames.map((_, n) => n).slice(0, missing.at(-1) + 1) : [...new Set([...[...starts].filter(n => n < missing.at(-1)), ...missing])].sort((a, b) => a - b);
    const ext = format === 'png' ? 'png' : 'jpg', wanted = new Set(missing), joins = over ? joiner({ cap, plan: over.plan, count: plan.count, cuts: over.cuts, from: over.dir, to: dir, bodies: n => bodiesIn(over.rows.get(n), plan.who.map(w => !(w instanceof Ped)), over.aspect), ext, quality }) : null;
    const more = n => (over ? { ...rails(plan, over, n), ...aims(plan, over, n) } : {});
    const left = (s.deadline - E.bridge.clock()) / 1000;
    if (play.length && estimate(play.length) > left) log(`film.shoot: ${play.length} frames may take ${estimate(play.length)} s and this script has ${Math.round(left)} s left: a take that is cut off goes on with resume: true and out: ${JSON.stringify(dir)}, and background: true gives a script more time.`);

    let status = { frames: [], confirmed: 0 }, helper = null, rows = new Map(), notReadBack = [], eyes = null;
    if (play.length) {
      const can = await ready('film.shoot', { kind: drawn ? 'exact' : 'play', count: wanted.size, fps: plan.fps, maxWidth, format, dir });
      for (const w of can.warnings) if (!plan.warnings.includes(w)) plan.warnings.push(w);
      const { body, notReadBack: not, params } = await setup(plan, x);
      notReadBack = not;
      if (drawn) await ask('frame.tap', { ms: 10000 }, { timeout: 20000 });  // a street that is still loading can stop the game for longer than 5 s
      const { film } = await ask('film.start', { ...params, total: play.length, world: plan.world, pictures: drawn, hud, settle: settle === 'auto' ? -1 : settle });
      plan.begun = true;
      const stop = async why => { await ended(film, why); if (helper) await cap.call('filmStop', { film: helper.film, waitMs: 5000 }, { timeoutMs: 8000 }).catch(() => {}); };
      let open = true;
      const watch = drawn && shows ? ctx.carry?.filming(shows, plan.fps, plan.frames) : null;  // vision_verdict.mjs
      (s.onFail ??= []).push(async () => { if (open) await stop('the script ended'); });
      try {
        if (drawn) {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(about, JSON.stringify({ key, fps: plan.fps, frames: plan.count, world: plan.world, ...(x.way ? { way: x.way } : {}) }));
          helper = await cap.call('filmStart', { pid: s.h.pid, take: film, dir, format, quality, settle: settle === 'auto' ? -1 : settle, maxSettle, ...(maxWidth ? { maxWidth } : {}) }, { timeoutMs: 20000 });
        }
        for (let i = 0; i < play.length; i += 100) await ask('film.add', { film, frames: play.slice(i, i + 100).map(n => wired(plan, body, n, !wanted.has(n), more(n))) }, { timeout: 15000 });
        const saved = () => new Set([...doneFrames(read(list))].filter(([, r]) => r.saved && r.confirmed).map(([n]) => n));
        let told = Date.now(), spoilt = null;
        for (let since = 0; ;) {
          status = await ask('film.status', { film, since });
          since = status.next;
          for (const f of status.frames) rows.set(f.frame, f);
          if (watch && status.state === 'filming') watch.at(play[Math.min(status.done, play.length - 1)]);
          if (['finished', 'stopped', 'failed'].includes(status.state) && since >= status.done) break;
          if (joins && !spoilt && status.state === 'filming') {
            const say = await joins.look(saved());
            if (say?.whole) { spoilt = say; await ask('film.stop', { film, why: say.whole }); }
            else if (say?.skip && say.skip[0] <= say.skip[1]) await ask('film.skip', { film, from: say.skip[0], to: say.skip[1] });
          }
          if (Date.now() - told > 20000 && status.done) { told = Date.now(); log(`film.shoot: ${status.done} of ${status.total} frames, ${Math.round(status.ms / status.done)} ms each.`); }
          await sleep(watch ? 90 : 200);
        }
        eyes = watch;
        if (helper) helper = await cap.call('filmStop', { film: helper.film, over: true, waitMs: 120000 }, { timeoutMs: 130000 });
        open = false;
        // The last pictures may have come after the last look.
        if (joins && !spoilt && status.state === 'finished') { const say = await joins.look(saved()); if (say?.whole) spoilt = say; }
        if (spoilt) return { spoilt, dir, tookS: Math.round(status.ms / 100) / 10, rows: [...rows.values()] };
      } catch (e) { await stop('the script failed'); open = false; throw e; }
    }
    const share = over && (!play.length || status.state === 'finished') ? await takeOver(over, joins, { list, about, rows, still: !play.length, head: { key, fps: plan.fps, frames: plan.count, world: plan.world, ...(x.way ? { way: x.way } : {}) } }) : null;
    const again = share ? share.flatMap((v, n) => (v ? [n] : [])) : missing;

    const files = dir ? doneFrames(read(list)) : new Map(), { all, problems, scenes, sounds } = everyFrame(plan, { rows, files, dir, share, about: x.about ?? null }), marks = all.map(r => r.mark);
    // The pose under the turns is the person's own, and it is theirs to move: said, because two takes then differ.
    if (status.restMovedDeg > 2) plan.warnings.push(`a person's own pose moved by ${Math.round(status.restMovedDeg * 10) / 10} degrees under the shot's turns during the take: for a pose that stands, play a clip at rate 0 first (anim.play(ped, dict, clip, { rate: 0, phase, durationMs: 600000 }))`);
    if (play.length && drawn && !hud && status.hud) plan.warnings.push(`the game's own signs (stars, texts, the small map) are in the pictures: ${status.hudWhy || 'they could not be hidden'}`);
    const unread = [...rows.values()].filter(r => r.unread).length;
    if (unread && !notReadBack.length) notReadBack.push(`something in ${unread} frames that the game gave no answer for`);
    const helperWhy = [helper?.why, helper?.lastError].filter(Boolean).join('; ');
    const ended = !play.length || status.state === 'finished', confirmed = all.length - problems.length;
    const first = files.get(0) ?? [...files.values()][0];
    const res = {
      state: ended && !problems.length ? (notReadBack.length ? 'partial' : 'verified') : confirmed ? 'partial' : 'failed',
      ...(ended && !problems.length && notReadBack.length ? { reason: 'filmed, but not all of it can be read back (notReadBack)' } : {}),
      ...(!ended ? { reason: [status.reason || `the take was ${status.state}`, /camera:active/.test(status.reason ?? '') ? 'cam.release() or the end of a timeline lets it go' : '', helperWhy].filter(Boolean).join('; '), ...(drawn && !over ? { goOn: `the same shot with out: ${JSON.stringify(dir)}, resume: true` } : {}) } : {}),
      ...(dir ? { dir } : {}), frames: plan.count, filmed: again.length, confirmed, problems: problems.slice(0, 20), ...(problems.length > 20 ? { moreProblems: problems.length - 20 } : {}),
      ...(drawn ? { steady: all.filter(r => r.steady).length } : {}), ...(notReadBack.length ? { notReadBack } : {}),
      worst: { mm: Math.max(0, ...all.map(r => r.offMm ?? 0)), deg: Math.max(0, ...all.map(r => r.offDeg ?? 0)), ...(plan.world === 'runs' ? { ms: Math.max(0, ...all.map(r => Math.abs(r.offMs ?? 0))) } : {}) },
      fps: plan.fps, seconds: plan.seconds, ...(first?.width ? { width: first.width, height: first.height } : {}),
      ...(play.length ? { tookS: Math.round(status.ms / 100) / 10, msPerFrame: Math.round(status.ms / play.length), again: status.again, ...(helper && status.again ? { why: { missed: helper.missed, notYetStill: helper.tooSoon } } : {}), gameFrameMs: status.gameFrameMs, ...(status.restMovedDeg !== undefined ? { ownPoseMovedDeg: status.restMovedDeg } : {}) } : {}),
      ...(helper?.measured ? { settle: { mean: helper.meanSettle, asked: settle, learned: helper.measured.settle, afterCut: helper.measured.settleAfterCut }, measured: helper.measured } : {}),
      ...(plan.cues.length ? { cues: status.cues } : {}), restored: !status.notRestored?.length, ...(status.notRestored?.length ? { notRestored: status.notRestored } : {}), warnings: plan.warnings,
    };
    if (dir && fs.existsSync(dir)) { res.report = path.join(dir, 'report.json'); fs.writeFileSync(res.report, JSON.stringify({ ...res, all }, null, 1)); }
    const there = drawn ? all.filter(r => files.get(r.frame)?.saved) : [];
    if (x.witness && drawn && ended && again.length) res.tints = await tints(plan, dir, files, again);
    if (drawn && there.length === plan.count && (spec.video ?? plan.count > 1)) res.video = (await video(dir, { fps: plan.fps, ...(x.sound ? { sound: x.sound } : {}) }).catch(e => ({ path: null, why: e.message }))).path ?? null;
    else if (drawn && plan.count > 1 && spec.video !== false) res.video = null;
    if (shows) res.verdict = eyes ? await eyes.end(Object.fromEntries(there.map(r => [r.frame, path.join(dir, files.get(r.frame).file)])), attach).catch(e => ({ verdict: 'look', failed: e.message })) : { verdict: 'look', notes: ['nothing was filmed now, so nothing was looked at'] };
    // A few to look at: a film nobody looked at is not checked.
    const want = drawn ? Math.min(6 - s.images.length, there.length, attach === false ? 0 : attach === true || attach === undefined ? 3 : attach) : 0;
    for (let i = 0; i < want; i++) {
      const row = there[want === 1 ? there.length - 1 >> 1 : Math.round(i * (there.length - 1) / (want - 1))];
      const im = await cap.call('file', { path: path.join(dir, row.file), maxWidth: 960, format: 'jpeg', quality: 80 }, { timeoutMs: 20000 }).catch(() => null);
      if (im?.data) s.images.push({ data: im.data, mimeType: im.mimeType || 'image/jpeg', note: `Frame ${row.frame} of ${plan.count} (${row.confirmed ? 'confirmed' : `NOT confirmed: ${row.why}`}).` });
    }
    return x.witness ? { ...res, rows: [...rows.values()].filter(q => q.frame < plan.count).sort((a, b) => a.frame - b.frame), cueRows: status.cues ?? [], marks, scenes, sounds, ...(over ? { again, joins: joins.told } : {}) } : res;
  }

  async function video(folder, { fps, out, maxWidth, megabits, sound } = {}) {
    const dir = path.resolve(String(folder?.dir ?? folder)), files = pictures(dir);
    if (!files.length) fail('film.video', `there are no numbered pictures in ${dir}`);
    const gap = files.findIndex((f, i) => parseInt(f, 10) !== i);
    if (gap >= 0) fail('film.video', `picture ${gap} is missing in ${dir}: film.shoot with resume: true films what is not there`);
    const rate = fps ?? json(path.join(dir, 'shot.json'))?.fps ?? 30;
    const r = await cap.call('filmVideo', { files: files.map(f => path.join(dir, f)), out: path.resolve(String(out ?? path.join(dir, 'film.mp4'))), fps: rate, ...(maxWidth ? { maxWidth } : {}), ...(megabits ? { megabits } : {}), ...(sound ? { sound: path.resolve(String(sound?.video ?? sound?.path ?? sound)) } : {}) }, { timeoutMs: 30000 + files.length * 400 });
    return { path: r.path, width: r.width, height: r.height, fps: r.fps, pictures: r.pictures, encoder: r.encoder, file: r.file, ms: r.ms };
  }

  // Stops a take after something went wrong, and waits until the scene is back: what comes next may be another take.
  async function ended(film, why) {
    try {
      let v = await E.bridge.request('film.stop', { film, why }, { timeout: 4000 });
      for (const till = Date.now() + 10000; v && ['starting', 'measuring', 'ready', 'playing', 'filming', 'restoring'].includes(v.value?.state) && Date.now() < till;) { await sleep(100); v = await E.bridge.request('film.status', { film, since: 0 }, { timeout: 4000 }); }
    } catch { /* the game went away: nothing is left to stop */ }
  }

  // The same plan at its own speed: everything stands first, then a recording is asked to begin a moment from now and the shot with it.
  // record: { out, maxWidth, sheetFrames, sheetWidth, attach } or null.
  async function live(plan, x = {}) {
    const { notReadBack, params } = await setup(plan, x);
    const { film } = await ask('film.start', { ...params, total: plan.count, world: 'runs', live: true, pictures: false, hud: !!x.hud, ...(x.eyesMs !== undefined ? { eyesMs: x.eyesMs } : {}) });
    plan.begun = true;
    let open = true, clip = null, status = null;
    const stop = async why => { open = false; await ended(film, why); if (clip) await globals.capture.stop(clip.clip, { sheetFrames: 0 }).catch(() => {}); clip = null; };
    (s.onFail ??= []).push(async () => { if (open) await stop('the script ended'); });
    const rows = new Map(), over = v => ['finished', 'stopped', 'failed'].includes(v.state);
    try {
      for (let i = 0; i < plan.count; i += 100) await ask('film.add', { film, frames: plan.frames.slice(i, i + 100).map((_, k) => wired(plan, [], i + k, false)) }, { timeout: 15000 });
      while (!over(status = await ask('film.status', { film, since: 0 })) && status.state !== 'ready') await sleep(50);
      if (status.state !== 'ready') fail('film.take', status.reason || `the take was ${status.state}`);
      const lagMs = Math.round(LAG_FRAMES * status.gameFrameMs);
      if (x.record) clip = await globals.capture.start({ maxSeconds: plan.seconds + 5, fps: plan.fps, overlay: false, leadMs: 600, count: plan.count, frames: x.record.from, out: x.record.out, maxWidth: x.record.maxWidth });
      const told = Date.now(), go = await ask('film.go', { film, ...(clip ? { atClockMs: clip.startClockMs - lagMs } : {}) });
      const along = x.along?.((clip ? clip.startClockMs - lagMs : go.nowClockMs) + plan.seconds * 1000 - 50);  // the judge of its pictures, while it plays (vision_verdict.mjs)
      for (let since = 0; ;) {
        status = await ask('film.status', { film, since });
        since = status.next;
        for (const f of status.frames) rows.set(f.frame, f);
        if (over(status) && since >= status.done) break;
        await sleep(100);
      }
      let recorded = null;
      if (clip) {
        const left = clip.startClockMs + plan.seconds * 1000 + 150 - (go.nowClockMs + (Date.now() - told));
        if (left > 0) await sleep(left);
        const c = clip; clip = null;
        recorded = await globals.capture.stop(c.clip, { sheetFrames: x.record.sheetFrames ?? 0, sheetWidth: x.record.sheetWidth ?? 1280, attach: x.record.attach !== false });
      }
      open = false;
      const looked = await along;
      return { status, rows: [...rows.values()], notReadBack, recorded, lagMs, ...(looked ? { looked } : {}) };
    } catch (e) { await stop('the script failed'); throw e; }
  }

  const takes = shotTakes(ctx, { cap, shoot, live, json, fail, ready });
  return { globals: { film: {
    shoot: spec => shoot(spec), video, ...takes,
    async status() {
      const v = await ask('film.status', { since: 0 }), last = v.done > 5 ? await ask('film.status', { film: v.film, since: v.done - 5 }) : v;
      const each = v.done ? v.ms / v.done : 0;
      return { film: v.film, state: v.state, ...(v.reason ? { reason: v.reason } : {}), total: v.total, done: last.done, confirmed: last.confirmed, again: last.again, msPerFrame: Math.round(each), secondsLeft: v.state === 'filming' ? Math.ceil((v.total - v.done) * each / 1000) : 0, frames: last.frames };
    },
    async stop() { const v = await ask('film.stop', {}); for (let i = 0; i < 50; i++) { const n = await ask('film.status', { film: v.film }); if (['finished', 'stopped', 'failed'].includes(n.state)) return { film: n.film, state: n.state, done: n.done, total: n.total, restored: !n.notRestored.length, ...(n.notRestored.length ? { notRestored: n.notRestored } : {}) }; await sleep(100); } return { film: v.film, state: 'dispatched' }; },
    async takes() {
      const root = path.dirname(cap.outPath('film-x'));
      let names = [];
      try { names = fs.readdirSync(root); } catch { /* nothing yet */ }
      const takes = names.map(n => path.join(root, n)).map(dir => ({ dir, about: json(path.join(dir, 'shot.json')) })).filter(t => t.about)
        .map(({ dir, about }) => { const d = [...doneFrames(read(path.join(dir, 'frames.jsonl'))).values()]; if (about.way && about.way !== 'exact') return { dir, way: about.way, frames: about.frames, done: about.frames, confirmed: about.confirmed ?? 0, fps: about.fps, at: fs.statSync(dir).mtimeMs }; return { dir, way: 'exact', frames: about.frames, done: d.filter(r => r.saved).length, confirmed: d.filter(r => r.saved && r.confirmed).length, fps: about.fps, at: fs.statSync(dir).mtimeMs }; })
        .sort((a, b) => b.at - a.at);
      return { takes: takes.slice(0, 50).map(({ at, ...t }) => ({ ...t, described: !!json(path.join(t.dir, 'report.json'))?.desc })) };
    },
    async compare(a, b) {
      const [x, y] = [a, b].map(f => path.resolve(String(f?.dir ?? f))), [p, q] = [x, y].map(pictures), both = p.filter(f => q.includes(f));
      if (!both.length) fail('film.compare', 'the two folders have no pictures of the same numbers');
      const r = await cap.call('filmCompare', { a: both.map(f => path.join(x, f)), b: both.map(f => path.join(y, f)) }, { timeoutMs: 30000 + both.length * 1000 });
      const perFrame = r.frames.map((f, i) => ({ frame: parseInt(both[i], 10), ...f })), ok = perFrame.filter(f => !f.error), by = [...ok].sort((m, n) => m.psnr - n.psnr);
      return { frames: ok.length, ...(p.length !== q.length ? { onlyInOne: p.length + q.length - 2 * both.length } : {}), mean: Math.round(ok.reduce((n, f) => n + f.mean, 0) / Math.max(1, ok.length) * 100) / 100, worstFrame: by[0] ?? null, psnr: { least: by[0]?.psnr ?? null, middle: by[by.length >> 1]?.psnr ?? null }, perFrame };
    },
  } } };
}

const HERE = `const me0 = await me.pos(), at = [me0[0] + 3, me0[1] + 3, me0[2]];`;
export const checks = [
  ...takesChecks,
  { name: 'film: a wrong shot is told before anything is touched, and a right one is measured', code: `
      const at = await me.pos(), good = { seconds: 1, camera: [{ at: 0, pos: [0, 0, 5], target: [0, 9, 5] }, { at: 0.9, pos: [2, 0, 5], target: [0, 9, 5] }] };
      const a = await film.shoot({ ...good, dryRun: true }), b = await film.shoot({ ...good, fps: 0, dryRun: true }), c = await film.shoot({ ...good, camera: { pos: [0, 0], target: at }, dryRun: true });
      let thrown = ""; try { await film.shoot({ ...good, camera: [] , frame: 3 }); } catch (e) { thrown = e.message; }
      return a.state === "valid" && a.frames === 30 && b.state === "invalid" && /fps/.test(b.errors[0]) && c.state === "invalid" && /pos/.test(c.errors[0]) && /no option "frame"; here it is "frames"/.test(thrown);` },
  { name: 'film: a rehearsal sets and reads back every frame, and puts the scene back', changes: true, timeoutS: 60, code: `${HERE}
      const car = await spawn.vehicle("bogan", { inside: false, keepPrevious: true });
      try {
        const was = await car.pos(), hour = await native.call("GET_CLOCK_HOURS");
        const r = await film.shoot({ rehearse: true, frames: 20, fps: 20, camera: [{ frame: 0, pos: [at[0], at[1] - 6, at[2] + 2], target: at }, { frame: 19, pos: [at[0] + 6, at[1], at[2] + 2], target: at }],
          actors: [{ who: car, keys: [{ frame: 0, pos: [was[0], was[1], was[2] + 1], heading: 350 }, { frame: 19, pos: [was[0] + 2, was[1], was[2] + 2], heading: 20 }] }], time: [{ frame: 0, value: 9 }, { frame: 19, value: 10 }] });
        await sleep(300);
        const now = await car.pos(), back = await native.call("GET_CLOCK_HOURS"), cams = (await cam.status()).value;
        log(r, was, now);
        return r.state === "verified" && r.confirmed === 20 && r.worst.mm < 10 && r.restored && Math.hypot(now[0] - was[0], now[1] - was[1]) < 0.3 && back === hour && !cams.rendering;
      } finally { await car.delete(); }` },
  { name: 'game: a filmed person with moving bones is confirmed in every frame, comes out the same twice, and a stopped take goes on', in: ['game'], changes: true, timeoutS: 150, code: `${HERE}
      const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at, hold: true });
      try {
        // Somebody who only stands sways, and two takes differ by that: held still by a clip that does not run.
        await sleep(1000); await anim.play(p, "ambient@scenarios@stand@applysuntanlotion@male_a@average@idles@idle_lo", "idle_c", { rate: 0, durationMs: 200000 }); await sleep(800);
        const o = await p.pos(), to = [o[0], o[1], o[2] + 0.3], shot = { frames: 24, maxWidth: 640, attach: false, camera: [{ frame: 0, pos: [o[0], o[1] - 2.4, o[2] + 0.5], target: to, fov: 45 }, { frame: 23, pos: [o[0] + 1.4, o[1] - 2, o[2] + 0.5], target: to, fov: 45 }],
          actors: [{ who: p, keys: [{ frame: 0, bones: { rightUpperArm: [0, 0, 0], head: [0, 0, 0] } }, { frame: 23, bones: { rightUpperArm: [0, -70, 0], head: [0, 0, 25] } }] }] };
        const a = await film.shoot(shot), b = await film.shoot(shot), same = await film.compare(a, b), slower = await film.video(b.dir, { fps: 12 });
        const going = film.shoot(shot).catch(e => ({ error: e.message }));
        await until(async () => { const s = await film.status(); return s.state === "filming" && s.done >= 5 && s.done < 20; }, { timeout: 20000 });
        const stopped = await film.stop(), cut = await going, on = await film.shoot({ ...shot, out: cut.dir, resume: true });
        // What the turns leave behind is read by another call than the one that filmed: the arm hangs again.
        await sleep(300); const now = await p.pos(), speed = await native.call("_GET_SCRIPT_TIME_SCALE");
        log({ ...a, measured: 0 }, { mean: same.mean, psnr: same.psnr }, slower, stopped, { state: cut.state, confirmed: cut.confirmed }, { state: on.state, filmed: on.filmed, confirmed: on.confirmed }, speed);
        return a.state === "verified" && b.confirmed === 24 && a.steady === 24 && !!a.video && same.psnr.least > 25 && slower.pictures === 24 && slower.fps === 12 && cut.state === "partial" && cut.confirmed < 24 && on.filmed === 24 - cut.confirmed && on.state === "verified" && a.restored && Math.hypot(...now.map((v, i) => v - o[i])) < 0.1;
      } finally { await p.delete(); }` },
  // A star of the police blinks at the top right. The camera looks down at the ground, which is the same in both takes.
  { name: 'game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs', in: ['game'], changes: true, timeoutS: 60, code: `${HERE}
      const shot = { frames: 10, fps: 25, maxWidth: 960, format: "png", video: false, attach: false, camera: { pos: [at[0], at[1] - 5, at[2] + 6], target: at, fov: 45 } }, pic = (r, i) => r.dir + "/" + String(i).padStart(5, "0") + ".png";
      const places = { star: [0.955, 0.02, 0.995, 0.065], map: [0.01, 0.82, 0.18, 0.98], text: [0.4, 0.935, 0.6, 0.975] };
      let text = null;
      try {
        await law.setWanted(1, { hold: true, seconds: 60 }); text = await hud.objective("Auteur check of the signs", { seconds: 40 }); await sleep(1500);
        const shown = await film.shoot({ ...shot, hud: true }), hidden = await film.shoot(shot), again = await film.shoot({ ...shot, hud: true });
        const apart = (a, b, box) => Math.max(...Array.from({ length: 10 }, (_, i) => vision.diff(pic(a, i), pic(b, i), box, { threshold: 60 }).fraction)), r = {};
        for (const [k, box] of Object.entries(places)) r[k] = { hides: apart(shown, hidden, box), back: apart(hidden, again, box) };
        r.elsewhere = apart(shown, hidden, [0.25, 0.3, 0.6, 0.9]);
        log(r, { warnings: hidden.warnings, dirs: [shown.dir, hidden.dir, again.dir] });
        await expect("each of the three signs is in the one and not in the other", r.star.hides > 0.03 && r.map.hides > 0.2 && r.text.hides > 0.02);
        await expect("they are back for the next take", r.star.back > 0.03 && r.map.back > 0.2 && r.text.back > 0.02);
        await expect("the rest of the picture is the same: " + r.elsewhere, r.elsewhere < 0.02);
        return (await hud.visible()).visible === true;
      } finally { if (text) await hud.clear(text).catch(() => {}); await law.release().catch(() => {}); await law.clear().catch(() => {}); }` },
  // Eight people, because their bones arrive at different times: one waits for the other, and all go on with their own pose
  // meanwhile. Then somebody turns one bone three degrees further than the shot, again and
  // again: a frame may still be filmed between two of those, but only by taking it anew.
  { name: 'game: eight people whose own poses go on are confirmed in every frame, and a bone that somebody else turns does not go unnoticed', in: ['game'], changes: true, timeoutS: 100, code: `${HERE}
      const models = ["s_m_x_aa_officeworkermid_00", "a_m_x_aa_activewear_casual_mixed_mid_00", "a_f_x_aa_activewear_casual_mixed_mid_00", "s_f_x_aa_officeworkermid_00", "a_m_x_aa_tourist_mixed_mixed_mid_00", "s_m_x_aa_officeworkercasual_00", "s_f_x_aa_officeworkercasual_00", "cs_mandy"];
      const all = await Promise.all(models.map((m, i) => spawn.ped(m, { at: [at[0] + i % 4 * 1.3, at[1] + (i > 3 ? 1.3 : 0), at[2]], hold: true })));
      try {
        await sleep(1500);
        const o = await all[0].pos(), camera = { pos: [o[0], o[1] - 2.4, o[2] + 0.5], target: [o[0], o[1], o[2] + 0.3], fov: 45 };
        const shot = (who, frames, y) => ({ frames, camera, maxWidth: 320, video: false, attach: false, actors: who.map(p => ({ who: p, keys: [{ frame: 0, bones: { rightUpperArm: [0, 0, 0], head: [0, 0, 0] } }, { frame: frames - 1, bones: { rightUpperArm: [0, y, 0], head: [0, 0, 0] } }] })) });
        const a = await film.shoot({ ...shot(all, 12, -45), rehearse: true });
        let on = true;
        const going = film.shoot(shot([all[0]], 4, 0)).catch(e => ({ state: "failed", reason: e.message })).finally(() => { on = false; });
        while (on) await all[0].pose({ rightUpperArm: [0, 3, 0] });
        const b = await going;
        log({ state: a.state, confirmed: a.confirmed, worst: a.worst, own: a.ownPoseMovedDeg, problems: a.problems.slice(0, 3) }, { state: b.state, confirmed: b.confirmed, again: b.again, worst: b.worst, reason: b.reason, problems: b.problems?.slice(0, 2) });
        return a.state === "verified" && a.confirmed === 12 && (b.again > 0 || b.state !== "verified");
      } finally { await Promise.all(all.map(p => p.delete())); }` },
];
