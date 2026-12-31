// The film as files and a timeline for other editors: that everything of the film is in it, at its place, and that a shot that
// is filmed again takes the place of the old one. The cutting table only answers here; whether the timeline looks and sounds
// like the film is seen by a reader that shares nothing with this code: tools/check/open-film.py (docs/testing.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { nameClips, openPlan, slug, writeOpen } from '../../mcp/lang/cut_open.mjs';
import { layCut, readCut } from '../../mcp/lang/cut_plan.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-open-')), at = n => path.join(dir, n);
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const n of ['a.mp4', 'b.mp4', 'c.mp4', 'song.mp3', 'line.wav']) fs.writeFileSync(at(n), n);
const video = seconds => ({ kind: 'video', seconds, width: 640, height: 360, fpsNum: 30, fpsDen: 1, hasAudio: true, audioSeconds: seconds });
const FACTS = new Map([[at('a.mp4'), video(6)], [at('b.mp4'), video(5)], [at('c.mp4'), video(3)], [at('song.mp3'), { kind: 'sound', seconds: 60 }], [at('line.wav'), { kind: 'sound', seconds: 1.234 }]]);
const CLIPS = [{ clip: at('a.mp4'), from: 0.5, to: 3, name: 'Arrival' }, { clip: at('b.mp4'), from: 2, seconds: 2, join: { crossfade: 0.5 } }, { clip: at('b.mp4'), from: 2, seconds: 1, speed: 0.5, join: { black: 0.6 } }, { color: 'white', seconds: 2 }];
const ALL = { music: at('song.mp3'), voice: { file: at('line.wav'), at: 1.01 }, titles: ['One', { text: 'Two', at: 1 }, { text: 'up', roll: true, at: 4, seconds: 1 }], subtitles: [{ at: 1, to: 2, text: 'Hello' }, { at: 2, to: 3, text: 'there' }], fadeIn: 0.5 };
const open = (clips = CLIPS, options = ALL) => { const plan = nameClips(readCut(clips, options)), laid = layCut(plan, FACTS); return { plan, laid, o: openPlan(plan, laid, FACTS, 'Night run') }; };
const kids = (o, name) => o.doc.tracks.children.find(t => t.name === name)?.children, len = x => x.source_range.duration.value, isT = x => x.OTIO_SCHEMA === 'Transition.1';

test('every track is as long as the film, and nothing of the film is missing', () => {
  const { o, laid } = open(), named = [];
  for (const t of o.doc.tracks.children) {
    assert.equal(t.children.filter(x => !isT(x)).reduce((n, x) => n + len(x), 0), laid.frames, t.name);
    for (const [i, x] of t.children.entries()) {
      // A dissolve has something to come from or go to on each side that it lies over.
      if (isT(x)) { const p = t.children[i - 1], n = t.children[i + 1]; assert.ok(!isT(p ?? {}) && !isT(n ?? {}), t.name); if (x.in_offset.value) assert.ok(len(p) >= x.in_offset.value); if (x.out_offset.value) assert.ok(len(n) >= x.out_offset.value); }
      const r = x.media_references?.DEFAULT_MEDIA; if (r) named.push(r.target_url ?? r.target_url_base);
    }
  }
  assert.deepEqual(o.doc.tracks.children.map(t => `${t.kind} ${t.name}`), ['Video Shots', 'Video Fades', 'Video Titles 1', 'Video Titles 2', 'Video Subtitles 1', 'Video Subtitles 2', 'Video Beginning and end', 'Audio Clips 1', 'Audio Clips 2', 'Audio Voice', 'Audio Music']);
  assert.ok(named.every(f => !path.isAbsolute(f) && !f.includes('..') && !JSON.stringify(o.doc).includes(dir.replace(/\\/g, '\\\\'))), 'the folder can be taken anywhere');
  assert.equal(o.heard.length, laid.request.sounds.length); assert.equal(o.titles.length, laid.request.titles.length); assert.match(o.srt, /1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n/);
});
test('a shot shows in the timeline the pictures it has in the film, with some to spare on both sides', () => {
  const { o, laid } = open(), clips = kids(o, 'Shots').filter(x => !isT(x));
  let start = 0;
  o.shots.forEach((s, i) => {
    const c = laid.request.clips[i], r = s.request.clips[0], first = clips[i].source_range.start_time.value;
    // The first picture that is seen, as a second of the clip it comes from: by way of the file, and in the film itself.
    assert.ok(Math.abs(r.from + first / 30 * c.speed - (c.from + (start - c.start) / 30 * c.speed)) < 1e-9, s.name);
    assert.ok(first + len(clips[i]) <= s.frames); start += len(clips[i]);
  });
  assert.deepEqual(o.shots.map(s => [s.head, s.frames]), [[15, 15 + 75 + 30], [30, 30 + 60 + 30], [30, 30 + 30 + 30], [30, 120]]);
  const over = kids(o, 'Shots').find(isT); assert.equal(over.in_offset.value + over.out_offset.value, 15);
  assert.equal(o.shots[0].request.sounds[0].volume, 1); assert.equal(o.shots[0].request.loudness, undefined, 'its own sound is as it was recorded');
});
test('sounds begin on whole frames, also at 29.97', () => {
  const { o } = open(CLIPS, { ...ALL, fps: 29.97 }), voice = o.heard.find(x => x.kind === 'voice'), of = n => Math.floor(n * 48000 * 1001 / 30000);
  assert.equal(of(voice.from) + voice.sound.lead, voice.sound.at); assert.ok(voice.sound.lead < 1602 && voice.sound.tail < 1602 && voice.sound.lead >= 0 && voice.sound.tail >= 0);
  assert.equal(voice.sound.lead + voice.sound.samples + voice.sound.tail, of(voice.to) - of(voice.from));
});
test('clips have names that stay: their own, or that of their file', () => {
  assert.deepEqual(open().plan.clips.map(c => c.name), ['Arrival', 'b', 'b-2', 'card']);
  assert.deepEqual(nameClips({ clips: [{ clip: 'C:/takes/beach walk/film.mp4' }, { clip: '7.mp4' }] }).clips.map(c => c.name), ['beach-walk', '7-2']);
  assert.equal(slug('../Été: 1'), 'ete-1');
});

