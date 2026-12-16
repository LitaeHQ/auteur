import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install, checks } from '../../mcp/lang/modules/tracking.mjs';
import { install as stage } from '../../mcp/lang/modules/stage_motion.mjs';

const {tracking}=install({GtaError:Error}).globals;
const body={min:[-1,-1,0],max:[1,1,2]};
const pose=(x,y,yawDeg=0)=>({pos:[x,y,0],yawDeg});
const at=(t,x,y,yaw)=>({at:t,poses:{van:pose(x,y,yaw)}});
const drive={lead:'van',boxes:{van:body},keys:[at(0,0,0,0),at(2,0,4,0)],offsets:[[0,-7,3]],lenses:[45]};
const pivot={...drive,keys:[at(0,0,0,0),at(2,0,0,120)],lenses:[40],maxSpeedMps:30,maxTurnDegSec:720};
const nullClaims=r=>{
  assert.equal(r.executed,false);
  assert.equal(r.visibility,null);
  assert.equal(r.worldClearance,null);
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.source,'supplied');
};

test('a moving lead and camera share a known position reference, not a live follow binding',()=>{
  const move=tracking.plan(drive);
  nullClaims(move);
  assert.equal(move.state,'planned');
  assert.equal(move.segments[0].speedMps,2);
  assert.equal(move.segments[0].maxSampledTurnDegSec,0);
  assert.equal(move.sequence.tracks[0].kind,'camera');
  assert.equal(move.sequence.tracks[0].spline,false);
  assert.deepEqual(move.sequence.tracks[0].keys.at(-1),{at:2,pos:[0,-3,3],target:[0,4,1],fov:45,ease:'linear'});
  const mid=tracking.frame(move,1);
  nullClaims(mid);
  assert.deepEqual(mid.view,{pos:[0,-5,3],target:[0,2,1],fov:45});
  assert.ok(mid.subjects[0].left<.5 && mid.subjects[0].right>.5);
  assert.ok(mid.subjects[0].height>.2);
  // Scrubbing is pinned to the original validated data, not a mutable exported timeline.
  move.sequence.tracks[0].keys[0].pos[2] += 1;
  assert.deepEqual(tracking.frame(move,1),mid);
  assert.throws(()=>tracking.frame(structuredClone(move),1),/original/);
  assert.throws(()=>tracking.frame(move,2.01),/outside/);
});

test('both endpoints fit, but the interpolated camera loses the box; an extra station recovers the turn',()=>{
  const blocked=tracking.plan(pivot);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.blocked.stage,'transition');
  assert.equal(blocked.blocked.witness.problem,'framing-too-tight');
  assert.equal(blocked.blocked.witness.role,'van');
  assert.ok(blocked.blocked.witness.at>0 && blocked.blocked.witness.at<2);
  assert.ok(blocked.blocked.witness.minimumFov>40);
  assert.equal(blocked.sequence,undefined);
  const corrected=tracking.plan({...pivot,keys:[pivot.keys[0],at(1,0,0,60),pivot.keys[1]]});
  assert.equal(corrected.state,'planned');
  assert.equal(corrected.candidateCounts.length,3);
  assert.equal(tracking.frame(corrected,.4).state,'predicted');
  const opposite=tracking.plan({...pivot,keys:[pivot.keys[0],at(2,0,0,180)],lenses:[55]});
  assert.equal(opposite.blocked.witness.problem,'nearly-vertical-or-coincident-aim');
  assert.equal(opposite.blocked.witness.at,1);
});

test('choose the lens for the whole shot instead of greedily zooming at the first composition',()=>{
  const movingPartner={...drive,boxes:{van:body,partner:{min:[-.4,-.4,0],max:[.4,.4,1.8]}},
    keys:[{at:0,poses:{van:pose(0,0),partner:pose(1.5,0)}},{at:2,poses:{van:pose(0,4),partner:pose(4.5,4)}}],
    lenses:[30,65],preferredFov:30,maxZoomDegSec:0};
  const move=tracking.plan(movingPartner);
  assert.equal(move.state,'planned');
  assert.deepEqual(move.candidateCounts,[2,1]);
  assert.deepEqual(move.choices,[{offset:0,lens:1},{offset:0,lens:1}]);
  assert.equal(move.segments[0].zoomDegSec,0);
  const mid=tracking.frame(move,1);
  assert.equal(mid.subjects.length,2);
  assert.ok(mid.subjects.every(r=>r.left>=.07 && r.right<=.93));
  const tooNarrow=tracking.plan({...movingPartner,lenses:[30]});
  assert.equal(tooNarrow.blocked.stage,'station');
  assert.equal(tooNarrow.blocked.index,1);
  assert.equal(tooNarrow.blocked.witness.problem,'framing-too-tight');
});

