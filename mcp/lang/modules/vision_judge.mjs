// vision.take and vision.judge: does a picture or a clip show what a sentence says? take records frames together with
// what the game knew at that moment (where everybody was, their bones, what rays from the camera met) and with
// pictures in which each of them is hidden. judge takes the sentence apart into claims and decides each on that record:
// yes, no or cannot tell, with the frame that shows it. The measuring and deciding are in ../judge, without the game.
import fs from 'node:fs';
import path from 'node:path';
import { decodePng } from './capture.mjs';
import { axesFromRotation, obbCorners } from './spatial.mjs';
import { claimsOf, expected } from '../judge/sentence.mjs';
import { measure, decide, conclude, bonePoints, viewOf, project, LIMITS } from '../judge/decide.mjs';
import { stateOf } from '../judge/state.mjs';
import { joaat } from '../../natives.mjs';
import { kindOfThing } from '../../knowledge/thing_names.mjs';
import { frontOf } from '../../knowledge/fronts.mjs';
import { sheet, sharpness, tonesIn, flickers } from '../judge/pixels.mjs';

export const api = [{
  name: 'vision.judge', sig: 'await vision.judge(take | picture | clip, sentence, { cast: object, look = true, claims: list, sheet = true } = {})',
  returns: '{ verdict: "yes" | "no" | "cannot tell", claims: [{ kind, claim, verdict, why, basis: ["picture", "game"], frame?, atS?, span?, numbers?, assumed?, fromStateOnly? }], wrong: [text], unsure: [text], notJudged: [words], limits: [text], sheet?: { path, frames } }',
  tags: ['vision', 'judge', 'does it look right', 'check the picture', 'check the clip', 'is it visible', 'verify the scene', 'covered', 'cut off', 'blurred', 'too dark', 'floating', 'facing', 'in order', 'flicker', 'what looks wrong', 'review'],
  summary: 'Does it show what the sentence says? For the view as it is now use vision.check: it builds the take itself. This one judges a take, picture or clip that is there. Takes the sentence apart into claims and decides each: who and what is there and drawn, how many, colours, left, right, middle, near, on, in front of and behind, standing, sitting, lying, walking, running, getting in and out, driving off, stopping, facing, holding hands, hugging, touching, holding a thing, burning, in what order, night or day, nobody else. With look: true it also decides for everybody named what a request takes for granted: not covered, not cut off, sharp, lit, on the ground, not stuck in something, no flicker, no game interface over it. ' +
    'Best is a take from vision.take: its frames come with what the game knew and with pictures without each one. A plain picture or clip file is judged on its pixels only (sharp, lit, flicker), the rest is "cannot tell". basis says where an answer comes from; one that rests on the game\'s state alone has fromStateOnly with the reason. yes needs every word understood and measured; notJudged lists the others (styles, brands, "slowly"): look at the sheet for those. A cop, a taxi or a sedan is one only when the game\'s data of the model says so. verdict is "no" when any claim is no, "cannot tell" when something the sentence says is open. claims: your own list ({ kind, who, ... }) instead of the sentence\'s. ' +
    'It measures; it has no taste and recognises nobody: that the thing there is the woman you mean is what the game says about the entity you named.',
  example: 'const p = await me.pos(); const car = await spawn.vehicle("sultan", { inside: false, at: [p[0] + 6, p[1], p[2]] }); await car.paint("red"); await cam.lookAt(car, { distance: 7, angleDeg: 40, height: 1.5 }); await sleep(800); try { const t = await vision.take({ car }); return await vision.judge(t, "a red car, sharp and in the middle") } finally { await cam.release() }',
}, {
  name: 'vision.take', sig: 'await vision.take({ name: entity | { entity, colour?, words? } | { fire: [x, y, z], radius } }, { seconds = 0, act, perSecond = 6, maxWidth = 960, film = false, dir, hide = true, quick = false } = {})',
  returns: '{ path, dir, cast: [name], frames, seconds, cameraStill, film?, notes }',
  tags: ['vision', 'record', 'take', 'picture with state', 'witness', 'mask', 'who is where', 'judge'], changes: 'hides each of the cast for a moment before and after, and shows them again',
  summary: 'Record what vision.judge needs. With seconds: 0 one picture; with seconds a run of frames, while act (an async function) directs the scene: what happens in it is in the clip. The cast are the things the sentence names, each under the name you use for it. Set the camera first and hold it still (cam.lookAt): then each one is hidden for a moment before and after, and the pixels that change are where it was drawn. With a moving camera, or hide: false, that comparison is left out and more answers rest on the game\'s state. film: true also writes an mp4. quick: true leaves out what costs time and decides little (the look for text over the picture, the second comparison): about a second. Everything goes to dir (take.json and PNG frames); a take can be judged again later from its path.',
  example: 'const p = await me.pos(); const car = await spawn.vehicle("sultan", { inside: false, at: [p[0] + 6, p[1], p[2]] }); const woman = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] + 6, p[1] - 4, p[2]] }); await cam.lookAt(car, { distance: 10, angleDeg: 60, height: 2 }); await sleep(800); try { const t = await vision.take({ woman, car }, { seconds: 8, act: async () => { await woman.getIn(car) } }); return await vision.judge(t, "the woman gets into the car") } finally { await cam.release() }',
}];

const BONES = { head: 'skel_head', neck: 'skel_neck1', chest: 'skel_spine3', pelvis: 'skel_pelvis', lelbow: 'skel_l_forearm', relbow: 'skel_r_forearm', lhand: 'skel_l_hand', rhand: 'skel_r_hand', lknee: 'skel_l_calf', rknee: 'skel_r_calf', lfoot: 'skel_l_foot', rfoot: 'skel_r_foot' };
// Some skeletons call it by the older name.
const NECK = 'skel_neck_1';
const LIMB_NAMES = [['pelvis', 'lknee', 'left thigh'], ['lknee', 'lfoot', 'left shin'], ['pelvis', 'rknee', 'right thigh'], ['rknee', 'rfoot', 'right shin'], ['chest', 'lelbow', 'left arm'], ['lelbow', 'lhand', 'left forearm'], ['chest', 'relbow', 'right arm'], ['relbow', 'rhand', 'right forearm'], ['pelvis', 'chest', 'body'], ['chest', 'head', 'head']];
const WORLD = 1, VEHICLES = 2, PEDS = 4 | 8, OBJECTS = 16;
const D2R = Math.PI / 180, round = (v, n = 4) => Array.isArray(v) ? v.map(x => round(x, n)) : typeof v === 'number' ? Number(v.toFixed(n)) : v;

