// Controlled linear-light proxy matting, not chroma-keying an arbitrary still.
// No camera, registration, segmentation, capture or inferred hidden content.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';
import { decodeStill } from './capture.mjs';

const tags=['dual backdrop','alpha matte','foreground extract','keying','compositing','VFX','control','holdout','offline'];
export const api=[{
  name:'dualMatte.solve',sig:'dualMatte.solve({width,height,encoding,pairs,controls,region?,minBuildSpan?,minCheckSpan?,tol8?,checkTol8?,controlTol8?,minAlpha?})',tags,
  returns:'{state, image, maskImage, counts, issues, controls, visualConfirmed:null, executed:false}',
  required:['state','image','maskImage','counts','visualConfirmed','executed'],
  summary:'Offline solve one straight-alpha RGB foreground from 2–3 aligned known backdrops and fixed subject pairs. Require independently colored withheld backdrop pixels and unchanged textured frame controls, then audit the actual quantized RGBA re-composite. Unknown pixels stay transparent and distinct in the mandatory evidence map. No segmentation, image alignment, capture, game or real foreground proof. See docs/dual-matte.md.',
  example:'return dualMatte.solve({width:64,height:48,encoding:"srgb8",pairs:alignedBackdropPairs,controls:[[0,0,8,8]]})',
},{
  name:'dualMatte.composite',sig:'dualMatte.composite(original, {rgb8 | png | image})',tags,
  returns:'{state, image, supported, unknown, visualConfirmed:null, executed:false}',
  required:['state','image','supported','unknown','visualConfirmed','executed'],
  summary:'Composite only the supported pixels of the original same-script matte over one supplied new opaque RGB backdrop. Transparent known foreground still admits the new backdrop; unsupported pixels stay transparent. Output is an sRGB8 PNG of supplied material, not proof of actual segmentation or appearance.',
  example:'const m=dualMatte.solve(spec); return dualMatte.composite(m,{rgb8:replacementRGB})',
}];

const meta=()=>({source:'supplied-aligned-controlled-backdrops',visualConfirmed:null,executed:false});
const maxPixels=76800,maxText=5*1024*1024,maxImages=12,maxOutput=8*1024*1024;
const pngHead=Buffer.from('89504e470d0a1a0a','hex');
const classes=['clear','matte','weak_build','unphysical','weak_alpha','build_mismatch','weak_check','check_mismatch'];
const colors=['a3d8e8','f0f3f5','276bc9','933956','db9635','cc4543','9a9640','9858bd'];
const palette=colors.map(s=>[...Buffer.from(s,'hex')]);
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x);
const round=x=>Number(x.toFixed(5));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const known=(o,k)=>Object.hasOwn(o,k);
const srgbLin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const linSrgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const s8=x=>Math.round(clamp(linSrgb(x),0,1)*255);
const srgb8=Float64Array.from({length:256},(_,c)=>srgbLin(c/255));
const linear8=Float64Array.from({length:256},(_,c)=>c/255);
const span=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]),Math.abs(a[2]-b[2]));
const area=([l,t,r,b])=>(r-l)*(b-t);

