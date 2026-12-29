#!/usr/bin/env node
// Render an authored direct-path Foley model into a local, synthetic stereo WAV.
// Never reads a game, controls playback, or connects to an external service.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeFoley } from '../../mcp/lang/modules/foley.mjs';

const limits='Authored dry stereo render of supplied assets. No resampling, Doppler, reflections, loudness/intelligibility, true-peak or game sound verification.';
const maxAssetBytes=4*1024*1024, eps=1e-9, sampleCeiling=32767/32768;
const policy={source:'supplied-mono-pcm',gameVerified:null,audibilityVerified:null,executedInGame:false};
const configFormat='auteur.foley-asset-mix/1';
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const safeFile=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,78}\.wav$/i.test(s);
const gainDb=x=>10**(x/20), exactDb=x=>x>0?20*Math.log10(x):null;
const db=x=>x>0?+exactDb(x).toFixed(5):null;
const q=x=>Math.max(-32768,Math.min(32767,Math.round(x*32768)));
const need=(ok,why)=>{if(!ok) throw new Error('render Foley: '+why);};
const fields=(x,ks,label)=>need(object(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');

export function parseMonoPCM16(bytes,rate) {
  need(Buffer.isBuffer(bytes)&&int(bytes.length,44,maxAssetBytes),'source must be a bounded WAV Buffer');
  need(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE'&&
    bytes.readUInt32LE(4)===bytes.length-8,'source needs exact RIFF/WAVE length');
  let format=null,pcm=null,i=12;
  for(;i+8<=bytes.length;) {
    const k=bytes.toString('ascii',i,i+4),size=bytes.readUInt32LE(i+4),end=i+8+size;
    need(end<=bytes.length&&end+(size&1)<=bytes.length,'broken WAVE chunk');
    const data=bytes.subarray(i+8,end);
    if(k==='fmt ') {
      need(format===null&&size===16,'require one classic PCM format block');
      format=data;
    }
    if(k==='data') {
      need(pcm===null&&size>0&&(size&1)===0,'require one nonempty even-length PCM data block');
      pcm=data;
    }
    i=end+(size&1);
  }
  need(i===bytes.length&&format!==null&&pcm!==null,'WAVE format or sample data missing');
  need(format.readUInt16LE(0)===1&&format.readUInt16LE(2)===1&&format.readUInt32LE(4)===rate&&
    format.readUInt32LE(8)===rate*2&&format.readUInt16LE(12)===2&&format.readUInt16LE(14)===16,
    'source must be mono PCM16 at the explicitly selected sample rate');
  return pcm;
}
export function encodeStereoPCM16(pcm,rate) {
  const b=Buffer.alloc(44);
  b.write('RIFF',0);b.writeUInt32LE(pcm.length+36,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(pcm.length,40);
  return Buffer.concat([b,pcm]);
}

export function renderFoley(input,loadAsset) {
  fields(input,['format','sampleRate','assets','scene'],'render spec');
  const {format,sampleRate:rate,assets,scene}=input;
  need(format===configFormat&&[24000,32000,44100,48000].includes(rate),'choose the render format and 24000/32000/44100/48000 Hz explicitly');
  need(typeof loadAsset==='function','missing local asset loader');
  need(object(assets)&&int(Object.keys(assets).length,1,8)&&Object.keys(assets).every(named),'supply 1..8 named WAV assets');
  fields(scene,['durationMs','listener','sources','focus','quiet','screens','peakCeilingDb','stepMs','trimStepDb'],'Foley scene');
  const {durationMs,sources,peakCeilingDb=-2,quiet=[]}=scene;
  need(int(durationMs,100,12000)&&Array.isArray(sources)&&int(sources.length,1,4),'bounded duration and sources required');
  const bank=new Map();
  for(const [id,a] of Object.entries(assets)) {
    fields(a,['file'],id+' asset');
    need(safeFile(a.file),id+' WAV needs a simple filename in the spec directory');
    bank.set(id,a.file);
  }
  const get=ms=>Math.ceil(ms*rate/1000);
  const loaded=new Map(), renderedCues=[], measured=[];
  const withEnvelope=[...sources].map(s=>{
    fields(s,['id','path','referenceM','maxTrimDb','cues'],'emitter');
    const {id,cues:raw,...o}=s;
    need(named(id)&&Array.isArray(raw)&&int(raw.length,1,4),'each emitter needs a valid ID and 1..4 audio cues');
    renderedCues.push([]);
    const current=renderedCues.at(-1);
    let last=0;
    const cues=[...raw].map(c=>{
      fields(c,['fromMs','toMs','sound','offsetFrames','gainDb','attackMs','releaseMs'],id+' sound cue');
      const {fromMs,toMs,sound,offsetFrames=0,gainDb:level=0,attackMs=0,releaseMs=0}=c;
      need(int(fromMs,last,durationMs-5)&&int(toMs,fromMs+5,durationMs)&&bank.has(sound)&&
        int(offsetFrames,0,maxAssetBytes/2)&&n(level,-60,0)&&int(attackMs,0,toMs-fromMs)&&int(releaseMs,0,toMs-fromMs-attackMs),
        id+' cue needs a known asset slice, ordered interval, valid fade/trim and bounded sample offset');
      last=toMs;
      if(!loaded.has(sound)) loaded.set(sound,parseMonoPCM16(loadAsset(bank.get(sound)),rate));
      const data=loaded.get(sound),start=get(fromMs),end=get(toMs),frames=end-start,factor=gainDb(level);
      need(offsetFrames+frames<=data.length/2,id+' '+sound+' is shorter than its authored slice; no implicit zero-padding');
      let peak=0,power=0;
      for(let j=offsetFrames;j<offsetFrames+frames;j++) {
        const x=data.readInt16LE(2*j)/32768*factor;
        peak=Math.max(peak,Math.abs(x));power+=x*x;
      }
      need(peak>0,id+' '+sound+' cue slice is silent; omit it or supply audible sample data');
      const rms=Math.sqrt(power/frames),floor=x=>Math.max(-90,Math.min(0,x??-90));
      const peakDb=floor(exactDb(peak)),bodyDb=Math.min(peakDb,floor(exactDb(rms)));
      current.push({start,end,data,offsetFrames,factor});
      measured.push({id,sound,fromMs,toMs,frames,offsetFrames,bodyDb:db(rms),peakDb:db(peak)});
      return {fromMs,toMs,bodyDb,peakDb,attackMs,releaseMs};
    });
    return {id,...o,cues};
  });
  const Foley=makeFoley({GtaError:Error}).globals.foley;
  const p=Foley.plan({...scene,sources:withEnvelope});
  if(p.state!=='planned') return {report:{...policy,state:'blocked',stage:'model',failure:p.failure,measured,limits}};
  const frames=get(durationMs), pcm=Buffer.alloc(frames*4), max=[0,0], peakAt=[null,null];
  let violation=null, anyUncertain=0;
  const cap=gainDb(peakCeilingDb), heads=renderedCues.map(()=>0);
  const quietWindows=quiet.map(w=>({a:get(w.fromMs),b:get(w.toMs),cap:gainDb(w.maxPeakDb??-48),limitDb:w.maxPeakDb??-48}));
  for(let i=0;i<frames;i++) {
    const t=i*1000/rate, row=Foley.gains(p,t).sources;
    const mix=[0,0];
    for(const [j,g] of row.entries()) {
      const col=renderedCues[j];
      while(heads[j]<col.length&&i>=col[heads[j]].end) heads[j]++;
      const x=col[heads[j]];
      if(!x||i<x.start) continue;
      const v=x.data.readInt16LE(2*(x.offsetFrames+i-x.start))/32768*x.factor;
      mix[0]+=v*g.left;mix[1]+=v*g.right;
      if(g.screenUncertain&&v!==0) anyUncertain++;
    }
    const active=quietWindows.find(w=>i>=w.a&&i<w.b);
    for(let e=0;e<2;e++) {
      const x=mix[e], sample=q(x),absolute=Math.max(Math.abs(x),Math.abs(sample/32768));
      if(absolute>max[e]){max[e]=absolute;peakAt[e]=i;}
      if(!violation&&(x>sampleCeiling+eps||x< -1-eps||absolute>cap+eps||active&&absolute>active.cap+eps)) {
        const quietExceeded=!!active&&absolute>active.cap+eps;
        violation={why:x>sampleCeiling+eps||x< -1-eps?'would_clip':quietExceeded?'quiet_peak':'peak_ceiling',
          frame:i,atMs:+t.toFixed(5),ear:e?'right':'left',peakDb:db(absolute),limitDb:quietExceeded?active.limitDb:peakCeilingDb};
      }
      pcm.writeInt16LE(sample,4*i+2*e);
    }
  }
  const summary={sampleRate:rate,frames,durationMs,peakDb:max.map(db),peakFrame:peakAt,peakCeilingDb,
    uncertainScreenSourceSamples:anyUncertain,trim:p.trim};
  if(violation) return {report:{...policy,state:'blocked',stage:'rendered_samples',failure:violation,summary,measured,limits}};
  const wav=encodeStereoPCM16(pcm,rate);
  return {wav,report:{...policy,state:'rendered',summary,measured,wavBytes:wav.length,sha256:createHash('sha256').update(wav).digest('hex'),limits}};
}

function main(args) {
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/render-foley.mjs --spec cue-mix.json --out offline-preview.wav');
  const spec=realpathSync(args[1]), out=resolve(args[3]), root=dirname(spec);
  need(/\.wav$/i.test(out),'output must use a .wav extension');
  need(statSync(spec).isFile()&&statSync(spec).size<=256*1024,'spec must be a bounded JSON file');
  const parsed=JSON.parse(readFileSync(spec,'utf8'));
  const r=renderFoley(parsed,file=>{
    const real=realpathSync(resolve(root,file)), rel=relative(root,real), q=statSync(real);
    need(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&q.isFile()&&q.size<=maxAssetBytes,
      'source must be a bounded file inside the spec directory');
    return readFileSync(real);
  });
  if(r.wav) writeFileSync(out,r.wav,{flag:'wx'});
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
  if(!r.wav) process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
