import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/set_swap.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {setSwap}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
const layout={anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    rack:{model:'rack',source:'model',box:{min:[-.4,-.3,0],max:[.4,.3,1]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.1,-.1,-.05],max:[.1,.1,.4]}},
  },
  props:{
    hero:{asset:'rack',anchor:'deck',offset:[-1,0,0]},
    double:{asset:'rack',anchor:'deck',offset:[1,0,0]},
    vase:{asset:'vase',anchor:'other',offset:[-.1,-1.2,0],on:'hero',insetM:0},
  }};
const brief={anchor:'deck',targets:{hero:[1,0],double:[-1,0]},parking:{bay:[0,1.8]},floor:{min:[-2,-1],max:[2,2.5]}};

test('a swap needs a shared parking bay, three minimum slides and an independently recheckable reverse',()=>{
  const p=setSwap.plan(layout,brief);
  assert.equal(p.state,'planned');
  assert.equal(p.steps.length,3);
  assert.deepEqual(p.steps.map(x=>x.role),['hero','double','hero']);
  assert.deepEqual(p.steps[0].to,[0,1.8]);
  assert.deepEqual(p.final,brief.targets);
  assert.equal(p.reverseChecked,true);
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);assert.equal(p.executed,false);
  assert.equal(setSwap.check(layout,brief,p.steps).ok,true);
  const inverse={...brief,targets:p.initial};
  assert.equal(setSwap.check(p.spec,inverse,p.reverse).ok,true);
  assert.equal(setLayout.plan(p.spec).ok,true);
  const marks=setLayout.plan(p.spec).marks;
  near(marks.vase.pos,[9.9,20.8,4.05]);
  near(p.spec.props.vase.offset,[-.1,.8,0]);
  assert.deepEqual(layout.props.vase.offset,[-.1,-1.2,0]);
  assert.equal(setLayout.export(p.spec,{anchor:'deck',allowEstimates:true}).spec.parts.length,3);
});

test('participating stacks follow safe ordering; parkingless cycle and truncated search stay distinct',()=>{
  const no=setSwap.plan(layout,{...brief,parking:{}});
  assert.equal(no.state,'infeasible');
  assert.equal(no.spec,null);
  assert.equal(no.first.kind,'sweep');
  assert.equal(setSwap.plan(layout,{...brief,maxStates:1}).state,'inconclusive');
  const staged={...brief,targets:{hero:[1,0],double:[1,1.8]}};
  const go=setSwap.plan(layout,staged);
  assert.equal(go.steps.length,2);
  assert.deepEqual(go.steps.map(s=>s.role),['double','hero']);
});

test('thin rotated keep-out crosses the continuous slide even with both endpoints clear',()=>{
  const q=copy(layout);
  delete q.props.double;
  q.keepOut={post:{anchor:'other',offset:[0,0,0],yawDeg:23,box:{min:[-.02,-.04,0],max:[.02,.04,1]}}};
  const b={...brief,targets:{hero:[1,0]}};
  const direct=[{role:'hero',from:[-1,0],to:[1,0]}];
  const hit=setSwap.check(q,b,direct);
  assert.equal(hit.state,'blocked');
  assert.equal(hit.first.kind,'sweep');
  assert.equal(hit.first.against,'keepOut:post');
  assert.ok(hit.first.interval[0]>.2&&hit.first.interval[1]<.8);
  assert.equal(setSwap.plan(q,b).steps.length,2);
});

test('moving an off-pivot supported descendant can hit an obstruction that the base clears',()=>{
  const q=copy(layout);
  delete q.props.double;
  q.keepOut={beam:{anchor:'deck',offset:[0,.1,1.25],box:{min:[-.06,-.07,0],max:[.06,.07,1]}}};
  const b={...brief,targets:{hero:[1,0]},parking:{}};
  const r=setSwap.plan(q,b);
  assert.equal(r.state,'infeasible');
  assert.equal(r.first.prop,'prop:vase');
  assert.equal(r.first.against,'keepOut:beam');
  delete q.props.vase;
  assert.equal(setSwap.plan(q,b).steps.length,1);
});

test('floor and expanded clearance constrain body footprints, not route pivots',()=>{
  const q=copy(layout);
  delete q.props.double;delete q.props.vase;
  q.keepOut={hedge:{anchor:'deck',offset:[0,.52,0],box:{min:[-.1,-.05,0],max:[.1,.05,1]}}};
  const b={...brief,targets:{hero:[1,0]},parking:{}};
  assert.equal(setSwap.plan(q,b).ok,true);
  assert.equal(setSwap.plan(q,{...b,clearanceM:.18}).ok,false);
  const nearFloor={...b,targets:{hero:[1.7,0]}};
  assert.equal(setSwap.plan(q,nearFloor).first.kind,'floor');
  assert.equal(setSwap.plan(q,{...b,floor:{min:[-1.2,-1],max:[2,2.5]}}).first.endpoint,'initial');
});

test('vertical separation remains explicit and extra conservatism can screen a near-miss',()=>{
  const q=copy(layout);
  delete q.props.double;delete q.props.vase;
  q.keepOut={beam:{anchor:'deck',offset:[0,0,1.1],box:{min:[-.1,-.05,0],max:[.1,.05,.5]}}};
  const b={...brief,targets:{hero:[1,0]},parking:{}};
  assert.equal(setSwap.plan(q,b).ok,true);
  assert.equal(setSwap.plan(q,{...b,clearanceM:.09}).ok,true);
  assert.equal(setSwap.plan(q,{...b,clearanceM:.12}).ok,false);
});

