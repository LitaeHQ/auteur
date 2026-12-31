// Only the changed frames filmed again: which those are, how they are joined, and that a join that shows is never delivered. The
// addon and the capture helper are stand-ins; a picture is a small file with the numbers it shows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aimHeld, reuse, sawAt, shareOf, weighJoin, weighPops, weighTints, worth } from '../../mcp/lang/film_reuse.mjs';
import { accept } from '../../mcp/lang/accepts.mjs';
import { marksOf } from '../../mcp/lang/film_plan.mjs';
import { install } from '../../mcp/lang/modules/film.mjs';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const of = (n, { from = n, to = n, scene = n, cuts } = {}, tag = 'new') => ({ marks: list(n, i => (i >= from && i <= to ? `${tag}${i}` : `m${i}`)), scenes: list(n, i => (i >= scene ? `${tag}${i}` : `s${i}`)), world: 'runs', cuts });

test('what has to be filmed again, and where it is joined', () => {
  const old = of(100), r = (now, more) => reuse(old, of(100, now), more);
  assert.deepEqual(r({}).film, []);
  assert.match(r({}).why, /no picture changes/);
  // Another camera from 40 to 60: everybody goes on as before, so the old pictures come back after it.
  const cam = r({ from: 40, to: 60 });
  assert.deepEqual([cam.changed, cam.film, cam.follows], [[[40, 60]], [[17, 83]], 100]);
  assert.deepEqual(cam.joins.map(j => [j.side, j.at, j.overlap]), [['in', 40, [17, 36]], ['out', 61, [64, 83]]]);
  assert.equal(cam.keep.length, 33);
  // Somebody does something else from 40 on: nothing after it is what it was, whatever the marks say.
  assert.deepEqual([r({ from: 40, to: 60, scene: 40 }).film, r({ from: 40, to: 60, scene: 40 }).follows], [[[17, 99]], 40]);
  // At a cut of the camera nothing has to fit.
  const cut = r({ from: 42, to: 60, cuts: [40, 63] });
  assert.deepEqual([cut.film, cut.joins.map(j => j.cut)], [[[40, 62]], [true, true]]);
  // Two changes with little between them are one piece.
  assert.equal(reuse(old, { ...of(100), marks: old.marks.map((m, i) => ([30, 45].includes(i) ? 'x' : m)) }).film.length, 1);
  assert.equal(reuse(old, { ...of(100), marks: old.marks.map((m, i) => ([15, 85].includes(i) ? 'x' : m)) }).film.length, 2);
});

test('a change that is in all frames is told as one, and a shorter film keeps its pictures', () => {
  const old = of(100), all = reuse(old, of(100, { from: 0, to: 99, scene: 0 }));
  assert.deepEqual([all.whole, all.film], [true, [[0, 99]]]);
  assert.match(all.why, /begins in another way/);
  assert.match(reuse(old, of(100, { from: 5, to: 95 })).why, /91 of 100 frames change/);
  assert.match(reuse(old, of(60)).why, /only the length changes/);
  assert.deepEqual(reuse(old, of(130, { from: 100, to: 129 })).film, [[77, 129]]);
  // Where no more than the margin of a join is left before a change or behind it, that is filmed as well: no join at all.
  for (const from of [1, 23]) { const r = reuse(old, of(100, { from, to: 30 })); assert.deepEqual([r.film, r.joins.map(j => j.side)], [[[0, 53]], ['out']]); }
  assert.deepEqual(reuse(old, of(100, { from: 24, to: 30 })).joins.map(j => j.side), ['in', 'out']);
  assert.deepEqual([76, 75].map(to => reuse(old, of(100, { from: 50, to })).joins.length), [1, 2]);
});

