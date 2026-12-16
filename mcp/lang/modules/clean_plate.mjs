// Restore supported pixels only. Never infer a hidden surface or register,
// capture, inspect or inpaint an image.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { crc32, deflateSync } from 'node:zlib';
import { decodeStill } from './capture.mjs';

export const api=[{
  name:'cleanPlate.build',sig:'cleanPlate.build({width,height,frames,controls,region?,minBuild=2,minCheck=1,tol8=3,checkTol8=5,controlTol8=4,controlChangePct=2,controlTexture8=8,mask=true})',
  returns:'{state:"complete"|"partial"|"blocked", image, maskImage, counts, regions, controls, issues, visualConfirmed:null, executed:false}',
  required:['state','image','maskImage','counts','visualConfirmed','executed'],
  tags:['clean plate','compositing','opaque raster','occlusion','empty background','restore background','VFX','evidence mask','offline','alpha'],
  summary:'Offline. Recover a background image from 3–9 supplied aligned opaque encoded RGB8 frames. Declare per-frame foreground exclusion rectangles, build versus withheld check frames, and unchanged textured controls. Copy actual agreeing unmasked pixels only, with withheld support; uncovered or disputed pixels stay transparent. PNG attachment plus optional evidence mask. No files loaded, camera, tracking, inpainting, fresh capture or actual background/visibility claim. See docs/clean-plate.md.',
  example:'return cleanPlate.build({width:64,height:48,frames:alignedFrames,controls:[[0,0,8,8]],region:[8,8,56,40]})',
},{
  name:'cleanPlate.trace',sig:'cleanPlate.trace(plate, [[x,y], ...])',
  returns:'{rows, region, visualConfirmed:null, executed:false}',
  required:['rows','region','visualConfirmed','executed'],
  tags:['clean plate','compositing','evidence','trace pixels','unknown','offline'],
  summary:'Inspect 1–8 source-raster pixels using the original control-accepted same-script cleanPlate.build report. Lists admitted build and withheld RGB values, excluded frame IDs, max channel distances and exact selected RGB source. Takes full-image XY indices, not crop positions. No newly observed samples or provenance claim.',
  example:'const p=cleanPlate.build({width:64,height:48,frames:alignedFrames,controls:[[0,0,8,8]]}); return cleanPlate.trace(p,[[12,14]])',
}];

const meta=()=>({source:'supplied-aligned-rgb8',visualConfirmed:null,executed:false});
const maxPixels=129600, maxIn=4*1024*1024, maxOut=8*1024*1024, maxPictures=12;
const PNG=Buffer.from('89504e470d0a1a0a','hex');
const classes=['supported','build_short','build_disagree','check_short','check_disagree'];
const palette=[
  [235,242,245], [46,117,209], [204,52,55], [224,154,30], [145,81,197],
];
const num=(n,a,b)=>Number.isFinite(n)&&a<=n&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&a<=n&&n<=b;
const label=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const round=x=>Number(x.toFixed(5));
const counted=(m,keys)=>Object.fromEntries(keys.map(k=>[k,m(k)]));

function ownFields(input,keys,need,where) {
  need(input!==null&&typeof input==='object'&&!isProxy(input)&&!Array.isArray(input),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(input);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+where);
  const out=Object.create(null);
  for(const k of Reflect.ownKeys(input)) {
    const d=Object.getOwnPropertyDescriptor(input,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+where+' field');
    out[k]=d.value;
  }
  return out;
}

function array(input,min,max,need,where) {
  need(!isProxy(input)&&Array.isArray(input)&&int(input.length,min,max),'invalid '+where+' length');
  const keys=Reflect.ownKeys(input);
  need(keys.pop()==='length'&&keys.length===input.length,'use dense '+where+' arrays');
  return keys.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(input,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+where+' element');
    return d.value;
  });
}

function pngChunk(type,bytes) {
  const part=Buffer.alloc(12+bytes.length);
  part.writeUInt32BE(bytes.length);
  part.write(type,4,4,'ascii');
  bytes.copy(part,8);
  part.writeUInt32BE(crc32(part.subarray(4,-4)),part.length-4);
  return part;
}
function encode(width,height,pixels,channels) {
  const header=Buffer.alloc(13), stride=width*channels, raw=Buffer.alloc(height*(stride+1));
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);
  header[8]=8;header[9]=channels===4?6:2;
  for(let y=0;y<height;y++) pixels.copy(raw,y*(stride+1)+1,y*stride,(y+1)*stride);
  return Buffer.concat([PNG,pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(raw)),pngChunk('IEND',Buffer.alloc(0))]);
}

