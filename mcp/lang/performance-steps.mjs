// What an agent writes ("walk 4 m, slow down, turn left, sit on the bench, wave") made into the steps performance-plan.mjs lays out. No game
// is needed: the pieces come from the game's files (clip-source.mjs). modules/performance_clip.mjs gives it to the language.
import { KINDS, ClipError, joaat } from './clip-pack.mjs';
import * as P from './performance-plan.mjs';
import { onSeat } from './seat-fit.mjs';

const bad = why => { throw new ClipError(why); };
export const num = (v, what, low = -Infinity, high = Infinity) => (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high ? v : bad(`${what} is a number${low > -Infinity ? ` from ${low} to ${high}` : ''}, got ${JSON.stringify(v)}`));
export const only = (o, keys, what) => { const more = Object.keys(o).filter(k => !keys.includes(k)); if (more.length) bad(`${what}: unknown ${more.join(', ')}. There ${keys.length > 1 ? 'are' : 'is'} ${keys.join(', ')}`); };
const RAD = Math.PI / 180;

const NAMES = { female: 'lucia', male: 'jason' };
const walks = sex => `gameplay@locomotion@${sex}_character@${NAMES[sex]}@`;
export const PACES = { 'very slow': ['walk_very_slow', 'walk_slow'], slow: ['walk_slow', 'walk_slow'], normal: ['walk', 'walk'], fast: ['walk_fast', 'walk'] };
const TURNS = { female: [['relaxed@standing@idle_turn@stance_neutral'], [45, 90, 135, 180]], male: [['relaxed@standing@focused@idle_turn@stance_neutral'], [45, 135, 180]] };
const IDLE = { female: 'relaxed@standing@idle@stance_neutral@idle_base', male: 'unenthused@standing@idle@stance_neutral@idle_base' };
const bench = sex => `ambient@scenarios@characters@${NAMES[sex]}@sit@bench@${sex}_a@average@`;
// The bones of a part: everything that hangs on these.
const PARTS = { rightArm: ['SKEL_R_CLAVICLE'], leftArm: ['SKEL_L_CLAVICLE'], arms: ['SKEL_R_CLAVICLE', 'SKEL_L_CLAVICLE'], head: ['SKEL_NECK_1', 'SKEL_NECK1', 'SKEL_NECK0', 'SKEL_HEAD'], upper: ['SKEL_SPINE0', 'SKEL_SPINE_ROOT', 'SKEL_SPINE1'] };
export const PART_NAMES = [...Object.keys(PARTS), 'body'];

