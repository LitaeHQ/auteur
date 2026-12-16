// Sweep a fictional full shoe proxy between two supplied support boxes.
import {isProxy} from 'node:util/types';
const tags=['foot swing','shoe sweep','stairs','heel clearance','toe clearance','tread','step transfer','offline performance'];
const example='const p=soleTransfer.plan({durationS:1.5,terrain:{floor:{min:[-1,-1,-.3],max:[.28,1,0]},step:{min:[.28,-1,-.3],max:[1.2,1,.25]},riser:{min:[.22,-.15,0],max:[.30,.15,.37]}},from:{pad:"floor",xy:[0,0]},to:{pad:"step",xy:[.65,0]},shoe:{halfM:[.12,.06,.025]},takes:[{id:"low",liftM:.05,liftS:.25,dropS:.25},{id:"high",liftM:.18,liftS:.25,dropS:.25}]});';
export const api=[
  {name:'soleTransfer.plan',tags,sig:'soleTransfer.plan({durationS,terrain,from,to,shoe,takes,clearanceM=.02,edgeM=.025,budget=12000})',
    required:['state','search','executed'],returns:'{state,reason?,take?,phaseS?,search,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Select a virtual full-shoe sweep that fits two supplied pads and clears continuous authored geometry along lift, forward swing and landing. Includes heel/toe, yaw, and optional raised, pitched or side-route alternatives. No game, actual walking, foot animation or balance. See docs/sole-transfer.md.',example:example+'\nreturn p;'},
  {name:'soleTransfer.at',tags,sig:'soleTransfer.at(originalPlan,atS)',required:['state','centre','soleCorners','executed'],
    returns:'{state,phase,centre,soleCorners,yawDeg,pitchDeg,clearances?,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Scrub shoe pose and four modeled sole corners, with nearest proxy separations in the supplied set. Contact means the declared endpoints only and is never observed.',example:example+'\nreturn p.state==="planned"?soleTransfer.at(p,.75):p;'}
];
export const checks=[{name:'a virtual shoe raises the whole sole to clear a declared riser',
  code:example+'\nconst a=soleTransfer.at(p,.75); return p.state==="planned" && p.take==="high" && a.soleCorners.every(q=>q[2]===.43) && !a.executed;'}];

