// A portable, exact input contract for a local supplied-media witness review.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {portablePath} from './delivery_bag.mjs';

const sample=`const spec={format:"auteur.take-witness/1",title:"Parcel slides",clip:{file:"take.mov",sha256:"a".repeat(64),size:[192,108]},track:{search:[10,20,110,85],rgb:[235,132,48],tolerance:18,minPixels:35,maxPixels:300,maxRivalPermille:60},controls:[{id:"reference",rect:[120,20,185,85],minTexture:12,maxMeanDelta:4,maxChangedPermille:80}],windows:[{id:"empty",from:0,to:3,target:"absent"},{id:"start",from:12,to:15,target:"present",inside:[20,24,44,80]},{id:"moved",from:30,to:33,target:"present",inside:[62,24,90,80],relativeTo:"start",delta:[24,64,-6,6]},{id:"restored",from:50,to:53,target:"absent"}]};`;
export const api=[{
  name:'takeWitness.plan',sig:'takeWitness.plan({format,title,clip,track,controls,windows})',
  returns:'{state:"planned",inputSha256,clip,windowCount,sampledFrames,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded checks on an exact supplied original movie: named presentation-frame windows, one explicit colour-signature target, fixed reference regions, measured movement and recovery. No file read here. Local review decodes actual bytes separately; it never identifies game entities or proves cleanup. See docs/take-witness.md.',
  example:sample+'return takeWitness.plan(spec)',
  tags:['fixed reference','target motion','video witness','restoration review','supplied movie','offline evidence','safe review'],
}];
const ident=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype);
const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const plain=x=>x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x)&&
  (()=>{const p=Object.getPrototypeOf(x);return p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null;})();
