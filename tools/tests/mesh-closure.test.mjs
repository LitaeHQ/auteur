import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/mesh_closure.mjs';

const I=install({GtaError:Error}), U=I.globals.meshClosure;
const exec=promisify(execFile), digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-mesh-closure.mjs',import.meta.url));
const welds=[{keep:7,merge:[13]}];
function native({control=false,baffle=null,twist=false}={}){
  const ring=[[0,0],[3,0],[3,1],[1.2,1],[1.2,2],[0,2]];
  const lines=['# Fake authored display plinth, not acquired scenery','o Display','s off',
    ...ring.map(a=>'v '+a.join(' ')+' 0'),
    ...ring.map((a,i)=>'v '+a.join(' ')+' '+(twist&&i===4?1.5:1.4)),
    'v 0 0 1.4'];
  const n=6,uv=[];
  for(let i=0;i<30;i++)uv.push([(i+1)/37,(i*3%31+1)/36].map(x=>x.toFixed(7)));
  lines.push(...uv.map(p=>'vt '+p.join(' ')),'g Under','f '+Array.from({length:6},(_,i)=>(6-i)+'/'+(i+1)).join(' '));
  for(let i=0;i<6;i++){
    const j=(i+1)%n,q=[i+1,j+1,j+n+1,i===0?13:i+n+1];
    lines.push('g Wall'+i,'f '+q.map((v,k)=>v+'/'+(7+i*4+k)).join(' '));
  }
  if(control){
    lines.push('o Control','g KeepPort',
      'v 5 0 0','v 6 0 0','v 6 1 0','v 5 1 0','v 5 0 1','v 6 0 1','v 6 1 1','v 5 1 1',
      'f 17 16 15 14','f 14 15 19 18','f 15 16 20 19','f 16 17 21 20','f 17 14 18 21');
  }
  if(baffle){
    lines.push('o Baffle','g HiddenFlange','v 0.4 0.35 '+(baffle==='flat'?1.4:1.1),
      'v 0.85 0.35 '+(baffle==='flat'?1.4:1.7),'v 0.65 0.7 '+(baffle==='flat'?1.4:1.2));
    const k=control?22:14;lines.push('f '+k+' '+(k+1)+' '+(k+2));
  }
  return lines.join('\n')+'\n';
}
function brief(x={}){
  const obj=native(x),s=U.scan(obj,{welds});
  assert.equal(s.state,'scanned',JSON.stringify(s));
  const top=s.loops.find(l=>l.vertices.length===6);
  assert.ok(top);
  return {obj,options:{welds,caps:[{loop:top.sha256,group:'RoofPatch'}],keepOpen:s.loops.filter(l=>l!==top).map(l=>l.sha256),requireClosed:!x.control&&!x.baffle}};
}
function nativeFaces(obj){
  const verts=[],vt=[],faces=[];let object='Source',group='default';
  for(const s of obj.split(/\r?\n/)){
    const [k,...a]=s.split(/\s+/);
    if(k==='v')verts.push(a.map(Number));
    if(k==='vt')vt.push(a.map(Number));
    if(k==='g')group=a[0];
    if(k==='o')object=a[0];
    if(k==='f'){
      const c=a.map(r=>r.split('/').map(Number));
      faces.push({object,group,xyz:c.map(p=>verts[p[0]-1]),uv:c.map(p=>p[1]?vt[p[1]-1]:null),ids:c.map(p=>p[0])});
    }
  }
  return {verts,vt,faces};
}
function inside2(p,a,b,c){
  const xy=[a,b,c];
  const d=xy.map((e,i)=>{const f=xy[(i+1)%3];return (f[0]-e[0])*(p[1]-e[1])-(f[1]-e[1])*(p[0]-e[0]);});
  return d.every(z=>z>=-1e-10)||d.every(z=>z<=1e-10);
}

test('explicit coincident position weld preserves independent corner UVs; only the selected concave opening is capped',()=>{
  const {obj,options}=brief(),p=U.plan(obj,options);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.deepEqual(p.topology,{closed:true,loops:0,boundaryEdges:0,vertices:12,edges:21,faces:11});
  assert.equal(p.sourceFaces,7);assert.equal(p.addedFaces,4);assert.deepEqual(p.signedVolumeM3,{num:'147',den:'25'});
  assert.equal(p.original.coincidentPositionsWelded,1);assert.equal(p.original.uvRows,30);
  const a=nativeFaces(obj),b=nativeFaces(I.meshClosureObj(p).toString('utf8'));
  assert.equal(a.verts.length,13);assert.equal(b.verts.length,12);assert.deepEqual(a.vt,b.vt);
  const stable=f=>f.map(({object,group,xyz,uv})=>({object,group,xyz,uv}));
  assert.deepEqual(stable(a.faces),stable(b.faces.slice(0,7)));
  for(const obj of [a,b])assert.notDeepEqual(obj.faces[1].uv.at(-1),obj.faces[6].uv[2]);
  assert.equal(b.faces.filter(x=>x.group==='RoofPatch').length,4);
  const roof=b.faces.filter(x=>x.group==='RoofPatch');
  for(const [x,y,inside] of [[.5,1.8,true],[2.5,.4,true],[2.3,1.7,false]]){
    assert.equal(roof.some(f=>inside2([x,y],...f.xyz)),inside);
  }
  const capArea=roof.reduce((s,f)=>s+Math.abs((f.xyz[1][0]-f.xyz[0][0])*(f.xyz[2][1]-f.xyz[0][1])-(f.xyz[1][1]-f.xyz[0][1])*(f.xyz[2][0]-f.xyz[0][0]))/2,0);
  assert.ok(Math.abs(capArea-4.2)<1e-10);
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
});

