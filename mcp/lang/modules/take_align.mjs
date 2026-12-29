// Register independently supplied repeat-take raster crops; no capture or semantic inference.
import { isProxy } from 'node:util/types';
import { crc32,deflateSync } from 'node:zlib';

const tags=['image registration','repeat take','pixel diff','continuity','affine','held-out verification','diagnostic image'];
const meta={source:'supplied-repeat-stills',semanticVerdict:null,liveVerified:null,executed:false};
const limits='Caller-marked same-plane controls and RGB8 code differences only. Alignment does not verify identities, 3D geometry, semantic visibility, exposure, or timing.';
export const api=[{
  name:'takeAlign.plan',tags,
  sig:'takeAlign.plan({size,candidateSize?,target,controls,anchors,mode="similarity",fitTolPx?,checkTolPx?,threshold8?,minCoverage?,maxControlFraction?})',
  returns:'{state:"aligned"|"blocked",mode,transform,hull,fit,holdout,semanticVerdict:null}',
  summary:'Offline. Fit off-target supplied points, verify unrelated holdouts, and establish the supported region for a controlled RGB comparison. Never register the measured target or silently switch model.',
  example:'return takeAlign.plan({size:[64,64],target:[22,22,42,42],controls:[[12,12,16,16]],anchors:[{id:"a",ref:[4,4],take:[6,5],use:"fit"},{id:"b",ref:[56,4],take:[58,5],use:"fit"},{id:"c",ref:[56,56],take:[58,57],use:"fit"},{id:"d",ref:[4,56],take:[6,57],use:"fit"},{id:"left",ref:[18,30],take:[20,31],use:"check"},{id:"right",ref:[46,32],take:[48,33],use:"check"}]})',
},{
  name:'takeAlign.compare',tags,
  sig:'takeAlign.compare(originalAlignment, referenceRGB8Base64, candidateRGB8Base64)',
  returns:'{state:"compared"|"blocked",target?,controls,changedFraction?,semanticVerdict:null}',
  summary:'Offline. Compare RGB8 pixel codes after a verified same-plane warp. Refuse missing coverage or drifting controls. Return measurable change, not object identity or video timing. The CLI tools/post/compare-take-stills.mjs reads local PNGs and writes a real heatmap.',
  example:'return takeAlign.compare(alignment, refBase64, takeBase64)',
}];
const eps=1e-8,maxPixels=2100000;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x);
const area=r=>(r[2]-r[0])*(r[3]-r[1]);
const overlap=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const mean=(rows,key)=>[0,1].map(i=>rows.reduce((s,a)=>s+a[key][i],0)/rows.length);
const eig=(a,b,c)=>{const d=Math.hypot(a-c,2*b);return [(a+c-d)/2,(a+c+d)/2];};
const rounded=x=>+x.toFixed(7)||0;
const pair=(m,p)=>[m[0][0]*p[0]+m[0][1]*p[1]+m[0][2],m[1][0]*p[0]+m[1][1]*p[1]+m[1][2]];

function copy(input,need) {
  let left=1200;
  function get(x,depth) {
    need(--left>0&&depth<=7,'exceeded plain-data budget');
    if(typeof x==='string'||typeof x==='number'||typeof x==='boolean') return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x),pr=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||pr===null||!isProxy(pr)&&Object.getPrototypeOf(pr)===null,'expected plain records');
    if(arr) need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=24,'expected a dense bounded array');
    const o=arr?[]:Object.create(null);
    keys.forEach((k,i)=>{
      need(typeof k==='string'&&k.length<=32&&(!arr||k===String(i)),'unexpected key');
      const p=Object.getOwnPropertyDescriptor(x,k);
      need(p.enumerable&&'value' in p,'only own values, not accessors');
      o[k]=get(p.value,depth+1);
    });
    return o;
  }
  return get(input,0);
}

function hull(points) {
  const sorted=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const chain=xs=>{const out=[];for(const x of xs){while(out.length>=2&&cross(out.at(-2),out.at(-1),x)<=eps) out.pop();out.push(x);}return out.slice(0,-1);};
  return [...chain(sorted),...chain([...sorted].reverse())];
}
const inside=(h,p)=>h.every((v,i)=>cross(v,h[(i+1)%h.length],p)>=-eps);

