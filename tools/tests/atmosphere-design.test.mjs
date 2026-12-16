// Independent ray transfer calculations and actual disconnected creative-tool composition.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/atmosphere_design.mjs';
const a=install({GtaError:Error}).globals.atmosphere;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const point=(pos,rgb=[.4,.4,.4])=>({pos,rgb});
const box=(center,half,levels,veil=[.6,.65,.7],yawDeg=0)=>({center,half,levels,veil,yawDeg});
const views={front:[0,0,1.3],side:[6,9,1.3]};
const spec={views,
  subjects:{near:{points:[point([0,2,1.3])]},far:{points:[point([0,9,1.3])]}},
  volumes:{front:box([0,1.7,1.3],[2,1.4,1],[0,.12,.3]),deep:box([0,6,1.3],[2,2,1],[0,.18,.4])},
  goals:[{id:'layers',view:'front',targets:{near:{transmission:[.96,1],maxChannelShift:.01},far:{transmission:[.4,.55]}},
    relations:[{roles:['near','far'],transmissionDelta:[.4,.65]}]},
  {id:'control',view:'side',targets:{far:{transmission:[.99,1],maxChannelShift:.01}}}],
};
const read=(p,view,roles)=>a.inspect(p,{view,roles}).rows;
const cp=structuredClone;

test('one atmosphere separates a depth layer while preserving a near target and a separate angle',()=>{
  const r=a.plan(spec);
  assert.equal(r.state,'planned');
  assert.deepEqual(r.levels,{deep:.18,front:0});
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.runtimeAtmosphere,null);
  assert.equal(r.searched.total,9);
  const [n,f]=read(r,'front',['near','far']);
  near(n.transmission,1);
  near(f.transmission,Math.exp(-.72));
  near(f.pathM.deep,4);
  near(f.opticalDepth,.72);
  const c=read(r,'side',['far'])[0];
  near(c.transmission,1);
  assert.equal(c.pathM.deep,undefined);
  assert.throws(()=>read(JSON.parse(JSON.stringify(r)),'front',['far']),/original/);
  f.rgb[0]=100;
  assert.ok(read(r,'front',['far'])[0].rgb[0]<2);
});

test('overlapping media add extinction, but spatial order still changes color with the same transmission',()=>{
  const base={views:{v:[0,0,0]},subjects:{mark:{points:[point([0,10,0],[.2,.3,.4])]}},
    goals:[{id:'one',view:'v',targets:{mark:{transmission:[0,1]}}}]};
  const volumes={warm:box([0,5,0],[1,2,1],[.15],[1,0,0]),cool:box([0,5,0],[1,2,1],[.25],[0,0,1])};
  let x=read(a.plan({...base,volumes}),'v',['mark'])[0],t=Math.exp(-1.6);
  near(x.transmission,t);
  [.2*t+.375*(1-t),.3*t,.4*t+.625*(1-t)].forEach((v,i)=>near(x.rgb[i],v));
  volumes.warm.center[1]=3;volumes.cool.center[1]=7;
  x=read(a.plan({...base,volumes}),'v',['mark'])[0];
  volumes.warm.center[1]=7;volumes.cool.center[1]=3;
  const y=read(a.plan({...base,volumes}),'v',['mark'])[0];
  near(x.transmission,y.transmission);
  assert.ok(x.rgb[0]>y.rgb[0]);
  assert.ok(x.rgb[2]<y.rgb[2]);
});

test('rotated, in-volume, and behind-target faces contribute only their finite crossed distances',()=>{
  const base={views:{v:[0,0,0]},subjects:{mark:{points:[point([0,10,0])]}},
    goals:[{id:'one',view:'v',targets:{mark:{transmission:[0,1]}}}]};
  const volumes={rot:box([0,6,0],[1,1,1],[.2],[1,1,1],45),
    startsInside:box([0,0,0],[1,1,1],[.3]),behind:box([0,12,0],[1,1,1],[.4])};
  const x=read(a.plan({...base,volumes}),'v',['mark'])[0];
  near(x.pathM.rot,2*Math.SQRT2);
  near(x.pathM.startsInside,1);
  near(x.opticalDepth,.2*2*Math.SQRT2+.3);
  assert.equal(x.pathM.behind,undefined);
});

test('one clean ray does not excuse a missed companion sample or an uncertain active boundary',()=>{
  const x=cp(spec);
  x.goals=x.goals.slice(0,1);
  x.subjects.far.points.push(point([6,9,1.3]));
  const blocked=a.plan(x);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.levels,undefined);
  const b={views:{v:[1,0,0]},subjects:{mark:{points:[point([1,8,0])]},control:{points:[point([3,8,0])]}},
    volumes:{edge:box([0,4,0],[1,1,1],[.3])},goals:[{id:'v',view:'v',targets:{mark:{transmission:[.1,.9]}}}]};
  const u=a.plan(b);
  assert.equal(u.state,'unresolved');
  assert.equal(u.failure.reason,'ray-on-active-box-boundary');
  b.goals[0].targets.control={transmission:[0,.1]};
  assert.equal(a.plan(b).state,'blocked','an uncertain path cannot erase another definite miss');
});

