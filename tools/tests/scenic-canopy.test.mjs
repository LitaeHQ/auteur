import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/scenic_canopy.mjs';

const engine=install({GtaError:Error}), U=engine.globals.scenicCanopy;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const near=(x,y,n=1e-8)=>assert.ok(Math.abs(x-y)<n,x+' != '+y);
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
function fixture(){
  return {frame:{pos:[17,32,1],yawDeg:33},y:[0,4],knots:[
    {x:0,frontZ:3.2,backZ:3.6,sagM:.8},
    {x:4.5,frontZ:3.42,backZ:3.72,sagM:.81},
    {x:8,frontZ:3.55,backZ:3.5,sagM:.9},
  ],panels:{west:[0,4],east:[4,8]},openings:{skylight:[3,1,5,3]},meshToleranceM:.004,
    regions:{hole:{kind:'open',rect:[3.2,1.3,4.8,2.7]},
      passage:{kind:'clearance',rect:[0,0,2.4,4],minZ:2.55},
      shell:{kind:'cover',rect:[.2,.15,2.8,3.8]}}};
}
function model(q,x,y,scale){
  const i=x<=4.5?0:1, L=q.knots[i], R=q.knots[i+1],w=(x-L.x)/(R.x-L.x), t=y/4;
  const z=(v)=>v.frontZ*(1-t)+v.backZ*t-4*scale*v.sagM*t*(1-t);
  return z(L)*(1-w)+z(R)*w;
}
function parse(b){
  const positions=[],UV=[],faces=[];let panel='';
  for(const s of b.toString('utf8').trim().split('\n')){
    const [cmd,...a]=s.split(/\s+/);
    if(cmd==='v')positions.push(a.map(Number));
    if(cmd==='vt')UV.push(a.map(Number));
    if(cmd==='o')panel=a[0];
    if(cmd==='f')faces.push({panel,idx:a.map(x=>x.split('/').map(y=>Number(y)-1))});
  }
  return {positions,UV,faces};
}
test('rotated fictional canopy models an open skylight through both editable panels and exact interior headroom',()=>{
  const q=fixture(),p=U.plan(q);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const h=U.handoff(p), pass=h.regions.find(x=>x.name==='passage'), open=h.regions.find(x=>x.name==='hole');
  near(pass.lowest.x,0);near(pass.lowest.y,1.75);near(pass.lowest.z,2.5875);
  assert.equal(pass.lowest.reason,'interior-sag');assert.ok(pass.proxyMinZ>=pass.lowest.z-1e-9);
  assert.ok(pass.proxyClearancePassed);near(open.coveredM2,0);near(open.openM2,1.6*1.4);
  near(h.mesh.coveredM2,28);assert.deepEqual(Object.keys(h.mesh.panels).sort(),['east','west']);
  const spot=U.sample(p,[0,1.75]);near(spot.local[2],2.5875);near(spot.world[2],3.5875);
  near(spot.world[0],17-1.75*Math.sin(33*Math.PI/180));near(spot.world[1],32+1.75*Math.cos(33*Math.PI/180));
  assert.equal(U.sample(p,[4,2]).state,'open');
  assert.equal(U.sample(p,[3,2]).boundary,true);
  assert.deepEqual(U.sample(p,[4,3.2]).panels,['west','east']);
  assert.equal(U.check(q,h).state,'checked');
  assert.equal(h.evidence.runtime,'blocked');assert.equal(h.evidence.visualConfirmed,null);assert.equal(h.evidence.physicalFabric,null);
});
test('rail edges all look clear but exact quadratic trough refuses; bounded artistic fit must respect the authorised sag floor',()=>{
  const q=fixture(),edge=[model(q,0,0,1),model(q,0,4,1),model(q,2.4,0,1),model(q,2.4,4,1)];
  assert.ok(edge.every(x=>x>3.1));
  q.regions.passage.minZ=2.65;
  const r=U.plan(q),pass=r.regions.find(x=>x.name==='passage');
  assert.equal(r.reason,'analyticClearanceFailed');near(pass.lowest.z,2.5875);
  assert.throws(()=>U.handoff(r),/original/);
  q.fit={minScale:.95};
  assert.equal(U.plan(q).reason,'clearanceFailsAtAuthorizedSagFloor');
  q.fit.minScale=.9;
  const p=U.plan(q),s=p.fit;
  assert.equal(p.state,'planned',JSON.stringify(p));assert.equal(s.mode,'bounded-uniform-sag-fit');
  assert.ok(s.scale>.9&&s.scale<.95&&s.rejectedAbove-s.scale<1e-10);
  const c=p.regions.find(x=>x.name==='passage');
  assert.ok(c.lowest.z>=2.65);
  near(c.lowest.z,2.65,5e-8);
  assert.equal(U.check(q,U.handoff(p)).state,'checked');
});
test('holes, covers, minimum-height constraint and geometry precision are distinct blockers',()=>{
  const q=fixture();
  q.regions.hole.kind='cover';
  assert.equal(U.plan(q).reason,'projectedCoverageConflict');
  q.regions.hole={kind:'open',rect:[.2,.3,1.2,1.3]};
  assert.equal(U.plan(q).regions.find(x=>x.name==='hole').reason,'apertureHasSurface');
  delete q.regions.hole;
  q.regions.vacant={kind:'clearance',rect:[3.2,1.3,4.8,2.7],minZ:100};
  const v=U.plan(q).regions.find(x=>x.name==='vacant');
  assert.equal(v.lowest,null);assert.equal(v.proxyMinZ,null);
  q.panels.west=[0,3.9];
  assert.throws(()=>U.plan(q),/exactly tile/);
  const b=fixture();b.maxCells=64;b.meshToleranceM=.0001;
  const p=U.plan(b);
  assert.equal(p.state,'inconclusive');assert.match(p.reason,/meshCellBudget|meshToleranceUnproven/);
});
test('a positive-area aperture sliver cannot be erased by the metric height tolerance',()=>{
  const q=fixture();
  q.regions.shell.rect=[.2,.15,3.00001,1.00001];
  const p=U.plan(q),r=p.regions.find(x=>x.name==='shell');
  assert.equal(p.reason,'projectedCoverageConflict');
  assert.equal(r.reason,'coverageHasAperture');
  assert.ok(r.openM2>0&&r.openM2<1e-8);
});
test('real editable UV OBJ partitions the cut and seams; independent exact polynomial samples fit the emitted error bound',()=>{
  const q=fixture(),p=U.plan(q),h=U.handoff(p),obj=engine.bytes(p),o=parse(obj);
  assert.equal(sha(obj),h.objSha256);
  assert.equal(o.faces.length,h.mesh.triangles);
  let area=0, measured=0, counts={west:0,east:0}, shared=new Map();
  for(const f of o.faces){
    const P=f.idx.map(([i])=>o.positions[i]), T=f.idx.map(([,i])=>o.UV[i]);
    const d=(P[1][0]-P[0][0])*(P[2][1]-P[0][1])-(P[1][1]-P[0][1])*(P[2][0]-P[0][0]);
    assert.ok(d>0);area+=d/2;counts[f.panel]++;
    const inHole=([x,y])=>x>3&&x<5&&y>1&&y<3;
    for(const a of [[.33,.33,.34],[.10,.40,.50],[.82,.13,.05]]){
      const X=[0,1,2].map(k=>a.reduce((s,v,i)=>s+v*P[i][k],0));assert.equal(inHole(X),false);
      measured=Math.max(measured,Math.abs(X[2]-model(q,X[0],X[1],h.fit.scale)));
    }
    for(const [j,p] of P.entries()){
      const [x,y]=p,u=(x-(f.panel==='west'?0:4))/4;
      near(T[j][0],u);near(T[j][1],y/4);
      if(x===4){
        const [i,uv]=f.idx[j];const old=shared.get(i)??new Map();
        old.set(f.panel,uv);shared.set(i,old);
      }
    }
  }
  near(area,28);assert.ok(measured>0&&measured<h.mesh.exactAnalyticToTriangleBoundM);
  assert.ok(h.mesh.exactAnalyticToTriangleBoundM<=q.meshToleranceM);
  assert.ok(counts.west>60&&counts.east>60);
  assert.ok([...shared.values()].some(v=>v.size===2&&v.get('east')!==v.get('west')));
});
test('rehashed wear or different rail positions cannot launder an exact modeled claim',()=>{
  const q=fixture(),p=U.plan(q),h=U.handoff(p),d=structuredClone(q);
  d.knots[0].sagM+=.01;
  assert.equal(U.check(d,h).reason,'canopyDoesNotReplay');
  h.regions.find(x=>x.name==='passage').lowest.z+=.02;
  assert.equal(U.check(q,h).reason,'receiptChanged');
  const {sha256, ...rest}=h;h.sha256=fingerprint(rest);
  assert.equal(U.check(q,h).reason,'canopyDoesNotReplay');
  assert.throws(()=>U.sample(p,[-1,0]),/outside/);
});
test('headless Blender independently ray-tests real curved editable OBJ and finds no mesh in actual aperture',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'canopy-blender-'));
  try{
    const p=U.plan(fixture()), b=join(dir,'canopy.obj'), script=join(dir,'verify.py');
    await writeFile(b,engine.bytes(p));
    await writeFile(script,[
      'import bpy,sys',
      'from mathutils import Vector',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z",use_split_objects=True,use_split_groups=True)',
      'objs={o.name:o for o in bpy.context.scene.objects}',
      'assert set(objs)=={"west","east"},list(objs)',
      'assert all(o.type=="MESH" and len(o.data.uv_layers)==1 for o in objs.values())',
      'scene=bpy.context.scene',
      'def ray(x,y):',
      '    return scene.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector((x,y,9)),Vector((0,0,-1)))',
      'a=ray(1,1.75);b=ray(6,2.2);void=ray(4,2)',
      'assert a[0] and b[0] and not void[0],(a,b,void)',
      't=1.75/4',
      'expected=(3.2*(1-t)+3.6*t-4*.8*t*(1-t))*(1-1/4.5)+(3.42*(1-t)+3.72*t-4*.81*t*(1-t))/4.5',
      'assert abs(a[1].z-expected)<.0041,(a[1].z,expected)',
      'print("CANOPY_INDEPENDENT_RAY",a[1].z,b[1].z)',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',b],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; independent analytic and actual OBJ tests still checked');return;}throw e;}
    assert.match(r.stdout,/CANOPY_INDEPENDENT_RAY/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('real CLI keeps the exact mesh and proof, rejects substituted bytes and refuses existing output folder',async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),'scenic-canopy-test-'));
  try{
    const file=join(dir,'source.json'),out=join(dir,'output'),cli=files('export/export-scenic-canopy.mjs');
    await writeFile(file,JSON.stringify(f));
    await exec(process.execPath,[cli,'plan',file,out]);
    const r=JSON.parse((await exec(process.execPath,[cli,'check',file,out])).stdout);
    assert.equal(r.state,'checked');assert.equal(r.artifactsChecked,2);
    await assert.rejects(exec(process.execPath,[cli,'plan',file,out]),/already exists/);
    await writeFile(join(out,'canopy.obj'),'not the staged mesh');
    await assert.rejects(exec(process.execPath,[cli,'check',file,out]),/does not match exact replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh disconnected public MCP discovers, samples, and checks virtual cloth aperture without addon requests',{timeout:300000},async()=>{
  const nonce='auteur-offline-canopy-'+randomUUID(),q=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(q)+';const p=scenicCanopy.plan(q);const o=scenicCanopy.sample(p,[4,2]);const h=scenicCanopy.handoff(p);const c=scenicCanopy.check(q,h);return {state:p.state,void:o.state,aperture:o.opening,meshes:Object.keys(h.mesh.panels),check:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {state:'planned',void:'open',aperture:'skylight',meshes:['west','east'],check:'checked',runtime:'blocked'});
    const d=await call('run',{code:api.find(x=>x.name==='scenicCanopy.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
