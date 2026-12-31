// The one check before every recording (mcp/lang/ready_to_record.mjs): each setting on and off, for each kind of recording, and
// that nothing in the game was touched when it says no.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bytesFor, folderOf, judge, readyToRecord } from '../../mcp/lang/ready_to_record.mjs';

const GB = 2 ** 30, window = { exists: true, width: 1920, height: 1080 }, tap = { width: 1920, height: 1080 };
const pace = (fps = 60, per = 1) => ({ seconds: 1, frames: fps, presents: fps * per, frameMs: 1000 / fps });
const fine = { tap, pace: pace(), window, memory: 20 * GB, disk: 200 * GB, dir: { path: 'C:/films' } };
const DRAWN = ['clip', 'pictures', 'live', 'exact'], ALL = [...DRAWN, 'play', 'sound'];
const job = (kind, more = {}) => ({ kind, seconds: 10, count: 300, fps: 30, ...more });
const said = (facts, kind, more) => judge({ ...fine, ...facts }, job(kind, more));

test('a game with nothing in the way is recorded without a word', () => {
  for (const kind of ALL) { const r = said({}, kind); assert.equal(r.stop, undefined, kind); assert.deepEqual(r.warnings, [], kind); }
});

test('what cannot be read decides nothing', () => {
  for (const kind of ALL) { const r = judge({}, job(kind)); assert.equal(r.stop, undefined, kind); assert.deepEqual(r.warnings, [], kind); }
});

test('frame generation, a low frame limit and an odd window are said where they show, and stop nothing', () => {
  for (const kind of ALL) {
    const made = said({ pace: pace(40, 2) }, kind), slow = said({ pace: pace(20) }, kind), wide = said({ window: { ...window, width: 3440, height: 1440 }, tap: { width: 3440, height: 1440 } }, kind);
    for (const r of [made, slow, wide]) assert.equal(r.stop, undefined, kind);
    const real = ['clip', 'live'].includes(kind);
    assert.equal(/frame generation/.test(made.warnings.join()), real, kind);
    assert.equal(/come twice/.test(slow.warnings.join()), real, kind);
    assert.equal(/not 16:9/.test(wide.warnings.join()), ['clip', 'live', 'exact'].includes(kind), kind);
  }
  assert.equal(said({ pace: pace(40, 2) }, 'exact').madeUp, 2);
  assert.equal(said({ pace: pace(40) }, 'clip').gameFps, 40);
  assert.deepEqual(said({ pace: pace(29.5) }, 'clip').warnings, []);  // a game at 30 is not always at 30.0
});

test('a covered or minimised window is recorded from the game\'s own frames', () => {
  for (const kind of DRAWN) for (const how of ['occluded', 'minimized', 'cloaked']) {
    const hidden = { ...window, [how]: true }, r = said({ window: hidden }, kind);
    assert.equal(r.stop, undefined);
    assert.equal(r.frames, 'game');
    const without = said({ window: hidden, tap: undefined, tapWhy: 'no present callback' }, kind);
    if (kind === 'exact' || how !== 'occluded') assert.match(without.stop, /no present callback/);
    else assert.equal(without.frames, 'window');
  }
  assert.equal(said({}, 'clip').frames, undefined);  // in view: Windows' picture, with what is drawn over it
  assert.match(said({ window: { ...window, minimized: true } }, 'clip', { frames: 'window' }).stop, /minimised/);
});

test('what would end a take halfway is told before it, in one sentence', () => {
  const each = (facts, why, kinds) => { for (const kind of ALL) { const { stop } = said(facts, kind); if (kinds.includes(kind)) assert.match(stop ?? '', why, kind); else assert.equal(stop, undefined, kind); } };
  each({ memory: 0.5 * GB }, /memory is free/, [...DRAWN, 'sound']);
  each({ disk: 1e6 }, /make room/, [...DRAWN, 'sound']);
  each({ dir: { path: 'D:/x', why: 'EPERM' } }, /EPERM/, ALL);
  each({ filming: true }, /film\.stop/, ['live', 'exact', 'play']);
  each({ camera: { owner: 'orbit' } }, /"orbit".*cam\.release/, ['live', 'exact', 'play']);
  each({ black: true }, /faded to black/, ['live', 'exact']);
  each({ pace: { seconds: 1, frames: 40, presents: 0 } }, /no new picture/, DRAWN);
});

test('a long take needs more room than a short one, and png more than jpeg', () => {
  assert.ok(bytesFor(job('exact', { count: 3000 })) > 5 * bytesFor(job('exact')));
  assert.ok(bytesFor(job('exact', { format: 'png' })) > 2 * bytesFor(job('exact')));
  assert.ok(bytesFor(job('clip')) < 0.1 * GB);
});

test('the folder is tried without leaving anything in it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ready-'));
  try {
    const r = await folderOf({ dir: path.join(dir, 'not', 'yet') });
    assert.equal(r.dir.path, dir);
    assert.ok(r.disk > 0);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the game is only read, and watched long enough to say how it runs', async () => {
  const sent = [], waits = [];
  let asked = 0;
  const ctx = { s: { h: { pid: 5 } }, sleep: async ms => waits.push(ms), calls: async l => { sent.push(...l.map(c => c.name)); return [false]; }, req: async op => {
    sent.push(op);
    if (op === 'frame.tap') return { ok: true, state: 'dispatched', value: { ...tap, pace: ++asked === 1 ? { seconds: 0.01, frames: 0, presents: 0 } : pace(30) } };
    return { ok: true, value: op === 'camera.status' ? { leaseHeld: true, leaseOwner: 'shot' } : { state: 'finished' } };
  } };
  const cap = { call: async () => ({ window, memory: { free: 9 * GB, commit: 9 * GB } }) }, fail = why => { throw Error(why); };
  assert.equal((await readyToRecord(ctx, cap, job('clip'), fail)).gameFps, 30);
  assert.ok(waits[0] >= 490 && asked === 2);
  const own = await readyToRecord({ ...ctx, E: { bridge: { pipe: '\\\\.\\pipe\\auteur-own' } } }, cap, job('clip', { fps: 60 }), fail);
  assert.match(own.warnings.at(-1), /own settings change that.*Auteur's own game, so you may start it again/, 'whose game it is decides the next step');
  await assert.rejects(readyToRecord(ctx, cap, job('exact'), fail), /cam\.release.*Nothing was recorded, and nothing in the game was changed$/);
  assert.deepEqual([...new Set(sent)].sort(), ['IS_SCREEN_FADED_OUT', 'camera.status', 'film.status', 'frame.tap']);
});
