import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as seats,authoredSupportMargin} from '../../mcp/lang/modules/seat_take.mjs';
import {readingBench} from './fixtures/seat-take.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function make(edit){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,seats])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const a=readingBench();if(edit)edit(a);
  const picked=globals.storyCasting.audition(a.source);
  assert.equal(picked.selected,'first',JSON.stringify(picked.cases));
  return {P:globals.seatTake,images:s.images,globals,picked,...a};
}
test('chooses a registered chair and authors a full seated hold and rise with independently planted soles',()=>{
  const {P,picked,brief}=make(),x=P.plan(picked,brief);
  assert.equal(x.state,'rehearsed',JSON.stringify(x));
  assert.equal(x.chair,'center_bench');
  assert.equal(x.attempts[1].diagnostics.reason,'chair-floor-pad-disagrees-with-staged-sole');
  assert.equal(x.attempts[x.chosen].kind,'corrective-seat-key');
  assert.deepEqual(x.verification,{frames:12,soleReads:24,supportReads:12,holdReads:2,releaseReads:4,legReads:48});
  const pre=P.frame(x,{frame:0}),seated=P.frame(x,{frame:6}),post=P.frame(x,{frame:11});
  assert.equal(pre.seat.phase,'clear');assert.equal(seated.seat.seated,true);assert.equal(seated.seat.heightM,0);assert.equal(post.seat.phase,'clear');
  assert.ok(pre.seat.heightM>.28&&post.seat.heightM>.28);
  assert.ok(seated.support.marginM>.05);
  assert.ok(seated.feet.left.passed&&seated.feet.right.passed&&seated.legWitness===null);
  assert.equal(x.physicalStability,null);
});
test('refuses a believable seated pelvis if an independently named leg proxy enters the authored chair apron',()=>{
  const {P,picked,brief}=make();
  brief.chairs.shift();
  brief.chairs[0].obstacles=[{id:'front_apron',min:[-.28,.06,-.21],max:[.28,.19,.02]}];
  const p=P.plan(picked,brief);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.ok(p.attempts.some(x=>x.worst.some(w=>w.code==='limb-enters-inflated-chair-volume')));
  assert.throws(()=>P.handoff(p),/whole stand/);
});
test('guards the modeled support center, exact rising geometry and lack of inherited validation',()=>{
  const {P,picked,brief}=make();
  brief.chairs.shift();brief.center.offset=[0,-.36,0];
  const p=P.plan(picked,brief);
  assert.equal(p.state,'blocked');
  assert.equal(P.frame(p,{frame:0,attempt:0}).support.passed,false);
  assert.ok(p.attempts[0].worst.some(w=>w.code==='modeled-center-outside-support'));
  assert.equal(p.inheritedStoryAuthority,false);
});
test('refuses sideways seating when floor marks and seated height still match',()=>{
  const {P,picked,brief}=make();
  brief.chairs.shift();
  Object.assign(brief.chairs[0],{yawDeg:90,feet:{left:[.16,.16],right:[.16,-.16]},obstacles:[]});
  const p=P.plan(picked,brief);
  assert.equal(p.state,'blocked');
  assert.ok(p.attempts.some(r=>r.worst.some(x=>x.code==='pelvis-does-not-meet-seat'&&x.headingDeg>89)));
  assert.ok(p.attempts.every(r=>r.diagnostics?.reason!=='chair-floor-pad-disagrees-with-staged-sole'));
});
test('keeps negative and accepted actual proxy pictures bound to their respective poses',()=>{
  const {P,picked,brief,images}=make(),x=P.plan(picked,brief);
  assert.throws(()=>P.review(x,{attempt:0,frames:[3,6,11]}),/explicit reviewFailed/);
  const a=P.review(x,{attempt:0,frames:[3,6,11],reviewFailed:true}),b=P.review(x,{frames:[3,6,11]});
  assert.equal(a.state,'failed-seat-review');assert.equal(b.state,'rehearsed-seat-review');assert.notEqual(a.sheetSha256,b.sheetSha256);
  for(const im of [a,b]){
    assert.equal(hash(Buffer.from(images[im.image-1].data,'base64')),im.sheetSha256);
    assert.equal(P.frame(x,{frame:6,attempt:im.attempt}).revisedPoseSha256,im.tiles[1].poseSha256);
  }
});
test('independent held-out rotated support rectangles match analytic signed distance',()=>{
  let seed=18776;const u=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let n=0;n<121;n++){
    const hx=.2+u(),hy=.2+u(),R=u()*2*Math.PI,C=Math.cos(R),S=Math.sin(R),dx=u()*30-15,dy=u()*30-15,
      p=([x,y])=>[x*C-y*S+dx,x*S+y*C+dy],x=(u()-.5)*3*hx,y=(u()-.5)*3*hy;
    const H=[[-hx,-hy],[-hx,hy],[hx,-hy],[hx,hy],[0,0],[0,hy]].map(p),expected=Math.min(hx-Math.abs(x),hy-Math.abs(y));
    const q=authoredSupportMargin(H,p([x,y]));
    assert.equal(q.hull.length,4);assert.ok(Math.abs(q.margin-expected)<1e-8);
  }
});
test('replays the accepted rig from its portable pages in a separately rotated fractional-clock hall',()=>{
  const X=make(({source:a,brief:b})=>{
    const f='24000/1001',degrees=42,d=degrees*Math.PI/180,C=Math.cos(d),S=Math.sin(d);
    const R=([x,y,z])=>[1+x*C-y*S,-1+x*S+y*C,z+.1];
    a.clock.fps=f;const hall=a.venues.hall;
    for(const k of Object.keys(hall.marks)){const v=hall.marks[k];hall.marks[k]=R(v);}
    for(const k of Object.keys(hall.cueMarks))hall.cueMarks[k]=R(hall.cueMarks[k]);
    hall.sockets.heel.keys=hall.sockets.heel.keys.map(([n,x])=>[n,R(x)]);
    for(const take of Object.values(a.takes))for(const w of take.frames)w.atS=Math.round(w.atS*24)*1001/24000;
    for(const c of b.chairs){c.origin=R(c.origin);c.floorZ+=.1;c.yawDeg=degrees;}
  });
  const {P,picked,brief,globals}=X,p=P.plan(picked,brief);assert.equal(p.state,'rehearsed',JSON.stringify(p));
  const h=P.handoff(p,{limit:6}),K=[...h.keys.frames];let next=h.keys.nextIndex;
  while(next!==null){const x=P.handoff(p,{fromIndex:next});K.push(...x.keys.frames);next=x.keys.nextIndex;}
  assert.equal(performanceDigest(K),h.curveSha256);
  const {sha256,...payload}=h;assert.equal(sha256,performanceDigest(payload));
  const rebuilt=globals.performanceBridge.plan({name:'Independent seated keys',take:{rig:h.keys.rig,frames:K},clock:p.clock,resample:'linear-slerp',guards:[],proxy:brief.preview});
  const f=globals.performanceBridge.frame(rebuilt,6,{joints:['root','soleL','soleR']});
  assert.equal(f.clock.editorial.timeNumerator,6006);assert.equal(f.clock.editorial.timeDenominator,24000);
  assert.equal(f.poseSha256,P.frame(p,{frame:6}).revisedPoseSha256);
  assert.ok(Math.abs(f.joints.soleL.position[2]-.1)<.018);
  assert.ok(Math.abs(f.joints.soleR.position[2]-.1)<.018);
});
test('public MCP rehearses a previously standing performer and refuses a real obstruction with no game calls',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-seat-take-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-seat-take-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?seat-take');
  try{
    const h=await call('help',{goal:'seatTake.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/seatTake\.plan/);
    const w=readingBench(),code='const a=storyCasting.audition('+JSON.stringify(w.source)+');const o='+JSON.stringify(w.brief)+';const p=seatTake.plan(a,o);if(p.state!=="rehearsed")return p;const h=seatTake.handoff(p,{limit:6});const m=seatTake.review(p,{frames:[0,6,11]});o.chairs.shift();o.chairs[0].obstacles=[{id:"front",min:[-.28,.06,-.21],max:[.28,.19,.02]}];const b=seatTake.plan(a,o);return {state:h.state,chair:h.chair,height:seatTake.frame(p,{frame:6}).seat.heightM,negative:b.state,apron:b.attempts.some(x=>x.worst.some(r=>r.code==="limb-enters-inflated-chair-volume")),sha:m.sheetSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"chair":\s*"center_bench"/);assert.match(s,/"negative":\s*"blocked"/);
    assert.match(s,/"apron":\s*true/);const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,1);
    assert.match(s,new RegExp(hash(Buffer.from(im[0].data,'base64'))));
  }finally{close();}
});
