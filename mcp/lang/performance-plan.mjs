// A whole performance as one animation, worked out without the game: pieces of clips (walk cycles, starts, stops, turns, gestures) and a
// path over the ground become one row of poses with the place of the person beside it. modules/performance_clip.mjs reads the
// pieces from the game's files and loads the result.
//
// How the feet stay where they are. A walk of the game is made for a straight line and one length of step. Along a curve, or with
// steps a little longer, a foot on the ground would slide. So the pieces only say how the body moves and when a foot is down. Every
// time it is down it gets one place, the middle of where the pieces would have it, and the leg is bent to reach it. In the
// air the foot goes smoothly from the correction of one place to that of the next.
//
// Metres, degrees, seconds. x is right, y ahead, z up; a turn to the left is positive, as a heading is. Rotations are [x, y, z, w].
import { ClipError, KINDS, animationOf, footTag, joaat } from './clip-pack.mjs';

export const FPS = 30;
const bad = why => { throw new ClipError(why); };
const RAD = Math.PI / 180, TURN = KINDS.bonerotation, PLACE = KINDS.bonetranslation;

// ---- Rotations and vectors -------------------------------------------------------------------------------------------
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q, v) => { const [x, y, z, w] = q, a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]); return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]; };
export const yawed = deg => [0, 0, Math.sin(deg * RAD / 2), Math.cos(deg * RAD / 2)];
export const yawOf = q => Math.atan2(2 * (q[3] * q[2] + q[0] * q[1]), 1 - 2 * (q[1] * q[1] + q[2] * q[2])) / RAD;
export const wrap = d => ((d + 180) % 360 + 360) % 360 - 180;
const unit = q => { const l = Math.hypot(...q); return q.map(v => v / l); };
export const slerp = (a, b, x) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  if (d > 0.9995) return unit(a.map((v, i) => v + (s * b[i] - v) * x));
  const w = Math.acos(d), n = Math.sin(w), p = Math.sin((1 - x) * w) / n, q = s * Math.sin(x * w) / n;
  return a.map((v, i) => p * v + q * b[i]);
};
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), mix = (a, b, x) => a.map((v, i) => v + (b[i] - v) * x);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const about = (axis, angle) => { const l = Math.hypot(...axis) || 1, s = Math.sin(angle / 2); return [axis[0] / l * s, axis[1] / l * s, axis[2] / l * s, Math.cos(angle / 2)]; };
const between = (u, v) => { const c = cross(u, v), d = dot(u, v), l = Math.hypot(...u) * Math.hypot(...v); return l < 1e-9 || Math.hypot(...c) < 1e-9 ? [0, 0, 0, 1] : unit([...c, l + d]); };
// Where a person is: { p: [x, y, z], h: degrees }. One place seen from another, and back.
export const place = (at, by) => ({ p: add(at.p, qrot(yawed(at.h), by.p)), h: at.h + by.h });
export const seen = (from, at) => ({ p: qrot(yawed(-from.h), sub(at.p, from.p)), h: at.h - from.h });

// ---- The skeleton ----------------------------------------------------------------------------------------------------
const LEG = side => ['SKEL_ROOT', 'SKEL_PELVIS', `SKEL_${side}_THIGH`, `SKEL_${side}_CALF`, `SKEL_${side}_FOOT`, `SKEL_${side}_TOE0`];
export const SIDES = ['L', 'R'];
// bones: [{ name, t, r }], how each stands in its parent at rest.
export function legsOf(bones) {
  const by = new Map(bones.map(b => [b.name.toUpperCase(), b]));
  return SIDES.map(s => LEG(s).map(n => { const b = by.get(n) ?? bad(`the skeleton has no ${n}`); return { bone: joaat(n), turn: joaat(n) + ':' + TURN, place: joaat(n) + ':' + PLACE, t: b.t, r: b.r }; }));
}
// The leg of a pose as the game stacks it: world (here: from the person) place and turn of each bone.
function legIn(leg, pose, lift = 0) {
  const out = [];
  let p = [0, 0, 0], q = [0, 0, 0, 1];
  for (const b of leg) { p = add(p, qrot(q, pose.get(b.place) ?? b.t)); if (!out.length) p = [p[0], p[1], p[2] + lift]; q = qmul(q, pose.get(b.turn) ?? b.r); out.push({ p, q }); }
  return out;
}

