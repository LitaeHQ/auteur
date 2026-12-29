// Pushing a garment in under the one over it. Every point of the inner garment that stands outside the outer one, or closer
// under it than the margin, goes inward until it lies under it. What moves takes the cloth around it along, less with every
// centimetre: a collar keeps its fold, and where the outer garment ends the inner one comes out from under it without a step.
import { joaat } from '../natives.mjs';
import { showing } from './clothes_mesh.mjs';
import { layerOf } from '../knowledge/clothes_layers.mjs';

const CELL = 0.03;
export const LINES = [['SKEL_Pelvis', 'SKEL_Spine1', 'SKEL_Spine3', 'SKEL_Spine5', 'SKEL_Neck1', 'SKEL_Head'],
  ...['L', 'R'].flatMap(s => [['UpperArm', 'Forearm', 'Hand'], ['Thigh', 'Calf', 'Foot']].map(l => l.map(b => `SKEL_${s}_${b}`)))].map(l => l.map(b => joaat(b) >>> 0));

// The middle lines of the body, limb by limb: pairs of places. bones: Map of a bone's hash to its matrix.
export function linesOf(bones) {
  const at = h => { const m = bones.get(h); return m && [m[12], m[13], m[14]]; };
  return LINES.map(l => l.slice(1).map((h, i) => [at(l[i]), at(h)]).filter(([a, b]) => a && b));
}
// Which limb carries each point of a garment (an index in LINES), from the bones it hangs on: under the arm the side of the
// trunk is nearer to the arm's middle than to its own.
const LIMB = new Map(LINES.flatMap((l, i) => l.map(h => [h, i])));
export function limbsOf(shape) {
  const of = shape.chain.map(c => { const h = c.find(b => LIMB.has(b)); return h === undefined ? 0 : LIMB.get(h); });
  return shape.parts.map(p => {
    const n = p.points.length / 3, out = new Uint8Array(n), sum = new Float32Array(LINES.length);
    for (let v = 0; v < n; v++) { sum.fill(0); for (let q = 0; q < 8; q++) sum[of[p.joint[v * 8 + q]]] += p.weight[v * 8 + q]; out[v] = sum.indexOf(Math.max(...sum)); }
    return out;
  });
}
const nearest = (p, lines) => {
  let best = Infinity, from = null;
  for (const [a, b] of lines) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l));
    const q = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t], w = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (w < best) { best = w; from = q; }
  }
  return from;
};

// The middle of the limb a point belongs to. What an arm carries before its own joint is still the trunk's: the edge of an armhole.
const middleOf = (q, lines, limb) => {
  const l = lines[limb]?.[0];
  if (limb && l) { const d = [0, 1, 2].map(k => l[1][k] - l[0][k]); if ((q[0] - l[0][0]) * d[0] + (q[1] - l[0][1]) * d[1] + (q[2] - l[0][2]) * d[2] < 0.1 * (d[0] * d[0] + d[1] * d[1] + d[2] * d[2])) limb = 0; }
  if (limb || lines[0].length < 5) return nearest(q, lines[limb]);
  // Shoulders are over the chest and not beside the neck; only a collar goes round the neck.
  const neck = nearest(q, lines[0].slice(3));
  return Math.hypot(q[0] - neck[0], q[1] - neck[1], q[2] - neck[2]) < 0.085 ? neck : nearest(q, lines[0].slice(0, 3));
};

