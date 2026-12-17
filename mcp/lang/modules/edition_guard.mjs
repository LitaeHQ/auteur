// Plan a lossless, exact comparison of two recipient-approved technical
// archives. No file read, game access, creative approval, or edit here.
import {isProxy} from 'node:util/types';
import {portablePath} from './delivery_bag.mjs';
import {reviewPressPlanningBlock} from './review_press.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'editionGuard.plan',
  sig:'editionGuard.plan({format,title,baseline:{file,archiveSha256,packageKey},candidate:{file,archiveSha256,packageKey},globalStartFrame,rate,frames,raster,transfer,picture?,sound?,pinUnchangedPictureOwners?,requireSubtitles?,requireOtio?})',
  returns:'{state,inputSha256,clock,picture,sound,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Declare a recipient retake scope on exact review frames and signed 48 kHz stereo samples. Reopen two separately pinned Review Press archives and permit only explicitly listed pixel and channel changes in the local Edition Guard comparator. Caption bytes and unaffected readbacks remain exact.',
  example:'return editionGuard.plan({format:"auteur.edition-guard/1",title:"Hallway sign correction",baseline:{file:"original.tar",archiveSha256:"a".repeat(64),packageKey:"b".repeat(64)},candidate:{file:"retake.tar",archiveSha256:"c".repeat(64),packageKey:"d".repeat(64)},globalStartFrame:812,rate:"24/1",frames:14,raster:[96,60],transfer:"srgb",picture:[{id:"sign",from:6,to:8,rect:[21,20,30,25],minChangedPixels:90,minChangedFrames:2}],sound:[]});',
  tags:['recipient edition guard','approved retake bounds','lossless scope proof','protected controls','paired review archive','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const scope='Only the exact reopened review pictures, PCM, captions and optionally retained authored source owners. No creative, visual-semantic, player, live-world or release approval.';

export function install({GtaError}){
  const saves=new WeakMap(),need=(x,m)=>{if(!x)throw new GtaError('editionGuard: '+m);};
  function own(o,k){
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return d.value;
  }
  function record(o,names){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'plain own data object required');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected input fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'bounded dense list required');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function archive(x){
    const q=record(x,['file','archiveSha256','packageKey']);
    need(portablePath(q.file)&&/\.tar$/i.test(q.file)&&hex(q.archiveSha256)&&hex(q.packageKey),
      'declare separately expected archive SHA-256, package key, and bounded relative .tar');
    return q;
  }
  function plan(input){
    const q=record(input,['format','title','baseline','candidate','globalStartFrame','rate','frames','raster','transfer','picture','sound','pinUnchangedPictureOwners','requireSubtitles','requireOtio']);
    need(q.format==='auteur.edition-guard/1'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .(),_-]{0,63}$/.test(q.title),'need stable edition guard title and format');
    const {rate,frames,globalStartFrame,transfer,pinUnchangedPictureOwners=true,requireSubtitles=false,requireOtio=false}=q;
    need(!reviewPressPlanningBlock(rate,frames,1,1)&&int(globalStartFrame,-2160000,2160000)&&['srgb','rec709'].includes(transfer)&&
      [pinUnchangedPictureOwners,requireSubtitles,requireOtio].every(x=>typeof x==='boolean'),'need supported Review Press rate, frame count, absolute start, SDR transfer and boolean acceptance flags');
    const [num,den]=rate.split('/').map(Number),contentSamples=Math.round(frames*den*48000/num),containerSamples=Math.ceil(frames*den*48000/num);
    const [width,height]=list(q.raster,2,2);
    need(int(width,16,960)&&int(height,16,540),'declare bounded exact recipient raster');
    const baseline=archive(q.baseline),candidate=archive(q.candidate);
    need(baseline.file.toLowerCase()!==candidate.file.toLowerCase()&&baseline.archiveSha256!==candidate.archiveSha256,
      'baseline and candidate must identify distinct exact archives');
    const ids=new Set();
    function key(k){need(id(k)&&!ids.has(k),'each picture or sound rule needs a unique id');ids.add(k);}
    function span(a,b,max){need(int(a,0,max-1)&&int(b,a+1,max),'authorize bounded nonempty half-open ranges only');}
    const picture=list(q.picture??[],0,8).map(x=>{
      const s=record(x,['id','from','to','rect','minChangedPixels','minChangedFrames']);
      key(s.id);span(s.from,s.to,frames);
      const [x0,y0,x1,y1]=list(s.rect,4,4);
      need(int(x0,0,width-1)&&int(x1,x0+1,width)&&int(y0,0,height-1)&&int(y1,y0+1,height),'rectangle must have integer edges inside the exact raster');
      const minChangedPixels=s.minChangedPixels??1,minChangedFrames=s.minChangedFrames??1;
      need(int(minChangedPixels,1,(x1-x0)*(y1-y0)*(s.to-s.from))&&int(minChangedFrames,1,s.to-s.from),'expected pixel and frame minima must fit their approved region');
      return {id:s.id,from:s.from,to:s.to,rect:[x0,y0,x1,y1],minChangedPixels,minChangedFrames};
    });
    const overlap=(a,b,c,d)=>a<d&&c<b;
    for(const [i,p] of picture.entries())need(!picture.slice(0,i).some(b=>overlap(p.from,p.to,b.from,b.to)&&
      overlap(p.rect[0],p.rect[2],b.rect[0],b.rect[2])&&overlap(p.rect[1],p.rect[3],b.rect[1],b.rect[3])),
      'picture rules cannot claim the same pixel at the same frame');
    const sound=list(q.sound??[],0,8).map(x=>{
      const s=record(x,['id','from','to','channels','minChangedSamples']);
      key(s.id);span(s.from,s.to,contentSamples);
      const channels=list(s.channels,1,2),minChangedSamples=s.minChangedSamples??1;
      need(channels.every(c=>c==='left'||c==='right')&&new Set(channels).size===channels.length&&
        int(minChangedSamples,1,(s.to-s.from)*channels.length),'need distinct signed PCM channels and a feasible expected change count');
      return {id:s.id,from:s.from,to:s.to,channels:[...channels].sort(),minChangedSamples};
    });
    for(const [i,a] of sound.entries())need(!sound.slice(0,i).some(b=>overlap(a.from,a.to,b.from,b.to)&&a.channels.some(k=>b.channels.includes(k))),
      'sound rules cannot claim the same channel sample');
    const m={format:q.format,title:q.title,baseline,candidate,globalStartFrame,rate,frames,raster:[width,height],transfer,
      picture,sound,pinUnchangedPictureOwners,requireSubtitles,requireOtio};
    const r={state:'planned',inputSha256:witnessDigest(m),clock:{globalStartFrame,rate,frames,sampleRate:48000,contentSamples,containerSamples},
      raster:[width,height],transfer,picture,sound,pinUnchangedPictureOwners,captionPolicy:'byte-identical-if-present',allOtherDecodedValues:'unchanged',
      filesRead:false,verified:null,gameVerified:null,approval:null,scope};
    const out=structuredClone(r);saves.set(out,{m,r});return out;
  }
  function local(out){const x=saves.get(out);need(x,'use original editionGuard plan');return structuredClone(x);}
  return {globals:{editionGuard:{plan}},local};
}
