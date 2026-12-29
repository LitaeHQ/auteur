import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from '../../mcp/lang/modules/nodal_fit.mjs';

const N=install({GtaError:Error}).globals.nodalFit,rad=Math.PI/180;
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const vecNear=(a,b,tol)=>a.forEach((v,i)=>near(v,b[i],tol));
const W=1920,tan=Math.tan(41*rad);
const setup=()=>({pivot:[.45,-.3],pupil:[.024,.16],
  marks:{a:[-.45,2.6],b:[.67,1.7],c:[1.28,5.9],d:[.1,10.6],e:[2.25,8.3],f:[-.46,7.8]}});
function observe(s,yawDeg,railMm=[0,0]){
  const y=yawDeg*rad,c=Math.cos(y),sine=Math.sin(y);
  const x=s.pupil[0]+railMm[0]/1000,z=s.pupil[1]+railMm[1]/1000;
  const eye=[s.pivot[0]+x*c-z*sine,s.pivot[1]+x*sine+z*c];
  return {yawDeg,railMm,observed:Object.fromEntries(Object.entries(s.marks).map(([k,p])=>{
    const a=p[0]-eye[0],b=p[1]-eye[1];
    return [k,.5+(a*c+b*sine)/(2*tan*(-a*sine+b*c))];
  }))};
}
const chart=(s=setup())=>({marks:s.marks,fovXDeg:82,imageWidthPx:W,tolerancePx:1,
  training:[observe(s,-18),observe(s,0,[5,12]),observe(s,18)],holdout:[observe(s,10,[-24,-160])]});
const options=()=>({yawsDeg:[-26,0,26],heightM:1.55,travelMm:[[-35,35],[-180,20]],maxSeamPx:1,
  marks:{close:[.41,1.8],bollard:[.01,2.7],far:[.38,10]}});
const calibrated=()=>N.calibrate(chart());

test('independently solve the pivot and both pupil components; withheld turn includes a different rail',()=>{
  const m=calibrated();
  assert.equal(m.state,'calibrated');
  vecNear(m.pivotXY,[.45,-.3]);vecNear(m.pupilOffsetMm,[24,160]);
  near(m.maxErrorPx,0,1e-9);assert.equal(m.holdout[0].yawDeg,10);
  const d=chart();d.holdout[0].observed.b+=.011;
  const q=N.calibrate(d);assert.equal(q.state,'blocked');assert.equal(q.reason,'holdout-error');
  near(q.holdout[0].errorPx,21.12,1e-7);
  const t=chart();t.training[1].observed.a+=.07;
  assert.equal(N.calibrate(t).reason,'training-error');
});

test('world coordinate translation and bounded mark noise do not spoil the solution',()=>{
  const s=setup();s.pupil=[-.045,.11];
  const shift=[9370,-6210];
  Object.values(s.marks).forEach(p=>p.forEach((x,i)=>p[i]=x+shift[i]));
  s.pivot=s.pivot.map((x,i)=>x+shift[i]);
  const c=chart(s);c.training.forEach((r,j)=>Object.keys(r.observed).forEach((k,i)=>r.observed[k]+=.00003*Math.sin(i+3*j)));
  const m=N.calibrate(c);
  assert.equal(m.state,'calibrated');
  vecNear(m.pivotXY,s.pivot,.003);vecNear(m.pupilOffsetMm,[-45,110],3);
  assert.ok(m.holdout[0].errorPx<.3);
});

test('narrow chart rank, duplicate yaw and reused validation pose cannot masquerade as calibration',()=>{
  const t=setup();
  Object.keys(t.marks).forEach(k=>t.marks[k]=[0,4]);
  assert.equal(N.calibrate(chart(t)).reason,'ill-conditioned-chart');
  const c=chart();c.training[2]=c.training[0];
  assert.equal(N.calibrate(c).reason,'insufficient-yaw-diversity');
  const w=chart();w.holdout[0].yawDeg=0;
  assert.throws(()=>N.calibrate(w),/one degree away/);
});

test('turning about the recovered center removes near/far seam shift across a new scene',()=>{
  const p=N.plan(calibrated(),options());
  assert.equal(p.state,'planned');vecNear(p.adjustmentMm,[-24,-160]);near(p.rotationRadiusMm,0);
  for(const s of p.seams){
    assert.equal(s.before.state,'fails');assert.equal(s.before.witness,'close');assert.ok(s.before.maxErrorPx>48);
    assert.equal(s.after.state,'passes');near(s.after.maxErrorPx,0);
    assert.ok(s.after.depthRatio>4);
  }
  const a=N.view(p,0),b=N.view(p,2);
  assert.notDeepEqual(a.before.pos,b.before.pos);assert.deepEqual(a.after.pos,b.after.pos);
  assert.deepEqual(a.after.rotDeg,[0,0,-26]);near(a.after.fov,52.11484254212772);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('mechanical limit leaves exact residual translation and can refuse the new seam',()=>{
  const o=options();o.travelMm=[[0,0],[-100,-90]];o.baselineMm=[5,-3];
  const p=N.plan(calibrated(),o);
  assert.equal(p.state,'blocked');vecNear(p.settingMm,[0,-100]);vecNear(p.adjustmentMm,[-5,-97]);
  vecNear(p.residualOffsetMm,[24,60]);near(p.rotationRadiusMm,Math.hypot(24,60));
  for(const s of p.seams){
    near(s.after.baselineM,2*Math.hypot(.024,.06)*Math.sin(13*rad));
    assert.ok(s.after.maxErrorPx>10);
  }
  o.maxSeamPx=200;
  assert.equal(N.plan(calibrated(),o).state,'planned');
});

test('no overlap and missing near/far spread stay unresolved despite perfect centering',()=>{
  const a=options();a.yawsDeg=[-70,70];
  let p=N.plan(calibrated(),a);
  assert.equal(p.state,'unresolved');near(p.rotationRadiusMm,0);
  assert.equal(p.seams[0].after.nominalOverlapDeg,0);
  assert.equal(p.seams[0].after.missing,'shared-marks');
  assert.equal(p.seams[0].after.maxErrorPx,null);
  a.yawsDeg=[-15,0,15];a.marks={a:[.41,10],b:[.6,11]};a.closeLoop=true;
  p=N.plan(calibrated(),a);
  assert.equal(p.state,'unresolved');assert.equal(p.seams.length,3);
  assert.deepEqual(p.seams.at(-1).indices,[2,0]);
  assert.ok(p.seams.every(s=>s.after.missing==='near-far-depth-spread'&&s.after.maxErrorPx===0));
});

test('private originals survive result edits and accessors are rejected without executing',()=>{
  const m=calibrated(),o=options(),p=N.plan(m,o),a=N.view(p,0);
  m.pupilOffsetMm[0]=300;p.residualOffsetMm[0]=300;o.yawsDeg[0]=150;
  assert.deepEqual(N.view(p,0),a);
  assert.throws(()=>N.plan({...m},o),/original calibrated/);
  assert.throws(()=>N.view({...p},0),/original seam plan/);
  let ran=false;const c=chart();
  Object.defineProperty(c.training[0].observed,'b',{get(){ran=true;return .6;}});
  assert.throws(()=>N.calibrate(c),/own data/);assert.equal(ran,false);
});
