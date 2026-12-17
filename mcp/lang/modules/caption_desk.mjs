// Proof a supplied caption raster over actual SDR pixels, not browser fonts,
// legibility to a human, timeline synchronization, or live capture.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {decodeStill,decodeTransparentStill} from './capture.mjs';

const tags=['caption','subtitle','pixel contrast','protected screen area','withheld frames','SDR compositing','offline'];
export const api=[
  {name:'captionDesk.schema',sig:'captionDesk.schema()',returns:'{format,brief,workflow,limits,executed:false}',tags,
    summary:'Offline. Read the bounded actual-SDR caption proof contract, locked fit/withheld policy, and model/display limits.',example:'return captionDesk.schema()'},
  {name:'captionDesk.plan',sig:'captionDesk.plan(brief)',returns:'{state,chosen,candidates,withheld,next,executed:false}',tags,
    summary:'Offline. Use the real SubtitleLayout, actual supplied SDR frames and matching supplied glyph coverage. Choose one offered layout/style on fitting frames only, then evaluate it on withheld images and an uncaptioned control. See docs/caption-desk.md.',
    example:'return captionDesk.plan(captionProofBrief)'},
  {name:'captionDesk.inspect',sig:'captionDesk.inspect(original,frame,{variant?}={})',returns:'{state,metrics,storage,executed:false}',tags,
    summary:'Offline. Read exact local contrast, source bytes, available/protected ink and within-frame proof for a nominated sample. Variant is baseline or selected; no other choice can peek at a held-out frame.',
    example:'return captionDesk.inspect(desk,holdoutFrame,{variant:"selected"})'},
  {name:'captionDesk.render',sig:'captionDesk.render(original,frame,{variant?}={})',returns:'{state,image,sha256,bytes,metrics,executed:false}',tags,
    summary:'Offline. Attach real deterministic SDR composite bytes for the baseline or the single selected style, including failed diagnostic composites. No source pixels outside the exact composite rectangle are rewritten.',
    example:'return captionDesk.render(desk,holdoutFrame,{variant:"selected"})'},
  {name:'captionDesk.handoff',sig:'captionDesk.handoff(original)',returns:'{state,reason?,artifact?,executed:false}',tags,
    summary:'Offline. Return exact covered-ink proof, source and rendered hashes, offered style and native WebVTT timing only after fit, withheld and blank-control checks all admit. Does not verify a player or human reading.',
    example:'return captionDesk.handoff(desk)'},
  {name:'captionDesk.wirePage',sig:'captionDesk.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact proof JSON including exported VTT bytes without rounding or copying a truncated result.',
    example:'return captionDesk.wirePage(desk,{offset:0,length:1200})'},
  {name:'captionDesk.check',sig:'captionDesk.check(brief,artifact)',returns:'{state,reason?,sha256?,executed:false}',tags,
    summary:'Offline. Replay the original caption fit and locked withheld checks against supplied bytes; changed masks, pictures or scope cannot match a sealed packet.',
    example:'const p=captionDesk.plan(captionProofBrief); const h=captionDesk.handoff(p); return h.artifact?captionDesk.check(captionProofBrief,h.artifact):h'}
];
const format='auteur.caption-desk/1',packet='auteur.caption-proof/1';
const limits='Finite authored SDR pixel samples and a declared glyph mask only. No font/text identity, OCR, browser/WebVTT rendering, continuous coverage, real sync, human readability, compliance, final media or game state proven.';
const meta=()=>({source:'supplied-sdr-raster-and-authored-caption-mask',executed:false,visualConfirmed:null,mediaVerified:null,
  played:null,humanReview:null,liveConfirmed:null,promoted:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,30}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const own=(o,k)=>Object.hasOwn(o,k);
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=o=>sha(canonical(o));
const gcd=(a,b)=>b?gcd(b,a%b):a;
const hex=/^#[0-9a-f]{6}$/i;
const rgb=c=>[1,3,5].map(i=>Number.parseInt(c.slice(i,i+2),16));
const toLin=Array.from({length:256},(_,i)=>(i/=255)<=.04045?i/12.92:((i+.055)/1.055)**2.4);
const fromLin=v=>Math.min(255,Math.max(0,Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055))));
const luma=(r,g,b)=>.2126*toLin[r]+.7152*toLin[g]+.0722*toLin[b];
const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
const PNG=Buffer.from('89504e470d0a1a0a','hex');
function chunk(type,data) {
  const b=Buffer.alloc(12+data.length);
  b.writeUInt32BE(data.length);b.write(type,4,4,'ascii');data.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function pngRaster(w,h,rgb,channels){
  const ih=Buffer.alloc(13),row=channels*w,inflated=Buffer.alloc((row+1)*h);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=channels===4?6:2;
  for(let y=0;y<h;y++)rgb.copy(inflated,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([PNG,chunk('IHDR',ih),chunk('sRGB',Buffer.from([0])),chunk('IDAT',deflateSync(inflated)),chunk('IEND',Buffer.alloc(0))]);
}
const encode=(w,h,rgb)=>pngRaster(w,h,rgb,3);
export const encodeSdrProofRgba=(w,h,rgba)=>pngRaster(w,h,rgba,4);
function rawData(x,need){
  let nodes=20000,chars=12*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=17,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=800,'use bounded dense arrays');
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
function decode(s,max,need,label){
  need(typeof s==='string'&&s.length>0&&s.length<=max*4/3+4&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s),'invalid '+label+' base64');
  const bytes=Buffer.from(s,'base64');
  need(bytes.length<=max&&bytes.toString('base64')===s,'noncanonical or oversized '+label+' bytes');
  return bytes;
}
function pngInput(q,w,h,images,need,transparent){
  const data=q.png??images[q.image-1]?.data,mime=q.png?'image/png':images[q.image-1]?.mimeType;
  need(mime==='image/png',transparent?'only supplied SDR/sRGB RGBA PNG is accepted':'only supplied opaque SDR/sRGB PNG is accepted');
  const b=decode(data,3*1024*1024,need,'SDR picture');
  need(b.subarray(0,8).equals(PNG),'missing PNG signature');
  let phase=0,srgb=false,count=0;
  for(let at=8;at<b.length;){
    need(++count<=128&&at+12<=b.length,'invalid PNG chunk layout');
    const size=b.readUInt32BE(at),kind=b.toString('ascii',at+4,at+8),next=at+12+size;
    need(next<=b.length,'invalid PNG chunk bounds');
    if(kind==='IHDR'){need(phase===0&&size===13,'invalid IHDR order');phase=1;}
    else if(kind==='sRGB'){need(phase===1&&!srgb&&size===1&&b[at+8]<=3,'invalid sRGB chunk');srgb=true;}
    else if(kind==='IDAT'){need(phase===1||phase===2,'invalid IDAT order');phase=2;}
    else if(kind==='IEND'){need(phase===2&&size===0&&next===b.length,'invalid PNG end');phase=3;}
    else need(false,'only IHDR, sRGB, IDAT and IEND are accepted for proof (no APNG, profiles or unknown color transforms)');
    at=next;
  }
  need(phase===3,'incomplete supplied PNG');
  let raster;
  try {raster=(transparent?decodeTransparentStill:decodeStill)({width:w,height:h,data,bytes:b.length,mimeType:'image/png'},1280);}
  catch(e){need(false,/transparency/.test(e.message)?'supplied background PNG must be opaque':'cannot decode supplied SDR PNG: '+e.message);}
  const p=raster.px;
  if(transparent){
    need(raster.channels===4,'supplied alpha proof must have real RGBA PNG channels');
    return {rgba:p,sourceSha256:sha(b)};
  }
  if(raster.channels===3)return {rgb:p,sourceSha256:sha(b)};
  const tn=Buffer.alloc(w*h*3);
  for(let i=0,k=0;i<tn.length;i+=3,k+=4){
    need(p[k+3]===255,'supplied background must be opaque');
    p.copy(tn,i,k,k+3);
  }
  return {rgb:tn,sourceSha256:sha(b)};
}
const picture=(q,w,h,images,need)=>pngInput(q,w,h,images,need,false);
export const decodeSdrProofRgba=(q,w,h,images,need)=>pngInput(q,w,h,images,need,true);
const pos=(a,w,h)=>Array.isArray(a)&&a.length===4&&a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3];
const intersects=(x,y,b)=>x>=b[0]&&x<b[2]&&y>=b[1]&&y<b[3];