test('a camera that follows somebody looks where it looked in the old take, and goes over to the living head after it', () => {
  const row = { cam: [0, 0, 1, 0, 0, 0, 45], where: [[0.1, 10, 1, 0]] }, up = { cam: [0, 0, 1, 45, 90, 90, 45], where: [[-10, 0, 1, 0]] };
  const near = (a, b) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-2), `${a} is not ${b}`);
  near(sawAt(row, 0), [0, 10, 1]);
  near(sawAt(up, 0), [-10, 0, 11]);
  assert.equal(sawAt({ cam: [0, 0, 9, -80, 0, 0, 45], where: [[0, 1, 1, 0]] }, 0), null);
  const rows = new Map(list(50, n => [n, row])), cam = { aim: [0, 0, 0.2], aimOn: [[2, 1]] };
  near(aimHeld(cam, rows, 30, 50, 0).aim, [0, 10, 1]);
  assert.deepEqual(aimHeld(cam, rows, 30, 50, 0).aimOn, []);
  // The world becomes another one at 40: the living head has a little more of it in every frame, and all of it from 52 on.
  assert.deepEqual([40, 51].map(n => Math.round(aimHeld(cam, rows, n, 40, 0).aimOn[0][1] * 13)), [1, 12]);
  assert.equal(aimHeld(cam, rows, 52, 40, 0), null);
  assert.equal(aimHeld({ ...cam, on: [[1, 1]] }, rows, 30, 50, 0), null, 'a camera that rides with somebody');
  assert.equal(aimHeld({ aim: [0, 0, 0], aimOn: [[0, 0.5], [1, 0.5]] }, rows, 30, 50, 0), null, 'one between two people');
});

test('the ways to join, and what counts as seen', () => {
  assert.deepEqual([31, 32, 35, 39, 40].map(f => Math.round(shareOf({ over: [32, 39] }, f) * 9)), [0, 1, 4, 8, 9]);
  assert.deepEqual([31, 32].map(f => shareOf({ hard: 32 }, f)), [0, 1]);
  const step = (left, way = 1, part = 0.3, all = 0.1) => ({ left, way, part, all });
  assert.equal(weighJoin([step(2)], [step(1)]).seen, false, 'too little for anybody to see');
  assert.equal(weighJoin([step(8)], [step(9), step(3)]).seen, false, 'no more than from one frame to the next');
  const seen = weighJoin([step(3, 1, 9, 0.1)], [step(3)]);
  assert.deepEqual([seen.seen, seen.worst], [true, 6]);
  assert.match(seen.why, /a part of the picture/);
  // The new camera sets off at once: that step is as large in the new take itself, at that place and at no other.
  assert.equal(weighJoin([step(1), step(20)], [step(3)], [undefined, step(19)]).seen, false);
  assert.equal(weighJoin([step(20), step(1)], [step(3)], [undefined, step(19)]).seen, true);
  assert.equal(weighJoin([step(1), step(24)], [step(3)], [undefined, step(19)]).seen, true, 'larger than its own');
  // People go over at the frame where it shows least; evenly only where they are the same in both takes.
  const pops = (list, twice) => { const r = weighPops({ at: list.map(times => ({ times })), twice }); return [r.whole, r.worst, r.seen]; };
  assert.deepEqual(pops([2, 0.8, 3, 0.2], 1), [null, 0.2, false]);
  assert.deepEqual(pops([2, 0.8, 3, 0.2], 6), [1, 0.8, false]);
  assert.deepEqual(pops([2, 1.4, 3, 0.2], 6), [1, 1.4, true]);
});

