import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/set_merge.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {setMerge}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
const base={anchors:{deck:{pos:[10,20,3],yawDeg:90},stall:{from:'deck',offset:[0,0,0]}},
  assets:{
    rack:{model:'rack',source:'model',box:{min:[-.4,-.3,0],max:[.4,.3,1]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.07,-.07,0],max:[.07,.07,.45]}},
  },
  props:{
    left:{asset:'rack',anchor:'stall',offset:[-1,0,0]},
    right:{asset:'rack',anchor:'deck',offset:[1,0,0]},
  }};
const branches=()=>[copy(base),copy(base)];

test('clean disjoint edits merge into a checked set without changing either source draft',()=>{
  const [a,b]=branches();
  a.props.left.offset[0]=-2;b.props.right.offset[0]=2;
  const r=setMerge.plan(base,a,b);
  assert.equal(r.state,'merged');
  assert.equal(r.conflictCount,0);
  assert.equal(setLayout.plan(r.spec).ok,true);
  near(r.spec.props.left.offset,[-2,0,0]);near(r.spec.props.right.offset,[2,0,0]);
  assert.equal(r.visualConfirmed,null);assert.equal(r.worldClearance,null);assert.equal(r.executed,false);
  assert.equal(a.props.right.offset[0],1);assert.equal(b.props.left.offset[0],-1);
  r.spec.assets.rack.box.min[0]=-10;
  assert.equal(base.assets.rack.box.min[0],-.4);
});

test('direct incompatible edits require exactly pinned picks and cannot be reused after a branch changes',()=>{
  const [a,b]=branches();
  a.props.left.offset[0]=-2;b.props.left.offset[0]=-3;
  const bad=setMerge.plan(base,a,b);
  assert.equal(bad.reason,'authoredConflict');
  assert.deepEqual(bad.conflicts,[{kind:'direct',path:'props.left',left:'changed',right:'changed'}]);
  assert.throws(()=>setMerge.plan(base,a,b,{resolve:[{path:'props.left',take:'left'}]}),/pin all three/);
  const o={resolve:[{path:'props.left',take:'left'}],expect:bad.identities};
  const pass=setMerge.plan(base,a,b,o);
  assert.equal(pass.state,'merged');
  near(pass.spec.props.left.offset,[-2,0,0]);
  b.props.right.offset[0]=3;
  assert.equal(setMerge.plan(base,a,b,o).reason,'staleIdentities');
});

test('anchor movement plus an independent child edit can create a third position neither draft authored',()=>{
  const [a,b]=branches();
  a.anchors.stall.offset[0]=-1;b.props.left.offset[1]=.5;
  assert.ok(setLayout.plan(a).ok&&setLayout.plan(b).ok);
  const r=setMerge.plan(base,a,b);
  assert.equal(r.reason,'resolvedConflict');
  const c=r.conflicts.find(k=>k.path==='pose.props.left');
  assert.equal(c.kind,'inheritedDisagreement');
  assert.deepEqual(c.matchingBranches,[]);
  near(c.combined.pos,[9.5,18,3]);
  const d=setMerge.diff(base,a);
  assert.equal(d.authoredCount,1);
  assert.equal(d.resolvedCount,2);
  assert.ok(d.changes.some(x=>x.path==='pose.props.left'));
  const check=setMerge.plan(base,a,b,{expect:r.identities,resolve:[{path:'pose.props.left',take:'left'}]});
  assert.equal(check.reason,'resolvedConflict','cannot approve a never-authored pose by name');
});

test('a descendant added to one draft is not silently shifted by another draft’s parent scale',()=>{
  const [a,b]=branches();
  a.props.urn={asset:'vase',anchor:'stall',offset:[-1,0,0],on:'left',insetM:.01};
  b.props.left.scale=1.2;
  const r=setMerge.plan(base,a,b);
  assert.equal(r.reason,'resolvedConflict');
  const c=r.conflicts[0];
  assert.equal(c.path,'pose.props.urn');
  assert.equal(c.kind,'novelResolvedPose');
  near(c.expected.pos,[10,19,4]);
  near(c.combined.pos,[10,19,4.2]);
});

