import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/proxy_glb.mjs';
import { exportProxyGlb } from '../export/export-proxy-glb.mjs';
import { sameData } from '../lib/same-data.mjs';

const cfg={GtaError:Error};
const {proxyGlb:model}=install(cfg).globals;
const scene={format:'auteur.proxy-scene/1',name:'Studio blocking proxy',
  assets:{crate:{min:[-1,-2,-.25],max:[.5,.75,1.25],colour:'#bc8040'}},
  props:[{id:'mover',asset:'crate',keys:[{atS:0,pos:[1,2,3],rotDeg:[0,0,179]},
    {atS:1,pos:[3,4,5],rotDeg:[0,0,-179]}]},
  {id:'witness',asset:'crate',interpolation:'STEP',keys:[{atS:0,pos:[3,-1,0]},{atS:.5,pos:[4,-1,0]}]}],
  cameras:[{id:'shot',fov:48,aspect:2,near:.1,far:300,keys:[{atS:0,pos:[0,-6,2],target:[0,0,2]},
    {atS:1,pos:[2,-8,3],target:[2,-4,4]}]}]};
const cli=fileURLToPath(new URL('../export/export-proxy-glb.mjs',import.meta.url));
const approx=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// Decode rotation independently using v' = v + 2 w (u x v) + 2 u x (u x v).
function rotate(q,v) {
  const x=cross(q,v),y=cross(q,x);
  return v.map((a,i)=>a+2*q[3]*x[i]+2*y[i]);
}
function read(g) {
  assert.equal(g.toString('ascii',0,4),'glTF');assert.equal(g.readUInt32LE(4),2);
  assert.equal(g.readUInt32LE(8),g.length);
  const bytes=g.readUInt32LE(12),end=20+bytes;
  assert.equal(bytes%4,0);assert.equal(g.toString('ascii',16,20),'JSON');
  const json=JSON.parse(g.toString('utf8',20,end));
  if(end===g.length) return {json,data:null};
  assert.equal(g.toString('ascii',end+4,end+8),'BIN\x00');
  const length=g.readUInt32LE(end),data=g.subarray(end+8);
  assert.equal(data.length,length);assert.equal(data.length,json.buffers[0].byteLength);
  assert.equal(json.buffers[0].uri,undefined);
  return {json,data};
}
function unpack(g,i) {
  const a=g.json.accessors[i],v=g.json.bufferViews[a.bufferView];
  const stride=({SCALAR:1,VEC3:3,VEC4:4})[a.type],n=a.count*stride,b=a.componentType===5123?2:4;
  assert.equal(v.byteOffset%4,0);assert.equal(v.byteLength,n*b);
  return Array.from({length:a.count},(_,j)=>Array.from({length:stride},(_,k)=>{
    const at=v.byteOffset+(j*stride+k)*b;
    return b===2?g.data.readUInt16LE(at):g.data.readFloatLE(at);
  }));
}

test('self-contained GLB reuses proxy meshes, preserves pivot bounds and has outward triangles',()=>{
  const artifact=exportProxyGlb(scene),g=read(artifact.bytes);
  const {json}=g;
  assert.equal(artifact.report.gameVerified,null);
  assert.equal(artifact.report.bytes,artifact.bytes.length);
  assert.equal(json.asset.extras.offlineProxy,true);
  assert.equal(json.meshes.length,1);
  assert.equal(json.nodes.length,3);
  assert.equal(json.nodes[0].mesh,json.nodes[1].mesh);
  assert.equal(json.materials[0].pbrMetallicRoughness.baseColorFactor[3],1);
  approx(json.materials[0].pbrMetallicRoughness.baseColorFactor[0],.50288646);
  const m=json.meshes[0].primitives[0],v=unpack(g,m.attributes.POSITION),n=unpack(g,m.attributes.NORMAL);
  const ix=unpack(g,m.indices).flat();
  assert.equal(v.length,24);assert.equal(ix.length,36);
  assert.deepEqual(json.accessors[m.attributes.POSITION].min,[-1,-.25,-.75]);
  assert.deepEqual(json.accessors[m.attributes.POSITION].max,[.5,1.25,2]);
  assert.deepEqual(json.nodes[0].translation,[1,3,-2]);
  for(let i=0;i<ix.length;i+=3) {
    const [a,b,c]=ix.slice(i,i+3);
    const plane=cross(minus(v[b],v[a]),minus(v[c],v[a]));
    assert.ok(dot(plane,n[a])>0);
    assert.deepEqual(n[a],n[b]);assert.deepEqual(n[a],n[c]);
  }
});

test('native rotation maps into glTF camera minus-Z and maintains shortest quaternion signs',()=>{
  const p=model.plan(scene),g=read(exportProxyGlb(scene).bytes),{json}=g;
  const lens=json.cameras[0].perspective;
  assert.deepEqual([lens.aspectRatio,lens.znear,lens.zfar],[2,.1,300]);
  approx(lens.yfov,48*Math.PI/180);
  const keys=model.key(p,'shot',1),forward=rotate(keys.rotation,[0,0,-1]);
  assert.deepEqual(keys.translation,[2,3,8]);
  for(let i=0;i<3;i++) approx(forward[i],[0,1/Math.sqrt(17),-4/Math.sqrt(17)][i]);
  assert.ok(dot(model.key(p,'mover',0).rotation,model.key(p,'mover',1).rotation)>.999);
  const animation=json.animations[0],step=animation.channels.find(x=>x.target.node===1&&x.target.path==='translation');
  const s=animation.samplers[step.sampler];
  assert.equal(s.interpolation,'STEP');
  assert.deepEqual(unpack(g,s.input).flat(),[0,.5]);
  assert.deepEqual(unpack(g,s.output),[[3,0,1],[4,0,1]]);
  assert.equal(rotate(model.key(p,'mover',0).rotation,[1,0,0])[0]<0,true);
  assert.throws(()=>model.key({...p},'shot',0),/original proxy/);
});

