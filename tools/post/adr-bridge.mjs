#!/usr/bin/env node
// Bounded offline dialogue conform. Never synthesize speakers or infer transcript/lip sync.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { tmpdir } from 'node:os';
import { install as makeADR } from '../../mcp/lang/modules/adr_bridge.mjs';
import { parseMonoPCM16,encodeStereoPCM16 } from './render-foley.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const hz=48000,grain=960,hop=480,radius=240,halfWitness=96,maxTotal=12*1024*1024;
const need=(x,msg)=>{if(!x)throw new Error('ADR Bridge: '+msg);};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const round=n=>+n.toFixed(5);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const same=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const fade=Float64Array.from({length:hop},(_,i)=>.5-.5*Math.cos(Math.PI*(i+.5)/hop));
const meanEnergy=(sum,square,n)=>Math.max(0,square-sum*sum/n);
const normalized=(dot,sx,sy,ex,ey,n)=>{
  const p=meanEnergy(sx,ex,n)*meanEnergy(sy,ey,n);
  return p>1?(dot-sx*sy/n)/Math.sqrt(p):-2;
};
function samplesMono(p){
  return Float64Array.from({length:p.length/2},(_,i)=>p.readInt16LE(2*i));
}

// Each span is anchored at the first and last sample with unresampled edges.
// Interior waveform blocks have bounded monotone candidate starts and select
// their phase by similarity to the already chosen natural continuation.
function lockSpan(input,total){
  if(total===input.length)return Float64Array.from(input);
  const aMax=input.length-grain,sMax=total-grain,jobs=Math.ceil(sMax/hop);
  need(aMax>hop&&sMax>hop&&jobs>1,'analysis span is too short for locked waveform edges');
  const sums=new Float64Array(total),weights=new Float64Array(total);
  let prevA=0,prevS=0;
  for(let j=0;j<=jobs;j++){
    const s=Math.round(sMax*j/jobs),nom=Math.round(aMax*s/sMax);
    let at=nom;
    if(j===0)at=0;
    else if(j===jobs)at=aMax;
    else {
      const dt=s-prevS,count=grain-dt,ref=prevA+dt,
        lo=Math.min(aMax,Math.max(prevA,nom-radius)),hi=Math.min(aMax,Math.max(lo,nom+radius));
      const seek=Math.min(hi,Math.max(lo,nom));
      let sx=0,ex=0,n=0;
      for(let k=0;k<count;k+=4){const x=input[ref+k];sx+=x;ex+=x*x;n++;}
      if(meanEnergy(sx,ex,n)>n*36){
        let best=-Infinity;
        const tryAt=c=>{
          let sy=0,ey=0,dot=0;
          for(let k=0;k<count;k+=4){const y=input[c+k];sy+=y;ey+=y*y;dot+=input[ref+k]*y;}
          const score=normalized(dot,sx,sy,ex,ey,n)-.045*Math.abs(c-seek)/radius;
          if(score>best+1e-12||Math.abs(score-best)<=1e-12&&Math.abs(c-seek)<Math.abs(at-seek)){best=score;at=c;}
        };
        at=seek;
        for(let c=lo;c<=hi;c+=4)tryAt(c);
        const mid=at;
        for(let c=Math.max(lo,mid-3);c<=Math.min(hi,mid+3);c++)tryAt(c);
      }else at=seek;
    }
    for(let k=0;k<grain;k++){
      const left=j===0||k>=hop?1:fade[k],right=j===jobs||k<hop?1:fade[grain-1-k],w=left*right;
      sums[s+k]+=input[at+k]*w;weights[s+k]+=w;
    }
    prevA=at;prevS=s;
  }
  for(let i=0;i<total;i++){need(weights[i]>0,'native-sample overlap left an uncovered output interval');sums[i]/=weights[i];}
  return sums;
}
function conform(src,phrase){
  const first=phrase.anchors[0],last=phrase.anchors.at(-1),n=last.at-first.at,
    dst=new Float64Array(n);
  need(last.source<=src.length,'isolated voice is too short for the authored source windows');
  for(let i=1;i<phrase.anchors.length;i++){
    const a=phrase.anchors[i-1],b=phrase.anchors[i];
    dst.set(lockSpan(src.subarray(a.source,b.source),b.at-a.at),a.at-first.at);
  }
  const fadeN=Math.min(288,Math.floor(n/4)),theta=(phrase.pan+1)*Math.PI/4,gain=10**(phrase.gainDb/20),
    pan=[Math.cos(theta),Math.sin(theta)],pcm=Buffer.alloc(n*4);
  const nums=pan.map(x=>gain*x);
  for(let i=0;i<n;i++){
    const k=Math.min(i,n-1-i),env=k<fadeN?.5-.5*Math.cos(Math.PI*k/fadeN):1;
    for(let j=0;j<2;j++){
      const y=Math.round(dst[i]*nums[j]*env);
      need(int(y,-32768,32767),'raw timed dialogue clips for '+phrase.id+' at sample '+(phrase.atSample+i));
      pcm.writeInt16LE(y,i*4+j*2);
    }
  }
  return pcm;
}

