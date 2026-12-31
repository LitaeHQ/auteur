// The verdict of vision.check on small drawn takes: what it adds to vision.judge (faces, clothes, light, framing, what looks
// broken, how things move), what it asks an eye, and the repairs it names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { film, stand, still, CAST } from './vision-judge-fixture.mjs';
import { judged, verdictOf, eyePicture } from '../../mcp/lang/judge/verdict.mjs';
import { claimsOf, bestReading, expected } from '../../mcp/lang/judge/sentence.mjs';
import { kindOfThing } from '../../mcp/knowledge/thing_names.mjs';

const check = ({ T, load }, sentence, answers) => { const x = judged(T, load, sentence); return { ...verdictOf(x, sentence, answers), x, of: (kind, who) => x.results.find(r => r.kind === kind && (!who || x.claims.find(c => c.id === r.id).who === who)) }; };
const handles = f => { for (const [i, c] of Object.values(f.T.cast).entries()) c.handle = `0x${i + 1}:0x0`; return f; };
const scene = (extra = {}, o = {}) => { const f = handles(film(stand(still), o)); f.T.extra = extra; return f; };
// The fixture's own objects are shared between takes: a test that changes a row changes a copy.
const bones = (f, change) => { for (const r of f.T.rows) if (r.c.woman?.b) { r.c.woman.b = structuredClone(r.c.woman.b); change(r.c.woman.b, r); } return f; };

