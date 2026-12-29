// The shapes of clothes, stood the way a person stands, and where one of them shows through another.
//
// A garment's file holds its shape in the pose it was made in, and for every point up to eight bones that carry it. Most of
// those bones are the body's own. The rest are the garment's helpers: small bones that hang on a body bone and push the
// cloth out. The file has their place on that bone, which vicerpf's glTF leaves out, so it is read from the file itself.
// With the bones as the game drew them last (clothes.bones) every point is then where it is on the screen, to a millimetre.
import fs from 'node:fs';
import path from 'node:path';
import { threadId } from 'node:worker_threads';
import v8 from 'node:v8';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { joaat, modelKey } from '../natives.mjs';
import { fileOf, listOf, piecesOf, regionsOf, swings } from './clothes_pack.mjs';
import { openRaw, shapeIn } from './clothes_read.mjs';
import { readKit } from './clothes_kit.mjs';

const exec = promisify(execFile);
const VERSION = 6;
const MODELS = 'packs.rpf/packs/base/models';
const hashOf = name => /^[0-9a-f]{8}$/.test(name) ? parseInt(name, 16) : joaat(name) >>> 0;
export const keyOf = name => modelKey(name).toString(16).toUpperCase().padStart(16, '0');

// ---- 4 by 4 matrices, column by column as glTF keeps them ---------------------------------------------------------------
export function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export function inverse(m) {
  // Turned and moved, and at most scaled: the inverse of the 3 by 3 part, then the move taken back.
  const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  const n = [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
  const t = [m[12], m[13], m[14]];
  return [n[0], n[1], n[2], 0, n[3], n[4], n[5], 0, n[6], n[7], n[8], 0,
    -(n[0] * t[0] + n[3] * t[1] + n[6] * t[2]), -(n[1] * t[0] + n[4] * t[1] + n[7] * t[2]), -(n[2] * t[0] + n[5] * t[1] + n[8] * t[2]), 1];
}
export function fromTurn([x, y, z, w], t) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, t[0], t[1], t[2], 1];
}
// A bone as clothes.bones gives it: [index, x, y, z, a, b, c, and its size along its axes], turned by c about z, then a about x,
// then b about y (radians). A broad man is made of larger bones, not of other shapes.
export function fromBone([, x, y, z, a, b, c, ...size]) {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return sized([cc * cb - sc * sa * sb, sc * cb + cc * sa * sb, -ca * sb, 0, -sc * ca, cc * ca, sa, 0, cc * sb + sc * sa * cb, sc * sb - cc * sa * cb, ca * cb, 0, x, y, z, 1], size);
}
export const sized = (m, size) => size?.length === 3 ? m.map((v, i) => i < 12 ? v * size[i >> 2] : v) : m;

// ---- Files ----------------------------------------------------------------------------------------------------------------
const TYPES = { 5120: [1, 'getInt8'], 5121: [1, 'getUint8'], 5122: [2, 'getInt16'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
export function readGlb(file) {
  const b = fs.readFileSync(file), size = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + size)), start = 28 + size;
  const view = new DataView(b.buffer, b.byteOffset);
  const read = i => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = WIDTH[a.type], [bytes, get] = TYPES[a.componentType];
    const out = new Float64Array(a.count * n), from = start + (v.byteOffset || 0) + (a.byteOffset || 0), step = v.byteStride || n * bytes;
    const by = a.normalized ? 1 / (2 ** (bytes * 8) - 1) : 1;
    for (let q = 0; q < a.count; q++) for (let c = 0; c < n; c++) out[q * n + c] = view[get](from + q * step + c * bytes, true) * by;
    return out;
  };
  return { json, read };
}

// The bones a file brings itself: a record of 0x50 bytes has its turn, its place, its name, a size of 1, 1, 1 and the bone it hangs on.
export function helpersOf(bytes) {
  const out = new Map(), ONE = 0x3F800000;
  for (let o = 0x1C; o + 20 <= bytes.length; o += 4) {
    if (bytes.readUInt32LE(o + 4) !== ONE || bytes.readUInt32LE(o + 8) !== ONE || bytes.readUInt32LE(o + 12) !== ONE) continue;
    const f = i => bytes.readFloatLE(o - 0x1C + i * 4), q = [f(0), f(1), f(2), f(3)], t = [f(4), f(5), f(6)], h = bytes.readUInt32LE(o);
    if (!h || out.has(h) || Math.abs(Math.hypot(...q) - 1) > 0.01 || !t.every(x => Math.abs(x) < 4)) continue;
    out.set(h, { parent: bytes.readUInt32LE(o + 16), local: fromTurn(q, t) });
  }
  return out;
}