test('protected unrelated circulation opening remains byte-pinned even while the selected roof changes',()=>{
  const {obj,options}=brief({control:true}),p=U.plan(obj,options);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.equal(p.topology.closed,false);assert.equal(p.signedVolumeM3,null);
  assert.deepEqual(p.keptOpen,options.keepOpen);
  const s=U.scan(I.meshClosureObj(p).toString('utf8'));
  assert.equal(s.topology.loops,1);assert.deepEqual(s.loops[0].pointsMetres,[['5','0','1'],['5','1','1'],['6','1','1'],['6','0','1']]);
  assert.equal(U.plan(obj,{...options,requireClosed:true}).reason,'still_open');
  const stale={...options,keepOpen:['0'.repeat(64)]};
  assert.equal(U.plan(obj,stale).reason,'unknown_loop_pin');
  const f=nativeFaces(obj),a=nativeFaces(I.meshClosureObj(p).toString('utf8'));
  assert.deepEqual(f.faces.filter(v=>v.object==='Control').map(v=>v.xyz),a.faces.filter(v=>v.object==='Control').map(v=>v.xyz));
});

test('reject a hidden flange crossing the pinned cap and a coplanar overlap; no accepted bytes leak',()=>{
  for(const kind of ['sloped','flat']){
    const {obj,options}=brief({baffle:kind}),p=U.plan(obj,options);
    assert.equal(p.state,'blocked',JSON.stringify(p));assert.equal(p.reason,'cap_intersects_source');
    assert.equal(p.face,8);assert.equal(p.kind,kind==='sloped'?'unapproved_cap_contact':'coplanar_overlap');
    assert.equal(p.manifest,undefined);assert.throws(()=>U.page(p),/accepted original/);
  }
});

test('oblique planar repairs preserve exact determinant-one volume and still refuse the transformed hidden flange',()=>{
  const affine=obj=>obj.split('\n').map(l=>{
    if(!l.startsWith('v '))return l;
    const [x,y,z]=l.slice(2).split(' ').map(Number),u=x+z/4;
    return 'v '+[u,y,z+u/2].map(n=>n.toFixed(9)).join(' ');
  }).join('\n');
  for(const hadFlange of [false,true]){
    const obj=affine(native({baffle:hadFlange?'sloped':null}));
    const s=U.scan(obj,{welds}),loop=s.loops.find(l=>l.vertices.length===6);
    assert.ok(loop.planar&&loop.cappableOutline);
    const p=U.plan(obj,{welds,caps:[{loop:loop.sha256,group:'Roof'}]});
    if(hadFlange)assert.equal(p.reason,'cap_intersects_source');
    else assert.deepEqual(p.signedVolumeM3,{num:'147',den:'25'});
  }
});

test('non-planar boundary, a one-nanometre near-weld, immutability and external directives are distinguished',()=>{
  const b=brief({twist:true});
  assert.equal(U.plan(b.obj,b.options).reason,'cap_not_planar');
  const a=brief(),n=a.obj.replace('v 0 0 1.4\nvt','v 0.000000001 0 1.4\nvt');
  assert.equal(U.scan(n,{welds}).reason,'weld_not_coincident');
  const p=U.plan(a.obj,a.options);
  const opts={...a.options,caps:[{...a.options.caps[0],group:'Under'}]};
  assert.equal(U.plan(a.obj,opts).reason,'cap_group_conflicts_with_source');
  const old=structuredClone(p.manifest);old.objSha256='a'.repeat(64);
  assert.equal(U.check(a.obj,a.options,old).reason,'manifest_mismatch');
  assert.equal(U.check(a.obj+'\n# source edited\n',a.options,p.manifest).sourceMatches,false);
  assert.throws(()=>U.scan(a.obj+'mtllib external.mtl\n'),/unsupported OBJ directive mtllib/);
});

