// node --test tools/tests/scene-looks.test.mjs
// No game, catalog or capture helper. Use the real weather module with synthetic getter replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../../mcp/lang/engine.mjs';
import { byName } from '../../mcp/lang/api.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install, checks } from '../../mcp/lang/modules/lighting.mjs';
import { install as sceneState, sameWeather } from '../../mcp/lang/modules/scene_state.mjs';
import { joaat } from '../../mcp/natives.mjs';

function fixture() {
  const f = { time: '10:47', hash: joaat('AM_SUNNY_W'), next: null, writes: [], sleeps: [], images: [] };
  const globals = {
    game: {
      clock: async () => {
        const [hours, minutes] = f.time.split(':').map(Number);
        return { hours, minutes };
      },
      setClock: async (h, m) => {
        f.time = [h, m].map(n => String(n).padStart(2, '0')).join(':');
        f.writes.push(f.time);
        f.onClock?.();
      },
    },
    facts: { query: async () => ['AM_SUNNY', 'AM_SUNNY_W', 'AM_THUNDER_STORM'].map(name => ({ name })) },
    capture: {
      async observe({ frames, previous, region }) {
        assert.equal(previous, f.images.at(-1));
        assert.equal(frames, 1);
        const image = f.images.length + 1;
        const frame = { image, fresh: true, issues: [], tones: { median: [45, 50, 105, 135][image - 1] } };
        if (previous) frame.delta = { fromImage: image - 1, poseChanged: false };
        const report = { state: 'captured', frames: [frame], region };
        f.images.push(report);
        f.onImage?.(report, frame);
        return report;
      },
    },
  };
  const op = async () => ({});  // weather.hold of the addon: held-weather.test.mjs looks at it
  const ctx = { globals, op, GtaError: Error, sleep: async ms => { f.sleeps.push(ms); f.onSleep?.(); }, calls: async rows => {
    return rows.map(({ name, args }) => {
      if (name === 'GET_PREV_WEATHER_TYPE_HASH_NAME') return f.hash;
      if (name === 'GET_NEXT_WEATHER_TYPE_HASH_NAME') return f.next ?? f.hash;
      if (name === 'CLEAR_OVERRIDE_WEATHER' || name === 'CLEAR_WEATHER_TYPE_PERSIST') return;
      assert.equal(name, 'SET_WEATHER_TYPE');
      f.hash = args[0];
      f.writes.push(f.hash);
      f.onWeather?.();
    });
  } };
  Object.assign(globals.game, sceneState(ctx).into.game, install(ctx).into.game);
  return Object.assign(f, { ctx, game: globals.game });
}

test('Engine.run: discover, plan, compare three fixed views, choose nearest median, restore only clock and weather', async t => {
  assert.match(byName.get('game.lightStudy').summary, /semantic/);
  const f = fixture();
  const engine = new Engine();
  engine.hello = async () => ({ pid: 123 });
  const plan = await engine.run('return game.lightPlan()');
  assert.equal(plan.ok, true, plan.error);
  assert.equal(plan.value.length, 6);
  assert.equal(plan.calls, 0);
  assert.ok(plan.invoked.includes('game.lightPlan'));
  // A second engine gets the same public language but deterministic clock, weather and images.
  const runner = new Engine();
  runner.hello = engine.hello;
  t.mock.method(MODULES.find(m => m.name === 'lighting'), 'install', () => install(f.ctx));
  // The example in the help is several hours of one day, by the clock alone.
  const hours = (await runner.run(byName.get('game.lightStudy').example)).value;
  assert.equal(hours.state, 'verified', hours.stopped);
  assert.deepEqual(hours.takes.map(x => x.look), ['07:00', '10:00', '12:00', '15:00', '18:00', '19:30'].map(time => ({ name: time, time })));
  assert.equal(hours.restore.time, '10:47');
  f.images.length = 0;
  const result = await runner.run('return await game.lightStudy(["dawn", "golden-hour", "neon-rain"], { region: [0.25, 0.2, 0.75, 0.85], targetLuma: 120 })');
  assert.equal(result.ok, true, result.error);
  assert.ok(result.invoked.includes('game.lightStudy'));
  const r = result.value;
  assert.equal(r.state, 'verified');
  assert.equal(r.semanticVerdict, null);
  assert.equal(r.baseline.frame.image, 1);
  assert.deepEqual(r.takes.map(x => x.frame.image), [2, 3, 4]);
  assert.ok(r.takes.every(x => x.ok && x.start.time === x.look.time && x.end.time === x.look.time));
  assert.deepEqual(r.nearest, { look: { name: 'golden-hour', time: '18:15', weather: 'SUNNY' }, image: 3, median: 105, error: 15 });
  assert.equal(r.restore.hash, joaat('AM_SUNNY_W'));
  assert.equal(r.restore.time, '10:47');
  assert.deepEqual(f.writes.slice(-2), [joaat('AM_SUNNY_W'), '10:47']);
  assert.ok(f.images.every(x => x.region.join(',') === '0.25,0.2,0.75,0.85'));
});

