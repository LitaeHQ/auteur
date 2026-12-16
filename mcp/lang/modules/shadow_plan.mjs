// Geometric lighting previsualization. Does not read the renderer or light a scene.
import { isProxy } from 'node:util/types';
import { axesFromRotation, obbCorners } from './spatial.mjs';

const ex='const box=(x,z)=>({min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[x,0,z],rot:[0,0,0]}}); return shadow.plan({receiver:{center:[0,0,0],right:[1,0,0],up:[0,1,0],sizeM:[12,12]},casters:{left:box(-1,1),right:box(1,2)},lights:[{id:"front",kind:"directional",direction:[0,0,-1]},{id:"raking",kind:"directional",direction:[-1,0,-1]}],goals:[{id:"join",overlap:["left","right"],areaM2:[.4,1]},{id:"control",clear:{rect:[1,-1,2,1]}}]});';
export const api=[{
  name:'shadow.plan', sig:'shadow.plan({receiver,casters,lights,goals,inspect?})',
  returns:'{state:"planned"|"blocked",source:"supplied",chosen,viable,candidates,inspection?,visualConfirmed:null,lightControl:null,executed:false}',
  tags:['shadow','lighting geometry','lighting test','overlap','silhouette','matte receiver','relight','control patch','sun angle'],
  summary:'Offline. Project supplied oriented boxes onto one bounded receiving plane under alternative point or directional lights. Choose a candidate whose modeled shadow areas, pair overlaps and protected control patches meet explicit limits. Output exact-in-model polygons and rejected conditions, never actual light control, world collision, colour, exposure or rendered shadow proof. See docs/shadow-plan.md.',
  example:ex,
}];

const eps=1e-8, maxCoord=1e5;
const n=(x,a,b)=>Number.isFinite(x) && x>=a && x<=b;
const key=x=>typeof x==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(x);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const vec=(x,k,a=-maxCoord,b=maxCoord)=>Array.isArray(x) && x.length===k && x.every(y=>n(y,a,b));
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const dot=(a,b)=>a.reduce((x,k,i)=>x+k*b[i],0);
const norm=x=>Math.hypot(...x);
const unit=x=>x.map(k=>k/norm(x));
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const round=n=>+n.toFixed(5);
const rectangle=([l,b,r,t])=>[[l,b],[r,b],[r,t],[l,t]];

