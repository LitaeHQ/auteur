// Read actual embedded maps from a bounded Texture Pack GLB and witness a
// declared software swatch. Never installs the asset, infers a light rig,
// decodes external URIs, or substitutes a counterfactual for authored data.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeStill} from './capture.mjs';
import {decodeSdrProofPicture,encodeSdrProofRgb} from './caption_desk.mjs';
import {createFloat32Scanlines} from '../../../tools/post/float32-openexr.mjs';

const tags=['glTF material','Texture Pack','PBR swatch','ORM','tangent normal','held-out lighting','offline'];
export const api=[
  {name:'materialWitness.schema',sig:'materialWitness.schema()',returns:'{format,brief,method,workflow,limits}',tags,
    summary:'Offline. Read the bounded embedded Texture Pack GLB, authored direct/ambient rig and independent actual-raster witness contract.',
    example:'return materialWitness.schema()'},
  {name:'materialWitness.plan',sig:'materialWitness.plan(brief)',returns:'{state,asset,mapEvidence,rigCoverage,failed,executed:false}',tags,
    summary:'Offline. Re-open actual pack bytes, check their bound map samples and independently witness software BRDF outputs under signed direct light and indirect AO.',
    example:'return materialWitness.plan(materialBrief)'},
  {name:'materialWitness.inspect',sig:'materialWitness.inspect(original,rig)',returns:'{state,metrics,marks,diagnoses,executed:false}',tags,
    summary:'Offline. Inspect per-rig pixel/linear radiance evidence and model-only likely map wiring explanations for a rejected material.',
    example:'const w=materialWitness.plan(materialBrief);return materialWitness.inspect(w,materialBrief.rigs[0].id)'},
  {name:'materialWitness.render',sig:'materialWitness.render(original,rig)',returns:'{state,image,sha256,diagnosticOnly,executed:false}',tags,
    summary:'Offline. Attach an actual sRGB diagnostic swatch generated from original packed map bytes. A rejected asset remains diagnostic only.',
    example:'const w=materialWitness.plan(materialBrief);return materialWitness.render(w,materialBrief.rigs[0].id)'},
  {name:'materialWitness.linearPage',sig:'materialWitness.linearPage(original,rig,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact emitted linear RGB32 OpenEXR of one fully witnessed rig, before display exposure or clipping.',
    example:'const w=materialWitness.plan(materialBrief);return materialWitness.linearPage(w,materialBrief.rigs[0].id,{offset:0,length:1200})'},
  {name:'materialWitness.handoff',sig:'materialWitness.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal the actual GLB, bound map semantics, rendered software test bytes and independent reference evidence, only on whole proof success.',
    example:'const w=materialWitness.plan(materialBrief);return materialWitness.handoff(w)'},
  {name:'materialWitness.wirePage',sig:'materialWitness.wirePage(original,{offset?,length?}={})',returns:'{state,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless material witness JSON without view rounding or incomplete proof.',
    example:'const w=materialWitness.plan(materialBrief);return materialWitness.wirePage(w,{offset:0,length:1200})'},
  {name:'materialWitness.check',sig:'materialWitness.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode the same GLB and reference PNG bytes, regenerate all direct/ambient measurements and compare exact artifacts.',
    example:'const w=materialWitness.plan(materialBrief);const h=materialWitness.handoff(w);return h.artifact?materialWitness.check(materialBrief,h.artifact):h'}
];
const format='auteur.material-witness/1',proof='auteur.material-witness-handoff/1',kernel='ggx-height-correlated-ao-reference-v1';
const limits='Bound exact supported embedded Texture Pack GLB bytes, nearest/native texel sampling and supplied reference software-rig scope only. No geometry, arbitrary glTF features, color display/HDR device calibration, measured BRDF recovery, real lighting, game installation, material equivalence, or human appearance approval.';
const method='Linear sRGB albedo, raw linear ORM and tangent +Y normal; fixed GGX/height-correlated Smith/Schlick direct kernel with a separate authored diffuse ambient AO term. All view/light vectors specify outgoing directions in the authored tangent basis. Float32 RGB radiance, sRGB preview applies only specified exposure and clips.';
const meta=()=>({source:'supplied-embedded-glb-textures-and-opaque-sdr-references',runtimeChecked:null,engineInstalled:null,
  realMaterialMeasured:null,humanReview:null,visualConfirmed:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>createHash('sha256').update(b).digest('hex');
const digestRE=/^[a-f0-9]{64}$/;
const ident=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const digest=o=>sha(canonical(o));
const uniq=a=>new Set(a).size===a.length;
const r5=v=>Number(v.toFixed(5));
const light=(v)=>Array.isArray(v)&&v.length===3&&v.every(x=>num(x,0,8));
const point=(p,w,h)=>Array.isArray(p)&&p.length===2&&int(p[0],0,w-1)&&int(p[1],0,h-1);
const rgb=x=>Array.isArray(x)&&x.length===3&&x.every(y=>int(y,0,255));
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const lin=Array.from({length:256},(_,i)=>{const a=i/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4;});
const enc=a=>Math.min(255,Math.max(0,Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055))));
const delta=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
const PNG=Buffer.from('89504e470d0a1a0a','hex');
const CHROMA=[31270,32900,64000,33000,30000,60000,15000,6000];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=v=>{const n=Math.hypot(...v);return v.map(x=>x/n);};
const upperVector=v=>Array.isArray(v)&&v.length===3&&v.every(x=>num(x,-1,1))&&num(v[2],.10,1)&&num(Math.hypot(...v),.995,1.005);
const alternatives=['normal-green-inverted','orm-roughness-metalness-swapped','orm-treated-as-srgb','occlusion-used-on-direct'];