const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export const witnessDigest=x=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
const overlap=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
const area=a=>(a[2]-a[0])*(a[3]-a[1]);
const inside=(a,b)=>a[0]>=b[0]&&a[1]>=b[1]&&a[2]<=b[2]&&a[3]<=b[3];
export const limits='Decoded samples of an authored colour signature and fixed reference regions, not identity, physical motion, between-frame coverage, captured synchronization, real-world cleanup, optical focus, runtime or approval.';
export function install({GtaError}){
  const need=(x,msg)=>{if(!x)throw new GtaError('takeWitness: '+msg);};
  const saved=new WeakMap();
  function own(o,k){const v=Object.getOwnPropertyDescriptor(o,k);need(v?.enumerable&&Object.hasOwn(v,'value'),'plain own fields only');return v.value;}
  function fields(o,keys){
    need(plain(o),'expected own data object');const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string'&&keys.includes(k)),'unexpected input fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function array(x,a,b,msg){
    need(Array.isArray(x)&&!isProxy(x)&&int(x.length,a,b)&&Reflect.ownKeys(x).length===x.length+1,msg);
    return Array.from({length:x.length},(_,i)=>own(x,i));
  }
  function plan(raw){
    const o=fields(raw,['format','title','clip','track','controls','windows']);
    need(o.format==='auteur.take-witness/1'&&typeof o.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .,()_-]{0,63}$/.test(o.title),'need a stable supplied-media review title');
    const c=fields(o.clip,['file','sha256','size']),dims=array(c.size,2,2,'clip must declare the decoded raster');
    const [width,height]=dims;
    need(portablePath(c.file)&&/\.(?:mov|mp4)$/i.test(c.file)&&hash(c.sha256)&&int(width,64,1280)&&int(height,48,720),'need bounded local MOV/MP4, expected SHA-256 and 64x48–1280x720 raster');
    function rect(raw,label){
      const a=array(raw,4,4,label+' must be four integer edges');
      need(a.every((v,i)=>int(v,0,i%2?height:width))&&a[2]-a[0]>=4&&a[3]-a[1]>=4,label+' needs a bounded positive pixel region');
      return a;
    }
    const t=fields(o.track,['search','rgb','tolerance','minPixels','maxPixels','maxRivalPermille']),search=rect(t.search,'target search');
    const rgb=array(t.rgb,3,3,'target RGB must be three channels'),maxRivalPermille=t.maxRivalPermille??100;
    need(rgb.every(x=>int(x,0,255))&&Math.max(...rgb)-Math.min(...rgb)>=35&&int(t.tolerance,2,44)&&
      int(t.minPixels,8,Math.min(4096,area(search)))&&int(t.maxPixels,t.minPixels,area(search))&&int(maxRivalPermille,0,350),
      'target needs a distinguishable supplied colour, explicit pixel limits and bounded rival tolerance');
    const track={search,rgb,tolerance:t.tolerance,minPixels:t.minPixels,maxPixels:t.maxPixels,maxRivalPermille};
    const ids=new Set(),controls=array(o.controls,1,4,'declare 1–4 fixed independent references').map(v=>{
      const k=fields(v,['id','rect','minTexture','maxMeanDelta','maxChangedPermille','pixelDelta']),box=rect(k.rect,'reference');
      const pixelDelta=k.pixelDelta??15;
      need(ident(k.id)&&!ids.has(k.id)&&!overlap(search,box)&&area(box)>=96&&int(k.minTexture,8,128)&&
        num(k.maxMeanDelta,0,24)&&int(k.maxChangedPermille,0,350)&&int(pixelDelta,4,64),'invalid or overlapping target/reference controls');
      ids.add(k.id);return {id:k.id,rect:box,minTexture:k.minTexture,maxMeanDelta:k.maxMeanDelta,maxChangedPermille:k.maxChangedPermille,pixelDelta};
    });
    need(controls.every((k,i)=>controls.slice(0,i).every(r=>!overlap(k.rect,r.rect))),'references must not share pixels');
    const previousWindows=new Map();let total=0,last=0,moved=0;
    const windows=array(o.windows,4,8,'declare baseline, a start and measured movement, and recovery').map((v,i,seq)=>{
      const k=fields(v,['id','from','to','target','inside','relativeTo','delta']);
      need(ident(k.id)&&!previousWindows.has(k.id)&&int(k.from,last,1798)&&int(k.to,k.from+2,1800)&&k.to-k.from<=36,
        'windows must be unique, increasing, disjoint, and each cover 2–36 presentation frames');
      last=k.to;total+=k.to-k.from;
      need(['absent','present'].includes(k.target),'target must be present or absent');
      const crop=k.target==='present'?rect(k.inside,'target hold'):null;
      need(crop?inside(crop,search):k.inside===undefined,'a present hold bounds its entire component within the search; an absence has no hold box');
      const reference=k.relativeTo??null,delta=k.delta===undefined?null:array(k.delta,4,4,'delta requires four component centroid thresholds');
      const ref=reference===null?null:previousWindows.get(reference);
      need(delta?crop&&ref?.target==='present'&&delta.every((n,j)=>num(n,j<2?-width:-height,j<2?width:height))&&
        delta[0]<=delta[1]&&delta[2]<=delta[3]&&(delta[0]>=1||delta[1]<=-1||delta[2]>=1||delta[3]<=-1):reference===null,
        'each motion witness must compare a prior present window and require signed nonzero movement');
      if(delta)moved++;
      const w={id:k.id,from:k.from,to:k.to,target:k.target,inside:crop,relativeTo:reference,delta};
      previousWindows.set(k.id,w);return w;
    });
    need(total<=136&&moved>=1&&windows[0].target==='absent'&&windows.at(-1).target==='absent',
      'need explicit absent baseline and recovery, at least one signed movement, and at most 136 selected frames');
    const m={format:o.format,title:o.title,clip:{file:c.file,sha256:c.sha256,size:dims},track,controls,windows};
    const r={state:'planned',inputSha256:witnessDigest(m),clip:m.clip,windowCount:windows.length,sampledFrames:total,
      filesRead:false,verified:null,gameVerified:null,limits};
    const out=structuredClone(r);saved.set(out,m);return out;
  }
  // Public mutation cannot change the local normative input.
  function local(p){const v=saved.get(p);need(v,'use the original takeWitness plan');return structuredClone(v);}
  return {globals:{takeWitness:{plan}},local};
}
