// vision.judge without the game: a small drawn world (boxes and stick people on a textured ground) seen by a camera,
// recorded as vision.take records it, right and with one thing wrong. What is wrong has to be found, and only that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimsOf, expected } from '../../mcp/lang/judge/sentence.mjs';
import { W, H, CAST, draw, film, ask, stand, still } from './vision-judge-fixture.mjs';
import { colourName, coloursIn, lightOf, fixedMask, sharpness, encodePng } from '../../mcp/lang/judge/pixels.mjs';
import { decodePng } from '../../mcp/lang/modules/capture.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Natives } from '../../mcp/natives.mjs';
import { install } from '../../mcp/lang/modules/vision_judge.mjs';

test('a right scene passes, with the picture as a ground', () => {
  const a = ask(film(stand(still)), 'the woman stands to the left of the red car, facing the camera');
  assert.equal(a.verdict, 'yes', JSON.stringify(a.r.filter(x => x.verdict !== 'yes'), null, 1));
  assert.ok(a.of('present', 'woman').basis.includes('picture')); assert.ok(a.of('colour').basis.includes('picture')); assert.deepEqual(a.notJudged, []);
});
test('one thing wrong each time, and that one is named', () => {
  const near = [
    ['colour', film(stand(still), { rgb: { car: [30, 60, 200] } }), 'the red car', 'car'],
    ['faces', film(stand({ ...still, woman: { p: [-1.6, 0, 0], h: 0 } })), 'the woman faces the camera', 'woman'],
    ['uncovered', film(stand(still), { blockers: [{ box: { p: [-1.3, -2, 0], r: [0, 0, 0], min: [-0.4, -0.1, 0], max: [0.4, 0.1, 3] }, rgb: [120, 120, 125] }] }), 'the woman stands', 'woman'],
    ['grounded', film(stand({ crate: { p: [0, 0, 0.15], h: 20 } })), 'the crate', 'crate'], ['grounded', film(stand({ woman: { p: [0, 0, -0.2], h: 180 } })), 'the woman stands', 'woman'],
    ['whole', film(stand({ car: { p: [4.4, 0, 0], h: 90 } })), 'the car', 'car'], ['sharp', film(stand(still), { soft: 4 }), 'the red car', 'car'], ['lit', film(stand(still), { dark: 0.1 }), 'the car', 'car'],
    ['holdhands', film(stand({ woman: { p: [-0.6, 0, 0], h: 180 }, man: { p: [0.4, 0, 0], h: 180 } })), 'the man and the woman hold hands', 'man'],
    ['clean', film(stand(still), { hud: true }), 'the red car', null], ['relation', film(stand({ ...still, woman: { p: [2.9, -1.5, 0], h: 180 } })), 'the woman stands to the left of the car', 'woman'],
    ['alone', film(stand(still), { others: [{ kind: 'ped', at: [0.5, 0.5], distanceM: 20, seen: true }] }), 'the woman stands there with nobody else in the picture', null],
  ];
  for (const [kind, f, sentence, who] of near) { const a = ask(f, sentence), x = a.of(kind, who); assert.equal(x?.verdict, 'no', `${kind}: ${JSON.stringify(x)}`); assert.equal(a.verdict, 'no'); }
});
test('the near misses of the test pass when they are put right', () => {
  for (const [kind, f, sentence, who] of [['grounded', film(stand({ crate: { p: [0, 0, 0], h: 20 } })), 'the crate', 'crate'], ['whole', film(stand({ car: { p: [0, 1, 0], h: 90 } })), 'the car', 'car'],
    ['holdhands', film(stand({ woman: { p: [-0.36, 0, 0], h: 180 }, man: { p: [0.36, 0, 0], h: 180 } })), 'the man and the woman hold hands', 'man'], ['handsup', film(stand({ man: { p: [0, 0, 0], h: 180, pose: 'handsup' } })), 'the man raises his hands', 'man']])
    { const x = ask(f, sentence).of(kind, who); assert.equal(x?.verdict, 'yes', `${kind}: ${JSON.stringify(x)}`); }
});
test('hands up is hands at the shoulders too; above the head is not', () => {
  const f = film(stand({ man: { p: [0, 0, 0], h: 180 } })), set = z => { for (const r of f.T.rows) for (const x of ['lhand', 'rhand']) r.c.man.b[x][2] = z; return s => ask(f, s, false).verdict; };
  const up = set(1.42); assert.equal(up('the man raises his hands'), 'yes'); assert.equal(up('the man stands with his hands up'), 'yes'); assert.equal(up('the man has his hands above his head'), 'no'); assert.equal(set(0.85)('the man raises his hands'), 'no'); assert.equal(set(1.9)('the man has his hands in the air'), 'yes');
});
test('lines through both say whether two things are in each other, whatever their boxes do', () => {
  const pair = m => { const f = film(stand({ ...still, crate: { p: [2.4, 0, 0], h: 0 } })); for (const p of f.T.probes) p.inside = [{ a: 'car', b: 'crate', m }]; return ask(f, 'the crate and the red car').of('solid', 'crate'); };
  assert.equal(pair(0.3).verdict, 'no'); assert.match(pair(0.3).why, /30 cm into car/); assert.equal(pair(-0.1).verdict, 'yes');
});
test('an arm that moves while somebody stands there does not make them covered', () => {
  // The two quiet pictures differ where her arm and side went: those pixels cannot say anything about her.
  const wall = [{ box: { p: [-1.3, -2, 0], r: [0, 0, 0], min: [-0.4, -0.1, 0], max: [0.4, 0.1, 3] }, rgb: [120, 120, 125] }];
  const moved = blockers => { const f = film(stand(still), { blockers }), load = f.load, p = load(f.T.quiet[0][0]), q = { ...p, px: Buffer.from(p.px) }, box = [0.33, 0.4, 0.4, 0.56].map((v, i) => Math.round(v * (i % 2 ? H : W))); for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) { const i = (y * W + x) * 3; for (let k = 0; k < 3; k++) q.px[i + k] = 255 - q.px[i + k]; } f.T.quiet[0] = [f.T.quiet[0][0], 'moved']; return ask({ T: f.T, load: n => n === 'moved' ? q : load(n) }, 'the woman is not covered').of('uncovered', 'woman'); };
  assert.equal(moved([]).verdict, 'yes', JSON.stringify(moved([]))); assert.equal(moved(wall).verdict, 'no', JSON.stringify(moved(wall)));
});
test('text on the screen is what stays when the camera turns; a scene alone is not', () => {
  const pic = (dx, dy, text) => { const w = 320, h = 180, px = Buffer.alloc(w * h * 3), noise = (x, y) => { const v = Math.sin((x >> 2) * 12.9898 + (y >> 2) * 78.233) * 43758.5453; return 40 + 150 * (v - Math.floor(v)); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const on = text && y > 140 && y < 156 && x > 90 && x < 230 && ((x >> 2) ^ (y >> 3)) & 1; px.fill(on ? 245 : noise(x + dx + 500, y + dy + 500), (y * w + x) * 3, (y * w + x) * 3 + 3); } return { px, width: w, height: h, channels: 3 }; };
  const look = text => fixedMask(pic(0, 0, text), [pic(33, 25, text), pic(19, -30, text)]);
  assert.ok(look(true).blocks >= 3); assert.equal(look(false).blocks, 0); assert.ok(look(true).box[1] > 0.7);
});
test('the light is taken into account before something is called white', () => {
  const warm = [1, 0.88, 0.76], px = Buffer.alloc(100 * 60 * 3); for (let i = 0; i < 6000; i++) for (let k = 0; k < 3; k++) px[i * 3 + k] = (i % 100 < 50 ? 150 : 210) * warm[k];
  const d = { px, width: 100, height: 60, channels: 3 }, mask = new Uint8Array(6000).fill(0).map((_, i) => i % 100 < 50 ? 0 : 1); assert.ok(coloursIn(d, mask).shares.white < 0.1); assert.ok(coloursIn(d, mask, lightOf(d)).shares.white > 0.9);
});
test('a car stands on its tyres, whatever air there is under its body', () => {
  const car = (wheels, least) => { const f = film(stand(still)); for (const p of f.T.probes) { p.c.car.wheels = wheels; p.c.car.gap = { least, median: least + 0.04 }; } return ask(f, 'the red car').of('grounded', 'car').verdict; };
  assert.equal(car([4, 4], 0.12), 'yes'); assert.equal(car([0, 4], 0.27), 'no'); assert.equal(car([1, 4], 0.2), 'cannot tell'); assert.equal(car([4, 4], -0.2), 'no');
});
test('pictures taken too far apart do not show an interface', () => { const f = film(stand(still), { hud: true }); f.T.hud.apartMs = 9000; assert.equal(ask(f, 'the red car').of('clean').verdict, 'cannot tell'); });
test('what it cannot measure it says, and one picture shows nothing happening', () => {
  const a = ask(film(stand(still)), 'the elegant woman gets into the car'); assert.deepEqual(a.notJudged, ['elegant']); assert.equal(a.of('enter').verdict, 'cannot tell'); assert.equal(a.verdict, 'cannot tell');
  assert.equal(ask(film(stand(still)), 'the horse stands there').of('present').verdict, 'no');
});
test('without the pictures of the empty scene nothing is said to be seen', () => {
  const f = film(stand(still)); f.T.solo = []; const a = ask(f, 'the woman stands, facing the camera'); assert.ok(a.of('faces').fromStateOnly); assert.ok(!a.of('present', 'woman').basis.includes('picture')); assert.equal(a.of('lit', 'woman').verdict, 'cannot tell');
});
test('a word that turns the meaning round is judged turned round, or left open; never as if it were not there', () => {
  const red = film(stand(still)), blue = film(stand(still), { rgb: { car: [30, 60, 200] } }), of = (f, s) => ask(f, s, false).verdict;
  assert.equal(of(red, 'the car is red'), 'yes'); assert.equal(of(red, 'the car is not red'), 'no'); assert.equal(of(blue, "the car isn't red"), 'yes');
  assert.equal(of(red, "the woman isn't facing the camera"), 'no'); assert.equal(of(red, 'there is no car'), 'no'); assert.equal(of(red, 'there is no dog'), 'yes'); assert.equal(of(red, 'the woman stands without a car'), 'no');
  for (const s of ['only the car is red', 'the car is red or blue', 'the car is not only red', 'the car is no longer red', 'neither the woman nor the car is red', 'the car is almost red', 'nobody stands there', 'the car is red unless it is blue']) assert.equal(of(red, s), 'cannot tell', s);
  for (const [s, v] of [['two people stand there', 'no'], ['fewer than two people', 'yes'], ['at least one person', 'yes'], ['more than one person', 'no'], ['only one person', 'yes']]) assert.equal(of(red, s), v, s);
  // Words nobody counted on: whatever they mean, the answer is neither yes nor its opposite.
  for (const w of ['anything but', 'far from', 'scarcely', 'all but', 'frobnicately un']) for (const f of [red, blue]) assert.equal(of(f, `the car is ${w} red`), 'cannot tell', w);
  const odd = ask(red, 'the elegant woman stands next to the red car'); assert.ok(odd.r.filter(x => !x.assumed).every(x => x.verdict === 'yes')); assert.equal(odd.verdict, 'cannot tell'); assert.ok(odd.unsure.some(x => /elegant/.test(x)));
  // What a request takes for granted does not contradict what it says.
  assert.ok(!expected(CAST, claimsOf('the woman stands behind the car', CAST).claims).some(c => c.kind === 'uncovered' && c.who === 'woman'));
});
test('who stops is who was going', () => {
  const who = s => claimsOf(s, CAST).claims.filter(c => c.does === 'stops').map(c => c.who).join();
  for (const [s, w] of [['the man stops walking', 'man'], ['the woman walks to the car and stops', 'woman'], ['the man stops', 'man'], ['the car drives up and stops', 'car'], ['the man drives the car and stops', 'car'], ['the woman gets into the car, drives off and stops', 'car'], ['the man stops driving', 'car'], ['the man gets out of the car, walks and stops', 'man']]) assert.equal(who(s), w, s);
  assert.ok(!claimsOf('the man stops walking', CAST).claims.some(c => c.does === 'walks'));
});
// The recorder with a game made of stubs: a script stopped while somebody is hidden can send nothing itself any more.
test('a script that dies during a take leaves nobody invisible', async () => {
  const visible = { '0x1:0x1': true, '0x2:0x1': true }, sent = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-take-')); let stopped = false;
  class Entity { constructor(h) { this.handle = h; } } class GtaError extends Error {}
  const answer = ({ name, args = [] }) => { const h = args[0]?.handle; if (name === 'SET_ENTITY_VISIBLE') throw Error('hidden past the addon: nobody would show it again if this program were killed'); if (name === 'IS_ENTITY_VISIBLE') return visible[h]; if (name === 'GET_ENTITY_TYPE') return 3; if (name === 'GET_ENTITY_MODEL') return 1; if (name === 'DOES_ENTITY_EXIST') return true;
    if (name === 'GET_MODEL_DIMENSIONS') return { value: null, bufs: [{ floats: [-1, -1, 0] }, { floats: [1, 1, 1] }] }; if (/COORDS?$/.test(name)) return [0, h ? 5 : 0, 0]; if (/ROT/.test(name)) return [0, 0, 0]; if (/FOV/.test(name)) return 50; if (/CLOCK/.test(name)) return 12; if (name.includes('SHAPE_TEST_LOS')) return 1; if (name === 'GET_SHAPE_TEST_RESULT') return { value: 2, bufs: [{ cells: ['0x0'] }, { floats: [0, 0, 0] }, {}, { cells: ['0x0', '0x0'] }] }; return false; };
  const s = { images: [], h: {} }, natives = new Natives(); natives.load?.();
  // The addon's part of it (engine/unseen.cpp; tools/check/check-unseen.mjs shows that one): it knows whom it has out of sight.
  const unseen = new Set(), addon = ({ hide = true, entities }) => { const list = entities || [...unseen], shown = []; for (const h of list) if (hide) { unseen.add(h); visible[h] = false; } else if (unseen.delete(h)) { visible[h] = true; shown.push(h); } return { state: 'verified', value: { shown } }; };
  const E = { natives, bridge: { request: async (op, o) => { sent.push(op); assert.equal(op, 'entity.unseen'); return addon(o); } } };
  const png = encodePng(8, 4, Buffer.alloc(96, 90)); let shots = 0;
  const globals = { capture: { clock: () => performance.now(), status: async () => ({ outDir: dir }) }, game: { weather: async () => null }, world: { interior: async () => null, scan: async () => ({ peds: [], vehicles: [] }) },
    native: { batch: async list => { if (stopped) throw Error('the script was stopped'); return list.map(c => answer(Array.isArray(c) ? { name: c[0], args: c.slice(1) } : c)); } },
    shot: async o => { fs.writeFileSync(o.save, png); if (/without/.test(o.save)) { stopped = true; throw Error('the script was stopped'); } shots++; return { via: 'helper', width: 8, height: 4, frame: { clockMs: performance.now() } }; } };
  const { into } = install({ globals, GtaError, s, E, handleOf: async e => e.handle, sleep: async () => {}, files: null, Entity, op: async (_, o) => { if (stopped) throw Error('the script was stopped'); const r = addon(o); return { ...r.value, state: r.state }; } });
  await assert.rejects(into.vision.take({ crate: new Entity('0x1:0x1'), table: new Entity('0x2:0x1') }), /stopped/);
  assert.ok(shots > 0); assert.equal(Object.values(visible).filter(v => !v).length, 1, 'one is hidden when the script dies');
  for (const end of s.onFail || []) await end();
  assert.deepEqual(Object.values(visible), [true, true]); assert.equal(sent.length, 1);
});
test('colours, sharpness and the picture format', () => {
  for (const [n, c] of Object.entries({ red: [190, 20, 25], blue: [30, 60, 190], white: [235, 235, 230], black: [18, 18, 20], yellow: [230, 205, 30], green: [40, 140, 50], grey: [120, 122, 118], pink: [240, 120, 180], orange: [230, 120, 20] })) assert.equal(colourName(...c), n);
  const a = draw([]), b = draw([], { soft: 3 }); assert.ok(sharpness(a).score > 1.4 * sharpness(b).score); const p = decodePng(encodePng(W, H, a.px)); assert.equal(Buffer.compare(p.px, a.px), 0);
});