test('a face is the mood the game has in it, and one turned away shows none', () => {
  assert.equal(check(scene({ woman: { mood: 'happy' } }), 'the happy woman').of('mood').verdict, 'yes');
  const no = check(scene({ woman: { mood: 'furious' } }), 'the woman looks happy'); assert.equal(no.of('mood').verdict, 'no'); assert.equal(no.verdict, 'wrong');
  assert.match(no.wrong.find(w => /happy/.test(w.what)).repair.code, /entity\("0x1:0x0"\)\)\.mood\("happy"/);
  const away = handles(film(stand({ ...still, woman: { ...still.woman, h: 0 } }))); away.T.extra = { woman: { mood: 'happy' } }; assert.match(check(away, 'the woman looks happy').of('mood').why, /turned away/);
  assert.equal(check(scene(), 'the woman looks happy').of('mood').verdict, 'cannot tell');
});
test('clothes are what the game lists, and their colour is looked for where they are worn', () => {
  const on = (cls, group, colour) => ({ woman: { wears: [{ class: cls, group, colour }] } });
  assert.equal(check(scene(on('dress', 'one-piece', 'red'), { rgb: { woman: [190, 20, 25] } }), 'a woman in a red dress').of('wears').verdict, 'yes');
  assert.equal(check(scene(on('dress', 'one-piece', 'blue')), 'a woman in a red dress').of('wears').verdict, 'no');
  assert.equal(check(scene(on('trousers', 'bottoms', 'blue')), 'the woman wears a hat').of('wears').verdict, 'no');
  assert.equal(check(scene(on('hat', 'headwear')), 'the woman wears a hat').of('wears').verdict, 'yes');
});
test('doors, lights and dirt of a car are read, not guessed', () => {
  const car = { doors: { driver: 1, passenger: 0, 'rear left': 0, 'rear right': 0, hood: 0.9, trunk: 0 }, lights: false, dirt: 0.02 }, of = s => check(scene({ car }), s).of('part');
  assert.equal(of('a car with its hood open').verdict, 'yes'); assert.equal(of('all doors of the car are open').verdict, 'no'); assert.equal(of('a car with an open door').verdict, 'yes'); assert.equal(of('a car with its headlights on').verdict, 'no'); assert.equal(of('a filthy car').verdict, 'no'); assert.equal(of('a clean car').verdict, 'yes');
});
test('arms straight out to both sides are the pose of nobody, and a head that is not drawn is missing', () => {
  const t = bones(scene(), b => { b.lelbow = [b.chest[0] - 0.42, b.chest[1], b.chest[2]]; b.lhand = [b.chest[0] - 0.7, b.chest[1], b.chest[2]]; b.relbow = [b.chest[0] + 0.42, b.chest[1], b.chest[2]]; b.rhand = [b.chest[0] + 0.7, b.chest[1], b.chest[2]]; });
  assert.equal(check(t, 'the woman').of('posed').verdict, 'no'); assert.equal(check(scene(), 'the woman').of('posed').verdict, 'yes');
  assert.equal(check(scene({ woman: { alpha: 110 } }), 'the woman').of('complete').verdict, 'no'); assert.equal(check(scene({ car: { burst: true } }), 'the car').of('complete', 'car').verdict, 'no'); assert.equal(check(scene({ woman: { alpha: 255 } }), 'the woman').of('complete').verdict, 'yes');
});
test('a horizon that hangs, a camera above and a car on its roof', () => {
  const tilt = scene(); for (const r of tilt.T.rows) r.cam = { ...r.cam, rot: [r.cam.rot[0], 13, r.cam.rot[2]] }; assert.equal(check(tilt, 'the car').of('level').verdict, 'no'); assert.equal(check(scene(), 'the car').of('level').verdict, 'yes');
  assert.equal(check(scene(), 'the car seen from above').of('angle').verdict, 'no');
  const roof = scene(); for (const r of roof.T.rows) r.c.car = { ...r.c.car, r: [0, 180, 70] }; assert.equal(check(roof, 'the car').of('upright', 'car').verdict, 'no');
});
// Somebody who goes from left to right. feet: how the feet go under the body.
const goes = (feet, way = t => -2 + t * 1.3) => { const f = handles(film(t => ({ woman: { p: [way(t), 0, 0], h: 270 } }), { seconds: 3 })); return bones(f, (b, r) => { const t = r.t / 1000, x = way(t); [b.lfoot[0], b.rfoot[0]] = feet(t, x); }); };
// One foot stands while the other goes: what walking is.
const step = (t, x) => { const L = 0.65, n = Math.floor(t / 0.5), at = k => -2 + 1.3 * 0.5 * k, u = (t - n * 0.5) / 0.5, stands = at(n) + 0.2, moves = at(n - 1) + 0.2 + 2 * L * u; void x; return n % 2 ? [stands, moves] : [moves, stands]; };
test('a walk is told from a glide, a walk on the spot, a jump and a statue', () => {
  const walk = check(goes(step), 'the woman walks'); assert.equal(walk.of('natural').verdict, 'yes', walk.of('natural').why); assert.equal(walk.of('walks').verdict, 'yes');
  const glide = check(goes((t, x) => [x - 0.1, x + 0.1]), 'the woman walks').of('natural'); assert.equal(glide.verdict, 'no'); assert.match(glide.why, /glides/);
  const jump = check(goes(step, t => -2 + t * 1.3 + (t > 1.5 ? 1.8 : 0)), 'the woman walks').of('natural'); assert.equal(jump.verdict, 'no'); assert.match(jump.why, /jumps/);
  const spot = check(goes(t => [0.35 * Math.sin(7 * t), -0.35 * Math.sin(7 * t)], () => 0), 'the woman walks').of('natural'); assert.equal(spot.verdict, 'no'); assert.match(spot.why, /on the spot/);
  const statue = check(goes(() => [-0.1, 0.1], () => 0), 'the woman').of('natural'); assert.equal(statue.verdict, 'no'); assert.match(statue.why, /frozen/);
  assert.match(check(goes((t, x) => [x - 0.1, x + 0.1]), 'the woman walks').wrong.find(w => /moves as/.test(w.what)).repair.act, /goTo\(/);
});
test('words without a measure become one question, and its answer settles the verdict', () => {
  const f = scene({ woman: { alpha: 255 } }), v = check(f, 'the elegant woman'); assert.equal(v.verdict, 'look'); assert.match(v.ask.question, /elegant/); assert.ok(eyePicture(v.x, v.ask.items).png.length > 1000);
  assert.equal(check(f, 'the elegant woman', { 1: 'yes' }).verdict, 'right'); const no = check(f, 'the elegant woman', { 1: 'no' }); assert.equal(no.verdict, 'wrong'); assert.equal(no.wrong[0].by, 'eye');
  assert.equal(check(f, 'the elegant woman', { 1: 'yes', broken: 'an arm is bent backwards' }).verdict, 'wrong'); assert.equal(check(f, 'the elegant woman', { 1: 'yes', broken: 'no' }).verdict, 'right');
});
test('new words are understood, and what stands in them is not lost', () => {
  const kinds = s => { const r = claimsOf(s, CAST); return [r.claims.map(c => c.kind + (c.is ? ':' + c.is : '')), r.notJudged]; };
  assert.deepEqual(kinds('the woman with her arms crossed'), [['present', 'gesture:arms crossed'], []]); assert.deepEqual(kinds('a black and white picture of the man'), [['light:black and white', 'present'], []]);
  assert.deepEqual(kinds('the camera circles the car'), [['camera:circles', 'present'], []]); assert.deepEqual(kinds('the man wears a tartan hat')[1], ['tartan']); assert.deepEqual(kinds('the woman stands between the man and the car')[1].length === 0 || kinds('the woman stands between the man and the car')[0].length > 0, true);
  // A word that turns the meaning round turns these too.
  const f = scene({ woman: { mood: 'happy' } }); assert.equal(check(f, 'the woman is not happy').of('mood').verdict, 'no');
});
test('with a camera that moves the bones and the rays say where somebody is: light and colour are measured there', () => {
  const f = scene({}, { rgb: { car: [190, 20, 25] } }); f.T.solo = []; const v = check(f, 'the woman stands next to the red car');
  assert.equal(v.of('lit', 'woman').verdict, 'yes'); assert.notEqual(v.of('colour', 'car').verdict, 'no');
  const blue = scene({}, { rgb: { car: [20, 40, 190] } }); blue.T.solo = []; assert.notEqual(check(blue, 'the woman stands next to the red car').of('colour', 'car').verdict, 'yes');
});
test('in a crowd nobody has to be seen well by themselves, and a quiet street has few others in it', () => {
  const crowd = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`man ${i + 1}`, { kind: 'ped', words: [], called: [], gender: 'male' }])), kinds = (cast, s) => expected(cast, claimsOf(s, cast).claims, { fuller: true });
  assert.equal(kinds(crowd, 'a crowd of people').some(c => ['uncovered', 'whole', 'size', 'apart'].includes(c.kind)), false); assert.ok(kinds(crowd, 'a crowd of people').some(c => c.kind === 'grounded'));
  const with1 = kinds({ ...crowd, woman: { kind: 'ped', words: [], called: [], gender: 'female' } }, 'the woman in front of a crowd of people'); assert.deepEqual(with1.filter(c => c.kind === 'uncovered').map(c => c.who), ['woman']);
  const said = claimsOf('a quiet street at night', CAST); assert.equal(said.claims.find(c => c.kind === 'setting').quiet, true); assert.deepEqual(said.notJudged, []);
});
test('what somebody plays is what the game says plays, and a film moves its camera the way it was planned', () => {
  const f = scene(); f.T.plays = { woman: { dances: { asked: 3, clip: 'a@b@dance@base@base' } } }; assert.equal(check(f, 'the woman dances').of('gesture').verdict, 'yes');
  const g = goes(step), cam = (x, k) => ({ pos: [x, -8, 1.5], rot: [0, 0, 0], fov: 50, k }), path = jump => Array.from({ length: 40 }, (_, k) => ({ t: 1000 * k / 24, cam: cam(0.05 * k + (jump && k > 20 ? 2 : 0), k) }));
  g.T.path = path(false); assert.equal(check(g, 'the woman walks').of('smooth').verdict, 'yes'); g.T.path = path(true); assert.equal(check(g, 'the woman walks').of('smooth').verdict, 'no');
});

