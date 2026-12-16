import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as poses} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
const a=(()=>{const globals={},s={images:[]};for(const fn of [stage,poses,bridge,transfer])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  return {tool:globals.setPerformance,images:s.images};})();
const P=a.tool, near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
const ax=d=>[0,0,Math.sin(d*Math.PI/360),Math.cos(d*Math.PI/360)],axis=[0,0,1],
  point=([x,y,z])=>[3-y,2+x,z+.1];
function spec(){
  const rig={root:{parent:null},shoulder:{parent:'root',offset:[0,0,0]},elbow:{parent:'shoulder',offset:[.4,0,0]},
    hand:{parent:'elbow',offset:[.35,0,0]},heel:{parent:'root',offset:[0,-.1,-.8]}};
  const W=[.75*Math.cos(Math.PI/6),.05*Math.sin(Math.PI/6),1.3], F=[0,-.1,.5],W2=point(W),F2=point(F);
  const targetRig=structuredClone(rig);targetRig.elbow.offset=[.44,0,0];targetRig.hand.offset=[.36,0,0];
  for(const name of ['shoulder','elbow','hand'])targetRig[name].axes=[{axis,minDeg:-105,maxDeg:105}];
  const box={torso:{joint:'root',min:[-.13,-.11,-.26],max:[.13,.11,.26]},palm:{joint:'hand',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#60ad48'}};
  const frame=(atS)=>({atS,root:[0,0,1.3],rotations:{shoulder:ax(30),elbow:ax(-60),hand:ax(30)}});
  return {name:'Opposite gallery handle',clock:{fps:'24/1',frames:13},
    match:{marks:{apron:{from:[0,0,0],to:point([0,0,0])},wing:{from:[3,0,0],to:point([3,0,0])},
      back:{from:[0,2,0],to:point([0,2,0])},witness:{from:[3,2,0],to:point([3,2,0]),check:true}}},
    source:{take:{rig,frames:[frame(0),frame(.5)]},sockets:{handle:{keys:[[0,W],[12,W]],toward:[1,0,0]},
      heel:{keys:[[0,F],[12,F]]}},proxy:{roles:box,view:{pos:[1,-4,2],target:[0,0,1],fov:48}}},
    destination:{rig:targetRig,sockets:{handle:{keys:[[0,[W2[0],W2[1]+.02,W2[2]]],[6,[W2[0],W2[1]+.12,W2[2]]],[12,[W2[0],W2[1]+.02,W2[2]]]],toward:[0,1,0]},
      heel:{keys:[[0,F2],[12,F2]]}},proxy:{roles:box,view:{pos:[5,-2,2],target:[3,2,1.2],fov:48}}},
    contacts:[{id:'palm_seat',joint:'hand',socket:'handle',positionM:.013,localDirection:[1,0,0],angleDeg:2},
      {id:'heel_hold',joint:'heel',socket:'heel',positionM:.006}]};
}
test('uses held-out stage registration and repairs a witnessed interior-frame slip across independently specified sets',()=>{
  const p=P.plan(spec());
  assert.equal(p.state,'planned',JSON.stringify({reason:p.reason,extra:p.extra,attempts:p.attempts}));
  near(p.registration.transform.yawDeg,90);near(p.registration.checks[0].errorM,0);
  assert.deepEqual(p.repairKeys,[6]);
  assert.deepEqual(p.attempts.map(x=>[x.kind,x.state]),[
    ['registered-seed','blocked'],['retargeted-key-contacts','blocked'],['mid-frame-correction','planned']]);
  assert.equal(p.sourcePackage.verification.failedGuards,0);
  assert.equal(p.destinationPackage.verification.failedGuards,0);
  assert.equal(p.destinationPackage.verification.checkedGuardFrames,26);
  assert.equal(p.runtimeContact,null);
  const before=P.frame(p,6,{attempt:1,joints:['hand','heel']}),after=P.frame(p,6,{joints:['hand','heel']});
  assert.ok(before.guards.find(x=>x.id==='palm_seat').positionErrorM>.08);
  assert.ok(after.guards.every(g=>g.passed));
  near(after.joints.heel.position[0],3.1);
  near(after.joints.heel.position[1],2);
  const handoff=P.handoff(p);assert.equal(handoff.destinationPackage.sha256,p.destinationPackage.sha256);
  assert.deepEqual(handoff.retargetedKeys.frames.map(x=>x.atS),[0,.25,.5]);
  const {sha256,...receipt}=p;assert.equal(performanceDigest(receipt),sha256);
});

test('retains failed and repaired actual proxy PNG evidence and renders source independently',()=>{
  const p=P.plan(spec());
  assert.throws(()=>P.review(p,{frames:[6],attempt:1}),/reviewFailed/);
  const failed=P.review(p,{frames:[6],attempt:1,reviewFailed:true});
  const approved=P.review(p,{frames:[0,6,12]}),src=P.review(p,{frames:[0,6,12],side:'source'});
  assert.equal(failed.state,'failed-review');assert.equal(approved.state,'proxy-reviewed');assert.equal(src.state,'proxy-reviewed');
  assert.notEqual(failed.sheetSha256,approved.sheetSha256);
  assert.notEqual(src.packageSha256,approved.packageSha256);
  for(const x of [failed,approved,src]){
    const image=a.images[x.image-1];assert.equal(createHash('sha256').update(Buffer.from(image.data,'base64')).digest('hex'),x.sheetSha256);
  }
  assert.equal(approved.tiles[1].poseSha256,P.frame(p,6).poseSha256);
});

test('refuses incorrect held-out alignment rather than attempting to refit a wrongly registered set',()=>{
  const s=spec();s.match.marks.witness.to[0]+=.8;
  const p=P.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'stage-registration-refused');
  assert.equal(p.attempts.length,0);assert.equal(p.registration.reason,'held_out_residual');
});
test('refuses a role-bound socket drifting outside its declared registration allowance',()=>{
  const s=spec();s.destination.sockets.handle.keys[1][1][1]+=.8;
  const p=P.plan(s);assert.equal(p.state,'blocked');assert.equal(p.reason,'destination-socket-mismatch');
  assert.equal(p.sockets.failures[0].socket,'handle');assert.equal(p.sockets.failures[0].witness.frame,6);
  assert.equal(p.attempts.length,0);
});

test('source guard failure and corrective budget are distinct inspectable stops',()=>{
  const x=spec();x.source.sockets.handle.keys[0][1][0]+=.10;
  const p=P.plan(x);assert.equal(p.reason,'source-performance-guard-failed');assert.equal(p.attempts.length,0);
  assert.ok(P.frame(p,0,{side:'source',joints:['hand']}).guards.some(g=>!g.passed));
  const y=spec();y.maxRepairKeys=0;const q=P.plan(y);
  assert.equal(q.reason,'bounded-corrective-rehearsal-incomplete');
  assert.equal(q.attempts.length,2);assert.throws(()=>P.handoff(q),/finish the destination/);
});

test('rejects forged receipts, missing socket identities and incompatible bind changes',()=>{
  const s=spec();delete s.destination.sockets.handle;
  assert.throws(()=>P.plan(s),/identities/);
  const q=spec();q.destination.rig.hand.restQuat=ax(15);
  assert.throws(()=>P.plan(q),/bind axes/);
  const p=P.plan(spec());assert.throws(()=>P.frame({...p},6),/original set-performance/);
  assert.throws(()=>P.plan(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});

test('public MCP workflow transfers an unfamiliar set, repairs drift and yields actual images with zero game requests',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-set-performance-'+randomUUID();
  process.env.AUTEUR_DATA='/tmp/auteur-offline-set-performance-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?set-performance');
  try{
    const help=await call('help',{goal:'setPerformance.plan'});
    assert.match(help.content.map(x=>x.text??'').join('\n'),/setPerformance\.plan/);
    const code='const p=setPerformance.plan('+JSON.stringify(spec())+'); if(p.state!=="planned")return p; const h=setPerformance.handoff(p); const failed=setPerformance.review(p,{attempt:1,frames:[6],reviewFailed:true}); const fixed=setPerformance.review(p,{frames:[0,6,12]}); return {state:p.state,keys:h.retargetedKeys.frames.length,repairKeys:h.repairKeys,before:failed,after:fixed};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;
    assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"planned"/);assert.match(s,/"keys":\s*3/);
    assert.match(s,/"state":\s*"failed-review"/);assert.match(s,/"state":\s*"proxy-reviewed"/);
    const images=out.content.filter(c=>c.type==='image');
    assert.equal(images.length,2);
    for(const im of images)assert.match(s,new RegExp(createHash('sha256').update(Buffer.from(im.data,'base64')).digest('hex')));
  }finally{close();}
});
