#!/usr/bin/env node
// Recompute the checked track from explicitly supplied local marker stills, then write editable GLB.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/stage_matchmove.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex');
const usage='Usage: node tools/export/export-stage-matchmove.mjs --spec inputs.json --out NEW_DIR [--frame N]';
const pack=x=>JSON.stringify(x,null,2)+'\n';
function read(path,maximum){
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0));
  try{
    const before=fstatSync(fd);
    if(!before.isFile()||before.size<1||before.size>maximum)throw Error('not a bounded regular input file');
    const b=Buffer.alloc(before.size);
    for(let i=0;i<b.length;){
      const n=readSync(fd,b,i,b.length-i,i);
      if(!n)throw Error('input ended while reading');
      i+=n;
    }
    const after=fstatSync(fd);
    if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('input changed while reading');
    return b;
  }finally{closeSync(fd);}
}
function parse(path){
  const root=dirname(path),q=JSON.parse(read(path,4*1024*1024).toString('utf8'));
  if(!q||!Array.isArray(q.frames)||q.frames.length<2||q.frames.length>32)throw Error('expected two to 32 contiguous source stills');
  let budget=4*1024*1024;
  q.frames=q.frames.map(x=>{
    if(!Object.hasOwn(x,'pngFile'))return x;
    const {pngFile,...f}=x;
    if(typeof pngFile!=='string'||pngFile.length>180||!pngFile.toLowerCase().endsWith('.png')||
      isAbsolute(pngFile)||pngFile.includes('\\')||pngFile.includes(':')||pngFile.split('/').some(s=>!s||s==='..'||s==='.')||
      Object.hasOwn(f,'png')||Object.hasOwn(f,'rgb8'))throw Error('expected one explicit local regular PNG per native sample');
    const p=realpathSync(resolve(root,pngFile)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('PNG resolves outside the specification directory');
    const b=read(p,budget);budget-=b.length;
    return {...f,png:b.toString('base64')};
  });
  return q;
}
// This is an encoder, not proof validation. The CLI only calls it on the
// handoff created from actual recomputation in the current process.
export function encodeCameraTrack(h){
  const {keys,pins,viewport,clock,trackKey}=h,{num,den,firstFrame,exclusiveEnd}=clock,
    duration=(keys.length-1)*den/num,
    times=keys.map((_,i)=>Math.fround(i*den/num)),Ts=keys.flatMap(k=>k.translation),Rs=keys.flatMap(k=>k.rotation);
  const bytes=Buffer.alloc((times.length+Ts.length+Rs.length)*4);
  let p=0;
  for(const a of [times,Ts,Rs])for(const x of a){bytes.writeFloatLE(x,p);p+=4;}
  const gltf={
    asset:{version:'2.0',generator:'Auteur Stage Matchmove',extras:{scope:'Offline supplied marker matchmove, not capture or world truth.'}},
    scene:0,scenes:[{name:'Witnessed set camera and authored pins',nodes:Array.from({length:1+pins.length},(_,i)=>i)}],
    nodes:[{name:'CheckedStageCamera',camera:0,translation:keys[0].translation,rotation:keys[0].rotation},
      ...pins.map(k=>({name:k.id,translation:k.gltfTranslation,extras:{stageXYZ:k.stageWorld,role:'authored_unverified_placement_pin'}}))],
    cameras:[{name:'Fixed lens',type:'perspective',perspective:{aspectRatio:viewport.width/viewport.height,
      yfov:viewport.verticalFovDeg*Math.PI/180,znear:viewport.nearM,zfar:viewport.farM}}],
    animations:[{name:'Checked native frames',samplers:[{input:0,output:1,interpolation:'LINEAR'},{input:0,output:2,interpolation:'LINEAR'}],
      channels:[{sampler:0,target:{node:0,path:'translation'}},{sampler:1,target:{node:0,path:'rotation'}}],
      extras:{trackKey,clock,sourceFrameAtTimeZero:firstFrame,exclusiveSourceEnd:exclusiveEnd,lastNativeSampleSeconds:duration,
        sampledKeysOnly:true,nativeFrameSourceSha256:keys.map(k=>k.sourceSha256)}}],
    accessors:[{bufferView:0,componentType:5126,type:'SCALAR',count:keys.length,min:[times[0]],max:[times.at(-1)]},
      {bufferView:1,componentType:5126,type:'VEC3',count:keys.length},{bufferView:2,componentType:5126,type:'VEC4',count:keys.length}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:4*times.length},
      {buffer:0,byteOffset:4*times.length,byteLength:4*Ts.length},
      {buffer:0,byteOffset:4*(times.length+Ts.length),byteLength:4*Rs.length}],
    buffers:[{byteLength:bytes.length}],
  };
  const raw=Buffer.from(JSON.stringify(gltf)),JSONChunk=Buffer.alloc((raw.length+3)&~3,0x20);
  raw.copy(JSONChunk);
  const header=Buffer.alloc(20),bin=Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67);header.writeUInt32LE(2,4);header.writeUInt32LE(header.length+JSONChunk.length+bin.length+bytes.length,8);
  header.writeUInt32LE(JSONChunk.length,12);header.writeUInt32LE(0x4e4f534a,16);
  bin.writeUInt32LE(bytes.length);bin.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,JSONChunk,bin,bytes]);
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const q=parse(realpathSync(args[1])),s={images:[]},tool=install({GtaError:Error,s}).globals.stageMatchmove,
    plan=tool.plan(q),handoff=plan.state==='checked'?tool.handoff(plan):null;
  const want=args.length===6?Number(args[5]):plan.failedFrames?.[0]??plan.clock?.firstFrame,
    f=plan.clock?tool.frame(plan,want):null;
  let files={};
  if(handoff)files={'matchmove.glb':encodeCameraTrack(handoff),'camera-track.json':pack(handoff)};
  if(f?.images?.source){
    const readback=Buffer.from(s.images[f.images.source-1].data,'base64'),annotated=Buffer.from(s.images[f.images.overlay-1].data,'base64');
    if(sum(readback)!==f.images.sourceSha256||sum(annotated)!==f.images.overlaySha256)throw Error('offline diagnostic encoding digest mismatch');
    files['source-review.png']=readback;files['marker-review.png']=annotated;
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:handoff?'delivered':'blocked',plan,selectedFrame:f,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,trackKey:plan.trackKey??null,failedFrames:plan.failedFrames??[],files:[...Object.keys(files),'report.json']}).trim());
  return handoff?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===realpathSync(new URL(import.meta.url))){
  try{process.exitCode=main();}
  catch(e){console.error('stage matchmove: '+e.message);process.exitCode=2;}
}
