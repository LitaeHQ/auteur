// scene.keep and scene.back compare two readings of a scene; these are the rules of that comparison, on made-up readings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { differences, worldDifferences, remap, lastAction, requests, aboutNote, turnBetween, canon, lookOf } from '../../mcp/lang/scene_diff.mjs';

const ped = more => ({ kind: 'ped', handle: '0x1:0x2', pos: [10, 10, 1], rot: [0, 0, 90], health: 200, dead: false, frozen: false, visible: true, solid: true, damageable: true, alpha: 255, look: [], sets: [], materials: [], attached: null, seat: null, worn: ['0x1', '0x2'], action: null, ...more });
const car = more => ({ kind: 'vehicle', pos: [0, 0, 0], rot: [0, 0, 0], health: 1000, dead: false, damage: { body: 1, engine: 1, tank: 1, visible: false, burning: false, tyres: [], brokenDoors: [] }, windows: [true, true, true, true], doors: [0, 0, 0, 0, 0, 0], garage: { slots: { primary: '0xA' }, exact: null }, ...more });
const names = { '0xA1': 'TASK_STAND_STILL', '0xA2': 'CLEAR_PED_TASKS', '0xA3': 'SET_PED_KEEP_TASK', '0xA4': 'SET_ENTITY_COORDS', '0xA5': 'GET_ENTITY_COORDS', '0xA6': 'SET_PED_CONFIG_FLAG' }, nameOf = id => names[id];
const call = (id, ...args) => ({ op: 'call', id, args });

test('the same reading twice is no difference, and someone who shifts their weight stands where they stood', () => {
  assert.deepEqual(differences(ped(), ped()), {});
  assert.deepEqual(differences(ped(), ped({ pos: [10.1, 10.05, 1], rot: [0, 0, 93] })), {});
  assert.deepEqual(Object.keys(differences(ped(), ped({ pos: [10.4, 10, 1] }))), ['place']);
  assert.deepEqual(Object.keys(differences(ped({ frozen: true }), ped({ frozen: true, pos: [10.1, 10, 1] }))), ['place'], 'held in place, a tenth of a metre counts');
});

test('each change is told as itself', () => {
  assert.deepEqual(Object.keys(differences(ped(), ped({ worn: ['0x1'] }))), ['worn']);
  assert.deepEqual(Object.keys(differences(ped(), ped({ dead: true, health: 0 }))), ['life'], 'health of the dead says nothing more');
  assert.deepEqual(Object.keys(differences(ped(), ped({ frozen: true, alpha: 100 }))), ['frozen', 'alpha']);
  assert.deepEqual(Object.keys(differences(car(), car({ garage: { slots: { primary: '0xB' }, exact: null } }))), ['garage']);
  assert.deepEqual(Object.keys(differences(car(), car({ damage: { ...car().damage, tyres: [1], visible: true } }))), ['damage']);
  assert.deepEqual(Object.keys(differences(car(), car({ doors: [0.5, 0, 0, 0, 0, 0] }))), ['doors']);
});

test('what could not be read is no difference', () => {
  assert.deepEqual(differences(ped({ worn: undefined }), ped()), {});
  assert.deepEqual(differences(car(), car({ garage: undefined })), {});
});

test('somebody in a seat has no place of their own', () => {
  const seat = { vehicle: 'e1', seat: 0 };
  assert.deepEqual(differences(ped({ seat }), ped({ seat, pos: [50, 50, 1] })), {});
  assert.deepEqual(Object.keys(differences(ped({ seat }), ped())), ['seat']);
  assert.deepEqual(Object.keys(differences(ped(), ped({ seat }))), ['seat', 'place']);
});

test('who was under way is put back at every try, and is not expected to stand still afterwards', () => {
  const moving = car({ vel: [10, 0, 0] });
  assert.deepEqual(Object.keys(differences(moving, car({ vel: [10, 0, 0] }))), ['place']);
  assert.deepEqual(differences(moving, car({ vel: [10, 0, 0], pos: [4, 0, 0] }), { settled: true }), {});
  assert.deepEqual(Object.keys(differences(moving, car({ pos: [90, 0, 0] }), { settled: true })), ['place']);
});

