import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/spline_ribbon.mjs';

const I=install({GtaError:Error}), U=I.globals.splineRibbon, exec=promisify(execFile);
const digest=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-spline-ribbon.mjs',import.meta.url));
const norm=a=>Math.hypot(...a),minus=(a,b)=>a.map((x,k)=>x-b[k]),dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const near=(a,b,t)=>assert.ok(Math.abs(a-b)<t,[a,b,t]);
const boxDistance=(p,b)=>Math.hypot(...p.map((x,i)=>Math.max(b.min[i]-x,x-b.max[i],0)));
const cubic=(s,t)=>s.controls[0].map((x,i)=>x*(1-t)**3+3*s.controls[1][i]*t*(1-t)**2+3*s.controls[2][i]*t*t*(1-t)+s.controls[3][i]*t**3);
function brief(){
  return {name:'AtriumRibbon',profile:[[-.18,-.045],[.18,-.045],[.18,.045],[-.18,.045]],up:[0,0,1],
    segments:[{id:'east_arc',controls:[[0,0,1],[.7,0,1],[1.2,.3,1.3],[1.7,.7,1.5]],roll:[0,38]},
      {id:'rising_turn',controls:[[1.7,.7,1.5],[2.2,1.1,1.7],[2.7,1.7,1.5],[3.1,2.1,1.3]],roll:[38,83]}],
    keepOut:[{id:'floor',min:[-.1,-.5,.1],max:[3.5,2.5,.65],clearanceM:.04},
      {id:'column',min:[1.2,.95,.9],max:[1.5,1.1,2.2],clearanceM:.06}]};
}
function native(obj){
  const vertices=[],uv=[],faces=[],seen=new Map();
  for(const s of obj.toString().trim().split('\n')){
    if(s.startsWith('v '))vertices.push(s.slice(2).split(' ').map(Number));
    if(s.startsWith('vt '))uv.push(s.slice(3).split(' ').map(Number));
    if(s.startsWith('f '))faces.push(s.slice(2).split(' ').map(a=>a.split('/').map(n=>Number(n)-1)));
  }
  let vol6=0;
  for(const f of faces){
    const [a,b,c]=f.map(q=>vertices[q[0]]);
    vol6+=a.reduce((r,x,k)=>r+x*(b[(k+1)%3]*c[(k+2)%3]-b[(k+2)%3]*c[(k+1)%3]),0);
    for(let i=0;i<3;i++){
      const a=f[i][0],b=f[(i+1)%3][0],k=Math.min(a,b)+'/'+Math.max(a,b);
      const old=seen.get(k)??[];old.push(a<b?1:-1);seen.set(k,old);
    }
  }
  for(const e of seen.values())assert.deepEqual(e.sort(),[-1,1]);
  return {vertices,uv,faces,edges:seen.size,volume:vol6/6};
}

test('spatial curved and rolled scenic solid keeps both independently reserved 3D zones clear throughout the guide',()=>{
  const s=brief(),p=U.plan(s);
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.equal(p.rings,47);assert.equal(p.mesh.vertices,188);assert.equal(p.mesh.triangles,372);
  assert.ok(p.maxChordErrorM<=.001);assert.ok(p.keepOut.every(x=>x.lowerMarginM>0.07));
  let L=0,samples=0;
  const actualMin=new Map(s.keepOut.map(q=>[q.id,Infinity]));
  for(const seg of s.segments){
    let last=null;
    for(let i=0;i<=4096;i++){
      const p0=cubic(seg,i/4096);
      if(last)L+=norm(minus(p0,last));last=p0;
      for(const q of s.keepOut)actualMin.set(q.id,Math.min(actualMin.get(q.id),boxDistance(p0,q)-q.clearanceM-p.profileRadiusM));
      samples++;
    }
  }
  assert.equal(samples,8194);
  assert.ok(L>=p.lengthBoundsM[0]&&L<=p.lengthBoundsM[1]);
  for(const b of p.keepOut)assert.ok(b.lowerMarginM<=actualMin.get(b.id));
  const trace=JSON.parse(I.splineRibbonAsset(p,'trace'));
  for(const r of trace.rings){
    const seg=s.segments.find(x=>x.id===r.segment);
    assert.ok(norm(minus(cubic(seg,r.t),r.centerM))<1e-10);
    for(const [a,b] of [[r.uAxis,r.vAxis],[r.uAxis,r.tangent],[r.vAxis,r.tangent]])near(dot(a,b),0,1e-10);
  }
  assert.equal(trace.rings.at(-1).rollDeg,83);
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
  assert.equal(U.check(s,p.manifest).state,'reproduced');
});

