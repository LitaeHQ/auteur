#!/usr/bin/env node
// Recompute an offline practical screen proof, then deliver exact uncompressed RGB through a lossless MOV.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createScreenPlayback} from '../mcp/lang/modules/screen_playback.mjs';
import {probeVideo} from './conform-edit-picture.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex');
const usage='Usage: node tools/export-screen-playback.mjs --spec inputs.json --out NEW_DIR [--frame N]';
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
  if(!q||!Array.isArray(q.source?.frames)||q.source.frames.length>24||!Array.isArray(q.art?.frames)||q.art.frames.length>24)
    throw Error('expected bounded original and artwork sequences');
  let budget=4*1024*1024;
  function local(value,requiredSuffix){
    if(typeof value!=='string'||value.length>180||!value.toLowerCase().endsWith(requiredSuffix)||
      isAbsolute(value)||value.includes('\\')||value.includes(':')||value.split('/').some(s=>!s||s==='..'||s==='.'))
      throw Error('expected an explicit regular '+requiredSuffix+' input under the specification directory');
    const p=realpathSync(resolve(root,value)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('source resolves outside the specification directory');
    const b=read(p,budget);budget-=b.length;
    return b.toString('base64');
  }
  function importRow(row){
    const {pngFile,protectFile,...out}=row;
    if(pngFile!==undefined){
      if(Object.hasOwn(out,'png')||Object.hasOwn(out,'rgb8'))throw Error('choose exactly one PNG input for each sample');
      out.png=local(pngFile,'.png');
    }
    if(protectFile!==undefined){
      if(Object.hasOwn(out,'protect8'))throw Error('choose exactly one mask input per source frame');
      out.protect8=local(protectFile,'.mask8');
    }
    return out;
  }
  q.source.frames=q.source.frames.map(importRow);
  q.art.frames=q.art.frames.map(importRow);
  return q;
}
function media(buffers,handoff){
  const temp=mkdtempSync(join(tmpdir(),'auteur-screen-review-'));
  try{
    const [w,h]=handoff.size,{num,den}=handoff.clock,file=join(temp,'insert.mov'),rgb=Buffer.concat(buffers);
    const call=(cmd,opts,maxBuffer=2**20,input)=>spawnSync(cmd,opts,{maxBuffer,input,timeout:45000,windowsHide:true});
    const encode=call('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe',
      '-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',num+'/'+den,'-i','pipe:0',
      '-map','0:v:0','-an','-sn','-dn','-c:v','png','-pix_fmt','rgb24','-threads','1',
      '-video_track_timescale',String(num),'-f','mov',file],2**20,rgb);
    if(encode.error||encode.status!==0)throw Error('cannot deliver source-rate RGB MOV: '+String(encode.error??encode.stderr).slice(0,320));
    const v=probeVideo(file,num/den,buffers.length,true,28);
    if(v.width!==w||v.height!==h||v.frames!==buffers.length||v.codec!=='png'||v.pixelFormat!=='rgb24'||
      BigInt(v.frameRate[0])*BigInt(den)!==BigInt(v.frameRate[1])*BigInt(num)||v.firstTimestamp!=='0')
      throw Error('MOV source raster, native clock, PNG/RGB encoding or count changed');
    const decode=call('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0',
      '-use_absolute_path','0','-noautorotate','-i',file,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
      '-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],rgb.length+8192);
    if(decode.error||decode.status!==0||!decode.stdout.equals(rgb))throw Error('independent movie decode differs from checked composite bytes');
    return {file:read(file,32*1024*1024),format:{...v,audio:false,retimed:false,exactDecodedRgbSha256:sum(rgb)}};
  }finally{rmSync(temp,{force:true,recursive:true});}
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const plan=parse(realpathSync(args[1])),s={images:[]},tool=createScreenPlayback({GtaError:Error,s}),
    p=tool.api.plan(plan),handoff=p.state==='checked'?tool.api.handoff(p):null;
  const want=args.length===6?Number(args[5]):p.failedFrames?.[0]??p.clock?.firstFrame,
    f=p.clock?tool.api.frame(p,want):null,files={};
  if(f?.images)for(const [k,v] of Object.entries(f.images)){
    if(!v.image)continue;
    const b=Buffer.from(s.images[v.image-1].data,'base64');
    if(sum(b)!==v.sha256)throw Error('exact PNG receipt mismatch');
    files[k+'-review.png']=b;
  }
  let info=null;
  if(handoff){
    const out=media(tool.extract(p),handoff);
    info=out.format;files['screen-playback.mov']=out.file;files['native-frame-map.json']=pack(handoff);
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:handoff?'delivered':'blocked',plan:p,selectedFrame:f,movie:info,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,renderKey:p.renderKey??null,failedFrames:p.failedFrames??[],files:[...Object.keys(files),'report.json']}).trim());
  return handoff?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=main();}
  catch(e){console.error('screen playback: '+e.message);process.exitCode=2;}
}
