// Independent thin-lens oracle and no-game MCP integration for authoring a rack focus.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/focus_design.mjs';

const focus=install({GtaError:Error}).globals.focus;
const cam={pos:[0,0,1.2],target:[0,1,1.2]};
const shot={
  durationS:4,camera:cam,
  lens:{focalMm:50,fNumbers:[8,2],minM:1,maxM:20,maxPullPerS:.25,startM:2},
  subjects:{label:{depthM:[1.98,2.02]},performer:{depthM:[6.8,7.2]}},
  beats:[
    {id:'label',fromS:0,toS:1,goals:{label:{maxBlurUm:25},performer:{minBlurUm:150}}},
    {id:'performer',fromS:3,toS:4,goals:{label:{minBlurUm:150},performer:{maxBlurUm:25}}},
  ],
};
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
// Independently compare actual sensor-plane location with the image distance for depth D;
// similar triangles give circle diameter as aperture width × deviation / image distance.
function circle(f,N,focused,depth) {
  function V(m) {const x=m*1000;return f*x/(x-f);}
  return f/N*Math.abs(V(focused)/V(depth)-1)*1000;
}
function minMax(f,N,s,[a,b]) {
  const edges=[circle(f,N,s,a),circle(f,N,s,b)];
  return [s>=a&&s<=b?0:Math.min(...edges),Math.max(...edges)];
}

test('two depth layers select a constant aperture, model the intervening pull, and separate optically loose apertures',()=>{
  const p=focus.plan(shot);
  assert.equal(p.state,'planned');
  assert.equal(p.fNumber,2);
  assert.equal(p.candidates[0].reason,'optical-conflict');
  assert.deepEqual(p.candidates[0].impossibleAlone,[],'the two goals conflict jointly, not alone');
  assert.equal(p.executed,false);
  assert.equal(p.runtimeFocus,null);
  assert.equal(p.visualConfirmed,null);
  const a=focus.sample(p,[0,.5,1,2,3,3.5,4]);
  assert.equal(a.frames[3].active.length,0,'no optical obligation asserted over unassigned transition');
  assert.ok(a.frames[3].distanceM>2&&a.frames[3].distanceM<6.8);
  near(a.frames[0].distanceM,2);
  for(const frame of a.frames) for(const g of frame.roles) {
    const expected=minMax(50,2,frame.distanceM,[g.nearM,g.farM]);
    near(g.minBlurUm,expected[0]);near(g.maxBlurUm,expected[1]);
    if(g.beat===g.role) assert.ok(g.maxBlurUm<=25+1e-8);
    else assert.ok(g.minBlurUm>=150-1e-8);
  }
  for(let i=1;i<p.keys.length;i++) {
    const a=p.keys[i-1],b=p.keys[i];
    assert.ok(Math.abs(a.reciprocalM-b.reciprocalM)<=.25*(b.atS-a.atS)+1e-12);
  }
});

test('both endpoints soft never certifies a continuous hold that must pass through sharp focus',()=>{
  const s={...shot,durationS:6,
    lens:{...shot.lens,fNumbers:[2],startM:2,endM:8,maxPullPerS:2},
    subjects:{window:{depthM:[3.8,4.2]}},
    beats:[{id:'soft',fromS:0,toS:6,goals:{window:{minBlurUm:130}}}]
  };
  assert.ok(minMax(50,2,2,[3.8,4.2])[0]>130);
  assert.ok(minMax(50,2,8,[3.8,4.2])[0]>130);
  const blocked=focus.plan(s);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.candidates[0].reason,'end-slew');
  assert.equal(blocked.keys,undefined);
  const legal=focus.plan({...s,beats:[
    {...s.beats[0],toS:2},{...s.beats[0],id:'return',fromS:4}
  ]});
  assert.equal(legal.state,'planned');
  const a=focus.sample(legal,[0,2,3,4,6]);
  near(a.frames[0].distanceM,2);
  near(a.frames[4].distanceM,8);
  assert.equal(a.frames[2].active.length,0);
  assert.ok(a.frames.filter(f=>f.active.length).every(f=>f.roles[0].minBlurUm>=130-1e-8));
});

