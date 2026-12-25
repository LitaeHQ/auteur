// Static preflight: one real offline MCP run and a stubbed addon receipt at
// the existing prefab build boundary. No game, model assets, or native calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { install,api } from '../../mcp/lang/modules/set_layout.mjs';
import { RUNNING } from './fake-bridge.mjs';

const set = install({GtaError:Error}).globals.setLayout;
const fixture = {
  anchors:{
    window:{from:'deck',offset:[2,3,0],yawDeg:30},deck:{pos:[10,20,1],yawDeg:90},
    corner:{pos:[17,27,1],yawDeg:20}
  },
  assets:{
    bench:{model:'stage_block',source:'model',box:{min:[-1,-.7,-.2],max:[1.2,.7,1.1]}},
    vase:{model:'small_vessel',source:'model',box:{min:[-.18,-.3,-.25],max:[.18,.3,.3]}},
    curtain:{source:'placeholder',label:'Closed paper screen',box:{min:[-.6,-.05,0],max:[.6,.05,2]}},
  },
  props:{
    urn:{asset:'vase',anchor:'window',offset:[.35,.2,0],on:'plinth',insetM:.2,yawDeg:45,scale:.5},
    plinth:{asset:'bench',anchor:'window',offset:[0,0,0],scale:1.5},
    screen:{asset:'curtain',anchor:'corner',offset:[1,0,0]},
    setAnchorTest:{asset:'vase',anchor:'corner',offset:[-1,0,0]},
  },
  keepOut:{aisle:{anchor:'deck',offset:[0,6,0],box:{min:[-.5,-.4,0],max:[.5,.4,2]}}},
  clearanceM:.1,
};
const close = (x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' ≠ '+y);
const equal3 = (x,y)=>x.forEach((v,i)=>close(v,y[i]));
const clone = x=>structuredClone(x);
const box = {min:[-.5,-.5,-.5],max:[.5,.5,.5]};
const two = (x,y,z,clearanceM=0)=>({anchors:{a:{pos:[0,0,0]}},
  assets:{box:{source:'model',model:'box_model',box}},
  props:{a:{asset:'box',anchor:'a',offset:[0,0,0]},b:{asset:'box',anchor:'a',offset:[x,y,z]}},clearanceM
});

test('out-of-order anchors and supports preserve pivot, heading, base bounds and top contact exactly once',()=>{
  const r=set.plan(fixture);
  assert.equal(r.state,'planned');
  equal3(r.anchors.window.pos,[7,22,1]);
  assert.equal(r.anchors.window.yawDeg,120);
  const a=r.marks.plinth, b=r.marks.urn;
  equal3(a.pos,[7,22,1]);
  equal3(a.box.min,[-1.5,-1.05,-.3]);
  equal3(a.box.max,[1.8,1.05,1.65]);
  equal3(b.box.frame.rot,[0,0,165]);
  close(b.pos[2]+b.box.min[2],2.65);
  close(b.pos[2],2.775);
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.worldClearance,null);
  assert.equal(r.executed,false);
  assert.deepEqual(r.placeholders,['screen']);
  assert.deepEqual(fixture.assets.bench.box.max,[1.2,.7,1.1]);
});

test('rotated, diagonal and vertically separated boxes use real solid clearance, not AABB or pivot spacing',()=>{
  const flat=set.plan(two(1.3,1.4,0,.49));
  close(flat.minGapM,.5);
  assert.equal(flat.state,'planned');
  const diag=set.plan(two(1.3,1.4,1.2,.54));
  close(diag.minGapM,Math.hypot(.3,.4,.2));
  assert.equal(diag.state,'blocked');
  assert.equal(diag.conflicts[0].kind,'clearance');
  const thin=two(-.35/Math.SQRT2,.35/Math.SQRT2,0,.1);
  thin.assets.box={...thin.assets.box,box:{min:[-2,-.1,-.1],max:[2,.1,.1]}};
  thin.props.a.yawDeg=thin.props.b.yawDeg=45;
  const r=set.plan(thin);
  assert.equal(r.ok,true);
  close(r.minGapM,.15);
  const overlap=set.plan(two(.25,.25,0));
  close(overlap.minGapM,-.75);
  assert.equal(overlap.conflicts[0].against,'b');
  assert.equal(set.plan(two(1,0,0)).ok,true);
  assert.equal(set.plan(two(1,0,0,.001)).ok,false);
});

