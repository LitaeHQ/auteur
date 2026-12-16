// Relative radiance from known-response, registered exposure brackets. No capture,
// camera commands, HDR display claims or guessed data for rejected pixels.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {decodeStill} from './capture.mjs';

const tags=['exposure merge','radiance','exposure bracket','hdr plate','compositing','witness','offline'];
export const api=[{
  name:'exposureStack.solve',
  sig:'exposureStack.solve({width,height,encoding,frames,controls,crop?,mapWhite?,previewEV?,low8?,high8?,fitTol8?,witnessTol8?,minBuildSpanEV?,minWitnessGapEV?,minControlSupport?})',
  returns:'{state,previewImage,radianceImage,evidenceImage,counts,controls,mapWhite,visualConfirmed:null,executed:false}',
  required:['state','previewImage','radianceImage','evidenceImage','counts','visualConfirmed','executed'],
  tags,
  summary:'Merge registered samples with known linear8/srgb8 response and relative exposure. Use two or more bracketed radiant observations per channel, require excluded witness exposures and textured controls, export linear 16-bit RGBA data, SDR preview and evidence mask. Unsupported pixels stay transparent. No automatic registration, response inference, capture, HDR display or game control. See docs/exposure-stack.md.',
  example:'return exposureStack.solve({width,height,encoding:"srgb8",frames,controls:[[0,0,8,8]],mapWhite:4})',
},{
  name:'exposureStack.probe',
  sig:'exposureStack.probe(original,[[x,y],...])',
  returns:'{state,points:[{px,status,radiance?,admissible?,code16?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Read source-canvas pixel coordinates from the same-script Exposure Stack receipt. Report decoded delivered radiance and build-only admissible intervals separately. Distinguishes unsupported observations from darkness.',
  example:'const e=exposureStack.solve(spec); return exposureStack.probe(e,[[4,4],[12,4]])',
}];

