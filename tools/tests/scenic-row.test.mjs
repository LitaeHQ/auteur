import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/scenic_row.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {scenicRow}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,v+' != '+b[i]));
function panel(model,size,extra={}){
  return {model,source:'model',box:{min:[-.1,-size/2,0],max:[.1,size/2,1]},...extra};
}
const row={frame:{pos:[10,20,3],yawDeg:30},path:[[0,0],[4,0],[4,3]],
  stock:{post:panel('post',.3),rail:panel('rail',.7)},pattern:['post','rail'],
  runs:[{fromM:0,toM:3,repeats:[1,2]},{fromM:4.7,toM:7,repeats:[1,2]}],
  protected:[{fromM:3,toM:4.7,halfWidthM:.25,heightM:2}]};

test('mixed stock repeats flank a protected turn, with separate physical and arc checks',()=>{
  const r=scenicRow.plan(row);
  assert.equal(r.state,'planned');
  assert.equal(r.count,6);
  assert.equal(r.protectedMasks,2);
  assert.deepEqual(r.runs.map(x=>x.panels.map(p=>p.stock)),[['post','rail','post','rail'],['post','rail']]);
  assert.ok(r.runs.every(run=>Math.abs(run.minGapM-.15)<1e-7));
  assert.equal(r.worldClearance,null);assert.equal(r.visualConfirmed,null);assert.equal(r.executed,false);
  assert.equal(scenicRow.check(row,r.spec).state,'checked');
  assert.equal(setLayout.export(r.spec,{anchor:'rowFrame'}).spec.parts.length,6);
  r.spec.assets.rail.box.max[0]=10;
  assert.equal(row.stock.rail.box.max[0],.1);
});

test('one continuous run crosses a bend by phase, not by straddling the bend',()=>{
  const q={...row,pattern:['rail'],runs:[{fromM:1,toM:6,repeats:[3,3]}],protected:[],preferGapM:.5};
  const r=scenicRow.plan(q);
  assert.equal(r.state,'planned');
  const panels=r.runs[0].panels;
  assert.ok(panels.some(p=>p.span[1]<4)&&panels.some(p=>p.span[0]>4));
  assert.ok(!panels.some(p=>p.span[0]<4&&p.span[1]>4));
  const rotated=copy(r.spec);
  const fitting=panels.find(p=>p.span[1]<4).name;
  rotated.props[fitting].yawDeg+=12;
  assert.ok(scenicRow.check(q,rotated).issues.some(i=>i.kind==='station'));
});

test('closed ring preserves its last-first gap and rechecks wrapped station order',()=>{
  const q={frame:row.frame,path:[[0,0],[3,0],[3,3],[0,3]],closed:true,
    stock:{post:panel('post',.3),rail:panel('rail',.65)},pattern:['post','rail'],
    runs:[{fromM:0,toM:12,repeats:[2,4]}],gapM:.2};
  const p=scenicRow.plan(q);
  assert.equal(p.ok,true);
  assert.ok(p.count>=6);
  const r=scenicRow.check(q,p.spec);
  assert.equal(r.state,'checked');
  assert.ok(r.runs[0].minGapM>=.2-1e-7);
  const names=r.runs[0].panels.map(p=>p.name);
  const changed=copy(p.spec);
  [changed.props[names[0]],changed.props[names[2]]]=[changed.props[names[2]],changed.props[names[0]]];
  assert.ok(scenicRow.check(q,changed).issues.some(i=>i.kind==='ringGap'||i.kind==='arcGap'));
});

test('short window cannot straddle a corner; same length on a straight segment can fit',()=>{
  const q={...row,protected:[],pattern:['rail'],runs:[{fromM:3.64,toM:4.36,repeats:[1,1]}]};
  assert.equal(scenicRow.plan(q).first.kind,'bendOrLength');
  q.runs[0]={fromM:2,toM:2.72,repeats:[1,1]};
  assert.equal(scenicRow.plan(q).state,'planned');
});

test('off-pivot, scaled stock and a local angle offset are fitted by full extent',()=>{
  const s={frame:row.frame,path:[[0,0],[0,5]],stock:{
    sign:panel('sign',.15,{source:'estimate',box:{min:[.3,-.05,-.2],max:[1.3,.15,1]},yawDeg:90,scale:.5})},
    pattern:['sign'],runs:[{fromM:1,toM:2,repeats:[1,1],lateralM:.4}]};
  const a=scenicRow.plan(s);
  assert.equal(a.state,'planned');
  near(a.runs[0].panels[0].span,[1.25,1.75]);
  near(a.spec.props.run1p1.offset,[.425,1.1,.1]);
  assert.equal(setLayout.export(a.spec,{anchor:'rowFrame'}).ok,false);
  assert.equal(setLayout.export(a.spec,{anchor:'rowFrame',allowEstimates:true}).ok,true);
});