export function install(ctx) {
  const { globals, GtaError, s, E, handleOf, sleep, files, Entity, op } = ctx;
  const batch = c => globals.native.batch(c), clock = () => globals.capture.clock();
  const key = h => h && typeof h === 'object' ? String(h.handle ?? '') : h ? String(h) : '';
  const degrees = rot => s?.h?.simulator ? rot : rot.map(v => v / D2R);
  const hitOf = r => {
    if (!r || r.value !== 2 || !r.bufs?.[0]) return null;
    const hit = Number(BigInt(r.bufs[0].cells?.[0] || '0x0') & 0xFFn) !== 0, e = r.bufs[3]?.cells || [];
    const none = !e.length || (BigInt(e[0] || '0x0') === 0n && BigInt(e[1] || '0x0') === 0n);
    return { hit, pos: hit ? [0, 1, 2].map(i => r.bufs[1]?.floats?.[i]) : null, entity: hit && !none ? e.slice(0, 2).map(c => BigInt(c)) : null };
  };
  const cells = h => { const m = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i.exec(String(h)); return m ? [BigInt(m[1]), BigInt(m[2])] : null; };
  const same = (a, b) => !!(a && b && a[0] === b[0] && a[1] === b[1]);
  // Rays in as few requests as the game takes at once.
  const rays = async list => {
    const out = [];
    for (let i = 0; i < list.length; i += 90) {
      const calls = [];
      for (const { from, to, flags, not } of list.slice(i, i + 90)) { calls.push({ name: 'START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE', args: [from, to, flags, not ?? 0, 7] }); calls.push({ name: 'GET_SHAPE_TEST_RESULT', args: [`$${calls.length}`, { buf: 8 }, { buf: 80 }, { buf: 80 }, { buf: 80 }, false] }); }
      const r = await batch(calls); for (let k = 1; k < r.length; k += 2) out.push(hitOf(r[k]));
    }
    return out;
  };

  // Who is in it: the kind, the size and the words the game's data has for each.
  // light: only who and what, without bones and rays.
  async function castOf(given, { many = false, light = false } = {}) {
    if (!many && Object.keys(given).length > 8) throw new GtaError('vision.take: at most 8 in the cast.');
    const out = {};
    for (const [name, v] of Object.entries(given)) {
      if (!/^[a-z][a-z0-9 _-]*$/i.test(name)) throw new GtaError(`vision.take: "${name}" is no name to use in a sentence.`);
      if (v && Array.isArray(v.fire || v.effect)) { out[name] = { kind: 'effect', at: [...(v.fire || v.effect)], radius: v.radius || 1.5, words: v.words || [] }; continue; }
      const e = v instanceof Entity ? v : v?.entity; if (!(e instanceof Entity)) throw new GtaError(`vision.take: ${name} is not an entity.`);
      const own = v === e ? {} : v;  // words and a colour are given beside an entity; on the entity itself colour is a call
      const [exists, type, model] = await batch([['DOES_ENTITY_EXIST', e], ['GET_ENTITY_TYPE', e], ['GET_ENTITY_MODEL', e]]); if (!exists) throw new GtaError(`vision.take: ${name} does not exist.`);
      const kind = { 1: 'ped', 2: 'vehicle', 3: 'object' }[type] || 'object', [dim] = await batch([{ name: 'GET_MODEL_DIMENSIONS', args: [model, { buf: 32 }, { buf: 32 }] }]);
      const id = files?.modelName?.(typeof model === 'number' ? '0x' + (model >>> 0).toString(16).toUpperCase() : model) || '', c = { kind, handle: key(await handleOf(e)), model: id, words: [], called: [...(own.words || []), ...(own.colour ? [own.colour] : [])].map(w => String(w).toLowerCase()), min: dim?.bufs?.[0]?.floats?.slice(0, 3), max: dim?.bufs?.[1]?.floats?.slice(0, 3) };
      Object.defineProperty(c, 'entity', { value: e, enumerable: false });
      if (v?.aside) c.aside = true;
      if (kind === 'object') { const f = frontOf(id.match(/\(([^)]+)\)$/)?.[1] ?? id); if (Number.isFinite(f?.front)) c.faces = f.front; }  // which way a prop faces; not there: it has no front, or nobody is sure
      const parts = String(id).toLowerCase().split('_');
      if (kind === 'ped') {
        if (/^cr/.test(parts[0])) { c.animal = parts[1] || 'animal'; c.words.push(...parts.slice(1).filter(w => w.length > 2)); }
        else { const rec = files?.modelRecord?.(model); c.gender = rec?.gender || (parts.slice(1).includes('f') ? 'female' : parts.slice(1).includes('m') ? 'male' : null); if (!c.gender) { const [male] = await batch([['IS_PED_MALE', e]]).catch(() => [null]); c.gender = male === null ? null : male ? 'male' : 'female'; } }
        if (!light) { const b = await batch([...Object.values(BONES), NECK].map(n => ['GET_ENTITY_BONE_INDEX_BY_NAME', e, joaat(n)])), other = b.pop(), at = Object.keys(BONES).indexOf('neck'); if (!(b[at] >= 0)) b[at] = other; c.bones = Object.fromEntries(Object.keys(BONES).map((k, i) => [k, b[i]]).filter(([, i]) => Number.isInteger(i) && i >= 0)); }
      } else if (kind === 'vehicle') { const t = await e.type?.().catch(() => null); c.type = t === 'car' ? (/^(bus|coach)/.test(id) ? 'bus' : null) : t; // What the game's data calls it: the only thing that makes a car a sedan, a taxi or a van.
        const f = await e.facts?.().catch(() => null); c.is = [f?.class, f?.wiki?.body_style].flatMap(x => String(x || '').toLowerCase().split(/[^a-z]+/)).filter(w => w.length > 2); if (!c.type) { const [bike, cycle] = await batch([['IS_THIS_MODEL_A_BIKE', model], ['IS_THIS_MODEL_A_BICYCLE', model]]).catch(() => [false, false]); c.type = cycle ? 'bicycle' : bike ? 'motorcycle' : 'car'; } }
      else {
        // What people call it comes last: a "table_dining" is a table, a "coolbox" a cooler.
        c.words.push(...parts.filter(w => w.length > 3 && !/^\d/.test(w))); const said = kindOfThing(/\(([^)]+)\)$/.exec(id)?.[1] ?? id); if (said) { c.words = [...c.words.filter(w => w !== said.word), said.word]; c.also = said.also; }
        // Rays meet some props as objects and others (a table, a sofa, a wall) as part of the world, and a small one, such
        // as a bottle, not at all: 0. Its box has to do then.
        if (light) { out[name] = c; continue; }
        const [p, rot] = await batch([['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_ROTATION', e, 2]]), f = { pos: p, ...axesFromRotation(degrees(rot)) }, spots = [];
        if (c.min) for (const u of [0.5, 0.3, 0.7, 0.1, 0.9]) for (const v of [0.5, 0.2, 0.8]) { const q = [0, 1].map(k => p[k] + f.right[k] * (c.min[0] + (c.max[0] - c.min[0]) * u) + f.forward[k] * (c.min[1] + (c.max[1] - c.min[1]) * v)); spots.push({ from: [q[0], q[1], p[2] + c.max[2] + 0.3], to: [q[0], q[1], p[2] + c.min[2] - 0.1] }); }
        c.ray = 0; for (const flags of [OBJECTS, WORLD]) if (!c.ray && spots.length && (await rays(spots.map(o => ({ ...o, flags })))).some(h => h?.hit && same(h.entity, cells(c.handle)))) c.ray = flags;
      }
      out[name] = c;
    }
    return out;
  }

  // One reading of everything that moves, in one frame of the game.
  // Which venues of the game's own list are around: that says what kind of place it is. Read from its files, not asked of the game.
  const venuesAt = async pos => (await Promise.resolve(globals.world.venues?.({ near: pos, radius: 60, limit: 6 })).catch(() => null))?.map?.(({ name, kind, distanceM }) => ({ name, kind, distanceM })) || [];
  async function row(cast) {
    const calls = [['GET_FINAL_RENDERED_CAM_COORD'], ['GET_FINAL_RENDERED_CAM_ROT', 2], ['GET_FINAL_RENDERED_CAM_FOV']], plan = [], byHandle = new Map(Object.entries(cast).map(([n, c]) => [c.handle, n]));
    for (const [n, c] of Object.entries(cast)) {
      if (c.kind === 'effect') { plan.push([n, -1]); calls.length; continue; }
      plan.push([n, calls.length]); calls.push(['GET_ENTITY_COORDS', c.entity, false], ['GET_ENTITY_ROTATION', c.entity, 2], ['IS_ENTITY_VISIBLE', c.entity], ['IS_ENTITY_ON_FIRE', c.entity], ['DOES_ENTITY_EXIST', c.entity]);
      if (c.kind === 'ped') calls.push(['IS_PED_SITTING_IN_ANY_VEHICLE', c.entity], ['GET_VEHICLE_PED_IS_USING', c.entity, false], ['IS_PED_GETTING_INTO_A_VEHICLE', c.entity], ...Object.values(c.bones).map(i => ['GET_WORLD_POSITION_OF_ENTITY_BONE', c.entity, i]));
      else if (c.kind === 'vehicle') calls.push(['GET_PED_IN_VEHICLE_SEAT', c.entity, -1]);
    }
    const a = clock(), r = await batch(calls), t = (a + clock()) / 2, out = { t: round(t, 1), cam: { pos: round(r[0]), rot: round(degrees(r[1])), fov: round(r[2], 3) }, c: {} };
    for (const [n, i] of plan) {
      const c = cast[n]; if (i < 0) { out.c[n] = { p: c.at, r: [0, 0, 0], v: 0, vis: true }; continue; }
      if (!r[i + 4]) { out.c[n] = { p: null }; continue; }
      const x = out.c[n] = { p: round(r[i]), r: round(degrees(r[i + 1]), 2), vis: !!r[i + 2], fire: !!r[i + 3] };
      if (c.kind === 'ped') { x.in = r[i + 5] ? byHandle.get(key(r[i + 6])) || key(r[i + 6]) || true : false; x.entering = !!r[i + 7]; x.b = Object.fromEntries(Object.keys(c.bones).map((k, j) => [k, round(r[i + 8 + j], 3)])); }
      else if (c.kind === 'vehicle' && r[i + 5]) x.driver = key(r[i + 5]);
    }
    // -1 is the wheel; 0 any other seat.
    for (const [n, c] of Object.entries(cast)) { const x = out.c[n], v = c.kind === 'ped' && x && out.c[x.in]; if (v && cast[x.in].kind === 'vehicle') x.seat = v.driver === c.handle ? -1 : 0; }
    return out;
  }

  // What rays say: which points on each one the camera can reach, how high it stands, what goes through it, and who
  // else is in the picture.
  async function probe(cast, st, { extra = true } = {}) {
    const view = viewOf(st.cam), ask = [], out = { t: st.t, pose: {}, c: {}, others: [] }, names = Object.keys(cast).filter(n => cast[n].kind !== 'effect' && st.c[n]?.p);
    const add = (o, f) => { ask.push(o); f.i = ask.length - 1; return f; }, todo = [];
    const label = e => { if (!e) return 'the surroundings'; for (const n of Object.keys(cast)) if (same(cells(cast[n].handle), e)) return n; return 'something else'; };
    for (const n of names) {
      const c = cast[n], e = st.c[n], fr = { pos: e.p, ...axesFromRotation(e.r) }, rec = out.c[n] = { pts: [], gap: null, through: [] }; out.pose[n] = { p: e.p, r: e.r };
      const type = { ped: PEDS, vehicle: VEHICLES, object: c.ray ?? OBJECTS }[c.kind], sitting = !!e.in, bones = e.b && Object.keys(e.b).length >= 6;
      if (bones) for (const p of bonePoints(e.b)) todo.push(add({ from: view.pos, to: p, flags: WORLD | VEHICLES | PEDS | OBJECTS, not: c.entity }, { do: h => rec.pts.push([...round(p, 3), h ? !h.hit : null, h?.hit ? label(h.entity) : null]) }));
      else {
        // A grid over where its box is in the picture: a ray that knows only things of its kind finds its surface, a
        // second one that knows everything says whether something stands before it.
        const q = obbCorners(fr, c.min, c.max).map(p => project(view, p)).filter(Boolean); if (q.length < 4) continue;
        if (!type) { for (const u of [[0.5, 0.5, 0.5], [0.5, 0.5, 0.1], [0.5, 0.5, 0.9], [0.1, 0.5, 0.5], [0.9, 0.5, 0.5]]) { const l = u.map((t, k) => c.min[k] + (c.max[k] - c.min[k]) * t), to = [0, 1, 2].map(k => fr.pos[k] + fr.right[k] * l[0] + fr.forward[k] * l[1] + fr.up[k] * l[2]); todo.push(add({ from: view.pos, to, flags: WORLD | VEHICLES | PEDS | OBJECTS, not: c.entity }, { do: h => { if (h) rec.pts.push([...round(to, 3), !h.hit, h.hit ? label(h.entity) : null]); } })); } }
        const x0 = Math.min(...q.map(p => p[0])), x1 = Math.max(...q.map(p => p[0])), y0 = Math.min(...q.map(p => p[1])), y1 = Math.max(...q.map(p => p[1])), far = Math.max(...q.map(p => p[2])) + 2;
        if (type) for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
          const u = x0 + (x1 - x0) * (i + 0.5) / 6, v = y0 + (y1 - y0) * (j + 0.5) / 5, d = [0, 1, 2].map(k => view.forward[k] + view.right[k] * (2 * u - 1) * view.tx + view.up[k] * (1 - 2 * v) * view.ty), to = view.pos.map((x, k) => x + d[k] * far), pair = {};
          todo.push(add({ from: view.pos, to, flags: type }, { do: h => { pair.own = h; } }));
          todo.push(add({ from: view.pos, to, flags: WORLD | VEHICLES | PEDS | OBJECTS }, { do: h => { const o = pair.own; if (!o?.hit || !same(o.entity, cells(c.handle)) || !h) return; const mine = same(h.entity, cells(c.handle)); rec.pts.push([...round(o.pos, 3), mine, mine ? null : label(h.entity)]); } }));
        }
      }
      if (!extra) continue;
      const down = WORLD | VEHICLES | OBJECTS;
      if (bones && !sitting) {
        const gaps = []; for (const k of ['lfoot', 'rfoot']) if (e.b[k]) { const f = e.b[k]; todo.push(add({ from: [f[0], f[1], f[2] + 0.45], to: [f[0], f[1], f[2] - 6], flags: down, not: c.entity }, { do: h => { if (h?.hit) gaps.push(f[2] - h.pos[2]); if (gaps.length) rec.gap = { least: round(Math.min(...gaps), 3), median: round(Math.max(...gaps), 3) }; } })); }
        for (const [a, b, what] of LIMB_NAMES) if (e.b[a] && e.b[b]) todo.push(add({ from: e.b[a], to: e.b[b], flags: WORLD | OBJECTS, not: c.entity }, { do: h => { if (h?.hit) rec.through.push(what); } }));
      } else if (!bones && c.min) {
        // Columns under it: its own underside from below, the ground from inside it.
        // One that is turned over or lies on its side has another underside: then the columns stand under all it takes up now.
        const corners = obbCorners(fr, c.min, c.max), [lo, hi] = [Math.min, Math.max].map(f => [0, 1, 2].map(k => f(...corners.map(p => p[k])))), tipped = fr.up[2] < 0.7, gaps = [], tall = tipped ? hi[2] - lo[2] : c.max[2] - c.min[2];
        // Legs are thin and slip between the columns: at the corners the box itself says where its underside is.
        const spots = [0.12, 0.37, 0.63, 0.88].flatMap(x => [0.12, 0.37, 0.63, 0.88].map(y => [x, y, type])).concat(c.kind === 'object' && type && !tipped ? [[0.05, 0.05, 0], [0.05, 0.95, 0], [0.95, 0.05, 0], [0.95, 0.95, 0]] : []), beneath = [];
        for (const [fx, fy, own] of spots) {
          const l = [c.min[0] + (c.max[0] - c.min[0]) * fx, c.min[1] + (c.max[1] - c.min[1]) * fy], b = tipped ? [lo[0] + (hi[0] - lo[0]) * fx, lo[1] + (hi[1] - lo[1]) * fy, lo[2]] : [0, 1, 2].map(k => fr.pos[k] + fr.right[k] * l[0] + fr.forward[k] * l[1] + fr.up[k] * c.min[2]), col = {};
          if (own) todo.push(add({ from: [b[0], b[1], b[2] - 1.2], to: [b[0], b[1], b[2] + tall], flags: type }, { do: h => { col.low = h?.hit && same(h.entity, cells(c.handle)) ? h.pos[2] : null; } })); else col.low = b[2];
          todo.push(add({ from: [b[0], b[1], b[2] + Math.min(0.6 * tall, 1.2)], to: [b[0], b[1], b[2] - 8], flags: down, not: c.entity }, { do: h => {
            // Another of the cast above its underside stands in it or beside it, not under it: that is for "goes into".
            const what = h?.hit ? label(h.entity) : null; if (typeof col.low === 'number' && h?.hit && !(cast[what] && col.low - h.pos[2] < -0.08)) { gaps.push(col.low - h.pos[2]); beneath.push(what); }
            if (gaps.length) { const g = [...gaps].sort((a, b) => a - b), on = beneath[gaps.indexOf(g[0])]; rec.gap = { least: round(g[0], 3), median: round(g[Math.floor((g.length - 1) / 2)], 3), columns: g.length, ...(cast[on] ? { over: on } : {}) }; }
          } }));
        }
      }
    }
    // Two things whose boxes meet: are they in each other, or is one only under the other or beside it? Lines through where
    // the boxes meet: a ray from both ends finds where a thing begins and ends on each. Between those the other one is
    // looked for. That counts only for a thing that is solid all through (nearly every line meets it): between the legs of
    // a table is room, inside a crate is not.
    const crossings = [];
    if (extra) for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const [A, B] = [names[i], names[j]].map(n => ({ n, c: cast[n], e: st.c[n], type: { vehicle: VEHICLES, object: cast[n].ray ?? OBJECTS }[cast[n].kind], lines: [] })); if (!A.type || !B.type || !A.c.min || !B.c.min) continue;
      const fa = { pos: A.e.p, ...axesFromRotation(A.e.r) }, axes = [fa.right, fa.forward, fa.up], at = q => axes.map(x => x.reduce((s, v, k) => s + v * (q[k] - fa.pos[k]), 0)), far = obbCorners({ pos: B.e.p, ...axesFromRotation(B.e.r) }, B.c.min, B.c.max).map(at);
      const lo = [0, 1, 2].map(k => Math.min(...far.map(q => q[k]))), hi = [0, 1, 2].map(k => Math.max(...far.map(q => q[k]))), a = lo.map((v, k) => Math.max(v, A.c.min[k])), b = hi.map((v, k) => Math.min(v, A.c.max[k])); if (b.some((v, k) => v - a[k] < 0.02)) continue;
      crossings.push([A, B]);
      for (let k = 0; k < 3; k++) for (const u of [0.1, 0.35, 0.65, 0.9]) for (const v of [0.1, 0.35, 0.65, 0.9]) {
        const l = [0, 0, 0], [m, n] = [0, 1, 2].filter(x => x !== k); l[m] = a[m] + (b[m] - a[m]) * u; l[n] = a[n] + (b[n] - a[n]) * v;
        const end = t => { const q = [...l]; q[k] = t; return [0, 1, 2].map(x => fa.pos[x] + axes.reduce((s, ax, y) => s + ax[x] * q[y], 0)); }, ends = [end(Math.min(lo[k], A.c.min[k]) - 0.2), end(Math.max(hi[k], A.c.max[k]) + 0.2)];
        for (const [T, O] of [[A, B], [B, A]]) { const line = []; T.lines.push(line); for (const s of [0, 1]) todo.push(add({ from: ends[s], to: ends[1 - s], flags: T.type, not: O.c.entity }, { do: h => { line[s] = h?.hit && same(h.entity, cells(T.c.handle)) ? h.pos : null; } })); }
      }
    }
    const got = await rays(ask); todo.forEach(f => f.do(got[f.i]));
    for (const pair of crossings) {
      const look = [], away = (p, q) => Math.hypot(...p.map((v, k) => v - q[k])), full = pair.map(T => T.lines.filter(l => l[0] && l[1]).length >= 0.9 * T.lines.length); let deep = 0;
      pair.forEach((T, i) => { if (full[i]) for (const l of T.lines) if (l[0] && l[1] && away(...l) > 0.02) for (const [f, t] of [l, [l[1], l[0]]]) look.push({ from: f, to: t, flags: pair[1 - i].type, not: T.c.entity, l, other: pair[1 - i] }); });
      if (!look.length) continue;  // neither is solid: their boxes have to do
      (await rays(look)).forEach((h, i) => { const o = look[i]; if (h?.hit && same(h.entity, cells(o.other.c.handle))) deep = Math.max(deep, Math.min(away(h.pos, o.l[0]), away(h.pos, o.l[1]))); });
      (out.inside ??= []).push({ a: pair[0].n, b: pair[1].n, m: round(deep, 3) });
    }
    // Rays meet a car's body and not its wheels: what its tyres carry says whether it stands on them.
    if (extra) for (const n of names) if (cast[n].kind === 'vehicle') { const t = await cast[n].entity.tyres?.().catch(() => null); if (t?.wheels?.length) { out.c[n].wheels = [t.wheels.filter(w => w.loadN > 1).length, t.wheels.length]; out.c[n].spin = round(Math.max(...t.wheels.map(w => Math.abs(w.spinRadS))), 2); } }
    if (extra) { const on = names.filter(n => cast[n].kind !== 'object' && !st.c[n].in), r = on.length ? await batch(on.map(n => ({ name: 'IS_POINT_ON_ROAD', args: [st.c[n].p, 'none'] }))).catch(() => []) : []; on.forEach((n, i) => { if (typeof r[i] === 'boolean') out.c[n].road = r[i]; });
      // What it stands on, by the number the game has for what that is made of (../judge/ground.mjs knows some of them).
      await Promise.all(names.filter(n => st.c[n].p && !st.c[n].in).map(async n => { const p = st.c[n].p, h = await globals.world.raycast?.([p[0], p[1], p[2] + 0.2], [p[0], p[1], p[2] - 2.5], { flags: 'map' }).catch(() => null); if (h?.material) out.c[n].on = h.material; })); }
    if (extra) {
      const w = await globals.world.scan({ radius: 90 }).catch(() => null), mine = new Set(Object.values(cast).map(c => c.handle)), inside = new Set(Object.values(st.c).map(x => x?.in).filter(x => typeof x === 'string'));
      const list = w ? [...w.peds.map(e => ['ped', e]), ...w.vehicles.map(e => ['vehicle', e])].filter(([, e]) => !mine.has(key(e)) && !inside.has(key(e))).slice(0, 60) : [];
      if (list.length) {
        const r = await batch(list.flatMap(([, e]) => [['GET_ENTITY_COORDS', e, false], ['IS_ENTITY_VISIBLE', e]])).catch(() => []), cand = [];
        list.forEach(([kind, e], i) => { const p = r[2 * i], q = p && r[2 * i + 1] && project(view, p); if (q && q[0] > 0 && q[0] < 1 && q[1] > 0 && q[1] < 1) cand.push({ kind, e, p, q }); });
        const see = await rays(cand.map(x => ({ from: view.pos, to: [x.p[0], x.p[1], x.p[2] + 0.3], flags: WORLD | VEHICLES | OBJECTS, not: x.e })));
        out.others = cand.map((x, i) => ({ kind: x.kind, at: round(x.q.slice(0, 2), 3), distanceM: round(x.q[2], 1), seen: !!see[i] && !see[i].hit }));
      }
    }
    return out;
  }

  async function take(given, { seconds = 0, act, perSecond = 6, maxWidth = 960, film = false, dir, hide = true, quick = false, ...unknown } = {}, more = null) {
    if (Object.keys(unknown).length) throw new GtaError(`vision.take: no option "${Object.keys(unknown)[0]}".`);
    if (!(seconds >= 0 && seconds <= 40)) throw new GtaError('vision.take: seconds is 0 (one picture) to 40.');
    if (act !== undefined && typeof act !== 'function') throw new GtaError('vision.take: act is an async function that directs the scene.');
    if (act && !seconds) throw new GtaError('vision.take: with act give seconds, how long to record.');
    if (!given || typeof given !== 'object' || given instanceof Entity || Array.isArray(given) || (!Object.keys(given).length && !more?.nobody)) throw new GtaError('vision.take({ woman, car }): the things the sentence names, each under its name.');
    if (s.offline || s.h?.simulator) throw new GtaError('vision.take needs the game: the simulator has no picture. A recorded take can be judged without it: vision.judge(path, sentence).');
    const cast = await castOf(given), out = dir ? path.resolve(String(dir)) : path.join((await globals.capture.status()).outDir, `take-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`), notes = [];
    fs.mkdirSync(out, { recursive: true });
    const names = Object.keys(cast), bodies = names.filter(n => cast[n].entity && !cast[n].aside), T = { format: 'auteur.take/1', still: !seconds, cast, rows: [], probes: [], frames: [], solo: [], quiet: [], ...(more?.plays ? { plays: more.plays } : {}) };
    let count = 0; const began = performance.now(), took = what => { (T.took ??= {})[what] = round(performance.now() - began, 0); };
    const grab = async (tag, overlay = false, fresh = 2) => { const f = `${tag}-${++count}.png`, r = await globals.shot({ format: 'png', maxWidth, overlay, fresh, verdict: false, attach: false, save: path.join(out, f) }); if (r.via !== 'helper' && r.via !== 'game') throw new GtaError(`vision.take: no picture of the game (${r.fallbackBecause || r.via}).`); T.width = r.width; T.height = r.height; return { file: f, t: r.frame?.clockMs ?? clock() }; };
    // The addon keeps who is out of sight (engine/unseen.cpp) and shows them again when this program is gone, however it
    // went, or after a few seconds. A script that is stopped sends nothing more itself, but its program lives on: the
    // engine then asks for it, past the ended session.
    let away = 0;
    (s.onFail ??= []).push(async () => { if (away) await E.bridge.request('entity.unseen', { hide: false }, { timeout: 4000 }).then(() => { away = 0; }, () => {}); });
    const show = async (list, on) => { if (!on) away++; const a = await op('entity.unseen', { entities: list.map(n => cast[n].handle), hide: !on, ...(on ? {} : { seconds: 12 }) }); if (on) away = 0; return a?.shown || []; };
    let holds = null;  // whether this addon can: an older one would leave them invisible, so then nobody is hidden
    const canHide = async () => { if (holds === null) try { await op('entity.unseen', { hide: false }); holds = true; } catch (e) { if (!/unknown op|no SET_ENTITY_VISIBLE/i.test(e.message)) throw e; holds = false; notes.push(`nobody was hidden for a comparison (${e.message}): less rests on the picture`); } return holds; };
    // Pictures with everybody, with each one hidden and with all hidden, close together, so little else has changed.
    // With beside, that is done while the first two pictures are waited for: nobody is hidden yet.
    const alone = async beside => {
      const was = await batch(bodies.map(n => ['IS_ENTITY_VISIBLE', cast[n].entity])), mine = bodies.filter((_, i) => was[i]), here = await row(cast); T.rows.push(here);
      const other = beside?.(); other?.catch(() => {});
      const a = await grab('shown', false, quick ? 1 : 2), b = await grab('shown', false, quick ? 1 : 2); T.quiet.push([a.file, b.file]); took('pictures'); await other;
      const rec = { t: b.t, shown: b.file, hidden: {}, empty: null };
      if (hide && mine.length && await canHide()) try {
        // A picture can take ten seconds when the capture helper is held up: the addon has shown them again by then.
        const without = async (list, tag) => { for (let k = 0; k < 3; k++) { await show(list, false); await sleep(quick ? 90 : 130); const f = (await grab(tag)).file; if ((await show(list, true)).length === list.length) return f; } notes.push(`${list.join(' and ')} was shown again before the picture without it was taken`); return null; };
        for (const n of mine) { const f = await without([n], 'without'); if (f) rec.hidden[n] = f; if (mine.length > 1) await sleep(quick ? 30 : 60); }
        if (mine.length > 1 && (!quick || seconds)) rec.empty = await without(mine, 'empty'); else rec.empty = rec.hidden[mine[0]] || null;
      } finally { await show(mine, true); if (!quick || seconds) await sleep(quick ? 280 : 130); }  // a clip begins with everybody drawn again
      T.rows.push(await row(cast)); if (rec.empty || Object.keys(rec.hidden).length) T.solo.push(rec); return b;
    };
    const world = async () => { const [H, M] = await batch([['GET_CLOCK_HOURS'], ['GET_CLOCK_MINUTES']]), wx = await globals.game.weather().catch(() => null), cam = T.rows.at(-1).cam.pos, [inn, venues] = await Promise.all([globals.world.interior(cam).catch(() => null), venuesAt(cam)]); T.world = { hour: H, minute: M, weather: wx?.name || null, inside: inn ? !!inn.inside : null, venues }; };
    // The overlay of the mod loader is a window of its own: a picture with it and one without differ where it covers the scene.
    // Far apart in time, clouds and leaves have moved too.
    const interfaceOver = async () => { for (let k = 0; k < 3; k++) { const a = await grab('screen', true), b = await grab('plain'); T.hud = { shown: a.file, without: b.file, apartMs: round(b.t - a.t, 0), says: [] }; if (T.hud.apartMs < 1000) return; } };
    // The game's own text and map are in every picture of it. They stay where they are when the camera turns a little, and
    // the scene does not: for that the camera has to be this script's own (cam.*), and it is put back as it was.
    const turned = async () => {
      const st = (await globals.cam.status().catch(() => null))?.value; if (!st?.leaseHeld || !Array.isArray(st.pos) || !Array.isArray(st.rot)) return;
      const a = (await row({})).cam; await sleep(60); const b = (await row({})).cam; if (Math.hypot(...a.pos.map((v, i) => v - b.pos[i])) > 0.002) return;  // it is on its way somewhere
      const list = []; try { for (const [p, y] of [[1.6, 2.1], [-1.9, 1.2]]) { await globals.cam.set({ rot: [st.rot[0] + p, st.rot[1], st.rot[2] + y], frame: false }); await sleep(180); list.push((await grab('turned')).file); } }
      finally { await globals.cam.set({ rot: st.rot, frame: false }); await sleep(200); }
      T.hud.turned = list;
    };
    let film1 = null, failed = null;
    T.rows.push(await row(cast));
    const known = async () => { await Promise.all([world().catch(e => notes.push(`time and weather not read: ${e.message}`)), (async () => { T.extra = await stateOf(ctx, cast, T.rows.at(-1)).catch(e => { if (s.controller?.signal?.aborted) throw e; notes.push(`moods, clothes, doors and lights not read: ${e.message}`); return {}; }); })()]); took('state'); };
    if (!quick || seconds) await known(); if (!quick) await interfaceOver(); if (!quick) await turned().catch(e => { if (s.controller?.signal?.aborted) throw e; notes.push(`the camera was not turned to look for text: ${e.message}`); });
    if (!seconds) { const st = await row(cast), feel = async () => { T.probes.push(await probe(cast, st)); took('rays'); }; T.rows.push(st); if (!quick) await feel(); const f = await alone(quick ? () => Promise.all([known(), feel()]) : null); T.frames.push({ t: f.t, file: f.file }); if (!quick) T.probes.push(await probe(cast, await row(cast), { extra: false })); }
    else {
      await alone(); T.probes.push(await probe(cast, await row(cast)));
      if (film) film1 = await globals.capture.start({ maxSeconds: seconds + 10, maxWidth: 1280, audio: false, overlay: true });
      const n = Math.min(120, Math.max(2, Math.round(seconds * perSecond) + 1)); let on = true; if (more?.during) more.during();
      const burst = globals.capture.burst(n, { everyMs: Math.round(1000 / perSecond), maxWidth, overlay: false, attach: false, format: 'png', dir: out }).finally(() => { on = false; });
      const watch = (async () => { let next = 0; while (on) { const st = await row(cast); T.rows.push(st); if (st.t >= next) { T.probes.push(await probe(cast, st, { extra: T.probes.length % 3 === 0 })); next = st.t + 400; } } })();
      const played = act ? (async () => { await sleep(250); return await act(); })().catch(e => { failed = e; }) : null;
      const b = await burst; await watch; if (film1) film1 = await globals.capture.stop(film1.clip, { sheetFrames: 0 });
      T.frames = b.frames.map(f => ({ t: f.clockMs, file: path.basename(f.path) }));
      // Beside a film that ended before: what came after its last frame is no part of it.
      if (more?.until) for (const k of ['rows', 'probes', 'frames']) { const inside = T[k].filter(x => x.t <= more.until); if (inside.length > 1) T[k] = inside; }
      if (played) await Promise.race([played, sleep(1500)]);
      await alone();
    }
    T.rows.sort((a, b) => a.t - b.t);
    const c0 = T.rows[0].cam, drift = Math.max(...T.rows.map(r => Math.max(Math.hypot(...r.cam.pos.map((v, i) => v - c0.pos[i])) / 0.02, Math.max(...r.cam.rot.map((v, i) => Math.abs((((v - c0.rot[i]) % 360) + 540) % 360 - 180))) / 0.15, Math.abs(r.cam.fov - c0.fov) / 0.1)));
    T.cameraStill = drift < 1; if (!T.cameraStill) notes.push('the camera moved: the pictures without each one do not fit the frames, so more rests on the game\'s state');
    if (failed) notes.push(`act stopped with: ${failed.message}`);
    if (film1) T.film = path.basename(film1.path) && film1.path;
    await more?.after?.(); took('all'); T.notes = notes; const file = path.join(out, 'take.json'); fs.writeFileSync(file, JSON.stringify(T, (k, v) => typeof v === 'bigint' ? String(v) : v));
    return { path: file, dir: out, cast: names, frames: T.frames.length, seconds: T.frames.length > 1 ? round((T.frames.at(-1).t - T.frames[0].t) / 1000, 2) : 0, cameraStill: T.cameraStill, ...(T.film ? { film: T.film } : {}), notes };
  }

  const readPng = f => decodePng(fs.readFileSync(f));
  async function judge(what, sentence, { cast: _cast, look = true, claims: own, sheet: draw = true, ...unknown } = {}) {
    if (Object.keys(unknown).length) throw new GtaError(`vision.judge: no option "${Object.keys(unknown)[0]}".`);
    if (typeof sentence !== 'string' || !sentence.trim()) throw new GtaError('vision.judge(take, sentence): the sentence it should show.');
    const file = typeof what === 'string' ? what : what?.path || what?.saved; if (!file || !fs.existsSync(file)) throw new GtaError('vision.judge: what to judge is an answer of vision.take, or the path of a take.json, a PNG or a clip.');
    if (!/\.json$/i.test(file)) return await pixelsOnly(file, sentence, own);
    const T = JSON.parse(fs.readFileSync(file, 'utf8')); if (T.format !== 'auteur.take/1') throw new GtaError('vision.judge: that file is no take.');
    const dir = path.dirname(file), said = own ? { claims: own.map((c, id) => ({ text: c.text || c.kind, ...c, id })), notJudged: [] } : claimsOf(sentence, T.cast);
    const list = said.claims.concat(look ? expected(T.cast, said.claims).map((c, i) => ({ ...c, id: said.claims.length + i })) : []);
    if (!said.claims.length) return { verdict: 'cannot tell', claims: [], wrong: [], unsure: ['nothing in the sentence that this call can measure'], notJudged: said.notJudged, limits: LIMITS_SAID };
    const m = measure(T, f => readPng(path.join(dir, f))), results = decide(m, list), end = conclude(results, said.notJudged), out = { ...end, claims: results, notJudged: said.notJudged, limits: LIMITS_SAID.concat(T.notes || []) };
    if (draw) { const pic = frameSheet(m, results); out.sheet = { path: path.join(dir, 'judged.png'), frames: pic.frames }; fs.writeFileSync(out.sheet.path, pic.png); attach(pic.png, `The frames that decide it (${pic.frames.map(f => `${f.frame}: ${f.shows}`).join('; ').slice(0, 600)}).`); }
    return out;
  }
  const LIMITS_SAID = ['It measures, it does not recognise: who somebody is comes from the game. Style and beauty are not judged.'];
  const attach = (png, note) => { if (s.images.length < 12 && s.images.reduce((n, i) => n + (i.data?.length || 0), 0) + png.length * 1.4 < 8 * 1024 * 1024) s.images.push({ data: png.toString('base64'), mimeType: 'image/png', note }); };
  const TINT = [[255, 210, 0], [0, 210, 255], [255, 90, 200], [120, 255, 90], [255, 130, 40], [170, 130, 255], [255, 255, 255], [90, 160, 255]];
  function frameSheet(m, results) {
    const pick = new Map(), want = (i, why) => { if (i !== undefined && m.frames[i]) pick.set(i, [...(pick.get(i) || []), why]); };
    for (const r of results.filter(r => r.verdict === 'no')) want(r.frame, `${r.claim}: no`);
    for (const r of results.filter(r => r.verdict !== 'no' && !r.assumed)) if (pick.size < 7) want(r.frame, `${r.claim}: ${r.verdict}`);
    if (pick.size < 9) want(0, 'the first'); if (pick.size < 9) want(m.frames.length - 1, 'the last');
    const list = [...pick].slice(0, 9).sort((a, b) => a[0] - b[0]);
    return { ...sheet(list.map(([i, why]) => ({ picture: m.pic(m.frames[i].file), border: why.some(x => /: no$/.test(x)) ? [230, 40, 40] : [60, 160, 80], boxes: m.names.map((n, k) => ({ box: m.frames[i].who[n]?.shape?.box || m.frames[i].who[n]?.box, colour: TINT[k % TINT.length] })) })), { tileWidth: list.length === 1 ? 960 : 480 }), frames: list.map(([i, why]) => ({ frame: i, atS: m.frames[i].atS, shows: [...new Set(why)].join(', ') })) };
  }

  // A picture or clip without a record: only what pixels say by themselves.
  async function pixelsOnly(file, sentence, own) {
    let list;
    if (/\.png$/i.test(file)) list = [readPng(file)];
    else {
      const helper = await import('../../capture.mjs'), tmp = path.join(helper.OUT_DIR, `judge-${Math.random().toString(36).slice(2)}.png`); fs.mkdirSync(helper.OUT_DIR, { recursive: true });
      const clip = /\.(mp4|mov|m4v)$/i.test(file), r = await helper.call(clip ? 'clipSheet' : 'file', clip ? { path: file, out: tmp, sheetFrames: 25, sheetWidth: 1900, format: 'png' } : { path: file, out: tmp, maxWidth: 1920, format: 'png' }, { timeoutMs: 60000 }).catch(e => { throw new GtaError(`vision.judge: ${file} could not be read (${e.message}).`); });
      const png = fs.existsSync(tmp) ? readPng(tmp) : decodePng(Buffer.from(r.data, 'base64')); fs.rmSync(tmp, { force: true });
      list = clip ? tiles(png, r.decodedFrames) : [png];
    }
    const claims = [], add = (kind, claim, verdict, why, numbers, frame = 0) => claims.push({ id: claims.length, kind, claim, verdict, why, basis: ['picture'], frame, ...(numbers ? { numbers } : {}) }), mid = a => { const v = a.filter(x => x !== null).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const s1 = mid(list.map(d => sharpness(d).score)), t = list.map(d => tonesIn(d)), hi = mid(t.map(x => x.p95));
    add('sharp', 'the picture is sharp', s1 === null ? 'cannot tell' : s1 >= LIMITS.sharpYes ? 'yes' : s1 <= LIMITS.sharpNo ? 'no' : 'cannot tell', s1 === null ? 'it has too few edges' : `${Math.round(100 * s1)}% of the step at its edges happens within one pixel`, { sharpness: s1 });
    add('lit', 'the picture is light enough', hi <= LIMITS.darkNo ? 'no' : hi >= LIMITS.darkYes ? 'yes' : 'cannot tell', `its brightest parts reach ${hi} of 255`, { p95: hi });
    if (list.length > 4) { const f = flickers(list).reduce((a, b) => b.share > a.share ? b : a, { share: 0, i: 0 }); add('steady', 'nothing flickers', f.share > 5 * LIMITS.flicker ? 'cannot tell' : 'yes', `at most ${(100 * f.share).toFixed(1)}% of the picture jumps and jumps back between the frames looked at`, { share: f.share }, f.i); }
    const words = own ? own.map(c => c.text || c.kind) : claimsOf(sentence, {}).claims.map(c => c.text).concat(claimsOf(sentence, {}).notJudged);
    return { verdict: claims.some(c => c.verdict === 'no') ? 'no' : 'cannot tell', claims, wrong: claims.filter(c => c.verdict === 'no').map(c => `${c.claim}: no (${c.why})`), unsure: ['a picture without its record: who and what is in it, where, and what they do was not judged. Record it with vision.take, or look at it.'], notJudged: [...new Set(words)], limits: LIMITS_SAID };
  }
  function tiles(d, n) {
    const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), tw = Math.floor((d.width - 4) / cols) - 4, th = Math.floor((d.height - 4) / rows) - 4, out = [];
    // The label with number and time in the corner of each tile is no part of the picture.
    for (let i = 0; i < n; i++) { const ox = 4 + (i % cols) * (tw + 4), oy = 4 + Math.floor(i / cols) * (th + 4), top = 30, buf = Buffer.alloc(tw * (th - top) * 3); for (let y = top; y < th; y++) for (let x = 0; x < tw; x++) { const a = ((oy + y) * d.width + ox + x) * d.channels, b = ((y - top) * tw + x) * 3; buf[b] = d.px[a]; buf[b + 1] = d.px[a + 1]; buf[b + 2] = d.px[a + 2]; } out.push({ width: tw, height: th - top, channels: 3, px: buf }); }
    return out;
  }
  ctx.judging = { row, probe, castOf, rays, attach, joaat, take, venuesAt };  // for vision_verdict.mjs
  return { into: { vision: { take, judge } } };
}