// glTF has y up, and vicerpf turns every bone's own axes along with the model's. The game's bones, and what the helpers'
// records say about their place on them, are in the axes of the file: this turns a bone back.
const OWN_AXES = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];

export function openShapes({ exe, game, dir }) {
  const root = game.replaceAll('\\', '/'), made = new Map(), raw = openRaw({ game, dir });
  const stamp = () => { const s = fs.statSync(root + '/packs.rpf'); return `${VERSION}|${root}|${s.size}|${s.mtimeMs}`; };
  const run = async (...args) => (await exec(exe, args, { maxBuffer: 1 << 28, windowsHide: true, encoding: 'buffer' })).stdout;
  // What takes seconds to find out is kept; another game folder or a game update starts anew.
  const kept = async (name, make) => {
    const file = path.join(dir, name + '.bin'), now = stamp();
    try { const k = v8.deserialize(fs.readFileSync(file)); if (k.stamp === now) return k.value; } catch { /* not there yet */ }
    const value = await make();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const part = `${file}.${process.pid}-${threadId}.part`;
    fs.writeFileSync(part, v8.serialize({ stamp: now, value }));
    fs.renameSync(part, file);
    return value;
  };
  const once = (key, make) => { if (!made.has(key)) made.set(key, make().catch(e => { made.delete(key); throw e; })); return made.get(key); };

  // Every garment file by the number the game names it with: { name, archive }.
  const files = () => once('files', () => kept('files', async () => {
    const out = new Map();
    for (const line of (await run('find', root, '*metaped*/*.zdd')).toString('latin1').split(/\r?\n/)) {
      const m = /^(.*)\/([^/]+)\.zdd\s*$/.exec(line.trim());
      if (m) out.set(/^[0-9a-f]{16}$/.test(m[2]) ? m[2].toUpperCase() : keyOf(m[2]), { name: m[2], archive: m[1] });
    }
    return out;
  }));

  const convert = async (args) => {
    const to = fs.mkdtempSync(path.join(fs.mkdirSync(dir, { recursive: true }) || dir, 'x'));
    try {
      await run('convert', ...args, '--out', to);
      const found = fs.readdirSync(to, { recursive: true }).map(String).find(f => f.endsWith('.glb'));
      if (!found) throw Error('no shape came out of ' + args[0]);
      return readGlb(path.join(to, found));
    } finally { fs.rmSync(to, { recursive: true, force: true }); }
  };

  // Where the bones of a body are in the pose clothes are made in. Any garment that hangs on the skeleton shows it.
  const body = async sex => (await skeleton(sex)).rest;
  const skeleton = sex => once('body-' + sex, () => kept('body-' + sex, async () => {
    const any = sex === 'men' ? 'tshirtcrewneck_mr1_' : 'tshirtcrewneck_fr1_', list = await files();
    const one = [...list.values()].find(f => f.name.startsWith(any) && f.name.endsWith('_full'));
    const { json, read } = await convert([`${root}/${one.archive}`, '--join', one.name + '.zdd', '--skeleton', `${root}/${MODELS}/metaped_fragments.rpf/ambient_${sex === 'men' ? '' : 'fe'}malebody.zft`]);
    const own = helpersOf(await run('cat', `${root}/${one.archive}/${one.name}.zdd`)), skin = json.skins[0], ib = read(skin.inverseBindMatrices), rest = new Map(), up = new Map();
    skin.joints.forEach((n, i) => { const h = hashOf(json.nodes[n].name); if (!own.has(h)) rest.set(h, mul(inverse(ib.subarray(i * 16, i * 16 + 16)), OWN_AXES)); });
    for (const n of json.nodes) for (const c of n.children || []) if (n.name && json.nodes[c].name) up.set(hashOf(json.nodes[c].name), hashOf(n.name));
    return { rest, up };
  }));

  // One garment: its points, its triangles by part, and for each bone what takes a point from the made pose to that bone.
  const shape = async key => {
    key = String(key).replace(/^0x/i, '').toUpperCase().padStart(16, '0');
    if (made.size > 120 && !made.has(key)) made.delete([...made.keys()].find(k => /^[0-9A-F]{16}$/.test(k)));  // the file has it
    return await once(key, async () => {
      const f = (await files()).get(key);
      if (!f) return null;
      return await kept('shapes/' + f.name, async () => {
        const [{ rest, up }, read] = await Promise.all([skeleton(/_mr\d|_mo_|_mb_/.test(f.name) ? 'men' : 'women'), direct(f).catch(() => converted(f))]);
        const { bytes, swings, parts } = read, own = helpersOf(bytes), at = new Map();
        if (!parts.length) return { name: f.name, parts: [], bones: [], back: new Float64Array(0) };
        const restOf = (h, deep = 0) => {
          if (at.has(h)) return at.get(h);
          let m = rest.get(h) || null;
          if (!m && own.has(h) && deep < 12) { const up = restOf(own.get(h).parent, deep + 1); m = up && mul(up, own.get(h).local); }
          at.set(h, m); return m;
        };
        const { bones } = read, back = new Float64Array(bones.length * 16), known = bones.map((h, i) => { const m = restOf(h); if (m) back.set(inverse(m), i * 16); return !!m; });
        // A bone nobody knows the place of carries nothing.
        for (const { joint, weight } of parts) for (let i = 0; i < joint.length; i++) if (!known[joint[i]]) joint[i] = weight[i] = 0;
        // The bone each one hangs on, and that one, up to the hips: which limb a point belongs to.
        const chain = bones.map(h => { const out = [h]; for (let b = h; out.length < 40;) { b = own.get(b)?.parent ?? up.get(b); if (!b) break; out.push(b); } return out; });
        return { name: f.name, parts, bones, chain, back, swings, lost: bones.filter((_, i) => !known[i]).length };
      });
    });
  };
  // Its points, bones and triangles, read from the file itself in milliseconds; what is made another way is converted, in seconds.
  const direct = async f => { const { about, body } = await raw.file(`${f.archive}/${f.name}.zdd`); return { bytes: body, swings: swings(body, about.virtual) > 0, ...shapeIn(body, about.virtual) }; };
  const converted = async f => {
    const [{ json, read }, { body: bytes, virt }] = await Promise.all([convert([`${root}/${f.archive}/${f.name}.zdd`]), fileOf(run, root, f)]), marks = regionsOf(bytes, virt), skin = json.skins?.[0];
    const parts = !skin ? [] : json.meshes[0].primitives.map((p, k) => {
      const P = read(p.attributes.POSITION), n = P.length / 3, joint = new Uint16Array(n * 8), weight = new Float32Array(n * 8);
      for (const [k, base] of [['0', 0], ['1', 4]]) {
        if (p.attributes['JOINTS_' + k] === undefined) continue;
        const J = read(p.attributes['JOINTS_' + k]), W = read(p.attributes['WEIGHTS_' + k]);
        for (let v = 0; v < n; v++) for (let q = 0; q < 4; q++) { joint[v * 8 + base + q] = J[v * 4 + q]; weight[v * 8 + base + q] = W[v * 4 + q]; }
      }
      return { points: Float32Array.from(P), normals: Float32Array.from(read(p.attributes.NORMAL)), joint, weight, triangles: Uint32Array.from(read(p.indices)), ...(marks[k]?.length === n && { region: marks[k] }) };
    });
    return { bytes, swings: swings(bytes, virt) > 0, bones: skin ? skin.joints.map(n => hashOf(json.nodes[n].name)) : [], parts };
  };
  // Every piece of clothing the game's files name, by its number (clothes_kit.mjs): 66,000 of them, in the list of the shops
  // and in a file for each ready-made Look.
  const kits = () => once('kits', () => kept('kits', async () => {
    const to = fs.mkdtempSync(path.join(fs.mkdirSync(dir, { recursive: true }) || dir, 'x'));
    try {
      const [list] = await Promise.all([run('cat', `${root}/packs.rpf/packs/base/data/character_kits_streamed.zmt`), run('extract', `${root}/packs.rpf`, '-r', '-p', '*.zkit', '-o', to)]), out = readKit(list);
      for (const f of fs.readdirSync(to, { recursive: true }).map(String)) if (f.endsWith('.zkit')) readKit(fs.readFileSync(path.join(to, f)), out);
      return out;
    } finally { fs.rmSync(to, { recursive: true, force: true }); }
  }));
  // A garment's file as it lies in the archive, to make a copy of (clothes_pack.mjs).
  const loose = f => kept('loose/' + f.name, async () => {
    const outer = f.archive.slice(0, f.archive.indexOf('.rpf') + 4), starts = once('starts-' + outer, () => kept('starts-' + outer, async () => new Map([...await listOf(run, `${root}/${outer}`)].filter(([p]) => p.endsWith('.rpf')).map(([p, l]) => [p, JSON.parse(l).offset]))));
    try { const [at, { about, body }] = await Promise.all([starts, raw.file(`${f.archive}/${f.name}.zdd`)]); return { store: outer, virt: about.virtual, pieces: piecesOf(about, at.get(f.archive), body.length), body }; } catch { return await fileOf(run, root, f); }
  });
  return { files, body, skeleton, shape, kits, loose };
}

