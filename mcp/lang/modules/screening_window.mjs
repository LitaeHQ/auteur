// Plan a source-less local view-only excerpt from exact reviewed output frames.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {reviewPressPlanningBlock} from './review_press.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'screeningWindow.plan',
  sig:'screeningWindow.plan({format,archive:{file,archiveSha256,packageKey},rate,globalStartFrame,frames,from,to,audio?,captions?})',
  returns:'{state,reason?,inputSha256?,source?,relative?,audio?,captions?,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan an output-only excerpt at exact global review addresses, leaving archive sources, links and internal receipts out of the share folder. Audio and captions are omitted unless explicitly authorized; no rounding or cropped caption cue.',
  example:'return screeningWindow.plan({format:"auteur.screening-window/1",archive:{file:"review.tar",archiveSha256:"a".repeat(64),packageKey:"b".repeat(64)},rate:"24/1",globalStartFrame:812,frames:14,from:818,to:824,audio:"omit",captions:"omit"});',
  tags:['view only recipient excerpt','exclude source takes','screening copy','audio captions opt in','exact review window','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const scope='Local output-only viewing copy with exact decoded picture, optional exact PCM or whole cues. No link to source media in the share folder. No content anonymization, distribution, creative or gameplay approval.';
export function install({GtaError}){
  const saves=new WeakMap(),need=(v,msg)=>{if(!v)throw new GtaError('screeningWindow: '+msg);};
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'plain own data required');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'unexpected fields');
    return Object.fromEntries(ks.map(k=>{
      const d=Object.getOwnPropertyDescriptor(o,k);
      need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return [k,d.value];
    }));
  }
  function plan(x){
    const q=rec(x,['format','archive','rate','globalStartFrame','frames','from','to','audio','captions']);
    const {rate,globalStartFrame,frames,from,to,audio='omit',captions='omit'}=q,A=rec(q.archive,['file','archiveSha256','packageKey']);
    need(q.format==='auteur.screening-window/1'&&portablePath(A.file)&&/\.tar$/i.test(A.file)&&hex(A.archiveSha256)&&hex(A.packageKey),
      'declare separately expected archive SHA-256, native package key and relative .tar');
    need(!reviewPressPlanningBlock(rate,frames,1,1)&&int(globalStartFrame,-2160000,2160000)&&
      int(from,globalStartFrame,globalStartFrame+frames-1)&&int(to,from+1,globalStartFrame+frames),'provide exact bounded authored global frame clock and half-open selected review range');
    need(['omit','exact-pcm'].includes(audio)&&['omit','whole-cues'].includes(captions),'explicit audio or caption mode not supported');
    const r=[from-globalStartFrame,to-globalStartFrame],[num,den]=rate.split('/').map(Number),as=r.map(k=>k*den*48000),cs=r.map(k=>k*den*1000);
    const base={filesRead:false,verified:null,approval:null,publishingAuthorized:false,gameVerified:null,scope};
    if(audio==='exact-pcm'&&as.some(v=>v%num))return {state:'blocked',reason:'screening_pcm_boundary_not_exact',next:'Choose exact native whole-sample endpoints or deliberately omit the audio track. No padding or resampling.',...base};
    if(captions==='whole-cues'&&cs.some(v=>v%num))return {state:'blocked',reason:'screening_caption_boundary_not_exact',next:'Choose exact millisecond-aligned frame endpoints or deliberately omit captions. Never round a disclosure edge.',...base};
    const m={format:q.format,archive:A,rate,globalStartFrame,frames,from,to,audio,captions};
    const out={state:'planned',inputSha256:witnessDigest(m),source:{rate,globalStartFrame,frames},relative:r,global:[from,to],
      frames:r[1]-r[0],audio:{mode:audio,samples:audio==='exact-pcm'?as.map(k=>k/num):null},
      captions:{mode:captions,milliseconds:captions==='whole-cues'?cs.map(k=>k/num):null},
      ...base};
    const copy=structuredClone(out);saves.set(copy,{m,r:out});return copy;
  }
  function local(out){const x=saves.get(out);need(x,'use original screeningWindow plan');return structuredClone(x);}
  return {globals:{screeningWindow:{plan}},local};
}
