import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install, api } from '../../mcp/lang/modules/aisle.mjs';
import { install as layouts } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {aisle}=install(ctx).globals;
const {setLayout}=layouts(ctx).globals;
const stage={
  anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    shelf:{model:'shelf',source:'model',box:{min:[-.25,-1.5,0],max:[.25,1.5,1.2]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.1,-.1,-.05],max:[.1,.1,.35]}}},
  props:{
    shelf:{asset:'shelf',anchor:'deck',offset:[0,0,0]},
    vase:{asset:'vase',anchor:'other',offset:[0,0,0],on:'shelf',insetM:.01}},
  clearanceM:.05,
};
const t={anchor:'deck',floor:{min:[-4,-2],max:[4,2]},from:[-3,0],to:[3,0],
  widthM:.8,lengthM:.6,heightM:1.9};
const open={...t,floor:{min:[-5,-4],max:[5,4]}};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const copy=x=>structuredClone(x);
const walk=(layout,opts)=>aisle.check(layout,opts,[opts.from,opts.to]);

test('straight command crosses a fully measured slab between clear waypoints',()=>{
  const r=walk(stage,t);
  assert.equal(r.state,'blocked');
  assert.equal(r.failure.leg,0);
  assert.equal(r.failure.obstacle,'prop:shelf');
  close(r.failure.span[0],(3-.25-.4-.1-1e-5)/6);
  close(r.failure.span[1],1-r.failure.span[0]);
  assert.equal(r.path,null);
  const none=aisle.plan(stage,t);
  assert.equal(none.state,'inconclusive');
  assert.equal(none.failure.kind,'noCandidate');
});

test('entire swept rectangle detours, respects the floor anchor, and rechecks after transfer',()=>{
  const a=aisle.plan(stage,open);
  assert.equal(a.state,'planned');
  assert.equal(a.path.length,4);
  assert.ok(a.distanceM>6);
  assert.equal(a.directBlocker.obstacle,'prop:shelf');
  assert.ok(a.path.slice(1,-1).every(p=>Math.abs(p[1])>=1.9));
  assert.deepEqual(a.estimates,['vase']);
  assert.equal(a.executed,false);
  assert.equal(a.worldClearance,null);
  assert.equal(a.visualConfirmed,null);
  assert.equal(a.headingDeg,90);
  assert.equal(aisle.check(stage,open,a.path).state,'clear');
  a.worldPath.forEach(([x,y,z],i)=>{
    close(x,10-a.path[i][1]); close(y,20+a.path[i][0]); close(z,3);
  });
  const rebased=setLayout.rebase(stage,{anchor:'deck',at:[-31,13,7],yawDeg:33});
  assert.equal(aisle.check(rebased.spec,open,a.path).ok,true);
  const moved=copy(stage);
  moved.props.shelf.offset[1]=Math.sign(a.path[1][1])*.05;
  moved.props.vase.offset[0]=-moved.props.shelf.offset[1];
  assert.equal(aisle.check(moved,open,a.path).ok,false);
});

test('refit changes only the cheapest viable root and all its descendants across anchor frames',()=>{
  const original=copy(stage);
  const result=aisle.refit(stage,t,[{shelf:[0,.49]},{shelf:[0,.1]},{shelf:[0,.45]}]);
  assert.equal(result.state,'refit');
  assert.deepEqual(result.attempts.map(a=>a.choice),[null,1,2]);
  assert.equal(result.choice,2);
  assert.deepEqual(result.moves.map(m=>m.name),['shelf','vase']);
  close(result.spec.props.vase.offset[0],-.45);
  close(result.spec.props.vase.offset[1],0);
  assert.equal(setLayout.plan(result.spec).ok,true);
  assert.equal(aisle.check(result.spec,t,result.route.path).ok,true);
  assert.equal(aisle.check(stage,t,result.route.path).ok,false);
  assert.equal(setLayout.export(result.spec,{anchor:'deck',allowEstimates:true}).ok,true);
  assert.deepEqual(stage,original);
  assert.equal(aisle.refit(stage,open,[{shelf:[0,.45]}]).state,'unchanged');
});