// ---- Standing the shape in the pose ------------------------------------------------------------------------------------------
// bones: Map of a bone's hash to its matrix now. Points whose bones the person has not are left out with their triangles.
// hidden: the regions the game leaves out (drawnOf).
export function stand(shape, bones, hidden = null) {
  const m = new Float64Array(shape.bones.length * 16), has = shape.bones.map((h, i) => { const now = bones.get(h); if (now) m.set(mul(now, shape.back.subarray(i * 16, i * 16 + 16)), i * 16); return !!now; });
  return shape.parts.map(p => {
    const n = p.points.length / 3, out = new Float32Array(n * 3), turned = new Float32Array(n * 3), ok = new Uint8Array(n);
    for (let v = 0; v < n; v++) {
      const x = p.points[v * 3], y = p.points[v * 3 + 1], z = p.points[v * 3 + 2], nx = p.normals[v * 3], ny = p.normals[v * 3 + 1], nz = p.normals[v * 3 + 2];
      let X = 0, Y = 0, Z = 0, NX = 0, NY = 0, NZ = 0, sum = 0;
      for (let q = 0; q < 8; q++) {
        const w = p.weight[v * 8 + q];
        if (!w) continue;
        const j = p.joint[v * 8 + q];
        if (!has[j]) continue;
        const o = j * 16;
        X += w * (m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12]); Y += w * (m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13]); Z += w * (m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]);
        NX += w * (m[o] * nx + m[o + 4] * ny + m[o + 8] * nz); NY += w * (m[o + 1] * nx + m[o + 5] * ny + m[o + 9] * nz); NZ += w * (m[o + 2] * nx + m[o + 6] * ny + m[o + 10] * nz);
        sum += w;
      }
      if (sum < 0.5) continue;
      ok[v] = 1;
      out[v * 3] = X / sum; out[v * 3 + 1] = Y / sum; out[v * 3 + 2] = Z / sum;
      const l = Math.hypot(NX, NY, NZ) || 1;
      turned[v * 3] = NX / l; turned[v * 3 + 1] = NY / l; turned[v * 3 + 2] = NZ / l;
    }
    return { points: out, normals: turned, ok, triangles: hidden?.size && p.region ? seenOf(p, hidden) : p.triangles };
  });
}