test('plan validates every item and the whole capture contract before any game changes', async () => {
  const f = fixture();
  const { lightStudy, lightPlan } = f.game;
  for (const bad of [undefined, [], Array(2), Array(7).fill('dawn'), 'toString', 'Dusk', ['dawn', { time: '06:00' }],
    ['dawn', { time: '24:00', weather: 'FOG' }], ['noon', { time: '05:70', weather: 'RAIN' }],
    { time: '01:05', weather: 'fake' }, { time: '01:05', freeze: true }]) await assert.rejects(lightStudy(bad), /Lighting:/);
  for (const opts of [{ targetLuma: NaN }, { settleMs: 0 }, { take: true }, { take() {}, targetLuma: 25 },
    { region: [0, 0, 0, 1] }, { region: [0, 0, , 1] }, { restore: false }]) await assert.rejects(lightStudy('dawn', opts), /Lighting:/);
  assert.deepEqual(lightPlan({ preset: 'dawn', time: '05:17', weather: 'rain' }), [{ name: 'dawn', time: '05:17', weather: 'RAIN' }]);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.images, []);
});

test('weather matching accepts known seasonal variants, not substrings or a different explicit variant', async () => {
  assert.equal(sameWeather('THUNDER', 'AM_THUNDER_STORM'), true);
  assert.equal(sameWeather('SUNNY', 'AM_SUNNY_W'), true);
  for (const pair of [['AM_SUNNY', 'AM_SUNNY_W'], ['OVERCAST', 'OVERCASTDARK'], ['OVERCAST', 'AM_OVERCAST_DARK'], ['RAIN', 'AM_DRAIN']])
    assert.equal(sameWeather(...pair), false);
  const f = fixture();
  f.onWeather = () => { if (f.hash === joaat('OVERCAST')) f.hash = joaat('OVERCASTDARK'); };
  assert.equal((await f.game.weather('OVERCAST')).state, 'partial');
  const r = await f.game.lightStudy('soft');
  assert.equal(r.state, 'partial');
  assert.match(r.stopped, /did not settle/);
  assert.equal(f.images.length, 1);
  assert.equal(r.restore.state, 'verified');
});

test('bad baseline or transition stops before writes; failed control readback is not a snapshot', async () => {
  for (const mutate of [f => { f.next = joaat('RAIN'); }, f => { f.hash = 0; }, f => { f.time = '23:60'; },
    f => { f.onImage = r => { r.state = 'partial'; r.stopped = 'helper missing'; }; },
    f => { f.onImage = (_, frame) => { delete frame.tones; }; }]) {
    const f = fixture();
    mutate(f);
    const r = await f.game.lightStudy('noon', { targetLuma: 0 });
    assert.equal(r.state, 'partial');
    assert.equal(r.restore.state, 'not-needed');
    assert.ok(r.stopped);
    assert.deepEqual(f.writes, []);
  }
});

