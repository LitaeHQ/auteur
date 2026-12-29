#!/usr/bin/env node
// Render a supplied mono sound through virtual first-order room arrivals.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeRoom } from '../../mcp/lang/modules/room_sound.mjs';
import { parseMonoPCM16 } from './render-foley.mjs';

const format='auteur.room-reflections/1';
const maxBytes=3*1024*1024;
const check=(ok,message)=>{if(!ok) throw new Error('render room: '+message);};
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const amp=db=>10**(db/20);
const row=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const digest=x=>createHash('sha256').update(x).digest('hex');
const policies={geometryVerified:null,audibilityVerified:null,gameVerified:null,
  limits:'Static first-order modeled response using the supplied mono samples or impulse. No measured acoustics, late-tail synthesis, game audio, perceptual loudness or intersample peak verified.'};

function wavHeader(rate,n) {
  const x=Buffer.alloc(44);
  x.write('RIFF',0);x.writeUInt32LE(36+4*n,4);x.write('WAVEfmt ',8);
  x.writeUInt32LE(16,16);x.writeUInt16LE(1,20);x.writeUInt16LE(2,22);
  x.writeUInt32LE(rate,24);x.writeUInt32LE(rate*4,28);x.writeUInt16LE(4,32);x.writeUInt16LE(16,34);
  x.write('data',36);x.writeUInt32LE(4*n,40);
  return x;
}

export function renderRoomReflections(input,loadAsset) {
  check(row(input)&&Object.keys(input).every(k=>['format','sampleRate','scene','sourceFile','impulse','inputGainDb','peakCeilingDb'].includes(k))
    &&input.format===format,'use the authored room-render spec');
  const {sampleRate:rate,scene,sourceFile,impulse,inputGainDb=0,peakCeilingDb=-2}=input;
  check([24000,32000,44100,48000].includes(rate)&&finite(inputGainDb,-60,0)&&finite(peakCeilingDb,-60,0),'invalid PCM or gain options');
  check((sourceFile===undefined)!==(impulse===undefined),'choose either a mono WAV or an authored impulse');
  if(sourceFile!==undefined) check(typeof sourceFile==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,78}\.wav$/i.test(sourceFile)
    &&typeof loadAsset==='function','use a simple local mono WAV filename');
  else check(finite(impulse,.001,1),'impulse amplitude must be in .001–1');
  const {roomSound}=makeRoom({GtaError:Error}).globals,p=roomSound.plan(scene);
  const base={format,...policies,sampleRate:rate,inputGainDb,peakCeilingDb,origin:p.origin,originDistanceM:p.originDistanceM,excluded:p.excluded};
  if(p.state!=='planned') return {wav:null,report:{...base,state:'blocked',reason:'no admissible acoustic path'}};
  const source=sourceFile===undefined?null:loadAsset(sourceFile);
  const pcm=sourceFile===undefined?null:parseMonoPCM16(source,rate);
  const frames=pcm===null?1:pcm.length/2;
  check(frames>0&&frames<=12*rate,'input must be no more than 12 seconds');
  const gain=amp(inputGainDb),limit=amp(peakCeilingDb);
  const t=roomSound.taps(p,rate).taps.map(tap=>{
    const a=tap.lowPassHz===null?0:Math.exp(-2*Math.PI*tap.lowPassHz/rate);
    // One-pole release reaches this bounded -100 dB amplitude tail.
    const tail=a===0?0:Math.ceil(Math.log(1e-5)/Math.log(a));
    const n=frames+tail,extent=tap.wholeFrame+n+(tap.fraction===0?0:1);
    return {...tap,a,tail,n,extent};
  });
  const n=Math.max(...t.map(r=>r.extent)),mix=new Float64Array(2*n);
  for(const tap of t) {
    let v=0;
    for(let i=0;i<tap.n;i++) {
      const current=i>=frames?0:(pcm===null?impulse:pcm.readInt16LE(2*i)/32768)*gain;
      v=tap.a*v+(1-tap.a)*current;
      const j=2*(i+tap.wholeFrame);
      for(let ch=0;ch<2;ch++) {
        const d=v*tap.gains[ch];
        mix[j+ch]+=d*(1-tap.fraction);
        if(tap.fraction!==0) mix[j+2+ch]+=d*tap.fraction;
      }
    }
  }
  const wav=Buffer.alloc(44+4*n),peak=[0,0],at=[0,0];
  wavHeader(rate,n).copy(wav);
  const report={...base,source:pcm===null?'authored-impulse':'supplied-mono-pcm',
    sourceSha256:source===null?null:digest(source),frames:n,inputFrames:frames,
    paths:p.paths,taps:t.map(({id,wholeFrame,fraction,tail,lowPassHz})=>({id,wholeFrame,fraction,tail,lowPassHz}))};
  for(let i=0;i<n;i++) for(let ch=0;ch<2;ch++) {
    const j=2*i+ch,v=mix[j],q=Math.round(v*32768),value=Math.max(Math.abs(v),Math.abs(q)/32768);
    if(v>32767/32768||v< -1||q>32767||q< -32768||value>limit+1e-12)
      return {wav:null,report:{...report,state:'blocked',reason:'mixed sample exceeds headroom; reduce dryDb, wetDb or inputGainDb',
        failure:{sample:i,channel:ch,sampleAmplitude:value}}};
    if(value>peak[ch]) {peak[ch]=value;at[ch]=i;}
    wav.writeInt16LE(q,44+2*j);
  }
  return {wav,report:{...report,state:'rendered',peaks:peak.map((amplitude,ch)=>({amplitude,atSample:at[ch]})),sha256:digest(wav)}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/render-room-reflections.mjs --spec room.json --out room.wav');
  const spec=realpathSync(args[1]),root=dirname(spec),out=resolve(args[3]),f=statSync(spec);
  check(/\.wav$/i.test(out),'output needs .wav extension');
  check(f.isFile()&&f.size>0&&f.size<=256*1024,'spec must be a bounded JSON file');
  const result=renderRoomReflections(JSON.parse(readFileSync(spec,'utf8')),name=>{
    const path=realpathSync(resolve(root,name)),rel=relative(root,path),q=statSync(path);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&q.isFile()&&q.size<=maxBytes,
      'source must be a bounded file inside the spec directory');
    return readFileSync(path);
  });
  if(result.wav) writeFileSync(out,result.wav,{flag:'wx'});
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
  if(!result.wav) process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