test('a clip is the same clip whenever a repeat of it began', () => {
  const act = (phase, more) => ({ req: { op: 'anim.play', ped: '0x1:0x2', dict: 'd', clip: 'c', phase, durationMs: 5000 + phase, ...more }, going: true, phase });
  assert.deepEqual(differences(ped({ action: act(0.4) }), ped({ action: act(0.41) })), {});
  assert.deepEqual(differences(ped({ action: act(0.99) }), ped({ action: act(0.005) })), {}, 'the end and the start of a clip lie together');
  assert.deepEqual(Object.keys(differences(ped({ action: act(0.4) }), ped({ action: act(0.6) }))), ['action']);
  assert.deepEqual(differences(ped({ action: act(0.4) }), ped({ action: act(0.6) }), { settled: true }), {});
  assert.deepEqual(Object.keys(differences(ped({ action: act(0.4) }), ped({ action: act(0.4, { clip: 'other' }) }), { settled: true })), ['action']);
  assert.deepEqual(Object.keys(differences(ped(), ped({ action: act(0) }))), ['action']);
});

test('rotations are compared as rotations, not as three numbers', () => {
  assert.ok(turnBetween([0, 0, 179.9], [0, 0, -179.9]) < 0.3);
  assert.ok(Math.abs(turnBetween([0, 0, 0], [0, 0, 90]) - 90) < 1e-6);
  assert.ok(turnBetween([90, 0, 30], [90, 30, 0]) < 0.01, 'straight up, a roll and a turn are the same');
});

test('of the requests about somebody, the last thing to do counts, and stopping ends it', () => {
  const n = (...reqs) => reqs.map(req => ({ req, agoMs: 5 }));
  assert.equal(lastAction(n(call('0xA1', '0x1', '0x2', 5)), nameOf).req.id, '0xA1');
  assert.equal(lastAction(n(call('0xA1', '0x1', '0x2', 5), call('0xA2', '0x1', '0x2')), nameOf), null);
  assert.equal(lastAction(n({ op: 'anim.play', action: 'play' }, { op: 'ped.stop' }), nameOf), null);
  assert.equal(lastAction(n({ op: 'anim.play', action: 'play' }, { op: 'anim.play', action: 'status' }), nameOf).req.action, 'play', 'asking whether it plays is nothing to do');
  assert.equal(lastAction([], nameOf), null);
});

test('a request is kept only for what the game cannot be asked', () => {
  assert.equal(aboutNote(call('0xA4'), nameOf), 'facet');
  assert.equal(aboutNote(call('0xA5'), nameOf), 'facet');
  assert.equal(aboutNote(call('0xA6'), nameOf), 'setting');
  assert.equal(aboutNote({ op: 'materials.set' }, nameOf), 'look');
  assert.equal(aboutNote({ op: 'garage.restore' }, nameOf), 'facet');
  assert.equal(aboutNote(call('0xFF'), nameOf), 'facet', 'a native without a name is not sent again');
  const look = [{ req: { op: 'materials.set', tint: 1 } }, { req: { op: 'materials.restore' } }, { req: { op: 'materials.set', tint: 2 } }];
  assert.deepEqual(requests(look, 'look', nameOf).map(r => r.tint), [2], 'taking a colour off ends what was set before');
});

test('requests name entities as a handle or as two cells, and both follow to the new one', () => {
  const map = new Map([['0xa:0xb', '0xC:0xD']]);
  assert.deepEqual(remap({ entity: '0xA:0xB', args: ['0xA', '0xB', 3], keep: '0xA', deep: [{ $entity: '0xa:0xb' }] }, map), { entity: '0xC:0xD', args: ['0xC', '0xD', 3], keep: '0xA', deep: [{ $entity: '0xC:0xD' }] });
});

