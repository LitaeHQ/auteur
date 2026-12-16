// Select supplied pixels from an aligned focus bracket. This is a conservative
// detail composite, not a lens measurement, autofocus command or tracker.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';
import { decodeStill } from './capture.mjs';

const tags=['focus stack','macro focus','bracket','sharpness','plate','image composite','offline','detail evidence'];
export const api=[{
  name:'focusStack.build',sig:'focusStack.build({width,height,frames,controls,region,grid?,controlTol8?,coarseTol8?,minDetail8?,separation?,seamTol8?,seamPx?})',tags,
  returns:'{state, image, maskImage, counts, tiles, issues, visualConfirmed:null, executed:false}',
  required:['state','image','maskImage','counts','tiles','visualConfirmed','executed'],
  summary:'Offline tile-based focus bracket composite of 2–6 aligned opaque supplied RGB frames. Requires unchanged textured controls, coarse color agreement within each tile, and a distinct detail winner at both native and smoothed scales. Leaves ambiguous tiles and inconsistent seams transparent, with a separate evidence PNG. No autofocus, optical measurement, registration, game or real-subject proof. See docs/focus-stack.md.',
  example:'return focusStack.build({width:96,height:64,frames:bracket,region:[8,8,88,56],grid:[2,2],controls:[[0,0,8,8]]})',
},{
  name:'focusStack.inspect',sig:'focusStack.inspect(original,{from=0,limit=6}={})',tags,
  returns:'{total,from,next,tiles,visualConfirmed:null,executed:false}',
  required:['total','from','next','tiles','visualConfirmed','executed'],
  summary:'Page distinct detail scores, whole-tile reasons and seam uncertainty counts from the original same-script focus stack. Scores compare supplied encoded pixels, not measured optical focus, identity, alignment or footage.',
  example:'return focusStack.inspect(bracketResult,{from:0,limit:4})',
}];

const meta=()=>({source:'supplied-aligned-focus-bracket',visualConfirmed:null,executed:false});
const maxText=5*1024*1024,maxBytes=8*1024*1024,maxImages=12;
const PNG=Buffer.from('89504e470d0a1a0a','hex');
const classes=['selected','low_detail','ambiguous','scale_disagree','coarse_drift','seam'];
const css=['29cba1','768496','d7992c','8d62bf','d04b52','4291ce'];
const paint=css.map(s=>[...Buffer.from(s,'hex')]);
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&a<=n&&n<=b;
const label=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const round=x=>Number(x.toFixed(5));
const area=([l,t,r,b])=>(r-l)*(b-t);
const overlap=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];

