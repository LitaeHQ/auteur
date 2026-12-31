// Connect authored camera/edit timing to a bounded offline media finishing plan.
import { handoffKeyOf } from './camera_editorial.mjs';
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { install as makeEdit } from './edit_time.mjs';
import { exportEditorialOtio } from './turnover.mjs';
import { install as makeCaptions } from './caption_map.mjs';
import { install as makeSubtitles } from './subtitle_layout.mjs';

const tags=['editorial review','production handoff','finishing','OpenTimelineIO','media verification','offline review','native trims','retime','PCM','BagIt'];
const example='const p=reviewPress.plan({format:"auteur.review-press/1",revision:"cut-1",rate:"24/1",transfer:"srgb",turnover:{format:"auteur.editorial-turnover/1",name:"Night delivery",placeholders:true,edit:{fps:24,sources:{wide:{fps:24,frames:25}},segments:[{id:"arrival",source:"wide",outputFrames:12,pins:[{at:0,frame:0},{at:12,frame:12}]}]}}}); ';
export const api=[
  {name:'reviewPress.plan',tags,sig:'reviewPress.plan({format,revision,rate,transfer,turnover,fadeMs?,captions?})',
    returns:'{state:"planned",packageKey,clock,requiredSources,shots,expectedArtifacts,mediaVerified:null,gameVerified:null}',
    summary:'Offline. Bind a small authored turnover to a concrete review-film contract: exactly which source frame and 48 kHz interval owns each edit frame, which clips stay natively editable, and which need lossless derivatives. The local exporter then takes hashed real local picture/sound, verifies the encoded review, emits playable OTIO relinks and archives the bound proof. Does not read media or infer real capture. See docs/review-press.md.',
    example:example+'return p;'},
  {name:'reviewPress.fromCamera',tags,sig:'reviewPress.fromCamera(cameraEditorialHandoff,{revision,rate,transfer,deliveryFormat,fadeMs?,captions?})',
    returns:'{state:"planned",packageKey,camera:{upstreamPackageKey,manifestSha256,deliveryFormat,raster},clock,requiredSources,shots,mediaVerified:null}',
    summary:'Offline. Take an actual portable cameraEditorial.handoff and bind its exact shot/source clocks, cues and requested deliverable raster to the Review Press contract. Source media must still be separately supplied for each shot; an APNG camera proxy is not a picture binding. Keeps camera proof scope separate from actual media proof.',
    example:'return "Use reviewPress.fromCamera(cameraEditorial.handoff(p), options) with the original camera plan.";'},
  {name:'reviewPress.frames',tags,sig:'reviewPress.frames(originalPlan,fromFrame,count)',
    returns:'{state:"mapped",rows:[{outFrame,segment,source,sourceFrame,pcm}],mediaVerified:null}',
    summary:'Offline. Inspect 1–12 exact picture owners and half-open PCM intervals on the authored rational clock. No bytes decoded and no source sync or game claim.',
    example:example+'return reviewPress.frames(p,0,3);'},
];
const rates=new Set(['24/1','25/1','30/1','48/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const hash=x=>createHash('sha256').update(x).digest('hex');
const limits='Authored forward, held or retimed edit on actual supplied local SDR picture and aligned PCM. No proxy substitution, physical capture sync, creative/gamut/monitor fidelity, NLE playback or live game verified.';
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const title=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(x);
const integer=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;

export function reviewPressPlanningBlock(rate,frames,segments,sources){
  if(!rates.has(rate))return 'review_press_unsupported_native_rate';
  if(frames<2)return 'review_press_requires_at_least_two_frames';
  const [num,den]=rate.split('/').map(Number);
  if(!integer(frames,2,192)||frames*den>6*num)return 'review_press_window_too_long';
  if(segments>8||sources>8)return 'review_press_recipe_too_large';
  return null;
}

export function stableReviewJSON(x){
  if(x===null||typeof x!=='object')return JSON.stringify(x);
  if(Array.isArray(x))return '['+x.map(stableReviewJSON).join(',')+']';
  return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stableReviewJSON(x[k])).join(',')+'}';
}

export function install({GtaError}) {
  const hidden=new WeakMap(),{editTime}=makeEdit({GtaError}).globals,{captionMap}=makeCaptions({GtaError}).globals;
  const need=(x,msg)=>{if(!x)throw new GtaError('reviewPress: '+msg);};
  function clone(raw) {
    let count=3500;
    function take(v,d){
      need(--count>0&&d<=10,'bounded plain manifest required');
      if(v===null)return null;
      if(['boolean','string','number'].includes(typeof v)){
        need(typeof v!=='number'||Number.isFinite(v),'finite numeric fields required');
        need(typeof v!=='string'||v.length<=400,'manifest field too long');
        return v;
      }
      need(v&&typeof v==='object'&&!isProxy(v),'expected only plain own data');
      const array=Array.isArray(v),proto=Object.getPrototypeOf(v),ks=Reflect.ownKeys(v);
      need(array||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'not a plain record');
      if(array)need(ks.pop()==='length'&&ks.length===v.length&&v.length<=32,'need dense bounded arrays');
      const out=array?[]:Object.create(null);
      for(const [i,k] of ks.entries()){
        const desc=Object.getOwnPropertyDescriptor(v,k);
        need(typeof k==='string'&&k.length<=40&&(!array||k===String(i))&&desc?.enumerable&&Object.hasOwn(desc,'value'),
          'need own data fields and dense arrays');
        out[k]=take(desc.value,d+1);
      }
      return out;
    }
    return take(raw,0);
  }
  function fields(v,keys){
    need(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k)),
      'invalid review or turnover fields');
  }
  function compile(raw,camera=null){
    const x=clone(raw);
    fields(x,['format','turnover','revision','rate','transfer','fadeMs','captions']);
    const {format,turnover,revision,rate,transfer,fadeMs=4,captions}=x;
    need(format==='auteur.review-press/1'&&rates.has(rate)&&id(revision)&&['rec709','srgb'].includes(transfer),
      'need supported rational rate, stable revision and rec709/srgb transfer');
    need(typeof fadeMs==='number'&&fadeMs>=0&&fadeMs<=100,'fadeMs must be 0..100');
    fields(turnover,['format','name','edit','globalStartFrame','placeholders']);
    need(turnover.format==='auteur.editorial-turnover/1'&&title(turnover.name)&&turnover.edit&&
      (turnover.placeholders===undefined||turnover.placeholders===true),'need an unbound authored turnover, not pre-declared media');
    const edit=turnover.edit,shot=exportEditorialOtio({...turnover,placeholders:true}).report;
    need(Array.isArray(shot.manifest),'authored timeline is blocked: '+shot.reason);
    const p=editTime.plan(edit),[num,den]=rate.split('/').map(Number),hz=48000;
    const blocked=reviewPressPlanningBlock(rate,p.outputFrames,shot.manifest.length,Object.keys(edit.sources).length);
    need(p.state==='planned'&&Math.abs(num/den-p.fps)<1e-10&&(!blocked||blocked==='review_press_recipe_too_large'),
      'review clock must match the edit, 2..192 frames and at most six seconds');
    need(!blocked,'review fits 1..8 segments and 1..8 sources');
    if(camera)need(camera.handoff.clock.frames===p.outputFrames&&Math.abs(camera.handoff.clock.fps-p.fps)<1e-10,
      'camera manifest and authored edit clock disagree');
    const use=new Map(),rows=[];
    const clockSample=f=>Math.round(f*den*hz/num);
    for(const s of shot.manifest){
      const a=use.get(s.source)??{id:s.source,fps:s.sourceRate,declaredFrames:edit.sources[s.source].frames,
        picture:true,sound:false};
      need(id(a.id)&&id(s.id),'nonportable source or segment identifier');
      if(s.mode!=='hold')a.sound=true;
      if(s.mode==='native')need(s.sourceRange.every(Number.isSafeInteger),'native trim is not on whole source-frame boundaries');
      use.set(s.source,a);
      for(let at=s.atFrame;at<s.endFrame;at+=12){
        const args=Array.from({length:Math.min(12,s.endFrame-at)},(_,i)=>at+i);
        const {rows:batch}=editTime.sample(p,args);
        for(const m of batch){
          const outFrame=m.atFrame;
          need(m.segment===s.id&&m.source===s.source&&integer(m.frames?.[0],0,a.declaredFrames-1),
            'frame ownership escaped its authored segment/source');
          rows.push({outFrame,segment:s.id,source:s.source,sourceFrame:m.frames[0],
            pcm:[clockSample(outFrame),clockSample(outFrame+1)]});
        }
      }
    }
    const requiredSources=[...use.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    let captionInput=null;
    if(captions!==undefined){
      fields(captions,['sourceCues','editCues','overlap','layout']);
      fields(captions.layout,['style','slots','protect','safe','jumpPenalty','quietGapMs']);
      need(captions.layout.style&&Array.isArray(captions.layout.slots),'caption styling and slots are required');
      const p=captionMap.plan({edit,...(captions.sourceCues!==undefined?{sourceCues:captions.sourceCues}:{}),
        ...(captions.editCues!==undefined?{editCues:captions.editCues}:{})});
      need(p.state==='projected','source caption mapping is blocked');
      const q=captionMap.layoutInput(p,{overlap:captions.overlap??'block'});
      need(q.state==='ready','caption excerpt has no usable text or conflicting cues: '+(q.reason??q.state));
      // Whole-millisecond WebVTT endpoints must stay within the exact picture
      // clock. The authoring projection uses nearest ms; only clamp a terminal
      // sub-millisecond round-up (never silently drop a collapsed cue).
      const last=Math.floor(rows.length*den*1000/num),tail=q.inputs.cues.at(-1),delta=Math.max(0,tail.toMs-last);
      need(delta<=1&&tail.fromMs<tail.toMs-delta,'caption endpoint falls outside mastered picture time');
      tail.toMs-=delta;
      // Whether they fit is seen on the real picture; that the layout says something that can be used is seen here.
      makeSubtitles({GtaError}).globals.subtitleLayout.plan({...captions.layout,frame:camera?.binding.raster??[1920,1080],cues:q.inputs.cues});
      captionInput={input:q.inputs,provenance:q.provenance,roundingTrimMs:delta,suppressedHoldCount:q.suppressedHoldCount};
    }
    const metadata={format,revision,rate,transfer,fadeMs,turnover:{format:turnover.format,name:turnover.name,
      globalStartFrame:turnover.globalStartFrame??0,placeholders:true,edit},
      ...(camera?{camera:camera.binding}:{}),...(captions?{captions}:{})};
    const r={state:'planned',packageKey:hash(stableReviewJSON(metadata)),title:turnover.name,revision,
      clock:{rate,fps:p.fps,frames:p.outputFrames,sampleRate:hz,contentSamples:clockSample(p.outputFrames),
        containerSamples:Math.ceil(p.outputFrames*den*hz/num)},transfer,requiredSources,
      shots:shot.manifest.map(x=>({id:x.id,source:x.source,atFrame:x.atFrame,endFrame:x.endFrame,mode:x.mode,
        planKey:x.planKey,sourceRange:x.sourceRange})),
      expectedArtifacts:['review-video','editorial-timeline','bound-source-pictures','edit-mix','technical-receipt','delivery-bag',
        ...(camera?['camera-handoff']:[]),...(captionInput?['subtitle-track']:[])],...(camera?{camera:camera.binding}:{}),
      ...(captionInput?{captionPlan:{state:'projected',outputCues:captionInput.input.cues.length,transcriptVerified:null}}:{}),
      mediaVerified:null,sourceSyncVerified:null,gameVerified:null,limits};
    hidden.set(r,structuredClone({metadata,rows,requiredSources,clock:r.clock,shots:r.shots,camera:camera?.handoff??null,captionInput}));
    return r;
  }
  function plan(raw){return compile(raw);}
  function fromCamera(raw,options){
    const c=clone(raw),o=clone(options);
    fields(o,['revision','rate','transfer','deliveryFormat','fadeMs','captions']);
    need(c&&c.format==='auteur.camera-editorial/1'&&c.source==='authored-camera-editorial-proxy'&&c.visualConfirmed===null&&
      c.mediaVerdict===null&&typeof c.packageKey==='string'&&/^[a-f0-9]{64}$/.test(c.packageKey)&&
      c.clock&&c.clock.sourceFrameZero===0&&integer(c.clock.frames,2,192)&&
      Array.isArray(c.formats)&&Array.isArray(c.shots)&&c.shots.length>0&&c.shots.length<=8&&c.edit&&
      c.turnover?.placeholders===true&&stableReviewJSON(c.turnover.edit)===stableReviewJSON(c.edit),
      'need an authored camera handoff, not preview bytes or an independent edit');
    need(typeof o.deliveryFormat==='string','choose a declared camera delivery format');
    const chosen=c.formats.filter(f=>f.id===o.deliveryFormat);
    need(chosen.length===1&&Array.isArray(chosen[0].raster)&&chosen[0].raster.length===2&&
      integer(chosen[0].raster[0],16,960)&&integer(chosen[0].raster[1],16,540),
      'camera delivery raster must be supported by Review Press');
    need(c.edit.fps===c.clock.fps&&Array.isArray(c.edit.segments)&&c.edit.segments.length===c.shots.length&&
      Array.isArray(c.edit.beats),'camera handoff clock and shot ownership must agree with its own edit');
    let at=0;
    for(const [i,s] of c.shots.entries()){
      const a=c.edit.segments[i],b=s.endFrame;
      need(id(s.id)&&id(s.source)&&id(s.camera)&&s.atFrame===at&&integer(b,at+1,c.clock.frames)&&
        a.id===s.id&&a.source===s.source&&a.outputFrames===b-at&&Array.isArray(a.pins)&&a.pins.length===2&&
        a.pins[0]?.at===0&&a.pins[0]?.frame===at&&a.pins[1]?.at===b-at&&a.pins[1]?.frame===b&&
        c.edit.sources?.[s.source]?.fps===c.clock.fps&&c.edit.sources[s.source].frames===c.clock.frames,
        'camera handoff has a stale or malformed shot span');
      const matched=c.edit.beats.filter(x=>x.segment===s.id);
      need(Array.isArray(s.cues)&&s.cues.length===matched.length&&s.cues.every((x,j)=>x.id===matched[j].id&&
        x.frame===matched[j].atFrame&&x.frame===matched[j].sourceFrame&&integer(x.frame,at,b-1)),
        'camera handoff cue frames no longer match the source edit');
      at=b;
    }
    need(at===c.clock.frames,'camera shot sequence does not cover the whole candidate');
    need(c.handoffKey===handoffKeyOf(c),'the camera handoff was changed after cameraEditorial.handoff gave it: hand it over as it is');
    const {deliveryFormat,...config}=o;
    return compile({format:'auteur.review-press/1',...config,turnover:c.turnover},{
      binding:{upstreamPackageKey:c.packageKey,manifestSha256:hash(stableReviewJSON(c)),
        deliveryFormat,raster:chosen[0].raster,verification:'declared-authored-camera-handoff'},handoff:c});
  }
  function local(p){
    const a=hidden.get(p);
    need(a,'use the original reviewPress.plan receipt');return structuredClone(a);
  }
  function frames(p,from,count){
    const a=hidden.get(p);
    need(a&&integer(count,1,12)&&integer(from,0,a.rows.length-count),'need original plan and 1..12 contained frames');
    return {state:'mapped',rows:a.rows.slice(from,from+count).map(x=>({...x,pcm:x.pcm.slice()})),mediaVerified:null,gameVerified:null};
  }
  return {globals:{reviewPress:{plan,fromCamera,frames}},local};
}
