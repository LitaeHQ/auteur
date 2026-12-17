// Edit actual supplied native picture, not an installed camera, engine, or capture helper.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSuppliedRGB,opaqueRGBA} from '../supplied-raster.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';
import {exportEditorialOtio} from './turnover.mjs';

export const FORMAT='auteur.witnessed-dissolve/1';
const KIND='auteur.witnessed-dissolve-brief/1',TAG='AUTEUR OFFLINE DISSOLVE OF SUPPLIED NATIVE PICTURES; NOT GAME CAPTURE.';
const tags=['native dissolve','edit overlap','picture transition','ghost proof','holdout cue','linear light','OTIO'];
export const api=[
  {name:'dissolveDesk.plan',sig:'dissolveDesk.plan({format,name?,startFrame?,size,out,in,before,overlap,after,options,probes,checks,expectedKey?})',
    returns:'{state,renderKey?,selected?,audition?,independent?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Audition bounded authored native overlap handles using actual supplied encoded picture. Freeze one candidate, then run separate image-signal and double-image holdouts. Compose in linear light without trimming failing observations or selecting another candidate using withheld data.',
    example:'return dissolveDesk.plan(spec)'},
  {name:'dissolveDesk.frame',sig:'dissolveDesk.frame(original,outputFrame,{attach?})',
    returns:'{state?,outputFrame,outFrame,inFrame,weightIn,fit,witness,images,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Read the exact addressed decoded sources and mixed pixels for one selected output frame and inspect fit versus withheld diagnostics. A failed look is labeled diagnostic and cannot be handed off.',
    example:'const p=dissolveDesk.plan(spec); return dissolveDesk.frame(p,(spec.startFrame??0)+spec.before)'},
  {name:'dissolveDesk.handoff',sig:'dissolveDesk.handoff(original)',
    returns:'{state,renderKey?,clock?,selected?,bindings?,turnover?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Emit a verified three-piece editorial turnover recipe (unedited outgoing source, baked overlap, unedited incoming source) and the frozen native source/weight mapping. No audio, media authentication, runtime or semantic approval.',
    example:'const p=dissolveDesk.plan(spec); return dissolveDesk.handoff(p)'},
];

const MAX=5*1024*1024,OUT=8*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const R=x=>+x.toFixed(7)||0,own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const scope=()=>({format:FORMAT,source:'supplied-contiguous-native-picture-handles',executed:false,visualConfirmed:null,
  acquisitionVerified:null,editorImportVerified:null,semanticReadability:null});
