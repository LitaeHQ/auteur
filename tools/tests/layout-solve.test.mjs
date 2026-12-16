import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/layout_solve.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {layoutSolve}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const s={
  anchors:{deck:{pos:[10,20,3],yawDeg:90},tilted:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    plinth:{source:'model',model:'stand',box:{min:[-.4,-.4,-.1],max:[.4,.4,1]}},
    vase:{source:'estimate',model:'vase',box:{min:[-.05,-.05,-.1],max:[.06,.08,.2]}},
  },
  props:{
    hero:{asset:'plinth',anchor:'deck',offset:[0,0,.1]},
    double:{asset:'plinth',anchor:'deck',offset:[0,0,.1]},
    vase:{asset:'vase',anchor:'tilted',offset:[-.2,.1,0],on:'hero',insetM:.01},
  },
  clearanceM:.1,
};
const brief={
  zones:{row:{anchor:'deck',min:[-2,-1],max:[2,1],points:[[-1,0],[1,0]]}},
  roles:{hero:['row'],double:['row']},
  rules:[{a:'hero',b:'double',frame:'deck',x:[1,3],y:[-.1,.1],distanceM:[1,3]}],
};
const copy=o=>structuredClone(o), close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const near=(a,b)=>a.forEach((v,i)=>close(v,b[i]));

test('backtracks a locally valid hero placement to satisfy a second role and exact clearance',()=>{
  const r=layoutSolve.plan(s,brief);
  assert.equal(r.state,'optimal');
  assert.equal(r.ok,true);
  assert.deepEqual(r.placements.hero.point,[1,0]);
  assert.deepEqual(r.placements.double.point,[-1,0]);
  assert.ok(r.stats.prunedByRule>0&&r.stats.prunedByGeometry===0);
  assert.equal(r.objectiveM,2);
  assert.equal(layoutSolve.check(r.spec,brief).state,'fits');
  assert.equal(layoutSolve.check(s,brief).state,'violated');
  assert.equal(setLayout.export(r.spec,{anchor:'deck',allowEstimates:true}).ok,true);
  assert.equal(r.source,'supplied'); assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null); assert.equal(r.worldClearance,null);
  r.spec.assets.vase.box.max[0]=.11;
  assert.equal(s.assets.vase.box.max[0],.06,'new spec cannot edit original geometry');
});

test('rotated and vertically raised support stack preserves occupancy and relative offsets across frames',()=>{
  const fixed=copy(s);
  fixed.props.double.offset=[-3,0,.1];
  const b={zones:{new:{anchor:'deck',min:[-.5,.3],max:[.5,1.3],points:[[0,.8]],floorM:.5,yawDeg:[90]}},roles:{hero:['new']}};
  const r=layoutSolve.plan(fixed,b);
  assert.equal(r.state,'optimal');
  const p=setLayout.plan(r.spec).marks;
  near(p.hero.pos,[9.2,20,3.6]);
  near(p.vase.pos,[9.1,19.8,4.7]);
  close(p.hero.headingDeg,180);
  close(p.vase.headingDeg,90);
  assert.deepEqual(r.spec.props.double.offset,fixed.props.double.offset);
  assert.equal(r.spec.props.vase.on,'hero');
});

test('an allowed yaw alone can resolve an off-pivot footprint into a narrow pocket',()=>{
  const stage=copy(s);
  delete stage.props.vase;
  delete stage.props.double;
  stage.assets.plinth.box={min:[0,-.2,0],max:[1.2,.2,1]};
  const b={zones:{slot:{anchor:'deck',min:[-.25,0],max:[.25,1.3],points:[[0,0]],yawDeg:[0,90]}},
    roles:{hero:['slot']}};
  const r=layoutSolve.plan(stage,b);
  assert.equal(r.ok,true);
  assert.equal(r.stats.catalog.hero,1);
  assert.equal(r.placements.hero.headingDeg,180);
  assert.equal(layoutSolve.check(r.spec,b).ok,true);
  const a=copy(r.spec);
  a.props.hero.yawDeg=0;
  assert.equal(layoutSolve.check(a,b).violations[0].kind,'zone');
});

test('fixed keep-outs and fixed scenery reject a pivot-valid solution',()=>{
  const stage=copy(s);
  stage.props.double.offset=[-1,0,.1];
  stage.keepOut={post:{pos:[10,21,3.2],yawDeg:20,box:{min:[-.15,-.15,0],max:[.15,.15,1]}}};
  const b={zones:{row:{...brief.zones.row,points:[[-1,0],[1,0]]}},roles:{hero:['row']}};
  const r=layoutSolve.plan(stage,b);
  assert.equal(r.state,'infeasible');
  assert.equal(r.spec,null);
  assert.equal(r.stats.prunedByGeometry,2);
  delete stage.keepOut.post;
  assert.equal(layoutSolve.plan(stage,b).state,'optimal');
  stage.props.extra={...stage.props.double};
  assert.equal(layoutSolve.plan(stage,b).first.kind,'fixedLayout');
});

