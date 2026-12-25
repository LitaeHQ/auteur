// Venue.start, fill, live and check on the real map of venues, in a place that only remembers who stands where. What the
// game itself does with a person on a spot is shown by the checks of mcp/lang/modules/venues.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from '../../mcp/lang/modules/venues.mjs';
import { venueMap } from '../../mcp/knowledge/venues.mjs';

const skip = venueMap() ? false : 'the map is not built on this machine';
// obeys: does a person take the spot they are told to? A place where they do something else has to be noticed.
function place({ hour = 10, obeys = true } = {}) {
  const there = [];
  const ped = (label, at) => { const p = { label, handle: `0x${(there.length + 1).toString(16)}:0x1`, at, now: { doing: null, hash: null },
    usePoint: async s => { p.at = s.pos; p.now = obeys ? { doing: s.doing, hash: s.type } : { doing: 'stand_smoke', hash: '0x00000001' }; return { how: 'spot' }; },
    doing: async () => p.now, delete: async () => { there.splice(there.indexOf(p), 1); } }; there.push(p); return p; };
  const near = (a, b, r) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= r;
  const globals = { spawn: { ped: async (model, o) => ped(model, o.at) }, world: { activity: async (at, { radius }) => {
    const people = there.filter(p => near(p.at, at, radius)).map(p => ({ ped: p, doing: p.now.doing, type: p.now.hash, at: p.at })), doing = {};
    for (const p of people) doing[p.doing] = (doing[p.doing] || 0) + 1;
    return { people, doing };
  } } };
  const round = (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n;
  const world = install({ GtaError: Error, round, globals, point: async p => p, me: [0, 0, 0], sleep: async () => {}, Entity: class {}, call1: async () => 0,
    calls: async l => l.map(c => (c.name === 'GET_CLOCK_HOURS' ? hour : 0)) }).into.world;
  return { world, there };
}

test('start puts people on open spots of that activity, live finds them, check matches them', { skip }, async () => {
  const { world, there } = place(), v = await world.venue("Frank's Waffles");
  const empty = await v.live(), before = await v.check();
  assert.equal(empty.people.length, 0); assert.equal(before.matched, 0);
  const s = await v.start('clean_counter', { count: 2, hour: 10 });
  assert.equal(s.state, 'verified'); assert.equal(s.placed.length, 2); assert.equal(there.length, 2);
  assert.ok(s.placed.every(p => p.doing === 'stand_clean_counter'));
  const spots = v.spots({ doing: 'clean_counter', hour: 10 });
  for (const p of there) assert.ok(spots.some(q => q.pos.every((x, i) => x === p.at[i])), 'on a spot of the venue');
  assert.ok(Math.hypot(there[0].at[0] - there[1].at[0], there[0].at[1] - there[1].at[1]) >= 0.8, 'not on the same one');
  const live = await v.live(), c = await v.check({ live });
  assert.deepEqual(live.counts, { stand_clean_counter: 2 }); assert.equal(c.matched, 2); assert.equal(c.extra, 0);
  assert.equal(await s.clear(), 2); assert.equal(there.length, 0);
});
test('people who do something else are not called placed, and are taken away again', { skip }, async () => {
  const { world, there } = place({ obeys: false }), v = await world.venue("Frank's Waffles"), s = await v.start('clean_counter', { hour: 10 });
  assert.equal(s.state, 'failed'); assert.equal(s.placed.length, 0); assert.match(s.reason, /does stand_smoke instead/); assert.equal(there.length, 0);
});
test('fill spreads people over what is open at the hour, up to the count, and never on a spot that is taken', { skip }, async () => {
  const { world, there } = place(), v = await world.venue("Frank's Waffles"), f = await v.fill({ count: 5, hour: 12 });
  assert.equal(f.placed.length, 5); assert.ok(new Set(f.placed.map(p => p.doing)).size >= 3);
  const open = v.spots({ hour: 12 });
  assert.ok(f.placed.every(p => open.some(q => q.doing === p.asked && q.pos.every((x, i) => x === p.at[i]))));
  const more = await v.fill({ count: 3, hour: 12 }), at = there.map(p => p.at);
  assert.equal(there.length, 5 + more.placed.length);
  for (let i = 0; i < at.length; i++) for (let k = 0; k < i; k++) assert.ok(Math.hypot(at[i][0] - at[k][0], at[i][1] - at[k][1]) >= 0.8);
  await assert.rejects(v.fill({ count: 25 }), /1 to 24/);
  await assert.rejects(v.start(), /venue.start\(activity\)/);
});
