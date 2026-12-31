// One description of a shot for every way to film it: read, planned and judged without the game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fingerprints, planFilm, stretches } from '../../mcp/lang/film_plan.mjs';
import { apart, chooseWay, compileShot, judge, onScreen, pickGesture, readShot } from '../../mcp/lang/shot_plan.mjs';
import { install } from '../../mcp/lang/modules/film.mjs';
import { readFilm } from '../../mcp/lang/shot_film.mjs';
import { changeCut, readCut } from '../../mcp/lang/cut_plan.mjs';

const clerk = { handle: '1:1' }, car = { handle: '2:1' }, driver = { handle: '3:1' };
const CAM = { pos: [0, -5, 1], target: [0, 0, 1] };
const look = shot => ({
  mouth: 'mouth', people: new Set([0]), inside: new Map(), weather: new Map(shot.weather.map(w => [w, { joaat: w.value }])), at: new Map(shot.actors.map(a => [a.index, a.start?.pos ?? [0, 0, 0]])),
  clips: new Map(shot.actions.filter(a => a.verb === 'gesture').map(a => [a, { dict: 'g', clip: 'wave', duration: 2 }])),
  voices: new Map(shot.actions.filter(a => a.verb === 'say').map(a => [a, { file: 'x.wav', seconds: 3 }])),
  drivers: new Map(shot.actions.filter(a => ['drive', 'lights'].includes(a.verb)).map(a => [a, { ped: driver, car, pos: [0, 0, 0], heading: 270 }])),
  points: new Map(shot.actions.filter(a => a.verb === 'walk').map(a => [a, a.walk])),
});
const compiled = desc => { const shot = readShot(desc), c = compileShot(shot, look(shot)), plan = planFilm(c.film); assert.deepEqual(plan.errors, []); return { ...c, shot, plan }; };
const SCENE = (change = {}) => ({ seconds: 6, camera: [{ at: 0, ...CAM }, { at: 5, pos: [1, -5, 1], target: { entity: clerk, bone: 'head' } }],
  actors: [{ who: clerk, name: 'clerk', start: { pos: [0, 0, 0] }, do: [{ at: 0.5, walk: [3, 0, 0], by: 4 }, { at: change.wave ?? 2, gesture: 'wave' }, { at: 2.5, say: 'Hello.' }] },
    { who: car, name: 'car', do: [{ at: 1, drive: [30, 0, 0], speedKmh: 36, rolling: true }] }], time: [{ at: 0, value: 17 }, { at: 5, value: 18 }], ...change.shot });

