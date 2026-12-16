// Geometric route drafts over explicitly modeled virtual levels. No navmesh,
// controls, runtime observations, or physical support claims.
import {isProxy} from 'node:util/types';

const tags=['stage blocking','multiple levels','ramps','platforms','route search','headroom','body track','offline'];
const demo='const b={decks:{low:{min:[-3,-2],max:[0,2],z:0},high:{min:[4,-2],max:[7,2],z:1}},ramps:{walk:{from:"low",to:"high",start:[0,0],end:[4,0],widthM:1.2}},marks:{open:{deck:"low",xy:[-2,0]},close:{deck:"high",xy:[6,0]}},from:"open",to:"close",envelope:{widthM:.6,lengthM:.5,heightM:1.7}};';
export const api=[
  {name:'levelRoute.plan',sig:'levelRoute.plan({anchor?,decks,ramps?,marks,from,to,envelope,blockers?})',tags,
    returns:'{state:"planned"|"blocked",steps,localPath,worldPath,distanceM,diagnostics,executed:false,visualConfirmed:null}',
    summary:'Offline. Route an upright fixed-heading envelope between flat scenic decks using declared aligned ramp seams. Retain the whole modeled footprint, sweep headroom continuously through straight legs and sloped ramp solids, and find the shortest reachable path over supplied marks. No live navmesh, movement or real walkability.',
    example:demo+'return levelRoute.plan(b);'},
  {name:'levelRoute.check',sig:'levelRoute.check(brief,steps)',tags,
    returns:'{state:"checked"|"blocked",localPath,worldPath,distanceM,reason,executed:false,visualConfirmed:null}',
    summary:'Offline. Rebuild the exact geometric support and headroom on every saved directed leg. Require the current authored start and end, legal deck and ramp seams, and continuous clearance. Does not trust a saved success claim.',
    example:demo+'const p=levelRoute.plan(b);return levelRoute.check(b,p.steps);'},
  {name:'levelRoute.track',sig:'levelRoute.track(brief,steps,{speedMps?,id?}={})',tags,
    returns:'{state:"drafted"|"blocked",track:{id,keys:[[atS,worldPos],...]},durationS,executed:false,visualConfirmed:null}',
    summary:'Offline. Independently recheck a route and export an authored constant-distance-speed body-envelope bottom track in world XYZ and seconds, keeping every slope seam. No gait, balance or executable commands.',
    example:demo+'const p=levelRoute.plan(b);return levelRoute.track(b,p.steps,{speedMps:1.3});'},
];

const PE=1e-8, RAD=Math.PI/180;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const dict=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const pair=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const dot=(p,q)=>p[0]*q[0]+p[1]*q[1];
const sub=(p,q)=>p.map((s,k)=>s-q[k]);
const dist=(a,b)=>Math.hypot(...sub(a,b));
const linear=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
const clip=(x,l,h)=>Math.max(l,Math.min(h,x));
const turn=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const result=(state,x={})=>({...evidence,state,...x});
const blocked=(reason,x={})=>({reason,...x});
const flat=(p,z)=>[p[0],p[1],z];

function copy(x,need){
  let budget=12000;
  function read(o,dep){
    need(--budget>=0&&dep<=11,'bounded acyclic input required');
    if(o===null||['number','string','boolean','undefined'].includes(typeof o))return o;
    need(typeof o==='object'&&!isProxy(o),'expected only plain data');
    const arr=Array.isArray(o), proto=Object.getPrototypeOf(o), keys=Reflect.ownKeys(o);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===o.length&&o.length<=128,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,key] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(o,key);
      need(typeof key==='string'&&key.length<=68&&(!arr||key===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[key]=read(d.value,dep+1);
    }
    return out;
  }
  return read(x,0);
}

