// Real sRGB texture atlas and explicit mip chain. Texture addressing is local
// to author-provided tiles. This does not install/modify a game or a material.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';

const tags=['texture atlas','mipmaps','UV','gutters','tile seams','linear light','offline'];
export const api=[
  {name:'filteredAtlas.schema',sig:'filteredAtlas.schema()',returns:'{format,brief,workflow,limits}',tags,
    summary:'Offline. Read the actual-raster mip-safe texture atlas contract and native sampler witnesses.',
    example:'return filteredAtlas.schema()'},
  {name:'filteredAtlas.plan',sig:'filteredAtlas.plan(brief)',returns:'{state,layout,coverage,failed,executed:false}',tags,
    summary:'Offline. Pack supplied original texture PNGs, generate independent tile mips and per-level gutters, then test exact atlas bytes against independent sampler witnesses.',
    example:'return filteredAtlas.plan(atlasBrief)'},
  {name:'filteredAtlas.inspect',sig:'filteredAtlas.inspect(original,{tile?,level?}={})',returns:'{state,placement,levels,probes,executed:false}',tags,
    summary:'Offline. Trace exact tile orientation, padded footprints, mip byte audits and any mismatch from automatic mip regeneration.',
    example:'const a=filteredAtlas.plan(atlasBrief); return filteredAtlas.inspect(a,{tile:atlasBrief.tiles[0].id,level:0})'},
  {name:'filteredAtlas.sample',sig:'filteredAtlas.sample(original,{tile,uv,lod})',returns:'{state,tile,uv,lod,rgb,executed:false}',tags,
    summary:'Offline. Read actual generated atlas values using the documented software sampler; not a new independent witness or permission to export.',
    example:'const a=filteredAtlas.plan(atlasBrief); return filteredAtlas.sample(a,{tile:atlasBrief.tiles[0].id,uv:[0,.5],lod:.5})'},
  {name:'filteredAtlas.render',sig:'filteredAtlas.render(original,level)',returns:'{state,image,level,sha256,viewport,executed:false}',tags,
    summary:'Offline. Attach an actual atlas PNG level when the complete promised mip chain passed every independent native probe.',
    example:'const a=filteredAtlas.plan(atlasBrief); return filteredAtlas.render(a,0)'},
  {name:'filteredAtlas.handoff',sig:'filteredAtlas.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal output hashes, editable UV transforms, real sampler evidence and required explicit mip chain.',
    example:'const a=filteredAtlas.plan(atlasBrief); return filteredAtlas.handoff(a)'},
  {name:'filteredAtlas.wirePage',sig:'filteredAtlas.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without truncation or display number rounding; blocked after refusal.',
    example:'const a=filteredAtlas.plan(atlasBrief); return filteredAtlas.wirePage(a,{offset:0,length:1200})'},
  {name:'filteredAtlas.check',sig:'filteredAtlas.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode the original source bytes, rebuild all output PNGs, recheck native witnesses and regenerate the sealed packet.',
    example:'const a=filteredAtlas.plan(atlasBrief); const h=filteredAtlas.handoff(a); return h.artifact?filteredAtlas.check(atlasBrief,h.artifact):h'}
];
const format='auteur.filtered-atlas/1',proof='auteur.filtered-atlas-proof/1';
const limits='Opaque sRGB8 color only. Explicit supplied atlas mip PNGs with regular 2× downsampling, software linear-light bilinear/trilinear inside the declared tile UV domain. No alpha/normal/PBR maps, anisotropic filter support, automatic renderer mip generation, existing UV inference, KTX/DDS interchange, installed engine or visual approval.';
const meta=()=>({source:'supplied-opaque-srgb-texture-pngs',runtimeChecked:null,engineInstalled:null,
  hardwareSamplingVerified:null,humanReview:null,visualConfirmed:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const pow2=x=>Number.isSafeInteger(x)&&x>0&&(x&(x-1))===0;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestRE=/^[a-f0-9]{64}$/;
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const uniq=a=>new Set(a).size===a.length;
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const enc=a=>Math.min(255,Math.max(0,Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055))));
const rgbaDiff=(u,v)=>Math.max(...u.map((c,i)=>Math.abs(c-v[i])));
const markRgb=x=>Array.isArray(x)&&x.length===3&&x.every(n=>int(n,0,255));
const wrap=(p,n)=>((p%n)+n)%n;
const texel=(p,n,mode)=>mode==='repeat'?wrap(p,n):Math.max(0,Math.min(n-1,p));
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;

