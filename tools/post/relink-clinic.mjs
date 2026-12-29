#!/usr/bin/env node
// Propose and then explicitly approve exact, editable relinks; never update a supplied file.
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync,rmSync,realpathSync,existsSync } from 'node:fs';
import { join,resolve,dirname,basename,relative,isAbsolute,sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { tmpdir } from 'node:os';
import { install as makeClinic } from '../../mcp/lang/modules/relink_clinic.mjs';
import { stableReviewJSON } from '../../mcp/lang/modules/review_press.mjs';
import { portablePath } from '../../mcp/lang/modules/delivery_bag.mjs';
import { probeVideo } from './conform-edit-picture.mjs';
import { reopenReviewDesk,videoShape,frameHashes,sourceCheck } from './reopen-review-bag.mjs';
import { sha,digest,decodeReviewJSON,maxArchive } from './read-review-bag.mjs';

const need=(x,msg)=>{if(!x)throw new Error('Relink Clinic: '+msg);};
const same=(a,b)=>stableReviewJSON(a)===stableReviewJSON(b);
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-8;
const maxCandidate=72*1024*1024;
const otioChecker=String.raw`
import sys, json
from pathlib import Path
import opentimelineio as otio
f=Path(sys.argv[1])
t=otio.adapters.read_from_file(str(f))
if len(t.video_tracks())!=1 or len(t.audio_tracks())!=1 or len(t.audio_tracks()[0])!=1:
    raise ValueError("unexpected actual OTIO track structure")
def shape(c):
    target=c.media_reference.target_url
    if not (f.parent/target).is_file():
        raise ValueError("unresolved actual OTIO relink")
    r=c.source_range
    return dict(target=target,start=r.start_time.value,rate=r.start_time.rate,
        duration=r.duration.value,durationRate=r.duration.rate)
print(json.dumps(dict(editDuration=t.duration().rescaled_to(float(sys.argv[2])).value,
    v=[shape(c) for c in t.video_tracks()[0]], a=shape(t.audio_tracks()[0][0]),
    version=otio.__version__)))
`;

function videoRate(r){
  need(typeof r==='string'&&/^[1-9]\d{0,6}\/[1-9]\d{0,5}$/.test(r),'invalid certified source rate');
  return r.split('/').map(Number).reduce((a,b)=>a/b);
}
function available(start,length,rate){
  return {OTIO_SCHEMA:'TimeRange.1',start_time:{OTIO_SCHEMA:'RationalTime.1',value:start,rate},
    duration:{OTIO_SCHEMA:'RationalTime.1',value:length,rate}};
}
function clipRefs(doc){
  need(doc?.OTIO_SCHEMA==='Timeline.1'&&doc.tracks?.OTIO_SCHEMA==='Stack.1'&&
    doc.tracks.children?.length===2,'current file is not the supported two-track OTIO delivery');
  const [v,s]=doc.tracks.children;
  need(v.kind==='Video'&&s.kind==='Audio'&&Array.isArray(v.children)&&Array.isArray(s.children)&&
    s.children.length===1&&v.children.length>=1&&v.children.length<=8,'current track layouts differ from accepted delivery');
  const entries=v.children.map(x=>[x.name,x]);entries.push(['@mix',s.children[0]]);
  need(new Set(entries.map(([n])=>n)).size===entries.length&&entries.every(([,c])=>c.OTIO_SCHEMA==='Clip.2'),
    'current trim IDs are absent or ambiguous');
  return new Map(entries);
}
function reference(c){
  const m=c?.media_references;
  need(c?.active_media_reference_key==='DEFAULT_MEDIA'&&object(m)&&Object.keys(m).length===1&&object(m.DEFAULT_MEDIA),
    'alternate media sources require an explicit editor decision, not an automatic relink');
  return m.DEFAULT_MEDIA;
}
function currentRef(c,b){
  const r=reference(c);
  need(['ExternalReference.1','MissingReference.1'].includes(r.OTIO_SCHEMA)&&
    (r.OTIO_SCHEMA==='MissingReference.1'?!Object.hasOwn(r,'target_url'):typeof r.target_url==='string'&&r.target_url.length<=1024)&&
    (r.available_range===null||r.available_range===undefined||same(r.available_range,b.available_range))&&
    (r.available_image_bounds===null||r.available_image_bounds===undefined||same(r.available_image_bounds,b.available_image_bounds)),
    'the available source changed; an explicit relink is not approval for a new editorial trim');
  // Do not discard extra editor metadata or attachments.
  for(const k of Object.keys(r))need(['OTIO_SCHEMA','target_url','available_range','available_image_bounds','metadata','name'].includes(k),
    'unsupported media reference metadata cannot be silently removed');
  need(same(r.metadata??{},b.metadata??{}),'media reference metadata changed and will not be overwritten');
  return r;
}
function nativeMatch(original,alternate,oldStart,clipLength){
  need(original.length>=alternate.length&&alternate.length>=clipLength&&alternate.length>=2&&new Set(alternate).size>=2,
    'native handles need enough distinct retained source frames');
  const occurrences=[];
  for(let i=0;i+alternate.length<=original.length;i++){
    if(alternate.every((h,j)=>h===original[i+j]))occurrences.push(i);
  }
  need(occurrences.length===1,'lossless handles do not match one unique contiguous source window');
  const pos=occurrences[0],local=oldStart-pos;
  need(local>=0&&local+clipLength<=alternate.length,'candidate handles remove frames used by the authored edit');
  return {origin:pos,newStart:local};
}
function writeInside(root,rel,b){
  need(portablePath(rel),'unsupported output media path');
  const p=join(root,...rel.split('/'));
  mkdirSync(dirname(p),{recursive:true,mode:0o700});writeFileSync(p,b,{flag:'wx',mode:0o600});return p;
}
function official(file,doc,expectedDuration,fps){
  const proc=spawnSync(python(),['-c',otioChecker,file,String(fps)],{timeout:300000,maxBuffer:512*1024,windowsHide:true});
  need(!proc.error&&proc.status===0,'official OpenTimelineIO did not reopen the repaired links: '+
    String(proc.error??proc.stderr??'').trim().slice(0,480));
  const q=JSON.parse(proc.stdout.toString('utf8')),clips=clipRefs(doc);
  const x=[...clips].map(([,c])=>({target:reference(c).target_url,start:c.source_range.start_time.value,
    rate:c.source_range.start_time.rate,duration:c.source_range.duration.value,durationRate:c.source_range.duration.rate}));
  need(same(q.v,x.slice(0,-1))&&same(q.a,x.at(-1))&&near(q.editDuration,expectedDuration),
    'official editor serialization did not preserve the checked trims and edit clock');
  return {version:q.version,relinkedClips:x.length,frames:q.editDuration};
}
const losslessMode='native-handles';

export function proposeRelink(raw,archive,currentBytes,load){
  const host=makeClinic({GtaError:Error}),plan=host.globals.relinkClinic.plan(raw),cfg=host.local(plan);
  need(Buffer.isBuffer(currentBytes)&&currentBytes.length>0&&currentBytes.length<=1024*1024&&
    sha(currentBytes)===cfg.currentSha256,'current editor document SHA-256 disagrees with the approved starting point');
  need(typeof load==='function','expected a bounded explicit replacement loader');
  const desk=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256:cfg.archiveSha256,
    ...(cfg.packageKey?{packageKey:cfg.packageKey}:{})},archive);
  const stored=new Map(desk.files),base=decodeReviewJSON(stored.get('edit.otio')),current=decodeReviewJSON(currentBytes),
    author=decodeReviewJSON(stored.get('authoring.json')),proof=decodeReviewJSON(stored.get('technical-proof.json'));
  const verified=desk.report,canonical=clipRefs(base),before=clipRefs(current);
  const normal=structuredClone(current),normalized=clipRefs(normal);
  need(before.size===canonical.size&&[...canonical.keys()].every(k=>before.has(k)),'current document is not the same edit');
  const scopes=new Map(cfg.bindings.map(b=>[b.clip,b]));
  for(const key of scopes.keys()){
    need(canonical.has(key),'no accepted clip named '+key);
    const original=canonical.get(key),old=before.get(key);
    currentRef(old,reference(original));
    normalized.get(key).media_references=structuredClone(original.media_references);
  }
  need(same(normal,base),'the current document contains other editorial changes; no permission to overwrite them');
  const result=structuredClone(current),out=clipRefs(result),assets=new Map(),discovered=[];
  const oldMedia=new Map(),readCache=new Map(),frameCache=new Map();
  const work=mkdtempSync(join(tmpdir(),'auteur-relink-clinic-'));
  let receivedBytes=0,officialReceipt=null;
  try {
    function stage(name,b){
      const ext=name.split('.').at(-1).toLowerCase(),k=sha(b)+'.'+ext;
      if(oldMedia.has(k))return oldMedia.get(k);
      const n=join(work,'source-'+oldMedia.size+'.'+ext);writeFileSync(n,b,{flag:'wx',mode:0o600});oldMedia.set(k,n);
      return n;
    }
    function get(b){
      if(readCache.has(b.file)){
        const q=readCache.get(b.file);need(sha(q)===b.sha256,'same replacement path has conflicting approved digests');return q;
      }
      const q=load(b.file,maxCandidate-receivedBytes);
      need(Buffer.isBuffer(q)&&q.length>0&&receivedBytes+q.length<=maxCandidate&&sha(q)===b.sha256,
        'replacement file bytes do not match approved SHA-256 for '+b.clip);
      readCache.set(b.file,q);receivedBytes+=q.length;return q;
    }
    function outputRef(oldRef,target,start,length,rate,clip){
      const r=structuredClone(oldRef);
      r.OTIO_SCHEMA='ExternalReference.1';
      r.target_url=target;
      r.available_range=available(0,length,rate);
      clip.media_references.DEFAULT_MEDIA=r;
      clip.source_range.start_time.value=start;
    }
    for(const [key,baseClip] of canonical){
      const newClip=out.get(key),old=reference(before.get(key)),original=reference(baseClip),binding=scopes.get(key);
      const source=stored.get(original.target_url);
      need(source,'accepted original media is missing');
      if(!binding){
        assets.set(original.target_url,source);continue;
      }
      let bytes=source,target=original.target_url,ext=target.split('.').at(-1).toLowerCase();
      const verifiedOldSha=sha(source),oldStart=baseClip.source_range.start_time.value,
        oldLength=baseClip.source_range.duration.value,oldRate=baseClip.source_range.start_time.rate;
      let start=oldStart,length=original.available_range.duration.value,proofMatch={kind:'same-sha256',sourceSHA256:verifiedOldSha};
      if(binding.mode!=='bundled'){
        bytes=get(binding);
        if(binding.mode==='exact-copy')need(binding.sha256===verifiedOldSha,'exact-copy must be byte-identical to the accepted original');
        else{
          const l=verified.links.find(x=>x.clip===key),id=baseClip.metadata?.auteur?.source,
            take=author.sources.find(s=>s.id===id)?.picture;
          need(binding.mode===losslessMode&&l?.mode==='native'&&take&&take.path===original.target_url&&
            Number.isSafeInteger(oldStart)&&Number.isSafeInteger(oldLength),
            'lossless handles are restricted to native whole-frame picture trims');
          const raster=verified.checked.raster,fps=videoRate(take.rate);
          const f=stage(binding.file,bytes),p=stage(original.target_url,source);
          function reread(file,n){
            if(frameCache.has(file))return frameCache.get(file);
            const q=videoShape(file,take.rate,n,raster,'native relink source');
            sourceCheck(q,take.encoding,author.authoredPlan.transfer);
            const hashes=frameHashes(file,raster,'native relink frame read');
            need(hashes.length===n,'native relink did not re-decode the full source window');
            frameCache.set(file,hashes);return hashes;
          }
          length=probeVideo(f,fps,null,true).frames;
          const originalFmt=probeVideo(p,fps,take.frames,true),replacementFmt=probeVideo(f,fps,length,true);
          for(const tag of ['transfer','primaries','matrix','range']){
            const previous=originalFmt[tag],next=replacementFmt[tag];
            need([null,'unknown','unspecified','reserved'].includes(previous)||previous===next,
              'replacement stripped or changed declared source color signaling: '+tag);
          }
          const originalFrames=reread(p,take.frames),replacementFrames=reread(f,length);
          const match=nativeMatch(originalFrames,replacementFrames,oldStart,oldLength);
          start=match.newStart;ext=binding.file.split('.').at(-1).toLowerCase();
          proofMatch={kind:'unique-consecutive-decoded-source-frames',sourceSHA256:verifiedOldSha,
            matchingOriginInOriginalFile:match.origin,matchingFrameCount:length,
            preservedUsedFrames:{original:[oldStart,oldStart+oldLength],replacement:[start,start+oldLength]},
            decodedFrameListSha256:sha(Buffer.from(replacementFrames.join('\n')+'\n')),rate:take.rate};
        }
        target='relinks/media-'+binding.sha256.slice(0,32)+'.'+ext;
      }
      if(assets.has(target))need(sha(assets.get(target))===sha(bytes),'different media unexpectedly share a destination');
      assets.set(target,bytes);
      outputRef(original,target,start,length,oldRate,newClip);
      discovered.push({clip:key,mode:binding.mode,
        before:{refKind:old.OTIO_SCHEMA,referenceSha256:sha(Buffer.from(stableReviewJSON(old))),start:oldStart,
          duration:oldLength,rate:oldRate,availableFrames:old.available_range?.duration?.value??null},
        after:{target,sha256:sha(bytes),bytes:bytes.length,start,duration:oldLength,rate:oldRate,availableFrames:length},
        evidence:proofMatch});
    }
    // Prove all changes are restricted to the explicitly selected external link,
    // its actual available range, and the earned source-frame origin only.
    const recheck=structuredClone(result);
    for(const [id,c] of clipRefs(recheck))if(scopes.has(id)){
      const old=canonical.get(id);
      c.media_references=structuredClone(old.media_references);
      c.source_range.start_time.value=old.source_range.start_time.value;
    }
    need(same(recheck,base),'repair changed editorial intent outside the approved relink scope');
    const changed=discovered.filter(x=>x.before.refKind==='MissingReference.1'||
      before.get(x.clip).media_references.DEFAULT_MEDIA.target_url!==x.after.target||x.before.start!==x.after.start||
      x.before.availableFrames!==x.after.availableFrames);
    need(changed.length===cfg.bindings.length,'an approved clip did not need a relink; remove no-op bindings');
    const outBytes=json(result),stageOut=join(work,'reopened');
    if(cfg.requireOtio){
      mkdirSync(stageOut,{mode:0o700});
      for(const [n,b] of assets)writeInside(stageOut,n,b);
      const f=writeInside(stageOut,'edit.otio',outBytes);
      const fps=videoRate(verified.checked.rationalRate);
      officialReceipt=official(f,result,verified.checked.pictureFrames,fps);
    }
    const report={format:'auteur.relink-clinic-proposal/1',state:'proposed',archiveSha256:cfg.archiveSha256,
      acceptedPackageKey:verified.packageKey,currentSha256:cfg.currentSha256,originalAcceptedOTIOSha256:sha(stored.get('edit.otio')),
      repairedOTIOSha256:sha(outBytes),acceptedReviewMOVSha256:proof.sha256,changes:discovered,
      unchangedEditableClips:canonical.size-discovered.length,unchangedIntentSha256:sha(Buffer.from(stableReviewJSON(recheck))),
      actualOpenTimelineIO:officialReceipt,creativeChangeAllowed:false,creativeApproved:null,editorPlaybackVerified:null,
      sourceSyncVerified:null,gameVerified:null};
    const approvalKey=sha(Buffer.from(stableReviewJSON({format:cfg.format,requireOtio:cfg.requireOtio,
      bindings:cfg.bindings,report})));
    const evidence={...report,approvalKey};
    return {report:evidence,data:outBytes,assets};
  }finally{rmSync(work,{recursive:true,force:true});}
}
function readLocal(file,max){
  const p=realpathSync(file),s=statSync(p);
  need(s.isFile()&&s.size>0&&s.size<=max,'need a bounded explicit local input file');
  const b=readFileSync(p);need(b.length===s.size,'input changed while reading');return b;
}
function inside(root,target){
  const p=relative(root,target);
  return Boolean(p&&p!=='..'&&!p.startsWith('..'+sep)&&!isAbsolute(p));
}
function publish(out,x,approvalKey){
  need(digest(approvalKey)&&approvalKey===x.report.approvalKey,'approval key is stale or does not bind this exact proposal');
  const dest=resolve(out),name=basename(dest);
  need(portablePath(name)&&!name.includes('/')&&!existsSync(dest),'output must be a fresh simple local directory');
  const parent=realpathSync(dirname(dest)),root=join(parent,name);
  mkdirSync(root,{mode:0o700});
  for(const [n,b] of x.assets)writeInside(root,n,b);
  writeInside(root,'edit.otio',x.data);
  writeInside(root,'relink-proof.json',json({...x.report,state:'applied'}));
}
function main(args){
  need((args.length===8||args.length===12)&&args[0]==='--spec'&&args[2]==='--archive'&&args[4]==='--current'&&
    args[6]==='--media-root'&&(args.length===8||args[8]==='--approve'&&args[10]==='--out'),
    'usage: node tools/post/relink-clinic.mjs --spec repair.json --archive review.tar --current broken.otio --media-root takes [--approve KEY --out new-folder]');
  const config=decodeReviewJSON(readLocal(args[1],32768)),root=realpathSync(args[7]);
  need(statSync(root).isDirectory(),'media root is not a directory');
  const r=proposeRelink(config,readLocal(args[3],maxArchive),readLocal(args[5],1024*1024),(file,cap)=>{
    const actual=realpathSync(resolve(root,file));
    need(inside(root,actual),'replacement media must stay inside the explicit local media root');
    return readLocal(actual,cap);
  });
  const applied=args.length===12;
  if(applied)publish(args[11],r,args[9]);
  process.stdout.write(JSON.stringify({...r.report,state:applied?'applied':'proposed',output:applied?'edit.otio':null},null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
