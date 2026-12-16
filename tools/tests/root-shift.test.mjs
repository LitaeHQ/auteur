import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/root_shift.mjs';
import {install as installLimb} from '../../mcp/lang/modules/limb_design.mjs';
const a=install({GtaError:Error}).globals.rootShift,l=installLimb({GtaError:Error}).globals.limb;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  return {durationS:2,feet:{
    left:{keys:[[0,[-.17,0,0]],[.4,[-.17,0,0]],[.7,[-.17,.23,.09]],[1,[-.17,.46,0]],[2,[-.17,.46,0]]],
      plants:[[0,.4],[1,2]],offset:[-.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]},
    right:{keys:[[0,[.17,0,0]],[1.3,[.17,0,0]],[1.55,[.17,.23,.09]],[1.82,[.17,.46,0]],[2,[.17,.46,0]]],
      plants:[[0,1.3],[1.82,2]],offset:[.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]}},
    root:{heightsM:[.79,.84]}};
}
test('generates a root path supporting alternating planted feet throughout the authored take',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');
  const first=a.at(p,.7),second=a.at(p,1.55);
  assert.ok(first.root[0]>.11);assert.ok(second.root[0]<-.11);
  assert.equal(first.feet.right.planted,true);assert.equal(first.feet.left.planted,false);
  assert.equal(second.feet.left.planted,true);assert.equal(second.feet.right.planted,false);
  for(let i=0;i<=200;i++){
    const q=a.at(p,i/100);
    assert.ok(q.supportMarginM>=.025-1e-7);
    for(const f of Object.values(q.feet))assert.ok(f.reachMarginM>=-1e-7);
  }
  assert.equal(p.worldBalance,null);assert.equal(p.runtimeContact,null);
});

test('public limb planner can independently consume the authored pelvis and both foot tip tracks',()=>{
  const p=a.plan(spec()),track=a.track(p);
  assert.equal(track.limbCompatible,true);
  const x=l.plan(track.limbPlan);assert.equal(x.state,'planned');
  const inspect=l.pose(x,[.75,1.6]);
  for(const f of inspect.frames){
    const from=a.at(p,f.atS);
    for(const c of f.contacts)for(let i=0;i<3;i++)near(c.joint[i],from.feet[c.role].knee[i]);
  }
});

test('rejects a root edge that folds the moving leg only between the endpoint poses',()=>{
  const s={durationS:1,feet:{
    left:{keys:[[0,[0,0,0]],[1,[0,0,0]]],plants:[[0,1]],soleHalfM:[.055,.1],offset:[0,0,0],pole:[0,1,0],lengthsM:[.54,.54]},
    right:{keys:[[0,[-.35,0,.7]],[.1,[-.35,0,.7]],[.9,[.35,0,.7]],[1,[.35,0,.7]]],
      plants:[[0,.1],[.9,1]],offset:[0,0,0],pole:[0,1,0],lengthsM:[.45,.45],flexDeg:[10,140]}},
    root:{heightsM:[.6],shiftsM:[[0,0]]}};
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-continuous-candidate-edge');
  assert.deepEqual(p.withinS,[.1,.9]);assert.ok(p.search.rejections['right:fold']>0);
});

test('rejects simultaneous flight instead of inserting ungrounded support',()=>{
  const s=spec();s.feet.right.plants=[[0,.65],[1.82,2]];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-modeled-plant');
  assert.deepEqual(p.withinS,[.65,.7]);
});

test('reports when allowed speeds cannot connect otherwise individually viable roots',()=>{
  const s=spec();s.root.maxSpeedMps=.18;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.ok(p.search.rejections['root-speed']>0);
});

test('distinguishes authored finite candidate failure and capped search',()=>{
  const s=spec();s.budget=1;
  let p=a.plan(s);assert.equal(p.state,'inconclusive');assert.equal(p.reason,'search-budget');
  s.budget=20000;s.root.supportMarginM=.18;
  p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-root-candidate-at-knot');
  assert.ok(p.rejectedAtKnot.support>0);
});

test('rejects moving planted marks, underspecified geometry and inauthentic receipts',()=>{
  const s=spec();s.feet.left.plants=[[0,.5],[1,2]];
  assert.throws(()=>a.plan(s),/planted left foot changes/);
  const p=a.plan(spec());assert.throws(()=>a.at({...p},.2),/original successful/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('does not silently drop body keys to fit the downstream limb track limit',()=>{
  const s=spec();s.feet.left.keys.splice(1,0,[.12,[-.17,0,0]],[.23,[-.17,0,0]],[.31,[-.17,0,0]]);
  s.feet.right.keys.splice(1,0,[.16,[.17,0,0]],[.34,[.17,0,0]]);
  const p=a.plan(s);assert.equal(p.state,'planned');const q=a.track(p);
  assert.equal(q.limbCompatible,false);assert.equal(q.limbPlan,null);
  assert.equal(q.bodyTrack.keys.length,p.keysS.length);assert.ok(p.keysS.length>12);
});

test('public MCP help and disconnected plan-to-limb interoperability use zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-root-shift-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-root-shift-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?root-shift');
  try{
    const help=await call('help',{goal:'rootShift.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/rootShift\.plan/);
    const code='const p=rootShift.plan('+JSON.stringify(spec())+'); const x=limb.plan(rootShift.track(p).limbPlan); return {state:p.state,at:rootShift.at(p,.8),ref:x.state};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"ref":\s*"planned"/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