// Pictures here hold one number, and a jump is how far a step is from the steps beside it. bright: what is added to the number of
// every picture of a take; slow: the addon gives so many frames each time it is asked.
function stand(dir, { bright = () => 0, slow = 3, tint = () => 0 } = {}) {
  const sent = [], made = [];
  let start = null, frames = [], done = [], skips = [], over = false, live = false, folder, takes = 0;
  class Entity { constructor(handle) { this.handle = handle; } async freeze() {} async setPos() {} async setHeading() {} async pos() { return [0, 0, 0]; } }
  class Ped extends Entity { async isPlayer() { return false; } } class Vehicle extends Entity {}
  const good = value => ({ ok: true, state: 'verified', value }), num = f => JSON.parse(fs.readFileSync(f, 'utf8')).v;
  const row = f => ({ frame: f.n, at: f.n / start.fps, confirmed: true, cam: f.cam, hour: 43200 + f.n, where: start.who.map((_, i) => [f.n * 0.05, i, 1, 90, 0, 0]), seen: [] });
  const req = async (op, p) => {
    sent.push([op, p]);
    if (op === 'film.start') { start = p; frames = []; done = []; skips = []; over = false; live = !!p.live; if (!live) takes++; return good({ film: 7 }); }
    if (op === 'film.add') { frames.push(...p.frames); return good({}); }
    if (op === 'film.go') { live = 'on'; return good({ nowClockMs: 5000 }); }
    if (op === 'film.stop') { over = 'stopped'; return good({}); }
    if (op === 'film.skip') { skips.push([p.from, p.to]); return good({ skipped: 0 }); }
    if (op !== 'film.status') return good({});
    if (live === true) return good({ film: 7, state: 'ready', gameFrameMs: 16, frames: [], done: 0, next: 0, cues: [] });
    const last = Math.max(...frames.map(f => f.n));
    for (let k = live ? frames.length : slow; k > 0 && !over; k--) {
      const f = frames[done.length];
      if (!f || skips.some(([a, b]) => f.n >= a && b >= last)) { over = 'finished'; break; }
      done.push(row(f));
      if (live || f.skip || skips.some(([a, b]) => f.n >= a && f.n <= b)) continue;
      const file = String(f.n).padStart(5, '0') + '.jpg';
      fs.writeFileSync(path.join(folder, file), JSON.stringify({ v: f.n + bright(takes, f.n), take: takes }));
      fs.appendFileSync(path.join(folder, 'frames.jsonl'), JSON.stringify({ frame: f.n, saved: true, confirmed: true, steady: true, file }) + '\n');
    }
    if (done.length === frames.length) over ||= 'finished';
    return good({ film: 7, state: over || 'filming', total: frames.length, done: done.length, next: done.length, ms: 100, again: 0, gameFrameMs: 16, missed: 0, notRestored: [], cues: [], frames: done.slice(p.since) });
  };
  const cap = { built: () => true, stamp: () => `n${made.length}-${takes}`, outPath: n => path.join(dir, n), call: async (cmd, p) => {
    if (cmd === 'filmStart') { folder = p.dir; return { film: 1 }; }
    if (cmd === 'filmVideo') { made.push(p); fs.writeFileSync(p.out, 'video'); return { path: p.out }; }
    if (cmd === 'filmJumps') { const v = p.files.map(num), d = v.slice(1).map((x, i) => x - v[i]); return { steps: d.slice(1, -1).map((x, i) => ({ left: Math.abs(x - (d[i] + d[i + 2]) / 2) * 4, way: 0, part: 0, all: 0 })) }; }
    if (cmd === 'filmTints') return { steps: p.files.slice(1).map((f, i) => { const of = x => { const q = JSON.parse(fs.readFileSync(x, 'utf8')); return tint(q.take, Math.round(q.v)); }, d = of(f) - of(p.files[i]); return [d, 0, -d]; }) };
    if (cmd === 'filmPops') { const by = p.a.map((f, i) => Math.abs(num(p.b[i]) - num(f))), even = Math.max(...by) / (by.length + 1); return { at: [...by.map(v => ({ times: even + (p.keep.some(k => k.length) ? v / 4 : 0) })), { times: even }], twice: Math.max(...by) / 4 }; }
    if (cmd === 'filmBlend') { p.out.forEach((o, i) => fs.writeFileSync(o, JSON.stringify({ v: num(p.a[i]) * (1 - p.shares[i]) + num(p.b[i]) * p.shares[i], take: 'mixed' }))); return {}; }
    return {};
  } };
  const capture = { start: async p => ({ clip: 1, path: p.out, startClockMs: 5600 }), stop: async () => { const f = path.join(dir, `sound${made.length}.mp4`); fs.writeFileSync(f, 'x'); return { path: f, sound: { present: true }, frames: {} }; } };
  const logs = [], man = new Ped('5:1');
  const { globals } = install({ s: { h: { pid: 1 }, images: [], deadline: 1e6 }, E: { natives: { find: () => ({}) }, bridge: { clock: () => 0, request: async () => {} } }, req, calls: async l => l.map(() => 0), call1: async () => 1, GtaError: Error, Ped, Vehicle, Entity, handleOf: async e => e.handle, sleep: async () => {}, log: t => logs.push(t), globals: { capture, world: {}, anim: {}, entity: async h => (h === man.handle ? man : null) } }, cap);
  const takeOf = r => list(r.frames, n => JSON.parse(fs.readFileSync(path.join(r.dir, String(n).padStart(5, '0') + '.jpg'), 'utf8')).take);
  return { film: globals.film, sent, made, logs, man, takeOf, takes: () => takes };
}
const within = async f => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reuse-')); try { await f(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const AT = [0, -5, 1];
const shot = (man, x = 1) => ({ seconds: 4, fps: 25, camera: [{ at: 0, pos: AT, target: [0, 0, 1] }, { at: 2, pos: AT, target: [0, 0, 1] }, { at: 2.4, pos: [x, -5, 1], target: [0, 0, 1] }, { at: 2.8, pos: AT, target: [0, 0, 1] }, { at: 3.9, pos: AT, target: [0, 0, 1] }], actors: [{ who: man, name: 'man', start: { pos: [0, 0, 1] } }] });