test('supports simple camera-only GLB and refuses ambiguous keys, view and executable inputs',()=>{
  const s=structuredClone(scene);
  s.assets={};s.props=[];s.cameras[0].keys.length=1;
  const g=read(exportProxyGlb(s).bytes);
  assert.equal(g.data,null);
  assert.equal(g.json.buffers,undefined);
  assert.equal(g.json.animations,undefined);
  const variants=[
    x=>{x.props[0].keys[1].atS=0;},
    x=>{x.props[0].keys.push({atS:1+1e-10,pos:[3,4,5]});},
    x=>{x.props[0].asset='missing';},
    x=>{x.cameras[0].keys[0].target=[0,-6,5];},
    x=>{x.cameras[0].keys[0].fov=55;},
    x=>{x.cameras[0].near=x.cameras[0].far;},
  ];
  for(const installCase of variants) {
    const b=structuredClone(scene);installCase(b);
    assert.throws(()=>model.plan(b),/proxyGlb/);
  }
  let n=0;
  assert.throws(()=>model.plan({...scene,get name(){n++;return 'executed';}}),/own values/);
  assert.equal(n,0);
});

const script=`
import bpy,json,sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[-1])
m=bpy.data.objects['mover']
c=bpy.data.objects['shot']
active=bpy.context.scene
active.frame_set(0)
first=list(m.matrix_world.translation)
active.frame_set(24)
last=list(m.matrix_world.translation)
direction=list(c.matrix_world.to_quaternion() @ Vector((0,0,-1)))
print("AUTEUR_RESULT "+json.dumps(dict(first=first,last=last,cameraForward=direction,camera=c.data.type,
    action=m.animation_data is not None,vertices=len(m.data.vertices))))
`;
test('real CLI writes exclusively, and headless Blender imports the actual 3D asset and motion',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-proxy-scene-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=join(dir,'scene.json'),out=join(dir,'studio.glb'),py=join(dir,'inspect.py');
  const go=()=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',out],{encoding:'utf8'});
  writeFileSync(spec,JSON.stringify(scene));
  const ok=go();assert.equal(ok.status,0,ok.stderr);
  const d=readFileSync(out),report=JSON.parse(ok.stdout);
  assert.equal(report.sha256,createHash('sha256').update(d).digest('hex'));
  assert.equal(report.state,'encoded');
  assert.equal(report.motionTracks,3);
  const repeated=go();assert.equal(repeated.status,1);assert.match(repeated.stderr,/EEXIST/);
  sameData(readFileSync(out),d);
  writeFileSync(py,script);
  const run=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',py,'--',out],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(run.error?.code==='ENOENT') return t.diagnostic('Blender not installed; raw glTF data still independently decoded');
  assert.equal(run.status,0,run.stdout+'\n'+run.stderr);
  const mark=run.stdout.split('\n').find(x=>x.startsWith('AUTEUR_RESULT '));
  assert.ok(mark,run.stdout);
  const p=JSON.parse(mark.slice('AUTEUR_RESULT '.length));
  assert.ok(p.action);
  assert.ok(p.vertices>=8&&p.vertices<=24);
  assert.equal(p.camera,'PERSP');
  p.first.forEach((v,i)=>approx(v,[1,2,3][i],1e-5));
  p.last.forEach((v,i)=>approx(v,[3,4,5][i],1e-5));
  p.cameraForward.forEach((v,i)=>approx(v,[0,4/Math.sqrt(17),1/Math.sqrt(17)][i],1e-5));
});

test('real disconnected MCP turns a sampled rig into the proxy plan without touching a game',{timeout:300000},async t=>{
  const id='auteur-proxy-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'proxyGlb.plan'});
  assert.match(h.content[0].text,/editable glTF/);
  const r=await client.call('run',{code: `
      const p=rig.plan({anchor:{origin:[0,0,0]},parts:{piece:{model:'piece_fake',offset:[0,0,0],box:{min:[-.1,-.1,-.1],max:[.1,.1,.1]},joint:{kind:'slider',axis:[1,0,0]}}},keys:[{at:0,values:{piece:0}},{at:1,values:{piece:2}}]});
      const k=[0,1].map(atS=>{const a=rig.at(p,atS).parts.piece;return {atS,pos:a.pos,rotDeg:a.rotDeg}});
      const x=proxyGlb.plan({format:'auteur.proxy-scene/1',name:'Glide',assets:{piece:{min:[-.1,-.1,-.1],max:[.1,.1,.1]}},props:[{id:'piece',asset:'piece',keys:k}]});
      return [x.state,x.motionTracks,JSON.stringify(proxyGlb.key(x,'piece',1).translation),x.gameVerified];`});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);
  assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",1,"\[2,0,0\]",null\]/);
});
