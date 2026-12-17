// Read-only temporal oscillation evidence on native opaque SDR samples.
// Author-selected engineering trigger only; not a clearance/compliance test.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';
import {writeCoveragePng} from './matte_ledger.mjs';

const tags=['luminance oscillation','temporal review','native frames','flicker triage','source dailies','offline'];
export const api=[
  {name:'framePulse.schema',sig:'framePulse.schema()',returns:'{format,brief,method,workflow,limits}',tags,
    summary:'Offline. Read the bounded true-consecutive native SDR oscillation evidence contract. Not safety or WCAG clearance.',
    example:'return framePulse.schema()'},
  {name:'framePulse.plan',sig:'framePulse.plan(brief)',returns:'{state,coverage,regions,missing,executed:false}',tags,
    summary:'Offline. Count complete opposing luminance transition pairs on the same screen pixels in each fully sampled authored time window.',
    example:'return framePulse.plan(pulseBrief)'},
  {name:'framePulse.inspect',sig:'framePulse.inspect(original,{region,endFrame?})',returns:'{state,window,scope,coverage,executed:false}',tags,
    summary:'Offline. Read exact native frame addresses, region event support and complete/incomplete evidence for an original window.',
    example:'const p=framePulse.plan(pulseBrief);return framePulse.inspect(p,{region:pulseBrief.regions[0].id})'},
  {name:'framePulse.trace',sig:'framePulse.trace(original,{region,endFrame?,at:[x,y]})',returns:'{state,runs,cycles,transitions,executed:false}',tags,
    summary:'Offline. Read actual consecutive linear-light transition signs at one original pixel and exact frame addresses. No tracking or pose claims.',
    example:'const p=framePulse.plan(pulseBrief);return framePulse.trace(p,{region:pulseBrief.regions[0].id,at:[5,5]})'},
  {name:'framePulse.render',sig:'framePulse.render(original,{region,endFrame?,kind:"mask"|"strip"})',returns:'{state,image,sha256,assets,executed:false}',tags,
    summary:'Offline. Attach a static affected-pixel data mask or static strip of original pixel crops. Never produces a flashing preview or altered playback.',
    example:'const p=framePulse.plan(pulseBrief);return framePulse.render(p,{region:pulseBrief.regions[0].id,kind:"mask"})'},
  {name:'framePulse.handoff',sig:'framePulse.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal positive measured oscillation or an explicitly bounded no-trigger result, not a safety conclusion; disallow below-threshold proof when samples are missing.',
    example:'const p=framePulse.plan(pulseBrief);return framePulse.handoff(p)'},
  {name:'framePulse.wirePage',sig:'framePulse.wirePage(original,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless editorial evidence JSON with unrounded source identifiers and native frame addresses.',
    example:'const p=framePulse.plan(pulseBrief);return framePulse.wirePage(p,{offset:0,length:1200})'},
  {name:'framePulse.check',sig:'framePulse.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode every original native frame and regenerate region-window, mask and static strip evidence.',
    example:'const p=framePulse.plan(pulseBrief);const h=framePulse.handoff(p);return h.artifact?framePulse.check(pulseBrief,h.artifact):h'}
];
const format='auteur.frame-pulse/1',proof='auteur.frame-pulse-handoff/1';
const limits='Authored same-aperture linear-luma transitions on supplied opaque sRGB8 frame samples only. Not WCAG, legal/medical or flash safety clearance; no saturated-red/chromatic term, display angle/size, HDR luminance, independent playback authentication, moving-object tracking, optics, or missed between-frame events.';
const method='sRGB8 to linear Y (.2126 R + .7152 G + .0722 B), threshold adjacent rises/falls on the same native pixel, count nonoverlapping opposite-sign runs inside each exact right-closed window, flag region by required pixel support. Missing samples invalidate affected windows.';
const meta=()=>({source:'supplied-native-opaque-sdr-frame-sequence',safetyCertified:null,complianceCertified:null,videoDecodedByMcp:false,
  timelineAuthenticated:null,screenMotionTracked:false,liveConfirmed:null,mediaVerified:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestRE=/^[a-f0-9]{64}$/;
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const uniq=a=>new Set(a).size===a.length;
const gcd=(a,b)=>b?gcd(b,a%b):a;
const r5=v=>Number(v.toFixed(5));
const point=(p,w,h)=>Array.isArray(p)&&p.length===2&&int(p[0],0,w-1)&&int(p[1],0,h-1);
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3]&&(a[2]-a[0])*(a[3]-a[1])>=16;
const contains=(r,x,y)=>x>=r[0]&&y>=r[1]&&x<r[2]&&y<r[3];
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const luma=(rgb,k)=>.2126*lin[rgb[k]]+.7152*lin[rgb[k+1]]+.0722*lin[rgb[k+2]];

function data(x,need){
  let nodes=30000,chars=18*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=17,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=1000,'use bounded dense arrays');
    else need(keys.length<=120,'too many fields');
    const o=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const z=Object.getOwnPropertyDescriptor(q,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&z.enumerable&&own(z,'value'),'unexpected key, hole or accessor');
      o[k]=one(z.value,d+1);
    }
    return o;
  }
  return one(x,0);
}
function fields(x,keys,req,need,name){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&req.every(k=>own(x,k)),
    'use '+name+' fields '+keys.join(', '));
  return x;
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','title','transfer','viewport','aperture','clock','span','regions','frames','policy'],
    ['format','title','transfer','viewport','clock','span','regions','frames'],need,'frame pulse brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],16,640)&&int(q.viewport[1],16,360),'use native supplied viewport 16–640 × 16–360; do not rescale for proof');
  const [w,h]=q.viewport;
  const aperture=fields(q.aperture??{canvas:[w,h],offset:[0,0]},['canvas','offset'],['canvas','offset'],need,'full or explicitly cropped source aperture');
  need(Array.isArray(aperture.canvas)&&aperture.canvas.length===2&&int(aperture.canvas[0],w,16384)&&int(aperture.canvas[1],h,16384)&&
    Array.isArray(aperture.offset)&&aperture.offset.length===2&&int(aperture.offset[0],0,aperture.canvas[0]-w)&&int(aperture.offset[1],0,aperture.canvas[1]-h),
    'cropped evidence must carry its native full-canvas size and exact original pixel offset');
  const clock=fields(q.clock,['source','num','den'],['source','num','den'],need,'source frame clock');
  need(ident(clock.source)&&int(clock.num,1,120000)&&int(clock.den,1,12000)&&gcd(clock.num,clock.den)===1&&num(clock.num/clock.den,3,120),
    'named native constant-rate source and a reduced positive 3–120 fps rational required');
  const span=fields(q.span,['first','last'],['first','last'],need,'inclusive native source scope');
  need(int(span.first,0,1e8)&&int(span.last,span.first+1,Math.min(span.first+143,1e8)),'declare inclusive native frame range of 2–144 source samples');
  const n=span.last-span.first+1,pixels=w*h;
  need(pixels*n<=3_000_000,'aperture by promised native frames exceeds budget; independently crop before proof or narrow native range');
  const policy={windowMs:1000,cycles:3,minRiseFall:.18,darkerAtMost:.58,minSupportPermille:140,
    ...fields(q.policy??{},['windowMs','cycles','minRiseFall','darkerAtMost','minSupportPermille'],[],need,'authored editorial trigger')};
  need(int(policy.windowMs,250,1800)&&int(policy.cycles,2,12)&&num(policy.minRiseFall,.08,.75)&&num(policy.darkerAtMost,.12,.90)&&
    int(policy.minSupportPermille,10,800),'invalid authored oscillation trigger limits');
  const intervalFrames=Math.ceil(policy.windowMs*clock.num/(1000*clock.den));
  need(intervalFrames>=2*policy.cycles,'this frame rate/window cannot observe the requested number of complete opposing pairs');
  need(Array.isArray(q.regions)&&q.regions.length>=1&&q.regions.length<=8,'nominate 1–8 distinct fixed screen regions');
  const regions=q.regions.map(r=>{
    const f=fields(r,['id','rect'],['id','rect'],need,'authored fixed region');
    need(ident(f.id)&&rect(f.rect,w,h),'regions require a narrow id and native half-open aperture [L,T,R,B] at least 16 pixels');
    return {...f,pixels:(f.rect[2]-f.rect[0])*(f.rect[3]-f.rect[1])};
  });
  need(uniq(regions.map(r=>r.id))&&uniq(regions.map(r=>r.rect.join('/'))),'named regions and their exact raster extents must be distinct');
  need(Array.isArray(q.frames)&&q.frames.length<=n,'input frames must be a subset of the promised native scope; gaps stay unknown');
  const imageFrames=Array(n).fill(null),ledger=[];
  for(const a of q.frames){
    const row=fields(a,['frame','image'],['frame','image'],need,'source PNG native frame');
    need(int(row.frame,span.first,span.last)&&!imageFrames[row.frame-span.first],'duplicate or outside requested native frame');
    const im=fields(row.image,['png','image','sha256'],['sha256'],need,'exact original opaque source frame');
    need(typeof im.sha256==='string'&&digestRE.test(im.sha256)&&
      (typeof im.png==='string'&&im.image===undefined||im.png===undefined&&int(im.image,1,12)),'provide actual original PNG bytes or same-run image plus SHA-256');
    const pic=decodeSdrProofPicture(im,w,h,images,need);
    need(pic.sourceSha256===im.sha256,'source PNG digest differs for native frame '+row.frame);
    const decodedSha256=sha(pic.rgb);
    imageFrames[row.frame-span.first]={frame:row.frame,rgb:pic.rgb,sourceSha256:pic.sourceSha256,decodedSha256};
    ledger.push({frame:row.frame,sourceSha256:pic.sourceSha256,decodedSha256});
  }
  const original={format,title:q.title,transfer:q.transfer,viewport:[w,h],aperture,clock,span,regions,frames:ledger.sort((a,b)=>a.frame-b.frame),policy};
  return {original,inputSha256:digest(original),w,h,n,pixels,imageFrames,span,clock,policy,regions,intervalFrames,aperture};
}
function transition(a,b,p){
  const d=b-a;
  return Math.abs(d)+1e-12>=p.minRiseFall&&Math.min(a,b)<=p.darkerAtMost+1e-12?(d>0?1:-1):0;
}
function chronology(b){
  const missed=[0],present=b.imageFrames.map(r=>r!==null),missing=[],windows=[],blockedByGap=[];
  for(const [i,v] of present.entries()){
    if(!v)missing.push(b.span.first+i);
    missed.push(missed.at(-1)+(v?0:1));
  }
  const indices=new Map();
  for(let i=b.intervalFrames;i<b.n;i++){
    const start=i-b.intervalFrames;
    if(missed[i+1]-missed[start]){
      blockedByGap.push({endFrame:b.span.first+i,missingCount:missed[i+1]-missed[start]});
      continue;
    }
    const row={n:windows.length,a:start,z:i,baselineFrame:b.span.first+start,endFrame:b.span.first+i,
      firstTransitionFrame:b.span.first+start+1,windowMs:b.policy.windowMs,adjacentPairs:b.intervalFrames};
    windows.push(row);indices.set(row.endFrame,row);
  }
  return {missing,windows,indices,blockedByGap};
}
function analyze(b,seq){
  const N=b.pixels,W=seq.windows.length,R=b.regions.length;
  const flags=new Uint8Array(N*W),counts=Array.from({length:R},()=>new Uint32Array(W));
  const names=new Uint8Array(N),decoded=b.imageFrames.map(p=>p?new Float64Array(N):null);
  const means=b.imageFrames.map(()=>null);
  for(const [i,t] of b.imageFrames.entries()){
    if(!t)continue;
    let sum=0;
    for(let k=0;k<N;k++){const a=luma(t.rgb,k*3);decoded[i][k]=a;sum+=a;}
    means[i]=r5(sum/N);
  }
  for(const [i,g] of b.regions.entries()){
    const [l,t,r,d]=g.rect,mask=1<<i;
    for(let y=t;y<d;y++)for(let x=l;x<r;x++)names[y*b.w+x]|=mask;
  }
  const events=new Uint16Array(b.n),sign=new Int8Array(b.n),turn=new Uint16Array(b.n);
  for(let pixel=0;pixel<N;pixel++){
    const memberships=names[pixel];
    if(!memberships)continue;
    let m=0;
    for(let i=1;i<b.n;i++){
      if(!decoded[i-1]||!decoded[i])continue;
      const s=transition(decoded[i-1][pixel],decoded[i][pixel],b.policy);
      if(!s)continue;
      events[m]=i;sign[m]=s;turn[m]=m?turn[m-1]+(s!==sign[m-1]?1:0):0;
      m++;
    }
    if(m<2*b.policy.cycles)continue;
    let start=0,end=0;
    for(const win of seq.windows){
      while(start<m&&events[start]<=win.a)start++;
      while(end<m&&events[end]<=win.z)end++;
      if(end<=start)continue;
      const runs=1+turn[end-1]-turn[start],cycles=Math.floor(runs/2);
      if(cycles<b.policy.cycles)continue;
      flags[win.n*N+pixel]=1;
      for(let bits=memberships;bits;bits&=bits-1){
        const lsb=bits&-bits,id=31-Math.clz32(lsb);
        counts[id][win.n]++;
      }
    }
  }
  return {flags,counts,means};
}
function windowReport(v,region,win){
  const g=v.b.regions[region],n=v.obs.counts[region][win.n],per=n*1000/g.pixels;
  const {n:_n,a,z,...w}=win,measure={...w,supportPixels:n,regionPixels:g.pixels,supportPermille:r5(per),
    triggered:n*1000>=v.b.policy.minSupportPermille*g.pixels};
  return measure;
}
function build(b){
  const seq=chronology(b),obs=analyze(b,seq),assets=new Map();
  const v={b,seq,obs,assets,portable:null,summary:null,regional:null};
  const regional=b.regions.map((g,i)=>{
    const rows=seq.windows.map(w=>windowReport(v,i,w)),triggered=rows.filter(w=>w.triggered);
    const peak=rows.reduce((m,w)=>!m||w.supportPixels>m.supportPixels?w:m,null);
    const led=[];
    for(const w of triggered){
      const last=led.at(-1);
      if(last&&w.endFrame===last.lastEndFrame+1){last.lastEndFrame=w.endFrame;last.windows++;}
      else led.push({firstEndFrame:w.endFrame,lastEndFrame:w.endFrame,windows:1});
    }
    return {id:g.id,rect:g.rect,pixels:g.pixels,requiredPixels:Math.ceil(b.policy.minSupportPermille*g.pixels/1000),
      peak,triggeredWindows:triggered.length,firstTrigger:triggered[0]??null,episodes:led};
  });
  const fired=regional.some(g=>g.triggeredWindows);
  const state=fired?(seq.missing.length?'local_oscillation_detected_with_unobserved_gaps':'local_oscillation_detected'):
    seq.missing.length||!seq.windows.length?'incomplete_native_source':'no_trigger_in_complete_authored_windows';
  let matches=0;
  for(let i=1;i<b.n;i++)if(b.imageFrames[i]&&b.imageFrames[i-1]?.decodedSha256===b.imageFrames[i].decodedSha256)matches++;
  v.regional=regional;
  v.summary={state,inputSha256:b.inputSha256,clock:b.clock,span:b.span,aperture:b.aperture,policy:b.policy,
    coverage:{declared:b.n,present:b.n-seq.missing.length,wholeEligibleWindows:seq.windows.length,
      unobservedBecauseOfMissingFrames:seq.blockedByGap.length,nativeTransitionsPerWindow:b.intervalFrames,repeatAdjacentDecodedFrames:matches},
    regions:regional,missing:seq.missing,
    next:state==='incomplete_native_source'?'Provide all original consecutive native samples across the requested time windows. Do not interpolate holes or treat unobserved time as below this author trigger.':
      fired?'Inspect the exact flagged native region/time windows. Review original display/broadcast and formal accessibility criteria separately when needed.':
        'No author trigger in these complete supplied sample windows. No other clip, display or safety standard is covered.',limits,...meta()};
  return v;
}
function rowTrace(v,region,win,at){
  const {b}=v,g=b.regions[region],[x,y]=at,k=(y*b.w+x)*3;
  const values=[],pairs=[];let last=0,runs=0;
  for(let i=win.a;i<=win.z;i++){
    const row=b.imageFrames[i],y0=luma(row.rgb,k);
    values.push({frame:row.frame,relativeLuma:r5(y0),sourceSha256:row.sourceSha256});
    if(i===win.a)continue;
    const prev=luma(b.imageFrames[i-1].rgb,k),s=transition(prev,y0,b.policy);
    if(!s)continue;
    if(s!==last)runs++;
    last=s;pairs.push({arrivalFrame:row.frame,sign:s===1?'rise':'fall',magnitude:r5(Math.abs(y0-prev))});
  }
  return {state:'authored_window_pixel_trace',scope:g.id,at,sourceAt:[x+b.aperture.offset[0],y+b.aperture.offset[1]],
    baselineFrame:win.baselineFrame,endFrame:win.endFrame,cycles:Math.floor(runs/2),runs,transitions:pairs,frames:values,
    countedAtThisPixel:Math.floor(runs/2)>=b.policy.cycles,...meta()};
}
function output(v,region,win,kind){
  const key=region+'/'+win.endFrame+'/'+kind,c=v.assets.get(key);
  if(c)return c;
  const b=v.b,g=b.regions[region],[l,t,r,d]=g.rect,w=r-l,h=d-t;
  let png,details;
  const frameSet=[win.a,Math.floor((win.a+win.z)/2),win.z];
  if(kind==='mask'){
    const a=Buffer.alloc(w*h);let q=0;
    for(let y=t;y<d;y++)for(let x=l;x<r;x++)a[q++]=v.obs.flags[win.n*b.pixels+y*b.w+x]?255:0;
    png=writeCoveragePng(w,h,a);
    details={viewport:[w,h],sourceRect:g.rect,encoding:'untinted-grayscale8-data',coveredPixels:v.obs.counts[region][win.n]};
  }else{
    const ow=w*2,oh=h*2,rgb=Buffer.alloc(ow*oh*3,20),tiles=[];
    frameSet.forEach((f,j)=>{
      const x=w*(j%2),y=h*Math.floor(j/2),s0=b.imageFrames[f];
      for(let i=0;i<h;i++)s0.rgb.copy(rgb,((y+i)*ow+x)*3,((t+i)*b.w+l)*3,((t+i)*b.w+r)*3);
      tiles.push({sourceFrame:s0.frame,sourceSha256:s0.sourceSha256,sourceRect:g.rect,stripRect:[x,y,x+w,y+h]});
    });
    png=encodeSdrProofRgb(ow,oh,rgb);
    details={viewport:[ow,oh],encoding:'static-unscaled-source-rgb-crops',tiles};
  }
  const a={png,desc:{kind,region:g.id,endFrame:win.endFrame,sha256:sha(png),bytes:png.length,...details}};
  v.assets.set(key,a);return a;
}
function seal(v){
  if(v.summary.state==='incomplete_native_source')return null;
  if(v.portable)return v.portable;
  const b=v.b,body={format:proof,state:v.summary.state,inputSha256:b.inputSha256,original:b.original,
    coverage:v.summary.coverage,missing:v.seq.missing,blockedWindows:v.seq.blockedByGap,regions:v.regional,
    windows:b.regions.map((g,i)=>({region:g.id,rows:v.seq.windows.map(w=>windowReport(v,i,w))})),
    peakEvidence:v.regional.flatMap((g,i)=>{
      const w=g.peak&&v.seq.indices.get(g.peak.endFrame);
      return w?['mask','strip'].map(kind=>output(v,i,w,kind).desc):[];
    }),meanLumaSamples:v.obs.means.map((a,i)=>({frame:b.span.first+i,meanRelativeLuma:a})),
    method,limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return build(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original framePulse.plan receipt from this run');return r.v;
  }
  function which(v,q){
    const i=v.b.regions.findIndex(g=>g.id===q.region);
    need(i>=0&&(q.endFrame===undefined||int(q.endFrame,v.b.span.first,v.b.span.last)),'choose an original region and in-scope ending frame');
    const end=q.endFrame??v.regional[i].peak?.endFrame;
    return {i,end,w:v.seq.indices.get(end)};
  }
  function schema(){return {format,brief:{required:['format','title','transfer','viewport','clock','span','regions','frames'],optional:['aperture','policy'],
    transfer:'srgb. Exact native no-rescale opaque RGB(A)8 PNG data. viewport [w,h] 16–640 × 16–360. No HDR, APNG or interpretation of video files.',
    aperture:'Optional {canvas:[native source w,h],offset:[x,y]}. Unrescaled crop offset recorded; default whole supplied aperture. A region never stands in for another omitted area.',
    clock:'{source:identifier,num,den} specified constant nominal rational fps 3–120 reduced. Author must independently validate source PTS. These APIs do not authenticate native playback.',
    span:'{first,last} inclusive native source frame numbers, 2–144 samples. Full windows include the observed baseline immediately before the first eligible arrival; exact right-closed (end−window,end]. No retiming or gaps filled.',
    regions:'1–8 {id,rect:[L,T,R,B]}, half-open native local aperture pixels, exact distinct region sizes/positions. Aggregate support separately per region.',
    frames:'Each {frame,image:{sha256,png OR image}}. PNG byte hash, exact opaque source values. Missing frame stays unknown; repeated actual decoded content at different addresses remains valid stillness evidence, not silently dropped.',
    policy:'{windowMs:1000,cycles:3,minRiseFall:.18,darkerAtMost:.58,minSupportPermille:140}, an ordinary authored engineering trigger, NOT WCAG or safety thresholds. Repeated same-sign changes contribute one run; floor(runs/2) is counted per pixel across the whole sampled window. Pure state-preserving chromatic changes may not be detected.'},
    workflow:['framePulse.plan','framePulse.inspect','framePulse.trace','framePulse.render','framePulse.handoff','framePulse.wirePage','framePulse.check'],
    success:'Deliver a scoped pulse finding or no trigger in complete authored sample windows only; preserve underlying actual source identities and missing windows. No safety/release approval.',method,limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,raw){
    const v=get(o),q=fields(data(raw,need),['region','endFrame'],['region'],need,'inspection selection'),{i,end,w}=which(v,q);
    return w?{state:'complete_authored_window',window:windowReport(v,i,w),region:q.region,
      aperture:v.b.aperture,allSourceCoverage:structuredClone(v.summary.coverage),...meta()}:
      {state:'unobserved_requested_window',region:q.region,endFrame:end??null,missing:structuredClone(v.seq.missing),...meta()};
  }
  function trace(o,raw){
    const v=get(o),q=fields(data(raw,need),['region','endFrame','at'],['region','at'],need,'pixel trace selection'),{i,end,w}=which(v,q);
    need(point(q.at,v.b.w,v.b.h)&&contains(v.b.regions[i].rect,...q.at),'choose an original pixel within the authored region');
    return w?rowTrace(v,i,w,q.at):{state:'unobserved_requested_window',region:q.region,endFrame:end??null,...meta()};
  }
  function render(o,raw){
    const v=get(o),q=fields(data(raw,need),['region','endFrame','kind'],['region','kind'],need,'render selection'),{i,end,w}=which(v,q);
    need(['mask','strip'].includes(q.kind),'choose a static mask or original-pixel strip');
    if(!w)return {state:'unobserved_requested_window',region:q.region,endFrame:end??null,image:null,...meta()};
    const a=output(v,i,w,q.kind),png=a.png.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    images.push({data:png,mimeType:'image/png',via:'supplied-source-oscillation-evidence',note:'Static authored-window evidence only. Not a flashing preview or safety assessment.'});
    return {state:'static_window_evidence',image:images.length,...structuredClone(a.desc),...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'insufficient_native_sample_coverage',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'insufficient_native_sample_coverage',...meta()};
    const bytes=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,bytes.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=bytes.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<bytes.length?next:null,total:bytes.length,sha256:sha(bytes),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'insufficient_native_sample_coverage',...meta()};
  }
  return {globals:{framePulse:{schema,plan,inspect,trace,render,handoff,wirePage,check}}};
}
