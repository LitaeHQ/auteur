import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/grasp_frame.mjs';
const a=install({GtaError:Error}).globals.graspFrame;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const ax=(i,d)=>{const a=d*Math.PI/360,q=[0,0,0,Math.cos(a)];q[i]=Math.sin(a);return q;};
function spec(){
  return {durationS:2,arm:{elbow:[[0,[0,0,1]],[2,[.2,.3,1]]],wrist:[[0,[.4,0,1]],[2,[.6,.3,1]]],up:[0,0,1],maxSwingDeg:28,maxTwistDeg:55},
    prop:[[0,[.4,0,1],[0,0,0,1]],[2,[.6,.3,1],ax(0,30)]],
    grips:[{id:'inverted',offset:[0,0,0],quatXYZW:[1,0,0,0]},{id:'level',offset:[0,0,0],quatXYZW:[0,0,0,1]}]};
}
function still(){
  return {durationS:1,arm:{elbow:[[0,[-.4,0,0]],[1,[-.4,0,0]]],wrist:[[0,[0,0,0]],[1,[0,0,0]]]},
    prop:[[0,[0,0,0],[0,0,0,1]],[1,[0,0,0],[0,0,0,1]]],
    grips:[{id:'main',offset:[0,0,0],quatXYZW:[0,0,0,1]}]};
}
test('chooses the virtual grip that fits wrist twist even though positions are identical',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');assert.equal(p.grip,'level');
  assert.equal(p.reasons[0].reason,'wrist-twist');near(Math.abs(p.reasons[0].twistDeg),180);
  const x=a.at(p,1);near(x.twistDeg,15);near(x.swingDeg,0);near(x.errorM,0);
  assert.deepEqual(x.wrist,x.grip.position);assert.equal(x.runtimeContact,null);assert.equal(x.rigBound,null);
});

test('rejects rotating offset that pulls the physical grip location off the straight wrist only internally',()=>{
  const s=still();s.arm.maxSwingDeg=125;
  const radius=.17,x=.5*radius,y=Math.sin(Math.PI/3)*radius;
  s.prop=[[0,[0,0,0],ax(2,-60)],[1,[0,0,0],ax(2,60)]];
  s.arm.wrist=[[0,[x,-y,0]],[1,[x,y,0]]];s.arm.elbow=[[0,[x-.4,-y,0]],[1,[x-.4,y,0]]];
  s.grips[0].offset=[radius,0,0];s.positionM=.04;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'wrist-misses-grip');
  near(p.reasons[0].atS,.5);near(p.reasons[0].positionErrorM,.085);
});

test('rejects an excessive between-key swing despite aligned end frames',()=>{
  const s=still();s.arm.maxSwingDeg=20;
  s.arm.elbow=[[0,[-.12,0,0]],[1,[0,-.8,0]]];s.prop[1][2]=ax(2,90);
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'wrist-swing');
  near(p.reasons[0].atS,.5);assert.ok(p.reasons[0].swingDeg>31);
});

test('keeps forearm singularity explicit rather than selecting a default palm roll',()=>{
  const s=still();
  s.arm.elbow=[[0,[-.09,-.02,-.3]],[1,[.09,-.02,-.3]]];
  const neutral=(x,y,z)=>{
    const yaw=Math.atan2(y,x)/2,pitch=-Math.atan2(z,Math.hypot(x,y))/2;
    return [-Math.sin(yaw)*Math.sin(pitch),Math.cos(yaw)*Math.sin(pitch),
      Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch)];
  };
  s.prop[0][2]=neutral(.09,.02,.3);s.prop[1][2]=neutral(-.09,.02,.3);
  s.arm.maxSwingDeg=150;s.arm.maxTwistDeg=165;
  const p=a.plan(s);assert.equal(p.state,'blocked');
  assert.equal(p.reasons[0].reason,'forearm-up-singularity');near(p.reasons[0].atS,.5);
});

test('a changing arm frame changes the derived wrist orientation even when the object stays fixed',()=>{
  const s=still();
  s.arm.elbow=[[0,[-.4,0,0]],[1,[-.4,-.17,0]]];
  const p=a.plan(s);assert.equal(p.state,'planned');
  const x=a.at(p,1);near(x.swingDeg,Math.atan(.17/.4)*180/Math.PI);near(x.twistDeg,0);
  assert.deepEqual(x.grip.handForward,[1,0,0]);
});

test('prop quaternion sign preserves shortest rotation; exact half turns need a declared intermediate',()=>{
  const s=spec();s.prop[1][2]=s.prop[1][2].map(x=>-x);
  const p=a.plan(s);assert.equal(p.state,'planned');near(a.at(p,1).twistDeg,15);
  s.prop[1][2]=ax(0,180);
  assert.throws(()=>a.plan(s),/ambiguous 180 degree/);
  s.prop.splice(1,0,[1,[.5,.15,1],ax(0,90)]);
  assert.equal(a.plan(s).state,'blocked');
});

test('budget cutoff remains unknown until orientation is certified',()=>{
  const s=spec();s.budget=1;s.arm.maxTwistDeg=30.05;
  const p=a.plan(s);assert.equal(p.state,'inconclusive');
  s.budget=15000;assert.equal(a.plan(s).state,'planned');
});

test('rejects forged receipts, nonunit orientation frames and callable inputs',()=>{
  const p=a.plan(spec());
  assert.throws(()=>a.at({...p},.2),/original successful/);
  const s=spec();s.grips[0].quatXYZW=[0,0,0,.7];
  assert.throws(()=>a.plan(s),/unit XYZW/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/scrub exercise continuous frame checks with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-grasp-frame-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-grasp-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?grasp-frame');
  try{
    const help=await call('help',{goal:'graspFrame.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/graspFrame\.plan/);
    const code='const p=graspFrame.plan('+JSON.stringify(spec())+'); return {p,at:graspFrame.at(p,1.35)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"grip":\s*"level"/);assert.match(s,/"forearmQuatXYZW":/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
