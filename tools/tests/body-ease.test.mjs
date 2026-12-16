import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/body_ease.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {bodyEase:{plan,at,curves}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function scene(){
  return {durationMs:3100,stepMs:100,
    marks:[{id:'start',pos:[0,0,1],window:[0,0]},
      {id:'pause',pos:[.9,0,1],window:[700,1600],preferMs:900,holdMs:200},
      {id:'end',pos:[1.8,0,1],window:[2800,3000]}],
    limits:{speedMps:2,accelMps2:6,jerkMps3:35}};
}
function simple(limits={}) {
  return {durationMs:1000,marks:[{id:'start',pos:[0,0,1],window:[0,0]},
    {id:'end',pos:[1,0,1],window:[1000,1000]}],limits:{speedMps:2,accelMps2:6,jerkMps3:65,...limits}};
}
const midpoint=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
function evaluate(control,u) {
  let v=control;
  while(v.length>1)v=v.slice(1).map((b,i)=>midpoint(v[i],b,u));
  return v[0];
}

test('retime an overly early move without discarding the two intentional stops',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');assert.equal(p.objectiveProven,true);
  assert.deepEqual(p.chosen.map(x=>x.atMs),[0,1200,2900]);
  assert.equal(p.cost.timingErrorMs,300);
  assert.equal(p.chosen[1].dwellUntilMs,1400);
  assert.deepEqual(at(p,1300).pos,[.9,0,1]);
  assert.deepEqual(at(p,1300).velocityMps,[0,0,0]);
  assert.deepEqual(at(p,3100).pos,[1.8,0,1]);
  assert.equal(at(p,3100).side,'left');
  assert.equal(p.runtimeArrival,null);
  assert.equal(p.visualConfirmed,null);
});

test('continuous acceleration can fail strictly inside a leg where both ends and midpoint agree',()=>{
  const p=plan(simple({accelMps2:5.65}));
  assert.equal(p.state,'blocked');
  const w=p.witnesses[0];
  assert.equal(w.why,'acceleration');
  assert.ok(w.atMs>0&&w.atMs<1000&&w.atMs!==500);
  assert.ok(w.actual>w.limit);
  assert.throws(()=>at(p,0),/original successful/);
});

test('exact timed quintic derivatives remain below a continuous throughput cap, not only at discrete samples',()=>{
  const p=plan(simple());
  assert.equal(p.state,'planned');
  const a=at(p,500);
  near(a.pos[0],.5);
  near(a.velocityMps[0],1.875);
  near(a.accelerationMps2[0],0);
  near(a.jerkMps3[0],-30);
  near(at(p,0).jerkMps3[0],60);
  for(let t=0;t<=1000;t++) {
    const m=at(p,t);
    assert.ok(Math.abs(m.velocityMps[0])<=2);
    assert.ok(Math.abs(m.accelerationMps2[0])<=6);
    assert.ok(Math.abs(m.jerkMps3[0])<=65);
  }
  assert.equal(plan(simple({speedMps:1.75})).witnesses[0].why,'speed');
});

test('choose a nonzero intermediate tangent when stop-start cannot fit the jerk limit',()=>{
  const s={durationMs:2000,marks:[
    {id:'start',pos:[0,0,1],window:[0,0]},
    {id:'through',pos:[1,0,1],window:[1000,1000],tangents:[[0,0,0,0],[1.5,0,0,0]]},
    {id:'end',pos:[2,0,1],window:[2000,2000]}],
    limits:{speedMps:3,accelMps2:8,jerkMps3:35,chordDeviationM:0}};
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.chosen[1].tangent,[1.5,0,0,0]);
  const a=at(p,1000,'left'),b=at(p,1000,'right');
  assert.deepEqual(a.pos,b.pos);
  assert.deepEqual(a.velocityMps,b.velocityMps);
  assert.deepEqual(a.accelerationMps2,b.accelerationMps2);
  assert.equal(a.velocityMps[0],1.5);
  s.marks[1].tangents.pop();
  assert.equal(plan(s).state,'blocked');
});

