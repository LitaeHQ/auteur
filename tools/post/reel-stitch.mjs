#!/usr/bin/env node
// Assemble accepted chapter deliveries, preserving frames, PCM and editable tracks.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { tmpdir } from 'node:os';
import { install as makeReels } from '../../mcp/lang/modules/reel_stitch.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { reopenReviewDesk,videoShape,frameHashes,decodeShownPacket } from './reopen-review-bag.mjs';
import { movColor,verifyAudio } from './review-press.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { encodeStereoPCM16 } from './render-foley.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { decodeReviewJSON,sha,digest } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Reel Stitch: '+msg);};
const same=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const maxInput=160*1024*1024,maxMovie=124*1024*1024;
const tags={srgb:'iec61966-2-1',rec709:'bt709'};
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-8;

function exec(c,args,label){
  const r=spawnSync(c,args,{timeout:300000,maxBuffer:4<<20,windowsHide:true});
  need(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));return r.stdout;
}
function writeInside(root,rel,b){
  need(portablePath(rel),'unsupported output media/name');
  const p=join(root,...rel.split('/'));
  mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,b,{flag:'wx',mode:0o600});return p;
}
function timestamp(ms){
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+
    '.'+String(ms%1000).padStart(3,'0');
}
function readTime(s){
  const m=/^(\d\d):(\d\d):(\d\d)\.(\d\d\d)$/.exec(s);
  need(m,'invalid verified chapter subtitle clock');
  return 1000*(3600*Number(m[1])+60*Number(m[2])+Number(m[3]))+Number(m[4]);
}
function captions(part,bytes,proof,totalMS){
  if(!bytes)return [];
  need(bytes.length<=131072&&proof?.format==='auteur.review-press-captions/1'&&proof.sha256===sha(bytes),'caption artifact not bound');
  const native=bytes.toString('utf8').trimEnd().split('\n\n');
  need(native.shift()==='WEBVTT'&&native.length===proof.cues.length,'bad verified chapter subtitle count');
  return native.map((v,i)=>{
    const [id,time,...body]=v.split('\n'),t=/^(\S+) --> (\S+) (.+)$/.exec(time),c=proof.cues[i],text=body.join('\n');
    need(t&&id===c.id&&readTime(t[1])===c.startMs&&readTime(t[2])===c.endMs&&t[3]===c.settings&&
      sha(Buffer.from(text))===c.sha256EscapedText,'subtitle body/timing/settings differs from the accepted chapter');
    const start=part.offsetMs+c.startMs,end=part.offsetMs+c.endMs;
    need(int(start,0,totalMS-1)&&int(end,start+1,totalMS),'subtitle spills outside its authored programme clock');
    return {id:part.id+'-'+id,chapter:part.id,startMs:start,endMs:end,settings:c.settings,text,sha256EscapedText:c.sha256EscapedText};
  });
}
function verifyVTT(path,rows){
  const x=JSON.parse(exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','webvtt','-i',path,
    '-show_packets','-show_streams','-show_data','-show_entries','stream=codec_name,time_base:packet=pts,duration,size,data',
    '-of','json'],'programme subtitle reopen').toString('utf8'));
  need(x.streams?.length===1&&x.streams[0].codec_name==='webvtt'&&x.streams[0].time_base==='1/1000'&&x.packets?.length===rows.length,
    'assembled caption cue count or clock mismatch');
  for(const [i,p] of x.packets.entries()){
    const r=rows[i],tag=k=>decodeShownPacket(p.side_data_list?.find(x=>x.side_data_type===k)?.data).toString('utf8');
    need(p.pts===r.startMs&&p.duration===r.endMs-r.startMs&&tag('WebVTT ID')===r.id&&tag('WebVTT Settings')===r.settings&&
      sha(decodeShownPacket(p.data))===r.sha256EscapedText,'programme subtitle differs at '+r.id);
  }
}
function clip(c,part,sourceLoad,assets){
  const d=structuredClone(c),ref=d.media_references?.DEFAULT_MEDIA;
  need(ref?.OTIO_SCHEMA==='ExternalReference.1'&&portablePath(ref.target_url),'chapter contains a nonportable clip reference');
  const f=ref.target_url,b=sourceLoad(f),dest='reels/'+part.id+'/'+f;
  need(portablePath(dest)&&Buffer.isBuffer(b),'chapter media link cannot be made portable');
  if(assets.has(dest))need(sha(assets.get(dest))===sha(b),'chapter media paths collide');else assets.set(dest,b);
  ref.target_url=dest;d.name=part.id+': '+c.name;
  d.metadata={...d.metadata,auteurReel:{chapter:part.id,archiveSha256:part.sha256,packageKey:part.packageKey,
    originalClip:c.name,atFrame:part.atFrame}};
  return d;
}
const officialScript=String.raw`
import sys, json
from pathlib import Path
import opentimelineio as otio
f=Path(sys.argv[1])
t=otio.adapters.read_from_file(str(f))
rate=float(sys.argv[2])
def desc(c):
    ref=c.media_reference.target_url
    if not (f.parent/ref).is_file():
        raise ValueError("unresolved programme media link")
    r=c.range_in_parent()
    return [ref,r.start_time.rescaled_to(rate).value,r.duration.rescaled_to(rate).value,c.source_range.start_time.value]
v=t.video_tracks()
a=t.audio_tracks()
if len(v)!=1 or len(a)!=1:
    raise ValueError("expected actual video and audio tracks")
print(json.dumps(dict(version=otio.__version__,frames=t.duration().rescaled_to(rate).value,
    v=[desc(c) for c in v[0]],a=[desc(c) for c in a[0]],
    beats=[m.marked_range.start_time.rescaled_to(rate).value for m in v[0].markers])))
`;
function official(path,clock,tracks){
  const q=JSON.parse(exec(python(),['-c',officialScript,path,String(clock.fps)],'official programme OTIO open').toString('utf8'));
  function match(rows,track){
    let out=0;
    return rows?.length===track.children.length&&rows.every((r,i)=>{
      const c=track.children[i],d=c.source_range.duration,length=d.value*clock.fps/d.rate;
      const ok=r[0]===c.media_references.DEFAULT_MEDIA.target_url&&near(r[1],out)&&near(r[2],length)&&
        r[3]===c.source_range.start_time.value;
      out+=length;return ok;
    })&&near(out,clock.frames);
  }
  need(near(q.frames,clock.frames)&&match(q.v,tracks[0])&&match(q.a,tracks[1])&&
    same(q.beats,tracks[0].markers.map(m=>m.marked_range.start_time.value)),'reopened programme edit timing or media path differs');
  return {version:q.version,frames:q.frames,pictureLinks:q.v.length,audioLinks:q.a.length,cueMarkers:q.beats.length};
}

