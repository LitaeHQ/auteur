// Look up installation contracts against synthetic bindings and disconnected stdio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const id = 'auteur-contracts-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : join(tmpdir(), id);
process.env.AUTEUR_DATA = join(tmpdir(), id + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API, byName } = await import('../../mcp/lang/api.mjs');
const { contracts } = await import('../../mcp/lang/modules/contracts.mjs');

function never() { assert.fail('lookup must not invoke a method, getter, recipe or example'); }
class Entity { pos() { never(); } materials() { never(); } }
class Ped extends Entity { vehicle() { never(); } }
class Player extends Ped {}
class Vehicle extends Entity { driver() { never(); } }
const ctx = {
  Entity, Ped, Vehicle, Player, GtaError: Error,
  globals: {
    capture: { start: never, stop: never, get windows() { return never(); }, status: 1 },
    anim: { scene: { play: never, planCast: never }, play: never },
    cam: { orbit: never, inspect: never },
    materials: { palette: never },
    world: { survey: never, scan: never },
    timeline: { start: never, status: never },
    ext: { hidden: never },
  },
};
const pack = (names, options, registry = API) => contracts(ctx, registry, names, options);
const names = rows => rows.map(r => r.name);

test('one shared document, exact case and independent cleanup evidence, no calls', () => {
  const r = pack(['capture.start', 'capture.stop', 'capture.start', 'capture.START', 'cam', 'cam.Orbit']);
  assert.equal(r.executed, false);
  assert.deepEqual(names(r.available), ['capture.start', 'capture.stop']);
  assert.deepEqual(names(r.references), ['capture.clip']);
  assert.deepEqual(r.available.map(r => r.help), ['capture.clip', 'capture.clip']);
  assert.deepEqual(names(r.unresolved), ['capture.START', 'cam', 'cam.Orbit']);
  assert.equal(r.unresolved[0].instead, 'capture.start');
  assert.equal(r.unresolved[2].instead, 'cam.orbit');
  const doc = r.references[0];
  assert.deepEqual(doc.omitted, []);
  for (const k of ['sig', 'returns', 'example', 'summary']) assert.equal(doc[k], byName.get('capture.clip')[k]);
  const { guide } = r.available[0];
  assert.equal(guide.undo, 'capture.stop');
  assert.match(guide.proof, /saved file/);
  assert.match(guide.loss, /not undo/);
  assert.match(guide.restore, /clip by ID/);
});

test('instance, inherited and nested bindings prefer the dedicated reference; return no mutable registry data', () => {
  const args = ['Entity.pos', 'me.pos', 'me.vehicle', 'Vehicle.pos', 'Vehicle.driver', 'entity.materials', 'anim.scene.play', 'materials.palette'];
  const r = pack(args, { maxChars: 13000 });
  assert.deepEqual(r.available.map(s => s.help), ['Entity', 'Entity', 'Ped', 'Entity', 'Vehicle', 'anim.scene.play', 'materials.palette']);
  assert.equal(r.available[0].instance, true);
  assert.equal(r.available[1].via, 'Entity.pos');
  assert.equal(r.available[2].via, 'Ped.vehicle');
  assert.equal(r.available[3].instance, true);
  assert.equal(r.available[3].via, 'Entity.pos');
  assert.equal(r.unresolved[0].instead, 'Entity.materials');
  const palette = r.available.at(-1);
  assert.equal(palette.guide.undo, 'materials.undoPalette');
  assert.ok(palette.required.includes('visualConfirmed'));
  palette.required.length = palette.guide.verify.length = 0;
  const again = pack(['materials.palette']).available[0];
  assert.ok(again.required.includes('visualConfirmed') && again.guide.verify.includes('capture.observe'));
  class Override extends Entity { pos() { never(); } }
  assert.equal(contracts({ ...ctx, Vehicle: Override }, API, ['Vehicle.pos']).available.length, 0);
});

