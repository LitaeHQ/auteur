// Static first-order specular rehearsal acoustics; no audio or game access.
import { isProxy } from 'node:util/types';

const ex='const a=roomSound.plan({listener:{pos:[0,0,1.2],forward:[0,1,0]},emitter:[0,4,1.2],walls:[{id:"right",center:[3,2,1.2],u:[0,1,0],v:[0,0,1],size:[8,3],lossDb:-8,lowPassHz:2200}]}); ';
const tags=['foley','audio','room','echo','reflection','specular','sound design','stereo'];
export const api=[{
  name:'roomSound.plan',
  sig:'roomSound.plan({listener:{pos,forward,up?},emitter,walls?,occluders?,soundSpeed?,referenceM?,origin?,maxDelayMs?,dryDb?,wetDb?,edgeMarginM?})',
  returns:'{state:"planned"|"blocked",source,paths,excluded,geometryVerified:null,audibilityVerified:null,executed:false}',
  tags,summary:'Offline. Compute direct and first-order early reflections from finite supplied walls, screen both reflection legs, and report modeled arrivals, pan and losses. No sound recording, playback or game calls. Use tools/post/render-room-reflections.mjs for a local stereo rehearsal WAV.',
  example:ex+'return a',
},{
  name:'roomSound.taps',
  sig:'roomSound.taps(originalPlan, sampleRate)',
  returns:'{state:"sampled",sampleRate,taps:[{id,wholeFrame,fraction,gains,lowPassHz}]}',
  tags,summary:'Offline. Project original modeled arrivals to causal two-sample fractional delay taps; no WAV or game access.',
  example:ex+'return roomSound.taps(a,48000)',
}];

const meta={source:'supplied-static-acoustic-model',executed:false,audibilityVerified:null,geometryVerified:null};
const limits='First-order, static geometric paths only. No diffraction, frequency-dependent surface model, late reverb, HRTF, game acoustics, or measured impulse response.';
const eps=1e-8;
const number=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const id=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='direct';
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const sum=(a,b)=>a.map((x,i)=>x+b[i]);
const scale=(a,s)=>a.map(x=>x*s);
const length=x=>Math.hypot(...x);
const unit=a=>scale(a,1/length(a));
const clamp=x=>Math.min(1,Math.max(-1,x));
const amp=dB=>10**(dB/20);
const compare=(x,y)=>x<y?-1:x>y?1:0;

function copy(input,need) {
  let left=1000;
  function read(o,depth) {
    need(--left>0&&depth<=7,'exceeded plain-data budget');
    if(typeof o==='string'||typeof o==='number'||typeof o==='boolean') return o;
    need(o!==null&&typeof o==='object'&&!isProxy(o),'expected only plain data');
    const arr=Array.isArray(o),proto=Object.getPrototypeOf(o),keys=Reflect.ownKeys(o);
    need(arr||proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null,'expected plain records');
    if(arr) need(keys.pop()==='length'&&keys.length===o.length&&keys.length<=12,'expected a dense bounded array');
    const d=arr?[]:Object.create(null);
    keys.forEach((k,i)=>{
      need(typeof k==='string'&&k.length<=32&&(!arr||k===String(i)),'unexpected key');
      const p=Object.getOwnPropertyDescriptor(o,k);
      need(p.enumerable&&'value' in p,'only own data properties, not accessors');
      d[k]=read(p.value,depth+1);
    });
    return d;
  }
  return read(input,0);
}

