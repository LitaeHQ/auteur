#!/usr/bin/env node
// Compare two original technical archives by actual reviewed pixels and PCM.
// No patch application, retime, regrade, archive rewriting or approval.
import {createHash} from 'node:crypto';
import {lstatSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/edition_guard.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {readReviewBag,decodeReviewJSON,maxArchive} from '../post/read-review-bag.mjs';
import {reopenReviewDesk} from '../post/reopen-review-bag.mjs';
import {decodeStereoPCM16} from '../post/mux-proxy-preview.mjs';

const tool=install({GtaError:Error});
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('edition guard: '+why);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function source(root,name,max){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit archive must stay inside the local spec directory without symlinks');
  return file(actual,max);
}
function reopen(root,ref,acceptance){
  const bytes=source(root,ref.file,maxArchive);
  const out=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256:ref.archiveSha256,packageKey:ref.packageKey,
    requireSubtitles:acceptance.requireSubtitles,requireOtio:acceptance.requireOtio},bytes).report;
  const bag=readReviewBag(bytes,ref.archiveSha256),open=(f,role)=>bag.open(f,role),q=decodeReviewJSON(open('technical-proof.json','technical-receipt').bytes),
    a=decodeReviewJSON(open('authoring.json','production-notes').bytes),mix=open('edit-mix.wav','source-media'),cap=bag.byPath.has('captions.vtt')?open('captions.vtt','subtitle-track'):null;
  need(out.state==='accepted'&&out.packageKey===ref.packageKey,'archive must be an independently accepted exact local review');
  const owners=new Map(a.sources.map(s=>[s.id,s.picture]));
  return {v:q.exactFrames.map(f=>{
    const p=owners.get(f.source);need(!!p,'decoded frame lacks original source owner');
    return {sha256RGB:f.sha256RGB,owner:{originalPictureSha256:p.sha256,sourceFrame0:p.sourceFrame0,sourceFrame:f.sourceFrame,fileFrame:f.fileFrame}};
  }),clock:{globalStartFrame:a.authoredPlan.turnover.globalStartFrame??0,rate:q.clock.rate,frames:q.clock.frames,sampleRate:q.clock.sampleRate,
    contentSamples:q.clock.contentSamples,containerSamples:q.clock.containerSamples},raster:[q.picture.width,q.picture.height],transfer:a.authoredPlan.transfer,
  movie:open('review.mov','review-video').bytes,mix:decodeStereoPCM16(mix.bytes),captions:cap,proof:{revision:out.revision,archiveSha256:ref.archiveSha256,
    packageKey:ref.packageKey,movieSha256:q.sha256,editMixSha256:mix.entry.sha256,officialOpenTimelineIO:out.checked.openTimelineIO}};
}
function getFrames(path,indices,stride){
  const expr='select='+indices.map(i=>'eq(n\\,'+i+')').join('+');
  const p=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0',
    '-use_absolute_path','0','-noautorotate','-i',path,'-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf',expr,
    '-fps_mode','passthrough','-pix_fmt','rgb24','-c:v','rawvideo','-threads:v','1','-f','rawvideo','pipe:1'],
    {timeout:300000,maxBuffer:stride*indices.length+65536,windowsHide:true});
  if(p.error)throw p.error;
  need(p.status===0&&p.stdout.length===stride*indices.length,'could not independently decode exact comparison frames');
  return p.stdout;
}
export function checkEditionGuard(input,root){
  root=realpathSync(root);
  const p=tool.globals.editionGuard.plan(input),{m,r}=tool.local(p);
  const A=reopen(root,m.baseline,m),B=reopen(root,m.candidate,m);
  const fixed={format:'auteur.edition-guard-receipt/1',inputSha256:r.inputSha256,title:m.title,baseline:A.proof,candidate:B.proof,
    clock:r.clock,transfer:r.transfer,raster:r.raster,gameVerified:null,approval:null,promoted:false};
  for(const [id,x] of [['baseline',A],['candidate',B]])
    if(!same(x.clock,r.clock)||!same(x.raster,r.raster)||x.transfer!==r.transfer)
      return {...fixed,state:'withheld',reason:'recipient_clock_raster_or_transfer_mismatch',which:id,actual:{clock:x.clock,raster:x.raster,transfer:x.transfer}};
  const [width,height]=r.raster,stride=width*height*3;
  const violations=[],remember=x=>{if(violations.length<32)violations.push(x);};
  const plannedPic=m.picture.map(x=>({...x,changedFrames:new Set(),changedPixels:0})),plannedSound=m.sound.map(x=>({...x,changedChannelSamples:0}));
  const forFrame=Array.from({length:m.frames},(_,i)=>plannedPic.filter(w=>i>=w.from&&i<w.to));
  let changedPixels=0,unauthorizedPixels=0,unauthorizedOwnerFrames=m.pinUnchangedPictureOwners?0:null;
  const frames=[],changed=A.v.flatMap((f,i)=>f.sha256RGB===B.v[i].sha256RGB?[]:[i]);
  if(m.pinUnchangedPictureOwners)for(let f=0;f<A.v.length;f++)if(!forFrame[f].length&&!same(A.v[f].owner,B.v[f].owner)){
    unauthorizedOwnerFrames++;remember({kind:'unscoped-picture-owner',frame:f,editorialFrame:r.clock.globalStartFrame+f,original:A.v[f].owner,candidate:B.v[f].owner});
  }
  if(changed.length){
    const work=mkdtempSync(join(tmpdir(),'auteur-edition-guard-'));
    try{
      const a=join(work,'baseline.mov'),b=join(work,'candidate.mov');
      writeFileSync(a,A.movie,{flag:'wx'});writeFileSync(b,B.movie,{flag:'wx'});
      for(let start=0;start<changed.length;start+=8){
        const group=changed.slice(start,start+8),aa=getFrames(a,group,stride),bb=getFrames(b,group,stride);
        for(const [k,f] of group.entries()){
          const off=k*stride,lo=aa.subarray(off,off+stride),hi=bb.subarray(off,off+stride),rules=forFrame[f];
          need(sha(lo)===A.v[f].sha256RGB&&sha(hi)===B.v[f].sha256RGB,'decoded comparison pair lacks reopened original frame ownership');
          let n=0,un=0;
          for(let y=0;y<height;y++)for(let x=0;x<width;x++){
            const t=3*(y*width+x);
            if(lo[t]===hi[t]&&lo[t+1]===hi[t+1]&&lo[t+2]===hi[t+2])continue;
            n++;
            const vote=rules.find(q=>q.rect[0]<=x&&x<q.rect[2]&&q.rect[1]<=y&&y<q.rect[3]);
            if(vote){vote.changedPixels++;vote.changedFrames.add(f);}
            else{un++;remember({kind:'unauthorized-pixel',frame:f,editorialFrame:r.clock.globalStartFrame+f,x,y,
              baseline:[lo[t],lo[t+1],lo[t+2]],candidate:[hi[t],hi[t+1],hi[t+2]]});}
          }
          changedPixels+=n;unauthorizedPixels+=un;
          frames.push({frame:f,editorialFrame:r.clock.globalStartFrame+f,changedPixels:n,unauthorizedPixels:un,
            beforeSha256RGB:A.v[f].sha256RGB,afterSha256RGB:B.v[f].sha256RGB});
        }
      }
    }finally{rmSync(work,{force:true,recursive:true});}
  }
  const ao=A.mix,bo=B.mix,cap=r.clock.containerSamples;
  need(ao.rate===48000&&bo.rate===48000&&ao.frames===cap&&bo.frames===cap,'wrong exact stereo PCM clock');
  let changedChannelSamples=0,unauthorizedChannelSamples=0;
  for(let f=0;f<cap;f++)for(const [i,channel] of ['left','right'].entries()){
    const k=4*f+2*i,u=ao.pcm.readInt16LE(k),v=bo.pcm.readInt16LE(k);if(u===v)continue;
    changedChannelSamples++;
    const vote=plannedSound.find(q=>q.from<=f&&f<q.to&&q.channels.includes(channel));
    if(vote)vote.changedChannelSamples++;
    else{unauthorizedChannelSamples++;remember({kind:'unauthorized-channel-sample',sample:f,channel,baseline:u,candidate:v});}
  }
  const captionBytesPreserved=!!A.captions===!!B.captions&&(!A.captions||A.captions.bytes.equals(B.captions.bytes));
  if(!captionBytesPreserved)remember({kind:'caption-sidecar-changed',baselineSha256:A.captions?.entry.sha256??null,candidateSha256:B.captions?.entry.sha256??null});
  const pr=plannedPic.map(x=>({...x,changedFrames:x.changedFrames.size,met:x.changedPixels>=x.minChangedPixels&&x.changedFrames.size>=x.minChangedFrames}));
  const ar=plannedSound.map(x=>({...x,met:x.changedChannelSamples>=x.minChangedSamples}));
  for(const x of [...pr,...ar])if(!x.met)remember({kind:'expected-change-not-demonstrated',id:x.id});
  const blocked=unauthorizedPixels>0||unauthorizedChannelSamples>0||unauthorizedOwnerFrames>0||!captionBytesPreserved||[...pr,...ar].some(x=>!x.met);
  const q={...fixed,state:blocked?'withheld':'verified-scoped-edition',picture:{comparedFrames:m.frames,changedPixels,changedFrames:frames,
    unauthorizedPixels,unauthorizedOwnerFrames,rules:pr},sound:{comparedSamples:cap,changedChannelSamples,unauthorizedChannelSamples,rules:ar},
    captionBytesPreserved,captionStatus:A.captions||B.captions?'sidecar':'neither-present',violations,scope:r.scope};
  return {...q,sha256:witnessDigest(q)};
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/check/check-edition-guard.mjs --spec manifest.json --out NEW-proof.json | --verify EXISTING-proof.json');
  const config=resolve(args[1]),out=resolve(args[3]),mode=args[2],v=decodeReviewJSON(file(config,88<<10));
  need(/\.json$/i.test(out),'proof path must end in .json');
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new proof output required; existing file never overwritten');
  const r=checkEditionGuard(v,dirname(config)),b=bytes(r);
  if(r.state==='withheld'){process.stdout.write(b);process.exitCode=2;return;}
  if(mode==='--out')writeFileSync(out,b,{flag:'wx',mode:0o600});
  else need(file(out,2<<20).equals(b),'stored proof differs from independent review replay');
  process.stdout.write(b);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
