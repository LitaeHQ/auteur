// Controlled Lambertian photometric stereo from supplied registered linear images.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {crc32,deflateSync,inflateSync} from 'node:zlib';

const tags=['photometric stereo','normal map','diffuse albedo','controlled lights','surface shape','image plate','offline'];
export const api=[{
  name:'photometricPlate.solve',
  sig:'photometricPlate.solve({width,height,ambient,frames,controls,crop?,toward?,albedoWhite?,minSignal?,clipFraction?,absTol?,relativeTol?,colorNormalDeg?,minFacingCos?,maxCondition?,minWitnessAngleDeg?})',
  returns:'{state,normalImage,albedoImage,evidenceImage,counts,controls,executed:false,visualConfirmed:null}',
  required:['state','normalImage','albedoImage','evidenceImage','counts','executed','visualConfirmed'],
  tags,
  summary:'Offline: recover per-pixel normals and diffuse albedo from registered known-linear image plates and calibrated directional RGB changes. Require conditioned independent lit builds, cross-channel normal agreement, withheld lighting checks and known-normal controls. Delivers true 16-bit RGBA data maps and an evidence PNG. See docs/photometric-plate.md.',
  example:'return photometricPlate.solve({width,height,ambient,frames,controls:[{id:"flat",rect:[0,0,8,8],normal:[0,0,1]}]})',
},{
  name:'photometricPlate.probe',
  sig:'photometricPlate.probe(original,[[x,y],...])',
  returns:'{state,points:[{pixel,status,normal?,albedo?,normalCode16?,albedoCode16?}],executed:false,visualConfirmed:null}',
  required:['state','points','executed','visualConfirmed'],
  tags,
  summary:'Read actual exported normal/albedo codes and their decoded values at retained source pixels, or explicit missing-data reason. Does not determine physical surface shape beyond the supplied controlled-light model.',
  example:'const p=photometricPlate.solve(spec);return photometricPlate.probe(p,[[12,8],[20,12]])',
}];