// All points of all parts in one list, with what is outward there. A garment has an outer and an inner face, and a collar
// four: the normals of all of them, turned so that they look away from the body's middle, agree on where out is.
function pointsOf(parts, lines, limbs) {
  const at = [], n = [], where = [];
  parts.forEach((p, k) => {
    for (let i = 0; i < p.ok.length; i++) {
      if (!p.ok[i]) continue;
      const q = [p.points[i * 3], p.points[i * 3 + 1], p.points[i * 3 + 2]], m = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]], c = middleOf(q, lines, limbs[k][i]);
      const s = !c || (q[0] - c[0]) * m[0] + (q[1] - c[1]) * m[1] + (q[2] - c[2]) * m[2] >= 0 ? 1 : -1;
      at.push(q); n.push(m.map(v => v * s)); where.push([k, i]);
    }
  });
  return { at, n, where };
}
// A cell of a grid as one small number: a person is under 1024 cells high and wide.
const cell = (x, y, z) => (x & 1023) << 20 | (y & 1023) << 10 | z & 1023;
const cellsOf = (at, size) => {
  const cells = new Map();
  at.forEach((q, i) => { const k = cell(Math.floor(q[0] / size), Math.floor(q[1] / size), Math.floor(q[2] / size)), l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); });
  return (q, r, each) => {
    const [a, b, c] = q, X = Math.floor((a + r) / size), Y = Math.floor((b + r) / size), Z = Math.floor((c + r) / size), rr = r * r;
    for (let x = Math.floor((a - r) / size); x <= X; x++) for (let y = Math.floor((b - r) / size); y <= Y; y++) for (let z = Math.floor((c - r) / size); z <= Z; z++) {
      const l = cells.get(cell(x, y, z));
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const p = at[l[i]], u = p[0] - a, v = p[1] - b, w = p[2] - c, d = u * u + v * v + w * w;
        if (d <= rr) each(l[i], Math.sqrt(d));
      }
    }
  };
};

// The same for the points among themselves, each asked many times: what is around it is looked up once.
const nearOf = (at, most) => {
  const search = cellsOf(at, 0.025), who = new Array(at.length), far = new Array(at.length);
  return (i, r, each) => {
    if (!who[i]) { const w = [], f = []; search(at[i], most, (j, d) => { w.push(j); f.push(d); }); who[i] = Int32Array.from(w); far[i] = Float32Array.from(f); }
    for (let q = 0, w = who[i], f = far[i]; q < w.length; q++) if (f[q] <= r) each(w[q], f[q]);
  };
};

// The parts of the body a point can count to, a bit each: its own, and eight bits up those it is near, as at the shoulder and
// the hip one garment's sleeve lies on the other's trunk.
const NEAR = 0.12;  // m from the joint
const sidesOf = (q, lines, limb) => {
  let bits = (1 << limb) * 257;
  for (let l = limb || 1; l < lines.length; l++) {
    const j = lines[l]?.[0]?.[0];
    if (j && Math.hypot(q[0] - j[0], q[1] - j[1], q[2] - j[2]) < NEAR) bits |= (1 | 1 << l) << 8;
    if (limb) break;
  }
  return bits;
};
// The same parts with their inner face marked, as what one sees of a jacket when one looks into its collar is no outside, and
// with the parts of the body each point counts to (a sleeve that hangs beside a waistcoat does not come through it) and how far
// out from the middle of the limb it lies.
export function lined(parts, lines, limbs) {
  return parts.map((p, k) => {
    const lining = new Uint8Array(p.ok.length), sides = new Uint16Array(p.ok.length), out = new Float32Array(p.ok.length);
    for (let i = 0; i < lining.length; i++) {
      if (!p.ok[i]) continue;
      const q = [p.points[i * 3], p.points[i * 3 + 1], p.points[i * 3 + 2]], c = middleOf(q, lines, limbs[k][i]);
      sides[i] = sidesOf(q, lines, limbs[k][i]);
      out[i] = c ? Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) : 0;
      if (c && (q[0] - c[0]) * p.normals[i * 3] + (q[1] - c[1]) * p.normals[i * 3 + 1] + (q[2] - c[2]) * p.normals[i * 3 + 2] < 0) lining[i] = 1;
    }
    return { ...p, lining, sides, out };
  });
}

