// Dense fixed-calibration horizontal stereo. Input rectification is supplied, not estimated.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {decodeStill} from './capture.mjs';

const tags=['stereo','depth map','rectified images','axial depth','parallax','withheld view','offline'];
export const api=[{
  name:'stereoPlate.solve',
  sig:'stereoPlate.solve({width,height,focalPx,reference,primary,witnesses,disparityPx,unitM?,radius?,minTexture8?,maxCost8?,minGap8?,maxWitnessCost8?,minWitnessGap8?})',
  returns:'{state,depthImage,evidenceImage,counts,unitM,executed:false,visualConfirmed:null}',
  required:['state','depthImage','evidenceImage','counts','executed','visualConfirmed'],
  tags,
  summary:'Offline: find dense integer disparity from supplied horizontally rectified RGB plate pairs, require fine/coarse uniqueness and exact reverse match, and check the exported axial depth against withheld calibrated baselines. Emits 16-bit depth and evidence maps; holes are not inferred. See docs/stereo-plate.md.',
  example:'return stereoPlate.solve({width,height,focalPx:75,reference:left,primary:{offsetM:.3,raster:right},witnesses:[{offsetM:-.5,raster:spare}],disparityPx:[1,15]})',
},{
  name:'stereoPlate.probe',
  sig:'stereoPlate.probe(original,[[x,y],...])',
  returns:'{state,points:[{pixel,status,disparityPx?,code16?,depthM?,samplingDepthRangeM?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Read exact accepted encoded axial-depth value and disparity at source pixels or an unknown reason. Depth range is the sampling interval, not a statistical guarantee.',
  example:'const p=stereoPlate.solve(spec);return stereoPlate.probe(p,[[12,8],[20,12]])',
},{
  name:'stereoPlate.plate',
  sig:'stereoPlate.plate(original)',
  returns:'{state,size,focalPx,unitM,rgb8,depth16le,executed:false,visualConfirmed:null}',
  required:['state','size','rgb8','depth16le','executed','visualConfirmed'],
  tags,
  summary:'Return the untouched reference RGB and accepted quantized axial depths (packed little-endian uint16, zero unknown) for a same-script authored depth reprojection tool. Caller supplies the calibrated reference view; no camera is invented.',
  example:'const p=stereoPlate.solve(spec);return stereoPlate.plate(p)',
}];

const meta=()=>({source:'supplied-rectified-stereo-and-withheld-views',executed:false,visualConfirmed:null,worldGeometryConfirmed:null});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const pref=Buffer.from('89504e470d0a1a0a','hex'),Q=65535,maxPix=24000,maxText=3*1024*1024,maxAttachments=12,maxOutput=8*1024*1024;
const R=x=>Number(x.toFixed(7));
const legend=Object.freeze({outside_support:'646979',low_texture:'466e96',range_edge:'6f6489',ambiguous:'c57647',
  high_cost:'a65155',scale_disagree:'b09649',reverse_disagrees:'9469a8',encoded_range:'795f9a',
  weak_witness:'858f58',witness_conflict:'bd436c',supported:'e2ecd9'});
