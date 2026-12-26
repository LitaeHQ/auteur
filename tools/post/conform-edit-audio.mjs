#!/usr/bin/env node
// Offline source-synchronous varispeed conform. No video, game, or playback access.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { encodeStereoPCM16 } from './render-foley.mjs';

const format='auteur.audio-conform/1';
const clock=50000; // animatic.render's encoded presentation clock, not a game clock
const check=(ok,message)=>{if(!ok) throw new Error('conform audio: '+message);};
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const fields=(v,allowed,where)=>check(record(v)&&Object.keys(v).every(k=>allowed.includes(k)),'invalid '+where+' fields');
const digest=b=>createHash('sha256').update(b).digest('hex');
const limits='Authored stereo varispeed with pitch change; held pictures are silent. No footage, real-world sync, listening quality, true peaks, or game behavior verified.';

// A truncated, DC-normalized Hann-windowed sinc. Widen it when skipping
// input samples, so speed-up rolls off high frequencies instead of simply
// decimating. Never read past a trim to complete a filter, even if the
// WAV has handles or the same source is used on both sides of the cut.
function stereo({pcm,lo,hi},position,speed) {
  const x=Math.min(hi-1,Math.max(lo,position)),i=Math.round(x);
  if(speed<=1+1e-10&&Math.abs(x-i)<1e-8)
    return [pcm.readInt16LE(4*i),pcm.readInt16LE(4*i+2)];
  const width=Math.max(1,speed),radius=10*width;
  let left=0,right=0,sum=0;
  const last=Math.min(hi-1,Math.floor(x+radius));
  for(let k=Math.max(lo,Math.ceil(x-radius));k<=last;k++) {
    const t=Math.PI*(k-x)/width;
    const weight=(Math.abs(t)<1e-12?1:Math.sin(t)/t)*(.5+.5*Math.cos(t/10));
    sum+=weight;
    left+=weight*pcm.readInt16LE(4*k);
    right+=weight*pcm.readInt16LE(4*k+2);
  }
  check(sum>1e-8,'empty interpolation window');
  return [left/sum,right/sum];
}

// Quantize absolute boundaries once, just as the APNG and MOV do. A
// rounded duration per clip would drift. Keep each pin/beat at its own
// quantized instant and map between these instants using editTime itself.
function schedule(editTime,p,spec,rate,from,to,exact) {
  const tick=f=>Math.round((f-from)/p.fps*clock);
  const output=exact ? f=>Math.round((f-from)*exact.den*rate/exact.num) : f=>Math.round(tick(f)*rate/clock);
  const spans=[],runs=[];
  for(const [index,s] of p.segments.entries()) {
    const a=Math.max(s.atFrame,from),b=Math.min(s.endFrame,to);
    if(a>=b) continue;
    const begin=output(a),end=output(b);
    const span={id:s.id,source:s.source,kind:s.kind,join:s.join,begin,end,atFrame:a,endFrame:b};
    spans.push(span);
    if(s.kind==='freeze') continue;
    const fps=spec.sources[s.source].fps;
    const coordinate=f=>f===s.endFrame?s.sourceRange[1]:editTime.sample(p,[f]).rows[0].sourceFrame;
    const points=[...new Set([a,b,
      ...spec.segments[index].pins.map(pin=>s.atFrame+pin.at),
      ...p.beats.filter(x=>x.segment===s.id).map(x=>x.atFrame),
    ])].filter(f=>f>=a&&f<=b).sort((x,y)=>x-y);
    const anchors=points.map(frame=>({frame,out:output(frame),sourceFrame:coordinate(frame)}));
    span.anchors=anchors;
    const previous=runs.at(-1);
    // Only uninterrupted moving flow joins can share filter support.
    let run=previous;
    if(s.join!=='flow'||!previous||previous.end!==begin) {
      run={source:s.source,fps,begin,sourceBegin:anchors[0].sourceFrame,parts:[]};
      runs.push(run);
    }
    run.end=end;
    run.sourceEnd=anchors.at(-1).sourceFrame;
    for(let i=1;i<anchors.length;i++) {
      const l=anchors[i-1],r=anchors[i];
      check(r.out>l.out,'edit interval is too short for the sample clock');
      run.parts.push({start:l,stop:r,segment:s.id});
    }
  }
  return {spans,runs,ticks:tick(to),frames:output(to)};
}

