#!/usr/bin/env node
// View-only handoff. Re-open the exact archive privately, rebuild from decoded
// selected samples, and publish only local copied outputs in a share folder.
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/screening_window.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {verifyAudio,movColor} from '../post/review-press.mjs';
import {videoShape,frameHashes,reopenReviewDesk,decodeShownPacket} from '../post/reopen-review-bag.mjs';
import {readReviewBag,decodeReviewJSON,maxArchive} from '../post/read-review-bag.mjs';
import {decodeStereoPCM16} from '../post/mux-proxy-preview.mjs';

const tool=install({GtaError:Error});
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('screening window: '+why);};
const head=['-hide_banner','-v','error','-nostdin'],
  mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const wantedTransfer={srgb:'iec61966-2-1',rec709:'bt709'};
function cmd(k,a,why){
  const v=spawnSync(k,a,{timeout:300000,maxBuffer:8<<20,windowsHide:true});
  if(v.error)throw v.error;need(v.status===0,why+' failed: '+String(v.stderr).trim().slice(0,500));return v.stdout;
}
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function localSource(root,name,max){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit archive must stay inside local spec directory without symlinks');
  return file(actual,max);
}
function tick(s){
  const p=/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(s);
  need(p,'unknown caption timestamp');
  return Number(p[1])*3600000+Number(p[2])*60000+Number(p[3])*1000+Number(p[4]);
}
function vttTime(t){
 const ts=String(Math.floor(t/3600000)).padStart(2,'0')+':'+String(Math.floor(t/60000)%60).padStart(2,'0')+':'+
   String(Math.floor(t/1000)%60).padStart(2,'0')+'.'+String(t%1000).padStart(3,'0');
 return ts;
}
function captions(bag,range){
  if(!bag.byPath.has('captions.vtt'))return {blocked:'no_authorized_caption_sidecar_in_archive'};
  const b=bag.open('captions.vtt','subtitle-track').bytes.toString('utf8'),q=decodeReviewJSON(bag.open('caption-proof.json','technical-receipt').bytes);
  const items=b.replace(/\n+$/,'').split(/\n\n+/),header=items.shift(),[lo,hi]=range;
  need(header==='WEBVTT'&&items.length===q.cues.length,'caption sidecar cannot be separated into its exact proven cue blocks');
  const chosen=[];
  for(const [i,raw] of items.entries()){
    const [id,timing,...lines]=raw.split('\n'),m=/^(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})(?: (.*))?$/.exec(timing??''),
      c=q.cues[i],text=lines.join('\n');
    need(m&&id===c.id&&tick(m[1])===c.startMs&&tick(m[2])===c.endMs&&(m[3]??'')===c.settings&&sha(Buffer.from(text))===c.sha256EscapedText,
      'exact archive caption cue does not match recipient proof');
    if(c.endMs<=lo||c.startMs>=hi)continue;
    if(c.startMs<lo||c.endMs>hi)return {blocked:'caption_cue_crosses_screening_boundary',cue:id,originalCue:[c.startMs,c.endMs]};
    chosen.push({...c,startMs:c.startMs-lo,endMs:c.endMs-lo,text});
  }
  if(!chosen.length)return {blocked:'no_whole_cues_in_screening_window'};
  const product=Buffer.from('WEBVTT\n\n'+chosen.map(c=>c.id+'\n'+vttTime(c.startMs)+' --> '+vttTime(c.endMs)+(c.settings?' '+c.settings:'')+'\n'+c.text+'\n').join('\n')+'\n');
  return {product,cues:chosen};
}
function verifyVtt(p,expected){
  const r=JSON.parse(cmd('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','webvtt','-show_entries',
    'stream=codec_name,time_base:packet=pts,duration,data:packet_side_data=side_data_type,data','-show_streams','-show_packets','-show_data','-of','json',p],
  'reopened selected caption sidecar').toString('utf8'));
  need(r.streams.length===1&&r.streams[0].codec_name==='webvtt'&&r.streams[0].time_base==='1/1000'&&r.packets.length===expected.length,
    'selected caption cue count or clock changed');
  for(const [i,t] of r.packets.entries()){
    const q=expected[i],s=t.side_data_list??[],tag=k=>decodeShownPacket(s.find(a=>a.side_data_type===k)?.data).toString('utf8');
    need(t.pts===q.startMs&&t.duration===q.endMs-q.startMs&&tag('WebVTT ID')===q.id&&tag('WebVTT Settings')===q.settings&&
      sha(decodeShownPacket(t.data))===q.sha256EscapedText,'selected caption text/settings or exact zero-based duration changed');
  }
}
function verifyTracks(p,includeAudio){
  const q=JSON.parse(cmd('ffprobe',['-v','error',...mov,'-show_streams','-show_format','-show_chapters','-of','json',p],
    'screening track and metadata inspection').toString('utf8'));
  const tags=(m,allowed)=>Object.keys(m??{}).every(x=>allowed.includes(x));
  need(q.chapters.length===0&&q.streams.length===(includeAudio?2:1)&&q.streams[0].codec_type==='video'&&
    (!includeAudio||q.streams[1].codec_type==='audio')&&tags(q.format.tags,['major_brand','minor_version','compatible_brands','encoder'])&&
    q.streams.every(s=>tags(s.tags,['language','handler_name','vendor_id','encoder'])&&!s.side_data_list?.length),
    'screening copy contains an unexpected stream, chapter, side data or inherited metadata field');
}
function bytesEqual(a,b){return JSON.stringify(a)===JSON.stringify(b);}
export function buildScreeningWindow(spec,root){
  root=realpathSync(root);
  const p=tool.globals.screeningWindow.plan(spec);
  if(p.state==='blocked')return {blocked:p};
  const {m,r}=tool.local(p),a=localSource(root,m.archive.file,maxArchive);
  const {report:d}=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256:m.archive.archiveSha256,packageKey:m.archive.packageKey},a);
  need(d.state==='accepted','independent archive review was not accepted');
  const bag=readReviewBag(a,m.archive.archiveSha256),w=decodeReviewJSON(bag.open('technical-proof.json','technical-receipt').bytes),
    b=decodeReviewJSON(bag.open('authoring.json','production-notes').bytes);
  const actual={rate:w.clock.rate,globalStartFrame:b.authoredPlan.turnover.globalStartFrame??0,frames:w.clock.frames};
  if(!bytesEqual(actual,r.source))return {blocked:{state:'blocked',reason:'archive_output_clock_differs_from_authorized_screening_clock',claimed:r.source,actual,gameVerified:null}};
  const requestedCaptions=m.captions==='whole-cues'?captions(bag,r.captions.milliseconds):null;
  if(requestedCaptions?.blocked)return {blocked:{state:'blocked',reason:requestedCaptions.blocked,cue:requestedCaptions.cue,originalCue:requestedCaptions.originalCue,gameVerified:null}};
  const [lo,hi]=r.relative,[width,height]=d.checked.raster,transfer=b.authoredPlan.transfer,num=m.rate.split('/')[0];
  const audio=r.audio.samples?decodeStereoPCM16(bag.open('edit-mix.wav','source-media').bytes).pcm.subarray(4*r.audio.samples[0],4*r.audio.samples[1]):null;
  if(audio)need(audio.length===4*(r.audio.samples[1]-r.audio.samples[0])&&audio.length>0,'exact original PCM does not cover screening range');
  const hashes=w.exactFrames.slice(lo,hi).map(x=>x.sha256RGB),tmp=mkdtempSync(join(tmpdir(),'auteur-screening-window-'));
  try{
    const src=join(tmp,'original.mov'),raw=join(tmp,'selected.rgb'),out=join(tmp,'screening.mov'),pcm=join(tmp,'selected.pcm');
    writeFileSync(src,bag.open('review.mov','review-video').bytes,{flag:'wx'});
    const keep='select=between(n\\,'+lo+'\\,'+(hi-1)+')';
    cmd('ffmpeg',[...head,...mov,'-noautorotate','-i',src,'-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf',keep,
      '-fps_mode','passthrough','-pix_fmt','rgb24','-c:v','rawvideo','-threads:v','1','-f','rawvideo',raw],'exact authorized source frame decode');
    need(statSync(raw).size===r.frames*width*height*3,'selected source lost or gained picture frames');
    if(audio)writeFileSync(pcm,audio,{flag:'wx'});
    // Only headerless inspected samples enter the new container. No source
    // tracks, container metadata, paths, attachments or edit sidecars to copy.
    cmd('ffmpeg',[...head,'-f','rawvideo','-pixel_format','rgb24','-video_size',width+'x'+height,'-framerate',m.rate,'-i',raw,
      ...(audio?['-f','s16le','-ar','48000','-ac','2','-i',pcm]:[]),'-map','0:v:0',
      ...(audio?['-map','1:a:0','-c:a','pcm_s16le']:['-an']),
      '-sn','-dn','-map_metadata','-1','-map_chapters','-1','-write_tmcd','0','-fps_mode','passthrough',
      '-c:v','png','-pix_fmt','rgb24','-threads:v','1','-video_track_timescale',num,'-movflags','write_colr','-f','mov',out],'new source-less screening encode');
    movColor(out,transfer);
    verifyTracks(out,!!audio);
    const shape=videoShape(out,m.rate,r.frames,[width,height],'screening output');
    need(shape.codec==='png'&&shape.pixelFormat==='rgb24'&&shape.transfer===wantedTransfer[transfer]&&shape.primaries==='bt709'&&
      bytesEqual(frameHashes(out,[width,height],'screening decoded picture'),hashes),'independent screening RGB, color, or exact frame count changed');
    const sound=audio?verifyAudio(out,audio,{sampleRate:48000,containerSamples:audio.length/4}):null;
    const product={'screening.mov':file(out,128<<20)};
    if(requestedCaptions){
      const f=join(tmp,'screening.vtt');writeFileSync(f,requestedCaptions.product,{flag:'wx'});
      verifyVtt(f,requestedCaptions.cues);product['screening.vtt']=requestedCaptions.product;
    }
    const proof={format:'auteur.screening-window-receipt/1',state:'verified-local-screening-copy',inputSha256:r.inputSha256,
      original:{archiveSha256:d.archiveSha256,packageKey:d.packageKey,edition:d.revision,reviewFrames:r.source},global:r.global,relative:r.relative,
      picture:{frames:r.frames,rate:m.rate,raster:[width,height],transfer,sourceRgbSha256:hashes},
      audio:sound?{...sound,originalSampleRange:r.audio.samples}:{mode:'omitted-no-audio-track'},
      captions:requestedCaptions?{mode:'whole-cues',originalMsRange:r.captions.milliseconds,cues:requestedCaptions.cues.map(({text,...x})=>x)}:{mode:'omitted-no-sidecar'},
      shareFiles:Object.entries(product).map(([name,b])=>({name,sha256:sha(b),bytes:b.length})),
      noSourceAssets:true,noEditorialLinks:true,noOriginalContainerCopied:true,approval:null,gameVerified:null,promoted:false,publishingAuthorized:false,scope:r.scope};
    return {proof:{...proof,sha256:witnessDigest(proof)},product};
  }finally{rmSync(tmp,{force:true,recursive:true});}
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-screening-window.mjs --spec screening.json --out NEW-directory | --verify EXISTING-directory');
  const cfg=resolve(args[1]),out=resolve(args[3]),mode=args[2],data=decodeReviewJSON(file(cfg,88<<10));
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new output directory required');
  const x=buildScreeningWindow(data,dirname(cfg));
  if(x.blocked){process.exitCode=2;process.stdout.write(bytes(x.blocked));return;}
  const proof=bytes(x.proof),share=join(out,'share'),names=Object.keys(x.product).sort(),local=join(out,'local-proof.json');
  if(mode==='--verify'){
    need(lstatSync(out).isDirectory()&&lstatSync(share).isDirectory()&&bytesEqual(readdirSync(out).sort(),['local-proof.json','share'])&&
      bytesEqual(readdirSync(share).sort(),names),'existing disclosure folder has unexpected assets');
    need(file(local,2<<20).equals(proof)&&names.every(n=>file(join(share,n),128<<20).equals(x.product[n])),'stored share outputs or local receipt differ from independent replay');
  }else{
    mkdirSync(out,{mode:0o700});
    try{
      mkdirSync(share,{mode:0o700});for(const [n,b] of Object.entries(x.product))writeFileSync(join(share,n),b,{mode:0o600,flag:'wx'});
      writeFileSync(local,proof,{mode:0o600,flag:'wx'});
    }catch(e){rmSync(out,{force:true,recursive:true});throw e;}
  }
  process.stdout.write(proof);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
