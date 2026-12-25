// A recording of silence must never read as a recording of sound. The capture helper's answers are made here; the WAV
// files are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { install, withSilence } from '../../mcp/lang/modules/capture.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-silence-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
function wav(name, seconds, f, right = f) {
  const n = seconds * 48000, b = Buffer.alloc(44 + n * 4), file = path.join(dir, name);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; ++i) { b.writeInt16LE(Math.round(f(i / 48000)), 44 + i * 4); b.writeInt16LE(Math.round(right(i / 48000)), 46 + i * 4); }
  fs.writeFileSync(file, b);
  return file;
}
const { globals: { capture } } = install({ s: {}, GtaError: Error }, {});

test('the last bit of an encoder (-90.3 dBFS) is silence', async () => {
  const h = await capture.hear(wav('dither.wav', 2, t => Math.floor(t * 48000) % 2));
  assert.equal(h.peakDb, -90.3);
  assert.equal(h.silent, true);
  assert.deepEqual(h.tones, []);
});
test('a tone is not, and is found in its time and band', async () => {
  const h = await capture.hear(wav('tone.wav', 2, t => t >= 1 ? 8000 * Math.sin(2 * Math.PI * 440 * t) : 0), { band: [400, 480], everyMs: 500 });
  assert.equal(h.silent, false);
  assert.ok(h.over[0].bandDb < -80 && h.over[3].bandDb > -20, JSON.stringify(h.over));
});
test('the reason names what is missing', () => {
  const quiet = { present: false, silent: true, peakDb: -90.3, fromProcessMs: 3000 };
  assert.match(withSilence(quiet, { endpoints: 0, sessions: 0 }).why, /no active sound output/);
  assert.match(withSilence(quiet, { endpoints: 1, sessions: 0 }).why, /opened no sound output/);
  assert.match(withSilence({ ...quiet, fromProcessMs: 0 }, { endpoints: 1, sessions: 1 }).why, /sent no sound/);
  assert.match(withSilence(quiet, { endpoints: 1, sessions: 1 }).why, /nothing louder/);
  assert.equal(withSilence({ present: true, silent: false }, {}).why, undefined);
});
test('without an output on the PC the game gets its own, and the recording says so', async () => {
  const at = (playing, from = 'auteur') => ({ ok: true, value: { hooks: {}, output: { from, playing, why: 'this PC has no active sound output' } } });
  const make = answers => {
    const asked = [], sent = [];
    const cap = { built: () => true, stamp: () => 'now', outPath: n => path.join(dir, n), call: async (cmd, q) => { sent.push(q); return { path: q.out, seconds: 1, from: q.soundTap ? 'game' : 'windows', sound: { silent: true, peakDb: -90, fromProcessMs: 1000 }, outputs: { endpoints: 0, sessions: 0 } }; } };
    const req = async (op, q) => { asked.push(op); return answers.length > 1 ? answers.shift() : answers[0]; };
    return { asked, sent, c: install({ s: { h: { pid: 1 } }, GtaError: Error, req, sleep: async () => {} }, cap).globals.capture };
  };
  const plays = make([at(false), at(false), at(true)]), r = await plays.c.sound({ seconds: 1 });
  assert.equal(plays.asked.length, 3, 'it waits until the game has taken it');
  assert.equal(plays.sent[0].soundTap, true);
  assert.equal('own' in plays.sent[0], false, 'the helper is not told what it does not know');
  assert.match(r.soundFrom, /^game, without an output/);
  assert.match(r.sound.why, /nothing louder/, 'the PC\'s missing output is no reason for silence then');
  const never = make([at(false)]);
  await assert.rejects(never.c.sound({ seconds: 1, soundFrom: 'game' }), /no active sound output/);
  const fell = await never.c.sound({ seconds: 1 });
  assert.equal(fell.soundFrom, 'windows');
  assert.match(fell.sound.why, /no active sound output/);
  const off = make([{ ok: false, reason: 'turned off', value: at(false, 'none').value }]);
  await assert.rejects(off.c.sound({ seconds: 1, soundFrom: 'game' }), /turned off/);
});
test('a sound on one side, or opposite left and right, keeps its level', async () => {
  const tone = t => 8192 * Math.sin(2 * Math.PI * 440 * t);
  assert.ok(Math.abs((await capture.hear(wav('left.wav', 1, tone, () => 0))).peakDb + 12) < 0.1);
  const h = await capture.hear(wav('opposite.wav', 1, tone, t => -tone(t)));
  assert.ok(Math.abs(h.peakDb + 12) < 0.1 && !h.silent, JSON.stringify(h));
});
test('a clip measured several times at once is decoded once', async () => {
  const clip = path.join(dir, 'clip.mp4'), source = wav('source.wav', 1, t => 8192 * Math.sin(2 * Math.PI * 440 * t)); let calls = 0;
  fs.writeFileSync(clip, 'a clip');
  const cap = { built: () => true, stamp: () => 'now', call: async (cmd, q) => { ++calls; assert.equal(cmd, 'track'); await new Promise(r => setTimeout(r, 30)); fs.copyFileSync(source, q.out); return { ok: true }; } };
  const { globals: { capture: c } } = install({ s: { h: { pid: 1 } }, GtaError: Error }, cap);
  const all = await Promise.all([c.hear(clip), c.hear({ path: clip }), c.hear(clip, { to: 0.5 })]);
  assert.equal(calls, 1);
  assert.ok(all.every(h => Math.abs(h.peakDb + 12) < 0.1));
});
