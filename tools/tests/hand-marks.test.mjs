// Hands on their marks (mcp/lang/hand-marks.mjs, speech-track.mjs): read back from the clip that is made, at the 60 frames a second it has. The hand is
// where and when it should be, moves without a jerk, and stays within what a body can do. The skeleton, the moves underneath and the way the
// bones are read here are the test's own: nothing of the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KINDS, decode, joaat } from '../../mcp/lang/clip-pack.mjs';
import * as P from '../../mcp/lang/performance-plan.mjs';
import * as H from '../../mcp/lang/hand-marks.mjs';
import { spoken, track } from '../../mcp/lang/speech-track.mjs';
import { readWav } from '../../mcp/lang/sound_measure.mjs';
import { api, judgeHands } from '../../mcp/lang/modules/performance_clip.mjs';

const { qmul, qrot } = P, inv = ([x, y, z, w]) => [-x, -y, -z, w], add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), len = v => Math.hypot(...v), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const spin = (axis, deg) => { const h = deg * Math.PI / 360; return [...axis.map(v => v * Math.sin(h)), Math.cos(h)]; }, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
// A turn from its three axes.
function turnOf(x, y) { const z = cross(x, y), m = [x, y, z], t = x[0] + y[1] + z[2]; if (t > 0) { const s = 2 * Math.sqrt(t + 1); return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; } const i = [0, 1, 2].reduce((a, b) => (m[b][b] > m[a][a] ? b : a)), j = (i + 1) % 3, k = (i + 2) % 3, s = 2 * Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]), q = []; q[i] = s / 4; q[j] = (m[i][j] + m[j][i]) / s; q[k] = (m[i][k] + m[k][i]) / s; q[3] = (m[j][k] - m[k][j]) / s; return q; }

// ---- A made-up person, x to their right, y ahead: a straight back, arms held out half way, bones along x and elbows that bend about z.
const NO = [0, 0, 0, 1], OUT = Math.SQRT1_2, UPPER = 0.28, FORE = 0.26;
const BONES = (() => {
  const spots = [['SKEL_ROOT', null, [0, 0, 0], NO], ['SKEL_PELVIS', 'SKEL_ROOT', [0, 0, 0], NO], ['SKEL_SPINE0', 'SKEL_ROOT', [0, 0, 0.02], NO]];
  for (let i = 1; i < 7; i++) spots.push([`SKEL_SPINE${i}`, `SKEL_SPINE${i - 1}`, [0, 0, 0.02 + 0.07 * i], NO]);
  spots.push(['SKEL_NECK0', 'SKEL_SPINE6', [0, 0, 0.47], NO], ['SKEL_NECK1', 'SKEL_NECK0', [0, 0, 0.52], NO], ['SKEL_HEAD', 'SKEL_NECK1', [0, 0.02, 0.6], NO]);
  for (const [s, d] of [['R', 1], ['L', -1]]) {
    const x = [OUT * d, 0, -OUT], arm = turnOf(x, Y), shoulder = [0.17 * d, -0.02, 0.42], on = (p, m) => add(p, x.map(v => v * m)), hand = on(shoulder, UPPER + FORE);
    spots.push([`SKEL_${s}_THIGH`, 'SKEL_PELVIS', [0.09 * d, 0, -0.06], NO], [`SKEL_${s}_CALF`, `SKEL_${s}_THIGH`, [0.09 * d, 0, -0.48], NO], [`SKEL_${s}_CLAVICLE`, 'SKEL_SPINE6', [0.03 * d, 0, 0.43], NO], [`SKEL_${s}_UPPERARM`, `SKEL_${s}_CLAVICLE`, shoulder, arm], [`SKEL_${s}_FOREARM`, `SKEL_${s}_UPPERARM`, on(shoulder, UPPER), arm], [`SKEL_${s}_HAND`, `SKEL_${s}_FOREARM`, hand, arm]);
    // Fingers bend about their z, towards the palm.
    for (let f = 0; f < 5; f++) for (let k = 0; k < (f ? 4 : 3); k++) spots.push([`SKEL_${s}_FINGER${f}${k}`, k ? `SKEL_${s}_FINGER${f}${k - 1}` : `SKEL_${s}_HAND`, add(on(hand, 0.02 + 0.035 * k), [0, 0.03 - 0.015 * f, 0]), qmul(arm, spin(X, 90 * d))]);
  }
  const all = new Map(spots.map(([n, , p, q]) => [n, { p, q }]));
  // The skeleton in the file looks backwards.
  return spots.map(([name, up, p, q]) => { const u = up ? all.get(up) : { p: [0, 0, 0], q: [0, 0, 1, 0] }; return { name, up, t: qrot(inv(u.q), sub(p, u.p)), r: qmul(inv(u.q), q) }; });
})();
const turnKey = n => joaat(n) + ':' + KINDS.bonerotation, placeKey = n => joaat(n) + ':' + KINDS.bonetranslation, MOVED = BONES.filter(b => !/^SKEL_._FINGER/.test(b.name));
const BASE = [{ signature: 1, flags: 0x140, tracks: [{ bone: 0, kind: KINDS.moverotation, type: 0 }, { bone: 0, kind: KINDS.movetranslation, type: 2 }, ...BONES.map(b => ({ bone: joaat(b.name), kind: KINDS.bonerotation, type: 0 })), { bone: joaat('SKEL_ROOT'), kind: KINDS.bonetranslation, type: 2 }] }];
BASE[0].values = BASE[0].tracks.map((t, i) => ({ still: i < 2 ? (i ? [0, 0, 0] : NO) : t.type === 0 ? BONES[i - 2].r : [0, 0, 0] }));

