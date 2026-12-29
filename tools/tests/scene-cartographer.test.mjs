import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/scene_cartographer.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeGround} from '../../mcp/lang/modules/ground_fit.mjs';

const make=opts=>{
  const s={images:[]},globals=makeLayout({GtaError:Error}).globals;
  Object.assign(globals,makeGround({globals,GtaError:Error}).globals);
  return {s,tool:install({GtaError:Error,s,globals,...opts}).globals.sceneCartographer};
};
const w=32,h=24,f=28;
const cam=(x)=>({pos:[x,0,4],rotDeg:[-90,0,0],imageSize:[w,h],intrinsics:[f,f,w/2,h/2]});
const z=(x,y)=>.012*x+.019*y;
function depth(camera,hole=false,zBias=0){
  const b=Buffer.alloc(w*h*2);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5-w/2)/f,v=(h/2-y-.5)/f,X=camera.pos[0],Y=camera.pos[1],Z=camera.pos[2];
    const d=(Z-z(X,Y)-zBias)/(1+.012*u+.019*v),wx=X+u*d,wy=Y+v*d;
    // Distinct clipped raster at each view, same authored tilted stage in their overlap.
    if(wx<-2.04||wx>2.36||wy<-1.62||wy>1.61||hole&&Math.abs(wx)<.20&&Math.abs(wy)<.20)continue;
    b.writeUInt16LE(Math.round(d*1000),(y*w+x)*2);
  }
  return {view:camera,unitM:.001,depth16le:b.toString('base64')};
}
function stage(hole=false){
  return {
    name:'arcade',
    grid:{origin:[-1.2,-1.2],size:[4,4],stepM:.8,floorBandM:[-.2,.2],modelToleranceM:.015},
    anchor:{id:'deck',xy:[-.8,-.8]},
    depth:{reference:depth(cam(0),hole),witnesses:[depth(cam(.36),hole)]},
    placement:{layout:{anchors:{deck:{pos:[0,0,0]}},
      assets:{base:{model:'platform_example',source:'model',box:{min:[-.15,-.15,0],max:[.15,.15,.25]}}},
      props:{platform:{asset:'base',anchor:'deck',offset:[0,0,0]}}},anchor:'deck',
      worldKeepOut:{reserved:{pos:[3,3,0],box:{min:[-.3,-.3,0],max:[.3,.3,1]}}},
      candidates:[{xy:[-.8,-.8],yawDeg:0}],
      feet:{front:{of:'platform',min:[-.07,-.07],max:[.07,.07]}}},
  };
}
const center=(id,x)=>({id,pos:[x,0,0]});
function page(time,changed=false){
  return {schema:'auteur.survey/1',source:{op:'world.discover',runtime:'simulator',session:'a'.repeat(32),build:33,receivedAtMs:time},
    query:{center:[0,0,0],radius:7,requestedRadius:7,kinds:'objects',limit:8},
    coverage:{engineComplete:!changed,complete:!changed,counts:{objects:{found:changed?9:0,received:0,shown:0}},discarded:0,omitted:0,
      sources:['objectPool'],unavailable:[],clamped:false,engineTruncated:changed,nearbyListsCapped:false},
    me:{handle:'0xF:0xF',kind:'ped',model:'0xA',pos:[0,0,0]},nearby:[]};
}
const survey={pages:[page(1000),page(2000,true)],points:[
  {id:'stage',pos:[0,0,0],kinds:['object']},{id:'far',pos:[12,0,0],kinds:['ped','object']}],
  centers:[center('here',0),center('there',12)],radius:4};
function canon(o){
  return JSON.stringify((function stable(x){
    return Array.isArray(x)?x.map(stable):x!==null&&typeof x==='object'?
      Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
  })(o));
}
const sha=b=>createHash('sha256').update(b).digest('hex');

test('displaced supplied cameras become a checked full-floor model, scoped placement draft and exact reusable pack',()=>{
  const {s,tool}=make(),x=stage(),p=tool.plan(x),a=tool.pack(p);
  assert.equal(p.state,'drafted',JSON.stringify(p));
  assert.equal(p.terrain.triangles,18);assert.equal(p.terrain.maxInterpolationErrorM<.004,true);
  assert.equal(p.stages.find(q=>q.id==='depthWitness').patches,1);
  assert.equal(a.format,'auteur.scene-support/1');assert.equal(a.worldKeepOutEvidence,'caller_authored_not_observed');
  assert.equal(a.anchor.evidence,'witnessed_terrain_interpolation');
  assert.ok(Math.abs(a.anchor.position[2]-z(-.8,-.8))<.004);
  assert.equal(a.placement.state,'planned');assert.equal(a.placement.picked,0);
  assert.equal(a.placement.draft.props.platform.asset,'base');assert.deepEqual(a.worldKeepOut,x.placement.worldKeepOut);
  assert.equal(a.coverage.survey.state,'not_requested');assert.equal(a.worldClearance,null);
  assert.equal(s.images.length,1);assert.equal(p.evidenceImage,1);
  assert.equal(tool.check(x,a).state,'checked');assert.equal(s.images.length,1);
  const bytes=[];let offset=0,data;
  do{
    data=tool.wirePage(p,{offset,length:201});bytes.push(Buffer.from(data.base64,'base64'));offset=data.next;
  }while(offset!==null);
  const text=Buffer.concat(bytes);
  assert.equal(sha(text),data.sha256);
  assert.equal(JSON.parse(text).sha256,p.packSha256);
  assert.equal(tool.check(x,JSON.parse(text)).state,'checked');
});

