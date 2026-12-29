// Reviewed authoring leads, tested through a real MCP worker with no game pipe.
// Static layout does not bind camera-space position or approve a staged take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-authoring-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const hold = 'Film a parcel cart rolling behind a porcelain gull display while keeping the gull stationary on the left of the frame throughout.';
const propBrief = [
  'Design two scenic props around the marked anchor 🪞 and keep the empty aisle open',
  'export the layout as a prefab spec',
  'keep the urn in the upper-right quadrant of the picture while the red trolley rolls behind it.',
];
const staticLayout = ['setLayout.plan','setLayout.export'];
const composition = ['composition.plan','composition.audit'];
const visual = 'capture.observe', pose = 'continuity.analyse';
const staticNeed = 'static-set-authoring', overlap = 'simultaneous-action', screen = 'screen-hold', still = 'pose-hold';
const request = propBrief.join('; ').replace('; keep', '; then keep');
const mutation = 'Use stage.motionTake to move the props while keeping the lantern frame left.';
const pureProjection = 'Film a mascot while it remains stationary on screen.';
const oldDraft = 'Film an orbit around the tower then push in';

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('the left of a frame is not the left of a world object or a continuity cut', () => {
  const p = plan(hold);
  blocked(p);
  assert.deepEqual(p.review[0].unmet,[overlap,screen,still]);
  assert.deepEqual(p.review[0].leads,[...composition,visual,pose]);
  const screenOnly = plan(pureProjection);
  blocked(screenOnly);
  assert.deepEqual(screenOnly.review[0].unmet,[overlap,screen]);
  assert.deepEqual(screenOnly.review[0].leads,[...composition,visual]);
  for (const region of ['the bottom right corner of the picture','the right-hand side of the shot','frame left']) {
    const target = plan('Keep the painted mouse ' + region + ' during the crossing');
    blocked(target);
    assert.deepEqual(target.review[0].unmet,[overlap,screen]);
    assert.deepEqual(target.review[0].leads,[...composition,visual]);
  }
  assert.ok(!plan('Shoot the cart while keeping the prop to the left of the plinth.').review[0].unmet?.includes(screen));
  assert.doesNotMatch(JSON.stringify(p),/porcelain|gull|coverage\.edit/);
});

