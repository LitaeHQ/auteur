import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/fabric.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {fabric:{plan,mesh,draw}}=install(ctx).globals;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
function shape(extra={}) {
  return {durationMs:1800,stepMs:20,size:[.48,.65],grid:[5,6],
    anchor:[[0,[0,0,1.5],0],[400,[0,0,1.5],0],[1000,[0,.9,1.5],75],[1800,[0,.9,1.5],75]],
    air:[[0,[0,0,0]],[800,[0,2.4,.15]],[1800,[0,0,0]]],...extra};
}
function still(extra={}) {
  return shape({anchor:[[0,[0,0,1.5],0],[1800,[0,0,1.5],0]],air:[[0,[0,0,0]],[1800,[0,0,0]]],...extra});
}
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));

test('pinned edge follows exact authored anchor yaw while the free corner trails',()=>{
  const p=plan(shape());
  assert.equal(p.state,'modeled');
  assert.equal(p.runtimeCloth,null);
  assert.equal(p.visualConfirmed,null);
  assert.equal(p.worldClearance,null);
  const a=mesh(p,1000),v=a.vertices[0],last=a.vertices[4];
  near(v[0],-.24*Math.cos(75*Math.PI/180));
  near(v[1],.9-.24*Math.sin(75*Math.PI/180));
  near(v[2],1.5);
  near(dist(v,last),.48);
  assert.ok(a.vertices.at(-1)[1]<last[1]-.12);
  assert.equal(a.triangles.length,40);
  assert.equal(a.vertices.length,30);
  assert.ok(p.summary.peak.maxErrorFraction<.12);
});

test('a tight error limit exposes unresolved constraint error',()=>{
  const a=plan(shape({maxStretch:.015}));
  assert.equal(a.state,'blocked');
  assert.equal(a.firstConflict.why,'modeled-edge-length-error');
  assert.ok(a.summary.peak.maxErrorFraction>.015);
  assert.ok(mesh(a,a.firstConflict.atMs).vertices.length>0);
  assert.equal(mesh(a,0).runtimeCloth,null);
  assert.throws(()=>mesh(a,35),/exact solver-grid/);
});

test('one named keep-out catches a vertex between solver samples, including initially protected regions',()=>{
  const s=still({durationMs:40,stepMs:10,size:[.1,.12],grid:[2,2],
    anchor:[[0,[0,0,1.5],0],[40,[0,.64,1.5],0]],air:[[0,[0,0,0]],[40,[0,0,0]]],
    radiusM:0,maxStretch:.5,keepOut:[{id:'slot',min:[-.051,.035,1.49],max:[-.049,.037,1.51]}]});
  const p=plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.firstConflict.why,'vertex-chord-enters-box');
  near(p.firstConflict.atMs,.035/.16*10);
  assert.equal(p.firstConflict.stepEndMs,10);
  assert.equal(p.firstConflict.vertex,0);
  s.keepOut[0].min[1]=-.001;
  assert.equal(plan(s).firstConflict.atMs,0);
});

test('optional floor clamp changes modeled accessory shape without moving pinned hem',()=>{
  const move=still({anchor:[[0,[0,0,1.5],0],[300,[0,0,1.5],0],[1200,[0,.4,1.02],15],[1800,[0,.4,1.02],15]]});
  const free=plan(move),onFloor=plan({...move,floorZ:.62});
  assert.ok(onFloor.summary.floorSamples>0);
  near(onFloor.summary.minZ,.632);
  assert.equal(onFloor.worldClearance,null);
  assert.ok(free.summary.minZ<.6);
  assert.deepEqual(mesh(free,1420).vertices.slice(0,5),mesh(onFloor,1420).vertices.slice(0,5));
  assert.ok(mesh(onFloor,1420).vertices.at(-1)[2]>=.632);
});

test('coherent wind deflects the lower edge but never moves externally pinned positions',()=>{
  const a=plan(still());
  const b=plan(still({air:[[0,[0,2,0]],[1800,[0,2,0]]]}));
  const A=mesh(a,1000),B=mesh(b,1000);
  assert.deepEqual(A.vertices.slice(0,5),B.vertices.slice(0,5));
  near(A.vertices.at(-1)[1],0);
  assert.ok(B.vertices.at(-1)[1]>.08);
  const z=mesh(b,0);
  near(z.vertices.at(-1)[1],0);
});

test('rotating the anchor and authored forcing together preserves the solver at 90 degrees',()=>{
  const s=shape();
  const rotate=([x,y,z])=>[-y,x,z];
  const r={...s,anchor:s.anchor.map(([t,p,yaw])=>[t,rotate(p),yaw+90]),air:s.air.map(([t,w])=>[t,rotate(w)])};
  const a=plan(s),b=plan(r);
  const A=mesh(a,1460),B=mesh(b,1460);
  for(const [i,p] of A.vertices.entries())for(const [j,x] of rotate(p).entries())near(x,B.vertices[i][j],1e-7);
  near(a.summary.peak.maxErrorFraction,b.summary.peak.maxErrorFraction);
});

test('exported triangles and vertices stay isolated from editable display data; schematic changed as motion did',()=>{
  const s=shape(),p=plan(s);
  const a=mesh(p,1000),first=a.vertices[0].slice();
  a.triangles[0][0]=42;a.vertices[0][0]=42;s.anchor[0][1][0]=42;
  assert.deepEqual(mesh(p,1000).vertices[0],first);
  assert.deepEqual(mesh(p,0).triangles[0],[0,5,1]);
  assert.throws(()=>mesh({...p},1000),/original computed/);
  const a0=draw(p,0,'oblique'),a1=draw(p,1200,'oblique');
  assert.match(a0.svg,/^<svg/);
  assert.notEqual(a0.svg,a1.svg);
  assert.doesNotMatch(a1.svg,/<script|<image|href=/i);
  assert.equal(a1.visualConfirmed,null);
});

test('rejects unreasonable anchor stepping, invalid clocks and callback-shaped fixture fields',()=>{
  const s=shape();
  assert.throws(()=>plan({...s,stepMs:17}),/up to 300 steps/);
  assert.throws(()=>plan({...s,grid:[1,5]}),/invalid patch size/);
  let called=false;
  Object.defineProperty(s.anchor[0],1,{get(){called=true;}});
  assert.throws(()=>plan(s),/plain values/);
  const z=shape();z.anchor[2][2]=750;
  assert.throws(()=>plan(z),/600 deg/);
  assert.equal(called,false);
});

test('disconnected MCP discovers and returns the actual mesh and SVG from the same cloth model',async()=>{
  const key='auteur-fabric-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?fabric');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content[0].text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'fabric.plan'});
    assert.match(h.content[0].text,/Rehearse a pinned cloth patch/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {summary:p.summary,mesh:fabric.mesh(p,1320),sheet:fabric.draw(p,1320,"oblique")};');
    assert.equal(out.mesh.triangles.length,40);
    assert.match(out.sheet.svg,/^<svg/);
    assert.equal(out.mesh.runtimeCloth,null);
    assert.equal(out.mesh.worldClearance,null);
  } finally { close(); }
});
