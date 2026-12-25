import assert from 'node:assert/strict';
import test from 'node:test';
import { bytesFor, groups, halfValue, readModel, writeModel } from '../../mcp/lang/mesh-pack.mjs';
import { corners, fitInto, outward, readGlb, readObj, settle, simplify } from '../../mcp/lang/modules/mesh.mjs';

// A made-up model file with the layout the encoder writes: one level, one model, one geometry.
function donor({ vertices = 600, triangles = 900, axis = 1 } = {}) {
  const V = 0x800, body = Buffer.alloc(V + 0x20000), at = (o, to, kind = 5) => body.writeUInt32LE((kind << 28 | to) >>> 0, o);
  at(0x50, 0x100); [2, 3, 9998, 9998].forEach((v, i) => body.writeFloatLE(v, 0x70 + i * 4));
  at(0x100, 0x120); body.writeUInt16LE(1, 0x108); at(0x120, 0x140);
  at(0x148, 0x180); body.writeUInt16LE(1, 0x150); at(0x158, 0x190);
  at(0x180, 0x200); at(0x208, 0x280); at(0x240, 0x300);
  const length = 128 + vertices * 20;
  body.writeUInt32LE(length / 4, 0x288); body.writeUInt16LE(4, 0x28c); at(0x298, 0, 6); at(0x2c0, 0x400);
  [[0, 128, 8, 0x10], [4, 128 + vertices * 8, 4, 0x29], [24, 128 + vertices * 12, 4, 0x1c], [28, 128 + vertices * 16, 4, 0x26]].forEach(([s, o, z, f]) => { body.writeUInt32LE(o, 0x400 + s * 4); body[0x400 + 0xd0 + s] = z; body[0x400 + 0x104 + s] = f; });
  body.writeUInt32LE(axis, V + 0x6c);
  at(0x300, 0x340); body.writeUInt16LE(8, 0x308); body.writeUInt16LE(triangles, 0x30a);
  body.writeUInt32LE((12 + 8 * 16 + triangles * 4 + 2000) >> 2, 0x348); body.writeUInt16LE(4, 0x34c); at(0x358, 0x10000, 6);
  return { body, virt: V };
}
const sphere = (n, r = 1) => { const p = [], f = []; for (let i = 0; i <= n; i++) for (let k = 0; k < n * 2; k++) { const a = i / n * Math.PI, b = k / n * Math.PI; p.push([r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b)]); } const at = (i, k) => i * n * 2 + k % (n * 2); for (let i = 0; i < n; i++) for (let k = 0; k < n * 2; k++) f.push([at(i, k), at(i, k + 1), at(i + 1, k)], [at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)]); return { p, f, t: null, n: null }; };

// What the game reads, back from the bytes: each triangle's three places.
function drawn(body, virt) {
  const [g] = readModel(body, virt).geometries, d = g.data, f = o => body.readFloatLE(o), order = { 0: [2, 1, 0], 1: [2, 0, 1], 2: [0, 1, 2] }[g.axis];
  const place = i => { const o = d + g.slots[0].at + i * 8, lo = body.readUInt32LE(o), v = []; [lo >>> 8, body.readUInt16LE(o + 4) * 256 + (lo & 255), body.readUInt16LE(o + 6)].forEach((x, k) => { v[order[k]] = x * f(d + 0x70 + k * 4) + f(d + 0x60 + k * 4); }); return v; };
  const m = g.meshlets, count = body.readUInt16LE(m) & 0x7fff, tris = body.readUInt32LE(m + 4), T = m + 12 + count * 16, R = T + tris * 4, out = [];
  for (let i = 0; i < count; i++) {
    const h = m + 12 + i * 16, first = body.readUInt16LE(h), ref = body.readUInt16LE(h + 4), tri = body.readUInt16LE(h + 6);
    for (let k = 0; k <= first >> 7; k++) { const w = body.readUInt32LE(T + (tri + k) * 4); assert.equal(w >>> 21, i); out.push([w & 127, w >> 7 & 127, w >> 14 & 127].map(q => { assert.ok(q <= (first & 127)); return place(body.readUInt16LE(R + (ref + q) * 2)); })); }
  }
  return out;
}

