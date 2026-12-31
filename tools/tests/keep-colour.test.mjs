// Another colour with the material kept: the colour of a picture, what stays of its detail, and which way each material takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bc7, brightness, colourOf, half, levels, middleOf, readPng, recolour, toByte, toLight } from '../../mcp/lang/own_texture.mjs';
import { masks, MOST_GAIN, shownOf, underTint, workOut } from '../../mcp/lang/shown_colour.mjs';
import { eachTriangle, pointsOn, readSurface, secondPart, tintShares } from '../../mcp/lang/model_surface.mjs';
import { GAME, VICERPF, VICERPF_VERSION } from '../vicerpf-client.mjs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { colourNamed } from '../../mcp/lang/colour_names.mjs';
import { keepPlan, wornParts, drawnParts, isClear, printPictures } from '../../mcp/lang/modules/keep_colour.mjs';
import zlib from 'node:zlib';

const picture = (w, h, f) => { const data = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4); return { width: w, height: h, data }; };
const noise = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
// Planks: brown, lighter and darker, with a dark joint every 16 points.
const planks = picture(64, 64, (x, y) => { const k = (y % 16 < 2 ? 0.35 : 1) * (0.8 + 0.4 * noise(x >> 2, y)); return [Math.min(255, 150 * k), 105 * k, 65 * k, 255]; });
const light = p => Array.from({ length: p.width * p.height }, (_, i) => brightness([0, 1, 2].map(k => toLight(p.data[i * 4 + k] / 255))));
const contrast = p => { const l = light(p), m = l.reduce((a, v) => a + v, 0) / l.length; return Math.sqrt(l.reduce((a, v) => a + (v - m) ** 2, 0) / l.length) / m; };
const alike = (a, b) => { const [x, y] = [a, b].map(light), m = v => v.reduce((s, q) => s + q, 0) / v.length, [mx, my] = [m(x), m(y)]; let s = 0, sx = 0, sy = 0; for (let i = 0; i < x.length; i++) { s += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; } return s / Math.sqrt(sx * sy); };
// The colour half of the points are lighter than: the one most of a surface has.
const most = p => [0, 1, 2].map(c => Array.from({ length: p.width * p.height }, (_, i) => p.data[i * 4 + c]).sort((a, b) => a - b)[(p.width * p.height) >> 1]);
const STEPS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
// The format's own rules for mode 6, written apart from the encoder.
function unpack(width, height, bytes) {
  const out = Buffer.alloc(width * height * 4), across = Math.ceil(width / 4);
  for (let k = 0; k < bytes.length / 16; k++) {
    let b = bytes.readBigUInt64LE(k * 16) | bytes.readBigUInt64LE(k * 16 + 8) << 64n; const take = n => { const v = Number(b & ((1n << BigInt(n)) - 1n)); b >>= BigInt(n); return v; };
    assert.equal(take(7), 64, 'every block is of mode 6'); const ends = Array.from({ length: 8 }, () => take(7)), low = [take(1), take(1)];
    for (let i = 0; i < 16; i++) { const s = STEPS[take(i ? 4 : 3)], x = (k % across) * 4 + (i & 3), y = Math.floor(k / across) * 4 + (i >> 2); if (x < width && y < height) for (let c = 0; c < 4; c++) out[(y * width + x) * 4 + c] = ((64 - s) * (ends[c * 2] * 2 + low[0]) + s * (ends[c * 2 + 1] * 2 + low[1]) + 32) >> 6; }
  }
  return { width, height, data: out };
}

