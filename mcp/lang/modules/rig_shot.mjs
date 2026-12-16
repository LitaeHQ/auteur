// Plan a shot around an articulated model, then evaluate the true rig rather than its station chords.
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const ex=`const spec={
  rig:{anchor:{origin:[0,0,0]},parts:{
    gate:{model:"gate_model",offset:[1,0,0],box:{min:[-1,-.1,0],max:[1,.1,2]},
      joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]}},
  },keys:[{at:0,values:{gate:0}},{at:2,values:{gate:75}}]},
  lead:"gate", camera:{offsets:[[0,-8,3],[3,-8,3]],lenses:[45,60]},
};`;
const tags=['rig','film a prop','tracking shot','hinge','camera','lens','rehearsal','previsualization'];
export const api=[{
  name:'rigShot.plan',tags,
  sig:'rigShot.plan({rig,lead,subjects?,camera,stations?,maxChordM=0.15,auditHz=18,allowTiltEnvelope=false})',
  returns:'{state:"planned"|"blocked",source:"provided",executed:false,sequence?,stations,approximation,audit,blocked?,visibility:null,worldClearance:null}',
  required:['state','executed','stations','audit','visibility'],
  summary:'Offline. Design a tracking candidate around a supplied articulated rig, refining camera stations over actual curved prop origins. camera is tracking.plan settings without lead, keys or boxes. Independently recheck true oriented corners, lead and other named subjects at off-station times under the candidate camera. A tilted subject needs explicit conservative envelope opt-in for candidate generation; the independent check always uses its true modeled orientation. No live motion or image, lease or clearance claimed. See docs/rig-shot.md.',
  example:ex+'\nreturn rigShot.plan(spec)',
},{
  name:'rigShot.frame',tags,
  sig:'rigShot.frame(shot,atS)',
  returns:'{state:"predicted"|"blocked",source:"provided",executed:false,atS,view,subjects,violations,visibility:null}',
  required:['state','executed','view','subjects','visibility'],
  summary:'Offline. Scrub an original rigShot.plan result that reached an approximate camera candidate, even if the exact-rig screening rejected it. At this time combine the camera candidate with the true kinematic box pose, not station interpolation. Report unclipped rectangles and sampled contact/margin failures only. No game operation.',
  example:ex+'\nreturn rigShot.frame(rigShot.plan(spec),1)',
}];

export const checks=[{name:'a camera follows an independently sampled hinged box without touching the game',
  code:ex+'\nconst shot=rigShot.plan(spec); return shot.state==="planned" && shot.audit.offStation>0 && rigShot.frame(shot,1).subjects.length===1 && !shot.executed && shot.visibility===null',
}];

const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const num=(n,l,h)=>Number.isFinite(n)&&n>=l&&n<=h;
const round=n=>+n.toFixed(6);
const rad=Math.PI/180, deg=1/rad;
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v);
const distance=(a,b)=>norm(diff(a,b));
const mix=(a,b,u)=>a.map((v,i)=>v+u*(b[i]-v));
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const scope=()=>({source:'provided',executed:false,visibility:null,worldClearance:null,visualConfirmed:null});
const upright=f=>distance(f.up,[0,0,1])<.00001;
const cameraKeys=['offsets','lenses','preferredFov','fps','aspect','margin','minHeight','maxHeight','maxSpeedMps',
  'maxTurnDegSec','maxZoomDegSec','keepOut','cameraRadiusM'];
const minStep=.05;
const known=()=>[
  'The tracking candidate interpolates camera positions, aim and lens between stations.',
  'Rig corners are evaluated at their joint-derived pose at each check, not along linear station chords.',
  'Screening is sampled and geometric only. No real camera motion, path outside the supplied model, pixels, occlusion, or live support has been checked.',
];

