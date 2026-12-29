import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {api,install} from '../../mcp/lang/modules/set_dress.mjs';
import {install as makeLayout} from '../../mcp/lang/modules/set_layout.mjs';

const engine=install({GtaError:Error}), U=engine.globals.setDress,L=makeLayout({GtaError:Error}).globals.setLayout;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const files=name=>fileURLToPath(new URL('../'+name,import.meta.url));
const yaw=33, a=yaw*Math.PI/180;
const world=([x,y,z])=>[17+x*Math.cos(a)-y*Math.sin(a),32+x*Math.sin(a)+y*Math.cos(a),1+z];
const approx=(a,b,tol=1e-8)=>assert.ok(Math.hypot(...a.map((v,k)=>v-b[k]))<tol,a+' != '+b);
function fixture(){
  const layout={anchors:{deck:{pos:[17,32,1],yawDeg:yaw}},assets:{
    crate:{model:'crate',source:'model',box:{min:[-.31,-.23,-.04],max:[.31,.23,.7]}},
    plant:{model:'plant',source:'estimate',box:{min:[-.18,-.16,0],max:[.18,.16,.51]}},
  },props:{control:{asset:'crate',anchor:'deck',offset:[-2.2,1.85,.04],yawDeg:31}},clearanceM:.015};
  const brief={anchor:'deck',seed:'green-room',grid:{stepM:.46,jitter:.28},clearanceM:.027,spacingM:.52,
    zones:{north:{polygon:[[-3.4,.15],[-.2,.30],[-.55,2.1],[-3.25,2.6]],z:0,count:3,uses:['crate','plant'],fill:[.105,.22]},
      south:{polygon:[[.15,-2.6],[3.3,-2.5],[3.5,-.35],[.25,-.2]],z:.08,count:3,uses:['crate','plant'],fill:[.041,.16]}},
    stocks:{crate:{asset:'crate',headings:[0,34,75],minCount:2,maxCount:2,colour:'#d18e42'},
      plant:{asset:'plant',headings:[11,52],minCount:4,maxCount:4,colour:'#8fbd71'}},
    lanes:{release:{path:[[-3.4,0],[.5,.1],[3.5,0]],radiusM:.47,z:[0,1.8]}}};
  return {layout,brief};
}
function tight(yawDeg){
  const q=fixture();
  q.layout.assets.long={model:'long',source:'model',box:{min:[-.46,-.20,0],max:[.46,.20,.6]}};
  q.brief.grid={stepM:.9,origin:[-.45,.31],jitter:0};q.brief.spacingM=0;
  q.brief.stocks={long:{asset:'long',headings:[yawDeg],minCount:1,maxCount:1}};
  q.brief.zones={single:{polygon:[[-.58,.25],[.58,.25],[.58,1.35],[-.58,1.35]],z:0,count:1,uses:['long']}};
  q.brief.lanes={service:{path:[[-.55,0],[.55,0]],radiusM:.38,z:[0,1.8]}};
  return q;
}
function decode(b){
  assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
  return JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
}
const unhashed=r=>{const {sha256, ...p}=r;return {...p,sha256:fingerprint(p)};};
test('real held-out dressing uses one shared stock inventory, keeps the fixed control and covers two irregular floor patches',()=>{
  const {layout,brief}=fixture(), p=U.plan(layout,brief);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.zones.map(r=>[r.zone,r.count]),[['north',3],['south',3]]);
  assert.deepEqual(p.stocks.map(x=>[x.stock,x.count]),[['crate',2],['plant',4]]);
  const h=U.handoff(p), before=L.plan(layout), after=L.plan(h.layout);
  assert.deepEqual(before.marks.control,after.marks.control);
  for(const z of p.zones)assert.ok(z.fill>=z.requiredFill[0]&&z.fill<=z.requiredFill[1]);
  assert.ok(p.rejections.laneInterference>0&&p.rejections.outsidePlot>0);
  assert.ok(p.lanes[0].witness.marginM>0);
  for(const x of h.placements)approx(after.marks[x.role].pos,world(x.at));
  assert.equal(U.check(layout,brief,h).state,'checked');
  assert.equal(h.evidence.runtime,'blocked');assert.equal(h.evidence.physicalSupport,null);assert.equal(h.evidence.visualConfirmed,null);
  assert.equal(U.plan(layout,brief).sha256,p.sha256);
  const next=U.plan(layout,{...brief,seed:'green-room-2'});
  assert.equal(next.state,'planned',JSON.stringify(next));assert.notDeepEqual(next.placements.map(v=>v.at),p.placements.map(v=>v.at));
  assert.deepEqual(next.stocks,p.stocks);
});
test('a sole lattice center is outside the aisle but its rotated footprint intrudes and is refused',()=>{
  const a=tight(0),b=tight(90);
  const p=U.plan(a.layout,a.brief);
  assert.equal(p.state,'planned',JSON.stringify(p));approx(p.placements[0].at,[0,.76,0]);
  assert.ok(.76>.38+.027);
  const r=U.plan(b.layout,b.brief);
  assert.equal(r.state,'blocked',JSON.stringify(r));assert.equal(r.reason,'noCompleteFiniteArrangement');
  assert.equal(r.viable.single,0);assert.ok(r.rejections.laneInterference>0);
  const q=tight(0);q.layout.props.control.offset=[0,.18,.04];
  const blocked=U.plan(q.layout,q.brief);
  assert.equal(blocked.reason,'existingPropBlocksReservedLane');assert.equal(blocked.role,'control');
});
test('shared stock shortage, actual impossible fill, distinct search bounds and falsified addresses all fail without a partial set',()=>{
  const q=fixture();q.brief.stocks.plant.minCount=2;q.brief.stocks.plant.maxCount=3;
  const r=U.plan(q.layout,q.brief);assert.equal(r.reason,'inventoryCapacity');assert.throws(()=>U.handoff(r),/original/);
  const a=fixture();a.brief.zones.north.fill=[.24,.35];
  assert.equal(U.plan(a.layout,a.brief).reason,'noCompleteFiniteArrangement');
  const b=fixture();b.brief.maxCatalogue=2;assert.equal(U.plan(b.layout,b.brief).reason,'catalogueBudget');
  const c=fixture();c.brief.maxStates=1;assert.equal(U.plan(c.layout,c.brief).reason,'stateBudget');
  const s=fixture(), h=U.handoff(U.plan(s.layout,s.brief));
  h.choices[0].cell=[999,999];
  assert.equal(U.check(s.layout,s.brief,h).reason,'receiptChanged');
  assert.equal(U.check(s.layout,s.brief,unhashed(h)).reason,'choiceOutsideSeededCatalogue');
  const h2=U.handoff(U.plan(s.layout,s.brief));
  h2.choices[1]=h2.choices[0];
  assert.equal(U.check(s.layout,s.brief,unhashed(h2)).reason,'chosenPiecesIntersect');
  const changed=structuredClone(s.brief);changed.seed='some-other-stage';
  assert.equal(U.check(s.layout,changed,U.handoff(U.plan(s.layout,s.brief))).reason,'originalInputChanged');
});
test('independent dense nearest-footprint oracle checks every reserved corridor segment and exact asset footprint fill',()=>{
  const q=fixture(),p=U.plan(q.layout,q.brief),h=U.handoff(p),lane=q.brief.lanes.release;
  let samples=0;
  for(const box of h.proxyScene.props){
    const bounds=h.proxyScene.assets[box.asset],{pos,rotDeg}=box.keys[0],a=rotDeg[2]*Math.PI/180;
    for(let i=1;i<lane.path.length;i++){
      const left=lane.path[i-1],right=lane.path[i];
      for(let j=0;j<=800;j++){
        const t=j/800,x=left[0]+t*(right[0]-left[0])-pos[0],y=left[1]+t*(right[1]-left[1])-pos[1];
        const local=[x*Math.cos(a)+y*Math.sin(a),-x*Math.sin(a)+y*Math.cos(a)];
        const gap=Math.hypot(...local.map((x,k)=>Math.max(0,bounds.min[k]-x,x-bounds.max[k])));
        assert.ok(gap>=lane.radiusM+q.brief.clearanceM-1e-7,[box.id,gap]);samples++;
      }
    }
  }
  assert.ok(samples>11000);
  for(const z of h.zones){
    const placed=h.placements.filter(p=>p.zone===z.zone), used=placed.reduce((s,p)=>{
      const b=q.layout.assets[q.brief.stocks[p.stock].asset].box;
      return s+(b.max[0]-b.min[0])*(b.max[1]-b.min[1]);
    },0);
    assert.ok(Math.abs(used-z.coveredM2)<1e-10);
  }
  const b=engine.bytes(p), glb=decode(b);
  assert.equal(sha(b),h.glbSha256);assert.equal(glb.nodes.length,7);
  assert.ok(glb.nodes.every(x=>typeof x.mesh==='number'));
});
test('headless Blender independently imports all real objects and checks native pivots plus aisle exclusion',{timeout:300000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'set-dress-blender-'));
  try{
    const f=fixture(),p=U.plan(f.layout,f.brief),h=U.handoff(p),glb=join(dir,'dress.glb'),rec=join(dir,'handoff.json'),script=join(dir,'inspect.py');
    await writeFile(glb,engine.bytes(p));await writeFile(rec,JSON.stringify(h));
    await writeFile(script,[
      'import bpy,json,sys,math',
      'from mathutils import Vector',
      'p,receipt=sys.argv[-2:]',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.import_scene.gltf(filepath=p)',
      'h=json.load(open(receipt))',
      'expected={p["id"]:p for p in h["proxyScene"]["props"]}',
      'assert set(expected)==set(o.name for o in bpy.context.scene.objects)',
      'count=0',
      'for o in bpy.context.scene.objects:',
      '    v=expected[o.name]["keys"][0]',
      '    assert o.type=="MESH" and (o.matrix_world.translation-Vector(v["pos"])).length < .00004',
      '    inv=o.matrix_world.inverted()',
      '    lo=[min(p[k] for p in o.bound_box) for k in range(2)]',
      '    hi=[max(p[k] for p in o.bound_box) for k in range(2)]',
      '    for lane in h["lanes"]:',
      '        for a,b in zip(lane["path"],lane["path"][1:]):',
      '            for i in range(321):',
      '                q=inv @ Vector(((a[0]*(320-i)+b[0]*i)/320,(a[1]*(320-i)+b[1]*i)/320,0))',
      '                gap=math.hypot(*(max(0,lo[k]-q[k],q[k]-hi[k]) for k in range(2)))',
      '                assert gap>=lane["radiusM"]+lane["clearanceM"]-.00004,(o.name,gap)',
      '                count+=1',
      'print("DRESS_IMPORTED",len(expected),count)',
    ].join('\n'));
    let r;
    try{r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',glb,rec],{timeout:300000,env:{...process.env,HOME:dir}});}
    catch(e){if(e.code==='ENOENT'){t.diagnostic('Blender not installed; raw artifact and exact corridor checked');return;}throw e;}
    assert.match(r.stdout,/DRESS_IMPORTED 7 4494/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('actual CLI exports a standalone dressed layout and mesh, refuses overwrite and rejects changed authored bytes',async()=>{
  const f=fixture(),dir=await mkdtemp(join(tmpdir(),'set-dress-test-'));
  try{
    const file=join(dir,'source.json'),out=join(dir,'output'),cli=files('export/export-set-dress.mjs');
    await writeFile(file,JSON.stringify(f));
    await exec(process.execPath,[cli,'plan',file,out]);
    const r=JSON.parse((await exec(process.execPath,[cli,'check',file,out])).stdout);
    assert.equal(r.state,'checked');assert.equal(r.artifactsChecked,3);assert.equal(r.placements,6);
    await assert.rejects(exec(process.execPath,[cli,'plan',file,out]),/already exists/);
    await writeFile(join(out,'dressed.layout.json'),'{}');
    await assert.rejects(exec(process.execPath,[cli,'check',file,out]),/does not match replay/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('fresh disconnected public MCP discovers, places and verifies held-out seeded virtual set without addon requests',{timeout:300000},async()=>{
  const nonce='auteur-offline-dress-'+randomUUID(),{layout,brief}=fixture();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const a='+JSON.stringify(layout)+';const b='+JSON.stringify(brief)+';const p=setDress.plan(a,b);const h=setDress.handoff(p);const c=setDress.check(a,b,h);return {state:p.state,dressed:c.placements,hold:h.untouchedFixed,lanes:h.lanes.map(x=>x.witness.marginM>0),check:c.state,runtime:c.runtime};'});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const msg=r.content.find(x=>x.type==='text').text;
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      {state:'planned',dressed:6,hold:['control'],lanes:[true],check:'checked',runtime:'blocked'});
    const d=await call('run',{code:api.find(x=>x.name==='setDress.check').example});
    assert.equal(d._meta.requests,0);assert.match(d.content[0].text,/"state": ?"checked"/);
  }finally{close();}
});
