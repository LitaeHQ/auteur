// Poses worked out from the skeleton alone, to see how clothes will lie on each other before anybody wears them: standing, a
// step with each leg, sitting, the hands up. A body bends from its hips outward, and the helper bones of a garment go with the bone they
// hang on; what the game adds to those (a coat's swing) is not in here.
import { joaat } from '../natives.mjs';
import { mul, inverse, sized } from './clothes_mesh.mjs';

const H = name => joaat(name) >>> 0, SIDES = [['L', 1], ['R', -1]];
const UP = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];  // the files have y up and look along -z, a person z and y
// Turned by angle (radians) about an axis through a point.
function turn([x, y, z], angle, at) {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  const m = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r++) m[12 + r] = at[r] - (m[r] * at[0] + m[4 + r] * at[1] + m[8 + r] * at[2]);
  return m;
}
// Degrees forward for the left and the right side: thigh, knee, arm, elbow. down: the arms hang, 10 degrees off the body.
export const POSES = {
  made: null,
  stand: { thigh: [0, 0], knee: [0, 0], arm: [0, 0], elbow: [15, 15] },
  left: { thigh: [28, -18], knee: [8, 25], arm: [-22, 22], elbow: [20, 35] },
  right: { thigh: [-18, 28], knee: [25, 8], arm: [22, -22], elbow: [35, 20] },
  sit: { thigh: [80, 80], knee: [80, 80], arm: [22, 22], elbow: [45, 45] },
  hands: { thigh: [0, 0], knee: [0, 0], arm: [50, 35], elbow: [105, 80] },  // who stands around scratches an ear or folds the arms
};

// { body, on(shape) }: where the body's bones are in this pose, and all bones that carry one garment. sizes: a bone's hash -> how
// large it is on this person beside the body as a whole, along its axes.
export function bent({ rest, up }, pose, sizes = null) {
  const own = new Map(), at = h => rest.get(h).slice(12, 15), rad = d => d * Math.PI / 180;
  if (pose) SIDES.forEach(([s, side], i) => {
    const [arm, elbow, thigh, knee] = ['UpperArm', 'Forearm', 'Thigh', 'Calf'].map(b => H(`SKEL_${s}_${b}`));
    if (![arm, elbow, thigh, knee].every(h => rest.has(h))) return;
    const a = at(arm), e = at(elbow), out = Math.sign(e[0] - a[0]) || side, off = Math.atan2(Math.abs(e[0] - a[0]), a[1] - e[1]) - rad(10);
    const down = turn([0, 0, 1], -out * off, [0, 0, 0]), hinge = [down[0], down[4], down[8]];  // the elbow's hinge, before the arm came down
    own.set(arm, mul(turn([1, 0, 0], rad(pose.arm[i]), a), turn([0, 0, 1], -out * off, a)));
    own.set(elbow, turn(hinge, rad(pose.elbow[i]), e));
    own.set(thigh, turn([1, 0, 0], rad(pose.thigh[i]), at(thigh)));
    own.set(knee, turn([1, 0, 0], -rad(pose.knee[i]), at(knee)));
  });
  const went = new Map(), move = h => {
    if (went.has(h)) return went.get(h);
    const p = up.get(h), m = p !== undefined && p !== h ? move(p) : UP, o = own.has(h) ? mul(m, own.get(h)) : m;
    went.set(h, o);
    return o;
  };
  const body = new Map([...rest].map(([h, m]) => [h, sized(mul(move(h), m), sizes?.get(h))]));
  const on = shape => new Map(shape.bones.map((h, i) => {
    const b = shape.chain[i].find(c => rest.has(c)), r = inverse(shape.back.subarray(i * 16, i * 16 + 16));
    return b === undefined || !r.every(Number.isFinite) ? null : [h, sized(mul(move(b), r), sizes?.get(h))];
  }).filter(Boolean));
  return { body, on };
}

// The bones of a person with those a garment brings along where they belong, or null when the game gave them all well. A diving
// tank hangs on some thirty of its own, and the game gives them a place half a metre off, inside the body. A sleeve has some the
// game does not give at all, and nobody hidden has any. Those go where the body's bones carry them. Helpers of the body itself
// (a heel, a fold) move a few centimetres by their own right.
const ASTRAY = 0.15;  // m
export function carried(shape, { rest }, bones) {
  const own = [];
  shape.bones.forEach((h, i) => {
    const now = bones.get(h), b = rest.has(h) ? undefined : shape.chain[i].find(c => rest.has(c) && bones.has(c)), r = b !== undefined && inverse(shape.back.subarray(i * 16, i * 16 + 16));
    if (!r || !r.every(Number.isFinite)) return;
    const to = mul(mul(bones.get(b), inverse(rest.get(b))), r);
    own.push([h, to, now ? Math.hypot(to[12] - now[12], to[13] - now[13], to[14] - now[14]) : null]);
  });
  const far = own.map(o => o[2]).filter(d => d !== null).sort((a, b) => a - b), all = far.length && far[far.length >> 1] > ASTRAY, go = own.filter(o => all || o[2] === null);
  return go.length ? new Map([...bones, ...go.map(([h, to]) => [h, to])]) : null;
}
