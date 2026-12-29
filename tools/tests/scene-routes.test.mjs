// Offline by construction: only the last case starts an MCP worker, on a private absent pipe.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { apiGoals } from '../../mcp/knowledge/goals.mjs';
import { planFor } from '../../mcp/knowledge/intents.mjs';
import { commandEntry, sceneRoutes } from '../../mcp/lang/scene-routes.mjs';
import { install } from '../../mcp/lang/modules/routes.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-routes-'));
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-routes-' + randomUUID() : path.join(dir, 'absent.sock');
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { API } = await import('../../mcp/lang/api.mjs');
const K = await import('../../mcp/knowledge/index.mjs');
const { orient } = await import('../../mcp/lang/assist.mjs');
await K.ready();
const mock = (globals = {}, know = async () => K) => install({ globals, know, GtaError: Error }).into.game.routes;
const brief = { mode: 'commands' };
const plan = (goal, api = API) => sceneRoutes(goal, planFor(goal), api);
const house = 'Make a drivable car out of scaled-down buildings with pink windows';
const clad = 'Make a drivable car out of wall panels with pink windows';
const dance = 'Rehearse two dancers and film each from three angles then restore everything';
const withNames = names => [...API, ...names.filter(name => !commandEntry(API, name)).map(name => ({ name }))];

test('the offline API goal set ranks the requested call in the first three results', () => {
  for (const [goal, target] of apiGoals)
    assert.ok(K.search(goal, { kinds: 'api', limit: 3 }).some(hit => hit.id === target), goal + ' → ' + target);
  assert.deepEqual(K.search('nonexistentword visible camera', { kinds: 'api' }), []);
});

test('the same scene leads reach help and game.routes, including separate visual and motion evidence', async () => {
  const { paths, commands } = await mock()(house, { ...brief, limit: 1 });
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'prefab.car');
  const text = K.orient(house).text;
  // The leading calls stand in full, so that nobody looks them up again; what stands around them stays short.
  const beside = text.split('\n'), from = beside.findIndex(l => l.startsWith('Calls (current API)')), to = beside.findIndex((l, i) => i > from && !l.startsWith(' '));
  assert.ok(from >= 0);
  assert.ok([...beside.slice(0, from), ...(to < 0 ? [] : beside.slice(to))].join('\n').length <= 2450);
  assert.ok(text.length <= 8500);
  assert.doesNotMatch(beside.filter(l => !l.startsWith('      ')).join('\n'), /windowTint|vehicle\.paint/i);  // not offered; another call's own text may name them
  assert.deepEqual(paths.map(p => p.topic), ['Shell', 'Material', 'Drive test', 'Framing']);
  for (const p of paths) {
    for (const key of [p.use, ...p.before, ...p.verify, p.undo].filter(Boolean)) {
      assert.ok(commandEntry(API, key), 'registered command ' + key);
      assert.ok(text.includes(key), 'help leads include ' + key);
    }
  }
  assert.match(paths[0].note, /Assembly\.delete/);
  assert.equal(plan(clad).paths[0].use, 'place.around');
  assert.equal(plan(clad).paths[0].undo, 'place.undo');
  assert.ok(paths[1].verify.includes('Entity.materials') && paths[1].verify.includes('shot'));
  assert.ok(paths[2].verify.includes('Entity.pos') && paths[2].verify.includes('Entity.heading'));
  assert.match(paths[2].note, /not motion/);
  assert.equal(plan('Tint my car windows pink').paths[0].use, 'Vehicle.windowTint');
});

