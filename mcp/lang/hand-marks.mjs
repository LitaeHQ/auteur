// Hands that are where they were asked to be at the second they were asked to be there, on top of any row of poses (performance-plan.mjs): somebody
// who stands, walks or sits. Worked out without the game; modules/performance_clip.mjs gives it to the language as `hands` of anim.compose.
//
// How it stays smooth. What an arm does is written as a few numbers: where the palm is seen from the chest, which way the elbow bends, and the three
// angles of the wrist. A mark is one set of them, and the clip underneath is another in every frame. Between two marks the numbers go over along the
// curve with the least jerk there is (a polynomial of the fifth degree, or a chain of them through marks that are passed), and only then the bones are
// worked out. So nothing begins or ends with a kink, and an elbow or a wrist between two ways a body can hold them is one as well.
//
// Metres, degrees, seconds. x is right, y ahead, z up, seen from the person. Bones as the game has them: an arm's bones lie along their x; the elbow
// turns about its z alone; the forearm's own twist stands in the hand; the palm looks along -z of the right hand and +z of the left.
import { ClipError, KINDS, joaat } from './clip-pack.mjs';
import { qinv, qmul, qrot, slerp, yawed } from './performance-plan.mjs';
import { num, only } from './performance-steps.mjs';

const bad = why => { throw new ClipError(why); };
const RAD = Math.PI / 180, TURN = ':' + KINDS.bonerotation, PLACE = ':' + KINDS.bonetranslation;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], by = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], long = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = long(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const about = (axis, angle) => { const u = unit(axis), s = Math.sin(angle / 2); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(angle / 2)]; };
const turnBy = v => { const l = long(v); return l < 1e-12 ? [0, 0, 0, 1] : about(v, l); };
// The rotation whose axes are these three.
function fromAxes(x, y, z) {
  const t = x[0] + y[1] + z[2]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
  const l = Math.hypot(...q); return q.map(v => v / l);
}

// ---- What a body can do -----------------------------------------------------------------------------------------------
// Degrees, for the right side; the left is its mirror. Of the wrist: twist of the forearm (- palm down), bend (+ towards the palm), side (+ towards the thumb).
export const LIMITS = { elbow: [0, 150], twist: [-90, 95], bend: [-75, 80], side: [-45, 35] };
// How far an arm is stretched at most, of its length: a straight one snaps. And how fast a hand goes (m/s, m/s^2), seen from the chest.
const STRETCH = 0.955, SPEED = 5, ACCEL = 90;
const SHRUG = 16;                                     // how far a shoulder comes along, in degrees

// The hand's rotation in the forearm as three angles in degrees, and back.
export function wristOf(q) {
  let [x, y, z, w] = q; const l = Math.hypot(x, w) || 1, t = [x / l, 0, 0, w / l]; let s = qmul(q, qinv(t));
  let twist = 2 * Math.atan2(t[0], t[3]) / RAD; if (s[3] < 0) s = s.map(v => -v);
  twist = ((twist + 180) % 360 + 360) % 360 - 180;
  const a = 2 * Math.acos(clamp(s[3], -1, 1)), k = a < 1e-9 ? 2 : a / Math.sin(a / 2);
  return [twist, s[1] * k / RAD, s[2] * k / RAD];
}
// Within its limits an angle is as it is; a chain of marks that swings beyond them is held back softly.
const eased = (v, [a, b]) => (v > b ? soft(v, b, b + 6) : v < a ? soft(v, a, a - 6) : v);
const wristFrom = ([twist, y, z]) => qmul(turnBy([0, y * RAD, z * RAD]), about([1, 0, 0], twist * RAD));

// How many degrees an upper arm is beyond what a shoulder can do. u: its direction from the chest, h: the axis of its elbow. side: 1 right, -1 left.
function shoulderOver(u, h, side) {
  const out = u[0] * side, ahead = u[1], up = u[2], deg = v => Math.max(0, v) / RAD;
  // Turned about itself: against the arm that was lifted there from hanging down with the elbow bending ahead, whose axis points to the right.
  const c = -up, lift = cross([0, 0, -1], u), q = c < -0.999 ? about([1, 0, 0], Math.PI) : (l => l.map(v => v / Math.hypot(...l)))([...lift, 1 + c]);
  const from = qrot(q, [1, 0, 0]), turned = Math.atan2(dot(cross(from, h), u), dot(from, h)) / RAD * side, free = 95 + 85 * clamp((up + 0.2) / 0.9, 0, 1);
  return Math.max(deg(-0.72 - ahead), deg(-0.25 - 0.6 * Math.max(0, ahead) - out), Math.max(0, Math.abs(turned) - free));
}

// ---- The skeleton ------------------------------------------------------------------------------------------------------
export const HANDS = ['right', 'left'];
const S = { right: 'R', left: 'L' }, SIDE = { right: 1, left: -1 };
const TRUNK = ['SKEL_ROOT', 'SKEL_PELVIS', 'SKEL_SPINE_ROOT', 'SKEL_SPINE0', 'SKEL_SPINE1', 'SKEL_SPINE2', 'SKEL_SPINE3', 'SKEL_SPINE4', 'SKEL_SPINE5', 'SKEL_SPINE6', 'SKEL_NECK0', 'SKEL_NECK1', 'SKEL_NECK2', 'SKEL_HEAD', ...['L', 'R'].flatMap(s => ['THIGH', 'CALF', 'CLAVICLE'].map(b => `SKEL_${s}_${b}`))];
const FINGERS = [0, 1, 2, 3, 4].flatMap(f => (f ? [0, 1, 2, 3] : [0, 1, 2]).map(k => [f, k, `FINGER${f}${k}`]));
// How far each joint of a finger is bent from how the skeleton has it, in degrees: the thumb's three, then the four of any other finger.
const SHAPES = { open: [[10, 8, 5], [8, 8, 10, 5]], fist: [[-20, -35, -40], [-65, -75, -45, -25]], point: [[-20, -35, -40], [-65, -75, -45, -25]] };
export const SHAPE_NAMES = Object.keys(SHAPES);

// bones: [{ name, up, t, r }] as clip-source.mjs gives a skeleton. size: of the person.
export function rigOf(bones, size = 1) {
  const all = new Map(bones.map(b => [b.name, b])), rest = new Map();
  const bone = name => { const b = all.get(name) ?? bad(`the skeleton has no ${name}`); return { name, up: b.up, t: b.t, r: b.r, turn: joaat(name) + TURN, place: joaat(name) + PLACE }; };
  // The skeleton in the file looks backwards.
  const at = name => { if (!name) return { p: [0, 0, 0], q: [0, 0, 1, 0] }; if (!rest.has(name)) { const b = bone(name), u = at(b.up); rest.set(name, { p: add(u.p, qrot(u.q, b.t)), q: qmul(u.q, b.r) }); } return rest.get(name); };
  const trunk = TRUNK.filter(n => all.has(n)).map(bone);
  // What hangs between two of them (none in the game's own skeleton) would be missed.
  const known = new Set(trunk.map(b => b.name)); for (const b of trunk) if (b.up && !known.has(b.up)) bad(`the skeleton has ${b.up} above ${b.name}`);
  const arms = Object.fromEntries(HANDS.map(h => { const [upper, fore, hand] = ['UPPERARM', 'FOREARM', 'HAND'].map(b => bone(`SKEL_${S[h]}_${b}`)); return [h, { side: SIDE[h], clavicle: `SKEL_${S[h]}_CLAVICLE`, upper, fore, hand, fingers: FINGERS.map(([f, k, n]) => ({ f, k, ...bone(`SKEL_${S[h]}_${n}`) })) }]; }));
  return { size, trunk, arms, rest: at, chest: 'SKEL_SPINE6' };
}
// Where the bones of the trunk are in a pose, seen from the person: Map(name -> { p, q }).
function trunkIn(rig, pose) {
  const out = new Map(), top = { p: [0, 0, 0], q: [0, 0, 0, 1] };
  for (const b of rig.trunk) { const u = b.up ? out.get(b.up) : top; out.set(b.name, { p: add(u.p, qrot(u.q, pose.get(b.place) ?? b.t)), q: qmul(u.q, pose.get(b.turn) ?? b.r) }); }
  return out;
}
// The arm of a pose: { shoulder, elbow, wrist, upperQ, foreQ, handQ }.
export function armIn(rig, hand, pose, trunk = trunkIn(rig, pose)) {
  const a = rig.arms[hand], c = trunk.get(a.clavicle), of = (u, b) => ({ p: add(u.p, qrot(u.q, pose.get(b.place) ?? b.t)), q: qmul(u.q, pose.get(b.turn) ?? b.r) }), u = of(c, a.upper), f = of(u, a.fore), h = of(f, a.hand);
  return { shoulder: u.p, elbow: f.p, wrist: h.p, upperQ: u.q, foreQ: f.q, handQ: h.q };
}
// The person's own axes as the chest carries them.
const carried = (rig, trunk, name) => qmul(trunk.get(name).q, qinv(rig.rest(name).q));