// ---- What they do underneath, 30 frames a second: the turns of bones in degrees against the skeleton, where the hips are, and the way.
const wave = (t, s, size, at = 0) => size * Math.sin(2 * Math.PI * (t / s + at));
const UNDER = {
  standing: t => ({ hips: [wave(t, 4, 0.01), 0, 0], spine: wave(t, 4, 1.5), lean: 0, swing: [wave(t, 3.7, 2), wave(t, 4.3, 2)], elbow: 25, way: { p: [4, 5, 1], h: 30 } }),
  walking: t => ({ hips: [wave(t, 1.05, 0.02), 0, wave(t, 0.525, 0.015)], spine: wave(t, 1.05, 4), lean: -4, swing: [wave(t, 1.05, 18), wave(t, 1.05, 18, 0.5)], elbow: 30, way: { p: [4 + 0.2 * t, 5 + 1.3 * t, 1], h: 20 * t } }),
  seated: t => ({ hips: [0, 0, -0.42], spine: wave(t, 3.3, 1.5), lean: 8, swing: [15 + wave(t, 4.1, 2), 15], elbow: 70, way: { p: [4, 5, 1], h: -140 } }),
};
function under(kind, seconds) {
  const poses = [], move = [];
  for (let k = 0; k <= Math.round(seconds * P.FPS); k++) {
    const { hips, spine, lean, swing, elbow, way } = UNDER[kind](k / P.FPS), pose = new Map(MOVED.map(b => [turnKey(b.name), b.r])), turn = (n, ...by) => pose.set(turnKey(n), by.reduce(qmul, BONES.find(b => b.name === n).r));
    pose.set(placeKey('SKEL_ROOT'), hips); turn('SKEL_ROOT', NO); pose.set(turnKey('SKEL_ROOT'), NO);
    turn('SKEL_SPINE1', spin(X, lean), spin(Z, spine)); turn('SKEL_SPINE4', spin(Y, spine / 2));
    ['R', 'L'].forEach((s, i) => { turn(`SKEL_${s}_UPPERARM`, spin(Y, i ? -33 : 33), spin(Z, swing[i])); turn(`SKEL_${s}_FOREARM`, spin(Z, elbow)); });
    poses.push(pose); move.push(way);
  }
  return P.finer({ poses, move, steps: [[], []] });
}
// A bone of the clip as a player of it would have it, by its parents: seen from the person.
function reader(clip) {
  const rows = decode(clip.animations[0]), turns = new Map(BONES.map((b, i) => [b.name, rows[i + 2]])), hips = rows.at(-1), get = (r, k, still) => (r?.frames ? r.frames[k] : r?.still ?? still);
  const at = (n, k) => { const b = BONES.find(x => x.name === n), u = b.up ? at(b.up, k) : { p: [0, 0, 0], q: NO }, t = b.up ? b.t : get(hips, k, b.t), r = get(turns.get(n), k, b.r), l = len(r); return { p: add(u.p, qrot(u.q, t)), q: qmul(u.q, r.map(v => v / l)) }; };
  return at;
}
const rig = H.rigOf(BONES), sideOf = { right: 1, left: -1 }, S = { right: 'R', left: 'L' }, palm = hand => [0.075, 0, -0.025 * sideOf[hand]];
async function act(kind, hands, { seconds = 5, words = [], place = async () => assert.fail('no such place') } = {}) {
  const plain = under(kind, seconds), made = { ...plain, poses: plain.poses.map(p => new Map(p)) }, trunks = plain.poses.map(p => H.trunkIn(rig, p)), marks = await H.marksOf(hands, { rig, own: k => trunks[k], words, seconds, timeOf: s => s, place });
  const met = H.applyMarks(made.poses, marks, { rig, fps: 60 }), read = c => reader(P.clipFrom(BASE, c, c.move[0])), at = read(made), was = read(plain);
  return { made, marks, met, at, was, frames: made.poses.length, seconds };
}
// Where the palm is in every frame of the clip, seen from the person, or from the chest (what an arm does of itself).
const palms = (r, at, hand, chest) => Array.from({ length: r.frames }, (_, k) => { const h = at(`SKEL_${S[hand]}_HAND`, k), p = add(h.p, qrot(h.q, palm(hand))), c = chest && at('SKEL_SPINE6', k); return c ? qrot(inv(c.q), sub(p, c.p)) : p; });
// The row between its frames, without a kink.
const between = (row, t) => { const x = Math.min(row.length - 1.001, Math.max(0, t * 60)), i = Math.max(1, Math.min(row.length - 3, Math.floor(x))), f = x - i, [a, b, c, d] = [-1, 0, 1, 2].map(n => row[i + n]); return a.map((_, n) => -f * (f - 1) * (f - 2) / 6 * a[n] + (f + 1) * (f - 1) * (f - 2) / 2 * b[n] - (f + 1) * f * (f - 2) / 2 * c[n] + (f + 1) * f * (f - 1) / 6 * d[n]); };
const targets = (r, m) => Array.from({ length: r.frames }, (_, k) => m.where(k).p);

