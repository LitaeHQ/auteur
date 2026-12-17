// Offline perspective insert into supplied pixels. This cannot identify
// a screen, calibrate a game camera, or infer a foreground mask.
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';
import { decodeStill } from './capture.mjs';

const ex=`const p=planarInsert.fit({
  frame:[160,100],texture:[32,24],
  corners:[[18,18],[130,28],[120,78],[24,84]],
  witnesses:[{id:"centre-cross",uv:[.5,.5],pixel:[79.6377358,53.3396226]}],
  tolerancePx:2
});`;
const tags=['planar insert','perspective warp','homography','sign replacement','texture composite','occlusion','offline','VFX'];
export const api=[{
  name:'planarInsert.fit',sig:'planarInsert.fit({frame,texture,corners,witnesses,tolerancePx=1})',tags,
  returns:'{state,reason,witnesses,visualConfirmed:null,executed:false}',
  required:['state','reason','witnesses','visualConfirmed','executed'],
  summary:'Offline solve a projective mapping from texture UV to four ordered frame-pixel landmarks. Require 1–8 separate witness correspondences in the texture interior. Folded, grazing, weak or contradicted maps block. No image tracking, 3D solve, game edit or physical appearance. See docs/planar-insert.md.',
  example:ex+'\nreturn p',
},{
  name:'planarInsert.render',sig:'planarInsert.render(original,{base,texture,protect8?,soft?,subsamples=2})',tags,
  returns:'{state, image, maskImage, counts, visualConfirmed:null, executed:false}',
  required:['state','image','maskImage','counts','visualConfirmed','executed'],
  summary:'Render a perspective-mapped texture into supplied aligned sRGB pixels using premultiplied linear-light filtering. Optional binary protect8 preserves foreground exactly. Soft protection needs separately supplied old clean background and alpha; inconsistent pixels preserve originals and appear in a diagnostic mask. No files loaded, camera, tracking, matte inference or gameplay. Emits actual synthetic PNGs.',
  example:'return planarInsert.render(p,{base:{rgb8:originalRGB},texture:{rgba8:titleRGBA},protect8:foregroundBinaryMask})',
}];

const meta=()=>({source:'supplied-planar-pixels',visualConfirmed:null,executed:false});
const maxText=5*1024*1024,maxImages=12,maxBytes=8*1024*1024,eps=1e-10;
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x);
const round=x=>Number(x.toFixed(7))||0, clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const cornerUV=[[0,0],[1,0],[1,1],[0,1]];
const pngHead=Buffer.from('89504e470d0a1a0a','hex');
const classes=['outside','transparent','inserted','protected','inconsistent'];
const css=['374452','62717b','2cd49d','b497eb','e2a138'];
const palette=css.map(s=>[...Buffer.from(s,'hex')]);
const srgbLin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const linSrgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const table=Float64Array.from({length:256},(_,c)=>srgbLin(c/255));
const s8=x=>Math.round(255*clamp(linSrgb(x),0,1));

function record(x,keys,need,where) {
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(x);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+where);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(x)) {
    const desc=Object.getOwnPropertyDescriptor(x,k);
    need(typeof k==='string'&&keys.includes(k)&&desc.enumerable&&Object.hasOwn(desc,'value'),'unexpected '+where+' field');
    out[k]=desc.value;
  }
  return out;
}
function list(x,min,max,need,where) {
  need(!isProxy(x)&&Array.isArray(x)&&int(x.length,min,max),'invalid '+where+' length');
  const keys=Reflect.ownKeys(x);
  need(keys.pop()==='length'&&keys.length===x.length,'use dense '+where+' arrays');
  return keys.map((k,i)=>{
    const a=Object.getOwnPropertyDescriptor(x,k);
    need(k===String(i)&&a.enumerable&&Object.hasOwn(a,'value'),'unexpected '+where+' element');
    return a.value;
  });
}

function gaussian(rows) {
  const M=rows.map(r=>[...r]), n=M.length, minima=[];
  for(let i=0;i<n;i++) {
    let pick=i;
    for(let j=i+1;j<n;j++) if(Math.abs(M[j][i])>Math.abs(M[pick][i])) pick=j;
    [M[i],M[pick]]=[M[pick],M[i]];
    const p=M[i][i];
    if(Math.abs(p)<1e-7) return null;
    minima.push(Math.abs(p));
    for(let k=i;k<=n;k++) M[i][k]/=p;
    for(let j=0;j<n;j++) if(j!==i) {
      const q=M[j][i];
      for(let k=i;k<=n;k++) M[j][k]-=q*M[i][k];
    }
  }
  return {x:M.map(r=>r[n]),minPivot:Math.min(...minima)};
}
function determinant(m) {
  const [a,b,c,d,e,f,g,h,i]=m;
  return a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);
}
function inverse(m) {
  const [a,b,c,d,e,f,g,h,i]=m, dt=determinant(m);
  if(Math.abs(dt)<1e-8) return null;
  return [e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d].map(x=>x/dt);
}
function apply(m,u,v) {
  const z=m[6]*u+m[7]*v+m[8];
  if(Math.abs(z)<eps) return null;
  return [(m[0]*u+m[1]*v+m[2])/z,(m[3]*u+m[4]*v+m[5])/z];
}
const det=(a,b,c)=>(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);

