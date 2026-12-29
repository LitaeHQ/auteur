#!/usr/bin/env node
// Chain actual independent strict recovery and existing exact witnessed native
// review. No capture, game operations, machine-specific paths or state changes.
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {install} from '../../mcp/lang/modules/cadence_review.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {restorePulldown} from '../post/pulldown-desk.mjs';
import {witnessTake} from '../post/witness-take.mjs';
import {decodeReviewJSON} from '../post/read-review-bag.mjs';

const tool=install({GtaError:Error});
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('cadence review: '+why);};
const cli=fileURLToPath(new URL('./export-witnessed-cut.mjs',import.meta.url));
const fileNames=['cadence-review.json','pulldown-proof.json','review.tar','take-witness.json','witnessed-cut.json'];
const nativeNames=['review.tar','take-witness.json','witnessed-cut.json'];
const limitNames={'cadence-review.json':2<<20,'pulldown-proof.json':2<<20,'review.tar':128<<20,'take-witness.json':4<<20,'witnessed-cut.json':2<<20};
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function localSource(root,name,max){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit input must stay inside the local spec directory without symlinks');
  return file(actual,max);
}
function sortedNames(out,expected){
  need(lstatSync(out).isDirectory()&&JSON.stringify(readdirSync(out).sort())===JSON.stringify(expected),'expected exact review directory, no extra files or directory alias');
}
function ownership(lineage,range,source,label){
  const [a,b]=source,[n,m]=range,inside=u=>u.sample>=a&&u.sample<b;
  const rows=lineage.filter(l=>l.consumed.some(inside));
  need(rows.length===m-n&&rows.every((row,i)=>row.frame===n+i&&row.consumed.length&&row.consumed.every(inside)),
    label+' includes partial or contradictory decoded source-unit ownership');
  return rows;
}
function output(w,mode,out){
  const q=spawnSync(process.execPath,[cli,'--spec',w,mode,out],{encoding:'utf8',timeout:300000,maxBuffer:8<<20,windowsHide:true});
  if(q.error)throw q.error;
  if(q.status===2)return {blocked:decodeReviewJSON(Buffer.from(q.stdout))};
  need(q.status===0,'native review replay failed: '+(q.stderr||q.stdout||'no detail').trim().slice(0,800));
  return {proof:decodeReviewJSON(Buffer.from(q.stdout))};
}
function writeOnce(out,m){
  mkdirSync(out,{mode:0o700});
  try{for(const n of [...fileNames.filter(n=>n!=='cadence-review.json'),'cadence-review.json'])
    writeFileSync(join(out,n),m[n],{mode:0o600,flag:'wx'});
  }catch(e){rmSync(out,{recursive:true,force:true});throw e;}
}
async function verify(input,root,out,mode){
  const plan=tool.globals.cadenceReview.plan(input);if(plan.state==='blocked')return {blocked:plan};
  const {m,r,example}=tool.local(plan);
  if(mode==='--verify')sortedNames(out,fileNames);
  else need(!lstatSync(out,{throwIfNoEntry:false}),'expected new output directory');
  const restored=restorePulldown(m.pulldown,(name,max)=>localSource(root,name,max));
  if(!restored.pass)return {blocked:{state:'blocked',reason:'pulldown_replay_withheld',cadence:restored.report,gameVerified:null}};
  const pull=restored.report,proofBytes=bytes(pull);
  need(sha(proofBytes)===m.pulldownProofSha256,'replayed pulldown proof differs from trusted exact receipt');
  need(sha(restored.movie)===pull.output.sha256&&pull.output.file===example.clip.file&&pull.output.rate===r.native.rate&&
    pull.output.frames===pull.lineage.length&&pull.output.encoding==='full-rgb','recovered movie or native clock differs');
  const rows=ownership(pull.lineage,r.native.range,r.source.range,'cut');
  for(const w of r.windows)ownership(pull.lineage,w.native,w.source,'witness '+w.id);
  for(const k of r.runs)for(const frame of k.referenceFrames)
    need(pull.referenceComparisons.some(p=>p.frame===frame&&p.matched&&p.sha256RGB===pull.lineage[frame].sha256RGB),'held-out recovered anchor not matched');
  const work=mkdtempSync(join(tmpdir(),'auteur-cadence-review-'));
  try{
    const audio=localSource(root,m.sound.file,8<<20);
    need(sha(audio)===m.sound.sha256,'WAV bytes differ from trusted input');
    const wav='pinned-audio.wav';
    writeFileSync(join(work,wav),audio,{flag:'wx'});
    writeFileSync(join(work,example.clip.file),restored.movie,{flag:'wx'});
    const witness={...example,clip:{...example.clip,sha256:pull.output.sha256}};
    const actual=await witnessTake(witness,work);
    if(actual.state!=='sampled-witnesses-met')return {blocked:{state:'blocked',reason:'recovered_source_motion_withheld',witness:actual,gameVerified:null}};
    const cut={format:'auteur.witnessed-cut/1',title:m.title,revision:m.revision,witness,witnessSha256:actual.sha256,
      from:r.native.range[0],to:r.native.range[1],rate:r.native.rate,encoding:'full-rgb',transfer:pull.output.transfer,
      sound:{...m.sound,file:wav},requireOtio:m.requireOtio};
    const spec=join(work,'native-review.json'),native=join(work,'native-delivery');
    writeFileSync(spec,bytes(cut),{flag:'wx'});
    if(mode==='--verify'){
      mkdirSync(native);
      for(const n of nativeNames)writeFileSync(join(native,n),file(join(out,n),limitNames[n]),{flag:'wx'});
    }
    const result=output(spec,mode,native);if(result.blocked)return result;
    const report=result.proof;
    need(report.state==='verified-witnessed-native-review'&&report.sourceSha256===pull.output.sha256&&
      JSON.stringify(report.sourceWavSampleWindow)===JSON.stringify(r.wavWindow)&&report.tracks.pictureFrames===rows.length&&report.witnessSha256===actual.sha256,
      'existing native review rejected the recovered frame recipe');
    for(const f of report.witnessOwnerRows){
      const o=pull.lineage[f.sourceFrame];need(o&&o.sha256RGB===f.originalWitnessRgbSha256&&o.sha256RGB===f.reviewRgbSha256,
        'review RGB differs from pre-review recovered row ownership');
    }
    const proof={format:'auteur.cadence-review-receipt/1',state:'verified-recovered-native-review',inputSha256:r.inputSha256,
      originalDeliverySha256:pull.source.sha256,pulldownProofFileSha256:sha(proofBytes),restoredNativeSha256:pull.output.sha256,
      edit:{source:r.source,native:r.native,windows:r.windows,runs:r.runs},nativeRows:rows.map((x,i)=>({...x,reviewFrame:i})),
      movieSourceEncoding:pull.output.encoding,transfer:pull.output.transfer,tracks:report.tracks,wavWindow:r.wavWindow,
      audioSourceSha256:report.audioSourceSha256,playedPcmSha256:report.playedPcmSha256,nativeWitnessSha256:actual.sha256,
      nativeReviewReceiptSha256:report.sha256,archiveSha256:report.delivery.archiveSha256,
      officialOpenTimelineIO:report.delivery.officialOpenTimelineIO,capturedSync:null,physicalCleanup:null,gameVerified:null,approval:null,promoted:false};
    const final={...proof,sha256:witnessDigest(proof)},cadence=bytes(final);
    if(mode==='--verify'){
      need(file(join(out,'pulldown-proof.json'),limitNames['pulldown-proof.json']).equals(proofBytes)&&
        file(join(out,'cadence-review.json'),limitNames['cadence-review.json']).equals(cadence),'stored cadence receipts differ from independently rerun evidence');
    }else{
      const payload={'cadence-review.json':cadence,'pulldown-proof.json':proofBytes};
      for(const n of nativeNames)payload[n]=file(join(native,n),limitNames[n]);
      writeOnce(out,payload);
    }
    return {final};
  }finally{rmSync(work,{force:true,recursive:true});}
}
async function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-cadence-review.mjs --spec cadence-review.json --out NEW-directory | --verify EXISTING-directory');
  const cfg=resolve(args[1]),out=resolve(args[3]),root=realpathSync(dirname(cfg)),input=decodeReviewJSON(file(cfg,320<<10));
  const result=await verify(input,root,out,args[2]);
  if(result.blocked){process.exitCode=2;process.stdout.write(bytes(result.blocked));return;}
  process.stdout.write(bytes(result.final));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{await main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
