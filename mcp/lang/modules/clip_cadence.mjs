// Compare presentation timestamps and visible luma steps in active shot windows.
// Supplied or independently decoded clip traces only; never reads engine FPS or game state.
import { isProxy } from 'node:util/types';

const tags=['clip cadence','frame timing','presentation FPS','duplicate frames','content holds','VFR proof','retiming review','capture evidence','luma changes'];
const example='return clipCadence.audit({format:"auteur.clip-cadence/1",timeBase:{num:1,den:1000},nominalFps:50,windows:[{id:"walk",fromMs:0,toMs:180,minChangesPerSecond:20,maxHoldMs:60}],frames:Array.from({length:10},(_,i)=>({pts:i*20,luma:Array(16).fill(30+Math.floor(i/2)*15)}))});';
export const api=[{
  name:'clipCadence.audit',tags,sig:'clipCadence.audit({format,timeBase,nominalFps?,windows,thresholds?,frames})',
  returns:'{state:"within-bounds"|"outside-bounds",presentation,windows,failures,engineFpsVerified:null,speedVerified:null,executed:false}',
  summary:'Offline. Read exact presentation timestamps and finish windows over supplied sampled luma grids; distinguish frame presentation from thresholded visual-change steps and stationary/control traces. The separate CLI verifies timestamps and decodes actual local clips. Never infers engine FPS, input latency, game/physics speed, frame generation or causation. See docs/clip-cadence.md.',
  example,
}];

const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const rnd=x=>+x.toFixed(6)||0;
const abs=x=>x<0n?-x:x;
const gcd=(a,b)=>b?gcd(b,a%b):a;
const b=BigInt;
const scope={engineFpsVerified:null,speedVerified:null,frameGenerationVerified:null,executed:false,
  limits:'Presentation timestamps and regional luma changes only. Compression, camera moves, effects, occlusion, unrelated motion and frame generation can alter the proxy. This does not prove simulation speed or engine frames.'};
function delta(a,b,pixelDelta) {
  let total=0,moved=0;
  for(let i=0;i<a.length;i++){
    const d=Math.abs(a[i]-b[i]);total+=d;if(d>=pixelDelta)moved++;
  }
  return {sum:total,count:moved,mean:total/a.length,percent:100*moved/a.length};
}

