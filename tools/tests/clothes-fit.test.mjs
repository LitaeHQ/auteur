// node --test tools/tests/clothes-fit.test.mjs
// Clothes that sit right: what is found and what the repair does, on made-up garments (tubes round the body's middle line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { joaat } from '../../mcp/natives.mjs';
import { stand, showing, unpose, inverse, fromBone } from '../../mcp/lang/clothes_mesh.mjs';
import { LINES, linesOf, limbsOf, lined, untangle, pushed, moverOf, amount, asOne } from '../../mcp/lang/clothes_push.mjs';
import { swings, still, movePoints } from '../../mcp/lang/clothes_pack.mjs';
import { bent, carried, POSES } from '../../mcp/lang/clothes_pose.mjs';
import { together, workshop, hex, BASE } from '../../mcp/lang/clothes_work.mjs';
import { pieceOf, drawnOf } from '../../mcp/lang/clothes_kit.mjs';
import { seenOver, categoryOf, layerOf, hangs } from '../../mcp/knowledge/clothes_layers.mjs';

const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
// A body that stands: the trunk goes up the z axis.
const bones = new Map([...LINES[0].map((h, i) => [h, at(0, 0, i * 0.12)])]);
// A tube round it: radius(angle, height) in metres; open leaves a gap in front.
const tube = (radius, { from = 0, to = 0.36, open = 0, region = null } = {}) => {
  const A = 72, H = 37, points = [], normals = [], triangles = [], marks = [];
  for (let h = 0; h < H; h++) for (let a = 0; a < A; a++) {
    const t = a / A * 2 * Math.PI, z = from + (to - from) * h / (H - 1), r = radius(t, z);
    points.push(Math.cos(t) * r, Math.sin(t) * r, z); normals.push(Math.cos(t), Math.sin(t), 0); marks.push(region ? region(t, z) : 0);
  }
  for (let h = 0; h < H - 1; h++) for (let a = 0; a < A; a++) {
    if (Math.abs(a - A / 4) < open) continue;
    const i = h * A + a, j = h * A + (a + 1) % A;
    triangles.push(i, j, i + A, j, j + A, i + A);
  }
  const n = A * H, joint = new Uint16Array(n * 8), weight = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) weight[i * 8] = 1;
  return { name: 'tube', bones: [LINES[0][0]], chain: [[LINES[0][0]]], back: Float64Array.from(at(0, 0, 0)), parts: [{ points: Float32Array.from(points), normals: Float32Array.from(normals), joint, weight, triangles: Uint32Array.from(triangles), ...(region && { region: Uint8Array.from(marks) }) }] };
};
const layer = (id, category, shape, hidden) => ({ id, category, shape, parts: lined(stand(shape, bones, hidden), linesOf(bones), limbsOf(shape)) });
const look = layers => showing(layers, { pairs: (a, b) => seenOver(a.category, b.category) });

