#!/usr/bin/env node
// Audit a bounded local capture. Neither tool nor report accesses the game or hardware.
import { closeSync,openSync,readFileSync,readSync,realpathSync,statSync,writeFileSync } from 'node:fs';
import { extname,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/clip_cadence.mjs';

const grid=32,sample=grid*grid,maxFrames=1500;
const check=(ok,msg)=>{if(!ok)throw new Error('audit cadence: '+msg);};
const fields=(x,k,where)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(a=>k.includes(a)),'invalid '+where+' fields');
const i=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
function clock(v) {
  check(typeof v==='string'&&/^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(v),'missing stream time base');
  const [num,den]=v.split('/').map(Number);return {num,den};
}
function command(cmd,args,maxBuffer) {
  const x=spawnSync(cmd,args,{timeout:300000,maxBuffer,windowsHide:true});
  if(x.error?.code==='ENOENT')throw new Error('audit cadence: requires local '+cmd+' on PATH');
  check(x.status===0&&!x.error,cmd+' did not complete successfully'+(x.error?' ('+x.error.code+')':''));
  return x;
}
function sumFile(path) {
  const fd=openSync(path,'r'),h=createHash('sha256'),buf=Buffer.alloc(1024*1024);
  try {let n;while((n=readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));}
  finally {closeSync(fd);}
  return h.digest('hex');
}
function shape(v,width,height,label) {
  check(Array.isArray(v)&&v.length===4,'need [x,y,width,height] for '+label);
  const [x,y,w,h]=v;
  check(i(x,0,width-1)&&i(y,0,height-1)&&i(w,grid,width-x)&&i(h,grid,height-y),'invalid '+label+' bounds');
  return [x,y,w,h];
}
const overlaps=(a,b)=>a[0]<b[0]+b[2]&&b[0]<a[0]+a[2]&&a[1]<b[1]+b[3]&&b[1]<a[1]+a[3];
function chain(a) {
  const [x,y,w,h]=a;
  // Convert to luma before cropping (no chroma alignment ambiguity); no
  // deinterlacing, decimation, interpolation or cadence/filter duplication.
  return 'crop='+[w,h,x,y].join(':')+':exact=1,scale='+grid+':'+grid+':flags=area,format=gray';
}
const probeFields='stream=index,width,height,time_base,duration,codec_name,pix_fmt:stream_disposition=attached_pic:'+
  'stream_side_data=rotation:stream_tags=rotate:frame=pts,best_effort_timestamp,width,height,interlaced_frame,repeat_pict,pix_fmt';

