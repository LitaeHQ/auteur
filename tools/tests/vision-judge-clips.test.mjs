// vision.judge on clips, without the game: what happens, in what order, what the clip began too late for, and flicker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { film, ask, stand, still } from './vision-judge-fixture.mjs';

// She walks to the car, gets in, and it drives off to the right.
const getsIn = (shift = 0) => t0 => { const t = t0 + shift, w = Math.min(1, t / 2), x = -2.6 + 2 * w, inside = t >= 3, go = Math.max(0, t - 4); return { woman: { p: inside ? [1.4 + go * go, 1, 0] : [x, 0, 0], h: 270, in: inside ? 'car' : false, entering: t >= 2 && !inside }, car: { p: [1.4 + go * go * 1.2, 1, 0], h: 270 } }; };
test('what happens, in its order; a clip that begins too late does not show it', () => {
  const s = 'the woman gets into the red car and it drives off';
  const right = ask(film(getsIn(), { seconds: 7 }), s), late = ask(film(getsIn(3.4), { seconds: 4 }), s), never = ask(film(t => ({ ...getsIn()(Math.min(t, 2.5)) }), { seconds: 5 }), s);
  assert.equal(right.verdict, 'yes', JSON.stringify(right.wrong.concat(right.unsure))); assert.equal(right.of('order').verdict, 'yes');
  assert.equal(late.of('enter').verdict, 'no'); assert.match(late.of('enter').why, /already inside/); assert.equal(never.of('enter').verdict, 'no'); assert.equal(never.of('driveoff').verdict, 'no');
  // The other way round: it drives off, she only then gets in somewhere else.
  assert.equal(ask(film(getsIn(), { seconds: 7 }), 'the car drives off, then the woman gets into it', false).of('order').verdict, 'no');
});
test('a thing gone for one frame is flicker', () => {
  assert.equal(ask(film(stand(still), { seconds: 3, gone: 6 }), 'the red car').of('steady').verdict, 'no');
  assert.equal(ask(film(stand(still), { seconds: 3 }), 'the red car').of('steady').verdict, 'yes');
});
test('never: what the clip did not show from its beginning is left open', () => {
  const s = 'the woman never gets into the car';
  assert.equal(ask(film(getsIn(), { seconds: 5 }), s, false).verdict, 'no'); assert.equal(ask(film(getsIn(3.4), { seconds: 2 }), s, false).verdict, 'cannot tell');
  assert.equal(ask(film(t => getsIn()(Math.min(t, 1.5)), { seconds: 4 }), s, false).verdict, 'yes');
});
test('a walker who stops is seen to stop, one who goes on is not', () => {
  const go = until => t => ({ ...still, man: { p: [-3 + 1.1 * Math.min(t, until), 0, 0], h: 270 } }), s = 'the man stops walking';
  assert.equal(ask(film(go(1.5), { seconds: 4 }), s, false).of('does')?.verdict ?? ask(film(go(1.5), { seconds: 4 }), s, false).verdict, 'yes');
  assert.equal(ask(film(go(99), { seconds: 3 }), s, false).verdict, 'no');
});
test('getting out ends when somebody is out, not when they stop sitting', () => {
  // As the game gives it: it no longer calls him sitting while the car still rolls out, and he leaves its place a second later.
  const car = t => [Math.min(-3 + 2.5 * t, 2), 1, 0], f = film(t => ({ car: { p: car(t), h: 270 }, man: { p: t < 3 ? car(t) : [0.4, 0, 0], h: 180, in: t < 1.8 ? 'car' : false } }), { seconds: 5 });
  assert.equal(ask(f, 'the car stops, then the man gets out', false).verdict, 'yes', JSON.stringify(ask(f, 'the car stops, then the man gets out', false))); assert.equal(ask(f, 'the man gets out before the car stops', false).verdict, 'no');
});
test('shaking hands is a moment, not the whole clip', () => {
  const near = [1.2, 2.2], two = gap => t => ({ woman: { p: [-0.36 - (t > near[0] && t < near[1] ? 0 : 0.5) - gap, 0, 0], h: 180 }, man: { p: [0.36, 0, 0], h: 180 } }), s = 'the man shakes hands with the woman';
  assert.equal(ask(film(two(0), { seconds: 4 }), s, false).verdict, 'yes'); assert.equal(ask(film(two(0.45), { seconds: 4 }), s, false).verdict, 'no');
});
