// Authored four-bar closed linkage for virtual rehearsal only. No actuation,
// hardware, sensor/capture evidence or game calls.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toWorld} from './spatial.mjs';

const tags=['closed linkage','four bar','scenery mechanism','puppet','continuous closure','moving prop','offline'];
const demo='const b={durationS:2,pivots:{drive:[0,0],fixed:[2,0]},lengths:{crank:1,coupler:2,rocker:1},drives:{open:[[0,35],[2,80]]},bodies:{crank:{widthM:.11,layerM:0},coupler:{widthM:.12,layerM:.14},rocker:{widthM:.11,layerM:.28}}};';
export const api=[
  {name:'fourBar.plan',sig:'fourBar.plan({durationS,frame?,pivots,lengths,drives,branches?,bodies,blockers?,tip?,goals?,limits?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",draft,minTransmissionDeg,firstByPreference,diagnostics,visualConfirmed:null}',
    summary:'Offline. Choose an authored input drive and side of a genuine closed four-bar loop. Analytically screen closure and transmission angles between keys, then certify drawn link envelopes and pin speed continuously. Optional model-tip targets. No hardware design, forces, setup, capture or game action.',
    example:demo+'return fourBar.plan(b);'},
  {name:'fourBar.check',sig:'fourBar.check(brief,{drive,branch})',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",failure,minTransmissionDeg,work,visualConfirmed:null}',
    summary:'Offline. Rebuild and recheck a selected drive and branch against the supplied new links, obstacles and tip goals. Returns a model verdict, not a sensor read or permission.',
    example:demo+'const p=fourBar.plan(b);return fourBar.check(b,p.draft);'},
  {name:'fourBar.at',sig:'fourBar.at(original,atS)',tags,
    returns:'{state:"modeled",pins,links,tip,pinSpeedMps,executed:false,visualConfirmed:null}',
    summary:'Offline. Sample an original checked virtual loop with exact joint locations, proxy link poses, and the optional attached tip. No movement, real clearance, contact, capture or gameplay evidence.',
    example:demo+'const p=fourBar.plan(b);return fourBar.at(p,1);'},
];

const rad=Math.PI/180,E=1e-8, tiny=1e-12,budgetHit=Symbol('fourBar work');
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const norm=x=>Math.hypot(...x);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const perp=([x,y])=>[-y,x];
const unit=(a)=>mul(a,1/norm(a));
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const spin=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const cross=([x,y],[X,Y])=>x*Y-y*X;
const status=(state,x={})=>({...evidence,state,...x});
const LINK_IDS=['crank','coupler','rocker'];
function copy(input,need){
  let limit=17000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}

function localBox(id,p,axis,min,max,pad){
  const axes=[axis,perp(axis)];
  const half=min.map((x,k)=>(max[k]-x)/2+pad);
  const local=min.map((x,k)=>(x+max[k])/2);
  return {id,half,axes,c:sum(p.slice(0,2),sum(mul(axes[0],local[0]),mul(axes[1],local[1]))),
    z:[p[2]+min[2]-pad,p[2]+max[2]+pad]};
}
const extent=(q,u)=>q.axes.reduce((s,v,k)=>s+q.half[k]*Math.abs(dot(v,u)),0);
function space(a,b){
  const p=sub(a.c,b.c), values=[...a.axes,...b.axes].map(u=>Math.abs(dot(p,u))-extent(a,u)-extent(b,u));
  return {xy:Math.max(...values),z:Math.max(a.z[0]-b.z[1],b.z[0]-a.z[1])};
}