// The outer garments' triangles in a grid. The answer: how far along d from o lies the outside of the cloth there. Cloth
// right under it (a lapel, a pocket) counts with it; what comes after a gap is the far side of the sleeve. sides: the parts of
// the body the point counts to (sidesOf).
const BESIDE = 0.012;  // m: a sleeve and the side of the trunk hang beside each other; only this close does one cover the other
const T = { A: 0, U: 3, V: 6, N: 9, SIZE: 12 };
function clothOf(outers) {
  let most = 0;
  for (const parts of outers) for (const p of parts) most += p.triangles.length / 3;
  // One row of numbers a triangle: a corner, the two edges from it, and its three normals added.
  const cells = new Map(), F = new Float64Array(most * T.SIZE), bits = new Uint16Array(most), asked = new Uint32Array(most);
  let count = 0, turn = 0;
  for (const parts of outers) for (const p of parts) for (let t = 0; t < p.triangles.length; t += 3) {
    const a = p.triangles[t], b = p.triangles[t + 1], c = p.triangles[t + 2], P = p.points, M = p.normals;
    if (!p.ok[a] || !p.ok[b] || !p.ok[c]) continue;
    const o = count * T.SIZE, lo = [0, 0, 0], hi = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const x = P[a * 3 + k], y = P[b * 3 + k], z = P[c * 3 + k];
      F[o + k] = x; F[o + T.U + k] = y - x; F[o + T.V + k] = z - x; F[o + T.N + k] = M[a * 3 + k] + M[b * 3 + k] + M[c * 3 + k];
      lo[k] = Math.floor(Math.min(x, y, z) / CELL); hi[k] = Math.floor(Math.max(x, y, z) / CELL);
    }
    if (hi[0] - lo[0] > 12 || hi[1] - lo[1] > 12 || hi[2] - lo[2] > 12) continue;
    bits[count] = p.sides ? p.sides[a] | p.sides[b] | p.sides[c] : 65535;
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = cell(x, y, z), l = cells.get(k); if (l) l.push(count); else cells.set(k, [count]); }
    count++;
  }
  // rising: the way out is looked along, for the outside of what comes from below.
  return ([ox, oy, oz], [dx, dy, dz], from, to, sides = 65535, rising = false) => {
    const steps = Math.ceil((to - from) / (CELL / 3)), way = rising ? -1 : 1;
    let hits = null, last0 = -1;
    turn++;
    for (let s = 0; s <= steps; s++) {
      const r = from + (to - from) * s / steps, key = cell(Math.floor((ox + dx * r) / CELL), Math.floor((oy + dy * r) / CELL), Math.floor((oz + dz * r) / CELL));
      if (key === last0) continue;
      last0 = key;
      const here = cells.get(key);
      if (!here) continue;
      for (let i = 0; i < here.length; i++) {
        const id = here[i];
        if (asked[id] === turn) continue;
        asked[id] = turn;
        const same = bits[id] & sides, f = id * T.SIZE;
        if (!same) continue;
        if ((F[f + 9] * dx + F[f + 10] * dy + F[f + 11] * dz) * way > -0.6) continue;  // three normals added: 3 is straight out
        const ux = F[f + 3], uy = F[f + 4], uz = F[f + 5], vx = F[f + 6], vy = F[f + 7], vz = F[f + 8];
        const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx, det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const sx = ox - F[f], sy = oy - F[f + 1], sz = oz - F[f + 2], u = (sx * px + sy * py + sz * pz) / det;
        if (u < -0.02 || u > 1.02) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < -0.02 || u + v > 1.02) continue;
        const at = (vx * qx + vy * qy + vz * qz) / det;
        if (at >= from && at <= (same & 255 ? to : BESIDE)) (hits ||= []).push(at);
      }
    }
    if (!hits) return null;
    hits.sort((a, b) => a - b);
    let last = hits[0];
    for (const h of hits) if (h - last < 0.008) last = h; else break;
    return last;
  };
}

