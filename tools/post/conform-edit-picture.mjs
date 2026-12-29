#!/usr/bin/env node
// Render one preconformed offline picture segment. No game, media network, or audio.
import { spawn, spawnSync } from 'node:child_process';
import { constants, copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { exportEditorialOtio } from '../../mcp/lang/modules/turnover.mjs';

const version='auteur.picture-conform/1';
const maxFrames=360,maxFile=512*1024*1024;
const check=(ok,message)=>{if(!ok) throw new Error('conform picture: '+message);};
const int=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
const fields=(x,keys,where)=>check(x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).every(k=>keys.includes(k)),'invalid '+where+' fields');
const trimPath=f=>typeof f==='string'&&f.length<=200&&f.split('/').every(p=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(p)&&!p.endsWith('.'));
const shortFile=f=>trimPath(f)&&/\.(mov|mp4|m4v)$/i.test(f);
const sourceCmd=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const colorTags=['bt709','bt470bg','smpte170m','smpte240m','unknown','unspecified','reserved','iec61966-2-1','gbr','fcc','bt2020nc','bt2020c','chroma-derived-nc','chroma-derived-c','smpte428'];
const supportedPixels=new Set(['rgb24','bgr24','yuv420p','yuv422p','yuv444p','yuvj420p','yuvj422p','yuvj444p','gbrp']);
const evidence='Exact clock and emitted RGB24 frame selection for a supplied local file. No audio, motion interpolation, HDR, synchronization, NLE playback, visual quality, or game verified.';
function ratio(value,where) {
  check(typeof value==='string'&&/^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(value),where+' needs a positive rational N/D');
  const [a,b]=value.split('/').map(Number);
  return {a,b,value:a/b};
}
function atRate(x,y) {return Math.abs(x-y)<=1e-10*Math.max(1,Math.abs(x),Math.abs(y));}

