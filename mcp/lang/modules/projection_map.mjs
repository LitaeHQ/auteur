// Hero-view projection mapping on explicitly authored planar stage faces.
// Convex clipping and affine inverse ray depth, not sampled rays or game queries.
import {isProxy} from 'node:util/types';

const example='const s={hero:{pos:[0,0,0],target:[0,1,0],fov:60,aspect:1},surfaces:{wall:{use:"receive",outline:[[-5,8,4],[5,8,4],[5,8,-4],[-5,8,-4]]}},art:{mark:[[.25,.25],[.75,.25],[.75,.75],[.25,.75]]}}; ';
export const api=[
  {name:'projectionMap.plan',sig:'projectionMap.plan({hero,surfaces,art,maxOps=16000}, {region,offset=0,limit=4} = {})',
    returns:'{state,source,regions,receivers,mesh?,work,executed:false,visualConfirmed:null}',
    tags:['projection mapping','anamorphic graphics','billboard','logo','virtual set','wall','graphic','perspective','occlusion','decal planning'],
    summary:'Lay flat screen-space graphics across supplied finite opaque polygons at different depths and angles, for one hero camera. Split the exact modeled frontmost regions; a nearer blocker, coincident surfaces, uncovered space, and off-frame art are counted separately. Page reusable world triangles with source UVs and projector depth. No texture, game edit, rendered evidence, or unsupplied geometry. See docs/projection-map.md.',
    example:example+'return projectionMap.plan(s,{region:"mark"});'},
  {name:'projectionMap.preview',sig:'projectionMap.preview({hero,surfaces,art,maxOps=16000}, {pos,target,fov,aspect=16/9,up=[0,0,1],nearM=0.05})',
    returns:'{state,source,regions,work,executed:false,visualConfirmed:null}',
    tags:['projection mapping','anamorphic graphics','raking shot','second camera','screen-space continuity','graphic preview'],
    summary:'Reproject the same physically mapped hero fragments in a different supplied camera, without repainting them. Report how much of the intended screen design is preserved, how far it breaks apart, and which supplied faces can contribute. Geometry only; not a screenshot or proof of readability, material support, or seeing in-game.',
    example:example+'return projectionMap.preview(s,{pos:[3,0,0],target:[0,8,0],fov:60,aspect:1});'},
];

