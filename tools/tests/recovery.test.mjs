// Real continuity engine, intent book and stdio worker; other instruments replay
// compact envelope fixtures. No addon, helper, pictures or live claims here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install as continuity } from '../../mcp/lang/modules/continuity.mjs';
import { install as intents } from '../../mcp/lang/modules/correct.mjs';
import { api, checks, install } from '../../mcp/lang/modules/recovery.mjs';

const {analyse} = continuity({GtaError:Error}).globals.continuity;
const motion = (x,gap=100,min=2) => analyse([0,x].map((n,i) => ({
  startMs:gap*i,endMs:gap*i,poses:{lead:{pos:[n,0,0],rotDeg:[0,0,0]}}
})),{always:[{role:'lead',metric:'travelM',max:4}],sequence:[{role:'lead',metric:'travelM',min}]});
const move = x => ({move:{use:'continuity.analyse',report:motion(x)}});
const pose = {ok:true,handle:'0x1:0x2',posErrorM:.2,headingErrorDeg:0};
const marks = {state:'verified',ok:true,problems:[],roles:{lead:pose},conflicts:[]};
function fixture() {
  const s = {controller:{},h:{pid:1,game_build:2,instance:'example'}};
  const E = {bridge:{hello:{...s.h}}};
  const ctx = {GtaError:Error,E,s,req:()=>assert.fail('game request')};
  const {intent} = intents(ctx).globals;
  const {assess,verify} = install({...ctx,globals:{intent}}).globals.recovery;
  const stage = (use,report,callback) => assess({step:{use,report,callback}});
  return {assess,verify,stage,intent,s,E};
}

test('counterexample survives gaps, missing hold is not a refutation, changed rules never win', () => {
  const {assess,verify,stage} = fixture();
  const bad = stage('continuity.analyse', motion(6,1000));
  assert.equal(bad.state,'contradicted');
  assert.equal(bad.stages[0].value,6);
  assert.equal(bad.stages[0].at,1);
  assert.equal(stage('continuity.analyse',motion(1,1000)).decision,'check');
  const short = assess(move(1));
  assert.equal(short.state,'not_observed');
  assert.equal(short.decision,'retry');
  assert.equal(short.stages[0].beat,0);
  assert.equal(verify(short,{reports:{move:motion(1,100,1)}}).decision,'stop');
  const ok = verify(bad,{reports:{step:motion(2)}});
  assert.equal(ok.decision,'retain');
  assert.deepEqual(ok.gained,['step']);
  assert.equal(ok.source,'supplied');
  assert.equal(ok.semanticVerdict,null);
});

test('one-use private criteria: carry all gates forward, never grant new retries from edited output', () => {
  const {assess,verify} = fixture();
  const inputs = {...move(1),marks:{use:'blocking.check',report:marks}};
  const p = assess(inputs,{budget:1});
  inputs.move.report.sequence[0].all[0].min=0;
  p.remaining=15;
  p.stages.length=0;
  assert.throws(()=>verify({...p},{}),/unused/);
  const partial = verify(p,{reports:{move:motion(3)}});
  assert.deepEqual(partial.gained,['move']);
  assert.deepEqual(partial.lost,['marks']);
  assert.equal(partial.state,'inconclusive');
  assert.equal(partial.remaining,0);
  assert.equal(partial.decision,'stop');
  assert.throws(()=>verify(p,{}),/unused/);
  assert.throws(()=>verify(partial,{}),/unused/);
  const q = assess(inputs);
  assert.equal(verify(q,{reports:{move:motion(3),marks:{...marks,roles:{lead:{...pose,handle:'0x1:0x3'}}}}}).decision,'stop');
});

test('pose errors, missing partners, cleanup and nested performance have independent verdicts', () => {
  const {stage} = fixture();
  const off = {...marks,ok:false,state:'partial'};
  assert.equal(stage('blocking.check',{...off,roles:{lead:{...pose,ok:false,faceErrorDeg:null}}}).state,'inconclusive');
  assert.equal(stage('blocking.check',{...off,roles:{lead:{...pose,ok:false}}}).state,'contradicted');
  assert.equal(stage('blocking.check',{...off,conflicts:[{shortM:1}]}).state,'contradicted');
  assert.equal(stage('blocking.check',{ok:true,state:'verified'}).state,'inconclusive');
  const take = {ok:true,state:'completed',check:marks,plan:{ok:true,marks:{lead:{}}},undo:null,result:motion(6),
    cleanup:{ok:true,uncertain:false,failed:[]}};
  const evaluate = r => stage('blocking.take',r,'continuity.analyse');
  assert.equal(evaluate(take).state,'contradicted');
  assert.equal(evaluate({...take,result:motion(1)}).state,'not_observed');
  assert.equal(evaluate({...take,result:motion(2)}).decision,'retain');
  assert.equal(evaluate({...take,result:false}).state,'inconclusive');
  assert.equal(evaluate({...take,result:{...motion(2),semanticVerdict:false}}).state,'contradicted');
  for (const r of [{...take,undo:'all'},{...take,cleanup:null},{...take,cleanup:{...take.cleanup,uncertain:true}}])
    assert.equal(evaluate(r).decision,'stop');
});

