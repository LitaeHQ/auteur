// An authored horizontal binaural track. No audio device, playback, game, or file I/O.
import { isProxy } from 'node:util/types';

const tags=['binaural','HRIR','FIR','head-related response','head shadow','spatial audio','moving sound','sound design','interaural delay'];
const ex='const bank={id:"proxy",provenance:"authored",rows:[0,60,120,180,240,300,360].map((a,i)=>[a,[i===1?10:4,4],[[.4,.1],[.5,.1]]]),checks:[{row:[30,[7,4],[[.4,.1],[.5,.1]]],maxDelayErrorSamples:.1,maxTapError:.01},{row:[150,[4,4],[[.4,.1],[.5,.1]]],maxDelayErrorSamples:.1,maxTapError:.01}]}; const p=binauralPreview.plan({format:"auteur.binaural-preview/1",sampleRate:48000,durationMs:600,hrir:bank,listener:[[0,0,0,0],[600,0,0,0]],sources:[{id:"steps",path:[[0,1,1],[600,-1,1]]}]}); ';
export const api=[
  {name:'binauralPreview.plan',tags,sig:'binauralPreview.plan({format,sampleRate,durationMs,hrir,listener,sources,timing?})',
    returns:'{state:"planned"|"blocked",sources,hrir,checks,gameVerified:null,hearingVerified:null,executed:false}',
    summary:'Offline. Plan moving dry headphone audio against a supplied direction-indexed horizontal per-ear FIR and separate sample delays. Validate held-out responses and continuous relative source/listener clearance. No generic pan substitution, measured head claim, or game/audio I/O. See docs/binaural-preview.md.',
    example:ex+'return p;'},
  {name:'binauralPreview.at',tags,sig:'binauralPreview.at(originalPlan,[atMs,...])',
    returns:'{state:"modeled",rows:[{atMs,sources:[{id,azimuthDeg,distanceM,amplitude,earDelaySamples,interauralDelaySamples,fir}]}],gameVerified:null,executed:false}',
    summary:'Offline. Inspect interpolated ear filters, propagation timing and left-minus-right arrival delay at authored sample times. For actual mono-WAV to binaural stereo rendering use tools/post/render-binaural-preview.mjs. No playback or file access in MCP.',
    example:ex+'return binauralPreview.at(p,[0,300,599]);'},
];
const fec=48000,rad=180/Math.PI;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const bscope={source:'supplied-horizontal-HRIR-and-motion',executed:false,gameVerified:null,hearingVerified:null,
  limits:'A direct horizontal offline model from supplied filters and authored tracks. No measured head, validated direction perception, reflections, elevation, live audio or timing verified.'};