function record(v,keys,need,where) {
  need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(v);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+where);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(v)) {
    const d=Object.getOwnPropertyDescriptor(v,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+where+' field');
    out[k]=d.value;
  }
  return out;
}
function list(v,min,max,need,where) {
  need(!isProxy(v)&&Array.isArray(v)&&int(v.length,min,max),'invalid '+where+' length');
  const keys=Reflect.ownKeys(v);
  need(keys.pop()==='length'&&keys.length===v.length,'use dense '+where+' arrays');
  return keys.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(v,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+where+' element');
    return d.value;
  });
}
function raster(k,v,w,h,s,need,budget) {
  need(k!=='image'||int(v,1,s.images.length)&&s.images[v-1]?.mimeType==='image/png','invalid same-script PNG attachment');
  const data=k==='image'?s.images[v-1].data:v;
  need(typeof data==='string'&&data.length&&data.length%4===0&&(budget.left-=data.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(data),
    'invalid base64 or total image byte budget exceeded');
  const raw=Buffer.from(data,'base64');
  need(raw.toString('base64')===data,'noncanonical base64');
  if(k==='rgb8') {
    need(raw.length===w*h*3,'raw channels do not match the specified dimensions');
    return raw;
  }
  need(raw.subarray(0,8).equals(PNG),'invalid input PNG');
  const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  for(let i=8;i+12<=raw.length;) {
    const next=i+12+raw.readUInt32BE(i);
    need(next<=raw.length&&allowed.has(raw.toString('ascii',i+4,i+8)),'unsupported PNG chunk');
    i=next;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data,bytes:raw.length,mimeType:'image/png'},480); }
  catch(e) {need(false,'cannot decode image: '+e.message);}
  if(im.channels===3) return im.px;
  const rgb=Buffer.alloc(w*h*3);
  for(let n=0,i=0;n<rgb.length;n+=3,i+=4) im.px.copy(rgb,n,i,i+3);
  return rgb;
}
function chunk(type,payload) {
  const b=Buffer.alloc(12+payload.length);
  b.writeUInt32BE(payload.length);b.write(type,4,4,'ascii');payload.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,data,c) {
  const stride=w*c+1,rows=Buffer.alloc(stride*h), ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=c===4?6:2;
  for(let y=0;y<h;y++) data.copy(rows,y*stride+1,y*w*c,(y+1)*w*c);
  return Buffer.concat([PNG,chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

function parse(x,s,need) {
  const v=record(x,['width','height','frames','controls','region','grid','controlTol8','coarseTol8',
    'minDetail8','separation','seamTol8','seamPx','mask'],need,'spec');
  const {width:w,height:h,controlTol8=6,coarseTol8=22,minDetail8=8,separation=.12,seamTol8=16,seamPx=2,mask=true}=v;
  need(int(w,16,480)&&int(h,16,480)&&w*h<=76800,'use 16–480 pixels on each side and at most 76800 pixels.');
  need(num(controlTol8,0,18)&&num(coarseTol8,0,60)&&num(minDetail8,2,70)&&num(separation,.04,.65)&&
    int(seamTol8,0,55)&&int(seamPx,1,3)&&typeof mask==='boolean','invalid focus comparison policy');
  function border(input,min,where) {
    const q=list(input,4,4,need,where);
    need(q.every((x,i)=>int(x,0,i%2?h:w))&&q[2]-q[0]>=min&&q[3]-q[1]>=min,'invalid '+where);
    return q;
  }
  const region=border(v.region,8,'region');
  const controls=list(v.controls,1,3,need,'controls').map(q=>border(q,8,'control'));
  need(controls.every((b,i)=>!overlap(b,region)&&!controls.slice(0,i).some(c=>overlap(c,b))),'keep control patches disjoint and outside region');
  const grid=list(v.grid??[2,2],2,2,need,'grid');
  need(grid.every(x=>int(x,1,8))&&grid[0]*grid[1]<=36&&
    Math.floor((region[2]-region[0])/grid[0])>=8&&Math.floor((region[3]-region[1])/grid[1])>=8,
    'grid needs 1–8 rows/columns, at most 36 tiles and 8 pixels on each tile side');
  const ids=new Set(), budget={left:maxText};
  const frames=list(v.frames,2,6,need,'frames').map(row=>{
    const f=record(row,['id','focalM','rgb8','png','image'],need,'frame');
    const ks=['rgb8','png','image'].filter(k=>Object.hasOwn(f,k));
    need(label(f.id)&&!ids.has(f.id)&&ks.length===1&&(f.focalM===undefined||num(f.focalM,.01,5000)),'frame needs a unique label and one source');
    ids.add(f.id);
    const pixels=raster(ks[0],f[ks[0]],w,h,s,need,budget);
    return {id:f.id,pixels,key:createHash('sha256').update(pixels).digest('hex'),
      ...(f.focalM!==undefined&&{declaredFocalM:f.focalM})};
  });
  return {w,h,controlTol8,coarseTol8,minDetail8,separation,seamTol8,seamPx,region,controls,grid,frames,mask};
}

function delta(a,b,index) {
  return Math.max(Math.abs(a[index]-b[index]),Math.abs(a[index+1]-b[index+1]),Math.abs(a[index+2]-b[index+2]));
}
function patch(p,q) {
  const [l,t,r,b]=q;
  let peak=0, s=0,sq=0,n=0;
  for(let y=t;y<b;y+=4) for(let x=l;x<r;x+=4) {
    const count=Math.min(4,b-y)*Math.min(4,r-x), means=p.frames.map(()=>[0,0,0]);
    for(let j=y;j<Math.min(y+4,b);j++)for(let i=x;i<Math.min(x+4,r);i++) {
      const px=(j*p.w+i)*3;
      for(let f=0;f<p.frames.length;f++) for(let c=0;c<3;c++)
        means[f][c]+=p.frames[f].pixels[px+c]/count;
    }
    for(let c=0;c<3;c++) {
      const values=means.map(x=>x[c]);
      peak=Math.max(peak,Math.max(...values)-Math.min(...values));
    }
    const luma=.2126*means[0][0]+.7152*means[0][1]+.0722*means[0][2];
    s+=luma; sq+=luma*luma;n++;
  }
  return {peak,texture:Math.sqrt(Math.max(0,sq/n-(s/n)**2))};
}
function lumaFrame(frame,w,h) {
  const fine=new Float32Array(w*h),wide=new Float32Array(w*h);
  for(let i=0;i<fine.length;i++) {
    const n=i*3;
    fine[i]=.2126*frame.pixels[n]+.7152*frame.pixels[n+1]+.0722*frame.pixels[n+2];
  }
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++) {
    const i=y*w+x;
    wide[i]=(4*fine[i]+2*(fine[i-1]+fine[i+1]+fine[i-w]+fine[i+w])+
      fine[i-w-1]+fine[i-w+1]+fine[i+w-1]+fine[i+w+1])/16;
  }
  return {fine,wide};
}

function detail(f,w,r) {
  const [l,t,a,b]=r, value=(c,i,j)=>c[j*w+i];
  let h0=0,v0=0,h1=0,v1=0,n=0;
  for(let y=t+2;y<b-2;y++)for(let x=l+2;x<a-2;x++) {
    const dx=value(f.fine,x+1,y)-value(f.fine,x,y),dy=value(f.fine,x,y+1)-value(f.fine,x,y);
    const dxw=value(f.wide,x+1,y)-value(f.wide,x,y),dyw=value(f.wide,x,y+1)-value(f.wide,x,y);
    h0+=dx*dx;v0+=dy*dy;h1+=dxw*dxw;v1+=dyw*dyw;n++;
  }
  return {fine:Math.sqrt((h0+v0)/n),wide:Math.sqrt((h1+v1)/n)};
}
function tile(p,q,luma) {
  const d=patch(p,q),scores=luma.map((s,i)=>({...detail(s,p.w,q),id:p.frames[i].id,i}));
  const rank=(k)=>[...scores].sort((a,b)=>b[k]-a[k]||a.i-b.i);
  const [a,b]=rank('fine'),[c,e]=rank('wide');
  const enough=(x,y)=>(x-y)/Math.max(x,1e-8)>=p.separation;
  const kind=d.peak>p.coarseTol8?4:a.fine<p.minDetail8||c.wide<p.minDetail8*.3?1:
    a.i!==c.i?3:(!enough(a.fine,b.fine)||!enough(c.wide,e.wide))?2:0;
  return {rect:q,kind,coarseDifference8:round(d.peak),chosen:kind===0?a.i:null,seamPixels:0,
    scores:scores.map(({id,...s})=>({id,fine:round(s.fine),wide:round(s.wide)}))};
}
function classify(p) {
  const [l,t,r,b]=p.region,[cols,rows]=p.grid,w=r-l,h=b-t,tiles=[], labels=new Int16Array(w*h), mask=new Uint8Array(w*h);
  const lumi=p.frames.map(x=>lumaFrame(x,p.w,p.h));
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++) {
    const rect=[l+Math.floor(w*i/cols),t+Math.floor(h*j/rows),l+Math.floor(w*(i+1)/cols),t+Math.floor(h*(j+1)/rows)];
    const m=tile(p,rect,lumi), at=tiles.length;tiles.push(m);
    for(let y=rect[1];y<rect[3];y++) for(let x=rect[0];x<rect[2];x++){
      const n=(y-t)*w+x-l;
      labels[n]=at;mask[n]=m.kind;
    }
  }
  function boundary(i,j,axis) {
    const a=tiles[i],b=tiles[j];
    if(a.chosen===null||b.chosen===null||a.chosen===b.chosen) return;
    if(axis==='x') {
      for(let y=a.rect[1];y<a.rect[3];y++) {
        const edge=a.rect[2],lo=edge-p.seamPx,hi=edge+p.seamPx;
        for(let x=lo;x<hi;x++) mark(x,y,a.chosen,b.chosen);
      }
    } else {
      for(let x=a.rect[0];x<a.rect[2];x++) {
        const edge=a.rect[3],lo=edge-p.seamPx,hi=edge+p.seamPx;
        for(let y=lo;y<hi;y++) mark(x,y,a.chosen,b.chosen);
      }
    }
  }
  function mark(x,y,a,b) {
    const i=(y-t)*w+x-l;
    if(mask[i]!==0) return;
    if(delta(p.frames[a].pixels,p.frames[b].pixels,(y*p.w+x)*3)>p.seamTol8) {
      mask[i]=5;tiles[labels[i]].seamPixels++;
    }
  }
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++) {
    const n=j*cols+i;
    if(i+1<cols) boundary(n,n+1,'x');
    if(j+1<rows) boundary(n,n+cols,'y');
  }
  const out=Buffer.alloc(w*h*4), map=Buffer.alloc(w*h*3),counts=Object.fromEntries(classes.map(x=>[x,0]));
  for(let y=t,i=0;y<b;y++)for(let x=l;x<r;x++,i++) {
    const kind=mask[i], k=(y*p.w+x)*3;
    counts[classes[kind]]++;
    if(kind===0) {
      const f=p.frames[tiles[labels[i]].chosen];
      f.pixels.copy(out,i*4,k,k+3);out[i*4+3]=255;
    }
    for(let c=0;c<3;c++) map[i*3+c]=paint[kind][c];
  }
  const records=tiles.map((v,i)=>({tile:i,rect:[...v.rect],status:classes[v.kind],
    chosen:v.chosen===null?null:p.frames[v.chosen].id,difference8:v.coarseDifference8,seamPixels:v.seamPixels,scores:v.scores}));
  return {out,map,counts,w,h,records};
}

