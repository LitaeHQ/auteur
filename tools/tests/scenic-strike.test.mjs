import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/scenic_strike.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';
import {install as makeLift} from '../../mcp/lang/modules/lift_stage.mjs';

const engine=install({GtaError:Error}),U=engine.globals.scenicStrike,L=makeLayout({GtaError:Error}).globals.setLayout,
  T=makeLift({GtaError:Error}).globals.liftStage;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
function fixture(){
  const anchors={deck:{pos:[17,32,1],yawDeg:33},labelDatum:{from:'deck',offset:[-2.2,.15,0],yawDeg:-24}};
  const assets={
    wide:{model:'wide',source:'model',box:{min:[-.62,-.52,0],max:[.62,.52,.65]}},
    narrow:{model:'narrow',source:'model',box:{min:[-.28,-.26,0],max:[.28,.26,.38]}},
    tray:{model:'tray',source:'model',box:{min:[-.44,-.34,0],max:[.44,.34,.23]}},
    label:{model:'label',source:'model',box:{min:[-.13,-.11,0],max:[.13,.11,.44]}},
  };
  const props={pedestal:{asset:'wide',anchor:'deck',offset:[-2.2,0,0]},
    wideBed:{asset:'wide',anchor:'deck',offset:[2.15,.66,.23],yawDeg:-10},
    narrowBed:{asset:'narrow',anchor:'deck',offset:[1.65,-1.15,.12],yawDeg:-17},
    tray:{asset:'tray',anchor:'deck',offset:[-2.2,0,0],on:'pedestal',yawDeg:11,insetM:.045},
    label:{asset:'label',anchor:'labelDatum',offset:[0,0,0],on:'tray',yawDeg:19,insetM:.025}};
  return {layout:{anchors,assets,props},brief:{anchor:'deck',volume:{min:[-3.3,-2.05,0],max:[3.35,2.4,2.8]},
    items:{label:{slots:['wide','narrow']},tray:{slots:['wide','narrow']}},
    slots:{wide:{support:'wideBed',at:[2.15,.66],insetM:.03},narrow:{support:'narrowBed',at:[1.65,-1.15],insetM:.04}},
    clearanceM:.025,pauseS:.25,turnaroundS:.75}};
}
function unhashed(r){const {sha256, ...p}=r;return {...p,sha256:fingerprint(p)};}
function decode(b){
  assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
  return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
}
const one=(b,name,slot)=>({anchor:b.anchor,role:name,volume:b.volume,to:b.slots[slot],
  clearanceM:b.clearanceM,travelMps:.85,holdS:.1,maxBands:44});

