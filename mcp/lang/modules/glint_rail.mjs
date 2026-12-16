// Finite authored glint footprints on an emitter rail. No rendered or game light.
import {isProxy} from 'node:util/types';

const tags=['glossy highlight','reflection staging','glint','finite emitter','specular cone','light rail','negative control'];
const ex=`const p=glintRail.plan({views:{shot:{eye:[0,-5,2]}},
  patches:{
    hero:{view:"shot",pos:[0,0,2],normal:[0,-1,0],mode:"inside",angleDeg:19},
    control:{view:"shot",pos:[.42,0,2],normal:[0,-1,0],mode:"outside",angleDeg:8}
  },
  rails:{front:{from:[-5,-4,2],to:[5,-4,2]}},
  radiusM:.3,reserveM:.2
});`;
export const api=[{
  name:'glintRail.plan',sig:'glintRail.plan({views,patches,rails,radiusM=0,reserveM=0})',
  returns:'{state:"planned"|"blocked",source,rails,choice?,executed:false,visualConfirmed:null}',
  required:['state','source','rails','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Solve continuous positions along authored light rails. A spherical emitter footprint must lie entirely inside hero reflection cones and outside protected control cones. Intersect finite cone, sidedness and distance conditions across views. No real appearance, scene visibility, or game light control. See docs/glint-rail.md.',
},{
  name:'glintRail.at',sig:'glintRail.at(originalPlan,railId,t)',
  returns:'{state:"modeled",center,patches,withinGoals,visualConfirmed:null}',
  required:['state','patches','withinGoals','visualConfirmed'],tags,example:ex+'return glintRail.at(p,"front",.5)',
  summary:'Offline. Probe an exact fractional rail position, even on a blocked rail. Reports signed cone margins in metres and the range of modeled angular departures over the entire emitter footprint.',
},{
  name:'glintRail.intervals',sig:'glintRail.intervals(originalPlan,railId)',
  returns:'{state:"modeled",rail,allowed,intervalCount,visualConfirmed:null}',
  required:['state','allowed','visualConfirmed'],tags,example:ex+'return glintRail.intervals(p,"front")',
  summary:'Offline. Return all eligible source-centre intervals on one declared rail, including portable inward bounds, even if the global reserve prevented a choice.',
}];

const flags={source:'authored-glint-cones',executed:false,visualConfirmed:null,runtimeLights:null,
  limits:'Ideal mirror direction at supplied points and spherical source envelope only. No shadows, glossy lobe, material response, measured highlights, actual scene geometry or game settings.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length===n&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const norm=x=>Math.hypot(...x),rad=Math.PI/180,edgeTol=1e-8,rootTol=1e-11;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,n)=>a.map(v=>v*n);
const shift=(a,b,n)=>a.map((v,i)=>v+b[i]*n);
const plus=(a,b,n=1)=>a.map((v,i)=>v+b[i]*n);
const square=([a,b])=>[a*a,2*a*b,b*b];
const sqvec=(a,b)=>[dot(a,a),2*dot(a,b),dot(b,b)];
const adj=(v,n)=>[v[0]+n,...v.slice(1)];
const pscale=(v,n)=>v.map(x=>x*n);

function roots([c,b,a]) {
  const size=Math.max(1,Math.abs(a),Math.abs(b),Math.abs(c));
  if(Math.abs(a)<=size*1e-14)return Math.abs(b)<=size*1e-14?[]:[-c/b];
  const d=b*b-4*a*c,dTol=(b*b+Math.abs(4*a*c))*1e-14;
  if(d< -dTol)return [];
  if(Math.abs(d)<=dTol)return [-b/(2*a)];
  const p=-.5*(b+(b<0?-1:1)*Math.sqrt(d));
  return p===0?[-b/(2*a)]:[p/a,c/p];
}
function quadraticBoundary(q,R,r) {
  const v=sub(R.from,q.pos),d=R.travel,
    along=[dot(v,q.mirror),dot(d,q.mirror)],
    off2=sqvec(cross(v,q.mirror),cross(d,q.mirror)),D=sqvec(v,d);
  const a=adj(pscale(along,q.sin),q.mode==='inside'?-r:r);
  const lateral=pscale(off2,q.cos*q.cos);
  const dist=[adj(D,-((q.range[0]+r)**2)),adj(D,-(Math.max(0,q.range[1]-r)**2))];
  const side=[dot(v,q.normal)-r,dot(d,q.normal),0];
  const common=[...dist,side];
  if(q.mode==='inside')return common.concat([[...a,0],plus(square(a),lateral,-1)]);
  // Outside can be decided by the cone flank, or by apex distance if
  // the closest generator projection lies behind that cone's vertex.
  const generator=plus(pscale(square(along),q.cos*q.cos),pscale(off2,q.sin*q.sin),-1);
  return common.concat([[...a,0],plus(lateral,square(a),-1),[...along,0],generator]);
}
function accuracy(q,center,r) {
  const v=sub(center,q.pos),d=norm(v),along=dot(v,q.mirror),off=norm(cross(v,q.mirror));
  const signed=q.mode==='inside'?along*q.sin-off*q.cos:
    along*q.cos+off*q.sin<=0?d:off*q.cos-along*q.sin;
  const front=dot(v,q.normal)-r,dMin=d-r-q.range[0],dMax=q.range[1]-d-r;
  const optional=[['cone',signed-r],['facing',front],['near',dMin],['far',dMax]];
  const least=optional.reduce((a,b)=>b[1]<a[1]?b:a);
  const departure=Math.atan2(off,along),radius=d<=r?null:Math.asin(r/d);
  return {mode:q.mode,coneAngleDeg:q.angleDeg,
    departureDeg:departure/rad,angularHalfDeg:radius===null?null:radius/rad,
    angularRangeDeg:radius===null?null:[Math.max(0,departure-radius)/rad,Math.min(Math.PI,departure+radius)/rad],
    distanceM:d,coneMarginM:signed-r,sideMarginM:front,limit:least[0],marginM:least[1],
    within:least[1]>=-edgeTol,mirrorRay:[...q.mirror]};
}
function inspect(P,ids,R,t,r){
  const center=shift(R.from,R.travel,t),patches=values(ids,id=>accuracy(P[id],center,r));
  const k=ids.reduce((a,b)=>patches[b].marginM<patches[a].marginM?b:a);
  return {center,t,patches,withinGoals:patches[k].within,witness:{patch:k,edge:patches[k].limit,marginM:patches[k].marginM}};
}
function partition(P,ids,R,r) {
  const cut=[0,1];
  for(const id of ids) for(const b of quadraticBoundary(P[id],R,r))
    for(const t of roots(b)) if(t>0&&t<1)cut.push(t);
  cut.sort((a,b)=>a-b);
  const keys=cut.filter((x,i)=>i===0||x-cut[i-1]>rootTol);
  if(keys.at(-1)!==1)keys.push(1);
  const found=[];let nearest=null;
  function one(t,a,b){
    const q=inspect(P,ids,R,t,r);
    if(q.withinGoals)found.push([a,b]);
    else if(!nearest||q.witness.marginM>nearest.marginM)nearest={t,...q.witness};
  }
  for(const [i,t] of keys.entries()){
    if(i>0)one((keys[i-1]+t)/2,keys[i-1],t);
    one(t,t,t);
  }
  found.sort((a,b)=>a[0]-b[0]);
  const intervals=[];
  for(const row of found){
    if(intervals.length&&row[0]<=intervals.at(-1)[1]+rootTol)
      intervals.at(-1)[1]=Math.max(intervals.at(-1)[1],row[1]);
    else intervals.push(row);
  }
  return {intervals,nearest,boundaryCount:keys.length};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('glintRail: '+why);};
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
  function unit(v,label){const d=norm(v);need(d>.000001,label+' must be nonzero');return scale(v,1/d);}
  function plan(input) {
    const {views,patches,rails,radiusM=0,reserveM=0}=
      fields(input,['views','patches','rails','radiusM','reserveM'],'plan');
    need(num(radiusM,0,20)&&num(reserveM,0,200),'need emitter radius 0..20 m and adjustment reserve 0..200 m');
    const V=names(views,1,8,'views'),P=names(patches,1,12,'patches'),R=names(rails,1,8,'rails');
    const eyes=values(V.ids,id=>xyz(fields(V.o[id],['eye'],id+' view').eye,10000,id+' eye'));
    const parsed=values(P.ids,k=>{
      const {view,pos,normal,mode,angleDeg,rangeM=[.05,500]}=fields(P.o[k],['view','pos','normal','mode','angleDeg','rangeM'],k+' patch');
      need(V.ids.includes(view)&&(mode==='inside'||mode==='outside')&&num(angleDeg,.1,89)&&tuple(rangeM,2,.05,500),
        k+' needs defined view, inside/outside, angle .1..89° and range .05..500 m');
      const p=xyz(pos,10000,k+' pos'),n=unit(xyz(normal,100,k+' normal'),k+' normal'),range=copy(rangeM);
      const eye=unit(sub(eyes[view],p),k+' direction to eye'),mu=dot(n,eye);
      need(mu>1e-6&&range[0]<range[1],k+' face must face the eye with increasing distance limits');
      const mirror=sub(scale(n,2*mu),eye);
      return {pos:p,normal:n,mirror,mode,angleDeg,cos:Math.cos(angleDeg*rad),sin:Math.sin(angleDeg*rad),range};
    });
    const rr=values(R.ids,id=>{
      const e=fields(R.o[id],['from','to'],id+' rail'),from=xyz(e.from,10000,id+' start'),
        to=xyz(e.to,10000,id+' finish'),travel=sub(to,from),length=norm(travel);
      need(num(length,.001,2000),id+' rail span must be .001..2000 m');
      return {from,travel,length};
    });
    const found=[],reports=R.ids.map(id=>{
      const r=rr[id],p=partition(parsed,P.ids,r,radiusM);
      const arcs=p.intervals.map(([a,b])=>{
        const halfM=(b-a)*r.length/2,centerT=(a+b)/2;
        if(halfM+edgeTol>=reserveM)found.push({id,centerT,halfM});
        const inward=[Math.ceil(a*1e9+.1),Math.floor(b*1e9-.1)];
        return {t:[a,b],lengthM:2*halfM,safeTppb:inward[0]<=inward[1]?inward:null};
      });
      return {id,lengthM:r.length,allowed:arcs,boundaryCount:p.boundaryCount,blockedWitness:p.nearest};
    });
    found.sort((a,b)=>b.halfM-a.halfM||a.id.localeCompare(b.id)||a.centerT-b.centerT);
    const chosen=found[0],q=chosen?inspect(parsed,P.ids,rr[chosen.id],chosen.centerT,radiusM):null,
      choice=q?.withinGoals?{id:chosen.id,reserveM:chosen.halfM,...q}:null;
    const out={...flags,state:choice?'planned':'blocked',radiusM,requiredReserveM:reserveM,
      rails:reports.map(o=>({...structuredClone(o),allowed:structuredClone(o.allowed.slice(0,6)),
        intervalCount:o.allowed.length,omitted:Math.max(0,o.allowed.length-6)})),
      ...(choice?{choice}:{reason:chosen?'numeric-recheck':reports.some(r=>r.allowed.length)?'adjustment-reserve':'no-eligible-rail'})};
    saved.set(out,{R:rr,P:parsed,ids:P.ids,radiusM,
      reports:new Map(reports.map(o=>[o.id,o]))});return out;
  }

  function at(original,id,t){
    const q=saved.get(original);need(q,'at requires the original glintRail plan');
    need(nm(id)&&Object.hasOwn(q.R,id)&&num(t,0,1),'need a declared rail and fractional t in 0..1');
    return {...flags,state:'modeled',id,...inspect(q.P,q.ids,q.R[id],t,q.radiusM)};
  }
  function intervals(original,id){
    const q=saved.get(original);need(q,'intervals requires the original glintRail plan');
    const o=q.reports.get(id);need(o,'intervals needs a declared rail');
    return {...flags,state:'modeled',rail:id,intervalCount:o.allowed.length,allowed:structuredClone(o.allowed)};
  }
  return {globals:{glintRail:{plan,at,intervals}}};
}
