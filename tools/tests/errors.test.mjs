// Every error names the next step. The rule and the wrong scripts are in tools/check/check-errors.mjs and
// tools/lib/wrong-scripts.mjs; here they are held, with what a script engine must live through.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { execFile } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '../..');
const tool = (...args) => new Promise(done => execFile(process.execPath, ['tools/check/check-errors.mjs', ...args], { cwd: root, windowsHide: true, maxBuffer: 1 << 26 }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, text: stdout + stderr })));

test('every error text in the source says something, is short, and leads on', async () => {
  const r = await tool('--texts');
  assert.equal(r.code, 0, r.text);
  const [, language, , addon] = /the language (\d+) of (\d+), the addon (\d+) of/.exec(r.text).map(Number);
  assert.ok(language > 500 && addon > 500, 'the list is not empty: ' + r.text);
});

test('typical wrong scripts work, or their error has a call that runs; so do everyday calls with wrong values', async () => {
  const r = await tool('--quick', '--parts', '2');
  assert.equal(r.code, 0, r.text.slice(-6000));
  const [, good, all, calls] = /scripts: (\d+) of (\d+) good; calls with wrong values: (\d+) of/.exec(r.text).map(Number);
  assert.ok(good === all && all >= 60 && calls >= 500, r.text);
});

test('without a game the next step is status, not another call to the game', async () => {
  process.env.AUTEUR_PIPE = `\\\\.\\pipe\\auteur-nobody-${process.pid}`;
  const { Engine } = await import('../../mcp/lang/engine.mjs'), engine = new Engine();
  for (const code of ['return await me.pos()', 'const car = await spawn.vehicle("sultan");\nreturn await car.pos()']) {
    const r = await engine.run(code, { timeoutMs: 9000 });
    assert.equal(r.ok, false);
    assert.match(r.error, /not running.*Next: call status/s); assert.doesNotMatch(r.error, /Try: /);
  }
});

test('a call nobody waited for may fail without ending the engine or the routines in it', async () => {
  const { LanguageHost } = await import('../../mcp/lang/host.mjs'), host = new LanguageHost();
  await host.start('still-there', 'while (true) await sleep(50)');
  const r = await host.run('Promise.reject(new Error("lost"));\nme.pos();\nreturn 2', { timeoutMs: 5000 });
  assert.equal(r.ok, true); assert.equal(r.value, 2); assert.match(r.logs.join('\n'), /me\.pos \(line 2\).*await/s);
  assert.ok(JSON.stringify(await host.routines()).includes('still-there'));
  await host.stop('still-there');
});

test('texts that only the game gives', async () => {
  const { describe } = await import('../../mcp/lang/mistakes.mjs');
  const say = (text, code, key, given) => describe(Object.assign(new Error(text), { key, given, at: { line: 1 } }), true, { code, sess: { logs: [] }, natives: null, globals: [] });
  assert.match(say('spawn.vehicle("nope") failed: the game refused to spawn it', 'const c = await spawn.vehicle("nope")', 'spawn.vehicle', ['nope']), /no model of that name.*Try: const c = await spawn\.vehicle\("sultan"\)/);
  assert.match(say('the game has been paused for 9 min by the menu, so "x" was given up.', 'await me.pos()', 'me.pos', []), /Try: await game\.resume\(\)/);
  assert.match(say('the game went away while "spawn" was on its way: unknown', 'await spawn.ped("x")', 'spawn.ped', ['x']), /Next: call status/);
  // The very line that failed is never what to try.
  const line = 'return await world.vehicles(100)';
  assert.match(say('something went wrong in there', line, 'world.vehicles', [100]), /Try: return await help\("world\.vehicles"\)/);
  assert.match(say('ped.aim: no gun is out.', 'await guard.aim(me)', 'Ped.aim', []), /Try: await me\.goto\(.*give\("pistol"\).*aim\(/);
  assert.match(say('entity 512 does not exist', 'await car.pos()', 'Entity.pos', []), /Try: return await world\.find\(\)/);
});
