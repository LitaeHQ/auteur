import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/edition_impact.mjs';
import {buildReviewPress} from '../post/review-press.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';

const tool=install({GtaError:Error});
const sha=x=>createHash('sha256').update(x).digest('hex');
const h=c=>c.repeat(64),W=64,H=48,N=12,globalStartFrame=414;
function spec(){
  return {format:'auteur.edition-impact/1',title:'Prior viewing updates',editionGuard:{format:'auteur.edition-guard/1',title:'Two independent changes',
    baseline:{file:'baseline.tar',archiveSha256:h('a'),packageKey:h('b')},candidate:{file:'candidate.tar',archiveSha256:h('c'),packageKey:h('d')},
    globalStartFrame,rate:'24/1',frames:N,raster:[W,H],transfer:'srgb',picture:[{id:'desk',from:8,to:10,rect:[9,17,14,20],minChangedPixels:30,minChangedFrames:2}],
    sound:[{id:'fader',from:7217,to:7219,channels:['right'],minChangedSamples:2}]},editionProof:{file:'edition-proof.json',sha256:h('e')},
    windows:[{id:'watched-mute',priorFolder:'old-mute',priorProofSha256:h('a'),from:417,to:420},
      {id:'watched-audio',priorFolder:'old-audio',priorProofSha256:h('b'),from:417,to:420,audio:'exact-pcm'},
      {id:'watched-picture',priorFolder:'old-picture',priorProofSha256:h('c'),from:422,to:424}]};
}
function exec(k,a,input,enc=null){
  const x=spawnSync(k,a,{input,encoding:enc,timeout:300000,maxBuffer:40<<20,windowsHide:true});if(x.error)throw x.error;return x;
}
function ok(r){assert.equal(r.status,0,String(r.stderr)+String(r.stdout).slice(0,1200));return r.stdout;}
function cli(d,name,x,f,n){
  const p=join(d,name.replace('/','-')+'-spec.json'),path=join(d,n);writeFileSync(p,JSON.stringify(x));
  return {path,r:exec(process.execPath,['tools/'+name+'.mjs','--spec',p,f,path],undefined,'utf8')};
}
function fixture(d){
  const raw=Buffer.alloc(W*H*3*N),pcm=Buffer.alloc(N*2000*4);
  for(let f=0;f<N;f++)for(let y=0;y<H;y++)for(let x=0;x<W;x++)raw.set([34+x,18+y*3,45+f*10],(f*W*H+y*W+x)*3);
  for(let i=0;i<pcm.length/4;i++){pcm.writeInt16LE((i*71)%13007-6503,i*4);pcm.writeInt16LE((i*79)%14009-7004,i*4+2);}
  const changed=Buffer.from(raw),sp=Buffer.from(pcm);
  for(let f=8;f<10;f++)for(let y=17;y<20;y++)for(let x=9;x<14;x++)changed.set([214,80,40],(f*W*H+y*W+x)*3);
  for(let f=7217;f<7219;f++)sp.writeInt16LE(7455,4*f+2);
  const pictures=[],sounds=[];
  for(const [i,p,r] of [[0,raw,pcm],[1,changed,sp]]){
    const pic='source-'+i+'.mov',snd='source-'+i+'.wav';
    ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate','24/1',
      '-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24','-threads','1','-video_track_timescale','24000',join(d,pic)],p));
    const b=encodeStereoPCM16(r,48000);writeFileSync(join(d,snd),b);
    pictures.push({file:pic,sha256:sha(readFileSync(join(d,pic))),rate:'24/1',encoding:'full-rgb'});
    sounds.push({file:snd,sha256:sha(b)});
  }
  const clip=(id,source,from,to)=>({id,source,outputFrames:to-from,pins:[{at:0,frame:from},{at:to-from,frame:to}]});
  function archive(id,i){
    const r=buildReviewPress({plan:{format:'auteur.review-press/1',revision:'two-editions-'+id,rate:'24/1',transfer:'srgb',fadeMs:0,turnover:{
      format:'auteur.editorial-turnover/1',name:'Pair replacements',placeholders:true,globalStartFrame,edit:{fps:24,sources:{neutral:{fps:24,frames:N},aud:{fps:24,frames:N},pic:{fps:24,frames:N}},
        segments:[clip('start','neutral',0,3),clip('audio','aud',3,4),clip('wait','neutral',4,8),clip('picture','pic',8,10),clip('tail','neutral',10,12)]}}},
      sources:{neutral:{picture:pictures[0],sound:sounds[0]},aud:{picture:pictures[0],sound:sounds[i]},pic:{picture:pictures[i],sound:sounds[0]}}},
      (name,max)=>{const a=readFileSync(join(d,name));assert.ok(a.length<=max);return a;});
    const file=id+'.tar';writeFileSync(join(d,file),r.data);return {file,archiveSha256:sha(r.data),packageKey:r.report.packageKey};
  }
  return {baseline:archive('baseline',0),candidate:archive('candidate',1)};
}
test('inert exact impact plan does not widen disclosure or trust duplicate prior folder names',()=>{
  const x=spec(),q=tool.globals.editionImpact.plan(x);assert.equal(q.state,'planned');assert.equal(q.filesRead,false);assert.equal(q.approval,null);
  assert.deepEqual(q.windows.map(w=>[w.id,w.relative,w.audio]),[['watched-mute',[3,6],'omit'],['watched-audio',[3,6],'exact-pcm'],['watched-picture',[8,10],'omit']]);
  x.windows[0].from=999;q.windows[0].global[0]=0;assert.equal(tool.local(q).m.windows[0].from,417);
  const y=spec();y.windows[1].priorFolder='OLD-MUTE';assert.throws(()=>tool.globals.editionImpact.plan(y),/distinct/);
  const a=spec();a.windows[0].captions='whole-cues';a.windows[0].from=418;
  assert.equal(tool.globals.editionImpact.plan(a).reason,'screening_caption_boundary_not_exact');
});
test('real retake and original folders selectively replace exposed audio or changed pictures, not mute copies',{timeout:420000},t=>{
  if(!['ffmpeg','ffprobe'].every(k=>exec(k,['-version']).status===0))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-edition-impact-case-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const q=spec(),binding=fixture(d);Object.assign(q.editionGuard,binding);
  const ed=cli(d,'check/check-edition-guard',q.editionGuard,'--out','edition-proof.json');
  assert.equal(JSON.parse(ok(ed.r)).state,'verified-scoped-edition');
  q.editionProof.sha256=sha(readFileSync(ed.path));
  for(const w of q.windows){
    const p=cli(d,'export/export-screening-window',{format:'auteur.screening-window/1',archive:binding.baseline,rate:'24/1',globalStartFrame,frames:N,
      from:w.from,to:w.to,audio:w.audio??'omit',captions:'omit'},'--out',w.priorFolder);
    assert.equal(JSON.parse(ok(p.r)).state,'verified-local-screening-copy');
    w.priorProofSha256=sha(readFileSync(join(p.path,'local-proof.json')));
  }
  const priors=q.windows.map(w=>sha(readFileSync(join(d,w.priorFolder,'share','screening.mov'))));
  const result=cli(d,'check/check-edition-impact',q,'--out','impact.json'),a=JSON.parse(ok(result.r));
  assert.equal(a.state,'verified-edition-delivery-impact');assert.deepEqual(a.reuse,['watched-mute']);
  assert.deepEqual(a.replace,['watched-audio','watched-picture']);assert.equal(a.replacedFiles,0);assert.equal(a.approvalInherited,false);
  assert.deepEqual(a.windows[1].change.pictureFrames,[]);assert.equal(a.windows[1].change.audio.changed,true);
  assert.deepEqual(a.windows[2].change.pictureFrames,[422,423]);assert.equal(a.windows[2].change.audio.included,false);
  const widen=structuredClone(q);widen.windows[0].audio='exact-pcm';
  const wr=cli(d,'check/check-edition-impact',widen,'--out','widening.json');assert.equal(wr.r.status,1);assert.match(wr.r.stderr,/disclosure scope/);assert.ok(!existsSync(wr.path));
  writeFileSync(join(d,'old-picture','share','source-not-approved.otio'),'never copy this');
  const fail=cli(d,'check/check-edition-impact',q,'--out','extra.json');
  assert.equal(fail.r.status,1);assert.match(fail.r.stderr,/unexpected asset/);assert.ok(!existsSync(fail.path));
  assert.deepEqual(q.windows.map(w=>sha(readFileSync(join(d,w.priorFolder,'share','screening.mov')))),priors);
});
test('public supplied analysis finds the accepted-retake impact workflow without reading or sending artifacts',{timeout:300000},async t=>{
  const n='offline-edition-impact-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='After our accepted retake, which existing screening copies can we reuse and which need replacement?';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/editionImpact\.plan/);
  const a=await call('help',{scope:'supplied',goal,sources:['accepted-edition-guard-proof']});
  assert.equal(a._meta.requests,0);const v=JSON.parse(a.content[0].text);assert.equal(v.stages[0].route.method,'editionImpact.plan');
  assert.deepEqual(v.stages[0].route.missing,['pinned-prior-screening-folders']);assert.equal(v.filesRead,false);
  const r=await call('run',{code:'return editionImpact.plan('+JSON.stringify(spec())+');'});
  assert.equal(r._meta.requests,0);assert.ok(!r.isError,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