test('another camera move in the middle: only it is filmed again, everybody is kept on their way, and the old pictures come back', () => within(async dir => {
  const on = stand(dir), first = await on.film.take(shot(on.man), { final: true }), r = await on.film.take(shot(on.man, 2), { from: first });
  assert.equal(r.state, 'verified');
  assert.deepEqual(r.again.changed, [[51, 69]]);
  assert.ok(r.again.filmed >= 19 && r.again.filmed <= 65, String(r.again.filmed));
  const by = on.takeOf(r);
  assert.deepEqual([by[0], by[27], by[51], by[69], by[95], by[99]], [1, 1, 2, 2, 1, 1]);
  assert.equal(r.again.of, 100);
  assert.ok(r.again.wholeTakeS >= 0);
  const added = on.sent.filter(([op]) => op === 'film.add').at(-1)[1].frames;
  assert.deepEqual([added[0].skip, added[27].skip, added[43].skip], [true, true, undefined]);
  // Where they were in that very frame, and how fast: 0.05 m in 1/25 s.
  assert.deepEqual(added[60].rail, [[0, 3, 0, 1, 0, 0, 90, 1.25, 0, 0]]);
  assert.equal(on.made.at(-1).files.length, 100);
  // A change from the second frame on: the beginning is filmed as well, and only its end is joined.
  const soon = shot(on.man); soon.camera[1] = { ...soon.camera[1], at: 1, pos: [0.2, -5, 1] };
  const early = await on.film.take(soon, { from: first });
  assert.deepEqual([early.state, early.again.stretches[0][0], early.again.joins.map(j => j.side), on.takeOf(early)[99]], ['verified', 0, ['out'], 1]);
  // One that was made so can be gone on with in the same way, from its own description.
  const next = await on.film.shotOf(r);
  assert.equal(next.actors[0].who, on.man);
  assert.equal((await on.film.changed(r, next)).count, 0);
  next.camera[2].pos = [3, -5, 1];
  const third = await on.film.take(next, { from: r });
  assert.ok(third.again.filmed < 68, String(third.again.filmed));
  assert.equal(on.takeOf(third)[0], 1);
}));

