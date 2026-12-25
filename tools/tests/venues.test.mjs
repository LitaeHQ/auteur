// The map of venues and the comparison with what runs there, without the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVenue, openAt, variantOf, venueMap, findVenues, spotsOf, castOf } from '../../mcp/knowledge/venues.mjs';

test('hours run over midnight, and none means always', () => {
  assert.equal(openAt([[18, 5]], 23), true); assert.equal(openAt([[18, 5]], 4.9), true); assert.equal(openAt([[18, 5]], 5), false); assert.equal(openAt([[18, 5]], 12), false);
  assert.equal(openAt([[8, 19]], 8), true); assert.equal(openAt([[8, 19]], 19), false); assert.equal(openAt(undefined, 3), true);
});
test('a file of spots says which crowd it is for', () => {
  assert.equal(variantOf('spr_dn_22.zmt.xml'), ''); assert.equal(variantOf('spr_nm_19_jack_of_hearts_high.zmt.xml'), 'jack of hearts high'); assert.equal(variantOf('c1e9fe70ecb72aba.zmt.xml'), '');
});
const map = venueMap(), skip = map ? false : 'the map is not built on this machine';
test('the map has venues of many kinds, and every spot and person refers to something', { skip }, () => {
  assert.ok(map.venues.length > 300); assert.ok(new Set(map.venues.map(v => v.kind)).size >= 20);
  for (const v of map.venues) for (const s of v.spots || []) { assert.ok(map.activities[s[0]]); assert.ok(s[7] === 0 || s[7].every(([a, b]) => a >= 0 && a <= 24 && b >= 0 && b <= 24), v.name); }
});
test('people on spots match at an open hour, and not at a shut one, at another place or doing something else', { skip }, () => {
  const v = findVenues({ name: 'Vice City Hospital' })[0], h = [...Array(24).keys()].find(h => spotsOf(v, { hour: h }).some(s => s.hours && !s.of)), s = spotsOf(v, { hour: h }).find(s => s.hours && !s.of && spotsOf(v).filter(q => q.type === s.type && Math.hypot(q.pos[0] - s.pos[0], q.pos[1] - s.pos[1]) < 2).length === 1);
  const shut = [...Array(24).keys()].find(h => !openAt(s.hours, h)), p = { doing: s.doing, type: s.type, at: s.pos };
  assert.equal(compareVenue(v, h, [p]).spot, 1);
  assert.equal(compareVenue(v, shut, [p]).spot, 0); assert.equal(compareVenue(v, shut, [p]).closed, 1);
  assert.equal(compareVenue(v, h, [{ ...p, at: [p.at[0] + 5000, p.at[1], p.at[2]] }]).matched, 0);
  assert.equal(compareVenue(v, h, [{ ...p, type: '0x00000001' }]).matched, 0);
  assert.equal(compareVenue(findVenues({ name: "Jacob's Tavern" })[0], h, [p]).matched, 0);
});
test("one of the venue's own people counts only when doing what the schedule says", { skip }, () => {
  const v = findVenues({ name: "Jacob's Tavern" })[0], c = castOf(v)[0], d = c.day[0];
  assert.equal(compareVenue(v, d.from, [{ id: c.id, doing: d.does[0], type: d.types[0], at: d.at }]).cast, 1);
  assert.equal(compareVenue(v, d.from, [{ id: c.id, doing: 'x', type: '0x00000001', at: d.at }]).offScript, 1);
  assert.equal(compareVenue(v, d.from, []).missing, castOf(v, { hour: d.from }).filter(c => c.kept).length);
});
test('a crowd the venue does not have is refused with the ones it has, and people carry their hours as the help says', { skip }, async () => {
  const { install, api } = await import('../../mcp/lang/modules/venues.mjs');
  const V = install({ GtaError: Error, round: (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n, point: async p => p, me: [0, 0, 0], calls: async () => [12, 0], Entity: class {}, globals: {} }).into.world;
  const club = await V.venue('Jack of Hearts'), bar = await V.venue("Jacob's Tavern");
  assert.ok(club.crowds.length > 1);
  await assert.rejects(club.fill({ crowd: 'no such crowd' }), e => club.crowds.every(c => e.message.includes(c)));
  await assert.rejects(bar.fill({ crowd: 'no such crowd' }), /has no named crowds/);
  assert.ok(bar.people.length && bar.people.every(p => p.hours.every(h => /^[\d.]+-[\d.]+$/.test(h)) && !('from' in p)));
  assert.match(api.find(a => a.name === 'world.venue').returns, /people: \[\{ id, who, does, hours: \["7-19"\]/);
});
// A diner that only remembers who stands where, for what start() does with the cast it is given.
async function diner() {
  const { install } = await import('../../mcp/lang/modules/venues.mjs');
  class Entity {}
  const there = [], ped = (label, at, Base = Object) => { const p = Object.assign(new Base(), { label, handle: `0x${(there.length + 1).toString(16)}:0x1`, at, now: {}, moves: 0, usePoint: async s => { p.at = s.pos; p.moves++; p.now = { doing: s.doing, hash: s.type }; return { how: 'spot' }; }, doing: async () => p.now, delete: async () => { there.splice(there.indexOf(p), 1); } }); there.push(p); return p; };
  const globals = { spawn: { ped: async (m, o) => ped(m, o.at) }, world: { activity: async (at, { radius }) => ({ doing: {}, people: there.filter(p => Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) <= radius).map(p => ({ ped: p, at: p.at })) }) } };
  const world = install({ GtaError: Error, round: (v, n = 0) => Math.round(v * 10 ** n) / 10 ** n, globals, point: async p => p, me: [0, 0, 0], sleep: async () => {}, Entity, call1: async () => 0, calls: async l => l.map(c => (c.name === 'GET_CLOCK_HOURS' ? 10 : 0)) }).into.world;
  const v = await world.venue("Frank's Waffles");
  return { world, v, there, Entity, actor: name => ped(name, [v.pos[0] + 900, v.pos[1], v.pos[2]], Entity) };
}
test('one person fills one place, also when named twice; the missing one is said, and models fill the rest', { skip }, async () => {
  for (const cast of [b => [b], b => b, b => [b, b]]) {
    const { v, actor } = await diner(), bob = actor('bob'), s = await v.start('clean_counter', { cast: cast(bob), count: 2 });
    assert.equal(s.state, 'partial'); assert.equal(s.asked, 2); assert.deepEqual(s.placed.map(p => p.ped), [bob]); assert.equal(bob.moves, 1); assert.match(s.reason, /cast is 1 person, each fills one place/);
  }
  const { v, actor, there } = await diner(), bob = actor('bob'), s = await v.start('clean_counter', { cast: [bob, 'a_m_x'], count: 3 });
  assert.equal(s.state, 'verified'); assert.deepEqual(s.placed.map(p => p.model), ['bob', 'a_m_x', 'a_m_x']); assert.equal(new Set(s.placed.map(p => p.ped)).size, 3);
  assert.equal(await s.clear(), 2); assert.deepEqual(there, [bob]);
});
test('a cast with nobody in it is refused, and nobody is placed', { skip }, async () => {
  const { v, there, Entity } = await diner();
  for (const cast of [[undefined], [null], [''], ['a_m_x', undefined], [], undefined, null, '', [{}], [new Entity()]]) await assert.rejects(v.start('clean_counter', { cast }), /venue\.start: cast/);
  assert.equal(there.length, 0);
});
test('a venue without a name is refused, and no name at all is the nearest one', { skip }, async () => {
  const { world, v } = await diner();
  for (const name of ['', '  ', undefined, null]) await assert.rejects(world.venue(name), /world\.venue was given .* names nothing/);
  for (const q of [{ kind: '' }, { name: ' ' }, { kind: undefined }]) await assert.rejects(world.venues(q), /is given but empty/);
  assert.equal((await world.venue(v.pos)).name, v.name);
  const near = (await import('../../mcp/lang/modules/venues.mjs')).install({ GtaError: Error, round: x => x, globals: {}, point: async p => p, me: v.pos, Entity: Object, calls: async () => [10, 0] }).into.world;
  assert.equal((await near.venue()).name, v.name);
});
