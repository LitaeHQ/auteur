// Which way a thing faces, from what the game itself has: where people sit on it and use it, how the map places it, its shape.
// Pure functions on data; tools/data/extract-assets.mjs (stages uses and shapes) reads that data out of the game's files.
//
// A side is told by the heading one has to add to the entity's own to look out of it, in degrees counter-clockwise from the
// model's +Y: 0 is +Y, 90 is -X, 180 is -Y, 270 is +X.
import fs from 'node:fs';
import { eachTriangle, secondPart } from '../lang/model_surface.mjs';

export const SIDES = [0, 90, 180, 270], N = 24, CELLS = N * N;
// Looking at a side from outside: which axis is across the picture (and which way), which is depth (and from which end).
const LOOK = [{ a: 0, s: -1, d: 1, e: 1 }, { a: 1, s: -1, d: 0, e: -1 }, { a: 0, s: 1, d: 1, e: -1 }, { a: 1, s: 1, d: 0, e: 1 }];

// The five looks at a model (its four sides, then from above), each N x N cells from top left: how far in the first surface is
// (0 the box's face to 254 the far side, 255 nothing there), and its material, + 128 where one looks at the back of it: a
// surface is drawn from one side only, so there the thing has none. Also how much of the bottom has a surface.
export function looksAt(body, virt = secondPart(body)) {
  const tris = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  eachTriangle(body, virt, (m, T) => { tris.push([m, T]); for (const p of T) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } });
  if (!tris.length) return null;
  const size = hi.map((v, k) => Math.max(v - lo[k], 1e-4)), depth = new Uint8Array(CELLS * 5).fill(255), mat = new Uint8Array(CELLS * 5), under = [0, 0], facing = [0, 0, 0, 0, 0, 0], count = [0, 0, 0, 0, 0, 0];
  const z = new Float32Array(CELLS), views = [...LOOK.map(l => ({ ...l, u: 2 })), { a: 0, s: 1, d: 2, e: 1, u: 1 }, { a: 0, s: -1, d: 2, e: -1, u: 1 }];
  views.forEach((w, i) => {
    z.fill(2); const m8 = i < 5 ? mat.subarray(i * CELLS, (i + 1) * CELLS) : new Uint8Array(CELLS);
    for (const [m, T] of tris) {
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
        if (d < z[k] - 0.004 || (d < z[k] + 0.004 && front && m8[k] > 127)) { z[k] = d; m8[k] = Math.min(m, 127) | (front ? 0 : 128); }
      }
    }
    for (let k = 0; k < CELLS; k++) if (z[k] < 2) { if (i < 5) depth[i * CELLS + k] = Math.max(0, Math.min(254, Math.round(z[k] * 254))); else { under[1]++; if (m8[k] < 128) under[0]++; } }
  });
  return { min: lo, max: hi, depth, mat, bottom: under[1] ? under[0] / under[1] : 0, facing, count, triangles: tris.length };
}

const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
// What the looks say, in numbers without a unit: sides[i] for each side seen as the front, whole for the thing. Turning a model a
// quarter turns the sides and changes nothing else, so what holds for one side holds for all; only the first two of a side
// say which side it is, as the game's makers have a habit.
export function features(look) {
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
  return { sides, whole };
}

// ---- learning from the game's own rooms ---------------------------------------------------------------------------
// Nobody marks fronts by hand. Whoever furnished the game's rooms put what has a back with that back to the wall, so a model
// that stands against walls many times and always with the same side has its front opposite, and one that turns every side to the wall has
// none. Two small models learn from those what a front looks like, and judge every other model by its shape.
const dot = (w, x) => x.reduce((s, v, i) => s + v * w[i], 0), sum = a => a.reduce((s, v) => s + v, 0), top = a => a.indexOf(Math.max(...a));
const shares = l => { const m = Math.max(...l), e = l.map(v => Math.exp(v - m)), s = sum(e); return e.map(v => v / s); };
// The name without its number and variant: prop_x_chair_04a and _04b are one family.
export const familyOf = name => name.toLowerCase().replace(/(_(\d+[a-z]{0,2}\d*|[a-z]|\d+m\d*x?.*))+$/, '');
const tally = w => { const s = w ? w.slice(0, 4) : [0, 0, 0, 0], n = sum(s), most = Math.max(...s); return { n, share: n ? most / n : 0, front: n ? (s.indexOf(most) + 2) % 4 : -1 }; };
// What speaks for a front at all. The model's own placements are left out where they are what is learned from.
function signs(row, learned, families, own) {
  const p = shares(row.sides.map(s => dot(learned.way, s))), q = shares(row.sides.map(s => dot(learned.shape, s))), i = top(p), side = row.sides[i], down = a => [...a].sort((x, y) => y - x);
  const [a, b] = down(p), [c, d] = down(q), g = row.whole, evidence = t => (t.n > 0.5 ? (t.share - 0.6) * Math.log(1 + t.n) : 0);
  const rest = families.get(familyOf(row.name))?.map((v, k) => v - (k < 4 && row.walls ? weighed(row.walls)[k] : 0)) ?? null;
  return [1, ...g, g[0] > 0.1 && g[1] > 0.1 ? 1 : 0, a, a - b, p[i] - p[(i + 2) % 4], c - d, side[3], side[5], side[8], side[10], side[12], side[4], g[0] * (p[0] + p[2]) + g[1] * (p[1] + p[3]),
    evidence(tally(own ? row.walls : null)), evidence(tally(rest)), (learned.kinds[row.kind] ?? 0.5) * 2 - 1];
}
// One model a hundred rooms repeat says no more than five.
const weighed = w => { const n = sum(w.slice(0, 4)) || 1; return w.slice(0, 4).map(v => v / n * Math.min(5, n)); };
function familiesOf(rows) { const m = new Map(); for (const r of rows) if (r.walls) { const f = m.get(familyOf(r.name)) ?? [0, 0, 0, 0, 0]; weighed(r.walls).forEach((v, i) => { f[i] += v; }); f[4]++; m.set(familyOf(r.name), f); } return m; }
const evenly = list => { const n = new Map(); for (const d of list) n.set(d.of, (n.get(d.of) || 0) + 1); for (const d of list) d.weight = (d.scale ?? 1) / n.get(d.of); return list; };