// ---- A piece: one clip of the game, frame by frame ---------------------------------------------------------------------
// tracks: Map("bone:kind" -> [[..] a frame]); move: [{ p, h }] a frame, from where the clip begins; tags as readClips gives them.
export function piece({ name, tracks, move, tags = [], seconds }, legs) {
  const n = move.length, turn = [];
  // The heading as one going angle, so that a turn of more than half around stays one.
  move.forEach((m, k) => turn.push(k ? turn[k - 1] + wrap(m.h - turn[k - 1]) : m.h));
  const src = { name, tracks, tags, seconds, n, move: move.map((m, k) => ({ p: m.p, h: turn[k] })) };
  src.pose = k => { const o = new Map(), a = Math.max(0, Math.min(n - 1, Math.floor(k))), b = Math.min(n - 1, a + 1), x = Math.max(0, Math.min(1, k - a)); for (const [key, rows] of tracks) o.set(key, x < 1e-6 || rows[a] === rows[b] ? rows[a] : key.endsWith(':' + TURN) ? slerp(rows[a], rows[b], x) : mix(rows[a], rows[b], x)); return o; };
  src.at = k => { const a = Math.max(0, Math.min(n - 1, Math.floor(k))), b = Math.min(n - 1, a + 1), x = Math.max(0, Math.min(1, k - a)); return { p: mix(src.move[a].p, src.move[b].p, x), h: src.move[a].h + (src.move[b].h - src.move[a].h) * x }; };
  src.down = SIDES.map((_, s) => downOf(src, legs[s]));
  // From here on nothing more happens but standing: the clips that stop end with seconds of it.
  let rest = n - 1;
  while (rest > 1 && src.down.every(d => d[rest - 1]) && Math.hypot(...sub(src.move[rest - 1].p, src.move[n - 1].p)) < 0.01) rest--;
  src.rest = Math.min(n - 1, rest + 8);
  // A step of the walk: when the foot begins to stand.
  src.falls = SIDES.flatMap((_, s) => spans(src.down[s]).filter(([a]) => a > 0).map(([a]) => ({ side: s, k: a }))).sort((a, b) => a.k - b.k);
  return src;
}
// Whether a foot stands, a frame at a time: its toe hardly moves over the ground, and is not up in the air.
function downOf(src, leg) {
  const toe = src.move.map((m, k) => add(m.p, qrot(yawed(m.h), legIn(leg, src.pose(k))[5].p))), low = Math.min(...toe.map(p => p[2]));
  const pace = toe.map((_, k) => { const a = Math.max(0, k - 1), b = Math.min(src.n - 1, k + 1); return Math.hypot(...sub(toe[b], toe[a])) * FPS / Math.max(1, b - a); });
  const is = pace.map((v, k) => v < 0.35 && toe[k][2] < low + 0.09);
  return tidy(is, 3, 4);
}
export const spans = is => { const out = []; is.forEach((v, k) => { if (v && !is[k - 1]) out.push([k, k]); if (v) out.at(-1)[1] = k; }); return out; };
// Short breaks closed first, then what stands too short to be a step is left out.
function tidy(is, gap, least) {
  const out = [...is];
  for (const [a, b] of spans(out.map(v => !v))) if (a > 0 && b < out.length - 1 && b - a + 1 <= gap) out.fill(true, a, b + 1);
  for (const [a, b] of spans(out)) if (b - a + 1 < least && a > 0 && b < out.length - 1) out.fill(false, a, b + 1);
  return out;
}

// ---- The path ----------------------------------------------------------------------------------------------------------
// A line through the points, round at each: { length, at(s): { p, h } }. from: where the person stands and looks; the line leaves
// that way unless it goes sharply another way, which is a turn on the spot first.
export function pathOf(points, { round = 1 } = {}) {
  const pts = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.02).map(p => [p[0], p[1], p[2] ?? 0]);
  if (pts.length < 2) bad('a walk needs somewhere to go: its points are all in one place');
  // Corners become curves of the second degree that begin and end up to `round` metres from the corner.
  const row = [pts[0]], put = p => { const l = row.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 1e-4) row.push(p); };
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], u = sub(a, b), v = sub(c, b), lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    const r = Math.min(round, lu / 2, lv / 2), p = mix(b, a, r / lu), q = mix(b, c, r / lv);
    for (let k = 0; k <= 24; k++) { const x = k / 24; put(mix(mix(p, b, x), mix(b, q, x), x)); }
  }
  put(pts.at(-1));
  const s = [0];
  for (let i = 1; i < row.length; i++) s.push(s[i - 1] + Math.hypot(row[i][0] - row[i - 1][0], row[i][1] - row[i - 1][1]));
  const length = s.at(-1);
  const spot = d => { d = Math.max(0, Math.min(length, d)); let lo = 0, hi = s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= d) lo = m; else hi = m; } return mix(row[lo], row[hi], (d - s[lo]) / (s[hi] - s[lo])); };
  // A person looks a little ahead into a curve, and evenly: the way between a point behind and one before.
  const way = d => { const a = spot(d - 0.3), b = spot(d + 0.3); return Math.atan2(-(b[0] - a[0]), b[1] - a[1]) / RAD; };
  return { length, spot, at: d => ({ p: spot(d), h: way(d) }) };
}

