import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/marker_bvh.mjs';
import { exportMarkerBvh } from '../export/export-marker-bvh.mjs';
import { sameData } from '../lib/same-data.mjs';

const cfg={GtaError:Error};
const {markerBvh:bvh}=install(cfg).globals;
const cli=fileURLToPath(new URL('../export/export-marker-bvh.mjs',import.meta.url));
const sum=(a,b)=>a.map((x,i)=>x+b[i]);
const X=(p,x)=>[p[0],p[1]*Math.cos(x)-p[2]*Math.sin(x),p[1]*Math.sin(x)+p[2]*Math.cos(x)];
const Z=(p,z)=>[p[0]*Math.cos(z)-p[1]*Math.sin(z),p[0]*Math.sin(z)+p[1]*Math.cos(z),p[2]];
const base=[0,0,0],left=[-.2,0,-.05],right=[.19,0,-.06],spine=[0,0,.4],knee=[0,0,-.5],foot=[0,0,-.44];
const joints=[
  {id:'Pelvis',offset:base,basis:{aim:'Chest',across:'ThighL'}},
  {id:'Chest',parent:'Pelvis',offset:spine,end:[0,0,.25]},
  {id:'ThighL',parent:'Pelvis',offset:left,basis:{aim:'KneeL',up:[1,0,0]}},
  {id:'ThighR',parent:'Pelvis',offset:right,basis:{aim:'KneeR',up:[1,0,0]}},
  {id:'KneeL',parent:'ThighL',offset:knee,basis:{aim:'FootL',up:[1,0,0]}},
  {id:'KneeR',parent:'ThighR',offset:knee,basis:{aim:'FootR',up:[1,0,0]}},
  {id:'FootL',parent:'KneeL',offset:foot,end:[0,.15,0]},
  {id:'FootR',parent:'KneeR',offset:foot,end:[0,.15,0]},
];
function pose(i,yaw=i*.35) {
  const pos=[.2*i,.3*i,1.3];
  const thighL=sum(pos,Z(left,yaw)),thighR=sum(pos,Z(right,yaw));
  const l=.12+i*.20,r=-.12-i*.2;
  const kL=sum(thighL,Z(X(knee,l),yaw)),kR=sum(thighR,Z(X(knee,r),yaw));
  const twist=Z([1,0,0],yaw);
  return {points:{Pelvis:pos,Chest:sum(pos,Z(spine,yaw)),ThighL:thighL,ThighR:thighR,KneeL:kL,KneeR:kR,
    FootL:sum(kL,Z(X(foot,l+.52),yaw)),FootR:sum(kR,Z(X(foot,r+.29),yaw))},
    twist:{ThighL:twist,ThighR:twist,KneeL:twist,KneeR:twist}};
}
function spec(frames=[pose(0),pose(1),pose(2)]) {
  return {format:'auteur.marker-bvh/1',name:'Stair rehearsal',frameRate:'24000/1001',joints,frames};
}
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<t,a+' vs '+b);
function eq(a,b,t=1e-6) {a.forEach((v,i)=>near(v,b[i],t));}

test('reconstructs all articulated markers after text quantization and retains BVH frame clock and depth order',()=>{
  const s=spec(),p=bvh.plan(s);
  assert.equal(p.state,'planned');
  assert.equal(p.gameVerified,null);
  assert.ok(p.maxReconstructionErrorM<1e-6);
  assert.ok(p.maxOrientationErrorDeg<.00001);
  assert.deepEqual(p.unobservedLeafOrientation,['Chest','FootL','FootR']);
  const z=exportMarkerBvh(s);
  assert.match(z.bvh,/HIERARCHY\nROOT Pelvis/);
  assert.match(z.bvh,/CHANNELS 6 Xposition Yposition Zposition Zrotation Yrotation Xrotation/);
  assert.match(z.bvh,/Frame Time: 0\.041708333333/);
  assert.equal(z.report.sha256,createHash('sha256').update(z.bvh).digest('hex'));
  const pose1=bvh.pose(p,1),frames=z.bvh.trimEnd().split('\n').slice(-3).map(row=>row.split(' ').map(Number));
  assert.equal(frames[1].length,3+3*joints.length);
  eq(frames[1].slice(0,3),[.2,1.3,-.3]);
  for(const name of Object.keys(s.frames[1].points)) eq(pose1.points[name],s.frames[1].points[name]);
});

test('Euler branch selection preserves yaw across 90 degrees without discontinuity',()=>{
  const degrees=[88,90,92];
  const s=spec(degrees.map((x,i)=>pose(i,x*Math.PI/180)));
  const p=bvh.plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const samples=degrees.map((x,i)=>bvh.pose(p,i).rotationsZyxDeg.Pelvis);
  for(let i=1;i<samples.length;i++) {
    assert.ok(Math.hypot(...samples[i].map((x,j)=>x-samples[i-1][j]))<3);
  }
  for(const [i,d] of degrees.entries()) near(samples[i][1],d,.00001);
});