// rows: { name, kind (the game's own folder), sides, whole (features), walls: how often [+Y, -X, -Y, +X] stood at a wall }.
export function learn(rows) {
  const wayOf = (list, off) => {
    const n = list[0].sides[0].length, w = Array(n).fill(0), all = sum(list.map(d => d.weight));
    for (let it = 0; it < 800; it++) {
      const g = w.map(v => -0.003 * v);
      for (const d of list) { const p = shares(d.sides.map(s => dot(w, s))); for (let i = 0; i < 4; i++) { const e = ((i === d.front ? 1 : 0) - p[i]) * d.weight / all; for (let k = off; k < n; k++) g[k] += e * d.sides[i][k]; } }
      for (let k = off; k < n; k++) w[k] += 1.5 * g[k];
    }
    return w;
  };
  const clear = [], often = [], kinds = {};
  for (const r of rows) {
    const t = tally(r.walls), of = familyOf(r.name);
    if (t.n >= 3 && t.share >= 0.8) clear.push({ sides: r.sides, front: t.front, of });
    if (t.n >= 5 && (t.share >= 0.9 || t.share < 0.6)) { const has = t.share >= 0.9 ? 1 : 0, k = kinds[r.kind] ??= [1, 2]; k[0] += has; k[1]++; often.push({ r, has, of: of + has, scale: has ? 0.6 : 1 }); }
  }
  if (clear.length < 20 || often.length < 20) return null;
  evenly(clear); evenly(often);
  const learned = { way: wayOf(clear, 0), shape: wayOf(clear, 2), kinds: Object.fromEntries(Object.entries(kinds).map(([k, [a, b]]) => [k, a / b])) };
  const families = familiesOf(rows), X = often.map(d => signs(d.r, learned, families, false)), n = X[0].length;
  const mid = Array.from({ length: n }, (_, i) => (i ? mean(X.map(x => x[i])) : 0)), wide = mid.map((m, i) => { const v = i ? mean(X.map(x => (x[i] - m) ** 2)) : 1; return v > 1e-9 ? Math.sqrt(v) : 1; });
  const Z = X.map(x => x.map((v, i) => (v - mid[i]) / wide[i])), w = Array(n).fill(0), all = sum(often.map(d => d.weight));
  for (let it = 0; it < 600; it++) { const g = w.map((v, i) => (i ? -0.02 * v : 0)); often.forEach((d, j) => { const e = (d.has - 1 / (1 + Math.exp(-dot(w, Z[j])))) * d.weight / all; for (let i = 0; i < n; i++) g[i] += e * Z[j][i]; }); for (let i = 0; i < n; i++) w[i] += 0.5 * g[i]; }
  return { ...learned, has: { w, mid, wide }, from: { clear: clear.length, often: often.length } };
}

