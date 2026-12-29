import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/fold_net.mjs';

const I=install({GtaError:Error}), U=I.globals.foldNet, exec=promisify(execFile);
const digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-fold-net.mjs',import.meta.url));
const rect=(id,a,b,c,d)=>({id,ringMm:[[a,b],[c,b],[c,d],[a,d]]});
const edge=(a,b,c,d)=>[[a,b],[c,d]];
const h=(parent,child,e,turns=[0,1,-1])=>({parent,child,edgeMm:e,turns});
const mate=(id,panel,from,other,to)=>({id,a:{panel,edgeMm:from},b:{panel:other,edgeMm:to}});
function brief(){
  return {name:'LanternShell',root:'board',originMm:[17000,-24000,3000],requireClosed:true,maxStates:500,
    panels:[rect('board',0,0,1200,800),rect('east',1200,0,1800,800),rect('west',-600,0,0,800),
      rect('north',0,800,1200,1400),rect('south',0,-600,1200,0),rect('lid',0,1400,1200,2200)],
    hinges:[h('board','east',edge(1200,0,1200,800)),h('board','west',edge(0,0,0,800)),
      h('board','north',edge(0,800,1200,800)),h('board','south',edge(0,0,1200,0)),h('north','lid',edge(0,1400,1200,1400))],
    closures:[
      mate('side_ne','east',edge(1200,800,1800,800),'north',edge(1200,800,1200,1400)),
      mate('side_se','east',edge(1200,0,1800,0),'south',edge(1200,-600,1200,0)),
      mate('side_nw','west',edge(-600,800,0,800),'north',edge(0,800,0,1400)),
      mate('side_sw','west',edge(-600,0,0,0),'south',edge(0,-600,0,0)),
      mate('lid_e','lid',edge(1200,1400,1200,2200),'east',edge(1800,0,1800,800)),
      mate('lid_w','lid',edge(0,1400,0,2200),'west',edge(-600,0,-600,800)),
      mate('lid_s','lid',edge(0,2200,1200,2200),'south',edge(0,-600,1200,-600))],
    marks:[{id:'inner_lid_mark',panel:'lid',fromMm:[600,1800],toMm:[17600,-23600,2400]}]};
}
function readObj(bytes){
  const vertices=[],uvs=[],groups=new Map();let current='';
  for(const s of bytes.toString().trim().split('\n')){
    if(s.startsWith('v '))vertices.push(s.slice(2).split(' ').map(m=>Math.round(Number(m)*1000)));
    if(s.startsWith('vt '))uvs.push(s.slice(3).split(' ').map(Number));
    if(s.startsWith('g '))current=s.slice(2);
    if(s.startsWith('f '))groups.set(current,s.slice(2).split(' ').map(v=>v.split('/').map(Number)));
  }
  const uses=new Map();let det6=0n;
  for(const f of groups.values()){
    const points=f.map(v=>vertices[v[0]-1].map(BigInt));
    for(let i=1;i<points.length-1;i++){
      const [a,b,c]=[points[0],points[i],points[i+1]];
      det6+=a.reduce((r,x,k)=>r+x*(b[(k+1)%3]*c[(k+2)%3]-b[(k+2)%3]*c[(k+1)%3]),0n);
    }
    for(let i=0;i<f.length;i++){
      const a=f[i][0],b=f[(i+1)%f.length][0],k=Math.min(a,b)+'/'+Math.max(a,b);
      const old=uses.get(k)??[];old.push(a<b?1:-1);uses.set(k,old);
    }
  }
  return {vertices,uvs,groups,uses,det6};
}

test('exact crease search folds an unfamiliar rectangular net into a closed shell with seven real edge closures',()=>{
  const b=brief(),p=U.plan(b);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.deepEqual(p.surface,{closed:true,manifoldEdges:true,unmatchedEdges:0,signedVolumeMm3:{num:'576000000',den:'1'}});
  assert.equal(p.closures.length,7);assert.equal(p.choices.length,5);assert.ok(p.search.attempts>4);
  assert.deepEqual(Object.fromEntries(p.choices.map(x=>[x.child,x.quarterTurn])),{east:1,north:-1,lid:-1,south:1,west:-1});
  assert.deepEqual(p.marks,[{id:'inner_lid_mark',panel:'lid',atMm:[17600,-23600,2400]}]);
  assert.equal(p.motions,null);assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
  assert.equal(U.check(b,p.manifest).state,'reproduced');
  const reordered=structuredClone(b);
  reordered.hinges.reverse();reordered.panels.reverse();reordered.closures.reverse();
  for(const p of reordered.panels){p.ringMm.push(p.ringMm.shift());p.ringMm.reverse();}
  assert.deepEqual(U.plan(reordered).manifest,p.manifest);
});

