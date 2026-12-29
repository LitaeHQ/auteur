import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/turn_stage.mjs';
import {api as proxyApi,install as proxy} from '../../mcp/lang/modules/proxy_glb.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';

const engine=install({GtaError:Error}), U=engine.globals.turnStage,L=makeLayout({GtaError:Error}).globals.setLayout;
const enc=proxy({GtaError:Error}), P=enc.globals.proxyGlb;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const approx=(a,b,tol=1e-8)=>assert.ok(Math.hypot(...a.map((v,k)=>v-b[k]))<tol,a+' != '+b);
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
const yaw=37,a=yaw*Math.PI/180, at=[20,31,2];
const world=([x,y,z])=>[at[0]+x*Math.cos(a)-y*Math.sin(a),at[1]+x*Math.sin(a)+y*Math.cos(a),at[2]+z];
function fixture(mode='gate'){
  const anchors={deck:{pos:at,yawDeg:yaw},glassDatum:{from:'deck',offset:[-2.42,.73,0],yawDeg:24}};
  const assets={table:{model:'display',source:'model',box:{min:[-1.10,-.23,-.025],max:[1.1,.23,.7]}},
    glass:{model:'glass',source:'model',box:{min:[-.1,-.07,0],max:[.1,.07,.45]}}};
  const props={table:{asset:'table',anchor:'deck',offset:[-2.3,0,.03],yawDeg:90},
    glass:{asset:'glass',anchor:'glassDatum',offset:[0,0,0],yawDeg:62,on:'table',insetM:.025}};
  let keepOut={
    lower:{anchor:'deck',offset:[0,0,0],box:{min:[-.08,-2.4,-1],max:[.08,-.46,2]}},
    upper:{anchor:'deck',offset:[0,0,0],box:{min:[-.08,.46,-1],max:[.08,2.4,2]}},
  };
  const brief={anchor:'deck',role:'table',floor:{min:[-4,-2.1],max:[4,2.1]},goal:{at:[2.3,0],yawDeg:90},
    pockets:{front:[-1.26,0],back:[1.26,0]},headings:[0,45,135,180,270],clearanceM:.03};
  if(mode==='needle'||mode==='bare'){
    const a=37.173*Math.PI/180;
    props.table.offset=[0,0,.03];props.table.yawDeg=0;delete props.glass;
    assets.table.box.min[1]=-.003;assets.table.box.max[1]=.003;
    keepOut=mode==='bare'?{}:{needle:{anchor:'deck',offset:[Math.cos(a),Math.sin(a),0],
      box:{min:[-.004,-.004,0],max:[.004,.004,.8]}}};
    brief.goal={at:[0,0],yawDeg:90};brief.headings=[];brief.pockets={};brief.clearanceM=.001;
  }
  return {layout:{anchors,assets,props,keepOut},brief};
}
function unhashed(r){const {sha256, ...p}=r;return {...p,sha256:fingerprint(p)};}
function decode(b){
  assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
  return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
}
test('rotated stage routes a long asymmetric display through a narrow gate while preserving the rigid off-pivot child',()=>{
  const {layout,brief}=fixture(), p=U.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.steps.map(s=>s.kind),['turn','slide','turn']);
  assert.ok(p.steps[1].from.yawDeg===0||p.steps[1].from.yawDeg===180,p.steps[1].from.yawDeg);
  assert.deepEqual(p.movedRoles,['table','glass']);
  const h=U.handoff(p), v=L.plan(h.destination);
  approx(v.marks.table.pos,world([2.3,0,.03]));
  approx(v.marks.glass.pos,v.marks.table.pos.map((v,i)=>v+L.plan(layout).marks.glass.pos[i]-L.plan(layout).marks.table.pos[i]));
  assert.equal(v.marks.glass.on,'table');assert.equal(h.evidence.runtime,'blocked');
  assert.equal(h.evidence.physicalSupport,null);assert.equal(U.check(layout,brief,h).state,'checked');
  const glb=decode(engine.bytes(p)), table=glb.nodes.find(x=>x.name==='table'), glass=glb.nodes.findIndex(x=>x.name==='glass');
  assert.deepEqual(table.children,[glass]);assert.ok(!glb.scenes[0].nodes.includes(glass));
  assert.ok(glb.animations[0].channels.every(x=>glb.nodes[x.target.node].name==='table'));
  assert.equal(sha(engine.bytes(p)),h.proxySha256);
});
test('an offset doorway needs authored intermediate pockets; straight endpoints and aligned headings cannot substitute',()=>{
  const {layout,brief}=fixture();
  layout.keepOut.lower.box.max[1]=.44;layout.keepOut.upper.box.min[1]=1.36;
  const empty=U.plan(layout,{...brief,pockets:{}});
  assert.equal(empty.state,'blocked',JSON.stringify(empty));
  brief.pockets={left:[-1.42,.90],right:[1.42,.90]};
  const p=U.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.ok(p.steps.filter(s=>s.kind==='slide').length>=3);
  assert.ok(p.steps.some(s=>s.kind==='slide'&&s.from.at[0]<0&&s.to.at[0]>0));
  assert.equal(U.check(layout,brief,U.handoff(p)).state,'checked');
});
test('sub-degree hidden needle contacts between two valid angled endpoints, without relying on angular samples',()=>{
  const f=fixture('needle'), safe=fixture('bare'), good=U.plan(safe.layout,safe.brief);
  assert.equal(good.state,'planned',JSON.stringify(good));
  const p=U.plan(f.layout,f.brief);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  const trace=p.failures.find(x=>x.reason==='turnSweep'&&x.against==='needle');
  assert.ok(trace,JSON.stringify(p));assert.ok(trace.anglesDeg[0]>35&&trace.anglesDeg[1]<40);
  // An independent dense centerline-to-needle oracle finds multiple sub-degree hits
  // while a naive endpoint-only, or 10-degree sampling strategy sees none.
  const phi=37.173*Math.PI/180,needle=[Math.cos(phi),Math.sin(phi)];
  const near=theta=>Math.abs(-needle[0]*Math.sin(theta)+needle[1]*Math.cos(theta))<.003;
  assert.ok(Array.from({length:10},(_,i)=>i*Math.PI/18).every(x=>!near(x)));
  assert.ok(Array.from({length:901},(_,i)=>i*Math.PI/1800).filter(near).length>=2);
  const a=U.handoff(good);a.specSha256=fingerprint(f);
  assert.equal(U.check(f.layout,f.brief,unhashed(a)).obstruction.against,'needle');
});
test('rejects a fake combined rotation and travel, insufficient angle catalog and graph cutoffs',()=>{
  const f=fixture(),p=U.plan(f.layout,f.brief),h=U.handoff(p);
  assert.equal(U.plan(f.layout,{...f.brief,headings:[]}).state,'blocked');
  assert.equal(U.plan(f.layout,{...f.brief,maxChecks:1}).reason,'graphCheckBudget');
  h.steps=[{kind:'slide',from:h.steps[0].from,to:{...h.steps[1].to,yawDeg:45}}];
  assert.equal(U.check(f.layout,f.brief,h).reason,'receiptChanged');
  assert.equal(U.check(f.layout,f.brief,unhashed(h)).reason,'notAContinuousSlideOrPivot');
  const stale=structuredClone(f.brief);stale.travelMps=.75;
  assert.equal(U.check(f.layout,stale,U.handoff(p)).reason,'sourceChanged');
});
const nested=()=>({format:'auteur.proxy-scene/1',name:'Nested proxy test',
  assets:{box:{min:[-.1,-.1,0],max:[.1,.1,.25]}},props:[
    {id:'root',asset:'box',keys:[{atS:0,pos:[1,2,0],rotDeg:[0,0,0]},{atS:2,pos:[1,2,0],rotDeg:[0,0,90]}]},
    {id:'child',parent:'root',asset:'box',keys:[{atS:0,pos:[2,0,0],rotDeg:[0,0,90]}]},
    {id:'leaf',parent:'child',asset:'box',keys:[{atS:0,pos:[1,0,1]}]},
  ]});
