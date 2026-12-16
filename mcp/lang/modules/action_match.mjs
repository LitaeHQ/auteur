// Select geometry-compatible cut points from two supplied original takes.
// No assumptions about common clocks or continuous motion between readings.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const ex = `const row=(x,t)=>({startMs:t,endMs:t+4,poses:{runner:{pos:[x,0,1],rotDeg:[0,0,0]}}});
const shot=(x,t,p)=>({view:{pos:p,target:[0,0,1],fov:48},frames:[row(x,t),row(x+.4,t+100)]});
const outgoing=shot(-.4,100,[0,-6,1]),incoming=shot(0,600,[1,-5,2]);
return actionMatch.suggest({roles:["runner"],lead:"runner",outgoing,incoming});`;
export const api=[{
  name:'actionMatch.suggest',
  sig:'actionMatch.suggest({roles,lead,outgoing,incoming,pointSource?,limits?,limit?})',
  returns:'{state:"candidates"|"inconclusive"|"contradicted",evidence,comparisons,candidates,manualVerdict:null}',
  required:['state','evidence','comparisons','candidates','manualVerdict'],
  tags:['match on action','match cut','retake','editorial','screen direction','motion','landmark','cut'],
  summary:'Offline. Rank editorial cut pairs between two separate supplied fixed-view retakes, using measured root pose at each candidate, nearby action direction and bracketed speed, and projected pivot or explicit landmark motion. Use 2–32 ordered continuity frames per side with optional cut window; camera shapes match coverage.edit look-at views. No media import/edit, interpolation, game use or visual verdict. See docs/action-match.md.',
  example:ex,
}];
export const checks=[{name:'a cut can match sampled action between separate offsets without implying footage',
  code:ex.replace('return actionMatch.suggest','const r=actionMatch.suggest')+
    '\nreturn r.state==="candidates" && r.candidates[0].outgoing.index===1 && r.candidates[0].incoming.index===0 && r.manualVerdict===null',
}];

const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const tag=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const sub=(a,b)=>a.map((n,i)=>n-b[i]);
const norm=a=>Math.hypot(...a);
const clamp=x=>Math.min(1,Math.max(-1,x));
const deg=180/Math.PI;
const angle=(a,b)=>deg*Math.acos(clamp(dot(a,b)/(norm(a)*norm(b))));
const rotated=(a,b)=>deg*Math.acos(clamp((dot(a.right,b.right)+dot(a.forward,b.forward)+dot(a.up,b.up)-1)/2));
const r=n=>+n.toFixed(5);
const round=v=>v.map(r);
const orderedReasons=['role-position','role-rotation','landmark-position','world-direction','screen-direction','speed-ratio','screen-jump','speed-uncertain'];

export function install({GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('action match: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');
    return d?.value;
  }
  function plain(o) {
    if(!obj(o)||isProxy(o)) return false;
    const proto=Object.getPrototypeOf(o);
    return proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null;
  }
  function fields(o,keys,label,allowExtras=false) {
    need(plain(o),'need a plain '+label+' record');
    const present=allowExtras?keys:Reflect.ownKeys(o);
    need(present.every(k=>typeof k==='string'&&keys.includes(k)),'unexpected '+label+' fields');
    return Object.fromEntries(present.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&num(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function vector(v,limit,why) {
    const a=array(v,3,3,why);
    need(a.every(n=>num(n,-limit,limit)),why);
    return a;
  }
  function suggest(input) {
    const {roles:roleNames,lead,outgoing,incoming,pointSource='pivot',limits={},limit=5}=
      fields(input,['roles','lead','outgoing','incoming','pointSource','limits','limit'],'request');
    const roleError='give one to six distinct named roles including the lead';
    const roles=array(roleNames,1,6,roleError);
    need(roles.every(tag)&&new Set(roles).size===roles.length&&roles.includes(lead),roleError);
    need(pointSource==='pivot'||pointSource==='landmark','pointSource must be pivot or landmark');
    need(Number.isInteger(limit)&&num(limit,1,8),'limit must be 1..8');
    const {positionM=.2,rotationDeg=12,landmarkM=.15,worldAngleDeg=30,screenAngleDeg=35,speedFactor=1.5,screenJumpMax,
      minTravelM=.05,minScreenTravel=.0075,maxBracketMs=250,margin=.03}=
      fields(limits,['positionM','rotationDeg','landmarkM','worldAngleDeg','screenAngleDeg','speedFactor','screenJumpMax',
        'minTravelM','minScreenTravel','maxBracketMs','margin'],'limit');
    need(num(positionM,.001,5)&&num(rotationDeg,.1,180)&&num(landmarkM,.001,5)&&num(worldAngleDeg,1,180)&&
      num(screenAngleDeg,1,180)&&num(speedFactor,1,8)&&(screenJumpMax===undefined||num(screenJumpMax,.001,Math.SQRT2))&&
      num(minTravelM,.001,5)&&num(minScreenTravel,.001,1)&&num(maxBracketMs,20,1500)&&num(margin,0,.4),'invalid comparison limits');

    const leadIndex=roles.indexOf(lead);
    function shot(o) {
      const {view:raw,frames,window:bounds}=fields(o,['view','frames','window'],'shot');
      // Coverage look-at views can carry extra advisory fields. None is used,
      // and roll must be zero even in supplied poses.
      const v=fields(raw,['pos','target','fov','aspect','roll','rollDeg','rot','rotDeg'],'view',true);
      const viewError='each view needs fixed zero-roll pos, target, vertical FOV';
      const pos=vector(v.pos,1e6,viewError), target=vector(v.target,1e6,viewError);
      need(num(v.fov,10,130)&&(v.roll===undefined||v.roll===0)&&(v.rollDeg===undefined||v.rollDeg===0)&&
        v.rot===undefined&&v.rotDeg===undefined,viewError);
      const aspect=v.aspect===undefined?16/9:v.aspect;
      need(num(aspect,.25,4),'invalid view aspect');
      const [x,y,z]=sub(target,pos), xy=Math.hypot(x,y);
      need(xy>1e-6,'use a nonvertical look-at view');
      const view={pos,aspect,ty:Math.tan(v.fov/(2*deg)),...axesFromRotation([deg*Math.atan2(z,xy),0,deg*Math.atan2(-x,y)])};
      const lastTime=Number.MAX_SAFE_INTEGER;
      const time=n=>num(n,0,lastTime);
      let window;
      if(bounds!==undefined) {
        const error='give increasing cut window endpoints in each original recording timebase';
        window=array(bounds,2,2,error);
        need(window.every(time)&&window[0]<window[1],error);
      }
      let last=-1;
      const clean=array(frames,2,32,'give 2..32 frames per shot').map((raw,index)=>{
        const s=fields(raw,['startMs','endMs','poses','point'],'frame');
        need(time(s.startMs)&&time(s.endMs)&&s.startMs<=s.endMs&&last<s.startMs,'frame brackets must be ordered and non-overlapping');
        last=s.endMs;
        need(s.poses===undefined||plain(s.poses),'frame poses must be an object or omitted for missing evidence');
        const poses=roles.map(role=>{
          const p=s.poses?value(s.poses,role):null;
          if(p==null) return null;
          const d=fields(p,['pos','rotDeg'],'pose'), error='pose needs bounded pos and rotation degrees';
          return {pos:vector(d.pos,1e6,error),basis:axesFromRotation(vector(d.rotDeg,3600,error))};
        });
        const point=s.point==null?null:vector(s.point,1e6,'frame point is an independent XYZ landmark or null');
        return {index,start:s.startMs,end:s.endMs,poses,point:pointSource==='pivot'?(poses[leadIndex]?.pos??null):point};
      });
      return {view,frames:clean,window:window??[0,lastTime]};
    }
    const a=shot(outgoing), b=shot(incoming);
    function project(v,p) {
      const [x,y,z]=toLocal(v,p);
      if(y<.05) return null;
      const uv=[.5+x/(2*y*v.ty*v.aspect),.5-z/(2*y*v.ty)];
      return uv.every(n=>num(n,margin,1-margin)) ? uv : null;
    }
    function sides(s,prior) {
      return s.frames.flatMap((f,i)=>{
        if(f.start>s.window[1]||f.end<s.window[0]) return [];
        const t={sample:f,issue:null};
        function skip(issue) { return [{...t,issue}]; }
        if(f.start<s.window[0]||f.end>s.window[1]) return skip('cut-window-boundary');
        const support=s.frames[i+(prior?-1:1)];
        if(!support) return skip('missing-neighbor');
        if(!f.point||!support.point||f.poses.some(p=>!p)) return skip('missing-read');
        const first=prior?support:f, last=prior?f:support;
        const dtMin=last.start-first.end, dtMax=last.end-first.start;
        if(dtMin<1) return skip('motion-time-uncertain');
        if(dtMax>maxBracketMs) return skip('motion-gap');
        const world=sub(last.point,first.point), d=norm(world);
        if(d<minTravelM) return skip('world-motion-too-small');
        const x=project(s.view,first.point), y=project(s.view,last.point);
        if(!x||!y) return skip('screen-point-outside');
        const screen=sub(y,x);screen[0]*=s.view.aspect;
        if(norm(screen)<minScreenTravel) return skip('screen-motion-too-small');
        return [{...t,support,world,screen,uv:prior?y:x,dt:[dtMin,dtMax],speed:[1000*d/dtMax,1000*d/dtMin]}];
      });
    }
    const out=sides(a,true), into=sides(b,false);
    function describe(s) {
      const issues={};
      for(const row of s) if(row.issue) issues[row.issue]=(issues[row.issue]??0)+1;
      return {eligible:s.length,measured:s.filter(t=>!t.issue).length,issues};
    }
    // Bracketed secant speeds, not an interpolation or the speed at a
    // rendered frame. Disjoint/inside ratio intervals differ from overlap.
    const all=[], counts=Object.fromEntries(orderedReasons.map(k=>[k,0])), first={};
    let compared=0, contradictions=0;
    for(const o of out) for(const n of into) {
      if(o.issue||n.issue) continue;
      compared++;
      const ia=o.sample.index, ib=n.sample.index, failures=[];
      let maxPos=0,maxRot=0,worstPos=0,worstRot=0;
      for(let j=0;j<roles.length;j++) {
        const p=o.sample.poses[j],q=n.sample.poses[j], dp=norm(sub(p.pos,q.pos)), dr=rotated(p.basis,q.basis);
        if(dp>maxPos){maxPos=dp;worstPos=j;}
        if(dr>maxRot){maxRot=dr;worstRot=j;}
      }
      const dp=norm(sub(o.sample.point,n.sample.point)), dw=angle(o.world,n.world), ds=angle(o.screen,n.screen);
      const screenJump=norm(sub(o.uv,n.uv));
      const ratio=[n.speed[0]/o.speed[1],n.speed[1]/o.speed[0]];
      if(maxPos>positionM) failures.push('role-position');
      if(maxRot>rotationDeg) failures.push('role-rotation');
      if(pointSource==='landmark'&&dp>landmarkM) failures.push('landmark-position');
      if(dw>worldAngleDeg) failures.push('world-direction');
      if(ds>screenAngleDeg) failures.push('screen-direction');
      if(ratio[1]<1/speedFactor||ratio[0]>speedFactor) failures.push('speed-ratio');
      if(screenJumpMax!==undefined&&screenJump>screenJumpMax) failures.push('screen-jump');
      if(failures.length) contradictions++;
      else if(ratio[0]<1/speedFactor||ratio[1]>speedFactor) failures.push('speed-uncertain');
      const metrics={maxPositionM:r(maxPos),positionRoleIndex:worstPos,maxRotationDeg:r(maxRot),rotationRoleIndex:worstRot,
        ...(pointSource==='landmark'?{landmarkErrorM:r(dp)}:{}),worldAngleDeg:r(dw),screenAngleDeg:r(ds),screenJump:r(screenJump),
        incomingOutgoingSpeed:round(ratio)};
      for(const k of failures) {
        counts[k]++;
        if(!first[k]) first[k]={
          outgoing:ia,incoming:ib,
          metric: k==='role-position'?metrics.maxPositionM:k==='role-rotation'?metrics.maxRotationDeg:
            k==='landmark-position'?metrics.landmarkErrorM:k==='world-direction'?metrics.worldAngleDeg:
            k==='screen-direction'?metrics.screenAngleDeg:k==='screen-jump'?metrics.screenJump:metrics.incomingOutgoingSpeed,
        };
      }
      if(failures.length) continue;
      const score=maxPos/positionM+maxRot/rotationDeg+dw/worldAngleDeg+ds/screenAngleDeg+
        Math.max(Math.abs(Math.log(ratio[0])),Math.abs(Math.log(ratio[1])))+
        (pointSource==='landmark'?dp/landmarkM:0)+(screenJumpMax===undefined?0:screenJump/screenJumpMax);
      const edit=t=>({index:t.sample.index,timeMs:[t.sample.start,t.sample.end],supportIndex:t.support.index,
        motionSpanMs:round(t.dt),speedMps:round(t.speed)});
      all.push({score,outgoing:edit(o),incoming:edit(n),metrics});
    }
    all.sort((p,q)=>p.score-q.score||p.outgoing.index-q.outgoing.index||p.incoming.index-q.incoming.index);
    const possible=out.length*into.length, allContradicted=possible>0&&contradictions===possible;
    return {
      state:all.length?'candidates':allContradicted?'contradicted':'inconclusive',
      source:'provided',executed:false,pointSource,
      evidence:{outgoing:describe(out),incoming:describe(into),clockAlignment:'separate-original-timebases'},
      comparisons:{possible,compared,contradictions,supported:all.length,counts,first},
      candidates:all.slice(0,limit).map(t=>({...t,score:r(t.score)})),
      semanticVerdict:null,manualVerdict:null,runtimeTrusted:false,
    };
  }
  return {globals:{actionMatch:{suggest}}};
}