// Every run has a folder of its own: two lanes run these checks at the same time, and a failure needs its own pictures.
// Both checks make a right scene and the same with one thing wrong, from one sentence, and hold the call to both.
const STAGE = `const home0 = await me.pos(), hour0 = await game.clock(), dir = (await capture.status()).outDir + "/check-judge/" + Date.now().toString(36); await me.teleport([-2548, -3208.3]); await me.setHeading(265.3); await sleep(1500);
const base = await me.pos(), a = 265.3 * Math.PI / 180, F = [-Math.sin(a), Math.cos(a)], R = [F[1], -F[0]], xy = (r, f) => [base[0] + R[0] * r + F[0] * f, base[1] + R[1] * r + F[1] * f];
const floor = async (r, f) => { const [x, y] = xy(r, f); let z = base[2] + 4, ignore; for (let k = 0; k < 5; k++) { const h = await world.raycast([x, y, z], [x, y, base[2] - 6], { flags: "map", ...(ignore ? { ignore } : {}) }); if (!h.hit) break; if (!h.entity) return h.pos[2]; ignore = h.entity; z = h.pos[2] - 0.01; } return base[2] - 1; };
const view = async (r, f, h, r2, f2, h2, fov = 45) => { const g = await floor(r2, f2); await cam.acquire(); await cam.set({ pos: [...xy(r, f), g + h], target: [...xy(r2, f2), g + h2], fov, frame: false }); await sleep(900); };
const say = {}, both = async (kind, cast, sentence, ruin, o = {}) => {
  const see = async n => { const t = await vision.take(cast, { dir: dir + "/" + Object.keys(cast).join("-") + "-" + kind + "-" + n }), r = await vision.judge(t, sentence, { sheet: false }), c = r.claims.find(c => c.kind === kind && !(o.who && !c.claim.startsWith(o.who))); return c || { verdict: "no such claim", why: JSON.stringify(r.claims.map(c => c.kind)) }; };
  const right = await see("right"); await ruin(); await sleep(o.waitMs ?? 700); const wrong = await see("wrong");
  say[kind] = [right.verdict, wrong.verdict]; log(kind, "| right:", right.verdict, right.why, right.basis, "| near miss:", wrong.verdict, wrong.why, wrong.basis);
};
const settle = async () => { for (const [k, v] of Object.entries(say)) await expect(k + ": right yes, near miss no; got " + v.join(", "), v[0] === "yes" && v[1] === "no"); };
const put = async (e, r, f, turn, dz = 0) => { await intent.place(e, [...xy(r, f), (await floor(r, f)) + e.off + dz], (265.3 + turn) % 360); };
await world.population({ people: 0, scenarioPeople: 0, traffic: 0, parked: 0, seconds: 150 }).catch(() => {}); await world.clear({ radius: 150, kinds: ["vehicles", "peds"] }).catch(() => {}); await game.setClock(13, 0); const made = [];
try {`;
const TIDY = `} finally { await cam.release().catch(() => {}); for (const e of made) await e.delete().catch(() => {}); await world.population(null).catch(() => {}); await game.setClock(hour0.hours, hour0.minutes).catch(() => {}); await me.teleport(home0, { exact: true }).catch(() => {}); }`;
export const checks = [{
  name: 'judge: a person who faces away, stands behind a wall, floats or is cut off is told from the same person right', in: ['game'], changes: true,
  code: `${STAGE}
  const woman = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { at: [...xy(0, 6), base[2]], hold: true }); made.push(woman); await sleep(700); woman.off = (await woman.pos())[2] - await floor(0, 6);
  const wall = await spawn.model("prefab_am_wall_partition_04a", { at: [...xy(5, 5), base[2]] }); made.push(wall); wall.off = -(await spatial.box(wall)).min[2]; await wall.freeze(true); await put(wall, 6, 5, 0);
  await put(woman, 0, 6, 180); await view(0.4, 1.4, 1.5, 0, 6, 1);
  await both("faces", { woman }, "the woman faces the camera", () => put(woman, 0, 6, 0)); await put(woman, 0, 6, 180); await sleep(500);
  await both("uncovered", { woman }, "the woman is not covered", () => put(wall, 0.3, 4.8, 0)); await put(wall, 6, 5, 0);
  // A little higher and the game stretches the legs down to the ground, in the picture too: her feet are what counts.
  await both("grounded", { woman }, "the woman is on the ground", async () => { await woman.freeze(true); await put(woman, 0, 6, 180, 0.8); await sleep(900); const g = await floor(0, 6), up = Math.min(...await Promise.all(["SKEL_L_Foot", "SKEL_R_Foot"].map(async b => (await woman.bone(b)).pos[2] - g))); await expect("her feet hang free of the ground: " + up.toFixed(2) + " m", up > 0.4); }); await woman.freeze(false); await put(woman, 0, 6, 180); await sleep(700);
  await both("whole", { woman }, "the woman is not cut off", () => view(0.2, 4.7, 1.5, 0, 6, 1.45));
  await settle(); return true;
${TIDY}`,
}, {
  name: 'judge: a thing of another colour, a table floating, a second person and night are told from what was asked', in: ['game'], changes: true,
  code: `${STAGE}
  const car = await spawn.vehicle("sultan", { inside: false, at: [...xy(0, 9), base[2]] }); made.push(car); await sleep(900); car.off = (await car.pos())[2] - await floor(0, 9); await put(car, 0, 9, 60, 0.03);
  await view(0, 1.5, 1.7, 0, 9, 0.7, 50);
  // Not the paint of the car: some cars of a model wear every paint pale, and then "a red car" is rightly not a yes.
  const crate = await spawn.model("prop_am_con_crate_01a", { at: [...xy(2.6, 6), base[2]] }); made.push(crate); crate.off = -(await spatial.box(crate)).min[2]; await crate.freeze(true); await put(crate, 2.2, 6, 20); await crate.setMaterial({ color: "#C01018" }); await sleep(700);
  await both("colour", { crate }, "a red crate", () => crate.setMaterial({ color: "#1838C0" })); await put(crate, 30, -30, 0);
  const kinds = await vision.take({ car }, { dir: dir + "/kinds" }), asked = {}; for (const w of ["a sedan", "a taxi", "a police car", "the car stands on the grass", "the car stands on the road", "the car is out of the picture"]) { const r = await vision.judge(kinds, w, { look: false, sheet: false }); asked[w] = r.verdict + (r.notJudged.length ? " (" + r.notJudged + ")" : ""); } log(asked);
  await expect("a kind needs its own evidence, and a word without any is named", asked["a sedan"] === "yes" && asked["a taxi"] === "cannot tell (taxi)" && asked["a police car"] === "cannot tell (police)" && /^(cannot tell|no)/.test(asked["the car stands on the grass"]) && asked["the car is out of the picture"] === "no");
  await both("alone", { car }, "the car with nobody else in the picture", async () => { made.push(await spawn.ped("cs_brian_heder", { at: [...xy(-2.4, 8), base[2]], hold: true })); });
  await made.at(-1).delete(); await both("world", { car }, "a car by day", () => game.setClock(23, 30), { waitMs: 1500 }); await game.setClock(13, 0);
  const table = await spawn.model("mint_kitchen_table_01a", { at: [...xy(-2.6, 6), base[2]] }); made.push(table); table.off = -(await spatial.box(table)).min[2]; await table.freeze(true); await put(table, -2.2, 6, 0); await sleep(700);
  await both("grounded", { table }, "the table is on the ground", () => put(table, -2.2, 6, 0, 0.15));
  await settle(); return true;
${TIDY}`,
}, {
  name: 'judge: getting in and driving off is told in its order, and a clip that begins too late does not show it', in: ['game'], changes: true,
  code: `${STAGE}
  const car = await spawn.vehicle("sultan", { inside: false, at: [...xy(0.5, 11), base[2]], heading: (265.3 + 270) % 360 }); made.push(car);
  const woman = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { at: [...xy(-1.6, 8.8), base[2]] }); made.push(woman); await sleep(800); await view(-1, 0, 2.1, 1.2, 11, 0.8, 62);
  const to = [...xy(60, 11), base[2]], s = "the woman gets into the car and it drives off", go = () => woman.drive(car, { to, speedKmh: 35 });
  const t = await vision.take({ woman, car }, { seconds: 13, perSecond: 3, dir: dir + "/ride-right", act: async () => { await woman.getIn(car, { seconds: 9 }); await go(); } }), r = await vision.judge(t, s);
  const also = {}; for (const w of ["the woman gets into the car and drives off", "before the woman gets into the car, it drives off", "the woman never gets into the car", "the car drives off while the woman gets in"]) also[w] = (await vision.judge(t, w, { look: false, sheet: false })).verdict; log(also);
  await expect("she drives it herself, and nothing the other way round is a yes", also["the woman gets into the car and drives off"] === "yes" && Object.values(also).slice(1).every(v => v !== "yes") && also["the woman never gets into the car"] === "no");
  await woman.stopDriving().catch(() => {}); await sleep(1500); const p = await car.pos(); await cam.lookAt(car, { distance: 9, angleDeg: 60, height: 2 }); await sleep(900);
  const t2 = await vision.take({ woman, car }, { seconds: 5, perSecond: 3, dir: dir + "/ride-late", act: go }), late = await vision.judge(t2, s, { sheet: false }), of = (x, k) => x.claims.find(c => c.kind === k) || {};
  log("right", ["enter", "driveoff", "order"].map(k => k + " " + of(r, k).verdict + " " + (of(r, k).why || "")), "late", ["enter", "driveoff", "order"].map(k => k + " " + of(late, k).verdict + " " + (of(late, k).why || "")), r.wrong, r.unsure);
  await expect("she gets in, then it drives off", of(r, "enter").verdict === "yes" && of(r, "driveoff").verdict === "yes" && of(r, "order").verdict === "yes" && of(r, "enter").span[1] <= of(r, "driveoff").span[0] + 0.7);
  await expect("begun too late: no getting in is claimed", of(late, "enter").verdict === "no" && of(late, "order").verdict === "no" && late.verdict === "no");
  return true;
${TIDY}`,
}, {
  name: 'judge: a sentence and a file it cannot measure are said to be so, and a wrong option is refused', in: ['sim'],
  code: `const said = []; for (const f of [() => vision.judge("C:/no/such.json", "a car"), () => vision.judge("C:/no/such.json", ""), () => vision.take({}), () => vision.take({ player: me }, { second: 3 })]) try { await f(); said.push("went through"); } catch (e) { said.push(e.message); }
log(said); return /what to judge is/.test(said[0]) && /the sentence/.test(said[1]) && /under its name/.test(said[2]) && /no option "second"/.test(said[3]);`,
}];
