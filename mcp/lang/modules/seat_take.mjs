// Rehearse a stand–sit–stand movement on an authored rig and immutable chair geometry.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['seated performance','chair blocking','planted soles','actor posture','support polygon','offline rehearsal'];
const example='const p=seatTake.plan(acceptedStoryAudition,{venue:"hall",range:[0,12],editRange:[3,11],seated:[6,8],root:{joint:"root"},feet:soleWitnesses,center:bodyBalanceMarker,controls:releasedLegAxes,chairs:authoredSeatOptions,preview:seatedProxy}); ';
export const api=[
  {name:'seatTake.plan',tags,sig:'seatTake.plan(originalStoryCastingAudition,{venue,range,editRange,seated,root,feet,center,controls,chairs,limbs?,preview,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,chosen,clock,attempts,verification,sha256,executed:false}',
    summary:'Offline. Rehearse one actor sitting and rising on a permitted modeled chair while preserving original topology, floor soles, geometric support and independently checked leg clearance. See docs/seat-take.md.',
    example:example+'return p;'},
  {name:'seatTake.frame',tags,sig:'seatTake.frame(originalSeatTake,{frame,attempt?})',
    required:['state','executed'],returns:'{state,frame,clock,feet,support,seat,legWitness,breaches,sourcePoseSha256,revisedPoseSha256,executed:false}',
    summary:'Offline. Scrub a modeled stand, descent, seated hold or rise, including actual recorded refusal witnesses.',
    example:example+'return seatTake.frame(p,{frame:p.clock.firstFrame,attempt:0});'},
  {name:'seatTake.review',tags,sig:'seatTake.review(originalSeatTake,{frames,attempt?,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,tiles,seatTakeSha256,executed:false}',
    summary:'Offline. Use the existing authored pose proxy preview with explicit negative handling; no captured image, furniture stability or actual-contact claim.',
    example:example+'if(p.state!=="rehearsed")return p; return seatTake.review(p,{frames:[p.clock.firstFrame]});'},
  {name:'seatTake.handoff',tags,sig:'seatTake.handoff(originalSeatTake,{fromIndex=0,limit=4})',
    required:['state','executed'],returns:'{state,seatTakeSha256,chair,performance,keys,verification,executed:false}',
    summary:'Offline. Return exact verified actor pose pages for the chair choice only after the full rehearsal gate. No move, seat, rig binding or game operation.',
    example:example+'if(p.state!=="rehearsed")return p; return seatTake.handoff(p);'}
];
const R=Math.PI/180,E=1e-8,proofE=2e-6,I=[0,0,0,1];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h;
const ids=x=>Object.keys(x).sort(),uniq=x=>[...new Set(x)],round=x=>Math.round(x*1e8)/1e8||0,rv=x=>x.map(round);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-seat-take',executed:false,visualConfirmed:null,runtimeContact:null,runtimeBinding:null,
  physicalStability:null,liveEvidence:null,betweenFrames:null,inheritedStoryAuthority:false});
