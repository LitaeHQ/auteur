// The game's own sounds: how one is measured, named, kept, found by words and told from a file of the user's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { measure, readWav } from '../lib/sound-measure.mjs';
import { nameRows, soundHash } from '../lib/sound-names.mjs';
import { groupOf, open, pack } from '../../mcp/knowledge/sounds_format.mjs';
import { useDataFolder } from '../../mcp/knowledge/build_data.mjs';
import { fileNamed, searchSounds, soundNamed, soundsLike } from '../../mcp/knowledge/sounds_index.mjs';
import { isFile, pick } from '../../mcp/lang/game-sound.mjs';

const RATE = 48000, make = (seconds, f) => ({ rate: RATE, mono: Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => f(i / RATE, i)) });
let seed = 7; const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const beeps = (hz, every, on, back = 0) => t => (t % every < on ? 0.3 * Math.sin(2 * Math.PI * hz * t) : 0) + back * noise();

test('a beep is measured with its pitch and beat, also with noise around it', () => {
  for (const back of [0, 0.03]) { const m = measure(make(8, beeps(1431, 0.74, 0.36, back))); assert.ok(Math.abs(m.hz - 1431) < 4, `${m.hz} Hz`); assert.ok(Math.abs(m.beat - 0.74) < 0.03, `every ${m.beat} s`); assert.ok(!m.steady); }
});
test('noise has no pitch and no beat, a tone that goes on has a pitch, no beat, and is steady', () => {
  const n = measure(make(4, () => 0.2 * noise())), t = measure(make(4, x => 0.2 * Math.sin(2 * Math.PI * 200 * x)));
  assert.equal(n.hz, undefined); assert.equal(n.beat, undefined); assert.equal(n.steady, true);
  assert.ok(Math.abs(t.hz - 200) < 4); assert.equal(t.beat, undefined); assert.equal(t.steady, true);
});
test('silence, a very short sound and what is no WAV do not fail', () => {
  assert.equal(measure(make(1, () => 0)).silent, true); assert.ok(measure(make(0.01, () => 0.5)).s > 0); assert.equal(measure(make(0, () => 0)), null); assert.equal(readWav(Buffer.from('no wav at all')), null);
});
test('a WAV of two channels is read as their mean', () => {
  const b = Buffer.alloc(44 + 8); b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(RATE, 24); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(8, 40);
  b.writeInt16LE(16384, 44); b.writeInt16LE(0, 46); b.writeInt16LE(-16384, 48); b.writeInt16LE(-16384, 50);
  assert.deepEqual([...readWav(b).mono], [0.25, -0.5]);
});
test('names come back only for a numbered row, never for a single fit', () => {
  const id = n => soundHash(n).toString(16).padStart(8, '0'), row = [1, 2, 3, 4].map(i => ({ id: id(`old_gate_squeak_0${i}`) })), one = { id: id('old_gate_slam_01') };
  assert.equal(nameRows([{ name: 'old_gate', sounds: [...row, one] }]), 4);
  assert.deepEqual(row.map(s => s.name), [1, 2, 3, 4].map(i => `old_gate_squeak_0${i}`)); assert.equal(one.name, undefined);
});

const s = (id, more) => ({ id, s: 2, db: -10, tint: '88888888', ...more });
const files = [
  ['audio.rpf/sfx/core.ambience.waveloaded.rpf/distant_alleyways_reverse_beeps.awc', [s('00000001', { tint: 'ffeeec98', s: 34 }), s('00000002', { hz: 1431, beat: 0.74, on: 0.41, s: 16 })]],
  ['audio.rpf/sfx/core.ambience.waveloaded.rpf/distant_vehicles_trucks.awc', [s('00000003')]], ['audio.rpf/sfx/core.ambience.bankloaded.rpf/oven_beeps.awc', [s('00000004', { hz: 2400, beat: 0.9, on: 0.5 })]],
  ['audio.rpf/sfx/core.script.rpf/props.gaspump.awc', [s('00000005', { steady: true })]], ['audio.rpf/sfx/core.ambience.streams.rpf/walla_airport.awc', [s('', { steady: true })]],
  ['audio.rpf/sfx/core.ambience.bankloaded.rpf/shore_lap_shallow.awc', [s('00000006')]], ['audio.rpf/sfx/core.resident.rpf/vehicles.sirens.legacy.awc', [s('00000007', { hz: 800 })]], ['audio.rpf/sfx/core.vehicles.rpf/polmav.awc', [s('00000008')]],
].map(([entry, sounds]) => ({ entry, sounds }));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-sounds-test-')), doc = pack({ build: 1794606036, files });
fs.writeFileSync(path.join(dir, 'sounds-1794606036.json'), JSON.stringify(doc)); useDataFolder(dir);
after(() => { useDataFolder(null); fs.rmSync(dir, { recursive: true, force: true }); });
const top = q => searchSounds(q).files[0]?.file, fail = why => { throw Error(why); };

test('what is kept comes back the same', () => {
  assert.deepEqual(open(doc).files[0].sounds[1], { id: '00000002', s: 16, db: -10, tint: '88888888', hz: 1431, beat: 0.74, on: 0.41, ch: 1 });
  assert.equal(groupOf(files[0].entry), 'ambience'); assert.throws(() => open({ format: 99 }), /format 99/);
});
test('plain words find the file, and what they say of the sound chooses in it', () => {
  const r = searchSounds('the beep of a truck in reverse').files[0];
  assert.equal(r.file, 'ambience/distant_alleyways_reverse_beeps'); assert.deepEqual(r.missing, ['truck']); assert.match(r.sounds[0].sound, /00000002$/);
  assert.equal(top('gas pump'), 'script/props.gaspump'); assert.equal(top('people chattering in a crowd'), 'ambience/walla_airport');
  assert.equal(top('waves on the shore'), 'ambience/shore_lap_shallow'); assert.equal(top('police siren'), 'resident/vehicles.sirens.legacy');
});
test('what the game does not have is refused, and the nearest named', () => {
  assert.throws(() => pick('a lion roaring', fail), /no sound called "a lion roaring"/);
  assert.throws(() => pick('ice cream truck music', fail), /nearest: .*trucks/);
});
test('a name gives exactly that sound, a file name all of its own', () => {
  assert.equal(soundNamed('ambience/oven_beeps/00000004').id, '00000004'); assert.equal(soundNamed('ambience/oven_beeps/ffffffff'), null);
  assert.equal(soundNamed('ambience/walla_airport').single, true); assert.equal(fileNamed('distant_alleyways_reverse_beeps').sounds.length, 2);
  assert.equal(soundsLike('ambience/distant_alleyways_reverse_beeps/00000002', { limit: 1 })[0].sound, 'ambience/oven_beeps/00000004');
});
test('a path and an address are no words', () => {
  for (const f of ['C:/a/b.wav', './b.wav', 'song.mp3', 'https://a.b/c']) assert.ok(isFile(f), f);
  for (const w of ['a dog barking', 'doors/doors.hangar', 'script/props.gaspump/00000005']) assert.ok(!isFile(w), w);
});