export function buildReelStitch(raw,load){
  const host=makeReels({GtaError:Error}),plan=host.globals.reelStitch.plan(raw),cfg=host.local(plan);
  need(typeof load==='function','need an explicit local chapter loader');
  const {clock,transfer}=cfg,[num,den]=clock.rate.split('/').map(Number),totalMS=Math.floor(clock.frames*den*1000/num);
  const work=mkdtempSync(join(tmpdir(),'auteur-reel-stitch-')),assets=new Map(),reads=new Map();
  let total=0,raster,baseOTIO;
  const frameList=[],rows=[],pcm=[],video=[],audio=[],markers=[],cues=[],sources=[];
  try{
    for(const [i,p] of cfg.chapters.entries()){
      let bytes=reads.get(p.file);
      if(!bytes){
        bytes=load(p.file,maxInput-total);
        need(Buffer.isBuffer(bytes)&&bytes.length>0&&total+bytes.length<=maxInput,'chapter archive input byte budget exceeded');
        reads.set(p.file,bytes);total+=bytes.length;
      }
      need(sha(bytes)===p.sha256,'chapter archive digest mismatch for '+p.id);
      const accepted=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256:p.sha256,packageKey:p.packageKey,
        requireSubtitles:cfg.requireSubtitles},bytes);
      const q=accepted.report,m=new Map(accepted.files),doc=decodeReviewJSON(m.get('edit.otio')),
        proof=decodeReviewJSON(m.get('technical-proof.json')),author=decodeReviewJSON(m.get('authoring.json'));
      need(q.checked.pictureFrames===p.frames&&q.checked.rationalRate===clock.rate&&author.authoredPlan.transfer===transfer,
        'verified chapter clock/count/transfer differs from the programme plan: '+p.id);
      if(!raster)raster=q.checked.raster;
      need(same(q.checked.raster,raster),'verified chapter raster differs: '+p.id);
      const w=decodeStereoPCM16(m.get('edit-mix.wav'));
      need(w.rate===48000&&w.frames===p.toSample-p.atSample,
        'chapter PCM does not fill the exact whole-sample join: '+p.id);
      if(i+1<cfg.chapters.length)need(proof.explicitTerminalSilenceSamples===0,'internal reel carries unsupported fractional tail');
      pcm.push(w.pcm);
      const hashes=proof.exactFrames.map(x=>x.sha256RGB);
      need(hashes.length===p.frames&&hashes.every(digest),'invalid verified chapter frame list');
      frameList.push(...hashes);
      const file='chapter-'+i+'.mov';
      writeInside(work,file,m.get('review.mov'));rows.push("file '"+file+"'");
      baseOTIO??=doc;
      const [v,s]=doc.tracks.children;
      for(const c of v.children)video.push(clip(c,p,k=>m.get(k),assets));
      for(const c of s.children)audio.push(clip(c,p,k=>m.get(k),assets));
      for(const c of v.markers){
        const x=structuredClone(c);
        x.name=p.id+': '+x.name;x.marked_range.start_time.value+=p.atFrame;
        x.metadata={...x.metadata,auteurReel:{chapter:p.id,chapterFrame:c.marked_range.start_time.value}};
        markers.push(x);
      }
      cues.push(...captions(p,m.get('captions.vtt'),m.has('caption-proof.json')?decodeReviewJSON(m.get('caption-proof.json')):null,totalMS));
      sources.push({id:p.id,archiveSha256:p.sha256,packageKey:p.packageKey,acceptedReviewSha256:proof.sha256,
        atFrame:p.atFrame,endFrame:p.endFrame,atSample:p.atSample,toSample:p.toSample,subtitleOffsetMs:p.offsetMs,
        originalGlobalFrame:doc.global_start_time.value,nativeClipCount:q.links.filter(x=>x.mode==='native').length,
        preparedClipCount:q.checked.preparedClips});
    }

    need(frameList.length===clock.frames&&cues.every((c,i)=>!i||c.startMs>=cues[i-1].endMs),'programme frames or subtitle seams overlap');
    const cat=Buffer.concat(pcm);
    need(cat.length===clock.containerSamples*4,'continuous PCM bytes do not span the promised programme');
    const wave=encodeStereoPCM16(cat,48000);
    const audioPath=writeInside(work,'programme.wav',wave),list=writeInside(work,'chapters.ffconcat',Buffer.from('ffconcat version 1.0\n'+rows.join('\n')+'\n'));
    const output=join(work,'programme.mov');
    exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-safe','1','-f','concat','-i',list,
      '-i',audioPath,'-map','0:v:0','-map','1:a:0','-map_metadata','-1','-map_chapters','-1',
      '-c:v','copy','-c:a','pcm_s16le','-video_track_timescale',String(num),'-movflags','+write_colr','-fflags','+bitexact',
      '-fs',String(maxMovie),'-f','mov',output],'lossless programme assembly');
    const movie=movColor(output,transfer),v=videoShape(output,clock.rate,clock.frames,raster,'assembled programme',576);
    need(v.codec==='png'&&v.pixelFormat==='rgb24'&&v.transfer===tags[transfer]&&v.primaries==='bt709'&&movie.length<=maxMovie,
      'assembled programme no longer has the exact intended lossless picture and color flags');
    const actual=frameHashes(output,raster,'independent programme RGB decode');
    need(same(actual,frameList),'programme changed, added or dropped RGB frames, or shifted a chapter seam');
    const sound=verifyAudio(output,cat,clock);

    const editable=structuredClone(baseOTIO);
    editable.name=cfg.title;editable.global_start_time.value=0;
    editable.metadata={auteur:{format:'auteur.reel-stitch/1',offline:true,draft:false,frameRate:clock.fps,
      frameCount:clock.frames,chapters:sources.map(({id,atFrame,endFrame,archiveSha256})=>({id,atFrame,endFrame,archiveSha256}))}};
    const tracks=editable.tracks.children;
    tracks[0].children=video;tracks[0].markers=markers;tracks[1].children=audio;
    const timeline=json(editable);
    let otio=null;
    if(cfg.requireOtio){
      const stage=join(work,'assembly');mkdirSync(stage,{mode:0o700});
      for(const [p,b] of assets)writeInside(stage,p,b);
      otio=official(writeInside(stage,'edit.otio',timeline),clock,tracks);
    }
    let sub=null;
    if(cues.length){
      sub=Buffer.from('WEBVTT\n\n'+cues.map(x=>x.id+'\n'+timestamp(x.startMs)+' --> '+timestamp(x.endMs)+' '+x.settings+
        '\n'+x.text+'\n\n').join(''));
      verifyVTT(writeInside(work,'programme.vtt',sub),cues);
    }
    const items=[['programme.mov','review-video',movie],['edit.otio','editorial-timeline',timeline],
      ['programme.wav','programme-mix',wave],...(sub?[['programme.vtt','subtitle-track',sub]]:[])];
    const artifactRefs=items.map(([path,role,b])=>({path,role,sha256:sha(b),bytes:b.length}));
    const pathRefs=[...assets.entries()].map(([path,b])=>({path,sha256:sha(b),bytes:b.length}));
    const report={format:'auteur.reel-stitch-proof/1',state:'verified-programme',title:cfg.title,revision:cfg.revision,
      clock,transfer,raster,sources,artifactRefs,editableMedia:pathRefs,
      frameListSha256:sha(Buffer.from(frameList.join('\n')+'\n')),pcmSha256:sound.sha256PCM,
      seams:sources.slice(1).map(s=>({chapter:s.id,outFrame:s.atFrame,outSample:s.atSample,
        beforeRGB:frameList[s.atFrame-1],afterRGB:frameList[s.atFrame]})),
      counts:{pictureFrames:actual.length,stereoSamples:sound.samples,sourceClips:video.length,audioClips:audio.length,cueMarkers:markers.length,
        subtitleCues:cues.length},verifiedByDecode:true,officialOpenTimelineIO:otio,transcriptVerified:null,editorPlaybackVerified:null,
      sourceSyncVerified:null,creativeApproved:null,gameVerified:null};
    const identity=sha(Buffer.from(stableReviewJSON(report)));
    return {report:{...report,programmeKey:identity},files:[...items.map(([p,,b])=>[p,b]),...assets.entries()]};
  }finally{rmSync(work,{recursive:true,force:true});}
}

function local(p,max){
  const a=realpathSync(p),s=statSync(a);
  need(s.isFile()&&s.size>0&&s.size<=max,'need explicit bounded local input');
  const b=readFileSync(a);need(b.length===s.size,'chapter was changed during read');return b;
}
function within(root,path){
  const s=relative(root,path);return Boolean(s&&s!=='..'&&!s.startsWith('..'+sep)&&!isAbsolute(s));
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/reel-stitch.mjs --spec programme.json --out new-programme-folder');
  const spec=realpathSync(args[1]),root=dirname(spec),out=resolve(args[3]),name=basename(out);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(out),'output must be a new local programme directory');
  const result=buildReelStitch(decodeReviewJSON(local(spec,32768)),(p,max)=>{
    const actual=realpathSync(resolve(root,p));
    need(within(root,actual),'chapter must stay inside the local manifest directory');
    return local(actual,max);
  });
  const dir=join(realpathSync(dirname(out)),name);
  mkdirSync(dir,{mode:0o700});
  for(const [p,b] of result.files)writeInside(dir,p,b);
  writeInside(dir,'programme-proof.json',json(result.report));
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
