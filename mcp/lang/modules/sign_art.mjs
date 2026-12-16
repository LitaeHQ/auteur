// Author an actual sign texture, retaining geometric evidence separately.
// No OCR, installed font, scene edit, light, camera or reading verdict.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';

const tags=['sign art','signage','title card','texture','legibility','projected strokes','authoring','offline'];
const sample=`const p=signArt.plan({
  text:"NORTH HALL",texture:[144,80],minStrokePx:2,minCapPx:12,
  views:[
    {id:"front",frame:[320,200],quad:[[68,58],[250,58],[250,138],[68,138]]},
    {id:"side",frame:[320,200],quad:[[110,54],[240,72],[240,140],[110,160]]}
  ]
});`;
export const api=[{
  name:'signArt.plan',sig:'signArt.plan({text,texture,views,workRect?,maxLines?,align?,foreground?,background?,minStrokePx?,minCapPx?,minContrast?})',tags,
  returns:'{state,reason,lines,scale,views,contrast,legibilityConfirmed:null,executed:false}',
  required:['state','reason','lines','scale','views','legibilityConfirmed','executed'],
  summary:'Offline. Lay out a short uppercase pixel-font sign against supplied planar sign quads. Maximize integer cell scale, try line breaks, and require minimum projected stroke and cap geometry in all supplied views and no overlap with protected regions. Uses exact declared camera quads, not screen capture, OCR, font detection or proof of reading. See docs/sign-art.md.',
  example:sample+'\nreturn p',
},{
  name:'signArt.render',sig:'signArt.render(original)',tags,
  returns:'{state,image,texture,sha256,legibilityConfirmed:null,executed:false}',
  required:['state','image','texture','sha256','legibilityConfirmed','executed'],
  summary:'Attach the exact opaque RGB PNG from the original fitted same-script sign design. Good for a proxy board, graphics plan or an offline planar insert; it does not edit textures in the game or prove the text legible in a real shot.',
  example:sample+'\nreturn signArt.render(p)',
}];

// A single explicit, fixed-width 5x7 uppercase display grid. Hex rows,
// with the high bit of the five visible bits at the left of the glyph.
const bitmap={
  A:'0e 11 11 1f 11 11 11',B:'1e 11 11 1e 11 11 1e',C:'0e 11 10 10 10 11 0e',
  D:'1e 11 11 11 11 11 1e',E:'1f 10 10 1e 10 10 1f',F:'1f 10 10 1e 10 10 10',
  G:'0e 11 10 17 11 11 0e',H:'11 11 11 1f 11 11 11',I:'1f 04 04 04 04 04 1f',
  J:'07 02 02 02 12 12 0c',K:'11 12 14 18 14 12 11',L:'10 10 10 10 10 10 1f',
  M:'11 1b 15 15 11 11 11',N:'11 19 15 13 11 11 11',O:'0e 11 11 11 11 11 0e',
  P:'1e 11 11 1e 10 10 10',Q:'0e 11 11 11 15 12 0d',R:'1e 11 11 1e 14 12 11',
  S:'0f 10 10 0e 01 01 1e',T:'1f 04 04 04 04 04 04',U:'11 11 11 11 11 11 0e',
  V:'11 11 11 11 11 0a 04',W:'11 11 11 15 15 15 0a',X:'11 11 0a 04 0a 11 11',
  Y:'11 11 0a 04 04 04 04',Z:'1f 01 02 04 08 10 1f',
  0:'0e 11 13 15 19 11 0e',1:'04 0c 04 04 04 04 0e',2:'0e 11 01 02 04 08 1f',
  3:'1e 01 01 0e 01 01 1e',4:'02 06 0a 12 1f 02 02',5:'1f 10 10 1e 01 01 1e',
  6:'0e 10 10 1e 11 11 0e',7:'1f 01 02 04 08 08 08',8:'0e 11 11 0e 11 11 0e',
  9:'0e 11 11 0f 01 01 0e',
  '-':'00 00 00 1f 00 00 00','/':'01 01 02 04 08 10 10',
  '.':'00 00 00 00 00 0c 0c',':':'00 0c 0c 00 0c 0c 00',
  '!':'04 04 04 04 04 00 04','?':'0e 11 01 02 04 00 04',
};
const glyphs=new Map(Object.entries(bitmap).map(([k,a])=>[k,a.split(' ').map(row=>parseInt(row,16)).flatMap((mask,y)=>
  Array.from({length:5},(_,x)=>x).filter(x=>mask&(1<<(4-x))).map(x=>[x,y]))]));