test('budget cutoff distinguishes no finding and best found from optimal',()=>{
  assert.equal(layoutSolve.plan(s,{...brief,maxNodes:1}).state,'inconclusive');
  const compact={...brief,rules:[],maxNodes:2};
  assert.equal(layoutSolve.plan(s,compact).state,'inconclusive');
  const independent=copy(s);
  const b={zones:{
    one:{...brief.zones.row,points:[[0,0],[-1,0],[1,0]]},
    two:{...brief.zones.row,max:[4,1],points:[[0,0],[2,0],[3,0]]}},
    roles:{hero:['one'],double:['two']},maxNodes:3};
  const a=layoutSolve.plan(independent,b);
  assert.equal(a.state,'candidate');
  assert.equal(layoutSolve.check(a.spec,b).ok,true);
  assert.equal(a.stats.exhaustive,false);
  const full=layoutSolve.plan(independent,{...b,maxNodes:100});
  assert.equal(full.state,'optimal');
  assert.ok(full.objectiveM<=a.objectiveM);
});

test('parametric grid admits arbitrary in-bounds recheck, rejects scene edits and rules on descendants',()=>{
  const stage=copy(s);
  stage.props.double.offset=[-1,0,.1];
  const b={...brief,zones:{row:{anchor:'deck',min:[-2,-1.2],max:[2,1.2],stepM:.4}},
    roles:{hero:['row']},rules:[{a:'vase',b:'double',frame:'deck',x:[2.25,2.4]}]};
  const a=layoutSolve.plan(stage,b);
  assert.equal(a.state,'optimal');
  near(a.placements.hero.point,[1.2,0]);
  const edited=copy(a.spec);
  edited.props.hero.offset[0]-=.03;
  edited.props.vase.offset[1]-=.03;
  assert.equal(layoutSolve.check(edited,b).ok,true);
  edited.props.hero.offset[0]-=.2;
  edited.props.vase.offset[1]-=.2;
  assert.ok(layoutSolve.check(edited,b).violations.some(i=>i.kind==='rule'));
});

test('zone bounds and exact support both reject an overhanging descendant',()=>{
  const stage=copy(s);
  delete stage.props.double;
  stage.assets.vase.box={min:[-.45,-.05,-.1],max:[.06,.08,.2]};
  stage.props.vase.offset=[.4,0,0];
  const b={zones:{n:{anchor:'deck',min:[-.405,-.405],max:[.405,.405],points:[[0,0]]}},roles:{hero:['n']}};
  assert.equal(layoutSolve.plan(stage,b).first.kind,'zone');
  b.zones.n.max=[1,1];b.zones.n.min=[-1,-1];
  assert.equal(layoutSolve.plan(stage,b).first.first.kind,'support');
});

test('malformed constraints, duplicate normalized headings, role mismatch and candidate bounds are refused',()=>{
  for(const f of [
    b=>b.extra=42,b=>b.zones.row.points=[,],b=>b.zones.row.yawDeg=[0,360],
    b=>b.zones.row.stepM=.1,b=>{delete b.zones.row.points;b.zones.row.stepM=.01;},
    b=>b.roles.hero=['row','row'],b=>b.roles.vase=['row'],b=>b.rules[0].a='phantom',
    b=>b.rules[0].x=[3,1],b=>delete b.rules[0].frame,b=>b.maxNodes=9e6,
  ]) {
    const b=copy(brief);
    f(b);
    assert.throws(()=>layoutSolve.plan(s,b),/layoutSolve/);
  }
  const b=copy(brief);
  b.zones.row={...b.zones.row,min:[-5,-1],max:[5,1],points:Array.from({length:50},(_,i)=>[-4+i/10,0]),
    yawDeg:[0,30,60,90]};
  assert.throws(()=>layoutSolve.plan(s,b),/384/);
});

test('whole-layout enumeration agrees with the solver across 60 authored sets',()=>{
  let seed=38127;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  for(let i=0;i<60;i++){
    const stage=copy(s);
    delete stage.props.vase;
    stage.props.hero.offset=[rand()*4-2,0,.1];
    stage.props.double.offset=[rand()*4-2,0,.1];
    const xMin=rand()*3-1.5;
    const points=[[-1.3,0],[-.65,0],[0,0],[.65,0],[1.3,0]];
    const b={...brief,zones:{row:{...brief.zones.row,points}},
      rules:[{a:'hero',b:'double',frame:'deck',x:[xMin,xMin+1.6]}]};
    let best=Infinity;
    for(const a of points)for(const d of points){
      const draft=copy(stage);
      draft.props.hero.offset=[...a,.1];draft.props.double.offset=[...d,.1];
      if(!layoutSolve.check(draft,b).ok)continue;
      best=Math.min(best,Math.abs(a[0]-stage.props.hero.offset[0])+Math.abs(d[0]-stage.props.double.offset[0]));
    }
    const r=layoutSolve.plan(stage,b);
    assert.equal(r.state,Number.isFinite(best)?'optimal':'infeasible');
    if(r.ok) close(best,r.objectiveM);
  }
});

test('real disconnected MCP discovers, solves, rechecks and exports the unfamiliar set', {timeout:45_000},async()=>{
  const id='auteur-layout-solve-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const res=await call('run',{code:'const s='+JSON.stringify(s)+', b='+JSON.stringify(brief)+';\n'+
      'const r=layoutSolve.plan(s,b), checked=layoutSolve.check(r.spec,b); '+
      'const e=setLayout.export(r.spec,{anchor:"deck",allowEstimates:true}); '+
      'return {mode:r.state,stale:layoutSolve.check(s,b).state,verified:checked.state,parts:e.spec.parts.length,hero:r.placements.hero.point,visual:r.visualConfirmed};'});
    const msg=res.content[0].text;
    assert.ok(!res.isError,msg);
    assert.equal(res._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'optimal',stale:'violated',verified:'fits',parts:3,hero:[1,0],visual:null});
  }finally{close();}
});
