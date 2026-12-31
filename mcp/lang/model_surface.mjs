// What a model's materials really show: how much of the surface has which tint and which place of the picture. entity.color
// (modules/keep_colour.mjs) needs it to know what "the" color of a thing is: a road sign's yellow plate and not its black symbol,
// the part of a shared picture that is on this model and not the rest. Read from the model's file as vicerpf's `cat` gives
// it: the virtual block, then the physical one. The layout is the one mesh-pack.mjs writes. Nothing here talks to the game.
//
// A tint is a point of the material's own palette, a texture of one row that lies in the model; each corner of a triangle
// names its tint in the blue of its color (slot 24). A palette holds one row of tints for each variant of the prop, one after the other.
const AXES = { 0: [2, 1, 0], 1: [2, 0, 1], 2: [0, 1, 2] }, COLOUR = 24, PICTURE = 28;

function pointers(body, virt) {
  const u32 = o => body.readUInt32LE(o), u16 = o => body.readUInt16LE(o);
  const at = (o, none) => {
    const p = o + 4 <= body.length ? u32(o) : 0, kind = p >>> 28, to = (p & 0xfffffff) + (kind === 6 ? virt : 0);
    if ((kind !== 5 && kind !== 6) || to >= body.length) { if (none !== undefined) return none; throw Error('a pointer in the model leads nowhere: another build of the game?'); }
    return to;
  };
  return { u16, u32, at };
}
// A drawable has its materials at +0x10 and its most detailed level at +0x50. A breakable thing (.zft) keeps its drawable behind a pointer.
function drawableOf(body, { u16, at }) {
  const is = o => { try { const g = at(o + 0x10), n = u16(g + 0x18), list = at(g + 0x10), lod = at(o + 0x50); at(list); return n > 0 && n < 256 && u16(lod + 8) > 0 && u16(lod + 8) < 64 && at(at(at(lod)) + 8) > 0; } catch { return false; } };
  if (is(0)) return 0;
  for (let o = 0x10; o < 0x200; o += 8) { const to = at(o, -1); if (to > 0 && is(to)) return to; }
  throw Error('the model holds no drawable that can be read');
}
// The palettes in the model, by their 64-bit name. A material's slot names its texture, and one of the model's own has the same name.
const nameAt = (body, { at }, o) => { const ref = at(o + 0x30, -1); return ref > 0 && ref + 16 <= body.length ? body.readBigUInt64LE(ref + 8) : 0n; };
function palettesOf(body, virt, p) {
  const out = new Map();
  for (let o = 0; o + 0x40 <= Math.min(virt, body.length); o += 8) {
    const width = p.u16(o + 0x38), format = body[o + 0x3f];
    if (p.u16(o + 0x3a) !== 1 || p.u16(o + 0x3c) !== 1 || body[o + 0x3e] !== 0 || width < 2 || width > 4096 || (format !== 29 && format !== 28) || p.u32(o + 0x18) >>> 28 !== 6) continue;
    const data = p.at(o + 0x18, -1), name = nameAt(body, p, o); if (data < 0 || !name || data + width * 4 > body.length) continue;
    out.set(name, { width, points: Array.from({ length: width }, (_, k) => [...body.subarray(data + k * 4, data + k * 4 + 4)]) });
  }
  return out;
}
function paletteOf(body, p, shader, palettes) {
  const slots = p.at(shader + 0x10, -1); if (slots < 0 || !palettes.size) return null;
  for (let i = 0; i < 40; i++) { const slot = p.at(slots + i * 8, -1), found = slot < 0 ? null : palettes.get(nameAt(body, p, slot)); if (found) return found; }
  return null;
}