function solve(rows,mode) {
  const a=mean(rows,'ref'),b=mean(rows,'take');
  let xx=0,xy=0,yy=0,xu=0,yu=0,xv=0,yv=0;
  for(const w of rows) {
    const x=w.ref[0]-a[0],y=w.ref[1]-a[1],u=w.take[0]-b[0],v=w.take[1]-b[1];
    xx+=x*x;xy+=x*y;yy+=y*y;xu+=x*u;yu+=y*u;xv+=x*v;yv+=y*v;
  }
  const [lo,hi]=eig(xx,xy,yy),aspect=hi>0?lo/hi:0;
  if(lo<rows.length*4||aspect<.035) return {reason:'weak off-target anchor spread',minimumVariance:lo/rows.length};
  let A;
  if(mode==='similarity') {
    const u=(xu+yv)/(xx+yy),v=(xv-yu)/(xx+yy);
    A=[[u,-v],[v,u]];
  } else {
    const d=xx*yy-xy*xy;
    A=[[(yy*xu-xy*yu)/d,(xx*yu-xy*xu)/d],[(yy*xv-xy*yv)/d,(xx*yv-xy*xv)/d]];
  }
  const d=A[0][0]*A[1][1]-A[0][1]*A[1][0],col0=A.map(x=>x[0]),col1=A.map(x=>x[1]);
  const gram=(x,y)=>x[0]*y[0]+x[1]*y[1];
  const scales=eig(gram(col0,col0),gram(col0,col1),gram(col1,col1)).map(Math.sqrt);
  if(d<=0||scales[0]<.65||scales[1]>1.45||scales[1]/scales[0]>1.5)
    return {reason:'warp flips, scales or shears beyond the controlled comparison bounds',scales,determinant:d};
  return {transform:A.map(([u,v],i)=>[u,v,b[i]-u*a[0]-v*a[1]]),scales,determinant:d};
}

