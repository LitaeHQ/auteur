// Offline editorial turnover. The compile step models references but never opens media or files.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { install as makeEdit } from './edit_time.mjs';

const schema='auteur.editorial-turnover/1';
const limitations='Links and available ranges are declarations. No media read, picture retime rendered, audio or source synchronization checked, editor import certified, or game accessed.';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
const check=(ok,why)=>{if(!ok) throw new Error('editorial turnover: '+why);};
const fields=(x,ks,label)=>check(object(x)&&Object.keys(x).every(k=>ks.includes(k)),'invalid '+label+' fields');
const trim=(x,label)=>{check(typeof x==='string'&&x.length>0&&x.length<=100&&x===x.trim()&&!/[\u0000-\u001f\u007f]/.test(x),'invalid '+label);return x;};
const grid=(value,rate)=>({OTIO_SCHEMA:'RationalTime.1',rate,value});
const range=(start,rate,duration,durationRate=rate)=>({OTIO_SCHEMA:'TimeRange.1',start_time:grid(start,rate),duration:grid(duration,durationRate)});
const item=(type,name,source_range=null,metadata={})=>({OTIO_SCHEMA:type,name,source_range,metadata,
  effects:[],markers:[],enabled:true,color:null});
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const localFile=x=>typeof x==='string'&&x.length<=200&&x.split('/').every(p=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(p)&&!p.endsWith('.'));
const allowedPictureFile=x=>localFile(x)&&/\.(mov|mp4|mxf|avi|mkv|webm)$/i.test(x);
const ns=(x)=>({auteur:x});
// Public MCP code can construct proxies and accessors; the turn-over
// planner takes only own JSON-like data and never invokes them.
function plainInput(input) {
  let left=3200;
  function read(x,depth) {
    check(--left>=0&&depth<=9,'spec exceeds plain-data budget');
    if(typeof x==='string') {check(x.length<=200,'spec contains an oversized string');return x;}
    if(typeof x==='number'||typeof x==='boolean') return x;
    check(x!==null&&typeof x==='object'&&!isProxy(x),'spec requires plain data');
    const arr=Array.isArray(x),proto=Object.getPrototypeOf(x);
    check(arr||proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null,'spec requires plain records');
    const keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
    if(arr) check(keys.pop()==='length'&&keys.length===x.length&&keys.length<=32,'spec requires dense bounded arrays');
    for(const [i,k] of keys.entries()) {
      check(typeof k==='string'&&k.length<=40&&(!arr||k===String(i)),'spec requires bounded plain keys');
      const d=Object.getOwnPropertyDescriptor(x,k);
      check(d.enumerable&&'value' in d,'spec refuses getters and setters');
      out[k]=read(d.value,depth+1);
    }
    return out;
  }
  return read(input,0);
}

function reference(target,available,title) {
  return {OTIO_SCHEMA:target?'ExternalReference.1':'MissingReference.1',name:title,metadata:{},
    available_range:available,available_image_bounds:null,...target&&{target_url:target}};
}
function clip(label,available,selected,target,metadata,title) {
  return {...item('Clip.2',label,selected,ns(metadata)),
    media_references:{DEFAULT_MEDIA:reference(target,available,title)},
    active_media_reference_key:'DEFAULT_MEDIA'};
}

// On each pin/beat interval the exact public planner defines a cubic.
// An alternative affine normal-time map is equivalent only if it agrees
// at four distinct points. Test the interval start and all three inner
// quarters, plus the exclusive trim end taken from the plan. No
// derivative/rounding of a displayed public rate range decides this.
function timing(editTime,p,s,input,fps,beats) {
  if(s.kind==='freeze') return {mode:'hold',holdFrame:s.sourceRange[0]};
  const author=[...new Set([...input.pins.map(i=>i.at),...beats.map(i=>i.atFrame-s.atFrame)])].sort((a,b)=>a-b);
  const proof=author.slice(0,-1).map((a,i)=>{
    const step=(author[i+1]-a)/4;
    return editTime.sample(p,[0,1,2,3].map(q=>s.atFrame+a+q*step)).rows.map(r=>[
      r.atFrame-s.atFrame,r.sourceFrame
    ]);
  });
  const a=s.sourceRange[0],n=s.endFrame-s.atFrame,scale=fps/p.fps;
  const exact=(actual,out)=>Math.abs(actual-(a+out*scale))<=1e-8;
  const native=exact(s.sourceRange[1],n)&&proof.every(xs=>xs.every(([at,q])=>exact(q,at)));
  return {mode:native?'native':'retime',proof};
}
function names(map,keys,where) {
  check(object(map)&&Object.keys(map).every(k=>keys.has(k)),'unknown '+where+' binding');
  return new Map(Object.entries(map));
}
function sourceBinding(x) {
  fields(x,['file','sourceFrame0','mediaStart','frames','label'],'source media binding');
  const {file,sourceFrame0=0,mediaStart=0,frames,label=file}=x;
  check(allowedPictureFile(file),'use a simple relative video file path');
  check(int(sourceFrame0,0,2_160_000)&&int(mediaStart,0,86_400_000)&&int(frames,1,2_160_000)
    &&sourceFrame0+frames<=2_160_000,'invalid source media range');
  return {file,sourceFrame0,mediaStart,frames,label:trim(label,'source media name')};
}
function derivativeBinding(x) {
  fields(x,['file','mediaStart','frames','planKey','label'],'preconformed media binding');
  const {file,mediaStart=0,frames,planKey,label=file}=x;
  check(allowedPictureFile(file),'use a simple relative preconformed video file path');
  check(int(mediaStart,0,86_400_000)&&int(frames,1,43_200)&&typeof planKey==='string'&&/^[a-f0-9]{64}$/.test(planKey),
    'preconformed media requires a frame count, valid start and the planKey from the report');
  return {file,mediaStart,frames,planKey,label:trim(label,'preconformed media name')};
}