test('contrast uses conservative all-point cross-layer deltas, and local known values do not prove appearance',()=>{
  const x=cp(spec);x.volumes.deep.levels=[.18];x.volumes.front.levels=[0];
  x.subjects.far.points[0].rgb=[.1,.1,.1];x.subjects.far.points.push(point([0,9,1.5],[.4,.4,.4]));
  x.goals=x.goals.slice(0,1);
  x.goals[0].targets={};x.goals[0].relations=[{roles:['far','near'],lumaDelta:[.04,.5]}];
  const b=a.plan(x);
  assert.equal(b.state,'blocked');
  assert.equal(b.failure.metric,'luma-delta');
  x.goals[0].relations[0].lumaDelta=[-.2,.5];
  const p=a.plan(x);
  assert.equal(p.state,'planned');
  assert.equal(p.executed,false);
  assert.equal(p.visualConfirmed,null);
});

test('configuration and declared-ray budgets prevent oversized plans',()=>{
  const x=cp(spec);
  for(let i=0;i<4;i++) x.volumes['box'+i]=box([0,6,1.3],[2,2,1],[0,.1,.2,.3,.4]);
  assert.throws(()=>a.plan(x),/1024/);
  const b=cp(spec);b.subjects.near.points[0].pos=[0,0,1.3];
  assert.throws(()=>a.plan(b),/camera position/);
});

test('independent discrete ray marcher agrees with the exact ordered integration across rotated overlaps',()=>{
  let seed=903583;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let trial=0;trial<30;trial++) {
    const eye=[(rand()-.5)*1.3,0,.8], pos=[(rand()-.5)*1.3,10,1.3],input=[.42,.25,.63],volumes={};
    for(let i=0;i<3;i++) volumes['v'+i]=box([(rand()-.5)*1.4,2+2*i+1.6*rand(),1],
      [.4+1.5*rand(),1.1+rand(),.5+rand()],[.05+.6*rand()],[rand(),rand(),rand()],90*rand()-45);
    const p=a.plan({views:{eye},subjects:{prop:{points:[point(pos,input)]}},volumes,
      goals:[{id:'one',view:'eye',targets:{prop:{transmission:[0,1]}}}]});
    assert.equal(p.state,'planned');
    const actual=read(p,'eye',['prop'])[0], n=14000;
    let rgb=[...input],depth=0;
    const dx=pos.map((x,i)=>x-eye[i]), ds=Math.hypot(...dx)/n;
    for(let j=n-1;j>=0;j--) {
      const t=(j+.5)/n,w=eye.map((x,i)=>x+t*dx[i]);
      let k=0, source=[0,0,0];
      for(const q of Object.values(volumes)) {
        const d=w.map((x,i)=>x-q.center[i]),theta=q.yawDeg*Math.PI/180;
        const x=d[0]*Math.cos(theta)+d[1]*Math.sin(theta),y=d[1]*Math.cos(theta)-d[0]*Math.sin(theta);
        if(Math.abs(x)>q.half[0]||Math.abs(y)>q.half[1]||Math.abs(d[2])>q.half[2]) continue;
        k+=q.levels[0];source=source.map((x,i)=>x+q.levels[0]*q.veil[i]);
      }
      if(k) {
        // Independent elementary transport step, in place from the far boundary.
        rgb=rgb.map((v,i)=>v+ds*(source[i]-k*v));
        depth+=ds*k;
      }
    }
    near(actual.opticalDepth,depth,.0016);
    rgb.forEach((v,i)=>near(actual.rgb[i],v,.0016));
  }
});

test('actual disconnected MCP models rotated exhibit layers from setLayout, preserving a side-angle control',async()=>{
  const name='auteur-atmosphere-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{card:{label:"mock sign",source:"placeholder",box:{min:[-.25,-.1,0],max:[.25,.1,1.8]}}},
        props:{label:{asset:"card",anchor:"stage",offset:[0,2,0],yawDeg:12},
          exhibit:{asset:"card",anchor:"stage",offset:[0,9,0],yawDeg:40}}});
      const patch=(k,rgb)=>{const [x,y,z]=set.marks[k].pos;return {points:[{pos:[x,y,z+1.3],rgb}]};};
      const p=atmosphere.plan({views:{front:[0,0,1.3],side:[6,9,1.3]},
        subjects:{label:patch("label",[.4,.4,.4]),exhibit:patch("exhibit",[.4,.4,.4])},
        volumes:{front:{center:[0,1.7,1.3],half:[2,1.4,1],levels:[0,.12,.3],veil:[.55,.59,.65]},
          depth:{center:[0,6,1.3],half:[2,2,1],yawDeg:15,levels:[0,.18,.4],veil:[.6,.65,.7]}},
        goals:[{id:"reveal",view:"front",targets:{label:{maxChannelShift:.01},exhibit:{transmission:[.4,.55]}},
          relations:[{roles:["label","exhibit"],transmissionDelta:[.4,.65]}]},
          {id:"sideControl",view:"side",targets:{exhibit:{transmission:[.99,1],maxChannelShift:.01}}}]});
      return {p,front:atmosphere.inspect(p,{view:"front",roles:["label","exhibit"]}).rows,
        side:atmosphere.inspect(p,{view:"side",roles:["exhibit"]}).rows};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.deepEqual(q.p.levels,{depth:.18,front:0});
    assert.equal(q.front[0].transmission,1);
    assert.ok(q.front[1].transmission>.4&&q.front[1].transmission<.55);
    assert.equal(q.side[0].transmission,1);
    assert.equal(q.p.visualConfirmed,null);
  } finally {close();}
});
