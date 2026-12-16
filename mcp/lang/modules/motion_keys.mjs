// Reduce synchronized authored tracks without hiding motion or contact error.
import {isProxy} from 'node:util/types';
const tags=['keyframe reduction','motion curves','choreography export','protected holds','hand prop offset','velocity envelope','offline'];
const example='const p=motionKeys.plan({timesS:[0,.25,.5,.75,1,1.25,1.5],roles:{hand:{poses:[[0,0,1],[.25,0,1],[.5,0,1],[.6,0,1],[.7,0,1],[1.1,0,1],[1.5,0,1]],positionTolM:.07},parcel:{poses:[[.1,0,1],[.35,0,1],[.6,0,1],[.7,0,1],[.8,0,1],[1.2,0,1],[1.6,0,1]],positionTolM:.07}},pairs:{grip:{a:"hand",b:"parcel",positionTolM:.015}},keepS:[.5,1],maxKeys:5});';
export const api=[
  {name:'motionKeys.plan',tags,sig:'motionKeys.plan({timesS,roles,pairs={},pins=[],keepS=[],maxKeys=12})',
    returns:'{state,minimumKeys?,keysS?,error?,pins?,executed:false,visualConfirmed:null}',required:['state','executed'],
    summary:'Offline. Find the smallest shared authored key set respecting explicit cues, exact continuous linear position/yaw error bands, optional rate error, relative actor/prop error and absolute/relative pin requirements. No inferred movement or live evidence. See docs/motion-keys.md.',example:example+'\nreturn p;'},
  {name:'motionKeys.track',tags,sig:'motionKeys.track(originalPlan,role,{fromIndex=0,limit=12}={})',
    returns:'{state,id,keys,yawDeg?,totalKeys,bodyTrackCompatible,executed:false,visualConfirmed:null}',required:['state','keys','executed'],
    summary:'Offline. Export authored XYZ key pages and optional unwrapped yaw keys for an original reduction, including a feasible reduction that needs more keys than requested. Only a complete short XYZ track is limb.plan compatible.',example:example+'\nreturn motionKeys.track(p,"hand");'},
  {name:'motionKeys.at',tags,sig:'motionKeys.at(originalPlan,atS)',returns:'{state,atS,roles,pairs,executed:false,visualConfirmed:null}',
    required:['state','roles','executed'],
    summary:'Offline. Compare original and reduced positions and explicit yaw values at a time, including relative marker errors for named pairs.',example:example+'\nreturn motionKeys.at(p,.625);'}
];
export const checks=[{name:'a reduced virtual hand and prop keep their shared grip timing',
  code:example+'\nconst a=motionKeys.at(p,.625); return p.state==="planned" && p.keysS.includes(.5) && a.pairs.grip.relativePositionErrorM<.015 && !a.executed;'}];