test('native OBJ keeps the same original UV chart per face, welded shell edges and exact integral; SVG is the same net',()=>{
  const b=brief(),p=U.plan(b),f=readObj(I.foldNetAsset(p,'flat')),s=readObj(I.foldNetAsset(p,'folded'));
  assert.equal(s.vertices.length,8);assert.equal(s.uses.size,12);assert.equal(s.groups.size,6);
  assert.equal(s.det6,6n*576_000_000n);
  for(const e of s.uses.values())assert.deepEqual(e.sort(),[-1,1]);
  assert.deepEqual(s.uvs,f.uvs);
  for(const [id,g] of s.groups)assert.deepEqual(g.map(v=>v[1]),f.groups.get(id).map(v=>v[1]));
  assert.ok(f.vertices.every(p=>p[2]===0));
  const svg=I.foldNetAsset(p,'diagram').toString('utf8');
  assert.match(svg,/viewBox="0 0 2400 2800"/);
  assert.equal([...svg.matchAll(/<polygon /g)].length,6);
  assert.equal([...svg.matchAll(/<line /g)].length,5+2*7);
  const a=U.panel(p,'lid');
  a.worldMm[0][0]=42;a.chartMm[0][0]=42;a.normal[2]=42;
  assert.ok(U.panel(p,'lid').worldMm.every(x=>x[2]===2400&&x[0]!==42));
  assert.ok(U.panel(p,'lid').chartMm.every(x=>x[0]!==42));
});

test('connecting every hinge does not authorize an overlapping face or a perpendicular interior crossing',()=>{
  const s={name:'trap',root:'floor',panels:[rect('floor',0,0,1000,1000),rect('north',0,1000,1000,2000),
    rect('lid',0,2000,1000,3500),rect('south',0,-1500,1000,0)],hinges:[
      h('floor','north',edge(0,1000,1000,1000),[-1]),h('north','lid',edge(0,2000,1000,2000),[-1]),h('floor','south',edge(0,0,1000,0),[1])]};
  const crossed=U.plan(s);
  assert.equal(crossed.reason,'no_valid_configuration');assert.equal(crossed.search.lastFailure.kind,'unapproved_crossing');
  assert.deepEqual(crossed.search.lastFailure.between,['lid','south']);
  assert.deepEqual(crossed.search.lastFailure.line,{axis:'x',fromMm:{num:'0',den:'1'},toMm:{num:'1000',den:'1'}});
  assert.deepEqual(crossed.search.lastFailure.planes,[{panel:'lid',axis:'z',atMm:-1000},{panel:'south',axis:'y',atMm:0}]);
  assert.throws(()=>U.page(crossed),/accepted original/);
  const angled=structuredClone(s);
  angled.panels.find(p=>p.id==='south').ringMm=[[0,0],[201,-1500],[743,-1500],[1000,0]];
  assert.deepEqual(U.plan(angled).search.lastFailure.line,{axis:'x',fromMm:{num:'134',den:'1'},toMm:{num:'2486',den:'3'}});
  const c={name:'overlap',root:'floor',panels:[rect('floor',0,0,1000,1000),rect('fold',0,1000,1000,2000)],
    hinges:[h('floor','fold',edge(0,1000,1000,1000),[2])]};
  assert.equal(U.plan(c).search.lastFailure.kind,'coplanar_overlap');
  c.panels[1].ringMm=c.panels[0].ringMm;
  assert.equal(U.plan(c).reason,'invalid_flat_net');
});

test('candidate budget is not impossibility; bad closure, unsupported closed claim and forged assets refuse',()=>{
  const b=brief(),p=U.plan(b);
  const q=U.plan({...b,maxStates:1});
  assert.equal(q.state,'inconclusive');assert.equal(q.reason,'candidate_budget');
  const wrong=structuredClone(b);
  wrong.panels.find(s=>s.id==='lid').ringMm[2][1]=2201;wrong.panels.find(s=>s.id==='lid').ringMm[3][1]=2201;
  for(const c of wrong.closures)for(const e of [c.a,c.b])if(e.panel==='lid')for(const point of e.edgeMm)if(point[1]===2200)point[1]=2201;
  const r=U.plan(wrong);
  assert.equal(r.state,'blocked');assert.equal(r.search.lastFailure.kind,'closure_miss');
  const book={name:'open',root:'base',panels:[rect('base',0,0,1000,800),rect('side',0,800,1000,1200)],hinges:[h('base','side',edge(0,800,1000,800),[1])]};
  const open=U.plan(book);
  assert.equal(open.surface.closed,false);assert.equal(open.surface.signedVolumeMm3,null);
  assert.equal(U.plan({...book,requireClosed:true}).search.lastFailure.kind,'not_closed_shell');
  const mf=structuredClone(p.manifest);mf.assets[2].sha256='a'.repeat(64);
  assert.equal(U.check(b,mf).reason,'manifest_mismatch');
  const lifted={...b,originMm:[17000,-24000,3100],marks:[]};
  assert.equal(U.check(lifted,p.manifest).sourceMatches,false);
});

