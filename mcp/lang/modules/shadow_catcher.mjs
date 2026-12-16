// Registered-plate multiplication only. No geometry, light estimation or visual/live claim.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';
import {decodeStill} from './capture.mjs';

const tags=['shadow catcher','shadow transfer','penumbra','composite','VFX','evidence','offline'];
export const api=[{
  name:'shadowCatcher.solve',
  sig:'shadowCatcher.solve({width,height,encoding,pairs,region,controls,minLit8?,maxLit8?,minBuildSpan8?,minWitnessSpan8?,fitTol8?,witnessTol8?,controlTol8?,minDrop?})',
  returns:'{state, transmissionImage, evidenceImage, counts, issues, visualConfirmed:null, executed:false}',
  required:['state','transmissionImage','evidenceImage','counts','visualConfirmed','executed'],
  tags,
  summary:'Fit an image-space RGB shadow multiplier from 2–3 fixed, registered lit/occluded pairs. Check independent held-out measurements and unchanged textured frame controls before exporting the exact coefficient PNG and per-pixel support. Existing capture or lighting is not changed. See docs/shadow-catcher.md.',
  example:'return shadowCatcher.solve({width:64,height:48,encoding:"srgb8",pairs,region:[8,8,56,40],controls:[[0,0,8,8]]})',
},{
  name:'shadowCatcher.apply',
  sig:'shadowCatcher.apply(solveReceipt, {rgb8 | png | image})',
  returns:'{state, image, evidenceImage, counts, issues, visualConfirmed:null, executed:false}',
  required:['state','image','evidenceImage','counts','visualConfirmed','executed'],
  tags,
  summary:'Apply only a same-script Shadow Catcher result to a new registered opaque plate, and only where all destination channels lie inside their evidenced lit range. Leave protected, unknown and extrapolated pixels unchanged and label each in an evidence PNG.',
  example:'const plate=shadowCatcher.solve(spec); return shadowCatcher.apply(plate,{image:2})',
}];

const maxPixels=76800,maxText=5*1024*1024,maxAttachments=12,maxOutput=8*1024*1024;
const signature=Buffer.from('89504e470d0a1a0a','hex');
const colors=Object.freeze({
  outside:'25252b',unchanged:'6b9b9b',measured:'efebdc',weak_signal:'a15c98',
  weak_build:'347996',unphysical:'a1464f',build_error:'b07337',weak_witness:'5b7a44',
  witness_error:'c94574',weak_effect:'87836b',destination_out_of_range:'64b9db',
});
const labels=Object.keys(colors);
const code=Object.fromEntries(labels.map((label,i)=>[label,i]));
const palette=labels.map(label=>Buffer.from(colors[label],'hex'));
const meta=()=>({source:'supplied-registered-shadow-plates',visualConfirmed:null,executed:false});
const own=(o,k)=>Object.hasOwn(o,k);
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const clip=(n,a,b)=>Math.max(a,Math.min(n,b));
const id=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x);
const area=([l,t,r,b])=>(r-l)*(b-t);
const lin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const display=x=>255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
const srgb=Float64Array.from({length:256},(_,c)=>lin(c/255));
const linear=Float64Array.from({length:256},(_,c)=>c/255);