function record(input,keys,need,where) {
  need(input!==null&&typeof input==='object'&&!isProxy(input)&&!Array.isArray(input),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(input);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+where);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(input)) {
    const d=Object.getOwnPropertyDescriptor(input,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&known(d,'value'),'unexpected '+where+' field');
    out[k]=d.value;
  }
  return out;
}
function list(input,min,max,need,where) {
  need(!isProxy(input)&&Array.isArray(input)&&int(input.length,min,max),'invalid '+where+' length');
  const keys=Reflect.ownKeys(input);
  need(keys.pop()==='length'&&keys.length===input.length,'use dense '+where+' arrays');
  return keys.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(input,k);
    need(k===String(i)&&d.enumerable&&known(d,'value'),'unexpected '+where+' element');
    return d.value;
  });
}
function chunk(type,payload) {
  const part=Buffer.alloc(12+payload.length);
  part.writeUInt32BE(payload.length);part.write(type,4,4,'ascii');payload.copy(part,8);
  part.writeUInt32BE(crc32(part.subarray(4,-4)),part.length-4);
  return part;
}
function png(w,h,data,c) {
  const stride=w*c, raw=Buffer.alloc(h*(stride+1)), info=Buffer.alloc(13);
  info.writeUInt32BE(w);info.writeUInt32BE(h,4);info[8]=8;info[9]=c===4?6:2;
  for(let y=0;y<h;y++) data.copy(raw,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pngHead,chunk('IHDR',info),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

function fetchSource(source,w,h,s,need,budget) {
  const v=record(source,['rgb8','png','image'],need,'raster');
  const keys=Object.keys(v);need(keys.length===1,'supply one rgb8, png or image');
  const key=keys[0];
  need(key!=='image'||int(v.image,1,s.images.length)&&s.images[v.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const data=key==='image'?s.images[v.image-1].data:v[key];
  need(typeof data==='string'&&data.length&&data.length%4===0&&(budget.left-=data.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(data),
    'invalid base64 or encoded source budget exceeded');
  const raw=Buffer.from(data,'base64');
  need(raw.length&&raw.toString('base64')===data,'noncanonical input encoding');
  if(key==='rgb8') {
    need(raw.length===w*h*3,'raw RGB does not match the declared raster');
    return raw;
  }
  need(raw.subarray(0,8).equals(pngHead),'invalid input PNG');
  const chunks=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  for(let i=8;i+12<=raw.length;) {
    const b=i+12+raw.readUInt32BE(i);
    need(b<=raw.length&&chunks.has(raw.toString('ascii',i+4,i+8)),'unsupported PNG chunk');
    i=b;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data,bytes:raw.length,mimeType:'image/png'},480); }
  catch(e) {need(false,'cannot decode image: '+e.message);}
  if(im.channels===3) return im.px;
  const rgb=Buffer.alloc(w*h*3);
  for(let i=0,j=0;i<rgb.length;i+=3,j+=4) im.px.copy(rgb,i,j,j+3);
  return rgb;
}
function read(raw,s,need) {
  const v=record(raw,['width','height','encoding','pairs','controls','region','minBuildSpan','minCheckSpan',
    'tol8','checkTol8','controlTol8','minAlpha'],need,'spec');
  const {width:w,height:h,encoding,minBuildSpan=.23,minCheckSpan=.13,tol8=3,checkTol8=5,controlTol8=3,minAlpha=.035}=v;
  need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPixels&&(encoding==='linear8'||encoding==='srgb8'),
    'use a declared linear8 or srgb8 raster 8–480 pixels on each side and at most 76800 pixels');
  need(num(minBuildSpan,.05,.95)&&num(minCheckSpan,.04,.95)&&int(tol8,0,12)&&int(checkTol8,0,16)&&int(controlTol8,0,12)&&
    num(minAlpha,.01,.2),'invalid tolerance, alpha guard, or backdrop span');
  function border(input,min,wher) {
    const q=list(input,4,4,need,wher);
    need(q.every((x,i)=>int(x,0,i%2?h:w))&&q[0]<q[2]&&q[1]<q[3]&&area(q)>=min,'invalid '+wher);
    return q;
  }
  const controls=list(v.controls,1,3,need,'controls').map(q=>border(q,16,'control')),
    region=v.region===undefined?[0,0,w,h]:border(v.region,1,'region');
  const ids=new Set(), budget={left:maxText};
  const pairs=list(v.pairs,3,5,need,'paired shots').map(q=>{
    const f=record(q,['id','role','background','subject'],need,'pair');
    need(id(f.id)&&!ids.has(f.id)&&(f.role==='build'||f.role==='check'),'use distinct build/check pair IDs');
    ids.add(f.id);
    const bg=fetchSource(f.background,w,h,s,need,budget),fg=fetchSource(f.subject,w,h,s,need,budget);
    return {id:f.id,role:f.role,bg,fg,identity:createHash('sha256').update(bg).digest('hex')};
  });
  const a=pairs.filter(p=>p.role==='build'),b=pairs.filter(p=>p.role==='check');
  need(int(a.length,2,3)&&int(b.length,1,2),'use 2–3 build pairs and 1–2 withheld check pairs');
  return {w,h,encoding,controls,region,minBuildSpan,minCheckSpan,tol8,checkTol8,controlTol8,minAlpha,
    table:encoding==='srgb8'?srgb8:linear8,code:encoding==='srgb8'?s8:x=>Math.round(clamp(x,0,1)*255),pairs,a,b};
}

function control(p,rect) {
  const [l,t,r,b]=rect,n=area(rect), sums=[0,0,0], sq=[0,0,0];
  let worst=0, changed=0;
  for(let y=t;y<b;y++)for(let x=l;x<r;x++) {
    const i=(y*p.w+x)*3,ref=p.pairs[0].bg;
    let err=0;
    for(let c=0;c<3;c++) {
      const t=ref[i+c];
      sums[c]+=t;sq[c]+=t*t;
      for(const row of p.pairs) {
        err=Math.max(err,Math.abs(row.fg[i+c]-t),Math.abs(row.bg[i+c]-t),Math.abs(row.fg[i+c]-row.bg[i+c]));
      }
    }
    if(err>p.controlTol8) changed++;
    worst=Math.max(worst,err);
  }
  const texture=Math.sqrt(Math.max(0,
    sq.reduce((a,x,c)=>a+x/n-(sums[c]/n)**2,0)/3));
  return {rect:[...rect],texture8:round(texture),changed,pixels:n,maxError8:worst,
    state:texture<6?'weak_texture':changed?'drift':'within'};
}

function solvePixel(p,index) {
  const color=(row,k)=>[p.table[row[k][index]],p.table[row[k][index+1]],p.table[row[k][index+2]]];
  const a=p.a.map(r=>({bg:color(r,'bg'),fg:color(r,'fg')}));
  const held=p.b.map(r=>({bg:color(r,'bg'),fg:color(r,'fg')}));
  const n=a.length;
  let maxSpan=0;
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)
    maxSpan=Math.max(maxSpan,span(a[i].bg,a[j].bg));
  if(maxSpan<p.minBuildSpan) return {kind:2};
  const b=a[0].bg.map((_,c)=>a.reduce((z,r)=>z+r.bg[c],0)/n);
  const q=a[0].fg.map((_,c)=>a.reduce((z,r)=>z+r.fg[c],0)/n);
  let varB=0,cov=0;
  for(const x of a) for(let c=0;c<3;c++) {
    const d=x.bg[c]-b[c]; varB+=d*d; cov+=d*(x.fg[c]-q[c]);
  }
  const estimate=1-cov/varB;
  if(estimate<-.02||estimate>1.02) return {kind:3};
  const alpha=clamp(estimate,0,1), opacity=Math.round(alpha*255);
  if(opacity>0&&alpha<p.minAlpha) return {kind:4};
  const fg=opacity===0?[0,0,0]:q.map((v,c)=>(v-(1-alpha)*b[c])/alpha);
  if(fg.some(x=>x<-.045||x>1.045)) return {kind:3};
  const color8=fg.map(s8), t=opacity/255, coarse=color8.map(x=>srgb8[x]);
  // Judge what the encoded 8-bit matte actually reproduces, not an
  // unquantized intermediate with extra numerical degrees of freedom.
  function error(rows) {
    return Math.max(...rows.flatMap(r=>r.fg.map((f,c)=>
      Math.abs(p.code(f)-p.code(t*coarse[c]+(1-t)*r.bg[c])))));
  }
  if(error(a)>p.tol8) return {kind:5};
  if(!held.some(r=>a.every(x=>span(x.bg,r.bg)>=p.minCheckSpan))) return {kind:6};
  if(error(held)>p.checkTol8) return {kind:7};
  return {kind:opacity?1:0,rgba:[...color8,opacity]};
}

function assemble(p) {
  const [l,t,r,b]=p.region,w=r-l,h=b-t, counts=Object.fromEntries(classes.map(k=>[k,0]));
  const matte=Buffer.alloc(w*h*4), map=Buffer.alloc(w*h*3), support=new Uint8Array(w*h), opaque=new Uint8Array(w*h);
  for(let y=t,i=0;y<b;y++) for(let x=l;x<r;x++,i++) {
    const {kind,rgba}=solvePixel(p,(y*p.w+x)*3);
    counts[classes[kind]]++;
    if(rgba) {
      support[i]=1;
      opaque[i]=rgba[3];
      for(let c=0;c<4;c++) matte[i*4+c]=rgba[c];
    }
    for(let c=0;c<3;c++) map[i*3+c]=palette[kind][c];
  }
  return {w,h,matte,map,support,opaque,counts,supported:counts.clear+counts.matte};
}

export function install({GtaError,E,s}) {
  const keep=new WeakMap(), fallback={};
  const need=(ok,why)=>{if(!ok) throw new GtaError('dualMatte: '+why);};
  const session=()=>E?.als?.getStore()??fallback;
  const fits=values=>s.images.length+values.length<=maxImages&&
    s.images.reduce((n,x)=>n+(x.data?.length??0),0)+values.reduce((n,x)=>n+x.length,0)<=maxOutput;
  const attach=(data,note)=>{
    s.images.push({data,mimeType:'image/png',via:'supplied-dual-matte',note});return s.images.length;
  };
  function solve(raw) {
    need(Array.isArray(s.images),'image attachments unavailable');
    const p=read(raw,s,need), row={
      ...meta(),state:'blocked',image:null,maskImage:null,counts:Object.fromEntries(classes.map(k=>[k,0])),
      region:[...p.region],controls:[],issues:[],supported:0,
      limits:'Numerical scalar-alpha model over authored aligned backdrops only. A matching re-composite is not a silhouette, registration, transparency type or game evidence claim.',
    };
    if(new Set(p.pairs.map(f=>f.identity)).size!==p.pairs.length) return {...row,issues:['repeated_backdrop']};
    row.controls=p.controls.map(b=>control(p,b));
    if(row.controls.some(c=>c.state!=='within'))
      return {...row,issues:[...new Set(row.controls.filter(c=>c.state!=='within').map(c=>'control_'+c.state))]};
    const m=assemble(p), full=m.w*m.h;
    row.counts={...m.counts};row.supported=m.supported;
    row.state=m.supported===full?'complete':m.supported?'partial':'blocked';
    row.legend=Object.fromEntries(classes.map((k,i)=>[k,'#'+colors[i]]));
    const a=m.supported?png(m.w,m.h,m.matte,4):null, b=png(m.w,m.h,m.map,3);
    if(fits([a,b].filter(Boolean))) {
      if(a) row.image=attach(a,'Straight-alpha candidate. Both unknown and clear are transparent; consult the separate evidence mask.');
      row.maskImage=attach(b,'Per-pixel matte evidence classification. Unknown pixels are not accepted alpha.');
    } else row.issues.push('attachment_budget');
    if(!m.supported) row.issues.push('no_supported_pixels');
    keep.set(row,{p:{w:p.w,h:p.h,region:p.region,table:p.table},m,session:session()});
    return row;
  }

  function composite(original,src) {
    const receipt=keep.get(original);
    need(receipt&&receipt.session===session()&&receipt.m.supported,'keep the original supported matte in this script');
    const {p,m}=receipt, bg=fetchSource(src,p.w,p.h,s,need,{left:maxText});
    const [l,t,r,b]=p.region, rgb=Buffer.alloc(m.w*m.h*4);
    for(let y=t,i=0;y<b;y++) for(let x=l;x<r;x++,i++) {
      if(!m.support[i]) continue;
      const to=i*4,from=(y*p.w+x)*3,a=m.opaque[i]/255;
      for(let c=0;c<3;c++) rgb[to+c]=s8(a*srgb8[m.matte[to+c]]+(1-a)*p.table[bg[from+c]]);
      rgb[to+3]=255;
    }
    const data=png(m.w,m.h,rgb,4), ready=fits([data]);
    return {...meta(),state:ready?'rendered':'not_attached',supported:m.supported,
      unknown:m.w*m.h-m.supported,image:ready?attach(data,'Modeled linear-light composite from supplied inputs; unsupported regions remain transparent.'):null};
  }

  return {globals:{dualMatte:{solve,composite}}};
}