const eps=1e-8, maxCells=1100000, maxPictures=12, maxBytes=8*1024*1024;
const pngHead=Buffer.from('89504e470d0a1a0a','hex');
const flag=()=>({source:'supplied-sign-quads',legibilityConfirmed:null,executed:false});
const rec=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,keys)=>rec(v)&&Object.keys(v).every(k=>keys.includes(k));
const arr=(v,a,b)=>Array.isArray(v)&&a<=v.length&&v.length<=b;
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const id=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(x)&&!Object.hasOwn(Object.prototype,x);
const round=x=>Number(x.toFixed(5));
const rgb=(s,need)=>{
  need(typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s),'foreground/background need #RRGGBB colors');
  return [...Buffer.from(s.slice(1),'hex')];
};
const toLinear=c=>c<=10.31475?c/3294.6:((c/255+.055)/1.055)**2.4;
const luma=rgb=>rgb.map(toLinear).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);

function data(x,need) {
  let cap=1700;
  function clone(v,d) {
    need(--cap>=0&&d<=8,'oversized, cyclic or nested input');
    if(Number.isFinite(v)||typeof v==='string'&&v.length<=160) return v;
    need(v!==null&&typeof v==='object'&&!isProxy(v),'use plain JSON only');
    const arr=Array.isArray(v), p=Object.getPrototypeOf(v), keys=Reflect.ownKeys(v);
    need((arr||!p||!isProxy(p)&&Object.getPrototypeOf(p)===null&&
      typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function')&&
      keys.length<=120&&(!arr||keys.length===v.length+1),'invalid collection');
    const out=arr?[]:{};
    for(const k of keys) {
      if(arr&&k==='length')continue;
      const item=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string'&&k.length<=40&&!['__proto__','constructor','prototype'].includes(k)&&
        (!arr||k===String(out.length))&&item.enumerable&&Object.hasOwn(item,'value'),'no hidden or computed inputs');
      out[k]=clone(item.value,d+1);
    }
    return out;
  }
  return clone(x,0);
}

const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const det=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const points=([a,b,c,d])=>[[a,b],[c,b],[c,d],[a,d]];
function rect(v,w,h,whole=false) {
  const N=whole?int:num;
  return arr(v,4,4)&&v.every((n,i)=>N(n,0,i%2?h:w))&&v[0]<v[2]&&v[1]<v[3];
}
function mapFor(c) {
  const [[a,b],[x,y],[u,v],[p,q]]=c;
  const dx1=x-u,dx2=p-u,dy1=y-v,dy2=q-v,sx=a-x+u-p,sy=b-y+v-q;
  const denominator=dx1*dy2-dx2*dy1;
  if(Math.abs(denominator)<eps||c.some((a,i)=>det(a,c[(i+1)%4],c[(i+2)%4])<2)) return null;
  const g=(sx*dy2-dx2*sy)/denominator,h=(dx1*sy-sx*dy1)/denominator;
  const z=[1,1+g,1+h,1+g+h];
  if(Math.min(...z)<.008||Math.max(...z)/Math.min(...z)>100) return null;
  const U=[x-a+g*x,y-b+g*y],V=[p-a+h*p,q-b+h*q];
  return (u,v)=>{const d=1+g*u+h*v;return [(a+U[0]*u+V[0]*v)/d,(b+U[1]*u+V[1]*v)/d];};
}

function parse(x,need) {
  need(fields(x,['text','texture','views','workRect','maxLines','align','foreground','background','minStrokePx','minCapPx','minContrast']),
    'unknown sign field');
  const {text,texture,views,maxLines=3,align='center',foreground='#f2e8c4',background='#183142',
    minStrokePx=1.5,minCapPx=8,minContrast=3}=x;
  need(typeof text==='string'&&text.length<=96&&text.trim()&&[...text.trim()].every(c=>/\s/.test(c)||glyphs.has(c))&&
    /[A-Z0-9]/.test(text),'use short uppercase A–Z, digits and basic punctuation');
  need(arr(texture,2,2)&&texture.every(s=>int(s,24,480))&&texture[0]*texture[1]<=76800&&
    int(maxLines,1,4)&&['center','left','right'].includes(align)&&num(minStrokePx,.5,20)&&num(minCapPx,2,120)&&
    num(minContrast,1,21),'invalid texture or type limits');
  const [w,h]=texture, work=x.workRect??[3,3,w-3,h-3], words=text.trim().split(/\s+/);
  need(rect(work,w,h,true)&&words.length<=16,'bad work rectangle or more than 16 words');
  need(arr(views,1,5)&&views.every(v=>fields(v,['id','frame','quad','safe','avoid','minStrokePx','minCapPx'])&&
    id(v.id)&&arr(v.frame,2,2)&&v.frame.every(x=>int(x,24,8192))&&arr(v.quad,4,4)&&v.quad.every(q=>
      arr(q,2,2)&&q.every((x,i)=>num(x,-v.frame[i],2*v.frame[i]))))&&new Set(views.map(v=>v.id)).size===views.length,
    'use 1–5 unique views with bounded frame dimensions and four ordered quad marks');
  const target=views.map(v=>{
    const [w,h]=v.frame, safe=v.safe??[0,0,w,h], avoid=v.avoid??[],
      stroke=v.minStrokePx??minStrokePx, cap=v.minCapPx??minCapPx;
    need(rect(safe,w,h)&&arr(avoid,0,4)&&avoid.every(r=>rect(r,w,h))&&num(stroke,.5,20)&&num(cap,2,120),'bad view limits: '+v.id);
    return {id:v.id,project:mapFor(v.quad),safe,avoid,stroke,cap};
  });
  const a=rgb(foreground,need),b=rgb(background,need),L=[luma(a),luma(b)],contrast=(Math.max(...L)+.05)/(Math.min(...L)+.05);
  return {w,h,words,work,target,maxLines,align,a,b,contrast,minContrast};
}

