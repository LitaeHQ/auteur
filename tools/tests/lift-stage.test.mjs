import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/lift_stage.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';

const engine=install({GtaError:Error}), G=engine.globals.liftStage,L=makeLayout({GtaError:Error}).globals.setLayout;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const close=(a,b,tol=1e-8)=>Math.hypot(...a.map((v,k)=>v-b[k]))<tol;
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
const yaw=37,a=yaw*Math.PI/180, at=[20,31,2];
const world=([x,y,z])=>[at[0]+x*Math.cos(a)-y*Math.sin(a),at[1]+x*Math.sin(a)+y*Math.cos(a),at[2]+z];
const A=Math.cos(a),B=Math.sin(a);
const local=([x,y,z])=>[(x-at[0])*A+(y-at[1])*B,-(x-at[0])*B+(y-at[1])*A,z-at[2]];
function fixture(mode='curtain'){
  const anchors={deck:{pos:at,yawDeg:yaw},topMount:{from:'deck',offset:[-2.4,0,0],yawDeg:-24}};
  const assets={pedestal:{model:'plinth',source:'model',box:{min:[-.57,-.6,0],max:[.57,.6,.75]}},
    tray:{model:'tray',source:'model',box:{min:[-.36,-.28,-.04],max:[.36,.28,.16]}},
    glass:{model:'showglass',source:'model',box:{min:[-.13,-.1,0],max:[.13,.1,.36]}}};
  const props={lower:{asset:'pedestal',anchor:'deck',offset:[-2.4,0,0]},
    upper:{asset:'pedestal',anchor:'deck',offset:[2.4,0,.4],yawDeg:12},
    tray:{asset:'tray',anchor:'deck',offset:[-2.4,0,0],on:'lower',insetM:.05,yawDeg:17},
    glass:{asset:'glass',anchor:'topMount',offset:[.03,0,0],on:'tray',insetM:.04,yawDeg:8}};
  const keepOut=mode==='empty'?{}:mode==='beam'?{divider:{anchor:'deck',offset:[0,0,0],
    box:{min:[-.008,-2.8,0],max:[.008,2.8,1.37]}}}:mode==='overhead'?{canopy:{anchor:'deck',offset:[-2.4,0,0],
    box:{min:[-.8,-.72,1.47],max:[.8,.72,2.55]}}}:{divider:{anchor:'deck',offset:[0,0,0],
    box:{min:[-.006,-.40,0],max:[.006,.40,2.8]}}};
  const layout={anchors,assets,props,keepOut};
  const brief={anchor:'deck',role:'tray',volume:{min:[-3.3,-1.7,0],max:[3.3,1.7,2.7]},to:{support:'upper',at:[2.4,0],insetM:.07},clearanceM:.025};
  return {layout,brief};
}
function unhashed(h){
  const {sha256, ...rest}=h;
  return {...rest,sha256:fingerprint(rest)};
}
test('rotated fictional display changes support, detours around an exact thin reserve and reverses the complete carried stack',()=>{
  const {layout,brief}=fixture(), p=G.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.movedRoles,['tray','glass']);
  assert.ok(p.steps.length>=5);
  const h=G.handoff(p), forward=h.path;
  assert.equal(h.destination.props.tray.on,'upper');
  assert.equal(h.destination.props.glass.on,'tray');
  assert.equal(h.destination.props.glass.anchor,'topMount');
  assert.deepEqual(h.reverse,[...forward].reverse());
  near(forward[0][2],.79);near(forward.at(-1)[2],1.19);
  assert.ok(forward.some(x=>Math.abs(x[1])>.7));
  const A=L.plan(layout),B=L.plan(h.destination);
  for(const k of ['tray','glass'])assert.ok(close(
    local(B.marks[k].pos).map((v,i)=>v-local(A.marks[k].pos)[i]),[4.8,0,.4]));
  assert.deepEqual(A.marks.lower,B.marks.lower);assert.deepEqual(A.marks.upper,B.marks.upper);
  assert.equal(G.check(layout,brief,h).state,'checked');
  assert.equal(h.evidence.runtime,'blocked');assert.equal(h.evidence.physicalSupport,null);
  assert.equal(h.evidence.visualConfirmed,null);assert.ok(h.float32MaxPivotErrorM<.00001);
  assert.throws(()=>G.handoff({...p}),/original/);
});
test('independent dense SAT oracle sees no contact through the thin divider, but a rehashed chord violates a narrow time interval',()=>{
  const {layout,brief}=fixture(),p=G.plan(layout,brief),h=G.handoff(p);
  const range=(ps,u)=>{const a=ps.map(v=>v[0]*u[0]+v[1]*u[1]);return [Math.min(...a),Math.max(...a)];};
  const curtain=[[-.006,-.4],[.006,-.4],[.006,.4],[-.006,.4]],theta=17*Math.PI/180,C=Math.cos(theta),S=Math.sin(theta);
  const axes=[[1,0],[0,1],[C,S],[-S,C]];
  let samples=0;
  for(let i=1;i<h.path.length;i++){
    const a=h.path[i-1],b=h.path[i];
    for(let n=0;n<=2000;n++){
      const u=n/2000,x=a[0]+u*(b[0]-a[0]),y=a[1]+u*(b[1]-a[1]);
      const tray=[[-.36,-.28],[.36,-.28],[.36,.28],[-.36,.28]].map(([p,q])=>[x+p*C-q*S,y+p*S+q*C]);
      assert.ok(axes.some(axis=>{const [a,b]=range(tray,axis),[c,d]=range(curtain,axis);return Math.max(a-d,c-b)>brief.clearanceM-1e-7;}));
      samples++;
    }
  }
  assert.ok(samples>10000);
  const start=h.path[0],end=h.path.at(-1),z=h.path[1][2];
  h.path=[start,[...start.slice(0,2),z],[...end.slice(0,2),z],end];
  assert.equal(G.check(layout,brief,h).reason,'receiptChanged');
  const r=G.check(layout,brief,unhashed(h));
  assert.equal(r.reason,'continuousSweepBlocked');
  assert.equal(r.direction,'forward');assert.equal(r.obstruction.obstacle,'divider');
  assert.ok(r.obstruction.interval[0]>.25&&r.obstruction.interval[1]<.75);
});
test('full-width low virtual beam requires a higher carry band; immediately hitting the cap is inconclusive, not impossible',()=>{
  const {layout,brief}=fixture('beam'), p=G.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const h=G.handoff(p);
  assert.ok(h.path[1][2]>1.37+.025+.04);
  const small=G.plan(layout,{...brief,maxBands:1});
  assert.equal(small.state,'inconclusive');assert.equal(small.reason,'boundedSearchCutoff');
  const low=G.plan(layout,{...brief,volume:{...brief.volume,max:[3.3,1.7,1.77]}});
  assert.equal(low.state,'blocked');
  assert.ok(['endpointOrStackOutsideVolume','noCheckedTransferInSearch'].includes(low.reason),JSON.stringify(low));
});
test('too-small or moving support and a blocked vertical departure cannot be hidden behind a good landing',()=>{
  const {layout,brief}=fixture();
  const undersized=structuredClone(layout);undersized.props.upper.scale=.55;
  assert.equal(G.plan(undersized,brief).reason,'destinationLayout');
  assert.equal(G.plan(layout,{...brief,to:{support:'glass',at:[2.4,0]}}).reason,'destinationSupportWouldMove');
  const a=fixture('overhead'), p=G.plan(a.layout,a.brief);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.equal(p.reason,'noCheckedTransferInSearch',JSON.stringify(p));
  assert.ok(p.attempts.some(r=>r.reason==='liftBlocked'&&r.obstruction.role==='glass'));
  delete a.layout.props.glass;
  assert.equal(G.plan(a.layout,a.brief).state,'planned','root alone should fit under the canopy');
  const {layout:b,brief:t}=fixture('empty');
  const h=G.handoff(G.plan(b,t));h.reverse=h.reverse.slice(1);
  assert.equal(G.check(b,t,unhashed(h)).reason,'receiptDoesNotReplay');
  const stale=structuredClone(t);stale.travelMps=.7;
  assert.equal(G.check(b,stale,G.handoff(G.plan(b,t))).reason,'originalInputChanged');
  const nogetting={get role(){assert.fail('getter invoked');}};
  assert.throws(()=>G.plan(b,nogetting),/not getters/);
});
test('actual GLB stages both carried roles continuously and holds untouched furniture without replacing targets',()=>{
  const {layout,brief}=fixture(),p=G.plan(layout,brief),h=G.handoff(p), bytes=engine.bytes(p);
  assert.equal(sha(bytes),h.proxySha256);
  assert.equal(bytes.toString('ascii',0,4),'glTF');assert.equal(bytes.readUInt32LE(4),2);
  const n=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+n));
  const tracks=doc.animations[0].channels;
  assert.deepEqual([...new Set(tracks.map(r=>doc.nodes[r.target.node].name))].sort(),['glass','tray']);
  for(const role of ['tray','glass']){
    const t=h.proxyScene.props.find(x=>x.id===role), half=h.path.length;
    assert.ok(close(t.keys[0].pos,t.keys.at(-1).pos));
    assert.deepEqual(t.keys[half-1].pos,t.keys[half].pos);
    assert.ok(t.keys[half].atS>t.keys[half-1].atS);
    assert.ok(t.keys[2].pos[2]>t.keys[0].pos[2]);
  }
});
test('CLI round trips exact source, destination and native proxy file, and rejects substitution or overwrite',async()=>{
  const {layout,brief}=fixture(), dir=await mkdtemp(join(tmpdir(),'lift-stage-test-'));
  try{
    const input=join(dir,'input.json'),out=join(dir,'output'),cli=files('export-lift-stage.mjs');
    await writeFile(input,JSON.stringify({layout,brief}));
    const made=JSON.parse((await exec(process.execPath,[cli,'plan',input,out])).stdout);
    assert.equal(made.state,'exported-virtual-transfer');
    assert.equal(made.proxySha256,sha(await readFile(join(out,'virtual-transfer.glb'))));
    const review=JSON.parse((await exec(process.execPath,[cli,'check',input,out])).stdout);
    assert.equal(review.state,'checked');assert.equal(review.artifactsChecked,3);
    await assert.rejects(exec(process.execPath,[cli,'plan',input,out]),/already exists/);
    await writeFile(join(out,'virtual-transfer.glb'),'not a GLB');
    await assert.rejects(exec(process.execPath,[cli,'check',input,out]),/does not match exact replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('real disconnected MCP discovers and runs novel virtual lift/reverse/handoff without addon requests',{timeout:45_000},async()=>{
  const nonce='auteur-offline-lift-'+randomUUID(),{layout,brief}=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const a='+JSON.stringify(layout)+';const b='+JSON.stringify(brief)+';const p=liftStage.plan(a,b);const h=liftStage.handoff(p);const c=liftStage.check(a,b,h);return {steps:p.steps.map(x=>x.phase),roles:p.movedRoles,support:h.destination.props.tray.on,replay:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    const o=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(o.roles,['tray','glass']);assert.equal(o.steps[0],'lift');assert.equal(o.steps.at(-1),'settle');
    assert.equal(o.support,'upper');assert.equal(o.replay,'checked');assert.equal(o.runtime,'blocked');
    const d=await call('run',{code:api.find(x=>x.name==='liftStage.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});

test('headless Blender independently samples imported transit, destination hold and inverse while both supports stay fixed',{timeout:45000},async t=>{
  const {layout,brief}=fixture(), p=G.plan(layout,brief), h=G.handoff(p), dir=await mkdtemp(join(tmpdir(),'lift-stage-blender-'));
  try{
    const glb=join(dir,'transfer.glb'), data=join(dir,'receipt.json'), script=join(dir,'observe.py');
    await writeFile(glb,engine.bytes(p));await writeFile(data,JSON.stringify(h));
    const commands=[
      'import bpy,json,sys,math',
      'from mathutils import Vector',
      'glb,record=sys.argv[-2:]',
      'd=json.load(open(record))',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'scene=bpy.context.scene',
      'scene.render.fps=24',
      'scene.render.fps_base=1',
      'bpy.ops.import_scene.gltf(filepath=glb)',
      'def sample(keys,t):',
      '    if t >= keys[-1]["atS"]: return Vector(keys[-1]["pos"])',
      '    for x,y in zip(keys,keys[1:]):',
      '        if x["atS"] <= t <= y["atS"]:',
      '            u=(t-x["atS"])/(y["atS"]-x["atS"])',
      '            return Vector(x["pos"]).lerp(Vector(y["pos"]),u)',
      '    return Vector(keys[0]["pos"])',
      'times=[0.0,d["turnaround"]["atS"],d["turnaround"]["holdUntilS"],d["durationS"]]',
      'root=next(k for k in d["proxyScene"]["props"] if k["id"]=="tray")["keys"]',
      'times.extend((a["atS"]+b["atS"])/2 for a,b in zip(root,root[1:]))',
      'for at in times:',
      '    t=at*24',
      '    scene.frame_set(math.floor(t),subframe=t-math.floor(t))',
      '    for v in d["proxyScene"]["props"]:',
      '        o=bpy.data.objects[v["id"]]',
      '        assert o.type=="MESH"',
      '        assert (o.matrix_world.translation-sample(v["keys"],at)).length < 0.00015,(at,v["id"],o.matrix_world.translation,sample(v["keys"],at))',
      'print("LIFT_STAGE_SAMPLE_COUNT",len(times))',
    ].join('\n');
    await writeFile(script,commands);
    let output;
    try{
      output=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',glb,data],
        {timeout:30000,env:{...process.env,HOME:dir}});
    }catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; raw GLB and CLI checked');return;}throw e;}
    assert.match(output.stdout,/LIFT_STAGE_SAMPLE_COUNT [1-9][0-9]/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
