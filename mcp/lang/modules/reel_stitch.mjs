// Plan a programme from independently identified completed review chapters.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

const tags=['programme assembly','chapter reels','editorial handoff','longer review','native relink','continuous PCM','WebVTT'];
export const api=[{
  name:'reelStitch.plan',tags,sig:'reelStitch.plan({format,title,revision,rate,transfer,chapters,requireOtio?,requireSubtitles?})',
  returns:'{state:"planned",clock,chapters,checks,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Assemble 2–3 exact known accepted review chapters into a longer playable programme while keeping native edit links, cue positions and source clocks. The local exporter independently reopens each archive and checks the new movie, PCM, OTIO and optional captions. This MCP call only plans the check. See docs/reel-stitch.md.',
  example:'return reelStitch.plan({format:"auteur.reel-stitch/1",title:"Night arrival",revision:"feature-03",rate:"24/1",transfer:"srgb",chapters:[{id:"arrival",file:"arrival.tar",sha256:"a".repeat(64),packageKey:"b".repeat(64),frames:96},{id:"meeting",file:"meeting.tar",sha256:"c".repeat(64),packageKey:"d".repeat(64),frames:95}]});',
}];
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const rates=new Set(['24/1','25/1','30/1','48/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}

export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('reelStitch: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid reel assembly fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function plan(x){
    const d=rec(x,['format','title','revision','rate','transfer','chapters','requireOtio','requireSubtitles']);
    const {format,title,revision,rate,transfer,chapters,requireOtio=true,requireSubtitles=false}=d;
    need(format==='auteur.reel-stitch/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(title)&&
      named(revision)&&rates.has(rate)&&['srgb','rec709'].includes(transfer)&&[requireOtio,requireSubtitles].every(x=>typeof x==='boolean'),
      'need a title, stable revision, supported exact rational rate and declared transfer');
    need(Array.isArray(chapters)&&!isProxy(chapters)&&chapters.length>=2&&chapters.length<=3&&
      Reflect.ownKeys(chapters).length===chapters.length+1,'use two or three explicitly ordered chapters');
    const [num,den]=rate.split('/').map(Number),hz=48000,quantum=num/gcd(num,hz*den);
    const chosen=new Set();
    let at=0;
    const spans=Array.from({length:chapters.length},(_,i)=>{
      const b=rec(value(chapters,i),['id','file','sha256','packageKey','frames']);
      need(named(b.id)&&!chosen.has(b.id.toLowerCase())&&portablePath(b.file)&&/\.tar$/i.test(b.file)&&
        hash(b.sha256)&&hash(b.packageKey)&&Number.isSafeInteger(b.frames)&&b.frames>=2&&b.frames<=192&&
        b.frames*den<=6*num,'need unique reel ID, known archive/key and declared 2–192 picture frames');
      chosen.add(b.id.toLowerCase());
      need(at%quantum===0,'boundary before '+b.id+' falls between PCM samples; preceding reels must end on a '+quantum+'-frame grid');
      const from=at;at+=b.frames;
      return {...b,atFrame:from,endFrame:at,atSample:from*den*hz/num,toSample:Math.ceil(at*den*hz/num),
        offsetMs:Math.floor(from*den*1000/num)};
    });
    const clock={rate,fps:num/den,frames:at,sampleRate:hz,containerSamples:Math.ceil(at*den*hz/num),chapterJoinQuantumFrames:quantum};
    const r={state:'planned',title,revision,clock,transfer,chapters:spans.map(s=>({...s})),
      checks:{wholeSampleChapterJoins:true,preserveEveryPictureFrame:true,nativeEditorialLinks:true,
        openTimelineIO:requireOtio?'required':'not-requested',subtitles:requireSubtitles?'required-all-chapters':'preserve-if-present'},
      filesRead:false,verified:null,gameVerified:null};
    hidden.set(r,{format,title,revision,clock,transfer,chapters:spans,requireOtio,requireSubtitles});
    return r;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original reel compilation plan');return structuredClone(p);
  }
  return {globals:{reelStitch:{plan}},local};
}