// A way every point goes in the pose, as the way it goes in the file: back through the bones that carry it.
export function unpose(shape, bones, by) {
  const m = shape.bones.map((h, i) => { const now = bones.get(h); return now && mul(now, shape.back.subarray(i * 16, i * 16 + 16)); });
  return shape.parts.map((p, k) => {
    const out = new Float32Array(by[k].length);
    for (let v = 0; v < p.points.length / 3; v++) {
      const x = by[k][v * 3], y = by[k][v * 3 + 1], z = by[k][v * 3 + 2];
      if (!x && !y && !z) continue;
      const t = new Array(16).fill(0);
      let sum = 0;
      for (let q = 0; q < 8; q++) { const w = p.weight[v * 8 + q], b = w && m[p.joint[v * 8 + q]]; if (b) { for (let c = 0; c < 11; c++) t[c] += w * b[c]; sum += w; } }
      if (sum < 0.5) continue;
      for (let c = 0; c < 11; c++) t[c] /= sum;
      t[15] = 1;
      const i = inverse(t);
      if (!i.every(Number.isFinite)) continue;
      out[v * 3] = i[0] * x + i[4] * y + i[8] * z; out[v * 3 + 1] = i[1] * x + i[5] * y + i[9] * z; out[v * 3 + 2] = i[2] * x + i[6] * y + i[10] * z;
    }
    return out;
  });
}
const seenOf = (p, hidden) => p.triangles.filter((_, i) => { const t = i - i % 3; return !(hidden.has(p.region[p.triangles[t]]) && hidden.has(p.region[p.triangles[t + 1]]) && hidden.has(p.region[p.triangles[t + 2]])); });

