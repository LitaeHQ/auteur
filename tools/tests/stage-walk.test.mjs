import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/stage_walk.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError'); return o[k];
}});
const {stageWalk:{plan,at,track}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function cross(stepMs=250) {
  return {durationMs:4000,stepMs,gapM:.10,marks:{west:[-2,0],east:[2,0],south:[0,-2],north:[0,2]},
    links:[['west','east'],['south','north']],
    cast:{
      usher:{from:'west',radiusM:.25,speedMps:2,beats:[{mark:'east',arriveMs:[0,4000-stepMs]}]},
      guest:{from:'south',radiusM:.25,speedMps:2,beats:[{mark:'north',arriveMs:[0,4000-stepMs]}]},
    }};
}

test('joint scheduling waits one role and measures the continuous spacing throughout the shot',()=>{
  const p=plan(cross());
  assert.equal(p.state,'planned');
  assert.equal(p.cast.guest.finishMs+p.cast.usher.finishMs,5000);
  assert.equal(p.cast.guest.waitMs+p.cast.usher.waitMs,500);
  assert.ok(p.search.conflicts>0);
  for(let t=0;t<=4000;t++) {
    const {poses}=at(p,t),a=poses.guest.pos,b=poses.usher.pos;
    assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])>=.6-1e-9);
  }
  assert.equal(p.runtimeArrival,null);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.executed,false);
});

test('detect interior conflict even when every discrete tick is clear and individually both meet their cue',()=>{
  const s=cross(1000);
  for(const a of Object.values(s.cast)) {
    a.speedMps=4;
    a.beats[0].arriveMs=[1000,1000];
  }
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.reason,'no-compatible-combination');
  near(p.conflict.atMs,500);
  assert.deepEqual(p.conflict.intervalMs,[0,1000]);
  assert.deepEqual(p.conflict.events.map(x=>x.kind),['walk','walk']);
  assert.throws(()=>at(p,0),/original successful/);
});

test('routes around an occupied spot with a joint branch, not merely a start delay',()=>{
  const s=cross(1000);
  s.marks.plinth=[0,0];
  s.marks.detour=[0,-1.25];
  s.links.push(['west','detour'],['detour','east']);
  s.cast.usher.speedMps=4;
  s.cast.usher.beats[0].arriveMs=[2000,2000];
  s.cast.guest.from='plinth';
  s.cast.guest.beats=[{mark:'plinth',arriveMs:[0,0],holdMs:3000}];
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.cast.usher.route,['west','detour','east']);
  assert.deepEqual(at(p,1000).poses.usher.pos,[0,-1.25,0]);
  assert.equal(at(p,3001).poses.guest.kind,'curtain');
  const noDetour=structuredClone(s);
  noDetour.links=noDetour.links.slice(0,2);
  assert.equal(plan(noDetour).reason,'no-compatible-combination');
});

test('a late character cannot walk through a performer parked after their last beat',()=>{
  const s=cross(1000);
  s.marks.center=[0,0];
  s.cast.guest.from='center';
  s.cast.guest.beats=[{mark:'center',arriveMs:[0,0]}];
  s.cast.usher.speedMps=4;
  s.cast.usher.beats[0].arriveMs=[3000,3000];
  s.marks.before=[-1,0];
  s.links=[['west','before'],['before','east']];
  s.cast.usher.beats.unshift({mark:'before',arriveMs:[1000,1000],holdMs:1000});
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.ok(p.conflict.atMs>2000&&p.conflict.atMs<3000);
  assert.equal(p.conflict.events[0].kind,'curtain');
});

test('timed stationary beats do not get replaced, and stage yaw transfers the world body track exactly',()=>{
  const s=cross();
  s.anchor={origin:[100,200,7],yawDeg:90};
  s.cast.usher.beats.unshift({mark:'west',arriveMs:[500,500],holdMs:500});
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.cast.usher.beats[0].arriveMs,500);
  assert.equal(at(p,750).poses.usher.kind,'beat');
  assert.equal(at(p,1000).poses.usher.kind,'walk');
  const body=track(p,'usher');
  for(const [t,pos] of body.keys)assert.deepEqual(at(p,t*1000).poses.usher.pos,pos);
  assert.deepEqual(body.keys[0],[0,[100,198,7]]);
  assert.deepEqual(body.keys.at(-1),[4,[100,202,7]]);
  assert.equal(body.limbCompatible,true);
  assert.ok(body.keys.every(([t],i)=>i===0||t>body.keys[i-1][0]));
});

test('blocked stage furniture is tested between marks with actor radius and margin',()=>{
  const s=cross();
  s.obstacles=[{min:[-.1,.28],max:[.1,.42]}];
  assert.equal(plan(s).reason,'individual-beat-infeasible');
  s.obstacles=[{min:[.5,.4],max:[.75,.6]}];
  assert.equal(plan(s).state,'planned');
  s.obstacles=[{min:[.5,.35],max:[.75,.6]}]; // expanded rectangle tangency blocks
  assert.equal(plan(s).reason,'individual-beat-infeasible');
});

