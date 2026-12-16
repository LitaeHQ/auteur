import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/scenic_wall.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {scenicWall}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
function panel(model,w,h,limit=32,depth=.1){
  return {model,source:'model',box:{min:[0,-depth/2,0],max:[w,depth/2,h]},limit};
}
const wall={frame:{pos:[10,20,3],yawDeg:90},cellM:.5,widthCells:6,heightCells:4,coreM:.08,maxDepthM:.2,
  openings:{door:{x:2,z:0,w:2,h:3}},
  stock:{flat:panel('flat',1,1,4), rail:panel('rail',1,.5,4)}};

test('tile a full wall except its exact doorway, export stock pivots on a rotated stage',()=>{
  const p=scenicWall.plan(wall);
  assert.equal(p.state,'optimal');
  assert.equal(p.panels.length,5);
  assert.deepEqual(p.checks,{solidCells:18,coveredCells:18,used:{flat:4,rail:1}});
  assert.equal(p.portals[0].floorOpening,true);
  [[10,21,3],[10,22,3],[10,22,4.5],[10,21,4.5]].forEach((v,i)=>near(p.portals[0].corners[i],v));
  assert.equal(p.visualConfirmed,null); assert.equal(p.worldClearance,null); assert.equal(p.executed,false);
  assert.equal(scenicWall.check(wall,p.spec).state,'covered');
  assert.equal(setLayout.export(p.spec,{anchor:'wallPlane'}).spec.parts.length,5);
});

test('both a floor opening and a suspended window retain rectangular witness space',()=>{
  const req={...wall,widthCells:8,heightCells:5,openings:{door:{x:1,z:0,w:2,h:3},window:{x:5,z:2,w:2,h:2}},
    stock:{beam:panel('beam',1.5,.5),rail:panel('rail',1,.5),unit:panel('unit',.5,.5)}};
  const r=scenicWall.plan(req);
  assert.equal(r.ok,true);
  assert.equal(r.checks.coveredCells,30);
  assert.equal(r.portals[1].floorOpening,false);
  near(r.portals[1].corners[0],[10,22.5,4]);
  const witness=scenicWall.check(req,r.spec);
  assert.deepEqual(witness.violations,[]);
});

test('stock pivot is shifted, not recentered in the asset; common core and depth are checked',()=>{
  const req={...wall,widthCells:2,heightCells:2,openings:{},stock:{
    wrong:panel('tooThin',1,1,8,.01),
    deeper:panel('tooThick',1,1,8,.25),
    eccentric:{model:'eccentric',source:'estimate',box:{min:[-.3,.4,-.7],max:[.7,.52,.3]}}
  }};
  const r=scenicWall.plan(req);
  assert.equal(r.state,'optimal');
  assert.deepEqual(r.stats.ignored.map(x=>x.reason),['depth','depth']);
  const p=r.spec.props.flat01;
  near(p.offset,[.3,-.46,.7]);
  const b=setLayout.plan(r.spec).marks.flat01;
  near(b.pos,[10.46,20.3,3.7]);
  assert.equal(setLayout.export(r.spec,{anchor:'wallPlane'}).ok,false);
  assert.equal(setLayout.export(r.spec,{anchor:'wallPlane',allowEstimates:true}).ok,true);
  const off=copy(r.spec);
  off.props.flat01.offset[1]+=.0002;
  assert.ok(scenicWall.check(req,off).violations.some(x=>x.kind==='pose'));
});

test('explicit uniform scales share physical stock inventory and non-grid sizes are not silently resized',()=>{
  const req={...wall,widthCells:6,heightCells:2,openings:{},stock:{
    square:{...panel('square',1,1,4,.2),scales:[1,.5,.75]},
    bar:panel('bar',1,.5,1,.1),
  }};
  const r=scenicWall.plan(req);
  assert.equal(r.ok,true);
  assert.equal(r.panels.length,3);
  assert.deepEqual(r.stats.ignored,[{stock:'square',scale:.75,reason:'offGrid'}]);
  req.stock.square.limit=2;
  const no=scenicWall.plan(req);
  assert.equal(no.state,'infeasible');
  assert.equal(no.spec,null);
  assert.ok(scenicWall.check(req,r.spec).violations.some(x=>x.kind==='inventory'));
});

test('independent audit rejects occupied portals, missing panels, unlisted model and wrong angle',()=>{
  const p=scenicWall.plan(wall);
  const bad=copy(p.spec);
  const name=p.panels.find(x=>x.z===0).name;
  bad.props[name].offset[0]=1;
  const c=scenicWall.check(wall,bad);
  assert.equal(c.ok,false);
  assert.ok(c.violations.some(x=>x.kind==='openingBlocked'));
  assert.ok(c.violations.some(x=>x.kind==='missing'));
  const r=copy(p.spec);
  Object.values(r.assets)[0].model='renamed';
  assert.ok(scenicWall.check(wall,r).violations.some(x=>x.kind==='stock'));
  const rotated=copy(p.spec);
  rotated.props[name].yawDeg=3;
  assert.ok(scenicWall.check(wall,rotated).violations.some(x=>x.kind==='pose'));
  const different=copy(p.spec);
  different.assets.flat.box.max[0]+=.001;
  assert.ok(scenicWall.check(wall,different).violations.some(x=>x.kind==='stockGeometry'));
});

