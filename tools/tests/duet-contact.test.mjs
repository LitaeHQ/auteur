import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
import {install as play} from '../../mcp/lang/modules/playblast.mjs';
import {install as duet} from '../../mcp/lang/modules/duet_contact.mjs';
import {greeting} from './fixtures/duet-contact.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function make(edit){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,ensemble,play,duet])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const a=greeting();if(edit)edit(a);
  const guide=globals.storyCasting.audition(a.guide),guest=globals.storyCasting.audition(a.guest);
  assert.equal(guide.selected,'first');assert.equal(guest.selected,'first');
  const staged=globals.ensembleCue.plan({guide,guest},a.scene);
  assert.equal(staged.state,'staged',JSON.stringify(staged));
  return {P:globals.duetContact,staged,handles:{guide,guest},images:s.images,globals,...a};
}
test('refits both original rigs to a moving greeting without changing either actor’s body or approach/release phases',()=>{
  const {P,staged,handles,duet}=make(),x=P.plan(staged,handles,duet);
  assert.equal(x.state,'rehearsed',JSON.stringify(x));
  assert.equal(x.attempts[x.chosen].option,'welcome');
  assert.equal(x.attempts[x.chosen].kind,'corrective-pair-key');
  assert.ok(x.attempts[x.chosen].keys.guide.includes(6));
  assert.ok(x.attempts[x.chosen].keys.guest.includes(6));
  assert.deepEqual(x.verification,{exactFrames:12,holdReads:4,clearReads:6,protectedReads:48});
  assert.equal(x.attempts[1].kind,'pair-refit-refused');
  const ref=P.frame(x,{frame:6}),before=P.frame(x,{frame:0}),exit=P.frame(x,{frame:11});
  assert.ok(ref.gapM<=.014);assert.ok(ref.oppositionErrorDeg<=6);assert.deepEqual(ref.meeting,[0,.09,1.24]);
  assert.ok(before.gapM>.20&&exit.gapM>.20);
  assert.notEqual(ref.roles.guide.sourcePoseSha256,ref.roles.guide.revisedPoseSha256);
  assert.equal(ref.roles.guide.joints.heel.position[2],0);
  assert.equal(ref.roles.guest.joints.heel.position[2],0);
  const {sha256,...payload}=x;assert.equal(performanceDigest(payload),sha256);
});
test('refuses real opposite-facing impossibility and holds without a provable release',()=>{
  const {P,staged,handles,duet}=make(),bad=structuredClone(duet);bad.options.length=1;
  const x=P.plan(staged,handles,bad);assert.equal(x.state,'blocked');
  assert.equal(x.attempts[1].kind,'pair-refit-refused');
  assert.ok(x.attempts[0].worst.some(r=>r.angleDeg>85));
  const high=structuredClone(duet);high.options.shift();high.clear[1].minGapM=.40;
  const y=P.plan(staged,handles,high);assert.equal(y.state,'blocked');
  assert.ok(y.attempts.some(r=>r.worst.some(v=>v.code==='approach-or-release-too-close')));
  assert.throws(()=>P.handoff(y,{actor:'guide'}),/whole paired gesture/);
});
test('preserves actual negative images and proves matching exact pose/frame receipts on the paired positive',()=>{
  const {P,staged,handles,duet,proxy,images}=make(),p=P.plan(staged,handles,duet);
  assert.throws(()=>P.review(p,{attempt:0,frames:[4,6],proxy}),/explicit reviewFailed/);
  const a=P.review(p,{attempt:0,frames:[4,6,9],proxy,reviewFailed:true}),b=P.review(p,{frames:[4,6,9],proxy});
  assert.equal(a.state,'failed-duet-review');assert.equal(b.state,'rehearsed-duet-review');assert.notEqual(a.sheetSha256,b.sheetSha256);
  for(const im of [a,b]){
    assert.equal(hash(Buffer.from(images[im.image-1].data,'base64')),im.sheetSha256);
    assert.equal(P.frame(p,{frame:6,attempt:im.attempt}).frameSha256,im.tiles[1].frameSha256);
  }
});
test('enforces explicit local movement bounds, insists on an original selected source and diagnoses missing candidate coverage',()=>{
  const {P,staged,handles,duet}=make();
  const a=structuredClone(duet);a.options[1].center=a.options[1].center.map(([f])=>[f,[.6,0,1.24]]);
  const p=P.plan(staged,handles,a);assert.equal(p.state,'blocked');
  assert.ok(p.attempts.some(x=>x.kind==='meeting-not-authorized'));
  assert.throws(()=>P.plan(staged,{...handles,guide:{...handles.guide}},duet),/original story audition/);
  assert.throws(()=>P.plan({...staged},handles,duet),/original ensemble/);
  assert.throws(()=>P.handoff({...p},{actor:'guide'}),/original duet/);
  const b=structuredClone(duet);b.actors.guide.controls.root=b.actors.guide.controls.wrist;
  assert.throws(()=>P.plan(staged,handles,b),/explicit non-root/);
});
test('refuses an otherwise reachable greeting when motion speed or an independent limb protection forbids it',()=>{
  const {P,staged,handles,duet}=make(),a=structuredClone(duet);
  a.options.shift();a.limits.maxPalmSpeedMps=.25;
  const p=P.plan(staged,handles,a);assert.equal(p.state,'blocked');
  assert.ok(p.attempts.some(r=>r.worst.some(x=>x.code==='palm-movement-rate-exceeds-budget')));
  const b=structuredClone(duet);b.options.shift();
  b.actors.guide.protect.push({joint:'elbow',positionM:.001,angleDeg:.05});
  const q=P.plan(staged,handles,b);assert.equal(q.state,'blocked');
  assert.ok(q.attempts.some(r=>r.worst.some(x=>x.code==='protected-body-motion'&&x.joint==='elbow')));
});
test('portable replacement keys rebuild both joint paths in a separately authored decoder with a fractional clock and rotated hall',()=>{
  const setup=make(w=>{
    const f='24000/1001',degrees=31,d=degrees*Math.PI/180,C=Math.cos(d),S=Math.sin(d);
    const R=([x,y,z])=>[2+x*C-y*S,-1+x*S+y*C,z],V=([x,y,z])=>[x*C-y*S,x*S+y*C,z];
    const q=d=>[0,0,Math.sin(d*Math.PI/360),Math.cos(d*Math.PI/360)];
    for(const [a,dir] of [[w.guide,0],[w.guest,180]]){
      a.clock.fps=f;
      const hall=a.venues.hall,origin=hall.marks.one;
      for(const k of Object.keys(hall.marks)){const v=hall.marks[k];hall.marks[k]=R(v);}
      for(const k of Object.keys(hall.cueMarks))hall.cueMarks[k]=R(hall.cueMarks[k]);
      hall.sockets.heel.keys=hall.sockets.heel.keys.map(([n,x])=>[n,R(x)]);
      for(const take of Object.values(a.takes))for(const w of take.frames){
        w.atS=Math.round(w.atS*24)*1001/24000;
        // Room registration itself now supplies the world orientation.
        w.rotations.root=q(dir);
      }
    }
    w.scene.clock.fps=f;
    for(const o of w.duet.options){o.center=o.center.map(([n,x])=>[n,R(x)]);o.normal=V(o.normal);}
  });
  const {P,staged,handles,duet,globals}=setup,p=P.plan(staged,handles,duet);
  assert.equal(p.state,'rehearsed',JSON.stringify(p));
  const target=P.frame(p,{frame:6});
  const palms=[];
  for(const k of ['guide','guest']){
    const h=P.handoff(p,{actor:k,limit:6}),F=[...h.take.frames];
    let i=h.take.nextIndex;
    while(i!==null){const x=P.handoff(p,{actor:k,fromIndex:i});F.push(...x.take.frames);i=x.take.nextIndex;}
    assert.equal(h.curveSha256,performanceDigest(F));
    const a=globals.performanceBridge.plan({name:'Independent duettist',take:{rig:h.take.rig,frames:F},clock:p.clock,resample:'linear-slerp',guards:[],
      proxy:{roles:{brace:{joint:'wrist',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},view:{pos:[0,-4,2],target:[0,0,1],fov:48}}});
    const v=globals.performanceBridge.frame(a,6,{joints:['wrist','heel','root']});
    assert.equal(v.clock.editorial.timeNumerator,6006);assert.equal(v.clock.editorial.timeDenominator,24000);
    assert.equal(v.poseSha256,target.roles[k].revisedPoseSha256);palms.push(v.joints.wrist.position);
  }
  assert.ok(Math.hypot(...palms[0].map((x,i)=>x-palms[1][i]))<.014);
});
test('held-out rotated hall families agree with independent world meeting and opposing palm vectors',()=>{
  for(const [i,yaw] of [-144,-78,18,53,121,164].entries()){
    const theta=yaw*Math.PI/180,C=Math.cos(theta),S=Math.sin(theta),dx=(i-2)*1.3,dy=(3-i)*.54,
      room=([x,y,z])=>[dx+x*C-y*S,dy+x*S+y*C,z],direction=([x,y,z])=>[x*C-y*S,x*S+y*C,z];
    const {P,staged,handles,duet}=make(w=>{
      for(const a of [w.guide,w.guest]){
        const h=a.venues.hall;
        for(const x of Object.keys(h.marks))h.marks[x]=room(h.marks[x]);
        for(const x of Object.keys(h.cueMarks))h.cueMarks[x]=room(h.cueMarks[x]);
        h.sockets.heel.keys=h.sockets.heel.keys.map(([n,x])=>[n,room(x)]);
      }
      for(const o of w.duet.options){o.center=o.center.map(([n,x])=>[n,room(x)]);o.normal=direction(o.normal);}
    });
    const p=P.plan(staged,handles,duet);
    assert.equal(p.state,'rehearsed',JSON.stringify({yaw,attempts:p.attempts}));
    const r=P.frame(p,{frame:6}),expected=room([0,.09,1.24]),D=direction([1,0,0]);
    const check=(a,b)=>Math.hypot(...a.map((v,j)=>v-b[j]));
    assert.ok(check(r.roles.guide.palm,expected)<.011);
    assert.ok(check(r.roles.guest.palm,expected)<.011);
    assert.ok(check(r.roles.guide.normal,D)<.053);
    assert.ok(check(r.roles.guest.normal,D.map(x=>-x))<.053);
  }
});
test('public MCP solves a two-performer greeting, keeps a negative pose-bound PNG and refuses inverted normals',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-duet-contact-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-duet-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?duet-contact');
  try{
    const h=await call('help',{goal:'duetContact.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/duetContact\.plan/);
    const w=greeting(),code='const g=storyCasting.audition('+JSON.stringify(w.guide)+'),h=storyCasting.audition('+JSON.stringify(w.guest)+');const s=ensembleCue.plan({guide:g,guest:h},'+JSON.stringify(w.scene)+');const o='+JSON.stringify(w.duet)+';const p=duetContact.plan(s,{guide:g,guest:h},o);if(p.state!=="rehearsed")return p;const k=duetContact.handoff(p,{actor:"guide"});const q=duetContact.review(p,{frames:[4,6,9],proxy:'+JSON.stringify(w.proxy)+'});o.options=o.options.slice(0,1);const b=duetContact.plan(s,{guide:g,guest:h},o);return {state:k.state,meeting:k.meeting,gap:duetContact.frame(p,{frame:6}).gapM,negative:b.attempts[1].kind,sha:q.sheetSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"meeting":\s*"welcome"/);assert.match(s,/"negative":\s*"pair-refit-refused"/);
    const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,1);
    assert.match(s,new RegExp(hash(Buffer.from(im[0].data,'base64'))));
  }finally{close();}
});
