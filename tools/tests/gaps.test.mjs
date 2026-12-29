// The calls for what players ask of themselves, the world and their car (gaps_player, gaps_world, your_car), without the game:
// a stand-in keeps what was set, and one that does not take it has to be told apart from one that does.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as player from '../../mcp/lang/modules/gaps_player.mjs';
import * as world from '../../mcp/lang/modules/gaps_world.mjs';
import * as car from '../../mcp/lang/modules/your_car.mjs';
import * as title from '../../mcp/lang/modules/hud_title.mjs';
import { cannot } from '../../mcp/knowledge/cannot.mjs';

class Entity {} class Ped extends Entity {} class Vehicle extends Entity {}
// deaf: the names of natives that do nothing. dials: false is an addon that cannot read them.
function game({ deaf = [], dials = true, folds = true } = {}) {
  const s = { ammo: false, magazine: false, use: 1, pace: 1, look: -1, vest: true, armour: [0, 0, 0], vision: 'normal', ms: 5000, stopped: false, wind: 3, least: 0, way: 0, level: 0, forced: false, waves: 2, roof: 0, tank: 30, gravity: true };
  const set = {
    _SET_PED_INVENTORY_INFINITE_AMMO: (_, v) => { s.ammo = v; }, SET_PED_INFINITE_AMMO_CLIP: (_, v) => { s.magazine = v; }, _SET_STAMINA_DEPLETION_MULTIPLIER: (_, v) => { s.use = v; }, _GET_STAMINA_DEPLETION_MULTIPLIER: () => s.use,
    _GET_PED_ARMOUR_ON_BODY_PART: (_, b) => s.vest && b === 1 ? s.armour[b] : -1, _GET_PED_MAX_ARMOUR_ON_BODY_PART: (_, b) => s.vest && b === 1 ? 150 : -1, _SET_PED_ARMOUR_TYPE: () => {}, ACTIVATE_PHYSICS: () => {}, _SET_PED_ARMOUR_ZONE_HEALTH: (_, v, b) => { s.armour[b] = v; },
    _SET_THERMAL_VISION_ACTIVE: v => { s.vision = v ? 'heat' : 'normal'; }, GET_USINGSEETHROUGH: () => s.vision === 'heat', GET_TIMECYCLE_MODIFIER_INDEX: () => s.look,
    _GET_PLAYER_SPECIAL_ABILITY_METER: () => s.meter ?? 11, _SET_PLAYER_SPECIAL_ABILITY_METER: (_, n, v) => { s.meter = v * 20; },
    SET_ENTITY_HAS_GRAVITY: (_, v) => { s.gravity = v; },
    GET_MILLISECONDS_PER_GAME_MINUTE: () => s.ms, _SET_MILLISECONDS_PER_GAME_MINUTE: v => { s.ms = v; }, _RESET_MILLISECONDS_PER_GAME_MINUTE: () => { s.ms = 5000; }, PAUSE_CLOCK: v => { s.stopped = v; }, _IS_CLOCK_PAUSED: () => s.stopped, GET_CLOCK_HOURS: () => 13, GET_CLOCK_MINUTES: () => 5, _GET_SUNRISE_TIME: () => 6.5, _GET_SUNSET_TIME: () => 20.25,
    GET_WIND_SPEED: () => s.wind, SET_WIND_SPEED: v => { s.least = Math.max(0, v); }, SET_WIND_DIRECTION: v => { s.way = v; }, _CLEAR_WIND_DIRECTION: () => { s.way = -0.01; }, _SET_GLOBAL_WATER_HEIGHT_OFFSET: v => { s.level = v; }, _OVERRIDE_OCEAN_BEAUFORT_SCALE: (v, on) => { s.waves = v; s.forced = on; },
    GET_RAIN_LEVEL: () => 0, _GET_RAINFALL_FORECAST_IN_HOURS: h => h >= 3 ? 0.4 : 0, _REQUEST_AUTO_SAVE: () => true, _IS_AUTO_SAVE_PENDING: () => true,
    IS_VEHICLE_A_CONVERTIBLE: () => folds, GET_CONVERTIBLE_ROOF_STATE: () => s.roof, LOWER_CONVERTIBLE_ROOF: () => { s.roof = 2; }, RAISE_CONVERTIBLE_ROOF: () => { s.roof = 0; }, _SET_PETROL_LEVEL_FRACTION: (_, v) => { s.tank = v * 60; },
    _FIND_ENTITY_RADIO_SONG_TEXT: () => 'SONG', _FIND_ENTITY_RADIO_ARTIST_TEXT: () => 'ARTIST', _SET_ENTITY_RADIO_VOLUME: () => true,
  };
  const read = () => ({ endlessAmmo: s.ammo, endlessMagazine: s.magazine, pace: s.pace, gravity: s.gravity, waterLevelM: s.level, wavesForced: s.forced, waves: s.waves, windDirectionRad: s.way, windLeastMs: s.least });
  const ctx = { GtaError: Error, round: (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n, sleep: async () => {}, handleOf: async () => '0x1:0x1', Entity, Ped, Vehicle,
    call1: async (name, ...a) => { if (name.startsWith('_RESTORE')) return; assert.ok(set[name], `no such native in the stand-in: ${name}`); return deaf.includes(name) ? undefined : set[name](...a); },
    op: async (name, a) => { if (!dials) throw Error('unknown operation'); return read(); },
    globals: { me: { vehicle: async () => null }, world: { look: async name => { if (deaf.includes('world.look')) return { state: 'failed' }; s.look = name ? 7 : -1; return { state: 'verified' }; } }, wardrobe: { wear: async () => { s.vest = !deaf.includes('wear'); return { on: s.vest ? ['a vest'] : [] }; } }, hud: { label: async id => ({ text: `<${id}>` }) }, native: { call: async () => ({ buffers: { c: { fields: { v: 60 } }, l: { fields: { v: s.tank } } } }) } } };
  const into = m => m.install(ctx).into, a = into(player); Object.assign(ctx.globals.world, into(world).world); const b = into(world), c = into(car);
  const person = Object.assign(new Ped(), a.Ped, a.Entity), auto = Object.assign(new Vehicle(), c.Vehicle), prop = Object.assign(new Entity(), a.Entity);
  ctx.globals.radio = { now: async () => ({ name: 'Radio One' }) };
  return { s, person, auto, prop, me: Object.assign(new Ped(), a.Ped, a.Player), radio: c.radio, ...b };
}

test('what was set is read back, and put back', async () => {
  const g = game();
  assert.deepEqual(await g.person.endless({ ammo: true, magazine: true, stamina: true }), { ammo: true, magazine: true, stamina: true, state: 'verified' });
  assert.equal((await g.person.endless({ ammo: false })).state, 'verified'); assert.equal(g.s.magazine, true);
  assert.deepEqual(await g.person.endless(), { ammo: false, magazine: true, stamina: true, state: 'verified' });
  const a = await g.person.armour(50); assert.equal(a.points, 75); assert.equal(a.max, 150); assert.equal(a.state, 'verified'); assert.equal(a.wore, undefined);
  g.s.vest = false; const b = await g.person.armour(100); assert.equal(b.points, 150); assert.equal(b.wore, 'Body Armor (Black)');
  assert.deepEqual(await g.me.ability(100), { percent: 100, state: 'verified' });
  for (const v of ['night', 'heat', 'normal']) assert.deepEqual(await g.me.vision(v), { vision: v, state: 'verified' });
  assert.deepEqual(await g.prop.gravity(false), { gravity: false, state: 'verified' });
  assert.deepEqual(await g.prop.gravity(), { gravity: false, state: 'verified' });
  assert.deepEqual(await g.game.daySpeed({ dayMinutes: 4, stopped: true }), { dayMinutes: 4, stopped: true, state: 'verified' });
  assert.deepEqual(await g.game.daySpeed('normal'), { dayMinutes: 120, stopped: false, state: 'verified' });
  assert.deepEqual(await g.world.water({ levelM: 3, waves: 9 }), { levelM: 3, waves: 9, state: 'verified' });
  assert.deepEqual(await g.world.water('normal'), { levelM: 0, waves: 'weather', state: 'verified' });
  assert.deepEqual(await g.world.wind({ atLeastKmh: 36, toward: 90 }), { kmh: 10.8, atLeastKmh: 36, toward: 90, state: 'verified' }); assert.equal((await g.world.wind()).toward, 90); assert.equal((await g.world.wind('normal')).atLeastKmh, 0);
  assert.equal((await g.auto.roof('down')).roof, 'down'); assert.equal((await g.auto.fuel(25)).percent, 25);
});
test('what the game does not take is no success', async () => {
  const g = game({ deaf: ['_SET_PED_INVENTORY_INFINITE_AMMO', 'world.look', 'PAUSE_CLOCK', '_SET_GLOBAL_WATER_HEIGHT_OFFSET', 'LOWER_CONVERTIBLE_ROOF', '_SET_PETROL_LEVEL_FRACTION', '_SET_PED_ARMOUR_ZONE_HEALTH', 'SET_ENTITY_HAS_GRAVITY'] });
  assert.match((await g.person.endless({ ammo: true })).reason, /ammo as not endless/);
  for (const r of [await g.me.vision('night'), await g.game.daySpeed({ stopped: true }), await g.prop.gravity(false)]) { assert.equal(r.state, 'failed'); assert.ok(r.reason); }
  for (const r of [await g.world.water({ levelM: 3 }), await g.auto.roof('down'), await g.auto.fuel(10), await g.person.armour(100)]) { assert.equal(r.state, 'partial'); assert.ok(r.reason); }
  const fixed = await game({ folds: false }).auto.roof('down'); assert.equal(fixed.state, 'failed'); assert.match(fixed.reason, /no roof that moves/);
});
test('an addon that cannot read them back says dispatched, not verified', async () => {
  const g = game({ dials: false });
  for (const r of [await g.person.endless({ ammo: true }), await g.prop.gravity(false), await g.world.water({ levelM: 1 })]) assert.equal(r.state, 'dispatched');
  assert.equal((await g.world.water()).state, 'unsupported');
});
test('the sun, the forecast, the save and the song are told in plain values', async () => {
  const g = game();
  assert.deepEqual(await g.game.sun(), { sunrise: '06:30', sunset: '20:15', now: '13:05', up: true });
  const f = await g.game.forecast({ hours: 5 }); assert.deepEqual(f.next, { inHours: 3, at: '16:05' }); assert.equal(f.hours.length, 5);
  assert.equal((await g.game.save()).state, 'verified');
  assert.deepEqual(await g.radio.song(g.auto), { song: '<SONG>', artist: '<ARTIST>', station: 'Radio One', state: 'verified' });
  await assert.rejects(g.radio.song(), /sits in no vehicle/);
});
test('values that make no sense are refused before the game is asked', async () => {
  const g = game();
  for (const f of [() => g.person.endless({}), () => g.person.endless({ amo: true }), () => g.person.endless({ ammo: 'off' }), () => g.person.armour(400), () => g.me.vision('xray'), () => g.game.daySpeed({ dayMinutes: 0 }), () => g.world.wind({ atLeastKmh: 0 }), () => g.world.water({ waves: 13 }), () => g.game.forecast({ hours: 0 }), () => g.auto.roof('sideways'), () => g.auto.fuel(140), () => g.radio.volume(200, g.auto)]) await assert.rejects(f);
});
test('what has a call now is not refused, and what has none still is', () => {
  for (const ask of ['put like 30 flamingos in the hotel lobby', 'my stamina is garbage, max it out', 'let me be the cop for tonight']) assert.equal(cannot(ask), null, ask);
  for (const ask of ['make a lobby for my friends', 'max my stamina skill', 'post that last clip to my family group chat', 'export that clip to my youtube']) assert.ok(cannot(ask), ask);
});
test('a title says what was drawn: its lines, a font that is missing, one that is too wide, one nobody drew', async () => {
  const screen = ({ frames = 5, width = 0.4, fontFound = true } = {}) => { const up = new Map(), hud = title.install({ GtaError: Error, sleep: async () => {}, round: (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n,
    op: async (name, a) => { if (name === 'title.show') { up.set(a.name, a); return { fontFound }; } if (name === 'title.clear') return { cleared: up.delete(a.name) }; return { showing: up.has(a.name), frames, width }; } }).into.hud; return { up, hud }; };
  const { up, hud } = screen(), r = await hud.title('One\nTwo', { at: 'bottom', seconds: 5, fade: [0.5, 1], font: 'typewriter', color: '#FF8000', type: 10 });
  assert.deepEqual(r, { name: 'title', seconds: 5, font: 'Courier New', widthShare: 0.4, state: 'verified' });
  const [a, b] = [...up.values()]; assert.equal(a.rgb, 0xFF8000); assert.deepEqual([a.inMs, a.holdMs, a.outMs, a.letterMs], [500, 3500, 1000, 100]); assert.ok(b.y > a.y && b.y === 0.82);
  await hud.title('One'); assert.equal(up.size, 1); assert.equal((await hud.title(null)).cleared, true); assert.equal(up.size, 0);
  assert.equal((await screen({ frames: 0 }).hud.title('x')).state, 'failed');
  assert.match((await screen({ fontFound: false }).hud.title('x', { font: 'Nope' })).reason, /no font/); assert.match((await screen({ width: 1.3 }).hud.title('x')).reason, /wider/);
  for (const o of [{ at: 'left' }, { at: [2, 0] }, { seconds: 1, fade: 2 }, { color: 'no such' }, { sizes: 1 }]) await assert.rejects(hud.title('x', o));
});
test('cam.focus takes the distance to who is meant, and refuses without a camera', async () => {
  const { install } = await import('../../mcp/lang/modules/cam_focus.mjs'), sent = []; let camera = { exists: true, camId: 7, pos: [0, 0, 1] };
  const { focus } = install({ GtaError: Error, round: v => v, point: async v => v, call1: async (...a) => { sent.push(a); }, globals: { cam: { status: async () => ({ value: camera }) } } }).into.cam;
  assert.deepEqual(await focus([3, 4, 1], { aperture: 1.4 }), { distanceM: 5, aperture: 1.4, state: 'dispatched' });
  assert.deepEqual(sent[0], ['_SET_CAM_FOCUS_DISTANCE', 7, 5]); assert.equal(sent[1][2].struct[0][1], 1.4);
  await focus(null); assert.equal(sent.at(-1)[0], '_CLEAR_CAM_DOF_PARAMS');
  await assert.rejects(focus(2, { fstop: 2 }), /unknown option fstop/); camera = {}; await assert.rejects(focus(2), /no camera/);
});
test('lightning says what it did to a person, and nothing it does not know', async () => {
  for (const [after, state] of [[0, 'verified'], [150, 'dispatched']]) {
    let n = 0; class Ped { async health() { return n++ ? after : 150; } }
    const { world: w } = world.install({ GtaError: Error, round: v => v, sleep: async () => {}, op: async () => null, point: async () => [1, 2, 3], call1: async () => {}, Ped }).into;
    const r = await w.lightning(new Ped()); assert.equal(r.state, state); assert.equal(r.health.after, after);
    assert.deepEqual(await w.lightning([1, 2, 3]), { at: [1, 2, 3], state: 'dispatched' }); await assert.rejects(w.lightning(), /where it strikes/);
  }
});
test('playing as somebody else: control goes there, from one stranger to the next, and back to who it was', async () => {
  const { install } = await import('../../mcp/lang/modules/me_become.mjs'); let player, deaf = false;
  class Ped { constructor(handle, at = 0) { this.handle = handle; this.at = [at, 0, 0]; this.tags = new Set(); all.push(this); } async exists() { return true; } async model() { return this.handle; } async pos() { return this.at; } async setPos(p) { this.at = p; } async health() { return 100; } async tag(t) { this.tags.add(t); } async untag(t) { this.tags.delete(t); } }
  const all = [], jason = new Ped('jason'), a = new Ped('a', 500), b = new Ped('b', 500); player = jason;
  const { become } = install({ GtaError: Error, Ped, sleep: async () => {}, handleOf: async e => e.handle, typed: async h => all.find(e => e.handle === h) ?? {}, files: { modelName: () => null }, globals: { world: { find: async ({ tag }) => all.filter(e => e.tags.has(tag)) } },
    call1: async (name, _, to) => { if (name === 'PLAYER_PED_ID') return player; if (name === '_CHANGE_PLAYER_TO_PED' && !deaf) player = to; } }).into.Player;
  assert.deepEqual(await become(a), { as: 'a', state: 'verified' }); assert.equal((await become(b)).as, 'b');
  assert.deepEqual(await become(null), { as: 'jason', back: true, state: 'verified' }); assert.equal(player, jason);
  assert.equal(jason.at[0], 501.5, 'brought along'); assert.ok(all.every(e => !e.tags.size));
  deaf = true; const no = await become(a); assert.equal(no.state, 'failed'); assert.ok(no.reason);
  await assert.rejects(become(), /who/); await assert.rejects(become({ handle: 'car' }), /no person/);
});
