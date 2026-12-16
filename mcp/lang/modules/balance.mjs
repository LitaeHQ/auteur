// An offline vertical-reaction toy model for fictional props. No game state,
// physics provider, real materials or engineering/safety certification.
import { isProxy } from 'node:util/types';

const eps=1e-8, residualTol=3e-7;
const valid=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const vector=(v,n,a,b)=>Array.isArray(v) && v.length===n && v.every(x=>valid(x,a,b));
const name=x=>typeof x==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(x);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const round=x=>+x.toFixed(5);
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const rect=([l,b,r,t])=>[[l,b],[r,b],[r,t],[l,t]];
const ex='const cube=(x,z)=>({weight:1,box:{min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[x,0,z],rot:[0,0,0]}}}); return balance.plan({floor:{z:0,rect:[-5,-5,5,5]},bodies:{base:cube(0,.5),top:cube(0,1.5)},supports:[["base","floor"],["top","base"]],alternatives:[{id:"tilted-look",shifts:{top:[.6,0,0]}},{id:"centered",shifts:{}}]});';
export const api=[{
  name:'balance.plan', sig:'balance.plan({floor,bodies,supports,alternatives?,insetM=0.02,zTolM=0.005})',
  returns:'{state:"planned"|"blocked"|"inconclusive",source:"supplied-fictional",chosen,viable,candidates,reactions?,visualConfirmed:null,physicsConfirmed:null,executed:false}',
  tags:['virtual stack','prop support','balance','bridge','set design','load paths','fictional equilibrium','overhang','placement'],
  summary:'Offline look design for fictional props only. Try authored translations of upright boxes over one or several declared contact patches. Find a shared nonnegative vertical-reaction equilibrium for supplied fictional COMs and relative weights, or identify geometry/no-equilibrium/numerical limits. No scene/game/real-world structural safety, actual support, collision, strength or dynamics claim. See docs/virtual-balance.md.',
  example:ex,
}];