// ---- Walking -----------------------------------------------------------------------------------------------------------
// Steps come in turns, left and right. The pieces are joined where the same foot comes down.
// kit: { start, stops: [..], cycle } of one pace; rate: how fast it is played. from and into: "stand", or "walk" when another pace comes
// before or after; side: the foot that comes down first then. Gives { row: [{ src, k (in its frames), s: metres so far }], side, scale }.
export function walkRow(kit, metres, { from = 'stand', into = 'stand', side: first = null, rate = 1 } = {}) {
  const ahead = (src, k) => src.at(k).p[1], { cycle } = kit;
  const plain = cycle.falls.filter(f => f.k > 1 && f.k < cycle.n - 3), start = from === 'stand' ? kit.start : null, stops = into === 'stand' ? kit.stops : [null];
  // The steps of a row have to be left, right, left, right.
  if (plain.length < 4 || plain.some((f, i) => i && f.side === plain[i - 1].side)) bad(`${cycle.name} has no even steps to walk with`);
  const half = (ahead(cycle, plain.at(-1).k) - ahead(cycle, plain[0].k)) / (plain.length - 1);
  // Leave the start at one of its steps, walk so many steps, come into the stop at one of its steps: the way that needs the least stretching.
  const leaves = start ? start.falls.filter(f => ahead(start, f.k) > 0.15) : [{ side: first ?? plain[0].side, k: 0, none: true }];
  let best = null;
  for (const stop of stops) for (const out of leaves) {
    const enters = stop ? stop.falls.filter(f => ahead(stop, stop.n - 1) - ahead(stop, f.k) > 0.05) : [{ side: null, none: true }];
    for (const inn of enters) {
      const a = out.none ? 0 : ahead(start, out.k), z = inn.none ? 0 : ahead(stop, Math.max(inn.k + 2, stop.rest)) - ahead(stop, inn.k), least = Math.max(0, Math.floor((metres - a - z) / half) - 1);
      for (let steps = least; steps <= least + 4; steps++) {
        if (!inn.none && (out.side + steps) % 2 !== inn.side) continue;
        const natural = a + steps * half + z;
        if (!(natural > 0) || (out.none && inn.none && !steps)) continue;
        // What is skipped of the start and the stop costs a little: they are what makes a person set off and come to rest.
        const cost = Math.abs(Math.log(metres / natural)) + 0.03 * (leaves.length - 1 - leaves.indexOf(out)) + 0.03 * enters.indexOf(inn);
        if (!best || cost < best.cost) best = { cost, stop, out, inn, steps, scale: metres / natural };
      }
    }
  }
  if (!best) bad(`no walk of ${metres.toFixed(2)} m can be made of these clips`);
  const row = [], { out, inn, steps, stop, scale } = best;
  let gone = 0;
  const run = (src, a, b) => { const n = Math.max(1, Math.round((b - a) / rate)); for (let i = row.length ? 1 : 0; i <= n; i++) { const k = a + (b - a) * i / n; row.push({ src, k, s: (gone + ahead(src, k) - ahead(src, a)) * scale }); } gone += ahead(src, b) - ahead(src, a); };
  if (!out.none) run(start, 0, out.k);
  let side = out.side, i = plain.findIndex(f => f.side === side);
  for (let n = 0; n < steps; n++) {
    if (i + 1 >= plain.length) i = plain.findIndex(f => f.side === side);
    run(cycle, plain[i].k, plain[i + 1].k);
    side = plain[++i].side;
  }
  if (!inn.none) run(stop, inn.k, Math.max(inn.k + 2, stop.rest));
  return { row, scale, steps, side };
}
// Several paces on one path: sections [{ metres, kit, rate }]. Where one goes over into the next the speed changes over half a second.
export function walkOf(sections) {
  const row = [], scales = [];
  let side = null, gone = 0;
  sections.forEach((sec, i) => {
    const w = walkRow(sec.kit, sec.metres, { from: i ? 'walk' : 'stand', into: i + 1 < sections.length ? 'walk' : 'stand', side, rate: sec.rate });
    const own = w.row.map(f => f.s);
    if (i) {
      const steps = own.map((v, k) => (k ? v - own[k - 1] : 0)), b = row.length - 1, back = Math.min(20, b), was = (row[b].s - row[b - back].s) / back, n = Math.min(16, steps.length - 1);
      for (let k = 1; k <= n; k++) steps[k] = was + (steps[k] - was) * ease(k / n);
      const sum = steps.reduce((a, v) => a + v, 0);
      let at = 0;
      steps.forEach((v, k) => { at += v; own[k] = at * sec.metres / sum; });
    }
    w.row.forEach((f, k) => { if (k || !i) row.push({ ...f, s: gone + own[k] }); });
    gone += sec.metres; side = w.side; scales.push(w.scale);
  });
  return { row, scales };
}

// ---- One row of all pieces --------------------------------------------------------------------------------------------
// The frames of the performance: { src, k, at: { p, h } }. A join takes `blend` seconds, in which the piece before goes on.
export function strip(parts) {
  const row = [], marks = [];
  for (const part of parts) {
    const first = row.length;
    // The last frame of a piece and the first of the next are one moment.
    part.frames.forEach((f, i) => { if (i || !first) row.push({ ...f, part: marks.length }); });
    marks.push({ ...part.mark, from: Math.max(0, first - 1) / FPS, to: (row.length - 1) / FPS });
  }
  return { row, marks };
}

// Poses of a row, joined: where the clip changes (or jumps within itself), the difference between the two at that moment is taken along and
// fades. So nothing is played twice, and a pose has no kink.
function poses(row, blend) {
  const out = [], n = Math.max(1, Math.round(blend * FPS));
  let off = null, since = 0;
  for (let i = 0; i < row.length; i++) {
    const f = row[i], b = row[i - 1], pose = f.src.pose(f.k);
    if (b && (b.src !== f.src || Math.abs(f.k - b.k) > 5)) {
      // What the piece before would have shown now, against what this one shows.
      const last = out[i - 1], went = b.src.pose(Math.min(b.src.n - 1, b.k + 1)), was = b.src.pose(b.k);
      off = new Map();
      for (const [key, v] of pose) {
        const p = last.get(key), x = went.get(key), y = was.get(key);
        if (!p) continue;
        if (key.endsWith(':' + TURN)) off.set(key, qmul(x && y ? qmul(p, qmul(qinv(y), x)) : p, qinv(v)));
        else off.set(key, sub(x && y ? add(p, sub(x, y)) : p, v));
      }
      since = i;
    }
    if (off) {
      const w = 1 - ease((i - since + 1) / (n + 1));
      if (w <= 0) off = null;
      else for (const [key, d] of off) { const v = pose.get(key); if (v) pose.set(key, key.endsWith(':' + TURN) ? qmul(slerp([0, 0, 0, 1], d, w), v) : add(v, d.map(q => q * w))); }
    }
    // A bone that only some pieces move keeps what it had.
    if (i) for (const [key, v] of out[i - 1]) if (!pose.has(key)) pose.set(key, v);
    out.push(pose);
  }
  // And one that only a later piece moves has that from the beginning.
  for (let i = out.length - 2; i >= 0; i--) if (out[i].size < out[i + 1].size) for (const [key, v] of out[i + 1]) if (!out[i].has(key)) out[i].set(key, v);
  return out;
}

