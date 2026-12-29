// Author a native match-on-action from independently supplied planar mark tracks.
// The CLI can prove those supplied points from decoded local pixels; the MCP
// solver does not open files and does not infer marker identity or physical 3D.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {witnessedPlanarCoordinates} from './planar_insert.mjs';

const ex='const a=["nw","ne","se","sw"], checks={x:[.27,.31],y:[.71,.76]}; const samples=(offset,phase)=>Array.from({length:20},(_,frame)=>({frame,points:{nw:[15+offset,14],ne:[135+offset,14],se:[135+offset,86],sw:[15+offset,86],x:[47.4+offset,36.32],y:[100.2+offset,68.72],body:[60+offset+(frame-phase)*2,49],tip:[74+offset+(frame-phase)*2,49]}}));const make=(offset,phase,trim)=>({size:[160,100],rate:[24,1],trim,window:[phase,phase],anchorFrame:0,frames:samples(offset,phase)}); const m=plateMatch.plan({name:"Rehearsed delivery",planeM:[4,2],corners:a,checks,moving:{pivot:"body",tip:"tip",extentM:[.4,.55]},outputRate:[24,1],outgoing:make(0,8,0),incoming:make(5,11,20)});return m;';
export const api=[{name:'plateMatch.plan',
  sig:'plateMatch.plan({name,planeM,corners,checks,moving,outputRate,outgoing,incoming,gates?})',
  returns:'{state:"matched"|"blocked"|"ambiguous",reason?,source,takes,candidates,selected,edit?,visualConfirmed:null}',
  required:['state','source','takes','selected','visualConfirmed'],
  tags:['match on action','independent plates','supplied native marker tracks','rehearsal plane','editorial native trim','withheld controls'],
  summary:'Offline. Match motion across two independent fixed-view shots from explicitly supplied planar marks, witnessed geometry, native source rates and authorized trim windows. Do not invent 3D or synchronization. Use tools/post/match-action-plates.mjs to measure markers in actual local clips and emit decoded proof and native OTIO trim.',
  example:ex
}];

const LIMITFRAMES=96,MICRO=1e6,R=Math.PI/180,
  finite=(v,a,b)=>Number.isFinite(v)&&a<=v&&v<=b,int=(v,a,b)=>Number.isInteger(v)&&finite(v,a,b),
  id=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,20}$/i.test(v)&&!(v in Object.prototype)&&v!=='then',
  vector=(v,l,a,b)=>Array.isArray(v)&&v.length===l&&v.every(i=>finite(i,a,b)),
  micro=v=>Math.round(v*MICRO)||0,diff=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,b)=>a.map(v=>v*b),
  norm=v=>Math.hypot(...v),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),distance=(a,b)=>norm(diff(a,b)),
  ratio=(a,b)=>Math.max(a/b,b/a),angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b)/(norm(a)*norm(b)))))/R,
  digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const flags={source:'supplied-planar-marker-tracks',executed:false,visualConfirmed:null,mediaVerified:null,identityVerified:null,
  limits:'Finite samples of caller-identified coplanar marks, not 3D camera recovery, global synchronization, unseen frames, scene meaning, game, or editorial approval.'};

function copyInput(input,need){
  let limit=13500;
  function read(v,depth){
    need(--limit>=0&&depth<=10,'bounded acyclic own data required');
    if(v===null||typeof v==='number'||typeof v==='boolean'||typeof v==='string')return v;
    need(v!==null&&typeof v==='object'&&!isProxy(v),'plain records or dense arrays required');
    const arr=Array.isArray(v),proto=Object.getPrototypeOf(v),keys=Reflect.ownKeys(v);
    need(arr||proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null,'plain records required');
    if(arr)need(keys.pop()==='length'&&keys.length===v.length&&keys.length<=LIMITFRAMES,'bounded dense arrays required');
    const e=keys.map((k,i)=>{
      need(typeof k==='string'&&k.length<=32&&(!arr||k===String(i)),'unexpected property');
      const d=Object.getOwnPropertyDescriptor(v,k);need(Object.hasOwn(d,'value'),'no accessors in plate evidence');
      return [k,read(d.value,depth+1)];
    });
    return arr?e.map(x=>x[1]):Object.fromEntries(e);
  }
  return read(input,0);
}

