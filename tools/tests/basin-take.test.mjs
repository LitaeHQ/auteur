import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/basin_take.mjs';

const I=install({GtaError:Error}), U=I.globals.basinTake, exec=promisify(execFile);
const digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-basin-take.mjs',import.meta.url));
const scalar=q=>Number(q.num)/Number(q.den);
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const mm=(h,target,count)=>({frame:h,volumeMl:Math.round(target/1000),toleranceMl:count});
const w=(id,frame,xyMm,expect,minDepthMm=0)=>({id,frame,xyMm,expect,minDepthMm});
const clock={num:24000,den:1001};
function courtyard(){
  return {name:'TwilightCourt',originMm:[-3000,-2000],stepMm:[1000,1000],seed:[1,2],heightsMm:
    Array.from({length:5},(_,i)=>i===0||i===4?Array(7).fill(900):[900,0,0,350,50,50,900])};
}
function oracle(t,h,maxColumn=t.heightsMm[0].length-1){
  // Separate numerical clipped-triangle integral, with the held-out basin
  // component selected by the known ridge column, not by the module search.
  let mass=0, area=0;
  const h0=t.heightsMm;
  const xyz=(i,j)=>[t.originMm[0]+i*t.stepMm[0],t.originMm[1]+j*t.stepMm[1],h0[j][i]];
  for(let i=0;i<maxColumn;i++)for(let j=0;j<h0.length-1;j++){
    const [a,b,c,d]=[xyz(i,j),xyz(i+1,j),xyz(i+1,j+1),xyz(i,j+1)];
    for(const f of t.diagonal==='se_nw'?[[a,b,d],[b,c,d]]:[[a,b,c],[a,c,d]]){
      const pts=[];
      for(let k=0;k<3;k++){
        const p=f[k],q=f[(k+1)%3];
        if(p[2]<h)pts.push(p);
        if((p[2]<h)!==(q[2]<h)){
          const f=(h-p[2])/(q[2]-p[2]);
          pts.push([p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1]),h]);
        }
      }
      for(let k=1;k+1<pts.length;k++){
        const a=cross(pts[0],pts[k],pts[k+1])/2;
        mass+=a*(3*h-pts[0][2]-pts[k][2]-pts[k+1][2])/3;
        area+=a;
      }
    }
  }
  return {mass,area};
}
function brief(){
  const terrain=courtyard();
  return {terrain,clock,shots:[mm(0,0,0),mm(18,oracle(terrain,200,3).mass,1),mm(67,oracle(terrain,500).mass,1)],witnesses:[
    w('near_inventory',18,[-1500,0],'wet',195),w('sealed_pocket',18,[1500,0],'dry'),
    w('ridge_dry',18,[0,0],'dry'),w('later_pocket',67,[1500,0],'wet',445),
    w('empty_first',0,[-1500,0],'dry'),w('far_border',67,[-2800,0],'dry'),
  ]};
}
function meshStats(b,h){
  const pts=[],faces=[],half=new Map();
  for(const s of b.toString().trim().split('\n')){
    if(s.startsWith('v '))pts.push(s.slice(2).split(' ').map(m=>Number(m)*1000));
    if(s.startsWith('f '))faces.push(s.slice(2).split(' ').map(v=>Number(v)-1));
  }
  let m6=0,area=0;
  for(const f of faces){
    const [a,b,c]=f.map(i=>pts[i]);assert.equal(f.length,3);assert.equal(new Set(f).size,3);
    m6+=a.reduce((r,x,k)=>r+x*(b[(k+1)%3]*c[(k+2)%3]-b[(k+2)%3]*c[(k+1)%3]),0);
    if([a,b,c].every(p=>Math.abs(p[2]-h)<1e-6))area+=cross(a,b,c)/2;
    for(let i=0;i<3;i++){
      const l=f[i],r=f[(i+1)%3],k=Math.min(l,r)+'/'+Math.max(l,r);
      const list=half.get(k)??[];list.push(l<r?1:-1);half.set(k,list);
    }
  }
  for(const e of half.values())assert.deepEqual(e.sort(),[-1,1]);
  return {mass:m6/6,area,vertices:pts.length,faces:faces.length,edges:half.size};
}

test('authored timeline inverts separate contained volumes, keeps the second pocket dry until reached, and never interpolates a shot transition',()=>{
  const b=brief(),p=U.plan(b);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.deepEqual(p.shots.map(s=>[s.frame,s.levelMm,s.state]),[[0,0,'dry'],[18,200,'wet'],[67,500,'wet']]);
  assert.deepEqual(p.clock,{...clock,sourceFrameZero:0});
  assert.equal(p.shots[0].mesh,undefined);assert.equal(p.manifest.frames[0].asset,null);
  assert.equal(p.betweenFrames,'not_modeled');assert.equal(p.fluidDynamics,null);
  assert.equal(p.witnessVerdict,'agrees');assert.equal(p.witnesses.find(w=>w.id==='later_pocket').depthMm.num,'450');
  assert.equal(p.witnesses.find(w=>w.id==='sealed_pocket').measured,'dry');
  assert.equal(p.visualConfirmed,null);assert.equal(U.check(b,p.manifest).state,'reproduced');
  const reordered={...b,witnesses:[...b.witnesses].reverse()};
  assert.deepEqual(U.plan(reordered).manifest,p.manifest);
});

