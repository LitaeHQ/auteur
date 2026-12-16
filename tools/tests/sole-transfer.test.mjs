import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/sole_transfer.mjs';
const a=install({GtaError:Error}).globals.soleTransfer;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  return {durationS:1.5,terrain:{floor:{min:[-1,-1,-.3],max:[.28,1,0]},step:{min:[.28,-1,-.3],max:[1.2,1,.25]},
    riser:{min:[.22,-.15,0],max:[.30,.15,.37]}},from:{pad:'floor',xy:[0,0]},to:{pad:'step',xy:[.65,0]},
    shoe:{halfM:[.12,.06,.025]},takes:[{id:'low',liftM:.05,liftS:.25,dropS:.25},{id:'high',liftM:.18,liftS:.25,dropS:.25}]};
}
test('increases lift because the low shoe would catch a riser between contact marks',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');assert.equal(p.take,'high');
  const r=p.reasons[0];assert.equal(r.reason,'travel-projected-separation');assert.equal(r.box,'riser');
  assert.ok(r.atS>.25&&r.atS<1.25);
  const x=a.at(p,.75);assert.equal(x.phase,'travel');near(x.centre[0],.325);near(x.centre[2],.455);
  assert.deepEqual(x.soleCorners.map(x=>x[2]),[.43,.43,.43,.43]);
  assert.equal(x.runtimeContact,null);assert.equal(x.worldClearance,null);
  assert.equal(a.at(p,0).designatedContact,'floor');assert.equal(a.at(p,1.5).designatedContact,'step');
});

test('rejects a pitched toe hitting an overhead beam that a flat shoe clears',()=>{
  const s=spec();delete s.terrain.riser;
  s.terrain.beam={min:[.30,-.10,.50],max:[.55,.10,.65]};
  s.takes=[{id:'toeUp',liftM:.18,liftS:.25,dropS:.25,pitchDeg:26},s.takes[1]];
  // A tighter envelope leaves a deliberate distinction between flat and toe-up.
  s.clearanceM=.011;
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.take,'high');
  assert.equal(p.reasons[0].box,'beam');assert.equal(p.reasons[0].reason,'travel-projected-separation');
  assert.ok(p.reasons[0].separatingGapM<0);
});

test('can choose a side route rather than lifting through a tall obstacle',()=>{
  const s=spec();s.terrain.post={min:[.3,-.085,.25],max:[.4,.085,.8]};
  s.shoe.maxSpeedMps=5;
  s.takes=[s.takes[1],{id:'via',liftM:.18,liftS:.25,dropS:.25,viaXY:[.36,.51]}];
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.take,'via');
  assert.equal(p.reasons[0].box,'post');assert.deepEqual(a.at(p,.75).centre,[.36,.51,.455]);
});

test('checks exact entire vertical landing sweep, not just shoulder-high and contact ends',()=>{
  const s=spec();s.takes=[s.takes[1]];
  s.terrain.float={min:[.60,-.04,.34],max:[.72,.04,.37]};
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'landing-swept-box');
  assert.equal(p.reasons[0].box,'float');
});

test('rejects a source that fits by its pivot but lacks full rotated sole support',()=>{
  const s=spec();s.from.yawDeg=60;
  s.terrain.floor.min[1]=-.10;s.terrain.floor.max[1]=.10;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'whole-sole-outside-pad-inset');
  assert.equal(p.at,'from');
});

test('wraps shortest yaw, preserves lift/landing joins and reports authored toe corners',()=>{
  const s=spec();delete s.terrain.riser;
  s.from.yawDeg=170;s.to.yawDeg=-160;s.takes=[{id:'pitch',liftM:.2,liftS:.3,dropS:.26,pitchDeg:25}];
  const p=a.plan(s);assert.equal(p.state,'planned');
  const t=(.3+1.24)/2, w=a.at(p,t);
  near(w.yawDeg,185);near(w.pitchDeg,25);
  const zs=w.soleCorners.map(c=>c[2]);
  assert.ok(Math.max(...zs)-Math.min(...zs)>.1);
  near(a.at(p,1.5).yawDeg,200);
  for(const time of [.3,1.24]){
    const l=a.at(p,time-.000001),r=a.at(p,time+.000001);
    for(let i=0;i<3;i++)near(l.centre[i],r.centre[i],1e-4);
  }
});

test('uncertified narrow margin does not become an automatic pass',()=>{
  const s=spec();s.takes=[s.takes[1]];
  s.terrain.beam={min:[.34,-.15,.50],max:[.53,.15,.63]};
  const p=a.plan(s);assert.equal(p.state,'inconclusive');
  assert.equal(p.reasons[0].reason,'near-limit-between-samples');
});

test('rejects untrusted geometry and reports bounded rate refusal',()=>{
  const s=spec(),p=a.plan(s);
  assert.throws(()=>a.at({...p},.5),/original successful/);
  const proxy=new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(proxy),/inert data/);
  s.shoe.maxSpeedMps=.25;
  const q=a.plan(s);assert.equal(q.state,'blocked');assert.equal(q.reasons[0].reason,'translation-rate');
});

test('public MCP help and disconnected plan/scrub exercise full shoe geometry with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-sole-transfer-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-sole-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?sole-transfer');
  try{
    const help=await call('help',{goal:'soleTransfer.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/soleTransfer\.plan/);
    const code='const p=soleTransfer.plan('+JSON.stringify(spec())+'); return {p,at:soleTransfer.at(p,.75)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"take":\s*"high"/);assert.match(s,/"soleCorners":/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
