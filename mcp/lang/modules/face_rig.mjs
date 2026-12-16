// Fit controls for a supplied fictional linear facial landmark rig.
import {isProxy} from 'node:util/types';

const tags=['facial performance','blendshape','face rig','lip closure','brow','landmark retarget','expression','offline rehearsal'];
const example='const p=faceRig.plan({durationS:2,markers:{anchor:[0,0,0],upper:[0,0,0],lower:[0,0,-1],corner:[14,0,-2]},controls:{smile:{deltas:{corner:[0,0,5],lower:[0,0,-1.5]}},seal:{deltas:{lower:[0,0,3.2]}}},features:{cornerLift:{a:"corner",b:"anchor",axis:[0,0,1]},lipGap:{a:"upper",b:"lower",axis:[0,0,1]}},targets:[{id:"react",withinS:[.65,1.35],bands:{cornerLift:[1,1.8],lipGap:[0,.12]}}]});';
export const api=[
  {name:'faceRig.plan',tags,sig:'faceRig.plan({durationS,markers,controls,features,targets,knotsS=[],mixBudget={},neutralEnds=true})',required:['state','executed'],
    returns:'{state,reason?,keysS?,limits,search,executed:false,visualConfirmed:null}',
    summary:'Offline. Fit a supplied linear virtual face rig to timed, protected landmark projections, weight/rate caps and shared control budgets. The solution uses one joint shot model rather than separate expression presets; a rig, clip or image is not acquired or changed. See docs/face-rig.md.',example:example+'\nreturn p;'},
  {name:'faceRig.at',tags,sig:'faceRig.at(originalPlan,atS)',required:['state','weights','featuresMm','markersMm','executed'],
    returns:'{state,atS,weights,featuresMm,markersMm,executed:false,visualConfirmed:null}',
    summary:'Offline. Scrub predicted supplied-rig controls, local landmark points and feature projections during a shot.',example:example+'\nreturn p.state==="planned"?faceRig.at(p,1):p;'},
  {name:'faceRig.curve',tags,sig:'faceRig.curve(originalPlan,{fromS=0,toS=durationS,controls?}={})',required:['state','keys','executed'],
    returns:'{state,interpolation:"linear",keys:[{atS,weights}],executed:false,visualConfirmed:null}',
    summary:'Offline. Export authored piecewise-linear control keys, including evaluated crop endpoints. Keep linear interpolation to preserve band and speed guarantees.',example:example+'\nreturn p.state==="planned"?faceRig.curve(p,{controls:["smile","seal"]}):p;'},
];
export const checks=[{name:'a virtual smile keeps an independently protected mouth gap',
  code:example+'\nconst s=faceRig.at(p,1); return p.state==="planned" && s.featuresMm.cornerLift>=.999 && s.featuresMm.lipGap<=.120001 && !s.executed;'}];

const EPS=1e-9, MAX_PIVOTS=900, MAX_OPS=28_000_000;
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const dot=(u,v)=>u.reduce((a,x,i)=>a+x*v[i],0);
const sub=(u,v)=>u.map((x,i)=>x-v[i]);
const round=x=>Math.round(x*1e8)/1e8||0;
const scope=()=>({source:'provided-virtual-rig',executed:false,rigBound:null,visualConfirmed:null});
const limits=()=>({interpolation:'linear',accelerationsModeled:false,actualRigVerified:null,spatialUnit:'mm'});

