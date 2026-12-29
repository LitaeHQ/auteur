#!/usr/bin/env node
// Recipient-side acceptance of real Review Press media; no packaging code is called.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { install as policy } from '../../mcp/lang/modules/review_desk.mjs';
import { install as editEngine } from '../../mcp/lang/modules/edit_time.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { probeVideo } from './conform-edit-picture.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,readReviewBag,sha,digest,requireThat as need,maxArchive } from './read-review-bag.mjs';

const formats={srgb:'iec61966-2-1',rec709:'bt709'};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const equal=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const bufJSON=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const mov=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const headers=['-hide_banner','-v','error','-nostdin'];
function proc(cmd,args,label){
  const r=spawnSync(cmd,args,{windowsHide:true,timeout:300000,maxBuffer:4*1024*1024});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,480));
  return r.stdout;
}
function unique(xs,label){
  need(xs.length===1,'expected one '+label);return xs[0];
}
function checkRate(s){
  need(typeof s==='string'&&/^[1-9]\d{0,6}\/[1-9]\d{0,5}$/.test(s),'invalid declared rational clock');
  return s.split('/').map(Number);
}
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
export function videoShape(file,rate,count,raster,label,decodedFrameLimit=360){
  const [a,b]=checkRate(rate),q=probeVideo(file,a/b,count,true,decodedFrameLimit),[n,d]=q.timeBase,[v,w]=q.frameRate;
  need(v*b===w*a&&q.firstTimestamp==='0'&&String(q.streamStart)==='0'&&
    /^\d{1,15}$/.test(String(q.streamDuration))&&BigInt(q.streamDuration)*BigInt(n)*BigInt(a)===BigInt(count)*BigInt(b)*BigInt(d)&&
    q.width===raster[0]&&q.height===raster[1],label+' exact picture clock or raster differs');
  return q;
}
export function frameHashes(file,raster,label,selection,encoding){
  const filters=selection?['-filter_threads','1','-vf',selection.map(n=>'eq(n\\,'+n+')').join('+').replace(/^/,'select=')+
    (encoding==='bt709-limited'?',scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+bitexact+full_chroma_int':'')]:[];
  const result=proc('ffmpeg',[...headers,...mov,'-noautorotate','-i',file,'-map','0:v:0','-an','-sn','-dn',...filters,
    '-fps_mode','passthrough','-pix_fmt','rgb24','-c:v','rawvideo','-threads:v','1','-f','framehash','-hash','sha256','pipe:1'],label);
  const bytes=raster[0]*raster[1]*3,s=result.toString('ascii');
  need(s.includes('#hash: SHA256')&&s.includes('#dimensions 0: '+raster.join('x')),'invalid independent RGB result');
  return s.split('\n').filter(l=>l.trim()&&!l.startsWith('#')).map(l=>{
    const f=l.split(',').map(x=>x.trim());
    need(f.length===6&&f[0]==='0'&&f[4]===String(bytes)&&digest(f[5]),'unexpected independent RGB frame hash');
    return f[5];
  });
}
function verifyReviewPicture(file,raster,rate,count,transfer,hashes,label){
  const q=videoShape(file,rate,count,raster,label);
  need(q.codec==='png'&&q.pixelFormat==='rgb24'&&q.transfer===formats[transfer]&&q.primaries==='bt709',
    label+' lost exact lossless RGB or color signaling');
  need(equal(frameHashes(file,raster,label+' re-decode'),hashes),label+' re-decoded frames differ');
}
export function sourceCheck(q,encoding,transfer){
  const unknown=x=>[null,'unknown','unspecified','reserved'].includes(x);
  const rgb=encoding==='full-rgb';
  need(rgb?['rgb24','bgr24','gbrp'].includes(q.pixelFormat):encoding==='bt709-limited'&&transfer==='rec709'&&
    ['yuv420p','yuv422p','yuv444p'].includes(q.pixelFormat),'source encoding differs from the declared one');
  const ok=([t,p,m,r],stream)=>rgb?(t===formats[transfer]||unknown(t))&&(p==='bt709'||unknown(p))&&
    (m==='gbr'||m==='rgb'||unknown(m))&&(r==='pc'||unknown(r)):
    (t==='bt709'||!stream&&unknown(t))&&(p==='bt709'||!stream&&unknown(p))&&
    (m==='bt709'||!stream&&unknown(m))&&(r==='tv'||!stream&&unknown(r));
  need(ok([q.transfer,q.primaries,q.matrix,q.range],true)&&q.frameColors.every(row=>ok(row,false)),
    'archived source color signaling disagrees with authoring');
}
function checkPCM(file,wave,declared){
  const n=wave.frames;
  const r=JSON.parse(proc('ffprobe',['-v','error',...mov,'-select_streams','a','-show_packets','-show_streams',
    '-show_entries','stream=codec_name,channels,sample_rate,time_base,start_pts,duration_ts:packet=pts,duration',
    '-of','json',file],'movie PCM packet reopen').toString('utf8'));
  const s=unique(r.streams,'PCM track');
  need(s.codec_name==='pcm_s16le'&&s.channels===2&&Number(s.sample_rate)===48000&&s.time_base==='1/48000'&&
    s.start_pts===0&&s.duration_ts===n&&Array.isArray(r.packets)&&r.packets.length>0&&r.packets.length<=3000&&
    declared.packets===r.packets.length,'movie PCM stream clock/count mismatch');
  let at=0;
  for(const p of r.packets){
    need(p.pts===at&&int(p.duration,1,n),'movie PCM packet gap or overlap at '+at);at+=p.duration;
  }
  need(at===n,'PCM packets do not cover the picture clock');
  const decoded=proc('ffmpeg',[...headers,...mov,'-i',file,'-map','0:a:0','-vn','-sn','-dn','-c:a','pcm_s16le','-f','s16le','pipe:1'],
    'movie PCM decode');
  need(decoded.equals(wave.pcm)&&sha(decoded)===declared.sha256PCM,'decoded review PCM does not match the archived edit mix');
  return sha(decoded);
}
function range(o,start,startRate,duration,durationRate=startRate){
  return o?.OTIO_SCHEMA==='TimeRange.1'&&o.start_time?.OTIO_SCHEMA==='RationalTime.1'&&
    o.duration?.OTIO_SCHEMA==='RationalTime.1'&&o.start_time.value===start&&o.duration.value===duration&&
    near(o.start_time.rate,startRate)&&near(o.duration.rate,durationRate);
}
function clipLink(clip,target,label){
  const refs=clip?.media_references,ref=refs?.DEFAULT_MEDIA;
  need(clip?.OTIO_SCHEMA==='Clip.2'&&clip.enabled===true&&Array.isArray(clip.effects)&&clip.effects.length===0&&
    clip.active_media_reference_key==='DEFAULT_MEDIA'&&Object.keys(refs??{}).length===1&&ref?.OTIO_SCHEMA==='ExternalReference.1'&&
    portablePath(ref.target_url)&&ref.target_url===target,label+' does not reopen with the exact portable media link');
  return ref;
}
function auditTimeline(ot,clock,tracks,l,model,origin){
  const fps=clock.fps;
  need(ot.OTIO_SCHEMA==='Timeline.1'&&ot.metadata?.auteur?.draft===false&&near(ot.metadata.auteur.frameRate,fps)&&
    ot.metadata.auteur.frameCount===clock.frames&&ot.global_start_time?.OTIO_SCHEMA==='RationalTime.1'&&
    near(ot.global_start_time.rate,fps)&&ot.global_start_time.value===origin,
    'timeline identity, declared duration or global start mismatch');
  need(ot.tracks?.OTIO_SCHEMA==='Stack.1'&&Array.isArray(ot.tracks.children)&&ot.tracks.children.length===2,'invalid editor track structure');
  const [v,a]=ot.tracks.children;
  need(v?.OTIO_SCHEMA==='Track.1'&&v.kind==='Video'&&v.source_range===null&&v.enabled===true&&
    Array.isArray(v.effects)&&v.effects.length===0&&Array.isArray(v.children)&&v.children.length===tracks.length,
    'picture editor track does not match the independently mapped edit');
  const links=[];
  for(const [i,t] of tracks.entries()){
    const clip=v.children[i],m=t.segment,label='editor trim '+m.id,ref=clipLink(clip,t.path,label);
    const meta=clip.metadata?.auteur;
    need(clip.name===m.id&&meta.id===m.id&&meta.source===m.source&&equal(meta.sourceRange,m.sourceRange)&&
      meta.atFrame===m.atFrame&&meta.endFrame===m.endFrame&&meta.mode===t.mode&&meta.planKey===t.planKey,
      label+' metadata disagrees with the source map');
    need(range(clip.source_range,t.start,t.rate,t.frames)&&range(ref.available_range,0,t.rate,t.available)&&
      t.start>=0&&t.start+t.frames<=t.available,label+' is shifted, clipped or outside the checked media');
    links.push({clip:m.id,target:t.path,startFrame:t.start,frames:t.frames,rate:t.rate,mode:t.mode});
  }
  need(Array.isArray(v.markers)&&v.markers.length===model.beats.length&&v.markers.every((x,i)=>{
    const b=model.beats[i];
    return x.OTIO_SCHEMA==='Marker.2'&&x.name===b.id&&range(x.marked_range,b.atFrame,fps,0)&&
      equal(x.metadata?.auteur,{segment:b.segment,source:b.source,sourceFrame:b.sourceFrame});
  }), 'timeline cue markers disagree with the authored cut');
  need(a?.OTIO_SCHEMA==='Track.1'&&a.kind==='Audio'&&a.source_range===null&&a.enabled===true&&
    Array.isArray(a.effects)&&a.effects.length===0&&Array.isArray(a.children)&&a.children.length===1,
    'missing exact edit mix track');
  const q=a.children[0],ref=clipLink(q,'edit-mix.wav','mix');
  need(range(q.source_range,0,48000,clock.frames,fps)&&range(ref.available_range,0,48000,clock.containerSamples),
    'audio relink range disagrees with picture');
  const tl=unique(l.g.timelines,'graph timeline');
  const wanted=[...new Set(['edit-mix.wav',...links.map(x=>x.target)])].map(x=>l.byPath.get(x)?.id).sort();
  need(tl.id===l.byPath.get('edit.otio')?.id&&Array.isArray(tl.media)&&equal([...tl.media].sort(),wanted)&&
    wanted.every(x=>l.byPath.get('edit.otio').dependsOn.includes(x)),'graph and actual editor destinations disagree');
  return links;
}

