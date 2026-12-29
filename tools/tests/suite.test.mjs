// node --test tools/tests/suite.test.mjs
// How a whole run in the game is divided, taken up again and judged, and what counts as left behind. No game.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planOf, nextChunk, claim, release, readResults, openChunks, verdict } from '../lib/suite-plan.mjs';
import { READ, HOLD, GO, PLACES, differences, repairOf, saidOf, placeOf, profileOf } from '../lib/world-keeper.mjs';

const here = { pos: [0, 0, 5], heading: 10, health: 200, model: '1', wanted: 0, cap: 0, weather: '7', weatherNext: '7', weatherHeld: true, clock: 720, playersView: true, tint: -1, visible: true, frozen: false, fadedIn: true, vehicle: null, jobs: ['world:population'], made: [], fx: [] };
const names = (a, b) => differences(a, b).filter(d => !d.quiet).map(d => d.what);
const parses = code => new (Object.getPrototypeOf(async () => {}).constructor)(code);

test('a world left as it was found is no difference, and small stirrings of it are none either', () => {
  assert.deepEqual(differences(here, structuredClone(here)), []);
  assert.deepEqual(differences(here, { ...here, pos: [1, 1, 5], heading: 5, clock: 721 }), []);
  assert.deepEqual(differences({ ...here, clock: 1439 }, { ...here, clock: 0 }), []);
});

test('everything a check can leave is named, and what is put back for it is a script that parses', () => {
  const left = { ...here, pos: [40, 0, 5], heading: 200, health: 90, model: '2', wanted: 2, cap: 5, weather: '8', weatherNext: '9', weatherHeld: false, clock: 1380, playersView: false, tint: 4, visible: false, frozen: true, fadedIn: false, vehicle: '0x1:0x2', jobs: ['mine'], made: ['0x3:0x4'], fx: ['fx:1'] };
  const diff = differences(here, left);
  for (const w of ['place', 'health', 'model', 'stars', 'weather', 'hold on the weather', 'clock', 'playersView', 'tint', 'visible', 'frozen', 'fadedIn', 'in a vehicle', 'things', 'jobs', 'effects']) assert.ok(names(here, left).includes(w), w);
  // What the run itself holds is put back without blaming the check.
  assert.deepEqual(diff.filter(d => d.quiet).map(d => d.what), ['heading', 'limit of stars', 'jobs of the run']);
  assert.match(saidOf(diff), /the player 40 m away/);
  const fix = repairOf(diff, here, 'stage'); parses(fix);
  for (const w of [/stopJob\("mine"\)/, /cam\.release/, /me\.leave/, /0x3:0x4/, /world\.population/, /PAUSE_CLOCK/, /freeze: true/]) assert.match(fix, w);
  assert.equal(repairOf([], here, 'stage'), null);
});

test('the scripts of the run parse, for each place', () => { for (const c of [READ, HOLD, ...Object.keys(PLACES).map(GO)]) parses(c); });

test('a check goes to the game and place its text asks for, unless it says so itself', () => {
  assert.deepEqual([profileOf({ code: 'await shot({})' }), profileOf({ code: 'return (await capture.status()).outDir' }), profileOf({ code: 'await me.pos()' }), profileOf({ code: 'await shot()', profile: 'state' })], ['look', 'state', 'state', 'look'].with(3, 'state'));
  assert.deepEqual([placeOf({ code: 'await me.goto("Boone Speedway"); ' }), placeOf({ code: 'await me.pos()' }), placeOf({ code: 'await me.goto("Boone Speedway")', place: 'stage' })], ['track', 'stage', 'stage']);
});

const CHECKS = Array.from({ length: 60 }, (_, i) => ({ name: 'c' + i, module: i === 7 ? 'story' : 'm' + i % 9, code: i % 5 ? 'await me.pos()' : 'await shot()', ...(i % 7 === 0 && { place: 'track' }) }));

test('every check is in one chunk, a chunk is of one game and one place, and what changes the story comes last', () => {
  const chunks = planOf(CHECKS, { times: Object.fromEntries(CHECKS.map((c, i) => [c.name, 1000 * (i % 30)])) });
  assert.deepEqual(chunks.flatMap(c => c.checks).sort(), CHECKS.map(c => c.name).sort());
  const by = new Map(CHECKS.map(c => [c.name, c]));
  for (const c of chunks) for (const n of c.checks) assert.deepEqual([profileOf(by.get(n)), placeOf(by.get(n))], [c.profile, c.place]);
  assert.ok(chunks.at(-1).checks.includes('c7') && chunks.at(-1).last);
});

test('two games share the work: each takes what it can do, stays where it is, and nothing is taken twice', () => {
  const chunks = planOf(CHECKS), open = new Set(chunks.map(c => c.id)), seen = [], at = { look: null, state: null };
  for (let turn = 0; open.size && turn < 200; turn++) for (const profile of ['look', 'state']) {
    const c = nextChunk(chunks, open, { profile, place: at[profile] }); if (!c) continue;
    assert.ok(profile === 'look' || c.profile === 'state');
    const near = chunks.some(x => open.has(x.id) && x.profile === c.profile && x.last === c.last && x.place === at[profile]);
    if (near) assert.equal(c.place, at[profile]);
    open.delete(c.id); seen.push(c.id); at[profile] = c.place;
  }
  assert.equal(seen.length, chunks.length); assert.equal(new Set(seen).size, chunks.length);
});

