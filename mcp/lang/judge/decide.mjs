// Decides the claims of a sentence on a recorded take: yes, no or cannot tell, each with the frame that shows it, the
// numbers it rests on, and where they come from: the picture, the game's own state, or both. Nothing here touches the
// game, so the same take can be judged again later, with other limits, or by a test.
//
// A take: { width, height, still, cameraStill, cast: { name: { kind, gender, animal, type, words, min, max } },
//   rows:   [{ t, cam: { pos, rot, fov }, c: { name: { p, r, v, vis, in, entering, fire, b: { bone: [x, y, z] } } } }]    state, many times a second
//   probes: [{ t, c: { name: { pts: [[x, y, z, seen, by]], gap, through } }, others: [{ kind, box, seen, distanceM }] }]   rays, a few times a second
//   frames: [{ t, file }], solo: [{ t, shown, empty, hidden: { name: file } }], quiet: [[file, file]], hud, world }

import { groundOf, GROUND } from './ground.mjs';
import { axesFromRotation, obbCorners, relationOf, toLocal, modelScreenFootprint } from '../modules/spatial.mjs';
import * as px from './pixels.mjs';
import { more } from './more.mjs';
import { PLACES } from './words.mjs';

// The limits, all in one place. Set on the calibration takes marked "tune", never on those that measure the call.
export const LIMITS = {
  drawnShare: 0.0004, seenYes: 0.72, seenNo: 0.52, blockedNo: 0.25, sharpYes: 0.27, sharpNo: 0.215, darkNo: 40, darkYes: 62,
  floatsM: 0.06, sunkM: 0.06, footM: [0.0, 0.2], flicker: 0.012, colourYes: 0.14, colourNo: 0.05, cutYes: 0.04, faceYes: 45, faceNo: 68, towardsYes: 38, towardsNo: 60,
  handsYes: 0.17, handsNo: 0.24, touchYes: 0.17, touchNo: 0.27, hugYes: 0.5, hugNo: 0.66, kissYes: 0.29, kissNo: 0.4, nearYes: 1.1, nearNo: 2.5, reachYes: 0.6, reachNo: 1.8, toPersonYes: 1.5, colourOfPale: 0.8, colourOfBlack: 0.6,
};
const D2R = Math.PI / 180, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const turn = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const headingTo = (a, b) => (Math.atan2(-(b[0] - a[0]), b[1] - a[1]) / D2R + 360) % 360;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), mixAngle = (a, b, k) => a.map((v, i) => v + ((((b[i] - v) % 360) + 540) % 360 - 180) * k);

export function viewOf(cam, aspect = 16 / 9) {
  const ax = axesFromRotation(cam.rot), ty = Math.tan(cam.fov * D2R / 2), tx = ty * aspect;
  return { pos: cam.pos, ...ax, tx, ty, vfov: cam.fov, hfov: 2 * Math.atan(tx) / D2R };
}
export function project(view, p) {
  const [x, y, z] = toLocal(view, p);
  return y > 0.05 ? [0.5 + 0.5 * x / (y * view.tx), 0.5 - 0.5 * z / (y * view.ty), y] : null;
}
const inFrame = q => q && q[0] >= 0 && q[0] <= 1 && q[1] >= 0 && q[1] <= 1;

// The state at a moment between two rows.
export function stateAt(rows, t) {
  if (!rows.length) return null;
  let i = rows.findIndex(r => r.t >= t); if (i < 0) i = rows.length - 1;
  const b = rows[i], a = rows[Math.max(0, i - 1)], k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1, c = {};
  for (const n of Object.keys(b.c)) {
    const x = a.c[n] || b.c[n], y = b.c[n]; if (!x?.p || !y?.p) { c[n] = y; continue; }
    const bones = {}; for (const q of Object.keys(y.b || {})) bones[q] = x.b?.[q] ? mix(x.b[q], y.b[q], k) : y.b[q];
    c[n] = { ...(k < 0.5 ? x : y), p: mix(x.p, y.p, k), r: mixAngle(x.r, y.r, k), b: bones };
  }
  return { t, cam: { pos: mix(a.cam.pos, b.cam.pos, k), rot: mixAngle(a.cam.rot, b.cam.rot, k), fov: a.cam.fov + (b.cam.fov - a.cam.fov) * k }, c };
}
export const frameOf = s => ({ pos: s.p, rot: s.r, ...axesFromRotation(s.r) });
// A point in a thing's own frame as its front sees it ([to its side, before it, up]), and how wide and how long it is that way.
// cast.faces: how far a prop's front is from its heading, where it has one.
export const fromFront = (cast, l) => {
  const a = (cast.faces || 0) * D2R, x = Math.cos(a), y = Math.sin(a), to = p => [p[0] * x + p[1] * y, p[1] * x - p[0] * y, p[2]]; if (!cast.max) return [to(l), 0.5, 0.5];
  const c = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) => to([(i ? cast.max : cast.min)[0], (j ? cast.max : cast.min)[1], 0]));
  return [to(l), (Math.max(...c.map(p => p[0])) - Math.min(...c.map(p => p[0]))) / 2, Math.max(...c.map(p => p[1]))];
};
// The box of a model is that of its standing self. Somebody who lies, sits or stretches is where their bones are.
const cornersOf = (s, cast, room = 0.22) => {
  const b = cast.kind === 'ped' && s.b && Object.values(s.b).filter(Boolean); if (!b || b.length < 6 || !s.b.head) return obbCorners(frameOf(s), cast.min, cast.max);
  const l = b.map(p => toLocal(frameOf(s), p)), lo = [0, 1, 2].map(i => Math.min(...l.map(p => p[i])) - room), hi = [0, 1, 2].map(i => Math.max(...l.map(p => p[i])) + room); lo[2] = lo[2] + room - 0.12; return obbCorners(frameOf(s), lo, hi);
};

// Everything measured per frame, for every member of the cast.
// about: where no picture without it was taken, let its bones and the rays say where it is (vision.check).
export function measure(take, load, limits = LIMITS, { about = false } = {}) {
  const pics = new Map(), pic = f => { if (!f) return null; if (!pics.has(f)) pics.set(f, load(f)); return pics.get(f); };
  const names = Object.keys(take.cast), lag = take.lagMs ?? 40, solo = take.solo || [], frames = take.frames.map((f, i) => ({ i, t: f.t, file: f.file, atS: r2((f.t - take.frames[0].t) / 1000), who: {} }));
  const first = pic(take.frames[0]?.file); if (!first) throw Error('the take has no frames');
  const w = first.width, h = first.height, aspect = w / h;
  // A skeleton whose neck has another name: it sits a little above the middle between chest and head.
  for (const r of take.rows) for (const n of names) { const b = r.c[n]?.b; if (b?.head && b.chest && !b.neck) b.neck = mix(b.chest, b.head, 0.62); }
  // What changes by itself: between pictures of the untouched scene, and between the empty pictures before and after.
  const quiet = (take.quiet || []).map(pair => pair.map(pic).filter(Boolean)).filter(p => p.length > 1);
  const still = quiet.length ? quiet.map(p => px.movingPixels(p, 20, 1)).reduce((a, b) => { for (let k = 0; k < a.length; k++) a[k] |= b[k]; return a; }) : null;
  const camStill = take.cameraStill !== false;
  for (const f of frames) {
    const s = stateAt(take.rows, f.t - lag); f.state = s; if (!s) continue;
    const view = viewOf(s.cam, aspect), d = pic(f.file), order = []; f.view = view;
    f.probe = nearestProbe(take, f.t);
    for (const n of names) {
      const e = s.c[n], c = take.cast[n], m = f.who[n] = { exists: !!e?.p }; if (!e?.p) continue;
      if (c.min) {
        const fp = modelScreenFootprint(cornersOf(e, c), view.pos, view);
        const all = cornersOf(e, c, 0.14).map(p => project(view, p)).filter(Boolean);
        Object.assign(m, { poly: fp?.polygon || null, box: fp?.screenBox || null, depth: dist(toCentre(e, c), view.pos), beyond: all.length === 8 ? outside(all) : null });
      } else if (c.kind === 'effect') { const q = project(view, e.p), rr = (c.radius || 1) / (q ? q[2] : 1); m.box = q ? [q[0] - rr / 2 / view.tx, q[1] - rr / view.ty, q[0] + rr / 2 / view.tx, q[1] + rr / 4 / view.ty].map(v => Math.min(1, Math.max(0, v))) : null; m.poly = m.box && m.box[2] > m.box[0] && m.box[3] > m.box[1] ? [[m.box[0], m.box[1]], [m.box[2], m.box[1]], [m.box[2], m.box[3]], [m.box[0], m.box[3]]] : null; m.depth = dist(e.p, view.pos); }
      m.vis = e.vis !== false;
      if (m.poly) order.push(n);
    }
    // Which pixels each one was drawn on. With a picture in which only this one is hidden: exactly. In a run of frames:
    // what differs from the empty picture, given to the nearest one whose box holds the pixel.
    const at = solo.length ? solo.reduce((a, b) => Math.abs(b.t - f.t) < Math.abs(a.t - f.t) ? b : a) : null;
    order.sort((a, b) => f.who[a].depth - f.who[b].depth);
    const taken = new Uint8Array(w * h);
    for (const n of order) {
      const m = f.who[n], within = px.polygonMask(m.poly, w, h, take.cast[n].kind === 'effect' ? 0.02 : 0.012); m.within = within;
      if (!at || (!camStill && !f.isSolo && f.file !== at.shown)) continue;
      const own = f.file === at.shown && at.hidden?.[n];
      const against = pic(own ? at.hidden[n] : at.empty); if (!against || !px.sameSize(d, against)) continue;
      const got = px.drawnMask(d, against, { within, still: take.cast[n].kind === 'effect' ? null : still, body: still && bodyOf(view, s.c[n]?.b, w, h) });
      if (!own) { let c = 0; for (let k = 0; k < got.mask.length; k++) if (got.mask[k]) { if (taken[k]) got.mask[k] = 0; else { taken[k] = 1; c++; } } got.count = c; }
      m.mask = got.mask; m.exact = !!own; m.pixels = got.count; m.lost = got.lost; m.unsure = got.unsure; m.shape = px.shapeOf(got.mask, w, h);
      m.drawn = got.count >= Math.max(40, limits.drawnShare * w * h);
    }
    // Of the points known to lie on it, how many does the picture show, and how many can a ray from the camera reach?
    for (const n of order) {
      const m = f.who[n], pts = pointsOf(take, f, n), on = []; if (!pts.length) continue;
      for (const p of pts) { const q = project(view, p.pos); if (!q) continue; const r = Math.max(1, Math.round(w / 480)), drawn = m.mask && inFrame(q) ? px.patch(m.mask, w, h, q, r) >= 0.34 : null; on.push({ q, in: inFrame(q), seen: p.seen, by: p.by, drawn: drawn === false && px.patch(m.unsure, w, h, q, r) >= 0.34 ? null : drawn }); }
      // Where the picture changes without anybody being hidden (somebody standing there moves an arm) it cannot say whether
      // a point is covered: that point counts for neither, and with half of them so the picture is not asked at all.
      const inside = on.filter(p => p.in), told = inside.filter(p => p.drawn !== null), rays = inside.filter(p => p.seen !== null && p.seen !== undefined);
      m.points = { all: on.length, inFrame: inside.length, shown: m.mask && told.length >= 0.5 * inside.length ? r2(told.filter(p => p.drawn).length / Math.max(1, told.length)) : null,
        blocked: rays.length ? r2(rays.filter(p => !p.seen).length / rays.length) : null, by: mostOften(rays.filter(p => !p.seen).map(p => p.by)), list: on };
      // No picture without it (a camera that moves, a film): then the body round its bones, or the places round what the
      // rays met of it, are what is surely it. Enough for light, sharpness and colour, never for where it ends.
      if (about && !m.mask) { const clear = inside.filter(p => p.seen !== false), r = Math.max(3, w / 90); if (clear.length < 0.6 * inside.length || !clear.length) continue; m.about = bodyOf(view, s0(f, n), w, h) || px.capsuleMask(clear.map(p => [p.q[0] * w, p.q[1] * h, p.q[0] * w, p.q[1] * h, r]), w, h); m.aboutPixels = m.about.reduce((a, v) => a + v, 0); }
    }
  }
  return { take, frames, w, h, pic, still, camStill, limits, names, fuller: about };
}
const s0 = (f, n) => f.state.c[n]?.b;
const toCentre = (e, c) => { const f = frameOf(e), m = c.min.map((v, i) => (v + c.max[i]) / 2); return [0, 1, 2].map(i => f.pos[i] + f.right[i] * m[0] + f.forward[i] * m[1] + f.up[i] * m[2]); };
const outside = q => { const x = q.map(p => p[0]), y = q.map(p => p[1]), bw = Math.max(...x) - Math.min(...x), bh = Math.max(...y) - Math.min(...y); return { left: r3(Math.max(0, -Math.min(...x)) / bw), right: r3(Math.max(0, Math.max(...x) - 1) / bw), top: r3(Math.max(0, -Math.min(...y)) / bh), bottom: r3(Math.max(0, Math.max(...y) - 1) / bh) }; };
const mostOften = a => { const c = {}; let best = null; for (const x of a) if (x) { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; } return best; };
const nearestProbe = (take, t) => (take.probes || []).reduce((a, b) => !a || Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, null);

