// Identify a fictional rigid one-DOF joint from separate supplied pose reads.
import {isProxy} from 'node:util/types';

const ex=`const rows=[0,24,48,72,16,61].map((deg,i)=>({
  startMs:i*100,endMs:i*100+10,
  poses:{gate:{pos:[Math.cos(deg*Math.PI/180),Math.sin(deg*Math.PI/180),.5],rotDeg:[0,0,deg]}}
}));
return rig.identify({frames:rows,part:"gate",checks:[4,5]});`;
export const api=[{
  name:'rig.identify',
  sig:'rig.identify({frames,part,parent?,checks,limits?,start?,limit?})',
  returns:'{state:"identified"|"blocked"|"inconclusive",source,executed:false,rigPart,mechanism,models,rows,next,worldClearance:null}',
  required:['state','source','executed','rigPart','models','rows','worldClearance'],
  tags:['joint discovery','identify hinge','identify slider','observed prop motion','rig','pivot','axis','system identification','parent relative'],
  summary:'Offline. Infer one rigid hinge or slider from supplied ordered part/parent pose brackets, with independent held-out states and observability/fidelity gates. Hinge pivot is a gauged point on the fitted axis line, not a physical bearing. Copies exact stage-local draft geometry only after portable precision replay; no game lookup, attachment, clock proof or control. See docs/rig-identification.md.',
  example:ex,
}];
export const checks=[{name:'a supplied gate trace identifies a hinge with a held-out swing',
  code:ex.replace('return rig.identify','const r=rig.identify')+
    '\nreturn r.state==="identified" && r.mechanism==="hinge" && r.rigPart.joint.pivot[2]===.5 && r.executed===false;',
}];

