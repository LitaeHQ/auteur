// A small drawn world for the tests of vision.judge: boxes and stick people on a textured ground, seen by a camera and
// recorded as vision.take records them.
import { claimsOf, expected } from '../../mcp/lang/judge/sentence.mjs';
import { measure, decide, conclude, viewOf, project, bonePoints } from '../../mcp/lang/judge/decide.mjs';
import { obbCorners, axesFromRotation, toLocal } from '../../mcp/lang/modules/spatial.mjs';

const W = 480, H = 270, CAM = { pos: [0, -8, 1.6], rot: [-3, 0, 0], fov: 45 };
const noise = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
function bonesAt([x, y, z], heading = 180, pose = 'stand') {
  const h = heading * Math.PI / 180, f = [-Math.sin(h), Math.cos(h)], r = [f[1], -f[0]], at = (side, fwd, up) => [x + r[0] * side + f[0] * fwd, y + r[1] * side + f[1] * fwd, z + up];
  const up = pose === 'handsup';
  return { head: at(0, 0, 1.65), neck: at(0, 0, 1.5), chest: at(0, 0, 1.3), pelvis: at(0, 0, 0.95), lelbow: at(-0.3, 0, up ? 1.6 : 1.1), relbow: at(0.3, 0, up ? 1.6 : 1.1), lhand: at(-0.35, 0, up ? 1.9 : 0.85), rhand: at(0.35, 0, up ? 1.9 : 0.85), lknee: at(-0.12, 0, 0.5), rknee: at(0.12, 0, 0.5), lfoot: at(-0.12, 0, 0.09), rfoot: at(0.12, 0, 0.09) };
}
const GROUND = Buffer.alloc(W * H * 3);  // the same in every picture
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const n = 90 + 70 * noise(x >> 2, y >> 2), i = (y * W + x) * 3; GROUND[i] = n * 0.95; GROUND[i + 1] = n; GROUND[i + 2] = n * 0.9; }
// Draws what is given, nearest last. A thing: { box: { p, r, min, max }, rgb } or { b: bones, rgb }.
function draw(things, { dark = 1, soft = 0, blockers = [] } = {}) {
  const v = viewOf(CAM, W / H), px = Buffer.from(GROUND);
  const put = (x, y, c, k) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 3; for (let q = 0; q < 3; q++) px[i + q] = c[q] * k; };
  for (const t of [...things, ...blockers].sort((a, b) => depth(b, v) - depth(a, v))) {
    if (t.b) for (const p of bonePoints(t.b).concat(Object.values(t.b))) { const q = project(v, p); if (!q) continue; const rr = 0.09 / q[2] / (2 * v.tx) * W; for (let y = Math.floor(q[1] * H - rr); y <= q[1] * H + rr; y++) for (let x = Math.floor(q[0] * W - rr); x <= q[0] * W + rr; x++) put(x, y, t.rgb, 0.8 + 0.2 * noise(x >> 1, y >> 1)); }
    else {
      const f = { pos: t.box.p, ...axesFromRotation(t.box.r) }, pts = obbCorners(f, t.box.min, t.box.max).map(p => project(v, p)).filter(Boolean); if (pts.length < 4) continue;
      const x0 = Math.floor(Math.min(...pts.map(p => p[0])) * W), x1 = Math.ceil(Math.max(...pts.map(p => p[0])) * W), y0 = Math.floor(Math.min(...pts.map(p => p[1])) * H), y1 = Math.ceil(Math.max(...pts.map(p => p[1])) * H);
      for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) if (hitBox(v, f, t.box, x, y)) put(x, y, t.rgb, ((x >> 4) + (y >> 3)) % 5 ? 1 : 0.55);
    }
  }
  for (let i = 0; i < px.length; i++) px[i] *= dark;
  if (soft) for (let pass = 0; pass < soft; pass++) { const c = Buffer.from(px); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) for (let q = 0; q < 3; q++) { let s = 0; for (let a = -2; a <= 2; a++) s += c[((y + a) * W + x) * 3 + q] + c[(y * W + x + a) * 3 + q]; px[(y * W + x) * 3 + q] = s / 10; } }
  return { width: W, height: H, channels: 3, px };
}
const middle = t => t.b ? t.b.pelvis : t.box.p, depth = (t, v) => project(v, middle(t))?.[2] ?? 99;
function hitBox(v, f, b, x, y) {
  const u = (x + 0.5) / W, w = (y + 0.5) / H, d = [0, 1, 2].map(k => v.forward[k] + v.right[k] * (2 * u - 1) * v.tx + v.up[k] * (1 - 2 * w) * v.ty), o = toLocal(f, v.pos), e = toLocal({ ...f, pos: [0, 0, 0] }, d); let lo = 0, hi = 1e9;
  for (let k = 0; k < 3; k++) { const a = (b.min[k] - o[k]) / e[k], c = (b.max[k] - o[k]) / e[k]; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c)); }
  return lo < hi ? lo : 0;
}
const CAST = { woman: { kind: 'ped', gender: 'female', min: [-0.4, -0.3, 0], max: [0.4, 0.3, 1.85] }, man: { kind: 'ped', gender: 'male', min: [-0.4, -0.3, 0], max: [0.4, 0.3, 1.85] }, car: { kind: 'vehicle', type: 'car', min: [-0.9, -2.2, 0], max: [0.9, 2.2, 1.4] }, crate: { kind: 'object', min: [-0.4, -0.4, 0], max: [0.4, 0.4, 0.8] } };
const RGB = { woman: [60, 90, 200], man: [230, 200, 60], car: [200, 24, 28], crate: [60, 150, 70] };
// scene(t in seconds) => { name: { p, h, in?, seat? (-1 is the wheel), pose?, road? } }
function film(scene, { seconds = 0, rgb = {}, blockers = [], dark, soft, hud, gone, others = [], world } = {}) {
  const at = t => scene(t), names = Object.keys(at(0)), cast = Object.fromEntries(names.map(n => [n, CAST[n]])), pics = new Map(), T = { width: W, height: H, still: !seconds, cameraStill: true, lagMs: 0, cast, rows: [], probes: [], frames: [], solo: [], quiet: [], world: { hour: 13, minute: 0, weather: 'SUNNY', inside: false, ...world } };
  const things = (S, not = []) => names.filter(n => !not.includes(n) && !(S[n].in)).map(n => cast[n].kind === 'ped' ? { b: bonesAt(S[n].p, S[n].h, S[n].pose), rgb: rgb[n] || RGB[n] } : { box: { p: S[n].p, r: [0, 0, S[n].h || 0], min: cast[n].min, max: cast[n].max }, rgb: rgb[n] || RGB[n] });
  const shoot = (name, S, not) => { pics.set(name, draw(things(S, not), { dark, soft, blockers })); return name; };
  const row = t => { const S = at(t); return { t: 1000 * t, cam: CAM, c: Object.fromEntries(names.map(n => [n, { p: S[n].p, r: [0, 0, S[n].h || 0], vis: true, in: S[n].in || false, ...(S[n].in ? { seat: S[n].seat ?? -1 } : {}), entering: !!S[n].entering, ...(cast[n].kind === 'ped' ? { b: bonesAt(S[n].p, S[n].h, S[n].pose) } : {}) }])) }; };
  const probe = t => {
    const S = at(t), v = viewOf(CAM, W / H), out = { t: 1000 * t, pose: {}, c: {}, others };
    for (const n of names) {
      const e = row(t).c[n], fr = { pos: e.p, ...axesFromRotation(e.r) }; out.pose[n] = { p: e.p, r: e.r }; const seen = (p, own) => { const q = project(v, p), hit = [...blockers.map(b => ['a post', b]), ...names.filter(k => k !== n && cast[k].kind !== 'ped' && !S[k].in).map(k => [k, { box: { p: S[k].p, r: [0, 0, S[k].h || 0], min: cast[k].min, max: cast[k].max } }])].find(([, b]) => { const d = hitBox(v, { pos: b.box.p, ...axesFromRotation(b.box.r) }, b.box, q[0] * W - 0.5, q[1] * H - 0.5); return d && d < q[2] - 0.05; }); return [...p, !hit, hit ? hit[0] : null]; };
      const pts = cast[n].kind === 'ped' ? bonePoints(e.b).map(p => seen(p)) : []; if (cast[n].kind !== 'ped') for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const c = obbCorners(fr, cast[n].min, cast[n].max).map(p => project(v, p)), xs = c.map(p => p[0]), ys = c.map(p => p[1]), u = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * (i + 0.5) / 6, w = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * (j + 0.5) / 5, d = hitBox(v, fr, { min: cast[n].min, max: cast[n].max }, u * W - 0.5, w * H - 0.5); if (d) pts.push(seen([0, 1, 2].map(k => v.pos[k] + d * (v.forward[k] + v.right[k] * (2 * u - 1) * v.tx + v.up[k] * (1 - 2 * w) * v.ty)))); }
      const low = cast[n].kind === 'ped' ? S[n].p[2] + 0.09 : S[n].p[2]; out.c[n] = { pts, gap: { least: low, median: low }, through: [], ...(S[n].road === undefined ? {} : { road: S[n].road }) };
    }
    return out;
  };
  const solo = (t, tag) => { const S = at(t); T.solo.push({ t: 1000 * t, shown: shoot(tag + 'shown', S), hidden: Object.fromEntries(names.map(n => [n, shoot(tag + n, S, [n])])), empty: shoot(tag + 'empty', S, names) }); T.quiet.push([tag + 'shown', tag + 'shown']); return tag + 'shown'; };
  if (!seconds) { T.rows.push(row(0)); T.probes.push(probe(0)); T.frames.push({ t: 0, file: solo(0, 'a') }); }
  else {
    for (let t = 0; t <= seconds + 0.001; t += 0.05) T.rows.push(row(t));
    for (let t = 0; t <= seconds; t += 0.4) T.probes.push(probe(t));
    solo(0, 'a'); for (let i = 0; i <= seconds * 4; i++) T.frames.push({ t: i * 250, file: shoot('f' + i, at(i / 4), gone === i ? names : []) }); solo(seconds, 'z');
  }
  if (hud) { const p = pics.get(T.frames[0].file), q = { ...p, px: Buffer.from(p.px) }; for (let y = 220; y < 260; y++) for (let x = 20; x < 120; x++) { const i = (y * W + x) * 3; q.px[i] = q.px[i + 1] = q.px[i + 2] = (x + y) % 3 ? 250 : 5; } pics.set('hud', q); T.hud = { shown: 'hud', without: T.frames[0].file, says: [] }; } else T.hud = { shown: T.frames[0].file, without: T.frames[0].file, says: [] };
  return { T, load: f => pics.get(f) };
}
// A film is measured once and all sentences about it are judged from that, as vision.check does with all it is asked at once.
// One that was changed in between is another film.
const measured = new WeakMap(), measureOnce = (T, load) => {
  const as = JSON.stringify(T), had = measured.get(load); if (had?.as === as) return had.of;
  const of = measure(T, load); measured.set(load, { as: JSON.stringify(T), of }); return of;
};
function ask({ T, load }, sentence, look = true) {
  const said = claimsOf(sentence, T.cast), list = said.claims.concat(look ? expected(T.cast, said.claims).map((c, i) => ({ ...c, id: said.claims.length + i })) : []), r = decide(measureOnce(T, load), list);
  return { ...conclude(r, said.notJudged), r, notJudged: said.notJudged, of: (kind, who) => r.find(x => x.kind === kind && (!who || list[x.id].who === who)) };
}
const stand = o => () => o, still = { woman: { p: [-1.6, 0, 0], h: 180 }, car: { p: [1.4, 1, 0], h: 70 } };
export { W, H, CAST, draw, film, ask, stand, still };