const R=Math.PI/180, E=1e-8, TIME=.0004;
const axis=[[1,0,0],[0,1,0],[0,0,1]];
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>add(a,mul(sub(b,a),u)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const wrap=v=>((v+180)%360+360)%360-180;
const flags=()=>({source:'provided-kinematic-shoe',executed:false,runtimeContact:null,worldClearance:null,visualConfirmed:null});
const smoother=u=>u*u*u*(10+u*(-15+6*u));
function axes(yaw,pitch) {
  const x=Math.cos(yaw),y=Math.sin(yaw),c=Math.cos(pitch),s=Math.sin(pitch);
  return [[c*x,c*y,s],[-y,x,0],[-s*x,-s*y,c]];
}
function separation(body,terrain){
  const delta=sub(body.centre,terrain.centre);
  let best=-Infinity;
  for(const a of [...axis,...body.axes,...axis.flatMap(e=>body.axes.map(b=>cross(e,b)))]) {
    const l=norm(a);if(l<1e-10)continue;
    const u=mul(a,1/l);
    const p=body.half.reduce((z,h,i)=>z+h*Math.abs(dot(body.axes[i],u)),0);
    const q=terrain.half.reduce((z,h,i)=>z+h*Math.abs(u[i]),0);
    best=Math.max(best,Math.abs(dot(delta,u))-p-q);
  }
  return best;
}
function makePose(centre,yaw,pitch,half){return {centre,axes:axes(yaw,pitch),yaw,pitch,half};}
function atPose(m,s,t) {
  const z0=m.from.pad.max[2]+m.half[2],z1=m.to.pad.max[2]+m.half[2], yaw0=m.from.yaw,yaw1=yaw0+m.yawDelta;
  if(t<s.liftS)return makePose([...m.from.xy,z0+(s.raisedZ-z0)*smoother(t/s.liftS)],yaw0,0,m.half);
  if(t>s.travelEnd)return makePose([...m.to.xy,s.raisedZ+(z1-s.raisedZ)*smoother((t-s.travelEnd)/s.dropS)],yaw1,0,m.half);
  const u=clamp((t-s.liftS)/s.travelS,0,1);
  const xy=s.via?(u<=.5?move(m.from.xy,s.via,smoother(2*u)):move(s.via,m.to.xy,smoother(2*u-1))):
    move(m.from.xy,m.to.xy,smoother(u));
  return makePose([...xy,s.raisedZ],yaw0+m.yawDelta*smoother(u),s.pitch*Math.sin(Math.PI*u)**2,m.half);
}
function padCorners(p,half) {
  const A=axes(p.yaw,0);
  return [-1,1].flatMap(x=>[-1,1].map(y=>p.xy.map((v,i)=>v+x*half[0]*A[0][i]+y*half[1]*A[1][i])));
}
function checkLift(m,s,end) {
  const mark=end?m.to:m.from, z=mark.pad.max[2]+m.half[2];
  // Union of all floor-to-apex poses of the untilted, constant-yaw lift is another exact OBB.
  const swept=makePose([...mark.xy,(z+s.raisedZ)/2],mark.yaw,0,[m.half[0],m.half[1],m.half[2]+(s.raisedZ-z)/2]);
  for(const b of m.terrain) {
    const g=separation(swept,b),want=b.id===mark.pad.id?0:m.clearance;
    if(g<want-E)return {state:'blocked',reason:end?'landing-swept-box':'lift-swept-box',box:b.id,separatingGapM:round(g),requiredM:want};
  }
  return null;
}
function check(m,s,work) {
  // With the vertical phases exact and the horizontal phases split at the via,
  // the centre's translation bound and the angular Hausdorff bound are finite.
  const axisRates=[Math.abs(m.yawDelta)*1.875/s.travelS,Math.abs(s.pitch)*Math.PI/s.travelS];
  if(axisRates[0]>m.maxYaw+E||axisRates[1]>m.maxPitch+E)return {state:'blocked',reason:'orientation-rate'};
  const local=[{a:s.liftS,b:s.travelEnd,p:m.from.xy,q:m.to.xy}];
  if(s.via){
    const c=(s.liftS+s.travelEnd)/2;
    local.splice(0,1,{a:s.liftS,b:c,p:m.from.xy,q:s.via},{a:c,b:s.travelEnd,p:s.via,q:m.to.xy});
  }
  const spans=local.map(q=>({...q,speed:1.875*norm(sub(q.q,q.p))/(q.b-q.a)}));
  const vertical=Math.max(1.875*(s.raisedZ-m.from.pad.max[2]-m.half[2])/s.liftS,
    1.875*(s.raisedZ-m.to.pad.max[2]-m.half[2])/s.dropS);
  if(vertical>m.maxV+E||spans.some(u=>u.speed>m.maxV+E))return {state:'blocked',reason:'translation-rate'};
  const f=checkLift(m,s,false)??checkLift(m,s,true);if(f)return f;
  let unresolved=null;
  for(const {a,b,speed} of spans) {
    const L=speed+m.radius*(axisRates[0]+axisRates[1]), stack=[[a,b]];
    function checkAt(t){
      const shoe=atPose(m,s,t), gaps=m.terrain.map(b=>separation(shoe,b)),i=gaps.findIndex(g=>g<m.clearance-E);
      if(i>=0)return {fail:{state:'blocked',reason:'travel-projected-separation',atS:round(t),box:m.terrain[i].id,
        separatingGapM:round(gaps[i]),requiredM:m.clearance}};
      return {margin:Math.min(...gaps)-m.clearance};
    }
    for(const t of [a,b]){const e=checkAt(t);if(e.fail)return e.fail;}
    while(stack.length){
      if(++work.spans>m.budget)return {state:'inconclusive',reason:'certification-budget'};
      const [x,y]=stack.pop(),c=(x+y)/2,r=checkAt(c);
      if(r.fail)return r.fail;
      // The midpoint's best separating axis remains a valid *candidate*
      // at every nearby time. Material point travel bounds its loss of gap.
      if(r.margin+E>=L*(y-x)/2)continue;
      if(y-x<TIME){unresolved={state:'inconclusive',reason:'near-limit-between-samples',atS:round(c)};continue;}
      stack.push([c,y],[x,c]);
    }
  }
  return unresolved??{state:'planned'};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('soleTransfer: '+why);};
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
    const q=clone(raw),{shoe:h,terrain:t}=q;
    fields(q,['durationS','terrain','from','to','shoe','takes','clearanceM','edgeM','budget'],'spec');
    fields(h,['halfM','maxSpeedMps','maxYawRateDegPerS','maxPitchRateDegPerS'],'shoe');
    const duration=bounded(q.durationS,.35,12,'durationS'),half=tuple(h.halfM,3,.005,.45,'shoe half size'),
      edge=bounded(q.edgeM??.025,0,.4,'support inset margin'), clearance=bounded(q.clearanceM??.02,0,.4,'clearance margin');
    if(!plain(t)||Object.keys(t).length<1||Object.keys(t).length>14)fail('choose 1–14 named terrain boxes');
    const terrain=Object.entries(t).map(([id,b])=>{
      fields(b,['min','max'],'terrain '+id);
      const min=tuple(b.min,3,-250,250,'terrain min'),max=tuple(b.max,3,-250,250,'terrain max');
      if(min.some((p,i)=>max[i]-p<.001))fail('terrain boxes need positive dimensions');
      return {id,min,max,centre:move(min,max,.5),half:mul(sub(max,min),.5)};
    });
    function mark(p,label){
      fields(p,['pad','xy','yawDeg'],label);
      const pad=terrain.find(b=>p.pad===b.id);
      if(!pad)fail(label+' must name a supplied pad');
      return {pad,xy:tuple(p.xy,2,-250,250,label+' centre'),yaw:bounded(p.yawDeg??0,-360,360,label+' yaw')*R};
    }
    const from=mark(q.from,'from'),to=mark(q.to,'to'), yawDelta=wrap((to.yaw-from.yaw)/R)*R;
    if(!Array.isArray(q.takes)||q.takes.length<1||q.takes.length>12||q.takes.some(x=>!plain(x)||!id(x.id))||
      new Set(q.takes.map(x=>x.id.toLowerCase())).size!==q.takes.length)fail('choose 1–12 distinct takes');
    const takes=q.takes.map(s=>{
      fields(s,['id','liftM','liftS','dropS','pitchDeg','viaXY'],'take '+s.id);
      const lift=bounded(s.liftM,.012,1.8,'liftM'), liftS=bounded(s.liftS,.06,4,'liftS'),dropS=bounded(s.dropS,.06,4,'dropS'),
        travelS=duration-liftS-dropS, travelEnd=duration-dropS;
      if(travelS<.10-E)fail('travel needs at least 0.1 s');
      return {id:s.id,raisedZ:Math.max(from.pad.max[2],to.pad.max[2])+half[2]+lift,lift,liftS,dropS,travelS,travelEnd,
        pitch:bounded(s.pitchDeg??0,-42,42,'toe pitch')*R,via:s.viaXY===undefined?null:tuple(s.viaXY,2,-250,250,'viaXY')};
    });
    const budget=bounded(q.budget??12000,1,32000,'budget');if(!Number.isInteger(budget))fail('budget must be integer');
    return {duration,budget,half,edge,clearance,terrain,from,to,yawDelta,takes,radius:norm(half),
      maxV:bounded(h.maxSpeedMps??4,.15,9,'centre speed'),maxYaw:bounded(h.maxYawRateDegPerS??200,5,540,'yaw rate')*R,
      maxPitch:bounded(h.maxPitchRateDegPerS??180,5,540,'pitch rate')*R};
  }
  function plan(raw){
    const m=parse(raw),work={spans:0}, search={tested:0,blocked:0,unresolved:0,spans:0},reasons=[];
    for(const key of ['from','to']){
      const p=m[key];
      for(const v of padCorners(p,m.half)){
        if(v.some((x,i)=>x<p.pad.min[i]+m.edge-E||x>p.pad.max[i]-m.edge+E))
          return {state:'blocked',reason:'whole-sole-outside-pad-inset',at:key,pad:p.pad.id,search,...flags()};
      }
    }
    for(const s of m.takes) {
      search.tested++;
      const q=check(m,s,work);
      search.spans=Math.min(work.spans,m.budget);
      if(q.state==='planned'){
        const r={state:'planned',take:s.id,phaseS:[round(s.liftS),round(s.travelEnd)],liftM:s.lift,
          firstByProvidedOrder:search.unresolved===0,search,reasons,...flags()};
        plans.set(r,{m,s});return r;
      }
      if(q.state==='inconclusive')search.unresolved++;else search.blocked++;
      if(reasons.length<8)reasons.push({take:s.id,...q});
      if(work.spans>m.budget)break;
    }
    return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-authored-take-cleared',search,reasons,...flags()};
  }
  function at(p,t){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,s}=v;bounded(t,0,m.duration,'scrub time');
    const q=atPose(m,s,t),phase=t<s.liftS?'lift':t<s.travelEnd?'travel':'land';
    const soleCorners=[-1,1].flatMap(i=>[-1,1].map(j=>
      rv(add(q.centre,add(mul(q.axes[0],i*q.half[0]),add(mul(q.axes[1],j*q.half[1]),mul(q.axes[2],-q.half[2])))))));
    const clearances=m.terrain.map(b=>({id:b.id,projectedGapM:round(separation(q,b))})).sort((a,b)=>a.projectedGapM-b.projectedGapM).slice(0,4);
    return {state:'predicted',atS:t,phase,centre:rv(q.centre),soleCorners,yawDeg:round(q.yaw/R),pitchDeg:round(q.pitch/R),
      designatedContact:t===0?m.from.pad.id:t===m.duration?m.to.pad.id:null,clearances,...flags()};
  }
  return {globals:{soleTransfer:{plan,at}}};
}