// inner: parts as stand() gives them; outers: a list of such; lines from linesOf. Gives how each point has to move (m), part by part.
// With places the other way round: the garment is lifted over what comes through it there, and stays as it is elsewhere.
export function pushUnder(inner, outers, { lines, limbs, skin = [], places = null }, { margin = 0.01, deep = 0.04, still = 0.01, fade = 0.045, rounds = 4, even = 0.04, smooth = 0.025 } = {}) {
  const meet = clothOf(outers), body = skin.length ? clothOf(skin) : null, { at, n, where } = pointsOf(inner, lines, limbs), N = at.length, near = nearOf(at, Math.max(fade, even, smooth));
  const out = n.map((m, i) => {
    const s = [0, 0, 0];
    near(i, even, (j, d) => { const w = 1 - d / (even * 1.2); if (n[j][0] * m[0] + n[j][1] * m[1] + n[j][2] * m[2] > -0.3) for (let k = 0; k < 3; k++) s[k] += n[j][k] * w; });
    const l = Math.hypot(...s);
    return l > 1e-6 ? s.map(v => v / l) : m;
  });
  const lift = places && cellsOf(places, 0.05), here = lift && at.map(q => { let any = false; lift(q, Math.max(0.05, deep), () => { any = true; }); return any; });
  const inward = lift ? out : out.map(m => m.map(v => -v)), index = inner.map(p => new Int32Array(p.ok.length).fill(-1));
  where.forEach(([k, i], j) => { index[k][i] = j; });
  const of = where.map(([k, i]) => inner[k].sides ? inner[k].sides[i] : 65535);
  const needs = (o, d, i) => { if (here && !here[i]) return 0; const h = meet(o, d, -margin, deep, of[i], !!lift); return h === null ? 0 : Math.max(0, h + margin); };
  // Down to the skin and no further, where the game draws skin.
  const most = at.map((q, i) => { const h = body && body(q, inward[i], -0.02, deep + 0.02, of[i]); return h === null || !body ? deep : Math.max(0, Math.min(deep, h - 0.005)); });
  // What has not moved since the last round needs what it needed then, and got.
  let D = new Float32Array(N), went = new Uint8Array(N).fill(1);
  // A flat piece between three good points can still cross a hollow, so the middles are looked at as well, each time from where
  // the points have come to.
  for (let r = 0; r < rounds; r++) {
    const need = new Float32Array(N);
    const now = i => [0, 1, 2].map(k => at[i][k] + inward[i][k] * D[i]);
    const P = at.map((_, i) => now(i));
    let any = 0;
    for (let i = 0; i < N; i++) if (went[i]) { need[i] = needs(P[i], inward[i], i); if (need[i] > 0.0003) any++; }
    inner.forEach((p, k) => {
      for (let t = 0; t < p.triangles.length; t += 3) {
        const [a, b, c] = [index[k][p.triangles[t]], index[k][p.triangles[t + 1]], index[k][p.triangles[t + 2]]];
        if (a < 0 || b < 0 || c < 0 || !(went[a] || went[b] || went[c])) continue;
        for (const [x, y, z] of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
          const d = [0, 1, 2].map(q => inward[a][q] * x + inward[b][q] * y + inward[c][q] * z), l = Math.hypot(...d) || 1;
          const v = needs([0, 1, 2].map(q => P[a][q] * x + P[b][q] * y + P[c][q] * z), d.map(q => q / l), a);
          if (v > 0.0003) { any++; if (x) need[a] = Math.max(need[a], v); if (y) need[b] = Math.max(need[b], v); if (z) need[c] = Math.max(need[c], v); }
        }
      }
    });
    if (!any) break;
    const goal = D.map((v, i) => Math.min(most[i], v + need[i])), next = Float32Array.from(goal);
    for (let i = 0; i < N; i++) if (goal[i] > 0.0002) near(i, fade, (j, d) => { const w = d <= still ? 1 : 1 - (d - still) / (fade - still); const to = Math.min(most[j], goal[i] * w); if (to > next[j]) next[j] = to; });
    went = Uint8Array.from(next, (v, i) => v !== D[i] ? 1 : 0);
    D = next;
  }
  // Neighbours that go different ways or different lengths make wrinkles: each point takes the middle of what is around it,
  // but never less than it needs itself.
  const go = at.map((_, i) => {
    const s = [0, 0, 0];
    let sum = 0;
    near(i, smooth, (j, d) => { const w = 1 - d / (smooth * 1.05); for (let k = 0; k < 3; k++) s[k] += inward[j][k] * D[j] * w; sum += w; });
    const l = Math.hypot(...s) / sum, much = l > most[i] ? most[i] / l : 1;
    return s.map(v => v / sum * much);
  });
  for (let i = 0; i < N; i++) {
    const less = needs([0, 1, 2].map(k => at[i][k] + go[i][k]), inward[i], i);
    if (less > 0.0003) for (let k = 0; k < 3; k++) go[i][k] += inward[i][k] * Math.min(less, Math.max(0, most[i] - Math.hypot(...go[i])));
  }
  return inner.map((p, k) => { const m = new Float32Array(p.ok.length * 3); index[k].forEach((j, i) => { if (j >= 0) for (let c = 0; c < 3; c++) m[i * 3 + c] = go[j][c]; }); return m; });
}
export function pushed(parts, by) {
  return parts.map((p, k) => ({ ...p, points: p.points.map((v, i) => v + by[k][i]) }));
}