// The pieces of one kind of person, read once. files: clipSource(). size: how large the person is against the skeleton in the game's
// files (people come from 0.91 to 1.03): their legs, their steps and how far they sink onto a seat are all that much longer.
export function library(files, size = 1) {
  const by = v => v.map(x => x * size), places = new Set([KINDS.movetranslation, KINDS.bonetranslation].map(String));
  const source = size === 1 ? files : {
    skeleton: async sex => (await files.skeleton(sex)).map(b => ({ ...b, t: by(b.t) })),
    clip: async what => { const c = await files.clip(what); return { ...c, tracks: new Map([...c.tracks].map(([k, rows]) => [k, places.has(k.split(':')[1]) ? rows.map(by) : rows])) }; },
  };
  const kept = new Map(), once = (key, f) => { if (!kept.has(key)) kept.set(key, f().catch(e => { kept.delete(key); throw e; })); return kept.get(key); };
  const legs = sex => once('legs ' + sex, async () => P.legsOf(await source.skeleton(sex)));
  const get = (sex, dict, clip) => once([sex, dict, clip].join(' ').toLowerCase(), async () => {
    const c = await source.clip({ dict, clip }), body = [KINDS.bonerotation, KINDS.bonetranslation], T = c.tracks.get('0:' + KINDS.movetranslation), R = c.tracks.get('0:' + KINDS.moverotation);
    const tracks = new Map([...c.tracks].filter(([k]) => body.includes(Number(k.split(':')[1])))), n = c.frames;
    if (!tracks.has(joaat('SKEL_PELVIS') + ':' + KINDS.bonerotation) && !tracks.has(joaat('SKEL_L_THIGH') + ':' + KINDS.bonerotation)) return { arms: true, name: c.name, tracks, seconds: c.seconds, n };
    return P.piece({ name: c.name, tracks, tags: c.tags, seconds: c.seconds, move: Array.from({ length: n }, (_, k) => ({ p: T?.[k] ?? [0, 0, 0], h: R ? P.yawOf(R[k]) : 0 })) }, await legs(sex));
  });
  const pace = (sex, name) => once(`pace ${sex} ${name}`, async () => {
    const [cycle, ends] = PACES[name], w = walks(sex) + 'normal@standing@', parts = await Promise.all([get(sex, `${w}${cycle}@stance_neutral`, 'move'), get(sex, `${w}${ends}_start@pa@stance_neutral`, 'start_fwd_0'), get(sex, `${w}${ends}_stop@pa@stance_neutral`, 'stop_fwd_lf_0'), get(sex, `${w}${ends}_stop@pa@stance_neutral`, 'stop_fwd_rf_0')]);
    const [c, start, ...stops] = parts;
    return { cycle: c, start, stops, speed: c.at(c.n - 1).p[1] / c.seconds };
  });
  return {
    legs, get, size, skeleton: source.skeleton,
    idle: sex => get(sex, walks(sex) + IDLE[sex], 'idle'),
    // A pace by its name, or by metres a second: the nearest walk, played a little faster or slower.
    async pace(sex, want = 'normal') {
      if (typeof want === 'string') return { kit: await pace(sex, PACES[want] ? want : bad(`pace is ${Object.keys(PACES).map(p => `"${p}"`).join(', ')} or metres a second, got ${JSON.stringify(want)}`)), rate: 1 };
      num(want, 'pace (metres a second)', 0.3, 3.2);
      const all = await Promise.all(Object.keys(PACES).map(p => pace(sex, p))), kit = all.reduce((a, b) => (Math.abs(Math.log(b.speed / want)) < Math.abs(Math.log(a.speed / want)) ? b : a));
      return { kit, rate: Math.max(0.7, Math.min(1.35, want / kit.speed)) };
    },
    async turn(sex, by) {
      const [[dict], sizes] = TURNS[sex], size = sizes.reduce((a, b) => (Math.abs(b - Math.abs(by)) < Math.abs(a - Math.abs(by)) ? b : a));
      return get(sex, walks(sex) + dict, `idle_turn_${size >= 135 ? 'back_' : ''}${by > 0 ? 'left' : 'right'}_${by > 0 ? '-' : ''}${size}`);
    },
    sit: async (sex, name) => get(sex, bench(sex) + (name === 'base' ? 'base' : name === 'exit_front' ? 'stand_exit' : 'stand_enter'), name),
  };
}

// Points as an agent gives them: [x, y, z] in the world, or { ahead, left, right } metres from where the performance begins.
function spotOf(p, begin, what) {
  if (Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every(Number.isFinite)) return p;
  if (p && typeof p === 'object' && !Array.isArray(p)) { only(p, ['ahead', 'left', 'right'], what); return P.place(begin, { p: [num(p.right ?? 0, what) - num(p.left ?? 0, what), num(p.ahead ?? 0, what), 0], h: 0 }).p; }
  return bad(`${what} is [x, y, z] or { ahead, left | right } in metres from where the performance begins, got ${JSON.stringify(p)}`);
}
const wayTo = (a, b) => Math.atan2(-(b[0] - a[0]), b[1] - a[1]) / RAD;
const DO = ['walk', 'turn', 'face', 'stand', 'clip', 'sit', 'rise'];