const E=1e-8;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), sub=(a,b)=>a.map((v,i)=>v-(b[i]??0));
const normXYZ=v=>Math.hypot(v[0],v[1],v[2]);
const zeros=[0,0,0];
const flags=()=>({source:'provided-linear-choreography',executed:false,visualConfirmed:null,runtimeContact:null});
function atKeys(ts,vs,t) {
  const i=ts.findIndex(k=>k>=t);
  if(ts[i]===t)return vs[i];
  return move(vs[i-1],vs[i],(t-ts[i-1])/(ts[i]-ts[i-1]));
}
const metrics=['positionM','yawDeg','rateMps','yawRateDegPerS','relativePositionM','relativeYawDeg','pinPositionM','pinSpeedMps'];
const blank=()=>Object.fromEntries(metrics.map(k=>[k,null]));
function include(v,k,e){
  v[k]=Math.max(v[k]??0,e);
}
function merged(a,b){
  const out=blank();for(const k of metrics)out[k]=a[k]===null?b[k]:b[k]===null?a[k]:Math.max(a[k],b[k]);
  return out;
}
function edge(m,i,j) {
  const metrics=blank(),dt=m.ts[j]-m.ts[i], spans=m.ts;
  let peak=0;
  function fit(k,err,tol){
    if(tol===null)return true;
    if(err>tol+E)return false;
    include(metrics,k,err);
    if(tol>E)peak=Math.max(peak,err/tol);
    return true;
  }
  for(const [role,r] of m.roles.entries()) {
    const a=r.full[i],b=r.full[j],newRate=sub(b,a).map(v=>v/dt);
    for(let k=i+1;k<j;k++){
      const u=(spans[k]-spans[i])/dt,d=sub(move(a,b,u),r.full[k]);
      if(!fit('positionM',normXYZ(d),r.position)||!fit('yawDeg',Math.abs(d[3]??0),r.yaw))return null;
    }
    fit('positionM',0,r.position);fit('yawDeg',0,r.yaw);
    for(let k=i;k<j;k++) {
      const rate=r.rates[k], delta=sub(newRate,rate);
      if(!fit('rateMps',normXYZ(delta),r.velocity)||!fit('yawRateDegPerS',Math.abs(delta[3]??0),r.yawRate))return null;
    }
    for(const p of m.pins)if(p.a===role&&m.ts[i]>=p.from&&m.ts[j]<=p.to){
      const [x,y]=p.b===null?[zeros,zeros]:[m.roles[p.b].full[i],m.roles[p.b].full[j]];
      const A=sub(sub(a,x),p.offset),B=sub(sub(b,y),p.offset);
      if(!fit('pinPositionM',Math.max(normXYZ(A),normXYZ(B)),p.position)||
        !fit('pinSpeedMps',normXYZ(sub(B,A))/dt,p.speed))return null;
    }
  }
  for(const p of m.pairs){
    const R=m.roles[p.a].full,S=m.roles[p.b].full,a=sub(R[i],S[i]),b=sub(R[j],S[j]);
    for(let k=i+1;k<j;k++){
      const u=(spans[k]-spans[i])/dt,d=sub(move(a,b,u),sub(R[k],S[k]));
      if(!fit('relativePositionM',normXYZ(d),p.position)||!fit('relativeYawDeg',Math.abs(d[3]??0),p.yaw))return null;
    }
    fit('relativePositionM',0,p.position);fit('relativeYawDeg',0,p.yaw);
  }
  return {metrics,peak};
}
function checkPins(m){
  for(const p of m.pins){
    for(let i=0;i<m.ts.length;i++){
      const t=m.ts[i];if(t<p.from||t>p.to)continue;
      const x=m.roles[p.a],y=p.b===null?null:m.roles[p.b],d=sub(sub(x.full[i],y?.full[i]??zeros),p.offset),err=normXYZ(d);
      if(err>p.position+E)return {id:p.id,reason:'source-pin-position',atS:t,errorM:round(err),limitM:p.position};
      if(i+1<m.ts.length&&m.ts[i+1]<=p.to&&p.speed!==null){
        const rate=normXYZ(sub(x.rates[i],y?.rates[i]??zeros));
        if(rate>p.speed+E)return {id:p.id,reason:'source-pin-speed',fromS:t,toS:m.ts[i+1],speedMps:round(rate),limitMps:p.speed};
      }
    }
  }
  return null;
}
function reduce(m){
  const n=m.ts.length,prefix=[0];
  for(const t of m.ts)prefix.push(prefix.at(-1)+(m.keep.has(t)?1:0));
  const d=Array(n).fill(null);
  d[0]={path:[0],metrics:blank(),peak:0};
  let checked=0;
  for(let j=1;j<n;j++){
    for(let i=0;i<j;i++){
      const p=d[i];
      if(!p||prefix[j]>prefix[i+1]||(d[j]&&p.path.length+1>d[j].path.length))continue;
      checked++;
      const x=edge(m,i,j);
      if(!x)continue;
      const len=p.path.length+1,peak=Math.max(p.peak,x.peak);
      if(!d[j]||len<d[j].path.length||len===d[j].path.length&&peak<d[j].peak-E)
        d[j]={path:[...p.path,j],metrics:merged(p.metrics,x.metrics),peak};
    }
  }
  return {best:d.at(-1),checked};
}
export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('motionKeys: '+why);};
  function clone(v,b={left:7000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>128||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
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
  function tol(v,up,label){return v===undefined||v===null?null:bounded(v,0,up,label);}
  function map(v,min,max,label) {
    const ks=plain(v)?Object.keys(v):[];
    if(!plain(v)||ks.length<min||ks.length>max||new Set(ks.map(k=>k.toLowerCase())).size!==ks.length)fail('invalid '+label);
    return ks;
  }
  function parse(raw){
    const q=clone(raw),{timesS:source,keepS:k=[],pairs:pairs0={},pins:pins0=[]}=q;
    fields(q,['timesS','roles','pairs','pins','keepS','maxKeys'],'spec');
    if(!Array.isArray(source)||source.length<2||source.length>96||source[0]!==0||
      source.some((t,i)=>!number(t,0,90)||i>0&&t-source[i-1]<.002-E))fail('use 2–96 increasing source times starting at 0, with 2 ms separation and maximum 90 s');
    const duration=source.at(-1);
    if(!Array.isArray(k)||k.length>24||k.some(t=>!number(t,0,duration)))fail('use up to 24 exact keepS times in the shot');
    const keep=new Set([0,duration,...k]), names=map(q.roles,1,6,'roles');
    const roles=names.map(id=>{
      const r=q.roles[id];
      fields(r,['poses','positionTolM','yawTolDeg','velocityTolMps','yawRateTolDegPerS'],'role '+id);
      if(!Array.isArray(r.poses)||r.poses.length!==source.length)fail('every role must cover every source time');
      const yaw=r.poses[0]?.length===4;
      for(const row of r.poses){
        if(!Array.isArray(row)||row.length!==(yaw?4:3)||row.some((p,i)=>!number(p,i===3?-1440:-500,i===3?1440:500)))fail('invalid pose for '+id);
      }
      if(!yaw&&(r.yawTolDeg!==undefined||r.yawRateTolDegPerS!==undefined))fail('yaw tolerance requires authored unwrapped yaw');
      return {id,source:r.poses,position:bounded(r.positionTolM??.03,0,10,'position tolerance'),
        yaw:yaw?bounded(r.yawTolDeg??1,0,180,'yaw tolerance'):null,yawRate:tol(r.yawRateTolDegPerS,720,'yaw rate tolerance'),
        velocity:tol(r.velocityTolMps,30,'velocity tolerance')};
    });
    function role(v){
      if(!id(v)||!names.includes(v))fail('unknown role');return names.indexOf(v);
    }
    const pairs=map(pairs0,0,10,'pairs').map(id=>{
      const p=pairs0[id];fields(p,['a','b','positionTolM','yawTolDeg'],'pair '+id);
      const a=role(p.a),b=role(p.b);
      if(a===b||p.yawTolDeg!==undefined&&(roles[a].yaw===null||roles[b].yaw===null))fail('pair needs two distinct compatible roles');
      return {id,a,b,position:bounded(p.positionTolM??.02,0,10,'pair position tolerance'),yaw:tol(p.yawTolDeg,180,'pair yaw tolerance')};
    });
    if(!Array.isArray(pins0)||pins0.length>12||pins0.some(x=>!plain(x)||!id(x.id))||
      new Set(pins0.map(x=>x.id.toLowerCase())).size!==pins0.length)fail('need 0–12 distinct pins');
    const pins=pins0.map(p=>{
      fields(p,['id','role','relativeTo','withinS','offsetM','positionTolM','maxSpeedMps'],'pin '+p.id);
      if(!Array.isArray(p.withinS)||p.withinS.length!==2||!number(p.withinS[0],0,duration)||!number(p.withinS[1],p.withinS[0],duration))
        fail('invalid pin window');
      const [from,to]=p.withinS, a=role(p.role),b=p.relativeTo===undefined?null:role(p.relativeTo);
      if(a===b||!Array.isArray(p.offsetM)||p.offsetM.length!==3||p.offsetM.some(v=>!number(v,-500,500)))fail('invalid pin offset');
      keep.add(from);keep.add(to);
      return {id:p.id,a,b,from,to,offset:p.offsetM,position:bounded(p.positionTolM??.015,0,10,'pin tolerance'),
        speed:tol(p.maxSpeedMps,30,'pin relative speed')};
    });
    const ts=[...new Set([...source,...keep])].sort((a,b)=>a-b);
    if(ts.length>120||ts.some((t,i)=>i>0&&t-ts[i-1]<.0001-E))fail('keep/pin knots must be at least .1 ms apart from other distinct times (max 120)');
    for(const r of roles){
      r.full=ts.map(t=>atKeys(source,r.source,t));
      r.rates=ts.slice(1).map((t,i)=>sub(r.full[i+1],r.full[i]).map(v=>v/(t-ts[i])));
    }
    const maxKeys=bounded(q.maxKeys??12,2,120,'key budget');
    if(!Number.isInteger(maxKeys))fail('key budget must be integer');
    return {duration,source,ts,keep,maxKeys,roles,pairs,pins};
  }
  function plan(raw){
    const m=parse(raw), pin=checkPins(m);
    if(pin)return {state:'blocked',reason:pin.reason,pin,...flags()};
    const {best,checked}=reduce(m);
    if(!best)return {state:'inconclusive',reason:'numeric-reduction-failed',search:{checked},...flags()};
    const ts=best.path.map(i=>m.ts[i]), r={state:ts.length>m.maxKeys?'needs-more-keys':'planned',minimumKeys:ts.length,requestedKeys:m.maxKeys,
      keysS:ts,requiredTimesS:[...m.keep].sort((a,b)=>a-b),sourceKeys:m.source.length,search:{checked},
      error:Object.fromEntries(Object.entries(best.metrics).map(([k,v])=>[k,v===null?v:round(v)])),
      pinIds:m.pins.map(p=>p.id),interpolation:'linear-xyz-and-unwrapped-yaw',...flags()};
    plans.set(r,{m,ts,values:m.roles.map(q=>best.path.map(i=>q.full[i]))});
    return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original feasible reduction in one invocation');return v;}
  function track(p,name,raw={}){
    const {ts,values,m}=get(p),o=clone(raw),j=m.roles.findIndex(r=>r.id===name);
    if(j<0)fail('unknown role');
    fields(o,['fromIndex','limit'],'paging');
    const from=bounded(o.fromIndex??0,0,ts.length-1,'fromIndex'),limit=bounded(o.limit??12,1,24,'limit');
    if(!Number.isInteger(from)||!Number.isInteger(limit))fail('page bounds must be integers');
    const ids=ts.slice(from,from+limit).map((_,i)=>from+i),r=m.roles[j],vs=values[j];
    // Preserve the exact interpolation knots in export, without output rounding.
    const keys=ids.map(i=>[ts[i],vs[i].slice(0,3)]);
    return {state:'authored',id:r.id,keys,yawDeg:r.yaw===null?null:ids.map(i=>[ts[i],vs[i][3]]),
      totalKeys:ts.length,fromIndex:from,nextIndex:from+ids.length<ts.length?from+ids.length:null,
      bodyTrackCompatible:from===0&&ids.length===ts.length&&ts.length<=12&&m.duration>=.05,...flags()};
  }
  function at(p,t){
    const {ts,values,m}=get(p);bounded(t,0,m.duration,'scrub time');
    const source=m.roles.map(r=>atKeys(m.source,r.source,t)), reduced=values.map(v=>atKeys(ts,v,t));
    const roles=Object.fromEntries(m.roles.map((r,i)=>{
      const u=source[i],v=reduced[i],d=sub(v,u);
      return [r.id,{sourceXYZ:rv(u.slice(0,3)),reducedXYZ:rv(v.slice(0,3)),
        positionErrorM:round(normXYZ(d)),sourceYawDeg:u.length===4?round(u[3]):null,reducedYawDeg:v.length===4?round(v[3]):null}];
    }));
    const pairs=Object.fromEntries(m.pairs.map(r=>{
      const d=sub(sub(reduced[r.a],reduced[r.b]),sub(source[r.a],source[r.b]));
      return [r.id,{relativePositionErrorM:round(normXYZ(d)),relativeYawErrorDeg:r.yaw===null?null:round(Math.abs(d[3]))}];
    }));
    return {state:'modeled',atS:t,roles,pairs,...flags()};
  }
  return {globals:{motionKeys:{plan,at,track}}};
}
