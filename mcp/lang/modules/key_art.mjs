// Still key art from original supplied pixels. Whole-family offset and
// composition proof; no retouch, object detection, upscale or release claims.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';

const tags=['key art','still crop family','hero anchor','portrait','asset handoff','held-out PNG','protected masks','offline'];
export const api=[
  {name:'keyArt.schema',sig:'keyArt.schema()',returns:'{format,brief,workflow,limits}',tags,
    summary:'Offline. Read the native-pixel multi-aspect still crop family contract, alpha mask gates and held-out workflow.',
    example:'return keyArt.schema()'},
  {name:'keyArt.plan',sig:'keyArt.plan(brief)',returns:'{state,choice,tried,failed,coverage,executed:false}',tags,
    summary:'Offline. Find one author-offered composition cell shared by all profile crops using fitting masks, lock offsets, then verify every withheld original.',
    example:'return keyArt.plan(keyArtBrief)'},
  {name:'keyArt.inspect',sig:'keyArt.inspect(original,profile,plate)',returns:'{state,crop,keep,exclude,anchor,issues,executed:false}',tags,
    summary:'Offline. Trace exact admitted alpha mass, forbidden pixels, shared anchor and failures for one original profile/plate.',
    example:'const k=keyArt.plan(keyArtBrief); return keyArt.inspect(k,keyArtBrief.profiles[0].id,keyArtBrief.cover)'},
  {name:'keyArt.render',sig:'keyArt.render(original,profile)',returns:'{state,image,sha256,viewport,crop,executed:false}',tags,
    summary:'Offline. Attach an exact-size unresampled cover PNG only after the whole locked crop family passes all declared masks.',
    example:'const k=keyArt.plan(keyArtBrief); return keyArt.render(k,keyArtBrief.profiles[0].id)'},
  {name:'keyArt.handoff',sig:'keyArt.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal the exact source identities, chosen native crop offsets and output PNG identities of the eligible family.',
    example:'const k=keyArt.plan(keyArtBrief); return keyArt.handoff(k)'},
  {name:'keyArt.wirePage',sig:'keyArt.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without truncation or display number rounding; blocked after refusal.',
    example:'const k=keyArt.plan(keyArtBrief); return keyArt.wirePage(k,{offset:0,length:1200})'},
  {name:'keyArt.check',sig:'keyArt.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Independently re-decode original source and mask bytes, reselect the frozen fitting choice, verify held-out gates, and regenerate exact PNG hashes.',
    example:'const k=keyArt.plan(keyArtBrief); const h=keyArt.handoff(k); return h.artifact?keyArt.check(keyArtBrief,h.artifact):h'}
];
const format='auteur.key-art/1',proof='auteur.key-art-handoff/1';
const limits='Only supplied sRGB8 pixels, declared crop offsets, authored role masks and sampled alternatives. No discovery of content or rights, legal/platform clearance, motion continuity, color correction, reading words/faces, game visibility or human approval.';
const meta=()=>({source:'supplied-sdr-pixels-and-authored-alpha-masks',nativePixels:true,contentInferred:false,
  mediaVerified:null,rightsCleared:null,liveConfirmed:null,humanReview:null,promoted:false,executed:false});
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
const gcd=(a,b)=>b?gcd(b,a%b):a;
const sw=r=>r[2]-r[0],sh=r=>r[3]-r[1];
const rect=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&sw(a)>0&&sh(a)>0;
const apply=(a,x,y)=>[x+a[0],y+a[1],x+a[2],y+a[3]];
const uniq=a=>new Set(a).size===a.length;

