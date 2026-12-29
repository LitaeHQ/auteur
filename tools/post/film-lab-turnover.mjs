#!/usr/bin/env node
// Native filled RGB10 DPX frames + shot-owned handles + an editable OTIO image-sequence cut.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,lstatSync,rmSync,realpathSync,existsSync,readdirSync,renameSync } from 'node:fs';
import { join,resolve,dirname,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeLab } from '../../mcp/lang/modules/film_lab_turnover.mjs';
import { decodeReviewJSON,sha } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Film Lab: '+msg);};
class Rejection extends Error{constructor(reason,details){super(reason);this.details=details;}}
const gate=(ok,reason,details)=>{if(!ok)throw new Rejection(reason,details);};
const headers=['-hide_banner','-v','error','-nostdin'],
  format=kind=>['-protocol_whitelist','file,pipe','-f',kind+'_pipe'],
  packedLimit=10*1024*1024,head=2048,otioName='cut.otio',receipt='film-lab-proof.json',
  sig=Buffer.from([137,80,78,71,13,10,26,10]);
const encodeJSON=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const sorted=o=>o&&typeof o==='object'?(Array.isArray(o)?o.map(sorted):Object.fromEntries(Object.keys(o).sort().map(k=>[k,sorted(o[k])]))):o;
const eq=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
function cmd(c,args,label,budget=2<<20){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:budget,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bytes(p,max,which){
  const s=statSync(p);need(s.isFile()&&s.size>=1&&s.size<=max,which+' is missing, empty, or too large');return readFileSync(p);
}
function decodePNGProfile(b,w,h,role){
  const ok=(x,detail)=>gate(x,'source-png-is-not-explicit-untagged-native-rgb16',{source:role,detail});
  ok(b.length>=57&&sig.equals(b.subarray(0,8))&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR',
    'expected a native PNG header');
  ok(b.readUInt32BE(16)===w&&b.readUInt32BE(20)===h&&b[24]===16&&b[25]===2&&b[26]===0&&b[27]===0&&b[28]===0,
    'expected opaque noninterlaced 16-bit RGB and exact raster');
  let at=8,seenData=false,ended=false,count=0;
  while(at<b.length){
    ok(at+12<=b.length&&++count<=4096,'invalid PNG chunk envelope');
    const n=b.readUInt32BE(at),k=b.toString('ascii',at+4,at+8),p=at+8;
    ok(n<=b.length-p-4&&!ended,'malformed PNG chunk size or trailing object');
    const banned=['acTL','fcTL','fdAT','tRNS','gAMA','cHRM','iCCP','sRGB','cICP','mDCV','cLLI','eXIf','sBIT'];
    ok(!banned.includes(k),'tagged color, rotated, animated or non-opaque source: '+k);
    if(k==='pHYs')ok(n===9&&b.readUInt32BE(p)>0&&b.readUInt32BE(p)===b.readUInt32BE(p+4),'non-square or malformed pixels');
    if(k==='IDAT')seenData=true;
    if(k==='IEND'){ok(n===0&&seenData,'missing raster data or bad IEND');ended=true;}
    at=p+n+4;
  }
  ok(ended,'source PNG has no complete raster');
}
function sourcePixels(cfg,pin,read,work){
  const inData=read(pin.file,packedLimit);
  gate(Buffer.isBuffer(inData)&&inData.length>0&&inData.length<=packedLimit&&sha(inData)===pin.sha256,
    'source-picture-sha256-does-not-match',{source:pin.file,role:pin.role});
  const [w,h]=cfg.raster,N=w*h,n=6*N,p=join(work,'source.png');
  decodePNGProfile(inData,w,h,pin.file);
  writeFileSync(p,inData);
  const a=cmd('ffmpeg',[...headers,...format('png'),'-err_detect','crccheck+explode','-noautorotate','-i',p,'-frames:v','1',
    '-map','0:v:0','-pix_fmt','rgb48le','-threads:v','1','-f','rawvideo','pipe:1'],'native RGB16 source decode',n+1048576);
  gate(a.length===n,'source-rgb16-raster-is-not-exact',{source:pin.file,expectedBytes:n,decodedBytes:a.length});
  const wanted=Buffer.alloc(n),words=Buffer.alloc(4*N),rep=cfg.packing==='bit-replicated-10';
  for(let i=0;i<N;i++){
    let word=0;
    for(let k=0;k<3;k++){
      const v=a.readUInt16LE(i*6+k*2),ten=v>>>6;
      if(v!==((ten<<6)|(rep?ten>>>4:0)))throw new Rejection('native-source-code-is-not-exactly-representable-in-rgb10',
        {source:pin.file,role:pin.role,sequenceNumber:pin.sequenceNumber,pixel:[i%w,Math.floor(i/w)],channel:'RGB'[k],decoded16:v,packing:cfg.packing});
      // FFmpeg exposes reopened native gbrp10le as G, B, R planes.
      wanted.writeUInt16LE(ten,2*(i+[2,0,1][k]*N));
      word|=ten<<(22-10*k);
    }
    words.writeUInt32BE(word>>>0,i*4);
  }
  return {words,wanted,nativeCodeSHA256:sha(wanted),sourceBytes:inData.length};
}
function tcWord(code){
  const BCD=(s)=>Number.parseInt(s,16);
  const [a,b,c,d]=code.split(/[:;]/);
  return ((BCD(a)<<24)|(BCD(b)<<16)|(BCD(c)<<8)|BCD(d)|(code.includes(';')?0x40:0))>>>0;
}
function dpxHeader(cfg,s,f,j){
  const [w,h]=cfg.raster,d=Buffer.alloc(head),rate=cfg.clock.rateNumber;
  const u=(i,n)=>d.writeUInt32BE(n>>>0,i),q=(i,n)=>d.writeUInt16BE(n,i),p=(i,n)=>d.writeFloatBE(n,i);
  d.write('SDPX',0);u(4,head);d.write('V2.0',8);u(16,head+4*w*h);u(20,1);
  u(24,1664);u(28,384);u(32,0);d.write(f.relativeDPX.split('/').at(-1),36);d.write('Auteur Film Lab Turnover',160);
  u(660,0xffffffff);
  q(768,0);q(770,1);u(772,w);u(776,h);
  u(780,0);u(784,0);u(788,0xffffffff);u(792,1023);u(796,0xffffffff);
  d[800]=50;d[801]=0;d[802]=0;d[803]=10;q(804,1);q(806,0);u(808,head);
  u(812,0);u(816,0);d.write('native RGB code values',820);
  u(1424,w);u(1428,h);u(1628,1);u(1632,1);
  u(1712,j+1);u(1716,s.length);u(1720,1);p(1724,rate);u(1728,0xffffffff);
  u(1920,tcWord(f.timecode));u(1924,0xffffffff);d[1928]=0;d[1929]=0xff;d[1930]=0xff;p(1940,rate);
  return d;
}
function structure(data,cfg,s,f,j){
  const core=(x,message)=>gate(x,'dpx-envelope-or-encoding-disagrees',{path:f.relativeDPX,detail:message});
  const [w,h]=cfg.raster,u=i=>data.readUInt32BE(i),q=i=>data.readUInt16BE(i);
  core(data.length===head+w*h*4&&data.toString('ascii',0,4)==='SDPX'&&data.toString('ascii',8,12)==='V2.0'&&
    u(4)===head&&u(16)===data.length&&u(24)===1664&&u(28)===384&&u(32)===0,'not the bounded big-endian DPX header');
  core(q(768)===0&&q(770)===1&&u(772)===w&&u(776)===h&&u(780)===0&&data[800]===50&&
    data[801]===0&&data[802]===0&&data[803]===10&&q(804)===1&&q(806)===0&&u(808)===head&&
    u(812)===0&&u(816)===0&&u(1628)===1&&u(1632)===1,'unexpected orientation, components, packing or color claim');
  gate(u(1920)===tcWord(f.timecode)&&u(1712)===j+1&&u(1716)===s.length&&u(1720)===1&&data[1928]===0&&
    data.readFloatBE(1724)===Math.fround(cfg.clock.rateNumber)&&data.readFloatBE(1940)===Math.fround(cfg.clock.rateNumber),
    'dpx-reopened-shot-timecode-or-frame-position-disagrees',{path:f.relativeDPX,expectedTC:f.timecode,
      readEncodedTC:u(1920).toString(16).padStart(8,'0'),filmFramePosition:u(1712)});
  gate(data.subarray(0,head).equals(dpxHeader(cfg,s,f,j)),'dpx-has-unapproved-header-metadata',{path:f.relativeDPX});
  for(let i=head+3;i<data.length;i+=4)if(data[i]&3)throw new Rejection('dpx-has-nonzero-unused-packed-bits',{path:f.relativeDPX,pixelIndex:(i-head-3)/4});
}
function independentDPX(p,data,cfg,s,f,j,src){
  structure(data,cfg,s,f,j);
  const n=src.wanted.length;
  const decoded=cmd('ffmpeg',[...headers,...format('dpx'),'-i',p,'-frames:v','1',
    '-map','0:v:0','-pix_fmt','gbrp10le','-threads:v','1','-f','rawvideo','pipe:1'],'independent native RGB10 DPX decode',n+1048576);
  gate(decoded.equals(src.wanted),'independent-dpx-pixels-differ-from-native-source-codes',{
    path:f.relativeDPX,expectedCodeSHA256:src.nativeCodeSHA256,actualCodeSHA256:sha(decoded)});
  const v=JSON.parse(cmd('ffprobe',['-v','error',...format('dpx'),'-select_streams','v','-show_frames','-show_streams',
    '-show_entries','stream=codec_name,pix_fmt,width,height:frame_tags=timecode','-of','json',p],'independent DPX timecode').toString('utf8'));
  const k=v.streams?.[0];
  gate(v.streams?.length===1&&k.codec_name==='dpx'&&/^gbrp10(?:le|be)$/.test(k.pix_fmt)&&k.width===cfg.raster[0]&&k.height===cfg.raster[1]&&
    v.frames?.length===1&&v.frames[0].tags?.timecode===f.timecode,
    'independent-dpx-reader-timecode-or-native-shape-disagrees',{path:f.relativeDPX,expected:f.timecode,observed:v.frames?.[0]?.tags?.timecode,pixels:k?.pix_fmt});
}
function otio(cfg){
  const fps=cfg.clock.rateNumber,rt=value=>({OTIO_SCHEMA:'RationalTime.1',rate:fps,value});
  const range=(from,length)=>({OTIO_SCHEMA:'TimeRange.1',start_time:rt(from),duration:rt(length)});
  const simple=(type,name,source_range=null,metadata={})=>({OTIO_SCHEMA:type,name,source_range,metadata,effects:[],markers:[],enabled:true});
  const clips=cfg.shots.map(s=>{
    const ref={OTIO_SCHEMA:'ImageSequenceReference.1',name:s.id,metadata:{auteur:{pictureCodes:'native-rgb10-no-transfer-claim'}},
      available_range:range(0,s.length),available_image_bounds:null,target_url_base:'seq/'+s.id+'/',
      name_prefix:s.id+'.',name_suffix:'.dpx',start_frame:s.startNumber,frame_step:1,
      rate:fps,frame_zero_padding:6,missing_frame_policy:'error'};
    return {...simple('Clip.2',s.id,range(s.trim.start,s.trim.end-s.trim.start),
      {auteur:{programmeStartFrame:s.atFrame,programmeEndFrame:s.endFrame,head:s.head,tail:s.tail}}),
      media_references:{DEFAULT_MEDIA:ref},active_media_reference_key:'DEFAULT_MEDIA'};
  });
  const a={...simple('Track.1','Native DPX picture'),kind:'Video',children:clips};
  return {OTIO_SCHEMA:'Timeline.1',name:cfg.title,global_start_time:rt(cfg.programme.absoluteOrigin),
    metadata:{auteur:{format:'auteur.film-lab-edit/1',clock:cfg.clock,origin:cfg.programme.origin,
      programmeFrames:cfg.programme.visibleFrames,gameVerified:null}},
    tracks:{...simple('Stack.1','DPX lab sequences'),children:[a]}};
}
function listActual(root,pre=''){
  const paths=[];
  for(const name of readdirSync(root)){
    const a=join(root,name),b=lstatSync(a),p=pre+name;
    gate(!b.isSymbolicLink(),'received-lab-tree-has-an-external-link',{path:p});
    if(b.isDirectory()){
      const list=listActual(a,p+'/');
      gate(list.length>0,'received-lab-tree-has-unexpected-empty-directory',{path:p});
      paths.push(...list);
    }else{
      gate(b.isFile(),'received-lab-tree-is-not-files',{path:p});paths.push(p);
    }
  }
  return paths;
}
function exportAndAudit(cfg,read,dir,work,verify){
  const pathes=cfg.shots.flatMap(s=>s.media.map(f=>f.relativeDPX)),wantPaths=[...pathes,otioName,receipt].sort();
  if(verify){
    gate(eq(listActual(dir).sort(),wantPaths),'received-lab-tree-has-missing-or-unexpected-files',{expectedFiles:wantPaths.length});
  }else mkdirSync(join(dir,'seq'),{mode:0o700});
  const doc=otio(cfg),reportShots=[];
  for(const s of cfg.shots){
    if(!verify)mkdirSync(join(dir,'seq',s.id),{mode:0o700});
    const frames=[];
    for(const [j,f] of s.media.entries()){
      const source=sourcePixels(cfg,f,read,work),path=join(dir,...f.relativeDPX.split('/'));
      if(!verify)writeFileSync(path,Buffer.concat([dpxHeader(cfg,s,f,j),source.words]),{flag:'wx',mode:0o600});
      const data=bytes(path,packedLimit,'DPX frame');
      independentDPX(path,data,cfg,s,f,j,source);
      frames.push({file:f.relativeDPX,sequenceNumber:f.sequenceNumber,filmFramePosition:j+1,sourceFile:f.file,
        sourceSha256:f.sha256,sourceBytes:source.sourceBytes,timecode:f.timecode,programmeFrame:f.programmeFrame,role:f.role,
        nativeCodeSHA256:source.nativeCodeSHA256,sha256:sha(data),bytes:data.length});
    }
    reportShots.push({id:s.id,head:s.head,tail:s.tail,visibleSourceRange:[s.trim.start,s.trim.end],visibleProgrammeRange:[s.atFrame,s.endFrame],frames});
  }
  const op=join(dir,otioName),proof=join(dir,receipt);
  if(!verify)writeFileSync(op,encodeJSON(doc),{flag:'wx',mode:0o600});
  const b=bytes(op,256*1024,'editable OTIO cut');
  gate(eq(decodeReviewJSON(b),doc),'reopened-edit-shifts-ownership-trim-or-native-source-range',{file:otioName});
  const r={format:'auteur.film-lab-proof/1',status:'verified-local',title:cfg.title,clock:cfg.clock,raster:cfg.raster,
    sourcePacking:cfg.packing,programme:cfg.programme,shots:reportShots,bitPreservingNativeDPX:true,
    interpretiveColorTransform:false,untaggedRGBCodeValues:true,verifiedNativeDPXFrames:pathes.length,
    nativeTimeline:{file:otioName,sha256:sha(b),bytes:b.length},rendererAppearanceVerified:null,gameVerified:null};
  if(!verify)writeFileSync(proof,encodeJSON(r),{flag:'wx',mode:0o600});
  else gate(eq(decodeReviewJSON(bytes(proof,2<<20,'lab receipt')),r),'received-lab-receipt-does-not-match-reopened-programme',{});
  return r;
}
function prepared(raw){
  const lab=makeLab({GtaError:Error}),plan=lab.globals.filmLab.plan(raw);
  return lab.local(plan);
}
function privateFailure(e){
  if(e instanceof Rejection)return {format:'auteur.film-lab-proof/1',status:'blocked',reason:e.message,details:e.details,
    nativeTimeline:null,gameVerified:null};
  throw e;
}
function main(){
  const av=process.argv.slice(2);
  need(av.length===4&&av[0]==='--spec'&&['--out','--verify'].includes(av[2]),
    'usage: node tools/post/film-lab-turnover.mjs --spec manifest.json --out fresh-directory | --verify received-directory');
  const manifest=realpathSync(av[1]),root=dirname(manifest),out=resolve(av[3]),verify=av[2]==='--verify';
  need(verify||!existsSync(out),'output must be a new directory');
  if(verify)need(lstatSync(out).isDirectory()&&!lstatSync(out).isSymbolicLink(),'received directory must be a real local folder');
  const cfg=prepared(decodeReviewJSON(bytes(manifest,256*1024,'manifest')));
  // Stage inside the output parent to allow atomic path moves after *all* evidence passes.
  const stage=verify?null:mkdtempSync(join(dirname(out),'.auteur-film-lab-')),work=mkdtempSync(join(tmpdir(),'auteur-film-lab-'));
  const read=(name,max)=>{
    const p=realpathSync(join(root,...name.split('/'))),scope=relative(root,p);
    need(scope&&!isAbsolute(scope)&&scope!=='..'&&!scope.startsWith('..'+sep),'source resolves outside its manifest directory');
    return bytes(p,max,'local source frame');
  };
  try{
    const r=exportAndAudit(cfg,read,stage??out,work,verify);
    if(!verify){
      mkdirSync(out,{mode:0o700});
      try{for(const n of readdirSync(stage))renameSync(join(stage,n),join(out,n));}
      catch(e){rmSync(out,{recursive:true,force:true});throw e;}
    }
    console.log(JSON.stringify(verify?r:{status:r.status,programme:r.programme,verifiedNativeDPXFrames:r.verifiedNativeDPXFrames,timeline:r.nativeTimeline}));
  }catch(e){const r=privateFailure(e);console.log(JSON.stringify(r,null,2));process.exitCode=2;}
  finally{if(stage)rmSync(stage,{recursive:true,force:true});rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(e){console.error(e.message);process.exitCode=1;}
}