function decode(source,bytes,w,h,format,need,which) {
  need(typeof source==='string'&&source.length<=maxIn&&source.length&&source.length%4===0&&
    /^[A-Za-z0-9+/]+={0,2}$/.test(source),'invalid base64 for '+which);
  const raw=Buffer.from(source,'base64');
  need(raw.length&&raw.toString('base64')===source,'noncanonical base64 for '+which);
  if(format==='rgb8') {
    need(source.length===4*Math.ceil(bytes/3)&&raw.length===bytes,'RGB8 size does not match '+which);
    return raw;
  }
  // Existing decoder checks CRC, dimensions/filtering, inflate limit, timing-
  // independent RGB bytes and rejects nonopaque alpha. Also refuse animation,
  // color transform chunks and keyed RGB transparency before interpreting IDAT.
  need(raw.length>=45&&raw.subarray(0,8).equals(PNG),'missing PNG for '+which);
  const only=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
  for(let i=8;i+12<=raw.length;) {
    const len=raw.readUInt32BE(i), type=raw.toString('ascii',i+4,i+8), next=i+12+len;
    need(next<=raw.length&&only.has(type),'unsupported or damaged PNG chunk for '+which);
    i=next;
  }
  let im;
  try { im=decodeStill({width:w,height:h,data:source,bytes:raw.length,mimeType:'image/png'},480); }
  catch(e) { need(false,'cannot decode '+which+': '+e.message); }
  if(im.channels===3) return im.px;
  const rgb=Buffer.alloc(bytes);
  for(let i=0,j=0;i<rgb.length;i+=3,j+=4) im.px.copy(rgb,i,j,j+3);
  return rgb;
}

const area=([l,t,r,b])=>(r-l)*(b-t);
const overlaps=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];

function read(input,need,images) {
  const spec=ownFields(input,['width','height','frames','controls','region','minBuild','minCheck','tol8','checkTol8',
    'controlTol8','controlChangePct','controlTexture8','mask'],need,'spec');
  const {width:w,height:h,minBuild=2,minCheck=1,tol8=3,checkTol8=5,controlTol8=4,controlChangePct=2,
    controlTexture8=8,mask=true}=spec;
  need(int(w,8,480)&&int(h,8,480)&&w*h<=maxPixels,'use 8–480 pixels per side and at most 129600 total');
  need(int(minBuild,2,6)&&int(minCheck,1,3)&&int(tol8,0,20)&&int(checkTol8,0,25)&&int(controlTol8,0,20)&&
    num(controlChangePct,0,15)&&num(controlTexture8,4,70)&&typeof mask==='boolean','invalid sample, tolerance or mask policy');
  function border(input,where,min) {
    const q=array(input,4,4,need,where);
    need(q.every((v,i)=>int(v,0,i%2?h:w))&&q[0]<q[2]&&q[1]<q[3]&&area(q)>=min,
      'invalid '+where+' rectangle');
    return q;
  }
  const controls=array(spec.controls,1,3,need,'control').map(b=>border(b,'control',16));
  need(controls.every((b,i)=>!controls.slice(0,i).some(c=>overlaps(c,b))),'keep control patches disjoint');
  const region=spec.region===undefined?[0,0,w,h]:border(spec.region,'region',1), ids=new Set();
  const pixels=w*h, byteCount=pixels*3;
  let inputChars=0;
  const frames=array(spec.frames,3,9,need,'frame').map(v=>{
    const f=ownFields(v,['id','role','rgb8','png','image','exclude'],need,'frame');
    const {id,role,exclude=[]}=f;
    need(label(id)&&!ids.has(id)&&(role==='build'||role==='check'),'use distinct frame IDs and build/check roles');
    ids.add(id);
    const enc=['rgb8','png','image'].filter(k=>Object.hasOwn(f,k));
    need(enc.length===1,'supply rgb8, png or one same-script image index for '+id);
    const format=enc[0], attachment=format==='image';
    need(!attachment || int(f.image,1,images.length)&&images[f.image-1]?.mimeType==='image/png','invalid same-script PNG attachment for '+id);
    const value=attachment?images[f.image-1].data:f[format];
    need(typeof value==='string'&&(inputChars+=value.length)<=maxIn,'total encoded input budget exceeded');
    const data=decode(value,byteCount,w,h,attachment?'png':format,need,id);
    const boxes=array(exclude,0,12,need,'exclusion').map(b=>border(b,'exclusion',1));
    need(!boxes.some(b=>controls.some(c=>overlaps(c,b))),'an exclusion overlaps an unchanged control in '+id);
    const masked=new Uint8Array(pixels);
    for(const [l,t,r,b] of boxes) for(let y=t;y<b;y++) masked.fill(1,y*w+l,y*w+r);
    return {id,role,data,masked,key:createHash('sha256').update(data).digest('hex')};
  });
  const build=frames.filter(f=>f.role==='build'),check=frames.filter(f=>f.role==='check');
  need(build.length>=minBuild&&build.length<=6&&check.length>=minCheck&&check.length<=3,
    'not enough build or check frames for this policy (up to 6 build and 3 check)');
  return {w,h,build,check,frames,controls,region,minBuild,minCheck,tol8,checkTol8,controlTol8,controlChangePct,controlTexture8,mask};
}