test('somebody is the same person whichever object stands for them: just spawned with a name, or looked up later', () => {
  class Thing { constructor(handle, label) { this.handle = handle; this.label = label; } toJSON() { return { vehicle: this.handle, ...(this.label ? { name: this.label } : {}) }; } }
  const plan = (who, other = who) => ({ who: [who], fps: 25, world: 'runs', anchors: [], values: [], cues: [{ frame: 1, calls: [['TASK_VEHICLE_DRIVE_TO_COORD', new Thing('d', who.label), other, [1, 2, 3]]] }], frames: [0, 1, 2].map(() => ({ cam: { pos: AT }, who: [null] })) });
  const a = marksOf(plan(new Thing('car', 'the car'))), b = marksOf(plan(new Thing('car')));
  assert.deepEqual(a, b);
  assert.notDeepEqual(marksOf(plan(new Thing('car'), new Thing('truck'))).marks, b.marks);
  // Another face is in its own frame only.
  const smile = by => { const p = plan(new Thing('car')); p.frames = p.frames.map((f, n) => ({ ...f, who: [{ face: { smile: n === 1 ? by : 0 } }] })); return marksOf(p); };
  assert.deepEqual([0, 1, 2].map(n => smile(1).marks[n] === smile(0).marks[n]), [true, false, true]);
  assert.deepEqual(smile(1).scenes, smile(0).scenes);
});

test('nothing in the pictures changes: nothing is filmed, and only another sound is made anew', () => within(async dir => {
  const on = stand(dir), loud = at => ({ ...shot(on.man), sound: [{ at, file: 'bell.wav' }] }), first = await on.film.take(loud(1), { final: true }), before = on.takes();
  const same = await on.film.take(loud(1), { from: first });
  assert.deepEqual([same.again.filmed, same.soundFrom, on.takes()], [0, first.soundFrom, before]);
  const lives = () => on.sent.filter(([op, p]) => op === 'film.start' && p.live).length, had = lives();
  const later = await on.film.take(loud(2), { from: first });
  assert.deepEqual([later.again.filmed, lives() - had, on.takes()], [0, 1, before]);
  assert.notEqual(later.soundFrom, first.soundFrom);
  const short = await on.film.take({ ...shot(on.man), seconds: 3, camera: shot(on.man).camera.slice(0, 4) }, { from: await on.film.take(shot(on.man), { final: true }) });
  assert.deepEqual([short.again.filmed, short.frames, on.made.at(-1).files.length], [0, 75, 75]);
}));

test('a join that would be seen is not delivered: spread, filmed on, or the whole take', () => within(async dir => {
  // Darker by a little: over a few frames it does not show.
  const soft = stand(dir, { bright: take => (take === 2 ? 0.9 : 0) }), a = await soft.film.take(shot(soft.man), { final: true }), b = await soft.film.take(shot(soft.man, 2), { from: a });
  assert.match(b.again.joins[0].how, /spread over/);
  assert.ok(soft.takeOf(b).includes('mixed'));
  // By a lot: the whole take, and the reason.
  const hard = stand(path.join(dir, 'x'), { bright: take => (take === 2 ? 50 : 0) }), c = await hard.film.take(shot(hard.man), { final: true }), d = await hard.film.take(shot(hard.man, 2), { from: c });
  assert.deepEqual([d.again.filmed, new Set(hard.takeOf(d)).size], [100, 1]);
  assert.match(d.again.why, /do not go on from the old ones/);
  // Only behind the change: filmed on until it fits again.
  const late = stand(path.join(dir, 'y'), { bright: (take, n) => (take === 2 && n > 55 && n < 72 ? 50 : 0) }), e = await late.film.take(shot(late.man), { final: true }), f = await late.film.take(shot(late.man, 2), { from: e });
  assert.ok(f.again.stretches[0][1] >= 91 && f.again.stretches[0][1] < 97, JSON.stringify(f.again.stretches));
  assert.equal(late.takeOf(f)[99], 1);
}));

test('the whole picture in another colour at once: found, not mistaken for what the shot does itself', () => {
  const flat = Array.from({ length: 20 }, () => [0.4, 0.3, 0.2]), jump = flat.map((s, i) => (i === 7 ? [-2.4, 1.1, 9.3] : s));
  assert.deepEqual([weighTints(flat), weighTints(jump, 30)], [[], [{ frame: 38, by: 9.1 }]]);
  assert.deepEqual(weighTints(jump, 30, [38]), [], 'the light changes there because the shot says so');
  assert.deepEqual(weighTints(flat.map(() => [6, 6, 6])), [], 'a light that goes up evenly');
});

