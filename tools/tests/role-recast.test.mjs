import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as recast} from '../../mcp/lang/modules/role_recast.mjs';
import {galleryStory} from './fixtures/story-casting.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const rad=Math.PI/180;
const around=d=>[0,0,Math.sin(d*rad/2),Math.cos(d*rad/2)];
const z=(minDeg,maxDeg)=>[{axis:[0,0,1],minDeg,maxDeg}];
function substitute(){
  return {venue:'left',
    rig:{pelvis:{parent:null},
      clav:{parent:'pelvis',offset:[0,0,0],axes:z(-100,100)},
      upperRoll:{parent:'clav',offset:[.215,0,0]},
      hinge:{parent:'upperRoll',offset:[.245,0,0],axes:z(-130,100)},
      glove:{parent:'hinge',offset:[.38,0,0],axes:z(-105,105)},
      sole:{parent:'pelvis',offset:[0,-.1,-.8]},
      flourishPivot:{parent:'pelvis',offset:[0,0,.24],axes:z(-15,105)},
      pennant:{parent:'flourishPivot',offset:[.36,0,0]}},
    root:{sourceJoint:'root',targetJoint:'pelvis',maxOrientationDeg:.35},
    maps:[
      {id:'palm_seat',source:{joint:'hand',forward:[1,0,0]},target:{joint:'glove',forward:[1,0,0]},positionM:.009,angleDeg:1.6},
      {id:'planted',source:{joint:'heel'},target:{joint:'sole'},positionM:.002},
      {id:'pennant_turn',source:{joint:'signal',forward:[1,0,0]},target:{joint:'pennant',forward:[1,0,0]},positionM:.009,angleDeg:2}
    ],
    seed:{rotations:{clav:around(30),hinge:around(-60),glove:around(30)}},
    preview:{roles:{
      torso:{joint:'pelvis',min:[-.13,-.11,-.26],max:[.13,.11,.26],colour:'#6494e7'},
      arm:{joint:'clav',min:[.02,-.026,-.028],max:[.46,.026,.028],colour:'#a0c1ff'},
      forearm:{joint:'hinge',min:[0,-.023,-.026],max:[.38,.023,.026],colour:'#a0c1ff'},
      palm:{joint:'glove',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#60ad48'},
      signal:{joint:'pennant',min:[-.07,-.04,-.085],max:[.07,.04,.085],colour:'#ffbf52'}},
      view:{pos:[4.6,1.3,1.9],target:[2.94,2.4,1.45],fov:48},width:200,height:116},
    repairKeys:4};
}
function make(){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,recast])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const audition=globals.storyCasting.audition(galleryStory());
  assert.equal(audition.selected,'early');
  return {P:globals.roleRecast,images:s.images,globals,audition};
}
test('recasts an accepted stage performance to renamed and lengthened articulation while preserving all semantic maps',()=>{
  const {P,audition}=make(),x=P.plan(audition,substitute());
  assert.equal(x.state,'recast',JSON.stringify({reason:x.reason,attempts:x.attempts}));
  assert.equal(x.sourceTake.take,'early');
  assert.equal(x.attempts[0].state,'blocked');
  assert.ok(x.insertedKeys.includes(4));assert.ok(x.insertedKeys.includes(6));
  assert.equal(x.destinationPackage.verification.checkedGuardFrames,39);
  assert.equal(x.destinationPackage.verification.failedGuards,0);
  const h=P.handoff(x,{limit:6}),rig=h.substituteKeys.rig;
  assert.equal(rig.upperRoll.parent,'clav');
  assert.equal(rig.hinge.parent,'upperRoll');
  assert.equal(rig.glove.offset[0],.38);
  assert.equal(rig.hand,undefined);assert.equal(rig.root,undefined);
  assert.equal(h.substituteKeys.nextIndex,null);
  assert.equal(h.evidenceSha256,x.evidenceSha256);assert.equal(h.runtimeBinding,null);
  assert.deepEqual(h.verification,{exactFrames:13,worldRootReads:13,semanticPositionReads:39,dynamicHeadingReads:26});
  const {sha256:pageHash,...page}=h;assert.equal(performanceDigest(page),pageHash);
  const {sha256,...payload}=x;assert.equal(sha256,performanceDigest(payload));
  for(let f=0;f<13;f++){
    const q=P.frame(x,{frame:f});
    assert.equal(q.clock.editorial.timeNumerator,f);assert.equal(q.clock.editorial.timeDenominator,24);
    assert.ok(q.root.passed);assert.ok(q.maps.every(c=>c.passed));
    assert.equal(q.maps[1].positionM,0);assert.notEqual(q.sourcePoseSha256,q.destinationPoseSha256);
  }
  const early=P.frame(x,{frame:0}).maps[2],late=P.frame(x,{frame:8}).maps[2];
  assert.ok(Math.hypot(...early.sourceToward.map((v,i)=>v-late.sourceToward[i]))>1.3);
  assert.ok(late.angleDeg<2);
});
test('retains the between-key failure and its true rendered proxy before any corrective key is permitted',()=>{
  const {P,audition,images}=make(),a=substitute();a.repairKeys=0;
  const x=P.plan(audition,a);
  assert.equal(x.state,'blocked');assert.equal(x.reason,'bounded-between-key-recast-incomplete');
  assert.ok(x.attempts[1].worst[0].frame>0);
  const z=P.frame(x,{frame:4});assert.equal(z.maps.find(c=>c.id==='pennant_turn').passed,false);
  assert.throws(()=>P.review(x,{frames:[4]}),/explicit reviewFailed/);
  const q=P.review(x,{frames:[4,6],reviewFailed:true});
  assert.equal(q.state,'failed-substitute-review');
  assert.match(images[q.image-1].note,/FAILED SUBSTITUTE ONLY/);
  assert.equal(hash(Buffer.from(images[q.image-1].data,'base64')),q.sheetSha256);
  assert.equal(q.tiles[0].poseSha256,z.destinationPoseSha256);
  assert.throws(()=>P.handoff(x),/before handoff/);
});
test('refuses shorter infeasible morphology before exporting substitute keys',()=>{
  const {P,audition}=make(),a=substitute();
  a.rig.upperRoll.offset=[.06,0,0];a.rig.hinge.offset=[.08,0,0];a.rig.glove.offset=[.09,0,0];
  const p=P.plan(audition,a);
  assert.equal(p.state,'blocked');
  assert.equal(p.reason,'substitute-kinematic-refit-refused');
  assert.equal(p.attempts.at(-1).packageSha256,null);
  assert.ok(p.attempts.at(-1).diagnostics.frames.some(x=>x.missedPins.includes('palm_seat')));
  assert.equal(p.destinationPackage,null);
  assert.throws(()=>P.handoff(p),/before handoff/);
});
test('keeps orientation obligations distinct when a substitute can maintain position but cannot turn the mapped face',()=>{
  const {P,audition}=make(),a=substitute();
  a.maps=a.maps.map(m=>m.id==='palm_seat'?{...m,target:{...m.target,forward:[0,0,1]}}:m);
  const p=P.plan(audition,a);
  assert.equal(p.state,'blocked');
  assert.ok(P.frame(p,{attempt:0,frame:0}).maps[0].angleDeg>89.9);
  assert.equal(p.reason,'substitute-kinematic-refit-refused');
  const ok=substitute();delete ok.maps[0].source.forward;delete ok.maps[0].target.forward;
  const pass=P.plan(audition,ok);assert.equal(pass.state,'recast');
});
test('captures original and substitute PNGs without borrowing an accepted frame from a different role',()=>{
  const {P,audition,images}=make(),a=P.plan(audition,substitute());
  const v=P.review(a,{side:'source',frames:[4,6]}),x=P.review(a,{frames:[4,6]});
  assert.equal(v.state,'source-recast-review');assert.equal(x.state,'accepted-substitute-review');
  assert.notEqual(v.sheetSha256,x.sheetSha256);
  assert.equal(v.packageSha256,a.sourceTake.performanceSha256);assert.equal(x.packageSha256,a.destinationPackage.sha256);
  for(const z of [x,v]){
    assert.equal(z.recastSha256,a.sha256);
    assert.equal(hash(Buffer.from(images[z.image-1].data,'base64')),z.sheetSha256);
  }
  assert.equal(x.tiles[1].poseSha256,P.frame(a,{frame:6}).destinationPoseSha256);
});
test('preserves nonzero exact editorial coordinates and from/end guard scoping',()=>{
  const {P,audition}=make(),a=substitute();a.range=[4,12];
  a.maps[0].fromFrame=6;a.maps[0].endFrame=9;a.maps[1].fromFrame=4;a.maps[1].endFrame=5;
  const p=P.plan(audition,a);
  assert.equal(p.state,'recast',JSON.stringify(p.attempts));
  assert.equal(p.clock.firstFrame,4);assert.equal(p.clock.frames,8);
  assert.equal(p.destinationPackage.verification.checkedGuardFrames,12);
  assert.deepEqual(P.frame(p,{frame:5}).maps.map(x=>x.id),['pennant_turn']);
  assert.deepEqual(P.frame(p,{frame:6}).maps.map(x=>x.id),['palm_seat','pennant_turn']);
  assert.deepEqual(P.frame(p,{frame:11}).clock.editorial,{timeNumerator:11,timeDenominator:24});
});
test('independently rebuilds the exported substitute in a rotated venue with a different neutral root basis',()=>{
  const {P,audition,globals}=make(),a=substitute();
  a.venue='right';a.rig.pelvis.restQuat=around(24);
  a.preview.view={pos:[-1,-1,2],target:[-3,2.4,1.4],fov:48};
  const p=P.plan(audition,a);
  assert.equal(p.state,'recast',JSON.stringify(p.attempts));
  const h=P.handoff(p,{limit:6}),src=h.substituteKeys;
  assert.equal(src.nextIndex,null);
  const replay=globals.performanceBridge.plan({name:'Independent exported skeleton',take:src,
    clock:{fps:p.clock.fps,frames:p.clock.frames,firstFrame:p.clock.firstFrame,sourceStartS:p.clock.sourceStartS},
    resample:'linear-slerp',proxy:a.preview});
  const pose=globals.performanceBridge.frame(replay,7,{joints:['pelvis','clav','upperRoll','hinge','glove']});
  const length=(u,v)=>Math.hypot(...u.map((x,i)=>x-v[i]));
  assert.ok(Math.abs(length(pose.joints.clav.position,pose.joints.upperRoll.position)-.215)<1e-7);
  assert.ok(Math.abs(length(pose.joints.upperRoll.position,pose.joints.hinge.position)-.245)<1e-7);
  assert.ok(Math.abs(length(pose.joints.hinge.position,pose.joints.glove.position)-.38)<1e-7);
  const rec=P.frame(p,{frame:7});
  assert.deepEqual(rec.maps[0].target,pose.joints.glove.position);
  assert.ok(rec.root.angleDeg<.01);
  assert.ok(rec.maps.every(c=>c.passed));
});
test('rejects forged handles, unsupported heading definitions and artificial root free-rotation',()=>{
  const {P,audition}=make();
  assert.throws(()=>P.plan({...audition},substitute()),/original story audition/);
  assert.throws(()=>P.plan(audition,new Proxy(substitute(),{ownKeys(){throw Error('must not run');}})),/inert data/);
  const a=substitute();delete a.maps[0].target.forward;assert.throws(()=>P.plan(audition,a),/both heading vectors/);
  const b=substitute();b.rig.pelvis.axes=z(-10,10);assert.throws(()=>P.plan(audition,b),/without freely rotating/);
  const c=substitute();c.rig.upperRoll.parent='hinge';assert.throws(()=>P.plan(audition,c),/cyclic/);
});
test('public MCP accepts the moving role substitution, attaches exact pictures, and refuses an unreachable substitute',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-role-recast-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-role-recast-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?role-recast');
  try{
    const h=await call('help',{goal:'roleRecast.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/roleRecast\.plan/);
    const code='const s=storyCasting.audition('+JSON.stringify(galleryStory())+'); const o='+JSON.stringify(substitute())+'; const p=roleRecast.plan(s,o); if(p.state!=="recast")return p; const h=roleRecast.handoff(p,{limit:6}); const img=roleRecast.review(p,{frames:[0,4,6,12]}); o.rig.glove.offset=[.03,0,0];o.rig.hinge.offset=[.07,0,0];o.rig.upperRoll.offset=[.03,0,0]; const rejected=roleRecast.plan(s,o); return {state:h.state,inserted:p.insertedKeys,sha256:img.sheetSha256,renamed:h.substituteKeys.rig.upperRoll.parent,negative:rejected.reason,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"renamed":\s*"clav"/);
    assert.match(s,/"negative":\s*"substitute-kinematic-refit-refused"/);
    const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,1);
    assert.match(s,new RegExp(hash(Buffer.from(im[0].data,'base64'))));
  }finally{close();}
});