export function install({GtaError,E,s}) {
  const keep=new WeakMap(), fallback={};
  const need=(ok,why)=>{if(!ok) throw new GtaError('focusStack: '+why);};
  const session=()=>E?.als?.getStore()??fallback;
  function build(input) {
    need(Array.isArray(s.images),'image attachments unavailable');
    const p=parse(input,s,need), row={
      ...meta(),state:'blocked',image:null,maskImage:null,counts:Object.fromEntries(classes.map(k=>[k,0])),
      region:[...p.region],controls:[],issues:[],tiles:0,
      limits:'Selection uses hypothesis and encoded local detail, not measured optical sharpness, registration or subject identity.',
    };
    if(new Set(p.frames.map(f=>f.key)).size!==p.frames.length) return {...row,issues:['repeated_frame']};
    row.controls=p.controls.map(b=>{
      const c=patch(p,b);
      return {rect:[...b],texture8:round(c.texture),peakDifference8:round(c.peak),
        state:c.texture<6?'weak_texture':c.peak>p.controlTol8?'drift':'within'};
    });
    if(row.controls.some(c=>c.state!=='within'))
      return {...row,issues:[...new Set(row.controls.filter(c=>c.state!=='within').map(c=>'control_'+c.state))]};
    const f=classify(p), n=f.counts.selected;
    row.counts={...f.counts};row.tiles=f.records.length;
    row.state=n===f.w*f.h?'complete':n?'partial':'blocked';
    row.frames=p.frames.map(x=>({id:x.id,...(x.declaredFocalM!==undefined&&{declaredFocalM:x.declaredFocalM})}));
    row.selectedBy=Object.fromEntries(p.frames.map(x=>[x.id,
      f.records.filter(t=>t.chosen===x.id).reduce((a,t)=>a+area(t.rect)-t.seamPixels,0)]));
    row.legend=Object.fromEntries(classes.map((k,i)=>[k,'#'+css[i]]));
    const a=n?png(f.w,f.h,f.out,4):null, b=p.mask?png(f.w,f.h,f.map,3):null;
    const pics=[a,b].filter(Boolean);
    if(s.images.length+pics.length>maxImages||s.images.reduce((n,x)=>n+(x.data?.length??0),0)+pics.reduce((n,x)=>n+x.length,0)>maxBytes)
      row.issues.push('attachment_budget');
    else {
      const attach=(data,note)=>{s.images.push({data,mimeType:'image/png',via:'supplied-focus-bracket',note});return s.images.length;};
      if(a) row.image=attach(a,'Selected measured-detail tiles from aligned inputs. Unsupported pixels stay transparent.');
      if(b) row.maskImage=attach(b,'Focus stack evidence mask. Consult status or inspect tile details; no optical focus or registration verified.');
    }
    if(!n) row.issues.push('no_selected_pixels');
    keep.set(row,{session:session(),records:f.records});
    return row;
  }

  function inspect(original,input={}) {
    const f=keep.get(original), opts=record(input,['from','limit'],need,'inspect');
    need(f&&f.session===session(),'keep the original control-accepted focus result in this script');
    const {from=0,limit=6}=opts,total=f.records.length;
    need(int(from,0,total-1)&&int(limit,1,12),'select an available tile offset and limit 1–12');
    const end=Math.min(from+limit,total);
    return {...meta(),total,from,next:end<total?end:null,tiles:structuredClone(f.records.slice(from,end))};
  }
  return {globals:{focusStack:{build,inspect}}};
}
