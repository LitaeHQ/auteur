#!/usr/bin/env node
// Author a self-contained glTF 2.0 material swatch from local PNG map files.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname,isAbsolute,relative,resolve,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { crc32,deflateSync,inflateSync } from 'node:zlib';
import { install,roles } from '../../mcp/lang/modules/texture_pack.mjs';

const requireThat=(p,msg)=>{if(!p)throw new Error('Texture pack: '+msg);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const pngMagic=Buffer.from('89504e470d0a1a0a','hex');
const maxPng=27*1024*1024,aggregate=72*1024*1024;
const clamp=x=>Math.max(0,Math.min(1,x)),u8=x=>Math.round(clamp(x)*255);
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const norm=a=>{const x=Math.hypot(...a);return a.map(v=>v/x);};
const unit8=(r,g,b)=>[r/127.5-1,g/127.5-1,b/127.5-1];
const colorMeta=['sRGB','gAMA','cHRM'];
const harmlessMeta=['tEXt','zTXt','iTXt','tIME','pHYs'];
const chroma=[31270,32900,64000,33000,30000,60000,15000,6000];

function be(...values){
  const b=Buffer.alloc(values.length*4);
  values.forEach((v,i)=>b.writeUInt32BE(v,i*4));return b;
}
const srgbChroma=be(...chroma);
function chunk(k,bytes){
  const body=Buffer.concat([Buffer.from(k,'ascii'),bytes]);
  return Buffer.concat([be(bytes.length),body,be(crc32(body))]);
}
function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);
  return x<=y&&x<=z?a:y<=z?b:c;
}
function decodePng(bytes,dim,key,transfer) {
  const name=msg=>key+': '+msg;
  requireThat(Buffer.isBuffer(bytes)&&bytes.length>=45&&bytes.length<=maxPng&&bytes.subarray(0,8).equals(pngMagic),
    name('need a bounded supplied PNG'));
  let i=8,depth,done=false,closing=false,nChunks=0;
  const data=[],meta=new Map(),channels=['baseColor','normal'].includes(key)?3:1;
  while(i+12<=bytes.length){
    const len=bytes.readUInt32BE(i),k=bytes.toString('latin1',i+4,i+8),q=i+8+len;
    requireThat(++nChunks<=4096&&q+4<=bytes.length&&/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(k)&&
      crc32(bytes.subarray(i+4,q))===bytes.readUInt32BE(q),name('malformed PNG chunk/CRC'));
    const b=bytes.subarray(i+8,q);
    if(k==='IHDR'){
      requireThat(i===8&&len===13&&b.readUInt32BE(0)===dim[0]&&b.readUInt32BE(4)===dim[1],
        name('wrong or undeclared image dimensions'));
      depth=b[8];
      requireThat((depth===8||depth===16)&&b[9]===(channels===3?2:0)&&b[10]===0&&b[11]===0&&b[12]===0,
        name('need 8/16-bit '+(channels===3?'opaque RGB':'grayscale')+' noninterlaced PNG'));
    }else{
      requireThat(depth,name('missing PNG header'));
      if(data.length&&k!=='IDAT')closing=true;
      if(k==='IDAT'){
        requireThat(!closing,name('noncontiguous PNG data'));
        data.push(b);
      }else if(k==='IEND'){
        requireThat(len===0&&data.length&&q+4===bytes.length,name('invalid PNG end or trailing bytes'));
        done=true;break;
      }else if(colorMeta.includes(k)){
        requireThat(!data.length&&!meta.has(k),name('misordered or duplicate color encoding'));
        meta.set(k,b);
      }else requireThat(harmlessMeta.includes(k),name('unsupported/conflicting metadata or PNG type '+k));
    }
    i=q+4;
  }
  requireThat(done,name('incomplete PNG'));
  for(const [k,b] of meta){
    if(k==='sRGB')requireThat(transfer==='srgb'&&b.length===1&&b[0]<=3,name('sRGB tag conflicts with declared linear data'));
    if(k==='gAMA')requireThat(b.length===4&&b.readUInt32BE(0)===(transfer==='srgb'?45455:100000),
      name('PNG gamma conflicts with declared transfer'));
    if(k==='cHRM')requireThat(key==='baseColor'&&b.equals(srgbChroma),name('unmanaged or conflicting primaries'));
  }
  if(transfer==='srgb'&&meta.has('gAMA'))requireThat(meta.has('sRGB'),name('gamma-only color is not an explicit sRGB tag'));
  const bytesPerSample=depth/8,bpp=channels*bytesPerSample,span=1+bpp*dim[0],size=span*dim[1],compressed=Buffer.concat(data);
  const expanded=inflateSync(compressed,{info:true,maxOutputLength:size});
  const raw=expanded.buffer;
  requireThat(raw.length===size&&expanded.engine.bytesWritten===compressed.length,name('wrong expanded raster length'));
  for(let y=0;y<dim[1];y++){
    const row=y*span,f=raw[row];
    requireThat(f<=4,name('invalid PNG row filter'));
    if(!f)continue;
    for(let b=1;b<span;b++){
      const left=b>bpp?raw[row+b-bpp]:0,up=y?raw[row+b-span]:0,ul=b>bpp&&y?raw[row+b-span-bpp]:0;
      const p=f===1?left:f===2?up:f===3?(left+up)>>1:paeth(left,up,ul);
      raw[row+b]=(raw[row+b]+p)&255;
    }
  }
  return {depth,metadata:[...meta.keys()],sample:(x,y,c)=>{
    const at=y*span+1+bpp*x+c*bytesPerSample;
    return depth===8?raw[at]/255:raw.readUInt16BE(at)/65535;
  }};
}
function encodePng(w,h,bytes,color){
  const n=3*w,rows=Buffer.alloc((n+1)*h);
  for(let y=0;y<h;y++){
    const at=y*(n+1),off=y*n;
    rows[at]=1;
    for(let b=0;b<n;b++)rows[at+1+b]=bytes[off+b]-(b>=3?bytes[off+b-3]:0);
  }
  return Buffer.concat([pngMagic,chunk('IHDR',Buffer.concat([be(w,h),Buffer.of(8,2,0,0,0)])),
    ...(color?[chunk('sRGB',Buffer.of(0)),chunk('gAMA',be(45455)),chunk('cHRM',srgbChroma)]:[]),
    chunk('IDAT',deflateSync(rows,{level:4})),chunk('IEND',Buffer.alloc(0))]);
}
const pad4=n=>(4-n%4)%4;
function glb(name,width,height,baseColor,orm,normal,params) {
  const chunks=[],views=[],ac=[];
  let off=0;
  function view(b,target){
    const i=views.length;
    views.push({buffer:0,byteOffset:off,byteLength:b.length,...(target?{target}:{})});
    chunks.push(b,Buffer.alloc(pad4(b.length)));
    off+=b.length+pad4(b.length);
    return i;
  }
  function access(values,count,type,indices=false,bounds={}){
    const b=Buffer.alloc(values.length*(indices?2:4));
    values.forEach((v,i)=>indices?b.writeUInt16LE(v,2*i):b.writeFloatLE(v,4*i));
    const a=ac.length;
    ac.push({bufferView:view(b,indices?34963:34962),componentType:indices?5123:5126,count,type,...bounds});return a;
  }
  const w=Math.min(1,width/height),h=Math.min(1,height/width),x=Math.fround(w/2),y=Math.fround(h/2);
  const position=access([-x,y,0,-x,-y,0,x,-y,0,x,y,0],4,'VEC3',false,{min:[-x,-y,0],max:[x,y,0]});
  const nrm=access([0,0,1,0,0,1,0,0,1,0,0,1],4,'VEC3');
  const tangent=access([1,0,0,-1,1,0,0,-1,1,0,0,-1,1,0,0,-1],4,'VEC4');
  const uv=access([0,0,0,1,1,1,1,0],4,'VEC2'),idx=access([0,1,2,0,2,3],6,'SCALAR',true);
  const images=[[baseColor,'Base Color'],[orm,'Occlusion Roughness Metallic'],...(normal?[[normal,'Tangent Normal +Y']]:[])]
    .map(([b,k])=>({name:name+' '+k,bufferView:view(b),mimeType:'image/png'}));
  const textures=images.map((image,source)=>({name:image.name,source,sampler:0}));
  const material={name,pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:1,roughnessFactor:1,
    metallicRoughnessTexture:{index:1}},alphaMode:'OPAQUE',
    ...(params.occlusion?{occlusionTexture:{index:1,strength:1}}:{}),...(normal?{normalTexture:{index:2,scale:1}}:{})};
  const json={asset:{version:'2.0',generator:'Auteur Texture Pack',extras:{offlineMaterialSwatch:true}},scene:0,
    scenes:[{nodes:[0]}],nodes:[{name,mesh:0}],meshes:[{name,primitives:[{attributes:{POSITION:position,NORMAL:nrm,
      TANGENT:tangent,TEXCOORD_0:uv},indices:idx,material:0}]}],materials:[material],images,textures,
    samplers:[{magFilter:9729,minFilter:9729,wrapS:33071,wrapT:33071}],buffers:[{byteLength:off}],bufferViews:views,accessors:ac};
  const body=Buffer.from(JSON.stringify(json)),jp=Buffer.alloc(pad4(body.length),0x20),bin=Buffer.concat(chunks,off);
  const header=Buffer.alloc(12);header.write('glTF');header.writeUInt32LE(2,4);
  header.writeUInt32LE(12+8+body.length+jp.length+8+off,8);
  const jc=Buffer.alloc(8),bc=Buffer.alloc(8);
  jc.writeUInt32LE(body.length+jp.length);jc.write('JSON',4);
  bc.writeUInt32LE(off);bc.write('BIN\0',4);
  return Buffer.concat([header,jc,body,jp,bc,bin]);
}
const angular=(a,b)=>Math.atan2(Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]),
  a[0]*b[0]+a[1]*b[1]+a[2]*b[2])*180/Math.PI;