// Intersect a finite segment with an inclusive axis-aligned box of any
// dimension. Open-end deletion is for checking finite planes: a leg's
// shared modeled endpoint is not a second obstructing wall.
function slab(a,b,min,max,inside=[0,1]) {
  let [lo,hi]=inside;
  for(let i=0;i<a.length;i++) {
    const m=b[i]-a[i];
    if(Math.abs(m)<=eps) {if(a[i]<min[i]-eps||a[i]>max[i]+eps) return false;continue;}
    const x=(min[i]-a[i])/m,y=(max[i]-a[i])/m;
    lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));
    if(lo>hi+eps) return false;
  }
  return hi>=lo-eps;
}
function wallLocal(w,p) {
  const d=sub(p,w.center);
  return [dot(d,w.u),dot(d,w.v),dot(d,w.n)];
}
function hitsWall(w,p,q) {
  const [a,b]=[wallLocal(w,p),wallLocal(w,q)],max=w.half,min=max.map(x=>-x);
  if(Math.abs(a[2])<=eps&&Math.abs(b[2])<=eps)
    return slab(a.slice(0,2),b.slice(0,2),min,max,[eps,1-eps]);
  const den=a[2]-b[2];
  if(Math.abs(den)<=eps) return false;
  const t=a[2]/den;
  if(t<=eps||t>=1-eps) return false;
  return [0,1].every(i=>Math.abs(a[i]+t*(b[i]-a[i]))<=max[i]+eps);
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('roomSound: '+why);};
  const fields=(o,ks,label)=>need(object(o)&&Object.keys(o).every(x=>ks.includes(x)),'invalid '+label+' fields');
  const vec=(x,extent=200)=>Array.isArray(x)&&x.length===3&&x.every(y=>number(y,-extent,extent));

  function plan(input) {
    const d=copy(input,need);
    fields(d,['listener','emitter','walls','occluders','soundSpeed','referenceM','origin','maxDelayMs','dryDb','wetDb','edgeMarginM'],'room spec');
    const {listener,emitter,walls=[],occluders=[],soundSpeed=343,referenceM=1,origin='direct-distance',
      maxDelayMs=300,dryDb=0,wetDb=-3,edgeMarginM=.02}=d;
    fields(listener,['pos','forward','up'],'listener');
    const {pos,forward,up=[0,0,1]}=listener;
    need(vec(pos)&&vec(emitter)&&vec(forward)&&vec(up)&&length(forward)>eps&&length(up)>eps&&
      length(cross(unit(forward),unit(up)))>.001,'listener needs nonparallel axes and valid supplied coordinates');
    const right=unit(cross(unit(forward),unit(up))),directM=length(sub(pos,emitter));
    need(directM>.05&&directM<=200,'emitter/listener separation must be >.05 and <=200 metres');
    need(number(soundSpeed,300,370)&&number(referenceM,.05,30)&&number(maxDelayMs,.1,500)&&
      ['direct-distance','emission'].includes(origin)&&number(dryDb,-60,0)&&number(wetDb,-60,0)&&
      number(edgeMarginM,0,.25),'invalid sound speed, reference distance, gain, origin or edge margin');
    need(Array.isArray(walls)&&walls.length<=8&&Array.isArray(occluders)&&occluders.length<=12,
      'use at most eight finite walls and twelve boxes');

    const names=new Set();
    function unique(n) {need(id(n)&&!names.has(n),'surface and occluder IDs must be unique');names.add(n);}
    const surfaces=walls.map(w=>{
      fields(w,['id','center','u','v','size','lossDb','lowPassHz'],'wall');
      const {id,center,u,v,size,lossDb=-8,lowPassHz}=w;
      unique(id);
      need(vec(center)&&vec(u)&&vec(v)&&length(u)>eps&&length(v)>eps&&Math.abs(dot(unit(u),unit(v)))<=1e-6&&
        Array.isArray(size)&&size.length===2&&size.every(x=>number(x,.1,200)),'wall needs orthogonal axes and finite full dimensions');
      need(number(lossDb,-60,0)&&(lowPassHz===undefined||number(lowPassHz,150,10000)),'invalid wall damping');
      const U=unit(u),n=unit(cross(U,unit(v))),V=cross(n,U);
      return {id,center,u:U,v:V,n,half:size.map(x=>x/2),lossDb,lowPassHz:lowPassHz??null};
    });
    const blocks=occluders.map(b=>{
      fields(b,['id','min','max'],'occluder');
      unique(b.id);
      need(vec(b.min)&&vec(b.max)&&b.min.every((x,i)=>b.max[i]-x>.01),'occluder needs a positive-volume box');
      return b;
    });
    const endOnWall=(pt,w)=>{const [u,v,n]=wallLocal(w,pt);
      return Math.abs(n)<.005&&Math.abs(u)<=w.half[0]&&Math.abs(v)<=w.half[1];};
    need(!surfaces.some(w=>endOnWall(pos,w)||endOnWall(emitter,w)),
      'listener or emitter lies on an opaque wall; move the endpoint into a modeled open region');
    const hits=(a,b,ignore)=>[...new Set([
      ...blocks.filter(q=>slab(a,b,q.min,q.max)).map(q=>q.id),
      ...surfaces.filter(w=>w.id!==ignore&&hitsWall(w,a,b)).map(w=>w.id),
    ])].sort(compare);
    const paths=[],excluded=[];
    const originM=origin==='direct-distance'?directM:0;
    function arrive(id,kind,last,lengthM,lossDb,lowPassHz,point) {
      const delayMs=(Math.max(lengthM-originM,0)/soundSpeed)*1000;
      if(delayMs>maxDelayMs+eps) {excluded.push({id,reason:'after_delay_budget',delayMs});return;}
      const pan=clamp(dot(unit(sub(last,pos)),right)),p=(pan+1)*Math.PI/4;
      const gain=Math.min(1,referenceM/lengthM)*amp(lossDb);
      paths.push({id,kind,lengthM,delayMs,pan,gain,gains:[gain*Math.cos(p),gain*Math.sin(p)],point,lowPassHz});
    }
    const obstruction=hits(emitter,pos);
    if(obstruction.length) excluded.push({id:'direct',reason:'occluded',legs:[obstruction]});
    else arrive('direct','direct',emitter,directM,dryDb,null,null);
    for(const w of surfaces) {
      const a=dot(sub(emitter,w.center),w.n),b=dot(sub(pos,w.center),w.n);
      if(Math.abs(a)<.01||Math.abs(b)<.01||a*b<0) {
        excluded.push({id:w.id,reason:'not_a_same_side_specular_pair'});continue;
      }
      const image=sub(emitter,scale(w.n,2*a)),s=b/(a+b);
      const point=sum(pos,scale(sub(image,pos),s));
      const [x,y]=wallLocal(w,point),edge=Math.min(w.half[0]-Math.abs(x),w.half[1]-Math.abs(y));
      if(edge<edgeMarginM) {excluded.push({id:w.id,reason:edge<0?'outside_finite_wall':'ambiguous_near_wall_edge',point});continue;}
      const legs=[hits(emitter,point,w.id),hits(point,pos,w.id)];
      if(legs.some(x=>x.length)) {excluded.push({id:w.id,reason:'occluded',legs,point});continue;}
      const dist=length(sub(emitter,point))+length(sub(pos,point));
      arrive(w.id,'reflection',point,dist,w.lossDb+wetDb,w.lowPassHz,point);
    }
    // A duplicated or coincident panel cannot be treated as independent
    // extra acoustic gain merely because both rows have distinct names.
    const repeated=new Set();
    for(let i=0;i<paths.length;i++) for(let j=i+1;j<paths.length;j++) {
      const a=paths[i],b=paths[j];
      if(a.point&&b.point&&length(sub(a.point,b.point))<.01&&Math.abs(a.lengthM-b.lengthM)<.02) {
        repeated.add(a.id);repeated.add(b.id);
      }
    }
    for(const id of [...repeated].sort(compare)) excluded.push({id,reason:'coincident_reflection_witness'});
    const accepted=paths.filter(p=>!repeated.has(p.id)).sort((a,b)=>a.delayMs-b.delayMs||compare(a.id,b.id));
    const result={...meta,state:accepted.length?'planned':'blocked',origin,originDistanceM:originM,
      directDistanceM:directM,soundSpeed,paths:structuredClone(accepted),excluded,limits};
    if(accepted.length) plans.set(result,accepted);
    return result;
  }

  function taps(p,sampleRate) {
    const paths=plans.get(p);
    need(paths,'use the original successful acoustic model from this run');
    need([24000,32000,44100,48000].includes(sampleRate),'choose a supported explicit sample rate');
    return {...meta,state:'sampled',sampleRate,taps:paths.map(({id,delayMs,gains,lowPassHz})=>{
      const at=delayMs*sampleRate/1000,k=Math.floor(at),f=at-k;
      return {id,wholeFrame:k,fraction:f,gains:[...gains],lowPassHz};
    }),limits};
  }
  return {globals:{roomSound:{plan,taps}}};
}
