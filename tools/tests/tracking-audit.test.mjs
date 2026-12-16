import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as planner } from '../../mcp/lang/modules/tracking.mjs';
import { install as verifier, checks } from '../../mcp/lang/modules/tracking_audit.mjs';

const globals=planner({GtaError:Error}).globals;
const {auditTake}=verifier({globals,GtaError:Error}).into.tracking;
const spec={lead:'cart',boxes:{cart:{min:[-1,-1,0],max:[1,1,2]}},
  keys:[{at:0,poses:{cart:{pos:[0,0,0],yawDeg:0}}},{at:2,poses:{cart:{pos:[0,4,0],yawDeg:0}}}],
  offsets:[[0,-7,3]],lenses:[45]};
const move=globals.tracking.plan(spec), id='timeline-44', playingMs=10000, endedMs=12001;
const clock={requestedMs:9990,playingMs};
const fields={id,loop:false,duration:2,cycles:0,ok:true,state:'verified'};
const final={...fields,seconds:2,playback:'completed',endedBy:'completed',clock:{...clock,nowMs:12030,endedMs}};
const {camera,rows}=Object.fromEntries(['camera','rows'].map(k=>[k,[]]));
for(let i=0;i<10;i++) {
  const at=(1+2*i)/10, t=playingMs+at*1000, {pos,target,fov}=globals.tracking.frame(move,at).view;
  const [x,y,z]=target.map((n,k)=>n-pos[k]), deg=180/Math.PI;
  camera.push({...fields,seconds:at,playback:'playing',clock:{...clock,nowMs:t+4},
    camera:{pos,rot:[deg*Math.atan2(z,Math.hypot(x,y)),0,deg*Math.atan2(-x,y)],fov,
      exists:true,rendering:true,leaseHeld:true,leaseOwner:id,camId:77}});
  rows.push({startMs:t-1,endMs:t+5,poses:{cart:{pos:[0,at*2,0],rotDeg:[0,0,0]}}});
}
const fixture={camera,final,cast:{takeId:id,rows}};
const run=(fn=()=>{},over={})=>{
  const data=structuredClone(fixture);
  fn(data);
  return auditTake(spec,{...data,...over});
};
const nullClaims=r=>{
  assert.equal(r.source,'provided');
  assert.equal(r.executed,false);
  assert.equal(r.visibility,null);
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.worldClearance,null);
};

test('same-clock camera and independent full-body geometry are sampled without crediting whole intervals as frames',()=>{
  const r=run();
  nullClaims(r);
  assert.equal(r.state,'sampled');
  assert.equal(r.complete,true);
  for(const k of ['camera','cast','framing']) assert.deepEqual(r[k],{matched:10,mismatched:0,unresolved:0,firstMismatch:null});
  assert.deepEqual(r.pairGaps,{count:0,maxSeenMs:200,limitMs:250,pairs:10});
  assert.deepEqual(r.rows[5].pair,{poseIndex:5,spanMs:6,lagMs:4});
  assert.equal(r.next,8);
  assert.equal(run(()=>{},{start:8}).rows[0].index,8);
  assert.equal(run(()=>{},{start:8}).next,null);
});

test('isolate camera drift and cast-only projected drift, even when both errors cancel in the observed pair',()=>{
  const cameraOnly=run(x=>{x.camera[5].camera.pos[0]+=5;});
  assert.equal(cameraOnly.state,'contradicted');
  assert.equal(cameraOnly.camera.firstMismatch.index,5);
  assert.equal(cameraOnly.camera.firstMismatch.error.metres,5);
  assert.equal(cameraOnly.cast.mismatched,0);
  assert.equal(cameraOnly.framing.firstMismatch.firstIssue.reason,'outside-safe-frame');

  const castOnly=run(x=>{x.cast.rows[5].poses.cart.pos[0]+=5;});
  assert.equal(castOnly.camera.mismatched,0);
  assert.equal(castOnly.cast.firstMismatch.firstIssue.role,'cart');
  assert.equal(castOnly.cast.firstMismatch.firstIssue.reason,'outside-safe-frame');
  assert.equal(castOnly.framing.firstMismatch.index,5);
  const both=run(x=>{x.camera[5].camera.pos[0]+=5;x.cast.rows[5].poses.cart.pos[0]+=5;},{start:8});
  assert.equal(both.state,'contradicted');
  assert.equal(both.camera.firstMismatch.index,5);
  assert.equal(both.cast.firstMismatch.index,5);
  assert.equal(both.framing.mismatched,0);
  assert.equal(both.framing.matched,10);
});

