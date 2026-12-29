// Talk to a real MCP worker configured with an absent pipe. Neither a draft
// nor a provided sample report can authorize movement or arm a cue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-arrival-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const original = 'Rehearse the host walking to a chalk mark and waving on arrival.';
const scenic = [
  'Rehearse a dancer stepping from the riser onto the taped X 🪞.',
  'Once both feet settle there, cue the fanfare.',
];
const city = 'Drive the taxi to the depot and start recording upon arrival.';
const arrival = 'arrival-dependency', walk = 'walk-to-mark';
const walkLeads = ['blocking.walkPlan','blocking.walkCheck'];
const policy = {readOnly:true, requireUndo:true};

function blocked(p, reason) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  assert.match(p.blockers.join(' '),reason);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('mark geometry and arrival-triggered action are separate unmet obligations', () => {
  const p = plan(original);
  blocked(p,/arbitrary-mark NPC task.*depends on arrival.*not an arrival gate/);
  assert.deepEqual(p.review,[{clause:1,span:[0,original.length],unmet:[walk,arrival],leads:walkLeads}]);
  assert.match(p.contractLeads['blocking.walkPlan'],/blocked provider state/);
  assert.match(p.contractLeads['blocking.walkCheck'],/exact arrival instant or permission/);
  assert.doesNotMatch(JSON.stringify(p),/chalk|host walking/);

  const q = plan(scenic.join(' '));
  blocked(q,/Clause 1: .*authored mark.*Clause 2: .*depends on arrival/);
  assert.deepEqual(q.review.map(r=>scenic.join(' ').slice(...r.span)),scenic);
  assert.deepEqual(q.review.map(r=>r.unmet),[[walk],[arrival]]);
  assert.deepEqual(q.review.map(r=>r.leads),[walkLeads,walkLeads]);
  assert.doesNotMatch(JSON.stringify(q),/🪞|fanfare|riser/);

  const found = plan('Have the guest stroll from the bench to the blue tape mark then wave on arrival.');
  blocked(found,/Clause 1: .*authored mark.*Clause 2: .*depends on arrival/);
  assert.deepEqual(found.review.map(r=>r.unmet),[[walk],[arrival]]);
  const crossed = plan('Make the soloist bow after the stagehand reaches the second mark.');
  blocked(crossed,/depends on arrival/);
  assert.deepEqual(crossed.review[0].unmet,[arrival]);
  assert.deepEqual(crossed.review[0].leads,walkLeads);
  assert.deepEqual(plan('Walk the actor to [15,30,1] and nod on arrival.').review[0].unmet,[walk,arrival]);
});

test('missing and wrong-case references do not dismiss either obligation', () => {
  const noMethods = [...API.filter(x=>!walkLeads.includes(x.name)), ...walkLeads.map(name=>({name,dynamic:true})), {name:'blocking.WALKCHECK'}];
  const p = plan(original,{},noMethods);
  blocked(p,/depends on arrival/);
  assert.deepEqual(p.blockers,plan(original).blockers);
  assert.deepEqual(p.review[0].unmet,[walk,arrival]);
  assert.equal(p.contractLeads,undefined);
  const noContinuity = API.filter(x=>x.name !== 'continuity.frames');
  assert.deepEqual(Object.keys(plan(original,{},noContinuity).contractLeads), ['blocking.walkPlan']);
  const diagnostic = plan(walkLeads,policy);
  assert.equal(diagnostic.state,'draft');
  assert.ok(diagnostic.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(diagnostic.steps[1].inputSteps,[1]);
  assert.match(diagnostic.steps[1].proof,/no cue is gated or task confirmed/);
  assert.deepEqual(diagnostic.preflight,[]);
});

test('car arrival, an independent watch and ordered changes do not become on-foot cues', () => {
  const p = plan(city);
  blocked(p,/depends on arrival/);
  assert.deepEqual(p.review[0].unmet,[arrival]);
  assert.equal(p.contractLeads,undefined);
  const watch = plan('Watch the taxi until it reaches its second waypoint.');
  assert.equal(watch.state,'draft');
  assert.deepEqual(watch.steps.map(s=>s.use),['journey.watch']);
  assert.ok(watch.review.every(r=>!r.unmet));
  const ordinary = plan('Film an orbit around the tower then push in');
  assert.equal(ordinary.state,'draft');
  assert.deepEqual(ordinary.steps.map(s=>s.use),['capture.start','cam.orbit','cam.push']);
  const uneventful = plan('Rehearse pacing back and forth next to the window.');
  assert.equal(uneventful.state,'draft');
  assert.deepEqual(uneventful.steps.map(s=>s.use),['anim.sequence']);
  const long = Array(8).fill('Walk to the chalk mark, wave on arrival.').join(' ');
  const q = plan(long);
  blocked(q,/Clause 8: .*depends on arrival/);
  assert.equal(q.review.length,8);
  assert.ok(JSON.stringify(q,null,1).length < 14000);
});

test('real MCP: arrival obligations survive replay and tools cannot make a cue ready', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|chalk|riser|🪞|fanfare/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const results = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify([original,scenic.join(' '),city]) + ') {',
      '  const p = await game.plan(brief);',
      '  const r = await game.readiness(brief);',
      '  const calls = Object.keys(p.contractLeads ?? {});',
      '  const c = calls.length ? await game.contracts(calls) : null;',
      '  results.push([p.state,p.executed,p.steps,p.review.map(x=>x.unmet),',
      '    r.phase,r.probes,c?.available.map(x=>x.name),c?.unresolved]);',
      '}',
      'return results;',
    ].join('\n'));
    assert.deepEqual(results,[
      ['blocked',false,[],[[walk,arrival]],'not-probed',[],walkLeads,[]],
      ['blocked',false,[],[[walk],[arrival]],'not-probed',[],walkLeads,[]],
      ['blocked',false,[],[[arrival]],'not-probed',[],null,null],
    ]);

    const proof = await run(
      'const p = blocking.walkPlan({role:"lead",from:[0,0,1],to:[3,0,1]});' +
      'const rows = xs => xs.map((x,i)=>({startMs:250*i,endMs:250*i+20,poses:{lead:{pos:[x,0,1],rotDeg:[0,0,0]}}}));' +
      'const good = blocking.walkCheck(p.spec,rows([0,.5,1,1.5,2,2.5,2.98,3.02,3.01]));' +
      'const left = blocking.walkCheck(p.spec,rows([0,.5,1,1.5,2,2.5,3,3,2.55]));' +
      'return [p.state,p.executed,p.provider.state,good.state,good.source,good.provider.state,good.executed,good.visualConfirmed,left.state,left.reason];'
    );
    assert.deepEqual(proof,['blocked',false,'unsupported','observed','provided','unsupported',false,null,'not_observed','not_on_final_mark']);
  } finally { close(); }
});
