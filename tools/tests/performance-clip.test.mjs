// A whole performance as one clip (mcp/lang/performance-plan.mjs, performance-steps.mjs, modules/performance_clip.mjs): the person is where they were
// asked to be, feet stand still while they stand, two people keep their places, and the clip that is made says the same. The skeleton and
// the walks here are made up by the test: nothing of the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, KINDS, clipOf, decode, joaat, travelOf } from '../../mcp/lang/clip-pack.mjs';
import * as P from '../../mcp/lang/performance-plan.mjs';
import { direct, layers, library, sized } from '../../mcp/lang/performance-steps.mjs';
import { api, judge } from '../../mcp/lang/modules/performance_clip.mjs';
import { boneOf, timed, turned } from '../../mcp/lang/modules/own_clips.mjs';

// ---- A made-up person: hips at the middle, legs of 0.48 m twice, a toe in front of the ankle.
const REST = long => [['SKEL_ROOT', null, [0, 0, 0]], ['SKEL_PELVIS', 'SKEL_ROOT', [0, 0, 0]], ['SKEL_SPINE0', 'SKEL_ROOT', [0, 0, 0.1]], ['SKEL_R_CLAVICLE', 'SKEL_SPINE0', [0.1, 0, 0.4]], ['SKEL_R_UPPERARM', 'SKEL_R_CLAVICLE', [0.1, 0, 0]], ['SKEL_HEAD', 'SKEL_SPINE0', [0, 0, 0.6]],
  ...['L', 'R'].flatMap(s => [[`SKEL_${s}_THIGH`, 'SKEL_PELVIS', [s === 'L' ? -0.1 : 0.1, 0, -0.05]], [`SKEL_${s}_CALF`, `SKEL_${s}_THIGH`, [0, 0, -long]], [`SKEL_${s}_FOOT`, `SKEL_${s}_CALF`, [0, 0, -long]], [`SKEL_${s}_TOE0`, `SKEL_${s}_FOOT`, [0, 0.12, -0.06]]])].map(([name, up, t]) => ({ name, up, t, r: [0, 0, 0, 1] }));
