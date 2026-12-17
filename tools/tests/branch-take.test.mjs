import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as play} from '../../mcp/lang/modules/playblast.mjs';
import {install as branch} from '../../mcp/lang/modules/branch_take.mjs';
import {rehearsal} from './fixtures/branch-take.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
function make(opt,edit){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,play,branch])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const x=rehearsal(opt);if(edit)edit(x);
  const cast=q=>{const r=globals.storyCasting.audition(q);assert.ok(r.selected,JSON.stringify(r));return r;};
  const m=cast(x.master), b={left:cast(x.left),right:cast(x.right)},T=globals.branchTake;
  return {T,m,b,images:s.images,...x,globals};
}
test('chooses a genuinely distinct callback at the matching source phase and rejoins an unchanged master',()=>{
  const {T,m,b,brief}=make(),x=T.plan(m,b,brief);
  assert.equal(x.state,'rehearsed',JSON.stringify({x,t:T.inspect(x,{branch:'left',trial:2}),u:T.inspect(x,{branch:'right',trial:0})}));
  assert.deepEqual(x.selected,{left:2,right:0});
  assert.equal(T.inspect(x,{branch:'left',trial:0}).witnesses.some(v=>v.code==='distinct-callback-hold-missing'),true);
  assert.ok(T.inspect(x,{branch:'left',trial:1}).witnesses.some(v=>v.code==='seam-velocity-break'));
  assert.deepEqual(x.branches.left[2].call,{start:8,end:10});
  assert.deepEqual(x.branches.right[0].call,{start:9,end:11});
  assert.deepEqual(T.inspect(x,{branch:'left'}).counts,{exactFrames:20,protectedReads:40,outsideReads:40,rateReads:38,seamReads:4,independentWorldReads:100});
  for(const branch of ['left','right'])for(const frame of [0,2,3,16,17,19]){
    const a=T.frame(x,{branch,frame,joints:['heel','cuff','aim']}),c=T.frame(x,{frame,joints:['heel','cuff','aim']});
    assert.deepEqual(a.joints,c.joints);assert.equal(a.poseSha256,c.poseSha256);assert.equal(a.sourceFrame,null);assert.equal(a.weight,0);
  }
  const a=T.frame(x,{branch:'left',frame:8,joints:['cuff','heel']});
  assert.equal(a.sourceFrame,8);assert.equal(a.weight,1);assert.equal(a.joints.heel.position[2],0);
  assert.ok(Math.hypot(...a.joints.cuff.position.map((p,i)=>p-brief.branches.left.cue.target[i]))<1e-7);
  const {sha256,...payload}=x;assert.equal(sha256,performanceDigest(payload));
});
test('refuses subtle false alternatives even when both branches are individually valid',()=>{
  const {T,m,b,brief}=make(),q=structuredClone(brief);
  q.branches.right=structuredClone(q.branches.left);
  const p=T.plan(m,{left:b.left,right:b.left},q);
  assert.equal(p.reason,'no-mutually-distinct-branch-set');
  assert.equal(T.inspect(p,{branch:'left',trial:2}).state,'candidate');
  assert.equal(T.inspect(p,{branch:'right',trial:2}).state,'candidate');
  assert.ok(p.verification.failedPairs.some(v=>v.actor==='left'&&v.confusedWith==='right'&&v.window.start===8));
  assert.throws(()=>T.handoff(p,{branch:'right'}),/all alternate choices must pass/);
});
test('backtracks past an individually valid alternate that accidentally performs the first branch’s signal',()=>{
  const {T,m,b,brief}=make(undefined,x=>{
    for(const t of Object.values(x.right.takes)){
      t.frames=[[0,0],[8,0],[10,58],[11,58],[13,-54],[17,-54],[19,0]].map(([f,a])=>({
        atS:f/24,root:[0,0,1],rotations:{wrist:[0,0,Math.sin(a*Math.PI/360),Math.cos(a*Math.PI/360)]}
      }));
    }
    x.brief.edit=[4,18];
    x.brief.branches.right.trials=[{start:6,enter:2,leave:2},{start:3,enter:2,leave:2}];
    x.brief.branches.right.cue.window=[12,16];
    x.brief.limits={maxSpeedMps:22,maxAngularDegS:1550,seamSpeedMps:12,seamAngularDegS:500};
  });
  const p=T.plan(m,b,brief);
  assert.equal(p.state,'rehearsed',JSON.stringify({p,t:T.inspect(p,{branch:'right',trial:0}),u:T.inspect(p,{branch:'right',trial:1})}));
  assert.deepEqual(p.selected,{left:2,right:1});
  assert.equal(T.inspect(p,{branch:'right',trial:0}).state,'candidate');
  assert.ok(p.verification.failedPairs.some(v=>v.actor==='right'&&v.trial===0&&v.confusedWith==='left'));
});