function copy(input,need) {
  let left=3400;
  function clone(v,d) {
    need(--left>=0 && d<=9,'input too large or cyclic');
    if (v===null || Number.isFinite(v)) return v;
    if (typeof v==='string') { need(v.length<=40,'text fields are limited to 40 characters'); return v; }
    need(typeof v==='object' && v!==null && !isProxy(v),'expected plain data');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected a plain record');
    const ks=Reflect.ownKeys(v);
    if (arr) need(ks.pop()==='length' && ks.length===v.length && v.length<=24,'expected dense bounded arrays');
    const out=arr?[]:Object.create(null);
    for (const [i,k] of ks.entries()) {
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
    for (const p of ps) {
      while (out.length>=2 && side(out.at(-2),out.at(-1),p)<=eps) out.pop();
      out.push(p);
    }
    return out.slice(0,-1);
  }
  return [...chain(sorted),...chain(sorted.reverse())];
}

function area(poly) {
  if (poly.length<3) return 0;
  // Triangulate relative to a vertex, avoiding drift from a distant origin.
  let a=0;
  for (let i=2;i<poly.length;i++) a+=side(poly[0],poly[i-1],poly[i]);
  return Math.abs(a/2);
}

// Sutherland–Hodgman: both polygons are convex in receiver coordinates.
function clipped(subject,clipper) {
  if (area(subject)<=eps || area(clipper)<=eps) return [];
  let poly=subject;
  for (const [i,a] of clipper.entries()) {
    const b=clipper[(i+1)%clipper.length], next=[];
    if (!poly.length) return [];
    for (const [j,p] of poly.entries()) {
      const q=poly[(j+1)%poly.length], from=side(a,b,p), to=side(a,b,q);
      if ((from>=0)!==(to>=0)) {
        const f=from/(from-to);
        next.push(p.map((x,k)=>x+f*(q[k]-x)));
      }
      if (to>=0) next.push(q);
    }
    poly=next;
  }
  if (area(poly)<=eps) return [];
  return hull(poly);
}

function overlapArea(a,b) { return area(clipped(a,b)); }

export function planShadow(input,GtaError=Error) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError('shadow.plan: '+why); };
  const fields=(o,ks,where)=>need(record(o) && Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const spec=copy(input,need);
  fields(spec,['receiver','casters','lights','goals','inspect'],'spec');
  const {receiver,casters,lights,goals,inspect}=spec;
  fields(receiver,['center','right','up','sizeM'],'receiver');
  const {center,right,up,sizeM}=receiver;
  need(vec(center,3) && vec(right,3) && vec(up,3) && vec(sizeM,2,.05,1000),'receiver needs center, two axes and width/height');
  need(Math.abs(norm(right)-1)<1e-6 && Math.abs(norm(up)-1)<1e-6 && Math.abs(dot(right,up))<1e-6,
    'receiver axes must be perpendicular unit vectors');
  const r=unit(right), normal=unit(cross3(r,up)), u=cross3(normal,r);
  const local=p=>{const x=sub(p,center);return [dot(x,r),dot(x,u),dot(x,normal)];};
  const bounds=[-sizeM[0]/2,-sizeM[1]/2,sizeM[0]/2,sizeM[1]/2], patch=rectangle(bounds);

  need(record(casters) && Object.keys(casters).length>=1 && Object.keys(casters).length<=8,'use 1–8 named caster boxes');
  const boxes=new Map();
  for (const [id,b] of Object.entries(casters)) {
    need(key(id),'caster IDs must be short lowercase labels');
    fields(b,['min','max','frame'],'caster');
    fields(b.frame,['pos','rot'],'caster frame');
    need(vec(b.min,3,-100,100) && vec(b.max,3,-100,100) && b.min.every((x,k)=>b.max[k]-x>=.005) &&
      vec(b.frame.pos,3) && vec(b.frame.rot,3,-360,360),'caster needs model-local min/max and finite world pos/rot');
    const corners=obbCorners({pos:b.frame.pos,...axesFromRotation(b.frame.rot)},b.min,b.max).map(local);
    boxes.set(id,corners);
  }

  need(Array.isArray(lights) && lights.length>=1 && lights.length<=12,'use 1–12 candidate lights');
  const lightIds=new Set();
  const candidates=lights.map(l=>{
    fields(l,['id','kind','direction','pos'],'light');
    need(key(l.id) && !lightIds.has(l.id) && ['point','directional'].includes(l.kind),'candidate lights must be distinct point or directional declarations');
    lightIds.add(l.id);
    if (l.kind==='point') {
      need(vec(l.pos,3) && !Object.hasOwn(l,'direction'),'point light needs pos, not direction');
      return {id:l.id,point:local(l.pos)};
    }
    need(vec(l.direction,3,-1e3,1e3) && norm(l.direction)>.0001 && !Object.hasOwn(l,'pos'),'directional light needs a nonzero ray direction');
    const d=unit(l.direction);
    return {id:l.id,dir:[dot(d,r),dot(d,u),dot(d,normal)]};
  });
  need(inspect===undefined || lightIds.has(inspect),'inspect may name only a candidate light');

  need(Array.isArray(goals) && goals.length>=1 && goals.length<=16,'use 1–16 explicit area, overlap or control goals');
  const ids=new Set();
  const checks=goals.map(g=>{
    need(record(g) && key(g.id) && !ids.has(g.id),'goal IDs must be distinct short labels');
    ids.add(g.id);
    if (Object.hasOwn(g,'clear')) {
      fields(g,['id','clear'],'control goal');
      fields(g.clear,['rect','roles'],'control patch');
      const {rect,roles=[...boxes.keys()]}=g.clear;
      need(vec(rect,4,-500,500) && rect[2]-rect[0]>=.005 && rect[3]-rect[1]>=.005 &&
        rect[0]>=bounds[0] && rect[1]>=bounds[1] && rect[2]<=bounds[2] && rect[3]<=bounds[3],'control rect must be an interior, nonempty [left,bottom,right,top] patch in receiver metres');
      need(Array.isArray(roles) && roles.length>=1 && roles.length<=8 && new Set(roles).size===roles.length &&
        roles.every(role=>boxes.has(role)),'control roles must be distinct caster labels');
      const control=rectangle(rect);
      return {id:g.id,test:footprints=>{
        const hits=roles.map(role=>[role,overlapArea(footprints.get(role),control)]).filter(([,a])=>a>eps);
        return {ok:!hits.length,kind:'clear',hits:hits.map(([role,a])=>({role,overlapM2:round(a)}))};
      }};
    }
    fields(g,['id','area','overlap','areaM2'],'area goal');
    const band=g.areaM2;
    need(vec(band,2,0,1e6) && band[0]<=band[1],'areaM2 must be an ordered [min,max]');
    const pair=Object.hasOwn(g,'overlap');
    if (pair) need(!Object.hasOwn(g,'area') && Array.isArray(g.overlap) && g.overlap.length===2 &&
      g.overlap[0]!==g.overlap[1] && g.overlap.every(role=>boxes.has(role)),'overlap needs two distinct caster labels');
    else need(boxes.has(g.area),'area needs one caster label');
    return {id:g.id,test:footprints=>{
      const a=pair?overlapArea(...g.overlap.map(id=>footprints.get(id))):area(footprints.get(g.area));
      return {ok:a+eps>=band[0] && a<=band[1]+eps,kind:pair?'overlap':'area',areaM2:round(a)};
    }};
  });

  function project(c) {
    const {dir,point}=c, footprints=new Map(), reports=[];
    if (dir ? dir[2]>=-.01 : point[2]<=.01) return {state:'unresolved',reason:'light-does-not-face-receiver'};
    for (const [id,corners] of boxes) {
      const h=corners.map(v=>v[2]), low=Math.min(...h), high=Math.max(...h);
      if (high<-eps || point && low>point[2]+.005) {
        footprints.set(id,[]); reports.push({role:id,areaM2:0,polygon:[],reason:'outside-lit-interval'}); continue;
      }
      if (low<-eps || point && (point[2]-high<=.005 || point[2]/(point[2]-high)>1000))
        return {state:'unresolved',reason:low<-eps?'caster-crosses-receiver-plane':'caster-near-or-crosses-point-source-plane',role:id};
      const uv=corners.map(([x,y,h])=> {
        const z=Math.max(0,h);
        if (dir) return [x-dir[0]*z/dir[2],y-dir[1]*z/dir[2]];
        const f=point[2]/(point[2]-z);
        return [point[0]+(x-point[0])*f,point[1]+(y-point[1])*f];
      });
      const full=hull(uv), foot=clipped(full,patch), realArea=area(foot);
      footprints.set(id,foot);
      reports.push({role:id,areaM2:round(realArea),polygon:foot.map(v=>v.map(round)),clipped:area(full)>realArea+eps});
    }
    const measures=checks.map(g=>({id:g.id,...g.test(footprints)}));
    return {state:measures.every(m=>m.ok)?'fits-model':'misses-model',footprints:reports,measures};
  }

  const readings=candidates.map(({id,...c})=>({id,...project(c)}));
  const viable=readings.filter(x=>x.state==='fits-model').map(x=>x.id);
  const chosen=viable[0]??null;
  const detail=readings.find(x=>x.id===(inspect??chosen));
  return {
    state:chosen?'planned':'blocked',source:'supplied',executed:false,chosen,viable,visualConfirmed:null,lightControl:null,
    candidates:readings.map(({id,state,reason,role,measures})=>({id,state,...(reason&&{reason}),...(role&&{role}),
      ...(measures&&{failed:measures.filter(m=>!m.ok).map(m=>m.id)})})),
    inspection:detail??null,
    limits:[
      'One supplied convex-box shadow model on one plane. Controls exclude only modeled projected shadows, not light spill, ambient changes or exposure.',
      'No guidance that any candidate light is controllable or that real mesh, penumbra, material, occlusion, or rendered shadows match. Review actual conditions and pictures separately.',
    ],
  };
}

export function install({GtaError}) {
  return {globals:{shadow:{plan:spec=>planShadow(spec,GtaError)}}};
}