test('budget cutoff distinguishes no candidate, a valid incumbent, and the proved optimum',()=>{
  const req={...wall,widthCells:6,heightCells:1,openings:{},stock:{
    four:panel('four',2,.5),
    three:panel('three',1.5,.5),
    one:panel('one',.5,.5),
  }};
  const shallow=scenicWall.plan({...req,maxStates:1});
  assert.equal(shallow.state,'inconclusive');
  assert.equal(shallow.spec,null);
  const incumbent=scenicWall.plan({...req,maxStates:3});
  assert.equal(incumbent.state,'candidate');
  assert.equal(incumbent.panels.length,3);
  assert.equal(scenicWall.check(req,incumbent.spec).ok,true);
  const best=scenicWall.plan(req);
  assert.equal(best.state,'optimal');
  assert.deepEqual(best.checks.used,{three:2});
});

test('scope limits, unsupported stock, degenerate shapes and invalid portal geometry are refused',()=>{
  for(const f of [
    q=>q.frame.pos=[0,0,,],q=>q.widthCells=25,q=>{q.widthCells=24;q.heightCells=24;},
    q=>q.openings.other={x:1,z:0,w:2,h:1},q=>q.openings.door.w=5,
    q=>q.openings={all:{x:0,z:0,w:6,h:4}},q=>q.stock.flat.scales=[1,1],
    q=>q.stock.flat.box.min=[1,0,1],q=>q.stock.flat.model='0x000000',
    q=>q.stock.flat.pitch=30,q=>q.stock.flat.source='placeholder',q=>q.maxDepthM=.01,
  ]){
    const req=copy(wall);f(req);
    assert.throws(()=>scenicWall.plan(req),/scenicWall/);
  }
  const paradox={...wall,widthCells:17,heightCells:2,openings:{},stock:{unit:panel('unit',.5,.5)}};
  assert.equal(scenicWall.plan(paradox).state,'infeasible','setLayout part limit must not be bypassed');
  paradox.stock.unit=panel('unit',1,.5);
  assert.equal(scenicWall.plan(paradox).state,'infeasible');
});

test('independent matrix search matches minimum panel counts and stock limits for 48 varied walls',()=>{
  let seed=38127;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  for(let i=0;i<48;i++){
    const W=2+Math.floor(rand()*3),H=2+Math.floor(rand()*2);
    const hx=Math.floor(rand()*W),hz=Math.floor(rand()*H);
    const shapes=[[2,2],[2,1],[1,1]].map(([w,h])=>[w,h,1+Math.floor(rand()*4)]);
    const req={...wall,widthCells:W,heightCells:H,openings:{hole:{x:hx,z:hz,w:1,h:1}},
      stock:Object.fromEntries(shapes.map(([w,h,l],i)=>['s'+i,panel('s'+i,w/2,h/2,l)]))};
    const occupied=Array(W*H).fill(false);
    occupied[hz*W+hx]=true;
    const counts=shapes.map(x=>x[2]);
    let minimum=Infinity;
    function enumerate(used){
      if(used>=minimum)return;
      const at=occupied.lastIndexOf(false);
      if(at===-1){minimum=used;return;}
      const ax=at%W,az=Math.floor(at/W);
      for(const [id,[w,h]] of shapes.entries()){
        if(!counts[id])continue;
        for(let x=Math.max(0,ax-w+1);x<=Math.min(W-w,ax);x++)
          for(let z=Math.max(0,az-h+1);z<=Math.min(H-h,az);z++){
            const picked=[];
            for(let u=x;u<x+w;u++)for(let v=z;v<z+h;v++)picked.push(v*W+u);
            if(picked.some(p=>occupied[p]))continue;
            picked.forEach(p=>{occupied[p]=true;});counts[id]--;
            enumerate(used+1);
            picked.forEach(p=>{occupied[p]=false;});counts[id]++;
          }
      }
    }
    enumerate(0);
    const p=scenicWall.plan(req);
    assert.equal(p.state,Number.isFinite(minimum)?'optimal':'infeasible','iteration '+i);
    if(p.ok)assert.equal(p.panels.length,minimum);
  }
});

test('real disconnected MCP discovers, tiles and audits the doorway wall with zero addon requests',{timeout:45_000},async()=>{
  const id='auteur-scenic-wall-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(wall)+';\n'+
      'const p=scenicWall.plan(q),c=scenicWall.check(q,p.spec); const e=setLayout.export(p.spec,{anchor:"wallPlane"}); '+
      'return {mode:p.state,void:p.portals[0].id,checks:c.state,solid:c.coveredCells,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'optimal',void:'door',checks:'covered',solid:18,parts:5,visual:null});
  }finally{close();}
});
