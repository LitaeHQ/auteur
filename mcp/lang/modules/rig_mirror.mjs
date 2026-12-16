// Mirror a provided virtual rig's motion while respecting the original bind frames.
import {isProxy} from 'node:util/types';
const tags=['mirror performance','left right swap','mirrored rig','bind axes','handedness','animation export','offline pose'];
const example='const p=rigMirror.plan({rig:{pelvis:{parent:null},left:{parent:"pelvis",offset:[-.2,0,0],restQuat:[0,0,.3826834324,.9238795325]},right:{parent:"pelvis",offset:[.2,0,0]},leftTip:{parent:"left",offset:[-.2121320344,.2121320344,0]},rightTip:{parent:"right",offset:[.3,0,0]}},pairs:[["left","right"],["leftTip","rightTip"]],frames:[{atS:0,root:[1,0,0],rotations:{}},{atS:1,root:[1,0,0],rotations:{left:[0,.3826834324,0,.9238795325]}}]});';
export const api=[
  {name:'rigMirror.plan',tags,sig:'rigMirror.plan({rig,pairs=[],plane={},frames,positionM=.018,protected={}})',
    required:['state','audit','executed'],returns:'{state,joints,frameCount,paired,audit,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Mirror authored pose keys through a specified world plane and swap joint counterparts using their own bind frames, then audit target FK landmark errors. Blocks export of a mirrored take that does not reproduce protected points. No rig lookup, interpolation proof, or game control. See docs/rig-mirror.md.',example:example+'\nreturn p;'},
  {name:'rigMirror.at',tags,sig:'rigMirror.at(originalPlan,index,{joints}={})',required:['state','targets','executed'],
    returns:'{state,atS,root,targets,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Inspect expected reflected vs actual mirrored world positions and rotations for a stored key, even when the bind mismatch prevents export.',example:example+'\nreturn rigMirror.at(p,1);'},
  {name:'rigMirror.keys',tags,sig:'rigMirror.keys(originalPlan,{fromIndex=0,limit=3}={})',
    required:['state','frames','executed'],returns:'{state,frames,nextIndex,totalFrames,rotationConvention,executed:false,visualConfirmed:null}',
    summary:'Offline. Export verified mirrored world root positions and local bind-relative XYZW deltas in pages. Never exports a plan that missed protected geometry.',example:example+'\nreturn p.state==="planned"?rigMirror.keys(p):p;'}
];
export const checks=[{name:'a virtual mirrored wrist uses the target bind frame without position drift',
  code:example+'\nconst a=rigMirror.at(p,1,{joints:["rightTip"]}); return p.state==="planned" && a.targets.rightTip.sourceJoint==="leftTip" && a.targets.rightTip.errorM<.000001 && !p.executed;'}];

