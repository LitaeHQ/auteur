import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as play} from '../../mcp/lang/modules/playblast.mjs';
import {install as sole} from '../../mcp/lang/modules/sole_transfer.mjs';
import {install as stair,authoredSolidGap} from '../../mcp/lang/modules/stair_take.mjs';
import {grateSteps} from './fixtures/stair-take.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
function make(opt){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,play,sole,stair])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const x=grateSteps(opt),p=globals.storyCasting.audition(x.rig);
  assert.ok(p.selected,JSON.stringify(p));
  return {T:globals.stairTake,p,images:s.images,...x,globals};
}
const close=(a,b,e=2e-6)=>assert.ok(Math.abs(a-b)<=e,`expected ${a} within ${e} of ${b}`);
test('crosses three uneven modeled pads: too low hits a bar, too high cannot fit, next bounded take passes',()=>{
  const {T,p,brief}=make(),x=T.plan(p,brief),i=T.inspect(x);
  assert.equal(x.state,'rehearsed',JSON.stringify(i));assert.equal(x.chosen,1);
  assert.deepEqual(x.attempts[x.chosen].choices,['raised','normal','normal']);
  assert.equal(i.stepSweeps[0].blockingWitness.box,'bar');close(i.stepSweeps[0].blockingWitness.separatingGapM,-.068);
  assert.equal(i.stepSweeps[1].state,'planned');
  const over=T.inspect(x,{attempt:0});
  assert.equal(over.reason,'articulated-two-foot-refit-refused');
  assert.ok(over.failures.some(z=>z.missedPins.includes('left_toe')));
  assert.deepEqual(x.verification.counts,{exactFrames:45,continuousIntendedSweeps:3,shoeFrames:90,plantedFrames:57,airborneFrames:33,
    soleTerrainChecks:450,wholeSoleInsideChecks:228,partnerSolidChecks:45,frozenLocalReads:270,releasedRateReads:264});
  assert.equal(x.realizedBetweenFrames,null);
  for(const [f,k,y,z,pad] of [[14,'left',-.14,.12,'step1'],[28,'right',.14,.20,'step2'],[42,'left',-.14,.32,'step3']]){
    const v=T.frame(x,{frame:f});
    assert.equal(v.state,'modeled');assert.equal(v.feet[k].designatedPad,pad);assert.deepEqual(v.support,['left','right']);
    close(v.feet[k].realizedSole[1],y,1e-5);close(v.feet[k].realizedSole[2],z,.005);
  }
  const t=T.frame(x,{frame:8});assert.deepEqual(t.support,['right']);assert.equal(t.feet.left.phase,'travel');
  close(t.feet.left.desiredSole[0],.14);close(t.feet.left.desiredSole[2],.305);
  assert.ok(t.feet.left.soleCorners.every(q=>q[2]>.285));assert.equal(t.feet.left.nearestTerrain.box,'bar');
  const {sha256,...value}=x;assert.equal(sha256,performanceDigest(value));
});
test('retains the clearance model’s real refusal and refuses over-budget unresolved IK alternatives',()=>{
  const {T,p,brief}=make(),q=structuredClone(brief);q.moves[0].takes.length=1;
  const x=T.plan(p,q);assert.equal(x.reason,'step-without-continuous-intent-clearance');assert.equal(x.stepBlock,'over_bar');
  assert.equal(T.inspect(x).stepSweeps[0].blockingWitness.box,'bar');
  assert.throws(()=>T.handoff(x),/complete authored staircase take/);
  const y=structuredClone(brief);y.limits.combinations=1;
  const a=T.plan(p,y);assert.equal(a.reason,'combination-search-budget');assert.equal(a.search.budgetHit,true);
  assert.equal(T.inspect(a).reason,'articulated-two-foot-refit-refused');
});
test('keeps negative sampled fitted motion inspectable and refuses to release it',()=>{
  const {T,p,brief,images}=make(),q=structuredClone(brief);q.limits.jointRateDegS=120;
  const x=T.plan(p,q),a=T.inspect(x,{attempt:1});
  assert.equal(x.state,'blocked');assert.equal(a.reason,'realized-pose-audit-refused');
  assert.ok(a.failures.some(v=>v.code==='sampled-released-joint-rate'));
  assert.throws(()=>T.review(x,{attempt:1,frames:[8]}),/reviewFailed/);
  const r=T.review(x,{attempt:1,reviewFailed:true,frames:[3,8,14]});
  assert.equal(r.state,'refused-stair-review');assert.equal(sha(Buffer.from(images.at(-1).data,'base64')),r.sheetSha256);
  assert.throws(()=>T.handoff(x),/complete authored staircase take/);
});
test('models an authored toe pitch and heading change with both orthogonal foot directions checked',()=>{
  const {T,p,brief}=make(),q=structuredClone(brief);
  q.moves[0].to.yawDeg=12;
  q.moves[0].takes[2].pitchDeg=4;
  q.controls.ankleL.push({axis:[0,0,1],minDeg:-33,maxDeg:33});
  const x=T.plan(p,q);
  assert.equal(x.state,'rehearsed',JSON.stringify(T.inspect(x)));
  const mid=T.frame(x,{frame:8}),v=mid.feet.left;
  assert.ok(Math.max(...v.soleCorners.map(a=>a[2]))-Math.min(...v.soleCorners.map(a=>a[2]))>.006);
  const a=T.frame(x,{frame:14,joints:['soleL']}),[i,j,k,w]=a.joints.soleL.quatXYZW;
  const yaw=Math.atan2(2*(i*j+k*w),1-2*(j*j+k*k))*180/Math.PI;
  close(yaw,12,.9);assert.ok(v.toeErrorDeg<1.75&&v.normalErrorDeg<1.75);
});
test('refuses a pad with room for the center but not for the whole sole',()=>{
  const {T,p,brief}=make(),q=structuredClone(brief);q.terrain.step1.min[1]=-.18;q.terrain.step1.max[1]=-.10;
  const x=T.plan(p,q);assert.equal(x.reason,'step-without-continuous-intent-clearance');
  const i=T.inspect(x);assert.ok(i.stepSweeps.slice(0,3).every(v=>v.reason==='whole-sole-outside-pad-inset'));
});
test('only exclusive leg ancestors may be released, with no overlapping aerial intervals',()=>{
  const {T,p,brief}=make(),q=structuredClone(brief),v=structuredClone(brief);
  q.controls.torso=q.controls.hipL;assert.throws(()=>T.plan(p,q),/exclusive to one leg/);
  v.moves[1].fromFrame=v.moves[0].landFrame-1;assert.throws(()=>T.plan(p,v),/first takeoff frame/);
  const x=T.plan(p,brief);assert.throws(()=>T.frame(structuredClone(x),{frame:7}),/original StairTake/);
});
test('portable fitted keys independently reopen at a different stage orientation and exact fractional clock',()=>{
  const v={yaw:90,origin:[3.8,-2.2,.31],first:37,fps:'24000/1001'}, {T,p,brief,globals}=make(v),x=T.plan(p,brief);
  assert.equal(x.state,'rehearsed',JSON.stringify(T.inspect(x)));
  let h,j=0;const frames=[];
  do{
    h=T.handoff(x,{fromIndex:j,limit:5});frames.push(...h.take.frames);j=h.take.nextIndex;
    const {sha256,...data}=h;assert.equal(sha256,performanceDigest(data));
  }while(j!==null);
  assert.equal(frames.length,45);assert.equal(performanceDigest(frames),h.keysSha256);
  const Y=globals.performanceBridge.plan({name:brief.name,take:{rig:h.take.rig,frames},clock:h.clock,proxy:brief.proxy});
  assert.equal(Y.package.sha256,h.performanceSha256);
  for(const [index,name,pos] of [[14,'soleL',[3.94,-1.84,.43]],[28,'soleR',[3.66,-1.575,.51]],[42,'soleL',[3.94,-1.25,.63]]]){
    const f=index+v.first,K=globals.performanceBridge.frame(Y,f,{joints:[name,'torso']});
    assert.deepEqual(K.clock.editorial,{timeNumerator:f*1001,timeDenominator:24000});
    for(const [i,t] of K.joints[name].position.entries())close(t,pos[i],.005);
    const alpha=index/44,expected=[0,0,Math.sin((alpha*8)*Math.PI/360),Math.cos((alpha*8)*Math.PI/360)];
    frames[index].rotations.torso.forEach((v,i)=>close(v,expected[i],2e-7));
  }
});
test('independent held-out separating-axis oracle compares congruent solids under changed basis',()=>{
  for(let i=0;i<137;i++){
    const a=i*.347,C=Math.cos(a),S=Math.sin(a),A=[[C,S,0],[-S,C,0],[0,0,1]],d=[Math.sin(i*.65)*.32,Math.cos(i*.21)*.55,Math.sin(i*.37)*.27];
    const h=[.081,.14,.062],g=[.083,.095,.105],centre=[.31,-.27,.13];
    function shape(c,r){
      return {A,vertices:[-1,1].flatMap(a=>[-1,1].flatMap(b=>[-1,1].map(z=>
        c.map((u,k)=>u+a*r[0]*A[0][k]+b*r[1]*A[1][k]+z*r[2]*A[2][k]))))};
    }
    const q=centre.map((v,k)=>v+A[0][k]*d[0]+A[1][k]*d[1]+A[2][k]*d[2]),expected=Math.max(...d.map((v,k)=>Math.abs(v)-h[k]-g[k]));
    close(authoredSolidGap(shape(centre,h),shape(q,g)),expected,2e-12);
  }
});
test('real disconnected public language fits and renders the entire virtual sequence without game requests',async()=>{
  const old=Object.fromEntries(['AUTEUR_PIPE','AUTEUR_DATA','AUTEUR_BENCH'].map(k=>[k,process.env[k]]));
  process.env.AUTEUR_PIPE='absent-stair-take-'+randomUUID();process.env.AUTEUR_DATA='/tmp/absent-stair-take-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?stair-disconnected-v1');
  try{
    const b=JSON.stringify(grateSteps()),r=await call('run',{code:`const x=${b};
const c=storyCasting.audition(x.rig),p=stairTake.plan(c,x.brief);
if(p.state!=="rehearsed")return p;
const i=stairTake.inspect(p,{attempt:0}),v=stairTake.frame(p,{frame:8});
const a=stairTake.review(p,{frames:[3,8,14,42]});
const h=stairTake.handoff(p,{limit:1});
return JSON.stringify({state:p.state,counts:h.verification.counts,a:{hash:a.sheetSha256,tiles:a.tiles.map(x=>x.frame)},
rejected:i.reason,bar:i.stepSweeps[0].blockingWitness.box,support:v.support,proof:h.keysSha256});`});
    assert.equal(r._meta.requests,0);
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(msg.startsWith('=> '),msg);assert.doesNotMatch(msg,/truncated/);
    const p=JSON.parse(JSON.parse(msg.slice(3,msg.lastIndexOf('\n('))));
    assert.equal(p.state,'rehearsed');assert.equal(p.bar,'bar');assert.equal(p.rejected,'articulated-two-foot-refit-refused');
    assert.deepEqual(p.support,['right']);assert.deepEqual(p.a.tiles,[3,8,14,42]);
    const image=r.content.find(c=>c.type==='image');assert.equal(image.mimeType,'image/png');
    assert.equal(sha(Buffer.from(image.data,'base64')),p.a.hash);assert.equal(p.counts.exactFrames,45);
  }finally{close();for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