export function conformEditAudio(input,loadAsset) {
  fields(input,['format','edit','sampleRate','audio','fadeMs','fromFrame','toFrame','exactFrameRate'],'spec');
  const {edit,sampleRate:rate,audio,fadeMs=4,fromFrame:from=0}=input;
  check(input.format===format&&[24000,32000,44100,48000].includes(rate),'choose the audio conform format and a supported sample rate');
  check(finite(fadeMs,0,100),'fadeMs must be between 0 and 100');
  const {editTime}=makeEdit({GtaError:Error}).globals;
  const p=editTime.plan(edit);
  const base={format,source:'supplied-stereo-pcm',gameVerified:null,syncVerified:null,limits};
  if(p.state!=='planned') return {wav:null,report:{...base,state:'blocked',reason:p.reason,failure:p.failure}};
  const to=input.toFrame===undefined?p.outputFrames:input.toFrame;
  check(int(from,0,p.outputFrames-1)&&int(to,from+1,p.outputFrames)&&(to-from)/p.fps<=6+1e-8,
    'choose an integer frame excerpt of at most six seconds');
  check(record(audio)&&typeof loadAsset==='function','supply an audio map and a local loader');
  for(const [name,asset] of Object.entries(audio)) {
    check(Object.hasOwn(edit.sources,name),'unknown audio source '+name);
    fields(asset,['file','firstSample','gainDb'],name);
    check(typeof asset.file==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,78}\.wav$/i.test(asset.file),
      'use a simple local WAV filename for '+name);
    check((asset.firstSample===undefined||int(asset.firstSample,-2_100_000,104_000_000_000))&&
      (asset.gainDb===undefined||finite(asset.gainDb,-60,0)),'invalid firstSample or gainDb for '+name);
  }
  let exact=null;
  if(Object.hasOwn(input,'exactFrameRate')) {
    check(typeof input.exactFrameRate==='string'&&/^[1-9]\d{0,6}\/[1-9]\d{0,5}$/.test(input.exactFrameRate),
      'exactFrameRate requires positive N/D');
    const [num,den]=input.exactFrameRate.split('/').map(Number);
    check(Math.abs(num/den-p.fps)<1e-10,'exactFrameRate does not match the edit');
    exact={num,den};
  }
  const {spans,runs,ticks,frames}=schedule(editTime,p,edit,rate,from,to,exact);
  const sources=[],loaded=new Map(),audioRuns=[];
  for(const r of runs) {
    check(Object.hasOwn(audio,r.source),'missing moving audio source '+r.source);
    const {file,firstSample=0,gainDb=0}=audio[r.source];
    if(!loaded.has(r.source)) {
      const raw=loadAsset(file),wav=decodeStereoPCM16(raw);
      check(wav.rate===rate,'sample rate differs for '+r.source);
      loaded.set(r.source,wav);
      sources.push({source:r.source,firstSample,gainDb,sha256:digest(raw),frames:wav.frames});
    }
    const wav=loaded.get(r.source);
    // Input PCM sample k denotes the instant k/rate. Both ceilings
    // are necessary for the half-open interval of legal sample instants.
    const lo=Math.ceil(r.sourceBegin*rate/r.fps)-firstSample;
    const hi=Math.ceil(r.sourceEnd*rate/r.fps)-firstSample;
    check(0<=lo&&lo<hi&&hi<=wav.frames,'source '+r.source+' needs WAV sample range ['+lo+','+hi+')');
    const fade=Math.min(Math.round(rate*fadeMs/1000),Math.floor((r.end-r.begin)/2));
    Object.assign(r,{lo,hi,firstSample,pcm:wav.pcm,gain:10**(gainDb/20),fade});
    audioRuns.push({source:r.source,begin:r.begin,end:r.end,fileBegin:lo,fileEnd:hi,fadeSamples:fade});
  }

  const pcm=Buffer.alloc(4*frames),peaks=[0,0];
  const report={...base,state:'conformed',sampleRate:rate,frames,fromFrame:from,toFrame:to,
    ...(exact?{exactFrameRate:input.exactFrameRate}:{clockHz:clock,ticks}),fadeMs,holdPolicy:'silence',spans,audioRuns,sources,peakAbsPCM:peaks};
  const edgeWeight=(n,r)=>!r.fade||n>=r.fade?1:.5-.5*Math.cos(Math.PI*n/r.fade);
  for(const r of runs) for(const {start,stop,segment} of r.parts) {
    const step=(stop.frame-start.frame)/(stop.out-start.out);
    for(let j=start.out;j<stop.out;j+=12) {
      const count=Math.min(12,stop.out-j);
      const positions=Array.from({length:count},(_,i)=>start.frame+(j+i-start.out)*step);
      const {rows}=editTime.sample(p,positions);
      for(const [k,row] of rows.entries()) {
        const n=j+k;
        check(row.segment===segment,'mapping left the intended segment');
        const x=row.sourceFrame*rate/r.fps-r.firstSample;
        // Source samples traversed per output sample after clock rounding.
        const pair=stereo(r,x,row.rate*rate*step/p.fps);
        const gain=r.gain*edgeWeight(Math.min(n-r.begin,r.end-1-n),r);
        for(let ch=0;ch<2;ch++) {
          const value=Math.round(gain*pair[ch]);
          if(!int(value,-32768,32767)) return {wav:null,report:{...report,state:'blocked',
            reason:'PCM overflow; reduce this source gainDb',failure:{source:r.source,segment,sample:n,channel:ch,value}}};
          peaks[ch]=Math.max(peaks[ch],Math.abs(value));
          pcm.writeInt16LE(value,4*n+2*ch);
        }
      }
    }
  }
  const wav=encodeStereoPCM16(pcm,rate);
  return {wav,report:{...report,sha256:digest(wav)}};
}

function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/conform-edit-audio.mjs --spec edit-audio.json --out draft.wav');
  const file=realpathSync(args[1]),root=dirname(file),out=resolve(args[3]);
  check(/\.wav$/i.test(out),'output needs .wav extension');
  check(statSync(file).isFile()&&statSync(file).size<=256*1024,'spec must be a bounded JSON file');
  const result=conformEditAudio(JSON.parse(readFileSync(file,'utf8')),name=>{
    const real=realpathSync(resolve(root,name)),rel=relative(root,real),q=statSync(real);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&q.isFile()&&q.size<=8*1024*1024,
      'source must be a bounded file inside the spec directory');
    return readFileSync(real);
  });
  if(result.wav) writeFileSync(out,result.wav,{flag:'wx'});
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
  if(!result.wav) process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