function closure(c,th,sign,w=0){
  const q=[Math.cos(th),Math.sin(th)],B=sum(c.A,mul(q,c.a)),W=sub(c.D,B), L=norm(W), direction=mul(W,1/L);
  const x=(c.b*c.b-c.d*c.d+L*L)/(2*L), h=Math.sqrt(Math.max(0,c.b*c.b-x*x));
  const C=sum(B,sum(mul(direction,x),mul(perp(direction),sign*h)));
  const u=unit(sub(C,B)),v=unit(sub(C,c.D)), Bdot=mul(perp(q),c.a*w);
  const num=dot(u,Bdot), Cdot=mul(perp(v),num/dot(u,perp(v)));
  const tip=c.tip?sum(B,sum(mul(u,c.tip[0]),mul(perp(u),c.tip[1]))):null;
  return {B,C,q,u,v,L,num,Bdot,Cdot,tip};
}
function distanceAt(c,th){
  return norm(sub(c.D,sum(c.A,[c.a*Math.cos(th),c.a*Math.sin(th)])));
}
function extrema(c,ta,tb){
  const lo=Math.min(ta,tb),hi=Math.max(ta,tb);
  const th=[ta,tb];
  for(let n=Math.ceil((lo-c.baseAngle)/Math.PI);n<=Math.floor((hi-c.baseAngle)/Math.PI);n++){
    const a=c.baseAngle+n*Math.PI;if(a>lo&&a<hi)th.push(a);
  }
  const p=th.map(theta=>({theta,L:distanceAt(c,theta)})).sort((a,b)=>a.L-b.L);
  return [p[0],p.at(-1)];
}
function angleAt(c,q){
  return Math.acos(clamp((c.b*c.b+c.d*c.d-q*q)/(2*c.b*c.d),-1,1));
}
function currentLinks(c,p){
  return LINK_IDS.map((id,i)=>{
    const l=c.bodies[id], x=[c.A,p.B,c.D][i], u=[p.q,p.u,p.v][i];
    return {link:l,pos:[...x,l.layerM],u,box:localBox(id,[...x,l.layerM],u,l.min,l.max,c.pad)};
  });
}
function toEuler(right,forward,up){
  const h=Math.hypot(forward[0],forward[1]), x=Math.atan2(forward[2],h);
  const y=h<tiny?0:Math.atan2(-right[2],up[2]);
  const z=h<tiny?Math.atan2(right[1],right[0]):Math.atan2(-forward[0],forward[1]);
  return [x/rad,y/rad,z/rad];
}
function keySpan(keys,t){
  const i=keys.findIndex(q=>q[0]>t);
  const n=i<0?keys.length-1:i;
  return [keys[n-1],keys[n]];
}
function command(keys,t){
  const [[a,ta],[b,tb]]=keySpan(keys,t),w=(tb-ta)/(b-a);
  return {theta:ta+(t-a)*w,w};
}

