#!/usr/bin/env node
// Encode portable SDR renditions from a known verified programme, then measure the actual result.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { install as makeRelease } from '../mcp/lang/modules/release_ladder.mjs';
import { stableReviewJSON } from '../mcp/lang/modules/review_press.mjs';
import { videoShape,frameHashes } from './reopen-review-bag.mjs';
import { verifyAudio } from './review-press.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { portablePath } from '../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,sha,digest } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Release Ladder: '+msg);};
const same=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const maxSource=124*1024*1024,maxReference=384*1024*1024;
const inputMOV=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const ff=['-hide_banner','-v','error','-nostdin'];
const trc={srgb:'iec61966-2-1',rec709:'bt709'};
const canonicalTags='setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
function gcd(a,b){while(b)[a,b]=[b,a%b];return a;}
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const round=n=>+n.toFixed(5);
function exec(c,args,label,{cwd}={}){
  const r=spawnSync(c,args,{timeout:100000,maxBuffer:5<<20,windowsHide:true,...(cwd?{cwd}:{})});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function bounded(x,max,label){
  const s=statSync(x);
  need(s.isFile()&&s.size>0&&s.size<=max,label+' file exceeds the bound');
  const b=readFileSync(x);need(b.length===s.size,label+' changed while reading');return b;
}
function bodyProof(q,cfg){
  const {programmeKey,...body}=q,c=q.clock,d=q.raster;
  need(q.format==='auteur.reel-stitch-proof/1'&&q.state==='verified-programme'&&q.verifiedByDecode===true&&
    q.gameVerified===null&&q.creativeApproved===null&&q.sourceSyncVerified===null&&
    programmeKey===cfg.programmeKey&&sha(Buffer.from(stableReviewJSON(body)))===programmeKey&&
    Object.hasOwn(trc,q.transfer)&&digest(q.frameListSha256)&&digest(q.pcmSha256)&&
    int(q.artifactRefs?.length,3,4)&&Array.isArray(d)&&d.length===2&&int(d[0],64,960)&&int(d[1],64,540),
    'unexpected or incoherent verified programme proof');
  need(c&&typeof c.rate==='string'&&/^[1-9]\d{0,6}\/[1-9]\d{0,5}$/.test(c.rate)&&
    c.sampleRate===48000&&int(c.frames,4,576),'programme clock unsuitable for portable release');
  const [num,den]=c.rate.split('/').map(Number);
  need(num<=60000&&Math.abs(num/den-c.fps)<1e-10&&c.frames*den<=18*num&&
    c.containerSamples===Math.ceil(c.frames*den*48000/num)&&q.counts?.pictureFrames===c.frames&&
    q.counts.stereoSamples===c.containerSamples,'programme exact rational clock is inconsistent');
  return {clock:c,num,den,raster:d};
}
function verifiedVtt(file,proof,num,den) {
  const x=JSON.parse(exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','webvtt','-i',file,
    '-show_packets','-show_streams','-show_entries','stream=codec_name,time_base:packet=pts,duration,size',
    '-of','json'],'release subtitle reopen').toString('utf8'));
  const ms=Math.floor(proof.clock.frames*den*1000/num),s=x.streams?.[0];
  need(x.streams?.length===1&&s.codec_name==='webvtt'&&s.time_base==='1/1000'&&
    x.packets?.length===proof.counts.subtitleCues&&x.packets.length>0&&x.packets.length<=72,'subtitle sidecar clock/cue count changes');
  let end=0;
  for(const p of x.packets){
    need(int(p.pts,end,ms-1)&&int(p.duration,1,ms-p.pts)&&Number(p.size)>0,'subtitle packet is empty, beyond the movie or overlaps');
    end=p.pts+p.duration;
  }
  return {cues:x.packets.length,lastEndMs:end,transcriptVerified:null,playerLayoutVerified:null};
}
function canonicalYUV(work,r,which){
  // Explicit IEC sRGB inverse to linear-light, then BT.709 OETF.
  // Leave the scaler on identical declared input/output transfer: some
  // color libraries apply a different display mapping when asked to
  // change transfer directly. Numeric witness tests pin the intended one.
  const e="st(0,if(lte(val/maxval,0.04045),val/(12.92*maxval),pow((val/maxval+0.055)/1.055,2.4)));"+
    "maxval*if(lt(ld(0),0.018),4.5*ld(0),1.099*pow(ld(0),0.45)-0.099)";
  const curve=which==='srgb'?"format=gbrp16le,lutrgb=r='"+e+"':g='"+e+"':b='"+e+"',":"format=gbrp,";
  const filter=curve+'zscale=w='+r.width+':h='+r.height+':f=lanczos:matrixin=gbr:rangein=full:primariesin=709:transferin=709'+
    ':matrix=709:range=limited:primaries=709:transfer=709:chromal=left,format=yuv420p,setsar=1';
  const file='reference-'+r.id+'.nut';
  exec('ffmpeg',[...ff,...inputMOV,'-noautorotate','-i','source.mov','-map','0:v:0','-an','-sn','-dn','-filter_threads','1',
    '-vf',filter,'-fps_mode','passthrough','-pix_fmt','yuv420p','-c:v','ffv1','-threads:v','1','-fs',String(maxReference),'-f','nut',file],
    'explicit programme transfer/raster normalization',{cwd:work});
  return file;
}
function encode(work,ref,r,num){
  const dest='out-'+r.id+'.mp4';
  const timescale=num*48000/gcd(num,48000);
  exec('ffmpeg',[...ff,'-protocol_whitelist','file,pipe','-f','nut','-i',ref,'-i','source.wav','-map','0:v:0','-map','1:a:0',
    '-map_metadata','-1','-map_chapters','-1','-fps_mode','passthrough','-filter_threads','1','-vf',canonicalTags,'-c:v','libx264','-preset','medium','-profile:v','high',
    '-threads:v','1','-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off','-crf',String(r.crf),'-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_trc','bt709',
    '-color_primaries','bt709','-chroma_sample_location','left','-c:a','aac','-profile:a','aac_low','-b:a',r.audioKbps+'k',
    '-movie_timescale',String(timescale),'-video_track_timescale',String(num),'-movflags','+faststart+write_colr',
    '-fs',String(r.maxBytes+1024),'-f','mp4',dest],'H.264/AAC release encode for '+r.id,{cwd:work});
  return dest;
}
function topLevelFaststart(b){
  let at=0,moov=-1,mdat=-1,ftyp=0;
  while(at<b.length){
    need(at+8<=b.length,'truncated MP4 top-level box');
    let n=b.readUInt32BE(at);
    const kind=b.toString('ascii',at+4,at+8);
    if(n===1){need(at+16<=b.length,'truncated 64-bit MP4 box');const l=b.readBigUInt64BE(at+8);
      need(l>=16n&&l<=BigInt(b.length-at),'out-of-bounds MP4 box');n=Number(l);}
    need(int(n,8,b.length-at),'invalid MP4 box extent');
    if(kind==='ftyp')ftyp++;
    if(kind==='moov'){need(moov<0,'duplicate MP4 movie header');moov=at;}
    if(kind==='mdat'){need(mdat<0,'duplicate MP4 media payload');mdat=at;}
    at+=n;
  }
  need(ftyp===1&&moov>=0&&mdat>moov,'MP4 is not ready for progressive playback');
}
function cropRect(r,w,h){
  const [l,t,bottomX,bottomY]=r.rect;
  const x=2*Math.floor(l*w/2),y=2*Math.floor(t*h/2),a=2*Math.ceil(bottomX*w/2),b=2*Math.ceil(bottomY*h/2);
  need(a-x>=8&&b-y>=8&&a<=w&&b<=h,'protected region is smaller than the verification grid');
  return {x,y,w:a-x,h:b-y};
}
function metric(work,ref,enc,num,den,frames,name,type,box){
  // NUT can omit the canonical color tags. Mark both known 709 inputs
  // before stats so an implicit 601->709 conversion cannot hide drift.
  const timeline=canonicalTags+',settb=expr=1/'+num+',setpts=N*'+den;
  const crop=box?',crop=w='+box.w+':h='+box.h+':x='+box.x+':y='+box.y:'';
  const out='metric-'+name+'.txt';
  const graph='[0:v]'+timeline+crop+'[a];[1:v]'+timeline+crop+'[b];[a][b]'+type+'=stats_file='+out+':shortest=1:repeatlast=0[out]';
  exec('ffmpeg',[...ff,'-protocol_whitelist','file,pipe','-f','nut','-i',ref,...inputMOV,'-i',enc,
    '-filter_complex_threads','1','-filter_complex',graph,'-map','[out]','-an','-f','null','-'],'redecoded '+type+' quality measurement',{cwd:work});
  const rows=bounded(join(work,out),512*1024,'decoded metric').toString('utf8').trim().split('\n');
  need(rows.length===frames,'verification metrics do not cover every output frame');
  return rows.map((s,i)=>{
    const seq=/^n:(\d+) /.exec(s)?.[1];
    const value=(type==='ssim'?/\bAll:([\d.]+)\b/:/\bpsnr_y:(inf|[\d.]+)\b/).exec(s)?.[1];
    need(Number(seq)===i+1&&value,'unsupported or incomplete '+type+' decoded metric row');
    return value==='inf'?120:Number(value);
  });
}
function lowest(rows,from=0,to=rows.length) {
  let index=from;
  for(let i=from+1;i<to;i++)if(rows[i]<rows[index])index=i;
  return {value:rows[index],frame:index};
}
function assessAudio(path,wave,clock,threshold){
  const r=JSON.parse(exec('ffprobe',['-v','error',...inputMOV,'-select_streams','a','-show_streams','-show_packets',
    '-show_entries','stream=codec_name,profile,sample_rate,channels,time_base,start_pts,duration_ts:packet=pts,duration:packet_side_data=side_data_type,skip_samples,discard_padding',
    '-of','json',path],'AAC presentation packet reopen').toString('utf8'));
  const a=r.streams?.[0],packets=r.packets,first=packets?.[0],skip=first?.side_data_list?.find(x=>x.side_data_type==='Skip Samples');
  const n=clock.containerSamples,prime=skip?.skip_samples;
  need(r.streams?.length===1&&a.codec_name==='aac'&&a.profile==='LC'&&a.channels===2&&Number(a.sample_rate)===48000&&
    a.time_base==='1/48000'&&a.start_pts===0&&a.duration_ts===n&&Array.isArray(packets)&&int(packets.length,2,2000)&&
    int(prime,1,2048)&&first.pts===-prime&&first.duration===prime,
    'AAC-LC presentation origin, priming, format or duration is not exact');
  let at=0;
  for(const p of packets.slice(1)){
    need(p.pts===at&&int(p.duration,1,2048),'AAC packet gap or overlap at '+at);at+=p.duration;
  }
  need(at===n,'AAC presentation coverage changed');
  const actual=exec('ffmpeg',[...ff,...inputMOV,'-i',path,'-map','0:a:0','-vn','-sn','-dn','-c:a','pcm_s16le','-f','s16le','pipe:1'],
    'independent AAC decode');
  need(actual.length%4===0&&int(actual.length/4,n,n+1023),'unexpected AAC decoded playback/padding sample count');
  const channels=[];
  for(let k=0;k<2;k++){
    let power=0,error=0,sourceClip=0,decodedClip=0,peak=0;
    for(let i=0;i<n;i++){
      const j=4*i+2*k,a=wave.readInt16LE(j),b=actual.readInt16LE(j),e=a-b;
      power+=a*a;error+=e*e;
      sourceClip+=a===32767||a===-32768?1:0;decodedClip+=b===32767||b===-32768?1:0;
      peak=Math.max(peak,Math.abs(b));
    }
    const snr=power===0?null:error===0?120:10*Math.log10(power/error);
    need((snr===null?peak<=2:snr>=threshold)&&decodedClip<=sourceClip,'AAC channel '+(k+1)+
      ' fails decoded alignment/fidelity or has new saturated samples'+(snr===null?'':': '+round(snr)+' dB'));
    channels.push({channel:k+1,sourceSilent:power===0,zeroShiftSNRDb:snr===null?null:round(snr),decodedPeakPCM:peak,
      newHardClippingSamples:Math.max(0,decodedClip-sourceClip)});
  }
  return {presentationSamples:n,decodedPrimingSamples:prime,decodedTailPaddingSamples:actual.length/4-n,
    audiblePrefixSha256:sha(actual.subarray(0,n*4)),channels,minimumZeroShiftSNRDb:threshold};
}
export function buildReleaseLadder(raw,load){
  const host=makeRelease({GtaError:Error}),plan=host.globals.releaseLadder.plan(raw),cfg=host.local(plan);
  need(typeof load==='function','need an explicit programme artifact loader');
  const proofBytes=load('programme-proof.json',1024*1024);
  need(Buffer.isBuffer(proofBytes)&&sha(proofBytes)===cfg.proofSha256,'programme proof SHA-256 disagrees with the accepted one');
  const programme=decodeReviewJSON(proofBytes),{clock,num,den,raster}=bodyProof(programme,cfg);
  const work=mkdtempSync(join(tmpdir(),'auteur-release-ladder-')),files=[],results=[];
  function take(path,role,max,opt=false){
    const hits=programme.artifactRefs.filter(a=>a?.role===role);
    if(opt&&hits.length===0)return null;
    const a=hits[0];
    need(hits.length===1&&a.path===path&&int(a.bytes,1,max)&&digest(a.sha256),'verified programme is missing bound '+role);
    const b=load(path,max);
    need(Buffer.isBuffer(b)&&b.length===a.bytes&&sha(b)===a.sha256,'source programme artifact does not match: '+path);
    return b;
  }
  function stage(path,b){
    const f=join(work,path);writeFileSync(f,b,{flag:'wx',mode:0o600});return f;
  }
  try{
    const movie=stage('source.mov',take('programme.mov','review-video',maxSource)),
      wave=take('programme.wav','programme-mix',4*1024*1024),wav=decodeStereoPCM16(wave);
    stage('source.wav',wave);
    const master=videoShape(movie,clock.rate,clock.frames,raster,'verified programme source',576);
    need(master.codec==='png'&&master.pixelFormat==='rgb24'&&master.transfer===trc[programme.transfer]&&master.primaries==='bt709',
      'verified programme is not the supported lossless SDR source');
    const content=frameHashes(movie,raster,'independent current programme picture decode');
    need(content.length===clock.frames&&sha(Buffer.from(content.join('\n')+'\n'))===programme.frameListSha256,
      'source RGB frame evidence is stale');
    need(wav.rate===48000&&wav.frames===clock.containerSamples&&sha(wav.pcm)===programme.pcmSha256&&
      verifyAudio(movie,wav.pcm,clock).sha256PCM===programme.pcmSha256,'source programme audio proof is stale');
    const sub=take('programme.vtt','subtitle-track',131072,true);
    need(Boolean(sub)===(programme.counts.subtitleCues>0)&&(!cfg.requireSubtitles||sub),'required or claimed programme subtitles missing');
    const subtitleProof=sub?verifiedVtt(stage('captions.vtt',sub),programme,num,den):null;
    for(const g of cfg.protect)need(g.toFrame<=clock.frames,'protected frame range is outside the verified programme');
    for(const r of cfg.renditions){
      need(r.width<=raster[0]&&r.height<=raster[1]&&r.width*raster[1]===r.height*raster[0],
        r.id+' would upscale, crop or distort the verified programme aspect ratio');
      const reference=canonicalYUV(work,r,programme.transfer),encoded=encode(work,reference,r,num),path=join(work,encoded);
      const data=bounded(path,r.maxBytes,r.id+' release rendition');
      topLevelFaststart(data);
      const q=videoShape(path,clock.rate,clock.frames,[r.width,r.height],r.id+' actual distribution picture',576);
      need(q.codec==='h264'&&q.pixelFormat==='yuv420p'&&q.transfer==='bt709'&&q.primaries==='bt709'&&
        q.matrix==='bt709'&&q.range==='tv',r.id+' encoded unsupported color or H.264 pixel format: '+
        JSON.stringify([q.codec,q.pixelFormat,q.transfer,q.primaries,q.matrix,q.range]));
      const wholePSNR=lowest(metric(work,reference,encoded,num,den,clock.frames,r.id+'-psnr','psnr'));
      const wholeSSIM=lowest(metric(work,reference,encoded,num,den,clock.frames,r.id+'-ssim','ssim'));
      need(wholePSNR.value>=r.minYPSNR&&wholeSSIM.value>=r.minSSIM,r.id+' decoded full-frame quality below target (luma '+
        wholePSNR.value+' dB at frame '+wholePSNR.frame+', SSIM '+wholeSSIM.value+' at frame '+wholeSSIM.frame+')');
      const guards=cfg.protect.map(g=>{
        const area=cropRect(g,r.width,r.height);
        const used=lowest(metric(work,reference,encoded,num,den,clock.frames,r.id+'-roi-'+g.id,'psnr',area),g.fromFrame,g.toFrame);
        need(used.value>=g.minYPSNR,r.id+' protected region '+g.id+' below its luma threshold at frame '+used.frame+
          ' ('+used.value+' dB)');
        return {id:g.id,fromFrame:g.fromFrame,toFrame:g.toFrame,pixels:area,minimumLumaDb:g.minYPSNR,worst:used};
      });
      const sound=assessAudio(path,wav.pcm,clock,r.minAudioSNR);
      const output=r.id+'.mp4';files.push([output,data]);
      results.push({id:r.id,path:output,sha256:sha(data),bytes:data.length,crf:r.crf,raster:[r.width,r.height],
        video:{codec:'h264',pixelFormat:'yuv420p',transfer:'rec709',range:'limited',frames:clock.frames,rate:clock.rate,fastStart:true,
          worstLuma:wholePSNR,worstSSIM:wholeSSIM,minimumLumaDb:r.minYPSNR,minimumSSIM:r.minSSIM,regions:guards},
        audio:sound});
    }
    if(sub)files.push(['captions.vtt',sub]);
    const report={format:'auteur.release-ladder-proof/1',state:'verified-distribution',programmeKey:cfg.programmeKey,
      proofSha256:cfg.proofSha256,pictureFrameListSha256:programme.frameListSha256,originalPCMSha256:programme.pcmSha256,
      sourceTransfer:programme.transfer,targetTransfer:'rec709',checkedClock:clock,independentDecode:true,
      artifacts:results,subtitles:subtitleProof?{path:'captions.vtt',sha256:sha(sub),bytes:sub.length,...subtitleProof}:null,
      creativeApproved:null,platformPlaybackVerified:null,sourceSyncVerified:null,gameVerified:null,published:false};
    return {report:{...report,releaseKey:sha(Buffer.from(stableReviewJSON(report)))},files};
  }finally{rmSync(work,{recursive:true,force:true});}
}

function inside(root,target){
  const r=relative(root,target);return Boolean(r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r));
}
function main(args){
  need(args.length===6&&args[0]==='--spec'&&args[2]==='--programme'&&args[4]==='--out',
    'usage: node tools/release-ladder.mjs --spec release.json --programme verified-programme --out new-release-folder');
  const spec=realpathSync(args[1]),root=realpathSync(args[3]),out=resolve(args[5]),name=basename(out);
  need(statSync(root).isDirectory()&&portablePath(name)&&!name.includes('/')&&!existsSync(out),
    'need an explicit programme directory and a fresh release folder');
  const result=buildReleaseLadder(decodeReviewJSON(bounded(spec,32768,'release spec')),(name,max)=>{
    const p=realpathSync(join(root,name));
    need(inside(root,p),'programme artifacts must resolve inside their supplied directory');
    return bounded(p,max,'programme artifact');
  });
  const dir=join(realpathSync(dirname(out)),name);
  mkdirSync(dir,{mode:0o700});
  for(const [p,b] of result.files)writeFileSync(join(dir,p),b,{flag:'wx',mode:0o600});
  writeFileSync(join(dir,'release-proof.json'),json(result.report),{flag:'wx',mode:0o600});
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
