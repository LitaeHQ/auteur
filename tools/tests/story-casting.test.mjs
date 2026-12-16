import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {galleryStory} from './fixtures/story-casting.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function make(){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  return {P:globals.storyCasting,images:s.images,globals};
}
test('selects only the independently replayed take that holds both story beats in both distinct halls',()=>{
  const {P}=make(),p=P.audition(galleryStory());
  assert.equal(p.state,'selected',JSON.stringify(p.cases));
  assert.equal(p.selected,'early');
  assert.deepEqual(p.ranking.map(x=>x.take),['early']);
  assert.deepEqual(Object.values(p.registration).map(x=>x.heldOut[0].errorM),[0,0]);
  for(const venue of ['left','right']){
    const x=P.inspect(p,{take:'early',venue});
    assert.equal(x.rebuiltFrames,13);assert.equal(x.state,'rechecked');
    assert.equal(x.cues.reveal.firstFrame,4);assert.equal(x.cues.reveal.endFrame,5);
    assert.equal(x.cues.linger.firstFrame,6);assert.equal(x.cues.linger.endFrame,7);
    assert.match(x.decision.recheckSha256,/^[a-f0-9]{64}$/);
    const y=P.inspect(p,{take:'late',venue,cue:'reveal',fromFrame:6,limit:4});
    assert.equal(y.state,'blocked');assert.equal(y.contacts.state,'planned');assert.equal(y.decision.reason,'story-cue-refused');
    assert.equal(y.cue.reason,'first-hold-after-deadline');assert.equal(y.cue.endFrame,9);assert.equal(y.cue.headroomFrames,-3);
    assert.deepEqual(y.samples.map(u=>u.frame),[6,7,8,9]);
    assert.deepEqual(y.samples.map(u=>u.within),[false,false,true,true]);
    assert.equal(y.nextFrame,10);
    assert.equal(P.inspect(p,{take:'late',venue,cue:'linger'}).cue.reason,'predecessor-cue-refused');
    const handoff=P.handoff(p,{venue,limit:2});
    assert.equal(handoff.take,'early');assert.equal(handoff.performance.verification.checkedGuardFrames,26);
    assert.equal(handoff.performance.sha256,x.decision.performanceSha256);assert.equal(handoff.recheckSha256,x.decision.recheckSha256);
    assert.equal(handoff.retargetedKeys.nextIndex,2);assert.equal(handoff.liveEvidence,null);
  }
  const {sha256,...receipt}=p;assert.equal(performanceDigest(receipt),sha256);
});
test('does not count a renamed rigidly translated duplicate venue as independent',()=>{
  const {P}=make(),s=galleryStory(),a=structuredClone(s.venues.left);
  const offset=p=>p.map((x,i)=>x+[2,-7,.25][i]);
  for(const k of Object.keys(a.marks))a.marks[k]=offset(a.marks[k]);
  for(const k of Object.keys(a.cueMarks))a.cueMarks[k]=offset(a.cueMarks[k]);
  for(const v of Object.values(a.sockets))v.keys=v.keys.map(([n,p])=>[n,offset(p)]);
  s.venues.right=a;
  const p=P.audition(s);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'venues-repeat-same-registered-targets');assert.equal(p.registration.right.repeats,'left');
  assert.equal(p.selected,null);assert.deepEqual(p.cases,[]);assert.throws(()=>P.handoff(p,{venue:'left'}),/no all-venue/);
});
test('no winner if one genuinely different venue misses even when another passes',()=>{
  const {P}=make(),s=galleryStory();
  s.venues.right.cueMarks.reveal[0]+=1.5;
  const p=P.audition(s);
  assert.equal(p.selected,null);assert.deepEqual(p.ranking,[]);assert.equal(p.reason,'no-take-passed-all-venues');
  assert.equal(P.inspect(p,{take:'early',venue:'left'}).state,'rechecked');
  const r=P.inspect(p,{take:'early',venue:'right',cue:'reveal'});
  assert.equal(r.state,'blocked');assert.equal(r.cue.reason,'no-complete-sampled-hold');
  assert.throws(()=>P.handoff(p,{venue:'left'}),/no all-venue/);
});
test('requires a hold to finish by deadline and ranks by weakest accepted deadline margin',()=>{
  const {P}=make(),s=galleryStory();
  for(const c of s.cues)c.byFrame=c.id==='reveal'?9:12;
  const p=P.audition(s);
  assert.equal(p.selected,'early');
  assert.deepEqual(p.ranking.map(x=>[x.take,x.minHeadroomFrames]),[['early',4],['late',0]]);
  s.cues[0].byFrame=8;
  const q=P.audition(s);
  assert.equal(q.selected,'early');assert.deepEqual(q.ranking.map(x=>x.take),['early']);
  const x=P.inspect(q,{take:'late',venue:'left',cue:'reveal'}).cue;
  assert.equal(x.firstFrame,8);assert.equal(x.endFrame,9);assert.equal(x.passed,false);
});
test('binds distinct authored proxy pixels to exact failed and selected frame receipts',()=>{
  const {P,images}=make(),p=P.audition(galleryStory());
  assert.throws(()=>P.review(p,{take:'late',venue:'right'}),/explicit reviewRefused/);
  const a=P.review(p,{take:'late',venue:'right',frames:[5,6,9],reviewRefused:true}),
        b=P.review(p,{take:'early',venue:'right',frames:[5,6,9]});
  assert.equal(a.state,'refused-comparison-review');assert.equal(a.contactMediaState,'proxy-reviewed');
  assert.equal(b.state,'rechecked-comparison-review');
  assert.notEqual(a.sheetSha256,b.sheetSha256);
  for(const x of [a,b]){
    const im=images[x.image-1];
    assert.equal(im.via,'supplied-proxy');assert.equal(hash(Buffer.from(im.data,'base64')),x.sheetSha256);
    assert.equal(x.scorecardSha256,p.sha256);assert.equal(x.visualConfirmed,null);
    assert.equal(x.tiles[1].poseSha256,P.inspect(p,{take:x.take,venue:x.venue,cue:'reveal',fromFrame:6,limit:1}).samples[0].poseSha256);
  }
});
test('keeps held-out registration and second decoding failures distinct from story defeat',()=>{
  const {P,globals}=make(),s=galleryStory();
  s.venues.right.marks.witness[0]+=.8;
  const a=P.audition(s);assert.equal(a.selected,null);assert.equal(a.registration.right.reason,'held_out_residual');
  assert.equal(P.inspect(a,{take:'early',venue:'right'}).decision.reason,'stage-registration-refused');
  const frame=globals.performanceBridge.frame;
  // Simulate corruption introduced only on portable-key replay. Underlying
  // transfer and its own readback remain correct, so a shallow OR would pass.
  const plan=globals.performanceBridge.plan,rebuilt=new WeakSet();
  globals.performanceBridge.plan=x=>{const p=plan(x);if(x.name.endsWith(' replay'))rebuilt.add(p);return p;};
  globals.performanceBridge.frame=(p,n,o)=>{const f=frame(p,n,o);if(rebuilt.has(p)&&n===4)f.joints.signal.position[1]+=.08;return f;};
  const b=P.audition(galleryStory()),z=P.inspect(b,{take:'early',venue:'left'});
  assert.equal(b.selected,null);assert.equal(z.contacts.state,'planned');
  assert.equal(z.decision.reason,'restored-frame-witness-mismatch');assert.equal(z.recheckFailureFrame,4);assert.equal(z.decision.recheckSha256,null);
});
test('refuses forged controls, object getters and unordered cue dependencies',()=>{
  const {P}=make(),s=galleryStory(),p=P.audition(s);
  assert.throws(()=>P.inspect({...p},{take:'early',venue:'left'}),/original/);
  p.selected='late';assert.equal(P.handoff(p,{venue:'left'}).take,'early');
  const m=galleryStory();m.takes.early.limits={maxRepairKeys:9};
  assert.throws(()=>P.audition(m),/unexpected|needs all authored/);
  assert.throws(()=>P.audition(new Proxy(s,{ownKeys(){throw Error('must not run');}})),/inert data/);
  const q=galleryStory();q.cues[0].after=['linger'];assert.throws(()=>P.audition(q),/predecessors/);
});
test('takes actual PosePins export pages at a nonzero editorial origin and exact fractional rate',()=>{
  const {P,globals}=make(),s=galleryStory(),atS=f=>.25+f*1001/24000;
  s.clock={fps:'24000/1001',frames:13,firstFrame:100,sourceStartS:.25};
  for(const [id,t] of Object.entries(s.takes)){
    const seeds=t.frames.map(x=>({...x,atS:atS(Math.round(24*x.atS)),pins:[{id:'pinned_heel',joint:'heel',position:[0,-.1,.5],positionM:.001}]}));
    const solved=globals.posePins.rehearse({rig:t.rig,frames:seeds});
    assert.equal(solved.state,'planned');
    s.takes[id]=globals.posePins.keys(solved,{limit:5});
  }
  for(const x of [s.source,...Object.values(s.venues)])for(const a of Object.values(x.sockets))
    a.keys=a.keys.map(([n,v])=>[n+100,v]);
  for(const c of s.cues){c.fromFrame+=100;c.byFrame+=100;}
  const p=P.audition(s);
  assert.equal(p.selected,'early',JSON.stringify(p.cases));
  const h=P.handoff(p,{venue:'left',limit:6});
  assert.equal(h.performance.clock.firstFrame,100);
  assert.equal(h.performance.clock.den,1001);assert.equal(h.performance.clock.num,24000);
  assert.equal(h.cues.reveal.endFrame,105);
  assert.equal(h.retargetedKeys.frames[0].atS,.25);
  assert.equal(h.retargetedKeys.frames.at(-1).atS,atS(12));
});
test('public disconnected MCP finds the story workflow, independently selects, and attaches inspected negative and winning PNGs',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-story-casting-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-story-casting-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?story-casting');
  try{
    const h=await call('help',{goal:'storyCasting.audition'});assert.match(h.content.map(x=>x.text??'').join('\n'),/storyCasting\.audition/);
    const code='const p=storyCasting.audition('+JSON.stringify(galleryStory())+'); if(p.selected!=="early")return p; const h=storyCasting.handoff(p,{venue:"left"}); const x=storyCasting.review(p,{take:"late",venue:"left",frames:[5,6,9],reviewRefused:true});const y=storyCasting.review(p,{take:"early",venue:"left",frames:[5,6,9]}); return {selected:p.selected,deadline:p.ranking[0].minHeadroomFrames,accepted:h.performance.verification.checkedGuardFrames,negative:x.state,positive:y.state,negativeSha:x.sheetSha256,positiveSha:y.sheetSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"selected":\s*"early"/);assert.match(s,/"accepted":\s*26/);
    assert.match(s,/"negative":\s*"refused-comparison-review"/);assert.match(s,/"positive":\s*"rechecked-comparison-review"/);
    const images=out.content.filter(c=>c.type==='image');assert.equal(images.length,2);
    for(const im of images)assert.match(s,new RegExp(hash(Buffer.from(im.data,'base64'))));
  }finally{close();}
});
