// Run through the real language globals with a synthetic session; never connect to a game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-recipes-'));
const file = path.join(dir, 'extensions.json');
process.env.AUTEUR_DATA = dir;
const { Engine } = await import('../../mcp/lang/engine.mjs');
const { checks } = await import('../../mcp/lang/modules/extend.mjs');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

let session, engine;
function restart() {
  engine = new Engine();
  engine.hello = async () => ({ ...session, mods_dir: dir });
  engine.bridge.connect = async () => { throw Error('unexpected game access'); };
}
beforeEach(() => {
  fs.writeFileSync(file, JSON.stringify({ format: 1, items: {} }));
  session = { simulator: true, game_build: 42 };
  restart();
});
async function run(code) {
  const r = await engine.run(code);
  assert.equal(r.calls, 0);
  assert.equal(r.ok, true, r.error);
  return r.value;
}
const recipe = {
  name: 'frameSeconds', args: ['frames', 'rate'], summary: 'Convert a frame count to seconds.',
  tags: ['timeline', 'Timing'], prerequisites: ['Use a positive rate'], cleanup: 'Restore the clock.',
  code: '/*private-body*/ return frames / rate', check: '/*private-assertion*/ return await ext.frameSeconds(60, 30) === 2',
  example: '/*private-example*/ return await ext.frameSeconds(20, 10)',
};
const define = (overrides = {}) => 'return await ext.define(' + JSON.stringify({ ...recipe, ...overrides }) + ')';
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));

test('legacy scripts still define, call, inspect and remove; new lookup counts as a language operation', async () => {
  // The module's game checks (in: ['game']) save a call that changes the game: they run in the live suite, not here.
  const offline = checks.filter(c => !c.in);
  assert.ok(offline.length >= 2);
  for (const c of offline) {
    const r = await engine.run(c.code);
    assert.equal(r.value, true, r.error);
    assert.ok(r.invoked.includes('ext.list'));
  }
  assert.deepEqual(read().items, {});
});

test('recipes survive a fresh engine; discovery is metadata-only, multiword and build aware', async () => {
  const made = await run(define());
  assert.equal(made.checked, true);
  assert.equal(made.checkedHere, true);
  await run(define({ name: 'otherTiming', check: null, checked: { ok: true }, checkedHere: true }));
  restart();
  const [hit] = await run('return ext.list("TIMING positive restore", { checkedHere: true })');
  assert.equal(hit.name, recipe.name);
  assert.deepEqual(hit.prerequisites, recipe.prerequisites);
  assert.equal(hit.cleanup, recipe.cleanup);
  assert.equal(hit.verification.source, 'author-check');
  assert.equal(hit.verification.where, 'simulator');
  assert.equal(hit.verification.build, '42');
  assert.ok(Date.parse(hit.verification.at));
  assert.equal(hit.verification.exercised, true);
  assert.equal(hit.compatibility, 'checked-here');
  assert.equal((await run('return ext.list("ext.otherTiming", { limit: 1 })'))[0].compatibility, 'untested');
  assert.deepEqual(await run('return ext.list("private-body")'), []);
  assert.doesNotMatch(JSON.stringify(await run('return ext.list()')), /private-/);
  const { api } = await import('../../mcp/lang/modules/extend.mjs?restart');
  assert.ok(api.some(a => a.name === 'ext.frameSeconds' && a.tags.includes('timeline')));
  assert.doesNotMatch(JSON.stringify(api), /private-/);
  assert.equal(await run('return await ext.frameSeconds(125, 25)'), 5);
  session.game_build = '43';
  assert.equal((await run('return ext.list()[0]')).compatibility, 'different-build');
  session = { game_build: '42', simulator: false };
  assert.equal((await run('return ext.list()[0]')).compatibility, 'different-environment');
  assert.deepEqual(await run('return ext.list("", { checkedHere: true })'), []);
  assert.equal((await run(define())).verification.where, 'game');
  session.game_build = 42;
  assert.equal((await run('return ext.list()[0]')).checkedHere, true);
  delete session.game_build;
  assert.equal((await run('return ext.list()[0]')).compatibility, 'unknown-build');
  session = { offline: true };
  const offline = await run(define());
  assert.equal(offline.compatibility, 'offline');
  assert.equal(offline.checkedHere, false);
});