test('static layout and composition candidates are scoped to spans and cannot grant a take', () => {
  const p = plan(request);
  blocked(p);
  assert.deepEqual(p.review.map(r=>request.slice(...r.span)),propBrief);
  assert.deepEqual(p.review.map(r=>r.unmet),[[staticNeed],[staticNeed],[overlap,screen]]);
  assert.deepEqual(p.review.map(r=>r.leads),[[staticLayout[0]],staticLayout,[...composition,visual]]);
  assert.match(p.contractLeads['setLayout.plan'],/not .*screen placement/);
  assert.match(p.contractLeads['setLayout.export'],/does not build/);
  assert.match(p.contractLeads['composition.audit'],/original same-script.*not visible pixels/);
  assert.doesNotMatch(JSON.stringify(p),/\burn\b|trolley|🪞|prefab\.build|stage\.motionTake/);
  const omit = plan('Plan the anchored set but do not export the arrangement.');
  blocked(omit);
  assert.deepEqual(Object.keys(omit.contractLeads),[staticLayout[0]]);

  const m = plan(mutation);
  blocked(m);
  assert.doesNotMatch(JSON.stringify(m),/stage\.motionTake/);
  const noApproval = plan('Run stage.motionTake and film the scene.');
  blocked(noApproval);
  assert.deepEqual(noApproval.review[0].unmet,['explicit-live-take']);
  blocked(plan(['stage.motionTake']));
  const d = plan([...staticLayout,...composition],{readOnly:true, requireUndo:true});
  assert.equal(d.state,'draft');
  assert.ok(d.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(d.preflight,[]);
  assert.deepEqual(d.steps.at(-1).inputSteps,[3]);
  assert.equal(d.steps[1].inputSteps,undefined); // original spec, not setLayout.plan output
});

test('dynamic or absent contracts leave the same unmet obligations', () => {
  const missing = new Set([...staticLayout,composition[0]]);
  const sparse = [...API.filter(x=>!missing.has(x.name)), ...[...missing].map(name=>({name,dynamic:true})),
    {name:'composition.PLAN'}];
  const p = plan(request), q = plan(request,{},sparse);
  blocked(q);
  assert.deepEqual(q.review.map(r=>r.unmet),p.review.map(r=>r.unmet));
  assert.deepEqual(q.blockers,p.blockers);
  assert.deepEqual(Object.keys(q.contractLeads),[visual]); // audit requires plan
  const many = plan(Array(8).fill('Hold the sign frame left during the move.').join(' '));
  blocked(many);
  assert.equal(many.review.length,8);
  assert.ok(JSON.stringify(many,null,1).length < 14000);
});

test('real MCP: authored set validity and screen-space evidence can disagree', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|porcelain|gull|trolley|🪞/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const results = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify([hold,request,mutation,oldDraft]) + ') {',
      '  const p = await game.plan(brief);',
      '  const r = p.state === "blocked" ? await game.readiness(brief) : null;',
      '  const calls = Object.keys(p.contractLeads ?? {});',
      '  const c = calls.length ? await game.contracts(calls) : null;',
      '  results.push([p.state,p.executed,p.steps.map(s=>s.use),p.review.map(x=>x.unmet ?? []),',
      '    r?.phase,r?.probes,c?.available.map(x=>x.name),c?.unresolved]);',
      '}',
      'return results;',
    ].join('\n'));
    assert.deepEqual(results,[
      ['blocked',false,[],[[overlap,screen,still]],'not-probed',[],[...composition,visual,pose],[]],
      ['blocked',false,[],[[staticNeed],[staticNeed],[overlap,screen]],'not-probed',[],[...staticLayout,...composition,visual],[]],
      ['blocked',false,[],[['explicit-live-take',overlap,screen]],'not-probed',[],[...composition,visual],[]],
      ['draft',false,['capture.start','cam.orbit','cam.push'],[[],[]],null,null,null,null],
    ]);

    // Synthetic static world box on the stage and independently supplied
    // projections that disagree during the overlap. No actual rendered pixels.
    const proof = await run(
      'const spec={anchors:{deck:{pos:[0,0,1]}},assets:{plinth:{model:"stand_model",source:"model",box:{min:[-.25,-.25,0],max:[.25,.25,1]}}},props:{base:{asset:"plinth",anchor:"deck",offset:[-2,0,0]}}};' +
      'const layout=setLayout.plan(spec), x=setLayout.export(spec,{anchor:"deck"});' +
      'const p=composition.plan({durationMs:1000,lanes:[{id:"ride",kind:"travel",role:"cart",spanMs:[0,1000],metres:1},' +
      '{id:"still",kind:"hold",role:"base",spanMs:[0,1000],metres:.1},{id:"left",kind:"frame",role:"base",spanMs:[0,1000],region:[0,0,.49,1]},' +
      '{id:"appear",kind:"visual",role:"base",spanMs:[0,1000]}],together:[{lanes:["ride","still","left","appear"],minMs:800}]});' +
      'const mid=(w)=>12000+(w.spanMs[0]+w.spanMs[1])/2;' +
      'const rows=(f)=>p.windows.map((w,i)=>({startMs:mid(w)-1,endMs:mid(w)+1,...f(w,i)}));' +
      'const a=composition.audit(p,{clock:{startMs:12000,endMs:13000},poses:rows((w,i)=>({poses:{cart:{pos:[i,0,1]},base:{pos:[-2,0,1]}}})),framing:rows((w,i)=>({roles:{base:{basis:"all-corners",box:i===1?[.55,.1,.75,.9]:[.15,.1,.35,.9]}}}))});' +
      'return [layout.state,x.state,x.visualConfirmed,p.executed,a.state,a.overlaps[0].state,a.lanes.find(l=>l.id==="left").firstProblem.reason,a.visibility,a.semanticVerdict,a.manualLanes];'
    );
    assert.deepEqual(proof,['planned','ready',null,false,'contradicted','contradicted','projection-outside-region',null,null,['appear']]);
  } finally { close(); }
});