test('a colour jump in the new pictures is filmed again once, and said when it stays', () => within(async dir => {
  const jump = bad => ({ tint: (take, v) => (bad(take) && v >= 60 ? 9 : 0) }), run = async (sub, bad) => { const on = stand(path.join(dir, sub), jump(bad)), first = await on.film.take(shot(on.man), { final: true }); return [on, first, await on.film.take(shot(on.man, 2), { from: first })]; };
  const [once, , r] = await run('a', take => take === 2);
  assert.equal(once.takes(), 3);
  assert.match(r.again.twice, /at frame 60 \(9 of 255\)$/);
  assert.equal((r.warnings ?? []).some(w => /another colour/.test(w)), false);
  const [stays, , s] = await run('b', take => take === 2 || take === 3);
  assert.equal(stays.takes(), 3, 'not a third time');
  assert.match(s.again.twice, /it did again/);
  assert.ok(s.warnings.some(w => /another colour at once at frame 60/.test(w)));
  const [, plain] = await run('c', take => take === 1);
  assert.ok(plain.warnings.some(w => /another colour/.test(w)), 'a whole take says it too');
}));

test('whether filming again is worth it', () => {
  const plan = (film, more) => ({ film, whole: false, ...more });
  // As measured: 65 of 100 frames took 30 to 33 s and a whole take 38 to 39 s.
  const short = worth(plan([[18, 82]]), 100, 38.5);
  assert.ok(short.aboutS >= 29 && short.aboutS <= 34, String(short.aboutS));
  assert.match(short.note, /little is saved: 65 of 100 frames/);
  const long = worth(plan([[90, 160]]), 250, 93);
  assert.ok(long.aboutS < 50 && !long.note, JSON.stringify(long));
  assert.deepEqual([worth(plan([]), 100, 38), worth(plan([[0, 99]], { whole: true }), 100, 38), worth(plan([[1, 9]]), 100, null)], [{}, {}, {}]);
});

test('a change in every frame is filmed whole, and that is said before', () => within(async dir => {
  const on = stand(dir), first = await on.film.take(shot(on.man), { final: true }), r = await on.film.take({ ...shot(on.man), time: 22 }, { from: first });
  assert.equal(r.again.filmed, 100);
  assert.match(r.again.why, /begins in another way/);
  assert.ok(on.logs.some(l => /every frame is filmed again: it begins in another way/.test(l)));
  assert.equal((await on.film.changed(first, { ...shot(on.man), time: 22 })).again.whole, true);
  await assert.rejects(on.film.take(shot(on.man), { from: first, way: 'live' }), /not beside from/);
}));

test('the game\'s own signs are out of the pictures unless asked for, and a take of before that is not mixed in', () => within(async dir => {
  const on = stand(dir), last = () => on.sent.filter(([op]) => op === 'film.start').at(-1)[1].hud, first = await on.film.take(shot(on.man), { final: true });
  assert.equal(last(), false);
  await on.film.take({ ...shot(on.man), hud: true }, { final: true });
  assert.equal(last(), true);
  await assert.rejects(on.film.take({ ...shot(on.man), hud: 'no' }, { final: true }), /hud: true keeps/);
  const report = path.join(first.dir, 'report.json'), old = JSON.parse(fs.readFileSync(report, 'utf8'));
  assert.equal(old.hud, 'hidden');
  delete old.hud; fs.writeFileSync(report, JSON.stringify(old));
  const r = await on.film.take(shot(on.man, 1.2), { from: first.dir });
  assert.equal(r.again.filmed, 100);
  assert.match(r.again.why, /own signs/);
}));

// from is a place in nearly every other call, and here it is a take: the check of the options once refused every refilm.
test('from takes a take: the answer of film.take, or its folder', () => {
  const ask = from => accept(null, 'film.take', [{ seconds: 1 }, { from }], { note() {}, shown: String, Err: Error })[1].from;
  const answer = { state: 'verified', way: 'exact', dir: 'C:/films/one', problems: [] };
  assert.equal(ask(answer), answer);
  assert.equal(ask(answer.dir), answer.dir);
});
