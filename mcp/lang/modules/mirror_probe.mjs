// Ideal orthographic chrome-ball unprojection from supplied relative radiance plates.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {crc32,deflateSync,inflateSync} from 'node:zlib';

const tags=['environment map','mirror ball','chrome sphere','angular radiance','equirectangular','lighting','offline'];
export const api=[{
  name:'mirrorProbe.solve',
  sig:'mirrorProbe.solve({output:[width,height],frames,mapWhite?,previewEV?,minCos?,minBuilds?,minViewAngleDeg?,absTol?,relativeTol?})',
  returns:'{state,previewImage,radianceImage,evidenceImage,counts,visualConfirmed:null,executed:false}',
  required:['state','previewImage','radianceImage','evidenceImage','counts','visualConfirmed','executed'],
  tags,
  summary:'Offline: unwrap supplied calibrated orthographic chrome-ball samples into a 2:1 angular radiance map. Require withheld independently oriented ball samples, reject grazing/masked regions and conflicts, export actual 16-bit linear RGBA data, SDR preview and evidence PNG. No capture, material calibration, gameplay or HDR display evidence. See docs/mirror-probe.md.',
  example:'return mirrorProbe.solve({output:[96,48],frames,mapWhite:4})',
},{
  name:'mirrorProbe.probe',
  sig:'mirrorProbe.probe(original,[[x,y],...])',
  returns:'{state,points:[{pixel,direction,status,radiance?,code16?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Inspect exact stored relative radiance and known/unknown state at angular raster pixel centers. Returns world directions and independent supporting sample counts; no inferred lighting in unobserved directions.',
  example:'const s=mirrorProbe.solve(spec);return mirrorProbe.probe(s,[[30,24],[40,24]])',
}];

