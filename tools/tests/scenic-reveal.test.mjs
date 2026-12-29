import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/scenic_reveal.mjs';

const engine=install({GtaError:Error}), U=engine.globals.scenicReveal;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const near=(x,y,n=1e-8)=>assert.ok(Math.abs(x-y)<n,x+' != '+y);
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
function fixture(){
  return {frame:{pos:[17,32,1],yawDeg:33},
    outline:{kind:'arch',centerU:0,bottomZ:0,springZ:1.8,halfWidthM:1.8,riseM:1.1,toleranceM:.004},
    layers:{
      front:[[.05,-.24],[.24,-.24],[.24,-.06],[.12,-.06],[.12,-.11],[.05,-.11]],
      recessed:[[-.18,.1],[.06,.1],[.06,.24],[-.18,.24]],
    },
    gauges:{
      frontFace:{rect:[-1.65,.27,1.65,1.55],depth:[-.23,-.12],marginM:.01},
      fullPass:{rect:[-1.53,.29,1.53,1.55],depth:[-.25,.25],marginM:.04},
    },layerGapM:.012,maxMiterFactor:3};
}
function parse(b){
  const vertices=[],uv=[],faces=[];let layer='';
  for(const s of b.toString('utf8').trim().split('\n')){
    const [cmd,...a]=s.split(/\s+/);
    if(cmd==='v')vertices.push(a.map(Number));
    if(cmd==='vt')uv.push(a.map(Number));
    if(cmd==='o')layer=a[0];
    if(cmd==='f')faces.push({layer,idx:a.map(x=>x.split('/').map(y=>Number(y)-1))});
  }
  return {vertices,uv,faces};
}
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
test('rotated fictional arch produces independent positive-volume UV layers and correct nominal-vs-inner throat margin',()=>{
  const q=fixture(),p=U.plan(q);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const h=U.handoff(p), f=U.gauge(p,'frontFace').gauge, g=U.gauge(p,'fullPass').gauge;
  assert.equal(f.throat.layer,'front');near(f.throat.offsetM,.05);near(f.marginM,.20);
  assert.equal(g.throat.layer,'recessed');near(g.throat.offsetM,-.18);near(g.throat.depthM,.1);near(g.marginM,.09);
  assert.equal(h.arc.kind,'inscribed-elliptical-arch');
  assert.ok(h.arc.nominalCurveErrorM<=q.outline.toleranceM);
  assert.equal(h.evidence.physicalFabrication,null);
  assert.equal(h.evidence.runtime,'blocked');assert.equal(h.evidence.visualConfirmed,null);
  assert.equal(U.check(q,h).state,'checked');
  const [u,z]=g.gaugeCorner, theta=33*Math.PI/180;
  near(g.worldCorner[0],17+u*Math.cos(theta)-g.throat.depthM*Math.sin(theta));
  near(g.worldCorner[1],32+u*Math.sin(theta)+g.throat.depthM*Math.cos(theta));
  near(g.worldCorner[2],1+z);
});
test('in front the wider box passes but a recessed retainer blocks the same depth-spanning gauge',()=>{
  const q=fixture();q.gauges.fullPass.rect=[-1.65,.29,1.65,1.55];
  const p=U.plan(q);
  assert.equal(p.reason,'depthGaugeBlocked',JSON.stringify(p));
  assert.equal(p.first.name,'fullPass');assert.equal(p.first.throat.layer,'recessed');
  near(p.first.throat.depthM,.1);near(p.first.marginM,-.03);
  assert.ok(p.gauges.find(x=>x.name==='frontFace').passes);
  assert.throws(()=>U.handoff(p),/original/);
  q.gauges.fullPass.depth=[-.23,-.12];assert.equal(U.plan(q).state,'planned');
  q.gauges.fullPass.depth=[-.05,.08];
  const c=U.plan(q).gauges.find(z=>z.name==='fullPass');
  assert.equal(c.state,'noModeledLayerInSlice');assert.equal(c.throat,null);assert.equal(c.marginM,null);
});
test('arch shoulders, layer collisions, a collapsing inward offset, excessive miters and facet cutoffs refuse specifically',()=>{
  const q=fixture();
  q.gauges.head={rect:[-1.44,.27,1.44,2.77],depth:[-.23,-.12],marginM:.02};
  const b=U.plan(q);
  assert.equal(b.first.name,'head');assert.ok(b.first.marginM<0);
  delete q.gauges.head;
  q.layers.recessed[0][1]=-.075;q.layers.recessed[1][1]=-.075;
  assert.equal(U.plan(q).state,'planned','front profile notch keeps touching section bounds separate');
  q.layers.recessed[0][1]=-.125;q.layers.recessed[1][1]=-.125;
  assert.equal(U.plan(q).reason,'layersInterfere');
  const n=fixture();
  n.outline={kind:'polygon',points:[[-1.6,0],[1.6,0],[1.6,2.4],[-1.6,2.4]]};
  n.layers.recessed=[[-1.24,.1],[.02,.1],[.02,.24],[-1.24,.24]];
  assert.equal(U.plan(n).reason,'offsetLoopCollapsed');
  n.outline={kind:'polygon',points:[[0,0],[4,0],[.1,.07]]};
  assert.equal(U.plan(n).reason,'miterLimit');
  n.outline={kind:'polygon',points:[[0,0],[4,0],[1,1],[4,3],[0,3]]};
  assert.equal(U.plan(n).reason,'outlineNotStrictConvex');
  const high=fixture();high.outline.halfWidthM=30;high.outline.toleranceM=.0001;
  assert.equal(U.plan(high).reason,'archFacetBudget');
});
test('independent mesh read verifies closed orientable solids, UV seam, mesh-readback throat dimensions and volume',()=>{
  const q=fixture(),p=U.plan(q),h=U.handoff(p), bytes=engine.bytes(p),v=parse(bytes);
  assert.equal(sha(bytes),h.objSha256);
  assert.equal(v.faces.length,h.mesh.triangles);
  const witness={};
  for(const f of v.faces){
    const t=witness[f.layer]??={verts:new Set(),edges:new Map(),volume:0,uv:new Map()};
    const [a,b,c]=f.idx.map(k=>v.vertices[k[0]]);
    assert.ok(Math.hypot(...cross(sub(b,a),sub(c,a)))>1e-10);
    t.volume+=dot(a,cross(b,c))/6;
    for(const [i,[k,st]] of f.idx.entries()){
      t.verts.add(k);
      const u=t.uv.get(k)??new Set();u.add(st);t.uv.set(k,u);
      const r=f.idx[(i+1)%3][0], edge=k<r?k+':'+r:r+':'+k;
      const previous=t.edges.get(edge)??[0,0]; previous[0]++;previous[1]+=k<r?1:-1;t.edges.set(edge,previous);
      assert.ok(v.uv[st].every(q=>q>=0&&q<=1));
    }
  }
  for(const [name,t] of Object.entries(witness)){
    assert.ok([...t.edges.values()].every(([n,s])=>n===2&&s===0));
    assert.ok([...t.uv.values()].some(s=>s.size>1));
    assert.ok(t.volume>0);near(t.volume,h.mesh.layers[name].modeledVolumeM3);
    const xyz=[...t.verts].map(i=>v.vertices[i]);
    if(name==='recessed'){
      near(Math.min(...xyz.map(x=>x[1])),.1);
      const lowerFace=xyz.filter(v=>Math.abs(v[1]-.1)<1e-8);
      assert.ok(lowerFace.some(v=>Math.abs(v[0]-1.62)<1e-8));
    }
  }
});
test('rehashed throat or different polygon cannot inherit the original proof and getter fields never invoke code',()=>{
  const q=fixture(),p=U.plan(q),h=U.handoff(p),r=structuredClone(q);
  r.frame.yawDeg+=1;
  assert.equal(U.check(r,h).reason,'revealDoesNotReplay');
  h.gauges[0].marginM=4;
  assert.equal(U.check(q,h).reason,'receiptChanged');
  const {sha256, ...rest}=h;h.sha256=fingerprint(rest);
  assert.equal(U.check(q,h).reason,'revealDoesNotReplay');
  assert.throws(()=>U.gauge(p,'notAuthored'),/unknown/);
  const b={get frame(){assert.fail('GETTER');}};
  assert.throws(()=>U.plan(b),/not getters/);
});
test('headless Blender independently ray-tests actual closed reveal and finds hidden lip behind open front',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'reveal-blender-'));
  try{
    const p=U.plan(fixture()), b=join(dir,'reveal.obj'), script=join(dir,'verify.py');
    await writeFile(b,engine.bytes(p));
    await writeFile(script,[
      'import bpy,bmesh,sys',
      'from mathutils import Vector',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z",use_split_objects=True,use_split_groups=True)',
      'objs={o.name:o for o in bpy.context.scene.objects}',
      'assert set(objs)=={"front","recessed"},objs',
      'for o in objs.values():',
      '    b=bmesh.new();b.from_mesh(o.data)',
      '    assert len(b.edges)>50 and all(e.is_manifold for e in b.edges)',
      '    assert b.calc_volume(signed=True)>0 and len(o.data.uv_layers)==1',
      '    b.free()',
      'scene=bpy.context.scene',
      'def ray(x,z):',
      '    return scene.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector((x,-1,z)),Vector((0,1,0)))',
      'middle=ray(0,1.25); lip=ray(1.65,1.25); rim=ray(1.9,1.25)',
      'assert not middle[0] and lip[0] and rim[0],(middle,lip,rim)',
      'assert lip[4].name=="recessed" and rim[4].name=="front",(lip,rim)',
      'assert abs(lip[1].y-.1)<.00015 and abs(rim[1].y+.24)<.00015,(lip[1],rim[1])',
      'print("REVEAL_INDEPENDENT_RAY",lip[1].y,rim[1].y)',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',b],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; independent analytic and actual OBJ tests still checked');return;}throw e;}
    assert.match(r.stdout,/REVEAL_INDEPENDENT_RAY/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('real CLI keeps the exact watertight mesh and proof, rejects substituted bytes and refuses existing output folder',async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),'scenic-reveal-test-'));
  try{
    const file=join(dir,'source.json'),out=join(dir,'output'),cli=files('export/export-scenic-reveal.mjs');
    await writeFile(file,JSON.stringify(f));
    await exec(process.execPath,[cli,'plan',file,out]);
    const r=JSON.parse((await exec(process.execPath,[cli,'check',file,out])).stdout);
    assert.equal(r.state,'checked');assert.equal(r.artifactsChecked,2);
    await assert.rejects(exec(process.execPath,[cli,'plan',file,out]),/already exists/);
    await writeFile(join(out,'reveal.obj'),'not the staged mesh');
    await assert.rejects(exec(process.execPath,[cli,'check',file,out]),/does not match exact replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh disconnected public MCP discovers, checks layered opening and refuses a hidden virtual lip without addon requests',{timeout:300000},async()=>{
  const nonce='auteur-offline-reveal-'+randomUUID(),q=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(q)+';const p=scenicReveal.plan(q);const g=scenicReveal.gauge(p,"fullPass");const c=scenicReveal.check(q,scenicReveal.handoff(p));q.gauges.fullPass.rect=[-1.65,.29,1.65,1.55];const b=scenicReveal.plan(q);return {state:p.state,lip:g.gauge.throat.layer,check:c.state,blocked:b.reason,front:b.gauges.find(x=>x.name==="frontFace").passes,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {state:'planned',lip:'recessed',check:'checked',blocked:'depthGaugeBlocked',front:true,runtime:'blocked'});
    const d=await call('run',{code:api.find(x=>x.name==='scenicReveal.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
