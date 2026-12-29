// Filming frame by frame, without the game: the planner, and film.shoot against an addon and a capture helper that only
// say what the real ones would.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bonesAbove, boneTag, doneFrames, joints, planFilm, sample } from '../../mcp/lang/film_plan.mjs';
import { install } from '../../mcp/lang/modules/film.mjs';
import { ready, search } from '../../mcp/knowledge/index.mjs';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const CAM = { pos: [0, 0, 1], target: [0, 5, 1] };

test('keys become the state of every frame', () => {
  const who = {}, p = planFilm({ seconds: 2, fps: 30, camera: [{ at: 0, ...CAM }, { at: 1, pos: [2, 0, 1], target: [0, 5, 1], ease: 'smooth' }],
    actors: [{ who, keys: [{ at: 0, pos: [0, 5, 0], heading: 350, bones: { head: [0, 0, 0] } }, { frame: 30, heading: 10, bones: { head: [20, 0, 0] } }] }], time: [{ at: 0, value: 10 }, { at: 1, value: 11 }] });
  assert.deepEqual(p.errors, []);
  assert.equal(p.count, 60);
  const mid = p.frames[15], end = p.frames[59];
  near(mid.cam.pos[0], 1);
  near(mid.cam.fov, 50);
  assert.deepEqual(mid.who[0].rot, [0, 0, 360]);  // the short way round north, not back through south
  near(mid.who[0].bones.SKEL_HEAD.rot[0], 10);
  near(mid.time, 10.5);
  assert.deepEqual(end.cam.pos, [2, 0, 1]);  // after the last key it stays
  near(p.frames[0].cam.rot[2], 0);
});

test('ease, cut and spline are those of the timeline', () => {
  const keys = [{ at: 0, v: 0 }, { at: 1, v: 10, ease: 'in' }, { at: 2, v: 50, cut: true }, { at: 3, v: 60 }];
  near(sample(keys, 0.5), 2.5);
  near(sample(keys, 1.99), 10);
  near(sample(keys, 2), 50);
  near(sample(keys, 2.5, { spline: true }), 55);  // no tangent from the other side of the cut
  near(sample([{ at: 0, v: 0 }, { at: 1, v: 1 }, { at: 2, v: 2 }], 1.5, { spline: true }), 1.5, 0.07);
});

test('each gives the same frames as keys that say the same', () => {
  const who = {}, a = planFilm({ frames: 5, fps: 10, each: ({ frame }) => ({ camera: CAM, actors: [{ who, pos: [frame, 0, 0] }] }) });
  const b = planFilm({ frames: 5, fps: 10, camera: CAM, actors: [{ who, keys: [{ frame: 0, pos: [0, 0, 0] }, { frame: 4, pos: [4, 0, 0] }] }] });
  assert.deepEqual(a.errors.concat(b.errors), []);
  assert.equal(a.hash, b.hash);
  const list = planFilm({ fps: 10, each: [{ camera: CAM }, {}, { camera: { fov: 30 } }] });
  assert.equal(list.count, 3);
  assert.equal(list.frames[2].cam.fov, 30);
  assert.deepEqual(list.frames[2].cam.pos, [0, 0, 1]);  // what a frame does not say is as it was
});