const meta=()=>({source:'supplied-registered-controlled-linear-light-plates',executed:false,visualConfirmed:null,worldGeometryConfirmed:null});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const pref=Buffer.from('89504e470d0a1a0a','hex'),pi=Math.PI,Q=65535,maxPix=76800,maxText=6*1024*1024,maxAttachments=12,maxOutput=8*1024*1024;
const clamp=x=>Math.max(0,Math.min(x,1));
const R=x=>Number(x.toFixed(7));
const RV=a=>a.map(R);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const norm=x=>Math.hypot(...x);
const mul=(a,n)=>a.map(v=>v*n);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const unit=x=>mul(x,1/norm(x));
const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b))))*180/pi;
const legend=Object.freeze({ambient_unavailable:'797486',weak_build:'466e96',ill_conditioned:'696ab9',mixed_normals:'c46149',
  back_facing:'715447',albedo_range:'9469a8',build_conflict:'be7644',weak_witness:'858f58',
  witness_conflict:'bd436c',supported:'e2ecd9'});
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
function orient(v,need,name){
  const n=list(v,3,3,need,name);
  need(n.every(x=>num(x,-100,100))&&norm(n)>1e-6,'invalid '+name);return unit(n);
}
function rect(raw,w,h,need,name){
  const r=list(raw,4,4,need,name);need(r.every((v,i)=>int(v,0,i%2?h:w))&&r[0]<r[2]&&r[1]<r[3],'invalid '+name);
  return r;
}
function hunk(t,d){
  const b=Buffer.alloc(d.length+12);
  b.writeUInt32BE(d.length);b.write(t,4,4,'ascii');d.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function png(w,h,b,data){
  const stride=w*(data?8:3),rows=Buffer.alloc(h*(stride+1)),ih=Buffer.alloc(13);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=data?16:8;ih[9]=data?6:2;
  for(let y=0;y<h;y++)b.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([pref,hunk('IHDR',ih),...(data?[]:[hunk('sRGB',Buffer.from([0]))]),
    hunk('IDAT',deflateSync(rows)),hunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function paeth(a,b,c) {
  const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);
  return da<=db&&da<=dc?a:db<=dc?b:c;
}
function decodePNG(bytes,w,h,need){
  need(bytes.subarray(0,8).equals(pref),'invalid PNG');
  let c=0,B=0,ended=false,after=false,nChunks=0;
  const parts=[];
  for(let i=8;i+12<=bytes.length;){
    const n=bytes.readUInt32BE(i),e=i+n+12,t=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,e-4);
    need(++nChunks<=2048&&e<=bytes.length&&crc32(bytes.subarray(i+4,e-4))===bytes.readUInt32BE(e-4),'invalid image PNG chunk');
    need(i!==8||t==='IHDR','missing first PNG header');
    if(t==='IHDR'){
      need(i===8&&n===13&&p.readUInt32BE(0)===w&&p.readUInt32BE(4)===h&&[8,16].includes(p[8])&&[2,6].includes(p[9])&&
        p[10]===0&&p[11]===0&&p[12]===0,'need declared dimensions and noninterlaced RGB(A)8 or RGB(A)16');
      c=p[9]===6?4:3;B=p[8]/8;
    }else if(t==='IDAT'){
      need(c&&!after,'noncontiguous PNG data');parts.push(p);
    }else if(t==='IEND'){
      need(n===0&&e===bytes.length,'invalid PNG ending');ended=true;break;
    }else{
      need(['pHYs','tEXt','zTXt','iTXt','tIME'].includes(t),'light plate must be linear data, without color-profile or animation chunks');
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
function source(raw,w,h,s,need,budget,clipFraction){
  const keys=['rgb8','rgba8','rgba16','png','image'],a=rec(raw,[...keys,'mapWhite'],6,need,'source image'),
    specified=keys.filter(k=>Object.hasOwn(a,k)),k=specified[0],M=a.mapWhite??1;
  need(specified.length===1&&num(M,.05,12),'supply one linear raster and a valid code-white scale');
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof b==='string'&&b.length&&b.length%4===0&&(budget.left-=b.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or source budget exceeded');
  const file=Buffer.from(b,'base64');
  need(file.length&&file.toString('base64')===b,'noncanonical input encoding');
  let encoded;
  if(k==='image'||k==='png')encoded=decodePNG(file,w,h,need);
  else {
    const c=k==='rgb8'?3:4,B=k==='rgba16'?2:1;
    need(file.length===w*h*c*B,'raw input dimensions do not match linear code size');
    encoded={bytes:file,c,B};
  }
  const {bytes,c,B}=encoded,top=B===2?Q:255,n=w*h;
  const rgb=new Float64Array(n*3),known=new Uint8Array(n),clipped=new Uint8Array(n*3),canonical=Buffer.alloc(n*4*B);
  let valid=0;
  for(let i=0;i<n;i++){
    const at=i*c*B,get=j=>B===2?bytes.readUInt16BE(at+j*2):bytes[at+j];
    if(c===4&&get(3)!==top)continue;
    known[i]=1;valid++;
    bytes.copy(canonical,i*4*B,at,at+3*B);
    canonical.fill(255,i*4*B+3*B,i*4*B+4*B);
    for(let j=0;j<3;j++){
      const q=get(j);
      rgb[i*3+j]=q*M/top;
      if(q>=top*clipFraction)clipped[i*3+j]=1;
    }
  }
  return {rgb,known,clipped,clipLevel:M*clipFraction,
    digest:valid?createHash('sha256').update(canonical).digest('hex'):null};
}
function inverse(A){
  const B=A.map((r,i)=>[...r,...[0,1,2].map(j=>i===j?1:0)]);
  for(let k=0;k<3;k++){
    let j=k;
    for(let i=k+1;i<3;i++)if(Math.abs(B[i][k])>Math.abs(B[j][k]))j=i;
    if(Math.abs(B[j][k])<1e-10)return null;
    [B[k],B[j]]=[B[j],B[k]];
    const p=B[k][k];for(let q=k;q<6;q++)B[k][q]/=p;
    for(let i=0;i<3;i++)if(i!==k){
      const f=B[i][k];for(let q=k;q<6;q++)B[i][q]-=f*B[k][q];
    }
  }
  return B.map(x=>x.slice(3));
}
const inf=A=>Math.max(...A.map(r=>r.reduce((n,x)=>n+Math.abs(x),0)));
const decodeNormal=q=>unit(q.map(a=>2*a/Q-1));
function basis(p,bits){
  if(p.cache.has(bits))return p.cache.get(bits);
  const subset=p.build.filter((_,k)=>bits&(1<<k));
  let out={subset,kind:codes.weak_build};
  if(subset.length>=4){
    const A=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>subset.reduce((n,q)=>n+q.direction[i]*q.direction[j],0)));
    const inv=inverse(A),cond=inv?inf(A)*inf(inv):Infinity;
    out=cond<=p.maxCondition?{inv,subset}:{subset,kind:codes.ill_conditioned};
  }
  p.cache.set(bits,out);return out;
}
function assess(p,row,i,E,N,albedo){
  if(!row.known[i])return {valid:false,compare:false};
  const cosine=Math.max(0,dot(N,row.direction)),good=[];
  let lum=true;
  for(let k=0;k<3;k++){
    const j=i*3+k,val=E[j]+albedo[k]*row.power[k]*cosine,obs=row.rgb[j],
      tol=p.absTol+p.relativeTol*Math.max(obs,val);
    if(row.clipped[j]){good.push(val>=row.clipLevel-tol);lum=false;}
    else {
      good.push(Math.abs(obs-val)<=tol);
      if(obs-E[j]<p.minSignal||val-E[j]<p.minSignal)lum=false;
    }
  }
  return {valid:good.every(Boolean),compare:true,lum};
}
function solvePixel(p,i) {
  const E=p.ambient.rgb;
  if(!p.ambient.known[i]||[0,1,2].some(c=>p.ambient.clipped[i*3+c]))return {state:codes.ambient_unavailable};
  let bits=0;
  p.build.forEach((v,k)=>{
    if(v.known[i]&&[0,1,2].every(c=>!v.clipped[i*3+c]&&v.rgb[i*3+c]-E[i*3+c]>=p.minSignal))bits|=1<<k;
  });
  const a=basis(p,bits);
  if(!a.inv)return {state:a.kind};
  const normals=[],magnitudes=[];
  for(let c=0;c<3;c++){
    const b=[0,0,0],j=i*3+c;
    for(const f of a.subset)for(let k=0;k<3;k++)b[k]+=f.direction[k]*(f.rgb[j]-E[j])/f.power[c];
    const g=a.inv.map(v=>dot(v,b)),n=norm(g);
    if(n<1e-9)return {state:codes.weak_build};
    normals.push(mul(g,1/n));magnitudes.push(n);
  }
  if(normals.some((v,i)=>normals.slice(i+1).some(q=>angle(v,q)>p.colorNormalDeg)))return {state:codes.mixed_normals};
  const n=unit(normals.map((q,i)=>mul(q,magnitudes[i])).reduce(add,[0,0,0])),normalCode=n.map(q=>Math.round(Q*clamp((q+1)/2))),N=decodeNormal(normalCode);
  if(dot(N,p.toward)<p.minFacingCos)return {state:codes.back_facing};
  if(a.subset.some(v=>dot(N,v.direction)<=1e-5))return {state:codes.build_conflict};
  const albedo=[];
  for(let c=0;c<3;c++){
    let x=0,y=0;
    for(const f of a.subset){
      const g=f.power[c]*dot(N,f.direction);
      x+=g*g;y+=g*(f.rgb[i*3+c]-E[i*3+c]);
    }
    const r=y/x;
    if(!num(r,.0001,p.albedoWhite+1e-10))return {state:codes.albedo_range};
    albedo.push(Math.round(Q*clamp(r/p.albedoWhite)));
  }
  const delivered=albedo.map(v=>v*p.albedoWhite/Q);
  if(p.build.some(q=>{const a=assess(p,q,i,E,N,delivered);return a.compare&&!a.valid;}))return {state:codes.build_conflict};
  const W=p.witness.map(q=>assess(p,q,i,E,N,delivered));
  if(W.some(q=>q.compare&&!q.valid))return {state:codes.witness_conflict};
  if(!W.some(q=>q.lum))return {state:codes.weak_witness};
  return {state:codes.supported,N:normalCode,A:albedo,buildCount:a.subset.length,witnessCount:W.filter(q=>q.lum).length};
}
function attach(s,items) {
  if(s.images.length+items.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      items.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of items){s.images.push({...q,mimeType:'image/png',via:'supplied-controlled-linear-light-plates'});ids.push(s.images.length);}
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('photometricPlate: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const q=rec(raw,['width','height','ambient','frames','controls','crop','toward','albedoWhite','minSignal','clipFraction','absTol','relativeTol',
      'colorNormalDeg','minFacingCos','maxCondition','minWitnessAngleDeg'],16,need,'plate');
    const {width:w,height:h,albedoWhite=1,minSignal=.018,clipFraction=.985,absTol=.012,relativeTol=.07,colorNormalDeg=7,
      minFacingCos=.15,maxCondition=45,minWitnessAngleDeg=8}=q;
    need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPix&&num(albedoWhite,.2,3)&&num(minSignal,.004,.12)&&num(clipFraction,.85,.999)&&
      num(absTol,.002,.1)&&num(relativeTol,.01,.2)&&num(colorNormalDeg,1,20)&&num(minFacingCos,0,.8)&&num(maxCondition,5,150)&&
      num(minWitnessAngleDeg,4,30),'invalid image size or lighting guard');
    const toward=orient(q.toward??[0,0,1],need,'toward-camera axis'),crop=q.crop===undefined?[0,0,w,h]:rect(q.crop,w,h,need,'crop');
    const budget={left:maxText},ambient=source(q.ambient,w,h,s,need,budget,clipFraction),ids=new Set(),controlIds=new Set();
    const frames=list(q.frames,5,8,need,'lighting frames').map(raw=>{
      const a=rec(raw,['id','role','direction','power','image'],5,need,'lighting frame');
      need(id(a.id)&&!ids.has(a.id)&&(a.role==='build'||a.role==='witness'),'invalid or duplicate frame ID/role');ids.add(a.id);
      const power=list(a.power,3,3,need,'RGB light power');
      need(power.every(v=>num(v,.05,5)),'invalid calibrated RGB light power');
      return {id:a.id,role:a.role,direction:orient(a.direction,need,'light direction'),power,
        ...source(a.image,w,h,s,need,budget,clipFraction)};
    });
    const build=frames.filter(a=>a.role==='build'),witness=frames.filter(a=>a.role==='witness'),
      guard=Math.cos(minWitnessAngleDeg*pi/180);
    need(int(build.length,4,6)&&int(witness.length,1,2)&&build.every((q,i)=>build.slice(i+1).every(a=>dot(a.direction,q.direction)<.99996))&&
      witness.every((q,i)=>[...build,...witness.slice(i+1)].every(a=>dot(a.direction,q.direction)<guard)),
      'supply 4–6 distinct build and 1–2 angularly separated withheld directions');
    const controls=list(q.controls,1,4,need,'control patches').map(raw=>{
      const a=rec(raw,['id','rect','normal','toleranceDeg','minSupport'],5,need,'control');
      const {toleranceDeg=4,minSupport=.85}=a,box=rect(a.rect,w,h,need,'control rectangle');
      need(id(a.id)&&!controlIds.has(a.id)&&(box[2]-box[0])*(box[3]-box[1])>=9&&num(toleranceDeg,.5,15)&&num(minSupport,.7,1),
        'invalid control label, size or tolerance');
      controlIds.add(a.id);
      return {id:a.id,box,normal:orient(a.normal,need,'control normal'),toleranceDeg,minSupport};
    });
    const p={w,h,crop,albedoWhite,minSignal,absTol,relativeTol,maxCondition,colorNormalDeg,minFacingCos,toward,
      build,witness,ambient,cache:new Map()},base={...meta(),crop:[...crop],albedoWhite,legend};
    const digests=[ambient,...frames].map(d=>d.digest).filter(Boolean);
    if(new Set(digests).size!==digests.length)return {...base,state:'blocked',issues:['repeated_decoded_plate'],
      controls:[],counts:null,normalImage:null,albedoImage:null,evidenceImage:null};
    const samples=Array.from({length:w*h},(_,i)=>solvePixel(p,i));
    const checks=controls.map(a=>{
      let n=0,good=0,worst=0;
      const [x0,y0,x1,y1]=a.box;
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const b=samples[y*w+x];if(b.state!==codes.supported)continue;
        n++;
        const err=angle(a.normal,decodeNormal(b.N));worst=Math.max(worst,err);
        if(err<=a.toleranceDeg)good++;
      }
      const total=(x1-x0)*(y1-y0);
      return {id:a.id,valid:n/total>=a.minSupport&&good===n,supported:n,total,worstNormalDeg:n?R(worst):null};
    });
    const [l,t,r,b]=crop,ow=r-l,oh=b-t,ok=checks.every(q=>q.valid);
    const counts=Object.fromEntries(classes.map(k=>[k,0])),N=Buffer.alloc(ow*oh*8),A=Buffer.alloc(ow*oh*8),D=Buffer.alloc(ow*oh*3);
    let at=0;
    for(let y=t;y<b;y++)for(let x=l;x<r;x++,at++){
      const q=samples[y*w+x];
      counts[classes[q.state]]++;
      colors[q.state].copy(D,at*3);
      if(!ok||q.state!==codes.supported)continue;
      q.N.forEach((v,c)=>N.writeUInt16BE(v,at*8+c*2));
      q.A.forEach((v,c)=>A.writeUInt16BE(v,at*8+c*2));
      N.writeUInt16BE(Q,at*8+6);A.writeUInt16BE(Q,at*8+6);
    }
    const issues=[];
    if(!ok)issues.push('known_normal_controls_failed');
    if(!counts.supported)issues.push('no_independently_supported_pixels');
    const have=ok&&counts.supported>0,items=[];
    if(have)items.push({data:png(ow,oh,N,true),note:'16-bit RGB normal codes mapped from signed components; alpha is validity.'},
      {data:png(ow,oh,A,true),note:'16-bit linear diffuse albedo data. RGB / 65535 times albedoWhite; alpha is validity.'});
    items.push({data:png(ow,oh,D,false),note:'Pixel-level evidence for controlled Lambertian model, including rejected witnesses.'});
    const im=attach(s,items);
    if(!im)return {...base,state:'blocked',issues:['attachment_budget'],counts,controls:checks,normalImage:null,albedoImage:null,evidenceImage:null};
    const v={...base,state:!have?'blocked':counts.supported===ow*oh?'solved':'partial',issues,controls:checks,counts,
      normalImage:have?im[0]:null,albedoImage:have?im[1]:null,evidenceImage:im.at(-1)};
    if(have)originals.set(v,{session:session(),samples,w,crop,albedoWhite});return v;
  }
  function probe(receipt,raw){
    const a=receipt&&originals.get(receipt);
    need(a&&a.session===session(),'probe needs the original solved plate from this script');
    const [l,t,r,b]=a.crop;
    const points=list(raw,1,8,need,'probe pixels').map(q=>{
      const pixel=list(q,2,2,need,'probe pixel'),[x,y]=pixel;
      need(int(x,l,r-1)&&int(y,t,b-1),'probe outside exported crop');
      const p=a.samples[y*a.w+x],head={pixel,status:classes[p.state]};
      if(p.state!==codes.supported)return {...head,normal:null,albedo:null};
      return {...head,normal:RV(decodeNormal(p.N)),albedo:RV(p.A.map(v=>v*a.albedoWhite/Q)),normalCode16:[...p.N],
        albedoCode16:[...p.A],builds:p.buildCount,witnesses:p.witnessCount};
    });
    return {...meta(),state:'sampled',points};
  }
  return {globals:{photometricPlate:{solve,probe}}};
}
