import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cut, saveWhole } from '../../mcp/cut.mjs';
import { awaitable } from '../../mcp/lang/awaitable.mjs';
import { textForOptions } from '../../mcp/lang/options.mjs';
import { ser } from '../../mcp/lang/engine.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const facts = fs.existsSync(new URL('../../mcp/knowledge/data/facts.json', import.meta.url));
const host = new LanguageHost(), run = code => host.run(code, { timeoutMs: 60000 });
// No game, also when one runs on this computer.
process.env.AUTEUR_PIPE = '\\\\.\\pipe\\auteur-small-traps-nobody';
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'small-traps-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('facts.find takes kind and kinds, and refuses one that does not exist', { skip: !facts }, async () => {
  const r = await run('const k = async o => (await facts.find("chair", o)).map(h => h.kind); return [await k({ kind: "object" }), await k({ kinds: ["object"] }), await k({ kind: "objects" }), await k("object")]');
  assert.ok(r.ok, r.error);
  for (const kinds of r.value) assert.ok(kinds.length && kinds.every(k => k === 'object'), JSON.stringify(r.value));
  assert.match((await run('return await facts.find("chair", { kind: "furniture" })')).error, /no kind "furniture".*Kinds:.*object/s);
  assert.match((await run('return (await facts.find("chair", { sort: "x" })).length')).error, /no option "sort"/);
});

test('"awning" is no object, and the answer says where it is', { skip: !facts }, async () => {
  const r = await run('return await facts.find("awning", { kinds: ["object"] })');
  assert.deepEqual(r.value, []);
  assert.match(r.logs.join('\n'), /no object fits "awning".*building.*placement/s);
});

test('a text where options go is the words, or an error, never its letters', { skip: !facts }, async () => {
  assert.match((await run('return await anim.scenarios("piano")')).error, /No kind of scenario is known by the words "piano"/);
  assert.match((await run('return await spawn.vehicle("sultan", "fast")')).error, /options.*"fast"/s);
  const f = async (where, { kinds, limit } = {}) => 0, g = async (where, { at } = {}) => 0, told = [];
  assert.deepEqual(textForOptions(f, ['x', 'ped'], () => told.push(1)), ['x', { kinds: 'ped' }]);
  textForOptions(g, ['x', 'here'], (i, got, takes) => told.push([i, got, takes]));
  assert.deepEqual(told, [[1, 'here', ['at']]]);
});

test('entity(...) can be caught, awaited and finished', async () => {
  for (const name of ['nobody-has-this-name', '0x1234:0x1']) {
    const r = await run(`let done = false; const a = await entity(${JSON.stringify(name)}).catch(() => "caught"); await entity(${JSON.stringify(name)}).finally(() => { done = true }).catch(() => {}); return [typeof a, done]`);
    assert.ok(r.ok, r.error); assert.equal(r.value[1], true);
  }
  const thing = awaitable({ a: 1 }, async () => 7);
  assert.deepEqual(Object.keys(thing), ['a']); assert.equal(await thing, 7);
  assert.equal(await awaitable({}, async () => { throw Error('no'); }).catch(e => e.message), 'no');
});

test('a cut says its length and where the whole is', t => {
  assert.match(ser('z'.repeat(7000)), /cut: 6000 of 7000 characters/); assert.equal(ser('z'.repeat(7000), 0, true).length, 7000);
  const dir = tmp(t), long = 'x'.repeat(500);
  assert.equal(cut('short', 100, { how: 'me' }), 'short');
  const said = cut(long, 100, { how: 'me', save: w => saveWhole(w, dir) }), file = /the whole is in (.+?\.json)\./.exec(said)[1];
  assert.match(said, /\(cut: me shows the first 100 of 500 characters/); assert.equal(fs.readFileSync(file, 'utf8'), long);
  assert.match(cut(long, 100, { how: 'me', save: () => { throw Error('disk full'); } }), /could not be written.*disk full/);
  assert.match(fs.readFileSync(new URL('../../mcp/server.mjs', import.meta.url), 'utf8'), /cut\(pretty, 14000, \{ how: 'the server'/);
});

test('gta-run says that it cut, and --out writes all of it', t => {
  const out = path.join(tmp(t), 'whole.json'), tool = fileURLToPath(new URL('../gta-run.mjs', import.meta.url));
  const go = (...a) => spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8', env: process.env, windowsHide: true });
  const r = go('return "y".repeat(9000)', '--out', out);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /\(cut: gta-run shows the first 6000 of 9002 characters/); assert.ok(r.stdout.includes(out));
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).length, 9000);
  assert.equal(go('return 1', '--out').status, 2);
  // Long lists and texts inside a result: whole in the file, and said where the server shortens them.
  assert.equal(go('return Array.from({ length: 700 }, (_, i) => i)', '--out', out).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).length, 700);
});
