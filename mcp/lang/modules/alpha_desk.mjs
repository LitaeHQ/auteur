// Proof and normalize interpretation of already-supplied RGBA8 alpha values.
// Does not estimate alpha, recover hidden pixels or operate a compositor.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb,decodeSdrProofRgba,encodeSdrProofRgba} from './caption_desk.mjs';

const tags=['alpha interchange','straight alpha','premultiplication','RGBA','matched composites','withheld plate','offline'];
export const api=[
  {name:'alphaDesk.schema',sig:'alphaDesk.schema()',returns:'{format,brief,workflow,limits}',tags,
    summary:'Offline. Read the actual-RGBA alpha storage proof, fitting and withheld plate contract and straight export boundary.',
    example:'return alphaDesk.schema()'},
  {name:'alphaDesk.plan',sig:'alphaDesk.plan(brief)',returns:'{state,locked,reasons,coverage,executed:false}',tags,
    summary:'Offline. Resolve a sole demonstrated alpha interpretation against supplied fitting composites, then verify actual rounded straight RGBA against separately supplied backdrops and layers.',
    example:'return alphaDesk.plan(alphaBrief)'},
  {name:'alphaDesk.inspect',sig:'alphaDesk.inspect(original,pair)',returns:'{state,quality,comparisons,issues,executed:false}',tags,
    summary:'Offline. Trace exact input identities, backdrop/control adequacy and per-pair composited error; see locked-mode failures independently of fitting.',
    example:'const a=alphaDesk.plan(alphaBrief); return alphaDesk.inspect(a,alphaBrief.pairs[0].id)'},
  {name:'alphaDesk.render',sig:'alphaDesk.render(original,{kind:"layer"|"preview",id})',returns:'{state,image,sha256,viewport,executed:false}',tags,
    summary:'Offline. Attach a straight RGBA interchange PNG or exact linear-light opaque preview only if the full original alpha convention is proved.',
    example:'const a=alphaDesk.plan(alphaBrief); return alphaDesk.render(a,{kind:"layer",id:alphaBrief.layers[0].id})'},
  {name:'alphaDesk.handoff',sig:'alphaDesk.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal supplied bytes, confirmed interpretation, guarded quantized straight exports and independent matter comparisons.',
    example:'const a=alphaDesk.plan(alphaBrief); return alphaDesk.handoff(a)'},
  {name:'alphaDesk.wirePage',sig:'alphaDesk.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without truncation or display number rounding; blocked after refusal.',
    example:'const a=alphaDesk.plan(alphaBrief); return alphaDesk.wirePage(a,{offset:0,length:1200})'},
  {name:'alphaDesk.check',sig:'alphaDesk.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode original source and backdrop pairs, reselect interpretation from fitting pixels only, and independently regenerate exact output byte hashes.',
    example:'const a=alphaDesk.plan(alphaBrief); const h=alphaDesk.handoff(a); return h.artifact?alphaDesk.check(alphaBrief,h.artifact):h'}
];
const format='auteur.alpha-interchange/1',proof='auteur.alpha-interchange-proof/1';
const modes=['straight-srgb','linear-associated-srgb','code-associated-srgb'];
const limits='Authored same-pixel aligned supplied RGBA8 and opaque sRGB8 plates, uniform storage convention hypothesis, actual linear-light alpha-over references. No alpha extraction, RGB under zero recovery, camera registration, generalized compositing/LUT, actual NLE import, HDR, in-game state or visual approval.';
const meta=()=>({source:'supplied-rgba-and-independent-srgb-composite-plates',alphaInferred:false,
  mediaVerified:null,liveConfirmed:null,realEditorChecked:null,humanReview:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestRE=/^[a-f0-9]{64}$/;
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const r5=v=>Number(v.toFixed(5));
const rgbDiff=(u,v,i)=>Math.max(Math.abs(u[i]-v[i]),Math.abs(u[i+1]-v[i+1]),Math.abs(u[i+2]-v[i+2]));
const area=r=>(r[2]-r[0])*(r[3]-r[1]);
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3]&&area(a)>=36;
const intersects=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const enc=a=>Math.min(255,Math.max(0,Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055))));
const linearLimit=Array.from({length:256},(_,i)=>enc(i/255));