const polygonEps=1e-11, minimumArea=1e-10, depthEps=1e-10;
const maxCells=256;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const coords=(a,n,l=-100000,h=100000)=>Array.isArray(a)&&a.length===n&&a.every(x=>within(x,l,h));
const id=x=>/^[a-z][a-z0-9-]{0,31}$/.test(x);
const plus=(a,b)=>a.map((n,k)=>n+b[k]), minus=(a,b)=>a.map((n,k)=>n-b[k]), times=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0), len=a=>Math.hypot(...a), unit=a=>times(a,1/len(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const side=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
const add=(a,b,t)=>a.map((x,j)=>x+(b[j]-x)*t);
const viewport=[[0,0],[1,0],[1,1],[0,1]];
const exact=n=>+n.toFixed(9);
const clamp=x=>Math.max(0,Math.min(1,x));

function cleanCopy(input,need) {
  let left=1400;
  function clone(v,d) {
    need(--left>=0&&d<=7,'supplied data too large or cyclic');
    if(v===null||Number.isFinite(v))return v;
    if(typeof v==='string'){need(v.length<=32,'use short labels');return v;}
    need(typeof v==='object'&&v!==null&&!isProxy(v),'use plain data');
    const arr=Array.isArray(v), p=Object.getPrototypeOf(v);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'use plain records');
    const keys=Reflect.ownKeys(v);
    if(arr)need(keys.pop()==='length'&&keys.length===v.length&&v.length<=12,'use dense bounded arrays');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const f=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string'&&k.length<=32&&(!arr||k===String(i))&&f.enumerable&&'value'in f,'use enumerable data properties');
      out[k]=clone(f.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

function signedArea(p) {
  let a=0;
  for(let i=2;i<p.length;i++)a+=side(p[0],p[i-1],p[i])/2;
  return a;
}
const area=p=>Math.abs(signedArea(p));
function polygon(p) {
  let next=[];
  for(const q of p)if(!next.length||len(minus(q,next.at(-1)))>polygonEps)next.push(q);
  if(next.length>1&&len(minus(next[0],next.at(-1)))<=polygonEps)next.pop();
  if(area(next)<=minimumArea)return [];
  if(signedArea(next)<0)next.reverse();
  // Remove only redundant collinear vertices, never convex corners close to each other.
  next=next.filter((q,i,a)=>{
    const l=a[(i+a.length-1)%a.length], r=a[(i+1)%a.length];
    return Math.abs(side(l,q,r))>polygonEps*len(minus(r,l));
  });
  return area(next)>minimumArea?next:[];
}
function convex(raw,need,where) {
  let p=raw;
  const a=signedArea(p);
  need(Math.abs(a)>minimumArea,where+' has no polygon area');
  if(a<0)p=p.slice().reverse();
  for(let i=0;i<p.length;i++){
    const j=(i+1)%p.length;
    need(p.every((q,k)=>k===i||k===j||side(p[i],p[j],q)>polygonEps),where+' must be ordered, strictly convex and non-self-intersecting');
  }
  return p;
}

// Input coordinates may be 2-D screen or 3-D world. Closed half-space clipping.
function cut(poly,fn) {
  if(!poly.length)return [];
  const out=[];
  let a=poly.at(-1), da=fn(a);
  for(const b of poly){
    const db=fn(b);
    if((da<0)!==(db<0))out.push(add(a,b,da/(da-db)));
    if(db>=0)out.push(b);
    a=b; da=db;
  }
  return out;
}
function intersect(a,b,spend) {
  if(!a.length||!b.length)return [];
  let p=a;
  for(let i=0;i<b.length&&p.length;i++){
    spend();
    p=cut(p,q=>side(b[i],b[(i+1)%b.length],q));
  }
  return polygon(p);
}
function remove(a,b,spend) {
  if(!intersect(a,b,spend).length)return [a];
  // Partition the outside into convex cells that first fail one clip edge.
  const parts=[];
  let p=a;
  for(let i=0;i<b.length&&p.length;i++){
    const fn=q=>side(b[i],b[(i+1)%b.length],q);
    spend(2);
    const out=polygon(cut(p,q=>-fn(q)));
    if(out.length)parts.push(out);
    p=cut(p,fn);
  }
  return parts;
}
function removeFrom(cells,shape,spend) {
  const remain=[];
  for(const cell of cells){
    remain.push(...remove(cell,shape,spend));
    spend(0,remain.length);
  }
  return remain;
}

function readSpec(raw,need) {
  const fields=(o,ks,where)=>need(record(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const spec=cleanCopy(raw,need);
  fields(spec,['hero','surfaces','art','maxOps'],'spec');
  const {hero,surfaces,art,maxOps=16000}=spec;
  const named=(o,lo,hi,where)=>{
    need(record(o),where+' must be a named map');
    const names=Object.keys(o).sort();
    need(names.length>=lo&&names.length<=hi&&names.every(id),where+' needs '+lo+'–'+hi+' short lowercase names');
    return names;
  };
  need(Number.isInteger(maxOps)&&within(maxOps,100,60000),'maxOps must be 100..60000');
  const faces=named(surfaces,1,12,'surfaces').map(name=>{
    const f=surfaces[name];
    fields(f,['use','outline'],name);
    const {use,outline}=f;
    need((use==='receive'||use==='block')&&Array.isArray(outline)&&outline.length>=3&&outline.length<=8&&outline.every(p=>coords(p,3)),
      name+' needs use: "receive" or "block" and 3–8 ordered world points');
    const o=outline[0], centered=outline.map(p=>minus(p,o));
    const radius=Math.max(...centered.map(len));
    need(radius>=.001&&radius<=200,'face dimension out of bounds in '+name);
    const scaled=centered.map(x=>times(x,1/radius));
    const normal=cross(scaled[1],scaled[2]);
    need(len(normal)>1e-8,name+' needs non-collinear first three vertices');
    const n=unit(normal), x=unit(scaled[1]), y=cross(n,x);
    need(scaled.every(p=>Math.abs(dot(p,n))<=1e-8),name+' must be planar');
    convex(scaled.map(p=>[dot(x,p),dot(y,p)]),need,name+' outline');
    return {name,use,outline,n,o};
  });
  need(faces.some(f=>f.use==='receive'),'declare at least one receiver');
  const graphics=named(art,1,8,'art').map(name=>{
    const p=art[name];
    need(Array.isArray(p)&&p.length>=3&&p.length<=8&&p.every(q=>coords(q,2,-1,2)),name+' needs 3–8 ordered screen UV pairs in −1..2');
    return {name,p:convex(p,need,name+' art'),total:area(p)};
  });
  // Unlike layers in a rendered image, there is no implicit source blend or paint order.
  for(let i=0;i<graphics.length;i++)for(let j=0;j<i;j++)
    need(!intersect(graphics[i].p,graphics[j].p,()=>{}).length,'graphic regions overlap: '+graphics[j].name+'/'+graphics[i].name);
  return {hero:readCamera(hero,need,fields),faces,graphics,maxOps,fields};
}

function readCamera(v,need,fields) {
  fields(v,['pos','target','fov','aspect','up','nearM'],'camera');
  const {pos,target,fov,aspect=16/9,up=[0,0,1],nearM=.05}=v;
  need(coords(pos,3)&&coords(target,3)&&within(fov,10,130)&&within(aspect,.25,4)&&coords(up,3,-10,10)&&within(nearM,.01,2)
    &&len(up)>=.01&&len(minus(target,pos))>=.01,'camera needs nondegenerate world pos/target/up, vertical fov 10..130, aspect .25..4 and nearM .01..2');
  const forward=unit(minus(target,pos)), right0=cross(forward,unit(up));
  need(len(right0)>.005,'camera up and aim are parallel');
  const right=unit(right0), rise=cross(right,forward);
  const ty=Math.tan(fov*Math.PI/360), tx=ty*aspect;
  return {pos,nearM,forward,right,rise,tx,ty};
}
const ray=(c,p)=>plus(plus(c.forward,times(c.right,(2*p[0]-1)*c.tx)),times(c.rise,(1-2*p[1])*c.ty));
function project(cam,world,spend) {
  let poly=world.map(p=>{
    const d=minus(p,cam.pos);
    return [dot(cam.right,d),dot(cam.rise,d),dot(cam.forward,d)];
  });
  // Frustum-clip in camera coordinates before perspective divide, so an almost
  // edge-on location cannot send very large off-screen UVs into the compositor.
  for(const side of [p=>p[2]-cam.nearM,p=>p[2]*cam.tx+p[0],p=>p[2]*cam.tx-p[0],
    p=>p[2]*cam.ty-p[1],p=>p[2]*cam.ty+p[1]]){
    if(!poly.length)break;
    spend();
    poly=cut(poly,side);
  }
  return polygon(poly.map(p=>[clamp(.5+.5*p[0]/(cam.tx*p[2])),clamp(.5-.5*p[1]/(cam.ty*p[2]))]));
}
function faceProjection(cam,face,spend) {
  const h=dot(face.n,minus(face.o,cam.pos));
  // A plane containing the center projects only to a line, not a paintable area.
  if(Math.abs(h)<=1e-10)return {...face,screen:[]};
  const d0=dot(face.n,ray(cam,[0,0]))/h, du=2*cam.tx*dot(face.n,cam.right)/h, dv=-2*cam.ty*dot(face.n,cam.rise)/h;
  return {...face,cam,screen:project(cam,face.outline,spend),inv:p=>d0+du*p[0]+dv*p[1]};
}
const onPlane=(p,f)=>plus(f.cam.pos,times(ray(f.cam,p),1/f.inv(p)));
function visible(shape,face,faces,spend) {
  let cells=[shape];
  for(const other of faces){
    if(other.name===face.name||!other.screen.length)continue;
    const overlapped=intersect(shape,other.screen,spend);
    if(!overlapped.length)continue;
    spend();
    // Reciprocal forward depth is affine in UV on a plane. A depth-order change
    // meets at a zero-area line. If the entire overlap is indistinguishable in
    // depth, neither face can win it; a genuinely nearer third face still can.
    const comparison=p=>other.inv(p)-face.inv(p);
    const nearer=overlapped.every(p=>Math.abs(comparison(p))<=depthEps)
      ?overlapped:polygon(cut(overlapped,comparison));
    if(nearer.length)cells=removeFrom(cells,nearer,spend);
    if(!cells.length)break;
  }
  return cells;
}
function budget(maxOps) {
  const sentinel={};
  let used=0, why=null;
  return {sentinel,get why(){return why;},get used(){return used;},
    spend(n=1,cells=0){
      if(used+n>maxOps||cells>maxCells){why=cells>maxCells?'fragment-budget':'work-budget';throw sentinel;}
      used+=n;
    }};
}
const declarations={source:'supplied',executed:false,visualConfirmed:null,pixelEvidence:null,worldVisibility:null};
function compile({hero,faces,graphics},spend) {
  const surfaces=faces.map(f=>faceProjection(hero,f,spend));
  return graphics.map(g=>{
    const shape=intersect(g.p,viewport,spend), inside=area(shape);
    const paint=[], candidates=surfaces.filter(f=>f.screen.length);
    let coverage=shape.length?[shape]:[], blocked=0, mapped=0;
    for(const face of candidates){
      const on=intersect(shape,face.screen,spend);
      if(!on.length)continue;
      coverage=removeFrom(coverage,on,spend);
      for(const poly of visible(on,face,candidates,spend)){
        if(face.use==='block')blocked+=area(poly);
        else{mapped+=area(poly);paint.push({face,poly});spend(0,paint.length);}
      }
    }
    const uncovered=coverage.reduce((s,p)=>s+area(p),0), ambiguous=Math.max(0,inside-uncovered-blocked-mapped);
    const frac=n=>exact(clamp(n/g.total));
    // Coverage state here is geometric; a zero tiny fragment is below the modeled area floor.
    const state=mapped<minimumArea?'unmapped':mapped<g.total-minimumArea?'partial':'full';
    return {g,paint,summary:{region:g.name,state,mapped:frac(mapped),blocked:frac(blocked),
      ambiguousDepth:frac(ambiguous),uncovered:frac(uncovered),offFrame:frac(g.total-inside),
      receivingFaces:[...new Set(paint.map(x=>x.face.name))]}};
  });
}
function meshPage(found,offset,limit) {
  const mesh=[];
  let total=0;
  for(const {face,poly} of found.paint)for(let i=1;i<poly.length-1;i++){
    const uv=[poly[0],poly[i],poly[i+1]];
    if(area(uv)<=polygonEps)continue;
    const at=total++;
    if(at>=offset&&mesh.length<limit)
      mesh.push({surface:face.name,uv:uv.map(p=>p.map(exact)),world:uv.map(p=>onPlane(p,face).map(exact)),
        depthM:uv.map(p=>exact(1/face.inv(p)))});
  }
  return {region:found.g.name,offset,total,nextOffset:offset+mesh.length<total?offset+mesh.length:null,triangles:mesh};
}

export function projectionMapPlan(raw,detail,GtaError=Error) {
  const need=(v,why)=>{if(!v)throw new GtaError('projectionMap.plan: '+why);};
  const s=readSpec(raw,need), requested=detail===undefined?undefined:cleanCopy(detail,need);
  let region,offset,limit;
  if(requested!==undefined){
    s.fields(requested,['region','offset','limit'],'detail');
    ({region,offset=0,limit=4}=requested);
    need(s.graphics.some(g=>g.name===region)&&Number.isInteger(offset)&&within(offset,0,1000000)&&Number.isInteger(limit)&&within(limit,1,8),
      'detail needs a known region, offset 0..1000000 and limit 1..8');
  }
  const b=budget(s.maxOps);
  try{
    const found=compile(s,b.spend), regions=found.map(x=>x.summary);
    return {...declarations,state:regions.every(x=>x.state==='full')?'planned':regions.some(x=>x.state!=='unmapped')?'partial':'blocked',
      regions,receivers:s.faces.filter(f=>f.use==='receive').map(f=>f.name),work:b.used,
      ...(region===undefined?{}:{mesh:meshPage(found.find(x=>x.g.name===region),offset,limit)})};
  }catch(e){if(e!==b.sentinel)throw e;return {...declarations,state:'incomplete',reason:b.why,work:b.used,regions:null};}
}

export function projectionMapPreview(raw,view,GtaError=Error) {
  const need=(v,why)=>{if(!v)throw new GtaError('projectionMap.preview: '+why);};
  const s=readSpec(raw,need), c=readCamera(cleanCopy(view,need),need,s.fields), b=budget(s.maxOps);
  const spend=b.spend;
  try{
    const found=compile(s,spend), surfaces=s.faces.map(f=>faceProjection(c,f,spend)).filter(f=>f.screen.length);
    const reports=found.map(({g,paint,summary})=>{
      let shown=0, onTarget=0, bounds=null;
      const showing=new Set();
      for(const {face,poly} of paint){
        const physicalFace=surfaces.find(f=>f.name===face.name);
        if(!physicalFace)continue;
        const screen=project(c,poly.map(p=>onPlane(p,face)),spend);
        if(!screen.length)continue;
        for(const vis of visible(screen,physicalFace,surfaces,spend)){
          shown+=area(vis);
          onTarget+=area(intersect(vis,g.p,spend));
          showing.add(face.name);
          if(!bounds)bounds=[1,1,0,0];
          for(const [u,v] of vis)bounds=[Math.min(bounds[0],u),Math.min(bounds[1],v),Math.max(bounds[2],u),Math.max(bounds[3],v)];
        }
      }
      const targetInFrame=area(intersect(g.p,viewport,spend)), union=targetInFrame+shown-onTarget;
      return {region:g.name,heroMapped:summary.mapped,shownViewArea:exact(clamp(shown)),offTargetViewArea:exact(clamp(shown-onTarget)),
        targetInFrame:exact(clamp(targetInFrame/g.total)),targetAgreement:exact(clamp(onTarget/g.total)),
        inFrameIoU:union>minimumArea?exact(clamp(onTarget/union)):null,bounds:bounds?.map(exact)??null,showing:[...showing]};
    });
    return {...declarations,state:'previewed',regions:reports,work:b.used};
  }catch(e){if(e!==b.sentinel)throw e;return {...declarations,state:'incomplete',reason:b.why,work:b.used,regions:null};}
}

export const checks=[{name:'projection mapping: a supplied nearer blocker splits a planned graphic with no game calls',
  code:example+`s.surfaces.screen={use:"block",outline:[[-.2,3,2],[.2,3,2],[.2,3,-2],[-.2,3,-2]]};
    const p=projectionMap.plan(s,{region:"mark"}); const a=projectionMap.preview(s,s.hero);
    return p.state==="partial" && p.mesh.total===4 && p.regions[0].blocked>.2 && Math.abs(a.regions[0].targetAgreement-p.regions[0].mapped)<1e-8 && a.visualConfirmed===null;`}];
export function install({GtaError}) {
  return {globals:{projectionMap:{plan:(s,o)=>projectionMapPlan(s,o,GtaError),preview:(s,v)=>projectionMapPreview(s,v,GtaError)}}};
}
