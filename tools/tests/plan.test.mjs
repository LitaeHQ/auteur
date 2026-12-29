// Static contracts and one real MCP client; no game, simulator, network or saved recipes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-plan-'));
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-plan-' + randomUUID() : path.join(dir, 'absent.sock');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { API } = await import('../../mcp/lang/api.mjs');
const { commandEntry } = await import('../../mcp/lang/scene-routes.mjs');
const { planScene, install } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (input, options = {}, api = API) => planScene(input, options, api);
const uses = rows => rows.map(s => s.use);
const brief = 'Align a sign flush against the kiosk then film an orbit around the kiosk then push in on the lettering';

function blocked(p, reason) {
  assert.equal(p.state, 'blocked');
  assert.equal(p.executed, false);
  assert.match(p.blockers.join(' '), reason);
  for (const k of ['steps', 'preflight', 'recheck', 'finally']) assert.deepEqual(p[k], []);
}

test('ordered beats preserve setup before recording and serialize separate camera lifetimes', () => {
  const p = plan(brief);
  assert.equal(p.state, 'draft');
  assert.equal(p.source, 'heuristic');
  assert.deepEqual(uses(p.steps), ['place.fit', 'capture.start', 'cam.orbit', 'cam.push']);
  assert.ok(p.steps.slice(2).every(s => s.close.includes('handle')));
  assert.equal(p.steps[1].help, 'capture.clip'); // real grouped reference
  assert.deepEqual(uses(p.finally), ['capture.stop', 'place.undo']);
  assert.match(p.limits.join(' '), /No live support/);
  assert.equal(p.executed, false);
});

test('same-script token ownership survives repeated placements; recording closes before LIFO recovery', () => {
  const calls = ['spawn.model', 'place.fit', 'place.align', 'capture.start', 'journey.watch', 'materials.palette'];
  const p = plan(calls);
  assert.equal(p.state, 'draft');
  assert.deepEqual(uses(p.steps), calls);
  assert.deepEqual(p.finally.map(x => [x.for, x.use]), [
    [4, 'capture.stop'], [6, 'materials.undoPalette'], [3, 'place.undo'], [2, 'place.undo'], [1, 'Entity.delete'],
  ]);
  assert.deepEqual(p.recheck.map(x => [x.for, x.use]), [[2, 'place.recheck'], [3, 'place.recheck']]);
  assert.ok(p.preflight.includes('capture.status'));
  assert.ok(p.steps.at(-1).verify.includes('capture.colourChange'));
  assert.deepEqual(plan(['journey.watch', 'place.fit', 'place.snap']).recheck, []);
  assert.deepEqual(plan(['place.snap', 'journey.watch']).recheck, []); // not supported by place.recheck
  assert.equal(plan(['place.fit', 'materials.palette'], { requireUndo: true }).state, 'draft');
  p.steps[1].before.splice(0);
  assert.deepEqual(plan(calls).steps[1].before, ['spatial.box']); // no mutable registry leakage
});

test('read-only and recovery policies reject hidden effects and non-invertible actions', () => {
  for (const use of ['game.weather', 'cam.inspect', 'materials.palette', 'capture.start', 'journey.drive', 'anim.layer', 'intent.correct'])
    blocked(plan(use, { readOnly: true }), /not read-only/);
  for (const use of ['game.weather', 'journey.drive', 'anim.sequence', 'capture.start', 'me.enter', 'intent.correct'])
    blocked(plan(use, { requireUndo: true }), /./);
  assert.deepEqual(uses(plan('Watch my trip via two waypoints without driving', { readOnly: true }).steps), ['journey.watch']);
  const p = plan(['anim.rehearse', 'game.lightPlan', 'journey.plan', 'prefab.parts'], { readOnly: true });
  assert.equal(p.state, 'draft');
  assert.deepEqual(p.preflight, []);
  assert.deepEqual(p.finally, []);
});

