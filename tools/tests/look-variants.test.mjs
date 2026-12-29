import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/look_variants.mjs';
import { exportLookVariants } from '../export/export-look-variants.mjs';
import { exportProxyGlb } from '../export/export-proxy-glb.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../export/export-look-variants.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.lookVariants;
const V='KHR_materials_variants',near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const sha=b=>createHash('sha256').update(b).digest('hex');
function spec(){
  const scene={format:'auteur.proxy-scene/1',name:'Panel pair',assets:{panel:{min:[-.5,-.05,-.5],max:[.5,.05,.5],colour:'#aaaaaa'}},props:[
    {id:'hero',asset:'panel',keys:[{atS:0,pos:[0,0,1]},{atS:1,pos:[0,1,1],rotDeg:[0,0,40]}]},
    {id:'control',asset:'panel',keys:[{atS:0,pos:[1,0,1]}]},
    {id:'signal',asset:'panel',keys:[{atS:0,pos:[2,0,1]}]},
  ],cameras:[{id:'review',fov:48,keys:[{atS:0,pos:[0,-6,3],target:[0,0,1]}]}]};
  return {format:'auteur.look-variants/1',scene,protect:['control'],profiles:[
    {id:'rose',colour:'#cc347e',roughness:.18,glass:{transmission:.94,ior:1.48,
      volume:{thicknessM:.025,attenuationColour:'#ffd9ed',attenuationDistanceM:.3}}},
    {id:'amber',colour:'#8a4d16',roughness:.24,metallic:.3,emission:{colour:'#ffaa33',strength:2.4},
      clearcoat:{factor:.62,roughness:.16}},
  ],variants:[{id:'pink',name:'Pink glass',bind:{hero:'rose'}},
    {id:'signalOn',name:'Amber signal',bind:{signal:'amber'}}]};
}
function gltf(b) {
  const size=b.readUInt32LE(12);return [JSON.parse(b.toString('utf8',20,20+size)),b.subarray(28+size)];
}
function primitive(d,id){return d.meshes[d.nodes.find(o=>o.name===id).mesh].primitives[0];}
function effective(d,p,variant){
  const r=p.extensions?.[V]?.mappings.find(x=>x.variants.includes(variant));
  return d.materials[r?.material??p.material].name;
}
test('real unchanged mesh/animation buffers and explicit per-variant fallback protect initially shared controls',()=>{
  const s=spec(),base=exportProxyGlb(s.scene).bytes,x=exportLookVariants(s);
  const [before,bin]=gltf(base),[doc,reused]=gltf(x.data);
  assert.deepEqual(bin,reused);assert.equal(x.report.geometrySha256,sha(bin));assert.equal(x.report.baselineGlbSha256,sha(base));
  assert.deepEqual(doc.animations,before.animations);assert.deepEqual(doc.cameras,before.cameras);
  assert.deepEqual(doc.accessors,before.accessors);assert.deepEqual(doc.bufferViews,before.bufferViews);
  assert.equal(new Set(before.nodes.filter(n=>n.mesh!==undefined).map(n=>n.mesh)).size,1);
  assert.equal(new Set(doc.nodes.filter(n=>n.mesh!==undefined).map(n=>n.mesh)).size,3);
  assert.equal(primitive(doc,'control').extensions,undefined);
  assert.deepEqual(doc.extensions[V].variants.map(v=>v.name),['Baseline','Pink glass','Amber signal']);
  for(const [index,names] of [['panel','panel','panel'],['look-rose','panel','panel'],['panel','panel','look-amber']].entries())
    assert.deepEqual(['hero','control','signal'].map(id=>effective(doc,primitive(doc,id),index)),names);
  assert.equal(doc.extensionsRequired,undefined);
  const r=doc.materials.find(m=>m.name==='look-rose');
  assert.equal(r.alphaMode,'OPAQUE');assert.equal(r.extensions.KHR_materials_transmission.transmissionFactor,.94);
  assert.equal(r.extensions.KHR_materials_volume.thicknessFactor,.025);
  near(r.pbrMetallicRoughness.baseColorFactor[0],.6038273389);
});
test('fixed selection without library extension preserves baseline bytes and unapplied materials remain absent',()=>{
  const s=spec(),base=exportProxyGlb(s.scene).bytes;
  sameData(exportLookVariants(s,'baseline').data,base);
  const fixed=exportLookVariants(s,'pink'),[d]=gltf(fixed.data);
  assert.equal(d.extensions,undefined);assert.ok(!d.extensionsUsed.includes(V));
  assert.deepEqual(d.materials.map(m=>m.name),['panel','look-rose']);
  assert.deepEqual(['hero','control','signal'].map(id=>effective(d,primitive(d,id),0)),['look-rose','panel','panel']);
  assert.deepEqual(fixed.report.selected.untouched,['control','signal']);
  const plan=p.plan(s);s.variants[0].bind.control='rose';plan.variants[1].affected.push('control');
  assert.deepEqual(p.inspect(plan,'pink').affected,[{prop:'hero',material:'rose'}]);
  assert.throws(()=>p.inspect({...plan},'pink'),/original successful/);
  assert.throws(()=>exportLookVariants(spec(),'missing'),/unknown variant/);
});

