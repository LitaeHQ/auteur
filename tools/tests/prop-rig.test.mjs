import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/rig.mjs';
import { axesFromRotation } from '../../mcp/lang/modules/spatial.mjs';

const rig=install({GtaError:Error}).globals.rig;
const small={min:[-.1,-.1,-.1],max:[.1,.1,.1]};
const hinge={kind:'hinge',axis:[0,0,1],pivot:[0,0,0]};
const spec={
  anchor:{origin:[0,0,0]},
  parts:{
    gate:{model:'gate_model',offset:[1,0,0],box:{min:[-1,-.1,0],max:[1,.1,2]},joint:hinge},
    handle:{model:'handle_model',parent:'gate',offset:[.8,-.1,1],box:small},
  },
  keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}],
};
const near=(p,q,e=2e-6)=>assert.ok(p.every((v,i)=>Math.abs(v-q[i])<e),JSON.stringify({p,q}));

test('a hinge follows an arc, not the midpoint of two world positions; the handle stays attached',()=>{
  const t=rig.plan(spec);
  const a=rig.at(t,0), half=rig.at(t,1), b=rig.at(t,2);
  assert.equal(t.state,'planned');
  assert.equal(t.samples,13);
  assert.equal(t.worldClearance,null);
  assert.deepEqual(a.parts.gate.pos,[1,0,0]);
  near(half.parts.gate.pos,[Math.SQRT1_2,Math.SQRT1_2,0]);
  assert.deepEqual(b.parts.gate.pos,[0,1,0]);
  assert.deepEqual(a.parts.handle.pos,[1.8,-.1,1]);
  assert.deepEqual(b.parts.handle.pos,[.1,1.8,1]);
  assert.deepEqual(b.parts.gate.rotDeg,[0,0,90]);
  assert.deepEqual(half.joints.gate.pivot,[0,0,0]);
  assert.equal(half.visualConfirmed,null);
  assert.ok(t.sweep.gate.max[1]>=2);
});

test('a part-local 3D slider follows its rotated parent and the whole rig rebases',()=>{
  const s={...spec,parts:{...spec.parts,drawer:{model:'drawer_model',parent:'handle',offset:[0,0,.5],
    joint:{kind:'slider',axis:[0,2,0]},box:small}},keys:[
    {at:0,values:{gate:0,drawer:0}},{at:2,values:{gate:90,drawer:.5}},
  ]};
  const end=rig.at(rig.plan(s),2);
  assert.deepEqual(end.joints.drawer.axis,[-1,0,0]);
  assert.deepEqual(end.parts.drawer.pos,[-.4,1.8,1.5]);
  const turn=rig.at(rig.plan({...s,anchor:{origin:[10,20,2],headingDeg:90}}),2);
  assert.deepEqual(turn.joints.drawer.axis,[0,-1,0]);
  assert.deepEqual(turn.parts.drawer.pos,[8.2,19.6,3.5]);
  assert.deepEqual(turn.joints.gate.pivot,[10,20,2]);
});

test('rotation order 2 converts a non-vertical axis and retains a valid representation at the pole',()=>{
  const lift={...spec,parts:{wing:{model:'wing_model',offset:[0,1,0],box:small,
    joint:{kind:'hinge',axis:[2,0,0],pivot:[0,0,0]}}},
    keys:[{at:0,values:{wing:0}},{at:1,values:{wing:90}}]};
  const stand=rig.at(rig.plan(lift),1).parts.wing;
  assert.deepEqual(stand.pos,[0,0,1]);
  assert.deepEqual(stand.forward,[0,0,1]);
  assert.deepEqual(stand.rotDeg,[90,0,0]);
  const some=rig.at(rig.plan({...lift,anchor:{origin:[3,2,7],headingDeg:37},
    parts:{wing:{...lift.parts.wing,rotDeg:[19,-15,21],joint:{...lift.parts.wing.joint,axis:[1,2,3]}}}}),.61).parts.wing;
  const computed=axesFromRotation(some.rotDeg);
  for(const key of ['right','forward','up']) near(some[key],computed[key]);
});

test('clear endpoints do not hide a sampled collision during the swing; world and local blockers rebase differently',()=>{
  const blocker={space:'world',pos:[1,1,1],box:small};
  const blocked=rig.plan({...spec,keepOut:{pier:blocker}});
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.firstConflict.keepOut,'pier');
  assert.ok(blocked.firstConflict.atS>0&&blocked.firstConflict.atS<2);
  assert.equal(rig.at(blocked,0).conflicts.length,0);
  assert.equal(rig.at(blocked,2).conflicts.length,0);
  assert.equal(rig.at(blocked,1).conflicts[0].reason,'supplied boxes overlap');
  const anchor={origin:[10,20,2],headingDeg:90};
  assert.equal(rig.plan({...spec,anchor,keepOut:{pier:blocker}}).state,'planned');
  assert.equal(rig.plan({...spec,anchor,keepOut:{pier:{...blocker,space:'stage'}}}).state,'blocked');
});

test('reject invalid shape, a cyclic hierarchy, too many samples and an invented receipt',()=>{
  for(const x of [
    {...spec,run:true},
    {...spec,anchor:{origin:[0,,0]}},
    {...spec,parts:{...spec.parts,handle:{...spec.parts.handle,parent:'handle'}}},
    {...spec,parts:{...spec.parts,gate:{...spec.parts.gate,parent:'handle'}}},
    {...spec,parts:{...spec.parts,gate:{...spec.parts.gate,joint:{...hinge,axis:[0,0,0]}}}},
    {...spec,keys:[{at:0,values:{gate:0}},{at:2,values:{}}]},
    {...spec,keys:[{at:0,values:{gate:0}},{at:.01,values:{gate:1}}]},
    {...spec,keys:[{at:0,values:{gate:0}},{at:20,values:{gate:1}}],sweepHz:12},
    {...spec,keys:[{at:0,values:{gate:0}},{at:1,values:{gate:0}}]},
  ]) assert.throws(()=>rig.plan(x),/rig:/);
  const p=rig.plan(spec);
  assert.throws(()=>rig.at({...p},1),/original/);
  assert.throws(()=>rig.at(p,2.1),/inside/);
  const clone=structuredClone(spec), original=rig.plan(clone);
  clone.parts.gate.offset[0]=10;
  assert.deepEqual(rig.at(original,0).parts.gate.pos,[1,0,0]);
});

test('normal disconnected MCP plans and scrubs an articulated rig without sending a game request',{timeout:300000},async()=>{
  const name='auteur-rig-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'rig.plan'})).content[0].text,/rig\.plan/);
    const r=await call('run',{code:`
      const p=rig.plan(${JSON.stringify(spec)});
      const frame=rig.at(p,2);
      return {gate:frame.parts.gate.pos,handle:frame.parts.handle.pos,executed:p.executed,visualConfirmed:p.visualConfirmed};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),{
      gate:[0,1,0],handle:[.1,1.8,1],executed:false,visualConfirmed:null,
    });
  } finally { close(); }
});
