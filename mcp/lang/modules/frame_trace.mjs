// Plan a native picture-only trace rail. No file reads, recognition or trust claims here.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';
import { install as makeClock } from './timecode_ingest.mjs';

export const traceRailWidth=240;
export const api=[{
  name:'frameTrace.plan',tags:['dailies trace','QR frame address','picture fingerprint','review rail','offline'],
  sig:'frameTrace.plan({format,title,reviewTag,clock,origin,frames,raster,transfer,source:{file,sha256}})',
  returns:'{state:"planned",clock,nativePicture,deliverableRaster,reviewTag,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan a real native movie with a separate visible QR/timecode rail outside unchanged source picture pixels. Reopened movies can be fully verified against source; a still scan can only recognize a code/address. This plan reads nothing.',
  example:'return frameTrace.plan({format:"auteur.frame-trace/1",title:"Night arrival dailies",reviewTag:"NIGHT-3",clock:{rate:"24000/1001",dropFrame:false},origin:"01:00:00:00",frames:24,raster:[640,360],transfer:"srgb",source:{file:"camera.mov",sha256:"a".repeat(64)}});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function install({GtaError}){
  const time=makeClock({GtaError}).globals.timecodeIngest,plans=new WeakMap(),
    need=(ok,s)=>{if(!ok)throw new GtaError('frameTrace: '+s);};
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
    const o=rec(x,['format','title','reviewTag','clock','origin','frames','raster','transfer','source']),
      {format,title,reviewTag,origin,frames,transfer}=o,clock=rec(o.clock,['rate','dropFrame']),[w,h]=list(o.raster,2,2);
    need(format==='auteur.frame-trace/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      typeof reviewTag==='string'&&/^[A-Z0-9][A-Z0-9_-]{0,15}$/.test(reviewTag)&&
      int(w,96,1920-traceRailWidth)&&int(h,278,1080)&&typeof origin==='string'&&int(frames,2,144)&&
      ['srgb','rec709'].includes(transfer),
      'invalid exact clock, bounded native raster, or public-facing review tag');
    const source=rec(o.source,['file','sha256']);
    need(typeof source.file==='string'&&portablePath(source.file)&&/\.mov$/i.test(source.file)&&hash(source.sha256),
      'provide an explicit local MOV and known lowercase digest');
    need((w+traceRailWidth)*h*3*frames<=178*1024*1024,'native picture plus rail is outside local decoded resource bounds');
    const a=time.frame(clock,[{code:origin,day:0}]).rows[0],last=time.label(clock,[a.absoluteFrame+frames-1]).rows[0];
    need(last.day===0,'the native review and all visible addresses must fit a single day');
    const codes=[];
    for(let i=0;i<frames;i+=48)codes.push(...time.label(clock,Array.from({length:Math.min(48,frames-i)},(_,k)=>a.absoluteFrame+i+k)).rows.map(x=>x.code));
    const nativePicture=[w,h],deliverableRaster=[w+traceRailWidth,h],cfg={
      format,title,reviewTag,clock:{...clock,origin,last:last.code,frames},nativePicture,deliverableRaster,transfer,source,codes,
    };
    const out={state:'planned',title,reviewTag,clock:cfg.clock,nativePicture,deliverableRaster,filesRead:false,verified:null,gameVerified:null};
    plans.set(out,structuredClone(cfg));return out;
  }
  function local(o){need(plans.has(o),'use the original frame trace plan');return structuredClone(plans.get(o));}
  return {globals:{frameTrace:{plan}},local};
}
