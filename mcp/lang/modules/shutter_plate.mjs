// Exact uniform-shutter integration of authored 2D translation and bilinear alpha.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {decodeStill} from './capture.mjs';

const tags=['motion blur','shutter','rolling shutter','sprite','translation','composite','VFX','offline'];
export const api=[{
  name:'shutterPlate.plan',
  sig:'shutterPlate.plan({width,height,spriteWidth,spriteHeight,crop?,openS,shutterS,readoutS?,direction?,keys:[{atS,xy}]})',
  returns:'{state,crop,firstRow,lastRow,pathSampleWork,issues,executed:false,visualConfirmed:null}',
  required:['state','crop','issues','executed','visualConfirmed'],
  tags,
  summary:'Plan one uniformly exposed image of an authored translating sprite over a static plate. Piecewise linear pixel offsets, global or rolling shutter, with exposure support at every exported row. No game, optical flow, timing inference or missing-key extrapolation. See docs/shutter-plate.md.',
  example:'return shutterPlate.plan({width:48,height:32,spriteWidth:10,spriteHeight:8,openS:0,shutterS:.02,keys:[{atS:0,xy:[4,8]},{atS:.02,xy:[22,8]}]})',
},{
  name:'shutterPlate.render',
  sig:'shutterPlate.render(originalPlan,{sprite:{rgba8},background?:{rgb8 | rgba8 | png | image}})',
  returns:'{state,image,coverageImage,counts,executed:false,visualConfirmed:null}',
  required:['state','image','coverageImage','counts','executed','visualConfirmed'],
  tags,
  summary:'Render a true sRGB RGBA preview and a 16-bit fractional sprite coverage PNG by integrating the translating premultiplied sprite over each row window, then compositing on the supplied static background. Transparent pixels are authored. No physical camera, game or real frames are read.',
  example:'const p=shutterPlate.plan(spec); return shutterPlate.render(p,{sprite:{rgba8:completeMatte},background:{image:cleanPlateIndex}})',
}];

const meta=()=>({source:'authored-translating-sprite-and-ideal-uniform-shutter',executed:false,visualConfirmed:null});
const pref=Buffer.from('89504e470d0a1a0a','hex'),sqrt3=Math.sqrt(3),eps=1e-11;
const maxPixels=76800,maxText=5*1024*1024,maxAttachments=12,maxOutput=8*1024*1024,maxRowSamples=1024,maxWork=6_000_000;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const clip=n=>Math.max(0,Math.min(n,1));
const rnd=n=>Number(n.toFixed(7));
const lin=Float64Array.from({length:256},(_,c)=>{const a=c/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const code=a=>Math.round(255*clip(a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055));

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
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function rect(raw,w,h,need,name){
  const q=list(raw,4,4,need,name);
  need(q.every((a,i)=>int(a,0,i%2?h:w))&&q[0]<q[2]&&q[1]<q[3],'invalid '+name+' rectangle');
  return q;
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,coverage=false){
  const hd=Buffer.alloc(13),stride=w*(coverage?2:4),rows=Buffer.alloc(h*(stride+1));
  hd.writeUInt32BE(w);hd.writeUInt32BE(h,4);hd[8]=coverage?16:8;hd[9]=coverage?0:6;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,chunk('IHDR',hd),...(coverage?[]:[chunk('sRGB',Buffer.from([0]))]),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function source(raw,w,h,s,need,budget,sprite=false){
  const a=record(raw,sprite?['rgba8']:['rgb8','rgba8','png','image'],need,'raster'),ks=Object.keys(a),k=ks[0];
  need(ks.length===1,sprite?'sprite needs one rgba8 raster':'supply one RGB(A) raster or opaque PNG');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof b==='string'&&b.length&&b.length%4===0&&(budget.left-=b.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or raster size exceeded');
  const bytes=Buffer.from(b,'base64');
  need(bytes.length&&bytes.toString('base64')===b,'noncanonical image encoding');
  if(k==='rgb8'||k==='rgba8'){
    const c=k==='rgb8'?3:4;
    need(bytes.length===w*h*c,'raw raster does not match declared dimensions');
    return {bytes,c};
  }
  need(bytes.subarray(0,8).equals(pref),'invalid PNG');
  const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  let chunks=0;
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8);
    need(++chunks<=2048&&e<=bytes.length&&allowed.has(t),'unsupported PNG variant or chunk budget');
    need(t!=='sRGB'||(n===1&&bytes[i+8]<=3),'invalid PNG sRGB tag');
    i=e;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data:b,bytes:bytes.length,mimeType:'image/png'},480); }
  catch(e) {need(false,'cannot decode opaque background PNG: '+e.message);}
  return {bytes:im.px,c:im.channels};
}