function data(x,need){
  let nodes=22000,chars=18*1024*1024;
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
function maskRecord(o,w,h,need){
  const m=fields(o,['rect','alpha8','sha256'],['rect','alpha8','sha256'],need,'plain alpha mask');
  need(rect(m.rect,w,h)&&typeof m.sha256==='string'&&digestRE.test(m.sha256),'each alpha mask needs a tight in-bounds rect and exact SHA-256');
  const ww=sw(m.rect),hh=sh(m.rect),n=ww*hh,raw=m.alpha8;
  need(typeof raw==='string'&&raw.length===4*Math.ceil(n/3)&&/^[A-Za-z0-9+/]+={0,2}$/.test(raw),'raw row-major alpha8 bytes in compact canonical base64 required');
  const pix=Buffer.from(raw,'base64');
  need(pix.length===n&&pix.toString('base64')===raw&&sha(pix)===m.sha256,'alpha mask byte identity differs from declaration');
  const stride=ww+1,sat=new Uint32Array(stride*(hh+1));
  let mass=0,cx=0,cy=0,count=0,core=0;
  let touches=0;
  for(let y=0;y<hh;y++){
    let row=0;
    for(let x=0;x<ww;x++){
      const v=pix[y*ww+x];
      if(v){
        mass+=v;count++;cx+=(m.rect[0]+x+.5)*v;cy+=(m.rect[1]+y+.5)*v;
        if(v>=128)core++;
        if(!x)touches|=1;if(x===ww-1)touches|=2;if(!y)touches|=4;if(y===hh-1)touches|=8;
      }
      row+=v;
      sat[(y+1)*stride+x+1]=sat[y*stride+x+1]+row;
    }
  }
  need(count>0&&touches===15,'alpha mask must be nonempty and tightly bounded, with support touching all four sides');
  return {rect:m.rect,id:m.sha256,mass,centroid:[cx/mass,cy/mass],supportPixels:count,core,
    sum([l,t,r,b]){
      l=Math.max(m.rect[0],l)-m.rect[0];r=Math.min(m.rect[2],r)-m.rect[0];
      t=Math.max(m.rect[1],t)-m.rect[1];b=Math.min(m.rect[3],b)-m.rect[1];
      if(l>=r||t>=b)return 0;
      return sat[b*stride+r]-sat[b*stride+l]-sat[t*stride+r]+sat[t*stride+l];
    }};
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','transfer','title','viewport','roles','profiles','families','plates','cover'],
    ['format','transfer','title','viewport','roles','profiles','families','plates','cover'],need,'key art brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,48}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],48,1280)&&int(q.viewport[1],48,720),'use exact source viewport 48–1280 × 48–720');
  const [w,h]=q.viewport;
  const roles=fields(q.roles,['hero','keep','exclude'],['hero','keep','exclude'],need,'role identities');
  need(ident(roles.hero)&&Array.isArray(roles.keep)&&roles.keep.length>=1&&roles.keep.length<=5&&roles.keep.every(ident)&&roles.keep.includes(roles.hero)&&
    Array.isArray(roles.exclude)&&roles.exclude.length>=1&&roles.exclude.length<=4&&roles.exclude.every(ident)&&uniq([...roles.keep,...roles.exclude]),
    'give distinct named kept and excluded masks and nominate exactly one kept hero');
  const names=[...roles.keep,...roles.exclude];
  need(Array.isArray(q.profiles)&&q.profiles.length>=2&&q.profiles.length<=5,'give two to five named output profiles');
  const profiles=q.profiles.map(a=>{
    const p=fields(a,['id','size','safe','permille'],['id','size','safe'],need,'output profile');
    need(ident(p.id)&&Array.isArray(p.size)&&p.size.length===2&&int(p.size[0],24,w)&&int(p.size[1],24,h),'exact in-source output size in native pixels required');
    const [pw,ph]=p.size,ss=fields(p.safe,roles.keep,roles.keep,need,'kept safe windows');
    const mins=fields(p.permille??{},roles.keep,[],need,'kept alpha minimum percentage');
    for(const k of roles.keep){
      need(rect(ss[k],pw,ph),'profile safe windows are increasing half-open output pixel rectangles');
      need(int(mins[k]??1000,700,1000),'at least 700‰ of each complete kept mask must stay within its explicitly authored safe window');
    }
    return {...p,permille:Object.fromEntries(roles.keep.map(k=>[k,mins[k]??1000]))};
  });
  need(uniq(profiles.map(x=>x.id))&&uniq(profiles.map(p=>{const [w,h]=p.size,g=gcd(w,h);return w/g+'/'+h/g;})),
    'profile names and exact aspect ratios must be distinct');
  const pids=profiles.map(x=>x.id);
  need(Array.isArray(q.families)&&q.families.length>=1&&q.families.length<=4,'give one to four author-ordered crop families');
  let budget=0;
  const families=q.families.map(a=>{
    const f=fields(a,['id','cells','origins'],['id','cells','origins'],need,'crop family');
    need(ident(f.id)&&Array.isArray(f.cells)&&f.cells.length>=1&&f.cells.length<=6,'each family needs a name and one to six offered hero anchor cells');
    for(const x of f.cells){
      need(Array.isArray(x)&&x.length===4&&num(x[0],.02,.98)&&num(x[1],.02,.98)&&num(x[2],.01,.20)&&num(x[3],.01,.20)&&
        num(x[0]-x[2],0,1)&&num(x[0]+x[2],0,1)&&num(x[1]-x[3],0,1)&&num(x[1]+x[3],0,1),
        'hero cells are normalized [u,v,toleranceU,toleranceV], inside the output');
    }
    need(uniq(f.cells.map(c=>c.join('/'))),'do not duplicate author anchor cells');
    const by=fields(f.origins,pids,pids,need,'origin choices');
    for(const p of profiles){
      const o=fields(by[p.id],['bounds','prefer'],['bounds'],need,'origin bounds');
      const [pw,ph]=p.size,v=o.bounds;
      need(Array.isArray(v)&&v.length===4&&v.every((x,i)=>int(x,0,i%2?h-ph:w-pw))&&v[2]>=v[0]&&v[3]>=v[1],
        'give inclusive [minX,minY,maxX,maxY] fixed-size crop origin bounds fitting the unscaled source');
      need(o.prefer===undefined||Array.isArray(o.prefer)&&o.prefer.length===2&&num(o.prefer[0],v[0],v[2])&&num(o.prefer[1],v[1],v[3]),'soft prefer [x,y] must be inside origin bounds');
      budget+=(v[2]-v[0]+1)*(v[3]-v[1]+1)*f.cells.length;
    }
    return f;
  });
  need(uniq(families.map(x=>x.id)),'distinct family names required');
  need(Array.isArray(q.plates)&&q.plates.length>=3&&q.plates.length<=8&&q.plates.length*w*h<=5_500_000,
    'supply 3–8 original frames within 5.5 million total decoded source pixels');
  const plates=[],hashes=new Set(),masksBy=[],byId=new Map();
  let maskPixels=0;
  for(const a of q.plates){
    const row=fields(a,['id','use','png','image','sha256','masks'],['id','use','sha256','masks'],need,'plate');
    need(ident(row.id)&&!byId.has(row.id)&&['fit','withheld'].includes(row.use)&&typeof row.sha256==='string'&&digestRE.test(row.sha256),
      'unique named fit/withheld plate and exact PNG SHA-256 required');
    need((typeof row.png==='string'&&row.image===undefined)||(row.png===undefined&&int(row.image,1,12)),'provide actual png bytes OR one original MCP image index');
    const pic=decodeSdrProofPicture(row,w,h,images,need),decodedSha256=sha(pic.rgb);
    need(pic.sourceSha256===row.sha256,'declared input PNG digest differs for '+row.id);
    need(!hashes.has(decodedSha256),'distinct decoded source pictures required; duplicate content cannot stand in for held-out evidence');
    hashes.add(decodedSha256);
    const supplied=fields(row.masks,names,names,need,'original role masks'),masks={};
    for(const k of names){
      const r=supplied[k]?.rect;
      need(rect(r,w,h),'all original named role masks require a valid source rect');
      maskPixels+=sw(r)*sh(r);
      need(maskPixels<=4_000_000,'combined mask raster budget exceeded');
      masks[k]=maskRecord(supplied[k],w,h,need);
    }
    need(roles.keep.every(k=>masks[k].core>=8),'any protected role needs at least eight ≥50%-alpha pixels');
    const picMeta={id:row.id,use:row.use,sourceSha256:pic.sourceSha256,decodedSha256,
      masks:Object.fromEntries(names.map(k=>[k,{sha256:masks[k].id,rect:masks[k].rect}]))};
    const p={...picMeta,masks,rgb:pic.rgb};
    masksBy.push(picMeta);plates.push(p);byId.set(p.id,p);
  }
  const fit=plates.filter(x=>x.use==='fit'),held=plates.filter(x=>x.use==='withheld'),cover=byId.get(q.cover);
  need(fit.length>=1&&held.length>=2&&cover?.use==='withheld','require original fitting plates, at least two held-out plates, and one held-out cover by id');
  need(budget*fit.length*names.length<=3_200_000,'authored window search budget exceeded; tighten offset ranges');
  const original={format,transfer:q.transfer,title:q.title,viewport:q.viewport,roles,profiles,families,cover:q.cover,plates:masksBy};
  return {w,h,roles,profiles,families,fit,held,cover,byId,original,inputSha256:digest(original)};
}

function measure(b,p,plate,cell,x,y,detail=false){
  const [w,h]=p.size,crop=[x,y,x+w,y+h],{masks}=plate,m=masks[b.roles.hero],u=(m.centroid[0]-x)/w,v=(m.centroid[1]-y)/h;
  const du=(u-cell[0])/cell[2],dv=(v-cell[1])/cell[3],common=Math.abs(du)<=1+1e-12&&Math.abs(dv)<=1+1e-12;
  const failure=(!common&&!detail)?'hero_outside_shared_cell':null;
  if(failure)return failure;
  const issues=[],keep={},exclude={};
  if(!common)issues.push({id:'hero_outside_shared_cell',role:b.roles.hero});
  for(const k of b.roles.keep){
    const m=masks[k],target=apply(p.safe[k],x,y),inside=m.sum(target),inCrop=m.sum(crop),total=m.mass,ok=inside*1000>=total*p.permille[k];
    if(!ok&&!detail)return 'kept_mask_outside_safe';
    if(detail)keep[k]={insideAlpha:inside,inCropAlpha:inCrop,totalAlpha:total,requiredPermille:p.permille[k],actualPermille:Math.floor(1000*inside/total),
      outsideSafeAlpha:total-inside,outsideCropAlpha:total-inCrop,safeInSource:target};
    if(!ok)issues.push({id:'kept_mask_outside_safe',role:k});
  }
  for(const k of b.roles.exclude){
    const inside=masks[k].sum(crop);
    if(inside>0&&!detail)return 'excluded_mask_intersects_crop';
    if(detail)exclude[k]={insideAlpha:inside,totalAlpha:masks[k].mass,zeroRequired:true};
    if(inside>0)issues.push({id:'excluded_mask_intersects_crop',role:k});
  }
  if(!detail)return null;
  return {state:issues.length?'failed':'checked',plate:plate.id,profile:p.id,crop,keep,exclude,anchor:{role:b.roles.hero,normalized:[r5(u),r5(v)],
    requestedCell:cell,within:common},issues,plateSha256:plate.sourceSha256};
}
function choose(b,p,f,cell){
  const o=f.origins[p.id],z=o.bounds,pref=o.prefer??[(z[0]+z[2])/2,(z[1]+z[3])/2],counts={};
  let best=null,score=null,admitted=0;
  for(let y=z[1];y<=z[3];y++)for(let x=z[0];x<=z[2];x++){
    let why=null,coherence=0;
    for(const a of b.fit){
      why=measure(b,p,a,cell,x,y);
      if(why)break;
      const m=a.masks[b.roles.hero],u=(m.centroid[0]-x)/p.size[0],v=(m.centroid[1]-y)/p.size[1];
      coherence+=((u-cell[0])/cell[2])**2+((v-cell[1])/cell[3])**2;
    }
    if(why){counts[why]=(counts[why]??0)+1;continue;}
    admitted++;
    const adjusted=(x-pref[0])**2+(y-pref[1])**2;
    if(!score||coherence<score[0]-1e-12||Math.abs(coherence-score[0])<=1e-12&&adjusted<score[1]-1e-12){
      best=[x,y];score=[coherence,adjusted];
    }
  }
  return {best,admitted,firstBlockCounts:counts};
}
function calculate(b){
  let picked=null;
  const tried=[];
  for(const f of b.families){
    for(const [i,cell] of f.cells.entries()){
      const per=Object.fromEntries(b.profiles.map(p=>[p.id,choose(b,p,f,cell)]));
      tried.push({family:f.id,cell:i,profiles:per});
      if(Object.values(per).every(x=>x.best)){
        picked={family:f.id,cell:i,anchor:cell,origins:Object.fromEntries(Object.entries(per).map(([k,l])=>[k,l.best]))};
        break;
      }
    }
    if(picked)break;
  }
  const receipts=new Map(),failed=[];
  if(picked){
    for(const p of b.profiles){
      const [x,y]=picked.origins[p.id];
      for(const row of [...b.fit,...b.held]){
        const v=measure(b,p,row,picked.anchor,x,y,true);
        receipts.set(p.id+'/'+row.id,v);
        if(v.issues.length)failed.push({profile:p.id,plate:row.id,issues:v.issues});
      }
    }
  }
  const state=!picked?'no_shared_fitting_cell':failed.length?'heldout_family_refused':'native_key_art_ready';
  const summary={state,inputSha256:b.inputSha256,choice:picked,tried,failed,
    coverage:{profiles:b.profiles.length,fitPlates:b.fit.length,heldoutPlates:b.held.length,checkedPairs:receipts.size-failed.length},
    next:state==='no_shared_fitting_cell'?'Review the first unsatisfied profile and offer a different shared layout or authored crop envelope. Do not remove required masks.':
      state==='heldout_family_refused'?'Inspect the exact failed picture/profile. The fitting offsets stay locked; no alternative is substituted. Acquire a new independent brief if needed.':null,limits,...meta()};
  return {b,summary,receipts,assets:new Map(),portable:null};
}
function makeAsset(v,profile){
  if(v.summary.state!=='native_key_art_ready')return null;
  const b=v.b,p=b.profiles.find(p=>p.id===profile),ready=v.assets.get(profile);
  if(!p||ready)return ready??null;
  const r=v.receipts.get(profile+'/'+b.cover.id),[l,t]=r.crop,[w,h]=p.size,rgb=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)b.cover.rgb.copy(rgb,y*w*3,((t+y)*b.w+l)*3,((t+y)*b.w+l+w)*3);
  const bytes=encodeSdrProofRgb(w,h,rgb);
  const a={bytes,summary:{profile,sourceId:b.cover.id,sourceSha256:b.cover.sourceSha256,crop:r.crop,viewport:p.size,sha256:sha(bytes),bytes:bytes.length}};
  v.assets.set(profile,a);return a;
}
function seal(v){
  if(v.summary.state!=='native_key_art_ready')return null;
  if(v.portable)return v.portable;
  const body={format:proof,state:v.summary.state,inputSha256:v.b.inputSha256,title:v.b.original.title,choice:v.summary.choice,coverage:v.summary.coverage,
    original:v.b.original,assets:v.b.profiles.map(p=>makeAsset(v,p.id).summary),audits:[...v.receipts.values()],
    policy:'Unscaled exact source RGB cover crops only. Every fitting and withheld plate satisfies every locked profile. Any single exclusion/guard failure forbids the full asset family.',limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original keyArt.plan receipt from this run');return r.v;
  }
  function schema(){return {format,brief:{required:['format','transfer','title','viewport','roles','profiles','families','plates','cover'],
    transfer:'srgb. Exact opaque 8-bit RGB/RGBA PNG; no rescale or ICC/gamma/profile translation. viewport [w,h] 48–1280 × 48–720.',
    title:'Short ASCII production title.',
    roles:'{hero,keep:[id,...],exclude:[id,...]} with 1–5 kept roles (hero one of these) and 1–4 excluded roles. Exact names used by every profile and every source picture. No inferred identity.',
    profiles:'Two to five {id,size:[w,h],safe:{[everyKeep]:[L,T,R,B]},permille?} at distinct output aspect ratios. Size exact native pixels. Safe rectangles half-open relative to each output. permille optional per keep, 700–1000; default 1000 of *whole* original alpha mass. Every excluded mask must contribute zero nonzero alpha anywhere in every full crop.',
    families:'One to four ranked {id,cells:[[u,v,toleranceU,toleranceV],...],origins:{[everyProfile]:{bounds:[minX,minY,maxX,maxY],prefer?:[x,y]}}}. Cells normalized hero alpha-centroid position across the whole family. Bounds inclusive integer top-left positions of an exact-size native crop, not fit rectangles or rescaling. First all-profile cell on fitting plates wins; tie within a profile by summed center error, preferred origin distance, then row-major order. Bounded exhaustive search.',
    plates:'Three to eight {id,use:"fit"|"withheld",sha256,png OR image,masks:{[everyRole]:{rect:[L,T,R,B],sha256,alpha8}}}. PNG original byte hash and MCP source bytes/index. Each role mask is raw packed alpha8 bytes in canonical base64 (SHA over only those bytes), position via tight half-open source pixel rectangle with support touching all four sides. 1+ fit and 2+ different original withheld plates; duplicate decoded pictures refused.',
    cover:'ID of one supplied withheld plate. Its exact source crops are the render assets if every locked profile passes all original fitting and withheld masks.'},
    workflow:['keyArt.plan','keyArt.inspect','keyArt.render','keyArt.handoff','keyArt.wirePage','keyArt.check'],
    success:'native_key_art_ready; only pixel-addressed author-supplied mask constraints proved.',limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,profile,plate){
    const v=get(o);need(ident(profile)&&v.b.profiles.some(x=>x.id===profile)&&ident(plate)&&v.b.byId.has(plate),'choose an original plate and output profile');
    const row=v.receipts.get(profile+'/'+plate);
    return row?{...structuredClone(row),...meta()}:{state:'blocked',reason:'no_joint_fitting_choice_available',...meta()};
  }
  function render(o,profile){
    const v=get(o);need(ident(profile)&&v.b.profiles.some(x=>x.id===profile),'choose an original output profile');
    const a=makeAsset(v,profile);
    if(!a)return {state:'blocked',reason:'full_family_proof_required',image:null,...meta()};
    const data=a.bytes.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+data.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    images.push({data,mimeType:'image/png',via:'supplied-native-key-art',note:'Exact native cover pixels; no game, content recognition or release approval.'});
    return {state:'native_key_art_ready',image:images.length,...structuredClone(a.summary),...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'full_family_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'full_family_proof_required',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'full_family_proof_required',...meta()};
  }
  return {globals:{keyArt:{schema,plan,inspect,render,handoff,wirePage,check}}};
}
