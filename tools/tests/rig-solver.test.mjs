import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install as makeRig} from '../../mcp/lang/modules/rig.mjs';
import {install} from '../../mcp/lang/modules/rig_solver.mjs';

const rig=makeRig({GtaError:Error}).globals.rig;
const {solve}=install({globals:{rig},GtaError:Error}).into.rig;
const box={min:[-.1,-.1,-.1],max:[.1,.1,.1]};
const hinge={kind:'hinge',axis:[0,0,1],pivot:[0,0,0]};
const slider={kind:'slider',axis:[1,0,0]};
const mark=(at,part,pos,more={})=>({at,targets:[{part,local:[0,0,0],pos,...more}]});
const swing={
  geometry:{anchor:{origin:[0,0,0]},parts:{bar:{model:'bar_example',offset:[2,0,0],box,joint:hinge}}},
  joints:{bar:{values:[0,90,-270],maxSpeed:180}},
  marks:[mark(0,'bar',[2,0,0]),mark(2,'bar',[0,2,0])],
};
const obstacle={space:'stage',pos:[Math.SQRT2,Math.SQRT2,0],box};
const crane={
  geometry:{anchor:{origin:[10,20,3],headingDeg:90},parts:{
    arm:{model:'arm_example',offset:[0,0,0],box,joint:hinge},
    tip:{model:'tip_example',parent:'arm',offset:[1,0,0],box,joint:slider},
  }},
  joints:{arm:{values:[0,90,180]},tip:{values:[0,.5,1]}},
  marks:[
    mark(0,'tip',[1.1,0,0],{local:[.1,0,0]}),
    mark(2,'tip',[7.9,20,3],{space:'world',local:[.1,0,0],aim:{local:[1,0,0],direction:[-1,0,0],tolDeg:1}}),
  ],
};

test('authors a hinged slider from stage and world socket targets, without mutating supplied geometry',()=>{
  const before=structuredClone(crane);
  const r=solve(crane);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.keys,[{at:0,values:{arm:0,tip:0}},{at:2,values:{arm:90,tip:1}}]);
  assert.deepEqual(r.matches[0].targets[0].world,[10,21.1,3]);
  assert.deepEqual(r.matches[1].targets[0].world,[7.9,20,3]);
  assert.equal(r.matches[1].targets[0].aimErrorDeg,0);
  assert.equal(r.checked.conflicts,0);
  assert.equal(r.worldClearance,null);
  assert.equal(r.visualConfirmed,null);
  assert.deepEqual(crane,before);
  const reg=rig.plan({...crane.geometry,keys:r.keys});
  assert.deepEqual(rig.at(reg,2).parts.tip.pos,[8,20,3]);
  assert.ok(rig.at(reg,1).parts.tip.pos[1]>21); // not straight position interpolation
  const wrong=structuredClone(crane);
  wrong.marks[1].targets[0].aim.direction=[0,1,0];
  wrong.marks[1].targets[0].aim.tolDeg=30;
  const b=solve(wrong);
  assert.equal(b.state,'blocked');
  assert.equal(b.blocked.reason,'mark');
  assert.equal(b.blocked.closest.targets[0].aimErrorDeg,90);
});

test('static endpoint match selects the other winding when cheap sweep hits between keys',()=>{
  const ordinary=solve(swing);
  assert.deepEqual(ordinary.keys.map(k=>k.values.bar),[0,90]);
  const through={...swing.geometry,keepOut:{pier:obstacle}};
  const bad=rig.plan({...through,keys:ordinary.keys});
  assert.equal(bad.state,'blocked');
  assert.equal(rig.at(bad,0).conflicts.length,0);
  assert.equal(rig.at(bad,2).conflicts.length,0);
  const around=solve({...swing,geometry:through});
  assert.deepEqual(around.keys.map(k=>k.values.bar),[0,-270]);
  assert.equal(around.search.discarded.sweep,1);
  assert.equal(rig.plan({...through,keys:around.keys}).state,'planned');
  const limited=solve({...swing,geometry:through,joints:{bar:{...swing.joints.bar,maxSpeed:60}}});
  assert.equal(limited.state,'blocked');
  assert.equal(limited.blocked.reason,'transition');
  assert.equal(limited.search.discarded.speed,1);
  assert.equal(limited.blocked.firstSweep.keepOut,'pier');
  assert.ok(limited.blocked.firstSweep.atS>0&&limited.blocked.firstSweep.atS<2);
  const budget=solve({...swing,geometry:through,sweepBudget:1});
  assert.equal(budget.state,'budget');
  assert.equal(budget.search.exhausted,false);
  assert.equal(budget.search.transitionSamples,1);
  assert.equal(budget.keys,undefined);
});

