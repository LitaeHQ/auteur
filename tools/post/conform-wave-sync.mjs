#!/usr/bin/env node
// Measure shared waveform in two local PCM WAV tracks, then render a sample-aligned take.
import { readFileSync,realpathSync,statSync,writeFileSync } from 'node:fs';
import { dirname,isAbsolute,relative,resolve,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/wave_sync.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { encodeStereoPCM16,parseMonoPCM16 } from './render-foley.mjs';

const rate=48000,format='auteur.wave-sync-render/1',maxBytes=4*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,msg)=>{if(!ok)throw new Error('wave sync: '+msg);};
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const file=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,74}\.wav$/i.test(x);
const fields=(x,keys,where)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(a=>keys.includes(a)),'invalid '+where+' fields');
const round=(x,p=6)=>+x.toFixed(p)||0;
const clamp=x=>Math.max(-1,Math.min(1,x));

function fft(re,im,inverse=false) {
  const size=re.length;
  for(let i=1,j=0;i<size;i++){
    let bit=size>>1;
    while(j&bit){j^=bit;bit>>=1;}
    j^=bit;
    if(i<j){
      [re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];
    }
  }
  for(let n=2;n<=size;n<<=1){
    const ang=(inverse?2:-2)*Math.PI/n,R=Math.cos(ang),I=Math.sin(ang),half=n>>1;
    for(let i=0;i<size;i+=n){
      let wr=1,wi=0;
      for(let j=0;j<half;j++){
        const a=i+j,b=a+half,c=re[b]*wr-im[b]*wi,d=re[b]*wi+im[b]*wr;
        re[b]=re[a]-c;im[b]=im[a]-d;re[a]+=c;im[a]+=d;
        [wr,wi]=[wr*R-wi*I,wr*I+wi*R];
      }
    }
  }
  if(inverse)for(let k=0;k<size;k++){re[k]/=size;im[k]/=size;}
}

function findWave(ref,take,obj,opt){
  const n=obj.lengthMs*48,center=obj.centerMs*48,half=n/2,around=Math.round(center+(obj.priorOffsetMs??opt.priorOffsetMs)*48),
    reach=opt.searchRadiusMs*48,begin=around-reach-half,takeCount=n+2*reach,xt=center-half;
  const report={id:obj.id,role:obj.role,referenceSample:center,windowFrames:n,
    takeSearchCenters:[around-reach,around+reach]};
  const fail=(reason,more={})=>({...report,state:'blocked',reason,...more});
  if(xt<0||xt+n>ref.frames||begin<0||begin+takeCount>take.frames)return fail('insufficient-audio-search-handles');
  const xr0=new Float64Array(n);
  let mx=0;
  for(let i=0;i<n;i++){const y=ref.read(xt+i,0);mx+=y;xr0[i]=y;}
  mx/=n;
  let vx=0;
  for(let i=0;i<n;i++){const y=xr0[i]-mx;vx+=y*y;xr0[i]=y;}
  const power=10**(opt.minRmsDb/10)*n;
  if(vx<power)return fail('reference-window-too-quiet');
  let N=1;
  while(N<n+takeCount-1)N<<=1;
  const re=new Float64Array(N),im=new Float64Array(N),yr=new Float64Array(N),yi=new Float64Array(N);
  const sum=new Float64Array(takeCount+1),sq=new Float64Array(takeCount+1);
  for(let i=0;i<n;i++)re[i]=xr0[n-1-i];
  for(let i=0;i<takeCount;i++){
    const v=take.read(begin+i,opt.takeChannel-1);yr[i]=v;
    sum[i+1]=sum[i]+v;sq[i+1]=sq[i]+v*v;
  }
  fft(re,im);fft(yr,yi);
  for(let i=0;i<N;i++){const a=re[i]*yr[i]-im[i]*yi[i],b=re[i]*yi[i]+im[i]*yr[i];re[i]=a;im[i]=b;}
  fft(re,im,true);
  // Double precision zero-mean reference and a per-offset normalized take window.
  const scores=new Float64Array(2*reach+1);scores.fill(-Infinity);
  let top=-Infinity,best=-1,negative=0;
  for(let i=0;i<scores.length;i++){
    const sumY=sum[i+n]-sum[i],vy=sq[i+n]-sq[i]-sumY*sumY/n;
    if(vy<power)continue;
    const c=clamp(re[i+n-1]/Math.sqrt(vx*vy));
    scores[i]=c;negative=Math.min(negative,c);
    if(c>top){top=c;best=i;}
  }
  if(best<0)return fail('take-search-too-quiet');
  if(top<opt.minCorrelation)return fail(negative<=-opt.minCorrelation?'opposite-polarity-evidence':'waveform-correlation-below-floor',
    {bestCorrelation:round(top),strongestNegative:round(negative)});
  if(best===0||best===scores.length-1)return fail('search-peak-at-budget-edge',{bestCorrelation:round(top)});
  let second=-1;
  for(let i=0;i<scores.length;i++) if(Math.abs(i-best)>=opt.ambiguitySeparationSamples)second=Math.max(second,scores[i]);
  if(top-second<opt.minPeakMargin)return fail('ambiguous-alternative-waveform-peak',
    {bestCorrelation:round(top),alternativeCorrelation:round(second),peakMargin:round(top-second)});
  const l=scores[best-1],r=scores[best+1],curvature=l-2*top+r;
  const frac=Number.isFinite(curvature)&&curvature< -1e-10?Math.max(-.5,Math.min(.5,.5*(l-r)/curvature)):0;
  return {...report,state:'matched',takeSample:around-reach+best+frac,lagSamples:round(around-reach+best+frac-center),
    correlation:round(top),peakMargin:round(top-second)};
}