const about = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], key = (bone, kind = KINDS.bonerotation) => joaat(bone) + ':' + kind;
const FLOOR = -0.95, LEG = 0.48;
// A clip from where the body and the toes are: body(k) -> [y, z]; feet: for left and right [[from, to, y]], between them the foot swings.
function clip(name, n, body, feet, turn = () => 0) {
  const tracks = new Map(REST(LEG).map(b => [key(b.name), Array(n).fill([0, 0, 0, 1])]));
  tracks.set(key('SKEL_ROOT', KINDS.bonetranslation), Array(n).fill([0, 0, 0]));
  const rows = Array.from({ length: n }, (_, k) => body(k));
  tracks.set('0:' + KINDS.movetranslation, rows.map(([y, z = 0]) => [0, y, z]));
  tracks.set('0:' + KINDS.moverotation, rows.map((_, k) => P.yawed(turn(k))));
  ['L', 'R'].forEach((s, i) => {
    const plants = feet[i], legs = rows.map(([y, z = 0], k) => {
      const at = plants.findIndex(p => k <= p[1]), b = plants[at] ?? plants.at(-1), a = plants[at - 1];
      let toe = b[2], up = 0;
      if (a && k < b[0]) { const x = (k - a[1]) / (b[0] - a[1]); toe = a[2] + (b[2] - a[2]) * x * x * (3 - 2 * x); up = 0.12 * Math.sin(Math.PI * x); }
      // From the hip to the ankle, and the two bones that make it.
      const dy = toe - 0.12 - y, dz = FLOOR + 0.06 + up - z + 0.05, d = Math.min(2 * LEG - 0.002, Math.hypot(dy, dz)), way = Math.atan2(dy, -dz), bend = Math.acos(d / 2 / LEG);
      return [way + bend, -2 * bend];
    });
    tracks.set(key(`SKEL_${s}_THIGH`), legs.map(([a]) => about(a))); tracks.set(key(`SKEL_${s}_CALF`), legs.map(([, b]) => about(b))); tracks.set(key(`SKEL_${s}_FOOT`), legs.map(([a, b]) => about(-a - b)));
  });
  return { name, seconds: (n - 1) / P.FPS, frames: n, tags: [], tracks };
}
const V = 0.5 / 15, still = [[0, 999, 0.1]], both = [still, still];
const cycle = clip('cycle', 106, k => [V * k], [0, 1].map(s => [[-15 + 15 * s, 5 + 15 * s, 0.5 * (s - 1) + 0.3], ...[1, 2, 3, 4].map(j => { const at = 30 * j - 15 + 15 * s; return [at, at + 20, at * V + 0.3]; })]));
const start = clip('start', 46, k => [k <= 30 ? V * k * k / 60 : 0.5 + V * (k - 30)], [[[0, 8, 0.1], [15, 35, 0.45], [45, 60, 1.3]], [[0, 20, 0.1], [30, 50, 0.8]]]);
const stop = first => clip('stop', 61, k => [k <= 15 ? V * k : k <= 45 ? 0.5 + V * ((k - 15) - (k - 15) ** 2 / 60) : 1], (a => (first ? a.reverse() : a))([[[-15, -1, -0.2], [3, 24, 0.4], [33, 99, 1.1]], [[-10, 8, -0.15], [18, 99, 1.1]]]));
const SEAT = -0.45;
const invented = {
  skeleton: async sex => REST(sex === 'male' ? LEG + 0.02 : LEG),
  clip: async ({ dict, clip: name }) => (
    /idle_turn/.test(dict) ? clip(name, 61, () => [0], both, k => { const x = Math.min(1, k / 50); return -Number(name.split('_').at(-1)) * x * x * (3 - 2 * x); })
    : /_start@/.test(dict) ? start : /_stop@/.test(dict) ? stop(/_rf_/.test(name)) : /@walk/.test(dict) ? cycle : /wave/.test(dict) ? { name, seconds: 1, frames: 31, tags: [], tracks: new Map([[key('SKEL_R_UPPERARM'), Array(31).fill(about(-2))]]) }
    : /stand_enter/.test(dict) ? clip(name, 61, k => { const x = Math.min(1, k / 50); return [0.5 - 0.5 * x, -SEAT * (1 - x)]; }, [[[0, 99, 0.6]], [[0, 99, 0.6]]].map(f => f))
    : /stand_exit/.test(dict) ? clip(name, 61, k => { const x = Math.min(1, k / 50); return [0.5 * x, -SEAT * x]; }, [[[0, 99, 0.6]], [[0, 99, 0.6]]])
    // The same body on the same seat, in a clip whose origin is somewhere else.
    : /gesture_sitting/.test(dict) ? clip(name, 61, () => [0.2, 0.576], [[[0, 99, 0.8]], [[0, 99, 0.8]]])
    : /sit@bench/.test(dict) ? clip(name, 31, () => [0, 0], [[[0, 99, 0.6]], [[0, 99, 0.6]]]) : clip(name, 61, () => [0], both)),
};
// The feet of a seat's clips stand on the floor, which is that much lower than the seat.
const lib = library(invented), begin = { p: [10, 20, 3], h: 30 }, HOW = { sex: 'female', lib, turned, boneOf, timed };
// sizes: how large each of them is.
async function perform(steps, { mate = null, over = [], from = begin, height = null, sizes = [1, 1] } = {}) {
  const libs = sizes.map(v => (v === 1 ? lib : library(invented, v))), lower = sizes[1] - sizes[0];
  const d = await direct(steps, from, 'female', libs[0], mate), laid = P.lay(d.steps, from, { height }), rows = [laid.row, ...(mate ? [P.beside(laid.row, { p: [mate.right, mate.ahead, 0], h: 0 }, height, lower)] : [])], out = [];
  for (const [i, row] of rows.entries()) { const legs = await libs[i].legs(i ? 'male' : 'female'), fit = i ? sized(row, await libs[0].legs('female'), legs, lower) : null, all = await layers(over, { ...HOW, lib: libs[i], marks: laid.marks, seconds: (row.length - 1) / P.FPS }); out.push({ ...P.settle(row, legs, { over: fit ? [fit, ...all] : all, ground: height }), legs }); }
  return { laid, marks: laid.marks, end: laid.end, people: out };
}
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), under = (v, most, what) => assert.ok(v <= most, `${what}: ${v} is over ${most}`);
const steady = ({ people }, most = 0.005) => people.forEach((p, i) => { under(P.slide(p, p.legs).mostM, most, `a standing foot of person ${i} moves`); under(p.worst, 0.01, `a foot of person ${i} is not reached`); });

