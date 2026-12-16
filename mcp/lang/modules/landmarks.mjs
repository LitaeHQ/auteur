// Reconstruct an authored stationary point from independently marked camera projections.
// This is not a camera calibration, a live survey, an identity check or a scene change.
import {axesFromRotation} from './spatial.mjs';

const ex='const imageSize=[1000,1000], fov=90; const r=landmarks.triangulate({views:{left:{pos:[-2,0,1],rotDeg:[0,0,0],fov,imageSize},right:{pos:[2,0,1],rotDeg:[0,0,0],fov,imageSize}},marks:{pivot:{left:[600,500],right:[400,500]}}}); ';
export const api=[{
  name:'landmarks.triangulate',
  sig:'landmarks.triangulate({views,marks,maxErrorPx=2,minBaselineM=0.25,minAngleDeg=3,maxDepthM=250,maxMPerPx=0.5,maxOutliers=0,ambiguityM=0.10,start=0,limit=4})',
  returns:'{state,source:"supplied",points,rows,next,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','points','rows','next','executed','visualConfirmed'],
  tags:['triangulate','landmark','calibrated views','marked pixel','depth','world mark','camera geometry','stereo','stage'],
  summary:'Offline. Recover fixed world points from two or more calibrated camera views and corresponding manually marked image pixels. Supply camera position, order-2 rotDeg or no-roll aim target, vertical FOV and imageSize. Marks are {landmark:{view:[x,y]}}. Tests baseline/parallax, positive depth, pixel reprojection and local sensitivity; optional outlier tolerance needs at least three consistent views and preserves unresolved alternative fits. Reuse an accepted coordinate in a staged draft only, not as current identity, clearance, or real-world proof. No images, files or game calls. See docs/landmarks.md.',
  example:ex+'return r.points.pivot',
}];
const rad=Math.PI/180,deg=180/Math.PI;
const eps=1e-8, maxCoord=1e5;
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&number(n,a,b);
const vec=(v,n,lim=maxCoord)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(x=>number(x,-lim,lim));
const nameOf=s=>typeof s==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(s)&&!(s in Object.prototype);
const sum=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,t)=>a.map(v=>v*t);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const norm=v=>Math.hypot(...v);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const zero=()=>[0,0,0];
const matrix=()=>[zero(),zero(),zero()];
const round=n=>+n.toFixed(5);
const publicScope={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null,semanticVerdict:null};
const limits='Supplied corresponding pixels and ideal calibrated pinhole cameras, one stationary point per label. No camera calibration, lens correction, rendered visibility, current identity or clearance. Sensitivity is local, not a confidence interval.';

