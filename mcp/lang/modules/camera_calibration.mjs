// Reverse a pinhole projection from supplied 3D controls, without looking at
// media or the game. A numerically good fit alone is not a reusable camera.
import {isProxy} from 'node:util/types';
import {axesFromRotation} from './spatial.mjs';

const ex=`const marks=[
 {id:"a",world:[-2,7,-1],pixel:[371.428571,564.285714]},
 {id:"b",world:[2,7,2],pixel:[628.571429,371.428571]},
 {id:"c",world:[-2,10,2],pixel:[410,410]},
 {id:"d",world:[2,10,-1],pixel:[590,545]},
 {id:"e",world:[-3,8,2],pixel:[331.25,387.5]},
 {id:"f",world:[3,9,-2],pixel:[650,600]},
 {id:"g",world:[0,6,2],pixel:[500,350],role:"check"},
 {id:"h",world:[1,10,1],pixel:[545,455],role:"check"}
];
return cam.calibrateMarks({imageSize:[1000,1000],prior:{pos:[.3,-.4,.1],rotDeg:[1,2,-2],fov:96},marks});`;
export const api=[{
  name:'cam.calibrateMarks',
  sig:'cam.calibrateMarks({imageSize,marks,prior,bounds?,limits?})',
  returns:'{state:"calibrated"|"blocked"|"inconclusive",source,executed:false,camera,fit,holdout,conditioning?,reason?,worldClearance:null}',
  required:['state','source','executed','camera','fit','holdout','worldClearance'],
  tags:['calibration','camera solve','solve camera','camera match','perspective','marked pixel','3D landmarks','focal length','pinhole'],
  summary:'Offline reverse projection. Fit a camera’s XYZ position, three-axis orientation and optional vertical FOV from a narrow authored prior and distributed 3D stage marks matched to pixels. Requires withheld control marks, screens local sensitivity and alternate fitted solutions, and verifies the portable result’s rounded values. Supply ideal uncropped pinhole geometry only. No screenshots, files, game controls or verification of actual camera/landmark identity. See docs/camera-calibration.md.',
  example:ex,
}];
export const checks=[{name:'recover a local lens with withheld 3D controls without a world read',
  code:ex.replace('return cam.calibrateMarks','const c=cam.calibrateMarks')+
    '\nreturn c.state==="calibrated" && c.holdout.count===2 && c.holdout.worstPx<.01 && c.executed===false;',
}];

const rad=Math.PI/180, capsScale=1e5, eps=1e-8, maxSeeds=13;
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), len=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=(x,a=-1,b=1)=>Math.max(a,Math.min(b,x));
const tiltKeys=['right','forward','up'];
const rounded=(x,d=5)=>x===null?null:+x.toFixed(d)||0;
const wire=x=>rounded(x,3);
const atoms=(count)=>Array.from({length:count},(_,i)=>i);
const matrix=k=>atoms(k).map(()=>Array(k).fill(0));
const unit=(k,i)=>atoms(k).map(j=>+(i===j));
const scope=()=>({source:'supplied',executed:false,visualConfirmed:null,worldClearance:null,semanticVerdict:null});
const multiplyByBasis=(a,v)=>add(add(mul(a.right,v[0]),mul(a.forward,v[1])),mul(a.up,v[2]));