// The point of a hand that is put on a mark, in the hand's own axes.
const PARTS = ['palm', 'fingertips', 'wrist'];
function touch(rig, hand, part, pose) {
  const { side, fingers } = rig.arms[hand], z = -side * 0.025 * rig.size;
  if (part === 'wrist') return [0, 0, 0];
  if (part === 'palm') return [0.075 * rig.size, 0, z];
  // The ends of the first two fingers, as they are bent then.
  const end = f => { let p = [0, 0, 0], q = [0, 0, 0, 1]; for (const b of fingers) if (b.f === f) { p = add(p, qrot(q, pose.get(b.place) ?? b.t)); q = qmul(q, pose.get(b.turn) ?? b.r); } return add(p, qrot(q, [0.02 * rig.size, 0, 0])); };
  return by(add(end(1), end(2)), 0.5);
}

// ---- Places on a body ----------------------------------------------------------------------------------------------------
// [bone (_ for the side), out, ahead, up from the bone in metres, which way the skin looks there, what touches it, whose side when none is said].
// Measured on the skeleton's own surface bones (hips, breastbone, ears, mouth) with a hand's width of cloth.
const BODY = {
  chest: ['SKEL_SPINE5', 0, 0.175, 0.01, [0, 1, 0]], heart: ['SKEL_SPINE5', -0.07, 0.17, 0, [0, 1, 0], 'palm', 'right'], belly: ['SKEL_SPINE1', 0, 0.135, 0.03, [0, 1, 0]],
  hip: ['SKEL_SPINE0', 0.16, 0.02, 0.1, [1, 0.2, 0]], thigh: ['SKEL__THIGH', 0.02, 0.1, -0.25, [0, 1, 0]], knee: ['SKEL__CALF', 0.01, 0.075, 0.01, [0, 1, 0]],
  shoulder: ['SKEL__CLAVICLE', 0.14, 0.02, 0.07, [0, 0.2, 1], 'palm', 'other'], neck: ['SKEL_NECK1', 0.065, 0.01, 0.02, [1, 0, 0]],
  chin: ['SKEL_HEAD', 0, 0.105, -0.06, [0, 1, -0.4], 'fingertips'], mouth: ['SKEL_HEAD', 0, 0.115, -0.02, [0, 1, 0], 'fingertips'], nose: ['SKEL_HEAD', 0, 0.13, 0.025, [0, 1, 0], 'fingertips'],
  cheek: ['SKEL_HEAD', 0.06, 0.075, 0, [1, 0.6, 0], 'fingertips'], ear: ['SKEL_HEAD', 0.095, 0, 0.03, [1, 0, 0], 'fingertips'], temple: ['SKEL_HEAD', 0.08, 0.055, 0.065, [1, 0.3, 0], 'fingertips'],
  forehead: ['SKEL_HEAD', 0.01, 0.11, 0.1, [0, 1, 0.2], 'fingertips'], head: ['SKEL_HEAD', 0, 0.01, 0.18, [0, 0, 1]],
};
export const BODY_PLACES = Object.keys(BODY);
export function bodyPlace(name, hand, what) {
  const m = /^(?:(left|right|other|own) )?(\w+)$/.exec(String(name).trim().toLowerCase()), row = m && Object.hasOwn(BODY, m[2]) ? BODY[m[2]] : null;
  if (!row) return bad(`${what}: "${name}" is no place on the own body (a person or a thing is given itself, not its name). There are ${BODY_PLACES.join(', ')}, with "left", "right" or "other" before one that is there twice`);
  const [bone, out, ahead, up, normal, part = 'palm', own = 'own'] = row, said = m[1] ?? own, whose = said === 'own' ? hand : said === 'other' ? HANDS.find(h => h !== hand) : said, side = SIDE[whose];
  return { bone: bone.replace('__', `_${S[whose]}_`), off: [out * side, ahead, up], normal: unit([normal[0] * side, normal[1], normal[2]]), part };
}
// On somebody else's body: the shoulder that is nearer, when none is said. apart(place) -> metres to it.
export function theirPlace(name, hand, what, apart) {
  const said = /^\s*(left|right|other|own) /i.test(String(name));
  return said ? bodyPlace(name, hand, what) : HANDS.map(side => bodyPlace(`${side} ${String(name).trim()}`, hand, what)).map(p => [apart(p), p]).sort((a, b) => a[0] - b[0])[0][1];
}
// That place on a body in a pose, seen from the person: { p, q (the person's axes as they are carried there), normal }.
export function placeOn(rig, trunk, at) { const q = carried(rig, trunk, at.bone); return { p: add(trunk.get(at.bone).p, qrot(q, by(at.off, rig.size))), q, normal: qrot(q, at.normal) }; }

// ---- The bones of an arm for a place -----------------------------------------------------------------------------------
// Goes over into its end without a kink, so that a part of the way that is too far off (or too near the shoulder) only comes as near as it can.
const soft = (x, a, m) => ((x - a) * (m - a) <= 0 ? x : a + (m - a) * Math.tanh((x - a) / (m - a)));
const FOLDED = [0.305, 0.262], NEAR = 0.32;                        // the wrist's nearest to the shoulder, of the arm's length: an elbow bent by 150 degrees
// Which way the elbow bends is one angle: that of its axis about the line from the shoulder to the hand, against axes carried to that line the shortest
// way from one that points ahead. They are the same smooth thing everywhere but straight behind and above the back, where no hand goes.
const MIDDLE = side => { const d = unit([side * 0.3, 0.9, -0.3]), a = unit(cross(d, [0, 0, 1])); return { d, a, b: cross(d, a) }; }, FRAMES = { 1: MIDDLE(1), [-1]: MIDDLE(-1) };
const arc = (u, v) => { const c = cross(u, v), q = [...c, 1 + dot(u, v)], l = Math.hypot(...q) || 1; return q.map(x => x / l); };
const swivel = (side, dir, hinge) => { const f = FRAMES[side], v = qrot(arc(dir, f.d), hinge); return Math.atan2(dot(v, f.b), dot(v, f.a)); };
const hingeAt = (side, dir, angle) => { const f = FRAMES[side]; return qrot(arc(f.d, dir), add(by(f.a, Math.cos(angle)), by(f.b, Math.sin(angle)))); };
// chest: the rotation of the axes the angle is seen in.
function bend(l1, l2, shoulder, wrist, { side, chest, angle }) {
  const way = sub(wrist, shoulder), full = l1 + l2, d = soft(soft(long(way) / full, STRETCH, 0.9995), ...FOLDED) * full, dir = unit(way);
  const h = qrot(chest, hingeAt(side, qrot(qinv(chest), dir), angle));
  const flex = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1)), a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const u = qrot(about(h, -a), dir), upperQ = fromAxes(u, cross(h, u), h), foreQ = qmul(upperQ, about([0, 0, 1], flex)), elbow = add(shoulder, by(u, l1));
  return { u, h, flex: flex / RAD, upperQ, foreQ, elbow, wrist: add(elbow, qrot(foreQ, [l2, 0, 0])), over: Math.max(long(way) - STRETCH * full, NEAR * full - long(way)), near: long(way) < full / 2 };
}