test('the middle becomes the asked colour, and light and dark stay as strong and where they were', () => {
  for (const rgb of [[200, 30, 30], [0, 100, 0], [40, 80, 200], [90, 90, 90]]) {
    const p = recolour(planks, rgb.map(v => v / 255)), got = most(p);
    assert.ok(got.every((v, i) => Math.abs(v - rgb[i]) <= 3), `${rgb} came out as ${got}`);
    assert.ok(Math.abs(contrast(p) / contrast(planks) - 1) < 0.1, 'contrast'); assert.ok(alike(p, planks) > 0.98, 'structure');
  }
  // Control: one flat colour has the colour and none of the detail.
  assert.ok(contrast(picture(64, 64, () => [200, 30, 30, 255])) < 0.001);
});
test('a bright colour keeps its hue and most of its detail', () => {
  const p = recolour(planks, [1, 0.82, 0]), [r, g, b] = most(p);
  assert.ok(r > 215 && g > 170 && b < 70, `${[r, g, b]}`); assert.ok(alike(p, planks) > 0.9 && contrast(p) > contrast(planks) * 0.5);
});
test('holes stay holes, and what lies in them does not count for the colour', () => {
  const wire = picture(32, 32, (x, y) => x % 8 < 2 || y % 8 < 2 ? [120, 120, 120, 255] : [255, 0, 255, 0]), p = recolour(wire, [0, 0.4, 0]);
  for (let i = 3; i < p.data.length; i += 4) assert.equal(p.data[i], wire.data[i]);
  assert.deepEqual(colourOf(p).mean.map(toByte), [0, 102, 0]);
  const small = half(p); assert.ok(small.data[3] > 0 && small.data[0] < 10, 'the magenta of the holes is not in the smaller levels');
});
test('the packed blocks say what the picture said, alpha as well', () => {
  const p = recolour(planks, [0.8, 0.1, 0.1]); for (let i = 0; i < 32 * 64; i++) p.data[i * 4 + 3] = 90;
  const q = unpack(64, 64, bc7(p)); let off = 0; for (let i = 0; i < p.data.length; i++) off += Math.abs(p.data[i] - q.data[i]);
  assert.ok(off / p.data.length < 2, `off by ${off / p.data.length} of 255`);
  assert.equal(levels(p).levels, 7); assert.equal(levels(p).bytes.length, [256, 64, 16, 4, 1, 1, 1].reduce((a, n) => a + n * 16, 0));
  assert.deepEqual([levels(planks, { most: 16 }).width, levels(planks, { most: 16 }).levels], [16, 5]);
});
test('a PNG is read back point for point, whatever filter its rows have', () => {
  const p = picture(9, 6, (x, y) => [x * 20, y * 40, (x * y * 7) & 255, 255 - x * 9]), chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };
  const rows = []; for (let y = 0; y < 6; y++) { const f = y % 5, row = Buffer.alloc(37); row[0] = f; for (let x = 0; x < 36; x++) { const at = (i, j) => i < 0 || j < 0 ? 0 : p.data[j * 36 + i], [l, u, c] = [at(x - 4, y), at(x, y - 1), x < 4 ? 0 : at(x - 4, y - 1)], q = l + u - c, near = [l, u, c].reduce((a, v) => Math.abs(q - v) < Math.abs(q - a) ? v : a); row[1 + x] = p.data[y * 36 + x] - [0, l, u, (l + u) >> 1, near][f]; } rows.push(row); }
  const head = Buffer.alloc(13); head.writeUInt32BE(9, 0); head.writeUInt32BE(6, 4); head.set([8, 6, 0, 0, 0], 8);
  assert.deepEqual(readPng(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])), p);
});

