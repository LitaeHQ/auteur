import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as makeRig } from '../../mcp/lang/modules/rig.mjs';
import { install as makeTracking } from '../../mcp/lang/modules/tracking.mjs';
import { install as makeRigShot } from '../../mcp/lang/modules/rig_shot.mjs';

const ctx={GtaError:Error};
const rig=makeRig(ctx).globals.rig, tracking=makeTracking(ctx).globals.tracking;
const rigShot=makeRigShot({...ctx,globals:{rig,tracking}}).globals.rigShot;
const tokenBox={min:[-.1,-.1,-.1],max:[.1,.1,.1]};
const spec={
  rig:{anchor:{origin:[0,0,0]},parts:{
    gate:{model:'gate',offset:[3,0,0],box:{min:[-.75,-.1,0],max:[.75,.1,1.5]},
      joint:{kind:'hinge',axis:[0,0,1],pivot:[0,0,0]}},
  },keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}]},
  lead:'gate',
  camera:{offsets:[[0,-4,1]],lenses:[40],minHeight:0,maxSpeedMps:30,maxTurnDegSec:350},
};

test('the endpoint-chord solver can pass while independent true rig framing rejects the shot',()=>{
  const keys=[0,2].map(at=>{
    const f=rig.at(rig.plan(spec.rig),at).parts.gate;
    return {at,poses:{gate:{pos:f.pos,yawDeg:f.rotDeg[2]}}};
  });
  const chord=tracking.plan({...spec.camera,lead:'gate',keys,boxes:{gate:spec.rig.parts.gate.box}});
  assert.equal(chord.state,'planned');
  assert.equal(tracking.frame(chord,1).state,'predicted');
  const real=rigShot.plan({...spec,stations:[0,2]});
  assert.equal(real.state,'blocked');
  assert.equal(real.blocked.stage,'true-rig-screening');
  assert.equal(real.sequence,undefined);
  assert.ok(real.audit.offStation>0 && real.audit.failed>0);
  assert.equal(rigShot.frame(real,0).state,'predicted');
  assert.equal(rigShot.frame(real,2).state,'predicted');
  assert.match(rigShot.frame(real,1).violations[0].reason,/leaves the picture margin/);
});

test('refinement turns the same failed endpoints-only shot into a connected sampled scene model',()=>{
  const p=rigShot.plan(spec);
  assert.equal(p.state,'planned');
  assert.ok(p.stations.length>2 && p.stations.length<=12);
  assert.equal(p.sequence.tracks[0].kind,'camera');
  assert.equal(p.sequence.tracks[0].keys.length,p.stations.length);
  assert.ok(p.audit.offStation>0);
  assert.equal(p.audit.failed,0);
  assert.ok(p.approximation.worstSampledPivotChordM<=.15);
  assert.equal(rigShot.frame(p,.82).subjects[0].part,'gate');
  assert.equal(p.executed,false);
  assert.equal(p.visibility,null);
});

test('tilts require explicit conservative optimization; final boxes still use true modeled roll and pitch',()=>{
  const tilted=structuredClone(spec);
  tilted.rig.parts.gate.offset=[0,1,0];
  tilted.rig.parts.gate.joint.axis=[1,0,0];
  tilted.camera.offsets=[[0,-8,3]];
  tilted.camera.lenses=[50,60];
  const nope=rigShot.plan(tilted);
  assert.equal(nope.blocked.stage,'tilted-subject');
  assert.deepEqual(nope.blocked.parts,['gate']);
  const asEnvelope=rigShot.plan({...tilted,allowTiltEnvelope:true});
  assert.equal(asEnvelope.state,'planned',JSON.stringify(asEnvelope.blocked));
  assert.deepEqual(asEnvelope.approximation.tiltedEnvelopes,['gate']);
  assert.equal(asEnvelope.approximation.leadHeading,'anchor-heading');
  const f=rigShot.frame(asEnvelope,1);
  assert.equal(f.state,'predicted');
  assert.ok(f.subjects[0].height<.2); // not the optimizer's much larger enclosure
  assert.equal(f.visibility,null);
});

test('articulation blockers and camera intersection with even unframed parts can veto a candidate',()=>{
  const blocked=rigShot.plan({...spec,rig:{...spec.rig,keepOut:{pier:{space:'world',pos:[3,0,1],box:tokenBox}}}});
  assert.equal(blocked.blocked.stage,'rig-sweep');
  assert.equal(blocked.blocked.witness.keepOut,'pier');
  assert.throws(()=>rigShot.frame(blocked,0),/camera candidate/);
  const hidden=structuredClone(spec);
  hidden.subjects=['gate'];
  hidden.rig.parts.rail={model:'rail',offset:[3,-4,1],box:tokenBox};
  const real=rigShot.plan(hidden);
  assert.equal(real.blocked.stage,'true-rig-screening');
  assert.deepEqual(real.audit.first.violations[0],{part:'rail',reason:'camera intersects modeled rig envelope'});
  assert.equal(real.sequence,undefined);
});

test('reject invalid station fields, role bindings and forged result copies',()=>{
  for(const s of [
    {...spec,camera:{...spec.camera,lead:'gate'}},
    {...spec,stations:[0,1.98,2]},
    {...spec,stations:[0,1.3]},
    {...spec,subjects:['gate','gate']},
    {...spec,subjects:['unseen']},
    {...spec,auditHz:100},
  ]) assert.throws(()=>rigShot.plan(s),/rig shot:/);
  const p=rigShot.plan(spec);
  assert.throws(()=>rigShot.frame({...p},1),/original/);
  p.sequence.duration=1;
  assert.equal(rigShot.frame(p,1.5).atS,1.5); // mutable output is not proof or used as source
});

test('normal disconnected MCP bridges a hinged prop to a screened camera with no addon requests',{timeout:300000},async()=>{
  const endpoint='auteur-rig-shot-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+endpoint:join(tmpdir(),endpoint);
  process.env.AUTEUR_DATA=join(tmpdir(),endpoint+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'rigShot.plan'})).content[0].text,/rigShot\.plan/);
    const r=await call('run',{code:`
      const p=rigShot.plan(${JSON.stringify(spec)}), f=rigShot.frame(p,1);
      return {state:p.state,part:f.subjects[0].part,screened:p.audit.offStation>0,
        executed:p.executed,visibility:p.visibility};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),{
      state:'planned',part:'gate',screened:true,executed:false,visibility:null,
    });
  } finally { close(); }
});