const conj=q=>[-q[0],-q[1],-q[2],q[3]],mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
const qDist=(a,b)=>Math.min(norm(sub(unit(a),unit(b))),norm(add(unit(a),unit(b))));
const qAngle=(a,b)=>4*Math.asin(Math.min(1,qDist(a,b)*.5))/R;
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
const angle=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/R;
function slerp(a,b,u){
  let x=unit(a),y=unit(b),d=dot(x,y);
  if(d<0){d=-d;y=mul(y,-1);}
  if(d>1-1e-9)return unit(mix(x,y,u));
  const w=Math.acos(Math.max(-1,Math.min(1,d))),s=Math.sin(w);
  return x.map((k,i)=>(k*Math.sin((1-u)*w)+y[i]*Math.sin(u*w))/s);
}
function keyAt(keys,s,names,exportS){
  const n=keys.findIndex(x=>x.atS>=s-E),b=n<0?keys.at(-1):keys[n],a=n<=0||Math.abs(b.atS-s)<E?b:keys[n-1],
    u=a===b?0:(s-a.atS)/(b.atS-a.atS);
  return {atS:exportS,root:mix(a.root,b.root,u),rotations:Object.fromEntries(names.map(k=>
    [k,u===0?(a.rotations?.[k]??I):slerp(a.rotations?.[k]??I,b.rotations?.[k]??I,u)]))};
}
const point=(p,o)=>add(p.position,turn(p.quatXYZW,o));
const cross2=(a,b)=>a[0]*b[1]-a[1]*b[0];
function hull(P){
  const S=P.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const half=s=>{
    const a=[];
    for(const v of s){
      if(a.length&&norm(sub(v,a.at(-1)))<1e-10)continue;
      while(a.length>=2&&cross2(sub(a.at(-1),a.at(-2)),sub(v,a.at(-1)))<=1e-10)a.pop();
      a.push(v);
    }
    return a.slice(0,-1);
  };
  return [...half(S),...half(S.slice().reverse())];
}
// Signed inward distance to the tightest convex support halfspace,
// not a dynamic balance or force certificate.
export function authoredSupportMargin(points,center){
  const H=hull(points);
  if(H.length<3)return {hull:H,margin:null};
  return {hull:H,margin:Math.min(...H.map((a,i)=>{
    const d=sub(H[(i+1)%H.length],a);return cross2(d,sub(center,a))/norm(d);
  }))};
}
function rotate([x,y,z],yaw){
  const c=Math.cos(yaw*R),s=Math.sin(yaw*R);return [x*c-y*s,x*s+y*c,z];
}
const world=(c,x)=>add(c.origin,rotate(x,c.yawDeg)),local=(c,x)=>rotate(sub(x,c.origin),-c.yawDeg);
function slab(a,b,box,r){
  const d=sub(b,a);let l=0,h=1;
  for(let i=0;i<3;i++){
    const lo=box.min[i]-r,hi=box.max[i]+r;
    if(Math.abs(d[i])<1e-12){if(a[i]<lo-E||a[i]>hi+E)return null;continue;}
    const x=(lo-a[i])/d[i],y=(hi-a[i])/d[i];l=Math.max(l,Math.min(x,y));h=Math.min(h,Math.max(x,y));
    if(l>h+E)return null;
  }
  return l;
}
function patch(center,half){
  return [[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>[center[0]+x*half[0],center[1]+y*half[1]]);
}
export function install({globals,s,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('seatTake: '+why);};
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
  function fields(x,keys,label){need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function tpl(v,N,lo,hi,label){need(Array.isArray(v)&&v.length===N&&v.every(q=>within(q,lo,hi)),'invalid '+label);return v;}
  function dir(v,label){
    const c=tpl(v,3,-2,2,label);need(norm(c)>.01,'nonzero '+label);return unit(c);
  }
  function bounds(v,lo,hi,label){
    need(Array.isArray(v)&&v.length===2,'exact frame pair needed for '+label);
    const from=int(v[0],lo,hi-1,label+' start'),to=int(v[1],from+1,hi,label+' end');return [from,to];
  }
  function parse(q,h){
    const c=h.performance.clock,source=c.firstFrame;
    const [first,end]=bounds(q.range??[source,c.endFrame],source,c.endFrame,'range');
    need(within(end-first,6,24),'choose 6–24 exact editorial frames');
    const [ef,et]=bounds(q.editRange,first+1,end-1,'edit window'),[hf,ht]=bounds(q.seated,ef+1,et-1,'seated window');
    need(ht-hf>=2,'seat hold needs at least two exact frames');
    const r=q.root;fields(r,['joint','seatMarker','forward'],'pelvis marker');
    const root={joint:r.joint,offset:tpl(r.seatMarker??[0,0,0],3,-2,2,'pelvis seat marker'),forward:dir(r.forward??[0,1,0],'body forward')};
    const p=q.center;fields(p,['joint','offset'],'modeled body center');
    const center={joint:p.joint,offset:tpl(p.offset??[0,0,0],3,-2,2,'center offset')};
    fields(q.feet,['left','right'],'paired soles');
    const feet={};
    for(const k of ['left','right']){
      const x=q.feet[k];fields(x,['joint','offset','up','half'],'sole '+k);
      feet[k]={joint:x.joint,offset:tpl(x.offset??[0,0,0],3,-2,2,'sole offset'),up:dir(x.up??[0,0,1],'sole height axis'),
        half:tpl(x.half??[.08,.14],2,.02,.25,'sole patch half-size')};
    }
    need(feet.left.joint!==feet.right.joint,'two different authored soles required');
    const limbs=q.limbs??[];
    need(Array.isArray(limbs)&&limbs.length<=8,'max eight authored limb envelopes');
    const limbIds=[];
    const V=limbs.map(x=>{
      fields(x,['id','a','b','radiusM'],'limb envelope');
      need(id(x.id)&&!limbIds.includes(x.id.toLowerCase())&&id(x.a)&&id(x.b)&&x.a!==x.b,'invalid distinct limb envelope');
      limbIds.push(x.id.toLowerCase());return {...x,radiusM:num(x.radiusM,.005,.20,'virtual limb proxy radius')};
    });
    const ctrl=q.controls;
    need(obj(ctrl)&&within(ids(ctrl).length,1,10)&&!Object.hasOwn(ctrl,root.joint),'explicit released non-root control axes required');
    const rigIds=ids(h.retargetedKeys.rig),joints=uniq([root.joint,center.joint,...Object.values(feet).map(x=>x.joint),...V.flatMap(x=>[x.a,x.b]),...ids(ctrl)]);
    need(joints.every(k=>id(k)&&rigIds.includes(k))&&h.retargetedKeys.rig[root.joint].parent===null,'unknown recovered body joint or root axis');
    const clean=structuredClone(h.retargetedKeys.rig),controls=structuredClone(clean);
    for(const k of ids(ctrl)){
      need(Array.isArray(ctrl[k])&&within(ctrl[k].length,1,3),'released joint requires one to three axes');
      controls[k].axes=ctrl[k].map(x=>{
        fields(x,['axis','minDeg','maxDeg','preferDeg'],'released axis');
        const minDeg=num(x.minDeg,-150,150,'control lower bound'),maxDeg=num(x.maxDeg,minDeg,150,'control upper bound');
        return {axis:dir(x.axis,'control axis'),minDeg,maxDeg,...(x.preferDeg===undefined?{}:{preferDeg:num(x.preferDeg,minDeg,maxDeg,'preferred control')})};
      });
    }
    need(ids(ctrl).reduce((n,k)=>n+ctrl[k].length,0)<=24,'released angular control budget exceeded');
    need(Array.isArray(q.chairs)&&within(q.chairs.length,1,3),'choose one to three permitted chair layouts');
    const chairIDs=[];
    const chairs=q.chairs.map(v=>{
      fields(v,['id','origin','yawDeg','half','hips','floorZ','feet','obstacles'],'chair layout');
      need(id(v.id)&&!chairIDs.includes(v.id.toLowerCase()),'invalid or repeated chair name');
      chairIDs.push(v.id.toLowerCase());
      const origin=tpl(v.origin,3,-250,250,'chair surface origin'),half=tpl(v.half,2,.08,1.3,'seat half-extents'),
        hips=tpl(v.hips??[0,0],2,-1,1,'hip contact on seat'),yawDeg=num(v.yawDeg??0,-360,360,'seat yaw'),
        floorZ=num(v.floorZ,-250,250,'authored floor height');
      need(within(origin[2]-floorZ,.15,1.05)&&hips.every((x,i)=>Math.abs(x)<half[i]-.01),'hips must be in the chair surface above the authored floor');
      fields(v.feet,['left','right'],'authored floor pads');
      const feet=Object.fromEntries(['left','right'].map(k=>[k,tpl(v.feet[k],2,-1.7,1.7,'floor pad '+k)]));
      need(norm(sub(feet.left,feet.right))>=.11,'floor pads must be distinct');
      const b=v.obstacles??[];
      need(Array.isArray(b)&&b.length<=8,'choose up to eight modeled chair obstacles');
      const obstacles=b.map((x,i)=>{
        fields(x,['id','min','max'],'chair obstacle');
        const min=tpl(x.min,3,-6,6,'obstacle minimum'),max=tpl(x.max,3,-6,6,'obstacle maximum');
        need(id(x.id)&&!b.slice(0,i).some(y=>y.id.toLowerCase()===x.id.toLowerCase())&&min.every((z,j)=>z<max[j]),
          'invalid chair obstacle box');
        return {id:x.id,min,max};
      });
      return {id:v.id,origin,half,hips,yawDeg,floorZ,feet,obstacles};
    });
    need(V.length>0||chairs.every(c=>c.obstacles.length===0),'obstacle boxes need named limb segment envelopes');
    const x=q.limits??{};fields(x,['footM','footAngleDeg','seatM','rootM','headingDeg','releaseM','supportMarginM','seatPatchM',
      'maxRootMoveM','rootSpeedMps','repairKeys'],'limits');
    const limits={footM:num(x.footM??.012,.001,.1,'sole contact tolerance'),footAngleDeg:num(x.footAngleDeg??3,.1,18,'sole tilt tolerance'),
      seatM:num(x.seatM??.012,.001,.08,'seat height tolerance'),rootM:num(x.rootM??.012,.001,.08,'root path tolerance'),
      headingDeg:num(x.headingDeg??12,.1,45,'seat heading tolerance'),releaseM:num(x.releaseM??.15,.015,.6,'returned pelvis release'),
      supportMarginM:num(x.supportMarginM??.003,0,.05,'geometric center support margin'),seatPatchM:num(x.seatPatchM??.07,.02,.20,'authorized seat contact patch'),
      maxRootMoveM:num(x.maxRootMoveM??.48,.05,.80,'max modeled pelvis edit'),rootSpeedMps:num(x.rootSpeedMps??4,.12,8,'sampled pelvis edit speed'),
      repairKeys:int(x.repairKeys??3,0,5,'additional corrective frame budget')};
    // Keep distinct from presentation time: retake starts at its own key-time origin.
    const clock={fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:0};
    return {q,clock,first,end,ef,et,hf,ht,controls,clean,rigIds,joints,root,center,feet,limbs:V,chairs,limits,numF:c.num,den:c.den,sourceClock:c};
  }
  const time=(m,n)=>(n-m.first)*m.den/m.numF;
  const alpha=(m,f)=>f<m.ef||f>=m.et?0:f<m.hf?(f-m.ef+1)/(m.hf-m.ef+1):f<m.ht?1:(m.et-f)/(m.et-m.ht+1);
  function sourceKeys(C,p,h,m){
    const frames=[...h.retargetedKeys.frames];let next=h.retargetedKeys.nextIndex;
    while(next!==null){const x=C.handoff(p,{venue:h.venue,fromIndex:next,limit:6});frames.push(...x.retargetedKeys.frames);next=x.retargetedKeys.nextIndex;}
    need(frames.length===h.retargetedKeys.totalFrames,'incomplete portable actor pages');
    const out=[],c=m.sourceClock;
    for(let f=m.first;f<m.end;f++){
      const v=C.motion(p,{take:h.take,venue:h.venue,frame:f,joints:m.joints});
      need(v.state==='modeled'&&v.comparisonState==='rechecked'&&v.frame===f&&v.recheckSha256===h.recheckSha256,
        'accepted original actor pose could not be independently rebuilt');
      const t=c.sourceStartS+(f-c.firstFrame)*m.den/m.numF;
      out.push({f,joints:v.joints,poseSha256:v.poseSha256,key:keyAt(frames,t,m.rigIds,time(m,f))});
    }
    return {A:out,sceneKeys:frames.map(x=>c.firstFrame+Math.round((x.atS-c.sourceStartS)*m.numF/m.den)).filter(x=>x>=m.first&&x<m.end)};
  }
  function targets(m,c,A){
    const hip=world(c,[...c.hips,0]),feet=Object.fromEntries(['left','right'].map(k=>[
      k,world(c,[...c.feet[k],c.floorZ-c.origin[2]])
    ])),poses=A.map(x=>{
      const dest=sub(hip,turn(x.joints[m.root.joint].quatXYZW,m.root.offset));
      return mix(x.key.root,dest,alpha(m,x.f));
    });
    return {hip,feet,poses};
  }
  function probe(m,A,T){
    for(const x of A){
      const f=x.f;
      if(f<m.ef||f>=m.et)for(const k of ['left','right']){
        const t=m.feet[k],d=norm(sub(point(x.joints[t.joint],t.offset),T.feet[k]));
        if(d>m.limits.footM+E)return {reason:'chair-floor-pad-disagrees-with-staged-sole',frame:f,sole:k,errorM:round(d)};
      }
      const d=norm(sub(T.poses[f-m.first],x.key.root));
      if(d>m.limits.maxRootMoveM+E)return {reason:'seat-beyond-authorized-root-edit',frame:f,errorM:round(d)};
    }
    return null;
  }
  const readPlan=(m,K,n)=>globals.performanceBridge.plan({name:'Seat '+n,take:{rig:m.clean,frames:K},clock:m.clock,
    resample:'linear-slerp',guards:[],proxy:m.q.preview});
  function inspect(m,A,C,T,plan,K){
    const P=globals.performanceBridge,frames=[],bad=[];
    let before=null,soleReads=0,supportReads=0,holdReads=0,releaseReads=0,legReads=0;
    for(const x of A){
      const f=x.f,i=f-m.first,w=P.frame(plan,f,{joints:m.joints}),B=w.joints,hold=f>=m.hf&&f<m.ht,
        untouched=f<m.ef||f>=m.et,errors=[];
      const failRow=(code,fields={})=>errors.push({code,...fields});
      need(w.state==='modeled'&&w.frame===f&&w.clock.editorial.timeNumerator===f*m.den&&w.clock.editorial.timeDenominator===m.numF,
        'reconstructed seat pose unavailable at exact frame');
      const root=B[m.root.joint],hip=point(root,m.root.offset),localHip=local(C,hip);
      const q=keyAt(K,time(m,f),m.rigIds,time(m,f));
      for(const k of m.rigIds)if(untouched||!Object.hasOwn(m.q.controls,k)){
        if(qDist(q.rotations[k],x.key.rotations[k])>proofE)failRow('unreleased-local-joint-changed',{joint:k,ratio:1e10});
      }
      const rootError=norm(sub(root.position,T.poses[i])),rootAngle=qAngle(root.quatXYZW,x.joints[m.root.joint].quatXYZW),
        rootSpeed=before?norm(sub(root.position,before))*m.numF/m.den:0,
        actualEdit=norm(sub(root.position,x.joints[m.root.joint].position));
      before=root.position;
      if(untouched&&actualEdit>proofE)failRow('pelvis-moved-outside-edit-window',{errorM:round(actualEdit),ratio:1e10});
      if(actualEdit>m.limits.maxRootMoveM+proofE)failRow('pelvis-exceeds-authorized-distance',{errorM:round(actualEdit),ratio:1e10});
      if(rootAngle>.01+E)failRow('unreleased-pelvis-orientation-changed',{angleDeg:round(rootAngle),ratio:1e10});
      if(rootError>m.limits.rootM+E)failRow('pelvis-misses-sit-path',{errorM:round(rootError),ratio:rootError/m.limits.rootM});
      if(f>=m.ef&&f<=m.et&&rootSpeed>m.limits.rootSpeedMps+E)failRow('pelvis-movement-rate-exceeds-budget',{speedMps:round(rootSpeed),ratio:1e10});
      const feet={},patches=[];
      for(const k of ['left','right']){
        const a=m.feet[k],b=B[a.joint],pos=point(b,a.offset),
          error=norm(sub(pos,T.feet[k])),tilt=angle([0,0,1],turn(b.quatXYZW,a.up)),ratio=Math.max(error/m.limits.footM,tilt/m.limits.footAngleDeg),passed=ratio<=1+E;
        feet[k]={position:rv(pos),floorTarget:rv(T.feet[k]),errorM:round(error),tiltDeg:round(tilt),passed};soleReads++;
        if(!passed)failRow('sole-left-planted-floor-pad',{sole:k,errorM:round(error),tiltDeg:round(tilt),ratio});
        else patches.push(...patch(C.feet[k],a.half));
      }
      const yaw=angle(rotate([0,1,0],C.yawDeg),turn(root.quatXYZW,m.root.forward));
      const inSeat=Math.abs(localHip[0])<=C.half[0]-.01+E&&Math.abs(localHip[1])<=C.half[1]-.01+E;
      const seated=hold&&Math.abs(localHip[2])<=m.limits.seatM+E&&inSeat&&yaw<=m.limits.headingDeg+E;
      if(inSeat&&localHip[2]<-m.limits.seatM-E)failRow('pelvis-below-supported-seat-plane',{heightM:round(localHip[2]),ratio:1e10});
      if(hold){
        holdReads++;
        if(!seated)failRow('pelvis-does-not-meet-seat',{heightM:round(localHip[2]),insideSeat:inSeat,headingDeg:round(yaw),
          ratio:Math.max(Math.abs(localHip[2])/m.limits.seatM,yaw/m.limits.headingDeg,inSeat?0:100)});
      }
      if(untouched){releaseReads++;if(localHip[2]<m.limits.releaseM-E)failRow('pelvis-not-cleared-before-or-after',{heightM:round(localHip[2]),ratio:1e10});}
      if(seated){
        const narrow=C.half.map((v,k)=>Math.min(m.limits.seatPatchM,Math.max(.004,v-Math.abs(localHip[k])-.01)));
        patches.push(...patch(localHip,narrow));
      }
      const com=local(C,point(B[m.center.joint],m.center.offset)),S=authoredSupportMargin(patches,com.slice(0,2));supportReads++;
      const supported=S.margin!==null&&S.margin>=m.limits.supportMarginM-E;
      if(!supported)failRow('modeled-center-outside-support',{marginM:S.margin===null?null:round(S.margin),ratio:1e10});
      let legWitness=null;
      for(const V of m.limbs)for(const box of C.obstacles){
        const a=local(C,B[V.a].position),b=local(C,B[V.b].position),v=slab(a,b,box,V.radiusM);legReads++;
        if(v!==null){
          const q={limb:V.id,obstacle:box.id,fraction:round(v),inflatedRadiusM:V.radiusM};
          legWitness??=q;failRow('limb-enters-inflated-chair-volume',{...q,ratio:1e10});
        }
      }
      const rec={frame:f,clock:w.clock,alpha:alpha(m,f),feet,seat:{phase:hold?'held':untouched?'clear':f<m.hf?'descending':'rising',
        marker:rv(hip),heightM:round(localHip[2]),headingDeg:round(yaw),inSeat,seated},
        support:{centerInChair:rv(com),hull:S.hull.map(rv),marginM:S.margin===null?null:round(S.margin),passed:supported},
        rootPathErrorM:round(rootError),rootDisplacementM:round(actualEdit),rootSpeedMps:round(rootSpeed),legWitness,breaches:errors.map(e=>({...e,ratio:round(e.ratio)})),
        sourcePoseSha256:x.poseSha256,revisedPoseSha256:w.poseSha256};
      rec.frameSha256=performanceDigest(rec);frames.push(rec);
      for(const e of errors)bad.push({frame:f,...e});
    }
    bad.sort((a,b)=>b.ratio-a.ratio||a.frame-b.frame);
    return {frames,bad,verification:{frames:frames.length,soleReads,supportReads,holdReads,releaseReads,legReads},
      proof:performanceDigest({frames:frames.map(x=>x.frameSha256),take:plan.package.sha256})};
  }
  function solve(m,A,T,chosen){
    const P=globals.posePins,keys=[...chosen].sort((a,b)=>a-b),f=keys.filter(n=>alpha(m,n)>0);
    const p=P.rehearse({rig:m.controls,frames:f.map(n=>{
      const i=n-m.first,x=A[i];
      return {...x.key,root:T.poses[i],pins:['left','right'].map(k=>{
        const w=m.feet[k];return {id:'sole_'+k,joint:w.joint,offset:w.offset,position:T.feet[k],positionM:m.limits.footM*.65,
          localDirection:w.up,toward:[0,0,1],angleDeg:m.limits.footAngleDeg*.65};
      })};
    }),iterations:75,starts:5,budget:2800});
    if(p.state!=='planned')return {why:'seated-lower-body-refit-refused',diagnostics:{frames:p.frames.filter(x=>x.state!=='planned').slice(0,4),search:p.search}};
    const F=[];let next=0;
    do{const t=P.keys(p,{fromIndex:next,limit:5});F.push(...t.frames);next=t.nextIndex;}while(next!==null);
    need(F.length===f.length,'seated pose key export disagrees with fit');
    const by=Object.fromEntries(f.map((n,i)=>[n,F[i]]));
    return {keys:keys.map(n=>by[n]??A[n-m.first].key)};
  }
  function ambiguous(m,K){
    return K.some((x,i)=>i>0&&m.rigIds.some(k=>Math.abs(dot(unit(K[i-1].rotations[k]??I),unit(x.rotations[k]??I)))<1e-9));
  }
  function plan(p,raw){
    const C=globals.storyCasting,P=globals.posePins;
    need(C?.handoff&&C?.motion&&P?.rehearse&&globals.performanceBridge?.plan,'StoryCasting, PosePins and PerformanceBridge required');
    const q=clone(raw);fields(q,['venue','range','editRange','seated','root','feet','center','controls','chairs','limbs','preview','limits'],'seat brief');
    need(id(q.venue),'choose a selected authored venue');
    const h=C.handoff(p,{venue:q.venue,limit:6}),m=parse(q,h),{A,sceneKeys}=sourceKeys(C,p,h,m);
    const base=uniq([m.first,m.end-1,...sceneKeys]).sort((a,b)=>a-b),K0=base.map(n=>A[n-m.first].key);
    need(!ambiguous(m,K0),'original body needs an explicit authored key splitting an ambiguous half-turn');
    const B=readPlan(m,K0,'original'),attempts=[],records=[];
    let chosen=null;
    for(const x of A){
      const f=globals.performanceBridge.frame(B,x.f,{joints:m.joints});
      need(m.joints.every(k=>norm(sub(f.joints[k].position,x.joints[k].position))<=proofE&&
        qDist(f.joints[k].quatXYZW,x.joints[k].quatXYZW)<=proofE),'restored baseline body differs from its accepted stage pose');
    }
    function addAttempt(kind,c,J=null,Z=null,diagnostics=null,K=null){
      const t={index:attempts.length,kind,chair:c.id,state:J&&J.bad.length===0?'rehearsed':'blocked',
        diagnostics,keys:K,proofSha256:J?.proof??null,failedReads:J?.bad.length??null,
        worst:J?.bad.slice(0,4).map(x=>({...x,ratio:round(x.ratio)}))??[]};
      attempts.push(t);records.push(Z?{J,Z,c}:null);return t;
    }
    for(const c of m.chairs){
      const T=targets(m,c,A),b=inspect(m,A,c,T,B,K0),baseAttempt=addAttempt('original-staged-body',c,b,{plan:B,keys:K0},null,base);
      if(baseAttempt.state==='rehearsed'){chosen=baseAttempt.index;break;}
      const fit=probe(m,A,T);
      if(fit){addAttempt('chair-prefit-refused',c,null,null,fit);continue;}
      const K=new Set([...base,m.ef-1,m.et,m.hf,m.ht-1]);
      for(let i=0;i<=m.limits.repairKeys;i++){
        if(K.size>12){addAttempt('seat-key-budget-refused',c,null,null,{reason:'more-than-twelve-pose-keys'},[...K]);break;}
        const motion=solve(m,A,T,K);
        if(!motion.keys){addAttempt('seat-refit-refused',c,null,null,{reason:motion.why,...motion.diagnostics},[...K].sort((a,b)=>a-b));break;}
        if(ambiguous(m,motion.keys)){addAttempt('seat-refit-refused',c,null,null,{reason:'substitute-half-turn-needs-explicit-key'},[...K]);break;}
        const Z=readPlan(m,motion.keys,c.id+' '+i),J=inspect(m,A,c,T,Z,motion.keys);
        const t=addAttempt(i?'corrective-seat-key':'initial-seated-refit',c,J,{plan:Z,keys:motion.keys},null,[...K].sort((a,b)=>a-b));
        if(t.state==='rehearsed'){chosen=t.index;break;}
        if(i===m.limits.repairKeys)break;
        const w=J.bad.find(x=>x.ratio<1e10&&x.frame>=m.ef&&x.frame<m.et&&!K.has(x.frame));
        if(!w)break;K.add(w.frame);
      }
      if(chosen!==null)break;
    }
    const record=chosen===null?null:records[chosen],receipt={format:'auteur.seat-take/1',state:record?'rehearsed':'blocked',
      reason:record?null:'no-permitted-chair-passed',chosen,chair:record?.c.id??null,clock:m.clock,
      sourceTake:{take:h.take,venue:h.venue,performanceSha256:h.performance.sha256,scorecardSha256:h.scorecardSha256},
      attempts,verification:record?.J.verification??null,authoredSha256:performanceDigest(m.q),evidenceSha256:record?.J.proof??null,...scope()};
    receipt.sha256=performanceDigest(receipt);
    const out=structuredClone(receipt);plans.set(out,{m,receipt,records,record});return out;
  }
  function original(p){
    const z=plans.get(p);need(z,'use original SeatTake in one invocation');return z;
  }
  function pick(z,i){
    const n=int(i??z.receipt.chosen??0,0,z.records.length-1,'attempt'),x=z.records[n];need(x,'attempt has no reconstructed actor pose');return {x,n};
  }
  function frame(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frame','attempt'],'world pose options');
    const {x,n}=pick(z,o.attempt),f=int(o.frame,z.m.first,z.m.end-1,'frame'),r=x.J.frames[f-z.m.first];
    return structuredClone({state:r.breaches.length?'blocked':'modeled',attempt:n,seatTakeSha256:z.receipt.sha256,...r,...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','attempt','reviewFailed'],'review');
    const {x,n}=pick(z,o.attempt),bad=x.J.bad.length>0;
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed flag must be boolean');
    need(!bad||o.reviewFailed===true,'failed seated take needs explicit reviewFailed approval');
    const w=globals.performanceBridge.sheet(x.Z.plan,{frames:o.frames,reviewFailed:o.reviewFailed??false});
    if(bad&&s?.images?.[w.image-1])s.images[w.image-1].note='FAILED SEATED REHEARSAL ONLY. Supplied proxy, not game capture.';
    return {...w,state:bad?'failed-seat-review':'rehearsed-seat-review',seatTakeSha256:z.receipt.sha256,attempt:n,...scope()};
  }
  function handoff(p,raw={}){
    const z=original(p),o=clone(raw);fields(o,['fromIndex','limit'],'handoff options');
    need(z.record,'verify the whole stand–sit–stand take before handoff');
    const x=z.record,start=int(o.fromIndex??0,0,x.Z.keys.length-1,'first actor key'),
      count=int(o.limit??4,1,6,'actor key page'),frames=x.Z.keys.slice(start,start+count);
    const r={format:'auteur.seat-handoff/1',state:'authored',chair:x.c.id,seatTakeSha256:z.receipt.sha256,
      performance:x.Z.plan.package,sourceTake:z.receipt.sourceTake,verification:x.J.verification,
      curveSha256:performanceDigest(x.Z.keys),keys:{state:'authored',rig:z.m.clean,frames,totalFrames:x.Z.keys.length,
        nextIndex:start+frames.length<x.Z.keys.length?start+frames.length:null},...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{seatTake:{plan,frame,review,handoff}}};
}
