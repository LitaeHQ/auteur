// Plan a camera for moving *supplied* boxes, not an engine camera or a path driver.
// A candidate can look right at each station yet miss a subject during the transition.
import { axesFromRotation, obbCorners, toLocal } from './spatial.mjs';

const tags=['tracking shot','moving subjects','moving boxes','pan','camera','lens','rehearsal','previsualization'];
const example='const p=tracking.plan({lead:"van",boxes:{van:{min:[-1,-2,0],max:[1,2,2]}},'+
  'keys:[{at:0,poses:{van:{pos:[0,0,0],yawDeg:0}}},{at:2,poses:{van:{pos:[0,4,0],yawDeg:35}}}],'+
  'offsets:[[0,-7,3],[4,-7,3]],lenses:[45,60]}); ';
export const api=[{
  name:'tracking.plan', sig:'tracking.plan({lead,boxes,keys,offsets,lenses?,preferredFov?,fps?,aspect?,margin?,minHeight?,maxHeight?,maxSpeedMps?,maxTurnDegSec?,maxZoomDegSec?,keepOut?,cameraRadiusM?})',
  returns:'{state:"planned"|"blocked",source:"supplied",sequence?,choices?,segments?,blocked?,executed:false,visibility:null,worldClearance:null}',
  required:['state','executed','visibility','worldClearance'],
  tags,
  summary:'Offline. Design one tracking shot for 1–4 moving, upright supplied boxes. Give min/max around each model pivot, 2–12 stations {at,poses:{role:{pos,yawDeg}}} with all roles, and 1–8 camera offsets [right,forward,up] in the lead’s local frame. Try a short list of vertical lenses. Finds a connected low-motion candidate through the entire sampled move, not independently good frames. Projects every corner, respects camera rate budgets and optional world AABB keep-outs. Returns a plain camera track, not a live follow command, lease, visibility or world clearance. See docs/tracking.md.',
  example:example+'return p',
},{
  name:'tracking.frame', sig:'tracking.frame(track,at)',
  returns:'{state:"predicted"|"blocked",at,view,subjects?,blocked?,executed:false,visibility:null}',
  required:['state','executed','visibility'],
  tags,
  summary:'Offline. Scrub an original tracking.plan result in this script. Interpolates supplied position and shortest upright yaw for every box, and the planned camera’s position, aim and lens as a linear camera track. Returns the full unclipped projected rectangles or a framing counterexample at that instant. No engine reads, authority or visual proof.',
  example:example+'return tracking.frame(p,1)',
}];

const rad=Math.PI/180, deg=180/Math.PI;
const eps=1e-8;
const between=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const rec=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const vec=(x,lo=-1e5,hi=1e5)=>Array.isArray(x)&&x.length===3&&Array.from(x).every(n=>between(n,lo,hi));
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mix=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
const d=(a,b)=>Math.hypot(...sub(a,b));
const yawDelta=(a,b)=>((b-a+180)%360+360)%360-180;
const dir=(yaw,[x,y,z])=>[x*Math.cos(yaw*rad)-y*Math.sin(yaw*rad),x*Math.sin(yaw*rad)+y*Math.cos(yaw*rad),z];
const common={source:'supplied',executed:false,visibility:null,worldClearance:null,semanticVerdict:null};
const lim='Linear camera/position and shortest upright yaw assumed. Framing and turn budget checked only at samples; no live identity, camera lease, surface, visibility or world clearance.';
const round=n=>+n.toFixed(5);