export function planPictureConform(input) {
  fields(input,['format','edit','segment','frameRate','source'],'spec');
  const {format,edit,segment,frameRate,source}=input;
  check(format===version,'unsupported format');
  check(typeof segment==='string'&&segment.length<=32,'name one edit segment');
  fields(source,['file','sourceFrame0'],'source');
  const {file,sourceFrame0=0}=source;
  check(shortFile(file)&&int(sourceFrame0,0,2_160_000),'use a simple local MOV/MP4/M4V and a whole source frame origin');
  const receipt=exportEditorialOtio({format:'auteur.editorial-turnover/1',name:'Picture conform',edit,placeholders:true}).report;
  check(receipt.manifest,'blocked edit: '+receipt.reason);
  const clip=receipt.manifest.find(r=>r.id===segment);
  check(clip&&clip.mode!=='native','choose an existing hold or retime; native trims should stay editable');
  check(int(clip.outputFrames,1,maxFrames),'select a segment of at most '+maxFrames+' output frames');
  const outputClock=ratio(frameRate,'output frameRate');
  check(atRate(outputClock.value,receipt.fps),'frameRate does not match the authored edit grid');
  const {editTime}=makeEdit({GtaError:Error}).globals,p=editTime.plan(edit),fileIndices=[];
  for(let n=clip.atFrame;n<clip.endFrame;n+=12) {
    const {rows}=editTime.sample(p,Array.from({length:Math.min(12,clip.endFrame-n)},(_,j)=>n+j));
    for(const row of rows) {
      // A repeated prior frame is intentional: no cross-cut blends,
      // interpolation or guessing the contents of a missing source frame.
      const k=row.frames[0]-sourceFrame0;
      check(row.segment===segment&&int(k,0,maxFrames-1)&&k>=(fileIndices.at(-1)??0),
        'all chosen frames must be in the first '+maxFrames+' frames of one forward local source');
      fileIndices.push(k);
    }
  }
  return {clip,file,sourceFrame0,outputClock,fileIndices};
}
function readJson(cmd,args,label) {
  const r=spawnSync(cmd,args,{encoding:'utf8',timeout:300000,maxBuffer:2*1024*1024,windowsHide:true});
  check(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,800));
  try {return JSON.parse(r.stdout);}
  catch {throw new Error('conform picture: '+label+' returned invalid JSON');}
}
function supportedOrientation(v) {
  return (v.tags?.rotate===undefined||v.tags.rotate==='0')&&
    !(v.side_data_list??[]).some(x=>x.side_data_type==='Display Matrix'||/Dolby|HDR/i.test(x.side_data_type??''));
}
function frameAspect(x) {return x===undefined||x==='1:1'||x==='N/A';}
function sdr(x) {return x===undefined||colorTags.includes(x);}
function parseTimestamp(x,label) {
  check(typeof x==='string'||Number.isSafeInteger(x),'missing '+label);
  const t=String(x);check(/^-?\d{1,15}$/.test(t),'invalid '+label);return BigInt(t);
}
export function probeVideo(path,rate,exactFrames=null,details=false,decodedFrameLimit=maxFrames) {
  check(int(decodedFrameLimit,1,576),'invalid bounded frame probe limit');
  const args=['-v','error',...sourceCmd,'-select_streams','v','-of','json'];
  // The header and the clock of its frames in one look: starting ffprobe is nearly all it costs. It reads one frame more
  // than is allowed at most, so a film that is too long is refused by its header and not decoded to its end.
  const entries='frame=best_effort_timestamp,width,height,pix_fmt,sample_aspect_ratio,interlaced_frame,color_transfer,color_primaries,color_space,color_range';
  const header=readJson('ffprobe',[...args,'-show_streams','-show_frames','-show_entries',entries,'-read_intervals','%+#'+(decodedFrameLimit+1),path],'video header and frame clock probe');
  check(header.streams?.length===1,'require exactly one video track');
  const v=header.streams[0],n=Number(v.nb_frames);
  check(v.disposition?.attached_pic!==1&&int(v.width,2,1920)&&int(v.height,2,1080)&&
    int(n,1,decodedFrameLimit)&&(exactFrames===null||n===exactFrames),
    'require an ordinary video track, 2x2–1920x1080 and 1–'+decodedFrameLimit+' declared frames');
  check(frameAspect(v.sample_aspect_ratio)&&supportedOrientation(v),'non-square or rotated media is not supported');
  check(supportedPixels.has(v.pix_fmt)&&sdr(v.color_transfer)&&sdr(v.color_primaries)&&sdr(v.color_space),
    'require an SDR, supported 8-bit source');
  check(v.field_order===undefined||v.field_order==='unknown'||v.field_order==='progressive','interlaced media is not supported');
  const avg=ratio(v.avg_frame_rate,'source frame rate'),tb=ratio(v.time_base,'video time base');
  check(atRate(avg.value,rate),'source file frame rate does not match the declared clock');
  const {frames}=header;
  check(Array.isArray(frames)&&frames.length===n,'video frame count differs from header');
  const start=parseTimestamp(frames[0].best_effort_timestamp,'first frame time');
  for(const [i,f] of frames.entries()) {
    check(f.width===v.width&&f.height===v.height&&f.pix_fmt===v.pix_fmt&&frameAspect(f.sample_aspect_ratio)&&
      f.interlaced_frame===0&&sdr(f.color_transfer)&&sdr(f.color_primaries)&&sdr(f.color_space),'frame format changes, interlacing or non-SDR data');
    const off=parseTimestamp(f.best_effort_timestamp,'frame time')-start;
    check(off*BigInt(tb.a)*BigInt(avg.a)===BigInt(i)*BigInt(tb.b)*BigInt(avg.b),
      'variable, missing or irregular frame time at file frame '+i);
  }
  const common={width:v.width,height:v.height,frames:n,fps:avg.value,codec:v.codec_name,pixelFormat:v.pix_fmt};
  if(!details)return common;
  return {...common,frameRate:[avg.a,avg.b],timeBase:[tb.a,tb.b],firstTimestamp:String(start),
    transfer:v.color_transfer??null,primaries:v.color_primaries??null,matrix:v.color_space??null,range:v.color_range??null,
    streamDuration:v.duration_ts??null,streamStart:v.start_pts??null,
    frameColors:frames.map(f=>[f.color_transfer??null,f.color_primaries??null,f.color_space??null,f.color_range??null])};
}

function child(cmd,args,stdio) {
  const process=spawn(cmd,args,{stdio,windowsHide:true,timeout:300000,killSignal:'SIGKILL'});
  let text='',error=null;
  process.on('error',e=>{error=e;});
  process.stderr.setEncoding('utf8');
  process.stderr.on('data',s=>{if(text.length<4096) text+=s.slice(0,4096-text.length);});
  const done=new Promise(resolve=>{
    process.once('close',(code,signal)=>resolve({ok:code===0&&!error,why:String(error??text).trim()||String(signal??code)}));
  });
  return {process,done};
}
const write=(stream,frame)=>new Promise((resolve,reject)=>stream.write(frame,e=>e?reject(e):resolve()));
function expression(indices) {
  const runs=[];
  for(const n of indices) {
    if(runs.at(-1)?.[1]===n-1) runs.at(-1)[1]=n; else runs.push([n,n]);
  }
  return runs.map(([a,b])=>a===b?'eq(n\\,'+a+')':'between(n\\,'+a+'\\,'+b+')').join('+');
}