test('native OBJ windows reproduce exact bytes and CLI checks only the retained author-approved artifacts',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mesh-closure-cli-'));
  try{
    const b=brief(),p=U.plan(b.obj,b.options),src=join(dir,'source.obj'),opts=join(dir,'options.json'),out=join(dir,'out');
    let offset=0;const bufs=[];
    while(offset!==null){
      const r=U.page(p,{offset,length:71});offset=r.next;bufs.push(Buffer.from(r.base64,'base64'));
    }
    assert.equal(digest(Buffer.concat(bufs)),p.manifest.objSha256);
    await writeFile(src,b.obj);await writeFile(opts,JSON.stringify(b.options));
    const s=JSON.parse((await exec(process.execPath,[cli,'scan',src,opts])).stdout);
    assert.equal(s.loops[0].sha256,b.options.caps[0].loop);
    const r=JSON.parse((await exec(process.execPath,[cli,'plan',src,opts,out])).stdout);
    assert.deepEqual(r.manifest,p.manifest);
    assert.equal(digest(await readFile(join(out,'repaired.obj'))),p.manifest.objSha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',src,opts,out])).stdout).artifactsChecked,1);
    await assert.rejects(exec(process.execPath,[cli,'plan',src,opts,out]),/already exists/);
    await writeFile(join(out,'repaired.obj'),'# no closed art\n');
    await assert.rejects(exec(process.execPath,[cli,'check',src,opts,out]),/OBJ bytes do not match exact replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('headless Blender independently verifies original corner UV values, native closure, actual concave notch and signed volume',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mesh-closure-blender-'));
  try{
    const b=brief(),src=join(dir,'source.obj'),opts=join(dir,'options.json'),out=join(dir,'out'),script=join(dir,'inspect.py'),reference=join(dir,'reference.json');
    await writeFile(src,b.obj);await writeFile(opts,JSON.stringify(b.options));
    await exec(process.execPath,[cli,'plan',src,opts,out]);
    await writeFile(reference,JSON.stringify(nativeFaces(b.obj).faces));
    await writeFile(script,[
      'import bpy,bmesh,json,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      'expected=json.load(open(sys.argv[-2]))',
      'def coord(p): return tuple(round(float(x),5) for x in p)',
      'wanted={tuple(sorted(coord(x) for x in f["xyz"])):{coord(p):uv for p,uv in zip(f["xyz"],f["uv"])} for f in expected}',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z",use_split_objects=False,use_split_groups=False)',
      'assert len(bpy.context.scene.objects)==1',
      'ob=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(ob.data);bm.transform(ob.matrix_world)',
      'assert len(bm.faces)==11 and len(bm.verts)==12',
      'assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      'vol=bm.calc_volume(signed=True);assert abs(vol-5.88)<.00001,vol',
      'uv=bm.loops.layers.uv.active; assert uv is not None',
      'preserved=0',
      'for face in bm.faces:',
      '    k=tuple(sorted(coord(v.co) for v in face.verts))',
      '    if k not in wanted: continue',
      '    for l in face.loops:',
      '        raw=wanted[k][coord(l.vert.co)]',
      '        assert (l[uv].uv-Vector(raw)).length<.000002,(l[uv].uv,raw)',
      '        preserved+=1',
      'assert preserved==30,preserved',
      'tree=BVHTree.FromBMesh(bm)',
      'def ray(a,d): return tree.ray_cast(Vector(a),Vector(d),10)[3]',
      'assert abs(ray((.5,1.75,2),(0,0,-1))-.6)<.000005',
      'assert abs(ray((2.5,.4,2),(0,0,-1))-.6)<.000005',
      'assert ray((2.3,1.7,2),(0,0,-1)) is None',
      'assert abs(ray((.6,.44,.5),(0,0,1))-.9)<.000005',
      'print("MESH_CLOSURE_NATIVE",len(bm.verts),len(bm.faces),preserved,round(vol,5))',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',reference,join(out,'repaired.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ UV and area independently checked');return;}throw e;}
    assert.match(r.stdout,/MESH_CLOSURE_NATIVE 12 11 30 5\.88/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, scans paired edges, closes approved hole, rejects hidden flange and replays asset with no addon requests',{timeout:300000},async()=>{
  const nonce='mesh-closure-offline-'+randomUUID(),{obj,options}=brief(),bad=brief({baffle:'sloped'});
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const t='+JSON.stringify(obj)+';const opts='+JSON.stringify(options)+';const n='+JSON.stringify(bad)+';const s=meshClosure.scan(t,{welds:opts.welds});const p=meshClosure.plan(t,opts);const q=meshClosure.page(p,{length:128});const ok=meshClosure.check(t,opts,p.manifest);const no=meshClosure.plan(n.obj,n.options);return {state:p.state,outline:s.loops[0].vertices.length,closed:p.topology.closed,uv:p.original.uvRows,page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{state:'authored',outline:6,closed:true,uv:30,page:128,check:'reproduced',refusal:'cap_intersects_source',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
