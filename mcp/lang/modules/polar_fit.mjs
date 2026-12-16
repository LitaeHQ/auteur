// Geometric Fresnel and transverse, linear analyzer drafting for authored patches.
// No light, materials, simulation bridge, or camera calls.
import {isProxy} from 'node:util/types';
import {axesFromRotation} from './spatial.mjs';

const tags=['polarizer','window glare','fresnel','water reflections','dielectric','analyzer','virtual optics'];
const ex=`const a=1/Math.hypot(1,1.5),b=1.5*a;
const p=polarFit.plan({
  views:{wide:{pos:[0,0,0],rotDeg:[0,0,0]}},
  patches:{window:{view:"wide",pos:[0,5,0],normal:[b,-a,0],indices:[1,1.5],
    reflected:1,through:1}},
  targets:{window:{glare:[0,.015],detail:[.46,.55]}}
});`;
export const api=[{
  name:'polarFit.plan',sig:'polarFit.plan({views,patches,targets,filterTransmission=1,reserveDeg=0})',
  returns:'{state:"planned"|"blocked",source,arcs,choice?,conflict?,open,executed:false,visualConfirmed:null}',
  required:['state','source','arcs','visualConfirmed'],tags,example:ex+'return p',
  summary:'Offline. Solve continuous analyzer-angle arcs that suppress authored dielectric-interface glare while protecting transmitted detail across virtual views. Includes off-axis transverse projection, Fresnel S/P energy and total internal reflection; no glass appearance, physical hardware or game claim. See docs/polar-fit.md.',
},{
  name:'polarFit.sample',sig:'polarFit.sample(originalPlan,angleDeg)',
  returns:'{state:"modeled",angleDeg,patches,withinTargets,executed:false,visualConfirmed:null}',
  required:['state','patches','withinTargets','visualConfirmed'],tags,
  example:ex+'return polarFit.sample(p,35)',
  summary:'Offline. Inspect authored glare, through-detail and ray directions at a virtual analyzer rotation. Gives separate contributions and constraint failures, even if the original plan was blocked.',
}];