test('unwrapped yaw remains an authored degree channel, with separate bounds from translation',()=>{
  const s=simple({yawRateDegPerS:220,yawAccelDegPerS2:600,yawJerkDegPerS3:6000});
  s.marks[0].yawDeg=350;s.marks[1].yawDeg=440;
  const p=plan(s),m=at(p,500);
  near(m.yawDeg,395);near(m.yawRateDegPerS,168.75);
  near(at(p,1000).yawDeg,440);
  s.limits.yawRateDegPerS=120;
  assert.equal(plan(s).witnesses[0].why,'yaw-rate');
});

test('a modeled chord guard rejects lateral overshoot caused by authored guide tangents',()=>{
  const s={durationMs:2000,marks:[
    {id:'start',pos:[0,0,1],window:[0,0]},
    {id:'turn',pos:[1,0,1],window:[1000,1000],tangents:[[1,1,0,0]]},
    {id:'end',pos:[2,0,1],window:[2000,2000]}],limits:{accelMps2:20,jerkMps3:150}};
  assert.equal(plan(s).state,'planned');
  s.limits.chordDeviationM=.06;
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.ok(p.witnesses.some(x=>x.why==='chord-deviation'));
});

test('uncertified precision is not declared impossible and the same curve is certified at higher depth',()=>{
  const s=simple({accelMps2:5.774});
  s.maxDepth=1;
  const a=plan(s);
  assert.equal(a.state,'inconclusive');
  assert.equal(a.reason,'unproven-curve-interval');
  s.maxDepth=9;
  const b=plan(s);
  assert.equal(b.state,'planned');
  assert.ok(b.search.work>a.search.work);
  s.maxWork=1;
  const c=plan(s);
  assert.equal(c.state,'inconclusive');
  assert.equal(c.reason,'work-budget');
  assert.equal(c.chosen,undefined);
});

test('curve pages evaluate to the same pose and an edited display cannot affect the real score',()=>{
  const s=scene(),p=plan(s),c=curves(p,0,1),t=725,seg=c.segments[0];
  assert.equal(c.nextOffset,1);
  const x=evaluate(seg.controls,(t-seg.fromMs)/(seg.toMs-seg.fromMs));
  const a=at(p,t);
  for(let i=0;i<3;i++)near(a.pos[i],x[i]);
  near(a.yawDeg,x[3]);
  c.segments[0].controls[0][0]=42;s.marks[0].pos[0]=42;p.chosen[0].atMs=42;
  assert.equal(at(p,0).pos[0],0);
  assert.throws(()=>curves({...p},0,1),/original successful/);
  assert.throws(()=>at(p,0,'left'),/existing left\/right/);
});

test('malformed key frames and derivative-bearing dwell inputs cannot bypass the model',()=>{
  const s=scene();s.marks[1].tangents=[[0,1,0,0]];
  assert.throws(()=>plan(s),/zero tangent/);
  const a=scene();a.stepMs=25;
  assert.throws(()=>plan(a),/sixteen starts/);
  let called=false;
  const z=scene();Object.defineProperty(z.marks[0],'pos',{get(){called=true;}});
  assert.throws(()=>plan(z),/plain values/);
  assert.equal(called,false);
});

test('real disconnected MCP times a pause, exports polynomial controls and makes zero addon requests',async()=>{
  const key='auteur-body-ease-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?body-ease');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'bodyEase.plan'});
    assert.match(h.content[0].text,/C2 quintic legs/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {chosen:p.chosen,pose:bodyEase.at(p,1300),curve:bodyEase.curves(p,0,2)};');
    assert.equal(out.chosen[1].atMs,1200);
    assert.deepEqual(out.pose.pos,[.9,0,1]);
    assert.equal(out.curve.segments[0].controls.length,6);
    assert.equal(out.pose.runtimeArrival,null);
  } finally { close(); }
});