function fitSpec(input,need) {
  const v=record(input,['frame','texture','corners','witnesses','tolerancePx'],need,'fit');
  const f=list(v.frame,2,2,need,'frame'), t=list(v.texture,2,2,need,'texture'),
    {tolerancePx=1}=v;
  need(f.every(n=>int(n,16,480))&&f[0]*f[1]<=76800&&t.every(n=>int(n,2,480))&&t[0]*t[1]<=76800&&
    num(tolerancePx,.15,5),'bad frame, texture or tolerance');
  const px=(q,what)=>{
    const a=list(q,2,2,need,what);
    need(a.every((v,i)=>num(v,0,f[i])),'invalid frame coordinate in '+what);
    return a;
  };
  const corners=list(v.corners,4,4,need,'corners').map(q=>px(q,'corner'));
  const witnesses=list(v.witnesses,1,8,need,'witnesses').map(q=>{
    const a=record(q,['id','uv','pixel'],need,'witness');
    const uv=list(a.uv,2,2,need,'UV');
    need(id(a.id)&&uv.every(c=>num(c,.02,.98)),'use an interior witness mark and ID');
    return {id:a.id,uv,pixel:px(a.pixel,'witness')};
  });
  need(new Set(witnesses.map(x=>x.id)).size===witnesses.length&&
    new Set(witnesses.map(x=>x.uv.join(','))).size===witnesses.length&&
    new Set(witnesses.map(x=>x.pixel.join(','))).size===witnesses.length,'repeat witness marks do not count as separate checks');
  return {f,t,corners,witnesses,tolerancePx};
}

function solve(p) {
  const result={...meta(),state:'blocked',reason:null,witnesses:[]}, c=p.corners;
  if(c.some((a,i)=>d(a,c[(i+1)%4])<2 || det(a,c[(i+1)%4],c[(i+2)%4])<2))
    return {...result,reason:'folded_or_degenerate_quad'};
  const r=[];
  for(let i=0;i<4;i++) {
    const [u,v]=cornerUV[i], [x,y]=c[i].map((n,j)=>n/p.f[j]);
    r.push([u,v,1,0,0,0,-u*x,-v*x,x],[0,0,0,u,v,1,-u*y,-v*y,y]);
  }
  const q=gaussian(r);
  if(!q) return {...result,reason:'unstable_fit'};
  const H=[...q.x,1], inv=inverse(H);
  const z=cornerUV.map(([u,v])=>H[6]*u+H[7]*v+1);
  if(!inv||Math.min(...z)<.008||Math.max(...z)/Math.min(...z)>100)
    return {...result,reason:'grazing_map'};
  const predicted=(u,v)=>apply(H,u,v)?.map((x,i)=>x*p.f[i]);
  if(c.some((value,i)=>d(value,predicted(...cornerUV[i]))>1e-5))
    return {...result,reason:'round_trip_corner_error'};
  const witnesses=p.witnesses.map(w=>{
    const at=predicted(...w.uv), error=d(at,w.pixel);
    return {id:w.id,ok:error<=p.tolerancePx+eps,errorPx:round(error),projected:at.map(round)};
  });
  if(witnesses.some(w=>!w.ok)) return {...result,reason:'witness_mismatch',witnesses};
  return {...result,state:'fitted',witnesses,minPivot:round(q.minPivot),map:H.map(round),privateInverse:inv,privateMap:H};
}

// Shared exact fit for other authored or decoded planar witnesses. Keeps
// the existing four-corner solver and independent holdouts; does not
// attach or access pixels.
export function witnessedPlanarCoordinates(input,GtaError=Error) {
  const need=(v,why)=>{if(!v)throw new GtaError('planar coordinates: '+why);},p=fitSpec(input,need),q=solve(p);
  if(q.state!=='fitted')return q;
  const {privateInverse,privateMap,...report}=q;
  return {...report,unproject:([x,y])=>apply(privateInverse,x/p.f[0],y/p.f[1])};
}

