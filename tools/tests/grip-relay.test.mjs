import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/grip_relay.mjs';

const {gripRelay:{plan,at,audit}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}})).globals;
function role(id,x) {
  return {id,body:[[0,[x,-.4,1]],[3000,[x,-.4,1]]],
    hands:{right:{offset:[0,0,0],pole:[0,0,-1],lengthsM:[.46,.45]}},
    choices:[['right','west'],['right','east']]};
}
function scene() {
  return {prop:{keys:[[0,[-1,0,1]],[3000,[1,0,1]]],grips:{west:[-.12,0,0],east:[.12,0,0]}},
    cast:[role('first',-1),role('middle',0),role('last',1)],
    transfers:[{receiveMs:[500,900],overlapMs:200},{receiveMs:[1900,2300],overlapMs:200}]};
}
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function frames() {
  // Synthetic witnesses independent of the returned score. Active hands
  // follow their authored grip; adjacent free hands pull back along Y.
  return Array.from({length:31},(_,i)=>{
    const x=i/15-1;
    return {atMs:i*100,prop:[x,0,1],tips:{
      first:{right:[x-.12,i<=9?0:-.3,1]},
      middle:{right:[x+.12,i>=7&&i<=23?0:-.3,1]},
      last:{right:[x-.12,i>=21?0:-.3,1]},
    }};
  });
}

test('rolling handoffs cover the whole track, with two distinct grips through both closed overlaps',()=>{
  const p=plan(scene());
  assert.equal(p.state,'planned');
  assert.equal(p.cost.timingErrorMs,0);
  assert.equal(p.cost.choicePenalty,1);
  assert.deepEqual(p.holds.map(h=>[h.role,h.grip,h.fromMs,h.toMs]),
    [['first','west',0,900],['middle','east',700,2300],['last','west',2100,3000]]);
  for(const ms of [0,699,700,765,900,901,2100,2300,2301,3000]){
    const f=at(p,ms);
    near(f.prop[0],ms/1500-1);
    assert.equal(f.contacts.length,ms>=700&&ms<=900||ms>=2100&&ms<=2300?2:1);
    for(const c of f.contacts) {
      near(distance(c.root,c.joint),.46);
      near(distance(c.joint,c.tip),.45);
      near(c.tip[0]-f.prop[0],c.grip==='east'?.12:-.12);
    }
    assert.equal(f.runtimeContact,null);
    assert.equal(f.executed,false);
  }
  assert.equal(p.visualConfirmed,null);
});

test('the first handoff backs out of a locally cheaper hold that would prevent the final exchange',()=>{
  const s=scene();
  s.cast[2].choices=[['right','east']];
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(p.holds.map(h=>h.grip),['east','west','east']);
  s.cast[0].choices=[['right','west']];
  const b=plan(s);
  assert.equal(b.state,'blocked');
  assert.equal(b.frontier.role,'last');
  assert.ok(b.frontier.counts.gripsTooClose>0);
  assert.equal(b.holds,undefined);
  assert.throws(()=>at(b,0),/original successful/);
});

test('a late first pass needs retiming for the middle actor to have an independent hold',()=>{
  const s=scene();
  s.transfers[0].preferMs=900;
  s.transfers[1].preferMs=1900;
  for(const a of s.cast)a.hands.right.lengthsM=[.55,.55];
  s.soloMs=850;
  const p=plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.cost.timingErrorMs,50);
  assert.equal(p.transfers[1].receiveMs-p.transfers[0].releaseMs,850);
  s.soloMs=1400;
  s.transfers[0].receiveMs=[500,900];
  const b=plan(s);
  // Even the first solo hold is too short.
  assert.equal(b.state,'blocked');
  assert.equal(b.frontier.role,'first');
  assert.ok(b.frontier.counts.soloTooShort);
});

test('the same performer cannot switch hands mid-carry; first infeasible prefix reports a geometric witness',()=>{
  const s=scene();
  s.cast[1].hands.left={...s.cast[1].hands.right,offset:[0,-4,0]};
  s.cast[1].choices=[['left','west'],['right','east']];
  const p=plan(s);
  assert.equal(p.holds[1].hand,'right');
  s.cast[1].hands.right.offset=[0,-4,0];
  const b=plan(s);
  assert.equal(b.state,'blocked');
  assert.equal(b.frontier.role,'middle');
  assert.ok(b.frontier.examples.overreach.actual>b.frontier.examples.overreach.bound);
});

