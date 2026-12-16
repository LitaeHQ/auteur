// Plan a fictional cast's route AND camera, preserving the route's linear legs.
import {axesFromRotation,toLocal} from './spatial.mjs';

const ex=`const ext={min:[-.18,-.18,0],max:[.18,.18,1.3]};
const stage={origin:[0,0,1],durationTicks:32,marks:{west:[-3,0],east:[3,0],south:[0,-3],north:[0,3]},
  edges:[["west","east"],["south","north"]],
  roles:{host:{from:"west",to:"east",speedMps:2},guest:{from:"south",to:"north",speedMps:2,departTicks:[0,6]}}};
const p=procession.plan({stages:[{id:"crossing",stage}],lead:"host",boxes:{host:ext,guest:ext},
  camera:{offsets:[[0,-10,2],[0,-13,3]],lenses:[55,65],minHeight:0}});`;
const tags=['cinematic','moving ensemble','cast routes','crossing','previs','tracking','blocking','stage','camera'];
export const api=[{
  name:'procession.plan',
  sig:'procession.plan({stages:[{id,stage,windowTicks?}],lead,boxes,camera})',tags,
  returns:'{state:"planned"|"blocked"|"unresolved",selected?,stages,window?,stations?,camera?,executed:false,visualConfirmed:null}',
  required:['state','stages','executed'],
  summary:'Offline. Try ordered staging alternatives through blocking.routeCast and tracking.plan. Preserve modeled route departures, turns, holds and arrivals as stations. Independently reject camera paths through a supplied moving box or an unframed role’s horizontal envelope. Selected result can be scrubbed and previewed, not played or dispatched. See docs/procession.md.',
  example:ex+'return p',
},{
  name:'procession.frame', sig:'procession.frame(plan,atS)',tags,
  returns:'{state:"predicted"|"blocked",atS,routeTick,cast,view,subjects?,executed:false,visualConfirmed:null}',
  required:['state','cast','view'],
  summary:'Offline. Scrub a selected original procession plan at a second relative to the filming window. Inspect exact modeled cast route positions and sampled-camera framing at that instant. No game reads.',
  example:ex+'return procession.frame(p,1)',
},{
  name:'procession.preview', sig:'procession.preview(plan,timesS)',tags,
  returns:'{state:"planned",spec:{boxes,frames,width,height},aspect,executed:false,visualConfirmed:null}',
  required:['state','spec','aspect'],
  summary:'Offline. Build a playblast.sheet input at 1–6 selected seconds, with all framed cast poses and corresponding camera views, matching the modeled aspect. Render only supplied proxy boxes, never game pixels.',
  example:ex+'return playblast.sheet(procession.preview(p,[0,1,2,3]).spec)',
}];

const eps=1e-8, maxStages=3;
const cameraKeys=['offsets','lenses','preferredFov','fps','aspect','margin','minHeight','maxHeight','maxSpeedMps',
  'maxTurnDegSec','maxZoomDegSec','keepOut','cameraRadiusM'];