function parseB64(value,need,budget) {
  need(typeof value==='string'&&value.length&&value.length%4===0&&(budget.left-=value.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(value),
    'invalid base64 or total image byte budget exceeded');
  const b=Buffer.from(value,'base64');
  need(b.toString('base64')===value,'noncanonical base64');
  return b;
}
function raster(src,w,h,alpha,s,need,budget) {
  const v=record(src,alpha?['rgb8','rgba8','image','png']:['rgb8','image','png'],need,'raster');
  const ks=Object.keys(v);
  need(ks.length===1,'supply exactly one raster encoding');
  const k=ks[0];
  need(k!=='image'||int(v.image,1,s.images.length)&&s.images[v.image-1]?.mimeType==='image/png',
    'invalid same-script PNG attachment');
  const data=k==='image'?s.images[v.image-1].data:v[k], raw=parseB64(data,need,budget);
  if(k==='rgb8'||k==='rgba8') {
    const c=k==='rgba8'?4:3;
    need(raw.length===w*h*c,'raw channels do not match the specified dimensions');
    return {raw,c};
  }
  need(raw.subarray(0,8).equals(pngHead),'invalid input PNG');
  const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  for(let i=8;i+12<=raw.length;) {
    const next=i+12+raw.readUInt32BE(i);
    need(next<=raw.length&&allowed.has(raw.toString('ascii',i+4,i+8)),'unsupported PNG chunk');
    i=next;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data,bytes:raw.length,mimeType:'image/png'},480); }
  catch(e) {need(false,'cannot decode image: '+e.message);}
  return {raw:im.px,c:im.channels};
}