// Position, time, speed, acceleration and jerk of one hand, from the clip alone.
function measure(r, hand) {
  const seen = palms(r, r.at, hand), own = r.marks.filter(m => m.hand === hand && !m.rest && m.part === 'palm' && !m.aim).sort((a, b) => a.t - b.t); let offM = 0, lateS = 0;
  for (const m of own) {
    const to = targets(r, m), far = t => len(sub(between(seen, t), between(to, t)));
    for (let t = m.t; t <= m.t + m.hold + 1e-9; t += m.hold / 8 || 1) offM = Math.max(offM, far(t));
    // When it is nearest: a hand that is somewhere else at its time would be there earlier or later.
    let best = m.t; for (let d = -0.15; d <= 0.15; d += 0.001) if (far(m.t + d) < far(best) - 0.0005) best = m.t + d;
    lateS = Math.max(lateS, Math.abs(best - m.t) * (m.hold ? 0 : 1), m.hold && far(m.t) > 0.002 ? 1 : 0);
  }
  return { offM, lateS, ...H.motionOf(palms(r, r.at, hand, true), 60), under: H.motionOf(palms(r, r.was, hand, true), 60) };
}
// What an arm and a wrist do in the clip: the elbow is a hinge, and the wrist stays within its limits.
function joints(r, hand) {
  const [x, y] = H.LIMITS.elbow, over = (v, [a, b]) => Math.max(0, a - v, v - b); let elbow = 0, wrist = 0, hinge = 0;
  for (let k = 0; k < r.frames; k += 2) {
    const [u, f, h] = ['UPPERARM', 'FOREARM', 'HAND'].map(b => r.at(`SKEL_${S[hand]}_${b}`, k)), e = qmul(inv(u.q), f.q), bend = 2 * Math.atan2(e[2], e[3]) * 180 / Math.PI, w = H.wristOf(qmul(inv(f.q), h.q));
    hinge = Math.max(hinge, 2 * Math.asin(Math.min(1, Math.hypot(e[0], e[1]))) * 180 / Math.PI); elbow = Math.max(elbow, over(P.wrap(bend), [x, y]));
    const l = hand === 'right' ? [H.LIMITS.twist, H.LIMITS.bend, H.LIMITS.side] : [H.LIMITS.twist.map(v => -v).reverse(), H.LIMITS.bend.map(v => -v).reverse(), H.LIMITS.side]; wrist = Math.max(wrist, ...w.map((v, i) => over(v, l[i])));
  }
  return { elbow, wrist, hinge };
}

