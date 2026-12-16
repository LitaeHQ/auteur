import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/scenic_replace.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {scenicReplace}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const box=(model,min,max,extra={})=>({model,source:'model',box:{min,max},...extra});
const s={
  anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    base:box('platform',[-.5,-.4,0],[.5,.4,1]),
    item:box('item',[-.05,-.05,-.1],[.05,.05,.2]),
  },
  props:{
    left:{asset:'base',anchor:'deck',offset:[-1.2,0,0]},
    right:{asset:'base',anchor:'deck',offset:[1.2,0,0]},
    cup:{asset:'item',anchor:'other',offset:[-.1,-1.2,0],on:'left',insetM:.01},
  },
};
const brief={stock:{
  shared:box('substitute_platform',[-.5,-.4,0],[.5,.4,1],{limit:1}),
  narrow:box('narrow_platform',[-.45,-.4,0],[.45,.4,1]),
},roles:{
  left:{choices:[{asset:'shared'},{asset:'narrow'}]},
  right:{choices:[{asset:'shared'}]},
}};

test('shared stock is reserved for the constrained role, with no incidental follower motion',()=>{
  const r=scenicReplace.plan(s,brief);
  assert.equal(r.state,'planned');
  assert.equal(r.spec.props.left.asset,'narrow');
  assert.equal(r.spec.props.right.asset,'shared');
  assert.ok(r.stats.rejectedInventory>0);
  assert.deepEqual(r.inventory,{narrow:1,shared:1});
  assert.deepEqual(r.followers,[]);
  near(r.roles[0].iou,.9); near(r.roles[1].iou,1);
  assert.equal(r.visualConfirmed,null);assert.equal(r.worldClearance,null);assert.equal(r.executed,false);
  assert.equal(scenicReplace.check(s,brief,r.spec).state,'checked');
  assert.equal(setLayout.export(r.spec,{anchor:'deck'}).spec.parts.length,3);
  r.spec.assets.base.box.max[0]=10;
  r.spec.assets.narrow.box.min[1]=-5;
  assert.equal(s.assets.base.box.max[0],.5);
  assert.equal(brief.stock.narrow.box.min[1],-.4);
});

test('top alignment preserves a supported follower where bottom alignment would lift it',()=>{
  const b={stock:{taller:box('alternate',[-.5,-.4,0],[.5,.4,1.15])},
    roles:{left:{choices:[{asset:'taller'}]}}};
  const bad=scenicReplace.plan(s,b);
  assert.equal(bad.state,'blocked');
  assert.equal(bad.first.kind,'follower');
  b.roles.left.align=['center','center','max'];
  const good=scenicReplace.plan(s,b);
  assert.equal(good.state,'planned');
  near(good.spec.props.left.offset[2],-.15);
  assert.deepEqual(good.followers,[]);
  near(setLayout.plan(good.spec).marks.cup.pos[2],setLayout.plan(s).marks.cup.pos[2]);
});

test('face offset and a quarter turn find a stock panel with a different off-centre pivot',()=>{
  const b={stock:{rotate:box('rotated',[0,.2,-.25],[.8,1.2,.75])},
    roles:{left:{choices:[{asset:'rotate'},{asset:'rotate',yawDeg:90}],minIoU:1,maxFaceDriftM:.001}}};
  const r=scenicReplace.plan(s,b);
  assert.equal(r.ok,true);
  assert.equal(r.roles[0].selected.yaw,90);
  near(r.roles[0].iou,1);
  near(r.roles[0].overlapM3,.8);
  near(r.spec.props.left.offset[0],-.5);
  near(r.spec.props.left.offset[1],-.4);
  near(r.spec.props.left.offset[2],.25);
});

test('volume overlap catches diagonal loss even when a loose per-face bound would accept it',()=>{
  const q=copy(s);
  q.assets.base=box('square',[-.5,-.5,0],[.5,.5,1]);
  const b={stock:{alt:box('square2',[-.5,-.5,0],[.5,.5,1])},
    roles:{right:{choices:[{asset:'alt',yawDeg:45}],minIoU:.9,maxFaceDriftM:1}}};
  const p=scenicReplace.plan(q,b);
  assert.equal(p.state,'blocked');
  assert.equal(p.first.kind,'metric');
  near(p.first.iou,Math.SQRT1_2);
  b.roles.right.minIoU=.65;
  const r=scenicReplace.plan(q,b);
  assert.equal(r.ok,true);
  near(r.roles[0].iou,Math.SQRT1_2);
});