const otioChecker=String.raw`
import json, sys
from pathlib import Path
import opentimelineio as otio
src=Path(sys.argv[1])
t=otio.adapters.read_from_file(str(src))
v=t.video_tracks()
a=t.audio_tracks()
if len(v)!=1 or len(a)!=1 or len(a[0])!=1:
    raise ValueError("unexpected actual OTIO track structure")
for clip in list(v[0])+list(a[0]):
    if not (src.parent/clip.media_reference.target_url).is_file():
        raise ValueError("unresolved actual OTIO relink")
print(json.dumps({
 "version":otio.__version__,"targets":[c.media_reference.target_url for c in v[0]],
 "audio":a[0][0].media_reference.target_url,
 "frames":t.duration().rescaled_to(float(sys.argv[2])).value
}))
`;
function officialOTIO(file,clock,links){
  const q=JSON.parse(proc(python(),['-c',otioChecker,file,String(clock.fps)],'official OpenTimelineIO reopen').toString('utf8'));
  need(equal(q.targets,links.map(x=>x.target))&&q.audio==='edit-mix.wav'&&near(q.frames,clock.frames),
    'official OTIO reopen observed different relative links or duration');
  return {version:q.version,openedTracks:2,relinkedClips:q.targets.length+1};
}
export function decodeShownPacket(d){
  let at=0;
  need(typeof d==='string','decoded subtitle packet missing opaque bytes');
  const parts=d.trimEnd().split('\n').filter(Boolean).map(s=>{
    const m=/^([a-f0-9]{8}): (.+)$/.exec(s);
    need(m&&parseInt(m[1],16)===at,'bad subtitle packet dump');
    const h=m[2].split(/\s{2,}/,1)[0].replaceAll(' ','');
    need(/^(?:[a-f0-9]{2})+$/.test(h),'bad subtitle hex');
    at+=h.length/2;return Buffer.from(h,'hex');
  });
  return Buffer.concat(parts);
}
function auditCaptions(bag,working,proof,review,author,expected){
  const present=bag.byPath.has('captions.vtt');
  need(!expected||present,'required subtitles are missing from review delivery');
  need(present===bag.byPath.has('caption-proof.json'),'caption proof or sidecar is missing');
  if(!present)return null;
  const v=bag.open('captions.vtt','subtitle-track'),c=bag.open('caption-proof.json','technical-receipt');
  const q=decodeReviewJSON(c.bytes);
  const [num,den]=checkRate(proof.clock.rate);
  need(v.entry.evidence===c.entry.id&&q.format==='auteur.review-press-captions/1'&&q.state==='verified-vtt-sidecar'&&
    q.sha256===v.entry.sha256&&q.bytes===v.bytes.length&&q.packageKey===proof.packageKey&&
    q.reviewSha256===review.entry.sha256&&q.authoringSha256===author.entry.sha256&&q.rendered===null&&q.transcriptVerified===null&&
    q.reviewEndMs===Math.floor(proof.clock.frames*den*1000/num)&&int(q.cues?.length,1,24),'caption receipt does not bind this verified cut');
  const r=JSON.parse(proc('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','webvtt','-i',working,
    '-show_packets','-show_streams','-show_data','-show_entries','stream=codec_name,time_base:packet=pts,duration,size,data',
    '-of','json'],'WebVTT reopen').toString('utf8'));
  const s=unique(r.streams,'subtitle stream');
  need(s.codec_name==='webvtt'&&s.time_base==='1/1000'&&r.packets?.length===q.cues.length,'decoded WebVTT clock/cue count mismatch');
  let end=0;
  for(const [i,p] of r.packets.entries()){
    const e=q.cues[i],raw=p.side_data_list??[],tag=k=>decodeShownPacket(raw.find(x=>x.side_data_type===k)?.data).toString('utf8');
    need(int(e.startMs,end,q.reviewEndMs-1)&&int(e.endMs,e.startMs+1,q.reviewEndMs)&&
      p.pts===e.startMs&&p.duration===e.endMs-e.startMs&&tag('WebVTT ID')===e.id&&
      tag('WebVTT Settings')===e.settings&&sha(decodeShownPacket(p.data))===e.sha256EscapedText,'subtitle cue changed at '+e.id);
    end=e.endMs;
  }
  return {path:'captions.vtt',sha256:v.entry.sha256,cues:q.cues.length,rendered:null,transcriptVerified:null};
}

