// Weight transfer for an authored, level fictional pose draft. Constant
// center-of-mass (COM) height and zero change in centroidal angular momentum
// give the level-model resultant point q = c_xy - h/g * c_xy''. This is an
// authoring screen, not proof of balance, contact force or runtime support.
import {isProxy} from 'node:util/types';

const tags=['weight shift','stance','foot support','center of mass','pose plausibility','balance','step support','choreography'];
const example='const contacts=[{foot:"left",fromMs:0,toMs:2000,center:[-.19,0],half:[.105,.18]},'+
  '{foot:"right",fromMs:0,toMs:3100,center:[.19,0],half:[.105,.18]}];\n'+
  'const path=(id,start)=>({id,keys:[[0,[-.19,0]],[start,[-.19,0]],[start+1600,[.19,0]],[3100,[.19,0]]]});\n'+
  'const p=stance.plan({durationMs:3100,heightM:.82,contacts,candidates:[path("late",1150),path("early",150)]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeBalance:null};
export const api=[{
  name:'stance.plan',tags,
  sig:'stance.plan({durationMs,heightM,contacts,candidates,edgeM?,friction?,minComMarginM?,maxAccelJumpMps2?})',
  returns:'{state:"planned"|"blocked",picked?,alternatives,unsupported?,source,executed:false,runtimeBalance:null,visualConfirmed:null}',
  required:['state','source','alternatives','runtimeBalance','visualConfirmed'],
  example:example+'\nreturn p',
  summary:'Offline. Compare authored level support and smoothly keyed COM paths across foot lifts. Checks resultant-point margin exactly over each cubic span, including interior extrema, and optional friction, projection and acceleration-jump limits. Milliseconds, stage-local metres. No actor, game, real force or collision verification. See docs/stance.md.',
},{
  name:'stance.at',tags,
  sig:'stance.at(originalPlan,atMs,side?)',
  returns:'{state:"modeled",atMs,side,com,velocityMps,accelerationMps2,resultant,support,marginM,frictionNeeded,source,executed:false,runtimeBalance:null,visualConfirmed:null}',
  required:['state','source','com','resultant','support','runtimeBalance'],
  example:example+'\nreturn p.state==="planned"?stance.at(p,2000):p',
  summary:'Offline. Inspect one pose on the selected original same-run level support draft. Choose left/right at a contact edge or COM knot to see each limit separately. Values use authored geometry and do not read a skeleton or the engine.',
}];
export const checks=[{name:'stance: shift over the remaining foot before the lift without losing modeled support',
  code:example+'\nreturn p.state==="planned" && p.picked==="early" && stance.at(p,2010).support.feet.length===1 && p.runtimeBalance===null;'}];

