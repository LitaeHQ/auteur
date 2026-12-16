// Analyze entire linear segments, reconstruct original supplied contacts, and exercise real offline MCP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/limb_design.mjs';

const limb=install({GtaError:Error}).globals.limb;
const norm=x=>Math.hypot(...x);
const sub=(x,y)=>x.map((a,i)=>a-y[i]);
const dot=(x,y)=>x.reduce((s,n,i)=>s+n*y[i],0);
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<=tol,x+' != '+y);
const segment=(key1,key2,t)=>key1.map((v,k)=>(1-t)*v+t*key2[k]);
const contact=(id,target,fromS=0,toS=2)=>({id,target,fromS,toS});
const simple=(a,b,target)=>({durationS:2,bodyTracks:[{id:'path',keys:[[0,a],[2,b]]}],
  limbs:{hand:{offset:[0,0,0],pole:[0,1,0],lengthsM:[.65,.65],flexDeg:[10,100],holds:[contact('test',target)]}}});

test('rejects a continuous reach that folds too far between two valid keys',()=>{
  const x=simple([-1,0,0],[1,0,0],[0,0,.4]);
  assert.ok(Math.hypot(1,.4)<1.3);
  assert.equal(limb.plan({...x,bodyTracks:[{id:'static',keys:[[0,[-1,0,0]],[2,[-1,0,0]]]}]}).state,'planned');
  const r=limb.plan(x);
  assert.equal(r.state,'blocked');
  assert.equal(r.candidates[0].counterexample.why,'too-folded');
  near(r.candidates[0].counterexample.atS,1);
  near(r.candidates[0].counterexample.actual,.4);
  assert.equal(r.visualConfirmed,null);
});

test('rejects an interior bend-pole singularity between valid poses',()=>{
  const x=simple([-.3,-1,0],[.3,-1,0],[0,0,0]);
  const r=limb.plan(x);
  assert.equal(r.state,'blocked');
  const q=r.candidates[0].counterexample;
  assert.equal(q.why,'bend-pole-singularity');
  near(q.atS,1);
  near(q.actual,0);
  assert.ok(180/Math.PI*Math.atan(.3)>8);
  assert.equal(r.runtimeContact,null);
});

test('moving-target knots join body knots, and jointly choose a lower body track for two limbs',()=>{
  const x={durationS:2,
    bodyTracks:[
      {id:'high',keys:[[0,[-.12,0,1.45]],[2,[.23,0,1.45]]]},
      {id:'low',keys:[[0,[-.12,0,1.05]],[.68,[0,0,1.01]],[2,[.23,0,1.05]]]},
    ],
    limbs:{
      boot:{lengthsM:[.48,.45],offset:[-.14,0,-.08],pole:[0,1,0],holds:[contact('step',[-.2,.11,.38])]},
      reach:{lengthsM:[.36,.34],offset:[.24,0,.26],pole:[1,0,0],holds:[contact('follow',{keys:[[0,[.44,.50,1.32]],[.45,[.44,.57,1.43]],[2,[.48,.51,1.39]]]})]},
    },
  };
  const p=limb.plan(x);
  assert.equal(p.track,'low');
  assert.equal(p.candidates[0].counterexample.role,'boot');
  assert.equal(p.candidates[0].counterexample.why,'overreach');
  assert.equal(p.roles.length,2);
  // Neither editing the caller object nor changing public plan fields can change the stored pose.
  x.limbs.boot.holds[0].target[0]=-100;
  const a=limb.pose(p,[0,.2,.45,.68,1.57,2]);
  assert.deepEqual(a.frames[2].contacts.find(r=>r.role==='reach').tip,[.44,.57,1.43]);
  for(const sample of a.frames) for(const row of sample.contacts) {
    const [u,v]=x.limbs[row.role].lengthsM;
    near(norm(sub(row.joint,row.root)),u);
    near(norm(sub(row.tip,row.joint)),v);
    assert.ok(row.poleAngleDeg>=8-1e-8);
    if(row.role==='boot') assert.deepEqual(row.tip,[-.2,.11,.38]);
  }
  a.frames[0].body[0]=100;
  assert.deepEqual(limb.pose(p,[0]).frames[0].body,[-.12,0,1.05]);
  assert.throws(()=>limb.pose(JSON.parse(JSON.stringify(p)),[0]),/original/);
});

test('a moving-contact key cannot overreach between valid body keys',()=>{
  const s=simple([0,0,0],[0,0,0],{keys:[[0,[0,0,1]],[1,[0,0,1.4]],[2,[0,0,1]]]});
  const p=limb.plan(s);
  assert.equal(p.state,'blocked');
  assert.equal(p.candidates[0].counterexample.why,'overreach');
  near(p.candidates[0].counterexample.atS,1);
});