// ---- The way from mark to mark -----------------------------------------------------------------------------------------
// knots: [{ t, at (which of the sources), pass }]. Gives weights(t): how much of each source there is, adding up to 1. Between two knots where the
// hand rests the way with the least jerk; through knots that are passed speed and acceleration are those that keep the third and fourth
// derivative going on, which is the least jerk for the whole chain.
export function weightsOf(knots, sources) {
  const quintic = (T, p0, v0, a0, p1, v1, a1) => [p0, v0, a0 / 2, (20 * (p1 - p0) - (8 * v1 + 12 * v0) * T - (3 * a0 - a1) * T * T) / (2 * T ** 3), (30 * (p0 - p1) + (14 * v1 + 16 * v0) * T + (3 * a0 - 2 * a1) * T * T) / (2 * T ** 4), (12 * (p1 - p0) - 6 * (v1 + v0) * T - (a0 - a1) * T * T) / (2 * T ** 5)];
  const segs = [];
  for (let i = 0; i + 1 < knots.length;) {
    let j = i + 1; while (j < knots.length - 1 && knots[j].pass) j++;
    const run = knots.slice(i, j + 1), m = run.length - 2, T = run.slice(1).map((k, n) => k.t - run[n].t), used = [...new Set(run.map(k => k.at))];
    // For each source a curve that is 1 at its own knots and 0 at the others: x holds speed and acceleration at the knots between.
    const curve = (p, x) => T.map((d, n) => quintic(d, p[n], n ? x[2 * n - 2] : 0, n ? x[2 * n - 1] : 0, p[n + 1], n < m ? x[2 * n] : 0, n < m ? x[2 * n + 1] : 0));
    const gaps = (p, x) => { const c = curve(p, x); return Array.from({ length: m }, (_, n) => { const a = c[n], d = T[n], b = c[n + 1]; return [6 * a[3] + 24 * a[4] * d + 60 * a[5] * d * d - 6 * b[3], 24 * a[4] + 120 * a[5] * d - 24 * b[4]]; }).flat(); };
    const zero = Array(2 * m).fill(0), none = run.map(() => 0), cols = zero.map((_, k) => gaps(none, zero.map((_, q) => +(q === k))));
    const curves = used.map(s => { const p = run.map(k => +(k.at === s)), x = m ? solve(zero.map((_, r) => cols.map(c => c[r])), gaps(p, zero).map(v => -v)) : []; return curve(p, x); });
    T.forEach((d, n) => segs.push({ from: run[n].t, to: run[n + 1].t, list: used.map((s, k) => [s, curves[k][n]]) }));
    i = j;
  }
  return t => {
    const w = Array(sources).fill(0);
    if (t <= knots[0].t) { w[knots[0].at] = 1; return w; }
    if (t >= knots.at(-1).t) { w[knots.at(-1).at] = 1; return w; }
    const g = segs.find(s => t <= s.to), x = t - g.from;
    for (const [s, c] of g.list) w[s] += c[0] + x * (c[1] + x * (c[2] + x * (c[3] + x * (c[4] + x * c[5]))));
    return w;
  };
}
function solve(m, b) {
  const n = b.length, a = m.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; [a[i], a[p]] = [a[p], a[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = a[r][i] / a[i][i]; for (let c = i; c <= n; c++) a[r][c] -= f * a[i][c]; } }
  return a.map((r, i) => r[n] / r[i]);
}
// The least of a function of a few numbers, from a beginning (Nelder and Mead).
function least(f, x0, step, rounds = 260) {
  const n = x0.length, s = [x0, ...x0.map((_, i) => x0.map((v, k) => v + (k === i ? step[i] : 0)))].map(x => ({ x, f: f(x) }));
  for (let r = 0; r < rounds; r++) {
    s.sort((a, b) => a.f - b.f); if (s[n].f - s[0].f < 1e-9) break;
    const mid = x0.map((_, k) => s.slice(0, n).reduce((v, p) => v + p.x[k], 0) / n), go = k => { const x = mid.map((v, i) => v + (s[n].x[i] - v) * k); return { x, f: f(x) }; }, a = go(-1);
    if (a.f < s[0].f) { const b = go(-2); s[n] = b.f < a.f ? b : a; } else if (a.f < s[n - 1].f) s[n] = a; else { const b = go(a.f < s[n].f ? -0.5 : 0.5); if (b.f < Math.min(a.f, s[n].f)) s[n] = b; else for (let i = 1; i <= n; i++) { const x = s[i].x.map((v, k) => (v + s[0].x[k]) / 2); s[i] = { x, f: f(x) }; } }
  }
  return s.reduce((a, b) => (b.f < a.f ? b : a));
}

// ---- Marks -------------------------------------------------------------------------------------------------------------
// How far inside the trunk or the head a point is, from the chest: 0 outside. And which way is out.
const SOLID = [{ c: [0, 0.02, -0.17], r: [0.17, 0.125, 0.33] }, { c: [0, 0.05, 0.19], r: [0.085, 0.115, 0.14] }];
function inside(p, size) { let most = 0, out = null; for (const { c, r } of SOLID) { const v = [0, 1, 2].map(k => (p[k] / size - c[k]) / r[k]), l = long(v); if (l < 1 && 1 - l > most) { most = 1 - l; out = unit([v[0], Math.abs(v[1]) + 0.3, v[2] * 0.3]); } } return { deep: most, out }; }
// For how many seconds before and after its time a mark that moves against the body is followed, the first that fits. ROUGH: m/s3 that are told.
const FOLLOWS = [0.2, 0.17, 0.14, 0.12, 0.1, 0.08, 0.065, 0.05], ROUGH = 600;
// How long a hand takes to go somewhere when nothing is said.
const travel = metres => clamp(0.32 + 0.55 * metres, 0.35, 1.1);

// marks: [{ hand, t, hold, move, what, where(k) -> { p, q, normal?, aim? } seen from the person in frame k, rest, palm, tips, part, shape }], in seconds, of any order.
//   q: how the thing is turned, which the hand turns with. aim: the hand is held out towards p instead of being put on it. palm, tips: unit vectors
//   seen from the person at that time. rest: gives the hand back to the clip underneath.
// Changes the arms of poses (fps a second) and says how each mark was met: [{ hand, at, offM, ... }], and how smooth it is.
export function applyMarks(poses, marks, { rig, fps }) {
  const trunks = poses.map(p => trunkIn(rig, p)), last = poses.length - 1, seconds = last / fps, report = [], notes = [], tracks = {};
  for (const hand of HANDS) { const own = marks.filter(m => m.hand === hand).sort((a, b) => a.t - b.t); if (own.length) tracks[hand] = oneArm(poses, trunks, own, { rig, fps, hand, last, seconds, report, notes }); }
  return { marks: report.sort((a, b) => a.at - b.at), notes, tracks };
}

