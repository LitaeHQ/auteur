import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/carry_rig.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {carryRig:{plan,at}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const arm=(offset,choices,lengthsM=[.46,.44],pole=[0,0,1])=>({offset,pole,lengthsM,choices});
function take() {
  const human=(x,arms)=>({keys:[[0,[x,-.55,1],0],[1600,[x+.45,-.55,1],0]],arms});
  return {durationMs:1600,grips:{west:[-.34,0,0],east:[.34,0,0]},
    cast:{usher:human(-.34,{hand:arm([0,0,0],['east','west'])}),guest:human(.34,{hand:arm([0,0,0],['east'])})},
    paths:[{id:'lean',keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[60,0,30]]]},
      {id:'level',keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[0,0,42]]]}]};
}
function rotate(a,b) {
  return {durationMs:1000,grips:{spin:[.4,0,0],center:[0,0,0]},
    cast:{one:{keys:[[0,[0,0,1],0],[1000,[0,0,1],0]],arms:{hand:arm([0,0,0],['spin'],[.32,.30])}},
      two:{keys:[[0,[0,-.35,1],0],[1000,[0,-.35,1],0]],arms:{hand:arm([0,0,0],['center'],[.32,.30])}}},
    paths:[{id:'spin',keys:[[0,[0,0,1],a],[1000,[0,0,1],b]]}]};
}

test('two fictional performers keep grips on a moving, yawing tray without varying prop scale',()=>{
  const p=plan(take());
  assert.equal(p.state,'planned');
  assert.equal(p.picked,'level');
  assert.equal(p.alternatives[0].tilt.why,'prop-tilt');
  assert.deepEqual(p.assignment.map(h=>h.grip),['west','east']);
  assert.ok(p.assignment.every(h=>h.certifiedReachMarginM>=0));
  for(let t=0;t<=1600;t+=17) {
    const {hands}=at(p,t);
    near(distance(hands[0].tip,hands[1].tip),.68);
    for(const h of hands) {
      near(distance(h.root,h.joint),.46);
      near(distance(h.joint,h.tip),.44);
      assert.ok(h.joint[2]>1);
    }
  }
  assert.equal(p.runtimeGrip,null);
  assert.equal(p.worldClearance,null);
  assert.equal(p.visualConfirmed,null);
});

test('the short-seeming placement fails a reach check strictly between its exact authored endpoints',()=>{
  const s=rotate([0,0,-90],[0,0,90]);
  s.cast.one.keys=[[0,[-.35,0,1],0],[1000,[-.35,0,1],0]];
  const p=plan(s),c=p.alternatives[0].hands[0].witness;
  assert.equal(p.state,'blocked');
  assert.equal(c.why,'reach');
  assert.equal(c.atMs,500);
  near(c.actualM,.75);
  assert.ok(c.actualM>c.rangeM[1]);
  assert.throws(()=>at(p,500),/original successful/);
});

test('a pole and a whole-prop overturn can fail at interior times although key poses agree',()=>{
  const s=rotate([0,0,-70],[0,0,70]);
  s.cast.one.arms.hand.pole=[1,0,0];
  const a=plan(s);
  assert.equal(a.alternatives[0].hands[0].witness.why,'bend-pole');
  assert.equal(a.alternatives[0].hands[0].witness.atMs,500);
  const b=plan(rotate([0,0,0],[360,0,0]));
  assert.equal(b.alternatives[0].tilt.atMs,500);
  near(b.alternatives[0].tilt.actualDeg,180);
});

test('uncertified interval is not a failure or a pass; subdivision proves an otherwise identical test',()=>{
  const s=rotate([0,0,-90],[0,0,90]);
  s.maxDepth=1;
  const a=plan(s);
  assert.equal(a.state,'inconclusive');
  const q=a.alternatives[0];
  assert.equal(q.why,'uncertified-interval');
  assert.equal(q.hands[0].witness.why,'precision-cap');
  s.maxDepth=8;
  const b=plan(s);
  assert.equal(b.state,'planned');
  assert.ok(b.intervals>a.intervals);
});

test('a globally compatible assignment can require an individually lower-ranked grasp',()=>{
  const s=take();s.grips={west:[-.07,0,0],east:[.07,0,0]};s.paths.shift();
  const a=plan(s);
  assert.deepEqual(a.assignment.map(h=>h.grip),['west','east']);
  s.cast.guest.arms.hand.choices=['west'];
  const b=plan(s);
  assert.deepEqual(b.assignment.map(h=>h.grip),['east','west']);
  s.grips.east=[-.01,0,0];
  const c=plan(s);
  assert.equal(c.state,'blocked');
  assert.equal(c.alternatives[0].why,'no-distinct-assignment');
  assert.ok(c.alternatives[0].hands.some(h=>h.fits.length===2));
});

test('both hands on one actor obey the independent body root offsets and interval partitions',()=>{
  const s=take();s.paths.shift();
  s.grips={left:[-.17,0,0],right:[.17,0,0]};
  s.cast={reader:{keys:[[0,[0,-.55,1],0],[550,[.12,-.55,1],35],[1600,[.45,-.55,1],35]],
    arms:{left:arm([-.16,0,0],['left']),right:arm([.16,0,0],['right'])}}};
  const p=plan(s);assert.equal(p.state,'planned');
  const a=at(p,550),b=at(p,550.125);
  assert.equal(a.hands[0].actor,'reader');
  near(distance(a.hands[0].root,a.hands[1].root),.32);
  near(distance(b.hands[0].tip,b.hands[1].tip),.34);
  assert.notDeepEqual(a.hands[0].root,b.hands[0].root);
});

test('mutating a printed alternative, chosen assignment or input cannot change the original solve',()=>{
  const s=take(),p=plan(s),before=at(p,10);
  p.alternatives[1].assignment[0].grip='east';
  p.assignment[0].grip='east';s.grips.west[0]=42;
  assert.deepEqual(at(p,10),before);
  before.hands[0].root[0]=42;
  assert.notEqual(at(p,10).hands[0].root[0],42);
  assert.throws(()=>at({...p},10),/original successful/);
});

test('validate author constraints without calling getters or accepting duplicate hands',()=>{
  const s=take();
  Object.defineProperty(s.cast.usher.arms.hand,'pole',{get(){throw Error('must not run');}});
  assert.throws(()=>plan(s),/plain values/);
  const u=take();u.cast.usher.arms.Hand=u.cast.usher.arms.hand;
  assert.throws(()=>plan(u),/distinct short names/);
  const v=take();v.cast.usher.arms.hand.choices.push('east');
  assert.throws(()=>plan(v),/distinct declared grips/);
});

test('real disconnected MCP finds the carry contract and exports an exact held pose',async()=>{
  const key='auteur-carry-rig-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?carry-rig');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'carryRig.plan'});
    assert.match(h.content[0].text,/Conservative continuous interval checks/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {choice:p.assignment,at:carryRig.at(p,805.5)};');
    assert.equal(out.at.atMs,805.5);
    assert.equal(out.at.hands.length,2);
    assert.equal(out.choice[0].grip,'west');
    assert.equal(out.at.runtimeGrip,null);
  } finally { close(); }
});