test('page exact native objects independently; CLI refuses forged artwork and missing requested assets',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'fold-net-cli-'));
  try{
    const b=brief(),p=U.plan(b),path=join(dir,'brief.json'),out=join(dir,'out');
    for(const id of ['flat','folded','diagram']){
      let offset=0;const bufs=[];
      while(offset!==null){
        const s=U.page(p,{asset:id,offset,length:71});offset=s.next;bufs.push(Buffer.from(s.base64,'base64'));
      }
      assert.equal(digest(Buffer.concat(bufs)),p.manifest.assets.find(a=>a.id===id).sha256);
    }
    await writeFile(path,JSON.stringify(b));
    const r=JSON.parse((await exec(process.execPath,[cli,'plan',path,out])).stdout);
    assert.deepEqual(r.manifest,p.manifest);
    assert.equal(digest(await readFile(join(out,'folded.obj'))),p.manifest.assets[1].sha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',path,out])).stdout).assetsChecked,3);
    await assert.rejects(exec(process.execPath,[cli,'plan',path,out]),/already exists/);
    await writeFile(join(out,'diagram.svg'),'<svg/>');
    await assert.rejects(exec(process.execPath,[cli,'check',path,out]),/artifact bytes do not match exact replay: diagram/);
    await rm(join(out,'flat.obj'));
    await assert.rejects(exec(process.execPath,[cli,'check',path,out]),/unexpected or missing/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('headless Blender independently imports flat and folded meshes with unchanged UV area, welded closed edges and exact volume',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fold-net-blender-'));
  try{
    const b=brief(),path=join(dir,'brief.json'),out=join(dir,'out'),script=join(dir,'inspect.py');
    await writeFile(path,JSON.stringify(b));await exec(process.execPath,[cli,'plan',path,out]);
    await writeFile(script,[
      'import bpy,bmesh,sys',
      'def inspect(path,folded):',
      '    bpy.ops.wm.read_factory_settings(use_empty=True)',
      '    bpy.ops.wm.obj_import(filepath=path,forward_axis="Y",up_axis="Z",use_split_objects=False,use_split_groups=False)',
      '    assert len(bpy.context.scene.objects)==1',
      '    ob=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(ob.data);bm.transform(ob.matrix_world)',
      '    assert len(bm.faces)==6',
      '    uv=bm.loops.layers.uv.active; assert uv is not None',
      '    def area(f):',
      '        pts=[l[uv].uv for l in f.loops]',
      '        return abs(sum(p.x*pts[(i+1)%len(pts)].y-p.y*pts[(i+1)%len(pts)].x for i,p in enumerate(pts)))/2',
      '    areaUV=sum(area(f) for f in bm.faces)',
      '    assert abs(areaUV-4320000/6720000)<.000003,areaUV',
      '    if folded:',
      '        assert len(bm.verts)==8 and len(bm.edges)==12',
      '        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      '        vol=bm.calc_volume(signed=True);assert abs(vol-.576)<.00001,vol',
      '        coords=[[v.co[k] for v in bm.verts] for k in range(3)]',
      '        limits=[(17,18.2),(-24,-23.2),(2.4,3.0)]',
      '        assert all(abs(min(a)-lo)<.00001 and abs(max(a)-hi)<.00001 for a,(lo,hi) in zip(coords,limits)),coords',
      '    else: assert len(bm.verts)==14 and all(abs(v.co.z)<.00001 for v in bm.verts)',
      '    print("FOLD_NET_NATIVE",folded,len(bm.verts),len(bm.faces),round(areaUV,6))',
      'inspect(sys.argv[-2],False)',
      'inspect(sys.argv[-1],True)',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',join(out,'flat.obj'),join(out,'folded.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ UV and volume separately checked');return;}throw e;}
    assert.match(r.stdout,/FOLD_NET_NATIVE False 14 6 0\.642857/);
    assert.match(r.stdout,/FOLD_NET_NATIVE True 8 6 0\.642857/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, solves, reads, exports and refuses incomplete advertised shell without addon requests',{timeout:300000},async()=>{
  const nonce='fold-net-offline-'+randomUUID(),s=brief();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const s='+JSON.stringify(s)+';const p=foldNet.plan(s);const v=foldNet.panel(p,"lid");const q=foldNet.page(p,{asset:"diagram",length:128});const ok=foldNet.check(s,p.manifest);const no=foldNet.plan({...s,maxStates:1});return {state:p.state,closed:p.surface.closed,vol:p.surface.signedVolumeMm3.num,lid:v.worldMm[0][2],page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const t=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{state:'authored',closed:true,vol:'576000000',lid:2400,page:128,check:'reproduced',refusal:'candidate_budget',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