export function auditClipCadence(file,spec) {
  fields(spec,['format','nominalFps','thresholds','windows','motionRoi','controlRoi'],'file audit');
  const {motionRoi,controlRoi,...raw}=spec;
  const path=realpathSync(file),st=statSync(path,{bigint:true});
  const name=extname(path).toLowerCase(),container=name==='.mkv'||name==='.webm'?'matroska':
    name==='.mp4'||name==='.mov'?'mov':null;
  check(container&&st.isFile()&&st.size>0n&&st.size<=512n*1024n*1024n,'need a bounded local MOV, MP4, MKV or WebM file');
  const input=['-protocol_whitelist','file,pipe','-f',container,'-threads','1'];
  const probe=command('ffprobe',['-v','error',...input,'-select_streams','v:0','-show_streams','-show_frames','-show_entries',probeFields,'-of','json',path],3*1024*1024);
  const {streams,frames}=JSON.parse(probe.stdout.toString('utf8'));
  check(Array.isArray(streams)&&streams.length===1&&Array.isArray(frames)&&i(frames.length,3,maxFrames),'need one selected video trace of 3..1500 frames');
  const s=streams[0],{width:w,height:h}=s;
  check(i(w,grid,4096)&&i(h,grid,4096)&&w*h<=8847360&&s.disposition?.attached_pic!==1,'unsupported dimensions or attached cover art');
  check(!s.tags?.rotate&&!(s.side_data_list??[]).some(x=>x.rotation!==undefined&&x.rotation!==0),'rotation metadata needs a flattened input');
  if(s.duration!==undefined&&Number.isFinite(+s.duration))check(+s.duration<=30.1,'select a clip no longer than 30 seconds');
  const tb=clock(s.time_base);
  check(frames.every(x=>Number.isSafeInteger(x.pts)&&x.pts===x.best_effort_timestamp&&x.width===w&&x.height===h&&
    x.pix_fmt===s.pix_fmt&&x.interlaced_frame===0&&x.repeat_pict===0),'need exact source PTS, unchanged frame format and progressive frames without pulldown');
  const a=shape(motionRoi??[0,0,w,h],w,h,'motion ROI'),c=controlRoi?shape(controlRoi,w,h,'control ROI'):null;
  check(!c||!overlaps(a,c),'control ROI must be disjoint from the motion ROI');
  const filter=c?'[0:v:0]format=gray,split=2[a][b];[a]'+chain(a)+'[motion];[b]'+chain(c)+'[control];'+
    '[motion][control]hstack=inputs=2,showinfo[out]':'[0:v:0]format=gray,'+chain(a)+',showinfo[out]';
  const ff=command('ffmpeg',['-hide_banner','-nostdin','-v','info','-xerror','-copyts',
    ...input,'-noautorotate','-i',path,'-filter_complex_threads','1','-filter_complex',filter,'-map','[out]',
    '-an','-sn','-dn','-c:v','rawvideo','-threads','1','-pix_fmt','gray','-fps_mode','passthrough',
    '-frames:v',String(maxFrames+1),'-f','rawvideo','pipe:1'],8*1024*1024);
  const logs=ff.stderr.toString('utf8'),clockMatches=[...logs.matchAll(/showinfo[^\n]*config in time_base:\s*(\d+\/\d+)/g)];
  check(clockMatches.length===1,'analysis filter did not report one stable clock');
  const df=clock(clockMatches[0][1]),trace=[...logs.matchAll(/showinfo[^\n]*?\bn:\s*(\d+)\s+pts:\s*(-?\d+)/g)];
  check(trace.length===frames.length&&ff.stdout.length===frames.length*sample*(c?2:1),
    'one-to-one decoded display-frame and PTS proof did not match');
  const S=BigInt(tb.num)*BigInt(df.den),F=BigInt(df.num)*BigInt(tb.den);
  const rows=frames.map((t,idx)=>{
    const seq=trace[idx],p=Number(seq[2]);
    check(+seq[1]===idx&&Number.isSafeInteger(p)&&BigInt(t.pts)*S===BigInt(p)*F,'decode-stream PTS drift or misalignment');
    const k=idx*sample*(c?2:1);
    if(!c)return {pts:t.pts,luma:ff.stdout.subarray(k,k+sample)};
    const luma=Buffer.alloc(sample),control=Buffer.alloc(sample),stride=2*grid;
    for(let y=0;y<grid;y++){
      const lo=k+y*stride,hi=lo+grid;
      ff.stdout.copy(luma,y*grid,lo,hi);ff.stdout.copy(control,y*grid,hi,lo+stride);
    }
    return {pts:t.pts,luma,control};
  });
  const sha256=sumFile(path),end=statSync(path,{bigint:true});
  check(['dev','ino','size','mtimeNs','ctimeNs'].every(k=>st[k]===end[k]),'source changed while checking; use an immutable capture');
  const m=install({GtaError:Error}).auditDecoded({...raw,timeBase:tb},rows);
  return {...m,decoder:'FFmpeg gray/area plus exact FFprobe frame/PTS match',codec:s.codec_name,sourcePixelFormat:s.pix_fmt,
    sourceSize:[w,h],gridSize:[grid,grid],motionRoi:a,controlRoi:c,sha256Source:sha256};
}
function main(args) {
  check(args.length===6&&args[0]==='--in'&&args[2]==='--spec'&&args[4]==='--out',
    'usage: node tools/post/audit-clip-cadence.mjs --in sample.mkv --spec audit.json --out receipt.json');
  const f=statSync(args[3]),out=resolve(args[5]);
  check(f.isFile()&&f.size>0&&f.size<=256*1024&&out.toLowerCase().endsWith('.json'),'need bounded JSON spec and a JSON receipt path');
  const x=auditClipCadence(args[1],JSON.parse(readFileSync(args[3],'utf8'))),json=JSON.stringify(x,null,2)+'\n';
  writeFileSync(out,json,{flag:'wx'});
  process.stdout.write(json);
  if(x.state!=='within-bounds')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
