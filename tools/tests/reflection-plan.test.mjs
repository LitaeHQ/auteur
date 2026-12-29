// Geometric mirror hypotheses only. Real disconnected MCP and no scene or native calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planReflection as plan } from '../../mcp/lang/modules/reflection_plan.mjs';

const slot='auteur-reflection-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const mirror=(w=3)=>({center:[0,6,1],right:[1,0,0],up:[0,0,1],sizeM:[w,2]});
const box=(x,y,z=1,heading=0)=>({min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[x,y,z],rot:[0,0,heading]}});
const view=(id,x=0)=>({id,pos:[x,0,1],target:[0,6,1],fov:48});
const spec=()=>({mirror:mirror(),subjects:{bust:box(1,-2)},views:[view('centre')],
  goals:[{id:'mirror-only',role:'bust',minReflected:.9,minFrameArea:.001,maxDirect:0}]});
const caveats=r=>{ assert.equal(r.visibility,null); assert.equal(r.reflectivityConfirmed,null); assert.equal(r.executed,false); };

test('a box behind the actual camera can be framed by one reflected view, not a direct shot',()=>{
  const r=plan(spec());
  assert.equal(r.state,'planned');
  assert.equal(r.chosen,'centre');
  const s=r.inspection.roles[0];
  assert.equal(s.reflectedFraction,1);
  assert.equal(s.directFraction,0);
  assert.equal(s.directState,'behind-view');
  assert.equal(s.centerRay.inside,true);
  assert.ok(Math.abs(s.centerRay.uvM[0]-6/14)<1e-5);
  assert.ok(s.frameArea>.001);
  caveats(r);
});

test('pick an off-axis camera by the finite aperture, even though the direct view fails both ways',()=>{
  const p={...spec(),mirror:mirror(1),subjects:{bust:box(2,-2)},views:[view('centred'),view('offset',-1.5)]};
  const r=plan({...p,inspect:'centred'});
  assert.equal(r.state,'planned');
  assert.equal(r.chosen,'offset');
  assert.deepEqual(r.viable,['offset']);
  assert.equal(r.inspection.roles[0].reflectedFraction,0);
  assert.equal(r.inspection.roles[0].directFraction,0);
  assert.deepEqual(r.candidates[0].failed,['mirror-only']);
  const chosen=plan(p);
  assert.ok(chosen.inspection.roles[0].reflectedFraction>.95);
  assert.ok(Math.abs(chosen.inspection.roles[0].centerRay.uvM[0])<1e-6);
  assert.ok(chosen.inspection.mirrorRegion.length>=4);
});

test('a reflected subject can also appear directly; mirror-only is not an occlusion assumption',()=>{
  const p={...spec(),subjects:{bust:box(.1,3)}};
  const r=plan({...p,inspect:'centre'});
  assert.equal(r.state,'blocked');
  assert.deepEqual(r.candidates[0].failed,['mirror-only']);
  assert.equal(r.inspection.roles[0].directFraction,1);
  assert.equal(r.inspection.roles[0].reflectedFraction,1);
  const allow=plan({...p,goals:[{id:'allow-both',role:'bust',minReflected:.9,maxDirect:1}]});
  assert.equal(allow.state,'planned');
  caveats(r);
});

test('side, plane, clipping and near-plane uncertainty remain separate',()=>{
  const p=spec(), back=plan({...p,subjects:{bust:box(0,7)},inspect:'centre'});
  assert.equal(back.state,'blocked');
  assert.equal(back.inspection.roles[0].state,'subject-behind-mirror');
  assert.equal(back.inspection.roles[0].reflectedFraction,0);
  const cross=plan({...p,subjects:{bust:box(0,6)},inspect:'centre'});
  assert.equal(cross.inspection.roles[0].state,'subject-crosses-or-touches-mirror');
  assert.equal(cross.inspection.roles[0].reflectedFraction,null);
  // A known direct-frame contradiction is not erased by uncertain reflection.
  assert.ok(cross.candidates[0].failed.includes('mirror-only'));
  assert.ok(cross.inspection.requirements[0].missing.includes('reflectedFraction'));
  const crossOnly=plan({...p,subjects:{bust:box(0,6)},goals:[{id:'reflect',role:'bust',minReflected:.9}]});
  assert.ok(crossOnly.candidates[0].unresolved.includes('reflect'));
  const rear=plan({...p,views:[{...view('rear'),pos:[0,8,1]}],inspect:'rear'});
  assert.equal(rear.inspection.reason,'camera-not-on-front-of-mirror');
  const near=plan({...p,subjects:{bust:box(0,0)},inspect:'centre'});
  assert.equal(near.inspection.roles[0].directState,'near-plane');
  assert.equal(near.inspection.roles[0].directFraction,null);
  assert.equal(near.candidates[0].state,'unresolved');
});

