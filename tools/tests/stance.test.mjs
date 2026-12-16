import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/stance_design.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {stance:{plan,at}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function transfer() {
  const contacts=[
    {foot:'left',fromMs:0,toMs:2000,center:[-.19,0],half:[.105,.18]},
    {foot:'right',fromMs:0,toMs:3100,center:[.19,0],half:[.105,.18]},
  ];
  const path=(id,start)=>({id,keys:[[0,[-.19,0]],[start,[-.19,0]],[start+1600,[.19,0]],[3100,[.19,0]]]});
  return {durationMs:3100,heightM:.82,contacts,candidates:[path('late',1150),path('early',150)]};
}
function standing({heightM=.85,half=[.25,.25],yawDeg=0,durationMs=3000,keys=[[0,[0,0]],[3000,[0,0]]] }={}) {
  return {heightM,durationMs,contacts:[{foot:'left',fromMs:0,toMs:durationMs,center:[0,0],half,yawDeg}],
    candidates:[{id:'one',keys}]};
}

test('select a body weight transfer before the lift instead of finding a plausible average pose',()=>{
  const p=plan(transfer());
  assert.equal(p.state,'planned');
  assert.equal(p.picked,'early');
  const issue=p.alternatives[0].issues[0];
  assert.equal(issue.kind,'resultant-outside-margin');
  assert.deepEqual(issue.feet,['right']);
  assert.ok(issue.marginM<0);
  assert.equal(issue.atMs,2000);
  assert.equal(p.runtimeBalance,null);
  assert.deepEqual(at(p,2000,'left').support.feet,['left','right']);
  assert.deepEqual(at(p,2000).support.feet,['right']);
  near(at(p,2000).marginM,.105);
  assert.equal(at(p,3100).side,'left');
  assert.throws(()=>at(p,0,'left'),/inside limit/);
});

test('both endpoints inside do not hide an exact mid-span tipping-proxy extremum',()=>{
  const s=standing({heightM:.15,keys:[[0,[0,0],[.45,0]],[3000,[0,0],[-.45,0]]]});
  const p=plan(s);
  assert.equal(p.state,'blocked');
  const [i]=p.alternatives[0].issues;
  assert.equal(i.kind,'resultant-outside-margin');
  near(i.atMs,1500);
  near(i.marginM,.25-(.3375+.15*.3/9.81));
  assert.deepEqual(i.spanMs,[0,3000]);
  assert.throws(()=>at(p,0),/original successful/);
});

test('continuous COM and velocity expose distinct left and right acceleration from each authored knot',()=>{
  const p=plan(transfer());
  const l=at(p,150,'left'),r=at(p,150,'right');
  assert.deepEqual(l.com,r.com);
  assert.deepEqual(l.velocityMps,r.velocityMps);
  near(l.accelerationMps2[0],0);
  near(r.accelerationMps2[0],6*.38/1.6**2);
  near(r.resultant[0],r.com[0]-.82/9.81*r.accelerationMps2[0]);
  assert.ok(l.marginM>r.marginM);
});

test('an optional friction and acceleration limits can reject a support-compatible draft',()=>{
  const s=transfer();s.candidates.shift();s.friction=.07;s.maxAccelJumpMps2=.4;
  const p=plan(s);
  assert.equal(p.state,'blocked');
  const q=p.alternatives[0];
  assert.ok(q.minResultantM>=.025);
  assert.deepEqual(q.issues.map(x=>x.kind),['exceeds-friction','acceleration-jump']);
  assert.ok(q.frictionNeeded>.09&&q.frictionNeeded<.091);
  near(q.issues[1].value,.890625);
});

test('COM projection and modeled resultant are different conditions',()=>{
  // The moving COM is outside the 0.1 m edge at the right boundary,
  // while positive acceleration puts the proxy point inside.
  const s=standing({heightM:3,half:[.1,.3],durationMs:1000,
    keys:[[0,[.025,0],[0,0]],[1000,[.14,0],[.23,0]]]});
  const p=plan({...s,edgeM:0});
  assert.equal(p.state,'planned');
  assert.ok(p.alternatives[0].minResultantM>0);
  assert.ok(p.alternatives[0].minComM<0);
  const a=plan({...s,edgeM:0,minComMarginM:0});
  assert.equal(a.state,'blocked');
  assert.deepEqual(a.alternatives[0].issues.map(x=>x.kind),['com-outside-margin']);
});

test('shoe rotation is part of the 2D support polygon and signed edge distance',()=>{
  const s=standing({half:[.10,.28],yawDeg:90,keys:[[0,[.19,0]],[3000,[.19,0]]]});
  const a=plan(s);
  assert.equal(a.state,'planned');
  const x=at(a,1500);
  near(x.marginM,.09);
  near(Math.max(...x.support.polygon.map(v=>v[1])),.1);
  s.contacts[0].yawDeg=0;
  assert.equal(plan(s).state,'blocked');
});

test('an unsupported flight or overlapping model soles is not enough to compute stance',()=>{
  const s=transfer();s.contacts[0].toMs=900;s.contacts[1].fromMs=950;
  const a=plan(s);
  assert.equal(a.reason,'unmodeled-support-gap');
  assert.deepEqual(a.unsupported,[900,950]);
  const b=transfer();b.contacts[0].center=[.17,0];b.contacts[0].yawDeg=45;
  const q=plan(b);
  assert.equal(q.reason,'overlapping-sole-proxies');
  assert.deepEqual(q.unsupported,[0,2000]);
});

test('foot patch schedules cannot teleport a foot at a shared boundary',()=>{
  const s=transfer();s.contacts.push({...s.contacts[0],fromMs:2000,toMs:3100,center:[-.25,0]});
  assert.throws(()=>plan(s),/switch patches/);
  s.contacts[2].fromMs=2050;
  assert.doesNotThrow(()=>plan(s));
  s.contacts[2].fromMs=1500;
  assert.throws(()=>plan(s),/overlapping support patches/);
});

test('receipt integrity and malformed input do not make real evidence',()=>{
  const s=transfer(),p=plan(s);
  p.alternatives.length=0;s.contacts[1].center[0]=80;s.candidates[1].keys[0][1][0]=42;
  const frame=at(p,2000);
  frame.support.polygon[0][0]=42;frame.support.feet.push('extra');
  assert.deepEqual(at(p,2000).support.feet,['right']);
  near(at(p,2000).com[0],.19);
  near(at(p,2000).support.polygon[0][0],.085);
  assert.equal(at(p,2000).visualConfirmed,null);
  assert.throws(()=>at({...p},2000),/original successful/);
  let called=false;
  const x=transfer();Object.defineProperty(x.contacts[0],'half',{get(){called=true;}});
  assert.throws(()=>plan(x),/plain values/);
  const y=transfer();y.candidates[0]=new Proxy(y.candidates[0],{ownKeys(){called=true;}});
  assert.throws(()=>plan(y),/plain data/);
  assert.equal(called,false);
});

test('real disconnected MCP discovers weight transfer and scrubs both sides of the foot lift',async()=>{
  const key='auteur-stance-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?stance');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'stance.plan'});
    assert.match(h.content[0].text,/including interior extrema/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {p,left:stance.at(p,2000,"left"),right:stance.at(p,2000,"right")};');
    assert.equal(out.p.picked,'early');
    assert.deepEqual(out.left.support.feet,['left','right']);
    assert.deepEqual(out.right.support.feet,['right']);
    assert.equal(out.right.runtimeBalance,null);
  } finally { close(); }
});