const srgb=Array.from({length:256},(_,i)=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4);
const code=x=>Math.round(255*Math.max(0,Math.min(1,x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)));
const colorDelta=(b,i,z)=>Math.max(Math.abs(b[i]-z[0]),Math.abs(b[i+1]-z[1]),Math.abs(b[i+2]-z[2]));
const inner=(a,b)=>a.reduce((z,x,k)=>z+x*b[k],0),vdelta=(a,b)=>a.map((x,i)=>x-b[i]);
function rec(x,keys,need,name){
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(x),ks=Reflect.ownKeys(x),v=Object.create(null);
  need((!p||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.length<=keys.length,'invalid '+name+' record');
  for(const k of ks){const d=own(x,k);need(typeof k==='string'&&keys.includes(k)&&data(d),'unexpected '+name+' field');v[k]=d.value;}
  return v;
}
function list(x,lo,hi,need,name){
  need(!isProxy(x)&&Array.isArray(x)&&int(x.length,lo,hi),'invalid '+name+' count');
  const ks=Reflect.ownKeys(x);need(ks.pop()==='length'&&ks.length===x.length,'use dense '+name+' array');
  return ks.map((k,i)=>{const d=own(x,k);need(k===String(i)&&data(d),'unexpected '+name+' entry');return d.value;});
}
function tuple(x,n,lo,hi,need,label,fn=num){
  const v=list(x,n,n,need,label);need(v.every(a=>fn(a,lo,hi)),'invalid '+label+' range');return v;
}
function clock(x,need){
  const [num,den]=tuple(x,2,1,100000,need,'source rational rate',int);
  need(num/den>=8&&num/den<=120,'native rate must be 8–120 fps');
  let a=num,b=den;while(b)[a,b]=[b,a%b];
  return {num:num/a,den:den/a};
}
function read(raw,need){
  const q=rec(raw,['format','name','startFrame','size','out','in','before','overlap','after','options','probes','checks','expectedKey'],need,'dissolve brief'),
    {name='Supplied dissolve',startFrame=0,before,overlap,after}=q;
  need(q.format===KIND&&(q.expectedKey===undefined||isHash(q.expectedKey)),'unsupported brief format or render key');
  need(typeof name==='string'&&name.trim()===name&&name.length>0&&name.length<=90&&!/[\x00-\x1f\x7f]/.test(name)&&
    int(startFrame,0,50000000)&&int(before,1,16)&&int(after,1,16)&&int(overlap,3,18),'invalid named edit, clock origin or overlap');
  const [w,h]=tuple(q.size,2,16,480,need,'native raster',int),duration=before+overlap+after,budget={left:MAX};
  need(w*h<=76800&&duration<=48,'preview raster or span too large');
  const sides={};
  for(const side of ['out','in']){
    const s=rec(q[side],['rate','frames'],need,'source '+side),rate=clock(s.rate,need);
    const frames=list(s.frames,4,36,need,side+' source frames').map(f=>{
      const o=rec(f,['sourceFrame','png','rgb8'],need,'native '+side+' frame');
      need(int(o.sourceFrame,0,2100000),'invalid '+side+' source frame number');
      const p=decodeSuppliedRGB(o,w,h,budget,need);
      return {sourceFrame:o.sourceFrame,...p,rgbSha256:sha(p.rgb)};
    });
    const first=frames[0].sourceFrame,last=first+frames.length;
    need(frames.every((a,k)=>a.sourceFrame===first+k),side+' must contain exact consecutive frame addresses');
    sides[side]={rate,frames,first,last};
  }
  const rate=sides.out.rate;
  need(rate.num===sides.in.rate.num&&rate.den===sides.in.rate.den,'cannot mix different native rational clocks without a separately conformed source');
  const options=list(q.options,1,8,need,'authored candidates').map(o=>{
    const f=rec(o,['id','outStart','inStart','curve','preference'],need,'native overlap candidate');
    const {id:k,outStart,inStart,curve='linear',preference=0}=f;
    need(id(k)&&int(outStart,sides.out.first+before,sides.out.last-overlap)&&int(inStart,sides.in.first,sides.in.last-overlap-after)&&
      ['linear','smooth'].includes(curve)&&int(preference,-1000,1000),'invalid candidate or insufficient original handles');
    return {id:k,outStart,inStart,curve,preference};
  });
  need(new Set(options.map(x=>x.id)).size===options.length&&w*h*duration*options.length<=2500000,'duplicate option names or candidate raster budget');
  const probes=list(q.probes,2,12,need,'picture signals').map(o=>{
    const p=rec(o,['id','phase','side','rect','foreground','ground','tolerance8','minPixels','minSourceDelta8'],need,'picture signal');
    const {id:k,phase,side,tolerance8=8,minPixels=6,minSourceDelta8=25}=p,
      rect=list(p.rect,4,4,need,'signal region'),[l,t,r,b]=rect;
    need(id(k)&&['fit','witness'].includes(phase)&&['out','in'].includes(side)&&
      rect.every((v,i)=>int(v,0,i%2?h:w))&&l<r&&t<b&&(r-l)*(b-t)>=16&&
      int(tolerance8,0,22)&&int(minPixels,3,512)&&num(minSourceDelta8,15,160),'invalid source signal parameters');
    const foreground=tuple(p.foreground,3,0,255,need,'feature RGB',int),ground=tuple(p.ground,3,0,255,need,'ground RGB',int);
    need(colorDelta(foreground,0,ground)>2*tolerance8,'feature/ground signatures overlap');
    return {id:k,phase,side,rect,foreground,ground,tolerance8,minPixels,minSourceDelta8};
  });
  need(new Set(probes.map(x=>x.id)).size===probes.length,'duplicate picture signals');
  const lookup=new Map(probes.map(p=>[p.id,p]));
  const checks=list(q.checks,2,14,need,'picture constraints').map(o=>{
    const v=rec(o,['id','phase','type','from','exclusiveEnd','probe','other','minRetention','maxGapPx','minIou'],need,'picture constraint'),
      {id:k,phase,type,from,exclusiveEnd,probe,other,minRetention=.30,maxGapPx=4,minIou=.52}=v;
    need(id(k)&&['fit','witness'].includes(phase)&&['visible','exclusive'].includes(type)&&int(from,startFrame,startFrame+duration-1)&&
      int(exclusiveEnd,from+1,startFrame+duration)&&lookup.get(probe)?.phase===phase&&num(minRetention,.10,1)&&num(maxGapPx,1,100)&&
      num(minIou,.2,.98),'invalid constraint, capture interval or phase');
    if(type==='exclusive')need(lookup.get(other)?.phase===phase&&lookup.get(other)?.side!==lookup.get(probe)?.side&&
      from>=startFrame+before&&exclusiveEnd<=startFrame+before+overlap,
      'exclusive ghost check needs an opposing-source signal and must lie in the actual overlap');
    else need(other===undefined&&v.maxGapPx===undefined&&v.minIou===undefined,'visible constraint does not use a second probe or overlap tolerances');
    return {id:k,phase,type,from,exclusiveEnd,probe,other:other??null,minRetention,maxGapPx,minIou};
  });
  need(new Set(checks.map(x=>x.id)).size===checks.length&&checks.some(x=>x.phase==='fit')&&checks.some(x=>x.phase==='witness'),
    'name separate fit and strictly held-out picture constraints');
  need(probes.every(p=>checks.some(c=>c.probe===p.id||c.other===p.id)),'all declared probes must drive a named constraint');
  // Do not call an adjacent crop of a training patch an independent witness.
  for(const x of probes)for(const y of probes){
    if(x.phase!=='fit'||y.phase!=='witness'||x.side!==y.side)continue;
    const a=x.rect,b=y.rect;
    need(!(a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3]),'fit and witness signal regions on the same take must not overlap');
  }
  return {w,h,name,startFrame,before,overlap,after,duration,sides,rate,options,probes,checks,lookup,expectedKey:q.expectedKey};
}
function mean(b,list){
  const z=[0,0,0];
  for(const i of list)for(let k=0;k<3;k++)z[k]+=b[3*i+k];
  return z.map(v=>v/list.length);
}
function nativeSignal(q,p,f,cache){
  const key=p.id+':'+f.sourceFrame,old=cache.get(key);
  if(old)return old;
  const [l,t,r,b]=p.rect,hi=[],lo=[],rgb=f.rgb;
  let sx=0,sy=0;
  for(let y=t;y<b;y++)for(let x=l;x<r;x++){
    const i=y*q.w+x,at=3*i;
    if(colorDelta(rgb,at,p.foreground)<=p.tolerance8){hi.push(i);sx+=x+.5;sy+=y+.5;}
    else if(colorDelta(rgb,at,p.ground)<=p.tolerance8)lo.push(i);
  }
  const v=hi.length>=p.minPixels&&lo.length>=p.minPixels?vdelta(mean(rgb,hi),mean(rgb,lo)):null;
  const r0={hi,lo,center:hi.length?[sx/hi.length,sy/hi.length]:null,v:v&&Math.hypot(...v)>=p.minSourceDelta8?v:null};
  cache.set(key,r0);return r0;
}
function visibility(q,p,row,cache){
  const f=row[p.side];
  if(!f)return {state:'side_not_in_frame',retention:null,raw:null,hi:[],lo:[],center:null};
  const x=nativeSignal(q,p,f,cache);
  if(!x.v)return {...x,state:'feature_or_ground_unobserved',retention:null,raw:null};
  // Measure the signed color separation on output pixels at the original
  // feature and companion ground sample positions, not the mix weight.
  const actual=vdelta(mean(row.rgb,x.hi),mean(row.rgb,x.lo)),projection=inner(actual,x.v)/inner(x.v,x.v);
  return {...x,state:'observed',retention:R(projection),raw:projection};
}
function iou(a,b){
  let i=0,j=0,n=0;
  while(i<a.length&&j<b.length){if(a[i]<b[j])i++;else if(a[i]>b[j])j++;else{i++;j++;n++;}}
  return n/(a.length+b.length-n);
}
function evaluate(q,rows,phase,cache){
  const reports=[];
  for(const c of q.checks.filter(t=>t.phase===phase))for(let at=c.from;at<c.exclusiveEnd;at++){
    const row=rows[at-q.startFrame],a=visibility(q,q.lookup.get(c.probe),row,cache),
      b=c.other?visibility(q,q.lookup.get(c.other),row,cache):null;
    let cause=null,gap=null,overlap=null;
    if(a.raw===null||b&&b.raw===null)cause='picture_signal_unobserved';
    else if(c.type==='visible'&&a.raw<c.minRetention)cause='protected_cue_lost';
    else if(b&&a.raw>=c.minRetention&&b.raw>=c.minRetention){
      gap=Math.hypot(...vdelta(a.center,b.center));overlap=iou(a.hi,b.hi);
      if(gap>c.maxGapPx||overlap<c.minIou)cause='both_different_silhouettes_visible';
    }
    const show=x=>x&&{state:x.state,retention:x.retention,featurePixels:x.hi.length,groundPixels:x.lo.length,
      center:x.center?.map(R)??null};
    reports.push({id:c.id,outputFrame:at,state:cause?'refused':'passed',reason:cause,
      first:show(a),second:show(b),gapPx:gap===null?null:R(gap),maskOverlap:overlap===null?null:R(overlap)});
  }
  return reports;
}
function compose(q,c){
  const at=(s,n)=>s.frames[n-s.first];
  return Array.from({length:q.duration},(_,i)=>{
    const j=i-q.before,out=j<q.overlap?at(q.sides.out,c.outStart+j):null,
      incoming=j>=0?at(q.sides.in,c.inStart+j):null;
    const sample=(j+1)/(q.overlap+1),weightIn=!incoming?0:!out?1:c.curve==='smooth'?sample*sample*(3-2*sample):sample;
    const rgb=!incoming?out.rgb:!out?incoming.rgb:Buffer.alloc(q.w*q.h*3);
    if(out&&incoming)for(let p=0;p<rgb.length;p++)rgb[p]=code((1-weightIn)*srgb[out.rgb[p]]+weightIn*srgb[incoming.rgb[p]]);
    return {outputFrame:q.startFrame+i,out,in:incoming,weightIn,rgb};
  });
}
function frameBinding(r){
  return {outputFrame:r.outputFrame,weightIn:r.weightIn,outFrame:r.out?.sourceFrame??null,inFrame:r.in?.sourceFrame??null,
    outSha256:r.out?.sourceSha256??null,inSha256:r.in?.sourceSha256??null,pictureSha256:sha(r.rgb)};
}
function turnover(q,o){
  const fps=q.rate.num/q.rate.den,c=o.candidate,
    inFile='incoming-handles.mov',outFile='outgoing-handles.mov',overlapFile='baked-overlap.mov';
  const span=(id,source,first,n)=>({id,source,outputFrames:n,pins:[{at:0,frame:first},{at:n,frame:first+n}]});
  const data={format:'auteur.editorial-turnover/1',name:q.name,globalStartFrame:q.startFrame,
    edit:{fps,sources:{outgoing:{fps,frames:q.sides.out.last},dissolve:{fps,frames:q.overlap},incoming:{fps,frames:q.sides.in.last}},
      segments:[span('original-tail','outgoing',c.outStart-q.before,q.before),span('witnessed-overlap','dissolve',0,q.overlap),
        span('original-head','incoming',c.inStart+q.overlap,q.after)]},
    media:{outgoing:{file:outFile,sourceFrame0:q.sides.out.first,frames:q.sides.out.frames.length},
      dissolve:{file:overlapFile,frames:q.overlap},incoming:{file:inFile,sourceFrame0:q.sides.in.first,frames:q.sides.in.frames.length}}};
  const verified=exportEditorialOtio(data);
  return {spec:data,...verified};
}
function attach(s,q,row,published){
  const raster=(v,n)=>encodeDepthRGBA(q.w,q.h,opaqueRGBA(v,q.w*q.h),TAG+' '+n);
  const items=[];
  if(row.out)items.push(['outgoing',raster(row.out.rgb,'Supplied outgoing RGB readback.')]);
  if(row.in)items.push(['incoming',raster(row.in.rgb,'Supplied incoming RGB readback.')]);
  items.push(['composite',raster(row.rgb,published?'Checked composite preview.':'Refused diagnostic; not an approved edit.')]);
  const out=Object.fromEntries(items.map(([k,b])=>[k,{sha256:sha(b),image:null}]));
  if(s.images.length+items.length>12||[...s.images.map(x=>x.data?.length??0),...items.map(x=>4*Math.ceil(x[1].length/3))].reduce((a,b)=>a+b,0)>OUT)
    return {...out,issue:'attachment_budget'};
  for(const [k,b] of items){
    s.images.push({mimeType:'image/png',data:b.toString('base64'),via:'supplied-native-dissolve',note:TAG+' '+k});
    out[k].image=s.images.length;
  }
  return out;
}
export function createDissolveDesk({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('dissolveDesk: '+why);},saved=new WeakMap();
  function plan(raw){
    const q=read(raw,need),cache=new Map(),audition=[];
    for(const c of [...q.options].sort((a,b)=>a.preference-b.preference||(a.id<b.id?-1:1))){
      const r=compose(q,c),a=evaluate(q,r,'fit',cache),fail=a.filter(x=>x.state==='refused');
      audition.push({candidate:c,pass:fail.length===0,total:a.length,fail});
    }
    const A=audition.find(a=>a.pass),candidate=(A??audition[0]).candidate,rows=compose(q,candidate),fit=evaluate(q,rows,'fit',cache);
    // Do not inspect witness phase for any partial or losing choice. A witness
    // can veto the single precommitted fit winner; it cannot re-rank choices.
    const witness=A?evaluate(q,rows,'witness',cache):[],failedWitness=witness.filter(x=>x.state==='refused');
    const design={candidate,clock:{...q.rate,firstFrame:q.startFrame,exclusiveEnd:q.startFrame+q.duration},
      size:[q.w,q.h],before:q.before,overlap:q.overlap,after:q.after},
      edit=A&&!failedWitness.length?turnover(q,design):null,
      reason=!A?'no_authored_candidate_passed_fit':failedWitness.length?'frozen_candidate_failed_holdouts':
        edit?.report?.state!=='exported'?'native_turnover_refused':null,
      state=reason?'blocked':'checked';
    const bindings=rows.map(frameBinding),renderKey=sha(JSON.stringify({
      format:FORMAT,name:q.name,design,fit,witness,audition,bindings,probes:q.probes,checks:q.checks,
      allOriginals:Object.fromEntries(Object.entries(q.sides).map(([k,v])=>[k,v.frames.map(f=>[f.sourceFrame,f.sourceSha256])])),turnover:edit?.spec??null,
    }));
    if(q.expectedKey!==undefined&&q.expectedKey!==renderKey)return {...scope(),state:'blocked',reason:'render_key_mismatch',renderKey};
    const out={...scope(),state,reason,renderKey,clock:{...design.clock},selected:A?.candidate.id??null,
      audition:audition.map(x=>({id:x.candidate.id,fitPassed:x.pass,checked:x.total,failures:x.fail.length,firstFailure:x.fail[0]?.reason??null})),
      independent:{testedCandidate:A?.candidate.id??null,checked:witness.length,refused:failedWitness.length,firstFailure:failedWitness[0]?.reason??null}};
    saved.set(out,{q,design,rows,bindings,fit,witness,state,renderKey,edit,selected:A?.candidate.id??null});
    return out;
  }
  function frame(original,at,opts={}){
    const o=saved.get(original);need(o,'expected original same-script dissolve report');
    const {attach:enabled=true}=rec(opts,['attach'],need,'output frame options'),
      {firstFrame,exclusiveEnd}=o.design.clock;
    need(int(at,firstFrame,exclusiveEnd-1)&&typeof enabled==='boolean','output frame is out of range');
    const i=at-firstFrame,row=o.rows[i];
    return {...scope(),state:o.state==='checked'?'checked_frame':'diagnostic_refusal',candidate:o.design.candidate.id,renderKey:o.renderKey,
      ...o.bindings[i],fit:structuredClone(o.fit.filter(x=>x.outputFrame===at)),witness:structuredClone(o.witness.filter(x=>x.outputFrame===at)),
      images:enabled?attach(s,o.q,row,o.state==='checked'):null};
  }
  function handoff(original){
    const o=saved.get(original);need(o,'expected original same-script dissolve report');
    if(o.state!=='checked')return {...scope(),state:'blocked',reason:'no_complete_checked_dissolve',renderKey:o.renderKey};
    return {...scope(),state:'verified',renderKey:o.renderKey,selected:o.selected,clock:{...o.design.clock},
      recipe:structuredClone(o.design),bindings:o.bindings.map(x=>({...x})),turnover:structuredClone(o.edit.spec)};
  }
  function frames(original){
    const o=saved.get(original);need(o?.state==='checked','only a fully checked dissolve can expose media to the local exporter');
    return {out:o.q.sides.out.frames.map(f=>Buffer.from(f.rgb)),in:o.q.sides.in.frames.map(f=>Buffer.from(f.rgb)),
      picture:o.rows.map(r=>Buffer.from(r.rgb)),mix:o.rows.slice(o.q.before,o.q.before+o.q.overlap).map(r=>Buffer.from(r.rgb)),
      otio:structuredClone(o.edit.otio)};
  }
  return {api:{plan,frame,handoff},frames};
}
export function install({GtaError,s}){return {globals:{dissolveDesk:createDissolveDesk({GtaError,s}).api}};}