export function reopenReviewDesk(spec,bytes){
  const host=policy({GtaError:Error}),plan=host.globals.reviewDesk.plan(spec),options=host.local(plan);
  const bag=readReviewBag(bytes,options.archiveSha256);
  const evidence=bag.open('technical-proof.json','technical-receipt'),review=bag.open('review.mov','review-video'),
    author=bag.open('authoring.json','production-notes'),timeline=bag.open('edit.otio','editorial-timeline'),
    mix=bag.open('edit-mix.wav','source-media');
  const q=decodeReviewJSON(evidence.bytes),a=decodeReviewJSON(author.bytes),ot=decodeReviewJSON(timeline.bytes);
  const c=q.clock,meta=a.authoredPlan,auth=meta?.turnover;
  need(q.format==='auteur.review-press-verification/1'&&q.state==='verified-media'&&q.gameVerified===null&&q.mediaVerified===true&&
    q.sourceSyncVerified===null&&q.renderAppearanceVerified===null&&a.format==='auteur.review-press-authoring/1'&&
    review.entry.evidence===evidence.entry.id&&q.sha256===review.entry.sha256&&q.bytes===review.bytes.length&&
    q.authoring?.sha256===author.entry.sha256&&q.timeline?.sha256===timeline.entry.sha256&&q.editMix?.sha256===mix.entry.sha256&&
    q.timeline?.path==='edit.otio'&&q.editMix?.path==='edit-mix.wav'&&
    digest(q.packageKey)&&q.packageKey===a.packageKey&&(!options.packageKey||q.packageKey===options.packageKey)&&
    q.packageKey===sha(Buffer.from(stableReviewJSON(meta)))&&meta.revision===bag.g.revision&&auth.name===bag.g.title,
    'review artifacts are not bound to the exact authored delivery');
  const graphProof=bag.g.evidence.find(x=>x.entry===review.entry.id);
  need(graphProof?.claim==='decoded-review-frame-and-PCM-closure'&&Array.isArray(q.inputSha256)&&
    equal(graphProof.boundInputSha256,q.inputSha256)&&q.inputSha256.includes(author.entry.sha256)&&
    q.inputSha256.includes(mix.entry.sha256),'review has missing digest-bound inputs');
  const [num,den]=checkRate(c?.rate),fps=num/den,step=f=>Math.round(f*den*48000/num);
  need(near(fps,c.fps)&&c.rate===meta.rate&&Object.hasOwn(formats,meta.transfer)&&c.sampleRate===48000&&int(c.frames,2,192)&&
    c.frames*den<=num*6&&c.contentSamples===step(c.frames)&&c.containerSamples===Math.ceil(c.frames*den*48000/num)&&
    q.explicitTerminalSilenceSamples===c.containerSamples-c.contentSamples&&
    Array.isArray(q.exactFrames)&&q.exactFrames.length===c.frames&&int(q.shots?.length,1,8)&&int(a.sources?.length,1,8)&&
    Array.isArray(q.derivatives)&&q.derivatives.length<=8&&
    q.picture?.frames===c.frames&&q.picture.rate===c.rate&&q.picture.primaries==='bt709'&&q.picture.transfer===formats[meta.transfer]&&
    q.sound?.sampleRate===48000&&q.sound.channels===2&&q.sound.samples===c.containerSamples,
    'review version, counts, rational clock or scope not supported');
  const raster=[q.picture.width,q.picture.height];
  need(int(raster[0],16,960)&&int(raster[1],16,540),'unsupported reopened raster');
  const {editTime}=editEngine({GtaError:Error}).globals,p=editTime.plan(auth.edit);
  need(p.state==='planned'&&p.outputFrames===c.frames&&near(p.fps,fps)&&p.segments.length===q.shots.length,'cannot independently reconstruct authored edit');
  const allRows=[];
  for(let f=0;f<c.frames;f+=12){
    const sample=editTime.sample(p,Array.from({length:Math.min(12,c.frames-f)},(_,i)=>f+i)).rows;
    allRows.push(...sample);
  }
  const sources=new Map();
  for(const s of a.sources){
    need(s&&Object.hasOwn(auth.edit.sources,s.id)&&!sources.has(s.id)&&s.picture?.role==='source-media'&&
      portablePath(s.picture.path)&&s.picture.path.startsWith('takes/')&&int(s.picture.sourceFrame0,0,2160000)&&
      int(s.picture.frames,1,360)&&s.picture.sourceFrame0+s.picture.frames<=auth.edit.sources[s.id].frames,
      'invalid archived source binding');
    const f=bag.open(s.picture.path,'source-media');
    need(f.entry.sha256===s.picture.sha256&&f.bytes.length===s.picture.bytes&&q.inputSha256.includes(f.entry.sha256),
      'original picture source hash/size is not bound to review');
    sources.set(s.id,s);
    const moving=p.segments.some(seg=>seg.source===s.id&&seg.kind!=='freeze');
    need(moving===Object.hasOwn(s,'sound'),'archived source sound availability disagrees with authored moving cuts');
    if(moving){
      const sound=bag.open(s.sound.path,'source-media'),d=decodeStereoPCM16(sound.bytes);
      need(portablePath(s.sound.path)&&s.sound.path.startsWith('takes/')&&sound.entry.sha256===s.sound.sha256&&
        sound.bytes.length===s.sound.bytes&&d.rate===48000&&s.sound.sampleRate===48000&&d.frames===s.sound.samples&&
        int(s.sound.firstSample,-2100000,104000000000)&&Number.isFinite(s.sound.gainDb)&&s.sound.gainDb>=-60&&s.sound.gainDb<=0&&
        author.entry.dependsOn.includes(sound.entry.id),'archived source sound format or authored sample origin not bound');
    }
  }
  need(sources.size===new Set(p.segments.map(x=>x.source)).size&&p.segments.every(s=>sources.has(s.source)),
    'authored source coverage has missing or extra takes');
  const bySource=new Map();
  const hashes=allRows.map((x,i)=>{
    const r=q.exactFrames[i],pic=sources.get(x.source).picture,fileFrame=x.frames[0]-pic.sourceFrame0;
    need(r&&r.outFrame===i&&r.segment===x.segment&&r.source===x.source&&r.sourceFrame===x.frames[0]&&
      int(fileFrame,0,pic.frames-1)&&r.fileFrame===fileFrame&&equal(r.pcm,[step(i),step(i+1)])&&digest(r.sha256RGB),
      'receipt does not match independently mapped frame/sample owner '+i);
    if(!bySource.has(x.source))bySource.set(x.source,new Map());
    const m=bySource.get(x.source);
    need(!m.has(fileFrame)||m.get(fileFrame)===r.sha256RGB,'same preserved source frame claims different bytes');
    m.set(fileFrame,r.sha256RGB);
    return r.sha256RGB;
  });
  need(q.picture.frameListSha256===sha(Buffer.from(hashes.join('\n')+'\n')),'review frame list checksum mismatch');

  const tracks=[];
  for(const [i,seg] of p.segments.entries()){
    const s=q.shots[i],n=seg.endFrame-seg.atFrame,src=sources.get(seg.source).picture,[sn,sd]=checkRate(src.rate),sf=sn/sd;
    need(s&&s.id===seg.id&&s.source===seg.source&&s.atFrame===seg.atFrame&&s.endFrame===seg.endFrame&&
      equal(s.sourceRange,seg.sourceRange)&&digest(s.planKey)&&near(sf,auth.edit.sources[seg.source].fps)&&
      ['native','retime','hold'].includes(s.mode)&&(s.mode==='hold')===(seg.kind==='freeze'),
      'archived shot metadata disagrees with independently mapped edit');
    if(s.mode==='native'){
      const scale=sf/fps,start=seg.sourceRange[0]-src.sourceFrame0,len=seg.sourceRange[1]-seg.sourceRange[0];
      need(Number.isSafeInteger(start)&&Number.isSafeInteger(len)&&near(len,n*scale)&&
        allRows.slice(seg.atFrame,seg.endFrame).every((x,j)=>near(x.sourceFrame,seg.sourceRange[0]+j*scale)),
        'native editorial trim conceals a retime');
      tracks.push({segment:seg,path:src.path,start,rate:sf,frames:len,available:src.frames,mode:s.mode,planKey:s.planKey});
    }else{
      const k=unique(q.derivatives.filter(x=>x.segment===s.id),'prepared shot '+s.id);
      const f=bag.open(k.path,'source-media');
      need(portablePath(k.path)&&k.path.startsWith('prepared/')&&k.sha256===f.entry.sha256&&k.bytes===f.bytes.length&&
        k.frames===n&&k.rate===c.rate&&k.width===raster[0]&&k.height===raster[1]&&k.planKey===s.planKey&&
        k.frameListSha256===sha(Buffer.from(hashes.slice(seg.atFrame,seg.endFrame).join('\n')+'\n')),
        'prepared editorial trim lacks exact matching media evidence');
      tracks.push({segment:seg,path:k.path,start:0,rate:fps,frames:n,available:n,mode:s.mode,planKey:s.planKey});
    }
  }
  need(tracks.filter(x=>x.mode!=='native').length===q.derivatives.length,'extra or unmatched prepared trims');
  const links=auditTimeline(ot,c,tracks,bag,p,auth.globalStartFrame??0);
  const audio=decodeStereoPCM16(mix.bytes);
  need(audio.rate===48000&&audio.frames===c.containerSamples,'invalid archived edit mix');
  for(const s of p.segments.filter(k=>k.kind==='freeze')){
    need(audio.pcm.subarray(4*step(s.atFrame),4*step(s.endFrame)).every(x=>x===0),
      'authored picture hold does not reopen as exact silence');
  }
  need(audio.pcm.subarray(4*c.contentSamples).every(x=>x===0),'tail padding is not explicit PCM silence');

  const camera=bag.byPath.has('camera-handoff.json');
  need(camera===Boolean(meta.camera)&&(!options.requireCameraHandoff||camera),'required camera provenance is absent');
  if(camera){
    const f=bag.open('camera-handoff.json','production-notes'),cam=decodeReviewJSON(f.bytes),k=meta.camera;
    need(k.manifestSha256===f.entry.sha256&&q.camera?.manifestSha256===k.manifestSha256&&
      cam.format==='auteur.camera-editorial/1'&&cam.packageKey===k.upstreamPackageKey&&cam.visualConfirmed===null&&
      equal(cam.turnover?.edit,auth.edit)&&equal(k.raster,raster)&&cam.formats?.some(x=>x.id===k.deliveryFormat&&equal(x.raster,raster)),
      'archived camera handoff mismatches verified editorial layout');
  }

  const staging=mkdtempSync(join(tmpdir(),'auteur-review-desk-'));
  let pcmHash,openTimelineIO,subtitles,decodedSourceFrames=0;
  const filenames=new Map();
  function stage(rel){
    if(filenames.has(rel))return filenames.get(rel);
    const b=bag.open(rel).bytes,f=join(staging,...rel.split('/'));
    mkdirSync(dirname(f),{recursive:true,mode:0o700});writeFileSync(f,b,{flag:'wx',mode:0o600});
    filenames.set(rel,f);return f;
  }
  try{
    for(const [s,chosen] of bySource){
      const src=sources.get(s).picture;
      const file=stage(src.path),indices=[...chosen.keys()].sort((x,y)=>x-y);
      const fmt=videoShape(file,src.rate,src.frames,raster,'original '+s);
      sourceCheck(fmt,src.encoding,meta.transfer);
      need(equal(frameHashes(file,raster,'original '+s+' selected frames',indices,src.encoding),indices.map(i=>chosen.get(i))),
        'original source picture does not contain its declared selected frames: '+s);
      decodedSourceFrames+=indices.length;
    }
    const movie=stage('review.mov');
    verifyReviewPicture(movie,raster,c.rate,c.frames,meta.transfer,hashes,'review movie');
    for(const k of tracks.filter(x=>x.mode!=='native')){
      verifyReviewPicture(stage(k.path),raster,c.rate,k.frames,meta.transfer,
        hashes.slice(k.segment.atFrame,k.segment.endFrame),'prepared '+k.segment.id);
    }
    pcmHash=checkPCM(movie,audio,q.sound);
    subtitles=auditCaptions(bag,bag.byPath.has('captions.vtt')?stage('captions.vtt'):null,q,review,author,options.requireSubtitles);
    if(options.requireOtio){
      stage('edit-mix.wav');for(const t of tracks)stage(t.path);
      openTimelineIO=officialOTIO(stage('edit.otio'),c,links);
    }else openTimelineIO=null;
  }finally{rmSync(staging,{recursive:true,force:true});}
  const artifactRefs=['review.mov','edit.otio','edit-mix.wav',...(subtitles?['captions.vtt']:[])].map(k=>{
    const x=bag.open(k);return {role:x.entry.role,path:k,sha256:x.entry.sha256,bytes:x.bytes.length};
  });
  const result={format:'auteur.review-desk-acceptance/1',state:'accepted',archiveSha256:options.archiveSha256,
    title:bag.g.title,revision:bag.g.revision,packageKey:q.packageKey,archiveBytes:bag.archiveBytes,payloadBytes:bag.payloadBytes,
    verifiedFiles:bag.payload.length,checked:{pictureFrames:c.frames,decodedSourceFrames,preparedClips:q.derivatives.length,
      stereoSamples:c.containerSamples,raster,rationalRate:c.rate,pcmSha256:pcmHash,
      timelineRangesVerified:true,openTimelineIO,subtitles,cameraHandoffVerified:camera},
    links,artifactRefs,independentDecode:true,creativeApproved:null,sourceSyncVerified:null,editorPlaybackVerified:null,gameVerified:null};
  return {report:result,files:bag.payload.map(k=>[k,bag.open(k).bytes])};
}
function readLocal(file,max){
  const p=realpathSync(file),s=statSync(p);
  need(s.isFile()&&s.size>0&&s.size<=max,'need a bounded explicit local input file');
  const b=readFileSync(p);need(b.length===s.size,'input changed while reading');return b;
}
function publish(out,product){
  const dest=resolve(out),name=basename(dest);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(dest),'output must be a fresh simple local directory');
  const parent=realpathSync(dirname(dest)),target=join(parent,name);
  mkdirSync(target,{mode:0o700}); // exclusive even if the earlier existence check races
  for(const [name,b] of product.files){
    const p=join(target,'media',...name.split('/'));
    mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,b,{flag:'wx',mode:0o600});
  }
  writeFileSync(join(target,'acceptance.json'),bufJSON(product.report),{flag:'wx',mode:0o600});
}
function main(args){
  need((args.length===4||args.length===6)&&args[0]==='--spec'&&args[2]==='--in'&&(args.length===4||args[4]==='--out'),
    'usage: node tools/post/reopen-review-bag.mjs --spec acceptance.json --in review.tar [--out new-review-folder]');
  const r=reopenReviewDesk(decodeReviewJSON(readLocal(args[1],32768)),readLocal(args[3],maxArchive));
  if(args.length===6)publish(args[5],r);
  process.stdout.write(JSON.stringify({...r.report,materialized:args.length===6,
    open:args.length===6?{movie:'media/review.mov',editable:'media/edit.otio',
      ...(r.report.checked.subtitles?{subtitles:'media/captions.vtt'}:{})}:null},null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