test('a walk on a curve that slows down, a turn and a stand end where they were asked to, with every foot in one place', async () => {
  const r = await perform([{ walk: [{ ahead: 3 }, { ahead: 5, left: 2 }] }, { walk: { ahead: 5, left: 5 }, pace: 'slow' }, { turn: 'left' }, { stand: 1.5 }]);
  const end = P.place(begin, { p: [-5, 5, 0], h: 0 }).p;
  under(flat(r.end.p, end), 0.001, 'the end is off');
  assert.deepEqual(r.marks.map(m => m.do), ['walk', 'turn', 'stand']);
  assert.ok(Math.abs(P.wrap(r.end.h - begin.h - 180)) < 1.5, `the heading at the end is ${r.end.h}`);
  assert.ok(r.people[0].steps.flat().length > 14, 'steps are taken');
  steady(r);
  // Nobody jumps: over the ground, or with a bone.
  const m = r.people[0].move;
  under(Math.max(...m.slice(1).map((q, k) => flat(q.p, m[k].p))), 2.2 / P.FPS, 'metres in a frame');
});

test('an arc by its length and degrees, and steps up are stood on', async () => {
  const height = (x, y) => (y > 3 ? 0.17 : 0), from = { p: [0, 0, 1], h: 0 };
  const arc = await perform([{ walk: Math.PI, bend: 90 }], { from });
  under(flat(arc.end.p, [-2, 2]), 0.02, 'a quarter of a circle of 2 m');
  const up = await perform([{ walk: 6 }], { from, height: (x, y) => 1 + height(x, y) }), feet = P.feetOf(up.people[0], up.people[0].legs);
  up.people[0].steps.forEach((list, s) => list.forEach(f => { const t = feet[(f.from + f.to) >> 1][s].toe; under(Math.abs(t[2] - height(t[0], t[1]) - 1 - FLOOR), 0.02, `the foot at ${t}`); }));
  assert.ok(Math.abs(up.end.p[2] - 1.17) < 1e-6);
});

test('sitting ends exactly on the seat, from every side, and standing up is put in by itself', async () => {
  for (const [at, heading] of [[[13, 24], 0], [[8, 24], 200], [[10.3, 20.2], 30]]) {
    const r = await perform([{ sit: at, heading, seconds: 1 }, { stand: 0.5 }]), last = r.people[0].body.at(-1);
    under(flat(last.p, at), 1e-3, 'the seat is missed'); under(Math.abs(last.p[2] - 3 - SEAT), 1e-3, 'its height'); under(Math.abs(P.wrap(last.h - heading)), 1e-3, 'its heading');
  }
  const r = await perform([{ sit: { ahead: 4 }, heading: 210, seconds: 1 }, { walk: 2 }]);
  assert.deepEqual(r.marks.map(m => m.do).slice(-3), ['sit', 'rise', 'walk']);
  under(Math.abs(r.end.p[2] - 3), 1e-6, 'they stand on the floor again');
});

