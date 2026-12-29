import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/scenic_volume.mjs';

const I=install({GtaError:Error}), U=I.globals.scenicVolume, exec=promisify(execFile);
const digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-scenic-volume.mjs',import.meta.url));
const box=(id,minMm,maxMm)=>({id,minMm,maxMm});
const point=(id,pointMm,expect)=>({id,pointMm,expect});
const gauge=(id,minMm,maxMm,expect)=>({id,gaugeMm:{minMm,maxMm},expect});
function brief(){
  return {
    spec:{name:'LanternGallery',solids:[box('body',[0,0,0],[6000,5000,4200]),box('tower',[3000,2500,4200],[6000,5000,6200])],subtract:[
      box('gallery',[500,500,250],[5500,4500,3150]),box('entry',[1500,-100,250],[2700,700,2550]),
      box('skylight',[4000,3000,3050],[5000,4100,6300]),box('sealed',[800,700,3350],[1400,1500,3850]),
      box('blind_recess',[4500,-100,1150],[5300,350,2000])],sections:[
        {id:'entry_cut',axis:'x',atMm:2100,side:'positive'},
        {id:'low_roof',axis:'z',atMm:4200,side:'negative'},
        {id:'high_roof',axis:'z',atMm:4200,side:'positive'},
        {id:'sealed_cut',axis:'z',atMm:3600,side:'positive'},
      ]},
    witnesses:[
      point('gallery_air',[3800,760,1200],'exterior_void'),point('pocket_air',[1100,1100,3600],'enclosed_void'),
      point('sky_air',[4450,3200,5980],'exterior_void'),point('painted_edge',[500,1500,1000],'boundary'),
      point('internal_roof_joint',[3590,2970,4200],'solid'),point('roof_outside',[6400,3000,6000],'exterior_void'),
      gauge('whole_entrance',[1600,-200,300],[2600,1000,2450],'clear'),
      gauge('touches_sill',[1600,-200,250],[2600,1000,2450],'blocked'),
      gauge('false_opening',[4650,-100,1300],[5100,800,1800],'blocked'),
      gauge('shallow_recess',[4650,-100,1300],[5100,300,1800],'clear'),
    ],
  };
}
function signedVolume6(obj){
  const vs=[],faces=[];
  for(const s of obj.toString('utf8').trim().split('\n')){
    if(s.startsWith('v '))vs.push(s.slice(2).split(' ').map(m=>BigInt(Math.round(Number(m)*1000))));
    if(s.startsWith('f '))faces.push(s.slice(2).split(' ').map(a=>Number(a)-1));
  }
  const dot=(a,b)=>a.reduce((r,x,i)=>r+x*b[i],0n);
  const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3]);
  const seen=new Map();
  let total=0n;
  for(const f of faces){
    assert.equal(f.length,4);assert.equal(new Set(f).size,4);
    for(let i=1;i<f.length-1;i++)total+=dot(vs[f[0]],cross(vs[f[i]],vs[f[i+1]]));
    for(let i=0;i<4;i++){
      const a=f[i],b=f[(i+1)%4],key=[Math.min(a,b),Math.max(a,b)].join(':');
      const list=seen.get(key)??[];list.push(a<b?1:-1);seen.set(key,list);
    }
  }
  for(const dirs of seen.values())assert.deepEqual(dirs.sort(),[-1,1]);
  return {total,verts:vs.length,quads:faces.length,edges:seen.size};
}
const rects=(svg,group)=>[...new RegExp('<g id="'+group+'"[^>]*>(.*?)</g>').exec(svg)[1].matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"\/>/g)].map(m=>m.slice(1).map(Number));
const area=r=>r.reduce((n,[x,y,w,h])=>n+BigInt(w)*BigInt(h),0n);
const analyticMm3=141_000_000_000n-58_000_000_000n-1_380_000_000n-3_355_000_000n-240_000_000n-238_000_000n;

test('fresh multilevel mass combines an authored gallery, portal and lightwell but conserves a sealed pocket and a blind front recess',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.equal(p.mass.volumeMm3,String(analyticMm3));assert.equal(p.mass.components,1);
  assert.equal(p.witnessVerdict,'agrees');assert.equal(p.witnesses.length,10);
  assert.deepEqual(p.voids,[{type:'enclosed_void',volumeMm3:'240000000',cells:1,boundsMm:{minMm:[800,700,3350],maxMm:[1400,1500,3850]}}]);
  assert.equal(p.witnesses.find(w=>w.id==='touches_sill').contactDimension,2);
  assert.equal(p.witnesses.find(w=>w.id==='false_opening').solidContactMm.minMm[1],350);
  assert.equal(p.witnesses.find(w=>w.id==='false_opening').contactDimension,3);
  assert.equal(U.check(spec,p.manifest,{witnesses}).state,'reproduced');
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
  const reordered={...spec,solids:[...spec.solids].reverse(),subtract:[...spec.subtract].reverse(),sections:[...spec.sections].reverse()};
  assert.deepEqual(U.plan(reordered).manifest,p.manifest);
});

