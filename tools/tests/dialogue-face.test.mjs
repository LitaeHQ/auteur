import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
import {install as mouth} from '../../mcp/lang/modules/mouth_score.mjs';
import {install as face} from '../../mcp/lang/modules/face_rig.mjs';
import {install as dialogue,maxMouthDeviation} from '../../mcp/lang/modules/dialogue_face.mjs';
import {conversation} from './fixtures/dialogue-face.mjs';
function make(edit){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,ensemble,mouth,face,dialogue])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const w=conversation();if(edit)edit(w);
  const guide=globals.storyCasting.audition(w.guide),guest=globals.storyCasting.audition(w.guest),
    scene=globals.ensembleCue.plan({guide,guest},w.scene),audio=globals.mouthScore.plan(w.voice);
  assert.equal(scene.state,'staged');assert.equal(audio.state,'planned',JSON.stringify(audio));
  return {P:globals.dialogueFace,scene,audio,w,globals};
}
test('fits a speech closure between fractional editorial frames while retaining an independent silent listener reaction',()=>{
  const {P,scene,audio,w}=make(),x=P.plan(audio,scene,w.face);
  assert.equal(x.state,'authored',JSON.stringify(x));
  const lead=x.actors.find(x=>x.actor==='guide'),guest=x.actors.find(x=>x.actor==='guest');
  assert.equal(lead.state,'verified');assert.ok(lead.trials.length>1);
  assert.equal(lead.trials[0].worst.kind,'continuous-mouth-tracking');
  assert.ok(lead.continuousMaxErrorsMm.gap<.78);
  assert.equal(guest.state,'verified');assert.equal(guest.mouthCurveSha256,null);
  assert.deepEqual(lead.closures,[{cue:'sealed',fromSample:5470,throughSample:5690,feature:'gap',bandMm:[-.025,.05]}]);
  const first=P.frame(x,{actor:'guide',frame:105}),next=P.frame(x,{actor:'guide',frame:106});
  assert.equal(first.audio.sampleNumerator/first.audio.sampleDenominator,5005);
  assert.equal(next.audio.sampleNumerator/next.audio.sampleDenominator,6006);
  assert.notEqual(first.mouthCue,'sealed');assert.notEqual(next.mouthCue,'sealed');
  const f=P.sample(x,{actor:'guide',sample:5573});
  assert.equal(f.mouthCue,'sealed');assert.ok(f.featuresMm.gap>=-.025&&f.featuresMm.gap<=.05);
  const l=P.sample(x,{actor:'guest',sample:5573});
  assert.equal(l.mouthCue,null);assert.ok(l.featuresMm.gap>=.13&&l.featuresMm.gap<=.2);
  assert.ok(l.featuresMm.brow>=1.1-1e-6&&l.featuresMm.brow<=1.3);assert.ok(l.active.includes('listening'));
  assert.ok(lead.protectedBands.find(x=>x.kind==='closure').maxMm<=.05);
  assert.equal(x.liveEvidence,null);
});
test('retains a failed motion fit even when closed sample holds and both neighboring editorial frames could be read',()=>{
  const {P,scene,audio,w}=make();w.face.extraFitKeys=0;
  const p=P.plan(audio,scene,w.face);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'continuous-mouth-fit-budget-exhausted');
  const r=p.actors.find(x=>x.actor==='guide');
  assert.ok(r.trials[0].worst.errorMm>r.trials[0].worst.toleranceMm);
  assert.equal(P.sample(p,{actor:'guide',sample:5573}).state,'failed-fit');
  assert.throws(()=>P.handoff(p,{actor:'guest'}),/every actor facial/);
});
test('rejects silence–reaction contradiction or insufficient speaker rig despite a valid authored mouth plan',()=>{
  const {P,scene,audio,w}=make(),a=structuredClone(w.face);
  a.roles.guest.protected[1].bands.gap=[1.6,1.9];
  const p=P.plan(audio,scene,a);
  assert.equal(p.state,'blocked');assert.equal(p.actors.find(x=>x.actor==='guest').reason,'joint-numeric-model-infeasible');
  const b=structuredClone(w.face);b.roles.guide.rig.controls.jaw.deltas.lower=[0,0,-1];
  const z=P.plan(audio,scene,b);
  assert.equal(z.state,'blocked');assert.equal(z.actors.find(x=>x.actor==='guide').reason,'feature-outside-rig-range');
  const c=structuredClone(w.face);delete c.roles.guide.closure;
  assert.throws(()=>P.plan(audio,scene,c),/phoneme closure/);
});
test('refuses a face when the actor body leaves before its authored audio interval ends',()=>{
  const {P,scene,audio,w}=make(w=>{w.scene.actors.guest.sourceSpan=[0,11];});
  const p=P.plan(audio,scene,w.face);
  assert.equal(p.state,'blocked');assert.equal(p.actors.find(r=>r.actor==='guest').reason,'face-interval-outside-accepted-body-presence');
  assert.throws(()=>P.handoff(p,{actor:'guide'}),/every actor facial/);
});
test('binds exact fractional audio timing and builds new face landmarks from the original frozen head pose',()=>{
  const {P,scene,audio,w,globals}=make();
  // Offset is exact samples but the 24000 Hz audio rate is integral over
  // 24000/1001. A separate 16 kHz authored voice proves fractional mapping.
  w.voice.sampleRate=16000;w.voice.frames=8000;
  w.voice.roles.narrator=w.voice.roles.narrator.map(x=>({...x,within:x.within.map(n=>Math.round(n*2/3)),holdFrames:Math.round(x.holdFrames*2/3)}));
  // Keep the 147-sample enclosure wholly between 3336 2/3 and 4004.
  w.voice.roles.narrator[1].holdFrames=w.voice.roles.narrator[1].within[1]-w.voice.roles.narrator[1].within[0];
  const voice=globals.mouthScore.plan(w.voice);assert.equal(voice.state,'planned');
  w.face.sampleRange=[0,8000];
  for(const g of w.face.roles.guest.protected){g.fromSample=Math.round(g.fromSample*2/3);g.toSample=Math.round(g.toSample*2/3);}
  const p=P.plan(voice,scene,w.face);assert.equal(p.state,'authored',JSON.stringify(p));
  const f=P.frame(p,{actor:'guide',frame:105});
  assert.deepEqual(f.audio,{sampleNumerator:80080000,sampleDenominator:24000,integral:false});
  assert.equal(f.sample,3336+2/3);
  const body=globals.ensembleCue.frame(scene,{frame:105});
  assert.equal(f.sourceBodyPoseSha256,body.actors.guide.poseSha256);
  assert.deepEqual(f.head,body.actors.guide.joints.aim);
  assert.ok(Math.abs(f.worldMarkers.upper[2]-(f.head.position[2]+.00016))<1e-8);
});
test('independent held-out smoothstep oracle finds every sampled peak within a numerical bound',()=>{
  let seed=127703;
  const u=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let i=0;i<123;i++){
    const a=u()*.7,b=a+.02+u()*(.98-a),x=(u()-.5)*35,y=(u()-.5)*35,F=(u()-.5)*35,G=(u()-.5)*35;
    const exact=maxMouthDeviation(a,b,x,y,F,G);
    let sampled=0;
    for(let j=0;j<=1024;j++){
      const n=a+(b-a)*j/1024,sm=3*n*n-2*n*n*n,e=Math.abs(x+(y-x)*j/1024-(F+(G-F)*sm));
      sampled=Math.max(sampled,e);
    }
    assert.ok(exact.errorMm>=sampled-1e-10);
    assert.ok(exact.errorMm-sampled<.00008);
    assert.ok(exact.u>=a&&exact.u<=b);
  }
});
test('portable linear controls and untampered face-role/source descriptors remain independently recoverable',()=>{
  const {P,scene,audio,w}=make(),p=P.plan(audio,scene,w.face);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.throws(()=>P.handoff({...p},{actor:'guide'}),/original/);
  assert.throws(()=>P.plan({...audio},scene,w.face),/original successful mouthScore/);
  const h=P.handoff(p,{actor:'guide',limit:12}),{sha256,...payload}=h;
  assert.equal(performanceDigest(payload),sha256);assert.equal(h.interpolation,'linear');
  assert.equal(h.closures[0].cue,'sealed');assert.ok(h.protectedBands[0].maxMm<=.05);
  let K=[...h.keys],next=h.nextIndex;
  while(next!==null){const x=P.handoff(p,{actor:'guide',fromIndex:next});K.push(...x.keys);next=x.nextIndex;}
  assert.equal(performanceDigest(K),h.curveKeysSha256);
  const sample=5573,i=K.findIndex(x=>x.audioSample>=sample),a=K[i-1],b=K[i],u=(sample-a.audioSample)/(b.audioSample-a.audioSample);
  const j=a.weights.jaw+(b.weights.jaw-a.weights.jaw)*u,s=a.weights.seal+(b.weights.seal-a.weights.seal)*u;
  const rebuilt=.16+8*j-s,f=P.sample(p,{actor:'guide',sample});
  assert.ok(Math.abs(rebuilt-f.featuresMm.gap)<1e-6);
  assert.equal(h.runtimeBinding,null);
});
test('public MCP keeps an authored sub-frame closure and silent listener, but refuses an impossible overlap',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-dialogue-face-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-dialogue-face-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?dialogue-face');
  try{
    const h=await call('help',{goal:'dialogueFace.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/dialogueFace\.plan/);
    const w=conversation(),code='const g=storyCasting.audition('+JSON.stringify(w.guide)+'),u=storyCasting.audition('+JSON.stringify(w.guest)+'); const s=ensembleCue.plan({guide:g,guest:u},'+JSON.stringify(w.scene)+'); const a=mouthScore.plan('+JSON.stringify(w.voice)+'); const o='+JSON.stringify(w.face)+'; const p=dialogueFace.plan(a,s,o); if(p.state!=="authored")return p; const h=dialogueFace.handoff(p,{actor:"guide"});const q=dialogueFace.sample(p,{actor:"guide",sample:5573});o.roles.guest.protected[1].bands.gap=[1.6,1.9];const b=dialogueFace.plan(a,s,o); return {state:h.state,subframe:q.mouthCue,gap:q.featuresMm.gap,negative:b.reason,source:h.mouthCurveSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"subframe":\s*"sealed"/);assert.match(s,/"negative":\s*"joint-numeric-model-infeasible"/);
  }finally{close();}
});
