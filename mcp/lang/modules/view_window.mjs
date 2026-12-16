// Continuous intervals for authored marker rays, translating cameras and
// translating fixed-basis opaque proxy boxes. No game state, image or control.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toWorld} from './spatial.mjs';

const tags=['virtual coverage','moving occlusion','cinematography','continuous visibility','camera truck','foreground blockers','offline'];
const demo='const b={durationS:2,views:{straight:{pos:[0,0,1.3],rotDeg:[0,0,0],fov:60},side:{pos:[3,0,1.3],rotDeg:[0,0,0],fov:60}},targets:{actor:{pos:[0,6,1.3],marks:{face:[0,0,0]}}},blockers:{wing:{keys:[[0,[-1,3,1.3]],[2,[1,3,1.3]]],min:[-.09,-.1,-.5],max:[.09,.1,.5]}},beats:{line:{fromS:0,toS:2,must:["actor:face"]}}};';
export const api=[
  {name:'viewWindow.plan',sig:'viewWindow.plan({durationS,views,targets,blockers?,beats,padM?,maxWork?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",view,attempts,visualConfirmed:null,executed:false}',
    summary:'Offline. Choose the first authored translating camera that retains every declared landmark-visibility beat against translating fixed-orientation proxy boxes. Analytic relative ray/slab events catch crop and short occlusions between keys, including isolated boundary contacts. Named rays only, not footage, meshes or a game action.',
    example:demo+'return viewWindow.plan(b);'},
  {name:'viewWindow.audit',sig:'viewWindow.audit(brief,{view,beat?,from=0,limit=12})',tags,
    returns:'{state:"checked"|"blocked"|"inconclusive",view,beats,windows?,next?,executed:false,visualConfirmed:null}',
    summary:'Offline. Independently re-evaluate one candidate against supplied moving marks, optics and blockers. Page exact modeled visible or blocked beat intervals, retaining closed/open endpoints and first failing marker. No trusted run receipt or measured visibility.',
    example:demo+'return viewWindow.audit(b,{view:"straight",beat:"line"});'},
];

const rad=Math.PI/180, E=1e-11, RAY_E=2e-10;
const nanos=t=>Math.round(t*1e9);
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const budgetHit=Symbol('viewWindow budget');
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const sum=(a,b)=>a.map((v,k)=>v+b[k]);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,f)=>a.map(v=>v*f);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0);
const axes=f=>[f.right,f.forward,f.up];
const local=(f,p)=>axes(f).map(v=>dot(v,p));
const frame=(rot)=>axesFromRotation(rot);
const line=(a,b)=>[a,b-a];
const val=([a,b],u)=>a+b*u;
const minus=([a,b],[c,d])=>[a-c,b-d];
const prod=([a,b],[c,d])=>[a*c,a*d+b*c,b*d];
const dist=(a,b)=>Math.hypot(...sub(a,b));
const state=(s,x={})=>({...evidence,state:s,...x});