// ---- The feet ----------------------------------------------------------------------------------------------------------
// Where each foot stands and when: [{ from, to (frames), p, turn }]. A foot that two pieces want far apart lifts between them.
// STEP: how much higher or lower than the path a foot may be put.
// SOFT: how straight a leg may be pulled, of its length; straighter only where the clip itself has it so. A leg pulled straight snaps in the knee.
const SOFT = 0.985, STEP = 0.35, FAR = 0.09, LIFT = 0.045, STRIDE = 11;
function standing(row, toes, ground) {
  const n = row.length, out = SIDES.map((_, s) => {
    const is = tidy(row.map(f => f.src.down[s][Math.max(0, Math.min(f.src.n - 1, Math.round(f.k)))]), 2, 3);
    return spans(is).map(([a, b]) => ({ from: a, to: b }));
  });
  const middle = (s, a, b) => { const l = []; for (let k = a; k <= b; k++) l.push(toes[s][k]); const h0 = l[0].h; return { p: [0, 1].map(i => l.reduce((v, x) => v + x.p[i], 0) / l.length), h: h0 + l.reduce((v, x) => v + wrap(x.h - h0), 0) / l.length }; };
  const stepped = [];
  out.forEach((list, s) => {
    for (let i = 0; i < list.length; i++) {
      const { from, to } = list[i], m = middle(s, from, to);
      let far = 0;
      for (let k = from; k <= to; k++) far = Math.max(far, Math.hypot(toes[s][k].p[0] - m.p[0], toes[s][k].p[1] - m.p[1]), Math.abs(wrap(toes[s][k].h - m.h)) * RAD * 0.25);
      if (far < FAR || to - from < 3 * STRIDE) { list[i] = { from, to, ...m }; continue; }
      // Where the two halves differ most: the step goes there, and not while the other foot is in the air.
      let cut = 0, most = -1;
      for (let k = from + 4; k <= to - 4 - STRIDE; k++) { const a = toes[s][k], b = toes[s][k + STRIDE], d = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) + Math.abs(wrap(a.h - b.h)) * RAD * 0.25; if (d > most) { most = d; cut = k; } }
      const busy = k => out[1 - s].every(o => k < o.from || k > o.to) || stepped.some(o => o.s !== s && k > o.a - 2 && k < o.b + 2);
      for (let d = 0; d < n; d++) { const c = [cut + d, cut - d].find(c => c > from + 3 && c + STRIDE < to - 3 && !Array.from({ length: STRIDE + 1 }, (_, q) => c + q).some(busy)); if (c !== undefined) { cut = c; break; } }
      if (most < 0.04 || cut + STRIDE >= to) { list[i] = { from, to, ...m }; continue; }
      stepped.push({ s, a: cut, b: cut + STRIDE });
      list.splice(i, 1, { from, to: cut }, { from: cut + STRIDE, to, lifted: true });
      i--;
    }
  });
  for (const list of out) for (const f of list) { f.p = [f.p[0], f.p[1], ground(f.p[0], f.p[1], f)]; }
  return out;
}

// Bends one leg so that its foot comes where it should; the knee stays in its plane.
function reach(leg, pose, lift, want) {
  const [, pelvis, thigh, calf, foot, toe] = legIn(leg, pose, lift);
  const l1 = Math.hypot(...sub(calf.p, thigh.p)), l2 = Math.hypot(...sub(foot.p, calf.p)), far = Math.min(Math.max(Math.hypot(...sub(want.p, thigh.p)), Math.abs(l1 - l2) + 0.02), (l1 + l2) * 0.9995);
  const u = sub(thigh.p, calf.p), v = sub(foot.p, calf.p), now = Math.acos(Math.max(-1, Math.min(1, dot(u, v) / l1 / l2))), then = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - far * far) / (2 * l1 * l2))));
  let axis = cross(u, v);
  if (Math.hypot(...axis) < 1e-5) axis = qrot(calf.q, [0, 0, 1]);
  const bent = about(axis, then - now), ankle = add(calf.p, qrot(bent, v)), swing = between(sub(ankle, thigh.p), sub(want.p, thigh.p));
  const q2 = qmul(swing, thigh.q), q3 = qmul(swing, qmul(bent, calf.q));
  pose.set(leg[2].turn, unit(qmul(qinv(pelvis.q), q2)));
  pose.set(leg[3].turn, unit(qmul(qinv(q2), q3)));
  pose.set(leg[4].turn, unit(qmul(qinv(q3), want.q)));
  return Math.hypot(...sub(want.p, thigh.p)) - (l1 + l2) * 0.9995;
}

// How the game turns the person while the body turns as it likes. Measured in the game: at 170 degrees a second and more, one frame that took 36 ms
// instead of 33 was enough to end the movement for the rest of the clip, and from there the turn came late; at 87 it never happened. So the
// person turns slower, before and after the body, and the bones hold the difference (settle). headings in degrees, a frame each.
export const FOLLOWS = 75;
export function steady(headings, most = FOLLOWS) {
  const n = headings.length, own = [headings[0]];
  for (let k = 1; k < n; k++) own.push(own[k - 1] + wrap(headings[k] - headings[k - 1]));
  // The first frame and the last three are the body's own (three, for the way is held back by LATE and would end short of it): a clip too short
  // for that at this pace turns as fast as it must.
  const pace = Math.max(most / FPS, n > 1 ? 1.2 * Math.abs(own[n - 1] - own[0]) / Math.max(1, n - 3) : 0), go = (v, to, d = pace) => v + Math.max(-d, Math.min(d, to - v));
  const late = [...own], soon = [...own];
  for (let k = 1; k < n; k++) late[k] = go(late[k - 1], own[k]);
  for (let k = n - 2; k >= 0; k--) soon[k] = go(soon[k + 1], own[k]);
  const even = own.map((_, k) => go(own[n - 1], go(own[0], (late[k] + soon[k]) / 2, pace * k), pace * Math.max(0, n - 3 - k)));
  // Where that is another turn than the body's its corners are rounded, and it goes over into the body's own within a quarter of a second.
  const W = 8, off = even.map((v, k) => Math.abs(v - own[k]) > 0.05), last = Array(n).fill(Infinity);
  for (let k = 0, d = Infinity; k < n; k++) { d = off[k] ? 0 : d + 1; last[k] = Math.min(last[k], d); }
  for (let k = n - 1, d = Infinity; k >= 0; k--) { d = off[k] ? 0 : d + 1; last[k] = Math.min(last[k], d); }
  return even.map((v, k) => {
    const w = 1 - ease((last[k] - W) / W), wide = Math.min(W, k, n - 1 - k);
    if (w <= 0) return own[k];
    let t = 0; for (let j = -wide; j <= wide; j++) t += even[k + j];
    return own[k] + (t / (2 * wide + 1) - own[k]) * w;
  });
}

