// vision.judge says yes only to a sentence whose every word was understood and measured. Three lists: the 46 sentences a
// reviewer got a wrong yes for, more false or unmeasurable ones, and plainly true ones, which still have to get their
// yes: a judge that refuses everything would pass the first two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST, film as film0, ask, stand, still } from './vision-judge-fixture.mjs';

const ped = gender => ({ kind: 'ped', gender, min: [-0.4, -0.3, 0], max: [0.4, 0.3, 1.85] });
Object.assign(CAST, { anna: ped('female'), bella: ped('female'), carla: ped('female'), dog: { kind: 'ped', animal: 'dog', min: [-0.3, -0.5, 0], max: [0.3, 0.5, 0.7] }, table: { kind: 'object', words: ['mint', 'kitchen', 'table'], min: [-0.6, -0.4, 0], max: [0.6, 0.4, 0.75] },
  cop: { ...ped('male'), model: 's_m_y_cop_01' }, taxi: { ...CAST.car, model: 'taxi' } });
const RGB = { anna: [60, 90, 200], bella: [70, 160, 70], carla: [200, 120, 40], dog: [90, 70, 50], table: [150, 110, 70], cop: [40, 60, 150], taxi: [225, 200, 40] };
const film = (s, o = {}) => film0(s, { ...o, rgb: { ...RGB, ...(o.rgb || {}) } });
// What the sentence itself says, without what is taken for granted: that nothing else saves a wrong yes.
const tally = {}, core = (f, s) => ask(f, s, false);
const refused = (list, f, sentences) => { for (const s of sentences) { const a = core(f, s); tally[list] = (tally[list] || 0) + 1; assert.notEqual(a.verdict, 'yes', `"${s}" got a yes: ${a.r.map(x => `${x.claim} = ${x.verdict}`).join('; ')}`); if (a.verdict === 'cannot tell') assert.ok(a.unsure.length, `"${s}": what was not judged is named`); } };
const missed = [], agreed = (f, sentences) => { for (const s of sentences) { const a = core(f, s); if (a.verdict === 'yes') tally.yes = (tally.yes || 0) + 1; else missed.push(`"${s}" -> ${a.verdict}: ${a.wrong.concat(a.unsure).join('; ')}`); } };

// The scenes.
const S = film(stand(still)), beside = { ...still, man: { p: [0.2, 0.3, 0], h: 180 } }, near = film(stand(beside));
const goes = film(t => ({ man: { p: [-1.6, 0, 0], h: 180 }, car: { p: [-1 + 1.8 * t, 2, 0], h: 270 } }), { seconds: 2.5 });
const getsIn = t => { const w = Math.min(1, t / 2), inside = t >= 3, g = Math.max(0, t - 4); return { woman: { p: inside ? [1.4 + g * g, 1, 0] : [-2.6 + 2 * w, 0, 0], h: 270, in: inside ? 'car' : false, entering: t >= 2 && !inside }, car: { p: [1.4 + g * g * 1.2, 1, 0], h: 270 } }; };
const ride = film(getsIn, { seconds: 7 }), rides = film(t => { const c = getsIn(t); return { ...c, woman: { ...c.woman, seat: 0 } }; }, { seconds: 7 });
const stops = film(t => ({ man: { p: [-2.4 + 1.1 * Math.min(t, 1.6), 0, 0], h: 270 }, car: { p: [1.6, 1.5, 0], h: 70 } }), { seconds: 4 });
const stands = film(stand(beside), { seconds: 3 }), walks = film(t => ({ man: { p: [-2 + 1.1 * t, 0, 0], h: 270 } }), { seconds: 3 });
const hands = film(stand({ anna: { p: [-0.36, 0, 0], h: 180 }, bella: { p: [0.36, 0, 0], h: 180 }, carla: { p: [2.6, 0, 0], h: 180 } })), chain = film(stand({ anna: { p: [-0.7, 0, 0], h: 180 }, bella: { p: [0, 0, 0], h: 180 }, carla: { p: [0.7, 0, 0], h: 180 } }));
const crate = film(stand({ crate: { p: [-1.5, 0, 0], h: 0 }, car: { p: [1.4, 1, 0], h: 70 } })), besideHim = film(stand({ man: { p: [0, 0, 0], h: 180 }, crate: { p: [0.75, 0, 0], h: 0 } }));
// She faces the camera for two thirds of the clip and turns away just when the car sets off; and the other way round.
const turns = (from, to) => film(t => ({ woman: { p: [-1.6, 0, 0], h: t < 3.2 ? from : to }, car: { p: [1 + 1.2 * Math.max(0, t - 3.2) ** 2, 1, 0], h: 270 } }), { seconds: 5 });
const striped = (() => { const f = film(stand(still), { rgb: { car: [235, 235, 232] } }), load = f.load; return { ...f, load: n => { const p = load(n); if (!p) return p; const q = { ...p, px: Buffer.from(p.px) }; for (let y = 0; y < q.height; y++) for (let x = 0; x < q.width; x += 1) { const i = (y * q.width + x) * 3; if (q.px[i] > 200 && q.px[i + 1] > 200 && x % 24 < 6) { q.px[i] = 200; q.px[i + 1] = 24; q.px[i + 2] = 28; } } return q; } }; })();

