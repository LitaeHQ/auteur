// A garment's shape straight from its file. Converting one to glTF with vicerpf takes two to five seconds, and a passer-by wears
// ten of them; reading the file itself takes a few milliseconds.
//
// The file has a list of levels, and the first one names the blocks of points the finest shape is made of. A point has its
// place, a normal (two numbers of 10 bits, octahedral), up to eight bones with how much of each, and the region it is in.
// The triangles lie in small groups: each group has its own list of points and names them by three numbers of 7 bits.
import fs from 'node:fs';
import path from 'node:path';
import { openVicerpf } from '../../tools/vicerpf-client.mjs';
import { buffersOf, pointsOf, regionsOf } from './clothes_pack.mjs';

const PACKED = 41;  // how a point's normal is written; hair has it another way
const flat = (P, T, out) => {
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) out[p + k] += n[k];
  }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; for (let k = 0; k < 3; k++) out[i + k] /= l; }
};

// { bones: the hash of each bone the points name, parts: [{ points, normals, joint, weight, triangles, region? }] } with y up, as
// glTF has it. Throws where a file is made another way.
export function shapeIn(body, virt) {
  const u32 = o => { if (o < 0 || o + 4 > body.length) throw Error('another kind of file'); return body.readUInt32LE(o); };
  const to = o => { const v = u32(o); if (v >>> 28 !== 5 || (v & 0xfffffff) >= virt) throw Error('another kind of file'); return v & 0xfffffff; };
  const data = o => { const v = u32(o); if (v >>> 28 !== 6) throw Error('another kind of file'); return virt + (v & 0xfffffff); };
  const level = to(to(to(0x30)) + 0x50), blocks = buffersOf(body, virt), marks = regionsOf(body, virt), parts = [];
  let bones = null;
  if ((u32(level + 8) & 0xffff) !== 1) throw Error('another kind of file');
  const model = to(to(level)), list = to(model + 8), many = u32(model + 0x10) & 0xffff, table = to(model + 0x28), named = u32(model + 0x14) & 0xffff;
  bones = Array.from({ length: named }, (_, i) => u32(table + i * 4));
  for (let g = 0; g < many; g++) {
    const part = to(list + g * 8), vb = to(part + 8), decl = to(vb + 0x40), from = data(vb + 0x18), at = blocks.findIndex(b => b.at === from + u32(decl)), b = blocks[at];
    if (!b) throw Error('another kind of file');
    const n = b.count, stream = s => ({ at: from + u32(decl + s * 4), size: body[decl + 0xd0 + s], format: body[decl + 0x104 + s] });
    const P = pointsOf(body, b), points = new Float32Array(n * 3), normals = new Float32Array(n * 3), joint = new Uint16Array(n * 8), weight = new Float32Array(n * 8);
    const N = stream(4), J = [stream(20), stream(21)], W = [stream(16), stream(17)];
    if (!J[0].format || !W[0].format) throw Error('another kind of file');
    for (let i = 0; i < n; i++) {
      points[i * 3] = P[i * 3]; points[i * 3 + 1] = P[i * 3 + 2]; points[i * 3 + 2] = -P[i * 3 + 1];
      if (N.format === PACKED) {
        const w = body.readUInt32LE(N.at + i * 4);
        let x = (w & 1023) / 511.5 - 1, z = 1 - (w >>> 10 & 1023) / 511.5;
        const y = 1 - Math.abs(x) - Math.abs(z);
        if (y < 0) [x, z] = [(1 - Math.abs(z)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (z < 0 ? -1 : 1)];
        const l = Math.hypot(x, y, z) || 1;
        normals[i * 3] = x / l; normals[i * 3 + 1] = y / l; normals[i * 3 + 2] = z / l;
      }
      for (let k = 0; k < 2; k++) if (J[k].format && W[k].format) for (let q = 0; q < 4; q++) {
        const by = body[W[k].at + i * 4 + q], j = J[k].size === 16 ? body.readUInt32LE(J[k].at + i * 16 + q * 4) & 0xfff : body[J[k].at + i * 4 + q];
        if (by && j < named) { joint[i * 8 + k * 4 + q] = j; weight[i * 8 + k * 4 + q] = by / 255; }
      }
    }
    const groups = data(to(to(part + 0x40)) + 0x18), count = u32(groups) & 0x7fffffff, total = u32(groups + 4), tri = groups + 12 + count * 16, own = tri + total * 4, triangles = new Uint32Array(total * 3);
    for (let k = 0; k < count; k++) {
      const o = groups + 12 + k * 16, first = body.readUInt16LE(o + 4), start = body.readUInt16LE(o + 6), end = k + 1 < count ? body.readUInt16LE(o + 22) : total;
      for (let t = start; t < end; t++) { const w = body.readUInt32LE(tri + t * 4); for (let q = 0; q < 3; q++) triangles[t * 3 + q] = body.readUInt16LE(own + (first + (w >>> q * 7 & 127)) * 2); }
    }
    if (triangles.some(v => v >= n)) throw Error('another kind of file');
    if (N.format !== PACKED) flat(points, triangles, normals);
    parts.push({ points, normals, joint, weight, triangles, ...(marks[at] && { region: marks[at] }) });
  }
  return { bones, parts };
}

// The files themselves, through one vicerpf that stays open while it is asked: starting it anew takes half a second and more.
const IDLE = 20000;
export function openRaw({ game, dir }) {
  let server = null, idle = null, count = 0;
  const out = path.join(dir, `raw-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  const close = () => { clearTimeout(idle); server?.close().catch(() => {}); server = null; fs.rmSync(out, { recursive: true, force: true }); };
  const ask = async (name, args) => {
    if (!server) { fs.mkdirSync(out, { recursive: true }); server = openVicerpf({ game, out }); server.proc.on('exit', () => { server = null; }); server.proc.unref(); }
    clearTimeout(idle);
    try { return await server.call(name, args); } finally { clearTimeout(idle); idle = setTimeout(close, IDLE); idle.unref(); }
  };
  // One entry: what the archive says about it, and its bytes.
  const file = async entry => {
    const to = `f${++count}`, [about] = await Promise.all([ask('info', { path: entry }), ask('extract', { path: entry, out: to })]), at = path.join(out, to), body = fs.readFileSync(at);
    fs.rmSync(at, { force: true });
    return { about: JSON.parse(about), body };
  };
  return { file, close };
}
