// Reviewed prop-score and receipt contracts, tested on a real disconnected
// MCP worker. The world and all stage/readback packets are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-stage-score-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const policy = {readOnly:true, requireUndo:true};
const stage = 'stage.motionPlan', rebase = 'setLayout.rebase';
const set = ['setLayout.rehearse','setLayout.auditTake'];
const comp = ['composition.plan','composition.audit','capture.observe'];
const practical = ['practicalLayout.plan','practical.plan'];
const move = 'prop-motion-score', rehearse = 'owned-set-rehearsal', audit = 'owned-set-receipts';
const story = [
  'Rebase the static kiosk layout at the new courtyard, rotated a quarter turn',
  'choreograph the paper screen 🧵 to slide right and turn at the second beat while the lantern stays fixed in frame',
  'audit the temporary set’s build receipt and every part’s absence after cleanup.',
];
const scene = story.join('; ');
const dry = 'Rehearse the bounded temporary static set without building it; then reconcile the receipt, staged marks and after-cleanup absence for the root and each part.';
const live = 'Use stage.motionTake to move the props while keeping the lantern frame left.';
const ordinary = 'Film an orbit around the tower then push in.';

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('prop score, screen evidence, and exact cleanup are separate unmet parts of a mixed brief', () => {
  const p = plan(scene);
  blocked(p);
  assert.deepEqual(p.review.map(r=>scene.slice(...r.span)),story);
  assert.deepEqual(p.review.map(r=>r.unmet),[['set-transfer'],[move,'simultaneous-action','screen-hold'],[audit]]);
  assert.deepEqual(p.review.map(r=>r.leads),[[rebase],[stage,...comp],set]);
  assert.match(p.contractLeads[stage],/horizontal pivot circles.*no wall, floor, map/);
  assert.match(p.contractLeads[set[0]],/Execution stays blocked.*lost build receipts/);
  assert.match(p.contractLeads[set[1]],/complete prior ledger including gone IDs.*later absence for root and every part/);
  assert.doesNotMatch(JSON.stringify(p),/🧵|courtyard|stage\.motionTake|anim\.rehearse|prefab\.build/);

  const q = plan(dry);
  blocked(q);
  assert.deepEqual(q.review.map(r=>r.unmet),[[rehearse],[audit]]);
  assert.deepEqual(q.review.map(r=>r.leads),[[set[0]],set]);
  const marks = plan('Rehearse the temporary static set; verify the plinth pose against its mark with independent reads.');
  blocked(marks);
  assert.deepEqual(marks.review.map(r=>r.unmet),[[rehearse],['set-mark-evidence']]);
  assert.deepEqual(marks.review[1].leads,['setLayout.check']);
  const m = plan('Plan a stage-local prop score where the cutout slides right then the backdrop lifts on the next beat.');
  blocked(m);
  assert.deepEqual(m.review.map(r=>r.unmet),[[move],[move]]);
  assert.deepEqual(Object.keys(m.contractLeads),[stage]);
});