test('novel virtual set strike backtracks a greedy parking choice and uses new occupancy for each exposed leaf',()=>{
  const {layout,brief}=fixture(), p=U.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.sequence,[{role:'label',slot:'narrow'},{role:'tray',slot:'wide'}]);
  assert.ok(p.stats.backtracks>0);assert.ok(p.stats.trials>=4);
  assert.ok(p.attempts.some(x=>x.role==='tray'&&x.slot==='narrow'&&x.reason==='destinationLayout'));
  const early=T.plan(layout,one(brief,'label','wide'));
  assert.equal(early.state,'planned'); // Greedy choice by itself is not bad.
  const stuck=T.plan(T.handoff(early).destination,one(brief,'tray','narrow'));
  assert.equal(stuck.reason,'destinationLayout');
  const h=U.handoff(p), source=L.plan(layout), final=L.plan(h.destination);
  assert.deepEqual(h.prerequisites,{label:[],tray:['label']});
  assert.equal(final.marks.label.on,'narrowBed');assert.equal(final.marks.tray.on,'wideBed');
  for(const name of ['pedestal','wideBed','narrowBed'])assert.deepEqual(source.marks[name],final.marks[name]);
  assert.equal(U.check(layout,brief,h).state,'checked');assert.equal(h.evidence.runtime,'blocked');
  assert.equal(h.evidence.physicalSupport,null);assert.equal(h.evidence.visualConfirmed,null);
  assert.deepEqual(U.step(p,0).path,h.operations[0].transfer.path);
  assert.throws(()=>U.step({...p},0),/original/);
});
test('refuses a missing supported descendant, circular manual order and aliasing parking slots before planning',()=>{
  const a=fixture();delete a.brief.items.label;
  const r=U.plan(a.layout,a.brief);
  assert.equal(r.reason,'unassignedSupportedDescendant');assert.equal(r.descendant,'label');
  const b=fixture();b.brief.items.label.after=['tray'];
  assert.equal(U.plan(b.layout,b.brief).reason,'supportOrRequiredOrderCycle');
  const c=fixture();c.brief.slots.narrow={...c.brief.slots.wide};
  assert.equal(U.plan(c.layout,c.brief).reason,'aliasedParkingSlots');
  const d=fixture();d.brief.slots.wide.support='tray';
  assert.equal(U.plan(d.layout,d.brief).reason,'slotSupportIsBeingStruck');
});
test('independent forward/reverse check binds each exact prior set and rejects reordered or rehashed transplants',()=>{
  const {layout,brief}=fixture(),p=U.plan(layout,brief),h=U.handoff(p);
  assert.deepEqual(h.inverse.map(x=>x.role),['tray','label']);
  assert.equal(h.operations[0].afterSha256,h.operations[1].beforeSha256);
  assert.equal(h.inverse[0].fromSha256,h.destinationSha256);
  assert.equal(h.inverse[0].toSha256,h.inverse[1].fromSha256);
  assert.equal(h.inverse[1].toSha256,h.sourceSha256);
  let live=layout;
  for(const o of h.operations){
    assert.equal(fingerprint(live),o.beforeSha256);
    assert.deepEqual(T.check(live,one(brief,o.role,o.slot),o.transfer).forward,'checked');
    live=o.transfer.destination;
  }
  assert.equal(fingerprint(live),h.destinationSha256);
  const x=structuredClone(h);x.operations.reverse();
  assert.equal(U.check(layout,brief,x).reason,'receiptChanged');
  assert.equal(U.check(layout,brief,unhashed(x)).reason,'unofferedOrNonLeafMove');
  const y=structuredClone(h);y.operations[1].beforeSha256=y.operations[0].beforeSha256;
  assert.equal(U.check(layout,brief,unhashed(y)).reason,'forwardSnapshotChanged');
  const z=structuredClone(h);z.inverse.reverse();
  assert.equal(U.check(layout,brief,unhashed(z)).reason,'receiptDoesNotReplay');
});
test('bounded state result is distinct from a genuinely unsatisfied offered slot assignment',()=>{
  const {layout,brief}=fixture();
  const a=U.plan(layout,{...brief,maxStates:1});
  assert.equal(a.state,'inconclusive');assert.equal(a.reason,'stateBudget');
  brief.items.label.slots=['wide'];
  const b=U.plan(layout,brief);
  assert.equal(b.state,'blocked');assert.equal(b.reason,'noCompleteAssignmentAndOrder');
});
test('one GLB contains sequential extraction, untouched other props, held parking, and closing inverse',()=>{
  const {layout,brief}=fixture(),p=U.plan(layout,brief), h=U.handoff(p),bin=engine.bytes(p);
  assert.equal(sha(bin),h.proxySha256);
  const glb=decode(bin), ids=[...new Set(glb.animations[0].channels.map(c=>glb.nodes[c.target.node].name))].sort();
  assert.deepEqual(ids,['label','tray']);
  assert.deepEqual(h.timeline.map(x=>[x.role,x.direction]),[['label','park'],['tray','park'],['tray','restore'],['label','restore']]);
  assert.ok(h.timeline.every((x,k)=>k===0||x.atS>=h.timeline[k-1].endS));
  assert.ok(Math.abs(h.inverseAtS-h.parkedAtS-.75)<1e-4);
  for(const v of h.proxyScene.props){
    if(ids.includes(v.id)){
      assert.deepEqual(v.keys[0].pos.map(x=>+x.toFixed(5)),v.keys.at(-1).pos.map(x=>+x.toFixed(5)));
      assert.ok(v.keys.length>=8);
    }else assert.equal(v.keys.length,1);
  }
});
test('headless Blender independently samples handoff holds, scheduled lift/settle, and exact return of both staged pieces',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scenic-strike-blender-'));
  try{
    const f=fixture(),p=U.plan(f.layout,f.brief),h=U.handoff(p),glb=join(dir,'strike.glb'),rec=join(dir,'handoff.json'),script=join(dir,'verify.py');
    await writeFile(glb,engine.bytes(p));await writeFile(rec,JSON.stringify(h));
    const statements=[
      'import bpy,json,sys,math',
      'from mathutils import Vector',
      'p,receipt=sys.argv[-2:]',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'scene=bpy.context.scene',
      'scene.render.fps=24',
      'scene.render.fps_base=1',
      'bpy.ops.import_scene.gltf(filepath=p)',
      'h=json.load(open(receipt))',
      'def sample(keys,t):',
      '    if t >= keys[-1]["atS"]: return Vector(keys[-1]["pos"])',
      '    for x,y in zip(keys,keys[1:]):',
      '        if x["atS"] <= t <= y["atS"]:',
      '            u=(t-x["atS"])/(y["atS"]-x["atS"])',
      '            return Vector(x["pos"]).lerp(Vector(y["pos"]),u)',
      '    return Vector(keys[0]["pos"])',
      'times=[0.0,h["durationS"],(h["parkedAtS"]+h["inverseAtS"])/2]',
      'times.extend((r["atS"]+r["endS"])/2 for r in h["timeline"])',
      'for at in times:',
      '    t=at*24',
      '    scene.frame_set(math.floor(t),subframe=t-math.floor(t))',
      '    for v in h["proxyScene"]["props"]:',
      '        o=scene.objects[v["id"]]',
      '        assert o.type=="MESH"',
      '        assert (o.matrix_world.translation-sample(v["keys"],at)).length < .00015,(at,v["id"],o.matrix_world.translation,sample(v["keys"],at))',
      'print("STRIKE_INDEPENDENT_TIMES",len(times))',
    ].join('\n');await writeFile(script,statements);
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',glb,rec],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; raw artifact and exact route checked');return;}throw e;}
    assert.match(r.stdout,/STRIKE_INDEPENDENT_TIMES 7/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('CLI round trips native whole scene proxy and chained receipt, refuses changed destination and overwrite',async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),'scenic-strike-test-'));
  try{
    const file=join(dir,'source.json'),out=join(dir,'output'),cli=files('export/export-scenic-strike.mjs');
    await writeFile(file,JSON.stringify(f));
    await exec(process.execPath,[cli,'plan',file,out]);
    const r=JSON.parse((await exec(process.execPath,[cli,'check',file,out])).stdout);
    assert.equal(r.state,'checked');assert.equal(r.artifactsChecked,3);
    await assert.rejects(exec(process.execPath,[cli,'plan',file,out]),/already exists/);
    await writeFile(join(out,'destination.layout.json'),'{}');
    await assert.rejects(exec(process.execPath,[cli,'check',file,out]),/does not match replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh disconnected public MCP discovers staged choices, replays both directions and checks runnable example',{timeout:300000},async()=>{
  const nonce='auteur-offline-strike-'+randomUUID(),{layout,brief}=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const a='+JSON.stringify(layout)+';const b='+JSON.stringify(brief)+';const p=scenicStrike.plan(a,b);const s=scenicStrike.step(p,0);const h=scenicStrike.handoff(p);const c=scenicStrike.check(a,b,h);return {first:s.role,slot:s.slot,rest:h.inverse.map(x=>x.role),check:c.state,reverse:c.reverse,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {first:'label',slot:'narrow',rest:['tray','label'],check:'checked',reverse:'checked',runtime:'blocked'});
    const d=await call('run',{code:api.find(x=>x.name==='scenicStrike.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
