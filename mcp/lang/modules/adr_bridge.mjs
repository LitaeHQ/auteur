// Plan a bounded dialogue replacement conform from supplied isolated voice and M&E assets.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

const tags=['ADR','dialogue replacement','pitch-preserving audio','WSOLA','M and E','acoustic witness','audio timing','editing','alternate mix'];
const example='return adrBridge.plan({format:"auteur.adr-bridge/1",title:"Night arrival dub",clock:{rate:"24/1",frames:72},bed:{file:"music-effects.wav",sha256:"a".repeat(64)},phrases:[{id:"greeting",voice:{file:"greeting.wav",sha256:"b".repeat(64)},anchors:[{source:4800,at:24000},{source:28800,at:52800}],witnesses:[{id:"hard-consonant",source:14400,at:35520,maxErrorMs:10}],gainDb:-4,pan:0}]});';
export const api=[{
  name:'adrBridge.plan',tags,sig:'adrBridge.plan({format,title,clock,bed,phrases,requireOtio?})',
  returns:'{state:"planned",clock,phrases,checks,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded pitch-preserving dialogue replacement against a separate music-and-effects bed. Explicit audio anchors guide timing; independent acoustic held-outs must survive and reach the authored windows before any local alternate mix or editable dialogue tracks are written. No synthesis, transcript, lip-sync or media read in MCP. See docs/adr-bridge.md.',
  example,
}];

const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const rates=new Set(['24/1','25/1','30/1','48/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('adrBridge: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid ADR fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function list(v,a,b){
    need(Array.isArray(v)&&!isProxy(v)&&int(v.length,a,b)&&Reflect.ownKeys(v).length===v.length+1,'expected dense bounded list');
    return Array.from({length:v.length},(_,i)=>value(v,i));
  }
  function file(o){
    const a=rec(o,['file','sha256']);
    need(portablePath(a.file)&&/\.wav$/i.test(a.file)&&hash(a.sha256),'need an explicit relative WAV and known lowercase digest');
    return a;
  }
  function plan(x){
    const d=rec(x,['format','title','clock','bed','phrases','requireOtio']);
    const {format,title,requireOtio=false}=d,{rate,frames}=rec(d.clock,['rate','frames']);
    need(format==='auteur.adr-bridge/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(title)&&
      rates.has(rate)&&int(frames,8,576)&&typeof requireOtio==='boolean','need a portable title, exact supported rational clock and bounded frame count');
    const [numRate,denRate]=rate.split('/').map(Number),hz=48000;
    need(frames*denRate<=18*numRate,'ADR body is capped at eighteen seconds');
    const bed=file(d.bed),samples=Math.ceil(frames*denRate*hz/numRate),ids=new Set(),paths=new Map([[bed.file,bed.sha256]]);
    let end=0;
    const phrases=list(d.phrases,1,8).map(o=>{
      const a=rec(o,['id','voice','anchors','witnesses','gainDb','pan']);
      const {id,gainDb=-5,pan=0}=a,voice=file(a.voice);
      need(named(id)&&!ids.has(id.toLowerCase())&&voice.file!==bed.file&&num(gainDb,-36,3)&&num(pan,-1,1),
        'phrase IDs must be unique and require isolated mono voice, bounded gain and pan');
      need(!paths.has(voice.file)||paths.get(voice.file)===voice.sha256,'shared voice file has conflicting known digests');
      paths.set(voice.file,voice.sha256);ids.add(id.toLowerCase());
      const anchors=list(a.anchors,2,7).map(o=>{
        const k=rec(o,['source','at']);
        need(int(k.source,0,1440000)&&int(k.at,0,samples),'anchor sample outside supported bounds');return k;
      });
      const first=anchors[0],last=anchors.at(-1),ratio=[];
      need(first.at>=end&&last.at-first.at<=240000,'phrases must be in time order, without overlap, and at most five seconds');
      end=last.at;
      for(let i=1;i<anchors.length;i++){
        const s=anchors[i].source-anchors[i-1].source,b=anchors[i].at-anchors[i-1].at,r=b/s;
        need(s>=2880&&b>=2880&&num(r,.74,1.36),'anchor intervals must stay inside supported native/stretch ranges (0.74–1.36)');
        ratio.push(r);
      }
      const witnesses=[],wids=new Set();
      for(const q of list(a.witnesses,1,8)){
        const {id:w,source,at,maxErrorMs=8}=rec(q,['id','source','at','maxErrorMs']);
        need(named(w)&&!wids.has(w.toLowerCase())&&int(source,first.source+288,last.source-288)&&
          int(at,first.at+288,last.at-288)&&num(maxErrorMs,2,20)&&anchors.every(k=>Math.abs(k.source-source)>=288),
          'held-out acoustic cues must be independent of fit anchors and inside the phrase');
        need(!witnesses.some(k=>Math.abs(k.source-source)<384||Math.abs(k.at-at)<384),'acoustic witnesses need distinct neighborhoods');
        wids.add(w.toLowerCase());
        witnesses.push({id:w,source,at,maxErrorMs});
      }
      return {id,voice,anchors,witnesses,gainDb,pan,atSample:first.at,endSample:last.at,stretchRange:[Math.min(...ratio),Math.max(...ratio)]};
    });
    const clock={rate,frames,sampleRate:hz,samples};
    const p={state:'planned',title,clock,phrases:phrases.map(a=>({id:a.id,atSample:a.atSample,endSample:a.endSample,
      stretchRange:a.stretchRange,anchors:a.anchors.length,heldOutWitnesses:a.witnesses.length})),filesRead:false,verified:null,
      checks:{separateMusicAndEffects:true,noWaveformResampling:true,independentAcousticWitnesses:true,
        untouchedBedOutsidePhrases:true,openTimelineIO:requireOtio?'required':'not-requested'},gameVerified:null};
    hidden.set(p,{format,title,clock,bed,phrases,requireOtio});return p;
  }
  function local(p){
    const d=hidden.get(p);need(d,'use the original ADR timing receipt');return structuredClone(d);
  }
  return {globals:{adrBridge:{plan}},local};
}