test('alternative that moves a rack off stage or into a fixed obstacle cannot pass',()=>{
  const s=copy(stage);
  s.assets.shelf.box.max[2]=2.4;
  s.keepOut={post:{pos:[8.15,20,5.1],box:{min:[-.05,-.05,0],max:[.05,.05,1]}}};
  const r=aisle.refit(s,t,[{shelf:[0,-1.5]},{shelf:[0,.45]}]);
  assert.equal(r.state,'inconclusive');
  assert.deepEqual(r.attempts.map(a=>a.failure.kind),['noCandidate','layout','offFloor']);
  assert.equal(r.spec,null);
  const better=aisle.refit(s,t,[{shelf:[0,-.45]}]);
  assert.equal(better.ok,true);
  assert.deepEqual(better.spec.keepOut.post.pos,[8.15,20,5.1]);
});

test('hanging props, overhead limits and supports are treated as solid layers',()=>{
  const s=copy(stage);
  s.props.shelf.offset[2]=2.01;
  assert.equal(aisle.plan(s,t).straightThrough,true);
  assert.equal(walk(s,{...t,heightM:1.92}).ok,false);
  s.props.shelf.offset[2]=-1.2;
  assert.equal(walk(s,t).failure.obstacle,'prop:vase');
  delete s.props.vase;
  assert.equal(walk(s,t).ok,true);
  s.props.shelf.offset[2]=-1.199;
  assert.equal(walk(s,t).ok,false);
});

test('rotated, off-pivot, scaled and placeholder boxes use their true occupied area',()=>{
  const s=copy(stage);
  delete s.props.vase;
  s.props.shelf={...s.props.shelf,offset:[1,-2.5,0],yawDeg:45,scale:1.5};
  s.assets.shelf={source:'placeholder',box:{min:[0,0,0],max:[.2,2.4,1]}};
  assert.equal(walk(s,open).ok,false);
  const r=aisle.plan(s,open);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.placeholders,['shelf']);
  assert.equal(aisle.check(s,open,r.path).ok,true);
  s.props.shelf.scale=.5;
  assert.equal(walk(s,open).ok,true);
});

test('a rotated local keep-out interrupts only the crossing leg; floor edges also constrain the full width',()=>{
  const s=copy(stage);
  s.props.shelf.offset[2]=4;
  s.keepOut={queue:{anchor:'other',offset:[0,1,0],yawDeg:33,box:{min:[-.001,-.07,0],max:[.001,.07,2]}}};
  const r=aisle.check(s,t,[t.from,[0,0],t.to]);
  assert.equal(r.failure.leg,1);
  assert.equal(r.failure.obstacle,'keepOut:queue');
  assert.equal(aisle.check(s,t,[t.from,[-3.6,.5],t.to]).failure.kind,'floor');
  assert.equal(aisle.plan(s,{...t,to:[1,0]}).failure.endpoint,'to');
  assert.equal(aisle.plan(s,{...t,from:[-3.5,0]}).failure.kind,'floor');
});

test('touching walls are not free; path vertices alone cannot certify clearance',()=>{
  const s=copy(stage);
  delete s.props.vase;
  s.props.shelf.offset[1]=1.9;
  assert.equal(walk(s,open).ok,false);
  s.props.shelf.offset[1]+=2e-5;
  assert.equal(walk(s,open).ok,true);
  assert.equal(aisle.check(s,open,[open.from,[0,.1],open.to]).ok,false);
  const stationary=aisle.plan(s,{...open,from:open.to});
  assert.equal(stationary.distanceM,0);
});

test('refit supports multiple roots and preserves unrelated marks',()=>{
  const s=copy(stage);
  s.props.left={...s.props.shelf,offset:[-1.6,0,0]};
  s.props.far={...s.props.shelf,offset:[6,0,0]};
  const r=aisle.refit(s,t,[{left:[0,.49]},{left:[0,.45],shelf:[0,.45]}]);
  assert.equal(r.choice,1);
  assert.deepEqual(r.spec.props.far.offset,s.props.far.offset);
  close(r.shiftM,.9);
  assert.equal(aisle.check(r.spec,t,r.route.path).ok,true);
});

