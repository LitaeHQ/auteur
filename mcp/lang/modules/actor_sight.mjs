// Actor-to-partner sightline audit. No camera, world mutation or inferred perception.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['actor attention','scene blocking','partner sightline','opaque scenery','story continuity','offline rehearsal'];
const example='const p=actorSight.audit(stagedEnsemble,{observer:"guide",partner:"guest",eyes:{lead:{joint:"aim"}},targets:{face:{joint:"aim"}},blockers:opaqueBackdrop,phases:[{id:"reveal",state:"clear",fromFrame:24,endFrame:26,linear:true}]}); ';
export const api=[
  {name:'actorSight.audit',tags,sig:'actorSight.audit(originalStagedEnsemble,{observer,partner,eyes,targets,blockers,phases?,minVisible=1,maxFacingDeg=45,range?})',
    required:['state','reason','executed'],returns:'{state,reason,observer,partner,phases,framesChecked,segmentsChecked,evidenceSha256,sha256,executed:false}',
    summary:'Offline. Audit a partner reveal, concealment and reacquisition through explicitly modeled opaque scenery using accepted EnsembleCue joint reads. Facing and clear geometry are separately witnessed. See docs/actor-sight.md.',
    example:example+'return p;'},
  {name:'actorSight.frame',tags,sig:'actorSight.frame(originalAudit,frame)',
    required:['state','geometric','executed'],returns:'{state,frame,geometric,attention,actorFrames,landmarks,rays,frameSha256,executed:false}',
    summary:'Offline. Inspect what each authored eye-to-target segment meets, including blocker ID, entry ratio and direction independently of whether a story phase passed.',
    example:example+'return actorSight.frame(p,24);'},
  {name:'actorSight.segment',tags,sig:'actorSight.segment(originalAudit,{fromFrame,offset=0,limit=6})',
    required:['state','geometric','executed'],returns:'{state,fromFrame,endFrame,geometric,firstByState,parts,nextOffset,segmentSha256,executed:false}',
    summary:'Offline. Inspect the analytic partition of a linear proxy frame chord, including narrow interior occlusions or point tangencies. Not actual articulated motion, human attention, camera pixels or gameplay.',
    example:example+'return actorSight.segment(p,{fromFrame:24,limit:6});'},
  {name:'actorSight.handoff',tags,sig:'actorSight.handoff(originalAudit)',
    required:['state','executed'],returns:'{state,ensembleSha256,sightAuditSha256,coverage,phases,executed:false}',
    summary:'Offline. Export authored sightline phases and scope only after every requested phase passes, with digest-bound EnsembleCue source evidence.',
    example:example+'if(p.state!=="audited")return p; return actorSight.handoff(p);'}
];
const R=Math.PI/180,edge=1e-9,zero=1e-12,border=2e-10;
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h,unique=x=>[...new Set(x)],keys=x=>Object.keys(x).sort();
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=x=>Math.hypot(...x);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u),unit=x=>mul(x,1/norm(x));
const number=x=>Math.round(x*1e12)/1e12||0;
const scope=()=>({source:'supplied-offline-actor-sight',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,
  attentionObserved:null,betweenFrames:'linear proxy chords only, not inferred articulated motion'});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
