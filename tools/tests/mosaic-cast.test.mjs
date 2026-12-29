import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/mosaic_cast.mjs';

const I=install({GtaError:Error}), U=I.globals.mosaicCast;
const exec=promisify(execFile), digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-mosaic-cast.mjs',import.meta.url));
const scalar=a=>Number(a.num)/Number(a.den);
const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<tol,[a,b,tol]);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
function simple(){
  return {name:'StairGem',stock:{minMm:[-1000,-1000,-1000],maxMm:[1000,1000,1000]},gapPpm:100000,
    sites:[{id:'left',atMm:[-500,-500,-500]},{id:'right',atMm:[500,500,500]}]};
}
function brief(){
  const spec={name:'RibbonGem',stock:{minMm:[-1800,-1400,-1200],maxMm:[1800,1400,1200],bevels:[
    {id:'bevelTop',normal:[1,1,1],limitMm:3600},{id:'restBack',normal:[-2,1,-1],limitMm:4900}]},gapPpm:35000,
    sites:[{id:'amber',atMm:[-1100,-700,-510],weightMm2:10000},{id:'jade',atMm:[960,-670,-600],weightMm2:120000},
      {id:'indigo',atMm:[-720,820,-550],weightMm2:-56000},{id:'pearl',atMm:[300,450,735],weightMm2:93000},
      {id:'ruby',atMm:[-1080,110,610],weightMm2:-2000}]};
  return {spec,witnesses:[{a:'jade',b:'pearl',expect:'shared_face',minAreaMm2:100000},{a:'amber',b:'ruby',expect:'shared_face',minAreaMm2:100000}]};
}
const analyticStock=3600*2800*2400-800**3/6-650*1300**2/6;
function inspect(bytes){
  const vertices=[],o=new Map();
  let active;
  for(const s of bytes.toString().trim().split('\n')){
    if(s.startsWith('o ')){active={pts:[],faces:[]};o.set(s.slice(2),active);}
    if(s.startsWith('v ')){const v=s.slice(2).split(' ').map(m=>Number(m)*1000);vertices.push(v);active.pts.push(v);}
    if(s.startsWith('f '))active.faces.push(s.slice(2).split(' ').map(Number));
  }
  for(const a of o.values()){
    const edges=new Map();let total=0;
    for(const f of a.faces){
      for(let i=1;i<f.length-1;i++){
        const [u,v,w]=[f[0],f[i],f[i+1]].map(i=>vertices[i-1]);
        total+=u.reduce((r,x,k)=>r+x*(v[(k+1)%3]*w[(k+2)%3]-v[(k+2)%3]*w[(k+1)%3]),0);
      }
      for(let i=0;i<f.length;i++){
        const x=f[i],y=f[(i+1)%f.length],k=Math.min(x,y)+':'+Math.max(x,y);
        const t=edges.get(k)??[];t.push(x<y?1:-1);edges.set(k,t);
      }
    }
    for(const e of edges.values())assert.deepEqual(e.sort(),[-1,1]);
    a.vol=total/6;
  }
  return o;
}

test('analytical diagonal split preserves cubic stock and proves its hexagonal paired seam and exact setback',()=>{
  const s=simple(),p=U.plan(s,{witnesses:[{a:'left',b:'right',expect:'shared_face',minAreaMm2:5000000}]});
  assert.equal(p.state,'authored');
  assert.equal(p.witnessVerdict,'agrees');assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
  assert.deepEqual(p.volumes.stockMm3,{num:'8000000000',den:'1'});
  assert.deepEqual(p.volumes.fitMm3,p.volumes.stockMm3);
  assert.deepEqual(p.pieces.map(x=>x.fit.volumeMm3.num),['4000000000','4000000000']);
  const cdf=k=>(k**3-3*(k-1)**3)/6;
  const removed=(cdf((3000+150)/2000)-cdf((3000-150)/2000))*8e9;
  near(scalar(p.volumes.removedMm3),removed,.0001);
  const a=U.seam(p,['right','left']);
  assert.deepEqual(a.between,['left','right']);assert.equal(a.polygonMm.length,6);
  assert.equal(a.areaSquaredMm4.num,'27000000000000');assert.equal(a.gapSquaredMm2.num,'30000');
  for(const v of a.polygonMm)assert.equal(v.xyzNumerators.map(Number).reduce((a,b)=>a+b),0);
  assert.deepEqual(a.objGapSquaredMm2,a.gapSquaredMm2);
});

