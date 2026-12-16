// Plan portable SDR distribution deliverables without opening or encoding media.
import { isProxy } from 'node:util/types';

const tags=['distribution','release finishing','H.264','AAC','MP4','QA','compression','protected region','SDR','programme'];
export const api=[{
  name:'releaseLadder.plan',tags,sig:'releaseLadder.plan({format,programmeKey,proofSha256,renditions,protect?,requireSubtitles?})',
  returns:'{state:"planned",expectedProgramme,renditions,checks,filesRead:false,published:false,gameVerified:null}',
  summary:'Offline. Plan one or two portable MP4 deliveries from a known verified Reel Stitch programme. Require exact programme evidence, independent per-frame and protected-region compression bounds, and decoded audio adherence. Only the local exporter encodes and writes verified artifacts. See docs/release-ladder.md.',
  example:'return releaseLadder.plan({format:"auteur.release-ladder/1",programmeKey:"a".repeat(64),proofSha256:"b".repeat(64),renditions:[{id:"screen",width:960,height:540,crf:18,minYPSNR:32,minSSIM:.95,minAudioSNR:18},{id:"mobile",width:640,height:360,crf:23,minYPSNR:29,minSSIM:.92,minAudioSNR:16}]});',
}];
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const even=(x,a,b)=>int(x,a,b)&&x%2===0;
export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('releaseLadder: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid release fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function list(valueIn,min,max){
    need(Array.isArray(valueIn)&&!isProxy(valueIn)&&valueIn.length>=min&&valueIn.length<=max&&
      Reflect.ownKeys(valueIn).length===valueIn.length+1,'expected dense bounded list');
    return Array.from({length:valueIn.length},(_,i)=>value(valueIn,i));
  }
  function plan(x){
    const d=rec(x,['format','programmeKey','proofSha256','renditions','protect','requireSubtitles']);
    const {format,programmeKey,proofSha256,renditions,protect=[],requireSubtitles=false}=d;
    need(format==='auteur.release-ladder/1'&&hash(programmeKey)&&hash(proofSha256)&&typeof requireSubtitles==='boolean',
      'need exact known programme and proof digests');
    const seen=new Set(),r=list(renditions,1,2).map(o=>{
      const {id,width,height,crf,minYPSNR,minSSIM,minAudioSNR,audioKbps=192,maxBytes=24*1024*1024}
        =rec(o,['id','width','height','crf','minYPSNR','minSSIM','minAudioSNR','audioKbps','maxBytes']);
      need(named(id)&&!seen.has(id.toLowerCase())&&even(width,64,960)&&even(height,64,540)&&int(crf,12,42)&&
        num(minYPSNR,22,55)&&num(minSSIM,.7,.9999)&&num(minAudioSNR,8,44)&&[128,192,256,320].includes(audioKbps)&&
        int(maxBytes,25000,48*1024*1024),'invalid or duplicate SDR rendition, explicit quality threshold, or byte budget');
      seen.add(id.toLowerCase());return {id,width,height,crf,minYPSNR,minSSIM,minAudioSNR,audioKbps,maxBytes};
    });
    const regions=new Set(),guards=list(protect,0,3).map(o=>{
      const {id,fromFrame,toFrame,rect,minYPSNR}=rec(o,['id','fromFrame','toFrame','rect','minYPSNR']);
      const box=list(rect,4,4);
      need(named(id)&&!regions.has(id.toLowerCase())&&int(fromFrame,0,575)&&int(toFrame,fromFrame+1,576)&&
        box.every(v=>num(v,0,1))&&box[2]-box[0]>=.08&&box[3]-box[1]>=.08&&num(minYPSNR,22,55),
        'invalid protected normalized rectangle, frame range or luma gate');
      regions.add(id.toLowerCase());return {id,fromFrame,toFrame,rect:box,minYPSNR};
    });
    const checks={knownSourceProgramme:true,fastStartMP4:true,exactCFR:true,rec709Limited:true,decodedLumaPSNREveryFrame:true,
      decodedSSIMEveryFrame:true,protectedRegions:guards.length,continuousAACPresentation:true,independentStereoQA:true,
      subtitles:requireSubtitles?'required':'preserve-if-present'};
    const receipt={state:'planned',expectedProgramme:{programmeKey,proofSha256},renditions:structuredClone(r),checks,
      filesRead:false,published:false,gameVerified:null};
    hidden.set(receipt,{format,programmeKey,proofSha256,renditions:r,protect:guards,requireSubtitles});
    return receipt;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original release policy receipt');return structuredClone(p);
  }
  return {globals:{releaseLadder:{plan}},local};
}