const meta=()=>({source:'supplied-fixed-response-exposure-brackets',visualConfirmed:null,executed:false});
const maxPixels=76800,maxText=5*1024*1024,maxAttachments=12,maxOutput=8*1024*1024;
const prefix=Buffer.from('89504e470d0a1a0a','hex'),maxCode=65535;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const label=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const clip=(x,l,h)=>Math.max(l,Math.min(x,h));
const round=x=>Number(x.toFixed(7));
const linear=n=>clip(n/255,0,1);
const srgbLin=n=>{const x=linear(n);return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const srgbCode=x=>Math.round(255*clip(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055,0,1));
const linearCode=x=>Math.round(255*clip(x,0,1));
const legend=Object.freeze({weak_build:'4684a8',build_conflict:'be7644',weak_witness:'858f58',
  witness_error:'c34972',export_range:'946aa3',supported:'e2ecd9'});
const classes=Object.keys(legend),codes=Object.fromEntries(classes.map((q,i)=>[q,i]));
const colors=classes.map(k=>Buffer.from(legend[k],'hex'));

function record(raw,keys,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null);
  for(const k of Reflect.ownKeys(raw)){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name){
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const k=Reflect.ownKeys(raw);
  need(k.pop()==='length'&&k.length===raw.length,'use dense '+name+' arrays');
  return k.map((key,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,key);
    need(key===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function rect(raw,w,h,need,name){
  const q=list(raw,4,4,need,name);
  need(q.every((v,i)=>int(v,0,i%2?h:w))&&q[0]<q[2]&&q[1]<q[3],'invalid '+name+' rectangle');
  return q;
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,c,linearMap=false){
  const stride=w*c*(linearMap?2:1),raw=Buffer.alloc(h*(stride+1)),ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=linearMap?16:8;ihdr[9]=c===4?6:2;
  for(let y=0;y<h;y++)b.copy(raw,y*(stride+1)+1,y*stride,(y+1)*stride);
  const profile=linearMap?[]:[chunk('sRGB',Buffer.from([0]))];
  return Buffer.concat([prefix,chunk('IHDR',ihdr),...profile,chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function source(raw,w,h,encoding,s,need,budget){
  const q=record(raw,['rgb8','png','image'],need,'frame image'),keys=Object.keys(q),k=keys[0];
  need(keys.length===1,'supply one rgb8, png or image');
  need(k!=='image'||int(q.image,1,s.images.length)&&s.images[q.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[q.image-1].data:q[k];
  need(typeof b==='string'&&b.length&&b.length%4===0&&(budget.left-=b.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or source size budget exceeded');
  const bytes=Buffer.from(b,'base64');
  need(bytes.length&&bytes.toString('base64')===b,'noncanonical image encoding');
  if(k==='rgb8'){
    need(bytes.length===w*h*3,'raw RGB does not match the declared raster');
    return bytes;
  }
  need(bytes.subarray(0,8).equals(prefix),'invalid PNG');
  const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  let chunks=0;
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8);
    need(++chunks<=2048&&e<=bytes.length&&allowed.has(t),'unsupported PNG variant or chunk budget');
    need(t!=='sRGB'||(encoding==='srgb8'&&n===1&&bytes[i+8]<=3),'PNG sRGB tag contradicts the declared response');
    i=e;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data:b,bytes:bytes.length,mimeType:'image/png'},480); }
  catch(e) {need(false,'cannot decode image: '+e.message);}
  if(im.channels===3)return im.px;
  const out=Buffer.alloc(w*h*3);
  for(let i=0,j=0;i<out.length;i+=3,j+=4)im.px.copy(out,i,j,j+3);
  return out;
}
function read(raw,s,need){
  const q=record(raw,['width','height','encoding','frames','controls','crop','mapWhite','previewEV','low8',
    'high8','fitTol8','witnessTol8','minBuildSpanEV','minWitnessGapEV','minControlSupport'],need,'stack');
  const {width:w,height:h,encoding,mapWhite=8,previewEV=0,low8=10,high8=245,fitTol8=1,witnessTol8=2,
    minBuildSpanEV=.5,minWitnessGapEV=.3,minControlSupport=.85}=q;
  need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPixels&&(encoding==='linear8'||encoding==='srgb8'),
    'use a declared linear8 or srgb8 raster 8–480 pixels on each side and at most 76800 pixels');
  need(num(mapWhite,1,64)&&num(previewEV,-8,8)&&int(low8,2,45)&&int(high8,200,253)&&int(fitTol8,0,4)&&
    int(witnessTol8,0,8)&&num(minBuildSpanEV,.25,3)&&num(minWitnessGapEV,.25,1.5)&&num(minControlSupport,.75,1),
    'invalid output scale, clipping threshold, or evidence tolerance');
  const crop=q.crop===undefined?[0,0,w,h]:rect(q.crop,w,h,need,'crop');
  const controls=list(q.controls,1,4,need,'controls').map(v=>{
    const a=rect(v,w,h,need,'control');
    need((a[2]-a[0])*(a[3]-a[1])>=16,'each control needs at least 16 pixels');
    return a;
  });
  const ids=new Set(),budget={left:maxText};
  const frames=list(q.frames,3,6,need,'frames').map(v=>{
    const a=record(v,['id','role','ev','image'],need,'frame');
    need(label(a.id)&&!ids.has(a.id)&&num(a.ev,-6,6)&&(a.role==='build'||a.role==='witness'),
      'use unique frame IDs, build/witness roles, and EV -6..6');
    ids.add(a.id);
    const image=source(a.image,w,h,encoding,s,need,budget);
    return {id:a.id,role:a.role,ev:a.ev,gain:2**a.ev,image,hash:createHash('sha256').update(image).digest('hex')};
  });
  const build=frames.filter(a=>a.role==='build'),witness=frames.filter(a=>a.role==='witness');
  need(int(build.length,2,4)&&int(witness.length,1,2),'use 2–4 build and 1–2 withheld witness frames');
  need(build.every((a,i)=>build.slice(i+1).every(b=>Math.abs(a.ev-b.ev)>=.25))&&
    witness.every((a,i)=>witness.slice(i+1).every(b=>Math.abs(a.ev-b.ev)>=.25)&&
      build.every(b=>Math.abs(a.ev-b.ev)>=minWitnessGapEV)),'exposure witnesses must not reuse or nearly repeat an EV');
  const decode=encoding==='srgb8'?srgbLin:linear,out=encoding==='srgb8'?srgbCode:linearCode;
  const dec=Float64Array.from({length:256},(_,c)=>decode(c));
  // Censor clipped/shadow-floor observations instead of using them as exact scene values.
  const interval=(code,tol)=>[
    code<=low8?0:decode((code>=high8?high8:code)-.5-tol),
    code>=high8?Infinity:decode((code<=low8?low8:code)+.5+tol),
  ];
  const buildLo=Float64Array.from({length:256},(_,c)=>interval(c,fitTol8)[0]),
    buildHi=Float64Array.from({length:256},(_,c)=>interval(c,fitTol8)[1]);
  return {w,h,encoding,frames,build,witness,crop,controls,mapWhite,previewEV,low8,high8,fitTol8,witnessTol8,
    minBuildSpanEV,minWitnessGapEV,minControlSupport,out,dec,buildLo,buildHi};
}
function solvePixel(p,i,out,loRange,hiRange) {
  const values=[],ranges=[];
  for(let c=0;c<3;c++){
    const j=i*3+c;
    let lo=0,hi=Infinity,wgt=0,sum=0,seen=0,minEV=Infinity,maxEV=-Infinity;
    for(const f of p.build){
      const n=f.image[j],gain=f.gain;
      lo=Math.max(lo,p.buildLo[n]/gain);hi=Math.min(hi,p.buildHi[n]/gain);
      if(n<=p.low8||n>=p.high8)continue;
      minEV=Math.min(minEV,f.ev);maxEV=Math.max(maxEV,f.ev);
      sum+=p.dec[n]*gain;wgt+=gain*gain;seen++;
    }
    if(lo>hi+1e-12)return codes.build_conflict;
    if(seen<2||maxEV-minEV+1e-12<p.minBuildSpanEV)return codes.weak_build;
    const value=clip(sum/wgt,lo,hi);
    if(value>p.mapWhite+1e-12)return codes.export_range;
    const qlo=Math.ceil(lo*maxCode/p.mapWhite-1e-8),qhi=Math.min(maxCode,Math.floor(hi*maxCode/p.mapWhite+1e-8));
    if(qlo>qhi)return codes.export_range;
    const q=clip(Math.round(value*maxCode/p.mapWhite),qlo,qhi);
    const delivered=q*p.mapWhite/maxCode;
    let good=0;
    for(const f of p.witness) {
      const n=f.image[j], measured=p.out(delivered*f.gain);
      if(n<=p.low8) {
        if(measured>p.low8+p.witnessTol8)return codes.witness_error;
      } else if(n>=p.high8){
        if(measured<p.high8-p.witnessTol8)return codes.witness_error;
      } else {
        if(Math.abs(measured-n)>p.witnessTol8)return codes.witness_error;
        good++;
      }
    }
    if(!good)return codes.weak_witness;
    values.push(q);ranges.push([lo,hi]);
  }
  for(let c=0;c<3;c++){out[i*3+c]=values[c];loRange[i*3+c]=ranges[c][0];hiRange[i*3+c]=ranges[c][1];}
  return codes.supported;
}
function checkControl(p,rect,status,vals){
  const [l,t,r,b]=rect,n=(r-l)*(b-t),luma=i=>.2126*vals[i*3]+.7152*vals[i*3+1]+.0722*vals[i*3+2];
  let supported=0,min=Infinity,max=0,detail=0;
  for(let y=t;y<b;y++)for(let x=l;x<r;x++){
    const i=y*p.w+x;
    if(status[i]!==codes.supported)continue;
    const v=luma(i);
    supported++;min=Math.min(min,v);max=Math.max(max,v);
    if((x>l&&status[i-1]===codes.supported&&Math.abs(v-luma(i-1))>Math.max(1,v*.025))||
      (y>t&&status[i-p.w]===codes.supported&&Math.abs(v-luma(i-p.w))>Math.max(1,v*.025)))detail++;
  }
  const span=supported?Math.log2(Math.max(max,1)/Math.max(min,1)):0;
  return {rect,supported,pixels:n,spanStops:round(span),detail,
    valid:supported/n>=p.minControlSupport&&span>=.15&&detail>=Math.max(3,Math.ceil(n*.05))};
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const out=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-exposure-brackets'});out.push(s.images.length);}
  return out;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('exposureStack: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const p=read(raw,s,need), counts=Object.fromEntries(classes.map(k=>[k,0])),frames=p.frames.map(({id,role,ev})=>({id,role,ev}));
    const base={...meta(),crop:[...p.crop],encoding:p.encoding,mapWhite:p.mapWhite,previewEV:p.previewEV,frames,legend};
    if(new Set(p.frames.map(q=>q.hash)).size!==p.frames.length)return {...base,state:'blocked',
      issues:['repeated_decoded_frame'],counts,controls:[],previewImage:null,radianceImage:null,evidenceImage:null};
    const n=p.w*p.h,status=new Uint8Array(n),values=new Uint16Array(n*3);
    const lo=new Float64Array(n*3),hi=new Float64Array(n*3);
    for(let i=0;i<n;i++)status[i]=solvePixel(p,i,values,lo,hi);
    const controls=p.controls.map(q=>checkControl(p,q,status,values)),okControls=controls.every(q=>q.valid);
    const [l,t,r,b]=p.crop,ow=r-l,oh=b-t,mask=Buffer.alloc(ow*oh*3),hdr=Buffer.alloc(ow*oh*8),view=Buffer.alloc(ow*oh*4);
    let at=0,maxDelivered=0;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++,at++){
      const i=y*p.w+x,kind=status[i];
      counts[classes[kind]]++;colors[kind].copy(mask,at*3);
      if(!okControls||kind!==codes.supported)continue;
      const rgb=[];
      for(let c=0;c<3;c++){
        const q=values[i*3+c];
        hdr.writeUInt16BE(q,at*8+c*2);
        rgb.push(q*p.mapWhite/maxCode);
      }
      hdr.writeUInt16BE(maxCode,at*8+6);
      maxDelivered=Math.max(maxDelivered,...rgb);
      const exp=2**p.previewEV;
      // Luma-referenced Reinhard for an SDR browsing preview; data map is not tone mapped.
      const luma=exp*(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722);
      for(let c=0;c<3;c++)view[at*4+c]=srgbCode(rgb[c]*exp/(1+luma));
      view[at*4+3]=255;
    }
    const render=okControls&&counts.supported>0,items=[];
    const issues=[];
    if(!okControls)issues.push('control_not_independently_supported');
    if(!counts.supported)issues.push('no_supported_pixels');
    if(render)items.push({data:png(ow,oh,view,4),note:'SDR tone-mapped preview; not an HDR image or display calibration.'},
      {data:png(ow,oh,hdr,4,true),note:'16-bit RGBA data map; RGB is linear times 65535/mapWhite and alpha is a validity mask.'});
    items.push({data:png(ow,oh,mask,3),note:'Per-pixel bracket and withheld-exposure evidence for supplied plates.'});
    const ids=attach(s,items);
    if(!ids)return {...base,state:'blocked',issues:['attachment_budget'],counts,controls,previewImage:null,radianceImage:null,evidenceImage:null};
    const v={...base,state:!render?'blocked':counts.supported===ow*oh?'merged':'partial',issues,controls,counts,
      maxDelivered:render?round(maxDelivered):null,previewImage:render?ids[0]:null,radianceImage:render?ids[1]:null,evidenceImage:ids.at(-1)};
    if(render)originals.set(v,{session:session(),p,status,values,lo,hi});
    return v;
  }
  function probe(receipt,raw) {
    const m=receipt&&originals.get(receipt);
    need(m&&m.session===session(),'probe needs the original usable merge receipt from this script');
    const {p,status,values,lo,hi}=m,[l,t,r,b]=p.crop;
    const points=list(raw,1,8,need,'probes').map(q=>{
      const px=list(q,2,2,need,'probe');
      need(int(px[0],l,r-1)&&int(px[1],t,b-1),'probe outside exported crop');
      const i=px[1]*p.w+px[0],kind=status[i];
      if(kind!==codes.supported)return {px,status:classes[kind],radiance:null};
      const offsets=[i*3,i*3+1,i*3+2],code16=offsets.map(j=>values[j]);
      return {px,status:'supported',code16,radiance:code16.map(v=>round(v*p.mapWhite/maxCode)),
        admissible:offsets.map(j=>[round(lo[j]),round(hi[j])])};
    });
    return {...meta(),state:'sampled',points};
  }
  return {globals:{exposureStack:{solve,probe}}};
}
