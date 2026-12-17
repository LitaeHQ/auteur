// Read-only proxy-to-native picture correspondence within an author-declared
// candidate set. Never guesses a source, transforms footage or relinks media.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';
import {writeCoveragePng} from './matte_ledger.mjs';

const tags=['picture matchback','proxy reference','native frames','editorial source identity','held-out PNG','offline'];
export const api=[
  {name:'pictureMatchback.schema',sig:'pictureMatchback.schema()',returns:'{format,brief,method,workflow,limits}',tags,
    summary:'Offline. Read the bounded actual proxy-to-native frame correspondence and held-out witness contract.',
    example:'return pictureMatchback.schema()'},
  {name:'pictureMatchback.plan',sig:'pictureMatchback.plan(brief)',returns:'{state,choice,tried,coverage,failed,executed:false}',tags,
    summary:'Offline. Test finite authored native source, integer offset and crop offers against fitting proxy pixels, freeze a uniquely distinguished candidate, then test untouched withheld pictures.',
    example:'return pictureMatchback.plan(matchbackBrief)'},
  {name:'pictureMatchback.inspect',sig:'pictureMatchback.inspect(original,proxyFrame)',returns:'{state,sourceFrame,criteria,regions,executed:false}',tags,
    summary:'Offline. Read the exact locked offer, per-raster and fixed region residuals for one sampled proxy address.',
    example:'const m=pictureMatchback.plan(matchbackBrief);return pictureMatchback.inspect(m,matchbackBrief.review.frames[0].frame)'},
  {name:'pictureMatchback.resolve',sig:'pictureMatchback.resolve(original,proxyFrame)',returns:'{state,proxyFrame,nativeFrame,sourceId,executed:false}',tags,
    summary:'Offline. Return only an exact independently checked native source address; an unaudited intervening address remains unknown.',
    example:'const m=pictureMatchback.plan(matchbackBrief);return pictureMatchback.resolve(m,matchbackBrief.review.frames[0].frame)'},
  {name:'pictureMatchback.render',sig:'pictureMatchback.render(original,{frame,kind:"strip"|"difference"})',returns:'{state,image,sha256,diagnosticOnly,executed:false}',tags,
    summary:'Offline. Attach exact proxy/reference comparison strip or raw grayscale maximum channel error. Failed or incomplete sequences are diagnostics only.',
    example:'const m=pictureMatchback.plan(matchbackBrief);return pictureMatchback.render(m,{frame:matchbackBrief.review.frames[0].frame,kind:"strip"})'},
  {name:'pictureMatchback.handoff',sig:'pictureMatchback.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal eligible native correspondences with actual source, proxy and preview byte identities; does not relink, edit or time-stretch media.',
    example:'const m=pictureMatchback.plan(matchbackBrief);return pictureMatchback.handoff(m)'},
  {name:'pictureMatchback.wirePage',sig:'pictureMatchback.wirePage(original,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without truncation or synthesized native addresses.',
    example:'const m=pictureMatchback.plan(matchbackBrief);return pictureMatchback.wirePage(m,{offset:0,length:1200})'},
  {name:'pictureMatchback.check',sig:'pictureMatchback.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode original source and proxy PNG bytes, recompute fitting/distinguishing evidence, then replay all held-out matches.',
    example:'const m=pictureMatchback.plan(matchbackBrief);const h=pictureMatchback.handoff(m);return h.artifact?pictureMatchback.check(matchbackBrief,h.artifact):h'}
];
const format='auteur.picture-matchback/1',proof='auteur.picture-matchback-handoff/1';
const limits='Finite authored sources, native offsets, simple crops and optional mirrored X, using actual opaque sRGB8 PNG samples only. No arbitrary source search, VFR/retiming, interpolation, camera registration, color grading, temporal continuity, semantic identity, file relinking, original capture authentication, game state or review approval.';
const method='Native screenshot crop with author-provided integer 1–8 isotropic box factor, average in linear sRGB and quantize once, then optionally mirror proxy X. Compare exact opaque sRGB codes, require texture in separate control/signature regions and hold out distinct pixels.';
const meta=()=>({source:'supplied-opaque-proxy-and-native-png-samples',runtimeChecked:null,contentInferred:false,
  mediaVerified:null,continuousFramesVerified:false,relinked:false,promoted:false,executed:false});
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
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3];
const area=r=>(r[2]-r[0])*(r[3]-r[1]);
const contains=(r,x,y)=>x>=r[0]&&y>=r[1]&&x<r[2]&&y<r[3];
const overlaps=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
const rgb=x=>Array.isArray(x)&&x.length===3&&x.every(y=>int(y,0,255));
const delta=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const enc=a=>Math.min(255,Math.max(0,Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055))));

