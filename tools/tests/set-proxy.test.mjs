import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { mkdtempSync,writeFileSync,readFileSync,rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { api,install } from '../../mcp/lang/modules/set_proxy.mjs';
import { install as layoutInstall } from '../../mcp/lang/modules/set_layout.mjs';
import { sameData } from '../lib/same-data.mjs';

const ctx={GtaError:Error};
const host=install(ctx),{setProxy}=host.globals,{setLayout}=layoutInstall(ctx).globals;
const copy=o=>structuredClone(o),near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const vec=(a,b,t)=>a.forEach((v,i)=>near(v,b[i],t));
const q={anchors:{deck:{pos:[10,20,3],yawDeg:90},other:{from:'deck',offset:[0,0,0],yawDeg:-90}},
  assets:{
    rack:{model:'rack',source:'model',box:{min:[-.4,-.3,0],max:[.4,.3,1]}},
    vase:{model:'vase',source:'estimate',box:{min:[-.1,-.1,-.05],max:[.1,.1,.4]}},
  },
  props:{
    left:{asset:'rack',anchor:'deck',offset:[-1,0,0]},
    right:{asset:'rack',anchor:'deck',offset:[1,0,0]},
    vase:{asset:'vase',anchor:'other',offset:[-.1,-1.2,0],on:'left',insetM:0},
  },
  keepOut:{offstage:{anchor:'deck',offset:[7,7,0],box:{min:[-.1,-.1,0],max:[.1,.1,2]}}},
};
const swap={anchor:'deck',targets:{left:[1,0],right:[-1,0]},parking:{bay:[0,Math.sqrt(3)]},floor:{min:[-2,-1],max:[2,2.5]}};
const opts={anchor:'deck',name:'Swap rehearsal',reset:{brief:swap,speedMps:2,holdS:.5,turnaroundS:.5,reverse:true},
  cameras:[{id:'wide',pos:[15,20,5],target:[10,20,4],fov:48}]};
const role=(p,n,t)=>setProxy.at(p,t).roles.find(r=>r.id===n).pos;

function readGlb(d){
  assert.equal(d.toString('ascii',0,4),'glTF');assert.equal(d.readUInt32LE(4),2);
  assert.equal(d.readUInt32LE(8),d.length);
  const count=d.readUInt32LE(12);assert.equal(count%4,0);
  assert.equal(d.toString('ascii',16,20),'JSON');
  const j=JSON.parse(d.toString('utf8',20,20+count)),p=20+count;
  assert.equal(d.toString('ascii',p+4,p+8),'BIN\0');
  assert.equal(d.readUInt32LE(p),d.length-p-8);
  return {j,bin:d.subarray(p+8)};
}

test('rechecked reset makes three forward and three inverse slides; other props hold until their turns',()=>{
  const p=setProxy.plan(q,opts);
  assert.equal(p.state,'planned');assert.equal(p.forwardChecked,true);assert.equal(p.reverseChecked,true);
  assert.equal(p.encoding.motionTracks,3);assert.equal(p.encoding.cameras,1);
  assert.deepEqual(p.omitted.keepOut,['offstage']);
  assert.equal(p.schedule.length,6);
  assert.deepEqual(p.schedule.map(x=>x.phase),['forward','forward','forward','reverse','reverse','reverse']);
  near(p.schedule[0].endS,1);near(p.schedule[1].startS,1.5);
  vec(role(p,'left',.5),[-.5,Math.sqrt(3)/2,0]);
  vec(role(p,'right',.5),[1,0,0]);
  vec(role(p,'vase',.5),[-.7,.1+Math.sqrt(3)/2,1.05]);
  vec(role(p,'left',1.25),[0,Math.sqrt(3),0]);
  vec(role(p,'right',2),[0,0,0]);
  vec(role(p,'left',4.5),[1,0,0]);
  vec(role(p,'left',p.durationS),[-1,0,0]);
  assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);assert.equal(p.executed,false);
});

test('world camera and independent reset anchors convert to the chosen local export frame',()=>{
  const p=setProxy.plan(q,{...opts,anchor:'other'});
  const spec=setProxy.spec(p);
  assert.deepEqual(spec.cameras.map(x=>x.id),['wide']);
  vec(spec.cameras[0].keys[0].pos,[5,0,2]);
  vec(spec.cameras[0].keys[0].target,[0,0,1]);
  vec(role(p,'left',.5),[-Math.sqrt(3)/2,-.5,0]);
  const enc=readGlb(host.binary(p));
  assert.equal(enc.j.cameras[0].type,'perspective');
  assert.ok(enc.j.animations[0].channels.length>=6);
  assert.equal(enc.j.textures,undefined);
  assert.equal(enc.j.buffers[0].uri,undefined);
});

test('scale is baked once into reusable proxy mesh variants and reported separately from pose',()=>{
  const s=copy(q);s.props.right.scale=.5;
  const p=setProxy.plan(s,{anchor:'deck',colours:{rack:'#AABBCC'}});
  const spec=setProxy.spec(p),roles=Object.fromEntries(p.roles.map(x=>[x.id,x]));
  assert.notEqual(roles.left.boxVariant,roles.right.boxVariant);
  near(roles.right.uniformScale,.5);
  vec(spec.assets[roles.left.boxVariant].min,[-.4,-.3,0]);
  vec(spec.assets[roles.right.boxVariant].min,[-.2,-.15,0]);
  assert.equal(spec.assets[roles.right.boxVariant].colour,'#aabbcc');
  const glb=readGlb(host.binary(p)).j;
  assert.equal(glb.meshes.length,3);
  assert.ok(glb.nodes.every(n=>n.scale===undefined));
  assert.equal(p.durationS,0);
});

