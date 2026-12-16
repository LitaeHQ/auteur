// An authored pinhole layout, not a reconstruction, dispatch or visibility test.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';
import {install as layoutInstall} from './set_layout.mjs';

const tags=['forced perspective','miniature','scenery','pinhole camera','depth order','parallax','set layout','proxy'];
const example='const s={anchors:{deck:{pos:[0,0,1.2]}},assets:{arch:{model:"arch_proxy",source:"model",box:{min:[-1,-.2,0],max:[1,.2,2]}}},props:{arch:{asset:"arch",anchor:"deck",offset:[0,10,0]}}};const b={hero:{pos:[0,0,1.2],target:[0,1,1.2],fov:48},groups:{facade:{roots:["arch"],ratios:[.5,.65]}},depthM:[4,8],witnesses:{slide:{pos:[.4,0,1.2],target:[.4,1,1.2],fov:48}}};';
export const api=[
  {name:'perspectiveSet.plan',sig:'perspectiveSet.plan(layout,{hero,groups,depthM?,witnesses?,strictOrder?,maxAttempts?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",spec,choice,hero,witnesses,ordering,stats,visualConfirmed:null}',
    summary:'Offline. Compress or expand authored scenery and whole support stacks through one hero-camera center. Search finite named positive scale ratios, keep every modeled corner on its original camera ray, recheck clearance and known proxy foreground ordering, and measure reveal from independent cameras. Export through setLayout; no live scene, meshes, camera or imagery.',
    example:example+'return perspectiveSet.plan(s,b);'},
  {name:'perspectiveSet.check',sig:'perspectiveSet.check(original,brief,proposed)',
    tags,returns:'{state:"checked"|"blocked",choice,hero,witnesses,ordering,reason,visualConfirmed:null}',
    summary:'Offline. Audit a separately stored plain perspectiveSet layout against the untouched original and brief. Require approved ratios, unchanged untargeted definitions, exact scaled pivots/supports and current geometry, depth and witness gates. No trust in a pasted planning receipt.',
    example:example+'const p=perspectiveSet.plan(s,b);return perspectiveSet.check(s,b,p.spec);'},
];

const rad=Math.PI/180, E=1e-8, NUM=1e-7, U=1e-8, NEAR=.05;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const own=(o,k)=>Object.hasOwn(o,k);
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const name=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const tuple=(x,count,cap)=>Array.isArray(x)&&x.length===count&&x.every(y=>n(y,-cap,cap));
const sum=(u,v)=>u.map((x,i)=>x+v[i]);
const sub=(u,v)=>u.map((x,i)=>x-v[i]);
const mul=(u,f)=>u.map(x=>x*f);
const norm=u=>Math.hypot(...u);
const dot=(u,v)=>u.reduce((a,x,i)=>a+x*v[i],0);
const spin=([x,y,z],yaw)=>[x*Math.cos(yaw*rad)-y*Math.sin(yaw*rad),x*Math.sin(yaw*rad)+y*Math.cos(yaw*rad),z];
const finiteBox=v=>tuple(v,3,100000);
const stamp=(state,extra={})=>({...evidence,state,...extra});
const hit=(reason,extra={})=>({reason,...extra});
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

// MCP input can originate in a different JS realm. Copy own data, never invoke getters.
function copy(input,need){
  let remaining=16000;
  function walk(x,depth){
    need(--remaining>0&&depth<=14,'input must be bounded acyclic plain data');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=96,'expected a dense bounded array');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data fields');
      out[k]=walk(d.value,depth+1);
    }
    return out;
  }
  return walk(input,0);
}

function equal(a,b){
  if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=NUM;
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&equal(a[k],b[k]));
}