test('every triangle comes back where it was put, whatever axes the donor packs', () => {
  for (const axis of [0, 1, 2]) {
    const { body, virt } = donor({ axis }), s = settle(sphere(10), { heightM: 1.8 }), made = fitInto(s, { triangles: 900, vertices: 600, bytes: 12 + 128 + 3600 + 2000 });
    const out = writeModel(body, virt, made.corners), got = drawn(out, virt);
    assert.equal(got.length, made.corners.f.length);
    const want = made.corners.list.flatMap(m => m.tris.map(t => t.map(q => made.corners.p[m.refs[q]])));
    got.forEach((t, i) => t.forEach((v, q) => v.forEach((x, k) => assert.ok(Math.abs(x - want[i][q][k]) < 1e-3))));
    const z = got.flat().map(v => v[2]);
    assert.ok(Math.abs(Math.min(...z)) < 1e-3 && Math.abs(Math.max(...z) - 1.8) < 1e-3);
    assert.equal(out.length, body.length);
    assert.equal(out.readFloatLE(0x70), 9998);
  }
});
// The game leaves out a group whose sphere it can't see. One that is too small sits inside the shape, whose own walls then hide it: the shape flickers.
test('the sphere of every group holds all of its corners, and little more', () => {
  const { body, virt } = donor(), s = settle(sphere(10), { heightM: 6 }), made = fitInto(s, { triangles: 900, vertices: 600, bytes: 12 + 128 + 3600 + 2000 });
  const out = writeModel(body, virt, made.corners), [g] = readModel(out, virt).geometries;
  made.corners.list.forEach((m, i) => {
    const o = g.meshlets + 12 + i * 16, a = out.readUInt32LE(o + 8), b = out.readUInt32LE(o + 12), c = [a & 0xfff, a >>> 12 & 0xfff, b & 0xfff].map(f => f / 4095 * 256 - 128), r = halfValue(out.readUInt16LE(o + 2));
    const far = Math.max(...m.refs.map(v => Math.hypot(...made.corners.p[v].map((x, k) => x - c[k]))));
    assert.ok(far <= r && r < far * 1.01 + 1e-3, `group ${i}: ${far} m from the middle, radius ${r}`);
    assert.equal(a >>> 24 | b >>> 12, 0, 'its triangles may face any way');
  });
});
test('groups hold at most 128 triangles and vertices and every triangle once', () => {
  const s = sphere(30), list = groups(s.f, s.p.length);
  assert.equal(list.reduce((n, m) => n + m.tris.length, 0), s.f.length);
  for (const m of list) assert.ok(m.tris.length <= 128 && m.refs.length <= 128);
  assert.ok(list.length < s.f.length / 128 * 1.6);
});
test('a shape too fine for its donor is made simpler, one that fits is left alone', () => {
  const s = sphere(60), room = { triangles: 1500, vertices: 1200, bytes: 12000 }, r = fitInto(s, room);
  assert.ok(r.corners.f.length <= 1500 && r.corners.p.length <= 1200 && bytesFor(r.corners.list) <= 12000 && r.corners.f.length > 700);
  const cube = readObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nf 1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8');
  assert.equal(simplify(cube, 100).f.length, 12);
  assert.equal(corners(cube).p.length, 24, 'a cube keeps its edges');
});
test('a cube written by Blender\'s rules is read with its node\'s size and place', () => {
  const P = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), I = new Uint16Array([0, 1, 2, 0]), bin = Buffer.concat([Buffer.from(P.buffer), Buffer.from(I.buffer)]);
  let j = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, nodes: [{ mesh: 0, scale: [2, 2, 2], translation: [0, 5, 0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], bufferViews: [{ byteOffset: 0, byteLength: 36 }, { byteOffset: 36, byteLength: 8 }] }));
  j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]);
  const h = Buffer.alloc(20), m = Buffer.alloc(8); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + bin.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16); m.writeUInt32LE(bin.length, 0); m.write('BIN\0', 4);
  const s = readGlb(Buffer.concat([h, j, m, bin]));
  assert.deepEqual(s.p[1], [2, 5, 0]);
  assert.deepEqual(s.colour.map(v => Math.round(v * 255)), [255, 0, 0]);
  assert.throws(() => readGlb(Buffer.from('not a model at all, not at all')), /not a GLB/);
});
test('a shape written inside out is turned, an open or right one is left', () => {
  const s = sphere(8), back = { ...s, f: s.f.map(([a, b, c]) => [a, c, b]) }, one = outward(s), two = outward(back);
  assert.notEqual(!!one.turned, !!two.turned);
  assert.deepEqual(one.f, two.f);
  const n = s.p.map(v => v.map(x => x));
  assert.deepEqual(outward({ ...s, n }).f, outward({ ...back, n }).f);
  const sheet = { p: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], f: [[0, 1, 2]], n: null, t: null };
  assert.equal(outward(sheet).turned, undefined);
});