// A cutting table that writes files of the right size and nothing in them.
function table(asked) {
  return q => {
    asked.push(q);
    if (q.cmd === 'cut') fs.writeFileSync(q.out, `film of ${q.clips[0].file}`);
    if (q.cmd === 'sounds') for (const s of q.sounds) fs.writeFileSync(s.out, Buffer.alloc(44 + (s.lead + s.samples + s.tail) * 6));
    if (q.cmd === 'titles') for (const t of q.titles) fs.writeFileSync(t.out.replace('%05d', '00000'), 'png');
    return { done: Promise.resolve({ file: { videoFrames: q.frames } }), stop: async () => {} };
  };
}
test('a shot that is filmed again is the only one made again, and lies at the same place under the same name', async () => {
  const folder = at('edit'), asked = [], run = table(asked), write = o => writeOpen(o, folder, 'Night run', { run });
  const first = await write(open().o); assert.equal(first.state, 'verified', first.problems.join()); assert.equal(first.kept.length, 0);
  const before = JSON.parse(fs.readFileSync(first.file, 'utf8'));
  asked.length = 0; assert.deepEqual((await write(open().o)).made, []); assert.equal(asked.length, 0, 'nothing new, nothing made');
  const again = await write(open([CLIPS[0], { ...CLIPS[1], clip: at('c.mp4'), from: 0.5, name: 'b' }, { ...CLIPS[2], name: 'b-2' }, CLIPS[3]]).o);
  assert.deepEqual(asked.filter(q => q.cmd === 'cut').map(q => path.basename(q.clips[0].file)), ['c.mp4']);
  assert.equal(fs.readFileSync(path.join(folder, 'shots/b.mp4'), 'utf8'), `film of ${at('c.mp4')}`);
  const place = d => d.tracks.children[0].children.filter(x => !isT(x)).map(x => [x.name, x.media_references.DEFAULT_MEDIA.target_url, len(x)]);
  assert.equal(again.file, first.file); assert.deepEqual(place(JSON.parse(fs.readFileSync(again.file, 'utf8'))), place(before));
});
test('what somebody else did in the folder stays', async () => {
  const folder = at('theirs'), run = table([]), first = await writeOpen(open().o, folder, 'x', { run });
  fs.writeFileSync(first.file, 'their own cut');
  const r = await writeOpen(open().o, folder, 'x', { run });
  assert.equal(fs.readFileSync(first.file, 'utf8'), 'their own cut'); assert.equal(path.basename(r.file), 'x-2.otio'); assert.match(r.notes[0], /changed by somebody else/);
  fs.mkdirSync(at('other')); fs.writeFileSync(at('other/letter.txt'), 'x');
  await assert.rejects(writeOpen(open().o, at('other'), 'x', { run }), /holds other files/);
});