test('existing unparented GLB bytes are unchanged; optional exact hierarchy rejects missing parents, cameras, self-links and cycles',()=>{
  const old=Function('proxyGlb',proxyApi[0].example)(P);
  assert.equal(sha(enc.binary(old)),'ca63feb72d7d71651c467f621832c8d02bc1e65baa4c3b3dfe3497d6572ebe26');
  const scene=nested(), plan=P.plan(scene), n=decode(enc.binary(plan));
  assert.equal(P.key(plan,'leaf',0).coordinateSpace,'parent-local');
  assert.equal(P.key(plan,'leaf',0).parent,'child');
  assert.equal(P.key(plan,'root',0).coordinateSpace,undefined);
  assert.deepEqual(n.scenes[0].nodes,[0]);assert.deepEqual(n.nodes[0].children,[1]);assert.deepEqual(n.nodes[1].children,[2]);
  assert.deepEqual(n.nodes[2].translation,[1,1,0]);
  for(const name of ['nonexistent','child','leaf','camera1']){
    const b=nested();b.props[1].parent=name;
    b.cameras=[{id:'camera1',fov:48,keys:[{atS:0,pos:[0,-4,1],target:[0,0,1]}]}];
    assert.throws(()=>P.plan(b),/parent/);
  }
  const b=nested();b.props.reverse();
  assert.equal(decode(enc.binary(P.plan(b))).scenes[0].nodes[0],2);
});
test('headless Blender composes grandchild local motion and a real TurnStage rigid pivot through actual interpolation',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'turn-stage-blender-'));
  try{
    const f=fixture(),p=U.plan(f.layout,f.brief),h=U.handoff(p),a=join(dir,'turn.glb'),b=join(dir,'nested.glb'),receipt=join(dir,'handoff.json'),script=join(dir,'verify.py');
    await writeFile(a,engine.bytes(p));await writeFile(b,enc.binary(P.plan(nested())));await writeFile(receipt,JSON.stringify(h));
    const statements=[
      'import bpy,json,sys,math',
      'from mathutils import Vector',
      'scene1,scene2,receipt=sys.argv[-3:]',
      'def new(p):',
      '    bpy.ops.wm.read_factory_settings(use_empty=True)',
      '    scene=bpy.context.scene',
      '    scene.render.fps=24',
      '    scene.render.fps_base=1',
      '    bpy.ops.import_scene.gltf(filepath=p)',
      '    return scene',
      'def at(scene,t):',
      '    f=t*24',
      '    scene.frame_set(math.floor(f),subframe=f-math.floor(f))',
      'scene=new(scene2); at(scene,1.0)',
      'C=math.sqrt(.5)',
      'v=scene.objects["leaf"].matrix_world.translation',
      'assert (v-Vector((1+C,2+3*C,1))).length < .00004, v',
      'scene=new(scene1)',
      'h=json.load(open(receipt))',
      'root=scene.objects["table"]; child=scene.objects["glass"]',
      'assert child.parent is root',
      'keys=next(p["keys"] for p in h["proxyScene"]["props"] if p["id"]=="table")',
      'offs=Vector(next(p["keys"][0]["pos"] for p in h["proxyScene"]["props"] if p["id"]=="glass"))',
      'n=0',
      'for x,y in zip(keys,keys[1:]):',
      '    if abs(x["rotDeg"][2]-y["rotDeg"][2]) < 0.001: continue',
      '    t=(x["atS"]+y["atS"])/2; at(scene,t)',
      '    start=x["rotDeg"][2]; delta=((y["rotDeg"][2]-start+180)%360)-180',
      '    z=math.radians(start+delta/2); C,S=math.cos(z),math.sin(z)',
      '    expected=Vector((x["pos"][0]+C*offs.x-S*offs.y,x["pos"][1]+S*offs.x+C*offs.y,x["pos"][2]+offs.z))',
      '    assert (child.matrix_world.translation-expected).length < .0001,(t,child.matrix_world.translation,expected)',
      '    n+=1',
      'assert n>=4',
      'print("RIGID_MIDPOINTS",n)',
    ].join('\n');await writeFile(script,statements);
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',a,b,receipt],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; raw schema and exact route checked');return;}throw e;}
    assert.match(r.stdout,/RIGID_MIDPOINTS \d+/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('portable CLI regenerates exactly selected endpoint and hierarchical proxy and rejects a replaced file',async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),'turn-stage-test-'));
  try{
    const file=join(dir,'source.json'),out=join(dir,'output'),cli=files('export/export-turn-stage.mjs');
    await writeFile(file,JSON.stringify(f));
    await exec(process.execPath,[cli,'plan',file,out]);
    const r=JSON.parse((await exec(process.execPath,[cli,'check',file,out])).stdout);
    assert.equal(r.state,'checked');assert.equal(r.artifactsChecked,3);
    await assert.rejects(exec(process.execPath,[cli,'plan',file,out]),/already exists/);
    await writeFile(join(out,'scenic-turn.glb'),'not the proxy');
    await assert.rejects(exec(process.execPath,[cli,'check',file,out]),/does not match exact replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh disconnected public MCP discovers and replays gate turn and benchmark help example',{timeout:300000},async()=>{
  const nonce='auteur-offline-turn-'+randomUUID(),{layout,brief}=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const a='+JSON.stringify(layout)+';const b='+JSON.stringify(brief)+';const p=turnStage.plan(a,b);const q=turnStage.handoff(p);const c=turnStage.check(a,b,q);return {steps:p.steps.map(x=>x.kind),parent:q.proxyScene.props.find(x=>x.id==="glass").parent,replay:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{steps:['turn','slide','turn'],parent:'table',replay:'checked',runtime:'blocked'});
    const d=await call('run',{code:api.find(x=>x.name==='turnStage.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