test('no actionable prefix on unsupported intent, ambiguity, contradictory constraints or overlapping takes', () => {
  blocked(plan('Orbit the van then fold the sky'), /Clause 2/);
  blocked(plan('Orbit the car while driving to two stops'), /synchronization/);
  blocked(plan('Never orbit the van'), /exclusion/);
  blocked(plan('Film a dance then restore everything'), /full restoration/);
  blocked(plan(['capture.start', 'cam.orbit', 'capture.start']), /One recording/);
  blocked(plan(['place.fit', 'ext.define']), /no reviewed contract/);
  blocked(plan('ext.myNewRecipe'), /no reviewed contract/);
  const p = plan('Orbit then ' + 'throw Error("do not echo")');
  blocked(p, /Clause 2/);
  assert.doesNotMatch(JSON.stringify(p), /throw Error/);
});

test('unavailable action, preparatory read, verifier, recovery or preflight blocks the whole plan', () => {
  const calls = ['place.around', 'journey.watch', 'materials.palette', 'capture.start', 'cam.push'];
  for (const missing of ['game.status', 'spatial.box', 'place.recheck', 'materials.undoPalette', 'capture.colourChange',
    'materials.palette', 'capture.status', 'capture.clip', 'timeline.status', 'place.undo']) {
    const sparse = API.filter(a => a.name !== missing);
    sparse.push({ name: missing, dynamic: true });
    blocked(plan(calls, {}, sparse), /missing/i);
  }
  const sparse = API.filter(a => a.name !== 'world.survey');
  assert.ok(plan(calls, {}, sparse).preflight.includes('world.scan'));
  assert.ok(plan(calls, {}, [...sparse, { name: 'world.survey' }]).preflight.includes('world.survey'));
});

test('all suggested calls resolve on the installed API and bounded replies fit the MCP output budget', () => {
  for (const calls of [
    ['game.weather', 'Vehicle.windowTint', 'anim.sequence', 'anim.scene.play', 'anim.layer', 'game.lightStudy', 'me.enter', 'intent.correct'],
    ['spawn.model', 'place.snap', 'cam.flyover', 'cam.establish', 'cam.inspect', 'timeline.start', 'capture.observe', 'intent.journals'],
    ['world.scan', 'Entity.materials', 'spatial.inShot', 'intent.expect', 'cam.push', 'journey.drive', 'anim.rehearse', 'prefab.parts'],
    [...Array(7).fill('place.around'), 'journey.watch'], Array(8).fill('materials.palette'),
  ]) {
    const p = plan(calls);
    assert.equal(p.state, 'draft', p.blockers.join('; '));
    for (const n of [...p.preflight, ...p.steps.flatMap(s => [s.use, s.help, ...s.before, ...s.verify]), ...uses(p.recheck), ...uses(p.finally)])
      assert.ok(commandEntry(API, n), n);
    assert.ok(JSON.stringify(p, null, 1).length < 14000);
  }
});

test('bounds and invalid options fail closed; planning does not call context or inspect extensions', async () => {
  for (const bad of [null, '', 'x'.repeat(601), [], new Array(1), Array(9).fill('cam.orbit'), ['cam.orbit()'], [null], ['object']])
    assert.throws(() => plan(bad), /game\.plan/);
  for (const bad of [null, [], { readOnly: 1 }, { requireUndo: 'true' }, { execute: true }])
    assert.throws(() => plan('cam.push', bad), /game\.plan/);
  const ctx = new Proxy({ GtaError: Error }, { get(obj, key) { assert.equal(key, 'GtaError'); return obj[key]; } });
  assert.deepEqual(await install(ctx).into.game.plan(brief), plan(brief));
});

test('MCP stdio discovers the planner and returns a compound take with no game requests', { timeout: 300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    async function text(tool, args) {
      const result = await call(tool, args);
      const message = result.content.find(c => c.type === 'text').text;
      assert.ok(!result.isError, message);
      return message;
    }
    assert.match(await text('help', { goal: 'game.plan' }), /requireUndo/);
    const msg = await text('run', { code: 'return await game.plan(' + JSON.stringify(brief) + ')' });
    assert.match(msg, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ') + 3, msg.lastIndexOf('\n('))), plan(brief));
  } finally { close(); }
});
