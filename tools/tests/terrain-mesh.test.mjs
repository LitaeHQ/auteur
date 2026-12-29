import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/terrain_mesh.mjs';
import {exportTerrainMesh} from '../export/export-terrain-mesh.mjs';

const make=opts=>{
  const s={};return install({GtaError:Error,s,...opts}).globals.terrainMesh;
};
const exact=(x,y)=>.7+.13*x-.12*y;
const fixture=(extra={})=>({terrain:{origin:[12,20],stepM:.5,heights:Array.from({length:9},(_,y)=>Array.from({length:9},(_,x)=>exact(x,y)))},
  witnesses:[{id:'door',xy:[12.65,20.88],heightM:exact(1.3,1.76)},
    {id:'ramp',xy:[14.725,22.25],heightM:exact(5.45,4.5)}],maxErrorM:.025,...extra});
const eps=1e-8,turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,JSON.stringify({a,b,tol}));
function parse(bytes,report,step){
  const P=[],T=[],uv=[];
  for(const s of bytes.toString('ascii').trim().split('\n')){
    const [n,...v]=s.split(' ');
    if(n==='v') {const [x,z,y]=v.map(Number);P.push([x/step,-y/step,z+report.worldOrigin[2]]);}
    if(n==='vt')uv.push(v.map(Number));
    if(n==='f')T.push(v.map(q=>Number(q.split('/')[0])-1));
  }
  assert.equal(P.length,uv.length);assert.equal(T.length,report.triangles);
  return {P,T,uv};
}
function zAt(M,p){
  for(const t of M.T){
    const [a,b,c]=t.map(i=>M.P[i]),A=turn(a,b,c);
    if(turn(a,b,p)<-eps||turn(b,c,p)<-eps||turn(c,a,p)<-eps)continue;
    return a[2]+(turn(a,p,c)*(b[2]-a[2])+turn(a,b,p)*(c[2]-a[2]))/A;
  }
  return null;
}
function stitched(M){
  for(const t of M.T)for(let k=0;k<3;k++){
    const i=t[k],j=t[(k+1)%3],[a,b]=[M.P[i],M.P[j]];
    M.P.forEach((v,n)=>{
      if(n===i||n===j)return;
      if(Math.abs(turn(a,b,v))>eps)return;
      const cross=(v[0]-a[0])*(v[0]-b[0])+(v[1]-a[1])*(v[1]-b[1]);
      assert.ok(cross>=-eps,JSON.stringify({a,b,v}));
    });
  }
}
function bytes(api,p){
  const parts=[];let next=0;
  while(next!==null){const x=api.page(p,{offset:next,length:257});parts.push(Buffer.from(x.base64,'base64'));next=x.next;}
  return Buffer.concat(parts);
}

test('planar field decimates to four faces, keeps metric Y-up origin, and paged OBJ equals exported bytes',()=>{
  const api=make(),f=fixture(),p=api.plan(f);
  assert.equal(p.state,'planned');assert.equal(p.sourceTriangles,128);assert.equal(p.triangles,4);
  assert.equal(p.vertices,5);assert.equal(p.maxDeviationM,0);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  const a=bytes(api,p);
  assert.equal(createHash('sha256').update(a).digest('hex'),p.sha256);
  assert.deepEqual(exportTerrainMesh(f).bytes,a);
  const M=parse(a,p,.5);
  assert.ok(M.T.every(t=>turn(...t.map(i=>M.P[i]))>0));
  assert.equal(M.uv.length,5);
  approx(zAt(M,[1.34,6.45]),exact(1.34,6.45));
});

test('rough corner adaptive mesh has no T-junctions and stays within the full supplied triangulation',()=>{
  const api=make(),f=fixture();
  const g=f.terrain.heights;
  g[1][1]+=.8;g[3][2]-=.34;g[2][4]+=.2;
  f.witnesses[0]={id:'door',xy:[12.7,23.25],heightM:exact(1.4,6.5)};
  const p=api.plan(f);
  assert.equal(p.state,'planned',JSON.stringify(p));assert.ok(p.triangles>4&&p.triangles<128);
  const M=parse(bytes(api,p),p,.5);
  stitched(M);
  let largest=0;
  for(let y=.027;y<8;y+=.1)for(let x=.031;x<8;x+=.1){
    const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,
      [a,b,c,d]=[g[j][i],g[j][i+1],g[j+1][i+1],g[j+1][i]],
      original=u>=v?a+(b-a)*u+(c-b)*v:a+(c-d)*u+(d-a)*v;
    largest=Math.max(largest,Math.abs(original-zAt(M,[x,y])));
  }
  assert.ok(largest<=p.maxDeviationM+1e-7&&p.maxDeviationM<=.025);
});

