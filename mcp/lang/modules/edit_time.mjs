// Offline editorial time mapping. Pure source coordinates, not media or runtime playback.
import { isProxy } from 'node:util/types';

const ex='const p=editTime.plan({fps:24,sources:{wide:{fps:60,frames:241}},segments:[{id:"reveal",source:"wide",outputFrames:96,pins:[{at:0,frame:0},{at:96,frame:180}]}],beats:[{id:"light-up",segment:"reveal",atFrame:60,sourceFrame:75}]}); ';
const tags=['editor','edit','time remapping','speed ramp','slow motion','freeze frame','hold','clip','cut','source time','beat alignment','previsualization'];
export const api=[{
  name:'editTime.plan',sig:'editTime.plan({fps, sources, segments, beats?, rates?})',
  returns:'{state:"planned"|"blocked",source:"supplied",fps,outputFrames,segments,cuts,beats,mediaVerdict:null,executed:false}', tags,
  summary:'Offline. Design a frame-grid edit with forward speed ramps, exact beats, explicit hard cuts and held source frames. Finds smooth piecewise-cubic source time within a declared rate and acceleration bound; reports infeasible geometry without editing any media. Source IDs and cut markers are supplied, not verified footage. See docs/edit-time.md.',example:ex+'return p',
},{
  name:'editTime.sample',sig:'editTime.sample(plan, outputFrames)',
  returns:'{state:"mapped",rows:[{atFrame,atS,segment,source,sourceFrame,sourceS,rate,frames,mode}],mediaVerdict:null}',tags,
  summary:'Map 1–12 exact or fractional output frame coordinates to authored source time. Disallow frame blends across cuts, trim edges and missing source frames; no image, playback, or sampling from actual media. Requires original same-run plan.',example:ex+'return editTime.sample(p,[0,24,60,95])',
},{
  name:'editTime.boundaries',sig:'editTime.boundaries(plan)',
  returns:'{state:"mapped",fps,outputFrames,segments:[{id,source,sourceFps,kind,join,atFrame,endFrame}],mediaVerdict:null}',tags,
  summary:'Read original authored segment bounds and source-grid rates from the same-run edit receipt. Does not read media or trust modified public summaries.',
  example:ex+'return editTime.boundaries(p)',
},{
  name:'editTime.find',sig:'editTime.find(plan, source, sourceFrame)',
  returns:'{state:"mapped"|"outside_edit",matches,mediaVerdict:null}',tags,
  summary:'Find all appearances of a source-time moment: a fractional screen frame for a moving ramp, a half-open interval for a freeze, or no match. A source may be reused at different edit positions. Requires the original plan; does not seek or inspect footage.',example:ex+'return editTime.find(p,"wide",75)',
}];

const eps=1e-8;
const num=(x,lo,hi)=>Number.isFinite(x) && lo<=x && x<=hi;
const integer=(x,lo,hi)=>Number.isInteger(x) && x>=lo && x<=hi;
const obj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const id=x=>typeof x==='string' && /^[a-zA-Z][\w-]{0,31}$/.test(x) && !Object.hasOwn(Object.prototype,x);
const clean=x=>Object.is(x,-0)?0:x;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const last=x=>x.at(-1);
const beforeFloat=x=>x-2*Number.EPSILON*Math.max(1,Math.abs(x));