test('rejects camera motion, stale frames and weather drift even after a good take; never ranks an incomplete study', async () => {
  for (const mutate of [(_, x) => { x.delta.poseChanged = true; }, (_, x) => { x.fresh = false; },
    f => { f.hash = joaat('FOG'); }, f => { f.next = joaat('FOG'); }, f => { f.time = '17:00'; }]) {
    const f = fixture();
    f.onImage = (_, frame) => { if (frame.image === 3) mutate(f, frame); };
    const r = await f.game.lightStudy([{ time: '08:00' }, { time: '12:00' }, { time: '18:00' }], { targetLuma: 255 });
    assert.equal(r.state, 'partial');
    assert.equal(r.nearest, null);
    assert.deepEqual(r.takes.map(t => t.ok), [true, false]);
    assert.deepEqual(f.writes, ['08:00', '12:00', '10:47']);
    assert.equal(r.restore.state, 'verified');
  }
});

test('clock tolerance wraps at midnight; checks callback evidence and rejects overlapping studies', async () => {
  const f = fixture();
  const r = await f.game.lightStudy({ time: '23:59' }, { take: async look => {
    await assert.rejects(f.game.lightStudy('dawn'), /another/);
    look.time = '07:00';
    f.time = '00:00';
    return { ok: true, label: 'midnight' };
  } });
  assert.equal(r.state, 'verified');
  assert.equal(r.takes[0].look.time, '23:59');
  assert.equal(r.takes[0].end.time, '00:00');
  for (const take of [() => {}, () => ({ ok: false }), () => ({ ok: 'true' }), () => { throw Error('failed'); }]) {
    const negative = await f.game.lightStudy('dawn', { take });
    assert.equal(negative.state, 'partial');
    assert.equal(negative.restore.state, 'verified');
    assert.equal(f.time, '10:47');
    assert.equal(f.hash, joaat('AM_SUNNY_W'));
  }
  assert.equal(f.images.length, 0);
});

test('recovery attempts both controls, surfaces secondary failures and checks the exact original variant', async () => {
  const f = fixture();
  f.onClock = () => { if (f.time === '06:15') throw Error('set interrupted'); };
  f.onWeather = () => { if (f.hash === joaat('AM_SUNNY_W')) { f.hash = joaat('AM_SUNNY'); throw Error('restore interrupted'); } };
  const r = await f.game.lightStudy('dawn', { take: () => ({ ok: true }) });
  assert.match(r.stopped, /set interrupted/);
  assert.equal(r.state, 'partial');
  assert.equal(r.restore.state, 'partial');
  assert.equal(r.restore.time, '10:47');
  assert.equal(r.restore.hash, joaat('AM_SUNNY'));
  assert.match(r.restore.errors.join(' '), /restore interrupted.*hash not stable/);
  const g = fixture();
  g.onClock = () => { if (g.time === '10:47') g.time = '10:49'; };
  const q = await g.game.lightStudy('noon', { targetLuma: 50 });
  assert.equal(q.takes[0].ok, true);
  assert.equal(q.state, 'partial');
  assert.equal(q.nearest, null);
  assert.match(q.restore.errors[0], /10:49/);
});

test('embedded verifier exercises the same public entry points with local stand-ins', async () => {
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  assert.equal(await new AsyncFunction('game', checks[0].code)(fixture().game), true);
});

test('hours are compared under one sky: weather that the game changes with the hour is set again, once', async () => {
  const f = fixture(), sunny = f.hash;
  f.onClock = () => { if (f.time === '15:00') { f.hash = joaat('OVERCAST'); f.next = joaat('RAIN'); } };
  f.onWeather = () => { f.next = undefined; };
  const r = await f.game.lightStudy(['12:00', '15:00'], { take: async () => ({ ok: true }) });
  assert.equal(r.state, 'verified', r.stopped);
  assert.deepEqual(r.takes.map(t => t.start.hash), [sunny, sunny]);
  assert.equal(f.writes.filter(w => w === sunny).length, 2, 'once for the hour, once when it was put back at the end');
  // A game that changes it again at once is told, not fought.
  const g = fixture();
  g.onClock = g.onWeather = () => { if (g.time === '15:00') g.hash = joaat('OVERCAST'); };
  const no = await g.game.lightStudy(['15:00'], { take: async () => ({ ok: true }) });
  assert.equal(no.state, 'partial');
  assert.match(no.stopped, /did not settle/);
});