test('static rebase supplies pose context only; audit uses a live object neither as input nor as output', () => {
  const p = plan([rebase, set[0], set[1], stage, ...practical],policy);
  assert.equal(p.state,'draft');
  assert.ok(p.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(p.preflight,[]);
  assert.deepEqual(p.finally,[]);
  assert.deepEqual(p.steps.map(s=>s.inputSteps ?? null),[null,[1],[2],null,null,[5]]);
  assert.match(p.steps[1].need,/plan\.ok.*its \.spec/);
  assert.match(p.steps[2].need,/original same-script rehearsal.*prior ledger including gone IDs/);
  assert.match(p.steps[2].proof,/cannot authenticate runtime identities/);
  assert.match(p.steps[3].need,/step 1’s plan\.anchors can give origin and heading only/);
  assert.match(p.steps[3].proof,/circles do not test walls.*settled playback/);
  const sparse = [...API.filter(x=>x.name !== stage && x.name !== set[0]), {name:stage,dynamic:true}];
  const q = plan(scene,{},sparse);
  blocked(q);
  assert.deepEqual(q.blockers,plan(scene).blockers);
  assert.deepEqual(q.review.map(r=>r.unmet),plan(scene).review.map(r=>r.unmet));
  assert.deepEqual(Object.keys(q.contractLeads),[rebase,...comp]); // audit needs rehearsal
});

test('live takes remain unreviewed and camera or actor actions are not prop scores', () => {
  const p = plan(live);
  blocked(p);
  assert.deepEqual(p.review[0].unmet,['explicit-live-take','simultaneous-action','screen-hold']);
  assert.deepEqual(p.review[0].leads,comp);
  for (const n of ['stage.motionTake','prefab.build','practical.take']) blocked(plan([n]));
  assert.ok(!plan('Slide the camera past the sign then push in.').review[0].unmet?.includes(move));
  assert.ok(!plan('Rehearse the dancer waving while an actor enters.').review[0].unmet?.includes(move));
  const old = plan(ordinary);
  assert.equal(old.state,'draft');
  assert.deepEqual(old.steps.map(s=>s.use),['capture.start','cam.orbit','cam.push']);
});

test('real MCP: a score transform and pinned rehearsal do not validate a lost or uncleared take', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|🧵|courtyard|paper screen/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const results = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify([scene,dry,live,ordinary]) + ') {',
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
      ['blocked',false,[],[['set-transfer'],[move,'simultaneous-action','screen-hold'],[audit]],'not-probed',[],[rebase,stage,...comp,...set],[]],
      ['blocked',false,[],[[rehearse],[audit]],'not-probed',[],set,[]],
      ['blocked',false,[],[['explicit-live-take','simultaneous-action','screen-hold']],'not-probed',[],comp,[]],
      ['draft',false,['capture.start','cam.orbit','cam.push'],[[],[]],null,null,null,null],
    ]);

    // Independent fabricated ledger, receipt, mark and removal evidence, not
    // measurements or instructions to create/delete actual objects.
    const proof = await run(
      'const box={min:[-.25,-.25,0],max:[.25,.25,1]};' +
      'const src={anchors:{deck:{pos:[0,0,1]}},assets:{plinth:{model:"stand_model",source:"model",box}},props:{base:{asset:"plinth",anchor:"deck",offset:[2,0,0]}}};' +
      'const r=setLayout.rebase(src,{anchor:"deck",at:[10,20,1],yawDeg:90}); const deck=r.plan.anchors.deck;' +
      'const motion={origin:deck.pos,headingDeg:deck.yawDeg,props:{flag:{model:"flag_model",offset:[-1,0,0],radiusM:.25}},beats:[{poses:{flag:{offset:[2,0,0],yawDeg:45}}}]};' +
      'const s=stage.motionPlan(motion), opposed=stage.motionPlan({...motion,keepOut:[{pos:[10,21,1],radiusM:.2}]});' +
      'const r0=setLayout.rehearse(r.spec,{anchor:"deck",name:"owned"});' +
      'const session="invented", name="owned", assembly="asm2", root="set-anchor", sample="staged";' +
      'const h1="0x1:0xA", h2="0x2:0xA", i1="obj:1", i2="obj:2";' +
      'const invisible={asked:false,read:false,confirmed:true};' +
      'const b1={name:root,kind:"anchor",model:"anchor_model",id:i1,handle:h1,parent:null,made:true,exists:true,settings:{visible:invisible,collision:invisible}};' +
      'const b2={name:"base",kind:"object",model:"stand_model",id:i2,handle:h2,parent:root,made:true,exists:true,settings:{scale:{asked:1,read:1,confirmed:true}},attach:{attached:true,toParent:true}};' +
      'const start={owner:"auteur",source:"assembly",exists:true,kind:"object",rotDeg:[0,0,90]};' +
      'const a1={...start,id:i1,handle:h1,model:b1.model,pos:[10,20,1],visible:false,attached:false,tags:["assembly:asm2","assemblyName:owned","part:set-anchor","assemblyRoot"]};' +
      'const a2={...start,id:i2,handle:h2,model:b2.model,pos:[10,22,1],attached:true,attachedTo:h1,' +
      'tags:["assembly:asm2","assemblyName:owned","part:base","root:obj:1","parent:set-anchor"],baseBox:{model:b2.model,...box},scaleEvidence:{method:"collision-top",sample,hit:h2,point:[10,22,2]}};' +
      'const e={before:{session,atMs:1000,complete:true,basis:"whole-ledger-including-gone",rows:[]},build:{session,atMs:2000,assembly,name,root:h1,state:"verified",ofParts:2,made:2,attached:1,parts:[b1,b2]},staged:{session,atMs:2200,sample,rows:[a1,a2]},after:{session,atMs:2500,sample:"after",rows:[{id:i1,handle:h1,exists:false},{id:i2,handle:h2,exists:false}]}};' +
      'const ok=setLayout.auditTake(r0,e), lost=setLayout.auditTake(r0,{...e,build:null}), left=setLayout.auditTake(r0,{...e,after:{...e.after,rows:[e.after.rows[0],{...e.after.rows[1],exists:true}]}});' +
      'return [s.state,s.moves[0].poses.flag.pos,s.moves[0].poses.flag.yawDeg,s.executed,s.visualConfirmed,opposed.state,opposed.tracks,opposed.conflicts[0].against,' +
      'r0.state,r0.execution,ok.state,ok.execution,ok.runtimeTrusted,ok.visualConfirmed,lost.scope.state,left.marks.state,left.cleanup.state];'
    );
    assert.deepEqual(proof,[
      'planned',[10,22,1],135,false,null,'blocked',null,'keepOut 1',
      'planned','blocked','sampled','blocked',false,null,'unconfirmed','sampled','contradicted',
    ]);
  } finally { close(); }
});
