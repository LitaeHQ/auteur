import test from 'node:test';
import assert from 'node:assert/strict';
import {install} from '../../mcp/lang/modules/pose_pins.mjs';
const a=install({GtaError:Error}).globals.posePins;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' vs '+y);
function spec(){
  const axis=[0,0,1];
  return {rig:{root:{parent:null},shoulder:{parent:'root',offset:[0,0,0],axes:[{axis,minDeg:-100,maxDeg:100}]},
    elbow:{parent:'shoulder',offset:[.4,0,0],axes:[{axis,minDeg:0,maxDeg:145,preferDeg:20}]},
    hand:{parent:'elbow',offset:[.35,0,0],axes:[{axis,minDeg:-160,maxDeg:160}]}},
    frames:[{atS:0,root:[0,0,0],pins:[{id:'one',joint:'hand',position:[.58,.2,0],positionM:.004},
      {id:'palm',joint:'hand',toward:[0,1,0],angleDeg:1}]},
      {atS:1,root:[0,0,0],pins:[{id:'one',joint:'hand',position:[.5,.27,0],positionM:.004},
        {id:'palm',joint:'hand',toward:[0,1,0],angleDeg:1}]}]};
}
function rotateZ(v,q){
  const c=q[3]*q[3]-q[2]*q[2],s=2*q[2]*q[3];
  return [c*v[0]-s*v[1],s*v[0]+c*v[1],v[2]];
}
const yaw=q=>2*Math.atan2(q[2],q[3]);
test('simultaneously refits a moving positional and directed pin at each authored key',()=>{
  const p=a.rehearse(spec());assert.equal(p.state,'planned');assert.equal(p.betweenKeys,null);assert.equal(p.runtimeContact,null);
  for(let i=0;i<2;i++){
    const x=a.at(p,i);assert.equal(x.keyState,'planned');
    assert.ok(x.pins.every(p=>p.withinLimit));assert.ok(x.pins[0].positionErrorM<.004);
    assert.ok(x.pins[1].angleErrorDeg<1);
  }
  assert.ok(p.search.numericSteps>0);
});

test('exported world root and local quaternions reproduce the intended planar pins in independent FK',()=>{
  const base=spec(),p=a.rehearse(base),x=a.keys(p);
  assert.equal(x.state,'authored');assert.equal(x.frames.length,2);
  for(const [i,p] of x.frames.entries()){
    const s=p.rotations.shoulder,b=p.rotations.elbow,w=p.rotations.hand;
    const c=rotateZ([.4,0,0],s),theta=yaw(s)+yaw(b),delta=rotateZ([.35,0,0],[0,0,Math.sin(theta/2),Math.cos(theta/2)]);
    const target=base.frames[i].pins[0].position;
    assert.ok(Math.hypot(...target.map((v,j)=>v-c[j]-delta[j]))<.004);
    const dir=theta+yaw(w);
    assert.ok(Math.abs(Math.cos(dir))<.018);assert.ok(Math.sin(dir)>.99);
  }
});

test('shared root translation satisfies separate side anchors together',()=>{
  const src={rig:{root:{parent:null},left:{parent:'root',offset:[-.3,0,0]},right:{parent:'root',offset:[.3,0,0]}},
    frames:[{atS:0,root:[0,0,0],rootBounds:{min:[0,0,0],max:[.5,.5,0]},pins:[
      {id:'leftmark',joint:'left',position:[-.10,.1,0],positionM:.001},{id:'rightmark',joint:'right',position:[.5,.1,0],positionM:.001}
    ]}]};
  const p=a.rehearse(src);assert.equal(p.state,'planned');const x=a.at(p,0);
  near(x.root[0],.2,.001);near(x.root[1],.1,.001);
  assert.ok(x.pins.every(v=>v.withinLimit));
});

test('detects an impossible pin bound and performs explicit corrective retry atomically',()=>{
  const s=spec();s.frames[1].pins[0].position=[1.0,0,0];
  const p=a.rehearse(s);assert.equal(p.state,'blocked');assert.equal(p.frames[0].state,'planned');
  assert.equal(p.frames[1].reason,'outside-maximum-chain-span');
  assert.throws(()=>a.keys(p),/correcting/);
  const x=a.at(p,0),r=a.retry(p,1,{pins:spec().frames[1].pins});
  assert.equal(r.state,'planned');assert.equal(a.keys(r).frames.length,2);
  assert.deepEqual(a.at(r,0).joints,x.joints);
});

test('solver failure under articulation limits does not claim analytic impossibility',()=>{
  const s=spec();
  for(const j of ['shoulder','elbow','hand'])s.rig[j].axes=[];s.frames=s.frames.slice(0,1);
  const p=a.rehearse(s);assert.equal(p.state,'needs-refit');
  assert.equal(p.frames[0].reason,'numeric-solver-missed-pins');assert.deepEqual(p.frames[0].missedPins,['one','palm']);
});

test('honors base pose and fixes only axes declared adjustable',()=>{
  const s=spec();const q=[0,0,Math.sin(.3),Math.cos(.3)];
  s.rig.decoration={parent:'root',offset:[0,0,1],restQuat:[0,0,0,1]};
  s.frames[0].rotations={decoration:q};
  const p=a.rehearse(s);assert.equal(p.state,'planned');
  a.keys(p).frames[0].rotations.decoration.forEach((v,i)=>near(v,q[i]));
});

test('offset and direction pins on a rotated authored 3D bind are solved jointly',()=>{
  const s={rig:{root:{parent:null},clamp:{parent:'root',offset:[0,0,0],restQuat:[0,Math.SQRT1_2,0,Math.SQRT1_2],
    axes:[{axis:[1,0,0],minDeg:-100,maxDeg:100}]}},frames:[{atS:0,root:[0,0,0],
    pins:[{id:'peg',joint:'clamp',offset:[0,.2,0],position:[.1,Math.sqrt(.03),0],positionM:.003,
      localDirection:[0,1,0],toward:[.5,Math.sqrt(.75),0],angleDeg:1.2}]}]};
  const p=a.rehearse(s);assert.equal(p.state,'planned');const x=a.at(p,0);
  assert.ok(x.pins[0].angleErrorDeg<1.2);assert.ok(x.pins[0].positionErrorM<.003);
});

test('exports pages in order and does not assume missing positions, forged receipts or bound shifts',()=>{
  const p=a.rehearse(spec()),r=a.keys(p,{limit:1});
  assert.equal(r.nextIndex,1);assert.equal(r.totalFrames,2);assert.equal(a.keys(p,{fromIndex:1}).frames[0].atS,1);
  assert.throws(()=>a.at({...p},0),/original rehearsal/);
  assert.throws(()=>a.retry(p,1,{rootBounds:{min:[1,1,1],max:[2,2,2]}}),/contain base root/);
  assert.throws(()=>a.rehearse(new Proxy(spec(),{ownKeys:()=>{throw new Error('must not run');}})),/inert data/);
});
