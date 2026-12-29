#!/usr/bin/env node
// Finish a bounded, local reviewed edit. The only persisted output is a verified BagIt archive.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync,mkdtempSync,openSync,readFileSync,readSync,realpathSync,rmSync,statSync,writeFileSync,writeSync } from 'node:fs';
import { dirname,isAbsolute,join,relative,resolve,sep } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { install,stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { exportEditorialOtio } from '../export/export-edit-otio.mjs';
import { planPictureConform,probeVideo } from './conform-edit-picture.mjs';
import { conformEditAudio } from './conform-edit-audio.mjs';
import { decodeStereoPCM16 } from './mux-proxy-preview.mjs';
import { encodeStereoPCM16 } from './render-foley.mjs';
import { packDeliveryBag } from './pack-delivery-bag.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { install as makeSubtitles } from '../../mcp/lang/modules/subtitle_layout.mjs';

const check=(x,msg)=>{if(!x)throw new Error('Review Press: '+msg);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,allowed)=>record(x)&&Object.keys(x).every(k=>allowed.includes(k));
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const byteBudget=72*1024*1024,outputBudget=124*1024*1024;
const movRead=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const digit=(i,n)=>String(i).padStart(n,'0');
const ffbase=['-hide_banner','-v','error','-nostdin'];
const explicitUnknown=x=>x===null||x==='unknown'||x==='unspecified'||x==='reserved';
const rgbFormats=new Set(['rgb24','bgr24','gbrp']);
const yuvFormats=new Set(['yuv420p','yuv422p','yuv444p']);
const rgbTag=x=>x==='gbr'||x==='rgb';
const transferCode={srgb:'iec61966-2-1',rec709:'bt709'};

function proc(command,args,label,{maxBuffer=4*1024*1024}={}){
  const r=spawnSync(command,args,{maxBuffer,timeout:300000,windowsHide:true});
  check(!r.error&&r.status===0,label+' failed: '+String(r.error??r.stderr??'').trim().slice(0,600));
  return r.stdout;
}
function bounded(x,msg,min,max){check(int(x,min,max),msg);}
function inside(root,target){
  const r=relative(root,target);
  return Boolean(r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r));
}
function requireAsset(x,allowed,extension){
  check(keys(x,allowed)&&portablePath(x.file)&&extension.test(x.file)&&digest(x.sha256),'need bounded explicit local '+extension+' source and SHA-256');
}
function bytesFile(p,max,label){
  const a=statSync(p);check(a.isFile()&&a.size>0&&a.size<=max,label+' file exceeds the byte budget');
  const buf=readFileSync(p);check(buf.length===a.size,label+' changed while reading');return buf;
}
function colors(q,encoding,transfer){
  const tag=transferCode[transfer];
  const rgb=encoding==='full-rgb';
  check(rgb?rgbFormats.has(q.pixelFormat):yuvFormats.has(q.pixelFormat)&&transfer==='rec709',
    'encoding disagrees with raster pixel format: '+q.pixelFormat);
  const knownColor=([t,p,m,r],stream)=> {
    if(rgb)return (t===tag||explicitUnknown(t))&&(p==='bt709'||explicitUnknown(p))&&(rgbTag(m)||explicitUnknown(m))&&
      (r==='pc'||explicitUnknown(r));
    return (t==='bt709'||!stream&&explicitUnknown(t))&&(p==='bt709'||!stream&&explicitUnknown(p))&&
      (m==='bt709'||!stream&&explicitUnknown(m))&&(r==='tv'||!stream&&explicitUnknown(r));
  };
  check(knownColor([q.transfer,q.primaries,q.matrix,q.range],true)&&q.frameColors.every(row=>knownColor(row,false)),
    'undeclared or conflicting matrix, transfer, primaries or range; expected '+encoding+' '+transfer);
}
function exactClock(q,num,den,n,label){
  const [tbNum,tbDen]=q.timeBase,rate=q.frameRate;
  check(q.firstTimestamp==='0'&&String(q.streamStart)==='0'&&BigInt(rate[0])*BigInt(den)===BigInt(rate[1])*BigInt(num),
    label+' does not start exactly at time zero with its declared rational rate');
  check(/^\d{1,15}$/.test(String(q.streamDuration))&&BigInt(q.streamDuration)*BigInt(tbNum)*BigInt(num)===
    BigInt(n)*BigInt(den)*BigInt(tbDen),label+' duration is not its exact frame count');
}
function select(indices){
  const runs=[];
  for(const n of indices){
    if(runs.at(-1)?.[1]===n-1)runs.at(-1)[1]=n;else runs.push([n,n]);
  }
  return runs.map(([a,b])=>a===b?'eq(n\\,'+a+')':'between(n\\,'+a+'\\,'+b+')').join('+');
}
function selection(src,out,frames,size,encoding){
  const explicit=encoding==='bt709-limited';
  // A declared/tagged BT.709 matrix and limited range are converted to full RGB
  // with no look transform. For RGB inputs never let a scale filter infer levels.
  const transform='select='+select(frames)+(explicit?',scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+bitexact+full_chroma_int':'');
  proc('ffmpeg',[...ffbase,'-threads','1',...movRead,'-noautorotate','-i',src,'-map','0:v:0','-an','-sn','-dn',
    '-filter_threads','1','-vf',transform,'-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo',out],
    'source RGB decode');
  check(statSync(out).size===size*frames.length,'decoder lost or added selected RGB frames');
}
export function movColor(path,which){
  // The QuickTime muxer can put unspecified 2/2/0 in nclc for PNG samples, despite
  // explicit color options. Set only this fixed-size metadata atom created by our
  // own muxer and verify the resulting stream with an independent decode below.
  const b=bytesFile(path,outputBudget,'lossless MOV');
  function atoms(a,z){
    const out=[];
    while(a<z){
      check(a+8<=z,'short scoped movie atom');
      const n=b.readUInt32BE(a),k=b.toString('latin1',a+4,a+8);
      check(n>=8&&a+n<=z&&out.length<512,'invalid movie atom envelope');
      out.push({k,p:a+8,z:a+n});a+=n;
    }
    return out;
  }
  function one(xs,k){
    const matches=xs.filter(x=>x.k===k);
    check(matches.length===1,'expected one scoped '+k+' atom in authored movie');
    return matches[0];
  }
  const children=x=>atoms(x.p,x.z);
  const mouse=one(atoms(0,b.length),'moov');
  const videos=[];
  for(const track of children(mouse).filter(x=>x.k==='trak')){
    const mdia=one(children(track),'mdia'),sub=children(mdia),hdlr=one(sub,'hdlr');
    if(hdlr.z>=hdlr.p+12&&b.toString('ascii',hdlr.p+8,hdlr.p+12)==='vide')videos.push(sub);
  }
  check(videos.length===1,'expected one actual MOV video track');
  const stsd=one(children(one(children(one(videos[0],'minf')),'stbl')),'stsd');
  check(stsd.z>=stsd.p+8&&b.readUInt32BE(stsd.p+4)===1,'need one video sample description');
  const png=one(atoms(stsd.p+8,stsd.z),'png ');
  check(png.z>=png.p+78,'short PNG visual sample description');
  const colr=one(atoms(png.p+78,png.z),'colr');
  check(colr.z-colr.p===10&&b.toString('ascii',colr.p,colr.p+4)==='nclc','unexpected color atom layout');
  b.writeUInt16BE(1,colr.p+4);b.writeUInt16BE(which==='srgb'?13:1,colr.p+6);b.writeUInt16BE(0,colr.p+8);
  writeFileSync(path,b);
  return b;
}
function renderMov(raw,shape,clock,out,transfer,audio){
  const [num]=clock.rate.split('/').map(Number);
  proc('ffmpeg',[...ffbase,'-protocol_whitelist','file,pipe','-f','rawvideo','-pixel_format','rgb24',
    '-video_size',shape.w+'x'+shape.h,'-framerate',clock.rate,'-i',raw,
    ...(audio?['-i',audio,'-map','0:v:0','-map','1:a:0','-c:a','pcm_s16le']:['-map','0:v:0','-an']),
    '-c:v','png','-threads:v','1','-pix_fmt','rgb24','-fps_mode','passthrough','-video_track_timescale',String(num),
    '-movflags','+write_colr','-map_metadata','-1','-map_chapters','-1','-fflags','+bitexact',
    '-fs',String(outputBudget),'-f','mov',out],'lossless review encode');
  return movColor(out,transfer);
}
function comparePicture(path,shape,clock,hashes,transfer,label){
  const q=probeVideo(path,clock.fps,hashes.length,true),[num,den]=clock.rate.split('/').map(Number);
  exactClock(q,num,den,hashes.length,label);
  check(q.width===shape.w&&q.height===shape.h&&q.codec==='png'&&q.pixelFormat==='rgb24'&&
    q.transfer===transferCode[transfer]&&q.primaries==='bt709',label+' raster or signaled color mismatch');
  const data=proc('ffmpeg',[...ffbase,...movRead,'-noautorotate','-i',path,'-map','0:v:0','-an','-sn','-dn',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-c:v','rawvideo','-threads:v','1','-f','framehash','-hash','sha256','pipe:1'],
    'independent lossless frame comparison').toString('ascii');
  const rows=data.split('\n').filter(l=>l.trim()&&!l.startsWith('#')).map(s=>s.split(',').map(x=>x.trim()));
  check(rows.length===hashes.length&&rows.every((r,i)=>r.length===6&&r[0]==='0'&&r[4]===String(shape.bytes)&&r[5]===hashes[i]),
    label+' RGB frame content differs after encoding');
  return {frames:rows.length,rate:clock.rate,width:shape.w,height:shape.h,transfer:q.transfer,primaries:q.primaries,
    frameListSha256:sha(Buffer.from(hashes.join('\n')+'\n'))};
}
export function verifyAudio(file,pcm,clock){
  const label='MOV PCM proof',hz=clock.sampleRate;
  const r=JSON.parse(proc('ffprobe',['-v','error',...movRead,'-select_streams','a','-show_entries',
    'stream=codec_name,channels,sample_rate,time_base,start_pts,duration_ts:packet=pts,duration',
    '-show_streams','-show_packets','-of','json',file],label).toString('utf8'));
  const [s]=r.streams;
  check(r.streams.length===1&&s.codec_name==='pcm_s16le'&&s.channels===2&&Number(s.sample_rate)===hz&&
    s.time_base==='1/'+hz&&s.start_pts===0&&s.duration_ts===clock.containerSamples,
    'recorded PCM stream disagrees with authored sample count or origin');
  let at=0;
  check(Array.isArray(r.packets)&&r.packets.length<=3000&&r.packets.length>0,'missing bounded PCM packet clock');
  for(const p of r.packets){
    check(p.pts===at&&int(p.duration,1,clock.containerSamples),'PCM time is not continuous at sample '+at);
    at+=p.duration;
  }
  check(at===clock.containerSamples,'delivered PCM packet span is incomplete');
  const got=proc('ffmpeg',[...ffbase,...movRead,'-i',file,'-map','0:a:0','-vn','-sn','-dn','-c:a','pcm_s16le',
    '-f','s16le','pipe:1'],label+' decode');
  check(got.equals(pcm),'PCM changed during encode or decode');
  return {sampleRate:hz,channels:2,samples:at,packets:r.packets.length,sha256PCM:sha(got)};
}
function packetText(block){
  const blocks=[];
  let at=0;
  check(typeof block==='string','decoded WebVTT packet has no text/side data');
  for(const s of block.trimEnd().split('\n').filter(Boolean)){
    const row=/^([a-f0-9]{8}): (.+)$/.exec(s);
    check(row&&parseInt(row[1],16)===at,'invalid independent WebVTT packet dump');
    const hex=row[2].split(/\s{2,}/,1)[0].replaceAll(' ','');
    check(/^(?:[a-f0-9]{2})+$/.test(hex),'invalid WebVTT independent packet bytes');
    blocks.push(Buffer.from(hex,'hex'));at+=hex.length/2;
  }
  return Buffer.concat(blocks).toString('utf8');
}
function prepareCaptions(projection,style,shape,target,clock){
  const {subtitleLayout}=makeSubtitles({GtaError:Error}).globals;
  const p=subtitleLayout.plan({...style,frame:[shape.w,shape.h],...projection.input});
  check(p.state==='planned','captions do not fit measured style, safe area and supplied protected rectangles: '+JSON.stringify(p.blocked));
  let from=0,total='',count=0;
  do{
    const page=subtitleLayout.vtt(p,{from,limit:12,maxChars:5500});
    check(page.key===p.key&&page.count===p.cues.length&&(page.next===null||page.next>from),
      'subtitle layout returned an incomplete WebVTT page');
    total+=page.text;from=page.next;count++;
  }while(from!==null&&count<=24);
  check(from===null&&total.startsWith('WEBVTT\n\n'),'incomplete WebVTT sidecar');
  const data=Buffer.from(total,'utf8');
  writeFileSync(target,data,{flag:'wx'});
  const expected=total.trimEnd().split('\n\n').slice(1).map(s=>s.split('\n'));
  const r=JSON.parse(proc('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','webvtt','-i',target,
    '-show_packets','-show_streams','-show_data','-show_entries','stream=codec_name,time_base:packet=pts,duration,size,data',
    '-of','json'],'independent WebVTT packet proof').toString('utf8'));
  check(r.streams?.length===1&&r.streams[0].codec_name==='webvtt'&&r.streams[0].time_base==='1/1000'&&
    Array.isArray(r.packets)&&r.packets.length===p.cues.length&&expected.length===p.cues.length,
    'decoded WebVTT cue count or clock mismatch');
  const checked=[];
  for(const [i,c] of p.cues.entries()){
    const k=r.packets[i],[id,times,...text]=expected[i],settings=times.split(' ').slice(3).join(' ');
    const sd=k.side_data_list??[],tag=(n)=>packetText(sd.find(x=>x.side_data_type===n)?.data);
    const payload=text.join('\n');
    check(k.pts===c.fromMs&&k.duration===c.toMs-c.fromMs&&tag('WebVTT ID')===id&&id===c.id&&
      tag('WebVTT Settings')===settings&&packetText(k.data)===payload&&Number(k.size)===Buffer.byteLength(payload),
      'decoded WebVTT text, settings or timing differs at cue '+id);
    checked.push({id,startMs:c.fromMs,endMs:c.toMs,slot:c.slot,settings,sha256EscapedText:sha(Buffer.from(payload))});
  }
  const [num,den]=clock.rate.split('/').map(Number);
  return {data,details:{layoutKey:p.key,reviewEndMs:Math.floor(clock.frames*den*1000/num),
    cues:checked,roundingTrimMs:projection.roundingTrimMs,projectedCaptionEvidence:projection.provenance,
    suppressedHoldCount:projection.suppressedHoldCount}};
}
function readFrame(d,buffer,at){
  let n=0;
  while(n<buffer.length){
    const q=readSync(d,buffer,n,buffer.length-n,at+n);
    check(q>0,'readback ended inside an RGB frame');n+=q;
  }
}
function writeFrame(d,buffer){
  let n=0;
  while(n<buffer.length){
    const q=writeSync(d,buffer,n,buffer.length-n,null);
    check(q>0,'frame assembly short write');n+=q;
  }
}

