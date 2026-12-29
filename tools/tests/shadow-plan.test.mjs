// Supplied geometry, analytic checks and a private disconnected MCP worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planShadow as plan } from '../../mcp/lang/modules/shadow_plan.mjs';

const slot='auteur-shadow-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const box=(x,y,z,rot=[0,0,0])=>({min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[x,y,z],rot}});
const floor=(sizeM=[12,12])=>({center:[0,0,0],right:[1,0,0],up:[0,1,0],sizeM});
const sun=(id,direction)=>({id,kind:'directional',direction});
const point=(id,pos)=>({id,kind:'point',pos});
const pair=()=>({
  receiver:floor(),
  casters:{arch:box(-1,0,1),post:box(1,0,2)},
  lights:[sun('overhead',[0,0,-1]),sun('raking',[-1,0,-1])],
  goals:[{id:'paired-shadow',overlap:['arch','post'],areaM2:[.95,1.05]},{id:'protected-patch',clear:{rect:[1,-1,2,1]}}],
});
const measure=(r,id)=>r.inspection.measures.find(m=>m.id===id);
const caveats=r=>{
  assert.equal(r.executed,false);
  assert.equal(r.source,'supplied');
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.lightControl,null);
};

test('choose an angled direction that joins projected shadows without crossing an independent control',()=>{
  const spec=pair(), r=plan(spec);
  assert.equal(r.state,'planned');
  assert.equal(r.chosen,'raking');
  assert.deepEqual(r.viable,['raking']);
  assert.deepEqual(r.candidates[0],{id:'overhead',state:'misses-model',failed:['paired-shadow','protected-patch']});
  assert.equal(measure(r,'paired-shadow').areaM2,1);
  assert.deepEqual(measure(r,'protected-patch').hits,[]);
  assert.deepEqual(r.inspection.footprints[0],
    {role:'arch',areaM2:2,polygon:[[-3,-.5],[-1,-.5],[-1,.5],[-3,.5]],clipped:false});
  assert.deepEqual(spec.casters.arch.frame.pos,[-1,0,1]);
  caveats(r);
});

test('calculate perspective point-light enlargement and finite receiver clipping exactly in the box model',()=>{
  const s={receiver:floor(),casters:{block:box(0,0,1)},lights:[point('local',[0,0,4])],
    goals:[{id:'spread',area:'block',areaM2:[2,3]}]};
  const a=plan(s), b=plan({...s,receiver:floor([1.4,1.6])});
  assert.equal(a.inspection.footprints[0].areaM2,2.56);
  assert.equal(b.inspection.footprints[0].areaM2,2.24);
  assert.equal(a.inspection.footprints[0].clipped,false);
  assert.equal(b.inspection.footprints[0].clipped,true);
  caveats(b);
});

test('projects rotated boxes onto a wall in local axes, not a 3D bounding rectangle or the floor',()=>{
  const s={receiver:{center:[0,0,0],right:[1,0,0],up:[0,0,1],sizeM:[6,6]},
    casters:{tile:box(0,-1,0,[0,0,45])},lights:[sun('side',[0,2,0])],
    goals:[{id:'wall-mark',area:'tile',areaM2:[1.41,1.42]},{id:'wall-control',clear:{rect:[1,-1,2,1]}}]};
  const r=plan(s);
  assert.equal(r.state,'planned');
  assert.equal(measure(r,'wall-mark').areaM2,1.41421);
  assert.deepEqual(measure(r,'wall-control').hits,[]);
  const shift=[100,-40,700];
  s.receiver.center=shift;
  s.casters.tile.frame.pos=s.casters.tile.frame.pos.map((v,k)=>v+shift[k]);
  assert.deepEqual(plan(s).inspection,r.inspection);
});