const round=x=>+x.toFixed(7)||0;
const mix=(a,b,t)=>a+(b-a)*t;
const w=(x,n)=>(x%n+n)%n;
const d2=(a,b)=>Math.hypot(a[1]-b[1],a[2]-b[2]);
const scalar=x=>10**(x/20);
function locate(xs,t,key=(x)=>x[0]) {
  let lo=0,hi=xs.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>1;if(key(xs[mid])<=t)lo=mid;else hi=mid;}
  return [xs[lo],xs[hi],(t-key(xs[lo]))/(key(xs[hi])-key(xs[lo]))];
}
function pose(keys,t) {
  const [a,b,k]=locate(keys,t);
  return a.map((v,i)=>i===0?t:mix(v,b[i],k));
}
function ears(h,a) {
  const [l,r,u]=locate(h.rows,a,x=>x.azimuth);
  return {neighbors:[l.azimuth,r.azimuth],weight:u,
    delay:l.delay.map((v,i)=>mix(v,r.delay[i],u)),
    fir:l.fir.map((f,i)=>f.map((v,j)=>mix(v,r.fir[i][j],u)))};
}
function clearance(listener,source) {
  const times=[...new Set([...listener,...source].map(x=>x[0]))].sort((a,b)=>a-b);
  let min=Infinity,at=null,max=0;
  const rel=t=>{const a=pose(listener,t),b=pose(source,t);return [b[1]-a[1],b[2]-a[2]];};
  for(let i=1;i<times.length;i++){
    const a=rel(times[i-1]),b=rel(times[i]),dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
    const u=den===0?0:Math.min(1,Math.max(0,-(a[0]*dx+a[1]*dy)/den));
    const q=Math.hypot(a[0]+u*dx,a[1]+u*dy);
    if(q<min){min=q;at=mix(times[i-1],times[i],u);}
    max=Math.max(max,Math.hypot(...a),Math.hypot(...b));
  }
  return {closestM:min,closestAtMs:at,farthestM:max};
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('binauralPreview: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data required');return d.value;}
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
  function track(input,duration,listener){
    const who=listener?'listener':'source';
    const keys=list(input,2,24,who+' path').map(k=>{
      const a=list(k,listener?4:3,listener?4:3,who+' key');
      need(int(a[0],0,duration)&&finite(a[1],-100,100)&&finite(a[2],-100,100)&&(!listener||finite(a[3],-1440,1440)),
        'invalid '+who+' key time, coordinates or continuous yaw');
      return a;
    });
    need(keys[0][0]===0&&keys.at(-1)[0]===duration,'paths must cover the whole timeline from zero to exclusive end');
    for(let i=1;i<keys.length;i++){
      const a=keys[i-1],b=keys[i],dt=(b[0]-a[0])*.001;
      need(dt>=.004&&d2(a,b)<=12*dt+1e-8&&(!listener||Math.abs(b[3]-a[3])<=540*dt+1e-8),
        'path keys must increase by at least 4 ms and respect linear speed and yaw slew bounds');
    }
    return keys;
  }
  function hrir(input){
    const {id:name,provenance,rows,checks}=rec(input,['id','provenance','rows','checks'],'HRIR');
    need(id(name)&&['authored','supplied-calibration'].includes(provenance),'provide named HRIR and explicit provenance label');
    let taps;
    function bankRow(o,check=false){
      const [azimuth,delay,fir]=list(o,3,3,'HRIR row'),angles=check?[.001,359.999]:[0,360];
      need(finite(azimuth,...angles),'azimuth outside allowed domain');
      const d=list(delay,2,2,'ear delays');need(d.every(x=>finite(x,0,120)),'ear delays must be 0..120 samples at 48 kHz');
      const f=list(fir,2,2,'ear FIRs').map(x=>{
        const a=list(x,taps??1,taps??64,'aligned FIR taps');
        if(taps===undefined)taps=a.length;
        need(a.every(t=>finite(t,-2,2))&&Math.abs(a[0])>=1e-5&&a.reduce((r,t)=>r+Math.abs(t),0)<=4,
          'need onset-aligned bounded ear filters; arrival delays are separate');
        return a;
      });
      return {azimuth,delay:d,fir:f};
    }
    const a=list(rows,7,37,'directional HRIR').map(x=>bankRow(x));
    need(a[0].azimuth===0&&a.at(-1).azimuth===360&&a.every((x,i)=>!i||finite(x.azimuth-a[i-1].azimuth,.1,60)),
      'provide explicit full circle at ordered .1..60 degree gaps');
    need(a[0].delay.every((x,i)=>x===a.at(-1).delay[i])&&a[0].fir.every((e,i)=>e.every((x,j)=>x===a.at(-1).fir[i][j])),
      'HRIR 0/360 seam must agree');
    const seen=[];
    const ts=list(checks,2,16,'held-out HRIR').map(x=>{
      const {row,maxDelayErrorSamples:p,maxTapError:q}=rec(x,['row','maxDelayErrorSamples','maxTapError'],'witness');
      need(finite(p,.001,8)&&finite(q,.00001,.25),'invalid witness tolerances');
      const b=bankRow(row,true);
      need(a.every(x=>Math.abs(x.azimuth-b.azimuth)>.001)&&seen.every(x=>Math.abs(x-b.azimuth)>.001),
        'held-out azimuths must be distinct and between grid rows');seen.push(b.azimuth);
      const calc=ears({rows:a},b.azimuth);
      const derr=Math.max(...b.delay.map((v,i)=>Math.abs(v-calc.delay[i])));
      const ferr=Math.max(...b.fir.flatMap((f,i)=>f.map((v,j)=>Math.abs(v-calc.fir[i][j]))));
      return {azimuthDeg:b.azimuth,delayErrorSamples:round(derr),maxTapError:round(ferr),withinTolerance:derr<=p+1e-12&&ferr<=q+1e-12};
    });
    return {name,provenance,taps,rows:a,checks:ts};
  }
  function plan(input){
    const {format,sampleRate,durationMs,hrir:bank,listener,sources,timing='picture-locked'}
      =rec(input,['format','sampleRate','durationMs','hrir','listener','sources','timing'],'scene');
    need(format==='auteur.binaural-preview/1'&&sampleRate===fec&&int(durationMs,8,12000)&&['picture-locked','air'].includes(timing),
      'need 48 kHz binaural-preview/1 at 8..12000 ms with explicit supported timing');
    const h=hrir(bank),l=track(listener,durationMs,true),names=new Set();
    const ss=list(sources,1,4,'source').map(input=>{
      const {id:name,path,gainDb=0,referenceM=1}=rec(input,['id','path','gainDb','referenceM'],'source');
      need(id(name)&&!names.has(name)&&finite(gainDb,-80,0)&&finite(referenceM,.2,5),'invalid source ID, gain or reference distance');
      names.add(name);
      const keys=track(path,durationMs,false),c=clearance(l,keys);
      return {name,keys,c,gain:scalar(gainDb),ref:referenceM};
    });
    const report={...bscope,state:'planned',timing,sampleRate,durationMs,hrir:{id:h.name,provenance:h.provenance,taps:h.taps,directions:h.rows.length-1},checks:h.checks,
      sources:ss.map(({name,c})=>({id:name,closestM:round(c.closestM),closestAtMs:round(c.closestAtMs),farthestM:round(c.farthestM)}))};
    const no=h.checks.find(x=>!x.withinTolerance);
    if(no)return {...report,state:'blocked',reason:'held-out-ear-response-mismatch',failedAzimuthDeg:no.azimuthDeg};
    const close=ss.find(s=>s.c.closestM<.2-1e-12||s.c.farthestM>50+1e-12);
    if(close)return {...report,state:'blocked',reason:'relative-source-clearance',failedSource:close.name};
    saved.set(report,{h,l,ss,timing,durationMs});
    return report;
  }
  function sampler(r){
    const p=saved.get(r);need(p,'use the original successful binaural plan in this run');
    function at(t,i){
      const s=p.ss[i],a=pose(p.l,t),b=pose(s.keys,t),dx=b[1]-a[1],dy=b[2]-a[2],d=Math.hypot(dx,dy),
        az=w(Math.atan2(dx,dy)*rad-a[3],360),v=ears(p.h,az);
      return {...v,id:s.name,az,d,gain:s.gain*s.ref/d,common:p.timing==='air'?d*fec/343:0};
    }
    return {at,ids:p.ss.map(x=>x.name),taps:p.h.taps,durationMs:p.durationMs,maximumRadius:Math.max(...p.ss.map(s=>s.c.farthestM)),timing:p.timing};
  }
  function at(r,times){
    const d=sampler(r),rows=list(times,1,20,'sample time').map(t=>{
      need(finite(t,0,d.durationMs),'sample time outside authored timeline');
      return {atMs:t,sources:d.ids.map((_,i)=>{
        const x=d.at(t,i);
        return {id:x.id,azimuthDeg:round(x.az),distanceM:round(x.d),amplitude:round(x.gain),neighbors:x.neighbors,
          earDelaySamples:x.delay.map(round),interauralDelaySamples:round(x.delay[0]-x.delay[1]),commonDelaySamples:round(x.common),
          fir:x.fir.map(f=>f.map(round))};
      })};
    });
    return {...bscope,state:'modeled',rows};
  }
  return {globals:{binauralPreview:{plan,at}},sampler};
}
