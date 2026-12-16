// Geometric one-bounce reflection previsualization. No game, mirror material,
// render pipeline, camera acquisition or world occlusion test.
import { isProxy } from 'node:util/types';
import { axesFromRotation, obbCorners } from './spatial.mjs';

const ex='const bust={min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[1,-2,1],rot:[0,0,0]}}; return reflection.plan({mirror:{center:[0,6,1],right:[1,0,0],up:[0,0,1],sizeM:[3,2]},subjects:{bust},views:[{id:"reflection",pos:[0,0,1],target:[0,6,1],fov:48}],goals:[{id:"reflection-only",role:"bust",minReflected:.9,maxDirect:0}]});';
export const api=[{
  name:'reflection.plan', sig:'reflection.plan({mirror,subjects,views,goals,margin=0.05,inspect?})',
  returns:'{state:"planned"|"blocked",source:"supplied",chosen,candidates,inspection?,visibility:null,reflectivityConfirmed:null,executed:false}',
  tags:['mirror composition','reflection','finite aperture','optical previsualization','virtual subject','reflection-only','camera framing'],
  summary:'Offline. Project supplied oriented boxes through an authored finite planar mirror in up to eight camera views. Clip virtual silhouettes by the actual aperture and safe frame; compare direct framing separately. Set reflected coverage/size/region and pair overlap limits. No renderer, material reflectivity, camera move, occlusion, or gameplay observation. See docs/reflection-plan.md.',
  example:ex,
}];