test('missing interior can survive the corner height lookup but is exactly omitted before the placement planner',()=>{
  const {tool}=make(),x=stage(true);
  x.anchor.xy=[0,0];x.placement.candidates=[{xy:[0,0],yawDeg:0}];
  const p=tool.plan(x),a=tool.pack(p);
  assert.equal(p.state,'needs_acquisition',JSON.stringify(p));
  assert.equal(a.anchor.position,null);
  assert.ok(p.terrain.triangles<18&&p.terrain.triangles>0);
  assert.ok(p.terrain.gapReasons.whole_triangle_not_witnessed>0);
  assert.ok(p.terrain.maskedVertices>0);
  assert.ok(a.terrain.heights.flat().some(v=>v===null));
  assert.equal(a.placement.state,'inconclusive');
  assert.equal(a.placement.draft,null);
  assert.ok(p.next.some(x=>x.kind==='calibrated_depth'));
  assert.ok(p.next.some(x=>x.kind==='calibrated_depth_for_candidate'));
});

test('survey requests preserve stale/capped and unsampled scopes, while valid terrain and any authored draft stay separately usable',()=>{
  const {tool}=make(),s=stage();s.survey=survey;
  const p=tool.plan(s),a=tool.pack(p);
  assert.equal(p.state,'needs_acquisition');assert.equal(a.placement.state,'planned');
  assert.equal(a.coverage.survey.absenceProven,false);
  assert.equal(a.coverage.survey.state,'scope_gaps');
  const next=p.next.find(q=>q.kind==='world_survey');
  assert.deepEqual(next.proposed.map(q=>q.centerId),['there','here']);
  assert.ok(a.gaps.some(q=>q.code==='sampled_partial'));
  assert.ok(a.gaps.some(q=>q.code==='not_sampled'));
  const ready=stage();ready.survey={...survey,pages:[page(1200)],points:[survey.points[0]]};
  assert.equal(tool.plan(ready).state,'drafted');
});

test('one-depth-only cannot become a terrain and authored keepouts prevent unsafe placement suggestions',()=>{
  const {tool}=make(),none=stage();
  none.depth=null;none.survey={...survey,pages:[]};
  const a=tool.plan(none),pack=tool.pack(a);
  assert.equal(a.state,'needs_acquisition');assert.equal(pack.terrain,null);assert.equal(pack.anchor.position,null);
  assert.ok(a.next.some(x=>x.kind==='world_survey')&&a.next.some(x=>x.kind==='calibrated_depth'));
  const f=stage();
  f.placement.worldKeepOut.reserved.pos=[-.8,-.8,0];
  const p=tool.plan(f);
  assert.equal(p.state,'placement_blocked');
  assert.equal(tool.pack(p).placement.draft,null);
  assert.ok(p.next.some(x=>x.kind==='revise_authored_candidate'));
  const bad=stage();bad.grid.maxSourceTriangles=16;
  const s=tool.plan(bad);
  assert.equal(tool.pack(s).terrain,null);assert.ok(s.gaps.some(q=>q.code==='source_geometry_budget'));
});

test('a maliciously rehashed pack or a changed brief cannot bypass deterministic replay, and private receipts are scoped',()=>{
  let session={};
  const {tool}=make({E:{als:{getStore:()=>session}}}),x=stage(),q=tool.plan(x),a=tool.pack(q);
  const fake=structuredClone(a);fake.terrain.heights[0][0]=42;
  const {sha256:unused,...without}=fake;fake.sha256=sha(canon(without));
  assert.equal(tool.check(x,fake).state,'blocked');
  const alter=structuredClone(x);alter.anchor.yawDeg=30;
  assert.equal(tool.check(alter,a).reason,'pack_does_not_match_replay');
  assert.throws(()=>tool.pack({...q}),/original plan/);
  session={};
  assert.throws(()=>tool.wirePage(q),/this script/);
});

test('public disconnected workflow discovers terrain, acknowledges a stale scope, builds and independently replays the authored placement',{timeout:300000},async()=>{
  const token='offline-scene-cartographer-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'sceneCartographer.plan'});
    assert.match(help.content[0].text,/sceneCartographer\.plan/);
    const input=stage();input.survey=survey;
    const r=await call('run',{code:'const spec='+JSON.stringify(input)+'; const s=sceneCartographer.plan(spec);'
      +' const p=sceneCartographer.pack(s); const q=sceneCartographer.check(spec,p);'
      +' return {ready:s.state,geometry:p.coverage.terrain.triangles,placement:p.placement.state,scope:p.coverage.survey.state,'
      +' proposed:s.next[0].proposed[0].query,format:p.format,replay:q.state,same:p.sha256===q.packSha256,live:p.liveConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(v,{ready:'needs_acquisition',geometry:18,placement:'planned',scope:'scope_gaps',
      proposed:{center:[12,0,0],radius:4,limit:8,kinds:'all'},format:'auteur.scene-support/1',replay:'checked',same:true,live:null});
    assert.equal(r.content.filter(x=>x.type==='image').length,1);
  } finally { close(); }
});
