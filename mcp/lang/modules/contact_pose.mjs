// Static shared-root contact pose for supplied fictional landmark geometry.
import {isProxy} from 'node:util/types';
const tags=['contact pose','pelvis solve','two hands','feet locked','static support','inverse kinematics','body placement','offline pose'];
const example='const p=contactPose.plan({body:{min:[-.1,-.12,.8],max:[.28,.13,1.08],prefer:[0,0,1],yawsDeg:[0,20],preferYawDeg:0},contacts:{leftFoot:{lengthsM:[.52,.52],offset:[-.15,0,0],pole:[0,1,0],mark:[-.16,0,0],sole:{halfM:[.11,.16]}},rightFoot:{lengthsM:[.52,.52],offset:[.15,0,0],pole:[0,1,0],mark:[.16,0,0],sole:{halfM:[.11,.16]}},rightHand:{lengthsM:[.36,.34],offset:[.23,0,.49],pole:[0,-1,0],mark:[.66,.25,1.11]}},support:{marginM:.025}});';
export const api=[
  {name:'contactPose.plan',tags,sig:'contactPose.plan({body,contacts,support={},resolutionM=.003,optimalGapM=.004,budget=6000})',required:['state','search','executed'],
    returns:'{state,reason?,body?,search,support?,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Search one shared body pose for two to four exact virtual hand/foot marks using supplied two-link geometry, support soles, bend poles, flex and a model centre-of-mass offset. Continuous translation domain and discrete authored yaws. No rig lookup or game calls. See docs/contact-pose.md.',example:example+'\nreturn p;'},
  {name:'contactPose.inspect',tags,sig:'contactPose.inspect(originalPlan)',required:['state','body','contacts','executed'],
    returns:'{state,body,contacts,support,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Inspect shoulder/hip roots, modeled knee or elbow locations, exact tips, and modeled support/clearance margins for an original successful plan.',example:example+'\nreturn p.state==="planned"?contactPose.inspect(p):p;'},
  {name:'contactPose.hold',tags,sig:'contactPose.hold(originalPlan,durationS)',required:['state','limbPlan','executed'],
    returns:'{state,limbPlan,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Export the same modeled fixed pose as an input to limb.plan for a virtual hold. Rotate supplied local offsets and bend poles into the selected world orientation. Does not play a pose.',example:example+'\nreturn p.state==="planned"?limb.plan(contactPose.hold(p,1).limbPlan):p;'},
];

export const checks=[{name:'a virtual actor holds all authored contact marks from one body root',
  code:example+'\nreturn p.state==="planned" && limb.plan(contactPose.hold(p,1).limbPlan).state==="planned" && p.runtimeContact===null;'}];

const EPS=1e-8, POINT_EPS=1e-10, RAD=Math.PI/180;
const number=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s), dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0), norm=a=>Math.hypot(...a);
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), unit=a=>mul(a,1/norm(a));
const rotate=([x,y,z],yaw)=>[x*Math.cos(yaw)-y*Math.sin(yaw),x*Math.sin(yaw)+y*Math.cos(yaw),z];
const shortest=v=>((v+180)%360+360)%360-180;
const round=n=>Math.round(n*1e8)/1e8||0, vec=a=>a.map(round);
const scope=()=>({source:'provided-virtual-pose',executed:false,visualConfirmed:null,runtimeContact:null,worldBalance:null});
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

