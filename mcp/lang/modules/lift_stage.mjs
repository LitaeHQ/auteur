// An authored virtual prop transfer between two fixed modeled supports.
// No machinery, game connection, actors, forces, physics, or process control.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeProxy} from './proxy_glb.mjs';

const format='auteur.lift-stage/1';
const tags=['virtual scenery transfer','vertical prop staging','swept OBB','set supports','editable proxy','offline'];
const sample='const b={min:[-.55,-.5,0],max:[.55,.5,.75]};const s={anchors:{room:{pos:[0,0,0]}},assets:{plinth:{model:"plinth",source:"model",box:b},case:{model:"case",source:"model",box:{min:[-.25,-.2,0],max:[.25,.2,.45]}}},props:{left:{asset:"plinth",anchor:"room",offset:[-2,0,0]},right:{asset:"plinth",anchor:"room",offset:[2,0,.4]},parcel:{asset:"case",anchor:"room",offset:[-2,0,0],on:"left"}}};const t={anchor:"room",role:"parcel",volume:{min:[-3,-2,0],max:[3,2,2.4]},to:{support:"right",at:[2,0]}};';
export const api=[
  {name:'liftStage.plan',sig:'liftStage.plan(layout,{anchor,role,volume,to,clearanceM?,travelMps?,holdS?,maxBands?,waypoints?})',tags,
    returns:'{state,reason?,role,fromSupport,toSupport,steps?,reverse?,movedRoles?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Change one virtual scenery stack to a different modeled support. Search bounded fixed-heading lift, traverse and settle witnesses, check whole 3D sweeps and the reverse, then encode editable proxy tracks.',
    example:sample+'return liftStage.plan(s,t);'},
  {name:'liftStage.handoff',sig:'liftStage.handoff(original)',tags,
    returns:'auteur.lift-stage/1 portable supplied-model transfer',
    summary:'Offline. Retrieve the exact destination SetLayout, tested continuous forward and reverse path, modeled support geometry and editable proxy input. Never authorizes execution.',
    example:sample+'const p=liftStage.plan(s,t);return liftStage.handoff(p);'},
  {name:'liftStage.check',sig:'liftStage.check(layout,brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,direction?,obstruction?,sha256?,visualConfirmed:null}',
    summary:'Offline. Independently validate the saved path intervals, both owned support contacts and the animated proxy against the original authored layout. A rehashed endpoint-only pass is refused.',
    example:sample+'const p=liftStage.plan(s,t);return liftStage.check(s,t,liftStage.handoff(p));'},
];
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalSupport:null};
const E=1e-8,rad=Math.PI/180;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const sum=(a,b)=>a.map((v,k)=>v+b[k]),sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0), dist=(a,b)=>Math.hypot(...sub(a,b));
const spin=([x,y,z=0],d)=>[x*Math.cos(d*rad)-y*Math.sin(d*rad),x*Math.sin(d*rad)+y*Math.cos(d*rad),z];
const wrap=d=>(d%360+360)%360;
const xy=p=>p.slice(0,2);
const close=(a,b)=>dist(a,b)<=E;
const cross=([x,y],[a,b])=>x*b-y*a;
const span=(poly,axis)=>{const a=poly.map(p=>dot(p,axis));return [Math.min(...a),Math.max(...a)];};
const inBox=(p,lo,hi)=>p.every((v,k)=>v>=lo[k]-E&&v<=hi[k]+E);
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const clone=x=>JSON.parse(JSON.stringify(x));
const result=(state,x={})=>({...evidence,state,...x});
function copy(raw,need){
  let nodes=63000,chars=330000;
  function one(x,depth){
    need(--nodes>=0&&depth<=24,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=180&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=120,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        d.enumerable&&own(d,'value'),'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return stable(one(raw,0));
}
function shape(name,pos,yaw,box,kind='prop'){
  const axes=[xy(spin([1,0],yaw)),xy(spin([0,1],yaw))], {min,max}=box;
  const poly=[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]].map(p=>xy(sum(spin(p,yaw),pos)));
  return {name,kind,poly,axes,z:[pos[2]+min[2],pos[2]+max[2]]};
}
function pair(a,b,pad,origin){
  const poly=a.poly.map(p=>sub(p,xy(origin))), za=a.z.map(z=>z-origin[2]);
  const sides=[...a.axes,...b.axes].map(axis=>{
    const x=span(poly,axis), y=span(b.poly,axis);
    return {axis,lo:y[0]-x[1]-pad-E,hi:y[1]-x[0]+pad+E};
  });
  return {a,b,sides,low:b.z[0]-za[1]-pad-E,high:b.z[1]-za[0]+pad+E,bottomOffset:za[0]};
}
// Every affine projection must overlap the same parameter interval to hit.
// Pad-expanded SAT slabs are conservative for Euclidean padding.
function intersect(pair,from,to,xyOnly=false){
  let enter=0,exit=1;
  const tests=pair.sides.map(s=>[dot(s.axis,xy(from)),dot(s.axis,xy(to)),s.lo,s.hi]);
  if(!xyOnly)tests.push([from[2],to[2],pair.low,pair.high]);
  for(const [x,y,lo,hi] of tests){
    if(x===y){
      if(x<lo||x>hi)return null;
      continue;
    }
    const a=(lo-x)/(y-x),b=(hi-x)/(y-x);
    enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    if(enter>exit)return null;
  }
  return [enter,exit];
}
function contactAllowed(p,root,support,x,y){
  // The designated mounted object's bottom may touch the upper solid
  // face only on its own vertical depart/approach at the checked cell.
  return p.a.name===root&&p.b.kind==='prop'&&p.b.name===support&&close(xy(x),xy(y))&&
    Math.min(x[2],y[2])+p.bottomOffset>=p.b.z[1]-E;
}
function collision(pairs,a,b,root,support){
  let best=null;
  for(const p of pairs){
    if(support&&contactAllowed(p,root,support,a,b))continue;
    const t=intersect(p,a,b);
    if(t&&(!best||t[0]<best.interval[0]))best={role:p.a.name,obstacle:p.b.name,kind:p.b.kind,interval:t};
  }
  return best;
}
function clip(poly,axis,hinge){
  const out=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],ax=dot(a,axis)-hinge,bx=dot(b,axis)-hinge;
    if(ax<=0)out.push(a);
    if((ax<=0)!==(bx<=0))out.push(sum(a,sub(b,a).map(v=>v*ax/(ax-bx))));
  }
  return out;
}
function polygon(p,lo,hi,slack){
  let out=[[lo[0],lo[1]],[hi[0],lo[1]],[hi[0],hi[1]],[lo[0],hi[1]]];
  for(const a of p.sides){
    out=clip(out,a.axis,a.hi+slack);
    if(out.length)out=clip(out,a.axis.map(x=>-x),-a.lo+slack);
    if(!out.length)break;
  }
  return out;
}
function crossing(a,b,c,d){
  const p=sub(b,a),q=sub(d,c),g=sub(c,a),k=cross(p,q);
  if(Math.abs(k)<1e-12)return null;
  const t=cross(g,q)/k,u=cross(g,p)/k;
  if(t<-E||t>1+E||u<-E||u>1+E)return null;
  return sum(a,p.map(v=>v*t));
}
function roomPath(c,z,res){
  const lo=xy(c.lo),hi=xy(c.hi),a=[...xy(c.start),z],b=[...xy(c.end),z];
  const obstacles=c.pairs.filter(p=>p.low<=z&&z<=p.high);
  const hits=(x,y)=>obstacles.some(p=>!!intersect(p,x,y,true));
  if(!hits(a,b))return {path:[a,b]};
  if(hits(a,a)||hits(b,b))return {reason:'endpointPocket'};
  if(obstacles.length>26)return {cutoff:'graphObstacleBudget'};
  const polys=obstacles.map(p=>polygon(p,lo,hi,Math.max(.003,c.pad*.05))).filter(p=>p.length>2);
  const nodes=[a,b],insert=(p)=>{
    const x=[...p,z];
    if(!inBox(p,lo,hi)||hits(x,x)||nodes.some(q=>dist(x,q)<1e-6))return;
    nodes.push(x);
  };
  c.brief.waypoints?.forEach(insert);
  for(const p of polys)p.forEach(insert);
  for(let i=0;i<polys.length;i++)for(let j=i+1;j<polys.length;j++){
    const P=polys[i],Q=polys[j];
    for(let k=0;k<P.length;k++)for(let l=0;l<Q.length;l++){
      const n=crossing(P[k],P[(k+1)%P.length],Q[l],Q[(l+1)%Q.length]);
      if(n)insert(n);
      if(nodes.length>128)return {cutoff:'graphNodeBudget'};
    }
  }
  if(nodes.length>128)return {cutoff:'graphNodeBudget'};
  const ds=nodes.map((_,i)=>i?Infinity:0),prev=nodes.map(()=>-1),seen=new Set();
  for(let i=0;i<nodes.length;i++){
    let u=-1;
    for(let j=0;j<nodes.length;j++)if(!seen.has(j)&&Number.isFinite(ds[j])&&(u<0||ds[j]<ds[u]))u=j;
    if(u<0)break;
    if(u===1){
      const ids=[];for(let j=1;j>=0;j=prev[j])ids.unshift(j);
      if(ids.length>13)return {cutoff:'pathKeyBudget'};
      return {path:ids.map(k=>nodes[k])};
    }
    seen.add(u);
    for(let j=1;j<nodes.length;j++){
      if(seen.has(j))continue;
      const d=ds[u]+dist(nodes[u],nodes[j]);
      if(d>=ds[j]-E)continue;
      if(++res.edges>70000)return {cutoff:'searchEdgeBudget'};
      if(hits(nodes[u],nodes[j]))continue;
      ds[j]=d;prev[j]=u;
    }
  }
  return {reason:'boundedVisibilityGraphHasNoPath'};
}