test('paths adapt to installed modules and fail honestly with missing action or undo', () => {
  const api = withNames(['prefab.parts', 'cam.inspect', 'materials.palette', 'materials.undoPalette', 'anim.rehearse', 'anim.scene.planCast']);
  const { paths } = plan(clad, api);
  assert.ok(paths[0].before.includes('prefab.parts'));
  assert.equal(paths[1].use, 'materials.palette');
  assert.equal(paths[1].undo, 'materials.undoPalette');
  assert.equal(paths[3].use, 'cam.inspect');
  assert.ok(plan(dance, api).paths[0].before.includes('anim.rehearse'));
  assert.ok(plan('Check cast bindings in the engine scene', api).paths[0].before.includes('anim.scene.planCast'));
  const augmented = withNames(['prefab.parts', 'capture.observe']);
  assert.ok(plan('Find panels matching these dimensions', augmented).paths.some(p => p.use === 'prefab.parts'));
  assert.ok(plan('Compare brightness before and after', augmented).paths.some(p => p.use === 'capture.observe'));
  const sparse = api.filter(a => !['place.undo', 'Entity.setMaterial', 'materials.palette'].includes(a.name));
  const missing = plan(clad, sparse);
  assert.ok(!missing.paths.some(p => p.topic === 'Material'));
  assert.ok(!missing.paths[0].undo);
  assert.match(missing.gaps.join(' '), /recovery call unavailable.*no matching command/);
});

test('read-only, negated and unfamiliar clauses do not imply successful action', async () => {
  const inspect = await mock()('Check the shaders without changing any materials; do not record', brief);
  assert.equal(inspect.paths[0].use, 'Entity.materials');
  assert.ok(!inspect.paths.some(p => p.use === 'capture.start' || p.use === 'Entity.setMaterial' || p.use === 'materials.palette'));
  assert.ok(!plan('Verify it').paths.some(p => p.use === 'intent.correct'));
  const r = await mock()('Orbit the van then fold the sky', brief);
  assert.equal(r.paths[0].use, 'cam.orbit');
  assert.match(r.gaps.join(' '), /fold the sky/);
  assert.equal(plan('Take a snapshot and restore weather').paths.some(p => p.use === 'place.snap'), false);
  assert.doesNotMatch(K.orient('Pan around the van').text, /place\.around/);
});

test('named calls and grouped aliases resolve to their actual signatures and evidence', async () => {
  const down = { hello: async () => { throw Error('offline'); }, know: async () => null,
    evidence: () => ({ verified: { entries: { 'intent.journal': { ok: true, where: 'sim', at: '2026-03-16' } } } }) };
  for (const [query, name] of [
    ['cam.frame', 'cam'], ['intent.undo', 'intent.journal'], ['capture.stop()', 'capture.clip'],
    ['timeline.start', 'timeline'], ['Entity.pos', 'Entity'], ['entity', 'entity'], ['Entity', 'Entity'],
    ['vehicle.driver', 'Vehicle'], ['entity.setMaterial', 'Entity.setMaterial'], ['anim.scene.play', 'anim.scene.play'],
  ]) {
    const expected = API.find(a => a.name === name);
    const text = await orient(down, query);
    assert.ok(text.startsWith(expected.sig), query + ' must show ' + name);
    if (query === 'intent.undo') assert.match(text, /against the simulator/);
  }
  const offline = await orient(down, house);
  assert.match(offline, /not built[\s\S]+place\.around/);
  assert.ok(offline.length < 2000);
});

test('separate actor playback, engine binding, layer evidence and correction checkpoints', async () => {
  assert.match(K.orient('Trigger a handshake animation sequence').text, /anim\.resolve/);
  const d = plan(dance).paths;
  assert.deepEqual(d.map(p => p.topic), ['Choreography', 'Framing', 'Recording', 'Recovery']);
  assert.ok(d[2].verify.includes('capture.stop'));
  const performer = plan('Wave while walking and verify upper body playback').paths[0];
  assert.equal(performer.use, 'anim.layer');
  assert.equal(performer.undo, 'anim.stopLayer');
  assert.ok(performer.verify.includes('anim.layers'));
  const act = plan('Play an engine scene then fix it and save a routine').paths;
  assert.ok(act[0].before.includes('anim.scene.recipe'));
  assert.equal(act[0].use, 'anim.scene.play');
  assert.ok(act.some(p => p.use === 'intent.correct' && p.undo === 'intent.undo'));
  assert.ok(act.some(p => p.use === 'ext.define'));
  const place = plan('Snap to the hand bone and fix it').paths;
  assert.equal(place[0].use, 'place.snap');
  assert.equal(place[0].undo, 'place.undo');
  assert.equal(plan('Fit a panel flush with the van').paths[0].use, 'place.fit');
});

