// What film.cut makes of a description, before any file is opened: whole frames, whole samples, the plan of a change,
// and what is refused. The films themselves are in cut-film.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { changeCut, CutError, FORMAT, layCut, rateOf, readCut, readSubtitles, sizeOf } from '../../mcp/lang/cut_plan.mjs';
import { install } from '../../mcp/lang/modules/film_cut.mjs';
import { install as reel } from '../../mcp/lang/modules/reel_stitch.mjs';
import { install as master } from '../../mcp/lang/modules/program_master.mjs';
import { tone, wav } from '../lib/test-clips.mjs';

const video = (seconds, more = {}) => ({ kind: 'video', seconds, width: 1920, height: 1080, fpsNum: 30, fpsDen: 1, hasAudio: true, audioSeconds: seconds, ...more });
const FACTS = new Map(Object.entries({
  'a.mp4': video(4), 'b.mp4': video(6), 'c.mp4': video(2, { width: 1280, height: 720, fpsNum: 60 }), 'mute.mp4': video(3, { hasAudio: false, audioSeconds: 0 }), 'ntsc.mp4': video(4.004, { fpsNum: 30000, fpsDen: 1001 }),
  'p.png': { kind: 'still', width: 800, height: 600 }, 'song.mp3': { kind: 'sound', seconds: 60, hasAudio: true, audioSeconds: 60 }, 'short.wav': { kind: 'sound', seconds: 5, hasAudio: true, audioSeconds: 5 }, 'line.wav': { kind: 'sound', seconds: 2, hasAudio: true, audioSeconds: 2 },
}));
const lay = (clips, options, files) => layCut(readCut(clips, options), FACTS, files);
const refused = (f, like) => assert.throws(f, e => e instanceof CutError && like.test(e.message));

test('clips follow each other in whole frames, and the sound of each lies on the same samples', () => {
  const l = lay(['a.mp4', { clip: 'b.mp4', from: 1, to: 3 }, 'a.mp4']);
  assert.deepEqual(l.request.clips.map(c => [c.start, c.frames, c.from]), [[0, 120, 0], [120, 60, 1], [180, 120, 0]]);
  assert.deepEqual(l.request.sounds.map(s => [s.at, s.samples]), [[0, 192000], [192000, 96000], [288000, 192000]]);
  assert.deepEqual(l.cuts, [{ at: 4, frame: 120, into: 1, how: 'cut' }, { at: 6, frame: 180, into: 2, how: 'cut' }]);
  assert.equal(l.seconds, 10);
  // 29.97 pictures a second stay in whole frames too; the sound begins on the sample of the frame.
  const n = lay(['ntsc.mp4', 'ntsc.mp4', 'ntsc.mp4']);
  assert.deepEqual([n.request.fpsNum, n.request.fpsDen, n.frames], [30000, 1001, 360]);
  assert.deepEqual(n.request.sounds.map(s => s.at), [0, 192192, 384384]);
});

test('a join lies where it is said: over both clips, or through black, and never longer than a clip has room for', () => {
  const l = lay(['a.mp4', { clip: 'b.mp4', join: { crossfade: 1 } }, { clip: 'a.mp4', join: 'black' }]);
  assert.deepEqual(l.request.clips.map(c => [c.start, c.over]), [[0, 0], [90, 30], [270, 0]]);
  assert.equal(l.seconds, 13);
  assert.equal(l.request.sounds[0].fadeOut, 48000); assert.equal(l.request.sounds[1].fadeIn, 48000);
  assert.deepEqual([l.request.clips[1].fadeOut, l.request.clips[2].fadeIn, l.request.clips[2].fadeInTo], [12, 12, [0, 0, 0]]);
  const tight = lay(['a.mp4', { clip: 'c.mp4', seconds: 0.5, join: { crossfade: 2 } }, { clip: 'a.mp4', join: { crossfade: 2 } }]);
  assert.equal(tight.notes.filter(n => /too short/.test(n)).length, 2);
  for (const c of tight.request.clips) assert.ok(c.over <= c.frames / 2);
  assert.deepEqual(lay(['a.mp4', 'a.mp4'], { join: 'dissolve' }).cuts[0].how, 'crossfade');
});

