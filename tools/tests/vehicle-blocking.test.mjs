// Independent constant-arc geometry and real offline MCP staging.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/vehicle_blocking.mjs';
const vb=install({GtaError:Error}).globals.vehicleBlocking;
const rad=Math.PI/180;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const model={wheelbaseM:2,widthM:1,frontM:.4,rearM:.5};
const empty={stage:{center:[0,-2],half:[4,8]},vehicle:model,start:{pos:[0,0],yawDeg:0}};
const moves=[{travelM:-1,steerDeg:30},{travelM:-1,steerDeg:0},{travelM:-1,steerDeg:-30},{travelM:-1,steerDeg:0}];

function fromCircle(p,m,b,f) {
  const phi=p.yawDeg*rad,k=Math.tan(m.steerDeg*rad)/b,s=f*m.travelM,theta=phi+k*s;
  const [x,y]=p.pos;
  return {pos:Math.abs(k)>1e-12?[x+(Math.cos(theta)-Math.cos(phi))/k,y+(Math.sin(theta)-Math.sin(phi))/k]
    :[x-s*Math.sin(phi),y+s*Math.cos(phi)],yawDeg:(theta/rad+3600)%360};
}
function axes(yawDeg) {const a=yawDeg*rad;return [[Math.cos(a),Math.sin(a)],[-Math.sin(a),Math.cos(a)]];}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function corners(pos,yawDeg,xs,ys) {
  const [u,v]=axes(yawDeg);
  return xs.flatMap(x=>ys.map(y=>pos.map((n,i)=>n+x*u[i]+y*v[i])));
}
function rect(r) {
  return corners(r.center,r.yawDeg??0,[-r.half[0],r.half[0]],[-r.half[1],r.half[1]]);
}
function margins(spec,p) {
  const m=spec.vehicle,w=m.widthM/2;
  const a=corners(p.pos,p.yawDeg,[-w,w],[-m.rearM,m.wheelbaseM+m.frontM]);
  const stage=spec.stage, [r,f]=axes(stage.yawDeg??0);
  const local=a.map(x=>x.map((v,i)=>v-stage.center[i]));
  let lower=Math.min(stage.half[0]-Math.max(...local.map(v=>Math.abs(dot(v,r)))),
    stage.half[1]-Math.max(...local.map(v=>Math.abs(dot(v,f)))));
  for(const obs of Object.values(spec.obstacles??{})) {
    const b=rect(obs);
    const gap=Math.max(...axes(p.yawDeg).concat(axes(obs.yawDeg??0)).map(axis=>{
      const x=a.map(v=>dot(v,axis)),y=b.map(v=>dot(v,axis));
      return Math.max(Math.min(...x)-Math.max(...y),Math.min(...y)-Math.max(...x));
    }));
    lower=Math.min(lower,gap);
  }
  return lower;
}

test('rear-axle circles have nonholonomic endpoints, and body center is separate',()=>{
  const spec={...empty,start:{pos:[.3,-.25],yawDeg:17},moves};
  const r=vb.review(spec);
  assert.equal(r.state,'planned');
  let p=spec.start;
  for(const [i,s] of r.steps.entries()) {
    const q=fromCircle(p,moves[i],model.wheelbaseM,1);
    q.pos.forEach((v,j)=>near(v,s.endAxle[j]));
    near(q.yawDeg,s.endYawDeg);
    assert.ok(s.clearanceLowerBoundM>=.04);
    p=q;
  }
  const a=vb.sample(r,[0,.1,.4,.7,1]);
  near(a.frames[0].center[1],-.25+.95*Math.cos(17*rad));
  near(a.frames[4].axle[1],r.final.axle[1]);
  assert.equal(a.frames[1].gear,'reverse');
  assert.equal(a.runtimeTravel,null);
  assert.throws(()=>vb.sample(JSON.parse(JSON.stringify(r)),[0]),/original/);
});

test('both endpoints and rear-axle track clear does not prove a front corner during a turn',()=>{
  const spec={...empty,vehicle:{wheelbaseM:1,widthM:.4,frontM:.2,rearM:.2,maxSteerDeg:50},
    obstacles:{sign:{center:[-1.32,1.54],half:[.09,.09]}}};
  const move={travelM:1.8,steerDeg:45};
  const p1=fromCircle(spec.start,move,1,1);
  assert.ok(margins(spec,spec.start)>.04&&margins(spec,p1)>.04);
  const p=vb.review({...spec,moves:[move]});
  assert.equal(p.state,'blocked');
  assert.equal(p.failure.why,'envelope-intersection');
  assert.equal(p.failure.against,'sign');
  near(p.failure.fraction,.5);
  assert.equal(p.steps,undefined);
});

