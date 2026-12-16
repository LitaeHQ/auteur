// Author a matched shot/reverse-shot pair over two supplied marks. No world I/O.
import { isProxy } from 'node:util/types';
import { axesFromRotation, modelScreenFootprint, obbCorners, toLocal, toWorld } from './spatial.mjs';

const example = 'const actor=(x,z)=>({frame:{pos:[x,0,0],rot:[0,0,z]},eye:[0,0,1.66],portrait:{min:[-.28,-.16,1.28],max:[.28,.16,1.83]}}); const p=eyeline.plan({axis:["host","guest"],cast:{host:actor(0,-90),guest:actor(2,90)}}); return p.state === "planned" ? coverage.edit(p.coverage) : p;';
export const api = [{name:'eyeline.plan',
  sig:'eyeline.plan({axis, cast, beats?, duration?, side?, framing?, candidates?, matching?, keepOut?})',
  returns:'{state:"planned"|"blocked", source:"supplied", shots, match, coverage, diagnostics, gazeVerdict:null, visualVerdict:null, worldClearance:null, executed:false}',
  tags:['director','camera','dialogue','shot reverse shot','screen direction','eyeline','look room','negative space','portraits','coverage','over shoulder'],
  summary:'Offline. Generate a matched pair of static clean singles from two fixed performer poses, local eye marks and portrait boxes. Pin or search both sides of their axis; constrain look-room, portrait size, shot differences and supplied obstacles. Return precise posed cameras and an independent coverage.edit draft. Does not move the camera or verify actual gaze, faces, actor identities, world clearance or appearance. See docs/eyeline.md.',
  example,
}];

const D = Math.PI/180, NEAR=.05;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const inRange = (x,l,h) => Number.isFinite(x) && l<=x && x<=h;
const vec = (v,k,m=1e5) => Array.isArray(v) && v.length===k && v.every(x=>inRange(x,-m,m));
const label = x => typeof x === 'string' && /^[a-zA-Z][\w-]{0,31}$/.test(x) && !Object.hasOwn(Object.prototype,x);
const add=(a,b)=>a.map((x,k)=>x+b[k]);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const norm=a=>Math.hypot(...a);
const clamp=x=>Math.max(-1,Math.min(1,x));
const angle=(a,b)=>Math.acos(clamp(dot(a,b)/(norm(a)*norm(b))))/D;