function data(x,need){
  let nodes=20000,chars=18*1024*1024;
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
function picture(o,w,h,images,need,alpha=false){
  const q=fields(o,['png','image','sha256'],['sha256'],need,'source image');
  need(typeof q.sha256==='string'&&digestRE.test(q.sha256),'supply actual original PNG byte SHA-256');
  need((typeof q.png==='string'&&q.image===undefined)||(q.png===undefined&&int(q.image,1,12)),'provide actual png bytes OR an original MCP image index');
  const z=(alpha?decodeSdrProofRgba:decodeSdrProofPicture)(q,w,h,images,need),rgb=alpha?z.rgba:z.rgb;
  need(z.sourceSha256===q.sha256,'source PNG digest differs from its declared identity');
  return {rgb,meta:{sourceSha256:q.sha256,decodedSha256:sha(rgb)}};
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','transfer','title','viewport','hypotheses','layers','pairs','controls','limits'],
    ['format','transfer','title','viewport','hypotheses','layers','pairs','controls'],need,'alpha brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],32,640)&&int(q.viewport[1],32,480),'exact viewport 32–640 × 32–480 required');
  const [w,h]=q.viewport;
  need(Array.isArray(q.hypotheses)&&q.hypotheses.length>=2&&q.hypotheses.length<=3&&q.hypotheses.every(x=>modes.includes(x))&&new Set(q.hypotheses).size===q.hypotheses.length,
    'declare two or three distinct offered storage interpretations');
  const policy={tol8:4,controlTol8:1,texture8:10,novelty8:35,novelPermille:400,margin8:3,minPartial:48,minDecisive:30,
    ...fields(q.limits??{},['tol8','controlTol8','texture8','novelty8','novelPermille','margin8','minPartial','minDecisive'],[],need,'evidence limits')};
  need(int(policy.tol8,1,6)&&int(policy.controlTol8,0,3)&&int(policy.texture8,6,40)&&int(policy.novelty8,24,100)&&
    int(policy.novelPermille,300,1000)&&int(policy.margin8,2,12)&&int(policy.minPartial,24,1200)&&int(policy.minDecisive,16,600),'invalid or too loose proof limits');
  need(Array.isArray(q.controls)&&q.controls.length>=1&&q.controls.length<=4&&q.controls.every(r=>rect(r,w,h))&&
    q.controls.every((r,i)=>q.controls.slice(i+1).every(s=>!intersects(r,s)))&&q.controls.reduce((n,r)=>n+area(r),0)<=12000,
    'control rectangles must be nonoverlapping textured seam guards, half-open, within 12,000 pixels total');
  need(Array.isArray(q.layers)&&q.layers.length>=2&&q.layers.length<=5&&Array.isArray(q.pairs)&&q.pairs.length>=4&&q.pairs.length<=10&&
    (q.layers.length+2*q.pairs.length)*w*h<=4_000_000,'supply 2–5 original layers, 4–10 reference pairs, at most 4 million total decoded image pixels');
  const layers=new Map(),lmeta=[],pmeta=[],rgbaSeen=new Set();
  for(const a of q.layers){
    const row=fields(a,['id','role','image'],['id','role','image'],need,'layer');
    need(ident(row.id)&&!layers.has(row.id)&&['fit','withheld'].includes(row.role),'unique named fitting or withheld RGBA layer required');
    const z=picture(row.image,w,h,images,need,true);
    need(!rgbaSeen.has(z.meta.decodedSha256),'a duplicate original layer cannot stand in for held-out RGBA evidence');
    rgbaSeen.add(z.meta.decodedSha256);
    let partial=0,zeros=0,hidden=0,opaque=0,controlViolations=0;
    for(let i=0;i<z.rgb.length;i+=4){
      const a=z.rgb[i+3];
      if(a===0){zeros++;if(z.rgb[i]||z.rgb[i+1]||z.rgb[i+2])hidden++;}
      if(a===255)opaque++;
      if(a>=8&&a<=247)partial++;
    }
    for(const [l,t,r,d] of q.controls)for(let y=t;y<d;y++)for(let x=l;x<r;x++)if(z.rgb[((y*w+x)*4)+3]!==0)controlViolations++;
    const desc={id:row.id,role:row.role,...z.meta,layerAlphaSha256:sha(alphaBytes(z.rgb))};
    const layer={...desc,rgba:z.rgb,stats:{partial,zeros,hidden,opaque,controlViolations}};
    lmeta.push(desc);layers.set(row.id,layer);
  }
  const pairs=new Map(),bgSeen=new Set(),obsSeen=new Set();
  for(const a of q.pairs){
    const row=fields(a,['id','role','layer','background','observed'],['id','role','layer','background','observed'],need,'reference pair');
    const layer=layers.get(row.layer);
    need(ident(row.id)&&!pairs.has(row.id)&&['fit','withheld'].includes(row.role)&&layer&&
      (row.role!=='fit'||layer.role==='fit'),'fit may not use a withheld layer; all pairs require original layer');
    const a0=picture(row.background,w,h,images,need),a1=picture(row.observed,w,h,images,need);
    need(!bgSeen.has(a0.meta.decodedSha256)&&!obsSeen.has(a1.meta.decodedSha256),'duplicate decoded backdrop or composite cannot replace separate evidence');
    bgSeen.add(a0.meta.decodedSha256);obsSeen.add(a1.meta.decodedSha256);
    const desc={id:row.id,role:row.role,layer:layer.id,background:a0.meta,observed:a1.meta};
    pmeta.push(desc);pairs.set(row.id,{...desc,bg:a0.rgb,obs:a1.rgb,L:layer});
  }
  const fit=[...pairs.values()].filter(x=>x.role==='fit'),held=[...pairs.values()].filter(x=>x.role==='withheld');
  need(fit.length>=2&&held.length>=2&&[...layers.values()].some(x=>x.role==='withheld')&&[...layers.values()].every(l=>
    l.role==='fit'?fit.filter(p=>p.layer===l.id).length>=2:held.some(p=>p.layer===l.id)),
    'each fitting layer needs at least two fit backdrops; each withheld layer needs separate composite evidence, at least two withheld pairs and a distinct withheld RGBA source overall');
  const original={format,transfer:q.transfer,title:q.title,viewport:q.viewport,hypotheses:q.hypotheses,layers:lmeta,pairs:pmeta,controls:q.controls,policy};
  return {original,inputSha256:digest(original),w,h,policy,layers,pairs,fit,held};
}
function alphaBytes(p){
  const a=Buffer.alloc(p.length/4);
  for(let i=0;i<a.length;i++)a[i]=p[i*4+3];
  return a;
}
function normalize(l,mode,w){
  const rgba=Buffer.from(l.rgba);let illegal=0,first=null,reencoded=0,zeroed=0;
  for(let k=0;k<rgba.length;k+=4){
    const a=rgba[k+3],limit=mode==='linear-associated-srgb'?linearLimit[a]:mode==='code-associated-srgb'?a:255;
    let diff=false;
    for(let c=0;c<3;c++){
      const n=rgba[k+c];
      if(a>0&&n>limit){
        illegal++;
        if(!first){const px=k/4;first={pixel:[px%w,Math.floor(px/w)],channel:c,stored8:n,legalMax8:limit,alpha8:a};}
      }
      let v=n;
      if(a===0)v=0;
      else if(a!==255&&mode==='linear-associated-srgb')v=enc(Math.min(1,lin[n]*255/a));
      else if(a!==255&&mode==='code-associated-srgb')v=Math.min(255,Math.round(n*255/a));
      rgba[k+c]=v;
      if(v!==n)diff=true;
    }
    if(diff){if(a===0)zeroed++;else reencoded++;}
  }
  return {rgba,illegal,first,reencoded,zeroed};
}
function quality(b,p){
  const {w,h,policy:cfg}=b;
  const {L}=p,base=b.fit[0].bg,stats=L.stats,issues=[],guards=[];
  if(stats.partial<cfg.minPartial)issues.push({id:'insufficient_fractional_alpha',pixels:stats.partial});
  if(stats.controlViolations)issues.push({id:'control_region_has_nonzero_alpha',pixels:stats.controlViolations});
  for(const r of b.original.controls){
    const [l,t,d,y1]=r,min=[255,255,255],max=[0,0,0];let staticWorst=0,localWorst=0;
    for(let y=t;y<y1;y++)for(let x=l;x<d;x++){
      const k=(y*w+x)*3;
      staticWorst=Math.max(staticWorst,rgbDiff(base,p.bg,k));
      localWorst=Math.max(localWorst,rgbDiff(p.bg,p.obs,k));
      for(let j=0;j<3;j++){min[j]=Math.min(min[j],base[k+j]);max[j]=Math.max(max[j],base[k+j]);}
    }
    const texture=Math.max(...max.map((v,i)=>v-min[i]));
    guards.push({rect:r,texture8:texture,staticWorst8:staticWorst,localWorst8:localWorst});
    if(texture<cfg.texture8)issues.push({id:'flat_control_cannot_witness_alignment',rect:r});
    if(staticWorst>cfg.controlTol8||localWorst>cfg.controlTol8)issues.push({id:'untouched_control_drift',rect:r});
  }
  const opponents=p.role==='fit'?b.fit.filter(x=>x.layer===p.layer&&x.id!==p.id):b.fit;
  const novelty=opponents.map(o=>{
    let novel=0;
    for(let i=0;i<w*h;i++){
      const a=L.rgba[i*4+3];
      if(a>=8&&a<=247&&rgbDiff(o.bg,p.bg,i*3)>=cfg.novelty8)novel++;
    }
    return {against:o.id,novelPixels:novel,partialPixels:stats.partial,meets:stats.partial>0&&novel*1000>=stats.partial*cfg.novelPermille};
  });
  if(!novelty.length||novelty.some(v=>!v.meets))issues.push({id:'same_or_insufficiently_different_backdrop_at_fractional_edges'});
  return {state:issues.length?'failed':'checked',issues,controls:guards,novelty,alphaStats:stats};
}
function composite(p,rgba,b,referenceOnly=false){
  const n=b.w*b.h,chosen=Buffer.alloc(n*3);
  const errors=new Uint8Array(n),stats={pixels:n,outsideTolerance:0,worst8:0,meanWorst8:0,first:null,partialOutside:0,opaqueOutside:0,transparentOutside:0};
  let sum=0;
  for(let i=0;i<n;i++){
    const a=rgba[4*i+3],f=a/255,k=3*i;
    for(let c=0;c<3;c++)chosen[k+c]=a===0?p.bg[k+c]:a===255?rgba[4*i+c]:enc(f*lin[rgba[4*i+c]]+(1-f)*lin[p.bg[k+c]]);
    if(referenceOnly)continue;
    const d=rgbDiff(chosen,p.obs,k);
    errors[i]=d;sum+=d;stats.worst8=Math.max(stats.worst8,d);
    if(d>b.policy.tol8){
      stats.outsideTolerance++;
      if(!a)stats.transparentOutside++;else if(a===255)stats.opaqueOutside++;else stats.partialOutside++;
      if(!stats.first)stats.first={pixel:[i%b.w,Math.floor(i/b.w)],worst8:d,alpha8:a,
        expected:[p.obs[k],p.obs[k+1],p.obs[k+2]],actual:[chosen[k],chosen[k+1],chosen[k+2]]};
    }
  }
  stats.meanWorst8=r5(sum/n);
  return {rgb:chosen,errors,stats};
}
function calculate(b){
  const byMode=new Map(),qualityBy=new Map(),rows=new Map();
  for(const p of b.pairs.values()){
    const q=quality(b,p);
    qualityBy.set(p.id,q);
    rows.set(p.id,{id:p.id,phase:p.role,layer:p.layer,background:p.background,observed:p.observed,quality:q,compares:{},issues:[...q.issues]});
  }
  const reasons=[];
  const normalized=(mode,l)=>{
    const d=byMode.get(mode);
    if(!d.layers.has(l.id))d.layers.set(l.id,normalize(l,mode,b.w));
    return d.layers.get(l.id);
  };
  const measure=(mode,p)=>{
    const l=normalized(mode,p.L);
    if(l.illegal){rows.get(p.id).compares[mode]={state:'inadmissible_storage_values',illegalChannels:l.illegal,first:l.first};return null;}
    const v=composite(p,l.rgba,b);
    rows.get(p.id).compares[mode]={state:v.stats.outsideTolerance?'pixels_disagree':'rounded_alpha_over_matches',...v.stats};
    return v.errors;
  };
  for(const mode of b.original.hypotheses){
    const d={layers:new Map(),fitErrors:new Map(),legalFit:true,pixelFit:true};
    byMode.set(mode,d);
    for(const p of b.fit){
      const e=measure(mode,p);
      d.fitErrors.set(p.id,e);
      if(!e)d.legalFit=false;
      if(rows.get(p.id).compares[mode].state!=='rounded_alpha_over_matches')d.pixelFit=false;
    }
  }
  const offered=b.original.hypotheses;
  const fitReports=offered.map(mode=>{
    const d=byMode.get(mode);return {mode,legalFit:d.legalFit,pixelFit:d.pixelFit};
  });
  const eligible=fitReports.filter(d=>d.legalFit&&d.pixelFit),differentials=[];
  let locked=null,proposed=null;
  if(b.fit.some(x=>qualityBy.get(x.id).issues.length))reasons.push({id:'fitting_evidence_quality_failed'});
  else if(eligible.length!==1)reasons.push({id:eligible.length?'storage_interpretation_ambiguous':'no_interpretation_matches_fit'});
  else{
    proposed=eligible[0].mode;
    for(const other of offered.filter(m=>m!==proposed)){
      const d=byMode.get(other);
      if(!d.legalFit){differentials.push({other,why:'out_of_range_storage_on_fitting_layer'});continue;}
      let decisive=0;const pairs=[];
      for(const p of b.fit){
        const err=d.fitErrors.get(p.id);
        let count=0;
        for(let i=0;i<err.length;i++){
          const a=p.L.rgba[4*i+3];
          if(a>=8&&a<=247&&err[i]>=b.policy.tol8+b.policy.margin8)count++;
        }
        decisive+=count;pairs.push({pair:p.id,pixels:count});
      }
      const passes=decisive>=b.policy.minDecisive;
      differentials.push({other,why:passes?'distinguished_on_fractional_pixels':'not_sufficiently_distinguished',decisive,pairs});
      if(!passes)reasons.push({id:'not_enough_directional_fitting_evidence',other,decisive});
    }
    if(!reasons.length)locked=proposed;
  }
  for(const p of b.held){
    const row=rows.get(p.id);
    if(!locked){row.state='not_evaluated_without_locked_interpretation';continue;}
    measure(locked,p);
    const r=row.compares[locked];
    if(r.state!=='rounded_alpha_over_matches')row.issues.push({id:r.state,first:r.first});
  }
  for(const p of b.pairs.values()){
    const row=rows.get(p.id);
    if(p.role==='fit'&&locked&&row.compares[locked].state!=='rounded_alpha_over_matches')
      row.issues.push({id:row.compares[locked].state,first:row.compares[locked].first});
    row.state=row.state??(row.issues.length?'failed':locked?'checked':'comparison_only_without_locked_interpretation');
    if(row.issues.length)reasons.push({id:'reference_pair_refused',pair:p.id,issues:row.issues});
  }
  const state=!locked?'fit_interpretation_refused':reasons.length?'withheld_alpha_proof_refused':'straight_rgba_proof_ready';
  const summary={state,inputSha256:b.inputSha256,locked,proposed,fitReports,differentials,reasons,
    coverage:{layerCount:b.layers.size,fitPairs:b.fit.length,heldoutPairs:b.held.length,
      checkedPairs:[...rows.values()].filter(x=>x.state==='checked').length},
    next:state==='fit_interpretation_refused'?'Obtain more independent backdrop contrast, a textured no-change control or the original exporter convention. Do not select by label order.':
      state==='withheld_alpha_proof_refused'?'Inspect the exact failed pair and pixel. Preserve the chosen convention; reacquire or correct the affected source export instead of switching on withheld evidence.':null,limits,...meta()};
  return {b,summary,rows,normalized,assets:new Map(),portable:null};
}
function makeAsset(v,kind,id){
  if(v.summary.state!=='straight_rgba_proof_ready')return null;
  const b=v.b,key=kind+'/'+id,cache=v.assets.get(key);
  if(cache)return cache;
  const p=kind==='preview'?b.pairs.get(id):null,l=p?p.L:b.layers.get(id),m=v.normalized(v.summary.locked,l),viewport=[b.w,b.h];
  const bytes=p?encodeSdrProofRgb(b.w,b.h,composite(p,m.rgba,b,true).rgb):encodeSdrProofRgba(b.w,b.h,m.rgba);
  const context=p?{backgroundSha256:p.background.sourceSha256,observedSha256:p.observed.sourceSha256}:
    {alphaSha256:sha(alphaBytes(m.rgba)),alphaUnchanged:true,reencodedRgbPixels:m.reencoded,zeroAlphaHiddenRgbCleared:m.zeroed,
      transfer:'srgb',alphaStorage:'straight'};
  const a={bytes,summary:{kind,id,layer:l.id,inputLayerSha256:l.sourceSha256,viewport,sha256:sha(bytes),bytes:bytes.length,...context}};
  v.assets.set(key,a);return a;
}
function seal(v){
  if(v.summary.state!=='straight_rgba_proof_ready')return null;
  if(v.portable)return v.portable;
  const b=v.b,body={format:proof,state:v.summary.state,inputSha256:b.inputSha256,original:b.original,locked:v.summary.locked,
    hypotheses:v.summary.fitReports,distinguished:v.summary.differentials,coverage:v.summary.coverage,
    expectedLayerTransport:'PNG RGBA8 straight sRGB, unchanged alpha codes; hidden RGB at alpha zero standardized to zero.',
    expectedPreviewTransport:'PNG RGB8 sRGB8; straight RGB converted to linear light, alpha over the exact supplied background, then requantized.',
    assets:[...b.layers.keys()].map(k=>makeAsset(v,'layer',k).summary),
    previews:[...b.pairs.keys()].map(k=>makeAsset(v,'preview',k).summary),
    reviews:[...v.rows.values()],limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original alphaDesk.plan receipt from this run');return r.v;
  }
  function schema(){return {format,brief:{required:['format','transfer','title','viewport','hypotheses','layers','pairs','controls'],optional:['limits'],
    transfer:'srgb, exact original 8-bit noninterlaced PNG bytes; no ICC profiles, gAMA override, APNG or rescale. viewport [w,h] 32–640 × 32–480. Exact same native dimensions in all pictures.',
    title:'Short ASCII production title.',
    hypotheses:'Offer two or three of straight-srgb (unassociated sRGB codes), linear-associated-srgb (multiply linear sRGB by coverage then encode), code-associated-srgb (multiply encoded sRGB bytes by coverage then store). No priority fallback. Actual photographed or rendered **observed** reference composites must use standard linear-light alpha-over to support inference.',
    image:'{sha256,png OR image}; SHA-256 of exact input PNG bytes. Base64 of PNG or original same-MCP attachment index. Layer is genuine RGBA. Background/observed are opaque RGB(A).',
    layers:'2–5 {id,role:"fit"|"withheld",image:{...}}; 1+ each. A distinct actual withheld RGBA layer is mandatory, not a relabel/re-encode of the same pixels. Alpha stored by input is not fitted.',
    pairs:'4–10 {id,role:"fit"|"withheld",layer:id,background:{...},observed:{...}}. At least two original fit pairs per fit layer and at least two total withheld; each withheld layer needs its own withheld pair. One pair contains exact aligned opaque backdrop and independently supplied opaque observed composite. Fit and withheld backdrops must actually differ under fractional alpha; all controls stay fixed. Input identities are declarations, not authenticated capture.',
    controls:'1–4 disjoint textured unchanged half-open image rects [L,T,R,B], ≥36 pixels each. Controls must carry zero source alpha in every layer; compare same static backdrop detail across all pairs.',
    limits:'{tol8:4,controlTol8:1,texture8:10,novelty8:35,novelPermille:400,margin8:3,minPartial:48,minDecisive:30}; bounded. All pixel tolerances are encoded SDR RGB code levels. Foreground alpha8 8–247 is used for evidence of novelty/disambiguation; all alpha values are checked during complete quantized replay.'},
    workflow:['alphaDesk.plan','alphaDesk.inspect','alphaDesk.render','alphaDesk.handoff','alphaDesk.wirePage','alphaDesk.check'],
    success:'straight_rgba_proof_ready; bytes and original reference composites only, no optical or editor approval.',limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,id){
    const v=get(o);need(ident(id)&&v.b.pairs.has(id),'choose an original source/reference pair');
    return {...structuredClone(v.rows.get(id)),...meta()};
  }
  function render(o,raw){
    const v=get(o),{kind,id}=fields(data(raw,need),['kind','id'],['kind','id'],need,'asset');
    need(ident(id)&&((kind==='layer'&&v.b.layers.has(id))||(kind==='preview'&&v.b.pairs.has(id))),'choose an original layer or preview pair');
    const a=makeAsset(v,kind,id);
    if(!a)return {state:'blocked',reason:'complete_locked_alpha_proof_required',image:null,...meta()};
    const png=a.bytes.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    images.push({data:png,mimeType:'image/png',via:'supplied-alpha-interchange',note:kind==='layer'?
      'Straight alpha sRGB8 export; original alpha unchanged; no game/editor verification.':
      'Quantized straight alpha preview on exact supplied backdrop; no game/editor verification.'});
    return {state:'straight_rgba_proof_ready',image:images.length,...structuredClone(a.summary),...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_locked_alpha_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_locked_alpha_proof_required',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_locked_alpha_proof_required',...meta()};
  }
  return {globals:{alphaDesk:{schema,plan,inspect,render,handoff,wirePage,check}}};
}
