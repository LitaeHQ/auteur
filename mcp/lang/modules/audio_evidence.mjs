// Encoded audio is a separate instrument, not evidence of which actor,
// sound source or visual event caused it. No path, recording or media APIs.
import { isProxy } from 'node:util/types';

const tags=['audio','sound','timed evidence','WAV','quiet gap','activity','dialogue','foley'];
export const api = [{
  name:'audioEvidence.audit',
  sig:'audioEvidence.audit(wavBase64, {windows, alignment?, continuity?, baseline?, binMs=20, minActiveDb=-40, riseDb=8, maxQuietDb=-45})',
  returns:'{state,source:"supplied",format,alignment,continuity,baseline,windows,executed:false,semanticVerdict:null}',
  required:['state','source','windows','executed'],
  tags,
  summary:'Offline. Analyze bounded supplied PCM16 WAV bytes for expected encoded energy or quiet during named intervals. Optional alignment bounds the first sample on the same clock, not a synchronization claim. Withhold absence on truncation or unknown/filled capture continuity; keep possible vs definite energy separate. No paths, playback, live calls, listening verdict, actor attribution, transcription or causal interpretation. See docs/audio-evidence.md.',
  example:'return audioEvidence.audit(wavBase64,{windows:[{id:"impact",expect:"activity",fromMs:200,toMs:450,minActiveMs:40},{id:"pause",expect:"quiet",fromMs:500,toMs:700}]})',
}];

const maxBytes=4*1024*1024, fullScale=32768, epsilon=1e-7;
const finite=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
const integer=(n,lo,hi)=>Number.isSafeInteger(n) && finite(n,lo,hi);
const label=x=>typeof x==='string' && /^[a-z][a-z0-9_-]{0,31}$/.test(x);
const round=n=>+n.toFixed(3);
const db=n=>n>0?Math.max(-120,20*Math.log10(n/fullScale)):-120;
const max=(xs,f)=>xs.reduce((v,x)=>Math.max(v,f(x)), -Infinity);
const limits='Caller-supplied bytes, clock and continuity only. Values describe encoded energy, not audible words, source, speech, synchronization, actual room loudness or events between bins. Inspect original audio and media independently.';

