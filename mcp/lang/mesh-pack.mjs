// Writing a shape into a prop model of the game, in place: the vertices, the triangles and the bounds of its most
// detailed level become the shape's, and every buffer keeps its size and place, so the packed pieces keep theirs.
//
// The layout is the one vicerpf documents (docs/FORMAT.md, "Models", MIT licence); the code is Auteur's. The model comes
// as vicerpf's `cat --loose` gives it, without its 16-byte header: the virtual block, then the physical one.
//
// Each group of triangles (a meshlet) says in 8 bytes and a radius where it is, and the game leaves out a group whose
// sphere it cannot see: outside the picture, or behind something, the shape's own walls included. The sphere's middle is
// three 12-bit numbers (bits 0, 12 and 32), 0 to 4095 for -128 to 128 m; the radius is a half float, measured from the
// middle as rounded. The other 28 bits say which way the triangles face, 0 for every way. Read from the game's own
// props: 2,157 of 2,157 spheres hold all their vertices this way.
const REACH = 128, STEPS = 4095, middleOf = f => f / STEPS * 2 * REACH - REACH;
// A half float that is not smaller than v.
export function halfAbove(v) {
  if (!(v > 0)) return 0;
  const e = Math.max(-14, Math.min(15, Math.floor(Math.log2(v)))), m = Math.ceil((v / 2 ** e - 1) * 1024 - 1e-9);
  if (v < 2 ** -14) return Math.ceil(v / 2 ** -24);
  return v > 65504 ? 0x7bff : ((e + 15) << 10) + m;  // a full mantissa runs over into the next power, as it should
}
export const halfValue = h => { const e = h >> 10 & 31, m = h & 1023; return e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24; };
// { field: [x, y, z], radius (half float) } of the sphere that holds these points.
export function sphereOf(points) {
  const mid = [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (const p of points) { lo = Math.min(lo, p[k]); hi = Math.max(hi, p[k]); } return (lo + hi) / 2; });
  const field = mid.map(v => Math.max(0, Math.min(STEPS, Math.round((v + REACH) / (2 * REACH) * STEPS)))), c = field.map(middleOf);
  return { field, radius: halfAbove(points.reduce((m, p) => Math.max(m, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])), 0) * 1.0005 + 1e-4) };
}

function reader(body, virt) {
  const u16 = o => body.readUInt16LE(o), u32 = o => body.readUInt32LE(o);
  const at = o => { const p = u32(o), kind = p >>> 28, to = (p & 0xfffffff) + (kind === 6 ? virt : 0); if (kind !== 5 && kind !== 6 || to >= body.length) throw Error('a pointer in the model leads nowhere: another build of the game?'); return to; };
  return { u16, u32, at };
}
// Where everything of the most detailed level lies, and how much it can hold.
export function readModel(body, virt) {
  const { u16, u32, at } = reader(body, virt), list = at(0x50), models = at(list), geometries = [], boxes = [];
  for (let m = 0; m < u16(list + 8); m++) {
    const M = at(models + m * 8), g = at(M + 8), n = u16(M + 0x10);
    boxes.push({ at: at(M + 0x18), count: n === 1 ? 1 : n + 1 });
    for (let i = 0; i < n; i++) {
      const G = at(g + i * 8), vb = at(G + 8), mo = at(G + 0x40), decl = at(vb + 0x40), mb = at(mo), slots = {};
      for (let s = 0; s < 52; s++) if (body[decl + 0x104 + s]) slots[s] = { at: u32(decl + s * 4), size: body[decl + 0xd0 + s], format: body[decl + 0x104 + s] };
      const data = at(vb + 0x18), length = u32(vb + 8) * (u16(vb + 12) & 0xfff), all = Object.values(slots).sort((a, b) => a.at - b.at);
      const vertices = Math.min(...all.map((s, k) => Math.floor(((all[k + 1]?.at ?? length) - s.at) / s.size)));
      geometries.push({ data, slots, vertices, object: mo, buffer: mb, meshlets: at(mb + 0x18), room: u32(mb + 8) * 4, triangles: u16(mo + 10), axis: u32(data + 0x6c) });
    }
  }
  return { geometries, boxes };
}
// Triangles in groups of at most 128 that name at most 128 vertices, neighbours together.
export function groups(faces, vertices) {
  const by = Array.from({ length: vertices }, () => []);
  faces.forEach((t, i) => { for (const v of t) by[v].push(i); });
  const done = new Uint8Array(faces.length), out = [];
  let next = 0;
  while (next < faces.length) {
    if (done[next]) { next++; continue; }
    const refs = new Map(), tris = [], wait = [next];
    const take = i => { const t = faces[i], fresh = t.filter(v => !refs.has(v)); if (refs.size + fresh.length > 128) return false; for (const v of fresh) refs.set(v, refs.size); tris.push(t.map(v => refs.get(v))); done[i] = 1; for (const v of t) for (const j of by[v]) if (!done[j]) wait.push(j); return true; };
    for (let k = 0; tris.length < 128;) {
      while (k < wait.length && done[wait[k]]) k++;
      if (k < wait.length) { if (!take(wait[k])) k++; continue; }
      while (next < faces.length && done[next]) next++;
      if (next >= faces.length || !take(next)) break;
    }
    out.push({ refs: [...refs.keys()], tris });
  }
  return out;
}
export const bytesFor = list => 12 + list.reduce((s, m) => s + 16 + m.tris.length * 4 + m.refs.length * 2, 0);

