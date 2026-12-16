// Fit a yaw head pivot and effective entrance-pupil offset from horizontal chart bearings.
import {isProxy} from 'node:util/types';

const tags=['nodal point','entrance pupil','panorama alignment','tripod yaw','stitch seam','parallax','near far alignment'];
const demo=`const marks={
  a:[-.45,2.6], b:[.67,1.7], c:[1.28,5.9],
  d:[.1,10.6], e:[2.25,8.3], f:[-.46,7.8]
};
const obs=(yawDeg,railMm=[0,0])=>{
  const y=yawDeg*Math.PI/180,r=[Math.cos(y),Math.sin(y)],f=[-r[1],r[0]],
    eye=r.map((x,i)=>[.45,-.3][i]+x*(.024+railMm[0]/1000)+f[i]*(.16+railMm[1]/1000));
  const u=p=>{const [x,z]=p.map((q,i)=>q-eye[i]);
    return .5+(x*r[0]+z*r[1])/(2*Math.tan(41*Math.PI/180)*(x*f[0]+z*f[1]));};
  return {yawDeg,railMm,observed:Object.fromEntries(Object.entries(marks).map(([k,p])=>[k,u(p)]))};
};
const m=nodalFit.calibrate({marks,fovXDeg:82,imageWidthPx:1920,
  training:[obs(-18),obs(0,[5,12]),obs(18)],holdout:[obs(10,[-24,-160])],tolerancePx:1});
const p=nodalFit.plan(m,{yawsDeg:[-26,0,26],heightM:1.55,
  travelMm:[[-35,35],[-180,20]],maxSeamPx:1,
  marks:{close:[.41,1.8],bollard:[.01,2.7],far:[.38,10]}});
`;
const box='{close:{pos:[.41,1.8,1.55],min:[-.09,-.03,-.20],max:[.09,.03,.20]},far:{pos:[.38,10,1.55],min:[-.5,-.05,-.8],max:[.5,.05,.8]}}';
export const api=[
  {name:'nodalFit.calibrate',sig:'nodalFit.calibrate({marks,fovXDeg,imageWidthPx,training,holdout,tolerancePx?})',
    returns:'{state:"calibrated"|"blocked",pivotXY?,pupilOffsetMm?,training?,holdout?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo.split('const p=')[0]+'return m',
    summary:'Offline. Recover fixed yaw pivot and two-axis pupil offset from known chart marks and observed horizontal bearings at several turns. Require new held-out yaw settings. See docs/nodal-fit.md.'},
  {name:'nodalFit.plan',sig:'nodalFit.plan(originalCalibration,{yawsDeg,marks,heightM,travelMm,baselineMm?,aspect?,maxSeamPx?,minSharedMarks?,minDepthRatio?,edgeMarginFrac?,closeLoop?})',
    returns:'{state:"planned"|"blocked"|"unresolved",adjustmentMm,seams,visualConfirmed:null}',
    required:['state','adjustmentMm','seams','visualConfirmed'],tags,example:demo+'return p',
    summary:'Offline. Minimise camera-center orbit on two bounded slides, then measure rotation-only parallax in pixels at authored near/far seam marks, checking actual shared horizontal coverage. No stitching or physical lens claims.'},
  {name:'nodalFit.view',sig:'nodalFit.view(originalPlan,index)',
    returns:'{state:"modeled",before,after,yawDeg,visualConfirmed:null}',
    required:['state','before','after','visualConfirmed'],tags,example:demo+'return nodalFit.view(p,1)',
    summary:'Offline. Read baseline and aligned playblast-ready yaw poses; includes optional residual offset when rail travel cannot center the effective projection.'},
  {name:'nodalFit.preview',sig:'nodalFit.preview(originalPlan,{boxes,pair?,focus?,width?,height?,attach?})',
    returns:'{state:"proxy_rendered",review,order,visualConfirmed:null}',
    required:['state','review','order','visualConfirmed'],tags,example:demo+'return nodalFit.preview(p,{boxes:'+box+',focus:["close","far"]})',
    summary:'Offline. Attach an unstitched four-tile proxy of two turning views, before and after the solved adjustment. Cannot establish missing overlap or certify a panorama.'}
];
const flags={source:'authored-yaw-pivot',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal fixed-pupil rectilinear yaw model, declared planar mark correspondences and horizontal overlap only. No occlusion, lens distortion, focus breathing, image stitch, real lens or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,epsilon=1e-10,clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),mag=x=>Math.hypot(...x);
const sc=(a,x)=>a.map(t=>t*x),add=(a,b)=>a.map((x,i)=>x+b[i]);
function basis(yaw){
  const c=Math.cos(yaw*rad),s=Math.sin(yaw*rad);
  return {right:[c,s],forward:[-s,c]};
}
function rotate(a,b){return add(sc(b.right,a[0]),sc(b.forward,a[1]));}
function angle(a,b){return ((b-a+540)%360+360)%360-180;}
function eye(model,frame,rail){
  const d=add(model.pupilM,sc(rail,.001));
  return add(model.pivotXY,rotate(d,frame));
}
function project(frame,v,tan){
  const depth=dot(v,frame.forward);
  return {depth,u:depth>.05?.5+dot(v,frame.right)/(2*tan*depth):null};
}
// Reorthogonalized modified Gram-Schmidt. Use four columns directly; do not
// square the condition number with normal equations on short yaw arcs.
function fit(rows,rhs){
  const Q=[],R=Array.from({length:4},()=>[0,0,0,0]);
  for(let i=0;i<4;i++){
    let u=rows.map(r=>r[i]);
    for(let pass=0;pass<2;pass++)for(let j=0;j<i;j++){
      const c=dot(Q[j],u);R[j][i]+=c;u=sub(u,sc(Q[j],c));
    }
    const l=mag(u);if(l<1e-7)return null;
    R[i][i]=l;Q.push(sc(u,1/l));
  }
  const ys=Q.map(v=>dot(v,rhs)),out=[0,0,0,0],diagonal=R.map((r,i)=>r[i]);
  const diagonalRatio=Math.max(...diagonal)/Math.min(...diagonal);
  if(diagonalRatio>5000)return null;
  for(let i=3;i>=0;i--){
    out[i]=(ys[i]-R[i].slice(i+1).reduce((s,c,j)=>s+c*out[i+1+j],0))/R[i][i];
  }
  return {out,diagonalRatio};
}
function residual(model,rows,points){
  let highest=0,invalid=false;
  const checks=rows.map(r=>{
    const f=basis(r.yawDeg),E=eye(model,f,r.railMm);
    let errorPx=0,witness=null,issue=null;
    for(const [id,u] of Object.entries(r.observed)){
      const z=project(f,sub(points[id],E),model.tan);
      if(z.u===null){issue='mark-behind-eye';witness=id;invalid=true;break;}
      const error=Math.abs(z.u-u)*model.width;
      if(error>errorPx){errorPx=error;witness=id;}
    }
    highest=Math.max(highest,errorPx);
    return {yawDeg:r.yawDeg,railMm:r.railMm,marks:Object.keys(r.observed).length,errorPx:issue?null:errorPx,witness,issue};
  });
  return {checks,highest,invalid};
}
function seam(model,yA,yB,marks,rail,limits){
  const a=basis(yA),b=basis(yB),ea=eye(model,a,rail),eb=eye(model,b,rail),min=limits.edge,max=1-min;
  const nominalOverlapDeg=Math.max(0,model.fovXDeg-Math.abs(angle(yA,yB)));
  const both=[],excluded=[];
  for(const [id,mark] of Object.entries(marks)){
    const pivotDistanceM=mag(sub(mark,model.pivotXY));
    if(pivotDistanceM<.05){excluded.push({id,reason:'mark-too-close-to-pivot'});continue;}
    const va=sub(mark,ea),vb=sub(mark,eb),pa=project(a,va,model.tan),pb=project(b,vb,model.tan);
    if(pa.u===null||pb.u===null||!num(pa.u,min,max)||!num(pb.u,min,max)){
      excluded.push({id,reason:pa.u===null||pb.u===null?'behind-one-view':'not-shared-with-edge-margin'});
      continue;
    }
    const ex=project(b,va,model.tan),ey=project(a,vb,model.tan);
    if(ex.u===null||ey.u===null){excluded.push({id,reason:'rotation-warp-singularity'});continue;}
    const aToB=(ex.u-pb.u)*model.width,bToA=(ey.u-pa.u)*model.width;
    both.push({id,pivotDistanceM,u:[pa.u,pb.u],aToBPx:aToB,bToAPx:bToA,
      worstPx:Math.max(Math.abs(aToB),Math.abs(bToA))});
  }
  const far=both.reduce((a,b)=>!a||a.pivotDistanceM<b.pivotDistanceM?b:a,null);
  const close=both.reduce((a,b)=>!a||a.pivotDistanceM>b.pivotDistanceM?b:a,null);
  const ratio=far&&close?far.pivotDistanceM/close.pivotDistanceM:null;
  const worst=both.reduce((a,b)=>!a||a.worstPx<b.worstPx?b:a,null);
  const enough=both.length>=limits.minMarks&&ratio!==null&&ratio>=limits.minRatio;
  return {state:worst&&worst.worstPx>limits.budget+epsilon?'fails':enough?'passes':'unresolved',
    baselineM:mag(sub(ea,eb)),nominalOverlapDeg,marks:both,excluded,depthRatio:ratio,maxErrorPx:worst?.worstPx??null,
    witness:worst?.id??null,
    ...(enough?{}:{missing:both.length<limits.minMarks?'shared-marks':'near-far-depth-spread'})};
}