test('a clip played on a seat keeps the body on it in every frame, on a low chair and a high stool, wherever its origin is', async () => {
  for (const top of [0.35, 0.55, 0.8]) for (const on of [false, true]) {
    const z = begin.p[2] - 1 + top, spot = P.place(begin, { p: [0, 3, 0], h: 0 }).p, talk = { clip: { dict: 'gesture_sitting', clip: 'talk' } }, r = await perform([{ sit: [spot[0], spot[1], z], heading: 210, seconds: 1, on }, talk, { stand: 0.5 }]), one = r.people[0], feet = P.feetOf(one, one.legs);
    const from = r.marks.find(m => m.do === 'sit').from + 0.4, seat = [spot[0], spot[1], z];
    for (let k = Math.round(from * P.FPS); k < feet.length; k++) under(Math.hypot(...feet[k][0].hips.map((v, i) => v - seat[i])), 0.03, `${top} m, frame ${k}: the body is off the seat`);
    if (on) under(Math.hypot(...feet[0][0].hips.map((v, i) => v - seat[i])), 0.03, `${top} m: they are not on the seat from the first frame`);
  }
});
test('who sits is drawn on the seat, and stays on the floor before it as far as the game knows', async () => {
  const r = await perform([{ sit: { ahead: 3 }, heading: 210, seconds: 1 }, { walk: 2 }]), one = r.people[0], feet = P.feetOf(one, one.legs), seat = P.place(begin, { p: [0, 3, 0], h: 0 }).p;
  for (const m of one.move) under(Math.abs(m.p[2] - 3), 1e-6, 'the person sinks into the floor');
  under(0.4, Math.min(...one.move.map(m => flat(m.p, seat))), 'how near the seat the person comes');
  const sat = Math.round((r.marks.find(m => m.do === 'sit').from + 0.5) * P.FPS), hips = feet[sat][0].hips;
  under(Math.hypot(flat(hips, seat), hips[2] - 3 - SEAT), 0.03, 'the hips are off the seat');
  // While the body is away the person stays where they are and only turns, slower than the game can follow; at the end both are one again.
  one.move.forEach((m, k) => { if (k && Math.hypot(...m.p.map((v, i) => v - one.body[k].p[i])) > 0.03) under(flat(m.p, one.move[k - 1].p), 1e-6, `the person goes on in frame ${k}`); });
  const end = one.move.at(-1), to = P.place({ p: seat, h: 210 }, { p: [0, 2.5, 0], h: 0 }).p; under(Math.hypot(flat(end.p, to), P.wrap(end.h - 210)), 0.01, 'where they walk to after it');
  under(P.slide(one, one.legs).mostM, 0.005, 'a foot moves');
  under(Math.max(...one.move.slice(1).map((q, k) => flat(q.p, one.move[k].p))), 2.2 / P.FPS, 'metres in a frame');
});

test('a person never turns faster than the game follows, however fast the body does, and both begin and end as one', async () => {
  const pace = list => Math.max(...list.slice(1).map((h, k) => Math.abs(P.wrap(h - list[k])) * P.FPS));
  const fast = Array.from({ length: 200 }, (_, k) => P.wrap(170 + 180 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, (k - 90) / 20)))) / 2)), own = P.steady(fast);
  under(300, pace(fast), 'the turn of the test itself'); under(pace(own), P.FOLLOWS + 0.01, 'degrees a second');
  own.forEach((h, k) => { if (k < 20 || k > 180) under(Math.abs(P.wrap(h - fast[k])), 1e-9, `frame ${k}`); });
  const slow = Array.from({ length: 90 }, (_, k) => k); assert.deepEqual(P.steady(slow).slice(0, 60), slow.slice(0, 60), 'a slow turn is left as it is');
  for (const steps of [[{ sit: { ahead: 3 }, heading: 210, seconds: 1 }, { walk: 2 }], [{ walk: 2 }, { turn: 'around' }, { walk: 2 }]]) {
    const [one] = (await perform(steps)).people; under(pace(one.move.map(m => m.h)), P.FOLLOWS + 0.01, 'degrees a second');
    for (const k of [0, one.move.length - 1]) under(Math.abs(P.wrap(one.move[k].h - one.body[k].h)), 1e-6, `frame ${k}`);
    under(P.slide(one, one.legs).mostM, 0.005, 'a foot moves');
  }
});

