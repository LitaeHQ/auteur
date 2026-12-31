// Which way a thing faces, from what the game itself has: where people sit on it and use it, how the map places it, its shape.
// Pure functions on data; tools/data/extract-assets.mjs (stages uses and shapes) reads that data out of the game's files.
//
// A side is told by the heading one has to add to the entity's own to look out of it, in degrees counter-clockwise from the
// model's +Y: 0 is +Y, 90 is -X, 180 is -Y, 270 is +X.
import fs from 'node:fs';
import { eachTriangle, partsOf, pictureAt, secondPart } from '../lang/model_surface.mjs';

export const SIDES = [0, 90, 180, 270], N = 24, CELLS = N * N;
// Looking at a side from outside: which axis is across the picture (and which way), which is depth (and from which end).
const LOOK = [{ a: 0, s: -1, d: 1, e: 1 }, { a: 1, s: -1, d: 0, e: -1 }, { a: 0, s: 1, d: 1, e: -1 }, { a: 1, s: 1, d: 0, e: 1 }];

// The five looks at a model (its four sides, then from above), each N x N cells from top left: how far in the first surface is
// (0 the box's face to 254 the far side, 255 nothing there), and its material, + 128 where one looks at the back of it: a
// surface is drawn from one side only, so there the thing has none. For the four sides also the place of its picture that a cell
// shows (u, v), and how much of the bottom has a surface.
export function looksAt(body, virt = secondPart(body)) {
  const tris = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  eachTriangle(body, virt, (m, T, corners, slot) => { tris.push([m, T, pictureAt(body, slot, corners)]); for (const p of T) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } });
  if (!tris.length) return null;
  const size = hi.map((v, k) => Math.max(v - lo[k], 1e-4)), depth = new Uint8Array(CELLS * 5).fill(255), mat = new Uint8Array(CELLS * 5), under = [0, 0], facing = [0, 0, 0, 0, 0, 0], count = [0, 0, 0, 0, 0, 0];
  const place = new Float32Array(CELLS * 8), z = new Float32Array(CELLS), views = [...LOOK.map(l => ({ ...l, u: 2 })), { a: 0, s: 1, d: 2, e: 1, u: 1 }, { a: 0, s: -1, d: 2, e: -1, u: 1 }];
  views.forEach((w, i) => {
    z.fill(2); const m8 = i < 5 ? mat.subarray(i * CELLS, (i + 1) * CELLS) : new Uint8Array(CELLS);
    for (const [m, T, P] of tris) {
      const X = T.map(p => (w.s > 0 ? p[w.a] - lo[w.a] : hi[w.a] - p[w.a]) / size[w.a] * N), Y = T.map(p => (hi[w.u] - p[w.u]) / size[w.u] * N), D = T.map(p => (w.e > 0 ? hi[w.d] - p[w.d] : p[w.d] - lo[w.d]) / size[w.d]);
      const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
      // Counter-clockwise from outside is the front of a triangle; the picture's down turns that round.
      const front = area < 0; if (front) { facing[i] += -area / 2 / CELLS; count[i]++; }
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(...X) - 0.5)), x1 = Math.min(N - 1, Math.ceil(Math.max(...X) - 0.5)), y0 = Math.max(0, Math.floor(Math.min(...Y) - 0.5)), y1 = Math.min(N - 1, Math.ceil(Math.max(...Y) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, a = ((X[1] - px) * (Y[2] - py) - (X[2] - px) * (Y[1] - py)) / area, b = ((X[2] - px) * (Y[0] - py) - (X[0] - px) * (Y[2] - py)) / area, c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const d = a * D[0] + b * D[1] + c * D[2], k = y * N + x;
        // Two surfaces back to back: the one that faces this way is the one seen.
        if (d < z[k] - 0.004 || (d < z[k] + 0.004 && front && m8[k] > 127)) { z[k] = d; m8[k] = Math.min(m, 127) | (front ? 0 : 128); if (i < 4) for (const j of [0, 1]) place[(i * CELLS + k) * 2 + j] = a * P[0][j] + b * P[1][j] + c * P[2][j]; }
      }
    }
    for (let k = 0; k < CELLS; k++) if (z[k] < 2) { if (i < 5) depth[i * CELLS + k] = Math.max(0, Math.min(254, Math.round(z[k] * 254))); else { under[1]++; if (m8[k] < 128) under[0]++; } }
  });
  return { min: lo, max: hi, depth, mat, place, bottom: under[1] ? under[0] / under[1] : 0, facing, count, triangles: tris.length };
}