export function exportEditorialOtio(data) {
  const input=plainInput(data);
  fields(input,['format','name','globalStartFrame','edit','media','conformed','placeholders','mix'],'turnover spec');
  const {format,name,globalStartFrame=0,edit,media={},conformed={},placeholders=false,mix}=input;
  check(format===schema,'unsupported format');
  trim(name,'timeline name');
  check(int(globalStartFrame,0,86_400_000)&&typeof placeholders==='boolean','invalid globalStartFrame or placeholders');
  const base={format:schema,name,limitations,mediaVerified:null,editorImportVerified:null,gameVerified:null};
  const {editTime}=makeEdit({GtaError:Error}).globals,p=editTime.plan(edit);
  if(p.state!=='planned') return {otio:null,report:{...base,state:'blocked',reason:p.reason,failure:p.failure}};
  const src=names(media,new Set(Object.keys(edit.sources)),'source');
  const rendered=names(conformed,new Set(p.segments.map(x=>x.id)),'preconformed segment');
  for(const [k,v] of src) src.set(k,sourceBinding(v));
  for(const [k,v] of rendered) rendered.set(k,derivativeBinding(v));

  const children=[],manifest=[],blocked=[],draft=[],files=new Map();
  function requireFile(file,...signature) {
    // Relative targets resolve on filesystems that are commonly case
    // insensitive even when the file is exported on a case-sensitive host.
    const normalized=file.toLowerCase(),key=JSON.stringify([file,...signature]);
    check(!files.has(normalized)||files.get(normalized)===key,'conflicting declarations for '+file);
    files.set(normalized,key);
  }
  for(const [i,s] of p.segments.entries()) {
    const {id,source,sourceRange,atFrame,endFrame,join}=s,frames=endFrame-atFrame;
    const sourceInfo=edit.sources[source],sourceRate=sourceInfo.fps;
    const beats=p.beats.filter(b=>b.segment===id);
    const geometry=timing(editTime,p,s,edit.segments[i],sourceRate,beats);
    // Key describes the relative output and source maps only. It also
    // binds tangent changes from adjacent flows, not mutable display text.
    const planKey=hash([schema,id,source,sourceRate,p.fps,frames,sourceRange,geometry,
      beats.map(b=>[b.id,b.atFrame-atFrame,b.sourceFrame])]);
    const metadata={id,source,sourceRate,sourceRange,atFrame,endFrame,join,planKey,mode:geometry.mode};
    const row={...metadata,outputFrames:frames};
    manifest.push(row);
    const direct=src.get(source),pre=rendered.get(id);
    if(geometry.mode==='native') {
      check(!pre,'native segment '+id+' must stay editable; bind its original source instead');
      if(!direct) {
        row.issue='missing_source';
        if(!placeholders) {blocked.push(id);continue;}
        draft.push(id);
        children.push(clip(id,range(0,sourceRate,sourceInfo.frames),
          range(sourceRange[0],sourceRate,sourceRange[1]-sourceRange[0]),null,metadata,source));
        continue;
      }
      const offset=sourceRange[0]-direct.sourceFrame0,limit=sourceRange[1]-direct.sourceFrame0;
      if(offset<0||limit>direct.frames) {row.issue='trim_outside_declared_media';blocked.push(id);continue;}
      requireFile(direct.file,'original',sourceRate,direct.sourceFrame0,direct.mediaStart,direct.frames);
      row.target=direct.file;
      children.push(clip(id,range(direct.mediaStart,sourceRate,direct.frames),
        range(direct.mediaStart+offset,sourceRate,limit-offset),direct.file,metadata,direct.label));
      continue;
    }
    if(!pre||pre.planKey!==planKey||pre.frames!==frames) {
      row.issue=!pre?'needs_preconformed_media':pre.planKey!==planKey?'stale_plan_key':'wrong_preconformed_frame_count';
      blocked.push(id);continue;
    }
    requireFile(pre.file,'conformed',p.fps,pre.mediaStart,pre.frames,pre.planKey);
    row.target=pre.file;
    children.push(clip(id,range(pre.mediaStart,p.fps,frames),range(pre.mediaStart,p.fps,frames),
      pre.file,{...metadata,preconformedDeclared:true},pre.label));
  }
  const picture={...item('Track.1','Picture'),kind:'Video',children};
  picture.markers=p.beats.map(b=>({OTIO_SCHEMA:'Marker.2',name:b.id,color:'GREEN',comment:'',
    marked_range:range(b.atFrame,p.fps,0),metadata:ns({segment:b.segment,source:b.source,sourceFrame:b.sourceFrame})}));
  const tracks=[picture];
  let audio=null;
  if(mix!==undefined) {
    fields(mix,['file','sampleRate','frames','offsetSamples','label'],'edit stereo mix');
    const {file,sampleRate,frames,offsetSamples=0,label=file}=mix;
    check(localFile(file)&&/\.wav$/i.test(file)&&[24000,32000,44100,48000].includes(sampleRate)
      &&int(frames,1,100_000_000)&&int(offsetSamples,0,frames),'invalid local mix declaration');
    requireFile(file,'mix',sampleRate,frames);
    trim(label,'mix media name');
    const required=p.outputFrames*sampleRate/p.fps;
    audio={target:file,sampleRate,frames,offsetSamples,requiredSamples:required};
    if(frames-offsetSamples<required-1e-8) {audio.issue='mix_is_shorter_than_edit';blocked.push('Audio mix');}
    else tracks.push({...item('Track.1','Edit mix'),kind:'Audio',children:[
      clip('Edit mix',range(0,sampleRate,frames),range(offsetSamples,sampleRate,p.outputFrames,p.fps),
        file,{declaredStereoMix:true},label)
    ]});
  }
  const report={...base,state:blocked.length?'blocked':draft.length?'draft':'exported',
    fps:p.fps,outputFrames:p.outputFrames,globalStartFrame,manifest,beats:p.beats,blocked,draft,audio};
  if(blocked.length) return {otio:null,report};
  return {otio:{OTIO_SCHEMA:'Timeline.1',name,global_start_time:grid(globalStartFrame,p.fps),
    metadata:ns({format:schema,offline:true,draft:!!draft.length,frameRate:p.fps,frameCount:p.outputFrames,limitations}),
    tracks:{...item('Stack.1','Tracks'),children:tracks}},report};
}