test('a small person and a tall one: the clip is made in their own measure, and both stand on the same floor', async () => {
  const sizes = [0.913, 1.027], steps = [{ walk: 4, bend: 40 }, { stand: 0.5 }], r = await perform(steps, { sizes, mate: { right: 0.8, ahead: 0 } });
  steady(r, 0.02);
  const floor = r.people.map((p, i) => { const f = P.feetOf(p, p.legs); return Math.min(...f.flatMap(x => x.map(y => y.toe[2]))); });
  under(Math.abs(floor[0] - floor[1]), 0.01, 'one stands higher than the other');
  r.people.forEach((p, i) => under(Math.abs(p.move[0].p[2] - 3 - (i ? sizes[1] - sizes[0] : 0)), 1e-6, 'the height of the middle'));
  // What the game makes of the clip: everything in it times the size of who plays it.
  const base = [{ signature: 1, flags: 0x140, tracks: [{ bone: 0, kind: KINDS.moverotation, type: 0 }, { bone: 0, kind: KINDS.movetranslation, type: 2 }] }];
  base[0].values = [{ still: [0, 0, 0, 1] }, { still: [0, 0, 0] }];
  r.people.forEach((p, i) => { const v = decode(P.clipFrom(base, p, p.move[0], sizes[i]).animations[0])[1].frames, at = P.place(p.move[0], { p: v.at(-1).map(x => x * sizes[i]), h: 0 }).p; under(flat(at, p.move.at(-1).p), 0.002, `where person ${i} ends`); });
});

test('two people keep their distance through curves and turns, on legs of their own', async () => {
  for (const right of [0.8, -0.8]) {
    const r = await perform([{ walk: 3, bend: 40 }, { turn: 'left' }, { walk: 2 }, { turn: 'right' }], { mate: { right, ahead: 0 } }), [a, b] = r.people;
    a.move.forEach((m, k) => under(Math.abs(flat(m.p, b.move[k].p) - 0.8), 1e-6, `the distance in frame ${k}`));
    steady(r, 0.02);
  }
});

test('a gesture is there while it lasts and gone after it; a clip takes only its part', async () => {
  const steps = [{ walk: 3 }, { stand: 2 }], none = await perform(steps), arm = key('SKEL_R_UPPERARM');
  const by = async over => { const r = await perform(steps, { over }); return r.people[0].poses.map((p, k) => Math.abs(p.get(arm).reduce((n, v, i) => n + v * none.people[0].poses[k].get(arm)[i], 0)) < 0.9999); };
  const at = Math.round(none.marks[1].from * P.FPS);
  for (const o of [{ bones: { rightUpperArm: [0, -60, 0] } }, { clip: { dict: 'wave', clip: 'wave' }, part: 'rightArm' }]) {
    const moved = await by([{ step: 1, at: 0.2, seconds: 0.8, ...o }]);
    assert.ok(moved[at + 18] && !moved[at] && !moved[at + 32], 'only then');
  }
  await assert.rejects(by([{ at: 0, clip: { dict: 'wave', clip: 'wave' }, part: 'leg' }]), /part is rightArm, leftArm/);
});