const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
// What the looks say, in numbers without a unit: sides[i] for each side seen as the front, whole for the thing. Turning a model a
// quarter turns the sides and changes nothing else, so what holds for one side holds for all; only the first two of a side
// say which side it is, as the game's makers have a habit.
export function features(look, parts = []) {
  const { depth, mat, min, max, count } = look, size = max.map((v, k) => Math.max(v - min[k], 1e-3)), most = Math.max(...size);
  const at = (i, k) => depth[i * CELLS + k], V = [0, 1, 2, 3].map(i => {
    let seen = 0, own = 0, rough = 0, edges = 0, flush = 0; const by = new Map();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = y * N + x, d = at(i, k); if (d === 255) continue; seen++;
      if (mat[i * CELLS + k] < 128) { own++; if (d < 13) flush++; const m = mat[i * CELLS + k]; by.set(m, (by.get(m) || 0) + 1); }
      for (const q of [x + 1 < N ? k + 1 : -1, y + 1 < N ? k + N : -1]) if (q >= 0 && at(i, q) !== 255) { edges++; rough += Math.min(Math.abs(at(i, q) - d) / 254 * size[i % 2 ? 0 : 1] / most, 0.2); }
    }
    return { seen: seen / CELLS, own: seen ? own / seen : 0, rough: edges ? rough / edges * 20 : 0, flush: own ? flush / own : 0, by, cells: own };
  });
  if (V.every(v => !v.seen)) return null;
  // How different two sides are: their outline, their depth and their materials, the second one as in a mirror or as it is.
  const differ = (i, j, mirror) => { let n = 0, d = 0, m = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = i * CELLS + y * N + x, b = j * CELLS + y * N + (mirror ? N - 1 - x : x), p = depth[a], q = depth[b]; if (p === 255 && q === 255) continue; n++; d += p === 255 || q === 255 ? 1 : Math.min(1, Math.abs(p - q) / 60); m += p !== 255 && q !== 255 && mat[a] !== mat[b] ? 1 : 0; } return n ? [d / n, m / n] : [0, 0]; };
  // A turn of 180 degrees puts the far side here as it is; a mirror front to back puts it here mirrored.
  const same = [0, 1].map(i => [differ(i, i + 2, false), differ(i, i + 2, true)]), turned = differ(0, 1, false);
  const unlike = same.map(s => Math.min(s[0][0] + s[0][1], s[1][0] + s[1][1]));
  // Heights from above, the mean of the strip along each side.
  const strip = SIDES.map((_, i) => { const h = []; for (let a = 0; a < N; a++) for (let b = 0; b < 6; b++) { const [x, y] = [[a, b], [b, a], [a, N - 1 - b], [N - 1 - b, a]][i], d = depth[4 * CELLS + y * N + x]; h.push(d === 255 ? 0 : 1 - d / 254); } return mean(h); });
  const pivot = [max[1], -min[0], -min[1], max[0]].map((v, i) => Math.max(-1, Math.min(2, v / size[i % 2 ? 0 : 1])));  // how far the origin is behind each side, 1 for at the back
  const only = V.map((v, i) => { let n = 0; for (const [m, c] of v.by) if (!V[(i + 2) % 4].by.has(m)) n += c; return v.cells ? n / v.cells : 0; });
  const sides = SIDES.map((_, i) => { const o = (i + 2) % 4, v = V[i], w = V[o]; return [
    i === 2 ? 1 : 0, i === 0 ? 1 : 0, v.own * Math.min(1, v.seen * 2), v.own - w.own, v.seen * size[i % 2 ? 1 : 0] / Math.max(size[0], size[1]),
    Math.log((count[i] + 6) / (count[o] + 6)), v.rough - w.rough, w.flush - v.flush, only[i] - only[o], Math.min(6, v.by.size) / 6 - Math.min(6, w.by.size) / 6,
    strip[o] - strip[i], pivot[i] - 0.5, Math.max(0, pivot[i] - 0.85) * 4, unlike[i % 2], size[i % 2 ? 0 : 1] / size[i % 2 ? 1 : 0] > 1 ? 0 : 1 - size[i % 2 ? 0 : 1] / size[i % 2 ? 1 : 0]]; });
  const whole = [unlike[0], unlike[1], Math.max(...unlike), turned[0] + turned[1], Math.log10(most), size[2] / Math.max(size[0], size[1]) > 0.25 ? 0 : 1, Math.min(size[0], size[1]) / Math.max(size[0], size[1]), Math.min(3, size[2] / Math.max(size[0], size[1])),
    Math.max(...V.map(v => v.own)) - Math.min(...V.filter(v => v.seen > 0.05).map(v => v.own), 1), Math.log10(count.reduce((s, v) => s + v, 0) + 1)];
  // Each side against its own mirror image: what carries a picture or a text is not the same left and right.
  const own = SIDES.map((_, i) => differ(i, i, true)), border = SIDES.map((_, i) => { let n = 0, c = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = i * CELLS + y * N + x; for (const q of [x + 1 < N ? k + 1 : -1, y + 1 < N ? k + N : -1]) if (q >= 0 && depth[k] !== 255 && depth[q] !== 255) { n++; if (mat[k] !== mat[q]) c++; } } return n ? c / n : 0; });
  const pictures = picturesOf(look, size), where = partSides(look, parts);
  sides.forEach((s, i) => s.push(...where[i], own[i][0], own[i][1], border[i] - border[(i + 2) % 4], border[i], (1 - own[i][0]) * s[13], ...pictures[i]));
  return { sides, whole };
}
// Towards which side named parts lie: where people work it, what they hold or look at, and what is called front or back.
function partSides({ min, max }, parts) {
  const out = SIDES.map(() => [0, 0, 0]), mid = [0, 1].map(k => (min[k] + max[k]) / 2), half = [0, 1].map(k => Math.max((max[k] - min[k]) / 2, 0.02)), no = v => Math.max(-1.5, Math.min(1.5, v));
  for (const { name, pos } of parts) {
    if (/^(main|rsbone)_/i.test(name)) continue;
    const v = [0, 1].map(k => no((pos[k] - mid[k]) / half[k])), to = [v[1], -v[0], -v[1], v[0]];
    if (/^interactionpoint/i.test(name)) to.forEach((d, i) => { out[i][0] = d; }); else if (/knob|handle|door|button|drawer|screen|switch|dial|light|menu/i.test(name)) to.forEach((d, i) => { out[i][1] = no(out[i][1] + d); });
    if (/front/i.test(name)) to.forEach((d, i) => { out[i][2] = no(out[i][2] + d); }); if (/back/i.test(name)) to.forEach((d, i) => { out[i][2] = no(out[i][2] - d); });
  }
  return out;
}
// How the pictures of the materials lie on each side. A text or a picture lies upright and not mirrored, is not the same left and
// right, shows one piece of its sheet once and in more detail than the rest; plain material repeats and is mirrored as it comes.
function picturesOf({ depth, mat, place }, size) {
  const near = v => Math.abs(v - Math.round(v)) <= 0.012, same = (a, b) => mat[a] === mat[b] && near(place[a * 2] - place[b * 2]) && near(place[a * 2 + 1] - place[b * 2 + 1]) ? 1 : 0, drawn = k => depth[k] !== 255 && mat[k] < 128;
  const all = SIDES.map((_, i) => {
    const o = (i + 2) % 4, across = size[i % 2 ? 1 : 0] / N, down = size[2] / N, bins = new Set(), by = new Map(), c = { h: 0, right: 0, left: 0, askew: 0, v: 0, down: 0, up: 0, seen: 0, pairs: 0, self: 0, far: 0, turned: 0, mirror: 0, fine: 0, fines: 0 };
    // From one cell to the next: how far the picture moves, or null where it does not go on.
    const step = (k, q) => { if (!drawn(q) || mat[q] !== mat[k] || Math.abs(depth[q] - depth[k]) >= 20) return null; const u = place[q * 2] - place[k * 2], v = place[q * 2 + 1] - place[k * 2 + 1]; return Math.abs(u) < 0.5 && Math.abs(v) < 0.5 && u * u + v * v > 1e-8 ? [u, v] : null; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = i * CELLS + y * N + x, m = i * CELLS + y * N + N - 1 - x, a = o * CELLS + y * N + x, b = o * CELLS + y * N + N - 1 - x; if (!drawn(k)) continue;
      c.seen++; bins.add(mat[k] * 4096 + ((Math.floor(place[k * 2] * 32) & 31) * 32) + (Math.floor(place[k * 2 + 1] * 32) & 31)); (by.get(mat[k]) ?? by.set(mat[k], []).get(mat[k])).push([x, y, place[k * 2], place[k * 2 + 1]]);
      if (x < N / 2 && drawn(m)) { c.pairs++; c.self += same(k, m); }
      if (drawn(a) || drawn(b)) { c.far++; c.turned += drawn(a) ? same(k, a) : 0; c.mirror += drawn(b) ? same(k, b) : 0; }
      const p = x + 1 < N ? step(k, k + 1) : null, q = y + 1 < N ? step(k, k + N) : null;
      if (p) { c.h++; if (Math.abs(p[0]) < Math.abs(p[1])) c.askew++; else if (p[0] > 0) c.right++; else c.left++; }
      if (q) { c.v++; if (Math.abs(q[1]) > Math.abs(q[0])) { if (q[1] > 0) c.down++; else c.up++; } }
      if (p && q) { c.fine += 0.5 * Math.log(Math.abs(p[0] * q[1] - p[1] * q[0]) / across / down + 1e-4); c.fines++; }
    }
    // The biggest material: whether one flat sheet explains it, and how much of the whole picture it shows.
    const big = [...by.values()].sort((a, b) => b.length - a.length)[0] ?? []; let sheet = 0, full = 0;
    if (big.length > 8) {
      const [X, Y, U, V] = [0, 1, 2, 3].map(j => mean(big.map(q => q[j]))), fit = (j, M) => { let xx = 0, yy = 0, xy = 0, xs = 0, ys = 0, ss = 0; for (const q of big) { const a = q[0] - X, b = q[1] - Y, d = q[j] - M; xx += a * a; yy += b * b; xy += a * b; xs += a * d; ys += b * d; ss += d * d; } const t = xx * yy - xy * xy + 1e-9; return ss < 1e-6 ? 0 : Math.max(0, Math.min(1, ((xs * yy - ys * xy) / t * xs + (ys * xx - xs * xy) / t * ys) / ss)); };
      const range = j => { const l = big.map(q => q[j]), v = Math.max(...l) - Math.min(...l); return v > 1.1 ? Math.max(0, 2.1 - v) : v; };
      sheet = fit(2, U) * fit(3, V) * big.length / c.seen; full = range(2) * range(3) * sheet;
    }
    const part = (v, n) => n ? v / n : 0;
    return { right: part(c.right - c.left, c.h), down: part(c.down - c.up, c.v), askew: part(c.askew, c.h), self: part(c.self, c.pairs), far: Math.max(part(c.turned, c.far), part(c.mirror, c.far)), bins: bins.size / CELLS, fine: c.fines ? c.fine / c.fines : null, sheet, full };
  });
  const usual = mean(all.map(s => s.fine).filter(v => v !== null)), cut = v => Math.max(-3, Math.min(3, v));
  return all.map((s, i) => { const o = all[(i + 2) % 4], f = s.fine === null ? 0 : s.fine - usual, g = o.fine === null ? 0 : o.fine - usual, up = s.right * s.down; return [s.right, s.down, s.askew, up, up - o.right * o.down, 1 - s.self, o.self - s.self, s.far, s.bins, s.bins - o.bins, cut(f), cut(f - g), s.sheet, s.sheet - o.sheet, s.full, s.full - o.full]; });
}

