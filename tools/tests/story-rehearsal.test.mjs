import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as rehearsal} from '../../mcp/lang/modules/story_rehearsal.mjs';
import {galleryStory} from './fixtures/story-casting.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function make(){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,rehearsal])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  return {P:globals.storyRehearsal,images:s.images,globals};
}
function retake(){
  const audition=galleryStory(),t=structuredClone(audition.takes.late);t.frames[1].atS=10/24;
  audition.takes={late:audition.takes.late,reference:t};
  const angle=d=>d*Math.PI/180,point=d=>[.36*Math.cos(angle(d)),.36*Math.sin(angle(d)),1.54];
  const [x,y,z]=point(65);audition.venues.left.cueMarks.reveal=[3-y,2+x,z+.1];
  const [a,b,c]=point(95),turn=angle(-55);audition.venues.right.cueMarks.reveal=[-3+a*Math.cos(turn)-b*Math.sin(turn),2.5+a*Math.sin(turn)+b*Math.cos(turn),c-.05];
  audition.cues[0].positionM=.08;
  return {audition,take:'late',phases:[{id:'raise',joints:['signalPivot'],fromFrame:0,anchorFrame:8,toFrame:12,shifts:[-4,-3,-2,-1]}],
    protect:[{id:'planted',joint:'heel',positionM:.001,angleDeg:.1},{id:'anchored_body',joint:'root',positionM:.001,angleDeg:.1}],
    maxTrials:4};
}
test('repairs the late cue on the second set without sacrificing the successful first set',()=>{
  const {P}=make(),x=retake(),a=P.repair(x);
  assert.equal(a.state,'repaired',JSON.stringify(a));
  assert.deepEqual(a.baseline.map(x=>[x.venue,x.state]),[['left','rechecked'],['right','blocked']]);
  assert.equal(a.selectedAttempt,2);
  assert.deepEqual(a.attempts.map(w=>[w.moves[0].shiftFrames,w.state]),[[-1,'blocked'],[-2,'blocked'],[-3,'qualified']]);
  assert.deepEqual(a.search,{allowedCombinations:4,attempted:3,maxTrials:4,notTried:1});
  assert.equal(a.attempts[2].sourceKeys.maxFrozenAngleDeg,0);
  assert.equal(a.attempts[2].sourceKeys.frozenRootFrames,13);
  assert.equal(a.attempts[2].sourceKeys.frozenReads,80);
  const old=P.inspect(a,{attempt:'baseline',venue:'right',cue:'reveal',fromFrame:5});
  const fixed=P.inspect(a,{venue:'right',cue:'reveal',fromFrame:5});
  assert.equal(old.comparison.cue.endFrame,9);assert.equal(fixed.comparison.cue.endFrame,6);
  assert.equal(fixed.comparison.cue.headroomFrames,0);
  assert.equal(fixed.protection.rows[0].checkedFrames,13);assert.ok(fixed.protection.rows.every(w=>w.worst.positionErrorM===0&&w.passed));
  const l=P.inspect(a,{venue:'left',cue:'reveal'});assert.equal(l.comparison.cue.endFrame,4);assert.deepEqual(l.trial.venues[0].regressedCues,[]);
  for(const venue of ['left','right']){
    const h=P.handoff(a,{venue,limit:6});assert.equal(h.retimeSha256,a.sha256);
    assert.equal(h.selectedVenuePackage.performance.verification.checkedGuardFrames,26);
    assert.deepEqual(h.sourceKeys.frames.map(x=>24*x.atS),[0,5,8,12]);
    assert.deepEqual(h.applied,[{phase:'raise',shiftFrames:-3}]);
    assert.equal(h.selectedVenuePackage.take,'late');
  }
  const {sha256,...payload}=a;assert.equal(sha256,performanceDigest(payload));
});
test('retains the independent protected-pose failure when a time edit would otherwise win',()=>{
  const {P,images}=make(),s=retake();
  s.protect.push({id:'protected_signal',joint:'signal',fromFrame:3,endFrame:7,positionM:.001,angleDeg:.1});
  const p=P.repair(s),x=P.inspect(p,{attempt:2,venue:'right',cue:'reveal'});
  assert.equal(p.state,'blocked');assert.equal(p.reason,'no-authorized-retime-passed');
  assert.equal(x.trial.reason,'world-protection-refused');assert.equal(x.comparison.cue.passed,true);
  const drift=x.protection.rows.find(q=>q.guard==='protected_signal');
  assert.ok(drift.worst.positionErrorM>.15);
  assert.match(drift.worst.beforePoseSha256,/^[a-f0-9]{64}$/);
  assert.notEqual(drift.worst.beforePoseSha256,drift.worst.afterPoseSha256);
  assert.throws(()=>P.review(p,{attempt:2,venue:'right'}),/explicit reviewRefused/);
  const media=P.review(p,{attempt:2,venue:'right',frames:[5,6,9],reviewRefused:true});
  assert.equal(media.state,'refused-rehearsal-review');assert.equal(media.storyMediaState,'rechecked-comparison-review');
  assert.match(images[media.image-1].note,/REFUSED REHEARSAL ONLY/);
  assert.throws(()=>P.handoff(p,{venue:'right'}),/no guarded rehearsal/);
});
test('refuses a timing change that fixes the failed venue but skips a previously passing beat',()=>{
  const {P}=make(),s=retake();
  s.audition.cues.push({id:'lift_cross',joint:'signal',fromFrame:1,byFrame:8,holdFrames:1,positionM:.052});
  const C=Math.cos(-55*Math.PI/180),U=Math.sin(-55*Math.PI/180);
  const a=.36*Math.cos(Math.PI/4),b=.36*Math.sin(Math.PI/4);
  s.audition.venues.left.cueMarks.lift_cross=[3-b,2+a,1.64];
  s.audition.venues.right.cueMarks.lift_cross=[-3+a*C-b*U,2.5+a*U+b*C,1.49];
  const p=P.repair(s);
  assert.equal(p.state,'blocked');
  const same=P.inspect(p,{attempt:2,venue:'left',cue:'lift_cross'});
  assert.equal(same.trial.reason,'previously-passing-story-cue-regressed');
  assert.equal(P.inspect(p,{attempt:'baseline',venue:'left',cue:'lift_cross'}).comparison.cue.passed,true);
  assert.equal(same.comparison.cue.passed,false);
  const cross=P.inspect(p,{attempt:3,venue:'right',cue:'reveal'});
  assert.equal(cross.comparison.cue.passed,true);assert.equal(cross.trial.reason,'previously-passing-story-cue-regressed');
  assert.deepEqual(cross.trial.venues[0].regressedCues,['reveal','linger']);
});
test('jointly searches two independently released rotation tracks rather than committing a single-beat fix',()=>{
  const {P}=make(),s=retake();
  const add=rig=>{
    rig.lightPivot={parent:'root',offset:[0,-.2,.23]};rig.lantern={parent:'lightPivot',offset:[.31,0,0]};
  };
  for(const t of Object.values(s.audition.takes)){
    add(t.rig);for(const fr of t.frames)fr.rotations.lightPivot=fr.rotations.signalPivot;
  }
  for(const v of Object.values(s.audition.venues)){
    add(v.rig);
    const origin=v.marks.apron,C=(v.marks.wing[0]-origin[0])/3,U=(v.marks.wing[1]-origin[1])/3;
    v.cueMarks.lantern=[origin[0]-.11*U,origin[1]+.11*C,origin[2]+1.53];
  }
  s.audition.cues.push({id:'lantern',joint:'lantern',fromFrame:1,byFrame:6,holdFrames:2,positionM:.048});
  s.phases[0].shifts=[-3];
  s.phases.push({id:'light',joints:['lightPivot'],fromFrame:0,anchorFrame:8,toFrame:12,shifts:[-3]});
  const p=P.repair(s);
  assert.equal(p.state,'repaired',JSON.stringify(p));
  assert.equal(p.selectedAttempt,2);
  assert.deepEqual(p.attempts.map(x=>x.state),['blocked','blocked','qualified']);
  assert.deepEqual(P.handoff(p,{venue:'left'}).applied,[{phase:'raise',shiftFrames:-3},{phase:'light',shiftFrames:-3}]);
  assert.equal(P.inspect(p,{venue:'right',cue:'lantern'}).comparison.cue.endFrame,6);
});
test('does not silently invent fractional mapped keys or conflate budget exhaustion with no solution',()=>{
  const {P}=make(),s=retake();s.maxTrials=2;
  const x=P.repair(s);assert.equal(x.state,'blocked');assert.equal(x.reason,'repair-search-budget-exhausted');assert.equal(x.search.notTried,2);
  const y=retake(),t=y.audition.takes.late;
  t.frames.splice(1,0,{atS:3/24,root:[0,0,1.3],rotations:{...t.frames[0].rotations}});
  y.phases[0].shifts=[-1];
  const z=P.repair(y);assert.equal(z.state,'blocked');
  assert.equal(z.attempts[0].reason,'mapped-key-off-exact-frame');
  assert.deepEqual(z.attempts[0].warpWitness,{phase:'raise',sourceFrame:3,resultFrame:2.625});
});
test('does not edit a take already meeting the guarded story brief',()=>{
  const {P}=make(),s=retake();s.audition=galleryStory();s.take='early';s.phases[0].anchorFrame=4;s.phases[0].shifts=[1,2];
  const p=P.repair(s);assert.equal(p.state,'already-qualified');assert.equal(p.search.attempted,0);
  assert.equal(P.inspect(p,{venue:'left'}).comparison.cues.reveal.endFrame,5);
  assert.deepEqual(P.handoff(p,{venue:'right'}).applied,[]);
});
test('rejects unknown & overlapping channels and forged original plans',()=>{
  const {P}=make(),s=retake(),p=P.repair(s);
  assert.throws(()=>P.inspect({...p},{venue:'left'}),/original/);
  p.selectedAttempt=0;assert.equal(P.handoff(p,{venue:'right'}).applied[0].shiftFrames,-3);
  const q=retake();q.phases.push({...q.phases[0],id:'again'});assert.throws(()=>P.repair(q),/disjoint/);
  const e=retake();e.phases[0].joints=['doesNotExist'];assert.throws(()=>P.repair(e),/known disjoint/);
  assert.throws(()=>P.repair(new Proxy(s,{ownKeys(){throw Error('must not run');}})),/inert data/);
});
test('returns distinct exact-frame negative and qualified authored pixels through the real disconnected MCP',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-story-rehearsal-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-story-rehearsal-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?story-rehearsal');
  try{
    const h=await call('help',{goal:'storyRehearsal.repair'});assert.match(h.content.map(x=>x.text??'').join('\n'),/storyRehearsal\.repair/);
    const code='const p=storyRehearsal.repair('+JSON.stringify(retake())+'); if(p.state!=="repaired")return p; const h=storyRehearsal.handoff(p,{venue:"right"}); const x=storyRehearsal.review(p,{attempt:"baseline",venue:"right",frames:[5,6,9],reviewRefused:true});const y=storyRehearsal.review(p,{venue:"right",frames:[5,6,9]}); return {state:p.state,shift:h.applied[0].shiftFrames,selected:h.selectedVenuePackage.take,checks:h.selectedVenuePackage.performance.verification.checkedGuardFrames,negative:x.state,positive:y.state,negativeSha:x.sheetSha256,positiveSha:y.sheetSha256,baselinePose:x.tiles[1].poseSha256,acceptedPose:y.tiles[1].poseSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"repaired"/);assert.match(s,/"shift":\s*-3/);
    assert.match(s,/"negative":\s*"refused-rehearsal-review"/);assert.match(s,/"positive":\s*"qualified-rehearsal-review"/);
    const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,2);
    const sha=im.map(x=>hash(Buffer.from(x.data,'base64')));
    assert.notEqual(...sha);
    for(const z of sha)assert.match(s,new RegExp(z));
  }finally{close();}
});