// The performance itself. row: strip()'s; legs: legsOf(); ground(x, y): the height a foot stands on, or null for the height of the path.
export function settle(row, legs, { ground = null, blend = 0.3, over = [] } = {}) {
  const shown = poses(row, blend), n = row.length;
  for (const o of over) o(shown);
  // The toe over the ground as the pieces would have it.
  const toes = legs.map(leg => shown.map((pose, k) => { const l = legIn(leg, pose), at = row[k].at, q = yawed(at.h); return { p: add(at.p, qrot(q, l[5].p)), h: at.h + yawOf(l[5].q), up: l[5].p[2] }; }));
  // Heights are those of a person's middle when they stand. stand: what the floor is there; floor: what the piece takes it to be. In a clip that
  // sits down the person sinks and the floor stays.
  const stand = row.map(f => f.floor ?? f.at.p[2]), floor = row.map((f, k) => (f.hangs ? stand[k] : f.at.p[2] - (f.sunk ?? 0)));
  const zAt = (x, y, f) => { const z = stand[(f.from + f.to) >> 1], g = ground?.(x, y); return Number.isFinite(g) && Math.abs(g - z) < STEP ? g : z; };
  const steps = standing(row, toes, zAt), wants = legs.map(() => []);
  steps.forEach((list, s) => {
    const fix = (f, k) => { const t = toes[s][k]; return { p: [f.p[0] - t.p[0], f.p[1] - t.p[1], f.p[2] - floor[k]], h: wrap(f.h - t.h) }; };
    let i = 0;
    for (let k = 0; k < n; k++) {
      while (i < list.length && k > list[i].to) i++;
      const a = list[i - 1], b = list[i];
      let c;
      if (b && k >= b.from) c = fix(b, k);
      else if (a && b) {
        // In the air: from what the last place asked to what the next one asks, and high enough over a step up or a lifted foot.
        const x = (k - a.to) / (b.from - a.to), u = fix(a, a.to), v = fix(b, b.from), e = ease(x), rise = b.p[2] - a.p[2];
        const z0 = u.p[2] + floor[a.to], z1 = v.p[2] + floor[b.from], climb = ease(rise > 0 ? x * 1.8 : x * 1.8 - 0.8);
        c = { p: [u.p[0] + (v.p[0] - u.p[0]) * e, u.p[1] + (v.p[1] - u.p[1]) * e, z0 + (z1 - z0) * climb - floor[k] + (b.lifted ? LIFT : Math.abs(rise) > 0.05 ? 0.04 : 0) * Math.sin(Math.PI * x)], h: u.h + wrap(v.h - u.h) * e };
      } else c = b ? { ...fix(b, b.from) } : a ? { ...fix(a, a.to) } : { p: [0, 0, 0], h: 0 };
      wants[s].push(c);
    }
  });
  // What the foot should be, from the person: turned about the toe and set down there.
  const wantOf = (s, k, lift = 0) => {
    const c = wants[s][k], back = yawed(-row[k].at.h), l = legIn(legs[s], shown[k], lift), turn = yawed(c.h), d = qrot(back, c.p);
    const toe = [l[5].p[0] + d[0], l[5].p[1] + d[1], l[5].p[2] - lift + d[2]];
    return { p: add(toe, qrot(turn, sub(l[4].p, l[5].p))), q: qmul(turn, l[4].q) };
  };
  // Hips come down where a leg would not reach, evenly over the frames around it.
  const drop = shown.map((pose, k) => (row[k].seated === 1 ? 0 : Math.max(0, ...legs.map((leg, s) => {
    const w = wantOf(s, k), l = legIn(leg, pose), long = Math.hypot(...sub(l[3].p, l[2].p)) + Math.hypot(...sub(l[4].p, l[3].p)), full = Math.min(long * 0.998, Math.max(long * SOFT, Math.hypot(...sub(l[4].p, l[2].p)))), d = sub(w.p, l[2].p), flat = Math.hypot(d[0], d[1]);
    return Math.hypot(...d) <= full ? 0 : Math.min(0.25, -Math.sqrt(Math.max(0, full * full - flat * flat)) - d[2]);
  }))));
  // (Someone who sits or lies has a foot in the way of nothing: there the hips stay.)
  const wide = 5, most = drop.map((_, k) => Math.max(...drop.slice(Math.max(0, k - wide), k + wide + 1))), soft = most.map((_, k) => { let t = 0, w = 0; for (let j = -wide; j <= wide; j++) { const q = 1 + Math.cos(Math.PI * j / (wide + 1)); t += q * most[Math.max(0, Math.min(n - 1, k + j))]; w += q; } return t / w; });
  let worst = 0;
  shown.forEach((pose, k) => {
    const lift = -soft[k], need = legs.map((_, s) => wantOf(s, k, lift));
    legs.forEach((leg, s) => { worst = Math.max(worst, reach(leg, pose, lift, need[s])); });
    if (lift) { const r = legs[0][0]; pose.set(r.place, add(pose.get(r.place) ?? r.t, [0, 0, lift])); }
  });
  // Who sits is drawn lower and further back than where the game has them: they themselves stay on the floor before the seat (lay). Who turns
  // fast is drawn further round.
  const heading = steady(row.map(f => f.at.h)), move = row.map((f, k) => (f.base || Math.abs(heading[k] - f.at.h) > 0.01 ? { p: (f.base ?? f.at).p, h: heading[k] } : f.at));
  row.forEach((f, k) => {
    if (move[k] === f.at) return;
    const r = legs[0][0], { p, h } = seen(move[k], f.at), q = yawed(h);
    shown[k].set(r.place, add(p, qrot(q, shown[k].get(r.place) ?? r.t))); shown[k].set(r.turn, qmul(q, shown[k].get(r.turn) ?? r.r));
  });
  return { poses: shown, move, body: row.map(f => f.at), steps, worst: Math.max(0, worst), lowered: Math.max(...soft) };
}