const TALK = [{ hand: 'right', at: 1, to: 'heart', hold: 0.4 }, { hand: 'right', at: 2.1, to: { of: 'chest', ahead: 0.3, right: 0.2 }, hold: 0 }, { hand: 'right', at: 2.7, to: { of: 'chest', ahead: 0.32, right: 0.3, up: 0.12 }, palm: 'up' }, { hand: 'left', at: 1.4, to: 'hip', hold: 1 }, { hand: 'both', at: 3.7, to: 'belly', hold: 0.5 }];
// A straight reach of half a metre in 0.6 s, as people make it, has 1.6 m/s, 8 m/s2 and 139 m/s3 at most (1.875 d/T, 5.77 d/T2, 60 d/T3).
const most = (v, most, what) => assert.ok(v <= most, `${what}: ${v} is over ${most}`);
for (const kind of Object.keys(UNDER)) test(`${kind}: the hands are on their marks in time, and move without a jerk at 60 pictures a second`, async t => {
  const r = await act(kind, TALK);
  for (const hand of H.HANDS) {
    const m = measure(r, hand), j = joints(r, hand); t.diagnostic(`${hand} ${JSON.stringify({ ...m, ...j }, (k, v) => (typeof v === 'number' ? +v.toPrecision(3) : v))}`);
    most(m.offM, 0.001, `metres from the mark, ${hand}`); most(m.lateS, 0.005, `seconds from its time, ${hand}`);
    most(m.speed, 2.5, `speed, ${hand}`); most(m.accel, 16, `acceleration, ${hand}`); most(m.jerk, 180, `jerk, ${hand}`);
    most(j.elbow, 0.1, `elbow, ${hand}`); most(j.wrist, 6, `wrist, ${hand}`); most(j.hinge, 0.1, `an elbow only bends, ${hand}`);
  }
  // The measure sees a jerk: the same hand with half the frames, and straight between them as the game draws it.
  const row = palms(r, r.at, 'right', true), half = row.map((p, k) => (k % 2 && row[k + 1] ? p.map((_, i) => (row[k - 1][i] + row[k + 1][i]) / 2) : p));
  assert.ok(H.motionOf(half, 60).jerk > 2 * H.motionOf(row, 60).jerk, 'half the frames are no worse');
  // Before the first mark and long after the last one the arm is the clip's own, and so is the rest of the body.
  for (const k of [0, 10]) most(len(sub(palms(r, r.at, 'right')[k], palms(r, r.was, 'right')[k])), 1e-4, `the hand in frame ${k}`);
  for (const b of ['SKEL_HEAD', 'SKEL_R_CALF']) most(len(sub(r.at(b, 160).p, r.was(b, 160).p)), 1e-6, b);
});

