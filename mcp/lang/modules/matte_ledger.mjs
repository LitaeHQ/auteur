// Compile already-visible fractional ID coverage into rank-preserving
// Cryptomatte EXR. No segmentation, image tracking, occlusion solve or live IO.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {createFloat32Scanlines} from '../../../tools/post/float32-openexr.mjs';

const tags=['Cryptomatte','object ID','coverage masks','OpenEXR','multirank','offline'];
export const api=[
  {name:'matteLedger.schema',sig:'matteLedger.schema()',returns:'{format,brief,workflow,limits}',tags,
    summary:'Offline. Read the actual untinted coverage PNG to float32 ranked Cryptomatte contract and independent pixel witnesses.',
    example:'return matteLedger.schema()'},
  {name:'matteLedger.plan',sig:'matteLedger.plan(brief)',returns:'{state,layer,manifest,coverage,failed,executed:false}',tags,
    summary:'Offline. Check supplied native-frame per-object coverage, compile real bounded ranked Cryptomatte EXR bytes and re-extract declared separate author witnesses.',
    example:'return matteLedger.plan(matteBrief)'},
  {name:'matteLedger.inspect',sig:'matteLedger.inspect(original,frame)',returns:'{state,frame,stats,witnesses,exr,executed:false}',tags,
    summary:'Offline. Trace exact frame, pixel-level rank/coverage overflow and witness or missing-source evidence.',
    example:'const m=matteLedger.plan(matteBrief); return matteLedger.inspect(m,matteBrief.frames[0].frame)'},
  {name:'matteLedger.pick',sig:'matteLedger.pick(original,frame,[x,y])',returns:'{state,frame,ranked,visible,remainder,executed:false}',tags,
    summary:'Offline. Read exact decoded named and background rankings from the original output EXR bytes; not an independent author witness.',
    example:'const m=matteLedger.plan(matteBrief); return matteLedger.pick(m,matteBrief.frames[0].frame,[5,6])'},
  {name:'matteLedger.mask',sig:'matteLedger.mask(original,frame,names)',returns:'{state,image,sha256,selection,executed:false}',tags,
    summary:'Offline. Attach an exact grayscale8 data mask re-extracted from emitted Cryptomatte ranks. Only fully proved sequences may export selected masks.',
    example:'const m=matteLedger.plan(matteBrief); return matteLedger.mask(m,matteBrief.frames[0].frame,[matteBrief.names[0]])'},
  {name:'matteLedger.handoff',sig:'matteLedger.handoff(original)',returns:'{state,artifact?,reason?,executed:false}',tags,
    summary:'Offline. Seal the exact source addresses, named identifiers and ready OpenEXR byte hashes plus local exporter contract.',
    example:'const m=matteLedger.plan(matteBrief); return matteLedger.handoff(m)'},
  {name:'matteLedger.wirePage',sig:'matteLedger.wirePage(original,{offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Transfer exact lossless proof JSON without rounding original rational values or hash bits; blocked after refusal.',
    example:'const m=matteLedger.plan(matteBrief); return matteLedger.wirePage(m,{offset:0,length:1200})'},
  {name:'matteLedger.check',sig:'matteLedger.check(brief,artifact)',returns:'{state,sha256?,reason?,executed:false}',tags,
    summary:'Offline. Re-decode original coverage PNGs and recompute every EXR row, stable ID, and held-out selection witness.',
    example:'const m=matteLedger.plan(matteBrief); const h=matteLedger.handoff(m); return h.artifact?matteLedger.check(matteBrief,h.artifact):h'}
];
const format='auteur.matte-ledger/1',proof='auteur.matte-ledger-proof/1';
const limits='Only supplied post-occlusion named coverage bytes and authored native frame addresses. No object detection, straight alpha stacking, visual edge inference, beauty authentication, interpolation, depth, retiming, game, or universal compositor compatibility.';
const meta=()=>({source:'supplied-post-occlusion-coverage-pngs',runtimeChecked:null,maskInferred:false,
  objectIdentityInferred:false,reviewedInEditor:null,humanReview:null,visualConfirmed:null,promoted:false,executed:false});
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
const gcd=(a,b)=>b?gcd(b,a%b):a;
const hex=u=>u.toString(16).padStart(8,'0');
const keyName=s=>typeof s==='string'&&Buffer.byteLength(s)<=56&&s.length>0&&s.normalize('NFC')===s&&
  s.trim()===s&&/^[\p{L}\p{N}][\p{L}\p{N} ._:/-]*$/u.test(s)&&!(s in Object.prototype)&&s!=='prototype'&&s!=='then';