test('a later lock chooses the right disconnected focus branch without a greedy early choice',()=>{
  const s={...shot,lens:{...shot.lens,fNumbers:[2],startM:undefined,maxPullPerS:0},
    subjects:{window:{depthM:[3.8,4.2]},poster:{depthM:[8,8]}},
    beats:[{id:'soft',fromS:0,toS:2,goals:{window:{minBlurUm:130}}},
      {id:'lock',fromS:2,toS:4,goals:{poster:{maxBlurUm:0}}}],
  };
  const p=focus.plan(s);
  assert.equal(p.state,'planned');
  const a=focus.sample(p,[0,2,4]);
  for(const f of a.frames) near(f.distanceM,8);
  assert.deepEqual(a.frames[1].active,['soft','lock']);
  assert.ok(a.frames[1].roles[0].minBlurUm>=130);
  near(a.frames[1].roles[1].maxBlurUm,0);
});

test('an allowed static distance does not excuse a too-fast transition or an instant switch',()=>{
  const fast=structuredClone(shot);
  fast.lens.fNumbers=[2];
  fast.lens.maxPullPerS=.02;
  const r=focus.plan(fast);
  assert.equal(r.state,'blocked');
  const {fNumber,state,reason,beat,availableS,requiredS}=r.candidates[0];
  assert.deepEqual({fNumber,state,reason,beat},{fNumber:2,state:'blocked',reason:'slew-before-beat',beat:'performer'});
  assert.ok(requiredS>availableS);
  fast.lens.maxPullPerS=100;
  fast.beats[1].fromS=fast.beats[0].toS;
  assert.equal(focus.plan(fast).candidates[0].reason,'slew-before-beat');
  fast.beats[1].fromS=.99;
  assert.throws(()=>focus.plan(fast),/ordered disjoint beats/);
});

test('per-beat envelopes cannot default to a preceding depth, and a box crossing the camera is unknown',()=>{
  const s=structuredClone(shot);
  s.subjects.performer={beatDepths:{label:[6.8,7.2]}};
  let r=focus.plan(s);
  assert.equal(r.state,'unresolved');
  assert.deepEqual(r.unresolved,[{beat:'performer',role:'performer',reason:'no-depth-envelope'}]);
  s.subjects.performer.beatDepths.performer=[6.5,7.5];
  r=focus.plan(s);
  assert.equal(r.state,'planned');
  const a=focus.sample(r,[3]);
  const w=a.frames[0].roles.find(g=>g.role==='performer');
  assert.deepEqual([w.nearM,w.farM],[6.5,7.5]);
  assert.equal(w.source,'supplied-beat-envelope');
  s.subjects.label={min:[-.1,-.4,0],max:[.1,.4,.7],frame:{pos:[.1,.2,0],rot:[0,0,0]}};
  r=focus.plan(s);
  assert.ok(r.unresolved.some(x=>x.role==='label'&&x.reason==='outside-forward-optical-domain'));
  assert.equal(r.keys,undefined);
});

test('posed boxes use axial support rather than radial distance, and sample snapshots are private',()=>{
  const s={...shot,beats:[{id:'fixed',fromS:0,toS:4,goals:{label:{maxBlurUm:900}}}],
    lens:{...shot.lens,fNumbers:[2],maxPullPerS:0},
    subjects:{label:{min:[-1,-.2,0],max:[1,.2,1],frame:{pos:[12,3,0],rot:[0,0,90]}}}};
  const p=focus.plan(s);
  assert.equal(p.state,'planned');
  const a=focus.sample(p,[0,4]);
  for(const f of a.frames) {
    near(f.distanceM,2);
    assert.deepEqual([f.roles[0].nearM,f.roles[0].farM],[2,4]);
    assert.equal(f.roles[0].source,'authored-oriented-box');
  }
  a.frames[0].roles[0].farM=100;
  assert.equal(focus.sample(p,[0]).frames[0].roles[0].farM,4);
  assert.throws(()=>focus.sample(JSON.parse(JSON.stringify(p)),[0]),/original/);
  const exact=focus.plan({...s,subjects:{label:{depthM:[2,2]}},
    beats:[{id:'fixed',fromS:0,toS:4,goals:{label:{maxBlurUm:0}}}]});
  assert.equal(exact.state,'planned');
});