test('a point in the world stays where it is while they walk past it, and somebody who moves is followed', async () => {
  const plain = under('walking', 4).move, from = (k, p) => qrot(P.yawed(-plain[k].h), sub(p, plain[k].p)), at = p => P.place(plain[120], { p, h: 0 }).p, out = at([0.3, 0.3, 0.2]), walker = k => add(out, [0.1 * (k - 120) / 60, 0, 0]);
  for (const spot of [() => out, walker]) {
    const r = await act('walking', [{ hand: 'right', at: 2, hold: 0.1, to: out }], { seconds: 4, place: async () => ({ at: k => ({ p: from(k, spot(k)), q: NO }) }) }), m = measure(r, 'right');
    most(m.offM, 0.001, 'metres from the mark'); most(m.jerk, 200, 'jerk');
    const w = H.handTrack(r.made.poses, r.made.move, rig, 'right')[120].world; most(len(sub(w, spot(120))), 0.001, 'in the world');
  }
  const walk = (spot, more) => act('walking', [{ hand: 'right', at: 2, to: spot, ...more }], { seconds: 4, place: async () => ({ at: k => ({ p: from(k, spot), q: NO }) }) });
  // One at the end of the arm, that comes into reach just before its time, takes a quicker turn of the hand; one beyond that cannot be met gently, and that is said.
  const far = await walk(at([0.35, 0.45, 0.25])); most(measure(far, 'right').jerk, 450, 'jerk at the end of the reach'); most(measure(far, 'right').offM, 0.001, 'metres from the mark there');
  assert.match((await walk(at([0.35, 0.5, 0.2]))).met.notes[0], /jerks at 2\.\d+ s.*only just in reach/); assert.deepEqual((await walk(out)).met.notes, []);
  await assert.rejects(walk(out, { hold: 1 }), /loses the mark at 2\.\d+ s.*Hold it for 0\.\d+ s/);
});

test('a hand comes on the word, before it or after it, and says which words there are', async () => {
  const words = [{ word: 'you', at: 0.9 }, { word: 'and', at: 1.4 }, { word: "You,", at: 2.6 }], go = (h, more) => act('standing', [{ hand: 'right', to: 'heart', ...h }], { words, ...more });
  const r = await go({ on: 'you', nth: 2, at: -0.1 }); assert.ok(Math.abs(r.met.marks[0].at - 2.5) < 1e-9); most(measure(r, 'right').offM, 0.001, 'on the word');
  await assert.rejects(go({ on: 'you' }), /said 2 times.*nth/); await assert.rejects(go({ on: 'they' }), /not said.*you.*and/); await assert.rejects(go({ on: 'and', step: 0 }), /step/);
});

test('a mark that cannot be reached is refused, with how far it is and what the arm reaches', async () => {
  const no = (h, more) => assert.rejects(act('standing', [{ hand: 'right', at: 2, ...h }], more).then(() => { throw new Error('accepted'); }), e => { no.said = e.message; return true; });
  await no({ to: { of: 'chest', ahead: 1.2 } }); const [, off] = /([\d.]+) m too far/.exec(no.said) ?? assert.fail(no.said);
  assert.ok(off > 0.5 && off < 0.9, no.said); assert.match(no.said, /m from the shoulder.*reaches 0\.\d/);
  await no({ to: 'elbow' }); assert.match(no.said, /There are chest, heart/);
  await no({ to: 'heart', plam: 'up' }); assert.match(no.said, /plam/);
  await no({ to: { ahead: 0.3 } }); assert.match(no.said, /metres from what/);
  await no({ to: 'heart', at: 9 }); assert.match(no.said, /stand/);
  await no({ to: 'heart', toward: 'ahead' }); assert.match(no.said, /either to/);
  // A way that is too short in time.
  await no({ to: { of: 'chest', ahead: 0.35, right: 0.3 }, move: 0.08 }); assert.match(no.said, /in 0\.08 s, at up to .* m\/s\. It needs/);
});

test('a hand points where it is told, and at rest it is the clip that moves it', async () => {
  const r = await act('standing', [{ hand: 'left', at: 1.5, toward: 'ahead', hold: 0.5 }, { hand: 'left', at: 2.8, to: 'rest', hold: 1 }]), k = 100, h = r.at('SKEL_L_HAND', k);
  assert.ok(qrot(h.q, X)[1] > Math.cos(12 * Math.PI / 180), `the hand looks ${qrot(h.q, X)}`);
  assert.ok(qrot(r.at('SKEL_L_FINGER22', k).q, X)[1] < 0.2, 'the other fingers are closed'); assert.ok(qrot(r.at('SKEL_L_FINGER11', k).q, X)[1] > 0.9, 'the finger that points is straight');
  most(len(sub(palms(r, r.at, 'left')[200], palms(r, r.was, 'left')[200])), 1e-4, 'at rest');
});

