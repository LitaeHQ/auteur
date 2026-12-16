import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/binocular_gaze.mjs';
const a=install({GtaError:Error}).globals.binocularGaze;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function track(){
  return {durationS:2,head:[[0,[0,0,1.6]],[2,[0,0,1.6]]],
    target:[[0,[2,-1,1.8]],[1,[2,0,1.8]],[2,[2,1,1.8]]],
    neck:{yawsDeg:[-25,0,25],pitchesDeg:[0,8],maxRateDegPerS:[90,80]},
    eyes:{limitsDeg:[17,14],maxRateDegPerS:[100,100]}};
}
function still(){
  return {durationS:1,head:[[0,[0,0,0]],[1,[0,0,0]]],target:[[0,[1,0,0]],[1,[1,0,0]]],
    neck:{yawsDeg:[0],pitchesDeg:[0]},eyes:{socketForwardM:0,socketHeightM:0}};
}

test('allocates neck motion so a moving close-up subject stays within both ocular limits',()=>{
  const p=a.plan(track());assert.equal(p.state,'planned');assert.deepEqual(p.keys.map(k=>k.yawDeg),[-25,0,25]);assert.equal(p.executed,false);
  for(const time of [0,.01,.25,.5,.75,1,1.2,1.8,2]){
    const s=a.at(p,time);assert.equal(s.runtimeGaze,null);assert.equal(s.worldVisibility,null);
    assert.ok(s.vergenceDeg>0);assert.ok(s.vergenceDeg<24);
    for(const eye of [s.left,s.right]){
      assert.ok(Math.abs(eye.yawDeg)<17.000001);assert.ok(Math.abs(eye.pitchDeg)<14.000001);
      const d=s.target.map((x,i)=>x-eye.origin[i]),r=Math.hypot(...d);
      d.forEach((v,i)=>near(eye.ray[i],v/r));
    }
  }
  assert.ok(p.reasons['eye-angle']>0);
});

test('parallax at centred target yields opposite eye yaw and positive convergence',()=>{
  const p=a.plan(still()),q=a.at(p,.5);
  near(q.left.origin[1],.032);near(q.right.origin[1],-.032);
  const ang=Math.atan2(.032,1)*180/Math.PI;
  near(q.left.yawDeg,-ang);near(q.right.yawDeg,ang);near(q.vergenceDeg,2*ang);
  near(q.left.yawDegPerS,0);near(q.right.pitchDegPerS,0);
});

test('refuses impossible vergence even when each independent yaw is acceptable',()=>{
  const s=still();s.target=[[0,[.17,0,0]],[1,[.17,0,0]]];
  s.eyes.limitsDeg=[60,60];s.eyes.maxVergenceDeg=14;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.reasons.vergence>0);
});

test('rejects a brief interior yaw-rate spike even when both endpoint rates fit',()=>{
  const s=still();s.target=[[0,[.2,-.48,0]],[1,[.2,.48,0]]];
  s.eyes.limitsDeg=[70,70];s.eyes.maxRateDegPerS=[140,140];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.reasons['eye-rate']>0);
  assert.ok(p.witnesses['eye-rate'].atS>0&&p.witnesses['eye-rate'].atS<1);
});

test('rejects interior fixation too close even though both endpoints are comfortable',()=>{
  const s=still();s.target=[[0,[.22,-.3,0]],[1,[.22,.3,0]]];
  s.eyes.limitsDeg=[70,70];s.eyes.minTargetM=.245;s.eyes.maxVergenceDeg=70;s.eyes.maxRateDegPerS=[300,300];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.reasons['target-too-close']>0);
  near(p.witnesses['target-too-close'].atS,.5);
});

test('protects the neck rate instead of substituting a fast head snap',()=>{
  const s=track();s.neck.maxRateDegPerS=[10,20];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.reasons['neck-rate']>0);
});

test('matches independent finite differences for a moving head and pitch/yaw allocation',()=>{
  const s=track();s.head=[[0,[0,0,1.6]],[1,[.07,.02,1.65]],[2,[.13,-.05,1.58]]];
  s.target=[[0,[2,-1.15,1.6]],[1,[2,0,2.1]],[2,[2,1,2.3]]];
  s.neck.pitchesDeg=[0,12,22];
  const p=a.plan(s);assert.equal(p.state,'planned');
  for(const t of [.4,1.6]){
    const h=.00001,L=a.at(p,t-h),C=a.at(p,t),H=a.at(p,t+h);
    for(const k of ['left','right']){
      near((H[k].pitchDeg-L[k].pitchDeg)/(2*h),C[k].pitchDegPerS,.0015);
      near((H[k].yawDeg-L[k].yawDeg)/(2*h),C[k].yawDegPerS,.0015);
    }
  }
});

test('budget cutoff differs from a blocked trajectory and can be resolved offline',()=>{
  const s=track();s.budget=1;
  const incon=a.plan(s);assert.equal(incon.state,'inconclusive');
  assert.ok(incon.reasons['certification-budget']>0);
  s.budget=12000;assert.equal(a.plan(s).state,'planned');
});

test('rejects forged receipts, callable setters, and inconsistent union timing',()=>{
  const p=a.plan(track());
  assert.throws(()=>a.at({...p},1),/original successful/);
  const s=track();s.head=[[0,[0,0,1.6]],[1.0001,[0,0,1.6]],[2,[0,0,1.6]]];
  assert.throws(()=>a.plan(s),/union/);
  const bad=new Proxy(still(),{ownKeys:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(bad),/inert data/);
});

test('public MCP help and disconnected plan/scrub exercise both sockets with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-binocular-gaze-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-gaze-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?binocular-gaze');
  try{
    const help=await call('help',{goal:'binocularGaze.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/binocularGaze\.plan/);
    const code='const p=binocularGaze.plan('+JSON.stringify(track())+'); return {p,at:binocularGaze.at(p,1.35)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"vergenceDeg":/);
    assert.match(s,/"runtimeGaze":\s*null/);
  }finally{close();}
});