export function install({GtaError}){
  const L=makeLayout({GtaError}).globals.setLayout,E3=makeProxy({GtaError}),P=E3.globals.proxyGlb,H=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('liftStage: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function bind(raw,b){
    const layout=copy(raw,need),brief=copy(b,need);
    fields(brief,['anchor','role','volume','to','clearanceM','travelMps','holdS','maxBands','waypoints'],'transfer');
    fields(brief.volume,['min','max'],'volume');
    fields(brief.to,['support','at','insetM'],'destination');
    const old=L.plan(layout), {anchor,role,volume,to,travelMps=.85,holdS=.35,maxBands=44,waypoints=[]}=brief;
    need(id(anchor)&&id(role)&&id(to.support)&&own(old.anchors,anchor)&&own(old.marks,role)&&own(old.marks,to.support)&&
      vec(to.at,2,-500,500)&&(to.insetM===undefined||finite(to.insetM,0,5)),'use exact modeled anchor, moving role and destination support');
    need(vec(volume.min,3,-500,500)&&vec(volume.max,3,-500,500)&&volume.max.every((v,k)=>v>volume.min[k]+.03)&&
      finite(travelMps,.1,8)&&finite(holdS,.05,8)&&int(maxBands,1,80)&&Array.isArray(waypoints)&&
      waypoints.length<=12&&waypoints.every(p=>vec(p,2,-500,500)), 'invalid stage volume or bounded search settings');
    const pad=brief.clearanceM??Math.max(.02,old.clearanceM);
    need(finite(pad,Math.max(old.clearanceM,.001),2),'clearance cannot weaken the existing authored layout');
    if(!old.ok)return {stop:result('blocked',{reason:'sourceLayout',conflicts:old.conflicts})};
    const root=old.marks[role],fromSupport=root.on;
    if(!fromSupport||fromSupport===to.support)return {stop:result('blocked',{reason:'requiresDifferentFixedSupports'})};
    const rides=(k)=>{
      while(k!==undefined){if(k===role)return true;k=old.marks[k].on;}return false;
    };
    const moving=Object.keys(old.marks).filter(rides);
    if(moving.includes(to.support))return {stop:result('blocked',{reason:'destinationSupportWouldMove'})};
    if(moving.length>5||Object.keys(old.marks).length>16)return {stop:result('inconclusive',{reason:'proxyGeometryCapacity'})};
    const slot=old.anchors[anchor],local=p=>spin(sub(p,slot.pos),-slot.yawDeg),world=p=>sum(spin(p,slot.yawDeg),slot.pos),
      start=local(root.pos),move=world([...to.at,start[2]]).map((v,k)=>v-root.pos[k]);
    const next=clone(layout);
    for(const k of moving){
      const q=next.props[k],delta=spin([move[0],move[1],0],-old.anchors[q.anchor].yawDeg);
      q.offset=[q.offset[0]+delta[0],q.offset[1]+delta[1],0];
      if(k===role){q.on=to.support;if(to.insetM!==undefined)q.insetM=to.insetM;}
    }
    const after=L.plan(next);
    if(!after.ok)return {stop:result('blocked',{reason:'destinationLayout',conflicts:after.conflicts})};
    const end=local(after.marks[role].pos),difference=sub(end,start);
    if(!close(xy(end),to.at))return {stop:result('blocked',{reason:'destinationPivotDidNotReplay'})};
    for(const [k,p] of Object.entries(old.marks)){
      const q=after.marks[k],got=sub(local(q.pos),local(p.pos)),want=moving.includes(k)?difference:[0,0,0];
      if(!close(got,want)||p.headingDeg!==q.headingDeg||fingerprint([p.box.min,p.box.max])!==fingerprint([q.box.min,q.box.max])||
        k!==role&&q.on!==p.on)return {stop:result('blocked',{reason:'stackShapeChanged',role:k})};
    }
    const all=Object.entries(old.marks).map(([k,p])=>shape(k,local(p.pos),p.headingDeg-slot.yawDeg,p.box));
    const a=all.filter(p=>moving.includes(p.name)),solid=all.filter(p=>!moving.includes(p.name));
    for(const [k,v] of Object.entries(layout.keepOut??{})){
      const parent=v.anchor===undefined?null:old.anchors[v.anchor], pos=parent?sum(parent.pos,spin(v.offset,parent.yawDeg)):v.pos;
      solid.push(shape(k,local(pos),(parent?.yawDeg??0)+(v.yawDeg??0)-slot.yawDeg,v.box,'keepOut'));
    }
    const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
    for(const box of a)for(const p of box.poly)for(const z of box.z)for(const [k,v] of [...p,z].entries()){
      low[k]=Math.min(low[k],v-start[k]);high[k]=Math.max(high[k],v-start[k]);
    }
    const lo=volume.min.map((v,k)=>v-low[k]+(k===2?0:pad)),hi=volume.max.map((v,k)=>v-high[k]-pad);
    if(lo.some((v,k)=>v>hi[k])||!inBox(start,lo,hi)||!inBox(end,lo,hi))return {stop:result('blocked',{reason:'endpointOrStackOutsideVolume'})};
    const pairs=a.flatMap(a=>solid.map(b=>pair(a,b,pad,start)));
    return {layout,brief,next,old,after,slot,local,world,role,fromSupport,toSupport:to.support,moving,pairs,
      start,end,lo,hi,pad,travelMps,holdS,maxBands,inputSha256:fingerprint({layout,brief})};
  }

  function verify(c,path,reverse=false){
    if(!Array.isArray(path)||path.length<4||path.length>15||!path.every(p=>vec(p,3,-500,500)&&inBox(p,c.lo,c.hi)))
      return {reason:'invalidPathBounds'};
    const [start,end,from,to]=reverse?[c.end,c.start,c.toSupport,c.fromSupport]:[c.start,c.end,c.fromSupport,c.toSupport];
    const z=path[1][2],h=path.at(-2);
    if(!close(path[0],start)||!close(path.at(-1),end)||!close(xy(path[1]),xy(start))||
      !close(xy(h),xy(end))||z<=Math.max(start[2],end[2])+E||
      !path.slice(1,-1).every(p=>Math.abs(p[2]-z)<=E))return {reason:'notExactLiftTraverseSettle'};
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      if(dist(a,b)<=E)return {reason:'duplicateMotionKey',segment:i-1};
      const obstruction=collision(c.pairs,a,b,c.role,i===1?from:i===path.length-1?to:null);
      if(obstruction)return {reason:'continuousSweepBlocked',segment:i-1,obstruction};
    }
    return null;
  }
  function encode(c,path,reverse){
    const points=[...path,...reverse],at=[0];
    for(let i=1;i<points.length;i++){
      const d=dist(points[i-1],points[i]),t=Math.fround(at[i-1]+(i===path.length?c.holdS:d/c.travelMps));
      if(t<=at[i-1]||t>179.5)return {reason:'proxyTimeNotRepresentable'};
      at.push(t);
    }
    const assets={},props=[],keyByBox=new Map();
    for(const [name,v] of Object.entries(c.old.marks)){
      const colour=c.moving.includes(name)?'#e0ad5b':'#718da5';
      const box={min:v.box.min,max:v.box.max,colour}, token=fingerprint(box);
      if(!keyByBox.has(token)){
        if(keyByBox.size===16)return {reason:'proxyBoxCapacity'};
        const k='shape'+(keyByBox.size+1);keyByBox.set(token,k);assets[k]=box;
      }
      const at0=c.local(v.pos),rotDeg=[0,0,wrap(v.headingDeg-c.slot.yawDeg)],moving=c.moving.includes(name);
      const keys=moving?points.map((p,i)=>({atS:at[i],pos:sum(at0,sub(p,c.start)),rotDeg})):
        [{atS:0,pos:at0,rotDeg}];
      props.push({id:name,asset:keyByBox.get(token),keys});
    }
    const scene={format:'auteur.proxy-scene/1',name:'Virtual scenic transfer',assets,props,cameras:[]};
    if(props.some(p=>p.keys.some(k=>!vec(k.pos,3,-10000,10000)))||
      Object.values(assets).some(b=>!vec(b.min,3,-100,100)||!vec(b.max,3,-100,100)||b.min.some((v,i)=>b.max[i]-v<.001)))
      return {reason:'proxyGeometryOutsideEncoderRange'};
    const encoded=P.plan(scene), bin=E3.binary(encoded);
    let float32MaxPivotErrorM=0;
    for(const t of props)for(const [i,k] of t.keys.entries()){
      const stored=P.key(encoded,t.id,i);
      const error=dist([k.pos[0],k.pos[2],-k.pos[1]],stored.translation);
      float32MaxPivotErrorM=Math.max(float32MaxPivotErrorM,error);
    }
    if(float32MaxPivotErrorM>c.pad/8)return {reason:'proxyCoordinatePrecision'};
    return {scene,bin,float32MaxPivotErrorM,durationS:at.at(-1),turnaround:{atS:at[path.length-1],holdUntilS:at[path.length]}};
  }
  function packageIt(c,path){
    const f=verify(c,path);
    if(f)return {fail:{direction:'forward',...f}};
    const reverse=[...path].reverse(),r=verify(c,reverse,true);
    if(r)return {fail:{direction:'reverse',...r}};
    const proxy=encode(c,path,reverse);
    if(proxy.reason)return {fail:{reason:proxy.reason}};
    const payload={format,evidence,inputSha256:c.inputSha256,root:c.role,sourceSupport:c.fromSupport,
      destinationSupport:c.toSupport,movedRoles:c.moving,frame:{anchor:c.brief.anchor,...c.slot},
      clearanceM:c.pad,path,reverse,steps:path.slice(1).map((to,i)=>({phase:i===0?'lift':i===path.length-2?'settle':'traverse',from:path[i],to})),
      destination:c.next,support:{startZ:c.start[2],endZ:c.end[2],fixedHeading:true,verified:'supplied model endpoint geometry only'},
      proxyScene:proxy.scene,proxySha256:createHash('sha256').update(proxy.bin).digest('hex'),durationS:proxy.durationS,turnaround:proxy.turnaround,float32MaxPivotErrorM:proxy.float32MaxPivotErrorM};
    return {handoff:{...payload,sha256:fingerprint(payload)},bin:proxy.bin};
  }
  function plan(layout,brief){
    const c=bind(layout,brief);
    if(c.stop)return c.stop;
    const low=Math.max(c.start[2],c.end[2])+Math.max(.002,c.pad/4),high=c.hi[2];
    if(high<=low+E)return result('blocked',{reason:'noAuthoredLiftHeadroom'});
    const cuts=[low,high,...c.pairs.flatMap(p=>[p.low,p.high]).filter(v=>v>low&&v<high)].sort((a,b)=>a-b);
    const heights=[low,...cuts.slice(1).flatMap((hi,i)=>{
      const lo=cuts[i],w=hi-lo;
      return w<=1e-6?[]:[lo+Math.min(w/2,Math.max(.002,c.pad/4))];
    })].filter((v,i,a)=>i===0||Math.abs(v-a[i-1])>E);
    const tried=[],stats={edges:0,bands:0};
    for(const z of heights.slice(0,c.maxBands)){
      stats.bands++;
      const a=[...xy(c.start),z],b=[...xy(c.end),z];
      const lift=collision(c.pairs,c.start,a,c.role,c.fromSupport),settle=collision(c.pairs,b,c.end,c.role,c.toSupport);
      if(lift||settle){tried.push({z,reason:lift?'liftBlocked':'settleBlocked',obstruction:lift??settle});continue;}
      const q=roomPath(c,z,stats);
      if(!q.path){
        tried.push({z,reason:q.cutoff??q.reason,cutoff:!!q.cutoff});
        if(stats.edges>70000)break;
        continue;
      }
      // A same-XY transfer is meaningful only if still between distinct
      // external supports; this v1 contract requires a positive traverse.
      if(close(a,b)){tried.push({z,reason:'zeroHorizontalTraverse'});break;}
      const path=[c.start,...q.path,c.end],p=packageIt(c,path);
      if(p.fail){tried.push({z,...p.fail});continue;}
      const h=p.handoff,r=result('planned',{role:c.role,fromSupport:c.fromSupport,toSupport:c.toSupport,
        steps:h.steps,reverse:h.reverse,movedRoles:c.moving,shakeout:{forward:'checked',reverse:'checked',continuous:true},
        lengthM:path.slice(1).reduce((s,p,i)=>s+dist(p,path[i]),0),proxySha256:h.proxySha256,sha256:h.sha256,stats});
      H.set(r,p);
      return r;
    }
    const cutoff=heights.length>c.maxBands||tried.some(r=>r.cutoff);
    return result(cutoff?'inconclusive':'blocked',{reason:cutoff?'boundedSearchCutoff':'noCheckedTransferInSearch',
      stats,attempts:tried.slice(0,12)});
  }
  function held(p){const v=H.get(p);need(!!v,'use the original liftStage.plan');return v;}
  function handoff(p){return clone(held(p).handoff);}
  function bytes(p){return Buffer.from(held(p).bin);}
  function check(layout,brief,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&typeof h.sha256==='string'&&/^[0-9a-f]{64}$/.test(h.sha256),'exact transfer receipt required');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const c=bind(layout,brief);
    if(c.stop)return c.stop;
    if(c.inputSha256!==h.inputSha256)return result('blocked',{reason:'originalInputChanged'});
    const fresh=packageIt(c,h.path);
    if(fresh.fail)return result('blocked',fresh.fail);
    if(fresh.handoff.sha256!==sha256)return result('blocked',{reason:'receiptDoesNotReplay'});
    return result('checked',{sha256,proxySha256:h.proxySha256,forward:'checked',reverse:'checked'});
  }
  return {globals:{liftStage:{plan,handoff,check}},bytes};
}