function oneArm(poses, trunks, marks, { rig, fps, hand, last, seconds, report, notes }) {
  const arm = rig.arms[hand], { side } = arm, l1 = long(arm.fore.t), l2 = long(arm.hand.t), who = `the ${hand} hand`, size = rig.size;
  const chests = trunks.map(t => ({ p: t.get(rig.chest).p, q: carried(rig, t, rig.chest) })), toChest = (k, v) => qrot(qinv(chests[k].q), sub(v, chests[k].p)), fromChest = (k, v) => add(chests[k].p, qrot(chests[k].q, v));
  const plain = touch(rig, hand, 'palm');
  // The clip underneath, in the numbers of an arm.
  const base = poses.map((pose, k) => { const a = armIn(rig, hand, pose, trunks[k]), hinge = qrot(a.upperQ, [0, 0, 1]); return { ...a, p: toChest(k, add(a.wrist, qrot(a.handQ, plain))), e: swivel(side, unit(qrot(qinv(chests[k].q), sub(a.wrist, a.shoulder))), qrot(qinv(chests[k].q), hinge)), wristA: wristOf(qmul(qinv(a.foreQ), a.handQ)) }; });
  const near = (e, to) => e - 2 * Math.PI * Math.round((e - to) / 2 / Math.PI), bent = (k, angle) => ({ side, chest: chests[k].q, angle });
  for (let k = 1; k <= last; k++) { const d = base[k].wristA[0] - base[k - 1].wristA[0]; base[k].wristA[0] -= 360 * Math.round(d / 360); base[k].e = near(base[k].e, base[k - 1].e); }
  const limits = side === 1 ? [LIMITS.twist, LIMITS.bend, LIMITS.side] : [[-LIMITS.twist[1], -LIMITS.twist[0]], [-LIMITS.bend[1], -LIMITS.bend[0]], LIMITS.side];
  const over = (v, [a, b]) => Math.max(0, a - v, v - b), frame = t => clamp(Math.round(t * fps), 0, last);

  // The shoulder with its collarbone lifted towards the hand.
  const shoulderAt = (k, shrug) => { const c = trunks[k].get(arm.clavicle), q = qmul(turnBy(qrot(chests[k].q, shrug)), c.q), t = poses[k].get(arm.upper.place) ?? arm.upper.t; return { p: add(c.p, qrot(q, t)), q }; };
  const shrugFor = (k, p) => {
    const c = trunks[k].get(arm.clavicle), s = base[k].shoulder, way = sub(p, s), far = long(way) / (l1 + l2), x = clamp((far - 0.7) / 0.35, 0, 1), arm_ = unit(sub(s, c.p)), axis = cross(arm_, unit(way)), n = long(axis);
    return n < 1e-6 ? [0, 0, 0] : qrot(qinv(chests[k].q), by(axis, SHRUG * RAD * x * x * (3 - 2 * x)));
  };

  // One mark: the way to hold the arm that suits a body best with the hand exactly there.
  function meet(m, k, target, from) {
    const want = m.palm, tips = m.tips ?? target.dir ?? null, faces = want ?? (target.normal && by(target.normal, -1)), free = !m.palm && !m.tips && !target.dir;
    const shaped = m.shape ? new Map([...poses[k], ...shapeOf(m.shape)]) : poses[k], o = touch(rig, hand, m.part, shaped);
    const reachAt = p => {
      const shrug = shrugFor(k, p), shoulder = shoulderAt(k, shrug).p, pole = qrot(chests[k].q, [side * 0.45, -0.35, -1]);
      const pose = x => {
        const Q = qmul(x.q0, turnBy([x[0], x[1], x[2]])), wrist = sub(p, qrot(Q, o)), dir = unit(sub(wrist, shoulder)), e0 = unit(sub(pole, by(dir, dot(pole, dir)))), h = cross(qrot(about(dir, x[3]), e0), dir), inv = qinv(chests[k].q), e = near(swivel(side, qrot(inv, dir), qrot(inv, h)), from.e), b = bend(l1, l2, shoulder, wrist, bent(k, e));
        return { Q, wrist, b, e, a: wristOf(qmul(qinv(b.foreQ), Q)) };
      };
      const cost = x => {
        const { Q, b, a, e } = pose(x), out = v => (v / 6) ** 2, chest = v => qrot(qinv(chests[k].q), v), sh = shoulderOver(chest(b.u), chest(b.h), side), el = inside(toChest(k, b.elbow), size);
        let c = out(over(a[0], limits[0])) + out(over(a[1], limits[1])) + out(over(a[2], limits[2])) + out(over(b.flex, LIMITS.elbow)) + out(sh) + (Math.max(0, b.over) / size * 200) ** 2;
        c = 40 * c + ((a[0] + side * 20) / 90) ** 2 * 0.6 + (a[1] / 70) ** 2 + (a[2] / 35) ** 2 + (x[3] / 1.1) ** 2 * 0.7 + 30 * el.deep ** 2;
        // Two turns that nearly fit are as good as one another, so what was asked for counts as an angle.
        const angle = (u, v) => Math.acos(clamp(dot(u, v), -1, 1)), normal = qrot(Q, [0, 0, -side]);
        if (faces) c += (want ? 60 : 1.2) * angle(normal, faces) ** 2;
        if (tips) c += 60 * angle(qrot(Q, [1, 0, 0]), tips) ** 2;
        // The elbow does not swing round further than it has to on the way there.
        c += 0.5 * (e - from.e) ** 2;
        if (target.dir && !want) c += 0.4 * angle(normal, [0, 0, -1]) ** 2;
        return c;
      };
      const starts = [base[k].handQ], n = faces ?? [-side, 0, 0];
      for (const t of tips ? [tips] : [[0, 1, 0.3], [0, 0, 1], [-side, 0.4, 0], [0, 0, -1], [side, 0.5, 0]].map(v => qrot(chests[k].q, unit(v)))) { const x = unit(t), z0 = by(n, -side), z = unit(sub(z0, by(x, dot(z0, x)))); if (long(sub(z0, by(x, dot(z0, x)))) > 0.1) starts.push(fromAxes(x, cross(z, x), z)); }
      if (tips && starts.length < 2) for (const v of [[0, 0, 1], [1, 0, 0]]) { const x = unit(tips), z = unit(cross(x, v)); starts.push(fromAxes(x, cross(z, x), z)); }
      let best = null;
      for (const q0 of starts) for (const e of [0, 0.9, -0.7]) { const f = x => { x.q0 = q0; return cost(x); }, r = least(f, [0, 0, 0, e], [0.3, 0.3, 0.3, 0.3]); if (!best || r.f < best.f) { best = r; best.x.q0 = q0; } }
      const r = pose(best.x), chest = v => qrot(qinv(chests[k].q), v);
      const turned = { shoulder: shoulderOver(chest(r.b.u), chest(r.b.h), side), 'elbow': over(r.b.flex, LIMITS.elbow), 'wrist': Math.max(over(r.a[0], limits[0]), over(r.a[1], limits[1]), over(r.a[2], limits[2])) }, joint = Object.keys(turned).reduce((a, b) => (turned[b] > turned[a] ? b : a));
      const deg = (u, v) => Math.acos(clamp(dot(u, v), -1, 1)) / RAD;
      return { ...r, o, shrug, shoulder, far: Math.max(0, r.b.over), joint, tooFar: turned[joint], palmOff: want ? deg(qrot(r.Q, [0, 0, -side]), want) : 0, tipsOff: m.tips || target.dir ? deg(qrot(r.Q, [1, 0, 0]), tips) : 0 };
    };
    // Held out towards something: as far as an arm goes without being stretched, so there is nothing to reach.
    const p = target.dir ? add(add(base[k].shoulder, by(target.dir, 0.9 * (l1 + l2))), by(target.dir, m.part === 'wrist' ? 0 : 0.07)) : target.p, r = reachAt(p), ok = v => v.far < 0.001 && v.tooFar < 4;
    if (!ok(r)) {
      // How far it is: along the way to a place in front of the shoulder, where an arm always gets, the first point it can.
      const easy = add(base[k].shoulder, qrot(chests[k].q, [side * 0.05, 0.6 * (l1 + l2), -0.15])); let a = 0, b = 1;
      for (let i = 0; i < 7; i++) { const x = (a + b) / 2; if (ok(reachAt(add(p, by(sub(easy, p), x))))) b = x; else a = x; }
      const metres = long(sub(easy, p)) * b, dist = long(sub(p, r.shoulder)), way = r.b.near && r.far >= 0.001 ? 'it is nearer to its own shoulder than an arm folds' : r.far >= 0.001 ? `it is ${dist.toFixed(2)} m from the shoulder, and this arm with its hand reaches ${(dist - metres).toFixed(2)}` : `the ${r.joint} would have to turn ${Math.round(r.tooFar)} degrees further than one does`;
      bad(`${m.what}: ${who} cannot get there: ${metres.toFixed(2)} m too far. At ${m.t.toFixed(2)} s ${way}. ${r.far >= 0.001 && !r.b.near ? 'Bring them nearer (a step before it), or the mark' : 'Move the mark that much towards the front of the shoulder, take the other hand, or leave out palm and tips'}`);
    }
    if (r.palmOff > 25 || r.tipsOff > 25) bad(`${m.what}: ${who} gets there, but not turned like that: ${r.palmOff > 25 ? `the palm stays ${Math.round(r.palmOff)}` : `the fingers stay ${Math.round(r.tipsOff)}`} degrees off. Leave out palm or tips, or move the mark`);
    return { ...r, p, free };
  }
  const shapeOf = name => arm.fingers.map(b => { const row = name === 'point' && b.f === 1 ? SHAPES.open : SHAPES[name], d = row[+(b.f > 0)][b.k]; return [b.turn, qmul(b.r, about([0, 0, 1], d * RAD))]; });

  // Towards what a hand is held out, from its shoulder.
  const whereIs = (m, k) => { const t = m.where(k); return t.aim ? { ...t, dir: unit(sub(t.p, base[k].shoulder)) } : t; };
  // The palm is where it should be; the wrist follows from how the hand is turned, and that from the wrist. Each round is some four times nearer.
  const arrive = (s, at, hinge, l, o) => { let wrist = at, c = null; for (let i = 0; i < 40; i++) { c = bend(l1, l2, s, wrist, hinge); const next = sub(at, qrot(qmul(c.foreQ, l), o)), d = long(sub(next, wrist)); wrist = next; if (d < 1e-10) break; } return bend(l1, l2, s, wrist, hinge); };
  // Every mark as a source: its numbers in any frame, as things and the person move against each other.
  const sources = [{ rest: true }], before = (i, k) => { const s = i && !marks[i - 1].rest ? sources.at(-1) : null, j = frame(marks[i].t - 0.6); return s ? { e: s.e } : { e: base[j].e }; };
  const numbers = marks.map((m, i) => {
    if (m.rest) return 0;
    const k = frame(m.t), target = whereIs(m, k), met = meet(m, k, target, before(i, k)), shape = m.shape ? new Map(shapeOf(m.shape)) : null;
    // Turned with the thing it is on when that was asked for, otherwise as the wrist was.
    const turned = met.free ? null : qmul(qinv(target.q), met.Q);
    const exact = j => {
      const t = whereIs(m, j), p = t.dir ? add(base[j].shoulder, by(t.dir, long(sub(met.p, base[k].shoulder)))) : t.p;
      if (!turned) return { p: toChest(j, p), a: met.a };
      const Q = qmul(t.q, turned), b = bend(l1, l2, shoulderAt(j, met.shrug).p, sub(p, qrot(Q, met.o)), bent(j, met.e)), a = wristOf(qmul(qinv(b.foreQ), Q));
      a[0] -= 360 * Math.round((a[0] - met.a[0]) / 360);
      return { p: toChest(j, p), a };
    };
    // Somebody who walks past a mark was far from it a second before, and an arm does not reach for that: on the way there and back the mark is followed as
    // it is shortly before and after its time, and it eases into and out of that without a kink.
    const seen = new Map(), row = j => { const f = clamp(j, 0, last); if (!seen.has(f)) seen.set(f, exact(f)); return seen.get(f); }, begins = m.t * fps, ends = Math.min(last, (m.t + m.hold) * fps);
    const follow = D => { const ease = u => u / (1 + (u / D) ** 4) ** 0.25; return j => {
      if (j >= begins && j <= ends) return row(j);
      const x = clamp(j < begins ? begins - ease(begins - j) : ends + ease(j - ends), 0, last), i = clamp(Math.floor(x), 1, Math.max(1, last - 2)), u = x - i, l = [-u * (u - 1) * (u - 2) / 6, (u + 1) * (u - 1) * (u - 2) / 2, -(u + 1) * u * (u - 2) / 2, (u + 1) * u * (u - 1) / 6], four = l.map((_, n) => row(i - 1 + n));
      return { p: four.reduce((n, v, h) => add(n, by(v.p, l[h])), [0, 0, 0]), a: four.reduce((n, v, h) => add(n, by(v.a, l[h])), [0, 0, 0]) };
    }; };
    // How long that is, is tried: too long and the arm is stretched after it until it can no more, too short and the hand has to turn round at once. Seen from
    // the person, on a way of a second there and one back.
    const passes = long(sub(row(clamp(k + 1, 1, last)).p, row(clamp(k, 0, last - 1)).p)) * fps, rough = at => {
      const way = [-1, 1].flatMap(way => { const from = way < 0 ? begins : ends, list = []; for (let n = 24; n >= -3; n--) { const j = Math.round(from + way * n); if (j < 0 || j > last) continue; const x = clamp(1 - way * (j - from) / fps / 0.9, 0, 1), w = x ** 3 * (10 - 15 * x + 6 * x * x), v = at(j), c = arrive(shoulderAt(j, met.shrug).p, fromChest(j, add(by(v.p, w), by(base[k].p, 1 - w))), bent(j, met.e), wristFrom(v.a), met.o); list.push(c.wrist); } return [list]; });
      return Math.max(...way.map(l => Math.max(0, ...l.slice(3).map((p, n) => long([0, 1, 2].map(c => p[c] - 3 * l[n + 2][c] + 3 * l[n + 1][c] - l[n][c]))))));
    };
    const at = passes < 0.2 ? follow(FOLLOWS[0] * fps) : FOLLOWS.map(s => follow(s * fps)).map(f => [rough(f), f]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
    sources.push({ m, met, shape, o: met.o, e: met.e, shrug: met.shrug, twist: met.a[0], at });
    return sources.length - 1;
  });

  // How fast a mark goes by the body at its time, m/s: an arm that has to go along takes longer to get there.
  const drift = (s, t) => { if (!s) return 0; const k = clamp(frame(t), 1, last); return long(sub(sources[s].at(k).p, sources[s].at(k - 1).p)) * fps; };
  const spot = (s, t) => { const k = frame(t); return s ? sources[s].at(k).p : base[k].p; };
  // How much nearer to its shoulder than an arm folds the wrist would be, 0 to 1.
  const folded = (rows, k, p) => { const r = rows[k], c = arrive(shoulderAt(k, r.shrug).p, fromChest(k, p), bent(k, r.e), wristFrom(r.a), r.o); return c.near ? Math.max(0, c.over) / size * 4 : 0; };
  // more: seconds a way takes longer than usual.
  const laid = more => {
    // When the hand is where. It stays on a mark until it has to leave for the next one.
    const knots = [], ways = [];
    const put = (t, at, pass = false) => { const l = knots.at(-1); if (l && t - l.t < 1e-6) { if (l.at !== at) bad(`${marks[0].what}: ${who} has two marks at ${t.toFixed(2)} s`); return; } knots.push({ t, at, pass }); };
    let free = 0, now = 0;
    marks.forEach((m, i) => {
      const s = numbers[i], d = long(sub(spot(s, m.t), spot(now, Math.max(free, m.t - 0.6)))), need = m.move ?? travel(d) + 0.2 * drift(s, m.t) + (more.get(m) ?? 0), room = m.t - free;
      if (room < -1e-6) bad(`${m.what}: ${who} is still held on the mark before it until ${free.toFixed(2)} s, and this one is at ${m.t.toFixed(2)}`);
      if (m.move !== undefined && m.move > room + 1e-6) bad(`${m.what}: move is ${m.move} s, and there ${room < 0.005 ? 'is no time' : `are only ${room.toFixed(2)} s`} before it`);
      const leave = m.t < 1e-6 ? 0 : m.t - Math.min(need, room), before = marks[i - 1];
      // Straight on through a mark that is not held.
      const pass = before && !before.rest && before.hold === 0 && m.t - free <= need * 1.6 && free > 1e-6;
      if (m.t > 1e-6) { if (pass) knots.at(-1).pass = true; else put(leave, now); }
      put(m.t, s); if (m.hold > 0) put(Math.min(seconds, m.t + m.hold), s);
      if (m.t > 1e-6) ways.push({ m, from: pass ? free : leave, to: m.t });
      free = Math.min(seconds, m.t + m.hold); now = s;
    });
    // And back to what the clip underneath does, when there is time for it.
    if (now) { const d = long(sub(spot(now, free), base[frame(free + 0.6)].p)), room = seconds - free; if (room > 0.3) { const back = Math.min(room, Math.max(0.5, travel(d) * 1.15 + (more.get('back') ?? 0))); if (knots.at(-1).t < free - 1e-6) put(free, now); put(free + back, 0); ways.push({ m: marks.at(-1), from: free, to: free + back, back: true }); } }
    const weight = weightsOf(knots, sources.length);

    // The numbers of the arm in every frame.
    const rows = poses.map((_, k) => {
      const w = weight(k / fps), b = base[k], r = { w: w[0], p: by(b.p, w[0]), e: b.e * w[0], a: b.wristA.map(v => v * w[0]), o: by(plain, w[0]), shrug: [0, 0, 0], shapes: [] };
      for (let s = 1; s < sources.length; s++) if (w[s]) { const q = sources[s], v = q.at(k); r.p = add(r.p, by(v.p, w[s])); r.e += q.e * w[s]; r.a = r.a.map((x, i) => x + v.a[i] * w[s]); r.o = add(r.o, by(q.o, w[s])); r.shrug = add(r.shrug, by(q.shrug, w[s])); if (q.shape) r.shapes.push([w[s], q.shape]); }
      if (w[0] < 1e-9) r.a = r.a.map((v, i) => eased(v, limits[i]));
      return r;
    });
    const pushed = new Map();
    // A way that would lead through the body goes round it: pushed out most in its middle, and not at all where it begins and ends.
    for (const { m: mark, back, from, to } of ways) {
      const a = Math.ceil(from * fps), b = Math.min(last, Math.floor(to * fps)); if (b - a < 4) continue;
      const own = toChest(a, base[a].shoulder), solid = Math.max(inside(rows[a].p, size).deep, inside(rows[b].p, size).deep), fold = Math.max(folded(rows, a, rows[a].p), folded(rows, b, rows[b].p));
      // How much deeper than it begins or ends.
      const deepAt = (k, p) => { const i = inside(p, size), d = i.deep - solid, f = folded(rows, k, p) - fold; if (f <= d) return { deep: d, out: i.out }; const v = sub(p, own); return { deep: f, out: unit([v[0], Math.abs(v[1]) + 0.15, v[2] * 0.3]) }; };
      let worst = { deep: 0 }, mid = 0.5; for (let k = a; k <= b; k++) { const x = (k / fps - from) / (to - from); if (x <= 0.08 || x >= 0.92) continue; const i = deepAt(k, rows[k].p); if (i.deep > worst.deep) { worst = i; mid = x; } }
      if (worst.deep <= 0.01) continue;
      // Most where it is deepest, along the smoothest curve that leaves both ends as they are.
      const bow = weightsOf([{ t: 0, at: 0 }, { t: clamp(mid, 0.3, 0.7), at: 1, pass: true }, { t: 1, at: 0 }], 2), push = x => bow(clamp(x, 0, 1))[1];
      for (let far = 0.02; far <= 0.24; far += 0.02) { let deep = 0; for (let k = a; k <= b; k++) { const x = (k / fps - from) / (to - from); if (x > 0.08 && x < 0.92) deep = Math.max(deep, deepAt(k, add(rows[k].p, by(worst.out, far * push(x)))).deep); } if (deep <= 0.01 || far > 0.23) { for (let k = a; k <= b; k++) rows[k].p = add(rows[k].p, by(worst.out, far * push((k / fps - from) / (to - from)))); pushed.set(back ? 'back' : mark, far); break; } }
    }
    return { rows, ways, pushed };
  };
  // A way round something is longer, so it gets more time when there is some.
  let { rows, ways, pushed } = laid(new Map());
  if (pushed.size) ({ rows, ways } = laid(new Map([...pushed].map(([m, far]) => [m, 0.1 + 1.6 * far]))));
  // Too fast for a hand: said with the time it needs.
  const ran = rows.map((r, k) => fromChest(k, r.p));
  for (const { m, from, to, back } of ways) {
    const a = Math.max(1, Math.floor(from * fps)), b = Math.min(last - 1, Math.ceil(to * fps)); let v = 0, g = 0;
    for (let k = a; k <= b; k++) { v = Math.max(v, long(sub(ran[k + 1], ran[k - 1])) * fps / 2); g = Math.max(g, long(add(sub(ran[k + 1], by(ran[k], 2)), ran[k - 1])) * fps * fps); }
    const slower = Math.max(v / SPEED, Math.sqrt(g / ACCEL)); if (!back && slower > 1.02) bad(`${m.what}: ${who} would have to get there in ${(to - from).toFixed(2)} s, at up to ${v.toFixed(1)} m/s. It needs ${((to - from) * slower + 0.005).toFixed(2)} s: a later mark, or a shorter hold on the one before`);
  }

  // Fingers that the clip underneath leaves alone: in every frame, or a clip has them in none.
  if (sources.some(s => s.shape)) for (const pose of poses) for (const f of arm.fingers) if (!pose.has(f.turn)) pose.set(f.turn, f.r);
  // And the bones of them.
  const track = [];
  poses.forEach((pose, k) => {
    const r = rows[k], b = base[k];
    if (r.w < 1 - 1e-9) {
      const { p: shoulder, q: clavicle } = shoulderAt(k, r.shrug), p = fromChest(k, r.p), hinge = bent(k, r.e), L = wristFrom(r.a);
      const c = arrive(shoulder, p, hinge, L, r.o);
      // An elbow of the game's clips turns a degree or two about the other axes as well: that is kept as far as the clip underneath is seen.
      let upperQ = c.upperQ, foreQ = c.foreQ, handQ = qmul(foreQ, L);
      if (r.w > 1e-9) {
        const was = arrive(b.shoulder, fromChest(k, b.p), bent(k, b.e), wristFrom(b.wristA), plain), none = [0, 0, 0, 1], w = clamp(r.w, 0, 1);
        const upper = slerp(none, qmul(qinv(was.upperQ), b.upperQ), w), fore = slerp(none, qmul(qinv(qmul(qinv(was.upperQ), was.foreQ)), qmul(qinv(b.upperQ), b.foreQ)), w), flexed = qmul(qinv(c.upperQ), c.foreQ);
        upperQ = qmul(c.upperQ, upper); foreQ = qmul(upperQ, qmul(flexed, fore)); handQ = qmul(foreQ, L);
      }
      const spine = trunks[k].get('SKEL_SPINE6').q, clav = rig.trunk.find(x => x.name === arm.clavicle);
      if (long(r.shrug) > 1e-9) pose.set(clav.turn, qmul(qinv(spine), clavicle));
      pose.set(arm.upper.turn, qmul(qinv(clavicle), upperQ)); pose.set(arm.fore.turn, qmul(qinv(upperQ), foreQ)); pose.set(arm.hand.turn, qmul(qinv(foreQ), handQ));
      if (r.shapes.length) for (const f of arm.fingers) {
        const was = pose.get(f.turn) ?? f.r, sum = [0, 0, 0, 0], rest = 1 - r.shapes.reduce((n, [w]) => n + w, 0);
        for (const [w, q] of [[rest, was], ...r.shapes.map(([w, m]) => [w, m.get(f.turn)])]) { const s = q.reduce((n, v, i) => n + v * was[i], 0) < 0 ? -w : w; q.forEach((v, i) => { sum[i] += v * s; }); }
        const l = Math.hypot(...sum); pose.set(f.turn, sum.map(v => v / l));
      }
    }
    track.push(null);
  });
  // Read again from the bones: where the point that was meant is, at its time and as long as it is held.
  const done = poses.map(pose => ({ pose, trunk: trunkIn(rig, pose) })), at = (k, o) => { const a = armIn(rig, hand, done[k].pose, done[k].trunk); return { a, p: add(a.wrist, qrot(a.handQ, o)) }; };
  sources.forEach((s, i) => {
    if (!i) return;
    // At its very second, which may lie between two frames, and in every frame it is held.
    const away = k => sub(at(k, s.o).p, fromChest(k, s.at(k).p)), x = s.m.t * fps, a = clamp(Math.floor(x + 1e-6), 1, last - 2), u = x - a, l = [-u * (u - 1) * (u - 2) / 6, (u + 1) * (u - 1) * (u - 2) / 2, -(u + 1) * u * (u - 2) / 2, (u + 1) * u * (u - 1) / 6];
    const from = clamp(Math.ceil(x - 1e-6), 0, last), to = Math.min(last, Math.floor(Math.min(seconds, s.m.t + s.m.hold) * fps + 1e-6));
    let off = long(l.reduce((n, w, i) => add(n, by(away(a - 1 + i), w)), [0, 0, 0])); for (let k = from; k <= to; k++) off = Math.max(off, long(away(k)));
    // It was in reach at its time, and they walked on, or it did.
    if (off > 0.01) { const k = Array.from({ length: to - from + 1 }, (_, i) => from + i).find(k => long(away(k)) > 0.01) ?? from, held = k / fps - s.m.t; bad(`${s.m.what}: ${who} loses the mark at ${(k / fps).toFixed(2)} s, ${off.toFixed(2)} m at most: it goes out of reach while it is held. ${held > 0.05 ? `Hold it for ${Math.max(0, Math.floor(held * 20 - 1) / 20).toFixed(2)} s, or stand still there` : 'Stand still there, or move the mark nearer'}`); }
    report.push({ what: s.m.what, hand, ...(s.m.apart && { apart: true }), ...(s.m.word && { word: s.m.word }), at: s.m.t, until: s.m.t + s.m.hold, offM: off, o: s.o, ...(s.m.palm && { palmOffDeg: s.met.palmOff }), ...((s.m.tips || s.met.tipsOff) && { tipsOffDeg: s.met.tipsOff }) });
  });
  // Seen from the person, as a viewer sees it: the chest of the game's walks shakes, and a hand that is on a thing makes up for that. What jerks the clip
  // underneath has is its own. Where the arm is hardly the clip's any more, one is of the marks: a thing that only just comes into reach as they walk by.
  const seen = done.map((d, k) => at(k, plain).p), was = base.map(b => add(b.wrist, qrot(b.handQ, plain))), jerk = (row, k) => long([0, 1, 2].map(c => row[k][c] - 3 * row[k - 1][c] + 3 * row[k - 2][c] - row[k - 3][c])) * fps ** 3;
  for (const { m, from, to, back } of ways) {
    if (back) continue; let worst = 0, when = 0;
    for (let k = Math.max(3, Math.ceil(from * fps)); k <= Math.min(last, Math.floor((to + Math.max(m.hold, 0.05)) * fps)); k++) { if (rows[k].w > 0.1 || rows[k - 3].w > 0.1) continue; const j = jerk(seen, k) - jerk(was, k); if (j > worst) { worst = j; when = k / fps; } }
    if (worst > ROUGH) notes.push(`${m.what}: ${who} jerks at ${when.toFixed(2)} s (${Math.round(worst)} m/s3; a quick reach has 150 to 300): the mark is only just in reach as they pass it. Move it nearer to them, walk slower there, or stand`);
  }
  let most = { shoulder: 0, elbow: 0, wrist: 0 };
  done.forEach(({ pose, trunk }, k) => { if (rows[k].w > 0.02) return; const a = armIn(rig, hand, pose, trunk), l = wristOf(qmul(qinv(a.foreQ), a.handQ)), e = wristOf(qmul(qinv(a.upperQ), a.foreQ))[2], q = carried(rig, trunk, rig.chest), c = v => qrot(qinv(q), v); most = { shoulder: Math.max(most.shoulder, shoulderOver(c(qrot(a.upperQ, [1, 0, 0])), c(qrot(a.upperQ, [0, 0, 1])), side)), elbow: Math.max(most.elbow, over(e, LIMITS.elbow)), wrist: Math.max(most.wrist, ...l.map((v, i) => over(v, limits[i]))) }; });
  return { over: most };
}

// Where the point o of a hand is in the world in every frame, and seen from the chest: what the game should show and what is measured.
export function handTrack(poses, move, rig, hand, o = touch(rig, hand, 'palm')) {
  return poses.map((pose, k) => { const t = trunkIn(rig, pose), a = armIn(rig, hand, pose, t), p = add(a.wrist, qrot(a.handQ, o)), c = carried(rig, t, rig.chest), at = move[k]; return { world: add(at.p, qrot(yawed(at.h), p)), chest: qrot(qinv(c), sub(p, t.get(rig.chest).p)), arm: a }; });
}
// Speed, acceleration and jerk of a row of points, at most: metres and seconds.
export function motionOf(points, fps) {
  let rows = points; const out = [];
  for (let i = 0; i < 3; i++) { rows = rows.slice(1).map((p, k) => by(sub(p, rows[k]), fps)); out.push(Math.max(0, ...rows.map(long))); }
  return { speed: out[0], accel: out[1], jerk: out[2] };
}
export { trunkIn, shoulderOver, carried, touch, PARTS };

// ---- What an agent writes ----------------------------------------------------------------------------------------------
// Directions as the person sees them; in and out are towards and away from the middle of the body.
const WAYS = { up: [0, 0, 1], down: [0, 0, -1], ahead: [0, 1, 0], back: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], in: null, out: null };
export const WAY_NAMES = Object.keys(WAYS);
const wayOf = (v, hand, what) => { if (!Object.hasOwn(WAYS, v)) bad(`${what} is ${WAY_NAMES.map(n => `"${n}"`).join(', ')}, as the person sees it, got ${JSON.stringify(v)}`); return WAYS[v] ?? [SIDE[hand] * (v === 'out' ? 1 : -1), 0, 0]; };
const plainWord = w => String(w).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
// When a word (or the first of a few) is said. words: [{ word, at }] of the whole performance.
export function wordAt(words, on, nth, what) {
  if (!words?.length) bad(`${what}: "on" is a word of say, and nothing is said. Give say: "the sentence", or at: seconds`);
  const want = plainWord(on).split(' ').filter(Boolean), all = words.flatMap(w => plainWord(w.word).split(' ').filter(Boolean).map(word => ({ word, at: w.at }))), hits = all.filter((_, i) => want.length && want.every((w, k) => all[i + k]?.word === w));
  const list = all.map(w => `${w.word} ${w.at.toFixed(2)}`).join(', ');
  if (!hits.length) bad(`${what}: "${on}" is not said. The words, with their seconds: ${list}`);
  if (nth === undefined && hits.length > 1) bad(`${what}: "${on}" is said ${hits.length} times (${hits.map(h => h.at.toFixed(2)).join(', ')} s): say which with nth: 1 to ${hits.length}`);
  return (hits[num(nth ?? 1, `${what}.nth`, 1, hits.length) - 1] ?? bad(`${what}.nth is a whole number`)).at;
}
const KEYS = ['hand', 'at', 'step', 'on', 'nth', 'to', 'toward', 'palm', 'tips', 'touch', 'shape', 'hold', 'move'], PLACED = ['of', 'part', 'right', 'left', 'ahead', 'up', 'out'];
// Written in a script, which has an Object of its own; a person or a thing of the game is of a class.
const isPlain = v => { if (!v || typeof v !== 'object' || Array.isArray(v)) return false; const up = Object.getPrototypeOf(v); return up === null || Object.getPrototypeOf(up) === null; };
// The hands of a performance as they are written -> marks for applyMarks. timeOf(step) -> its first second. place(of, part, what) -> how to find something that
// is not on the person's own body: { at(k) -> { p, q, normal? } seen from the person in frame k }. own(k) -> the trunk of this person.
export async function marksOf(hands, { rig, own, words, seconds, timeOf, place }) {
  if (!Array.isArray(hands)) bad('hands is a list: [{ hand: "right", at: 1.2, to: "heart" }, { hand: "right", on: "you", toward: friend }]');
  const out = [];
  for (const [i, h] of hands.entries()) {
    const what = `hands[${i}]`;
    if (!isPlain(h)) bad(`${what} is { hand, at or on, to or toward }, got ${JSON.stringify(h)}`);
    only(h, KEYS, what);
    if (h.hand !== 'both' && !HANDS.includes(h.hand)) bad(`${what}.hand is "right", "left" or "both", got ${JSON.stringify(h.hand)}`);
    if ((h.to === undefined) === (h.toward === undefined)) bad(`${what} has either to (a place the hand goes to) or toward (something it points at)`);
    if (h.at === undefined && h.on === undefined) bad(`${what}: when? at: seconds, or on: a word of say`);
    if (h.on !== undefined && h.step !== undefined) bad(`${what}: a word has its own time, so step does not go with on`);
    if (h.nth !== undefined && h.on === undefined) bad(`${what}: nth goes with on: which time that the word is said`);
    const t = num(h.at ?? 0, `${what}.at (seconds${h.on !== undefined ? ' from the word' : ''})`, h.on !== undefined ? -5 : 0, 600) + (h.on !== undefined ? wordAt(words, h.on, h.nth, what) : h.step !== undefined ? timeOf(h.step, what) : 0);
    if (t < 0 || t > seconds + 1e-6) bad(`${what} is at ${t.toFixed(2)} s, and the performance goes from 0 to ${seconds.toFixed(2)}${t > seconds ? '. Add { stand: seconds } to the steps' : ''}`);
    const rest = h.to === 'rest', hold = num(h.hold ?? 0.15, `${what}.hold (seconds)`, 0, 600), move = h.move === undefined ? undefined : num(h.move, `${what}.move (seconds)`, 0.05, 20);
    if (rest && ['palm', 'tips', 'touch', 'shape'].some(k => h[k] !== undefined)) bad(`${what}: at "rest" the arm does what the clip underneath does, so palm, tips, touch and shape do not go with it`);
    if (h.touch !== undefined && !PARTS.includes(h.touch)) bad(`${what}.touch is ${PARTS.map(p => `"${p}"`).join(', ')}, got ${JSON.stringify(h.touch)}`);
    if (h.shape !== undefined && !SHAPE_NAMES.includes(h.shape)) bad(`${what}.shape is ${SHAPE_NAMES.map(p => `"${p}"`).join(', ')}, got ${JSON.stringify(h.shape)}`);
    for (const hand of h.hand === 'both' ? HANDS : [h.hand]) {
      const mark = { hand, t: Math.min(t, seconds), hold, what, ...(move !== undefined && { move }), ...(h.on !== undefined && { word: String(h.on) }) };
      if (rest) { out.push({ ...mark, rest: true }); continue; }
      const target = h.to ?? h.toward, spec = isPlain(target) ? target : { of: target }, key = h.to !== undefined ? 'to' : 'toward', named = `${what}.${key}`;
      let find, part = 'palm', apart = false;
      if (key === 'toward' && typeof target === 'string' && Object.hasOwn(WAYS, target)) { const d = wayOf(target, hand, named), up = rig.arms[hand].clavicle; find = k => ({ p: add(own(k).get(up).p, by(d, 50)), q: [0, 0, 0, 1] }); }
      else {
        only(spec, PLACED, named);
        if (spec.of === undefined) bad(`${named}: metres from what? of: "chest" (or another place on the body), a person or a thing`);
        if (spec.right !== undefined && spec.left !== undefined) bad(`${named}: right and left are one number: give one`);
        const m = k => num(spec[k] ?? 0, `${named}.${k} (metres)`, -200, 200), off = [m('right') - m('left') + m('out') * SIDE[hand], m('ahead'), m('up')], moved = long(off) > 1e-6;
        const self = typeof spec.of === 'string' && spec.of !== 'other';
        if (self && spec.part !== undefined) bad(`${named}: part goes with a person or a thing. A place on the own body is of: "${BODY[spec.part] ? spec.part : 'chest'}"`);
        const body = self ? bodyPlace(spec.of, hand, named) : null, there = body ? null : await place(spec.of, spec.part, hand, named, t);
        apart = !body && key === 'to';
        part = moved ? 'palm' : body?.part ?? there?.part ?? 'palm';
        // Two hands on one spot lie side by side.
        const aside = h.hand === 'both' && !moved && (body ? body.off[0] === 0 : true) ? [0.055 * SIDE[hand] * rig.size, 0, 0] : [0, 0, 0];
        find = k => { const s = body ? placeOn(rig, own(k), body) : there.at(k); return { p: add(s.p, qrot(s.q, add(off, aside))), q: s.q, ...(!moved && s.normal && { normal: s.normal }) }; };
      }
      out.push({ ...mark, ...(apart && { apart }), part: h.touch ?? (key === 'toward' ? 'palm' : part), shape: h.shape ?? (key === 'toward' ? 'point' : undefined), ...(h.palm !== undefined && { palm: wayOf(h.palm, hand, `${what}.palm`) }), ...(h.tips !== undefined && { tips: wayOf(h.tips, hand, `${what}.tips`) }), where: key === 'toward' ? k => ({ ...find(k), normal: undefined, aim: true }) : find });
    }
  }
  return out;
}
