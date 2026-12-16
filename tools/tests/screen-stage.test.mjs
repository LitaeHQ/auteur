// Independent corner projection, wrong-layer controls and real offline MCP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install as makeScreen,api } from '../../mcp/lang/modules/screen_stage.mjs';
import { install as makeSet } from '../../mcp/lang/modules/set_layout.mjs';
import { axesFromRotation,obbCorners,modelScreenBox } from '../../mcp/lang/modules/spatial.mjs';

const setLayout=makeSet({GtaError:Error}).globals.setLayout;
const f=makeScreen({GtaError:Error,globals:{setLayout}}).globals.screenStage.plan;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const example={
  camera:{pos:[0,-9,1],target:[0,0,1],fov:48},
  assets:{plinth:{model:'plinth_model',source:'model',box:{min:[-.4,-.4,-.1],max:[.6,.4,1.9]}}},
  subjects:{statue:{asset:'plinth',uv:[.33,.55],height:[.25,.42],depthM:[4,14]},
    echo:{asset:'plinth',uv:[.72,.47],height:[.13,.25],depthM:[9,20]}},
};
const deg=180/Math.PI;
function independentlyProject(c,az,pos,box,scale) {
  const d=c.target.map((n,k)=>n-c.pos[k]), vfov=c.fov, aspect=c.aspect??16/9;
  return modelScreenBox(obbCorners({pos,...axesFromRotation([0,0,az])},
    box.min.map(n=>n*scale),box.max.map(n=>n*scale)),c.pos,{
    vfov,hfov:2*deg*Math.atan(aspect*Math.tan(vfov/(2*deg))),
    ...axesFromRotation([deg*Math.atan2(d[2],Math.hypot(d[0],d[1])),0,deg*Math.atan2(-d[0],d[1])]),
  });
}
function crossCheck(plan,c) {
  const layout=setLayout.plan(plan.spec);
  assert.equal(layout.ok,true);
  for(const [role,row] of Object.entries(plan.subjects)) {
    const m=layout.marks[role], reported=[row.screen.left,row.screen.top,row.screen.right,row.screen.bottom];
    const got=independentlyProject(c,m.headingDeg,m.pos,m.box,1);
    reported.forEach((v,k)=>close(v,got[k],1e-7));
  }
  return layout;
}

test('off-centre model pivots map to exact rectangle centres and height, and produce portable set geometry',()=>{
  const s=structuredClone(example);
  s.subjects.statue.height=[.335,.335];
  s.subjects.statue.yawDeg=32;
  s.subjects.statue.depthSamples=4;
  const r=f(s);
  assert.equal(r.state,'planned',r.reason);
  const a=r.subjects.statue;
  close(a.screen.height,.335);
  close(a.centerUV[0],.33);
  close(a.centerUV[1],.55);
  assert.ok(a.nearM<a.depthM && a.farM>a.depthM);
  close(a.yawDeg,32);
  assert.equal(r.tested.budgetHit,false);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.equal(r.executed,false);
  crossCheck(r,s.camera);
  assert.equal(setLayout.export(JSON.parse(JSON.stringify(r.spec))).state,'ready');
});

test('inverse solve recovers a known asymmetric grounded pose under a pitched, oblique camera',()=>{
  const box={min:[-.25,-.4,-.35],max:[.7,.3,1.65]}, scale=.9, yaw=28;
  const camera={pos:[2,-8,3],target:[0,0,1.4],fov:48,aspect:1.55};
  const real=[1,1,1.35], floorZ=real[2]+box.min[2]*scale;
  const [l,t,r,b]=independentlyProject(camera,yaw,real,box,scale);
  const uv=[(l+r)/2,(t+b)/2], height=b-t;
  const a=f({camera,assets:{vase:{model:'vase',source:'model',box}},subjects:{
    vase:{asset:'vase',uv,height:[height-.004,height+.004],depthM:[5,16],scales:[scale],yawDeg:yaw,floorZ,uvTolerance:.000001}
  }});
  assert.equal(a.state,'planned',a.reason);
  const x=a.subjects.vase;
  close(x.bottomZ,floorZ);
  assert.ok(x.markErrorUV<=.0000011);
  x.pivot.forEach((n,j)=>close(n,real[j],.0001));
  crossCheck(a,camera);
});