test('pair overlap and target rectangle compare only aperture-clipped reflected outlines',()=>{
  const p={mirror:mirror(4),views:[view('pair')],subjects:{one:box(0,-2),two:box(0,-4)},
    goals:[{id:'pair-reading',pair:['one','two'],maxOverlap:.3}]};
  const colliding=plan({...p,inspect:'pair'});
  assert.equal(colliding.state,'blocked');
  assert.equal(colliding.inspection.requirements[0].overlap,1);
  const offset={...p,subjects:{one:box(-1.5,-2),two:box(1.5,-4)},
    goals:[...p.goals,{id:'left-slot',role:'one',region:[0,0,.49,1],minInRegion:.98}]};
  const r=plan(offset);
  assert.equal(r.state,'planned');
  assert.equal(r.inspection.requirements[0].overlap,0);
  assert.equal(r.inspection.requirements[1].inRegion,1);
  assert.ok(r.inspection.roles[0].outline.every(([u])=>u<.49));
});

test('horizontal mirror and vertical aim use explicitly supplied world up',()=>{
  const p={
    mirror:{center:[0,0,0],right:[1,0,0],up:[0,1,0],sizeM:[4,4]},
    views:[{id:'down',pos:[0,0,2],target:[0,0,0],fov:65,up:[0,1,0]}],
    subjects:{bust:box(1,0,1.3)},
    goals:[{id:'floor-reflection',role:'bust',minReflected:.9}],
  };
  assert.equal(plan(p).state,'planned');
  assert.throws(()=>plan({...p,views:[{...p.views[0],up:[0,0,1]}]}),/parallel to forward/);
});

test('bounded static results preserve every failed condition without reading accessors',()=>{
  let hit=0;
  assert.throws(()=>plan({get mirror(){hit++;return{};}}),/enumerable data/);
  assert.throws(()=>plan(new Proxy({},{ownKeys(){hit++;return[];}})),/plain data/);
  assert.equal(hit,0);
  assert.throws(()=>plan({...spec(),mirror:{...mirror(),up:[0,1,1]}}),/perpendicular unit/);
  const p=spec();p.views=Array.from({length:8},(_,i)=>view('test-mirror-camera-view-'+i));
  p.goals=Array.from({length:16},(_,i)=>({id:'intentionally-failed-goal-'+i,role:'bust',minFrameArea:.95}));
  const r=plan({...p,inspect:p.views[0].id});
  assert.equal(r.state,'blocked');
  assert.ok(r.candidates.every(x=>x.failed.length===16));
  assert.ok(JSON.stringify(r,null,1).length<13000);
});

test('MCP: a supplied layout and off-axis mirror produce a new reflection-only shot draft', {timeout:300000}, async()=>{
  const { call,close }=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'reflection.plan'});
    assert.match(help.content[0].text,/actual aperture/);
    const reply=await call('run',{code:[
      'const layout=setLayout.plan({anchors:{hall:{pos:[0,0,1]}},assets:{art:{model:"practice-bust",source:"model",box:{min:[-.5,-.5,-.5],max:[.5,.5,.5]}}},',
      'props:{bust:{asset:"art",anchor:"hall",offset:[2,-2,0]}}})',
      'const p='+JSON.stringify({...spec(),mirror:mirror(1),views:[view('centred'),view('offset',-1.5)]}),
      'p.subjects={bust:layout.marks.bust.box}',
      'const r=reflection.plan(p)',
      'return {mark:layout.state,plan:r.state,chosen:r.chosen,covered:r.inspection.roles[0].reflectedFraction,',
      'direct:r.inspection.roles[0].directFraction,rejected:r.candidates[0].failed,visibility:r.visibility,executed:r.executed}',
    ].join('\n')});
    const message=reply?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!reply?.isError,message);
    assert.equal(reply?._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.deepEqual(JSON.parse(m[1]),{mark:'planned',plan:'planned',chosen:'offset',covered:1,direct:0,
      rejected:['mirror-only'],visibility:null,executed:false});
  } finally { close(); }
});