test('native OBJ separately preserves welded perimeter, corner UV split, and triangle-sampled box margin',()=>{
  const s=brief(),p=U.plan(s),o=native(I.splineRibbonAsset(p,'obj'));
  assert.equal(o.vertices.length,p.mesh.vertices);assert.equal(o.edges,p.mesh.edges);
  near(o.volume,p.mesh.signedVolumeM3,1e-10);
  let samples=0;
  for(const f of o.faces){
    const [a,b,c]=f.map(v=>o.vertices[v[0]]);
    for(let i=0;i<=3;i++)for(let j=0;j<=3-i;j++){
      const q=a.map((x,k)=>(x*(3-i-j)+b[k]*i+c[k]*j)/3);
      for(const x of s.keepOut)assert.ok(boxDistance(q,x)>x.clearanceM+.06);
      samples++;
    }
  }
  assert.equal(samples,3720);
  const a=o.faces.flat().filter(c=>c[0]===12).map(c=>o.uv[c[1]][0]);
  assert.ok(a.includes(0)&&a.includes(1),'native wrap seam must preserve two UV corners of one vertex');
  const r=U.ring(p,12);r.centerM[0]=77;r.uAxis[0]=77;
  assert.notEqual(U.ring(p,12).centerM[0],77);assert.notEqual(U.ring(p,12).uAxis[0],77);
});

test('guide endpoints can both look clear while an interior reservation is genuinely violated',()=>{
  const s=brief(),m=cubic(s.segments[0],.5);
  const box={id:'hidden_middle',min:m.map(x=>x-.01),max:m.map(x=>x+.01),clearanceM:.02};
  assert.ok(s.segments.every(s=>[s.controls[0],s.controls[3]].every(p=>boxDistance(p,box)>.2)));
  s.keepOut.push(box);
  const q=U.plan(s);
  assert.equal(q.state,'blocked');assert.equal(q.reason,'guide_enters_reserved_region');
  assert.equal(q.segment,'east_arc');assert.equal(q.box,'hidden_middle');assert.equal(q.t,.5);
  assert.equal(q.manifest,undefined);assert.throws(()=>U.page(q),/accepted original/);
  const narrow={name:'CannotCertify',profile:[[-.2,-.04],[.2,-.04],[.2,.04],[-.2,.04]],segments:[
    {id:'straight',controls:[[0,0,1],[.35,0,1],[.65,0,1],[1,0,1]]}],
    keepOut:[{id:'upper',min:[.45,-.04,1.14],max:[.6,.04,1.16],clearanceM:.02}]};
  const uncertain=U.plan(narrow);
  assert.equal(uncertain.state,'inconclusive');assert.equal(uncertain.reason,'clearance_envelope_unproven');
});

test('exact native triangles refuse a 3D swept self-crossing separately from tangent, ring and audit limits',()=>{
  const c=x=>Math.abs(x)<1e-10?0:x;
  const f=t=>[c(Math.sin(t)),c(Math.sin(t*2)/2),.2];
  const d=t=>[c(Math.cos(t)),c(Math.cos(t*2)),0];
  const controls=Array.from({length:3},(_,i)=>{
    const a=i*Math.PI/2,b=(i+1)*Math.PI/2,l=(b-a)/3,v=f(a),w=f(b);
    return {id:'turn_'+i,controls:[v,v.map((x,k)=>x+d(a)[k]*l),w.map((x,k)=>x-d(b)[k]*l),w]};
  });
  const a=U.plan({name:'Crossed',profile:[[-.06,-.035],[.06,-.035],[.06,.035],[-.06,.035]],segments:controls,maxRings:200});
  assert.equal(a.state,'blocked',JSON.stringify(a));assert.equal(a.reason,'native_self_intersection');assert.equal(a.triangles.length,2);
  assert.equal(a.guideSpans.length,2);assert.notEqual(a.guideSpans[0][0].segment,a.guideSpans[1][0].segment);
  const s=brief(),k=structuredClone(s);k.segments[1].controls[1][2]+=.05;
  assert.equal(U.plan(k).reason,'guide_join_not_continuous');
  assert.equal(U.plan({...s,maxRings:4}).reason,'ring_budget');
  assert.equal(U.plan({...s,maxPairChecks:32}).reason,'native_intersection_budget');
});