test('native OBJ oriented boundary independently integrates exact signed material volume; native sided SVG sections measure different areas at the same topological plane',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  const m=signedVolume6(I.scenicVolumeAsset(p,'mesh'));
  assert.equal(m.total,6n*analyticMm3);assert.equal(m.verts,p.mass.vertices);
  assert.equal(m.quads,p.mass.quads);assert.equal(m.edges,p.mass.edges);
  for(const [id,expectedMass,expectedVoid] of [['low_roof',28_900_000n,0n],['high_roof',6_400_000n,0n],['sealed_cut',28_420_000n,480_000n]]){
    const svg=I.scenicVolumeAsset(p,id).toString('utf8');
    assert.equal(area(rects(svg,'solid')),expectedMass);
    assert.equal(area(rects(svg,'enclosed-void')),expectedVoid);
    assert.equal(p.sections.find(x=>x.id===id).solidAreaMm2,String(expectedMass));
  }
  const s=I.scenicVolumeAsset(p,'high_roof').toString('utf8'),cells=rects(s,'solid');
  const filled=(x,y)=>cells.some(([a,b,w,h])=>a<x&&x<a+w&&b<y&&y<b+h);
  assert.equal(filled(4550,5000-3400),false);
  assert.equal(filled(5700,5000-2850),true);
  assert.equal(filled(2100,5000-2850),false);
  assert.equal(digest(I.scenicVolumeAsset(p,'high_roof')),p.manifest.assets.find(a=>a.id==='high_roof').sha256);
});

test('a head-on recess cannot masquerade as an open portal, point/edge welds fail closure, real separate pieces remain valid',()=>{
  const {spec,witnesses}=brief();
  const proved=U.plan(spec,{witnesses});
  const altered=witnesses.map(w=>w.id==='false_opening'?{...w,expect:'clear'}:w);
  const r=U.check(spec,proved.manifest,{witnesses:altered});
  assert.equal(r.state,'blocked');assert.equal(r.reason,'witness_disagrees');
  assert.equal(r.witnesses.find(w=>!w.agrees).id,'false_opening');assert.equal(r.manifest,undefined);
  assert.throws(()=>U.page(r),/accepted original plan/);
  const a=box('a',[0,0,0],[1000,1000,1000]);
  const make=(min)=>U.plan({name:'two_sets',solids:[a,box('b',min,[2000,2000,2000])]});
  assert.equal(make([1000,1000,0]).reason,'non_manifold_edge');
  assert.deepEqual(make([1000,1000,1000]).pointMm,[1000,1000,1000]);
  assert.equal(make([1000,1000,1000]).reason,'non_manifold_vertex');
  assert.equal(make([1001,1000,1000]).mass.components,2);
  const invalid=U.plan({name:'erased',solids:[a],subtract:[box('cut',[-100,-100,-100],[1200,1200,1200])]});
  assert.equal(invalid.reason,'empty_solid');
  assert.equal(U.plan({name:'budget',solids:Array.from({length:26},(_,i)=>box('solid'+i,[i*4,i*4,i*4],[i*4+10,i*4+10,i*4+10]))}).state,'inconclusive');
});

test('negative coordinates and safe exact volume, live claims not present; replays reject changed source and altered asset digests',()=>{
  const huge=U.plan({name:'BigBox',solids:[box('a',[-1000000,-1000000,-1000000],[1000000,1000000,1000000])]});
  assert.equal(huge.mass.volumeMm3,'8000000000000000000');
  assert.equal(signedVolume6(I.scenicVolumeAsset(huge,'mesh')).total,48_000_000_000_000_000_000n);
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  const changed=structuredClone(spec);changed.subtract[4].maxMm[1]=500;
  assert.equal(U.check(changed,p.manifest).sourceMatches,false);
  assert.equal(U.check(changed,p.manifest,{witnesses}).reason,'witness_disagrees');
  const tampered=structuredClone(p.manifest);
  tampered.assets[0].sha256='0'.repeat(64);
  assert.deepEqual({reason:U.check(spec,tampered).reason,sourceMatches:U.check(spec,tampered).sourceMatches},{reason:'manifest_mismatch',sourceMatches:true});
  const chunks=[];let offset=0;
  while(offset!==null){
    const p0=U.page(p,{id:'mesh',offset,length:731});chunks.push(Buffer.from(p0.base64,'base64'));offset=p0.next;
  }
  assert.equal(digest(Buffer.concat(chunks)),p.manifest.assets[0].sha256);
  assert.throws(()=>U.page(p,{id:'mesh',offset:-1}),/invalid/);
});

