#!/usr/bin/env node
// Read bounded local MOV tmcd metadata and exact decoded presentation timing.
import { closeSync,openSync,readFileSync,readSync,realpathSync,statSync,writeFileSync } from 'node:fs';
import { dirname,isAbsolute,relative,resolve,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { clipPath,install } from '../../mcp/lang/modules/timecode_ingest.mjs';

const check=(ok,msg)=>{if(!ok)throw new Error('timecode ingest: '+msg);};
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const fields=(x,k,where)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(a=>k.includes(a)),'invalid '+where+' fields');
const exact=x=>BigInt(x);
const sha=b=>createHash('sha256').update(b).digest('hex');
function clock(s) {
  check(typeof s==='string'&&/^[1-9]\d{0,8}\/[1-9]\d{0,8}$/.test(s),'missing exact rational stream clock');
  return s.split('/').map(BigInt);
}
function decode(cmd) {
  const x=spawnSync('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','mov','-threads','1',...cmd],
    {encoding:'utf8',timeout:300000,maxBuffer:3*1024*1024,windowsHide:true});
  if(x.error?.code==='ENOENT')throw new Error('timecode ingest: requires local ffprobe on PATH');
  check(x.status===0&&!x.error,'ffprobe did not complete successfully'+(x.error?' ('+x.error.code+')':''));
  return JSON.parse(x.stdout);
}
function sumFile(path) {
  const h=createHash('sha256'),b=Buffer.alloc(1024*1024),fd=openSync(path,'r');
  try{let n;while((n=readSync(fd,b,0,b.length,null))>0)h.update(b.subarray(0,n));}
  finally{closeSync(fd);}
  return h.digest('hex');
}
function readMedia(filename,clockSpec) {
  const before=statSync(filename,{bigint:true});
  check(before.isFile()&&before.size>0n&&before.size<=256n*1024n*1024n,'bounded regular MOV required');
  const {streams,format}=decode(['-show_streams','-show_format','-count_packets','-of','json',filename]);
  check(Array.isArray(streams)&&format?.format_name?.split(',').includes('mov'),'not a readable MOV container');
  const video=streams.filter(s=>s.codec_type==='video'),tmcd=streams.filter(s=>s.codec_type==='data'&&s.codec_tag_string==='tmcd');
  check(video.length===1&&tmcd.length===1,'need exactly one video track and one actual MOV tmcd track');
  const [v]=video,[t]=tmcd;
  check(!v.disposition?.attached_pic&&!(v.side_data_list??[]).some(a=>a.rotation!==undefined&&a.rotation!==0),
    'cover art and rotated source streams must not be used as timecoded picture evidence');
  const label=t.tags?.timecode,streamLabel=v.tags?.timecode,tag=format.tags?.timecode;
  check(typeof label==='string'&&label===streamLabel&&(tag===undefined||tag===label),'video/tmcd/container timecode labels disagree or are absent');
  check(t.nb_read_packets==='1'&&t.nb_frames==='1','need a single continuous timecode packet, not stitched or missing timecode');
  check(int(v.width,8,4096)&&int(v.height,8,4096)&&v.width*v.height<=8847360&&
    Number.isSafeInteger(v.start_pts)&&Number.isSafeInteger(t.start_pts)&&Number.isSafeInteger(v.duration_ts)&&Number.isSafeInteger(t.duration_ts),
    'missing exact start/duration or unsupported frame dimensions');
  const [rN,rD]=[exact(clockSpec.num),exact(clockSpec.den)],eq=(value)=>{
    const [n,d]=clock(value);return n*rD===rN*d;
  };
  check(eq(v.r_frame_rate)&&eq(v.avg_frame_rate)&&eq(t.avg_frame_rate),'video and timecode rates disagree with the exact clock');
  const [vN,vD]=clock(v.time_base),[tN,tD]=clock(t.time_base);
  check(exact(v.start_pts)*vN*tD===exact(t.start_pts)*tN*vD,'timecode starts somewhere other than the first video presentation');
  check(exact(t.duration_ts)*tN*vD>=exact(v.duration_ts)*vN*tD,'timecode packet does not cover the picture');
  const n=Number(v.nb_frames);
  check(int(n,2,1800),'need 2..1800 declared video frames in each local clip');
  const {frames}=decode(['-select_streams','v:0','-show_frames','-show_entries',
    'frame=pts,best_effort_timestamp,width,height,interlaced_frame,repeat_pict,pix_fmt','-of','json',filename]);
  check(Array.isArray(frames)&&frames.length===n,'decoded count differs from the declared picture span');
  const den=vN*rN,num=vD*rD;
  check(frames.every((f,k)=>Number.isSafeInteger(f.pts)&&f.pts===f.best_effort_timestamp&&f.interlaced_frame===0&&f.repeat_pict===0&&
    f.width===v.width&&f.height===v.height&&f.pix_fmt===v.pix_fmt&&(exact(f.pts)-exact(v.start_pts))*den===exact(k)*num)&&exact(v.duration_ts)*den===num*exact(n),
    'picture PTS not contiguous on the exact rate, or variable format/interlaced/extra duration encountered');
  const sha256=sumFile(filename),after=statSync(filename,{bigint:true});
  check(['dev','ino','size','mtimeNs','ctimeNs'].every(k=>before[k]===after[k]),'media changed while reading; use an immutable MOV');
  return {code:label,frames:n,sha256,engineVerified:null,resolution:[v.width,v.height],
    timeBase:v.time_base,startPts:v.start_pts,durationTicks:v.duration_ts,timing:'one-tmcd-packet-and-exact-decoded-progressive-frame-PTS'};
}
export function ingestTimecode(input,resolveLocal) {
  fields(input,['format','title','clock','origin','frames','minSharedFrames','clips'],'ingest spec');
  const {clips,...q}=input;
  check(q.format==='auteur.timecode-ingest/1'&&typeof resolveLocal==='function'&&Array.isArray(clips)&&int(clips.length,2,8),
    'need timecode-ingest/1 and 2..8 explicit local MOV angles');
  const local=install({GtaError:Error}),{timecodeIngest:tc}=local.globals,clock=tc.frame(q.clock,[q.origin]).clock;
  const seen=new Set(),probed=[];
  for(const x of clips){
    fields(x,['id','file','day','expectedCode'],'clip');
    check(id(x.id)&&clipPath(x.file)&&int(x.day,0,1000),'need unique angle ID, local MOV name and explicit day');
    const path=resolveLocal(x.file);
    check(typeof path==='string'&&!seen.has(path),'different angles must resolve to distinct files');seen.add(path);
    const actual=readMedia(path,clock);
    if(x.expectedCode!==undefined)check(actual.code===x.expectedCode,'metadata start code differs from expected clip label');
    tc.frame(q.clock,[{code:actual.code,day:x.day}]);
    probed.push({id:x.id,file:x.file,day:x.day,...actual});
  }
  const plan=tc.plan({...q,clips:probed.map(({id,file,day,code,frames})=>({id,file,start:{code,day},frames}))});
  const base={...plan,source:'local-ffprobe-tmcd-and-exact-frame-PTS',probed,
    limits:'Observed local metadata and contiguous picture PTS, plus a user-declared day epoch. Neither same-shot timing, real clock calibration, jam sync, audio alignment, editor behavior nor live game use is verified.'};
  if(plan.state!=='planned')return {data:null,report:base};
  const data=Buffer.from(JSON.stringify(local.otio(plan),null,2)+'\n');
  return {data,report:{...base,state:'exported',sha256:sha(data),bytes:data.length}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/ingest-timecode.mjs --spec angles.json --out matched.otio');
  const f=realpathSync(args[1]),out=resolve(args[3]),root=dirname(f),q=statSync(f);
  check(q.isFile()&&q.size>0&&q.size<=256*1024&&out.toLowerCase().endsWith('.otio')&&dirname(out)===root,
    'need bounded JSON and .otio beside the spec to preserve relative media links');
  const r=ingestTimecode(JSON.parse(readFileSync(f,'utf8')),name=>{
    const f=realpathSync(resolve(root,name)),rel=relative(root,f);
    check(rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel),'MOV must be located within the spec directory');return f;
  });
  if(r.data)writeFileSync(out,r.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
