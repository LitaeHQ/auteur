// The sound measurements on signals whose answer is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { level, band, tones, findIn } from '../../mcp/lang/sound_measure.mjs';

const RATE = 48000;
const make = (seconds, f) => ({ rate: RATE, channels: 1, mono: Float32Array.from({ length: seconds * RATE }, (_, i) => f(i / RATE)) });
let seed = 1;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
// Something like speech: a wandering tone in bursts.
const voice = k => { let ph = 0; return t => { ph += 2 * Math.PI * (300 + 200 * Math.sin(t * k) + 100 * Math.sin(t * k * 2.7)) / RATE; return Math.sin(ph) * (Math.sin(t * k * 3) > -0.3 ? 1 : 0); }; };

test('a tone at half scale is -9 dB rms and lies in its band', () => {
  const s = make(2, t => t < 1 ? 0.5 * Math.sin(2 * Math.PI * 440 * t) : 0);
  assert.ok(Math.abs(level(s, 0, 1).rmsDb + 9) < 0.2);
  assert.equal(level(s, 1.1, 2).rmsDb, -120);
  assert.ok(Math.abs(band(s, 400, 480, 0, 1) + 9) < 0.5);
  assert.ok(band(s, 1000, 2000, 0, 1) < -60);
  assert.ok(Math.abs(tones(s, 0, 1)[0].hz - 440) <= 12);
});
test('a known recording is found at its place and level, and another one is not', () => {
  const known = make(1.5, voice(5)), other = make(1.5, voice(7.3));
  const s = make(4, () => 0.02 * noise());
  known.mono.forEach((v, i) => { s.mono[i + RATE] += v * 0.1; });
  const hit = findIn(s, known), miss = findIn(s, other);
  assert.ok(hit.match > 0.9, JSON.stringify(hit));
  assert.ok(Math.abs(hit.at - 1) < 0.002);
  assert.ok(Math.abs(hit.gainDb + 20) < 0.5);
  assert.ok(miss.match < 0.3, JSON.stringify(miss));
});
test('a recording that ends or begins in the middle of the line matches the part it has, and says so', () => {
  const known = make(3, voice(5)), other = make(3, voice(7.3));
  for (const [missing, seconds, start] of [['the last 0.1 s', 3.9, 1], ['the last half', 2.5, 1], ['the first second', 4, -1]]) {
    const s = make(seconds, () => 0.02 * noise());
    known.mono.forEach((v, i) => { const at = i + start * RATE; if (at >= 0 && at < s.mono.length) s.mono[at] += v * 0.1; });
    const hit = findIn(s, known), miss = findIn(s, other), part = (Math.min(seconds, start + 3) - Math.max(0, start)) / 3;
    assert.ok(hit.match > 0.9, `${missing}: ${JSON.stringify(hit)}`);
    assert.ok(Math.abs(hit.at - start) < 0.002 && Math.abs(hit.heard - part) < 0.01 && Math.abs(hit.gainDb + 20) < 0.5, `${missing}: ${JSON.stringify(hit)}`);
    assert.match(hit.why, start < 0 ? /begins in the middle/ : /ends in the middle/);
    assert.ok(miss.match < 0.4, `${missing}, another line: ${JSON.stringify(miss)}`);
  }
});
test('a recording too short to tell says that, not only match 0', () => {
  const r = findIn(make(0.5, voice(5)), make(3, voice(5)));
  assert.equal(r.match, 0);
  assert.match(r.why, /too short/);
});
test('whole: only where all of the line fits', () => {
  const known = make(3, voice(5)), s = make(3.9, () => 0.02 * noise());
  known.mono.forEach((v, i) => { if (i + RATE < s.mono.length) s.mono[i + RATE] += v * 0.1; });
  assert.ok(findIn(s, known, { whole: true }).match < 0.3 && findIn(s, known).match > 0.9);
  assert.match(findIn(make(2, voice(5)), known, { whole: true }).why, /too short/);
});
test('a line that is there whole says nothing more', () => {
  const known = make(1.5, voice(5)), s = make(3, () => 0.01 * noise());
  known.mono.forEach((v, i) => { s.mono[i + RATE] += v * 0.1; });
  const r = findIn(s, known);
  assert.equal(r.heard, 1);
  assert.equal(r.why, undefined);
});
test('silence matches nothing', () => assert.equal(findIn(make(3, () => 0), make(1, voice(5))).match, 0));
