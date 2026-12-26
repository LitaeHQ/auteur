import test from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../../mcp/lang/modules/arrivals.mjs';
import { install as moving } from '../../mcp/lang/modules/moving.mjs';
import { layArrivals } from '../../mcp/knowledge/arrivals.mjs';
import { interiorHash, name64 } from '../../mcp/knowledge/name-hash.mjs';
import { WAYS } from '../data/arrival-ways.mjs';
import { inBox, plan, repaired, rightRoom, unproven, verdict, wayOf, whose } from '../data/survey-arrivals.mjs';

const free = [0, 0, 0, 0, 0, 0, 0, 0].map(() => false), way = { to: 'road', lengthM: 20 };
const stood = { floor: { z: 5, feetAboveM: 0.02 }, inWater: false, sankM: 0, movedM: 0, blocked: free, headroomM: null, way };
const on = (...i) => free.map((_, k) => i.includes(k));

test('standing free on a floor with a way out has no problems, each fault is named', () => {
  assert.deepEqual(judge(stood), []);
  assert.match(judge({ ...stood, floor: null }).join(), /no floor/);
  assert.match(judge({ ...stood, floor: { z: 5, feetAboveM: 1.2 } }).join(), /above the floor/);
  assert.match(judge({ ...stood, sankM: 0.9 }).join(), /sank/);
  assert.match(judge({ ...stood, inWater: true }).join(), /in water/);
  assert.match(judge({ ...stood, headroomM: 0.9 }).join(), /ceiling/);
  assert.match(judge({ ...stood, way: null }).join(), /no way out/);
  assert.deepEqual(judge({ ...stood, way: null, refused: 2 }), ['the way out could not be measured']);
  const floor = { to: 'open ground', lengthM: 15 };
  assert.deepEqual(judge({ ...stood, way: floor }), []); assert.match(judge({ ...stood, way: floor, inside: true }).join(), /closed interior/);
  assert.deepEqual(judge({ ...stood, way: undefined }), []);  // not asked for
});
// world.path against a game that answers as told: [status, found, number of corner points], the last one repeated.
async function pathWith(answers) {
  let i = 0, cleared = 0;
  const ctx = { GtaError: Error, me: 1, round: v => v, sleep: async () => {}, point: async p => p, globals: { world: { ground: async () => null } }, Ped: class {},
    call1: async n => (n === 'NAVMESH_REQUEST_PATH' ? 0 : n === '_NAVMESH_CLEAR_REQUESTED_PATH' ? ++cleared : null),
    calls: async l => (/BY_INDEX/.test(l[0].name) ? l.map((_, k) => [k * 10, 0, 0]) : answers[Math.min(i++, answers.length - 1)]) };
  const r = await moving(ctx).into.world.path([0, 0, 1], [10, 0, 1]);
  assert.equal(cleared, 1); return r;
}
test('only a finished search is an answer: a failed or unfinished one is not "no way"', async () => {
  const no = await pathWith([[2, false, 0], [1, false, 0]]), yes = await pathWith([[2, false, 0], [1, true, 2]]);
  assert.deepEqual([no.walkable, no.state], [false, 'verified']); assert.deepEqual([yes.walkable, yes.state, yes.points.length], [true, 'verified', 2]);
  for (const a of [[[0, false, 0]], [[2, false, 0]], [[2, true, 2]]]) { const r = await pathWith(a); assert.deepEqual([r.walkable, r.state], [null, 'failed']); assert.match(r.reason, /not known/); }
});
test('beside a wall or in a corner is not in a wall', () => {
  assert.deepEqual(judge({ ...stood, blocked: on(0, 1, 2) }), []);
  assert.match(judge({ ...stood, blocked: on(0, 1, 2, 3, 4) }).join(), /in a wall/);
  assert.match(judge({ ...stood, blocked: on(0, 4, 2, 6) }).join(), /in a wall/);
});
test('records at the same point are one site, neighbours follow each other', () => {
  const r = (id, x, kind = 'place') => ({ kind, id, name: id, arrival: [x, 0, 5], arrivalKind: 'entrance' });
  const sites = plan([r('a', 0), r('far', 900), r('b', 10), r('a2', 0, 'interior')]);
  assert.deepEqual(sites.map(s => s.at[0]), [0, 10, 900]);
  assert.deepEqual(sites[0].records.map(x => x[1]), ['a', 'a2']);
});
test('the wrong level or the wrong interior is no arrival', () => {
  const footing = { problems: [], state: 'verified', interior: null };
  const door = { mode: 'entrance', at: [0, 0, 5], records: [['interior', 'x_gf', 'X']] }, hit = { pos: [0, 0, 6], surfaceZ: 5.1, footing };
  assert.equal(verdict(door, hit).good, true);
  assert.match(verdict(door, { ...hit, surfaceZ: 9 }).problems.join(), /wrong level/);
  const room = { ...door, mode: 'inside' }, within = { ...hit, footing: { ...footing, interior: { id: 1 } } };
  assert.equal(verdict(room, within, () => true).good, true);
  assert.match(verdict(room, within, () => false).problems.join(), /another interior/);
  assert.match(verdict(room, within, () => null).problems.join(), /not known/);
  assert.match(verdict(room, hit).problems.join(), /not inside/);
  assert.match(verdict({ ...door, mode: 'label' }, { ...hit, surface: 'roof' }).problems.join(), /on a roof/);
  assert.equal(verdict({ ...door, mode: 'label' }, { ...hit, surface: 'roof', streetZ: 4.6 }).good, true);  // a plaza over a basement
  assert.equal(verdict({ ...door, mode: 'label' }, { ...hit, surface: 'roof', streetZ: -6 }).good, false);
  assert.equal(verdict(door, { error: 'x' }).good, false);
});
test('a repair on another level, in a shaft or in a closed interior is none', () => {
  const site = { mode: 'entrance', at: [0, 0, 19] }, road = { to: 'road' }, f = (kind, z, from = 'x', footing = { way: road }) => ({ kind, pos: [0, 0, z], from, footing });
  assert.equal(repaired(site, f('street', 18.5)), true); assert.equal(repaired(site, f('street', 9)), false);
  assert.equal(repaired(site, f('inside', 19, 'the middle of room_shaft_01')), false);
  assert.equal(repaired(site, f('inside', 19, 'x', { interior: {}, way: { to: 'open ground' } })), false); assert.equal(repaired(site, null), false);
});
test('a box turned a quarter round holds what is in it and not what is beside it', () => {
  const box = [[-4, -1, 0], [4, 1, 3]], place = { pos: [100, 50, 10], rot: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
  assert.equal(inBox([100, 53, 11], box, place), true);
  assert.equal(inBox([103, 50, 11], box, place), false);
  assert.equal(inBox([100, 53, 15], box, place), false);
});
test('a proven point is said, a better one replaces the filed one, an exception keeps its reason', () => {
  const rec = id => ({ kind: 'place', id, name: id, arrival: [1, 1, 1], arrivalKind: 'entrance', entrance: [1, 1, 1], streetSide: [2, 2, 2] });
  const list = [rec('ok'), rec('better'), rec('no'), rec('new'), rec('later')];
  const n = layArrivals(list, { build: 7, sites: { 'place:ok': { ok: true, pos: [1, 1, 1], way }, 'place:better': { ok: true, pos: [4, 4, 1], kind: 'entrance', from: 'a doorway', way }, 'place:no': { ok: false, why: 'sealed' }, 'place:later': { status: 'not visited', ok: false } } });
  assert.deepEqual(n, { proven: 2, weaker: 0, better: 1, exceptions: 1, notSurveyed: 2 });
  assert.match(list[0].arrivalProven, /build 7.*road 20 m/); assert.deepEqual(list[0].arrival, [1, 1, 1]);
  assert.deepEqual([list[1].arrival, list[1].entrance, list[1].arrivalFiled], [[4, 4, 1], [4, 4, 1], [1, 1, 1]]);
  assert.equal(list[2].arrivalException, 'sealed'); assert.equal(list[2].arrivalProven, undefined); assert.equal(list[3].arrivalBuild, undefined);
});
test('a failure is the game\'s only where that was measured and other points were tried', () => {
  const at = z => ({ mode: 'entrance', at: [0, 0, z] }), tried = { found: null, tried: [] }, inside = z => ({ floor: { z }, interior: {}, way: null });
  assert.equal(whose(at(70), { layers: ['ground 1.9'] }, tried).by, 'game');
  assert.equal(whose(at(70), { layers: ['ground 1.9'] }, undefined).by, 'ours');
  assert.equal(whose(at(3), { layers: ['ground 5.5'] }, tried).by, 'ours');
  assert.equal(whose(at(116), { layers: ['roof 120', 'interior 116', 'interior 4'], footing: inside(116) }, tried).by, 'game');
  assert.equal(whose(at(3), { layers: ['roof 8.4', 'interior 3'], footing: inside(3) }, tried).by, 'ours');
  assert.equal(whose({ mode: 'label', at: [0, 0, 70] }, { layers: ['ground 1.9'] }, tried).by, 'ours');
  assert.equal(whose(at(70), { error: 'fell' }, tried).by, 'ours');
});
test('names hash as the game does: against numbers it gave itself', () => {
  assert.equal(interiorHash('int_shp_2_gfa'), 0xCA7F3F17); assert.equal(interiorHash('int_hse_14_gfa_bespoke'), 0xC38F9BAB);
  assert.equal(name64('dn_20_int_hse_14'), 0x0D8EBA8CC49747A1n);  // safehousetaxiflashback.cs asks for it by this number
});
test('a door that had to be opened and a boat are said, and are no way on foot', () => {
  const rec = id => ({ kind: 'interior', id, name: id, arrival: [1, 1, 1] }), list = [rec('door'), rec('call'), rec('boat'), rec('off')];
  const s = (id, w) => ['interior:' + id, { ok: true, pos: [1, 1, 1], way: wayOf(w) }];
  layArrivals(list, { build: 7, sites: { ...Object.fromEntries([s('door', { to: 'doorway', lengthM: 1, walked: true }), s('call', { to: 'doorway', lengthM: 1, walked: true, openedByCall: true, wasLocked: true, door: 'gate' }), s('boat', { to: 'boat', lengthM: 9, walkM: 4, sailedM: 50 })]), 'interior:off': { ok: false, why: 'off', part: { name: 'x', hash: '0x1' } } } });
  assert.match(list[0].arrivalProven, /doorway 1 m away, walked through$/); assert.equal(list[0].arrivalLeaves, undefined);
  assert.match(list[1].arrivalProven, /no way out by itself.*gate.*locked/); assert.equal(list[1].arrivalLeaves, 'door opened by door.open()');
  assert.match(list[2].arrivalProven, /boat.*no road or doorway on foot/); assert.equal(list[2].arrivalLeaves, 'boat');
  assert.deepEqual([list[3].arrivalException, list[3].arrivalPart.name], ['off', 'x']);
});
test('looked at again are only the points without a road or doorway, and the code for the game parses', () => {
  const site = { mode: 'entrance', at: [0, 0, 5], records: [] }, r = to => ({ pos: [0, 0, 6], surfaceZ: 5, footing: { problems: [], state: 'verified', way: to && { to } } });
  assert.deepEqual([unproven(site, r('road')), unproven(site, r('doorway')), unproven(site, r('open ground')), unproven(site, undefined)], [false, false, true, false]);
  assert.doesNotThrow(() => new (Object.getPrototypeOf(async () => {}).constructor)(WAYS));
});
test('a point found for an interior counts in that interior only: not on the ground over it, not next door', () => {
  const site = { records: [['interior', 'int_shp_2_gfa', 'X']] }, f = (kind, from, nameHash) => ({ kind, from, footing: { interior: nameHash ? { nameHash } : null } });
  assert.equal(rightRoom(site, f('inside', 'a floor of the interior itself, 11.4 m from the height on file', '0xCA7F3F17')), true);
  assert.equal(rightRoom(site, f('inside', 'a floor of the interior itself, 11.4 m from the height on file')), false);
  assert.equal(rightRoom(site, f('entrance', 'a floor 0 m from the point on file', '0xC38F9BAB')), false);
  assert.equal(rightRoom(site, f('entrance', 'a floor 4 m from the point on file')), true);
});