test('rejects binding to protected controls, metallic transmission, impossible box thickness and unused profiles',()=>{
  const a=spec();a.variants[0].bind.control='rose';assert.throws(()=>p.plan(a),/protected instance/);
  const b=spec();b.profiles[0].metallic=.2;assert.throws(()=>p.plan(b),/dielectric/);
  const c=spec();c.profiles[0].glass.volume.thicknessM=.11;assert.throws(()=>p.plan(c),/local box extent/);
  const d=spec();d.profiles.push({...d.profiles[1],id:'unused'});assert.throws(()=>p.plan(d),/unused profile/);
  let count=0;const h=spec();Object.defineProperty(h.variants[0].bind,'hero',{enumerable:true,get(){count++;return 'rose';}});
  assert.throws(()=>p.plan(h),/plain own data/);assert.equal(count,0);
});

const py=`
import bpy,json,sys
def materials():
    return [bpy.data.objects[n].material_slots[0].material.name for n in ["hero","control","signal"]]
def shader(name):
    m=bpy.data.materials[name]
    return next(x for x in m.node_tree.nodes if x.type=="BSDF_PRINCIPLED")
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
library,fixed=sys.argv[-2:]
reset()
bpy.ops.import_scene.gltf(filepath=library)
scene=bpy.data.scenes[0]
variants=scene.gltf2_KHR_materials_variants_variants
assert [v.name for v in variants]==["Baseline","Pink glass","Amber signal"]
samples=[materials()]
for i in [1,2,0]:
    scene.gltf2_active_variant=i
    assert bpy.ops.scene.gltf2_display_variant()=={"FINISHED"}
    samples.append(materials())
a=shader("look-rose")
v=any(x.type=="VOLUME_ABSORPTION" for x in bpy.data.materials["look-rose"].node_tree.nodes)
glass=[a.inputs["Transmission Weight"].default_value,a.inputs["IOR"].default_value,a.inputs["Roughness"].default_value,v]
b=shader("look-amber")
em=[b.inputs["Emission Strength"].default_value,b.inputs["Coat Weight"].default_value]
reset()
bpy.ops.import_scene.gltf(filepath=fixed)
print("AUTEUR_RESULT "+json.dumps(dict(names=samples,fixed=materials(),glass=glass,emission=em)))
`;
test('real GLB opens in Blender, switches pink then amber then baseline and never changes the control',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-look-variants-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const src=join(dir,'looks.json'),out=join(dir,'selectable.glb'),fixed=join(dir,'pink.glb'),refused=join(dir,'refused.glb'),probe=join(dir,'probe_looks.py');
  const run=(o,look)=>spawnSync(process.execPath,[cli,'--spec',src,'--out',o,...(look?['--variant',look]:[])],{encoding:'utf8'});
  const invalid=spec();invalid.variants[0].bind.control='rose';
  writeFileSync(src,JSON.stringify(invalid));
  const no=run(refused);assert.equal(no.status,1,no.stderr);assert.ok(!existsSync(refused));
  writeFileSync(src,JSON.stringify(spec()));
  const r=run(out);assert.equal(r.status,0,r.stderr);
  const z=run(fixed,'pink');assert.equal(z.status,0,z.stderr);
  const saved=readFileSync(out);
  assert.equal(JSON.parse(r.stdout).sha256,sha(saved));
  assert.equal(run(out).status,1);sameData(saved,readFileSync(out));
  writeFileSync(probe,py);
  const b=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',probe,'--',out,fixed],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(b.error?.code==='ENOENT') return t.diagnostic('Blender not installed; independent exact GLB structure and unchanged buffer checks passed');
  assert.equal(b.status,0,b.stdout+'\n'+b.stderr);
  const row=b.stdout.split('\n').find(s=>s.startsWith('AUTEUR_RESULT '));
  assert.ok(row,b.stdout);
  const proof=JSON.parse(row.slice('AUTEUR_RESULT '.length));
  assert.deepEqual(proof.names,[['panel','panel','panel'],['look-rose','panel','panel'],['panel','panel','look-amber'],['panel','panel','panel']]);
  assert.deepEqual(proof.fixed,['look-rose','panel','panel']);
  near(proof.glass[0],.94,1e-5);near(proof.glass[1],1.48,1e-5);near(proof.glass[2],.18,1e-5);
  assert.equal(proof.glass[3],true);
  near(proof.emission[0],2.4,1e-5);near(proof.emission[1],.62,1e-5);
});

test('real disconnected MCP plans a named look and an untouched control with no game requests',{timeout:300000},async t=>{
  const id='auteur-look-variants-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'lookVariants.plan'})).content[0].text,/never their shared mesh siblings/);
  const r=await client.call('run',{code:'const p=lookVariants.plan('+JSON.stringify(spec())+');const a=lookVariants.inspect(p,"pink");'+
    'return [p.state,a.affected[0].prop,a.affected[0].material,a.untouched,a.visualVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned","hero","rose",\["control","signal"\],null\]/);
});