test('retains the more expensive prefix when the cheaper prefix cannot fit the whole-rig sweep budget',()=>{
  const s={
    geometry:{anchor:{origin:[0,0,0]},sweepHz:2,parts:{sled:{model:'sled_example',offset:[0,0,0],joint:slider,box}}},
    joints:{sled:{values:[-5,0,1,4]}},
    marks:[
      mark(0,'sled',[0,0,0],{tolM:4}),
      mark(1,'sled',[4,0,0]),mark(2,'sled',[-5,0,0]),mark(3,'sled',[1,0,0]),
    ],travelWeight:0,
  };
  const b=solve(s);
  assert.equal(b.state,'planned');
  assert.deepEqual(b.keys.map(k=>k.values.sled),[4,4,-5,1]);
  assert.equal(b.checked.samples,153);
  assert.equal(b.cost,1);
  // Only test valid brute-force schedules, using the ordinary forward planner
  // as the independent geometry oracle and choosing the smallest point error ourselves.
  const possible=[];
  for(const start of [-5,0,1,4]) {
    const keys=[start,4,-5,1].map((n,at)=>({at,values:{sled:n}}));
    if(Math.abs(start)>4) continue;
    try {
      if(rig.plan({...s.geometry,keys}).state==='planned') possible.push({start,cost:Math.abs(start)/4});
    } catch(e) { assert.match(e.message,/sweep needs more than 160 samples/); }
  }
  assert.deepEqual(possible,[{start:4,cost:1}]);
});


test('matches independent enumeration for coupled socket position and slew cost',()=>{
  const geometry={anchor:{origin:[0,0,0]},parts:{
    arm:{model:'arm_example',offset:[0,0,0],box,joint:hinge},
    tip:{model:'tip_example',parent:'arm',offset:[1,0,0],box,joint:slider},
  }};
  const goals=[[1,0,0],[1,.85,0],[.1,1.8,0]], tolM=.9, travelWeight=.11;
  const joints={arm:{values:[0,30,60,90],maxSpeed:60},tip:{values:[.1,.4,.7],maxSpeed:.5}};
  const marks=goals.map((v,at)=>mark(at,'tip',v,{tolM}));
  const r=solve({geometry,marks,joints,travelWeight});
  assert.equal(r.state,'planned');
  const grid=joints.arm.values.flatMap(a=>joints.tip.values.map(b=>[a,b]));
  const scored=[];
  for(const a of grid) for(const b of grid) for(const c of grid) {
    const rows=[a,b,c];
    if(rows.every(([angle,slide])=>angle===a[0]&&slide===a[1])) continue;
    const poseCosts=rows.map(([angle,slide],i)=>{
      const radians=angle*Math.PI/180;
      return Math.hypot((1+slide)*Math.cos(radians)-goals[i][0],(1+slide)*Math.sin(radians)-goals[i][1])/tolM;
    });
    if(poseCosts.some(c=>c>1)) continue;
    let travel=0, allowed=true;
    for(let i=1;i<rows.length;i++) {
      const da=Math.abs(rows[i-1][0]-rows[i][0]), ds=Math.abs(rows[i-1][1]-rows[i][1]);
      if(da>60||ds>.5) allowed=false;
      travel+=da/8+ds/.1;
    }
    if(allowed) scored.push({rows,cost:poseCosts.reduce((a,b)=>a+b,0)+travel*travelWeight});
  }
  assert.ok(scored.length>10);
  const best=scored.sort((a,b)=>a.cost-b.cost)[0];
  assert.ok(Math.abs(best.cost-r.cost)<5.1e-7);
  assert.deepEqual(r.keys.map(k=>[k.values.arm,k.values.tip]),best.rows);
});

test('requires a moving full solution and rejects forged or overlarge search inputs',()=>{
  assert.equal(solve({...swing,marks:[swing.marks[0],{...swing.marks[0],at:2}]}).blocked.reason,'no-motion');
  const holdOrMove=solve({...swing,travelWeight:0,marks:[swing.marks[0],mark(2,'bar',[2,0,0],{tolM:3})]});
  assert.equal(holdOrMove.state,'planned');
  assert.notEqual(holdOrMove.keys[1].values.bar,0);
  for(const s of [
    {...crane,geometry:{...crane.geometry,keys:[]}},
    {...crane,joints:{arm:crane.joints.arm}},
    {...crane,joints:{arm:{values:[0,0]},tip:crane.joints.tip}},
    {...crane,joints:{arm:{values:Array.from({length:9},(_,i)=>i)},tip:{values:Array.from({length:8},(_,i)=>i/10)}}},
    {...crane,marks:[crane.marks[0],{...crane.marks[1],at:0}]},
    {...crane,marks:[crane.marks[0],mark(2,'ghost',[0,0,0])]},
  ]) assert.throws(()=>solve(s),/rig solve:/);
});

test('actual disconnected MCP finds inverse keys, rehearses the curved pose and plans a camera in one script',{timeout:300000},async()=>{
  const name='auteur-rig-inverse-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'rig.solve'})).content[0].text,/rig\.solve/);
    const r=await call('run',{code:`
      const s=${JSON.stringify(crane)};
      const keys=rig.solve(s);
      if (keys.state!=='planned') return keys;
      const model={...s.geometry,keys:keys.keys};
      const final=rig.at(rig.plan(model),2);
      const shot=rigShot.plan({rig:model,lead:'tip',camera:{offsets:[[0,-7,4],[4,-9,3]],lenses:[45,65],minHeight:.015,maxSpeedMps:20},maxChordM:.3});
      return {state:keys.state,tip:final.parts.tip.pos,camera:shot.state,audit:shot.audit.offStation,
        visual:keys.visualConfirmed,live:shot.worldClearance};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    const row=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual({...row,audit:row.audit>0},{
      state:'planned',tip:[8,20,3],camera:'planned',audit:true,visual:null,live:null,
    });
  } finally { close(); }
});