const width=s=>[...s].reduce((n,c)=>n+(c===' '?4:6),0)-1;
function enumerate(p) {
  const layouts=[], [l,t,r,b]=p.work, W=r-l,H=b-t;
  function split(i,lines,widths) {
    if(i===p.words.length) {
      const cap=Math.min(32,Math.floor(W/Math.max(...widths)),Math.floor(H/(lines.length*9-2)));
      if(cap>=1) {
        const ragged=widths.reduce((n,x)=>n+(Math.max(...widths)-x)**2,0);
        layouts.push({lines,widths,cap,ragged});
      }
      return;
    }
    if(lines.length>=p.maxLines) return;
    for(let n=i+1;n<=p.words.length;n++) {
      const q=p.words.slice(i,n).join(' '), w=width(q);
      if(w>W) break;
      split(n,[...lines,q],[...widths,w]);
    }
  }
  split(0,[],[]);
  layouts.sort((a,b)=>a.ragged-b.ragged||a.lines.length-b.lines.length);
  return layouts;
}

function shapes(p,c,scale) {
  const [l,t,r,b]=p.work, startY=t+Math.floor((b-t-(c.lines.length*9-2)*scale)/2);
  const cells=[], caps=[];
  for(const [i,line] of c.lines.entries()) {
    const n=c.widths[i]*scale,y=startY+i*9*scale;
    let x=p.align==='left'?l:p.align==='right'?r-n:l+Math.floor((r-l-n)/2);
    for(const g of line) {
      if(g===' ') {x+=4*scale;continue;}
      for(const [a,b] of glyphs.get(g)) cells.push([x+a*scale,y+b*scale]);
      if(/[A-Z0-9]/.test(g)) caps.push([x,y,x+5*scale,y+7*scale]);
      x+=6*scale;
    }
  }
  return {cells,caps};
}
function edges(p){return p.map((a,i)=>[a,p[(i+1)%4]]);}
function minStroke(q) {
  let v=Infinity;
  for(const [[a,b],i] of edges(q).map((e,i)=>[e,i])) {
    const n=dist(a,b);
    if(n<=eps) return 0;
    for(let j=2;j<=3;j++) v=Math.min(v,Math.abs(det(a,b,q[(i+j)%4]))/n);
  }
  return v;
}
function minCap(q) {
  const [a,b,c,d]=q, e=dist(a,b), f=dist(c,d);
  if(e<=eps||f<=eps) return 0;
  return Math.min(Math.abs(det(a,b,c))/e,Math.abs(det(a,b,d))/e,
    Math.abs(det(c,d,a))/f,Math.abs(det(c,d,b))/f);
}
function crosses(poly,box) {
  const b=points(box);
  // Separating-axis test; touching a protected rectangle counts as overlap.
  for(const [a,z] of [...edges(poly),...edges(b)]) {
    const dx=z[0]-a[0],dy=z[1]-a[1], proj=q=>q[0]*dy-q[1]*dx;
    const k=poly.map(proj),l=b.map(proj);
    if(Math.max(...k)<Math.min(...l)-eps||Math.max(...l)<Math.min(...k)-eps) return false;
  }
  return true;
}
function check(p,shape,scale,cap) {
  const reports=[];
  for(const q of p.target) {
    const pix=b=>points(b).map(([x,y])=>q.project(x/p.w,y/p.h));
    let minimum=Infinity,height=Infinity;
    for(const box of shape.caps) {
      if(--cap.left<0) return {budget:true};
      const h=minCap(pix(box));height=Math.min(height,h);
      if(h+eps<q.cap) return {failure:{view:q.id,kind:'cap_height',measuredPx:round(h),requiredPx:q.cap}};
    }
    for(const [x,y] of shape.cells) {
      if(--cap.left<0) return {budget:true};
      const b=pix([x,y,x+scale,y+scale]), m=minStroke(b);
      minimum=Math.min(minimum,m);
      if(m+eps<q.stroke) return {failure:{view:q.id,kind:'thin_stroke',measuredPx:round(m),requiredPx:q.stroke}};
      if(b.some(x=>x[0]<q.safe[0]-eps||x[1]<q.safe[1]-eps||x[0]>q.safe[2]+eps||x[1]>q.safe[3]+eps))
        return {failure:{view:q.id,kind:'outside_safe_area'}};
      const avoid=q.avoid.findIndex(r=>crosses(b,r));
      if(avoid>=0) return {failure:{view:q.id,kind:'protected_area',index:avoid}};
    }
    reports.push({id:q.id,minStrokePx:round(minimum),minCapPx:round(height)});
  }
  return {reports};
}