test('bounded sampled oracle catches incorrect interval feasibility across randomized depth/blur demands',()=>{
  let seed=38127,nyes=0,nno=0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<80;i++) {
    const f=24+80*rand(),N=1.2+10*rand();
    const subjects={},goals={};
    for(const role of ['a','b','c']) {
      const d=1.2+9*rand(),w=rand()*.45;
      subjects[role]={depthM:[d,d+w]};
      if(rand()<.45) goals[role]={maxBlurUm:10+150*rand()};
      else goals[role]={minBlurUm:10+200*rand()};
    }
    const p=focus.plan({...shot,lens:{focalMm:f,fNumbers:[N],minM:1,maxM:20,maxPullPerS:0},
      subjects,beats:[{id:'test',fromS:0,toS:4,goals}]});
    function checks(d) {
      return Object.keys(goals).every(role=>{
        const [a,b]=minMax(f,N,d,subjects[role].depthM),g=goals[role];
        return a>=(g.minBlurUm??0)-1e-8&&b<=(g.maxBlurUm??Infinity)+1e-8;
      });
    }
    if(p.state==='planned') {
      nyes++;
      assert.ok(checks(focus.sample(p,[.5]).frames[0].distanceM));
    } else {
      nno++;
      for(let j=0;j<=2400;j++) assert.ok(!checks(1+19*j/2400),'a sampled setting met all goals in alleged impossibility '+i);
    }
  }
  assert.ok(nyes>10&&nno>10);
});

test('real disconnected MCP turns a setLayout drawing into a rack without making a game request',async()=>{
  const slot='auteur-focus-design-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
  process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const stage=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{engraving:{label:"mock exhibition plaque",source:"placeholder",box:{min:[-.35,-.02,0],max:[.35,.02,.4]}},
          model:{label:"mock glass bird",source:"placeholder",box:{min:[-.45,-.2,0],max:[.45,.2,.9]}}},
        props:{plate:{asset:"engraving",anchor:"stage",offset:[-.5,2,0],yawDeg:10},
          exhibit:{asset:"model",anchor:"stage",offset:[.7,7,0],yawDeg:24}}});
      const p=focus.plan({durationS:5,camera:{pos:[0,0,1.6],target:[0,1,1.6]},
        lens:{focalMm:55,fNumbers:[8,2.8],minM:1,maxM:15,maxPullPerS:.22,startM:2},
        subjects:{plate:stage.marks.plate.box,exhibit:stage.marks.exhibit.box},
        beats:[{id:"plate",fromS:0,toS:1,goals:{plate:{maxBlurUm:24},exhibit:{minBlurUm:150}}},
          {id:"exhibit",fromS:3,toS:5,goals:{plate:{minBlurUm:150},exhibit:{maxBlurUm:24}}}]});
      return {p,projection:focus.sample(p,[0,2,5])};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const a=JSON.parse(m[1]);
    assert.equal(a.p.state,'planned');
    assert.equal(a.p.fNumber,2.8);
    assert.equal(a.p.candidates[0].state,'blocked');
    assert.equal(a.p.visualConfirmed,null);
    assert.equal(a.projection.frames[1].active.length,0);
    assert.ok(a.projection.frames[0].roles.find(x=>x.role==='plate').maxBlurUm<=24,msg);
    assert.ok(a.projection.frames[2].roles.find(x=>x.role==='plate').minBlurUm>=150,msg);
  } finally {close();}
});