test('offline boxes never prove a sightline and reported samples never prove the picture', () => {
  const {stage} = fixture();
  const probe = r => stage('sightlines.compare',r);
  const view = {index:0,frame:'inside',clearance:null,samples:Array.from({length:5},()=>({result:'miss'}))};
  const r = {source:'simulator',subject:'0x1:0x2',state:'sampled',boundsStable:true,views:[view],rays:5,reviewOrder:[0]};
  assert.equal(probe({...r,state:'planned',source:'supplied',rays:0}).state,'inconclusive');
  assert.equal(probe({...r,state:'partial',reviewOrder:[]}).state,'inconclusive');
  assert.equal(probe({...r,boundsStable:false}).state,'inconclusive');
  assert.equal(probe({...r,reviewOrder:[]}).state,'not_observed');
  assert.equal(probe(r).stages[0].view,0);
  assert.equal(probe(r).semanticVerdict,null);
  assert.equal(probe({...r,through:'0x3:0x4'}).state,'inconclusive');
  view.samples[2].result='unknown';
  assert.equal(probe(r).state,'inconclusive');
});

test('capture is freshness only: stale retry, missing clock, repeated frame and cropped evidence fail closed', () => {
  const {assess,verify,stage} = fixture();
  const frame = {fresh:true,image:1,index:5,clockMs:101,requestedMs:100,receivedMs:103,issues:[],camera:{status:'verified'},crop:'client'};
  const r = {state:'captured',via:'helper',settings:{maxAgeMs:100},requested:1,attached:1,frames:[frame]};
  for (const change of [{repeated:true},{clockMs:null},{issues:['camera-unconfirmed']},{delta:{skipped:'composition-changed'}},{receivedMs:202},{crop:'uncertain'}])
    assert.equal(stage('capture.observe',{...r,frames:[{...frame,...change}]}).decision,'check');
  const p = assess({...move(1),picture:{use:'capture.observe',report:r}});
  const q = verify(p,{reports:{move:motion(2),picture:r}});
  assert.equal(q.decision,'check');
  assert.equal(q.next.id,'picture');
  const latest = {...r,frames:[{...frame,clockMs:102,index:6}]};
  assert.equal(verify(q,{reports:{move:motion(2),picture:latest}}).decision,'retain');
});

test('isolated tint alone is not recovery; unresolved isolation stops further edits', () => {
  const {stage} = fixture();
  const verify = r => stage('capture.colourChange',r);
  const r = {state:'measured',issues:[],applied:{control:{driftFraction:.01}},settings:{maxDrift:.05,minFraction:.3},
    backToBaseline:null,isolatedGain:true,score:.6};
  assert.equal(verify(r).decision,'retain');
  assert.equal(verify({...r,isolatedGain:false,score:.1}).state,'contradicted');
  assert.equal(verify({...r,score:null}).state,'inconclusive');
  assert.equal(verify({...r,backToBaseline:false}).decision,'stop');
  assert.equal(verify({...r,applied:{control:{driftFraction:.2}}}).decision,'stop');
});

function disturbed(restore=true) {
  const ctx = fixture(), {intent,assess} = ctx;
  const world = {position:[5,2,1],witness:'blue'};
  const j = intent.journal('retake');
  j.add('move',()=>{world.position=[.05,0,0]});
  j.add('reset',()=>{if (restore) world.witness='white'});
  const watch = {position:{before:[0,0,0],now:world.position,target:[5,2,1],tol:.1},witness:{before:'white',now:world.witness}};
  const journal = {token:j.token,changes:j.entries()};
  const original = assess(move(2),{watch,journal});
  return {...ctx,j,original,journal,watch,world};
}

