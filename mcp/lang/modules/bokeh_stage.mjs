// Offline aperture preview on caller-authored, aligned, flat depth layers.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync,inflateSync} from 'node:zlib';

const tags=['bokeh','depth of field','focus','optics','aperture','depth layers','compositing','offline'];
export const api=[{
  name:'bokehStage.plan',
  sig:'bokehStage.plan({width,height,crop?,sensorWidthMm,focalMm,fNumber,focusM,aperture?,layers:[{id,depthM,known?}]})',
  returns:'{state,layers,crop,maxSamples,issues,visualConfirmed:null,executed:false}',
  required:['state','layers','crop','visualConfirmed','executed'],
  tags,
  summary:'Plan real pixel aperture kernels for an ideal-lens preview of already segmented, registered flat depth layers. Supply lens, real sensor width, focus distance and optional polygon/aperture squeeze. Report sharp layers, required padding and bounded sample budget; no camera or game activity. See docs/bokeh-stage.md.',
  example:'return bokehStage.plan({width:96,height:64,sensorWidthMm:36,focalMm:58,fNumber:2,focusM:1.6,layers:[{id:"cast",depthM:1.6},{id:"signs",depthM:8}]})',
},{
  name:'bokehStage.render',
  sig:'bokehStage.render(originalPlan,{layerId:{rgb8 | rgba8 | png | image},...})',
  returns:'{state,image,evidenceImage,counts,visualConfirmed:null,executed:false}',
  required:['state','image','evidenceImage','counts','visualConfirmed','executed'],
  tags,
  summary:'Convolve each authored layer in premultiplied linear light, then composite back to front. Unknown footprint pixels remain transparent and are distinguished from authored transparency. Returns real sRGB RGBA preview and support PNG; not HDR/camera/game/visual confirmation.',
  example:'const p=bokehStage.plan(spec); return bokehStage.render(p,{cast:{rgba8:castRGBA},signs:{rgb8:cleanBackgroundRGB}})',
}];

const maxPx=76800,maxText=5*1024*1024,maxAttachments=12,maxOutput=8*1024*1024,maxSamples=25_000_000;
const prefix=Buffer.from('89504e470d0a1a0a','hex'),pi=Math.PI,TAU=2*pi;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const meta=()=>({source:'authored-flat-depth-plates-and-ideal-thin-lens',visualConfirmed:null,executed:false});
const round=x=>Number(x.toFixed(5));
const clamp=x=>Math.max(0,Math.min(x,1));
const rgbLin=Float64Array.from({length:256},(_,n)=>{const a=n/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const sRGB=a=>Math.round(255*clamp(a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055));
const palette=Object.freeze({unknown:'ab3968',transparent:'596c99',translucent:'8eaa8f',opaque:'e4eed0',opaqueRescue:'e2b954'});
const rgb=Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,Buffer.from(v,'hex')]));
const offsets=[-.375,-.125,.125,.375];

