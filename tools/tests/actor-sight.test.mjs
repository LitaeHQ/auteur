import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
import {install as sight,sightBoxChord} from '../../mcp/lang/modules/actor_sight.mjs';
import {world} from './fixtures/actor-sight.mjs';
function make(){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,ensemble,sight])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const w=world(),a=globals.storyCasting.audition(w.guide),b=globals.storyCasting.audition(w.guest);
  return {P:globals.actorSight,scene:globals.ensembleCue.plan({guide:a,guest:b},w.scene),geometry:w.geometry,globals};
}
test('audits a full see–conceal–reacquire brief through independently staged actor poses',()=>{
  const {P,scene,geometry}=make(),x=P.audit(scene,geometry);
  assert.equal(x.state,'audited',JSON.stringify(x));
  assert.deepEqual(x.phases.map(p=>[p.id,p.condition,p.passed]),[['before','clear',true],['during','blocked',true],['after','clear',true]]);
  const a=P.frame(x,0),b=P.frame(x,5),c=P.frame(x,8);
  assert.deepEqual([a.attention,b.attention,c.attention],['available','hidden','available']);
  assert.equal(b.rays[0].facing,true);
  assert.equal(b.rays[0].blockers[0].id,'screen');
  assert.ok(b.rays[0].blockers[0].entry<.5&&b.rays[0].blockers[0].exit>.5);
  assert.equal(P.segment(x,{fromFrame:5}).geometric,'blocked');
  const h=P.handoff(x);assert.equal(h.ensembleSha256,scene.sha256);
  assert.deepEqual(h.coverage,{frames:12,linearChords:11,fromFrame:0,endFrame:12});
  const {sha256,...payload}=h;assert.equal(performanceDigest(payload),sha256);
});
test('refuses an alleged blackout when scenery does not hide the actor despite correct orientation',()=>{
  const {P,scene,geometry}=make();
  geometry.blockers.screen.track.forEach(w=>{w[1][1]+=2;});
  const p=P.audit(scene,geometry);
  assert.equal(p.state,'blocked');assert.deepEqual(p.phases.map(x=>x.passed),[true,false,true]);
  assert.equal(p.phases[1].witness.kind,'exact-frame');assert.equal(p.phases[1].witness.frame,4);
  assert.equal(P.frame(p,4).attention,'available');
  assert.throws(()=>P.handoff(p),/all requested/);
});
test('catches an opaque screen sweeping between two clear sampled eye poses and locates its analytic interval',()=>{
  const {P,scene,geometry}=make(),q={...geometry,range:[0,2],phases:[{id:'uninterrupted',state:'clear',fromFrame:0,endFrame:2,linear:false}],
    blockers:{screen:{...geometry.blockers.screen,track:[[0,[0,-1.3,1.4]],[1,[0,1.3,1.4]]]}}};
  const a=P.audit(scene,q);
  assert.equal(a.state,'audited');
  assert.equal(P.frame(a,0).geometric,'clear');assert.equal(P.frame(a,1).geometric,'clear');
  const b=P.audit(scene,{...q,phases:[{...q.phases[0],linear:true}]});
  assert.equal(b.state,'blocked');assert.equal(b.phases[0].witness.kind,'interior-linear-proxy');
  assert.ok(Math.abs(b.phases[0].witness.relativeTime-1.02/2.6)<1e-8);
  const s=P.segment(b,{fromFrame:0});
  assert.equal(s.geometric,'mixed');assert.deepEqual(s.parts.map(x=>x.state),['clear','blocked','clear']);
  assert.deepEqual(s.firstByState.blocked.blockers,['screen']);
  const mid=s.parts[1];
  assert.ok(Math.abs(mid.from-1.02/2.6)<1e-8);
  assert.ok(Math.abs(mid.through-1.58/2.6)<1e-8);
  assert.equal(mid.closedLo,true);assert.equal(mid.closedHi,true);
  assert.throws(()=>P.handoff(b),/all requested/);
});
test('separates turning away, body-part coverage, and hidden geometry',()=>{
  const {P,scene,geometry}=make(),spec={...geometry,range:[0,2],blockers:{},
    eyes:{main:{joint:'aim',forward:[-1,0,0]}},
    phases:[{id:'averted',state:'averted',fromFrame:0,endFrame:2}]};
  const p=P.audit(scene,spec);assert.equal(p.state,'audited');
  const v=P.frame(p,0);assert.equal(v.geometric,'clear');assert.equal(v.attention,'averted');assert.equal(v.rays[0].angleDeg,180);
  const q=P.audit(scene,{...geometry,range:[4,8],targets:{face:{joint:'aim'},high:{joint:'aim',offset:[0,0,1.9]}},
    minVisible:2,phases:[{id:'whole',state:'blocked',fromFrame:4,endFrame:8,linear:true}]});
  assert.equal(q.state,'audited');
  const w=P.frame(q,5);assert.deepEqual(w.landmarks.map(k=>[k.id,k.status]),[['face','blocked'],['high','clear']]);
  assert.equal(w.clearLandmarks,1);
});
test('keeps missing stage identity, eye anchor mistakes and unaudited receipts fail-closed',()=>{
  const {P,scene,geometry}=make(),p=P.audit(scene,{...geometry,phases:[]});
  assert.equal(p.state,'inspected');
  assert.throws(()=>P.handoff(p),/all requested/);
  assert.throws(()=>P.frame({...p},0),/original/);
  assert.throws(()=>P.audit({...scene},geometry),/original ensemble/);
  assert.throws(()=>P.audit(scene,{...geometry,eyes:{x:{joint:'not_witnessed'}}}),/eye joint/);
  assert.throws(()=>P.audit(scene,{...geometry,phases:[{id:'bad',state:'available',fromFrame:0,endFrame:2,linear:true}]}),/never interpolated gaze/);
});
test('analytic ray partition agrees with independent face-intersection oracle on held-out translating and crossing chords',()=>{
  let seed=80783;
  const draw=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  const mix=(A,B,f)=>A.map((v,i)=>v+(B[i]-v)*f);
  const boxs=(e,t,lo,hi)=>{
    const inside=x=>x.every((p,i)=>p>=lo[i]-1e-10&&p<=hi[i]+1e-10);
    if(inside(e)||inside(t))return true;
    for(let i=0;i<3;i++)if(Math.abs(t[i]-e[i])>1e-11){
      for(const q of [lo[i],hi[i]]){
        const u=(q-e[i])/(t[i]-e[i]);
        if(u>=0&&u<=1&&inside(mix(e,t,u)))return true;
      }
    }
    return false;
  };
  let hits=0,misses=0,interiorMisses=0;
  for(let n=0;n<107;n++){
    const random=()=>Array.from({length:3},()=>draw()*4-2);
    const e=random(),t=random(),a=random(),b=random(),lo=[-.8,-.4,-.54],hi=[.61,.63,.24];
    const chords=sightBoxChord(e,t,a,b,lo,hi);
    for(let j=0;j<=41;j++){
      const u=j/41,k=boxs(mix(e,a,u),mix(t,b,u),lo,hi);
      const measured=chords.some(p=>(u>p.from||u===p.from&&p.closedLo)&&(u<p.through||u===p.through&&p.closedHi));
      assert.equal(measured,k,JSON.stringify({n,u,e,t,a,b,chords}));if(k)hits++;else misses++;
      if(j&&j<41&&k&&!boxs(e,t,lo,hi)&&!boxs(a,b,lo,hi))interiorMisses++;
    }
  }
  assert.ok(hits>300&&misses>300&&interiorMisses>20);
});
test('public MCP distinguishes the full reveal/reacquisition from a between-frame concealment miss',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-actor-sight-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-actor-sight-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?actor-sight');
  try{
    const h=await call('help',{goal:'actorSight.audit'});assert.match(h.content.map(x=>x.text??'').join('\n'),/actorSight\.audit/);
    const w=world(),q={...w.geometry,range:[0,2],phases:[{id:'uninterrupted',state:'clear',fromFrame:0,endFrame:2,linear:true}],
      blockers:{screen:{...w.geometry.blockers.screen,track:[[0,[0,-1.3,1.4]],[1,[0,1.3,1.4]]]}}};
    const code='const a=storyCasting.audition('+JSON.stringify(w.guide)+'),b=storyCasting.audition('+JSON.stringify(w.guest)+'); const s=ensembleCue.plan({guide:a,guest:b},'+JSON.stringify(w.scene)+'); const p=actorSight.audit(s,'+JSON.stringify(w.geometry)+'),n=actorSight.audit(s,'+JSON.stringify(q)+'); const h=actorSight.handoff(p); return {state:h.state,phases:h.phases.map(x=>x.condition),hidden:actorSight.frame(p,5).attention,negative:n.state,sampled:actorSight.frame(n,0).geometric,chord:actorSight.segment(n,{fromFrame:0}).geometric,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"negative":\s*"blocked"/);
    assert.match(s,/"hidden":\s*"hidden"/);assert.match(s,/"sampled":\s*"clear"/);assert.match(s,/"chord":\s*"mixed"/);
  }finally{close();}
});