// Pivoted elimination in translated world coordinates. A singular result never becomes
// a distant point; poor parallax is screened separately from numeric conditioning.
function solve(a,b) {
  const scale=Math.max(...a.flatMap(row=>row.map(Math.abs)));
  if(!Number.isFinite(scale)||scale<=0)return null;
  const m=a.map((r,i)=>[...r,b[i]]);
  for(let k=0;k<3;k++) {
    let p=k;
    for(let i=k+1;i<3;i++)if(Math.abs(m[i][k])>Math.abs(m[p][k]))p=i;
    if(Math.abs(m[p][k])<=1e-11*scale)return null;
    [m[k],m[p]]=[m[p],m[k]];
    const d=m[k][k]; for(let j=k;j<4;j++)m[k][j]/=d;
    for(let i=0;i<3;i++)if(i!==k) {
      const t=m[i][k]; for(let j=k;j<4;j++)m[i][j]-=t*m[k][j];
    }
  }
  const x=m.map(row=>row[3]);
  return x.every(Number.isFinite)?x:null;
}
function geometry(observations,minBaselineM) {
  let baselineM=0,angleDeg=0;
  for(let i=0;i<observations.length;i++)for(let j=i+1;j<observations.length;j++) {
    const a=observations[i],b=observations[j], baseline=norm(sub(a.view.pos,b.view.pos));
    baselineM=Math.max(baseline,baselineM);
    if(baseline>=minBaselineM)
      angleDeg=Math.max(angleDeg,deg*Math.asin(Math.min(1,norm(cross(a.ray,b.ray)))));
  }
  return {baselineM,angleDeg};
}
function separatedTriplet(obs,baseline) {
  // A repeated lens position with another name or aim is still one viewpoint.
  const separated=(a,b)=>norm(sub(a.view.pos,b.view.pos))>=baseline-eps;
  for(let i=0;i<obs.length;i++)for(let j=i+1;j<obs.length;j++)if(separated(obs[i],obs[j]))
    for(let k=j+1;k<obs.length;k++)if(separated(obs[i],obs[k])&&separated(obs[j],obs[k]))return true;
  return false;
}
function fromRays(obs) {
  const base=obs[0].view.pos, a=matrix(), b=zero();
  for(const z of obs) {
    const offset=sub(z.view.pos,base),k=z.ray;
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const n=(i===j?1:0)-k[i]*k[j];
      a[i][j]+=n;b[i]+=n*offset[j];
    }
  }
  const x=solve(a,b);
  return x?sum(base,x):null;
}
function project(point,o,maxDepthM,derive=false) {
  const {view:{pos:rightAt,right,forward,up,f,center},pixel}=o;
  const d=sub(point,rightAt), y=dot(d,forward);
  if(!number(y,.05,maxDepthM))return {depthM:y,reason:y<.05?'behind-or-near-camera':'outside-depth-range'};
  const x=dot(d,right)/y,z=dot(d,up)/y;
  const image=[center[0]+f*x,center[1]-f*z], residual=sub(image,pixel);
  const out={depthM:y,image,residual,errorPx:norm(residual)};
  if(derive)out.jac=[mul(sub(right,mul(forward,x)),f/y),mul(sub(mul(forward,z),up),f/y)];
  return out;
}
function compare(x,obs,maxDepthM,derive) {
  const rows=obs.map(o=>project(x,o,maxDepthM,derive));
  const squared=rows.some(r=>r.reason)?Infinity:rows.reduce((n,r)=>n+dot(r.residual,r.residual),0);
  return {rows,squared};
}
function normal(e) {
  const A=matrix(),b=zero();
  for(const r of e.rows)for(const [k,J] of r.jac.entries())for(let i=0;i<3;i++){
    b[i]-=J[i]*r.residual[k];
    for(let j=0;j<3;j++)A[i][j]+=J[i]*J[j];
  }
  return {A,b};
}
// Refine in actual pixel space; distance to each world ray can give a misleading
// fit when the two cameras have different focal lengths or subject distances.
function fit(obs,maxDepthM) {
  let x=fromRays(obs);
  if(!x||!vec(x,3))return {reason:'singular-fit'};
  let e=compare(x,obs,maxDepthM,true);
  if(!Number.isFinite(e.squared))return {reason:e.rows.find(r=>r.reason).reason};
  for(let k=0;k<10&&e.squared>1e-16;k++){
    const {A,b}=normal(e),dx=solve(A,b);
    if(!dx||norm(dx)<1e-9)break;
    let accepted=false;
    for(let s=1;s>=1/64;s*=.5) {
      const p=sum(x,mul(dx,s));
      if(!vec(p,3))continue;
      const r=compare(p,obs,maxDepthM,true);
      if(r.squared<e.squared-1e-12){e=r;x=p;accepted=true;break;}
    }
    if(!accepted)break;
  }
  const {A}=normal(e);
  let trace=0;
  for(let j=0;j<3;j++){
    const axis=zero();axis[j]=1;
    const column=solve(A,axis);
    if(!column||column[j]<=0)return {reason:'ill-conditioned-projection'};
    trace+=column[j];
  }
  return {pos:x,rows:e.rows,worstPx:Math.max(...e.rows.map(r=>r.errorPx)),
    rmsPx:Math.sqrt(e.squared/obs.length),linearizedMPerPx:Math.sqrt(trace)};
}
function subsets(rows,required,omitMax) {
  const out=[];
  function generate(start,omitted) {
    if(rows.length-omitted.size>=required)out.push(rows.filter((_,i)=>!omitted.has(i)));
    if(omitted.size===omitMax||rows.length-omitted.size<=required)return;
    for(let i=start;i<rows.length;i++){
      omitted.add(i);generate(i+1,omitted);omitted.delete(i);
    }
  }
  generate(0,new Set());
  return out;
}
const roundedG=g=>({baselineM:round(g.baselineM),angleDeg:round(g.angleDeg)});