const flags={source:'authored-dielectric-analyzer',executed:false,visualConfirmed:null,runtimeOptics:null,
  limits:'Ideal single dielectric interface, unpolarized supplied components, projected linear analyzer. No real materials, wavelengths, surfaces, multipath, game or optics hardware.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i)?.value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length===n&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const values=(ids,fn)=>Object.fromEntries(ids.map((id,i)=>[id,fn(id,i)]));
const norm=x=>Math.hypot(...x),rad=Math.PI/180,pi=Math.PI,eps=1e-12;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((v,i)=>v-b[i]),scale=(a,n)=>a.map(v=>v*n);
const mod=(a,p)=>(a%p+p)%p;
const sum3=(a,b,c)=>a.map((v,i)=>v+b[i]+c[i]);
const keys=['glare','detail','total'];
const full=()=>[[0,pi]];

function basisPoly(x,y){
  // (x cos(t) + y sin(t))^2 = a + b cos(2t) + c sin(2t)
  return [(x*x+y*y)/2,(x*x-y*y)/2,x*y];
}
function fresnel(i,j,c){
  if(i===j)return {rs:0,rp:0,critical:false,txCos:c};
  const sin2=(i/j)**2*Math.max(0,1-c*c);
  if(sin2>=1)return {rs:1,rp:1,critical:true,txCos:null};
  const t=Math.sqrt(1-sin2);
  return {rs:((i*c-j*t)/(i*c+j*t))**2,rp:((j*c-i*t)/(j*c+i*t))**2,critical:false,txCos:t};
}
function allowed([a,b,c]) {
  const scale=Math.hypot(b,c);
  if(scale<=eps)return a>=-eps?full():[];
  const x=-a/scale;
  if(x<=-1)return full();
  if(x>1+eps)return [];
  const half=Math.acos(Math.min(x,1))/2,center=mod(Math.atan2(c,b)/2,pi);
  const out=[];
  for(const s of [-pi,0,pi]) {
    const l=Math.max(0,center-half+s),h=Math.min(pi,center+half+s);
    if(l<=h+eps) {
      const a=Math.max(0,Math.min(pi,l)),b=Math.max(0,Math.min(pi,h));
      out.push([Math.min(a,b),Math.max(a,b)]);
    }
  }
  return out.sort((x,y)=>x[0]-y[0]);
}
function intersections(a,b) {
  const all=[];
  for(const [x0,x1] of a)for(const [y0,y1] of b){
    const l=Math.max(x0,y0),h=Math.min(x1,y1);
    if(l<=h+eps)all.push(l<=h?[l,h]:[(l+h)/2,(l+h)/2]);
  }
  const spans=[];
  for(const [l,h] of all.sort((a,b)=>a[0]-b[0])) {
    if(spans.length&&l<=spans.at(-1)[1]+eps)spans.at(-1)[1]=Math.max(h,spans.at(-1)[1]);
    else spans.push([l,h]);
  }
  return spans;
}
function circular(arcs) {
  const rows=arcs.map(a=>[...a]);
  if(rows.length>1&&rows[0][0]<eps&&rows.at(-1)[1]>=pi-eps){
    const first=rows.shift(),last=rows.pop();
    rows.push([last[0],pi+first[1]]);
  }
  return rows.sort((a,b)=>a[0]-b[0]);
}
const publicArcs=rows=>rows.map(([lo,hi])=>({startDeg:mod(lo,pi)/rad,spanDeg:(hi-lo)/rad,wraps:hi>pi+eps}));
function at(q,angle) {
  const c=Math.cos(2*angle),s=Math.sin(2*angle);
  const e=([a,b,d])=>a+b*c+d*s;
  const w=Math.min(1,Math.max(0,e(q.numerator)/e(q.denominator)));
  return {weightS:w,...values(keys,k=>q.bands[k][0]+q.bands[k][1]*w)};
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('polarFit: '+why);};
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
  function unit(v,label){const d=norm(v);need(d>.000001,label+' must be nonzero');return scale(v,1/d);}
  function plan(input) {
    const {views,patches,targets,filterTransmission=1,reserveDeg=0}=
      fields(input,['views','patches','targets','filterTransmission','reserveDeg'],'plan');
    need(num(filterTransmission,.001,1)&&num(reserveDeg,0,90),'need filterTransmission .001..1 and reserveDeg 0..90°');
    const V=names(views,1,8,'views'),P=names(patches,1,12,'patches'),T=names(targets,1,12,'targets');
    const setups=values(V.ids,id=>{
      const {pos,rotDeg}=fields(V.o[id],['pos','rotDeg'],id+' view');
      return {pos:xyz(pos,10000,id+' pos'),...axesFromRotation(xyz(rotDeg,360,id+' rotDeg'))};
    });
    const parsed=values(P.ids,k=>{
      const {view,pos,normal,indices,reflected,through}=fields(P.o[k],['view','pos','normal','indices','reflected','through'],k+' patch');
      need(V.ids.includes(view)&&tuple(indices,2,1,3)&&num(reflected,0,8)&&num(through,0,8),
        k+' needs a defined view, indices 1..3 and authored input contributions 0..8');
      const p=xyz(pos,10000,k+' pos'),n=unit(xyz(normal,100,k+' normal'),k+' normal'),camera=setups[view],
        eye=unit(sub(camera.pos,p),k+' direction to eye'),mu=dot(n,eye);
      need(mu>.00001&&dot(camera.forward,eye)<-.02,k+' must face its camera from a forward optical ray');
      const [i,j]=copy(indices),f=fresnel(i,j,Math.min(1,mu));
      const d=cross(n,eye),s=norm(d)>1e-9?unit(d,k+' transverse axis'):
        unit(sub(camera.right,scale(eye,dot(camera.right,eye))),k+' transverse axis');
      const reflectedRay=sub(scale(n,2*mu),eye),transmittedRay=f.critical?null:
        sum3(scale(eye,-i/j),scale(n,mu*i/j),scale(n,-f.txCos));
      const H=basisPoly(dot(eye,camera.right),dot(eye,camera.up)).map((v,i)=>(i===0?1:0)-v),
        N=basisPoly(dot(s,camera.right),dot(s,camera.up));
      const glare=[f.rp*reflected,f.rs*reflected-f.rp*reflected].map(v=>v*filterTransmission/2),
        detail=[(1-f.rp)*through,(f.rp-f.rs)*through].map(v=>v*filterTransmission/2);
      const bareG=(f.rs+f.rp)*reflected/2,bareD=(2-f.rs-f.rp)*through/2;
      return {bands:{glare,detail,total:[glare[0]+detail[0],glare[1]+detail[1]]},denominator:H,numerator:N,
        rs:f.rs,rp:f.rp,critical:f.critical,incidenceDeg:Math.acos(Math.min(1,mu))/rad,
        reflectedRay,transmittedRay,open:{glare:bareG,detail:bareD,total:bareG+bareD}};
    });
    const logical=[];
    let arcs=full(),conflict;
    for(const id of T.ids){
      need(P.ids.includes(id),id+' target needs a declared patch');
      const b=fields(T.o[id],keys,id+' target'),model=parsed[id],m=Object.keys(b);
      need(m.length>0,id+' target needs at least one band');
      for(const field of keys.filter(k=>Object.hasOwn(b,k))){
        const limits=b[field];need(tuple(limits,2,0,16),id+' '+field+' needs bounded [min,max]');
        const [lo,hi]=copy(limits);need(lo<=hi,id+' reversed '+field+' band');
        logical.push({patch:id,field,lo,hi});
        const [base,slope]=model.bands[field];
        for(const [bound,sign,edge] of [[lo,1,'min'],[hi,-1,'max']]){
          const poly=model.denominator.map((v,j)=>sign*((base-bound)*v+slope*model.numerator[j]));
          const old=arcs;arcs=intersections(arcs,allowed(poly));
          if(old.length&&!arcs.length)conflict={patch:id,field,edge,limit:bound};
        }
      }
    }
    const circularArcs=circular(arcs),usable=circularArcs.filter(([l,h])=>h-l+eps>=2*reserveDeg*rad)
      .sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])||a[0]-b[0]);
    const g=usable[0],angle=g?mod((g[0]+g[1])/2,pi):null,
      choice=g?{angleDeg:angle/rad,reserveDeg:(g[1]-g[0])/(2*rad),...show(parsed,P.ids,logical,angle)}:null;
    const pass=choice?.withinTargets===true;
    const result={...flags,state:pass?'planned':'blocked',arcs:publicArcs(circularArcs),
      open:values(P.ids,id=>({...parsed[id].open})),
      ...(pass?{choice}:{conflict:conflict??{reason:choice?'numerical-recheck':'rotation-reserve',requiredDeg:reserveDeg}})};
    saved.set(result,{parsed,roles:P.ids,logical});return result;
  }

  function show(parsed,roles,logical,angle){
    const patches=values(roles,id=>{
      const q=parsed[id];
      return {...at(q,angle),rs:q.rs,rp:q.rp,critical:q.critical,incidenceDeg:q.incidenceDeg,
        reflectedRay:[...q.reflectedRay],transmittedRay:q.transmittedRay?[...q.transmittedRay]:null};
    });
    const failures=logical.filter(g=>patches[g.patch][g.field]<g.lo-1e-8||patches[g.patch][g.field]>g.hi+1e-8)
      .map(g=>({...g,found:patches[g.patch][g.field]}));
    return {patches,withinTargets:!failures.length,failures};
  }
  function sample(original,angleDeg){
    const q=saved.get(original);need(q,'sample needs the original polarFit plan');
    need(num(angleDeg,-360,360),'angleDeg must be bounded by ±360');
    const angle=mod(angleDeg*rad,pi);
    return {...flags,state:'modeled',angleDeg:angle/rad,...show(q.parsed,q.roles,q.logical,angle)};
  }
  return {globals:{polarFit:{plan,sample}}};
}