test('what failed the last time, or never ran, comes first, and still nothing is left out', () => {
  const plain = planOf(CHECKS), late = plain.filter(c => c.profile === 'state' && !c.last).at(-1).checks[0], chunks = planOf(CHECKS, { doubt: new Set([late]) });
  assert.ok(nextChunk(chunks, new Set(chunks.map(c => c.id)), { profile: 'state', place: null }).checks.includes(late));
  assert.deepEqual(chunks.flatMap(c => c.checks).sort(), plain.flatMap(c => c.checks).sort());
});

test('a player who died is waited for before anything else is put back', () => {
  const dead = { ...here, health: 0, clock: 780, pos: [900, 0, 5] }, fix = repairOf(differences(here, dead), here, 'stage'); parses(fix);
  assert.ok(fix.indexOf('"death"') > 0 && fix.indexOf('"death"') < fix.indexOf('"clock"'));
  assert.ok(!repairOf(differences(here, { ...here, health: 60 }), here, 'stage').includes('"death"'));
  // The game goes on to a later hour and another place when it wakes them up, which the reading before that could not say.
  const only = repairOf(differences(here, { ...here, health: 0 }), here, 'stage');
  for (const w of ['clock', 'weather', 'place', 'health']) assert.ok(only.includes(`"${w}"`), w);
});

test('a chunk is taken once; one whose taker is gone can be taken again', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-suite-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(claim(dir, 1), true); assert.equal(claim(dir, 1), false);
  release(dir, 1); assert.equal(claim(dir, 1, 2 ** 22 + 1), true); assert.equal(claim(dir, 1), true);
});

test('a run goes on after a stop, and is green only when every check passed and left nothing', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-suite-')), file = path.join(dir, 'results.jsonl'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const chunks = [{ id: 0, checks: ['a', 'b'] }, { id: 1, checks: ['c'] }], put = (...l) => fs.appendFileSync(file, l.map(x => typeof x === 'string' ? x : JSON.stringify(x) + '\n').join('')), now = () => verdict(chunks, readResults(file));
  put({ session: 's1', profile: 'look' }, { began: 'a', session: 's1' }, { check: 'a', session: 's1', profile: 'look', result: 'pass', ms: 1500 }, { began: 'b', session: 's1' }, { interrupted: 'b', session: 's1', why: 'the game went away' });
  assert.deepEqual([...openChunks(chunks, readResults(file).results)], [0, 1]);
  assert.deepEqual([now().green, now().open, now().interrupted, now().sessions], [false, 2, 1, 1]);
  put({ check: 'b', result: 'pass', ms: 500 }, '{"check":"c","resu');   // the process was ended in the middle of a line
  assert.equal(now().open, 1);
  put('\n', { check: 'c', result: 'leak', left: 'x' }); assert.deepEqual([now().green, now().leaked, now().open], [false, 1, 0]);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"leak"', '"pass"')); assert.deepEqual([now().green, now().checkS], [true, 2]);
});

test('a check under which the game ends three times has failed', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'suite-')), 'results.jsonl'), put = n => fs.writeFileSync(file, Array.from({ length: n }, () => JSON.stringify({ interrupted: 'x: y #2', session: 's', why: 'gone' })).join('\n') + '\n');
  try { put(2); assert.equal(readResults(file).results.size, 0); put(3); const r = readResults(file).results.get('x: y #2'); assert.equal(r.result, 'fail'); assert.equal(r.name, 'x: y'); } finally { fs.rmSync(path.dirname(file), { recursive: true }); }
});

test('a copy of the code holds what a run reads, and nothing written in it reaches the original', async () => {
  const { freeze } = await import('../lib/frozen-copy.mjs'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frozen-')), from = path.join(tmp, 'a'), to = path.join(tmp, 'b');
  try {
    for (const [f, text] of [['mcp/x.mjs', 'one'], ['mcp/data/seen.json', '{}'], ['mcp/data/big.bin', 'b'.repeat(3e6)], ['mcp/knowledge/big.bin', 'a'.repeat(3e6)], ['tools/check/y.mjs', 'two'], ['addon/build/Auteur.asi', 'addon'], ['addon/build/other.obj', 'no'], ['docs/a.md', 'no']]) { fs.mkdirSync(path.dirname(path.join(from, f)), { recursive: true }); fs.writeFileSync(path.join(from, f), text); }
    const r = freeze(from, to);
    assert.equal(r.linked, 1); assert.equal(fs.readFileSync(path.join(to, 'tools/check/y.mjs'), 'utf8'), 'two'); assert.ok(!fs.existsSync(path.join(to, 'docs'))); assert.ok(!fs.existsSync(path.join(to, 'addon/build/other.obj')));
    fs.writeFileSync(path.join(to, 'mcp/x.mjs'), 'changed'); fs.writeFileSync(path.join(to, 'mcp/data/big.bin'), 'changed'); fs.rmSync(to, { recursive: true });
    assert.equal(fs.readFileSync(path.join(from, 'mcp/x.mjs'), 'utf8'), 'one'); assert.equal(fs.statSync(path.join(from, 'mcp/data/big.bin')).size, 3e6); assert.equal(fs.statSync(path.join(from, 'mcp/knowledge/big.bin')).size, 3e6);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
