// Continuous circular virtual camera geometry and conservative sight envelopes.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['orbit','turntable','circular camera','swept sightline','spherical framing','occlusion scout','camera clearance'];
const ex=`const p=orbitSweep.plan({
  subject:{pos:[0,0,1.3],radiusM:.55},
  rings:{wide:{radiusM:6,heightM:1.2,fov:46,aspect:16/9,startDeg:0,sweepDeg:360}},
  blockers:{screen:{min:[-.18,-.75,-.6],max:[.18,.75,.6],
    frame:{pos:[3,0,1.9],rot:[0,0,10]}}},
  cameraClearanceM:.15,minArcDeg:90
});`;
export const api=[{
  name:'orbitSweep.plan',sig:'orbitSweep.plan({subject,rings,blockers?,safe?,cameraClearanceM=0,sightPadM=0,minArcDeg=15,trimDeg=.02})',
  returns:'{state:"planned"|"blocked",reason?,rings,choice?,executed:false,visualConfirmed:null}',
  required:['state','rings','source','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Find a continuous circular orbit around an authored sphere. Separately screen padded camera positions, finite sightline envelopes and sphere framing. Exact trigonometric event partitions keep short, between-sample blockers from disappearing. Resolve the 360° seam. No real scene or camera calls. See docs/orbit-sweep.md.',
},{
  name:'orbitSweep.frame',sig:'orbitSweep.frame(originalPlan,progress01)',
  returns:'{state:"modeled",view,thetaDeg,progress01,sphereRect,visualConfirmed:null}',
  required:['state','view','visualConfirmed'],tags,example:ex+'return orbitSweep.frame(p,.5)',
  summary:'Offline. Return the original selected circle camera at a fractional angular position, ready for playblast. No playback clock or game camera is used.',
},{
  name:'orbitSweep.arcs',sig:'orbitSweep.arcs(originalPlan,ringId)',
  returns:'{state:"modeled",id,clear,blockedWitness?,sphereRect,visualConfirmed:null}',
  required:['state','id','clear','visualConfirmed'],tags,example:ex+'return orbitSweep.arcs(p,"wide")',
  summary:'Offline. Inspect every certified subarc on one declared ring even when none met the requested minimum. Returns separately classified path, sight and framing blockers.',
}];

const flags={source:'authored-continuous-orbit',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'A world-horizontal circle, centered sphere and finite oriented proxy boxes. No continuous rendered visibility, real terrain or game movement, focus, speed profile or camera hardware.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length===n&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const rad=Math.PI/180,tau=2*Math.PI;
const mod=(a,p)=>(a%p+p)%p;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const scale=(a,n)=>a.map(v=>v*n);
const shift=(a,b,k)=>a.map((x,i)=>x+k*b[i]);
const x=[1,0,0],y=[0,1,0],z=[0,0,1],pTol=1e-10,tTol=1e-12;

function equation([a,b,c],ring,events) {
  const size=Math.hypot(a,b);
  if(size<1e-14)return;
  const k=-c/size;
  if(k< -1-1e-12||k>1+1e-12)return;
  const phase=Math.atan2(b,a),d=Math.acos(Math.max(-1,Math.min(1,k)));
  for(const branch of [phase-d,phase+d])for(const wrap of [-2,-1,0,1,2,3]){
    const t=(branch+wrap*tau-ring.start)/ring.sweep;
    if(t>0&&t<1)events.push(t);
  }
}
function pad(box,c,target) {
  const pos=toLocal(box.frame,target),ax=[box.frame.right,box.frame.forward,box.frame.up];
  return {id:box.id,min:box.min.map(v=>v-c),max:box.max.map(v=>v+c),pos,ax};
}
function bind(box,ring) {
  return {...box,coeff:box.ax.map(a=>[ring.radius*dot(a,x),ring.radius*dot(a,y),ring.height*dot(a,z)])};
}
function eventsFor(cam,sight,R) {
  const out=[0,1],add=(p)=>equation(p,R,out);
  for(const q of cam) for(let d=0;d<3;d++){
    const [a,b,c]=q.coeff[d];
    for(const edge of [q.min[d],q.max[d]])add([a,b,c+q.pos[d]-edge]);
  }
  for(const q of sight){
    const bounds=q.min.map((p,i)=>[p-q.pos[i],q.max[i]-q.pos[i]]);
    for(let d=0;d<3;d++){
      const v=q.coeff[d];add(v);
      for(const edge of bounds[d])add([v[0],v[1],v[2]-edge]);
    }
    // A segment ray is pos+u*v(theta), u in [0,1]. Across these
    // events, all signed slab crossing ratios keep their order.
    for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)
      for(const a of bounds[i])for(const b of bounds[j])add(shift(scale(q.coeff[i],b),q.coeff[j],-a));
  }
  out.sort((a,b)=>a-b);
  const keys=[];
  for(const u of out)if(!keys.length||u-keys.at(-1)>tTol)keys.push(u);
  if(keys.at(-1)!==1)keys.push(1);
  return keys;
}
function offset(q,a){
  const c=Math.cos(a),s=Math.sin(a);
  return q.coeff.map(([u,v,w])=>u*c+v*s+w);
}
function rangeOff(q,d){
  let lo=0,hi=1;
  for(let i=0;i<3;i++){
    const min=q.min[i]-q.pos[i]-pTol,max=q.max[i]-q.pos[i]+pTol;
    if(Math.abs(d[i])<1e-13){
      if(min>0||max<0)return null;
    }else{
      const x=min/d[i],y=max/d[i];
      lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));
      if(lo>hi)return null;
    }
  }
  return [lo,hi];
}
function hazard(cam,sight,R,t) {
  const a=R.start+R.sweep*t;
  for(const q of cam){
    const p=offset(q,a).map((v,i)=>v+q.pos[i]);
    if(p.every((v,i)=>v>=q.min[i]-pTol&&v<=q.max[i]+pTol))
      return {type:'camera-box',blocker:q.id,fraction:t,thetaDeg:mod(a,tau)/rad};
  }
  for(const q of sight){
    const u=rangeOff(q,offset(q,a));
    if(u)return {type:'sight-envelope',blocker:q.id,fraction:t,thetaDeg:mod(a,tau)/rad,rayFraction:u};
  }
  return null;
}
function search(R,cam,sight,trimDeg){
  const K=eventsFor(cam,sight,R),A=K.map(t=>hazard(cam,sight,R,t)),clear=[];
  let blockedWitness=A.find(Boolean)??null;
  for(let i=1;i<K.length;i++){
    const a=K[i-1],b=K[i],x=hazard(cam,sight,R,(a+b)/2);
    if(x){blockedWitness??=x;continue;}
    const preceding=clear.at(-1);
    if(preceding&&Math.abs(a-preceding[1])<tTol&&!A[i-1]){
      preceding[1]=b;preceding[3]=A[i];
    }else clear.push([a,b,A[i-1],A[i]]);
  }
  const whole=Math.abs(Math.abs(R.sweep)-tau)<1e-11;
  if(whole&&clear.length>1&&clear[0][0]===0&&clear.at(-1)[1]===1&&!A[0]&&!A.at(-1)){
    const first=clear.shift(),last=clear.pop();
    clear.push([last[0],1+first[1],last[2],first[3]]);
  }
  const trim=trimDeg*rad/Math.abs(R.sweep),out=[];
  for(const [a,b,aa,bb] of clear){
    const g=a+(aa?trim:0),h=b-(bb?trim:0);
    if(g>=h)continue;
    if(hazard(cam,sight,R,g)||hazard(cam,sight,R,h)||hazard(cam,sight,R,(g+h)/2))continue;
    const theta=R.start+R.sweep*g,safeSpan=(h-g)*Math.abs(R.sweep)/rad;
    const safeTppb=[Math.ceil(g*1e9+.1),Math.floor(h*1e9-.1)];
    out.push({fraction:[g,h],safeTppb:safeTppb[0]<=safeTppb[1]?safeTppb:null,
      startDeg:mod(theta,tau)/rad,spanDeg:safeSpan,direction:R.sweep>0?'ccw':'cw',crossesAuthoredSeam:h>1+tTol,
      fromBoundary:aa?.type??null,toBoundary:bb?.type??null});
  }
  return {clear:out,boundaryCount:K.length,blockedWitness};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('orbitSweep: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function names(x,lo,hi,label){
    const o=fields(x,null,label),ids=Object.keys(o).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple names');
    return {o,ids};
  }
  function xyz(v,lim,label){need(tuple(v,3,-lim,lim),label+' needs bounded XYZ');return copy(v);}
  function plan(input){
    const {subject,rings,blockers={},safe=[.05,.05,.95,.95],cameraClearanceM=0,sightPadM=0,minArcDeg=15,trimDeg=.02}=
      fields(input,['subject','rings','blockers','safe','cameraClearanceM','sightPadM','minArcDeg','trimDeg'],'plan');
    const {pos,radiusM}=fields(subject,['pos','radiusM'],'subject'),target=xyz(pos,10000,'subject position');
    need(num(radiusM,0,25),'subject radius must be 0..25 m');
    need(tuple(safe,4,0,1)&&num(cameraClearanceM,0,10)&&num(sightPadM,0,10)&&
      num(minArcDeg,.001,360)&&num(trimDeg,1e-6,2),'invalid safe rect, clearance, minimum arc or trim');
    const rect=copy(safe);
    need(rect[0]<.5&&rect[2]>.5&&rect[1]<.5&&rect[3]>.5,'safe rect needs an interior centered subject');
    const B=names(blockers,0,12,'blockers'),R=names(rings,1,8,'rings');
    const boxes=B.ids.map(id=>{
      const b=fields(B.o[id],['min','max','frame'],id+' blocker'),f=fields(b.frame,['pos','rot'],id+' frame');
      const min=xyz(b.min,100,id+' min'),max=xyz(b.max,100,id+' max');
      need(min.every((v,k)=>max[k]-v>=.001),id+' increasing local bounds required');
      return {id,min,max,frame:{pos:xyz(f.pos,10000,id+' pos'),...axesFromRotation(xyz(f.rot,360,id+' rot'))}};
    });
    const cam=boxes.map(b=>pad(b,cameraClearanceM,target)),sight=boxes.map(b=>pad(b,radiusM+sightPadM,target));
    const records=new Map(),picks=[];
    for(const id of R.ids){
      const {radiusM:r,heightM:h,fov,aspect,startDeg,sweepDeg}=fields(R.o[id],
        ['radiusM','heightM','fov','aspect','startDeg','sweepDeg'],id+' ring');
      need(num(r,.05,480)&&num(h,-250,250)&&num(fov,10,130)&&num(aspect,.4,4)&&num(startDeg,-360,360)&&
        num(sweepDeg,-360,360)&&Math.abs(sweepDeg)>=.001,id+' needs bounded ring, lens and nonzero sweep');
      const q={id,radius:r,height:h,fov,aspect,start:mod(startDeg*rad,tau),sweep:sweepDeg*rad};
      const d=Math.hypot(r,h),a=radiusM<d?radiusM/Math.sqrt(d*d-radiusM*radiusM):Infinity;
      const v=a/(2*Math.tan(fov*rad/2)),u=v/aspect,
        sphereRect=Number.isFinite(u)?[.5-u,.5-v,.5+u,.5+v]:null;
      const failDepth=d-radiusM<.05||d+radiusM>500;
      const failFrame=!sphereRect||sphereRect.some((k,i)=>i<2?k<rect[i]:k>rect[i]);
      if(failDepth||failFrame){
        records.set(id,{id,sphereRect,clear:[],blockedWitness:{type:failDepth?'sphere-depth':'sphere-frame'},boundaryCount:0});
        continue;
      }
      const C=cam.map(b=>bind(b,q)),S=sight.map(b=>bind(b,q)),values=search(q,C,S,trimDeg);
      const full={id,sphereRect,...values};
      records.set(id,full);
      for(const a of values.clear)if(a.spanDeg+1e-9>=minArcDeg)picks.push({ring:q,arc:a,sphereRect});
    }
    picks.sort((a,b)=>b.arc.spanDeg-a.arc.spanDeg||a.ring.id.localeCompare(b.ring.id)||
      a.arc.fraction[0]-b.arc.fraction[0]);
    const q=picks[0],brief=[...records.values()].map(({clear,...v})=>({
      ...structuredClone(v),clear:structuredClone(clear.slice(0,6)),intervalCount:clear.length,omitted:Math.max(0,clear.length-6),
    }));
    const out={...flags,state:q?'planned':'blocked',rings:brief,
      ...(q?{choice:{ring:q.ring.id,...structuredClone(q.arc),sphereRect:[...q.sphereRect]}}:
        {reason:brief.some(v=>v.intervalCount)?'minimum-clear-arc':'no-clear-arc'})};
    saved.set(out,{target,records,choice:q});return out;
  }

  function arcs(p,id){
    const q=saved.get(p);need(q,'arcs requires the original orbitSweep plan');
    const r=q.records.get(id);need(r,'arcs needs a declared ring');
    return {...flags,state:'modeled',...structuredClone(r)};
  }
  function frame(p,progress01){
    const q=saved.get(p);need(q?.choice,'frame requires the original successful orbitSweep plan');
    need(num(progress01,0,1),'progress01 must be normalized');
    const {ring:R,arc,sphereRect}=q.choice,[a,b]=arc.fraction,t=a+(b-a)*progress01,theta=R.start+R.sweep*t;
    const offset=[R.radius*Math.cos(theta),R.radius*Math.sin(theta),R.height],
      pos=q.target.map((x,i)=>x+offset[i]),yaw=Math.atan2(offset[0],-offset[1])/rad,pitch=Math.atan2(-R.height,R.radius)/rad;
    return {...flags,state:'modeled',progress01,thetaDeg:mod(theta,tau)/rad,
      view:{pos,rotDeg:[pitch,0,yaw],fov:R.fov},sphereRect:[...sphereRect]};
  }
  return {globals:{orbitSweep:{plan,frame,arcs}}};
}