// ---- what the numbers say ------------------------------------------------------------------------------------------
// The weights are learned by fronts_learn.mjs and lie in front-weights.json. Nothing in here names a prop.
export const dot = (w, x) => { let s = 0; for (let i = 0; i < x.length; i++) s += w[i] * x[i]; return s; };
const sum = a => a.reduce((s, v) => s + v, 0), top = a => a.indexOf(Math.max(...a)), sigmoid = v => 1 / (1 + Math.exp(-v));
const shares = l => { const m = Math.max(...l), e = l.map(v => Math.exp(v - m)), s = sum(e); return e.map(v => v / s); };
// The name without its number and variant: prop_x_chair_04a and _04b are one family.
export const familyOf = name => name.toLowerCase().replace(/(_(\d+[a-z]{0,2}\d*|[a-z]|\d+m\d*x?.*))+$/, '');
// Whoever furnished the game's rooms put what has a back with that back to the wall: a model that stands at walls always with
// the same side has its front opposite, one that turns every side to the wall has none.
export const tally = w => { const s = w ? w.slice(0, 4) : [0, 0, 0, 0], n = sum(s), most = Math.max(...s); return { n, share: n ? most / n : 0, front: n ? (s.indexOf(most) + 2) % 4 : -1 }; };
// One model a hundred rooms repeat says no more than five.
const weighed = w => { const n = sum(w.slice(0, 4)) || 1; return w.slice(0, 4).map(v => v / n * Math.min(5, n)); };
export function familiesOf(rows) { const m = new Map(); for (const r of rows) if (r.walls) { const f = m.get(familyOf(r.name)) ?? [0, 0, 0, 0]; weighed(r.walls).forEach((v, i) => { f[i] += v; }); m.set(familyOf(r.name), f); } return m; }
const relatives = (r, families) => { const f = families.get(familyOf(r.name)), own = f && r.walls ? weighed(r.walls) : null; return f ? f.map((v, i) => Math.max(0, v - (own ? own[i] : 0))) : [0, 0, 0, 0]; };
// How likely each side is the front, if there is one: by its look and by what stood at the walls.
export function sideScores(r, learned, families) {
  const far = i => (i + 2) % 4, own = r.walls ? r.walls.slice(0, 4) : [0, 0, 0, 0], n = sum(own) + 4, kin = relatives(r, families), k = sum(kin) + 4;
  return shares(r.sides.map((x, i) => dot(learned.way, x) + 1.5 * Math.log((own[far(i)] + 1) / n * 4) + Math.log((kin[far(i)] + 1) / k * 4)));
}
// What speaks for a front at all, in numbers.
export function hasNumbers(r, p, families) {
  const i = top(p), o = (i + 2) % 4, q = [...p].sort((x, y) => y - x), side = r.sides[i], back = r.sides[o], t = tally(r.walls), kin = tally(relatives(r, families)), at = (k, l) => l.map(j => k[j]);
  const most = j => Math.max(...r.sides.map(x => x[j])), middle = j => mean(r.sides.map(x => x[j]));
  return [...r.whole, q[0], q[0] - q[1], p[i] - p[o], Math.log(q[0] / Math.max(q[1], 1e-9)), i === 2 ? 1 : 0, ...side.slice(2), ...at(side, [3, 5, 6, 7, 8, 9, 10, 11]).map(Math.abs), ...at(back, [18, 19, 21, 26, 28, 31, 35, 37]),
    ...[26, 28, 31, 35, 37].map(most), ...[26, 28, 30, 31, 35, 37].map(middle), t.n > 0.5 ? (t.share - 0.6) * Math.log(1 + t.n) : 0, Math.min(t.n, 20), kin.n > 0.5 ? (kin.share - 0.6) * Math.log(1 + kin.n) : 0];
}
// The words a prop goes by: those of its name, the game's own folder for it, and what its named parts are called.
const wordOf = (s, least) => s.toLowerCase().split(/[_\W\d]+/).filter(w => w.length > least && !/^(prop|prefab|mint|ext|int|cvar|main|rsbone|am|le)$/.test(w));
export const wordsOf = r => r.words ??= [...new Set([...wordOf(r.name, 1).map(w => 'name:' + w), 'by:' + r.name.split('_')[0], ...(r.kind ? ['kind:' + r.kind] : []), ...(r.parts || []).flatMap(p => wordOf(p, 2)).map(w => 'part:' + w)])];
const fair = ({ mid, wide }, x) => x.map((v, j) => Math.max(-4, Math.min(4, (v - mid[j]) / wide[j]))), line = (m, x) => { const z = fair(m, x); return dot(m.w, z) + m.w[z.length]; };
export const forest = (f, x) => { let s = f.start; for (const t of f.trees) { let q = 0; for (let l = 0; l < 3; l++) { const o = ((1 << l) - 1 + q) * 2; q = q * 2 + (t[o] >= 0 && x[t[o]] >= t[o + 1] ? 1 : 0); } s += t[14 + q]; } return s; };
// What a word stands for: what the numbers alone say of all the props that have it.
export function wordMeans(rows, learned, families) {
  const by = new Map();
  for (const r of rows) { const v = Math.tanh(line(learned.first, hasNumbers(r, sideScores(r, learned, families), families)) / 2); for (const w of wordsOf(r)) { const e = by.get(w) ?? by.set(w, [0, 0]).get(w); e[0] += v; e[1]++; } }
  return { all: rows.length, of: Object.fromEntries([...by].filter(e => e[1][1] >= 4).map(([w, [s, n]]) => [w, [Math.round(s / (n + 3) * 1e3) / 1e3, n]])) };
}
export function moreNumbers(r, numbers, learned, means, said = sum(wordsOf(r).map(w => learned.words[w] || 0)) + learned.wordless) {
  let a = 0, b = 0; const names = []; for (const w of wordsOf(r)) { const m = Object.hasOwn(means.of, w) && means.of[w]; if (!m) continue; const k = Math.log(means.all / m[1]); a += k * m[0]; b += k; if (w.startsWith('name:')) names.push(m[0]); }
  return [...numbers, said, b ? a / b : 0, ...(names.length ? [Math.max(...names), Math.min(...names), mean(names)] : [0, 0, 0])];
}

