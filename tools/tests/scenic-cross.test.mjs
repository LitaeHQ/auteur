import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/scenic_cross.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {scenicCross:{plan,at,track,steps}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function scene(){
  return {durationMs:4000,stepMs:100,marks:{west:[-2,0],east:[2,0]},links:[['west','east']],
    actor:{from:'west',radiusM:.22,speedsMps:[2],beats:[{mark:'east',arriveMs:[0,3600],holdMs:200}]},
    blockers:{screen:{half:[.25,.5],keys:[[0,[0,0]],[900,[0,0]],[1400,[0,2]],[4000,[0,2]]]}}};
}

test('rehearsal waits for the graphic screen then uses the clear route and holds at the mark',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');assert.equal(p.waitMs,400);
  assert.equal(p.finishMs,2600);assert.ok(p.minimumGapM>.08);
  assert.deepEqual(p.route,['west','east']);
  assert.deepEqual(p.schedule.map(x=>x.kind),['wait','walk','beat','curtain']);
  const a=at(p,1125);
  near(a.pos[0],-.55);near(a.blockers[0].center[1],.9);
  assert.equal(at(p,3900).phase,'curtain');
  assert.equal(p.worldClearance,null);
  assert.equal(p.runtimeArrival,null);
  assert.equal(p.visualConfirmed,null);
});

test('a moving box can cross a waiting mark strictly between both cue-grid and blocker key poses',()=>{
  const s={durationMs:400,stepMs:100,marks:{west:[0,0],east:[1,0]},links:[['west','east']],
    actor:{from:'west',radiusM:.12,speedsMps:[1],beats:[{mark:'west',arriveMs:[0,0],holdMs:100}]},
    blockers:{screen:{half:[.05,.05],keys:[[0,[-1,0]],[150,[1,0]],[400,[1,0]]]}}};
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.witness.kind,'beat');
  assert.equal(p.witness.blocker,'screen');
  assert.ok(p.witness.atMs>70&&p.witness.atMs<80);
  assert.throws(()=>at(p,0),/original successful/);
});

test('rounded disc-to-rectangle corners do not over-reject an empty diagonal',()=>{
  const s={durationMs:500,stepMs:100,gapM:0,marks:{west:[.24,.24],east:[1,1]},links:[['west','east']],
    actor:{from:'west',radiusM:.16,speedsMps:[1],beats:[{mark:'west',arriveMs:[0,0],holdMs:100}]},
    blockers:{corner:{half:[.1,.1],keys:[[0,[0,0]],[500,[0,0]]]}}};
  const p=plan(s);
  assert.equal(p.state,'planned');
  near(p.minimumGapM,Math.SQRT2*.14-.16);
  s.actor.radiusM=.21;
  assert.equal(plan(s).reason,'fixed-start-conflict');
});

test('a final pose counts until curtain, even after the last requested held mark',()=>{
  const s=scene();
  s.actor.beats[0].arriveMs=[2300,2600];
  s.blockers.camera={half:[.2,.2],keys:[[0,[2,3]],[3000,[2,3]],[3800,[2,0]],[4000,[2,0]]]};
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.beatsCompleted,1);
  assert.equal(p.witness.kind,'curtain');
  assert.equal(p.witness.blocker,'camera');
  assert.ok(p.witness.atMs>3500);
});

test('a slower walk can time an opening when waiting at the start for the fast walk is impossible',()=>{
  const s=scene();s.durationMs=4600;
  s.actor.radiusM=.12;s.gapM=.02;s.actor.speedsMps=[4,1];
  s.actor.beats[0].arriveMs=[3900,4300];s.actor.beats[0].holdMs=100;
  s.blockers.screen.keys=[[0,[0,0]],[1400,[0,0]],[1600,[0,2]],[4600,[0,2]]];
  s.blockers.backdrop={half:[.12,.12],keys:[[0,[-2,-2]],[500,[-2,0]],[4600,[-2,0]]]};
  const p=plan(s),walk=p.schedule.find(e=>e.kind==='walk');
  assert.equal(p.state,'planned');
  assert.equal(walk.fromMs,0);
  assert.equal(walk.toMs,4000);
  assert.equal(p.waitMs,0);
  s.actor.speedsMps=[4];
  assert.equal(plan(s).state,'blocked');
});

test('rotating the supplied stage and blocker trajectories together keeps the same timings and clearance',()=>{
  const s=scene(),r=structuredClone(s),rotate=([x,y])=>[-y,x];
  r.marks=Object.fromEntries(Object.entries(r.marks).map(([k,p])=>[k,rotate(p)]));
  r.blockers.screen.keys=r.blockers.screen.keys.map(([t,p])=>[t,rotate(p)]);
  r.blockers.screen.yawDeg=90;r.origin=[9,8,7];
  const a=plan(s),b=plan(r),frame=at(b,1125);
  assert.equal(a.finishMs,b.finishMs);
  near(a.minimumGapM,b.minimumGapM);
  assert.deepEqual(frame.pos,[9,7.45,7]);
  near(frame.blockers[0].center[0],8.1);
  assert.equal(frame.blockers[0].yawDeg,90);
  assert.equal(track(b).limbCompatible,true);
});

test('coalescing exact stationary waits preserves portable times and paged schedule integrity',()=>{
  const s=scene(),p=plan(s),keys=track(p).keys;
  assert.deepEqual(keys,[[0,[-2,0,0]],[.4,[-2,0,0]],[2.4,[2,0,0]],[4,[2,0,0]]]);
  for(const [t,pos] of keys)assert.deepEqual(at(p,t*1000).pos,pos);
  const a=steps(p,1,1);assert.equal(a.schedule[0].kind,'walk');assert.equal(a.nextOffset,2);
  assert.equal(steps(p,4).nextOffset,null);
  a.schedule[0].fromMs=42;p.schedule[0].toMs=9;s.marks.west[0]=42;
  assert.equal(steps(p,0,2).schedule[1].fromMs,400);
  assert.equal(at(p,0).pos[0],-2);
  assert.throws(()=>steps({...p},0,1),/original successful/);
});

test('bounded search does not turn uncertainty into a proof and malformed input stays inert',()=>{
  const s=scene();s.budget=1;
  const p=plan(s);
  assert.equal(p.state,'inconclusive');
  assert.equal(p.reason,'sweep-budget');
  assert.equal(p.schedule,undefined);
  let called=false;
  Object.defineProperty(s.blockers.screen,'keys',{get(){called=true;}});
  assert.throws(()=>plan(s),/plain values/);
  assert.equal(called,false);
  const a=scene();a.actor.beats[0].arriveMs[0]=1;
  assert.throws(()=>plan(a),/grid-aligned/);
});

test('real disconnected MCP plans the timed crossing and exports a body track usable in the limb planner',async()=>{
  const key='auteur-scenic-cross-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?scenic-cross');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'scenicCross.plan'});
    assert.match(h.content[0].text,/including waits and final hold/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nconst b=scenicCross.track(p);const l=limb.plan({durationS:4,bodyTracks:[{id:"walk",keys:b.keys}],'+
      'limbs:{arm:{offset:[0,0,.8],lengthsM:[.4,.4],pole:[0,0,1],holds:[{id:"edge",fromS:0,toS:.25,target:[-1.6,0,.8]}]}}});'+
      '\nreturn {pose:scenicCross.at(p,1125),keys:b.keys,state:l.state};');
    assert.equal(out.state,'planned');
    assert.equal(out.keys.length,4);
    assert.equal(out.pose.worldClearance,null);
  } finally { close(); }
});
