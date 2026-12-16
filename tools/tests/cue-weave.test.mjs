import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/cue_weave.mjs';
const {cueWeave:w}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  anchors:{deck:{pos:[0,0,0]}},
  assets:{flat:{model:'flat',source:'model',box:{min:[-.25,-.25,0],max:[.25,.25,1]}}},
  props:{west:{asset:'flat',anchor:'deck',offset:[-2,0,0]},south:{asset:'flat',anchor:'deck',offset:[0,-2,0]}},
});
const score=()=>({
  anchor:'deck',durationMs:3100,
  cues:{
    cross:{roots:['west'],startsMs:[0],keys:[[0,[0,0,0],0],[2000,[4,0,0],0]]},
    pass:{roots:['south'],startsMs:[0,850],keys:[[0,[0,0,0],0],[2000,[0,4,0],0]]},
  },
});
const rotor=(xy=[1.1,1.1])=>({
  anchors:{deck:{pos:[0,0,0]}},
  assets:{
    wing:{model:'sliding_flat',source:'model',box:{min:[0,-.08,0],max:[2,.08,1.8]}},
    plinth:{model:'plinth',source:'model',box:{min:[-.1,-.1,0],max:[.1,.1,1.25]}}
  },
  props:{wing:{asset:'wing',anchor:'deck',offset:[0,0,0]},plinth:{asset:'plinth',anchor:'deck',offset:[...xy,0]}},
});
const swing=(d=90)=>({
  anchor:'deck',durationMs:2000,
  cues:{reveal:{roots:['wing'],startsMs:[0],keys:[[0,[0,0,0],0],[2000,[0,0,0],d]]}},
});

test('plan around a crossing collision, retain offered timing order, and replay the exact draft',()=>{
  const a=basic(),b=score();
  const p=w.plan(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.draft.startsMs,{cross:0,pass:850});
  assert.equal(p.firstByPreference,true);
  assert.equal(p.diagnostics[0].reason,'envelopeOverlap');
  approx(p.diagnostics[0].spanMs[0],750,1e-5);
  approx(p.diagnostics[0].spanMs[1],1250,1e-5);
  assert.equal(w.check(a,b,JSON.parse(JSON.stringify(p.draft))).state,'checked');
  const begin=w.at(p,20), middle=w.at(p,1700), end=w.at(p,3000);
  assert.deepEqual(begin.phases,{cross:'moving',pass:'waiting'});
  assert.deepEqual(middle.phases,{cross:'moving',pass:'moving'});
  assert.deepEqual(end.phases,{cross:'held',pass:'held'});
  assert.deepEqual(end.poses.south.pos,[0,2,0]);
  assert.equal(p.visualConfirmed,null);
});

test('a later motion still collides with the earlier cue parked at its final location',()=>{
  const a=basic(),b=score();b.durationMs=4600;
  b.cues.cross.keys[1][1]=[2,0,0];b.cues.pass.startsMs=[2400];
  const p=w.plan(a,b);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.ok(p.diagnostics[0].atMs>2400);
  assert.equal(w.check(a,b,{startsMs:{cross:0,pass:2400}}).state,'blocked');
  b.cues.cross.keys.push([2300,[4,0,0],0]);
  const q=w.plan(a,b);
  assert.equal(q.state,'planned');
  assert.equal(w.at(q,2400).phases.cross,'held');
});

test('an authored pause is treated as occupied and distinguished from motion when sampled',()=>{
  const a=basic(),b=score();
  b.cues.pass.startsMs=[1050];b.durationMs=3500;
  b.cues.cross.keys=[[0,[0,0,0],0],[1000,[2,0,0],0],[2700,[2,0,0],0],[3100,[4,0,0],0]];
  const q=w.check(a,b,{startsMs:{cross:0,pass:1050}});
  assert.equal(q.failure.reason,'envelopeOverlap');
  assert.ok(q.failure.atMs>1000&&q.failure.atMs<2700);
  a.props.south.offset[2]=2;
  const p=w.plan(a,b);
  assert.equal(p.state,'planned');
  assert.equal(w.at(p,1700).phases.cross,'cueHold');
  assert.equal(w.at(p,2700).phases.cross,'moving');
});

test('exact separating slabs permit a real vertical crossing and reject a thin between-key blocker',()=>{
  const a=basic(), b=score();
  a.props.south.offset[2]=1.25;
  b.cues.pass.startsMs=[0];b.clearanceM=.15;
  const p=w.plan(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.draft.startsMs.pass,0);
  a.keepOut={needle:{pos:[0,0,1.42],box:{min:[-.003,-.003,0],max:[.003,.003,.03]}}};
  const q=w.check(a,b,p.draft);
  assert.equal(q.state,'blocked',JSON.stringify(q));
  assert.equal(q.failure.b,'needle');
  assert.equal(q.failure.bKind,'keepOut');
  assert.ok(q.failure.atMs>750&&q.failure.atMs<1250);
});