// Where the second part begins. In it lie the tables of the meshes, whose places end in 4.0, and pictures may come before them: it begins
// where the model's own pointers to those tables all hit one.
export function secondPart(b) {
  const u32 = o => b.readUInt32LE(o), small = o => { const v = b.readFloatLE(o); return v > 0 && v < 0.01; }, p = pointers(b, 0);
  const table = o => o >= 0x10 && o + 0x80 <= b.length && u32(o + 0x7c) === 0x40800000 && (u32(o) & 255) === 0x42 && small(o + 0x70) && small(o + 0x74) && small(o + 0x78);
  let offs = null; const wanted = () => {
    if (offs) return offs; offs = [];
    try { const lod = p.at(drawableOf(b, p) + 0x50), models = p.at(lod); for (let m = 0; m < p.u16(lod + 8); m++) { const M = p.at(models + m * 8), list = p.at(M + 8); for (let i = 0; i < p.u16(M + 0x10); i++) { const q = p.at(p.at(list + i * 8) + 8, -1); if (q >= 0 && u32(q + 0x18) >>> 28 === 6) offs.push(u32(q + 0x18) & 0xfffffff); } } } catch { /* no drawable: the first table has to do */ }
    return offs;
  };
  let first = -1;
  for (let q = 0x10; q + 0x80 <= b.length; q += 4) if (table(q)) {
    if (first < 0) first = q; const l = wanted(); if (!l.length) return first;
    const low = Math.min(...l), hits = v => v >= 0 && l.every(o => table(v + o)); if (first === q && hits(q)) return q; if (hits(q - low)) return q - low;
  }
  if (first >= 0) return first;
  throw Error('the model holds no points that can be read');
}

// The named parts of a model where they stand at rest: { name, parent, pos, turn: [x, y, z, w] } in the model's own frame. Empty when it has none.
export function partsOf(body, virt) {
  const p = pointers(body, virt), skeleton = p.at(drawableOf(body, p) + 0x18, -1), list = skeleton < 0 ? -1 : p.at(skeleton + 0x28, -1), out = [];
  if (list < 0) return out;
  const spin = ([x, y, z, w], [a, b, c]) => { const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]; return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]; };
  const join = ([x, y, z, w], [a, b, c, d]) => [w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a, w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c];
  for (let i = 0; i < p.u16(skeleton + 0x6c); i++) {
    const o = list + i * 0x50, n = p.at(o + 0x30, -1); if (o + 0x50 > body.length || n < 0) break;
    const f = k => body.readFloatLE(o + k), parent = body.readInt16LE(o + 0x46), up = out[parent], turn = [f(0), f(4), f(8), f(12)], pos = [f(16), f(20), f(24)];
    out.push({ name: body.toString('latin1', n, body.indexOf(0, n)), parent, pos: up ? spin(up.turn, pos).map((v, k) => v + up.pos[k]) : pos, turn: up ? join(up.turn, turn) : turn });
  }
  return out;
}

// Every triangle of the most detailed level: each(material, [A, B, C] in metres, corner numbers, reader of the corner's other slots).
// Used for what a surface shows (readSurface) and for which way a thing faces (knowledge/fronts.mjs).
export function eachTriangle(body, virt, each, materials = Infinity) {
  const p = pointers(body, virt), { u16, u32, at } = p, D = drawableOf(body, p), lod = at(D + 0x50), models = at(lod);
  for (let m = 0; m < u16(lod + 8); m++) {
    const M = at(models + m * 8), geometries = at(M + 8), of = at(M + 0x20, -1);
    for (let i = 0; i < u16(M + 0x10); i++) try {
      const G = at(geometries + i * 8), vb = at(G + 8), mo = at(G + 0x40), decl = at(vb + 0x40), data = at(vb + 0x18), mesh = at(at(mo) + 0x18), into = of < 0 ? 0 : u16(of + i * 2);
      if (into >= materials || !body[decl + 0x104] || body[decl + 0x104] !== 0x10) continue;
      const slot = s => body[decl + 0x104 + s] ? { at: data + u32(decl + s * 4), size: body[decl + 0xd0 + s] } : null, pos = slot(0), ax = AXES[u32(data + 0x6c)]; if (!ax) continue;
      const from = [0, 1, 2].map(k => body.readFloatLE(data + 0x60 + k * 4)), step = [0, 1, 2].map(k => body.readFloatLE(data + 0x70 + k * 4));
      // Two numbers of 24 bits and one of 16: the second one's lowest byte comes first, as mesh-pack.mjs writes them.
      const place = v => { const o = pos.at + v * 8, r = [0, 0, 0]; r[ax[0]] = from[0] + body.readUIntLE(o + 1, 3) * step[0]; r[ax[1]] = from[1] + (body[o] | u16(o + 4) << 8) * step[1]; r[ax[2]] = from[2] + body.readUInt16LE(o + 6) * step[2]; return r; };
      // Groups of triangles: their number, then for each what it holds, the triangles (three 7-bit numbers and their group), and the corners those number.
      const n = u32(mesh) & 0xffff, tris = u32(mesh + 4), heads = mesh + 12, faces = heads + n * 16, refs = faces + tris * 4, first = new Uint32Array(n);
      for (let g = 1; g < n; g++) first[g] = first[g - 1] + (u16(heads + (g - 1) * 16) & 127) + 1;
      if (refs + 2 > body.length) continue;
      for (let t = 0; t < tris; t++) {
        const w = u32(faces + t * 4), g = w >>> 21; if (g >= n) continue;
        const corners = [w & 127, w >>> 7 & 127, w >>> 14 & 127].map(k => u16(refs + (first[g] + k) * 2));
        each(into, corners.map(place), corners, slot);
      }
    } catch (e) { if (!(e instanceof RangeError) && !/leads nowhere/.test(e.message)) throw e; }  // a part of another make (wrecks have some): the rest still counts
  }
}

