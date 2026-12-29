// Real disconnected MCP. Every report is synthetic. No take, capture or builder invoked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const name='auteur-creative-workflow-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
process.env.AUTEUR_BENCH='1';

const code = `
const brief="Check whether the lacquered plaque is on the destination mark using independent pose readbacks. Slide a model meteor while keeping the plaque on the left of the frame throughout and light the metal without changing the control patch.";
const names=["setLayout.check","stage.motionPlan","practicalLayout.plan","composition.plan","composition.audit","game.handoff"];
const contracts=await game.contracts(names);
const proposed=await game.plan(brief);
const worksheet=await game.worksheet(brief,{obligations:proposed.review.map(({span},i)=>({id:"need-"+i,span}))});
const bounds={min:[-1,-.05,0],max:[1,.05,2]};
const layout={
  anchors:{court:{pos:[0,0,0]}},
  assets:{panel:{model:"ceramic_plaque",source:"model",box:bounds}},
  props:{plaque:{asset:"panel",anchor:"court",offset:[-2.5,10,.5]}}
};
const expected=setLayout.plan(layout);
const marks=dy=>setLayout.check(layout,{
  bindings:{session:"fixture",roles:{plaque:{handle:"0xC:0x9",id:"obj:8"}}},
  observation:{session:"fixture",sample:"start",rows:[{
    handle:"0xC:0x9",id:"obj:8",kind:"object",model:"ceramic_plaque",exists:true,pos:[-2.5,10+dy,.5],rotDeg:[0,0,0],
    baseBox:{model:"ceramic_plaque",...bounds},
    scaleEvidence:{method:"collision-top",sample:"start",hit:"0xC:0x9",point:[-2.5,10+dy,2.5]}
  }]}
});
const motion=stage.motionPlan({origin:[0,0,0],props:{meteor:{model:"mint_am_junction_box",offset:[1,3,1],radiusM:.6}},
  beats:[{moveS:1,holdS:.8,poses:{meteor:{offset:[3,3,1],yawDeg:45}}}]});
const durationMs=Math.round(motion.duration*1000), arrivesMs=Math.round(motion.moves[0].arrivalS*1000);
const patch=x=>({center:[x,9.95,1.5],right:[1,0,0],up:[0,0,1],sizeM:[2,2]});
const lamp=practicalLayout.plan({view:{pos:[0,0,1.5],target:[0,10,1.5],fov:48,width:640,height:360},
  target:patch(-2.5),control:patch(3),fixture:{min:[-.2,-.2,-.3],max:[.2,.2,.3]},colour:[255,0,128]});
if (!lamp.ok || !motion.ok || !expected.ok) return {lamp:lamp.problems,motion:motion.conflicts,set:expected.conflicts};
const lampArgs=lamp.recommendation.takeArguments;
const quad=lamp.regions.target.screenOutlinePx;
const xy=axis=>quad.map(p=>p[axis]/(axis===0?640:360));
const outline=[Math.min(...xy(0)),Math.min(...xy(1)),Math.max(...xy(0)),Math.max(...xy(1))];
function timing(framingRegion, drift) {
  const slate=composition.plan({durationMs,lanes:[
    {id:"slide",kind:"travel",role:"meteor",spanMs:[0,arrivesMs],metres:1},
    {id:"plaque-hold",kind:"hold",role:"plaque",spanMs:[0,durationMs],metres:.1},
    {id:"view",kind:"camera",locked:{metres:.01,degrees:1,fovDeg:.1},spanMs:[0,durationMs]},
    {id:"frame-left",kind:"frame",role:"plaque",region:framingRegion,spanMs:[0,durationMs]},
    {id:"manual-view",kind:"visual",spanMs:[0,durationMs]}
  ],together:[{lanes:["slide","plaque-hold","view","frame-left","manual-view"],minMs:750}]});
  const startMs=10000;
  const rows=f=>slate.windows.map(({spanMs:[a,b]},i)=>{
    const t=(a+b)/2;
    return {startMs:startMs+t-1,endMs:startMs+t+1,...f(t,i)};
  });
  return composition.audit(slate,{clock:{startMs,endMs:startMs+durationMs},
    poses:rows(t=>({poses:{meteor:{pos:[1+2*Math.min(1,t/1000),3,1]},plaque:{pos:[-2.5,10,.5]}}})),
    camera:rows((t,i)=>({rendering:true,pos:[i===1?drift:0,0,1.5],rot:[0,0,0],fov:48})),
    framing:rows(()=>({roles:{plaque:{basis:"all-corners",box:outline}}}))
  });
}
const timed=timing([.05,.05,.49,.95],0), wrongRegion=timing(lampArgs.target,0), changedLens=timing([.05,.05,.49,.95],.25);

// These are post-take fixture shapes only. The positive timings are not
// evidence any real take ran; neither a stop nor clean pixels prove absence.
const card=game.handoff([{method:"composition.audit",result:timed},{
  method:"stage.motionTake",result:{
    ok:true,state:"observed",source:"fixture",plan:motion,timeline:"timeline-1",baseline:{ok:true},beats:[{ok:true,beat:1}],
    cleanup:{ok:false,status:"incomplete",timelineStopped:true,baselineRestored:false,cameraIdle:true,removed:[],uncertain:["fixture-obj"]}
  }
},{
  method:"practical.take",result:{
    ok:false,state:"partial",source:"fixture",stage:{positionRead:true},
    frames:[{phase:"off",image:1,clockMs:10},{phase:"colour",image:2,clockMs:20},{phase:"off",image:3,clockMs:30}],
    measurement:{state:"measured",score:.4,isolatedGain:true,backToBaseline:true},
    cleanup:{ok:false,state:"unconfirmed",undo:"fixture-token"}
  }
}],{source:"fixture"});
const displaced=marks(.25),nominal=marks(0);
return {
  available:contracts.available.map(r=>r.name),unresolved:contracts.unresolved,
  original:{state:worksheet.planState,steps:proposed.steps.length,obligations:worksheet.obligations.map(r=>r.obligation)},
  mark:[nominal.state,displaced.state,displaced.roles.plaque.mark,displaced.runtimeTrusted],
  roi:{target:lamp.regions.target.areaPx,control:lamp.regions.control.areaPx,
    cameraBound:Object.hasOwn(lampArgs,"camera"),appearance:lamp.visualConfirmed},
  time:[motion.executed,timed.state,timed.overlaps[0].state,timed.manualLanes,timed.visibility],
  negative:[wrongRegion.lanes.find(r=>r.id==="frame-left").firstProblem?.reason,
    changedLens.lanes.find(r=>r.id==="view").firstProblem?.reason],
  handoff:{cleanup:card.cleanupConfirmed,visual:card.semanticVerdict,source:card.reportedSource,gaps:card.gaps,
    stageStopped:card.records[1].cleanup.timelineStopped,stageRestored:card.records[1].cleanup.baselineRestored,
    pixelReturn:card.records[2].measurement.backToBaseline,fixtureAbsent:card.records[2].cleanup.state}
};
`;

