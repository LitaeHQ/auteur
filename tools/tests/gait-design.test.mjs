// Joint time/mark solving on the public Auteur surface, without a running game.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/gait_design.mjs';
import {install as makeLimb} from '../../mcp/lang/modules/limb_design.mjs';

const gait=install({GtaError:Error}).globals.gait;
const limb=makeLimb({GtaError:Error}).globals.limb;
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const deck={center:[0,0,0],half:[1,3]};
const at=(x,y)=>({on:'deck',xy:[x,y]});
const base={durationS:2.5,supports:{deck},
  marks:{l0:at(-.13,0),r0:at(.13,0),lNear:at(-.13,.25),lFar:at(-.13,.75),r1:at(.13,1.1)},
  start:{left:'l0',right:'r0'},
  steps:[{id:'one',landS:[.65,.85],choices:['lNear','lFar']},{id:'two',landS:[1.25,1.5],choices:['r1']}],
  limits:{strideM:[.08,1.2],maxSwingMps:4},
};
const cp=structuredClone;

test('a later support stance forces a less convenient early landing',()=>{
  let s=gait.plan({...base,steps:base.steps.slice(0,1)});
  assert.equal(s.state,'planned');
  assert.equal(s.steps[0].to,'lNear');
  s=gait.plan(base);
  assert.equal(s.state,'planned');
  assert.deepEqual(s.steps.map(x=>x.to),['lFar','r1']);
  assert.deepEqual(s.steps.map(x=>x.side),['left','right']);
  assert.ok(s.steps[1].liftS-s.steps[0].landS>=.1-1e-9);
  assert.equal(s.executed,false);
  assert.equal(s.runtimeContact,null);
  assert.equal(s.visualConfirmed,null);
  const x=cp(base); x.steps[0].choices=['lNear'];
  const bad=gait.plan(x);
  assert.equal(bad.state,'blocked');
  assert.equal(bad.failure.phase,'two');
  assert.ok(bad.failure.rejected['stance-stagger']>0);
  assert.equal(bad.steps,undefined);
});

test('landing time grid is solved jointly rather than committing to preferred early cadence',()=>{
  const s=cp(base);
  s.marks.lNear.xy[1]=.44;s.marks.r1.xy[1]=.66;
  s.steps=[{id:'one',landS:[.6,.9],choices:['lNear']},{id:'two',landS:[1.1,1.1],choices:['r1']}];
  s.limits={...s.limits,cadenceS:.9,maxSwingMps:3.1};
  const solo=gait.plan({...s,steps:s.steps.slice(0,1)});
  assert.equal(solo.steps[0].landS,.9);
  const both=gait.plan(s);
  assert.equal(both.state,'planned');
  assert.equal(both.steps[0].landS,.6);
  assert.equal(both.steps[1].landS,1.1);
  assert.ok(both.steps[1].landS-both.steps[1].liftS>=both.steps[1].pathM/3.1-1e-8);
  const x=cp(s);x.steps[0].landS=[.9,.9];
  assert.ok(gait.plan(x).failure.rejected['landing-window']>0);
});

test('checks every rotated sole corner, rejects foot crossing/overlap, and honors height and yaw bounds',()=>{
  const s=cp(base);s.steps=s.steps.slice(0,1);
  s.limits.stanceWidthM=[.05,.5];
  s.supports.paver={center:[-.13,.45,.2],half:[.11,.16],yawDeg:45};
  s.marks.lFar={on:'paver',xy:[-.13,.45],yawDeg:0};s.steps[0].choices=['lFar'];
  let r=gait.plan(s);
  assert.ok(r.failure.rejected['support-edge']>0);
  s.marks.lFar.yawDeg=45;
  r=gait.plan(s);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.steps[0].landingPos,[-.13,.45,.2]);
  s.limits.maxRiseM=.11;
  assert.ok(gait.plan(s).failure.rejected['step-level']>0);
  s.limits.maxRiseM=.25;
  s.limits.maxTurnDeg=40;
  assert.ok(gait.plan(s).failure.rejected['step-yaw']>0);
  s.marks.lFar=at(.33,.45);
  assert.ok(gait.plan(s).failure.rejected['stance-width-or-crossed']>0);
  s.marks.lFar=at(.035,.07);s.limits.stanceWidthM=[.08,.45];
  assert.ok(gait.plan(s).failure.rejected['sole-overlap']>0);
});

