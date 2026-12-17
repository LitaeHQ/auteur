// Public authoring for a silent, opaque redaction proof. No source pixels or files read here.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const api=[{
  name:'privacyCut.plan',tags:['privacy','redact','scrub overlay','silent review','irreversible opaque mask','offline','local picture'],
  sig:'privacyCut.plan({format,title,clock,raster,transfer,source,witness,tracks:[{id,fromFrame,toFrame,keys:[{frame,rect}],paddingPx?}],borderPx?,maxRedactionPct?,fillCode?})',
  returns:'{state:"planned",clock,raster,tracks,policy,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded opaque picture-only redaction at a native master clock. Separate per-frame spatial witness clips mark known required and protected pixels; the local exporter must check every frame and reopen exact pixels before a new silent clean carrier is made.',
  example:'return privacyCut.plan({format:"auteur.privacy-cut/1",title:"Night arrival review",clock:{rate:"24000/1001",frames:24},raster:[320,180],transfer:"srgb",source:{file:"camera.mov",sha256:"a".repeat(64)},witness:{file:"private-masks.mov",sha256:"b".repeat(64)},borderPx:2,tracks:[{id:"statusToken",fromFrame:4,toFrame:19,paddingPx:3,keys:[{frame:4,rect:[22,16,75,31]},{frame:18,rect:[57,25,110,40]}]}]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,26}$/.test(x);
const rates=new Set(['24000/1001','24/1','25/1','30000/1001','30/1','48/1','50/1','60000/1001','60/1']);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function install({GtaError}){
  const plans=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('privacyCut: '+s);};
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
    const o=rec(x,['format','title','clock','raster','transfer','source','witness','tracks','borderPx','maxRedactionPct','fillCode']);
    const {format,title,transfer,borderPx=2,maxRedactionPct=28,fillCode=24}=o,[w,h]=list(o.raster,2,2);
    const clock=rec(o.clock,['rate','frames']),{rate,frames}=clock;
    need(format==='auteur.privacy-cut/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      ['srgb','rec709'].includes(transfer)&&int(w,32,1920)&&int(h,24,1080)&&rates.has(rate)&&int(frames,2,180)&&w*h*frames*3<=120*1024*1024&&
      int(borderPx,0,12)&&int(maxRedactionPct,1,45)&&[0,24,64,96,128].includes(fillCode),
      'invalid fixed-clock, bounded raster or redaction proof policy');
    const source=media(o.source),witness=media(o.witness);
    need(source.file.toLowerCase()!==witness.file.toLowerCase()&&source.sha256!==witness.sha256,
      'source and independently supplied spatial witnesses must have distinct identities');
    const ids=new Set(),tracks=list(o.tracks,1,12).map(v=>{
      const y=rec(v,['id','fromFrame','toFrame','keys','paddingPx']),
        {id:name,fromFrame,toFrame,paddingPx=0}=y;
      need(id(name)&&!ids.has(name)&&int(fromFrame,0,frames-1)&&int(toFrame,fromFrame+1,frames)&&int(paddingPx,0,24),
        'invalid track id, active interval or padding');
      ids.add(name);
      const keys=list(y.keys,1,24).map(v=>{
        const q=rec(v,['frame','rect']),[l,t,r,b]=list(q.rect,4,4);
        need(int(q.frame,fromFrame,toFrame-1)&&int(l,0,w-2)&&int(t,0,h-2)&&int(r,l+2,w)&&int(b,t+2,h),
          'track key must be within its active frame and raster, with positive half-open rectangle');
        return {frame:q.frame,rect:[l,t,r,b]};
      });
      need(keys[0].frame===fromFrame&&keys.at(-1).frame===toFrame-1&&
        keys.every((k,j)=>!j||k.frame>keys[j-1].frame),'requires ordered keys at both inclusive active endpoints');
      return {id:name,fromFrame,toFrame,paddingPx,keys};
    });
    const policy={borderPx,maxRedactionPct,fillCode,retainAudio:false,retainSourceMetadata:false,witnessCoding:{
      red:'required opaque cover',green:'preserve',blue:'uncertain (must not be present)',
    }};
    const cfg={format,title,clock,raster:[w,h],transfer,source,witness,tracks,policy};
    const r={state:'planned',title,clock,raster:cfg.raster,tracks:tracks.map(t=>({id:t.id,span:[t.fromFrame,t.toFrame],keys:t.keys.length})),
      policy,filesRead:false,verified:null,gameVerified:null};
    plans.set(r,structuredClone(cfg));
    return r;
  }
  function local(o){need(plans.has(o),'use the original privacy cut plan');return structuredClone(plans.get(o));}
  return {globals:{privacyCut:{plan}},local};
}