function frameAt(a,b,t,cast) {
  return cast.map(({name,min,max})=>{
    const p=a.poses[name], q=b.poses[name], yaw=p.yawDeg+yawDelta(p.yawDeg,q.yawDeg)*t;
    const pos=mix(p.pos,q.pos,t), f={pos,...axesFromRotation([0,0,yaw])};
    return {name,corners:obbCorners(f,min,max)};
  });
}
function stationPoint(key,cast) {
  const centre=[0,0,0];
  for (const {name,center} of cast) {
    const pose=key.poses[name];
    add(pose.pos,dir(pose.yawDeg,center)).forEach((v,i)=>{centre[i]+=v/cast.length;});
  }
  return centre;
}
function segmentHits(a,b,box,radius) {
  let lo=0, hi=1;
  for (let k=0;k<3;k++) {
    const delta=b[k]-a[k], left=box.min[k]-radius, right=box.max[k]+radius;
    if (delta === 0) { if (a[k]<left || a[k]>right) return null; continue; }
    let p=(left-a[k])/delta, q=(right-a[k])/delta;
    if (p>q) [p,q]=[q,p];
    lo=Math.max(lo,p); hi=Math.min(hi,q);
    if (lo>hi) return null;
  }
  return lo;
}
function projection(pos,target,cast,aspect,aimRate=[0,0,0]) {
  const [x,y,z]=sub(target,pos), h=Math.hypot(x,y);
  if (!(h>=.05)) return {problem:'nearly-vertical-or-coincident-aim'};
  const [dx,dy,dz]=aimRate;
  const yawRate=(x*dy-y*dx)/(h*h);
  const pitchRate=(h*dz-z*(x*dx+y*dy)/h)/(h*h+z*z);
  const turnDegSec=deg*Math.hypot(yawRate,pitchRate);
  const camera={pos,...axesFromRotation([deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)])};
  const bounds=[];
  for (const {name,corners} of cast) {
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for (const corner of corners) {
      const [x1,y1,z1]=toLocal(camera,corner);
      if (y1<.05) return {turnDegSec,problem:'corner-behind-near-plane',role:name,depthM:round(y1)};
      const u=x1/(2*y1*aspect), v=-z1/(2*y1);
      l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
    }
    bounds.push({role:name,l,r,t,b});
  }
  return {bounds,turnDegSec};
}
function limitsFor(proj,settings) {
  if (proj.problem) return proj;
  const {margin,minHeight,maxHeight,maxTurnDegSec}=settings;
  if (proj.turnDegSec>maxTurnDegSec+eps) return {problem:'turn-rate',value:round(proj.turnDegSec),limit:maxTurnDegSec};
  let min=10,max=130,lowerBy=null,upperBy=null;
  for (const {role,l,r,t,b} of proj.bounds) {
    const extent=Math.max(-l,r,-t,b);
    const lo=2*deg*Math.atan(Math.max(extent/(.5-margin),(b-t)/maxHeight));
    const hi=minHeight ? 2*deg*Math.atan((b-t)/minHeight) : 130;
    if (lo>min) {min=lo;lowerBy=role;}
    if (hi<max) {max=hi;upperBy=role;}
  }
  return {min,max,lowerBy,upperBy};
}
function lensProblem(fov,l) {
  if (fov<l.min-eps) return {problem:'framing-too-tight',role:l.lowerBy,minimumFov:round(l.min),fov:round(fov)};
  if (fov>l.max+eps) return {problem:'subject-too-small',role:l.upperBy,maximumFov:round(l.max),fov:round(fov)};
  return null;
}
function projected(proj,fov) {
  const half=Math.tan(fov*rad/2);
  return proj.bounds.map(({role,l,r,t,b})=>({role,left:.5+l/half,right:.5+r/half,top:.5+t/half,bottom:.5+b/half,height:(b-t)/half}));
}