test('camera keep-outs include tiny between-sample intersections, but another authored offset can solve it',()=>{
  const obstacle={min:[-.001,-5.43,2.999],max:[.001,-5.42,3.001]};
  const input={...drive,keepOut:[obstacle],cameraRadiusM:0,fps:4,lenses:[55]};
  const blocked=tracking.plan(input);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.blocked.witness.problem,'camera-keep-out');
  assert.equal(blocked.blocked.witness.at,.785);
  const fallback=tracking.plan({...input,offsets:[[0,-7,3],[2,-7,3]]});
  assert.equal(fallback.state,'planned');
  assert.equal(fallback.choices[0].offset,1);
  nullClaims(fallback);
  const slow=tracking.plan({...drive,maxSpeedMps:1.9});
  assert.equal(slow.blocked.witness.problem,'speed');
  assert.equal(slow.blocked.witness.value,2);
  assert.equal(tracking.plan({...pivot,keys:[pivot.keys[0],at(2,0,0,60)],maxTurnDegSec:8}).blocked.witness.problem,'turn-rate');
});

test('lead-local offsets and box composition survive rotating and translating the stage',()=>{
  const original=tracking.plan(drive);
  const transform=([x,y,z])=>[20-y,50+x,5+z];
  const turned=tracking.plan({...drive,keys:drive.keys.map(k=>({at:k.at,poses:{van:{pos:transform(k.poses.van.pos),yawDeg:90}}}))});
  assert.equal(turned.state,'planned');
  const a=tracking.frame(original,1), b=tracking.frame(turned,1);
  assert.deepEqual(b.view.pos,transform(a.view.pos));
  assert.deepEqual(b.view.target,transform(a.view.target));
  for (const k of ['left','right','top','bottom','height']) assert.ok(Math.abs(a.subjects[0][k]-b.subjects[0][k])<1e-8);
});

test('refuse missing stations or a silent reduction of requested proof density',()=>{
  for (const x of [{...drive,lead:'notBound'},{...drive,keys:[drive.keys[0],{at:2,poses:{}}]},
    {...drive,keys:[drive.keys[0],at(.001,0,1,0)]},{...drive,keys:[drive.keys[0],at(15,0,4,0)],fps:60},
    {...drive,offsets:[[0,0,0]]},{...drive,lenses:[45,45]},{...drive,keepOut:[{min:[0,0,0],max:[0,0,1]}]}])
    assert.throws(()=>tracking.plan(x),/tracking:/);
});

test('real disconnected MCP turns a supplied stage score into a tracking shot and catches a bad transition', {timeout:45_000},async()=>{
  const name='auteur-tracking-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  const {motionPlan}=stage({GtaError:Error}).globals.stage;
  const score={origin:[10,20,2],headingDeg:90,
    props:{plinth:{model:'porcelain_base',offset:[0,0,0],radiusM:.4}},
    beats:[{poses:{plinth:{offset:[2,0,0],yawDeg:45}},moveS:1.5,holdS:1}]};
  assert.equal(motionPlan(score).state,'planned');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r.content.length,1,t);
    assert.equal(r._meta.requests,0,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep/);
    return t;
  }
  try {
    assert.match(await ask('help',{goal:'tracking.plan'}),/connected low-motion candidate/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const t=await ask('run',{code:'const score='+JSON.stringify(score)+';const pivot='+JSON.stringify(pivot)+
      ';const shape=stage.motionPlan(score);'+String.raw`
      const subject=(at,poses)=>({at,poses:Object.fromEntries(Object.entries(poses).map(([name,{pos,yawDeg}])=>[name,{pos,yawDeg}]))});
      const p=tracking.plan({lead:"plinth",boxes:{plinth:{min:[-.3,-.3,0],max:[.3,.3,1.5]}},
        keys:[subject(0,shape.start),...shape.moves.flatMap(m=>[subject(m.arrivalS,m.poses),subject(m.untilS,m.poses)])],
        offsets:[[0,-5,2],[2,-6,2]],lenses:[40,55]});
      return {p,frame:tracking.frame(p,.8),refused:tracking.plan(pivot)};
    `});
    const {p,frame,refused}=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(p.state,'planned');
    assert.equal(p.sequence.duration,2.5);
    assert.deepEqual(p.sequence.tracks[0].keys.map(k=>k.at),[0,1.5,2.5]);
    assert.equal(frame.state,'predicted');
    assert.equal(frame.subjects[0].role,'plinth');
    assert.ok(frame.subjects[0].height>.1);
    assert.equal(refused.blocked.stage,'transition');
    assert.equal(refused.blocked.witness.problem,'framing-too-tight');
    for (const r of [p,frame,refused]) nullClaims(r);
  } finally { close(); }
});
