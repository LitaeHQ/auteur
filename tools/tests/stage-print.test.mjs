import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { api,install } from '../../mcp/lang/modules/stage_print.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {stagePrint}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const box=(min,max)=>({model:'stock',source:'model',box:{min,max}});
const s={
  anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    base:box([-1,-.3,0],[1,.3,1]),
    text:box([-.3,-.25,0],[.3,.25,.5]),
  },
  props:{
    near:{asset:'base',anchor:'deck',offset:[0,-1,0]},
    far:{asset:'base',anchor:'deck',offset:[.7,1,0]},
    plaque:{asset:'text',anchor:'deck',offset:[0,-1,0],on:'near'},
  },
  keepOut:{walk:{anchor:'deck',offset:[0,0,0],box:{min:[-.1,-.3,0],max:[.1,.3,2]}}},
};
const opts={anchor:'deck',view:'front'};
const names=(r)=>Object.fromEntries(r.surfaces.map(x=>[x.name,x]));

test('front elevation resolves depth locally and overlays keep-outs without making them solid',()=>{
  const svg=stagePrint.render(s,{...opts,hidden:true});
  assert.equal(svg.state,'drawn');
  assert.match(svg.svg,/^<svg.*supplied geometry/);
  assert.match(svg.svg,/#dc2626/);
  assert.equal(svg.svgBytes,Buffer.byteLength(svg.svg));
  assert.equal(svg.keepOutCount,1);
  assert.equal(svg.visualConfirmed,null);assert.equal(svg.worldClearance,null);assert.equal(svg.executed,false);
  const a=names(svg);
  near(a.near.shownAreaM2,2);
  near(a.far.shownAreaM2,.7);
  near(a.far.coveredAreaM2,1.3);
  near(a.plaque.totalAreaM2,.3);
  const p=stagePrint.at(s,opts,[0,.5]);
  assert.deepEqual(p.front,['near']);
  assert.deepEqual(p.layers.map(x=>x.name),['near','far']);
  assert.deepEqual(p.keepOut,['walk']);
  assert.deepEqual(stagePrint.at(s,opts,[1.5,.5]).front,['far']);
});

test('two intersecting rotated boxes can both be frontmost in different parts of the same view',()=>{
  const q={anchors:{deck:{pos:[0,0,0]}},assets:{panel:box([-1,-.06,0],[1,.06,1])},
    props:{plus:{asset:'panel',anchor:'deck',offset:[0,0,0],yawDeg:45},
      minus:{asset:'panel',anchor:'deck',offset:[0,0,0],yawDeg:-45}}};
  assert.deepEqual(stagePrint.at(q,opts,[-.5,.5]).front,['plus']);
  assert.deepEqual(stagePrint.at(q,opts,[.5,.5]).front,['minus']);
  assert.equal(stagePrint.at(q,opts,[0,.5]).state,'tied');
  const a=stagePrint.render(q,opts),m=names(a);
  assert.equal(a.layoutState,'blocked');
  near(m.plus.shownAreaM2,m.plus.totalAreaM2/2);
  near(m.minus.shownAreaM2,m.minus.totalAreaM2/2);
  near(m.plus.ambiguousAreaM2,0);
});

test('top-down section separates raised props and uses exact rotated footprint geometry',()=>{
  const top=stagePrint.at(s,{anchor:'deck'},[0,-1]);
  assert.deepEqual(top.front,['plaque']);
  const low=stagePrint.at(s,{anchor:'deck',cutM:.5},[0,-1]);
  assert.deepEqual(low.front,['near']);
  const p=stagePrint.render(s,{anchor:'deck',cutM:.5,showKeepOut:false});
  assert.equal(p.state,'drawn');
  assert.ok(p.surfaces.every(x=>x.name!=='plaque'));
  assert.doesNotMatch(p.svg,/#dc2626/);
  const tall=stagePrint.render(s,{anchor:'deck',cutM:4,showKeepOut:false});
  assert.deepEqual(tall.surfaces,[]);
  assert.equal(tall.state,'drawn');
});

test('same-depth positive-area ambiguity is accounted separately, not painted as one role',()=>{
  const q=copy(s);
  q.props.nearTwin={...q.props.near};
  const r=stagePrint.render(q,opts),m=names(r);
  near(m.near.ambiguousAreaM2,2);
  near(m.nearTwin.ambiguousAreaM2,2);
  near(m.near.shownAreaM2,0);
  assert.match(r.svg,/#9ca3af/);
  assert.doesNotMatch(r.svg,/>nearTwin</);
  const t=stagePrint.at(q,opts,[0,.5]);
  assert.equal(t.state,'tied');
  assert.deepEqual(t.front,['near','nearTwin']);
});

test('right elevation uses forward/up coordinates and is invariant under rotated rebase',()=>{
  const q=copy(s);
  q.props.near.offset=[1,0,0];q.props.far.offset=[-1,0,0];delete q.props.plaque;
  const view={anchor:'deck',view:'right'};
  const a=stagePrint.at(q,view,[0,.5]);
  assert.equal(a.plane.uAxis,'forward');
  assert.deepEqual(a.front,['near']);
  const moved=setLayout.rebase(q,{anchor:'deck',at:[-30,55,7],yawDeg:13});
  const first=names(stagePrint.render(q,view)),second=names(stagePrint.render(moved.spec,view));
  near(first.near.shownAreaM2,second.near.shownAreaM2);
  assert.deepEqual(stagePrint.at(moved.spec,view,[0,.5]).front,['near']);
});

test('large scene guard withholds an incomplete drawing; view and template input are closed',()=>{
  const low=stagePrint.render(s,{...opts,maxCells:1});
  assert.equal(low.state,'budget');assert.equal(low.surfaces,null);assert.equal(low.svg,null);
  assert.throws(()=>stagePrint.render(s,{...opts,cutM:1}),/stagePrint/);
  assert.throws(()=>stagePrint.render(s,{...opts,view:'<script>'}),/stagePrint/);
  assert.throws(()=>stagePrint.render(s,{...opts,maxSvgBytes:1}),/stagePrint/);
  assert.throws(()=>stagePrint.at(s,opts,[0,0,0]),/stagePrint/);
  assert.equal(stagePrint.at(s,opts,[0,-6]).state,'empty');
  const changed=copy(s);changed.assets.base.label='</text><script>alert(1)</script>';
  const svg=stagePrint.render(changed,opts).svg;
  assert.doesNotMatch(svg,/<script/);
});

test('closed-box overlap areas agree with independent axis-aligned rectangle calculations',()=>{
  for(let i=1;i<=27;i++){
    const dx=i/10,dy=i/20;
    const q={anchors:{deck:{pos:[10,20,3],yawDeg:90}},assets:{body:box([-1,-.5,0],[1,.5,1])},
      props:{below:{asset:'body',anchor:'deck',offset:[0,0,0]},
        above:{asset:'body',anchor:'deck',offset:[dx,dy,2]}}};
    const m=names(stagePrint.render(q,{anchor:'deck'}));
    near(m.above.shownAreaM2,2);
    near(m.below.coveredAreaM2,Math.max(0,2-dx)*Math.max(0,1-dy));
    near(m.below.shownAreaM2+m.below.coveredAreaM2,2);
  }
});

test('CLI makes an SVG and refuses an overwrite even with a valid second brief',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'auteur-stageprint-test-'));
  const cli=fileURLToPath(new URL('../post/stage-print.mjs',import.meta.url));
  const run=promisify(execFile),input=join(dir,'input.json'),output=join(dir,'sheet.svg');
  try {
    await writeFile(input,JSON.stringify({layout:s,options:opts}));
    const first=await run(process.execPath,[cli,input,output]);
    assert.equal(JSON.parse(first.stdout).state,'drawn');
    const svg=await readFile(output,'utf8');
    assert.match(svg,/^<svg .*front/);
    await assert.rejects(run(process.execPath,[cli,input,output]),/already exists/);
    assert.equal(await readFile(output,'utf8'),svg);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('real disconnected MCP returns an elevation and queries modeled foreground and overlay',{timeout:45_000},async()=>{
  const id='auteur-stage-print-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const s='+JSON.stringify(s)+',o='+JSON.stringify(opts)+';\n'+
      'const p=stagePrint.render(s,o),a=stagePrint.at(s,o,[0,.5]);'+
      'return {mode:p.state,front:a.front,keepOut:a.keepOut,visual:p.visualConfirmed,vector:p.svg.startsWith("<svg")};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'drawn',front:['near'],keepOut:['walk'],visual:null,vector:true});
  }finally{close();}
});