// ---- one answer ---------------------------------------------------------------------------------------------------
// A place the game gives people at a thing: who sits or lies there looks the way it faces, who stands there looks at its front.
const RESTS = /_(sit|lying)_/i;
export const frontOfUses = uses => {
  const seen = new Set((uses || []).filter(u => !/^(Animal|hash)_/i.test(u.what) && !/_(noback|ground|lean)/i.test(u.what)).map(u => (Math.round(u.deg / 90) + (RESTS.test(u.what) ? 0 : 2)) % 4));
  return seen.size === 1 ? [...seen][0] : null;
};
// { front: degrees to add to the thing's heading | null (it has none), sure: 0..1 that this is right, from: 'use' | 'rooms' | 'shape', best }. best is
// the side to take when one has to be taken: the front, or what would be it.
export function judge(row, learned, families = new Map(), uses = null, means = { all: 1, of: {} }) {
  const used = frontOfUses(uses); if (used !== null) return { front: SIDES[used], sure: 0.97, from: 'use', best: SIDES[used] };
  if (!learned) return null;
  const p = sideScores(row, learned, families), i = top(p), numbers = hasNumbers(row, p, families), x = moreNumbers(row, numbers, learned, means);
  const raw = (line(learned.has, x) + forest(learned.trees, fair(learned.has, x))) / 2, has = sigmoid(raw * (learned.scale ?? 1)), from = tally(row.walls).n >= 3 || sum(relatives(row, families)) > 1 ? 'rooms' : 'shape';
  return has > 0.5 ? { front: SIDES[i], sure: has * p[i], from, best: SIDES[i], raw } : { front: null, sure: 1 - has, from, best: SIDES[i], raw };
}
// The sides nothing is drawn on: seen from there the thing is a hole or not there.
export const bareSides = look => SIDES.filter((_, i) => { let seen = 0, own = 0; for (let k = 0; k < CELLS; k++) if (look.depth[i * CELLS + k] !== 255) { seen++; if (look.mat[i * CELLS + k] < 128) own++; } return seen ? own / seen < 0.1 : look.triangles > 0 && [0, 1, 2, 3].some(j => j !== i && look.depth.subarray(j * CELLS, (j + 1) * CELLS).some(v => v !== 255)); });