export function install({globals,GtaError}) {
  const candidates=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('rig shot: '+why);};
  const fields=(o,keys,where)=>need(plain(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  // Use fresh rig.at poses in this evaluator. tracking.frame's projected boxes
  // are intentionally not used: that provider interpolates upright stations.
  function evaluate(p,atS) {
    const read=globals.tracking.frame(p.track,atS), {view}=read, actual=p.rigAt(atS);
    const [x,y,z]=diff(view.target,view.pos), h=Math.hypot(x,y);
    const axes={pos:view.pos,...axesFromRotation([deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)])};
    const half=Math.tan(view.fov*rad/2);
    const {aspect,margin,minHeight,maxHeight,cameraRadiusM}=p.track.constraints;
    const subjects=[], violations=actual.conflicts.map(c=>({part:c.part,reason:'true rig pose does not clear supplied keep-out',
      keepOut:c.keepOut,separationM:c.separationM}));
    if(h<.05||read.blocked?.problem==='turn-rate') violations.push({reason:h<.05?'camera aim nearly vertical or coincident':'camera turn rate'});
    for(const id of Object.keys(p.boxes)) {
      const box=p.boxes[id], pose=actual.parts[id], local=toLocal(pose,view.pos);
      const nearest=local.map((v,i)=>clamp(v,box.min[i],box.max[i]));
      if(distance(nearest,local)<=cameraRadiusM+1e-6) violations.push({part:id,reason:'camera intersects modeled rig envelope'});
      if(!p.shown.includes(id)) continue;
      const corners=obbCorners(pose,box.min,box.max).map(v=>toLocal(axes,v));
      const depth=Math.min(...corners.map(v=>v[1]));
      if(depth<.05) { violations.push({part:id,reason:'corner behind near plane',depthM:round(depth)}); continue; }
      const u=corners.map(v=>.5+v[0]/(2*v[1]*half*aspect));
      const v=corners.map(v=>.5-v[2]/(2*v[1]*half));
      const [left,top,right,bottom]=[Math.min(...u),Math.min(...v),Math.max(...u),Math.max(...v)];
      const height=bottom-top;
      subjects.push({part:id,box:[left,top,right,bottom].map(round),height:round(height)});
      if(Math.min(left,top,1-right,1-bottom)<margin-1e-6)
        violations.push({part:id,reason:'true rig pose leaves the picture margin',box:subjects.at(-1).box});
      if(height<minHeight-1e-6 || height>maxHeight+1e-6)
        violations.push({part:id,reason:'true rig pose violates frame height',height:round(height)});
    }
    return {...scope(),state:violations.length?'blocked':'predicted',atS,view,subjects,violations};
  }

  function plan(input) {
    fields(input,['rig','lead','subjects','camera','stations','maxChordM','auditHz','allowTiltEnvelope'],'plan');
    const {lead,camera,maxChordM=.15,auditHz=18,allowTiltEnvelope=false}=input;
    need(num(maxChordM,.02,1)&&Number.isSafeInteger(auditHz)&&num(auditHz,8,24)&&typeof allowTiltEnvelope==='boolean',
      'need 0.02–1 m chord tolerance, 8–24 samples/s and a boolean envelope option');
    fields(camera,cameraKeys,'camera');
    // Keep an independent plain clone for projection; never use the caller's
    // potentially changed model boxes after rig.plan has accepted this spec.
    const specification=structuredClone(input.rig);
    const rig=globals.rig.plan(specification);
    const noAudit={sampled:0,offStation:0,first:null};
    const fail=(stage,detail,extra={})=>({...scope(),state:'blocked',stations:[],approximation:null,audit:noAudit,
      blocked:{stage,...detail},limits:known(),...extra});
    if(rig.state!=='planned') return fail('rig-sweep',{witness:rig.firstConflict});
    const names=Object.keys(specification.parts).sort();
    const shown=input.subjects===undefined?names:input.subjects;
    need(Array.isArray(shown)&&shown.length>=1&&shown.length<=4&&[...shown].every(id=>names.includes(id))&&
      new Set(shown).size===shown.length&&shown.includes(lead),'select distinct rig parts and include the lead');

    const keys=specification.keys.map(k=>k.at), duration=rig.durationS;
    const grid=new Set(keys);
    for(let i=1;i<keys.length;i++) grid.add((keys[i]+keys[i-1])/2);
    const divisions=Math.ceil(duration*auditHz);
    for(let i=0;i<=divisions;i++) grid.add(i/divisions*duration);
    need(grid.size<=505,'independent screen sampling exceeds its bound; shorten the shot or lower auditHz');
    const sampleTimes=[...grid].sort((a,b)=>a-b);
    const samples=new Map();
    const rigAt=t=>{
      let p=samples.get(t);
      if(!p) {p=globals.rig.at(rig,t); if(samples.size<520) samples.set(t,p);}
      return p;
    };
    const stationInput=input.stations, fixed=stationInput!==undefined;
    let stations=[...keys];
    if(fixed) {
      need(Array.isArray(stationInput)&&stationInput.length>=2&&stationInput.length<=12&&[...stationInput].every((t,i)=>
        num(t,0,duration)&&(i===0?t===0:t-stationInput[i-1]>=minStep-1e-9))&&stationInput.at(-1)===duration&&
        keys.every(t=>stationInput.includes(t)),'stations need all authored times, at least 0.05 s apart and at most 12 in total');
      stations=[...stationInput];
    }
    function room(t) { return stations.every(s=>Math.abs(s-t)>=minStep+1e-8); }
    function chord() {
      let worst=null, add=null;
      for(const t of sampleTimes) {
        const i=Math.min(stations.findLastIndex(s=>s<=t),stations.length-2);
        const a=stations[i], b=stations[i+1], u=(t-a)/(b-a);
        if(u<=0||u>=1) continue;
        const x=rigAt(a).parts, y=rigAt(b).parts, v=rigAt(t).parts;
        for(const id of shown) {
          const error=distance(mix(x[id].pos,y[id].pos,u),v[id].pos);
          const row={atS:t,part:id,errorM:error};
          if(!worst||error>worst.errorM) worst=row;
          if((!add||error>add.errorM)&&room(t)) add=row;
        }
      }
      return {worst,add};
    }
    let estimate=chord();
    while(!fixed&&stations.length<12&&estimate.add?.errorM>maxChordM) {
      stations=[...stations,estimate.add.atS].sort((a,b)=>a-b);
      estimate=chord();
    }
    // Include candidate stations not originally in the full rig grid when
    // deciding whether the upright-only camera optimizer may use true boxes.
    const tilted=shown.filter(id=>[...sampleTimes,...stations].some(t=>!upright(rigAt(t).parts[id])));
    if(tilted.length&&!allowTiltEnvelope) return fail('tilted-subject',{parts:tilted,
      reason:'tracking needs upright subjects or explicit model-pivot envelopes'},{stations});
    const boxes=Object.fromEntries(names.map(id=>[id,specification.parts[id].box]));
    const optimizeBoxes=Object.fromEntries(shown.map(id=>{
      const b=boxes[id];
      if(!tilted.includes(id)) return [id,b];
      // The unscaled box is enclosed by a sphere about the model pivot.
      // Its upright bounding cube contains the arbitrary orientation at a station.
      const k=Math.hypot(...b.min.map((m,i)=>Math.max(Math.abs(m),Math.abs(b.max[i]))));
      return [id,{min:[-k,-k,-k],max:[k,k,k]}];
    }));
    const approximation=()=>({mode:fixed?'explicit-stations':'adaptive-stations',tiltedEnvelopes:[...tilted],
      leadHeading:tilted.includes(lead)?'anchor-heading':'rig-upright-yaw',
      worstSampledPivotChordM:round(estimate.worst?.errorM??0),requestedChordM:maxChordM});
    let last=null;
    for(let attempt=1;attempt<=3;attempt++) {
      const path=stations.map(at=>({at,poses:Object.fromEntries(shown.map(id=>{
        const q=rigAt(at).parts[id];
        return [id,{pos:q.pos,yawDeg:tilted.includes(id)?(specification.anchor.headingDeg??0):q.rotDeg[2]}];
      }))}));
      const track=globals.tracking.plan({fps:12,...camera,lead,keys:path,boxes:optimizeBoxes});
      if(track.state!=='planned') {
        // Preserve the last screened candidate if extra stations were tried but
        // the conservative optimizer ran out of reachable choices.
        if(last) break;
        return fail('tracking-candidate',{witness:track.blocked},{stations,approximation:approximation()});
      }
      const p={track,rigAt,boxes,shown:[...shown],duration};
      const timed=[...new Set([...sampleTimes,...stations])].sort((a,b)=>a-b);
      let failures=0, first=null, refine=null;
      let minMargin=Infinity;
      for(const t of timed) {
        const q=evaluate(p,t);
        for(const s of q.subjects)
          minMargin=Math.min(minMargin,s.box[0],s.box[1],1-s.box[2],1-s.box[3]);
        if(q.violations.length) {
          failures++;
          first??={atS:t,violations:q.violations};
          if(!refine&&room(t)) refine={t};
        }
      }
      const audit={sampled:timed.length,offStation:timed.filter(t=>!stations.includes(t)).length,
        failed:failures,first,minSampledMargin:Number.isFinite(minMargin)?round(minMargin):null};
      const meta={stations:[...stations],approximation:approximation(),audit,attempt};
      if(!failures) {
        const out={...scope(),state:'planned',sequence:track.sequence,...meta,limits:known()};
        candidates.set(out,p);
        return out;
      }
      last={p,meta,first};
      if(fixed||!refine||stations.length>=12||attempt===3) break;
      stations=[...stations,refine.t].sort((a,b)=>a-b);
      estimate=chord();
    }
    const {p,meta,first}=last;
    const out=fail('true-rig-screening',{witness:first},meta);
    candidates.set(out,p);
    return out;
  }

  function frame(receipt,atS) {
    const p=candidates.get(receipt);
    need(p,'use the original rig shot result with a camera candidate in this script');
    need(num(atS,0,p.duration),'scrub time outside the rig shot');
    return evaluate(p,atS);
  }

  return {globals:{rigShot:{plan,frame}}};
}