function copy(v,need) {
  let left=2800;
  function read(x,d) {
    need(--left>0 && d<=7,'bounded plain data required');
    if (typeof x==='number' || typeof x==='string' || typeof x==='boolean') return x;
    need(x!==null && typeof x==='object' && !isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar || proto===null || (!isProxy(proto) && Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if (ar) need(keys.pop()==='length' && keys.length===x.length && keys.length<=32,'expected a dense bounded array');
    const result=ar?[]:Object.create(null);
    for (const [i,k] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string' && k.length<=32 && (!ar || k===String(i)) && p.enumerable && 'value' in p,
        'expected own enumerable data, not getters');
      result[k]=read(p.value,d+1);
    }
    return result;
  }
  return read(v,0);
}

// Build exact polynomial coefficients in an interval-local coordinate u∈[0,1].
function interval(a,b,fromRate,toRate,fps,srcFps) {
  const dt=b.at-a.at, delta=b.frame-a.frame;
  // When both authored tangents equal the exact secant, the Hermite
  // curve is affine. Use that identity instead of manufacturing tiny
  // cubic terms from multiply/divide round-off at a native frame clock.
  const secantRate=delta*fps/(dt*srcFps),affine=fromRate===secantRate&&toRate===secantRate;
  const c=affine?delta:dt*fromRate*srcFps/fps,e=affine?delta:dt*toRate*srcFps/fps;
  const p=affine?0:-2*delta+c+e,q=affine?0:3*delta-2*c-e;
  const rate=u=>((3*p*u+2*q)*u+c)/dt*fps/srcFps;
  const vertex=p===0 ? -1 : -q/(3*p);
  const rates=[fromRate,toRate,...(vertex>0 && vertex<1?[rate(vertex)]:[])];
  return {a,b,dt,p,q,c,delta,affine,rate,min:Math.min(...rates),max:Math.max(...rates),
    accel:Math.max(Math.abs(2*q),Math.abs(6*p+2*q))*fps*fps/(dt*dt*srcFps)};
}
function evaluate(c,u,offset=u*c.dt) {
  if (u===0) return {sourceFrame:c.a.frame,rate:c.rate(0)};
  if (u===1) return {sourceFrame:c.b.frame,rate:c.rate(1)};
  const advance=c.affine?(c.delta===c.dt?offset:c.delta*offset/c.dt):((c.p*u+c.q)*u+c.c)*u;
  return {sourceFrame:c.a.frame+advance,rate:clean(c.rate(u))};
}
const secant=(a,b,fps,srcFps)=>(b.frame-a.frame)*fps/((b.at-a.at)*srcFps);
const harmonic=(p,q)=>2*p*q/(p+q);

function solve(clip,fps,bounds) {
  const {minRate,maxRate,maxAccel}=bounds, ps=clip.pins, srcFps=clip.src.fps;
  const ds=ps.slice(1).map((b,i)=>secant(ps[i],b,fps,srcFps));
  const lists=ps.map((p,i)=>{
    const a=ds[i-1]??ds[i], b=ds[i]??ds[i-1], want=clamp(harmonic(a,b),minRate,maxRate);
    const vs=p.rate===undefined?[...new Set([want,a,b,(a+b)/2,1,minRate,maxRate].map(x=>clamp(x,minRate,maxRate)))]:[p.rate];
    return vs.map(v=>({v,penalty:p.rate===undefined?(v-want)**2:0}));
  });
  let paths=lists[0].map(x=>({rate:x.v,score:x.penalty,path:[]}));
  for (let i=1;i<ps.length;i++) {
    const before=ps[i-1], after=ps[i];
    const failures={minRate:0,maxRate:0,acceleration:0};
    const next=[];
    for (const x of lists[i]) {
      let best;
      for (const prev of paths) {
        const c=interval(before,after,prev.rate,x.v,fps,srcFps);
        if (c.min<Math.max(0,minRate-eps)) {failures.minRate++; continue;}
        if (c.max>maxRate+eps) {failures.maxRate++; continue;}
        if (c.accel>maxAccel+eps) {failures.acceleration++; continue;}
        const score=prev.score+x.penalty+.0001*c.accel*c.accel;
        if (!best || score<best.score-eps) best={rate:x.v,score,path:[...prev.path,c]};
      }
      if (best) next.push(best);
    }
    if (!next.length) return {failure:{segment:clip.id,fromFrame:clip.at+before.at,toFrame:clip.at+after.at,
      fromSourceFrame:before.frame,toSourceFrame:after.frame,averageRate:ds[i-1],failures},reason:'no curve at the declared rate and acceleration bounds within the tangent candidates'};
    paths=next;
  }
  return {curves:paths.sort((a,b)=>a.score-b.score)[0].path};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if (!ok) throw new GtaError('editTime: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'invalid '+where+' fields');
  const common={source:'supplied',executed:false,mediaVerdict:null};
  function plan(input) {
    const spec=copy(input,need);
    fields(spec,['fps','sources','segments','beats','rates'],'plan');
    const {fps,sources,segments,beats=[],rates={}}=spec;
    need(num(fps,1,240),'output fps must be 1–240');
    need(obj(sources) && integer(Object.keys(sources).length,1,8),'use 1–8 named sources');
    const bank=new Map(Object.entries(sources).map(([name,s])=>{
      need(id(name),'invalid source ID'); fields(s,['fps','frames','cuts'],'source');
      const {fps,frames,cuts=[]}=s;
      need(num(fps,1,240) && integer(frames,1,2_160_000),'source needs numeric fps and a positive integer frame count');
      need(Array.isArray(cuts) && cuts.length<=24 && cuts.every((c,i)=>integer(c,1,frames-1)&&(!i||c>cuts[i-1])),
        'source cuts must be sorted distinct first frames of shots');
      return [name,{name,fps,frames,cuts}];
    }));
    fields(rates,['minRate','maxRate','maxAccel'],'rate');
    const limits={minRate:.05,maxRate:4,maxAccel:12,...rates};
    need(num(limits.maxRate,.01,8) && num(limits.minRate,0,limits.maxRate) && num(limits.maxAccel,0,300),'invalid rate or acceleration bounds');
    need(Array.isArray(segments) && integer(segments.length,1,12),'use 1–12 segments');
    const names=new Set();let outputFrames=0;
    const clips=segments.map((s,i)=>{
      fields(s,['id','source','outputFrames','pins','holdFrame','join'],'segment');
      const {id:name,source,outputFrames:n,pins,holdFrame,join=i?'cut':'start'}=s;
      need(id(name)&&!names.has(name)&&bank.has(source)&&integer(n,1,43_200) && (i ? ['cut','flow'].includes(join) : join==='start'),
        'segment needs a unique ID, a source, positive output frame count and an explicit cut or flow after start');
      names.add(name);
      const src=bank.get(source), at=outputFrames;outputFrames+=n;
      need(outputFrames/fps<=180+eps,'maximum edit duration is 180 seconds');
      const c={id:name,src,at,end:outputFrames,n,join};
      if (holdFrame!==undefined) {
        need(pins===undefined && integer(holdFrame,0,src.frames-1),'hold needs one available source frame and no ramp pins');
        return {...c,holdFrame};
      }
      need(Array.isArray(pins) && integer(pins.length,2,12),'a moving segment needs 2–12 pins');
      for (const [j,p] of pins.entries()) {
        fields(p,['at','frame','rate'],'pin');
        need(integer(p.at,0,n) && integer(p.frame,0,src.frames) && (j ? p.at>pins[j-1].at && p.frame>pins[j-1].frame : p.at===0)
          && (p.rate===undefined || num(p.rate,0,8)),'move pins need increasing output/source frames and optional nonnegative rates');
      }
      need(last(pins).at===n,'last ramp pin must end on outputFrames (exclusive)');
      return {...c,pins};
    });
    const base={...common,fps,outputFrames};
    const block=(reason,failure)=>({...base,state:'blocked',reason,failure,segments:null,beats:null,cuts:null});
    need(Array.isArray(beats) && beats.length<=16,'use at most 16 named beats');
    const cueIds=new Set(), marks=[];
    for (const b of beats) {
      fields(b,['id','segment','atFrame','sourceFrame'],'beat');
      need(id(b.id) && !cueIds.has(b.id) && names.has(b.segment),'each beat needs a unique ID and an existing segment');
      cueIds.add(b.id);
      const c=clips.find(s=>s.id===b.segment);
      need(integer(b.atFrame,c.at,c.end-1)&&integer(b.sourceFrame,0,c.src.frames-1),'beat must land inside its own segment on available frame coordinates');
      const at=b.atFrame-c.at;
      if (c.pins) {
        const found=c.pins.find(p=>p.at===at);
        if (found && found.frame!==b.sourceFrame) return block('beat disagrees with a fixed time pin',{beat:b.id,existingSourceFrame:found.frame,requested:b});
        if (!found) c.pins.push({at,frame:b.sourceFrame});
      } else if (c.holdFrame!==b.sourceFrame) return block('beat requires another frame inside a freeze',{beat:b.id,heldFrame:c.holdFrame,requested:b});
      marks.push({id:b.id,segment:b.segment,atFrame:b.atFrame,source:c.src.name,sourceFrame:b.sourceFrame});
    }
    for (const c of clips) if (c.pins) {
      c.pins.sort((a,b)=>a.at-b.at);
      const miss=c.pins.find((p,i)=>i && p.frame<=c.pins[i-1].frame);
      if (miss) return block('beat timing would repeat, reverse or leave the selected source trim',{segment:c.id,conflict:{atFrame:c.at+miss.at,sourceFrame:miss.frame}});
      const sourceCut=c.src.cuts.find(cut=>c.pins[0].frame<cut && cut<last(c.pins).frame);
      if (sourceCut!==undefined) return block('moving segment crosses an authored source cut; split it into two explicit edit segments',{segment:c.id,sourceCut});
    }
    // Flow joins share a single rate. Cuts intentionally leave both handles independent.
    for (let i=1;i<clips.length;i++) {
      const a=clips[i-1], b=clips[i]; if(b.join!=='flow') continue;
      const from=last(a.pins??[]), to=b.pins?.[0], frame=from?.frame??a.holdFrame;
      if (a.src!==b.src || frame!==(to?.frame??b.holdFrame) || (from && a.src.cuts.includes(frame)))
        return block('flow join crosses a source jump or edit; request an explicit cut',{from:a.id,to:b.id,atFrame:b.at});
      const v0=from?from.rate:0,v1=to?to.rate:0;
      if (v0!==undefined && v1!==undefined && Math.abs(v0-v1)>eps)
        return block('flow rates disagree at the join',{from:a.id,to:b.id,atFrame:b.at,fromRate:v0,toRate:v1});
      const v=v0??v1??clamp(harmonic(secant(a.pins.at(-2),from,fps,a.src.fps),secant(to,b.pins[1],fps,b.src.fps)),limits.minRate,limits.maxRate);
      if (from) from.rate=v;if (to) to.rate=v;
    }
    for (const c of clips) if (c.pins) {
      const ready=solve(c,fps,limits);
      if (!ready.curves) return block(ready.reason,ready.failure);
      c.curves=ready.curves;
    }
    const cuts=clips.flatMap((c,i)=>c.join==='cut'?[{atFrame:c.at,from:clips[i-1].id,to:c.id}]:[]);
    const result={...base,state:'planned',durationS:outputFrames/fps,limits,cuts,beats:marks.sort((a,b)=>a.atFrame-b.atFrame),
      segments:clips.map(c=>({id:c.id,source:c.src.name,kind:c.pins?'ramp':'freeze',join:c.join,atFrame:c.at,endFrame:c.end,
        sourceRange:c.pins?[c.pins[0].frame,last(c.pins).frame]:[c.holdFrame,c.holdFrame],pinCount:c.pins?.length??0,
        rateRange:c.curves?[Math.min(...c.curves.map(c=>c.min)),Math.max(...c.curves.map(c=>c.max))]:[0,0],
        endpointRates:c.curves?[c.curves[0].rate(0),last(c.curves).rate(1)]:[0,0],
        peakAccel:c.curves?Math.max(...c.curves.map(c=>c.accel)):0})),
      limitsOfEvidence:'Curve and approximate frame availability follow supplied trims and cut labels only. No media read, resampling, presentation, audio, live rate change or appearance checked.'};
    plans.set(result,{clips,bank,fps,outputFrames});
    return result;
  }
  function get(p) {const s=plans.get(p);need(s,'use the original planned edit in this run');return s;}
  function sample(p,requested) {
    const {clips,fps,outputFrames}=get(p);
    const q=copy(requested,need);
    need(Array.isArray(q) && integer(q.length,1,12) && q.every(x=>num(x,0,outputFrames)&&x<outputFrames),'sample 1–12 frame coordinates inside the half-open edit');
    return {...common,state:'mapped',rows:q.map(atFrame=>{
      const c=clips.find(b=>atFrame<b.end), at=atFrame-c.at;
      const v=c.curves?c.curves.find(x=>at<x.b.at):null;
      const point=v?evaluate(v,(at-v.a.at)/v.dt,at-v.a.at):{sourceFrame:c.holdFrame,rate:0};
      const from=c.pins?.[0].frame??c.holdFrame, until=c.pins?last(c.pins).frame:c.holdFrame+1;
      // A tiny round-off at the exclusive edge must not authorize its first frame.
      const sourceFrame=point.sourceFrame>=until?beforeFloat(until):Math.max(from,point.sourceFrame);
      const lo=clamp(Math.floor(sourceFrame),from,until-1), hi=lo+1;
      const fraction=clamp(sourceFrame-lo,0,1);
      const next=hi<until && hi<c.src.frames && !c.src.cuts.includes(hi);
      const exact=sourceFrame===lo;
      const mode=c.curves ? exact ? 'exact' : next ? 'bracket' : 'prior-only' : 'freeze';
      return {atFrame,atS:atFrame/fps,segment:c.id,source:c.src.name,sourceFrame,sourceS:sourceFrame/c.src.fps,
        rate:point.rate,mode,frames:mode==='bracket'?[lo,hi]:[lo],weight:mode==='bracket'?fraction:null};
    })};
  }
  function boundaries(p) {
    const {clips,fps,outputFrames}=get(p);
    return {...common,state:'mapped',fps,outputFrames,segments:clips.map(c=>({
      id:c.id,source:c.src.name,sourceFps:c.src.fps,kind:c.pins?'ramp':'freeze',join:c.join,atFrame:c.at,endFrame:c.end,
    }))};
  }
  function find(p,source,frame) {
    const {clips,bank,fps}=get(p), src=bank.get(source);
    need(src && num(frame,0,src.frames) && frame<src.frames,'find needs an available source frame coordinate');
    const matches=clips.filter(c=>c.src===src).flatMap(c=>{
      if (!c.curves) return frame===c.holdFrame?[{segment:c.id,kind:'freeze',atFrame:c.at,endFrame:c.end}]:[];
      if (frame<c.pins[0].frame || frame>=last(c.pins).frame) return [];
      const v=c.curves.find(x=>frame<x.b.frame);
      let lo=0,hi=1;
      const pin=frame===v.a.frame;
      if (!pin) for (let i=0;i<55;i++) {const mid=(lo+hi)/2;if(evaluate(v,mid).sourceFrame<frame) lo=mid; else hi=mid;}
      const f=c.at+v.a.at+(pin?0:(lo+hi)/2*v.dt);
      const atFrame=f>=c.end?beforeFloat(c.end):f;
      return [{segment:c.id,kind:'ramp',atFrame,atS:atFrame/fps}];
    });
    return {...common,state:matches.length?'mapped':'outside_edit',source,sourceFrame:frame,matches};
  }
  return {globals:{editTime:{plan,sample,find,boundaries}}};
}
