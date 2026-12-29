#!/usr/bin/env node
// Synthetic coded picture/audio timing slate. Operates on bounded local media only.
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { install as makeSlate } from '../../mcp/lang/modules/av_slate.mjs';

const check=(ok,message)=>{if(!ok) throw new Error('A/V slate: '+message);};
const {avSlate}=makeSlate({GtaError:Error}).globals;
const codebook=avSlate.plan().marks.map(({id,toneHz})=>({id,toneHz}));
const width=128,height=64,size=width*height,rgbHigh=235,rgbLow=20;
const MOV=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const cap=48*1024*1024;
const prefix='auteur-av-slate-';

function exec(binary,args,m=2*1024*1024) {
  const x=spawnSync(binary,args,{maxBuffer:m,timeout:300000,windowsHide:true});
  check(!x.error&&x.status===0,binary+' failed: '+String(x.error??x.stderr??'').trim().slice(0,600));
  return x.stdout;
}
function probe(args,path) {
  const b=exec('ffprobe',['-v','error',...MOV,'-of','json',...args,path]);
  try{return JSON.parse(b);}
  catch{throw new Error('A/V slate: invalid local track probe');}
}
function safeFile(f) {
  const a=statSync(f);
  check(a.isFile()&&a.size>0&&a.size<=cap,'require a bounded local MOV or MP4');
}
const cellX=i=>8+14*i;
function slatePicture(x,id) {
  const bits=[(id>>2)&1,(id>>1)&1,id&1],cells=[1,0,...bits,...bits.map(x=>1-x)];
  for(let i=0;i<8;i++) for(let y=18;y<46;y++)
    x.fill(cells[i]?rgbHigh:rgbLow,y*width+cellX(i),y*width+cellX(i)+12);
}
function pcmWav(samples,rate) {
  const x=Buffer.alloc(44+samples.length);
  x.write('RIFF',0);x.writeUInt32LE(x.length-8,4);x.write('WAVEfmt ',8);
  x.writeUInt32LE(16,16);x.writeUInt16LE(1,20);x.writeUInt16LE(2,22);
  x.writeUInt32LE(rate,24);x.writeUInt32LE(rate*4,28);x.writeUInt16LE(4,32);x.writeUInt16LE(16,34);
  x.write('data',36);x.writeUInt32LE(samples.length,40);samples.copy(x,44);
  return x;
}
function makeMovie(input,out) {
  check(/\.mov$/i.test(out),'slate output must be a .mov');
  const q=avSlate.plan(input),fresh=mkdtempSync(join(tmpdir(),prefix));
  const result={...q,state:'encoded',fileType:'MOV with grayscale PNG picture and stereo PCM16'};
  try {
    const pictures=Buffer.alloc(q.frames*size,rgbLow);
    const n=Math.round(q.frames/q.fps*q.sampleRate),pcm=Buffer.alloc(n*4);
    for(const cue of q.marks) {
      for(let f=cue.frame;f<cue.frame+cue.pictureFrames;f++) slatePicture(pictures.subarray(f*size,(f+1)*size),cue.id);
      const from=Math.round(cue.soundMs/1000*q.sampleRate),span=Math.round(cue.toneMs/1000*q.sampleRate);
      check(from>=0&&from+span<n,'authored tone outside the slate span');
      for(let i=0;i<span;i++) {
        // One-millisecond end fade only; no ramp at the defined onset.
        const tail=Math.min(1,(span-1-i)/48);
        const v=Math.round(13000*tail*Math.cos(i*2*Math.PI*cue.toneHz/q.sampleRate));
        pcm.writeInt16LE(v,(from+i)*4);pcm.writeInt16LE(v,(from+i)*4+2);
      }
    }
    const picture=join(fresh,'picture.gray'),audio=join(fresh,'tones.wav'),encoded=join(fresh,'slate.mov');
    writeFileSync(picture,pictures,{flag:'wx'});
    writeFileSync(audio,pcmWav(pcm,q.sampleRate),{flag:'wx'});
    exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','gray','-video_size',width+'x'+height,
      '-framerate',q.frameRate,'-i',picture,'-i',audio,'-map','0:v:0','-map','1:a:0','-threads','1','-c:v','png',
      '-pix_fmt','gray','-c:a','pcm_s16le','-video_track_timescale',q.frameRate.split('/')[0],'-f','mov',encoded]);
    safeFile(encoded);
    copyFileSync(encoded,out,constants.COPYFILE_EXCL);
  } finally {rmSync(fresh,{recursive:true,force:true});}
  return result;
}
function inspectVideoBytes(raw,frames) {
  check(raw.length===size*frames.length,'decoded picture count does not match timestamps');
  const picture=[],unknown=[];
  function level(f,c) {
    const base=f*size;
    let s=0,n=0;
    for(let y=23;y<41;y++) for(let x=cellX(c)+3;x<cellX(c)+9;x++) {s+=raw[base+y*width+x];n++;}
    return s/n;
  }
  let previous=null,len=0,clearBefore=false;
  function flush() {if(previous&&len<2) unknown.push({track:'picture',reason:'unconfirmed_single-frame_code'});}
  for(const [i,t] of frames.entries()) {
    const lo=level(i,1),hi=level(i,0),d=hi-lo;
    if(d<80) {
      flush();previous=null;len=0;clearBefore=true;
      if(d< -35||Math.abs(d)>30) unknown.push({track:'picture',reason:'ambiguous_guard_contrast',atMs:t});
      continue;
    }
    const reading=c=>(level(i,c)-lo)/d;
    let id=0,ok=true;
    for(let j=0;j<3;j++) {
      const a=reading(2+j),b=reading(5+j);
      if(a>=.7&&b<=.3) id=id*2+1;
      else if(a<=.3&&b>=.7) id*=2;
      else ok=false;
    }
    if(!ok||!codebook.some(x=>x.id===id)) {
      flush();unknown.push({track:'picture',reason:'unrecognized_complementary_code',atMs:t});
      previous=null;len=0;clearBefore=false;continue;
    }
    if(previous!==id) {
      flush();
      if(!clearBefore||i===0) unknown.push({track:'picture',reason:'no_distinct_preceding_blank_frame',atMs:t,id});
      picture.push({id,atMs:t});previous=id;len=1;clearBefore=false;
    } else len++;
  }
  flush();
  if(previous) unknown.push({track:'picture',reason:'media_ends_on_marker_without_blank'});
  return {picture,unknown};
}
function inspectPcm(raw,rate,channels,firstMs) {
  check(raw.length%(channels*2)===0,'unaligned decoded PCM');
  const total=raw.length/(channels*2),bins=Math.ceil(total*1000/rate);
  const at=i=>Math.min(total,Math.floor(i*rate/1000)),val=(i,ch)=>raw.readInt16LE((i*channels+ch)*2)/32768;
  const active=Array.from({length:bins},(_,i)=>{
    let m=0;
    for(let k=at(i);k<at(i+1);k++) for(let c=0;c<channels;c++) m=Math.max(m,Math.abs(val(k,c)));
    return m>=.10;
  });
  const sound=[],unknown=[];
  for(let b=0;b<bins;) {
    if(!active[b]) {b++;continue;}
    const start=b;
    while(active[b]) b++;
    const length=b-start,lo=at(start),hi=at(b),t=firstMs+lo*1000/rate;
    if(length<35||length>110||start<1||b>=bins) {
      unknown.push({track:'sound',reason:'unbounded_or_wrong_tone_run',atMs:t});continue;
    }
    const energy=Array.from({length:channels},(_,ch)=>{
      let sum=0;for(let i=lo;i<hi;i++) sum+=val(i,ch)**2;return sum;
    });
    const ch=energy[1]>energy[0]?1:0;
    const scores=codebook.map(x=>{
      let re=0,im=0;
      const w=2*Math.PI*x.toneHz/rate;
      for(let i=lo;i<hi;i++) {const y=val(i,ch),phi=(i-lo)*w;re+=y*Math.cos(phi);im+=y*Math.sin(phi);}
      return {...x,score:(re**2+im**2)/((hi-lo)*energy[ch])};
    }).sort((a,b)=>b.score-a.score);
    if(scores[0].score<.20||scores[0].score<5*scores[1].score) {
      unknown.push({track:'sound',reason:'ambiguous_tone_identity',atMs:t});continue;
    }
    sound.push({id:scores[0].id,fromMs:firstMs+at(start-1)*1000/rate,toMs:firstMs+at(start+1)*1000/rate});
  }
  return {sound,unknown};
}
function atMs(x) {
  const y=Number(x.best_effort_timestamp_time);
  check(Number.isFinite(y)&&y>=-10&&y<=20,'invalid decoded presentation time');
  return y*1000;
}
function auditMovie(file,toleranceMs) {
  check(/\.(mov|mp4|m4v)$/i.test(file),'choose a local MOV or MP4 slate');
  const path=realpathSync(file);
  safeFile(path);
  const {streams}=probe(['-show_streams'],path);
  const vs=streams?.filter(x=>x.codec_type==='video'),as=streams?.filter(x=>x.codec_type==='audio');
  check(vs?.length===1&&as?.length===1&&vs[0].disposition?.attached_pic!==1,'require exactly one moving picture and one audio stream');
  const [v]=vs,[a]=as,rate=Number(a.sample_rate),channels=a.channels;
  check(v.width>=128&&v.height>=64&&v.width<=1920&&v.height<=1080&&Math.abs(v.width/v.height-2)<.08&&
    [1,2].includes(channels)&&[24000,32000,44100,48000].includes(rate),'require 2:1 slate pictures and supported mono/stereo sample rate');
  check(!v.side_data_list?.some(x=>x.side_data_type==='Display Matrix')&&(!v.tags?.rotate||v.tags.rotate==='0'),'rotated slate is not supported');
  const fh=kind=>probe(['-select_streams',kind,'-show_frames','-show_entries',
    'frame=best_effort_timestamp_time,nb_samples,width,height'],path).frames??[];
  const vFrames=fh('v'),vf=vFrames.map(atMs);
  check(vf.length>=8&&vf.length<=360&&vf.at(-1)-vf[0]<=8000&&vFrames.every(x=>x.width===v.width&&x.height===v.height)&&
    vf.every((t,i)=>!i||t>vf[i-1]),'bounded picture track requires one strictly ordered presentation clock and constant size');
  const af=fh('a');
  check(af.length>0&&af.length<=2000,'require a bounded audio track');
  let n=0;
  const firstMs=atMs(af[0]);
  for(const frame of af) {
    check(Number.isInteger(frame.nb_samples)&&frame.nb_samples>0&&
      Math.abs((atMs(frame)-firstMs)/1000*rate-n)<=.10,'audio frame timestamps are discontinuous');
    n+=frame.nb_samples;
  }
  check(n<=8*rate,'audio duration exceeds the slate budget');
  const pic=exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-threads','1',...MOV,'-noautorotate','-i',path,
    '-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf','scale=128:64:flags=area','-pix_fmt','gray',
    '-fps_mode','passthrough','-threads','1','-f','rawvideo','pipe:1'],360*size+1024);
  const pcm=exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-threads','1',...MOV,'-i',path,
    '-map','0:a:0','-vn','-sn','-dn','-c:a','pcm_s16le','-f','s16le','pipe:1'],8*rate*channels*2+1024);
  check(pcm?.length===2*n*channels,'decoded PCM count differs from timestamped blocks');
  const p=inspectVideoBytes(pic,vf),s=inspectPcm(pcm,rate,channels,firstMs);
  const result=avSlate.audit({picture:p.picture,sound:s.sound,toleranceMs});
  const unknown=[...p.unknown,...s.unknown];
  return {...result,...unknown.length&&{state:'inconclusive',reason:'ambiguous extra picture or sound code'},picture:p.picture,sound:s.sound,
    unknownCount:unknown.length,unknown:unknown.slice(0,24),encodedFrameCount:vf.length,encodedPcmFrames:n,sampleRate:rate,channels};
}

function main(args) {
  if(args[0]==='--make') {
    check(args.length===5&&args[1]==='--spec'&&args[3]==='--out',
      'usage: node tools/post/av-slate.mjs --make --spec slate.json --out slate.mov');
    const f=statSync(args[2]);
    check(f.isFile()&&f.size>0&&f.size<=4096,'require a bounded synthetic slate specification');
    return makeMovie(JSON.parse(readFileSync(args[2],'utf8')),resolve(args[4]));
  }
  check(args[0]==='--audit'&&(args.length===2||args.length===4&&args[2]==='--tolerance-ms'),
    'usage: node tools/post/av-slate.mjs --audit slate.mov [--tolerance-ms N]');
  const result=auditMovie(args[1],args.length===4?Number(args[3]):2);
  if(result.state!=='within') process.exitCode=2;
  return result;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {process.stdout.write(JSON.stringify(main(process.argv.slice(2)),null,2)+'\n');}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