export const api=[{
  name:'turnover.inspect',
  sig:'turnover.inspect({format:"auteur.editorial-turnover/1", name, edit, media?, conformed?, placeholders?, mix?, globalStartFrame?})',
  returns:'{state:"ready"|"draft"|"blocked", fps, outputFrames, manifest, beats, blocked, draft, audio, written:false, mediaVerified:null}',
  tags:['editorial turnover','NLE','OpenTimelineIO','OTIO','edit export','picture relink','retime','preview cut'],
  summary:'Offline. Inspect an authored edit for editorial turnover. Native-rate clips retain source trims. Non-native ramps or holds require explicit preconformed links with a matching plan key. Reports blocked clips, out-of-range media and opt-in draft references. No media or file access; use tools/export/export-edit-otio.mjs to actually write the OTIO. See docs/editorial-turnover.md.',
  example:'return turnover.inspect({format:"auteur.editorial-turnover/1",name:"Draft cut",placeholders:true,edit:{fps:24,sources:{wide:{fps:24,frames:25}},segments:[{id:"opening",source:"wide",outputFrames:12,pins:[{at:0,frame:0},{at:12,frame:12}]}]}})',
}];
export function install({GtaError}) {
  function inspect(spec) {
    try {
      const {report}=exportEditorialOtio(spec);
      return {...report,state:report.state==='exported'?'ready':report.state,written:false};
    } catch(e) {throw new GtaError(e?.message??String(e));}
  }
  return {globals:{turnover:{inspect}}};
}