test('off-lattice witness can force an otherwise legal coarse leaf to refine, without fitting its height',()=>{
  const api=make(),g=Array.from({length:5},()=>Array(5).fill(0));
  g[1][1]=.08;
  const a={terrain:{origin:[0,0],stepM:1,heights:g},maxErrorM:.1,maxWitnessErrorM:.002,
    witnesses:[{id:'mound',role:'refine',xy:[1.25,1.15],heightM:.06},{id:'spare',xy:[3.1,3.8],heightM:0}]};
  const fit=api.plan(a);
  assert.equal(fit.state,'planned');assert.equal(fit.initialLeaves,1);assert.ok(fit.forcedByWitness>=1);
  approx(fit.witnesses[0].predictedM,.06);
  const wrong=api.plan({...a,witnesses:[{...a.witnesses[0],heightM:.11},a.witnesses[1]]});
  assert.equal(wrong.state,'blocked');assert.equal(wrong.reason,'withheld_height_disagrees');
  assert.equal(wrong.witnesses[0].predictedM,.06);
  const held=api.plan({...a,witnesses:[{id:'mound',xy:[1.25,1.15],heightM:.06}]});
  assert.equal(held.reason,'withheld_height_disagrees');
  assert.equal(held.witnesses[0].predictedM,0); // untouched coarse model; no tuning on holdout
  assert.throws(()=>exportTerrainMesh({...a,witnesses:[{id:'mound',xy:[1.25,1.15],heightM:.11}]}),/refused/);
});

test('masked source preserves exact triangle support and never produces a surface for withheld hole readings',()=>{
  const api=make(),f=fixture();f.terrain.heights[4][4]=null;
  f.witnesses=f.witnesses.slice(0,1);
  const p=api.plan(f);
  assert.equal(p.state,'planned');assert.equal(p.holesInSource,true);assert.equal(p.sourceTriangles,122);
  const M=parse(bytes(api,p),p,.5);
  const coveredArea=M.T.reduce((a,t)=>a+turn(...t.map(i=>M.P[i]))/2,0);
  assert.equal(coveredArea,61);assert.equal(zAt(M,[4.1,4.1]),null);
  const bad=api.plan({...f,witnesses:[{id:'hole',xy:[14.05,22.05],heightM:exact(4.1,4.1)}]});
  assert.equal(bad.reason,'witness_in_unsupported_area');
  assert.equal(bad.witnesses[0].state,'unknown_at_hole');
});

test('original receipt access, invalid datum reuse and bounded page encoding are enforced',()=>{
  let session={};
  const api=make({E:{als:{getStore:()=>session}}}),p=api.plan(fixture());
  assert.throws(()=>api.page({...p}),/original usable/);
  assert.throws(()=>api.page(p,{length:4097}),/range/);
  const end=api.page(p,{offset:p.bytes});
  assert.equal(end.next,null);assert.equal(end.base64,'');
  session={};
  assert.throws(()=>api.page(p),/this script/);
  assert.throws(()=>api.plan(fixture({witnesses:[{id:'lattice',xy:[13,21],heightM:1}]})),/non-lattice/);
  const f=fixture();f.terrain.heights.pop();
  assert.throws(()=>api.plan(f),/square/);
});

test('public disconnected workflow exports real OBJ bytes with exact hash and independent witness count',{timeout:300000},async()=>{
  const token='offline-terrain-mesh-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'terrainMesh.plan'});
    assert.match(help.content[0].text,/terrainMesh\.plan/);
    const r=await call('run',{code:'const m=terrainMesh.plan('+JSON.stringify(fixture())+');'
      +' const q=terrainMesh.page(m);return {ready:m.state,vertices:m.vertices,faces:m.triangles,'
      +' witness:m.witnesses.map(v=>v.state),sha:m.sha256,base64:q.base64,world:m.worldOrigin,visual:m.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),file=Buffer.from(v.base64,'base64');
    assert.equal(v.ready,'planned');assert.equal(v.vertices,5);assert.equal(v.faces,4);assert.equal(v.visual,null);
    assert.deepEqual(v.witness,['matched','matched']);
    assert.equal(createHash('sha256').update(file).digest('hex'),v.sha);
    const M=parse(file,{worldOrigin:v.world,triangles:v.faces},.5);
    approx(zAt(M,[1.9,5.1]),exact(1.9,5.1),.001);
  } finally { close(); }
});