test('only hides geometry but does not weaken full reset checks or make an omitted motion appear animated',()=>{
  const stationary=copy(q);
  stationary.props.flag={asset:'vase',anchor:'deck',offset:[1.6,2.4,0]};
  const p=setProxy.plan(stationary,{...opts,only:['flag']});
  assert.equal(p.state,'planned');
  assert.equal(p.encoding.motionTracks,0);
  assert.equal(p.durationS,0);
  assert.equal(p.schedule.length,6);
  assert.deepEqual(p.omitted.roles,['left','right','vase']);
  const denied=setProxy.plan(q,{...opts,only:['vase'],reset:{brief:{...swap,parking:{}}}});
  assert.equal(denied.state,'blocked');
  assert.equal(denied.reason.kind,'reset');
  assert.throws(()=>setProxy.spec(denied),/original/);
});

test('forward destination agrees with the resolved set, and returned plain spec cannot alter the compiled bytes',()=>{
  const p=setProxy.plan(q,{...opts,reset:{...opts.reset,reverse:false}});
  const end=p.schedule.at(-1).endS;
  const final=setProxy.at(p,end);
  vec(final.roles.find(x=>x.id==='left').pos,[1,0,0]);
  vec(final.roles.find(x=>x.id==='right').pos,[-1,0,0]);
  const bytes=host.binary(p),raw=setProxy.spec(p);
  raw.props[0].keys[0].pos[0]=77;
  bytes[0]=0;
  assert.notEqual(setProxy.spec(p).props[0].keys[0].pos[0],77);
  assert.equal(host.binary(p).toString('ascii',0,4),'glTF');
  assert.throws(()=>setProxy.at({...p},end),/original/);
  assert.equal(setLayout.plan(q).ok,true);
});

test('blocked source layout and unsupported options never produce a partial visual claim',()=>{
  const s=copy(q);s.props.right.offset=[-.9,0,0];
  const p=setProxy.plan(s,opts);
  assert.equal(p.state,'blocked');assert.equal(p.reason.kind,'sourceLayout');
  assert.throws(()=>setProxy.plan(q,{...opts,extra:true}),/setProxy/);
  assert.throws(()=>setProxy.plan(q,{...opts,cameras:[{id:'Left',pos:[0,0,0],target:[1,0,0],fov:45}]}),/unique ID/);
  assert.throws(()=>setProxy.plan(q,{...opts,reset:{...opts.reset,speedMps:0}}),/speedMps/);
  assert.throws(()=>setProxy.plan(q,{...opts,only:['missing']}),/existing roles/);
  assert.equal(setProxy.plan(q,{...opts,reset:{...opts.reset,speedMps:.1,holdS:15}}).reason.kind,'proxyDurationLimit');
});

const inspect=`
import bpy, json, sys
from mathutils import Vector
scene=bpy.context.scene
scene.render.fps=24
scene.render.fps_base=1
bpy.ops.import_scene.gltf(filepath=sys.argv[-1])
poses={}
for f in [0,12,30,48,108,228]:
    scene.frame_set(f)
    poses[f]={id:list(bpy.data.objects[id].matrix_world.translation) for id in ['left','right','vase']}
c=bpy.data.objects['wide']
direction=list(c.matrix_world.to_quaternion() @ Vector((0,0,-1)))
print('AUTEUR_RESULT '+json.dumps(dict(frames=poses,cameraForward=direction,cameraType=c.data.type)))
`;

test('CLI reuses the established GLB encoder; actual headless Blender imports supports, holds and reverse animation',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-set-proxy-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../export/export-set-proxy.mjs',import.meta.url));
  const spec=join(dir,'set-brief.json'),dest=join(dir,'reset.glb'),py=join(dir,'inspect.py');
  writeFileSync(spec,JSON.stringify({layout:q,options:opts}));
  const go=()=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',dest],{encoding:'utf8'});
  const pass=go(); assert.equal(pass.status,0,pass.stderr);
  const d=readFileSync(dest),j=JSON.parse(pass.stdout);
  assert.equal(j.sha256,createHash('sha256').update(d).digest('hex'));
  assert.equal(j.state,'encoded');
  assert.equal(readGlb(d).j.animations.length,1);
  assert.match(go().stderr,/already exists/);
  sameData(readFileSync(dest),d);
  writeFileSync(py,inspect);
  const run=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',py,'--',dest],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(run.error?.code==='ENOENT') return t.diagnostic('Blender not installed; raw GLB and CLI checked');
  assert.equal(run.status,0,run.stdout+'\n'+run.stderr);
  const mark=run.stdout.split('\n').find(x=>x.startsWith('AUTEUR_RESULT '));
  assert.ok(mark,run.stdout);
  const p=JSON.parse(mark.slice('AUTEUR_RESULT '.length));
  const exact=setProxy.plan(q,opts);
  for(const [f,objs] of Object.entries(p.frames)) for(const [name,value] of Object.entries(objs))
    vec(value,role(exact,name,Number(f)/24),2e-5);
  vec(p.cameraForward,[0,5/Math.sqrt(26),-1/Math.sqrt(26)],2e-5);
  assert.equal(p.cameraType,'PERSP');
});

test('real disconnected MCP builds, samples and re-encodes the same editable set motion',{timeout:300000},async()=>{
  const id='auteur-set-proxy-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,500));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(q)+',o='+JSON.stringify(opts)+';\n'+
      'const p=setProxy.plan(q,o),mid=setProxy.at(p,.5),again=proxyGlb.plan(setProxy.spec(p));'+
      'return {mode:p.state,steps:p.schedule.length,fixed:mid.roles.find(r=>r.id==="right").pos[0],tracked:p.encoding.motionTracks,bytesMatch:again.bytes===p.encoding.bytes,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',steps:6,fixed:1,tracked:3,bytesMatch:true,visual:null});
  }finally{close();}
});