test('refuses an unavailable handedness rig and never trades a protected landmark for a successful cue',()=>{
  const {T,m,b,brief}=make(undefined,x=>Object.values(x.right.takes).forEach(t=>{t.rig.cuff.offset=[.39,0,0];}));
  const p=T.plan(m,b,brief);
  assert.equal(T.inspect(p,{branch:'right',trial:0}).reason,'incompatible-authored-rig-or-clock');
  assert.throws(()=>T.review(p,{branch:'right',frames:[9],reviewFailed:true}),/no preview geometry/);
  const a=make(),q=structuredClone(a.brief);q.protect=[{joint:'cuff',positionM:.015,angleDeg:2}];
  const failure=a.T.plan(a.m,a.b,q);
  assert.equal(failure.state,'blocked');
  const why=a.T.inspect(failure,{branch:'left',trial:2});
  assert.deepEqual(why.call,{start:8,end:10});
  assert.ok(why.witnesses.some(v=>v.code==='protected-world-position'));
  assert.throws(()=>a.T.handoff(failure,{branch:'left'}),/all alternate choices/);
});
test('independent forward kinematics reconstructs exact paged keys in three rotated unknown stages and three clocks',()=>{
  const options=[{yaw:-118,origin:[3,2,.22],first:37,fps:'24000/1001',pitch:true},{yaw:91,origin:[-4.1,.3,.1],first:0,fps:'25/1'},
    {yaw:172,origin:[12,-9,2],first:51,fps:'30000/1001'}];
  for(const v of options){
    const {T,m,b,brief,globals}=make(v),p=T.plan(m,b,brief);
    assert.equal(p.state,'rehearsed',JSON.stringify(p));
    for(const [branch,at,localAngle] of [['left',8,58],['right',9,-54]]){
      const parts=[],h=T.handoff(p,{branch,limit:4});
      let next=0;
      do{
        const q=T.handoff(p,{branch,limit:4,fromIndex:next}),{sha256,...payload}=q;assert.equal(sha256,performanceDigest(payload));
        parts.push(...q.take.frames);next=q.take.nextIndex;
      }while(next!==null);
      assert.equal(parts.length,20);assert.equal(performanceDigest(parts),h.keysSha256);
      assert.equal(p.verification.proofs[branch].keysSha256,h.keysSha256);
      assert.equal(p.verification.proofs[branch].evidenceSha256,h.evidenceSha256);
      const replay=globals.performanceBridge.plan({name:brief.name,take:{rig:h.take.rig,frames:parts},clock:h.clock,proxy:brief.proxy});
      assert.equal(replay.package.sha256,h.performanceSha256);
      const f=at+v.first,atVisible=T.frame(p,{branch,frame:f,joints:['cuff']}),r=globals.performanceBridge.frame(replay,f,{joints:['cuff']});
      const [num,den]=v.fps.split('/').map(Number),theta=(v.yaw+(v.pitch?0:localAngle))*Math.PI/180,turn=localAngle*Math.PI/180;
      const L=.44*(v.pitch?Math.cos(turn):1);
      const expected=[v.origin[0]+L*Math.cos(theta),v.origin[1]+L*Math.sin(theta),v.origin[2]+1.23-(v.pitch?.44*Math.sin(turn):0)];
      assert.deepEqual(atVisible.clock.editorial,{timeNumerator:f*den,timeDenominator:num});
      assert.ok(Math.hypot(...r.joints.cuff.position.map((a,i)=>a-expected[i]))<3e-7);
      assert.ok(parts.every(z=>Object.values(z.rotations).every(q=>Math.abs(Math.hypot(...q)-1)<1e-10)));
      assert.ok(atVisible.alternatePoseSha256);
    }
  }
});
test('rejects fake plan handles, getters, and missing phase samples without rendering',()=>{
  const {T,m,b,brief,images}=make(),x=T.plan(m,b,brief);
  assert.throws(()=>T.handoff(structuredClone(x),{branch:'left'}),/original/);
  let called=false;const s={left:b.left,get right(){called=true;return b.right;}};
  assert.throws(()=>T.plan(m,s,brief),/accessor/);assert.equal(called,false);
  const q=structuredClone(brief); q.branches.left.trials[0].start=18;
  const p=T.plan(m,b,q);
  assert.equal(T.inspect(p,{branch:'left',trial:0}).reason,'alternate-frame-or-custody-unavailable');
  assert.equal(images.length,0);
});
test('actual disconnected MCP keeps the same supplied view for left, right, and failed phase',async()=>{
  const old=Object.fromEntries(['AUTEUR_PIPE','AUTEUR_DATA','AUTEUR_BENCH'].map(k=>[k,process.env[k]]));
  process.env.AUTEUR_PIPE='absent-branch-take-'+randomUUID();process.env.AUTEUR_DATA='/tmp/absent-branch-take-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?branch-disconnected-v1');
  try{
    const b=JSON.stringify(rehearsal()),r=await call('run',{code:`const x=${b};
const m=storyCasting.audition(x.master),l=storyCasting.audition(x.left),r=storyCasting.audition(x.right);
const p=branchTake.plan(m,{left:l,right:r},x.brief);
if(p.state!=="rehearsed")return p;
const a=branchTake.review(p,{branch:"left",frames:[3,8,16]}),d=branchTake.review(p,{branch:"right",frames:[3,9,16]});
const z=branchTake.review(p,{branch:"left",trial:0,reviewFailed:true,frames:[3,8,16]});
const h=branchTake.handoff(p,{branch:"left",limit:1});
return JSON.stringify({state:p.state,counts:h.verification,a:{state:a.state,hash:a.sheetSha256,tiles:a.tiles},d:{state:d.state,hash:d.sheetSha256},z:{state:z.state,hash:z.sheetSha256},proof:h.keysSha256});`});
    assert.equal(r._meta.requests,0);
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(msg.startsWith('=> '),msg);assert.doesNotMatch(msg,/truncated/);
    const p=JSON.parse(JSON.parse(msg.slice(3,msg.lastIndexOf('\n('))));
    assert.equal(p.state,'rehearsed');assert.equal(p.a.state,'rehearsed-branch-review');assert.equal(p.z.state,'refused-branch-review');
    assert.equal(new Set([p.a.hash,p.d.hash,p.z.hash]).size,3);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,3);
    for(const [i,v] of [p.a,p.d,p.z].entries()){
      assert.equal(images[i].mimeType,'image/png');assert.equal(sha(Buffer.from(images[i].data,'base64')),v.hash);
    }
    assert.equal(p.a.tiles[1].frame,8);assert.equal(p.counts.seamReads,4);
  }finally{close();for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