test('a conflicting anchor choice requires explicit acknowledgement of the derived branch pose',()=>{
  const [a,b]=branches();a.anchors.stall.offset[0]=-1;b.anchors.stall.offset[0]=-2;
  const first=setMerge.plan(base,a,b),expect=first.identities;
  assert.equal(first.reason,'authoredConflict');
  const choice={path:'anchors.stall',take:'right'};
  const r=setMerge.plan(base,a,b,{expect,resolve:[choice]});
  assert.equal(r.reason,'resolvedConflict');assert.equal(r.conflicts[0].path,'pose.props.left');
  const accept={path:'pose.props.left',take:'right'};
  const p=setMerge.plan(base,a,b,{expect,resolve:[choice,accept]});
  assert.equal(p.state,'merged');
  assert.deepEqual(p.decisions,[choice,accept]);
  near(setLayout.plan(p.spec).marks.left.pos,[10,17,3]);
});

test('two individually valid moves can still occupy the same space in the merged set',()=>{
  const [a,b]=branches();a.props.left.offset=[0,1,0];b.props.right.offset=[0,1,0];
  assert.ok(setLayout.plan(a).ok&&setLayout.plan(b).ok);
  const p=setMerge.plan(base,a,b);
  assert.equal(p.reason,'geometryConflict');
  assert.equal(p.spec,null);
  assert.equal(p.layoutConflictCount,1);
  assert.equal(p.conflicts[0].conflict.kind,'clearance');
});

test('aliases after union, dangling stock and blocked input drafts keep the merge closed',()=>{
  const [a,b]=branches();
  a.props.extra={...a.props.left,offset:[-2,0,0]};
  b.props.EXTRA={...b.props.right,offset:[2,0,0]};
  const alias=setMerge.plan(base,a,b);
  assert.equal(alias.reason,'invalidCombinedLayout');
  const [c,d]=branches();
  delete c.assets.vase;
  d.props.urn={asset:'vase',anchor:'deck',offset:[3,0,0]};
  const missing=setMerge.plan(base,c,d);
  assert.equal(missing.reason,'invalidCombinedLayout');
  d.props.urn.offset=[1,0,0];
  const invalid=setMerge.plan(base,c,d);
  assert.equal(invalid.reason,'inputLayout');
  assert.equal(invalid.conflicts[0].side,'right');
});

test('world-fixed masks are preserved, and anchored masks report inherited pose changes independently',()=>{
  const q=copy(base);
  q.keepOut={road:{pos:[20,20,3],box:{min:[0,0,0],max:[1,1,1]}},
    door:{anchor:'stall',offset:[0,8,0],box:{min:[0,0,0],max:[1,1,1]}}};
  const a=copy(q);a.anchors.stall.offset[0]=-2;
  const r=setMerge.diff(q,a,{limit:2});
  assert.equal(r.resolvedCount,3);
  assert.equal(r.authoredCount,1);
  assert.equal(r.next,2);
  const tail=setMerge.diff(q,a,{start:r.next});
  assert.ok(tail.changes.some(c=>c.path==='pose.keepOut.door'));
  assert.ok(tail.changes.every(c=>c.path!=='pose.keepOut.road'));
  const b=copy(q);b.props.right.offset[0]=3;
  const combined=setMerge.plan(q,a,b);
  assert.equal(combined.state,'merged');
  near(combined.spec.keepOut.road.pos,[20,20,3]);
});

test('canonical identities are stable across map insertion order and reject unneeded overrides',()=>{
  const q=copy(base);q.props={right:q.props.right,left:q.props.left};
  const d=setMerge.diff(base,q);
  assert.equal(d.authoredCount,0);assert.equal(d.resolvedCount,0);
  assert.equal(d.identities.original,d.identities.edited);
  const m=setMerge.plan(base,q,q),expect={...m.identities};delete expect.merged;
  const o={expect,resolve:[{path:'props.left',take:'right'}]};
  assert.equal(setMerge.plan(base,q,q,o).reason,'unusedDecisions');
  assert.throws(()=>setMerge.plan(base,q,q,{expect,resolve:[{path:'../arbitrary',take:'base'}]}),/invalid/);
});

test('real disconnected MCP discovers edit impact, merges two drafts and exports the result',{timeout:45_000},async()=>{
  const id='auteur-set-merge-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const b='+JSON.stringify(base)+';\n'+
      'const a=JSON.parse(JSON.stringify(b)),c=JSON.parse(JSON.stringify(b)); a.props.left.offset[0]=-2;c.props.right.offset[0]=2;'+
      'const p=setMerge.plan(b,a,c),d=setMerge.diff(b,p.spec),f=setLayout.export(p.spec,{anchor:"deck"});'+
      'return {mode:p.state,edits:d.authoredCount,poses:d.resolvedCount,parts:f.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'merged',edits:2,poses:2,parts:2,visual:null});
  }finally{close();}
});