const round=n=>+n.toFixed(5)||0;
export function exportTexturePack(spec,bytesByRole){
  const host=install({GtaError:Error}),plan=host.globals.texturePack.plan(spec);
  const {name,width:w,height:h,maps,witnesses}=host.intake(plan);
  const keys=Object.keys(maps);
  requireThat(bytesByRole&&Object.keys(bytesByRole).length===keys.length&&keys.every(k=>Object.hasOwn(bytesByRole,k)&&
    Buffer.isBuffer(bytesByRole[k])&&bytesByRole[k].length<=maxPng),'source PNG files must exactly match declared roles');
  requireThat(keys.reduce((n,k)=>n+bytesByRole[k].length,0)<=aggregate,'source PNG byte budget exceeded');
  const d={},inputs={};
  for(const k of keys){
    const bytes=bytesByRole[k],digest=hash(bytes);
    requireThat(digest===maps[k].sha256,'source hash mismatch for '+k);
    const q=d[k]=decodePng(bytes,[w,h],k,maps[k].transfer??'linear');
    inputs[k]={sha256:digest,bitDepth:q.depth,metadata:q.metadata};
  }
  const color=Buffer.alloc(w*h*3),orm=Buffer.alloc(color.length),normal=d.normal?Buffer.alloc(color.length):null;
  const baseEncode=maps.baseColor.transfer==='srgb'?u8:x=>u8(srgb(x));
  const neg=maps.normal?.green==='down'?-1:1,gloss=maps.roughness.packing==='glossiness';
  let minZ=1,minLength=1.1,maxLength=.9,maxQuantization=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const at=(y*w+x)*3;
    for(let c=0;c<3;c++)color[at+c]=baseEncode(d.baseColor.sample(x,y,c));
    const gr=d.roughness.sample(x,y,0);
    orm[at]=d.occlusion?u8(d.occlusion.sample(x,y,0)):255;
    orm[at+1]=u8(gloss?1-gr:gr);
    orm[at+2]=d.metallic?u8(d.metallic.sample(x,y,0)):0;
    if(normal){
      const vx=2*d.normal.sample(x,y,0)-1,vy=neg*(2*d.normal.sample(x,y,1)-1),vz=2*d.normal.sample(x,y,2)-1;
      const l=Math.hypot(vx,vy,vz);
      if(vz<=0||l<.9||l>1.1)throw new Error('Texture pack: normal at '+x+','+y+' is not a near-unit positive-Z tangent vector');
      const nx=vx/l,ny=vy/l,nz=vz/l;
      normal[at]=u8(.5+.5*nx);normal[at+1]=u8(.5+.5*ny);normal[at+2]=u8(.5+.5*nz);
      minZ=Math.min(minZ,nz);minLength=Math.min(minLength,l);maxLength=Math.max(maxLength,l);
      const n=norm(unit8(normal[at],normal[at+1],normal[at+2]));
      maxQuantization=Math.max(maxQuantization,angular([nx,ny,nz],n));
    }
  }
  const report={...plan,inputs,normalAudit:normal?{sourceLength:[round(minLength),round(maxLength)],
      minZ:round(minZ),maxQuantizationDeg:round(maxQuantization),greenInverted:neg<0}:null};
  const results=witnesses.map(v=>{
    const i=3*(v.at[1]*w+v.at[0]),col=[...color.subarray(i,i+3)],packed=[...orm.subarray(i,i+3)];
    const angle=normal?angular(v.normal,norm(unit8(...normal.subarray(i,i+3)))):null;
    const pass=col.every((n,c)=>Math.abs(n-v.baseColor[c])<=1)&&packed.every((n,c)=>Math.abs(n-v.orm[c])<=1)&&
      (angle===null||angle<=1);
    return {at:v.at,pass,expectedBaseColor:v.baseColor,baseColor:col,expectedORM:v.orm,ORM:packed,normalErrorDeg:angle===null?null:round(angle)};
  });
  const held=results.filter(k=>!k.pass);
  if(held.length)return {data:null,report:{...report,state:'blocked',reason:'witness-mismatch',passed:results.length-held.length,failed:held}};
  const base=encodePng(w,h,color,true),packed=encodePng(w,h,orm,false),bump=normal?encodePng(w,h,normal,false):null;
  const data=glb(name,w,h,base,packed,bump,maps);
  return {data,report:{...report,checked:results.length,state:'encoded',bytes:data.length,sha256:hash(data),
    imageHashes:{baseColor:hash(base),ORM:hash(packed),...(bump?{normal:hash(bump)}:{})}}};
}

