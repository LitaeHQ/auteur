// Whole films from made clips, through film.cut and the cutting table itself. Every picture of a made clip carries its own
// number, and its sound clicks at every tenth of them, so a film that was made says by itself which picture of which clip
// each of its frames is, and where that picture's sound lies. Nothing but the capture helper is needed; where ffprobe is
// installed it is asked too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import * as cap from '../../mcp/capture.mjs';
import { ask } from '../../mcp/lang/cut_run.mjs';
import { install } from '../../mcp/lang/modules/film_cut.mjs';
import * as T from '../lib/test-clips.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-films-')), at = n => path.join(dir, n);
class GtaError extends Error {}
const film = install({ s: { deadline: 1e9, images: [] }, E: { bridge: { clock: () => 0 } }, GtaError, log: () => {} }, {}).into.film;
// The numbers in the pictures go on and off with every frame: to the check that is a flicker.
const cut = (clips, options) => film.cut(clips, { sheet: false, intended: ['flicker'], ...options });
const CLIPS = { 1: { fps: 30, frames: 150, w: 320, h: 180, hz: 1000, tint: [40, 90, 160] }, 2: { fps: 25, frames: 75, w: 320, h: 180, hz: 1500, tint: [160, 60, 40] }, 3: { fps: 60, frames: 120, w: 240, h: 180, hz: 2000, tint: [40, 150, 60] } };
const clip = n => at(`c${n}.mp4`);
async function make(id, { fps, frames, w, h, hz, tint }) {
  const own = at(`c${id}`), files = [];
  fs.mkdirSync(own);
  for (let i = 0; i < frames; i++) { const f = path.join(own, `${String(i).padStart(5, '0')}.png`); fs.writeFileSync(f, T.png(w, h, T.picture(w, h, id, i, tint))); files.push(f); }
  fs.writeFileSync(at(`c${id}.wav`), T.wav(T.clicks(frames, fps, hz)));
  await cap.call('filmVideo', { files, out: clip(id), fps, sound: at(`c${id}.wav`) }, { timeoutMs: 60000 });
}
let tracks = 0;
const track = async file => { const out = at(`track-${++tracks}.wav`); await cap.call('track', { path: file, out }); return out; };
// How loud one pitch is from a to b seconds, 1 is a full sine.
function level(file, hz, a, b) {
  const d = fs.readFileSync(file), n = Math.round((b - a) * T.RATE), first = Math.round(a * T.RATE); let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const v = d.readInt16LE(44 + (first + i) * 4) / 32768, p = 2 * Math.PI * hz * i / T.RATE; re += v * Math.cos(p); im += v * Math.sin(p); }
  return 2 * Math.hypot(re, im) / n;
}
const dB = (a, b) => 20 * Math.log10(a / b);
// The frame of clip `id` that belongs at frame k of a piece that begins at `from`: the nearest in time, of two the earlier.
const source = (id, from, k, fps, speed = 1) => Math.ceil((from + k / fps * speed) * CLIPS[id].fps - 0.5 - 1e-3);
const grid = async (file, columns, rows) => { const r = await T.table({ cmd: 'read', path: file, columns, rows }); assert.ok(r.ok, r.error); return r.frames.map(f => [...Buffer.from(f.grid, 'base64')]); };