// ---- Looking for what shows through --------------------------------------------------------------------------------------------
// The clothes are drawn into depth pictures from all sides, each layer by itself. Where layer A is what one sees, while the
// outer side of another layer B lies just behind it, A stands on top of B there. A shirt collar over a jacket does that too, and
// so does a shirt over trousers. What goes through is an island: a spot of A with B in view around it.
const DEEP = 0.045;     // m: B further behind A than this is another part of the body
const SUNK = 0.08;      // m: the same for a strap, which lies deep in a thick jacket
const STEP = 0.015;     // m: a step this deep in one garment from one pixel to the next is an edge of it
const BESIDE = 0.012;   // m: the same for a sleeve and the side of the trunk, which hang beside each other (lined in clothes_push.mjs)
const LEAST = 0.0006;   // m: closer than this the two lie on each other, and which one is seen is chance
export const around = () => {
  const out = [];
  for (let i = 0; i < 8; i++) out.push([i * 45, 0]);
  for (let i = 0; i < 4; i++) out.push([i * 90 + 45, 38], [i * 90, -30]);
  return out.concat([[0, 80]]);
};
const depthOf = (parts, axes, box, px, w, h) => {
  const depth = new Float32Array(w * h).fill(Infinity), face = new Int8Array(w * h), side = new Uint16Array(w * h).fill(65535), out = new Float32Array(w * h), [R, U, F] = axes;
  for (const p of parts) {
    const n = p.points.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), S = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      const x = p.points[v * 3], y = p.points[v * 3 + 1], z = p.points[v * 3 + 2];
      X[v] = (R[0] * x + R[1] * y + R[2] * z - box[0]) / px; Y[v] = (U[0] * x + U[1] * y + U[2] * z - box[1]) / px; Z[v] = F[0] * x + F[1] * y + F[2] * z;
      S[v] = F[0] * p.normals[v * 3] + F[1] * p.normals[v * 3 + 1] + F[2] * p.normals[v * 3 + 2];
    }
    const T = p.triangles;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2];
      if (!p.ok[a] || !p.ok[b] || !p.ok[c]) continue;
      const ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cy = Y[c], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
      if (x1 - x0 > 200 || y1 - y0 > 200) continue;  // a bone gone astray pulled it apart
      const s = S[a] + S[b] + S[c] < 0 ? (p.lining && p.lining[a] + p.lining[b] + p.lining[c] > 1 ? 2 : 1) : -1, sides = p.sides ? p.sides[a] | p.sides[b] | p.sides[c] : 65535;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const qx = x + 0.5, qy = y + 0.5, u = ((bx - qx) * (cy - qy) - (by - qy) * (cx - qx)) / area, v = ((cx - qx) * (ay - qy) - (cy - qy) * (ax - qx)) / area, o = 1 - u - v;
        if (u < 0 || v < 0 || o < 0) continue;
        const d = u * Z[a] + v * Z[b] + o * Z[c], i = y * w + x;
        if (d < depth[i]) { depth[i] = d; face[i] = s; side[i] = sides; if (p.out) out[i] = u * p.out[a] + v * p.out[b] + o * p.out[c]; }
      }
    }
  }
  return { depth, face, side, out };
};
// drawn: { frames: new Map(), seen: new WeakMap() } keeps what was drawn, for looking again after some garments moved a little: the
// picture keeps its frame, and a garment whose parts are the same ones is not drawn again.
export function lookFrom(layers, [turn, up], px = 0.004, drawn = null) {
  const key = turn + ',' + up, had = drawn?.frames.get(key);
  let frame = had;
  if (!frame) {
    const a = turn * Math.PI / 180, e = up * Math.PI / 180, F = [-Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), -Math.sin(e)], R = [-Math.cos(a), Math.sin(a), 0];
    const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of layers) for (const p of l.parts) for (let v = 0, i = 0; v < p.ok.length; v++, i += 3) {
      if (!p.ok[v]) continue;
      const x = p.points[i], y = p.points[i + 1], z = p.points[i + 2], r = R[0] * x + R[1] * y + R[2] * z, u = U[0] * x + U[1] * y + U[2] * z;
      if (r < x0) x0 = r; if (r > x1) x1 = r; if (u < y0) y0 = u; if (u > y1) y1 = u;
    }
    if (!(x1 >= x0)) x0 = y0 = x1 = y1 = 0;  // nothing of them stands here
    frame = { w: Math.min(900, Math.ceil((x1 - x0) / px) + 2), h: Math.min(900, Math.ceil((y1 - y0) / px) + 2), box: [x0 - px, y0 - px], axes: [R, U, F] };
    drawn?.frames.set(key, frame);
  }
  const { w, h, box, axes } = frame, top = new Int16Array(w * h).fill(-1), near = new Float32Array(w * h).fill(Infinity);
  const seen = layers.map(l => {
    let kept = drawn?.seen.get(l.parts);
    if (drawn && !kept) drawn.seen.set(l.parts, kept = new Map());
    let s = kept?.get(key);
    if (!s) { s = depthOf(l.parts, axes, box, px, w, h); kept?.set(key, s); }
    return s;
  });
  seen.forEach(({ depth }, l) => { for (let i = 0; i < depth.length; i++) if (depth[i] < near[i]) { near[i] = depth[i]; top[i] = l; } });
  return { w, h, px, box, axes, seen, top };
}
// How far each pixel of a garment is from where it ends in this picture, in pixels: its hem, its opening, or its outline.
function fromEdge({ depth, face }, w, h) {
  const d = new Float32Array(w * h), on = i => face[i] === 1;
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0;
    d[i] = on(i) && x && y && x < w - 1 && y < h - 1 && [1, -1, w, -w].every(o => on(i + o) && Math.abs(depth[i + o] - depth[i]) < 0.03) ? 1e6 : 0;
  }
  for (let i = w; i < w * h; i++) if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.4, d[i - w + 1] + 1.4);
  for (let i = w * h - w - 1; i >= 0; i--) if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.4, d[i + w - 1] + 1.4);
  return d;
}
// layers: [{ id, parts (from stand, with lining: 1 for each point of the inner face, if known) }]. pairs(a, b): how a over b is taken: 'wrong' (b belongs over a), 'either', or null (not looked at).
// Within rim (m) of where b ends a may come out from under it: a hem, a cuff. edge(a, b, at): true where it may lie over b
// further than that, as a collar does. In both only an island counts. slim(a, b): one of the two is a strap or a pouch, nowhere
// far from an edge: whatever lies over it hides it.
export function showing(layers, { views = around(), px = 0.004, least = 0.4, rim: seam = 0.02, pairs = () => 'either', edge = () => false, slim = () => false, drawn = null, tops = new Map() } = {}) {
  const spots = new Map(), over = new Map();  // over: how much of a lies over b, seen from all sides
  for (const view of views) {
    const { w, h, box, axes: [R, U, F], seen, top } = lookFrom(layers, view, px, drawn), ends = [], shows = layers.map(() => []);
    for (let i = 0; i < top.length; i++) if (top[i] >= 0) shows[top[i]].push(i);
    for (let A = 0; A < layers.length; A++) for (let B = 0; B < layers.length; B++) {
      const how = A === B ? null : pairs(layers[A], layers[B]);
      if (!how) continue;
      const thin = slim(layers[A], layers[B]), through = [], { depth: a, side: s1, out: o1 } = seen[A], { depth: b, face, side: s2, out: o2 } = seen[B];
      for (const i of shows[A]) {
        const same = s1[i] & s2[i];
        if (face[i] !== 1 || !same) continue;
        const gap = b[i] - a[i], inward = o2[i] - o1[i];
        // What lies closer to the middle of the body is not outside: one looks at it through an opening.
        if (same & 255 && inward > 0.004 && inward < 0.06) continue;
        if (gap > LEAST && gap < (same & 255 ? thin ? SUNK : DEEP : BESIDE)) through.push(i);
      }
      over.set(`${A}|${B}`, (over.get(`${A}|${B}`) || 0) + through.length);
      if (through.length < 3) continue;
      const on = new Uint8Array(w * h), done = new Uint8Array(w * h), stack = [];
      for (const i of through) on[i] = 1;
      for (const s of through) {
        if (done[s]) continue;
        let cells = [];
        const rim = new Set();
        let inB = 0, deepest = 0, runsOn = 0, opening = 0;
        done[s] = 1; stack.push(s);
        while (stack.length) {
          const i = stack.pop(), x = i % w, y = (i / w) | 0;
          cells.push(i); deepest = Math.max(deepest, seen[B].depth[i] - seen[A].depth[i]);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const X = x + dx, Y = y + dy;
            if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
            const j = Y * w + X;
            if (on[j]) { if (!done[j]) { done[j] = 1; stack.push(j); } } else if (!rim.has(j)) {
              rim.add(j);
              if (top[j] === B) { inB++; b[i] - b[j] > STEP ? opening++ : runsOn++; }
            }
          }
        }
        const closed = inB / (rim.size || 1), key = `${A}|${B}`;
        // Through an armhole or an open zip one sees the shirt with the far side of the jacket behind it: there the jacket around
        // the spot is the edge of the opening, much nearer than the jacket behind it. Where it goes through, the cloth runs on.
        if (opening > runsOn) continue;
        if (cells.length < 2 || (how !== 'wrong' && !thin && closed < 0.7)) continue;
        if (closed < 0.7 && !thin) { const far = ends[B] ||= fromEdge(seen[B], w, h); cells = cells.filter(i => far[i] * px > seam); if (cells.length < 2) continue; }
        const at = [0, 0, 0], places = [];
        for (const i of cells) {
          const r = box[0] + (i % w + 0.5) * px, u = box[1] + (((i / w) | 0) + 0.5) * px, f = seen[A].depth[i];
          const q = [0, 1, 2].map(k => R[k] * r + U[k] * u + F[k] * f);
          for (let k = 0; k < 3; k++) at[k] += q[k] / cells.length;
          places.push(q);
        }
        if (closed < 0.7 && edge(layers[A], layers[B], at)) continue;
        const list = spots.get(key) || spots.set(key, []).get(key);
        list.push({ view, cm2: cells.length * px * px * 1e4, deep: deepest, closed, at, places });
      }
    }
  }
  // The same spot is seen from several sides: what is there is counted once, in cells of a centimetre.
  const out = [], name = key => key.split('|').map(i => layers[i].id).join('|');
  // tops: how much of each lies over the other, from an earlier look at the same clothes. A push must not turn that around.
  // Where the two did not touch yet, this look decides.
  const sum = key => { const [A, B] = key.split('|'); return (tops.get(name(key)) || 0) + (tops.get(name(`${B}|${A}`)) || 0); };
  for (const [key, n] of [...over].filter(([key]) => sum(key) < 20)) tops.set(name(key), n);
  for (const [key, list] of spots) {
    const [A, B] = key.split('|').map(Number), cells = new Map();
    // Where either may lie on top (a glove and a cuff, a bag and a jacket) it is the one that does so nearly everywhere.
    if (pairs(layers[A], layers[B]) === 'either' && tops.get(name(key)) > (tops.get(name(`${B}|${A}`)) || 0)) continue;
    for (const s of list) for (const q of s.places) { const k = q.map(v => Math.round(v * 100)).join(); cells.set(k, Math.max(cells.get(k) || 0, s.deep)); }
    const most = Math.max(...list.map(s => s.cm2)), views = new Map();
    for (const s of list) { const k = s.view.join(); views.set(k, (views.get(k) || 0) + s.cm2); }
    const cm2 = Math.max(...views.values());
    if (cm2 < least) continue;
    out.push({ a: layers[A].id, b: layers[B].id, cm2, most, cells: cells.size, deep: Math.max(...list.map(s => s.deep)), spots: list.sort((p, q) => q.cm2 - p.cm2) });
  }
  return out.sort((p, q) => q.cm2 - p.cm2);
}