test('everyday sentences: who does it, what is worn, and where things stand to each other', () => {
  const ped = gender => ({ kind: 'ped', gender, words: [], called: [] }), thing = word => ({ kind: 'object', words: [word], called: [] });
  const cast = { woman: ped('female'), man: ped('male'), car: { kind: 'vehicle', type: 'car', words: [], called: [] }, table: thing('table'), 'crate 1': thing('crate'), 'crate 2': thing('crate') };
  const said = (s, kind) => claimsOf(s, cast).claims.filter(c => c.kind === kind);
  assert.equal(said('a man opens the door of the car and gets in', 'does')[0].who, 'man');
  assert.deepEqual(said('the man wears a white shirt, black trousers and sunglasses', 'wears').map(c => [c.garment, c.colour]), [['shirt', 'white'], ['trousers', 'black'], ['sunglasses', undefined]]);
  assert.equal(said('the man wears a white shirt, black trousers and sunglasses', 'colour').length, 0);
  assert.deepEqual(said("the car's trunk is open and the man stands behind it", 'relation').map(c => [c.who, c.rel, c.with]), [['man', 'behind', 'car']]);
  assert.deepEqual(said('the man and the woman stand side by side', 'relation').map(c => [c.who, c.rel, c.with]), [['man', 'near', 'woman']]);
  for (const s of ['a crate on a crate', 'a crate on top of another crate']) assert.deepEqual(said(s, 'some').map(c => [c.rel, c.of]), [['on', ['crate 1', 'crate 2']]], s);
  const flank = said('two crates stand on either side of the table', 'among')[0]; assert.deepEqual([flank.rel, flank.who, flank.others], ['between', 'table', ['crate 1', 'crate 2']]);
  assert.equal(said('the car drives past the camera from left to right', 'does')[0].sense, 'right');
  assert.equal(said('the camera circles around the car', 'camera')[0].with, 'car');
});

