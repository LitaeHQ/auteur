// Inverse design of an ideal stage-light aperture in a supplied planar model.
// No renderer, fixture, game, material, exposure, heat or visibility control.
import { isProxy } from 'node:util/types';

const tags=['gobo','light aperture','stencil','projection','pattern','lighting','mask','stage','penumbra','offline'];
const example=`const spec={
  light:[0,0,0],
  gate:{origin:[0,2,0],u:[1,0,0],v:[0,0,1],size:[2,2]},
  receiver:{origin:[0,8,0],u:[.8,.6,0],v:[0,0,1],size:[7,4]},
  loops:[
    {id:"outer",points:[[-2,-1],[2,-1],[2,1],[-2,1]]},
    {id:"window",points:[[-.5,-.4],[.5,-.4],[.5,.4],[-.5,.4]]}
  ],
  checks:[
    {id:"logo",at:[1.2,.25],want:"open"},
    {id:"window",at:[0,0],want:"closed"},
    {id:"outside",at:[2.35,0],want:"closed"}
  ],
  lamps:[{id:"left",at:[-.04,0,0]},{id:"right",at:[.04,0,0]}]
};
const p=gobo.plan(spec);`;
export const api=[{
  name:'gobo.plan',sig:'gobo.plan({light,gate,receiver,loops,checks,lamps?,gateMarginM?,edgeM?,minIncidence?})',tags,
  returns:'{state:"planned"|"blocked", stencil, audit, reason, visualConfirmed:null, executed:false}',
  required:['state','stencil','audit','reason','visualConfirmed','executed'],
  summary:'Offline inverse projection. Give a point lamp, stencil plane and receiver plane, bounded even-odd polygon loops in receiver-local metres, and open/closed check marks. Make one fixed stencil, independently test screen points against the main lamp and optional displaced positions. No light transport, softened shadow, continuous emitter guarantee, game edit or rendered result. See docs/gobo-design.md.',
  example:example+'\nreturn p',
},{
  name:'gobo.audit',sig:'gobo.audit(original,{checks,lamps?})',tags,
  returns:'{state:"within"|"outside",checks,visualConfirmed:null,executed:false}',
  required:['state','checks','visualConfirmed','executed'],
  summary:'Audit other named receiver marks against the original fixed stencil. Include new point-lamp positions or use the planned sample set. A point close to any stencil edge or with invalid ray order does not pass. No adaptation, intensity or renderer claim.',
  example:example+'\nreturn gobo.audit(p,{checks:[{id:"extra",at:[1.5,.3],want:"open"}]})',
},{
  name:'gobo.svg',sig:'gobo.svg(original,{view="stencil",lamp?,width=480}={})',tags,
  returns:'{state,svg,clipped,visualConfirmed:null,executed:false}',
  required:['state','svg','clipped','visualConfirmed','executed'],
  summary:'Export an actual small SVG diagram of the planned even-odd stencil or its ideal reprojection onto the supplied receiver. Select a planned lamp sample for reprojection. White means open/aperture, not physically lit intensity. No file writes, media, fabrication or game edits.',
  example:example+'\nreturn gobo.svg(p,{view:"receiver",lamp:"right"})',
}];