// steps as an agent writes them -> those that are laid out. begin: { p, h }. mate: { right, ahead } of a second person.
export async function direct(steps, begin, sex, lib, mate = null) {
  if (!Array.isArray(steps) || !steps.length) bad('steps is a list: [{ walk: 4 }, { turn: "left" }, { stand: 2 }]');
  const out = [], notes = [];
  let cur = { p: [...begin.p], h: begin.h }, seat = null, walk = null;
  // The second person's place seen from the first; it changes where each of them turns on their own spot.
  let side = mate && [mate.right, mate.ahead];
  const abreast = () => side && Math.abs(side[0]) >= 0.4 && Math.abs(side[1]) < 0.35, apart = by => { if (side) { const v = P.qrot(P.yawed(-by), [...side, 0]); side = [v[0], v[1]]; } };
  // Where the first one is after a turn of two: the outer one has walked around the inner one.
  const wheeled = (c, by) => (!abreast() || (by > 0) === (side[0] > 0) ? { p: c.p, h: c.h + by } : { p: P.place({ p: P.place(c, { p: [side[0], 0, 0], h: 0 }).p, h: c.h + by }, { p: [-side[0], 0, 0], h: 0 }).p, h: c.h + by });
  const turnTo = async (by, step) => {
    if (Math.abs(by) < 4) return;
    if (abreast()) {
      // To the left the left one is the inner one.
      const inner = (by > 0) === (side[0] > 0) ? 'lead' : 'second', radius = Math.abs(side[0]);
      out.push({ do: 'wheel', by, src: await lib.turn(sex, by), kit: (await lib.pace(sex, 'slow')).kit, radius, inner, step });
      cur = wheeled(cur, by);
      return;
    }
    out.push({ do: 'turn', by, src: await lib.turn(sex, by), step });
    cur = { p: cur.p, h: cur.h + by }; apart(by);
  };
  // Who sits stands up before anything else.
  const rise = async step => { if (!seat) return; const src = await lib.sit(sex, 'exit_front'), to = P.place(seat, src.at(src.n - 1)); out.push({ do: 'clip', name: 'rise', src, seat, stands: src.at(src.n - 1).p[2], hangs: seat.hangs, up: true, step }); const by = P.wrap(to.h - cur.h); cur = { p: [to.p[0], to.p[1], begin.p[2]], h: cur.h + by }; apart(by); seat = null; };
  // Walks that follow each other are one path; it is closed when something else comes.
  const close = () => { if (!walk) return; const w = walk; walk = null; const path = P.pathOf([w.from.p, ...w.points], { round: w.round }), end = path.at(path.length); out.push({ do: 'walk', points: w.points, sections: w.sections, round: w.round, step: w.step, ...(w.heading !== undefined && { heading: w.heading }) }); cur = { p: [end.p[0], end.p[1], begin.p[2]], h: cur.h + P.wrap((w.heading ?? end.h) - cur.h) }; };
  const go = async (points, { pace, round = 1, heading, step, sharp }) => {
    if (!walk) {
      const by = P.wrap(wayTo(cur.p, points[0]) - cur.h);
      if (Math.abs(by) > 60) await turnTo(by, step);
      walk = { from: cur, points: [], sections: [], round, step };
    } else if (sharp !== false) {
      const last = walk.points.at(-1), before = walk.points.at(-2) ?? walk.from.p, by = P.wrap(wayTo(last, points[0]) - wayTo(before, last));
      // Too sharp a corner to walk around: stop there, turn, go on.
      if (Math.abs(by) > 110) { close(); await turnTo(P.wrap(wayTo(cur.p, points[0]) - cur.h), step); walk = { from: cur, points: [], sections: [], round, step }; }
    }
    walk.points.push(...points); walk.round = Math.max(walk.round, round);
    if (heading !== undefined) walk.heading = heading;
    walk.sections.push({ upTo: points.at(-1), ...(await lib.pace(sex, pace)) });
  };
  for (const [i, s] of steps.entries()) {
    const what = `steps[${i}]`, kind = DO.filter(k => s?.[k] !== undefined);
    if (kind.length !== 1) bad(`${what} is one of ${DO.join(', ')}, got ${JSON.stringify(s)}`);
    const [k] = kind, v = s[k];
    if (k !== 'walk') close();
    if (k !== 'sit' && k !== 'stand' && k !== 'clip') await rise(i);
    if (k === 'walk') {
      only(s, ['walk', 'pace', 'round', 'bend', 'heading'], what);
      const opts = { pace: s.pace, round: num(s.round ?? 1, `${what}.round`, 0, 20), heading: s.heading, step: i };
      if (typeof v === 'number') {
        num(v, `${what}.walk (metres)`, 0.3, 500);
        // Straight on, or along an arc that ends `bend` degrees further round.
        const from = walk ? walk.points.at(-1) : cur.p, way = walk ? wayTo(walk.points.at(-2) ?? walk.from.p, from) + (walk.bent ?? 0) : cur.h, bend = num(s.bend ?? 0, `${what}.bend`, -360, 360), n = bend ? Math.max(2, Math.ceil(Math.abs(bend) / 15)) : 1;
        let p = from, h = way;
        const pts = Array.from({ length: n }, () => { h += bend / n / 2; const q = P.place({ p, h }, { p: [0, v / n, 0], h: 0 }).p; h += bend / n / 2; return (p = q); });
        await go(pts, { ...opts, sharp: false });
        walk.bent = bend / n / 2;
      } else {
        const list = Array.isArray(v) && !v.every(Number.isFinite) ? v : [v];
        await go(list.map((p, j) => spotOf(p, begin, `${what}.walk[${j}]`)), opts);
      }
    } else if (k === 'turn') {
      only(s, ['turn'], what);
      const by = { left: 90, right: -90, around: 180 }[v] ?? num(v, `${what}.turn: "left", "right", "around" or degrees, left positive;`, -360, 360);
      for (let left = by; Math.abs(left) > 4; ) { const one = Math.max(-180, Math.min(180, left)); await turnTo(one, i); left -= one; }
    } else if (k === 'face') {
      only(s, ['face'], what);
      await turnTo(P.wrap((typeof v === 'number' ? num(v, `${what}.face`) : wayTo(cur.p, spotOf(v, begin, `${what}.face`))) - cur.h), i);
    } else if (k === 'stand') {
      only(s, ['stand'], what); num(v, `${what}.stand (seconds)`, 0.05, 300);
      if (seat) out.push({ do: 'clip', name: 'sit', src: await lib.sit(sex, 'base'), seat, stands: seat.stands, hangs: seat.hangs, loop: v, step: i });
      else out.push({ do: 'stand', seconds: v, src: await lib.idle(sex), step: i });
    } else if (k === 'clip') {
      only(s, ['clip', 'from', 'seconds', 'rate', 'arrive'], what);
      if (!v?.dict || !v?.clip) bad(`${what}.clip is { dict, clip }, a clip of the game (anim.clips finds them)`);
      const src = await lib.get(sex, v.dict, v.clip), rate = num(s.rate ?? 1, `${what}.rate`, 0.1, 4), from = Math.round(num(s.from ?? 0, `${what}.from (seconds)`, 0, src.seconds) * P.FPS);
      if (src.arms) bad(`${what}: "${v.clip}" moves no legs, so it is no step. Lay it over the others: over: [{ at, clip: { dict, clip }, part: "arms" }]`);
      const to = s.seconds === undefined ? src.n - 1 : Math.min(src.n - 1, from + Math.round(num(s.seconds, `${what}.seconds`, 0.1, 600) * P.FPS * rate));
      if (to - from < 2) bad(`${what}: nothing is left of the clip after ${s.from} s (it lasts ${src.seconds.toFixed(2)} s)`);
      if (s.arrive) { only(s.arrive, ['at', 'heading'], `${what}.arrive`); const at = spotOf(s.arrive.at, begin, `${what}.arrive.at`), h = s.arrive.heading ?? cur.h; if (seat) await rise(i); await come({ p: at, h }, i); }
      if (seat) {
        // Its origin may be anywhere, so it is placed by the body: on the same spot of the seat as before.
        const on = onSeat(src, await lib.legs(sex), await lib.sit(sex, 'base'), { from, to, high: seat.high, stands: seat.stands, size: lib.size });
        out.push({ do: 'clip', src: on.src, from, to, rate, step: i, seat, stands: on.stands, sits: true, hangs: on.hangs, ...(!out.length && { set: true }) });
        continue;
      }
      const a = cur, end = P.place(a, P.seen(src.at(from), src.at(to)));
      out.push({ do: 'clip', src, from, to, rate, step: i, stay: true });
      apart(end.h - a.h); cur = end;
    } else if (k === 'sit') {
      only(s, ['sit', 'heading', 'seconds', 'on'], what);
      const said = Array.isArray(v) ? v : v?.at ?? v?.pos ?? v, at = spotOf(said, begin, `${what}.sit`), h = num(s.heading ?? v?.heading ?? v?.headingDeg ?? NaN, `${what}.heading: where one looks who sits there, in degrees;`);
      if (seat) await rise(i);
      const best = await lib.sit(sex, 'enter_front_lf'), usual = begin.p[2] + best.at(best.n - 1).p[2] - best.at(0).p[2];
      // The top of the seat, at any height one can sit on. A point on the floor (a bench's own place), one at the height of a person's middle, which is
      // what pos() gives, or { ahead } says nothing about the seat: then it is as high as benches are.
      const high = Array.isArray(said) && at.length === 3 ? at[2] - (begin.p[2] - lib.size) : NaN, z = high > (s.on ? 0.05 : 0.2) && high < (s.on ? 1.4 : 0.93) ? at[2] : usual;
      const place = { p: [at[0], at[1], z], h }, start = P.place(place, best.at(0)), base = await lib.sit(sex, 'base'), stands = best.at(0).p[2], over = z - (begin.p[2] - lib.size), { hangs } = onSeat(base, await lib.legs(sex), base, { high: over, stands, size: lib.size });
      if (s.on) {
        // They sit there from the first moment, so nothing is shown of how they came to it.
        if (out.length) bad(`${what}.on: they can only be on the seat from the beginning when this is the first step`);
        seat = { ...place, stands, hangs, high: over }; cur = { p: place.p, h };
        if (s.seconds) out.push({ do: 'clip', name: 'sit', src: base, seat, stands, hangs, sits: true, set: true, loop: num(s.seconds, `${what}.seconds`, 0.1, 300), step: i });
        continue;
      }
      await come({ p: start.p, h: start.h }, i);
      seat = { ...place, stands, hangs, high: over };
      out.push({ do: 'clip', name: 'sit down', src: best, seat, stands: seat.stands, hangs, step: i });
      if (s.seconds) out.push({ do: 'clip', name: 'sit', src: base, seat, stands: seat.stands, hangs, loop: num(s.seconds, `${what}.seconds`, 0.1, 300), step: i });
      const e = P.place(seat, best.at(best.n - 1)), by = P.wrap(e.h - cur.h); cur = { p: e.p, h: cur.h + by }; apart(by);
    }
  }
  close();
  return { steps: out, notes };
  // Walks to a place and stands there with that heading; from close by the clip itself takes up the rest.
  async function come(to, step) {
    const toward = P.wrap(to.h - wayTo(cur.p, to.p)), far = Math.hypot(to.p[0] - cur.p[0], to.p[1] - cur.p[1]);
    if (abreast() && far > 0.45 && Math.abs(toward) > 50) {
      // The last turn of two people takes the first one along, so they turn a little before and walk straight on to the place.
      const before = P.place(to, { p: [0, -1.6, 0], h: 0 }).p;
      let aim = before;
      for (let i = 0; i < 12; i++) { const by = P.wrap(wayTo(cur.p, aim) - cur.h), from = Math.abs(by) > 60 ? wheeled(cur, by) : cur, way = wayTo(from.p, aim), end = wheeled({ p: aim, h: way }, P.wrap(to.h - way)); aim = aim.map((v, k) => v + (before[k] - end.p[k]) * 0.5); }
      if (Math.hypot(aim[0] - cur.p[0], aim[1] - cur.p[1]) > 0.45) { await go([[aim[0], aim[1], begin.p[2]]], { step }); close(); }
      await turnTo(P.wrap(wayTo(cur.p, to.p) - cur.h), step);
    }
    const d = Math.hypot(to.p[0] - cur.p[0], to.p[1] - cur.p[1]);
    if (d > 0.45) { await go([[to.p[0], to.p[1], begin.p[2]]], { step, pace: d < 2 ? 'slow' : 'normal' }); const by = P.wrap(to.h - wayTo(walk.points.at(-2) ?? walk.from.p, to.p)); if (Math.abs(by) < 50) walk.heading = to.h; close(); }
    await turnTo(P.wrap(to.h - cur.h), step);
  }
}

