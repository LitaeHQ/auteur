import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/contact_pose.mjs';
import {install as installLimb} from '../../mcp/lang/modules/limb_design.mjs';
const a=install({GtaError:Error}).globals.contactPose,l=installLimb({GtaError:Error}).globals.limb;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function frame(){
  return {body:{min:[-.1,-.13,.8],max:[.28,.13,1.02],prefer:[0,0,.9],yawsDeg:[0]},
    contacts:{leftFoot:{lengthsM:[.52,.52],offset:[-.15,0,0],pole:[0,1,0],mark:[-.16,0,0],sole:{halfM:[.11,.16]}},
      rightFoot:{lengthsM:[.52,.52],offset:[.15,0,0],pole:[0,1,0],mark:[.16,0,0],sole:{halfM:[.11,.16]}},
      nearHand:{lengthsM:[.29,.31],offset:[-.24,0,.48],pole:[0,-1,0],mark:[-.4,.3,1.28]},
      farHand:{lengthsM:[.29,.31],offset:[.24,0,.48],pole:[0,-1,0],mark:[.92,.1,1.36]}},
    support:{marginM:.025}};
}

test('searches shared body space for four marks and certifies proximity to preferred body',()=>{
  const s=frame(),p=a.plan(s);
  assert.equal(p.state,'planned');assert.ok(p.body.position[0]>.07);
  assert.ok(p.preference.withinRequestedGap);assert.ok(p.preference.gapUpperM<=.00400002);
  assert.ok(p.search.lowerCostM<=p.preference.costM+1e-8);
  assert.equal(p.runtimeContact,null);assert.equal(p.worldBalance,null);
  const x=a.inspect(p);
  assert.equal(Object.keys(x.contacts).length,4);
  for(const [k,g] of Object.entries(x.contacts)){
    assert.deepEqual(g.tip,s.contacts[k].mark);
    near(distance(g.root,g.joint),s.contacts[k].lengthsM[0]);
    near(distance(g.tip,g.joint),s.contacts[k].lengthsM[1]);
  }
  assert.ok(x.support.edgeMarginM>=.025-1e-7);
});

test('rotates local task bases; only one supplied yaw can reach the mark',()=>{
  const s=frame();delete s.contacts.nearHand;
  s.body={min:[0,0,.8],max:[0,0,.8],prefer:[0,0,.8],yawsDeg:[0,90]};
  s.contacts.farHand.mark=[0,.8,1.28];s.contacts.farHand.offset=[.3,0,.48];
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.body.yawDeg,90);
  assert.ok(p.search.rejections['insufficient-reach:farHand']>0);
  const x=a.inspect(p), h=a.hold(p,1.7);
  assert.deepEqual(x.contacts.farHand.root,[0,.3,1.28]);
  assert.ok(h.limbPlan.limbs.farHand.pole[0]>.9999);
  const hold=l.plan(h.limbPlan);assert.equal(hold.state,'planned');
  const g=l.pose(hold,[.8]);
  const arm=g.frames[0].contacts.find(q=>q.role==='farHand');
  arm.joint.forEach((v,i)=>near(v,x.contacts.farHand.joint[i]));
});

test('center of mass support is coupled to the feet and turns with the body',()=>{
  const s=frame();delete s.contacts.nearHand;delete s.contacts.farHand;
  s.body={min:[0,0,.8],max:[0,0,.8],prefer:[0,0,.8],yawsDeg:[0,90]};
  s.support.comOffsetM=[.2,0];
  const p=a.plan(s);assert.equal(p.state,'planned');assert.equal(p.body.yawDeg,0);
  assert.ok(p.search.rejections['support-outside']>0);
  near(a.inspect(p).support.edgeMarginM,.07);
  delete s.contacts.rightFoot.sole;
  const no=a.plan(s);assert.equal(no.state,'blocked');assert.ok(no.search.rejections['support-outside']>0);
});