// Shared, unchanged offline SDR PNG transport for raster proof modules.
export {picture as decodeSdrProofPicture,encode as encodeSdrProofRgb};

function brief(raw,images,need){
  const q=fields(rawData(raw,need),['format','transfer','layout','clock','masks','frames','variants','limits'],
    ['format','transfer','layout','clock','masks','frames','variants'],need,'proof');
  need(q.format===format&&q.transfer==='srgb','explicit authored sRGB interpretation required');
  need(Array.isArray(q.layout?.frame)&&q.layout.frame.length===2&&int(q.layout.frame[0],100,1280)&&
    int(q.layout.frame[1],100,720),'use an exact 100–1280 by 100–720 proof raster; no hidden rescale');
  const [w,h]=q.layout.frame;
  need(Array.isArray(q.layout.cues)&&int(q.layout.cues.length,1,6),'proof desk accepts 1–6 authored cues');
  const c=fields(q.clock,['num','den','frameZeroMs'],['num','den','frameZeroMs'],need,'raster clock');
  need(int(c.num,1,120000)&&int(c.den,1,2000)&&gcd(c.num,c.den)===1&&num(c.num/c.den,6,120)&&int(c.frameZeroMs,0,3600000),
    'use exact rational sample clock and milliseconds address of frame zero');
  const cueIds=q.layout.cues.map(v=>v?.id);
  need(idList(cueIds),'use distinct caption IDs');
  function idList(names){return names.every(id)&&new Set(names.map(x=>x.toLowerCase())).size===names.length;}
  const ms=fields(q.masks,cueIds,cueIds,need,'glyph masks keyed by cue ID');
  const masks=Object.fromEntries(Object.entries(ms).map(([name,arr])=>{
    need(Array.isArray(arr)&&int(arr.length,1,3),'give one to three explicit line-mask variants for '+name);
    const variants=arr.map(v=>{
      fields(v,['lines','width','height','alpha8','lineBands'],['lines','width','height','alpha8','lineBands'],need,'mask');
      const {lines,width,height,alpha8,lineBands}=v;
      need(int(width,5,w)&&int(height,5,h)&&width*height<=196608&&Array.isArray(lines)&&int(lines.length,1,3)&&
        lines.every(x=>typeof x==='string'&&x.length>0&&x.length<=240)&&Array.isArray(lineBands)&&lineBands.length===lines.length&&
        lineBands.every((b,i)=>Array.isArray(b)&&b.length===2&&int(b[0],0,height-1)&&int(b[1],b[0]+1,height)&&
          (!i||b[0]>=lineBands[i-1][1])),'invalid glyph mask line layout, size or row bands');
      const alpha=decode(alpha8,196608,need,'glyph alpha');
      need(alpha.length===width*height,'glyph alpha byte count must match exact mask dimensions');
      let support=0;
      for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(alpha[y*width+x]){
        need(lineBands.some(([a,b])=>y>=a&&y<b),'nonzero glyph alpha outside supplied line bands');support++;
      }
      need(support>0,'glyph alpha must contain visible pixels');
      return {lines,width,height,lineBands,alpha,sha256:sha(alpha)};
    });
    need(new Set(variants.map(x=>canonical(x.lines))).size===variants.length,'duplicate mask line variant');
    return [name,variants];
  }));
  const l=fields(q.limits??{},['coreAlpha','minCorePerLine','contrastMilli','passingPermille'],[],need,'proof thresholds');
  const rule={coreAlpha:l.coreAlpha??224,minCorePerLine:l.minCorePerLine??8,contrastMilli:l.contrastMilli??4500,passingPermille:l.passingPermille??950};
  need(int(rule.coreAlpha,192,255)&&int(rule.minCorePerLine,4,10000)&&int(rule.contrastMilli,1800,15000)&&int(rule.passingPermille,850,1000),
    'contrast and ink thresholds outside proof bounds');
  need(Array.isArray(q.frames)&&int(q.frames.length,3,16),'give ordered fit, withheld and blank control PNG samples (3–16)');
  need(q.frames.length*w*h<=6000000,'supplied frame raster budget exceeded; narrow the sampled proof');
  let last=-1;
  const frames=q.frames.map(raw=>{
    const f=fields(raw,['frame','role','png','image','guards'],['frame','role','guards'],need,'sample');
    need(int(f.frame,last+1,430000)&&['fit','withheld','blank'].includes(f.role)&&
      ((typeof f.png==='string'&&!own(f,'image'))||(int(f.image,1,12)&&!own(f,'png')))&&
      Array.isArray(f.guards)&&int(f.guards.length,0,10),'use ordered native frames with exact PNG or original attachment and explicit sampled guards');
    last=f.frame;
    const ids=[];
    for(const u of f.guards){
      fields(u,['id','rect'],['id','rect'],need,'sampled guard');
      ids.push(u.id);need(pos(u.rect,w,h),'guard rectangle must be in integer proof pixels');
    }
    need(idList(ids),'sample guard IDs must be distinct');
    const pixels=picture(f,w,h,images,need);
    // Rational frame-to-cue comparisons are exact integer cross-products.
    const msNumerator=c.frameZeroMs*c.num+f.frame*1000*c.den;
    need(Number.isSafeInteger(msNumerator),'unsafe clock address');
    return {frame:f.frame,role:f.role,guards:f.guards,...pixels,msNumerator};
  });
  need(frames.some(f=>f.role==='blank'),'include a declared uncaptioned blank control');
  need(Array.isArray(q.variants)&&int(q.variants.length,1,5)&&idList(q.variants.map(x=>x?.id)),
    'offer one baseline and up to four explicitly authorized style options');
  const variants=q.variants.map((v,i)=>{
    fields(v,['id','foreground','backdrop','slotByCue'],['id','foreground'],need,'style variant');
    need(typeof v.foreground==='string'&&hex.test(v.foreground),'foreground needs #RRGGBB');
    const backdrop=v.backdrop??null;
    if(backdrop){
      fields(backdrop,['colour','alpha8','padPx'],['colour','alpha8','padPx'],need,'backdrop');
      need(typeof backdrop.colour==='string'&&hex.test(backdrop.colour)&&int(backdrop.alpha8,1,255)&&int(backdrop.padPx,0,16),'invalid backdrop style');
    }
    const slots=fields(v.slotByCue??{},cueIds,[],need,'offered slot overrides');
    need(Object.entries(slots).every(([name,x])=>id(x)&&(!q.layout.cues.find(z=>z.id===name).slot||
      q.layout.cues.find(z=>z.id===name).slot===x)),'a candidate must not override a pinned original cue slot');
    return {id:v.id,foreground:v.foreground,backdrop,slotByCue:slots,priority:i};
  });
  return {w,h,layout:q.layout,c,frames,masks,variants,rule};
}