test('mode commands reads only current recipe metadata; skips candidate lookup and handles registry failure', async () => {
  const forbidden = () => { throw Error('unexpected lookup'); };
  const globals = { native: { find: forbidden }, scripts: { search: forbidden }, ext: { source: forbidden, list: () => [
    { name: 'dancerCue', summary: 'secret summary', tags: ['dancers'], compatibility: 'legacy', checkedHere: false, code: 'secret code' },
    { name: 'closeup', summary: 'secret summary', tags: ['dancer'], compatibility: 'checked-here', checkedHere: true, cleanup: 'secret cleanup' },
    { name: 'unrelated', summary: 'secret summary', tags: ['van'] },
  ] } };
  const routes = mock(globals, forbidden);
  const { recipes } = await routes(dance, { ...brief, limit: 1 });
  assert.deepEqual(recipes, [{ name: 'closeup', matched: ['dancer'], compatibility: 'checked-here', checkedHere: true, inspect: 'ext.source("closeup")' }]);
  assert.doesNotMatch(JSON.stringify(recipes), /secret/);
  globals.ext.list = forbidden;
  const r = await routes(dance, brief);
  assert.match(r.gaps.join(' '), /recipes unavailable/);
  assert.ok(r.paths.some(p => p.use === 'anim.sequence'));
  await assert.rejects(routes(house, { mode: 'execute' }), /mode/);
  await assert.rejects(routes(house, { limit: 0 }), /limit/);
});

test('legacy native and script discovery retains bounded call-site context without executing the candidate', async () => {
  const events = [];
  const routes = mock({
    native: { find: name => [{ name, signature: name + '()', trust: 'unproven' }] },
    scripts: {
      search: async words => { events.push(words); return { indexed: true, results: [{ script: 'demo', match: 'name' }] }; },
      callers: async name => { events.push(name); return { callers: [{ script: 'demo', lines: [3] }] }; },
      source: async (script, opts) => { events.push(script, opts.line); return { found: true, fromLine: 2, text: 'a\nGET_ENTITY_COORDS()\nb\nc' }; },
    },
  });
  const result = await routes('GET_ENTITY_COORDS', { context: 1 });
  assert.deepEqual(result.paths, []);
  assert.deepEqual(events, ['GET ENTITY COORDS', 'GET_ENTITY_COORDS', 'demo', 2]);
  assert.equal(result.source.text, 'a\nGET_ENTITY_COORDS()\nb');
  assert.equal(result.natives[0].trust, 'unproven');
  assert.equal(result.scripts[0].script, 'demo');
});

test('real stdio MCP help and run discover a just-defined recipe offline without running it', { timeout: 300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const text = async (tool, args) => {
      const result = await call(tool, args);
      const message = result.content.find(c => c.type === 'text').text;
      assert.ok(!result.isError, message);
      return message;
    };
    const help = await text('help', { goal: dance });
    assert.match(help, /anim\.sequence/);
    assert.match(help, /capture\.start/);
    const run = await text('run', { code: [
      'await ext.define({ name: "dancerTiming", summary: "Dancer rehearsal timing for tests only.", code: "throw Error(\\"must not execute\\")" });',
      'const result = await game.routes(' + JSON.stringify(dance) + ', { mode: "commands" });',
      'const removed = ext.remove("dancerTiming");',
      'return { actions: result.paths.map(p => p.use), recipes: result.recipes, removed };',
    ].join('\n') });
    assert.match(run, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    const data = JSON.parse(run.slice(run.indexOf('=> ') + 3, run.lastIndexOf('\n(')));
    assert.ok(data.actions.includes('anim.sequence'));
    assert.equal(data.recipes[0].name, 'dancerTiming');
    assert.equal(data.recipes[0].checkedHere, false);
    assert.ok(data.removed);
    assert.doesNotMatch(run, /must not execute|for tests only/);
  } finally { close(); }
});