function data(x,need){
  let nodes=20000,chars=14*1024*1024;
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
  const q=fields(data(raw,need),['format','transfer','title','throughLevel','gutter','filler','tiles','layouts','probes','tolerance8'],
    ['format','transfer','title','throughLevel','gutter','tiles','layouts','probes'],need,'atlas brief');
  need(q.format===format&&q.transfer==='srgb'&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'explicit format, sRGB encoding and a short ASCII title required');
  need(int(q.throughLevel,1,5)&&int(q.gutter,1,4),'need 1–5 downsample levels and a 1–4 texel coarsest gutter');
  const g=2**q.throughLevel,pad=q.gutter*g,filler=q.filler??[12,12,12],tolerance8=q.tolerance8??1,
    byId=new Map(),assets=[],seen=new Set();
  need(markRgb(filler)&&int(tolerance8,0,2),'filler and probe tolerance use explicit sRGB8 code levels');
  need(Array.isArray(q.tiles)&&q.tiles.length>=2&&q.tiles.length<=8,'supply 2–8 actual source PNG tiles');
  let amount=0;
  for(const a of q.tiles){
    const t=fields(a,['id','size','address','quarterTurn','image'],['id','size','address','image'],need,'tile');
    need(ident(t.id)&&!byId.has(t.id)&&Array.isArray(t.size)&&t.size.length===2&&t.size.every(x=>int(x,8,512)&&x%g===0)&&
      ['clamp','repeat'].includes(t.address)&&(t.quarterTurn===undefined||typeof t.quarterTurn==='boolean'),
      'tile size must divide cleanly by 2^throughLevel; give unique id, clamp or repeat and optional quarterTurn');
    const [w,h]=t.size,img=fields(t.image,['png','image','sha256'],['sha256'],need,'original source image');
    amount+=w*h;need(amount<=1_100_000,'combined source pixel budget exceeded');
    need(typeof img.sha256==='string'&&digestRE.test(img.sha256),'source PNG SHA-256 required');
    need((typeof img.png==='string'&&img.image===undefined)||(img.png===undefined&&int(img.image,1,12)),'provide actual png bytes OR one original MCP image index');
    const r=decodeSdrProofPicture(img,w,h,images,need),decodedSha256=sha(r.rgb);
    need(r.sourceSha256===img.sha256,'source PNG digest differs for '+t.id);
    need(!seen.has(decodedSha256),'identical decoded tiles should share one source id, not duplicate atlas tiles');
    seen.add(decodedSha256);
    const a1={id:t.id,size:[w,h],address:t.address,quarterTurn:t.quarterTurn??false,sha256:img.sha256,decodedSha256};
    assets.push(a1);byId.set(t.id,{...a1,rgb:r.rgb});
  }
  need(Array.isArray(q.layouts)&&q.layouts.length>=1&&q.layouts.length<=5,'offer 1–5 ordered atlas layouts');
  const layouts=q.layouts.map(a=>{
    const f=fields(a,['id','size','pins'],['id','size'],need,'offered layout');
    need(ident(f.id)&&Array.isArray(f.size)&&f.size.length===2&&int(f.size[0],32,1024)&&int(f.size[1],32,512)&&f.size.every(pow2),
      'layout native dimensions must be powers of two, width 32–1024 and height 32–512');
    const pins=fields(f.pins??{},[...byId.keys()],[],need,'optional authored pins');
    for(const [id,p] of Object.entries(pins)){
      fields(p,['guardOrigin','turn'],['guardOrigin','turn'],need,'pinned padded origin');
      need(Array.isArray(p.guardOrigin)&&p.guardOrigin.length===2&&p.guardOrigin.every((n,i)=>int(n,0,f.size[i]-1)&&n%g===0)&&
        (p.turn===0||p.turn===90&&byId.get(id).quarterTurn),'pin the padded origin on the common mip grid; a clockwise quarter-turn must be explicitly permitted');
    }
    return {...f,pins};
  });
  need(uniq(layouts.map(x=>x.id)),'layout names must be distinct');
  need(Array.isArray(q.probes)&&q.probes.length>=3*q.tiles.length&&q.probes.length<=44,'at least three independent native sampler probes per tile required');
  const probes=q.probes.map(a=>{
    const p=fields(a,['id','tile','uv','lod','expected'],['id','tile','uv','lod','expected'],need,'independent native probe');
    need(ident(p.id)&&byId.has(p.tile)&&Array.isArray(p.uv)&&p.uv.length===2&&p.uv.every(x=>num(x,0,1))&&num(p.lod,0,q.throughLevel)&&markRgb(p.expected),
      'proof requires exact independent tile coordinates, LOD and expected sRGB8 RGB');
    return p;
  });
  need(uniq(probes.map(p=>p.id))&&uniq(probes.map(p=>[p.tile,...p.uv,p.lod].join('/'))),'do not duplicate authored native sampler marks');
  for(const id of byId.keys()){
    const pp=probes.filter(x=>x.tile===id);
    need(pp.length>=3&&pp.some(x=>x.uv.every(v=>v>0&&v<1))&&pp.some(x=>x.uv.some(v=>v===0||v===1))&&
      pp.some(x=>!Number.isInteger(x.lod))&&pp.some(x=>x.lod===q.throughLevel),
      'each tile needs interior and edge, fractional LOD and coarsest-level independent witnesses');
  }
  const original={format,transfer:q.transfer,title:q.title,throughLevel:q.throughLevel,gutter:q.gutter,filler,
    tiles:assets,layouts,probes,tolerance8};
  return {original,inputSha256:digest(original),g,pad,byId,layouts,probes,tolerance8,throughLevel:q.throughLevel};
}

