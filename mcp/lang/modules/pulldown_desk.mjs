// Author exact-clock isolated 3:2 edits. Only the local CLI opens or produces media.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const api=[{
  name:'pulldownDesk.plan',
  tags:['time','picture finishing','inverse telecine','3:2 pulldown','frame cadence','restore original frames','editorial','offline'],
  sig:'pulldownDesk.plan({format,title,source:{file,sha256,mode,transfer},raster:[width,height],runs:[{id,cycles,learnCycles}],witnesses?:[{frame,sha256RGB}]})',
  returns:'{state:"planned",clock,raster,runs,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded exact inverse 3:2 pulldown on local lossless RGB picture. Model training and disjoint validation must distinguish the same cadence within each authored run. Outputs a real 24000/1001 MOV only through the local media command; this plan reads nothing and never promises success.',
  example:'return pulldownDesk.plan({format:"auteur.pulldown-desk/1",title:"Night arrival",source:{file:"takes/weave.mov",sha256:"a".repeat(64),mode:"woven-fields",transfer:"srgb"},raster:[1920,1080],runs:[{id:"walk",cycles:4,learnCycles:2},{id:"reaction",cycles:4,learnCycles:2}]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,24}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const maxDecoded=288*1024*1024;

export function install({GtaError}){
  const plans=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('pulldownDesk: '+s);};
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
  function plan(x){
    const o=rec(x,['format','title','source','raster','runs','witnesses']),source=rec(o.source,['file','sha256','mode','transfer']);
    const {format,title}=o,[w,h]=list(o.raster,2,2);
    need(format==='auteur.pulldown-desk/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title),
      'invalid format or title');
    need(typeof source.file==='string'&&portablePath(source.file)&&/\.mov$/i.test(source.file)&&digest(source.sha256),
      'provide a bounded relative .mov and known lowercase SHA-256');
    need(['woven-fields','held-frames'].includes(source.mode)&&['srgb','rec709'].includes(source.transfer),
      'declare hard-woven fields or held whole frames and the supplied SDR transfer');
    need(int(w,16,1920)&&int(h,16,1080)&&(source.mode!=='woven-fields'||h%2===0),
      'raster must be bounded and woven input must have even height');
    const woven=source.mode==='woven-fields',sourceCycleFrames=woven?5:10,sourceNumerator=woven?30000:60000;
    let inAt=0,outAt=0;
    const ids=new Set(),runs=list(o.runs,1,6).map(item=>{
      const r=rec(item,['id','cycles','learnCycles']);
      need(id(r.id)&&!ids.has(r.id)&&int(r.cycles,4,36)&&int(r.learnCycles,2,r.cycles-2),
        'give each run a distinct id, four or more full cycles and at least two cycles for each proof phase');
      ids.add(r.id);
      const n=sourceCycleFrames*r.cycles,m=4*r.cycles,seg={
        id:r.id,cycles:r.cycles,learnCycles:r.learnCycles,validationCycles:r.cycles-r.learnCycles,
        source:[inAt,inAt+n],picture:[outAt,outAt+m],
      };
      inAt+=n;outAt+=m;
      return seg;
    });
    need(inAt<=300&&outAt<=160&&inAt*w*h*3<=maxDecoded&&(inAt+outAt)*w*h*3<=432*1024*1024,
      'total bounded picture proof/decode budget exceeded');
    const clock={
      source:{rate:sourceNumerator+'/1001',frames:inAt,unit:woven?'woven-sample':'held-frame'},
      picture:{rate:'24000/1001',frames:outAt,unit:'progressive-frame'},
      duration:{numerator:outAt*1001,denominator:24000},sourceCycleFrames,pictureCycleFrames:4,
    };
    const anchors=new Set(),witnesses=list(o.witnesses??[],0,18).map(value=>{
      const r=rec(value,['frame','sha256RGB']);
      need(int(r.frame,0,outAt-1)&&!anchors.has(r.frame)&&digest(r.sha256RGB)&&
        runs.some(q=>r.frame>=q.picture[0]+4*q.learnCycles&&r.frame<q.picture[1]),
        'each optional independent RGB witness must identify a distinct output frame in the held-out portion');
      anchors.add(r.frame);
      return r;
    });
    const cfg={format,title,source,clock,raster:[w,h],runs,witnesses};
    const out={state:'planned',title,clock,raster:cfg.raster,runs,proof:{
      learning:'unique repeat pattern on training prefix',validation:'unchanged pattern on disjoint source suffix',independentRGBWitnesses:witnesses.length,
    },filesRead:false,verified:null,gameVerified:null};
    plans.set(out,structuredClone(cfg));
    return out;
  }
  function local(out){const x=plans.get(out);need(x,'use original pulldown plan');return structuredClone(x);}
  return {globals:{pulldownDesk:{plan}},local};
}
