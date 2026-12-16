import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/four_bar.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';
const {fourBar:f}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dist=(a,b)=>Math.hypot(...sub(a,b));
const basic=()=>({
  durationS:2,
  pivots:{drive:[0,0],fixed:[2,0]},
  lengths:{crank:1,coupler:2,rocker:1},
  drives:{open:[[0,35],[2,80]]},
  bodies:{
    crank:{widthM:.11,layerM:0},
    coupler:{widthM:.12,layerM:.14},
    rocker:{widthM:.11,layerM:.28},
  },
});

test('both branches preserve every rigid length throughout a real closed loop',()=>{
  const b=basic();
  const p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.draft,{drive:'open',branch:'left'});
  approx(p.minTransmissionDeg,35);
  for(let i=0;i<=200;i++){
    const g=f.at(p,i*.01),{A,B,C,D}=g.pins;
    approx(dist(A,B),1);approx(dist(B,C),2);approx(dist(C,D),1);approx(dist(A,D),2);
    approx(B[0],C[0]-2);approx(B[1],C[1]);
    approx(g.pinSpeedMps.B,Math.PI/8);
    approx(g.pinSpeedMps.C,Math.PI/8);
  }
  const r=f.plan({...b,branches:['right']});
  assert.equal(r.state,'planned',JSON.stringify(r));
  const l=f.at(p,1),q=f.at(r,1);
  assert.ok(dist(l.pins.C,q.pins.C)>1);
  approx(dist(q.pins.B,q.pins.C),2);
  assert.equal(q.visualConfirmed,null);
});

test('non-parallelogram follower speed agrees with an independent centered finite difference',()=>{
  const b=basic();
  b.pivots={drive:[-.3,.2],fixed:[1.54,.08]};
  b.lengths={crank:.73,coupler:1.66,rocker:1.03};
  b.drives.open=[[0,40],[1,70],[2,125]];
  b.branches=['right'];
  const p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  for(let i=1;i<100;i++){
    const t=i*.02;if(i===50)continue;
    const a=f.at(p,t),lhs=f.at(p,t-.00001),rhs=f.at(p,t+.00001);
    approx(a.pinSpeedMps.C,dist(lhs.pins.C,rhs.pins.C)/.00002,1e-8);
    approx(dist(a.pins.C,a.pins.B),1.66);
    approx(dist(a.pins.C,a.pins.D),1.03);
  }
});

test('a tip goal selects the different offered drive and the opposite assembly branch without retuning input',()=>{
  const b=basic();
  b.drives={first:[[0,40],[2,50]],second:[[0,70],[2,60]]};
  b.tip=[2,0,.03];
  b.goals=[{id:'seal',atS:2,to:[1.5,-Math.sqrt(3)/2],withinM:.015}];
  const p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.deepEqual(p.draft,{drive:'second',branch:'right'});
  assert.equal(p.diagnostics[0].reason,'tipGoal');
  const end=f.at(p,2);
  approx(end.tip.plane[0],1.5);approx(end.tip.plane[1],-Math.sqrt(3)/2);
  approx(end.tip.world[2],.17);
  assert.equal(f.check(b,JSON.parse(JSON.stringify(p.draft))).state,'checked');
});

test('endpoint closure can be valid while the unwrapped middle of the drive is impossible',()=>{
  const b=basic();b.lengths.coupler=1.52;
  b.drives.open=[[0,105],[2,255]];
  const q=f.check(b,{drive:'open',branch:'left'});
  assert.equal(q.state,'blocked',JSON.stringify(q));
  assert.equal(q.failure.reason,'closure');
  approx(q.failure.atS,1);
  approx(q.failure.pivotGapM,3);
  assert.ok(q.failure.permitted[1]<3);
  for(const a of [105,255]){
    const end=structuredClone(b);end.drives.open=[[0,a],[2,a]];
    assert.equal(f.plan(end).state,'planned');
  }
});

test('a real but overly folded loop is a toggle-band failure, not a fictional solution',()=>{
  const b=basic();b.lengths.coupler=2.03;
  b.drives.open=[[0,145],[2,215]];
  b.limits={transmissionDeg:22};
  const q=f.check(b,{drive:'open',branch:'left'});
  assert.equal(q.state,'blocked',JSON.stringify(q));
  assert.equal(q.failure.reason,'toggleBand');
  approx(q.failure.atS,1);
  assert.ok(q.failure.actualDeg<22);
});

