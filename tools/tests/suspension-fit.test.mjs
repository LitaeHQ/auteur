import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/suspension_fit.mjs';
const a=install({GtaError:Error}).globals.suspensionFit;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  const front=[[0,0],[1,.18],[2,.18]], rear=[[0,0],[1,0],[2,.18]];
  return {durationS:2,wheels:{fl:{xy:[.9,.55],radiusM:.28,strokeM:[.21,.29],ground:front},
    fr:{xy:[.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:front},
    rl:{xy:[-.9,.55],radiusM:.28,strokeM:[.21,.29],ground:rear},
    rr:{xy:[-.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:rear}},
    body:{pitchDeg:[0,6],rollDeg:[0],endHeightM:.71}};
}
function flat(){
  const s=spec();for(const w of Object.values(s.wheels)){
    w.strokeM=[.2,.52];w.ground=[[0,0],[.8,0],[2,0]];
  }
  s.body={pitchDeg:[0],rollDeg:[0]};
  return s;
}
test('fits a virtual chassis to axle height changes without losing a wheel stroke',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');assert.deepEqual(p.keys.map(k=>k.pitchDeg),[0,6,0]);
  assert.equal(p.interpolation,'linear-height-and-slopes');
  for(let i=0;i<=100;i++){
    const s=a.at(p,i/50);
    for(const w of Object.values(s.wheels)){assert.ok(w.strokeM>=.2099999);assert.ok(w.strokeM<=.2900001);}
    assert.equal(s.runtimeContact,null);
  }
  const m=a.at(p,.5);near(m.body.pitchSlope,Math.tan(6*Math.PI/180)/2);
  near(a.at(p,2).body.heightM,.71);
});

test('rejects a diagonal curb condition that no allowed chassis slope can fit',()=>{
  const s=spec();delete s.body.endHeightM;s.body.pitchDeg=[-8,0,8];s.body.rollDeg=[-8,0,8];
  s.wheels.fl.ground=[[0,0],[1,.35],[2,0]];
  s.wheels.fr.ground=[[0,0],[1,0],[2,0]];s.wheels.rl.ground=s.wheels.fr.ground;
  s.wheels.rr.ground=s.wheels.fl.ground;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-body-pose-at-knot');near(p.atS,1);
});

test('supplied underside ground can block clearance even though every wheel alone is fine',()=>{
  const s=spec();
  s.underbody={centre:{xy:[0,0],dropM:.35,marginM:.04,ground:[[0,0],[.8,.48],[2,.02]]}};
  let p=a.plan(s);assert.equal(p.state,'blocked');near(p.atS,.8);
  s.underbody.centre.ground=[[0,0],[.8,.16],[2,.02]];
  p=a.plan(s);assert.equal(p.state,'planned');assert.ok(a.at(p,.8).underbody.centre.clearanceM>=.04-1e-7);
});

test('propagates feasible heights globally instead of independently taking nominal stroke',()=>{
  const s=flat();s.body.startHeightM=.53;s.body.endHeightM=.70;s.body.maxHeaveRateMps=.079;
  let p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-continuous-heave-through-knot');
  assert.ok(p.search.rejected['heave-continuity']>0);
  s.body.maxHeaveRateMps=.09;
  p=a.plan(s);assert.equal(p.state,'planned');const mid=a.at(p,.8);
  assert.ok(mid.body.heightM>=.5919999&&mid.body.heightM<=.6020001);
  near(a.at(p,0).body.heightM,.53);near(a.at(p,2).body.heightM,.7);
});

test('certain wheel stroke-rate bands conflict even when every snapshot is independently feasible',()=>{
  const s=flat();s.wheels.fl.ground=[[0,0],[.8,.25],[2,.25]];
  for(const w of Object.values(s.wheels))w.maxStrokeRateMps=.1;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-continuous-heave-through-knot');
  assert.ok(p.search.rejected['stroke-rate']>0);assert.ok(p.search.knotPoses.every(x=>x>0));
});

test('detects an angular rate peak when linear slope crosses zero between keys',()=>{
  const s=flat();s.durationS=1;
  const Z=.9*Math.tan(15*Math.PI/180);
  for(const [id,w] of Object.entries(s.wheels)){
    const e=id[0]==='f'?1:-1;w.ground=[[0,.5-e*Z],[1,.5+e*Z]];w.strokeM=[.23,.27];
  }
  s.body.pitchDeg=[-15,15];s.body.maxAngleRateDegPerS=[30.3,40];
  let p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.search.rejected['angular-rate']>0);
  s.body.maxAngleRateDegPerS[0]=31;
  p=a.plan(s);assert.equal(p.state,'planned');assert.deepEqual(p.keys.map(k=>k.pitchDeg),[-15,15]);
  near(a.at(p,.5).body.pitchDeg,0);
});

test('reports budget limits and refuses malformed data without assuming terrain',()=>{
  const s=spec();s.budget=1;assert.equal(a.plan(s).state,'inconclusive');
  const g=spec();g.wheels.fl.ground=[[0,0],[2,null]];
  assert.throws(()=>a.plan(g),/ground height/);
  const p=a.plan(spec());assert.throws(()=>a.at({...p},1),/original successful/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/scrub exercise suspension without game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-suspension-fit-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-suspension-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?suspension-fit');
  try{
    const help=await call('help',{goal:'suspensionFit.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/suspensionFit\.plan/);
    const code='const p=suspensionFit.plan('+JSON.stringify(spec())+'); return {p,at:suspensionFit.at(p,1)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"pitchDeg":\s*6/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