function data(x,need){
  let nodes=26000,chars=14*1024*1024;
  function one(q,d){
    need(--nodes>=0&&d<=17,'JSON budget exceeded');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'encoded input budget exceeded');return q;}
    need(typeof q==='object'&&q!==null&&!isProxy(q),'use plain own JSON data');
    const arr=Array.isArray(q),keys=Reflect.ownKeys(q),p=Object.getPrototypeOf(q);
    need(arr||p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected record prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=1000,'use bounded dense arrays');
    else need(keys.length<=120,'too many fields');
    const o=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const z=Object.getOwnPropertyDescriptor(q,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&z.enumerable&&own(z,'value'),'unexpected key, hole or accessor');
      o[k]=one(z.value,d+1);
    }
    return o;
  }
  return one(x,0);
}
function fields(x,keys,req,need,name){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&req.every(k=>own(x,k)),
    'use '+name+' fields '+keys.join(', '));
  return x;
}
function exactB64(s,max,need){
  need(typeof s==='string'&&s.length>60&&s.length<=max*4/3+4&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s),'canonical bounded source GLB base64 required');
  const raw=Buffer.from(s,'base64');
  need(raw.length<=max&&raw.toString('base64')===s,'unexpected source GLB bytes or encoding');
  return raw;
}
function mapPng(b,w,h,color,need){
  const n=b.length;
  need(n>=50&&n<=2_000_000&&b.subarray(0,8).equals(PNG),'bound texture is not a packed native PNG');
  let phase=0,srgb=false,count=0,done=false;const seen=new Set();
  for(let i=8;i+12<=n;){
    const len=b.readUInt32BE(i),k=b.toString('ascii',i+4,i+8),p=i+8,end=p+len,next=end+4;
    need(++count<=128&&next<=n,'truncated bound map PNG chunk');
    if(k==='IHDR'){
      need(i===8&&len===13&&b.readUInt32BE(p)===w&&b.readUInt32BE(p+4)===h&&b.subarray(p+8,p+13).equals(Buffer.of(8,2,0,0,0)),
        'bound texture maps require exact native RGB8 PNG dimensions and format');
      phase=1;
    }else if(k==='IDAT'){
      need(phase===1||phase===2,'misordered bound PNG data');phase=2;
    }else if(k==='IEND'){
      need(phase===2&&len===0&&next===n,'invalid bound PNG end or trailing bytes');done=true;break;
    }else{
      need(color&&phase===1&&!seen.has(k)&&['sRGB','gAMA','cHRM'].includes(k),'bound data PNG must be linear/untagged; only exact sRGB color tags allowed for albedo');
      seen.add(k);
      if(k==='sRGB'){need(len===1&&b[p]<=3,'invalid explicit albedo sRGB');srgb=true;}
      if(k==='gAMA')need(len===4&&b.readUInt32BE(p)===45455,'unsupported albedo gamma');
      if(k==='cHRM')need(len===32&&CHROMA.every((x,j)=>b.readUInt32BE(p+j*4)===x),'unsupported albedo primaries');
    }
    i=next;
  }
  need(done&&(!color||srgb),'albedo needs explicit sRGB and every embedded map must be complete');
  let z;
  try{z=decodeStill({width:w,height:h,data:b.toString('base64'),bytes:n,mimeType:'image/png'},640);}
  catch(e){need(false,'cannot decode bound map PNG: '+e.message);}
  return {rgb:z.px,sourceSha256:z.sha256,decodedSha256:sha(z.px)};
}
function readGlb(source,w,h,need){
  fields(source,['sha256','glb'],['sha256','glb'],need,'supplied actual GLB');
  need(typeof source.sha256==='string'&&digestRE.test(source.sha256),'exact source GLB SHA-256 required');
  const b=exactB64(source.glb,5_000_000,need),n=b.length;
  need(sha(b)===source.sha256,'source GLB SHA-256 differs from declared input');
  need(n>=40&&b.toString('ascii',0,4)==='glTF'&&b.readUInt32LE(4)===2&&b.readUInt32LE(8)===n,'need complete glTF v2 binary container');
  const jLen=b.readUInt32LE(12),jEnd=20+jLen;
  need(b.toString('ascii',16,20)==='JSON'&&int(jLen,8,350_000)&&jLen%4===0&&jEnd+8<n,'invalid bounded GLB JSON chunk');
  const bLen=b.readUInt32LE(jEnd),b0=jEnd+8;
  need(b.toString('latin1',jEnd+4,b0)==='BIN\0'&&bLen%4===0&&b0+bLen===n,'expected one embedded binary chunk and no trailing data');
  let raw;
  try {raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(20,jEnd)));}
  catch {need(false,'invalid embedded GLB JSON');}
  const keys=['asset','scene','scenes','nodes','meshes','buffers','bufferViews','accessors','images','textures','samplers','materials'];
  const q=fields(data(raw,need),keys,keys,need,'embedded Texture Pack glTF subset');
  need(q.asset?.version==='2.0'&&q.scene===0&&[q.scenes,q.nodes,q.meshes,q.materials].every(a=>Array.isArray(a)&&a.length===1&&a[0])&&
    Array.isArray(q.scenes[0].nodes)&&q.scenes[0].nodes.length===1&&q.scenes[0].nodes[0]===0&&q.nodes[0].mesh===0&&
    Array.isArray(q.meshes[0].primitives)&&q.meshes[0].primitives.length===1&&q.meshes[0].primitives[0]?.material===0&&
    (q.meshes[0].primitives[0].mode??4)===4,'requires one default scene, one swatch primitive and its single bound material');
  need(!own(q.asset,'extensions')&&!own(q.materials[0],'extensions')&&!own(q.nodes[0],'extensions')&&!own(q.meshes[0],'extensions')&&
    !own(q.meshes[0].primitives[0],'extensions'),'extensions are not modeled by the software swatch');
  need(Array.isArray(q.buffers)&&q.buffers.length===1,'need one embedded binary buffer and no external files');
  const buf=fields(q.buffers[0],['byteLength'],['byteLength'],need,'embedded buffer');
  need(int(buf.byteLength,bLen-3,bLen)&&b.subarray(b0+buf.byteLength).every(x=>x===0),'GLB buffer length or padding differs');
  need(Array.isArray(q.bufferViews)&&q.bufferViews.length>=2&&q.bufferViews.length<=20&&Array.isArray(q.images)&&q.images.length>=2&&q.images.length<=3&&
    Array.isArray(q.textures)&&q.textures.length===q.images.length&&Array.isArray(q.samplers)&&q.samplers.length===1&&Array.isArray(q.accessors)&&q.accessors.length<=16,
    'requires bounded embedded swatch maps, buffer views, accessors and one supported sampler');
  const sampler=fields(q.samplers[0],['magFilter','minFilter','wrapS','wrapT'],[],need,'swatch sampler');
  need((sampler.magFilter??9729)===9729&&(sampler.minFilter??9729)===9729&&sampler.wrapS===33071&&sampler.wrapT===33071,
    'expected the canonical clamp-to-edge swatch sampler; software witnesses sample exact texel centers');
  const ranges=q.bufferViews.map(o=>{
    const v=fields(o,['buffer','byteOffset','byteLength','target','byteStride'],['buffer','byteLength'],need,'bounded buffer view');
    const offset=v.byteOffset??0;
    need(v.buffer===0&&int(offset,0,buf.byteLength)&&offset%4===0&&int(v.byteLength,1,buf.byteLength-offset),'bound buffer view lies outside declared GLB bytes');
    return {...v,offset};
  });
  const primitive=q.meshes[0].primitives[0],meshAttr=fields(primitive.attributes,
    ['POSITION','NORMAL','TEXCOORD_0','TANGENT'],['POSITION','NORMAL','TEXCOORD_0','TANGENT'],need,'canonical swatch attributes');
  function bindAccessor(index,kind,component,count,span,target){
    need(int(index,0,q.accessors.length-1),'canonical swatch must bind real vertex and index accessors');
    const z=fields(q.accessors[index],['bufferView','byteOffset','componentType','count','type','min','max'],
      ['bufferView','componentType','count','type'],need,'canonical swatch accessor');
    const offset=z.byteOffset??0,r=ranges[z.bufferView];
    need(int(z.bufferView,0,ranges.length-1)&&z.componentType===component&&z.type===kind&&z.count===count&&
      int(offset,0,r.byteLength-span)&&offset%4===0&&r.target===target&&r.byteStride===undefined,
      'swatch accessor must point to a complete supported embedded TEXCOORD/position/normal/tangent/index source');
  }
  bindAccessor(meshAttr.POSITION,'VEC3',5126,4,48,34962);
  bindAccessor(meshAttr.NORMAL,'VEC3',5126,4,48,34962);
  bindAccessor(meshAttr.TEXCOORD_0,'VEC2',5126,4,32,34962);
  bindAccessor(meshAttr.TANGENT,'VEC4',5126,4,64,34962);
  bindAccessor(primitive.indices,'SCALAR',5123,6,12,34963);
  const imageSlices=q.images.map(o=>{
    const v=fields(o,['name','bufferView','mimeType'],['bufferView','mimeType'],need,'embedded texture image');
    need(int(v.bufferView,0,ranges.length-1)&&v.mimeType==='image/png','only actually embedded PNG map images supported');
    const r=ranges[v.bufferView],end=r.offset+r.byteLength;
    need(r.target===undefined&&r.byteStride===undefined&&ranges.every((s,i)=>i===v.bufferView||r.offset>=s.offset+s.byteLength||end<=s.offset),
      'embedded map data cannot alias another buffer view or vertex data');
    return b.subarray(b0+r.offset,b0+end);
  });
  const texture=q.textures.map(o=>{
    const t=fields(o,['name','source','sampler'],['source','sampler'],need,'texture binding');
    need(int(t.source,0,q.images.length-1)&&t.sampler===0,'texture references unsupported image or sampler');return t.source;
  });
  need(uniq(texture)&&uniq(q.images.map(x=>x.bufferView)),'a canonical swatch may not have aliases of declared map slices');
  function binding(o,mode){
    const extra=mode==='normal'?['scale']:mode==='ao'?['strength']:[];
    const r=fields(o,['index','texCoord',...extra],['index'],need,'bound material map');
    need(int(r.index,0,texture.length-1)&&(r.texCoord??0)===0,'canonical swatch requires valid map binding and TEXCOORD_0');
    if(mode==='normal')need(num(r.scale??1,0,4),'unsupported tangent normal scale');
    if(mode==='ao')need(num(r.strength??1,0,1),'unsupported AO strength');
    return {image:texture[r.index],scale:r.scale??1,strength:r.strength??1};
  }
  const m=fields(q.materials[0],['name','pbrMetallicRoughness','normalTexture','occlusionTexture','alphaMode'],
    ['pbrMetallicRoughness','alphaMode'],need,'opaque metallic-roughness material');
  need(m.alphaMode==='OPAQUE','only opaque canonical swatch materials are supported');
  const p=fields(m.pbrMetallicRoughness,['baseColorTexture','metallicRoughnessTexture','baseColorFactor','roughnessFactor','metallicFactor'],
    ['baseColorTexture','metallicRoughnessTexture'],need,'metallic roughness channels');
  const c=binding(p.baseColorTexture,'base'),o=binding(p.metallicRoughnessTexture,'orm');
  const u=m.normalTexture?binding(m.normalTexture,'normal'):null,a=m.occlusionTexture?binding(m.occlusionTexture,'ao'):null;
  need(c.image!==o.image&&(!u||![c.image,o.image].includes(u.image))&&(!a||a.image===o.image)&&q.images.length===(u?3:2),
    'base, ORM and normal sources must be separate, and authored AO shares the packed ORM image');
  const cf=p.baseColorFactor??[1,1,1,1],rf=p.roughnessFactor??1,mf=p.metallicFactor??1;
  need(Array.isArray(cf)&&cf.length===4&&cf.every(v=>num(v,0,1))&&cf[3]===1&&num(rf,0,1)&&num(mf,0,1),'unknown base color, roughness or metallic multiplier');
  const map={base:mapPng(imageSlices[c.image],w,h,true,need),orm:mapPng(imageSlices[o.image],w,h,false,need),
    normal:u?mapPng(imageSlices[u.image],w,h,false,need):null};
  let minZ=1;
  if(map.normal)for(let k=0;k<map.normal.rgb.length;k+=3){
    const v=[0,1,2].map(j=>map.normal.rgb[k+j]/127.5-1),m=Math.hypot(...v);
    need(v[2]>0&&num(m,.975,1.025),'bound tangent normals must be near unit with positive Z; linear coverage/gamma misuse is not normalized away');
    minZ=Math.min(minZ,v[2]);
  }
  const stats={sha256:source.sha256,bytes:n,
    maps:Object.fromEntries(Object.entries(map).filter(([,v])=>v).map(([id,v])=>[id,{sha256:v.sourceSha256,decodedSha256:v.decodedSha256}])),
    params:{baseColorFactor:cf.slice(0,3),roughnessFactor:rf,metallicFactor:mf,aoStrength:a?a.strength:0,
      normalScale:u?u.scale:null,normalPositiveZMinimum:u?r5(minZ):null},binding:{base:c.image,orm:o.image,normal:u?.image??null,ao:a?.image??null},materialCount:1};
  return {map,stats,cf,rf,mf,ao:a?a.strength:0,ns:u?.scale??1};
}
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','title','kernel','source','size','mapWitnesses','rigs','limits'],
    ['format','title','kernel','source','size','mapWitnesses','rigs'],need,'material witness brief');
  need(q.format===format&&q.kernel===kernel&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),
    'declare exact format, reference kernel and short ASCII title');
  need(Array.isArray(q.size)&&q.size.length===2&&int(q.size[0],8,480)&&int(q.size[1],8,320),'swatch size must be exact native texture dimensions 8–480 × 8–320');
  const [w,h]=q.size,asset=readGlb(q.source,w,h,need);
  const policy={tol8:3,withinPermille:990,maxClippedPermille:8,...fields(q.limits??{},['tol8','withinPermille','maxClippedPermille'],[],need,'heldout criteria')};
  need(int(policy.tol8,0,6)&&int(policy.withinPermille,970,1000)&&int(policy.maxClippedPermille,0,40),'bounded authored pixel and clipping tolerances required');
  need(Array.isArray(q.mapWitnesses)&&q.mapWitnesses.length>=3&&q.mapWitnesses.length<=16,'need 3–16 independently authored channel witnesses in native texel coordinates');
  const maps=q.mapWitnesses.map(i=>{
    const m=fields(i,['id','at','base','orm','normal'],['id','at','base','orm'],need,'author map sample');
    need(ident(m.id)&&point(m.at,w,h)&&rgb(m.base)&&rgb(m.orm)&&(asset.map.normal?rgb(m.normal):m.normal===undefined),'each witness needs exact bound base/ORM and normal RGB8 values when present');
    return m;
  });
  need(uniq(maps.map(x=>x.id))&&uniq(maps.map(x=>x.at.join('/')))&&maps.slice(2).some(m=>cross(maps[0].at,maps[1].at,m.at)!==0),
    'separate, non-collinear texel witnesses are required');
  need(Array.isArray(q.rigs)&&q.rigs.length>=3&&q.rigs.length<=7&&q.rigs.length*w*h<=750_000,'supply 3–7 separate observed rigs within bounded raster budget');
  const seen=new Set(),idSet=new Set(),rigs=[];
  for(const a of q.rigs){
    const t=fields(a,['id','light','view','irradiance','ambient','exposure','reference','marks'],
      ['id','light','view','irradiance','ambient','exposure','reference','marks'],need,'authored reference rig');
    need(ident(t.id)&&!idSet.has(t.id)&&upperVector(t.light)&&upperVector(t.view)&&light(t.irradiance)&&light(t.ambient)&&
      [...t.irradiance,...t.ambient].some(v=>v>0),'rig requires distinct id, normalized positive-Z tangent vectors and finite nonnegative illumination');
    idSet.add(t.id);
    need(num(t.exposure,.1,10),'use explicit fixed preview exposure within bounds');
    const img=fields(t.reference,['png','image','sha256'],['sha256'],need,'actual independent reference PNG');
    need(typeof img.sha256==='string'&&digestRE.test(img.sha256)&&(typeof img.png==='string'&&img.image===undefined||img.png===undefined&&int(img.image,1,12)),
      'supply exact actual opaque reference PNG and byte SHA-256');
    const ref=decodeSdrProofPicture(img,w,h,images,need),dec=sha(ref.rgb);
    need(ref.sourceSha256===img.sha256&&!seen.has(dec),'opaque reference digest differs or decoded reference pixels were reused');
    seen.add(dec);
    need(Array.isArray(t.marks)&&t.marks.length>=2&&t.marks.length<=10,'give 2–10 exact independent reference marks per rig');
    const marks=t.marks.map(x=>{
      fields(x,['id','at','expected'],['id','at','expected'],need,'native reference mark');
      need(ident(x.id)&&point(x.at,w,h)&&rgb(x.expected),'declared reference silhouette controls must be exact native RGB8 at marked texels');
      return x;
    });
    need(uniq(marks.map(x=>x.id))&&uniq(marks.map(x=>x.at.join('/'))),'do not duplicate author reference marks');
    rigs.push({desc:{id:t.id,light:t.light,view:t.view,irradiance:t.irradiance,ambient:t.ambient,exposure:t.exposure,
      reference:{sha256:ref.sourceSha256,decodedSha256:dec},marks},L:norm(t.light),V:norm(t.view),rgb:ref.rgb});
  }
  need(rigs.some(r=>r.desc.irradiance.every(x=>x===0)&&r.desc.ambient.some(x=>x>0))&&
    [1,-1].every(s=>rigs.some(r=>r.desc.light[1]*s>=.27&&r.desc.irradiance.some(x=>x>0)&&r.desc.ambient.every(x=>x===0))),
    'require one ambient-only reference and separate direct-only references with opposite signed tangent +Y/-Y light');
  const original={format,title:q.title,kernel,size:[w,h],asset:asset.stats,mapWitnesses:maps,rigs:rigs.map(r=>r.desc),policy};
  return {w,h,asset,rigs,maps,policy,original,inputSha256:digest(original)};
}
function shade(b,rig,mode=null){
  const a=b.asset,D=rig.desc,rank=b.w*b.h,encoded=Buffer.alloc(rank*3),values=new Float32Array(rank*3);
  const L=rig.L,V=rig.V,H=norm(L.map((x,i)=>x+V[i])),vh=Math.max(0,dot(V,H)),fifth=(1-vh)**5;
  let clipped=0,peak=0,floorRoughness=0,behind=0;
  for(let i=0;i<rank;i++){
    const k=i*3,base=[0,1,2].map(j=>lin[a.map.base.rgb[k+j]]*a.cf[j]);
    const sample=j=>mode==='orm-treated-as-srgb'?lin[a.map.orm.rgb[k+j]]:a.map.orm.rgb[k+j]/255;
    const G=sample(mode==='orm-roughness-metalness-swapped'?2:1),B=sample(mode==='orm-roughness-metalness-swapped'?1:2);
    const m=B*a.mf,r0=G*a.rf,r=Math.max(.07,r0),ao=1+a.ao*(sample(0)-1);
    if(r0<.07)floorRoughness++;
    const v=a.map.normal?[0,1,2].map(j=>a.map.normal.rgb[k+j]/127.5-1):[0,0,1];
    const N=a.map.normal?norm([v[0]*a.ns,v[1]*a.ns*(mode==='normal-green-inverted'?-1:1),v[2]]):v;
    const nl=dot(N,L),nv=dot(N,V),nh=Math.max(0,dot(N,H));let DV=0;
    if(nl>0&&nv>0&&nh>0){
      const a2=r**4,t=nh*nh*(a2-1)+1;
      const ggx=a2/(Math.PI*t*t),G=.5/(nl*Math.sqrt(nv*nv*(1-a2)+a2)+nv*Math.sqrt(nl*nl*(1-a2)+a2));
      DV=ggx*G;
    }
    if(nl<=0||nv<=0)behind++;
    const F=.04+.96*fifth;let clip=false;
    for(let c=0;c<3;c++){
      const c0=base[c],dielectric=(1-F)*c0/Math.PI+F*DV,metal=(c0+(1-c0)*fifth)*DV;
      const direct=nl>0&&nv>0?Math.max(0,nl)*D.irradiance[c]*((1-m)*dielectric+m*metal):0;
      const re=direct*(mode==='occlusion-used-on-direct'?ao:1)+D.ambient[c]*(1-m)*c0*ao;
      const exact=values[k+c]=re,u=exact*D.exposure;
      peak=Math.max(peak,exact);if(u>1)clip=true;encoded[k+c]=enc(u);
    }
    if(clip)clipped++;
  }
  return {encoded,values,clipped,peak,floorRoughness,behind};
}
function compare(b,rig,real){
  const obs=rig.rgb,n=b.w*b.h;let bad=0,total=0,worst=0,first=null;
  for(let i=0;i<n;i++){
    const k=i*3,d=delta([real.encoded[k],real.encoded[k+1],real.encoded[k+2]],[obs[k],obs[k+1],obs[k+2]]);
    if(d>b.policy.tol8){bad++;first??={at:[i%b.w,Math.floor(i/b.w)],actual:[...real.encoded.subarray(k,k+3)],reference:[...obs.subarray(k,k+3)],error8:d};}
    total+=d;worst=Math.max(worst,d);
  }
  return {pixels:n,within:n-bad,outside:bad,error8Worst:worst,error8Mean:r5(total/n),first,withinPermille:Math.floor((n-bad)*1000/n)};
}
function calculate(b){
  const from=b.asset.map,rows=new Map(),failed=[];
  const mapEvidence=b.maps.map(x=>{
    const k=(x.at[1]*b.w+x.at[0])*3,actual=Object.fromEntries(Object.entries(from).filter(([,v])=>v).map(([id,v])=>[id,[...v.rgb.subarray(k,k+3)]]));
    const mismatch=Object.keys(actual).filter(n=>delta(x[n],actual[n])!==0);
    return {id:x.id,at:x.at,state:mismatch.length?'bound_map_witness_disagrees':'checked',expected:{base:x.base,orm:x.orm,...(from.normal?{normal:x.normal}:{})},actual,mismatch};
  });
  for(const p of mapEvidence)if(p.mismatch.length)failed.push({id:'bound_map_witness_disagrees',witness:p.id,mapRoles:p.mismatch});
  for(const rig of b.rigs){
    const real=shade(b,rig),metrics=compare(b,rig,real),issues=[];
    if(metrics.within<b.policy.withinPermille*metrics.pixels/1000)issues.push({id:'independent_rig_pixels_disagree',first:metrics.first});
    if(real.clipped*1000>b.policy.maxClippedPermille*metrics.pixels)issues.push({id:'display_preview_clipping_exceeds_guard',pixels:real.clipped});
    const marks=rig.desc.marks.map(m=>{
      const k=(m.at[1]*b.w+m.at[0])*3,actual=[...real.encoded.subarray(k,k+3)],reference=[...rig.rgb.subarray(k,k+3)],
        authorDelta=delta(m.expected,reference),predictionDelta=delta(m.expected,actual);
      if(authorDelta>b.policy.tol8||predictionDelta>b.policy.tol8)
        issues.push({id:authorDelta>b.policy.tol8?'separate_reference_mark_does_not_match_witness':'authored_swatch_mark_disagrees',mark:m.id,at:m.at});
      return {...m,actual,reference,authorDelta,predictionDelta};
    });
    const advice=issues.length?alternatives.filter(x=>x!=='normal-green-inverted'||from.normal).map(mode=>{
      const z=compare(b,rig,shade(b,rig,mode));
      return {hypothesis:mode,within:z.within,error8Mean:z.error8Mean,applied:false,better:z.within>metrics.within&&z.error8Mean<metrics.error8Mean};
    }).filter(a=>a.better).sort((a,b)=>b.within-a.within||a.error8Mean-b.error8Mean):[];
    const report={id:rig.desc.id,state:issues.length?'rig_refused':'rig_checked',metrics,marks,issues,diagnoses:advice,
      diagnosesAreCounterfactualOnly:true,linearPeak:r5(real.peak),previewClippedPixels:real.clipped,roughnessFloorPixels:real.floorRoughness,oppositeHemispherePixels:real.behind};
    rows.set(rig.desc.id,{rig,real,report});
    if(issues.length)failed.push({id:'rig_refused',rig:rig.desc.id,issues});
  }
  const state=failed.length?'material_witness_refused':'material_swatch_proof_ready',summary={state,inputSha256:b.inputSha256,
    asset:b.asset.stats,mapEvidence,rigCoverage:{references:b.rigs.length,passed:[...rows.values()].filter(z=>z.report.state==='rig_checked').length},failed,
    next:failed.length?'Inspect the exact source channel or independent pixel failure. Counterfactuals are model-only alternatives; correct the upstream original and supply new witnesses if needed.':null,limits,...meta()};
  return {b,summary,rows,portable:null,assets:new Map()};
}
function output(v,id,kind){
  const row=v.rows.get(id),key=kind+'/'+id;
  if(v.assets.has(key))return v.assets.get(key);
  let bytes;
  if(kind==='preview')bytes=encodeSdrProofRgb(v.b.w,v.b.h,row.real.encoded);
  else{
    const w=v.b.w,h=v.b.h,exr=createFloat32Scanlines(w,h,['R','G','B'],
      {auteurKernel:kernel,auteurSource:v.b.asset.stats.sha256},{chromaticities:[.64,.33,.30,.60,.15,.06,.3127,.329]});
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const base=exr.scanlineStart(y)+x*4,k=(y*w+x)*3;
      for(const [i,c] of ['R','G','B'].entries())exr.data.writeFloatLE(row.real.values[k+i],base+exr.offsets[c]);
    }
    bytes=exr.data;
  }
  const a={bytes,desc:{kind,id,viewport:[v.b.w,v.b.h],sha256:sha(bytes),bytes:bytes.length,
    encoding:kind==='preview'?'srgb8-png':'linear-srgb-primaries-float32-exr'}};
  v.assets.set(key,a);return a;
}
function seal(v){
  if(v.summary.state!=='material_swatch_proof_ready')return null;
  if(v.portable)return v.portable;
  const body={format:proof,state:v.summary.state,inputSha256:v.b.inputSha256,original:v.b.original,
    asset:v.b.asset.stats,mapEvidence:v.summary.mapEvidence,rigProofs:[...v.rows.values()].map(q=>q.report),
    outputs:[...v.rows.keys()].flatMap(id=>[output(v,id,'preview').desc,output(v,id,'linear').desc]),
    method,limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original materialWitness.plan receipt from this run');return r.v;
  }
  function which(v,key){need(ident(key)&&v.rows.has(key),'choose an original test rig');return v.rows.get(key);}
  function schema(){return {format,kernel,brief:{required:['format','title','kernel','source','size','mapWitnesses','rigs'],optional:['limits'],
    title:'Short ASCII production title.',
    source:'{glb:actual canonical base64 binary glTF v2,sha256:original byte digest}. Strict supported Texture Pack swatch only: one embedded opaque material, clamp TEXCOORD_0 binding, sRGB base, linear RGB ORM and optional positive-Z normal, no external paths/effects/extensions. Optional known bounded PBR factors honored.',
    size:'[exact packed native texture width,height] 8–480 × 8–320. All map and reference sizes match; sample native texel centers.',
    mapWitnesses:'3–16 {id,at:[x,y],base:[R,G,B],orm:[AO,Rough,Metal],normal?:[X,Y,Z]} from the original author’s independent source project. Omitting normal required if absent, expected exact raw RGB bytes. Distinct non-collinear points.',
    rigs:'3–7 {id,light:[x,y,z],view:[x,y,z],irradiance:[R,G,B],ambient:[R,G,B],exposure,reference:{png OR image,sha256},marks:[{id,at:[x,y],expected:[r,g,b]}]}. Light/view tangent unit directions positive Z, tangent +Y standard not image row-down. 0–8 linear irradiance/ambient channels, explicit sRGB-preview exposure .1–10. At least one ambient-only rig and independent direct-only rigs from signed +Y and -Y. Actual opaque PNG references under the same known software kernel, not arbitrary photographs, tone maps or rerendered from the GLB under test.',
    limits:'{tol8:3,withinPermille:990,maxClippedPermille:8}. All exact map witnesses and reference marks must pass. Roughness is clamped only in the software test to .07 to keep the numerical kernel bounded; physical maps do not change.'},
    workflow:['materialWitness.plan','materialWitness.inspect','materialWitness.render','materialWitness.linearPage','materialWitness.handoff','materialWitness.wirePage','materialWitness.check'],
    success:'material_swatch_proof_ready. Recovered bound texel roles and tested BRDF only; no equivalence to any real engine.',method,limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,key){return {...structuredClone(which(get(o),key).report),...meta()};}
  function render(o,key){
    const v=get(o);which(v,key);
    const z=output(v,key,'preview'),png=z.bytes.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    const diagnosticOnly=v.summary.state!=='material_swatch_proof_ready';
    images.push({data:png,mimeType:'image/png',via:'supplied-material-software-witness',note:diagnosticOnly?
      'Rejected material diagnostic; no approval or replacement applied.':'Declared software swatch produced from actual packed bytes; not an engine or visual approval.'});
    return {state:diagnosticOnly?'diagnostic_only':'material_swatch_proof_ready',image:images.length,...structuredClone(z.desc),diagnosticOnly,...meta()};
  }
  function page(bytes,raw){
    const {offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,bytes.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=bytes.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<bytes.length?next:null,total:bytes.length,sha256:sha(bytes),base64:out.toString('base64'),...meta()};
  }
  function linearPage(o,key,raw={}){
    const v=get(o);which(v,key);
    if(v.summary.state!=='material_swatch_proof_ready')return {state:'blocked',reason:'complete_material_witness_required',...meta()};
    return page(output(v,key,'linear').bytes,raw);
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_material_witness_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_material_witness_required',...meta()};
    return page(Buffer.from(canonical(a),'utf8'),raw);
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_material_witness_required',...meta()};
  }
  return {globals:{materialWitness:{schema,plan,inspect,render,linearPage,handoff,wirePage,check}}};
}