function angles(b) {
  const pitch=Math.atan2(b.forward[2],Math.hypot(b.forward[0],b.forward[1]));
  const pole=Math.hypot(b.forward[0],b.forward[1])<1e-8;
  const roll=pole?0:Math.atan2(-b.right[2],b.up[2]);
  const yaw=pole?Math.atan2(b.right[1],b.right[0]):Math.atan2(-b.forward[0],b.forward[1]);
  return [pitch/rad,roll/rad,yaw/rad];
}
function orientError(a,b) {
  return Math.acos(clamp((tiltKeys.reduce((s,k)=>s+dot(a[k],b[k]),0)-1)/2))/rad;
}
function project(c,mark,image,maxDepth) {
  const d=sub(mark.world,c.pos),depth=dot(d,c.forward);
  if(!n(depth,.05,maxDepth)) return {id:mark.id,reason:depth<.05?'behind-or-near-camera':'outside-depth-range',depth};
  const f=image[1]/(2*Math.tan(c.fov*rad/2));
  const xy=[image[0]/2+f*dot(d,c.right)/depth,image[1]/2-f*dot(d,c.up)/depth];
  return {id:mark.id,depth,xy,diff:sub(xy,mark.pixel)};
}
function evaluate(c,marks,image,maxDepth) {
  const all=marks.map(o=>project(c,o,image,maxDepth));
  const r=all.some(o=>o.reason)?null:all.flatMap(o=>o.diff);
  return {all,r,squared:r?dot(r,r):Infinity};
}
function show(ev) {
  if(!ev) return null;
  let worst=null;
  const rows=ev.all.map(o=>{
    if(o.reason) return {id:o.id,reason:o.reason,depthM:rounded(o.depth)};
    const e=len(o.diff);
    if(worst===null||e>worst.e) worst={id:o.id,e};
    return {id:o.id,errorPx:rounded(e),depthM:rounded(o.depth),predictedPx:o.xy.map(x=>rounded(x))};
  });
  return {count:rows.length,rmsPx:ev.r?rounded(Math.sqrt(ev.squared/rows.length)):null,
    worstPx:ev.r?rounded(worst.e):null,worstId:ev.r?worst.id:null,rows};
}
function normalizeGeometry(points,image) {
  let a=points[0].world,b=points[1].world,diam=0;
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++) {
    const d=len(sub(points[i].world,points[j].world));
    if(d>diam){diam=d;a=points[i].world;b=points[j].world;}
  }
  const along=mul(sub(b,a),1/diam);
  let lateral=0,normal=null;
  for(const z of points) {
    const v=cross(along,sub(z.world,a)), d=len(v);
    if(d>lateral){lateral=d;normal=mul(v,1/d);}
  }
  const off=normal?Math.max(...points.map(z=>Math.abs(dot(normal,sub(z.world,a))))):0;
  const pixels=image.map((size,k)=>(Math.max(...points.map(p=>p.pixel[k]))-Math.min(...points.map(p=>p.pixel[k])))/size);
  return {diameterM:diam,widthFraction:pixels[0],heightFraction:pixels[1],noncoplanarFraction:off/diam,lateralFraction:lateral/diam};
}
// Small pivoted solver; never interprets a singular matrix as a camera.
function solve(a,b) {
  const k=a.length, m=a.map((r,i)=>[...r,b[i]]), scale=Math.max(...a.flatMap(row=>row.map(Math.abs)));
  if(!Number.isFinite(scale)||scale<=0)return null;
  for(let i=0;i<k;i++) {
    let p=i;
    for(let j=i+1;j<k;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;
    if(Math.abs(m[p][i])<=1e-12*scale)return null;
    [m[i],m[p]]=[m[p],m[i]];
    const z=m[i][i];for(let j=i;j<=k;j++)m[i][j]/=z;
    for(let h=0;h<k;h++)if(h!==i) {
      const t=m[h][i];for(let j=i;j<=k;j++)m[h][j]-=t*m[i][j];
    }
  }
  const x=m.map(row=>row[k]);
  return x.every(Number.isFinite)?x:null;
}
function normal(m,r) {
  const k=m[0].length,A=matrix(k),b=Array(k).fill(0);
  for(const [h,row] of m.entries())for(let i=0;i<k;i++) {
    b[i]-=row[i]*r[h];
    for(let j=0;j<k;j++) A[i][j]+=row[i]*row[j];
  }
  return {A,b};
}
function derivative(fn,x,baseline) {
  const cols=[];
  for(let j=0;j<x.length;j++) {
    const step=1e-4,a=[...x],b=[...x];
    a[j]-=step;b[j]+=step;
    const low=fn(a).r, high=fn(b).r;
    if(low&&high) cols.push(mul(sub(high,low),.5/step));
    else if(high) cols.push(mul(sub(high,baseline),1/step));
    else if(low) cols.push(mul(sub(baseline,low),1/step));
    else return null;
  }
  return baseline.map((_,i)=>cols.map(c=>c[i]));
}
function optimise(fn,seed) {
  let x=seed, e=fn(seed), damping=.001;
  if(!e.r)return null;
  for(let i=0;i<48;i++) {
    const j=derivative(fn,x,e.r);
    if(!j)break;
    const {A,b}=normal(j,e.r);
    if(len(b)<1e-9)break;
    for(let h=0;h<x.length;h++)A[h][h]+=damping*Math.max(A[h][h],1e-9);
    const delta=solve(A,b);
    if(!delta)break;
    const y=add(x,delta).map(v=>clamp(v));
    const q=fn(y);
    if(q.squared<e.squared-1e-12){x=y;e=q;damping=Math.max(1e-9,damping/3);}
    else if((damping*=6)>1e8)break;
    if(e.squared<1e-14)break;
  }
  return {x,e};
}
function candidates(k) {
  const z=Array(k).fill(0), out=[z];
  for(const j of [1,3,5,0,2]) for(const dir of [-1,1]) out.push(mul(unit(k,j),.42*dir));
  if(k===7) for(const d of [-1,1]) {
    const x=[...z];x[1]=.55*d;x[6]=.55*d;out.push(x);
  }
  return out.slice(0,maxSeeds);
}

export function install({GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('camera calibration: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');return d?.value;
  }
  function record(o,names,where) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'need a plain '+where+' record');
    const p=Object.getPrototypeOf(o);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'need a plain '+where+' record');
    const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function vector(v,k,s,why) {
    const a=array(v,k,k,why);
    need(a.every(t=>n(t,-s,s)),why);return a;
  }
  function calibrateMarks(input) {
    const {imageSize,marks:markList,prior:guess,bounds={},limits={}}=
      record(input,['imageSize','marks','prior','bounds','limits'],'request');
    const img=array(imageSize,2,2,'image size must be [width,height]');
    need(img.every(x=>int(x,200,10000))&&n(img[0]/img[1],.25,4),'need bounded raster size and aspect');
    const {pos,rotDeg,fov}=record(guess,['pos','rotDeg','fov'],'prior');
    const p=vector(pos,3,capsScale,'need prior world XYZ'), r=vector(rotDeg,3,360,'need prior order-2 XYZ degrees');
    need(n(fov,10,130),'prior needs vertical FOV in 10..130°');
    const {positionM=3,angleDeg=16,fovDeg=Math.min(12,fov-10,130-fov)}=
      record(bounds,['positionM','angleDeg','fovDeg'],'search bounds');
    need(n(positionM,.05,30)&&n(angleDeg,.5,39)&&n(fovDeg,0,35)&&fov-fovDeg>=10&&fov+fovDeg<=130&&
      (fovDeg===0||fovDeg>=.05),'invalid search bounds; use fovDeg:0 for a known fixed lens');
    const {maxErrorPx=2,maxHoldoutPx=2.5,minFrameFraction=.12,minDepthFraction=.025,maxDepthM=350,
      maxMPerPx=.35,maxDegPerPx=2,maxFovPerPx=2}=
      record(limits,['maxErrorPx','maxHoldoutPx','minFrameFraction','minDepthFraction','maxDepthM',
        'maxMPerPx','maxDegPerPx','maxFovPerPx'],'review limits');
    need(n(maxErrorPx,.05,25)&&n(maxHoldoutPx,.05,25)&&n(minFrameFraction,.03,.6)&&n(minDepthFraction,.005,.35)&&
      n(maxDepthM,1,1000)&&n(maxMPerPx,.0001,5)&&n(maxDegPerPx,.001,8)&&n(maxFovPerPx,.001,8),'invalid review limits');
    const marks=array(markList,8,24,'supply 8..24 total fit and check marks').map(raw=>{
      const {id:name,world,pixel,role='fit'}=record(raw,['id','world','pixel','role'],'mark');
      need(id(name)&&(role==='fit'||role==='check'),'use a bounded mark ID and fit/check role');
      const xy=array(pixel,2,2,'mark needs [x,y] raster pixels');
      need(xy.every((t,i)=>n(t,0,img[i])),'mark lies outside declared image');
      return {id:name,world:vector(world,3,capsScale,'mark needs surveyed XYZ'),pixel:xy,role};
    });
    const fitting=marks.filter(m=>m.role==='fit'), holdout=marks.filter(m=>m.role==='check');
    need(int(fitting.length,6,16)&&int(holdout.length,2,8),'need 6..16 fit marks and 2..8 independent check marks');
    need(new Set(marks.map(m=>m.id)).size===marks.length&&marks.every((m,i)=>marks.slice(0,i).every(z=>
      len(sub(m.world,z.world))>=.01&&len(sub(m.pixel,z.pixel))>=.5)),'marks must refer to distinct world points and distinct pixels');
    const g=normalizeGeometry(fitting,img), geometry=Object.fromEntries(Object.entries(g).map(([k,v])=>[k,rounded(v)]));
    const fail=(state,reason,detail={})=>({...scope(),state,reason,camera:null,geometry,
      fit:{count:fitting.length},holdout:{count:holdout.length},...detail});
    if(g.noncoplanarFraction<minDepthFraction||g.lateralFraction<minDepthFraction)
      return fail('inconclusive','insufficient-three-dimensional-anchors');
    if(Math.min(g.widthFraction,g.heightFraction)<minFrameFraction)
      return fail('inconclusive','fit-marks-too-concentrated-in-frame');
    const b=axesFromRotation(r), dims=fovDeg===0?6:7, seeds=candidates(dims);
    function camera(x) {
      const rel=axesFromRotation(x.slice(3,6).map(v=>v*angleDeg));
      const basis=Object.fromEntries(tiltKeys.map(k=>[k,multiplyByBasis(b,rel[k])]));
      return {...basis,pos:add(p,x.slice(0,3).map(v=>v*positionM)),fov:fov+(x[6]??0)*fovDeg};
    }
    const test=(x)=>evaluate(camera(x),fitting,img,maxDepthM);
    const maxOf=e=>e.r?Math.max(...e.all.map(o=>len(o.diff))):Infinity;
    const trials=seeds.map(seed=>optimise(test,seed)).filter(Boolean)
      .sort((a,b)=>a.e.squared-b.e.squared);
    const search={starts:seeds.length,usable:trials.length,notExhaustive:true,fixedFov:dims===6};
    if(!trials.length)return fail('inconclusive','no-prior-start-with-positive-depth',{search});
    const acceptable=trials.filter(f=>maxOf(f.e)<=maxErrorPx+eps);
    if(!acceptable.length) {
      return fail('blocked','fit-reprojection',{search,fit:show(trials[0].e)});
    }
    // Withheld rows never enter the optimization or improve the fit.
    const all=acceptable.map(t=>({...t,c:camera(t.x),check:evaluate(camera(t.x),holdout,img,maxDepthM)}));
    const eligible=all.filter(t=>maxOf(t.check)<=maxHoldoutPx+eps);
    if(!eligible.length) {
      const a=all[0];
      return fail('blocked','holdout-reprojection',{search,fit:show(a.e),holdout:show(a.check)});
    }
    const a=eligible[0], other=eligible.find(b=>len(sub(a.c.pos,b.c.pos))>.12||orientError(a.c,b.c)>.8||Math.abs(a.c.fov-b.c.fov)>.8);
    const detail={search,fit:show(a.e),holdout:show(a.check)};
    if(other) return fail('inconclusive','distinct-compatible-local-fits',{...detail,
      alternate:{positionDifferenceM:rounded(len(sub(a.c.pos,other.c.pos))),orientationDifferenceDeg:rounded(orientError(a.c,other.c)),
        fovDifferenceDeg:rounded(Math.abs(a.c.fov-other.c.fov))}});
    if(a.x.some(x=>Math.abs(x)>=.995)) return fail('inconclusive','solution-on-search-boundary',detail);
    const jac=derivative(test,a.x,a.e.r);
    if(!jac)return fail('inconclusive','unusable-local-sensitivity',detail);
    const {A}=normal(jac,a.e.r);
    const invDiag=atoms(dims).map(i=>solve(A,unit(dims,i))?.[i]);
    if(invDiag.some(z=>!Number.isFinite(z)||z<=0))return fail('inconclusive','unusable-local-sensitivity',detail);
    const meters=Math.sqrt(invDiag[0]+invDiag[1]+invDiag[2])*positionM;
    const orient=Math.sqrt(invDiag[3]+invDiag[4]+invDiag[5])*angleDeg;
    const lens=dims===6?null:Math.sqrt(invDiag[6])*fovDeg;
    const conditioning={mPerPx:rounded(meters),localRotationDegPerPx:rounded(orient),fovDegPerPx:rounded(lens),
      scope:'first-order-unit-total-fit-pixel-residual'};
    if(meters>maxMPerPx||orient>maxDegPerPx||lens!==null&&lens>maxFovPerPx)
      return fail('inconclusive','unstable-local-projection',{...detail,conditioning});
    // Use the *exportable* three-decimal camera for the returned residuals.
    const wireCamera={pos:a.c.pos.map(wire),rotDeg:angles(a.c).map(wire),fov:wire(a.c.fov),imageSize:img};
    if(wireCamera.pos.some(v=>!n(v,-capsScale,capsScale)))
      return fail('inconclusive','portable-position-outside-domain',{...detail,conditioning});
    const wc={...wireCamera,...axesFromRotation(wireCamera.rotDeg)};
    const fa=evaluate(wc,fitting,img,maxDepthM), ho=evaluate(wc,holdout,img,maxDepthM);
    if(maxOf(fa)>maxErrorPx+eps||maxOf(ho)>maxHoldoutPx+eps)
      return fail('inconclusive','portable-precision-exceeds-pixel-limit',{
        ...detail,portableErrors:{fit:show(fa),holdout:show(ho)},conditioning});
    return {...scope(),state:'calibrated',camera:wireCamera,geometry,search,fit:show(fa),holdout:show(ho),conditioning};
  }
  return {into:{cam:{calibrateMarks}}};
}