test('skips and caught failures are not evidence; explicit false or failed assertions leave the prior recipe intact', async () => {
  for (const check of ['return true', 'try { await ext.frameSeconds() } catch {} return true']) {
    const made = await run(define({ code: 'throw Error("not ready")', check }));
    assert.equal(made.compatibility, 'not-exercised');
    assert.equal(made.checkedHere, false);
    assert.notEqual(made.checked, true);
  }
  await run(define());
  const before = read();
  for (const check of ['return false', 'await ext.frameSeconds(1,1); await check("wrong", false); return true']) {
    const r = await engine.run(define({ check, code: 'return -1' }));
    assert.match(r.error, /check failed/);
    assert.deepEqual(read(), before);
    assert.equal(await run('return await ext.frameSeconds(25, 5)'), 5);
  }
});

test('a pending check is private; an older result cannot overwrite a newer recipe', async () => {
  await run(define());
  const pending = engine.run(define({ code: 'return -1', check: 'await sleep(75); return await ext.frameSeconds(1,1) === -1' }));
  assert.equal(await run('return await ext.frameSeconds(25, 5)'), 5);
  await run(define({ code: 'return 99', check: null }));
  assert.match((await pending).error, /recipe changed/);
  assert.equal(await run('return await ext.frameSeconds(1, 1)'), 99);
  assert.equal(read().items.frameSeconds.code, 'return 99');
});

test('metadata and source are copies; notes, examples and search strings never execute', async () => {
  const note = 'throw Error("text only")';
  await run(define({ cleanup: note, example: note, check: null, code: note }));
  await run(`
    const hit = ext.list("throw")[0], src = ext.source("ext.frameSeconds");
    hit.tags.push("spoof"); src.args[0] = "spoof"; src.prerequisites[0] = "spoof";
  `);
  const src = await run('return ext.source("frameSeconds")');
  assert.deepEqual(src.tags, recipe.tags);
  assert.deepEqual(src.args, recipe.args);
  assert.deepEqual(src.prerequisites, recipe.prerequisites);
  assert.equal(src.code, note);
  assert.deepEqual(await run('return ext.list(".*")'), []);
  assert.equal(await run('return ext.remove("ext.frameSeconds")'), true);
  assert.equal(await run('return ext.remove("constructor")'), false);
  assert.deepEqual(read().items, {});
});

test('invalid input is rejected before running a check; search has bounded results and supports clearing', async () => {
  for (const bad of [{ prerequisites: [''] }, { tags: Array(9).fill('x') }, { tags: [1] }, { cleanup: 'x'.repeat(513) },
    { summary: 'x'.repeat(513) }, { name: 'toJSON' }, { name: 'then' }, { name: 'list' }]) {
    const r = await engine.run(define({ ...bad, check: 'throw Error("should not run")' }));
    assert.match(r.error, /ext.define:/);
    assert.doesNotMatch(r.error, /check failed/);
  }
  assert.deepEqual(read().items, {});
  for (const code of ['ext.list("", { limit: 26 })', 'ext.list("", { limit: -1 })', 'ext.list("x".repeat(161))'])
    assert.match((await engine.run(code)).error, /ext.list:/);
  for (let i = 0; i < 10; i++) await run(define({ name: 'take' + i, check: null }));
  assert.equal((await run('return ext.list("timeline")')).length, 8);
  assert.equal((await run('return ext.list("timeline", { limit: 2 })')).length, 2);
  assert.equal((await run('return ext.list()')).length, 10);
});

test('external edits survive stale writers and invalidate checks; legacy and malformed files are never promoted', async () => {
  await run(define());
  const data = read();
  data.items.frameSeconds.code = 'return 7';
  data.items.legacy = { ...recipe, name: 'legacy', checked: { ok: true, build: 42, at: new Date().toISOString() } };
  data.items.edited = { ...data.items.frameSeconds, name: 'edited', checked: { ...data.items.frameSeconds.checked, where: 'game' } };
  fs.writeFileSync(file, JSON.stringify(data));
  assert.match((await engine.run('return ext.remove("frameSeconds")')).error, /changed outside/);
  assert.equal(await run('return await ext.frameSeconds(60, 30)'), 2);
  assert.deepEqual(read(), data);
  assert.deepEqual(fs.readdirSync(dir), ['extensions.json']);
  restart();
  const rows = await run('return ext.list()');
  assert.deepEqual(rows.map(x => x.compatibility), ['changed', 'legacy', 'changed']);
  assert.equal(rows[1].verification.where, 'unknown');
  assert.ok(rows.every(x => !x.checkedHere));
  assert.equal(await run('return await ext.legacy(21, 3)'), 7);
  fs.writeFileSync(file, '{');
  restart();
  assert.match((await engine.run(define())).error, /Cannot read extensions/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{');
});
