// Real disconnected MCP; static marks and every receipt below are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const slot='auteur-parallel-layout-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32' ? '\\\\.\\pipe\\'+slot : join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const code = `
const prose=await game.plan("Film a parcel cart rolling behind a porcelain gull display while keeping the gull stationary on the left of the frame throughout.");
const original={
  anchors:{court:{pos:[10,20,1],yawDeg:90},exhibit:{from:"court",offset:[-2,0,0]}},
  assets:{base:{model:"ceramic_pedestal",source:"model",box:{min:[-.5,-.5,0],max:[.5,.5,.75]}},
    gull:{model:"porcelain_gull",source:"model",box:{min:[-.22,-.18,-.05],max:[.32,.18,.62]}},
    mesh:{label:"Possible foreground panel",source:"placeholder",box:{min:[-.65,-.04,0],max:[.65,.04,2]}}},
  props:{pedestal:{asset:"base",anchor:"exhibit",offset:[0,0,0]},
    gull:{asset:"gull",anchor:"exhibit",offset:[0,0,0],on:"pedestal",scale:1.25},
    panel:{asset:"mesh",anchor:"exhibit",offset:[0,-2.5,0]}},clearanceM:.1
};
const rebased=setLayout.rebase(original,{anchor:"court",at:[60,120,2],yawDeg:0});
const exported=setLayout.export(rebased.spec,{anchor:"court",omitPlaceholders:true});
if (!exported.ok) return {exported};
const mark=rebased.plan.marks.gull.box;
const shifted={...mark,frame:{...mark.frame,pos:mark.frame.pos.map((v,k)=>v+(k===1?2:0))}};
const route=await journey.plan([{at:[56,124,2],radiusM:1,settleMs:0},{at:[64,124,2],radiusM:1,settleMs:0}]);
const lens=dolly.plan({boxes:{gull:mark},
  keys:[{at:0,pos:[60,111,3],target:[60,120,3],fov:48},{at:2,pos:[60.5,111,3],target:[60,120,3],fov:48}]});
if (lens.state==="blocked") return {lens};
const altered=dolly.plan({boxes:{gull:shifted},keys:lens.sequence.tracks[0].keys});
if (altered.state==="blocked") return {altered};
const slate=composition.plan({durationMs:2000,maxGapMs:500,lanes:[
  {id:"cart",kind:"travel",role:"cart",spanMs:[400,1600],metres:4},
  {id:"fixed",kind:"hold",role:"gull",spanMs:[0,2000],metres:.1},
  {id:"left",kind:"frame",role:"gull",spanMs:[0,2000],region:[.05,.05,.49,.95]},
  {id:"pictures",kind:"visual",role:"gull",spanMs:[600,1400]}
],together:[{lanes:["cart","fixed","left","pictures"],minMs:750}]});
if (slate.state==="blocked") return {slate};
const startMs=10000;
function audit(model,box,late) {
  const poses=[],framing=[];
  for (const {spanMs:[from,to]} of slate.windows) {
    const t=Math.floor((from+to)/2);
    const at=startMs+t, span={startMs:at-1,endMs:at+1};
    const fraction=late ? Number(t>=1400) : Math.min(1,Math.max(0,(t-400)/1000));
    const [a,b]=route.stops.map(s=>s.at);
    poses.push({...span,poses:{cart:{pos:a.map((x,k)=>x+fraction*(b[k]-x))},gull:{pos:box.frame.pos}}});
    const f=dolly.frame(model,t/1000);
    if (f.state==="predicted") {
      const {left,top,right,bottom}=f.subjects[0];
      // Predicted geometry is supplied fixture data, not a game read.
      framing.push({...span,roles:{gull:{basis:"all-corners",box:[left,top,right,bottom]}}});
    }
  }
  return composition.audit(slate,{clock:{startMs,endMs:startMs+2000},poses,framing});
}
const matched=audit(lens,mark,false),misplaced=audit(altered,shifted,false),delayed=audit(lens,mark,true);
return {
  prose:{state:prose.state,steps:prose.steps.length,obligations:prose.review.flatMap(r=>r.unmet??[])},
  export:{state:exported.state,omitted:exported.omitted,at:exported.spec.at,parts:exported.spec.parts.length},
  route:{stops:route.stops.map(s=>s.at),warnings:route.warnings},dolly:lens.state,
  expected:mark.frame.pos,observedFixture:shifted.frame.pos,
  windows:slate.windows.length,shared:slate.overlaps[0].spanMs,
  nominal:matched.state,misplaced:misplaced.state,misplacedHold:misplaced.lanes.find(r=>r.id==="fixed"),
  delayed:{state:delayed.state,whole:delayed.lanes.find(r=>r.id==="cart").state,overlap:delayed.overlaps[0].state},
  manual:misplaced.manualLanes,visual:misplaced.visibility,clearance:misplaced.clearance,source:misplaced.source,
};
`;

test('MCP: a transferred mark, valid route and sampled hold do not establish original staging or visuals', {timeout:300000}, async()=>{
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code});
    const msg=r.content.find(c=>c.type==='text')?.text;
    assert.ok(!r.isError,msg);
    assert.equal(r?._meta?.requests,0);
    const match=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(match,msg);
    const a=JSON.parse(match[1]);
    assert.deepEqual(a.export,{state:'ready',omitted:['panel'],at:[60,120,2],parts:2},msg);
    assert.deepEqual(a.route.stops,[[56,124,2],[64,124,2]]);
    assert.equal(a.route.warnings.length,2);
    assert.ok(a.route.warnings.every(w=>w.includes('7.5 m short')));
    assert.equal(a.dolly,'planned');
    assert.equal(a.prose.state,'blocked');
    assert.equal(a.prose.steps,0);
    assert.ok(a.prose.obligations.includes('pose-hold') && a.prose.obligations.includes('simultaneous-action'),msg);
    assert.ok(a.windows>2);
    assert.deepEqual(a.shared,[600,1400]);
    assert.equal(a.nominal,'sampled');
    assert.equal(a.misplaced,'sampled');
    assert.equal(a.misplacedHold.state,'sampled');
    assert.equal(a.misplacedHold.maxDisplacementM,0);
    // A hold proves no displacement from the fixture's opening pose, not agreement with the authored mark.
    assert.equal(Math.hypot(...a.observedFixture.map((n,k)=>n-a.expected[k])),2);
    assert.deepEqual(a.delayed,{state:'not-observed',whole:'sampled',overlap:'not-observed'});
    assert.deepEqual(a.manual,['pictures']);
    assert.equal(a.source,'provided');
    assert.equal(a.visual,null);
    assert.equal(a.clearance,null);
  } finally { close(); }
});
