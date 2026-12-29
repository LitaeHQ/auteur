#!/usr/bin/env node
// Recompute a witnessed J/L edit and deliver one native MOV plus separate linked picture/audio handles.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createSplitEdit} from '../../mcp/lang/modules/split_edit.mjs';
import {encodeNativeRgbMov} from '../lib/native-rgb-mov.mjs';
import {probeVideo} from '../post/conform-edit-picture.mjs';
import {decodeStereoPCM16} from '../post/mux-proxy-preview.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex'),pack=x=>JSON.stringify(x,null,2)+'\n';
const usage='Usage: node tools/export/export-split-edit.mjs --spec inputs.json --out NEW_DIR [--frame EDIT_FRAME]';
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
  const root=dirname(path),q=JSON.parse(read(path,5*1024*1024).toString('utf8')),encodedAudio={};
  let budget=5*1024*1024;
  function local(value,suffix){
    if(typeof value!=='string'||value.length>180||!value.toLowerCase().endsWith(suffix)||isAbsolute(value)||
      value.includes('\\')||value.includes(':')||value.split('/').some(z=>!z||z==='..'||z==='.'))
      throw Error('need an explicit regular '+suffix+' inside the spec directory');
    const p=realpathSync(resolve(root,value)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('source resolves outside the specification directory');
    const b=read(p,budget);budget-=b.length;
    return b;
  }
  for(const s of ['out','in']){
    const a=q[s];
    if(!Array.isArray(a?.frames)||a.frames.length>36||!a.sound)throw Error('need bounded native picture and audio for '+s);
    a.frames=a.frames.map(x=>{
      if(!Object.hasOwn(x,'pngFile'))return x;
      const {pngFile,...f}=x;
      if(Object.hasOwn(f,'png')||Object.hasOwn(f,'rgb8'))throw Error('choose exactly one input representation for each original picture');
      return {...f,png:local(pngFile,'.png').toString('base64')};
    });
    if(Object.hasOwn(a.sound,'wavFile')){
      const {wavFile,...v}=a.sound;
      if(Object.hasOwn(v,'pcm16le'))throw Error('choose exactly one audio representation per source');
      const raw=local(wavFile,'.wav'),decoded=decodeStereoPCM16(raw);
      if(decoded.rate!==48000||v.sampleRate!==48000)throw Error('actual and declared WAV must both be classic 48 kHz stereo PCM');
      encodedAudio[s]=sum(raw);
      a.sound={...v,pcm16le:decoded.pcm.toString('base64')};
    }
  }
  return {q,encodedAudio};
}
const call=(app,args,maxBuffer=2**20)=>spawnSync(app,args,{maxBuffer,timeout:300000,windowsHide:true});
function nativeMux(picture,wav,pictureBytes,pcm,h){
  const temp=mkdtempSync(join(tmpdir(),'auteur-native-split-'));
  try{
    const v=join(temp,'picture.mov'),a=join(temp,'sound.wav'),out=join(temp,'preview.mov'),{num,den}=h.clock;
    writeFileSync(v,picture);writeFileSync(a,wav);
    const enc=call('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe',
      '-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',v,'-f','wav','-i',a,
      '-map','0:v:0','-map','1:a:0','-map_metadata','-1','-c','copy','-video_track_timescale',String(num),
      '-movie_timescale','48000','-f','mov',out]);
    if(enc.error||enc.status!==0)throw Error('cannot deliver input samples without conversion: '+String(enc.error??enc.stderr).slice(0,320));
    const P=probeVideo(out,num/den,h.picture.length,true,64);
    if(P.firstTimestamp!=='0'||P.codec!=='png'||P.pixelFormat!=='rgb24'||P.width!==h.size[0]||P.height!==h.size[1]||
      BigInt(P.frameRate[0])*BigInt(den)!==BigInt(P.frameRate[1])*BigInt(num))
      throw Error('review picture does not preserve the checked native sample clock');
    const ff=call('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,sample_rate,channels,time_base,start_pts,duration_ts','-of','json',out]);
    if(ff.error||ff.status!==0)throw Error('cannot independently read review native audio clock');
    const streams=JSON.parse(ff.stdout).streams??[],audio=streams.find(v=>v.codec_type==='audio');
    if(streams.length!==2||audio?.codec_name!=='pcm_s16le'||audio?.channels!==2||audio?.sample_rate!=='48000'||
      audio?.time_base!=='1/48000'||audio?.start_pts!==0||audio?.duration_ts!==pcm.length/4)
      throw Error('review audio did not preserve the exact stereo PCM clock and duration');
    const source=['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0',
      '-use_absolute_path','0','-noautorotate','-i',out];
    const visible=call('ffmpeg',[...source,'-map','0:v:0','-an','-fps_mode','passthrough','-pix_fmt','rgb24','-threads','1',
      '-f','rawvideo','pipe:1'],pictureBytes.length+8192),
      audible=call('ffmpeg',[...source,'-map','0:a:0','-vn','-c:a','pcm_s16le','-f','s16le','pipe:1'],pcm.length+8192);
    if(visible.error||visible.status!==0||!visible.stdout.equals(pictureBytes)||audible.error||audible.status!==0||!audible.stdout.equals(pcm))
      throw Error('independent review decode differs from witnessed source pixels or native PCM');
    return {mov:read(out,32*1024*1024),format:{picture:P,audio,pictureDecodeSha256:sum(visible.stdout),pcmDecodeSha256:sum(audible.stdout),
      retimed:false,resampled:false}};
  }finally{rmSync(temp,{force:true,recursive:true});}
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const {q,encodedAudio}=parse(realpathSync(args[1])),s={images:[]},tool=createSplitEdit({GtaError:Error,s}),
    p=tool.api.plan(q),h=p.state==='checked'?tool.api.handoff(p):null;
  const want=args.length===6?Number(args[5]):p.clock?.pictureCut,
    inspector=p.clock?tool.api.inspect(p,{frame:want}):null,files={},media={};
  let review=null;
  if(inspector?.images?.image){
    const x=Buffer.from(s.images[inspector.images.image-1].data,'base64');
    if(sum(x)!==inspector.images.sha256)throw Error('source picture diagnostic receipt mismatch');
    files['source-review.png']=x;
  }
  if(h){
    const all=tool.payload(p);
    for(const [side,label] of [['out','outgoing'],['in','incoming']]){
      const a=all.sources[side],file=label+'-picture.mov',snd=label+'-sound.wav',video=encodeNativeRgbMov(a.picture,h);
      files[file]=video.file;media[file]=video.format;
      files[snd]=encodeStereoPCM16(a.pcm,48000);
    }
    const video=encodeNativeRgbMov(all.picture,h),wave=encodeStereoPCM16(all.pcm,48000),
      {mov,format}=nativeMux(video.file,wave,Buffer.concat(all.picture),all.pcm,h);
    files['split-review.mov']=mov;files['split-stereo.wav']=wave;review=format;
    files['split-timeline.otio']=pack(all.otio);files['native-split-map.json']=pack(h);
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:h?'delivered':'blocked',plan:p,diagnostic:inspector,review,independentSourceWavSha256:encodedAudio,media,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,editKey:p.editKey??null,selected:p.selected??null,reason:p.reason??null,files:[...Object.keys(files),'report.json']}).trim());
  return h?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=main();}
  catch(e){console.error('split edit: '+e.message);process.exitCode=2;}
}