export function install({GtaError,globals}) {
  const fitStore=new WeakMap(),planStore=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('nodalFit: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  function named(x,lo,hi,label){
    const row=fields(x,null,label),ids=Object.keys(row).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple IDs');
    return Object.fromEntries(ids.map(k=>[k,row[k]]));
  }
  function planar(x,lo,label){
    const marks=named(x,lo,32,label);
    return Object.fromEntries(Object.entries(marks).map(([k,p])=>[k,vector(p,2,-10000,10000,k+' XY')]));
  }
  function calibrate(input){
    const x=fields(input,['marks','fovXDeg','imageWidthPx','training','holdout','tolerancePx'],'calibrate'),
      {fovXDeg,imageWidthPx:width,tolerancePx=2}=x,points=planar(x.marks,4,'calibration marks');
    need(num(fovXDeg,25,130)&&Number.isInteger(width)&&num(width,128,16000)&&num(tolerancePx,.02,30),
      'invalid horizontal fov, image width or tolerance');
    function read(v){
      const o=fields(v,['yawDeg','railMm','observed'],'view observation'),
        m=named(o.observed,2,16,'observed marks'),railMm=vector(o.railMm??[0,0],2,-2000,2000,'railMm');
      need(num(o.yawDeg,-360,360),'yawDeg must be -360..360');
      need(Object.keys(m).every(k=>Object.hasOwn(points,k)&&num(m[k],0,1)),'observations must use named marks with u in 0..1');
      return {yawDeg:o.yawDeg,railMm,observed:m};
    }
    const training=list(x.training,3,16,'training').map(read),withheld=list(x.holdout,1,16,'holdout').map(read);
    const distinct=[];
    for(const r of training)if(distinct.every(y=>Math.abs(angle(y,r.yawDeg))>=1))distinct.push(r.yawDeg);
    if(distinct.length<3)return {...flags,state:'blocked',reason:'insufficient-yaw-diversity'};
    need(withheld.every(row=>training.every(t=>Math.abs(angle(t.yawDeg,row.yawDeg))>=1)),
      'holdout yaw must be at least one degree away from every fitted yaw');
    const keys=new Set(training.flatMap(v=>Object.keys(v.observed)));
    if(keys.size<4)return {...flags,state:'blocked',reason:'insufficient-target-diversity'};
    const mean=[...keys].reduce((r,k)=>add(r,points[k]),[0,0]).map(x=>x/keys.size);
    const tan=Math.tan(fovXDeg*rad/2),A=[],z=[];
    for(const t of training){
      const b=basis(t.yawDeg),shift=rotate(sc(t.railMm,.001),b);
      for(const [id,u] of Object.entries(t.observed)){
        const k=(u-.5)*2*tan,d=sub(b.right,sc(b.forward,k)),w=sc(d,1/mag(d));
        A.push([...w,dot(w,b.right),dot(w,b.forward)]);
        z.push(dot(w,sub(sub(points[id],mean),shift)));
      }
    }
    const q=fit(A,z);
    if(!q)return {...flags,state:'blocked',reason:'ill-conditioned-chart'};
    const model={pivotXY:add(q.out.slice(0,2),mean),pupilM:q.out.slice(2),fovXDeg,tan,width};
    if(mag(model.pupilM)>2)return {...flags,state:'blocked',reason:'implausible-pupil-offset'};
    const train=residual(model,training,points),hold=residual(model,withheld,points);
    const reason=train.invalid||hold.invalid?'behind-fit':train.highest>tolerancePx?'training-error':
      hold.highest>tolerancePx?'holdout-error':null;
    const out=structuredClone({...flags,state:reason?'blocked':'calibrated',reason,pivotXY:model.pivotXY,
      pupilOffsetMm:sc(model.pupilM,1000),training:train.checks,holdout:hold.checks,maxErrorPx:Math.max(train.highest,hold.highest),
      diagonalRatio:q.diagonalRatio});
    if(!reason)fitStore.set(out,model);
    return out;
  }
  function plan(original,input){
    const m=fitStore.get(original);need(m,'expected original calibrated model');
    const x=fields(input,['yawsDeg','marks','heightM','travelMm','baselineMm','aspect','maxSeamPx','minSharedMarks',
      'minDepthRatio','edgeMarginFrac','closeLoop'],'plan');
    const yaws=list(x.yawsDeg,2,12,'yawsDeg');
    need(yaws.every(y=>num(y,-360,360))&&yaws.every((y,i)=>yaws.slice(0,i).every(a=>Math.abs(angle(a,y))>=1)),
      'use distinct yaw views with at least one degree separation');
    const {heightM,aspect=16/9,maxSeamPx:budget=2,minSharedMarks:minMarks=2,minDepthRatio:minRatio=1.5,edgeMarginFrac:edge=.035,
      closeLoop=false}=x;
    need(num(heightM,-500,500)&&num(aspect,.4,4)&&num(budget,0,2000)&&Number.isInteger(minMarks)&&num(minMarks,2,16)&&
      num(minRatio,1,1000)&&num(edge,0,.4)&&typeof closeLoop==='boolean','invalid seam options');
    need(!closeLoop||yaws.length>=3,'closed loop needs three or more yaws');
    const marks=planar(x.marks,minMarks,'seam marks');
    const fov=2*Math.atan(m.tan/aspect)/rad;
    need(num(fov,10,130),'output aspect produces unsupported vertical FOV');
    const ranges=list(x.travelMm,2,2,'travelMm').map(r=>{
      const a=vector(r,2,-2000,2000,'travel range');need(a[0]<=a[1],'travel range must be ordered');return a;
    });
    const baseline=vector(x.baselineMm??[0,0],2,-2000,2000,'baselineMm');
    const ideal=sc(m.pupilM,-1000),setting=ideal.map((v,i)=>clamp(v,...ranges[i])),
      adjustment=sub(setting,baseline),residual=add(sc(m.pupilM,1000),setting);
    const pairs=yaws.slice(1).map((_,i)=>[i,i+1]);if(closeLoop)pairs.push([yaws.length-1,0]);
    const seams=pairs.map(([a,b])=>({indices:[a,b],yawDeg:[yaws[a],yaws[b]],
      before:seam(m,yaws[a],yaws[b],marks,baseline,{budget,minMarks,minRatio,edge}),
      after:seam(m,yaws[a],yaws[b],marks,setting,{budget,minMarks,minRatio,edge})}));
    const state=seams.some(s=>s.after.state==='fails')?'blocked':seams.some(s=>s.after.state==='unresolved')?'unresolved':'planned';
    const out=structuredClone({...flags,state,pivotXY:m.pivotXY,baselineMm:baseline,idealSettingMm:ideal,settingMm:setting,
      adjustmentMm:adjustment,residualOffsetMm:residual,rotationRadiusMm:mag(residual),
      seamBudgetPx:budget,aspect,seams});
    planStore.set(out,{m,yaws,heightM,aspect,fov,baseline,setting,pairs});
    return out;
  }
  function view(p,i){
    const x=planStore.get(p);need(x,'expected original seam plan');
    need(Number.isInteger(i)&&num(i,0,x.yaws.length-1),'invalid yaw index');
    const yawDeg=x.yaws[i],b=basis(yawDeg),make=setting=>({pos:[...eye(x.m,b,setting),x.heightM],rotDeg:[0,0,yawDeg],fov:x.fov});
    return {...flags,state:'modeled',yawDeg,before:make(x.baseline),after:make(x.setting)};
  }
  function preview(p,options){
    const x=planStore.get(p);need(x,'expected original seam plan');
    const o=fields(options,['boxes','pair','focus','width','height','attach'],'preview'),
      {pair=0,focus=[],width=256,height=144,attach=true}=o,boxes=named(o.boxes,1,12,'boxes');
    need(Number.isInteger(pair)&&num(pair,0,x.pairs.length-1),'invalid pair index');
    need(Number.isInteger(width)&&num(width,96,320)&&Number.isInteger(height)&&num(height,64,180)&&
      Math.abs(width/height-x.aspect)<epsilon&&typeof attach==='boolean','preview viewport must match planned aspect and attach must be boolean');
    const b=Object.fromEntries(Object.entries(boxes).map(([k,v])=>{
      const q=fields(v,['pos','min','max','rotDeg','colour'],k+' proxy');
      const n={pos:vector(q.pos,3,-10000,10000,k+' pos'),min:vector(q.min,3,-100,100,k+' min'),
        max:vector(q.max,3,-100,100,k+' max'),rotDeg:vector(q.rotDeg??[0,0,0],3,-360,360,k+' rotDeg')};
      if(q.colour!==undefined){
        need(typeof q.colour==='string'&&/^#[a-f0-9]{6}$/i.test(q.colour),k+' colour must be #rrggbb');n.colour=q.colour;
      }
      return [k,n];
    }));
    const ids=list(focus,0,4,'focus');need(ids.every(k=>nm(k)&&Object.hasOwn(b,k))&&new Set(ids).size===ids.length,'invalid focus selection');
    const [a,z]=x.pairs[pair].map(i=>view(p,i)),views=[a.before,z.before,a.after,z.after];
    const review=globals.playblast.sheet({boxes:b,frames:views.map((v,i)=>({atS:i,view:v})),width,height,columns:2,focus:ids,attach});
    return {...flags,state:'proxy_rendered',order:['first unadjusted','second unadjusted','first aligned','second aligned'],
      yawDeg:[a.yawDeg,z.yawDeg],review};
  }
  return {globals:{nodalFit:{calibrate,plan,view,preview}}};
}