function diff(a,b,i) {
  return Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
}
function controlCheck(p) {
  // Symmetric across all supplied frames: the first frame cannot be a
  // neutral midpoint which masks the disagreement of two other inputs.
  return p.controls.map(box=>{
    const [l,t,r,b]=box,n=area(box), refs=p.frames;
    let worst=null, texture=Infinity;
    for(const f of refs) {
      const sum=[0,0,0],sq=[0,0,0];
      for(let y=t;y<b;y++) for(let x=l;x<r;x++) {
        const i=(y*p.w+x)*3;
        for(let c=0;c<3;c++) {const code=f.data[i+c];sum[c]+=code;sq[c]+=code*code;}
      }
      texture=Math.min(texture,Math.sqrt(Math.max(0,
        sq.reduce((a,v,c)=>a+v/n-(sum[c]/n)**2,0)/3)));
    }
    for(let i=0;i<refs.length;i++) for(let j=i+1;j<refs.length;j++) {
      let changed=0,peak8=0;
      for(let y=t;y<b;y++) for(let x=l;x<r;x++) {
        const d=diff(refs[i].data,refs[j].data,(y*p.w+x)*3);
        if(d>p.controlTol8) changed++;
        peak8=Math.max(d,peak8);
      }
      if(worst===null||changed>worst.changed||changed===worst.changed&&peak8>worst.peak8) {
        worst={frames:[refs[i].id,refs[j].id],changed,peak8};
      }
    }
    const changePct=100*worst.changed/n;
    return {rect:[...box],pixels:n,texture8:round(texture),changedPct:round(changePct),worst,
      state:texture<p.controlTexture8?'weak_texture':changePct>p.controlChangePct?'drift':'within'};
  });
}

function sample(p,px,q) {
  const at=px*3,{train,check,costs}=q;
  train.length=check.length=costs.length=0;
  q.pick=null; q.spread=null;q.heldError=null;
  for(const f of p.build) if(!f.masked[px]) train.push(f);
  for(const f of p.check) if(!f.masked[px]) check.push(f);
  if(train.length<p.minBuild) return 1;
  q.spread=0;
  for(const f of train) costs.push(0);
  for(let a=0;a<train.length;a++) for(let b=a+1;b<train.length;b++) {
    const d=diff(train[a].data,train[b].data,at);
    q.spread=Math.max(q.spread,d); costs[a]+=d;costs[b]+=d;
  }
  if(q.spread>p.tol8) return 2;
  if(check.length<p.minCheck) return 3;
  q.heldError=0;
  // Test against all accepted training values, not just a
  // conveniently central medoid that can hide conflicting ends.
  for(const f of check) for(const a of train)
    q.heldError=Math.max(q.heldError,diff(a.data,f.data,at));
  if(q.heldError>p.checkTol8) return 4;
  q.pick=train[costs.indexOf(Math.min(...costs))];
  return 0;
}
const sampleWork=()=>({train:[],check:[],costs:[]});