test('size and rate are those of most of the film, or as asked', () => {
  const l = lay(['a.mp4', 'c.mp4', 'p.png']);
  assert.deepEqual([l.width, l.height, l.fps], [1920, 1080, 30]);
  const v = lay(['c.mp4'], { size: 'vertical', fps: 24, fit: 'fill' });
  assert.deepEqual([v.width, v.height, v.fps, v.frames, v.request.clips[0].fit], [1080, 1920, 24, 48, 'fill']);
  assert.deepEqual(rateOf(29.97), [30000, 1001]); assert.deepEqual(rateOf(30), [30, 1]); assert.deepEqual(rateOf(23.976), [24000, 1001]); assert.deepEqual(rateOf(12), [12, 1]);
  assert.deepEqual(sizeOf('1279x721'), [1280, 722]);
});

test('speed, frames, stills and cards have the length they say', () => {
  const l = lay([{ clip: 'a.mp4', speed: 0.5 }, { clip: 'b.mp4', frames: [30, 59] }, 'p.png', { color: 'black', seconds: 2 }]);
  assert.deepEqual(l.request.clips.map(c => c.frames), [240, 30, 120, 60]);
  assert.equal(l.request.clips[1].from, 1);
  assert.deepEqual(l.request.clips[2].zoom, [1, 1.08]);
  assert.equal(l.request.sounds[0].speed, 0.5);
  assert.equal(l.request.sounds.length, 2);
});

test('music goes to the end, begins again when it is short, fades, and goes down under speech', () => {
  const l = lay(['a.mp4', 'b.mp4'], { music: 'song.mp3', voice: { file: 'line.wav', at: 3 } });
  const m = l.request.sounds.find(s => s.kind === 'music');
  assert.deepEqual([m.at, m.samples, m.fadeOut, m.duck], [0, 480000, 96000, true]);
  assert.deepEqual(l.request.ducks, [{ from: 3, to: 5, db: -9 }]);
  const s = lay(['a.mp4', 'b.mp4'], { music: 'short.wav' }).request.sounds.filter(x => x.kind === 'music');
  assert.equal(s.length, 3);
  for (const [i, x] of s.entries()) if (i) assert.ok(x.at < s[i - 1].at + s[i - 1].samples, 'it lies over its own end');
  assert.equal(s.at(-1).at + s.at(-1).samples, 480000);
  assert.match(lay(['a.mp4', 'b.mp4'], { music: { file: 'short.wav', loop: false } }).notes.join(), /music 0 ends at 5 s and the film at 10 s/);
  assert.deepEqual(lay(['a.mp4'], { music: { file: 'song.mp3', duck: false }, voice: { file: 'line.wav' } }).request.sounds.find(x => x.kind === 'music').duck, false);
});

test('what people say in a take takes the music down, at the place its clip has in the film', () => {
  const take = { video: 'b.mp4', events: [{ what: 'say', at: 2, happenedAt: 2.1, seconds: 1.5 }, { what: 'do', at: 3 }] };
  const l = lay(['a.mp4', { clip: take, from: 1 }], { music: 'song.mp3' });
  assert.deepEqual(l.speech, [[5.1, 6.6]]);
  assert.deepEqual(lay([{ clip: 'a.mp4', speech: true }, 'b.mp4']).speech, [[0, 4]]);
});

test('titles and subtitles have their frames, and one that is not seen is said', () => {
  const l = lay(['a.mp4', { clip: 'b.mp4', title: 'Later', name: 'later' }], { titles: ['First', { text: 'Low', at: 1, seconds: 2, place: 'lower', clip: 'later' }, { text: 'Never', at: 60 }], subtitles: '1\n00:00:01,000 --> 00:00:02,500\nHello <i>you</i>\n\n2\n00:01:00,000 --> 00:01:02,000\nlate\n' });
  const by = t => l.request.titles.find(x => x.text === t);
  assert.deepEqual([by('First').from, by('Low').from, by('Low').to, by('Later').from], [15, 150, 210, 132]);
  assert.deepEqual([by('Hello you').from, by('Hello you').to, by('Hello you').hold], [30, 75, 'bottom']);
  assert.match(l.notes.join(), /"Never".*not seen/); assert.match(l.notes.join(), /1 subtitle comes after the end/);
  assert.deepEqual(readSubtitles('WEBVTT\n\nNOTE x\n\n00:01.000 --> 00:02.000 line:80%\nA &amp; B\n'), [{ at: 1, to: 2, text: 'A & B' }]);
});

