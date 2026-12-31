// A whole performance as one clip: walks, turns, seats, gestures and a face in one animation that carries the person over the ground itself.
//
// How it works. performance-steps.mjs makes pieces of the game's own clips of what is asked for, performance-plan.mjs lays them on a path
// and sets every foot down in one place, and the result is a clip like any other (own_clips.mjs), with the path in it: the game moves the person as it
// plays. Everything is known before it plays, so where someone is at any time is only looked up.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ClipError, clipOf, joaat, pack, writeInto } from '../clip-pack.mjs';
import { DIR, clipSource } from '../clip-source.mjs';
import * as P from '../performance-plan.mjs';
import { PACES, PART_NAMES, direct, layers, library, sized } from '../performance-steps.mjs';
import { BODY, FACE, boneOf, make, timed, turned } from './own_clips.mjs';

export const api = [
  { name: 'anim.compose', sig: 'await anim.compose({ who, steps, over, face, with: { who, right = 0.8, ahead = 0, over, face }, at, heading, ground = true }, { as, save, load = true } = {})',
    returns: '{ name, seconds, metres, begin: { pos, heading }, end: { pos, heading }, steps: [{ step, do, from, to, metres? }], people: [{ who, dict, clip, size, begin }], slideM, notes, at(t, person), play({ from, rate, wait, measure }), show(t), stop(), unload(), state }',
    changes: 'adds a clip to a loaded animation dictionary, in memory only; nobody moves until play()', required: ['state', 'seconds', 'people'],
    tags: ['performance', 'whole performance', 'one animation', 'walk', 'walk and turn', 'walk to the bench and sit', 'walking animation', 'root motion', 'foot slide', 'choreography', 'acting', 'actor', 'walk in step', 'two people walk together', 'side by side', 'path', 'waypoints', 'gesture while walking', 'where will they be', 'timing', 'scrub', 'compose animation', 'blend animations', 'sequence of clips'],
    summary: 'One animation of a whole performance: walk a path, slow down, turn, sit on a bench, gesture, talk. The clip carries the person over the ground, with every foot set down in one place, and where they are at any time is known before it plays. Then r.play(). ' +
      `steps, in order: { walk: metres | [x, y, z] | [[x, y, z], ...], pace: ${Object.keys(PACES).map(p => `"${p}"`).join(' | ')} | m/s, bend: degrees along an arc, heading: at its end, round: metres of a corner }, { turn: "left" | "right" | "around" | degrees, left positive }, { face: heading | point }, { stand: seconds }, { sit: point on the seat, heading: where one looks who sits, seconds, on: true to sit there from the beginning } or { sit: a free bench of (await world.activity()).free }, { clip: { dict, clip }, from, seconds, rate, arrive: { at, heading } }; after sit a clip is played on that seat, whatever height it was made for. A point is also { ahead, left | right } in metres from the beginning. Walks that follow each other are one walk. A turn before a walk another way, the walk to a seat and standing up from it are put in by themselves. ` +
      `over, on top of the steps: { at: seconds, step?: count from there, clip: { dict, clip }, part: ${PART_NAMES.map(p => `"${p}"`).join(' | ')}, seconds, fade } or { at, seconds, bones: { rightUpperArm: { 0: [0, 0, 0], 0.5: [0, -80, 0] } } } in degrees as in anim.load. face: { jaw: { 0: 0, 0.4: 0.6 } } over the whole time, as in anim.load. ` +
      'who: a person, who begins where they stand (or at and heading), or "female" | "male" to plan without a game. with: a second person who keeps that place beside the first, in step, with an over and a face of their own. ground: false takes the floor as flat, a number as flat at that height; otherwise it is read along the way, so steps and slopes fit. as: its name. save: also write a .zcd, which anim.load takes. load: false only plans.',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00"); const r = await anim.compose({ who: p, steps: [{ walk: 4, bend: 40 }, { walk: 1.5, pace: "slow" }, { turn: "left" }, { stand: 3 }], over: [{ step: 3, at: 0.3, seconds: 2, bones: { rightUpperArm: [0, -70, 0] } }] }); await r.play(); return [r.seconds, r.at(2.5), r.end]' },
];

// What the game showed against the plan. rows: [{ ms, read: [hips, left toe, right toe] a person }]. When the clip began is not among the readings,
// so the beginning and the speed (within 4% of the game's clock) that fit hips and feet best count, one for everybody: who lags behind the other shows as a distance.
export function judge(act, rows, { t0 = 0, rate = 1, list }) {
  const last = act.people[0].move.length - 1, flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const planned = (track, x) => { const a = Math.max(0, Math.min(last - 1, Math.floor(x))), f = Math.max(0, Math.min(1, x - a)); return track[a].map((v, k) => v + (track[a + 1][k] - v) * f); };
  if (rows.length < 10) return { state: 'failed', reason: 'the game was not read while it played' };
  const frameOf = (ms, begin) => (t0 + (ms - begin) / 1000 * rate * speed) * P.FPS;
  const errors = begin => { const out = []; for (const r of rows) { const x = frameOf(r.ms, begin); if (x < 0 || x > last) continue; list.forEach((a, i) => out.push(flat(r.read[3 * i], planned(a.hips, x)))); } return out; };
  // How badly a beginning and a speed fit: all readings count, so that none is left out by it, and one far off counts no more than 0.3 m.
  const toes = list.map(a => [0, 1].map(s => a.toes.map(t => t[s]))), every = Math.max(1, Math.floor(rows.length / 200)), some = rows.filter((_, i) => i % every === 0);
  const misfit = begin => some.reduce((n, r) => { const x = Math.max(0, Math.min(last, frameOf(r.ms, begin))); return n + list.reduce((m, a, i) => m + Math.min(0.3, flat(r.read[3 * i], planned(a.hips, x))) + Math.min(0.3, flat(r.read[3 * i + 1], planned(toes[i][0], x))) + Math.min(0.3, flat(r.read[3 * i + 2], planned(toes[i][1], x))), 0); }, 0);
  const mean = l => l.reduce((n, v) => n + v, 0) / (l.length || 1);
  let begin = rows[0].ms, best = Infinity, speed = 1;
  // First when it began, then how fast it went against the game's clock, a little at a time.
  for (const [step, wide, paces] of [[40, 2000, [1]], [10, 60, [0.96, 0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03, 1.04]], [5, 60, [-0.0075, -0.005, -0.0025, 0, 0.0025, 0.005, 0.0075]]]) {
    const middle = step === 40 ? rows[0].ms + wide : begin, near = step === 5 ? speed : 0; let found = [begin, speed];
    for (const p of paces) { speed = near + p; for (let b = middle - wide; b <= middle + wide; b += step) { const m = misfit(b); if (m < best) { best = m; found = [b, speed]; } } }
    [begin, speed] = found;
  }
  const off = errors(begin).sort((a, b) => a - b), slid = [];
  let gap = 0, seen = 0;
  for (const r of rows) { const x = frameOf(r.ms, begin); if (x < 0 || x > last) continue; seen++; if (list.length > 1) gap = Math.max(gap, Math.abs(flat(r.read[0], r.read[3]) - flat(planned(list[0].hips, x), planned(list[1].hips, x)))); }
  list.forEach((a, i) => a.down.forEach((spans, s) => spans.forEach(([u, v]) => {
    const at = rows.filter(r => { const x = frameOf(r.ms, begin); return x >= (u || 2) + 1 && x <= v - 1; }).map(r => r.read[3 * i + 1 + s]);
    if (at.length > 2) slid.push({ person: i, foot: s ? 'right' : 'left', at: r3(u / P.FPS), movedM: Math.max(...at.map(p => flat(p, at[0]))) });
  })));
  slid.sort((a, b) => b.movedM - a.movedM);
  // In how many of its frames the game took each of them on in the clip: r.phases is how far everybody's clip is, where it was read.
  const during = rows.filter(r => { const x = frameOf(r.ms, begin); return r.phases && x > 2 && x < last - 2; }), share = i => { let on = 0, n = 0; during.forEach((r, k) => { if (k && r.ms > during[k - 1].ms) { n++; if (Math.abs(r.phases[i] - during[k - 1].phases[i]) > 1e-6) on++; } }); return n > 10 ? on / n : 1; };
  const animated = Math.min(...list.map((_, i) => share(i))), rare = animated < 0.95;
  const pathM = off.at(-1) ?? 9, footM = slid[0]?.movedM ?? 0, good = pathM <= 0.1 && footM < 0.03 && gap <= 0.05;
  return { state: good ? 'verified' : 'partial', frames: seen, speed: r3(speed), pathM: { most: r3(pathM), mean: r3(mean(off)) }, footM: { most: r3(footM), steps: slid.length, ...(slid[0] && { at: slid[0].at, foot: slid[0].foot }) }, ...(list.length > 1 && { apartM: r3(gap) }), ...(rare && { animated: Math.round(animated * 100) / 100 }), ...(good ? {} : { reason: `most off: ${r3(pathM)} m from the path (0.1 is the limit), ${r3(footM)} m of a standing foot (0.03)${list.length > 1 ? `, ${r3(gap)} m in the distance between the two (0.05)` : ''}${rare ? `. ${UNSEEN}` : ''}` }) };
}

const UNSEEN = 'The game moved them on in the clip only now and then, as it does with people who are out of the picture or far from the camera: there it loses a part of the way. Keep them in the picture, or film with show(t)';
const r3 = v => (Array.isArray(v) ? v.map(r3) : Math.round(v * 1000) / 1000 + 0), turnOf = h => Math.round(((h % 360) + 360) % 360 * 10) / 10;

export function install(ctx) {
  const { E, GtaError, Ped, globals, handleOf, typed, point, sleep } = ctx;
  const source = clipSource({ GtaError }), libs = (E.performancePieces ??= new Map()), kept = (E.performances ??= new Map());
  const un = v => (v && typeof v === 'object' && 'value' in v ? v.value : v), batch = async list => (await globals.native.batch(list)).map(un);
  const said = async f => { try { return await f(); } catch (e) { if (e instanceof ClipError) throw new GtaError('anim.compose: ' + e.message); throw e; } };

  // The pieces for a person of that size.
  const libOf = size => { if (!libs.has(size)) { if (libs.size > 5) libs.delete([...libs.keys()].at(-1)); libs.set(size, library(source, size)); } return libs.get(size); };
  // How large someone is: their leg bones as they are now against those of the skeleton. The game makes all they do larger by it.
  const LEGS = ['L', 'R'].flatMap(s => ['THIGH', 'CALF', 'FOOT'].map(b => `SKEL_${s}_${b}`));
  async function sizeOf(ped, sex) {
    const legs = await libOf(1).legs(sex), bones = await batch(LEGS.map(b => ['GET_ENTITY_BONE_INDEX_BY_NAME', ped, { hash: b }])), at = await batch(bones.map(b => ['GET_WORLD_POSITION_OF_ENTITY_BONE', ped, b]));
    if (!at.every(p => Array.isArray(p))) return 1;
    const long = [0, 1, 3, 4].reduce((n, i) => n + Math.hypot(...at[i].map((v, k) => v - at[i + 1][k])), 0), own = legs.reduce((n, l) => n + Math.hypot(...l[3].t) + Math.hypot(...l[4].t), 0), size = Math.round(long / own * 1000) / 1000;
    return size > 0.6 && size < 1.6 ? size : 1;
  }

  // ---- The ground: heights of the floor along the way, a stretch at a time, each looked for near the height of the one before.
  // wait: somewhere the ground may still have to load.
  async function floorAt(points, near, wait = false) {
    const out = [];
    for (let i = 0; i < points.length; i += 5) {
      const part = points.slice(i, i + 5), seen = await Promise.all(part.map(([x, y]) => globals.world.raycast([x, y, near + 0.75], [x, y, near - (wait ? 2.5 : 1.1)], { flags: 'map,objects', ...(wait && { load: true }) }).then(r => (r.hit ? r.pos[2] : null), () => null)));
      part.forEach(([x, y], k) => { if (seen[k] !== null) { out.push([x, y, seen[k]]); near = seen[k]; } });
    }
    return out;
  }
  // The height at a point, from the nearest that was measured.
  const nearest = (list, most) => (x, y) => { let best = null, d = most * most; for (const q of list) { const e = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (e < d) { d = e; best = q[2]; } } return best; };

  // One person of the performance: the poses, the path and the plants.
  async function shape(row, own, lead, over, measured) {
    // The middle of a person who stands is 1 m over the floor, times their size.
    const legs = await own.lib.legs(own.sex), stands = own.size, fit = own === lead ? null : sized(row, await lead.lib.legs(lead.sex), legs, own.size - lead.size), all = fit ? [fit, ...over] : over;
    let r = P.settle(row, legs, { over: all });
    if (measured) {
      const plants = r.steps.flatMap(l => l.map(f => f)).sort((a, b) => a.from - b.from), exact = [];
      for (const f of plants) { const near = measured(f.p[0], f.p[1]) ?? f.p[2] - stands; exact.push(...await floorAt([[f.p[0], f.p[1]]], near)); }
      const own = nearest(exact, 0.12), z = (x, y) => own(x, y) ?? measured(x, y);
      r = P.settle(row, legs, { over: all, ground: (x, y) => { const h = z(x, y); return h === null ? null : h + stands; } });
    }
    return { ...r, legs };
  }

  async function compose(spec = {}, opts = {}) {
    const extra = [...Object.keys(spec).filter(k => !['who', 'steps', 'over', 'face', 'with', 'at', 'heading', 'ground'].includes(k)), ...Object.keys(opts).filter(k => !['as', 'save', 'load'].includes(k))];
    if (extra.length) throw new GtaError(`anim.compose: unknown ${extra.join(', ')}. It takes { who, steps, over, face, with, at, heading, ground } and { as, save, load }.`);
    const { who, steps, over = [], face, with: other } = spec, { as, save } = opts, live = who instanceof Ped;
    if (!live && who !== 'female' && who !== 'male') throw new GtaError('anim.compose: who is a person (await spawn.ped(...), or me), or "female" or "male" to plan without a game.');
    if (as !== undefined && !/^[\w@.-]{1,70}$/.test(as)) throw new GtaError('anim.compose: as is a name: letters, numbers and _, up to 70');
    if (other && (typeof other !== 'object' || (other.who !== 'female' && other.who !== 'male' && !(other.who instanceof Ped)))) throw new GtaError('anim.compose: with is { who, right, ahead }: a second person, and where they are beside the first in metres');
    const cast = [who, ...(other ? [other.who] : [])];
    const sexes = await Promise.all(cast.map(async p => (typeof p === 'string' ? p : (await batch([['IS_PED_MALE', p]]))[0] ? 'male' : 'female')));
    // Where it begins: the middle of the person, as pos() gives it.
    const now = live ? { p: await who.pos(), h: await who.heading() } : { p: [0, 0, 1], h: 0 }, begin = { p: spec.at !== undefined ? await point(spec.at) : now.p, h: spec.heading ?? now.h };
    if (!Number.isFinite(begin.h)) throw new GtaError('anim.compose: heading is degrees');
    begin.p = [...begin.p]; if (begin.p.length < 3) begin.p.push(now.p[2]);
    const notes = [], floorZ = typeof spec.ground === 'number' ? spec.ground : null, useGround = live && spec.ground !== false && floorZ === null;
    if (spec.ground !== undefined && typeof spec.ground !== 'boolean' && !Number.isFinite(floorZ)) throw new GtaError('anim.compose: ground is true, false or the height of a flat floor');
    const them = await Promise.all(cast.map(async (p, i) => { const size = typeof p === 'string' ? 1 : await sizeOf(p, sexes[i]); return { sex: sexes[i], size, lib: libOf(size) }; })), stands = them[0].size, lower = other ? them[1].size - stands : 0;
    let first = null;
    if (floorZ !== null) begin.p[2] = floorZ + stands;
    if (useGround) {
      first = (await floorAt([[begin.p[0], begin.p[1]]], begin.p[2] - 1, true))[0]?.[2] ?? null;
      if (first === null) notes.push('no floor was found where it begins (it may not be loaded), so the ground is taken as flat');
      else begin.p[2] = first + stands;
    }
    return await said(async () => {
      const { sex: lead, lib } = them[0], mate = other ? { right: other.right ?? 0.8, ahead: other.ahead ?? 0 } : null, add = mate && { p: [mate.right, mate.ahead, 0], h: 0 }, directed = await direct(await placed(steps), begin, lead, lib, mate);
      let laid = P.lay(directed.steps, begin), measured = null;
      if (first !== null) {
        const way = row => { const pts = [row[0].at.p]; for (const f of row) if (Math.hypot(f.at.p[0] - pts.at(-1)[0], f.at.p[1] - pts.at(-1)[1]) > 0.12) pts.push(f.at.p); return pts; };
        const list = await floorAt(way(laid.row), first);
        if (other) list.push(...await floorAt(way(P.beside(laid.row, add, null, lower)), first));
        measured = nearest(list, 0.4);
        const height = up => (x, y) => { const z = measured(x, y); return z === null ? null : z + up; };
        laid = P.lay(directed.steps, begin, { height: height(stands) });
        if (other) laid.second = P.beside(laid.row, add, height(them[1].size), lower);
      } else if (other) laid.second = P.beside(laid.row, add, null, lower);
      const seconds = (laid.row.length - 1) / P.FPS, base = await source.base(BODY, false), faces = [face, other?.face];
      // Said before anything is loaded.
      for (const f of faces) if (f) make({ seconds, fps: P.FPS, face: f }, (await source.base(FACE, true)).parts);
      for (const m of laid.marks) for (const x of m.stretched ?? []) if (x < 0.8 || x > 1.25) notes.push(`step ${m.step}: the walk of ${m.metres.toFixed(1)} m needs steps ${x.toFixed(2)} times as long as usual; ${m.metres < 1 ? 'a walk of a metre or more looks better' : 'another length fits better'}`);
      const people = [];
      for (const [i, own] of them.entries()) {
        const row = i ? laid.second : laid.row, on = await layers(i ? other.over ?? over : over, { sex: own.sex, lib: own.lib, marks: laid.marks, seconds, turned, boneOf, timed });
        const made = await shape(row, own, them[0], on, measured), start = made.move[0], c = P.clipFrom(base.parts, made, start, own.size), slid = P.slide(made, made.legs).mostM, all = c.animations;
        if (made.worst > 0.03) notes.push(`${i ? 'the second person' : 'the person'}: a foot is ${Math.round(made.worst * 100)} cm from where it should stand at worst`);
        const id = crypto.createHash('sha256').update(pack(clipOf('x', all, c.tags)).file).digest('hex').slice(0, 8), clip = `${as ?? 'act_' + id}${i ? '_b' : ''}`;
        const file = save ? path.resolve(i ? save.replace(/(\.zcd)?$/i, '_b.zcd') : save.replace(/(\.zcd)?$/i, '.zcd')) : path.join(DIR, `act-${process.pid}-${id}.zcd`);
        const wants = live && opts.load !== false;
        let loaded = null;
        if (save || wants) {
          fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, writeInto(base.file, base.clip, all, c.tags));
          try { if (wants) loaded = await globals.anim.load(file, { as: clip }); } finally { if (!save) fs.rmSync(file, { force: true }); }
        }
        const face = faces[i] ? { tracks: faces[i], clip: `${clip}_face`, at: null, ...(save && { file: file.replace(/\.zcd$/i, '_face.zcd') }) } : null;
        if (face && wants) await faceAt({ clip: face, seconds }, 0, 1);
        else if (face && save) fs.writeFileSync(face.file, await faceFile(face.tracks, seconds));
        const feet = P.feetOf(made, made.legs), down = made.steps.map(l => l.map(f => [f.from, f.to]));
        people.push({ who: typeof cast[i] === 'string' ? cast[i] : null, handle: typeof cast[i] === 'string' ? null : await handleOf(cast[i]), dict: BODY.dict, clip, slid, loaded: !!loaded, size: own.size, body: made.body.map(m => ({ p: r3(m.p), h: m.h })), move: made.move.map(m => ({ p: r3(m.p), h: m.h })), toes: feet.map(f => f.map(x => r3(x.toe))), hips: feet.map(f => r3(f[0].hips)), down, ...(face && { face }), ...(save && { file }) });
      }
      const act = { name: people[0].clip, seconds, marks: laid.marks, people, notes, state: people.every(p => p.loaded) ? 'verified' : 'planned' };
      kept.set(act.name, act);
      return handle(act);
    });
  }
  // The face is a clip of its own, as the game plays a face apart from a body: from that time on, or held as it is then (rate 0). Loaded only
  // when another one is needed than the one that is there.
  async function faceAt({ clip: f, seconds }, t, rate) {
    const key = `${r3(t)} ${rate}`; if (f.at === key) return;
    const held = !rate || seconds - t < 0.1, long = held ? 600 : Math.min(600, (seconds - t) / rate), n = held ? 2 : Math.max(2, Math.round(long * P.FPS) + 1), tracks = {};
    for (const [name, track] of Object.entries(f.tracks)) { const of = timed(track, seconds, [1, 2, 3], `face.${name}`), v = held ? of(t) : null; tracks[name] = held ? { 0: v, [long]: v } : Array.from({ length: n }, (_, k) => of(Math.min(seconds, t + k / (n - 1) * long * rate))); }
    const { dict } = await globals.anim.load({ seconds: long, fps: held ? 1 : P.FPS, face: tracks }, { as: f.clip, ...(f.file && !held && t === 0 && rate === 1 && { save: f.file }) });
    Object.assign(f, { at: key, dict, seconds: long });
  }
  const faceFile = async (tracks, seconds) => { const b = await source.base(FACE, true); return writeInto(b.file, b.clip, make({ seconds, fps: P.FPS, face: tracks }, b.parts)); };
  // Places by name and entities in the steps become points.
  async function placed(steps) {
    const one = async v => (v instanceof ctx.Entity || typeof v === 'string' ? await point(v) : v);
    if (!Array.isArray(steps)) return steps;
    return await Promise.all(steps.map(async s => { if (!s || typeof s !== 'object') return s; const o = { ...s }; if (o.walk !== undefined) o.walk = Array.isArray(o.walk) ? await Promise.all(o.walk.map(one)) : await one(o.walk); if (o.sit !== undefined) o.sit = await one(o.sit); if (o.face !== undefined) o.face = await one(o.face); return o; }));
  }

  // ---- What compose gives back --------------------------------------------------------------------------------------------
  function handle(act) {
    const last = act.people[0].move.length - 1, whole = act.seconds;
    const time = t => { if (!Number.isFinite(t)) throw new GtaError(`at(seconds): a time from 0 to ${r3(whole)}`); return Math.max(0, Math.min(whole, t)); };
    const at = (t, n = 0) => {
      const p = act.people[n] ?? (() => { throw new GtaError(`at(t, person): there ${act.people.length > 1 ? 'are' : 'is'} ${act.people.length}, counted from 0`); })(), x = time(t) * P.FPS, a = Math.min(last - 1, Math.floor(x)), f = x - a, mix = (u, v) => u.map((q, k) => q + (v[k] - q) * f);
      const m = act.marks.find(k => time(t) <= k.to) ?? act.marks.at(-1), foot = s => ({ pos: r3(mix(p.toes[a][s], p.toes[a + 1][s])), down: p.down[s].some(([u, v]) => x >= u && x <= v) });
      return { pos: r3(mix(p.body[a].p, p.body[a + 1].p)), heading: turnOf(p.body[a].h + (p.body[a + 1].h - p.body[a].h) * f), doing: m.do, step: m.step, phase: r3(time(t) / whole), hips: r3(mix(p.hips[a], p.hips[a + 1])), feet: { left: foot(0), right: foot(1) } };
    };
    // Where the game has them then: on a seat that is before it, and only the body sits.
    const standsAt = (t, n) => { const { move } = act.people[n], x = time(t) * P.FPS, a = Math.min(last - 1, Math.floor(x)); return { p: move[a].p.map((v, k) => v + (move[a + 1].p[k] - v) * (x - a)), h: move[a].h + (move[a + 1].h - move[a].h) * (x - a) }; };
    const place = (t, n = 0) => { const q = at(t, n); return { pos: q.pos, heading: q.heading }; };
    const actors = what => Promise.all(act.people.map(async (p, i) => { if (!p.handle || !p.loaded) throw new GtaError(`${what}: this performance was only planned${p.handle ? '' : ` for "${p.who}"`}. Compose it with who: a person in the game, and without load: false`); return { ...p, i, ped: await typed(p.handle) }; }));
    const free = async list => { await Promise.all(list.map(async a => { await a.ped.hold({ freeze: false }); })); };
    // Everybody to where they are at that time, and the clip from there.
    async function start(list, t, rate, what) {
      const ends = Math.round((whole - t) / Math.max(rate, 1e-3) * 1000);
      await Promise.all(list.map(a => a.face && faceAt({ clip: act.people[a.i].face, seconds: whole }, t, rate)));
      await Promise.all(list.map(a => { const q = standsAt(t, a.i); return a.ped.setPos(q.p, { heading: turnOf(q.h), exact: true }); }));
      const looks = Promise.all(list.map(a => { const f = act.people[a.i].face; return f && a.ped.expression({ dict: f.dict, clip: f.clip, seconds: f.seconds }, { over: true }); }));
      const said = await Promise.all(list.map(a => globals.anim.play(a.ped, a.dict, a.clip, { ...PLAY, durationMs: Math.min(600000, rate ? ends + HOLD_MS : 600000), rate, phase: t / whole })));
      const wrong = said.find(r => !r.value?.playing);
      await looks.catch(() => {});
      if (wrong) throw new GtaError(`${what}: the clip did not start: ${wrong.reason ?? wrong.state}`);
      const mute = (await looks).find(r => r && r.state !== 'verified');
      return mute ? { face: mute.state } : {};
    }
    // The clip played and read in every frame of the game: hips and toes from the skeleton as it is drawn, against the plan.
    async function measured(list, t0, rate) {
      const bones = await batch(list.flatMap(a => ['SKEL_PELVIS', 'SKEL_L_TOE0', 'SKEL_R_TOE0'].map(b => ['GET_ENTITY_BONE_INDEX_BY_NAME', a.ped, { hash: b }]))), long = (whole - t0) / rate;
      if (long > 115) throw new GtaError(`play: measure takes at most 115 s, and this is ${r3(long)}. Begin later with from`);
      const reads = [['GET_GAME_TIMER'], ...list.flatMap((a, i) => [0, 1, 2].map(k => ['GET_WORLD_POSITION_OF_ENTITY_BONE', a.ped, bones[3 * i + k]])), ...list.map(a => ['GET_ENTITY_ANIM_CURRENT_TIME', a.ped, joaat(a.dict), joaat(a.clip)])];
      const trace = await globals.cam.trace({ seconds: Math.min(120, long + 4), read: reads });
      const looks = await start(list, t0, rate, 'play');
      await sleep(long * 1000 + 600);
      const { rows: all } = await trace.stop(), rows = all.filter(r => r.read?.length === reads.length).map(r => ({ ms: un(r.read[0]), read: r.read.slice(1, 1 + 3 * list.length).map(un), phases: r.read.slice(1 + 3 * list.length).map(un) }));
      return { ...judge(act, rows, { t0, rate, list }), ...looks, seconds: r3(long) };
    }
    const out = {
      name: act.name, state: act.state, seconds: r3(whole), metres: r3(act.marks.reduce((n, m) => n + (m.metres ?? 0), 0)), begin: place(0), end: place(whole),
      steps: act.marks.map(m => ({ step: m.step, do: m.do, from: r3(m.from), to: r3(m.to), ...(m.metres && { metres: r3(m.metres) }), ...(m.turned && { degrees: Math.round(m.turned) }) })),
      people: act.people.map((p, i) => ({ who: p.handle ?? p.who, dict: p.dict, clip: p.clip, size: p.size, begin: place(0, i), ...(p.file && { file: p.file }), ...(p.face?.file && { faceFile: p.face.file }) })),
      slideM: r3(Math.max(...act.people.map(p => p.slid))), notes: act.notes,
    };
    const hidden = {
      at,
      async play({ from = 0, rate = 1, wait = false, measure = false, ...more } = {}) {
        if (Object.keys(more).length) throw new GtaError(`play: unknown ${Object.keys(more).join(', ')}. It takes { from: seconds, rate, wait, measure }`);
        if (!(rate > 0 && rate <= 4)) throw new GtaError('play: rate is over 0, up to 4. show(t) stands still at a time');
        const list = await actors('play'); await free(list);
        if (measure) return await measured(list, time(from), rate);
        const looks = await start(list, time(from), rate, 'play');
        if (!wait) return { state: looks.face ? 'partial' : 'verified', ...looks, playing: list.length, seconds: r3((whole - time(from)) / rate) };
        await sleep((whole - time(from)) / rate * 1000 + 250);
        const ends = await batch(list.map(a => ['GET_ENTITY_COORDS', a.ped, false])), off = Math.max(...ends.map((p, i) => { const { p: q } = standsAt(whole, i); return Math.hypot(p[0] - q[0], p[1] - q[1]); }));
        return { state: off < 0.15 ? 'verified' : 'partial', playing: list.length, seconds: r3((whole - time(from)) / rate), offM: r3(off), ...(off < 0.15 ? {} : { reason: `they did not end where the plan has them: something was in the way, the clip was ended, or they were not in the picture. play({ measure: true }) tells which` }) };
      },
      async show(t) { const list = await actors('show'); await free(list); await start(list, time(t), 0, 'show'); return { state: 'verified', ...at(t) }; },
      async stop() { const list = await actors('stop'); for (const a of list) { const f = act.people[a.i].face; if (f) { Object.assign(f, { at: null }); await faceAt({ clip: { ...f, file: null, tracks: Object.fromEntries(Object.keys(f.tracks).map(k => [k, k === 'jaw' ? 0 : timed(f.tracks[k], whole, [1, 2, 3], k)(0).map(() => 0)])) }, seconds: 0.2 }, 0, 1); await a.ped.expression({ dict: f.dict, clip: f.clip, seconds: 0.2 }, { over: true }); } } return { state: (await Promise.all(list.map(a => globals.anim.stop(a.ped, a.dict, a.clip)))).every(r => r.ok !== false) ? 'verified' : 'failed' }; },
      async unload() { kept.delete(act.name); return await globals.anim.unload(act.people.filter(p => p.loaded).flatMap(p => [{ dict: p.dict, clip: p.clip }, ...(p.face?.dict ? [{ dict: p.face.dict, clip: p.face.clip }] : [])])); },
    };
    for (const [k, f] of Object.entries(hidden)) Object.defineProperty(out, k, { value: f, enumerable: false });
    return out;
  }
  return { into: { anim: {
    compose,
    // The one made before, by its name: a script's variables end with it, the performance does not.
    composed(name) { const act = kept.get(name) ?? (name === undefined ? [...kept.values()].at(-1) : undefined); if (!act) throw new GtaError(`anim.composed: no performance "${name ?? ''}". ${kept.size ? 'There are: ' + [...kept.keys()].join(', ') : 'None was composed'}`); return handle(act); },
  } } };
}
// The clip keeps its last pose, so that nobody falls back into the game's own stance before the next call says what comes.
const HOLD_MS = 60000, PLAY = { blendIn: 0, flags: [2, 1, 0] };

