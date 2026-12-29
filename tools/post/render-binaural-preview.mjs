#!/usr/bin/env node
// Render one bounded authored moving listening scene from local PCM WAV assets.
import { readFileSync,realpathSync,statSync,writeFileSync } from 'node:fs';
import { dirname,isAbsolute,relative,resolve,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/binaural_preview.mjs';
import { parseMonoPCM16,encodeStereoPCM16 } from './render-foley.mjs';

const rate=48000,format='auteur.binaural-render/1',maxMono=4*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,msg)=>{if(!ok)throw new Error('render binaural: '+msg);};
const finite=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const int=(v,a,b)=>Number.isInteger(v)&&finite(v,a,b);
const fields=(x,keys,where)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
  'invalid '+where+' fields');
const amp=db=>10**(db/20);
const reportLimit='Rendered direct supplied PCM and modeled horizontal ear responses only, not a listening, outdoor acoustics, actual capture, Doppler accuracy, true-peak or game result.';
// Evaluate the four Lagrange basis functions at a fractional-sample event
// position. The one-sample guard ensures even the leading lobe is causal.
function splat(mix,sample,frame,delay,fir,ear) {
  const d=Math.floor(delay),u=delay-d,base=frame+d;
  if(u===0) {
    for(let i=0;i<fir.length;i++)mix[(base+i+1)*2+ear]+=sample*fir[i];
    return base+fir.length+1;
  }
  const a=-u*(u-1)*(u-2)/6,b=(u+1)*(u-1)*(u-2)/2,c=-(u+1)*u*(u-2)/2,e=(u+1)*u*(u-1)/6;
  for(let i=0;i<fir.length;i++){
    const g=sample*fir[i],k=(base+i)*2+ear;
    mix[k]+=g*a;mix[k+2]+=g*b;mix[k+4]+=g*c;mix[k+6]+=g*e;
  }
  return base+fir.length+3;
}
export function renderBinauralPreview(input,loadAsset) {
  fields(input,['format','scene','audio','peakCeilingDb'],'render spec');
  const {scene,audio,peakCeilingDb=-2}=input;
  check(input.format===format&&finite(peakCeilingDb,-60,0)&&typeof loadAsset==='function','need binaural-render/1, PCM loader and valid peak ceiling');
  const h=install({GtaError:Error}),p=h.globals.binauralPreview.plan(scene);
  const scope={sampleRate:rate,latencyGuardSamples:1,gameVerified:null,hearingVerified:null,limits:reportLimit};
  if(p.state!=='planned')return {data:null,report:{...scope,state:'blocked',stage:'model',plan:p}};
  const m=h.sampler(p),durationSamples=m.durationMs*48;
  fields(audio,m.ids,'audio map');check(Object.keys(audio).length===m.ids.length,'provide one dry asset per emitter');
  const assets=[],cached=new Map();let total=0;
  for(const name of m.ids){
    const row=audio[name];fields(row,['file','startMs','firstFrame','frames'],'dry audio');
    const {file,startMs=0,firstFrame=0}=row;
    check(typeof file==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,78}\.wav$/i.test(file)&&int(startMs,0,m.durationMs-1)&&
      int(firstFrame,0,maxMono/2),'use a simple local mono WAV filename and legal sample start');
    if(!cached.has(file)){
      const source=loadAsset(file);check(Buffer.isBuffer(source),'asset loader must return WAV bytes');
      const pcm=parseMonoPCM16(source,rate);cached.set(file,{pcm,digest:sha(source)});
    }
    const {pcm,digest}=cached.get(file),frames=row.frames??pcm.length/2-firstFrame;
    check(int(frames,1,pcm.length/2-firstFrame)&&startMs*48+frames<=durationSamples,'dry cue must fit source and authored half-open timeline');
    total+=frames;
    assets.push({name,pcm,start:startMs*48,firstFrame,frames,digest});
  }
  check(total*m.taps<=6_000_000,'binaural convolution exceeds 6 million authored mono taps; render a shorter excerpt');
  const reserve=durationSamples+Math.ceil((m.timing==='air'?m.maximumRadius*rate/343:0)+120)+m.taps+8;
  const mix=new Float64Array(2*reserve);
  let length=durationSamples;
  for(const [index,s] of assets.entries()){
    for(let i=0;i<s.frames;i++){
      const n=s.start+i,x=s.pcm.readInt16LE(2*(s.firstFrame+i))/32768;
      if(x===0)continue;
      const at=m.at(n/48,index),a=x*at.gain;
      for(let ear=0;ear<2;ear++)length=Math.max(length,splat(mix,a,n,at.common+at.delay[ear],at.fir[ear],ear));
    }
  }
  check(length<=reserve,'arrival outside verified buffer');
  const pcm=Buffer.alloc(4*length),peaks=[0,0],at=[0,0],cap=amp(peakCeilingDb);
  const report={...scope,timing:m.timing,sourceFrames:durationSamples,frames:length,tailFrames:length-durationSamples,
    hrir:p.hrir,checks:p.checks,peakCeilingDb,sources:assets.map(s=>({id:s.name,startFrame:s.start,firstFrame:s.firstFrame,
      frames:s.frames,sourceSha256:s.digest}))};
  for(let i=0;i<length;i++)for(let ch=0;ch<2;ch++){
    const y=mix[2*i+ch],v=Math.round(y*32768),value=Math.max(Math.abs(y),Math.abs(v)/32768);
    if(v>32767||v< -32768||y>32767/32768||y< -1||value>cap+1e-12)
      return {data:null,report:{...report,state:'blocked',stage:'mix',reason:'peak ceiling exceeded',
        atSample:i,ear:ch===0?'left':'right',amplitude:value}};
    if(value>peaks[ch]){peaks[ch]=value;at[ch]=i;}
    pcm.writeInt16LE(v,4*i+2*ch);
  }
  const data=encodeStereoPCM16(pcm,rate);
  return {data,report:{...report,state:'rendered',peaks:peaks.map((amplitude,ch)=>({amplitude,atSample:at[ch]})),
    sha256:sha(data),bytes:data.length}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/render-binaural-preview.mjs --spec mix.json --out headphones.wav');
  const f=realpathSync(args[1]),out=resolve(args[3]),root=dirname(f),q=statSync(f);
  check(q.isFile()&&q.size>0&&q.size<=256*1024&&/\.wav$/i.test(out),'need bounded JSON and .wav output');
  const r=renderBinauralPreview(JSON.parse(readFileSync(f,'utf8')),name=>{
    const f=realpathSync(resolve(root,name)),rel=relative(root,f),s=statSync(f);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&s.isFile()&&s.size<=maxMono,
      'PCM asset must be a bounded regular file inside the spec directory');
    return readFileSync(f);
  });
  if(r.data)writeFileSync(out,r.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