test('overlapping fixed cast marks prove a contradiction without exhausting the search',()=>{
  const s=cross();s.budget=1;s.marks.south=[-2.1,0];
  const a=plan(s);
  assert.equal(a.reason,'fixed-start-conflict');
  assert.equal(a.conflict.atMs,0);
  assert.equal(a.search.expanded,0);
  s.marks.south=[0,-2];s.marks.north=[2.5,0];
  const b=plan(s);
  assert.equal(b.reason,'fixed-curtain-conflict');
  assert.equal(b.conflict.atMs,4000);
  assert.equal(b.search.expanded,0);
});

test('search exhaustion is not reported as geometric impossibility',()=>{
  const s=cross();s.budget=1;
  const p=plan(s);
  assert.equal(p.state,'inconclusive');
  assert.equal(p.reason,'search-budget-exhausted');
  assert.equal(p.search.expanded,1);
  assert.ok(p.conflict.atMs>0);
});

test('best joint finish matches independent analytic single-crossing enumeration',()=>{
  for(const gapM of [0,.16,.34,.61]) {
    const s=cross();s.gapM=gapM;
    const valid=[];
    // Both traverse through the center at 2 m/s, one departs at a
    // different tick. The orthogonal closest approach is sqrt(2)
    // times the delay in seconds for the feasible schedules here.
    for(let i=0;i<=6;i++)for(let j=0;j<=6;j++)
      if(Math.SQRT2*Math.abs(i-j)/4+1e-9>=.5+gapM)valid.push(4500+(i+j)*250);
    const p=plan(s);
    assert.equal(p.state,'planned');
    assert.equal(p.cast.usher.finishMs+p.cast.guest.finishMs,Math.min(...valid));
  }
});

test('an original score cannot be retargeted with forged receipts or mutable input and output fields',()=>{
  const s=cross(),p=plan(s);
  const a=at(p,1126);
  s.marks.east[0]=700;
  p.cast.usher.finishMs=0;
  a.poses.usher.pos[0]=540;
  assert.notEqual(at(p,1126).poses.usher.pos[0],540);
  assert.deepEqual(track(p,'usher').keys.at(-1),[4,[2,0,0]]);
  assert.throws(()=>at({...p},10),/original successful/);
  assert.throws(()=>track(p,'host'),/planned role/);
});

test('malformed clocks, cycles in caller data, getters and endpoint impersonation are rejected without callbacks',()=>{
  let called=false;
  const s=cross();
  Object.defineProperty(s.cast.usher,'from',{get(){called=true;}});
  assert.throws(()=>plan(s),/plain values/);
  const x=cross();x.marks.west=x;
  assert.throws(()=>plan(x),/nested/);
  const proxy=cross();proxy.cast=new Proxy(proxy.cast,{ownKeys(){called=true;}});
  assert.throws(()=>plan(proxy),/plain data/);
  assert.equal(called,false);
  assert.throws(()=>plan({...cross(),obstacles:2}),/obstacle/);
  assert.throws(()=>plan({...cross(),durationMs:3960}),/whole steps/);
  const w=cross();w.cast.usher.beats[0].holdMs=80;
  assert.throws(()=>plan(w),/grid-aligned/);
  const d=cross();d.links.push(d.links[0]);
  assert.throws(()=>plan(d),/may appear once/);
});

test('real disconnected MCP discovers, plans, scrubs and exports stage choreography',async()=>{
  const id='auteur-stage-walk-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?stage-walk');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const help=await call('help',{goal:'stageWalk.plan'});
    assert.match(help.content[0].text,/Jointly pick paths and waits/);
    const p=await run(checks[0].code);
    assert.equal(p,true);
    const out=await run(api[0].example.replace('return p','')+
      '\nconst body=stageWalk.track(p,"guest");'+
      '\nconst l=limb.plan({durationS:p.durationMs/1000,bodyTracks:[{id:body.id,keys:body.keys}],'+
      'limbs:{hand:{offset:[0,0,1.3],lengthsM:[.38,.36],pole:[0,0,1],'+
      'holds:[{id:"rail",fromS:0,toS:.25,target:[.45,-2,1.3]}]}}});'+
      '\nreturn {score:p,frame:stageWalk.at(p,1250),body,contact:l.state};');
    assert.equal(out.score.state,'planned');
    assert.equal(out.frame.poses.guest.kind,'walk');
    assert.equal(out.body.limbCompatible,true);
    assert.equal(out.contact,'planned');
    assert.equal(out.frame.visualConfirmed,null);
  } finally { close(); }
});
