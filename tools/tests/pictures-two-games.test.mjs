// Two games run side by side with one client each. What the one has loaded into a carrier says nothing about the other: with
// one folder for both, a crate asked to be red came out magenta in the second game, and was called verified.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-two-games-'));
process.env.TEMP = process.env.TMP = process.env.TMPDIR = home;
const { GAME } = await import('../vicerpf-client.mjs').catch(() => ({}));
const { flatBlock, folderOf, install } = await import('../../mcp/lang/modules/pictures.mjs');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

// A game that reads a texture once, when it is swapped, and shows from then on what it read.
function game(pid) {
  const shows = new Map(), class_ = class extends Error {};
  const ctx = {
    s: { h: { pid } }, GtaError: class_, me: { pos: async () => [0, 0, 0] }, sleep: async () => {}, round: (v, n = 2) => Number(v.toFixed(n)), handleOf: async e => e.handle, call1: async () => null,
    op: async (name, p) => {
      if (name === 'texture.list') return { textures: [...shows.keys()].map(key => ({ key, reads: 1, ageS: 1 })) };
      assert.equal(name, 'texture.swap'); const f = fs.readdirSync(p.dir).find(f => /^\d+\.bin$/.test(f));
      shows.set(p.key, fs.readFileSync(path.join(p.dir, f)).subarray(0, 16).toString('hex')); return {};
    },
    globals: { spawn: { model: async model => ({ handle: model, freeze: async () => {}, delete: async () => ({ deleted: true }), materials: async () => ({ shaders: [{ textures: [{ paramHash: '0xC8E8C282', name: 'DiffuseTex', bound: true, width: 512 }] }] }) }) } },
  };
  install(ctx);
  // The colour the prop holds that is handed over for binding.
  const swapped = []; const op = ctx.op; ctx.op = async (n, p) => { if (n === 'texture.swap') swapped.push(p.key); return op(n, p); };
  return { ctx, shows, ask: async colour => { let model; await ctx.flatColour(colour, async tmp => { model = tmp.handle; return {}; }); return model; } };
}

test('a colour loaded in one game is not taken for loaded in another', { skip: !GAME && 'needs the game files' }, async () => {
  const one = game(process.pid), two = game(process.ppid), rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const is = (g, c) => [...g.shows.values()].some(v => [71, 98].some(f => { const b = flatBlock(f, rgb(c)).toString('hex'); return v.startsWith(b); }));
  const first = await two.ask('#D010C0'); assert.ok(is(two, '#D010C0'));
  assert.equal(await one.ask('#C01018'), first, 'both games begin with the same carrier, or this test shows nothing');
  const red = await two.ask('#C01018');
  assert.ok(is(two, '#C01018'), 'the second game was told it held red, and still showed magenta');
  assert.notEqual(red, first);
  const before = two.shows.size; await two.ask('#C01018'); assert.equal(two.shows.size, before, 'the same colour again takes the carrier that has it');
});

// After a reload of the addon, or in a new game that got the number of an earlier one, the notes are still there and nothing is
// loaded: a note counts only for a carrier that the addon itself says it has loaded.
test('notes from before a reload, or of an earlier game with the same number, are not believed', { skip: !GAME && 'needs the game files' }, async () => {
  const [A, B, C] = ['#2040D0', '#20C040', '#E0A010'], held = (g, key, c) => [71, 98].some(f => g.shows.get(key)?.startsWith(flatBlock(f, [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))).toString('hex')));
  const showing = (g, c) => [...g.shows.keys()].filter(k => held(g, k, c));
  const before = game(process.pid); for (const c of [A, B]) await before.ask(c);
  const loaded = before.shows.size; await before.ask(B); assert.equal(before.shows.size, loaded, 'control: without a reload the note is used');
  const after = game(process.pid); assert.equal(after.shows.size, 0);
  // In another order, so that every note names a colour its carrier does not hold.
  for (const [i, c] of [C, B, A, C].entries()) { await after.ask(c); assert.equal(showing(after, c).length, 1, c + ' is shown by one carrier'); assert.equal(after.shows.size, Math.min(i + 1, 3)); }
});

test('the folder of a game that is gone is cleared away, those of running games and others stay', () => {
  const base = path.join(home, 'sweep'); for (const n of ['game-' + process.pid, 'game-999999996', 'donors']) fs.mkdirSync(path.join(base, n), { recursive: true });
  assert.equal(folderOf(base, { s: { h: { pid: process.ppid } } }), path.join(base, 'game-' + process.ppid));
  assert.deepEqual(fs.readdirSync(base).sort(), ['donors', 'game-' + process.pid]);
});
