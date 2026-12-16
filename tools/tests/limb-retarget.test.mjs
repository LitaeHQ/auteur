import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/limb_retarget.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {limbRetarget:{plan,at,track}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function scene() {
  const trace=Array.from({length:11},(_,i)=>{
    const x=.57+i*.012;
    return {atMs:i*100,pos:[0,0,0],yawDeg:0,limbs:{arm:[[0,0,0],[x/2,0,Math.sqrt(.25-x*x/4)],[x,0,0]]}};
  });
  const target=(id,y)=>({id,keys:[[0,[2,y,1],90],[1000,[2,y,1],90]]});
  return {trace,targetTracks:[target('back',2.4),target('near',3)],
    limbs:{arm:{sourceLengthsM:[.5,.5],lengthsM:[.55,.5],offset:[0,0,0],
      contacts:[{id:'rail',acquireMs:100,fromMs:300,toMs:700,releaseMs:900,point:[2,3.8,1.05]}]}}};
}

test('retarget different limb lengths and pick the compatible body track with an exact sampled contact',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');
  assert.equal(p.picked,'near');
  assert.equal(p.alternatives[0].witness.why,'locked-target-outside-nonsingular-reach');
  assert.equal(p.alternatives[1].roles.arm.contactRows,5);
  for(let t=0;t<=1000;t+=100) {
    const a=at(p,t).limbs.arm;
    near(distance(a.root,a.joint),.55);
    near(distance(a.joint,a.tip),.5);
    if(t>=300&&t<=700)assert.deepEqual(a.tip,[2,3.8,1.05]);
  }
  assert.equal(at(p,200).limbs.arm.weight,.5);
  assert.equal(at(p,800).limbs.arm.weight,.5);
  assert.equal(at(p,900).limbs.arm.weight,0);
  assert.equal(at(p,1000).limbs.arm.contact,null);
  assert.equal(p.runtimeContact,null);
  assert.equal(p.visualConfirmed,null);
});

test('free motion preserves both local direction vectors across simultaneous source and destination body rotations',()=>{
  const s=scene();
  const rotate=([x,y,z])=>[-y,x,z];
  for(const r of s.trace) {
    r.yawDeg=90;r.pos=[6,0,2];
    r.limbs.arm=r.limbs.arm.map(p=>rotate(p).map((v,i)=>v+r.pos[i]));
  }
  s.limbs.arm.offset=[-.05,.1,.18];
  s.limbs.arm.contacts=[];
  s.targetTracks=[{id:'newBody',keys:[[0,[2,3,1],-90],[1000,[2,3,1],-90]]}];
  const p=plan(s),a=at(p,0).limbs.arm;
  near(a.root[0],2.1);near(a.root[1],3.05);near(a.root[2],1.18);
  near(a.joint[0]-a.root[0],0);
  near(a.joint[1]-a.root[1],-.55*.57);
  near(a.joint[2]-a.root[2],.55*Math.sqrt(1-.57**2));
  near(a.tip[1]-a.joint[1],-.5*.57);
  near(a.tip[2]-a.joint[2],-.5*Math.sqrt(1-.57**2));
});

test('moving an authored body changes elbow geometry, not the locked destination',()=>{
  const s=scene();
  s.targetTracks=[{id:'lean',keys:[[0,[2,3,1],90],[600,[2,3.15,1],90],[1000,[2,3.15,1],90]]}];
  const p=plan(s),x=at(p,300).limbs.arm,y=at(p,600).limbs.arm;
  assert.equal(p.picked,'lean');
  assert.deepEqual(x.tip,y.tip);
  assert.notDeepEqual(x.joint,y.joint);
  assert.notDeepEqual(x.root,y.root);
  near(distance(y.root,y.joint),.55);
  near(distance(y.joint,y.tip),.5);
});

