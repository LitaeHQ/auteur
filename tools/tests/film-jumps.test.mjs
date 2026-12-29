// The capture helper measures whether one picture goes on from another (filmJumps) and spreads a change over frames (filmBlend).
// Drawn pictures: a textured view that moves on evenly, and what a bad join would do to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as cap from '../../mcp/capture.mjs';
import { encodePng } from '../../mcp/lang/judge/pixels.mjs';
import { weighJoin, weighPops, weighTints } from '../../mcp/lang/film_reuse.mjs';

const W = 480, H = 270, BUILT = fs.existsSync(path.resolve(import.meta.dirname, '../../capture/build/auteur-capture.exe'));
const spot = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
// Soft lumps in three sizes, so that every block of the picture can be found again.
const ground = (x, y) => { let v = 0; for (const [size, much] of [[40, 90], [17, 60], [7, 40]]) { const i = Math.floor(x / size), j = Math.floor(y / size), a = x / size - i, b = y / size - j; v += much * ((spot(i, j) * (1 - a) + spot(i + 1, j) * a) * (1 - b) + (spot(i, j + 1) * (1 - a) + spot(i + 1, j + 1) * a) * b); } return 20 + v; };
function draw(file, { x = 0, bright = 1, box = null }) {
  const px = Buffer.alloc(W * H * 3);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const inside = box && i >= box && i < box + 60 && j > 100 && j < 160; px.fill(Math.min(255, Math.round((inside ? 230 : ground(i + x, j)) * bright)), (j * W + i) * 3, (j * W + i) * 3 + 3); }
  fs.writeFileSync(file, encodePng(W, H, px));
  return file;
}

test('a jump between two pictures is told from a view that moves on, and a small one can be spread', { skip: BUILT ? false : 'the capture helper is not built' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-jumps-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  const pic = o => draw(path.join(dir, `${n++}.png`), o), jumps = async files => (await cap.call('filmJumps', { files }, { timeoutMs: 60000 })).steps;
  const usual = await jumps([0, 3, 6, 9, 12, 15].map(x => pic({ x, box: 100 + x })));
  assert.equal(usual.length, 3, 'a step for every pair with a picture on both sides');
  const join = async (a, b) => weighJoin(await jumps([pic({ x: 0, box: 100 }), pic({ x: 3, box: 103 }), pic({ x: 6, box: 106, ...a }), pic({ x: 9, box: 109, ...b })]), usual);
  assert.equal((await join({}, {})).seen, false, 'the view goes on');
  const moved = await join({ x: 14 }, { x: 17 }), other = await join({ box: 300 }, { box: 303 }), light = await join({ bright: 1.06 }, { bright: 1.06 });
  assert.ok(moved.seen && other.seen && light.seen, JSON.stringify({ moved, other, light }));
  // 2% brighter, all at once or over six frames.
  const old = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => pic({ x: i * 3, box: 100 + i * 3 })), fresh = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => pic({ x: i * 3, box: 100 + i * 3, bright: 1.02 }));
  const mid = [2, 3, 4, 5, 6, 7], out = mid.map(i => path.join(dir, `mixed-${i}.jpg`));
  await cap.call('filmBlend', { a: mid.map(i => old[i]), b: mid.map(i => fresh[i]), out, shares: mid.map((_, i) => (i + 1) / 7), quality: 95 }, { timeoutMs: 60000 });
  const at = weighJoin(await jumps([old[2], old[3], fresh[4], fresh[5]]), usual), over = weighJoin(await jumps([old[0], old[1], ...out, fresh[8], fresh[9]]), usual);
  assert.ok(over.most.all < at.most.all / 3, `spread ${over.most.all}, at once ${at.most.all}`);
  assert.equal(over.seen, false, JSON.stringify(over));
});

test('another colour of the whole picture is told from a view that sets off and from a lamp', { skip: BUILT ? false : 'the capture helper is not built' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-tints-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = (i, x, blue, lamp) => { const file = path.join(dir, `${i}.png`), px = Buffer.alloc(W * H * 3); for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) { const v = Math.min(240, Math.round(ground(a + x, b)) + (lamp && a < 120 ? 60 : 0)), k = (b * W + a) * 3; px[k] = v - (blue ? 3 : 0); px[k + 1] = v; px[k + 2] = v + (blue ? 9 : 0); } fs.writeFileSync(file, encodePng(W, H, px)); return file; };
  // Stands, sets off by 9 dots a frame, a lamp goes on over a quarter of the picture, and only then all of it gets another colour.
  const files = [[0], [0], [0], [9], [18], [27], [27, 0, 1], [27, 0, 1], [27, 1, 1], [27, 1, 1]].map((a, i) => make(i, ...a)), { steps } = await cap.call('filmTints', { files }, { timeoutMs: 60000 });
  assert.equal(steps.length, 9);
  const found = weighTints(steps, 100);
  assert.deepEqual(found.map(f => f.frame), [108], JSON.stringify(steps));
  assert.ok(Math.abs(steps[7][0] + 3) < 1 && Math.abs(steps[7][2] - 9) < 1, JSON.stringify(steps[7]));
});