test('touching holds cannot teleport, and gaps never fabricate motion',()=>{
  const s=simple([0,0,0],[0,0,0],[0,0,1]);
  s.limbs.hand.holds=[contact('a',[0,0,1],0,1),contact('b',[.1,0,1],1,2)];
  assert.throws(()=>limb.plan(s),/different targets/);
  s.limbs.hand.holds[1].fromS=1.1;
  let p=limb.plan(s);
  assert.equal(p.state,'planned');
  assert.deepEqual(limb.pose(p,[1.05]).frames[0].contacts,[]);
  s.limbs.hand.holds[1]=contact('b',{keys:[[1,[0,0,1]],[2,[.1,0,1]]]},1,2);
  p=limb.plan(s);
  const a=limb.pose(p,[1]);
  assert.equal(a.frames[0].contacts.length,1);
  assert.equal(a.frames[0].contacts[0].hold,'a/b');
  assert.equal(a.executed,false);
});

test('fixed source or complete timed target required, no implicit body or partial target cover',()=>{
  const x=simple([0,0,0],[0,0,0],{keys:[[.1,[0,0,1]],[2,[0,0,1]]]});
  assert.throws(()=>limb.plan(x),/cover both/);
  const y=simple([0,0,0],[0,0,0],[0,0,1]);
  y.limbs.hand.pole=[0,0,0];
  assert.throws(()=>limb.plan(y),/nonzero/);
  y.limbs.hand.pole=[0,1,0];
  y.bodyTracks[0].keys[1][0]=1;
  assert.throws(()=>limb.plan(y),/cover both/);
});

test('independent dense oracle checks 120 analytic window decisions with adversarial poles and unequal links',()=>{
  let seed=68354, yes=0,no=0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<120;i++) {
    const a=Array.from({length:3},()=>rand()*1.5-.75),b=Array.from({length:3},()=>rand()*1.5-.75);
    const target=[.35,.2,.35], s=simple(a,b,target), l=s.limbs.hand;
    l.pole=[rand()-.5,rand()-.5,rand()-.5];
    l.minPoleAngleDeg=8+22*rand();
    l.lengthsM=[.43+rand()*.45,.45+rand()*.45];
    l.flexDeg=[6+rand()*12,115+rand()*43];
    const p=limb.plan(s), [u,v]=l.lengthsM;
    const valid=t=>{
      const r=sub(target,segment(a,b,t)), span=norm(r);
      const cos=(span*span-u*u-v*v)/(2*u*v);
      if(cos< -1||cos>1) return false;
      const flex=Math.acos(cos)*180/Math.PI;
      const pole=Math.acos(Math.min(1,Math.abs(dot(l.pole,r))/(norm(l.pole)*span)))*180/Math.PI;
      return flex>=l.flexDeg[0]-1e-7&&flex<=l.flexDeg[1]+1e-7&&pole>=l.minPoleAngleDeg-1e-7;
    };
    if(p.state==='planned') {
      yes++;
      for(let j=0;j<=640;j++) assert.ok(valid(j/640),'false feasible window '+i);
    } else {
      no++;
      assert.ok(!valid(p.candidates[0].counterexample.atS/2),'nonviolating counterexample '+i);
    }
  }
  assert.ok(yes>12&&no>12,yes+' vs '+no);
});

test('real disconnected MCP grounds a foot on a stage step while the hand reaches a separate rail mark',async()=>{
  const suffix='auteur-contact-ik-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+suffix:join(tmpdir(),suffix);
  process.env.AUTEUR_DATA=join(tmpdir(),suffix+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{floor:{pos:[0,0,0]}},
        assets:{step:{label:"mock step",source:"placeholder",box:{min:[-.28,-.13,0],max:[.28,.13,.38]}},
          rail:{label:"mock rail",source:"placeholder",box:{min:[-.10,-.04,0],max:[.10,.04,1.34]}}},
        props:{step:{asset:"step",anchor:"floor",offset:[-.2,.11,0]},rail:{asset:"rail",anchor:"floor",offset:[.44,.55,0]}}});
      const top=k=>{const x=set.marks[k];return [x.pos[0],x.pos[1],x.pos[2]+x.box.max[2]]};
      const p=limb.plan({durationS:2,
        bodyTracks:[{id:"tall",keys:[[0,[-.12,0,1.45]],[2,[.23,0,1.45]]]},
           {id:"lowered",keys:[[0,[-.12,0,1.05]],[2,[.23,0,1.05]]]}],
        limbs:{boot:{lengthsM:[.48,.45],offset:[-.14,0,-.08],pole:[0,1,0],holds:[{id:"step",fromS:0,toS:2,target:top("step")}]},
          reach:{lengthsM:[.36,.34],offset:[.24,0,.26],pole:[1,0,0],holds:[{id:"rail",fromS:0,toS:2,target:top("rail")}]}}
      });
      const pose=p.state==="planned"?limb.pose(p,[0,1,2]):null;
      return {p,frames:pose?.frames};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const z=JSON.parse(m[1]);
    assert.equal(z.p.state,'planned',msg);
    assert.equal(z.p.track,'lowered');
    assert.equal(z.p.candidates[0].counterexample.why,'overreach');
    assert.equal(z.p.runtimeContact,null);
    assert.equal(z.p.visualConfirmed,null);
    for(const f of z.frames) {
      assert.deepEqual(f.contacts.find(a=>a.role==='boot').tip,[-.2,.11,.38]);
      assert.deepEqual(f.contacts.find(a=>a.role==='reach').tip,[.44,.55,1.34]);
    }
  } finally {close();}
});
