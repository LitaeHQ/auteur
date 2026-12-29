import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as installView } from '../../mcp/lang/modules/stage_view.mjs';
import { install as installMotion } from '../../mcp/lang/modules/stage_motion.mjs';

const stage=installMotion({GtaError:Error}).globals.stage;
const {fixedViewPlan}=installView({globals:{stage},GtaError:Error}).into.stage;
const prop=(offset=[0,0,0])=>({model:'mint_am_junction_box',offset,radiusM:1});
const spec={
  score:{props:{sign:prop(),twin:prop([0,3,0])},
    beats:[
      {poses:{sign:{offset:[2,0,0],yawDeg:45},twin:{offset:[0,3,0]}}},
      {moveS:.4,holdS:.8,poses:{sign:{offset:[2,0,1],yawDeg:-45},twin:{offset:[0,3,0]}}},
    ]},
  view:{offset:[2,-6,3],yawDeg:-15,pitchDeg:-12,fovDeg:52},
  sets:{first:{origin:[10,0,2]},turned:{origin:[40,50,5],headingDeg:90}},
};

test('rebase the authored camera and prop moves together without changing the lens or input',()=>{
  const input=structuredClone(spec);
  const a=fixedViewPlan(spec);
  assert.deepEqual(input,spec);
  assert.equal(a.state,'planned');
  assert.equal(a.executed,false);
  assert.equal(a.source,'offline');
  assert.equal(a.visualConfirmed,null);
  assert.deepEqual(a.sets.first.camera,{pos:[12,-6,5],rotDeg:[-12,0,345],fovDeg:52});
  assert.deepEqual(a.sets.turned.camera,{pos:[46,52,8],rotDeg:[-12,0,75],fovDeg:52});
  assert.deepEqual(a.sets.first.windows[1].expected.sign,{pos:[12,0,2],yawDeg:45});
  assert.deepEqual(a.sets.turned.windows[1].expected.sign,{pos:[40,52,5],yawDeg:135});
  assert.deepEqual(a.sets.turned.windows[2].expected.sign,{pos:[40,52,6],yawDeg:45});
  for(const set of Object.values(a.sets)) {
    assert.equal('timeline' in set || 'tracks' in set,false);
    assert.deepEqual(set.windows.map(w=>w.expected.twin),Array(set.windows.length).fill(set.windows[0].expected.twin));
  }
});

test('each required start and beat observation has ordered brackets inside its hold and before restoration',()=>{
  const {sets,evidence}=fixedViewPlan(spec);
  assert.equal(evidence.status,'not_collected');
  assert.equal(evidence.pictures.status,'not_taken');
  assert.equal(evidence.cleanup.status,'not_run');
  assert.match(evidence.opening.join(' '),/independently.*timeline writes/);
  assert.match(evidence.observations.join(' '),/fresh XYZ and orientation/);
  const first=sets.first;
  assert.equal(first.durationS,4.35);
  assert.deepEqual(first.windows.map(w=>[w.phase,w.holdS]),[
    ['start',[0,1.25]],['beat',[2,3]],['beat',[3.4,4.2]],
  ]);
  assert.deepEqual(first.windows[2].openS,[3.5,3.65]);
  assert.deepEqual(first.windows[2].observeS,[3.7,3.9]);
  assert.deepEqual(first.windows[2].closeS,[3.95,4.1]);
  for(const set of Object.values(sets)) for(const w of set.windows) {
    const t=[w.holdS[0],...w.openS,...w.observeS,...w.closeS,w.holdS[1],set.durationS];
    assert.ok(t.every((v,i)=>!i || v>t[i-1]));
  }
});

test('carry target-set conflicts without scheduling proof for a blocked score',()=>{
  const r=fixedViewPlan({...spec,sets:{...spec.sets,
    turned:{...spec.sets.turned,keepOut:[{pos:[40,51,5],radiusM:.25}]},
  }});
  assert.equal(r.state,'blocked');
  assert.equal(r.ok,false);
  assert.equal(r.sets.first.state,'planned');
  assert.deepEqual(r.sets.turned.windows,[]);
  assert.equal(r.sets.turned.state,'blocked');
  assert.equal(r.sets.turned.conflicts[0].against,'keepOut 1');
});

test('deny invalid, oversized, ambiguous and runtime-shaped inputs before producing a schedule',()=>{
  for(const bad of [
    {...spec,execute:true},
    {...spec,view:{...spec.view,follow:'sign'}},
    {...spec,view:{...spec.view,offset:[0,0,0]}},
    {...spec,view:{...spec.view,offset:[0,,0]}},
    {...spec,view:{...spec.view,offset:[21,0,0]}},
    {...spec,view:{...spec.view,fovDeg:null}},
    {...spec,view:{...spec.view,yawDeg:Infinity}},
    {...spec,view:{...spec.view,pitchDeg:-90}},
    {...spec,score:{...spec.score,origin:[0,0,0]}},
    {...spec,sets:{third:{origin:[0,0,0]},...spec.sets}},
    {...spec,sets:{then:{origin:[0,0,0]}}},
    {...spec,sets:{third:{origin:[0,0,0],cameraId:4}}},
    {...spec,sets:{third:{origin:[100000,100000,0]}}},
  ]) assert.throws(()=>fixedViewPlan(bad),/stage (fixed view|motion):/);
});

test('real disconnected MCP registers and runs the fixed-view plan without attempting game operations',{timeout:300000},async()=>{
  const name='auteur-fixed-view-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'stage.fixedViewPlan'});
    assert.match(help.content[0].text,/stage\.fixedViewPlan/);
    const r=await call('run',{code:`
      const p=stage.fixedViewPlan(${JSON.stringify(spec)});
      return {executed:p.executed,visualConfirmed:p.visualConfirmed,
        camera:p.sets.turned.camera.pos,roles:Object.keys(p.sets.turned.windows[1].expected),
        windows:p.sets.turned.windows.length,takeStillExists:typeof stage.motionTake==="function"};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.length,1);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),{
      executed:false,visualConfirmed:null,camera:[46,52,8],roles:['sign','twin'],windows:3,takeStillExists:true,
    });
  } finally { close(); }
});
