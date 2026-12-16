// Inverse dolly-zoom: solve camera distance + focal length for authored background size.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['dolly zoom','vertigo shot','inverse camera','foreground size','background perspective','lens compensation','push pull'];
const ex=`const a=dollyZoom.solve({
  opening:{pos:[0,-6,1.3],fov:48,aspect:16/9},
  hero:{pos:[0,0,1.3],radiusM:.55},
  layers:{display:{pos:[0,8,1.3],sizeM:[2,1.5],safe:[.16,.16,.84,.84]}},
  driver:"display",keys:[{atS:0,factor:1},{atS:3,factor:1.28}],
  travelRangeM:[3,14],fovRangeDeg:[25,80]
});`;
export const api=[{
  name:'dollyZoom.solve',sig:'dollyZoom.solve({opening,hero,layers,driver,keys,travelRangeM,fovRangeDeg?,ease?,maxTravelMps?,maxZoomStopsS?,blockers?,clearanceM?,heroSight?})',
  returns:'{state:"planned"|"blocked",reason?,keys?,segments?,factorRange?,executed:false,visualConfirmed:null}',
  required:['state','source','visualConfirmed'],tags,example:ex+'return a',
  summary:'Offline. Solve an axial camera move and lens curve from intended background-size factors while exactly preserving apparent hero sphere size. Screens all supplied layer bounds, optional box envelopes and rate caps. The authored model does not control any game, camera or lens. See docs/dolly-zoom.md.',
},{
  name:'dollyZoom.frame',sig:'dollyZoom.frame(originalSolve,atS)',
  returns:'{state:"modeled",view,hero,layers,factor,distanceM,atS,executed:false,visualConfirmed:null}',
  required:['state','view','visualConfirmed'],tags,example:ex+'return dollyZoom.frame(a,1.5)',
  summary:'Offline. Invert the intended size at an intermediate time and return a playblast-ready virtual view. Not a linear interpolation of FOV keys, a pixel test or a recorded take.',
}];