export function install({GtaError}) {
  const fail=why=>{throw new GtaError('landmarks: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  const shape=(obj,allowed,label)=>need(object(obj)&&Object.keys(obj).every(k=>allowed.includes(k)),'invalid '+label+' fields');
  function triangulate(input) {
    shape(input,['views','marks','maxErrorPx','minBaselineM','minAngleDeg','maxDepthM','maxMPerPx','maxOutliers','ambiguityM','start','limit'],'input');
    const {views,marks,maxErrorPx=2,minBaselineM=.25,minAngleDeg=3,maxDepthM=250,maxMPerPx=.5,
      maxOutliers=0,ambiguityM=.10,start=0,limit=4}=input;
    const cameraNames=object(views)?Object.keys(views):[], labels=object(marks)?Object.keys(marks):[];
    need(int(cameraNames.length,2,8)&&cameraNames.every(nameOf),'supply 2–8 named calibrated views');
    need(int(labels.length,1,12)&&labels.every(nameOf),'supply 1–12 named landmarks');
    need(number(maxErrorPx,.05,30)&&number(minBaselineM,.01,100)&&number(minAngleDeg,.5,90)&&
      number(maxDepthM,1,1000)&&number(maxMPerPx,1e-4,10)&&int(maxOutliers,0,2)&&number(ambiguityM,.005,5),
      'invalid pixel tolerance, baseline, angle, depth, sensitivity or outlier limit');
    need(int(start,0,labels.length)&&int(limit,1,4),'invalid detailed page');
    const cameras=Object.fromEntries(cameraNames.map(name=>{
      const c=views[name];shape(c,['pos','rotDeg','target','fov','imageSize'],'view');
      const {pos,rotDeg,target,fov,imageSize}=c;
      need(vec(pos,3)&&number(fov,10,130)&&Array.isArray(imageSize)&&imageSize.length===2&&
        Array.from(imageSize).every(x=>int(x,64,10000))&&number(imageSize[0]/imageSize[1],.25,4),'invalid position, vertical FOV or raster size');
      need((rotDeg===undefined)!==(target===undefined),'supply rotation or aim target, not both');
      let r=rotDeg;
      if(r===undefined){
        need(vec(target,3),'an aim target requires world XYZ');
        const [x,y,z]=sub(target,pos), h=Math.hypot(x,y);
        need(h>.001,'use explicit rotation for vertical or coincident aim');
        r=[deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)];
      }
      need(vec(r,3,360),'expected order-2 Euler angles in degrees');
      return [name,{...axesFromRotation(r),pos:[...pos],size:[...imageSize],
        f:imageSize[1]/(2*Math.tan(fov*rad/2)),center:imageSize.map(n=>n/2)}];
    }));

    function analyse(label) {
      const marksAt=marks[label];shape(marksAt,cameraNames,'pixel marks');
      // View declaration order makes subset tests stable even if the correspondence keys are reordered.
      const obs=cameraNames.filter(name=>Object.hasOwn(marksAt,name)).map(name=>{
        const pixel=marksAt[name],view=cameras[name];
        need(Array.isArray(pixel)&&pixel.length===2&&Array.from(pixel).every((n,i)=>number(n,0,view.size[i])),
          'mark coordinates must be finite pixels within the declared image');
        const x=(pixel[0]-view.center[0])/view.f,y=(view.center[1]-pixel[1])/view.f;
        const ray=sum(sum(view.forward,mul(view.right,x)),mul(view.up,y));
        return {name,pixel:[...pixel],view,ray:mul(ray,1/norm(ray))};
      });
      const needed=obs.length===2?2:Math.min(obs.length,Math.max(3,obs.length-maxOutliers));
      const basic={observations:obs.length,pos:null}, violations={};
      const failPoint=(state,reason,detail={})=>({...basic,state,reason,...detail});
      if(obs.length<2)return failPoint('inconclusive','need-two-marked-views');
      const arrangement=geometry(obs,minBaselineM);
      const arrangementSummary=roundedG(arrangement);
      if(arrangement.baselineM<minBaselineM-eps)
        return failPoint('inconclusive','insufficient-baseline',arrangementSummary);
      if(arrangement.angleDeg<minAngleDeg-eps)
        return failPoint('inconclusive','insufficient-parallax',arrangementSummary);
      const options=subsets(obs,needed,maxOutliers);
      const accepted=[];let closest=null;
      function rejection(reason){violations[reason]=(violations[reason]??0)+1;}
      for(const rows of options){
        // Never stand in for the required independent third view with a large angle from an outlier.
        const g=geometry(rows,minBaselineM);
        if(g.baselineM<minBaselineM-eps||g.angleDeg<minAngleDeg-eps){rejection('weak-parallax-in-subset');continue;}
        const r=fit(rows,maxDepthM);
        if(r.reason){rejection(r.reason);continue;}
        const f={...r,...g,rows};
        if(!closest||f.rows.length>closest.rows.length||f.rows.length===closest.rows.length&&f.worstPx<closest.worstPx)
          closest=f;
        if(r.worstPx>maxErrorPx+eps){rejection('pixel-reprojection-error');continue;}
        if(r.linearizedMPerPx>maxMPerPx+eps){rejection('unstable-depth-per-pixel');continue;}
        if(rows.length<obs.length&&!separatedTriplet(rows,minBaselineM)){rejection('outlier-rejection-needs-separated-views');continue;}
        accepted.push(f);
      }
      const show=(f,detail=false)=>{
        const support=new Set(f.rows.map(o=>o.name));
        return {...roundedG(f),support:support.size,rejectedViews:obs.filter(o=>!support.has(o.name)).map(o=>o.name),
          worstPx:round(f.worstPx),rmsPx:round(f.rmsPx),linearizedMPerPx:round(f.linearizedMPerPx),
          ...(detail&&{views:obs.map(o=>{
            const r=project(f.pos,o,maxDepthM);
            return {view:o.name,used:support.has(o.name),mark:o.pixel,reprojected:r.image?.map(round)??null,
              depthM:round(r.depthM),errorPx:r.reason?null:round(r.errorPx),reason:r.reason??null};
          })})};
      };
      if(!accepted.length) {
        const repro=violations['pixel-reprojection-error']??0;
        const unstable=violations['unstable-depth-per-pixel']??0;
        const repeatedViews=violations['outlier-rejection-needs-separated-views']??0;
        return {...failPoint(repro&&!unstable&&!repeatedViews?'inconsistent':'inconclusive',
          repeatedViews?'outlier-rejection-needs-separated-views':unstable?'unstable-depth-per-pixel':
            repro?'pixel-reprojection-error':'no-valid-front-facing-fit',arrangementSummary),
          tests:options.length,failedHypotheses:violations,...(closest&&{closest:show(closest,true)})};
      }
      accepted.sort((a,b)=>b.rows.length-a.rows.length||a.worstPx-b.worstPx||a.rmsPx-b.rmsPx);
      const first=accepted[0];let other=null,distance=0;
      for(const alt of accepted)if(alt.rows.length===first.rows.length) {
        const d=norm(sub(alt.pos,first.pos));
        if(d>distance){distance=d;other=alt;}
      }
      if(distance>ambiguityM+eps) return {...failPoint('ambiguous','competing-supported-world-points',arrangementSummary),
        tests:options.length,alternatives:[first,other].map(f=>({proposal:f.pos.map(round),...show(f)})),spreadM:round(distance)};
      return {...basic,state:'fitted',pos:first.pos.map(round),tests:options.length,...show(first,true)};
    }
    const results=labels.map(label=>({label,...analyse(label)}));
    const points=Object.fromEntries(results.map(({label,state,pos,reason,support,observations,worstPx})=>[label,
      {state,pos,observations,...(reason&&{reason}),...(support&&{support,worstPx})}]));
    const rows=results.slice(start,start+limit);
    const out={...publicScope,state:results.every(r=>r.state==='fitted')?'fitted':'partial',points,
      rows,next:start+rows.length<results.length?start+rows.length:null,limits};
    // Keep every point verdict and the entire current detail row intact on the MCP wire.
    while(rows.length>1&&JSON.stringify(out,null,1).length>12000) {
      rows.pop();
      out.next=start+rows.length;
      out.pageLimited=true;
    }
    return out;
  }
  return {globals:{landmarks:{triangulate}}};
}
export const checks=[{name:'reconstruct a static authored point from two supplied raster marks without a game read',
  code:ex+'return r.state==="fitted" && Math.abs(r.points.pivot.pos[1]-10)<.001 && r.source==="supplied" && !r.executed'}];
