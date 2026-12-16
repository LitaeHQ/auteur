import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { api,install } from '../../mcp/lang/modules/silhouette_hull.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';

const ctx={GtaError:Error};
const {silhouetteHull}=install(ctx).globals,{setLayout}=layoutInstall(ctx).globals;
const clone=x=>structuredClone(x),near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const square=(size=1000,extent=size/18)=>[
  [size/2-extent,size/2-extent],[size/2+extent,size/2-extent],
  [size/2+extent,size/2+extent],[size/2-extent,size/2+extent],
];
function view(id,role,pos,target=[0,0,1],p=square(),size=[1000,1000]){
  return {id,role,pos,target,fov:90,size,silhouette:p};
}
const base={
  bounds:{min:[-2,-2,-1],max:[2,2,3]},
  views:[view('front','fit',[0,-5,1]),view('right','fit',[5,0,1]),view('left','check',[-5,0,1])],
};

test('orthogonal authored views recover an outer envelope, not the underlying solid',()=>{
  const p=silhouetteHull.plan(base);
  assert.equal(p.state,'screened');
  assert.equal(p.checks[0].state,'checked');
  near(p.checks[0].coverage,1);
  assert.ok(p.checks[0].iou>.7&&p.checks[0].iou<.72);
  assert.ok(p.volumeM3>1&&p.volumeM3<1.4);
  assert.ok(p.envelope.min[0]<-.5&&p.envelope.max[0]>.5);
  assert.ok(p.envelope.min[1]<-.5&&p.envelope.max[1]>.5);
  assert.deepEqual(p.priorLimited,[]);
  assert.equal(p.worldClearance,null);assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
  const a=silhouetteHull.box(p);
  assert.equal(a.spec.assets.envelope.source,'placeholder');
  assert.equal(setLayout.plan(a.spec).ok,true);
  assert.equal(setLayout.export(a.spec,{anchor:'hull'}).ok,false);
});

test('withheld missing portion and underdetermined overreach are kept separate',()=>{
  const docs=clone(base);
  docs.views[2].silhouette=docs.views[2].silhouette.map(([x,y])=>[x+80,y]);
  const missing=silhouetteHull.plan(docs);
  assert.equal(missing.state,'blocked');
  assert.equal(missing.checks[0].reason,'withheldMissingSilhouette');
  assert.throws(()=>silhouetteHull.box(missing),/withheld/);
  const over=silhouetteHull.plan({...base,minIoU:.82});
  assert.equal(over.state,'blocked');
  assert.equal(over.checks[0].reason,'withheldOverreach');
  near(over.volumeM3,missing.volumeM3);
  assert.equal(silhouetteHull.mesh(over).screened,false);
});

test('an over-tight supplied prior is labeled and does not create observed geometry',()=>{
  const tight={...base,bounds:{min:[-.5,-.5,.5],max:[.5,.5,1.5]}};
  const p=silhouetteHull.plan(tight);
  assert.equal(p.state,'screened');
  assert.equal(p.priorLimited.length,6);
  near(p.volumeM3,1);
  const box=silhouetteHull.box(p,{paddingM:0});
  assert.deepEqual(box.priorLimited,p.priorLimited);
  tight.bounds={min:[-.4,-.4,.6],max:[.4,.4,1.4]};
  const missing=silhouetteHull.plan(tight);
  assert.equal(missing.state,'blocked');
  assert.equal(missing.checks[0].reason,'withheldMissingSilhouette');
});

test('duplicate fitting marks and fake withheld copies fail distinct independence gates',()=>{
  const same=clone(base);same.views[1].pos=copyPos(same.views[0].pos);
  const a=silhouetteHull.plan(same);
  assert.equal(a.state,'inconclusive');
  assert.equal(a.reason,'weakFitGeometry');
  const copy=clone(base);copy.views[2].pos=copyPos(copy.views[1].pos);
  const b=silhouetteHull.plan(copy);
  assert.equal(b.state,'inconclusive');
  assert.equal(b.checks[0].reason,'withheldReusesFitView');
});
const copyPos=p=>[...p];