test('on-top bypasses only that one exact pair; overhangs, neighbour collisions and blocked keep-outs remain',()=>{
  const s=clone(fixture);
  s.props.urn.offset[0]=1.74;
  const r=set.plan(s);
  assert.equal(r.ok,false);
  assert.equal(r.conflicts[0].kind,'support');
  assert.equal(r.conflicts[0].on,'plinth');
  assert.ok(r.conflicts[0].actualInsetM<0);
  const t=clone(fixture);
  t.props.second={...t.props.urn};
  t.keepOut.post={pos:[7,22,2.4],box:{min:[-.8,-.4,0],max:[.8,.4,.6]}};
  const failures=set.plan(t).conflicts;
  assert.ok(failures.some(f=>f.prop==='urn' && f.against==='second'));
  assert.ok(failures.some(f=>f.keepOut==='post' && f.gapM<0));
  assert.ok(failures.every(f=>!(f.against==='plinth' && (f.prop==='urn' || f.prop==='second'))));
});

test('rebasing preserves enclosing geometry across all roots but demands a new answer for world keep-outs',()=>{
  const s=clone(fixture);
  s.keepOut.post={pos:[500,500,500],box};
  const p=set.plan(s);
  assert.throws(()=>set.rebase(s,{anchor:'window',at:[0,0,2],yawDeg:15}),/world keepOut/);
  const r=set.rebase(s,{anchor:'window',at:[0,0,2],yawDeg:15,worldKeepOut:{}});
  equal3(r.plan.anchors.window.pos,[0,0,2]);
  assert.equal(r.plan.anchors.window.yawDeg,15);
  assert.equal(r.plan.ok,true,r.plan.conflicts);
  equal3(s.anchors.deck.pos,[10,20,1]);
  close(r.plan.marks.urn.pos[2]-r.plan.marks.plinth.pos[2],p.marks.urn.pos[2]-p.marks.plinth.pos[2]);
  close(r.plan.minGapM,set.plan(fixture).minGapM);
  assert.ok(r.spec.keepOut.aisle);
  assert.equal(r.spec.keepOut.post,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(r.spec)),r.spec);
  const blocked=set.rebase(s,{anchor:'window',at:[0,0,2],yawDeg:15,worldKeepOut:{post:{pos:[0,0,2],box}}});
  assert.equal(blocked.plan.ok,false);
  assert.ok(blocked.plan.conflicts.some(f=>f.keepOut==='post'));
  assert.throws(()=>set.rebase(s,{anchor:'window',at:[0,0,2],yawDeg:15,worldKeepOut:{Aisle:{pos:[0,0,0],box}}}),/duplicates/);
});

test('export gives yaw-compensated prefab input, requires explicit omissions and refuses imagined supports',()=>{
  const r=set.export(fixture,{anchor:'deck'});
  assert.equal(r.state,'blocked');
  assert.equal(r.spec,null);
  const s=clone(fixture);
  s.assets.vase.source='estimate';
  assert.match(set.export(s,{anchor:'deck',omitPlaceholders:true}).reasons[0],/estimated/);
  const out=set.export(s,{anchor:'deck',omitPlaceholders:true,allowEstimates:true,name:'gallery-display'});
  assert.equal(out.state,'ready');
  assert.equal(out.executed,false);
  assert.equal(out.spec.name,'gallery-display');
  assert.deepEqual(out.omitted,['screen']);
  assert.equal(out.spec.parts.length,3);
  assert.deepEqual(out.estimateNames,['urn','setAnchorTest']);
  assert.deepEqual(out.spec.at,[10,20,1]);
  assert.equal(out.spec.heading,90);
  const top=out.spec.parts.find(p=>p.name==='urn'), base=out.spec.parts.find(p=>p.name==='plinth');
  equal3(base.offset,[2,3,0]);
  assert.deepEqual(base.rot,[0,0,30]);
  assert.deepEqual(top.rot,[0,0,75]);
  assert.equal(top.scale,.5);
  assert.ok(!base.children && !top.children);
  s.assets.bench={source:'placeholder',box:s.assets.bench.box};
  const unsupported=set.export(s,{anchor:'deck',omitPlaceholders:true,allowEstimates:true});
  assert.match(unsupported.reasons.join(' '),/urn rests on placeholder plinth/);
  assert.equal(unsupported.spec,null);
  const p=clone(fixture);
  p.props.urn.offset[0]=2;
  assert.match(set.export(p,{omitPlaceholders:true}).reasons[0],/unresolved geometry/);
});