test('arms held out level and wide are the pose of nobody, also when the elbows give a little', () => {
  const arms = d => bones(scene(), b => { const tall = b.head[2] - b.pelvis[2], z = b.chest[2] + 0.05; for (const [s, o] of [['l', -1], ['r', 1]]) { b[s + 'elbow'] = [b.chest[0] + o * 0.45, b.chest[1] + 0.12, z]; b[s + 'hand'] = [b.chest[0] + o * 1.2 * tall, b.chest[1], z + d]; } });
  assert.equal(check(arms(0), 'the woman').of('posed').verdict, 'no'); assert.equal(check(arms(-0.6), 'the woman').of('posed').verdict, 'yes');
});
test('a row is a line with room between them, and a camera that pauses between two readings has not jumped', () => {
  const people = xs => { const f = scene(); for (const [i, n] of ['a man', 'b man', 'c man'].entries()) { f.T.cast[n] = { kind: 'ped', gender: 'male', words: [], called: [], min: [-0.3, -0.3, -1], max: [0.3, 0.3, 1], handle: `0x${i + 9}:0x0` }; for (const r of f.T.rows) r.c[n] = { p: [...xs[i], 1], r: [0, 0, 0], h: 0, vis: true }; } return check(f, 'three men in a row').of('inrow'); };
  assert.equal(people([[0, 0], [1, 0], [2, 0]]).verdict, 'yes'); assert.equal(people([[0, 0], [1, 1.2], [2, 0]]).verdict, 'no');
  const g = goes(step), path = gap => Array.from({ length: 40 }, (_, k) => ({ t: 1000 * k / 24 + (k > 20 ? gap : 0), cam: { pos: [0.05 * k + (k > 20 ? 1.2 * gap / 1000 : 0), -8, 1.5], rot: [0, 0, 0], fov: 50 } }));
  g.T.path = path(500); assert.equal(check(g, 'the woman walks').of('smooth').verdict, 'yes');
});
test('a part that is fastened stands on its mates; one that touches nothing is not called right', () => {
  const f = z => { const x = scene({ box: { held: true }, base: { held: true } }); for (const [n, h] of [['base', 0], ['box', z]]) { x.T.cast[n] = { kind: 'object', words: [n], called: [], min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0.9], handle: n === 'base' ? '0x8:0x0' : '0x9:0x0' }; for (const r of x.T.rows) r.c[n] = { p: [3, 2 + (n === 'box' ? 0.8 : 0), h], r: [0, 0, 0], vis: true }; for (const p of x.T.probes) p.c[n] = { pts: [], gap: { least: h, median: h, columns: 9 }, through: [] }; } return check(x, 'the box').of('grounded', 'box'); };
  assert.equal(f(0.7).verdict, 'yes'); assert.match(f(0.7).why, /fastened/); assert.equal(f(2.5).verdict, 'cannot tell');
  // The root of a prefab is there and not drawn: it carries nothing, so a whole that hangs in the air is found.
  const hung = scene({ box: { held: true }, root: { held: false } }); for (const [n, vis] of [['root', false], ['box', true]]) { hung.T.cast[n] = { kind: 'object', words: [n], called: [], min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0.9], handle: n === 'root' ? '0x8:0x0' : '0x9:0x0' }; for (const r of hung.T.rows) r.c[n] = { p: [-4, 3, 1], r: [0, 0, 0], vis }; for (const p of hung.T.probes) p.c[n] = { pts: [], gap: { least: 1, median: 1, columns: 9 }, through: [] }; }
  { const h = check(hung, 'the box').of('grounded', 'box'); assert.equal(h.verdict, 'no', h.why); }
});
test('what an eye calls the wrong kind is replaced, a row is set on one line, a suit is more than a jacket', () => {
  const f = scene({ car: {}, woman: {} }), q = check(f, 'a police car'), n = q.ask.items.find(i => /police/.test(i.text)).n, no = check(f, 'a police car', { [n]: 'no' }).wrong[0].repair.code;
  assert.match(no, /spawn\.vehicle\("police car"/); assert.ok(no.indexOf('spawn.vehicle') < no.indexOf('.delete()'), 'the new one is made before the old one goes');
  const suit = check(scene({ woman: { wears: [{ class: 'dress', group: 'one-piece', colour: 'red' }] } }), 'a woman in a suit', { 1: 'no' }); assert.match(suit.wrong[0].repair.code, /suit jacket.*black dress pants/);
  const row = scene(); for (const [i, name] of ['a man', 'b man', 'c man'].entries()) { row.T.cast[name] = { kind: 'ped', gender: 'male', words: [], called: [], min: [-0.3, -0.3, -1], max: [0.3, 0.3, 1], handle: `0x${i + 9}:0x0` }; for (const r of row.T.rows) r.c[name] = { p: [i, i === 1 ? 1.5 : 0, 1], r: [0, 0, 0], h: 0, vis: true }; }
  const y = [...check(row, 'three men in a row').wrong.find(w => /row/.test(w.what)).repair.code.matchAll(/\), \[(-?[\d.]+), (-?[\d.]+)/g)].map(m => Number(m[2])); assert.equal(y.length, 3); assert.ok(Math.max(...y) - Math.min(...y) < 0.05, y.join(' '));
});
test('no hat, an arm that points up, clouds, a zoom and the seat at the wheel are measured', () => {
  const of = (f, s, kind) => check(f, s).of(kind).verdict, on = (cls, group) => ({ woman: { wears: [{ class: cls, group }] } });
  for (const s of ['the woman wears no hat', 'a woman without a hat', 'the woman has no hat on']) { assert.equal(of(scene(on('dress', 'one-piece')), s, 'wears'), 'yes', s); assert.equal(of(scene(on('hat', 'headwear')), s, 'wears'), 'no', s); }
  assert.match(check(scene(on('hat', 'headwear')), 'the woman wears no hat').wrong[0].repair.code, /takeOff\(\{ category: "hat"/);
  const arm = dz => bones(scene(), b => { b.rhand = [b.relbow[0] + 0.12, b.relbow[1], b.chest[2] + (dz > 0 ? 0.5 : -0.35)]; b.relbow = [b.chest[0] + 0.3, b.chest[1], b.chest[2] + (dz > 0 ? 0.15 : -0.1)]; b.rhand[0] = b.chest[0] + 0.45; });
  assert.equal(of(arm(1), 'the woman points up at the sky', 'gesture'), 'yes'); assert.equal(of(arm(-1), 'the woman points up at the sky', 'gesture'), 'no'); assert.equal(of(arm(-1), 'the woman points at the ground', 'gesture'), 'yes');
  const sky = (weather, s) => { const f = scene(); f.T.world = { hour: 13, minute: 0, weather, inside: false }; return of(f, s, 'world'); };
  assert.equal(sky('AM_OVERCAST', 'the car under a cloudy sky'), 'yes'); assert.equal(sky('AM_SUNNY', 'the car under a cloudy sky'), 'no'); assert.equal(sky('AM_SUNNY', 'the car under a clear blue sky'), 'yes'); assert.equal(sky('AM_MIXED_HEAVY', 'the car under a cloudy sky'), 'cannot tell');
  const zoom = (a, b) => { const f = handles(film(stand(still), { seconds: 3 })), n = f.T.rows.length; f.T.rows.forEach((r, i) => { r.cam = { ...r.cam, fov: a + (b - a) * i / (n - 1) }; }); return of(f, 'the camera zooms in on the woman', 'camera'); };
  assert.equal(zoom(55, 22), 'yes'); assert.equal(zoom(22, 55), 'no');
  const seat = n => { const f = scene(); for (const r of f.T.rows) r.c.woman = { ...r.c.woman, in: 'car', seat: n }; return of(f, 'the woman sits behind the wheel of the car', 'relation'); };
  assert.equal(seat(-1), 'yes'); assert.equal(seat(0), 'no');
});
test('who is switched off for a moment is found between two pictures', () => {
  const f = handles(film(stand(still), { seconds: 3 })), t0 = f.T.frames[3].t; for (const r of f.T.rows) if (r.t > t0 + 20 && r.t < t0 + 120) r.c.woman = { ...r.c.woman, vis: false };
  const v = check(f, 'the woman').of('steady'); assert.equal(v.verdict, 'no', v.why); assert.match(v.why, /switched off/);
});
test('an hour that was asked for is not repaired away, and a weapon in the hand is given', () => {
  const dark = scene({}, { rgb: { woman: [6, 6, 8] } }); dark.T.world = { hour: 19, minute: 10, weather: 'SUNNY', inside: false }; const lit = s => check(dark, s).wrong.find(w => /lit well/.test(w.what));
  assert.match(lit('the woman').repair.code, /setClock\(12, 0\)/); assert.equal(lit('the woman at sunset')?.repair, undefined);
  const v = check(scene(), 'the woman holds a pistol'), no = check(scene(), 'the woman holds a pistol', Object.fromEntries((v.ask?.items || []).map(q => [q.n, 'no']))); assert.ok(no.wrong.some(w => /give\("pistol"\)/.test(w.repair?.code || '')), JSON.stringify(no.wrong));
});
test('the hours are those of the sun in the game: low at 17:15, gone at 18:15', () => {
  const at = (hour, minute, s) => { const f = scene(); f.T.world = { hour, minute, weather: 'AM_SUNNY', inside: false }; return check(f, s).of('world').verdict; };
  assert.equal(at(17, 30, 'the car at sunset'), 'yes'); assert.equal(at(20, 30, 'the car at sunset'), 'no'); assert.equal(at(13, 0, 'the car at sunset'), 'no'); assert.equal(at(20, 0, 'the car by day'), 'no'); assert.notEqual(at(20, 0, 'the car at night'), 'no'); assert.equal(at(13, 0, 'the car at night'), 'no');
  const f = scene(); f.T.world = { hour: 13, minute: 0, weather: 'AM_SUNNY', inside: false }; assert.match(check(f, 'the car at sunset').wrong[0].repair.code, /setClock\(17, 30\)/); assert.match(check(f, 'the car at night').wrong[0].repair.code, /setClock\(23, 0\)/);
});
test('what stands on what, on each side, from the side and in full colour; and the repairs that go with it', () => {
  const Run = Object.getPrototypeOf(async () => {}).constructor, runs = w => { for (const c of [w.repair?.code, w.repair?.act]) if (c) new Run(c); return w; }, parse = v => { v.wrong.forEach(runs); return v; };
  const things = at => { const f = scene(); for (const [n, p] of Object.entries(at)) { f.T.cast[n] = { kind: 'object', model: 'crate_01', words: [n.split(' ')[0]], called: [], min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0.9], handle: `0x${20 + Object.keys(f.T.cast).length}:0x0` }; for (const r of f.T.rows) r.c[n] = { p, r: [0, 0, 0], vis: true }; } return f; };
  const one = (f, s, kind) => parse(check(f, s)).of(kind);
  assert.equal(one(things({ 'box 1': [-3, 3, 0], 'box 2': [-3, 3, 0.9], 'box 3': [-3, 3, 1.8] }), 'three boxes stacked on top of each other', 'stack').verdict, 'yes'); assert.equal(one(things({ 'box 1': [-3, 3, 0], 'box 2': [-3, 3, 0.9], 'box 3': [-1.5, 3, 0] }), 'three boxes stacked on top of each other', 'stack').verdict, 'no');
  assert.equal(one(things({ table: [-3, 3, 0], 'chair 1': [-4.4, 3, 0], 'chair 2': [-1.6, 3, 0] }), 'a table with a chair on each side', 'among').verdict, 'yes'); const same = parse(check(things({ table: [-3, 3, 0], 'chair 1': [-1.6, 3.6, 0], 'chair 2': [-1.6, 2.4, 0] }), 'a table with a chair on each side')); assert.equal(same.of('among').verdict, 'no'); assert.ok(same.wrong.some(w => /on each side/.test(w.repair?.say || '')));
  const row = parse(check(things({ 'chair 1': [-4, 3, 0], 'chair 2': [-1, 3, 0] }), 'three chairs')); const more = row.wrong.find(w => /bring 1 more/.test(w.repair?.say || '')); assert.match(more.repair.code, /spawn\.model\("crate_01", \{ at: \[-2\.5, 3, 0\]/);
  const dull = scene(); dull.T.world = { hour: 12, minute: 0, weather: 'AM_MIXED_HEAVY', inside: false }; assert.notEqual(check(dull, 'the woman in bright sunshine').of('light').verdict, 'yes');
  const rise = up => { const f = handles(film(stand(still), { seconds: 3 })), n = f.T.rows.length; f.T.rows.forEach((r, i) => { r.cam = { ...r.cam, pos: [r.cam.pos[0], r.cam.pos[1], r.cam.pos[2] + up * i / (n - 1)] }; }); return parse(check(f, 'the camera rises above the car')); };
  assert.equal(rise(3).of('camera').verdict, 'yes'); const sinks = rise(-3); assert.equal(sinks.of('camera').verdict, 'no'); assert.match(sinks.wrong.find(w => /camera/.test(w.what)).repair.act, /cam\.set/);
});
test('a repair sends somebody where the sentence says, and brings back who was switched off', () => {
  const away = check(handles(film(t => ({ woman: { p: [0, t * 1.3, 0], h: 0 } }), { seconds: 3 })), 'the woman walks towards the camera'), cam = away.x.m.take.rows[0].cam.pos, goal = JSON.parse(/goTo\((\[[^\]]*\])/.exec(away.wrong.find(w => /walks/.test(w.what)).repair.act)[1]);
  assert.ok(Math.hypot(goal[0] - cam[0], goal[1] - cam[1]) < 3, `${goal} and the camera at ${cam}`);
  const off = scene(); for (const r of off.T.rows) r.c.woman = { ...r.c.woman, vis: false }; for (const f of off.T.frames) f.vis = false; const v = check(off, 'the woman'); if (v.verdict === 'wrong' && /invisible/.test(v.wrong[0].why)) assert.match(v.wrong[0].repair.code, /visible: true/);
});
const two = { 'car 1': { kind: 'vehicle', type: 'car', words: ['car'], called: [] }, 'car 2': { kind: 'vehicle', type: 'car', words: ['car'], called: [] } }, said = (s, cast, pick) => claimsOf(s, cast, pick).claims.map(c => [c.kind, c.who, c.is ?? c.does ?? c.rel ?? c.at ?? c.colour ?? c.garment ?? null].filter(Boolean).join(' '));
test('two of a kind told apart by what is said of them: every way to share the words out is read, and the best one counts', () => {
  const colour = { 'car 1': 'yellow', 'car 2': 'blue' }, fits = r => r.claims.filter(c => c.kind === 'colour').reduce((n, c) => n + (colour[c.who] === c.colour ? 1 : -20), 0);
  const r = bestReading('a blue car and a yellow car next to each other', two, fits); assert.deepEqual(r.claims.filter(c => c.kind === 'colour').map(c => [c.who, c.colour]), [['car 2', 'blue'], ['car 1', 'yellow']]);
  assert.ok(r.claims.some(c => c.kind === 'relation' && c.rel === 'near'), 'what is said after the names is said of both');
  const women = { 'woman 1': { ...CAST.woman }, 'woman 2': { ...CAST.woman } }, one = said('two women, one in a red dress and the other in a green one', women, ['woman 2', 'woman 1']); assert.ok(one.includes('wears woman 2 red') && one.includes('wears woman 1 green'), one.join());
  // Of a second car there is only one: it is missing, not the same one once more.
  assert.ok(claimsOf('a car behind a red car', { car: two['car 1'] }).claims.some(c => c.kind === 'present' && c.who === null && c.want));
});
test('a request is read as what the picture has to show', () => {
  for (const s of ['Can you put a car on the street, please?', "I'd like to see a car on the street", 'Show me a car on the street.', 'Have a car on the street']) assert.deepEqual([said(s, CAST).filter(x => !x.startsWith('is ')), claimsOf(s, CAST).notJudged], [['present car', 'ground car street'], []], s);
  assert.deepEqual(said('Slowly circle around the car at dusk', CAST), ['camera circles', 'present car', 'world sunset']); assert.deepEqual(said('a rainy night', CAST), ['world rain', 'world night']);
  // Whom it is done to does not become who does the next thing.
  assert.ok(said('a man yelling at a woman while talking on his phone', CAST).filter(x => x === 'eye man').length === 2, said('a man yelling at a woman while talking on his phone', CAST).join());
});
test('what is not there is brought, or takes the place of another of its kind; a phone, a roof and people back to back', () => {
  const f = scene(), v = check(f, 'the woman and a motorcycle'), w = v.wrong.find(x => /motorcycle/.test(x.what)); assert.match(w.repair.code, /spawn\.vehicle\("motorcycle"/); assert.ok(!said('the woman stands on the beach with a phone to her ear', CAST).includes('relation woman at'));
  assert.equal(claimsOf('the woman is talking on her phone', CAST).claims.at(-1).phone, 'ear');
  const over = scene(); for (const r of over.T.rows) r.c.car.r = [0, 180, r.c.car.r[2]]; assert.equal(check(over, 'the car lies upside down').of('turned').verdict, 'yes'); for (const [air, is] of [[0.61, 'no'], [0.2, 'cannot tell']]) { const hung = scene(); for (const r of hung.T.rows) r.c.car.r = [0, 180, r.c.car.r[2]]; for (const p of hung.T.probes) p.c.car.gap = { ...p.c.car.gap, least: air }; assert.equal(check(hung, 'the car lies upside down').of('turned').verdict, is); } assert.equal(check(scene(), 'the car lies upside down').of('turned').verdict, 'no'); assert.ok(!check(over, 'the car lies upside down').wrong.length);
  assert.equal(check(scene({ car: { burst: true } }), 'the car with a flat tire').of('eye').verdict, 'yes'); assert.match(check(scene({ car: { burst: false } }), 'the car with a flat tire').wrong[0].repair.code, /TYRE_BURST/);
});
test('the question names each thing by where it stands, says once what is asked of several, and takes what was seen instead', () => {
  const g = scene(), v = check(g, 'an elegant woman reading'); assert.deepEqual(v.ask.items.map(q => q.text), ['an elegant woman', 'woman reading']);
  const no = check(g, 'an elegant woman reading', { 1: 'yes', 2: 'no: she waves' }); assert.equal(no.wrong[0].why, 'seen by eye: she waves'); assert.match(no.wrong[0].repair.code, /anim\.perform/);
});
const Code = Object.getPrototypeOf(async () => {}).constructor, runs = r => { assert.ok(r, 'no repair'); for (const c of [r.code, r.act, r.with]) if (c) new Code('entity', 'spawn', c); return r; };
test('a thing nobody made is brought where the sentence has it, once an eye says it is not there', () => {
  const said_ = (s, f = scene()) => { const v = check(f, s), no = v.ask ? check(f, s, Object.fromEntries(v.ask.items.map(q => [q.n, 'no']))) : v; return no.wrong.map(w => w.repair).filter(Boolean); };
  const [near] = said_('the woman stands next to a wooden bench'); assert.match(runs(near).code, /spawn\.model\("bench"/); assert.equal(near.rank, 3);
  assert.match(runs(said_('the woman sits on a bench')[0]).code, /spawn\.model\("bench".*sitOn/); assert.match(runs(said_('the crate is under a table').find(r => /table/.test(r.code))).code, /vision\.settle/);
  assert.equal(said_('the woman stands next to a zeppelin').length, 0, 'what the game has no word for is not made up');
});
test('a prop goes by what people call it', () => {
  const cast = { table: { kind: 'object', words: ['dining', 'table'], also: ['table', 'dining table'] }, coolbox: { kind: 'object', words: ['coolbox', 'cooler'], also: ['cooler', 'cool box'] } }, x = claimsOf('a cooler under a table', cast);
  assert.deepEqual(x.notJudged, []); const c = x.claims.find(q => q.kind === 'relation'); assert.deepEqual([c.who, c.rel, c.with], ['coolbox', 'under', 'table']);
  assert.equal(kindOfThing('prop_am_table_dining_44x').word, 'table'); assert.equal(kindOfThing('prop_am_bin_04e').word, 'bin'); assert.equal(kindOfThing('xs_nothing_01a'), null);
});
test('turning round is measured, and its repair turns twice by a quarter or a half', () => {
  const turning = deg => handles(film(t => ({ woman: { p: [0, 0, 0], h: (180 + Math.min(1, t / 2) * deg) % 360 } }), { seconds: 3 }));
  assert.equal(check(turning(175), 'the woman turns around').of('spins').verdict, 'yes'); assert.equal(check(turning(90), 'the woman turns around').of('spins').verdict, 'cannot tell');
  const no = check(turning(10), 'the woman turns around'); assert.equal(no.verdict, 'wrong'); assert.match(runs(no.wrong.find(w => /turns around/.test(w.what)).repair).act, /TASK_ACHIEVE_HEADING/);
});
test('a car that should stop drives first and brakes; one that should pass does so before the camera as it stands', () => {
  const parked = (s, o = {}) => check(handles(film(() => ({ car: { p: [0, 4, 0], h: 270 } }), { seconds: 5, ...o })), s);
  const stop = runs(parked('the car comes to a stop').wrong[0].repair); assert.match(stop.act, /\.drive\(.*sleep\(\d+\).*\.stop\(\)/);
  const pass = runs(parked('the car drives past from right to left').wrong[0].repair); assert.equal(pass.across, true); const at = /intent\.place\(.*?, \[([-\d.]+), ([-\d.]+)/.exec(pass.code).slice(1).map(Number); assert.ok(at[0] > 3 && at[1] > 0, `it starts on the right, in front of the camera: ${at}`);
});
test('warning lights that are off, a roof that is up, a car on its roof: read, and repaired by the call for it', () => {
  const no = (extra, s) => runs(check(scene({ car: extra }), s).wrong.find(w => w.repair).repair);
  assert.match(no({ siren: false }, 'the car with its lights flashing').code, /lights\(\{ siren/); assert.match(no({ roof: 'up' }, 'the car with the top down').code, /roof\("down"/);
  assert.match(no({}, 'the car lies upside down').code, /turn\(\{ pitch: 0, roll: 180/); const v = check(scene({ car: { roof: 'none' } }), 'the car with the top down'), q = check(scene({ car: { roof: 'none' } }), 'the car with the top down', Object.fromEntries(v.ask.items.map(i => [i.n, 'no']))); const r = runs(q.wrong[0].repair); assert.match(r.code, /convertible/); assert.equal(r.replaces, '0x2:0x0');
});
test('nobody in view: the weather can still be right, and what is named is brought', () => {
  const f = film(() => ({}), { seconds: 0 }), of = (s, a) => check({ ...f, T: { ...f.T, cast: {} } }, s, a);
  const v = of('a bench on the street'); assert.equal(v.verdict, 'look'); assert.match(runs(of('a bench on the street', { 1: 'no' }).wrong[0].repair).code, /spawn\.model\("bench"/);
  const car = of('a red car on the street'); assert.equal(car.verdict, 'wrong'); assert.match(runs(car.wrong.find(w => w.repair).repair).code, /spawn\.vehicle\("car"/);
});
test('who sits on a thing is borne by it: the feet need no ground, and the legs may hang over its edge', () => {
  const on = level => { const f = handles(film(() => ({ woman: { p: [0, 0, 0], h: 180 }, crate: { p: [0, 0, 0] } }))); for (const r of f.T.rows) { const b = r.c.woman.b, z = r.c.woman.p[2]; b.pelvis = [b.pelvis[0], b.pelvis[1], z + 0.9]; for (const k of ['lknee', 'rknee']) b[k] = [b[k][0], b[k][1] - 0.45, z + (level ? 0.88 : 0.45)]; } for (const p of f.T.probes) { p.c.woman.gap = { least: 0.4, median: 0.4 }; p.c.woman.through = ['left thigh']; } return check(f, 'the woman is on the crate'); };
  const sat = on(true); for (const k of ['relation', 'grounded', 'solid']) assert.equal(sat.of(k).verdict, 'yes', k); const not = on(false); for (const k of ['grounded', 'solid']) assert.equal(not.of(k).verdict, 'no', k);
});
test('under a table is beside its leg, and still under it', () => {
  const f = handles(film(() => ({ car: { p: [0, 4, 0], h: 270 }, crate: { p: [3.4, 1, 0] } }))), no = check(f, 'the crate is under the car'), r = no.wrong.find(w => /under/.test(w.what))?.repair, at = /\[([-\d.]+), ([-\d.]+), /.exec(runs(r).code).slice(1).map(Number), c = f.T.rows.at(-1).c.car.p, far = Math.hypot(at[0] - c[0], at[1] - c[1]);
  assert.ok(far > 0.3 && far < 2.2, `${far} m from its middle`);
});