test('the hands as the game showed them are judged by the clip that was drawn, with how late they are', () => {
  const at = t => [0.3 * Math.sin(3 * t), 0.2 * t, 1], act = { seconds: 4, people: [{ hips: Array.from({ length: 121 }, () => [0, 0, 1]), hands: { fps: 60, tracks: { right: [Array.from({ length: 241 }, (_, k) => at(k / 60)), Array.from({ length: 241 }, (_, k) => add(at(k / 60), [0.09, 0, 0]))] }, marks: [{ hand: 'right', at: 2, until: 2.2, word: 'you' }] } }] };
  const seen = (late, hips = [0, 0, 1], apart = false) => judgeHands({ ...act, people: [{ ...act.people[0], hands: { ...act.people[0].hands, marks: act.people[0].hands.marks.map(m => ({ ...m, apart })) } }] }, 0, 'right', Array.from({ length: 200 }, (_, i) => { const t = 0.02 * i, p = add(at(t - late), sub(hips, [0, 0, 1])); return { phase: t / 4, hips, wrist: p, knuckle: add(p, [0.09, 0, 0]) }; }));
  const good = seen(0), late = seen(0.03), aside = seen(0, [0.05, 0, 1]), post = seen(0, [0.05, 0, 1], true);
  assert.equal(good.lateMs, 0); most(good.marks[0].offM, 0.001, 'exact'); assert.equal(good.marks[0].word, 'you'); assert.ok(good.marks[0].frames > 8);
  assert.ok(Math.abs(late.lateMs - 30) <= 2, `late by ${late.lateMs}`); assert.ok(late.marks[0].offM > 0.02);
  most(aside.marks[0].offM, 0.001, 'a body that is off its path takes a mark on it along'); assert.ok(Math.abs(post.marks[0].offM - 0.05) < 0.002, 'and one in the world not');
});

test('recordings are one sound in step with the performance, and their words are given', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-marks-')), file = path.join(dir, 'a.wav'), rate = 8000, n = rate, b = Buffer.alloc(44 + 2 * n);
  try {
    b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(2 * rate, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * n, 40);
    // Silence with a click at half a second.
    for (let i = 4000; i < 4080; i++) b.writeInt16LE(20000, 44 + 2 * i);
    fs.writeFileSync(file, b);
    const say = await spoken([{ file, words: { 0.5: 'now' }, at: 1 }, { file, words: { 0.5: 'then' }, at: 0.5, step: 1 }], { what: 'say' }), all = say.placed(6, () => 3, 'say');
    assert.deepEqual(all.words, [{ word: 'now', at: 1.5 }, { word: 'then', at: 4 }]);
    const clicks = f => { const { mono, rate } = readWav(f), out = []; mono.forEach((v, i) => { if (v > 0.3 && !(mono[i - 1] > 0.3)) out.push(i / rate); }); return out; }, near = (a, b) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.001), `${a} is not ${b}`);
    const whole = track(all), later = track(all, { from: 2, lead: 0.8 }); near(clicks(whole), [1.5, 4]); near(clicks(later), [2.8]); [whole, later].forEach(f => fs.rmSync(f));
    assert.throws(() => say.placed(4, () => 3, 'say'), /said until 4\.5 s.*stand/); assert.throws(() => say.placed(6, () => 1, 'say'), /line before it/);
    await assert.rejects(spoken({ file: path.join(dir, 'b.wav') }, { what: 'say' }), /no file/); await assert.rejects(spoken({ text: 'a', wrods: 1 }, { what: 'say' }), /wrods/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('its reference names what an agent writes', () => { const all = api[0].sig + api[0].summary; for (const word of ['hands', 'say', 'hold', 'move', 'toward', 'palm', 'tips', 'touch', 'shape', 'nth', 'step', ...H.BODY_PLACES, ...H.SHAPE_NAMES]) assert.ok(all.includes(word), word); });