function active(cues,frame,c){
  return cues.find(q=>q.fromMs*c.num<=frame.msNumerator&&frame.msNumerator<q.toMs*c.num)??null;
}
function placements(S,b,v,need){
  const scene={...b.layout,cues:b.layout.cues.map(q=>own(v.slotByCue,q.id)?{...q,slot:v.slotByCue[q.id]}:q)};
  const fitted=S.plan(scene);
  if(fitted.state!=='planned')return {fitted,items:null,reason:{code:'layout_blocked',first:fitted.blocked[0]??null}};
  const items={};
  for(const cue of fitted.cues){
    const mask=b.masks[cue.id].find(q=>canonical(q.lines)===canonical(cue.lines));
    if(!mask)return {fitted,items:null,reason:{code:'no_mask_for_exact_wrapped_lines',cue:cue.id,lines:cue.lines}};
    const r=cue.rect.map((x,i)=>x*(i%2?b.h:b.w)),slot=[Math.ceil(r[0]-1e-6),Math.ceil(r[1]-1e-6),Math.floor(r[2]+1e-6),Math.floor(r[3]+1e-6)];
    const {width:w,height:h}=mask,pad=v.backdrop?.padPx??0;
    const x=Math.floor((slot[0]+slot[2]-w)/2),y=Math.floor((slot[1]+slot[3]-h)/2),box=[x-pad,y-pad,x+w+pad,y+h+pad];
    if(box[0]<slot[0]||box[1]<slot[1]||box[2]>slot[2]||box[3]>slot[3])
      return {fitted,items:null,reason:{code:'exact_mask_or_backdrop_overflows_checked_slot',cue:cue.id,slot:cue.slot,box,room:slot}};
    items[cue.id]={cue,mask,x,y,box};
  }
  return {fitted,items,reason:null};
}
function work(b,v,g,f,withPixels=false){
  const a=active(g.fitted.cues,f,b.c);
  const base={frame:f.frame,role:f.role,sourceSha256:f.sourceSha256,cue:a?.id??null,
    maskSha256:null,box:null,slot:null,lines:[],coveredGuardPixels:0,changedPixels:0,outsideChanged:0};
  if(!a)return {metrics:{...base,state:'sample_pass',reason:null,blankIdentity:true},pixels:withPixels?f.rgb:null};
  const item=g.items[a.id],{box,x:left,y:top,mask}=item,fg=rgb(v.foreground).map(i=>toLin[i]);
  const bg=v.backdrop?rgb(v.backdrop.colour).map(i=>toLin[i]):null,ba=(v.backdrop?.alpha8??0)/255;
  const out=withPixels?Buffer.from(f.rgb):null;
  const perLine=mask.lines.map((text,i)=>({line:i+1,text,cores:0,passing:0,worstMilli:Infinity,firstLow:null}));
  let guardHit=0,firstGuard=null,changed=0,totalInk=0;
  for(let y=box[1];y<box[3];y++)for(let x=box[0];x<box[2];x++){
    const u=x-left,vv=y-top,p=3*(y*b.w+x),av=u>=0&&u<mask.width&&vv>=0&&vv<mask.height?mask.alpha[vv*mask.width+u]:0;
    if(!av&&!ba)continue;
    const hit=f.guards.find(k=>intersects(x,y,k.rect));
    if(hit){guardHit++;firstGuard??={id:hit.id,pixel:[x,y]};}
    const alpha=av/255,lr=toLin[f.rgb[p]],lg=toLin[f.rgb[p+1]],lb=toLin[f.rgb[p+2]];
    const dr=bg?lr+(bg[0]-lr)*ba:lr,dg=bg?lg+(bg[1]-lg)*ba:lg,db=bg?lb+(bg[2]-lb)*ba:lb;
    const er=fromLin(dr+(fg[0]-dr)*alpha),eg=fromLin(dg+(fg[1]-dg)*alpha),eb=fromLin(db+(fg[2]-db)*alpha);
    if(out){out[p]=er;out[p+1]=eg;out[p+2]=eb;}
    if(er!==f.rgb[p]||eg!==f.rgb[p+1]||eb!==f.rgb[p+2])changed++;
    if(av<b.rule.coreAlpha)continue;
    totalInk++;
    const index=mask.lineBands.findIndex(([a,z])=>vv>=a&&vv<z),line=perLine[index];
    const value=Math.floor(1000*contrast(luma(er,eg,eb),luma(fromLin(dr),fromLin(dg),fromLin(db)))+1e-10);
    line.cores++;line.worstMilli=Math.min(line.worstMilli,value);
    if(value>=b.rule.contrastMilli)line.passing++;
    else line.firstLow??={pixel:[x,y],contrastMilli:value};
  }
  for(const ln of perLine){
    if(ln.cores===0)ln.worstMilli=null;
    ln.passPermille=ln.cores?Math.floor(1000*ln.passing/ln.cores):0;
  }
  const short=perLine.find(r=>r.cores<b.rule.minCorePerLine),bad=perLine.find(r=>r.passPermille<b.rule.passingPermille);
  const reason=firstGuard?{code:'protected_pixels_would_be_covered',...firstGuard}:short?
    {code:'not_enough_mask_core_per_line',line:short.line,count:short.cores}:bad?
    {code:'insufficient_local_ink_contrast',line:bad.line,corePassPermille:bad.passPermille,witness:bad.firstLow}:null;
  return {metrics:{...base,state:reason?'sample_blocked':'sample_pass',reason,maskSha256:mask.sha256,box,slot:item.cue.slot,
    lines:perLine,totalCore:totalInk,coveredGuardPixels:guardHit,changedPixels:changed},pixels:out};
}
function measurements(b,v,p,frames){
  return p.items?frames.map(f=>work(b,v,p,f).metrics):[];
}
const failure=m=>m.find(q=>q.state==='sample_blocked');
function short(x){return x?{frame:x.frame,cue:x.cue,...x.reason}:null;}
function vttText(S,p){
  let next=0,text='';
  do{const page=S.vtt(p,{from:next,limit:8,maxChars:5500});text+=page.text;next=page.next;}while(next!==null);
  return text;
}