function copy(input,need){
  let limit=26000;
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
      need(typeof k==='string'&&k.length<=70&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}
function at(keys,t){
  if(keys.length===1)return keys[0][1];
  const i=keys.findIndex(q=>q[0]>=t);
  if(i<=0)return keys[0][1];
  const [tb,b]=keys[i], [ta,a]=keys[i-1];
  return sum(a,mul(sub(b,a),(t-ta)/(tb-ta)));
}
function emit(roots,x){
  if(x>E&&x<1-E&&Number.isFinite(x))roots.push(x);
}
function linearRoots(roots,[a,b]){
  if(b!==0)emit(roots,-a/b);
}
function quadraticRoots(roots,[c,b,a]){
  const scale=Math.max(Math.abs(a),Math.abs(b),Math.abs(c));
  if(!scale)return;
  a/=scale;b/=scale;c/=scale;
  if(Math.abs(a)<=1e-15){linearRoots(roots,[c,b]);return;}
  const disc=b*b-4*a*c;
  // Expand a small negative roundoff to the repeated root. Classification
  // still happens against the original ray quantities, never the roots.
  if(disc < -1e-15)return;
  const sq=Math.sqrt(Math.max(0,disc)), q=-.5*(b+(b<0?-sq:sq));
  if(q===0)emit(roots,-b/(2*a));
  else {emit(roots,q/a);emit(roots,c/q);}
}
function frustum(c,p0,p1){
  const [l,t,r,b]=c.safe;
  const f=([x,y,z])=>[
    ['near',y-c.nearM],['far',c.farM-y],
    ['left',x-(l-.5)*2*c.tx*y],['right',(r-.5)*2*c.tx*y-x],
    ['top',(.5-t)*2*c.ty*y-z],['bottom',z-(.5-b)*2*c.ty*y],
  ];
  const a=f(p0), z=f(p1);
  return a.map(([name,v],i)=>[name,line(v,z[i][1])]);
}
function slab(block,eye0,eye1,p0,p1,t0,t1){
  const b0=at(block.keys,t0), b1=at(block.keys,t1);
  const c0=local(block.basis,sub(eye0,b0)), c1=local(block.basis,sub(eye1,b1));
  const d0=local(block.basis,sub(p0,eye0)), d1=local(block.basis,sub(p1,eye1));
  return {id:block.id,coords:c0.map((v,k)=>line(v,c1[k])),dirs:d0.map((v,k)=>line(v,d1[k])),min:block.min,max:block.max};
}
function slabEvents(f,roots){
  const fractions=f.coords.map((c,k)=>{
    const d=f.dirs[k];
    linearRoots(roots,d);
    return [f.min[k],f.max[k]].map(h=>{
      const n=minus([h,0],c);
      linearRoots(roots,n);linearRoots(roots,minus(n,d));
      return [n,d];
    });
  });
  // When two different slab bounds exchange which is first, their
  // affine-over-affine fractions are equal: N1*D2 - N2*D1 = 0.
  for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)
    for(const [n,d] of fractions[i])for(const [N,D] of fractions[j]){
      const a=prod(n,D), b=prod(N,d);
      quadraticRoots(roots,a.map((v,k)=>v-b[k]));
    }
}
function ray(f,u){
  let lo=0,hi=1,inside=true;
  for(let k=0;k<3;k++){
    const c=val(f.coords[k],u),d=val(f.dirs[k],u);
    const [l,r]=[f.min[k]-c,f.max[k]-c];
    if(l>E||r<-E)inside=false;
    if(Math.abs(d)<1e-14){
      if(l>E||r<-E)return null;
    }else{
      const a=l/d,b=r/d;
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
      if(lo>hi+RAY_E)return null;
    }
  }
  return {blocker:f.id,part:inside?'cameraInside':'occluded'};
}
function critical(c,beat,model,t0,t1,w){
  const eye0=at(c.keys,t0),eye1=at(c.keys,t1),roots=[];
  const markers=beat.refs.map(id=>{
    w.spend();
    const m=model.marks.get(id), p0=sum(at(m.keys,t0),m.offset), p1=sum(at(m.keys,t1),m.offset);
    const planes=frustum(c,local(c.basis,sub(p0,eye0)),local(c.basis,sub(p1,eye1)));
    for(const [,values] of planes)linearRoots(roots,values);
    const boxes=model.blockers.map(b=>{
      w.spend();
      const f=slab(b,eye0,eye1,p0,p1,t0,t1);
      slabEvents(f,roots);return f;
    });
    return {id,planes,boxes};
  });
  roots.sort((a,b)=>a-b);
  return {markers,cuts:roots.filter((x,i)=>i===0||x-roots[i-1]>E)};
}
function evaluate(prepared,beat,u,w){
  const bad=[], visible=new Set();
  for(const m of prepared.markers){
    w.spend();
    const off=m.planes.find(([,q])=>val(q,u)<-E);
    if(off){bad.push({mark:m.id,part:'framing',edge:off[0]});continue;}
    let hit=null;
    for(const b of m.boxes){
      w.spend();hit=ray(b,u);
      if(hit)break;
    }
    if(hit)bad.push({mark:m.id,...hit});
    else visible.add(m.id);
  }
  const mustMiss=beat.must.filter(k=>!visible.has(k)), poolVisible=beat.pool.filter(k=>visible.has(k)).length;
  return {good:mustMiss.length===0&&poolVisible>=beat.minPool,mustMiss,poolVisible,neededPool:beat.minPool,blocked:bad};
}
function windowReport(beat,c,model,w){
  const times=[beat.fromS,beat.toS];
  const tracks=[c.keys,...beat.refs.map(k=>model.marks.get(k).keys),...model.blockers.map(q=>q.keys)];
  for(const tr of tracks)for(const [t] of tr)if(t>beat.fromS&&t<beat.toS)times.push(t);
  const cut=[...new Set(times)].sort((a,b)=>a-b);
  const windows=[];
  let firstFailure=null, totalVisibleS=0;
  function add(from,to,includeFrom,includeTo,observed,when){
    if(!observed.good&&firstFailure===null)firstFailure={atS:when,atNs:nanos(when),...observed};
    if(observed.good)totalVisibleS+=to-from;
    const pass=observed.good?'visible':'blocked', old=windows.at(-1);
    if(old&&old.state===pass&&old.toS===from&&(old.includesTo||includeFrom)){
      old.toS=to;old.toNs=nanos(to);old.includesTo=includeTo;
    }else windows.push({state:pass,fromS:from,toS:to,fromNs:nanos(from),toNs:nanos(to),includesFrom:includeFrom,includesTo:includeTo});
  }
  if(cut.length===1){
    const t=cut[0], e=critical(c,beat,model,t,t,w);
    add(t,t,true,true,evaluate(e,beat,0,w),t);
  }else for(let i=1;i<cut.length;i++){
    const a=cut[i-1],b=cut[i], e=critical(c,beat,model,a,b,w);
    const when=u=>u===0?a:u===1?b:a+(b-a)*u;
    if(i===1)add(a,a,true,true,evaluate(e,beat,0,w),a);
    const ends=[0,...e.cuts,1];
    for(let k=1;k<ends.length;k++){
      const lo=ends[k-1],hi=ends[k], m=(lo+hi)/2, left=when(lo),right=when(hi);
      if(right<=left)continue;
      add(left,right,false,false,evaluate(e,beat,m,w),when(m));
      add(right,right,true,true,evaluate(e,beat,hi,w),right);
    }
  }
  return {windows,summary:{beat:beat.id,fromS:beat.fromS,toS:beat.toS,
    visibleContinuously:firstFailure===null,totalVisibleS,windowCount:windows.length,firstFailure}};
}