test('final mounted height is checked after simultaneous replacement of a parent and its supported prop',()=>{
  const b={stock:{
    alto:box('new_platform',[-.5,-.4,0],[.5,.4,1.1]),
    glass:box('glass',[-.05,-.05,-.05],[.05,.05,.25]),
  },roles:{
    left:{choices:[{asset:'alto'}],align:['center','center','max']},
    cup:{choices:[{asset:'glass'}],minIoU:1,maxFaceDriftM:.001},
  }};
  const r=scenicReplace.plan(s,b);
  assert.equal(r.ok,true);
  near(r.roles[1].iou,1);
  assert.equal(r.spec.props.cup.on,'left');
  assert.equal(r.spec.props.cup.offset[2],0);
  near(setLayout.plan(r.spec).marks.cup.pos[2],4.05);
});

test('keep-outs still block a geometry match and estimates remain estimates at export',()=>{
  const q=copy(s);
  q.keepOut={pipe:{anchor:'deck',offset:[-1.2,0,1.06],box:{min:[-.3,-.25,0],max:[.3,.25,.3]}}};
  delete q.props.cup;
  assert.equal(setLayout.plan(q).ok,true);
  const b={stock:{taller:box('alternate',[-.5,-.4,0],[.5,.4,1.15],{source:'estimate'})},
    roles:{left:{choices:[{asset:'taller'}]}}};
  const bad=scenicReplace.plan(q,b);
  assert.equal(bad.first.kind,'layout');
  assert.equal(bad.first.first.keepOut,'pipe');
  b.roles.left.align=['center','center','max'];
  const p=scenicReplace.plan(q,b);
  assert.equal(p.ok,true);
  assert.equal(setLayout.export(p.spec,{anchor:'deck'}).ok,false);
  assert.equal(setLayout.export(p.spec,{anchor:'deck',allowEstimates:true}).ok,true);
});

test('stale or unauthorized pose, asset, anchor and keep-out changes are independently rejected',()=>{
  const q=copy(s);
  q.keepOut={reserve:{anchor:'deck',offset:[0,2,0],box:{min:[-.5,-.5,0],max:[.5,.5,2]}}};
  const p=scenicReplace.plan(q,brief);
  for(const f of [
    draft=>draft.props.left.offset[1]+=.01,
    draft=>draft.props.cup.offset[0]+=.01,
    draft=>draft.assets.narrow.model='unlisted',
    draft=>draft.anchors.deck.yawDeg+=.01,
    draft=>delete draft.keepOut.reserve,
    draft=>draft.clearanceM=.005,
    draft=>delete draft.props.cup,
  ]){
    const changed=copy(p.spec);f(changed);
    const check=scenicReplace.check(q,brief,changed);
    assert.ok(!check.ok);
    assert.ok(check.issues.some(x=>x.kind==='scope'||x.kind==='choiceOrAlignment'));
  }
});

test('budget differentiates an unchecked result and an audited incumbent',()=>{
  const b={stock:{better:box('better',[-.5,-.4,0],[.5,.4,1]),near:box('near',[-.46,-.4,0],[.46,.4,1]),
    poor:box('poor',[-.2,-.35,0],[.2,.35,1])},roles:{right:{choices:[{asset:'near'},{asset:'better'}]}},maxChecks:1};
  const p=scenicReplace.plan(s,b);
  assert.equal(p.state,'candidate');
  assert.equal(p.spec.props.right.asset,'near');
  assert.equal(scenicReplace.check(s,b,p.spec).ok,true);
  b.roles.right.choices.unshift({asset:'poor'});
  const x=scenicReplace.plan(s,b);
  assert.equal(x.state,'inconclusive');
  assert.equal(x.spec,null);
  b.maxChecks=3;
  assert.equal(scenicReplace.plan(s,b).spec.props.right.asset,'better');
});

test('invalid stock, aliasing, roles and duplicate variants never alter the source spec',()=>{
  const original=copy(s);
  for(const f of [
    b=>b.stock.base=b.stock.shared,b=>b.roles.missing=b.roles.left,b=>b.stock.shared.limit=-1,
    b=>b.roles.left.choices[0].scale=2,b=>b.roles.left.choices.push({asset:'shared',yawDeg:360}),
    b=>b.roles.left.align=['max','min','pivot'],b=>b.stock.shared.box.min=[1,1,1],
    b=>b.stock.shared.source='placeholder',b=>b.followerTolM=.6,
  ]){
    const q=copy(brief);f(q);
    assert.throws(()=>scenicReplace.plan(s,q),/scenicReplace/);
  }
  assert.deepEqual(s,original);
});

test('real disconnected MCP discovers stock substitutions, audits them and exports mapped parts',{timeout:45_000},async()=>{
  const id='auteur-scenic-replace-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(s)+',b='+JSON.stringify(brief)+';\n'+
      'const p=scenicReplace.plan(s,b),a=scenicReplace.check(s,b,p.spec); const e=setLayout.export(p.spec,{anchor:"deck"});'+
      'return {mode:p.state,verify:a.state,stock:a.inventory,followers:a.followers.length,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',verify:'checked',stock:{narrow:1,shared:1},followers:0,parts:3,visual:null});
  }finally{close();}
});