function local(p,c,yaw) {
  const [x,y,z]=sub(p,c),a=yaw*R,C=Math.cos(a),S=Math.sin(a);
  return [x*C+y*S,-x*S+y*C,z];
}
function slab(e,t,min,max){
  const d=sub(t,e);
  let u=0,v=1;
  for(let i=0;i<3;i++){
    if(Math.abs(d[i])<zero){if(e[i]<min[i]-border||e[i]>max[i]+border)return null;continue;}
    const a=(min[i]-e[i])/d[i],b=(max[i]-e[i])/d[i];
    u=Math.max(u,Math.min(a,b));v=Math.min(v,Math.max(a,b));
    if(u>v+border)return null;
  }
  return {enter:Math.max(0,Math.min(1,u)),exit:Math.max(0,Math.min(1,v))};
}
function root(a,b,c,emit){
  const scale=Math.max(Math.abs(a),Math.abs(b),Math.abs(c),1);
  if(Math.abs(a)<=zero*scale){if(Math.abs(b)>zero*scale)emit(-c/b);return;}
  const D=b*b-4*a*c,eps=32*Number.EPSILON*(b*b+Math.abs(4*a*c));
  if(D < -eps)return;
  if(D<=eps){emit(-b/(2*a));return;}
  const q=-.5*(b+Math.sign(b||1)*Math.sqrt(D));
  emit(q/a);if(Math.abs(q)>zero*scale)emit(c/q);
}
function sortedTimes(values){
  return values.sort((a,b)=>a-b).filter((x,i,a)=>i===0||x-a[i-1]>zero);
}
function cells(times,judge){
  const out=[];
  const append=(l,r,value,closedLo,closedHi)=>{
    const prev=out.at(-1);
    if(prev&&prev.value===value&&Math.abs(prev.through-l)<=zero&&(prev.closedHi||closedLo)){
      prev.through=r;prev.closedHi=closedHi;return;
    }
    out.push({from:l,through:r,closedLo,closedHi,value});
  };
  for(let i=0;i<times.length;i++){
    const t=times[i];append(t,t,judge(t),true,true);
    if(i+1<times.length)append(t,times[i+1],judge((t+times[i+1])/2),false,false);
  }
  return out;
}
const isIn=(x,p)=>(x>p.from||x===p.from&&p.closedLo)&&(x<p.through||x===p.through&&p.closedHi);
// Origin boxes with fixed axes. Eye and target each move linearly in the
// moving box's local coordinates. A slab's order changes only at these
// roots (or when its denominator turns zero).
export function sightBoxChord(e0,t0,e1,t1,rawMin,rawMax){
  const min=rawMin.map(v=>v-edge),max=rawMax.map(v=>v+edge);
  const d0=sub(t0,e0),de=sub(e1,e0),dd=sub(sub(t1,e1),d0),times=[0,1],faces=[];
  const emit=u=>{if(Number.isFinite(u)&&u>zero&&u<1-zero)times.push(u);};
  for(let i=0;i<3;i++){
    root(0,dd[i],d0[i],emit);
    for(const x of [min[i],max[i]]){
      const N=x-e0[i],n=-de[i],D=d0[i],d=dd[i];
      root(0,n,N,emit);root(0,n-d,N-D,emit);
      faces.push({N,n,D,d});
    }
  }
  for(const [i,p] of faces.entries())for(const q of faces.slice(i+1)){
    root(p.n*q.d-q.n*p.d,p.N*q.d+p.n*q.D-q.N*p.d-q.n*p.D,p.N*q.D-q.N*p.D,emit);
  }
  return cells(sortedTimes(times),u=>Boolean(slab(mix(e0,e1,u),mix(t0,t1,u),min,max))).filter(c=>c.value);
}
function center(b,f){
  if(b.center)return b.center;
  const i=b.track.findIndex(row=>row[0]>=f);
  if(b.track[i][0]===f)return b.track[i][1];
  const [tb,B]=b.track[i],[ta,A]=b.track[i-1];return mix(A,B,(f-ta)/(tb-ta));
}
function atPose(row,spec,heading){
  if(row.phase!=='active')return null;
  const x=row.joints[spec.joint];
  return {position:add(x.position,turn(x.quatXYZW,spec.offset)),...(heading?{direction:turn(x.quatXYZW,spec.forward)}:{})};
}
function geometry(m,rays){
  const marks=m.targetIDs.map(id=>{
    const row=rays.filter(x=>x.target===id);
    return {id,status:row.some(x=>x.geometric==='clear')?'clear':row.some(x=>x.geometric==='unknown')?'unknown':'blocked',
      facing:row.some(x=>x.geometric==='clear'&&x.facing===true)};
  });
  const n=marks.filter(x=>x.status==='clear').length,u=marks.filter(x=>x.status==='unknown').length,k=marks.filter(x=>x.facing).length;
  return {geometric:n>=m.minVisible?'clear':n+u<m.minVisible?'blocked':'unknown',marks,clearLandmarks:n,unknownLandmarks:u,
    attention:n>=m.minVisible?k>=m.minVisible?'available':'averted':n+u<m.minVisible?'hidden':'unknown'};
}
function combined(f,a,b,m){
  const eyes=m.eyeIDs.map(k=>[k,atPose(a,m.eyes[k],true)]),targets=m.targetIDs.map(k=>[k,atPose(b,m.targets[k],false)]);
  const rays=eyes.flatMap(([eye,e])=>targets.map(([target,t])=>{
    const ray={eye,target,from:e?.position??null,to:t?.position??null,angleDeg:null,facing:null,blockers:[],geometric:'unknown',reason:'actor-absent'};
    if(!e||!t)return ray;
    const d=sub(t.position,e.position),D=norm(d);
    if(D<edge)return {...ray,reason:'coincident-points'};
    const ang=Math.atan2(norm(cross(e.direction,d)),dot(e.direction,d))/R;
    for(const k of m.blockIDs){
      const box=m.blockers[k],c=center(box,f),p=local(e.position,c,box.yawDeg),q=local(t.position,c,box.yawDeg);
      const touch=slab(p,q,box.min.map(v=>v-edge),box.max.map(v=>v+edge));
      if(touch)ray.blockers.push({id:k,entry:number(touch.enter),exit:number(touch.exit)});
    }
    ray.blockers.sort((p,q)=>p.entry-q.entry||(p.id<q.id?-1:p.id>q.id?1:0));
    return {...ray,angleDeg:number(ang),facing:ang<=m.maxFacingDeg+edge,geometric:ray.blockers.length?'blocked':'clear',
      reason:ray.blockers.length?'opaque-geometry':'clear-authored-ray'};
  }));
  return {...geometry(m,rays),rays};
}
function trace(m,A,B,f){
  if(A.rays.some(x=>!x.from||!x.to)||B.rays.some(x=>!x.from||!x.to)){
    const firstByState={};
    const parts=cells([0,1],u=>{
      const sample=u===0?A:u===1?B:null,g=sample?.geometric??'unknown';
      firstByState[g]??={fraction:u,blockers:unique((sample?.rays??[]).flatMap(r=>r.blockers.map(b=>b.id))).sort(),
        reason:g==='unknown'?'actor-not-present-throughout-model-chord':null};
      return g;
    }).map(({value,...p})=>({...p,state:value}));
    return {geometric:parts.length===1?parts[0].state:'mixed',firstByState,parts};
  }
  const times=[0,1],details=A.rays.map((a,i)=>{
    const b=B.rays[i],boxes={};
    const d0=sub(a.to,a.from),d1=sub(b.to,b.from),delta=sub(d1,d0),len2=dot(delta,delta);
    if(len2>0){
      const closest=-dot(d0,delta)/len2;
      const near=norm(mix(d0,d1,closest));
      if(near<=edge){
        const n=Math.sqrt(Math.max(0,edge*edge-near*near)/len2);
        for(const t of [closest-n,closest,closest+n])if(t>zero&&t<1-zero)times.push(t);
      }
    }
    for(const k of m.blockIDs){
      const c=m.blockers[k],p=center(c,f),q=center(c,f+1),
        e0=local(a.from,p,c.yawDeg),t0=local(a.to,p,c.yawDeg),e1=local(b.from,q,c.yawDeg),t1=local(b.to,q,c.yawDeg);
      boxes[k]=sightBoxChord(e0,t0,e1,t1,c.min,c.max);
      for(const row of boxes[k])times.push(row.from,row.through);
    }
    return {eye:a.eye,target:a.target,boxes,d0,d1};
  });
  const firstByState={};
  function witness(u){
    const hits=[];
    const rays=details.map(x=>{
      if(norm(mix(x.d0,x.d1,u))<=edge)return {target:x.target,geometric:'unknown'};
      const block=m.blockIDs.filter(k=>x.boxes[k].some(range=>isIn(u,range)));
      if(block.length)hits.push(...block);
      return {target:x.target,geometric:block.length?'blocked':'clear'};
    });
    const g=geometry(m,rays).geometric;
    firstByState[g]??={fraction:number(u),blockers:unique(hits).sort(),reason:g==='unknown'?'degenerate-authored-rays':null};
    return g;
  }
  const parts=cells(sortedTimes(times),witness).map(({value,from,through,closedLo,closedHi})=>
    ({state:value,from:number(from),through:number(through),closedLo,closedHi}));
  const kinds=unique(parts.map(p=>p.state));
  return {geometric:kinds.length===1?kinds[0]:'mixed',firstByState,parts};
}
export function install({globals,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('actorSight: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:30000},d=0){
    need(--b.left>=0&&d<=12,'input too large');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'){need(Number.isFinite(v),'nonfinite authored number');return v;}
    if(typeof v==='string'&&v.length<=2048)return v;
    need(typeof v==='object'&&!isProxy(v),'input must be inert data');
    need(!Object.getOwnPropertySymbols(v).length,'symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      need(v.length<=256&&Object.keys(desc).length===v.length+1,'expected dense bounded array');
      return Array.from({length:v.length},(_,i)=>{need(desc[i]&&'value' in desc[i],'invalid array cell');return clone(desc[i].value,b,d+1);});
    }
    const p=Object.getPrototypeOf(v);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain input');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){need(id(k)&&'value' in q,'invalid field '+k);out[k]=clone(q.value,b,d+1);}
    return out;
  }
  function fields(x,ks,label){need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function vec(v,lo,hi,label){need(Array.isArray(v)&&v.length===3&&v.every(q=>within(q,lo,hi)),'invalid '+label);return v;}
  function named(x,lo,hi,label){
    need(obj(x)&&within(keys(x).length,lo,hi)&&unique(keys(x).map(k=>k.toLowerCase())).length===keys(x).length,'invalid '+label);return keys(x);
  }
  function parse(raw,h){
    const q=clone(raw),c=h.clock,roles=h.clipMap.map(x=>x.id);
    fields(q,['observer','partner','eyes','targets','blockers','phases','minVisible','maxFacingDeg','range'],'audit');
    need(roles.includes(q.observer)&&roles.includes(q.partner)&&q.observer!==q.partner,'choose distinct staged ensemble roles');
    const eyeIDs=named(q.eyes,1,2,'named actor eyes'),targetIDs=named(q.targets,1,4,'named partner landmarks'),
      blockIDs=named(q.blockers??{},0,12,'opaque box series');
    const span=q.range??[c.firstFrame,c.endFrame];
    need(Array.isArray(span)&&span.length===2,'range must be an exact half-open frame pair');
    const first=int(span[0],c.firstFrame,c.endFrame-1,'range start'),end=int(span[1],first+1,c.endFrame,'range end');
    need(blockIDs.length*eyeIDs.length*targetIDs.length*(end-first)<=5000,'ray by box by frame work budget exceeded');
    const points=(d,ids,heading)=>Object.fromEntries(ids.map(k=>{
      const r=d[k];fields(r,heading?['joint','offset','forward']:['joint','offset'],'landmark '+k);
      need(id(r.joint),'landmark names an independently witnessed actor joint');
      const p={joint:r.joint,offset:vec(r.offset??[0,0,0],-2,2,'local landmark offset')};
      if(heading){
        const u=vec(r.forward??[0,1,0],-2,2,'local eye heading');
        need(norm(u)>.01,'eye heading must be nonzero');p.forward=unit(u);
      }
      return [k,p];
    }));
    const eyes=points(q.eyes,eyeIDs,true),targets=points(q.targets,targetIDs,false),blockers={};
    for(const k of blockIDs){
      const p=q.blockers[k];fields(p,['min','max','center','track','yawDeg'],'opaque box '+k);
      const min=vec(p.min,-30,30,'box minimum'),max=vec(p.max,-30,30,'box maximum'),
        yawDeg=num(p.yawDeg??0,-360,360,'fixed yaw');
      need(min.every((v,i)=>max[i]-v>=.001),'positive opaque box extents required');
      need((p.center===undefined)!==(p.track===undefined),'choose either a fixed center or a translating center track');
      let center=null,track=null;
      if(p.center!==undefined)center=vec(p.center,-300,300,'box center');
      else{
        need(Array.isArray(p.track)&&within(p.track.length,2,64),'choose 2–64 exact-frame box track keys');
        track=p.track.map((a,i)=>{
          need(Array.isArray(a)&&a.length===2,'invalid box track key');
          const f=int(a[0],c.firstFrame,c.endFrame-1,'box track frame');
          if(i)need(f>p.track[i-1][0],'box track keys must be increasing');
          return [f,vec(a[1],-300,300,'box key center')];
        });
        need(track[0][0]<=first&&track.at(-1)[0]>=end-1,'box track does not cover the audit span');
      }
      blockers[k]={min,max,yawDeg,center,track};
    }
    const ph=q.phases??[];need(Array.isArray(ph)&&ph.length<=12,'choose up to twelve ordered phases');
    let prior=first;
    const phases=ph.map((x,i)=>{
      fields(x,['id','state','fromFrame','endFrame','linear'],'phase');
      need(id(x.id)&&!ph.slice(0,i).some(y=>y.id.toLowerCase()===x.id.toLowerCase())&&['clear','blocked','available','averted'].includes(x.state),
        'invalid sight phase identity or state');
      const from=int(x.fromFrame,prior,end-1,'phase start'),to=int(x.endFrame,from+1,end,'phase exclusive end');
      prior=to;
      need(x.linear===undefined||typeof x.linear==='boolean','phase linear flag must be boolean');
      need(!x.linear||((x.state==='clear'||x.state==='blocked')&&to-from>=2),'linear phases need at least two geometry frames, never interpolated gaze');
      return {id:x.id,state:x.state,from,to,linear:x.linear??false};
    });
    return {q,first,end,observer:q.observer,partner:q.partner,eyeIDs,eyes,targetIDs,targets,blockIDs,blockers,phases,
      minVisible:int(q.minVisible??1,1,targetIDs.length,'minimum clear landmarks'),maxFacingDeg:num(q.maxFacingDeg??45,.1,178,'facing tolerance')};
  }
  function audit(ensemble,raw){
    const E=globals.ensembleCue;
    need(E?.handoff&&E?.frame,'EnsembleCue is required');
    const h=E.handoff(ensemble),m=parse(raw,h),frames=[],segments=[],roles={observer:m.observer,partner:m.partner};
    const missingCheck={observer:false,partner:false};
    for(let f=m.first;f<m.end;f++){
      const p=E.frame(ensemble,{frame:f}),a=p.actors[m.observer],b=p.actors[m.partner];
      need(p.ensembleSha256===h.ensembleSha256&&p.clock.frame===f,'ensemble frame or source digest disagreement');
      if(a.phase==='active'){
        need(m.eyeIDs.every(k=>Object.hasOwn(a.joints,m.eyes[k].joint)),'observer eye joint was not witnessed by EnsembleCue');
        missingCheck.observer=true;
      }
      if(b.phase==='active'){
        need(m.targetIDs.every(k=>Object.hasOwn(b.joints,m.targets[k].joint)),'partner target joint was not witnessed by EnsembleCue');
        missingCheck.partner=true;
      }
      const actorFrames={observer:{role:m.observer,sourceFrame:a.sourceFrame,poseSha256:a.poseSha256??null},partner:{role:m.partner,sourceFrame:b.sourceFrame,poseSha256:b.poseSha256??null}};
      const frameData={frame:f,sharedClock:p.clock,ensembleFrameSha256:p.frameSha256,actorFrames,...combined(f,a,b,m)};
      frames.push({...frameData,frameSha256:performanceDigest(frameData)});
    }
    need(missingCheck.observer&&missingCheck.partner,'both actor landmark sources must appear in some audited frame');
    for(let i=0;i<frames.length-1;i++){
      const a=frames[i],b=frames[i+1],t=trace(m,a,b,a.frame),value={fromFrame:a.frame,endFrame:b.frame,
        fromFrameSha256:a.frameSha256,endFrameSha256:b.frameSha256,...t};
      segments.push({...value,segmentSha256:performanceDigest(value)});
    }
    const phases=m.phases.map(p=>{
      let witness=null;
      const isGeo=['clear','blocked'].includes(p.state);
      for(let f=p.from;f<p.to;f++){
        const w=frames[f-m.first],got=isGeo?w.geometric:w.attention;
        if(got!==p.state){witness={kind:'exact-frame',frame:f,got,frameSha256:w.frameSha256};break;}
        if(p.linear&&f+1<p.to){
          const q=segments[f-m.first];
          if(q.geometric!==p.state){
            const other=Object.keys(q.firstByState).find(k=>k!==p.state);
            witness={kind:'interior-linear-proxy',frame:f,got:q.geometric,relativeTime:q.firstByState[other]?.fraction??null,
              blockers:q.firstByState[other]?.blockers??[],segmentSha256:q.segmentSha256};break;
          }
        }
      }
      return {id:p.id,condition:p.state,fromFrame:p.from,endFrame:p.to,linear:p.linear,passed:witness===null,witness};
    });
    const passed=phases.length>0&&phases.every(x=>x.passed);
    const receipt={format:'auteur.actor-sight/1',state:passed?'audited':phases.length?'blocked':'inspected',
      reason:passed?null:phases.length?'expected-actor-sight-phase-refused':'no-approval-phases-requested',...roles,
      ensembleSha256:h.ensembleSha256,blockingSha256:h.sha256,authoredSha256:performanceDigest(m.q),
      framesChecked:frames.length,segmentsChecked:segments.length,phases,
      evidenceSha256:performanceDigest({frames:frames.map(x=>x.frameSha256),segments:segments.map(x=>x.segmentSha256)}),...scope()};
    receipt.sha256=performanceDigest(receipt);
    const p=structuredClone(receipt);plans.set(p,{m,receipt,frames,segments});return p;
  }
  function original(p){const z=plans.get(p);need(z,'use original ActorSight audit in one invocation');return z;}
  function frame(p,n){
    const z=original(p),f=int(n,z.m.first,z.m.end-1,'frame'),a=z.frames[f-z.m.first];
    const {marks,...rest}=a;
    return structuredClone({state:'modeled',landmarks:marks,...rest,auditSha256:z.receipt.sha256,...scope()});
  }
  function segment(p,raw){
    const z=original(p),o=clone(raw);fields(o,['fromFrame','offset','limit'],'segment options');
    const i=int(o.fromFrame,z.m.first,z.m.end-2,'first chord frame')-z.m.first,
      {parts,...a}=z.segments[i],offset=int(o.offset??0,0,parts.length-1,'part offset'),limit=int(o.limit??6,1,12,'segment page size');
    const b=parts.slice(offset,offset+limit),next=offset+b.length;
    return structuredClone({state:'modeled',...a,parts:b,nextOffset:next<parts.length?next:null,auditSha256:z.receipt.sha256,...scope()});
  }
  function handoff(p) {
    const z=original(p);
    need(z.receipt.state==='audited','all requested sightline phases must pass before handoff');
    const r={format:'auteur.actor-sight-handoff/1',state:'authored',ensembleSha256:z.receipt.ensembleSha256,sightAuditSha256:z.receipt.sha256,
      coverage:{frames:z.receipt.framesChecked,linearChords:z.receipt.segmentsChecked,fromFrame:z.m.first,endFrame:z.m.end},
      phases:z.receipt.phases,evidenceSha256:z.receipt.evidenceSha256,...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{actorSight:{audit,frame,segment,handoff}}};
}