const lerp=(a,b,u)=>a+(b-a)*u;
function entries(a,b) {
  const d=b-a,x=[];
  if(Math.abs(d)<eps)return x;
  for(let k=Math.ceil(Math.min(a,b));k<=Math.floor(Math.max(a,b));k++){
    const u=(k-a)/d;
    if(u>eps&&u<1-eps)x.push(u);
  }
  return x;
}
function keysForRow(keys,start,end) {
  const lo=keys[0].atS,hi=keys.at(-1).atS,open=Math.max(start,lo),shut=Math.min(end,hi);
  if(start<lo-eps||end>hi+eps)return {issue:'uncovered_shutter_time'};
  const samples=[];
  let eventCount=0;
  for(let i=1;i<keys.length;i++){
    const from=Math.max(open,keys[i-1].atS),to=Math.min(shut,keys[i].atS);
    if(to<=from)continue;
    const a=keys[i-1],b=keys[i],f0=(from-a.atS)/(b.atS-a.atS),f1=(to-a.atS)/(b.atS-a.atS);
    const [xa,ya]=a.xy.map((v,c)=>lerp(v,b.xy[c],f0));
    const [xb,yb]=a.xy.map((v,c)=>lerp(v,b.xy[c],f1));
    const f=[...entries(xa,xb),...entries(ya,yb),1].sort((a,b)=>a-b);
    let L=0;
    for(const R of f){
      if(R-L<eps)continue;
      const dt=(R-L)*(to-from)/(end-start),m=(R+L)/2;
      if(xa===xb&&ya===yb)samples.push({weight:dt,x:xa,y:ya});
      else {
        const q=(R-L)/(2*sqrt3);
        for(const z of [m-q,m+q])samples.push({weight:dt*.5,x:lerp(xa,xb,z),y:lerp(ya,yb,z)});
      }
      eventCount++;
      L=R;
      if(samples.length>maxRowSamples)return {issue:'row_sample_budget'};
    }
  }
  if(!samples.length)return {issue:'uncovered_shutter_time'};
  // Any discrepancy is only from floating representation and coalescing numerically degenerate intervals.
  const norm=samples.reduce((n,a)=>n+a.weight,0);
  if(Math.abs(norm-1)>1e-7)return {issue:'insufficient_shutter_coverage'};
  for(const q of samples)q.weight/=norm;
  return {samples,eventCount};
}
function timedRow(k,row){
  const phase=(row+.5)/k.h;
  const start=k.openS+k.readoutS*(k.direction==='down'?phase:1-phase);
  return {open:start,close:start+k.shutterS};
}
function metadata(row,window,r) {
  return {row,openS:rnd(window.open),closeS:rnd(window.close),samples:r.samples?.length??null,
    intervals:r.eventCount??null,...(r.issue?{issue:r.issue}:{})};
}
function pixels(source,n) {
  const out=new Float64Array(n*4),a=source.bytes,d=source.c;
  for(let i=0;i<n;i++){
    const at=i*d,alpha=d===4?a[at+3]/255:1;
    out[i*4]=lin[a[at]]*alpha;out[i*4+1]=lin[a[at+1]]*alpha;
    out[i*4+2]=lin[a[at+2]]*alpha;out[i*4+3]=alpha;
  }
  return out;
}
function spriteRow(x,y,w,h,ox,oy,weight,data,out) {
  const sx=x-ox,sy=y-oy;
  if(sx<=-1||sy<=-1||sx>=w||sy>=h)return;
  const ix=Math.floor(sx),iy=Math.floor(sy),u=sx-ix,v=sy-iy;
  for(let j=0;j<=1;j++){
    const yy=iy+j;
    if(yy<0||yy>=h)continue;
    const wy=(j?v:1-v)*weight;
    for(let i=0;i<=1;i++){
      const xx=ix+i;
      if(xx<0||xx>=w)continue;
      const wt=wy*(i?u:1-u);
      const k=(yy*w+xx)*4;
      out[0]+=wt*data[k];out[1]+=wt*data[k+1];out[2]+=wt*data[k+2];out[3]+=wt*data[k+3];
    }
  }
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-translating-sprite'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('shutterPlate: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function plan(raw){
    const p=record(raw,['width','height','crop','spriteWidth','spriteHeight','openS','shutterS','readoutS','direction','keys'],need,'shutter');
    const {width:w,height:h,spriteWidth:sw,spriteHeight:sh,openS,shutterS,readoutS=0,direction='down'}=p;
    need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPixels&&int(sw,1,480)&&int(sh,1,480)&&sw*sh<=maxPixels,
      'canvas needs 8–480 pixels per side, sprite 1–480, each at most 76800 pixels');
    need(num(openS,-60,60)&&num(shutterS,.0001,2)&&num(readoutS,0,2)&&(direction==='down'||direction==='up'),
      'invalid shutter opening, duration, readout or direction');
    const crop=p.crop===undefined?[0,0,w,h]:rect(p.crop,w,h,need,'crop'),keys=list(p.keys,2,64,need,'path keys').map(v=>{
      const a=record(v,['atS','xy'],need,'key');
      const xy=list(a.xy,2,2,need,'key origin');
      need(num(a.atS,-64,64)&&xy.every(v=>num(v,-2048,2048)),'invalid timestamp or sprite origin');
      return {atS:a.atS,xy};
    });
    need(keys.every((a,i)=>i===0||a.atS-keys[i-1].atS>=.00001),'key times must strictly advance and be at least 0.00001 s apart');
    const model={w,h,sw,sh,openS,shutterS,readoutS,direction,crop,keys,rows:[]},issues=[];
    const [l,t,r,b]=crop,ow=r-l;
    let pathSampleWork=0,firstRow=null,lastRow=null;
    for(let y=t;y<b;y++){
      const win=timedRow(model,y),k=keysForRow(keys,win.open,win.close),row=metadata(y,win,k);
      if(!firstRow)firstRow=row;
      lastRow=row;
      if(k.issue){
        issues.push({row:y,kind:k.issue});break;
      }
      model.rows.push(k.samples);
      pathSampleWork+=k.samples.length*ow;
      if(pathSampleWork>maxWork){issues.push({row:y,kind:'render_sample_budget'});break;}
    }
    const report={...meta(),state:issues.length?'blocked':'planned',crop:[...crop],issues,firstRow,lastRow,
      shutterS,readoutS,direction,pathSampleWork,maxWork,spriteSize:[sw,sh],canvasSize:[w,h]};
    if(!issues.length)originals.set(report,{...model,session:session()});
    return report;
  }
  function render(receipt,raw){
    const k=receipt&&originals.get(receipt);
    need(k&&k.session===session(),'render needs the original usable plan from this script');
    const a=record(raw,['sprite','background'],need,'plates'),budget={left:maxText};
    const sprite=pixels(source(a.sprite,k.sw,k.sh,s,need,budget,true),k.sw*k.sh),
      background=a.background===undefined?null:pixels(source(a.background,k.w,k.h,s,need,budget),k.w*k.h),
      [l,t,r,b]=k.crop,ow=r-l,oh=b-t;
    const image=Buffer.alloc(ow*oh*4),coverage=Buffer.alloc(ow*oh*2);
    const counts={unexposed:0,partlyCovered:0,fullyCovered:0},out=new Float64Array(4);
    let energy=0,at=0;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++,at++){
      out.fill(0);
      for(const q of k.rows[y-t])spriteRow(x,y,k.sw,k.sh,q.x,q.y,q.weight,sprite,out);
      // Stabilize exact half-code ties against floating-point quadrature residue.
      const alpha=clip(out[3]),q=Math.round(alpha*65535+1e-8);
      energy+=alpha;
      coverage.writeUInt16BE(q,at*2);
      if(alpha<1e-10)counts.unexposed++;
      else if(alpha>=1-1e-10)counts.fullyCovered++;
      else counts.partlyCovered++;
      if(background){
        const i=(y*k.w+x)*4,keep=1-alpha;
        for(let c=0;c<4;c++)out[c]+=keep*background[i+c];
      }
      const A=clip(out[3]),alpha8=Math.round(A*255+1e-10);
      if(alpha8){
        image[at*4]=code(out[0]/A);image[at*4+1]=code(out[1]/A);image[at*4+2]=code(out[2]/A);image[at*4+3]=alpha8;
      }
    }
    const ids=attach(s,[{data:png(ow,oh,image),note:'Synthetic shutter-exposed sRGB RGBA composite of supplied source plates.'},
      {data:png(ow,oh,coverage,true),note:'16-bit grayscale linear time-averaged sprite opacity; divide code by 65535.'}]);
    return {...meta(),state:ids?'rendered':'blocked',issues:ids?[]:['attachment_budget'],counts,crop:[...k.crop],
      integratedAlphaPixels:rnd(energy),image:ids?.[0]??null,coverageImage:ids?.[1]??null};
  }
  return {globals:{shutterPlate:{plan,render}}};
}