// What hangs over clothes is made of hard things (a tank, a pouch, a buckle) and of straps. A strap bends over what lifts it; the
// hard things go as they are, as far as the point that has to go farthest, or they would be blown up like balloons: all of a bag
// together, the pouches round a belt each its own way.
const HARD = 0.045;  // m: thicker than this in every direction is no strap
export function asOne(parts, by, together = true) {
  const up = new Map(), ids = parts.map(p => new Int32Array(p.ok.length)), first = new Map(), boxes = new Map();
  const root = i => { while (up.get(i) !== i) { up.set(i, up.get(up.get(i))); i = up.get(i); } return i; };
  // Points at one place are one point: a mesh is cut open along the seams of its picture.
  parts.forEach((p, k) => { for (let i = 0; i < p.ok.length; i++) { const key = [0, 1, 2].map(c => Math.round(p.points[i * 3 + c] * 2000)).join(); let id = first.get(key); if (id === undefined) { first.set(key, id = first.size); up.set(id, id); } ids[k][i] = id; } });
  parts.forEach((p, k) => { for (let t = 0; t < p.triangles.length; t += 3) { const [a, b, c] = [0, 1, 2].map(j => root(ids[k][p.triangles[t + j]])); up.set(b, a); up.set(root(c), root(a)); } });
  parts.forEach((p, k) => { for (let i = 0; i < p.ok.length; i++) { if (!p.ok[i]) continue; const r = root(ids[k][i]), b = boxes.get(r) || boxes.set(r, [9, 9, 9, -9, -9, -9].map(v => v * 1e6)).get(r); for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], p.points[i * 3 + c]); b[3 + c] = Math.max(b[3 + c], p.points[i * 3 + c]); } } });
  const hard = i => { const b = boxes.get(root(i)); return !!b && [0, 1, 2].every(c => b[3 + c] - b[c] > HARD); };
  // A harness of straps goes round the whole body, and is large in every direction too: what is hard fits beside one.
  const small = i => { const b = boxes.get(root(i)); return [0, 1].every(c => b[3 + c] - b[c] < 0.35); }, solid = new Map();
  const is = i => { const r = root(i); if (!solid.has(r)) solid.set(r, hard(r) && small(r)); return solid.get(r); };
  const go = new Map(), of = i => together ? 0 : root(i);
  parts.forEach((p, k) => { for (let i = 0; i < p.ok.length; i++) {
    const d = by[k].subarray(i * 3, i * 3 + 3), l = Math.hypot(...d);
    if (l && p.ok[i] && is(ids[k][i]) && l > (go.get(of(ids[k][i]))?.l || 0)) go.set(of(ids[k][i]), { l, d });
  } });
  if (!go.size) return by;
  return by.map((d, k) => { const out = Float32Array.from(d); for (let i = 0; i < parts[k].ok.length; i++) { const g = parts[k].ok[i] && is(ids[k][i]) && go.get(of(ids[k][i])); if (g) out.set(g.d, i * 3); } return out; });
}

