// Ideal refractive planar geometry; no assets, game, material or pixels.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners} from './spatial.mjs';
import {renderRefractionProxy} from '../refraction_proxy.mjs';

const tags=['refractive window','flat glass','water interface','Snell','apparent shift','optical framing','offline'];
export const api=[{
  name:'refractionStage.plan',
  sig:'refractionStage.plan({interface,views,targets,goals?,marginPx?})',
  returns:'{state,chosen,candidates,geometry,visualConfirmed:null,executed:false}',
  required:['state','chosen','candidates','visualConfirmed','executed'],
  tags,
  summary:'Offline: find the exact ideal ray from each authored camera to a fixed target across a finite planar interface or two parallel pane faces. Check separate apertures, apparent pixel shift, edge reserve and framing goals. Not a game, camera, material or renderer action. See docs/refraction-stage.md.',
  example:'return refractionStage.plan({interface:{origin:[0,0,0],normal:[0,1,0],rightHint:[1,0,0],sizeM:[6,5],nearIOR:1,farIOR:1.33},views,targets})',
},{
  name:'refractionStage.inspect',
  sig:'refractionStage.inspect(original,viewId,targetId)',
  returns:'{state,entry?,exit?,incidentDeg?,emergentDeg?,pixel?,straightPx?,shiftPx?,visualConfirmed:null}',
  required:['state','visualConfirmed','executed'],
  tags,
  summary:'Show modeled surface ports, angles, optical and geometric distance, and lens shift for a particular authored look. Available even for blocked candidates; no material or visual verification.',
  example:'const p=refractionStage.plan(spec); return refractionStage.inspect(p,"hero","lamp")',
},{
  name:'refractionStage.trace',
  sig:'refractionStage.trace(original,{view,pixel,farDepthM})',
  returns:'{state,entry?,exit?,point?,reason?,visualConfirmed:null,executed:false}',
  required:['state','visualConfirmed','executed'],
  tags,
  summary:'Trace the inverse calibrated pixel ray through the same bounded faces to an authored far-side axial plane. Refuse backward, edge, aperture or total-internal-reflection cases without guessing a destination. Can independently reproject a planned ray.',
  example:'const r=refractionStage.inspect(p,"hero","lamp"); return refractionStage.trace(p,{view:"hero",pixel:r.pixel,farDepthM:3})',
},{
  name:'refractionStage.preview',
  sig:'refractionStage.preview(original,{view?,boxes,width?,height?,compareMatched=true,focus?,attach=true})',
  returns:'{state:"proxy_rendered",review,order,visualConfirmed:null,worldClearance:null}',
  required:['state','review','order','visualConfirmed'],
  tags:[...tags,'split-level proxy','depth order','finite interface coverage'],
  summary:'Offline. Rasterize declared opaque boxes before and after the same finite refracting interface, resolving the nearest hit across both media and identifying clipped or internally reflected paths. Optional matched-index comparison preserves both apertures. No capture, material or game evidence. See docs/refraction-preview.md.',
  example:'return refractionStage.preview(p,{view:"hero",boxes:{lamp:{pos:[2,5,1],min:[-.2,-.18,-.3],max:[.2,.18,.3]}},focus:["lamp"]})',
}];