describe('films from made clips', { concurrency: 3, skip: process.platform !== 'win32' ? 'the cutting table is a Windows program' : !cap.built() ? 'the capture helper is not built' : false }, () => {
  before(async () => {
    await Promise.all(Object.entries(CLIPS).map(([id, c]) => make(Number(id), c)));
    fs.writeFileSync(at('low.wav'), T.wav(T.tone(3, 300, 0.3))); fs.writeFileSync(at('high.wav'), T.wav(T.tone(12, 700, 0.3)));
    fs.writeFileSync(at('flat.png'), T.png(320, 180, Buffer.alloc(320 * 180 * 3, 128)));
  });
  after(() => { cap.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });

  test('straight cuts: every picture is the one that belongs there, and every sound lies at its picture', async () => {
    const pieces = [[1, 28 / 30, 40], [2, 0.76, 30], [3, 28 / 60, 40], [1, 118 / 30, 30]];
    const f = await cut(pieces.map(([id, from, n]) => ({ clip: clip(id), from, seconds: n / 30 })), { out: at('straight.mp4'), fps: 30, fit: 'fill', loudness: false });
    assert.equal(f.state, 'verified', f.reason);
    const seen = await T.readFrames(f.path), want = pieces.flatMap(([id, from, n]) => Array.from({ length: n }, (_, k) => `${id}:${source(id, from, k, 30)}`));
    assert.deepEqual(seen.map(x => `${x.clip}:${x.frame}`), want);
    assert.ok(Math.min(...seen.map(x => x.clear)) > 60, 'the numbers are read without doubt');
    const wav = await track(f.path); let start = 0, heard = 0;
    const spots = {};
    for (const [id, from, n] of pieces) {
      const { fps, hz } = CLIPS[id];
      for (let c = Math.ceil(from * fps / T.EVERY - 1e-9) * T.EVERY; (c / fps - from) * 30 < n - 0.5; c += T.EVERY) (spots[hz] ??= []).push((start / 30 + c / fps - from) * 1000);
      start += n;
    }
    for (const [hz, times] of Object.entries(spots)) {
      const found = T.findClicks(wav, Number(hz)).map(s => s / T.RATE * 1000);
      for (const ms of times) { const off = Math.min(...found.map(x => Math.abs(x - ms))); assert.ok(off < 2, `a sound of ${hz} Hz belongs at ${ms.toFixed(1)} ms and is ${off.toFixed(1)} ms off`); heard++; }
    }
    assert.ok(heard >= 12, `${heard} sounds were looked for`);
    assert.ok(f.memoryMB < 1024);
  });

  test('a crossfade begins and ends on its frames, and is half of each in its middle', async () => {
    const f = await cut([{ clip: clip(1), seconds: 2 }, { clip: clip(3), seconds: 1.5, join: { crossfade: 0.5 }, fit: 'fill' }], { out: at('cross.mp4') });
    assert.equal(f.state, 'verified', f.reason); assert.equal(f.seconds, 3);
    const seen = await T.readFrames(f.path);
    assert.deepEqual([0, 44].map(k => `${seen[k].clip}:${seen[k].frame}`), ['1:0', '1:44']);
    assert.deepEqual([60, 89].map(k => seen[k].clip), [3, 3]);
    assert.ok(seen[52].clear < seen[40].clear, 'both are seen in its middle');
  });

  test('through black, through white, and fades at the ends', async () => {
    const f = await cut([{ clip: at('flat.png'), seconds: 1, zoom: false }, { clip: at('flat.png'), seconds: 1, zoom: false, join: { black: 0.4 } }, { clip: at('flat.png'), seconds: 1, zoom: false, join: { white: 0.4 } }], { out: at('dips.mp4'), size: [320, 180], fadeIn: 0.3, fadeOut: { white: 0.3 } });
    assert.equal(f.state, 'verified', f.reason); assert.equal(f.sound, 'none');
    const y = (await grid(f.path, 1, 1)).map(g => g[0]), mid = y[15];
    assert.ok(Math.abs(mid - 128) < 14, `grey stays grey: ${mid}`);
    assert.ok(y[0] < 20 && y[29] < 45 && y[30] < 45 && y[23] === y[15], y.slice(20, 40).join(' '));
    assert.ok(y[59] > 200 && y[60] > 200 && y[89] > 225, y.slice(50).join(' '));
  });

  test('slower and faster', async () => {
    const f = await cut([{ clip: clip(1), from: 1, to: 2, speed: 0.5 }, { clip: clip(1), from: 1, to: 3, speed: 2 }], { out: at('speed.mp4') });
    assert.equal(f.state, 'verified', f.reason); assert.equal(f.seconds, 3);
    const seen = (await T.readFrames(f.path)).map(x => x.frame);
    assert.deepEqual(seen, [...Array.from({ length: 60 }, (_, k) => source(1, 1, k, 30, 0.5)), ...Array.from({ length: 30 }, (_, k) => source(1, 1, k, 30, 2))]);
  });

  test('bars keep all of a picture, fill keeps none of the bars', async () => {
    const f = await cut([{ clip: clip(3), seconds: 0.5 }, { clip: clip(3), seconds: 0.5, fit: 'fill' }], { out: at('bars.mp4'), size: [320, 180], fps: 30, bars: 'white' });
    assert.equal(f.state, 'verified', f.reason);
    const g = await grid(f.path, 16, 4), left = k => g[k][0];
    assert.ok(left(5) > 225 && g[5][15] > 225, `white bars: ${left(5)}`); assert.ok(left(20) < 180 && g[20][15] < 180);
  });

  test('music goes down under speech, comes back, and a volume is a volume', async () => {
    const f = await cut([{ color: 'black', seconds: 10 }], { out: at('duck.mp4'), size: [320, 180], music: { file: at('high.wav'), fadeOut: 1 }, voice: { file: at('low.wav'), at: 3 }, loudness: false });
    assert.equal(f.state, 'verified', f.reason); assert.deepEqual(f.speech, [[3, 6]]);
    const w = await track(f.path), before = level(w, 700, 1, 2), under = level(w, 700, 4, 5), back = level(w, 700, 7.5, 8.5);
    assert.ok(Math.abs(dB(under, before) + 9) < 1, `${dB(under, before)} dB under speech`); assert.ok(Math.abs(dB(back, before)) < 0.5, `${dB(back, before)} dB after it`);
    assert.ok(level(w, 300, 4, 5) > under * 2, 'the voice is heard above it'); assert.ok(level(w, 700, 9.9, 9.98) < before / 5, 'it fades out');
    const half = await cut(f, { out: at('half.mp4'), music: { volume: 0.5 } });
    assert.ok(Math.abs(dB(level(await track(half.path), 700, 1, 2), before) + 6) < 0.5);
  });

  test('short music begins again without a hole, and the film has the loudness that was asked', async () => {
    const f = await cut([{ color: 'black', seconds: 8 }], { out: at('loop.mp4'), size: [320, 180], fps: 25, music: { file: at('low.wav'), loop: true }, loudness: -18 });
    assert.equal(f.state, 'verified', f.reason); assert.ok(Math.abs(f.sound.lufs + 18) < 1.5, `${f.sound.lufs} LUFS`);
    const w = await track(f.path); for (let t = 0.5; t < 6; t += 0.1) assert.ok(level(w, 300, t, t + 0.1) > 0.01, `silence at ${t.toFixed(1)} s`);
  });

  test('sound of another kind: one channel at 22 kHz, and the sound of a video', async () => {
    const n = 22050, b = Buffer.alloc(44 + n * 2); wavHead(b, 1, 22050); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * 440 * i / 22050)), 44 + i * 2);
    fs.writeFileSync(at('mono.wav'), b);
    const f = await cut([{ color: 'black', seconds: 4 }], { out: at('kinds.mp4'), size: [320, 180], loudness: false, sounds: [{ file: at('mono.wav'), at: 1 }, { file: clip(1), from: 0.9, at: 2.5, seconds: 1 }] });
    assert.equal(f.state, 'verified', f.reason);
    const w = await track(f.path); assert.ok(level(w, 440, 1.2, 1.8) > 0.2 && level(w, 440, 0.2, 0.8) < 0.01 && level(w, 440, 2.1, 2.4) < 0.01);
    assert.ok(Math.abs(T.findClicks(w, 1000)[0] / T.RATE - 2.6) < 0.002);
  });

  test('a title is there in its time and in its place only', async () => {
    const f = await cut([{ color: '#202020', seconds: 3 }], { out: at('title.mp4'), size: [640, 360], titles: { text: 'MMMMMMMM', at: 1, seconds: 1, fade: 0.1, place: 'bottom', size: 0.15 } });
    assert.equal(f.state, 'verified', f.reason);
    const g = await grid(f.path, 8, 8), foot = k => Math.max(...g[k].slice(48)), head = k => Math.max(...g[k].slice(0, 24));
    assert.ok(foot(45) > foot(10) + 30 && Math.abs(foot(29) - foot(10)) < 4 && Math.abs(foot(61) - foot(10)) < 4 && Math.abs(head(45) - head(10)) < 4);
  });

  test('a part of the picture, other colours, and no colour at all', async () => {
    const half = Buffer.alloc(320 * 180 * 3); for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) half.set(x < 160 ? [200, 40, 40] : [60, 60, 60], (y * 320 + x) * 3);
    fs.writeFileSync(at('halves.png'), T.png(320, 180, half));
    const files = Array.from({ length: 30 }, () => at('halves.png')); await cap.call('filmVideo', { files, out: at('halves.mp4'), fps: 30 }, { timeoutMs: 60000 });
    const f = await cut([{ clip: at('halves.mp4'), crop: [0.5, 0, 0.5, 1], fit: 'fill' }, { clip: at('halves.mp4'), grade: { saturation: 0 } }, { clip: at('halves.mp4'), grade: { exposure: 1 } }], { out: at('grade.mp4'), size: [320, 180], intended: ['frozen'] });
    assert.equal(f.state, 'verified', f.reason);
    const g = await grid(f.path, 2, 1), y = (r, gr, b) => 16 + 0.18259 * r + 0.61423 * gr + 0.06201 * b, near = (a, b) => assert.ok(Math.abs(a - b) < 3, `${a} and not ${b}`), grey = 0.2126 * 200 + 0.7874 * 40, up = 2 ** (1 / 2.4);
    near(g[10][0], y(60, 60, 60)); near(g[10][1], y(60, 60, 60));
    near(g[40][0], y(grey, grey, grey)); near(g[40][1], y(60, 60, 60));
    near(g[70][1], y(60 * up, 60 * up, 60 * up));
    assert.equal((await cut([{ clip: at('halves.mp4'), crop: [0.5, 0, 0.5, 1] }], { dryRun: true })).width, 160, 'a film of one part has its shape');
  });

  test('a clip that stands still, jerks or goes black is named, and slow motion is not', async () => {
    const own = i => at(`c3/${String(i).padStart(5, '0')}.png`), dark = at('dark.png'); fs.writeFileSync(dark, T.png(240, 180, Buffer.alloc(240 * 180 * 3)));
    const made = async (name, files) => { await cap.call('filmVideo', { files, out: at(name), fps: 30 }, { timeoutMs: 60000 }); return at(name); };
    const bad = await made('bad.mp4', Array.from({ length: 90 }, (_, i) => (i < 30 ? own(i) : i < 55 ? own(30) : i < 75 ? own(i) : dark))), jerks = await made('jerks.mp4', Array.from({ length: 60 }, (_, i) => own(i - i % 2)));
    const f = await cut([bad, jerks, { clip: jerks, seconds: 1, speed: 0.5, intended: ['repeated'] }], { out: at('faults.mp4') }), said = f.problems.join('\n');
    assert.equal(f.state, 'partial');
    assert.match(said, /clip 0 stands still from 1 s/); assert.match(said, /clip 0 is black from 2\.5 s to 3 s/); assert.match(said, /clip 1 jerks/); assert.doesNotMatch(said, /clip 2/);
  });

  test('the same film as files and a timeline: shots, sounds that add up, and a shot filmed again', async () => {
    const f = await cut([{ clip: clip(1), from: 1, to: 2, name: 'one' }, { clip: clip(2), from: 1, seconds: 1, join: { crossfade: 0.4 }, name: 'two' }], { out: at('open.mp4'), titles: 'Hello', music: at('low.wav'), timeline: true });
    assert.equal(f.state, 'verified', f.reason); assert.equal(f.timeline.state, 'verified');
    // Each shot has its pictures and up to a second on both sides of them, at the rate of the film.
    const seen = await T.readFrames(path.join(f.timeline.folder, 'shots/two.mp4')); assert.deepEqual(seen.map(x => x.frame), Array.from({ length: 90 }, (_, k) => source(2, 0, k, 30) + 0)); assert.ok(seen.every(x => x.clip === 2));
    const pcm = n => { const b = fs.readFileSync(path.join(f.timeline.folder, 'sound', n)); return Float64Array.from({ length: (b.length - 44) / 6 }, (_, i) => b.readIntLE(44 + i * 6, 3) / 8388608); }, whole = fs.readFileSync(await track(f.path));
    const tracks = JSON.parse(fs.readFileSync(f.timeline.file, 'utf8')).tracks.children.filter(t => t.kind === 'Audio'), sum = new Float64Array(whole.length / 4);
    for (const t of tracks) { let at = 0; for (const c of t.children) {
      const r = c.source_range, media = c.media_references?.DEFAULT_MEDIA, samples = x => Math.round(x.value * T.RATE / x.rate), n = samples(r.duration);
      if (media) { const from = samples(r.start_time) - samples(media.available_range.start_time); pcm(path.basename(media.target_url)).subarray(from, from + n).forEach((v, i) => { sum[at + i] += v; }); }
      at += n;
    } }
    // The AAC encoder of Windows loses the first 10 ms of a film; the files of the timeline have them.
    let rest = 0, all = 0; for (let i = 0.05 * T.RATE; i < f.seconds * T.RATE - 2000; i++) { const v = whole.readInt16LE(44 + i * 4) / 32768; rest += (v - sum[i]) ** 2; all += v * v; }
    assert.ok(10 * Math.log10(rest / all) < -25, `what is left is ${(10 * Math.log10(rest / all)).toFixed(1)} dB of the film`);
    const g = await cut(f, { clips: { two: { clip: clip(1), from: 3 } } }); assert.equal(g.state, 'verified', g.reason);
    assert.equal(g.timeline.file, f.timeline.file); assert.ok(g.timeline.made.includes('shots/two.mp4') && g.timeline.kept.includes('shots/one.mp4'));
    assert.equal((await T.readFrames(path.join(f.timeline.folder, 'shots/two.mp4')))[30].clip, 1);
    assert.equal((await film.cut(g, { timeline: true })).path, g.path, 'a film that is there is not made again for its timeline');
  });

  test('a decoder that stands still is noticed and asked again, and work that goes on is left alone', async () => {
    await assert.rejects(ask({ cmd: 'stuck', stuckS: 1 }), /stood still and did not go on, 3 times/);
    assert.equal((await ask({ cmd: 'read', path: clip(1), columns: 2, rows: 2, stuckS: 5 })).frames.length, 150);
  });

  test('a file that is no clip is named, and nothing is left behind', async () => {
    fs.writeFileSync(at('text.mp4'), 'this is no video');
    await assert.rejects(cut([at('text.mp4')], { out: at('never.mp4') }), /text\.mp4/);
    await assert.rejects(ask({ cmd: 'cut', out: at('never.mp4'), width: 320, height: 180, fpsNum: 30, fpsDen: 1, frames: 10, clips: [{ file: at('gone.mp4'), from: 0, start: 0, frames: 10 }], sounds: [], titles: [] }), /gone\.mp4/);
    assert.deepEqual(fs.readdirSync(dir).filter(n => /never/.test(n)), []);
  });

  test('ffprobe, where it is installed, says the same of the file', async t => {
    const f = await cut([{ clip: clip(1), seconds: 1 }, { clip: clip(2), seconds: 1 }], { out: at('probe.mp4') });
    const said = await new Promise(done => execFile('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames,duration,start_time', '-of', 'json', f.path], (e, out) => done(e ? e : JSON.parse(out).streams)));
    if (said.code === 'ENOENT') return t.skip('ffprobe is not installed');
    const v = said.find(s => s.codec_type === 'video'), a = said.find(s => s.codec_type === 'audio');
    assert.deepEqual([v.nb_read_frames, Number(v.duration), Number(v.start_time)], ['60', 2, 0]); assert.ok(Math.abs(Number(a.start_time)) < 0.025);
  });
});
function wavHead(b, channels, rate) {
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * channels * 2, 28); b.writeUInt16LE(channels * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
}