export function install({GtaError,E,s,globals}){
  const need=(x,why)=>{if(!x)throw new GtaError('captionDesk: '+why);};
  const refs=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function get(o){const x=refs.get(o);need(x&&x.session===session(),'keep the original caption desk result in this script');return x.v;}
  function calculation(raw){
    const S=globals?.subtitleLayout;need(S?.vtt,'SubtitleLayout dependency is required');
    const images=session()?.images??s?.images??[],b=brief(raw,images,need);
    // Gates use the frozen authored cue times. No candidate can alter them.
    const probes=b.frames.map(f=>({frame:f.frame,role:f.role,cue:active(b.layout.cues,f,b.c)?.id??null}));
    need(probes.every(f=>f.role==='blank'?f.cue===null:f.cue!==null),
      'fit and withheld frames need an active cue; blank controls must have no active cue');
    const missing=b.layout.cues.filter(q=>!probes.some(p=>p.cue===q.id&&p.role==='fit')||
      !probes.some(p=>p.cue===q.id&&p.role==='withheld')).map(x=>x.id);
    const prep=b.variants.map(v=>({v,geo:placements(S,b,v,need)})),baseline=prep[0];
    const fitFrames=b.frames.filter(x=>x.role==='fit');
    const assessed=prep.map(x=>{
      const rows=measurements(b,x.v,x.geo,fitFrames),block=x.geo.reason??short(failure(rows));
      return {...x,rows,fitState:block?'fit_blocked':'fit_supported',block};
    });
    const selection=missing.length?null:assessed.find(x=>x.fitState==='fit_supported')??null;
    const last=b.frames.filter(x=>x.role==='withheld'||x.role==='blank');
    // Never use a withheld frame for choice, tie breaking, repair or fallback.
    const witnesses=selection?measurements(b,selection.v,selection.geo,last):[];
    const fail=failure(witnesses);
    const state=missing.length?'needs_independent_samples':!selection?'no_fit_variant':fail?'blocked_withheld':'sampled_caption_proof_ready';
    const next=missing.length?{kind:'supply_distinct_fit_and_withheld_frames',cues:missing}:!selection?
      {kind:'revise_authored_caption_or_offered_style',reason:assessed[0]?.block??null}:
      fail?{kind:'diagnose_then_retest_on_fresh_withheld_frames',lockedStyle:selection.v.id,firstFailure:short(fail),doNotRankOnWithheld:true}:null;
    const candidates=assessed.map(v=>({id:v.v.id,state:v.fitState,property:'fit_only',firstFailure:v.block}));
    const summary={state,chosen:selection?.v.id??null,candidates,
      withheld:{checked:selection?witnesses.filter(x=>x.role==='withheld').length:0,firstFailure:short(fail)},
      blankControls:selection?witnesses.filter(x=>x.role==='blank'&&x.blankIdentity).length:0,next,
      watch:{fps:[b.c.num,b.c.den],frameZeroMs:b.c.frameZeroMs,declaredSamples:probes},limits,...meta()};
    return {S,b,summary,selection,baseline};
  }
  function encodeSample(v,f,variant){
    const use=variant==='baseline'?v.baseline:v.selection;
    if(!use?.geo.items)return {metrics:null,bytes:null,reason:use?.geo.reason??{code:'no_locked_variant'}};
    const m=work(v.b,use.v,use.geo,f,true),bytes=encode(v.b.w,v.b.h,m.pixels);
    return {metrics:m.metrics,bytes,reason:m.metrics.reason,sha256:sha(bytes)};
  }
  function artifact(v){
    if(v.summary.state!=='sampled_caption_proof_ready')return null;
    if(v.portable)return v.portable;
    const {b,selection:{v:q,geo}}=v,sourceId=digest({clock:b.c,layout:b.layout,
      frames:b.frames.map(f=>({frame:f.frame,role:f.role,guards:f.guards,source:f.sourceSha256})),
      glyphs:Object.fromEntries(Object.entries(b.masks).map(([k,all])=>[k,all.map(x=>({lines:x.lines,width:x.width,height:x.height,lineBands:x.lineBands,sha256:x.sha256}))])),
      style:b.variants,thresholds:b.rule});
    const vtt=vttText(v.S,geo.fitted);
    const p={format:packet,state:v.summary.state,sourceId,clock:b.c,viewport:[b.w,b.h],layoutKey:geo.fitted.key,
      candidate:q.id,style:{foreground:q.foreground,backdrop:q.backdrop,slots:q.slotByCue},thresholds:b.rule,
      verifiedSamples:b.frames.map(f=>{
        const hit=encodeSample(v,f,'selected');return {...hit.metrics,compositeSha256:hit.sha256};
      }),
      webVtt:{text:vtt,sha256:sha(vtt),rendererProof:false,appearanceCarriesToPlayer:false},
      selectionPolicy:'the first passing authored variant on fit only; withheld cannot select a replacement',limits,...meta()};
    v.portable={...p,sha256:digest(p)};return v.portable;
  }
  function schema(){return {format,brief:{required:['format','transfer','layout','clock','masks','frames','variants'],optional:['limits'],
    transfer:'srgb. Only opaque 8-bit RGB/RGBA PNG with no unknown transforms, exact 100–1280 by 100–720 pixels; layout.frame gives width/height. Total samples limited to six million decoded pixels.',
    layout:'Original subtitleLayout.plan input, 1–6 unchanged authored cues and protected tracks. Existing safely placed line wrap is checked, not recreated.',
    clock:'{num,den,frameZeroMs}, exact reduced native 6–120 fps. Ordered integer frame addresses compare rationally to unchanged half-open millisecond cues.',
    masks:'Every cue ID maps to 1–3 {lines,width,height,alpha8,lineBands}; exact wrapped lines, canonical base64 one alpha byte/pixel, per-line half-open [firstRow,exclusiveEnd]. No font or OCR interpretation.',
    frames:'3–16 {frame,role,png OR image,guards:[{id,rect:[left,top,right,bottom]}]}. Roles fit and withheld require an active cue and distinct frame addresses per cue. At least one blank outside every cue. Explicit sampled protected rectangles are integer pixels.',
    variants:'Author rank order baseline then up to four {id,foreground:"#RRGGBB",backdrop?:{colour,alpha8,padPx},slotByCue?}; no override of a pinned original slot, no cue/time rewrite.',
    limits:'{coreAlpha=224,minCorePerLine=8,contrastMilli=4500,passingPermille=950}; local linear-light contrast from quantized displayed ink to identical backing surface. Not a compliance/readability certification.'},
    workflow:['captionDesk.plan','captionDesk.inspect','captionDesk.render','captionDesk.handoff','captionDesk.wirePage','captionDesk.check'],limits,...meta()};}
  function plan(input){
    const v=calculation(input),result=structuredClone(v.summary);
    refs.set(result,{v,session:session()});return result;
  }
  function frame(v,i){
    const f=v.b.frames.find(x=>x.frame===i);need(f,'choose an original sample frame');return f;
  }
  function variant(raw){
    const {variant='selected'}=fields(rawData(raw,need),['variant'],[],need,'inspection options');
    need(variant==='baseline'||variant==='selected','choose baseline or the single locked selected style');return variant;
  }
  function inspect(o,n,opts={}){
    const v=get(o),mode=variant(opts),a=encodeSample(v,frame(v,n),mode);
    return {state:a.metrics?.state??'blocked',metrics:a.metrics?structuredClone(a.metrics):null,
      reason:a.reason?structuredClone(a.reason):null,storage:a.bytes?{sha256:a.sha256,bytes:a.bytes.length}:null,
      variant:mode,diagnosticOnly:mode==='baseline'||v.summary.state!=='sampled_caption_proof_ready',limits,...meta()};
  }
  function render(o,n,opts={}){
    const v=get(o),mode=variant(opts),a=encodeSample(v,frame(v,n),mode),images=session()?.images??s?.images;
    if(!a.bytes)return {state:'blocked',reason:structuredClone(a.reason),image:null,...meta()};
    const data=a.bytes.toString('base64');
    if(!Array.isArray(images)||images.length>=12||images.reduce((sum,z)=>sum+(z.data?.length??0),0)+data.length>8*1024*1024)
      return {state:'blocked',reason:{code:'attachment_budget'},image:null,...meta()};
    const diagnosticOnly=mode==='baseline'||v.summary.state!=='sampled_caption_proof_ready';
    images.push({data,mimeType:'image/png',via:'supplied-caption-composite',note:diagnosticOnly?
      'Caption diagnostic composite, not a released caption or actual playback.':'Caption sample proof on authored SDR pixels, not browser playback.'});
    return {state:a.metrics.state,image:images.length,sha256:a.sha256,bytes:a.bytes.length,metrics:structuredClone(a.metrics),
      diagnosticOnly,limits,...meta()};
  }
  function handoff(o){
    const p=artifact(get(o));return p?{state:p.state,artifact:structuredClone(p),...meta()}:
      {state:'blocked',reason:'fit_and_locked_withheld_caption_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const p=artifact(get(o));
    if(!p)return {state:'blocked',reason:'fit_and_locked_withheld_caption_proof_required',...meta()};
    const {offset=0,length=1536}=fields(rawData(raw,need),['offset','length'],[],need,'wire paging'),b=Buffer.from(canonical(p),'utf8');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const data=b.subarray(offset,offset+length),next=offset+data.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:data.toString('base64'),...meta()};
  }
  function check(input,portable){
    const p=artifact(calculation(input)),a=rawData(portable,need);
    return p&&a?.format===packet&&a.sha256===p.sha256&&canonical(a)===canonical(p)?{state:'checked',sha256:p.sha256,...meta()}:
      {state:'blocked',reason:p?'caption_artifact_does_not_match_exact_replay':'fit_and_locked_withheld_caption_proof_required',...meta()};
  }
  return {globals:{captionDesk:{schema,plan,inspect,render,handoff,wirePage,check}}};
}