// Where the feet are in the world, frame by frame: what the game should show, and what the tests and checks measure.
export function feetOf(result, legs) {
  return result.poses.map((pose, k) => { const at = result.move[k], q = yawed(at.h); return legs.map(leg => { const l = legIn(leg, pose); return { hips: add(at.p, qrot(q, l[1].p)), ankle: add(at.p, qrot(q, l[4].p)), toe: add(at.p, qrot(q, l[5].p)) }; }); });
}
// How far each foot moves over the ground while it stands: { mostM, bySide }.
export function slide(result, legs) {
  const feet = feetOf(result, legs), bySide = result.steps.map((list, s) => Math.max(0, ...list.map(({ from, to }) => { let m = 0; for (let k = from; k <= to; k++) m = Math.max(m, Math.hypot(feet[k][s].toe[0] - feet[from][s].toe[0], feet[k][s].toe[1] - feet[from][s].toe[1])); return m; })));
  return { mostM: Math.max(...bySide), bySide };
}

// ---- The steps of a performance ----------------------------------------------------------------------------------------
// steps, ready to be laid out (modules/performance_clip.mjs makes them of what an agent writes):
//   { do: 'walk', points, sections: [{ upTo: point, kit, rate }], round }   { do: 'turn', by: degrees, src }
//   { do: 'wheel', by, src, kit, radius, inner: 'lead' | 'second' }, a turn of two
//   { do: 'stand', seconds, src }   { do: 'clip', src, from, to (frames), rate, loop, seat: { p, h }, stands, up }
// A frame has at: { p, h }, where the body is, and base: { p, h } where that is not where the game has the person: it keeps everybody's middle
// over the floor and out of furniture, so a clip that sinks onto a seat stood still half way. The rest is in the bones (settle).
// begin: { p, h }. height(x, y): how high a person's middle is there, or null. Gives { row, marks, end }.
// The person's middle over uneven ground: evenly over what lies a step before and behind them.
export const onto = (at, height) => (height ? { ...at, p: [at.p[0], at.p[1], [-0.36, -0.24, -0.12, 0, 0.12, 0.24, 0.36].reduce((z, d) => { const q = qrot(yawed(at.h), [0, d, 0]); return z + (height(at.p[0] + q[0], at.p[1] + q[1]) ?? at.p[2]); }, 0) / 7] } : at);
export function lay(steps, begin, { height = null } = {}) {
  let cur = { p: [...begin.p], h: begin.h, floor: begin.floor ?? begin.p[2] };
  const parts = [];
  const floorOf = (at, z) => { const g = height?.(at.p[0], at.p[1]); return Number.isFinite(g) ? g : z; };
  for (const step of steps) {
    let frames, mark = { step: step.step, do: step.name ?? step.do };
    if (step.do === 'walk') {
      const path = pathOf([cur.p, ...step.points].map(q => [q[0], q[1], cur.floor]), { round: step.round }), near = q => { let best = 0, d = Infinity; for (let s = 0; s <= path.length + 0.01; s += 0.02) { const p = path.spot(s), e = Math.hypot(p[0] - q[0], p[1] - q[1]); if (e < d) { d = e; best = Math.min(s, path.length); } } return best; };
      let at = 0;
      const sections = step.sections.map((sec, i) => { const to = i + 1 < step.sections.length ? near(sec.upTo) : path.length, metres = to - at; at = to; return { ...sec, metres }; }).filter(s => s.metres > 0.05);
      const { row, scales } = walkOf(sections), off = wrap(cur.h - path.at(0).h), ends = step.heading === undefined ? 0 : wrap(step.heading - path.at(path.length).h), way = Math.min(1.2, path.length / 2);
      let last = null;
      frames = row.map(f => { const q = path.at(f.s), h = q.h + off * (1 - ease(f.s / way)) + ends * ease((f.s - path.length + way) / way); last = last === null ? cur.h : last + wrap(h - last); return { src: f.src, k: f.k, at: { p: q.p, h: last } }; });
      mark = { ...mark, metres: path.length, stretched: scales };
    } else if (step.do === 'turn') {
      const { src, by } = step, whole = src.move.at(-1).h - src.move[0].h, x = by / whole;
      // The turn is over when the heading rests and both feet are down again.
      let end = src.n - 1;
      while (end > 1 && Math.abs(src.move[end - 1].h - src.move.at(-1).h) < 0.7) end--;
      while (end < src.n - 1 && !src.down.every(d => d[end])) end++;
      end = Math.min(src.n - 1, end + 6);
      const drift = src.at(end).p, h0 = src.move[0].h, a = cur;
      frames = Array.from({ length: end + 1 }, (_, k) => { const m = src.move[k], part = (m.h - h0) / whole; return { src, k, apart: true, at: { p: add(a.p, qrot(yawed(a.h), [m.p[0] - drift[0] * part, m.p[1] - drift[1] * part, 0])), h: a.h + (k === end ? by : (m.h - h0) * x) } }; });
      mark = { ...mark, turned: by };
    } else if (step.do === 'wheel') {
      // Two side by side turn as two do: the inner one on the spot, the outer one walks around them. They keep their places beside each other.
      const { src, kit, by, radius, inner } = step, arc = Math.abs(by) * RAD * radius, { row, scale } = walkRow(kit, arc), h0 = src.move[0].h, whole = src.move.at(-1).h - h0, part = k => (src.move[k].h - h0) / whole, a = cur;
      const middle = place(a, { p: [inner === 'lead' ? 0 : by > 0 ? -radius : radius, 0, 0], h: 0 }).p;
      let k = 0;
      frames = row.map(f => {
        const x = Math.min(1, f.s / arc), h = a.h + by * x;
        while (k < src.n - 1 && part(k + 1) <= x + 1e-6) k++;
        const spot = { src, k: Math.min(src.n - 1, k + (k < src.n - 1 ? Math.max(0, Math.min(1, (x - part(k)) / Math.max(1e-6, part(k + 1) - part(k)))) : 0)) }, walks = { src: f.src, k: f.k };
        return { ...(inner === 'lead' ? spot : walks), mate: inner === 'lead' ? walks : spot, at: { p: add(middle, qrot(yawed(by * x), sub(a.p, middle))), h } };
      });
      mark = { ...mark, do: 'turn', turned: by, ...(scale < 0.6 && { stretched: [scale] }), metres: inner === 'lead' ? 0 : arc };
    } else if (step.do === 'stand') {
      // The idle clip goes to and fro, so that it never jumps.
      const n = Math.max(1, Math.round(step.seconds * FPS)), t = step.src.n - 1, a = { p: cur.p, h: cur.h };
      frames = Array.from({ length: n + 1 }, (_, i) => { const k = i % (2 * t); return { src: step.src, k: k <= t ? k : 2 * t - k, at: a, ...(cur.base && { base: cur.base }) }; });
    } else {
      // A clip that belongs to a thing (a seat) has its places seen from there; others go on from where the person is.
      // stands: how high the person's middle is in the clip when they stand. loop: seconds, again and again.
      const { src, from = 0, to = src.n - 1, rate = 1, seat = null, loop = 0 } = step, whole = to - from, n = Math.max(1, Math.round(loop ? loop * FPS : whole / rate)), a = cur, first = src.at(from), stands = step.stands ?? first.p[2];
      const at = k => (seat ? place(seat, src.at(k)) : place(a, seen(first, src.at(k)))), off = step.set ? { p: [0, 0, 0], h: 0 } : { p: sub(a.p, at(from).p), h: wrap(a.h - at(from).h) }, way = Math.min(36, n / 2);
      // Who comes out of a seat stands on the floor at the end, whatever the height of the seat.
      const end = at(to), up = step.up ? floorOf(end, a.floor) - end.p[2] : 0;
      let turned = step.set ? at(from).h : null;
      frames = Array.from({ length: n + 1 }, (_, i) => {
        const k = loop ? from + (i * rate) % whole : from + whole * i / n, p = at(k), w = loop || step.stay ? 1 : 1 - ease(i / way), h = p.h + off.h * w, z = loop || step.stay ? off.p[2] : off.p[2] * w + up * ease((i - n + way) / way);
        turned = turned === null ? a.h : turned + wrap(h - turned);
        const now = [p.p[0] + off.p[0] * w, p.p[1] + off.p[1] * w, p.p[2] + z], sunk = src.at(k).p[2] - stands, low = floorOf({ p: now }, a.floor);
        const base = !seat && now[2] < low - 0.02 ? { p: [now[0], now[1], low], h: turned } : null;
        return { src, k, at: { p: now, h: turned }, ...(base && { base }), ...(seat && { seated: step.sits ? 1 : Math.max(0, Math.min(1, -sunk / stands)) }), ...(step.hangs && { hangs: true }), sunk, floor: a.floor, apart: true };
      });
    }
    if (step.seat) {
      // Where the game has the person meanwhile: they go along until the body leaves for the seat, stay there while it is away, out of the seat's
      // own shape, and once it stands again they come to it. How they turn is up to steady().
      const { src, seat } = step, first = src.at(step.from ?? 0), leaves = k => { const m = src.at(k); return Math.hypot(...sub(m.p, first.p)) > 0.015 || Math.abs(m.h - first.h) > 2; }, z = frames[0].floor, there = frames.at(-1).at.p;
      let held = cur.base?.p ?? (step.set ? [cur.p[0], cur.p[1], z] : null);
      if (step.up) {
        let up = frames.length - 1;
        while (up > 1 && Math.hypot(...sub(frames[up - 1].at.p, there)) < 0.02 && frames.length - up < 45) up--;
        const from = held ?? [...frames[0].at.p.slice(0, 2), z], n = Math.max(1, frames.length - 1 - up);
        frames.forEach((f, i) => { const x = ease((i - up) / n); f.base = x >= 1 ? undefined : { p: mix(from, there, x), h: f.at.h }; });
      } else for (const f of frames) { const p = held ?? [f.at.p[0], f.at.p[1], z]; f.base = { p, h: f.at.h }; if (!held && leaves(f.k)) held = p; }
    }
    if (step.do !== 'clip') frames = frames.map(f => ({ ...f, at: onto(f.at, height) }));
    parts.push({ mark, frames });
    const last = frames.at(-1);
    cur = { ...last.at, ...(last.base && !step.up && { base: last.base }), floor: step.up ? last.at.p[2] : last.floor ?? last.at.p[2] };
  }
  return { ...strip(parts), end: cur };
}
// Someone beside: the same frames, at a place that stays the same seen from the first one.
// Where each turns on their own spot (a clip that turns around to sit), the second one keeps their place in the world meanwhile.
// lower: how much higher their middle is when they stand (they are smaller: below 0); on a seat both are on its top.
export function beside(row, by, height = null, lower = 0) {
  let rel = by, way = null;
  return row.map((f, i) => {
    if (f.apart && !way) { const b = row[Math.max(0, i - 1)].at; way = sub(place(b, rel).p, b.p); }
    if (!f.apart && way) { rel = { p: qrot(yawed(-row[i - 1].at.h), way), h: rel.h }; way = null; }
    const at = way ? { p: add(f.at.p, way), h: f.at.h + rel.h } : place(f.at, rel), on = f.seated ?? 0;
    at.p = add(at.p, [0, 0, lower * (1 - on)]);
    if (f.base) f = { ...f, base: { p: add(add(f.base.p, sub(at.p, f.at.p)), [0, 0, lower * on]), h: f.base.h + rel.h } };
    return { ...f, ...f.mate, ...(f.sunk === undefined ? { at: onto(at, height) } : { at, sunk: f.sunk - lower * on, floor: f.floor + lower }) };
  });
}