export function buildReviewPress(raw,load){
  check(keys(raw,['plan','sources','camera'])&&typeof load==='function','need plan, sources and an explicit local asset loader');
  const host=install({GtaError:Error}),tool=host.globals.reviewPress;
  const plan=Object.hasOwn(raw,'camera')?tool.fromCamera(raw.camera,raw.plan):tool.plan(raw.plan),
    {metadata,rows,requiredSources,clock,shots,camera,captionInput}=host.local(plan);
  check(record(raw.sources)&&Object.keys(raw.sources).length===requiredSources.length&&
    requiredSources.every(s=>Object.hasOwn(raw.sources,s.id)),'bind every used source name exactly once');
  const work=mkdtempSync(join(tmpdir(),'auteur-review-press-')),files=new Map(),reads=new Map(),sources=new Map();
  const holder=[],entries=[];
  let budget=0,shape;
  function staged(path){return join(work,path);}
  function payload(id,role,path,bytes,dependsOn=[],evidence){
    check(!files.has(path),'package payload filename collision');
    const digest=sha(bytes);
    files.set(path,bytes);
    entries.push({id,role,file:path,path,sha256:digest,dependsOn,...(evidence?{evidence}:{})});
    return {role,path,sha256:digest,bytes:bytes.length};
  }
  function sourceBytes(a){
    const previous=reads.get(a.file);
    if(previous){
      check(previous.digest===a.sha256,'conflicting declared hashes for shared source '+a.file);
      return previous.bytes;
    }
    const b=load(a.file,byteBudget-budget);
    check(Buffer.isBuffer(b)&&b.length>0&&budget+b.length<=byteBudget,'source byte budget exceeded');
    check(sha(b)===a.sha256,'source hash mismatch for '+a.file);
    reads.set(a.file,{digest:a.sha256,bytes:b});budget+=b.length;
    return b;
  }
  try{
    const audio={},waves=new Map(),media={},conformed={},manifestSources=[],pictureParts=new Map(),soundParts=new Map();
    for(const [i,s] of requiredSources.entries()){
      const a=raw.sources[s.id];
      check(keys(a,['picture','sound'])&&Object.hasOwn(a,'picture')&&Object.hasOwn(a,'sound')===s.sound,
        'each moving source needs sound, a hold-only source must not claim sound: '+s.id);
      requireAsset(a.picture,['file','sha256','rate','sourceFrame0','encoding'],/\.(mov|mp4)$/i);
      const {rate,sourceFrame0:f0=0,encoding}=a.picture;
      check(typeof rate==='string'&&/^[1-9]\d{0,6}\/[1-9]\d{0,5}$/.test(rate)&&
        (!Object.hasOwn(a.picture,'sourceFrame0')||int(f0,0,s.declaredFrames-1))&&
        ['full-rgb','bt709-limited'].includes(encoding),'source needs rational rate, frame origin and supported encoding');
      const [num,den]=rate.split('/').map(Number);
      check(Math.abs(num/den-s.fps)<1e-10,'authored and source rates disagree: '+s.id);
      const p=sourceBytes(a.picture),ext=a.picture.file.split('.').at(-1).toLowerCase();
      const path=staged('source-'+i+'.'+ext);
      writeFileSync(path,p,{flag:'wx'});
      const q=probeVideo(path,s.fps,null,true);
      exactClock(q,num,den,q.frames,s.id);
      colors(q,encoding,metadata.transfer);
      bounded(q.width,'review picture width must be 16..960',16,960);
      bounded(q.height,'review picture height must be 16..540',16,540);
      if(!shape)shape={w:q.width,h:q.height,bytes:q.width*q.height*3};
      if(camera)check(q.width===plan.camera.raster[0]&&q.height===plan.camera.raster[1],
        'actual picture does not match the selected camera deliverable raster');
      check(q.width===shape.w&&q.height===shape.h,'source raster mismatch; crop/reframe explicitly before finishing');
      check(f0+q.frames<=s.declaredFrames,'source picture exceeds the authored source extent');
      const choice=[...new Set(rows.filter(r=>r.source===s.id).map(r=>r.sourceFrame-f0))].sort((a,b)=>a-b);
      check(choice.every(k=>int(k,0,q.frames-1)),'source picture does not contain every selected frame: '+s.id);
      const rawPath=staged('selected-'+i+'.rgb');
      selection(path,rawPath,choice,shape.bytes,encoding);
      const d=openSync(rawPath,'r');holder.push(d);
      // A repeated shot can reference the same native take without archiving a
      // second copy. Different authored origins stay separate OTIO bindings.
      const nativeKey=[a.picture.sha256,...q.frameRate,f0,encoding].join(':');
      let part=pictureParts.get(nativeKey);
      if(!part){
        const id='pic-'+i,packagePath='takes/picture-'+digit(i,2)+'.'+ext;
        part={id,item:payload(id,'source-media',packagePath,p)};
        pictureParts.set(nativeKey,part);
      }
      sources.set(s.id,{fd:d,frames:new Map(choice.map((k,j)=>[k,j*shape.bytes])),f0,receipt:part.id});
      media[s.id]={file:part.item.path,sourceFrame0:f0,mediaStart:0,frames:q.frames};
      const picture=part.item;
      const entry={id:s.id,picture:{...picture,sourceFrame0:f0,frames:q.frames,rate,encoding}};
      if(s.sound){
        requireAsset(a.sound,['file','sha256','firstSample','gainDb'],/\.wav$/i);
        const b=sourceBytes(a.sound),c=decodeStereoPCM16(b);
        check(c.rate===clock.sampleRate,'sound must be actual stereo signed 16-bit 48 kHz PCM');
        check((!Object.hasOwn(a.sound,'firstSample')||int(a.sound.firstSample,-2_100_000,104_000_000_000))&&
          (!Object.hasOwn(a.sound,'gainDb')||Number.isFinite(a.sound.gainDb)&&a.sound.gainDb>=-60&&a.sound.gainDb<=0),
          'invalid authored sound origin or gain');
        let part=soundParts.get(a.sound.sha256);
        if(!part){
          const id='sound-'+i,wfile='sound-'+digit(i,2)+'.wav';
          part={id,wfile,item:payload(id,'source-media','takes/'+wfile,b)};
          soundParts.set(a.sound.sha256,part);waves.set(wfile,b);
        }
        audio[s.id]={file:part.wfile,firstSample:a.sound.firstSample??0,gainDb:a.sound.gainDb??0};
        entry.sound={...part.item,firstSample:audio[s.id].firstSample,samples:c.frames,
          sampleRate:c.rate,gainDb:audio[s.id].gainDb};
      }
      manifestSources.push(entry);
    }

    const orderFile=staged('review.rgb'),reviewOut=staged('review.mov');
    const edit=metadata.turnover.edit;
    const sourceHashes=[];
    const b=Buffer.alloc(shape.bytes),reviewFd=openSync(orderFile,'wx');
    try{
      for(const row of rows){
        const s=sources.get(row.source),fileFrame=row.sourceFrame-s.f0;
        readFrame(s.fd,b,s.frames.get(fileFrame));
        sourceHashes.push(sha(b));writeFrame(reviewFd,b);
      }
    }finally{closeSync(reviewFd);}
    const derivativeItems=[];
    const derivativeSpecs=[];
    for(const [i,s] of shots.entries()){
      if(s.mode==='native')continue;
      const t=sources.get(s.source),a=planPictureConform({format:'auteur.picture-conform/1',edit,segment:s.id,
        frameRate:clock.rate,source:{file:'source.mov',sourceFrame0:t.f0}});
      const span=rows.slice(s.atFrame,s.endFrame);
      check(a.clip.planKey===s.planKey&&span.length===a.fileIndices.length&&
        span.every((r,j)=>r.sourceFrame-t.f0===a.fileIndices[j]),'picture conform disagrees with the linked review map');
      const derivativeRaw=staged('derivative-'+i+'.rgb'),fd=openSync(derivativeRaw,'wx'),rd=openSync(orderFile,'r');
      try{
        for(let global=s.atFrame;global<s.endFrame;global++){
          readFrame(rd,b,global*shape.bytes);writeFrame(fd,b);
        }
      }finally{closeSync(rd);closeSync(fd);}
      const out=staged('derivative-'+i+'.mov'),ref='prepared/segment-'+digit(i,2)+'.mov';
      const mov=renderMov(derivativeRaw,shape,clock,out,metadata.transfer);
      const proof=comparePicture(out,shape,clock,sourceHashes.slice(s.atFrame,s.endFrame),metadata.transfer,s.id);
      conformed[s.id]={file:ref,frames:span.length,planKey:s.planKey};
      derivativeSpecs.push({id:'derivative-'+i,path:ref,bytes:mov,sourceId:t.receipt});
      derivativeItems.push({segment:s.id,role:'prepared-picture',path:ref,sha256:sha(mov),bytes:mov.length,planKey:s.planKey,...proof});
    }
    const mixed=conformEditAudio({format:'auteur.audio-conform/1',edit,sampleRate:clock.sampleRate,
      exactFrameRate:clock.rate,fadeMs:metadata.fadeMs,audio},name=>waves.get(name));
    check(mixed.wav&&mixed.report.frames===clock.contentSamples,'audio conform did not fill the authored exact-rational clock');
    check(mixed.report.spans.every(s=>s.begin===rows[s.atFrame].pcm[0]&&s.end===rows[s.endFrame-1].pcm[1]),
      'audible edit spans disagree with authored PCM cut boundaries');
    const samples=decodeStereoPCM16(mixed.wav).pcm;
    const pad=clock.containerSamples-clock.contentSamples;
    check(pad===0||pad===1,'container audio tail exceeded one sample');
    const pcm=pad?Buffer.concat([samples,Buffer.alloc(4)]):samples;
    const mix=encodeStereoPCM16(pcm,clock.sampleRate),mixPath=staged('edit-mix.wav');
    writeFileSync(mixPath,mix,{flag:'wx'});
    const mov=renderMov(orderFile,shape,clock,reviewOut,metadata.transfer,mixPath);
    const pictureCheck=comparePicture(reviewOut,shape,clock,sourceHashes,metadata.transfer,'review movie');
    const soundCheck=verifyAudio(reviewOut,pcm,clock);
    const otio=exportEditorialOtio({...metadata.turnover,placeholders:false,media,conformed,
      mix:{file:'edit-mix.wav',sampleRate:clock.sampleRate,frames:clock.containerSamples}});
    check(otio.otio&&otio.report.state==='exported'&&!otio.report.draft.length&&otio.report.outputFrames===clock.frames,
      'OTIO closure failed: '+(otio.report.blocked??[]).join(','));

    // Explicit, relative package names only. The original source paths never leave the scratch closure.
    const authored=json({format:'auteur.review-press-authoring/1',packageKey:plan.packageKey,
      authoredPlan:JSON.parse(stableReviewJSON(metadata)),sources:manifestSources});
    const pictureDeps=[...pictureParts.values()].map(x=>x.id),audioDeps=[...soundParts.values()].map(x=>x.id);
    const cameraItem=camera?payload('camera-handoff','production-notes','camera-handoff.json',Buffer.from(stableReviewJSON(camera))):null;
    if(cameraItem)check(cameraItem.sha256===plan.camera.manifestSha256,'portable camera handoff digest mismatch');
    // Keep direct graph fan-out in bounds at eight picture + eight sound sources.
    const authorItem=payload('authoring','production-notes','authoring.json',authored,
      [...pictureDeps,...audioDeps,...(cameraItem&&pictureDeps.length+audioDeps.length<16?['camera-handoff']:[])]);
    const mixItem=payload('edit-mix','source-media','edit-mix.wav',mix,['authoring',...audioDeps]);
    for(const d of derivativeSpecs)payload(d.id,'source-media',d.path,d.bytes,['authoring',d.sourceId]);
    const usedMedia=new Set(['edit-mix',...otio.report.manifest.map(x=>entries.find(n=>n.path===x.target)?.id)]);
    check(!usedMedia.has(undefined),'one OTIO target is missing its declared package item');
    const timelineItem=payload('timeline','editorial-timeline','edit.otio',json(otio.otio),['authoring',...usedMedia]);

    const reviewInputs=['authoring','edit-mix',...pictureDeps,...(cameraItem?['camera-handoff']:[])];
    const reviewSha=sha(mov);
    const proof={format:'auteur.review-press-verification/1',state:'verified-media',packageKey:plan.packageKey,
      sha256:reviewSha,bytes:mov.length,inputSha256:[...new Set(reviewInputs.map(id=>entries.find(n=>n.id===id).sha256))].sort(),
      picture:pictureCheck,sound:soundCheck,clock,reviewPath:'review.mov',authoring:authorItem,timeline:timelineItem,editMix:mixItem,
      derivatives:derivativeItems,...(cameraItem?{camera:plan.camera,cameraManifest:cameraItem}:{}),exactFrames:rows.map((r,i)=>({...r,fileFrame:r.sourceFrame-sources.get(r.source).f0,sha256RGB:sourceHashes[i]})),
      shots,cutAudioSpans:mixed.report.spans.map(s=>({id:s.id,source:s.source,fromSample:s.begin,toSample:s.end,
        policy:s.kind==='freeze'?'silence':'source-synchronous-varispeed'})),explicitTerminalSilenceSamples:pad,
      mediaVerified:true,sourceSyncVerified:null,editorPlaybackVerified:null,renderAppearanceVerified:null,gameVerified:null};
    const proofItem=payload('media-proof','technical-receipt','technical-proof.json',json(proof));
    const reviewItem=payload('review','review-video','review.mov',mov,reviewInputs,'media-proof');
    const subItems=[];
    if(captionInput){
      const sidecar=prepareCaptions(captionInput,metadata.captions.layout,shape,staged('captions.vtt'),clock);
      const subProof={format:'auteur.review-press-captions/1',state:'verified-vtt-sidecar',packageKey:plan.packageKey,
        sha256:sha(sidecar.data),bytes:sidecar.data.length,reviewSha256:reviewItem.sha256,authoringSha256:authorItem.sha256,
        ...sidecar.details,transcriptVerified:null,rendered:null,sourceSyncVerified:null,gameVerified:null};
      const notes=payload('caption-proof','technical-receipt','caption-proof.json',json(subProof));
      const vtt=payload('captions','subtitle-track','captions.vtt',sidecar.data,['authoring','review'],'caption-proof');
      subItems.push(vtt,notes);
    }
    const bag=packDeliveryBag({format:'auteur.delivery-bag/1',title:plan.title,revision:plan.revision,intent:'technical-review',
      requiredRoles:['source-media','production-notes','editorial-timeline','review-video',...(captionInput?['subtitle-track']:[])],
      entries},p=>files.get(p));
    check(bag.data&&bag.report.integrityVerified===true&&bag.report.evidence.some(e=>e.entry==='review'&&e.subjectSha256===reviewSha),
      'delivery package failed byte/receipt/OTIO closure: '+JSON.stringify(bag.report.issues??[]));
    return {data:bag.data,report:{format:'auteur.review-press-output/1',state:'packed-verified-media',packageKey:plan.packageKey,
      sha256:bag.report.sha256,bytes:bag.data.length,clock,shots,artifactRefs:[reviewItem,timelineItem,mixItem,proofItem,
        authorItem,...(cameraItem?[{...cameraItem,role:'camera-handoff'}]:[]),...derivativeItems,...subItems,{role:'delivery-bag',sha256:bag.report.sha256,bytes:bag.data.length}],
      frameProof:pictureCheck,sampleProof:soundCheck,mediaVerified:true,sourceSyncVerified:null,editorPlaybackVerified:null,
      renderAppearanceVerified:null,gameVerified:null,limits:plan.limits}};
  }finally{
    for(const d of holder)closeSync(d);
    rmSync(work,{recursive:true,force:true});
  }
}

function main(args){
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/review-press.mjs --spec review.json --out review.tar');
  const src=realpathSync(args[1]),root=dirname(src),out=resolve(args[3]);
  check(out.toLowerCase().endsWith('.tar'),'output is a new .tar file');
  const spec=JSON.parse(bytesFile(src,256*1024,'manifest').toString('utf8'));
  const r=buildReviewPress(spec,(p,left)=>{
    const actual=realpathSync(resolve(root,p));
    check(inside(root,actual),'source files must stay inside the manifest directory');
    return bytesFile(actual,left,'source');
  });
  writeFileSync(out,r.data,{flag:'wx'});
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
