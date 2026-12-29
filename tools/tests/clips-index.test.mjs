// The clip catalogue: how it is read from a .zcd, kept, and searched by names and by everyday words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { pack, open, unfold, factsOf, loopsByName } from '../../mcp/knowledge/clips_format.mjs';
import { useDataFolder } from '../../mcp/knowledge/build_data.mjs';
import { askClips, getDictClips, clipsIndexSummary, dictionaryState } from '../../mcp/knowledge/clips_index.mjs';
import { readClips } from '../lib/clip-file.mjs';

const person = (clip, seconds, more) => ({ clip, seconds, kind: 'person', loops: loopsByName(clip), ...more });
const thing = (clip, seconds, moves) => ({ clip, seconds, kind: 'object', moves, loops: loopsByName(clip) });
const dicts = new Map(Object.entries({
  'ambient@scenarios@sit@chair@smoke@male_a@average@base': [person('base', 4)],
  'ambient@scenarios@sit@chair@smoke@male_a@average@stand_enter': [person('enter_front', 3.2)],
  'ambient@scenarios@sit@chair@male_a@average@base': [person('base', 4)],
  'ambient@scenarios@sit@barstool@atbar@male_a@average@base': [person('base', 4)],
  'ambient@iteminteraction@eat@bar@sit@bench': [person('bite', 2)],
  'ambient@scenarios@stand@cellphone@male_a@average@base': [person('base', 4.533), thing('base_cellphone', 4.533, 'ib_cellphone')],
  'ambient@scenarios@stand@cellphone@male_a@average@base@lod': [person('base', 4.5)],
  'gameplay@combat@longgun@hold': [person('aim', 1)],
  'gameplay@gestures@uppers@point': [person('point_left', 1.5)],
  'scripted@contact@ci_up_piano@song_01': [thing('song01_piano', 119.3, 'prop_am_piano_01a'), person('song01_pianist', 119.3), { clip: 'song01_pianist_face', seconds: 118.8, kind: 'face' }],
  'scripted@gang@greet_handshake@stand': [person('action_ped_00', 4.067), person('action_ped_01', 4.067), person('loop_ped_00', 2), { clip: 'cam', seconds: null, kind: 'camera' }],
}));
const absent = ['gameplay@vehicles@old_bus@lean', 'gameplay@vehicles@old_bus@sit'];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-clips-test-')), file = path.join(dir, 'clips-1794606036.json');
const use = doc => { fs.writeFileSync(file, JSON.stringify(doc)); useDataFolder(dir); };
const top = (q, n = 1) => askClips(q).dicts.slice(0, n).map(d => d.dict);
after(() => { useDataFolder(null); fs.rmSync(dir, { recursive: true, force: true }); });
use(pack({ build: 1794606036, dicts, absent }));