const tex = (...h) => h.map((paramHash, i) => ({ paramHash, bound: true, key: '000000000000000' + i }));
test('each material gets the way that fits it', () => {
  assert.deepEqual(keepPlan({ name: 'standard', textures: tex('0xC8E8C282', '0x2C8D7182'), params: [] }), { via: 'pictures', slots: [{ slot: '0xC8E8C282', key: '0000000000000000' }], palette: true });
  assert.equal(keepPlan({ name: 'standard_glass_breakable', textures: tex('0xC8E8C282'), params: [] }).palette, false);
  assert.equal(keepPlan({ name: 'standard_4lyr', textures: tex('0x346394EA', '0x7D4F12E2', '0x1BFEA9D3', '0x694D88E2'), params: [] }).slots.length, 4);
  assert.equal(keepPlan({ name: 'standard_emissive_layer', textures: tex('0xC8E8C282', '0x2C8D7182'), params: [{ hash: '0x7AB0FD74' }] }).via, 'light');
  // What cannot be kept says so before it is done flat.
  assert.match(keepPlan({ name: 'prop_batch_slod', textures: tex('0x0149D3C3'), params: [] }).why, /plain material/);
  assert.match(keepPlan({ name: 'standard', textures: [{ paramHash: '0xC8E8C282', bound: true }], params: [] }).why, /in the model itself/);
  const card = keepPlan({ name: 'standard_fluorescence_alpha', textures: tex('0xC8E8C282', '0x2C8D7182'), params: [] }); assert.deepEqual([card.via, card.plain, card.slots.length], ['pictures', true, 1]);
  assert.match(keepPlan({ name: 'standard_alpha_water', textures: tex('0xC8E8C282'), params: [] }).why, /flowing water/);
  assert.match(keepPlan({ name: 'standard_fur', textures: tex('0xC8E8C282'), params: [] }).shared, /every thing of this model/); assert.equal(keepPlan({ name: 'standard', textures: tex('0xC8E8C282'), params: [] }).shared, undefined);
  assert.equal(keepPlan({ name: 'signs', textures: tex('0x0149D3C3'), params: [] }).via, null);
});
const RED = [200 / 255, 30 / 255, 30 / 255], whole = tint => [[tint, 1, 0, 0, 1, 0, 0, 1], [tint, 1, 1, 1, 1, 0, 0, 1]];
const seenAs = (gain, c) => gain.map((g, i) => toByte(g * toLight(c[i] / 255))), bright = c => brightness(c.map(v => toLight(v / 255)));
test('a tint is only for a picture of one hue, and never without bounds', () => {
  const brown = picture(16, 16, () => [150, 105, 65, 255]), g = workOut(shownOf(brown), null, [0, 0.5, 0]);
  assert.equal(g.picture, undefined); assert.deepEqual(seenAs(g.gains[0], [150, 105, 65]), [0, 128, 0]);
  assert.ok(workOut(shownOf(picture(16, 16, x => x < 8 ? [200, 20, 20, 255] : [20, 20, 200, 255])), null, [0, 0.5, 0]).picture, 'two hues need a picture of their own');
  assert.ok(workOut(shownOf(picture(4, 4, () => [170, 8, 170, 255])), null, [0, 1, 0]).picture, 'a picture without green cannot be multiplied into green');
  assert.ok(MOST_GAIN <= 64, 'the engine takes no more'); assert.ok(shownOf(planks).spread < 0.12); assert.equal(workOut(shownOf(brown), null, [0, 0.5, 0], { alone: false }).gains.length, 1);
});
test('a sign made of tints keeps its symbol: the plate gets the colour, the symbol stays as much darker or lighter', () => {
  const sign = symbol => ({ palette: { width: 4, points: [[255, 205, 0, 255], symbol, [255, 187, 255, 255], [255, 187, 255, 255]] }, parts: [[0, 0.6, 0, 0, 1, 0, 0, 1], [1, 0.4, 1, 1, 1, 0, 0, 1]] });
  for (const symbol of [[55, 55, 55, 255], [255, 255, 255, 255]]) {
    const s = sign(symbol), { gains, picture: made } = workOut(shownOf(null, s), s, RED), plate = seenAs(gains[0], [255, 255, 255]), on = seenAs(gains[1], [255, 255, 255]);
    assert.equal(made, undefined); assert.equal(gains.length, 4); assert.ok(plate.every((v, i) => Math.abs(v - [200, 30, 30][i]) <= 12), `${plate}`);
    const was = bright(symbol) / bright([255, 205, 0]), is = bright(on) / bright(plate); assert.ok(was < 1 ? is < 0.2 : is > 1.3, `${on} on ${plate}`);
  }
  assert.deepEqual([...tintShares(sign([0, 0, 0, 255]))].map(([k, v]) => [k, +v.toFixed(2)]), [[0, 0.6], [1, 0.4]]);
});
test('the tints of a road sign are read from the model of the game', { skip: !(GAME && VICERPF_VERSION) && 'needs vicerpf and the game\'s own files' }, () => {
  const file = 'levels.rpf/levels/americas/props/signs/am_signs_roadside.rpf/prop_am_sign_leftturnfork_01a.zft', surface = readSurface(execFileSync(VICERPF, ['cat', path.join(GAME, file)], { maxBuffer: 1 << 28 }));
  const plate = surface.find(m => m.palette && tintShares(m).size > 3), shares = [...tintShares(plate)], hex = i => plate.palette.points[i].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
  assert.equal(hex(shares[0][0]), 'ffcd00', 'most of it is the yellow plate'); const symbol = shares.find(([t]) => hex(t) === '373737');
  assert.ok(shares[0][1] > 0.35 && shares[0][1] < 0.45 && symbol[1] > 0.1 && symbol[1] < 0.17, 'the back of the plate and its post are larger than the dark symbol on it');
});
test('the corners of a model lie where the game says its box is', { skip: !(GAME && VICERPF_VERSION) && 'needs vicerpf and the game\'s own files' }, () => {
  // One of each way the axes are packed, one with pictures before its meshes and one whose meshes carry marks in their counts. The boxes are those of the archetypes.
  const boxes = { 'furniture/am_chairs.rpf/prop_am_chair_plastic_04a.zft': [-0.272, -0.26, 0, 0.272, 0.309, 0.83], 'electronics/am_electronics.rpf/prop_am_tv_02a.zft': [-0.394, -0.074, 0, 0.394, 0.111, 0.534],
    'interiors/am_medical.rpf/prop_am_storage_medical_01a.zft': [-0.228, -0.165, 0, 0.266, 0.165, 0.274], 'vehicles_static/am_scrap.rpf/prop_am_wreck_pickup_ganado_01a.zft': [-0.999, -2.831, -0.127, 0.999, 2.459, 0.944] };
  for (const [file, box] of Object.entries(boxes)) {
    const body = execFileSync(VICERPF, ['cat', path.join(GAME, 'levels.rpf/levels/americas/props/' + file)], { maxBuffer: 1 << 28 }), lo = [9, 9, 9], hi = [-9, -9, -9];
    eachTriangle(body, secondPart(body), (_, T) => { for (const p of T) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } });
    assert.ok([...lo, ...hi].every((v, k) => Math.abs(v - box[k]) < 0.01), `${file}: ${[...lo, ...hi].map(v => v.toFixed(3))}`);
  }
});
test('only the part of a picture that is on the thing counts', () => {
  // The left half is brown and on the thing, the right half white and on another.
  const atlas = picture(32, 32, x => x < 16 ? [120, 80, 40, 255] : [255, 255, 255, 255]), left = { palette: null, parts: [[255, 1, 0, 0, 0.49, 0, 0, 1], [255, 1, 0.49, 1, 0.49, 0, 0, 1]] };
  assert.deepEqual(shownOf(atlas, left).mean.map(toByte), [120, 80, 40]); assert.ok(shownOf(atlas).mean[2] > 0.3); assert.ok(shownOf(atlas).spread > shownOf(atlas, left).spread);
  assert.ok(pointsOn({ parts: whole(0) }, 500).every(([, u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1));
});
test('the asked colour is that of the larger stripe, not of the middle between two', () => {
  const stripes = picture(50, 50, x => x % 5 < 3 ? [110, 110, 110, 255] : [200, 200, 200, 255]), got = most(recolour(stripes, RED)); assert.ok(got.every((v, i) => Math.abs(v - [200, 30, 30][i]) <= 30), `${got}`);
  assert.ok(contrast(recolour(stripes, RED)) > contrast(stripes) * 0.5);
});
test('a light plate on a black foot is what the colour is of, a few white letters on black are not', () => {
  assert.equal(middleOf([[0.04, 60], [0.5, 40]]), 0.5); assert.ok(middleOf([[0.04, 88], [0.9, 12]]) < 0.06); assert.equal(middleOf([[0.07, 55], [0.32, 45]]), 0.07, 'stripes: the wider one');
});
test('from changes one colour of a print and leaves the others', () => {
  const print = picture(48, 16, x => x < 16 ? [30, 60, 190, 255] : x < 32 ? [240, 240, 235, 255] : [200, 160, 30, 255]), at = (p, x) => [...p.data.subarray(x * 4, x * 4 + 3)], blue = [0, 0, 1];
  const p = recolour(print, RED, { from: blue }); assert.ok(at(p, 5)[0] > 150 && at(p, 5)[2] < 60, `${at(p, 5)}`); assert.deepEqual([at(p, 20), at(p, 40)], [at(print, 20), at(print, 40)]);
  assert.ok(Math.abs(shownOf(print, null, { from: blue }).part - 1 / 3) < 0.05); assert.ok(shownOf(print, null, { from: [0, 0.6, 0] }).part < 0.01);
  const white = recolour(print, RED, { from: [1, 1, 1] }); assert.deepEqual([at(white, 5), at(white, 40)], [at(print, 5), at(print, 40)]); assert.ok(at(white, 20)[1] < 60);
  // The same through a tint that has a colour itself.
  const s = { palette: { width: 1, points: [[255, 200, 160, 255]] }, parts: whole(0) }, how = workOut(shownOf(print, s, { from: blue }), s, RED, { from: blue }), q = recolour(print, how.rgb, how.picture), t = seenAs(how.gains[0], at(q, 5)); assert.ok(t.every((v, i) => Math.abs(v - [200, 30, 30][i]) <= 15), `${t}`);
});
test('of the pictures of a print only those that hold its colours are made again', () => {
  const row = (key, at, width = 1024) => ({ key, at, width, height: width });
  assert.deepEqual(printPictures([row('dd', 0x790), row('bb', 0x814), row('aa', 0x810), row('aa', 0x820), row('cc', 0x830, 4), row('0000000000000000', 0x840)]).map(p => p.key), ['aa']); assert.deepEqual(printPictures(undefined), []);
});
test('where a second picture says the tint is not, its stripes stay lighter in the new colour', () => {
  const wool = picture(32, 8, (x, y) => { const v = 150 + (noise(x, y) * 10 | 0); return [v, v, v, 255]; }), places = picture(32, 8, x => [0, 0, 128, x % 16 < 10 ? 255 : 0]), blue = [28, 130, 209].map(v => toLight(v / 255));
  assert.ok(masks(places, blue)); assert.equal(masks(places, [1, 1, 0.9]), false, 'a white tint'); assert.equal(masks(picture(4, 4, () => [0, 0, 128, 255]), blue), false, 'a tint that is everywhere');
  const looks = underTint(wool, places, blue), red = recolour(looks, RED), at = (p, x) => [...p.data.subarray(x * 4, x * 4 + 3)];
  assert.ok(at(looks, 2)[2] > at(looks, 2)[0] + 40 && Math.abs(at(looks, 12)[2] - at(looks, 12)[0]) < 3); assert.ok(at(red, 2)[0] > at(red, 2)[1] * 3); assert.ok(at(red, 12)[1] > at(red, 2)[1] + 60, `${at(red, 2)} ${at(red, 12)}`);
});
test('of a wall of lamps the lamps get the colour, and the dark between them stays dark', () => {
  const lamps = picture(32, 32, (x, y) => x % 4 && y % 4 ? [240, 240, 240, 255] : [20, 20, 20, 255].map((v, i) => i < 3 && x % 4 === 0 ? v : i < 3 ? 25 : v)), few = picture(32, 32, (x, y) => x % 4 === 1 && y % 4 === 1 ? [240, 240, 240, 255] : [50, 50, 50, 255]);
  for (const p of [lamps, few]) { const how = workOut(shownOf(p, null, { light: true }), null, RED, { alone: false }), q = recolour(p, how.rgb, how.picture), o = (32 + 1) * 4; assert.ok(Math.abs(q.data[o] - 200) < 25 && q.data[o + 1] < 60, `${[...q.data.subarray(o, o + 3)]}`); assert.ok(q.data[0] < 70); }
});
test('colours go by the words people use', () => {
  assert.deepEqual(colourNamed('dark green'), [0, 100, 0]); assert.deepEqual(colourNamed('Light Gray'), colourNamed('lightgrey')); assert.ok(colourNamed('pale pink')[1] > colourNamed('pink')[1]);
  assert.equal(colourNamed('greenish mud'), null); assert.equal(colourNamed('constructor'), null);
});
test('a word for clothing means what this person wears of it, by its place in their list', () => {
  const on = ['heads', 'tshirts', 'hair', 'shorts'].map(category => ({ category })), pieces = part => wornParts(on, part)?.map(w => w.piece);
  assert.deepEqual(pieces(), [1, 3]); assert.deepEqual(pieces('shirt'), [1]); assert.deepEqual(pieces('hair'), [2]); assert.deepEqual(pieces([3, 'shirt']), [3, 1]);
  // Paint and hair colour are worn but not drawn: the numbers are those of what is drawn.
  const has = ['shorts', 'brows', 'shirts'].map((category, i) => ({ category, item: '0x' + i, categoryHash: '0xA' + i })), drawn = [0, 2].map((i, piece) => ({ piece, item: '0x' + i, category: '0xA' + i }));
  assert.deepEqual(wornParts(drawnParts(drawn, has), 'shirt').map(w => w.piece), [1]);
  assert.deepEqual(pieces('hat'), []); assert.equal(wornParts(on, 'blorb'), null);
});
test('a clear pane is told from a cut-out, which has places that are whole', () => {
  assert.equal(isClear(picture(16, 16, () => [200, 200, 200, 30])), true);
  assert.equal(isClear(picture(16, 16, x => [200, 200, 200, x < 2 ? 255 : 0])), false); assert.equal(isClear(planks), false);
});