const pair={
  camera:example.camera, assets:{wall:{model:'screen_panel',source:'model',box:{min:[-.8,-.25,0],max:[.8,.25,2]}}},
  subjects:{screen:{asset:'wall',uv:[.48,.5],height:[.15,.29],preferHeight:.21,depthM:[8,16]},
    echo:{asset:'wall',uv:[.52,.5],height:[.15,.29],preferHeight:.21,depthM:[8,16]}},
};
test('global layer constraints separate exact whole depth intervals while preserving screen overlap',()=>{
  const s={...pair,layers:[{front:'screen',back:'echo',gapM:2,overlap:[.4,1]}]};
  const a=f(s);
  assert.equal(a.state,'planned',JSON.stringify(a));
  assert.ok(a.tested.layerRejects>0);
  assert.ok(a.layers[0].gapM>=2);
  assert.equal(a.layers[0].requiredGapM,2);
  assert.ok(a.layers[0].overlapFraction>=.4);
  assert.ok(a.subjects.echo.nearM>a.subjects.screen.farM);
  crossCheck(a,s.camera);
  const b=f({...s,layers:[{front:'echo',back:'screen',gapM:20,overlap:[.4,1]}]});
  assert.equal(b.state,'blocked');
  assert.equal(b.phase,'layers');
  assert.equal(b.spec,null);
  const overlapMiss=f({...s,subjects:{...s.subjects,echo:{...s.subjects.echo,uv:[.85,.5]}}});
  assert.equal(overlapMiss.phase,'layers');
});

test('world keep-outs reject an ideal pose and the same bounded solver can choose a depth alternative',()=>{
  const s=structuredClone(example);
  delete s.subjects.echo;
  const nominal=f(s);
  assert.equal(nominal.state,'planned');
  s.keepOut={marker:{pos:nominal.subjects.statue.pivot,box:{min:[-.5,-.4,-.2],max:[.5,.4,.7]}}};
  const shifted=f(s);
  assert.equal(shifted.state,'planned');
  assert.ok(shifted.tested.setChecks>1);
  assert.notEqual(shifted.subjects.statue.depthM,nominal.subjects.statue.depthM);
  crossCheck(shifted,s.camera);
  s.keepOut.marker={pos:[0,0,0],box:{min:[-10,-9,-10],max:[10,20,10]}};
  const b=f(s);
  assert.equal(b.state,'blocked');
  assert.equal(b.phase,'geometry');
  assert.equal(b.spec,null);
  assert.ok(b.conflicts.some(x=>x.keepOut==='marker'));
});

test('a fixed depth can use an explicitly allowed scale without pretending to rescale models',()=>{
  const s=structuredClone(example);
  delete s.subjects.echo;
  Object.assign(s.subjects.statue,{height:[.18,.23],depthM:[7,7],scales:[1,.6],yawDeg:'camera'});
  const r=f(s);
  assert.equal(r.state,'planned');
  assert.equal(r.subjects.statue.scale,.6);
  assert.equal(r.subjects.statue.yawDeg,180);
  assert.equal(r.spec.props.statue.scale,.6);
  assert.equal(r.executed,false);
});

test('reports bounded search limits and genuine frame infeasibility without issuing a layout',()=>{
  const r=f({...pair,maxNodes:1});
  assert.equal(r.phase,'budget');
  assert.equal(r.tested.budgetHit,true);
  assert.equal(r.spec,null);
  const s=structuredClone(example);
  s.subjects.statue.uv=[.006,.04];
  const crop=f(s);
  assert.equal(crop.phase,'framing');
  assert.ok(crop.candidates.statue.failed.edges>0);
  const beam=structuredClone(example);
  beam.subjects.statue.depthM=[.09,.1];
  assert.ok(f(beam).candidates.statue.failed.near>0);
  assert.throws(()=>f({...pair,layers:[{front:'screen',back:'echo'},{front:'echo',back:'screen'}]}),/cycle/);
  const duplicate=structuredClone(pair);
  duplicate.assets.wall.box.scale=.5;
  assert.throws(()=>f(duplicate),/UNSCALED/);
});

test('real disconnected MCP turns a fixed composition into verified offline set and prefab inputs', {timeout:45_000},async()=>{
  const id='auteur-screen-stage-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'screenStage.plan'})).content[0].text.includes(api[0].sig));
    const r=await call('run',{code:'const p=screenStage.plan('+JSON.stringify(example)+');'+
      'const audit=setLayout.plan(p.spec);const out=setLayout.export(p.spec,{name:"reverse-framing"});'+
      'return {state:p.state,checked:audit.state,portable:out.state,pivot:out.spec.at,parts:out.spec.parts.length,'+
      'height:p.subjects.statue.screen.height,visual:p.visualConfirmed,world:p.worldClearance};'});
    const t=r.content[0].text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);
    const actual=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(actual,{state:'planned',checked:'planned',portable:'ready',pivot:[0,-9,1],parts:2,height:.335,visual:null,world:null});
  } finally { close(); }
});