test('pose is stationary in holds, arcs only one foot at a time, and exports immutable limb inputs',()=>{
  const s=gait.plan(base);
  assert.equal(s.state,'planned');
  const first=s.steps[0], timing=[0,first.liftS,(first.liftS+first.landS)/2,first.landS,2];
  const a=gait.pose(s,timing);
  for(const f of a.frames.slice(0,4)) assert.deepEqual(f.feet[1].pos,[.13,0,0]);
  assert.equal(a.frames[2].feet[0].state,'swing');
  assert.ok(a.frames[2].feet[0].pos[2]>.09);
  assert.equal(a.frames[1].feet[0].state,'planted');
  assert.deepEqual(a.frames[3].feet[0].pos,[-.13,.75,0]);
  const c=gait.contacts(s);
  assert.deepEqual(c.left.map(x=>[x.fromS,x.toS]),[[0,first.liftS],[first.landS,base.durationS]]);
  assert.ok(c.left[0].toS<c.left[1].fromS);
  c.left[0].target[0]=-100;s.steps[0].landingPos[0]=100;
  assert.deepEqual(gait.contacts(s).left[0].target,[-.13,0,0]);
  const p=limb.plan({durationS:2.5,bodyTracks:[{id:'walk',keys:[[0,[0,0,.92]],[.8,[0,.36,.91]],[2.5,[0,.95,.94]]]}],
    limbs:{left:{pole:[0,1,0],offset:[-.13,0,-.09],lengthsM:[.58,.53],holds:gait.contacts(s).left},
      right:{pole:[0,1,0],offset:[.13,0,-.09],lengthsM:[.58,.53],holds:gait.contacts(s).right}}});
  assert.equal(p.state,'planned');
  assert.deepEqual(limb.pose(p,[(first.liftS+first.landS)/2]).frames[0].contacts.map(x=>x.role),['right']);
  assert.throws(()=>gait.contacts(JSON.parse(JSON.stringify(s))),/original/);
  near(a.frames[2].feet[0].pos[1],.375);
});

test('known rate violations, invalid support timing and excessive search never emit contact plans',()=>{
  const s=cp(base);s.limits.maxSwingMps=.17;
  assert.ok(gait.plan(s).failure.rejected['swing-rate']>0);
  s.durationS=2.53;
  assert.throws(()=>gait.plan(s),/tickS grid/);
  s.durationS=2.5;s.limits.maxSwingMps=4;s.limits.finalBothS=1.4;
  assert.ok(gait.plan(s).failure.rejected['landing-window']>0);

  const rush={durationS:12,tickS:.05,supports:{deck},marks:{l0:at(-.13,0),r0:at(.13,0)},
    start:{left:'l0',right:'r0'},steps:[],limits:{bothS:[.05,6],maxSwingMps:8}};
  for(let n=0;n<10;n++) {
    const choices=[];
    for(let i=0;i<6;i++) {
      const id='m'+n+'x'+i;
      rush.marks[id]=at(n%2===0?-.13:.13,n%4>=2?-.25-i*.01:.25+i*.01);
      choices.push(id);
    }
    rush.steps.push({id:'s'+n,landS:[0,12],choices});
  }
  // Cycle through a bounded set of distinct authored marks, preserving the same combinatorics.
  for(let n=4;n<10;n++) for(let i=0;i<6;i++) {
    delete rush.marks['m'+n+'x'+i];
    rush.steps[n].choices[i]='m'+n%4+'x'+i;
  }
  const r=gait.plan(rush);
  assert.equal(r.state,'budget');
  assert.equal(r.searched,240000);
  assert.equal(r.steps,undefined);
});