test('real CLI refuses stale bytes, wrong assets and a recess advertised as a through opening',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'scenic-volume-cli-'));
  try{
    const b=brief(),path=join(dir,'brief.json'),dest=join(dir,'out');
    await writeFile(path,JSON.stringify(b));
    const r=JSON.parse((await exec(process.execPath,[cli,'plan',path,dest])).stdout);
    assert.equal(r.state,'exported');assert.equal(r.manifest.assets.length,5);
    assert.equal(digest(await readFile(join(dest,'mesh.obj'))),r.manifest.assets[0].sha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',path,dest])).stdout).artifactsChecked,5);
    await assert.rejects(exec(process.execPath,[cli,'plan',path,dest]),/already exists/);
    await writeFile(join(dest,'section-sealed_cut.svg'),'<svg/>');
    await assert.rejects(exec(process.execPath,[cli,'check',path,dest]),/asset bytes .*sealed_cut/);
    const wrong=brief();wrong.witnesses.find(w=>w.id==='false_opening').expect='clear';
    await writeFile(path,JSON.stringify(wrong));
    await assert.rejects(exec(process.execPath,[cli,'plan',path,join(dir,'blocked')]),e=>e.code===2&&JSON.parse(e.stdout).reason==='witness_disagrees');
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('native Blender import independently measures manifold material volume, true openings, roof steps, and the blind recess',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scenic-volume-blender-'));
  try{
    const b=brief(),path=join(dir,'brief.json'),out=join(dir,'out'),script=join(dir,'inspect.py');
    await writeFile(path,JSON.stringify(b));
    await exec(process.execPath,[cli,'plan',path,out]);
    await writeFile(script,[
      'import bpy,bmesh,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z")',
      'assert len(bpy.context.scene.objects)==1',
      'o=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(o.data);bm.transform(o.matrix_world)',
      'assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      'assert abs(bm.calc_volume(signed=True)-77.787)<0.00005, bm.calc_volume(signed=True)',
      'tree=BVHTree.FromBMesh(bm)',
      'rays=[((2.1,-.2,1.4),(0,1,0),4.7),((4.85,-.2,1.55),(0,1,0),.55),((4.5,3.5,7),(0,0,-1),6.75),((1.1,1.1,3.6),(0,0,1),.25),((1.6,3.2,7),(0,0,-1),2.8),((3.4,3.2,7),(0,0,-1),.8)]',
      'for origin,direction,exact in rays:',
      '    _,_,_,distance=tree.ray_cast(Vector(origin),Vector(direction),20)',
      '    assert abs(distance-exact)<0.00005,(origin,exact,distance)',
      'print("SCENIC_VOLUME_NATIVE",len(bm.verts),len(bm.faces),round(bm.calc_volume(signed=True),5),len(rays))',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',join(out,'mesh.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ checked independently');return;}throw e;}
    const native=/SCENIC_VOLUME_NATIVE (\d+) (\d+) ([0-9.]+) (\d+)/.exec(r.stdout);
    assert.ok(native,r.stdout);assert.deepEqual(native.slice(1,3).map(Number),[938,936]);
    assert.ok(Math.abs(Number(native[3])-77.787)<.00005);assert.equal(Number(native[4]),6);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, authors, pages and rejects forged evidence without addon requests',{timeout:300000},async()=>{
  const nonce='scenic-volume-offline-'+randomUUID(),{spec,witnesses}=brief();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api)assert.ok((await call('help',{goal:name})).content[0].text.includes(sig));
    const run='const s='+JSON.stringify(spec)+';const witnesses='+JSON.stringify(witnesses)+';const p=scenicVolume.plan(s,{witnesses});const manifest=p.manifest;const q=scenicVolume.page(p,{id:"high_roof",length:128});const ok=scenicVolume.check(s,manifest,{witnesses});const wrong=witnesses.map(w=>w.id==="false_opening"?{...w,expect:"clear"}:w);const no=scenicVolume.check(s,manifest,{witnesses:wrong}); return {state:p.state,mass:p.mass.volumeMm3,voids:p.voids.length,asset:q.format,page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const t=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{state:'authored',mass:'77787000000',voids:1,asset:'svg',page:128,check:'reproduced',refusal:'witness_disagrees',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});
      assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
