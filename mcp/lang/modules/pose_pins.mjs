// Constrained multi-pin keyed rehearsal, using authored virtual rigs only.
import {isProxy} from 'node:util/types';
const tags=['pose refit','multi-pin inverse kinematics','wrist anchor','articulated rig','keyed rehearsal','asymmetric retarget','export pose','offline'];
const example='const p=posePins.rehearse({rig:{root:{parent:null},shoulder:{parent:"root",offset:[0,0,0],axes:[{axis:[0,0,1],minDeg:-100,maxDeg:100}]},elbow:{parent:"shoulder",offset:[.4,0,0],axes:[{axis:[0,0,1],minDeg:0,maxDeg:145,preferDeg:20}]},hand:{parent:"elbow",offset:[.35,0,0]}},frames:[{atS:0,root:[0,0,0],pins:[{id:"mark",joint:"hand",position:[.58,.2,0]}]},{atS:1,root:[0,0,0],pins:[{id:"mark",joint:"hand",position:[.50,.27,0]}]}]});';
export const api=[
  {name:'posePins.rehearse',tags,sig:'posePins.rehearse({rig,frames,iterations=65,starts=4,budget=1800})',
    required:['state','frames','executed'],returns:'{state,reason?,frames,search,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Refit several world landmark and orientation pins jointly per supplied keyed pose, within explicit rooted translation and rotational axes. Uses authored local-pose seeds and bounded numeric inverse kinematics. Export is gated on all keys; between-key motion and actual contact are not proved. See docs/pose-pins.md.',example:example+'\nreturn p;'},
  {name:'posePins.at',tags,sig:'posePins.at(originalPlan,index,{joints}={})',required:['state','pins','executed'],
    returns:'{state,atS,root,pins,joints,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Inspect per-pin residuals, near-limit controls and the calculated world pose at an authored key. Inspectable drafts are not exportable when constraints missed.',example:example+'\nreturn posePins.at(p,1);'},
  {name:'posePins.retry',tags,sig:'posePins.retry(originalPlan,index,{root?,rootBounds?,rotations?,pins?})',
    required:['state','frames','executed'],returns:'{state,frames,search,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Explicitly replace constraints/seed for one authored key and continue the complete rehearsal, with previously solved controls as warm starts. Replaces only the named fields; never relaxes other pins automatically.',example:example+'\nreturn posePins.retry(p,1,{pins:[{id:"mark",joint:"hand",position:[.53,.22,0]}]});'},
  {name:'posePins.keys',tags,sig:'posePins.keys(originalPlan,{fromIndex=0,limit=3}={})',required:['state','frames','rig','executed'],
    returns:'{state,rig,frames,nextIndex,totalFrames,rotationConvention,executed:false,visualConfirmed:null}',
    summary:'Offline. Export an accepted complete keyed rehearsal as neutral rig geometry and precise root/local XYZW pose pages, compatible with rigMirror input. Does not export failed or incomplete sequences.',example:example+'\nreturn p.state==="planned"?posePins.keys(p):p;'}
];
export const checks=[{name:'a virtual multi-key arm refit meets both authored target marks',
  code:example+'\nreturn p.state==="planned" && posePins.keys(p).totalFrames===2 && !p.executed;'}];