const header=Buffer.from('89504e470d0a1a0a','hex');
function chunk(kind,b) {
  const data=Buffer.concat([Buffer.from(kind),b]),a=Buffer.alloc(4),c=Buffer.alloc(4);
  a.writeUInt32BE(b.length);c.writeUInt32BE(crc32(data));
  return Buffer.concat([a,data,c]);
}
function png(width,height,rgb) {
  const a=Buffer.alloc(13),row=width*3,scan=Buffer.alloc((row+1)*height);
  a.writeUInt32BE(width,0);a.writeUInt32BE(height,4);a[8]=8;a[9]=2;
  for(let y=0;y<height;y++) rgb.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([header,chunk('IHDR',a),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function candidatePixel(bytes,w,h,u,v) {
  if(u< -eps||v< -eps||u>w-1+eps||v>h-1+eps) return null;
  u=Math.max(0,Math.min(w-1,u));v=Math.max(0,Math.min(h-1,v));
  const x=Math.floor(u),y=Math.floor(v),p=u-x,q=v-y,x2=Math.min(x+1,w-1),y2=Math.min(y+1,h-1);
  const a=3*(y*w+x),b=3*(y*w+x2),c=3*(y2*w+x),d=3*(y2*w+x2);
  return [0,1,2].map(i=>(bytes[a+i]*(1-p)+bytes[b+i]*p)*(1-q)+(bytes[c+i]*(1-p)+bytes[d+i]*p)*q);
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('takeAlign: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(x=>ks.includes(x)),'invalid '+label+' fields');
  const dim=s=>Array.isArray(s)&&s.length===2&&s.every(x=>int(x,8,1920))&&s[0]*s[1]<=maxPixels;
  const point=(p,s)=>Array.isArray(p)&&p.length===2&&p.every((x,i)=>finite(x,0,s[i]-1));

  function plan(input) {
    const d=copy(input,need);
    fields(d,['size','candidateSize','target','controls','anchors','mode','fitTolPx','checkTolPx','threshold8','minCoverage','maxControlFraction'],'alignment');
    const {size,candidateSize=size,target,controls,anchors,mode='similarity',fitTolPx=.5,
      checkTolPx=.75,threshold8=12,minCoverage=.95,maxControlFraction=.02}=d;
    need(dim(size)&&dim(candidateSize)&&['similarity','affine'].includes(mode),'invalid raster dimensions or warp model');
    need(finite(fitTolPx,.05,4)&&finite(checkTolPx,.05,4)&&finite(threshold8,1,128)&&finite(minCoverage,.5,1)&&
      finite(maxControlFraction,0,.2),'invalid tolerance, coverage or pixel threshold');
    const rect=(a,n)=>Array.isArray(a)&&a.length===4&&a.every((x,i)=>int(x,0,size[i%2]))&&
      a[0]<a[2]&&a[1]<a[3]&&area(a)>=16&&area(a)<=n;
    need(rect(target,250000)&&Array.isArray(controls)&&int(controls.length,1,3)&&
      controls.every((r,i)=>rect(r,50000)&&!overlap(r,target)&&!controls.slice(0,i).some(q=>overlap(q,r))),
      'require a bounded target and one to three non-overlapping off-target control rectangles');
    need(Array.isArray(anchors)&&int(anchors.length,6,16),'require 6–16 marked point pairs');
    const rows=[],ids=new Set();
    for(const a of anchors) {
      fields(a,['id','ref','take','use'],'anchor');
      need(named(a.id)&&!ids.has(a.id)&&['fit','check'].includes(a.use)&&point(a.ref,size)&&point(a.take,candidateSize),
        'invalid anchor identity, coordinates or role');
      const [x,y]=a.ref;
      need(x<target[0]-1||x>target[2]+1||y<target[1]-1||y>target[3]+1,'anchoring within the measured target or its border is not allowed');
      need(rows.every(k=>distance(k.ref,a.ref)>=2&&distance(k.take,a.take)>=2),'anchor pairs need independent distinct points');
      ids.add(a.id);rows.push(a);
    }
    const fit=rows.filter(x=>x.use==='fit'),hold=rows.filter(x=>x.use==='check');
    need(fit.length>=4&&hold.length>=2,'require four fit points and two independent holdouts');
    const h=hull(fit.map(x=>x.ref)),m=solve(fit,mode);
    const base={...meta,mode,size,candidateSize,fitTolPx,checkTolPx,threshold8,minCoverage,maxControlFraction,limits};
    const block=(reason,diagnostic)=>({...base,state:'blocked',reason,diagnostic});
    if(m.reason) return block(m.reason,m);
    if(hold.some(x=>!inside(h,x.ref))) return block('holdout outside fitted support',{ids:hold.filter(x=>!inside(h,x.ref)).map(x=>x.id)});
    const error=(a,t)=>a.map(w=>{
      const observed=pair(m.transform,w.ref),e=distance(observed,w.take);
      return {id:w.id,residualPx:rounded(e),state:e<=t?'within':'outside'};
    });
    const training=error(fit,fitTolPx),checking=error(hold,checkTolPx);
    if([...training,...checking].some(x=>x.state==='outside'))
      return block('marked alignment exceeds a fit or independent holdout tolerance',{fit:training,holdout:checking});
    const result={...base,state:'aligned',transform:m.transform.map(r=>r.map(rounded)),hull:structuredClone(h),
      fit:training,holdout:checking,scales:m.scales.map(rounded)};
    plans.set(result,{size,candidateSize,target,controls,h,m:m.transform,threshold8,minCoverage,maxControlFraction});
    return result;
  }

  function stored(o) {const x=plans.get(o);need(x,'use the original aligned take from this run');return x;}
  function canonical(s,n) {
    need(typeof s==='string'&&s.length===4*Math.ceil(n/3),'supply bounded canonical RGB8 base64 for the declared raster');
    const b=Buffer.from(s,'base64');
    need(b.length===n&&b.toString('base64')===s,'RGB8 byte count or canonical encoding does not match');
    return b;
  }
  function evaluate(original,ref,take,heatmap=false) {
    const p=stored(original),[w,h]=p.size,[u,v]=p.candidateSize;
    need(Buffer.isBuffer(ref)&&ref.length===3*w*h&&Buffer.isBuffer(take)&&take.length===3*u*v,'RGB8 raster byte count differs from the declared size');
    const bounds=p.target,cols=bounds[2]-bounds[0],rows=bounds[3]-bounds[1];
    function scan(r,graphic=null) {
      let supported=0,changed=0,sum=0,worst=0;
      for(let y=r[1];y<r[3];y++) for(let x=r[0];x<r[2];x++) {
        const color=inside(p.h,[x,y])?candidatePixel(take,u,v,...pair(p.m,[x,y])):null;
        const i=3*(y*w+x),j=3*((y-r[1])*(r[2]-r[0])+x-r[0]);
        if(!color) {if(graphic) graphic.set([55,33,125],j);continue;}
        supported++;
        const err=Math.max(...color.map((q,ch)=>Math.abs(q-ref[i+ch]))),change=err>=p.threshold8;
        changed+=Number(change);sum+=err;worst=Math.max(worst,err);
        if(graphic) {
          const gray=Math.round((ref[i]*.21+ref[i+1]*.72+ref[i+2]*.07)*.5);
          graphic.set(change?[255,Math.round(95+err*.36),32]:[gray,gray,gray],j);
        }
      }
      return {region:[...r],pixels:area(r),supported,unsupported:area(r)-supported,coverage:supported/area(r),
        changedPixels:changed,changedFraction:supported?changed/supported:null,
        meanMaxChannelDelta8:supported?rounded(sum/supported):null,maxChannelDelta8:supported?rounded(worst):null};
    }
    const controls=p.controls.map(r=>scan(r));
    const base={...meta,controls,rasterIdentical:ref.equals(take),threshold8:p.threshold8,minCoverage:p.minCoverage,maxControlFraction:p.maxControlFraction,limits};
    if(controls.some(x=>x.coverage<p.minCoverage||x.changedFraction>p.maxControlFraction))
      return {report:{...base,state:'blocked',reason:'off-target pixel control drift or missing support'},image:null};
    const pixels=heatmap?Buffer.alloc(cols*rows*3):null;
    const target=scan(bounds,pixels);
    if(target.coverage<p.minCoverage) return {report:{...base,state:'blocked',reason:'target lies outside verified alignment or readable raster',
      target:{region:target.region,coverage:target.coverage,unsupported:target.unsupported}},image:null};
    const image=pixels?png(cols,rows,pixels):null;
    return {report:{...base,state:'compared',target,changedFraction:target.changedFraction,
      heatmap:image?{width:cols,height:rows,legend:{amber:'changed',blue:'unsupported',gray:'below threshold'}}:null},image};
  }
  function compare(o,r,t) {
    const p=stored(o);
    return evaluate(o,canonical(r,p.size[0]*p.size[1]*3),canonical(t,p.candidateSize[0]*p.candidateSize[1]*3)).report;
  }
  return {globals:{takeAlign:{plan,compare}},evaluate};
}