test('a touched receiver can have a shadow; straddles, grazing and near-light degeneracy do not pass',()=>{
  const p={receiver:floor(),casters:{cube:box(0,0,.5)},
    lights:[sun('grazing',[0,1,-.001]),point('below',[0,0,-1]),point('intersects',[0,0,.75]),sun('top',[0,0,-1])],
    goals:[{id:'tile',area:'cube',areaM2:[.995,1.005]}]};
  const r=plan(p);
  assert.deepEqual(r.viable,['top']);
  assert.equal(r.candidates[0].reason,'light-does-not-face-receiver');
  assert.equal(r.candidates[1].reason,'light-does-not-face-receiver');
  assert.equal(r.candidates[2].reason,'caster-near-or-crosses-point-source-plane');
  const straddle=plan({...p,casters:{cube:box(0,0,.25)},inspect:'top'});
  assert.equal(straddle.state,'blocked');
  assert.deepEqual(straddle.inspection,{id:'top',state:'unresolved',reason:'caster-crosses-receiver-plane',role:'cube'});
  const beyond=plan({...p,casters:{cube:box(0,0,5)},lights:[point('lower',[0,0,2])],
    goals:[{id:'none',area:'cube',areaM2:[0,0]}]});
  assert.equal(beyond.inspection.footprints[0].reason,'outside-lit-interval');
  assert.equal(beyond.inspection.footprints[0].areaM2,0);
});

test('reports negative control overlap separately and can inspect a losing candidate',()=>{
  const r=plan({...pair(),inspect:'overhead'});
  assert.equal(r.chosen,'raking');
  assert.equal(r.inspection.id,'overhead');
  assert.equal(measure(r,'paired-shadow').areaM2,0);
  assert.deepEqual(measure(r,'protected-patch').hits,[{role:'post',overlapM2:.5}]);
  const p=pair(); p.goals[1].clear.roles=['arch'];
  assert.equal(plan({...p,inspect:'overhead'}).inspection.measures[1].ok,true);
  assert.throws(()=>plan({...pair(),inspect:'missing'}),/candidate light/);
});

test('malformed, non-orthogonal or oversized models do not invoke accessors or truncate results',()=>{
  let hit=0;
  assert.throws(()=>plan({get lights(){hit++;return[];}}),/enumerable data/);
  assert.throws(()=>plan(new Proxy({},{ownKeys(){hit++;return[];}})),/plain data/);
  assert.equal(hit,0);
  assert.throws(()=>plan({...pair(),receiver:{...floor(),up:[.2,1,0]}}),/perpendicular unit/);
  const a=pair(); a.goals[1].clear.rect=[-7,-3,-5,2];
  assert.throws(()=>plan(a),/control rect/);
  const casters=Object.fromEntries(Array.from({length:8},(_,i)=>['sculpture-'+i,box(i-4,0,1)]));
  const lights=Array.from({length:12},(_,i)=>sun('ray-configuration-number-'+i,[i,0,-1]));
  const goals=Array.from({length:16},(_,i)=>({id:'intentionally-failed-metric-'+i,area:'sculpture-0',areaM2:[88,100]}));
  const r=plan({receiver:floor(),casters,lights,goals,inspect:lights[0].id});
  assert.equal(r.state,'blocked');
  assert.equal(r.candidates.length,12);
  assert.ok(r.candidates.every(x=>x.failed.length===16));
  assert.ok(JSON.stringify(r,null,1).length<13000);
});

test('real disconnected MCP: scene-layout boxes make a shadow hypothesis, not a light cue', {timeout:300000}, async()=>{
  const { call,close }=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'shadow.plan'});
    assert.match(help.content[0].text,/protected control patches/);
    const reply=await call('run',{code:[
      'const layout=setLayout.plan({anchors:{deck:{pos:[12,20,3]}},assets:{pedestal:{source:"model",model:"paper-column-model",box:{min:[-.5,-.5,-.5],max:[.5,.5,.5]}}},',
      'props:{arch:{asset:"pedestal",anchor:"deck",offset:[-1,0,1]},post:{asset:"pedestal",anchor:"deck",offset:[1,0,2]}}})',
      'const model='+JSON.stringify(pair()),
      'model.receiver.center=[12,20,3]; model.casters=Object.fromEntries(Object.entries(layout.marks).map(([id,m])=>[id,m.box]))',
      'const r=shadow.plan(model)',
      'model.goals[1].clear.rect=[-1.9,-.4,-1.3,.4]',
      'const control=shadow.plan(model)',
      'return {layout:layout.state,shadow:r.state,chosen:r.chosen,overlap:r.inspection.measures[0].areaM2,disturbed:control.state,visibility:r.visualConfirmed,control:r.lightControl,executed:r.executed}',
    ].join('\n')});
    const message=reply?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!reply?.isError,message);
    assert.equal(reply?._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.deepEqual(JSON.parse(m[1]),{layout:'planned',shadow:'planned',chosen:'raking',overlap:1,disturbed:'blocked',visibility:null,control:null,executed:false});
  } finally { close(); }
});
