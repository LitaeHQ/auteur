import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/foam_pass.mjs';
const a=install({GtaError:Error}).globals.foamPass;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  return {durationS:1.6,sender:[[0,[0,0,1.2]],[1.6,[.16,0,1.2]]],
    receiver:[[0,[.65,.12,1.18]],[1.6,[.97,.12,1.18]]],releasesS:[.32,.42],catchS:[.8,1.1],
    preferCatchS:.937,flightS:[.32,.65]};
}
function still(){
  return {durationS:1.5,sender:[[0,[0,0,1.2]],[1.5,[0,0,1.2]]],receiver:[[0,[.8,0,1.2]],[1.5,[.8,0,1.2]]],
    releasesS:[.3],catchS:[.68,.99],preferCatchS:.84,flightS:[.3,.75],limits:{maxReceiveRelativeMps:3.6,maxSendRelativeMps:4.1}};
}
test('finds and verifies a fractional non-grid arrival with a moving receiving hand',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');near(p.catchS,.937);assert.equal(p.preferredArrivalDistanceProven,true);
  const x=a.at(p,p.catchS);assert.deepEqual(x.centre,x.receiver);near(x.centre[0],.65+.2*.937);
  assert.equal(x.runtimeContact,null);assert.equal(x.worldClearance,null);
  assert.ok(p.windows.some(w=>w.catchS[0]<p.catchS&&w.catchS[1]>p.catchS));
  const launch=a.at(p,p.releaseS),middle=a.at(p,(p.releaseS+p.catchS)/2);
  assert.ok(middle.centre[2]>launch.centre[2]);near(launch.centre[0],.1*p.releaseS);
});

test('matches relative receiving speed, which differs from absolute centre speed',()=>{
  const s=still(),t=.85;
  s.catchS=[t,t];s.preferCatchS=t;s.flightS=[.55,.55];s.limits.maxReceiveRelativeMps=2.7;
  s.receiver=[[0,[.48,0,1.2]],[1.5,[1.68,0,1.2]]];
  const p=a.plan(s);assert.equal(p.state,'planned');
  assert.ok(Math.hypot(...a.at(p,t).velocityMps)>2.7);
  const x=a.at(p,t).receiver;
  s.receiver=[[0,x],[1.5,x]];
  const q=a.plan(s);assert.equal(q.state,'blocked');assert.equal(q.reason,'no-kinematic-reception-window');
});

test('obstructed preferred arc selects a different timing with whole sphere clearance',()=>{
  const s=still();s.boxes={board:{min:[.31,-.18,1.44],max:[.49,.18,1.52]}};
  const p=a.plan(s);assert.equal(p.state,'planned');
  assert.ok(Math.abs(p.catchS-s.preferCatchS)>.025);assert.equal(p.preferredArrivalDistanceProven,false);
  assert.equal(p.reasons[0].reason,'arc-approaches-box');assert.equal(p.reasons[0].box,'board');
  for(let i=0;i<41;i++){
    const x=a.at(p,p.releaseS+(p.catchS-p.releaseS)*i/40).centre,b=s.boxes.board;
    const dist=Math.hypot(...x.map((v,i)=>Math.max(0,b.min[i]-v,v-b.max[i])));
    assert.ok(dist>=.09-1e-7);
  }
});

test('never proves every arrival obstructed from sampled candidate times',()=>{
  const s=still();s.boxes={wall:{min:[.35,-1,0],max:[.45,1,3]}};s.budget=25;
  const p=a.plan(s);assert.equal(p.state,'inconclusive');
  assert.equal(p.reason,'no-certified-clear-arc-in-tested-windows');assert.equal(p.search.arcsTested,25);
  assert.ok(p.search.kinematicWindows>0);assert.ok(p.search.obstructedArcs>0);
});

test('limits absolute arrival speed as well as release when a virtual receive point is lower',()=>{
  const s=still();
  s.receiver=[[0,[.50,0,.25]],[1.5,[.50,0,.25]]];s.catchS=[.8,.8];s.preferCatchS=.8;
  s.flightS=[.5,.5];s.limits.maxReceiveRelativeMps=4.2;s.limits.maxSpeedMps=3.5;
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'no-kinematic-reception-window');
});

test('treats a receiving-velocity kink as ambiguous instead of silently choosing a side',()=>{
  const s=still();s.catchS=[.84,.84];s.preferCatchS=.84;
  s.receiver=[[0,[.65,0,1.2]],[.84,[.8,0,1.2]],[1.5,[.8,0,1.2]]];
  assert.equal(a.plan(s).state,'blocked');
  s.catchS=[.84,.87];s.preferCatchS=.85;
  const p=a.plan(s);assert.equal(p.state,'planned');near(p.catchS,.85);
});

test('uses the declared one-sided sender velocity at the release key',()=>{
  const s=still();s.catchS=[.85,.85];s.preferCatchS=.85;
  s.sender=[[0,[0,0,1.2]],[.3,[0,0,1.2]],[1.5,[.78,0,1.2]]];
  s.limits.maxSendRelativeMps=2.45;
  assert.equal(a.plan(s).state,'blocked');
  s.releaseSide='after';
  const p=a.plan(s);assert.equal(p.state,'planned');assert.ok(p.relativeSendMps<2.45);
});

test('refuses missing/forged motion and authored limits outside the lightweight toy model',()=>{
  const p=a.plan(spec());assert.throws(()=>a.at({...p},.6),/original successful/);
  const s=spec();s.limits={maxSpeedMps:8};assert.throws(()=>a.plan(s),/model prop speed/);
  const q=spec();q.receiver[1][1][0]=null;assert.throws(()=>a.plan(q),/receiver point/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP help and disconnected plan/scrub exercise a moving receive point without game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-foam-pass-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-foam-pass-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?foam-pass');
  try{
    const help=await call('help',{goal:'foamPass.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/foamPass\.plan/);
    const code='const p=foamPass.plan('+JSON.stringify(spec())+'); return {p,at:foamPass.at(p,p.catchS)};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"catchS":\s*0\.937/);
    assert.match(s,/"runtimeContact":\s*null/);
  }finally{close();}
});