test('invalid dimensions, stale endpoints, unsupported roots and ambiguous options fail closed',()=>{
  for (const extra of [{heightM:null},{widthM:NaN},{marginM:-1},{yaw:12},{from:[,0]},
    {anchor:'missing'},{floor:{min:[0,0],max:[1,0]}},{to:[0,1,2]}])
    assert.throws(()=>aisle.plan(stage,{...t,...extra}),/aisle/);
  for (const path of [[t.from],[t.from,[1,1]],new Array(5),[t.from,...Array(95).fill(t.to),t.to]])
    assert.throws(()=>aisle.check(stage,t,path),/aisle/);
  for (const edits of [[{vase:[1,2]}],[{missing:[0,1]}],[{shelf:[0,0]}],[],Array(9).fill({shelf:[1,2]})])
    assert.throws(()=>aisle.refit(stage,t,edits),/aisle/);
  assert.throws(()=>aisle.plan({...stage,props:{...stage.props,vase:{...stage.props.vase,on:'vase'}}},t),/setLayout/);
});

test('independent swept polygon separation agrees on 250 deterministic varying arrangements',()=>{
  let seed=38127;
  const rand=()=>{ seed=seed*16807%2147483647;return seed/2147483647; };
  const corners=(x,y,w,h)=>[[x-w,y-h],[x-w,y+h],[x+w,y-h],[x+w,y+h]];
  let through=0,blocked=0;
  for(let i=0;i<250;i++) {
    const s=copy(stage);
    delete s.props.vase;
    const lengthM=.15+rand(),widthM=.15+rand(),marginM=rand()*.1;
    const from=[-3,rand()*4-2],to=[3,rand()*4-2];
    const travel={...open,from,to,widthM,lengthM,marginM};
    const [x,y]=[rand()*2-1,rand()*5-2.5],theta=rand()*Math.PI,scale=.35+rand();
    s.props.shelf={...s.props.shelf,offset:[x,y,0],yawDeg:theta*180/Math.PI,scale};
    const c=Math.cos(theta),q=Math.sin(theta);
    const rack=corners(0,0,.25*scale,1.5*scale).map(([a,b])=>[x+c*a-q*b,y+q*a+c*b]);
    const swept=[from,to].flatMap(([a,b])=>corners(a,b,widthM/2+marginM+1e-5,lengthM/2+marginM+1e-5));
    const separate=[[1,0],[0,1],[c,q],[-q,c],[from[1]-to[1],to[0]-from[0]]].some(([u,v])=>{
      const project=([a,b])=>u*a+v*b;
      return Math.min(...swept.map(project))>Math.max(...rack.map(project))||
        Math.min(...rack.map(project))>Math.max(...swept.map(project));
    });
    const direct=walk(s,travel);
    assert.equal(direct.ok,separate,'arrangement '+i);
    if (separate) through++; else blocked++;
  }
  assert.ok(through>20&&blocked>20);
});

test('public MCP help and disconnected run: repair, recheck, export and reject the stale path', {timeout:45_000},async()=>{
  const id='auteur-aisle-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    for (const {name,sig} of api) {
      const help=(await call('help',{goal:name})).content[0].text;
      assert.ok(help.includes(sig),help.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(stage)+', t='+JSON.stringify(t)+'; '+
      'const fix=aisle.refit(s,t,[{shelf:[0,.45]}]); const c=aisle.check(fix.spec,t,fix.route.path); '+
      'const stale=aisle.check(s,t,fix.route.path); const e=setLayout.export(fix.spec,{anchor:"deck",allowEstimates:true}); '+
      'return {before:aisle.plan(s,t).state, state:fix.state,checked:c.state, original:stale.state,visual:fix.visualConfirmed,parts:e.spec.parts.length};'});
    const message=r.content[0].text;
    assert.ok(!r.isError,message);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(message.slice(message.indexOf('=> ')+3,message.lastIndexOf('\n(')));
    assert.deepEqual(out,{before:'inconclusive',state:'refit',checked:'clear',original:'blocked',visual:null,parts:2});
  } finally { close(); }
});