test('a change says only what is different; null takes out, the next number adds', () => {
  const plan = readCut(['a.mp4', { clip: 'b.mp4', seconds: 3, name: 'mid' }, 'a.mp4'], { music: 'song.mp3', titles: ['One'] });
  assert.equal(plan.format, FORMAT);
  const c = changeCut(plan, { clips: { mid: { to: 2 }, 2: null }, titles: { 0: 'Two', 1: { text: 'Three', at: 2 } }, music: { volume: 0.5 } });
  assert.deepEqual(c.clips, [{ clip: 'a.mp4' }, { clip: 'b.mp4', name: 'mid', to: 2 }]);
  assert.deepEqual(c.titles.map(t => t.text), ['Two', 'Three']);
  assert.deepEqual(c.music, [{ file: 'song.mp3', volume: 0.5 }]);
  assert.deepEqual(plan.titles, [{ text: 'One' }], 'the plan that was given stays as it is');
  assert.equal(changeCut(plan, { music: null }).music, undefined);
  assert.deepEqual(changeCut(plan, { clips: { 0: 'c.mp4' } }).clips[0], { clip: 'c.mp4' });
  assert.deepEqual(changeCut(plan, {}), plan);
  refused(() => changeCut(plan, { clips: { 7: null } }), /clips 7 is not there.*0 to 2/);
  refused(() => changeCut(plan, { clips: { end: { to: 1 } } }), /no clip "end".*mid/);
});

test('what cannot be meant is refused with what would be right', () => {
  refused(() => readCut([]), /list of clips/);
  refused(() => readCut([{ clip: 'a.mp4', start: 1 }]), /clip 0 has no start: it takes .*from/);
  refused(() => readCut(['a.mp4'], { musik: 'x' }), /has no musik/);
  refused(() => readCut([{ clip: { video: null, reason: 'no picture came' } }]), /a take without a video \(no picture came\)/);
  refused(() => readCut(['a.mp4'], { join: 'wipe' }), /"crossfade"/);
  refused(() => readCut(['a.mp4'], { titles: { text: 'x', place: 'left' } }), /"lower"/);
  refused(() => readCut([{ clip: 'a.mp4', from: -1 }]), /from/);
  refused(() => lay([{ clip: 'a.mp4', from: 9 }]), /begins at 9 s, and the clip lasts 4 s/);
  refused(() => lay([{ clip: 'a.mp4', to: 5 }]), /up to 5 s, and lasts 4 s/);
  refused(() => lay([{ clip: 'a.mp4', frames: [0, 120] }]), /frame 120\), and lasts 4 s \(120 frames\)/);
  refused(() => readCut([{ clip: 'a.mp4', crop: [100, 0, 500, 500] }]), /parts of the picture from 0 to 1/); refused(() => readCut(['a.mp4'], { intended: ['night'] }), /"dark"/); refused(() => readCut([{ color: 'red', grade: { warmth: 1 } }]), /no grade/);
  refused(() => lay(['song.mp3']), /belongs in music/);
  refused(() => lay(['a.mp4'], { titles: { text: 'x', clip: 4 } }), /there is no clip 4/);
});