test('a slower transfer passes a sampled motion limit without changing geometry',()=>{
  const s=scene();s.limbs.arm.maxTipSpeedMps=.6;
  const fast=plan(s);
  assert.equal(fast.state,'blocked');
  assert.ok(fast.alternatives.some(x=>x.witness.why==='sampled-world-tip-speed'));
  s.timeScale=2;
  const slow=plan(s),ref=plan(scene());
  assert.equal(slow.state,'planned');
  assert.equal(slow.durationMs,2000);
  assert.deepEqual(at(slow,400).limbs.arm.tip,at(ref,400).limbs.arm.tip);
  assert.equal(at(slow,400).atMs,800);
  near(slow.alternatives[1].roles.arm.maxTipSpeedMps,.5*ref.alternatives[1].roles.arm.maxTipSpeedMps);
});

test('unread time intervals and explicit source anatomy contradictions are not silently fit',()=>{
  const s=scene();s.trace.splice(5,1);
  const a=plan(s);
  assert.equal(a.state,'inconclusive');
  assert.deepEqual(a.intervalMs,[400,600]);
  assert.throws(()=>at(a,500),/original successful/);
  const z=scene();z.trace[5].limbs.arm[2][1]+=.22;
  const b=plan(z);
  assert.equal(b.reason,'source-length-mismatch');
  assert.equal(b.witness.sourceMs,500);
  assert.equal(b.witness.bone,1);
  const y=scene();y.trace[5].limbs.arm.forEach(p=>p[0]+=.09); // bone lengths still unchanged
  const c=plan(y);
  assert.equal(c.reason,'source-root-drift');
  assert.equal(c.witness.sourceMs,500);
});

test('there is no arbitrary elbow-pole fallback to fake a lock through degenerate poses',()=>{
  const s=scene();s.trace[4].limbs.arm=[[0,0,0],[.5,0,0],[1,0,0]];
  const a=plan(s);
  assert.equal(a.alternatives[1].witness.why,'source-bend-ambiguous');
  assert.equal(a.alternatives[1].witness.sourceMs,400);
  const y=scene();y.limbs.arm.contacts[0].point=[2,3,1.7];
  y.limbs.arm.contacts[0].acquireMs=300;
  const b=plan(y);
  assert.equal(b.alternatives[1].witness.why,'transferred-bend-ambiguous');
  assert.ok(b.alternatives[1].witness.sourceMs<=300);
});

test('source contacts must lock at actual sample boundaries and include ramp witnesses',()=>{
  const s=scene();s.limbs.arm.contacts[0].fromMs=325;
  assert.throws(()=>plan(s),/use source rows/);
  s.limbs.arm.contacts[0].fromMs=200;
  assert.throws(()=>plan(s),/acquisition needs an interior/);
  s.limbs.arm.contacts[0].acquireMs=200;
  assert.doesNotThrow(()=>plan(s)); // deliberate cut permitted; still rate-screened
  assert.throws(()=>at(plan(scene()),225),/exact source row/);
});

test('the displayed pose and copied source data cannot change a selected draft',()=>{
  const s=scene(),p=plan(s),r=track(p,'arm',2,3);
  assert.equal(r.totalRows,11);
  assert.deepEqual(r.rows.map(x=>x.sourceMs),[200,300,400]);
  r.rows[1].tip[1]=80;s.limbs.arm.contacts[0].point[1]=80;
  p.picked='back';
  assert.equal(at(p,400).limbs.arm.tip[1],3.8);
  assert.throws(()=>track({...p},'arm'),/original successful/);
  assert.throws(()=>track(p,'arm',0,13),/count of 1/);
  let called=false;
  const z=scene();Object.defineProperty(z.trace[0],'pos',{get(){called=true;}});
  assert.throws(()=>plan(z),/plain values/);
  assert.equal(called,false);
});

test('a real disconnected MCP exports different target proportions and a held point without any game calls',async()=>{
  const key='auteur-limb-retarget-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?limb-retarget');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'limbRetarget.plan'});
    assert.match(h.content[0].text,/Preserve body-local bone directions/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {score:p,frame:limbRetarget.at(p,400),rail:limbRetarget.track(p,"arm",1,9)};');
    assert.equal(out.score.picked,'near');
    assert.equal(out.frame.limbs.arm.tip[1],3.8);
    assert.equal(out.rail.rows[1].weight,.5);
    assert.equal(out.rail.visualConfirmed,null);
  } finally { close(); }
});
