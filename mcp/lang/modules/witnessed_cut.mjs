// A local-ready, exact native media cut recipe tied to an original Take Witness review.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {install as makeWitness,witnessDigest} from './take_witness.mjs';
import {reviewPressPlanningBlock} from './review_press.mjs';

export const api=[{
  name:'witnessedCut.plan',sig:'witnessedCut.plan({format,title,revision,witness,witnessSha256,from,to,rate,encoding,transfer,sound,requireOtio?})',
  returns:'{state,reason?,inputSha256?,sourceFrames?,sampleWindow?,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Carry an exact original Take Witness review into one native editable clip with explicit trusted PCM. Keep every witnessed source frame. Refuse non-whole-sample boundaries instead of retiming or filling sound. The local exporter re-decodes media and reopens the existing Review Press delivery. No file read here and no game or cleanup claim.',
  example:'return witnessedCut.plan({format:"auteur.witnessed-cut/1",title:"Measured loading bay",revision:"review-1",witness:originalWitnessSpec,witnessSha256:trustedDecodedWitnessSHA,from:0,to:48,rate:"24/1",encoding:"bt709-limited",transfer:"rec709",sound:{file:"take-48k.wav",sha256:trustedAudioSHA,firstSample:0}})',
  tags:['native witnessed cut','exact original movie','protected motion','held source windows','independent decode','editable review','offline'],
}];
const integer=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const title=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(x);
const revision=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const limits='Recipe for an exact range of supplied native frames and explicit PCM samples. No sync at capture, entity identity, world cleanup, camera or optical focus, creative approval, playback in every NLE, or live game verified.';
const scope=()=>({filesRead:false,verified:null,mediaVerified:null,capturedSync:null,physicalCleanup:null,gameVerified:null,promoted:false});
export function install({GtaError}){
  const W=makeWitness({GtaError}),saved=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('witnessedCut: '+why);};
  function object(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'plain own data fields required');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),'unexpected input fields');
    return Object.fromEntries(ks.map(k=>{
      const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return [k,d.value];
    }));
  }
  function plan(raw){
    const q=object(raw,['format','title','revision','witness','witnessSha256','from','to','rate','encoding','transfer','sound','requireOtio']);
    const {witnessSha256,rate,from,to,encoding,transfer,requireOtio=false}=q;
    need(q.format==='auteur.witnessed-cut/1'&&title(q.title)&&revision(q.revision)&&hex(witnessSha256)&&typeof requireOtio==='boolean'&&
      ((encoding==='full-rgb'&&['srgb','rec709'].includes(transfer))||(encoding==='bt709-limited'&&transfer==='rec709'))&&
      integer(from,0,358)&&integer(to,from+2,360),'need title, trusted Take Witness receipt SHA, supported encoding/transfer and bounded native frame range');
    const sound=object(q.sound,['file','sha256','firstSample']);sound.firstSample??=0;
    need(portablePath(sound.file)&&/\.wav$/i.test(sound.file)&&hex(sound.sha256)&&integer(sound.firstSample,-2_100_000,20_000_000),
      'declare local stereo PCM WAV, independently known SHA and explicit native sample origin');
    const w=W.globals.takeWitness.plan(q.witness),native=W.local(w),[width,height]=native.clip.size;
    const blocked=(reason,next)=>({state:'blocked',reason,next,...scope(),limits});
    const why=reviewPressPlanningBlock(rate,to-from,1,1);
    if(why)return blocked(why,'Keep the unchanged original Take Witness report; author a supported native review range without retiming.');
    if(width>960||height>540)return blocked('review_press_source_raster_exceeded','Keep the unchanged source; any alternate resized evidence needs its own separately checked Take Witness receipt.');
    if(native.windows.some(x=>x.from<from||x.to>to))return blocked('trim_would_remove_required_witness_frames','Keep every original required before, motion and recovery frame inside the authored trim.');
    const [num,den]=rate.split('/').map(Number),tick=f=>f*den*48000;
    if(tick(from)%num!==0||tick(to)%num!==0)return blocked('native_trim_splits_pcm_sample','Choose whole-sample native endpoints without stretching, silence insertion or sub-frame audio resampling.');
    const sampleWindow=[tick(from)/num,tick(to)/num],wavWindow=sampleWindow.map(n=>n-sound.firstSample);
    if(wavWindow[0]<0)return blocked('supplied_audio_starts_after_required_sample','Provide a source WAV with an explicit origin and complete intended native sample coverage.');
    const m={format:q.format,title:q.title,revision:q.revision,witness:structuredClone(q.witness),witnessInputSha256:w.inputSha256,witnessSha256,from,to,rate,encoding,transfer,sound,requireOtio};
    const r={state:'planned',inputSha256:witnessDigest(m),sourceFrames:[from,to],sampleWindow,wavWindow,requestedDecodedWitnessSha256:witnessSha256,
      sampledWitnessFrames:w.sampledFrames,clock:{num,den,sampleRate:48000},recheck:'reproduce original Take Witness and re-open the selected native Review Press delivery',...scope(),limits};
    const out=structuredClone(r);saved.set(out,{m,r});return out;
  }
  function local(p){const v=saved.get(p);need(v,'use the original witnessedCut plan');return structuredClone(v);}
  return {globals:{witnessedCut:{plan}},local};
}
