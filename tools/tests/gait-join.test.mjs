import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/gait_join.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {gaitJoin:{plan,at}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const X=([t,[x,y,z],yaw])=>[t,[3-y,2+x,z],yaw+90];
function scene(){
  const pivot=(t,x,z=1)=>[t,[x,.14,z],0];
  const before={durationMs:1200,body:[pivot(0,-.45),pivot(1200,.22)],
    left:{keys:[[0,[0,0,0],0],[1200,[0,0,0],0]],holds:[[0,1200]]},
    right:{keys:[[0,[-.45,.3,.06],0],[1200,[.4,.3,.08],0]],holds:[]}};
  const after={durationMs:1100,body:[pivot(0,-.16),pivot(1100,.4)].map(X),
    left:{keys:[[0,[0,0,0],0],[1100,[0,0,0],0]].map(X),holds:[[0,1100]]},
    right:{keys:[[0,[-.1,.3,.16],0],[1100,[.48,.3,0],0]].map(X),holds:[]}};
  return {before,after,joins:[{id:'settle',outMs:600,inMs:150,blendMs:450}]};
}
function doubled(){
  const s=scene();
  s.before.right={keys:[[0,[-.5,.3,.15],0],[800,[.28,.3,0],0],[1200,[.28,.3,0],0]],holds:[[800,1200]]};
  s.after.right={keys:[[0,[-.08,.3,.1],0],[350,[.28,.3,0],0],[1100,[.28,.3,0],0]].map(X),holds:[[350,1100]]};
  return s;
}

test('align a rotated phrase using the sole and keep the common planted foot while blending the swing',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');
  assert.equal(p.durationMs,1550);
  assert.deepEqual(p.overlap,[600,1050]);
  assert.equal(p.registration.anchor,'left');
  near(p.registration.yawDeg,-90);
  assert.deepEqual(p.support,[{fromMs:0,toMs:450,feet:['left']}]);
  for(let t=600;t<=1050;t+=5) {
    const a=at(p,t);
    assert.ok(a.feet.left.planted);
    a.feet.left.pos.forEach(v=>near(v,0));
    assert.equal(a.feet.right.planted,false);
  }
  assert.equal(at(p,30).mode,'outgoing');
  assert.equal(at(p,825).mode,'blend');
  assert.equal(at(p,1050).mode,'incoming');
  assert.equal(p.runtimeContact,null);
  assert.equal(p.visualConfirmed,null);
});

test('both feet must agree through double support instead of stretching one of the source plants',()=>{
  const s=doubled(),p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.support,[{fromMs:0,toMs:200,feet:['left']},{fromMs:200,toMs:450,feet:['left','right']}]);
  const a=at(p,950);
  near(a.feet.right.pos[0],.28);
  assert.equal(a.feet.right.planted,true);
  s.after.right.keys[1][1][1]+=.08;s.after.right.keys[2][1][1]+=.08;
  const r=plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.alternatives[0].why,'planted-sole-disagrees');
  assert.equal(r.alternatives[0].foot,'right');
});

test('mismatched support timing and a common flight interval are different failures',()=>{
  const s=doubled();
  s.after.right.holds=[[352,1100]];
  const p=plan(s);
  assert.equal(p.alternatives[0].why,'different-support-phase');
  assert.deepEqual(p.alternatives[0].intervalMs,[200,202]);
  const q=scene();
  q.before.left.holds=[[0,800],[900,1200]];
  q.after.left.holds=[[0,350],[450,1100]];
  const r=plan(q);
  assert.equal(r.state,'blocked');
  assert.equal(r.alternatives[0].why,'unsupported-overlap');
  assert.deepEqual(r.alternatives[0].intervalMs,[200,300]);
});

test('same endpoints still expose excessive swing speed inside the smooth overlap',()=>{
  const s=scene();s.maxFootSpeedMps=2;
  s.before.right.keys=[[0,[0,.3,.12],0],[1200,[0,.3,.12],0]];
  s.after.right.keys=[[0,[.5,.3,.12],0],[1100,[.5,.3,.12],0]].map(X);
  const a=plan(s),w=a.alternatives[0];
  assert.equal(a.state,'blocked');
  assert.equal(w.why,'blend-speed');assert.equal(w.part,'right');
  assert.equal(w.atMs,225);
  near(w.actualMps,1.875*.5/.45);
  s.maxFootSpeedMps=2.1;
  assert.equal(plan(s).state,'planned');
});

test('resolving the support foot does not silently permit mismatched body facing',()=>{
  const s=scene();
  s.after.body.forEach(k=>k[2]+=90);
  const r=plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.alternatives[0].why,'root-disagreement');
  near(r.alternatives[0].deltaYawDeg,90);
  s.maxRootYawDeltaDeg=95;
  assert.equal(plan(s).state,'planned');
});

test('repeat with a compatible source join after an unavailable or contradicted candidate',()=>{
  const s=scene();
  s.before.left.holds=[[500,1200]];
  s.joins.unshift({id:'too-early',outMs:250,inMs:0,blendMs:400});
  const p=plan(s);
  assert.equal(p.picked,'settle');
  assert.equal(p.alternatives[0].why,'no-common-anchor-sole');
});

test('a moving declared static foot or an ambiguous unwrapped double-support branch cannot pass',()=>{
  const s=scene();s.before.left.keys.splice(1,0,[600,[.02,0,0],0]);
  assert.throws(()=>plan(s),/planted trajectory moves/);
  const a=doubled();
  for(const key of a.after.right.keys)key[2]+=360;
  const p=plan(a);
  assert.equal(p.alternatives[0].why,'planted-sole-disagrees');
  near(p.alternatives[0].deltaYawDeg,360);
});

test('copied reports and display edits cannot falsify the original registration',()=>{
  const s=scene(),p=plan(s),a=at(p,825);
  p.registration.translation[0]=42;p.alternatives[0].registration.translation[0]=42;
  p.support[0].feet.push('other');s.before.left.keys[0][1][0]=42;
  assert.deepEqual(at(p,825),a);
  assert.throws(()=>at({...p},825),/original successful/);
  let ran=false;
  const z=scene();Object.defineProperty(z.before.left,'holds',{get(){ran=true;}});
  assert.throws(()=>plan(z),/plain values/);
  assert.equal(ran,false);
});

test('real disconnected MCP splices an independently registered gait and reports zero addon calls',async()=>{
  const key='auteur-gait-join-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?gait-join');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'gaitJoin.plan'});
    assert.match(h.content[0].text,/shared planted foot/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {score:p,inside:gaitJoin.at(p,825)};');
    assert.equal(out.score.state,'planned');
    assert.equal(out.inside.feet.left.planted,true);
    assert.deepEqual(out.inside.feet.left.pos,[0,0,0]);
    assert.equal(out.inside.worldBalance,null);
  } finally { close(); }
});