test('recheck rejects reordered, off-catalog or incomplete moves and can detect a stale reverse',()=>{
  const p=setSwap.plan(layout,brief),steps=p.steps;
  assert.equal(setSwap.check(layout,brief,[steps[1],steps[0],steps[2]]).first.kind,'sweep');
  assert.equal(setSwap.check(layout,brief,steps.slice(1)).first.kind,'sweep');
  assert.equal(setSwap.check(layout,brief,steps.slice(0,2)).first.kind,'target');
  const fake=copy(steps);
  fake[0].to=[0,1.62];
  assert.equal(setSwap.check(layout,brief,fake).first.kind,'endpoint');
  fake[0].from=[0,1];
  assert.equal(setSwap.check(layout,brief,fake).first.kind,'staleFrom');
  p.spec.keepOut.stop={anchor:'deck',offset:[0,0,0],box:{min:[-.15,-.15,0],max:[.15,.15,1]}};
  assert.equal(setSwap.check(p.spec,{...brief,targets:p.initial},p.reverse).first.kind,'sweep');
});

test('rebasing the rotated layout does not change move order or nominal distances',()=>{
  const a=setSwap.plan(layout,brief);
  const moved=setLayout.rebase(layout,{anchor:'deck',at:[-31,13,7],yawDeg:33});
  const b=setSwap.plan(moved.spec,brief);
  a.steps.forEach((s,i)=>{assert.equal(s.role,b.steps[i].role);near(s.from,b.steps[i].from);near(s.to,b.steps[i].to);});
  assert.equal(setSwap.check(b.spec,{...brief,targets:b.initial},b.reverse).ok,true);
});

test('invalid roots, floors, repeated parking slots and extra control fields fail closed',()=>{
  for(const f of [
    b=>b.targets.vase=[0,0],b=>b.targets.missing=[0,0],b=>b.targets.hero=[0,0,0],
    b=>b.maxStates=1e6,b=>b.parking.copy=b.parking.bay,b=>b.anchor='missing',
    b=>b.floor.min=[0,3],b=>b.floor.slope=.2,b=>b.clearanceM=-1,b=>b.turning=true,
  ]){
    const b=copy(brief);f(b);
    assert.throws(()=>setSwap.plan(layout,b),/setSwap/);
  }
  assert.ok(setSwap.check(layout,{...brief,targets:{hero:[-1,0]}},[]).ok);
});

test('continuous slide agrees with an independent swept-polygon projection oracle',()=>{
  let seed=38127;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  const corners=(x,y,w,h)=>[[x-w,y-h],[x-w,y+h],[x+w,y-h],[x+w,y+h]];
  let through=0,blocked=0;
  for(let i=0;i<120;i++){
    const q=copy(layout);
    delete q.props.vase;delete q.props.double;
    const theta=rand()*Math.PI,alpha=rand()*Math.PI;
    const start=[-2,rand()*3-1.5],end=[2,rand()*3-1.5],opp=[rand()*1.8-.9,rand()*4-2];
    const c=Math.cos(theta),s=Math.sin(theta),d=Math.cos(alpha),e=Math.sin(alpha);
    q.props.hero.offset=[...start,0];q.props.hero.yawDeg=theta*180/Math.PI;
    q.keepOut={post:{anchor:'deck',offset:[...opp,0],yawDeg:alpha*180/Math.PI,box:{min:[-.25,-.6,0],max:[.25,.6,1]}}};
    const b={anchor:'deck',floor:{min:[-4,-4],max:[4,4]},targets:{hero:end}};
    const swept=[start,end].flatMap(([x,y])=>corners(0,0,.4,.3).map(([a,b])=>[x+c*a-s*b,y+s*a+c*b]));
    const staticPoly=corners(0,0,.25,.6).map(([a,b])=>[opp[0]+d*a-e*b,opp[1]+e*a+d*b]);
    const axes=[[c,s],[-s,c],[d,e],[-e,d],[start[1]-end[1],end[0]-start[0]]];
    const separated=axes.some(([u,v])=>{
      const project=([a,b])=>u*a+v*b;
      return Math.min(...swept.map(project))>Math.max(...staticPoly.map(project)) ||
        Math.min(...staticPoly.map(project))>Math.max(...swept.map(project));
    });
    const check=setSwap.check(q,b,[{role:'hero',from:start,to:end}]);
    assert.equal(check.ok,separated,'arrangement '+i);
    if(separated)through++;else blocked++;
  }
  assert.ok(through>20&&blocked>20);
});

test('real disconnected MCP discovers, solves, rechecks and exports a reset sequence with no addon requests',{timeout:45_000},async()=>{
  const id='auteur-set-swap-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(layout)+',b='+JSON.stringify(brief)+';\n'+
      'const p=setSwap.plan(s,b); const f=setSwap.check(s,b,p.steps), back=setSwap.check(p.spec,{...b,targets:p.initial},p.reverse);'+
      'const e=setLayout.export(p.spec,{anchor:"deck",allowEstimates:true});'+
      'return {mode:p.state,steps:p.steps.length,forward:f.state,reverse:back.state,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',steps:3,forward:'checked',reverse:'checked',parts:3,visual:null});
  }finally{close();}
});