const octahedral = ([x, y, z]) => {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let a = x / l, b = y / l;
  if (z < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
  const q = v => Math.max(0, Math.min(1023, Math.round((v + 1) / 2 * 1023)));
  return (0x80000000 | q(a) | q(b) << 10) >>> 0;
};
function writeMeshlets(body, g, list, at) {
  const tris = list.reduce((s, m) => s + m.tris.length, 0), refs = list.reduce((s, m) => s + m.refs.length, 0), need = bytesFor(list);
  if (need > g.room || list.length > 2047 || tris > 0xffff) throw Error(`the shape needs ${need} bytes of triangles, the donor has room for ${g.room}`);
  let o = g.meshlets, r = 0, t = 0;
  body.fill(0, o, o + g.room);
  body.writeUInt32LE((0x80000000 | list.length) >>> 0, o); body.writeUInt32LE(tris, o + 4); body.writeUInt32LE(refs, o + 8);
  o += 12;
  for (const m of list) {
    const { field: [x, y, z], radius } = sphereOf(at ? m.refs.map(v => at[v]) : [[0, 0, 0]]);
    body.writeUInt16LE((m.tris.length - 1) << 7 | (m.refs.length - 1), o); body.writeUInt16LE(radius, o + 2);
    body.writeUInt16LE(r & 0xffff, o + 4); body.writeUInt16LE(t & 0xffff, o + 6);
    body.writeUInt32LE((x | y << 12) >>> 0, o + 8); body.writeUInt32LE(z, o + 12);
    o += 16; r += m.refs.length; t += m.tris.length;
  }
  list.forEach((m, i) => { for (const [a, b, c] of m.tris) { body.writeUInt32LE((a | b << 7 | c << 14 | i << 21) >>> 0, o); o += 4; } });
  for (const m of list) for (const v of m.refs) { body.writeUInt16LE(v, o); o += 2; }
  body.writeUInt16LE(list.length, g.object + 8); body.writeUInt16LE(tris, g.object + 10);
  body.writeUInt32LE((refs << 8 | body[g.object + 12]) >>> 0, g.object + 12);
  body.writeUInt32LE(Math.ceil(need / 4), g.buffer + 8);
}
// shape: { p, n, t, list } in the game's axes (x right, y front, z up), one normal and one uv a vertex; list from groups().
export function writeModel(source, virt, shape) {
  const body = Buffer.from(source), { geometries, boxes } = readModel(body, virt);
  const main = geometries.reduce((m, g) => g.triangles > m.triangles ? g : m), n = shape.p.length;
  if (n > main.vertices) throw Error(`the shape has ${n} vertices, the donor room for ${main.vertices}`);
  const lo = [0, 1, 2].map(k => shape.p.reduce((m, v) => Math.min(m, v[k]), Infinity)), hi = [0, 1, 2].map(k => shape.p.reduce((m, v) => Math.max(m, v[k]), -Infinity));
  const { data, slots } = main, pos = slots[0], order = { 0: [2, 1, 0], 1: [2, 0, 1], 2: [0, 1, 2] }[main.axis], most = [0xffffff, 0xffffff, 0xffff];
  if (pos?.format !== 0x10 || !order) throw Error('the donor packs its positions another way');
  // The three offsets and scales belong to the fields A, B and C, which hold the axes in this order.
  const scale = order.map((k, f) => Math.max(hi[k] - lo[k], 1e-5) / most[f]);
  order.forEach((k, f) => { body.writeFloatLE(lo[k], data + 0x60 + f * 4); body.writeFloatLE(scale[f], data + 0x70 + f * 4); });
  for (let i = 0; i < n; i++) {
    const [a, b, c] = order.map((k, f) => Math.max(0, Math.min(most[f], Math.round((shape.p[i][k] - lo[k]) / scale[f])))), o = data + pos.at + i * 8;
    body.writeUInt32LE(((a << 8) | (b & 0xff)) >>> 0, o);
    body.writeUInt16LE(b >>> 8, o + 4); body.writeUInt16LE(c, o + 6);
  }
  for (const [s, slot] of Object.entries(slots)) for (let i = 0; i < n; i++) {
    const o = data + slot.at + i * slot.size, k = Number(s);
    if (k === 4) {
      if (slot.format === 0x29) body.writeUInt32LE(octahedral(shape.n[i]), o);
      else if (slot.format === 6) shape.n[i].forEach((v, q) => body.writeFloatLE(v, o + q * 4));
      else throw Error('the donor packs its normals another way');
    } else if (k >= 24 && k <= 26 && slot.size === 4) body.writeUInt32LE(0xffffffff, o);
    else if (k >= 28 && k <= 31) shape.t[i].forEach((v, q) => slot.size === 8 ? body.writeFloatLE(v, o + q * 4) : body.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 8192))), o + q * 2));
  }
  writeMeshlets(body, main, shape.list, shape.p);
  // Other materials of the donor draw nothing: one triangle without a surface.
  for (const g of geometries) if (g !== main) writeMeshlets(body, g, [{ refs: [0], tris: [[0, 0, 0]] }]);
  for (const b of boxes) for (let i = 0; i < b.count; i++) [...lo, lo[0], ...hi, hi[0]].forEach((v, q) => body.writeFloatLE(v, b.at + i * 32 + q * 4));
  const mid = lo.map((v, k) => (v + hi[k]) / 2), radius = Math.hypot(...lo.map((v, k) => (hi[k] - v) / 2));
  [...mid, radius].forEach((v, q) => body.writeFloatLE(v, 0x20 + q * 4));
  lo.forEach((v, q) => body.writeFloatLE(v, 0x30 + q * 4)); hi.forEach((v, q) => body.writeFloatLE(v, 0x40 + q * 4));
  // The most detailed level at every distance: the others still draw the donor.
  if (![0x70, 0x74, 0x78, 0x7c].some(o => body.readFloatLE(o) > 9000)) throw Error('the model\'s detail distances are not where they were');
  for (const o of [0x70, 0x74, 0x78, 0x7c]) body.writeFloatLE(9998, o);
  return body;
}