function simplex(A,c) {
  // Dense two-phase simplex on nonnegative variables. The artificial
  // variable first builds a feasible tableau, then leaves the model.
  const m=A.length,n=c.length,rhs=n+1;
  const B=new Int32Array(m),N=new Int32Array(n+1),D=Array.from({length:m+2},()=>new Float64Array(n+2));
  A.forEach(({a,b},i)=>{D[i].set(a);D[i][n]=-1;D[i][rhs]=b;B[i]=n+i;});
  for(let j=0;j<n;j++){N[j]=j;D[m][j]=-c[j];}
  N[n]=-1;D[m+1][n]=1;
  let pivots=0,ops=0;
  function pivot(r,s) {
    if(++pivots>MAX_PIVOTS||(ops+=(m+2)*(n+2))>MAX_OPS)return false;
    const base=D[r], div=base[s], inv=1/div;
    if(!Number.isFinite(inv)||Math.abs(div)<EPS)return false;
    for(let i=0;i<m+2;i++)if(i!==r&&D[i][s]!==0){
      const row=D[i], f=row[s]*inv;
      for(let j=0;j<n+2;j++)if(j!==s)row[j]-=base[j]*f;
      row[s]=-f;
    }
    for(let j=0;j<n+2;j++)if(j!==s)base[j]*=inv;
    base[s]=inv;[B[r],N[s]]=[N[s],B[r]];
    return true;
  }
  function solve(phase) {
    const z=phase===1?m+1:m;
    for(;;) {
      let s=-1;
      for(let j=0;j<=n;j++) {
        if(phase===2&&N[j]===-1)continue;
        if(!Number.isFinite(D[z][j]))return 'numeric';
        if(s<0||D[z][j]<D[z][s]-EPS||(Math.abs(D[z][j]-D[z][s])<=EPS&&N[j]<N[s]))s=j;
      }
      if(s<0||D[z][s]>=-EPS)return 'optimum';
      let r=-1,previous=Infinity;
      for(let i=0;i<m;i++)if(D[i][s]>EPS) {
        const quotient=D[i][rhs]/D[i][s];
        if(!Number.isFinite(quotient))return 'numeric';
        if(r<0||quotient<previous-EPS||(Math.abs(quotient-previous)<=EPS&&B[i]<B[r])){r=i;previous=quotient;}
      }
      if(r<0)return 'unbounded';
      if(!pivot(r,s))return 'numeric-or-budget';
    }
  }
  const done=(state,extra={})=>({state,pivots:Math.min(pivots,MAX_PIVOTS),...extra});
  let r=0;
  for(let i=1;i<m;i++)if(D[i][rhs]<D[r][rhs])r=i;
  if(D[r][rhs]<-EPS) {
    if(!pivot(r,n))return done('numeric-or-budget');
    const prep=solve(1), slack=D[m+1][rhs];
    if(prep!=='optimum'||!Number.isFinite(slack)||slack>1e-7)return done('numeric-or-budget');
    if(slack<-1e-7)return done('infeasible',{phaseOne:round(slack)});
    if(slack<-EPS)return done('numeric-or-budget');
    r=B.indexOf(-1);
    if(r>=0) {
      let s=-1;
      for(let j=0;j<=n;j++)if(Math.abs(D[r][j])>EPS&&(s<0||Math.abs(D[r][j])>Math.abs(D[r][s])))s=j;
      if(s>=0&&!pivot(r,s))return done('numeric-or-budget');
    }
  }
  const phase=solve(2);
  if(phase!=='optimum')return done(phase);
  const x=new Float64Array(n);
  B.forEach((v,i)=>{if(v>=0&&v<n)x[v]=D[i][rhs];});
  return done('optimum',{x});
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=msg=>{throw new GtaError('faceRig: '+msg);};
  function clone(v,b={left:7000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>256||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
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
  function bounded(v,a,b,label){if(!num(v,a,b))fail('invalid '+label);return v;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!num(x,a,b)))fail('invalid '+label);
    return v;
  }
  function ids(v,min,max,label) {
    if(!plain(v))fail('invalid '+label);
    const ks=Object.keys(v).sort();
    if(ks.length<min||ks.length>max||new Set(ks.map(k=>k.toLowerCase())).size!==ks.length)fail('invalid '+label+' size or names');
    return ks;
  }
  function parse(raw) {
    const m=clone(raw);
    fields(m,['durationS','markers','controls','features','targets','knotsS','mixBudget','neutralEnds'],'spec');
    const duration=bounded(m.durationS,.12,30,'durationS'), neutral=m.neutralEnds??true;
    if(typeof neutral!=='boolean')fail('neutralEnds must be boolean');
    const markerNames=ids(m.markers,2,16,'markers');
    for(const k of markerNames)tuple(m.markers[k],3,-500,500,'marker '+k);
    const controlNames=ids(m.controls,1,8,'controls');
    const controls=controlNames.map(k=>{
      const c=m.controls[k];
      fields(c,['deltas','maxWeight','ratePerS','cost'],'control '+k);
      for(const q of ids(c.deltas,1,16,'control deltas')) {
        if(!Object.hasOwn(m.markers,q))fail('unknown marker '+q);
        tuple(c.deltas[q],3,-120,120,'delta '+q);
      }
      return {id:k,deltas:c.deltas,max:bounded(c.maxWeight??1,.005,1,'control weight cap'),
        rate:bounded(c.ratePerS??5,.05,30,'control rate'),cost:bounded(c.cost??1,.01,100,'control cost')};
    });
    const m0=m.markers, zero=[0,0,0], features=Object.create(null);
    for(const k of ids(m.features,1,12,'features')){
      const f=m.features[k];fields(f,['a','b','axis'],'feature '+k);
      if(!id(f.a)||!id(f.b)||f.a===f.b||!Object.hasOwn(m0,f.a)||!Object.hasOwn(m0,f.b))fail('feature needs two known distinct markers');
      const rawAxis=tuple(f.axis,3,-1,1,'axis '+k), n=Math.hypot(...rawAxis);
      if(n<.01)fail('axis too small');
      const axis=rawAxis.map(x=>x/n);
      features[k]={base:dot(sub(m0[f.a],m0[f.b]),axis),sensitivity:controls.map(c=>dot(sub(c.deltas[f.a]??zero,c.deltas[f.b]??zero),axis))};
    }
    const group=m.mixBudget??{}, budgets=ids(group,0,5,'mix budgets').map(k=>{
      const b=group[k];fields(b,['controls','maxWeight'],'mix budget '+k);
      if(!Array.isArray(b.controls)||b.controls.length<2||new Set(b.controls).size!==b.controls.length||
        b.controls.some(c=>!controlNames.includes(c)))fail('shared budget needs distinct known controls');
      return {id:k,index:b.controls.map(c=>controlNames.indexOf(c)),cap:bounded(b.maxWeight,.005,8,'budget cap')};
    });
    if(!Array.isArray(m.targets)||m.targets.length<1||m.targets.length>12)fail('need 1–12 targets');
    const extra=m.knotsS??[];
    if(!Array.isArray(extra)||extra.length>14||extra.some(t=>!num(t,0,duration)))fail('invalid additional knotsS');
    const seen=new Set(), knotSet=new Set([0,duration,...extra]);
    const targets=m.targets.map(t=>{
      fields(t,['id','withinS','bands'],'target');
      if(!id(t.id)||seen.has(t.id.toLowerCase()))fail('invalid or duplicate target name');
      seen.add(t.id.toLowerCase());
      const [from,to]=tuple(t.withinS,2,0,duration,'target time');
      if(from>to)fail('target time order');
      knotSet.add(from);knotSet.add(to);
      const bands=ids(t.bands,1,8,'target bands').map(k=>{
        if(!Object.hasOwn(features,k))fail('unknown feature '+k);
        const [lo,hi]=tuple(t.bands[k],2,-1500,1500,'feature band');
        if(lo>hi)fail('feature band order');
        return {id:k,lo,hi};
      });
      return {id:t.id,from,to,bands};
    });
    const keys=[...knotSet].sort((a,b)=>a-b);
    if(keys.length>16||keys.some((t,i)=>i>0&&t-keys[i-1]<.002-EPS))fail('use up to 16 distinct knot times, at least 2 ms apart');
    return {duration,m0,markerNames,controls,controlNames,features,budgets,targets,keys,neutral};
  }
  function rows(m) {
    const count=m.controlNames.length,size=m.keys.length*count, constraints=[];
    function row(name,entries,b) {
      const coeff=new Float64Array(size);
      for(const [j,z] of entries)coeff[j]+=z;
      const scale=Math.max(1,Math.abs(b),...coeff.map(Math.abs));
      constraints.push({name,a:coeff.map(x=>x/scale),b:b/scale});
    }
    for(const [i,t] of m.keys.entries()) {
      const start=i*count;
      for(const [j,c] of m.controls.entries()){
        const kg=start+j;
        row('weight:'+c.id,[[kg,1]],m.neutral&&(i===0||i===m.keys.length-1)?0:c.max);
        if(i>0)for(const d of [-1,1])row('rate:'+c.id,[[kg,d],[kg-count,-d]],c.rate*(t-m.keys[i-1]));
      }
      for(const b of m.budgets)row('budget:'+b.id,b.index.map(j=>[start+j,1]),b.cap);
      for(const cue of m.targets)if(t>=cue.from&&t<=cue.to)for(const b of cue.bands){
        const {base,sensitivity}=m.features[b.id];
        row(cue.id+':'+b.id,sensitivity.map((q,j)=>[start+j,q]),b.hi-base);
        row(cue.id+':'+b.id,sensitivity.map((q,j)=>[start+j,-q]),base-b.lo);
      }
    }
    return constraints;
  }
  function plan(raw) {
    const m=parse(raw), A=rows(m);
    // One auditable analytic impossibility check, independent of the tableau.
    for(const t of m.targets)for(const b of t.bands) {
      const f=m.features[b.id],
        minimum=f.base+f.sensitivity.reduce((acc,k,j)=>acc+Math.min(0,k*m.controls[j].max),0),
        maximum=f.base+f.sensitivity.reduce((acc,k,j)=>acc+Math.max(0,k*m.controls[j].max),0);
      if(maximum<b.lo-1e-7||minimum>b.hi+1e-7)return {state:'blocked',reason:'feature-outside-rig-range',
        obstruction:{target:t.id,feature:b.id,requestedMm:[b.lo,b.hi],independentRangeMm:[round(minimum),round(maximum)]},
        search:{variables:m.keys.length*m.controls.length,inequalities:A.length,pivots:0},limits:limits(),...scope()};
    }
    const c=m.keys.flatMap((t,i)=>{
      const span=((i>0?t-m.keys[i-1]:0)+(i<m.keys.length-1?m.keys[i+1]-t:0))/2;
      return m.controls.map(control=>-span*control.cost);
    });
    const s=simplex(A,c),search={variables:c.length,inequalities:A.length,pivots:s.pivots};
    if(s.state==='infeasible')return {state:'blocked',reason:'joint-numeric-model-infeasible',search,
      phaseOneNormalizedResidue:s.phaseOne,limits:limits(),...scope()};
    if(s.state!=='optimum')return {state:'inconclusive',reason:s.state,search,limits:limits(),...scope()};
    const x=Array.from(s.x, v=>Math.max(0,v));
    if(s.x.some(v=>!Number.isFinite(v)||v<-1e-7))return {state:'inconclusive',reason:'negative-or-invalid-weight',search,limits:limits(),...scope()};
    const invalid=A.find(({a,b})=>dot(a,x)>b+1e-7);
    if(invalid)return {state:'inconclusive',reason:'independent-constraint-check-disagreed',constraint:invalid.name,search,limits:limits(),...scope()};
    // Check the actual rounded values that can be exported, not just the tableau.
    const xr=x.map(round), invalidExport=A.find(({a,b})=>dot(a,xr)>b+1e-7);
    if(invalidExport)return {state:'inconclusive',reason:'export-rounding-constraint-check-disagreed',constraint:invalidExport.name,search,limits:limits(),...scope()};
    const values=m.keys.map((_,i)=>xr.slice(i*m.controls.length,(i+1)*m.controls.length));
    const r={state:'planned',keysS:[...m.keys],integratedControlCost:round(-dot(c,xr)),search,limits:limits(),targetIds:m.targets.map(t=>t.id),...scope()};
    plans.set(r,{m,values});
    return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');return v;}
  function read({m,values},t) {
    const i=m.keys.findIndex(k=>k>=t);
    if(m.keys[i]===t)return values[i];
    const u=(t-m.keys[i-1])/(m.keys[i]-m.keys[i-1]);
    return values[i-1].map((x,j)=>x+(values[i][j]-x)*u);
  }
  const dict=(names,w)=>Object.fromEntries(names.map((k,i)=>[k,w[i]]));
  function at(p,t) {
    const v=get(p),{m}=v;
    bounded(t,0,m.duration,'scrub time');
    const w=read(v,t),zero=[0,0,0];
    const markersMm=Object.fromEntries(m.markerNames.map(k=>[k,m.m0[k].map((base,j)=>
      round(base+m.controls.reduce((acc,c,i)=>acc+w[i]*(c.deltas[k]??zero)[j],0)))]));
    const featuresMm=Object.fromEntries(Object.entries(m.features).map(([k,f])=>[k,round(f.base+dot(w,f.sensitivity))]));
    const targets=m.targets.filter(v=>t>=v.from&&t<=v.to).map(v=>v.id);
    return {state:'predicted',atS:t,weights:dict(m.controlNames,w.map(round)),featuresMm,markersMm,targets,...scope()};
  }
  function curve(p,raw={}) {
    const v=get(p),{m}=v, o=clone(raw);
    fields(o,['fromS','toS','controls'],'curve');
    const from=bounded(o.fromS??0,0,m.duration,'fromS'), to=bounded(o.toS??m.duration,from,m.duration,'toS'), names=o.controls??m.controlNames;
    if(!Array.isArray(names)||names.length<1||new Set(names).size!==names.length||names.some(k=>!m.controlNames.includes(k)))fail('select known distinct controls');
    const times=[...new Set([from,...m.keys.filter(t=>t>from&&t<to),to])], ix=names.map(k=>m.controlNames.indexOf(k));
    return {state:'authored',interpolation:'linear',keys:times.map(t=>{
      const w=read(v,t);return {atS:t,weights:dict(names,ix.map(i=>round(w[i])))};
    }),...scope()};
  }
  return {globals:{faceRig:{plan,at,curve}}};
}