export function plateMatchPlan(raw,GtaError=Error){
  const need=(v,why)=>{if(!v)throw new GtaError('plateMatch: '+why);};
  function fields(x,keys,label){
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys===null||keys.includes(k)),
      'invalid '+label+' fields');return x;
  }
  const input=fields(copyInput(raw,need),['name','planeM','corners','checks','moving','outputRate','outgoing','incoming','gates'],'plan'),
    {name,planeM,corners,outputRate}=input;
  need(typeof name==='string'&&name.length>=1&&name.length<=72&&name===name.trim()&&!/[\u0000-\u001f\u007f]/.test(name)&&
    vector(planeM,2,.15,100)&&Array.isArray(corners)&&corners.length===4&&corners.every(id)&&new Set(corners).size===4,
    'name the edit, plane size and ordered NW/NE/SE/SW controls');
  const C=Object.entries(fields(input.checks,null,'withheld control')),
    A=fields(input.moving,['pivot','tip','extentM'],'moving mark');
  need(int(C.length,2,4)&&C.every(([key,uv])=>id(key)&&vector(uv,2,.02,.98))&&
    new Set(C.map(([,uv])=>uv.join(','))).size===C.length&&C.some(([n,u])=>{
      const [x,y]=C[0][1];return Math.hypot(u[0]-x,u[1]-y)>=.12;
    }),'need 2..4 distributed withheld interior controls');
  const keys=[...corners,...C.map(([k])=>k),A.pivot,A.tip];
  need(keys.every(id)&&new Set(keys.map(k=>k.toLowerCase())).size===keys.length&&
    vector(A.extentM,2,.005,Math.max(...planeM))&&A.extentM[0]<A.extentM[1],
    'fixed, withheld and both moving marks must be distinct; give a rigid span interval');
  const g=fields(input.gates??{},['holdoutPx','driftPx','spanFrames','positionM','tipM','headingDeg','worldAngleDeg','screenAngleDeg',
    'minSpeedMps','minImageTravel','speedFactor','ambiguityGap','limit'],'gates'),
    G={holdoutPx:g.holdoutPx??1.4,driftPx:g.driftPx??.8,spanFrames:g.spanFrames??2,positionM:g.positionM??.1,tipM:g.tipM??.13,
      headingDeg:g.headingDeg??18,worldAngleDeg:g.worldAngleDeg??35,screenAngleDeg:g.screenAngleDeg??40,
      minSpeedMps:g.minSpeedMps??.15,minImageTravel:g.minImageTravel??.006,speedFactor:g.speedFactor??1.75,
      ambiguityGap:g.ambiguityGap??.06,limit:g.limit??6};
  need(finite(G.holdoutPx,.15,5)&&finite(G.driftPx,.1,3)&&int(G.spanFrames,1,6)&&finite(G.positionM,.005,2)&&
    finite(G.tipM,.005,2)&&finite(G.headingDeg,1,150)&&finite(G.worldAngleDeg,1,120)&&finite(G.screenAngleDeg,1,140)&&
    finite(G.minSpeedMps,.01,10)&&finite(G.minImageTravel,.0005,.8)&&finite(G.speedFactor,1,6)&&
    finite(G.ambiguityGap,0,.4)&&int(G.limit,1,8),'invalid match thresholds');
  const rational=(r,label)=>{
    need(vector(r,2,1,100000)&&r.every(Number.isInteger)&&finite(r[0]/r[1],10,120),label+' needs a bounded positive rational frame rate');
    return {n:r[0],d:r[1],fps:r[0]/r[1]};
  };
  const outRate=rational(outputRate,'output');
  function take(raw,label,isOut){
    const t=fields(raw,['size','rate','trim','window','anchorFrame','frames'],label),rate=rational(t.rate,label),
      {size,trim,window,anchorFrame,frames}=t;
    need(vector(size,2,32,480)&&size.every(Number.isInteger)&&size[0]*size[1]<=76800&&Array.isArray(frames)&&
      int(frames.length,6,LIMITFRAMES)&&vector(window,2,0,frames.length-1)&&window.every(Number.isInteger)&&window[0]<=window[1]&&
      window[1]-window[0]<=20&&int(anchorFrame,0,frames.length-1)&&int(trim,0,frames.length)&&
      (isOut?trim<window[0]:trim>window[1]),label+' needs a bounded native clip, calibration frame, kept trim and cut window');
    const Q=frames.map((s,i)=>{
      const a=fields(s,['frame','points'],label+' frame');
      need(a.frame===i,label+' samples must cover every native index in order');
      const points=fields(a.points,keys,label+' marker measurements');
      need(Object.values(points).every(v=>v===null||vector(v,2,0,Math.max(...size))&&v.every((x,j)=>x<=size[j])),
        label+' invalid measured centroid');
      return points;
    });
    const ctrl=keys.slice(0,-2),base=Q[anchorFrame];
    const state={size,rate,trim,window,anchorFrame,count:Q.length,points:Q,label};
    if(ctrl.some(k=>!base[k]))return {...state,fit:{state:'blocked',reason:'missing-anchor-controls',missing:ctrl.filter(k=>!base[k])}};
    const F=witnessedPlanarCoordinates({frame:size,texture:[16,16],corners:corners.map(k=>base[k]),
      witnesses:C.map(([id,uv])=>({id,uv,pixel:base[id]})),tolerancePx:G.holdoutPx},GtaError);
    if(F.state!=='fitted')return {...state,fit:{state:F.state,reason:F.reason,witnesses:F.witnesses}};
    const states=Q.map((o,i)=>{
      const d=ctrl.map(k=>o[k]?distance(base[k],o[k]):Infinity),j=d.reduce((m,x,k)=>x>d[m]?k:m,0),worst=d[j];
      if(worst>G.driftPx+1e-8)return {reason:'control-drift-or-missing',frame:i,control:ctrl[j],
        displacementMicroPx:Number.isFinite(worst)?micro(worst):null};
      const uv=[A.pivot,A.tip].map(k=>o[k]?F.unproject(o[k]):null);
      if(uv.some(v=>!v||!v.every(n=>finite(n,.01,.99))))return {reason:'missing-or-outside-plane-mark',frame:i};
      const [body,tip]=uv.map(k=>k.map((n,j)=>n*planeM[j])),heading=diff(tip,body),extent=norm(heading);
      if(!finite(extent,A.extentM[0],A.extentM[1]))return {reason:'moving-span-mismatch',frame:i,extentUm:micro(extent)};
      return {body,tip,heading,pixels:o[A.pivot],worst,frame:i};
    });
    const fit={state:'fitted',witnesses:F.witnesses,minPivot:F.minPivot,
      key:digest({size,anchorFrame,corners:corners.map(k=>base[k]),checks:C.map(([k,uv])=>[k,uv,base[k]])})};
    return {...state,fit,states};
  }
  const a=take(input.outgoing,'outgoing',true),b=take(input.incoming,'incoming',false),all=[a,b];
  const info=(t,out)=>({size:t.size,rate:[t.rate.n,t.rate.d],frames:t.count,
    fixedTrim:out?{startInclusive:t.trim}:{endExclusive:t.trim},window:t.window,anchorFrame:t.anchorFrame,fit:t.fit,
    unsupportedControls:t.states?.filter(k=>k.reason==='control-drift-or-missing').length??null,
    untrustedMovingMarks:t.states?.filter(k=>k.reason&&k.reason!=='control-drift-or-missing').length??null});
  const base={...flags,name,outputRate,takes:{outgoing:info(a,true),incoming:info(b,false)},gates:G};
  if(all.some(k=>k.fit.state!=='fitted'))return {...base,state:'blocked',reason:'plate-calibration-withheld',selected:null,candidates:[]};
  const witness=(source,code,fields={})=>({source:source.label,reason:code,...fields});
  const timelineFrames=(d,source)=>{
    const N=BigInt(d)*BigInt(outRate.n)*BigInt(source.rate.d),D=BigInt(outRate.d)*BigInt(source.rate.n);
    return N%D===0n?Number(N/D):null;
  };
  const outgoingDisplay=(len,begin,t)=>begin+Number(BigInt(len-1)*BigInt(t.rate.n)*BigInt(outRate.d)/
    (BigInt(t.rate.d)*BigInt(outRate.n)));
  const rejected=new Map();
  function note(f){if(!rejected.has(f.reason))rejected.set(f.reason,{count:0,witness:f});rejected.get(f.reason).count++;}
  function candidate(t,f,isA){
    const s=G.spanFrames,lo=f-s,hi=f+s,r=t.states;
    if(lo<0||hi>=r.length)return {invalid:witness(t,'unsupported-native-bracket',{frame:f,need:[lo,hi]})};
    const length=isA?f-t.trim:t.trim-f,units=timelineFrames(length,t);
    if(!units)return {invalid:witness(t,'trim-not-on-output-grid',{frame:f,sourceFrames:length})};
    const keep=isA?[t.trim,f]:[f,t.trim],first=Math.min(keep[0],lo),last=Math.max(keep[1]-1,hi);
    for(let i=first;i<=last;i++)if(r[i].reason&&(r[i].reason==='control-drift-or-missing'||i>=lo&&i<=hi))
      return {invalid:{...witness(t,r[i].reason),...r[i],candidate:f}};
    const p=r[f],L=r[lo],H=r[hi],world=[diff(p.body,L.body),diff(H.body,p.body)],
      pix=[diff(p.pixels,L.pixels),diff(H.pixels,p.pixels)].map(k=>scale(k,1/t.size[1])),
      speed=world.map(k=>norm(k)*t.rate.fps/s),imageTravel=pix.map(norm);
    if(speed.some(v=>v<G.minSpeedMps))return {invalid:witness(t,'world-dwell',{frame:f,speedUmPerSec:speed.map(micro)})};
    if(imageTravel.some(v=>v<G.minImageTravel))return {invalid:witness(t,'image-dwell',{frame:f,travelPictureHeightUm:imageTravel.map(micro)})};
    for(const [side,begin,end,ix] of [['before',lo,f,0],['after',f,hi,1]]){
      const U=scale(world[ix],1/norm(world[ix])),V=scale(pix[ix],1/norm(pix[ix]));
      for(let j=begin+1;j<=end;j++){
        const w=dot(diff(r[j].body,r[j-1].body),U),v=dot(scale(diff(r[j].pixels,r[j-1].pixels),1/t.size[1]),V);
        if(w<-.012||v<-.009)return {invalid:witness(t,'native-motion-reversal',{frame:f,side,at:j,worldStepUm:micro(w),
          imageStepPictureHeightUm:micro(v)})};
      }
    }
    const display=isA?outgoingDisplay(units,t.trim,t):f;
    if(display<keep[0]||display>=keep[1])return {invalid:witness(t,'output-display-outside-trim',{frame:f,display})};
    return {f,keep,units,p,world,pix,speed,display,fixedControlRange:[first,last+1],displayBody:r[display].body,displayPixel:r[display].pixels};
  }
  function options(t,isA){
    const out=[];
    for(let j=t.window[0];j<=t.window[1];j++){
      const v=candidate(t,j,isA);
      if(v.invalid)note(v.invalid);else out.push(v);
    }
    return out;
  }
  const A0=options(a,true),B0=options(b,false),passed=[];
  let closest=null;
  for(const x of A0)for(const y of B0){
    const pos=distance(x.p.body,y.p.body),tip=distance(x.p.tip,y.p.tip),rot=angle(x.p.heading,y.p.heading),
      worldAngle=Math.max(...x.world.map((v,j)=>angle(v,y.world[j]))),screenAngle=Math.max(...x.pix.map((v,j)=>angle(v,y.pix[j]))),
      speedRatio=Math.max(...x.speed.map((v,j)=>ratio(v,y.speed[j]))),
      fromLast=diff(y.p.body,x.displayBody),unfold=dot(fromLast,scale(x.world[0],1/norm(x.world[0]))),
      m={positionUm:micro(pos),tipUm:micro(tip),headingMicroDeg:micro(rot),worldAngleMicroDeg:micro(worldAngle),
        screenAngleMicroDeg:micro(screenAngle),speedRatioMicro:micro(speedRatio),shownWorldAdvanceUm:micro(unfold)};
    const facts={outgoingBoundary:x.f,incomingBoundary:y.f,outgoingDisplay:x.display,incomingDisplay:y.display,
      outgoingTrim:x.keep,incomingTrim:y.keep,verifiedControlRanges:{outgoing:x.fixedControlRange,incoming:y.fixedControlRange},
      outputCutFrame:x.units,outputFrames:x.units+y.units,
      outgoingWorldPivotUm:x.p.body.map(micro),incomingWorldPivotUm:y.p.body.map(micro),
      outgoingDisplayedCentroidMilliPx:x.displayPixel.map(z=>Math.round(z*1000)),
      incomingDisplayedCentroidMilliPx:y.displayPixel.map(z=>Math.round(z*1000)),metrics:m};
    const errors=[];
    if(pos>G.positionM)errors.push('phase-position');
    if(tip>G.tipM)errors.push('phase-tip');
    if(rot>G.headingDeg)errors.push('phase-heading');
    if(worldAngle>G.worldAngleDeg)errors.push('world-direction');
    if(screenAngle>G.screenAngleDeg)errors.push('screen-direction');
    if(speedRatio>G.speedFactor)errors.push('speed-mismatch');
    if(unfold<-.013)errors.push('shown-outgoing-to-incoming-backstep');
    const score=(pos/G.positionM+tip/G.tipM+rot/G.headingDeg+worldAngle/G.worldAngleDeg+
      screenAngle/G.screenAngleDeg+Math.max(0,speedRatio-1)/Math.max(.05,G.speedFactor-1))/6;
    if(errors.length){
      for(const why of errors)note({source:'pair',reason:why,outgoingBoundary:x.f,incomingBoundary:y.f,metrics:m});
      if(!closest||score<closest.score)closest={facts,score,errors};
    }else passed.push({...facts,scoreMicro:micro(score)});
  }
  passed.sort((x,y)=>x.scoreMicro-y.scoreMicro||x.outgoingBoundary-y.outgoingBoundary||x.incomingBoundary-y.incomingBoundary);
  const best=passed[0],candidates=passed.slice(0,G.limit),countReport={evaluatedPairs:A0.length*B0.length,qualifiedPairs:passed.length,
    rejections:Object.fromEntries(rejected),nearestRejected:closest?{...closest.facts,errors:closest.errors}:null};
  if(!best)return {...base,...countReport,state:'blocked',reason:'no-qualified-cut-pair',selected:null,candidates};
  const competitor=passed.find(k=>Math.abs(k.outgoingBoundary-best.outgoingBoundary)>2||Math.abs(k.incomingBoundary-best.incomingBoundary)>2);
  if(competitor&&competitor.scoreMicro-best.scoreMicro<=micro(G.ambiguityGap))
    return {...base,...countReport,state:'ambiguous',reason:'distinct-action-phases-can-match',selected:null,candidates,competing:competitor};
  const edit={fps:outRate.fps,sources:{outgoing:{fps:a.rate.fps,frames:a.count},incoming:{fps:b.rate.fps,frames:b.count}},
    segments:[{id:'outgoing',source:'outgoing',outputFrames:best.outputCutFrame,pins:[{at:0,frame:best.outgoingTrim[0]},
      {at:best.outputCutFrame,frame:best.outgoingTrim[1]}]},
    {id:'incoming',source:'incoming',join:'cut',outputFrames:best.outputFrames-best.outputCutFrame,
      pins:[{at:0,frame:best.incomingTrim[0]},{at:best.outputFrames-best.outputCutFrame,frame:best.incomingTrim[1]}]}],
    beats:[{id:'matched_action',segment:'incoming',atFrame:best.outputCutFrame,sourceFrame:best.incomingBoundary}]};
  return {...base,...countReport,state:'matched',selected:best,candidates,edit,matchKey:digest({input,selected:best,edit})};
}

export const install=({GtaError})=>({globals:{plateMatch:{plan:s=>plateMatchPlan(s,GtaError)}}});