const E=1e-8,identity=[0,0,0,1];
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'provided-virtual-rig',executed:false,visualConfirmed:null,runtimeContact:null,rigBound:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(q,[...v,0]),conj(q)).slice(0,3);
const reflectVector=(v,n)=>sub(v,mul(n,2*dot(v,n)));
const reflectPoint=(v,plane)=>add(plane.origin,reflectVector(sub(v,plane.origin),plane.normal));
function reflectQuat(q,normal){
  // Conjugating a rotation by an improper reflection reflects its axial
  // vector as a pseudovector: q'=[-M*q.xyz, q.w], not [M*q.xyz, q.w].
  return [...mul(reflectVector(q.slice(0,3),normal),-1),q[3]];
}
function fk(m,root,delta){
  return m.joints.reduce((out,j)=>{
    const parent=j.parent===null?null:out[j.parent];
    const q=unit(qm(parent?.q??identity,qm(j.rest,delta[j.id]??identity))),
      p=parent?add(parent.p,turn(parent.q,j.offset)):[...root];
    out[j.id]={q,p};return out;
  },Object.create(null));
}
function mirror(m,frame,neutral,prev) {
  const source=fk(m,frame.root,frame.rotations),target=Object.create(null),local=Object.create(null),root=reflectPoint(frame.root,m.plane);
  for(const j of m.joints){
    const from=m.swap[j.id],sourceDelta=unit(qm(source[from].q,conj(neutral[from].q))),
      q=unit(qm(reflectQuat(sourceDelta,m.plane.normal),neutral[j.id].q)),
      parent=j.parent===null?null:target[j.parent];
    let d=unit(qm(conj(j.rest),qm(conj(parent?.q??identity),q)));
    // Keep an equivalent quaternion sign closest to the previously
    // exported key for this joint; do not imply between-key evaluation.
    if(dot(d,prev?.[j.id]??identity)<0)d=mul(d,-1);
    const p=parent?add(parent.p,turn(parent.q,j.offset)):[...root], witness=reflectPoint(source[from].p,m.plane);
    local[j.id]=d;
    target[j.id]={q,p,witness,error:norm(sub(p,witness)),from};
  }
  const actual=fk(m,root,local);
  for(const id of Object.keys(target)) {
    const o=target[id];o.p=actual[id].p;o.q=actual[id].q;o.error=norm(sub(o.p,o.witness));
  }
  return {atS:frame.atS,root,local,target};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('rigMirror: '+why);};
  function clone(v,b={left:7000},d=0) {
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
  function quaternion(v,label){
    const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');
    return mul(q,1/n);
  }
  function parse(raw){
    const q=clone(raw),{rig,pairs=[],plane:z={},protected:p={}}=q;
    fields(q,['rig','pairs','plane','frames','positionM','protected'],'spec');fields(z,['origin','normal'],'mirror plane');
    const origin=tuple(z.origin??[0,0,0],3,-250,250,'mirror origin'),normal=tuple(z.normal??[1,0,0],3,-2,2,'mirror normal');
    if(norm(normal)<.01)fail('mirror plane needs a nonzero normal');
    const names=plain(rig)?Object.keys(rig):[];
    if(names.length<2||names.length>24||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('provide 2–24 distinct joints');
    const byId=Object.fromEntries(names.map(id=>{
      const j=rig[id];fields(j,['parent','offset','restQuat'],'joint '+id);
      if(j.parent!==null&&(!names.includes(j.parent)||j.parent===id))fail('invalid parent of '+id);
      const offset=tuple(j.offset??[0,0,0],3,-4,4,'bind offset');
      if(j.parent===null&&norm(offset)>E)fail('root bind offset must be zero; use frame root position');
      if(j.parent!==null&&j.offset===undefined)fail('nonroot joints require an explicit bind offset');
      return [id,{id,parent:j.parent, offset, rest:quaternion(j.restQuat??identity,'bind rotation')}];
    }));
    const roots=names.filter(k=>byId[k].parent===null);
    if(roots.length!==1)fail('rig needs exactly one root');
    const joints=[],done=new Set();
    function visit(k,ancestors=new Set()){
      if(done.has(k))return;
      if(ancestors.has(k))fail('cyclic rig');
      ancestors.add(k);
      const j=byId[k];
      if(j.parent!==null)visit(j.parent,ancestors);
      joints.push(j);done.add(k);ancestors.delete(k);
    }
    for(const k of names)visit(k);
    if(!Array.isArray(pairs)||pairs.length>12)fail('provide up to 12 explicit counterpart pairs');
    const swap=Object.fromEntries(names.map(k=>[k,k])),used=new Set();
    for(const side of pairs){
      if(!Array.isArray(side)||side.length!==2||side[0]===side[1]||side.some(k=>!names.includes(k)||used.has(k)||k===roots[0]))
        fail('counterpart pairs must be disjoint and exclude the root');
      const [a,b]=side;swap[a]=b;swap[b]=a;used.add(a);used.add(b);
    }
    for(const j of joints) {
      const expected=j.parent===null?null:swap[j.parent];
      if(byId[swap[j.id]].parent!==expected)fail('counterpart map does not preserve the parent of '+j.id);
    }
    const position=bounded(q.positionM??.018,0,.5,'default position tolerance');
    if(!plain(p)||Object.keys(p).some(k=>!names.includes(k)))fail('protected joints must name target joints');
    const limits=Object.fromEntries(names.map(k=>[k,bounded(p[k]??position,0,.5,'joint position tolerance '+k)]));
    if(!Array.isArray(q.frames)||q.frames.length<1||q.frames.length>20)fail('provide 1–20 authored frames');
    let prior=-1;
    const frames=q.frames.map(f=>{
      fields(f,['atS','root','rotations'],'frame');
      const t=bounded(f.atS,0,120,'key time');
      if(t<=prior)fail('authored times must increase strictly');prior=t;
      const r=f.rotations??{};
      if(!plain(r)||Object.keys(r).some(k=>!names.includes(k)))fail('rotations must name supplied joints');
      return {atS:t,root:tuple(f.root,3,-250,250,'world root'),rotations:Object.fromEntries(Object.entries(r).map(([k,v])=>[k,quaternion(v,'local joint delta')]))};
    });
    return {joints,swap,limits,frames,plane:{origin,normal:unit(normal)},pairs:used.size/2};
  }
  function plan(raw){
    const m=parse(raw),neutral=fk(m,[0,0,0],{}),frames=[];
    const worst=[],allWorst=Object.fromEntries(m.joints.map(j=>[j.id,0]));
    let failures=0;
    for(const f of m.frames){
      const o=mirror(m,f,neutral,frames.at(-1)?.local);frames.push(o);
      for(const j of m.joints){
        const e=o.target[j.id].error;allWorst[j.id]=Math.max(e,allWorst[j.id]);
        if(e>m.limits[j.id]+E){
          failures++;
          worst.push({joint:j.id,source:o.target[j.id].from,atS:f.atS,errorM:e,limitM:m.limits[j.id]});
        }
      }
    }
    const state=failures?'needs-retarget':'planned', audits=Object.entries(allWorst).map(([id,e])=>({id,maxPositionErrorM:round(e),limitM:m.limits[id]}))
      .sort((a,b)=>b.maxPositionErrorM-a.maxPositionErrorM||a.id.localeCompare(b.id));
    const r={state,joints:m.joints.map(x=>x.id),frameCount:frames.length,paired:m.pairs,
      audit:{failedJointKeys:failures,maxPositionErrorM:Math.max(...audits.map(q=>q.maxPositionErrorM)),
        worstJoints:audits.slice(0,8),violations:worst.sort((a,b)=>b.errorM-a.errorM).slice(0,8).map(q=>({...q,errorM:round(q.errorM)})),
        betweenKeys:null},...scope()};
    plans.set(r,{m,frames,state});return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original mirrored plan in one invocation');return v;}
  function at(p,i,raw={}){
    const {m,frames,state}=get(p),o=clone(raw);fields(o,['joints'],'inspect');
    bounded(i,0,frames.length-1,'frame index');if(!Number.isInteger(i))fail('frame index must be integer');
    const ids=o.joints??m.joints.map(x=>x.id);
    if(!Array.isArray(ids)||ids.length<1||new Set(ids).size!==ids.length||ids.some(x=>!m.joints.some(j=>j.id===x)))fail('unknown or repeated selected joints');
    const f=frames[i],targets=Object.fromEntries(ids.map(k=>{
      const x=f.target[k];
      return [k,{sourceJoint:x.from,worldPosition:rv(x.p),expectedMirroredPosition:rv(x.witness),
        worldQuatXYZW:rv(x.q),localDeltaXYZW:rv(f.local[k]),errorM:round(x.error),withinLimit:x.error<=m.limits[k]+E}];
    }));
    return {state:'modeled',planState:state,atS:f.atS,root:rv(f.root),targets,...scope()};
  }
  function keys(p,raw={}){
    const {frames,state}=get(p),o=clone(raw);fields(o,['fromIndex','limit'],'paging');
    if(state!=='planned')fail('protected geometry missed; inspect and retarget before export');
    const i=bounded(o.fromIndex??0,0,frames.length-1,'fromIndex'),lim=bounded(o.limit??3,1,6,'limit');
    if(!Number.isInteger(i)||!Number.isInteger(lim))fail('page bounds must be integers');
    const src=frames.slice(i,i+lim);
    return {state:'authored',frames:src.map(f=>({atS:f.atS,root:[...f.root],
      rotations:Object.fromEntries(Object.entries(f.local).map(([k,q])=>[k,[...q]]))})),
      nextIndex:i+src.length<frames.length?i+src.length:null,totalFrames:frames.length,
      rotationConvention:'parent * targetBindLocal * exportedLocalDelta (XYZW)',...scope()};
  }
  return {globals:{rigMirror:{plan,at,keys}}};
}
