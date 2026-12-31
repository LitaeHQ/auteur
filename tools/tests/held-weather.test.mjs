// node --test tools/tests/held-weather.test.mjs
// A weather that is held stays held when another one is set, and an impossible request changes nothing. The game here is a stand-in
// that lets a held weather go whenever a weather is set, as the real one does (measured on December 27).
import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from '../../mcp/lang/modules/scene_state.mjs';

const joaat = s => { let h = 0; for (const c of s.toLowerCase()) { h = (h + c.charCodeAt(0)) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; } h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0; };
function scene(frozen) {
  const game = { now: joaat('SUNNY'), frozen, writes: 0 };
  const calls = async list => list.map(({ name, args }) => {
    if (/^GET_(PREV|NEXT)_WEATHER_TYPE_HASH_NAME$/.test(name)) return game.now;
    game.writes++; if (name === 'SET_WEATHER_TYPE') { game.now = args[0]; game.frozen = false; }
    return 0;
  });
  const call1 = async (name, on) => { assert.equal(name, '_SET_WEATHER_TYPE_FROZEN'); game.writes++; game.frozen = on; };
  const op = async (name, p) => { assert.equal(name, 'weather.hold'); game.hold = p.on ? p.weather : null; };
  const globals = { world: { field: async () => ({ value: game.frozen ? 1 : 0 }) }, facts: { query: async () => [] } };
  const made = install({ call1, calls, op, me: {}, sleep: async () => {}, globals, GtaError: Error });
  const { weather, restore } = made.into?.game ?? made.globals?.game ?? made.game; return { game, weather, restore };
}

test('a held weather stays held, a free one stays free, and true and false are both set', async () => {
  for (const [stood, freeze, after] of [[true, undefined, true], [false, undefined, false], [true, false, false], [false, true, true]]) {
    const { game, weather } = scene(stood), r = await weather('OVERCAST', { freeze });
    assert.deepEqual([game.now, game.frozen, r.frozen, r.state, game.hold], [joaat('OVERCAST'), after, after, 'verified', after ? joaat('OVERCAST') : null]);
  }
});

test('an impossible freeze is refused before anything changes', async () => {
  const { game, weather } = scene(true);
  await assert.rejects(weather('OVERCAST', { freeze: 'maybe' }), /freeze/);
  assert.deepEqual([game.now, game.frozen, game.writes], [joaat('SUNNY'), true, 0]);
});

test('a restore holds a weather that was held, and leaves a free one free', async () => {
  for (const stood of [true, false]) {
    const { game, restore } = scene(stood), snap = { clock: {}, player: {}, weather: { name: 'SUNNY', hash: joaat('SUNNY'), held: stood } };
    game.now = joaat('RAIN'); game.frozen = false;
    const r = await restore(snap, { only: ['weather'] });
    assert.deepEqual([game.now, game.frozen, r.state, game.hold], [joaat('SUNNY'), stood, 'verified', stood ? joaat('SUNNY') : null]);
  }
});