function data(x,need){
  let nodes=28000,chars=18*1024*1024;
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
function picture(o,w,h,images,need){
  const q=fields(o,['png','image','sha256'],['sha256'],need,'original supplied image');
  need(typeof q.sha256==='string'&&digestRE.test(q.sha256)&&
    (typeof q.png==='string'&&q.image===undefined||q.png===undefined&&int(q.image,1,12)),'provide actual opaque PNG bytes or same-run image plus SHA-256');
  const z=decodeSdrProofPicture(q,w,h,images,need);
  need(z.sourceSha256===q.sha256,'source PNG digest differs from its declared identity');
  return {rgb:z.rgb,sha256:z.sourceSha256,decodedSha256:sha(z.rgb)};
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','title','transfer','clock','review','sources','offers','regions','limits'],
    ['format','title','transfer','clock','review','sources','offers','regions'],need,'picture matchback brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  const clock=fields(q.clock,['num','den'],['num','den'],need,'shared constant native rate');
  need(int(clock.num,1,120000)&&int(clock.den,1,12000)&&gcd(clock.num,clock.den)===1&&num(clock.num/clock.den,3,120),
    'use one nominal reduced constant native rate for original and proxy; no retiming');
  const p=fields(q.review,['id','size','frames'],['id','size','frames'],need,'actual review proxy');
  need(ident(p.id)&&Array.isArray(p.size)&&p.size.length===2&&int(p.size[0],12,480)&&int(p.size[1],12,320),
    'use exact 12–480 × 12–320 authored proxy size');
  const [w,h]=p.size;
  const policy={tol8:4,withinPermille:960,regionWithinPermille:960,texture8:12,margin8:8,distinctivePermille:120,
    ...fields(q.limits??{},['tol8','withinPermille','regionWithinPermille','texture8','margin8','distinctivePermille'],[],need,'evidence limits')};
  need(int(policy.tol8,0,8)&&int(policy.withinPermille,920,1000)&&int(policy.regionWithinPermille,920,1000)&&
    int(policy.texture8,8,90)&&int(policy.margin8,3,30)&&int(policy.distinctivePermille,70,1000),
    'bounded native matching, texture and candidate-distinction tolerances required');
  need(Array.isArray(q.regions)&&q.regions.length>=2&&q.regions.length<=8,'nominate separate fixed signature and stable control regions');
  const regions=q.regions.map(r=>{
    const f=fields(r,['id','rect','kind'],['id','rect','kind'],need,'fixed native proxy region');
    need(ident(f.id)&&rect(f.rect,w,h)&&area(f.rect)>=24&&['signature','control'].includes(f.kind),'regions require ≥24 distinct proxy pixels and an independent role');
    return {...f,pixels:area(f.rect)};
  });
  need(uniq(regions.map(r=>r.id))&&regions.some(r=>r.kind==='signature')&&regions.some(r=>r.kind==='control')&&
    regions.every((r,i)=>regions.slice(i+1).every(s=>!overlaps(r.rect,s.rect))),'clarify signature and textured control roles; overlapping regions would double count evidence');
  need(Array.isArray(p.frames)&&p.frames.length>=4&&p.frames.length<=10,'give 4–10 actual review proxy samples with distinct fit and held-out addresses');
  const review=[],reviewSeen=new Set(),reviewBy=new Map(),picSeen=new Set();
  for(const a of p.frames){
    const t=fields(a,['frame','use','image','marks'],['frame','use','image','marks'],need,'proxy frame');
    need(int(t.frame,0,1e8)&&!reviewSeen.has(t.frame)&&['fit','withheld'].includes(t.use),'give unique native proxy frame number and fit or withheld role');
    reviewSeen.add(t.frame);
    const x=picture(t.image,w,h,images,need);
    need(!picSeen.has(x.decodedSha256),'same decoded review picture cannot serve as new or withheld evidence');
    picSeen.add(x.decodedSha256);
    need(Array.isArray(t.marks)&&t.marks.length>=2&&t.marks.length<=10,'give 2–10 original sampled color witnesses for each actual review frame');
    const marks=t.marks.map(m=>{
      fields(m,['id','at','expected'],['id','at','expected'],need,'independently authored source/witness mark');
      need(ident(m.id)&&point(m.at,w,h)&&rgb(m.expected)&&regions.some(r=>contains(r.rect,...m.at)),
        'witness must mark exact expected RGB8 within an authored signature or control');
      return m;
    });
    need(uniq(marks.map(m=>m.id))&&uniq(marks.map(m=>m.at.join('/')))&&
      ['signature','control'].every(k=>marks.some(m=>regions.some(r=>r.kind===k&&contains(r.rect,...m.at)))),
      'each review frame needs distinct exact color witnesses in both a signature and a control');
    const row={frame:t.frame,use:t.use,sha256:x.sha256,decodedSha256:x.decodedSha256,marks};
    review.push({...row,rgb:x.rgb});reviewBy.set(t.frame,review.at(-1));
  }
  review.sort((a,b)=>a.frame-b.frame);
  const fitting=review.filter(r=>r.use==='fit'),held=review.filter(r=>r.use==='withheld');
  need(fitting.length>=2&&held.length>=2,'give at least two distinct fitting and two separately withheld review frames');
  need(Array.isArray(q.sources)&&q.sources.length>=1&&q.sources.length<=5,'offer 1–5 named original source arrays');
  const bySrc=new Map(),sourceDesc=[];
  let budget=w*h*review.length;
  for(const a of q.sources){
    const s=fields(a,['id','size','frames'],['id','size','frames'],need,'actual supplied native source');
    need(ident(s.id)&&!bySrc.has(s.id)&&s.id!==p.id&&Array.isArray(s.size)&&s.size.length===2&&int(s.size[0],w,640)&&int(s.size[1],h,480)
      &&Array.isArray(s.frames)&&s.frames.length>=1&&s.frames.length<=36,'named candidate native source needs exact original raster size and bounded frame records');
    const [W,H]=s.size,map=new Map();
    const f=s.frames.map(t=>{
      fields(t,['frame','image'],['frame','image'],need,'candidate native frame');
      need(int(t.frame,0,1e8)&&!map.has(t.frame),'original source frame numbers may be sparse but not duplicated');
      budget+=W*H;need(budget<=3_000_000,'combined full decoded source and proxy budget exceeded');
      const x=picture(t.image,W,H,images,need),id={frame:t.frame,sha256:x.sha256,decodedSha256:x.decodedSha256};
      map.set(t.frame,{...id,rgb:x.rgb});return id;
    }).sort((a,b)=>a.frame-b.frame);
    bySrc.set(s.id,{id:s.id,W,H,map});sourceDesc.push({id:s.id,size:s.size,frames:f});
  }
  need(Array.isArray(q.offers)&&q.offers.length>=2&&q.offers.length<=12,'offer 2–12 explicitly allowed native correspondence hypotheses');
  const offers=q.offers.map(a=>{
    const f=fields(a,['id','source','offset','crop','mirrorX'],['id','source','offset','crop'],need,'authored finite source/offset/crop offer');
    const s=bySrc.get(f.source);
    need(ident(f.id)&&s&&int(f.offset,-1e8,1e8)&&rect(f.crop,s.W,s.H)&&(f.mirrorX===undefined||typeof f.mirrorX==='boolean'),
      'offer a known named source, actual integer native frame offset and in-bounds fixed pixel crop');
    const [l,t,r,d]=f.crop,factor=(r-l)/w;
    need(int(factor,1,8)&&d-t===h*factor,'exact integer uniform box factor 1–8 from source crop to proxy size; no aspect or time fitting');
    need(review.every(r=>int(r.frame+f.offset,0,1e8)),'offered native frame address is out of allowable range');
    return {...f,mirrorX:f.mirrorX??false,factor};
  });
  need(uniq(offers.map(x=>x.id))&&uniq(offers.map(f=>[f.source,f.offset,...f.crop,f.mirrorX].join('/'))),'do not duplicate author source/crop/native offset offers');
  need(offers.reduce((n,f)=>n+area(f.crop)*fitting.length,0)<=10_000_000,'combined authored search work exceeds budget; narrow the finite offered candidates');
  const original={format,title:q.title,transfer:q.transfer,clock,review:{id:p.id,size:p.size,
    frames:review.map(({rgb,...u})=>u)},sources:sourceDesc,offers,regions,policy};
  return {original,inputSha256:digest(original),w,h,policy,bySrc,review,reviewBy,fitting,held,offers,regions};
}
function project(b,source,f,c){
  const [l,t]=f.crop,n=f.factor,k=1/(n*n),rgb=Buffer.alloc(b.w*b.h*3);
  for(let y=0;y<b.h;y++)for(let x=0;x<b.w;x++){
    const u=f.mirrorX?b.w-1-x:x;
    let a=0,d=0,e=0;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){
      const index=((t+y*n+i)*source.W+l+u*n+j)*3;
      a+=lin[c.rgb[index]];d+=lin[c.rgb[index+1]];e+=lin[c.rgb[index+2]];
    }
    const p=(y*b.w+x)*3;
    rgb[p]=enc(a*k);rgb[p+1]=enc(d*k);rgb[p+2]=enc(e*k);
  }
  return rgb;
}
function quality(mask,r,w,frame,lim,deep){
  const [l,t,right,bottom]=r,N=area(r),min=[255,255,255],max=[0,0,0];
  let within=0,strong=0,worst=0,total=0;
  for(let y=t;y<bottom;y++)for(let x=l;x<right;x++){
    const i=y*w+x,d=mask[i],c=i*3;
    if(d<=lim.tol8)within++;
    if(d>=lim.tol8+lim.margin8)strong++;
    total+=d;worst=Math.max(worst,d);
    for(let j=0;j<3;j++){min[j]=Math.min(min[j],frame[c+j]);max[j]=Math.max(max[j],frame[c+j]);}
  }
  return {within,strong,pixels:N,texture8:Math.max(...max.map((v,i)=>v-min[i])),
    withinPermille:Math.floor(within*1000/N),strongPermille:Math.floor(strong*1000/N),
    ...(deep?{worst8:worst,mean8:r5(total/N)}:{})};
}
function evaluate(b,f,ref){
  const s=b.bySrc.get(f.source),expectedFrame=ref.frame+f.offset,src=s.map.get(expectedFrame);
  if(!src)return {ref,actual:null,difference:null,strong:false,
    view:{proxyFrame:ref.frame,nativeFrame:expectedFrame,state:'unobserved_native_source_frame',issues:[{id:'specified_native_source_frame_missing'}]}};
  const predicted=project(b,s,f,src),mask=Buffer.alloc(b.w*b.h),issues=[];
  let first=null;
  for(let i=0;i<mask.length;i++){
    const c=i*3,v=Math.max(Math.abs(predicted[c]-ref.rgb[c]),Math.abs(predicted[c+1]-ref.rgb[c+1]),Math.abs(predicted[c+2]-ref.rgb[c+2]));
    mask[i]=v;
    if(!first&&v>b.policy.tol8)first={at:[i%b.w,Math.floor(i/b.w)],predicted:[...predicted.subarray(c,c+3)],review:[...ref.rgb.subarray(c,c+3)],error8:v};
  }
  const metrics=quality(mask,[0,0,b.w,b.h],b.w,ref.rgb,b.policy,true);
  if(metrics.within*1000<metrics.pixels*b.policy.withinPermille)issues.push({id:'review_picture_pixels_differ',first});
  const regions=b.regions.map(r=>{
    const m=quality(mask,r.rect,b.w,ref.rgb,b.policy,true);
    if(m.texture8<b.policy.texture8)issues.push({id:'review_region_not_distinctly_textured',role:r.id});
    if(m.within*1000<m.pixels*b.policy.regionWithinPermille)issues.push({id:'authored_region_pixels_differ',role:r.id});
    return {...r,...m};
  });
  const marks=ref.marks.map(m=>{
    const c=(m.at[1]*b.w+m.at[0])*3,x=[...ref.rgb.subarray(c,c+3)],y=[...predicted.subarray(c,c+3)];
    if(delta(x,m.expected)>b.policy.tol8)issues.push({id:'declared_mark_disagrees_with_original_review',mark:m.id,at:m.at});
    if(delta(y,m.expected)>b.policy.tol8)issues.push({id:'candidate_misses_review_mark',mark:m.id,at:m.at});
    return {...m,review:x,predicted:y,reviewError8:delta(x,m.expected),predictedError8:delta(y,m.expected)};
  });
  const strong=regions.some(r=>r.kind==='signature'&&r.texture8>=b.policy.texture8&&r.strong*1000>=r.pixels*b.policy.distinctivePermille);
  return {ref,actual:predicted,difference:mask,strong,view:{proxyFrame:ref.frame,nativeFrame:expectedFrame,use:ref.use,state:issues.length?'pixel_witness_refused':'checked',
    nativeSha256:src.sha256,nativeDecodedSha256:src.decodedSha256,reviewSha256:ref.sha256,reviewDecodedSha256:ref.decodedSha256,
    projectedRgbSha256:sha(predicted),metrics,regions,marks,first,issues}};
}
function calculate(b){
  const fitted=new Map(),tried=[],rows=new Map();
  for(const f of b.offers){
    const fit=b.fitting.map(r=>evaluate(b,f,r));
    fitted.set(f.id,fit);
    const good=fit.filter(a=>a.view.state==='checked').length,strong=fit.filter(a=>a.strong).length;
    tried.push({id:f.id,source:f.source,offset:f.offset,crop:f.crop,factor:f.factor,mirrorX:f.mirrorX,
      fitChecked:good,fittingFrames:b.fitting.length,signatureDisagreementFrames:strong,
      unavailable:fit.filter(a=>!a.actual).map(a=>a.view.nativeFrame),
      fitFailures:fit.filter(a=>a.view.state!=='checked').map(x=>({proxyFrame:x.view.proxyFrame,issues:x.view.issues}))});
  }
  const eligible=tried.filter(q=>q.fitChecked===b.fitting.length),reasons=[];
  let choice=null;
  if(tried.some(x=>x.unavailable.length))reasons.push({id:'not_all_offered_fitting_originals_are_available'});
  if(eligible.length!==1)reasons.push({id:eligible.length?'multiple_fitting_sources_are_indistinguishable':'no_offer_matches_all_fitting_pictures',
    offers:eligible.map(x=>x.id)});
  if(eligible.length===1){
    const tooClose=tried.filter(x=>x.id!==eligible[0].id&&x.signatureDisagreementFrames<2).map(x=>x.id);
    if(tooClose.length)reasons.push({id:'fitting_distinction_not_repeated_in_independent_signature_frames',offers:tooClose});
  }
  if(!reasons.length)choice=b.offers.find(x=>x.id===eligible[0].id);
  if(choice){
    for(const x of fitted.get(choice.id))rows.set(x.ref.frame,x);
    for(const r of b.held){
      const x=evaluate(b,choice,r);rows.set(r.frame,x);
      if(x.view.state!=='checked')reasons.push({id:x.view.state,proxyFrame:r.frame,nativeFrame:x.view.nativeFrame,issues:x.view.issues});
    }
  }
  const state=!choice?'matchback_fit_unresolved':reasons.length?'withheld_matchback_refused':'witnessed_native_matchback_ready';
  const summary={state,inputSha256:b.inputSha256,choice,tried,failed:reasons,coverage:{fitting:b.fitting.length,
    withheld:b.held.length,checkedWithheld:b.held.filter(r=>rows.get(r.frame)?.view.state==='checked').length,unwitnessedFramesRemainUnknown:true},
    next:state==='matchback_fit_unresolved'?'Acquire distinctive independent proxy/native samples for each offered source or recover missing original frames; never choose by preferred filename.':
      state==='withheld_matchback_refused'?'Keep the locked candidate and inspect the first changed native address. Resolve the real discrepancy upstream; do not choose a different offer using withheld pixels.':null,limits,...meta()};
  return {b,summary,rows,portable:null,assets:new Map()};
}
function output(v,row,kind){
  const key=kind+'/'+row.ref.frame,c=v.assets.get(key);
  if(c)return c;
  const {w,h}=v.b;
  let png,details;
  if(kind==='difference'){
    png=writeCoveragePng(w,h,row.difference);
    details={viewport:[w,h],encoding:'untinted raw maximum RGB8 code delta',decodedDifferenceSha256:sha(row.difference)};
  }else{
    const ow=w*2,oh=h,rgb=Buffer.alloc(ow*oh*3);
    for(let y=0;y<h;y++){
      row.ref.rgb.copy(rgb,y*ow*3,y*w*3,(y+1)*w*3);
      row.actual.copy(rgb,(y*ow+w)*3,y*w*3,(y+1)*w*3);
    }
    png=encodeSdrProofRgb(ow,oh,rgb);
    details={viewport:[ow,oh],encoding:'actual proxy left; fixed source projection right',tiles:[
      {source:'actual-proxy',sha256:row.ref.sha256,rect:[0,0,w,h]},
      {source:'reprojected-original',originalSha256:row.view.nativeSha256,decodedProjectedSha256:row.view.projectedRgbSha256,rect:[w,0,ow,h]},
    ]};
  }
  const a={png,desc:{kind,frame:row.ref.frame,sha256:sha(png),bytes:png.length,...details}};
  v.assets.set(key,a);return a;
}
function address(v,row){
  return {proxyId:v.b.original.review.id,proxyFrame:row.ref.frame,proxySha256:row.ref.sha256,
    sourceId:v.summary.choice.source,nativeFrame:row.view.nativeFrame,nativeSha256:row.view.nativeSha256,role:row.ref.use};
}
function seal(v){
  if(v.summary.state!=='witnessed_native_matchback_ready')return null;
  if(v.portable)return v.portable;
  const b=v.b,matched=b.review.map(r=>v.rows.get(r.frame));
  const body={format:proof,state:v.summary.state,inputSha256:b.inputSha256,original:b.original,choice:v.summary.choice,tried:v.summary.tried,
    mappedFrames:matched.map(row=>address(v,row)),reviews:matched.map(o=>o.view),coverage:v.summary.coverage,
    comparisonArtifacts:matched.flatMap(row=>['strip','difference'].map(kind=>output(v,row,kind).desc)),
    next:'Use source id and native frame only at the independently witnessed addresses. Do not apply a continuous relink, infer adjacent cuts or substitute an untested proxy transform.',method,limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original pictureMatchback.plan receipt from this run');return r.v;
  }
  function schema(){return {format,brief:{required:['format','title','transfer','clock','review','sources','offers','regions'],optional:['limits'],
    transfer:'srgb. Exact source/proxy opaque RGB(A)8 PNG data and original SHA-256. No movie reading, external paths, HDR or arbitrary resizing beyond fixed authored integer box crop.',
    clock:'{num,den} one shared reduced native constant-frame-rate ratio, 3–120. Source/proxy PTS validated separately by author. No time warping or interpolation.',
    review:'{id,size:[w,h],frames:[{frame,use:"fit"|"withheld",image:{sha256,png OR image},marks:[{id,at:[x,y],expected:[R,G,B]}]}]}. Exact proxy size 12–480 × 12–320, at least two fit and two distinct withheld decoded originals. 2–10 original author RGB8 witnesses per frame in both signature and control. Compare actual opaque PNG bytes.',
    sources:'1–5 {id,size:[w,h],frames:[{frame,image:{sha256,png OR image}}]}; original source size ≥ proxy, max 640×480. Frame addresses are exact; absent original is unresolved, not interpolated. No path or name guessing.',
    offers:'2–12 explicit {id,source,offset,crop:[L,T,R,B],mirrorX?:boolean}. Native source address = proxy frame + fixed integer offset. Fixed crop box exact uniform integer reduction factor 1–8; mirror is horizontal only when offered. All fitting alternatives must have original samples. Require unique all-fit candidate, and ≥2 distinct signature frame mismatches in every other offered source; withheld pixels never choose the candidate.',
    regions:'2–8 mutually disjoint {id,kind:"signature"|"control",rect:[L,T,R,B]}. ≥24 half-open proxy pixels each, at least one of both roles. Texture and exact marks guarded in each review.',
    limits:'{tol8:4,withinPermille:960,regionWithinPermille:960,texture8:12,margin8:8,distinctivePermille:120}; max RGB code difference. Both whole picture and each protected signature/control independently tested.'},
    workflow:['pictureMatchback.plan','pictureMatchback.inspect','pictureMatchback.resolve','pictureMatchback.render','pictureMatchback.handoff','pictureMatchback.wirePage','pictureMatchback.check'],
    success:'witnessed_native_matchback_ready. No untested interval is asserted or relinked.',method,limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,frame){
    const v=get(o);need(v.b.reviewBy.has(frame),'choose an original sampled proxy address');
    const row=v.rows.get(frame);
    return row?{...structuredClone(row.view),...meta()}:{state:'blocked',reason:'no_frozen_fitting_choice_available',...meta()};
  }
  function resolve(o,frame){
    need(int(frame,0,1e8),'choose a bounded native proxy frame number');
    const v=get(o),row=v.rows.get(frame);
    if(v.summary.state!=='witnessed_native_matchback_ready'||!row)return {state:'unwitnessed_proxy_address',proxyFrame:frame,...meta()};
    return {state:'native_address_witnessed',...address(v,row),...meta()};
  }
  function render(o,raw){
    const v=get(o),q=fields(data(raw,need),['frame','kind'],['frame','kind'],need,'comparison render');
    need(v.b.reviewBy.has(q.frame)&&['difference','strip'].includes(q.kind),'choose original sampled proxy address and static comparison type');
    const row=v.rows.get(q.frame);
    if(!row?.actual)return {state:'blocked',reason:'no_frozen_comparable_source_picture',image:null,...meta()};
    const a=output(v,row,q.kind),png=a.png.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    const diagnosticOnly=v.summary.state!=='witnessed_native_matchback_ready';
    images.push({data:png,mimeType:'image/png',via:'supplied-proxy-native-picture-witness',note:diagnosticOnly?
      'Rejected matchback diagnostic; do not treat as a native binding.':'Exact sample comparison; does not modify the edit or verify untested frames.'});
    return {state:diagnosticOnly?'diagnostic_only':'witnessed_native_matchback_ready',image:images.length,...structuredClone(a.desc),diagnosticOnly,...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_native_matchback_witness_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_native_matchback_witness_required',...meta()};
    const bytes=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,bytes.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=bytes.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<bytes.length?next:null,total:bytes.length,sha256:sha(bytes),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_native_matchback_witness_required',...meta()};
  }
  return {globals:{pictureMatchback:{schema,plan,inspect,resolve,render,handoff,wirePage,check}}};
}
