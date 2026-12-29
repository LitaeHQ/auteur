// Discovery only. Fixtures stand in for optional modules on older installs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { planFor } from '../../mcp/knowledge/intents.mjs';
import { commandEntry, sceneRoutes } from '../../mcp/lang/scene-routes.mjs';

const dir = join(tmpdir(), 'auteur-discovery-' + randomUUID());
process.env.AUTEUR_DATA = dir;
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-discovery-' + randomUUID() : join(dir, 'absent.sock');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const extras = ['scout.plan','scout.scan','blocking.plan','blocking.fit','blocking.copy','blocking.check',
  'observations.open','observations.read','observations.page'];
const full = [...API, ...extras.filter(name => !commandEntry(API, name)).map(name => ({ name }))];
const leads = (q, api = full) => sceneRoutes(q, planFor(q), api);
const uses = (q, api) => leads(q, api).paths.map(p => p.use);

test('live candidates, saved filters and two-survey deltas are different sources', () => {
  const r = leads('Which drivers are around me?');
  assert.deepEqual(r.paths.map(p => p.use), ['world.survey']);
  assert.deepEqual(r.paths[0].verify, ['world.select', 'Entity.inspect']);
  assert.match(r.paths[0].note, /absence/);
  assert.match(leads('Find an empty truck near me').gaps.join(' '), /driver link/);
  assert.deepEqual(uses('Pick props behind the bus from a saved survey'), ['world.select']);
  assert.deepEqual(uses('Compare the two saved surveys before and after the parade'), ['world.changes']);
  assert.deepEqual(uses('Survey for delivery vans then track their spacing before and after the bend'),
    ['world.survey', 'continuity.watch']);
});

test('motion, reanalysis and synchronization preserve uncertainty and do not assign tasks', () => {
  assert.deepEqual(uses('Survey the concourse for pedestrians then track their spacing through the turn'),
    ['world.survey', 'continuity.watch']);
  const take = leads('Did the pair stay in formation during the turn?').paths[0];
  assert.equal(take.use, 'continuity.watch');
  assert.ok(take.verify.includes('continuity.analyse') && take.verify.includes('continuity.at'));
  assert.deepEqual(uses('Reanalyse saved pose samples for yaw drift'), ['continuity.analyse']);
  assert.deepEqual(uses('Extract frames from the original motion take'), ['continuity.frames']);
  const time = leads('Align the saved take with a host timestamp');
  assert.deepEqual(time.paths.map(p => p.use), ['continuity.at']);
  assert.match(time.gaps.join(' '), /same script/);
  const dance = leads('Two skaters pass each other, turn to look and make eye contact.');
  assert.match(dance.gaps.join(' '), /collision.*gaze/);
  assert.ok(dance.replaced.has('looks'));
  const chase = leads('Follow the courier behind a kiosk in one continuous shot');
  assert.deepEqual(chase.paths.map(p => p.use), ['continuity.watch', 'timeline.start', 'spatial.inShot']);
  assert.match(chase.gaps.join(' '), /identity/);
  assert.deepEqual(uses('Track the courier behind the kiosk with a fixed camera'), ['continuity.watch','spatial.inShot']);
});

test('placement, light and surface constraints need more than geometry or binding success', () => {
  const layout = leads('Arrange four plinths at different depths and backlight them');
  assert.deepEqual(layout.paths.map(p => p.use), ['blocking.plan', 'capture.observe']);
  assert.match(layout.gaps.join(' '), /not staging.*shadow geometry/);
  assert.match(leads('Recolour only the trim').gaps.join(' '), /binding/);
  const colour = leads('Dye only one section of the curtain violet, leaving the fringe untouched.');
  assert.ok(colour.paths.some(p => p.use === 'materials.palette' && p.undo === 'materials.undoPalette'));
  assert.match(colour.gaps.join(' '), /share a shader/);
  assert.deepEqual(uses('Inspect the palette in read-only mode'), ['Entity.materials', 'spatial.inShot']);
});

test('optional site, stage and paging capabilities route only registered methods', () => {
  const sparse = API.filter(e => !extras.includes(e.name));
  for (const [q, use] of [
    ['Scout a floor path for a dolly', 'scout.scan'],
    ['Plan a dolly route on a supplied floor grid', 'scout.plan'],
    ['Plan marks for a trio', 'blocking.plan'],
    ['Restage the cast to avoid obstacles', 'blocking.fit'],
    ['Learn the current formation', 'blocking.copy'],
    ['Are the actors on their marks?', 'blocking.check'],
    ['Place the cast on the left', 'blocking.plan'],
    ['Page the full report', 'observations.open'],
    ['Read the next page of the saved report on paint changes', 'observations.page'],
    ['Filter the frozen snapshot for changes to lighting', 'observations.read'],
  ]) {
    assert.deepEqual(uses(q), [use], q);
    const missing = leads(q, [...sparse, { name: use, dynamic: true }]);
    assert.deepEqual(missing.paths, [], q);
    assert.match(missing.gaps.join(' '), /no matching command/);
  }
  const sparseWorld = API.filter(e => !['world.survey','continuity.analyse'].includes(e.name));
  const result = leads('Find nearby actors then measure their drift', sparseWorld);
  assert.deepEqual(result.paths.map(p => p.use), ['world.scan', 'continuity.watch']);
  assert.match(result.gaps.join(' '), /weaker sample.*No continuity analyser/);
  for (const p of result.paths)
    for (const key of [p.use, ...p.before, ...p.verify]) assert.ok(commandEntry(sparseWorld, key));
});

test('stdio: real help and run agree on new and old leads; no game or native calls', { timeout: 300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function ask(tool, args) {
    const r = await call(tool, args);
    const msg = r.content.find(c => c.type === 'text').text;
    assert.ok(!r.isError, msg);
    assert.equal(r._meta.requests, 0);
    return msg;
  }
  try {
    await Promise.all([
      ['Find nearby actors then watch their spacing', 'world.survey', 'continuity.watch'],
      ['Check how far the rig drifts during the turn', 'continuity.watch'],
      ['Orbit the fountain then fold gravity into the water', 'cam.orbit'],
      ['Rehearse a duet and film three angles', 'anim.sequence', 'capture.start'],
    ].map(async ([goal,...expected]) => {
      const code = 'const r = await game.routes(' + JSON.stringify(goal) + ',{mode:"commands"});' +
        'return {uses:r.paths.map(p=>p.use),gaps:r.gaps}';
      const [help, out] = await Promise.all([ask('help',{ goal }), ask('run',{ code })]);
      assert.match(out, /0 request\(s\) to the game carrying 0 native call\(s\)/);
      const data = JSON.parse(out.slice(out.indexOf('=> ') + 3, out.lastIndexOf('\n(')));
      for (const key of expected) assert.ok(help.includes(key) && data.uses.includes(key), goal + ' → ' + key);
      if (goal.includes('gravity')) assert.match(data.gaps.join(' '), /fold gravity/);
    }));
  } finally { close(); }
});