const R=Math.PI/180,E=1e-8,identity=[0,0,0,1],basis=[[1,0,0],[0,1,0],[0,0,1]];
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'provided-kinematic-pose-refit',executed:false,visualConfirmed:null,runtimeContact:null,rigBound:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(q,[...v,0]),conj(q)).slice(0,3);
const aq=(axis,t)=>[...mul(axis,Math.sin(t/2)),Math.cos(t/2)];
const angle=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b));
function apply(m,f,x){
  const tree=Object.create(null),local=Object.create(null),root=x.slice(0,3),dr=[];
  for(const j of m.joints){
    const parent=j.parent===null?null:tree[j.parent],pivot=parent?add(parent.p,turn(parent.q,j.offset)):root;
    let delta=f.base[j.id]??identity;
    const bindQ=qm(parent?.q??identity,j.rest);
    for(const d of j.dofs){
      const world=turn(qm(bindQ,delta),d.axis);
      dr[d.index]={axis:world,pivot};
      delta=unit(qm(delta,aq(d.axis,x[d.index])));
    }
    local[j.id]=delta;
    tree[j.id]={p:pivot,q:unit(qm(bindQ,delta))};
  }
  return {tree,local,root,dr};
}
function exportedFK(m,root,local){
  const tree=Object.create(null);
  for(const j of m.joints){
    const parent=j.parent===null?null:tree[j.parent], pos=parent?add(parent.p,turn(parent.q,j.offset)):root;
    tree[j.id]={p:pos,q:unit(qm(parent?.q??identity,qm(j.rest,local[j.id])))};
  }
  return tree;
}
function pinRead(tree,p){
  const frame=tree[p.joint],pos=add(frame.p,turn(frame.q,p.offset)),dir=p.direction?turn(frame.q,p.localDirection):null;
  const e= p.target?norm(sub(p.target,pos)):null, a=dir?angle(p.direction,dir):null;
  const ratio=Math.max(e===null?0:e/p.posTol,a===null?0:a/p.angleTol);
  return {pos,dir,e,a,ratio};
}
function evaluate(m,f,x,derivatives){
  const model=apply(m,f,x),rows=[],pins=[];
  let peak=0,cost=0;
  function branch(desired,actual,posLike,k,ids){
    const delta=sub(desired,actual);
    cost+=dot(delta,delta)*k*k;
    if(!derivatives)return;
    const partials=Array.from({length:x.length},()=>[0,0,0]);
    if(posLike)for(let i=0;i<3;i++)partials[i]=basis[i];
    for(const i of ids){
      const dof=model.dr[i];partials[i]=cross(dof.axis,posLike?sub(actual,dof.pivot):actual);
    }
    for(let i=0;i<3;i++)rows.push({j:partials.map(v=>v[i]*k),r:delta[i]*k});
  }
  for(const p of f.pins){
    const q=pinRead(model.tree,p),k=Math.sqrt(p.weight);
    if(p.target)branch(p.target,q.pos,true,k,p.indices);
    if(p.direction)branch(p.direction,q.dir,false,k*p.directionScale,p.indices);
    peak=Math.max(peak,q.ratio);
    pins.push({id:p.id,joint:p.joint,position:q.pos,direction:q.dir,errorM:q.e,errorRadians:q.a,ratio:q.ratio,
      positionToleranceM:p.target?p.posTol:null,angleToleranceDeg:p.direction?p.angleTol/R:null});
  }
  return {model,rows,pins,peak,cost};
}
function gaussian(A,b) {
  const n=b.length;
  for(let k=0;k<n;k++){
    let j=k;
    for(let i=k+1;i<n;i++)if(Math.abs(A[i][k])>Math.abs(A[j][k]))j=i;
    if(Math.abs(A[j][k])<1e-13)return null;
    [A[k],A[j]]=[A[j],A[k]];[b[k],b[j]]=[b[j],b[k]];
    for(let i=k+1;i<n;i++){
      const c=A[i][k]/A[k][k];if(!c)continue;
      for(let j=k+1;j<n;j++)A[i][j]-=c*A[k][j];
      b[i]-=c*b[k];
    }
  }
  const x=Array(n).fill(0);
  for(let i=n-1;i>=0;i--){
    let v=b[i];for(let j=i+1;j<n;j++)v-=A[i][j]*x[j];
    x[i]=v/A[i][i];if(!Number.isFinite(x[i]))return null;
  }
  return x;
}
function step(q,x,lo,hi,damping) {
  const n=x.length,A=Array.from({length:n},()=>new Float64Array(n)),b=new Float64Array(n);
  for(const {j,r} of q.rows)for(let i=0;i<n;i++){
    b[i]+=j[i]*r;for(let k=0;k<=i;k++)A[i][k]+=j[i]*j[k];
  }
  for(let i=0;i<n;i++)for(let k=0;k<i;k++)A[k][i]=A[i][k];
  for(let i=0;i<n;i++){
    if(hi[i]-lo[i]<E||x[i]<=lo[i]+E&&b[i]<0||x[i]>=hi[i]-E&&b[i]>0){
      for(let j=0;j<n;j++){A[i][j]=0;A[j][i]=0;}
      A[i][i]=1;b[i]=0;
    }else A[i][i]+=damping;
  }
  return gaussian(A,b);
}
function solve(m,f,warm,work){
  const lo=[...f.lo,...m.dofs.map(x=>x.lo)],hi=[...f.hi,...m.dofs.map(x=>x.hi)],
    start=[...f.root,...m.dofs.map(x=>x.prefer)], fit=x=>x.map((v,i)=>clamp(v,lo[i],hi[i]));
  for(const p of f.pins)if(p.target){
    const best=p.target.map((v,i)=>clamp(v,lo[i],hi[i])),gap=norm(sub(p.target,best));
    if(gap>p.reach+p.posTol+E)return {state:'blocked',reason:'outside-maximum-chain-span',
      obstruction:{pin:p.id,joint:p.joint,targetDistanceMinM:round(gap),maximumSpanM:round(p.reach)},x:start,e:evaluate(m,f,start,false),lo,hi};
  }
  const seeds=[fit(warm??start),fit(start)];
  for(let j=1;seeds.length<m.starts+1;j++){
    seeds.push(start.map((v,i)=>{
      if(i<3||hi[i]-lo[i]<E)return v;
      const frac=(j+i)%2===0?.34:.66;return .35*v+.65*(lo[i]+frac*(hi[i]-lo[i]));
    }));
  }
  const seen=new Set();let best=null,attempts=0;
  for(const seed of seeds){
    const x0=fit(seed),h=x0.map(round).join(',');if(seen.has(h))continue;if(attempts>=m.starts)break;attempts++;seen.add(h);
    let x=x0,e=evaluate(m,f,x,true),damping=.001,stall=0;
    for(let i=0;i<=m.iterations;i++){
      if(!best||e.peak<best.e.peak-E||Math.abs(e.peak-best.e.peak)<E&&e.cost<best.e.cost)best={x,e};
      if(e.peak<=1+E) {
        const exported=exportedFK(m,e.model.root,e.model.local);
        if(f.pins.every(p=>pinRead(exported,p).ratio<=1+E))
          return {state:'planned',x,e,lo,hi};
        return {state:'unresolved',reason:'exported-fk-disagreed',x,e,lo,hi};
      }
      if(i===m.iterations||stall>9||work.steps>=m.budget)break;
      work.steps++;
      const d=step(e,x,lo,hi,damping);
      if(!d){damping*=6;stall++;continue;}
      let moved=false;
      for(const size of [1,.5,.25,.125]){
        const u=fit(x.map((v,j)=>v+clamp(d[j],-.42,.42)*size)),q=evaluate(m,f,u,true);
        if(q.cost<e.cost-1e-14){
          x=u;e=q;damping=Math.max(1e-8,damping*.6);moved=true;stall=0;break;
        }
      }
      if(!moved){damping=Math.min(1e5,damping*6);stall++;}
    }
    if(work.steps>=m.budget)break;
  }
  return {state:'unresolved',reason:work.steps>=m.budget?'solver-budget':'numeric-solver-missed-pins',...best,lo,hi};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('posePins: '+why);};
  function clone(v,b={left:7000},d=0) {
    if(--b.left<0||d>10)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>100||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');
        return clone(desc[i].value,b,d+1);
      });
    }
    const proto=Object.getPrototypeOf(v);
    if(proto!==null&&(isProxy(proto)||Object.getPrototypeOf(proto)!==null))fail('expected plain record');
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
  function quaternion(v,label){
    const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');
    return mul(q,1/n);
  }
  function direction(v,label){
    const x=tuple(v,3,-2,2,label);if(norm(x)<.01)fail('need a nonzero '+label);return unit(x);
  }
  function parse(q){
    fields(q,['rig','frames','iterations','starts','budget'],'spec');
    const names=plain(q.rig)?Object.keys(q.rig):[],dofs=[];
    if(names.length<2||names.length>18||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('provide 2–18 distinct joints');
    const all=Object.fromEntries(names.map(id=>{
      const j=q.rig[id];fields(j,['parent','offset','restQuat','axes'],'joint '+id);
      if(j.parent!==null&&(!names.includes(j.parent)||j.parent===id))fail('invalid parent of '+id);
      const offset=tuple(j.offset??[0,0,0],3,-4,4,'bind offset');
      if(j.parent===null&&norm(offset)>E)fail('root bind offset must be zero');
      if(j.parent!==null&&j.offset===undefined)fail('nonroot joints require a bind offset');
      const ax=j.axes??[];
      if(!Array.isArray(ax)||ax.length>3)fail('each joint can declare up to three ordered axes');
      const D=ax.map((d,i)=>{
        fields(d,['axis','minDeg','maxDeg','preferDeg'],'dof '+id);
        const lo=bounded(d.minDeg,-179,179,'minimum rotation'),hi=bounded(d.maxDeg,lo,179,'maximum rotation'),
          p=bounded(d.preferDeg??clamp(0,lo,hi),lo,hi,'preferred rotation');
        const degree={axis:direction(d.axis,'local joint axis'),lo:lo*R,hi:hi*R,prefer:p*R,index:3+dofs.length,joint:id,order:i};
        dofs.push(degree);return degree;
      });
      return [id,{id,parent:j.parent,offset,rest:quaternion(j.restQuat??identity,'bind rotation'),dofs:D}];
    }));
    if(names.filter(k=>all[k].parent===null).length!==1||dofs.length>24)fail('need one root and up to 24 authored angular controls');
    const joints=[],done=new Set();
    function visit(k,anc=new Set()){
      if(done.has(k))return;
      if(anc.has(k))fail('cyclic rig');
      anc.add(k);const j=all[k];
      if(j.parent!==null)visit(j.parent,anc);
      const prior=j.parent===null?null:all[j.parent];
      j.span=(prior?.span??0)+norm(j.offset);
      j.indices=[...(prior?.indices??[]),...j.dofs.map(d=>d.index)];
      joints.push(j);done.add(k);anc.delete(k);
    }
    names.forEach(k=>visit(k));
    if(!Array.isArray(q.frames)||q.frames.length<1||q.frames.length>12)fail('provide 1–12 keys');
    let prior=-1;
    const frames=q.frames.map(f=>{
      fields(f,['atS','root','rootBounds','rotations','pins'],'frame');
      const t=bounded(f.atS,0,120,'key time');if(t<=prior)fail('key times must increase strictly');prior=t;
      const root=tuple(f.root,3,-250,250,'base world root'),B=f.rootBounds??{min:root,max:root};
      fields(B,['min','max'],'root bounds');
      const lo=tuple(B.min,3,-250,250,'minimum root'),hi=tuple(B.max,3,-250,250,'maximum root');
      if(lo.some((v,i)=>hi[i]<v||hi[i]-v>3||root[i]<v||root[i]>hi[i]))fail('root bounds must contain base root and span at most 3 m per axis');
      const b=f.rotations??{};
      if(!plain(b)||Object.keys(b).some(k=>!names.includes(k)))fail('base rotations must name supplied joints');
      const base=Object.fromEntries(Object.entries(b).map(([k,v])=>[k,quaternion(v,'base rotation')]));
      if(!Array.isArray(f.pins)||f.pins.length<1||f.pins.length>14||f.pins.some(p=>!plain(p)||!id(p.id))||
        new Set(f.pins.map(p=>p.id.toLowerCase())).size!==f.pins.length)fail('provide 1–14 distinct pins per key');
      const pins=f.pins.map(p=>{
        fields(p,['id','joint','offset','position','positionM','localDirection','toward','angleDeg','directionScaleM','weight'],'pin');
        if(!id(p.joint)||!names.includes(p.joint))fail('unknown pin joint');
        if(p.position===undefined&&p.toward===undefined)fail('pin needs a position or a direction');
        const offset=tuple(p.offset??[0,0,0],3,-4,4,'pin local offset');
        const J=all[p.joint];
        return {id:p.id,joint:p.joint,indices:J.indices,reach:J.span+norm(offset),offset,
          target:p.position===undefined?null:tuple(p.position,3,-250,250,'world pin position'),
          direction:p.toward===undefined?null:direction(p.toward,'world pin direction'),
          localDirection:direction(p.localDirection??[1,0,0],'local pin direction'),
          posTol:bounded(p.positionM??.025,.0001,.5,'position tolerance'),
          angleTol:bounded(p.angleDeg??4,.1,90,'direction tolerance')*R,
          weight:bounded(p.weight??1,.01,50,'pin preference weight'),
          directionScale:bounded(p.directionScaleM??.28,.01,3,'direction preference scale')};
      });
      return {t,root,lo,hi,base,pins};
    });
    const limit=(v,min,max,label)=>{const a=bounded(v,min,max,label);if(!Number.isInteger(a))fail('integer '+label+' required');return a;};
    return {joints,dofs,frames,iterations:limit(q.iterations??65,1,100,'iterations'),
      starts:limit(q.starts??4,1,6,'starts'),budget:limit(q.budget??1800,1,4000,'budget')};
  }
  function rehearse(raw,old=null){
    const q=clone(raw),m=parse(q),work={steps:0};
    const results=[];
    let warm=null;
    for(const [i,f] of m.frames.entries()){
      const seed=old?.results[i]?.x??warm, r=solve(m,f,seed,work);
      const prev=results.at(-1)?.e.model.local;
      if(prev)for(const j of m.joints){
        const local=r.e.model.local[j.id];if(dot(local,prev[j.id])<0)r.e.model.local[j.id]=mul(local,-1);
      }
      results.push(r);
      if(r.state==='planned')warm=r.x;
    }
    const frames=m.frames.map((f,i)=>{
      const s=results[i],miss=s.e.pins.filter(p=>p.ratio>1+E);
      return {atS:f.t,state:s.state,reason:s.reason??null,missedPins:miss.map(p=>p.id),maxToleranceRatio:round(s.e.peak),obstruction:s.obstruction??null};
    });
    const state=frames.every(f=>f.state==='planned')?'planned':frames.some(f=>f.state==='blocked')?'blocked':'needs-refit';
    const out={state,frames,search:{numericSteps:work.steps,budget:m.budget},betweenKeys:null,...scope()};
    plans.set(out,{q,m,results,state});return out;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original rehearsal in one invocation');return v;}
  function at(p,i,raw={}){
    const {m,results}=get(p),o=clone(raw);
    fields(o,['joints'],'inspect');
    bounded(i,0,m.frames.length-1,'frame index');if(!Number.isInteger(i))fail('frame index must be integer');
    const {e,x,lo,hi,state,reason}=results[i],f=m.frames[i],names=o.joints??m.joints.map(x=>x.id);
    if(!Array.isArray(names)||names.length<1||new Set(names).size!==names.length||names.some(k=>!m.joints.some(j=>j.id===k)))fail('unknown or repeated selected joints');
    const pins=e.pins.map(v=>({id:v.id,joint:v.joint,position:rv(v.position),direction:v.direction?rv(v.direction):null,
      positionErrorM:v.errorM===null?null:round(v.errorM),angleErrorDeg:v.errorRadians===null?null:round(v.errorRadians/R),
      positionToleranceM:v.positionToleranceM,angleToleranceDeg:v.angleToleranceDeg,withinLimit:v.ratio<=1+E}));
    const atLimits=m.dofs.filter(d=>Math.min(x[d.index]-lo[d.index],hi[d.index]-x[d.index])<.0005).map(d=>({joint:d.joint,axisIndex:d.order,turnDeg:round(x[d.index]/R)}));
    return {state:'modeled',keyState:state,reason:reason??null,atS:f.t,root:rv(e.model.root),pins,
      joints:Object.fromEntries(names.map(k=>[k,{position:rv(e.model.tree[k].p),worldQuatXYZW:rv(e.model.tree[k].q),localQuatXYZW:rv(e.model.local[k])}])),
      atLimits,...scope()};
  }
  function retry(p,i,raw){
    const old=get(p),o=clone(raw);fields(o,['root','rootBounds','rotations','pins'],'retry');
    bounded(i,0,old.m.frames.length-1,'frame index');if(!Number.isInteger(i)||!Object.keys(o).length)fail('choose a frame and explicit corrections');
    const frames=old.q.frames.map((f,j)=>i===j?{...f,...o}:f);
    return rehearse({...old.q,frames},old);
  }
  function keys(p,raw={}){
    const {m,results,state}=get(p),o=clone(raw);
    fields(o,['fromIndex','limit'],'paging');
    if(state!=='planned')fail('finish correcting the unmet keys before export');
    const from=bounded(o.fromIndex??0,0,m.frames.length-1,'fromIndex'),limit=bounded(o.limit??3,1,5,'limit');
    if(!Number.isInteger(from)||!Number.isInteger(limit))fail('paging values must be integers');
    const J=Object.fromEntries(m.joints.map(j=>[j.id,{parent:j.parent,offset:[...j.offset],restQuat:[...j.rest]}]));
    const out=results.slice(from,from+limit).map((q,i)=>({
      atS:m.frames[from+i].t,root:[...q.e.model.root],rotations:Object.fromEntries(Object.entries(q.e.model.local).map(([k,v])=>[k,[...v]]))
    }));
    return {state:'authored',rig:J,frames:out,nextIndex:from+out.length<results.length?from+out.length:null,
      totalFrames:results.length,rotationConvention:'parent * bindLocal * localDelta (XYZW)',betweenKeys:null,...scope()};
  }
  return {globals:{posePins:{rehearse,at,retry,keys}}};
}