test('plans of the offline planners go in as they are', () => {
  const chapter = (id, frames, key) => ({ id, file: `${id}.tar`, sha256: key.repeat(64), packageKey: key.repeat(64), frames });
  const plan = reel({ GtaError: Error }).globals.reelStitch.plan({ format: 'auteur.reel-stitch/1', title: 'Night arrival', revision: 'one', rate: '24/1', transfer: 'srgb', chapters: [chapter('arrival', 48, 'a'), chapter('exit', 72, 'c')] });
  assert.ok(plan.chapters, JSON.stringify(plan).slice(0, 300));
  const c = readCut(plan, { clips: { arrival: 'a.mp4', exit: 'b.mp4' } });
  assert.deepEqual([c.fps, c.name, c.clips], [24, 'Night arrival', [{ clip: 'a.mp4', name: 'arrival', frames: [0, 47] }, { clip: 'b.mp4', name: 'exit', frames: [0, 71] }]]);
  const { programMaster } = master({ GtaError: Error }).globals, gain = programMaster.gain(programMaster.measure(wav(tone(3, 997, 0.5)).toString('base64')), { targetLufs: -23, ceilingDbtp: -2 });
  assert.equal(gain.state, 'planned', gain.reason);
  const l = lay(['a.mp4'], { loudness: gain, subtitles: { state: 'ready', artifact: { webVtt: { text: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWAIT\n' } } } });
  assert.deepEqual([l.request.gainDb, l.request.ceilingDb, l.request.loudness], [gain.gainDb, -2, undefined]);
  assert.equal(l.request.titles[0].text, 'WAIT');
});

// ---- the module, with a cutting table that only answers ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-cut-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
class GtaError extends Error {}
const clip = n => { const f = path.join(dir, n); fs.writeFileSync(f, 'clip'); return f; };
function made(change = {}) {
  const asked = [], says = [];
  const looked = r => [...new Set([0, r.frames - 1, ...r.clips.flatMap(c => [c.start - 1, c.start + c.over])])].filter(f => f >= 0).map(frame => ({ frame, right: !change.wrong?.includes(frame) }));
  const run = r => { asked.push(r); if (change.fails) return { done: Promise.reject(Error(change.fails)), stop: async () => {} }; fs.writeFileSync(r.out, 'film'); return { stop: async () => {}, done: Promise.resolve({ file: { ok: true, videoFrames: r.frames - (change.lost ?? 0), videoMs: r.frames * 1000 * r.fpsDen / r.fpsNum, hasAudio: true }, looked: looked(r), listened: r.clips.map(() => ({ lateMs: change.late ?? 1 })), lufs: -16, peakDb: -2, clipsLufs: -20, limitedDb: 0, peakMB: 200, encoder: 'test' }) }; };
  const cap = { built: () => true, stamp: () => 'now', outPath: f => path.join(dir, f), call: async () => { throw Error('no sheet here'); } };
  const look = async q => (q.cmd === 'levels' ? { parts: q.parts.map(p => ({ db: Buffer.alloc(Math.round(p.seconds * 100), 25).toString('base64'), full: 0 })) } : q.cmd === 'fonts' ? { fonts: ['Segoe UI', 'Georgia', 'Impact'] } : { files: q.files.map(file => ({ file, ok: true, ...video(4) })) });
  const s = { deadline: 1e6, images: [] }, ctx = { s, E: { bridge: { clock: () => 0 } }, GtaError, log: (...a) => says.push(a) };
  return { ...install(ctx, { cap, run, look }).into.film, asked, says };
}
test('the film is verified only when its pictures, its length and its sound are what was asked', async () => {
  const a = clip('one.mp4'), b = clip('two.mp4'), at = n => ({ out: path.join(dir, n), sheet: false });
  const good = await made().cut([a, b], at('good.mp4'));
  assert.equal(good.state, 'verified'); assert.deepEqual(good.cuts, [{ at: 4, into: 1, how: 'cut', pictureRight: true, soundLateMs: 1 }]);
  const wrong = await made({ wrong: [120] }).cut([a, b], at('wrong.mp4'));
  assert.equal(wrong.state, 'partial'); assert.match(wrong.reason, /picture at the cut at 4 s/);
  assert.match((await made({ late: 40 }).cut([a, b], at('late.mp4'))).problems.join(), /40 ms after its picture/);
  assert.match((await made({ lost: 1 }).cut([a, b], at('lost.mp4'))).problems.join(), /239 pictures and not 240/);
});
test('the plan lies beside the film and makes the next one; nothing is written over that is not its own', async () => {
  const a = clip('one.mp4'), b = clip('two.mp4'), out = path.join(dir, 'film.mp4'), m = made();
  const f = await m.cut([a, b], { out, titles: 'One', sheet: false });
  const g = await m.cut(f.path, { titles: { 0: 'Two' }, sheet: false });
  assert.equal(g.path, path.join(dir, 'film-2.mp4')); assert.equal(m.asked[1].titles[0].text, 'Two');
  assert.equal((await m.cut(g, { clips: { 1: null }, sheet: false })).path, path.join(dir, 'film-3.mp4'));
  assert.equal(JSON.parse(fs.readFileSync(f.plan, 'utf8')).clips.length, 2);
  await assert.rejects(m.cut([a, b], { out: a }), /is one of the clips/);
  await assert.rejects(m.cut([a], { out: b }), /was not made by film.cut/);
  await assert.rejects(m.cut([a, path.join(dir, 'gone.mp4')]), /a clip is not there/);
  await assert.rejects(m.cut([a], { titles: { text: 'x', font: 'Georgja' } }), /not installed. Did you mean "Georgia"/);
  await assert.rejects(made({ fails: 'the disk is full' }).cut([a], { out: path.join(dir, 'x.mp4') }), /the disk is full/);
  assert.deepEqual(fs.readdirSync(dir).filter(n => /making/.test(n)), []);
  const dry = await m.cut([a, b], { dryRun: true });
  assert.deepEqual([dry.state, dry.path, dry.seconds], ['valid', null, 8]);
});