test('a blocker can intersect a drawn link only between its keys',()=>{
  const b=basic();
  b.blockers={pedestal:{pos:[.53,.75,0],min:[-.06,-.064,-.035],max:[.06,.064,.035]}};
  const invalid=f.check(b,{drive:'open',branch:'left'});
  assert.equal(invalid.state,'blocked',JSON.stringify(invalid));
  assert.equal(invalid.failure.reason,'envelopeOverlap');
  assert.equal(invalid.failure.link,'crank');
  assert.equal(invalid.failure.against,'pedestal');
  assert.ok(invalid.failure.atS>.3&&invalid.failure.atS<1.7);
  for(const a of [35,80]){
    const still=structuredClone(b);still.drives.open=[[0,a],[2,a]];
    assert.equal(f.plan(still).state,'planned');
  }
});

test('sample world axes from a vertical twisted rehearsal frame without changing closure',()=>{
  const b=basic();
  b.frame={pos:[12,-20,4],rotDeg:[90,13,38]};
  const p=f.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const a=f.at(p,1.3);
  for(const [id,pins] of Object.entries({crank:['A','B'],coupler:['B','C'],rocker:['D','C']})){
    const direction=sub(a.pins[pins[1]],a.pins[pins[0]]);
    const D=direction.map(x=>x/Math.hypot(...direction));
    const axis=axesFromRotation(a.links[id].rotDeg).right;
    for(const [i,x] of axis.entries())approx(x,D[i]);
  }
  approx(dist(a.pins.C,a.pins.D),1);
  assert.throws(()=>f.at({...p},1),/original/);
});

test('speed caps distinguish driver angle, modeled pin velocity, and undecidable shallow proof',()=>{
  const b=basic(),selected={drive:'open',branch:'left'};
  assert.equal(f.check({...b,limits:{maxDriveDegS:15}},selected).failure.reason,'driveRate');
  assert.equal(f.check({...b,limits:{maxPinSpeedMps:.3}},selected).failure.reason,'pinSpeed');
  const expected=f.check({...b,limits:{maxPinSpeedMps:.47}},selected);
  assert.equal(expected.state,'checked',JSON.stringify(expected));
  assert.equal(f.check({...b,limits:{maxPinSpeedMps:.47,maxDepth:0}},selected).state,'inconclusive');
  assert.equal(f.plan({...b,limits:{maxWork:1}}).reason,'searchBudget');
});

test('links on the same plane do not silently ignore their body interference at a joint',()=>{
  const b=basic();
  for(const q of Object.values(b.bodies)){q.layerM=0;q.trimM=0;}
  b.drives.open=[[0,60],[2,60]];
  const q=f.check(b,{drive:'open',branch:'left'});
  assert.equal(q.state,'blocked');
  assert.equal(q.failure.reason,'envelopeOverlap');
  const layer=basic();
  layer.drives.open=b.drives.open;
  assert.equal(f.plan(layer).state,'planned');
});

test('malformed key clocks, offered choices, omitted tip and getters are rejected without running callbacks',()=>{
  const b=basic();
  assert.throws(()=>f.check(b,{drive:'open',branch:'under'}),/offered/);
  assert.throws(()=>f.plan({...b,drives:{open:[[0,10],[1,30]]}}),/through duration/);
  assert.throws(()=>f.plan({...b,goals:[{id:'seal',atS:1,to:[0,0],withinM:.2}]}),/tip goals/);
  let ran=false;const proxy={...b};
  Object.defineProperty(proxy,'frame',{enumerable:true,get(){ran=true;return {};}});
  assert.throws(()=>f.plan(proxy),/not getters/);
  assert.equal(ran,false);
});

test('real disconnected MCP solves and audits a moving loop and renders its proxy without addon calls',{timeout:45_000},async()=>{
  const id='auteur-four-bar-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const b='+JSON.stringify(basic())+';const s=fourBar.plan(b);const a=fourBar.check(b,s.draft);const q=fourBar.at(s,1);'+
      'const p=playblast.sheet({boxes:q.links,frames:[{atS:1}],view:{pos:[1,-4,4],target:[1,.5,0],fov:48},width:128,height:72});'+
      'return {mode:s.state,branch:s.draft.branch,check:a.state,span:q.pins.C[0]-q.pins.B[0],proxy:p.image,visual:s.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',branch:'left',check:'checked',span:2,proxy:1,visual:null});
    assert.ok(p.content.some(x=>x.type==='image'&&x.mimeType==='image/png'));
  }finally{close();}
});