function chunk(type,payload) {
  const b=Buffer.alloc(payload.length+12);
  b.writeUInt32BE(payload.length);b.write(type,4,4,'ascii');payload.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function artwork(p,s,layout) {
  const ih=Buffer.alloc(13), stride=p.w*3+1,rows=Buffer.alloc(stride*p.h);
  ih.writeUInt32BE(p.w);ih.writeUInt32BE(p.h,4);ih[8]=8;ih[9]=2;
  for(let y=0;y<p.h;y++)for(let x=0;x<p.w;x++)rows.set(p.b,y*stride+1+x*3);
  for(const [x,y] of layout.cells) for(let j=0;j<s;j++)for(let i=0;i<s;i++)
    rows.set(p.a,(y+j)*stride+1+(x+i)*3);
  return Buffer.concat([pngHead,chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}

export function install({GtaError,E,s}) {
  const keep=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  const need=(ok,why)=>{ if(!ok) throw new GtaError('signArt: '+why); };
  function plan(input) {
    const p=parse(data(input,need),need);
    const out={...flag(),state:'blocked',reason:null,lines:[],scale:null,views:[],contrast:round(p.contrast),
      texture:[p.w,p.h],limits:'Supplied sign quadrilaterals and authored ink geometry only; no material, focus, reading, capture or render in game verified.'};
    const bad=p.target.find(v=>!v.project);
    if(bad) return {...out,reason:'invalid_or_grazing_quad',failure:{view:bad.id}};
    if(p.contrast+eps<p.minContrast) return {...out,reason:'low_texture_contrast',required:p.minContrast};
    const tried=enumerate(p);
    if(!tried.length) return {...out,reason:'cannot_fit_words'};
    const cap={left:maxCells};
    let representative=null;
    for(let scale=Math.max(...tried.map(v=>v.cap));scale>=1;scale--) {
      for(const c of tried) if(scale<=c.cap) {
        const layout=shapes(p,c,scale), q=check(p,layout,scale,cap);
        if(q.budget) return {...out,state:'unresolved',reason:'projection_budget',failure:representative};
        if(!q.reports) {
          representative??=q.failure;
          continue;
        }
        const result={...out,state:'laid_out',lines:[...c.lines],scale,views:q.reports,
          lineLengthsPx:c.widths.map(x=>x*scale),checkedCells:layout.cells.length};
        keep.set(result,{p,scale,layout,session:session()});
        return result;
      }
    }
    return {...out,reason:'no_feasible_layout',failure:representative};
  }
  function render(original) {
    const q=keep.get(original);
    need(q&&q.session===session(),'keep the original accepted sign plan in this script');
    need(Array.isArray(s.images),'image attachments unavailable');
    const {p,scale,layout}=q, png=artwork(p,scale,layout), str=png.toString('base64'),
      out={...flag(),state:'rendered',image:null,texture:[p.w,p.h],sha256:createHash('sha256').update(png).digest('hex')};
    if(s.images.length>=maxPictures||s.images.reduce((a,x)=>a+(x.data?.length??0),0)+str.length>maxBytes)
      return {...out,state:'not_attached',reason:'attachment_budget'};
    s.images.push({mimeType:'image/png',data:str,via:'supplied-sign-art',
      note:'Authored RGB sign texture only. Projected width and safe geometry do not certify reading.'});
    return {...out,image:s.images.length};
  }
  return {globals:{signArt:{plan,render}}};
}