test('native watertight OBJ signed volume and surface footprint agree with separately clipped terrain',()=>{
  const b=brief(),p=U.plan(b);
  for(const [frame,h,maxColumn] of [[18,200,3],[67,500,6]]){
    const obj=I.basinTakeObj(p,frame),model=meshStats(obj,h),answer=oracle(b.terrain,h,maxColumn);
    assert.ok(Math.abs(model.mass-answer.mass)<.01,[model.mass,answer.mass]);
    assert.ok(Math.abs(model.area-answer.area)<.001,[model.area,answer.area]);
    const q=p.shots.find(x=>x.frame===frame);
    assert.ok(Math.abs(scalar(q.volumeMm3)-answer.mass)<.00001);
    assert.deepEqual([model.vertices,model.faces,model.edges],[q.mesh.vertices,q.mesh.triangles,q.mesh.edges]);
    const all=[];let offset=0;
    while(offset!==null){
      const c=U.page(p,{frame,offset,length:137});
      assert.equal(c.total,obj.length);all.push(Buffer.from(c.base64,'base64'));offset=c.next;
    }
    assert.equal(digest(Buffer.concat(all)),p.manifest.frames.find(f=>f.frame===frame).asset.sha256);
  }
  assert.throws(()=>U.page(p,{frame:0}),/wet frame/);
});

test('refuse fictitious uniform stage level at an interior spill jump and distinguish a boundary escape',()=>{
  const terrain=courtyard(),q=U.measure(terrain,[349,350,351,899,900,901]);
  assert.equal(q.spillAtMm,900);assert.equal(q.maxLevelMm,899);
  const a=q.levels[1],v0=oracle(terrain,350,3).mass,v1=oracle(terrain,350).mass;
  assert.equal(a.justAbove.addsVolume,true);assert.ok(v1-v0>1_000_000_000);
  assert.ok(Math.abs(scalar(a.volumeMm3)-v0)<.00001);assert.ok(Math.abs(scalar(a.justAbove.volumeMm3)-v1)<.00001);
  const refused=U.plan({terrain,clock,shots:[mm(0,(v0+v1)/2,1_000_000)]});
  assert.equal(refused.state,'blocked');assert.equal(refused.reason,'spill_transfer_required');assert.equal(refused.details.saddleMm,350);
  assert.equal(refused.manifest,undefined);assert.throws(()=>U.page(refused,{frame:0}),/wet frame/);
  assert.equal(q.levels[4].openBoundary,false);assert.equal(q.levels[4].justAbove.opensBoundary,true);
  assert.equal(q.levels[5].openBoundary,true);
  const over=U.plan({terrain,clock,shots:[mm(0,scalar(q.levels[4].volumeMm3)+1000,5000)]});
  assert.equal(over.reason,'exceeds_contained_capacity');assert.equal(over.details.spillAtMm,900);
  const altered=structuredClone(terrain);altered.heightsMm[2][0]=200;
  assert.equal(U.measure(altered,[200]).spillAtMm,200);
  assert.equal(U.plan({terrain:altered,clock,shots:[mm(0,oracle(terrain,500).mass,1)]}).reason,'exceeds_contained_capacity');
});

test('hold exact topology at a zero-depth shoreline seam, refuse impossible millimetre tolerance, and do not inherit changed witnesses',()=>{
  const terrain={name:'seam',originMm:[0,0],stepMm:[1000,1000],seed:[1,1],heightsMm:
    Array.from({length:5},(_,j)=>Array.from({length:6},(_,i)=>j===0||j===4||i===0||i===5?1000:j===2&&(i===2||i===3)?300:0))};
  const flaw=U.plan({terrain,clock,shots:[mm(0,oracle(terrain,300).mass,1)]});
  assert.equal(flaw.reason,'shore_not_manifold',JSON.stringify(flaw));
  assert.equal(flaw.levelMm,300);assert.equal(flaw.details.incidentFaces,4);
  const impossible=U.plan({terrain,clock,shots:[{frame:0,volumeMl:1,toleranceMl:0}]});
  assert.equal(impossible.reason,'millimetre_volume_tolerance');
  const b=brief(),p=U.plan(b);
  const altered=structuredClone(b);altered.witnesses.find(w=>w.id==='sealed_pocket').expect='wet';
  assert.equal(U.check(altered,p.manifest).reason,'witness_disagrees');
  const fake=structuredClone(p.manifest);fake.frames[1].asset.sha256='f'.repeat(64);
  assert.equal(U.check(b,fake).reason,'manifest_mismatch');
  assert.throws(()=>U.plan({...b,shots:b.shots.toReversed()}),/strictly increasing/);
});

