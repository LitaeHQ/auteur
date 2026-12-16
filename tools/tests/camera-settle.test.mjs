import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/camera_settle.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';

const C=install({GtaError:Error}).globals.cameraSettle,z=[0,0,0],rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));
const pose=(id,pos=z,rotDeg=z,fov=45,more={})=>({id,view:{pos,rotDeg,fov},...more});
const wide={translation:[10,100,60],rotation:[1000,1000,1000],zoom:[100,100,100]};
const setup=()=>({keys:[pose('one'),pose('two',[1,0,0])],limits:wide});

test('one metre with jerk limit 60 takes exactly one second in a rest-to-rest move',()=>{
  const p=C.plan(setup());
  assert.equal(p.state,'planned');near(p.durationS,1);
  assert.deepEqual(p.legs[0].limit,{axis:'translation',rate:'jerk',minimumS:1});
  equalPair(p.legs[0].peaks.translation,[15/8,10/Math.sqrt(3),60]);
  near(C.frame(p,.5).view.pos[0],.5);
  near(C.frame(p,.5).rates.translation[0],15/8);
  assert.equal(C.frame(p,p.durationS).phase,'hold');
});

test('derived velocity, acceleration and jerk meet independent dense finite differences',()=>{
  const p=C.plan(setup()),h=1e-4;
  for(let i=2;i<999;i++){
    const t=i/1000,f=x=>C.frame(p,x).view.pos[0],a=f(t-h),b=f(t),c=f(t+h),r=C.frame(p,t).rates.translation;
    const V=(c-a)/(2*h),A=(c-2*b+a)/(h*h);
    near(V,r[0],1e-6);near(A,r[1],1e-5);
    const jerk=(f(t+2*h)-2*c+2*a-f(t-2*h))/(2*h**3);
    assert.ok(Math.abs(jerk)<=60.001);
  }
  assert.deepEqual(C.frame(p,0).rates.translation,[0,0]);
  assert.deepEqual(C.frame(p,1).rates.translation,[0,0]);
});

test('backward realization delays an early mark to reach a mandatory late arrival with capped moves',()=>{
  const s={limits:wide,keys:[
    pose('one',z,z,45,{holdS:[0,2],moveS:[1,1]}),
    pose('two',[.1,0,0],z,45,{arriveS:[1,3],holdS:[.25,.5],moveS:[.7,1]}),
    pose('three',[.2,0,0],z,45,{arriveS:[4,4],holdS:[.2,.2]})
  ]};
  const p=C.plan(s);
  assert.equal(p.state,'planned');near(p.keys[1].arriveS,2.5);near(p.keys[0].holdS,1.5);near(p.keys[1].holdS,.5);
  near(p.keys[2].arriveS,4);near(p.durationS,4.2);near(p.legs[1].durationS,1);
  const x={...s,keys:[s.keys[0],{...s.keys[1],arriveS:[1,2.4]},s.keys[2]]};
  const q=C.plan(x);assert.equal(q.state,'blocked');assert.equal(q.reason,'arrival-window');
});

test('rotation crosses the yaw seam in twenty degrees, not the long Euler way',()=>{
  const p=C.plan({keys:[
    pose('one',z,[0,0,170],30,{moveS:[2,2]}),
    pose('two',z,[0,0,-170],90)
  ],limits:wide});
  assert.equal(p.state,'planned');near(p.legs[0].change.rotation,20);
  const f=C.frame(p,1);
  near(Math.abs(f.view.rotDeg[2]),180);
  near(Math.tan(f.view.fov*rad/2),Math.sqrt(Math.tan(15*rad)*Math.tan(45*rad)));
  near(f.rates.rotation[0],(15/8)*10);
});

test('at a pole, returned rotDeg preserves the authored camera basis despite Euler degeneracy',()=>{
  const rot=[90,33,67],s={keys:[pose('one',z,rot,130,{moveS:[2,2]}),pose('two',z,[89,-9,45],10)],limits:wide};
  const p=C.plan(s);
  const f=C.frame(p,0),A=axesFromRotation(f.view.rotDeg),B=axesFromRotation(rot);
  for(const k of ['right','forward','up'])equalPair(A[k],B[k]);
  assert.ok(f.view.fov<=130&&C.frame(p,p.durationS).view.fov>=10);
});

test('continuous padded path refuses a thin oriented obstruction between clear marks',()=>{
  const s={keys:[pose('one',[-5,0,0]),pose('two',[5,0,0])],limits:wide,
    blockers:{pillar:{min:[-.1,-.15,-.3],max:[.1,.15,.3],frame:{pos:[0,.4,0],rot:[0,0,22]}}}};
  assert.equal(C.plan(s).state,'planned');
  const q=C.plan({...s,clearanceM:.3});
  assert.equal(q.reason,'modeled-box-path');assert.equal(q.witness.blocker,'pillar');
  assert.ok(q.witness.fraction[0]>0&&q.witness.fraction[1]<1);
  const b=C.plan({keys:[pose('one',z,z,45,{moveS:[0,.99]}),pose('two',[1,0,0])],limits:wide});
  assert.equal(b.reason,'move-cap');assert.equal(b.witness.limit.rate,'jerk');
});

test('a zoom-only constraint can dominate and original held evidence is not forged',()=>{
  const s={keys:[pose('one',z,z,20),pose('two',z,z,90)],limits:wide};
  s.limits={...wide,zoom:[.5,1000,1000]};
  const p=C.plan(s),a=C.frame(p,p.durationS/2);
  assert.equal(p.legs[0].limit.axis,'zoom');assert.equal(p.legs[0].limit.rate,'speed');
  near(a.rates.zoom[0],.5);
  p.keys[0].holdS=111;s.keys[1].view.fov=17;
  assert.deepEqual(C.frame(p,p.durationS/2),a);
  assert.throws(()=>C.frame({...p},0),/original/);
  let ran=false;
  const trap=setup();Object.defineProperty(trap.keys[0].view,'pos',{get(){ran=true;return z;}});
  assert.throws(()=>C.plan(trap),/data fields/);assert.equal(ran,false);
});

test('a disconnected run turns three virtual camera timings into a real labelled proxy sheet',async()=>{
  const n='auteur-settle-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='cameraSettle.plan').example.replace('return p','');
    const r=await call('run',{code:src+`
      const at=[0,1.2,4.8].map(t=>cameraSettle.frame(p,t));
      const q=playblast.sheet({boxes:{subject:{min:[-.5,-.05,-.35],max:[.5,.05,.35],pos:[.3,1,1.4]}},
        frames:at.map(f=>({atS:f.atS,view:f.view})),width:128,height:72,focus:["subject"]});
      return {duration:p.durationS,steps:at.map(f=>f.phase),camera:at[1].view,visible:q.frames.map(t=>t.stats[0][1]),
        image:q.image,visual:p.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.visual,null);
    near(q.duration,5.1);assert.deepEqual(q.steps,['hold','move','hold']);
    equalPair(q.camera.pos,[.5,-5.5,1.4]);
    assert.ok(q.visible.every(n=>n>20));assert.equal(q.image,1);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    assert.equal(Buffer.from(images[0].data,'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  } finally {close();}
});
