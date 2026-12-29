import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/photometry.mjs';
import { exportPhotometryIes } from '../export/export-photometry-ies.mjs';

const cli=fileURLToPath(new URL('../export/export-photometry-ies.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.photometry;
const rad=Math.PI/180,near=(a,b,t)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
function s() {
  const values=[[1000,1200,600,0,0,0,0],[1000,500,200,0,0,0,0],[1000,700,400,0,0,0,0],[1000,400,100,0,0,0,0]];
  return {format:'auteur.photometry/1',title:'Asymmetric rehearsal key',
    verticalDeg:[0,30,60,90,120,150,180],horizontalDeg:[0,90,180,270,360],
    candelaCd:[...values,values[0].slice()],checks:[
      {id:'front',verticalDeg:45,horizontalDeg:45,candelaCd:625,toleranceCd:.1},
      {id:'spill',verticalDeg:75,horizontalDeg:225,candelaCd:125,toleranceCd:.1},
    ]};
}
function lamp(level=1){return {origin:[0,0,3],axis:[0,0,-1],azimuthZero:[1,0,0],level};}
function patch(id,d,v,h,n) {
  const dd=[Math.sin(v*rad)*Math.cos(h*rad),-Math.sin(v*rad)*Math.sin(h*rad),-Math.cos(v*rad)];
  return {id,pos:dd.map((x,i)=>lamp().origin[i]+d*x),normal:n??dd.map(x=>-x)};
}
test('interpolates asymmetry and solid-angle flux, with an independent midpoint integral',()=>{
  const x=s(),q=p.profile(x);
  assert.equal(q.state,'modeled');assert.equal(q.fixtureVerified,null);
  assert.deepEqual(q.checks.map(v=>v.errorCd),[0,0]);assert.equal(q.totalLumens,q.downwardLumens);
  assert.deepEqual(p.intensity(q,[[30,0],[30,90],[45,45],[60,180],[150,70]]).rows.map(r=>r.candelaCd),[1200,500,625,400,0]);
  assert.equal(p.intensity(q,[[45,0],[45,360]]).rows[0].candelaCd,p.intensity(q,[[45,360]]).rows[0].candelaCd);
  let num=0;
  // Azimuth average can be checked by the four equal-width C plane averages,
  // then integrate elevation with a separate approximating quadrature.
  const angularMeans=[1000,700,325,0],d=.02;
  for(let t=d/2;t<90;t+=d){
    const j=Math.floor(t/30),a=t/30-j,A=angularMeans[j]*(1-a)+angularMeans[j+1]*a;
    num+=2*Math.PI*rad*d*Math.sin(t*rad)*A;
  }
  near(q.totalLumens,num,.0002);
  assert.equal(p.profile({...x,expectedFlux:{totalLumens:num,tolerancePercent:.01}}).fluxCheck.withinTolerance,true);
  assert.equal(p.profile({...x,expectedFlux:{totalLumens:num*1.1,tolerancePercent:1}}).reason,'luminous-flux-mismatch');
  const iso={...x,horizontalDeg:[0],candelaCd:[Array(7).fill(80)],checks:x.checks.map(c=>({...c,candelaCd:80}))};
  const a=p.profile(iso);
  near(a.totalLumens,4*Math.PI*80,1e-5);near(a.downwardLumens,2*Math.PI*80,1e-5);
});

test('direct stage predictions preserve azimuth, inverse-square distance, incidence and explicit near-field refusal',()=>{
  const q=p.profile(s()),ask=[patch('key',2,30,0),patch('quarter',4,30,0),patch('dimSide',2,30,90),
    patch('floor',2,30,0,[0,0,1]),patch('back',2,30,0,[0,0,-1]),patch('tooClose',.15,30,0)];
  const r=p.lux(q,lamp(),ask).rows;
  assert.equal(r[0].predictedLux,300);assert.equal(r[1].predictedLux,75);assert.equal(r[2].predictedLux,125);
  assert.equal(r[2].horizontalDeg,90);near(r[3].predictedLux,300*Math.cos(30*rad),1e-6);
  assert.equal(r[4].state,'receiver-backface');assert.equal(r[4].predictedLux,0);
  assert.equal(r[5].state,'near-field-unmodeled');assert.equal(r[5].predictedLux,null);
  assert.equal(p.lux(q,lamp(.4),[ask[0]]).rows[0].predictedLux,120);
  const extended=p.profile({...s(),openingM:[.6,.4,.2]});
  assert.equal(p.lux(extended,lamp(),[ask[0]]).rows[0].state,'near-field-unmodeled');
  assert.throws(()=>p.lux(q,{...lamp(),azimuthZero:[1,0,1]},ask),/perpendicular/);
});
test('refuses seam and pole discontinuities, in-sample checks, withheld mismatch and forged success',()=>{
  const a=s();a.candelaCd[4][1]+=1;assert.throws(()=>p.profile(a),/seam/);
  const b=s();b.candelaCd[1][0]+=1;assert.throws(()=>p.profile(b),/pole/);
  const c=s();c.checks[0].verticalDeg=60;assert.throws(()=>p.profile(c),/between grid/);
  c.checks[0].verticalDeg=45;c.checks[0].candelaCd=600;
  const r=p.profile(c);assert.equal(r.reason,'held-out-candela-mismatch');assert.equal(r.failedCheck,'front');
  assert.equal(exportPhotometryIes(c).data,null);assert.throws(()=>p.intensity(r,[[30,0]]),/original successful/);
  const x=s(),q=p.profile(x);
  q.maxCandela=-100;x.candelaCd[0][1]=999;
  assert.equal(p.intensity(q,[[30,0]]).rows[0].candelaCd,1200);
  assert.throws(()=>p.intensity({...q},[[30,0]]),/original successful/);
  let calls=0;
  const y=s();
  Object.defineProperty(y.checks[0],'candelaCd',{enumerable:true,get(){calls++;return 625;}});
  assert.throws(()=>p.profile(y),/plain own data/);assert.equal(calls,0);
});

const py=`
import bpy,json,math,sys
ies,path,angles=sys.argv[-3:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
# Cycles 4.3 treats its angular range as half-open and can put exact C0 at 360.
# Test the interior one thousandth of a degree from the stored 0/360 seam.
cases=json.loads(angles)
for i,(v,h) in enumerate(cases):
    bpy.ops.mesh.primitive_plane_add(size=.9,location=(i,0,0))
    plane=bpy.context.object
    material=bpy.data.materials.new("test_"+str(i));material.use_nodes=True
    plane.data.materials.append(material)
    n=material.node_tree.nodes; n.clear()
    link=material.node_tree.links.new
    angles=n.new("ShaderNodeCombineXYZ")
    theta,phi=math.radians(v),math.radians(h)
    angles.inputs[0].default_value=-math.sin(phi)*math.sin(theta)
    angles.inputs[1].default_value=-math.cos(phi)*math.sin(theta)
    angles.inputs[2].default_value=-math.cos(theta)
    ies_node=n.new("ShaderNodeTexIES");ies_node.mode="EXTERNAL";ies_node.filepath=ies
    e=n.new("ShaderNodeEmission")
    e.inputs["Color"].default_value=(1,1,1,1)
    o=n.new("ShaderNodeOutputMaterial")
    link(angles.outputs[0],ies_node.inputs["Vector"])
    link(ies_node.outputs["Fac"],e.inputs["Strength"])
    link(e.outputs[0],o.inputs["Surface"])
bpy.ops.object.camera_add(location=((len(cases)-1)/2,0,5),rotation=(0,0,0))
sc.camera=bpy.context.object;sc.camera.data.type="ORTHO";sc.camera.data.ortho_scale=len(cases)
sc.render.engine="CYCLES";sc.cycles.samples=1;sc.cycles.use_denoising=False
sc.render.resolution_x=64*len(cases);sc.render.resolution_y=64;sc.render.resolution_percentage=100
sc.render.image_settings.file_format="OPEN_EXR";sc.render.image_settings.color_depth="32"
sc.render.filepath=path
bpy.ops.render.render(write_still=True)
result=bpy.data.images.load(path,check_existing=False)
rgb=[result.pixels[(32*sc.render.resolution_x+i*64+32)*4] for i in range(len(cases))]
print("AUTEUR_RESULT "+json.dumps(rgb))
`;
test('real CLI writes Type C IES exclusively; headless Blender renders distinct angular samples from the independent IES reader',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-photometry-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=join(dir,'fixture.json'),out=join(dir,'key.ies'),block=join(dir,'refused.ies'),script=join(dir,'probe.py'),proof=join(dir,'proof.exr');
  const run=o=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',o],{encoding:'utf8'});
  const invalid=s();invalid.checks[0].candelaCd+=50;
  writeFileSync(spec,JSON.stringify(invalid));
  const no=run(block);assert.equal(no.status,2,no.stderr);assert.ok(!existsSync(block));
  writeFileSync(spec,JSON.stringify(s()));
  const r=run(out);assert.equal(r.status,0,r.stderr);
  const data=readFileSync(out),receipt=JSON.parse(r.stdout);
  assert.equal(receipt.sha256,createHash('sha256').update(data).digest('hex'));
  assert.ok(data.toString('ascii').startsWith('IESNA:LM-63-2002\r\n'));
  const tokens=data.toString('ascii').split('TILT=NONE\r\n')[1].trim().split(/\s+/).map(Number);
  assert.deepEqual(tokens.slice(0,13),[1,-1,1,7,5,1,2,0,0,0,1,1,0]);
  assert.deepEqual(tokens.slice(13,25),[0,30,60,90,120,150,180,0,90,180,270,360]);
  assert.equal(tokens.length,60);
  assert.equal(run(out).status,1);assert.deepEqual(readFileSync(out),data);
  writeFileSync(script,py);
  const x=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',out,proof,JSON.stringify([[30,.001],[30,90],[60,180],[60,270],[150,90]])],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(x.error?.code==='ENOENT') return t.diagnostic('Blender not installed; file layout and exact angular math checked independently');
  assert.equal(x.status,0,x.stdout+'\n'+x.stderr);
  const m=x.stdout.split('\n').find(s=>s.startsWith('AUTEUR_RESULT '));
  assert.ok(m,x.stdout);const v=JSON.parse(m.slice('AUTEUR_RESULT '.length));
  assert.ok(v[0]>1,'unexpectedly no IES brightness: '+v);
  for(const [i,n] of [1200,500,400,100,0].entries())near(v[i]/v[0],n/1200,.002);
});

test('rotational IES preserves the same off-knot intensity around the lamp in Blender',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-photometry-symmetry-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const out=join(dir,'rotational.ies'),script=join(dir,'probe.py'),proof=join(dir,'proof.exr');
  const spec={...s(),horizontalDeg:[0],candelaCd:[[900,700,400,0,0,0,0]],
    checks:[{id:'one',verticalDeg:15,horizontalDeg:0,candelaCd:800,toleranceCd:.1},
      {id:'two',verticalDeg:75,horizontalDeg:0,candelaCd:200,toleranceCd:.1}]};
  const r=exportPhotometryIes(spec);
  assert.equal(r.report.symmetry,'rotational');assert.equal(r.report.horizontalSamples,1);
  writeFileSync(out,r.data);writeFileSync(script,py);
  // Check off-knot azimuths, not just 0/90/180/270. Older readers can incorrectly
  // lift a symmetric two-row profile mid-cell even though the knots are right.
  const cases=[.01,33,45,75,90,137,180,225,270,315,346,359.99].map(h=>[30,h]);
  cases.push([60,137]);
  const x=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',out,proof,JSON.stringify(cases)],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(x.error?.code!=='ENOENT'){
    assert.equal(x.status,0,x.stdout+'\n'+x.stderr);
    const m=x.stdout.split('\n').find(s=>s.startsWith('AUTEUR_RESULT '));
    assert.ok(m,x.stdout);const v=JSON.parse(m.slice('AUTEUR_RESULT '.length));
    assert.ok(v[0]>1);
    const cover=v.slice(0,-1);
    assert.ok(Math.max(...cover)/Math.min(...cover)-1<.002,'rotation changes forward intensity: '+JSON.stringify(cover));
    near(v.at(-1)/v[0],400/700,.002);
  }
  const tokens=r.data.toString('ascii').split('TILT=NONE\r\n')[1].trim().split(/\s+/).map(Number);
  assert.equal(tokens[4],7);
  assert.deepEqual(tokens.slice(20,27),[0,.001,90,180,270,359.999,360]);
  for(let n=0;n<7;n++)assert.deepEqual(tokens.slice(27+7*n,34+7*n),spec.candelaCd[0]);
});

test('real disconnected MCP discovers profile and turns one rated angle into fixture-aware receiver lux',{timeout:300000},async t=>{
  const id='auteur-photometry-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'photometry.profile'})).content[0].text,/angular candela web/);
  const r=await client.call('run',{code:'const p=photometry.profile('+JSON.stringify(s())+');const a=photometry.lux(p,'+
    JSON.stringify(lamp())+','+JSON.stringify([patch('key',2,30,0),patch('side',2,30,90)])+
    ');return [p.state,a.rows[0].predictedLux,a.rows[1].predictedLux,a.fixtureVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["modeled",300,125,null\]/);
});