test('several authored east/west grid diagonals independently integrate exact volume through the full connected interior',()=>{
  for(const diagonal of ['sw_ne','se_nw']){
    const t={name:'sloped',originMm:[-199,533],stepMm:[997,712],seed:[2,2],diagonal,heightsMm:
      [[530,630,550,610,530],[530,-133,-161,-102,670],[625,-70,-210,-147,500],[599,-160,-171,-114,658],[515,625,550,630,529]]};
    const hs=[-23,19,43,119,150,239,258,379,507];
    const q=U.measure(t,hs);
    for(let i=0;i<hs.length;i++)assert.ok(Math.abs(scalar(q.levels[i].volumeMm3)-oracle(t,hs[i]).mass)<.00001);
  }
});

test('real CLI writes native frame-indexed assets, no fake dry mesh, and verifies exact retained bytes',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'basin-take-cli-'));
  try{
    const b=brief(),source=join(dir,'brief.json'),out=join(dir,'out');
    await writeFile(source,JSON.stringify(b));
    const a=JSON.parse((await exec(process.execPath,[cli,'plan',source,out])).stdout);
    assert.equal(a.state,'exported');assert.equal(a.manifest.frames[0].asset,null);
    assert.equal(digest(await readFile(join(out,'water-18.obj'))),a.manifest.frames[1].asset.sha256);
    await assert.rejects(readFile(join(out,'water-0.obj')),/ENOENT/);
    const z=JSON.parse((await exec(process.execPath,[cli,'check',source,out])).stdout);
    assert.deepEqual([z.framesChecked,z.assetsChecked],[3,2]);
    await assert.rejects(exec(process.execPath,[cli,'plan',source,out]),/already exists/);
    await writeFile(join(out,'water-67.obj'),'# no modeled water\n');
    await assert.rejects(exec(process.execPath,[cli,'check',source,out]),/OBJ bytes do not match exact replay at frame 67/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('headless Blender independently inspects oriented material volumes and waterline rays of both actual frame files',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'basin-take-blender-'));
  try{
    const b=brief(),file=join(dir,'brief.json'),out=join(dir,'out'),script=join(dir,'inspect.py');
    await writeFile(file,JSON.stringify(b));await exec(process.execPath,[cli,'plan',file,out]);
    const low=oracle(b.terrain,200,3).mass/1e9,high=oracle(b.terrain,500).mass/1e9;
    await writeFile(script,[
      'import bpy,bmesh,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      'def inspect(path,exact,checks):',
      '    bpy.ops.wm.read_factory_settings(use_empty=True)',
      '    bpy.ops.wm.obj_import(filepath=path,forward_axis="Y",up_axis="Z")',
      '    assert len(bpy.context.scene.objects)==1',
      '    o=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(o.data);bm.transform(o.matrix_world)',
      '    assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      '    assert abs(bm.calc_volume(signed=True)-exact)<0.000006,(bm.calc_volume(signed=True),exact)',
      '    tree=BVHTree.FromBMesh(bm)',
      '    for x,y,z,direction,answer in checks:',
      '        _,_,_,distance=tree.ray_cast(Vector((x,y,z)),Vector((0,0,direction)),10)',
      '        if answer is None: assert distance is None,(x,y,distance)',
      '        else: assert abs(distance-answer)<0.00001,(x,y,distance,answer)',
      '    print("BASIN_NATIVE",len(bm.verts),len(bm.faces),round(bm.calc_volume(signed=True),7),len(checks))',
      'inspect(sys.argv[-2],'+low+', [(-1.5,0,2,-1,1.8),(1.5,0,2,-1,None),(0,0,2,-1,None),(-1.5,0,-.2,1,.2)])',
      'inspect(sys.argv[-1],'+high+', [(-1.5,0,2,-1,1.5),(1.5,0,2,-1,1.5),(0,0,2,-1,1.5),(1.5,0,-.2,1,.25),(-1.5,1.6,2,-1,None)])',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',join(out,'water-18.obj'),join(out,'water-67.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ geometry is separately verified');return;}throw e;}
    const rows=[...r.stdout.matchAll(/BASIN_NATIVE (\d+) (\d+) ([0-9.]+) (\d+)/g)];
    assert.equal(rows.length,2,r.stdout);
    assert.deepEqual(rows.map(x=>Number(x[4])),[4,5]);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, measures, authors, verifies and refuses a false water state without addon requests',{timeout:300000},async()=>{
  const nonce='basin-take-offline-'+randomUUID(),b=brief();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const spec='+JSON.stringify(b)+';const p=basinTake.plan(spec);const measure=basinTake.measure(spec.terrain,[350]);const q=basinTake.page(p,{frame:67,length:128});const ok=basinTake.check(spec,p.manifest);const wrong={...spec,witnesses:spec.witnesses.map(w=>w.id==="sealed_pocket"?{...w,expect:"wet"}:w)};const no=basinTake.check(wrong,p.manifest);return {state:p.state,levels:p.shots.map(s=>s.levelMm),jump:measure.levels[0].justAbove.addsVolume,page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const t=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{state:'authored',levels:[0,200,500],jump:true,page:128,check:'reproduced',refusal:'witness_disagrees',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
