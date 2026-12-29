import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/screening_window.mjs';
import {buildReviewPress} from '../post/review-press.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';
import { sameData } from '../lib/same-data.mjs';

const tool=install({GtaError:Error});
const sha=x=>createHash('sha256').update(x).digest('hex');
const h=c=>c.repeat(64),W=108,H=112,N=12;
function spec(){
  return {format:'auteur.screening-window/1',archive:{file:'source-review.tar',archiveSha256:h('a'),packageKey:h('b')},
    rate:'24/1',globalStartFrame:451,frames:N,from:454,to:460};
}
function exec(k,a,input,enc=null){
  const x=spawnSync(k,a,{input,encoding:enc,timeout:300000,maxBuffer:40<<20,windowsHide:true});if(x.error)throw x.error;return x;
}
function ok(r){assert.equal(r.status,0,String(r.stderr)+String(r.stdout).slice(0,1200));return r.stdout;}
function put(d,name,q){const f=join(d,name);writeFileSync(f,JSON.stringify(q,null,2)+'\n');return f;}
function cli(d,x,f,n){
  const path=join(d,n),r=exec(process.execPath,['tools/export/export-screening-window.mjs','--spec',put(d,'input.json',x),f,path],undefined,'utf8');
  return {path,r};
}
function fixture(d){
  const raw=Buffer.alloc(W*H*3*N);
  for(let i=0;i<raw.length;i++)raw[i]=(i*39+(i>>10)*79)%238;
  const image=join(d,'original.mov'),pcm=Buffer.alloc(4*N*2000);
  for(let i=0;i<pcm.length/4;i++){pcm.writeInt16LE((i*59)%15011-7505,4*i);pcm.writeInt16LE((i*97)%16007-8003,4*i+2);}
  const wav=encodeStereoPCM16(pcm,48000);
  ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,
    '-framerate','24/1','-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24','-threads','1','-video_track_timescale','24000','-metadata','title=Private rushes',image],raw));
  writeFileSync(join(d,'original.wav'),wav);
  const a=buildReviewPress({plan:{format:'auteur.review-press/1',revision:'source-private-01',rate:'24/1',transfer:'srgb',fadeMs:0,turnover:{
      format:'auteur.editorial-turnover/1',name:'Private original brief',placeholders:true,globalStartFrame:451,
      edit:{fps:24,sources:{internal:{fps:24,frames:N}},segments:[{id:'desk',source:'internal',outputFrames:N,pins:[{at:0,frame:0},{at:N,frame:N}]}]}},
      captions:{editCues:[{id:'only-safe-text',from:4,to:7,text:'Go',kind:'visual'}],
        layout:{style:{maxGlyphPx:4,linePx:10,padPx:2,gapPx:0,minReadMs:0,maxCps:60},slots:[{id:'bottom',center:.5,top:.72,width:.9}]}}},
    sources:{internal:{picture:{file:'original.mov',sha256:sha(readFileSync(image)),rate:'24/1',encoding:'full-rgb'},sound:{file:'original.wav',sha256:sha(wav)}}}},
    (name,max)=>{const a=readFileSync(join(d,name));assert.ok(a.length<=max);return a;});
  const file='source-review.tar';writeFileSync(join(d,file),a.data);
  return {raw,pcm,archive:{file,archiveSha256:sha(a.data),packageKey:a.report.packageKey}};
}
function decoded(f,track){return ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',f,'-map',track==='v'?'0:v:0':'0:a:0',...(track==='v'?
 ['-fps_mode','passthrough','-pix_fmt','rgb24','-threads','1','-f','rawvideo']:['-f','s16le']),'pipe:1']));}