const G=9.81,EPS=1e-8;
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,lo,hi)=>list(x,2,2)&&x.every(v=>n(v,lo,hi));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const norm=v=>Math.hypot(...v);
function hull(points) {
  const sorted=points.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const chain=ps=>{
    const out=[];
    for(const p of ps) {
      while(out.length>=2&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return chain(sorted).concat(chain(sorted.reverse()));
}
function shoe(r) {
  const c=Math.cos(r.yawDeg*Math.PI/180),s=Math.sin(r.yawDeg*Math.PI/180);
  return [-r.half[0],r.half[0]].flatMap(x=>[-r.half[1],r.half[1]].map(y=>[
    r.center[0]+c*x-s*y,r.center[1]+s*x+c*y]));
}
function overlaps(a,b) {
  const x=shoe(a),y=shoe(b);
  for(const s of [a,b]) {
    const r=s.yawDeg*Math.PI/180,nx=[Math.cos(r),Math.sin(r)],ny=[-nx[1],nx[0]];
    for(const axis of [nx,ny]) {
      const px=x.map(v=>dot(v,axis)),py=y.map(v=>dot(v,axis));
      if(Math.min(Math.max(...px),Math.max(...py))-Math.max(Math.min(...px),Math.min(...py))<=EPS)
        return false;
    }
  }
  return true;
}
function segment([t0,p,v],[t1,q,w],ratio) {
  const sec=(t1-t0)/1000,inv=1/(sec*sec);
  const c=v.map(u=>u*sec);
  const a=p.map((u,j)=>2*(u-q[j])+sec*(v[j]+w[j]));
  const b=p.map((u,j)=>3*(q[j]-u)-sec*(2*v[j]+w[j]));
  const d=p;
  return {t0,t1,sec,com:[a,b,c,d],resultant:[a,b,c.map((u,j)=>u-ratio*6*a[j]*inv),
    d.map((u,j)=>u-ratio*2*b[j]*inv)]};
}
const value=([a,b,c,d],u)=>((a*u+b)*u+c)*u+d;
function evaluate(seg,t) {
  const u=(t-seg.t0)/(seg.t1-seg.t0),[a,b,c]=seg.com;
  const com=[0,1].map(j=>value(seg.com.map(q=>q[j]),u));
  const resultant=[0,1].map(j=>value(seg.resultant.map(q=>q[j]),u));
  const velocityMps=c.map((x,j)=>((3*a[j]*u+2*b[j])*u+x)/seg.sec);
  const accelerationMps2=b.map((x,j)=>(6*a[j]*u+2*x)/(seg.sec*seg.sec));
  return {com,resultant,velocityMps,accelerationMps2};
}
function roots(a,b,c) {
  if(a===0)return b===0?[]:[-c/b];
  const d=b*b-4*a*c;
  if(d<0)return [];
  // Stable quadratic evaluation; the second root uses Vieta rather
  // than subtracting nearby numbers.
  if(d===0)return [-b/(2*a)];
  const q=-.5*(b+(b<0?-1:1)*Math.sqrt(d));
  return [q/a,c/q];
}
function extreme(segment,support,fromMs,toMs,isCom) {
  const u0=(fromMs-segment.t0)/(segment.t1-segment.t0),u1=(toMs-segment.t0)/(segment.t1-segment.t0);
  let min={marginM:Infinity};
  for(const [i,e] of support.edges.entries()) {
    const poly=(isCom?segment.com:segment.resultant).map(v=>dot(v,e.inward));
    poly[3]-=e.constant;
    const us=[u0,u1,...roots(3*poly[0],2*poly[1],poly[2]).filter(u=>u>u0&&u<u1)];
    for(const u of us) {
      const marginM=value(poly,u);
      if(marginM<min.marginM)min={marginM,atMs:segment.t0+u*(segment.t1-segment.t0),edge:i};
    }
  }
  return min;
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('stance: '+why);};
  const fields=(x,keys,what)=>{
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  };
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=2000,'input too large or deeply nested');
      if(['number','string'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }
  function parse(spec) {
    fields(spec,['durationMs','heightM','contacts','candidates','edgeM','friction','minComMarginM','maxAccelJumpMps2'],'plan');
    const {durationMs,heightM,contacts,candidates,edgeM=.025,friction,minComMarginM,maxAccelJumpMps2}=spec;
    need(int(durationMs,200,30000)&&n(heightM,.15,3)&&n(edgeM,0,.3),'durationMs, heightM or edgeM out of bounds');
    need((friction===undefined||n(friction,.01,2))&&(minComMarginM===undefined||n(minComMarginM,0,.3))&&
      (maxAccelJumpMps2===undefined||n(maxAccelJumpMps2,0,50)),'invalid optional friction, COM margin or acceleration-jump limit');
    need(list(contacts,1,16)&&list(candidates,1,6),'supply 1..16 stance rows and 1..6 alternative COM tracks');
    const cc=contacts.map(r=>{
      fields(r,['foot','fromMs','toMs','center','half','yawDeg'],'stance row');
      const {foot,fromMs,toMs,center,half,yawDeg=0}=r;
      need(['left','right'].includes(foot)&&int(fromMs,0,durationMs-40)&&int(toMs,fromMs+40,durationMs)&&
        vec(center,-250,250)&&vec(half,.025,.5)&&n(yawDeg,-360,360),'invalid foot patch, interval, center, half or yaw');
      return {foot,fromMs,toMs,center,half,yawDeg};
    });
    for(const f of ['left','right']) {
      const rows=cc.filter(r=>r.foot===f).sort((a,b)=>a.fromMs-b.fromMs);
      for(let i=1;i<rows.length;i++) {
        const a=rows[i-1],b=rows[i];
        need(a.toMs<=b.fromMs,'one foot cannot have overlapping support patches');
        if(a.toMs===b.fromMs)need(!distinctPatch(a,b),'one foot cannot switch patches without an explicit free interval');
      }
    }
    const seen=new Set(),paths=candidates.map(track=>{
      fields(track,['id','keys'],'COM track');
      need(id(track.id)&&!seen.has(track.id.toLowerCase())&&list(track.keys,2,16),'each candidate needs a distinct short name and 2..16 keys');
      seen.add(track.id.toLowerCase());
      let prev=-80;
      const keys=track.keys.map(r=>{
        need(list(r,2,3)&&int(r[0],prev+80,durationMs)&&vec(r[1],-250,250)&&
          (r.length===2||vec(r[2],-12,12)),'keys need increasing integer ms at least 80 apart, XY and optional velocity vector');
        prev=r[0];return [r[0],r[1],r[2]??[0,0]];
      });
      need(keys[0][0]===0&&prev===durationMs,'each COM track must span the shot');
      const segs=keys.slice(1).map((b,j)=>segment(keys[j],b,heightM/G));
      return {segs,id:track.id};
    });
    return {durationMs,heightM,contacts:cc,paths,edgeM,friction,minComMarginM,maxAccelJumpMps2};
  }
  function distinctPatch(a,b) {
    const turn=Math.abs(a.yawDeg-b.yawDeg)%360;
    return a.center.some((x,i)=>x!==b.center[i])||a.half.some((x,i)=>x!==b.half[i])||turn!==0;
  }
  function phases(model) {
    const {contacts,durationMs}=model,ends=[...new Set([0,durationMs,...contacts.flatMap(x=>[x.fromMs,x.toMs])])].sort((a,b)=>a-b);
    return ends.slice(1).map((toMs,i)=>{
      const fromMs=ends[i],active=contacts.filter(c=>c.fromMs<=fromMs&&c.toMs>=toMs);
      if(!active.length)return {fromMs,toMs,feet:[],polygon:[],edges:[]};
      if(active.length===2&&overlaps(...active))return {fromMs,toMs,feet:['left','right'],overlap:true};
      const polygon=hull(active.flatMap(shoe));
      const edges=polygon.map((a,j)=>{
        const d=sub(polygon[(j+1)%polygon.length],a),len=norm(d),inward=[-d[1]/len,d[0]/len];
        return {inward,constant:dot(inward,a)};
      });
      return {fromMs,toMs,feet:active.map(x=>x.foot).sort(),polygon,edges};
    });
  }

  function plan(input) {
    const model=parse(snapshot(input)),holds=phases(model),
      {durationMs,heightM,paths,edgeM,friction,minComMarginM,maxAccelJumpMps2}=model;
    const gap=holds.find(h=>!h.feet.length);
    if(gap)return {...flags,state:'blocked',reason:'unmodeled-support-gap',unsupported:[gap.fromMs,gap.toMs],alternatives:[]};
    const collision=holds.find(h=>h.overlap);
    if(collision)return {...flags,state:'blocked',reason:'overlapping-sole-proxies',unsupported:[collision.fromMs,collision.toMs],alternatives:[]};
    const alternatives=[];
    let picked;
    for(const row of paths) {
      let rMin={marginM:Infinity},cMin={marginM:Infinity},muMax={value:0,atMs:0},jMax={value:0,atMs:0};
      for(const support of holds)for(const seg of row.segs) {
        const a=Math.max(support.fromMs,seg.t0),b=Math.min(support.toMs,seg.t1);
        if(a>=b)continue;
        const r=extreme(seg,support,a,b,false),c=extreme(seg,support,a,b,true);
        if(r.marginM<rMin.marginM)rMin={...r,feet:support.feet,spanMs:[a,b]};
        if(c.marginM<cMin.marginM)cMin={...c,feet:support.feet,spanMs:[a,b]};
      }
      for(const [i,seg] of row.segs.entries()) {
        for(const t of [seg.t0,seg.t1]) {
          const value=norm(evaluate(seg,t).accelerationMps2)/G;
          if(value>muMax.value)muMax={value,atMs:t,side:t===seg.t0?'right':'left'};
        }
        if(i) {
          const t=seg.t0,value=norm(sub(evaluate(seg,t).accelerationMps2,evaluate(row.segs[i-1],t).accelerationMps2));
          if(value>jMax.value)jMax={value,atMs:t};
        }
      }
      const issues=[];
      if(rMin.marginM+EPS<edgeM)issues.push({kind:'resultant-outside-margin',...rMin,required:edgeM});
      if(minComMarginM!==undefined&&cMin.marginM+EPS<minComMarginM)issues.push({kind:'com-outside-margin',...cMin,required:minComMarginM});
      if(friction!==undefined&&muMax.value>friction+EPS)issues.push({kind:'exceeds-friction',...muMax,limit:friction});
      if(maxAccelJumpMps2!==undefined&&jMax.value>maxAccelJumpMps2+EPS)
        issues.push({kind:'acceleration-jump',...jMax,limit:maxAccelJumpMps2});
      alternatives.push({id:row.id,state:issues.length?'blocked':'compatible',minResultantM:rMin.marginM,
        minComM:cMin.marginM,frictionNeeded:muMax.value,maxAccelJumpMps2:jMax.value,issues});
      if(!issues.length&&!picked)picked=row;
    }
    if(!picked)return {...flags,state:'blocked',reason:'no-compatible-com-track',alternatives};
    const out={...flags,state:'planned',durationMs,heightM,picked:picked.id,alternatives,
      supportWindows:holds.map(({fromMs,toMs,feet})=>({fromMs,toMs,feet}))};
    originals.set(out,{durationMs,heightM,holds,segs:picked.segs});
    return out;
  }

  function at(original,t,side) {
    const p=originals.get(original);
    need(p,'use the original successful stance.plan in this run');
    need(int(t,0,p.durationMs),'atMs must be an integer within the shot');
    if(side===undefined)side=t===p.durationMs?'left':'right';
    need((side==='left'&&t>0)||(side==='right'&&t<p.durationMs),'only the inside limit exists at each shot endpoint');
    const choose=(x,a,b)=>side==='left'?a<t&&t<=b:a<=t&&t<b;
    const seg=p.segs.find(s=>choose(s,s.t0,s.t1)),hold=p.holds.find(h=>choose(h,h.fromMs,h.toMs));
    const {com,resultant,velocityMps,accelerationMps2}=evaluate(seg,t);
    const marginM=Math.min(...hold.edges.map(e=>dot(e.inward,resultant)-e.constant));
    return {...flags,state:'modeled',atMs:t,side,com:[...com,p.heightM],resultant,velocityMps,accelerationMps2,marginM,
      frictionNeeded:norm(accelerationMps2)/G,
      support:{feet:hold.feet.slice(),polygon:hold.polygon.map(pt=>pt.slice())}};
  }
  return {globals:{stance:{plan,at}}};
}