const meta=()=>({source:'supplied-orthographic-mirror-ball-plates',executed:false,visualConfirmed:null,liveConfirmed:null});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const pref=Buffer.from('89504e470d0a1a0a','hex'),pi=Math.PI,limit=76800,maxText=5*1024*1024,maxAttachments=12,maxOutput=8*1024*1024,Q=65535;
const clamp=x=>Math.max(0,Math.min(x,1));
const R=x=>Number(x.toFixed(7));
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const norm=x=>Math.hypot(...x);
const mul=(a,n)=>a.map(v=>v*n);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const unit=x=>mul(x,1/norm(x));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const enc=a=>Math.round(255*clamp(a<=.0031308?12.92*a:1.055*a**(1/2.4)-.055));
const srgb=Float64Array.from({length:256},(_,c)=>{const a=c/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const legend=Object.freeze({weak_build:'466e96',insufficient_view_angle:'6f6489',build_conflict:'c76f51',
  weak_witness:'7d8351',witness_conflict:'bd436c',export_range:'9469a8',supported:'e2ecd9'});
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
function vec(v,d,cap,need,name) {
  const x=list(v,d,d,need,name);need(x.every(u=>num(u,-cap,cap)),'unbounded '+name);return x;
}
function orient(v,need,name){
  const n=vec(v,3,100,need,name);need(norm(n)>1e-6,'invalid '+name);return unit(n);
}
function chunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,c,data=false){
  const d=data?2:1,stride=w*c*d,rows=Buffer.alloc(h*(stride+1)),ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=d*8;ih[9]=c===4?6:2;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,chunk('IHDR',ih),...(data?[]:[chunk('sRGB',Buffer.from([0]))]),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function paeth(a,b,c) {
  const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
  return da<=db&&da<=dc?a:db<=dc?b:c;
}
function unpack(bytes,w,h,format,need){
  need(bytes.subarray(0,8).equals(pref),'invalid PNG');
  let c=0,ended=false,after=false,tagged=false,chunks=0;
  const B=format==='linear16'?2:1,parts=[];
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,e-4);
    need(++chunks<=2048&&e<=bytes.length&&crc32(bytes.subarray(i+4,e-4))===bytes.readUInt32BE(e-4),'invalid PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR'){
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&p[8]===8*B&&[2,6].includes(p[9])&&
        p[10]===0&&p[11]===0&&p[12]===0,'unsupported PNG header, sample width or raster dimensions');
      c=p[9]===6?4:3;
    }else if(t==='IDAT'){
      need(c&&!after,'noncontiguous PNG data');parts.push(p);
    }else if(t==='IEND'){
      need(n===0&&e===bytes.length,'invalid PNG ending');ended=true;break;
    }else{
      need(['sRGB','pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'unsupported PNG color, image or animation chunk');
      if(t==='sRGB'){
        need(format==='srgb8'&&!tagged&&!parts.length&&n===1&&p[0]<=3,'PNG sRGB tag contradicts the supplied response');
        tagged=true;
      }
      if(parts.length)after=true;
    }
    i=e;
  }
  need(c&&parts.length&&ended,'incomplete PNG');
  const bpp=c*B,stride=w*bpp,size=h*(stride+1);
  let rows;
  try { rows=inflateSync(Buffer.concat(parts),{maxOutputLength:size}); }
  catch { need(false,'cannot inflate exact bounded PNG'); }
  need(rows.length===size,'incomplete PNG rows');
  const b=Buffer.alloc(w*h*bpp);
  for(let y=0,i=0,j=0;y<h;y++){
    const f=rows[i++];need(f<=4,'unsupported PNG row filter');
    for(let x=0;x<stride;x++,j++){
      const left=x>=bpp?b[j-bpp]:0,above=y?b[j-stride]:0,corner=y&&x>=bpp?b[j-stride-bpp]:0;
      const add=f===0?0:f===1?left:f===2?above:f===3?(left+above)>>1:paeth(left,above,corner);
      b[j]=rows[i++]+add;
    }
  }
  return {bytes:b,c,B};
}
function source(raw,w,h,format,s,need,budget){
  const a=rec(raw,['rgb8','rgba8','rgba16','png','image'],5,need,'source image'),ks=Object.keys(a),k=ks[0];
  need(ks.length===1,'supply one raw raster or PNG');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const z=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof z==='string'&&z.length&&z.length%4===0&&(budget.left-=z.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(z),
    'invalid base64 or encoded source budget exceeded');
  const bytes=Buffer.from(z,'base64');
  need(bytes.length&&bytes.toString('base64')===z,'noncanonical input encoding');
  if(k==='image'||k==='png')return unpack(bytes,w,h,format,need);
  const c=k==='rgb8'?3:4,B=k==='rgba16'?2:1;
  need((format==='linear16')===(B===2)&&bytes.length===w*h*c*B,'raw bytes do not match the declared format or dimensions');
  return {bytes,c,B};
}
function frame(q,s,need,budget){
  const a=rec(q,['id','role','imageSize','circle','toCamera','upHint','encoding','mapWhite','raster'],9,need,'frame');
  const {encoding='srgb8',mapWhite=1}=a,[w,h]=list(a.imageSize,2,2,need,'source size'),
    [cx,cy,r]=list(a.circle,3,3,need,'image circle');
  need(id(a.id)&&(a.role==='build'||a.role==='witness')&&int(w,8,480)&&int(h,8,480)&&w*h<=limit&&
    num(cx,0,w-1)&&num(cy,0,h-1)&&num(r,3,480)&&['srgb8','linear8','linear16'].includes(encoding)&&
    (encoding==='linear16'?num(mapWhite,.04,64):mapWhite===1),'invalid frame role, image, circle or sample properties');
  const N=orient(a.toCamera,need,'view direction'),H=orient(a.upHint,need,'up direction');
  need(Math.abs(dot(N,H))<=.02,'view and up hints must be nearly perpendicular');
  const U=unit(cross(H,N)),V=cross(N,U);
  const src=source(a.raster,w,h,encoding,s,need,budget);
  // Canonicalize decoded valid samples before a byte-reuse check. Changes to
  // empty matte/alpha or pixels outside the sphere do not create a new probe.
  const reference=Buffer.alloc(w*h*4*src.B);
  let valid=0;
  for(let i=0;i<w*h;i++){
    const n=i*4*src.B,at=i*src.c*src.B;
    if((i%w-cx)**2+(Math.floor(i/w)-cy)**2>=r*r)continue;
    if(src.c===4&&(src.bytes[at+3*src.B]!==255||(src.B===2&&src.bytes[at+7]!==255)))continue;
    src.bytes.copy(reference,n,at,at+3*src.B);
    reference.fill(255,n+3*src.B,n+4*src.B);
    valid++;
  }
  const digest=valid?createHash('sha256').update(reference).digest('hex'):null;
  return {id:a.id,role:a.role,w,h,cx,cy,r,N,U,V,
    image:src,encoding,mapWhite,digest};
}
function dir(x,y,w,h){
  const lon=2*pi*((x+.5)/w-.5),lat=pi*(.5-(y+.5)/h),cs=Math.cos(lat);
  return [Math.sin(lon)*cs,Math.cos(lon)*cs,Math.sin(lat)];
}
function gather(frame,D,minCos){
  const {N,U,V,cx,cy,r,w,h,encoding,mapWhite,image:{bytes,c,B}}=frame,t=add(D,N),len=norm(t);
  if(len<1e-10)return null;
  const n=mul(t,1/len);
  if(dot(n,N)<minCos)return null;
  const x=cx+r*dot(n,U),y=cy-r*dot(n,V),i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,P=[0,0,0];
  for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
    const wt=(dy?v:1-v)*(dx?u:1-u);if(wt<=1e-12)continue;
    const px=i+dx,py=j+dy,at=(py*w+px)*c*B;
    if(px<0||px>=w||py<0||py>=h||(px-cx)**2+(py-cy)**2>=r*r)return null;
    const get=k=>B===2?bytes.readUInt16BE(at+k*2):bytes[at+k];
    if(c===4&&get(3)!==(B===2?Q:255))return null;
    for(let k=0;k<3;k++){
      const s=get(k);
      P[k]+=wt*(encoding==='srgb8'?srgb[s]:B===2?s*mapWhite/Q:s/255);
    }
  }
  return P;
}
function evaluate(p,D) {
  const build=p.build.map(f=>({f,c:gather(f,D,p.minCos)})).filter(a=>a.c);
  if(build.length<p.minBuilds)return {state:codes.weak_build,builds:build.length,witnesses:0};
  if(p.minBuilds===2&&!build.some((a,i)=>build.slice(i+1).some(b=>dot(a.f.N,b.f.N)<p.viewCos)))
    return {state:codes.insufficient_view_angle,builds:build.length,witnesses:0};
  const comparable=(a,b)=>a.every((v,k)=>Math.abs(v-b[k])<=p.absTol+p.relativeTol*Math.max(v,b[k])+1e-12);
  if(build.some((a,i)=>build.slice(i+1).some(b=>!comparable(a.c,b.c))))
    return {state:codes.build_conflict,builds:build.length,witnesses:0};
  const A=mul(build.map(q=>q.c).reduce(add,[0,0,0]),1/build.length);
  if(A.some(a=>a>p.mapWhite+1e-12))return {state:codes.export_range,builds:build.length,witnesses:0};
  const bin=A.map(q=>Math.min(Q,Math.round(q*Q/p.mapWhite))),delivery=bin.map(q=>q*p.mapWhite/Q);
  const witnesses=p.witness.map(f=>({f,c:gather(f,D,p.minCos)})).filter(q=>q.c);
  const independent=witnesses.filter(a=>build.every(b=>dot(a.f.N,b.f.N)<p.viewCos));
  if(!independent.length)return {state:codes.weak_witness,builds:build.length,witnesses:0};
  if(witnesses.some(q=>!comparable(delivery,q.c)))return {state:codes.witness_conflict,builds:build.length,witnesses:independent.length};
  return {state:codes.supported,builds:build.length,witnesses:independent.length,bin,delivery};
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-orthographic-mirror-probes'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('mirrorProbe: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const q=rec(raw,['output','frames','mapWhite','previewEV','minCos','minBuilds','minViewAngleDeg','absTol','relativeTol'],9,need,'probe stack');
    const [w,h]=list(q.output,2,2,need,'output size'),{mapWhite=4,previewEV=0,minCos=.25,minBuilds=2,minViewAngleDeg=15,absTol=.035,relativeTol=.12}=q;
    need(int(w,16,480)&&int(h,8,240)&&w===2*h&&w*h<=limit,'need a 2:1 16–480 pixel output no larger than 76800 pixels');
    need(num(mapWhite,.04,64)&&num(previewEV,-8,8)&&num(minCos,.10,.95)&&int(minBuilds,1,2)&&num(minViewAngleDeg,5,75)&&
      num(absTol,.002,.2)&&num(relativeTol,.01,.3),'invalid angular, photometric or output guard');
    const budget={left:maxText},frames=list(q.frames,3,7,need,'frames').map(v=>frame(v,s,need,budget));
    const build=frames.filter(f=>f.role==='build'),witness=frames.filter(f=>f.role==='witness');
    need(new Set(frames.map(f=>f.id)).size===frames.length&&int(build.length,2,4)&&int(witness.length,1,3),
      'use 2–4 build and 1–3 withheld frames with distinct IDs');
    const flags={...meta(),output:[w,h],mapWhite,previewEV,legend,frames:frames.map(f=>({id:f.id,role:f.role}))};
    const digests=frames.map(f=>f.digest).filter(Boolean);
    if(new Set(digests).size!==digests.length)
      return {...flags,state:'blocked',issues:['repeated_decoded_probe'],counts:null,previewImage:null,radianceImage:null,evidenceImage:null};
    const p={w,h,build,witness,mapWhite,minCos,minBuilds,absTol,relativeTol,viewCos:Math.cos(minViewAngleDeg*pi/180)};
    const H=Buffer.alloc(w*h*8),S=Buffer.alloc(w*h*4),M=Buffer.alloc(w*h*3),mask=new Uint8Array(w*h),details=new Uint8Array(w*h*2);
    const counts=Object.fromEntries(classes.map(k=>[k,0])),exposure=2**previewEV;
    let at=0,maxDelivered=0,solidAngle=0;
    const rowAngle=Array.from({length:h},(_,y)=>Math.cos(pi*y/h)-Math.cos(pi*(y+1)/h));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++,at++){
      const a=evaluate(p,dir(x,y,w,h)),cls=a.state;
      mask[at]=cls;counts[classes[cls]]++;details[at*2]=a.builds;details[at*2+1]=a.witnesses;colors[cls].copy(M,at*3);
      if(!a.bin)continue;
      solidAngle+=rowAngle[y];
      maxDelivered=Math.max(maxDelivered,...a.delivery);H.writeUInt16BE(Q,at*8+6);
      const tone=exposure/(1+exposure*dot(a.delivery,[.2126,.7152,.0722]));
      for(let j=0;j<3;j++){H.writeUInt16BE(a.bin[j],at*8+j*2);S[at*4+j]=enc(a.delivery[j]*tone);}
      S[at*4+3]=255;
    }
    const items=[],ok=counts.supported>0;
    if(ok)items.push({data:png(w,h,S,4),note:'SDR tone-mapped equirectangular preview; not an HDR display image.'},
      {data:png(w,h,H,4,true),note:'16-bit linear RGBA angular radiance data. Multiply RGB / 65535 by mapWhite. Alpha is validity.'});
    items.push({data:png(w,h,M,3),note:'Direction-level support and withheld probe evidence.'});
    const ids=attach(s,items);
    if(!ids)return {...flags,state:'blocked',issues:['attachment_budget'],counts,previewImage:null,radianceImage:null,evidenceImage:null};
    const o={...flags,state:!ok?'blocked':counts.supported===w*h?'mapped':'partial',issues:ok?[]:['no_independently_supported_directions'],
      counts,solidAngleCoverage:R(clamp(solidAngle/(2*w))),maxDelivered:ok?R(maxDelivered):null,
      previewImage:ok?ids[0]:null,radianceImage:ok?ids[1]:null,evidenceImage:ids.at(-1)};
    originals.set(o,{session:session(),w,h,H,mapWhite,mask,details});return o;
  }
  function probe(receipt,raw){
    const m=receipt&&originals.get(receipt);
    need(m&&m.session===session(),'probe needs the original solved map from this script');
    const {w,h,H,mapWhite,mask,details}=m;
    const points=list(raw,1,8,need,'positions').map(q=>{
      const pixel=list(q,2,2,need,'map pixel'),[x,y]=pixel;
      need(int(x,0,w-1)&&int(y,0,h-1),'pixel outside angular raster');
      const i=y*w+x,state=mask[i],base={pixel,direction:dir(x,y,w,h).map(R),status:classes[state],
        buildSamples:details[2*i],independentWitnesses:details[2*i+1]};
      if(state!==codes.supported)return {...base,radiance:null};
      const code16=[0,1,2].map(c=>H.readUInt16BE(i*8+c*2));
      return {...base,code16,radiance:code16.map(v=>R(v*mapWhite/Q))};
    });
    return {...meta(),state:'sampled',points};
  }
  return {globals:{mirrorProbe:{solve,probe}}};
}