test('proves range and bend pole exclusions on fixed and bounded translating poses',()=>{
  const s=frame();delete s.contacts.nearHand;
  s.body={min:[0,0,.8],max:[0,0,.8],prefer:[0,0,.8],yawsDeg:[0]};
  s.contacts.farHand.mark=[.24,.5,1.28];s.contacts.farHand.pole=[0,1,0];
  let p=a.plan(s);assert.equal(p.state,'blocked');
  assert.ok(p.search.rejections['unstable-bend-pole:farHand']>0);
  s.contacts.farHand.mark=[.24,0,1.28];s.contacts.farHand.flexDeg=[10,130];
  p=a.plan(s);assert.equal(p.state,'blocked');
  assert.ok(p.search.rejections['too-folded:farHand']>0);
  s.contacts.farHand.mark=[2,2,1.28];
  s.body.max=[.2,.2,1];
  p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.search.examined,0);
  assert.ok(p.search.rejections['insufficient-reach:farHand']>0);
});

test('distinguishes a limited search from impossible and later finds a witness',()=>{
  const s=frame();delete s.contacts.nearHand;
  s.body.min=[0,-.04,.83];s.body.max=[.26,.04,1.02];
  s.contacts.farHand.mark=[1.035,.13,1.38];s.budget=1;
  const small=a.plan(s);assert.equal(small.state,'inconclusive');assert.ok(small.search.remaining>0);
  s.budget=6000;const p=a.plan(s);
  assert.equal(p.state,'planned');assert.ok(p.body.position[0]>.2);
});

test('won’t claim a continuous exclusion where thin shell intersections were missed',()=>{
  const s=frame();delete s.contacts.nearHand;
  s.body.min=[.09,.1,.9];s.body.max=[.13,.1,.9];s.body.prefer=[.09,.1,.9];s.resolutionM=.05;
  s.contacts.farHand.mark=[.09+.24+.59,.1,1.38];
  // A narrow bend interval places a possible root near an interval endpoint.
  s.contacts.farHand.flexDeg=[38,38.04];
  const small=a.plan(s);assert.equal(small.state,'inconclusive');assert.equal(small.search.depthLimited,1);
  s.resolutionM=.0001;s.optimalGapM=.00002;
  const p=a.plan(s);assert.equal(p.state,'planned');assert.ok(a.inspect(p).contacts.farHand.flexDeg>=37.9999);
});

test('fixed preferred point is selected exactly when geometry allows it',()=>{
  const s=frame();delete s.contacts.farHand;
  const p=a.plan(s);assert.equal(p.state,'planned');assert.deepEqual(p.body.position,s.body.prefer);
  assert.equal(p.preference.costM,0);assert.equal(p.preference.gapUpperM,0);
});

test('rejects noncoincident support planes, ambiguous axes, forged plans and getters',()=>{
  const p=a.plan(frame());assert.throws(()=>a.inspect({...p}),/original successful/);
  const s=frame();s.contacts.rightFoot.mark[2]=.12;
  assert.throws(()=>a.plan(s),/co-level/);
  const yaw=frame();yaw.body.yawsDeg=[0,360];
  assert.throws(()=>a.plan(yaw),/duplicate/);
  const g=frame();Object.defineProperty(g,'body',{get:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(g),/invalid field/);
  assert.throws(()=>a.plan(new Proxy(frame(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('uses public MCP help and disconnected plan-to-limb hold with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-contact-pose-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-contact-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?contact-pose');
  try{
    const help=await call('help',{goal:'contactPose.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/contactPose\.plan/);
    const code='const p=contactPose.plan('+JSON.stringify(frame())+'); const h=limb.plan(contactPose.hold(p,1).limbPlan); return {state:p.state, body:p.body, grip:contactPose.inspect(p).contacts.farHand, hold:h.state, read:limb.pose(h,[.5]).frames[0].contacts.length, game:p.runtimeContact};';
    const result=await call('run',{code});
    assert.equal(result._meta.requests,0);
    const out=result.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(out,/truncated/i);
    assert.match(out,/"state":\s*"planned"/);assert.match(out,/"hold":\s*"planned"/);assert.match(out,/"read":\s*4/);
    assert.match(out,/"game":\s*null/);
  }finally{close();}
});