// Which place of its material's picture each corner shows: [[u, v], ..].
export function pictureAt(body, slot, corners) {
  const pic = slot(PICTURE); if (!pic) return corners.map(() => [0, 0]);
  return corners.map(v => pic.size === 8 ? [body.readFloatLE(pic.at + v * 8), body.readFloatLE(pic.at + v * 8 + 4)] : [body.readInt16LE(pic.at + v * pic.size) / 8192, body.readInt16LE(pic.at + v * pic.size + 2) / 8192]);
}

// [{ index, hash, palette: { width, points: [[r, g, b, a]] } | null, parts: [[tint, area, u, v, u, v, u, v]] a triangle }] by material. hash: of its name.
export function readSurface(body, virt = secondPart(body)) {
  const p = pointers(body, virt), { u16, u32, at } = p, group = at(drawableOf(body, p) + 0x10), list = at(group + 0x10), palettes = palettesOf(body, virt, p), out = [];
  for (let i = 0; i < u16(group + 0x18); i++) out.push({ index: i, hash: u32(at(list + i * 8)), palette: paletteOf(body, p, at(list + i * 8), palettes), parts: [] });
  eachTriangle(body, virt, (material, [A, B, C], corners, slot) => {
    const x = B.map((v, k) => v - A[k]), y = C.map((v, k) => v - A[k]);
    const area = Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]) / 2; if (!(area > 0)) return;
    const col = slot(COLOUR);
    const T = pictureAt(body, slot, corners); out[material].parts.push([col ? body[col.at + corners[0] * col.size + 2] : 0, area, ...T[0], ...T[1], ...T[2]]);
  }, out.length);
  return out;
}
// The share of the surface each tint has: Map tint -> 0..1.
export function tintShares({ parts }) {
  const by = new Map(); let all = 0;
  for (const [tint, area] of parts) { by.set(tint, (by.get(tint) || 0) + area); all += area; }
  return new Map([...by].map(([t, a]) => [t, a / all]).toSorted((x, y) => y[1] - x[1]));
}
// Points spread over the surface, more on a bigger triangle: [[tint, u, v, weight]], about count of them, always the same ones.
export function pointsOn({ parts }, count = 6000) {
  const all = parts.reduce((n, p) => n + p[1], 0), out = []; let seed = 1; const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (const [tint, area, ...t] of parts) { const n = Math.max(1, Math.round(count * area / all)); for (let i = 0; i < n; i++) { let a = next(), b = next(); if (a + b > 1) { a = 1 - a; b = 1 - b; } out.push([tint, t[0] + (t[2] - t[0]) * a + (t[4] - t[0]) * b, t[1] + (t[3] - t[1]) * a + (t[5] - t[1]) * b, area / all / n]); } }
  return out;
}