test('a fit contradiction has no partial mesh or draft box',()=>{
  const wrong=clone(base);
  wrong.views[1].silhouette=wrong.views[1].silhouette.map(([x,y])=>[x+400,y]);
  const r=silhouetteHull.plan(wrong);
  assert.equal(r.state,'blocked');
  assert.equal(r.reason,'inconsistentFit');
  assert.equal(r.envelope,null);
  assert.throws(()=>silhouetteHull.mesh(r),/original/);
});

test('mesh pages are watertight, outward and independent of caller mutations',()=>{
  const r=silhouetteHull.plan(base);
  const page=silhouetteHull.mesh(r,{limit:5});
  const right=silhouetteHull.mesh(r,{start:page.next,limit:64});
  const all=[...page.triangles,...right.triangles],V=page.vertices;
  assert.equal(all.length,r.triangleCount);
  const edgeCount={},sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
  const cent=V.reduce((acc,p)=>acc.map((v,i)=>v+p[i]/V.length),[0,0,0]);
  let volume=0;
  for(const t of all){
    assert.ok(t.i.every(i=>i>=0&&i<V.length));
    const [a,b,c]=t.i.map(i=>sub(V[i],cent));
    const signed=dot(a,cross(b,c))/6;
    assert.ok(signed>0);volume+=signed;
    for(let i=0;i<3;i++){
      const key=[t.i[i],t.i[(i+1)%3]].sort((a,b)=>a-b).join(';');
      edgeCount[key]=(edgeCount[key]??0)+1;
    }
  }
  assert.ok(Object.values(edgeCount).every(n=>n===2));
  near(volume,r.volumeM3);
  V[0][0]=42;
  assert.notEqual(silhouetteHull.mesh(r).vertices[0][0],42);
  assert.throws(()=>silhouetteHull.mesh({...r}),/original/);
});

test('pixel margin deliberately expands fit, rather than silently relaxing the withheld comparison',()=>{
  const a=silhouetteHull.plan(base),b=silhouetteHull.plan({...base,marginPx:5});
  assert.ok(b.volumeM3>a.volumeM3);
  assert.ok(b.checks[0].iou<a.checks[0].iou);
  assert.equal(b.checks[0].observedAreaPx2,a.checks[0].observedAreaPx2);
});

test('square pixels on a wide frame use vertical FOV, not horizontal filling',()=>{
  const q=clone(base);
  for(const v of q.views){
    v.size=[1500,1000];
    v.silhouette=v.silhouette.map(([x,y])=>[x+250,y]);
  }
  const a=silhouetteHull.plan(base),b=silhouetteHull.plan(q);
  near(a.volumeM3,b.volumeM3);
  near(a.checks[0].iou,b.checks[0].iou);
});

test('degenerate, clipped, nonconvex and malformed inputs are rejected rather than expanded silently',()=>{
  for(const f of [
    q=>q.views.reverse().pop(),q=>q.views[1].id='Front',q=>q.views[0].size=[32,32],
    q=>q.views[0].silhouette[0][0]=0,q=>q.views[0].silhouette[0][0]=600,
    q=>q.views[0].silhouette.push(q.views[0].silhouette[0]),q=>q.views[0].pos=q.views[0].target,
    q=>q.views[0].up=[0,1,0],q=>q.bounds.min[2]=3,q=>q.minIoU=2,
  ]){
    const q=clone(base);f(q);
    assert.throws(()=>silhouetteHull.plan(q),/silhouetteHull/);
  }
  const clockwise=clone(base);
  clockwise.views.forEach(v=>v.silhouette.reverse());
  assert.equal(silhouetteHull.plan(clockwise).state,'screened');
});

test('real disconnected MCP screens a supplied envelope and drafts only a placeholder',{timeout:45_000},async()=>{
  const id='auteur-silhouette-hull-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(base)+';\n'+
      'const p=silhouetteHull.plan(q),m=silhouetteHull.mesh(p,{limit:4}),b=silhouetteHull.box(p);'+
      'return {mode:p.state,checked:p.checks[0].state,hullVertices:m.vertices.length,page:m.triangles.length,'+
      'set:setLayout.plan(b.spec).state,type:b.spec.assets.envelope.source,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'screened',checked:'checked',hullVertices:8,page:4,set:'planned',type:'placeholder',visual:null});
  }finally{close();}
});