const eps=1e-8, maxCoord=10000;
const meta=()=>({source:'supplied-ideal-planar-rays',visualConfirmed:null,executed:false});
const rec=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,keys)=>rec(v)&&Object.keys(v).every(k=>keys.includes(k));
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const point=(x,n,cap)=>Array.isArray(x)&&x.length===n&&x.every(k=>num(k,-cap,cap));
const list=(x,a,b)=>Array.isArray(x)&&x.length>=a&&x.length<=b;
const name=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const distinct=(a,f)=>new Set(a.map(f)).size===a.length;
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0), len=a=>Math.hypot(...a);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const round=x=>Number(x.toFixed(7))||0;
const xy=(p,uv)=>add(p.origin,add(mul(p.u,uv[0]),mul(p.v,uv[1])));
const uv=(p,xyz)=>{const a=sub(xyz,p.origin);return [dot(a,p.u),dot(a,p.v)];};
const det=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const edges=a=>a.map((v,i)=>[v,a[(i+1)%a.length]]);
const doubleArea=e=>e.reduce((s,[a,b])=>s+a[0]*b[1]-a[1]*b[0],0);
const inside=(p,size,m=0)=>p.every((v,i)=>Math.abs(v)+m<=size[i]/2+eps);
const dist=(a,b,p)=>{
  const d=sub(b,a), den=dot(d,d);
  return len(sub(p,add(a,mul(d,den?clamp(dot(sub(p,a),d)/den,0,1):0))));
};
function clashes(a,b,c,d) {
  const x=det(a,b,c),y=det(a,b,d),z=det(c,d,a),w=det(c,d,b);
  return (x>eps&&y< -eps||x< -eps&&y>eps)&&(z>eps&&w< -eps||z< -eps&&w>eps) ||
    Math.min(dist(a,b,c),dist(a,b,d),dist(c,d,a),dist(c,d,b))<=eps;
}
function contains(loop,p) {
  let inLoop=false;
  for(const [[a,b],[c,d]] of edges(loop))
    if((b>p[1])!==(d>p[1])&&p[0]<(c-a)*(p[1]-b)/(d-b)+a) inLoop=!inLoop;
  return inLoop;
}
function crossed(list,each) {
  const n=list.length;
  return list.some(([a,b],i)=>list.slice(i+2).some(([c,d],j)=>
    !(i===0&&j+2===n-1)&&clashes(a,b,c,d))) ||
    list.some(([a,b])=>each.some(([c,d])=>clashes(a,b,c,d)));
}
function collapse(loops) {
  const seen=[];
  for(const q of loops) {
    const e=edges(q.points.map(a=>a.map(round)));
    if(Math.abs(doubleArea(e))<=1e-12||e.some(([a,b])=>len(sub(a,b))<=1e-6)||crossed(e,seen))
      return q.id;
    seen.push(...e);
  }
  return null;
}