function worldCorners(mark){
  const axes=axesFromRotation([0,0,mark.headingDeg]);
  return obbCorners({pos:mark.pos,...axes},mark.box.min,mark.box.max);
}
function lens(frame,points){
  const pp=points.map(p=>toLocal(frame,p));
  const ys=pp.map(p=>p[1]),depth=[Math.min(...ys),Math.max(...ys)];
  const uv=depth[0]>NEAR?pp.map(([x,y,z])=>[.5+x/(2*frame.tx*y),.5-z/(2*frame.ty*y)]):null;
  return {depth,uv};
}
function hull(points){
  const q=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const chain=seq=>{
    const out=[];
    for(const p of seq){
      while(out.length>=2&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();
      out.push(p);
    }
    return out.slice(0,-1);
  };
  return [...chain(q),...chain(q.reverse())];
}
function overlaps(a,b){
  // Separate convex projected polygons, not AABBs. Exact touch is not
  // a positive-area overlap. Use normalized axis to make tolerance scale-free.
  return [a,b].every(p=>p.every((v,i)=>{
    const d=sub(p[(i+1)%p.length],v), k=norm(d);
    if(k<E)return true;
    const axis=[-d[1]/k,d[0]/k], sa=a.map(w=>dot(sub(w,v),axis)), sb=b.map(w=>dot(sub(w,v),axis));
    return Math.min(Math.max(...sa),Math.max(...sb))-Math.max(Math.min(...sa),Math.min(...sb))>U;
  }));
}
function screen(condition,projections){
  let error=0,worst=null;
  for(const [role,a,b] of projections){
    if(!a.uv||!b.uv)return {state:'unprojectable',maxDriftUV:null,role,corner:null};
    for(const [i,p] of a.uv.entries()){
      const d=norm(sub(b.uv[i],p));
      if(d>error||worst===null){error=d;worst={role,corner:i};}
    }
  }
  return {state:condition!==undefined&&error>condition+U?'outsideBudget':'measured',maxDriftUV:error,...worst};
}

export function install({GtaError}){
  const layout=layoutInstall({GtaError}).globals.setLayout;
  const need=(x,why)=>{if(!x)throw new GtaError('perspectiveSet: '+why);};
  const fields=(o,keys,label)=>need(record(o)&&Object.keys(o).every(k=>keys.includes(k)),'invalid '+label+' fields');
  function names(o,min,max,label){
    const labels=record(o)?Object.keys(o):[];
    need(record(o)&&n(labels.length,min,max)&&labels.every(name)&&new Set(labels.map(x=>x.toLowerCase())).size===labels.length,
      label+' needs '+min+'–'+max+' distinct names');
    return labels;
  }
  function camera(o,label,witness=false){
    fields(o,['pos','target','fov','aspect',...(witness?['maxErrorUV']:[])],label);
    const {pos,target,fov,aspect=16/9,maxErrorUV}=o;
    need(finiteBox(pos)&&finiteBox(target)&&n(fov,10,130)&&n(aspect,.25,4)&&
      (maxErrorUV===undefined||n(maxErrorUV,0,4)),'invalid '+label+' position, fov, aspect or drift budget');
    const d=sub(target,pos), h=Math.hypot(d[0],d[1]), len=norm(d);
    need(len>=.05&&h/len>=.05,label+' needs a nonvertical aim at least 0.05 m away');
    const axes=axesFromRotation([Math.atan2(d[2],h)/rad,0,Math.atan2(-d[0],d[1])/rad]);
    const ty=Math.tan(fov*rad/2);
    return {pos,tx:ty*aspect,ty,...axes,maxErrorUV};
  }
  function range(a,lo,hi){
    return tuple(a,2,Math.max(Math.abs(lo),Math.abs(hi)))&&n(a[0],lo,a[1])&&a[1]<=hi;
  }
  function context(input,args){
    const source=copy(input,need), brief=copy(args,need);
    fields(brief,['hero','groups','depthM','witnesses','strictOrder','maxAttempts'],'brief');
    const {
      hero,groups,depthM=[.1,500],witnesses={},strictOrder=false,maxAttempts=96,
    }=brief;
    need(range(depthM,.051,2000)&&typeof strictOrder==='boolean'&&Number.isInteger(maxAttempts)&&n(maxAttempts,1,256),
      'invalid depthM, strictOrder or maxAttempts');
    const frame=camera(hero,'hero camera');
    const alternatives=names(groups,1,4,'groups');
    const witness=names(witnesses,0,4,'witnesses').map(k=>[k,camera(witnesses[k],k,true)]);
    const reference=layout.plan(source);
    if(!reference.ok)return {stop:hit('sourceGeometry',{conflicts:reference.conflicts,conflictCount:reference.conflictCount})};
    const roles=Object.keys(reference.marks), rootOf={};
    for(const id of roles){
      let pointer=id;
      while(source.props[pointer].on!==undefined)pointer=source.props[pointer].on;
      rootOf[id]=pointer;
    }
    const groupOf=new Map();
    const specs=alternatives.map(k=>{
      const g=groups[k];fields(g,['roots','ratios','rootBandZ'],k);
      const {roots,ratios,rootBandZ}=g;
      need(Array.isArray(roots)&&n(roots.length,1,12)&&roots.every(r=>own(rootOf,r)&&rootOf[r]===r)&&new Set(roots).size===roots.length,
        k+' needs distinct top-level prop roots; a supported child follows its root');
      need(Array.isArray(ratios)&&n(ratios.length,1,8)&&ratios.every(r=>n(r,.05,8))&&
        ratios.every((r,i)=>ratios.slice(0,i).every(s=>Math.abs(s-r)>NUM)),
        k+' needs 1–8 distinct scale ratios of .05..8 in preference order');
      need(rootBandZ===undefined||range(rootBandZ,-100000,100000),k+' invalid rootBandZ');
      for(const root of roots){
        need(!groupOf.has(root),root+' cannot belong to multiple groups');
        groupOf.set(root,k);
      }
      return {k,roots,ratios,rootBandZ};
    });
    const owner=id=>groupOf.get(rootOf[id]);
    const corners=Object.fromEntries(roles.map(k=>[k,worldCorners(reference.marks[k])]));
    const opening=Object.fromEntries(roles.map(k=>[k,lens(frame,corners[k])]));
    const moving=roles.filter(owner);
    for(const k of moving)if(!opening[k].uv)return {stop:hit('referenceNearPlane',{role:k,depth:opening[k].depth})};
    // A fixed box intersecting the physical pinhole near plane cannot be
    // compared to the full projected silhouettes without clipping. All fixed
    // boxes wholly behind the plane are outside this model's hero ordering.
    const potentiallyOverlapping=roles.filter(k=>opening[k].depth[1]>NEAR);
    const unknown=potentiallyOverlapping.filter(k=>!opening[k].uv).map(k=>({role:k,reason:'referenceClipped'}));
    for(const k of potentiallyOverlapping)if(opening[k].uv)opening[k].hull=hull(opening[k].uv);
    const ordered=[];
    for(const [i,a] of potentiallyOverlapping.entries())for(const b of potentiallyOverlapping.slice(i+1)){
      if(owner(a)===owner(b)||!opening[a].uv||!opening[b].uv||!overlaps(opening[a].hull,opening[b].hull))continue;
      const A=opening[a].depth,B=opening[b].depth;
      const ab=B[0]-A[1],ba=A[0]-B[1];
      if(Math.max(ab,ba)<=E)unknown.push({a,b,reason:'overlappingReferenceDepth'});
      else ordered.push(ab>ba?[a,b,ab]:[b,a,ba]);
    }
    if(strictOrder&&unknown.length)return {stop:hit('uncertainReferenceOrder',{unknown:unknown.slice(0,8),unknownCount:unknown.length})};
    const witnessBefore=witness.map(([k,f])=>[k,f,Object.fromEntries(moving.map(id=>[id,lens(f,corners[id])]))]);
    return {source,reference,frame,depthM,specs,owner,moving,corners,opening,unknown,ordered,maxAttempts,witnessBefore};
  }
  function candidate(c,choice){
    const props={...c.source.props};
    for(const k of c.moving){
      const r=choice[c.owner(k)],old=c.source.props[k],m=c.reference.marks[k];
      const p=sum(c.frame.pos,mul(sub(m.pos,c.frame.pos),r)), anchor=c.reference.anchors[old.anchor];
      const scale=m.scale*r, offset=spin(sub(p,anchor.pos),-anchor.yawDeg);
      const insetM=(old.insetM??0)*r;
      // setLayout expects exactly zero authored local Z for supported roles;
      // its support compiler recovers the shifted world pivot independently.
      if(old.on!==undefined)offset[2]=0;
      if(!n(scale,.01,1.99)||!finiteBox(offset)||!finiteBox(p)||!n(insetM,0,30))
        return {failure:hit('setLayoutRange',{role:k,scale,offset,insetM})};
      props[k]={...old,scale,offset,...(old.on===undefined?{}:{insetM})};
    }
    return {spec:{...c.source,props}};
  }
  function evaluate(c,spec,choice,suggested=false){
    // Cheap positive-depth and ordering screens cannot cause false acceptance;
    // all winners are recomputed from actual setLayout marks below.
    if(suggested){
      const depth=k=>mul(c.opening[k].depth,c.owner(k)===undefined?1:choice[c.owner(k)]);
      const outside=c.moving.find(k=>{const [l,h]=depth(k);return l<c.depthM[0]-E||h>c.depthM[1]+E;});
      if(outside)return {failure:hit('depthBand',{role:outside,actual:depth(outside),wanted:c.depthM})};
      const inverted=c.ordered.find(([fore,back])=>depth(back)[0]-depth(fore)[1]<=E);
      if(inverted)return {failure:hit('foregroundOrder',{front:inverted[0],back:inverted[1]})};
    }
    const fit=layout.plan(spec);
    if(!fit.ok)return {failure:hit('candidateGeometry',{conflicts:fit.conflicts,conflictCount:fit.conflictCount})};
    const actual=Object.fromEntries(c.moving.map(k=>[k,worldCorners(fit.marks[k])]));
    const projections=Object.fromEntries(c.moving.map(k=>[k,lens(c.frame,actual[k])]));
    for(const k of c.moving){
      const now=projections[k], original=c.corners[k], r=choice[c.owner(k)];
      for(const [j,p] of actual[k].entries()){
        const expect=sum(c.frame.pos,mul(sub(original[j],c.frame.pos),r));
        if(norm(sub(p,expect))>NUM)return {failure:hit('exactCorner',{role:k,corner:j})};
      }
      if(now.depth[0]<c.depthM[0]-E||now.depth[1]>c.depthM[1]+E)
        return {failure:hit('depthBand',{role:k,actual:now.depth,wanted:c.depthM})};
    }
    const hero=screen(U,c.moving.map(k=>[k,c.opening[k],projections[k]]));
    if(hero.state!=='measured')return {failure:hit('heroProjection',{hero})};
    for(const {roots,rootBandZ} of c.specs)if(rootBandZ)for(const k of roots){
      const p=fit.marks[k], z=p.pos[2]+p.box.min[2];
      if(z<rootBandZ[0]-E||z>rootBandZ[1]+E)
        return {failure:hit('rootHeight',{role:k,actual:z,wanted:rootBandZ})};
    }
    const depth=k=>(projections[k]??c.opening[k]).depth;
    let minimumGapM=null;
    for(const [fore,back] of c.ordered){
      const gap=depth(back)[0]-depth(fore)[1];
      if(gap<=E)return {failure:hit('foregroundOrder',{front:fore,back,gapM:gap})};
      minimumGapM=minimumGapM===null?gap:Math.min(minimumGapM,gap);
    }
    const witnesses=Object.fromEntries(c.witnessBefore.map(([id,f,before])=>{
      const s=screen(f.maxErrorUV,c.moving.map(k=>[k,before[k],lens(f,actual[k])]));
      return [id,{...s,maxErrorUV:f.maxErrorUV??null}];
    }));
    const rejected=Object.entries(witnesses).find(([,w])=>w.maxErrorUV!==null&&w.state!=='measured');
    if(rejected)return {failure:hit('witnessBudget',{witness:rejected[0],witnesses})};
    const ordering={state:c.unknown.length?'partial':'checked',checkedPairs:c.ordered.length,minimumGapM,
      unknownCount:c.unknown.length,unknown:c.unknown.slice(0,8)};
    return {hero,witnesses,ordering};
  }
  function slates(specs){
    let out=[{rank:0,idx:[],choice:{}}];
    for(const {k,ratios} of specs)out=out.flatMap(o=>ratios.map((r,i)=>({rank:o.rank+i,idx:[...o.idx,i],choice:{...o.choice,[k]:r}})));
    return out.sort((a,b)=>{
      if(a.rank!==b.rank)return a.rank-b.rank;
      const i=a.idx.findIndex((v,k)=>v!==b.idx[k]);
      return i<0?0:a.idx[i]-b.idx[i];
    });
  }
  function plan(input,brief){
    const c=context(input,brief);
    if(c.stop)return stamp('blocked',{spec:null,...c.stop});
    const sl=slates(c.specs), failures=[];
    let tried=0;
    for(const {choice,rank} of sl.slice(0,c.maxAttempts)){
      tried++;
      const made=candidate(c,choice);
      const out=made.failure?made:evaluate(c,made.spec,choice,true);
      if(!out.failure)return stamp('planned',{spec:made.spec,choice,rank,...out,stats:{available:sl.length,tried},failures});
      if(failures.length<8)failures.push({choice,...out.failure});
    }
    const exhausted=tried===sl.length;
    return stamp(exhausted?'blocked':'inconclusive',{spec:null,reason:exhausted?'noOfferedLayout':'searchBudget',stats:{available:sl.length,tried},failures});
  }
  function check(input,brief,proposal){
    const c=context(input,brief);
    if(c.stop)return stamp('blocked',c.stop);
    const proposed=copy(proposal,need), p=layout.plan(proposed);
    const choice={};
    for(const {k,roots,ratios} of c.specs){
      const role=roots[0], r=(p.marks[role]?.scale??0)/c.reference.marks[role].scale;
      const ratio=ratios.find(q=>Math.abs(q-r)<=NUM);
      if(ratio===undefined)return stamp('blocked',hit('unofferedScale',{group:k,role,ratio:r}));
      choice[k]=ratio;
    }
    const expected=candidate(c,choice);
    if(expected.failure)return stamp('blocked',expected.failure);
    if(!equal(proposed,expected.spec))return stamp('blocked',hit('changedDraft',{choice}));
    const checked=evaluate(c,proposed,choice);
    return checked.failure?stamp('blocked',checked.failure):stamp('checked',{choice,...checked});
  }
  return {globals:{perspectiveSet:{plan,check}}};
}
