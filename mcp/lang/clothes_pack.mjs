// A garment of the game with its points moved a little: the same file, the same size, every other byte as it was. So the
// packed pieces keep their places, and the addon can hand them to the game where it reads that garment (texture.swap).
import fs from 'node:fs';

const REGION = 26, FORMAT = 0x10, FIELDS = { 0: [2, 1, 0], 1: [2, 0, 1], 2: [0, 1, 2] };

// Every block of points in the file: where they are, how many, and how a number in it becomes metres.
export function buffersOf(body, virt) {
  const u32 = o => body.readUInt32LE(o), out = [], seen = new Set();
  for (let q = 0x40; q + 4 <= virt; q += 4) {
    const p = u32(q), decl = p & 0xfffffff, vb = q - 0x40;
    if (p >>> 28 !== 5 || decl + 0x138 > virt || body[decl + 0x104] !== FORMAT || body[decl + 0xd0] !== 8) continue;
    const d = u32(vb + 0x18), data = (d & 0xfffffff) + (d >>> 28 === 6 ? virt : 0);
    if (d >>> 28 !== 6 || seen.has(data) || data + 0x80 > body.length) continue;
    const first = u32(decl), next = [];
    for (let s = 1; s < 52; s++) if (body[decl + 0x104 + s]) next.push(u32(decl + s * 4));
    const count = Math.floor((Math.min(...next.filter(x => x > first)) - first) / 8), order = FIELDS[u32(data + 0x6c)];
    if (!order || !(count > 0) || data + first + count * 8 > body.length) continue;
    seen.add(data);
    const mark = u32(decl + REGION * 4);  // one of 4 bytes a point, where the shape has regions
    out.push({ at: data + first, count, region: mark && body[decl + 0xd0 + REGION] === 4 ? data + mark : 0, bones: body[decl + 0x104 + BONES] === FOUR_NUMBERS && body[decl + 0xd0 + BONES] === 16 ? data + u32(decl + BONES * 4) : 0, order, lo: [0, 1, 2].map(f => body.readFloatLE(data + 0x60 + f * 4)), step: [0, 1, 2].map(f => body.readFloatLE(data + 0x70 + f * 4)) });
  }
  return out;
}
export function pointsOf(body, b) {
  const out = new Float64Array(b.count * 3);
  for (let i = 0; i < b.count; i++) {
    const o = b.at + i * 8, w = body.readUInt32LE(o), v = [w >>> 8, (w & 0xff) | body.readUInt16LE(o + 4) << 8, body.readUInt16LE(o + 6)];
    b.order.forEach((k, f) => { out[i * 3 + k] = b.lo[f] + v[f] * b.step[f]; });
  }
  return out;
}
// Which region each point belongs to, block by block; null for a block that has none.
export function regionsOf(body, virt) {
  return buffersOf(body, virt).map(b => {
    if (!b.region || b.region + b.count * 4 > body.length) return null;
    const out = new Uint8Array(b.count);
    for (let i = 0; i < b.count; i++) out[i] = body[b.region + i * 4];
    return out.some(v => v) ? out : null;
  });
}
const MOST = [0xffffff, 0xffffff, 0xffff];
// move([x, y, z]) in the file's own axes gives where a point goes, or null for one that stays. Out of the block's range is cut off at its edge.
export function movePoints(source, virt, move) {
  const body = Buffer.from(source);
  let moved = 0;
  for (const b of buffersOf(body, virt)) {
    const P = pointsOf(body, b);
    for (let i = 0; i < b.count; i++) {
      const to = move([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      if (!to) continue;
      const [x, y, z] = b.order.map((k, f) => Math.max(0, Math.min(MOST[f], Math.round((to[k] - b.lo[f]) / b.step[f])))), o = b.at + i * 8;
      body.writeUInt32LE(((x << 8) | (y & 0xff)) >>> 0, o);
      body.writeUInt16LE(y >>> 8, o + 4); body.writeUInt16LE(z, o + 6);
      moved++;
    }
  }
  return { body, moved };
}

// Loose clothes swing: most of their points hang on a net of cloth the game moves by itself, and what is worked out from the bones
// says nothing about those. Beside its bones (12 bits each) such a point names three knots of the net and how much of each, in
// fifteenths. Without them the point follows its bones alone, as the rest of the garment does.
const BONES = 20, FOUR_NUMBERS = 3;
const loosePoints = (body, virt, each) => {
  for (const b of buffersOf(body, virt)) for (let i = 0; b.bones && i < b.count; i++) { const o = b.bones + i * 16; if (body.readUInt32LE(o + 12) >>> 12) each(o); }
};
export const swings = (body, virt) => { let n = 0; loosePoints(body, virt, () => n++); return n; };
export function still(source, virt) {
  const body = Buffer.from(source);
  loosePoints(body, virt, o => { for (let k = 0; k < 4; k++) body.writeUInt32LE((body.readUInt32LE(o + k * 4) & 0xfff) >>> 0, o + k * 4); });
  return body;
}

// What an archive holds, listed once: the big ones take a second.
const lists = new Map();
export const listOf = (run, file) => {
  if (!lists.has(file)) lists.set(file, run('ls', '-l', '--json', file).then(t => new Map(t.toString('utf8').split(/\r?\n/).map(l => [/"path":"([^"]*)"/.exec(l)?.[1], l]).filter(([p]) => p))).catch(e => { lists.delete(file); throw e; }));
  return lists.get(file);
};
// Where the packed pieces of an entry lie. start: where its archive begins in packs.rpf; long: how many bytes it has unpacked.
export function piecesOf({ name, encrypted, chunk_sizes: sizes, chunk_stored: packed, offset, lead }, start, long) {
  if (encrypted || !sizes?.length || !(start >= 0)) throw Error(name + ' is stored another way in this game');
  let at = start + offset + lead, from = 0;
  const pieces = sizes.map((size, i) => { const [stored, pad] = packed[i], x = { offset: at, stored, size, from }; at += stored + pad; from += size; return x; });
  if (from !== long) throw Error(`${name} is ${long} bytes, its pieces hold ${from}`);
  return pieces;
}
// Where the pieces of a garment's file lie in packs.rpf, and its bytes. run(...args) runs vicerpf and gives what it writes.
export async function fileOf(run, root, { name, archive }) {
  const cut = archive.indexOf('.rpf') + 4, outer = archive.slice(0, cut), inner = archive, entry = `${archive}/${name}.zdd`;
  const row = (list, p) => { const l = list.get(p); if (!l) throw Error('this game has no ' + p); return JSON.parse(l); };
  const [a, b, loose] = await Promise.all([listOf(run, `${root}/${outer}`), listOf(run, `${root}/${inner}`), run('cat', '--loose', `${root}/${entry}`)]);
  const arc = row(a, inner), ent = row(b, entry);
  const body = loose.subarray(16);
  return { store: outer, virt: ent.virtual, pieces: piecesOf(ent, arc.offset, body.length), body };
}
export function writePieces(dir, pieces, body) {
  fs.mkdirSync(dir, { recursive: true });
  for (const p of pieces) fs.writeFileSync(`${dir}/${p.offset}.bin`, body.subarray(p.from, p.from + p.size));
  return pieces.map(({ offset, stored, size }) => ({ offset, stored, size }));
}