test('MCP creative workflow: authored mark, interior ROI, concurrent timing, media and cleanup stay separate', {timeout:300000}, async()=>{
  const { call,close }=await import('../mcp-call.mjs');
  try {
    const reply=await call('run',{code});
    const message=reply?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!reply?.isError,message);
    assert.equal(reply?._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    const r=JSON.parse(m[1]);
    assert.deepEqual(r.available,['setLayout.check','stage.motionPlan','practicalLayout.plan','composition.plan','composition.audit','game.handoff']);
    assert.deepEqual(r.unresolved,[]);
    assert.equal(r.original.state,'blocked');
    assert.equal(r.original.steps,0);
    assert.ok(r.original.obligations.length>1 && r.original.obligations.every(state=>state==='open'));
    assert.deepEqual(r.mark,['sampled','contradicted','mismatch',false]);
    assert.ok(r.roi.target>=16 && r.roi.control>=16);
    assert.equal(r.roi.cameraBound,false);
    assert.equal(r.roi.appearance,null);
    assert.deepEqual(r.time,[false,'sampled','sampled',['manual-view'],null]);
    assert.deepEqual(r.negative,['projection-outside-region','camera-lock-deviation']);
    const h=r.handoff;
    assert.ok(h.gaps.includes('cleanup-risk') && h.gaps.includes('rehearsal-evidence'));
    assert.deepEqual([h.cleanup,h.visual,h.source,h.stageStopped,h.stageRestored,h.pixelReturn,h.fixtureAbsent],
      [null,null,'fixture',true,false,true,'unconfirmed']);
    assert.doesNotMatch(message,/fixture-obj|fixture-token|timeline-1/);
  } finally { close(); }
});