const flags={source:'authored-inverse-dolly-zoom',visualConfirmed:null,executed:false,runtimeCamera:null,
  limits:'Ideal rectilinear camera, axial translation, centered stationary sphere, and frontoparallel background patches. No game geometry, actual lens, animation, rendered visibility or real path safety.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&num(x.length,lo,hi)&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const norm=x=>Math.hypot(...x),rad=Math.PI/180,edgeTol=1e-10;
const sub=(a,b)=>a.map((v,i)=>v-b[i]),shift=(a,b,s)=>a.map((v,i)=>v+b[i]*s);
const tanF=v=>Math.tan(v*rad/2);
const tr=(a,b,x)=>a+(b-a)*x;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
function barrier(a,b,box,c){
  const start=toLocal(box.frame,a),end=toLocal(box.frame,b),d=sub(end,start);
  let u0=0,u1=1;
  for(let i=0;i<3;i++){
    const lo=box.min[i]-c,hi=box.max[i]+c;
    if(Math.abs(d[i])<1e-12){
      if(start[i]<lo||start[i]>hi)return null;
    }else{
      const p=(lo-start[i])/d[i],q=(hi-start[i])/d[i];
      u0=Math.max(u0,Math.min(p,q));u1=Math.min(u1,Math.max(p,q));
      if(u0>u1)return null;
    }
  }
  return [u0,u1];
}
function lens(m,d){return m.r/(m.heroHeight*Math.sqrt(d*d-m.r*m.r));}
function preciseFov(m,d){return clamp(2*Math.atan(lens(m,d))/rad,m.fovRange[0],m.fovRange[1]);}
function raw(d,r,g){return Math.sqrt(d*d-r*r)/(d+g);}
function invert(m,f) {
  if(f===1)return m.d0;
  let [lo,hi]=m.depth;
  const target=f*m.originFactor;
  for(let i=0;i<56;i++){
    const d=(lo+hi)/2;
    if(raw(d,m.r,m.g)<target)lo=d;
    else hi=d;
  }
  return (lo+hi)/2;
}
function layer(m,b,d) {
  const scale=1/(2*lens(m,d)*(d+b.gap)),w=scale/m.aspect;
  return {rect:[.5+(b.x-b.w/2)*w,.5-(b.y+b.h/2)*scale,
    .5+(b.x+b.w/2)*w,.5-(b.y-b.h/2)*scale],height:b.h*scale};
}
function satisfies(a,rect){return a.every((v,i)=>i<2?v>=rect[i]-edgeTol:v<=rect[i]+edgeTol);}
function rateBound(m,a,b){
  const delta=Math.abs(b.factor-a.factor)/(b.atS-a.atS),envelope={travelMps:0,zoomStopsS:0};
  if(delta===0)return envelope;
  const inverseDerivative=d=>m.originFactor*(d+m.g)**2*Math.sqrt(d*d-m.r*m.r)/(m.g*d+m.r*m.r);
  const lensDerivative=d=>d/(Math.LN2*(d*d-m.r*m.r));
  function maxEase(lo,hi) {
    if(m.ease==='linear')return 1;
    const u=clamp(.5,lo,hi);return 6*u*(1-u);
  }
  // dd/dfactor increases with camera distance; d(log focal)/dd
  // decreases. On each interval their product is safely bounded by
  // taking opposite endpoints, with exact smoothstep rate extrema.
  for(let i=0;i<24;i++){
    const s=i/24,t=(i+1)/24,e=u=>m.ease==='linear'?u:u*u*(3-2*u);
    const ds=invert(m,tr(a.factor,b.factor,e(s))),dt=invert(m,tr(a.factor,b.factor,e(t))),
      lo=Math.min(ds,dt),hi=Math.max(ds,dt),speed=delta*maxEase(s,t)*inverseDerivative(hi);
    envelope.travelMps=Math.max(envelope.travelMps,speed);
    envelope.zoomStopsS=Math.max(envelope.zoomStopsS,speed*lensDerivative(lo));
  }
  return envelope;
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('dollyZoom: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function names(x,lo,hi,label){
    const o=fields(x,null,label),ids=Object.keys(o).sort();
    need(num(ids.length,lo,hi)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+lo+'..'+hi+' distinct simple names');
    return {o,ids};
  }
  function xyz(v,lim,label){need(tuple(v,3,-lim,lim),label+' needs bounded XYZ');return copy(v);}
  function rect(v,label){
    need(tuple(v,4,0,1),label+' needs normalized [left,top,right,bottom]');
    const a=copy(v);need(a[0]<a[2]&&a[1]<a[3],label+' safe box must be increasing');return a;
  }
  function ordered(v,lo,hi,label) {
    need(tuple(v,2,lo,hi),label+' must give bounded min/max');
    const a=copy(v);need(a[0]<=a[1],label+' min must not exceed max');return a;
  }
  function solve(input){
    const {opening,hero,layers,driver,keys,travelRangeM,fovRangeDeg=[10,130],ease='smooth',maxTravelMps,maxZoomStopsS,
      blockers={},clearanceM=0,heroSight=true}=fields(input,['opening','hero','layers','driver','keys','travelRangeM','fovRangeDeg','ease',
      'maxTravelMps','maxZoomStopsS','blockers','clearanceM','heroSight'],'solve');
    const {pos:p,fov,aspect,rollDeg=0}=fields(opening,['pos','fov','aspect','rollDeg'],'opening'),
      {pos:x,radiusM:r,safe=[.05,.05,.95,.95]}=fields(hero,['pos','radiusM','safe'],'hero');
    need(num(fov,10,130)&&num(rollDeg,-180,180)&&num(aspect,.4,4)&&num(r,.01,30),'need bounded lens, aspect and positive hero radius');
    need((ease==='linear'||ease==='smooth')&&typeof heroSight==='boolean'&&num(clearanceM,0,10)&&
      (maxTravelMps===undefined||num(maxTravelMps,.001,10000))&&(maxZoomStopsS===undefined||num(maxZoomStopsS,.001,10000)),
      'invalid ease, clearance or rate bound');
    const pos=xyz(p,10000,'opening pos'),aim=xyz(x,10000,'hero pos'),axis=sub(aim,pos),d0=norm(axis);
    const block=(reason,witness,extra={})=>({...flags,state:'blocked',reason,witness,...extra});
    if(d0-r<.05||d0+r>500)return block('opening-depth',{distanceM:d0});
    const rt=rect(safe,'hero'),h0=Math.hypot(axis[0],axis[1]),
      rotDeg=[Math.atan2(axis[2],h0)/rad,rollDeg,h0<1e-9?0:Math.atan2(-axis[0],axis[1])/rad],
      basis={pos:aim,...axesFromRotation(rotDeg)},F=basis.forward,heroHeight=r/(Math.sqrt(d0*d0-r*r)*tanF(fov)),
      heroRect=[.5-heroHeight/(2*aspect),.5-heroHeight/2,.5+heroHeight/(2*aspect),.5+heroHeight/2];
    if(!satisfies(heroRect,rt))return block('hero-frame',{heroRect});
    const q=names(layers,1,8,'layers');
    need(q.ids.includes(driver),'driver must name a declared background layer');
    const B=values(q.ids,id=>{
      const {pos,sizeM,safe=[0,0,1,1],heightRange=[0,1]}=fields(q.o[id],['pos','sizeM','safe','heightRange'],id+' layer');
      need(tuple(sizeM,2,.001,250),id+' needs positive bounded sizeM');
      const [x,gap,y]=toLocal(basis,xyz(pos,10000,id+' pos')),[w,h]=copy(sizeM);
      need(gap>.0001,id+' must lie strictly behind the hero plane');
      return {id,x,y,gap,w,h,safe:rect(safe,id),height:ordered(heightRange,0,4,id+' heightRange')};
    });
    const depth=ordered(travelRangeM,.05,500,'travelRangeM'),fovRange=ordered(fovRangeDeg,10,130,'fovRangeDeg');
    const fd=v=>Math.hypot(r,r/(heroHeight*tanF(v)));
    depth[0]=Math.max(depth[0],r+.05,fd(fovRange[1]));
    depth[1]=Math.min(depth[1],500-r,fd(fovRange[0]),...q.ids.map(k=>500-B[k].gap));
    if(depth[0]>depth[1]+edgeTol||d0<depth[0]-edgeTol||d0>depth[1]+edgeTol)
      return block('opening-outside-range',{distanceM:d0,depth,fov});
    const g=B[driver].gap,originFactor=raw(d0,r,g),factorRange=depth.map(d=>raw(d,r,g)/originFactor);
    const m={r,aim,F,rotDeg,aspect,d0,heroHeight,heroRect,B,roles:q.ids,driver,g,originFactor,depth,fovRange,ease};
    need(range(keys,2,16),'need 2..16 curve keys');
    let last=-1;
    const K=copy(keys).map((a,i)=>{
      const {atS,factor}=fields(a,['atS','factor'],'curve key');
      need(num(atS,0,120)&&(i===0?atS===0&&factor===1:atS>last)&&num(factor,.02,20),
        'curve must start at 0s, factor 1, then strictly increase in time with bounded factors');
      last=atS;
      return {atS,factor};
    });
    const frames=[];
    for(const k of K){
      const f=k.factor;
      if(f<factorRange[0]-edgeTol||f>factorRange[1]+edgeTol)
        return block('background-scale-unreachable',{...k,factorRange},{factorRange});
      const d=invert(m,f);
      for(const id of q.ids) {
        const a=layer(m,B[id],d),b=B[id];
        if(!satisfies(a.rect,b.safe)||a.height<b.height[0]-edgeTol||a.height>b.height[1]+edgeTol)
          return block('layer-frame',{...k,layer:id,rect:a.rect,height:a.height},{factorRange});
      }
      frames.push({...k,distanceM:d,fov:preciseFov(m,d)});
    }
    const bb=names(blockers,0,12,'blockers');
    const boxes=bb.ids.map(id=>{
      const b=fields(bb.o[id],['min','max','frame'],id+' blocker'),o=fields(b.frame,['pos','rot'],id+' frame');
      const min=xyz(b.min,100,id+' min'),max=xyz(b.max,100,id+' max');
      need(min.every((v,j)=>max[j]-v>=.001),id+' needs increasing local box extents');
      return {id,min,max,frame:{pos:xyz(o.pos,10000,id+' pos'),...axesFromRotation(xyz(o.rot,360,id+' rot'))}};
    });
    const near=Math.min(...frames.map(k=>k.distanceM)),far=Math.max(...frames.map(k=>k.distanceM)),
      toward=shift(aim,F,-near),away=shift(aim,F,-far);
    for(const b of boxes){
      const hit=barrier(toward,away,b,clearanceM);
      if(hit)return block('camera-path',{blocker:b.id,fraction:hit},{factorRange});
      if(heroSight){
        const blocked=barrier(away,aim,b,r);
        if(blocked)return block('hero-sight-envelope',{blocker:b.id,fraction:blocked},{factorRange});
      }
    }
    const segments=[];
    for(let i=1;i<K.length;i++) {
      const bound=rateBound(m,K[i-1],K[i]),p={fromS:K[i-1].atS,toS:K[i].atS,upperRate:bound};
      if(maxTravelMps!==undefined&&bound.travelMps>maxTravelMps+edgeTol)
        return block('travel-rate-bound',{...p,limit:maxTravelMps},{factorRange});
      if(maxZoomStopsS!==undefined&&bound.zoomStopsS>maxZoomStopsS+edgeTol)
        return block('zoom-rate-bound',{...p,limit:maxZoomStopsS},{factorRange});
      segments.push(p);
    }
    const out={...flags,state:'planned',keys:frames,segments,durationS:last,driver,clearanceM,heroSight,factorRange:[...factorRange],
      hero:{height:heroHeight,rect:[...heroRect]},rangeM:[near,far]};
    saved.set(out,{m,K});return out;
  }

  function frame(original,atS){
    const r=saved.get(original);need(r,'frame requires the original successful dollyZoom solve');
    const {m,K}=r;need(num(atS,0,K.at(-1).atS),'atS outside authored interval');
    const i=K.findIndex(a=>a.atS>=atS),b=K[i],a=K[Math.max(0,i-1)],u=i===0?0:(atS-a.atS)/(b.atS-a.atS),
      e=m.ease==='linear'?u:u*u*(3-2*u),factor=tr(a.factor,b.factor,e),d=invert(m,factor);
    return {...flags,state:'modeled',atS,factor,distanceM:d,view:{pos:shift(m.aim,m.F,-d),rotDeg:[...m.rotDeg],fov:preciseFov(m,d)},
      hero:{height:m.heroHeight,rect:[...m.heroRect]},layers:values(m.roles,id=>layer(m,m.B[id],d))};
  }
  return {globals:{dollyZoom:{solve,frame}}};
}
