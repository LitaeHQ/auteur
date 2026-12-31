// The same Engine installs this module once and serves many foreground/background scripts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from '../../mcp/lang/engine.mjs';
import { install } from '../../mcp/lang/modules/correct.mjs';

const rad = Math.PI / 180;
function fixture() {
  let player = 'a';
  const world = {
    a: { position: [1, 0, 0], heading: Math.PI },
    b: { position: [2, 0, 0], heading: 0 },
  };
  const writes = [];
  class Entity {
    constructor(handle) { this.handle = handle; }
    async exists() { return !!world[this.handle]; }
  }
  const me = Object.assign(new Entity('player'), { ref: async () => player });
  const who = e => e.handle === 'player' ? player : e.handle;
  const native = {
    GET_ENTITY_COORDS: e => [...world[who(e)].position],
    GET_ENTITY_HEADING: e => world[who(e)].heading,
    SET_ENTITY_COORDS_NO_OFFSET(e, pos) { writes.push(who(e)); world[who(e)].position = [...pos]; },
    GET_ENTITY_ROTATION: e => [0, 0, world[who(e)].heading],
    SET_ENTITY_ROTATION(e, rot) { native.SET_ENTITY_HEADING(e, rot[2]); },
    SET_ENTITY_HEADING(e, angle) { writes.push(who(e)); if (!world[who(e)].stuck) world[who(e)].heading = angle; },
    batch: rows => rows.map(([name, ...args]) => native[name](...args)),
  };
  const s = { h: { pid: 5, instance: 'A', game_build: 123 } };
  const E = { bridge: { hello: s.h } };
  const intent = install({ E, s, handleOf: who, me, Entity, globals: { native }, GtaError: Error }).globals.intent;
  return { world, writes, me, E, s, intent, switchPlayer: p => { player = p; } };
}

test('intent uses degrees at its boundary and tests restored headings in degrees, not radians', async () => {
  const { world, me, intent } = fixture();
  const heading = intent.reads.heading(me);
  const check = await intent.expect([{ name: 'north', read: heading, want: { angle: 0, tol: 20 } }]);
  assert.equal(check.ok, false);
  assert.equal(await heading(), 180);
  const j = intent.journal();
  await j.entity(me);
  await intent.place(me, [10, 0, 1], 90);
  assert.equal(world.a.heading, Math.PI / 2);
  world.a.heading = 181.01 * rad; world.a.stuck = true;
  const bad = await intent.undo(j.token);
  assert.equal(bad.ok, false);
  assert.match(bad.failed[0], /restore not confirmed/);
  world.a.stuck = false;
  assert.equal((await intent.undo(j.token)).ok, true);
  assert.equal(world.a.heading, Math.PI);
  world.a.heading = -Math.PI / 2;
  assert.equal(await heading(), 270);
});

test('a switched player cannot redirect undo, and the original character can still recover', async () => {
  const { world, writes, me, intent, switchPlayer } = fixture();
  const j = intent.journal();
  await j.entity(me);
  world.a.position = [9, 0, 0];
  switchPlayer('b');
  const blocked = await intent.undo(j.token);
  assert.equal(blocked.ok, false);
  assert.match(blocked.failed[0], /changed/);
  assert.deepEqual(writes, []);
  assert.deepEqual(world.b.position, [2, 0, 0]);
  switchPlayer('a');
  assert.equal((await intent.undo(j.token)).ok, true);
  assert.deepEqual(world.a.position, [1, 0, 0]);
  assert.deepEqual(writes, ['a', 'a']);
});

test('script and connected game must both match the original session, including same-pid plugin reloads', async () => {
  const { E, s, intent, me, writes } = fixture();
  const j = intent.journal();
  await j.entity(me);
  j.add('custom', () => writes.push('custom'));
  E.bridge.hello = { ...s.h, instance: 'B' };
  const refused = await intent.undo(j.token);
  assert.equal(refused.ok, false);
  assert.match(refused.failed[0], /session/);
  s.h = E.bridge.hello;
  await intent.undo('all');
  assert.deepEqual(writes, []);
  assert.deepEqual(intent.journals(), []);
  assert.throws(() => j.add('more', () => {}), /session/);
  await assert.rejects(intent.correct([{ name: 'x', read: () => false, want: true,
    fix() { writes.push('fix'); } }], { journal: j }), /session/);
  assert.deepEqual(writes, []);
});

test('real language entry point allows undo in another script in the same game, never after a restart', async () => {
  const engine = new Engine();
  let hello = { pid: 1, instance: 'scene-one', game_build: 123, player: 'spawn' };
  engine.hello = async () => hello;
  engine.bridge.request = () => { throw Error('unexpected game call'); };
  const run = async code => {
    const r = await engine.run(code);
    assert.equal(r.ok, true, r.error?.message);
    assert.equal(r.calls, 0);
    return r.value;
  };
  const queue = () => run('const j = intent.journal(); j.add("restore", () => true); return j.token;');
  const token = await queue();
  assert.equal((await run('return await intent.undo(' + JSON.stringify(token) + ')')).ok, true);
  const stale = await queue();
  hello = { ...hello, pid: 2, instance: 'scene-two' };
  const result = await run('return await intent.undo(' + JSON.stringify(stale) + ')');
  assert.equal(result.ok, false);
  assert.equal(result.undone.length, 0);
  assert.equal((await run('return intent.journals().length')), 0);
});