test('real CLI writes native sweep and trace without overwrite, distinguishes changes to either retained digest',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'spline-ribbon-cli-'));
  try{
    const s=brief(),p=U.plan(s),input=join(dir,'brief.json'),out=join(dir,'out');
    let offset=0;const bufs=[];
    while(offset!==null){
      const a=U.page(p,{offset,length:113});offset=a.next;bufs.push(Buffer.from(a.base64,'base64'));
    }
    assert.equal(digest(Buffer.concat(bufs)),p.manifest.objSha256);
    await writeFile(input,JSON.stringify(s));await exec(process.execPath,[cli,'plan',input,out]);
    assert.equal(digest(await readFile(join(out,'ribbon.obj'))),p.manifest.objSha256);
    assert.equal(digest(await readFile(join(out,'trace.json'))),p.manifest.traceSha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',input,out])).stdout).assetsChecked,2);
    await assert.rejects(exec(process.execPath,[cli,'plan',input,out]),/already exists/);
    await writeFile(join(out,'trace.json'),'{}');
    await assert.rejects(exec(process.execPath,[cli,'check',input,out]),/artifact bytes do not match exact replay: trace.json/);
    const forged={...p.manifest,objSha256:'0'.repeat(64)};
    assert.equal(U.check(s,forged).reason,'manifest_mismatch');
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('headless Blender independently inspects a genuinely warped native thick ribbon and 28 measured transverse dimensions',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'spline-ribbon-blender-'));
  try{
    const s=brief(),p=U.plan(s),path=join(dir,'brief.json'),out=join(dir,'out'),script=join(dir,'inspect.py');
    await writeFile(path,JSON.stringify(s));await exec(process.execPath,[cli,'plan',path,out]);
    await writeFile(script,[
      'import bpy,bmesh,json,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      't=json.load(open(sys.argv[-2])); bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z")',
      'assert len(bpy.context.scene.objects)==1',
      'o=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(o.data);bm.transform(o.matrix_world)',
      'assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      'assert bm.loops.layers.uv.active is not None',
      'assert abs(bm.calc_volume(signed=True)-'+p.mesh.signedVolumeM3+')<.000003,bm.calc_volume(signed=True)',
      'tree=BVHTree.FromBMesh(bm);total=0',
      'for i in [3,9,16,24,31,37,43]:',
      '    r=t["rings"][i]',
      '    for axis,span in [("uAxis",.18),("vAxis",.045)]:',
      '        for sg in (-1,1):',
      '            _,_,_,distance=tree.ray_cast(Vector(r["centerM"]),sg*Vector(r[axis]),1)',
      '            assert abs(distance-span)<.000003,(i,axis,span,distance)',
      '            total+=1',
      'print("SPLINE_NATIVE",len(bm.verts),len(bm.faces),round(bm.calc_volume(signed=True),7),total)',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',join(out,'trace.json'),join(out,'ribbon.obj')],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.skip('Blender not installed; raw OBJ dimensions and UVs independently checked');return;}throw e;}
    assert.match(r.stdout,/SPLINE_NATIVE 188 372 0\.1256251 28/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('fresh public MCP discovers, authors, probes, pages, verifies and refuses a truly intersecting virtual guide without add-on requests',{timeout:300000},async()=>{
  const nonce='spline-ribbon-offline-'+randomUUID(),s=brief(),m=cubic(s.segments[0],.5);
  const hidden={id:'hidden',min:m.map(x=>x-.01),max:m.map(x=>x+.01),clearanceM:.02};
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const s='+JSON.stringify(s)+';const hidden='+JSON.stringify(hidden)+';const p=splineRibbon.plan(s);const k=splineRibbon.ring(p,0);const q=splineRibbon.page(p,{length:128});const ok=splineRibbon.check(s,p.manifest);const no=splineRibbon.plan({...s,keepOut:[...s.keepOut,hidden]});return {state:p.state,rings:p.rings,start:k.centerM,clear:p.keepOut.every(x=>x.lowerMarginM>0),page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const t=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{state:'authored',rings:47,start:[0,0,1],clear:true,page:128,check:'reproduced',refusal:'guide_enters_reserved_region',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
