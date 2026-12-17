import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as marks} from '../../mcp/lang/modules/landmarks.mjs';
import {install as story} from '../../mcp/lang/modules/pose_storyboard.mjs';
import {openingCurtain} from './fixtures/pose-storyboard.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function make(opt){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,marks,story])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const x=openingCurtain(opt),a=globals.storyCasting.audition(x.rig);
  assert.ok(a.selected,JSON.stringify(a));return {Q:globals.poseStoryboard,a,...x,images:s.images,globals};
}
function simpleRgbPNG(buf){
  const W=buf.readUInt32BE(16),H=buf.readUInt32BE(20),parts=[];
  assert.equal(buf[25],2);
  for(let n=8;n<buf.length;){
    const l=buf.readUInt32BE(n),type=buf.toString('ascii',n+4,n+8);
    if(type==='IDAT')parts.push(buf.subarray(n+8,n+8+l));
    n+=12+l;
  }
  const bytes=inflateSync(Buffer.concat(parts));assert.equal(bytes.length,H*(3*W+1));
  assert.ok(Array.from({length:H},(_,y)=>bytes[y*(3*W+1)]).every(x=>x===0));
  return {W,H,pixel:(x,y)=>bytes.subarray(y*(W*3+1)+x*3+1,y*(W*3+1)+x*3+4).toString('hex')};
}
test('same two fit drawings yield identical rig keys; a wrong independent sketch cannot steer the pose',()=>{
  const {Q,a,brief,expected}=make(),x=Q.plan(a,brief);
  assert.equal(x.state,'rehearsed',JSON.stringify(Q.inspect(x,{board:'open'})));assert.equal(x.chosen,'open');
  assert.deepEqual(x.fittedViews,['front','side']);assert.equal(x.heldOutView,'witness');
  const positive=Q.inspect(x,{board:'open'}),bad=Q.inspect(x,{board:'misread'});
  assert.equal(positive.fitMarkSha256,bad.fitMarkSha256);
  const err=bad.failures.find(x=>x.code==='withheld-storyboard-view-disagrees');
  assert.equal(err.frame,8);assert.equal(err.view,'witness');assert.ok(err.errorPx>8.9);
  assert.ok(bad.failures.some(x=>x.code==='painted-marker-not-verifiable'&&x.visiblePixels>0));
  assert.deepEqual(x.verification.counts,{exactFrames:16,independentWorldJointReads:112,protectedWorldReads:32,
    frozenLocalReads:82,drawnFrames:3,projectedMarks:18,decodedMarkers:18});
  for(const [i,f] of [5,8,11].entries()){
    const b=Q.frame(x,{frame:f,board:'misread'}),g=Q.frame(x,{frame:f,board:'open'});
    assert.equal(b.poseSha256,g.poseSha256);
    for(const n of ['wrist','finger']){
      assert.ok(dist(g.marks[n].world,expected[i].truePoints[n])<.006);
      assert.ok(Object.values(g.marks[n].views).every(v=>v.raster.passed));
    }
  }
  const {sha256,...doc}=x;assert.equal(sha256,performanceDigest(doc));
});
test('withholds an occluded marker even when every projected center matches the drawings',()=>{
  const {Q,a,brief,expected,images}=make(),q=structuredClone(brief);q.boards=q.boards.slice(1);
  const pos=q.views.front.pos,point=expected[1].truePoints.finger,C=pos.map((v,i)=>v+(point[i]-v)*.54);
  q.proxy.boxes.flat={min:C.map(v=>v-.095),max:C.map(v=>v+.095),colour:'#ff5349'};
  const x=Q.plan(a,q),t=Q.inspect(x);
  assert.equal(x.state,'blocked');assert.equal(t.reason,'actual-authored-raster-audit-failed');
  assert.ok(t.failures.some(v=>v.frame===8&&v.view==='front'&&v.marker==='finger'&&v.visiblePixels===0&&v.projectedPixels>=3));
  assert.ok(!t.failures.some(v=>v.code==='fitted-view-projection-missed'));
  const r=Q.frame(x,{frame:8,board:'open'});assert.equal(r.state,'blocked');
  assert.ok(r.marks.finger.views.front.errorPx<.1);assert.equal(r.marks.finger.views.front.raster.visiblePixels,0);
  assert.throws(()=>Q.review(x,{view:'front'}),/reviewFailed/);
  const y=Q.review(x,{view:'front',reviewFailed:true});assert.equal(y.state,'refused-storyboard-review');
  assert.ok(images.at(-1).note.startsWith('UNCLEARED'));
  assert.throws(()=>Q.handoff(x),/complete storyboard proof/);
});
test('rejects degenerate correspondence, projected poses that would break protected context, and untrusted handles',()=>{
  const {Q,a,brief}=make(),q=structuredClone(brief);q.boards=q.boards.slice(1);
  q.views.side.pos=q.views.front.pos;
  assert.throws(()=>Q.plan(a,q),/cannot reuse one optical center/);
  q.views.side=brief.views.side;q.boards[0].marks[0].points.wrist.side[1]+=16;
  const poor=Q.plan(a,q);assert.equal(Q.inspect(poor).reason,'unreliable-fit-view-geometry');
  q.boards=structuredClone(brief.boards.slice(1));q.protect=[{joint:'hand',angleDeg:.3,positionM:.002}];
  const blocked=Q.plan(a,q);assert.equal(Q.inspect(blocked).reason,'bounded-articulated-refit-refused');
  const {Q:B,a:v,brief:w}=make(),y=B.plan(v,w);
  assert.throws(()=>B.frame(structuredClone(y),{frame:5}),/original PoseStoryboard/);
});
test('independently decoded PNG agrees pixel-for-pixel with all three role receipts without inventing capture',()=>{
  const {Q,a,brief,images}=make(),p=Q.plan(a,brief);
  assert.equal(images.length,0);
  for(const view of ['front','side','witness']){
    const r=Q.review(p,{view}),b=Buffer.from(images.at(-1).data,'base64'),img=simpleRgbPNG(b);
    assert.equal(sha(b),r.sheetSha256);
    for(const t of r.tiles)for(const k of ['wrist','finger']){
      let n=0;
      for(let y=0;y<96;y++)for(let x=0;x<150;x++)if(img.pixel(x+t.xy[0],y+t.xy[1])===brief.markers[k].colour.slice(1))n++;
      assert.equal(n,t.marks[k].visiblePixels);assert.ok(n>=3);
    }
  }
  assert.equal(p.visualConfirmed,null);assert.equal(p.betweenFrames,null);
});
test('reopens exact paged keys on a rotated, tilted, nonzero 24000/1001 stage and preserves the original outside edit',()=>{
  const opt={yaw:125,first:73,origin:[3,-7,.42],fps:'24000/1001',pitch:-16};
  const {Q,a,brief,expected,globals}=make(opt),p=Q.plan(a,brief);
  assert.equal(p.state,'rehearsed',JSON.stringify(Q.inspect(p,{board:'open'})));
  let h,j=0;const frames=[];
  do{
    h=Q.handoff(p,{fromIndex:j,limit:4});frames.push(...h.take.frames);j=h.take.nextIndex;
    const {sha256,...data}=h;assert.equal(sha256,performanceDigest(data));
  }while(j!==null);
  assert.equal(performanceDigest(frames),h.keysSha256);
  const X=globals.performanceBridge.plan({name:brief.name,take:{rig:h.take.rig,frames},clock:h.clock,proxy:h.replayProxy});
  assert.equal(X.package.sha256,h.performanceSha256);
  for(const [i,f] of [78,81,84].entries()){
    const b=globals.performanceBridge.frame(X,f,{joints:['hand','heel','neck']});
    assert.deepEqual(b.clock.editorial,{timeNumerator:f*1001,timeDenominator:24000});
    assert.ok(dist(b.joints.hand.position,expected[i].truePoints.wrist)<.007);
  }
  for(const f of [73,75,86,88]){
    const a=Q.frame(p,{frame:f,master:true,joints:['heel','hand','neck']}),b=Q.frame(p,{frame:f,joints:['heel','hand','neck']});
    assert.deepEqual(a.joints,b.joints);assert.equal(a.poseSha256,b.poseSha256);
  }
});
test('real disconnected public language verifies independent sketch, actual proxy pixels and portable authored keys',async()=>{
  const old=Object.fromEntries(['AUTEUR_PIPE','AUTEUR_DATA','AUTEUR_BENCH'].map(k=>[k,process.env[k]]));
  process.env.AUTEUR_PIPE='absent-storyboard-'+randomUUID();process.env.AUTEUR_DATA='/tmp/absent-storyboard-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?pose-storyboard-disconnected-v1');
  try{
    const b=JSON.stringify(openingCurtain()),r=await call('run',{code:`const x=${b};
const c=storyCasting.audition(x.rig),p=poseStoryboard.plan(c,x.brief);
if(p.state!=="rehearsed")return p;
const i=poseStoryboard.inspect(p,{board:"misread"}),v=poseStoryboard.frame(p,{frame:8});
const a=poseStoryboard.review(p,{view:"witness"}),h=poseStoryboard.handoff(p,{limit:1});
return JSON.stringify({state:p.state,counts:h.verification.counts,hash:a.sheetSha256,wrong:i.failures[0],
tile:a.tiles[1].marks.finger,truth:v.marks.finger.views.witness.raster});`});
    assert.equal(r._meta.requests,0);
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(msg.startsWith('=> '),msg);assert.doesNotMatch(msg,/truncated/);
    const p=JSON.parse(JSON.parse(msg.slice(3,msg.lastIndexOf('\n('))));
    assert.equal(p.state,'rehearsed');assert.equal(p.wrong.code,'withheld-storyboard-view-disagrees');
    assert.deepEqual(p.tile,p.truth);assert.equal(p.truth.passed,true);
    const image=r.content.find(c=>c.type==='image');assert.equal(image.mimeType,'image/png');
    assert.equal(sha(Buffer.from(image.data,'base64')),p.hash);assert.equal(p.counts.decodedMarkers,18);
  }finally{close();for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