test('a yawing flat hits a pedestal only mid-swing without failing either key pose',()=>{
  const a=rotor(), b=swing();
  const p=w.plan(a,b);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  const q=w.check(a,b,{startsMs:{reveal:0}});
  assert.equal(q.failure.reason,'envelopeOverlap');
  approx(q.failure.atMs,1000);
  assert.ok(q.failure.axisGapM<-.08);
  const c=swing(-90), around=w.plan(a,c);
  assert.equal(around.state,'planned',JSON.stringify(around));
  assert.equal(w.at(around,1000).poses.wing.rotDeg[2],-45);
});

test('rotation enclosure failure and hard work budget never masquerade as a collision or pass',()=>{
  const a=rotor([1.85,1.30]), b=swing(70);
  const c=w.plan(a,b);
  assert.equal(c.state,'planned',JSON.stringify(c));
  const shallow={...b,limits:{maxDepth:0}};
  const p=w.plan(a,shallow);
  assert.equal(p.state,'inconclusive',JSON.stringify(p));
  assert.equal(p.reason,'rotationUnproven');
  assert.equal(w.check(a,shallow,c.draft).failure.reason,'rotationEnclosure');
  assert.equal(w.plan(a,{...b,limits:{maxWork:1}}).reason,'searchBudget');
});

test('timing links constrain offered starts even when geometry would permit a different schedule',()=>{
  const a=basic(),b=score();
  a.props.south.offset[2]=2;b.durationMs=4500;
  b.cues.pass.startsMs=[0,850,2050];
  b.links=[{before:'cross',after:'pass',minGapMs:25,maxGapMs:60}];
  const p=w.plan(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.startsMs.pass,2050);
  const q=w.check(a,b,{startsMs:{cross:0,pass:850}});
  assert.equal(q.failure.reason,'timingLink');
  assert.equal(q.failure.gapMs,-1150);
  b.links[0].maxGapMs=40;
  assert.equal(w.plan(a,b).reason,'noOfferedSchedule');
});

test('support descendants stay rigid under a separate world pivot and as phases reverse around them',()=>{
  const a=rotor([20,20]);
  a.anchors.deck={pos:[12,20,3],yawDeg:90};
  a.anchors.turn={from:'deck',offset:[1,0,0]};
  a.assets.crown={model:'crown',source:'model',box:{min:[-.07,-.04,0],max:[.07,.04,.3]}};
  a.props.cap={asset:'crown',anchor:'deck',offset:[1.6,0,0],on:'wing',insetM:.01};
  const b=swing();b.cues.reveal.pivot='turn';
  const p=w.plan(a,b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const q=w.at(p,2000);
  approx(q.poses.wing.pos[0],13);approx(q.poses.wing.pos[1],21);
  approx(q.poses.cap.pos[0],11.4);approx(q.poses.cap.pos[1],21);
  approx(q.poses.cap.pos[2],4.8);
  assert.deepEqual(q.poses.cap.rotDeg,[0,0,180]);
  assert.throws(()=>w.at({...p},2000),/original/);
  const forbidden=swing();
  forbidden.cues.reveal.roots=['cap'];
  assert.throws(()=>w.plan(a,forbidden),/top-level prop/);
});

test('analytical exact sweep agrees with an independent dense simultaneous geometry check',()=>{
  const a=basic(), b=score(), p=w.plan(a,b);
  let min=Infinity;
  for(let ms=0;ms<=3100;ms+=3){
    const q=w.at(p,ms);
    const dx=Math.abs(q.poses.west.pos[0]-q.poses.south.pos[0]),dy=Math.abs(q.poses.west.pos[1]-q.poses.south.pos[1]);
    min=Math.min(min,Math.max(dx-.5,dy-.5));
    assert.ok(dx>=.5||dy>=.5);
  }
  assert.ok(min>.3&&min<.36);
  const newer=score();newer.cues.pass.startsMs=[0,350,850];
  const q=w.check(a,newer,{startsMs:{cross:0,pass:350}});
  assert.equal(q.state,'blocked');
  assert.ok(q.failure.spanMs[0]>1000);
});

test('real disconnected MCP schedules, replays and samples scenery with no addon calls',{timeout:45_000},async()=>{
  const id='auteur-cue-weave-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const s='+JSON.stringify(basic())+',b='+JSON.stringify(score())+';const p=cueWeave.plan(s,b);'+
      'const c=cueWeave.check(s,b,JSON.parse(JSON.stringify(p.draft)));const q=cueWeave.at(p,1700);'+
      'const invalid=cueWeave.check(s,b,{startsMs:{cross:0,pass:0}});return {mode:p.state,check:c.state,start:p.startsMs.pass,'+
      'phase:q.phases.pass,south:q.poses.south.pos,conflict:invalid.failure.reason,visual:p.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',check:'checked',start:850,phase:'moving',south:[0,-.3,0],conflict:'envelopeOverlap',visual:null});
  }finally{close();}
});