function assess(p,s) {
  const limits='Supplied aligned encoded RGB codes and exclusion masks only. Pixel unanimity and withheld agreement cannot prove independence, camera registration, background identity, lighting or a clean take.';
  const counts=counted(()=>0,classes), regions=counted(()=>null,classes), acceptedUses={};
  const base={...meta(),counts,regions,region:[...p.region],image:null,maskImage:null,issues:[],controls:[],
    frameSize:[p.w,p.h],limits};
  const groups=new Map();
  for(const f of p.frames) {
    const found=groups.get(f.key);
    if(found) found.push(f.id); else groups.set(f.key,[f.id]);
  }
  const repeats=[...groups.values()].filter(g=>g.length>1);
  if(repeats.length) return {...base,state:'blocked',issues:['repeated_rgb_pixels'],repeats};
  base.controls=controlCheck(p);
  if(base.controls.some(c=>c.state!=='within'))
    return {...base,state:'blocked',issues:[...new Set(base.controls.filter(c=>c.state!=='within').map(c=>'control_'+c.state))]};

  const [l,t,r,b]=p.region,w=r-l,h=b-t,plate=Buffer.alloc(w*h*4),map=p.mask?Buffer.alloc(w*h*3):null;
  for(const f of p.build) acceptedUses[f.id]=0;
  function remember(kind,x,y) {
    counts[kind]++;
    const prev=regions[kind];
    regions[kind]=prev?[Math.min(prev[0],x),Math.min(prev[1],y),Math.max(prev[2],x+1),Math.max(prev[3],y+1)]:[x,y,x+1,y+1];
  }
  const work=sampleWork();
  for(let y=t,oi=0,mi=0;y<b;y++) for(let x=l;x<r;x++,oi+=4,mi+=3) {
    const px=y*p.w+x, at=px*3;
    const status=sample(p,px,work);
    if(status===0) {
      work.pick.data.copy(plate,oi,at,at+3); plate[oi+3]=255;
      acceptedUses[work.pick.id]++;
    }
    remember(classes[status],x,y);
    if(map) for(let c=0;c<3;c++) map[mi+c]=palette[status][c];
  }

  const supported=counts.supported, state=supported===w*h?'complete':supported?'partial':'blocked';
  const picture=supported?encode(w,h,plate,4).toString('base64'):null;
  const mask=map?encode(w,h,map,3).toString('base64'):null;
  const pngs=[picture,mask].filter(Boolean);
  if(pngs.length&&(s.images.length+pngs.length>maxPictures ||
      s.images.reduce((n,v)=>n+(v.data?.length??0),0)+pngs.reduce((n,x)=>n+x.length,0)>maxOut))
    base.issues.push('attachment_budget');
  else {
    if(picture) {
      s.images.push({mimeType:'image/png',data:picture,via:'provided-clean-plate',
        note:'Supplied RGB8 candidate. Transparent pixels had insufficient or conflicting support. No inpainting.'});
      base.image=s.images.length;
    }
    if(mask) {
      s.images.push({mimeType:'image/png',data:mask,via:'provided-clean-plate',
        note:'Evidence map: light neutral supported, blue build short, red build disagreement, amber check short, violet check disagrees.'});
      base.maskImage=s.images.length;
    }
  }
  if(!supported) base.issues.push('no_supported_pixels');
  return {...base,state,supportedPct:round(100*supported/(w*h)),acceptedUses,
    ...(p.mask&&{legend:counted(k=>'#'+Buffer.from(palette[classes.indexOf(k)]).toString('hex'),classes)})};
}

export function install({GtaError,s,E}) {
  const need=(ok,why)=>{ if(!ok) throw new GtaError('cleanPlate: '+why); };
  const saved=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  function build(input) {
    need(Array.isArray(s.images),'image attachments unavailable');
    const p=read(input,need,s.images),result=assess(p,s);
    if(result.controls.length===p.controls.length&&result.controls.every(c=>c.state==='within'))
      saved.set(result,{p,session:session()});
    return result;
  }
  function trace(report,points) {
    const receipt=saved.get(report);
    need(receipt&&receipt.session===session(),'keep the original control-accepted plate in this script');
    const {p}=receipt, [l,t,r,b]=p.region, work=sampleWork();
    const rows=array(points,1,8,need,'probe').map((v)=>{
      const xy=array(v,2,2,need,'XY'), [x,y]=xy;
      need(int(x,l,r-1)&&int(y,t,b-1),'probe outside the reconstruction region');
      const px=y*p.w+x, at=px*3, code=sample(p,px,work), rgb=f=>[...f.data.subarray(at,at+3)];
      const show=a=>a.map(f=>({id:f.id,rgb:rgb(f)}));
      return {xy,status:classes[code],build:show(work.train),check:show(work.check),
        excluded:p.frames.filter(f=>f.masked[px]).map(f=>f.id),spread8:work.spread,maxCheckError8:work.heldError,
        selected:work.pick?{id:work.pick.id,rgb:rgb(work.pick)}:null};
    });
    return {...meta(),region:[...p.region],rows};
  }
  return {globals:{cleanPlate:{build,trace}}};
}