const classes=Object.keys(legend),codes=Object.fromEntries(classes.map((q,i)=>[q,i]));
const colors=classes.map(q=>Buffer.from(legend[q],'hex'));
function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,data){
  const stride=w*(data?8:3),rows=Buffer.alloc(h*(stride+1)),ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=data?16:8;ih[9]=data?6:2;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,chunk('IHDR',ih),...(data?[]:[chunk('sRGB',Buffer.from([0]))]),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function source(raw,w,h,s,need,budget){
  const a=rec(raw,['rgb8','rgba8','png','image'],4,need,'source image'),ks=Object.keys(a),k=ks[0];
  need(ks.length===1,'supply one raw raster or opaque PNG');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const z=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof z==='string'&&z.length&&z.length%4===0&&(budget.left-=z.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(z),
    'invalid base64 or source budget exceeded');
  const file=Buffer.from(z,'base64');
  need(file.length&&file.toString('base64')===z,'noncanonical input encoding');
  let bytes,c;
  if(k==='rgb8'||k==='rgba8'){
    c=k==='rgb8'?3:4;need(file.length===w*h*c,'raw raster dimensions do not match');bytes=file;
  }else{
    need(file.subarray(0,8).equals(pref),'invalid PNG');
    const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
    let chunks=0;
    for(let i=8;i+12<=file.length;){
      const n=file.readUInt32BE(i),e=i+n+12,t=file.toString('ascii',i+4,i+8);
      need(++chunks<=2048&&e<=file.length&&allowed.has(t),'unsupported PNG variant or chunk budget');i=e;
    }
    let im;
    try{im=decodeStill({width:w,height:h,data:z,bytes:file.length,mimeType:'image/png'},240);}
    catch(e){need(false,'cannot decode fixed-response opaque PNG: '+e.message);}
    bytes=im.px;c=im.channels;
  }
  const rgb=Buffer.alloc(w*h*3),known=new Uint8Array(w*h),canonical=Buffer.alloc(w*h*4);
  let count=0;
  for(let i=0;i<w*h;i++){
    const at=i*c;
    bytes.copy(rgb,i*3,at,at+3); // the adapter keeps exact raw RGB, including source color behind unknown alpha
    if(c===4&&bytes[at+3]!==255)continue;
    known[i]=1;count++;
    bytes.copy(canonical,i*4,at,at+3);canonical[i*4+3]=255;
  }
  return {rgb,known,digest:count?createHash('sha256').update(canonical).digest('hex'):null};
}
function costVolume(p){
  const {w,h,reference:L,primary:R,d0,d1,radius}=p,n=w*h,stride=w+1,
    size=(d1-d0+1)*n,
    F=new Float32Array(size).fill(Infinity),C=new Float32Array(size).fill(Infinity),
    sum=new Float64Array((w+1)*(h+1)),masked=new Int32Array((w+1)*(h+1));
  const rect=(arr,x,y,r)=>{
    const a=(y-r)*stride+x-r,b=(y+r+1)*stride+x-r;
    return arr[b+2*r+1]-arr[b]-arr[a+2*r+1]+arr[a];
  };
  for(let d=d0;d<=d1;d++){
    const base=(d-d0)*n;
    for(let y=0;y<h;y++){
      let m=0,s=0;
      for(let x=0;x<w;x++){
        const a=y*w+x,b=a-d,I=(y+1)*stride+x+1;
        if(x<d||!L.known[a]||!R.known[b])m++;
        else for(let c=0;c<3;c++)s+=Math.abs(L.rgb[a*3+c]-R.rgb[b*3+c]);
        sum[I]=sum[I-stride]+s;masked[I]=masked[I-stride]+m;
      }
    }
    for(let y=radius;y<h-radius;y++)for(let x=radius+d;x<w-radius;x++){
      const i=base+y*w+x;
      if(rect(masked,x,y,radius)===0)F[i]=rect(sum,x,y,radius)/((2*radius+1)**2*3);
      if(x>=radius+1+d&&x<w-radius-1&&y>=radius+1&&y<h-radius-1&&rect(masked,x,y,radius+1)===0)
        C[i]=rect(sum,x,y,radius+1)/((2*radius+3)**2*3);
    }
  }
  return {F,C};
}
function texture(im,w,x,y,r){
  let sum=0,n=0;
  if(x-r<0||y-r<0||x+r>=w||y+r>=im.known.length/w)return 0;
  for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<x+r;i++){
    const p=j*w+i;
    if(!im.known[p]||!im.known[p+1])continue;
    n++;
    for(let k=0;k<3;k++)sum+=Math.abs(im.rgb[p*3+k]-im.rgb[(p+1)*3+k]);
  }
  return n?sum/(3*n):0;
}
function readScores(p,vol,x,y,reverse=false){
  const {w,h,d0,d1}=p,n=w*h;
  let disparity=0,cost=Infinity,gap=Infinity;
  for(let d=d0;d<=d1;d++){
    const q=reverse?x+d:x;
    if(q>=w)continue;
    const c=vol[(d-d0)*n+y*w+q];
    if(c<cost){disparity=d;cost=c;}
  }
  if(!disparity)return {state:codes.outside_support};
  for(let d=d0;d<=d1;d++){
    const q=reverse?x+d:x;
    if(Math.abs(d-disparity)<=1||q>=w)continue;
    gap=Math.min(gap,vol[(d-d0)*n+y*w+q]-cost);
  }
  if(disparity===d0||disparity===d1)return {state:codes.range_edge};
  if(cost>p.maxCost8)return {state:codes.high_cost};
  if(!Number.isFinite(gap)||gap<p.minGap8)return {state:codes.ambiguous};
  return {state:codes.supported,disparity,cost,gap};
}
function compareWitness(p,frame,x,y,d){
  const {w,h,radius:r,reference:L}=p;
  let m=0;
  if(y-r<0||y+r>=h||x-r<0||x+r>=w||x-r-d<0||x+r-d>w-1)return null;
  for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++){
    const px=i-d,a=Math.floor(px),u=px-a,at=j*w+a,b=j*w+i;
    if(!L.known[b]||!frame.known[at]||(u>1e-10&&(a+1>=w||!frame.known[at+1])))return null;
    for(let k=0;k<3;k++)m+=Math.abs(L.rgb[b*3+k]-((1-u)*frame.rgb[at*3+k]+(u>1e-10?u*frame.rgb[(at+1)*3+k]:0)));
  }
  return m/((2*r+1)**2*3);
}
function pixel(p,v,x,y) {
  const {w,h,radius:r,primary,reference}=p;
  if(x-r-1<0||x+r+1>=w||y-r-1<0||y+r+1>=h||!reference.known[y*w+x])return {state:codes.outside_support};
  if(texture(reference,w,x,y,r)<p.minTexture8)return {state:codes.low_texture};
  const F=readScores(p,v.F,x,y),C=readScores(p,v.C,x,y);
  if(F.state!==codes.supported)return F;
  if(C.state!==codes.supported||C.disparity!==F.disparity)return {state:codes.scale_disagree};
  const d=F.disparity;
  if(texture(primary,w,x-d,y,r)<p.minTexture8)return {state:codes.low_texture};
  const U=readScores(p,v.F,x-d,y,true),W=readScores(p,v.C,x-d,y,true);
  if(U.state!==codes.supported||W.state!==codes.supported||U.disparity!==d||W.disparity!==d)
    return {state:codes.reverse_disagrees};
  const depth=p.focalPx*primary.offsetM/d,bin=Math.round(depth/p.unitM),delivered=bin*p.unitM;
  if(bin<1||bin>Q||Math.abs(p.focalPx*primary.offsetM/delivered-d)>.25)return {state:codes.encoded_range};
  let supporting=0,maxWitness=0;
  for(const a of p.witnesses) {
    const expected=p.focalPx*a.offsetM/delivered,diff=1.5*Math.abs(a.offsetM/primary.offsetM);
    const cost=compareWitness(p,a,x,y,expected);
    if(cost===null)continue;
    if(cost>p.maxWitnessCost8)return {state:codes.witness_conflict};
    const rivals=[compareWitness(p,a,x,y,expected+diff),compareWitness(p,a,x,y,expected-diff)].filter(x=>x!==null);
    if(!rivals.length||Math.min(...rivals)-cost<p.minWitnessGap8)continue;
    maxWitness=Math.max(maxWitness,cost);supporting++;
  }
  if(!supporting)return {state:codes.weak_witness};
  return {state:codes.supported,d,bin,depth:delivered,maxWitness,supporting,score:F.cost,gap:F.gap};
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-rectified-stereo-plates'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('stereoPlate: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const q=rec(raw,['width','height','focalPx','unitM','reference','primary','witnesses','disparityPx','radius','minTexture8',
      'maxCost8','minGap8','maxWitnessCost8','minWitnessGap8'],14,need,'stereo');
    const {width:w,height:h,focalPx,unitM=.001,radius=1,minTexture8=6,maxCost8=13,minGap8=2.2,maxWitnessCost8=15,minWitnessGap8=2}=q,
      [d0,d1]=list(q.disparityPx,2,2,need,'integer disparity range');
    need(int(w,16,240)&&int(h,8,192)&&w*h<=maxPix&&num(focalPx,8,6000)&&num(unitM,.0001,.05)&&int(radius,1,3)&&
      int(d0,1,Math.min(w-4,60))&&int(d1,d0+4,Math.min(w-4,64))&&d1-d0<=48&&w*h*(d1-d0+1)<=1_200_000&&
      num(minTexture8,2,36)&&num(maxCost8,1,35)&&num(minGap8,.2,16)&&num(maxWitnessCost8,1,36)&&num(minWitnessGap8,.2,16),
      'invalid calibrated disparity limits, radiometry or per-pixel cost budget');
    const budget={left:maxText},reference=source(q.reference,w,h,s,need,budget);
    const observation=(a,k)=>{
      const f=rec(a,['offsetM','raster'],2,need,k);
      need(typeof f.offsetM==='number'&&(k==='primary'?num(f.offsetM,.01,8):num(Math.abs(f.offsetM),.01,12)),
        'supply a positive primary and a nonzero signed withheld baseline');
      return {offsetM:f.offsetM,...source(f.raster,w,h,s,need,budget)};
    };
    const primary=observation(q.primary,'primary'),witnesses=list(q.witnesses,1,2,need,'withheld views').map(a=>observation(a,'witness'));
    need(witnesses.every((a,i)=>Math.abs(a.offsetM-primary.offsetM)>=Math.max(.01,primary.offsetM*.22)&&
      Math.abs(a.offsetM)>=primary.offsetM*.50&&Math.abs(a.offsetM)<=primary.offsetM*3&&
      witnesses.slice(i+1).every(b=>Math.abs(a.offsetM-b.offsetM)>=.01)),
      'withheld baselines must be distinct and between half and triple primary magnitude');
    const base={...meta(),size:[w,h],unitM,focalPx,offsetM:primary.offsetM,witnessOffsetM:witnesses.map(v=>v.offsetM),legend},
      digest=[reference,primary,...witnesses].map(a=>a.digest).filter(Boolean);
    if(new Set(digest).size!==digest.length)return {...base,state:'blocked',issues:['repeated_decoded_view'],
      counts:null,depthImage:null,evidenceImage:null};
    const p={w,h,focalPx,unitM,radius,minTexture8,maxCost8,minGap8,maxWitnessCost8,minWitnessGap8,d0,d1,reference,primary,witnesses};
    const scores=costVolume(p),samples=[],n=w*h,depth=Buffer.alloc(n*2),D=Buffer.alloc(n*8),M=Buffer.alloc(n*3);
    const counts=Object.fromEntries(classes.map(k=>[k,0]));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,a=pixel(p,scores,x,y);
      samples.push(a);counts[classes[a.state]]++;colors[a.state].copy(M,i*3);
      if(a.state!==codes.supported)continue;
      depth.writeUInt16LE(a.bin,i*2);
      for(let j=0;j<3;j++)D.writeUInt16BE(a.bin,i*8+j*2);
      D.writeUInt16BE(Q,i*8+6);
    }
    const items=[],ok=counts.supported>0;
    if(ok)items.push({data:png(w,h,D,true),note:'16-bit axial depth codes, zero unknown, alpha marks evidence. Decode metres as code × unitM.'});
    items.push({data:png(w,h,M,false),note:'Status per reference pixel: stereo uniqueness, reverse and withheld-baseline evidence.'});
    const im=attach(s,items);
    if(!im)return {...base,state:'blocked',issues:['attachment_budget'],counts,depthImage:null,evidenceImage:null};
    const v={...base,state:!ok?'blocked':counts.supported===n?'solved':'partial',
      issues:ok?[]:['no_independently_supported_correspondence'],counts,depthImage:ok?im[0]:null,evidenceImage:im.at(-1)};
    originals.set(v,{session:session(),samples,p,depth,ok});return v;
  }
  function model(p){
    const a=p&&originals.get(p);
    need(a&&a.session===session(),'use the original solved stereo plate from this script');return a;
  }
  function probe(receipt,raw){
    const a=model(receipt),p=a.p;
    const points=list(raw,1,8,need,'probe pixels').map(q=>{
      const pixel=list(q,2,2,need,'probe pixel'),[x,y]=pixel;
      need(int(x,0,p.w-1)&&int(y,0,p.h-1),'probe outside stereo raster');
      const v=a.samples[y*p.w+x],head={pixel,status:classes[v.state]};
      if(v.state!==codes.supported)return {...head,depthM:null};
      const value=p.focalPx*p.primary.offsetM,d=v.d;
      return {...head,code16:v.bin,depthM:R(v.depth),disparityPx:d,samplingDepthRangeM:[R(value/(d+.5)),R(value/(d-.5))],
        primaryCost8:R(v.score),primaryGap8:R(v.gap),maxWitnessCost8:R(v.maxWitness),witnesses:v.supporting};
    });
    return {...meta(),state:'sampled',points};
  }
  function plate(receipt){
    const a=model(receipt),p=a.p;
    need(a.ok,'depth adapter needs supported source pixels');
    return {...meta(),state:'adapted',size:[p.w,p.h],focalPx:p.focalPx,unitM:p.unitM,
      rgb8:p.reference.rgb.toString('base64'),depth16le:a.depth.toString('base64')};
  }
  return {globals:{stereoPlate:{solve,probe,plate}}};
}
