// Lateral colour-plane registration from supplied static achromatic chart marks.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';

const tags=['lateral chromatic aberration','colour plane registration','defringe','red blue shift','calibration chart','safe crop','RGB re-sampling'];
const demo=`const m=chromaFit.model({raster:[64,64],centerPx:[32,32],supportRadiusPx:34,
 channels:{red:{offsetPx:[.45,-.28],a:.06,b:.04},blue:{offsetPx:[-.55,.37],a:-.045,b:-.035}}});`;
export const api=[
  {name:'chromaFit.model',sig:'chromaFit.model({raster,centerPx?,supportRadiusPx,channels,maxShiftPx?})',
    returns:'{state:"authored",channels,supportRadiusPx,visualConfirmed:null}',
    required:['state','channels','visualConfirmed'],tags,example:demo+'return m',
    summary:'Offline. Declare a lens-specific lateral red/blue warp relative to green, with monotone radius, bounded displacement and authored support. See docs/chroma-fit.md.'},
  {name:'chromaFit.calibrate',sig:'chromaFit.calibrate({raster,centerPx?,training,holdout,minSupportRadiusPx?,tolerancePx?,maxShiftPx?})',
    returns:'{state:"calibrated"|"blocked",reason?,channels?,holdout?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:'return chromaFit.calibrate({raster:[64,64],training,holdout})',
    summary:'Offline. Fit independent red/blue translation and radial scale/cubic terms from declared matching chart centers; hold out marks and angular edge support.'},
  {name:'chromaFit.sources',sig:'chromaFit.sources(original,[greenTargetPx,...],{guardPx?}={})',
    returns:'{state:"modeled",points:[{targetPx,redPx,greenPx,bluePx,state}],visualConfirmed:null}',
    required:['state','points','visualConfirmed'],tags,example:demo+'return chromaFit.sources(m,[[32,32],[50,32]])',
    summary:'Offline. Exact separate channel sample positions in the original source for each intended green-reference pixel; flags rather than extrapolates invalid source.'},
  {name:'chromaFit.crop',sig:'chromaFit.crop(original,{aspect?,centerPx?,guardPx?}={})',
    returns:'{state:"planned"|"blocked",region?,footprint?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return chromaFit.crop(m)',
    summary:'Offline. Find a bounded all-channel crop, conservatively round inward to whole output pixels, and report exact extrema of all channel sample footprints over the rectangle.'},
  {name:'chromaFit.apply',sig:'chromaFit.apply(original,{rgb8,region?,guardPx?,requireComplete=false,attach=true})',
    returns:'{state:"aligned"|"partial"|"blocked",review?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return chromaFit.apply(m,{rgb8,region:chromaFit.crop(m).region,requireComplete:true})',
    summary:'Offline. Re-register a complete supplied sRGB8 plate using separate channel origins and linear-light interpolation. Export corrected RGBA PNG; unsupported pixels are transparent, not fabricated.'}
];
const flags={source:'supplied-lateral-colour-model',executed:false,visualConfirmed:null,runtimeLens:null,
  limits:'Static lateral colour registration relative to green for the supplied lens/raster only. No axial blur, demosaic, actual lens verification, file acquisition, exposure, grade or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const eps=1e-10,clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi)),scale=(x,n)=>x.map(v=>v*n),
  sub=(a,b)=>a.map((v,i)=>v-b[i]),mag=x=>Math.hypot(...x);
const keys=['red','green','blue'],side=['red','blue'];
const radial=(m,p)=>{const s=sub(p,m.center);return (s[0]*s[0]+s[1]*s[1])/m.r2;};
const sensor=(m,p,g=0)=>p.every((v,i)=>num(v,.5+g-eps,m.raster[i]-.5-g+eps));
function source(m,p,c){
  if(c==='green')return p;
  const q=m.channels[c],r=radial(m,p);
  return p.map((x,i)=>x+q.offsetPx[i]+(x-m.center[i])*(q.a+q.b*r));
}
function samples(m,p,guard){
  const redPx=source(m,p,'red'),bluePx=source(m,p,'blue'),greenPx=[...p];
  const missing=keys.filter((k,i)=>!sensor(m,[redPx,greenPx,bluePx][i],guard));
  const inside=radial(m,p)<=m.support*m.support/m.r2+eps;
  return {state:!inside||missing.length?'blocked':'mapped',reason:!inside?'outside-validated-radius':missing.length?'channel-footprint-outside-sensor':null,
    targetPx:greenPx,redPx,greenPx,bluePx,missing};
}
function limits(m,maxShift){
  const s=m.support*m.support/m.r2;
  for(const id of side){
    const c=m.channels[id],minDer=Math.min(1+c.a,1+c.a+3*c.b*s);
    if(minDer<=.03)return {reason:'non-monotone-channel',channel:id,minDerivative:minDer};
    // Triangle bound over whole supported disk and both signed radial extrema.
    const delta=mag(c.offsetPx)+m.support*Math.max(Math.abs(c.a),Math.abs(c.a+c.b*s));
    if(delta>maxShift+eps)return {reason:'shift-exceeds-limit',channel:id,maxShiftBoundPx:delta};
  }
  return null;
}
function fit(m,rows,id){
  const model=rows.map(k=>{
    const d=sub(k.green,m.center),q=radial(m,k.green);
    return {d,e:scale(d,q),shift:sub(k[id],k.green)};
  });
  const centers=(k,i)=>model.reduce((s,p)=>s+p[k][i],0)/model.length;
  const avg={d:[0,1].map(i=>centers('d',i)),e:[0,1].map(i=>centers('e',i)),
    shift:[0,1].map(i=>centers('shift',i))};
  let A=0,B=0,C=0,Y=0,Z=0;
  for(const p of model)for(let i=0;i<2;i++){
    const u=p.d[i]-avg.d[i],v=p.e[i]-avg.e[i],x=p.shift[i]-avg.shift[i];
    A+=u*u;B+=u*v;C+=v*v;Y+=u*x;Z+=v*x;
  }
  const determinant=A*C-B*B;
  if(A<.1||C<.1||determinant<=A*C*1e-5)return null;
  const a=(Y*C-Z*B)/determinant,b=(A*Z-B*Y)/determinant,offsetPx=avg.shift.map((x,i)=>x-a*avg.d[i]-b*avg.e[i]);
  return {a,b,offsetPx};
}
function residual(m,rows){
  const values=rows.flatMap((p,i)=>side.map(id=>({i,channel:id,errorPx:mag(sub(source(m,p.green,id),p[id]))})));
  return {rmsPx:Math.sqrt(values.reduce((s,q)=>s+q.errorPx**2,0)/values.length),
    worst:values.reduce((a,b)=>a.errorPx>=b.errorPx?a:b)};
}
function footprint(m,r,g){
  const corners=[[r[0],r[1]],[r[2],r[1]],[r[0],r[3]],[r[2],r[3]]],
    radiusSq=Math.max(...corners.map(p=>radial(m,p)));
  if(radiusSq>m.support*m.support/m.r2+eps)return {state:'blocked',reason:'outside-validated-radius',furthestRadiusPx:Math.sqrt(radiusSq*m.r2)};
  const projected={};
  for(const k of keys){
    const lo=r.slice(0,2),hi=r.slice(2);
    // Positive radial and tangential derivative gives increasing x at
    // fixed y, and increasing y at fixed x. Along each fixed edge the
    // other coordinate enters quadratically, so use endpoints and
    // the closest to the calibration center, if contained.
    const border=[[r[0],clamp(m.center[1],r[1],r[3])],[r[2],clamp(m.center[1],r[1],r[3])],
      [clamp(m.center[0],r[0],r[2]),r[1]],[clamp(m.center[0],r[0],r[2]),r[3]]];
    const points=[...corners,...border].map(p=>source(m,p,k));
    for(let i=0;i<2;i++){lo[i]=Math.min(...points.map(p=>p[i]));hi[i]=Math.max(...points.map(p=>p[i]));}
    projected[k]=[...lo,...hi];
    if(!sensor(m,lo,g)||!sensor(m,hi,g))return {state:'blocked',reason:'channel-footprint-outside-sensor',channel:k,projected};
  }
  return {state:'supported',furthestRadiusPx:Math.sqrt(radiusSq*m.r2),projected};
}
const halfOpenPixels=([a,b,c,d])=>[a+.5,b+.5,c-.5,d-.5];
function encode(w,h,rgba){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*4,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
  for(let y=0;y<h;y++)rgba.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('sRGB',Buffer.from([0])),chunk('tEXt',
    Buffer.from('Comment\x00AUTEUR OFFLINE LATERAL COLOUR ALIGNMENT FROM SUPPLIED RGB PLATE; NOT GAME CAPTURE.')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const linear=Array.from({length:256},(_,i)=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4);
const srgb=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
function bilinear(buffer,w,h,p,c){
  const x=clamp(p[0]-.5,0,w-1),y=clamp(p[1]-.5,0,h-1),a=Math.floor(x),b=Math.floor(y),
    d=Math.min(w-1,a+1),e=Math.min(h-1,b+1),u=x-a,v=y-b,
    at=(j,k)=>linear[buffer[(k*w+j)*3+c]];
  return srgb((at(a,b)*(1-u)+at(d,b)*u)*(1-v)+(at(a,e)*(1-u)+at(d,e)*u)*v);
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('chromaFit: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  function base(q){
    const raster=vector(q.raster,2,16,16000,'raster'),center=vector(q.centerPx??raster.map(x=>x/2),2,0,16000,'centerPx'),
      m={raster,center,r2:((raster[0]/2)**2+(raster[1]/2)**2)};
    need(raster.every(Number.isInteger)&&sensor(m,center),'invalid raster or optical center');
    m.maxR=Math.hypot(...raster.map((n,i)=>Math.max(center[i]-.5,n-.5-center[i])));
    return m;
  }
  function budget(n){need(num(n,.1,300),'maxShiftPx must be .1..300');return n;}
  function result(m,state,extra={}){
    const p=structuredClone({...flags,state,channels:m.channels,raster:m.raster,centerPx:m.center,
      supportRadiusPx:m.support,normalizationRadiusPx:Math.sqrt(m.r2),...extra});
    saved.set(p,m);return p;
  }
  function model(input){
    const x=fields(input,['raster','centerPx','supportRadiusPx','channels','maxShiftPx'],'model'),
      m=base(x),c=fields(x.channels,side,'channels'),maxShift=budget(x.maxShiftPx??35);
    need(num(x.supportRadiusPx,1,m.maxR+eps),'supportRadiusPx exceeds raster radius');
    m.support=x.supportRadiusPx;
    m.channels=Object.fromEntries(side.map(k=>{
      const r=fields(c[k],['a','b','offsetPx'],k+' coefficients');
      need(num(r.a,-.9,.9)&&num(r.b,-.9,.9),'radial coefficients must be ±.9');
      return [k,{a:r.a,b:r.b,offsetPx:vector(r.offsetPx,2,-300,300,k+' offsetPx')}];
    }));
    const issue=limits(m,maxShift);
    return issue?{...flags,state:'blocked',...issue}:result(m,'authored');
  }
  function calibrate(input){
    const x=fields(input,['raster','centerPx','training','holdout','tolerancePx','minSupportRadiusPx','maxShiftPx'],'calibrate'),
      m=base(x),maxShift=budget(x.maxShiftPx??35),
      {tolerancePx=.35,minSupportRadiusPx=Math.min(...m.raster)*.35}=x;
    need(num(tolerancePx,.01,8)&&num(minSupportRadiusPx,1,m.maxR),'invalid residual or support threshold');
    const read=(raw,min,label)=>list(raw,min,48,label).map(row=>{
      const q=fields(row,keys,label+' mark'),a=Object.fromEntries(keys.map(k=>[k,vector(q[k],2,0,16000,k+' mark')]));
      need(keys.every(k=>sensor(m,a[k])),label+' mark outside source pixel-center rectangle');return a;
    });
    const training=read(x.training,8,'training'),holdout=read(x.holdout,4,'holdout');
    need(holdout.every(row=>training.every(t=>mag(sub(row.green,t.green))>.75)),
      'holdout needs independent green mark centers');
    const quadrants=(rows)=>{
      const r=[0,0,0,0];
      for(const row of rows){
        const [u,v]=sub(row.green,m.center);
        if(Math.abs(u)<.01||Math.abs(v)<.01)continue;
        const k=(u>0?1:0)+(v>0?2:0);r[k]=Math.max(r[k],Math.hypot(u,v));
      }
      return r;
    };
    const ts=quadrants(training),hs=quadrants(holdout),cap=Math.min(Math.max(...ts),...hs);
    if(ts.filter(x=>x>0).length<3)return {...flags,state:'blocked',reason:'insufficient-training-quadrants',trainingQuadrantRadiusPx:ts};
    if(cap<minSupportRadiusPx-eps)return {...flags,state:'blocked',reason:'insufficient-heldout-radius',holdoutQuadrantRadiusPx:hs,maxSupportRadiusPx:cap};
    m.support=cap;m.channels=Object.fromEntries(side.map(k=>[k,fit(m,training,k)]));
    if(side.some(k=>!m.channels[k]))return {...flags,state:'blocked',reason:'rank-deficient-calibration'};
    const issue=limits(m,maxShift);
    if(issue)return {...flags,state:'blocked',...issue};
    const a=residual(m,training),b=residual(m,holdout),extra={training:a,holdout:b,holdoutQuadrantRadiusPx:hs};
    if(a.worst.errorPx>tolerancePx||b.worst.errorPx>tolerancePx)
      return {...flags,state:'blocked',reason:a.worst.errorPx>tolerancePx?'training-residual':'holdout-residual',...extra};
    return result(m,'calibrated',extra);
  }
  function original(p){
    const m=saved.get(p);need(m,'expected original calibrated or authored colour profile');return m;
  }
  function guard(n){need(num(n,0,8),'guardPx must be 0..8');return n;}
  function sources(p,points,options={}){
    const m=original(p),o=fields(options,['guardPx'],'sources'),g=guard(o.guardPx??0);
    return {...flags,state:'modeled',points:list(points,1,80,'points').map(v=>samples(m,vector(v,2,0,16000,'target pixel'),g))};
  }
  function crop(p,options={}){
    const m=original(p),x=fields(options,['aspect','centerPx','guardPx'],'crop'),g=guard(x.guardPx??0),
      aspect=x.aspect??m.raster[0]/m.raster[1],center=vector(x.centerPx??m.center,2,0,16000,'crop center');
    need(num(aspect,.1,10),'invalid crop aspect');
    const rect=h=>[center[0]-h*aspect,center[1]-h,center[0]+h*aspect,center[1]+h];
    if(footprint(m,rect(0),g).state!=='supported')return {...flags,state:'blocked',reason:'crop-center-unsupported'};
    let lo=0,hi=Math.min(m.raster[1],m.raster[0]/aspect);
    for(let j=0;j<52;j++){
      const n=(lo+hi)/2;if(footprint(m,rect(n),g).state==='supported')lo=n;else hi=n;
    }
    const a=rect(lo),r=[Math.ceil(a[0]-.5),Math.ceil(a[1]-.5),Math.floor(a[2]-.5)+1,Math.floor(a[3]-.5)+1];
    if(r[0]>=r[2]||r[1]>=r[3])return {...flags,state:'blocked',reason:'no-complete-pixel-crop'};
    const report=footprint(m,halfOpenPixels(r),g);
    if(report.state!=='supported')return {...flags,state:'blocked',reason:'rounded-crop-outside-support',footprint:report};
    return {...flags,state:'planned',region:r,continuousCenterBounds:a,footprint:report,guardPx:g,
      actualAspect:(r[2]-r[0])/(r[3]-r[1])};
  }
  function apply(p,options){
    const m=original(p),o=fields(options,['rgb8','region','guardPx','requireComplete','attach'],'apply'),
      [W,H]=m.raster,G=guard(o.guardPx??0),{requireComplete=false,attach=true}=o;
    need(W<=320&&H<=320&&W*H<=76800&&typeof attach==='boolean'&&typeof requireComplete==='boolean',
      'RGB plate exceeds 320×320 or 76800 pixels, or invalid switches');
    const r=vector(o.region??[0,0,W,H],4,0,320,'output region');
    need(r.every(Number.isInteger)&&r[0]<r[2]&&r[1]<r[3]&&r[2]<=W&&r[3]<=H,'invalid half-open output region');
    const bounds=footprint(m,halfOpenPixels(r),G);
    if(requireComplete&&bounds.state!=='supported')return {...flags,state:'blocked',reason:'incomplete-crop',footprint:bounds};
    const bytes=W*H*3;
    need(typeof o.rgb8==='string'&&o.rgb8.length===4*Math.ceil(bytes/3)&&/^[A-Za-z0-9+/]+={0,2}$/.test(o.rgb8),
      'provide tightly packed complete sRGB RGB8 base64 for this raster');
    const raw=Buffer.from(o.rgb8,'base64');
    need(raw.length===bytes&&raw.toString('base64')===o.rgb8,'RGB8 base64 is not canonical or has the wrong length');
    const w=r[2]-r[0],h=r[3]-r[1],out=Buffer.alloc(w*h*4);
    let valid=0,unsupportedRadius=0,unsupportedChannel=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const q=samples(m,[r[0]+x+.5,r[1]+y+.5],G),j=(y*w+x)*4;
      if(q.state!=='mapped'){
        if(q.reason==='outside-validated-radius')unsupportedRadius++;else unsupportedChannel++;
        continue;
      }
      [q.redPx,q.greenPx,q.bluePx].forEach((a,i)=>{out[j+i]=bilinear(raw,W,H,a,i);});
      out[j+3]=255;valid++;
    }
    let image=null,issue=null;
    if(attach){
      need(Array.isArray(s?.images),'image attachment unavailable');
      const data=encode(w,h,out).toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else{
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE RGB colour registration from supplied pixels, not game capture.'});
        image=s.images.length;
      }
    }
    return {...flags,state:valid===w*h?'aligned':'partial',review:{image,issue,region:r,width:w,height:h,
      counts:{aligned:valid,missingRadius:unsupportedRadius,missingChannel:unsupportedChannel},footprint:bounds,
      sampling:'bilinear in linear light by channel; transparent if any channel is unsupported'}};
  }
  return {globals:{chromaFit:{model,calibrate,sources,crop,apply}}};
}