// Intersect the interval with the strict positive side of a linear function
// known at t=0 and t=1. Positive volume is distinguished from surface contact.
function positive(i,a,b){
  if(!i)return null;
  if(a>PE&&b>PE)return i;
  if(a<=PE&&b<=PE)return null;
  const t=(PE-a)/(b-a);
  const lo=a>PE?i[0]:Math.max(i[0],t), hi=a>PE?Math.min(i[1],t):i[1];
  return hi>lo?[lo,hi]:null;
}
function obb(name,kind,min,max,pos,yaw=0){
  const shift=turn(min.slice(0,2).map((v,k)=>(v+max[k])/2),yaw);
  return {name,kind,c:[pos[0]+shift[0],pos[1]+shift[1]],z:[pos[2]+min[2],pos[2]+max[2]],
    axes:[turn([1,0],yaw),turn([0,1],yaw)], h:min.slice(0,2).map((v,k)=>(max[k]-v)/2)};
}
function boxHit(a,b,half,height,q){
  let w=[0,1];
  for(const u of [[1,0],[0,1],...q.axes]){
    const h=half[0]*Math.abs(u[0])+half[1]*Math.abs(u[1])+
      q.h[0]*Math.abs(dot(q.axes[0],u))+q.h[1]*Math.abs(dot(q.axes[1],u));
    const da=dot(sub(a,q.c),u), db=dot(sub(b,q.c),u);
    w=positive(positive(w,h-da,h-db),h+da,h+db);
    if(!w)return null;
  }
  w=positive(positive(w,q.z[1]-a[2],q.z[1]-b[2]),a[2]+height-q.z[0],b[2]+height-q.z[0]);
  return w;
}
const slopeZ=(r,s)=>r.z0+r.rise*clip(s,0,r.length)/r.length;
const along=(r,xy)=>r.sign*(xy[r.axis]-r.start[r.axis]);
// The intersection footprint clips the moving rectangle against the static
// ramp ribbon. Its highest and lowest Z each have at most two breakpoints
// on a straight leg. Checking all pieces is exact for this authored model.
function rampHit(a,b,half,height,r){
  let w=[0,1];
  for(const k of [0,1]){
    w=positive(positive(w,r.max[k]+half[k]-a[k],r.max[k]+half[k]-b[k]),
      a[k]+half[k]-r.min[k],b[k]+half[k]-r.min[k]);
    if(!w)return null;
  }
  const lo=along(r,a), hi=along(r,b), reach=half[r.axis], ds=hi-lo;
  const shift=r.rise>0?reach:-reach, cuts=[w[0],w[1]];
  if(ds!==0)for(const d of [shift,-shift])for(const x of [0,r.length]){
    const t=(x-lo-d)/ds;
    if(t>w[0]&&t<w[1])cuts.push(t);
  }
  cuts.sort((p,q)=>p-q);
  const top=t=>slopeZ(r,lo+ds*t+shift);
  const bottom=t=>slopeZ(r,lo+ds*t-shift)-r.thicknessM;
  const z=t=>a[2]+(b[2]-a[2])*t;
  for(let i=1;i<cuts.length;i++){
    const l=cuts[i-1], h=cuts[i];
    if(h<=l)continue;
    const hit=positive(positive([0,1],top(l)-z(l),top(h)-z(h)),z(l)+height-bottom(l),z(h)+height-bottom(h));
    if(hit)return hit.map(t=>l+(h-l)*t);
  }
  return null;
}
function rampPath(r,half){
  const h=half[r.axis], shift=r.rise>0?h:-h;
  const alongs=[...new Set([-h,clip(-shift,-h,r.length+h),clip(r.length-shift,-h,r.length+h),r.length+h])].sort((a,b)=>a-b);
  return alongs.map(s=>{
    const xy=[...r.start];xy[r.axis]+=r.sign*s;
    return flat(xy,slopeZ(r,s+shift));
  });
}
function room(p,d,h){
  return [0,1].every(k=>p[k]-h[k]>=d.min[k]-PE&&p[k]+h[k]<=d.max[k]+PE);
}
const key=(from,to,ramp)=>[from,to,ramp??''].join('|');
const portal=(r,s)=>'@'+r+':'+s;