test('inert screening scope uses strict original global addresses with independent PCM and caption disclosure gates',()=>{
  const x=spec(),q=tool.globals.screeningWindow.plan(x);assert.deepEqual(q.relative,[3,9]);assert.deepEqual(q.global,[454,460]);
  assert.equal(q.filesRead,false);assert.equal(q.approval,null);assert.equal(q.publishingAuthorized,false);
  assert.deepEqual(q.audio,{mode:'omit',samples:null});assert.deepEqual(q.captions,{mode:'omit',milliseconds:null});
  const a=tool.globals.screeningWindow.plan({...x,audio:'exact-pcm',captions:'whole-cues'});
  assert.deepEqual(a.audio.samples,[6000,18000]);assert.deepEqual(a.captions.milliseconds,[125,375]);
  assert.equal(tool.globals.screeningWindow.plan({...x,rate:'30000/1001',audio:'exact-pcm'}).reason,'screening_pcm_boundary_not_exact');
  assert.equal(tool.globals.screeningWindow.plan({...x,from:455,captions:'whole-cues'}).reason,'screening_caption_boundary_not_exact');
  assert.throws(()=>tool.globals.screeningWindow.plan({...x,from:3,to:9}),/global frame clock/);
  const copy=tool.local(q);x.archive.archiveSha256=h('e');q.global[0]=0;
  assert.equal(copy.m.archive.archiveSha256,h('a'));assert.deepEqual(tool.local(q).r.global,[454,460]);
});
test('new asset-only share folder has exact output pixels, default track omission, explicit signed PCM/cues, and refusals without output',{timeout:420000},t=>{
  if(!['ffmpeg','ffprobe'].every(k=>exec(k,['-version']).status===0))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-screening-test-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const {raw,pcm,archive}=fixture(d),s={...spec(),archive},v=cli(d,s,'--out','view-only'),proof=JSON.parse(ok(v.r));
  assert.equal(proof.state,'verified-local-screening-copy');assert.equal(proof.audio.mode,'omitted-no-audio-track');assert.equal(proof.captions.mode,'omitted-no-sidecar');
  assert.deepEqual(readdirSync(join(v.path,'share')),['screening.mov']);
  const size=W*H*3,out=join(v.path,'share','screening.mov');
  sameData(decoded(out,'v'),raw.subarray(3*size,9*size));
  const inspection=JSON.parse(ok(exec('ffprobe',['-v','error','-show_format','-show_streams','-of','json',out])));
  assert.deepEqual(inspection.streams.map(s=>s.codec_type),['video']);
  assert.doesNotMatch(JSON.stringify(inspection.format.tags),/Private original brief|Private rushes|internal/);
  const a=cli(d,{...s,audio:'exact-pcm',captions:'whole-cues'},'--out','full-explicit'),actual=JSON.parse(ok(a.r));
  assert.deepEqual(readdirSync(join(a.path,'share')).sort(),['screening.mov','screening.vtt']);
  sameData(decoded(join(a.path,'share','screening.mov'),'a'),pcm.subarray(4*6000,4*18000));
  assert.deepEqual(actual.audio.originalSampleRange,[6000,18000]);
  assert.match(readFileSync(join(a.path,'share','screening.vtt'),'utf8'),/00:00:00\.042 --> 00:00:00\.167/);
  const clip=cli(d,{...s,from:457,captions:'whole-cues'},'--out','cannot-split-caption');
  assert.equal(clip.r.status,2,clip.r.stderr+clip.r.stdout);assert.equal(JSON.parse(clip.r.stdout).reason,'caption_cue_crosses_screening_boundary');
  assert.ok(!existsSync(clip.path));
  const bad=cli(d,{...s,globalStartFrame:452},'--out','relative-epoch');assert.equal(bad.r.status,2);
  assert.equal(JSON.parse(bad.r.stdout).reason,'archive_output_clock_differs_from_authorized_screening_clock');assert.ok(!existsSync(bad.path));
  const single=cli(d,{...s,to:s.from+1},'--out','one-frame');const one=JSON.parse(ok(single.r));
  assert.equal(one.picture.frames,1);sameData(decoded(join(single.path,'share','screening.mov'),'v'),raw.subarray(3*size,4*size));
  const verify=cli(d,s,'--verify','view-only');assert.deepEqual(JSON.parse(ok(verify.r)),proof);
  writeFileSync(join(v.path,'share','original-media.tar'),'not for sharing');
  const tampered=cli(d,s,'--verify','view-only');assert.equal(tampered.r.status,1);assert.match(tampered.r.stderr,/unexpected assets/);
  assert.equal(sha(readFileSync(join(d,archive.file))),archive.archiveSha256);
});
test('public supplied screening route is discoverable without contacting game or opening archive',{timeout:300000},async t=>{
  const n='offline-screening-window-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='Extract a view-only screening copy of one approved window from our review archive, no source takes.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/screeningWindow\.plan/);
  const a=await call('help',{scope:'supplied',goal,sources:['review-archive']});
  assert.equal(a._meta.requests,0);const v=JSON.parse(a.content[0].text);assert.equal(v.stages[0].route.method,'screeningWindow.plan');
  assert.deepEqual(v.stages[0].route.missing,['approved-screening-window']);assert.equal(v.filesRead,false);
  const r=await call('run',{code:'return screeningWindow.plan('+JSON.stringify(spec())+');'});
  assert.equal(r._meta.requests,0);assert.ok(!r.isError,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