test('between feasible endpoint poses the arm may overfold, including at a clipped boundary segment',()=>{
  const s=scene();
  s.prop.keys=[[0,[-.5,0,1]],[500,[.5,0,1]],[3000,[1,0,1]]];
  s.cast[0].body=[[0,[0,0,1]],[3000,[0,0,1]]];
  const p=plan(s);
  assert.equal(p.state,'blocked');
  const witness=p.frontier.examples['too-folded'];
  assert.equal(p.frontier.role,'first');
  assert.ok(witness.atMs>0&&witness.atMs<500);
  near(witness.actual,0);
});

test('a mid-take body knot and an off-grid last receive choice are both respected',()=>{
  const s=scene();
  s.stepMs=150;
  s.transfers[0].preferMs=900;
  let p=plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.transfers[0].receiveMs,900);
  s.cast[1].body.splice(1,0,[1500,[0,-2,1]]);
  p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.frontier.role,'middle');
  near(p.frontier.examples.overreach.atMs,1500);
});

test('authority comes from the original fitted model, not an edited plan, borrowed receipt or input',()=>{
  const s=scene(),p=plan(s);
  p.holds.length=0;
  p.transfers[0].receiveMs=0;
  s.prop.keys[0][1][0]=42;
  s.prop.grips.west[0]=10;
  const q=at(p,700);
  near(q.prop[0],700/1500-1);
  assert.equal(q.contacts.length,2);
  near(q.contacts[0].tip[0]-q.prop[0],-.12);
  q.contacts[0].tip[0]=22;
  near(at(p,700).contacts[0].tip[0],700/1500-1-.12);
  assert.equal(audit(p,frames()).state,'sampled');
  assert.throws(()=>audit({...p},[]),/original successful/);
  assert.throws(()=>at(p,3001),/within the shot/);
});

test('a supplied complete trace supports sampled geometry only; boundaries cannot substitute for a missing shared hold',()=>{
  const p=plan(scene()),rows=frames(),r=audit(p,rows);
  assert.equal(r.state,'sampled');
  assert.equal(r.runtimeContact,null);
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.phases.length,5);
  assert.equal(r.phases[1].samples,1);
  assert.equal(audit(p,rows.filter(x=>x.atMs!==800),{maxGapMs:500}).state,'inconclusive');
  assert.equal(audit(p,rows,{maxGapMs:99}).state,'inconclusive');
  assert.equal(audit(p,[]).state,'inconclusive');
  delete rows[8].tips.first;
  assert.equal(audit(p,rows).missingRows,1);
  assert.equal(audit(p,rows).state,'inconclusive');
});

test('audit separates the prop being off its path, the hand missing its grip, and a previous hand not clearing',()=>{
  const p=plan(scene()),rows=frames();
  rows[12].tips.first.right[1]=0;
  const stuck=audit(p,rows);
  assert.equal(stuck.firstMismatch.test,'not-clear-of-grip');
  assert.equal(stuck.firstMismatch.actor,'first');
  rows[8].tips.middle.right[0]+=.05;
  delete rows[4].prop;
  const slip=audit(p,rows);
  assert.equal(slip.state,'contradicted');
  assert.equal(slip.firstMismatch.test,'grip-offset');
  near(slip.firstMismatch.actualM,.05);
  rows[2].prop[0]+=.07;
  rows[2].tips.first.right[0]+=.07;
  assert.equal(audit(p,rows).firstMismatch.test,'prop-track');
  const v=frames();
  v[8].prop[0]+=.035;
  v[8].tips.middle.right[0]-=.03;
  const relative=audit(p,v);
  assert.equal(relative.firstMismatch.test,'grip-offset');
  near(relative.firstMismatch.actualM,.065);
});