export function install({GtaError}) {
  const need=(ok,msg)=>{if(!ok)throw new GtaError('clipCadence: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function ratio(raw,where,rate=false){
    const {num,den}=typeof raw==='number'&&rate?{num:raw,den:1}:rec(raw,['num','den'],where);
    need(int(num,1,1e9)&&int(den,1,1e9)&&(rate?finite(num/den,1,240):finite(num/den,1e-9,1)),
      'invalid '+where+' rational');
    const g=gcd(num,den);return {num:num/g,den:den/g};
  }
  function settings(raw){
    const {format,timeBase,nominalFps,thresholds={},windows}=rec(raw,['format','timeBase','nominalFps','thresholds','windows'],'audit');
    need(format==='auteur.clip-cadence/1','need auteur.clip-cadence/1 format');
    const tb=ratio(timeBase,'time base'),fps=nominalFps===undefined?null:ratio(nominalFps,'nominal frame rate',true);
    const {pixelDelta=5,minMeanDelta=1,minChangedPercent=4,timingToleranceUs=1200,
      maxTimingMissPercent=2,maxPresentationGapMs=100,maxControlMeanDelta=1}=rec(thresholds,
      ['pixelDelta','minMeanDelta','minChangedPercent','timingToleranceUs','maxTimingMissPercent','maxPresentationGapMs','maxControlMeanDelta'],'thresholds');
    need(int(pixelDelta,1,255)&&finite(minMeanDelta,.001,255)&&finite(minChangedPercent,.001,100)&&
      int(timingToleranceUs,0,50000)&&finite(maxTimingMissPercent,0,100)&&finite(maxPresentationGapMs,5,5000)&&
      finite(maxControlMeanDelta,0,64),'invalid luma, timing or control threshold');
    const seen=new Set();let until=0;
    const plans=list(windows,1,16,'active windows').map(o=>{
      const {id:name,fromMs,toMs,minChangesPerSecond,maxHoldMs,minIntervals=4,edgeSlackMs=80,requireControl=false}
        =rec(o,['id','fromMs','toMs','minChangesPerSecond','maxHoldMs','minIntervals','edgeSlackMs','requireControl'],'window');
      need(id(name)&&!seen.has(name)&&int(fromMs,until,30000)&&int(toMs,fromMs+20,30000)&&
        finite(minChangesPerSecond,.1,240)&&finite(maxHoldMs,5,10000)&&int(minIntervals,2,1499)&&
        int(edgeSlackMs,0,500)&&typeof requireControl==='boolean','invalid or overlapping active window');
      seen.add(name);until=toMs;
      return {id:name,fromMs,toMs,minChangesPerSecond,maxHoldMs,minIntervals,edgeSlackMs,requireControl};
    });
    return {tb,fps,plans,pixelDelta,minMeanDelta,minChangedPercent,timingToleranceUs,maxTimingMissPercent,maxPresentationGapMs,maxControlMeanDelta};
  }

  function analyze(raw,rows,source) {
    const s=settings(raw),{tb,fps}=s;
    const n=rows.length;
    need(int(n,3,1500),'need at least three, and at most 1500 decoded frames');
    need(rows.every(x=>Number.isSafeInteger(x.pts)&&finite(x.pts,-1e13,1e13)),'timestamps must be exact integer ticks');
    const hasControl=rows[0].control!==undefined,size=rows[0].luma.length,cs=hasControl?rows[0].control.length:0;
    need(int(size,4,4096)&&(!hasControl||int(cs,4,4096))&&rows.every(x=>x.luma.length===size&&
      (hasControl?x.control?.length===cs:x.control===undefined)),'luma/control grid shapes changed');
    const start=rows[0].pts,M=b(tb.num)*1000000n,D=b(tb.den);
    const u=rows.map(r=>b(r.pts-start)*M);
    const us=x=>Number(x)/Number(D);
    const ms=x=>us(x)/1000;
    const spanMs=ms(u.at(-1));
    const base={...scope,source,timeBase:tb,nominalFps:fps,firstPts:start,frames:n,gridPixels:size,controlPixels:hasControl?cs:null};
    const nonIncreasing=rows.findIndex((r,i)=>i&&r.pts<=rows[i-1].pts);
    if(nonIncreasing>=0)return {...base,state:'outside-bounds',presentation:null,windows:[],
      failures:[{reason:'duplicate-or-reversed-presentation-timestamp',frame:nonIncreasing}]};
    need(spanMs<=30000,'decoded clip exceeds the 30 second audit envelope');
    const gaps=[],worse=[],firstFailures=[];
    let misses=0;
    for(let i=1;i<n;i++){
      const gap=u[i]-u[i-1],gapMs=ms(gap);
      gaps.push(gapMs);
      if(gapMs>s.maxPresentationGapMs+1e-10)worse.push({frame:i,atMs:rnd(ms(u[i])),gapMs:rnd(gapMs)});
      if(fps&&abs(gap*b(fps.num)-1000000n*D*b(fps.den))>b(s.timingToleranceUs)*D*b(fps.num))misses++;
    }
    const sorted=gaps.slice().sort((a,b)=>a-b);
    const p95=sorted[Math.ceil(.95*sorted.length)-1];
    if(worse.length)firstFailures.push({reason:'presentation-gap-budget',count:worse.length,worst:worse.sort((a,b)=>b.gapMs-a.gapMs)[0]});
    const missPct=100*misses/gaps.length;
    if(fps&&missPct>s.maxTimingMissPercent+1e-10)firstFailures.push({reason:'nominal-presentation-timing-budget',missPercent:rnd(missPct)});
    const presentation={timestampSpanMs:rnd(spanMs),averageHz:rnd(1000*(n-1)/spanMs),minGapMs:rnd(sorted[0]),
      p95GapMs:rnd(p95),maxGapMs:rnd(sorted.at(-1)),nominalMissIntervals:fps?misses:null,nominalMissPercent:fps?rnd(missPct):null,
      largeGapCount:worse.length,worstGaps:worse.slice(0,8)};
    const ws=s.plans.map(w=>{
      const lo=b(w.fromMs)*1000n*D,hi=b(w.toMs)*1000n*D,available=[];
      for(let i=0;i<n;i++)if(u[i]>=lo&&u[i]<=hi)available.push(i);
      const issues=[];
      const fail=reason=>{issues.push(reason);firstFailures.push({reason,window:w.id});};
      if(w.requireControl&&!hasControl)fail('missing-required-control');
      const [a,z]=[available[0],available.at(-1)],intervals=Math.max(0,available.length-1);
      const coverage=available.length?{leadBlindMs:rnd(ms(u[a]-lo)),trailBlindMs:rnd(ms(hi-u[z]))}:null;
      if(intervals<w.minIntervals)fail('insufficient-active-window-intervals');
      if(!coverage||u[a]-lo>b(w.edgeSlackMs)*1000n*D||hi-u[z]>b(w.edgeSlackMs)*1000n*D)fail('unobserved-window-edge');
      if(intervals===0)return {id:w.id,frames:available.length,thresholdedChangeHz:null,coverage,issues};
      let changes=0,exactRepeats=0,anchor=a,maxHold=0n,holdAt=a,maxControl=0,maximumStep=0;
      for(let j=a+1;j<=z;j++){
        const d=delta(rows[j].luma,rows[anchor].luma,s.pixelDelta);
        const exact=delta(rows[j].luma,rows[j-1].luma,s.pixelDelta);
        if(exact.sum===0)exactRepeats++;
        if(hasControl)maxControl=Math.max(maxControl,delta(rows[j].control,rows[a].control,s.pixelDelta).mean,
          delta(rows[j].control,rows[j-1].control,s.pixelDelta).mean);
        maximumStep=Math.max(maximumStep,exact.mean);
        const hold=u[j]-u[anchor];
        if(hold>maxHold){maxHold=hold;holdAt=anchor;}
        if(d.mean>=s.minMeanDelta&&d.percent>=s.minChangedPercent){changes++;anchor=j;}
      }
      const rate=1000*changes/ms(u[z]-u[a]),longest=ms(maxHold);
      if(rate+1e-10<w.minChangesPerSecond)fail('too-few-thresholded-luma-steps');
      if(longest>w.maxHoldMs+1e-10)fail('thresholded-content-hold-budget');
      if(hasControl&&maxControl>s.maxControlMeanDelta+1e-10)fail('negative-control-luma-unstable');
      return {id:w.id,firstFrame:a,lastFrame:z,frames:available.length,coverage,visibleChanges:changes,sampledExactRepeats:exactRepeats,
        thresholdedChangeHz:rnd(rate),longestContentHoldMs:rnd(longest),longestHoldStartsMs:rnd(ms(u[holdAt])),
        maxAdjacentLumaDelta:rnd(maximumStep),controlWorstMeanDelta:hasControl?rnd(maxControl):null,issues};
    });
    return {...base,state:firstFailures.length?'outside-bounds':'within-bounds',thresholds:{
      pixelDelta:s.pixelDelta,minMeanDelta:s.minMeanDelta,minChangedPercent:s.minChangedPercent,
      timingToleranceUs:s.timingToleranceUs,maxTimingMissPercent:s.maxTimingMissPercent,
      maxPresentationGapMs:s.maxPresentationGapMs,maxControlMeanDelta:s.maxControlMeanDelta},
      presentation,windows:ws,failures:firstFailures};
  }

  function audit(raw){
    const o=rec(raw,['format','timeBase','nominalFps','thresholds','windows','frames'],'audit');
    const {frames,...q}=o;
    function bytes(o,where){
      const x=list(o,4,512,where);need(x.every(v=>int(v,0,255)),'luma samples need integer codes 0..255');return x;
    }
    const rows=list(frames,3,160,'supplied traces').map(o=>{
      const {pts,luma,control}=rec(o,['pts','luma','control'],'trace row');
      return {pts,luma:bytes(luma,'luma'),control:control===undefined?undefined:bytes(control,'control')};
    });
    return analyze(q,rows,'supplied-luma-trace');
  }
  return {globals:{clipCadence:{audit}},auditDecoded:(q,rows)=>analyze(q,rows,'ffmpeg-decoded-luma-and-matched-timestamps')};
}