function copy(v,need) {
  let left=2100;
  function read(x,depth) {
    need(--left>0 && depth<=8,'bounded acyclic data required');
    if (typeof x==='number' || typeof x==='boolean' || typeof x==='string') return x;
    need(x!==null && typeof x==='object' && !isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar || proto===null || (!isProxy(proto) && Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if (ar) need(keys.pop()==='length' && keys.length===x.length && keys.length<=32,'expected a dense bounded array');
    const out=ar?[]:Object.create(null);
    for (const [i,k] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string' && k.length<=32 && (!ar || k===String(i)) && p.enumerable && 'value' in p,
        'expected own enumerable data, not getters');
      out[k]=read(p.value,depth+1);
    }
    return out;
  }
  return read(v,0);
}

// Rotate the full camera (not the eye or the FOV) until the desired sensor ray
// meets the eye. Derive pitch from world Z, then undo the ray's horizontal yaw.
function aimed(pos, eye, uv, fov, aspect) {
  const rel=sub(eye,pos), d=norm(rel), ty=Math.tan(fov*D/2), tx=ty*aspect;
  const x=(2*uv[0]-1)*tx, y=(1-2*uv[1])*ty;
  const u=Math.hypot(1,y), z=Math.hypot(u,x)*rel[2]/d;
  if (Math.abs(z)>=u) return null;
  const elev=Math.asin(z/u)-Math.atan(y);
  if (Math.abs(elev)>80*D) return null;
  const yaw=Math.atan2(rel[1],rel[0])+Math.atan2(x,Math.sqrt(u*u-z*z));
  const axes=axesFromRotation([elev/D,0,(yaw-Math.PI/2)/D]);
  return {pos, target:add(pos,mul(axes.forward,d)), fov, tx,ty, ...axes};
}

function project([x,d,z],camera) {
  return [.5 + x/(2*d*camera.tx), .5 - z/(2*d*camera.ty)];
}
function envelope(corners,camera) {
  const local=corners.map(v=>toLocal(camera,v));
  if (local.some(p=>p[1]<=NEAR)) return null;
  const uv=local.map(p=>project(p,camera));
  return [Math.min(...uv.map(p=>p[0])),Math.min(...uv.map(p=>p[1])),
    Math.max(...uv.map(p=>p[0])),Math.max(...uv.map(p=>p[1]))];
}
function boxDistance(p,b) {
  return Math.hypot(...toLocal(b.frame,p).map((x,k)=>Math.max(b.min[k]-x,x-b.max[k],0)));
}
function hits(from,to,b) {
  const a=toLocal(b.frame,from), v=sub(toLocal(b.frame,to),a);
  let lo=0, hi=1;
  for (let k=0;k<3;k++) {
    if (Math.abs(v[k])<1e-10) { if (a[k]<b.min[k] || a[k]>b.max[k]) return false; continue; }
    const x=(b.min[k]-a[k])/v[k], y=(b.max[k]-a[k])/v[k];
    lo=Math.max(lo,Math.min(x,y)); hi=Math.min(hi,Math.max(x,y));
    if (lo>hi) return false;
  }
  return true;
}

export function install({GtaError}) {
  function plan(input) {
    const need=(ok,why)=>{if (!ok) throw new GtaError('eyeline.plan: '+why);};
    const fields=(o,k,what)=>need(record(o) && Object.keys(o).every(x=>k.includes(x)),'invalid '+what+' fields');
    const spec=copy(input,need);
    fields(spec,['axis','cast','beats','duration','side','framing','candidates','matching','keepOut'],'spec');
    const {axis,cast,side='either',duration=2,framing={},candidates={},matching={},keepOut={}}=spec;
    need(Array.isArray(axis) && axis.length===2 && axis.every(label) && axis[0]!==axis[1], 'axis must name two distinct roles');
    fields(cast,axis,'cast');
    need(axis.every(k=>Object.hasOwn(cast,k)), 'both axis roles need one cast record');
    need(['either','left','right'].includes(side),'side must be either, left or right');
    const beats=spec.beats ?? [{at:0,role:axis[0]},{at:1,role:axis[1]}];
    need(inRange(duration,.1,600) && Array.isArray(beats) && inRange(beats.length,2,12),'supply 2–12 beats and a duration from .1 to 600 seconds');
    for (const [i,b] of beats.entries()) {
      fields(b,['at','role'],'beat');
      need(inRange(b.at,0,duration) && b.at<duration && (i ? b.at>beats[i-1].at : b.at===0) && axis.includes(b.role),
        'beats must start at zero and increase before duration, naming one of the two roles');
    }
    need(axis.every(role=>beats.some(b=>b.role===role)),'both roles need at least one beat');

    fields(framing,['aspect','margin','eyeY','leadX','height','preferredHeight','minLeadRoom','cleanSingles','maxBodyTurnDeg','minLensGapM'],'framing');
    const {aspect=16/9,margin=.05,eyeY=.38,leadX=.62,height=[.28,.75],minLeadRoom=.16,
      cleanSingles=true,maxBodyTurnDeg=180,minLensGapM=.12}=framing;
    need(vec(height,2,1) && inRange(height[0],.02,height[1]-.001),'portrait height needs a nonempty interval');
    const preferredHeight=framing.preferredHeight??Math.max(height[0],Math.min(.48,height[1]));
    need(inRange(aspect,.25,4) && inRange(margin,0,.24) && inRange(eyeY,.22,.65) && inRange(leadX,.54,.76) &&
      inRange(preferredHeight,height[0],height[1]) &&
      inRange(minLeadRoom,.0,.9) && inRange(minLensGapM,.01,2) && inRange(maxBodyTurnDeg,0,180) && typeof cleanSingles==='boolean',
    'invalid framing bounds');
    fields(candidates,['offsetDeg','distanceM','heightM','fov'],'candidate');
    const {offsetDeg=[18,27,38,53,66],distanceM=[.8,1.15,1.55,2.1,2.8,3.8],heightM=[-.15,0,.20,.40],fov=[30,39,48,57]}=candidates;
    function grid(list,size,lo,hi,name) {
      need(Array.isArray(list) && inRange(list.length,1,size) && list.every(x=>inRange(x,lo,hi)) && new Set(list).size===list.length,
        'invalid '+name+' candidates');
    }
    grid(offsetDeg,5,8,79,'offsetDeg'); grid(distanceM,6,.25,20,'distanceM'); grid(heightM,4,-3,3,'heightM'); grid(fov,4,10,110,'fov');
    fields(matching,['maxHeightDelta','maxAngleDeltaDeg','maxElevationDeltaDeg','maxFovDeltaDeg','preferredAngleDeg'],'matching');
    const {maxHeightDelta=.10,maxAngleDeltaDeg=12,maxElevationDeltaDeg=12,maxFovDeltaDeg=18,preferredAngleDeg=32}=matching;
    need(inRange(maxHeightDelta,0,.95) && inRange(maxAngleDeltaDeg,0,90) && inRange(maxElevationDeltaDeg,0,90) &&
      inRange(maxFovDeltaDeg,0,100) && inRange(preferredAngleDeg,0,90),'invalid pair matching bounds');
    function spatialFrame(f) {
      fields(f,['pos','rot'],'frame');
      need(vec(f.pos,3) && vec(f.rot,3,360),'expected pos and order-2 rot in degrees');
      return {pos:f.pos,...axesFromRotation(f.rot)};
    }
    function bounds(b) {
      fields(b,['min','max'],'box');
      need(vec(b.min,3,30) && vec(b.max,3,30) && b.min.every((x,k)=>b.max[k]-x>=.005),'expected ordered box bounds');
      return b;
    }
    const roles=axis.map(role=>{
      const r=cast[role]; fields(r,['frame','eye','portrait','body'],'performer');
      const frame=spatialFrame(r.frame), portrait=bounds(r.portrait), explicitBody=Object.hasOwn(r,'body');
      const body=explicitBody?bounds(r.body):portrait;
      need(vec(r.eye,3,30) && r.eye.every((x,k)=>x>portrait.min[k] && x<portrait.max[k]),role+' eye must be strictly inside portrait');
      need(body.min.every((x,k)=>x<=portrait.min[k] && body.max[k]>=portrait.max[k]),role+' body bounds must contain its portrait');
      return {role, frame, rot:r.frame.rot, eye:toWorld(frame,r.eye), eyeLocal:r.eye, portrait, body:{frame,...body},
        portraitCorners:obbCorners(frame,portrait.min,portrait.max), bodyCorners:obbCorners(frame,body.min,body.max), explicitBody};
    });
    need(record(keepOut) && Object.keys(keepOut).length<=12,'use 0–12 named keep-outs');
    const obstacles=Object.entries(keepOut).map(([id,b])=>{
      need(label(id),'invalid keep-out label'); fields(b,['frame','box'],'keep-out');
      return {id:'keepOut:'+id,frame:spatialFrame(b.frame),...bounds(b.box)};
    });
    const baseline=sub(roles[1].eye,roles[0].eye), span=Math.hypot(baseline[0],baseline[1]);
    need(inRange(span,.18,60),'eye marks must be horizontally separated by .18–60 metres');
    const u=[baseline[0]/span,baseline[1]/span,0], left=[-u[1],u[0],0];
    const attention=roles.map((p,i)=>{
      const look=sub(roles[1-i].eye,p.eye), horiz=Math.hypot(look[0],look[1]);
      return {role:p.role,toward:roles[1-i].role,eye:p.eye,yawDeg:Math.atan2(-look[0],look[1])/D,
        pitchDeg:Math.atan2(look[2],horiz)/D,bodyTurnDeg:angle(look,p.frame.forward)};
    });
    const diagnostics={left:null,right:null};
    const common={source:'supplied',executed:false,gazeVerdict:null,visualVerdict:null,worldClearance:null,
      attention,diagnostics,limits:[
        'Fixed supplied poses and portrait envelopes only: no performance, identity, facial or gaze observation.',
        'World clearance is unknown; checks cover only supplied boxes and exact sampled lens poses. No camera movement or path is planned.',
        'Clean singles only exclude the other declared body box, or its portrait proxy if body was omitted. A face, hairstyle or body can extend beyond this proxy.',
        'The sight checks cover an eye point plus its four near points, not mesh pixels, unlisted geometry, shadows or opacity.',
        'Search is exact only over the supplied finite grid. A blocked draft does not rule out a different setup.',
      ]};
    const body = Object.fromEntries(roles.map(r=>[r.role,r.explicitBody?'supplied-body-box':'portrait-proxy']));
    function find(p,other,i,s,report) {
      const failures=Object.create(null), good=[];
      const fail=reason=>{failures[reason]=(failures[reason]??0)+1;};
      const inward=mul(u,i===0?1:-1), toward=sub(other.eye,p.eye);
      const lookScreen=(i===0?s:-s)>0?'left':'right';
      const uv=[lookScreen==='left'?leadX:1-leadX,eyeY];
      // Examine one exact eye point and four small screen-normal witness marks.
      // Do not infer the rest of the supplied portrait has a clear silhouette.
      const half=[0,1,2].map(k=>(p.portrait.max[k]-p.portrait.min[k])*.11);
      const probe=[p.eye,...[[0,-1],[0,1],[2,-1],[2,1]].map(([k,sign])=>{
        const local=[...p.eyeLocal]; local[k]=Math.max(p.portrait.min[k],Math.min(p.portrait.max[k],local[k]+sign*half[k]));
        return toWorld(p.frame,local);
      })];
      const props=[{id:'counterpart',...other.body},...obstacles];
      let tested=0;
      for (const off of offsetDeg) for (const distance of distanceM) for (const rise of heightM) for (const lens of fov) {
        tested++;
        if (attention[i].bodyTurnDeg>maxBodyTurnDeg+1e-9) { fail('bodyTurn'); continue; }
        const dir=add(mul(inward,Math.cos(off*D)),mul(left,s*Math.sin(off*D)));
        const pos=add(p.eye,add(mul(dir,distance),[0,0,rise]));
        if (distance*Math.sin(off*D)<=NEAR) { fail('axis'); continue; }
        const crop=aimed(pos,p.eye,uv,lens,aspect);
        if (!crop) { fail('aim'); continue; }
        const c=envelope(p.portraitCorners,crop);
        if (!c) { fail('nearPlane'); continue; }
        if (Math.min(c[0],c[1],1-c[2],1-c[3])<=margin+1e-9) { fail('safeFrame'); continue; }
        const h=c[3]-c[1];
        if (h<height[0]+1e-9 || h>height[1]-1e-9) { fail('portraitHeight'); continue; }
        const eye=toLocal(crop,p.eye);
        const measuredUV=project(eye,crop);
        if (norm(sub(measuredUV,uv))>1e-7) { fail('aim'); continue; }
        // d(x/z)/dt at the eye along the world attention ray. Meaningful even
        // when the counterpart is behind the lens, unlike a raw projected UV.
        const dx=(dot(toward,crop.right)-eye[0]/eye[1]*dot(toward,crop.forward))/norm(toward);
        if ((lookScreen==='left'?-dx:dx)<.08) { fail('lookDirection'); continue; }
        const lead=lookScreen==='left'?c[0]-margin:1-margin-c[2];
        if (lead+1e-9<minLeadRoom) { fail('lookRoom'); continue; }
        if (boxDistance(pos,p.body)<minLensGapM) { fail('lens:portrait'); continue; }
        const blocker=props.find(b=>boxDistance(pos,b)<minLensGapM || probe.some(q=>hits(pos,q,b)));
        if (blocker) { fail('lensOrSight:'+blocker.id); continue; }
        const counterpart=modelScreenFootprint(other.bodyCorners,pos,{...crop,vfov:lens,hfov:2*Math.atan(crop.tx)/D});
        if (cleanSingles && counterpart) { fail('counterpartInFrame'); continue; }
        const angleDeg=angle(toward,sub(pos,p.eye));
        const elevationDeg=Math.atan2(rise,distance)/D;
        good.push({role:p.role,lookScreen,uv:measuredUV,portrait:c,height:h,leadRoom:lead,angleDeg,elevationDeg,axisDistanceM:distance*Math.sin(off*D),
          offsetDeg:off,distanceM:distance,riseM:rise,clearEyeProbes:probe.length,counterpartFootprint:counterpart?.screenBox??null,
          forward:crop.forward,right:crop.right,view:{pos,target:crop.target,fov:lens},cost:3*Math.abs(h-preferredHeight)+Math.abs(angleDeg-preferredAngleDeg)/80+Math.abs(elevationDeg)/130});
      }
      report[p.role]={tested,feasible:good.length,failures};
      return good;
    }
    let best=null, validPairs=0;
    for (const name of side==='either'?['left','right']:[side]) {
      const s=name==='left'?1:-1, report=diagnostics[name]={roles:{},pairs:{tested:0,feasible:0,failedHeight:0,failedAngle:0,failedElevation:0,failedFov:0,failedDistinct:0}};
      const [a,b]=roles.map((r,i)=>find(r,roles[1-i],i,s,report.roles));
      for (const x of a) for (const y of b) {
        report.pairs.tested++;
        const chord=2*Math.sin(D/2);
        if (norm(sub(x.view.pos,y.view.pos))<=.05 && Math.abs(x.view.fov-y.view.fov)<=.5 &&
          norm(sub(x.forward,y.forward))<=chord && norm(sub(x.right,y.right))<=chord) { report.pairs.failedDistinct++; continue; }
        const m={heightDelta:Math.abs(x.height-y.height),angleDeltaDeg:Math.abs(x.angleDeg-y.angleDeg),
          elevationDeltaDeg:Math.abs(x.elevationDeg-y.elevationDeg),fovDeltaDeg:Math.abs(x.view.fov-y.view.fov)};
        if (m.heightDelta>maxHeightDelta+1e-9) { report.pairs.failedHeight++; continue; }
        if (m.angleDeltaDeg>maxAngleDeltaDeg+1e-9) { report.pairs.failedAngle++; continue; }
        if (m.elevationDeltaDeg>maxElevationDeltaDeg+1e-9) { report.pairs.failedElevation++; continue; }
        if (m.fovDeltaDeg>maxFovDeltaDeg+1e-9) { report.pairs.failedFov++; continue; }
        const score=x.cost+y.cost+m.heightDelta*3+(m.angleDeltaDeg+m.elevationDeltaDeg+.5*m.fovDeltaDeg)/70;
        if (!best || score<best.score) best={name,m,x,y,score};
        report.pairs.feasible++; validPairs++;
      }
    }
    if (!best) return {...common,state:'blocked',reason:Object.values(diagnostics).some(r=>r?.pairs.tested)?'no matched pair within bounds':'no same-side pair of feasible singles',
      shots:null,match:null,coverage:null,validPairs,body};
    const shots=[best.x,best.y].map(({cost,forward,right,...shot})=>shot);
    const coverage={axis:[...axis],aspect,margin,duration,views:shots.map(s=>s.view),boxes:Object.fromEntries(roles.map(r=>[r.role,{
      min:sub(r.portrait.min,r.eyeLocal),max:sub(r.portrait.max,r.eyeLocal),frame:{pos:r.eye,rot:r.rot},
    }])),beats:beats.map((b,i)=>({at:b.at,roles:[b.role],view:axis.indexOf(b.role),
      join:!i?'free':b.role===beats[i-1].role?'hold':'cut',minHeight:height[0],height:preferredHeight}))};
    return {...common,state:'planned',side:best.name,shots,match:best.m,coverage,validPairs,body};
  }
  return {globals:{eyeline:{plan}}};
}
