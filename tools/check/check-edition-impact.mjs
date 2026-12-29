#!/usr/bin/env node
// Recipient impact only. Do not copy, amend or publish any actual share output.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install} from '../../mcp/lang/modules/edition_impact.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {decodeReviewJSON} from '../post/read-review-bag.mjs';
import {checkEditionGuard} from './check-edition-guard.mjs';
import {buildScreeningWindow} from '../export/export-screening-window.mjs';

const tool=install({GtaError:Error});
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('edition impact: '+why);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function localPath(root,name){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit input must stay inside the local directory without symlinks');
  return actual;
}
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function prior(root,w){
  const p=localPath(root,w.priorFolder);
  need(lstatSync(p).isDirectory()&&same(readdirSync(p).sort(),['local-proof.json','share']),
    'prior '+w.id+' is not an exact Screening Window folder');
  const share=localPath(root,join(w.priorFolder,'share')),names=w.captions==='whole-cues'?['screening.mov','screening.vtt']:['screening.mov'];
  need(lstatSync(share).isDirectory()&&same(readdirSync(share).sort(),names),'prior '+w.id+' share has an unexpected asset or scope');
  const proof=file(join(p,'local-proof.json'),2<<20);
  need(sha(proof)===w.priorProofSha256,'prior '+w.id+' local proof digest disagrees with separately pinned original');
  const o=decodeReviewJSON(proof);
  need(o.state==='verified-local-screening-copy'&&o.original?.archiveSha256===w.old.archive.archiveSha256&&o.original?.packageKey===w.old.archive.packageKey&&
    same(o.global,w.global)&&same(o.relative,w.relative)&&
    (w.audio==='omit'?o.audio?.mode==='omitted-no-audio-track':Number.isInteger(o.audio?.samples)&&o.audio.samples>0)&&
    (w.captions==='omit'?o.captions?.mode==='omitted-no-sidecar':o.captions?.mode==='whole-cues'),
    'prior '+w.id+' disclosure scope or source edition does not match the authorized slot');
  return {proof,share};
}
function verifiedPrior(p,w,root){
  const x=buildScreeningWindow(w.old,root);
  need(!x.blocked&&p.proof.equals(bytes(x.proof)),'prior '+w.id+' private receipt differs from reproduced original screening');
  for(const [name,b] of Object.entries(x.product))
    need(file(join(p.share,name),128<<20).equals(b),'prior '+w.id+' share bytes differ from reproduced allowed output');
  return x;
}
function relation(a,b,w,g){
  const changedFrames=a.proof.picture.sourceRgbSha256.flatMap((h,f)=>h===b.proof.picture.sourceRgbSha256[f]?[]:[w.global[0]+f]);
  const expected=g.picture.changedFrames.filter(f=>f.editorialFrame>=w.global[0]&&f.editorialFrame<w.global[1]).map(f=>f.editorialFrame);
  need(same(changedFrames,expected),'candidate '+w.id+' picture effect does not match separately verified retake change map');
  const audio=w.audio==='exact-pcm'?{included:true,before:a.proof.audio.sha256PCM,after:b.proof.audio.sha256PCM,
    samples:a.proof.audio.samples,sampleRange:a.proof.audio.originalSampleRange}:null;
  if(audio)need(audio.samples===b.proof.audio.samples&&same(audio.sampleRange,b.proof.audio.originalSampleRange),'candidate '+w.id+' widened exact audio samples');
  const audioChanged=audio?audio.before!==audio.after:false;
  const captionsIncluded=w.captions==='whole-cues';
  if(captionsIncluded)need(a.product['screening.vtt'].equals(b.product['screening.vtt']),'candidate '+w.id+' changed previously verified literal caption scope');
  const byteIdentical=Object.keys(a.product).every(n=>b.product[n]?.equals(a.product[n]))&&same(Object.keys(a.product).sort(),Object.keys(b.product).sort());
  need(!(byteIdentical&&(changedFrames.length||audioChanged)),'equal bytes cannot contradict independently decoded RGB or PCM');
  const impact=changedFrames.length||audioChanged?'replacement-required-decoded-content-changed':
    byteIdentical?'existing-share-bytes-exactly-reusable':'replacement-required-container-bytes-differ';
  return {id:w.id,global:w.global,mode:{audio:w.audio,captions:w.captions},impact,
    change:{pictureFrames:changedFrames,audio:audio?{...audio,changed:audioChanged}:{included:false},captions:captionsIncluded?{included:true,changed:false}:{included:false}},
    originalScreeningPrivateProofSha256:w.priorProofSha256,newTechnicalProofPreviewSha256:sha(bytes(b.proof)),
    originalShare:a.proof.shareFiles,candidateSharePreview:b.proof.shareFiles,approvalInherited:false,written:false};
}
export function checkEditionImpact(input,root){
  root=realpathSync(root);
  const x=tool.globals.editionImpact.plan(input);
  if(x.state==='blocked')return {blocked:x};
  const {m,r,specs}=tool.local(x);
  const guardFile=file(localPath(root,m.editionProof.file),2<<20);
  need(sha(guardFile)===m.editionProof.sha256,'Edition Guard receipt differs from separately pinned original digest');
  const seen=specs.map(w=>prior(root,w)),g=checkEditionGuard(m.editionGuard,root);
  if(g.state!=='verified-scoped-edition')return {blocked:{state:'blocked',reason:'edition_guard_replay_withheld',guardState:g.state,gameVerified:null}};
  need(guardFile.equals(bytes(g)),'reconstructed Edition Guard receipt differs from the accepted retake');
  const windows=[];
  for(const [i,w] of specs.entries()){
    const a=verifiedPrior(seen[i],w,root),b=buildScreeningWindow(w.next,root);
    if(b.blocked)return {blocked:{state:'blocked',reason:'candidate_cannot_preserve_original_disclosure_window',id:w.id,detail:b.blocked,gameVerified:null}};
    windows.push(relation(a,b,w,g));
  }
  const impact={format:'auteur.edition-impact-receipt/1',state:'verified-edition-delivery-impact',inputSha256:r.inputSha256,
    title:r.title,editionGuard:{receiptFileSha256:m.editionProof.sha256,baselineArchiveSha256:g.baseline.archiveSha256,
      candidateArchiveSha256:g.candidate.archiveSha256,baselinePackageKey:g.baseline.packageKey,candidatePackageKey:g.candidate.packageKey},
    windows,reuse:windows.filter(k=>k.impact==='existing-share-bytes-exactly-reusable').map(k=>k.id),
    replace:windows.filter(k=>k.impact!=='existing-share-bytes-exactly-reusable').map(k=>k.id),
    replacedFiles:0,approvalInherited:false,publishingAuthorized:false,gameVerified:null,scope:r.scope};
  return {report:{...impact,sha256:witnessDigest(impact)}};
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/check/check-edition-impact.mjs --spec IMPACT.json --out NEW-report.json | --verify EXISTING-report.json');
  const cfg=resolve(args[1]),out=resolve(args[3]),mode=args[2],data=decodeReviewJSON(file(cfg,144<<10));
  need(/\.json$/i.test(out),'output or proof must be a named .json file');
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new output required; existing file never overwritten');
  const x=checkEditionImpact(data,dirname(cfg));
  if(x.blocked){process.exitCode=2;process.stdout.write(bytes(x.blocked));return;}
  const b=bytes(x.report);
  if(mode==='--verify')need(file(out,2<<20).equals(b),'stored report differs from independently verified impact');
  else writeFileSync(out,b,{flag:'wx',mode:0o600});
  process.stdout.write(b);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