async function encode(source,target,shape,indices,clock) {
  const unique=[...new Set(indices)],size=shape.width*shape.height*3;
  const dec=child('ffmpeg',['-hide_banner','-v','error','-nostdin','-threads','1',...sourceCmd,'-noautorotate',
    '-i',source,'-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf','select='+expression(unique),
    '-fps_mode','passthrough','-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],['ignore','pipe','pipe']);
  const enc=child('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe',
    '-f','rawvideo','-pixel_format','rgb24','-video_size',shape.width+'x'+shape.height,
    '-framerate',clock.a+'/'+clock.b,'-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24','-threads','1',
    '-video_track_timescale',String(clock.a),'-fs',String(maxFile),'-f','mov',target],['pipe','ignore','pipe']);
  enc.process.stdin.on('error',()=>{});
  try {
    let sourceFrame=0,outFrame=0,bytes=0;
    const frame=Buffer.alloc(size);
    for await(const buf of dec.process.stdout) {
      for(let pos=0;pos<buf.length;) {
        const take=Math.min(buf.length-pos,size-bytes);
        buf.copy(frame,bytes,pos,pos+take);
        pos+=take;bytes+=take;
        if(bytes<size) continue;
        check(sourceFrame<unique.length,'decoder sent extra selected frames');
        const index=unique[sourceFrame++];
        while(indices[outFrame]===index) {
          await write(enc.process.stdin,frame);
          outFrame++;
        }
        bytes=0;
      }
    }
    enc.process.stdin.end();
    const [a,b]=await Promise.all([dec.done,enc.done]);
    check(a.ok,'frame decoder failed: '+a.why);
    check(b.ok,'MOV encoder failed: '+b.why);
    check(bytes===0&&sourceFrame===unique.length&&outFrame===indices.length,'selected picture count mismatch during decode or encode');
  } catch(e) {
    dec.process.kill();enc.process.kill();
    await Promise.all([dec.done,enc.done]);
    throw e;
  }
}
function fingerprint(path) {
  const s=statSync(path,{bigint:true});
  check(s.isFile()&&s.size>0n&&s.size<=BigInt(maxFile),'require a bounded local video file');
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
}
function inside(root,path) {
  const child=relative(root,path);
  return child!==''&&child!=='..'&&!child.startsWith('..'+sep)&&!isAbsolute(child);
}

async function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/conform-edit-picture.mjs --spec picture-conform.json --out prepared/segment.mov');
  const file=realpathSync(args[1]),root=dirname(file),st=statSync(file);
  check(st.isFile()&&st.size>0&&st.size<=256*1024,'spec must be a bounded JSON file');
  const plan=planPictureConform(JSON.parse(readFileSync(file,'utf8')));
  const src=realpathSync(resolve(root,plan.file));
  check(inside(root,src),'source file must resolve inside the spec directory');
  const dest=resolve(args[3]),destDir=realpathSync(dirname(dest));
  check(destDir===root||inside(root,destDir),'output folder must resolve inside the spec directory');
  const output=relative(root,resolve(destDir,dest.split(sep).at(-1))).split(sep).join('/');
  check(trimPath(output)&&/\.mov$/i.test(output),'output must be a simple local .mov path');
  const original=fingerprint(src);
  const v=probeVideo(src,plan.clip.sourceRate);
  check(plan.fileIndices.at(-1)<v.frames,'source file is shorter than the chosen frame range');
  check(fingerprint(src)===original,'source changed while probing');
  const work=mkdtempSync(join(tmpdir(),'auteur-picture-'));
  try {
    const target=join(work,'conformed.mov');
    await encode(src,target,v,plan.fileIndices,plan.outputClock);
    check(fingerprint(src)===original,'source changed while decoding');
    fingerprint(target);
    const got=probeVideo(target,plan.outputClock.value,plan.fileIndices.length);
    check(got.width===v.width&&got.height===v.height&&got.codec==='png','delivered format differs from the planned lossless RGB draft');
    copyFileSync(target,resolve(root,output),constants.COPYFILE_EXCL);
    const ref={file:output,frames:plan.fileIndices.length,planKey:plan.clip.planKey};
    process.stdout.write(JSON.stringify({format:version,state:'conformed',segment:plan.clip.id,
      conformed:{[plan.clip.id]:ref},source:plan.clip.source,sourceFile:plan.file,sourceFrame0:plan.sourceFrame0,
      sourceIndices:plan.fileIndices,frameRate:plan.outputClock.a+'/'+plan.outputClock.b,output:got,
      audio:false,interpolated:false,mediaSyncVerified:null,editorImportVerified:null,gameVerified:null,limits:evidence},null,2)+'\n');
  } finally {rmSync(work,{recursive:true,force:true});}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {await main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