// The verifier sees only actual decoded PCM and withheld coordinates. It uses
// a signed correlation of a short first-difference waveform fingerprint;
// repeated high peaks cannot be treated as evidence for one unique event.
function heldOut(src,stereo,phrase,w){
  const ch=phrase.pan>0?1:0,n=stereo.length/4,expected=w.at-phrase.atSample;
  const window=2*halfWitness,diff=new Float64Array(window);
  let sx=0,ex=0;
  for(let i=0;i<window;i++){
    const k=w.source-halfWitness+i,d=src[k+1]-src[k];diff[i]=d;sx+=d;ex+=d*d;
  }
  if(meanEnergy(sx,ex,window)<window*28**2)return {id:w.id,state:'blocked',reason:'quiet-or-nondistinct-source-fingerprint'};
  const lo=Math.max(halfWitness,expected-2160),hi=Math.min(n-halfWitness-1,expected+2160),scores=[];
  for(let t=lo;t<=hi;t++){
    let sy=0,ey=0,dot=0;
    let a=stereo.readInt16LE((t-halfWitness)*4+2*ch);
    for(let i=0;i<window;i++){
      const b=stereo.readInt16LE((t-halfWitness+i+1)*4+2*ch),y=b-a;
      sy+=y;ey+=y*y;dot+=diff[i]*y;a=b;
    }
    scores.push({t,score:normalized(dot,sx,sy,ex,ey,window)});
  }
  const top=scores.reduce((a,b)=>a.score>b.score?a:b,{t:expected,score:-2});
  const rival=scores.filter(k=>Math.abs(k.t-top.t)>=144).reduce((a,b)=>Math.max(a,b.score),-1);
  const error=top.t-expected,ratio=top.score-rival;
  const reason=top.score<.74?'held-out-waveform-not-found':ratio<.08?'ambiguous-repeated-acoustic-cue':
    Math.abs(error)>w.maxErrorMs*48?'held-out-cue-outside-authored-sample-tolerance':null;
  return {id:w.id,state:reason?'blocked':'verified',...(reason?{reason}:{}),sourceSample:w.source,expectedSample:w.at,
    foundSample:phrase.atSample+top.t,errorSamples:error,maxErrorSamples:w.maxErrorMs*48,similarity:round(top.score),
    ambiguityGap:round(ratio),comparedChannel:ch===0?'L':'R'};
}
function readPcm(file,length,label){
  const t=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','wav','-i',file,
    '-map','0:a:0','-c:a','pcm_s16le','-f','s16le','pipe:1'],{timeout:300000,maxBuffer:5<<20,windowsHide:true});
  need(!t.error&&t.status===0&&t.stdout.length===length,label+' independent PCM readback failed: '+
    String(t.error??t.stderr??'').trim().slice(0,480));
  return t.stdout;
}
function time(v){return {OTIO_SCHEMA:'RationalTime.1',rate:hz,value:v};}
function range(n){return {OTIO_SCHEMA:'TimeRange.1',start_time:time(0),duration:time(n)};}
function item(type,name,source_range=null,metadata={}){
  return {OTIO_SCHEMA:type,name,source_range,metadata,effects:[],markers:[],enabled:true,color:null};
}
function clip(name,file,n,meta={}){
  return {...item('Clip.2',name,range(n),meta),active_media_reference_key:'DEFAULT_MEDIA',media_references:{DEFAULT_MEDIA:{
    OTIO_SCHEMA:'ExternalReference.1',name,metadata:{},available_range:range(n),available_image_bounds:null,target_url:file}}};
}
function editorial(cfg,paths){
  const voice=[],bed=[clip('M and E','m-and-e.wav',cfg.clock.samples,{auteur:{role:'supplied-bed'}})];
  let at=0;
  for(const [i,p] of cfg.phrases.entries()){
    if(p.atSample>at)voice.push(item('Gap.1','Silence',range(p.atSample-at)));
    voice.push(clip(p.id,paths[i],p.endSample-p.atSample,{auteur:{role:'adr-line',atSample:p.atSample,endSample:p.endSample}}));
    at=p.endSample;
  }
  if(at<cfg.clock.samples)voice.push(item('Gap.1','Silence',range(cfg.clock.samples-at)));
  return {OTIO_SCHEMA:'Timeline.1',name:cfg.title,global_start_time:time(0),
    metadata:{auteur:{format:'auteur.adr-bridge/1',offline:true,pictureLink:null,lipSyncVerified:null}},
    tracks:{...item('Stack.1','ADR tracks'),children:[[bed,'M and E'],[voice,'ADR']].map(([children,name])=>
      ({...item('Track.1',name),kind:'Audio',children}))}};
}
const official=String.raw`
import sys, json
from pathlib import Path
import opentimelineio as otio
f=Path(sys.argv[1])
t=otio.adapters.read_from_file(str(f))
tracks=t.audio_tracks()
if len(tracks)!=2:
    raise ValueError("need exactly two editable audio tracks")
lines=[]
for track in tracks:
    for c in track:
        if isinstance(c,otio.schema.Clip):
            if not (f.parent/c.media_reference.target_url).is_file():
                raise ValueError("missing ADR line relink")
            available=c.range_in_parent()
            lines.append([c.media_reference.target_url, available.start_time.rescaled_to(48000).value,
                available.duration.rescaled_to(48000).value])
print(json.dumps(dict(version=otio.__version__,samples=t.duration().rescaled_to(48000).value,links=lines)))
`;
function stageFile(root,path,b){
  need(portablePath(path),'invalid local artifact path');
  const f=join(root,...path.split('/'));mkdirSync(dirname(f),{recursive:true,mode:0o700});
  writeFileSync(f,b,{flag:'wx',mode:0o600});return f;
}
export function renderADR(config,load){
  const host=makeADR({GtaError:Error}),plan=host.globals.adrBridge.plan(config),cfg=host.local(plan);
  need(typeof load==='function','need an explicit local WAV loader');
  const work=mkdtempSync(join(tmpdir(),'auteur-adr-bridge-')),cache=new Map(),assets=[],takePaths=[],reports=[];
  let total=0;
  function take(a,max){
    const old=cache.get(a.file);
    if(old){need(sha(old)===a.sha256,'shared WAV pin changed');return old;}
    const b=load(a.file,Math.min(max,maxTotal-total));
    need(Buffer.isBuffer(b)&&b.length>0&&b.length<=max&&total+b.length<=maxTotal&&sha(b)===a.sha256,
      'input WAV bytes or known digest mismatch: '+a.file);
    cache.set(a.file,b);total+=b.length;return b;
  }
  function stage(path,b,role){
    const f=stageFile(work,path,b);
    assets.push({path,role,sha256:sha(b),bytes:b.length,data:b});return f;
  }
  try{
    const bed=take(cfg.bed,4*1024*1024),b=decodeStereoPCM16(bed);
    need(b.rate===hz&&b.frames===cfg.clock.samples,'isolated M&E PCM must span the exact full authored picture clock');
    const bedFile=stage('m-and-e.wav',bed,'music-and-effects');
    const independentBed=readPcm(bedFile,b.pcm.length,'M&E');
    need(independentBed.equals(b.pcm),'independent M&E PCM differs from authored bed');
    const dialogue=Buffer.alloc(4*b.frames);
    for(const [i,p] of cfg.phrases.entries()){
      const voice=take(p.voice,3*1024*1024),src=samplesMono(parseMonoPCM16(voice,hz));
      const raw=conform(src,p),path='lines/'+String(i).padStart(2,'0')+'-'+p.id+'.wav';
      const asset=stage(path,encodeStereoPCM16(raw,hz),'editable-dialogue-line');
      const heard=readPcm(asset,raw.length,p.id);
      need(heard.equals(raw),'actual encoded line PCM differs from the proposed phrase');
      const witnesses=p.witnesses.map(w=>heldOut(src,heard,p,w));
      const failed=witnesses.filter(x=>x.state!=='verified');
      if(failed.length)return {files:null,report:{format:'auteur.adr-bridge-proof/1',state:'blocked',
        reason:'acoustic-witness-not-proven',phrase:p.id,failed,gameVerified:null}};
      takePaths.push(path);heard.copy(dialogue,4*p.atSample);
      reports.push({id:p.id,path,voiceSha256:p.voice.sha256,fromSample:p.atSample,toSample:p.endSample,
        selectedSource:[p.anchors[0].source,p.anchors.at(-1).source],fitAnchors:p.anchors,stretchRange:p.stretchRange,
        gainDb:p.gainDb,pan:p.pan,heldOut:witnesses,decodedPCMSha256:sha(heard)});
    }
    const mix=Buffer.alloc(dialogue.length);
    let peaks=[0,0],outside=0,inside=0,k=0;
    for(let i=0;i<b.frames;i++){
      while(k<cfg.phrases.length&&i>=cfg.phrases[k].endSample)k++;
      const inPhrase=k<cfg.phrases.length&&i>=cfg.phrases[k].atSample;
      if(inPhrase)inside++;else outside++;
      for(let j=0;j<2;j++){
        const at=i*4+j*2,voice=dialogue.readInt16LE(at),base=b.pcm.readInt16LE(at),dest=base+voice;
        need(inPhrase||voice===0,'voice escaped the authored phrase support');
        if(!int(dest,-32768,32767))return {files:null,report:{format:'auteur.adr-bridge-proof/1',state:'blocked',
          reason:'alternate-mix-would-clip',sample:i,channel:j+1,gameVerified:null}};
        peaks[j]=Math.max(peaks[j],Math.abs(dest));mix.writeInt16LE(dest,at);
      }
    }
    const stemFile=stage('dialogue.wav',encodeStereoPCM16(dialogue,hz),'aligned-dialogue-stem'),
      mixFile=stage('alternate.wav',encodeStereoPCM16(mix,hz),'alternate-dialogue-mix');
    const stemPCM=readPcm(stemFile,dialogue.length,'dialogue stem'),mixPCM=readPcm(mixFile,mix.length,'alternate mix');
    need(stemPCM.equals(dialogue)&&mixPCM.equals(mix),'actual decoded outputs differ from the expected exact stereo mix');
    for(let i=0;i<4*b.frames;i+=2){
      need(mixPCM.readInt16LE(i)-stemPCM.readInt16LE(i)===independentBed.readInt16LE(i),'decoded mix does not preserve the independent M&E bed');
    }
    const otio=stage('dialogue.otio',json(editorial(cfg,takePaths)),'editable-dialogue-timeline');
    let editor=null;
    if(cfg.requireOtio){
      const o=spawnSync(python(),['-c',official,otio],{timeout:300000,maxBuffer:512*1024,windowsHide:true});
      need(!o.error&&o.status===0,'actual OpenTimelineIO did not reopen the audio edit: '+String(o.error??o.stderr??'').trim().slice(0,480));
      editor=JSON.parse(o.stdout.toString('utf8'));
      need(editor.samples===b.frames&&same(editor.links,[['m-and-e.wav',0,b.frames],...reports.map(p=>
        [p.path,p.fromSample,p.toSample-p.fromSample])]),'actual OTIO audio positions or referenced line spans differ');
    }
    const report={format:'auteur.adr-bridge-proof/1',state:'verified-alternate-dialogue',title:cfg.title,clock:cfg.clock,
      sourceBedSHA256:cfg.bed.sha256,sourceBedPCMSha256:sha(independentBed),decodedDialoguePCMSha256:sha(stemPCM),
      decodedAlternatePCMSha256:sha(mixPCM),peaks,checks:{copiedNativeWaveformOnly:true,heldOutVerified:reports.reduce((n,p)=>n+p.heldOut.length,0),
        samplesInsidePhrases:inside,samplesExactBedOutsidePhrases:outside,independentPCMReadback:true,channelsClipped:0,openTimelineIO:editor},
      phrases:reports,artifactRefs:assets.map(({data,...a})=>a),linguisticTimingVerified:null,lipSyncVerified:null,
      pitchPerceptionVerified:null,performanceQualityVerified:null,sourceSyncVerified:null,gameVerified:null};
    return {files:assets.map(a=>[a.path,a.data]),report:{...report,alignKey:sha(Buffer.from(stableReviewJSON(report)))}};
  }finally{rmSync(work,{recursive:true,force:true});}
}
function local(file,max){
  const p=realpathSync(file),s=statSync(p);
  need(s.isFile()&&s.size>0&&s.size<=max,'need explicit bounded WAV/JSON file');
  const b=readFileSync(p);need(b.length===s.size,'source changed while reading');return b;
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/adr-bridge.mjs --spec dub.json --out new-adr-folder');
  const spec=realpathSync(args[1]),root=dirname(spec),out=resolve(args[3]),name=basename(out);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(out),'output must be a new local ADR directory');
  const x=renderADR(decodeReviewJSON(local(spec,65536)),(p,max)=>{
    const f=realpathSync(resolve(root,p)),r=relative(root,f);
    need(r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'isolated media must stay in the specification directory');
    return local(f,max);
  });
  if(x.files){
    const target=join(realpathSync(dirname(out)),name);
    mkdirSync(target,{mode:0o700});
    for(const [p,b] of x.files)stageFile(target,p,b);
    stageFile(target,'adr-proof.json',json(x.report));
  }else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