const meta=()=>({source:'supplied-parallel-planar-refraction-model',visualConfirmed:null,worldClearance:null,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const rad=Math.PI/180;
const R=x=>Number(x.toFixed(7));
const RV=a=>a.map(R);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const norm=a=>Math.hypot(...a);
const unit=a=>mul(a,1/norm(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&(keys?keys.includes(k):named(k))&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function vec(v,d,cap,need,name) {
  const x=list(v,d,d,need,name);need(x.every(u=>num(u,-cap,cap)),'unbounded '+name);return x;
}
function orient(v,need,name){
  const n=vec(v,3,100,need,name);need(norm(n)>1e-6,'invalid '+name);return unit(n);
}
function face(raw,need){
  const a=rec(raw,['origin','normal','rightHint','sizeM','edgeM','thicknessM','exitSizeM','exitOffsetM','nearIOR','paneIOR','farIOR'],11,need,'interface');
  const {edgeM=.025,thicknessM=0,nearIOR=1,paneIOR=1.5,farIOR=1.333}=a;
  const origin=vec(a.origin,3,100000,need,'interface origin'),N=orient(a.normal,need,'interface normal'),
    right=orient(a.rightHint,need,'interface right hint'),u=sub(right,mul(N,dot(right,N)));
  need(norm(u)>1e-5,'interface right hint cannot be parallel to normal');
  const U=unit(u),V=cross(N,U),size=list(a.sizeM,2,2,need,'entry aperture'),
    exit=a.exitSizeM===undefined?[...size]:list(a.exitSizeM,2,2,need,'exit aperture'),
    offset=a.exitOffsetM===undefined?[0,0]:vec(a.exitOffsetM,2,60,need,'exit aperture shift');
  need((thicknessM===0||num(thicknessM,.003,8))&&[nearIOR,paneIOR,farIOR].every(v=>num(v,1,2.7))&&
    [...size,...exit].every(v=>num(v,.05,60))&&num(edgeM,0,2)&&[...size,...exit].every(x=>x>edgeM*2),
    'invalid aperture sizes, index, thickness or edge reserve');
  need(thicknessM>0||(a.exitSizeM===undefined&&a.exitOffsetM===undefined&&a.paneIOR===undefined),
    'separate exit aperture and pane index need a nonzero thickness');
  return {origin,N,U,V,size,exit,offset,edgeM,d:thicknessM,nearIOR,paneIOR,farIOR};
}
function view(raw,need){
  const q=rec(raw,['pos','rotDeg','imageSize','fov','intrinsics'],5,need,'view');
  const pos=vec(q.pos,3,100000,need,'view position'),rot=vec(q.rotDeg,3,3600,need,'view rotation'),
    [w,h]=list(q.imageSize,2,2,need,'view image size');
  need(int(w,16,16384)&&int(h,16,16384)&&(q.fov===undefined)!==(q.intrinsics===undefined),
    'use a 16–16384 pixel image and either vertical fov or intrinsics');
  let fx,fy,cx,cy;
  if(q.intrinsics===undefined){
    need(num(q.fov,8,145),'invalid vertical FOV');
    fx=fy=h/(2*Math.tan(q.fov*rad/2));cx=w/2;cy=h/2;
  }else{
    [fx,fy,cx,cy]=list(q.intrinsics,4,4,need,'view intrinsics');
    need(num(fx,5,100000)&&num(fy,5,100000)&&num(cx,-w,2*w)&&num(cy,-h,2*h),'invalid [fx,fy,cx,cy]');
  }
  return {...axesFromRotation(rot),pos,w,h,fx,fy,cx,cy};
}
const local=(P,x)=>{const a=sub(x,P.origin);return [dot(a,P.U),dot(a,P.V),dot(a,P.N)];};
const world=(P,[x,y,z])=>add(P.origin,add(mul(P.U,x),add(mul(P.V,y),mul(P.N,z))));
function screen(c,q){
  const d=sub(q,c.pos),f=dot(d,c.forward);
  return f>.005?[c.cx+c.fx*dot(d,c.right)/f,c.cy-c.fy*dot(d,c.up)/f]:null;
}
function aperture(P,q,r,entryOnly=false){
  const entryClear=Math.min(...P.size.map((a,i)=>a*.5-Math.abs(q[i])));
  const exitClear=P.d&&!entryOnly?Math.min(...P.exit.map((a,i)=>a*.5-Math.abs(r[i]-P.offset[i]))):entryClear;
  const clear=Math.min(entryClear,exitClear);
  const state=clear<-1e-9?'aperture_miss':clear<P.edgeM-1e-9||clear<=1e-9?'near_aperture_edge':'inside_windows';
  return {state,entryClearM:R(entryClear),exitClearM:R(exitClear),limiting:entryClear<=exitClear?'entry':'exit'};
}
const tan=(n,b)=>b/Math.sqrt((n-b)*(n+b));
function refracted(P,c,target,margin){
  const A=local(P,c.pos),B=local(P,target),L0=-A[2],L2=B[2]-P.d;
  if(L0<.01)return {state:'camera_not_in_near_medium'};
  if(L2<.01)return {state:'target_not_in_far_medium'};
  const delta=[B[0]-A[0],B[1]-A[1]],lateral=norm(delta);
  if(lateral>1200||L0>800||L2>800)return {state:'path_outside_model_range'};
  const rays=[{len:L0,n:P.nearIOR},...(P.d?[{len:P.d,n:P.paneIOR}]:[]),{len:L2,n:P.farIOR}];
  let b=0;
  if(lateral>1e-10){
    let lo=0,high=Math.min(...rays.map(x=>x.n))*(1-2e-15);
    const distance=b=>rays.reduce((n,q)=>n+q.len*tan(q.n,b),0);
    if(distance(high)<lateral)return {state:'path_near_critical_unresolved'};
    for(let i=0;i<80;i++){
      const m=(lo+high)*.5;
      if(distance(m)<lateral)lo=m;else high=m;
    }
    b=(lo+high)*.5;
    if(Math.abs(distance(b)-lateral)>Math.max(1e-8,lateral*1e-9))
      return {state:'path_near_critical_unresolved'};
  }
  const along=lateral>0?mul(delta,1/lateral):[0,0],
    enter=add(A.slice(0,2),mul(along,L0*tan(P.nearIOR,b))),
    leave=P.d?add(enter,mul(along,P.d*tan(P.paneIOR,b))):enter;
  const E=world(P,[...enter,0]),X=world(P,[...leave,P.d]),p=screen(c,E),straight=screen(c,target);
  const a=aperture(P,enter,leave),transit=a.state;
  const state=transit!=='inside_windows'?transit:!p?'behind_camera':
    p[0]<margin||p[1]<margin||p[0]>c.w-margin||p[1]>c.h-margin?'out_of_frame':'predicted';
  const geom=rays.reduce((n,q)=>n+q.len*Math.hypot(1,tan(q.n,b)),0);
  const optical=rays.reduce((n,q)=>n+q.n*q.len*Math.hypot(1,tan(q.n,b)),0);
  return {state,entry:RV(E),exit:RV(X),entryUV:RV(enter),exitUV:RV(leave),farDepthM:R(L2),
    pixel:p&&RV(p),straightPx:straight&&RV(straight),shiftPx:p&&straight?R(norm(sub(p,straight))):null,
    signedShiftPx:p&&straight?RV(sub(p,straight)):null,incidentDeg:R(Math.asin(b/P.nearIOR)/rad),
    emergentDeg:R(Math.asin(b/P.farIOR)/rad),opticalM:R(optical),geometricM:R(geom),
    aperture:{entryClearM:a.entryClearM,exitClearM:a.exitClearM,limiting:a.limiting}};
}
// The unrounded transport is shared by the public inverse and depth renderer.
// Preserve the incident segment even when transmission is refused.
function transport(P,v,pixel,matched=false,A=local(P,v.pos)){
  const ray=unit(add(v.forward,add(mul(v.right,(pixel[0]-v.cx)/v.fx),mul(v.up,(v.cy-pixel[1])/v.fy))));
  const z=dot(ray,P.N),base={ray,preM:Infinity};
  if(A[2]>-.01)return {...base,reason:'camera_not_in_near_medium'};
  if(z<=1e-8)return {...base,reason:'backward_or_grazing_pixel_ray'};
  const nearIOR=P.nearIOR,paneIOR=matched?nearIOR:P.paneIOR,farIOR=matched?nearIOR:P.farIOR;
  const xy=[dot(ray,P.U),dot(ray,P.V)],lateral=norm(xy),b=nearIOR*lateral,n=P.d?paneIOR:farIOR;
  const along=lateral>0?mul(xy,1/lateral):[0,0],preM=-A[2]/z,
    entry=add(A.slice(0,2),mul(xy,preM)),E=world(P,[...entry,0]),pre={ray,preM,entry:E};
  const en=aperture(P,entry,entry,true);
  if(en.state!=='inside_windows')return {...pre,reason:en.state,limiting:'entry'};
  const failure=(value,stage,extra)=>b>value+1e-11?{...extra,reason:'total_internal_reflection',stage}:
      b>=value-1e-11?{...extra,reason:'critical_or_grazing',stage}:null;
  const first=failure(n,'entry',pre);
  if(first)return first;
  const xyz=P.d?add(entry,mul(along,P.d*tan(n,b))):entry,X=world(P,[...xyz,P.d]),a=aperture(P,entry,xyz),
    post={...pre,exit:X};
  if(a.state!=='inside_windows')return {...post,reason:a.state,limiting:a.limiting};
  const second=failure(farIOR,'exit',post);
  if(second)return second;
  const slope=tan(farIOR,b),dir=unit(add(P.N,add(mul(P.U,along[0]*slope),mul(P.V,along[1]*slope))));
  return {...post,dir,depthAtExit:preM+P.d*Math.hypot(1,tan(n,b)),xyz,along,slope,
    incidentDeg:Math.asin(b/nearIOR)/rad,emergentDeg:Math.asin(b/farIOR)/rad,clearM:[a.entryClearM,a.exitClearM]};
}
function trace(P,v,pixel,depth){
  const q=transport(P,v,pixel);
  if(q.reason)return {state:'unknown',reason:q.reason,
    ...(q.entry?{entry:RV(q.entry)}:{}),...(q.exit?{exit:RV(q.exit)}:{}),
    ...(q.limiting?{limiting:q.limiting}:{}),...(q.stage?{stage:q.stage}:{})};
  const J=add(q.xyz,mul(q.along,depth*q.slope)),p=world(P,[...J,P.d+depth]);
  return {state:'predicted',point:RV(p),entry:RV(q.entry),exit:RV(q.exit),farDepthM:depth,
    incidentDeg:R(q.incidentDeg),emergentDeg:R(q.emergentDeg),clearM:q.clearM};
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('refractionStage: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function plan(raw){
    const q=rec(raw,['interface','views','targets','goals','marginPx'],5,need,'plan'),P=face(q.interface,need),margin=q.marginPx??0;
    const cams=rec(q.views,null,6,need,'views'),targets=rec(q.targets,null,8,need,'targets');
    const vids=Object.keys(cams),tids=Object.keys(targets);
    need(vids.length&&tids.length&&num(margin,0,500),'supply views, targets and a bounded image margin');
    const V=Object.fromEntries(vids.map(k=>[k,view(cams[k],need)])),T=Object.fromEntries(tids.map(k=>[k,vec(targets[k],3,100000,need,'target position')]));
    need(Object.values(V).every(c=>margin*2<c.w&&margin*2<c.h),'image margin leaves no framed area');
    const G=q.goals===undefined?Object.fromEntries(tids.map(k=>[k,{}])):rec(q.goals,tids,8,need,'goals');
    const goals=Object.entries(G).map(([k,a])=>{
      const g=rec(a,['pixelRect','minShiftPx','maxShiftPx'],3,need,'target goal');
      const {minShiftPx=0,maxShiftPx=16384}=g;
      need(num(minShiftPx,0,16384)&&num(maxShiftPx,minShiftPx,16384),'invalid apparent shift guard');
      const r=g.pixelRect===undefined?null:list(g.pixelRect,4,4,need,'target pixel window');
      need(!r||r.every(x=>num(x,0,16384))&&r[0]<r[2]&&r[1]<r[3],'invalid target pixel window');
      return {id:k,minShiftPx,maxShiftPx,r};
    });
    need(goals.length>=1,'supply at least one target goal');
    const details=new Map(),candidates=vids.map(id=>{
      const c=V[id],rows=new Map(tids.map(k=>[k,refracted(P,c,T[k],margin)]));
      details.set(id,rows);
      const failures=[],terms=[];
      for(const g of goals){
        const a=rows.get(g.id);
        let reason;
        if(a.state!=='predicted')reason=a.state;
        else if(g.r&&(a.pixel[0]<g.r[0]||a.pixel[0]>g.r[2]||a.pixel[1]<g.r[1]||a.pixel[1]>g.r[3]))reason='outside_authored_pixel_region';
        else if(a.shiftPx===null&&(g.minShiftPx>0||g.maxShiftPx<16384))reason='straight_reference_unprojectable';
        else if(a.shiftPx!==null&&(a.shiftPx<g.minShiftPx||a.shiftPx>g.maxShiftPx))reason='apparent_shift_outside_goal';
        if(reason)failures.push({id:g.id,reason});
        else terms.push(Math.min(a.aperture.entryClearM,a.aperture.exitClearM));
      }
      return {id,state:failures.length?'blocked':'planned',failures,goalCount:goals.length,
        tightestApertureM:terms.length?Math.min(...terms):null};
    });
    const good=candidates.filter(q=>q.state==='planned').sort((a,b)=>b.tightestApertureM-a.tightestApertureM||vids.indexOf(a.id)-vids.indexOf(b.id));
    const a={...meta(),state:good.length?'planned':'blocked',chosen:good[0]?.id??null,candidates,
      geometry:{entrySizeM:[...P.size],thicknessM:P.d,exitSizeM:[...P.exit],exitOffsetM:[...P.offset],edgeM:P.edgeM,
        indices:P.d?[P.nearIOR,P.paneIOR,P.farIOR]:[P.nearIOR,P.farIOR]}};
    originals.set(a,{P,V,T,details,chosen:a.chosen,session:session()});return a;
  }
  function model(p){
    const m=p&&originals.get(p);
    need(m&&m.session===session(),'use the original optical plan from this script');return m;
  }
  function inspect(p,viewId,targetId){
    const m=model(p);
    need(named(viewId)&&named(targetId)&&m.details.has(viewId)&&m.details.get(viewId).has(targetId),'unknown view or target');
    return {...meta(),view:viewId,target:targetId,...structuredClone(m.details.get(viewId).get(targetId))};
  }
  function inverse(p,raw){
    const m=model(p),q=rec(raw,['view','pixel','farDepthM'],3,need,'trace'),
      px=list(q.pixel,2,2,need,'pixel');
    need(named(q.view)&&Object.hasOwn(m.V,q.view)&&num(q.farDepthM,.01,800),'invalid view or far-side axial depth');
    const c=m.V[q.view];
    need(num(px[0],0,c.w)&&num(px[1],0,c.h),'pixel outside declared image');
    return {...meta(),...trace(m.P,c,px,q.farDepthM)};
  }
  function preview(p,raw){
    const m=model(p),q=rec(raw,['view','boxes','width','height','compareMatched','focus','attach'],7,need,'preview'),
      id=q.view??m.chosen;
    need(named(id)&&Object.hasOwn(m.V,id),'preview needs an authored view');
    const c=m.V[id],A=local(m.P,c.pos);
    need(A[2]<=-.01,'preview camera must be in the authored near medium');
    const {width=192,height=Math.min(180,Math.max(48,Math.round(width*c.h/c.w))),compareMatched=true,attach=true}=q;
    need(int(width,64,320)&&int(height,48,180)&&typeof compareMatched==='boolean'&&typeof attach==='boolean',
      'invalid preview raster or switches');
    const byId=rec(q.boxes,null,12,need,'preview boxes'),keys=Object.keys(byId).sort();
    need(keys.length>=1&&new Set(keys.map(k=>k.toLowerCase())).size===keys.length,
      'preview needs 1..12 distinct proxy roles');
    const boxes=keys.map((role,i)=>{
      const x=rec(byId[role],['pos','rotDeg','min','max','colour'],5,need,role+' box'),pos=vec(x.pos,3,100000,need,role+' position'),
        frame={pos,...axesFromRotation(vec(x.rotDeg??[0,0,0],3,3600,need,role+' rotation'))},
        min=vec(x.min,3,100,need,role+' min'),max=vec(x.max,3,100,need,role+' max');
      need(min.every((v,k)=>max[k]-v>=.001),role+' needs increasing box axes of at least .001 m');
      need(x.colour===undefined||typeof x.colour==='string'&&/^#[a-f0-9]{6}$/i.test(x.colour),role+' colour must be #rrggbb');
      const sides=obbCorners(frame,min,max).map(a=>local(m.P,a)[2]);
      const near=sides.every(v=>v<-1e-7),far=sides.every(v=>v>m.P.d+1e-7);
      need(near||far,role+' intersects or occupies the modeled interface/pane; split wholly near/far proxies');
      return {id:role,i,frame,min,max,medium:near?'near':'far',colour:x.colour};
    });
    const focus=list(q.focus??keys.slice(0,4),0,4,need,'preview focus');
    need(new Set(focus).size===focus.length&&focus.every(k=>named(k)&&Object.hasOwn(byId,k)),'invalid preview focus IDs');
    const {frames,order,palette,diagnostic,sheet,viewport,png}=renderRefractionProxy({
      camera:c,boxes,width,height,compareMatched,focus,
      ray:(pixel,matched)=>transport(m.P,c,pixel,matched,A),makeImage:attach
    });
    let image=null,issue=null;
    if(attach){
      const o=session();need(Array.isArray(o?.images),'image attachment budget unavailable');
      if(o.images.length>=12)issue='attachment_count_budget';
      else {
        const data=png.toString('base64');
        if(o.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
        else {
          o.images.push({data,mimeType:'image/png',via:'supplied-proxy',
            note:'AUTEUR OFFLINE REFRACTION PROXY: opaque boxes and authored optics only; not game capture.'});
          image=o.images.length;
        }
      }
    }
    return {...meta(),source:'supplied-refracted-opaque-proxies',state:'proxy_rendered',view:id,order,
      review:{image,issue,frames,sheet,viewport,palette,diagnostic,focus,
        scope:'Finite source-pixel rays through authored windows and opaque boxes, max geometric path 500 m. No physical material, reflection image, capture or world evidence.'}};
  }
  return {globals:{refractionStage:{plan,inspect,trace:inverse,preview}}};
}