test('native five-piece 3D assembly fits two independent bevels and every actual reveal gap agrees with nominal stock partition',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.equal(p.pieces.length,5);assert.equal(p.seams.length,10);
  near(scalar(p.volumes.stockMm3),analyticStock,.0001);
  assert.deepEqual(p.volumes.stockMm3,p.volumes.fitMm3);
  const fit=inspect(I.mosaicCastObj(p,'fit')),rev=inspect(I.mosaicCastObj(p,'reveal'));
  assert.equal(fit.size,5);assert.equal(rev.size,5);
  near([...fit.values()].reduce((s,x)=>s+x.vol,0),analyticStock,.01);
  near([...rev.values()].reduce((s,x)=>s+x.vol,0),scalar(p.volumes.revealMm3),.01);
  for(const seam of p.seams){
    const [a,b]=seam.between.map(id=>spec.sites.find(s=>s.id===id));
    const dx=minus(b.atMm,a.atMm),len=Math.hypot(...dx),weights=(b.atMm.map(x=>x*x).reduce((a,b)=>a+b)-a.atMm.map(x=>x*x).reduce((a,b)=>a+b)+a.weightMm2-b.weightMm2)/2;
    const support=x=>dot(dx,x);
    const f0=Math.max(...fit.get(a.id).pts.map(support)), f1=Math.min(...fit.get(b.id).pts.map(support));
    near(f0,weights,.01);near(f1,weights,.01);
    const g0=Math.max(...rev.get(a.id).pts.map(support)),g1=Math.min(...rev.get(b.id).pts.map(support));
    near((g1-g0)/len,spec.gapPpm/1e6*len,.00000002);
    near((g1-g0)/len,Math.sqrt(scalar(seam.objGapSquaredMm2)),.00000002);
  }
  const normalized=structuredClone(spec);
  normalized.sites.reverse();normalized.stock.bevels.reverse();normalized.stock.bevels[0].normal=normalized.stock.bevels[0].normal.map(x=>x*2);normalized.stock.bevels[0].limitMm*=2;
  assert.deepEqual(U.plan(normalized,{witnesses:witnesses.toReversed()}).manifest,p.manifest);
});

test('24 independently varied weighted 3D partitions conserve their actual native mesh stock volume and separate all pieces',()=>{
  let state=1047;const rand=n=>{state=(state*1664525+1013904223)>>>0;return state%n;};
  for(let i=0;i<24;i++){
    const bevels=i%2?[{id:'oneCorner',normal:[1,1,1],limitMm:2320}]:[];
    const spec={name:'cell'+i,stock:{minMm:[-1000,-1000,-1000],maxMm:[1000,1000,1000],bevels},sites:
      Array.from({length:6},(_,k)=>({id:'piece'+k,atMm:[1,2,4].map(d=>(k&d?1:-1)*(470+rand(100))),weightMm2:rand(160001)-80000}))};
    const p=U.plan(spec);
    assert.equal(p.state,'authored',JSON.stringify({i,p}));
    const b=inspect(I.mosaicCastObj(p,'fit'));
    assert.equal(b.size,6);
    near([...b.values()].reduce((s,v)=>s+v.vol,0),8e9-(bevels.length?680**3/6:0),.02);
  }
});