function hull(points) {
  const clean=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const side=rows=>{
    const f=[];
    for(const p of rows){
      while(f.length>=2&&cross(f.at(-2),f.at(-1),p)<=1e-13)f.pop();
      f.push(p);
    }
    return f.slice(0,-1);
  };
  return [...side(clean),...side([...clean].reverse())];
}
const closest=(p,lo,hi)=>p.map((v,i)=>clamp(v,lo[i],hi[i]));
const centre=(lo,hi)=>lo.map((x,i)=>(x+hi[i])/2);
function bestDot(lo,hi,n,max) {
  return n.reduce((z,a,i)=>z+a*((a>=0)===max?hi[i]:lo[i]),0);
}
function constrict(lo,hi,frame) {
  for(const s of frame.planes){
    if(bestDot(lo,hi,s.n,true)<s.c-EPS)return {why:'support-outside',contact:null};
  }
  for(const l of frame.limbs) {
    const near=norm(sub(closest(l.center,lo,hi),l.center)),
      far=norm(l.center.map((v,i)=>Math.max(Math.abs(v-lo[i]),Math.abs(v-hi[i]))));
    if(near>l.maxReach+EPS)return {why:'insufficient-reach',contact:l.id};
    if(far<l.minReach-EPS)return {why:'too-folded',contact:l.id};
    const bias=dot(l.center,l.pole);
    const q0=bias-bestDot(lo,hi,l.pole,true),q1=bias-bestDot(lo,hi,l.pole,false);
    const minAbs=Math.max(q0,-q1,0);
    if(minAbs>l.maxAlign*far+EPS)return {why:'unstable-bend-pole',contact:l.id};
  }
  return null;
}
function membership(body,frame) {
  const m=Math.min(...frame.planes.map(s=>dot(body,s.n)-s.c));
  if(m<-EPS)return {why:'support-outside',contact:null};
  for(const l of frame.limbs) {
    const dir=sub(l.center,body),d=norm(dir);
    if(d>l.maxReach+POINT_EPS)return {why:'insufficient-reach',contact:l.id};
    if(d<l.minReach-POINT_EPS||d<=1e-8)return {why:'too-folded',contact:l.id};
    if(Math.abs(dot(dir,l.pole))>l.maxAlign*d+POINT_EPS*d)return {why:'unstable-bend-pole',contact:l.id};
  }
  return null;
}
class Heap{
  data=[];
  static before(a,b){return a.lower<b.lower||a.lower===b.lower&&a.order<b.order;}
  put(a) {
    const q=this.data;let i=q.length;q.push(a);
    while(i>0){
      const p=(i-1)>>1;if(!Heap.before(a,q[p]))break;
      q[i]=q[p];i=p;
    }
    q[i]=a;
  }
  take() {
    const q=this.data,p=q[0],x=q.pop();if(!q.length)return p;
    let i=0;
    for(;;){
      let j=2*i+1;if(j>=q.length)break;
      if(j+1<q.length&&Heap.before(q[j+1],q[j]))j++;
      if(!Heap.before(q[j],x))break;
      q[i]=q[j];i=j;
    }
    q[i]=x;return p;
  }
}
function attach(m,yawDeg) {
  const yaw=yawDeg*RAD, com=rotate([...m.com,0],yaw);
  const planes=m.edges.map(e=>({n:e.n,c:e.edge+m.margin-dot(e.n,com)}));
  const limbs=m.contacts.map(l=>{
    const off=rotate(l.offset,yaw), pole=rotate(l.pole,yaw);
    return {...l,off,pole,center:sub(l.mark,off)};
  });
  return {yawDeg,planes,limbs,com,penalty:Math.abs(shortest(yawDeg-m.preferYaw))*m.yawCost};
}
function solution(m) {
  const frames=m.yaws.map(y=>attach(m,y)), heap=new Heap(), reject=new Map();
  let examined=0,pruned=0,samples=0,depthLimited=0,ordinal=0;
  let best=null,missed=Infinity,proof=Infinity;
  function rejected(q) {
    const k=q.why+(q.contact?':'+q.contact:'');
    reject.set(k,(reject.get(k)??0)+1);
  }
  function addBox(lo,hi,frame) {
    const fail=constrict(lo,hi,frame);
    if(fail){pruned++;rejected(fail);return;}
    heap.put({lo,hi,frame,lower:norm(sub(m.prefer,closest(m.prefer,lo,hi)))+frame.penalty,order:ordinal++});
  }
  frames.forEach(f=>addBox(m.lo,m.hi,f));
  while(heap.data.length&&examined<m.budget) {
    const q=heap.take();
    if(best&&q.lower>=best.cost-m.gap-EPS){proof=Math.min(proof,q.lower);break;}
    examined++;
    const close=closest(m.prefer,q.lo,q.hi), middle=centre(q.lo,q.hi);
    for(const p of close.every((x,i)=>x===middle[i])?[close]:[close,middle]){
      samples++;
      if(membership(p,q.frame))continue;
      const cost=norm(sub(m.prefer,p))+q.frame.penalty;
      if(!best||cost<best.cost-EPS)best={p,frame:q.frame,cost};
    }
    if(best&&q.lower>=best.cost-m.gap-EPS){proof=Math.min(proof,q.lower);continue;}
    const size=sub(q.hi,q.lo), max=Math.max(...size), axis=size.indexOf(max);
    if(max<=m.resolution) {
      // A missed neighbourhood is not a continuous infeasibility proof.
      if(max>0){depthLimited++;missed=Math.min(missed,q.lower);}
      else{
        const fail=membership(close,q.frame);
        if(fail){pruned++;rejected(fail);}
      }
      continue;
    }
    const a=[...q.hi],b=[...q.lo];
    a[axis]=middle[axis];b[axis]=middle[axis];
    addBox(q.lo,a,q.frame);addBox(b,q.hi,q.frame);
  }
  const floor=Math.min(proof,missed,heap.data[0]?.lower??Infinity,best?.cost??Infinity);
  const search={examined,pruned,samples,depthLimited,remaining:heap.data.length,
    lowerCostM:Number.isFinite(floor)?Math.floor(floor*1e8)/1e8:null,
    rejections:Object.fromEntries([...reject].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])))};
  const uncertain=depthLimited>0||(examined>=m.budget&&heap.data.length>0);
  return {best,search,uncertain,gap:best?Math.max(0,best.cost-floor):null};
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const fail=why=>{throw new GtaError('contactPose: '+why);};
  function clone(v,b={left:3000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>80||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');
        return clone(desc[i].value,b,d+1);
      });
    }
    if(Object.getPrototypeOf(v)!==null&&Object.getPrototypeOf(Object.getPrototypeOf(v))!==null)fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);
      out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!number(v,a,b))fail('invalid '+label);return v;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);
    return v;
  }
  function parse(raw){
    const q=clone(raw),{body:b,contacts:c,support:s={}}=q;
    fields(q,['body','contacts','support','resolutionM','optimalGapM','budget'],'spec');
    fields(b,['min','max','prefer','yawsDeg','preferYawDeg','yawCostMPerDeg'],'body');
    fields(s,['comOffsetM','marginM'],'support');
    const lo=tuple(b.min,3,-250,250,'body min'),hi=tuple(b.max,3,-250,250,'body max'),
      prefer=tuple(b.prefer,3,-250,250,'body preference');
    if(!lo.every((a,i)=>a<=hi[i]&&hi[i]-a<=5))fail('provide ordered body bounds up to 5 m wide');
    if(!Array.isArray(b.yawsDeg)||b.yawsDeg.length<1||b.yawsDeg.length>16||b.yawsDeg.some(y=>!number(y,-360,360)))fail('provide 1–16 allowed body yaw angles');
    const yaws=b.yawsDeg.map(shortest);
    if(new Set(yaws.map(round)).size!==yaws.length)fail('yaw alternatives duplicate after wrapping');
    const margin=bounded(s.marginM??.025,0,.5,'support margin'),com=tuple(s.comOffsetM??[0,0],2,-1,1,'COM offset');
    const names=plain(c)?Object.keys(c).sort():[];
    if(names.length<2||names.length>4||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('provide 2–4 distinct contacts');
    const support=[],upZ=[];
    const contacts=names.map(k=>{
      const l=c[k];fields(l,['lengthsM','offset','pole','mark','flexDeg','minPoleAngleDeg','sole'],'contact '+k);
      const lengths=tuple(l.lengthsM,2,.02,3,'lengths '+k),
        offset=tuple(l.offset,3,-3,3,'offset '+k), src=tuple(l.pole,3,-5,5,'pole '+k),
        mark=tuple(l.mark,3,-250,250,'mark '+k),flex=tuple(l.flexDeg??[5,155],2,.25,179.75,'flex '+k);
      if(flex[0]>flex[1]||norm(src)<1e-8)fail('invalid bend geometry '+k);
      const poleAngle=bounded(l.minPoleAngleDeg??8,1,89,'pole angle '+k);
      const reach=a=>Math.hypot(lengths[0]-lengths[1],2*Math.sqrt(lengths[0]*lengths[1])*Math.cos(.5*a*RAD));
      if(l.sole!==undefined){
        fields(l.sole,['halfM','yawDeg'],'sole '+k);
        const [u,v]=tuple(l.sole.halfM,2,.025,.5,'sole half-size '+k), y=bounded(l.sole.yawDeg??0,-360,360,'sole yaw '+k);
        const corners=[[-u,-v],[-u,v],[u,-v],[u,v]].map(([x,y0])=>{
          const p=add(mark,rotate([x,y0,0],y*RAD));return p.slice(0,2);
        });
        upZ.push(mark[2]);support.push(...corners);
      }
      return {id:k,lengths,offset,pole:unit(src),mark,flex,poleAngle,minReach:reach(flex[1]),
        maxReach:reach(flex[0]),maxAlign:Math.cos(poleAngle*RAD)};
    });
    if(upZ.length<1||upZ.length>2||upZ.some(z=>Math.abs(upZ[0]-z)>EPS))fail('choose one or two co-level supporting soles');
    const polygon=hull(support);
    const edges=polygon.map((a,i)=>{
      const b=polygon[(i+1)%polygon.length], dx=b[0]-a[0],dy=b[1]-a[1],n=unit([-dy,dx,0]);
      return {n,edge:n[0]*a[0]+n[1]*a[1]};
    });
    const budget=bounded(q.budget??6000,1,16000,'budget');if(!Number.isInteger(budget))fail('budget must be integer');
    return {lo,hi,prefer,yaws,contacts,edges,polygon,supportZ:upZ[0],margin,com,budget,
      preferYaw:bounded(b.preferYawDeg??0,-360,360,'preferred yaw'),
      yawCost:bounded(b.yawCostMPerDeg??.002,0,.05,'yaw penalty'),
      resolution:bounded(q.resolutionM??.003,.0001,.05,'resolution'),
      gap:bounded(q.optimalGapM??.004,.00001,.03,'preference gap')};
  }
  function plan(raw){
    const m=parse(raw),{best,search,uncertain,gap}=solution(m);
    if(!best)return {state:uncertain?'inconclusive':'blocked',
      reason:uncertain?'bounded-search-did-not-find-a-pose':'model-domains-excluded',search,...scope()};
    const body={position:vec(best.p),yawDeg:best.frame.yawDeg};
    const result={state:'planned',body,search,preference:{costM:round(best.cost),gapUpperM:Math.ceil(gap*1e8)/1e8,
      withinRequestedGap:gap<=m.gap+EPS, yawChoices:m.yaws.length},...scope()};
    originals.set(result,{m,best});
    return result;
  }
  function get(p){const v=originals.get(p);if(!v)fail('use the original successful result in one invocation');return v;}
  function inspect(p) {
    const {m,best:{p:body,frame}}=get(p);
    const com=add(body,frame.com),edgeMargin=Math.min(...m.edges.map(e=>dot(com,e.n)-e.edge));
    const contacts=Object.fromEntries(frame.limbs.map(l=>{
      const root=add(body,l.off),d=sub(l.mark,root), dist=norm(d),ax=unit(d);
      const bend=unit(sub(l.pole,mul(ax,dot(ax,l.pole)))),[a,b]=l.lengths;
      const along=(a*a-b*b+dist*dist)/(2*dist), off=Math.sqrt(Math.max(0,a*a-along*along));
      const joint=add(root,add(mul(ax,along),mul(bend,off)));
      const flex=Math.acos(clamp((dist*dist-a*a-b*b)/(2*a*b),-1,1))/RAD;
      const poleAngle=Math.acos(clamp(Math.abs(dot(ax,l.pole)),0,1))/RAD;
      return [l.id,{root:vec(root),joint:vec(joint),tip:vec(l.mark),distanceM:round(dist),
        flexDeg:round(flex),poleAngleDeg:round(poleAngle),reachMarginM:round(Math.min(dist-l.minReach,l.maxReach-dist))}];
    }));
    return {state:'modeled',body:{position:vec(body),yawDeg:frame.yawDeg},contacts,support:{projectedCom:vec([com[0],com[1],m.supportZ]),
      soleHullXY:m.polygon.map(vec),edgeMarginM:round(edgeMargin),requiredMarginM:m.margin},...scope()};
  }
  function hold(p,t) {
    const {best:{p:body,frame}}=get(p);
    bounded(t,.05,30,'hold duration');
    const limbs=Object.fromEntries(frame.limbs.map(l=>[l.id,{lengthsM:[...l.lengths],offset:[...l.off],pole:[...l.pole],
      flexDeg:[...l.flex],minPoleAngleDeg:l.poleAngle,holds:[{id:'mark',fromS:0,toS:t,target:[...l.mark]}]}]));
    const limbPlan={durationS:t,bodyTracks:[{id:'sharedBody',keys:[[0,[...body]],[t,[...body]]]}],limbs};
    return {state:'authored',limbPlan,...scope()};
  }
  return {globals:{contactPose:{plan,inspect,hold}}};
}