function inside(root,target){
  const s=relative(root,target);
  return Boolean(s&&s!=='..'&&!s.startsWith('..'+sep)&&!isAbsolute(s));
}
function localPng(path){
  return typeof path==='string'&&path.length<=184&&/\.png$/i.test(path)&&path.split('/').every(k=>
    /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(k)&&!k.endsWith('.')&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(k));
}
function main(args){
  requireThat(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-texture-pack.mjs --spec material.json --out material.glb');
  const spec=realpathSync(args[1]),f=statSync(spec),dir=dirname(spec),out=resolve(args[3]);
  requireThat(f.isFile()&&f.size>0&&f.size<=65536&&/\.glb$/i.test(out),'need bounded JSON and .glb output');
  const raw=JSON.parse(readFileSync(spec,'utf8'));
  requireThat(raw&&!Array.isArray(raw)&&Object.keys(raw).length===2&&Object.hasOwn(raw,'plan')&&Object.hasOwn(raw,'files')&&
    raw.files&&typeof raw.files==='object'&&!Array.isArray(raw.files),'need exact plan and files map');
  const host=install({GtaError:Error}),plan=host.globals.texturePack.plan(raw.plan),byRole={};
  requireThat(Object.keys(raw.files).length===plan.mapRoles.length&&plan.mapRoles.every(k=>Object.hasOwn(raw.files,k)),
    'file roles must match validated plan');
  let total=0;
  for(const k of roles){
    if(!Object.hasOwn(raw.files,k))continue;
    const path=raw.files[k];
    requireThat(localPng(path),'source must be a simple PNG path under the manifest directory');
    const p=realpathSync(resolve(dir,path));
    requireThat(inside(dir,p),'source is outside the manifest directory');
    const s=statSync(p);total+=s.size;
    requireThat(s.isFile()&&s.size>0&&s.size<=maxPng&&total<=aggregate,'source size or input budget exceeded');
    byRole[k]=readFileSync(p);
  }
  const {data,report}=exportTexturePack(raw.plan,byRole);
  if(data)writeFileSync(out,data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