// ---- Layers ------------------------------------------------------------------------------------------------------------
// over: [{ at, step?, seconds?, fade?, clip: { dict, clip }, from?, rate?, part? } | { at, seconds?, bones: { name: degrees | { time: degrees } } }]
// -> functions that change the poses. marks: when each step begins, for `step`. turnedBy, boneOf, timed: those of anim.load (modules/own_clips.mjs).
export async function layers(over, { sex, lib, marks, seconds, turned, boneOf, timed }) {
  const bones = await lib.skeleton(sex), up = new Map(bones.map(b => [b.name, b.up]));
  const under = roots => new Set(bones.filter(b => { for (let n = b.name; n; n = up.get(n)) if (roots.includes(n)) return true; return false; }).map(b => joaat(b.name)));
  const out = [];
  for (const [i, o] of (over ?? []).entries()) {
    const what = `over[${i}]`;
    only(o, ['at', 'step', 'seconds', 'fade', 'clip', 'from', 'rate', 'part', 'bones'], what);
    if (!!o.clip === !!o.bones) bad(`${what} has clip: { dict, clip } or bones: { name: degrees }`);
    const mark = o.step === undefined ? null : marks.find(m => m.step === o.step) ?? bad(`${what}: there is no step ${o.step}`), begin = num(o.at ?? 0, `${what}.at (seconds)`, 0, seconds) + (mark?.from ?? 0), fade = num(o.fade ?? 0.3, `${what}.fade`, 0, 5);
    if (o.clip) {
      const src = await lib.get(sex, o.clip.dict ?? bad(`${what}.clip is { dict, clip }`), o.clip.clip), rate = num(o.rate ?? 1, `${what}.rate`, 0.1, 4), from = num(o.from ?? 0, `${what}.from`, 0, src.seconds), last = Math.min(seconds, begin + (o.seconds ?? (src.seconds - from) / rate));
      const part = o.part ?? 'arms', set = part === 'body' ? null : under(PARTS[part] ?? bad(`${what}.part is ${PART_NAMES.join(', ')}, got ${JSON.stringify(part)}`)), n = src.n;
      const keys = [...src.tracks.keys()].filter(k => k.endsWith(':' + KINDS.bonerotation) && (set ? set.has(Number(k.split(':')[0])) : !/^0:/.test(k)));
      if (!keys.length) bad(`${what}: "${o.clip.clip}" does not move the ${part}`);
      out.push(poses => poses.forEach((pose, k) => {
        const t = k / P.FPS, w = P.showing(t, begin, last, fade);
        if (t < begin || t > last || w <= 0) return;
        const x = Math.min(n - 1, (from + (t - begin) * rate) * P.FPS), a = Math.floor(x), b = Math.min(n - 1, a + 1);
        for (const key of keys) { const rows = src.tracks.get(key), v = P.slerp(rows[a], rows[b], x - a), was = pose.get(key); pose.set(key, was ? P.slerp(was, v, w) : v); }
      }));
    } else {
      const last = Math.min(seconds, begin + num(o.seconds ?? seconds - begin, `${what}.seconds`, 0.05, seconds)), long = last - begin;
      const list = Object.entries(o.bones).map(([name, track]) => { const bone = boneOf(name) ?? bad(`${what}: no bone "${name}"`); return [(/^0x/i.test(bone) ? Number(bone) >>> 0 : joaat(bone)) + ':' + KINDS.bonerotation, timed(track, long, [3], `${what}.bones.${name}`)]; });
      out.push(poses => poses.forEach((pose, k) => {
        const t = k / P.FPS, w = P.showing(t, begin, last, fade);
        if (t < begin || t > last || w <= 0) return;
        for (const [key, of] of list) { const was = pose.get(key); if (!was) bad(`${what}: the performance does not turn that bone`); pose.set(key, P.slerp(was, turned(was, of(Math.min(long, t - begin))), w)); }
      }));
    }
  }
  return out;
}

// Someone with other legs plays the same pieces: their hips come up or down so that the feet are on the floor. lower: how much higher their
// middle is over the floor than that of the person the pieces are for.
export function sized(row, theirs, own, lower = 0) {
  const pose = row[0].src.pose(row[0].k), one = [{ p: [0, 0, 0], h: 0 }], low = legs => { const [f] = P.feetOf({ poses: [pose], move: one }, legs); return Math.min(f[0].toe[2], f[1].toe[2]); }, by = low(theirs) - low(own) - lower, root = joaat('SKEL_ROOT') + ':' + KINDS.bonetranslation;
  return Math.abs(by) < 0.002 ? null : poses => { for (const p of poses) { const v = p.get(root); if (v) p.set(root, [v[0], v[1], v[2] + by]); } };
}