test('what is packed is read back: names, lengths and facts', () => {
  const x = open(JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.equal(x.totalDicts, dicts.size);
  assert.equal(x.totalClips, [...dicts.values()].flat().length);
  const d = getDictClips('Scripted@Gang@Greet_Handshake@Stand');
  assert.deepEqual(d.clips.find(c => c.clip === 'action_ped_00'), { clip: 'action_ped_00', duration: 4.067, kind: 'person', with: ['action_ped_01'] });
  assert.deepEqual(d.clips.find(c => c.clip === 'loop_ped_00'), { clip: 'loop_ped_00', duration: 2, loops: true, kind: 'person' });
  assert.equal(d.clips.find(c => c.clip === 'cam').duration, null);
  assert.equal(getDictClips('gameplay@gestures@uppers@point').clips[0].layer, 'upper body');
});

test('everyday words find the clip a person would mean first', () => {
  assert.deepEqual(top('sit on a chair and smoke'), ['ambient@scenarios@sit@chair@smoke@male_a@average@base']);
  assert.deepEqual(top('smoking cigarettes'), ['ambient@scenarios@sit@chair@smoke@male_a@average@base']);
  assert.deepEqual(top('hold a phone'), ['ambient@scenarios@stand@cellphone@male_a@average@base']);
  assert.deepEqual(top('sit at a bar'), ['ambient@scenarios@sit@barstool@atbar@male_a@average@base']);
  assert.deepEqual(top('eat a bar'), ['ambient@iteminteraction@eat@bar@sit@bench']);
  const piano = askClips('play the piano').dicts[0];
  assert.equal(piano.dict, 'scripted@contact@ci_up_piano@song_01');
  assert.equal(piano.clips[0].clip, 'song01_pianist', 'the person comes before the piano and the face');
  assert.equal(piano.clips.find(c => c.kind === 'object').moves, 'prop_am_piano_01a');
});

test('a name, or a piece of one, is found as it is written', () => {
  assert.equal(askClips('scripted@contact@ci_up_piano@song_01').exact, true);
  assert.deepEqual(top('ci_up_piano'), ['scripted@contact@ci_up_piano@song_01']);
  assert.deepEqual(askClips('handshake action_ped_01').dicts[0].clips.map(c => c.clip), ['action_ped_01']);
});

test('words that do not all fit give the nearest, and say what they miss', () => {
  const r = askClips('sit on a chair with a trombone');
  assert.deepEqual(r.dicts, []);
  assert.match(r.reason, /close/);
  assert.deepEqual(r.close[0].missing, ['trombone']);
  const none = askClips('trombone');
  assert.deepEqual([none.dicts.length, none.close], [0, undefined]);
});

test('a name without clips is said for what it is, with the way to ask the game', () => {
  const r = askClips(absent[1]);
  assert.deepEqual([r.dicts.length, r.named[0].state], [0, 'absent']);
  assert.match(r.reason, /named, but not in this build/);
  assert.match(r.reason, /anim\.dictionary\("gameplay@vehicles@old_bus@sit", "status"\)/);
  assert.equal(askClips('old_bus').named.length, 2);
  assert.match(askClips('never@heard@of').reason, /Ask the running game/);
  assert.equal(dictionaryState('never@heard@of'), 'unknown');
});

test('the catalogue as it was made before still answers, and does not call a name absent', () => {
  fs.writeFileSync(path.join(dir, 'dicts.json'), JSON.stringify(['a@b@wave', 'a@b@only_named']));
  use({ build: 1794606036, totalDicts: 1, totalClips: 2, dicts: { 'a@b@wave': [['wave_loop', 2.5], ['wave_end']] } });
  assert.equal(clipsIndexSummary().totalClips, 2);
  assert.deepEqual(getDictClips('a@b@wave').clips, [{ clip: 'wave_end', duration: null }, { clip: 'wave_loop', duration: 2.5, loops: true }]);
  assert.match(askClips('a@b@only_named').reason, /clips are not indexed/);
  use(pack({ build: 1794606036, dicts, absent }));
});

test('a dictionary that stands inside another is listed under its own name, where the game plays it', () => {
  const out = unfold(new Map([['mega_walk', [person('A@B@Walk/move', 2), person('a@b@run/idle', 3), person('own', 1)]], ['a@b@run', [person('idle', 3), person('go', 1)]]]));
  assert.deepEqual([...out].map(([d, c]) => [d, c.map(q => q.clip)]), [['mega_walk', ['own']], ['a@b@run', ['idle', 'go']], ['a@b@walk', ['move']]]);
  assert.equal(unfold(new Map([['m', [person('a@b/idle', 1)]]])).get('a@b')[0].loops, true);
});

test('facts come from the animation under a clip', () => {
  const rot = 0x98e1750c, bone = { thigh: 0x3314f242, spine: 0x41e5d6a1, head: 0x34c53e77 };
  const on = (name, ...bones) => ({ animations: [{ name: `pack:/${name}@0@30_0.anim`, tracks: bones.map(b => [b, rot]) }] });
  assert.deepEqual(factsOf('idle', on('biped_q5@biped', bone.thigh, bone.spine)), { kind: 'person', moves: '', layer: null, loops: true });
  assert.equal(factsOf('nod', on('biped_q5@female', bone.head)).layer, 'head');
  assert.deepEqual(factsOf('car', on('prop_q7@mesa-mesa_base_spec_preset0')), { kind: 'object', moves: 'mesa', layer: null, loops: false });
  assert.equal(factsOf('x', on('mammal_q7@crm_fox_gray_m_00')).kind, 'animal');
  assert.equal(factsOf('lucia_face', {}).kind, 'face');
  assert.deepEqual(['idle_a', 'base', 'loop', 'blend_loop', 'idle_to_walk', 'rf_base'].map(loopsByName), [true, true, true, false, false, false]);
});

// One dictionary with one clip, laid out as the game's files are.
function dictionaryFile({ clips = 1 } = {}) {
  const d = Buffer.alloc(0x400), to = (at, v) => d.writeUInt32LE(0x50000000 + v, at);
  to(0x48, 0x100); d.writeUInt32LE(1, 0x50); d.writeUInt32LE(clips, 0x58);  // one bucket
  to(0x100, 0x110); to(0x118, 0x140);                                      // entry -> clip
  d.writeUInt32LE(2, 0x160); to(0x168, 0x300); to(0x1a8, 0x200); d.writeUInt16LE(1, 0x1b0); d.writeFloatLE(2.5, 0x1b8);
  to(0x200, 0x220); d.writeUInt16LE(1, 0x208);                             // group -> its one animation, from 1 to 3.5 s
  to(0x220, 0x260); d.writeFloatLE(1, 0x248); d.writeFloatLE(3.5, 0x24c);
  d.writeUInt16LE(106, 0x284); d.writeFloatLE(3.5, 0x288); to(0x290, 0x320); to(0x2c0, 0x360); d.writeUInt16LE(1, 0x2c8);
  d.write('pack:/wave.clip\0', 0x300, 'latin1'); d.write('pack:/biped_q5@biped@0@30_0.anim\0', 0x320, 'latin1');
  d.writeUInt32LE(0x3314f242, 0x360); d.writeUInt32LE(0x98e1750c, 0x364);
  return d;
}
test('a clip dictionary file is read, and one that does not fit is refused', () => {
  const [c, ...rest] = readClips(dictionaryFile());
  assert.equal(rest.length, 0);
  assert.deepEqual([c.name, c.seconds, c.animations[0].from, c.animations[0].to, c.animations[0].frames], ['pack:/wave.clip', 2.5, 1, 3.5, 106]);
  assert.deepEqual(c.animations[0].tracks, [[0x3314f242, 0x98e1750c]]);
  assert.throws(() => readClips(dictionaryFile({ clips: 2 })), /read 1 of 2/);
  // A short name stands in the record itself, and a clip of one animation keeps its use and length there.
  const short = dictionaryFile();
  short.fill(0, 0x168, 0x178); short.write('pack:/r0.clip', 0x168, 'latin1'); short[0x177] = 0x80 | 13;
  assert.equal(readClips(short)[0].name, 'pack:/r0.clip');
  const one = dictionaryFile();
  one.writeUInt32LE(1, 0x160); one.fill(0, 0x1a8, 0x1bc); one.writeUInt32LE(0x50000260, 0x1a8); one.writeFloatLE(0.5, 0x1d0); one.writeFloatLE(3.5, 0x1d4);
  assert.deepEqual([readClips(one)[0].seconds, readClips(one)[0].animations[0].name], [3, 'pack:/biped_q5@biped@0@30_0.anim']);
});