test('what is wrong with a shot is said by its place', () => {
  const who = {}, bad = (shot, re) => { const p = planFilm(shot); assert.equal(p.ok, false); assert.match(p.errors[0], re); };
  bad({ camera: CAM }, /length: frames/);
  bad({ frames: 3, camera: CAM, speed: 2 }, /not speed/);
  bad({ frames: 3, camera: { pos: [0, 0, NaN], target: [0, 1, 0] } }, /camera\[0\]: pos/);
  bad({ frames: 3, camera: { pos: [0, 0, 0], target: [0, 0, 0] } }, /in its own target/);
  bad({ frames: 3, camera: { ...CAM, fov: 5 } }, /fov is 10 to 130/);
  bad({ frames: 3, camera: [{ at: 0, ...CAM }, { at: 0, ...CAM }] }, /go on in time/);
  bad({ frames: 3, camera: [{ at: 0, ...CAM }, { at: 9, ...CAM }] }, /after the last frame/);
  bad({ frames: 3, camera: CAM, actors: [{ who, keys: [{ at: 0, bones: { tail: [0, 0, 0] } }] }] }, /no bone "tail"/);
  bad({ frames: 3, camera: CAM, actors: [{ who, bones: { head: { scale: 9 } } }] }, /scale is 0.1 to 4/);
  bad({ frames: 3, camera: CAM, actors: [{ who }] }, /has a pos|keys/);
  bad({ frames: 3, camera: CAM, values: [{ call: ['SET_X', 1], restore: 0, value: 1 }] }, /"\$value" once/);
  bad({ frames: 3, each: ({ frame }) => ({ camera: CAM, actors: frame ? [{ who, pos: [0, 0, 0] }] : [] }) }, /from frame 0 on/);
  bad({ frames: 3, each: async () => ({}) }, /answers at once/);
  bad({ frames: 3 }, /no pos/);
  assert.ok(planFilm({ frames: 3 }, { view: { pos: [0, 0, 0], rot: [0, 0, 0], fov: 40 } }).ok);
  assert.match(planFilm({ frames: 3, camera: CAM, cues: [{ at: 0, call: ['PLAY'] }] }).warnings[0], /world: "runs"/);
});

test('a bone is held against the nearest one above it that the body has', () => {
  assert.equal(boneTag('SKEL_HEAD'), 21030);
  assert.equal(bonesAbove('SKEL_L_HAND')[0], 'SKEL_L_FOREARM');
  assert.deepEqual(joints(['SKEL_HEAD', 'SKEL_L_FOREARM', 'MH_JAW'], { SKEL_HEAD: 9, SKEL_NECK1: 8, SKEL_L_FOREARM: 5, SKEL_L_UPPERARM: 4, MH_JAW: 7 }),
    [{ bone: 'SKEL_HEAD', above: 'SKEL_NECK1' }, { bone: 'SKEL_L_FOREARM', above: 'SKEL_L_UPPERARM' }]);
});

test('the last line of a frame counts, and one that was cut off does not', () => {
  const d = doneFrames('{"frame":0,"saved":false}\n{"frame":0,"saved":true}\n{"frame":1,"sa');
  assert.deepEqual([...d], [[0, { frame: 0, saved: true }]]);
});

// An addon that confirms all but the frames in `off`, and a helper that writes a file for every frame it is told of.
function stand({ off = [], endAfter = Infinity, dir }) {
  const sent = [], log = [];
  let frames = [], helperDir;
  class Entity {}
  class Ped extends Entity {}
  const req = async (op, p) => {
    sent.push([op, p]);
    if (op === 'film.start') { frames = []; return { ok: true, state: 'dispatched', value: { film: 7 } }; }
    if (op === 'film.add') { frames.push(...p.frames); return { ok: true, state: 'dispatched', value: {} }; }
    if (op !== 'film.status') return { ok: true, state: 'dispatched', value: {} };
    const did = frames.slice(0, endAfter), rows = did.slice(p.since).map(f => ({ frame: f.n, confirmed: !off.includes(f.n), offMm: 0.1, offDeg: 0.02, ticks: 1, ...(off.includes(f.n) ? { why: 'the camera is 2 m off' } : {}) }));
    if (!p.since) for (const f of did) if (!f.skip) {
      const file = String(f.n).padStart(5, '0') + '.jpg';
      fs.writeFileSync(path.join(helperDir, file), 'x');
      fs.appendFileSync(path.join(helperDir, 'frames.jsonl'), JSON.stringify({ frame: f.n, saved: true, confirmed: !off.includes(f.n), steady: true, file, width: 64, height: 36 }) + '\n');
    }
    return { ok: true, state: 'verified', value: { film: 7, state: did.length < frames.length ? 'stopped' : 'finished', reason: did.length < frames.length ? 'it was stopped' : '', total: frames.length, done: did.length, confirmed: 0, again: 0, ms: 100, gameFrameMs: 16, frames: rows, next: did.length, cues: [], notRestored: [] } };
  };
  const cap = { built: () => true, stamp: () => 'now', outPath: n => path.join(dir, n),
    call: async (cmd, p) => { if (cmd === 'filmStart') { helperDir = p.dir; return { film: 1 }; } if (cmd === 'filmVideo') { log.push(p); return { path: p.out }; } if (cmd === 'filmStop') return { film: 1, meanSettle: 2, measured: { settle: 3 } }; return {}; } };
  const s = { h: { pid: 1 }, images: [], deadline: 1e6 };
  const { globals } = install({ s, E: { natives: {}, bridge: { clock: () => 0, request: async () => {} } }, req, GtaError: Error, Ped, Entity, handleOf: async () => '0x1:0x2', sleep: async () => {}, log: t => log.push(t), globals: {} }, cap);
  return { film: globals.film, sent, log };
}
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'film-'));

