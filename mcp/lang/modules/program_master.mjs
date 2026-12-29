// Stereo 48 kHz BS.1770 programme measurement and non-destructive gain plans.
import { isProxy } from 'node:util/types';

const tags=['loudness','mastering','programme loudness','LUFS','true peak','PCM','delivery'];
const format='auteur.program-master/1',fs=48000,hop=4800,span=4*hop;
const maxBytes=8*1024*1024;
const meta={source:'supplied-stereo-pcm',gameVerified:null,audibilityVerified:null,executed:false};
const limits='48 kHz stereo only. ITU K-weighted programme meter and 4x Annex 2 peak estimate. No limiter, noise shaping, licensed compliance certification, playback or game measurement.';
const sw=[1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,.73248077421585];
const hp=[1,-2,1,-1.99004745483398,.99007225036621];
// BS.1770-5 Annex 2 representative polyphase coefficients, exact /8192.
const phases=[[14,90,-161,272,-487,1125,7964,-838,390,-218,122,-68],
  [-239,240,-424,730,-1364,3810,6388,-1641,832,-477,271,-155],
  [-155,271,-477,832,-1641,6388,3810,-1364,730,-424,240,-239],
  [-68,122,-218,390,-838,7964,1125,-487,272,-161,90,14]];
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const db=x=>x>0?20*Math.log10(x):null;
const lu=e=>e>0?-.691+10*Math.log10(e): -Infinity;
const absGate=10**((-70+.691)/10);
const average=a=>a.reduce((s,x)=>s+x,0)/a.length;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
export const api=[{
  name:'programMaster.measure',tags,sig:'programMaster.measure(wavBase64)',
  returns:'{state:"measured"|"below_gate"|"too_short",integratedLufs,samplePeakDbfs,estimatedTruePeakDbtp,gate,frames,audibilityVerified:null}',
  summary:'Offline. Measure complete supplied stereo 48 kHz PCM16 WAV bytes with K-weighted 400 ms windows, two-stage programme gating and 4x oversampled peak estimation. No file path or playback.',
  example:'return programMaster.measure(wavBase64)',
},{
  name:'programMaster.gain',tags,
  sig:'programMaster.gain(originalMeasure,{targetLufs,ceilingDbtp=-1,marginDb=.25,toleranceLu=.2,maxBoostDb=18,maxCutDb=48})',
  returns:'{state:"planned"|"blocked",gainDb?,projectedLufs?,projectedTruePeakDbtp?,reason?}',
  summary:'Offline. Find one constant gain that achieves the target without exceeding the oversampled peak budget. Re-evaluates absolute gating as gain changes; no compressor, limiter or clipping. Use tools/post/master-program-wav.mjs to remeasure actual output bytes and write a new file.',
  example:'const m=programMaster.measure(wavBase64); return programMaster.gain(m,{targetLufs:-23,ceilingDbtp:-1})',
}];