test('a small thing that is in one take only is found at a straight join, and fades in even steps', { skip: BUILT ? false : 'the capture helper is not built' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-pops-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // A bright leaf of 14 by 10 dots on a view that moves on, in the second take only.
  const make = (name, i, leaf) => { const file = path.join(dir, `${name}${i}.png`), px = Buffer.alloc(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.fill(leaf && x >= 200 + i && x < 214 + i && y >= 90 && y < 100 ? 240 : Math.round(ground(x + i, y)), (y * W + x) * 3, (y * W + x) * 3 + 3); fs.writeFileSync(file, encodePng(W, H, px)); return file; };
  const all = [...Array(16).keys()], old = all.map(i => make('a', i, false)), mid = [4, 5, 6, 7, 8, 9, 10, 11], a = mid.map(i => old[i]), b = mid.map(i => make('b', i, true));
  const pops = keep => cap.call('filmPops', { a, b, keep, around: old }, { timeoutMs: 60000 }), even = weighPops(await pops(mid.map(() => [])));
  const one = await pops(mid.map(() => [[0.3, 0.2, 0.6, 0.6]])), whole = weighPops(one);
  assert.ok(whole.seen && whole.worst > 4 * even.worst, JSON.stringify({ whole, even }));
  assert.ok(Math.abs(whole.spot.x * W - 212) < 16 && Math.abs(whole.spot.y * H - 95) < 16, JSON.stringify(whole.spot));
  assert.ok(one.twice > 2, 'a body that differs so much would be seen twice');
  const same = weighPops(await cap.call('filmPops', { a, b: a, keep: mid.map(() => [[0, 0, 1, 1]]), around: old }, { timeoutMs: 60000 }));
  assert.deepEqual([same.worst, same.seen], [0, false]);
  // Kept whole, the leaf is there from the asked frame on and not before; outside of that place it comes evenly.
  const out = n => mid.map((_, i) => path.join(dir, `${n}${i}.png`)), shares = mid.map((_, i) => (i + 1) / 9), size = async (x, y) => (await cap.call('filmCompare', { a: x, b: y }, { timeoutMs: 60000 })).frames.map(f => f.mean);
  await cap.call('filmBlend', { a, b, out: out('w'), shares, keep: mid.map(() => [[0.3, 0.2, 0.6, 0.6]]), whole: 3 }, { timeoutMs: 60000 });
  await cap.call('filmBlend', { a, b, out: out('e'), shares }, { timeoutMs: 60000 });
  const w = await size(a, out('w')), e = await size(a, out('e')), d = await size(a, b);
  assert.deepEqual(w.map((v, i) => (v < d[i] * 0.1 ? 0 : v > d[i] * 0.9 ? 1 : 'between')), [0, 0, 0, 1, 1, 1, 1, 1]);
  assert.ok(e[0] < d[0] * 0.5 && e[7] > d[7] * 0.7 && e.every((v, i) => !i || v >= e[i - 1]), JSON.stringify(e));
});

test('somebody who stands a little elsewhere in the other take moves over and is never seen twice', { skip: BUILT ? false : 'the capture helper is not built' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-body-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // A bright body of 40 by 120 dots before a standing view; `by`: how far it is to the right.
  const make = (name, i, by) => { const file = path.join(dir, `${name}${i}.png`), px = Buffer.alloc(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.fill(x >= 200 + by && x < 240 + by && y >= 80 && y < 200 ? 200 + Math.round(ground(x - by + 900, y) / 5) : Math.round(ground(x, y) / 2), (y * W + x) * 3, (y * W + x) * 3 + 3); fs.writeFileSync(file, encodePng(W, H, px)); return file; };
  const mid = [...Array(8).keys()], a = mid.map(i => make('a', i, 0)), keep = mid.map(() => [[0.35, 0.2, 0.6, 0.85]]);
  const near = mid.map(i => make('b', i, 4)), far = mid.map(i => make('f', i, 34)), ask = b => cap.call('filmPops', { a, b, keep, around: a }, { timeoutMs: 60000 });
  const [close, away] = [await ask(near), await ask(far)];
  assert.equal(weighPops(close).whole, null, JSON.stringify(close.twice));
  assert.ok(away.twice > 3 * close.twice && weighPops(away).seen, JSON.stringify([close.twice, away.twice]));
  // In the middle it stands in the middle: more like a body two dots further on than any mixture of the two is.
  const out = n => mid.map(i => path.join(dir, `${n}${i}.png`)), half = mid.map(() => 0.5), there = mid.map(i => make('m', i, 2)), off = async x => (await cap.call('filmCompare', { a: x, b: there }, { timeoutMs: 60000 })).frames[3].mean;
  await cap.call('filmBlend', { a, b: near, out: out('moved'), shares: half, keep }, { timeoutMs: 60000 });
  await cap.call('filmBlend', { a, b: near, out: out('mixed'), shares: half }, { timeoutMs: 60000 });
  assert.ok(await off(out('moved')) < await off(out('mixed')) / 2, JSON.stringify([await off(out('moved')), await off(out('mixed'))]));
});