// ---- Layers ------------------------------------------------------------------------------------------------------------
// How much of a layer shows at a time: in and out over `fade` seconds.
export const showing = (t, from, to, fade) => Math.min(ease((t - from) / Math.max(1e-3, fade)), ease((to - t) / Math.max(1e-3, fade)));

// ---- Between the frames ------------------------------------------------------------------------------------------------
// The same performance with a frame between every two: every value goes on along one curve without a kink through all frames (a cubic spline), where the
// game itself goes straight from one to the next. rows: lists of numbers.
export function filled(rows, turns = false) {
  const n = rows.length, size = rows[0].length;
  if (rows.every(v => v === rows[0])) return Array(2 * n - 1).fill(rows[0]);
  const v = rows.map(r => [...r]);
  if (turns) for (let k = 1; k < n; k++) if (v[k].reduce((s, x, i) => s + x * v[k - 1][i], 0) < 0) v[k] = v[k].map(x => -x);
  // How much the curve is bent at each frame; at both ends as at the next one.
  const bend = v.map(() => Array(size).fill(0)), c = Array(n).fill(0);
  if (n > 3) {
    for (let k = 1; k < n - 1; k++) { const m = (k === 1 || k === n - 2 ? 5 : 4) - c[k - 1]; c[k] = 1 / m; for (let i = 0; i < size; i++) bend[k][i] = (6 * (v[k + 1][i] - 2 * v[k][i] + v[k - 1][i]) - bend[k - 1][i]) / m; }
    for (let k = n - 3; k > 0; k--) for (let i = 0; i < size; i++) bend[k][i] -= c[k] * bend[k + 1][i];
    bend[0] = bend[1]; bend[n - 1] = bend[n - 2];
  }
  const out = [];
  for (let k = 0; k < n; k++) { out.push(turns ? unit(v[k]) : v[k]); if (k + 1 < n) { const m = v[k].map((x, i) => (x + v[k + 1][i]) / 2 - (bend[k][i] + bend[k + 1][i]) / 16); out.push(turns ? unit(m) : m); } }
  return out;
}
export function finer({ poses: shown, move, ...rest }) {
  const out = Array.from({ length: 2 * shown.length - 1 }, () => new Map());
  for (const key of shown[0].keys()) filled(shown.map(p => p.get(key)), key.endsWith(':' + TURN)).forEach((v, k) => out[k].set(key, v));
  const h = [move[0].h]; for (let k = 1; k < move.length; k++) h.push(h[k - 1] + wrap(move[k].h - move[k - 1].h));
  return { ...rest, poses: out, move: filled(move.map((m, k) => [...m.p, h[k]])).map(v => ({ p: v.slice(0, 3), h: v[3] })), fps: 2 * FPS };
}

