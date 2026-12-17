// Author virtual upright set pivots and level travel. No game, equipment,
// actual load-bearing claims, actor paths, or real-world motion authority.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeProxy} from './proxy_glb.mjs';

const format='auteur.turn-stage/1', tags=['scenic turn','orientation-aware set route','continuous pivot','reversible proxy staging','offline'];
const demo='const s={anchors:{deck:{pos:[0,0,0]}},assets:{rack:{model:"rack",source:"model",box:{min:[-1,-.2,0],max:[1,.2,.7]}}},props:{rack:{asset:"rack",anchor:"deck",offset:[-2,0,0]}}};const b={anchor:"deck",role:"rack",floor:{min:[-4,-2],max:[4,2]},goal:{at:[2,0],yawDeg:90},pockets:{bay:[0,0]},headings:[45,90]};';
export const api=[
  {name:'turnStage.plan',sig:'turnStage.plan(layout,{anchor,role,floor,goal,pockets?,headings?,clearanceM?,travelMps?,turnDegPerS?,holdS?,maxChecks?})',tags,
    returns:'{state,reason?,steps?,reverse?,movedRoles?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Route an upright unmounted scenery stack through explicit stations and headings; prove each fixed-heading slide and every angle of each in-place turn, including off-pivot descendants. Produce an editable parented rig and checked inverse.',
    example:demo+'return turnStage.plan(s,b);'},
  {name:'turnStage.handoff',sig:'turnStage.handoff(original)',tags,
    returns:'auteur.turn-stage/1 supplied-model handoff',
    summary:'Offline. Retrieve a portable exact destination layout, continuous path and inverse, or rerender the editable GLB with the existing proxy encoder. Never executes a move.',
    example:demo+'return turnStage.handoff(turnStage.plan(s,b));'},
  {name:'turnStage.check',sig:'turnStage.check(layout,brief,handoff)',tags,
    returns:'{state:"checked"|"blocked",reason?,direction?,obstruction?,sha256?}',
    summary:'Offline. Revalidate each saved pose transition against the original scenery and station catalogue; reject endpoint-only pivot/slide claims and rehashed blocked routes.',
    example:demo+'const p=turnStage.plan(s,b);return turnStage.check(s,b,turnStage.handoff(p));'},
];
const E=1e-8,R=Math.PI/180,T=2*Math.PI;
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,physicalSupport:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x), own=(x,k)=>Object.hasOwn(x,k);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b, int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then'&&x!=='prototype';
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const sum=(a,b)=>a.map((v,k)=>v+b[k]),sub=(a,b)=>a.map((v,k)=>v-b[k]),xy=v=>v.slice(0,2);
const dot=([a,b],[x,y])=>a*x+b*y, d=(a,b)=>Math.hypot(...sub(a,b));
const spin=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
const rot=(p,a)=>spin(p,a*R), close=(a,b)=>d(a,b)<=E;
const wrap=x=>(x%360+360)%360, signed=x=>wrap(x+180)-180, sameAngle=(a,b)=>Math.abs(signed(a-b))<=E;
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(stable(x))).digest('hex');
const clone=x=>JSON.parse(JSON.stringify(x));
const result=(state,x={})=>({...evidence,state,...x});
function data(raw,need){
  let nodes=60000, chars=330000;
  function one(x,depth){
    need(--nodes>=0&&depth<=24,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=180&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x),proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=128,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const q=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        q.enumerable&&own(q,'value'),'expected own data, not getters');
      out[k]=one(q.value,depth+1);
    }
    return out;
  }
  return stable(one(raw,0));
}
function box(name,kind,pos,yaw,b){
  const axes=[rot([1,0],yaw),rot([0,1],yaw)],{min,max}=b;
  const corners=[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]].map(p=>sum(rot(p,yaw),xy(pos)));
  return {name,kind,axes,corners,z:[min[2]+pos[2],max[2]+pos[2]]};
}
const span=(points,axis)=>{const a=points.map(p=>dot(p,axis));return [Math.min(...a),Math.max(...a)];};
const footprint=(m,p,a)=>m.corners.map(v=>sum(rot(v,a),p));
const overlapZ=(m,b,pad)=>Math.max(m.z[0]-b.z[1],b.z[0]-m.z[1])<=pad+E;
function floorPoint(ctx,p){return p.every((v,k)=>v>=ctx.floor.min[k]+ctx.pad-E&&v<=ctx.floor.max[k]-ctx.pad+E);}
function slide(ctx,a,b,yaw){
  for(const m of ctx.moving)for(const p of [a,b])if(!footprint(m,p,yaw).every(v=>floorPoint(ctx,v)))
    return {reason:'floorSweep',role:m.name};
  for(const [m,s] of ctx.pairs){
    const spun=m.corners.map(v=>rot(v,yaw));
    let lo=0,hi=1;
    for(const axis of [...m.axes.map(v=>rot(v,yaw)),...s.axes]){
      const [x,y]=span(spun,axis),[m0,m1]=span(s.corners,axis),p=m0-y-ctx.pad-E,q=m1-x+ctx.pad+E;
      const from=dot(a,axis),to=dot(b,axis);
      if(from===to){if(from<p||from>q){lo=2;break;}continue;}
      const t0=(p-from)/(to-from),t1=(q-from)/(to-from);
      lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));
      if(lo>hi)break;
    }
    if(lo<=hi)return {reason:'slideSweep',role:m.name,against:s.name,kind:s.kind,interval:[lo,hi]};
  }
  return null;
}
function phases(phi,lo,hi,out){
  for(let n=Math.ceil((lo-phi-E)/T);phi+n*T<=hi+E;n++){
    const x=phi+n*T;
    out.push(Math.max(lo,Math.min(hi,x)));
  }
}
function roots(u,v,target,lo,hi,out){
  const r=Math.hypot(u,v);
  if(r<1e-13||Math.abs(target)>r+E)return;
  const phase=Math.atan2(v,u),theta=Math.acos(Math.max(-1,Math.min(1,target/r)));
  phases(phase-theta,lo,hi,out);phases(phase+theta,lo,hi,out);
}
const coeff=(u,[x,y])=>[dot(u,[x,y]),dot(u,[-y,x])];
function turn(ctx,p,a,b){
  const lo=Math.min(a,b)*R,hi=Math.max(a,b)*R;
  // Exact extrema of the orbit of each corner yield floor support.
  for(const m of ctx.moving)for(const corner of m.corners)for(let k=0;k<2;k++){
    const [u,v]=coeff(k?[0,1]:[1,0],corner),bound=Math.atan2(v,u),angles=[lo,hi];
    phases(bound,lo,hi,angles);phases(bound+Math.PI,lo,hi,angles);
    for(const x of angles){
      const q=p[k]+u*Math.cos(x)+v*Math.sin(x);
      if(q<ctx.floor.min[k]+ctx.pad-E||q>ctx.floor.max[k]-ctx.pad+E)
        return {reason:'floorTurn',role:m.name,angleDeg:x/R,axis:k};
    }
  }
  for(const [m,s] of ctx.pairs){
    const staticCorners=s.corners.map(v=>sub(v,p)), pad=ctx.pad+E;
    const boundaries=[lo,hi];
    // Static axes: the rotating vertices can switch side only at a sine root.
    for(const u of s.axes){
      const [x,y]=span(staticCorners,u);
      for(const v of m.corners){const [A,B]=coeff(u,v);roots(A,B,x-pad,lo,hi,boundaries);roots(A,B,y+pad,lo,hi,boundaries);}
    }
    // Moving axes: the fixed corners projected into the rotating frame
    // are sinusoids too. The moving rectangle's interval is constant there.
    for(const u of m.axes){
      const [x,y]=span(m.corners,u);
      for(const v of staticCorners){const [A,B]=coeff(v,u);roots(A,B,x-pad,lo,hi,boundaries);roots(A,B,y+pad,lo,hi,boundaries);}
    }
    const sorted=boundaries.sort((x,y)=>x-y);
    const hits=t=>{
      const moving=m.corners.map(q=>spin(q,t)),axes=[...s.axes,...m.axes.map(q=>spin(q,t))];
      return axes.every(u=>{
        const [x,y]=span(moving,u),[a,b]=span(staticCorners,u);
        return Math.max(a-y,x-b)<=pad+1e-10;
      });
    };
    for(let i=0;i<sorted.length;i++){
      const z=sorted[i],w=sorted[i+1];
      if(hits(z))return {reason:'turnSweep',role:m.name,against:s.name,kind:s.kind,anglesDeg:[z/R,z/R]};
      if(w!==undefined&&w>z&&hits((z+w)/2))return {reason:'turnSweep',role:m.name,against:s.name,kind:s.kind,anglesDeg:[z/R,w/R]};
    }
  }
  return null;
}
const moved=(a,b)=>!close(a.at,b.at), rotated=(a,b)=>!sameAngle(a.yawDeg,b.yawDeg);
const pairStep=(kind,from,to,turnDeg=0)=>({kind,from,to,...kind==='turn'&&{turnDeg}});