// ---- one answer ---------------------------------------------------------------------------------------------------
// A place the game gives people at a thing: who sits or lies there looks the way it faces, who stands there looks at its front.
// How much a model's own placements count for or against its having a front, over what its shape and family say.
const OWN = 1;
const RESTS = /_(sit|lying)_/i;
export const frontOfUses = uses => {
  const seen = new Set((uses || []).filter(u => !/^(Animal|hash)_/i.test(u.what) && !/_(noback|ground|lean)/i.test(u.what)).map(u => (Math.round(u.deg / 90) + (RESTS.test(u.what) ? 0 : 2)) % 4));
  return seen.size === 1 ? [...seen][0] : null;
};
// { front: degrees to add to the thing's heading | null (it has none), sure: 0..1, from: 'use' | 'rooms' | 'shape', best }. best is the side to
// take when one has to be taken: the front, or what would be it where 'none' is not certain.
export function judge(row, learned, families = new Map(), uses = null) {
  const used = frontOfUses(uses); if (used !== null) return { front: SIDES[used], sure: 0.97, from: 'use', best: SIDES[used] };
  if (!learned) return null;
  const l = row.sides.map(s => dot(learned.way, s)), t = tally(row.walls), family = families.get(familyOf(row.name));
  if (row.walls) for (let i = 0; i < 4; i++) l[i] += 1.5 * Math.log((row.walls[(i + 2) % 4] + 1) / (t.n + 4) * 4);
  if (family?.[4] > 1) { const n = sum(family.slice(0, 4)) + 4; for (let i = 0; i < 4; i++) l[i] += Math.log((family[(i + 2) % 4] + 1) / n * 4); }
  const x = signs(row, learned, families, true), { w, mid, wide } = learned.has, own = t.n >= 3 ? OWN * (t.share - 0.6) * Math.log(1 + t.n) : 0,
    has = 1 / (1 + Math.exp(-dot(w, x.map((v, i) => (v - mid[i]) / wide[i])) - own)), p = shares(l), i = top(p), from = t.n >= 3 || family?.[4] > 1 ? 'rooms' : 'shape';
  return has > 0.5 ? { front: SIDES[i], sure: has * p[i], from, best: SIDES[i] } : { front: null, sure: 1 - has, from, best: SIDES[i] };
}
// The sides nothing is drawn on: seen from there the thing is a hole or not there.
export const bareSides = look => SIDES.filter((_, i) => { let seen = 0, own = 0; for (let k = 0; k < CELLS; k++) if (look.depth[i * CELLS + k] !== 255) { seen++; if (look.mat[i * CELLS + k] < 128) own++; } return seen ? own / seen < 0.1 : look.triangles > 0 && [0, 1, 2, 3].some(j => j !== i && look.depth.subarray(j * CELLS, (j + 1) * CELLS).some(v => v !== 255)); });

// ---- the file ------------------------------------------------------------------------------------------------------
const FILE = new URL('data/fronts.json', import.meta.url), RAW = new URL('raw/game/', import.meta.url), FROM = ['use', 'rooms', 'shape'];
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
export function buildFronts(problems) {
  const shapes = json(new URL('shapes.json', RAW)), types = json(new URL('types.json', RAW)), names = json(new URL('names.json', RAW))?.names, inside = json(new URL('interior-entities.json', RAW))?.interiors;
  if (!shapes || !types || !names || !inside) { problems.push('raw/game/shapes.json is missing: which way a thing faces is not known. Run node tools/data/extract-assets.mjs uses, then shapes'); return { fronts: 0 }; }
  const uses = json(new URL('uses.json', RAW))?.models ?? {}, walls = countWalls(types, names, inside);
  const rows = shapes.models.map(([name, kind, sides, whole, bare]) => ({ name, kind, sides, whole, bare, walls: walls.get(name) ?? null })), learned = learn(rows), families = familiesOf(rows), models = {}, count = { front: 0, none: 0 };
  // Per model: the side (0..3, less 4 where it has no front), how sure in hundredths, where it comes from, the sides without a surface.
  for (const r of rows) { const a = judge(r, learned, families, uses[r.name]); if (!a) continue; models[r.name] = [a.best / 90 - (a.front === null ? 4 : 0), Math.round(a.sure * 100), FROM.indexOf(a.from), ...(r.bare.length ? [r.bare.map(d => d / 90)] : [])]; count[a.front === null ? 'none' : 'front']++; }
  fs.writeFileSync(FILE, JSON.stringify({ learned, models, uses: Object.fromEntries(Object.entries(uses).filter(([, l]) => l.some(u => !/^(Animal|hash)_/i.test(u.what)))) }));
  return { fronts: rows.length, ...count, ...learned?.from };
}
let kept; const file = () => (kept ??= json(FILE) ?? {});
// Tests bring their own.
export function useFronts(data) { kept = data; }
// What is known of a model's front: { front: degrees from its heading | null (none), best, sure, from, bare: [degrees] }, or null when nothing is.
export function frontOf(name) { const m = file().models?.[String(name).toLowerCase()]; return m ? { front: m[0] < 0 ? null : SIDES[m[0]], best: SIDES[(m[0] + 4) % 4], sure: m[1] / 100, from: FROM[m[2]], bare: (m[3] || []).map(i => SIDES[i]) } : null; }
// Where the game has people sit on a model, lie on it or stand at it: [{ what: the scenario, at: [x, y, z] in its own frame, deg: the way they
// look, from its heading }], or null.
export const usesOf = name => file().uses?.[String(name).toLowerCase()] ?? null;
// What to take off a heading so that the front looks that way: 0 where nothing is known.
export const turnOf = name => (typeof name === 'string' && frontOf(name)?.best) || 0;
// The same for a model the file lacks, from its own model file.
export function frontOfBody(name, body) {
  const look = looksAt(body), f = look && features(look); if (!f || !file().learned) return null;
  const a = judge({ name: String(name), kind: null, ...f, walls: null }, file().learned); return a && { ...a, bare: bareSides(look) };
}