test('tight separate pose brackets reject nearest-time guesses, stale reports, wrong camera and reused rows',()=>{
  for(const [fn,reason] of [
    [x=>{x.cast.takeId='another'},'different-declared-cast-take'],
    [x=>{x.cast.rows[0].startMs+=2},'no-pose-bracket-for-camera-read'],
    [x=>{x.cast.rows[0].endMs+=70},'pose-bracket-wide-or-outside-take'],
    [x=>{x.camera[0].clock.nowMs+=51},'stale-camera-playhead'],
    [x=>{x.camera[0].camera.leaseOwner='another'},'unverified-camera-readback'],
    [x=>{x.camera[0].state='partial'},'unverified-camera-readback'],
    [x=>{x.camera[1].camera.camId=78},'camera-identity-changed'],
    [x=>{x.cast.rows[0].poses={}},'incomplete-cast-pose'],
  ]) {
    const r=run(fn);
    assert.equal(r.state,'inconclusive',reason);
    assert.equal(r.firstIssue.reason,reason);
    nullClaims(r);
  }
  const reused=run(x=>{
    const a=structuredClone(x.camera[0]);
    a.seconds+=.001;a.clock.nowMs+=1;
    x.camera.splice(1,0,a);
  });
  assert.equal(reused.firstIssue.reason,'pose-bracket-already-used');
  assert.equal(reused.pairGaps.pairs,10);
});

test('end gaps and early release withhold proof; a valid camera counterexample survives a missing pose',()=>{
  const late=run(x=>{x.camera=x.camera.slice(2)});
  assert.equal(late.firstIssue,null);
  assert.equal(late.state,'inconclusive');
  assert.deepEqual(late.pairGaps,{count:1,maxSeenMs:500,limitMs:250,pairs:8});
  assert.equal(run(x=>{x.final.endedBy='stop';}).state,'inconclusive');
  const absent=run(x=>{x.camera[0].camera.fov=75;x.cast.rows.shift()});
  assert.equal(absent.state,'contradicted');
  assert.equal(absent.camera.firstMismatch.index,0);
  assert.equal(absent.framing.unresolved,1);
  assert.equal(absent.firstIssue.reason,'no-pose-bracket-for-camera-read');
  assert.throws(()=>run(x=>{x.cast.rows[0].endMs=x.cast.rows[1].startMs;}),/non-overlapping/);
});

test('real disconnected MCP joins a good take, a cast framing miss and a wrong clock without a game request',{timeout:45_000},async()=>{
  const name='auteur-tracking-audit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r.content.length,1,t);
    assert.equal(r._meta.requests,0,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try {
    assert.match(await ask('help',{goal:'tracking.auditTake'}),/independently collected camera/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:'const spec='+JSON.stringify(spec)+';const fixture='+JSON.stringify(fixture)+';'+
      'const good=tracking.auditTake(spec,{...fixture,limit:1});'+
      'fixture.cast.rows[5].poses.cart.pos[0]+=5;'+
      'const bad=tracking.auditTake(spec,{...fixture,limit:1});'+
      'fixture.cast.takeId="wrong";const mixed=tracking.auditTake(spec,{...fixture,limit:1});'+
      'return {good,bad,mixed};'});
    const {good,bad,mixed}=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(good.state,'sampled');
    assert.equal(bad.camera.mismatched,0);
    assert.equal(bad.cast.firstMismatch.index,5);
    assert.equal(bad.framing.firstMismatch.firstIssue.reason,'outside-safe-frame');
    assert.equal(mixed.state,'inconclusive');
    assert.equal(mixed.pairGaps.pairs,0);
    for(const r of [good,bad,mixed]) nullClaims(r);
  } finally { close(); }
});

test('reject a just-outside playhead without rescaling and rounding its endpoint into the authored shot',()=>{
  const seconds=106/1013;
  const quick={...spec,keys:[spec.keys[0],{at:seconds,poses:spec.keys[0].poses}]};
  const justPast=seconds*1000/1000;
  assert.ok(justPast>seconds);
  const x=structuredClone(fixture);
  x.camera=[{...x.camera[0],duration:seconds,seconds:justPast,clock:{...clock,nowMs:playingMs+105}}];
  x.final={...x.final,duration:seconds,seconds,clock:{...clock,nowMs:playingMs+108,endedMs:playingMs+107}};
  x.cast.rows=[];
  const r=auditTake(quick,x);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.firstIssue.reason,'not-an-in-window-playback-sample');
});