// The game animates people who are out of the picture only now and then, and they lose a part of the way (play's measure says
// so): whoever is measured is looked at.
const SEEN = 'await cam.lookAt(p, { distance: 9, height: 3 });';

export const checks = [
  { name: 'a performance is planned without playing it: where they are at any time, and what cannot be is said', in: ['sim', 'game'], changes: true, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00");
      try {
        const [x, y] = await p.pos(), h = await p.heading() * Math.PI / 180, r = await anim.compose({ who: p, steps: [{ walk: 4 }, { turn: "left" }, { stand: 1 }] }, { load: false });
        const end = r.at(r.seconds), way = [end.pos[0] - x, end.pos[1] - y], ahead = -Math.sin(h) * way[0] + Math.cos(h) * way[1], turned = ((end.heading - r.begin.heading) % 360 + 360) % 360;
        const why = async f => await f().then(() => "accepted", e => e.message), kind = await why(() => anim.compose({ who: p, steps: [{ wlak: 4 }] }, { load: false })), played = await why(() => r.play());
        log(r, end, ahead, turned, kind, played, r.at(1));
        return Math.abs(ahead - 4) < 0.02 && Math.abs(turned - 90) < 1 && r.slideM < 0.03 && r.at(1).doing === "walk" && kind.includes("walk, turn") && played.includes("only planned") && anim.composed(r.name).seconds === r.seconds;
      } finally { await p.delete(); }` },
  { name: 'game: one person walks a curve, slows down, turns, stops and gestures as one clip: on the path, no foot slides', in: ['game'], changes: true, timeoutS: 90, code: `
      const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00");
      try { ${SEEN}
        const r = await anim.compose({ who: p, steps: [{ walk: 3, bend: 60 }, { walk: 1.2, pace: "slow" }, { turn: "left" }, { stand: 2.5 }], over: [{ step: 3, at: 0.2, seconds: 2, bones: { rightUpperArm: [0, -80, 0] } }], face: { jaw: { 0: 0, 4: 0.5, 5: 0 } } });
        const m = await r.play({ measure: true }); log(r, m);
        const s = await r.show(3), q = await p.pos(); await sleep(300); log(s, q);
        return r.seconds >= 9.5 && m.state === "verified" && Math.hypot(q[0] - s.pos[0], q[1] - s.pos[1]) < 0.05;
      } finally { await cam.release().catch(() => {}); await anim.unload({ all: true }).catch(() => {}); await p.delete(); }` },
  { name: 'game: two people walk side by side in step and keep their distance', in: ['game'], changes: true, timeoutS: 90, code: `
      const a = await spawn.ped("cs_brian_heder"), b = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { at: (await a.pos()).map((v, i) => v + (i === 0 ? 2 : 0)) }), p = a;
      try { ${SEEN}
        const r = await anim.compose({ who: a, with: { who: b, right: 0.8 }, steps: [{ walk: 4, bend: -50 }, { stand: 1 }] }), m = await r.play({ measure: true }); log(r, m);
        return m.state === "verified" && m.apartM <= 0.05;
      } finally { await cam.release().catch(() => {}); await anim.unload({ all: true }).catch(() => {}); await a.delete(); await b.delete(); }` },
  { name: 'game: who walks to a seat sits on it, gets up and walks on, all on the planned path', in: ['game'], changes: true, timeoutS: 90, code: `
      const p = await spawn.ped("cs_brian_heder");
      try { ${SEEN}
        const r = await anim.compose({ who: p, steps: [{ walk: 1 }, { sit: { ahead: 2 }, heading: await p.heading() + 180, seconds: 1 }, { walk: 1.5 }] }), m = await r.play({ measure: true }); log(r, m);
        return m.state === "verified" && m.pathM.most <= 0.1;
      } finally { await cam.release().catch(() => {}); await anim.unload({ all: true }).catch(() => {}); await p.delete(); }` },
];
