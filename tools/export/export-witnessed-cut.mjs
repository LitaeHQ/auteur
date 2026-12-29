#!/usr/bin/env node
// A supplied-media proof bridge, not a game/camera, retime, or sync inference.
import {createHash} from 'node:crypto';
import {mkdirSync,lstatSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install} from '../../mcp/lang/modules/witnessed_cut.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {witnessTake} from '../post/witness-take.mjs';
import {buildReviewPress} from '../post/review-press.mjs';
import {reopenReviewDesk} from '../post/reopen-review-bag.mjs';
import {readReviewBag,decodeReviewJSON} from '../post/read-review-bag.mjs';
import {decodeStereoPCM16} from '../post/mux-proxy-preview.mjs';

const need=(v,why)=>{if(!v)throw Error('witnessed cut: '+why);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const tool=install({GtaError:Error});
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular input file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function source(root,name,max,expected){const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep),'explicit source must stay inside the local spec directory without symlinks');
  const b=file(actual,max);need(sha(b)===expected,'explicit source digest changed: '+name);return b;}

async function prepare(input,dir){
  const plan=tool.globals.witnessedCut.plan(input);
  if(plan.state==='blocked')return {blocked:plan};
  const {m,r}=tool.local(plan),root=realpathSync(dir);
  const witness=await witnessTake(m.witness,root);
  if(witness.state!=='sampled-witnesses-met')return {blocked:{state:'blocked',reason:'original_witness_now_withheld',inputSha256:r.inputSha256,review:witness,mediaVerified:null}};
  need(witness.sha256===m.witnessSha256&&witness.inputSha256===m.witnessInputSha256,'original decoded witness receipt differs');
  need(witness.sourceFrames>=m.to&&witness.sourceFrames<=360&&witness.firstPts===0,
    'source must be an ordinary zero-based native movie with the full selected frame extent');
  const clip=source(root,m.witness.clip.file,64<<20,witness.sourceSha256),sound=source(root,m.sound.file,8<<20,m.sound.sha256);
  const pcm=decodeStereoPCM16(sound),[lo,hi]=r.wavWindow;
  need(pcm.rate===48000&&lo>=0&&hi>lo&&hi<=pcm.frames,'explicit stereo PCM does not cover the required whole-sample interval');
  const fps=r.clock.num/r.clock.den,frames=m.to-m.from,ticks=f=>f*r.clock.den*48000;
  const marks=m.witness.windows.map(w=>({id:w.id,frame:w.from-m.from,sourceFrame:w.from,
    markerState:ticks(w.from)%r.clock.num===0?'native-editorial-marker':'witness-annotation-only'}));
  // Inserting an off-sample cue into the audio schedule could force a
  // resampling anchor. Preserve it as evidence, not an editorial time pin.
  const beats=marks.filter(q=>q.markerState==='native-editorial-marker').map(q=>({id:q.id,segment:'witnessed',atFrame:q.frame,sourceFrame:q.sourceFrame}));
  const press={plan:{format:'auteur.review-press/1',revision:m.revision,rate:m.rate,transfer:m.transfer,fadeMs:0,
    turnover:{format:'auteur.editorial-turnover/1',name:m.title,placeholders:true,globalStartFrame:m.from,edit:{fps,
      sources:{original:{fps,frames:witness.sourceFrames}},segments:[{id:'witnessed',source:'original',outputFrames:frames,
        pins:[{at:0,frame:m.from},{at:frames,frame:m.to}]}],beats}}},sources:{original:{
          picture:{file:m.witness.clip.file,sha256:witness.sourceSha256,rate:m.rate,encoding:m.encoding},
          sound:{file:m.sound.file,sha256:m.sound.sha256,firstSample:m.sound.firstSample}}}};
  const load=(name,limit)=>{const b=name===m.sound.file?sound:name===m.witness.clip.file?clip:null;
    need(b&&b.length<=limit,'unexpected or oversized source request');return b;};
  return {m,r,witness,press,load,marks,pcm:pcm.pcm.subarray(4*lo,4*hi)};
}
function crossCheck(p,archive){
  const {m,r,witness,marks,pcm}=p,archiveSha256=sha(archive),bag=readReviewBag(archive,archiveSha256),
    report=decodeReviewJSON(bag.open('technical-proof.json','technical-receipt').bytes),packageKey=report.packageKey,
    author=decodeReviewJSON(bag.open('authoring.json','production-notes').bytes);
  const original=author.sources?.[0],N=m.to-m.from;
  need(author.sources?.length===1&&original.picture.sha256===witness.sourceSha256&&original.sound.sha256===m.sound.sha256&&
    original.sound.firstSample===m.sound.firstSample&&original.sound.gainDb===0&&original.picture.encoding===m.encoding&&
    author.authoredPlan.fadeMs===0&&author.authoredPlan.transfer===m.transfer&&author.authoredPlan.turnover?.name===m.title&&
    author.authoredPlan.turnover?.globalStartFrame===m.from&&bag.g.revision===m.revision&&report.clock?.rate===m.rate,
    'review archive delinks the original picture, exact PCM, revision or epoch');
  const decoded=reopenReviewDesk({format:'auteur.review-desk/1',archiveSha256,packageKey,requireOtio:m.requireOtio},archive).report;
  need(decoded.state==='accepted'&&decoded.checked.rationalRate===m.rate&&decoded.checked.pictureFrames===N&&
    decoded.checked.stereoSamples===pcm.length/4&&decoded.checked.preparedClips===0&&report.explicitTerminalSilenceSamples===0,
    'recipient does not have native linked duration, no padding and exact audio clock');
  const actual=decodeStereoPCM16(bag.open('edit-mix.wav','source-media').bytes).pcm;
  need(actual.equals(pcm),'native review audio is not the exact original signed PCM trim');
  need(report.exactFrames.every((f,i)=>f.outFrame===i&&f.source==='original'&&f.sourceFrame===m.from+i&&f.fileFrame===m.from+i),
    'round-tripped archive does not own every selected original native frame once');
  const video=bag.open('review.mov','review-video').entry,checked=[];
  const {num:tNum,den:tDen}=witness.timeBase;
  for(const window of witness.windows)for(const row of window.rows){
    const i=row.frame-m.from,ref=report.exactFrames[i];
    need(row.pass&&ref?.sourceFrame===row.frame&&BigInt(row.pts)*BigInt(tNum)*BigInt(r.clock.num)===
      BigInt(row.frame)*BigInt(tDen)*BigInt(r.clock.den),'witness no longer has the same native presentation time or source-frame owner');
    if(m.encoding==='full-rgb')need(row.rgbSha256===ref.sha256RGB,'lossless RGB witness changed in the native review');
    checked.push({window:window.id,sourceFrame:row.frame,nativeReviewFrame:i,sourcePts:row.pts,
      originalWitnessRgbSha256:row.rgbSha256,reviewRgbSha256:ref.sha256RGB});
  }
  const marksWanted=marks.filter(q=>q.markerState==='native-editorial-marker').map(({id,frame,sourceFrame})=>({id,atFrame:frame,sourceFrame,segment:'witnessed'}));
  const expected=marksWanted.map(x=>[x.id,x.atFrame,x.sourceFrame,x.segment]);
  need(JSON.stringify(author.authoredPlan.turnover.edit.beats?.map(x=>[x.id,x.atFrame,x.sourceFrame,x.segment])??[])===JSON.stringify(expected),
    'archive marker times differ from the authorized exact sample grid');
  const result={format:'auteur.witnessed-cut-receipt/1',state:'verified-witnessed-native-review',inputSha256:r.inputSha256,
    witnessSha256:witness.sha256,witnessFileSha256:sha(bytes(witness)),sourceSha256:witness.sourceSha256,sourceFrames:r.sourceFrames,
    originalClipTimeBase:witness.timeBase,nativeReviewRate:m.rate,audioSourceSha256:m.sound.sha256,sourceWavSampleWindow:r.wavWindow,
    playedPcmSha256:sha(pcm),tracks:{pictureFrames:N,stereoSamples:pcm.length/4},markers:marks,
    witnessOwnerRows:checked,colorRelation:m.encoding==='full-rgb'?'decoded-RGB-byte-identical-on-witnesses':'same-encoded-source-and-frame-owner-declared-BT709-to-RGB-conversion',
    delivery:{path:'review.tar',archiveSha256,reviewMovSha256:video.sha256,packageKey,verifiedFiles:decoded.verifiedFiles,
      officialOpenTimelineIO:decoded.checked.openTimelineIO},mediaVerified:true,
    capturedSync:null,physicalCleanup:null,entityIdentity:null,opticalFocus:null,worldMovement:null,gameVerified:null,humanReview:null,promoted:false};
  return {...result,sha256:witnessDigest(result)};
}
async function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-witnessed-cut.mjs --spec input.json --out NEW-directory | --verify EXISTING-directory');
  const config=resolve(args[1]),out=resolve(args[3]),input=decodeReviewJSON(file(config,88<<10));
  const p=await prepare(input,dirname(config));
  if(p.blocked){process.exitCode=2;process.stdout.write(bytes(p.blocked));return;}
  if(args[2]==='--verify'){
    need(lstatSync(out).isDirectory()&&JSON.stringify(readdirSync(out).sort())===JSON.stringify(['review.tar','take-witness.json','witnessed-cut.json']),
      'expected an exact witnessed-cut directory, without extra files');
    const archive=file(join(out,'review.tar'),128<<20),proof=crossCheck(p,archive);
    need(file(join(out,'take-witness.json'),4<<20).equals(bytes(p.witness))&&
      file(join(out,'witnessed-cut.json'),2<<20).equals(bytes(proof)),'stored witness or review receipt differs from independent replay');
    process.stdout.write(bytes(proof));return;
  }
  const prior=lstatSync(out,{throwIfNoEntry:false});need(!prior,'expected a fresh review directory');
  const fresh=buildReviewPress(p.press,p.load),proof=crossCheck(p,fresh.data);
  mkdirSync(out);writeFileSync(join(out,'review.tar'),fresh.data,{flag:'wx'});
  writeFileSync(join(out,'take-witness.json'),bytes(p.witness),{flag:'wx'});
  writeFileSync(join(out,'witnessed-cut.json'),bytes(proof),{flag:'wx'});
  process.stdout.write(bytes(proof));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{await main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