test('a shirt well inside a jacket is clean', () => {
  assert.deepEqual(look([layer('shirt', 'shirts', tube(() => 0.14)), layer('jacket', 'jackets', tube(() => 0.16))]), []);
});
const bulge = tube((t, z) => 0.15 + 0.03 * Math.exp(-((t - Math.PI) ** 2) * 8 - ((z - 0.18) / 0.06) ** 2));
test('a shirt that bulges through the jacket is found where it does', () => {
  const [f] = look([layer('shirt', 'shirts', bulge), layer('jacket', 'jackets', tube(() => 0.16))]);
  assert.equal(f.a, 'shirt'); assert.equal(f.b, 'jacket');
  assert.ok(f.cm2 > 20 && f.cm2 < 150, `${f.cm2} cm2`);
  assert.ok(f.spots[0].at[0] < -0.12 && Math.abs(f.spots[0].at[2] - 0.18) < 0.03, f.spots[0].at.join());
});
test('the repair pushes it in and leaves the rest where it was', () => {
  const layers = [layer('shirt', 'shirts', bulge), layer('jacket', 'jackets', tube(() => 0.166))], u = untangle(layers, linesOf(bones), { over: seenOver });
  assert.ok(amount(u.before) > 20); assert.ok(amount(u.after) < 1, `${amount(u.after)} cm2 left`);
  assert.deepEqual(u.moves.map(m => m.id), ['shirt']);
  const by = u.moves[0].by[0], far = layers[0].parts[0].points;
  for (let i = 0; i < by.length; i += 3) if (far[i] > 0.05) assert.equal(Math.hypot(by[i], by[i + 1], by[i + 2]), 0);
});
test('every layer gets its room, but nothing goes below skin that shows', () => {
  const near = (a, b) => a === 'shirts' && b === 'jackets', deepest = u => Math.max(0, ...(u.moves[0]?.by[0] || []).map(Math.abs));
  const close = [layer('shirt', 'shirts', tube(() => 0.155)), layer('jacket', 'jackets', tube(() => 0.16))];
  assert.equal(untangle(close, linesOf(bones), { over: seenOver }).moves.length, 0);
  assert.ok(deepest(untangle(close, linesOf(bones), { over: seenOver, near })) > 0.004);
  const skin = layer('body', 'skin', tube(() => 0.152)), u = untangle([...close, skin], linesOf(bones), { over: seenOver, near });
  assert.ok(deepest(u) < 0.0015, `${deepest(u)} m`);
  assert.equal(seenOver('skin', 'shirts'), 'wrong'); assert.equal(seenOver('shirts', 'skin'), null);
});
test('where the body leaves no room below, the outer one is lifted, and a bag always is', () => {
  const skin = layer('body', 'skin', tube(() => 0.149)), jacket = layer('jacket', 'jackets', tube(() => 0.16));
  const u = untangle([layer('shirt', 'shirts', bulge), jacket, { ...skin, body: layer('body', 'skin', bulge).parts }], linesOf(bones), { over: seenOver });
  assert.ok(amount(u.after) < amount(u.before) * 0.4, `${amount(u.after)} of ${amount(u.before)} cm2`);
  assert.ok(u.moves.some(m => m.id === 'jacket'));
  const by = u.moves.find(m => m.id === 'jacket').by[0];
  for (let i = 0; i < by.length; i += 3) if (jacket.parts[0].points[i] > 0.08) assert.equal(Math.hypot(by[i], by[i + 1], by[i + 2]), 0);
  const b = untangle([layer('shirt', 'shirts', bulge), layer('bag', 'backpacks', tube(() => 0.16))], linesOf(bones), { over: seenOver, lifted: hangs });
  assert.deepEqual(b.moves.map(m => m.id), ['bag']);
  assert.deepEqual(untangle([layer('shirt', 'shirts', bulge), jacket], linesOf(bones), { over: seenOver, from: 1000 }).moves, []);
});
test('a hem that comes out below, and what one sees in the opening, is no fault', () => {
  assert.deepEqual(look([layer('shirt', 'shirts', tube(() => 0.14, { from: -0.05 })), layer('jacket', 'jackets', tube(() => 0.16, { open: 8 }))]), []);
});
test('what the game leaves out does not count', () => {
  const marked = { ...bulge, parts: [{ ...bulge.parts[0], region: new Uint8Array(bulge.parts[0].points.length / 3).fill(3) }] }, jacket = layer('jacket', 'jackets', tube(() => 0.16));
  assert.ok(look([layer('shirt', 'shirts', marked, new Set([4])), jacket]).length);
  assert.deepEqual(look([layer('shirt', 'shirts', marked, new Set([3])), jacket]), []);
});
test('a move in a pose comes back as the move in the file', () => {
  const s = tube(() => 0.14), c = Math.cos(0.7), d = Math.sin(0.7), turned = new Map([[LINES[0][0], [c, d, 0, 0, -d, c, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]]]), by = [new Float32Array(s.parts[0].points.length)];
  by[0].set([c * 0.01, d * 0.01, 0], 30);
  const back = unpose(s, turned, by)[0];
  assert.ok(Math.abs(back[30] - 0.01) < 1e-6 && Math.abs(back[31]) < 1e-6 && back[33] === 0);
  const m = [c, d, 0, 0, -d, c, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1], i = inverse(m);
  assert.ok(Math.abs(i[0] - c) < 1e-9 && Math.abs(i[14] + 3) < 1e-9);
});
test('another file of the garment takes the move from the points around', () => {
  const parts = stand(tube(() => 0.14), bones), by = [new Float32Array(parts[0].points.length).fill(0)];
  for (let i = 0; i < by[0].length; i += 3) by[0][i] = 0.01;
  const move = moverOf(parts, by), to = move([0.1405, 0.001, 0.101]);
  assert.ok(Math.abs(to[0] - 0.1505) < 1e-6);
  assert.equal(move([2, 2, 2]), null);
  assert.ok(Math.abs(pushed(parts, by)[0].points[0] - parts[0].points[0] - 0.01) < 1e-6);
});
test('a piece takes what it does not say from the one it is made from, and covers regions of others', () => {
  const items = new Map([[1, { parent: 0, kind: 9, states: [{ name: 7, shape: 'A', under: 'B', layer: 50, asks: [], covers: [] }] }], [2, { parent: 1, kind: 0, states: [{ name: 7, shape: null, under: null, layer: 0, asks: [], covers: [] }] }],
    [3, { parent: 0, kind: 8, states: [{ name: 7, shape: 'C', under: null, layer: 60, asks: [5], covers: [[50, [10, 12]]] }] }]]);
  const tee = { kit: pieceOf(items, 2).states[0] }, jacket = { kit: pieceOf(items, 3).states[0] };
  assert.equal(pieceOf(items, 2).kind, 9); assert.equal(pieceOf(items, 4), null);
  assert.deepEqual(drawnOf(tee, [tee]), { shape: 'A', hidden: new Set() });
  assert.deepEqual(drawnOf(tee, [tee, jacket]), { shape: 'B', hidden: new Set([10, 12]) });
  assert.deepEqual(drawnOf(jacket, [tee, jacket]), { shape: 'C', hidden: new Set() });
});
test('which clothes lie over which', () => {
  assert.equal(seenOver('shirts', 'jackets'), 'wrong'); assert.equal(seenOver('jackets', 'shirts'), null); assert.equal(seenOver('pants', 'boots'), 'either');
  assert.equal(categoryOf(joaat('tshirts')), 'tshirts'); assert.equal(categoryOf(joaat('eyes')), null); assert.equal(layerOf('rings'), null);
});
test('a pose worked out from the skeleton bends the limbs and leaves the trunk', () => {
  const H = n => joaat(n) >>> 0, rest = new Map(), up = new Map(), put = (n, p, x, y, z) => { rest.set(H(n), at(x, y, z)); if (p) up.set(H(n), H(p)); };
  put('SKEL_Pelvis', null, 0, 1, 0); put('SKEL_Spine5', 'SKEL_Pelvis', 0, 1.4, 0);
  for (const [s, x] of [['L', -1], ['R', 1]]) {
    put(`SKEL_${s}_Thigh`, 'SKEL_Pelvis', x * 0.1, 0.95, 0); put(`SKEL_${s}_Calf`, `SKEL_${s}_Thigh`, x * 0.1, 0.5, 0); put(`SKEL_${s}_Foot`, `SKEL_${s}_Calf`, x * 0.1, 0.1, 0);
    put(`SKEL_${s}_UpperArm`, 'SKEL_Spine5', x * 0.2, 1.4, 0); put(`SKEL_${s}_Forearm`, `SKEL_${s}_UpperArm`, x * 0.4, 1.2, 0); put(`SKEL_${s}_Hand`, `SKEL_${s}_Forearm`, x * 0.6, 1, 0);
  }
  const place = (pose, n) => bent({ rest, up }, POSES[pose]).body.get(H(n)).slice(12, 15), near = (a, b, by = 0.03) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < by), `${a} is not near ${b}`);
  near(place('made', 'SKEL_L_Foot'), [-0.1, 0, 0.1]); near(place('sit', 'SKEL_Spine5'), [0, 0, 1.4]);
  near(place('sit', 'SKEL_L_Calf'), [-0.1, 0.443, 0.872]); near(place('sit', 'SKEL_L_Foot'), [-0.1, 0.443, 0.472]);
  const hand = place('stand', 'SKEL_R_Forearm');
  assert.ok(hand[0] > 0.2 && hand[0] < 0.27 && hand[2] < 1.14, 'the arm hangs down: ' + hand);
  assert.ok(place('left', 'SKEL_L_Foot')[1] > 0.1 && place('left', 'SKEL_R_Foot')[1] < -0.1, 'one foot ahead, one behind');
});
test('a copy of loose clothes leaves the net of cloth and keeps its bones', () => {
  // One block of three points: 8 bytes of place, then 16 of bones, two of them on the net.
  const virt = 0x400, decl = 0x100, data = virt, body = Buffer.alloc(virt + 0x80 + 3 * 8 + 3 * 16 + 0x40), ptr = (o, kind, to) => body.writeUInt32LE(((kind << 28) | to) >>> 0, o);
  ptr(0x40, 5, decl); ptr(0x18, 6, 0);
  for (const [s, format, size, at] of [[0, 0x10, 8, 0x80], [20, 3, 16, 0x98]]) { body.writeUInt32LE(at, decl + s * 4); body[decl + 0x104 + s] = format; body[decl + 0xd0 + s] = size; }
  for (let i = 0; i < 3; i++) body.writeFloatLE(0.001, data + 0x70 + i * 4);
  const knots = [[0x0ba5b055, 0x0bb73034, 0x08a31009, 0xb2200013], [0x52, 0x54, 0x31, 0x0a], [0x0b4ff026, 0x0b300022, 0x03800033, 0xb2100000]];
  knots.flat().forEach((v, i) => body.writeUInt32LE(v, data + 0x98 + i * 4));
  assert.equal(swings(body, virt), 2);
  const free = still(movePoints(body, virt, () => null).body, virt);
  assert.equal(swings(free, virt), 0);
  assert.deepEqual(knots.flat().map((_, i) => free.readUInt32LE(data + 0x98 + i * 4)), knots.flat().map(v => (v & 0xfff) >>> 0));
  assert.equal(swings(body, virt), 2);
});
test('a broad body stands on larger bones', () => {
  const m = fromBone([0, 1, 2, 3, 0, 0, 0, 1, 1.2, 0.9]);
  assert.deepEqual([m[0], m[5], m[10], m[12]], [1, 1.2, 0.9, 1]);
  assert.equal(fromBone([0, 1, 2, 3, 0, 0, 0])[5], 1);
});
test('the tank on a bag goes up as one, its straps bend', () => {
  const box = (w, h, d, x = 0) => ({ points: Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => [x + (i & 1 ? w : 0), i & 2 ? h : 0, i & 4 ? d : 0])), ok: new Uint8Array(8).fill(1), triangles: Uint32Array.from([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 3, 6]) });
  const by = [0.01, 0.03].map(most => { const d = new Float32Array(24); d[2] = most; return d; }), [tank, strap] = asOne([box(0.2, 0.2, 0.5), box(0.03, 0.01, 0.4, 0.5)], by);
  for (let i = 0; i < 8; i++) assert.ok(Math.abs(tank[i * 3 + 2] - 0.01) < 1e-6);
  assert.deepEqual([...strap], [...by[1]]);
});
test('plans made side by side add up to the longer way of the two', () => {
  const d = (...v) => [Float32Array.from(v)], [m] = together([[{ item: 'a', d: d(1, 0, 0, 0, 0, 0), under: ['x'] }], [{ item: 'a', d: d(0, 0.5, 0, 0, 2, 0), under: ['y'] }]]);
  assert.deepEqual([...m.d[0]], [1, 0, 0, 0, 2, 0]); assert.deepEqual(m.under, ['x', 'y']);
  assert.equal(together([[{ item: 'a', d: null, under: [] }], [{ item: 'a', d: null, under: [] }]])[0].d, null);
});
test('a robe lies over trousers and a pouch over a robe, however they are counted', () => {
  assert.equal(seenOver('pants', 'jackets'), 'wrong'); assert.equal(seenOver('jackets', 'pants'), null);
  assert.equal(seenOver('gilets', 'beltattachments'), 'wrong'); assert.equal(seenOver('beltattachments', 'gilets'), null);
  assert.equal(seenOver('tshirts', 'pants'), 'either'); assert.equal(seenOver('pants', 'boots'), 'either');
});
test("a tank whose own bones the game puts elsewhere follows the body; a heel's few centimetres stay", () => {
  const sk = { rest: new Map([[1, at(0, 0, 1)]]) }, back = Float64Array.from([0, 1.2].flatMap(z => [...inverse(at(0, 0, z || 1))]));
  const shape = { bones: [1, 7], chain: [[1], [7, 1]], back }, body = at(5, 0, 1);
  assert.deepEqual([...carried(shape, sk, new Map([[1, body], [7, at(5, 0.5, 0.4)]])).get(7).slice(12, 15)].map(v => +v.toFixed(3)), [5, 0, 1.2]);
  assert.equal(carried(shape, sk, new Map([[1, body], [7, at(5, 0.05, 1.2)]])), null);
});
test('for a coat that comes through a bag strap, the size of the strap with room for it is named', async () => {
  const H = n => joaat(n) >>> 0, rest = new Map([...LINES[0].map((h, i) => [h, at(0, i * 0.12, 0)])]), up = new Map(LINES[0].slice(1).map((h, i) => [h, LINES[0][i]]));
  // The files have y up.
  const file = r => { const t = tube(() => r), turn = v => { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i += 3) { o[i] = v[i]; o[i + 1] = v[i + 2]; o[i + 2] = -v[i + 1]; } return o; }; return { ...t, back: Float64Array.from(inverse(rest.get(LINES[0][0]))), parts: t.parts.map(p => ({ ...p, points: turn(p.points), normals: turn(p.normals) })) }; };
  const names = ['coat_regular_o_full', 'strap_ws00_full', 'strap_ws01_full', 'strap_ws02_full', 'strap_ws02_alt'], key = i => String(i).padStart(16, '0'), made = [0.17, 0.1, 0.11, 0.18, 0.18].map((r, i) => ({ ...file(r), name: names[i] }));
  const state = (name, i) => ({ name, shape: key(i), under: null, layer: 0, asks: [], covers: [] }), piece = (id, kind, i) => ({ item: hex(id), category: hex(H(kind)), state: hex(BASE), shape: key(i) });
  const kits = new Map([[1, { parent: 0, kind: H('bagstraps'), states: [state(BASE, 1), state(9, 4), state(H('ws01'), 2), state(H('ws02'), 3)] }], [2, { parent: 0, kind: H('coats'), states: [state(BASE, 0)] }]]);
  const w = workshop({ dir: '.', shapes: { kits: async () => kits, files: async () => new Map(names.map((name, i) => [key(i), { name }])), shape: async k => made[Number(k)], skeleton: async () => ({ rest, up }) } });
  assert.deepEqual(await w.nearest({ pieces: [piece(1, 'bagstraps', 1), piece(2, 'coats', 0)], item: hex(2), outer: hex(1), items: [], until: Date.now() + 60000 }), { id: hex(1), way: 'size 2', pack: hex(H('ws02')) });
});
