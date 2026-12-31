import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { install } from '../../mcp/lang/modules/goto.mjs';
import { sameData } from '../lib/same-data.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { Natives } from '../../mcp/natives.mjs';

// me.goto against a game that answers as told: what it asks world.teleport for, and what it makes of the answer.
function world({ records = {}, lands = [], simulator = false, way = null, doors = [], spots = { spots: [] }, wet = () => false, layers = [], inRoom = false, sky = () => 0 } = {}) {
  class Entity { constructor(h) { this.handle = h; } async exists() { return true; } }
  class Ped extends Entity {} class Vehicle extends Entity {}
  const asked = [], native = [], at = { pos: [0, 0, 1], heading: 90 }, E = { resolve: async (_, n) => { if (!records[n]) throw new Error('no such place'); return records[n]; }, know: async () => ({ all: () => Object.values(records) }) };
  const me = new Ped('player');
  Object.assign(me, { pos: async () => at.pos, heading: async () => at.heading, vehicle: async () => null, setHeading: async h => { at.heading = h; }, freeze: async () => {},
    teleport: async (p, o) => { asked.push([p, o]); const r = lands.length > 1 ? lands.shift() : lands[0]; if (r instanceof Error) throw r; at.pos = r?.pos || [p[0], p[1], (p[2] ?? 0) + 1]; return { pos: at.pos, state: 'verified', surface: { kind: 'ground', z: at.pos[2] - 1 }, spot: { pos: [at.pos[0], at.pos[1], at.pos[2] - 1], offM: 0 }, way: { to: 'road', lengthM: 9 }, wayAsked: true, ...r }; } });
  const ctx = { E, s: { h: { game_build: 7, instance: 'a', simulator } }, Entity, Ped, Vehicle, me, GtaError: Error, vec: p => p, round: (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n, sleep: async () => {}, op: async (n, q) => (n === 'world.stroll' ? { way: q.to || doors.some(d => d.isOpen) ? { to: 'outdoors', by: 'probes', lengthM: 6 } : null, path: [] } : spots), calls: async l => l.map(() => null),
    call1: async (n, ...a) => { native.push([n, ...a]); if (n === 'IS_ENTITY_IN_WATER') return wet(at.pos); if (n === 'GET_INTERIOR_FROM_ENTITY') return inRoom ? 5 : 0; return n === 'IS_IPL_ACTIVE_HASH' ? native.filter(x => x[0] === 'REQUEST_IPL_HASH').length > native.filter(x => x[0] === 'REMOVE_IPL_HASH').length : null; }, until: async () => {}, handleOf: async e => e.handle, wayOut: async () => ({ way: doors.some(d => d.isOpen) ? { to: 'road', lengthM: 9 } : way, refused: 0 }),
    globals: { game: { jobs: async () => [] }, world: { surfaces: async () => ({ layers }), doors: async (_, o) => { assert.equal(o.open, false); return doors.map(d => new Proxy(d, { get: (t, k) => { if (!['name', 'id', 'pos', 'open', 'release'].includes(k)) throw new Error(`a Door has no ${String(k)}`); return t[k]; } })); }, path: async () => ({ points: [], lengthM: 3 }), interior: async () => ({ interior: { ready: true } }) } } };
  ctx.req = async (n, q) => ({ ok: true, value: { hit: true, pos: [q.from[0], q.from[1], sky(q.from)] } }); ctx.globals.spatial = { box: async () => ({ min: [-1, -1, 0], max: [1, 2, 1] }) };
  return { Entity, goto: install(ctx).into.Player.goto, asked, native, at };
}

test('a point: a spot near it and the way out are asked for, and back goes where it began', async () => {
  const w = world({ lands: [{}] }), r = await w.goto([50, 60]);
  assert.equal(w.asked[0][1].layer, 'auto'); assert.ok(w.asked[0][1].spotM > 0 && w.asked[0][1].way); assert.equal(r.way.to, 'road'); assert.equal(r.state, 'verified');
  const b = await w.goto('back'); assert.deepEqual(w.asked.at(-1)[0], [0, 0, 0]); assert.equal(b.kind, 'back');
  await assert.rejects(() => w.goto('back'), /nowhere to go back/);
});
test('no way out: the nearest spot that has one, then the doors, then it says so', async () => {
  const stuck = { way: null }, w = world({ lands: [stuck, { way: { to: 'road', lengthM: 5 } }], spots: { spots: [{ pos: [54, 60, 0] }, { pos: [58, 60, 0] }], way: { spot: 1, to: 'road', lengthM: 5 } } }), r = await w.goto([50, 60]);
  assert.deepEqual(w.asked.map(a => a[0]), [[50, 60], [58, 60, 0]]); assert.equal(r.way.lengthM, 5); assert.equal(r.offM, 8); assert.match(r.insteadBecause, /no way leads out/);
  const none = await world({ lands: [stuck] }).goto([50, 60]); assert.equal(none.way, null); assert.equal(none.state, 'partial'); assert.match(none.warnings.join(), /no way out/);
  const door = { name: 'd', id: '0x1', pos: [51, 61, 1], open: async () => { door.isOpen = true; return { open: 1 }; }, release: async () => {} }, opened = await world({ lands: [stuck], doors: [door] }).goto([50, 60]);
  assert.equal(opened.opened.door, 'd'); assert.equal(opened.state, 'verified');
  door.isOpen = false;
  const room = world({ lands: [{ way: null, surface: { kind: 'interior', z: 0 } }], doors: [door] }), in_ = await room.goto([50, 60]);
  assert.equal(room.asked.length, 1); assert.equal(in_.opened.door, 'd');  // in a room the door comes first
});
test('nothing good in reach names the nearest place that works', async () => {
  const w = world({ records: { a: { kind: 'place', name: 'A', arrivalProven: 'yes', arrival: [500, 0, 2] } }, lands: [new Error('Teleport failed (failed, no-spot): of 9 points none is good')] });
  await assert.rejects(() => w.goto([50, 60]), /You are where you were.*"A", 454 m.*me\.goto\(\[500, 0, 2\]\)/s);
  await assert.rejects(() => world({ lands: [new Error('Teleport failed (failed, no-spot): none. Layers found (top first): water 0.3.)')] }).goto([50, 60]), /there is only water \(arrive: "water"/);
});
test('a part of the map that is off is on for the visit and off after it', async () => {
  const w = world({ records: { yacht: { kind: 'interior', id: 'y', name: 'Yacht', origin: [300, 300, 2], arrivalBuild: '7', arrivalException: 'off', arrivalPart: { name: 'p', hash: '0x5' } } }, lands: [{}] });
  const r = await w.goto('yacht'); assert.equal(r.mapPart.name, 'p'); assert.ok(!w.native.some(n => n[0] === 'REMOVE_IPL_HASH'));
  await w.goto([5000, 0]); assert.deepEqual(w.native.find(n => n[0] === 'REMOVE_IPL_HASH'), ['REMOVE_IPL_HASH', '0x5']);
});
test('behind a place is past its measured depth from its entrance, outdoors', async () => {
  // The building stands from 1 to 30 m behind the door; its own point, as for most places, lies at the door.
  const records = () => ({ diner: { kind: 'place', name: 'Diner', coords: [0, 19, 0], entrance: [0, 20, 0], streetSide: [0, 23, 0] } }), sky = p => (p[1] < 19 && p[1] > -10 ? 9 : 0);
  // Of the spots found only one past it will do: beside the door is not behind.
  const v = world({ records: records(), sky, lands: [{}], spots: { spots: [{ pos: [9, 15, 0] }, { pos: [3, -14, 0] }] } }), r = await v.goto('diner', { arrive: 'behind' });
  assert.deepEqual(v.asked.at(-1)[0], [3, -14, 0]); assert.equal(v.asked.at(-1)[1].openSky, true); assert.equal(r.state, 'verified'); assert.ok(r.offM < 5, `${r.offM} m from the point behind it`);
  const front = await world({ records: records(), sky, lands: [{ pos: [0, 25, 1] }] }).goto('diner', { arrive: 'behind' });
  assert.equal(front.state, 'partial'); assert.match(front.warnings.join(), /not behind it/);
});
test('behind a thing goes by its real front and its size, not by its heading', async () => {
  const w = world({ lands: [{}] }), tv = Object.assign(new w.Entity('tv'), { pos: async () => [0, 0, 0], heading: async () => 0, speed: async () => 0, front: async () => ({ front: 'known', turnDeg: 180 }) });
  await w.goto(tv, { arrive: 'behind' }); assert.deepEqual(w.asked.at(-1)[0].map(v => v.toFixed(1) * 1 || 0), [0, 3.5, 0]);   // 2 m to its rear face, and clear of it
  await w.goto(tv); assert.deepEqual(w.asked.at(-1)[0].map(v => v.toFixed(1) * 1 || 0), [0, -2.5, 0]);
});
test('the seeded points are the same each time', { skip: !fs.existsSync(new URL('../../mcp/knowledge/data/instances.bin', import.meta.url)) && 'needs the local map data' }, async () => {
  const { targets, KINDS } = await import('../lib/arrive-targets.mjs'), a = targets(1), b = targets(1);
  sameData(a, b); assert.notDeepEqual(a, targets(2)); assert.equal(a.length, Object.values(KINDS).reduce((x, y) => x + y, 0));
});
test('a game that has just started: a script waits until the game let go of the player, and one without time does not say it did', async () => {
  const pid = 4000000000 + process.pid, mark = path.join(os.tmpdir(), `auteur-settled-${pid}`), natives = new Natives(); natives.load();
  let asked = 0;  // loading picture, then the opening scene, then free
  const bridge = { clock: () => Date.now(), request: async (_, { steps }) => { asked++; return { results: steps.map(({ id }) => ({ ok: true, result: { cells: [Number({ '_IS_CUTSCENE_PLAYING': asked > 2 && asked < 5, GET_IS_LOADING_SCREEN_ACTIVE: asked < 3, IS_SCREEN_FADED_IN: asked >= 3 }[natives.list.find(n => n.id === id)?.name] ?? false), 0] } })) }; } };
  const script = (ms, started = Date.now() - 60000) => ({ h: { pid, started, ticks: 90000 }, logs: [], deadline: Date.now() + ms, controller: new AbortController() }), wait = s => Engine.prototype.settle.call({ natives, bridge }, s);
  try {
    await wait(script(5000)); assert.equal(asked, 0); assert.ok(!fs.existsSync(mark));
    const s = script(60000); await wait(s); assert.ok(asked >= 20, `asked ${asked} times`); assert.match(s.logs.join(), /still placing the player/);
    const n = asked; await wait(s); assert.equal(asked, n);                          // once per game
    await wait(script(60000, Date.now() - 300000)); assert.equal(asked, n);          // an old game is not asked
    await wait(script(6000, Date.now() - 1000)); assert.ok(asked > n);               // another game with the same number is
  } finally { fs.rmSync(mark, { force: true }); }
});
test('a door that leads nowhere is no way out, and wet feet look for dry ground', async () => {
  const door = { name: 'vault', id: '0x1', pos: [51, 61, 1], open: async () => ({ open: 1 }), release: async () => {} };
  const shut = await world({ lands: [{ way: null, surface: { kind: 'interior', z: 0 } }], doors: [door] }).goto([50, 60]);
  assert.equal(shut.way, null); assert.equal(shut.state, 'partial'); assert.match(shut.warnings.join(), /no way out/);
  const w = world({ lands: [{ pos: [50, 60, 1] }, { pos: [58, 60, 1], spot: { pos: [58, 60, 0], offM: 8 } }], wet: p => p[0] < 55 }), r = await w.goto([50, 60]);
  assert.deepEqual(w.asked[1][1].off, [[50, 60, 0, 5]]); assert.equal(r.offM, 8); assert.match(r.insteadBecause, /under water/); assert.equal(r.state, 'verified');
  const all = await world({ lands: [{ pos: [50, 60, 1] }], wet: () => true }).goto([50, 60]); assert.equal(all.state, 'partial'); assert.match(all.warnings.join(), /shallow water/);
});
test('a spot that was no floor after all is left for the next best one', async () => {
  const w = world({ lands: [new Error('Teleport to [50, 60] failed (failed, not standing): it sank 1.0 m into the surface at 12.8 (its feet at 11.8)'), { spot: { pos: [57, 60, 0], offM: 7 } }] }), r = await w.goto([50, 60]);
  assert.deepEqual(w.asked[1][1].off, [[50, 60, 12.8, 6]]); assert.equal(r.offM, 7); assert.equal(r.state, 'verified');
});
test('under a bridge with only water below: the bank, lower than the deck', async () => {
  const no = new Error('Teleport to [50, 60] failed (failed, no-spot): of 9 points none is good. Layers found (top first): ground 8.8, water 0.3, level -3.8.');
  const w = world({ lands: [no, {}, { pos: [80, 60, 2] }], spots: { spots: [{ pos: [80, 60, 1] }] } }), r = await w.goto([50, 60], { arrive: 'under' });
  assert.deepEqual(w.asked.map(a => a[0]), [[50, 60], [50, 60, 4.3], [80, 60, 1]]); assert.equal(r.offM, 30); assert.match(r.insteadBecause, /water/);
});
test('on the deck of a bridge over water the bank is tried, and else it says so', async () => {
  const layers = [{ kind: 'ground', z: 8.8 }, { kind: 'water', z: 0.3 }], deck = { pos: [50, 60, 9.8] };
  const w = world({ lands: [deck, {}, { pos: [80, 60, 2] }], spots: { spots: [{ pos: [80, 60, 1] }] }, layers }), r = await w.goto([50, 60], { arrive: 'under' });
  assert.deepEqual(r.pos, [80, 60, 2]);
  const none = await world({ lands: [deck], layers }).goto([50, 60], { arrive: 'under' }); assert.equal(none.state, 'partial'); assert.match(none.warnings.join(), /on top of it/);
});
test('the floor of a closed room is no way out, whoever names it', async () => {
  const r = await world({ lands: [{ way: { to: 'open ground', lengthM: 14 }, surface: { kind: 'interior', z: 0 } }], inRoom: true }).goto([50, 60, 0], { arrive: 'inside' });
  assert.equal(r.way, null); assert.equal(r.state, 'partial'); assert.match(r.warnings.join(), /no way out/);
});
test('the ground where a roof was asked for is said to be the ground', async () => {
  const r = await world({ lands: [{ pos: [50, 60, 4] }] }).goto([50, 60, 45], { arrive: 'roof' });
  assert.equal(r.state, 'partial'); assert.match(r.warnings.join(), /42 m below the point asked for: the ground, no roof/);
});
