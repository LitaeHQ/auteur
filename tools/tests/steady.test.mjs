// node --test tools/tests/steady.test.mjs
// cam.steady on a made-up light: it waits out a change, does not take a slow drift for rest, and gives up aloud.
import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '../../mcp/lang/modules/steady.mjs';

function scene(light, t) {
  const at = { now: 0 }; t.mock.method(Date, 'now', () => at.now);
  const { into: { cam } } = install({ GtaError: Error, sleep: async ms => { at.now += ms; },
    globals: { shot: async ({ attach, save }) => { assert.ok(attach !== false && attach !== undefined || save, 'shot refuses a picture that is neither attached nor saved'); at.now += 40; return { level: at.now, saved: save }; }, vision: { tones: (p, [l]) => ({ mean: light(p.level, l) }) } } });
  return cam.steady;
}
const grey = v => [v, v, v];

test('it waits until a change is over', async t => {
  const r = await scene(ms => grey(ms < 3000 ? ms / 20 : 150), t)();
  assert.equal(r.state, 'verified'); assert.ok(r.tookMs >= 3400 && r.tookMs < 5200, String(r.tookMs));
});
test('a light that stands is steady within a second', async t => { const r = await scene(() => grey(90), t)(); assert.ok(r.steady && r.tookMs < 1000, String(r.tookMs)); });
test('a slow drift is no rest, although each picture is like the one before', async t => { const r = await scene(ms => grey(ms / 150), t)({ timeout: 4 }); assert.equal(r.state, 'partial'); assert.match(r.reason, /still changes/); });
test('what moves outside the box does not count', async t => {
  const light = (ms, left) => grey(left > 0.6 ? ms % 200 : 80);
  assert.equal((await scene(light, t)({ timeout: 3 })).steady, false); t.mock.restoreAll();
  assert.equal((await scene(light, t)({ box: [0, 0, 0.5, 1] })).steady, true);
});
test('impossible requests are refused', async t => { const s = scene(() => grey(1), t); for (const o of [{ box: [0, 0, 2, 1] }, { within: 0 }, { timeout: 100 }]) await assert.rejects(s(o), /cam\.steady/); });