export function install({GtaError}){
  const need=(x,why)=>{if(!x)throw new GtaError('viewWindow: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function names(o,min,max,label){
    const k=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(k.length,min,max)&&k.every(id)&&new Set(k.map(x=>x.toLowerCase())).size===k.length,
      label+' needs '+min+'–'+max+' distinct names');
    return k;
  }
  function context(input){
    const m=copy(input,need);
    fields(m,['durationS','views','targets','blockers','beats','padM','maxWork'],'brief');
    const {durationS,views,targets,blockers={},beats,padM=.002,maxWork=160000}=m;
    need(finite(durationS,.01,180)&&finite(padM,0,.5)&&Number.isInteger(maxWork)&&finite(maxWork,1,500000),'invalid duration, padding or work cap');
    function keys({pos,keys},label){
      need((pos===undefined)!==(keys===undefined),label+' needs either pos or keys');
      if(pos!==undefined){need(vec(pos,3,5000),label+' invalid static position');return [[0,pos]];}
      need(Array.isArray(keys)&&finite(keys.length,2,16)&&keys[0]?.[0]===0&&keys.at(-1)?.[0]===durationS,
        label+' track needs 2–16 ordered keys spanning 0 through durationS');
      let last=-1;
      for(const row of keys){
        need(Array.isArray(row)&&row.length===2&&finite(row[0],0,durationS)&&row[0]>last&&vec(row[1],3,5000),label+' invalid position key');
        last=row[0];
      }
      return keys;
    }
    function rotation(r,label){
      need(vec(r,3,3600),label+' invalid fixed pitch, roll, yaw rotation');
      return frame(r);
    }
    const cameras=Object.fromEntries(names(views,1,6,'views').map(k=>{
      const v=views[k];fields(v,['pos','keys','rotDeg','fov','aspect','safe','nearM','farM'],k);
      const {rotDeg=[0,0,0],fov,aspect=16/9,safe=[0,0,1,1],nearM=.08,farM=300}=v;
      need(finite(fov,10,130)&&finite(aspect,.25,4)&&vec(safe,4,1)&&safe.every(x=>x>=0)&&
        safe[2]-safe[0]>=.01&&safe[3]-safe[1]>=.01&&finite(nearM,.04,10)&&finite(farM,nearM+.01,8000),
        k+' invalid lens, depth, aspect or safe rectangle');
      const ty=Math.tan(fov*rad/2);
      return [k,{keys:keys(v,k),basis:rotation(rotDeg,k),tx:ty*aspect,ty,safe,nearM,farM}];
    }));
    const marks=new Map();
    for(const k of names(targets,1,6,'targets')){
      const q=targets[k];fields(q,['pos','keys','rotDeg','marks'],k);
      const basis=rotation(q.rotDeg??[0,0,0],k), track=keys(q,k), offsets=[];
      for(const localId of names(q.marks,1,8,k+' marks')){
        const v=q.marks[localId];
        need(vec(v,3,25)&&offsets.every(x=>dist(x,v)>=.001),k+' marks need distinct local positions');
        offsets.push(v);
        marks.set(k+':'+localId,{keys:track,offset:toWorld({pos:[0,0,0],...basis},v)});
      }
    }
    need(marks.size<=24,'at most 24 landmarks across targets');
    const boxes=names(blockers,0,12,'blockers').map(k=>{
      const q=blockers[k];fields(q,['pos','keys','rotDeg','min','max'],k);
      need(vec(q.min,3,100)&&vec(q.max,3,100)&&q.min.every((x,j)=>q.max[j]-x>=.002),k+' invalid opaque box');
      return {id:k,keys:keys(q,k),basis:rotation(q.rotDeg??[0,0,0],k),
        min:q.min.map(x=>x-padM),max:q.max.map(x=>x+padM)};
    });
    const definitions=names(beats,1,12,'beats').map(k=>{
      const b=beats[k];fields(b,['fromS','toS','must','pool','minPool'],k);
      const {fromS,toS,must=[],pool=[],minPool=pool.length}=b;
      need(finite(fromS,0,durationS)&&finite(toS,fromS,durationS)&&Array.isArray(must)&&Array.isArray(pool)&&
        Number.isInteger(minPool)&&finite(minPool,0,pool.length)&&must.length+minPool>0,k+' invalid time or visibility rule');
      const refs=[...must,...pool];
      need(refs.every(x=>typeof x==='string'&&marks.has(x))&&new Set(refs).size===refs.length&&refs.length<=16,
        k+' needs distinct qualified target:mark labels (at most 16)');
      return {id:k,fromS,toS,must,pool,minPool,refs};
    });
    return {marks,cameras,blockers:boxes,beats:definitions,maxWork};
  }
  function work(limit){
    return {used:0,spend(){
      if(this.used>=limit)throw budgetHit;
      this.used++;
    }};
  }
  function plan(input){
    const c=context(input), w=work(c.maxWork), attempts=[];
    const names=Object.keys(c.cameras);
    try{
      for(const view of names){
        const beats=[];
        for(const beat of c.beats)beats.push(windowReport(beat,c.cameras[view],c,w).summary);
        const ok=beats.every(s=>s.visibleContinuously);
        attempts.push({view,ok,beats});
        if(ok)return state('planned',{view,attempts,work:w.used,untried:names.length-attempts.length});
      }
    }catch(e){
      if(e!==budgetHit)throw e;
      return state('inconclusive',{view:null,reason:'searchBudget',work:w.used,attempts,untried:names.length-attempts.length});
    }
    return state('blocked',{view:null,reason:'noCameraMeetsAllBeats',attempts,work:w.used,untried:0});
  }
  function audit(input,options){
    const c=context(input), o=copy(options,need);
    fields(o,['view','beat','from','limit'],'audit');
    const {view,beat,from=0,limit=12}=o;
    need(typeof view==='string'&&own(c.cameras,view)&&
      (beat===undefined||typeof beat==='string'&&c.beats.some(b=>b.id===beat))&&
      Number.isInteger(from)&&finite(from,0,500000)&&Number.isInteger(limit)&&finite(limit,1,16),'invalid audit view, beat or page');
    const selected=beat===undefined?c.beats:c.beats.filter(b=>b.id===beat), w=work(c.maxWork);
    try{
      const out=selected.map(b=>windowReport(b,c.cameras[view],c,w)), summaries=out.map(x=>x.summary);
      const all=beat===undefined?null:out[0].windows;
      return state(summaries.every(b=>b.visibleContinuously)?'checked':'blocked',{view,beats:summaries,work:w.used,
        windows:all===null?null:all.slice(from,from+limit),next:all!==null&&from+limit<all.length?from+limit:null});
    }catch(e){
      if(e!==budgetHit)throw e;
      return state('inconclusive',{view,reason:'searchBudget',beats:[],work:w.used,windows:null,next:null});
    }
  }
  return {globals:{viewWindow:{plan,audit}}};
}