const isHung = l => ['bag', 'belt'].includes(layerOf(l.category)?.family);
// A whole outfit, from the outside in: each garment goes under those that lie over it, as they lie by then.
// layers: [{ id, shape, parts }]; found: what showing() gave, pairs { a, b } where a shows through b; over(a, b): true where b
// belongs over a whatever the pictures say. With lift, b is lifted over a. Gives [{ id, by, under }] for each garment that has
// to change.
export function settle(layers, found, lines, { over = () => false, ...how } = {}) {
  const below = new Map(), add = (a, b) => (below.get(a) || below.set(a, new Set()).get(a)).add(b);
  const kind = new Map(layers.map(l => [l.id, l.category])), skin = layers.filter(l => l.category === 'skin').map(l => l.body || l.parts).filter(p => p.length);
  for (const f of found) if (!f.lift && kind.get(f.a) !== 'skin' && kind.get(f.b) !== 'skin' && !below.get(f.b)?.has(f.a)) add(f.a, f.b);
  const order = [], state = new Map(), byId = new Map(layers.map(l => [l.id, l]));
  const visit = id => { if (state.has(id)) return; state.set(id, 1); for (const b of below.get(id) || []) visit(b); order.push(id); };
  for (const id of below.keys()) visit(id);
  const lies = new Map(layers.map(l => [l.id, l.parts])), out = [];
  for (const id of order) {
    if (!below.has(id)) continue;
    const l = byId.get(id), under = new Set(below.get(id));
    for (const o of layers) if (o.id !== id && over(l, o)) under.add(o.id);  // out of the one and into the other is no help
    const by = pushUnder(l.parts, [...under].map(b => lies.get(b)), { lines, limbs: limbsOf(l.shape), skin }, how);
    lies.set(id, pushed(l.parts, by));
    out.push({ id, by, under: [...under] });
  }
  for (const id of new Set(found.filter(f => f.lift).map(f => f.b))) {
    const l = byId.get(id), of = found.filter(f => f.lift && f.b === id), places = of.flatMap(f => f.spots.flatMap(s => s.places));
    const lift = pushUnder(lies.get(id), of.map(f => lies.get(f.a)), { lines, limbs: limbsOf(l.shape), places }, how), by = isHung(l) ? asOne(lies.get(id), lift, layerOf(l.category).family === 'bag') : lift;
    lies.set(id, pushed(lies.get(id), by));
    out.push({ id, by, under: [] });
  }
  return { moves: out, lies };
}