test('diagonal touching does not create a matched seam and extreme weights cannot erase an assigned piece silently',()=>{
  const joints={name:'diagonal',stock:{minMm:[-1000,-1000,-500],maxMm:[1000,1000,500]},
    sites:[{id:'sw',atMm:[-400,-400,0]},{id:'se',atMm:[400,-400,0]},{id:'nw',atMm:[-400,400,0]},{id:'ne',atMm:[400,400,0]}]};
  const a=U.plan(joints,{witnesses:[{a:'ne',b:'sw',expect:'not_neighbors'}]});
  assert.equal(a.state,'authored');assert.equal(a.seams.length,4);assert.equal(U.seam(a,['ne','sw']).state,'not_neighbors');
  const blockage=U.check(joints,a.manifest,{witnesses:[{a:'ne',b:'sw',expect:'shared_face'}]});
  assert.equal(blockage.reason,'witness_disagrees');assert.equal(blockage.manifest,undefined);
  assert.throws(()=>U.page(blockage),/accepted original/);
  const s=simple();s.sites[0].weightMm2=3e10;
  const vanished=U.plan(s);
  assert.equal(vanished.reason,'empty_piece');assert.equal(vanished.piece,'right');assert.equal(vanished.stage,'fit');
  const r=simple();r.minPieceMl=4_100_000;
  assert.equal(U.plan(r).reason,'minimum_piece_volume');
  const m=U.plan(simple());
  assert.equal(U.check(simple(),m.manifest,{witnesses:[{a:'left',b:'right',expect:'shared_face',minAreaMm2:5_300_000}]}).reason,'witness_disagrees');
});

test('native OBJ windows replay exact bytes; changed native artwork or source cannot reuse pin',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  for(const id of ['fit','reveal']){
    let offset=0;const chunks=[];
    while(offset!==null){
      const a=U.page(p,{asset:id,offset,length:128});chunks.push(Buffer.from(a.base64,'base64'));offset=a.next;
    }
    assert.equal(digest(Buffer.concat(chunks)),p.manifest.assets.find(a=>a.id===id).sha256);
  }
  const forged=structuredClone(p.manifest);forged.assets[1].sha256='0'.repeat(64);
  assert.equal(U.check(spec,forged).reason,'manifest_mismatch');
  const changed=structuredClone(spec);changed.sites[0].weightMm2=9500;
  assert.equal(U.check(changed,p.manifest).sourceMatches,false);
});