test('every frame is accounted for, and one that was not confirmed is never told as filmed right', async () => {
  const dir = temp();
  try {
    const good = await stand({ dir }).film.shoot({ frames: 4, camera: CAM, out: path.join(dir, 'a') });
    assert.equal(good.state, 'verified');
    assert.equal(good.confirmed, 4);
    assert.ok(good.video.endsWith('film.mp4'));
    const poor = await stand({ dir, off: [2] }).film.shoot({ frames: 4, camera: CAM, out: path.join(dir, 'b') });
    assert.equal(poor.state, 'partial');
    assert.deepEqual(poor.problems, [{ frame: 2, why: 'the camera is 2 m off' }]);
    assert.equal(JSON.parse(fs.readFileSync(poor.report, 'utf8')).all[2].confirmed, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a take that was cut off goes on with what is missing, and only with the same shot', async () => {
  const dir = temp(), out = path.join(dir, 'a'), shot = { frames: 6, camera: CAM, out };
  try {
    const cut = await stand({ dir, endAfter: 4 }).film.shoot(shot);
    assert.equal(cut.state, 'partial');
    assert.match(cut.goOn, /resume: true/);
    assert.equal(cut.video, null);
    await assert.rejects(stand({ dir }).film.shoot(shot), /has a take already/);
    await assert.rejects(stand({ dir }).film.shoot({ ...shot, frames: 7, resume: true }), /another shot/);
    const on = stand({ dir }), r = await on.film.shoot({ ...shot, resume: true });
    // The first one is stood at again, without a picture: the camera gets used to its light there.
    assert.deepEqual(on.sent.find(([op]) => op === 'film.add')[1].frames.map(f => [f.n, !!f.skip]), [[0, true], [4, false], [5, false]]);
    assert.equal(r.state, 'verified');
    assert.equal(r.filmed, 2);
    const again = stand({ dir }), whole = await again.film.shoot({ ...shot, resume: true });
    assert.equal(whole.state, 'verified');
    assert.ok(!again.sent.some(([op]) => op === 'film.start'));  // nothing is missing: the game is left alone
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('where the world runs, the frames before the missing ones are played again without pictures', async () => {
  const dir = temp(), shot = { frames: 5, camera: CAM, world: 'runs', out: path.join(dir, 'a') };
  try {
    await stand({ dir, endAfter: 3 }).film.shoot(shot);
    const on = stand({ dir });
    await on.film.shoot({ ...shot, resume: true });
    assert.deepEqual(on.sent.find(([op]) => op === 'film.add')[1].frames.map(f => !!f.skip), [true, true, true, false, false]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a dry run sends nothing to the game', async () => {
  const a = stand({ dir: '.' }), r = await a.film.shoot({ frames: 90, camera: CAM, dryRun: true });
  assert.equal(r.state, 'valid');
  assert.ok(r.estimateS > 0);
  assert.equal((await a.film.shoot({ frames: 90, camera: { pos: 1 }, dryRun: true })).state, 'invalid');
  assert.equal(a.sent.length, 0);
});

test('the words an agent would use find it', async () => {
  await ready();
  for (const goal of ['film frame by frame', 'stop motion', 'render an animation', 'exact frames', 'bone animation to video', 'turn a bone animation into a video', 'film a person moving their arms frame by frame'])
    assert.equal(search(goal, { kinds: 'api', limit: 3, relax: true })[0]?.name, 'film.shoot', goal);
});