test('the 46 sentences that once got a wrong yes are refused', () => {
  const no = (f, list) => refused('reviewer', f, list);
  no(S, ['a cop stands to the left of the car', 'a bride stands to the left of the car', 'a waitress stands there', 'a girl stands there', 'the taxi is red', 'a red convertible', 'a red jeep', 'a tourist stands there']);
  no(S, ['the woman stands on the grass', 'the woman stands on the sand', 'the car is on the road', 'the woman stands on the sidewalk', 'the woman stands by the car', 'the woman stands at the car', 'the woman is with the car']);
  no(S, ['the car is out of the picture', 'the car is out of view', 'the woman is down', 'the car is up in the view']);
  no(film(stand(still), { world: { hour: 16, weather: 'RAIN' } }), ['the car stands there on a sunny day', 'the car stands there in the morning', 'the car stands there at noon']);
  no(film(stand(still), { world: { hour: 6, weather: 'CLEAR', inside: true } }), ['the car stands there at sunset', 'the car stands inside a bar']);
  no(near, ['the woman stands alone', 'the woman stands there with nobody else in the picture']); no(goes, ['the man drives the car']);
  no(crate, ['the crate next to the car is red']); no(hands, ['Anna, Bella and Carla hold hands']); no(besideHim, ['the man holds the crate', 'the man carries the crate']);
  no(ride, ['before the woman gets into the car, the car drives off', 'while the woman gets into the car, the car drives off']);
  no(stops, ['the man keeps walking', 'the man walks past the car', 'the man walks from the car', 'the man walks up to the car']);
  no(stands, ['the man never stops', 'the car never stops', 'the man does not stop walking']); no(walks, ['the man is still']);
  no(turns(180, 0), ['the car drives off, then the woman faces the camera', 'the woman faces the camera after the car drives off', 'the woman faces the camera while the car drives off']);
  no(striped, ['the car is red']); CAST.woman.words = ['beach', 'female']; try { no(film(stand(still)), ['the woman stands on the beach']); } finally { delete CAST.woman.words; }
  assert.equal(tally.reviewer, 46);
});
test('from the second list of the reviewer, and more of the kind', () => {
  const no = (f, list) => refused('more', f, list);
  assert.ok(['in front of', 'behind'].filter(r => core(S, `the woman stands ${r} the car`).verdict === 'yes').length < 2);
  no(S, ['the car had been red', 'the car was red', 'the woman is a cop', 'a policewoman stands there', 'the suv is red', 'the woman stands off the street', 'the woman stands on the street and not on the grass', 'the woman stands on the grass and on the road', 'there is a man there', 'the car is upside down', 'the big red car']);
  no(goes, ['the car drives over the man', 'the car drives into the man', 'the car drives from right to left', 'the car hits the man', 'the car drives backwards', 'the man rides in the car', 'the man gets out while the car drives', 'the car drives without a driver', 'the car drives down the road', 'the police car drives', 'the car speeds off', 'the car starts driving', 'the car drives to the man']);
  // Really three metres from its body, where the reviewer's stood within an arm and a half of it.
  no(film(stand({ ...still, woman: { p: [-3.4, 0, 0], h: 180 } })), ['the woman stands by the car', 'the woman stands at the car', 'the woman stands next to the car', 'the woman stands beside the car']);
  no(S, ['the car is a truck', 'the woman is a man', 'the car is navy', 'the car is dark red', 'the car is half red', 'the woman stands up', 'the woman stands on one leg', 'the woman stands outside the house', 'a crowd stands there', 'the woman smiles', 'the woman stands with a gun', 'two women stand there', 'a second woman stands there', 'the woman stands across the street', 'the car is on its roof', 'the woman stands far from the car', 'the woman looks at the camera', 'the woman looks sad', 'the woman stands in the water', 'the woman stands at the beach', 'it is foggy', 'the car stands there in the snow', 'the red car is empty', 'she is about to get in', 'they stand there', 'the woman gets into the car', 'the sky is red', 'the car will stop', 'red woman', 'the woman stands on the floor', 'the woman stands there at 9', 'the car stands there for hours', 'the lights of the car are on', 'the woman holds the car']);
  assert.equal(core(near, 'the man stands between the woman and the car').verdict, 'yes');  // he does: measured since the judge knows the word
  no(near, ['they hug', 'both sit', 'the woman stands between the man and the car', 'the man is the driver of the car', 'the man stands and the woman sits', 'the man gives her the crate', 'one of them sits', 'the man drives the car']);
  no(film(t => ({ ...still, man: { p: [-3.2 + 1.1 * t, -1, 0], h: 270 } }), { seconds: 3 }), ['the man starts walking', 'the man walks and then stops', 'the man walks backwards', 'the man walks across the street', 'the man walks around the car', 'the man walks through the car', 'the man walks into the car', 'the man walks towards the camera', 'the man walks to the left', 'the man walks with the woman', 'the man walks while the woman sits', 'the man stands, then he walks', 'the man limps', 'the man walks the dog', 'the man follows the woman', 'the man walks slowly', 'the man walks up the stairs', 'the man walks and the car moves', 'the man walks out of the picture']);
  no(rides, ['the woman gets into the car and drives off', 'the woman drives the car']);  // she sits beside the wheel
  no(film(t => ({ woman: { p: [-1.6, 0, 0], h: 180, pose: t > 2 && t < 2.6 ? 'handsup' : 'stand' }, car: still.car }), { seconds: 4 }), ['the woman never raises her hands', 'the woman keeps her hands up']);
  no(film(stand({ man: { p: [0, 0, 0], h: 180 }, table: { p: [1.4, 0, 0], h: 0 } })), ['there is a kitchen', 'the man stands in the kitchen', 'a mint table', 'the man sits at the table', 'the man stands on the table']);
  no(ride, ['the woman stands next to the car after it drives off', 'the car drives off, and the woman gets in', 'the woman gets into the car, but it does not drive off', 'the woman gets into the back of the car', 'the woman gets into the car twice', 'she gets in at sunset']); no(S, ['is the car red', 'the car is mostly red', 'a red-and-white car', 'the front of the car is red', 'the car is red but dirty']);
  no(film(stand(still), { rgb: { car: [120, 122, 124] } }), ['the silver car', 'the car is red']);
});
test('plainly true sentences still get their yes', () => {
  agreed(S, ['the woman stands to the left of the red car', 'the car is red', 'a red car', 'the woman stands there', 'the car is not blue', 'the car stands there on a sunny day', 'the woman faces the camera', 'the woman does not sit', 'there is a woman and a red car', 'the woman stands alone', 'a woman in blue stands next to the car, which is red', 'the car is to the right of the woman', 'the car is on the right and the woman is on the left', 'there is no dog', 'one person stands there', 'the car stands there by day, outdoors', 'the picture shows a red car', 'the car is parked', 'the woman and the car are in the picture', 'the car is not out of the picture', 'the woman stands on the ground', 'the woman is a person', 'the red car, whole and sharp', 'the woman and the car, with nobody else in the picture']);
  agreed(near, ['the man and the woman stand there with nobody else in the picture', 'two people stand there', 'the man stands to the right of the woman']); agreed(hands, ['Anna and Bella hold hands', 'Anna, Bella and Carla stand there', 'three women stand there']); agreed(chain, ['Anna, Bella and Carla hold hands', 'the three women hold hands']);
  agreed(ride, ['the woman gets into the car, then it drives off', 'the car drives off after the woman gets in', 'before the car drives off, the woman gets into it', 'after the woman gets into the car, it drives off', 'the woman gets into the car and drives off', 'the woman walks to the car before she gets in']);
  agreed(rides, ['the woman gets into the car and it drives off']); agreed(stands, ['the man does not walk', 'the car does not move', 'the man stands still', 'the man never sits', 'the man is still']);
  agreed(walks, ['the man walks', 'the man keeps walking', 'the man walks to the right', 'the man is not still', 'the man never stops', 'the man walks from left to right']); agreed(stops, ['the man stops walking', 'the man walks towards the car', 'the man walks towards the car and stops', 'the man does not get into the car']);
  agreed(goes, ['the car drives', 'the car drives while the man stands there', 'the car drives to the right']); agreed(film(t => ({ car: { p: [-3.4 + 3 * t, 3, 0], h: 270 } }), { seconds: 2.2 }), ['the car never stops', 'the car keeps driving']);
  agreed(turns(180, 0), ['the woman faces the camera before the car drives off', 'the woman faces the camera, then the car drives off']); agreed(turns(0, 180), ['the car drives off, then the woman faces the camera', 'the woman faces the camera while the car drives off']);
  agreed(crate, ['the crate to the left of the car is green', 'the crate is on the left of the picture', 'the crate is not red']); agreed(film(stand({ man: { p: [0, 0, 0], h: 180 }, crate: { p: [0.55, 0, 0.7], h: 0 } })), ['the man holds the crate', 'the man carries a green crate']);
  agreed(film(t => ({ man: { p: [-3 + 1.4 * t, 0, 0], h: 270 }, crate: { p: [0, 1.2, 0], h: 0 } }), { seconds: 4.2 }), ['the man walks past the crate']); agreed(film(t => ({ man: { p: [-3 + 1.1 * Math.min(t, 2), 0, 0], h: 270 }, crate: { p: [0.4, 0, 0], h: 0 } }), { seconds: 4 }), ['the man walks up to the crate', 'the man walks to the crate and stops']);
  agreed(film(stand({ cop: { p: [-1.6, 0, 0], h: 180 }, taxi: { p: [1.4, 1, 0], h: 70, road: true } })), ['a cop stands to the left of the taxi', 'the taxi is yellow', 'the cop is a man', 'the taxi stands on the road', 'the yellow car is a taxi']);
  agreed(film(stand({ woman: still.woman, car: { p: [14, 1, 0], h: 70 } })), ['the car is out of the picture', 'the woman stands there and the car is not in the picture']); agreed(film(stand(still), { world: { hour: 18, weather: 'RAIN' } }), ['the car stands there at sunset', 'the car stands there in the rain', 'the car stands there in the evening']);
  assert.deepEqual(missed, []); assert.ok(tally.yes >= 70, `${tally.yes}`);
});
test('the numbers, said aloud', t => { t.diagnostic(`refused: ${tally.reviewer} of the reviewer's 46 and ${tally.more} more; still yes: ${tally.yes} plainly true sentences`); assert.equal(tally.reviewer, 46); });