export function install({GtaError}) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError('audioEvidence: '+why); };
  function field(o,k) {
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d && Object.hasOwn(d,'value'),'plain value fields required');
    return d.value;
  }
  function record(o,keys,what) {
    need(o && typeof o==='object' && !Array.isArray(o) && !isProxy(o),what+' must be a plain record');
    const proto=Object.getPrototypeOf(o);
    need(proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,what+' must be a plain record');
    const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string' && keys.includes(k)),what+' has unknown fields');
    return Object.fromEntries(ks.map(k=>[k,field(o,k)]));
  }
  const span=(r,what)=>need(finite(r.fromMs,0,1e12) && finite(r.toMs,0,1e12) &&
    finite(r.toMs-r.fromMs,10,20000),what+' needs a 10–20000 ms interval');
  function decode(encoded) {
    need(typeof encoded==='string' && encoded.length<=4*Math.ceil(maxBytes/3) && encoded.length%4===0,
      'pass at most 4 MiB of standard base64 WAV data, not a file path');
    const bytes=Buffer.from(encoded,'base64');
    need(bytes.length>=44 && bytes.length<=maxBytes && bytes.toString('base64')===encoded,
      'pass canonical base64 WAV data');
    const four=(i)=>bytes.toString('latin1',i,i+4);
    need(four(0)==='RIFF' && four(8)==='WAVE' && bytes.readUInt32LE(4)===bytes.length-8,
      'need a complete little-endian RIFF/WAVE container');
    let fmt=null, data=null, count=0;
    for (let at=12;at<bytes.length;) {
      need(++count<=128 && at+8<=bytes.length,'invalid WAV chunk table');
      const kind=four(at), size=bytes.readUInt32LE(at+4), off=at+8, tail=off+size+(size&1);
      need(tail<=bytes.length,'truncated WAV chunk');
      if (kind==='fmt ') {
        need(fmt===null && size===16,'need one standard PCM fmt chunk');
        fmt=off;
      } else if (kind==='data') {
        need(data===null && size>0,'need one nonempty WAV data chunk');
        data={off,size};
      }
      at=tail;
    }
    need(fmt!==null && data!==null && bytes.readUInt16LE(fmt)===1 && bytes.readUInt16LE(fmt+14)===16,
      'only PCM16 WAV is supported');
    const channels=bytes.readUInt16LE(fmt+2), rate=bytes.readUInt32LE(fmt+4), stride=bytes.readUInt16LE(fmt+12);
    need(integer(channels,1,2) && integer(rate,8000,96000) && stride===channels*2 &&
      bytes.readUInt32LE(fmt+8)===rate*stride && data.size%stride===0,'invalid PCM channel or frame layout');
    const frames=data.size/stride, durationMs=frames*1000/rate;
    need(finite(durationMs,10,20000),'only 10–20000 ms of supplied audio is supported');
    return {bytes,off:data.off,channels,rate,frames,durationMs};
  }

  function bins(wav,binMs) {
    const framesPerBin=Math.floor(wav.rate*binMs/1000);
    const out=[];
    let sumsq=0, peak=0, clippedFrames=0;
    for (let a=0;a<wav.frames;a+=framesPerBin) {
      const b=Math.min(wav.frames,a+framesPerBin);
      let energy=0, maxAbs=0;
      for (let i=a;i<b;i++) {
        let clipped=false;
        for (let c=0;c<wav.channels;c++) {
          const s=wav.bytes.readInt16LE(wav.off+(i*wav.channels+c)*2);
          energy+=s*s; maxAbs=Math.max(maxAbs,Math.abs(s));
          clipped ||= s<=-32768 || s>=32767;
        }
        if (clipped) clippedFrames++;
      }
      peak=Math.max(peak,maxAbs); sumsq+=energy;
      out.push({fromMs:a*1000/wav.rate,toMs:b*1000/wav.rate,
        peakDb:db(maxAbs),rmsDb:db(Math.sqrt(energy/((b-a)*wav.channels)))});
    }
    return {bins:out,peakDb:round(db(peak)),rmsDb:round(db(Math.sqrt(sumsq/(wav.frames*wav.channels)))),clippedFrames};
  }

  function knownSource(input,durationMs,rate) {
    if (input===undefined) return {state:'unreported'};
    const p=record(input,['fromProcessMs','silenceFilledMs','lateTrimmedMs'],'continuity');
    need(Object.keys(p).length===3 && Object.values(p).every(v=>finite(v,0,60000)),'supply all three nonnegative continuity durations');
    const measured={fromProcessMs:p.fromProcessMs,silenceFilledMs:p.silenceFilledMs,lateTrimmedMs:p.lateTrimmedMs};
    const mismatch=Math.abs(p.fromProcessMs+p.silenceFilledMs-durationMs)>1+1000/rate;
    return {state:mismatch?'duration-mismatch':p.silenceFilledMs>0?'silence-filled':
      p.lateTrimmedMs>0?'trimmed':p.fromProcessMs>0?'supplied-uninterrupted':'unreported',...measured};
  }

  function audit(encoded,input) {
    const {windows,alignment,continuity,baseline,binMs=20,minActiveDb=-40,riseDb=8,maxQuietDb=-45} =
      record(input,['windows','alignment','continuity','baseline','binMs','minActiveDb','riseDb','maxQuietDb'],'audio audit');
    need(integer(binMs,10,100) && finite(minActiveDb,-100,-1) && finite(maxQuietDb,-100,-1) &&
      finite(riseDb,0,40),'use bounded bin sizes and dBFS thresholds');
    const clock=alignment===undefined?{earliestMs:0,latestMs:0}:record(alignment,['earliestMs','latestMs'],'alignment');
    need(finite(clock.earliestMs,0,1e12) && finite(clock.latestMs-clock.earliestMs,0,5000),
      'alignment must bound the first sample on one clock, with at most 5000 ms uncertainty');
    const {earliestMs,latestMs}=clock;
    need(Array.isArray(windows) && !isProxy(windows) && integer(windows.length,1,16),'choose 1–16 windows');
    const seen=new Set(), wanted=Array.from({length:windows.length},(_,i)=>{
      const r=record(field(windows,i),['id','expect','fromMs','toMs','minActiveMs'],'window');
      span(r,'window');
      need(label(r.id) && !seen.has(r.id) && ['activity','quiet'].includes(r.expect),'give each window a unique label and activity or quiet expectation');
      seen.add(r.id);
      if (r.expect==='activity') {
        r.minActiveMs ??= Math.max(binMs,40);
        need(finite(r.minActiveMs,binMs,r.toMs-r.fromMs),'minimum activity must fit the interval and at least one bin');
      } else need(!Object.hasOwn(r,'minActiveMs'),'a quiet window does not take minimum activity');
      return r;
    });
    let baseSpan=null;
    if (baseline!==undefined) {
      baseSpan=record(baseline,['fromMs','toMs'],'baseline');
      span(baseSpan,'baseline');
      need(!wanted.some(w=>w.fromMs<baseSpan.toMs && baseSpan.fromMs<w.toMs),'baseline cannot overlap a measurement interval');
    }

    const wav=decode(encoded), metrics=bins(wav,binMs), source=knownSource(continuity,wav.durationMs,wav.rate);
    const intact=source.state==='supplied-uninterrupted';
    // Earliest wave end and latest wave start define the always-covered interval.
    function aligned(w) {
      // Work in file-relative coordinates instead of adding small bin
      // offsets to large host stamps at an exact decision boundary.
      const definiteFrom=w.fromMs-earliestMs, definiteTo=w.toMs-latestMs;
      const possibleFrom=w.fromMs-latestMs, possibleTo=w.toMs-earliestMs;
      return {
        covered:possibleFrom>=0 && possibleTo<=wav.durationMs,
        definite:metrics.bins.filter(b=>b.fromMs>=definiteFrom && b.toMs<=definiteTo),
        possible:metrics.bins.filter(b=>b.fromMs<possibleTo && b.toMs>possibleFrom),
      };
    }
    let base=null, thresholdLow=minActiveDb, thresholdHigh=minActiveDb;
    if (baseSpan) {
      const {covered,definite,possible}=aligned(baseSpan);
      const comparable=intact && covered && definite.length>=3;
      const powers=definite.map(b=>b.rmsDb).sort((a,b)=>a-b);
      const rms90=comparable?powers[Math.ceil(powers.length*.9)-1]:null;
      // The union's percentile need not bound any actual baseline. A
      // shifted selection is bracketed conservatively by the possible
      // bins' extrema, with identical known placements using one percentile.
      const uncertain=earliestMs!==latestMs && definite.length!==possible.length;
      const lo=!comparable?null:uncertain?Math.min(...possible.map(b=>b.rmsDb)):rms90;
      const hi=!comparable?null:uncertain?max(possible,b=>b.rmsDb):rms90;
      thresholdLow=lo===null?null:Math.max(minActiveDb,lo+riseDb);
      thresholdHigh=hi===null?null:Math.max(minActiveDb,hi+riseDb);
      base={...baseSpan,state:!comparable?'inconclusive':thresholdLow>0?'no-headroom':'sampled',
        definiteBins:definite.length,possibleBins:possible.length,definiteRms90Db:rms90===null?null:round(rms90),
        rmsRangeDb:lo===null?null:[round(lo),round(hi)]};
      if (base.state!=='sampled') thresholdLow=thresholdHigh=null;
    }
    // Count contiguous energetic bins, not a sum of unrelated transients.
    function run(samples,thresholdDb) {
      let last=null, start=0, best=0;
      for (const b of samples) {
        if (b.rmsDb<thresholdDb) { last=null; continue; }
        if (last===null || Math.abs(b.fromMs-last)>epsilon) start=b.fromMs;
        last=b.toMs;
        best=Math.max(best,last-start);
      }
      return best;
    }
    const peak=bs=>bs.length?max(bs,b=>b.peakDb):null;
    const show=n=>n===null?null:round(n);
    const results=wanted.map(w=>{
      const {covered,definite,possible}=aligned(w);
      const lowerPeak=peak(definite),upperPeak=peak(possible);
      const row={...w,covered,definiteBins:definite.length,possibleBins:possible.length,
        definitePeakDb:show(lowerPeak),possiblePeakDb:show(upperPeak)};
      if (alignment!==undefined && source.state==='duration-mismatch')
        return {...row,state:'inconclusive',reason:'clocked-capture-duration-mismatch'};
      if (w.expect==='quiet') {
        if (lowerPeak!==null && lowerPeak>maxQuietDb) return {...row,state:'contradicted',reason:'definite-bin-exceeds-quiet-peak'};
        if (!covered || !intact) return {...row,state:'inconclusive',reason:'capture-coverage-or-continuity-unverified'};
        if (upperPeak===null || upperPeak>maxQuietDb) return {...row,state:'inconclusive',reason:'quiet-window-edge-ambiguous'};
        return {...row,state:'sampled',reason:'encoded-peak-within-bound'};
      }
      if (thresholdLow===null) return {...row,state:'inconclusive',reason:'baseline-unverified'};
      const lower=run(definite,thresholdHigh),upper=run(possible,thresholdLow);
      const evidence={...row,thresholdRangeDb:[round(thresholdLow),round(thresholdHigh)],
        definiteActiveMs:round(lower),possibleActiveMs:round(upper)};
      if (lower+epsilon>=w.minActiveMs) return {...evidence,state:'sampled',reason:'encoded-activity-in-window'};
      if (!covered || !intact) return {...evidence,state:'inconclusive',reason:'capture-coverage-or-continuity-unverified'};
      if (upper+epsilon<w.minActiveMs) return {...evidence,state:'not-observed',reason:'no-qualifying-encoded-activity'};
      return {...evidence,state:'inconclusive',reason:thresholdHigh!==thresholdLow?'baseline-threshold-or-window-ambiguous':'activity-window-edge-ambiguous'};
    });
    const states=results.map(w=>w.state);
    return {state:states.includes('contradicted')?'contradicted':states.includes('inconclusive')?'inconclusive':
      states.includes('not-observed')?'not-observed':'sampled',source:'supplied',runtimeTrusted:false,
      executed:false,semanticVerdict:null,
      format:{encoding:'pcm16',channels:wav.channels,sampleRate:wav.rate,frames:wav.frames,durationMs:round(wav.durationMs)},
      alignment:{basis:alignment===undefined?'file-relative':'supplied-clock',earliestMs,latestMs},
      continuity:source,binMs,peakDb:metrics.peakDb,rmsDb:metrics.rmsDb,clippedFrames:metrics.clippedFrames,
      baseline:base,maxQuietDb,windows:results,limits};
  }
  return {globals:{audioEvidence:{audit}}};
}