test('what is wrong with a description is said by its place', () => {
  const bad = (shot, re) => assert.throws(() => readShot({ seconds: 3, ...shot }), re);
  const does = (...d) => ({ actors: [{ who: clerk, do: d }] });
  bad({ actor: [] }, /takes .*actors.* not actor/);
  bad(does({ at: 1, jump: true }), /what they do: walk \(to a point/);
  bad(does({ at: 1, walk: [0, 0, 0], say: 'x' }), /one thing at a time/);
  bad(does({ at: 2, stop: true }, { at: 1, stop: true }), /goes on in time/);
  bad(does({ at: 3, stop: true }), /not in a shot of 3 s/);
  bad(does({ at: 1, walk: [0, 0, 0], by: 1 }), /by is the second/);
  bad(does({ at: 1, walk: [0, 0, 0], speed: 2 }), /not speed/);
  bad({ world: 'held', ...does({ at: 1, stop: true }) }, /leave world out/);
  bad({ actors: [{ who: clerk, keys: [{ at: 0, pos: [0, 0, 0] }], do: [{ at: 1, walk: [1, 0, 0] }] }] }, /one or the other/);
});

test('every event has its frame, a sound is only live, and the lips go on with the sentence', () => {
  const { plan, back, hold, events, arrivals, watch } = compiled(SCENE()), at = name => plan.cues.filter(c => c.name === name).map(c => c.frame);
  assert.deepEqual([at('clerk: walk'), at('car: drive'), at('clerk: gesture'), at('clerk: say')], [[15], [30], [60], [75]]);
  assert.equal(plan.cues.find(c => c.name === 'clerk: say').liveOnly, true);
  assert.deepEqual(at('clerk: lips'), [75, 156]);
  assert.deepEqual(at('clerk: lips close'), [165]);
  // Held at their marks until their own first step.
  assert.deepEqual(plan.cues.filter(c => /off the mark/.test(c.name)).map(c => [c.frame, c.calls[0][1]]), [[15, clerk], [30, car]]);
  assert.deepEqual(hold, [clerk, car]);
  assert.deepEqual(back, [clerk, car]);
  assert.deepEqual(watch, [clerk, car]);
  assert.deepEqual(events.map(e => e.at), [0.5, 1, 2, 2.5]);
  assert.equal(arrivals[0].by, 4);
  assert.equal(plan.world, 'runs');
});

test('what the distances do not allow is said before', () => {
  assert.match(compiled({ seconds: 4, camera: CAM, actors: [{ who: clerk, name: 'clerk', start: { pos: [0, 0, 0] }, do: [{ at: 0, walk: [20, 0, 0], by: 3 }] }] }).warnings[0], /more than they can walk/);
  assert.match(compiled({ seconds: 4, camera: CAM, actors: [{ who: clerk, do: [{ at: 3, say: 'Too long.' }] }] }).warnings[0], /in the middle of it/);
});

test('which way fits, and why', () => {
  const way = (shot, about) => chooseWay(readShot({ seconds: 2, camera: CAM, ...shot }), about).way, walks = { actors: [{ who: clerk, do: [{ at: 0, walk: [1, 0, 0] }] }] };
  assert.equal(way({}), 'exact');
  assert.equal(way(walks), 'live');
  assert.equal(way(walks, { gameFps: 22 }), 'exact');
  assert.equal(way(walks, { final: true }), 'exact');
  assert.equal(way({ actors: [{ who: clerk, bones: { head: [0, 0, 0] } }] }, { hasSound: true }), 'exact');
  assert.equal(way({}, { simulator: true }), 'rehearse');
});

test('a mark for every frame tells which ones a change touches', () => {
  const marks = d => { const c = compiled(d); return fingerprints(c.plan, { start: [0] }); }, a = marks(SCENE());
  const differ = b => stretches(a.map((m, i) => i).filter(i => a[i] !== b[i]));
  assert.equal(new Set(a).size, a.length);
  assert.deepEqual(differ(marks(SCENE())), []);
  // A gesture later: everything from where it was on.
  assert.deepEqual(differ(marks(SCENE({ wave: 2.2 }))), [[60, 179]]);
  // Another end of the camera's way: only the frames on it, and the people go on as they did.
  const { shot } = { shot: { camera: [{ at: 0, ...CAM }, { at: 2, ...CAM }, { at: 5, pos: [1, -5, 1], target: [0, 0, 1] }] } }, other = { camera: [{ at: 0, ...CAM }, { at: 2, ...CAM }, { at: 5, pos: [2, -5, 1], target: [0, 0, 1] }] };
  const p = marks(SCENE({ shot })), q = marks(SCENE({ shot: other }));
  assert.deepEqual(stretches(p.map((m, i) => i).filter(i => p[i] !== q[i])), [[61, 179]]);
});

test('a description from a script, whose plain objects are of another realm, is read the same', () => {
  const target = vm.runInNewContext('({ entity: who, bone: "head", offset: [0, 0, 1] })', { who: clerk }), p = planFilm({ frames: 2, camera: { pos: [0, -5, 1], target } });
  assert.deepEqual(p.errors, []);
  assert.deepEqual([p.who, p.anchors, p.frames[0].cam.aim], [[clerk], [{ who: 0, bone: 'head' }], [0, 0, 1]]);
});

test('a point is where the camera sees it', () => {
  const cam = [0, 0, 0, 0, 0, 0, 60], near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`));
  near(onScreen(cam, [0, 5, 0]), [0.5, 0.5]);
  near(onScreen(cam, [0, 5, 5 * Math.tan(Math.PI / 6)]), [0.5, 0]);  // the lens is given from top to bottom
  near(onScreen(cam, [5 * Math.tan(Math.PI / 6) * 16 / 9, 5, 0]), [1, 0.5]);
  assert.equal(onScreen(cam, [0, -5, 0]), null);
  near(onScreen([0, 0, 0, 0, 0, 90, 60], [-5, 0, 0]), [0.5, 0.5]);  // a yaw of 90 looks west
});

test('the frames say who left the picture, who was hidden, who came late and what failed', () => {
  const fps = 10, rows = Array.from({ length: 40 }, (_, n) => ({ frame: n, at: n / fps, confirmed: true, cam: [0, -10, 0, 0, 0, 0, 40], where: [[n < 20 || n >= 30 ? 0 : 50, 0, 0, 0], [n / 10, 0, 0, 0]], ...(n % 2 ? {} : { seen: [[0, true, ''], [1, n < 10 || n > 20, 'a wall']] }), ...(n > 34 ? { through: 'a wall' } : {}) }));
  const v = judge({ rows, fps, seconds: 4, watch: [0, 1], names: ['clerk', 'guest'], events: [{ at: 2.2, name: 'clerk: gesture', what: 'gesture', index: 0 }], arrivals: [{ who: 1, name: 'guest: walk', at: 0, by: 2, to: [3, 0, 0], withinM: 0.5 }], cues: [{ cue: 'x', at: 1, state: 'failed', reason: 'no' }], missed: 0 });
  assert.deepEqual(v.problems, ['guest stands behind a wall from 1 to 2.1 s: the camera does not see them', 'x (1 s) did not happen: no', 'clerk is out of the picture from 2 to 3 s', 'guest: walk arrives at 2.5 s, 0.5 s late', 'clerk: gesture (2.2 s) happens out of the picture', 'the camera goes through a wall at 3.5 s']);
  assert.equal(v.visible[0].inPictureS, 3);
  const moved = rows.map(r => ({ ...r, where: [r.where[0], [r.where[1][0] + 0.2, 0, 0, 0]] }));
  assert.equal(apart(rows, moved, ['clerk', 'guest']).who.guest.worstM, 0.2);
  assert.equal(apart(rows, moved, ['clerk', 'guest']).camera.worstM, 0);
});

test('words find a gesture of the game', () => {
  const dicts = [{ dict: 'male', clips: ['neutr_wave_frontmid_r_001', 'neg_wave_frontmid_r_001', 'neutr_punct_frontmid_lr_001', 'pos_punct_frontmid_r_001', 'neutr_shrug_lr_001'].map(clip => ({ clip, duration: 2 })) }, { dict: 'dj', clips: [{ clip: 'dj_pos_nod_001', duration: 1 }] }];
  const g = w => pickGesture(w, dicts)?.clip;
  assert.equal(g('wave hello'), 'neutr_wave_frontmid_r_001');
  assert.equal(g('shrug'), 'neutr_shrug_lr_001');
  assert.equal(g('explain, happy'), 'pos_punct_frontmid_r_001');
  assert.equal(g('nod'), 'dj_pos_nod_001');
  assert.equal(g('somersault'), undefined);
});

// An addon that plays every frame as asked (missed: how many it was too slow for), and a helper that writes what it is told of.
function stand(dir, { missed = 0, noClip = false } = {}) {
  const sent = [], made = [];
  let start = null, frames = [], gone = false, helperDir;
  class Entity { constructor(handle) { this.handle = handle; } async freeze() {} async setPos(p) { sent.push(['setPos', p]); } async setHeading() {} async pos() { return [0, 0, 0]; } }
  class Ped extends Entity {} class Vehicle extends Entity {}
  const good = value => ({ ok: true, state: 'verified', value });
  const req = async (op, p) => {
    sent.push([op, p]);
    if (op === 'film.start') { start = p; frames = []; gone = false; return good({ film: 7 }); }
    if (op === 'film.add') { frames.push(...p.frames); return good({}); }
    if (op === 'film.go') { gone = true; return good({ nowClockMs: 5000 }); }
    if (op !== 'film.status') return good({});
    if (start.live && !gone) return good({ film: 7, state: 'ready', gameFrameMs: 16, frames: [], done: 0, next: 0, cues: [] });
    const cues = frames.flatMap(f => (f.cue ?? []).map(i => ({ frame: f.n, cue: start.cues[i].name, at: f.n / start.fps, state: 'verified', reason: start.cues[i].liveOnly && !start.live ? 'left out' : '' })));
    if (!start.live && !p.since) for (const f of frames) { const file = String(f.n).padStart(5, '0') + '.jpg'; fs.writeFileSync(path.join(helperDir, file), 'x'); fs.appendFileSync(path.join(helperDir, 'frames.jsonl'), JSON.stringify({ frame: f.n, saved: true, confirmed: true, steady: true, file }) + '\n'); }
    return good({ film: 7, state: 'finished', total: frames.length, done: frames.length, next: frames.length, ms: 100, again: 0, gameFrameMs: 16, missed: start.live ? missed : 0, notRestored: [], cues,
      frames: frames.slice(p.since).map(f => ({ frame: f.n, at: f.n / start.fps, confirmed: true, cam: f.cam, where: start.who.map(() => [0, 0, 1, 0]), seen: [] })) });
  };
  const cap = { built: () => true, stamp: () => 'now', outPath: n => path.join(dir, n), call: async (cmd, p) => { if (cmd === 'filmStart') { helperDir = p.dir; return { film: 1 }; } if (cmd === 'filmVideo') { made.push(p); return { path: p.out }; } return {}; } };
  const capture = { start: async p => { sent.push(['capture.start', p]); if (noClip) throw new Error('no recording'); return { clip: 1, path: p.out, startClockMs: 5600 }; }, stop: async () => ({ path: path.join('live', 'film.mp4'), sound: { present: true }, frames: {} }) };
  const shared = { capture, world: {}, anim: {} };
  const { globals } = install({ s: { h: { pid: 1 }, images: [], deadline: 1e6 }, E: { natives: {}, bridge: { clock: () => 0, request: async (op, p) => { sent.push([op, p]); return op === 'film.stop' ? { ok: true, value: { state: 'restoring' } } : { ok: true, value: { state: sent.filter(q => q[0] === 'film.status').length > 3 ? 'stopped' : 'restoring' } }; } } }, req, calls: async () => [], call1: async () => 1, GtaError: Error, Ped, Vehicle, Entity, handleOf: async e => e.handle, sleep: async () => {}, log: () => {}, globals: shared }, cap);
  shared.film = globals.film;
  return { shared, film: globals.film, Ped, sent, made, crate: new Entity('5:1') };
}
const within = async f => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-')); try { await f(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const song = crate => ({ seconds: 1, fps: 10, camera: { pos: [0, -5, 1], target: { entity: crate } }, actors: [{ who: crate, name: 'crate', keys: [{ at: 0, pos: [0, 0, 1] }] }], sound: [{ at: 0.5, file: 'bell.wav' }] });

test('one description goes to a rehearsal, live and exact, and exact has the sound of a live take under it', () => within(async dir => {
  const on = stand(dir), shot = song(on.crate), same = JSON.stringify(shot);
  const live = await on.film.take(shot, { out: path.join(dir, 'a') }), first = on.sent.findIndex(([op]) => op === 'capture.start');
  assert.deepEqual([live.way, live.state, live.confirmed, live.events[0].happenedAt], ['live', 'verified', 10, 0.5]);
  assert.ok(on.sent.findIndex(([op]) => op === 'film.go') > first);  // the recording is on its way before the shot begins
  assert.equal(on.sent[first][1].count, 10);
  const exact = await on.film.take(shot, { final: true, out: path.join(dir, 'b') });
  assert.deepEqual([exact.way, exact.state, exact.confirmed], ['exact', 'verified', 10]);
  assert.match(on.made[0].sound, /film\.mp4$/);
  assert.equal(exact.apart.camera.worstM, 0);
  assert.equal(JSON.stringify(shot), same);
  const marks = f => JSON.parse(fs.readFileSync(f, 'utf8')).marks;
  assert.deepEqual(marks(live.report), marks(exact.report));  // the same frames, whichever way they were filmed
  assert.deepEqual((await on.film.changed(exact, { ...shot, camera: [{ at: 0, ...shot.camera }, { at: 0.5, ...shot.camera }, { at: 0.9, pos: [1, -5, 1], target: { entity: on.crate } }] })).changed, [[6, 9]]);
  await assert.rejects(on.film.take(shot, { out: path.join(dir, 'b') }), /has a take already/);
  await assert.rejects(on.film.take(shot, { seconds: 3 }), /the shot itself is the first argument/);
}));

test('a game too slow for live is filmed frame by frame too, unless live was asked for', () => within(async dir => {
  const on = stand(dir, { missed: 5 }), shot = song(on.crate), r = await on.film.take(shot, { out: path.join(dir, 'a') });
  assert.equal(r.way, 'exact');
  assert.match(r.why, /slower than the film/);
  const asked = await on.film.take(shot, { way: 'live', out: path.join(dir, 'b') });
  assert.equal(asked.way, 'live');
  assert.match(asked.problems.join(), /slower than the film/);
}));

test('a live take whose recording does not begin is stopped, and the scene is back before anything else is asked', () => within(async dir => {
  const on = stand(dir, { noClip: true });
  await assert.rejects(on.film.take(song(on.crate), { way: 'live', out: path.join(dir, 'a') }), /no recording/);
  const ops = on.sent.map(([op]) => op), at = ops.indexOf('film.stop');
  assert.ok(at > ops.indexOf('capture.start'));
  assert.ok(!ops.includes('film.go'));
  assert.ok(ops.slice(at).filter(op => op === 'film.status').length >= 2, ops.join());
}));

test('a car goes straight to what lies ahead of it, by the road to anything else, and as fast as by asks', () => {
  const drives = (...todo) => compiled({ seconds: 8, camera: CAM, actors: [{ who: car, name: 'car', do: todo }] }).film.cues.filter(c => /: drive$/.test(c.name)).map(c => c.calls.find(q => /^TASK_/.test(q[0])));
  const [first] = drives({ at: 1, drive: [30, 0, 0], by: 4 });
  assert.equal(first[0], 'TASK_VEHICLE_DRIVE_STRAIGHT_TO_POINT');
  assert.ok(Math.abs(first[4] - 10) < 0.01, '30 m in 3 s');
  assert.equal(drives({ at: 1, drive: [-30, 0, 0] })[0][0], 'TASK_VEHICLE_DRIVE_TO_COORD', 'behind it');
  assert.equal(drives({ at: 1, drive: [400, 0, 0] })[0][0], 'TASK_VEHICLE_DRIVE_TO_COORD', 'far away');
  assert.equal(drives({ at: 1, drive: [30, 0, 0], route: 'road' })[0][0], 'TASK_VEHICLE_DRIVE_TO_COORD', 'asked for');
  assert.deepEqual(drives({ at: 1, drive: [30, 0, 0] }, { at: 4, drive: [60, 5, 0] }).map(q => q[0]), ['TASK_VEHICLE_DRIVE_STRAIGHT_TO_POINT', 'TASK_VEHICLE_DRIVE_STRAIGHT_TO_POINT'], 'on from where the first one ended');
  assert.throws(() => drives({ at: 1, drive: [30, 0, 0], route: 'fast' }), /route/);
});

test('a car that is held is let go when its driver is the one who drives, and one that never sets off is told', () => {
  // The car is another object each time it is looked up in the game: only its handle is the same.
  const shot = readShot({ seconds: 8, camera: CAM, actors: [{ who: driver, name: 'driver', do: [{ at: 1, drive: [30, 0, 0] }] }, { who: car, name: 'car', start: { pos: [0, 0, 0] } }] });
  const found = look(shot); found.inside.set(0, { handle: car.handle }); found.drivers.set(shot.actions[0], { ped: driver, car: { handle: car.handle }, pos: [0, 0, 0], heading: 270 });
  const c = compileShot(shot, found);
  assert.equal(c.hold.length, 1);
  assert.equal(c.film.cues.filter(q => q.name === 'driver: off the mark').length, 1);
  const told = go => judge({ fps: 10, seconds: 8, watch: [0], names: ['car'], heights: [0.4], events: [], arrivals: [{ who: 0, name: 'driver: drive', at: 1, to: [30, 0, 0], withinM: 7 }],
    rows: Array.from({ length: 80 }, (_, i) => ({ frame: i, at: i / 10, confirmed: true, cam: [15, -40, 5, 0, 0, 0, 60], where: [[go * i / 10, 0, 0, 0]], seen: [] })) }).problems.join();
  assert.match(told(0), /does not get under way/);
  assert.doesNotMatch(told(2), /under way/);
});

test('a film of several shots: each has what it needs, and a mistake is told by its shot before anything is filmed', () => within(async dir => {
  const all = { fps: 10, time: 18, music: 'song.mp3', actors: [{ who: clerk, name: 'clerk', start: { pos: [0, 0, 0] } }, { who: car, name: 'car' }] }, one = { seconds: 2, camera: CAM };
  const f = readFilm({ ...all, shots: [{ ...one, name: 'walk', actors: [{ name: 'clerk', do: [{ at: 0, walk: [3, 0, 0] }] }], join: 'crossfade' }, { ...one, time: 9, frames: 5 }, { color: 'black', seconds: 1, title: 'The end' }] });
  assert.deepEqual(f.shots.map(x => x.name), ['walk', 'shot 2', 'shot 3']);
  assert.deepEqual(f.shots[0].shot.actors, [{ who: clerk, start: { pos: [0, 0, 0] }, name: 'clerk', do: [{ at: 0, walk: [3, 0, 0] }] }]);
  assert.deepEqual([f.shots[0].shot.time, f.shots[1].shot.time, f.shots[1].shot.seconds, f.shots[1].shot.actors.length], [18, 9, undefined, 1]);
  assert.deepEqual([f.shots[0].cut, f.shots[2].shot, f.whole], [{ join: 'crossfade', name: 'walk' }, undefined, { music: 'song.mp3' }]);
  const told = shots => { try { readFilm({ ...all, shots }); return 'nothing'; } catch (e) { return e.message; } };
  assert.match(told([{ ...one, actors: [{ name: 'guard' }] }]), /"guard" is nobody of the film's actors \(clerk, car\)/);
  assert.match(told([{ ...one, name: 'a' }, { ...one, name: 'a' }]), /two shots are called "a"/);
  assert.match(told([{ ...one, join: 'swirl' }]), /crossfade/);
  const on = stand(dir), s = song(on.crate);
  await assert.rejects(on.film.take({ shots: [s, { ...s, seconds: 1, sound: undefined, actors: [{ who: on.crate, do: [{ at: 3, stop: true }] }] }] }, { out: path.join(dir, 'x') }), /shots\[1\] \(shot 2\).*3 s is not in a shot of 1 s/);
  assert.equal(on.sent.length, 0);
}));

test('a film of several shots is filmed and cut, and only a shot that changed is filmed again and takes its old place', () => within(async dir => {
  const on = stand(dir), s = song(on.crate), cuts = [];
  // film.cut with its real plan and no picture.
  on.film.cut = async (from, o) => { const { out, sheet, attach, ...rest } = o, had = typeof from === 'string' ? JSON.parse(fs.readFileSync(from.replace('.mp4', '.cut.json'), 'utf8')) : null, plan = had ? changeCut(had, rest) : readCut(from, rest); cuts.push({ had: !!had, rest, plan }); fs.writeFileSync(out, 'x'); fs.writeFileSync(out.replace('.mp4', '.cut.json'), JSON.stringify(plan)); return { state: 'verified', path: out, problems: [] }; };
  const live = () => on.sent.filter(([op]) => op === 'capture.start').length, out = path.join(dir, 'f');
  const desc = { fps: 10, timeline: true, shots: [{ ...s, name: 'one' }, { ...s, name: 'two', join: 'crossfade' }, { color: 'black', seconds: 1 }] };
  const f = await on.film.take(desc, { out });
  assert.equal(f.way, 'live');  // every answer of film.take has one
  assert.deepEqual([f.state, f.path, live(), f.shots.map(x => x.name)], ['verified', path.join(out, 'film.mp4'), 2, ['one', 'two', 'shot 3']]);
  const next = JSON.parse(JSON.stringify(desc)); next.shots.forEach((x, i) => { if (x.actors) { x.actors[0].who = on.crate; x.camera.target.entity = on.crate; } }); next.shots[1].camera.fov = 30; next.shots[1].join = 'cut';
  assert.deepEqual(await on.film.changed(f, next), { again: ['two'], same: ['one'] });
  const g = await on.film.take(next, { from: f });
  assert.deepEqual([g.path, live(), g.shots.map(x => !!x.kept)], [path.join(out, 'film-2.mp4'), 3, [true, false, false]]);
  assert.deepEqual([cuts[1].had, Object.keys(cuts[1].rest), Object.keys(cuts[1].rest.clips)], [true, ['clips'], ['two']]);  // the plan, and with it the folder of the timeline, stays
  assert.deepEqual([cuts[1].plan.clips.map(c => c.name), cuts[1].plan.clips[1].clip === g.shots[1].video, cuts[1].plan.clips[0].clip === f.shots[0].video], [['one', 'two', 'shot 3'], true, true]);
  const h = await on.film.take(next, { from: g.path, again: 'one' });
  assert.deepEqual([live(), h.shots.map(x => !!x.kept)], [4, [false, true, false]]);
  // Another day: somebody else plays the crate, and only what is changed is filmed.
  const other = Object.assign(Object.create(Object.getPrototypeOf(on.crate)), { handle: '9:9' }); on.shared.entity = async () => null;
  await assert.rejects(on.film.shotOf(h), /crate is not in the game any more.*film\.shotOf\(take, \{ crate: entity \}\)/);
  await assert.rejects(on.film.shotOf(h, { crate: other, nobody: other }), /nobody in it is called nobody: crate/);
  const again = await on.film.shotOf(h, { crate: other }); assert.equal(again.shots[0].actors[0].who, other); assert.equal(again.shots[0].camera.target.entity, other);
  assert.deepEqual(await on.film.changed(h, again), { again: [], same: ['one', 'two'] });
  again.shots[0].camera.fov = 25; assert.deepEqual(await on.film.changed(h, again), { again: ['one'], same: ['two'] });
  // A person who takes a part over gets its clothes.
  const worn = []; on.shared.looks = { save: async p => ({ outfit: `of ${p.handle}` }), put: async (p, o) => { worn.push([p.handle, o.outfit]); return { state: 'verified' }; } };
  const first = new on.Ped('7:1'), role = { ...s, actors: [...s.actors, { who: first, name: 'clerk', keys: [{ at: 0, pos: [0, 0, 0] }] }] }, m = await on.film.take({ shots: [{ ...role, name: 'one' }] }, { out: path.join(dir, 'm') });
  const recast = await on.film.shotOf(m, { crate: on.crate, clerk: new on.Ped('8:1') }); assert.deepEqual(await on.film.changed(m, recast), { again: [], same: ['one'] });
  const before = live(); recast.shots[0].camera.fov = 22; await on.film.take(recast, { from: m }); assert.deepEqual([worn, live() - before], [[['8:1', 'of 7:1']], 1]);
  const count = live();
  // The script ends in the cut: the shots that were filmed are taken as they are, and the film gets the name it was to have.
  const cutter = on.film.cut; on.film.cut = async () => { throw Error('stopped'); };
  const part = path.join(dir, 'part'); await assert.rejects(on.film.take(desc, { out: part }), /stopped/); assert.equal(live() - count, 2);
  on.film.cut = cutter; const k = await on.film.take(desc, { from: part });
  assert.deepEqual([live() - count, k.path, k.shots.map(x => !!x.kept)], [2, path.join(part, 'film.mp4'), [true, true, false]]);
  await assert.rejects(on.film.take(next, { from: g, again: 'three' }), /no shot is called "three": one, two/);
}));