test('the clip says what the plan says: the way, the poses and a tag for every step', async () => {
  const r = await perform([{ walk: 4, bend: 30 }, { turn: 'around' }, { stand: 0.5 }]), one = r.people[0];
  const base = [{ signature: 1, flags: 0x140, tracks: [{ bone: 0, kind: KINDS.moverotation, type: 0 }, { bone: 0, kind: KINDS.movetranslation, type: 2 }, ...REST(LEG).map(b => ({ bone: joaat(b.name), kind: KINDS.bonerotation, type: 0 })), { bone: joaat('SKEL_ROOT'), kind: KINDS.bonetranslation, type: 2 }, { bone: 0xfa019324, kind: 770636509, type: 4 }] }];
  base[0].values = base[0].tracks.map(t => ({ still: t.type === 0 ? [0, 0, 0, 1] : t.type === 4 ? [1] : [0, 0, 0] }));
  const c = P.clipFrom(base, one, begin), made = clipOf('act', c.animations, c.tags), v = decode(c.animations[0]);
  // Somebody whose skeleton is another than the dictionary's has the hips written that much higher, and nothing else.
  assert.equal(c.animations[0].flags & 0x10, 0x10, 'the game is told that the clip carries the person');
  assert.equal((v.at(-1).still ?? v.at(-1).frames[0])[0], 0, 'the game does not fit the hips to the person a second time');
  one.move.forEach((m, k) => { const at = P.place(begin, { p: v[1].frames[k], h: 0 }).p, b = one.move[Math.max(0, k - 1)]; under(Math.hypot(...at.map((x, i) => x - m.p[i] - (b.p[i] - m.p[i]) * P.LATE)), 0.001, `the place in frame ${k}`); });
  const way = travelOf(made), end = P.seen(begin, one.move.at(-1));
  under(flat(way.to, end.p), 0.01, 'where it leads'); under(Math.abs(P.wrap(way.turned - end.h)), 1, 'how far it turns');
  assert.equal(c.tags.length, one.steps.flat().filter(f => f.from > 0).length);
  assert.ok(c.tags.every(t => t.name === FOOT.tag && t.from > 0 && t.from <= 1));
});

test('what cannot be is said, with what can be', async () => {
  const says = async (steps, what) => await assert.rejects(perform(steps), what);
  await says([], /steps is a list/);
  await says([{ wlak: 3 }], /one of walk, turn, face/);
  await says([{ walk: 3, speed: 2 }], /unknown speed. There are walk, pace/);
  await says([{ walk: 3, pace: 'quick' }], /"very slow", "slow", "normal", "fast"/);
  await says([{ sit: [1, 2] }], /heading/);
  await says([{ clip: { dict: 'wave', clip: 'wave' } }], /moves no legs.*over/s);
});

test('a reading of the game is judged as it was: exact, too slow, a foot that slides, a companion who falls behind', async () => {
  const r = await perform([{ walk: 4 }], { mate: { right: 0.8, ahead: 0 } }), people = r.people.map(p => { const f = P.feetOf(p, p.legs); return { move: p.move, body: p.body, hips: f.map(x => x[0].hips), toes: f.map(x => x.map(y => y.toe)), down: p.steps.map(l => l.map(s => [s.from, s.to])) }; }), n = people[0].move.length;
  const rows = change => Array.from({ length: n + 60 }, (_, i) => { const ms = 5000 + i * 33.4, k = Math.max(0, Math.min(n - 1, Math.round((ms - 5700) / 1000 * P.FPS))); return { ms, read: people.flatMap((p, w) => change([p.hips[k], p.toes[k][0], p.toes[k][1]], k, w)) }; });
  const say = change => judge({ people }, rows(change), { list: people }), y = (p, d) => [p[0], p[1] + d, p[2]];
  assert.equal(say(p => p).state, 'verified');
  assert.match(say((p, k) => p.map(q => y(q, -0.003 * k))).reason, /from the path/);
  assert.equal(say((p, k) => [p[0], y(p[1], 0.004 * k), p[2]]).state, 'partial');
  // Somebody the camera does not see: the game takes their clip on in every sixth frame only.
  const every = m => rows(p => p).map((r, i) => ({ ...r, phases: people.map(() => Math.floor(i / m) * m / 1000) }));
  assert.equal(judge({ people }, every(1), { list: people }).animated, undefined);
  assert.ok(Math.abs(judge({ people }, every(6), { list: people }).animated - 1 / 6) < 0.02);
  assert.ok(say((p, k, w) => p.map(q => y(q, w ? -0.08 * Math.min(1, k / 60) : 0))).apartM < 0.05 && say((p, k, w) => p.map(q => [q[0] + (w ? 0.08 : 0), q[1], q[2]])).apartM > 0.05);
});

test('its reference names what an agent writes', () => { for (const word of ['walk', 'turn', 'stand', 'sit', 'clip', 'over', 'face', 'with', 'ground', 'save']) assert.ok(api[0].summary.includes(word) || api[0].sig.includes(word), word); });