function copy(input,need) {
  let cap=1700;
  function clone(v,d) {
    need(--cap>=0&&d<=7,'oversized, cyclic or nested input');
    if(Number.isFinite(v)||typeof v==='string'&&v.length<=120) return v;
    need(v!==null&&typeof v==='object'&&!isProxy(v),'use plain JSON only');
    const arr=Array.isArray(v), p=Object.getPrototypeOf(v), keys=Reflect.ownKeys(v);
    need((arr||!p||!isProxy(p)&&Object.getPrototypeOf(p)===null&&
      typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function')&&
      keys.length<=140&&(!arr||keys.length===v.length+1),'invalid collection');
    const out=arr?[]:{};
    for(const k of keys) {
      if(arr&&k==='length') continue;
      const a=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string'&&k.length<=40&&!['__proto__','constructor','prototype'].includes(k)&&
        (!arr||k===String(out.length))&&a.enumerable&&Object.hasOwn(a,'value'),'no hidden or computed inputs');
      out[k]=clone(a.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

function plane(v,need,where) {
  need(fields(v,['origin','u','v','size'])&&point(v.origin,3,maxCoord)&&point(v.u,3,1.001)&&point(v.v,3,1.001)&&
    point(v.size,2,100)&&v.size.every(s=>s>=.01),'invalid '+where+' plane');
  need(Math.abs(len(v.u)-1)<=1e-5&&Math.abs(len(v.v)-1)<=1e-5&&Math.abs(dot(v.u,v.v))<=1e-5,
    where+' u and v must be perpendicular unit vectors');
  const u=mul(v.u,1/len(v.u)), vy=sub(v.v,mul(u,dot(v.v,u))), vAxis=mul(vy,1/len(vy));
  return {...v,u,v:vAxis,normal:cross(u,vAxis)};
}
function readPoints(v,receiver,need,many=true) {
  need(list(v,many?2:1,12)&&v.every(r=>fields(r,['id','at','want'])&&name(r.id)&&point(r.at,2,100)&&
    inside(r.at,receiver.size)&&(r.want==='open'||r.want==='closed'))&&distinct(v,x=>x.id)&&distinct(v,x=>x.at.join(',')),
    'use '+(many?'2':'1')+'–12 unique open/closed check marks in receiver metres');
  if(many) need(v.some(x=>x.want==='open')&&v.some(x=>x.want==='closed'),'check both an opening and a protected dark point');
  return v;
}
function readLamps(v,main,need) {
  need(list(v,0,8)&&v.every(r=>fields(r,['id','at'])&&name(r.id)&&r.id!=='main'&&point(r.at,3,maxCoord))&&
    distinct(v,x=>x.id)&&distinct([{at:main},...v],x=>x.at.join(',')),'use 0–8 distinct supplemental lamp samples');
  return [{id:'main',at:main},...v];
}
function readSpec(v,need) {
  need(fields(v,['light','gate','receiver','loops','checks','lamps','gateMarginM','edgeM','minIncidence']),'unknown spec field');
  const {light, loops, lamps=[], gateMarginM=.005, edgeM=.003, minIncidence=.08}=v;
  need(point(light,3,maxCoord)&&num(gateMarginM,0,1)&&num(edgeM,0,1)&&num(minIncidence,.02,.99),'bad light point or tolerances');
  const g=plane(v.gate,need,'gate'), r=plane(v.receiver,need,'receiver');
  need(list(loops,1,6)&&loops.every(q=>fields(q,['id','points'])&&name(q.id)&&list(q.points,3,12)&&
    q.points.every(a=>point(a,2,100)&&inside(a,r.size)))&&distinct(loops,a=>a.id)&&
    loops.reduce((n,x)=>n+x.points.length,0)<=60,
    'supply 1–6 receiver-local polygon loops with 3–12 vertices each (60 total)');
  const previous=[];
  for(const q of loops) {
    const e=edges(q.points), n=e.length;
    need(e.every(([a,b])=>len(sub(a,b))>eps),'duplicate neighboring vertices: '+q.id);
    // Reject a fold-back where adjacent segments share more than their endpoint.
    need(e.every(([a,b],i)=>{
      const c=e[(i+1)%n][1];
      return Math.abs(det(a,b,c))>eps||dot(sub(a,b),sub(c,b))<0;
    }),'folded polygon edge: '+q.id);
    need(Math.abs(doubleArea(e))>eps,'empty polygon: '+q.id);
    need(e.every(([a,b],i)=>e.slice(i+2).every(([c,d],j)=>
      i===0&&j+2===n-1||!clashes(a,b,c,d))),'self-intersecting polygon: '+q.id);
    need(!e.some(([a,b])=>previous.some(([c,d])=>clashes(a,b,c,d))),'polygon rings touch or cross');
    previous.push(...e);
  }
  return {light,g,r,loops,checks:readPoints(v.checks,r,need),lamps:readLamps(lamps,light,need),gateMarginM,edgeM,minIncidence};
}

// Target point and plane intersection; only the declared ray order and
// sufficiently non-grazing hits are useful. A vertex-bounded planar polygon
// is valid if the denominator's sign and ordered side tests hold at every
// vertex: these tests are affine on the plane.
function hit(from,to,plane,minIncidence,first) {
  const d=sub(to,from), det=dot(d,plane.normal), distance=dot(sub(plane.origin,from),plane.normal);
  if(len(d)<=eps||Math.abs(det)/len(d)<minIncidence) return {why:'grazing_ray'};
  const t=distance/det;
  if(first?!(eps<t&&t<1-eps):!(t>1+eps)) return {why:'invalid_ray_order'};
  return {at:uv(plane,add(from,mul(d,t)))};
}

function project(p,lamp,loops) {
  const out=[];
  for(const q of loops) {
    const points=[];
    for(const [index,uv] of q.points.entries()) {
      const r=hit(lamp,xy(p.g,uv),p.r,p.minIncidence,false);
      if(!r.at) return {reason:r.why,witness:{loop:q.id,index}};
      points.push(r.at);
    }
    out.push({id:q.id,points});
  }
  return {out};
}

function observe(p,stencil,marks,lamps) {
  const scratch=stencil.flatMap(loop=>edges(loop.points));
  const rows=marks.map(row=>{
    const checks=lamps.map(lamp=>{
      const hitGate=hit(lamp.at,xy(p.r,row.at),p.g,p.minIncidence,true);
      if(!hitGate.at) return {lamp:lamp.id,status:'unresolved',why:hitGate.why};
      const uv=hitGate.at;
      if(!inside(uv,p.g.size)) return {lamp:lamp.id,status:'unresolved',why:'ray_misses_gate',stencil:uv.map(round)};
      const edge=Math.min(...scratch.map(([a,b])=>dist(a,b,uv)));
      const status=edge<=p.edgeM+eps?'boundary':
        stencil.reduce((v,loop)=>v^(contains(loop.points,uv)?1:0),0)?'open':'closed';
      return {lamp:lamp.id,status,stencil:uv.map(round),edgeM:round(edge)};
    });
    return {id:row.id,want:row.want,ok:checks.every(x=>x.status===row.want),checks};
  });
  return {...meta(),state:rows.every(r=>r.ok)?'within':'outside',checks:rows,
    samples:lamps.map(x=>x.id),limits:'Discrete ideal point samples only; no light or appearance between them is established.'};
}

const removeNeg=n=>Object.is(n,-0)?0:n;
function svgMarkup(size,loops,width) {
  const height=Math.max(1,Math.round(width*size[1]/size[0]));
  const [w,h]=size.map(round);
  const x=n=>removeNeg(round(n+w/2)), y=n=>removeNeg(round(h/2-n));
  const path=loops.map(o=>o.points.map(([u,v],i)=>(i?'L':'M')+x(u)+','+y(v)).join(' ')+' Z').join(' ');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+w+' '+h+'">'+
    '<rect width="'+w+'" height="'+h+'" fill="#17191d"/><path d="'+path+'" fill="#f3f5f7" fill-rule="evenodd"/></svg>';
}

export function install({GtaError,E}) {
  const keep=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  const need=(ok,why)=>{if(!ok) throw new GtaError('gobo: '+why);};
  function plan(input) {
    const p=readSpec(copy(input,need),need);
    const result={...meta(),state:'blocked',stencil:null,audit:null,reason:null};
    const stencil=[];
    for(const q of p.loops) {
      const points=[];
      for(const [index,a] of q.points.entries()) {
        const r=hit(p.light,xy(p.r,a),p.g,p.minIncidence,true);
        if(!r.at || !inside(r.at,p.g.size,p.gateMarginM))
          return {...result,reason:r.why??'outside_gate_margin',witness:{loop:q.id,index,...(r.at&&{stencil:r.at.map(round)})}};
        points.push(r.at);
      }
      stencil.push({id:q.id,points});
    }
    // The exported contour is metric, with finite precision. Very small
    // apertures from projecting next to the source are not reliable output.
    const thin=collapse(stencil);
    if(thin) return {...result,reason:'collapsed_stencil',witness:{loop:thin}};
    // Project the unrounded stencil through the main lamp and verify its
    // vertex correspondence; the disclosed loop coordinates are rounded.
    const re=project(p,p.light,stencil);
    if(!re.out) return {...result,reason:re.reason,witness:re.witness};
    const error=Math.max(...re.out.flatMap((q,i)=>q.points.map((a,j)=>len(sub(a,p.loops[i].points[j])))));
    if(error>1e-5) return {...result,reason:'unstable_round_trip',vertexErrorM:round(error)};
    const audit=observe(p,stencil,p.checks,p.lamps);
    const out={...result,state:audit.state==='within'?'planned':'blocked',
      stencil:stencil.map(o=>({id:o.id,points:o.points.map(a=>a.map(round))})),audit,
      reason:audit.state==='within'?null:'witness_mismatch',vertexErrorM:round(error),
      gateSize:[...p.g.size],receiverSize:[...p.r.size]};
    keep.set(out,{p,stencil,session:session(),planned:out.state==='planned'});
    return out;
  }
  function lookup(original) {
    const s=keep.get(original);
    need(s&&s.session===session(),'keep the original plan with a valid projection in this script');
    return s;
  }
  function audit(original,input) {
    const {p,stencil}=lookup(original),v=copy(input,need);
    need(fields(v,['checks','lamps']),'only checks and optional lamps accepted');
    return observe(p,stencil,readPoints(v.checks,p.r,need,false),
      v.lamps===undefined?p.lamps:readLamps(v.lamps,p.light,need));
  }
  function svg(original,input={}) {
    const {p,stencil,planned}=lookup(original), options=copy(input,need);
    need(planned,'SVG export needs a plan with passing supplied points');
    need(fields(options,['view','lamp','width']),'unexpected SVG control');
    const {view='stencil',lamp='main',width=480}=options;
    need((view==='stencil'||view==='receiver')&&Number.isInteger(width)&&num(width,64,960)&&
      (view==='receiver'||!Object.hasOwn(options,'lamp')),'use a stencil or receiver view and width 64–960');
    const a=p.lamps.find(x=>x.id===lamp);
    need(a,'unknown planned lamp');
    const r=view==='receiver'?project(p,a.at,stencil):{out:stencil}, size=view==='receiver'?p.r.size:p.g.size;
    if(!r.out) return {...meta(),state:'blocked',svg:null,clipped:null,reason:r.reason};
    const thin=collapse(r.out);
    if(thin) return {...meta(),state:'blocked',svg:null,clipped:null,reason:'collapsed_svg',witness:{loop:thin}};
    // Refuse extreme aspect exports rather than a whole-browser giant image.
    need(width*size[1]/size[0]<=1920&&width*size[1]/size[0]>=1,'SVG aspect does not fit the output dimensions');
    return {...meta(),state:'drawn',svg:svgMarkup(size,r.out,width),
      clipped:r.out.some(o=>o.points.some(pt=>!inside(pt,size))),view,lamp:view==='receiver'?lamp:null};
  }
  return {globals:{gobo:{plan,audit,svg}}};
}