// Measure, settle, and measure again: what is pushed under one garment can come out over another. layers as for settle, each
// with its category; over(a, b) says how a seen on top of b is taken ('wrong', 'either', null). by: how far every point of a
// changed garment went, in all. lifted(a, b): b is lifted over a and a is never pushed in. from: below this nothing is done. each: a find smaller than this is left alone.
// tops: which of two lies on the other, from an earlier pose: a belt is not worn over the jacket in one and under it in the next.
// room: false for a pose after the first ones, which gave every layer its room.
// only: the garments that are new; the rest stays as it lies, but for what makes room for those.
// What takes many tries (four tops worn at once) gets fewer of them where the pose is only worked out.
export const amount = found => found.reduce((s, f) => s + f.cm2, 0);
export function untangle(layers, lines, { over, edge, near = () => false, lifted = () => false, from = 0, px = 0.004, passes = 4, enough = 2, each = 0, tops = new Map(), slim = () => false, only = null, room = true, ...how } = {}) {
  // Either may give way only where it is not clear which one lies on top: a tee that hangs over the trousers is not tucked in.
  const kind = new Map(layers.map(l => [l.id, l.category])), either = f => over(kind.get(f.a), kind.get(f.b)) === 'either' && (tops.get(f.a + '|' + f.b) || 0) > (tops.get(f.b + '|' + f.a) || 0) / 4;
  // Skin shows at a sleeve or a shoe in the game's own outfits as well, so only what a push adds to that counts. The same goes
  // for two garments that were on before (only: the ones that are new).
  const had = new Map(), drawn = { frames: new Map(), seen: new WeakMap() }, skin = f => kind.get(f.a) === 'skin', theirs = f => skin(f) || !!only && !only.has(f.a) && !only.has(f.b), of = f => skin(f) ? f.b : f.a + '|' + f.b;
  const see = l => showing(l, { px, drawn, tops, pairs: (a, b) => over(a.category, b.category), slim: (a, b) => slim(a.category, b.category), edge });
  const first = see(layers), before = first.filter(f => !theirs(f)), moves = new Map();
  for (const f of first.filter(theirs)) had.set(of(f), f.cm2);
  const look = l => see(l).map(f => theirs(f) ? { ...f, cm2: f.cm2 - (had.get(of(f)) || 0) } : f).filter(f => f.cm2 > 0.4);
  if (from && before.every(f => f.cm2 < from) || !room && before.every(f => f.cm2 < Math.max(each, enough))) return { before, after: before, moves: [], layers };
  let now = layers, left = before;
  const join = (had, more) => {
    for (const m of more) { const h = had.get(m.id); had.set(m.id, h ? { id: m.id, by: h.by.map((d, k) => d.map((v, j) => v + m.by[k][j])), under: [...new Set([...h.under, ...m.under])] } : m); }
    return had;
  };
  // One try. What goes in under one garment can come to lie inside what is under it (a hoodie pushed under a backpack, and then
  // the trousers show through the hoodie), so those follow before it is judged.
  const attempt = way => {
    const seen = new Set(left.map(f => f.a + '|' + f.b)), gone = new Map();
    let on = now, then = null, next = way;
    for (let i = 0; i < 3 && next.length; i++) {
      const { moves: more, lies } = settle(on, next.map(f => f.spots && !f.push && lifted(kind.get(f.a), kind.get(f.b)) ? { ...f, lift: true } : f), lines, how);
      on = on.map(l => ({ ...l, parts: lies.get(l.id) }));
      join(gone, more);
      then = look(on);
      next = then.filter(f => f.cm2 > 2 && !seen.has(f.a + '|' + f.b));
      next.forEach(f => seen.add(f.a + '|' + f.b));
    }
    return { on, then, gone };
  };
  // Two that hardly keep apart will touch in the next step: every layer gets its room under the one over it first.
  const close = !room ? [] : layers.flatMap(a => layers.filter(b => near(a.category, b.category) && (!only || only.has(a.id) || only.has(b.id))).map(b => ({ a: a.id, b: b.id, cm2: 0 })));
  if (close.length) {
    const { on, then, gone } = attempt([...left, ...close.filter(c => !left.some(f => f.a === c.a && f.b === c.b))]);
    if (amount(then) <= Math.max(1, amount(left))) { join(moves, gone.values()); now = on; left = then; }
  }
  for (let i = 0; i < passes && (each ? left.some(f => f.cm2 >= each) : amount(left) > enough); i++) {
    // Of two families (a trouser leg and a shoe) either may give way: when the one makes it no better, the other is tried.
    // And a pair that cannot be helped must not keep the rest from being helped.
    // Where there is no room below (the skin), the outer one is lifted a little.
    // What hangs can be lifted only so far; then the cloth goes in under the strap.
    const ways = [left, left.some(f => lifted(kind.get(f.a), kind.get(f.b))) && left.map(f => ({ ...f, push: true })), left.map(f => ({ ...f, lift: true })), left.some(either) && left.map(f => either(f) ? { ...f, a: f.b, b: f.a } : f), !each && left.length > 1 && left.slice(0, 1), !each && left.length > 1 && left.slice(1)].filter(Boolean);
    let best = null;
    for (const way of ways) {
      const a = attempt(way);
      if (amount(a.then) < amount((best || { then: left }).then)) best = a;
      if (best && amount(best.then) < amount(left) * 0.4) break;
    }
    if (!best || amount(best.then) > amount(left) * 0.9) break;  // another push only shifts it
    join(moves, best.gone.values());
    now = best.on; left = best.then;
  }
  return { before, after: left, moves: [...moves.values()], layers: now };
}

// The same move for another file of the same garment, which has more or fewer points: each takes it from the points around it.
export function moverOf(parts, by) {
  const at = [], go = [];
  parts.forEach((p, k) => { for (let i = 0; i < p.ok.length; i++) if (p.ok[i]) { at.push([p.points[i * 3], p.points[i * 3 + 1], p.points[i * 3 + 2]]); go.push([by[k][i * 3], by[k][i * 3 + 1], by[k][i * 3 + 2]]); } });
  const near = cellsOf(at, 0.02);
  return q => {
    for (const r of [0.012, 0.03, 0.07]) {
      const s = [0, 0, 0];
      let sum = 0;
      near(q, r, (j, d) => { const w = 1 / (d + 0.0002); for (let k = 0; k < 3; k++) s[k] += go[j][k] * w; sum += w; });
      if (sum) return Math.hypot(...s) / sum < 0.0001 ? null : q.map((v, k) => v + s[k] / sum);
    }
    return null;
  };
}
