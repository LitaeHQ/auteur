// node --test tools/tests/check-luck.test.mjs
// No new check depends on luck where its text shows it, and the ones that do can only become fewer. No game.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { luckOf, worse, foundIn, gameChecks, strangers, hasNative, KNOWN } from '../lib/check-luck.mjs';

test('long fixed waits are found, and waiting for a condition is not one', () => {
  assert.deepEqual(luckOf({ code: 'await sleep(2000); await sleep(900); return true' }), { waitsMs: 2900 });
  assert.equal(luckOf({ code: 'await sleep(2000); return true' }), null);
  assert.equal(luckOf({ code: 'while (!await done()) { await sleep(3000); } return true' }), null);
  assert.equal(luckOf({ code: 'await until(async () => await done(), { timeout: 9000 }); return true' }), null);
  assert.equal(luckOf({ code: 'await sleep(9000); return !await me.vehicle()', waits: 'nobody may get in for nine seconds' }), null);
});
test('pictures that are compared are fresh ones', () => {
  assert.deepEqual(luckOf({ code: 'const a = await shot({ save: "a.png" }), b = await shot({ save: "b.png", fresh: true }); return vision.diff(a, b).changed > 9' }), { stale: true });
  assert.equal(luckOf({ code: 'const a = await shot({ focus: car }), b = await shot({ fresh: true }); return vision.diff(a, b).changed > 9' }), null);
  assert.equal(luckOf({ code: 'return !!(await shot({ maxWidth: 640 }))' }), null);
});
test('a picture after another hour or weather waits for the light', () => {
  assert.deepEqual(luckOf({ code: 'await game.setClock(21, 0); const p = await shot(); return !!p' }), { light: true });
  assert.equal(luckOf({ code: 'await game.setClock(21, 0); await cam.steady(); const p = await shot(); return !!p' }), null);
  assert.equal(luckOf({ code: 'const w = await game.weather(); const p = await shot(); return !!p' }), null);
});
test('what is known may stay as it is and not grow', () => {
  assert.equal(worse({ a: { waitsMs: 3000 } }, { a: { waitsMs: 3000 } }).length, 0);
  assert.equal(worse({ a: { waitsMs: 3100 } }, { a: { waitsMs: 3000 } }).length, 1);
  assert.equal(worse({ b: { light: true } }, { a: { light: true } }).length, 1);
});
test('no check of the language depends on more luck than is on the list', async () => {
  assert.deepEqual(worse(foundIn(await gameChecks()), JSON.parse(fs.readFileSync(KNOWN, 'utf8'))), []);
});

test('every native a check names is one of this game', async t => {
  const has = await hasNative(); if (!has) return t.skip('the list of natives is not here');
  assert.deepEqual(strangers([{ name: 'a', code: 'await native.call("GET_ENTITY_ROLL", e); await e.$.GET_ENTITY_COORDS(false); await native.batch([["GET_ENTITY_ROLLS", e]]); me.bone("SKEL_HEAD")' }], has).map(x => x.match(/native (\w+)/)[1]), ['GET_ENTITY_ROLL', 'GET_ENTITY_ROLLS']);
  assert.deepEqual(strangers(await gameChecks(), has), []);
});
