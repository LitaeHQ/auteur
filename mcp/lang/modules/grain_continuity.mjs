// Plan a small, explicit reference-to-target grain transfer in local picture code space.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const api=[{
  name:'grainContinuity.plan',tags:['film grain','texture finishing','grain continuity','reference plate','luma noise','offline'],
  sig:'grainContinuity.plan({format,title,rate,raster,transfer,levels,seed,reference:{clean,grain,frames},learn,heldOut,target:{clean,frames,cuts,protect,check}})',
  returns:'{state:"planned",clock,raster,lumaLevels,learn,heldOut,targetCheck,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded additive luma grain from an exact aligned clean/grained example, prove its tonal strength and spatial/temporal statistics on later frames, then render and verify a different local clean target. This plan reads no media and makes no live claim.',
  example:'const media=(f,k)=>({file:f+".mov",sha256:k.repeat(64)}); const w=(a,b)=>({span:[a,b],box:[12,8,96,64]}); return grainContinuity.plan({format:"auteur.grain-continuity/1",title:"Night arrival",rate:"24000/1001",raster:[128,80],transfer:"srgb",levels:[30,96,158,220],seed:8675309,reference:{clean:media("reference-clean","a"),grain:media("reference-grain","b"),frames:24},learn:w(0,12),heldOut:w(12,24),target:{clean:media("target-clean","c"),frames:24,cuts:[0,12],protect:[[0,0,6,8]],check:w(0,24)}});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rates=new Set(['24000/1001','24/1','25/1','30000/1001','30/1','48/1','50/1','60000/1001','60/1']);
const maximum=116*1024*1024;

export function install({GtaError}){
  const hidden=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('grainContinuity: '+s);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'require own data fields');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),k=Reflect.ownKeys(o);
    need((p===null||p&&!isProxy(p)&&Object.getPrototypeOf(p)===null)&&k.every(x=>typeof x==='string'&&keys.includes(x)),
      'invalid manifest field');
    return Object.fromEntries(k.map(x=>[x,value(o,x)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'expected dense bounded array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function media(m){
    const o=rec(m,['file','sha256']);
    need(typeof o.file==='string'&&portablePath(o.file)&&/\.mov$/i.test(o.file)&&hash(o.sha256),'need relative MOV and known lowercase digest');
    return o;
  }
  function plan(x){
    const o=rec(x,['format','title','rate','raster','transfer','levels','seed','reference','learn','heldOut','target']);
    const {format,title,rate,transfer,seed}=o,[w,h]=list(o.raster,2,2);
    need(format==='auteur.grain-continuity/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      rates.has(rate)&&['srgb','rec709'].includes(transfer)&&int(w,64,1920)&&int(h,48,1080)&&int(seed,1,4294967295),
      'invalid manifest, raster, exact rate, seed or SDR transfer');
    const levels=list(o.levels,3,6);
    need(levels.every((v,i)=>int(v,16,239)&&(!i||v-levels[i-1]>=20)),'provide increasing luma centers at least 20 codes apart');
    const ref=rec(o.reference,['clean','grain','frames']),tar=rec(o.target,['clean','frames','cuts','protect','check']);
    const frames=(n,min)=>int(n,min,144)&&n*w*h*3<=maximum;
    need(frames(ref.frames,16)&&frames(tar.frames,10)&&3*w*h*(2*ref.frames+2*tar.frames)<=410*1024*1024,
      'reference and target exceed exact-frame/decoded resource bounds or are too short');
    const reference={clean:media(ref.clean),grain:media(ref.grain),frames:ref.frames},clean=media(tar.clean);
    const files=[reference.clean,reference.grain,clean];
    need(new Set(files.map(x=>x.file.toLowerCase())).size===3&&new Set(files.map(x=>x.sha256)).size===3,
      'give three independently identified reference and target clips');
    function box(x,min){
      const [a,b,c,d]=list(x,4,4);
      need(int(a,0,w-min)&&int(b,0,h-min)&&int(c,min,w-a)&&int(d,min,h-b),'sample or protection box outside the common raster');
      return [a,b,c,d];
    }
    function window(x,n,min){
      const z=rec(x,['span','box']),[a,b]=list(z.span,2,2);
      need(int(a,0,n-min)&&int(b,a+min,n),'proof needs an explicit frame span with enough samples');
      return {span:[a,b],box:box(z.box,20)};
    }
    const learn=window(o.learn,ref.frames,7),heldOut=window(o.heldOut,ref.frames,7),check=window(tar.check,tar.frames,8);
    need(learn.span[1]<=heldOut.span[0]&&heldOut.span[1]-learn.span[0]>=Math.ceil(ref.frames*.65),
      'distinct later reference frames must be withheld across a meaningful span');
    const cuts=list(tar.cuts??[0],1,12),protect=list(tar.protect,1,8).map(x=>box(x,2));
    need(cuts[0]===0&&cuts.every((v,i)=>int(v,0,tar.frames-3)&&(!i||v-cuts[i-1]>=3)),
      'cut list must begin at zero and leave at least three frames in each new segment');
    const [xa,ya,wa,ha]=check.box;
    need(protect.every(([x,y,a,b])=>xa+wa+4<=x||ya+ha+4<=y||x+a+4<=xa||y+b+4<=ya),
      'target measurement cannot touch a protected box or its four-pixel feather');
    const clock={rate,referenceFrames:ref.frames,targetFrames:tar.frames},raster=[w,h];
    const cfg={format,title,transfer,raster,clock,levels,seed,reference,learn,heldOut,target:{clean,frames:tar.frames,cuts,protect,check}};
    const out={state:'planned',title,clock,raster,lumaLevels:levels,learn,heldOut,targetCheck:check,protectedBoxes:protect.length,
      filesRead:false,verified:null,gameVerified:null};
    hidden.set(out,structuredClone(cfg));
    return out;
  }
  function local(o){need(hidden.has(o),'use original grain plan');return structuredClone(hidden.get(o));}
  return {globals:{grainContinuity:{plan}},local};
}
