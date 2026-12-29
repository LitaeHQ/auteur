// Fixed-camera practical evidence guidance through a real MCP worker with no
// game pipe. Synthetic geometry is not a light measurement or fixture state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-practical-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const lamp = [
  'Plan an off-frame practical bulb for a locked camera on two matte wall patches at night 🪁',
  'compare off → magenta → off and keep the control patch unchanged',
  'check whether the colour change actually lit the target or if it just looks brighter.',
];
const night = 'Choose a hanging bulb just outside the picture on an already loaded set. Keep the view and stable weather throughout, compare the target region against a separate untouched control. Make a sharply edged shadow on the cabinet.';
const archived = 'Compare saved stills of a practical lamp off/on/off with a control patch to see whether it illuminated the matte wall.';
const live = 'Use practical.take and film the wall.';
const methods = ['practicalLayout.plan','practical.plan'];
const layout = 'practical-layout', site = 'practical-site', regions = 'practical-regions';
const control = 'practical-control', phase = 'practical-lamp-state', visual = 'practical-appearance', limits = 'practical-limits';
const review = {readOnly:true, requireUndo:true};

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('night, camera, sample patches, control and lamp labels remain separate and unverified', () => {
  const brief = lamp.join('; ');
  const p = plan(brief);
  blocked(p);
  assert.deepEqual(p.review.map(r=>brief.slice(...r.span)),lamp);
  assert.deepEqual(p.review.map(r=>r.unmet),[[layout,site,regions],[site,regions,control,phase],[visual]]);
  assert.deepEqual(p.review.map(r=>r.leads),[methods,[methods[1]],undefined]);
  assert.match(p.blockers.join(' '),/21:00–04:59.*unchanged capture window.*Do not silently change clock.*stationary matte.*untouched control.*no emitter getter.*independent visual review/);
  assert.match(p.contractLeads[methods[0]],/supplied geometry, not an illumination/);
  assert.match(p.contractLeads[methods[1]],/no emitter readback.*camera lease.*light measurement/);
  assert.doesNotMatch(JSON.stringify(p),/🪁|magenta|game\.lightStudy|practical\.take/);

  const split = plan('Plan a hanging bulb just outside the picture then sample off then colour then off.');
  blocked(split);
  assert.deepEqual(split.review.slice(1).map(r=>r.unmet),Array(3).fill([site,regions,phase]));
  assert.deepEqual(split.review.slice(1).map(r=>r.leads),Array(3).fill([methods[1]]));

  const q = plan(night);
  blocked(q);
  assert.deepEqual(q.review.map(r=>r.unmet),[[layout,site,regions],[site,regions,control],[visual,limits]]);
  assert.deepEqual(q.review[2]?.leads,undefined);
  assert.match(q.blockers.at(-1),/cannot direct a beam.*prescribe shadows/);
  const bright = plan('Make the red lantern itself glow brighter at noon and shape the beam on the wall.');
  blocked(bright);
  assert.ok(bright.review[0].unmet.includes(limits));
});

test('passive footage comparison and unavailable methods cannot authorize a take', () => {
  const p = plan(archived);
  blocked(p);
  assert.deepEqual(p.review[0].unmet,[regions,control,phase,visual]);
  assert.match(p.blockers.join(' '),/does not request new capture or lighting changes/);
  assert.equal(p.contractLeads,undefined);
  const q = plan(live);
  blocked(q);
  assert.deepEqual(q.review[0].unmet,['explicit-live-take']);
  blocked(plan(['practical.take']));
  const names = new Set(methods);
  const sparse = [...API.filter(x=>!names.has(x.name)), ...methods.map(name=>({name,dynamic:true})), {name:'practical.PLAN'}];
  const r = plan(lamp.join('; '),{},sparse);
  blocked(r);
  assert.deepEqual(r.blockers,plan(lamp.join('; ')).blockers);
  assert.ok(!r.contractLeads);
});