function record(raw,keys,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(raw)){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&own(d,'value'),'unexpected '+name+' field');
    out[k]=d.value;
  }
  return out;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const keys=Reflect.ownKeys(raw);
  need(keys.pop()==='length'&&keys.length===raw.length,'use dense '+name+' arrays');
  return keys.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&own(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function chunk(kind,bytes) {
  const b=Buffer.alloc(bytes.length+12);
  b.writeUInt32BE(bytes.length);
  b.write(kind,4,4,'ascii');
  bytes.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
  return b;
}
function png(w,h,pixels,c,asSrgb=false) {
  const width=w*c,scan=Buffer.alloc(h*(width+1)),ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=c===4?6:2;
  for(let y=0;y<h;y++) pixels.copy(scan,y*(width+1)+1,y*width,(y+1)*width);
  const flags=asSrgb?[chunk('sRGB',Buffer.from([0]))]:[];
  return Buffer.concat([signature,chunk('IHDR',ihdr),...flags,chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
function source(raw,w,h,encoding,s,need,budget) {
  const a=record(raw,['rgb8','png','image'],need,'raster');
  const keys=Object.keys(a);
  need(keys.length===1,'supply exactly one rgb8, png or image');
  const k=keys[0];
  need(k!=='image'||int(a.image,1,s.images.length)&&s.images[a.image-1]?.mimeType==='image/png','invalid current PNG attachment');
  const b=k==='image'?s.images[a.image-1].data:a[k];
  need(typeof b==='string'&&b.length&&b.length%4===0&&(budget.left-=b.length)>=0&&/^[A-Za-z0-9+/]+={0,2}$/.test(b),
    'invalid base64 or encoded source budget exceeded');
  const bytes=Buffer.from(b,'base64');
  need(bytes.length&&bytes.toString('base64')===b,'noncanonical input encoding');
  if(k==='rgb8') {
    need(bytes.length===w*h*3,'raw RGB does not match the declared raster');
    return bytes;
  }
  need(bytes.subarray(0,8).equals(signature),'invalid PNG');
  const allowed=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  for(let i=8;i+12<=bytes.length;) {
    const n=bytes.readUInt32BE(i),end=i+n+12,kind=bytes.toString('ascii',i+4,i+8);
    need(end<=bytes.length&&allowed.has(kind),'unsupported PNG chunk');
    need(kind!=='sRGB'||(encoding==='srgb8'&&n===1&&bytes[i+8]<=3),'PNG sRGB tag contradicts the declared encoding');
    i=end;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data:b,bytes:bytes.length,mimeType:'image/png'},480); }
  catch(e) { need(false,'cannot decode image: '+e.message); }
  if(im.channels===3)return im.px;
  const rgb=Buffer.alloc(w*h*3);
  for(let i=0,j=0;i<rgb.length;i+=3,j+=4) im.px.copy(rgb,i,j,j+3);
  return rgb;
}
function read(raw,s,need) {
  const a=record(raw,['width','height','encoding','pairs','region','controls','minLit8','maxLit8',
    'minBuildSpan8','minWitnessSpan8','fitTol8','witnessTol8','controlTol8','minDrop'],need,'spec');
  const {width:w,height:h,encoding,minLit8=45,maxLit8=245,minBuildSpan8=12,minWitnessSpan8=12,
    fitTol8=3,witnessTol8=4,controlTol8=2,minDrop=.075}=a;
  need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPixels&&(encoding==='linear8'||encoding==='srgb8'),
    'use a declared linear8 or srgb8 plate 8–480 pixels on each side and at most 76800 pixels');
  need(int(minLit8,24,128)&&int(maxLit8,160,250)&&int(minBuildSpan8,6,40)&&int(minWitnessSpan8,6,40)&&
    int(fitTol8,1,6)&&int(witnessTol8,1,8)&&int(controlTol8,0,5)&&num(minDrop,.03,.35),'invalid guard, floor or tolerance');
  const rect=(q,n,label)=>{
    const a=list(q,4,4,need,label);
    need(a.every((v,i)=>int(v,0,i%2?h:w))&&a[0]<a[2]&&a[1]<a[3]&&area(a)>=n,'invalid '+label+' rectangle');
    return a;
  };
  const region=rect(a.region,1,'effect'),controls=list(a.controls,1,4,need,'controls').map(q=>rect(q,16,'control'));
  const intersect=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
  need(controls.every((c,i)=>!intersect(c,region)&&controls.slice(0,i).every(q=>!intersect(c,q))),
    'controls must be disjoint and outside effect');
  const budget={left:maxText},ids=new Set();
  const pairs=list(a.pairs,3,5,need,'pairs').map(q=>{
    const f=record(q,['id','role','lit','occluded'],need,'pair');
    need(id(f.id)&&!ids.has(f.id)&&(f.role==='build'||f.role==='witness'),'use distinct build/witness pair IDs');
    ids.add(f.id);
    const lit=source(f.lit,w,h,encoding,s,need,budget),dark=source(f.occluded,w,h,encoding,s,need,budget);
    return {id:f.id,role:f.role,lit,dark,sha:createHash('sha256').update(lit).digest('hex')};
  });
  const build=pairs.filter(q=>q.role==='build'),check=pairs.filter(q=>q.role==='witness');
  need(int(build.length,2,3)&&int(check.length,1,2),'use 2–3 build pairs and 1–2 withheld witness pairs');
  return {w,h,encoding,table:encoding==='srgb8'?srgb:linear,out:
    x=>Math.round(clip(encoding==='srgb8'?display(x):x*255,0,255)),region,controls,minLit8,maxLit8,
    minBuildSpan8,minWitnessSpan8,fitTol8,witnessTol8,controlTol8,minDrop,pairs,build,check};
}
function supportControl(p,rect,ref) {
  const [l,t,r,b]=rect,min=[255,255,255],max=[0,0,0],n=area(rect);
  let change=0,worst=0,textured=0;
  for(let y=t;y<b;y++)for(let x=l;x<r;x++) {
    const i=(y*p.w+x)*3;
    let err=0,detail=0;
    for(let c=0;c<3;c++){
      const v=ref[i+c];
      min[c]=Math.min(min[c],v);max[c]=Math.max(max[c],v);
      if(x>l)detail=Math.max(detail,Math.abs(ref[i+c-3]-v));
      if(y>t)detail=Math.max(detail,Math.abs(ref[i+c-p.w*3]-v));
      for(const row of p.pairs) {
        err=Math.max(err,Math.abs(row.lit[i+c]-v),Math.abs(row.dark[i+c]-v),
          Math.abs(row.lit[i+c]-row.dark[i+c]));
      }
    }
    if(detail>=10)textured++;
    if(err>p.controlTol8)change++;
    worst=Math.max(worst,err);
  }
  const toneSpan8=Math.max(...min.map((q,i)=>max[i]-q));
  return {rect,pixels:n,changed:change,maxDelta8:worst,toneSpan8,detailPixels:textured,
    valid:change===0&&toneSpan8>=16&&textured>=Math.max(3,Math.ceil(n*.05))};
}
function measure(p,i,map,low,high) {
  let buildSpan=0, maxBuild=0,maxCheck=0,maxDrop=0,maxDifference=0;
  const witnessSeparations=p.check.map(q=>p.build.map(()=>0));
  const result=[0,0,0];
  for(let c=0;c<3;c++) {
    const j=i+c;
    let lo=255,hi=0,sxx=0,sxy=0,baseLo=255,baseHi=0;
    for(const q of p.pairs) {
      const l=q.lit[j],d=q.dark[j];
      if(l<p.minLit8||l>p.maxLit8)return code.weak_signal;
      if(d>l+(q.role==='build'?p.fitTol8:p.witnessTol8))return code.unphysical;
      lo=Math.min(lo,l);hi=Math.max(hi,l);maxDifference=Math.max(maxDifference,Math.abs(l-d));
    }
    for(const q of p.build) {
      const l=q.lit[j];
      baseLo=Math.min(baseLo,l);baseHi=Math.max(baseHi,l);
      const x=p.table[l];
      sxx+=x*x;sxy+=x*p.table[q.dark[j]];
    }
    buildSpan=Math.max(buildSpan,baseHi-baseLo);
    for(let a=0;a<p.check.length;a++)for(let b=0;b<p.build.length;b++)
      witnessSeparations[a][b]=Math.max(witnessSeparations[a][b],Math.abs(p.check[a].lit[j]-p.build[b].lit[j]));
    const b=Math.round(clip(sxy/sxx,0,1)*255);
    result[c]=b;
    maxDrop=Math.max(maxDrop,1-b/255);
    for(const q of p.build)maxBuild=Math.max(maxBuild,Math.abs(p.out(p.table[q.lit[j]]*b/255)-q.dark[j]));
    for(const q of p.check)maxCheck=Math.max(maxCheck,Math.abs(p.out(p.table[q.lit[j]]*b/255)-q.dark[j]));
    low[j]=lo;high[j]=hi;
  }
  if(buildSpan<p.minBuildSpan8)return code.weak_build;
  if(maxBuild>p.fitTol8)return code.build_error;
  if(witnessSeparations.some(row=>row.some(d=>d<p.minWitnessSpan8)))return code.weak_witness;
  if(maxCheck>p.witnessTol8)return code.witness_error;
  if(maxDifference<=p.controlTol8) {
    // Conservatively require deviations from an exact identity map to agree, too.
    map.fill(255,i,i+3);
    return code.unchanged;
  }
  if(maxDrop<p.minDrop)return code.weak_effect;
  map.set(result,i);
  return code.measured;
}
const count=status=>{
  const counts=Object.fromEntries(labels.map(q=>[q,0]));
  for(const v of status)counts[labels[v]]++;
  return counts;
};
function evidence(status,w,h) {
  const raw=Buffer.alloc(w*h*3);
  for(let i=0;i<status.length;i++)palette[status[i]].copy(raw,i*3);
  return png(w,h,raw,3,true);
}
function transferImage(status,map,w,h) {
  const rgba=Buffer.alloc(w*h*4);
  for(let i=0;i<status.length;i++)if(status[i]===code.measured||status[i]===code.unchanged) {
    map.copy(rgba,i*4,i*3,i*3+3);rgba[i*4+3]=255;
  }
  return png(w,h,rgba,4);
}
function push(s,images) {
  if(s.images.length+images.length>maxAttachments||s.images.reduce((n,q)=>n+Math.ceil((q.data?.length??0)*.75),0)+
      images.reduce((n,q)=>n+Math.ceil(q.data.length*.75),0)>maxOutput)return null;
  const ids=[];
  for(const q of images){
    s.images.push({...q,mimeType:'image/png',via:'supplied-shadow-plates'});
    ids.push(s.images.length);
  }
  return ids;
}

export function install({GtaError,E,s}) {
  const need=(ok,msg)=>{if(!ok)throw new GtaError(msg);}, originals=new WeakMap();
  const session=()=>E?.als?.getStore?.()??s;
  function solve(raw) {
    const p=read(raw,s,need), controls=p.controls.map(c=>supportControl(p,c,p.build[0].lit));
    const issues=[];
    if(new Set(p.pairs.map(q=>q.sha)).size!==p.pairs.length)issues.push('repeated_lit_plate');
    if(controls.some(q=>q.changed))issues.push('control_drift');
    if(controls.some(q=>!q.valid&&!q.changed))issues.push('control_weak_texture');
    const base={...meta(),encoding:p.encoding,width:p.w,height:p.h,region:p.region,controls,legend:colors,pairs:p.pairs.map(q=>({id:q.id,role:q.role}))};
    if(issues.length)return {...base,state:'blocked',issues,transmissionImage:null,evidenceImage:null,counts:null};
    const [l,t,r,b]=p.region,n=p.w*p.h,status=new Uint8Array(n),map=Buffer.alloc(n*3),low=Buffer.alloc(n*3),high=Buffer.alloc(n*3);
    for(let y=t;y<b;y++)for(let x=l;x<r;x++){
      const j=y*p.w+x;status[j]=measure(p,3*j,map,low,high);
    }
    const counts=count(status),known=counts.measured+counts.unchanged;
    const items=[];
    if(known)items.push({data:transferImage(status,map,p.w,p.h),
      note:'Linear RGB coefficient bytes. Opaque = measured/unchanged, transparent = no model; not a display image.'});
    items.push({data:evidence(status,p.w,p.h),note:'Shadow Catcher fitted-pixel support classes for supplied plates.'});
    const ids=push(s,items);
    if(!ids)return {...base,state:'blocked',issues:['attachment_budget'],counts,transmissionImage:null,evidenceImage:null};
    const state=known===0?'blocked':known===area(p.region)?'fitted':'partial';
    if(known===0)issues.push('no_evidenced_pixels');
    else if(!counts.measured)issues.push('no_shadow_pixels');
    const receipt={...base,state,issues,counts,transmissionImage:known?ids[0]:null,evidenceImage:ids.at(-1)};
    if(known)originals.set(receipt,{session:session(),p,status,map,low,high});
    return receipt;
  }
  function apply(receipt,raw) {
    const m=receipt&&originals.get(receipt);
    need(m&&m.session===session(),'apply needs the original fitted Shadow Catcher receipt from this script');
    const {p,status,map,low,high}=m;
    const plate=source(raw,p.w,p.h,p.encoding,s,need,{left:maxText});
    const dest=Buffer.from(plate),result=status.slice();
    let changed=0,quantizedIdentity=0;
    for(let k=0;k<status.length;k++) {
      if(status[k]!==code.measured)continue;
      const i=k*3;
      if([0,1,2].some(c=>plate[i+c]<low[i+c]||plate[i+c]>high[i+c])) {
        result[k]=code.destination_out_of_range;continue;
      }
      let diff=false;
      for(let c=0;c<3;c++) {
        const j=i+c;
        dest[j]=p.out(p.table[plate[j]]*map[j]/255);
        diff ||= dest[j]!==plate[j];
      }
      if(diff)changed++;else quantizedIdentity++;
    }
    const counts=count(result),base={...meta(),encoding:p.encoding,width:p.w,height:p.h,region:p.region,
      counts,changed,quantizedIdentity,legend:colors};
    const ids=push(s,[
      {data:png(p.w,p.h,dest,3,p.encoding==='srgb8'),note:'Shadow Catcher composite of supplied pixels. Unsupported destination samples left unchanged.'},
      {data:evidence(result,p.w,p.h),note:'Shadow Catcher transfer status, including destination extrapolation refusals.'},
    ]);
    if(!ids)return {...base,state:'blocked',issues:['attachment_budget'],changed:0,quantizedIdentity:0,
      image:null,evidenceImage:null};
    const state=changed===0?'unchanged':counts.measured+counts.unchanged===area(p.region)?'applied':'partial';
    const issues=[];
    if(counts.destination_out_of_range)issues.push('destination_out_of_range');
    if(changed===0)issues.push('no_changed_pixels');
    return {...base,state,issues,image:ids[0],evidenceImage:ids[1]};
  }
  return {globals:{shadowCatcher:{solve,apply}}};
}