test('bad cycles, ambiguous names, scaled or wrong-model snapshots never become layouts',()=>{
  for (const edit of [
    s=>{s.anchors.window.from='window'},
    s=>{s.props.plinth.on='urn'},
    s=>{s.props.urn.offset[2]=1},
    s=>{s.props.urn.on='missing'},
    s=>{s.props.urn.asset='missing'},
    s=>{s.props.urn.scale=21},
    s=>{s.props.urn.offset=[0,,0]},
    s=>{s.props.urn.rot=[10,20,30]},
    s=>{s.props.URN=s.props.urn},
    s=>{s.assets.vase.box.scale=.6},
    s=>{s.assets.vase.box.model='0xABC123'},
    s=>{s.assets.vase.box.kind='vehicle'},
    s=>{s.assets.vase.box.min=[.18,.3,.3]},
    s=>{s.assets.curtain.model='fake'},
    s=>{s.anchors.deck={pos:[0,0,0],from:'window',offset:[0,0,0]}},
    s=>{s.keepOut.aisle.pos=[0,0,0]},
    s=>{s.clearanceM=null},
  ]) {
    const s=clone(fixture);
    edit(s);
    assert.throws(()=>set.plan(s),/setLayout/);
  }
  const ok=clone(fixture);
  ok.assets.vase.box={...ok.assets.vase.box,model:'small_vessel',kind:'object',entity:{},frame:{pos:[100,100,100]}};
  const r=set.rebase(ok,{anchor:'window',at:[0,0,1],yawDeg:0});
  assert.equal(r.plan.ok,true);
  assert.equal(r.spec.assets.vase.box.entity,undefined);
});

test('a dense conflict report is bounded independently of complete validation',()=>{
  const s=two(0,0,0);
  s.props=Object.fromEntries(Array.from({length:32},(_,i)=>['p'+i,s.props.a]));
  const r=set.plan(s);
  assert.equal(r.conflictCount,32*31/2);
  assert.equal(r.conflicts.length,12);
  assert.equal(r.conflictsTruncated,true);
  assert.equal(r.ok,false);
});

test('existing prefab.build consumes the clean request unchanged in a stubbed language run',async()=>{
  const engine=new Engine();
  engine.know=async()=>null;
  engine.hello=async()=>({player:'0x9:0x9',protocol:4,simulator:true,pid:27,instance:'geometry-fixture'});
  const calls=[];
  engine.bridge={...RUNNING,connect:async()=>{},notices:[],noticesTold:0, request:async(op,value)=>{
    calls.push({op,value:structuredClone(value)});
    return {ok:true,state:'verified',value:{assembly:'fixture',name:'set-check',partsRead:[]}};
  }};
  const r=await engine.run('const draft=setLayout.export('+JSON.stringify(fixture)+
    ',{anchor:"deck",omitPlaceholders:true}); const a=await prefab.build(draft.spec); return a.id');
  assert.equal(r.ok,true,r.error);
  assert.equal(r.value,'fixture');
  assert.deepEqual(calls.map(x=>x.op),['assembly.build']);
  const payload=calls[0].value;
  assert.deepEqual(payload.root,{kind:'anchor',name:'set-anchor'});
  assert.equal(payload.parts.length,3);
  assert.equal(payload.heading,90);
  assert.deepEqual(payload.at,[10,20,1]);
  const top=payload.parts.find(p=>p.name==='urn');
  assert.deepEqual(top.rotDeg,[0,0,75]);
  assert.equal(top.scale,.5);
  assert.equal(top.model,'small_vessel');
});

test('real disconnected MCP discovers preflight, rebases data, and exports without a game request', {timeout:45_000},async()=>{
  const id='auteur-set-layout-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    for (const {name,sig} of api) assert.ok((await call('help',{goal:name})).content[0].text.includes(sig));
    const r=await call('run',{code:'const inSpec='+JSON.stringify(fixture)+
      '; const moved=setLayout.rebase(inSpec,{anchor:"window",at:[100,200,7],yawDeg:30}); '+
      'const e=setLayout.export(moved.spec,{anchor:"window",omitPlaceholders:true}); '+
      'return {plan:moved.plan.state,visual:moved.plan.visualConfirmed,pivot:moved.plan.marks.urn.pos,export:e.spec};'});
    const t=r.content[0].text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);
    const o=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(o.plan,'planned');
    assert.equal(o.visual,null);
    assert.deepEqual(o.export.at,[100,200,7]);
    assert.equal(o.export.heading,30);
    assert.equal(o.pivot[2],8.775);
  } finally { close(); }
});