const label=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&number(n,a,b);
const vec=v=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-100,100));
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
const mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const rounded=n=>+n.toFixed(7);
const yaw=d=>(d%360+540)%360-180;
const offline={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const limits='Authored upright boxes and straight route legs with declared stationary holds only. No path/terrain/gait, world-visibility, game movement, camera authority, physical safety or actual result is established.';

function interpolate(role,t) {
  const keys=role.keyframes;
  const i=keys.findIndex(k=>k.tick>=t);
  if(i===-1) return keys.at(-1).at;
  if(i===0) return keys[0].at;
  const a=keys[i-1],b=keys[i];
  return mix(a.at,b.at,(t-a.tick)/(b.tick-a.tick));
}

function intersection(a,b,min,max) {
  const d=diff(b,a);
  let u0=0,u1=1;
  for(let k=0;k<3;k++) {
    if(Math.abs(d[k])<=eps) {
      if(a[k]<min[k]-eps||a[k]>max[k]+eps) return null;
      continue;
    }
    const l=(min[k]-eps-a[k])/d[k], h=(max[k]+eps-a[k])/d[k];
    u0=Math.max(u0,Math.min(l,h));u1=Math.min(u1,Math.max(l,h));
    if(u1<u0) return null;
  }
  return u0;
}

function trackContact(track,stations,routes,cast) {
  const keys=track.sequence.tracks[0].keys, padding=track.constraints.cameraRadiusM;
  for(let i=1;i<keys.length;i++) {
    const a=keys[i-1],b=keys[i];
    for(const [role,R] of Object.entries(routes)) {
      const first=diff(a.pos,interpolate(R,stations[i-1])),last=diff(b.pos,interpolate(R,stations[i]));
      const f=cast[role];
      if(f) {
        const [p,q]=[first,last].map(x=>toLocal(f.frame,x));
        // Expanding in all three local axes is conservative for a swept
        // physical camera sphere at box corners.
        const u=intersection(p,q,f.min.map(x=>x-padding),f.max.map(x=>x+padding));
        if(u!==null) return {role,atS:rounded(a.at+u*(b.at-a.at)),proxy:'framed_box'};
      } else {
        const d=diff(last,first),len=d[0]**2+d[1]**2;
        const u=len>0?clamp(-(first[0]*d[0]+first[1]*d[1])/len,0,1):0;
        const r=R.radiusM+padding;
        if(Math.hypot(first[0]+u*d[0],first[1]+u*d[1])<=r+eps) {
          return {role,atS:rounded(a.at+u*(b.at-a.at)),proxy:'unframed_infinite_column'};
        }
      }
    }
  }
  return null;
}

function viewport(aspect) {
  let best=null, err=Infinity, distance=Infinity;
  for(let h=64;h<=180;h++) {
    const w=clamp(Math.round(h*aspect),96,320), error=Math.abs(w/h-aspect), delta=(w-240)**2+(h-135)**2;
    if(error<err-eps||Math.abs(error-err)<=eps&&delta<distance) {
      best={width:w,height:h};err=error;distance=delta;
    }
  }
  return err<=.002?best:null;
}

export function install({globals,GtaError}) {
  const receipts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('procession: '+why);};
  const fields=(x,ks,label)=>need(object(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function plan(input) {
    fields(input,['stages','lead','boxes','camera'],'plan');
    const {stages,lead,boxes,camera}=structuredClone(input);
    need(Array.isArray(stages)&&int(stages.length,1,maxStages),'supply 1..3 stages ordered by preference');
    const stagedIds=new Set();
    for(const s of stages) {
      fields(s,['id','stage','windowTicks'],'stage alternative');
      need(label(s.id)&&!stagedIds.has(s.id)&&object(s.stage),'every stage needs a unique name and a blocking.routeCast spec');
      stagedIds.add(s.id);
      if(s.windowTicks!==undefined) {
        need(Array.isArray(s.windowTicks)&&s.windowTicks.length===2&&[...s.windowTicks].every(t=>int(t,0,180))
          &&s.windowTicks[1]>s.windowTicks[0],'filming window must be increasing integer ticks');
      }
    }
    need(object(boxes),'boxes must be a named map');
    const ids=Object.keys(boxes).sort();
    need(int(ids.length,1,4)&&ids.every(label)&&ids.includes(lead),'require 1..4 framed roles including the lead');
    for(const id of ids) {
      const B=boxes[id];
      fields(B,['min','max','yawDeg','colour'],id+' box');
      need(vec(B.min)&&vec(B.max)&&B.min.every((x,k)=>x<B.max[k]),id+' needs increasing local box extents');
      need(B.yawDeg===undefined||number(B.yawDeg,-360,360),id+' yawDeg must be bounded');
      const colour=B.colour;
      need(colour===undefined||typeof colour==='string'&&/^#[\da-f]{6}$/i.test(colour)||
        Array.isArray(colour)&&colour.length===3&&[...colour].every(x=>int(x,0,255)),id+' needs hex #RRGGBB or integer RGB colour');
    }
    fields(camera,cameraKeys,'camera');
    need(typeof globals.blocking?.routeCast==='function'&&typeof globals.tracking?.plan==='function','route/camera planning modules unavailable');
    const opts={fps:16,...camera};
    need(int(opts.fps,4,60),'camera fps must be an integer from 4..60');
    const attempts=[];
    let selected=null,unresolved=false;
    for(const {id,stage,windowTicks} of stages) {
      const space=globals.blocking.routeCast(stage);
      const status=(state,extra={})=>{attempts.push({id,state,...extra});if(state==='unresolved') unresolved=true;};
      if(space.state!=='planned') {
        status(space.state,{reason:space.reason,phase:'route',role:space.role,conflict:space.conflict});
        continue;
      }
      const {routes,tickS,durationTicks}=space;
      const window=windowTicks??[0,durationTicks];
      if(window[1]>durationTicks) {status('blocked',{phase:'window',reason:'window exceeds stage duration'});continue;}
      const duration=(window[1]-window[0])*tickS;
      if(duration>30) {status('blocked',{phase:'window',reason:'tracking window exceeds 30 seconds',duration});continue;}
      const missing=ids.find(role=>!Object.hasOwn(routes,role));
      if(missing) {status('blocked',{phase:'cast',reason:'framed role absent',role:missing});continue;}
      const cast=Object.fromEntries(ids.map(role=>{
        const {yawDeg=0,min,max,colour}=boxes[role], turn=yaw((stage.headingDeg??0)+yawDeg);
        return [role,{min,max,colour,yawDeg:turn,frame:{pos:[0,0,0],...axesFromRotation([0,0,turn])},
          extentM:Math.hypot(...min.slice(0,2).map((lo,i)=>Math.max(Math.abs(lo),Math.abs(max[i]))))}];
      }));
      const oversized=ids.find(role=>cast[role].extentM>routes[role].radiusM+eps);
      if(oversized) {status('blocked',{phase:'cast',reason:'framed box exceeds authored route radius',role:oversized,
        radiusM:routes[oversized].radiusM,requiredM:rounded(cast[oversized].extentM)});continue;}
      const stationSet=new Set(window);
      for(const R of Object.values(routes)) for(const k of R.keyframes) if(k.tick>window[0]&&k.tick<window[1]) stationSet.add(k.tick);
      const stations=[...stationSet].sort((a,b)=>a-b);
      if(stations.length>12) {
        status('unresolved',{phase:'window',reason:'more than 12 exact route stations; choose a shorter window',stations:stations.length});
        continue;
      }
      const steps=stations.slice(1).reduce((n,t,i)=>n+Math.max(4,2*Math.ceil(
        ((t-window[0])*tickS-(stations[i]-window[0])*tickS)*opts.fps/2)),0);
      if(steps>360) {status('unresolved',{phase:'window',reason:'tracking sample budget; shorten window or lower fps',steps});continue;}

      const trackBoxes=Object.fromEntries(ids.map(k=>[k,{min:cast[k].min,max:cast[k].max}]));
      const trackKeys=stations.map(t=>({at:(t-window[0])*tickS,poses:Object.fromEntries(ids.map(role=>
        [role,{pos:interpolate(routes[role],t),yawDeg:cast[role].yawDeg}]))}));
      const cfg={...opts,lead,boxes:trackBoxes,keys:trackKeys};
      const track=globals.tracking.plan(cfg);
      if(track.state!=='planned') {
        const bounded=space.search.complete&&Object.values(space.domains).every(d=>d.count===1);
        status(bounded?'blocked':'unresolved',{phase:'tracking',reason:'no sampled framing sequence for selected route',
          tracking:track.blocked?.stage,failure:track.blocked?.witness?.problem,atS:track.blocked?.witness?.at});
        continue;
      }
      let contact=trackContact(track,stations,routes,cast), ch=track, fallbackOffset=null;
      // Revisit each fixed offset if the least-motion chain intersected the
      // cast proxy. We don't assert to have searched every mixed-offset chain.
      if(contact&&opts.offsets.length>1) for(const [i,offset] of opts.offsets.entries()) {
        const alternative=globals.tracking.plan({...cfg,offsets:[offset]});
        if(alternative.state==='planned'&&!trackContact(alternative,stations,routes,cast)) {
          ch=alternative;fallbackOffset=i;contact=null;break;
        }
      }
      if(contact) {
        status('unresolved',{phase:'camera_cast',reason:'candidate camera enters supplied cast proxy',contact});continue;
      }
      const actualDuration=trackKeys.at(-1).at;
      status('planned',{routeSearchComplete:space.search.complete,stations:stations.length,sampled:ch.samples,fallbackOffset});
      selected={id,routes,cast,window,stations,track:ch,duration:actualDuration,tickS};
      break;
    }
    if(!selected) return {...offline,state:unresolved?'unresolved':'blocked',stages:attempts,limits};
    const out={...offline,state:'planned',selected:selected.id,durationS:selected.duration,
      window:{ticks:[...selected.window],tickS:selected.tickS},stations:[...selected.stations],
      stages:attempts,camera:{aspect:selected.track.constraints.aspect,sampled:selected.track.samples},
      limits};
    receipts.set(out,selected);
    return out;
  }

  function original(receipt) {
    const p=receipts.get(receipt);
    need(p,'use the original selected procession.plan result from this script');
    return p;
  }
  function frame(receipt,atS) {
    const p=original(receipt);
    need(number(atS,0,p.duration),'sample second must lie inside the selected filming window');
    const tick=clamp(p.window[0]+atS/p.tickS,...p.window);
    const cast=Object.fromEntries(Object.entries(p.routes).map(([id,R])=>{
      const phase=R.stationary?'stationary':tick<R.departureTick-eps?'waiting':tick>=R.arrivalTick-eps?'arrived':'moving';
      return [id,{pos:[...interpolate(R,tick)],yawDeg:p.cast[id]?.yawDeg??null,phase}];
    }));
    const r=globals.tracking.frame(p.track,atS);
    return {...offline,state:r.state,atS,routeTick:rounded(tick),cast,view:r.view,subjects:r.subjects,blocked:r.blocked};
  }

  function preview(receipt,timesS) {
    const p=original(receipt);
    need(Array.isArray(timesS)&&int(timesS.length,1,6)&&[...timesS].every((t,i)=>number(t,i?timesS[i-1]:0,p.duration)),
      'choose 1..6 nondecreasing samples inside the filming window');
    const aspect=p.track.constraints.aspect, size=viewport(aspect);
    need(size,'picture dimensions cannot approximate this aspect; choose a tracking aspect compatible with playblast');
    const roles=Object.keys(p.cast), frames=[];
    let boxes;
    for(const atS of timesS) {
      const f=frame(receipt,atS), poses=Object.fromEntries(roles.map(role=>[role,
        {pos:f.cast[role].pos,rotDeg:[0,0,p.cast[role].yawDeg]}]));
      boxes??=Object.fromEntries(roles.map(role=>{
        const {min,max,colour}=p.cast[role];
        return [role,{...poses[role],min:[...min],max:[...max],...(colour===undefined?{}:{colour:structuredClone(colour)})}];
      }));
      frames.push({atS,view:f.view,poses});
    }
    return {...offline,state:'planned',spec:{...size,boxes,frames},aspect,limits};
  }
  return {globals:{procession:{plan,frame,preview}}};
}