test('retain/revert is not a write: exact open journal and all original readbacks required, not just undo.ok', async () => {
  for (const trial of ['good','lied','missing','wrong-token','extra']) {
    const {intent,journal,world,original,watch,verify,j} = disturbed(trial !== 'lied');
    assert.equal(original.decision,'revert');
    assert.equal(original.executed,false);
    assert.deepEqual(world.position,[5,2,1]);
    assert.equal(world.witness,'blue');
    if (trial === 'extra') j.add('later',()=>true);
    const undo = await intent.undo(journal.token);
    assert.equal(undo.ok,true);
    if (trial === 'wrong-token') undo.token='undo:something-else';
    if (trial === 'missing') delete world.witness;
    watch.witness.before='blue';
    const result = verify(original,{undo,readings:world});
    assert.equal(result.state,trial==='good'?'baseline_matched':trial==='lied'?'baseline_missed':'unconfirmed');
    assert.equal(result.decision,'stop');
  }
});

test('a fabricated success receipt while the journal is open is not rollback; no cross-session promotion', () => {
  const {verify,original,journal,s,assess,watch} = disturbed();
  const undo = {token:journal.token,ok:true,undone:[...journal.changes].reverse(),failed:[],checked:[]};
  const result = verify(original,{undo,readings:{position:[0,0,0],witness:'white'}});
  assert.equal(result.state,'unconfirmed');
  assert.equal(result.replay,false);
  const p = assess(move(1),{watch,journal});
  s.h.pid++;
  assert.throws(()=>verify(p,{undo}),/session/);
  assert.throws(()=>assess(move(1),{watch,journal}),/journal/);
});

test('no text token, all, stale or mismatched journal; target misses exhaust budget not controls', async () => {
  const {intent,assess,verify,journal,watch} = disturbed();
  for (const bad of [journal.token, {...journal,token:'all'}, {...journal,token:'undo:guessed'}, {...journal,changes:['move']}])
    assert.throws(()=>assess(move(1),{watch,journal:bad}),/recovery/);
  assert.throws(()=>assess(move(1),{journal}),/baselines/);
  const incomplete = assess(move(1),{watch:{control:{before:true,now:null}}});
  assert.equal(incomplete.decision,'check');
  assert.equal(incomplete.next.id,'control');
  assert.equal(assess(move(1),{watch}).decision,'stop');
  const p = assess(move(1),{budget:1,watch:{position:watch.position},journal});
  assert.equal(p.decision,'retry');
  assert.equal(verify(p,{reports:{move:motion(1)},readings:{position:[5,2,1]}}).decision,'revert');
  await intent.undo(journal.token);
  assert.throws(()=>assess(move(1),{watch,journal}),/journal/);
});

test('refuse callbacks, accessors, proxies, typos, cycles, sparse arrays and excessive inputs without executing code', () => {
  const {assess} = fixture();
  let called=0;
  const spy=()=>{called++};
  const cycle={}; cycle.parent=cycle;
  for (const bad of [{}, {x:{use:'intent.undo'}},{x:{use:'blocking.take'}}, {x:{use:'blocking.check',get report(){spy()}}},
    {x:{use:'blocking.check',report:spy}},new Proxy({},{ownKeys:spy}),{x:{use:'blocking.check',report:cycle}},
    {x:{use:'blocking.check',report:new Array(1)}}, Object.fromEntries(Array.from({length:9},(_,i)=>['a'+i,move(1).move]))])
    assert.throws(()=>assess(bad),/recovery/);
  for (const opts of [{doIt:true},{budget:4},{watch:{move:{before:true}}},{watch:{x:{before:'tag',tol:.2}}},{watch:{x:{before:NaN}}}])
    assert.throws(()=>assess(move(1),opts),/recovery/);
  assert.equal(called,0);
});

test('MCP stdio: offline take planning and local rollback recheck, no bridge calls', {timeout:300000}, async () => {
  const name = 'auteur-recovery-'+randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\'+name : join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  async function run(code) {
    const r = await call('run',{code});
    const text = r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    return JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
  }
  try {
    assert.match((await call('help',{goal:'recovery.assess'})).content[0].text,/recovery.assess/);
    const r = await run(`
      const examples = [${[...api.map(a=>a.example),checks[0].code].map(code=>'(function(){'+code+'})()').join(',')}];
      let position = 1;
      const j = intent.journal("demo");
      j.add("position",()=>{position=0});
      const p = recovery.assess(${JSON.stringify(move(2))}, {
        watch:{position:{before:0,now:position}},journal:{token:j.token,changes:j.entries()}
      });
      const untouched = position;
      const undo = await intent.undo(j.token);
      return {examples:[examples[0].decision,examples[1].decision,examples[2]], untouched, decision:p.decision, checked:recovery.verify(p,{undo,readings:{position}})};
    `);
    assert.deepEqual(r.examples,['retry','retain',true]);
    assert.equal(r.untouched,1);
    assert.equal(r.decision,'revert');
    assert.equal(r.checked.state,'baseline_matched');
    assert.equal(r.checked.semanticVerdict,null);
  } finally { close(); }
});