test('real CLI authors separate fitted and reveal native assets and refuses a substituted object file',async()=>{
  const d=await mkdtemp(join(tmpdir(),'mosaic-cast-cli-'));
  try{
    const b=brief(),path=join(d,'brief.json'),dest=join(d,'out');
    await writeFile(path,JSON.stringify(b));
    const r=JSON.parse((await exec(process.execPath,[cli,'plan',path,dest])).stdout);
    assert.equal(r.state,'exported');assert.equal(r.manifest.assets.length,2);
    for(const a of r.manifest.assets)assert.equal(digest(await readFile(join(dest,a.id+'.obj'))),a.sha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',path,dest])).stdout).assetsChecked,2);
    await assert.rejects(exec(process.execPath,[cli,'plan',path,dest]),/already exists/);
    await writeFile(join(dest,'reveal.obj'),'# no editable pieces\n');
    await assert.rejects(exec(process.execPath,[cli,'check',path,dest]),/OBJ bytes do not match exact replay: reveal/);
  }finally{await rm(d,{recursive:true,force:true});}
});

test('headless Blender independently verifies actual native pieces, beveled stock, per-point assignment, and the visible reveal',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mosaic-cast-blender-'));
  try{
    const b=brief(),path=join(dir,'brief.json'),out=join(dir,'out'),script=join(dir,'inspect.py');
    await writeFile(path,JSON.stringify(b));await exec(process.execPath,[cli,'plan',path,out]);
    await writeFile(script,[
      'import bpy,bmesh,json,random,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      'spec=json.load(open(sys.argv[-3]))["spec"]',
      'sites={a["id"]:a for a in spec["sites"]}',
      'gap=spec["gapPpm"]/1e6',
      'def dot(a,b): return sum(u*v for u,v in zip(a,b))',
      'def delta(a,b):return [u-v for u,v in zip(a,b)]',
      'def dist2(a,b):return dot(delta(a,b),delta(a,b))',
      'def read(path):',
      '    bpy.ops.wm.read_factory_settings(use_empty=True)',
      '    bpy.ops.wm.obj_import(filepath=path,forward_axis="Y",up_axis="Z",use_split_objects=True)',
      '    assert set(o.name for o in bpy.context.scene.objects)==set(sites)',
      '    data={}',
      '    for o in bpy.context.scene.objects:',
      '        bm=bmesh.new();bm.from_mesh(o.data);bm.transform(o.matrix_world);bm.normal_update()',
      '        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      '        v=bm.calc_volume(signed=True);assert v>0',
      '        data[o.name]=(BVHTree.FromBMesh(bm),v)',
      '    return data',
      'def inside(tree,p,d):',
      '    _,normal,_,_=tree.ray_cast(Vector([x/1000 for x in p]),d,30)',
      '    return normal is not None and normal.dot(d)>0',
      'rng=random.Random(437); tests=[tuple(rng.uniform(a,b) for a,b in zip(spec["stock"]["minMm"],spec["stock"]["maxMm"])) for i in range(600)]',
      'off=Vector((.417,.811,.432)).normalized()',
      'for mode,path in enumerate(sys.argv[-2:]):',
      '    d=read(path); net=sum(v[1] for v in d.values())',
      '    if mode==0: assert abs(net-'+(analyticStock/1e9)+')<0.00002,net',
      '    else: assert 22<net<23,net',
      '    count=0; seen=set()',
      '    for p in tests:',
      '        shell=all(dot(v["normal"],p)<v["limitMm"] for v in spec["stock"]["bevels"])',
      '        score={k:dist2(p,v["atMm"])-v["weightMm2"] for k,v in sites.items()}',
      '        for k,v in sites.items():',
      '            goal=shell and all(score[k]+(gap*dist2(v["atMm"],w["atMm"]) if mode else 0)<score[j] for j,w in sites.items() if k!=j)',
      '            measured=inside(d[k][0],p,off)',
      '            assert measured==goal,(mode,k,p,score,measured,goal)',
      '            count+=1',
      '            if measured: seen.add(k)',
      '    assert set(sites)==seen',
      '    print("MOSAIC_NATIVE",mode,len(d),count,round(net,7))',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',path,join(out,'fit.obj'),join(out,'reveal.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ geometry is separately decoded and checked');return;}throw e;}
    assert.match(r.stdout,/MOSAIC_NATIVE 0 5 3000/);assert.match(r.stdout,/MOSAIC_NATIVE 1 5 3000/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, authors, refuses inadequate seam and replays real OBJ receipt with zero addon requests',{timeout:300000},async()=>{
  const nonce='mosaic-cast-offline-'+randomUUID(),{spec,witnesses}=brief();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const s='+JSON.stringify(spec)+';const witnesses='+JSON.stringify(witnesses)+';const p=mosaicCast.plan(s,{witnesses});const manifest=p.manifest;const q=mosaicCast.page(p,{asset:"reveal",length:128});const x=mosaicCast.seam(p,["jade","pearl"]);const ok=mosaicCast.check(s,manifest,{witnesses});const wrong=[{a:"jade",b:"pearl",expect:"not_neighbors"}];const no=mosaicCast.check(s,manifest,{witnesses:wrong});return {state:p.state,pieces:p.pieces.length,seams:p.seams.length,polygon:x.polygonMm.length>2,page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{state:'authored',pieces:5,seams:10,polygon:true,page:128,check:'reproduced',refusal:'witness_disagrees',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