function examine(c,K,sign,work){
  let minTransmission=Infinity;
  function range(t0,t1,ta,tb){
    const e=extrema(c,ta,tb);
    const abs=w=>Math.abs(tb-ta)>tiny?t0+(w.theta-ta)*(t1-t0)/(tb-ta):t0;
    const tooNear=e[0].L<Math.abs(c.b-c.d)+c.minGapM-E?e[0]:null;
    const tooFar=e[1].L>c.b+c.d-c.minGapM+E?e[1]:null;
    const fail=tooNear??tooFar;
    if(fail)return {state:'blocked',reason:'closure',atS:abs(fail),pivotGapM:fail.L,
      permitted:[Math.abs(c.b-c.d)+c.minGapM,c.b+c.d-c.minGapM]};
    const p=e.map(r=>angleAt(c,r.L)),degrees=[p[0]/rad,180-p[1]/rad];
    const deg=Math.min(...degrees);
    if(deg<c.transmissionDeg-E)return {state:'blocked',reason:'toggleBand',atS:abs(e[degrees[0]<=degrees[1]?0:1]),actualDeg:deg,minimumDeg:c.transmissionDeg};
    return {state:'valid',deg,minSin:Math.min(...p.map(Math.sin))};
  }
  // Take all closure/drive-rate extrema before solving any nonlinear
  // intersections or evaluating goals.
  for(const [i,[t,theta]] of K.slice(1).entries()){
    const [a,th]=K[i], R=range(a,t,th,theta);
    if(R.state==='blocked')return R;
    minTransmission=Math.min(minTransmission,R.deg);
    const dw=Math.abs(theta-th)/(t-a)/rad;
    if(dw>c.maxDriveDegS+E)return {state:'blocked',reason:'driveRate',atS:a,actualDegS:dw,limit:c.maxDriveDegS};
  }
  for(const g of c.goals){
    const q=command(K,g.atS), p=closure(c,q.theta,sign,q.w), error=norm(sub(p.tip,g.to));
    if(error>g.withinM+E)return {state:'blocked',reason:'tipGoal',goal:g.id,atS:g.atS,tip:p.tip,errorM:error};
  }
  function section(t0,t1,ta,tb,w,depth){
    work.spend();
    const mid=(t0+t1)/2, half=(t1-t0)/2, th=(ta+tb)/2;
    const R=range(t0,t1,ta,tb);
    if(R.state==='blocked')return R;
    const a=closure(c,ta,sign,w),m=closure(c,th,sign,w),b=closure(c,tb,sign,w);
    const samples=[[t0,a],[mid,m],[t1,b]];
    const speedB=c.a*Math.abs(w);
    const globalC=speedB/R.minSin, omegaU=(globalC+speedB)/c.b;
    const num=Math.abs(m.num)+speedB*Math.min(2,omegaU*half)+speedB*Math.min(2,Math.abs(w)*half);
    const speedC=Math.min(globalC,num/R.minSin);
    let unknown=Math.max(speedB,speedC)>c.maxPinSpeedMps+E;
    const drift=[
      c.bodies.crank.radius*Math.abs(w)*half,
      (speedB+c.bodies.coupler.radius*(speedB+speedC)/c.b)*half,
      c.bodies.rocker.radius*speedC/c.d*half,
    ];
    for(const [at,p] of samples){
      const speed=Math.max(norm(p.Bdot),norm(p.Cdot));
      if(speed>c.maxPinSpeedMps+E)return {state:'blocked',reason:'pinSpeed',atS:at,actualMps:speed,limit:c.maxPinSpeedMps};
      const links=currentLinks(c,p);
      for(const [i,L] of links.entries()){
        const O=links.slice(i+1).map((right,j)=>[right.box,drift[i+1+j]]).concat(c.blockers.map(b=>[b,0]));
        for(const [other,pad] of O){
          const q=space(L.box,other);
          if(q.xy < -E&&q.z < -E)
            return {state:'blocked',reason:'envelopeOverlap',atS:at,link:L.box.id,against:other.id,axisGapM:Math.max(q.xy,q.z)};
          if(at===mid&&q.z < -E&&q.xy-drift[i]-pad < -E)unknown=true;
        }
      }
    }
    if(!unknown)return {state:'certified'};
    if(depth>=c.maxDepth||t1-t0<tiny)return {state:'unproven',reason:'motionEnclosure',spanS:[t0,t1]};
    const l=section(t0,mid,ta,th,w,depth+1);if(l.state==='blocked')return l;
    const r=section(mid,t1,th,tb,w,depth+1);if(r.state==='blocked')return r;
    return l.state==='unproven'?l:r;
  }
  let pending=null;
  for(const [i,[t,th]] of K.slice(1).entries()){
    const [t0,ta]=K[i], r=section(t0,t,ta,th,(th-ta)/(t-t0),0);
    if(r.state==='blocked')return r;
    if(r.state==='unproven'&&pending===null)pending=r;
  }
  return {...(pending??{state:'certified'}),minTransmissionDeg:minTransmission};
}