// ---- As a clip ----------------------------------------------------------------------------------------------------------
// The performance as animations of a clip and its tags. base: the animations of a clip that has the skeleton and says where the person
// goes ({ tracks, values: [{ still }], signature, flags }); a bone the performance does not move stands as there. begin: where the person starts.
// size: how large the person is against the skeleton. The game multiplies what a clip says of places by it, the way over the ground too.
// The game was measured to have moved the person already where the pose goes next (33 ms at 30 frames a second), so a foot that stands slides a
// little while they walk faster or slower. LATE, in frames of the clip, holds the way back by 23 ms: between what 30 and 60 frames a second need.
export const LATE = 0.7;
// A number in each of the game's clips: 1 and the game moves the hips up or down by how the person differs from the one the clip was made on. Here the
// bones are already worked out for this person, and it did so again: a woman was 8.8 cm too low in every such clip (a body of size 1). With 0 the hips are where the plan has them, within 1 mm.
const REFIT = 0xfa019324;
export function clipFrom(base, { poses: shown, move, steps, fps = FPS }, begin, size = 1, name = 'performance') {
  const frames = shown.length, seconds = (frames - 1) / fps, late = LATE * fps / FPS, held = k => { const x = Math.max(0, k - late), a = Math.floor(x), b = Math.min(frames - 1, a + 1); return { p: mix(move[a].p, move[b].p, x - a), h: move[a].h + (move[b].h - move[a].h) * (x - a) }; }, from = { p: begin.p, h: begin.h };
  const ways = move.map((_, k) => seen(from, held(k))), has = kind => base.some(b => b.tracks.some(t => t.kind === kind));
  if (!has(KINDS.movetranslation) || !has(KINDS.moverotation)) bad('the clip it begins with does not say where the person goes');
  const animations = base.map((b, i) => animationOf({ name: `pack:/${name}_${i}.anim`, frames, seconds, signature: b.signature, flags: b.tracks.some(t => t.kind === KINDS.movetranslation) ? b.flags | 0x10 : b.flags, tracks: b.tracks,
    values: b.tracks.map((t, k) => {
      if (t.kind === KINDS.movetranslation) return { frames: ways.map(w => w.p.map(v => v / size)) };
      if (t.kind === KINDS.moverotation) return { frames: ways.map(w => yawed(w.h)) };
      if (t.bone === REFIT) return { still: [0] };
      const key = t.bone + ':' + t.kind;
      return shown[0].has(key) ? { frames: shown.map(p => (t.kind === PLACE ? p.get(key).map(v => v / size) : p.get(key))) } : { still: b.values[k].still };
    }) }));
  // Where a foot comes down in a step; where it already stands at the beginning is none.
  const tags = steps.flatMap((list, s) => list.filter(f => f.from > 0).map(f => footTag(f.from * fps / FPS / (frames - 1), s === 1))).sort((a, b) => a.from - b.from);
  return { animations, tags, seconds, frames };
}