export function install({GtaError}){
  const L=makeLayout({GtaError}).globals.setLayout,E3=makeProxy({GtaError}),P=E3.globals.proxyGlb,H=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('turnStage: '+msg);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function bind(raw,r){
    const layout=data(raw,need),brief=data(r,need),old=L.plan(layout);
    fields(brief,['anchor','role','floor','goal','pockets','headings','clearanceM','travelMps','turnDegPerS','holdS','maxChecks'],'route');
    const {anchor,role,floor,goal,pockets={},headings=[],travelMps=.8,turnDegPerS=45,holdS=.4,maxChecks=2400}=brief;
    fields(floor,['min','max'],'floor');fields(goal,['at','yawDeg'],'goal');
    need(id(anchor)&&id(role)&&own(old.anchors,anchor)&&own(old.marks,role)&&vec(goal.at,2,-500,500)&&finite(goal.yawDeg,-360,360)&&
      vec(floor.min,2,-500,500)&&vec(floor.max,2,-500,500)&&floor.max.every((v,k)=>v>floor.min[k]+.03),'exact stage anchor, stack root, floor and oriented goal required');
    need(obj(pockets)&&Object.keys(pockets).length<=12&&Object.entries(pockets).every(([k,v])=>id(k)&&vec(v,2,-500,500))&&
      new Set(Object.keys(pockets).map(k=>k.toLowerCase())).size===Object.keys(pockets).length&&
      Array.isArray(headings)&&headings.length<=6&&headings.every(v=>finite(v,-360,360))&&finite(travelMps,.1,8)&&
      finite(turnDegPerS,5,180)&&finite(holdS,.05,8)&&int(maxChecks,1,6000),'bounded stations, headings and timeline options required');
    const pad=brief.clearanceM??Math.max(.02,old.clearanceM);
    need(finite(pad,Math.max(.001,old.clearanceM),2),'clearance cannot weaken original layout');
    if(!old.ok)return {stop:result('blocked',{reason:'sourceLayout',conflicts:old.conflicts})};
    if(old.marks[role].on!==undefined)return {stop:result('blocked',{reason:'mountedRootNeedsSupportTransfer'})};
    const slot=old.anchors[anchor], local=p=>[...rot(sub(xy(p),xy(slot.pos)),-slot.yawDeg),p[2]-slot.pos[2]], world=p=>sum(rot(p,slot.yawDeg),xy(slot.pos));
    const base=old.marks[role],from=local(base.pos),start={at:xy(from),yawDeg:wrap(base.headingDeg-slot.yawDeg)},
      end={at:goal.at,yawDeg:wrap(goal.yawDeg)},delta=signed(end.yawDeg-start.yawDeg);
    if(close(start.at,end.at)&&sameAngle(start.yawDeg,end.yawDeg))return {stop:result('blocked',{reason:'emptyMove'})};
    const rootOf=k=>{while(old.marks[k].on!==undefined)k=old.marks[k].on;return k;};
    const names=Object.keys(old.marks).filter(k=>rootOf(k)===role), moving=[], fixed=[], next=clone(layout);
    if(names.length>5||Object.keys(old.marks).length>16)return {stop:result('inconclusive',{reason:'geometryCapacity'})};
    for(const [k,v] of Object.entries(old.marks)){
      const p=local(v.pos),yaw=v.headingDeg-slot.yawDeg;
      if(names.includes(k)){
        const q=next.props[k],f=old.anchors[q.anchor],of=rot(sub(xy(p),start.at),-start.yawDeg);
        moving.push({...box(k,'prop',[...of,p[2]],yaw-start.yawDeg,v.box),offset:of,relYaw:wrap(yaw-start.yawDeg),localZ:p[2]-from[2]});
        const point=sum(end.at,rot(of,end.yawDeg)),xy0=rot(sub(world(point),xy(f.pos)),-f.yawDeg);
        q.offset=[...xy0,q.offset[2]];q.yawDeg=wrap(v.headingDeg+delta-f.yawDeg);
      }else fixed.push(box(k,'prop',p,yaw,v.box));
    }
    for(const [k,v] of Object.entries(layout.keepOut??{})){
      const f=v.anchor===undefined?null:old.anchors[v.anchor], pos=f?
        [...sum(xy(f.pos),rot(xy(v.offset),f.yawDeg)),f.pos[2]+v.offset[2]]:v.pos;
      fixed.push(box(k,'keepOut',local(pos),(f?.yawDeg??0)+(v.yawDeg??0)-slot.yawDeg,v.box));
    }
    const after=L.plan(next);
    if(!after.ok)return {stop:result('blocked',{reason:'destinationLayout',conflicts:after.conflicts})};
    for(const [k,a] of Object.entries(old.marks)){
      const b=after.marks[k],m=moving.find(x=>x.name===k);
      const want=m?[...sum(end.at,rot(m.offset,end.yawDeg)),from[2]+m.localZ]:local(a.pos);
      if(!close(local(b.pos),want)||!sameAngle(b.headingDeg,a.headingDeg+(m?delta:0))||b.on!==a.on)
        return {stop:result('blocked',{reason:'destinationStackPoseChanged',role:k})};
    }
    const places=[];
    for(const p of [start.at,end.at,...Object.values(pockets)])if(!places.some(q=>close(q,p)))places.push(p);
    const angles=[];
    for(const a of [start.yawDeg,end.yawDeg,...headings.map(wrap)])if(!angles.some(v=>sameAngle(a,v)))angles.push(a);
    const pairs=moving.flatMap(a=>fixed.filter(b=>overlapZ(a,b,pad)).map(b=>[a,b]));
    if(pairs.length>120)return {stop:result('inconclusive',{reason:'obstaclePairBudget'})};
    const ctx={brief,layout,old,next,slot,local,from,start,end,places,angles,moving,names,pairs,floor,role,pad,travelMps,turnDegPerS,holdS,maxChecks,
      specSha256:fingerprint({layout,brief})};
    const a=slide(ctx,start.at,start.at,start.yawDeg),b=slide(ctx,end.at,end.at,end.yawDeg);
    if(a||b)return {stop:result('blocked',{reason:'endpointClearance',side:a?'start':'goal',obstruction:a??b})};
    return ctx;
  }
  const pose= (a,b)=>close(a.at,b.at)&&sameAngle(a.yawDeg,b.yawDeg);
  function proof(ctx,steps,reverse=false){
    if(!Array.isArray(steps)||!int(steps.length,1,14))return {reason:'unsupportedStepCount'};
    let at=reverse?ctx.end:ctx.start;
    const valid=p=>obj(p)&&vec(p.at,2,-500,500)&&finite(p.yawDeg,0,360)&&ctx.places.some(q=>close(p.at,q))&&
      ctx.angles.some(a=>sameAngle(a,p.yawDeg));
    for(const [i,x] of steps.entries()){
      if(!obj(x)||!valid(x.from)||!valid(x.to)||!pose(at,x.from))return {reason:'notExactAuthoredPose',step:i};
      let obstruction;
      if(x.kind==='slide'&&moved(x.from,x.to)&&!rotated(x.from,x.to)&&x.turnDeg===undefined)
        obstruction=slide(ctx,x.from.at,x.to.at,x.from.yawDeg);
      else if(x.kind==='turn'&&!moved(x.from,x.to)&&rotated(x.from,x.to)&&finite(x.turnDeg,-180,180)&&
        Math.abs(x.turnDeg)>E&&sameAngle(x.from.yawDeg+x.turnDeg,x.to.yawDeg))
        obstruction=turn(ctx,x.from.at,x.from.yawDeg,x.from.yawDeg+x.turnDeg);
      else return {reason:'notAContinuousSlideOrPivot',step:i};
      if(obstruction)return {reason:'sweepBlocked',step:i,obstruction};
      at=x.to;
    }
    return pose(at,reverse?ctx.start:ctx.end)?null:{reason:'goalNotReached'};
  }
  function search(c){
    const nodes=c.places.flatMap(at=>c.angles.map(yawDeg=>({at,yawDeg}))),start=nodes.findIndex(p=>pose(p,c.start)),end=nodes.findIndex(p=>pose(p,c.end));
    const costs=nodes.map((_,i)=>i===start?0:Infinity), prev=new Map(), seen=new Set(), failures=[];
    let checks=0;
    for(let u=0;u<nodes.length;u++){
      let i=-1;
      for(let j=0;j<nodes.length;j++)if(!seen.has(j)&&Number.isFinite(costs[j])&&(i<0||costs[j]<costs[i]-E))i=j;
      if(i<0)break;
      if(i===end){
        const steps=[];
        for(let j=end;j!==start;j=prev.get(j).i)steps.unshift(prev.get(j).step);
        return steps.length>14?{cut:'animationStepBudget',checks,failures}:{steps,checks,failures};
      }
      seen.add(i);
      for(const [j,x] of nodes.entries()){
        if(seen.has(j))continue;
        const a=nodes[i],s=moved(a,x),t=rotated(a,x);
        if(s===t)continue;
        const delta=signed(x.yawDeg-a.yawDeg);
        const cost=costs[i]+(s?d(a.at,x.at)/c.travelMps:Math.abs(delta)/c.turnDegPerS);
        if(cost>=costs[j]-E)continue;
        const deltas=!s&&Math.abs(delta)===180?[delta,-delta]:[delta];
        for(const v of deltas){
          if(++checks>c.maxChecks)return {cut:'graphCheckBudget',checks:checks-1,failures};
          const err=s?slide(c,a.at,x.at,a.yawDeg):turn(c,a.at,a.yawDeg,a.yawDeg+v);
          if(err){if(failures.length<10)failures.push({from:a,to:x,...err});continue;}
          costs[j]=cost;prev.set(j,{i,step:pairStep(s?'slide':'turn',a,x,v)});break;
        }
      }
    }
    return {checks,failures};
  }
  function encode(c,steps,reverse){
    const keys=[];
    let at=0;
    const push=(p,a)=>keys.push({atS:at,pos:[...p,c.from[2]],rotDeg:[0,0,wrap(a)]});
    push(c.start.at,c.start.yawDeg);
    for(const [i,x] of [...steps,...reverse].entries()){
      if(i===steps.length){at=Math.fround(at+c.holdS);push(x.from.at,x.from.yawDeg);}
      const n=x.kind==='turn'?Math.ceil(Math.abs(x.turnDeg)/80):1,
        cost=(x.kind==='turn'?Math.abs(x.turnDeg)/c.turnDegPerS:d(x.from.at,x.to.at)/c.travelMps)/n;
      for(let k=1;k<=n;k++){
        const next=Math.fround(at+cost);
        if(next<=at||next>179.5||keys.length>=32)return {reason:'animationKeyOrClockBudget'};
        at=next;
        push(x.to.at,x.kind==='turn'?x.from.yawDeg+x.turnDeg*k/n:x.to.yawDeg);
      }
    }
    const assets={},props=[],shapes=new Map();
    for(const [k,p] of Object.entries(c.old.marks)){
      const m=c.moving.find(z=>z.name===k), box={min:p.box.min,max:p.box.max,colour:m?'#dfab65':'#718da5'},token=fingerprint(box);
      if(!vec(box.min,3,-100,100)||!vec(box.max,3,-100,100)||box.min.some((v,i)=>box.max[i]-v<.001))
        return {reason:'proxyGeometryOutsideEncoderRange'};
      if(!shapes.has(token)){const n='shape'+(shapes.size+1);shapes.set(token,n);assets[n]=box;}
      const track=k===c.role?{keys}:m?{parent:c.role,keys:[{atS:0,pos:[...m.offset,m.localZ],rotDeg:[0,0,m.relYaw]}]}:
        {keys:[{atS:0,pos:c.local(p.pos),rotDeg:[0,0,wrap(p.headingDeg-c.slot.yawDeg)]}]};
      if(track.keys.some(z=>!vec(z.pos,3,-10000,10000)))return {reason:'proxyGeometryOutsideEncoderRange'};
      props.push({id:k,asset:shapes.get(token),...track});
    }
    const scene={format:'auteur.proxy-scene/1',name:'Virtual scenic pivot',assets,props}, p=P.plan(scene),bytes=E3.binary(p);
    return {scene,bytes,durationS:at,rootKeys:keys.length};
  }
  function finish(c,steps){
    const f=proof(c,steps);
    if(f)return {fail:{direction:'forward',...f}};
    const reverse=[...steps].reverse().map(x=>pairStep(x.kind,x.to,x.from,-(x.turnDeg??0)));
    const back=proof(c,reverse,true);
    if(back)return {fail:{direction:'reverse',...back}};
    const b=encode(c,steps,reverse);
    if(b.reason)return {fail:{reason:b.reason}};
    const payload={format,evidence,specSha256:c.specSha256,root:c.role,movedRoles:c.names,frame:{anchor:c.brief.anchor,...c.slot},
      clearanceM:c.pad,steps,reverse,destination:c.next,proxyScene:b.scene,proxySha256:createHash('sha256').update(b.bytes).digest('hex'),
      durationS:b.durationS,rootKeys:b.rootKeys,proof:'fixed-heading affine slides and exact bounded-angle trigonometric SAT; no combined sliding turn'};
    return {receipt:{...payload,sha256:fingerprint(payload)},bytes:b.bytes};
  }
  function plan(layout,brief){
    const c=bind(layout,brief);if(c.stop)return c.stop;
    const p=search(c);
    if(!p.steps)return result(p.cut?'inconclusive':'blocked',{reason:p.cut??'noRouteInAuthoredConfigurationGraph',checks:p.checks,failures:p.failures});
    const v=finish(c,p.steps);if(v.fail)return result('inconclusive',v.fail);
    const h=v.receipt,out=result('planned',{steps:h.steps,reverse:h.reverse,movedRoles:h.movedRoles,checks:p.checks,
      durationS:h.durationS,sha256:h.sha256,proxySha256:h.proxySha256,failures:p.failures});
    H.set(out,v);return out;
  }
  function get(p){const v=H.get(p);need(!!v,'use the original turnStage.plan');return v;}
  function handoff(p){return clone(get(p).receipt);}
  function bytes(p){return Buffer.from(get(p).bytes);}
  function check(layout,brief,raw){
    const h=data(raw,need);need(obj(h)&&h.format===format&&typeof h.sha256==='string'&&/^[a-f0-9]{64}$/.test(h.sha256),'exact turn receipt required');
    const {sha256,...payload}=h;if(fingerprint(payload)!==sha256)return result('blocked',{reason:'receiptChanged'});
    const c=bind(layout,brief);if(c.stop)return c.stop;
    if(c.specSha256!==h.specSha256)return result('blocked',{reason:'sourceChanged'});
    const out=finish(c,h.steps);
    if(out.fail)return result('blocked',out.fail);
    if(out.receipt.sha256!==sha256)return result('blocked',{reason:'receiptDoesNotReplay'});
    return result('checked',{sha256,proxySha256:h.proxySha256,forward:'checked',reverse:'checked'});
  }
  return {globals:{turnStage:{plan,handoff,check}},bytes};
}