// Points that lie on the body: along the bones of a person, and where a ray met the thing itself. In a frame between
// two probes they are carried along with the thing.
const LIMBS = [['head', 'neck'], ['neck', 'chest'], ['chest', 'pelvis'], ['pelvis', 'lknee'], ['lknee', 'lfoot'], ['pelvis', 'rknee'], ['rknee', 'rfoot'], ['chest', 'lelbow'], ['lelbow', 'lhand'], ['chest', 'relbow'], ['relbow', 'rhand']];
export const bonePoints = b => { const out = []; for (const [x, y] of LIMBS) if (b[x] && b[y]) out.push(mix(b[x], b[y], 0.33), mix(b[x], b[y], 0.8)); return out; };
// Where the body is in the picture, as thick as people are. Who shifts a little between two pictures changes their own
// pixels, and that is no moving background.
const THICK = [['head', 'head', 0.13], ['head', 'neck', 0.09], ['neck', 'pelvis', 0.16], ['chest', 'lelbow', 0.08], ['chest', 'relbow', 0.08], ['lelbow', 'lhand', 0.06], ['relbow', 'rhand', 0.06], ['pelvis', 'lknee', 0.1], ['pelvis', 'rknee', 0.1], ['lknee', 'lfoot', 0.07], ['rknee', 'rfoot', 0.07]];
function bodyOf(view, b, w, h) {
  if (!b?.head || !b.pelvis) return null; const lines = [];
  for (const [x, y, r] of THICK) { if (!b[x] || !b[y]) continue; const up = x === 'head' ? 0.07 : 0, p = project(view, [b[x][0], b[x][1], b[x][2] + up]), q = project(view, x === y ? [b[y][0], b[y][1], b[y][2] + up] : b[y]); if (p && q) lines.push([p[0] * w, p[1] * h, q[0] * w, q[1] * h, r * h / (2 * view.ty * Math.min(p[2], q[2]))]); }
  return px.capsuleMask(lines, w, h);
}
function pointsOf(take, f, n) {
  const e = f.state.c[n], p = f.probe, list = p?.c[n]?.pts || [], near = p && (take.still || Math.abs(p.t - f.t) < 400);
  if (e.b && Object.keys(e.b).length >= 6) return bonePoints(e.b).map((pos, i) => ({ pos, seen: near && list[i] ? list[i][3] : null, by: near && list[i] ? list[i][4] : null }));
  if (!list.length || !p.pose?.[n]) return [];
  const from = frameOf({ p: p.pose[n].p, r: p.pose[n].r }), to = frameOf(e);
  return list.map(([x, y, z, seen, by]) => { const l = toLocal(from, [x, y, z]); return { pos: [0, 1, 2].map(i => to.pos[i] + to.right[i] * l[0] + to.forward[i] * l[1] + to.up[i] * l[2]), seen: near ? seen : null, by }; });
}

// ---- the claims ---------------------------------------------------------------------------------------------------