export function install({GtaError}){
  const need=(x,why)=>{if(!x)throw new GtaError('levelRoute: '+why);};
  const fields=(o,ks,label)=>need(dict(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function names(o,min,max,label){
    const labels=dict(o)?Object.keys(o):[];
    need(dict(o)&&finite(labels.length,min,max)&&labels.every(id)&&new Set(labels.map(x=>x.toLowerCase())).size===labels.length,
      label+' needs '+min+'–'+max+' distinct names');
    return labels;
  }
  function context(input){
    const b=copy(input,need);
    fields(b,['anchor','decks','ramps','marks','from','to','envelope','blockers'],'brief');
    const {anchor={pos:[0,0,0]},decks,ramps={},marks,from,to,envelope,blockers={}}=b;
    fields(anchor,['pos','yawDeg'],'anchor');
    const {pos,yawDeg=0}=anchor;
    need(pair(pos,3,100000)&&finite(yawDeg,-3600,3600),'invalid anchor position or heading');
    fields(envelope,['widthM','lengthM','heightM','padM','maxGrade'],'envelope');
    const {widthM,lengthM,heightM,padM=.05,maxGrade=.35}=envelope;
    need([widthM,lengthM,heightM].every(x=>finite(x,.02,12))&&finite(padM,0,2)&&finite(maxGrade,0,2),'invalid envelope sizes, pad or grade');
    const half=[widthM/2+padM,lengthM/2+padM], height=heightM+padM;
    const d=Object.fromEntries(names(decks,1,10,'decks').map(label=>{
      const q=decks[label];fields(q,['min','max','z','thicknessM'],label);
      const {min,max,z,thicknessM=.15}=q;
      need(pair(min,2,500)&&pair(max,2,500)&&max.every((v,k)=>v-min[k]>=.02)&&finite(z,-500,500)&&finite(thicknessM,.005,20),'invalid deck dimensions for '+label);
      return [label,{min,max,z,thicknessM}];
    }));
    const solids=[
      ...Object.entries(d).map(([label,q])=>obb(label,'deck',[...q.min,-q.thicknessM],[...q.max,0],[0,0,q.z])),
      ...names(blockers,0,24,'blockers').map(label=>{
        const q=blockers[label];fields(q,['pos','yawDeg','min','max'],label);
        const {pos,yawDeg=0,min,max}=q;
        need(pair(pos,3,500)&&pair(min,3,100)&&pair(max,3,100)&&max.every((v,k)=>v-min[k]>=.002)&&finite(yawDeg,-3600,3600),'invalid box '+label);
        return obb(label,'blocker',min,max,pos,yawDeg*RAD);
      }),
    ];
    const slopes=names(ramps,0,14,'ramps').map(label=>{
      const q=ramps[label];fields(q,['from','to','start','end','widthM','thicknessM','oneWay'],label);
      const {from,to,start,end,widthM,thicknessM=.15,oneWay=false}=q;
      need(typeof from==='string'&&own(d,from)&&typeof to==='string'&&own(d,to)&&from!==to&&
        pair(start,2,500)&&pair(end,2,500)&&finite(widthM,.02,30)&&finite(thicknessM,.005,20)&&typeof oneWay==='boolean','invalid ramp '+label);
      const delta=sub(end,start), axis=delta[0]===0?1:0, across=1-axis;
      const length=Math.abs(delta[axis]), sign=Math.sign(delta[axis]);
      const a=d[from],h=d[to], rise=h.z-a.z;
      need(delta[across]===0&&length>=.05&&Math.abs(rise)>=.005,label+' needs a level change and axis-aligned run');
      need(Math.abs(start[axis]-(sign>0?a.max[axis]:a.min[axis]))<=PE&&
        Math.abs(end[axis]-(sign>0?h.min[axis]:h.max[axis]))<=PE,label+' must meet opposite deck boundary faces');
      const lo=start[across]-widthM/2, hi=start[across]+widthM/2;
      need([a,h].every(deck=>lo>=deck.min[across]-PE&&hi<=deck.max[across]+PE),label+' seam width must fully meet both decks');
      const min=[],max=[];min[axis]=Math.min(start[axis],end[axis]);max[axis]=Math.max(start[axis],end[axis]);
      min[across]=lo;max[across]=hi;
      return {label,from,to,start,end,axis,across,length,sign,rise,z0:a.z,thicknessM,oneWay,min,max,widthM};
    });
    const nodes=new Map();
    for(const label of names(marks,2,30,'marks')){
      const q=marks[label];fields(q,['deck','xy'],label);
      need(typeof q.deck==='string'&&own(d,q.deck)&&pair(q.xy,2,500),label+' needs a deck and local XY');
      nodes.set(label,{deck:q.deck,p:flat(q.xy,d[q.deck].z)});
    }
    need(typeof from==='string'&&nodes.has(from)&&typeof to==='string'&&nodes.has(to)&&from!==to,'choose distinct named route endpoints');
    const routes=new Map(), rampIssues=[];
    for(const r of slopes){
      const path=rampPath(r,half), a=portal(r.label,'from'),z=portal(r.label,'to');
      const x={from:a,to:z,ramp:r.label}, reverse={from:z,to:a,ramp:r.label};
      nodes.set(a,{deck:r.from,p:path[0]});nodes.set(z,{deck:r.to,p:path.at(-1)});
      const issue=half[r.across]*2>r.widthM+PE?blocked('rampWidth',{actual:r.widthM,required:half[r.across]*2}):
        Math.abs(r.rise)/r.length>maxGrade+PE?blocked('rampGrade',{actual:Math.abs(r.rise)/r.length,limit:maxGrade}):null;
      if(issue)rampIssues.push({ramp:r.label,...issue});
      routes.set(key(a,z,r.label),{step:x,path,issue});
      if(!r.oneWay)routes.set(key(z,a,r.label),{step:reverse,path:[...path].reverse(),issue});
    }
    const world=p=>{
      const xy=turn(p,yawDeg*RAD);
      return [pos[0]+xy[0],pos[1]+xy[1],pos[2]+p[2]];
    };
    return {d,half,height,nodes,from,to,routes,slopes,solids,world,rampIssues};
  }

  function sweep(c,path){
    const spans=path.length>1?path.slice(1).map((b,i)=>[path[i],b]):[[path[0],path[0]]];
    for(const [leg,[a,b]] of spans.entries()){
      let first=null;
      for(const q of c.solids){
        const hit=boxHit(a,b,c.half,c.height,q);
        if(hit&&(!first||hit[0]<first.span[0]))first={kind:q.kind,obstacle:q.name,span:hit};
      }
      for(const r of c.slopes){
        const hit=rampHit(a,b,c.half,c.height,r);
        if(hit&&(!first||hit[0]<first.span[0]))first={kind:'ramp',obstacle:r.label,span:hit};
      }
      if(first)return blocked('occupied',{leg,...first,localAt:linear(a,b,(first.span[0]+first.span[1])/2)});
    }
    return null;
  }
  function atNode(c,label){
    const q=c.nodes.get(label);
    if(!room(q.p,c.d[q.deck],c.half))return blocked('supportEdge',{mark:label,deck:q.deck});
    const f=sweep(c,[q.p]);
    return f&&{mark:label,...f};
  }
  function leg(c,step){
    const {from,to,ramp}=step, a=c.nodes.get(from),b=c.nodes.get(to);
    if(!a||!b||from===to)return {failure:blocked('unknownLeg',{from,to})};
    if(!room(a.p,c.d[a.deck],c.half)||!room(b.p,c.d[b.deck],c.half))
      return {failure:blocked('supportEdge',{from,to})};
    const route=ramp===undefined?null:c.routes.get(key(from,to,ramp));
    if(ramp!==undefined&&!route)return {failure:blocked('unknownRampLeg',{from,to,ramp})};
    if(ramp===undefined&&a.deck!==b.deck)return {failure:blocked('deckTeleport',{from,to})};
    if(route?.issue)return {failure:route.issue};
    // A flat deck is convex. Both padded endpoint footprints inside the
    // rectangle imply support of the entire swept flat span.
    const path=route?.path??[a.p,b.p], failure=sweep(c,path);
    if(failure)return {failure};
    return {path,distanceM:path.slice(1).reduce((s,p,k)=>s+dist(p,path[k]),0)};
  }
  function replay(c,raw){
    const steps=copy(raw,need);
    need(Array.isArray(steps)&&steps.length>0&&steps.length<=84,'steps must contain 1–84 directed legs');
    const start=atNode(c,c.from), end=atNode(c,c.to);
    if(start||end)return result('blocked',start??end);
    let at=c.from,distanceM=0;
    const path=[];
    for(const [i,step] of steps.entries()){
      fields(step,['from','to','ramp'],'step');
      need(typeof step.from==='string'&&typeof step.to==='string'&&(step.ramp===undefined||typeof step.ramp==='string'),'invalid step labels');
      if(step.from!==at)return result('blocked',blocked('brokenChain',{at,actual:step.from,step:i}));
      const q=leg(c,step);
      if(q.failure)return result('blocked',{...q.failure,step:i});
      for(const p of q.path)if(!path.length||dist(path.at(-1),p)>PE)path.push(p);
      distanceM+=q.distanceM;
      at=step.to;
    }
    if(at!==c.to)return result('blocked',blocked('missingDestination',{at,expected:c.to}));
    return result('checked',{steps,localPath:path,worldPath:path.map(c.world),distanceM});
  }
  function plan(input){
    const c=context(input), start=atNode(c,c.from), end=atNode(c,c.to);
    if(start||end)return result('blocked',{steps:null,...(start??end)});
    const distance=new Map([[c.from,0]]), previous=new Map(), seen=new Set();
    let examined=0;
    const diagnostics=[...c.rampIssues].slice(0,10);
    const outgoing=new Map();
    for(const step of c.routes.values()){
      const list=outgoing.get(step.step.from)??[];list.push(step.step);outgoing.set(step.step.from,list);
    }
    const candidates=[...c.nodes.keys()];
    while(seen.size<c.nodes.size){
      let current=null,value=Infinity;
      for(const [label,d] of distance)if(!seen.has(label)&&d<value){current=label;value=d;}
      if(current===null||current===c.to)break;
      seen.add(current);
      const node=c.nodes.get(current), steps=[
        ...candidates.filter(k=>k!==current&&!seen.has(k)&&c.nodes.get(k).deck===node.deck).map(k=>({from:current,to:k})),
        ...(outgoing.get(current)??[]).filter(s=>!seen.has(s.to)),
      ];
      for(const step of steps){
        const q=leg(c,step);examined++;
        if(q.failure&&diagnostics.length<10)diagnostics.push({...step,...q.failure});
        if(!q.failure&&value+q.distanceM<(distance.get(step.to)??Infinity)-PE){
          distance.set(step.to,value+q.distanceM);previous.set(step.to,step);
        }
      }
    }
    if(!previous.has(c.to))return result('blocked',{steps:null,reason:'noModeledRoute',diagnostics,examined});
    const steps=[];
    for(let k=c.to;k!==c.from;){
      const s=previous.get(k);steps.push(s);k=s.from;
    }
    const out=replay(c,steps.reverse());
    if(out.state!=='checked')return result('blocked',{steps:null,reason:'internalReplay',detail:out});
    return {...out,state:'planned',diagnostics,examined};
  }
  const check=(input,steps)=>replay(context(input),steps);
  function track(input,steps,options={}){
    const o=copy(options,need);
    fields(o,['speedMps','id'],'track options');
    const {speedMps=1.25,id:label='levelRoute'}=o;
    need(finite(speedMps,.05,12)&&id(label),'invalid track speed or id');
    const c=check(input,steps);
    if(c.state!=='checked')return c;
    let at=0;
    const keys=c.worldPath.map((world,i)=>{
      if(i)at+=dist(c.localPath[i],c.localPath[i-1])/speedMps;
      return [at,world];
    });
    // Bound format compatibility to the downstream module's actual limits.
    const limbCompatible=keys.length>=2&&keys.length<=12&&finite(at,.05,120)&&
      keys.every(([_,v])=>pair(v,3,10000));
    return result('drafted',{track:{id:label,keys},durationS:at,limbCompatible});
  }
  return {globals:{levelRoute:{plan,check,track}}};
}