function readAudio(raw,channels) {
  check(Buffer.isBuffer(raw)&&raw.length>44&&raw.length<=maxBytes,'bounded PCM16 WAV bytes required');
  const result=channels===1?{pcm:parseMonoPCM16(raw,rate),rate}:decodeStereoPCM16(raw);
  check(result.rate===rate,'audio must be 48 kHz PCM16 on both tracks');
  const frames=result.pcm.length/(2*channels);
  check(frames>0&&frames<=2_000_000,'decoded PCM outside the sample budget');
  return {frames,read:(sample,ch)=>result.pcm.readInt16LE(2*(sample*channels+ch))/32768};
}
function mono(pcm) {
  const h=Buffer.alloc(44);
  h.write('RIFF',0);h.writeUInt32LE(pcm.length+36,4);h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);
  h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);
  h.write('data',36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm]);
}
function resample(take,pos,channels,speed) {
  const y=Math.round(pos);
  if(Math.abs(pos-y)<1e-8&&speed<=1+1e-11)return Array.from({length:channels},(_,ch)=>take.read(y,ch));
  const width=Math.max(1,speed),span=14*width,start=Math.ceil(pos-span),end=Math.floor(pos+span);
  const pair=Array(channels).fill(0);let total=0;
  for(let k=start;k<=end;k++){
    const t=(k-pos)/width,u=t*Math.PI;
    const w=(Math.abs(u)<1e-12?1:Math.sin(u)/u)*(.5+.5*Math.cos(t*Math.PI/14));
    total+=w;
    for(let ch=0;ch<channels;ch++)pair[ch]+=w*take.read(k,ch);
  }
  check(total>1e-8,'missing authorized interpolation support');
  return pair.map(x=>x/total);
}
export function conformWaveSync(spec,load) {
  fields(spec,['format','referenceFile','takeFile','takeChannels','takeChannel','windows','search','limits','render'],'conform spec');
  const {referenceFile,takeFile,takeChannels=1,takeChannel=1,windows,search={},limits,render}=spec;
  check(spec.format===format&&file(referenceFile)&&file(takeFile)&&typeof load==='function'&&iChannels(takeChannels,takeChannel),
    'need wave-sync-render/1, local WAV names and valid take channel selection');
  fields(search,['priorOffsetMs','searchRadiusMs','minCorrelation','minPeakMargin','ambiguitySeparationSamples','minRmsDb'],'search');
  const {priorOffsetMs=0,searchRadiusMs=80,minCorrelation=.72,minPeakMargin=.08,ambiguitySeparationSamples=36,minRmsDb=-46}=search;
  const opts={priorOffsetMs,searchRadiusMs,minCorrelation,minPeakMargin,ambiguitySeparationSamples,minRmsDb,takeChannel};
  check(finite(priorOffsetMs,-30000,30000)&&int(searchRadiusMs,4,500)&&finite(minCorrelation,.45,.99999)&&
    finite(minPeakMargin,.005,.5)&&int(ambiguitySeparationSamples,8,500)&&finite(minRmsDb,-70,-8),'invalid search thresholds');
  check(Array.isArray(windows)&&int(windows.length,5,16),'need 5..16 separate time windows');
  const unique=new Set();
  for(const w of windows){
    fields(w,['id','role','centerMs','lengthMs','priorOffsetMs'],'window');
    check(id(w.id)&&!unique.has(w.id)&&['fit','check'].includes(w.role)&&int(w.centerMs,0,41000)&&
      int(w.lengthMs,4,120)&&(w.priorOffsetMs===undefined||finite(w.priorOffsetMs,-30000,30000)),'invalid search window');
    unique.add(w.id);
  }
  fields(render,['fromMs','toMs','peakCeilingDb'],'render');
  const {fromMs,toMs,peakCeilingDb=-.5}=render;
  check(int(fromMs,0,41000)&&int(toMs,fromMs+1,Math.min(41000,fromMs+12000))&&finite(peakCeilingDb,-60,0),'invalid output excerpt or peak ceiling');
  const referenceBytes=load(referenceFile),takeBytes=load(takeFile);
  const ref=readAudio(referenceBytes,1),take=readAudio(takeBytes,takeChannels);
  const proof=windows.map(w=>findWave(ref,take,w,opts));
  const stats={format,source:'local-PCM16-waveform-correlation',sampleRate:rate,takeChannels,matchChannel:takeChannel,
    referenceSha256:sha(referenceBytes),takeSha256:sha(takeBytes),proof,externalClockVerified:null,gameVerified:null,avSyncVerified:null,
    limits:'Shared local waveform timing and a constant-rate PCM resample only. No dialogue replacement recognition, edit identity, A/V sync, bit-depth conversion, game clocks, true peaks, or listening check.'};
  const failed=proof.find(x=>x.state!=='matched');
  if(failed)return {data:null,report:{...stats,state:'blocked',reason:failed.reason,failedMark:failed.id}};
  const h=install({GtaError:Error});
  const fit=h.globals.waveSync.fit({format:'auteur.wave-sync/1',sampleRate:rate,limits,marks:proof.map(({id,role,referenceSample,takeSample,windowFrames})=>
    ({id,role,referenceSample,takeSample,windowFrames}))});
  if(fit.state!=='fitted')return {data:null,report:{...stats,state:'blocked',reason:fit.reason,fit}};
  const m=h.mapper(fit),lo=fromMs*48,hi=toMs*48;
  if(lo<m.start||hi>m.end)return {data:null,report:{...stats,state:'blocked',reason:'requested-excerpt-outside-measured-fit-span',fit}};
  const min=m.map(lo),max=m.map(hi-1),guard=Math.ceil(14*Math.max(1,m.rate));
  if(min-guard<0||max+guard>=take.frames||hi>ref.frames)
    return {data:null,report:{...stats,state:'blocked',reason:'waveform-filter-handles-missing',fit}};
  const frames=hi-lo,pcm=Buffer.alloc(frames*takeChannels*2),peak=Array(takeChannels).fill(0),limit=10**(peakCeilingDb/20);
  for(let i=0;i<frames;i++) {
    const channels=resample(take,m.map(lo+i),takeChannels,m.rate);
    for(const [ch,value] of channels.entries()){
      const q=Math.round(value*32768),peakCode=Math.max(Math.abs(value),Math.abs(q/32768));
      if(q>32767||q< -32768||value>32767/32768||value< -1||peakCode>limit+1e-12)
        return {data:null,report:{...stats,state:'blocked',reason:'aligned-audio-peak-ceiling-exceeded',fit,
          atSample:lo+i,channel:ch+1,amplitude:peakCode}};
      peak[ch]=Math.max(peak[ch],peakCode);
      pcm.writeInt16LE(q,(i*takeChannels+ch)*2);
    }
  }
  const postTake={frames,read:(n,ch)=>pcm.readInt16LE((n*takeChannels+ch)*2)/32768};
  const renderedChecks=[];
  for(const w of windows.filter(w=>w.role==='check')){
    const target=w.centerMs*48-lo,need=48*(w.lengthMs/2+4);
    if(target-need<0||target+need>frames){
      renderedChecks.push({id:w.id,state:'outside-output-witness-span'});continue;
    }
    const proof=findWave(ref,postTake,{...w,priorOffsetMs:-fromMs},{...opts,searchRadiusMs:4});
    const tolerance=limits?.maxWithheldSamples??3;
    const residual=proof.state==='matched'?proof.takeSample-target:null;
    renderedChecks.push({...proof,expectedOutputSample:target,residualSamples:residual===null?null:round(residual),
      withinTolerance:residual!==null&&Math.abs(residual)<=tolerance+1e-9});
  }
  const recheck=renderedChecks.find(x=>x.withinTolerance===false);
  if(recheck)return {data:null,report:{...stats,state:'blocked',reason:'quantized-waveform-recheck-failed',failedMark:recheck.id,fit,renderedChecks}};
  const data=takeChannels===1?mono(pcm):encodeStereoPCM16(pcm,rate);
  return {data,report:{...stats,state:'conformed',fit,referenceFrames:[lo,hi],frames,peak,renderedChecks,sha256:sha(data),bytes:data.length}};
}
function iChannels(n,c){return int(n,1,2)&&int(c,1,n);}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/conform-wave-sync.mjs --spec sync.json --out synced.wav');
  const f=realpathSync(args[1]),out=resolve(args[3]),root=dirname(f),q=statSync(f);
  check(q.isFile()&&q.size>0&&q.size<=256*1024&&out.toLowerCase().endsWith('.wav'),'need bounded JSON and WAV output');
  const r=conformWaveSync(JSON.parse(readFileSync(f,'utf8')),name=>{
    const f=realpathSync(resolve(root,name)),rel=relative(root,f),s=statSync(f);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)&&s.isFile()&&s.size<=maxBytes,
      'choose bounded regular audio under spec directory');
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