function copy(input,need) {
  let left=3000;
  function clone(v,d) {
    need(--left>=0 && d<=9,'input too large or cyclic');
    if(v===null || Number.isFinite(v)) return v;
    if(typeof v==='string') {need(v.length<=40,'strings are short labels');return v;}
    need(typeof v==='object' && v!==null && !isProxy(v),'expected plain data');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected a plain record');
    const keys=Reflect.ownKeys(v);
    if(arr) need(keys.pop()==='length' && keys.length===v.length && v.length<=24,'expected a dense bounded array');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()) {
      const field=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string' && k.length<=32 && (!arr || k===String(i)) && field.enumerable && 'value' in field,
        'expected enumerable data fields');
      out[k]=clone(field.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

function area(p) {
  let a=0;
  for(let i=2;i<p.length;i++) a+=cross(p[0],p[i-1],p[i])/2;
  return Math.abs(a);
}
function clip(subject,by) {
  let p=subject;
  for(const [k,a] of by.entries()) {
    if(!p.length) break;
    const b=by[(k+1)%by.length], next=[];
    for(const [i,u] of p.entries()) {
      const v=p[(i+1)%p.length], c=cross(a,b,u), d=cross(a,b,v);
      if((c<0)!==(d<0)) {
        const f=c/(c-d);
        next.push(u.map((x,j)=>x+f*(v[j]-x)));
      }
      if(d>=0)next.push(v);
    }
    p=next;
  }
  return area(p)>eps?p:[];
}

// Phase I over [A | I] for A x = b, x >= 0. Start with one artificial
// variable per row, minimize their sum, break ties by smallest ID. Verify
// the returned reactions independently against the original equations.
// A negative conclusion requires a checked dual separator (below).
function equilibrium(A,b,bodies,budget) {
  const m=b.length, n=A[0].length, last=n+m;
  const T=A.map((row,i)=>[...row,...Array.from({length:m},(_,j)=>i===j?1:0),b[i]]);
  const basis=Array.from({length:m},(_,i)=>n+i);
  const reduce=[...Array.from({length:n},(_,j)=>-A.reduce((s,r)=>s+r[j],0)),...b.map(()=>0)];
  while(true) {
    const basic=new Set(basis);
    const enter=reduce.findIndex((value,j)=>!basic.has(j) && value<-eps);
    if(enter<0) break;
    if(--budget.left<0)return {state:'unresolved',reason:'pivot-budget'};
    let leave=-1, bound=Infinity;
    for(let i=0;i<m;i++) {
      if(T[i][enter]<=eps)continue;
      const ratio=Math.max(0,T[i][last])/T[i][enter];
      if(ratio<bound-eps || Math.abs(ratio-bound)<=eps && (leave<0 || basis[i]<basis[leave])) {
        leave=i;bound=ratio;
      }
    }
    if(leave<0) return {state:'unresolved',reason:'numerical-pivot'};
    const pivot=T[leave][enter];
    for(let j=0;j<=last;j++)T[leave][j]/=pivot;
    for(let i=0;i<m;i++) if(i!==leave) {
      const mult=T[i][enter];
      for(let j=0;j<=last;j++)T[i][j]-=mult*T[leave][j];
    }
    const coeff=reduce[enter];
    for(let j=0;j<last;j++)reduce[j]-=coeff*T[leave][j];
    basis[leave]=enter;
    if(T.some(row=>row[last]<-residualTol || row.some(x=>!Number.isFinite(x))))
      return {state:'unresolved',reason:'numerical-residual'};
  }
  const weights=Array(n).fill(0);
  for(const [i,j] of basis.entries()) if(j<n)weights[j]=Math.max(0,T[i][last]);
  const maxResidual=Math.max(...A.map((row,i)=>Math.abs(dot(row,weights)-b[i])));
  if(maxResidual<=residualTol) return {state:'balanced-model',weights,maxResidual};

  // Artificial columns were an identity in the original matrix.
  // Therefore y = 1 - reduced-cost(artificials). For any feasible x,
  // b*y = x*(A^T*y) <= largestPositive(A^T*y) * bodies. Total reactions
  // are bounded by bodies * total fictional mass on a downward DAG.
  const y=reduce.slice(n).map(x=>1-x);
  const leakage=Math.max(0,...Array.from({length:n},(_,j)=>A.reduce((s,row,i)=>s+y[i]*row[j],0)));
  const gap=dot(b,y)-bodies*leakage;
  if(gap>residualTol*(1+norm1(y))) return {state:'no-equilibrium',reason:'incompatible-contact-reactions'};
  return {state:'unresolved',reason:'numerical-residual'};
}
const norm1=x=>x.reduce((s,n)=>s+Math.abs(n),0);

export function planBalance(input,GtaError=Error) {
  const need=(ok,why)=>{ if(!ok) throw new GtaError('balance.plan: '+why); };
  const fields=(o,ks,where)=>need(record(o) && Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const spec=copy(input,need);
  fields(spec,['floor','bodies','supports','alternatives','insetM','zTolM'],'spec');
  const {floor,bodies,supports,alternatives=[{id:'authored',shifts:{}}],insetM=.02,zTolM=.005}=spec;
  fields(floor,['z','rect'],'floor');
  need(valid(floor.z,-1e5,1e5) && vector(floor.rect,4,-1e5,1e5) && floor.rect[2]>floor.rect[0] &&
    floor.rect[3]>floor.rect[1],'floor needs z and a nonempty world [left,bottom,right,top]');
  need(valid(insetM,0,1) && valid(zTolM,0,.01),'insetM must be 0..1 and zTolM 0..0.01');
  need(record(bodies) && Object.keys(bodies).length>=1 && Object.keys(bodies).length<=8,'use 1–8 bodies');
  const declarations=new Map();
  for(const [id,b] of Object.entries(bodies)) {
    need(name(id) && id!=='floor','body ID must be a short lowercase label distinct from floor');
    fields(b,['weight','box','com'],'body');
    fields(b.box,['min','max','frame'],'body box');
    fields(b.box.frame,['pos','rot'],'body frame');
    const {box,weight}=b, {min,max}=box;
    need(vector(min,3,-50,50) && vector(max,3,-50,50) && min.every((x,i)=>max[i]-x>=.02) &&
      vector(box.frame.pos,3,-1e5,1e5) && vector(box.frame.rot,3,-360,360) &&
      box.frame.rot[0]===0 && box.frame.rot[1]===0,'use upright, yaw-only boxes with finite authored bounds');
    need(valid(weight,.01,1000),'fictional relative weight must be .01..1000');
    const com=Object.hasOwn(b,'com')?b.com:min.map((x,i)=>(x+max[i])/2);
    need(vector(com,3,-50,50) && com.every((x,i)=>valid(x,min[i],max[i])),'COM must be inside the model-local box');
    declarations.set(id,{id,box,com,weight});
  }

  need(Array.isArray(supports) && supports.length>=1 && supports.length<=18,'use 1–18 explicit support pairs');
  const pairIds=new Set();
  for(const p of supports) {
    need(Array.isArray(p) && p.length===2 && declarations.has(p[0]) && p[0]!==p[1] &&
      (p[1]==='floor' || declarations.has(p[1])),'support pair must be [upper,lower or floor]');
    const k=JSON.stringify(p);
    need(!pairIds.has(k),'duplicate support pair');pairIds.add(k);
  }
  need(Array.isArray(alternatives) && alternatives.length>=1 && alternatives.length<=8,'use 1–8 authored alternatives');
  const seen=new Set();
  for(const a of alternatives) {
    fields(a,['id','shifts'],'alternative');
    need(name(a.id) && !seen.has(a.id) && record(a.shifts),'alternative needs a distinct ID and shifts object');
    seen.add(a.id);
    for(const [id,offset] of Object.entries(a.shifts))
      need(declarations.has(id) && vector(offset,3,-50,50),'shifts must be authored world metres for existing bodies');
  }
  const origin=declarations.values().next().value.box.frame.pos, total=[...declarations.values()].reduce((s,b)=>s+b.weight,0);
  const floorLocal={z:floor.z-origin[2],rect:floor.rect.map((x,i)=>x-origin[i%2])};
  const floorPatch=rect(floorLocal.rect.map((x,i)=>x+(i<2?insetM:-insetM)));
  const usableFloor=floorLocal.rect[2]-floorLocal.rect[0]>2*insetM && floorLocal.rect[3]-floorLocal.rect[1]>2*insetM;
  const budget={left:4096};
  function examine(alt) {
    const props=[...declarations.values()].map(({id,box,com,weight})=>{
      const shift=alt.shifts[id]??[0,0,0], pos=box.frame.pos.map((v,k)=>(v-origin[k])+shift[k]);
      const h=box.frame.rot[2]*Math.PI/180, c=Math.cos(h), s=Math.sin(h);
      const xy=([x,y])=>[pos[0]+x*c-y*s,pos[1]+x*s+y*c];
      const bounds=[box.min[0],box.min[1],box.max[0],box.max[1]], full=rect(bounds).map(xy);
      const squeezed=bounds[2]-bounds[0]>2*insetM && bounds[3]-bounds[1]>2*insetM
        ? rect(bounds.map((x,i)=>x+(i<2?insetM:-insetM))).map(xy) : [];
      return {id,pos,z:[pos[2]+box.min[2],pos[2]+box.max[2]],com:xy(com),full,squeezed,mass:weight/total};
    });
    const far=props.find(p=>p.pos.some(x=>Math.abs(x)>100));
    if(far)return {state:'unresolved',reason:'scene-span',role:far.id};
    const byId=new Map(props.map((p,i)=>[p.id,i]));
    for(const [i,a] of props.entries()) {
      if(a.z[0]<floorLocal.z-zTolM-eps) return {state:'geometry-conflict',reason:'crosses-floor',role:a.id};
      for(const b of props.slice(i+1)) {
        if(Math.min(a.z[1],b.z[1])-Math.max(a.z[0],b.z[0])>zTolM+eps && clip(a.full,b.full).length)
          return {state:'geometry-conflict',reason:'box-overlap',pair:[a.id,b.id]};
      }
    }
    const contacts=[];
    const variables=[];
    for(const [above,below] of supports) {
      const top=props[byId.get(above)], lower=byId.has(below)?props[byId.get(below)]:null;
      const z=lower?lower.z[1]:floorLocal.z;
      if(Math.abs(top.z[0]-z)>zTolM+eps || lower && lower.z[0]>=top.z[0]-eps)
        return {state:'geometry-conflict',reason:'separated-support-planes',pair:[above,below]};
      const contact=top.squeezed.length && (lower?lower.squeezed.length:usableFloor)
        ? clip(top.squeezed,lower?lower.squeezed:floorPatch) : [];
      if(!contact.length)return {state:'geometry-conflict',reason:'no-contact-after-inset',pair:[above,below]};
      const start=variables.length, a=byId.get(above), b=byId.get(below);
      for(const p of contact)variables.push({a,b,p});
      contacts.push({above,below,areaM2:round(area(contact)),start,end:variables.length});
    }

    const scale=Math.max(1,...props.flatMap(p=>p.full.flatMap(q=>q.map(Math.abs))));
    const A=[],rhs=[];
    for(const [i,p] of props.entries()) {
      const sign=v=>v.a===i?1:v.b===i?-1:0;
      A.push(variables.map(sign),...[0,1].map(k=>variables.map(v=>sign(v)*(v.p[k]-p.com[k])/scale)));
      rhs.push(p.mass,0,0);
    }
    const solve=equilibrium(A,rhs,props.length,budget);
    if(solve.state!=='balanced-model')return solve;
    const reactions=contacts.map(({start,end,above,below,areaM2})=>{
      let fx=0,fy=0,f=0;
      for(let k=start;k<end;k++) {
        const w=solve.weights[k], [x,y]=variables[k].p;
        f+=w;fx+=x*w;fy+=y*w;
      }
      return {above,below,areaM2,loadFraction:round(f),at:f>eps?[round(fx/f+origin[0]),round(fy/f+origin[1])]:null};
    });
    return {state:'balanced-model',reactions,maxEquationResidual:round(solve.maxResidual)};
  }
  const options=alternatives.map(a=>({id:a.id,...examine(a)}));
  const viable=options.filter(a=>a.state==='balanced-model').map(a=>a.id), chosen=viable[0]??null;
  const selected=options.find(a=>a.id===chosen);
  return {
    state:chosen?'planned':options.some(a=>a.state==='unresolved')?'inconclusive':'blocked',
    source:'supplied-fictional',executed:false,visualConfirmed:null,physicsConfirmed:null,chosen,viable,
    candidates:options.map(({reactions,maxEquationResidual,...brief})=>brief),
    ...(selected&&{reactions:selected.reactions,maxEquationResidual:selected.maxEquationResidual}),
    limits:[
      'Fictional scale-free weight and vertical-only rigid contact model. It is not a real structure, strength, friction, dynamics or safety calculation.',
      'A numerical equilibrium is an existence witness, not a unique load distribution, observed support, whole-scene collision check or game affordance. Inspect the actual virtual set separately.',
    ],
  };
}

export function install({GtaError}) {
  return {globals:{balance:{plan:spec=>planBalance(spec,GtaError)}}};
}