const YES = 'yes', NO = 'no', UNSURE = 'cannot tell';
export function decide(m, claims) {
  const { take, frames, limits: L } = m, results = [], single = frames.length === 1;
  const say = (claim, verdict, why, o = {}) => ({ id: claim.id, kind: claim.kind === 'does' ? claim.does : claim.kind, claim: claim.text, verdict, why, basis: o.basis || [], ...(claim.assumed ? { assumed: true } : {}),
    ...(o.frame !== undefined && o.frame !== null ? { frame: o.frame, atS: frames[o.frame].atS } : {}), ...(o.numbers ? { numbers: o.numbers } : {}), ...(o.span ? { span: o.span } : {}) });
  const seenIn = k => frames.filter(f => f.who[k]?.drawn), pictured = k => frames.some(f => f.who[k]?.mask);
  const best = k => frames.filter(f => f.who[k]?.pixels).sort((a, b) => b.who[k].pixels - a.who[k].pixels)[0];
  const rows = take.rows, T0 = frames[0].t, T1 = frames.at(-1).t, at = t => frames.reduce((a, f) => Math.abs(f.t - t) < Math.abs(a.t - t) ? f : a).i, secs = t => r2((t - T0) / 1000);
  const all = single ? [stateAt(rows, T0 - (take.lagMs ?? 40))] : rows.filter(r => r.t >= T0 - 60 && r.t <= T1 + 60);
  // What has to hold at one moment ("while the car drives off") is measured on the part of the clip that is that moment.
  let run = all, span = null, need = 0.6; const shots = () => span ? frames.filter(f => f.t >= span[0] - 60 && f.t <= span[1] + 60) : frames;
  const speeds = k => { const v = run.map(r => r.c[k]?.p ? { t: r.t, p: r.c[k].p } : null).filter(Boolean); return v.map((x, i) => { const a = v[Math.max(0, i - 3)], b = v[Math.min(v.length - 1, i + 3)]; return { t: x.t, p: x.p, v: b.t > a.t ? dist(a.p, b.p) / ((b.t - a.t) / 1000) : 0 }; }); };
  const kindOf = k => take.cast[k]?.kind, isPed = k => kindOf(k) === 'ped';
  const leaves = {};  // when something begins to leave the picture on purpose: after that it may be cut off or gone
  const shareOfRows = test => { let yes = 0, n = 0; for (const r of run) { const v = test(r); if (v === null || v === undefined) continue; n++; if (v) yes++; } return n ? yes / n : null; };
  // A state that has to hold for most of the clip.
  const holds = (claim, value, yes, no, unit, what, basis = ['game']) => {
    const v = run.map(value).filter(x => x !== null && x !== undefined && Number.isFinite(x)); if (!v.length) return say(claim, UNSURE, `the game gave no ${what} to measure`);
    const good = v.filter(yes).length / v.length, bad = v.filter(no).length / v.length, mid = median(v), k = run.findIndex(r => (good >= 0.6 ? yes : no)(value(r) ?? NaN));
    const verdict = good >= need ? YES : bad >= 0.6 ? NO : UNSURE;
    return { some: good, ...say(claim, verdict, `${what} ${r2(mid)}${unit}${verdict === UNSURE ? ': on the line between yes and no, or changing during the clip' : ''}`, { basis, frame: at((run[Math.max(0, k)] || run[0]).t), numbers: { median: r3(mid), shareOfClip: r2(Math.max(good, bad)) } }) };
  };
  // What only the game's state says counts as seen when the picture shows the one it is about.
  const withPicture = (r, ...who) => {
    if (r.verdict === UNSURE) return r;
    const f = r.frame !== undefined ? frames[r.frame] : null, all = who.filter(Boolean), shown = f && all.every(k => f.who[k]?.drawn && (f.who[k].points?.shown ?? 1) >= 0.4);
    if (shown) { r.basis = [...new Set([...r.basis, 'picture'])]; return r; }
    r.fromStateOnly = all.every(k => !pictured(k)) ? 'no picture of the scene without them, so the picture was not asked' : 'the picture does not show it clearly at that moment';
    return r;
  };

  const present = claim => {
    const k = claim.who;
    if (!k) {
      if (claim.unsure) return say(claim, UNSURE, claim.unsure);
      if (claim.want?.special) return say(claim, UNSURE, 'nobody of the cast fits, and what kind the others in the picture are is not known');
      const others = (take.probes || []).flatMap(p => p.others || []).filter(o => o.kind === claim.want?.kind && o.seen);
      return others.length ? say(claim, UNSURE, `nobody of the cast fits; there are other ${claim.want.kind === 'ped' ? 'people or animals' : 'vehicles'} in the picture, whose names were not given`) : say(claim, take.probes?.length ? NO : UNSURE, 'nothing of the cast fits, and the game has nothing of that kind in the picture', { basis: ['game'], frame: 0 });
    }
    const inPic = frames.filter(f => f.who[k]?.box && f.who[k].vis), drawn = seenIn(k);
    if (!inPic.length) return say(claim, NO, frames.some(f => f.who[k]?.exists) ? (frames.some(f => f.who[k].box) ? 'the game has it switched to invisible' : 'it is outside the picture all the time') : 'it does not exist', { basis: ['game'], frame: 0 });
    if (!pictured(k)) { const f = inPic.find(f => f.who[k].points?.blocked !== null && f.who[k].points?.blocked < 0.5); return f ? say(claim, YES, 'the game has it in the picture with nothing in between; the pixels were not compared', { basis: ['game'], frame: f.i }) : say(claim, UNSURE, 'its box is in the picture, but there was nothing to compare the pixels with', { frame: inPic[0].i }); }
    if (drawn.length >= Math.max(1, 0.15 * frames.length)) { const f = best(k); return say(claim, YES, `${f.who[k].pixels} pixels are gone from the picture without it`, { basis: ['picture', 'game'], frame: f.i, numbers: { pixels: f.who[k].pixels, share: r3(f.who[k].shape.share), framesDrawn: drawn.length, frames: frames.length } }); }
    const f = inPic[0]; return { some: drawn.length / frames.length, ...say(claim, NO, `hiding it changes next to nothing in the picture${f.who[k].points?.by ? `: ${f.who[k].points.by} is in front of it` : ''}`, { basis: ['picture'], frame: f.i, numbers: { pixels: f.who[k].pixels ?? 0 } }) };
  };
  // "a taxi", "a cop": what the game's data of the model says (sentence.mjs, kindOf). The picture is not asked.
  const is = claim => say(claim, claim.fit === 'yes' ? YES : claim.fit === 'no' ? NO : UNSURE, claim.fit === 'yes' ? 'the game\'s data of its model says so' : 'the game\'s data of its model says otherwise', { basis: ['game'], frame: best(claim.who)?.i ?? 0 });

  const uncovered = claim => {
    const k = claim.who, end = leaves[k] ?? Infinity, list = frames.filter(f => f.t <= end && f.who[k]?.points?.inFrame >= 4 && !hiddenInCar(f, k));
    if (!list.length) return say(claim, UNSURE, isPed(k) && frames.some(f => hiddenInCar(f, k)) ? 'it sits in a vehicle the whole time' : 'too few points on it to measure');
    const v = list.map(f => { const q = f.who[k].points; if (q.shown !== null) return q.shown >= L.seenYes || (m.fuller && q.blocked !== null && q.blocked <= 0.1 && q.shown >= 0.55) ? 1 : q.shown <= L.seenNo ? (q.blocked === null || q.blocked >= L.blockedNo ? -1 : 0) : 0; return q.blocked === null ? 0 : q.blocked <= 0.15 ? 1 : q.blocked >= 0.4 ? -1 : 0; });
    const good = v.filter(x => x > 0).length / v.length, bad = v.filter(x => x < 0).length / v.length, worst = list[v.indexOf(-1)] || list.reduce((a, f) => (f.who[k].points.shown ?? 1) < (a.who[k].points.shown ?? 1) ? f : a), q = worst.who[k].points, basis = q.shown !== null ? ['picture', 'game'] : ['game'];
    const numbers = { shown: q.shown, blocked: q.blocked, points: q.inFrame, framesCovered: r2(bad) };
    if (bad >= 0.35) return say(claim, NO, `only ${Math.round(100 * (q.shown ?? 1 - q.blocked))}% of it shows${q.by ? `: ${q.by} is in front of it` : ''}`, { basis, frame: worst.i, numbers });
    if (good >= 0.6) return say(claim, YES, `${Math.round(100 * median(list.map(f => f.who[k].points.shown ?? 1 - f.who[k].points.blocked)))}% of the points on it show`, { basis, frame: list[v.indexOf(1)].i, numbers });
    return say(claim, UNSURE, q.shown !== null && q.shown <= L.seenNo ? 'the picture shows little of it, though nothing the game knows is in front: leaves, or the same colour as what is behind it' : 'partly shown', { basis, frame: worst.i, numbers });
  };
  const hiddenInCar = (f, k) => isPed(k) && !!f.state.c[k]?.in;

  const whole = claim => {
    const k = claim.who, end = leaves[k] ?? Infinity, list = frames.filter(f => f.t <= end && f.who[k]?.box && !hiddenInCar(f, k));
    if (!list.length) return say(claim, frames.some(f => hiddenInCar(f, k)) ? UNSURE : NO, frames.some(f => hiddenInCar(f, k)) ? 'it sits in a vehicle the whole time' : 'it is outside the picture', { frame: 0, basis: ['game'] });
    // People are taken from the waist up all the time: what nobody asked for whole may end at the lower edge, as long as
    // the head and the chest are well inside. A cut through the side or the head stays one. For a face, or what is worn on the
    // head, the head and the neck are enough.
    const portrait = f => { if (!claim.assumed || !isPed(k)) return false; const b = f.state?.c[k]?.b, v = f.view; if (!b?.head || !b.chest || !v) return false; const top = project(v, [b.head[0], b.head[1], b.head[2] + 0.17]), arms = (claim.face ? ['head', 'neck'] : ['head', 'neck', 'chest']).map(n => b[n] && project(v, b[n])).filter(Boolean); return !!top && top[1] > (claim.face ? -0.03 : 0) && arms.length >= 2 && arms.every(q => q[0] > 0.02 && q[0] < 0.98 && q[1] < 0.97); };
    const cutAt = f => { const q = f.who[k], pts = q.points, off = pts?.all >= 8 ? 1 - pts.inFrame / pts.all : 0, e = q.shape?.edges, touch = e ? Math.max(e.left, e.right, e.top, e.bottom) : null, over = q.beyond ? Math.max(...Object.values(q.beyond)) : 1; return { off, touch, over, cut: (off >= 0.08 || over > 0.12) && (touch === null || touch > L.cutYes) && (off > 0 || touch !== null || over > 0.35) && !portrait(f) }; };
    const v = list.map(cutAt), bad = v.filter(x => x.cut).length / v.length, i = Math.max(0, v.findIndex(x => x.cut)), x = v[bad ? i : 0], numbers = { beyondTheEdge: r2(x.over), pointsOutside: r2(x.off), alongTheEdge: x.touch === null ? null : r2(x.touch), framesCut: r2(bad) }, basis = x.touch === null ? ['game'] : ['picture', 'game'];
    return bad >= 0.4 ? say(claim, NO, `the edge of the picture cuts it: ${Math.round(100 * Math.max(x.off, x.over))}% of it lies outside`, { basis, frame: list[i].i, numbers }) : bad <= 0.15 ? say(claim, YES, 'it lies within the picture', { basis, frame: list[0].i, numbers }) : say(claim, UNSURE, 'cut off in some of the frames', { basis, frame: list[i].i, numbers });
  };

  const onPixels = (claim, f1) => {
    const k = claim.who, sure = k ? frames.filter(f => f.who[k]?.drawn) : frames, list = sure.length || pictured(k) ? sure : frames.filter(f => f.who[k]?.aboutPixels >= 200).map(f => ({ ...f, who: { ...f.who, [k]: { ...f.who[k], mask: f.who[k].about, pixels: f.who[k].aboutPixels } } })), pick = [...list].sort((a, b) => k ? b.who[k].pixels - a.who[k].pixels : 0).slice(0, 5);
    if (!pick.length) return say(claim, UNSURE, pictured(k) ? 'the picture does not show it' : 'the pixels that belong to it are not known (the camera moved, or nothing was taken without it)');
    return f1(pick, k);
  };
  const sharp = claim => onPixels(claim, (list, k) => {
    const v = list.map(f => px.sharpness(m.pic(f.file), k ? px.widen(f.who[k].mask, m.w, m.h, 2) : null).score), s = median(v);
    if (s === null) return say(claim, UNSURE, 'it has too few edges to tell', { frame: list[0].i });
    const moving = k && speeds(k).some(x => x.v > 6);
    const dark = m.fuller && Math.min(median(list.map(f => px.tonesIn(m.pic(f.file), k ? f.who[k].mask : null).median)), px.tonesIn(m.pic(list[0].file), null).median) < 32;  // few edges in the dark, and round a lamp a glow
    return say(claim, s >= L.sharpYes ? YES : s <= L.sharpNo && !moving && !dark ? NO : UNSURE, `${Math.round(100 * s)}% of the step at its edges happens within one pixel${s <= L.sharpNo && moving ? ': soft, but it moves fast' : ''}`, { basis: ['picture'], frame: list[0].i, numbers: { sharpness: r3(s) } });
  });
  const lit = claim => {
    const k = claim.who, f = k && pictured(k) && !seenIn(k).length ? frames.find(f => f.who[k]?.within && f.who[k].vis) : null;
    // So dark that hiding it changes nothing: then the place where it stands is what is dark.
    if (f) { const t = px.tonesIn(m.pic(f.file), f.who[k].within); if (t.p95 <= L.darkNo) return say(claim, NO, `where it stands the picture reaches ${t.p95} of 255`, { basis: ['picture', 'game'], frame: f.i, numbers: { p95: t.p95 } }); }
    return onPixels(claim, (list, k) => {
    const v = list.map(f => px.tonesIn(m.pic(f.file), k ? f.who[k].mask : null)), hi = median(v.map(x => x.p95)), mid = median(v.map(x => x.median)), lo = median(v.map(x => x.p05)), numbers = { p05: lo, median: mid, p95: hi };
    if (lo > 215) return say(claim, NO, 'it is burnt out: nearly white all over', { basis: ['picture'], frame: list[0].i, numbers });
    return say(claim, hi <= L.darkNo ? NO : hi >= L.darkYes ? YES : UNSURE, `its brightest parts reach ${hi} of 255, half of it lies under ${mid}`, { basis: ['picture'], frame: list[0].i, numbers });
    });
  };
  const colour = claim => {
    const r = tint(claim); return claim.shade && r.verdict === YES ? { ...r, verdict: UNSURE, why: `${r.why}; whether that ${claim.colour} is ${claim.shade} is not judged` } : r;
  };
  const tint = claim => onPixels(claim, (list, k) => {
    const v = list.slice(0, 3).map(f => px.coloursIn(m.pic(f.file), claim.part || isPed(k) ? below(f, k) : f.who[k].mask, ['black', 'white', 'grey'].includes(claim.colour) ? px.lightOf(m.pic(f.file)) : undefined)), s = {}; for (const c of px.COLOUR_NAMES) s[c] = mean(v.map(x => x.shares[c]));
    const want = s[claim.colour], hues = px.COLOUR_NAMES.filter(c => !['black', 'white', 'grey'].includes(c)), plain = !hues.includes(claim.colour), top = [...px.COLOUR_NAMES].sort((a, b) => s[b] - s[a]), other = Math.max(...hues.filter(c => c !== claim.colour).map(c => s[c])), near = Math.max(0, ...px.NEAR[claim.colour].map(c => s[c])), far = Math.max(0, ...hues.filter(c => c !== claim.colour && !px.NEAR[claim.colour].includes(c)).map(c => s[c]));
    const tone = px.tonesIn(m.pic(list[0].file), list[0].who[k].mask), numbers = { [claim.colour]: r2(want), most: top.slice(0, 3).map(c => `${c} ${r2(s[c])}`), brightest: tone.p95 }, o = { basis: ['picture'], frame: list[0].i, numbers };
    if (tone.p95 < L.darkNo) return say(claim, UNSURE, 'too dark to name a colour', o);
    const seen = `${Math.round(100 * want)}% of it looks ${claim.colour}; most looks ${top[0]}`;
    if (claim.colour === 'white') { // in the shade white is grey, so how bright its neutral parts get decides
      const neutral = s.white + s.grey, t = Math.max(...list.slice(0, 3).map(f => px.tonesIn(m.pic(f.file), f.who[k].mask).p80)); numbers.neutral = r2(neutral); numbers.p80 = t;
      // At dusk white paint takes the colour of the sky and is no brighter than any other.
      if (m.fuller && t < 60) return say(claim, UNSURE, `too dark to tell white from another colour: it is ${t} of 255 bright`, o);
      // Dirt lies brown and dull over the paint; how much of it there is the game says.
      if (m.fuller && take.extra?.[k]?.dirt > 0.5 && neutral >= 0.3 && t >= 115 && other < 0.75) return say(claim, YES, `under its dirt ${Math.round(100 * neutral)}% of it has no colour of its own, and it is ${t} of 255 bright`, o);
      return say(claim, neutral >= 0.4 && other < 0.2 && t >= 160 ? YES : neutral < 0.25 || other >= 0.35 || (neutral >= 0.4 && t < 115) ? NO : UNSURE, `${Math.round(100 * neutral)}% of it has no colour of its own under this light, and it is ${t} of 255 bright`, o);
    }
    // White paint in the shade is grey, and glass, tyres and shade are black on any car: bright white on it says what the paint is.
    if (m.fuller && plain && take.cast[k].kind === 'vehicle' && s.white >= 0.08 && tone.p95 >= 170 && s.white + s.grey >= 0.35) return say(claim, claim.colour === 'black' ? NO : UNSURE, `${seen}, but ${Math.round(100 * s.white)}% of it is bright white`, o);
    if (plain) { const paint = top.filter(c => c !== 'black' || claim.colour === 'black')[0]; return say(claim, want >= 0.42 && other < 0.22 || (paint === claim.colour && want >= 0.3 && other < 0.15) ? YES : other >= 0.3 || (want < 0.15 && top[0] !== 'grey') ? NO : UNSURE, seen, o); }
    // Glass, tyres and shade are grey and black on a car of any colour, so its paint is never all of it. But a thing that is
    // mostly white, or grey as paint is, with some of the colour on it is not called by that colour.
    const pale = s.white + s.grey; numbers.pale = r2(pale);
    if (want >= L.colourYes && want >= 0.8 * near && want >= 1.3 * far && want < L.colourOfPale * pale) return say(claim, want < 0.5 * L.colourOfPale * pale ? NO : UNSURE, `${seen}: ${Math.round(100 * pale)}% of it is white or grey`, o);
    if (want >= L.colourYes && want >= 0.8 * near && want >= 1.3 * far) return want < L.colourOfBlack * s.black ? say(claim, UNSURE, `${seen}: more black than glass, tyres and shade make a car`, o) : say(claim, YES, seen, o);
    if (want < L.colourNo && near < 0.12 || far >= 0.14 && want < 0.6 * far || want < L.colourNo && near < 3 * L.colourNo) return say(claim, NO, seen, o);
    if (m.fuller && want < 0.04 && tone.p95 >= 120) return say(claim, NO, seen, o);  // light bends a colour, it does not take all of it away
    if (want < 0.05 && near >= 0.4) return say(claim, NO, seen, o);  // a neighbour all over, and next to nothing of the colour itself
    return say(claim, UNSURE, seen + (near > want ? ', a neighbouring colour: the light can do that' : ''), o);
  });
  // A person without the head: hair and skin are not what "in red" means.
  const below = (f, k) => { const b = f.state.c[k].b, q = b?.neck && project(viewOf(f.state.cam, m.w / m.h), b.neck); if (!q) return f.who[k].mask; const out = Uint8Array.from(f.who[k].mask); out.fill(0, 0, Math.max(0, Math.min(m.h, Math.round(q[1] * m.h))) * m.w); return out; };

  // Who sits on one of the things: the hips over it and no lower than its foot, the thighs level. The seat bears them, not
  // their feet, and their legs hang over its edge.
  const seatedOn = k => {
    if (!m.fuller || !isPed(k)) return null;
    return m.names.find(n => kindOf(n) === 'object' && take.cast[n].min && shareOfRows(r => {
      const b = r.c[k]?.b, p = b?.pelvis, knees = [b?.lknee, b?.rknee].filter(Boolean); if (!p || !knees.length || !r.c[n]?.p) return false;
      const q = toLocal(frameOf(r.c[n]), p), { min, max } = take.cast[n]; return [0, 1].every(i => q[i] > min[i] - 0.1 && q[i] < max[i] + 0.1) && q[2] > min[2] + 0.2 && q[2] < max[2] + 0.35 && knees.some(x => Math.abs(x[2] - p[2]) < 0.25);
    }) > 0.5) || null;
  };
  const grounded = claim => {
    const k = claim.who, probes = (take.probes || []).filter(p => single || (p.t >= T0 - 60 && p.t <= T1 + 60)), g = probes.map(p => p.c[k]?.gap).filter(x => x && Number.isFinite(x.least));
    if (isPed(k) && shareOfRows(r => !!r.c[k]?.in) > 0.5) return say(claim, YES, 'it sits in a vehicle', { basis: ['game'], frame: 0 });
    const seat = seatedOn(k); if (seat) return withPicture(say(claim, YES, `it sits on ${seat}`, { basis: ['game'], frame: 0 }), k);
    if (swallowed(k)) return say(claim, UNSURE, 'it stands inside a vehicle, whose floor is no ground', { frame: 0 });
    // A vehicle on its tyres has air under its body all the same.
    const tyres = probes.map(p => p.c[k]?.wheels).filter(Boolean);
    if (tyres.length) {
      const on = median(tyres.map(([a, b]) => a / b)), air = g.length ? median(g.map(x => x.least)) : null, o = { basis: ['game'], frame: at(probes[0].t), numbers: { tyresCarrying: r2(on), ...(air === null ? {} : { bodyAboveGroundM: r3(air) }) } };
      if (air !== null && air < -L.sunkM) return withPicture(say(claim, NO, `its body is ${Math.round(-100 * air)} cm in the ground`, o), k);
      // Two wheels on a kerb are nothing; standing steeply aslant on two of them is a car that hangs or leans on something.
      const r = all.at(-1)?.c[k]?.r || [0, 0, 0], tilt = Math.max(Math.abs(turn(r[0], 0)), Math.abs(turn(r[1], 0)));
      if (on > 0 && on <= 0.5 && tilt > 8 && Math.max(0, ...speeds(k).map(x => x.v)) < 0.5) return withPicture(say(claim, NO, `only ${Math.round(on * tyres[0][1])} of its tyres touch the ground, and it stands ${Math.round(tilt)} degrees aslant`, o), k);
      if (m.fuller && on === 0 && air === null && !probes.some(p => p.c[k]?.pts?.length)) return say(claim, UNSURE, 'the rays of the game meet nothing of it, so whether it stands was not measured', o);
      return withPicture(on >= 0.5 ? say(claim, YES, 'it stands on its tyres', o) : on === 0 && (air === null || air > L.floatsM) ? say(claim, NO, `no tyre carries it${air === null ? '' : `, and there are ${Math.round(100 * air)} cm of air under its body`}`, o) : say(claim, UNSURE, 'only some of its tyres carry it', o), k);
    }
    if (!g.length) return say(claim, UNSURE, 'the game gave no ground under it', { frame: 0 });
    const least = median(g.map(x => x.least)), mid = median(g.map(x => x.median)), numbers = { lowestPointAboveGroundM: r3(least), middleM: r3(mid) }, o = { basis: ['game'], frame: at(probes[0].t), numbers };
    if (isPed(k)) return withPicture(say(claim, least > L.footM[1] ? NO : least < L.footM[0] ? NO : YES, least > L.footM[1] ? `the lowest foot is ${Math.round(100 * least)} cm above what is under it` : least < L.footM[0] ? `a foot is ${Math.round(-100 * least)} cm under the ground` : 'its feet are on the ground', o), k);
    // A crate on a crate: the rays do not meet every thing, but the game knows where the one below ends.
    const row = all[0], box = q => obbCorners(frameOf(row.c[q]), take.cast[q].min, take.cast[q].max), low = least > L.floatsM && take.cast[k].min && row.c[k]?.p ? Math.min(...box(k).map(p => p[2])) : null;
    const under = low === null ? null : Object.keys(take.cast).find(q => { if (q === k || isPed(q) || !take.cast[q].min || !row.c[q]?.p) return false; const b = box(q), top = Math.max(...b.map(p => p[2])), wide = [0, 1].map(i => [Math.min(...b.map(p => p[i])), Math.max(...b.map(p => p[i]))]); return Math.abs(low - top) < L.floatsM && [0, 1].every(i => row.c[k].p[i] > wide[i][0] && row.c[k].p[i] < wide[i][1]); });
    if (under) return withPicture(say(claim, YES, `it stands on ${under}`, o), k);
    // A part that is fastened to something needs no ground of its own while it touches one of the others; the lowest of
    // them is still asked, so a whole that hangs in the air is found.
    if (low !== null && take.extra?.[k]?.held) {
      const mates = Object.keys(take.cast).filter(q => q !== k && take.cast[q].min && row.c[q]?.p && row.c[q].vis !== false), lowOf = q => Math.min(...box(q).map(p => p[2])), span = q => [0, 1, 2].map(i => { const v = box(q).map(p => p[i]); return [Math.min(...v), Math.max(...v)]; }), mine = span(k);
      // People and cars that only stand near are none of its mates, and what is not drawn carries nothing.
      const meets = q => span(q).every(([a, b], i) => a - L.floatsM <= mine[i][1] && b + L.floatsM >= mine[i][0]);
      if (mates.some(q => (kindOf(q) === 'object' || meets(q)) && (lowOf(q) < low - 0.02 || !take.extra[q]?.held))) { const on = mates.find(meets); return withPicture(say(claim, on ? YES : UNSURE, on ? `it is fastened, and touches ${on}` : 'it is fastened and touches nothing; whether it should hang free is not known', o), k); }
    }
    return withPicture(say(claim, least > L.floatsM ? NO : mid < -L.sunkM ? NO : YES, least > L.floatsM ? `it floats: ${Math.round(100 * least)} cm of air under its lowest point` : mid < -L.sunkM ? `it is sunk ${Math.round(-100 * mid)} cm into the ground` : 'it rests on what is under it', o), k);
  };
  // Somebody in the middle of a bodywork without sitting in it: how much of the body is well inside the vehicle's box.
  const swallowed = k => {
    if (!m.fuller || !isPed(k)) return null; let most = null;
    for (const n of m.names.filter(n => kindOf(n) === 'vehicle' && take.cast[n].min)) {
      const v = run.filter(r => r.c[k]?.b && r.c[n]?.p && !r.c[k].in && !r.c[k].entering).map(r => { const b = Object.values(r.c[k].b).filter(Boolean), f = frameOf(r.c[n]), { min, max } = take.cast[n]; return b.filter(p => toLocal(f, p).every((x, i) => x > min[i] + 0.15 && x < max[i] - (i === 2 ? 0.05 : 0.15))).length / Math.max(1, b.length); });
      const s = v.length ? median(v) : 0; if (s > (most?.share ?? 0.35)) most = { n, share: s };
    }
    return most;
  };
  const solid = claim => {
    const k = claim.who, probes = (take.probes || []).filter(p => p.c[k]); if (!probes.length) return say(claim, UNSURE, 'not measured');
    const eaten = swallowed(k); if (eaten) return withPicture(say(claim, NO, `${Math.round(100 * eaten.share)}% of the body is inside ${eaten.n}, without sitting in it`, { basis: ['game'], frame: 0, numbers: { inside: r2(eaten.share) } }), k);
    const legs = seatedOn(k), bad = probes.filter(p => p.c[k].through?.some(x => !legs || !/thigh|shin/.test(x))); if (bad.length >= Math.max(1, 0.5 * probes.length) && !(isPed(k) && shareOfRows(r => !!r.c[k]?.in) > 0.5)) return withPicture(say(claim, NO, `${bad[0].c[k].through.join(', ')} of it goes through something solid`, { basis: ['game'], frame: at(bad[0].t), numbers: { through: bad[0].c[k].through } }), k);
    // Lines through both, where the game was asked for them, say more than two boxes.
    const lines = probes.flatMap(p => p.inside || []).filter(x => x.a === k || x.b === k), into = lines.reduce((a, b) => b.m > (a?.m ?? 0.02) ? b : a, null), told = new Set(lines.map(x => x.a === k ? x.b : x.a));
    if (into) { const n = into.a === k ? into.b : into.a; return withPicture(say(claim, NO, `it goes ${Math.round(100 * into.m)} cm into ${n}`, { basis: ['game'], frame: 0, numbers: { intoM: into.m } }), k); }
    let worst = null;
    for (const n of m.names) {
      if (told.has(n) || probes.some(p => p.c[k]?.gap?.over === n && p.c[k].gap.least > -0.03 || p.c[n]?.gap?.over === k && p.c[n].gap.least > -0.03)) continue;  // it rests on it
      if (n === k || !take.cast[n].min || !take.cast[k].min) continue;
      const r = run[Math.floor(run.length / 2)]; if (!r.c[n]?.p || !r.c[k]?.p || r.c[k].in || r.c[n].in || r.c[k].on === n || r.c[n].on === k) continue;
      const box = x => ({ corners: cornersOf(r.c[x], take.cast[x]), frame: frameOf(r.c[x]), min: take.cast[x].min, max: take.cast[x].max }), q = relationOf(box(k), box(n));
      if (q.penetrationM > (worst?.m ?? 0)) worst = { n, m: q.penetrationM };
    }
    const size = Math.min(...take.cast[k].max.map((v, i) => v - take.cast[k].min[i]).concat(worst ? take.cast[worst.n].max.map((v, i) => v - take.cast[worst.n].min[i]) : []));
    if (worst && worst.m > 0.1 && !isPed(k) && !isPed(worst.n)) return worst.m > 0.35 * size ? withPicture(say(claim, NO, `it sticks ${Math.round(100 * worst.m)} cm into ${worst.n}`, { basis: ['game'], frame: 0, numbers: { intoM: worst.m } }), k) : say(claim, UNSURE, `its box reaches ${Math.round(100 * worst.m)} cm into that of ${worst.n}; boxes are larger than what they hold`, { frame: 0, numbers: { intoM: worst.m } });
    return say(claim, YES, isPed(k) ? 'no limb goes through anything solid' : 'it overlaps nothing of the cast', { basis: ['game'], frame: 0 });
  };
  const steady = claim => {
    if (frames.length < 5) return say(claim, UNSURE, 'one picture cannot show flicker: record a few seconds');
    const list = frames.map(f => m.pic(f.file)); let worst = { share: 0 };
    // Gone for less than the time between two pictures, or in a picture where nobody was compared: the game's own state is
    // read far more often.
    for (const k of m.fuller ? m.names : []) { const v = all.filter(r => r.c[k]?.p && !r.c[k].in), i = v.findIndex((r, j) => r.c[k].vis === false && j > 0 && v[j - 1].c[k].vis), j = i < 0 ? -1 : v.findIndex((r, q) => q > i && r.c[k].vis); if (j > 0) return say(claim, NO, `${k} is switched off for ${r2((v[j].t - v[i].t) / 1000)} s and comes back`, { basis: ['game'], frame: at(v[i].t), numbers: { goneS: r2((v[j].t - v[i].t) / 1000) } }); }
    // One of the cast that moves is at a place in one frame and gone from it in the next, with its shadow: no flicker. Frames
    // far apart show other things so too, a bird or a car that passes: then only a large jump counts.
    const goes = m.names.filter(k => speeds(k).some(x => x.v > 0.3)), apart = (T1 - T0) / Math.max(1, frames.length - 1), limit = apart > 220 ? 4 * L.flicker : L.flicker;
    const cover = goes.length ? frames.map((_, i) => { const out = new Uint8Array(m.w * m.h); for (let j = Math.max(0, i - 1); j <= Math.min(frames.length - 1, i + 1); j++) for (const k of goes) { const w = frames[j].who[k]?.within; if (!w) continue; const wide = px.widen(w, m.w, m.h, Math.round(m.w / 40)); for (let q = 0; q < out.length; q++) out[q] |= wide[q]; } return out; }) : null;
    const jumps = m.camStill ? px.flickers(list, null, 28, cover) : [];
    for (const f of jumps) if (f.share > worst.share) worst = { ...f, what: 'the picture' };
    // A thing that is gone for a moment between two frames that show it.
    let gone = null; for (const k of m.names) for (let i = 1; i + 1 < frames.length; i++) { const [a, b, c] = [frames[i - 1], frames[i], frames[i + 1]].map(f => f.who[k]); if (a?.drawn && c?.drawn && b?.mask && !b.drawn && Math.min(a.pixels, c.pixels) > 6 * Math.max(1, b.pixels) && !frames[i].state.c[k].in) gone = { i, k }; }
    const blinks = jumps.filter(f => f.share > limit).length;
    if (gone) return say(claim, NO, `${gone.k} is gone in one frame and back in the next`, { basis: ['picture'], frame: gone.i });
    if (blinks) return say(claim, NO, `${Math.round(1000 * worst.share) / 10}% of the picture jumps and jumps back`, { basis: ['picture'], frame: worst.i, numbers: { share: r3(worst.share), times: blinks } });
    return m.camStill ? say(claim, YES, `at most ${Math.round(1000 * worst.share) / 10}% of the picture jumps back and forth`, { basis: ['picture'], frame: 0, numbers: { share: r3(worst.share) } }) : say(claim, UNSURE, 'the camera moves: a jump cannot be told from the movement', {});
  };
  const clean = claim => {
    const u = take.hud; if (!u) return say(claim, UNSURE, 'not looked for'); if (u.apartMs > 2500) return say(claim, UNSURE, 'the picture with the interface and the one without were taken too far apart');
    const over = u.shown && u.without ? px.drawnMask(m.pic(u.shown), m.pic(u.without), { threshold: 30, still: m.still }) : null, share = over ? over.count / (m.w * m.h) : null, s = over ? px.shapeOf(over.mask, m.w, m.h) : null;
    if (share !== null && share > 0.0015) return say(claim, NO, `${r2(100 * share)}% of the picture is drawn over the scene${u.says?.length ? ` (${u.says.join(', ')})` : ''}`, { basis: ['picture', ...(u.says?.length ? ['game'] : [])], frame: 0, numbers: { share: r3(share), box: s.box?.map(r2) } });
    const fixed = u.turned?.length && u.without ? px.fixedMask(m.pic(u.without), u.turned.map(f => m.pic(f))) : null;
    if (fixed && fixed.blocks >= 3) return say(claim, NO, 'something stays in its place on the screen while the camera turns: text or a part of the game\'s own interface', { basis: ['picture'], frame: 0, numbers: { blocks: fixed.blocks, box: fixed.box.map(r2) } });
    if (u.says?.length) return say(claim, NO, `the game shows ${u.says.join(', ')}`, { basis: ['game'], frame: 0 });
    return say(claim, share === null || !fixed ? UNSURE : YES, share === null ? 'the picture was not compared' : !fixed ? 'nothing of the mod loader lies over it; the game\'s own text was not looked for, as the camera was not this script\'s to turn' : 'nothing is drawn over the scene', { basis: ['picture'], frame: 0 });
  };

  const where = claim => {
    const k = claim.who, all = shots().filter(f => f.who[k]?.box), f = all.filter(f => f.who[k].pixels).sort((a, b) => b.who[k].pixels - a.who[k].pixels)[0] || all[0]; if (!f) return say(claim, NO, 'it is not in the picture', { basis: ['game'], frame: 0 });
    const list = all, xs = list.map(f => f.who[k].shape?.middle?.[0] ?? (f.who[k].box[0] + f.who[k].box[2]) / 2), x = median(xs), most = (yes, no) => { const n = t => xs.filter(t).length / xs.length; return n(yes) >= 0.6 ? YES : n(no) >= 0.6 ? NO : UNSURE; }, basis = f.who[k].shape?.middle ? ['picture', 'game'] : ['game'], b = f.who[k].shape?.box || f.who[k].box, o = { basis, frame: f.i, numbers: { acrossThePicture: r2(x), height: r2(b[3] - b[1]) } }, w = `its middle is at ${Math.round(100 * x)}% of the width`;
    if (claim.at === 'left') return say(claim, most(x => x < 0.45, x => x > 0.5), w, o);
    if (claim.at === 'right') return say(claim, most(x => x > 0.55, x => x < 0.5), w, o);
    if (claim.at === 'middle') return say(claim, most(x => Math.abs(x - 0.5) <= 0.12, x => Math.abs(x - 0.5) >= 0.18), w, o);
    if (claim.at === 'close' || claim.at === 'far') { const hgt = f.who[k].box[3] - f.who[k].box[1], big = Math.max(hgt, f.who[k].box[2] - f.who[k].box[0]), y = claim.at === 'close' ? big >= 0.6 : big <= 0.35, n = claim.at === 'close' ? big <= 0.45 : big >= 0.5; return say(claim, y ? YES : n ? NO : UNSURE, `it takes ${Math.round(100 * big)}% of the picture`, o); }
    if (claim.at === 'waist') { const v = list.map(f => { const b = f.state?.c[k]?.b, w = f.view; if (!b?.head || !b.pelvis || !w) return null; const y = p => p && project(w, p)?.[1], top = y([b.head[0], b.head[1], b.head[2] + 0.17]), hip = y(b.pelvis), foot = y(b.lfoot), knee = y(b.lknee); return { top, hip, knee, foot }; }).filter(Boolean)[0]; if (!v) return say(claim, UNSURE, 'where the body ends in the picture was not read', o); const cut = !(v.knee < 1); return say(claim, cut && v.top > -0.05 && v.hip > 0.6 ? YES : v.foot < 1 || v.top < -0.15 ? NO : UNSURE, v.foot < 1 ? 'the feet are in the picture' : cut ? `the head begins at ${Math.round(100 * v.top)}% of the height and the hips are at ${Math.round(100 * v.hip)}%` : 'the knees are in the picture', o); }
    if (claim.at === 'in') return { ...present({ ...claim, kind: 'present' }), kind: 'where' };
    const mine = f.who[k].depth, rest = m.names.filter(n => n !== k && f.who[n]?.box).map(n => f.who[n].depth); if (!rest.length) return say(claim, UNSURE, 'nothing else of the cast is in the picture to compare with', o);
    const back = claim.at === 'background', y = back ? mine > Math.max(...rest) + 1 : mine < Math.min(...rest) - 0.5, n = back ? mine < Math.max(...rest) - 0.5 : mine > Math.min(...rest) + 1;
    return say(claim, y ? YES : n ? NO : UNSURE, `it is ${r2(mine)} m from the camera, the others ${rest.map(r2).join(', ')} m`, o);
  };

  const boxes = (r, a, b) => { const box = x => take.cast[x].min ? { corners: cornersOf(r.c[x], take.cast[x]), frame: frameOf(r.c[x]), min: take.cast[x].min, max: take.cast[x].max } : null; if (!r.c[a]?.p || !r.c[b]?.p) return null; const A = box(a), B = box(b); return A && B ? relationOf(A, B) : { distanceM: dist(r.c[a].p, r.c[b].p), axes: null }; };
  const relation = claim => {
    const { who: a, with: b, rel } = claim; if (!a || !b) return say(claim, UNSURE, claim.unsure || 'one of the two is not known');
    const near = r => boxes(r, a, b);
    // "at", "by" and "with" a thing is within reach of it, "next to" and "near" it is a step away at most.
    if (rel === 'near' || rel === 'at') { const [yes, no] = rel === 'at' && !isPed(b) ? [L.reachYes, L.reachNo] : m.fuller && [a, b].every(n => kindOf(n) === 'vehicle') ? [3, 6] : [m.fuller ? 1.6 : L.nearYes, L.nearNo]; return withPicture(holds(claim, r => r.c[a]?.in === b || r.c[b]?.in === a ? 99 : near(r)?.distanceM ?? null, v => v <= yes, v => v >= no, ' m', 'the gap between them is'), a, b); }
    // What the rays found beneath it says more than two boxes: a table's box can be higher than its top.
    if (rel === 'on' && seatedOn(a) === b) return withPicture(say(claim, YES, 'it sits on it', { basis: ['game'], frame: 0 }), a, b);
    if (rel === 'on') { const g = (take.probes || []).map(p => p.c[a]?.gap).filter(Boolean), over = g.filter(x => x.over === b); if (over.length && over.length >= 0.5 * g.length) { const up = median(over.map(x => x.least)); return withPicture(say(claim, up <= L.floatsM && up >= -0.08 ? YES : up >= 0.08 ? NO : UNSURE, up <= L.floatsM ? 'it rests on it' : `there are ${Math.round(100 * up)} cm of air between them`, { basis: ['game'], frame: 0, numbers: { gapM: r3(up) } }), a, b); } }
    if (rel === 'on') return withPicture(holds(claim, r => { const q = near(r)?.axes; return q ? (q.x.gap > 0.05 || q.y.gap > 0.05 ? 9 : q.z.side === 'top' ? Math.abs(q.z.gap) : 9) : null; }, v => v <= 0.06, v => v >= 0.1, ' m', 'the gap between its underside and the top is'), a, b);
    if (rel === 'under') return holds(claim, r => { const q = near(r)?.axes; return q ? (q.x.gap > 0 || q.y.gap > 0 ? 9 : q.z.side === 'bottom' ? 0 : 9) : null; }, v => v < 1, v => v >= 1, '', 'how far from being under it (0 is under)');
    if (rel === 'in') { if (kindOf(b) === 'vehicle' && isPed(a)) { const s = shareOfRows(r => r.c[a]?.in === b); if (claim.wheel && s >= 0.6) { const own = shareOfRows(r => Number.isInteger(r.c[a]?.seat) ? r.c[a].seat === -1 : null); return say(claim, own === null ? UNSURE : own >= 0.6 ? YES : NO, own === null ? 'which seat they have was not recorded' : own >= 0.6 ? 'they have the seat at the wheel' : 'they have another seat than the one at the wheel', { basis: ['game'], frame: 0 }); } return say(claim, s >= 0.6 ? YES : s <= 0.2 ? NO : UNSURE, `in it for ${Math.round(100 * s)}% of the clip`, { basis: ['game'], frame: 0 }); } const s = shareOfRows(r => near(r)?.inside); return say(claim, s >= 0.6 ? YES : NO, s >= 0.6 ? 'its box lies within' : 'its box does not lie within', { basis: ['game'], frame: 0 }); }
    if (rel === 'left' || rel === 'right') { const v = shots().map(f => { const x = n => f.who[n]?.shape?.middle?.[0] ?? (f.who[n]?.box ? (f.who[n].box[0] + f.who[n].box[2]) / 2 : null); return x(a) === null || x(b) === null ? null : x(b) - x(a); }).filter(x => x !== null); if (!v.length) return say(claim, UNSURE, 'they are not in the picture together'); const d = median(v) * (rel === 'left' ? 1 : -1); return say(claim, d > 0.03 ? YES : d < -0.03 ? NO : UNSURE, `their middles are ${Math.round(100 * Math.abs(d))}% of the width apart`, { basis: pictured(a) ? ['picture', 'game'] : ['game'], frame: best(a)?.i ?? 0, numbers: { apart: r2(d) } }); }
    // In front of or behind: as the picture has it, or as the other thing itself faces. Both mean something, so where they
    // differ neither is the answer; and what is far to the side is beside it, not before it.
    const r = run[Math.floor(run.length / 2)], s = rel === 'front' ? 1 : -1; if (!r.c[a]?.p || !r.c[b]?.p) return say(claim, UNSURE, 'one of the two is not there');
    const cam = viewOf(r.cam, m.w / m.h), A = toLocal(cam, r.c[a].p), B = toLocal(cam, r.c[b].p), depth = (B[1] - A[1]) * s, aside = Math.abs(A[0] - B[0]), c = take.cast[b], faces = Number.isFinite(c.faces) || !['object', 'effect'].includes(kindOf(b)), [l, wide, long] = fromFront(c, toLocal(frameOf(r.c[b]), r.c[a].p));
    const seen = depth > 0.4 && aside <= depth * 1.2 + 0.9 ? 1 : depth < -0.4 ? -1 : 0, own = !faces ? seen : l[1] * s > 0.6 * long && Math.abs(l[0]) <= wide + 0.7 * Math.max(0, Math.abs(l[1]) - long) + 0.4 ? 1 : l[1] * s < 0 ? -1 : 0;
    return withPicture(say(claim, (seen > 0 && own > 0) || (m.fuller && isPed(b) && own > 0 && seen === 0 && Math.abs(l[0]) < 0.5 && Math.abs(l[1]) < 2.5) ? YES : seen < 0 && own < 0 ? NO : UNSURE, `from the camera ${r2(Math.abs(depth))} m ${depth * s > 0 ? 'nearer' : 'farther'} and ${r2(aside)} m to the side${faces ? `; on the ${l[1] > 0 ? 'front' : 'back'} side of ${b}, ${r2(Math.abs(l[0]))} m to its side` : ''}${seen > 0 !== own > 0 ? ': the two do not agree' : ''}`, { basis: ['game'], frame: 0, numbers: { nearerM: r2(depth * s), frontM: r2(l[1]), asideM: r2(aside) } }), a, b);
  };

  const event = (claim, k, from, to, why, numbers) => { const r = say(claim, YES, why, { basis: ['game'], frame: at((from + to) / 2), span: [secs(from), secs(to)], numbers }); r.times = [from, to]; return r; };
  // Which way somebody went between two moments, and whether that is what the sentence says.
  const direction = (claim, k, [t0, t1], numbers) => {
    const { sense, with: to } = claim, S = t => stateAt(rows, t), no = (v, why) => ({ v, why }), a = S(t0), z = S(t1);
    const x = t => { const f = frames.reduce((p, q) => Math.abs(q.t - t) < Math.abs(p.t - t) ? q : p), w = f.who[k]; return w?.shape?.middle?.[0] ?? (w?.box ? (w.box[0] + w.box[2]) / 2 : null); };
    if (sense === 'left' || sense === 'right') { const q = frames.filter(f => f.t >= t0 - 60 && f.t <= t1 + 60 && f.who[k]?.box), g = q.length > 1 ? (x(q.at(-1).t) - x(q[0].t)) * (sense === 'right' ? 1 : -1) : null; if (g === null) return no(UNSURE, 'it is not in the picture long enough'); numbers.acrossThePicture = r2(g); return no(g >= 0.08 ? YES : g <= -0.04 ? NO : UNSURE, `it goes ${Math.round(100 * Math.abs(g))}% of the width to the ${(g > 0) === (sense === 'right') ? 'right' : 'left'}`); }
    if (sense === 'out') { const end = frames.at(-1).who[k], was = frames.filter(f => f.t <= t0 + 300).some(f => f.who[k]?.box); return no(!was ? UNSURE : !end?.box ? YES : NO, !was ? 'it was not in the picture before' : end?.box ? 'it is still in the picture at the end' : 'it is outside the picture at the end'); }
    if (sense === 'gone') { const g = dist(z.c[k].p, a.cam.pos) - dist(a.c[k].p, a.cam.pos); numbers.fartherM = r2(g); return no(g >= Math.max(0.6, 0.5 * dist(a.c[k].p, z.c[k].p)) ? YES : UNSURE, g >= 0.6 ? `${r2(g)} m farther from the camera` : 'away from what is not said, and it does not go away from the camera'); }
    const cam = claim.camera, there = r => cam ? a.cam.pos : r.c[to]?.p, far = r => cam ? dist(r.c[k].p, a.cam.pos) : boxes(r, k, to)?.distanceM ?? null; if (!cam && (!to || !there(a) || !there(z))) return no(UNSURE, 'where that is is not known');
    const what = cam ? 'the camera' : to, g0 = far(a), g1 = far(z), d0 = dist(a.c[k].p, there(a)), d1 = dist(z.c[k].p, there(a)); numbers.distanceFromM = r2(g0); numbers.distanceToM = r2(g1); const went = `it goes from ${r2(g0)} to ${r2(g1)} m from ${what}`;
    if (sense === 'past') {
      const p = a.c[k].p, q = z.c[k].p, len = Math.hypot(q[0] - p[0], q[1] - p[1]), w = there(S((t0 + t1) / 2)), u = ((w[0] - p[0]) * (q[0] - p[0]) + (w[1] - p[1]) * (q[1] - p[1])) / Math.max(1e-6, len * len), side = Math.abs((w[0] - p[0]) * (q[1] - p[1]) - (w[1] - p[1]) * (q[0] - p[0])) / Math.max(1e-6, len); numbers.passesAtM = r2(side);
      return no(u > 0.08 && u < 0.92 && side <= (isPed(k) ? 6 : 10) ? YES : u <= 0 || u >= 1 ? NO : UNSURE, u <= 0 || u >= 1 ? `it does not come past ${what}: ${went}` : `it passes ${what} at ${r2(side)} m`);
    }
    // Nearer at the end is not enough: most of the way has to lead there.
    const way = Math.max(0.6, 0.5 * dist(a.c[k].p, z.c[k].p));
    if (sense === 'towards') return no(d0 - d1 >= way ? YES : d0 - d1 <= -0.6 ? NO : UNSURE, went);
    // Up to somebody or something is within reach of it; to somebody is where one talks to them.
    if (sense === 'to' || sense === 'upto') { const [yes, not] = sense === 'upto' ? [!cam && isPed(to) ? 1 : L.reachYes, L.reachNo] : [!cam && isPed(to) ? L.toPersonYes : L.nearYes, L.nearNo]; return no(d0 - d1 >= 0.6 && g1 <= yes ? YES : d0 - d1 <= -0.6 || g1 >= not ? NO : UNSURE, went); }
    if (sense === 'away') return no(d1 - d0 >= way ? YES : d1 - d0 <= -0.6 ? NO : UNSURE, went);
    if (sense === 'from') return no(d1 - d0 >= 0.6 && g0 <= L.nearYes ? YES : d1 - d0 <= -0.6 || g0 >= L.nearNo ? NO : UNSURE, went);
    return no(UNSURE, 'this call has no measurement for that direction');
  };
  // Goes on to the end, or begins in the clip: only as far as the clip shows it.
  const lasting = (claim, s, v) => claim.lasts ? (s[1] < v.at(-1).t - 500 ? { v: NO, why: `it goes on only until ${secs(s[1])} s` } : s[0] > v[0].t + 500 ? { v: UNSURE, why: `it begins only at ${secs(s[0])} s` } : { v: YES, why: 'from the beginning to the end' }) : claim.starts ? (s[0] >= v[0].t + 300 ? { v: YES, why: `it begins at ${secs(s[0])} s` } : { v: UNSURE, why: 'it was going already when the clip began' }) : null;
  // Somebody drives when they sit at the wheel and the vehicle goes; that a car goes by somewhere is not their doing.
  const atTheWheel = claim => {
    const k = claim.who, sits = all.map(r => r.c[k]?.in).filter(Boolean), named = !claim.sense && claim.with, car = named || mostOften(sits.filter(x => typeof x === 'string'));
    if (named && kindOf(named) !== 'vehicle') return say(claim, UNSURE, `${named} is not a vehicle`);
    if (!sits.length || (named && !sits.includes(named))) return say(claim, NO, `${k} does not sit in ${named || 'any vehicle'} in this clip`, { basis: ['game'], frame: 0 });
    if (!car || !take.cast[car]) return say(claim, UNSURE, `the vehicle ${k} sits in is not one of the cast`);
    const r = does({ ...claim, who: car, with: claim.sense ? claim.with : null, by: null }); if (r.verdict !== YES) return r;
    const then = all.filter(x => x.t >= r.times[0] && x.t <= r.times[1]), inIt = then.filter(x => x.c[k]?.in === car), wheel = inIt.filter(x => x.c[k].seat === -1), o = { basis: ['game'], frame: r.frame, numbers: r.numbers };
    if (inIt.length < 0.8 * then.length) return say(claim, inIt.length > 0.3 * then.length ? UNSURE : NO, `${car} goes, but ${k} is not in it then`, o);
    if (!claim.ride && !inIt.some(x => Number.isInteger(x.c[k].seat))) return say(claim, UNSURE, `${k} is in it, but who sits at the wheel was not recorded`, o);
    if (!claim.ride && wheel.length < 0.8 * inIt.length) return say(claim, NO, `${k} is in it, but not at the wheel`, o);
    return { ...r, why: `${r.why}, with ${k} ${claim.ride ? 'in it' : 'at the wheel'}` };
  };
  const went = (claim, k, s, v, why, numbers) => {
    for (const q of [claim.sense && direction(claim, k, s, numbers), lasting(claim, s, v)]) if (q) { why += `; ${q.why}`; if (q.v !== YES) return say(claim, q.v, why, { basis: ['game'], frame: at(s[1]), numbers }); }
    return withPicture(event(claim, k, s[0], s[1], why, numbers), k);
  };
  const does = claim => {
    const k = claim.who, d = claim.does; if (!k || claim.unsure) return say(claim, UNSURE, claim.unsure || 'nobody of the cast fits');
    if (claim.eyes) { const r = does({ ...claim, eyes: false }); if (m.fuller && r.verdict === YES && r.numbers?.median < 25) return { ...r, why: `${r.why}; the eyes themselves are not measured` }; return r.verdict === YES ? { ...r, verdict: UNSURE, why: `${r.why}; the body is turned there, where the eyes look is not known` } : r; }
    // Three who hold hands: each with another, and none left over.
    if (claim.all) {
      const n = claim.all, tied = level => { const got = new Set([n[0]]); for (let go = true; go;) { go = false; for (const p of pairs) if (level.includes(p.r.verdict) && got.has(p.a) !== got.has(p.b)) { got.add(p.a); got.add(p.b); go = true; } } return n.filter(x => !got.has(x)); }, pairs = n.flatMap((a, i) => n.slice(i + 1).map(b => ({ a, b, r: does({ ...claim, all: null, who: a, with: b }) })));
      const left = tied([YES]), out = tied([YES, UNSURE]), worst = pairs.filter(p => out.includes(p.a) || out.includes(p.b)).sort((a, b) => a.r.numbers?.median - b.r.numbers?.median)[0]; if (!left.length) return pairs.find(p => p.r.verdict === YES).r;
      return say(claim, out.length ? NO : UNSURE, out.length ? `${out.join(' and ')} does not: ${worst?.r.why || ''}` : `not sure of ${left.join(' and ')}`, { basis: ['game'], frame: 0 });
    }
    if (isPed(k) && ['drives', 'driveoff'].includes(d) && !single) return atTheWheel(claim);
    if (claim.by && !single) { const r = does({ ...claim, by: null }), n = all.filter(x => take.cast[k] && x.c[claim.by]?.in === k && x.c[claim.by].seat === -1).length; return r.verdict === YES && !n ? say(claim, UNSURE, `${r.why}, but that ${claim.by} drives it is not known`, { basis: r.basis, frame: r.frame }) : r; }
    if ((claim.lasts || claim.starts) && !['walks', 'runs', 'drives', 'moves', 'stands', 'sits', 'lies', 'kneels', 'crouches', 'faces', 'holds', 'burns', 'holdhands'].includes(d)) return say(claim, UNSURE, 'how long it goes on is not judged for that');
    if (!run.some(r => r.c[k]?.p)) return say(claim, NO, 'it does not exist', { basis: ['game'], frame: 0 });
    const b = r => r.c[k]?.b || {}, other = r => r.c[claim.with]?.b || {}, bone = (r, n) => b(r)[n], pair = (r, x, y) => bone(r, x) && other(r)[y] ? dist(bone(r, x), other(r)[y]) : null;
    if (claim.event && single) return say(claim, UNSURE, 'one picture cannot show something happening: record a clip');
    const moved = () => { const f = frames.filter(f => f.who[k]?.shape?.middle), a = f[0]?.who[k].shape, z = f.at(-1)?.who[k].shape; return f.length > 1 ? Math.max(dist(a.middle, z.middle), Math.abs(Math.log(z.share / a.share)) / 6) : null; };
    if (d === 'enter' || d === 'exit') {
      const into = claim.with; if (into && kindOf(into) !== 'vehicle') return say(claim, UNSURE, `${into} is not a vehicle: going into that is not measured`);
      if (claim.onto && !['motorcycle', 'bicycle', 'boat'].includes(take.cast[into]?.type)) return say(claim, UNSURE, 'climbing onto something that one sits in is not measured');
      const sits = r => { const v = r.c[k]?.in; return into && kindOf(into) === 'vehicle' ? v === into : !!v; }, s = run.map(sits), i = d === 'enter' ? s.findIndex((x, j) => x && j && !s[j - 1]) : s.findIndex((x, j) => !x && j && s[j - 1]);
      if (i < 0) return { notShown: s[0] === (d === 'enter'), ...say(claim, NO, d === 'enter' ? (s[0] ? 'it is already inside when the clip begins' : 'it never gets inside in this clip') : (s[0] ? 'it is still inside when the clip ends' : 'it is already outside when the clip begins'), { basis: ['game'], frame: s[0] === (d === 'enter') ? 0 : frames.length - 1 }) };
      let from = run[i].t; for (let j = i; j >= 0 && (run[j].c[k].entering || j === i); j--) from = run[j].t;
      // "Sits" ends when somebody begins to climb out; they are out when they no longer are where the vehicle is.
      let out = i; if (d === 'exit') { const v = run[i - 1].c[k].in, at0 = r => r.c[v]?.p && r.c[k]?.p ? dist(r.c[v].p, r.c[k].p) : null; from = run[i].t; while (out < run.length - 1 && at0(run[out]) !== null && at0(run[out]) < 0.3) out++; if (at0(run[out]) !== null && at0(run[out]) < 0.3) return say(claim, UNSURE, 'it begins to get out, but is still in the vehicle\'s place when the clip ends', { basis: ['game'], frame: frames.length - 1 }); }
      const before = (run[i].t - run[0].t) / 1000, r = event(claim, k, from, run[out].t, `${d === 'enter' ? 'outside' : 'inside'} for the first ${r2(before)} s, then ${d === 'enter' ? 'in the seat' : 'out'}`, { changeAtS: r2(before) });
      if (before < 0.4) return { ...r, notShown: true, verdict: NO, why: `the clip begins too late: only ${r2(before)} s before it is ${d === 'enter' ? 'inside' : 'out'}` };
      return withPicture({ ...r, frame: at(d === 'enter' ? from : run[out].t + 300) }, k);
    }
    if (d === 'spins') { // how far round it goes, counted on from reading to reading
      let sum = 0, lo = 0, hi = 0, from = null; const h = run.filter(r => r.c[k]?.r); if (h.length < 4) return say(claim, UNSURE, 'too short to measure how it turns');
      for (let i = 1; i < h.length; i++) { sum += ((h[i].c[k].r[2] - h[i - 1].c[k].r[2] + 540) % 360 + 360) % 360 - 180; lo = Math.min(lo, sum); hi = Math.max(hi, sum); if (from === null && hi - lo > 15) from = h[i].t; }
      const deg = Math.round(hi - lo), numbers = { turnedDeg: deg }; return deg >= 130 ? withPicture(event(claim, k, from, h.at(-1).t, `it turns by ${deg} degrees`, numbers), k) : say(claim, deg <= 60 ? NO : UNSURE, `it turns by ${deg} degrees in this clip`, { basis: ['game'], frame: frames.length - 1, numbers });
    }
    if (['driveoff', 'drives', 'moves', 'walks', 'runs', 'stops', 'flies', 'still'].includes(d)) {
      const v = speeds(k); if (v.length < 4 && !(single && d === 'still')) return say(claim, UNSURE, 'too short to measure movement');
      const top = Math.max(...v.map(x => x.v)), way = Math.max(...v.map(x => dist(x.p, v[0].p))), onFoot = r => !r.c[k].in, numbers = { topSpeedMs: r2(top), wayM: r2(way) };
      // One that goes somewhere in between is seen, however short: "never moves" is not shown then.
      if (d === 'still') return withPicture(say(claim, top < 0.35 ? YES : top > 0.8 ? NO : UNSURE, `its fastest moment is ${r2(top)} m/s`, { basis: ['game'], frame: 0, numbers }), k);
      const stretch = (lo, hi) => { let a = -1, bestS = null; for (let i = 0; i <= v.length; i++) { const on = i < v.length && v[i].v >= lo && v[i].v <= hi && (!isPed(k) || onFoot(run[i])); if (on && a < 0) a = i; if (!on && a >= 0) { if (!bestS || v[i - 1].t - v[a].t > bestS[1] - bestS[0]) bestS = [v[a].t, v[i - 1].t, dist(v[a].p, v[i - 1].p)]; a = -1; } } return bestS; };
      if (d === 'stops') { const [go, rest] = isPed(k) ? [0.6, 0.25] : [2, 0.4], i = v.findIndex(x => x.v > go), j = i < 0 ? -1 : v.findIndex((x, q) => q > i && x.v < rest); return j < 0 ? { notShown: i < 0 || v[0].v < rest, ...say(claim, i < 0 && top > rest ? UNSURE : NO, i < 0 ? (top > rest ? `it goes no faster than ${r2(top)} m/s` : 'it never moves in this clip') : 'it is still moving when the clip ends', { basis: ['game'], frame: frames.length - 1, numbers }) } : withPicture(event(claim, k, Math.max(v[i].t, v[j].t - 600), v[j].t, `from ${r2(top)} m/s to a standstill`, numbers), k); }
      if (d === 'driveoff') {
        const go = v.findIndex(x => x.v > 1); if (go < 0 || way < 2.5) return say(claim, NO, `it moves ${r2(way)} m in this clip`, { basis: ['game'], frame: frames.length - 1, numbers });
        if (v[0].v > 1.5 && !v.some((x, i) => i < v.length / 2 && x.v < 0.5)) return { notShown: true, ...say(claim, NO, 'it is already driving when the clip begins', { basis: ['game'], frame: 0, numbers }) };
        const from = v.findLast((x, i) => i <= Math.max(go, v.findIndex(x => x.v > 3)) && x.v < 0.6)?.t ?? v[go].t; leaves[k] = from; const r = event(claim, k, from, v.at(-1).t, `it sets off and is ${r2(way)} m away at the end`, numbers), q = moved(); r.frame = at(Math.min(T1, from + 700));
        if (q !== null) r.numbers.movedInPicture = r2(q); return withPicture(r, k);
      }
      if (d === 'drives' || d === 'moves') { const s = stretch(isPed(k) ? 0.4 : 1, 1e9); if (!s || way < (isPed(k) ? 0.8 : 2)) return say(claim, NO, `it moves ${r2(way)} m in this clip`, { basis: ['game'], frame: 0, numbers }); leaves[k] = s[0] + 0.7 * (s[1] - s[0]); return went(claim, k, s, v, `${r2(way)} m, up to ${r2(top)} m/s`, numbers); }
      if (d === 'flies') { const g = (take.probes || []).map(p => p.c[k]?.gap?.least).filter(Number.isFinite); return g.length && Math.max(...g) > 3 ? withPicture(event(claim, k, v[0].t, v.at(-1).t, `${r2(Math.max(...g))} m above the ground`, numbers), k) : say(claim, g.length ? NO : UNSURE, g.length ? 'it stays near the ground' : 'its height is not known', { basis: ['game'], frame: 0, numbers }); }
      const [lo, hi, no] = d === 'walks' ? [0.45, 2.5, 'walk'] : [2.5, 12, 'run'], s = stretch(lo, hi);
      if (!s || s[1] - s[0] < 500 || s[2] < (d === 'walks' ? 0.7 : 1.5)) return { some: s ? 1 : 0, ...say(claim, NO, top < 0.4 ? 'it stands still' : `it moves at ${r2(top)} m/s: that is no ${no}`, { basis: ['game'], frame: 0, numbers }) };
      return went(claim, k, s, v, `${r2(s[2])} m at up to ${r2(top)} m/s`, numbers);
    }
    if (d === 'faces') {
      const h = r => r.c[k].r[2], pos = r => r.c[k].p;
      if (claim.to === 'camera' || claim.to === 'away') { const s = claim.to === 'camera' ? 0 : 180; return withPicture(holds(claim, r => turn(h(r) + s, headingTo(pos(r), r.cam.pos)), v => v <= L.faceYes, v => v >= L.faceNo, ' degrees', 'it is turned from that by'), k); }
      if (claim.to === 'side') return withPicture(holds(claim, r => Math.abs(turn(h(r), headingTo(pos(r), r.cam.pos)) - 90), v => v <= 30, v => v >= 45, ' degrees', 'it is off a view from the side by'), k);
      if (claim.to) { const s = claim.to === 'left' ? 90 : -90; return withPicture(holds(claim, r => turn(h(r), r.cam.rot[2] + s), v => v <= 50, v => v >= 75, ' degrees', 'it is turned from that by'), k); }
      if (!claim.with) return say(claim, UNSURE, 'what it faces is not known');
      // Back to back: each looks away from the other, and they stand close.
      if (claim.back) return withPicture(holds(claim, r => { const o = r.c[claim.with]; return o?.p ? Math.max(turn(h(r), headingTo(o.p, pos(r))), turn(o.r[2], headingTo(pos(r), o.p))) : null; }, v => v <= 40, v => v >= 60, ' degrees', 'they are turned from that by'), k, claim.with);
      return withPicture(holds(claim, r => r.c[claim.with]?.p ? Math.max(turn(h(r), headingTo(pos(r), r.c[claim.with].p)), claim.mutual ? turn(r.c[claim.with].r[2], headingTo(r.c[claim.with].p, pos(r))) : 0) : null, v => v <= L.towardsYes, v => v >= L.towardsNo, ' degrees', 'it is turned from that by'), k, claim.with);
    }
    if (d === 'burns') {
      const says = shareOfRows(r => r.c[k].fire === undefined ? null : !!r.c[k].fire), list = frames.filter(f => f.who[k]?.within); let hot = 0, f0 = null;
      for (const f of list) { const p = m.pic(f.file); let n = 0, all = 0; for (let i = 0; i < f.who[k].within.length; i++) if (f.who[k].within[i]) { all++; const j = i * p.channels; if (p.px[j] > 200 && p.px[j + 1] > 90 && p.px[j] - p.px[j + 2] > 70) n++; } if (all && n / all > hot) { hot = n / all; f0 = f; } }
      const o = { basis: ['picture', 'game'], frame: f0?.i ?? 0, numbers: { flameColoured: r3(hot), gameSaysBurning: says === null ? null : says > 0.3 } };
      return says > 0.3 && hot > 0.004 ? say(claim, YES, 'the game has it on fire and the picture shows flames there', o) : !(says > 0.3) && hot < 0.004 ? say(claim, NO, 'no fire on it, and none in the picture', o) : say(claim, says > 0.3 ? UNSURE : NO, says > 0.3 ? 'the game has it on fire, but no flames show in the picture' : 'the game has no fire on it', o);
    }
    if (!isPed(k)) return d === 'stands' ? withPicture(say(claim, Math.max(...speeds(k).map(x => x.v), 0) < 0.35 ? YES : NO, 'it does not move', { basis: ['game'], frame: 0 }), k) : say(claim, UNSURE, 'not a person');
    // In the hands, not beside them: what stands on something is held by that.
    if (d === 'holds') {
      const o = claim.with; if (!o || isPed(o)) return say(claim, UNSURE, 'what it holds is not known, or is a person'); const g = (take.probes || []).map(p => p.c[o]?.gap).filter(x => Number.isFinite(x?.least)), air = median(g.map(x => x.least));
      if (g.length && air <= L.floatsM) return withPicture(say(claim, NO, `${o} stands on ${g.find(x => x.over)?.over || 'the ground'}`, { basis: ['game'], frame: 0, numbers: { airUnderItM: r3(air) } }), k, o);
      if (!g.length) return say(claim, UNSURE, `whether ${o} stands on something is not known`);
      return withPicture(holds(claim, r => { const e = r.c[o]; if (!e?.p) return null; const f = frameOf(e), g = n => { const q = bone(r, n); if (!q) return 9; const l = toLocal(f, q), c = take.cast[o]; return Math.hypot(...l.map((v, i) => Math.max(0, c.min[i] - v, v - c.max[i]))); }; return Math.min(g('lhand'), g('rhand')); }, v => v <= 0.12, v => v >= 0.22, ' m', 'from the nearest hand to it'), k, o);
    }
    if (!run.some(r => bone(r, 'head') && bone(r, 'pelvis'))) return say(claim, UNSURE, 'its bones could not be read, so its pose is not known');
    if (claim.with && !claim.unsure || claim.mutual) {
      if (!run.some(r => other(r).head)) return say(claim, UNSURE, 'the bones of the other could not be read');
      const HANDS = ['lhand', 'rhand'], ALL = ['head', 'neck', 'chest', 'pelvis', 'lhand', 'rhand', 'lelbow', 'relbow', 'lknee', 'rknee', 'lfoot', 'rfoot'], least = (r, A, B) => Math.min(...A.flatMap(x => B.map(y => pair(r, x, y) ?? 9)));
      // Shaking hands is over in a second or two: the longest time they are together counts, not most of the clip.
      if (d === 'holdhands' && claim.moment && !single) {
        const v = run.map(r => least(r, HANDS, HANDS)); let a = -1, long = [0, 0], low = Infinity; v.forEach((x, i) => { if (x !== null && x < low) low = x; const on = x !== null && x <= L.handsYes; if (on && a < 0) a = i; if (on && run[i].t - run[a].t > long[1] - long[0]) long = [run[a].t, run[i].t]; if (!on) a = -1; });
        if (!Number.isFinite(low)) return say(claim, UNSURE, 'the game gave no hands to measure'); const ms = long[1] - long[0], numbers = { nearestM: r3(low), togetherMs: Math.round(ms) };
        return ms >= 400 ? withPicture({ ...event(claim, k, long[0], long[1], `their hands are together for ${r2(ms / 1000)} s`, numbers), frame: at((long[0] + long[1]) / 2) }, k, claim.with) : say(claim, low >= L.handsNo ? NO : UNSURE, low >= L.handsNo ? `their hands never come nearer than ${Math.round(100 * low)} cm` : 'their hands only pass each other', { basis: ['game'], frame: 0, numbers });
      }
      if (d === 'holdhands') return withPicture(holds(claim, r => least(r, HANDS, HANDS), v => v <= L.handsYes, v => v >= L.handsNo, ' m', 'between their nearest hands'), k, claim.with);
      if (d === 'hugs') return withPicture(holds(claim, r => { const c = pair(r, 'chest', 'chest'), arm = Math.min(least(r, HANDS, ['chest', 'neck', 'pelvis']), Math.min(...HANDS.flatMap(x => ['chest', 'neck', 'pelvis'].map(y => other(r)[x] && bone(r, y) ? dist(other(r)[x], bone(r, y)) : 9)))); return c === null ? null : arm > 0.45 ? Math.max(c, 0.7) : c; }, v => v <= L.hugYes, v => v >= L.hugNo, ' m', 'between their chests'), k, claim.with);
      if (d === 'kisses') return withPicture(holds(claim, r => pair(r, 'head', 'head'), v => v <= L.kissYes, v => v >= L.kissNo, ' m', 'between their heads'), k, claim.with);
      if (d === 'touches') return withPicture(holds(claim, r => least(r, ALL, ALL), v => v <= L.touchYes, v => v >= L.touchNo, ' m', 'between their nearest limbs'), k, claim.with);
    }
    const pose = r => { if (r.c[k].in && d === 'stands') return 'sits'; const h = bone(r, 'head'), p = bone(r, 'pelvis'), kn = ['lknee', 'rknee'].map(n => bone(r, n)).filter(Boolean), ft = ['lfoot', 'rfoot'].map(n => bone(r, n)).filter(Boolean); if (!h || !p || !ft.length) return null; const foot = Math.min(...ft.map(x => x[2])), knee = kn.length ? Math.max(...kn.map(x => x[2])) : foot + 0.4, lowKnee = kn.length ? Math.min(...kn.map(x => x[2])) : knee, up = h[2] - p[2], tall = h[2] - foot, seat = p[2] - foot; if (up < 0.33) return tall < 0.75 ? 'lies' : 'bends'; if (seat > 0.72 && p[2] - knee > 0.25) return 'stands'; if (tall < 1.05 && seat < 0.3 && kn.length && ft.length && Math.max(...kn.map((x, i) => Math.hypot(x[0] - p[0], x[1] - p[1]))) > 0.3 && !kn.some((x, i) => ft[i] && x[2] - ft[i][2] < 0.02 && Math.hypot(ft[i][0] - p[0], ft[i][1] - p[1]) < 0.3)) return 'sits'; if (lowKnee - foot < 0.16 && seat < 0.8) return 'kneels'; if (p[2] - knee < 0.2 && seat > 0.3) return r.c[k].in || seat < 0.72 ? (p[2] < knee - 0.02 || seat < 0.36 ? 'crouches' : 'sits') : 'stands'; return seat < 0.35 ? 'crouches' : 'half up'; };
    // Who gives up holds the hands at the shoulders, the elbows bent: up is above the chest and the elbows.
    if (d === 'handsup' && !claim.above) return withPicture(holds(claim, r => ['l', 'r'].every(x => bone(r, x + 'hand')) && bone(r, 'chest') ? Math.min(...['l', 'r'].map(x => bone(r, x + 'hand')[2] - Math.max(bone(r, 'chest')[2], bone(r, x + 'elbow')?.[2] ?? -1e9))) : null, v => v >= 0.05, v => v <= -0.1, ' m', 'the lower hand above chest and elbow'), k);
    if (d === 'handsup') return withPicture(holds(claim, r => bone(r, 'head') && bone(r, 'lhand') && bone(r, 'rhand') ? Math.min(bone(r, 'lhand')[2], bone(r, 'rhand')[2]) - bone(r, 'head')[2] : null, v => v >= 0, v => v <= -0.12, ' m', 'the lower hand above the head'), k);
    if (d === 'falls') { const v = run.map(pose), i = v.findIndex((x, j) => x === 'lies' && v.slice(0, j).includes('stands')); return i < 0 ? say(claim, NO, v[0] === 'lies' ? 'it lies already when the clip begins' : 'it does not go down', { basis: ['game'], frame: 0 }) : withPicture(event(claim, k, run[Math.max(0, i - 15)].t, run[i].t, 'upright, then lying'), k); }
    if (['stands', 'sits', 'lies', 'kneels', 'crouches'].includes(d)) { const v = run.map(pose).filter(Boolean), s = v.filter(x => x === d || (d === 'sits' && x === 'crouches' && run[0].c[k].in)).length / Math.max(1, v.length), is = mostOften(v), near = { sits: ['crouches', 'half up', 'kneels'], crouches: ['sits', 'half up', 'kneels'], kneels: ['crouches', 'half up'], stands: ['bends'], lies: [] }[d]; return !v.length ? say(claim, UNSURE, 'its pose could not be read') : withPicture({ some: s, ...say(claim, s >= need ? YES : near.includes(is) ? UNSURE : s <= 0.3 ? NO : UNSURE, `its bones say: ${is}`, { basis: ['game'], frame: 0, numbers: { shareOfClip: r2(s) } }) }, k); }
    return say(claim, UNSURE, 'this call has no measurement for that');
  };

  const world = claim => {
    const w = take.world || {}, f = m.pic(frames[Math.floor(frames.length / 2)].file), t = px.tonesIn(f), o = { basis: ['game', 'picture'], frame: Math.floor(frames.length / 2), numbers: { hour: w.hour, medianLight: t.median, weather: w.weather, inside: w.inside } }, H = w.hour + (w.minute || 0) / 60, clock = `${String(w.hour).padStart(2, '0')}:${String(w.minute || 0).padStart(2, '0')}`;
    // Looked at by the hour in the game: the sun is low from 17:00, gone by 18:15, and back at 6:30.
    if (['night', 'day', 'dusk'].includes(claim.is)) { if (!Number.isFinite(H)) return say(claim, UNSURE, 'the time is not known'); const is = H >= 19.25 || H < 5.3 ? 'night' : H < 6.75 || H >= 18 ? 'dusk' : 'day', ok = is === claim.is, light = claim.is === 'night' ? t.median < 95 : claim.is === 'day' ? t.p95 > 90 : true; return say(claim, ok && (light || w.inside) ? YES : ok ? UNSURE : NO, `it is ${String(w.hour).padStart(2, '0')}:${String(w.minute || 0).padStart(2, '0')} in the game${ok && !light ? ', but the picture does not look it' : ''}`, o); }
    if (claim.is === 'rain') return say(claim, !w.weather ? UNSURE : /rain|thunder|drizzle|shower/i.test(w.weather) ? YES : /storm|hurricane/i.test(w.weather) ? UNSURE : NO, `the weather is ${w.weather || 'not known'}`, { ...o, basis: ['game'] });
    if (claim.is === 'storm') { const name = w.weather || ''; return say(claim, /thunder|hurricane|storm/i.test(name) ? YES : !name || /rain|overcast|shower|drizzle/i.test(name) ? UNSURE : NO, `the weather is ${name || 'not known'}`, { ...o, basis: ['game'] }); }
    if (claim.is === 'cloudy' || claim.is === 'clear sky') { const name = w.weather || '', clouds = /(^|_)(CLOUDS|OVERCAST|OVERCASTDARK|RAIN|DRIZZLE|THUNDER|THUNDERSTORM|SHOWER|HURRICANE)$/i.test(name), blue = /(^|_)(SUNNY|HIGHPRESSURE|CLEAR)$/i.test(name); return say(claim, w.inside || clouds === blue ? UNSURE : (claim.is === 'cloudy') === clouds ? YES : NO, `the weather is ${name || 'not known'}`, { ...o, basis: ['game'] }); }
    if (claim.is === 'sunny') { const day = H >= 6.75 && H < 18, sun = /SUNNY/i.test(w.weather || ''); return say(claim, !w.weather || !Number.isFinite(H) || w.inside !== false ? UNSURE : sun && day ? YES : !day || !/CLEAR/i.test(w.weather) ? NO : UNSURE, `the weather is ${w.weather || 'not known'}, at ${clock}`, { ...o, basis: ['game'] }); }
    // An hour is called by several names, so each has hours that are certainly its own and hours that are certainly not.
    const HOURS = { midnight: [23.5, 0.5, 22.5, 1.5], morning: [6, 11.5, 4, 12], 'early morning': [5.5, 8.5, 4.5, 10], noon: [11.5, 12.75, 11, 13.5], afternoon: [12.5, 17.5, 12, 19], evening: [17, 22, 16.5, 24], sunset: [17, 18.75, 16.25, 20], sunrise: [5.3, 7.5, 4.5, 8.5] }[claim.is];
    if (HOURS) { const within = (a, b) => a <= b ? H >= a && H <= b : H >= a || H <= b; return say(claim, !Number.isFinite(H) ? UNSURE : within(HOURS[0], HOURS[1]) ? YES : within(HOURS[2], HOURS[3]) ? UNSURE : NO, `it is ${clock} in the game`, { ...o, basis: ['game'] }); }
    // What kind of place it is: the game's own list of its venues says what is there.
    if (claim.venue && (m.fuller || claim.is === 'at place')) {
      const near = (w.venues || []).filter(v => v.distanceM <= 45), fits = near.find(v => PLACES[claim.venue]?.test(v.kind)), inside = claim.is === 'inside';
      if (inside && w.inside === false) return say(claim, NO, 'the camera is outside', { ...o, basis: ['game'] });
      return fits && (!inside || w.inside) ? say(claim, YES, `${fits.name}, a ${fits.kind}, is ${inside ? 'where the camera is' : `${Math.round(fits.distanceM)} m away`}`, { ...o, basis: ['game'] }) : say(claim, UNSURE, near.length ? `the game knows no ${claim.venue} here, but ${near.slice(0, 2).map(v => `${v.name}, a ${v.kind}`).join(', and ')}` : 'the game names no such place here', { ...o, basis: ['game'] });
    }
    return say(claim, typeof w.inside !== 'boolean' ? UNSURE : w.inside === (claim.is === 'inside') ? YES : NO, w.inside ? 'the camera is in an interior' : 'the camera is outside', { ...o, basis: ['game'] });
  };
  // The game says of a point whether it is on a road. Of what else the ground is made it gives a number without a name.
  const ground = claim => {
    const on = (take.probes || []).map(p => p.c[claim.who]?.road).filter(x => typeof x === 'boolean'), yes = on.filter(Boolean).length / Math.max(1, on.length);
    if (claim.is === 'floor' && take.world?.inside === true) { const r = grounded(claim); return { ...r, why: `${r.why}, and it is indoors` }; }
    const under = groundOf((take.probes || []).map(p => p.c[claim.who]?.on).find(Boolean)), want = GROUND[claim.is];
    // A street has its verges, a beach its grass and a park its paths: there the eye tells where it is.
    const loose = { street: ['grass'], road: ['grass'], sidewalk: ['grass'], pavement: ['grass'], beach: ['grass'], park: ['paved', 'sand'] }[claim.is];
    if (loose?.includes(under)) return say(claim, UNSURE, `it stands on ${under === 'paved' ? 'a paved ground' : under}`, { basis: ['game'], frame: 0 });
    if (under && want && under !== want) return say(claim, NO, `it stands on ${under === 'paved' ? 'a paved ground' : under}`, { basis: ['game'], frame: 0 });
    if (under && want === under && want !== 'paved') return say(claim, YES, `it stands on ${under}`, { basis: ['game'], frame: 0 });
    if (!['road', 'street'].includes(claim.is)) return say(claim, UNSURE, `that what is under it is ${claim.is} is not known: the game gives a number for the ground, without a name`);
    return say(claim, on.length && yes >= 0.9 ? YES : UNSURE, !on.length ? 'whether that is a road was not recorded' : yes >= 0.9 ? 'the game has it on a road' : 'the game does not have it on a road', { basis: ['game'], frame: 0 });
  };
  const count = claim => {
    const there = claim.whoAll.filter(k => frames.some(f => f.who[k]?.drawn || (!pictured(k) && f.who[k]?.box && f.who[k].vis))).length, others = Math.max(0, ...(take.probes || []).map(p => (p.others || []).filter(o => o.kind === claim.want?.kind && o.seen).length)), n = claim.n || 2, how = claim.n ? claim.how || '=' : '>=';
    // Others are seen by a ray to their middle only: the true number lies between those of the cast and all together.
    const test = { '=': x => x === n, '<': x => x < n, '>': x => x > n, '>=': x => x >= n, '<=': x => x <= n }[how], range = Array.from({ length: others + 1 }, (_, i) => test(there + i));
    return say(claim, range.every(Boolean) ? YES : range.some(Boolean) && others ? UNSURE : NO, `${there} of the cast${others ? ` and up to ${others} others` : ''} in the picture`, { basis: claim.whoAll.some(pictured) ? ['picture', 'game'] : ['game'], frame: 0, numbers: { cast: there, others } });
  };
  const alone = claim => {
    if (!take.probes?.length) return say(claim, UNSURE, 'not looked for');
    let worst = null; for (const p of take.probes) { const n = (p.others || []).filter(o => o.kind === claim.what && o.seen); if (n.length && (!worst || n.length > worst.n.length)) worst = { n, t: p.t }; }
    // Others of the cast are somebody too, unless they are the ones this is said of.
    const more = m.names.filter(n => kindOf(n) === claim.what && !take.cast[n].animal && !(claim.but || m.names).includes(n) && (seenIn(n).length || (!pictured(n) && frames.some(f => f.who[n]?.box && f.who[n].vis && !(f.who[n].points?.blocked >= 0.5)))));
    if (more.length) return say(claim, NO, `${more.join(' and ')} of the cast is in the picture too`, { basis: more.some(pictured) ? ['picture', 'game'] : ['game'], frame: best(more[0])?.i ?? 0 });
    return worst ? say(claim, NO, `${worst.n.length} other${worst.n.length > 1 ? 's' : ''} in the picture, the nearest ${r2(Math.min(...worst.n.map(o => o.distanceM)))} m away`, { basis: ['game'], frame: at(worst.t) }) : say(claim, YES, 'the game has nobody else in the picture', { basis: ['game'], frame: 0 });
  };
  const order = claim => {
    const [a, b] = [claim.a, claim.b].map(id => results.find(r => r.id === id)); if (!a || !b) return say(claim, UNSURE, 'one of the two was not judged');
    if (a.verdict !== YES || b.verdict !== YES) return say(claim, a.verdict === NO || b.verdict === NO ? NO : UNSURE, 'not both of them happen in this clip', { basis: ['game'], frame: 0 });
    const [s, e] = a.times, [s2, e2] = b.times, numbers = { firstS: [secs(s), secs(e)], secondS: [secs(s2), secs(e2)] };
    if (claim.kind === 'together') { const both = Math.min(e, e2) - Math.max(s, s2); return say(claim, both > 300 ? YES : NO, both > 300 ? `both at once for ${r2(both / 1000)} s` : 'one after the other', { basis: ['game'], frame: at(Math.max(s, s2)), numbers }); }
    // "A and B" without a word of time: only the wrong way round is doubtful, and doubtful is all it is.
    if (claim.loose) return say(claim, s < s2 + 300 ? YES : UNSURE, s < s2 + 300 ? (e <= s2 + 600 ? 'in that order' : 'at the same time') : 'the other way round; the sentence does not say which comes first', { basis: ['game'], frame: at(s2), numbers });
    return say(claim, s < s2 && e <= s2 + 600 ? YES : s >= s2 ? NO : UNSURE, s < s2 ? (e <= s2 + 600 ? 'in that order' : 'the second begins while the first goes on') : 'the other way round', { basis: ['game'], frame: at(s2), numbers });
  };
  // Holds for some two of them, whichever.
  const some = claim => { const r = claim.of.flatMap(a => claim.of.filter(b => b !== a).map(b => relation({ ...claim, kind: 'relation', who: a, with: b }))); return r.find(x => x.verdict === YES) || r.find(x => x.verdict === UNSURE) || say(claim, NO, `for no two of them (${r.map(x => x.why)[0]})`, { basis: ['game'], frame: 0 }); };
  const setting = claim => { const on = (take.probes || []).flatMap(p => Object.values(p.c)).map(c => c.road).filter(x => typeof x === 'boolean'); const others = Math.max(0, ...(take.probes || []).map(p => (p.others || []).filter(o => o.seen).length)); return claim.quiet && others > 4 ? say(claim, NO, `there are ${others} others in the picture: it is not quiet`, { basis: ['game'], frame: 0, numbers: { others } }) : on.some(Boolean) ? say(claim, YES, 'the game has a road there', { basis: ['game'], frame: 0 }) : say(claim, UNSURE, on.length ? 'the game has none of the cast on a road' : 'whether that is a road was not recorded', { frame: 0 }); };
  // One on the other: from the lowest up, each stands on the one before it.
  const stack = claim => {
    const r = all[0], box = q => { const p = obbCorners(frameOf(r.c[q]), take.cast[q].min, take.cast[q].max); return { z: [Math.min(...p.map(x => x[2])), Math.max(...p.map(x => x[2]))], at: r.c[q].p, wide: Math.min(...[0, 1].map(i => Math.max(...p.map(x => x[i])) - Math.min(...p.map(x => x[i])))) }; };
    if (claim.all.some(q => !take.cast[q].min || !r.c[q]?.p)) return say(claim, UNSURE, 'where they all stand could not be read'); const list = claim.all.map(box).sort((a, b) => a.z[0] - b.z[0]), gaps = list.slice(1).map((b, i) => ({ up: b.z[0] - list[i].z[1], aside: Math.hypot(b.at[0] - list[i].at[0], b.at[1] - list[i].at[1]) / list[i].wide })), up = Math.max(...gaps.map(g => Math.abs(g.up))), aside = Math.max(...gaps.map(g => g.aside)), o = { basis: ['game'], frame: 0, numbers: { largestGapM: r2(up), asideShare: r2(aside) } };
    return withPicture(say(claim, up < 0.06 && aside < 0.5 ? YES : up > 0.15 || aside > 0.75 ? NO : UNSURE, up < 0.06 && aside < 0.5 ? 'each stands on the one below it' : 'not each of them stands on another', o), ...claim.all);
  };
  const extra = more({ m, say, YES, NO, UNSURE, withPicture, all, run: null, single, at, isPed, viewOf, project, headingTo, turn, best, T0, T1, speeds, now: () => run });
  // What is certainly not so needs no eye. That the lights flash or a roof is off, the picture has to show as well.
  const off = claim => { const x = take.extra?.[claim.who] || {}; return claim.car === 'siren' && x.siren === false ? 'its warning lights are off' : claim.car === 'roof' && x.roof === 'up' ? 'its roof is up' : null; };
  const eye = claim => off(claim) ? say(claim, NO, off(claim), { basis: ['game'], frame: 0 }) : claim.car === 'tyre' && typeof take.extra?.[claim.who]?.burst === 'boolean' ? say(claim, take.extra[claim.who].burst ? YES : NO, take.extra[claim.who].burst ? 'a tyre of it is flat' : 'none of its tyres is flat', { basis: ['game'], frame: 0 }) : say(claim, UNSURE, 'only an eye can tell', { frame: (claim.who && best(claim.who)?.i) ?? 0 });
  const by = { ...extra, stack, some, setting, eye, present, is, ground, uncovered, whole, sharp, lit, colour, grounded, solid, steady, clean, where, relation, does, world, count, alone, order, together: order };
  // "is not red": the answer about red, turned round. What was only not shown (it was over before the clip began) is not
  // thereby shown never to happen.
  const turned = (c, r) => r.verdict === UNSURE || (r.verdict === NO && (r.notShown || r.some > 0.05)) ? { ...r, verdict: UNSURE, ...(r.notShown ? { why: r.why + ': that does not show it never happens' } : r.verdict === NO ? { why: r.why + ', but for a part of the clip it does' } : {}) } : { ...r, verdict: r.verdict === YES ? NO : YES, times: undefined };
  // What happens comes first: it tells from when on something may leave the picture.
  const rank = c => c.kind === 'does' && !c.when ? 0 : c.kind === 'order' || c.kind === 'together' || c.kind === 'count' ? 2 : 1;
  // A state tied to an event ("faces the camera after the car drives off") is measured on that part of the clip.
  const ENDS = ['enter', 'exit', 'stops', 'falls', 'holdhands'];
  const then = c => {
    const e = results.find(r => r.id === c.when.of); if (!e || e.verdict !== YES || !e.times) return say(c, UNSURE, `what it is tied to does not happen, or is not sure: ${e?.claim || ''}`);
    const [a, z] = e.times; span = c.when.how === 'during' ? [a, z] : c.when.how === 'after' ? [ENDS.includes(e.kind) ? z : Math.min(z, a + 500), T1] : [T0, a]; run = all.filter(r => r.t >= span[0] && r.t <= span[1]);
    try { return span[1] - span[0] < 300 || run.length < 3 ? say(c, UNSURE, 'the clip has too little of that moment') : by[c.kind](c); } finally { run = all; span = null; }
  };
  for (const c of [...claims].sort((a, b) => rank(a) - rank(b))) { let r; need = c.lasts ? 0.95 : 0.6; try { r = c.unsure ? say(c, UNSURE, c.unsure) : !by[c.kind] ? say(c, UNSURE, 'this call has no measurement for that') : c.when ? then(c) : by[c.kind](c); } catch (e) { r = say(c, UNSURE, `the measurement failed: ${e.message}`); } results.push(c.negate ? turned(c, r) : r); }
  return results.sort((a, b) => a.id - b.id).map(({ times, notShown, some, ...r }) => r);
}

// notJudged: words of the sentence no claim was made of. They may be all that matters ("anything but"), so with one of them
// left the whole is never a yes; what the claims themselves say stands beside it.
export function conclude(results, notJudged = []) {
  const n = v => results.filter(r => r.verdict === v), no = n(NO), unsure = n(UNSURE);
  return { verdict: no.length ? NO : notJudged.length || unsure.some(r => !r.assumed) || !results.some(r => r.verdict === YES) ? UNSURE : YES, wrong: no.map(r => `${r.claim}: no (${r.why})`), unsure: unsure.map(r => `${r.claim}: ${r.why}`).concat(notJudged.length ? [`not judged: ${notJudged.join(', ')}`] : []) };
}