test('validation rejects malformed clocks, singular payloads and ambiguous identities without invoking callbacks',()=>{
  const s=scene();
  let called=false;
  Object.defineProperty(s.cast[0],'hands',{get(){called=true;}});
  assert.throws(()=>plan(s),/plain values/);
  const x=scene();
  x.cast[1]=new Proxy(x.cast[1],{ownKeys(){called=true;}});
  assert.throws(()=>plan(x),/plain data/);
  assert.equal(called,false);
  const duplicate=scene();duplicate.cast[1].id='FIRST';
  assert.throws(()=>plan(duplicate),/distinct/);
  const invalid=scene();invalid.cast[0].choices=[['left','north']];
  assert.throws(()=>plan(invalid),/declared hand/);
  const dense=scene();dense.stepMs=25;
  assert.throws(()=>plan(dense),/16 choices/);
  const p=plan(scene());
  assert.throws(()=>audit(p,frames().reverse()),/ordered/);
  assert.throws(()=>audit(p,frames(),{clearM:.01}),/clearM/);
  assert.throws(()=>audit(p,[{atMs:10,tips:{first:{left:[0,1,2]}}}]),/selected actor/);
});

test('a six-actor moving line alternates grips without a three-way hold, even when the last hand is forced',()=>{
  const cast=Array.from({length:6},(_,i)=>{
    const a=role('cast'+i,0);
    a.body=[[0,[-1,-.4,1]],[3000,[1,-.4,1]]];
    return a;
  });
  cast[5].choices=[['right','west']];
  const s={prop:scene().prop,cast,transfers:[400,900,1400,1900,2400].map(t=>({receiveMs:[t-100,t+100],overlapMs:200}))};
  const p=plan(s);
  assert.deepEqual(p.holds.map(x=>x.grip),['east','west','east','west','east','west']);
  for(let t=0;t<=3000;t+=25)assert.ok([1,2].includes(at(p,t).contacts.length));
  s.prop.grips.east=[-.12,.04,0];
  const q=plan(s);
  assert.equal(q.state,'blocked');
  assert.equal(q.frontier.role,'cast1');
  assert.ok(q.frontier.counts.gripsTooClose>0);
});

test('timing and choice objective agrees with exhaustive enumeration of fixed schedules',()=>{
  const s=scene();
  s.transfers[0]={receiveMs:[500,900],preferMs:890,overlapMs:200};
  s.transfers[1]={receiveMs:[1900,2300],preferMs:1900,overlapMs:200};
  s.stepMs=200;
  s.soloMs=550;
  const p=plan(s),feasible=[];
  for(const first of [500,700,900])for(const second of [1900,2100,2300])for(let mask=0;mask<8;mask++){
    const fixed=structuredClone(s);
    fixed.transfers=[first,second].map(t=>({receiveMs:[t,t],overlapMs:200}));
    const choices=fixed.cast.map((a,i)=>(mask>>i)&1);
    fixed.cast.forEach((a,i)=>a.choices=[a.choices[choices[i]]]);
    const q=plan(fixed);
    if(q.state==='planned')feasible.push([Math.abs(first-890)+Math.abs(second-1900),
      choices.reduce((x,y)=>x+y),q.cost.minReachMarginM]);
  }
  assert.ok(feasible.length>1);
  feasible.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||b[2]-a[2]);
  assert.deepEqual([p.cost.timingErrorMs,p.cost.choicePenalty,p.cost.minReachMarginM],feasible[0]);
});

test('disconnected MCP discovers the relay, returns an uncut plan and models a release without a game request',async()=>{
  const key='auteur-relay-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?grip-relay');
  try {
    const h=await call('help',{goal:'gripRelay.plan'});
    assert.match(h.content[0].text,/Choreograph passing one moving prop/);
    const code=api[0].example.replace('return p','')+
      '\nconst a=gripRelay.audit(p,'+JSON.stringify(frames())+');'+
      '\nreturn {p,atPass:gripRelay.at(p,800),after:gripRelay.at(p,901),a};';
    const result=await call('run',{code});
    const text=result.content[0].text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const out=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(out.p.state,'planned');
    assert.equal(out.atPass.contacts.length,2);
    assert.equal(out.after.contacts.length,1);
    assert.equal(out.a.state,'sampled');
    assert.equal(out.a.runtimeContact,null);
  } finally { close(); }
});
