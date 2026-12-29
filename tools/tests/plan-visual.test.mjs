// Supplied reports and a real MCP worker on a private absent pipe. No game or capture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-visual-plan-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (input, api = API) => planScene(input, {}, api);
const policy = { readOnly:true, requireUndo:true };
const replay = ['scout.plan','blocking.fit','anim.rehearse','coverage.edit','coverage.audit','capture.matchTones','observations.open'];
const comparison = 'Compare two dusk takes of a neon canopy to a reference still then pick whichever keeps the sky within 8 luma levels and the sign the same shade of violet';

function blocked(p, pattern) {
  assert.equal(p.state, 'blocked');
  assert.equal(p.executed, false);
  assert.match(p.blockers.join(' '), pattern);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('do not turn a comparison of supplied evidence into a lighting change or silently drop a requirement', () => {
  const p = plan(comparison);
  blocked(p, /Clause 1: .*lighting changes/);
  blocked(p, /Clause 2: .*colour/);
  blocked(p, /Clause 2: .*luma tolerance/);
  assert.deepEqual(p.review.map(r => comparison.slice(...r.span)), comparison.split(' then '));
  blocked(plan('Frame the cafe then make the menu readable'), /Clause 2: .*legibility/);
  blocked(plan('Check the brightness and confirm the exact color'), /colour/);
  blocked(plan('Compare saved frames at dusk'), /supplied evidence/);
  blocked(plan('Compare brightness within 10 luma levels'), /tolerance/);

  const prose = '  Orbit the 🎠  ;  Orbit the 🎠 AND THEN  push in on the lettering  ';
  const draft = plan(prose);
  assert.equal(draft.state, 'draft');
  assert.deepEqual(draft.review.map(r => prose.slice(...r.span)), ['Orbit the 🎠','Orbit the 🎠','push in on the lettering']);
  assert.deepEqual(draft.steps.map(s => s.use), ['cam.orbit','cam.orbit','cam.push']);
  assert.match(draft.limits.join(' '), /Recognized leads only/);
  assert.doesNotMatch(JSON.stringify(draft), /🎠/);
});

test('offline image analysis needs no installed capture helper; point to original edit, not frozen JSON', () => {
  const sparse = API.filter(e => !['capture.status','capture.observe','game.status'].includes(e.name));
  const p = planScene(replay, policy, sparse);
  assert.equal(p.state, 'draft');
  assert.deepEqual(p.preflight, []);
  assert.ok(p.steps.every(s => s.effect === 'offline'));
  assert.deepEqual(p.steps.map(s => s.inputSteps ?? null), [null,null,null,[3],[4],null,[6]]);
  assert.match(p.steps[4].need, /same-script/);
  assert.match(p.steps[5].proof, /pick !== null/);
  assert.deepEqual(plan(['observations.read','coverage.audit']).steps.at(-1).before, ['coverage.edit']);
  for (const method of ['coverage.edit','coverage.audit','capture.matchTones']) {
    const absent = [...API.filter(x => x.name !== method), { name:method, dynamic:true }];
    blocked(plan(method === 'coverage.edit' ? 'coverage.audit' : method, absent), /missing/);
  }
});

test('only suggest post-edit observations for an audit, and full reports for tone matching', () => {
  const p = plan(['coverage.edit','capture.observe','coverage.edit','capture.observe','capture.observe','coverage.audit','capture.matchTones']);
  assert.deepEqual(p.steps[5].inputSteps, [3,4,5]);
  assert.deepEqual(p.steps[6].inputSteps, [2,4,5]);
  assert.ok(p.preflight.includes('capture.status'));
  assert.equal(plan(['game.lightStudy','capture.observe','capture.matchTones']).steps.at(-1).inputSteps, undefined);
  assert.ok(JSON.stringify(plan(Array(8).fill('coverage.audit')), null, 1).length < 14000);
});

test('real MCP: blocked comparison and offline edit, pose audit and tone contracts require zero probes', { timeout:300000 }, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const response = await call('run', { code:`
      const calls = ${JSON.stringify(replay)};
      const original = calls.slice();
      const options = ${JSON.stringify(policy)};
      const r = await game.readiness(calls,options);
      const q = await game.readiness(${JSON.stringify(comparison)});
      const c = await game.contracts(calls.slice(3,6));
      const e = coverage.edit({duration:2, boxes:{lead:{min:[-.25,-.25,0],max:[.25,.25,2],
        frame:{pos:[0,0,0],rot:[0,0,0]}}}, views:[{pos:[0,-5,1],target:[0,0,1],fov:45}],
        beats:[{at:0,roles:['lead']}]});
      const a = coverage.audit(e,{clock:{playingMs:1000,endedMs:3000},observation:{state:'partial',frames:[]}});
      const tones = capture.matchTones(null,[null],{median:8});
      return {calls,original,options,ready:[r.state,r.executed,r.liveWorldObserved,r.probes,r.plan.requiresHelperFor],
        refusal:[q.state,q.phase,q.probes,q.plan.blockers],advice:c.available.map(x => !!x.guide?.proof),
        evidence:[e.state,a.state,a.semanticVerdict,tones.state,tones.pick]};
    ` });
    const msg = response.content.find(c => c.type === 'text').text;
    assert.ok(!response.isError, msg);
    assert.equal(response._meta.requests, 0);
    assert.match(msg, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    const result = JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(result.calls, result.original);
    assert.deepEqual(result.calls, replay);
    assert.deepEqual(result.options, policy);
    assert.deepEqual(result.ready, ['offline-plan',false,false,[],[]]);
    assert.deepEqual(result.refusal, ['blocked','not-probed',[],plan(comparison).blockers]);
    assert.deepEqual(result.advice, [true,true,true]);
    assert.deepEqual(result.evidence, ['planned','inconclusive',null,'partial',null]);
  } finally { close(); }
});