test('reserved masks are regenerated after stale edit, including another leg of a hairpin',()=>{
  const q={frame:row.frame,path:[[0,0],[4,0],[4,.3],[0,.3]],stock:{rail:panel('rail',.7)},
    pattern:['rail'],runs:[{fromM:1,toM:3,repeats:[1,1],lateralM:.7}],
    protected:[{fromM:5,toM:7,halfWidthM:.3,heightM:2}]};
  const r=scenicRow.plan(q);
  assert.equal(r.state,'planned');
  const changed=copy(r.spec);
  changed.props.run1p1.offset[1]=.44;
  delete changed.keepOut.scenicVoid0;
  assert.equal(setLayout.plan(changed).ok,true);
  const c=scenicRow.check({...q,runs:[{...q.runs[0],lateralM:.44}]},changed);
  assert.equal(c.ok,false);
  assert.equal(c.issues[0].first.keepOut,'scenicVoid0');
});

test('a folded track is screened by real oriented box gaps even if arc spans do not overlap',()=>{
  const q={frame:row.frame,path:[[0,0],[4,0],[4,.17],[0,.17]],stock:{rail:panel('rail',.7)},
    pattern:['rail'],runs:[{fromM:1.55,toM:2.45,repeats:[1,1]},{fromM:5.72,toM:6.62,repeats:[1,1]}]};
  const fail=scenicRow.plan(q);
  assert.equal(fail.state,'blocked');
  assert.equal(fail.first.kind,'layout');
  q.path[2][1]=.4;q.path[3][1]=.4;
  assert.equal(scenicRow.plan(q).ok,true);
});

test('recheck rejects changed identity, extra parts, misplaced frame or undersized reserve',()=>{
  const a=scenicRow.plan(row), q=copy(a.spec);
  q.assets.rail.model='swapped';
  assert.ok(scenicRow.check(row,q).issues.some(i=>i.kind==='stock'));
  const r=copy(a.spec);
  r.props.irrelevant={...r.props.run1p1,offset:[-4,-4,0]};
  assert.ok(scenicRow.check(row,r).issues.some(i=>i.kind==='extra'));
  const p=copy(a.spec);p.anchors.rowFrame.pos[0]+=.001;
  assert.equal(scenicRow.check(row,p).issues[0].kind,'frame');
  const w={...row,maxChecks:1};
  assert.equal(scenicRow.plan(w).state,'inconclusive');
});

test('standalone analytic straight-run repeat limits agree over a range of stocks and gaps',()=>{
  for(let i=1;i<=35;i++){
    const span=.2+i/100, gap=.1+i/200, length=1.5+i/20;
    const q={frame:row.frame,path:[[0,0],[0,length]],stock:{rack:panel('rack',span)},pattern:['rack'],
      runs:[{fromM:0,toM:length,repeats:[1,32]}],gapM:gap};
    const p=scenicRow.plan(q);
    assert.equal(p.state,'planned');
    assert.equal(p.count,Math.min(32,Math.floor((length+gap+1e-8)/(span+gap))));
  }
});

test('invalid path, spread, repeated close vertex, and extra fields fail closed',()=>{
  for(const f of [
    q=>q.path[1]=q.path[0],q=>q.pattern.push('nope'),q=>q.stock.post.scale=2,
    q=>q.runs[1].fromM=1,q=>q.protected[0].halfWidthM=0,
    q=>q.runs[1].toM=8,q=>q.gapM=-.1,q=>q.maxChecks=1e6,q=>q.path[1]=[0,0,1],
    q=>q.runtime=true,
  ]){
    const q=copy(row);f(q);
    assert.throws(()=>scenicRow.plan(q),/scenicRow/);
  }
  const short=copy(row);
  short.protected[0].toM=4.0002;
  assert.equal(scenicRow.plan(short).protectedMasks,2);
});

test('real disconnected MCP discovers, assembles and rechecks a mixed run around an open turn',{timeout:45_000},async()=>{
  const id='auteur-scenic-row-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(row)+';\n'+
      'const p=scenicRow.plan(q),c=scenicRow.check(q,p.spec); const e=setLayout.export(p.spec,{anchor:"rowFrame"});'+
      'return {mode:p.state,verify:c.state,masks:c.protectedMasks,parts:e.spec.parts.length,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',verify:'checked',masks:2,parts:6,visual:null});
  }finally{close();}
});