function record(v,keys,need,name) {
  need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(v);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(v)){
    const d=Object.getOwnPropertyDescriptor(v,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    out[k]=d.value;
  }
  return out;
}
function list(v,min,max,need,name) {
  need(!isProxy(v)&&Array.isArray(v)&&int(v.length,min,max),'invalid '+name+' length');
  const keys=Reflect.ownKeys(v);
  need(keys.pop()==='length'&&keys.length===v.length,'use dense '+name+' arrays');
  return keys.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(v,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function chunk(t,d) {
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,channels){
  const ihdr=Buffer.alloc(13),row=w*channels,scan=Buffer.alloc(h*(row+1));
  ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=channels===4?6:2;
  for(let y=0;y<h;y++)b.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([prefix,chunk('IHDR',ihdr),chunk('sRGB',Buffer.from([0])),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function paeth(a,b,c) {
  const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
  return da<=db&&da<=dc?a:db<=dc?b:c;
}
// This is an authored alpha input, not a game screenshot. Accept strict 8-bit RGB(A) sRGB.
function decodePng(bytes,w,h,need) {
  need(bytes.subarray(0,8).equals(prefix),'invalid PNG');
  let c=0,ended=false,afterData=false,tagged=false,chunks=0;
  const data=[];
  for(let i=8;i+12<=bytes.length;) {
    need(++chunks<=2048,'PNG chunk budget exceeded');
    const n=bytes.readUInt32BE(i),end=i+n+12,t=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,end-4);
    need(end<=bytes.length&&crc32(bytes.subarray(i+4,end-4))===bytes.readUInt32BE(end-4),'invalid PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR') {
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===8&&
        (p[9]===2||p[9]===6)&&p[10]===0&&p[11]===0&&p[12]===0,'unsupported PNG header or dimensions');
      c=p[9]===6?4:3;
    }else if(t==='IDAT'){
      need(c&&!afterData,'noncontiguous PNG data');data.push(p);
    }else if(t==='IEND'){
      need(n===0&&end===bytes.length,'invalid PNG ending');ended=true;break;
    }else {
      need(['sRGB','pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'unsupported PNG color, image or animation chunk');
      if(t==='sRGB'){
        need(!tagged&&!data.length&&n===1&&p[0]<=3,'invalid PNG sRGB tag');
        tagged=true;
      }
      if(data.length)afterData=true;
    }
    i=end;
  }
  need(c&&data.length&&ended,'incomplete PNG');
  const stride=w*c,size=h*(stride+1);
  let rows;
  try { rows=inflateSync(Buffer.concat(data),{maxOutputLength:size}); }
  catch { need(false,'cannot inflate exact bounded PNG'); }
  need(rows.length===size,'incomplete PNG rows');
  const out=Buffer.alloc(w*h*c);
  for(let y=0,i=0,j=0;y<h;y++){
    const f=rows[i++];
    need(f<=4,'unknown PNG row filter');
    for(let x=0;x<stride;x++,j++){
      const left=x>=c?out[j-c]:0,top=y?out[j-stride]:0,corner=y&&x>=c?out[j-stride-c]:0;
      const add=f===0?0:f===1?left:f===2?top:f===3?(left+top)>>1:paeth(left,top,corner);
      out[j]=rows[i++]+add;
    }
  }
  return {bytes:out,channels:c};
}
function source(raw,w,h,s,need,budget) {
  const x=record(raw,['rgb8','rgba8','png','image'],need,'layer image'),keys=Object.keys(x),k=keys[0];
  need(keys.length===1,'supply one rgb8, rgba8, png or image per layer');
  need(k!=='image'||int(x.image,1,s.images.length)&&s.images[x.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[x.image-1].data:x[k];
  need(typeof b==='string'&&b.length&&b.length%4===0&&(budget.left-=b.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or layer image budget exceeded');
  const bytes=Buffer.from(b,'base64');
  need(bytes.length&&bytes.toString('base64')===b,'noncanonical layer image encoding');
  if(k==='image'||k==='png')return decodePng(bytes,w,h,need);
  const c=k==='rgba8'?4:3;
  need(bytes.length===w*h*c,'raw layer bytes do not match the declared raster');
  return {bytes,channels:c};
}
function rect(v,w,h,need,label){
  const a=list(v,4,4,need,label);
  need(a.every((q,i)=>int(q,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3],'invalid '+label+' rectangle');
  return a;
}
function thinLens(depth,focus,f,N,sensor,width) {
  return f*f*(focus-depth)/(N*depth*(focus-f))*width/(2*sensor);
}
function getKernel(radius,blades,angle,squeeze) {
  const maxX=Math.ceil(radius*squeeze+.5),maxY=Math.ceil(radius/squeeze+.5);
  const weight=[];
  let sum=0;
  const edge=blades===0?1:Math.cos(pi/blades),step=blades===0?TAU:TAU/blades;
  for(let x=-maxX;x<=maxX;x++)for(let y=-maxY;y<=maxY;y++) {
    let n=0;
    for(const sy of offsets)for(const sx of offsets) {
      const px=(x+sx)/squeeze,py=(y+sy)*squeeze;
      const m=Math.hypot(px,py);
      if(m>radius+1e-12)continue;
      if(blades) {
        const a=Math.atan2(py,px)-angle;
        const t=((a%step)+step)%step-pi/blades;
        if(m*Math.cos(t)>radius*edge+1e-12)continue;
      }
      n++;
    }
    if(n){sum+=n;weight.push([x,y,n]);}
  }
  if(!sum)return {taps:[[0,0,1]],sum:1,pad:[0,0,0,0]};
  // taps are offsets from a source to a destination, so the input footprint uses their negatives.
  const pad=[Math.max(...weight.map(q=>q[0])),Math.max(...weight.map(q=>q[1])),
    -Math.min(...weight.map(q=>q[0])),-Math.min(...weight.map(q=>q[1]))].map(x=>Math.max(0,x));
  return {sum,taps:weight,pad};
}
function attachments(s,imgs) {
  if(s.images.length+imgs.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      imgs.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of imgs){s.images.push({...q,mimeType:'image/png',via:'supplied-depth-layers'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  const need=(x,msg)=>{if(!x)throw new GtaError('bokehStage: '+msg);};
  function plan(raw){
    const q=record(raw,['width','height','crop','sensorWidthMm','focalMm','fNumber','focusM','aperture','layers'],need,'plan');
    const {width:w,height:h,sensorWidthMm:sw,focalMm:f,fNumber:N,focusM}=q;
    need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPx,'use 8–480 pixels on each side and at most 76800 pixels');
    need(num(sw,4,110)&&num(f,10,250)&&num(N,1.2,32)&&num(focusM,.2,150)&&focusM*1000>=f+20,'invalid ideal lens or focus setting');
    const a=record(q.aperture??{},['blades','rotationDeg','squeeze'],need,'aperture');
    const {blades=0,rotationDeg=0,squeeze=1}=a;
    need((blades===0||int(blades,3,12))&&num(rotationDeg,-360,360)&&num(squeeze,.55,1.8),'invalid aperture shape');
    const crop=q.crop===undefined?[0,0,w,h]:rect(q.crop,w,h,need,'crop'),ids=new Set(),depths=new Set();
    const layers=list(q.layers,1,6,need,'depth layers').map(a=>{
      const v=record(a,['id','depthM','known'],need,'depth layer');
      need(named(v.id)&&!ids.has(v.id)&&num(v.depthM,.2,250)&&v.depthM*1000>=f+20&&!depths.has(v.depthM),
        'use unique layer IDs and distinct depths beyond focal length');
      ids.add(v.id);depths.add(v.depthM);
      const known=v.known===undefined?[0,0,w,h]:rect(v.known,w,h,need,'known-support');
      const signed=thinLens(v.depthM*1000,focusM*1000,f,N,sw,w),radius=Math.abs(signed);
      const major=radius*Math.max(squeeze,1/squeeze);
      const direction=signed>0?'near':signed<0?'far':'focused';
      return {id:v.id,depthM:v.depthM,known,radius,major,direction};
    }).sort((a,b)=>b.depthM-a.depthM);
    const issues=[];
    const over=layers.filter(a=>a.major>18);
    if(over.length)issues.push({kind:'aperture_radius_limit',layers:over.map(a=>a.id),limitPx:18});
    let samples=0;
    const outputPixels=(crop[2]-crop[0])*(crop[3]-crop[1]);
    for(const row of layers) {
      if(row.major>18)continue;
      row.kernel=getKernel(row.radius,blades,rotationDeg*pi/180+(row.direction==='far'?pi:0),squeeze);
      samples+=row.kernel.taps.length*outputPixels;
    }
    if(samples>maxSamples)issues.push({kind:'aperture_sample_budget',limit:maxSamples});
    const v={...meta(),state:issues.length?'blocked':'planned',crop:[...crop],issues,
      aperture:{blades,rotationDeg,squeeze},focusM, samples,maxSamples,
      layers:layers.map(y=>({id:y.id,depthM:y.depthM,side:y.direction,radiusPx:round(y.radius),
        majorRadiusPx:round(y.major),taps:y.kernel?.taps.length??null,requiredPadding:y.kernel?.pad.slice()??null,
        known:[...y.known]}))};
    if(!issues.length)originals.set(v,{session:session(),layers,crop,w,h});
    return v;
  }
  function render(receipt,raw) {
    const model=receipt&&originals.get(receipt);
    need(model&&model.session===session(),'render needs the original usable plan from this script');
    const {w,h,crop,layers}=model,ids=layers.map(q=>q.id),src=record(raw,ids,need,'raster map'),budget={left:maxText};
    need(ids.every(id=>Object.hasOwn(src,id)),'supply every planned layer');
    const inputs=layers.map(a=>source(src[a.id],w,h,s,need,budget)),[l,t,r,b]=crop,ow=r-l,oh=b-t;
    const dest=Buffer.alloc(ow*oh*4),map=Buffer.alloc(ow*oh*3),counts=Object.fromEntries(Object.keys(palette).map(k=>[k,0]));
    let i=0;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++,i++){
      let R=0,G=0,B=0,A=0,supported=true,rescued=false;
      for(let j=0;j<inputs.length;j++){
        const {bytes,channels:c}=inputs[j],{known, kernel:{sum,taps,pad}}=layers[j];
        if(x-pad[0]<known[0]||y-pad[1]<known[1]||x+pad[2]>=known[2]||y+pad[3]>=known[3]){
          supported=false;rescued=false;continue;
        }
        let cr=0,cg=0,cb=0,ac=0;
        for(const [dx,dy,weight] of taps) {
          const k=((y-dy)*w+x-dx)*c;
          const a=(c===4?bytes[k+3]:255)*weight;
          if(!a)continue;
          cr+=a*rgbLin[bytes[k]];cg+=a*rgbLin[bytes[k+1]];cb+=a*rgbLin[bytes[k+2]];ac+=a;
        }
        const total=sum*255,alpha=ac/total,keep=1-alpha;
        if(!supported&&ac===total){supported=true;rescued=true;}
        R=cr/total+keep*R;G=cg/total+keep*G;B=cb/total+keep*B;A=alpha+keep*A;
      }
      let label='unknown';
      if(supported){
        const alphaByte=Math.round(clamp(A)*255);
        label=!alphaByte?'transparent':rescued?'opaqueRescue':alphaByte===255?'opaque':'translucent';
        if(alphaByte){
          dest[i*4]=sRGB(R/A);dest[i*4+1]=sRGB(G/A);dest[i*4+2]=sRGB(B/A);dest[i*4+3]=alphaByte;
        }
      }
      counts[label]++;
      rgb[label].copy(map,i*3);
    }
    const base={...meta(),crop:[...crop],width:ow,height:oh,counts,legend:palette};
    const known=counts.unknown<ow*oh;
    const imgs=[];
    if(known)imgs.push({data:png(ow,oh,dest,4),note:'Synthetic ideal-aperture RGBA preview from supplied depth-sorted layers.'});
    imgs.push({data:png(ow,oh,map,3),note:'Unknown aperture footprints vs known opacity; yellow = opaque foreground recovered a pixel.'});
    const out=attachments(s,imgs);
    if(!out)return {...base,state:'blocked',issues:['attachment_budget'],image:null,evidenceImage:null};
    return {...base,state:!known?'blocked':counts.unknown?'partial':'rendered',issues:known?[]:['no_supported_aperture_pixels'],
      image:known?out[0]:null,evidenceImage:out.at(-1)};
  }
  return {globals:{bokehStage:{plan,render}}};
}
