import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/platform_ride.mjs';
const a=install({GtaError:Error}).globals.platformRide;

const spec=()=>({durationS:6,boardS:.8,exitS:.8,minRideS:1.2,departuresS:[0,1.5],leavesS:[3,4],joinReachM:1.2,
  stage:{from:[0,0,0],to:[2.5,0,0]},platform:{start:[-2,0,0],velocityMps:[1,0],yawDeg:0,spinDegPerS:18,halfM:[.8,.7],markM:[0,.2]}});
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function stationary(){
  return {durationS:4,boardS:1,exitS:1,minRideS:.5,departuresS:[0],leavesS:[2],
    stage:{from:[0,0,0],to:[2,0,0]},platform:{start:[1,0,0],velocityMps:[0,0],halfM:[.8,.8],markM:[0,0]}};
}
function sample(p,t){const {position,yawDeg,platform}=a.at(p,t);return {atS:t,position,yawDeg,platform};}

test('selects supplied docks and rides an actual turning, translating offset before dismount',()=>{
  const p=a.plan(spec());assert.equal(p.state,'planned');const {boardGapM,exitGapM,...schedule}=p.schedule;
  assert.deepEqual(schedule,{boardStartS:1.5,rideStartS:2.3,dismountStartS:4,endWaitStartS:4.8,durationS:6});
  const boardAngle=2.3*18*Math.PI/180, leaveAngle=4*18*Math.PI/180;
  near(boardGapM,Math.hypot(.3-.2*Math.sin(boardAngle),.2*Math.cos(boardAngle)));
  near(exitGapM,Math.hypot(.5+.2*Math.sin(leaveAngle),.2*Math.cos(leaveAngle)));
  assert.equal(p.search.certifiedRejects,3);
  const x=a.at(p,3), theta=54*Math.PI/180;
  near(x.position[0],1-.2*Math.sin(theta));near(x.position[1],.2*Math.cos(theta));near(x.yawDeg,54);
  assert.deepEqual(x.markLock.deckXY,[0,.2]);assert.equal(x.markLock.physicalSupport,null);
  assert.equal(a.at(p,4).phase,'dismount');assert.equal(a.at(p,6).phase,'endWait');
  assert.equal(x.executed,false);assert.equal(x.worldClearance,null);
});

test('both transfer joins match deck mark velocity and yaw rate without a step in the root',()=>{
  const s=spec();s.platform.markYawDeg=170;s.stage.fromYawDeg=-160;s.stage.toYawDeg=-125;
  const p=a.plan(s);assert.equal(p.state,'planned');
  for(const t of [2.3,4]) {
    const l=a.at(p,t-1e-5),r=a.at(p,t+1e-5);
    l.velocityMps.forEach((v,i)=>near(v,r.velocityMps[i],.001));
    near(l.yawRateDegPerS,r.yawRateDegPerS,.001);
    for(let i=0;i<3;i++)near(l.position[i],r.position[i],.001);
  }
  assert.equal(a.at(p,2.1).markLock,null);
  assert.equal(a.at(p,2.3).phase,'ride');
});

test('checks deck-local footprint even when the actor can reach the mark',()=>{
  const s=stationary();s.platform.markM=[.59,0];
  const p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'deck-mark-footprint-exceeds-deck');
});

test('root speed and yaw rate violations between endpoints identify their authored phase',()=>{
  let s=stationary();s.performer={maxSpeedMps:1.5};
  let p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'root-speed');
  near(p.reasons[0].atS,.5);
  s=stationary();s.stage.fromYawDeg=110;s.performer={maxTurnDegPerS:30};
  p=a.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'yaw-rate');
});

test('detects an interior clearance loss by a rotating off-centre rider',()=>{
  const s=stationary();
  s.platform.markM=[.45,0];s.platform.spinDegPerS=75;s.platform.halfM=[1,1];
  s.performer={radiusM:.07,gapM:.01,maxTurnDegPerS:540};s.joinReachM=2;
  s.columns={middle:{min:[.815,.4],max:[.842,.44]}};
  const p=a.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.reasons[0].reason,'column-intersection');
  assert.equal(p.reasons[0].column,'middle');assert.equal(p.reasons[0].phase,'ride');
  assert.ok(p.reasons[0].atS>1&&p.reasons[0].atS<2);
});

test('uncertifiable near-tangency is not silently made clear or impossible',()=>{
  const s=stationary();s.performer={radiusM:.24,gapM:0};
  s.columns={grazing:{min:[.4,.24],max:[.6,.25]}};
  const p=a.plan(s);assert.equal(p.state,'inconclusive');assert.equal(p.reasons[0].reason,'near-limit-between-samples');
});

test('audits both moving deck and relative lock; proof remains supplied and sampled only',()=>{
  const p=a.plan(spec()), rows=Array.from({length:31},(_,i)=>sample(p,i/5));
  const ok=a.compare(p,{samples:rows});
  assert.equal(ok.state,'sampled-model-match');assert.equal(ok.gameContact,null);assert.equal(ok.continuousObservation,null);
  assert.equal(ok.source,'supplied-unverified-samples');assert.ok(ok.maxErrors.lockedRelativeM<1e-6);
  const bad=structuredClone(rows);bad[15].platform.yawDeg+=26;
  const fail=a.compare(p,{samples:bad});assert.equal(fail.state,'mismatch');
  assert.ok(fail.failures[0].wrong.includes('lockedRelativeYawDeg'));assert.ok(fail.failures[0].wrong.includes('deckYawDeg'));
  const sparse=a.compare(p,{samples:[sample(p,0),sample(p,3),sample(p,6)]});
  assert.equal(sparse.state,'inconclusive');assert.ok(sparse.missing.includes('board-interior'));
  assert.ok(sparse.missing.includes('sampling-gap'));
});

test('rejects fake plan, unsupported levels, non-monotone readback, sparse keys, getters and proxies',()=>{
  const p=a.plan(spec());
  assert.throws(()=>a.at({...p},3),/original successful/);
  const diff=spec();diff.stage.to[2]=.04;
  assert.throws(()=>a.plan(diff),/same supplied level/);
  assert.throws(()=>a.compare(p,{samples:[sample(p,3),sample(p,2)]}),/strictly increasing/);
  const hole=spec();hole.departuresS=Array(2);hole.departuresS[1]=0;
  assert.throws(()=>a.plan(hole),/dense bounded array/);
  const getter=spec();Object.defineProperty(getter,'stage',{get:()=>{throw new Error('must not run');}});
  assert.throws(()=>a.plan(getter),/invalid field/);
  assert.throws(()=>a.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/plain data/);
});

test('published MCP help and invocation run the transfer and comparisons with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-platform-pipe-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-platform-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?platform-ride');
  try{
    const help=await call('help',{goal:'platformRide.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/platformRide\.plan/);
    const code='const p=platformRide.plan('+JSON.stringify(spec())+'); const atS=[0,3,6]; return {p,rider:platformRide.at(p,3),audit:platformRide.compare(p,{samples:atS.map(t=>{const s=platformRide.at(p,t);return {atS:t,position:s.position,yawDeg:s.yawDeg,platform:s.platform}})})};';
    const result=await call('run',{code});
    assert.equal(result._meta.requests,0);
    const out=result.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(out,/truncated/i);
    assert.match(out,/"state":\s*"planned"/);assert.match(out,/"phase":\s*"ride"/);assert.match(out,/"state":\s*"inconclusive"/);
  }finally{close();}
});