// ---- the file ------------------------------------------------------------------------------------------------------
const FILE = new URL('data/fronts.json', import.meta.url), WEIGHTS = new URL('front-weights.json', import.meta.url), RAW = new URL('raw/game/', import.meta.url), FROM = ['use', 'rooms', 'shape'];
const json = u => { try { return JSON.parse(fs.readFileSync(u, 'utf8')); } catch { return null; } };
// How the interiors place each model: which of its sides is at a wall of the room, counted once per interior.
export function countWalls(types, names, interiors) {
  const box = new Map(types.archetypes.map(a => [a[0], a])), out = new Map();
  for (const [h, e] of Object.entries(interiors)) {
    const rooms = types.interiors[h]?.rooms; if (!rooms) continue;
    e.rooms.forEach((list, r) => {
      const b = rooms[r]?.box; if (!r || !b || !b.flat().every(v => Math.abs(v) < 1e4)) return;
      for (const k of list) {
        const x = e.entities[k], name = x && names[x[0]]?.toLowerCase(), a = box.get(x?.[0]); if (!name || !a) continue;
        // The files keep the turn the other way round.
        const yaw = -Math.atan2(2 * (x[7] * x[6] + x[4] * x[5]), 1 - 2 * (x[5] ** 2 + x[6] ** 2)), c = Math.cos(yaw), s = Math.sin(yaw), w = [1e9, 1e9, -1e9, -1e9];
        for (const X of [a[3], a[6]]) for (const Y of [a[4], a[7]]) { const p = [x[1] + c * X - s * Y, x[2] + s * X + c * Y]; w[0] = Math.min(w[0], p[0]); w[1] = Math.min(w[1], p[1]); w[2] = Math.max(w[2], p[0]); w[3] = Math.max(w[3], p[1]); }
        const gaps = [[0, b[1][1] - w[3]], [90, w[0] - b[0][0]], [180, w[1] - b[0][1]], [270, b[1][0] - w[2]]].sort((p, q) => p[1] - q[1]), n = out.get(name) ?? out.set(name, [0, 0, 0, 0, 0]).get(name);
        const side = (((gaps[0][0] - yaw * 180 / Math.PI) % 360) + 360) % 360, q = Math.round(side / 90) % 4, off = Math.abs(((side - q * 90 + 540) % 360) - 180);
        n[gaps[0][1] < -0.6 || gaps[0][1] > 0.35 || gaps[1][1] < gaps[0][1] + 0.8 || off > 20 ? 4 : q]++;  // 4: free, in a corner or askew
      }
    });
  }
  return out;
}
// Every prop as the learner and the judge want it, from the raw files, and the names of those that lie flat; null when they are not there.
export function rowsOnFile() {
  const shapes = json(new URL('shapes.json', RAW)), types = json(new URL('types.json', RAW)), names = json(new URL('names.json', RAW))?.names, inside = json(new URL('interior-entities.json', RAW))?.interiors;
  if (!shapes || !types || !names || !inside) return null;
  const uses = json(new URL('uses.json', RAW))?.models ?? {}, walls = countWalls(types, names, inside);
  return { uses, flat: shapes.models.filter(r => !r[2]).map(r => r[0]), rows: shapes.models.filter(r => r[2]?.[0].length === 39).map(([name, kind, sides, whole, bare, parts]) => ({ name, kind, sides, whole, bare, parts, walls: walls.get(name) ?? null })) };
}
// A thing without height has no side to see, so no front: 17 of 17 that were judged by eye had none.
const FLAT = { front: null, sure: 0.95, from: 'shape', best: 0 };
export function buildFronts(problems) {
  const known = rowsOnFile(), learned = json(WEIGHTS);
  if (!known?.rows.length) { problems.push('raw/game/shapes.json is missing or old: which way a thing faces is not known. Run node tools/data/extract-assets.mjs uses, then shapes'); return { fronts: 0 }; }
  const { rows, uses, flat } = known, families = familiesOf(rows), means = wordMeans(rows, learned, families), models = {}, count = { front: 0, none: flat.length, unsure: 0 };
  for (const name of flat) models[name] = [-4, FLAT.sure * 100, FROM.indexOf(FLAT.from)];
  // Per model: the side (0..3, less 4 where it has no front), how sure in hundredths, where it comes from, the sides without a surface.
  for (const r of rows) { const a = judge(r, learned, families, uses[r.name], means); models[r.name] = [a.best / 90 - (a.front === null ? 4 : 0), Math.floor(a.sure * 100), FROM.indexOf(a.from), ...(r.bare.length ? [r.bare.map(d => d / 90)] : [])]; count[a.sure < learned.least ? 'unsure' : a.front === null ? 'none' : 'front']++; }
  fs.writeFileSync(FILE, JSON.stringify({ least: learned.least, means, models, uses: Object.fromEntries(Object.entries(uses).filter(([, l]) => l.some(u => !/^(Animal|hash)_/i.test(u.what)))) }));
  return { fronts: rows.length + flat.length, ...count };
}
let kept; const file = () => (kept ??= json(FILE) ?? {});
// Tests bring their own.
export function useFronts(data) { kept = data; }
// What is known of a model's front: { front: degrees from its heading | null (none) | undefined (not sure enough to say), likely: the same without
// that limit, best, sure, from, bare: [degrees] }, or null when nothing is. Below `least` more than one answer in twenty would be wrong.
const said = (a, least = 0) => ({ front: a.sure < least ? undefined : a.front, likely: a.front, best: a.best, sure: a.sure, from: a.from, bare: a.bare });
export function frontOf(name) { const m = file().models?.[String(name).toLowerCase()]; return m ? said({ front: m[0] < 0 ? null : SIDES[m[0]], best: SIDES[(m[0] + 4) % 4], sure: m[1] / 100, from: FROM[m[2]], bare: (m[3] || []).map(i => SIDES[i]) }, file().least) : null; }
// Where the game has people sit on a model, lie on it or stand at it: [{ what: the scenario, at: [x, y, z] in its own frame, deg: the way they
// look, from its heading }], or null.
export const usesOf = name => file().uses?.[String(name).toLowerCase()] ?? null;
// What to take off a heading so that the front looks that way: 0 where nothing is known.
export const turnOf = name => (typeof name === 'string' && frontOf(name)?.best) || 0;
// The same for a model the file lacks, from its own model file.
export function frontOfBody(name, body) {
  const learned = json(WEIGHTS), virt = secondPart(body), look = learned && looksAt(body, virt), parts = look ? partsOf(body, virt).filter(p => p.parent >= 0) : [], f = look && features(look, parts); if (!look) return null; if (!f) return said({ ...FLAT, bare: [] });
  const a = judge({ name: String(name).toLowerCase(), kind: null, ...f, parts: parts.map(p => p.name), walls: null }, learned, new Map(), null, file().means); return said({ ...a, bare: bareSides(look) }, learned.least);
}
