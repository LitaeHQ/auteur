import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/torso_rehearse.mjs';
const a=install({GtaError:Error}).globals.torsoRehearse;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  return {links:[{id:'low',lengthM:.3,turnsDeg:[0,-15,15]},{id:'chest',lengthM:.3,turnsDeg:[0,-15,15]},{id:'head',lengthM:.2,turnsDeg:[0,-15,15]}],
    beats:[{atS:0,pelvis:[0,0],headingDeg:90,targets:{head:{at:[0,.8],withinM:.024}}},
      {atS:1.5,pelvis:[.3,0],headingDeg:90,targets:{head:{at:[.53,.76],withinM:.055,headingDeg:75,headingWithinDeg:17}}}],
    boxes:{top:{min:[-.1,.89],max:[.8,1.1]}}};
}
function sweep(){
  return {links:[{id:'base',lengthM:.42,turnsDeg:[0]},{id:'head',lengthM:.36,turnsDeg:[0]}],
    beats:[{atS:0,pelvis:[0,0],headingDeg:45},{atS:2,pelvis:[0,0],headingDeg:135}],
    boxes:{beam:{min:[-.5,.73],max:[.5,1.1]}}};
}
test('chooses articulated root-to-head poses across a moving pelvis and authored end mark',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');assert.equal(p.search.unresolved,0);
  const x=a.at(p,1.5),head=x.pose.joints.at(-1),start=a.at(p,0);
  near(start.pose.joints.at(-1).planarPosition[1],.8);
  assert.ok(Math.hypot(head.planarPosition[0]-.53,head.planarPosition[1]-.76)<.055);
  assert.ok(Math.abs(head.headingDeg-75)<17);
  for(let n=0;n<40;n++)assert.ok(a.at(p,n*1.5/40).minimumPlanarClearanceM>=.015-1e-7);
  assert.equal(x.runtimePose,null);assert.equal(x.worldClearance,null);
});

test('rejects link collision between keyed poses even when endpoint capsules clear',()=>{
  const p=a.plan(sweep());assert.equal(p.state,'blocked');assert.deepEqual(p.search.poseCounts,[1,1]);
  assert.ok(p.search.rejections['moving-link-clearance']>0);
  const w=p.witnesses['moving-link-clearance'];
  near(w.atS,1);assert.equal(w.link,'head');assert.equal(w.box,'beam');
});

test('chooses a bent sequence instead when the preferred direct pivot crosses a beam',()=>{
  const s=sweep();s.links[1].turnsDeg=[0,-75,75];
  const p=a.plan(s);assert.equal(p.state,'planned');
  assert.ok(p.search.rejections['moving-link-clearance']>0);
  assert.ok(Object.values(p.keys[0].turnsDeg).some(x=>x!==0)||Object.values(p.keys[1].turnsDeg).some(x=>x!==0));
  for(let i=0;i<101;i++)assert.ok(a.at(p,i/50).minimumPlanarClearanceM>=.015-1e-7);
});

test('requires a named intermediate joint target rather than just matching the head',()=>{
  const s=spec();s.beats[1].targets.chest={at:[1.2,.7],withinM:.02};
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-pose-at-beat');
  assert.ok(p.rejection.mark>0);
});

test('an allowed local bend at each beat does not imply a feasible joint rate',()=>{
  const s={links:[{id:'base',lengthM:.3,turnsDeg:[-25,25],maxBendRateDegPerS:55},{id:'head',lengthM:.3,turnsDeg:[0]}],
    beats:[{atS:0,pelvis:[0,0],headingDeg:90,targets:{base:{headingDeg:65,headingWithinDeg:1}}},
      {atS:.2,pelvis:[0,0],headingDeg:90,targets:{base:{headingDeg:115,headingWithinDeg:1}}}]};
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-compatible-pose-transition');
  assert.ok(p.search.rejections['local-bend-rate']>0);
});

test('uses supplied world stage-plane axes instead of assuming world horizontal',()=>{
  const s=spec();s.plane={origin:[1,2,3],right:[0,1,0],up:[0,0,1]};
  const p=a.plan(s);assert.equal(p.state,'planned');
  assert.deepEqual(a.at(p,0).pose.joints.at(-1).position,[1,2,3.8]);
});

test('bounded certification is not converted into physical impossibility',()=>{
  const s=spec();s.budget=1;
  const p=a.plan(s);assert.equal(p.state,'inconclusive');assert.ok(p.search.unresolved>0);
});
test('rejects unknown joint targets, forged receipts and callable input',()=>{
  const p=a.plan(spec());assert.throws(()=>a.at({...p},.5),/original successful/);
  const s=spec();s.beats[0].targets.neck={at:[0,.7]};
  assert.throws(()=>a.plan(s),/unknown target/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/scrub exercise articulated clearance with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-torso-rehearse-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-torso-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?torso-rehearse');
  try{
    const help=await call('help',{goal:'torsoRehearse.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/torsoRehearse\.plan/);
    const code='const p=torsoRehearse.plan('+JSON.stringify(spec())+'); return {p,at:torsoRehearse.at(p,.75)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"minimumPlanarClearanceM":/);
    assert.match(s,/"runtimePose":\s*null/);
  }finally{close();}
});
