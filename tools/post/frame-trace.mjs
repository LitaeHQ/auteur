#!/usr/bin/env node
// Visible standard QR derivative: an address can be read from a still without attesting its picture.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync,openSync,readSync,writeSync,closeSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeTrace,traceRailWidth } from '../../mcp/lang/modules/frame_trace.mjs';
import { videoShape,sourceCheck } from './reopen-review-bag.mjs';
import { movColor } from './review-press.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Frame Trace: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'],
  inputLimit=86*1024*1024,outputLimit=124*1024*1024,
  qrABI=fileURLToPath(new URL('./frame-trace-qr.py',import.meta.url)),
  tags={srgb:'iec61966-2-1',rec709:'bt709'};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16}$/.test(x);
const label=x=>typeof x==='string'&&/^\d\d:\d\d:\d\d[:;]\d\d$/.test(x);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const b64=h=>Buffer.from(h,'hex').toString('base64url');
function cmd(c,args,label,budget=2<<20){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:budget,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bytes(p,max,which){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,which+' is missing, empty, or too large');return readFileSync(p);
}
function mustBeNative(p,cfg,rendered){
  const j=JSON.parse(cmd('ffprobe',['-v','error',...mov,'-show_streams','-show_chapters','-of','json',p],
    'silent picture track inventory').toString('utf8'));
  gate(j.streams?.length===1&&j.streams[0]?.codec_type==='video'&&j.chapters?.length===0,
    'traced-media-is-not-one-silent-native-picture-stream',{role:rendered?'delivered':'source',tracks:j.streams?.map(x=>x.codec_type)});
  const q=videoShape(p,cfg.clock.rate,cfg.clock.frames,rendered?cfg.deliverableRaster:cfg.nativePicture,rendered?'delivered trace picture':'source native picture');
  gate(q.codec==='png'&&q.pixelFormat==='rgb24'&&(!rendered||q.transfer===tags[cfg.transfer]&&q.primaries==='bt709'),
    'traced-media-native-rgb-or-transfer-disagrees',{role:rendered?'delivered':'source',codec:q.codec,pix:q.pixelFormat});
  sourceCheck(q,'full-rgb',cfg.transfer);
}
function readFrame(fd,b,pos){
  for(let n=0;n<b.length;){
    const c=readSync(fd,b,n,b.length-n,pos+n);need(c>0,'short native trace frame');n+=c;
  }
}
function writeFrame(fd,b){
  for(let n=0;n<b.length;){
    const c=writeSync(fd,b,n,b.length-n,null);need(c>0,'short trace RGB write');n+=c;
  }
}
function rawDecode(path,raw,cfg,rendered){
  mustBeNative(path,cfg,rendered);
  const [w,h]=rendered?cfg.deliverableRaster:cfg.nativePicture;
  cmd('ffmpeg',[...headers,...mov,'-noautorotate','-i',path,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',raw],rendered?'independent traced RGB decode':'native source RGB decode');
  gate(statSync(raw).size===w*h*3*cfg.clock.frames,'decoded-native-frame-count-or-raster-differs',{role:rendered?'delivered':'source'});
}
function token(trace,r){
  return 'AFT1|'+trace+'|'+String(r.frame).padStart(3,'0')+'|'+r.timecode+'|'+b64(r.rgbSHA256);
}
function traceKeyFor(d){
  const c=d.clock;
  const namespace={kind:'AFT1',reviewTag:d.reviewTag,clock:{rate:c.rate,dropFrame:c.dropFrame,origin:c.origin,last:c.last,frames:c.frames},
    nativePicture:d.nativePicture,deliverableRaster:d.deliverableRaster,transfer:d.transfer,sourceSHA256:d.sourceSHA256};
  return b64(sha(json(namespace)).slice(0,24));
}
function ledger(cfg,source){
  const [w,h]=cfg.nativePicture,row=w*h*3, data=Buffer.alloc(row),frames=[],f=openSync(source,'r');
  const scope={reviewTag:cfg.reviewTag,nativePicture:cfg.nativePicture,deliverableRaster:cfg.deliverableRaster,clock:cfg.clock,
    transfer:cfg.transfer,sourceSHA256:cfg.source.sha256};
  try{
    for(let i=0;i<cfg.clock.frames;i++){
      readFrame(f,data,i*row);frames.push({frame:i,timecode:cfg.codes[i],rgbSHA256:sha(data)});
    }
  }finally{closeSync(f);}
  return {format:'auteur.frame-trace-registry/1',traceKey:traceKeyFor(scope),...scope,frames};
}
function writeRails(Q,path,h){
  const f=path('qr-input.json'),r=path('expected-rail.gray');
  writeFileSync(f,json(Q.frames.map(x=>({token:token(Q.traceKey,x),reviewTag:Q.reviewTag,timecode:x.timecode,frame:x.frame}))),
    {flag:'wx',mode:0o600});
  cmd('python',[qrABI,'write',f,String(traceRailWidth),String(h),r],'local visible QR rail render');
  need(statSync(r).size===traceRailWidth*h*Q.clock.frames,'generated rail size mismatch');
  return r;
}
function combine(cfg,picture,rail,full){
  const [w,h]=cfg.nativePicture,[W]=cfg.deliverableRaster,q=traceRailWidth*h,
    input=Buffer.alloc(w*h*3),gray=Buffer.alloc(q),result=Buffer.alloc(W*h*3),
    files=[openSync(picture,'r'),openSync(rail,'r'),openSync(full,'wx',0o600)];
  try{
    for(let f=0;f<cfg.clock.frames;f++){
      readFrame(files[0],input,f*input.length);readFrame(files[1],gray,f*gray.length);
      for(let y=0;y<h;y++){
        input.copy(result,y*W*3,y*w*3,(y+1)*w*3);
        for(let x=0;x<traceRailWidth;x++){
          const i=3*(W*y+w+x),v=gray[y*traceRailWidth+x];
          result[i]=v;result[i+1]=v;result[i+2]=v;
        }
      }
      writeFrame(files[2],result);
    }
  }finally{for(const f of files)closeSync(f);}
}
function mux(cfg,raw,p){
  const [w,h]=cfg.deliverableRaster,[n]=cfg.clock.rate.split('/');
  cmd('ffmpeg',[...headers,'-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',cfg.clock.rate,
    '-i',raw,'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-fps_mode','passthrough',
    '-fflags','+bitexact','-flags:v','+bitexact','-vf','setparams=range=pc:color_primaries=bt709:colorspace=gbr:color_trc='+tags[cfg.transfer],'-c:v','png','-pix_fmt','rgb24','-threads:v','1','-color_range','pc',
    '-color_primaries','bt709','-colorspace','rgb','-color_trc',tags[cfg.transfer],'-movflags','+write_colr',
    '-video_track_timescale',n,'-movie_timescale',n,'-fs',String(outputLimit),'-f','mov',p],'native opaque traced dailies MOV');
  return movColor(p,cfg.transfer);
}
function auditPicture(cfg,table,received,expectedRail,readRail){
  const [w,h]=cfg.nativePicture,[W]=cfg.deliverableRaster,D=traceRailWidth,
    A=Buffer.alloc(w*h*3),R=Buffer.alloc(W*h*3),rail=Buffer.alloc(D*h),expected=Buffer.alloc(D*h),mismatches=[],frames=[];
  const files=[openSync(received,'r'),openSync(expectedRail,'r'),openSync(readRail,'wx',0o600)];
  try{
    for(const f of table.frames){
      readFrame(files[0],R,f.frame*R.length);readFrame(files[1],expected,f.frame*expected.length);
      for(let y=0;y<h;y++){
        R.copy(A,y*w*3,y*W*3,(y*W+w)*3);
        for(let x=0;x<D;x++){
          const i=3*(y*W+w+x),r=R[i],g=R[i+1],b=R[i+2];
          if(r!==g||r!==b)throw new Rejection('received-rail-is-not-opaque-neutral-rgb',{frame:f.frame,x,y});
          rail[y*D+x]=r;
        }
      }
      gate(sha(A)===f.rgbSHA256,'labeled-frame-contains-different-original-picture-pixels',
        {frame:f.frame,timecode:f.timecode,expected:f.rgbSHA256,actual:sha(A)});
      if(!rail.equals(expected))mismatches.push(f.frame);
      writeFrame(files[2],rail);frames.push(sha(R));
    }
  }finally{for(const f of files)closeSync(f);}
  const r=JSON.parse(cmd('python',[qrABI,'read-sequence',readRail,String(D),String(h),String(table.frames.length)],
    'independent QR re-read of actual MOV rail').toString('utf8'));
  gate(Array.isArray(r)&&r.length===frames.length,'independent-rail-scan-count-disagrees',{});
  for(const [i,p] of r.entries()){
    gate(Array.isArray(p)&&p.length===1&&p[0]===token(table.traceKey,table.frames[i]),
      'reopened-qr-address-is-missing-ambiguous-or-wrong-for-frame',{frame:i,timecode:table.frames[i].timecode,recognized:p?.length});
  }
  gate(!mismatches.length,'visible-rail-including-human-address-differs-from-approved-render',{frames:mismatches});
  return frames;
}
export function frameTrace(spec,load,received){
  const li=makeTrace({GtaError:Error}),plan=li.globals.frameTrace.plan(spec),cfg=li.local(plan);
  need(typeof load==='function','use an explicitly scoped local source loader');
  const dir=mkdtempSync(join(tmpdir(),'auteur-frame-trace-')),p=n=>join(dir,n);
  try{
    const b=load(cfg.source.file,inputLimit);
    gate(Buffer.isBuffer(b)&&b.length>0&&b.length<=inputLimit&&sha(b)===cfg.source.sha256,'source-picture-digest-mismatch',{});
    const original=p('native.mov'),src=p('native.rgb');
    writeFileSync(original,b,{flag:'wx',mode:0o600});rawDecode(original,src,cfg,false);
    const table=ledger(cfg,src),reg=json(table),rail=writeRails(table,p,cfg.nativePicture[1]),dailies=p('traced.mov');
    let picture;
    if(received){
      gate(Buffer.isBuffer(received)&&received.length>0&&received.length<=outputLimit,'received-trace-picture-outside-resource-scope',{});
      picture=received;writeFileSync(dailies,picture,{flag:'wx',mode:0o600});
    }else{
      const raw=p('with-rail.rgb');combine(cfg,src,rail,raw);
      picture=mux(cfg,raw,dailies);rmSync(raw,{force:true});
    }
    const raw=p('opened.rgb');rawDecode(dailies,raw,cfg,true);
    const frames=auditPicture(cfg,table,raw,rail,p('read-rail.gray'));
    return {pass:true,picture,reg,report:{format:'auteur.frame-trace-proof/1',status:'verified-local',title:cfg.title,traceKey:table.traceKey,
      nativePicture:cfg.nativePicture,deliverableRaster:cfg.deliverableRaster,clock:cfg.clock,originalSourceSHA256:cfg.source.sha256,
      proof:{exactNativePictureFrames:frames.length,independentQRFrames:frames.length,completeVisibleRailMatched:true,
        receivedFrameListSHA256:sha(Buffer.from(frames.join('\n')+'\n'))},
      output:{film:{file:'traced-dailies.mov',sha256:sha(picture),bytes:picture.length},
        registry:{file:'frame-trace-registry.json',sha256:sha(reg),bytes:reg.length}},
      externalSignatureVerified:null,gameVerified:null}};
  }catch(e){if(e instanceof Rejection)return failure(e);throw e;}
  finally{rmSync(dir,{force:true,recursive:true});}
}
function failure(e){
  return {pass:false,report:{format:'auteur.frame-trace-proof/1',status:'blocked',reason:e.message,details:e.details,
    output:null,originalPictureVerified:null,gameVerified:null}};
}
function scan(image,registry,expected){
  try{
    const b=bytes(registry,256*1024,'approved address registry'),D=decodeReviewJSON(b);
    gate(hash(expected)&&sha(b)===expected,'supplied-registry-is-not-the-pinned-approved-bytes',{});
    gate(D.format==='auteur.frame-trace-registry/1'&&key(D.traceKey)&&D.clock&&hash(D.sourceSHA256)&&['srgb','rec709'].includes(D.transfer)&&
      Array.isArray(D.nativePicture)&&Array.isArray(D.deliverableRaster)&&Array.isArray(D.frames)&&D.frames.length>=2&&D.frames.length<=144&&
      D.clock.frames===D.frames.length&&D.frames.every((a,i)=>a.frame===i&&label(a.timecode)&&hash(a.rgbSHA256))&&D.traceKey===traceKeyFor(D),
      'approved-address-registry-is-malformed',{});
    const st=statSync(image);
    need(st.isFile()&&st.size>=1&&st.size<=16*1024*1024,'need a bounded local PNG or JPEG received still');
    const results=JSON.parse(cmd('python',[qrABI,'read-still',image],'independent QR scan of supplied still').toString('utf8'));
    gate(Array.isArray(results)&&results.length===1,'still-has-no-unique-recognized-native-address',{recognized:results?.length});
    const matches=D.frames.filter(f=>token(D.traceKey,f)===results[0]);
    gate(matches.length===1,'recognized-address-is-not-in-the-pinned-registry',{});
    const [frame]=matches;
    return {pass:true,report:{format:'auteur.frame-address-readback/1',status:'recognized-address-only',traceKey:D.traceKey,frame:frame.frame,
      timecode:frame.timecode,expectedPictureSHA256:frame.rgbSHA256,registrySHA256:expected,
      originalPictureVerified:null,sourceCameraVerified:null,externalSignatureVerified:null,gameVerified:null}};
  }catch(e){if(e instanceof Rejection)return failure(e);throw e;}
}
function main(){
  const av=process.argv.slice(2);
  if(av.length===6&&av[0]==='--scan'&&av[2]==='--registry'&&av[4]==='--sha256'){
    const r=scan(av[1],av[3],av[5]);console.log(JSON.stringify(r.report,null,2));if(!r.pass)process.exitCode=2;return;
  }
  need(av.length===4&&av[0]==='--spec'&&['--out','--verify'].includes(av[2]),
    'usage: node tools/post/frame-trace.mjs --spec manifest --out fresh-directory | --verify received.mov | --scan still --registry registry.json --sha256 approved-digest');
  const manifest=realpathSync(av[1]),root=dirname(manifest),out=resolve(av[3]),verify=av[2]==='--verify';
  need(verify||!existsSync(out),'output must be a new directory');
  const spec=decodeReviewJSON(bytes(manifest,256*1024,'manifest'));
  const r=frameTrace(spec,(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside manifest directory');
    return bytes(p,max,'local source MOV');
  },verify?bytes(out,outputLimit,'received MOV'):undefined);
  if(!r.pass||verify){
    console.log(JSON.stringify(r.report,null,2));if(!r.pass)process.exitCode=2;return;
  }
  mkdirSync(out,{mode:0o700});
  try{
    writeFileSync(join(out,r.report.output.film.file),r.picture,{flag:'wx',mode:0o600});
    writeFileSync(join(out,r.report.output.registry.file),r.reg,{flag:'wx',mode:0o600});
    writeFileSync(join(out,'frame-trace-proof.json'),json(r.report),{flag:'wx',mode:0o600});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
  console.log(JSON.stringify({status:r.report.status,traceKey:r.report.traceKey,output:r.report.output}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main();}catch(e){console.error(String(e.message));process.exitCode=1;}
}