export function install({GtaError}){
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('fourBar: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function context(input){
    const s=copy(input,need);
    fields(s,['durationS','frame','pivots','lengths','drives','branches','bodies','blockers','tip','goals','limits'],'brief');
    const {durationS,frame={pos:[0,0,0]},pivots,lengths,drives,bodies,blockers={},tip,goals=[],limits={}}=s;
    const sides=s.branches??['left','right'];
    fields(frame,['pos','rotDeg'],'frame');fields(lengths,LINK_IDS,'lengths');fields(pivots,['drive','fixed'],'pivots');
    fields(limits,['transmissionDeg','minGapM','maxPinSpeedMps','maxDriveDegS','clearanceM','maxDepth','maxWork'],'limits');
    const {rotDeg=[0,0,0],pos}=frame, {drive:A,fixed:D}=pivots, {crank:a,coupler:b,rocker:d}=lengths;
    const {transmissionDeg=9,minGapM=.008,maxPinSpeedMps=5,maxDriveDegS=260,clearanceM=.015,maxDepth=9,maxWork=12000}=limits;
    need(finite(durationS,.05,60)&&vec(pos,3,100000)&&vec(rotDeg,3,3600)&&vec(A,2,500)&&vec(D,2,500)&&norm(sub(A,D))>=.05&&
      [a,b,d].every(x=>finite(x,.05,20)),'invalid frame, duty span, fixed pivots or link lengths');
    need(finite(transmissionDeg,1,55)&&finite(minGapM,.0001,.15)&&finite(maxPinSpeedMps,.05,25)&&finite(maxDriveDegS,1,1000)&&
      finite(clearanceM,0,1)&&Number.isInteger(maxDepth)&&finite(maxDepth,0,12)&&Number.isInteger(maxWork)&&finite(maxWork,1,60000),
      'invalid guard, speed, clearance or work limits');
    need(Array.isArray(sides)&&finite(sides.length,1,2)&&sides.every(k=>k==='left'||k==='right')&&new Set(sides).size===sides.length,
      'choose distinct left/right branches in preference order');
    fields(bodies,LINK_IDS,'moving bodies');
    need(LINK_IDS.every(k=>own(bodies,k)),'declare the three link bodies');
    const pad=clearanceM/2;
    const body=Object.fromEntries(LINK_IDS.map((k,i)=>{
      const p=bodies[k];fields(p,['widthM','thicknessM','layerM','trimM'],k);
      const n=[a,b,d][i], {widthM,thicknessM=.05,layerM=0,trimM=.012}=p;
      need(finite(widthM,.005,3)&&finite(thicknessM,.005,2)&&finite(layerM,-10,10)&&finite(trimM,0,(n-.005)/2),
        k+' invalid body width, layer, thickness or pin trim');
      return [k,{layerM,min:[trimM,-widthM/2,-thicknessM/2],max:[n-trimM,widthM/2,thicknessM/2],
        radius:Math.hypot(n-trimM+pad,widthM/2+pad)}];
    }));
    const fixed=keys(blockers,0,14,'blockers').map(k=>{
      const q=blockers[k];fields(q,['pos','min','max','yawDeg'],k);
      const {pos,min,max,yawDeg=0}=q;
      need(vec(pos,3,500)&&vec(min,3,50)&&vec(max,3,50)&&min.every((x,j)=>max[j]-x>=.005)&&finite(yawDeg,-3600,3600),
        k+' invalid blocker');
      return localBox(k,pos,spin([1,0],yawDeg*rad),min,max,pad);
    });
    const tracks=Object.fromEntries(keys(drives,1,6,'drives').map(k=>{
      const p=drives[k];
      need(Array.isArray(p)&&finite(p.length,2,16)&&p[0]?.[0]===0&&p.at(-1)?.[0]===durationS,
        k+' needs drive keys covering 0 through durationS');
      let last=-1;
      return [k,p.map(q=>{
        need(Array.isArray(q)&&q.length===2&&finite(q[0],0,durationS)&&q[0]-last>=.005-tiny&&finite(q[1],-2160,2160),
          k+' invalid angle key or key spacing');
        last=q[0];return [q[0],q[1]*rad];
      })];
    }));
    need(tip===undefined||vec(tip,3,25),'tip needs coupler-local [along,across,normal] metres');
    need(Array.isArray(goals)&&goals.length<=8&&(!goals.length||tip!==undefined),'tip goals need a named coupler tip');
    const seen=new Set(), gs=goals.map(q=>{
      fields(q,['id','atS','to','withinM'],'goal');
      need(tag(q.id)&&!seen.has(q.id.toLowerCase())&&finite(q.atS,0,durationS)&&vec(q.to,2,500)&&finite(q.withinM,.001,4),'invalid or duplicate tip goal');
      seen.add(q.id.toLowerCase());return q;
    });
    return {A,D,a,b,d,baseAngle:Math.atan2(D[1]-A[1],D[0]-A[0]),tracks,sides,goals:gs,tip,bodies:body,
      blockers:fixed,frame:{pos,...axesFromRotation(rotDeg)},durationS,transmissionDeg,minGapM,maxPinSpeedMps,maxDriveDegS,pad,maxDepth,maxWork};
  }
  function work(limit){
    return {used:0,spend(){
      if(this.used>=limit)throw budgetHit;
      this.used++;
    }};
  }
  const sign=k=>k==='left'?1:-1;
  function plan(input){
    const c=context(input),w=work(c.maxWork),diagnostics=[];
    let uncertain=0;
    try{
      for(const drive of Object.keys(c.tracks))for(const branch of c.sides){
        w.spend();
        const q=examine(c,c.tracks[drive],sign(branch),w);
        if(q.state==='certified'){
          const p=status('planned',{draft:{drive,branch},minTransmissionDeg:q.minTransmissionDeg,
            firstByPreference:uncertain===0,work:w.used,diagnostics});
          originals.set(p,{c,drive,branch});return p;
        }
        if(q.state==='unproven')uncertain++;
        if(diagnostics.length<8)diagnostics.push({drive,branch,...q});
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{draft:null,reason:'searchBudget',work:w.used,diagnostics});
    }
    return status(uncertain?'inconclusive':'blocked',
      {draft:null,reason:uncertain?'motionUnproven':'noOfferedLinkage',work:w.used,diagnostics});
  }
  function check(input,draft){
    const c=context(input),d=copy(draft,need);
    fields(d,['drive','branch'],'draft');
    const {drive,branch}=d;
    need(typeof drive==='string'&&own(c.tracks,drive)&&c.sides.includes(branch),'choose an offered drive and branch');
    const w=work(c.maxWork);
    try{
      const q=examine(c,c.tracks[drive],sign(branch),w);
      return status(q.state==='certified'?'checked':q.state==='blocked'?'blocked':'inconclusive',{
        minTransmissionDeg:q.minTransmissionDeg??null,failure:q.state==='certified'?null:q,work:w.used});
    }catch(e){
      if(e!==budgetHit)throw e;
      return status('inconclusive',{reason:'searchBudget',work:w.used});
    }
  }
  function at(p,t){
    const o=originals.get(p);
    need(!!o,'use an original successful fourBar.plan in this invocation');
    const {c,drive,branch}=o;
    need(finite(t,0,c.durationS),'sample time outside shot');
    const q=command(c.tracks[drive],t), g=closure(c,q.theta,sign(branch),q.w);
    const f=c.frame, rotate=axis=>toWorld({...f,pos:[0,0,0]},[...axis,0]);
    const links=Object.fromEntries(currentLinks(c,g).map(({link,pos,u,box:b})=>[b.id,
      {pos:toWorld(f,pos),rotDeg:toEuler(rotate(u),rotate(perp(u)),f.up),min:link.min,max:link.max}]));
    const pins=Object.fromEntries(Object.entries({A:c.A,B:g.B,C:g.C,D:c.D}).map(([k,p])=>[k,toWorld(f,[...p,0])]));
    const tip=g.tip?{plane:g.tip,world:toWorld(f,[...g.tip,c.bodies.coupler.layerM+c.tip[2]])}:null;
    return status('modeled',{atS:t,driveDeg:q.theta/rad,pins,links,tip,pinSpeedMps:{B:norm(g.Bdot),C:norm(g.Cdot)}});
  }
  return {globals:{fourBar:{plan,check,at}}};
}