function record(o,allowed,need) {
  need(o!==null&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected plain options');
  const p=Object.getPrototypeOf(o);
  need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain options');
  return Object.fromEntries(Reflect.ownKeys(o).map(k=>{
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(allowed.includes(k)&&d.enumerable&&'value' in d,'unexpected option or accessor');return [k,d.value];
  }));
}
function decode(bytes,need) {
  need(Buffer.isBuffer(bytes)&&bytes.length>=48&&bytes.length<=maxBytes&&bytes.toString('ascii',0,4)==='RIFF'&&
    bytes.toString('ascii',8,12)==='WAVE'&&bytes.readUInt32LE(4)===bytes.length-8,'require bounded complete RIFF/WAVE PCM');
  let i=12,fmt=null,pcm=null;
  for(;i+8<=bytes.length;) {
    const k=bytes.toString('ascii',i,i+4),n=bytes.readUInt32LE(i+4),end=i+8+n;
    need(end+(n&1)<=bytes.length,'broken WAV chunk range');
    if(k==='fmt ') {
      need(!fmt&&n===16,'require a single classic PCM format');
      fmt=bytes.subarray(i+8,end);
    }
    if(k==='data') {
      need(!pcm&&n>0&&n%4===0,'require a single nonempty stereo sample payload');
      pcm=bytes.subarray(i+8,end);
    }
    i=end+(n&1);
  }
  need(i===bytes.length&&fmt&&pcm,'missing WAV format or stereo samples');
  need(fmt.readUInt16LE(0)===1&&fmt.readUInt16LE(2)===2&&fmt.readUInt32LE(4)===fs&&
    fmt.readUInt32LE(8)===fs*4&&fmt.readUInt16LE(12)===4&&fmt.readUInt16LE(14)===16,
    'require stereo signed PCM16 at exactly 48 kHz');
  return pcm;
}
function biquad(p) {
  let z1=0,z2=0;
  return x=>{const y=p[0]*x+z1;z1=p[1]*x-p[3]*y+z2;z2=p[2]*x-p[4]*y;return y;};
}
function gated(blocks,gain=0) {
  const scale=10**(gain/10),allowed=blocks.filter(e=>e*scale>absGate);
  if(!allowed.length) return {lufs:null,absolute:0,relative:0,relativeGateLufs:null};
  const rel=average(allowed)*.1,kept=allowed.filter(e=>e>rel);
  return {lufs:lu(average(kept)*scale),absolute:allowed.length,relative:kept.length,relativeGateLufs:lu(rel*scale)};
}

function measurePcm(pcm) {
  const frames=pcm.length/4,h=new Float64Array(Math.floor(frames/hop));
  const pad=[new Float64Array(frames+22),new Float64Array(frames+22)],ch=pad.map(()=>[biquad(sw),biquad(hp)]);
  const sample=[0,0],over=[0,0],fullScale=[0,0];
  let sum=0;
  for(let i=0;i<frames;i++) {
    for(let c=0;c<2;c++) {
      const q=pcm.readInt16LE(i*4+c*2),x=q/32768;
      if(q===32767||q===-32768) fullScale[c]++;
      sample[c]=Math.max(sample[c],Math.abs(x));
      pad[c][i+11]=x;
      const f=ch[c][1](ch[c][0](x));sum+=f*f;
    }
    if((i+1)%hop===0) {h[Math.floor(i/hop)]=sum;sum=0;}
  }
  // Evaluate the FIR through zero beyond the complete file, including
  // filter ringout. The observed discrete sample is also a lower bound.
  for(let c=0;c<2;c++) for(let i=11;i<frames+22;i++) {
    for(const phase of phases) {
      let x=0;for(let j=0;j<12;j++) x+=phase[j]*pad[c][i-j];
      over[c]=Math.max(over[c],Math.abs(x)/8192);
    }
  }
  const energies=[];
  for(let i=3;i<h.length;i++) energies.push((h[i-3]+h[i-2]+h[i-1]+h[i])/span);
  const a=gated(energies),peak=Math.max(...over,...sample);
  const report={...meta,format,state:frames<span?'too_short':a.lufs===null?'below_gate':'measured',
    sampleRate:fs,frames,durationMs:frames*1000/fs,integratedLufs:a.lufs,
    samplePeakDbfs:db(Math.max(...sample)),samplePeakByChannelDbfs:sample.map(db),
    estimatedTruePeakDbtp:db(peak),estimatedTruePeakByChannelDbtp:over.map((x,i)=>db(Math.max(x,sample[i]))),
    peakOversampling:4,fullScaleSampleCounts:fullScale,
    gate:{blocks:energies.length,absoluteBlocks:a.absolute,relativeBlocks:a.relative,absoluteGateLufs:-70,
      relativeGateLufs:a.relativeGateLufs,unusedTailFrames:energies.length?frames%hop:frames},limits};
  return {report,energies,peak};
}

function gainPlan(witness,options,need) {
  const {targetLufs,ceilingDbtp=-1,marginDb=.25,toleranceLu=.2,maxBoostDb=18,maxCutDb=48}=
    record(options,['targetLufs','ceilingDbtp','marginDb','toleranceLu','maxBoostDb','maxCutDb'],need);
  need(finite(targetLufs,-60,-5)&&finite(ceilingDbtp,-18,-.01)&&finite(marginDb,.05,2)&&finite(toleranceLu,.05,2)&&
    finite(maxBoostDb,0,30)&&finite(maxCutDb,0,60),'invalid loudness target, peak ceiling or gain bounds');
  const base={...meta,format,targetLufs,ceilingDbtp,marginDb,toleranceLu,limits};
  if(witness.report.state!=='measured') return {...base,state:'blocked',reason:witness.report.state};
  const {energies,peak}=witness,lo=-maxCutDb,hi=Math.min(maxBoostDb,ceilingDbtp-marginDb-db(peak));
  if(hi<lo) return {...base,state:'blocked',reason:'peak budget is below the available cut range',maxSafeGainDb:hi};
  const grid=[...new Set([lo,hi,...energies.map(x=>-70-lu(x)).filter(x=>x>lo&&x<hi)])].sort((a,b)=>a-b);
  let best=null;
  function candidate(g) {
    const y=gated(energies,g).lufs;
    if(y===null) return;
    const d=Math.abs(y-targetLufs);
    if(!best||d<best.distance-1e-10||Math.abs(d-best.distance)<=1e-10&&Math.abs(g)<Math.abs(best.gainDb))
      best={gainDb:g,projectedLufs:y,projectedTruePeakDbtp:db(peak)+g,distance:d};
  }
  grid.forEach(candidate);
  for(let i=1;i<grid.length;i++) {
    const a=grid[i-1],b=grid[i],mid=(a+b)/2,y=gated(energies,mid).lufs;
    if(y===null) continue;
    // Once absolute membership is fixed, the relative gate does not
    // change with uniform gain. Find the exact solution in this branch.
    const inset=Math.min((b-a)/4,1e-7);
    candidate(clamp(targetLufs-y+mid,a+inset,b-inset));
  }
  const details={gainRangeDb:[lo,hi],candidateIntervals:Math.max(0,grid.length-1)};
  if(!best||best.distance>toleranceLu)
    return {...base,state:'blocked',reason:'no constant gain meets the loudness target within the peak budget',...details,closest:best};
  return {...base,state:'planned',...details,...best};
}

export function install({GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('programMaster: '+why);};
  const bank=new WeakMap();
  function measureBytes(buf) {
    const pcm=decode(buf,need),w=measurePcm(pcm),receipt=structuredClone(w.report);
    bank.set(receipt,{...w,pcm});
    return receipt;
  }
  function measure(wavBase64) {
    need(typeof wavBase64==='string'&&wavBase64.length<=4*Math.ceil(maxBytes/3)&&wavBase64.length%4===0,'use bounded canonical WAV base64');
    const b=Buffer.from(wavBase64,'base64');
    need(b.toString('base64')===wavBase64,'use canonical WAV base64');
    return measureBytes(b);
  }
  function witness(r) {const w=bank.get(r);need(w,'use the original programme measure from this script');return w;}
  function gain(r,options) {return gainPlan(witness(r),options,need);}
  function render(r,options) {
    const w=witness(r),p=gainPlan(w,options,need);
    if(p.state!=='planned') return {wav:null,report:{...p,input:w.report}};
    const pcm=Buffer.alloc(w.pcm.length),g=10**(p.gainDb/20);
    for(let i=0;i<pcm.length;i+=2) {
      const q=Math.round(w.pcm.readInt16LE(i)*g);
      if(q>32767||q< -32768) return {wav:null,report:{...p,state:'blocked',reason:'proposed gain clips actual PCM'}};
      pcm.writeInt16LE(q,i);
    }
    const a=measurePcm(pcm).report;
    if(a.integratedLufs===null||Math.abs(a.integratedLufs-p.targetLufs)>p.toleranceLu||
       a.estimatedTruePeakDbtp>p.ceilingDbtp-p.marginDb+1e-9)
      return {wav:null,report:{...p,state:'blocked',reason:'quantized delivery failed remeasurement',input:w.report,rejectedOutput:a}};
    const wav=Buffer.alloc(44+pcm.length);
    wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);
    wav.writeUInt32LE(fs,24);wav.writeUInt32LE(fs*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);
    wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
    return {wav,report:{...p,state:'rendered',input:w.report,output:a}};
  }
  return {globals:{programMaster:{measure,gain}},measureBytes,render};
}