function filter(tex,w,h,u,v,sum,factor) {
  const x=clamp(u*w-.5,0,w-1),y=clamp(v*h-.5,0,h-1),a=Math.floor(x),b=Math.floor(y),fx=x-a,fy=y-b;
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++) {
    const i=(Math.min(h-1,b+dy)*w+Math.min(w-1,a+dx))*tex.c;
    const opacity=tex.c===4?tex.raw[i+3]/255:1;
    const alpha=(dx?fx:1-fx)*(dy?fy:1-fy)*opacity*factor;
    for(let c=0;c<3;c++) sum[c]+=alpha*table[tex.raw[i+c]];
    sum[3]+=alpha;
  }
}
function chunk(type,data) {
  const b=Buffer.alloc(12+data.length);
  b.writeUInt32BE(data.length);b.write(type,4,4,'ascii');data.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,data,c) {
  const stride=w*c+1,rows=Buffer.alloc(stride*h), ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=c===4?6:2;
  for(let y=0;y<h;y++) data.copy(rows,y*stride+1,y*w*c,(y+1)*w*c);
  return Buffer.concat([pngHead,chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

function draw(p,m,src,need,s) {
  const v=record(src,['base','texture','protect8','soft','subsamples'],need,'render'),
    {subsamples:k=2}=v, [w,h]=p.f, [tw,th]=p.t, budget={left:maxText};
  need(int(k,1,3)&&!(Object.hasOwn(v,'protect8')&&Object.hasOwn(v,'soft')),'use 1–3 subsamples per axis and only one protection mode');
  const base=raster(v.base,w,h,false,s,need,budget),tex=raster(v.texture,tw,th,true,s,need,budget);
  let protect, soft;
  if(Object.hasOwn(v,'protect8')) {
    protect=parseB64(v.protect8,need,budget);
    need(protect.length===w*h&&protect.every(x=>x===0||x===255),'hard protection must be a full-size binary mask of 0 or 255');
  }
  if(Object.hasOwn(v,'soft')) {
    const rule=record(v.soft,['alpha8','clean','slackLinear'],need,'soft protection');
    const alpha=parseB64(rule.alpha8,need,budget),slack=rule.slackLinear??.012;
    need(alpha.length===w*h&&num(slack,.003,.035),'invalid soft alpha size or linear slack');
    soft={alpha,slack,bg:raster(rule.clean,w,h,false,s,need,budget)};
  }
  return drawDecoded(p,m,base,tex,protect,soft,k);
}
function drawDecoded(p,m,base,tex,protect,soft,k) {
  const [w,h]=p.f,[tw,th]=p.t,statuses=new Uint8Array(w*h);
  const out=Buffer.alloc(w*h*3),diag=Buffer.alloc(w*h*3),counts=Object.fromEntries(classes.map(c=>[c,0])),
    factor=1/(k*k),
    rect=[Math.min(...p.corners.map(q=>q[0])),Math.min(...p.corners.map(q=>q[1])),
      Math.max(...p.corners.map(q=>q[0])),Math.max(...p.corners.map(q=>q[1]))];
  for(let y=0,n=0;y<h;y++)for(let x=0;x<w;x++,n++) {
    const at=n*3,b=n*base.c; for(let c=0;c<3;c++) out[at+c]=base.raw[b+c];
    let status=0;
    if(x+1>rect[0]&&x<rect[2]&&y+1>rect[1]&&y<rect[3]) {
      const sum=[0,0,0,0];
      let coverage=0;
      for(let j=0;j<k;j++)for(let i=0;i<k;i++) {
        const a=apply(m,(x+(i+.5)/k)/w,(y+(j+.5)/k)/h);
        if(!a||a.some(v=>!num(v,0,1))) continue;
        coverage++;
        filter(tex,tw,th,...a,sum,factor);
      }
      if(coverage) {
        if(sum[3]<=eps) status=1;
        else if(protect?.[n]===255||soft?.alpha[n]===255) status=3;
        else if(!soft) {
          status=2;
          for(let c=0;c<3;c++) out[at+c]=s8(sum[c]+(1-sum[3])*table[out[at+c]]);
        } else {
          const a=soft.alpha[n]/255, old=n*soft.bg.c, under=1-a;
          const values=[0,1,2].map(c=>{
            const bg=table[soft.bg.raw[old+c]], observed=table[base.raw[b+c]], foreground=observed-under*bg,
              result=observed+under*(sum[c]-sum[3]*bg);
            return {foreground,result};
          });
          if(values.some(v=>!num(v.foreground,-soft.slack,a+soft.slack)||!num(v.result,-soft.slack,1+soft.slack))) status=4;
          else {status=2;values.forEach((v,c)=>{out[at+c]=s8(clamp(v.result,0,1));});}
        }
      }
    }
    counts[classes[status]]++;statuses[n]=status;
    for(let c=0;c<3;c++) diag[at+c]=palette[status][c];
  }
  return {w,h,out,diag,counts,statuses};
}

// Internal adapter: witness the entire physical surface, then rasterize only
// its explicitly authorized interior. Public planarInsert keeps its old API.
export function prepareScreenInset(input,inset,GtaError=Error) {
  const need=(v,why)=>{if(!v)throw new GtaError('screen inset: '+why);},p=fitSpec(input,need),q=solve(p);
  if(q.state!=='fitted')return q;
  const out=list(inset,4,4,need,'screen inset'),[l,t,r,b]=out;
  need(out.every(x=>num(x,.03,.97))&&r-l>=.08&&b-t>=.08,'invalid inset UV bounds');
  const {privateInverse:M,privateMap:H,...report}=q;
  const corners=cornerUV.map(([u,v])=>apply(H,l+(r-l)*u,t+(b-t)*v).map((x,i)=>x*p.f[i]));
  const m=[...M.slice(0,3).map((x,i)=>(x-l*M[i+6])/(r-l)),
    ...M.slice(3,6).map((x,i)=>(x-t*M[i+6])/(b-t)),...M.slice(6)];
  const projection=(u,v)=>apply(H,l+(r-l)*u,t+(b-t)*v)?.map((x,i)=>x*p.f[i]);
  const unproject=(x,y)=>apply(m,x/p.f[0],y/p.f[1]);
  const shape={...p,corners};
  return {...report,corners,projection,unproject,
    raster:(base,texture,protect,k)=>drawDecoded(shape,m,{raw:base,c:3},{raw:texture,c:3},protect,null,k)};
}

export function install({GtaError,E,s}) {
  const keep=new WeakMap(), fallback={};
  const need=(ok,why)=>{if(!ok) throw new GtaError('planarInsert: '+why);};
  const session=()=>E?.als?.getStore()??fallback;
  function fit(input) {
    const p=fitSpec(input,need), {privateInverse:m,privateMap,...result}=solve(p);
    if(m) keep.set(result,{p,m,session:session()});
    return result;
  }
  function render(original,src) {
    const q=keep.get(original);
    need(q&&q.session===session(),'keep the original witness-accepted map in this script');
    need(Array.isArray(s.images),'image attachments unavailable');
    const d=draw(q.p,q.m,src,need,s), a=png(d.w,d.h,d.out,3), b=png(d.w,d.h,d.diag,3);
    const row={...meta(),state:d.counts.inconsistent?'partial':'composited',image:null,maskImage:null,counts:d.counts,issues:[],
      frame:[d.w,d.h],legend:Object.fromEntries(classes.map((k,i)=>[k,'#'+css[i]])),
      limits:'Supplied pixel alignment, static planar map and foreground mask only. Inconsistent pixels retain the original. No physical or live compositing claim.'};
    if(s.images.length+2>maxImages||s.images.reduce((n,x)=>n+(x.data?.length??0),0)+a.length+b.length>maxBytes)
      return {...row,issues:['attachment_budget']};
    const attach=(data,note)=>{
      s.images.push({data,mimeType:'image/png',via:'supplied-planar-insert',note});return s.images.length;
    };
    row.image=attach(a,'Supplied RGB planar composite. No tracked camera or scene/blend inference.');
    row.maskImage=attach(b,'Placement mask: dark outside, gray transparent, green inserted, purple protected, amber inconsistent.');
    return row;
  }
  return {globals:{planarInsert:{fit,render}}};
}