test('bounded time search matches independent exhaustive swing/double-support enumeration',()=>{
  let seed=71462, solved=0, failed=0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let n=0;n<40;n++) {
    const s=cp(base);s.durationS=2;s.limits={...s.limits,bothS:[.1,.4],cadenceS:.54,maxSwingMps:2.4,finalBothS:.2};
    const distances=[.3,.52,.62], windows=[];
    s.marks.lNear.xy[1]=.3;s.marks.r1.xy[1]=.52;s.marks.l2=at(-.13,.92);
    s.steps=distances.map((d,i)=>{
      const lo=2+i*4+Math.floor(rand()*7),hi=Math.min(19,lo+Math.floor(rand()*8));
      windows.push([lo,hi]);return {id:'step'+i,landS:[lo/10,hi/10],choices:[['lNear','r1','l2'][i]]};
    });
    let best=Infinity;
    function descend(i,last,effort) {
      if(i===3) {best=Math.min(best,effort);return;}
      const path=2*Math.hypot(distances[i]/2,.1),[lo,hi]=windows[i];
      for(let land=lo;land<=Math.min(18,hi);land++) {
        for(let both=1;both<=4;both++) for(let swing=2;swing<=7;swing++) {
          if(last+both+swing===land&&swing/10>=path/2.4-1e-10)
            descend(i+1,land,effort+((land-last)/10-.54)**2+.02*path);
        }
      }
    }
    descend(0,0,0);
    const q=gait.plan(s);
    if(Number.isFinite(best)) {solved++;assert.equal(q.state,'planned');near(q.score,best);}
    else {failed++;assert.equal(q.state,'blocked');}
  }
  assert.ok(solved>=5&&failed>=5,solved+' vs '+failed);
});

test('real disconnected MCP turns stage step heights into alternating footsteps and fills a limb verification design',async()=>{
  const random='auteur-gait-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+random:join(tmpdir(),random);
  process.env.AUTEUR_DATA=join(tmpdir(),random+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{floor:{pos:[0,0,0]}},
        assets:{low:{label:"mock shallow step",source:"placeholder",box:{min:[-.34,-.16,0],max:[.34,.16,.18]}},
          high:{label:"mock higher step",source:"placeholder",box:{min:[-.22,-.16,0],max:[.22,.16,.35]}}},
        props:{a:{asset:"low",anchor:"floor",offset:[0,.43,0]},b:{asset:"low",anchor:"floor",offset:[0,.78,0]},
          c:{asset:"high",anchor:"floor",offset:[-.13,1.15,0]}}});
      const support=k=>{const x=set.marks[k];return {center:[x.pos[0],x.pos[1],x.pos[2]+x.box.max[2]],
        half:[x.box.max[0],x.box.max[1]],yawDeg:x.headingDeg};};
      const g=gait.plan({durationS:3,
        supports:{deck:{center:[0,0,0],half:[.4,.2]},a:support("a"),b:support("b"),c:support("c")},
        marks:{l0:{on:"deck",xy:[-.13,0]},r0:{on:"deck",xy:[.13,0]},l1:{on:"a",xy:[-.13,.43]},
          r1:{on:"b",xy:[.13,.78]},l2:{on:"c",xy:[-.13,1.15]}},
        start:{left:"l0",right:"r0"},steps:[{id:"lowLeft",landS:[.55,.8],choices:["l1"]},
          {id:"lowRight",landS:[1.25,1.5],choices:["r1"]},{id:"higherLeft",landS:[1.85,2.1],choices:["l2"]}],
        limits:{edgeM:.02,maxSwingMps:3.5}});
      const c=gait.contacts(g);
      const l=limb.plan({durationS:3,bodyTracks:[{id:"steady",keys:[[0,[0,0,.91]],[.7,[0,.28,.96]],[1.45,[0,.65,1.05]],[3,[0,1.04,1.12]]]}],
        limbs:{left:{pole:[0,1,0],offset:[-.13,0,-.08],lengthsM:[.58,.54],holds:c.left},
          right:{pole:[0,1,0],offset:[.13,0,-.08],lengthsM:[.58,.54],holds:c.right}}});
      return {g,l,contactWindows:c.left.map(h=>[h.fromS,h.toS]),frames:gait.pose(g,[0,1,2.5]).frames};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.equal(q.g.state,'planned');
    assert.equal(q.l.state,'planned',msg);
    assert.equal(q.g.runtimeContact,null);
    assert.deepEqual(q.g.steps.map(s=>s.landingPos[2]),[.18,.18,.35]);
    assert.deepEqual(q.frames[2].feet.map(f=>f.pos[2]),[.35,.18]);
    assert.equal(q.contactWindows.length,3);
  } finally {close();}
});