test('refuses missing twist, nearly parallel axes, impossible bone lengths and abrupt sample jumps',()=>{
  const absent=structuredClone(spec());delete absent.frames[1].twist.KneeR;
  assert.throws(()=>bvh.plan(absent),/matching world twist/);
  const parallel=structuredClone(spec());
  parallel.frames[1].twist.KneeR=parallel.frames[1].points.FootR.map((x,i)=>x-parallel.frames[1].points.KneeR[i]);
  const q=bvh.plan(parallel);
  assert.equal(q.failure.id,'KneeR');assert.match(q.reason,/parallel/);
  const stretched=structuredClone(spec());stretched.frames[1].points.FootL[2]-=.04;
  const a=bvh.plan(stretched);
  assert.equal(a.failure.id,'FootL');assert.match(a.reason,/fixed-length/);
  const abrupt=spec([pose(0,0),pose(1,2.4)]);
  assert.match(bvh.plan(abrupt).reason,/sample-step limit/);
});
test('a mutable report or arbitrary executable option cannot override a private BVH sample',()=>{
  const p=bvh.plan(spec());
  assert.throws(()=>bvh.pose({...p},0),/original successful/);
  const z=bvh.pose(p,0);z.points.FootL[0]=100;p.frames=99;
  assert.notEqual(bvh.pose(p,0).points.FootL[0],100);
  assert.throws(()=>bvh.pose(p,3),/unknown skeleton frame/);
  let count=0;
  assert.throws(()=>bvh.plan({...spec(),get name(){count++;return 'executed';}}),/only own values/);
  assert.equal(count,0);
});

const script=`
import bpy,json,sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_anim.bvh(filepath=sys.argv[-1], axis_forward='-Z', axis_up='Y', target='ARMATURE', frame_start=1, use_fps_scale=False)
o=next(x for x in bpy.context.scene.objects if x.type=='ARMATURE')
result=[]
for i in [1,2,3]:
    bpy.context.scene.frame_set(i)
    result.append({j.name:list(o.matrix_world @ j.head) for j in o.pose.bones})
print("AUTEUR_RESULT "+json.dumps(result))
`;
test('real CLI writes one BVH; independent headless Blender imports and reconstructs every frame',{timeout:300000},t=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-bvh-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const src=join(d,'sample.json'),out=join(d,'actor.bvh'),py=join(d,'inspect.py'),fail=join(d,'refused.bvh');
  const authored=spec();
  const run=o=>spawnSync(process.execPath,[cli,'--spec',src,'--out',o],{encoding:'utf8'});
  const invalid=structuredClone(authored);invalid.frames[2].points.FootR[0]+=1;
  writeFileSync(src,JSON.stringify(invalid));
  const refusal=run(fail);
  assert.equal(refusal.status,2,refusal.stderr);assert.equal(existsSync(fail),false);
  writeFileSync(src,JSON.stringify(authored));
  const x=run(out);assert.equal(x.status,0,x.stderr||x.stdout);
  const saved=readFileSync(out),retry=run(out);
  assert.equal(retry.status,1,retry.stderr);assert.match(retry.stderr,/EEXIST/);sameData(readFileSync(out),saved);
  writeFileSync(py,script);
  const imported=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',py,'--',out],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:d}});
  if(imported.error?.code==='ENOENT') return t.diagnostic('Blender not installed; exact BVH math still checked');
  assert.equal(imported.status,0,imported.stdout+'\n'+imported.stderr);
  const mark=imported.stdout.split('\n').find(x=>x.startsWith('AUTEUR_RESULT '));
  assert.ok(mark,imported.stdout);
  const result=JSON.parse(mark.slice('AUTEUR_RESULT '.length));
  for(const [i,f] of authored.frames.entries()) for(const id of Object.keys(f.points))
    eq(result[i][id],f.points[id],.0001);
});

test('actual disconnected MCP exports named virtual limb markers without any game request',{timeout:300000},async t=>{
  const id='auteur-marker-bvh-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'markerBvh.plan'})).content[0].text,/articulated BVH/);
  const r=await client.call('run',{code: `
      const p=limb.plan({durationS:1,bodyTracks:[{id:'one',keys:[[0,[0,0,1.3]],[1,[.1,0,1.3]]]}],
        limbs:{boot:{lengthsM:[.5,.5],offset:[0,0,0],pole:[0,1,0],holds:[{id:'ground',fromS:0,toS:1,target:[0,0,.45]}]}}});
      const f=limb.pose(p,[0,1/24]).frames.map(x=>{const c=x.contacts[0];return {points:{Hip:c.root,Knee:c.joint,Foot:c.tip},twist:{Hip:[1,0,0],Knee:[1,0,0]}}});
      const m=markerBvh.plan({format:'auteur.marker-bvh/1',name:'Plant',frameRate:'24/1',joints:[{id:'Hip',offset:[0,0,0],basis:{aim:'Knee',up:[1,0,0]}},{id:'Knee',parent:'Hip',offset:[0,0,-.5],basis:{aim:'Foot',up:[1,0,0]}},{id:'Foot',parent:'Knee',offset:[0,0,-.5],end:[0,.1,0]}],frames:f});
      return [m.state,m.frames,+markerBvh.pose(m,1).points.Foot[2].toFixed(3),m.gameVerified];`});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);
  assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",2,0\.45,null\]/);
});