function size(t,turn,pad){
  const [w,h]=turn===90?[t.size[1],t.size[0]]:t.size;
  return {w:w+2*pad,h:h+2*pad};
}
function pack(b,layout){
  const [W,H]=layout.size,pad=b.pad,fixed=[];
  for(const [id,o] of Object.entries(layout.pins)){
    const [x,y]=o.guardOrigin,{turn}=o,d=size(b.byId.get(id),turn,pad);
    if(x+d.w>W||y+d.h>H)return {state:'pinned_guard_outside_atlas',tile:id};
    const r={id,x,y,turn,...d};
    if(fixed.some(p=>overlap(p,r)))return {state:'pinned_guards_overlap',tile:id};
    fixed.push(r);
  }
  const rest=[...b.byId.values()].filter(v=>!own(layout.pins,v.id)).sort((a,b)=>
    b.size[0]*b.size[1]-a.size[0]*a.size[1]||Math.max(...b.size)-Math.max(...a.size)||order(a,b));
  const A=[...b.byId.values()].reduce((s,t)=>{const z=size(t,0,pad);return s+z.w*z.h;},0);
  if(A>W*H)return {state:'total_padded_area_exceeds_atlas',usedRequiredPixels:A};
  let examined=0;
  const max=22_000;
  function walk(placed,i){
    if(i===rest.length)return placed;
    if(examined>=max)return null;
    const t=rest[i],turns=t.quarterTurn?[0,90]:[0];
    const xs=[...new Set([0,...placed.map(r=>r.x+r.w)])].sort((a,b)=>a-b);
    const ys=[...new Set([0,...placed.map(r=>r.y+r.h)])].sort((a,b)=>a-b);
    for(const y of ys)for(const x of xs)for(const turn of turns){
      if(++examined>max)return null;
      const r={id:t.id,x,y,turn,...size(t,turn,pad)};
      if(r.x+r.w>W||r.y+r.h>H||placed.some(p=>overlap(p,r)))continue;
      const next=walk([...placed,r],i+1);if(next)return next;
    }
    return null;
  }
  const selected=walk(fixed,0);
  if(!selected)return {state:examined>=max?'bounded_layout_search_budget':'no_supported_layout_placement_found',examined};
  return {state:'packed',examined,tiles:selected.sort(order)};
}
function tileInfo(t,r,b,layout){
  const X=r.x+b.pad,Y=r.y+b.pad,w=r.w-2*b.pad,h=r.h-2*b.pad,[W,H]=layout.size;
  const uv=r.turn===90?[[0,-w/W,(X+w)/W],[h/H,0,Y/H]]:[[w/W,0,X/W],[0,h/H,Y/H]];
  return {id:t.id,turn:r.turn,address:t.address,sourceSize:t.size,sourceSha256:t.sha256,guard:[r.x,r.y,r.x+r.w,r.y+r.h],interior:[X,Y,X+w,Y+h],
    uvAffine:uv,topLeftVDown:true};
}
// Compute each logical mipped color directly in linear light from source
// RGBA-free base pixels, quantized exactly once, not from already encoded
// parent mip texels. No color blending takes place between different tiles.
function down(rgb,w,h,scale){
  if(scale===1)return rgb;
  const dw=w/scale,dh=h/scale,factor=1/(scale*scale),out=Buffer.alloc(dw*dh*3);
  for(let y=0;y<dh;y++)for(let x=0;x<dw;x++){
    let a=0,b=0,c=0;
    for(let j=0;j<scale;j++)for(let i=0;i<scale;i++){
      const n=((y*scale+j)*w+x*scale+i)*3;a+=lin[rgb[n]];b+=lin[rgb[n+1]];c+=lin[rgb[n+2]];
    }
    const p=(y*dw+x)*3;out[p]=enc(a*factor);out[p+1]=enc(b*factor);out[p+2]=enc(c*factor);
  }
  return out;
}
function sampleTile(info,local,x,y){
  const t=info.turn===90?[local.h,local.w]:[local.w,local.h];
  x=texel(x,t[0],info.address);y=texel(y,t[1],info.address);
  const a=info.turn===90?y:x,b=info.turn===90?local.h-1-x:y;
  return (b*local.w+a)*3;
}
function chain(b,layout,placements,need){
  const levels=[],byName=new Map(placements.map(t=>[t.id,t]));
  for(let j=0;j<=b.throughLevel;j++){
    const scale=2**j,W=layout.size[0]/scale,H=layout.size[1]/scale,g=b.pad/scale;
    const image=Buffer.alloc(W*H*3).fill(Buffer.from(b.original.filler));
    const local=new Map();
    for(const info of placements){
      const t=b.byId.get(info.id),w=t.size[0]/scale,h=t.size[1]/scale;
      const src=down(t.rgb,t.size[0],t.size[1],scale),z={w,h,src};
      const l=info.guard[0]/scale,q=info.guard[1]/scale,r=info.guard[2]/scale,b0=info.guard[3]/scale;
      for(let y=q;y<b0;y++)for(let x=l;x<r;x++){
        const s=sampleTile(info,z,x-l-g,y-q-g),k=(y*W+x)*3;
        image[k]=src[s];image[k+1]=src[s+1];image[k+2]=src[s+2];
      }
      local.set(info.id,z);
    }
    const png=encodeSdrProofRgb(W,H,image);
    const rgba=decodeSdrProofPicture({png:png.toString('base64')},W,H,[],need).rgb;
    const auto=j===0?rgba:down(levels[0].rgb,layout.size[0],layout.size[1],scale);
    const checks={};let mismatch=0,autoGuardDiff=0,autoInteriorDiff=0,padded=0;
    for(const info of placements){
      const z=local.get(info.id),guard=info.guard.map(x=>x/scale),inside=info.interior.map(x=>x/scale);
      let same=0,untrustedGuard=0,untrustedBody=0;
      for(let y=guard[1];y<guard[3];y++)for(let x=guard[0];x<guard[2];x++){
        const k=(y*W+x)*3,s=sampleTile(info,z,x-guard[0]-g,y-guard[1]-g);
        const exact=rgba[k]===z.src[s]&&rgba[k+1]===z.src[s+1]&&rgba[k+2]===z.src[s+2];
        if(exact)same++;else mismatch++;
        if(auto[k]!==rgba[k]||auto[k+1]!==rgba[k+1]||auto[k+2]!==rgba[k+2]){
          if(x>=inside[0]&&x<inside[2]&&y>=inside[1]&&y<inside[3])untrustedBody++;
          else untrustedGuard++;
        }
      }
      const total=(guard[2]-guard[0])*(guard[3]-guard[1]);padded+=total;
      autoGuardDiff+=untrustedGuard;autoInteriorDiff+=untrustedBody;
      checks[info.id]={guard,interior:inside,checkedTexels:same,total,automaticMipGuardDifferences:untrustedGuard,automaticMipInteriorDifferences:untrustedBody};
    }
    const report={level:j,viewport:[W,H],sha256:sha(png),bytes:png.length,exactTexels:padded-mismatch,paddedTexels:padded,
      mismatchedDecodedTexels:mismatch,automaticMipGuardDifferences:autoGuardDiff,automaticMipInteriorDifferences:autoInteriorDiff,tiles:checks};
    levels.push({W,H,rgb:rgba,png,report});
  }
  return {levels,byName};
}
function bilinear(level,u,v){
  const x=u*level.W-.5,y=v*level.H-.5,l=Math.floor(x),t=Math.floor(y),fx=x-l,fy=y-t;
  const a=(t*level.W+l)*3,b=((t+1)*level.W+l)*3;
  return [0,1,2].map(c=>(lin[level.rgb[a+c]]*(1-fx)+lin[level.rgb[a+c+3]]*fx)*(1-fy)+
    (lin[level.rgb[b+c]]*(1-fx)+lin[level.rgb[b+c+3]]*fx)*fy);
}
function trilinear(v,tile,uv,lod){
  const info=v.byName.get(tile),[[a,b,c],[d,e,f]]=info.uvAffine,u=a*uv[0]+b*uv[1]+c,w=d*uv[0]+e*uv[1]+f;
  const L=Math.floor(lod),H=Math.ceil(lod),s=lod-L,S=bilinear(v.levels[L],u,w),T=bilinear(v.levels[H],u,w);
  return S.map((x,i)=>enc(x*(1-s)+T[i]*s));
}
function calculate(b,need){
  const tried=[];let winner=null,picked=null;
  for(const l of b.layouts){
    const x=pack(b,l),{tiles,...report}=x;
    tried.push({id:l.id,viewport:l.size,...report});
    if(x.state==='packed'){winner=l;picked=tiles;break;}
  }
  if(!winner)return {b,summary:{state:'atlas_layout_refused',inputSha256:b.inputSha256,tried,layout:null,failed:[],next:
    'Offer a larger suitable layout, adjust permitted quarter-turns, or change pinned origins. Do not silently drop requested mips or gutters.',limits,...meta()}};
  const placements=picked.map(x=>tileInfo(b.byId.get(x.id),x,b,winner));
  const v=chain(b,winner,placements,need);
  const probeReports=b.probes.map(p=>{
    const actual=trilinear(v,p.tile,p.uv,p.lod),error8=rgbaDiff(p.expected,actual);
    return {...p,actual,error8,state:error8<=b.tolerance8?'checked':'sampler_witness_refused'};
  });
  const errors=probeReports.filter(r=>r.state!=='checked'),unmatched=v.levels.some(x=>x.report.mismatchedDecodedTexels);
  const summary={state:errors.length||unmatched?'atlas_sampler_refused':'explicit_mip_atlas_ready',inputSha256:b.inputSha256,tried,
    layout:{id:winner.id,viewport:winner.size},coverage:{tiles:placements.length,levels:v.levels.length,probes:probeReports.length,
      checkedProbes:probeReports.length-errors.length},failed:errors.map(p=>({id:p.id,tile:p.tile,error8:p.error8})),
    automaticMipGuardDifferences:v.levels.reduce((n,x)=>n+x.report.automaticMipGuardDifferences,0),
    next:errors.length?'Inspect the exact mismatch. Keep the chosen layout and original source; recover the correct witness or input rather than altering only the failing mip.':null,limits,...meta()};
  return {b,summary,placements,probeReports,...v,portable:null};
}
function seal(v){
  if(v.summary.state!=='explicit_mip_atlas_ready')return null;
  if(v.portable)return v.portable;
  const body={format:proof,state:v.summary.state,inputSha256:v.b.inputSha256,original:v.b.original,layout:v.summary.layout,
    tiles:v.placements,levels:v.levels.map(l=>l.report),probes:v.probeReports,coverage:v.summary.coverage,
    requiredSampling:{maxLod:v.b.throughLevel,origin:'top-left-v-down',uAndV:'Clamp or repeat in individual tile space before applying affine. Sample only 0..1 inclusive after addressing.',
      filter:'software linear-light bilinear between texels and trilinear between linear RGB mip samples; encoded sRGB8 report',
      external:'Load the exact explicit provided mip chain, not auto-generated mips from level zero. This is not KTX/DDS, an installed material or hardware verification.'},limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need),need);}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original filteredAtlas.plan receipt from this run');return r.v;
  }
  function schema(){return {format,brief:{required:['format','transfer','title','throughLevel','gutter','tiles','layouts','probes'],optional:['filler','tolerance8'],
    transfer:'srgb. Source tiles must be original noninterlaced opaque RGB(A)8 PNG with exact byte SHA-256. No premultiplied/encoded normal/material data, ICC/gamma/profile translation, rescale or HDR.',
    title:'Short ASCII production title.',
    throughLevel:'Integer 1–5. Mip zero is original resolution; use all levels 0 through specified maximum. Sizes must divide by 2^maximum exactly.',
    gutter:'Integer 1–4 gutter texel width at the coarsest promised level; it grows by 2^level in source level-zero pixels. Do not sample beyond the promised mip chain.',
    tiles:'2–8 {id,size:[nativeW,nativeH],address:"clamp"|"repeat",quarterTurn?:boolean,image:{png OR image,sha256}}. Size 8–512 and divisible by 2^maximum. Quarter-turn is 90° clockwise in image pixels and only if opted in. Apply UV addressing before the affine. Reuse an existing tile id instead of re-adding identical decoded pixels.',
    layouts:'1–5 ordered {id,size:[w,h],pins?:{[tile]:{guardOrigin:[x,y],turn:0|90}}}. Power-of-two dimensions 32–1024 × 32–512. Pinned *padded* origins use the common mip alignment grid. Allowed turns, boundary and guard overlap checked. Remaining layout uses bounded deterministic edge-placement search, not an exhaustive infeasibility proof.',
    probes:'3+ per tile, ≤44 total: {id,tile,uv:[localU,localV],lod,expected:[r,g,b]}. Texel centers (.5,.5) in pixel-edge coordinates, V down; normalized tile UV 0..1 inclusive. Supply interior and exact edge, at least one fractional LOD and one exact max LOD per tile. Compute expected using separate original renderer/reference before packing, not this result.',
    filler:'Optional [r,g,b] for unoccupied atlas pixels. Default [12,12,12], inaccessible safely inside promised tile footprints.',
    tolerance8:'Bounded final encoded RGB channel error 0–2, default 1. All checked actual output mip texels must match expected independently of this sampler tolerance.'},
    workflow:['filteredAtlas.plan','filteredAtlas.inspect','filteredAtlas.sample','filteredAtlas.render','filteredAtlas.handoff','filteredAtlas.wirePage','filteredAtlas.check'],
    success:'explicit_mip_atlas_ready; exact emitted bytes and the authored software sampling contract only.',limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,raw={}){
    const v=get(o),{tile,level}=fields(data(raw,need),['tile','level'],[],need,'inspection selection');
    need((tile===undefined||v.b.byId.has(tile))&&(level===undefined||int(level,0,v.b.throughLevel)),'choose an original tile and valid level');
    if(!v.levels)return {state:v.summary.state,tried:structuredClone(v.summary.tried),...meta()};
    const levels=(level===undefined?v.levels:[v.levels[level]]).map(x=>{
      const r=structuredClone(x.report);
      if(tile!==undefined)r.tiles={[tile]:r.tiles[tile]};
      return r;
    });
    return {state:v.summary.state,placement:structuredClone(tile===undefined?v.placements:v.byName.get(tile)),
      levels,probes:structuredClone(v.probeReports.filter(q=>tile===undefined||q.tile===tile)),...meta()};
  }
  function sample(o,raw){
    const v=get(o),q=fields(data(raw,need),['tile','uv','lod'],['tile','uv','lod'],need,'actual sampler query');
    need(v.b.byId.has(q.tile)&&Array.isArray(q.uv)&&q.uv.length===2&&q.uv.every(x=>num(x,0,1))&&num(q.lod,0,v.b.throughLevel),
      'sample original tile, in-domain UV, valid native LOD');
    if(!v.levels)return {state:'blocked',reason:'no_layout',...meta()};
    return {state:'actual_atlas_sample',...q,rgb:trilinear(v,q.tile,q.uv,q.lod),independentWitness:false,...meta()};
  }
  function render(o,level){
    const v=get(o);need(int(level,0,v.b.throughLevel),'choose an original level 0 through maximum');
    if(v.summary.state!=='explicit_mip_atlas_ready')return {state:'blocked',reason:'complete_mip_sampler_proof_required',image:null,...meta()};
    const a=v.levels[level],png=a.png.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    images.push({data:png,mimeType:'image/png',via:'supplied-filtered-atlas',note:'Explicit atlas mip only. Do not substitute regenerated mipmaps; no material/engine approval.'});
    return {state:'explicit_mip_atlas_ready',image:images.length,level,viewport:a.report.viewport,sha256:a.report.sha256,bytes:a.report.bytes,...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_mip_sampler_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_mip_sampler_proof_required',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_mip_sampler_proof_required',...meta()};
  }
  return {globals:{filteredAtlas:{schema,plan,inspect,sample,render,handoff,wirePage,check}}};
}