const rad=Math.PI/180, epsilon=1e-8, maxCoord=1e5;
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), len=a=>Math.hypot(...a);
const clamp=x=>Math.max(-1,Math.min(1,x));
const norm=a=>mul(a,1/len(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const rnd=(x,p=5)=>+x.toFixed(p)||0, wire=x=>rnd(x,3);
const common=()=>({source:'provided',executed:false,visualConfirmed:null,worldClearance:null,semanticVerdict:null});
const axes=[[1,0,0],[0,1,0],[0,0,1]];
const diffAngle=(a,b)=>Math.abs(((a-b+540)%360+360)%360-180);

function qmul(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3);
  return [...add(add(mul(y,a[3]),mul(x,b[3])),cross(x,y)),a[3]*b[3]-dot(x,y)];
}
const inv=q=>[-q[0],-q[1],-q[2],q[3]];
const axisQ=(angle,axis)=>[...mul(axis,Math.sin(angle*rad/2)),Math.cos(angle*rad/2)];
const euler=([pitch,roll,yaw])=>norm(qmul(axisQ(yaw,axes[2]),qmul(axisQ(pitch,axes[0]),axisQ(roll,axes[1]))));
const deltaQ=(a,b)=>{const q=norm(qmul(a,inv(b)));return q[3]<0?mul(q,-1):q;};
const diffQ=(a,b)=>2*Math.acos(clamp(Math.abs(dot(a,b))))/rad;
function turn(q,p) {
  const x=q.slice(0,3), v=mul(cross(x,p),2);
  return add(p,add(mul(v,q[3]),cross(x,v)));
}
function angles(q) {
  const [a,b,c]=axes.map(v=>turn(q,v)), h=Math.hypot(b[0],b[1]);
  return [Math.atan2(b[2],h)/rad,h<1e-8?0:Math.atan2(-a[2],c[2])/rad,
    (h<1e-8?Math.atan2(a[1],a[0]):Math.atan2(-b[0],b[1]))/rad];
}
// Dominant uncentered axis through the declared rest state. Starting every
// coordinate direction avoids rejecting perfectly axis-aligned trajectories.
function principal(v) {
  const m=axes.map((_,i)=>axes.map((_,j)=>v.reduce((sum,z)=>sum+z[i]*z[j],0)));
  const total=m.reduce((sum,r,i)=>sum+r[i],0);
  if(total<1e-12)return null;
  let best=null;
  for(let u of axes) {
    for(let i=0;i<32;i++) {
      const t=m.map(row=>dot(row,u)), d=len(t);
      if(d<1e-12)break;
      u=mul(t,1/d);
    }
    const value=dot(u,m.map(row=>dot(row,u)));
    if(!best||value>best.value)best={u,value};
  }
  const main=best.u.reduce((i,x,j)=>Math.abs(x)>Math.abs(best.u[i])+1e-10?j:i,0);
  return {axis:best.u[main]<0?mul(best.u,-1):best.u,purity:Math.min(1,best.value/total)};
}
function amount(m,z) {
  if(m.kind==='slider')return dot(sub(z.p,m.p),m.axis);
  const q=deltaQ(z.q,m.q);
  return 2*Math.atan2(dot(q.slice(0,3),m.axis),q[3])/rad;
}
function compare(m,z,angleOrTravel) {
  if(m.kind==='slider')return {m:len(sub(add(m.p,mul(m.axis,angleOrTravel)),z.p)),deg:diffQ(m.q,z.q)};
  const q=axisQ(angleOrTravel,m.axis);
  return {m:len(sub(add(m.c,turn(q,sub(m.p,m.c))),z.p)),deg:diffQ(norm(qmul(q,m.q)),z.q)};
}
function spread(a,sep,distance) {
  // A deterministic lower bound on supported distinct states; only a small
  // count is needed. A repeated state or angle wrap is not a new control.
  const picked=[];
  for(const x of a)if(picked.every(z=>distance(x,z)>=sep-epsilon))picked.push(x);
  return picked.length;
}
function jointDraft(m) {
  const joint={kind:m.kind,axis:m.axis.map(wire),...(m.kind==='hinge'?{pivot:m.c.map(wire)}:{})};
  return {offset:m.p.map(wire),rotDeg:angles(m.q).map(wire),joint};
}
function fromDraft(d) {
  return {kind:d.joint.kind,axis:norm(d.joint.axis),c:d.joint.pivot,p:d.offset,q:euler(d.rotDeg)};
}
function measure(m,rows,roundedValue) {
  return rows.map(z=>{
    const value=roundedValue?wire(amount(m,z)):amount(m,z), e=compare(m,z,value);
    return {index:z.index,role:z.role,value,...e};
  });
}
function totals(rows) {
  const one=kind=>{
    const s=rows.filter(z=>z.role===kind);
    return {count:s.length,maxPositionM:rnd(Math.max(...s.map(x=>x.m))),
      maxRotationDeg:rnd(Math.max(...s.map(x=>x.deg)))};
  };
  return {fit:one('fit'),holdout:one('check')};
}

export function install({GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('rig identification: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');return d?.value;
  }
  function plain(o) {
    if(!o||typeof o!=='object'||Array.isArray(o)||isProxy(o))return false;
    const p=Object.getPrototypeOf(o);
    return p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null;
  }
  function record(o,names,where) {
    need(plain(o),'need a plain '+where+' record');
    const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function vector(v,max,why) {
    const a=array(v,3,3,why);need(a.every(t=>n(t,-max,max)),why);return a;
  }
  function identify(raw) {
    const {frames,part,parent,checks:c,limits={},start=0,limit=8}=
      record(raw,['frames','part','parent','checks','limits','start','limit'],'request');
    need(id(part)&&(parent===undefined||id(parent)&&parent!==part),'give distinct valid part and reference role labels');
    const source=array(frames,6,40,'need 6..40 independent pose reads');
    const checks=array(c,2,12,'withhold 2..12 check rows');
    need(checks.every(i=>int(i,1,source.length-1))&&new Set(checks).size===checks.length&&
      source.length-checks.length>=4,'withhold distinct nonrest rows; retain at least four fit rows');
    need(int(start,0,source.length)&&int(limit,1,12),'invalid result page');
    const {positionM=.035,rotationDeg=2.5,minSlideM=.1,minHingeDeg=18,minPurity=.94,maxPivotMPerM=4,maxReadMs=90}=
      record(limits,['positionM','rotationDeg','minSlideM','minHingeDeg','minPurity','maxPivotMPerM','maxReadMs'],'limits');
    need(n(positionM,.0001,2)&&n(rotationDeg,.01,35)&&n(minSlideM,.02,3)&&n(minHingeDeg,4,70)&&
      n(minPurity,.6,1)&&n(maxPivotMPerM,.2,25)&&n(maxReadMs,0,500),'invalid joint fit limits');
    const readPose=p=>{
      if(p==null)return null;
      const {pos,rotDeg}=record(p,['pos','rotDeg'],'pose');
      return {p:vector(pos,maxCoord,'pose needs bounded XYZ'),q:euler(vector(rotDeg,3600,'pose needs XYZ degrees'))};
    };
    let end=-1,maxWidth=0,missing=null;
    const rows=source.map((o,index)=>{
      const r=record(o,['startMs','endMs','poses'],'frame');
      need(n(r.startMs,0,Number.MAX_SAFE_INTEGER)&&n(r.endMs,r.startMs,Number.MAX_SAFE_INTEGER)&&end<r.startMs,
        'read brackets must be ordered and non-overlapping');
      end=r.endMs;maxWidth=Math.max(maxWidth,r.endMs-r.startMs);
      need(r.poses===undefined||plain(r.poses),'frame poses must be an object or omitted for missing evidence');
      const p=r.poses?readPose(value(r.poses,part)):null;
      const f=parent===undefined?{p:[0,0,0],q:[0,0,0,1]}:r.poses?readPose(value(r.poses,parent)):null;
      if(!p||!f){
        if(!missing)missing={index,reason:p?'missing-reference-pose':'missing-part-pose'};
        return null;
      }
      return {index,role:checks.includes(index)?'check':'fit',p:turn(inv(f.q),sub(p.p,f.p)),q:norm(qmul(inv(f.q),p.q))};
    });
    const envelope={sourceRows:rows.length,fitRows:rows.length-checks.length,holdoutRows:checks.length,
      coordinates:parent===undefined?'supplied-world-frame':'supplied-parent-frame',maxReadMs:rnd(maxWidth)};
    const empty=(state,reason,detail={})=>({...common(),state,reason,rigPart:null,mechanism:null,envelope,models:{},rows:[],next:null,...detail});
    if(missing)return empty('inconclusive',missing.reason,{problemRow:missing.index});
    if(maxWidth>maxReadMs)return empty('inconclusive','wide-read-bracket');
    const fit=rows.filter(z=>z.role==='fit'), holdout=rows.filter(z=>z.role==='check'), rest=rows[0];
    const rawDeltas=fit.map(z=>sub(z.p,rest.p)), rawRot=fit.map(z=>deltaQ(z.q,rest.q));
    function shape(kind) {
      const h=kind==='hinge';
      const min=h?minHingeDeg:minSlideM, distance=h?diffAngle:(a,b)=>Math.abs(a-b);
      const axis=principal(h?rawRot.map(q=>q.slice(0,3)):rawDeltas);
      const swings=h?rawRot.map(q=>2*Math.atan2(len(q.slice(0,3)),q[3])/rad):rawDeltas.map(len);
      const fitExcursion=Math.max(...swings);
      const stats={fitExcursion:rnd(fitExcursion),...(axis?{purity:rnd(axis.purity)}:{})};
      function fail(reason,extra={},contradiction=false) {return {report:{state:contradiction?'rejected':'inconclusive',reason,...stats,...extra}};}
      if(!axis||fitExcursion<min-epsilon)return fail('insufficient-fit-excursion');
      if(axis.purity<minPurity-epsilon)return fail('multiple-or-unstable-axes',{},true);
      if(h&&swings.some(x=>x>=179))return fail('ambiguous-angular-branch');
      const m={kind,axis:axis.axis,p:rest.p,q:rest.q,c:null};
      const values=fit.map(z=>amount(m,z));
      const sep=h?Math.max(2,min*.16):Math.max(.01,min*.16);
      if(spread(values,sep,distance)<3)return fail('insufficient-distinct-fit-poses');
      if(h) {
        const a=axes.reduce((u,v)=>Math.abs(dot(v,m.axis))<Math.abs(dot(u,m.axis))?v:u,axes[0]);
        const e=norm(cross(m.axis,a)),f=cross(m.axis,e);
        let b0=0,b1=0,strength=0;
        for(const [i,t] of values.entries()) {
          const q=axisQ(t,m.axis), e0=sub(e,turn(q,e)),e1=sub(f,turn(q,f));
          b0+=dot(e0,rawDeltas[i]);b1+=dot(e1,rawDeltas[i]);strength+=dot(e0,e0);
        }
        if(strength<1e-10)return fail('unstable-hinge-pivot');
        const sensitivity=1/Math.sqrt(strength);
        stats.pivotMPerM=rnd(sensitivity);
        if(sensitivity>maxPivotMPerM)return fail('unstable-hinge-pivot');
        // Closest point of the inferred hinge line to the observed rest
        // origin. the along-axis component is geometrically unobservable.
        m.c=add(rest.p,add(mul(e,b0/strength),mul(f,b1/strength)));
      }
      const modeled=measure(m,rows,false), sums=totals(modeled), wrongPosition=z=>z.m>positionM+epsilon,
        wrongRotation=z=>z.deg>rotationDeg+epsilon;
      const bad=modeled.find(z=>z.role==='fit'&&(wrongPosition(z)||wrongRotation(z)));
      const holdoutFailure=modeled.find(z=>z.role==='check'&&(wrongPosition(z)||wrongRotation(z)));
      if(bad||holdoutFailure){
        const z=bad??holdoutFailure;
        return fail(bad?'fit-residual':'holdout-residual',{...sums,
          firstMismatch:{index:z.index,role:z.role,positionM:rnd(z.m),rotationDeg:rnd(z.deg)}},true);
      }
      if(h&&holdout.some(z=>Math.abs(amount(m,z))>=179))return fail('ambiguous-heldout-angular-branch',sums);
      const hv=holdout.map(z=>amount(m,z));
      if(spread(hv,sep,distance)<2||Math.max(...hv.map(t=>distance(t,0)))<sep)
        return fail('insufficient-distinct-heldout-poses',sums);
      const draft=jointDraft(m);
      if(!draft.offset.every(v=>n(v,-20,20))||
        (h?!draft.joint.pivot.every(v=>n(v,-20,20)):modeled.some(z=>Math.abs(z.value)>5)))
        return fail('outside-rig-score-domain',sums);
      const portable=measure(fromDraft(draft),rows,true);
      if(portable.some(z=>wrongPosition(z)||wrongRotation(z)))return fail('portable-precision-exceeds-pose-limit',
        {raw:sums,portable:totals(portable)});
      return {draft,portable,report:{state:'compatible',...stats,...totals(portable)}};
    }
    const tries={hinge:shape('hinge'),slider:shape('slider')};
    const models=Object.fromEntries(Object.entries(tries).map(([k,v])=>[k,v.report]));
    const viable=Object.entries(tries).filter(([,v])=>v.draft!==undefined);
    if(viable.length!==1) {
      if(viable.length>1)return empty('inconclusive','both-models-compatible',{models});
      const evidence=Object.values(models);
      const plausible=evidence.some(v=>v.state==='inconclusive'&&v.reason!=='insufficient-fit-excursion');
      const residual=evidence.some(v=>v.state==='rejected');
      const contradicted=residual&&!plausible;
      return empty(contradicted?'blocked':'inconclusive',contradicted?'supplied-motion-inconsistent':'insufficient-joint-evidence',{models});
    }
    const [mechanism,data]=viable[0], alternative=models[mechanism==='hinge'?'slider':'hinge'];
    if(['insufficient-distinct-heldout-poses','outside-rig-score-domain','portable-precision-exceeds-pose-limit'].includes(alternative.reason))
      return empty('inconclusive','alternate-needs-disambiguation',{models});
    const items=data.portable.slice(start,start+limit).map(z=>({
      index:z.index,role:z.role,value:wire(z.value),positionM:rnd(z.m),rotationDeg:rnd(z.deg)
    }));
    return {...common(),state:'identified',mechanism,rigPart:data.draft,envelope,models,rows:items,
      pivotGauge:mechanism==='hinge'?'closest-axis-line-point-to-rest-origin':null,
      valueUnits:mechanism==='hinge'?'principal-degrees-no-unwrapping':'metres',
      next:start+items.length<rows.length?start+items.length:null};
  }
  return {into:{rig:{identify}}};
}