test('an authored body outside the stage is blocked, but unproved tolerance or incomplete search stay unresolved',()=>{
  const invalid=vb.plan({...empty,start:{pos:[4,0],yawDeg:0},goal:{pos:[0,0],yawDeg:0}});
  assert.equal(invalid.state,'blocked');
  assert.equal(invalid.failure.why,'start-envelope-intersection');
  const r=vb.review({...empty,obstacles:{rail:{center:[.79,-.8],half:[.28,1]}},moves:[{travelM:-2,steerDeg:0}]});
  assert.equal(r.state,'unresolved');
  assert.equal(r.failure.why,'start-clearance-not-proved');
  const limited=vb.plan({...empty,goal:{pos:[0,-3],yawDeg:0},search:{maxStates:1}});
  assert.equal(limited.state,'unresolved');
  assert.equal(limited.reason,'node-budget');
  assert.equal(limited.steps,undefined);
});

test('the lattice finds a reverse arc score and independent review admits each whole segment',()=>{
  const spec={...empty,stage:{center:[0,-2],half:[2,5]},obstacles:{rail:{center:[1.35,-1],half:[.3,1]}}};
  const ref=vb.review({...spec,moves});
  const p=vb.plan({...spec,goal:{pos:ref.final.axle,yawDeg:0,posTolM:.03,yawTolDeg:1},controls:{travelM:[-1,1]}});
  assert.equal(p.state,'planned');
  assert.ok(p.steps.every(x=>x.gear==='reverse'));
  assert.ok(p.steps.some(x=>x.steerDeg!==0));
  assert.ok(p.goalError.posM<.03);
  const review=vb.review({...spec,moves:p.steps.map(({travelM,steerDeg})=>({travelM,steerDeg}))});
  assert.equal(review.state,'planned');
  assert.deepEqual(review.final,p.final);
  assert.equal(p.visualConfirmed,null);
});

test('independent dense corner-projection oracle validates positive lower bounds and exact negative samples',()=>{
  let seed=505170,pass=0,fail=0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<80;i++) {
    const m={travelM:(rand()>.5?1:-1)*(.5+2.6*rand()),steerDeg:rand()*70-35};
    const s={...empty,start:{pos:[.1,-.12],yawDeg:rand()*80-40},clearanceM:.04,
      obstacles:{box:{center:[(rand()-.5)*5,(rand()-.5)*7],half:[.1+.4*rand(),.1+.5*rand()],yawDeg:180*rand()}}};
    const p=vb.review({...s,moves:[m]});
    if(p.state==='planned') {
      pass++;
      for(let j=0;j<=640;j++) assert.ok(margins(s,fromCircle(s.start,m,model.wheelbaseM,j/640))
        >=p.steps[0].clearanceLowerBoundM-1e-8,'lower bound overstated at '+i+':'+j);
    } else if(p.state==='blocked') {
      fail++;
      const f=p.failure.fraction??0,g=margins(s,fromCircle(s.start,m,model.wheelbaseM,f));
      assert.ok(g<=1e-8,'counterexample is clear in independent oracle '+i);
    }
  }
  assert.ok(pass>30&&fail>8,pass+' / '+fail);
});

test('actual disconnected MCP routes a staged van past a setLayout rail into an offset backing mark',async()=>{
  const name='auteur-vehicle-blocking-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{rail:{label:"mock exhibition rail",source:"placeholder",box:{min:[-.3,-1,0],max:[.3,1,1]}}},
        props:{rail:{asset:"rail",anchor:"stage",offset:[1.35,-1,0]}}});
      const m=set.marks.rail;
      const s={stage:{center:[0,-2],half:[2,5]},vehicle:{wheelbaseM:2,widthM:1,frontM:.4,rearM:.5},
        start:{pos:[0,0],yawDeg:0},obstacles:{rail:{center:m.pos.slice(0,2),half:m.box.max.slice(0,2),yawDeg:m.headingDeg}}};
      const g=vehicleBlocking.plan({...s,goal:{pos:[-.57136,-3.93096],yawDeg:0,posTolM:.03,yawTolDeg:1},controls:{travelM:[-1,1]}});
      const beats=g.state==="planned"?vehicleBlocking.sample(g,[0,.25,.5,1]).frames:null;
      const proof=g.state==="planned"?vehicleBlocking.review({...s,moves:g.steps.map(x=>({travelM:x.travelM,steerDeg:x.steerDeg}))}):null;
      return {g,beats,proof:proof?.state};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.equal(q.g.state,'planned',msg);
    assert.equal(q.proof,'planned');
    assert.equal(q.g.runtimeTravel,null);
    assert.ok(q.g.goalError.posM<.03);
    assert.ok(q.beats.every(p=>p.gear==='reverse'));
    assert.ok(q.g.steps.every(p=>p.clearanceLowerBoundM>=.04));
  } finally {close();}
});