test('the world: the clock over midnight, a job by what it does, the camera', () => {
  const w = more => ({ clock: { hours: 23, minutes: 59 }, weather: { hash: 1, name: 'RAIN', frozen: true }, wanted: 0, timeScale: 1, camera: { active: false }, picture: [], jobs: [], effects: [], timeline: null, state: {}, ...more });
  assert.deepEqual(worldDifferences(w(), w({ clock: { hours: 0, minutes: 0 } })), {});
  assert.deepEqual(Object.keys(worldDifferences(w(), w({ clock: { hours: 1, minutes: 0 }, wanted: 2 }))), ['clock', 'wanted']);
  assert.deepEqual(Object.keys(worldDifferences(w(), w({ weather: { hash: 1, name: 'RAIN', frozen: false } }))), ['weather']);
  const job = { name: 'j', steps: [1], every: 0, for_ms: 100 };
  assert.deepEqual(worldDifferences(w({ jobs: [job] }), w({ jobs: [{ ...job, for_ms: 50 }] })), {}, 'its time runs on');
  assert.deepEqual(worldDifferences(w({ jobs: [job] }), w({ jobs: [{ ...job, steps: [2] }] })), { jobs: 'j' });
  const camera = { active: true, pos: [0, 0, 0], rot: [0, 0, 0], fov: 50 };
  assert.deepEqual(worldDifferences(w({ camera }), w({ camera })), {});
  assert.deepEqual(Object.keys(worldDifferences(w({ camera }), w({ camera: { ...camera, fov: 40 } }))), ['camera']);
  assert.deepEqual(Object.keys(worldDifferences(w({ camera }), w())), ['camera']);
});

test('the same content is the same text, whatever the order of its fields', () => {
  assert.equal(canon({ a: 1, b: [0.1 + 0.2] }), canon({ b: [0.3], a: 1, c: undefined }));
});

test('a look is its surface and its pose, in any order; size and transparency are read, not asked', () => {
  const scale = { op: 'entity.appearance', entity: '0x1:0x2', scale: 1.6 }, colour = { op: 'setMaterial', color: '#D020C0' }, tint = { op: 'materials.set', entity: '0x1:0x2', tint: 2 }, bend = { op: 'pose.set', bone: 'neck' };
  assert.deepEqual(lookOf([scale]), { pose: [], surface: [] });
  assert.deepEqual(differences(ped({ look: [scale, colour, tint] }), ped({ look: [tint, colour] })), {});
  assert.deepEqual(Object.keys(differences(ped({ look: [colour, bend] }), ped({ look: [] }))), ['surface', 'pose']);
  const notes = [{ req: colour }, { req: { op: 'materials.restore' } }];
  assert.deepEqual(requests(notes, 'look', nameOf), [], 'its own materials back ends a colour that was asked for as a whole');
  const dyed = { op: 'entity.color', color: 'dark green', part: 'shirt' };
  assert.deepEqual(requests([{ req: { op: 'woven.colour', entity: '0x1:0x2', colour: [0, 1, 0] } }, { req: dyed }], 'look', nameOf), [dyed], 'the threads are changed by the whole call');
  assert.deepEqual(requests([{ req: { op: 'woven.colour', entity: '0x1:0x2' } }], 'setting', nameOf), [], 'a look at the threads sets nothing');
  assert.deepEqual(requests([{ req: dyed }, { req: { op: 'materials.restore' } }], 'look', nameOf), []);
});

test('who is frightened now and was not is told, and who was already is not', () => {
  assert.deepEqual(Object.keys(differences(ped({ upset: false }), ped({ upset: true }))), ['upset']);
  assert.deepEqual(differences(ped({ upset: true }), ped({ upset: true })), {});
  assert.deepEqual(differences(ped({ upset: true }), ped({ upset: false })), {});
});

test('what was over when the scene was kept is nothing to go on with', () => {
  const clip = going => ({ req: { op: 'anim.play', dict: 'd', clip: 'c' }, going });
  assert.deepEqual(differences(ped({ action: clip(false) }), ped({ action: null })), {});
  assert.deepEqual(Object.keys(differences(ped({ action: clip(true) }), ped({ action: clip(false) }))), ['action']);
});

test('weapons are told by what is missing', () => {
  const w = differences(ped({ weapons: [{ weapon: '0xA', rounds: 5, total: 50 }] }), ped({ weapons: [] })).weapons;
  assert.equal(w, '0xA: none, was 5/50');
});

test('the clock runs on after it was set', () => {
  const w = minutes => ({ clock: { hours: 9, minutes }, weather: { hash: 1, name: 'RAIN', frozen: true }, wanted: 0, timeScale: 1, camera: { active: false }, picture: [], jobs: [], effects: [], timeline: null, state: {} });
  assert.deepEqual(Object.keys(worldDifferences(w(0), w(3))), ['clock']);
  assert.deepEqual(worldDifferences(w(0), w(3), { settled: true }), {});
  assert.deepEqual(Object.keys(worldDifferences(w(0), w(4), { settled: true })), ['clock']);
});