test('the offline parameter plan accepts supplied data, not a layout receipt, lease or permission', () => {
  const p = plan(methods,review);
  assert.equal(p.state,'draft');
  assert.deepEqual(p.preflight,[]);
  assert.deepEqual(p.finally,[]);
  assert.ok(p.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(p.steps[1].inputSteps,[1]);
  assert.match(p.steps[1].need,/recommendation\.takeArguments.*camera ID separately.*no live binding or Story Mode confirmation/);
  assert.match(p.steps[1].proof,/command labels.*no emitter readback/i);
  assert.equal(plan(methods[1],review).steps[0].inputSteps,undefined);
  const ordinary = plan('Plan dusk lighting then push in.');
  assert.equal(ordinary.state,'draft');
  assert.deepEqual(ordinary.steps.map(s=>s.use),['game.lightPlan','cam.push']);
  const stockProp = plan('Orbit the brass lamp on the plinth.');
  assert.equal(stockProp.state,'draft');
  assert.deepEqual(stockProp.steps.map(s=>s.use),['cam.orbit']);
  const many = plan(Array(8).fill('Plan lamp off-frame at night;').join(' '));
  blocked(many);
  assert.equal(many.review.length,8);
  assert.ok(JSON.stringify(many,null,1).length < 14000);
});

test('real MCP: invented lamp mark and legal crops still do not provide emitter or capture evidence', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|🪁|magenta/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const results = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify([lamp.join('; '),night,archived,live,'Plan dusk lighting then push in.']) + ') {',
      ' const p = await game.plan(brief);',
      ' const r = p.state === "blocked" ? await game.readiness(brief) : null;',
      ' const names = Object.keys(p.contractLeads ?? {});',
      ' const c = names.length ? await game.contracts(names) : null;',
      ' results.push([p.state,p.executed,p.steps.map(s=>s.use),p.review.map(x=>x.unmet ?? []),',
      '  r?.phase,r?.probes,c?.available.map(x=>x.name),c?.unresolved]);',
      '}',
      'return results;',
    ].join('\n'));
    assert.deepEqual(results,[
      ['blocked',false,[],[[layout,site,regions],[site,regions,control,phase],[visual]],'not-probed',[],methods,[]],
      ['blocked',false,[],[[layout,site,regions],[site,regions,control],[visual,limits]],'not-probed',[],methods,[]],
      ['blocked',false,[],[[regions,control,phase,visual]],'not-probed',[],null,null],
      ['blocked',false,[],[['explicit-live-take']],'not-probed',[],null,null],
      ['draft',false,['game.lightPlan','cam.push'],[[],[]],null,null,null,null],
    ]);

    const proof = await run(
      'const patch=x=>({center:[x,10,1.5],right:[1,0,0],up:[0,0,1],sizeM:[2,2]});' +
      'const spec={view:{pos:[0,0,1.5],target:[0,10,1.5],fov:48,width:640,height:360},' +
      'target:patch(-2.5),control:patch(3),fixture:{min:[-.2,-.2,-.3],max:[.2,.2,.3]},colour:[230,20,125]};' +
      'const g=practicalLayout.plan(spec), bad=practicalLayout.plan({...spec,offsets:[[0,1,0]]});' +
      'const a=g.recommendation.takeArguments, p=practical.plan({...a,camera:5});' +
      'const r=await game.readiness(["practicalLayout.plan","practical.plan"],{readOnly:true});' +
      'return [g.state,g.source,g.visualConfirmed,["camera","storyMode"].map(k=>Object.hasOwn(a,k)),bad.state,bad.recommendation,' +
      ' p.state,p.emitterRgb,p.sequence,p.limitations,r.state,r.executed,r.liveWorldObserved,r.probes];'
    );
    assert.deepEqual(proof,[
      'planned','supplied-geometry',null,[false,false],'blocked',null,
      'planned',[255,0,128],['off','colour','off'],
      'Loaded night-time site and fixed camera required. This fixture has no emitter getter or beam control.',
      'offline-plan',false,false,[],
    ]);
  } finally { close(); }
});