export function install({GtaError}) {
  const choices=new WeakMap();
  const fail=why=>{throw new GtaError('tracking: '+why);};
  const require=(ok,why)=>{if(!ok) fail(why);};
  const fields=(x,keys,label)=>require(rec(x)&&Object.keys(x).every(k=>keys.includes(k)),'invalid '+label+' fields');
  const label=n=>typeof n==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(n)&&!(n in Object.prototype);
  function plan(input) {
    fields(input,['lead','boxes','keys','offsets','lenses','preferredFov','fps','aspect','margin','minHeight','maxHeight',
      'maxSpeedMps','maxTurnDegSec','maxZoomDegSec','keepOut','cameraRadiusM'],'plan');
    const {lead,boxes,keys,offsets,lenses=[35,45,55,65],preferredFov=45,fps=24,aspect=16/9,
      margin=.07,minHeight=.1,maxHeight=.85,maxSpeedMps=7,maxTurnDegSec=100,maxZoomDegSec=30,keepOut=[],cameraRadiusM=.15}=input;
    const names=rec(boxes)?Object.keys(boxes):[];
    require(names.length>=1&&names.length<=4&&names.every(label)&&names.includes(lead),'require 1–4 named boxes and one lead');
    require(Number.isInteger(fps)&&between(fps,4,60)&&between(aspect,.4,4)&&between(margin,0,.4)&&
      between(minHeight,0,1)&&between(maxHeight,.001,1)&&minHeight<=maxHeight,'invalid frame size or sampling rate');
    require(between(maxSpeedMps,.01,100)&&between(maxTurnDegSec,.01,720)&&between(maxZoomDegSec,0,240)&&
      between(preferredFov,10,130)&&between(cameraRadiusM,0,5),'invalid rate, lens or camera radius');
    const cast=names.map(name=>{
      const b=boxes[name]; fields(b,['min','max'],'box');
      require(vec(b.min,-100,100)&&vec(b.max,-100,100)&&b.min.every((x,k)=>x<b.max[k]),'use nondegenerate local min/max boxes');
      return {name,min:[...b.min],max:[...b.max],center:mix(b.min,b.max,.5)};
    });
    require(Array.isArray(keys)&&between(keys.length,2,12),'require 2–12 stations');
    const nSteps=[];
    const path=Array.from(keys,(k,i)=>{
      fields(k,['at','poses'],'station');
      require(between(k.at,0,30)&&(i===0?k.at===0:k.at-keys[i-1].at>=.05-eps),'times start at 0, increase by at least 0.05 s, finish by 30 s');
      fields(k.poses,names,'station poses');
      const poses=Object.fromEntries(names.map(name=>{
        const p=k.poses[name]; fields(p,['pos','yawDeg'],'upright pose');
        require(vec(p.pos)&&between(p.yawDeg,-360,360),'require position and upright yaw for every role');
        return [name,{pos:[...p.pos],yawDeg:p.yawDeg}];
      }));
      if(i) nSteps.push(Math.max(4,2*Math.ceil((k.at-keys[i-1].at)*fps/2)));
      return {at:k.at,poses};
    });
    require(nSteps.reduce((a,b)=>a+b,0)<=360,'sampling budget exceeds 360 steps; use a shorter shot or lower the requested rate');
    require(Array.isArray(offsets)&&between(offsets.length,1,8)&&Array.from(offsets).every(o=>vec(o,-100,100)&&Math.hypot(...o)>=.1),
      'require 1–8 camera offsets up to 100 m per axis');
    require(Array.isArray(lenses)&&between(lenses.length,1,5)&&Array.from(lenses).every(f=>between(f,10,130))&&
      new Set(lenses).size===lenses.length,'require 1–5 distinct vertical lenses, 10–130 degrees');
    require(Array.isArray(keepOut)&&keepOut.length<=12,'choose at most 12 world axis-aligned camera keep-outs');
    const obstacles=Array.from(keepOut,q=>{
      fields(q,['min','max'],'camera keep-out');
      require(vec(q.min)&&vec(q.max)&&q.min.every((n,i)=>n<q.max[i]),'require valid world min/max keep-outs');
      return {min:[...q.min],max:[...q.max]};
    });
    const settings={aspect,margin,minHeight,maxHeight,maxTurnDegSec};
    const points=path.map(k=>{
      const target=stationPoint(k,cast), p=k.poses[lead];
      return offsets.map(o=>({pos:add(p.pos,dir(p.yawDeg,o)),target}));
    });
    // A witness is a sampled failing candidate, not an assertion that all candidates hit the same obstacle.
    const empty=(stage,index,at,attempts,failures,witness)=>({...common,state:'blocked',
      blocked:{stage,index,at,attempts,failures,witness},limits:lim});
    function rejection(row,p) {
      row.failures[p.problem]=(row.failures[p.problem]??0)+1;
      // Keep direct counterevidence within a transition ahead of its endpoint/rate failures.
      const level=p.at>row.at&&p.at<row.end?2:1;
      if (!row.witness || level>row.level) {row.witness=p;row.level=level;}
    }

    const stationCounts=[], fit=path.map((k,i)=>{
      const sample=frameAt(k,k,0,cast), log={at:k.at,end:k.at,failures:{},witness:null,attempts:0};
      const states=[];
      for (const [o,v] of points[i].entries()) {
        const obstacle=obstacles.findIndex(b=>segmentHits(v.pos,v.pos,b,cameraRadiusM)!==null);
        const p=projection(v.pos,v.target,sample,aspect);
        const need=obstacle>=0?{problem:'camera-keep-out',obstacle}:limitsFor(p,settings);
        for (const [l,fov] of lenses.entries()) {
          log.attempts++;
          const issue=need.problem?need:lensProblem(fov,need);
          if(issue) rejection(log,{at:k.at,offset:o,lens:l,...issue});
          else states.push({o,l,fov,...v,lensCost:Math.abs(fov-preferredFov)*.003});
        }
      }
      stationCounts.push(log);
      return states;
    });
    if (!fit[0].length) {
      const x=stationCounts[0];return empty('station',0,x.at,x.attempts,x.failures,x.witness);
    }
    let reachable=fit[0].map(v=>({v,score:v.lensCost,previous:null,stats:null}));
    const reachableCounts=[reachable.length];
    for (const [i,n] of nSteps.entries()) {
      if (!fit[i+1].length) {
        const x=stationCounts[i+1];return empty('station',i+1,x.at,x.attempts,x.failures,x.witness);
      }
      const a=path[i], b=path[i+1], dt=b.at-a.at;
      const grid=Array.from({length:n+1},(_,j)=>frameAt(a,b,j/n,cast));
      const log={at:a.at,end:b.at,failures:{},witness:null,attempts:0};
      const cache=new Map();
      function edge(u,v) {
        const key=u.o+':'+v.o;
        if(cache.has(key)) return cache.get(key);
        const speed=d(u.pos,v.pos)/dt;
        let result;
        if(speed>maxSpeedMps+eps) result={at:a.at,problem:'speed',value:round(speed),limit:maxSpeedMps};
        if(!result) for(const [obstacle,box] of obstacles.entries()) {
          const t=segmentHits(u.pos,v.pos,box,cameraRadiusM);
          if(t!==null) {result={at:round(a.at+t*dt),problem:'camera-keep-out',obstacle};break;}
        }
        const startDir=sub(u.target,u.pos), endDir=sub(v.target,v.pos), swing=sub(endDir,startDir);
        const norm2=swing[0]**2+swing[1]**2;
        const closest=norm2?Math.max(0,Math.min(1,-(startDir[0]*swing[0]+startDir[1]*swing[1])/norm2)):0;
        // Exact minimum of the horizontal aim vector for linear keys, including between grid samples.
        if(!result && Math.hypot(startDir[0]+closest*swing[0],startDir[1]+closest*swing[1])<.05)
          result={at:round(a.at+closest*dt),problem:'nearly-vertical-or-coincident-aim'};
        const aimRate=swing.map(x=>x/dt), samples=[];
        let maxTurn=0;
        if(!result) for(const [j,g] of grid.entries()) {
          const t=j/n;
          const p=projection(mix(u.pos,v.pos,t),mix(u.target,v.target,t),g,aspect,aimRate);
          const need=limitsFor(p,settings);
          if(need.problem) {result={at:round(a.at+dt*t),...need};break;}
          samples.push(need);
          maxTurn=Math.max(maxTurn,p.turnDegSec);
        }
        result??={samples,speed,maxTurn};
        cache.set(key,result);
        return result;
      }

      const next=[];
      for(const v of fit[i+1]) {
        let best=null;
        for(const node of reachable) {
          const u=node.v;
          const zoom=Math.abs(v.fov-u.fov)/dt;
          log.attempts++;
          const blocked=p=>rejection(log,{...p,fromOffset:u.o,toOffset:v.o,fromLens:u.l,toLens:v.l});
          if(zoom>maxZoomDegSec+eps) {blocked({at:b.at,problem:'zoom-rate',value:round(zoom),limit:maxZoomDegSec});continue;}
          const e=edge(u,v);
          if(e.problem) {blocked(e);continue;}
          const bad=e.samples.findIndex((s,j)=>lensProblem(u.fov+(v.fov-u.fov)*j/n,s));
          if(bad>=0) {
            blocked({at:round(a.at+bad/n*dt),...lensProblem(u.fov+(v.fov-u.fov)*bad/n,e.samples[bad])});continue;
          }
          // Deterministic total move/zoom cost; do not throw away compatible alternatives at a station.
          const score=node.score+d(u.pos,v.pos)+Math.abs(v.fov-u.fov)*.075+v.lensCost+e.maxTurn*dt*.001;
          if(!best||score<best.score-eps) best={v,score,previous:node,stats:{samples:n+1,speedMps:round(e.speed),
            maxSampledTurnDegSec:round(e.maxTurn),zoomDegSec:round(zoom)}};
        }
        if(best) next.push(best);
      }
      if(!next.length) return empty('transition',i,b.at,log.attempts,log.failures,log.witness);
      reachable=next;
      reachableCounts.push(next.length);
    }
    const last=reachable.reduce((best,n)=>n.score<best.score-eps?n:best);
    const selected=[];
    for(let n=last;n;n=n.previous) selected.unshift(n);
    const camera=selected.map(({v},i)=>({at:path[i].at,pos:[...v.pos],target:[...v.target],fov:v.fov,ease:'linear'}));
    const out={...common,state:'planned',sequence:{duration:path.at(-1).at,tracks:[{name:'tracking_cam',kind:'camera',spline:false,keys:camera}]},
      choices:selected.map(({v})=>({offset:v.o,lens:v.l})),candidateCounts:fit.map(xs=>xs.length),reachableCounts,
      segments:selected.slice(1).map(n=>n.stats),samples:1+nSteps.reduce((a,b)=>a+b,0),
      constraints:{fps,aspect,margin,minHeight,maxHeight,maxSpeedMps,maxTurnDegSec,maxZoomDegSec,
        cameraKeepOuts:obstacles.length,cameraRadiusM},limits:lim};
    choices.set(out,{path,cast,settings,camera:camera.map(k=>({...k,pos:[...k.pos],target:[...k.target]}))});
    return out;
  }

  function frame(track,at) {
    const saved=choices.get(track);
    require(saved,'use an original planned tracking result from this script');
    const {path,cast,settings,camera}=saved;
    require(between(at,0,path.at(-1).at),'time outside the planned shot');
    const i=Math.min(path.findLastIndex(k=>k.at<=at),path.length-2);
    const a=path[i],b=path[i+1],ca=camera[i],cb=camera[i+1],dt=b.at-a.at,u=(at-a.at)/dt;
    const pos=mix(ca.pos,cb.pos,u),target=mix(ca.target,cb.target,u),fov=ca.fov+(cb.fov-ca.fov)*u;
    const p=projection(pos,target,frameAt(a,b,u,cast),settings.aspect,
      sub(sub(cb.target,cb.pos),sub(ca.target,ca.pos)).map(x=>x/dt));
    const l=limitsFor(p,settings), blocked=l.problem?l:lensProblem(fov,l);
    const view={pos,target,fov};
    return blocked ? {...common,state:'blocked',at,view,blocked} :
      {...common,state:'predicted',at,view,subjects:projected(p,fov),turnDegSec:p.turnDegSec};
  }
  return {globals:{tracking:{plan,frame}}};
}

export const checks=[{name:'derive and scrub a shot around supplied moving geometry without reading the game',
  code:example+'const q=tracking.frame(p,1); return p.state==="planned" && !p.executed && q.state==="predicted" && q.subjects.length===1 && q.visibility===null'}];
