// Fit a short affine recording clock from independent sample-coordinate marks.
// No audio capture, playback, remote access or game clock calls.
import { isProxy } from 'node:util/types';

const tags=['waveform sync','recording offset','clock drift','audio conform','shared waveform','scratch track','double system sound','sample timing'];
const ex='const marks=[12000,36000,60000,84000,108000].map((x,i)=>({id:"m"+i,role:i%2?"check":"fit",referenceSample:x,takeSample:325+x*1.00025,windowFrames:480})); const p=waveSync.fit({format:"auteur.wave-sync/1",sampleRate:48000,marks}); ';
export const api=[
  {name:'waveSync.fit',tags,sig:'waveSync.fit({format,sampleRate,marks,limits?})',
    returns:'{state:"fitted"|"blocked",offsetSamples?,rate?,driftPpm?,marks,scope?,mediaVerified:null,executed:false}',
    summary:'Offline. Fit take sample versus reference sample from independent training and withheld cue correspondences. Reject inconsistent linear clocks, excessive drift, ineligible coverage and false held-out anchors. Local conform-wave-sync.mjs can measure marks on real shared waveform before writing a separately aligned take. See docs/wave-sync.md.',
    example:ex+'return p;'},
  {name:'waveSync.sample',tags,sig:'waveSync.sample(originalFit,[referenceSample,...])',
    returns:'{state:"mapped",rows:[{referenceSample,takeSample}],mediaVerified:null,executed:false}',
    summary:'Offline. Query the original fitted clock inside the measured training span. Positive offset reads a later take sample. This does not read or edit waveform data. No extrapolation.',
    example:ex+'return waveSync.sample(p,[12000,60000]);'},
];
const rate=48000;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const round=(x,p=6)=>+x.toFixed(p)||0;
const scope={source:'supplied-sample-coordinates',executed:false,mediaVerified:null,gameVerified:null,syncVerified:null,
  limits:'A single affine model on supplied timing marks. The model alone is not shared-waveform, performance, A/V sync, capture clock or game evidence.'};

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('waveSync: '+msg);};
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
  function fit(raw) {
    const {format,sampleRate,marks,limits={}}=rec(raw,['format','sampleRate','marks','limits'],'fit');
    need(format==='auteur.wave-sync/1'&&sampleRate===rate,'need wave-sync/1 at 48000 samples/s');
    const {maxDriftPpm=2000,maxFitSamples=2,maxWithheldSamples=3,minSpanMs=500}=
      rec(limits,['maxDriftPpm','maxFitSamples','maxWithheldSamples','minSpanMs'],'clock limits');
    need(finite(maxDriftPpm,10,5000)&&finite(maxFitSamples,.05,12)&&finite(maxWithheldSamples,.05,12)&&
      int(minSpanMs,200,6000),'invalid clock drift, residual tolerance or coverage');
    const ids=new Set();
    const points=list(marks,5,16,'marks').map(o=>{
      const {id:name,role,referenceSample:x,takeSample:y,windowFrames:n}=rec(o,['id','role','referenceSample','takeSample','windowFrames'],'mark');
      need(id(name)&&!ids.has(name)&&['fit','check'].includes(role)&&int(n,192,5760)&&
        int(x,Math.floor(n/2),2_000_000)&&finite(y,Math.floor(n/2),2_000_000),'invalid unique role, sample center or window length');
      ids.add(name);return {id:name,role,referenceSample:x,takeSample:y,windowFrames:n};
    }).sort((a,b)=>a.referenceSample-b.referenceSample);
    const disjoint=(a,b,key)=>a[key]+(a.windowFrames-Math.floor(a.windowFrames/2))<=b[key]-Math.floor(b.windowFrames/2)+1e-10;
    need(points.every((p,i)=>!i||disjoint(points[i-1],p,'referenceSample')&&disjoint(points[i-1],p,'takeSample')),
      'match windows overlap or take events are reordered');
    const train=points.filter(p=>p.role==='fit'),held=points.filter(p=>p.role==='check');
    const basic={...scope,sampleRate};
    const block=(reason,more={})=>({...basic,state:'blocked',reason,marks:points,...more});
    if(train.length<3||held.length<2)return block('not-enough-training-and-check-marks');
    const lo=train[0].referenceSample,hi=train.at(-1).referenceSample,span=hi-lo;
    if(span<minSpanMs*48)return block('insufficient-training-span');
    const middle=(lo+hi)/2;
    if(!held.some(p=>lo<p.referenceSample&&p.referenceSample<middle)||!held.some(p=>middle<p.referenceSample&&p.referenceSample<hi)||
      held.some(p=>p.referenceSample<=lo||p.referenceSample>=hi))return block('held-out-marks-must-cover-both-halves');
    const mean=train.reduce((z,p)=>z+p.referenceSample,0)/train.length;
    const intercept=train.reduce((z,p)=>z+p.takeSample-p.referenceSample,0)/train.length;
    let xx=0,xy=0;
    for(const p of train){const dx=p.referenceSample-mean;xx+=dx*dx;xy+=dx*(p.takeSample-p.referenceSample-intercept);}
    const slope=xy/xx,clock=1+slope,offset=intercept-slope*mean,drift=slope*1e6;
    if(!finite(drift,-maxDriftPpm,maxDriftPpm))return block('clock-drift-exceeds-bound',{driftPpm:round(drift)});
    const mapped=map=>offset+clock*map;
    const checks=points.map(p=>{
      const predicted=mapped(p.referenceSample),residual=p.takeSample-predicted;
      const tolerance=p.role==='fit'?maxFitSamples:maxWithheldSamples;
      return {...p,predictedTakeSample:round(predicted),residualSamples:round(residual),withinTolerance:Math.abs(residual)<=tolerance+1e-9};
    });
    const issue=checks.find(c=>c.role==='fit'&&!c.withinTolerance)??checks.find(c=>!c.withinTolerance);
    if(issue)return block(issue.role==='fit'?'training-residual-exceeds-bound':'held-out-residual-exceeds-bound',{marks:checks,failedMark:issue.id});
    const result={...basic,state:'fitted',offsetSamples:round(offset,9),rate:round(clock,12),driftPpm:round(drift),
      referenceSpan:[lo,hi],marks:checks,maxFitResidualSamples:Math.max(...checks.filter(p=>p.role==='fit').map(p=>Math.abs(p.residualSamples))),
      maxCheckResidualSamples:Math.max(...checks.filter(p=>p.role==='check').map(p=>Math.abs(p.residualSamples)))};
    saved.set(result,{mapped,clock,offset,lo,hi});
    return result;
  }
  function mapper(p) {
    const x=saved.get(p);need(x,'use the original successful fit from this run');
    return {map:r=>{need(finite(r,x.lo,x.hi),'reference coordinate is outside the trained span');return x.mapped(r);},
      rate:x.clock,offset:x.offset,start:x.lo,end:x.hi};
  }
  function sample(p,values) {
    const x=mapper(p);
    return {...scope,state:'mapped',rows:list(values,1,24,'reference samples').map(r=>({referenceSample:r,takeSample:round(x.map(r),9)}))};
  }
  return {globals:{waveSync:{fit,sample}},mapper};
}