const PNG=Buffer.from('89504e470d0a1a0a','hex');

// MurmurHash3_x86_32(seed=0) used by the Cryptomatte specification.
// Use all UTF-8 bytes and write actual adjusted uint32 bits, never a JS
// float string, conversion through half float, or a color transform.
export function idHash32(text){
  const b=Buffer.from(text,'utf8');
  const rot=(x,r)=>(x<<r)|(x>>>(32-r)),mix=k=>Math.imul(rot(Math.imul(k,0xcc9e2d51),15),0x1b873593);
  let h=0,i=0;
  for(;i+4<=b.length;i+=4){h^=mix(b.readUInt32LE(i));h=Math.imul(rot(h,13),5)+0xe6546b64|0;}
  let tail=0;
  for(let j=0;j<b.length-i;j++)tail|=b[i+j]<<(8*j);
  if(i<b.length)h^=mix(tail);
  h^=b.length;h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);h^=h>>>16;
  return h>>>0;
}
const finiteHash=(u)=>{const exp=(u>>>23)&255;return (exp===0||exp===255?(u^(1<<23)):u)>>>0;};

function data(x,need){
  let nodes=26000,chars=18*1024*1024;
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
function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);
  return x<=y&&x<=z?a:y<=z?b:c;
}
function grayRead(o,w,h,images,need){
  const q=fields(o,['png','image','sha256'],['sha256'],need,'untinted original coverage');
  need(typeof q.sha256==='string'&&digestRE.test(q.sha256),'supply actual coverage PNG byte SHA-256');
  need((typeof q.png==='string'&&q.image===undefined)||(q.png===undefined&&int(q.image,1,12)),'provide actual png bytes OR one original MCP image index');
  const s=q.png??images[q.image-1]?.data,mime=q.png?'image/png':images[q.image-1]?.mimeType;
  need(mime==='image/png'&&typeof s==='string'&&s.length>60&&s.length<=2_800_000&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s),
    'bounded original grayscale coverage PNG base64 required');
  const buf=Buffer.from(s,'base64');
  need(buf.toString('base64')===s&&buf.subarray(0,8).equals(PNG)&&sha(buf)===q.sha256,'coverage PNG identity differs from declaration');
  let phase=0,count=0,ended=false;const parts=[];
  for(let p=8;p<buf.length;){
    need(++count<=128&&p+12<=buf.length,'invalid coverage PNG chunk layout');
    const n=buf.readUInt32BE(p),k=buf.toString('ascii',p+4,p+8),end=p+8+n,next=end+4;
    need(next<=buf.length&&crc32(buf.subarray(p+4,end))===buf.readUInt32BE(end),'damaged coverage PNG chunk');
    if(k==='IHDR'){
      need(p===8&&n===13&&buf.readUInt32BE(p+8)===w&&buf.readUInt32BE(p+12)===h&&buf.subarray(p+16,p+21).equals(Buffer.of(8,0,0,0,0)),
        'coverage must be exact-size 8-bit grayscale, untagged and non-interlaced');
      phase=1;
    }else if(k==='IDAT'){
      need(phase===1||phase===2,'misordered coverage PNG IDAT');phase=2;parts.push(buf.subarray(p+8,end));
    }else if(k==='IEND'){
      need(phase===2&&n===0&&next===buf.length,'invalid coverage PNG end');ended=true;break;
    }else need(false,'untinted coverage PNG accepts only IHDR, IDAT and IEND (no color, gamma, transparency or other tags)');
    p=next;
  }
  need(ended,'incomplete supplied coverage PNG');
  const width=w+1,comp=Buffer.concat(parts);
  let unpack;
  try {unpack=inflateSync(comp,{info:true,maxOutputLength:width*h});}
  catch {need(false,'cannot inflate bounded coverage PNG');}
  const a=unpack.buffer;
  need(a.length===width*h&&unpack.engine.bytesWritten===comp.length,'bad coverage row length or compressed trailing data');
  const out=Buffer.alloc(w*h);
  for(let y=0;y<h;y++){
    const start=y*width,filter=a[start],o=y*w;
    need(filter<=4,'malformed coverage PNG row filter');
    for(let x=0;x<w;x++){
      const left=x?out[o+x-1]:0,up=y?out[o+x-w]:0,corner=x&&y?out[o+x-w-1]:0;
      const prev=filter===1?left:filter===2?up:filter===3?(left+up)>>1:filter===4?paeth(left,up,corner):0;
      out[o+x]=(a[start+1+x]+prev)&255;
    }
  }
  return {bytes:out,sourceSha256:q.sha256,decodedSha256:sha(out)};
}
function grayWrite(w,h,bytes){
  const ih=Buffer.alloc(13),rows=Buffer.alloc(h*(w+1));
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;
  for(let y=0;y<h;y++)bytes.copy(rows,y*(w+1)+1,y*w,(y+1)*w);
  function chunk(name,data){
    const c=Buffer.alloc(data.length+12);c.writeUInt32BE(data.length);c.write(name,4,4,'ascii');data.copy(c,8);
    c.writeUInt32BE(crc32(c.subarray(4,-4)),c.length-4);return c;
  }
  return Buffer.concat([PNG,chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
// Shared, unchanged untinted grayscale8 PNG transport for supplied mask proof.
export {grayRead as readCoveragePng,grayWrite as writeCoveragePng};
function parse(raw,images,need){
  const q=fields(data(raw,need),['format','title','viewport','layer','maxRanks','clock','names','frames','witnesses'],
    ['format','title','viewport','layer','maxRanks','clock','names','frames','witnesses'],need,'matte brief');
  need(q.format===format&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,56}$/.test(q.title),'need exact matte-ledger format and a short ASCII title');
  need(typeof q.layer==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,14}[A-Za-z_]$/.test(q.layer),'use a portable Cryptomatte layer name without trailing digits');
  need(Array.isArray(q.viewport)&&q.viewport.length===2&&int(q.viewport[0],8,640)&&int(q.viewport[1],8,480)&&[2,4,6].includes(q.maxRanks),
    'use a native viewport 8–640 × 8–480 and exactly 2, 4 or 6 ranks (background counts)');
  const [w,h]=q.viewport;
  const clock=fields(q.clock,['source','num','den'],['source','num','den'],need,'native clock');
  need(ident(clock.source)&&int(clock.num,1,120000)&&int(clock.den,1,10000)&&gcd(clock.num,clock.den)===1&&num(clock.num/clock.den,1,120),
    'clock source and a reduced native 1–120 fps rational required');
  need(Array.isArray(q.names)&&q.names.length>=2&&q.names.length<=12&&q.names.every(keyName)&&uniq(q.names),'supply 2–12 distinct stable NFC UTF-8 visible object names');
  const names=[...q.names].sort(),idMap=new Map(names.map(s=>[s,finiteHash(idHash32(s))]));
  need(uniq([...idMap.values()]),'Cryptomatte 32-bit identifier collision after finite conversion; rename one declared object');
  const manifest=Object.fromEntries(names.map(s=>[s,hex(idMap.get(s))])),codes=new Map([...idMap.entries()].map(([key,v])=>[v,key]));
  const tag=hex(finiteHash(idHash32(q.layer))).slice(0,7);
  const cprefix='cryptomatte/'+tag+'/';
  const attributes={
    [cprefix+'name']:q.layer,[cprefix+'hash']:'MurmurHash3_32',[cprefix+'conversion']:'uint32_to_float32',[cprefix+'manifest']:canonical(manifest),
  };
  need(Array.isArray(q.frames)&&q.frames.length>=2&&q.frames.length<=6&&q.frames.length*names.length*w*h<=4_000_000&&
    q.frames.length*q.maxRanks*w*h*8<=48*1024*1024,'need 2–6 original frame records within coverage and EXR budgets');
  const frames=[],byFrame=new Map();
  let prev=-1;
  for(const a of q.frames){
    const f=fields(a,['frame','mattes'],['frame','mattes'],need,'native source frame');
    need(int(f.frame,0,1e8)&&f.frame>prev,'native frame numbers must be unique and strictly ascending without renumbering');
    prev=f.frame;
    const def=fields(f.mattes,names,names,need,'complete original mattes');
    const mattes=new Map();
    for(const n of names)mattes.set(n,grayRead(def[n],w,h,images,need));
    const r={frame:f.frame,mattes};frames.push(r);byFrame.set(r.frame,r);
  }
  need(Array.isArray(q.witnesses)&&q.witnesses.length>=3*q.frames.length&&q.witnesses.length<=60,'need at least three independent pixel witnesses per native frame');
  const witnesses=q.witnesses.map(o=>{
    const z=fields(o,['id','frame','at','expected','background'],['id','frame','at','expected','background'],need,'independent coverage witness');
    need(ident(z.id)&&byFrame.has(z.frame)&&Array.isArray(z.at)&&z.at.length===2&&int(z.at[0],0,w-1)&&int(z.at[1],0,h-1)&&int(z.background,0,255),
      'give named source frame and exact [x,y] upper-left pixel plus expected uncovered 8-bit mass');
    const a=fields(z.expected,names,names,need,'all expected named coverage codes');
    need(Object.values(a).every(x=>int(x,0,255))&&Object.values(a).reduce((a,b)=>a+b,0)+z.background===255,
      'complete independent witness mass plus background must equal 255 codes exactly');
    return z;
  });
  need(uniq(witnesses.map(x=>x.id))&&uniq(witnesses.map(x=>x.frame+'/'+x.at.join('/'))),'do not duplicate author witnesses');
  for(const f of frames){
    const z=witnesses.filter(x=>x.frame===f.frame);
    need(z.length>=3&&z.some(x=>x.background===255)&&z.some(x=>Object.values(x.expected).filter(k=>k>0).length>=2)&&
      z.some(x=>x.background>0&&x.background<255),'each frame needs exact empty, multiple-object and fractional background witnesses');
  }
  const original={format,title:q.title,viewport:q.viewport,layer:q.layer,maxRanks:q.maxRanks,clock,names,
    frames:frames.map(f=>({frame:f.frame,mattes:Object.fromEntries([...f.mattes].map(([n,s])=>[n,{sourceSha256:s.sourceSha256,decodedSha256:s.decodedSha256}]))})),witnesses};
  return {original,inputSha256:digest(original),w,h,frames,byFrame,names,idMap,codes,manifest,tag,attributes,maxRanks:q.maxRanks,
    layer:q.layer,witnesses};
}
const pairChannels=['R','G','B','A'];
function chan(prefix,rank,offset){return prefix+String(Math.floor(rank/2)).padStart(2,'0')+'.'+pairChannels[(rank%2)*2+offset];}
function build(b,f){
  const {w,h,maxRanks,layer}=b,channels=Array.from({length:maxRanks},(_,i)=>[chan(layer,i,0),chan(layer,i,1)]).flat();
  const stats={pixels:w*h,emptyPixels:0,mixedObjectPixels:0,partialBackgroundPixels:0,rankPixelOverflow:0,excessCoveragePixels:0,
    peakRanks:0,maxCoverage8:0,firstOverflow:null,firstCoverageExcess:null};
  const scan=createFloat32Scanlines(w,h,channels,b.attributes);
  const {data,offsets,scanlineStart}=scan;
  for(let y=0;y<h;y++){
    const row=scanlineStart(y);
    for(let x=0;x<w;x++){
      const k=y*w+x,pairs=[];let total=0;
      for(const [name,src] of f.mattes){
        const value=src.bytes[k];
        if(value){total+=value;pairs.push([b.idMap.get(name),value]);}
      }
      stats.maxCoverage8=Math.max(total,stats.maxCoverage8);
      if(!total)stats.emptyPixels++;else if(total<255)stats.partialBackgroundPixels++;
      if(pairs.length>=2)stats.mixedObjectPixels++;
      if(total>255){
        stats.excessCoveragePixels++;
        stats.firstCoverageExcess??={at:[x,y],total8:total,contributors:pairs.map(([id,value])=>({name:b.codes.get(id),coverage8:value}))};
        continue;
      }
      if(total<255)pairs.push([0,255-total]);
      stats.peakRanks=Math.max(stats.peakRanks,pairs.length);
      if(pairs.length>maxRanks){
        stats.rankPixelOverflow++;
        stats.firstOverflow??={at:[x,y],required:pairs.length,allowed:maxRanks,contributors:pairs.map(([id,value])=>({name:b.codes.get(id)??null,coverage8:value}))};
        continue;
      }
      // High coverage first; sort by unsigned ID, including zero, for exact ties.
      pairs.sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
      for(const [idx,[id,cover]] of pairs.entries()){
        data.writeUInt32LE(id,row+x*4+offsets[chan(layer,idx,0)]);
        data.writeFloatLE(cover/255,row+x*4+offsets[chan(layer,idx,1)]);
      }
    }
  }
  return {stats,compiled:stats.excessCoveragePixels||stats.rankPixelOverflow?null:{...scan,sha256:sha(data),channels}};
}
function pick(b,x,y,compiled){
  const {data,offsets,scanlineStart}=compiled,row=scanlineStart(y)+x*4,ranked=[],visible=Object.fromEntries(b.names.map(n=>[n,0]));
  let remainder=0,valid=true;
  const seen=new Set();
  for(let j=0;j<b.maxRanks;j++){
    const bits=data.readUInt32LE(row+offsets[chan(b.layer,j,0)]),c=data.readFloatLE(row+offsets[chan(b.layer,j,1)]),n=Math.round(c*255);
    if(c===0){if(bits!==0)valid=false;continue;}
    const name=b.codes.get(bits)??null;
    if(seen.has(bits)||bits!==0&&name===null||!int(n,1,255)||Math.fround(n/255)!==c)valid=false;
    seen.add(bits);ranked.push({rank:j,name,bits:hex(bits),coverage8:n});
    if(name===null)remainder=n;else visible[name]=n;
  }
  if(remainder+Object.values(visible).reduce((a,v)=>a+v,0)!==255)valid=false;
  return {valid,at:[x,y],visible,remainder,ranked};
}
function linkedReadback(b,f,c){
  let bad=0,first=null;
  for(let y=0;y<b.h;y++)for(let x=0;x<b.w;x++){
    const i=y*b.w+x,p=pick(b,x,y,c);
    const badId=b.names.find(n=>p.visible[n]!==f.mattes.get(n).bytes[i]);
    if(!p.valid||badId!==undefined){bad++;first??={at:[x,y],name:badId??null};}
  }
  return {bad,first,checkedPixels:b.w*b.h};
}
function calculate(b){
  const frames=new Map(),failed=[];
  for(const f of b.frames){
    const z=build(b,f),{compiled,stats}=z,row={frame:f.frame,state:'blocked',stats,byteReadback:null,witnesses:[],exr:null,issues:[]};
    frames.set(f.frame,{f,z,row});
    if(!compiled){
      if(stats.excessCoveragePixels)row.issues.push({id:'named_coverage_exceeds_255',first:stats.firstCoverageExcess});
      if(stats.rankPixelOverflow)row.issues.push({id:'declared_rank_budget_loses_coverage',first:stats.firstOverflow});
    }else{
      row.byteReadback=linkedReadback(b,f,compiled);
      if(row.byteReadback.bad)row.issues.push({id:'byte_roundtrip_does_not_conserve_author_coverage',first:row.byteReadback.first});
      for(const w of b.witnesses.filter(x=>x.frame===f.frame)){
        const v=pick(b,...w.at,compiled),pass=v.valid&&v.remainder===w.background&&b.names.every(n=>v.visible[n]===w.expected[n]);
        row.witnesses.push({id:w.id,at:w.at,state:pass?'checked':'named_witness_disagrees',expected:w.expected,actual:v.visible,
          expectedBackground:w.background,actualBackground:v.remainder,ranked:v.ranked});
        if(!pass)row.issues.push({id:'named_witness_disagrees',witness:w.id,at:w.at});
      }
      if(!row.issues.length){
        row.state='verified_frame';
        row.exr={frame:f.frame,filename:'frame-'+String(f.frame).padStart(8,'0')+'.exr',sha256:compiled.sha256,bytes:compiled.data.length,
          channels:compiled.channels,viewport:[b.w,b.h]};
      }
    }
    if(row.issues.length)failed.push({frame:f.frame,issues:row.issues});
  }
  const passed=[...frames.values()].filter(z=>z.row.state==='verified_frame');
  const state=failed.length?'matte_ledger_refused':'cryptomatte_ready',summary={state,inputSha256:b.inputSha256,
    layer:b.layer,layerKey:b.tag,manifest:b.manifest,coverage:{frames:b.frames.length,verifiedFrames:passed.length,
      declaredWitnesses:b.witnesses.length,verifiedWitnesses:[...frames.values()].flatMap(z=>z.row.witnesses).filter(w=>w.state==='checked').length},
    failed,next:failed.length?'Inspect the exact source pixel and native address. Do not clamp an invalid mask sum or discard a lower rank. Correct original post-occlusion weights or explicitly request a larger rank budget in a new brief.':null,limits,...meta()};
  return {b,summary,frames,portable:null};
}
function seal(v){
  if(v.summary.state!=='cryptomatte_ready')return null;
  if(v.portable)return v.portable;
  const b=v.b,body={format:proof,state:v.summary.state,inputSha256:b.inputSha256,original:b.original,
    metadata:{layer:b.layer,layerKey:b.tag,hash:'MurmurHash3_32',conversion:'uint32_to_float32',manifest:b.manifest,
      background:'ID bits 00000000, carrying exact unassigned coverage if nonzero; empty slots have zero coverage'},
    assets:[...v.frames.values()].map(z=>z.row.exr),proofs:[...v.frames.values()].map(z=>({frame:z.row.frame,stats:z.row.stats,
      byteReadback:z.row.byteReadback,witnesses:z.row.witnesses})),
    output:{export:['node','tools/export/export-matte-ledger.mjs','--spec','MATTE-BRIEF.json','--out','NEW-MATTE-DIRECTORY'],
      storage:'single-part uncompressed scanline OpenEXR v2 float32 named ranks only; no beauty or embedded gamma',
      keepNativeFrameAddress:true},limits,...meta()};
  v.portable={...body,sha256:digest(body)};return v.portable;
}
export function generateMatteLedger(brief){
  const need=(x,message)=>{if(!x)throw Error('Matte Ledger: '+message);};
  const v=calculate(parse(brief,[],need)),receipt=seal(v);
  return {report:structuredClone(v.summary),artifact:receipt?structuredClone(receipt):null,
    files:receipt?[...v.frames.values()].map(z=>({name:z.row.exr.filename,bytes:z.z.compiled.data,sha256:z.row.exr.sha256})):[]};
}
export function install({GtaError,E,s}){
  const refs=new WeakMap(),session=()=>E.als.getStore();
  const need=(x,message)=>{if(!x)throw new GtaError(message);};
  function result(raw){return calculate(parse(raw,session()?.images??s?.images??[],need));}
  function get(o){
    const r=refs.get(o);need(r&&r.session===session(),'use the original matteLedger.plan receipt from this run');return r.v;
  }
  function frameOf(v,frame){need(v.frames.has(frame),'choose an original native source frame');return v.frames.get(frame);}
  function schema(){return {format,brief:{required:['format','title','viewport','layer','maxRanks','clock','names','frames','witnesses'],
    title:'Short ASCII production title.',
    viewport:'Original [width,height] 8–640 × 8–480; top-left image origin, integer native pixel addresses. Nothing scaled.',
    layer:'Portable Cryptomatte layer label, 2–16 letters/digits/underscore, must end letter/underscore; not the names of individual objects.',
    maxRanks:'Exactly 2, 4 or 6. Transparent pixels carry explicit ID zero with remaining mass. Zero-ID residual consumes one rank when nonzero. Any sample requiring too many ranks or named coverage exceeding 255 blocks the entire output.',
    clock:'{source:identifier,num,den} reduced rational native 1–120 fps. Frame addresses are retained verbatim; no assumptions between samples.',
    names:'2–12 stable NFC UTF-8 visible object labels; must be exactly named in every frame’s mattes and every independent witness. Distinct name collisions after hash conversion refused.',
    frames:'2–6 unique increasing original frame values {frame,mattes:{[everyName]:{png OR image,sha256}}}. Untagged single-channel grayscale8 noninterlaced PNG where code 0–255 is already-visible fractional coverage (not straight alpha before occlusion). SHA-256 is over original PNG bytes. Mark absent objects with original all-zero mask; no omission or guessed coverage.',
    witnesses:'3+ per frame, ≤60 overall, {id,frame,at:[x,y],expected:{[everyName]:0..255},background:0..255}. Include an empty pixel, a mixed-object pixel and one partial-background pixel per frame, from a separate author reference. Every named weight plus explicit remaining background sums to 255. No arbitrary tolerance or renormalization.'},
    workflow:['matteLedger.plan','matteLedger.inspect','matteLedger.pick','matteLedger.mask','matteLedger.handoff','matteLedger.wirePage','matteLedger.check'],
    success:'cryptomatte_ready. Actual EXR byte identities and exact full-coverage roundtrip, not installation or beauty registration.',limits,...meta()};}
  function plan(raw){
    const v=result(raw),o=structuredClone(v.summary);refs.set(o,{v,session:session()});return o;
  }
  function inspect(o,frame){
    const v=get(o);return {...structuredClone(frameOf(v,frame).row),...meta()};
  }
  function query(o,frame,at){
    const v=get(o),{z}=frameOf(v,frame),a=data(at,need);
    need(Array.isArray(a)&&a.length===2&&int(a[0],0,v.b.w-1)&&int(a[1],0,v.b.h-1),'choose original [x,y] in-bounds pixel');
    if(!z.compiled)return {state:'blocked',reason:'invalid_original_rank_or_coverage',frame,...meta()};
    return {state:'decoded_original_exr_pixel',frame,...pick(v.b,...a,z.compiled),independentWitness:false,...meta()};
  }
  function mask(o,frame,names){
    const v=get(o),f=frameOf(v,frame),b=v.b,keys=data(names,need);
    need(Array.isArray(keys)&&keys.length>=1&&keys.every(x=>b.idMap.has(x))&&uniq(keys),'choose distinct original object names, not background');
    if(v.summary.state!=='cryptomatte_ready')return {state:'blocked',reason:'complete_matte_ledger_proof_required',image:null,...meta()};
    const out=Buffer.alloc(b.w*b.h);
    for(let y=0;y<b.h;y++)for(let x=0;x<b.w;x++){
      const p=pick(b,x,y,f.z.compiled);out[y*b.w+x]=keys.reduce((n,k)=>n+p.visible[k],0);
    }
    const a=grayWrite(b.w,b.h,out),png=a.toString('base64'),images=session()?.images??s?.images;
    if(!Array.isArray(images)||images.length>=12||images.reduce((n,u)=>n+(u.data?.length??0),0)+png.length>8*1024*1024)
      return {state:'blocked',reason:'attachment_budget',image:null,...meta()};
    images.push({data:png,mimeType:'image/png',via:'supplied-cryptomatte-coverage',note:'Exact grayscale coverage re-extracted from authored matte EXR; not a color image or standalone subject detection.'});
    return {state:'cryptomatte_ready',image:images.length,frame,selection:keys,viewport:[b.w,b.h],sha256:sha(a),rawCoverageSha256:sha(out),
      sourceExrSha256:f.z.compiled.sha256,...meta()};
  }
  function handoff(o){
    const a=seal(get(o));
    return a?{state:a.state,artifact:structuredClone(a),...meta()}:{state:'blocked',reason:'complete_matte_ledger_proof_required',...meta()};
  }
  function wirePage(o,raw={}){
    const a=seal(get(o));
    if(!a)return {state:'blocked',reason:'complete_matte_ledger_proof_required',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(raw,need),['offset','length'],[],need,'page range');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const out=b.subarray(offset,offset+length),next=offset+out.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:out.toString('base64'),...meta()};
  }
  function check(raw,portable){
    const a=seal(result(raw)),p=data(portable,need);
    return a&&p?.format===proof&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:a.sha256,...meta()}:
      {state:'blocked',reason:a?'different_frozen_source_and_check_proof':'complete_matte_ledger_proof_required',...meta()};
  }
  return {globals:{matteLedger:{schema,plan,inspect,pick:query,mask,handoff,wirePage,check}}};
}