const eps=1e-8, near=.05;
const num=(n,a,b)=>Number.isFinite(n) && n>=a && n<=b;
const vec=(v,n,a=-1e5,b=1e5)=>Array.isArray(v) && v.length===n && v.every(x=>num(x,a,b));
const id=x=>typeof x==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(x);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=x=>Math.hypot(...x);
const unit=x=>x.map(n=>n/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const round=n=>+n.toFixed(5);
const rect=([l,t,r,b])=>[[l,t],[r,t],[r,b],[l,b]];

function copy(input,need) {
  let left=2850;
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

function hull(points) {
  const sorted=[...points].sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  function chain(ps) {
    const out=[];
    for(const p of ps) {
      while(out.length>=2 && side(out.at(-2),out.at(-1),p)<=eps)out.pop();
      out.push(p);
    }
    return out.slice(0,-1);
  }
  return [...chain(sorted),...chain(sorted.reverse())];
}
function area(p) {
  let a=0;
  for(let i=2;i<p.length;i++)a+=side(p[0],p[i-1],p[i])/2;
  return Math.abs(a);
}
function clip(subject,by) {
  if(area(subject)<=eps || area(by)<=eps)return [];
  let p=subject;
  for(const [k,a] of by.entries()) {
    if(!p.length)return [];
    const b=by[(k+1)%by.length], next=[];
    for(const [i,u] of p.entries()) {
      const v=p[(i+1)%p.length], c=side(a,b,u), d=side(a,b,v);
      if((c<0)!==(d<0)) {
        const f=c/(c-d);
        next.push(u.map((x,j)=>x+f*(v[j]-x)));
      }
      if(d>=0)next.push(v);
    }
    p=next;
  }
  return area(p)>eps?hull(p):[];
}
const clampedRatio=(a,b)=>Math.max(0,Math.min(1,a/b));

export function planReflection(input,GtaError=Error) {
  const need=(ok,why)=>{ if(!ok) throw new GtaError('reflection.plan: '+why); };
  const fields=(o,ks,where)=>need(record(o) && Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const spec=copy(input,need);
  fields(spec,['mirror','subjects','views','goals','margin','inspect'],'spec');
  const {mirror,subjects,views,goals,margin=.05,inspect}=spec;
  fields(mirror,['center','right','up','sizeM'],'mirror');
  const {center,right,up,sizeM}=mirror;
  need(vec(center,3) && vec(right,3) && vec(up,3) && vec(sizeM,2,.05,30),'mirror needs center, two axes and width/height');
  need(Math.abs(norm(right)-1)<1e-6 && Math.abs(norm(up)-1)<1e-6 && Math.abs(dot(right,up))<1e-6,
    'mirror right/up must be perpendicular unit vectors');
  const axis=unit(right), normal=unit(cross(axis,up)), rise=cross(normal,axis);
  const local=p=>{const x=sub(p,center);return [dot(x,axis),dot(x,rise),dot(x,normal)];};
  const dist=p=>dot(sub(p,center),normal);
  const half=sizeM.map(x=>x/2);
  const window=rect([-half[0],-half[1],half[0],half[1]]).map(([x,y])=>center.map((p,i)=>p+x*axis[i]+y*rise[i]));
  need(num(margin,0,.4),'margin must be 0..0.4');
  const safe=rect([margin,margin,1-margin,1-margin]);

  need(record(subjects) && Object.keys(subjects).length>=1 && Object.keys(subjects).length<=6,'use 1–6 named subjects');
  const boxes=new Map();
  for(const [role,b] of Object.entries(subjects)) {
    need(id(role),'subject IDs must be short lowercase labels');
    fields(b,['min','max','frame'],'subject');
    fields(b.frame,['pos','rot'],'subject frame');
    need(vec(b.min,3,-50,50) && vec(b.max,3,-50,50) && b.min.every((x,k)=>b.max[k]-x>=.005) &&
      vec(b.frame.pos,3) && vec(b.frame.rot,3,-360,360),'subject needs model-local min/max and finite world pos/rot');
    const corners=obbCorners({pos:b.frame.pos,...axesFromRotation(b.frame.rot)},b.min,b.max);
    const ds=corners.map(dist), minimum=Math.min(...ds), maximum=Math.max(...ds);
    const virtual=corners.map((p,j)=>p.map((x,i)=>x-2*ds[j]*normal[i]));
    const average=virtual[0].map((_,k)=>virtual.reduce((n,p)=>n+p[k],0)/virtual.length);
    boxes.set(role,{corners,virtual,average,minimum,maximum});
  }

  need(Array.isArray(views) && views.length>=1 && views.length<=8,'use 1–8 camera views');
  const viewIds=new Set();
  const cameras=views.map(v=>{
    fields(v,['id','pos','target','fov','aspect','up'],'camera');
    need(id(v.id) && !viewIds.has(v.id) && vec(v.pos,3) && vec(v.target,3) && num(v.fov,10,130),
      'view needs a distinct ID, look-at pose and vertical FOV');
    viewIds.add(v.id);
    const {aspect=16/9,up=[0,0,1]}=v;
    need(num(aspect,.25,4) && vec(up,3,-10,10) && norm(up)>near && norm(sub(v.target,v.pos))>near,'invalid view aspect or axes');
    const forward=unit(sub(v.target,v.pos)), r=cross(forward,unit(up));
    need(norm(r)>.005,'view up is parallel to forward; supply an explicit up vector');
    const sideways=unit(r), upwards=cross(sideways,forward), ty=Math.tan(v.fov*Math.PI/360);
    return {id:v.id,pos:v.pos,forward,sideways,upwards,ty,tx:ty*aspect};
  });
  need(inspect===undefined || viewIds.has(inspect),'inspect must name a candidate view');

  need(Array.isArray(goals) && goals.length>=1 && goals.length<=16,'use 1–16 explicit reflection or overlap goals');
  const ids=new Set();
  const checks=goals.map(g=>{
    need(record(g) && id(g.id) && !ids.has(g.id),'goal IDs must be distinct short labels'); ids.add(g.id);
    if(Object.hasOwn(g,'pair')) {
      fields(g,['id','pair','maxOverlap'],'pair goal');
      need(Array.isArray(g.pair) && g.pair.length===2 && g.pair.every(role=>boxes.has(role)) &&
        g.pair[0]!==g.pair[1] && num(g.maxOverlap,0,1),'pair goal needs two distinct roles and maxOverlap 0..1');
      return {id:g.id,test:reports=>{
        const shapes=g.pair.map(role=>reports.get(role).reflected);
        if(shapes.some(s=>!s || area(s)<=eps))return {state:'unresolved',reason:'no-two-reflected-shapes'};
        const fraction=clampedRatio(area(clip(...shapes)),Math.min(...shapes.map(area)));
        return {state:fraction>g.maxOverlap+eps?'misses':'fits',overlap:round(fraction),slack:g.maxOverlap-fraction};
      }};
    }
    fields(g,['id','role','minReflected','minFrameArea','maxDirect','region','minInRegion'],'subject goal');
    need(boxes.has(g.role),'goal needs an existing subject role');
    const {minReflected,minFrameArea,maxDirect,region,minInRegion}=g;
    need([minReflected,minFrameArea,maxDirect,minInRegion].every(x=>x===undefined || num(x,0,1)),
      'fractional limits must be 0..1');
    need(minReflected!==undefined || minFrameArea!==undefined || maxDirect!==undefined || region!==undefined,
      'choose at least one reflected, direct or region limit');
    need(minInRegion===undefined || region!==undefined,'minInRegion needs a rectangle');
    if(region!==undefined)need(vec(region,4,0,1) && region[0]<region[2] && region[1]<region[3],'region must be nonempty normalized [left,top,right,bottom]');
    return {id:g.id,test:reports=>{
      const s=reports.get(g.role), limits=[], readings={};
      const missing=[];
      function lower(k,v,b) {
        if(b===undefined)return;
        readings[k]=v===null?null:round(v);
        if(v===null)missing.push(k);
        else limits.push(v-b);
      }
      lower('reflectedFraction',s.reflectedFraction,minReflected);
      lower('frameArea',s.frameArea,minFrameArea);
      if(maxDirect!==undefined) {
        readings.directFraction=s.directFraction===null?null:round(s.directFraction);
        if(s.directFraction===null)missing.push('directFraction');else limits.push(maxDirect-s.directFraction);
      }
      if(region!==undefined) {
        const part=s.reflected && s.frameArea>eps?clampedRatio(area(clip(s.reflected,rect(region))),s.frameArea):null;
        lower('inRegion',part,minInRegion??1);
      }
      const slack=limits.length?Math.min(...limits):null;
      return {state:slack!==null && slack<-eps?'misses':missing.length?'unresolved':'fits',...readings,...(missing.length&&{missing}),slack};
    }};
  });

  function projected(camera,corners) {
    const shifted=corners.map(p=>sub(p,camera.pos)), depths=shifted.map(q=>dot(q,camera.forward));
    if(Math.max(...depths)<=0)return {state:'behind-view',poly:[]};
    if(Math.min(...depths)<=near)return {state:'near-plane',poly:null};
    const poly=hull(shifted.map((q,j)=>[.5+dot(q,camera.sideways)/(2*depths[j]*camera.tx),
      .5-dot(q,camera.upwards)/(2*depths[j]*camera.ty)]));
    if(area(poly)<=eps)return {state:'degenerate',poly:null};
    return {state:'projected',poly};
  }

  function examine(camera) {
    const d=dist(camera.pos);
    if(d<=near)return {state:'unresolved',reason:'camera-not-on-front-of-mirror'};
    const aperture=projected(camera,window);
    if(!aperture.poly)return {state:'unresolved',reason:'unresolved-mirror-aperture'};
    const port=clip(aperture.poly,safe);
    if(!port.length)return {state:'misses',reason:'mirror-outside-safe-frame'};
    const reports=new Map();
    for(const [role,b] of boxes) {
      const direct=projected(camera,b.corners), directPart=direct.poly&&clip(direct.poly,safe), dr=direct.poly===null?null:
        direct.poly.length?clampedRatio(area(directPart),area(direct.poly)):0;
      let state, reflected, rr, fArea, mark=null;
      if(b.maximum<=0) {state='subject-behind-mirror';reflected=[];rr=0;fArea=0;}
      else if(b.minimum<=.02) {state='subject-crosses-or-touches-mirror';reflected=null;rr=null;fArea=null;}
      else {
        const image=projected(camera,b.virtual);
        reflected=image.poly&&clip(image.poly,port);
        fArea=reflected && area(reflected);
        rr=image.poly===null?null:image.poly.length?clampedRatio(fArea,area(image.poly)):0;
        state=fArea>eps?'projected-reflection':image.poly?'outside-aperture':image.state;
        if(fArea>eps) {
          const aim=local(b.average), cameraUV=local(camera.pos), t=d/(d-aim[2]);
          const hit=cameraUV.map((v,k)=>v+t*(aim[k]-v));
          mark={uvM:hit.slice(0,2).map(round),inside:hit.slice(0,2).every((x,k)=>Math.abs(x)<=half[k]+eps)};
        }
      }
      reports.set(role,{role,state,reflected,reflectedFraction:rr,frameArea:fArea,directFraction:dr,directState:direct.state,centerRay:mark});
    }
    const requirements=checks.map(g=>({id:g.id,...g.test(reports)}));
    const state=requirements.some(g=>g.state==='misses')?'misses':requirements.some(g=>g.state==='unresolved')?'unresolved':'fits-model';
    const minSlack=Math.min(...requirements.map(g=>g.slack??0));
    return {state,minSlack,requirements,mirrorRegion:port.map(v=>v.map(round)),roles:[...reports.values()].map(s=>({
      role:s.role,state:s.state,reflectedFraction:s.reflectedFraction===null?null:round(s.reflectedFraction),
      frameArea:s.frameArea===null?null:round(s.frameArea),directFraction:s.directFraction===null?null:round(s.directFraction),
      directState:s.directState,outline:s.reflected?.map(p=>p.map(round))??null,centerRay:s.centerRay,
    }))};
  }

  const readings=cameras.map(v=>({id:v.id,...examine(v)}));
  const viable=readings.filter(x=>x.state==='fits-model').sort((a,b)=>b.minSlack-a.minSlack);
  const chosen=viable[0]?.id??null;
  const detail=readings.find(x=>x.id===(inspect??chosen));
  return {
    state:chosen?'planned':'blocked',source:'supplied',executed:false,chosen,viable:viable.map(x=>x.id),
    visibility:null,reflectivityConfirmed:null,
    candidates:readings.map(({id,state,reason,requirements})=>({id,state,...(reason&&{reason}),
      ...(requirements&&{failed:requirements.filter(m=>m.state==='misses').map(m=>m.id),
        unresolved:requirements.filter(m=>m.state==='unresolved').map(m=>m.id)})})),
    inspection:detail??null,
    limits:[
      'One ideal planar specular bounce in supplied box geometry; safe-frame and mirror-aperture clipping, not captured pixels.',
      'Direct and reflected framing are independent. Obstacles, mesh, screen material, real reflection support, actual visibility and rendering are not checked.',
    ],
  };
}

export function install({GtaError}) {
  return {globals:{reflection:{plan:spec=>planReflection(spec,GtaError)}}};
}
