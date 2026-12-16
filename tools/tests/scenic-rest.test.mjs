import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/scenic_rest.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {scenicRest}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
const layout={anchors:{deck:{pos:[10,20,3],yawDeg:90},side:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{base:{model:'plinth',source:'model',box:{min:[-.4,-.4,0],max:[.4,.4,1]}}},
  props:{left:{asset:'base',anchor:'deck',offset:[-1,0,0]},right:{asset:'base',anchor:'side',offset:[0,1,0]}}};
const brief={anchor:'deck',supports:['left','right'],piece:{name:'display',assetName:'artStock',
  model:'artwork',source:'model',box:{min:[-1.6,-.3,-.05],max:[1.6,.3,.2]},balance:[0,0]},
  poses:[{at:[0,0]},{at:[.6,0]}]};

test('geometric contact can span an unsupported gap in the middle while preserving scoped prefab choices',()=>{
  const plan=scenicRest.plan(layout,brief);
  assert.equal(plan.state,'screened');
  assert.equal(plan.selection.pose,0);
  assert.equal(plan.selection.bottomM,1);
  assert.equal(plan.screen.supportCount,2);
  assert.ok(Math.abs(plan.screen.balanceMarginM-.3)<1e-7);
  assert.deepEqual(plan.screen.contacts.map(c=>c.id),['left','right']);
  assert.ok(plan.screen.contacts.every(c=>Math.abs(c.areaM2-.48)<1e-7));
  near(plan.screen.worldBalancePoint,[10,20,4]);
  assert.equal(plan.worldClearance,null);
  assert.equal(plan.visualConfirmed,null);
  assert.equal(plan.executed,false);
  assert.equal(scenicRest.check(plan.spec,brief).ok,true);
  assert.equal(setLayout.export(plan.spec,{anchor:'deck'}).spec.parts.length,3);
  assert.equal(setLayout.export(plan.pieceSpec,{anchor:'deck'}).spec.parts.length,1);
  plan.spec.assets.base.box.max[0]=10;
  plan.spec.assets.artStock.box.max[0]=20;
  assert.equal(layout.assets.base.box.max[0],.4);
  assert.equal(brief.piece.box.max[0],1.6);
  assert.equal(plan.pieceSpec.assets.artStock.box.max[0],1.6);
});

test('screen ranks greater signed margin, including an explicit marked point off the pivot',()=>{
  const b=copy(brief);
  b.piece.balance=[.3,.15];
  b.piece.box.min[1]=-.6;b.piece.box.max[1]=.6;
  b.poses=[{at:[0,.13]},{at:[0,-.17]},{at:[0,0]}];
  const r=scenicRest.plan(layout,b);
  assert.equal(r.state,'screened');
  assert.equal(r.selection.pose,1);
  near(r.screen.balancePoint,[.3,-.02]);
  assert.ok(r.screen.balanceMarginM>.37);
});

test('off-centre stock pivot and explicit scaling keep the modeled marked point above the support region',()=>{
  const b=copy(brief);
  b.poses=[{at:[-1.6,0],yawDeg:0}];
  b.piece.box={min:[0,-.6,-.2],max:[6.4,.6,.4]};
  b.piece.balance=[3.2,0];
  b.piece.scale=.5;
  const r=scenicRest.plan(layout,b);
  assert.equal(r.ok,true);
  near(r.screen.balancePoint,[0,0]);
  near(r.spec.props.display.offset,[-1.6,0,1.1]);
});

test('changed height does not produce a coplanar-contact claim outside the chosen band',()=>{
  const q=copy(layout);
  q.props.right.offset[2]=.0015;
  const tight=scenicRest.plan(q,brief);
  assert.equal(tight.ok,false);
  assert.equal(tight.tried,4);
  assert.ok(tight.first.kind==='penetration'||tight.first.kind==='contactCount');
  const loose={...brief,contactBandM:.002};
  const r=scenicRest.plan(q,loose);
  assert.equal(r.ok,true);
  assert.ok(r.screen.contacts[0].gapM>.001);
  assert.equal(scenicRest.check(r.spec,brief).state,'blocked');
  const edited=copy(r.spec);
  edited.props.display.offset[2]-=.003;
  assert.ok(scenicRest.check(edited,loose).violations.some(x=>x.kind==='penetration'));
});

test('a corner overlap too small or an unsupported point fails even if the whole box spans two supports',()=>{
  const b={...brief,poses:[{at:[.78,0]}],minAreaM2:.23};
  const a=scenicRest.plan(layout,b);
  assert.equal(a.ok,false);
  assert.equal(a.first.kind,'contactCount');
  const changed=copy(brief);
  changed.piece.balance=[1.54,0];
  changed.poses=[{at:[0,0]}];
  const r=scenicRest.plan(layout,changed);
  assert.equal(r.first.kind,'balanceInset');
  assert.ok(r.first.got<0);
});

test('undeclared scenery and protected keep-outs still block the combined model',()=>{
  const q=copy(layout);
  q.keepOut={route:{anchor:'deck',offset:[0,0,.98],box:{min:[-.16,-.16,0],max:[.16,.16,.3]}}};
  assert.equal(setLayout.plan(q).ok,true);
  const a=scenicRest.plan(q,{...brief,poses:[{at:[0,0]}]});
  assert.equal(a.first.kind,'layout');
  assert.ok(a.first.first.keepOut==='route');
  const p=scenicRest.plan(layout,brief);
  p.spec.keepOut=q.keepOut;
  assert.equal(scenicRest.check(p.spec,brief).state,'blocked');
});

test('recheck rejects changed identity or actual pose without relying on candidate list',()=>{
  const p=scenicRest.plan(layout,brief);
  const shifted=copy(p.spec);
  shifted.props.display.offset[1]=.04;
  assert.equal(scenicRest.check(shifted,brief).ok,true);
  shifted.props.display.offset[1]=.73;
  assert.equal(scenicRest.check(shifted,brief).state,'blocked');
  const fake=copy(p.spec);
  fake.assets.artStock.model='different';
  assert.equal(scenicRest.check(fake,brief).violations[0].kind,'pieceMismatch');
});

test('non-planar and malformed briefs fail safely instead of changing scene options',()=>{
  assert.throws(()=>scenicRest.plan({...layout,clearanceM:.1},brief),/scenicRest.*clearanceM/);
  for(const f of [
    b=>b.supports.push('right'),b=>b.supports[0]='missing',b=>b.piece.name='LEFT',
    b=>b.piece.balance=[3,0],b=>b.piece.box.min=[1,0,1],b=>b.piece.scale=2,
    b=>b.piece.assetName='base',b=>b.contactBandM=.5,b=>b.poses.push(b.poses[0]),
    b=>b.poses[0].pitchDeg=15,b=>b.minSupports=3,b=>delete b.poses,
  ]){
    const b=copy(brief);f(b);
    assert.throws(()=>scenicRest.plan(layout,b),/scenicRest/);
  }
});

test('analytic axis-aligned patch rectangles agree with an independent clipped-area-and-hull oracle',()=>{
  let seed=38127;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  for(let i=0;i<80;i++){
    const x=(rand()-.5)*1.8,y=(rand()-.5)*.8;
    const b={...brief,poses:[{at:[x,y]}],minAreaM2:.001,insetM:0};
    const patches=[-1,1].map(cx=>{
      const r=[Math.max(x-1.6,cx-.4),Math.min(x+1.6,cx+.4),Math.max(y-.3,-.4),Math.min(y+.3,.4)];
      return {box:r,area:Math.max(0,r[1]-r[0])*Math.max(0,r[3]-r[2])};
    });
    const pass=patches.every(p=>p.area>=.001)&&x>=patches[0].box[0]&&x<=patches[1].box[1];
    const actual=scenicRest.plan(layout,b);
    assert.equal(actual.ok,pass,'control '+i);
    if(pass){
      patches.forEach((r,j)=>assert.ok(Math.abs(actual.screen.contacts[j].areaM2-r.area)<1e-7));
      assert.ok(Math.abs(actual.screen.balanceMarginM-Math.min(
        x-patches[0].box[0],patches[1].box[1]-x,y-patches[0].box[2],patches[0].box[3]-y))<1e-7);
    }
  }
});

test('rotated, individually posed supports retain the same measured patch areas after rebase',()=>{
  const q=copy(layout);
  q.assets.base.box.max[1]=.2;
  q.assets.base.box.min[1]=-.2;
  q.props.left.yawDeg=30;
  q.props.right.yawDeg=-120;
  const b=copy(brief);
  b.piece.box.min[1]=-.5;
  b.piece.box.max[1]=.5;
  b.poses=[{at:[0,0]}];
  const a=scenicRest.plan(q,b);
  assert.equal(a.ok,true);
  a.screen.contacts.forEach(c=>assert.ok(Math.abs(c.areaM2-.32)<1e-7));
  const moved=setLayout.rebase(a.spec,{anchor:'deck',at:[-30,55,7],yawDeg:13});
  const c=scenicRest.check(moved.spec,b);
  assert.equal(c.ok,true);
  assert.ok(Math.abs(c.balanceMarginM-a.screen.balanceMarginM)<1e-7);
  assert.notDeepEqual(c.worldFootprint,a.screen.worldFootprint);
});

test('real disconnected MCP discovers fit, rechecks both contacts and exports only the addition',{timeout:45_000},async()=>{
  const id='auteur-scenic-rest-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(layout)+',b='+JSON.stringify(brief)+';\n'+
      'const p=scenicRest.plan(s,b),c=scenicRest.check(p.spec,b); const e=setLayout.export(p.pieceSpec,{anchor:"deck"});'+
      'return {mode:p.state,rechecked:c.state,contacts:c.supportCount,margin:Math.round(c.balanceMarginM*100),parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'screened',rechecked:'screened',contacts:2,margin:30,parts:1,visual:null});
  }finally{close();}
});