test('refuse dynamic and stale bindings, namespace hits, getters, guessed names and property-only aliases', () => {
  const registry = API.concat({ name: 'ext.hidden', dynamic: true, summary: 'CANARY', example: 'CANARY' });
  const calls = ['ext.hidden', 'capture', 'capture.windows', 'capture.status', 'cam.push', 'orbit', 'Entity', 'game.unknown'];
  const r = pack(calls, {}, registry);
  assert.deepEqual(names(r.unresolved), calls);
  assert.deepEqual(r.available, []);
  assert.deepEqual(r.references, []);
  assert.doesNotMatch(JSON.stringify(r), /CANARY/);
  const sparse = pack(['materials.palette'], {}, API.filter(a => a.name !== 'materials.undoPalette'));
  assert.match(sparse.available[0].guide.blockers.join(' '), /materials.undoPalette/);
});

test('budget applies to the complete pretty JSON; all omissions explicit and no clipped examples', () => {
  const calls = ['timeline.start', 'timeline.status', 'cam.orbit', 'anim.scene.play', 'materials.palette', 'world.survey', 'cam.inspect', 'capture.start'];
  for (const maxChars of [4096, 4567, 7000, 13000]) {
    const r = pack(calls, { maxChars });
    assert.ok(JSON.stringify(r, null, 1).length <= maxChars);
    assert.deepEqual(names(r.available), calls);
    assert.ok(r.references.some(ref => ref.omitted.length));
    for (const ref of r.references) for (const key of ['sig', 'returns', 'summary', 'example']) {
      if (ref.omitted.includes(key)) assert.ok(!(key in ref));
      else assert.equal(ref[key], byName.get(ref.name)[key]);
    }
  }
  const big = API.map(a => a.name === 'world.survey' ? { ...a, example: 'x'.repeat(6001) } : a);
  assert.deepEqual(pack(['world.survey'], { maxChars: 13000 }, big).references[0].omitted, ['example']);
});

test('bad input, code, getters, sparse lists and unbounded size are not accepted', () => {
  const accessor = Object.defineProperty([], 0, { get: never });
  for (const bad of [null, 'world.survey', [], [null], accessor, new Array(1), Array(9).fill('world.scan'),
    ['cam.orbit()'], ['await world.scan'], ['x'.repeat(65)], ['cam..frame'], ['place.fit; throw Error()']])
    assert.throws(() => pack(bad), /game\.contracts/);
  for (const bad of [{ execute: true }, null, [], { get maxChars() { return never(); } }, ...[1, 4095, 13001, NaN, 6000.5, '7000'].map(maxChars => ({ maxChars }))])
    assert.throws(() => pack(['world.scan'], bad), /game\.contracts/);
});

test('MCP stdio: a proposed vocabulary, planner handoff and a constrained response with no game contact', { timeout: 300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code, maxChars) {
    const r = await call('run', { code });
    const text = r.content.find(x => x.type === 'text').text;
    assert.ok(!r.isError, text);
    assert.equal(r._meta.requests, 0);
    assert.match(text, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text, /\(cut:|nested too deep/);
    const body = text.slice(text.indexOf('=> ') + 3, text.lastIndexOf('\n('));
    assert.ok(body.length <= maxChars);
    return JSON.parse(body);
  }
  try {
    assert.match((await call('help', { goal: 'game.contracts' })).content[0].text, /maxChars/);
    const calls = ['cam.lookAt', 'cam.frame', 'capture.start', 'cam.set', 'capture.stop', 'cam.release'];
    const r = await run('return await game.contracts(' + JSON.stringify(calls) + ')', 7000);
    assert.deepEqual(names(r.available), calls);
    assert.deepEqual(names(r.references), ['cam', 'capture.clip']);
    assert.ok(r.references.every(ref => ref.omitted.length === 0));
    const q = await run('const p = await game.plan(["world.survey","materials.palette","capture.start","cam.orbit"]); return await game.contracts([...p.steps.map(s => s.use), "me.pos", "Entity.materials", "cam.ORBIT", "world.missing"], {maxChars:4096})', 4096);
    assert.deepEqual(names(q.available), ['world.survey', 'materials.palette', 'capture.start', 'cam.orbit', 'me.pos', 'Entity.materials']);
    assert.deepEqual(names(q.unresolved), ['cam.ORBIT', 'world.missing']);
    assert.ok(q.references.some(ref => ref.omitted.length));
  } finally { close(); }
});
