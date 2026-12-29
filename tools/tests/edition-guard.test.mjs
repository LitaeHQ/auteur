import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/edition_guard.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';
import {buildReviewPress} from '../post/review-press.mjs';

const engine=install({GtaError:Error}),plan=engine.globals.editionGuard.plan;
const sha=x=>createHash('sha256').update(x).digest('hex');
const h=c=>c.repeat(64),W=64,H=48,N=10;
function spec(){
  return {format:'auteur.edition-guard/1',title:'Desk sign retake',baseline:{file:'baseline.tar',archiveSha256:h('a'),packageKey:h('b')},
    candidate:{file:'candidate.tar',archiveSha256:h('c'),packageKey:h('d')},
    globalStartFrame:135,rate:'24/1',frames:N,raster:[W,H],transfer:'srgb',
    picture:[{id:'desk',from:3,to:5,rect:[9,17,14,20],minChangedPixels:30,minChangedFrames:2}],
    sound:[{id:'volume',from:7217,to:7219,channels:['right'],minChangedSamples:2}]};
}
const exec=(p,a,input,enc=null)=>{const r=spawnSync(p,a,{input,encoding:enc,timeout:300000,maxBuffer:40<<20,windowsHide:true});if(r.error)throw r.error;return r;};
const ok=r=>{assert.equal(r.status,0,String(r.stderr)+String(r.stdout).slice(0,1200));return r.stdout;};
function bind(d,name,negative=false){
  const frames=Array.from({length:N},(_,i)=>{
    const B=Buffer.alloc(W*H*3);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const changed=name!=='original'&&i>=3&&i<5&&x>=9&&x<14&&y>=17&&y<20;
      const outside=negative&&i===4&&x===14&&y===18;
      B.set(changed?[207,168,41]:outside?[91,211,37]:[17+x+i,29+y+i,43+(x+y+i)%91],3*(y*W+x));
    }return B;
  });
  const image=name+'.mov',audio=name+'.wav',p=join(d,image),pcm=Buffer.alloc(N*2000*4);
  for(let i=0;i<pcm.length/4;i++){
    pcm.writeInt16LE((i*149)%18013-9006,i*4);pcm.writeInt16LE((i*127)%17389-8694,i*4+2);
  }
  if(name!=='original')for(let i=7217;i<7219;i++)pcm.writeInt16LE(7341,i*4+2);
  if(negative)pcm.writeInt16LE(-6413,7217*4);
  ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate','24/1','-i','pipe:0',
  '-an','-c:v','png','-pix_fmt','rgb24','-threads','1','-video_track_timescale','24000',p],Buffer.concat(frames)));
  const wav=encodeStereoPCM16(pcm,48000);writeFileSync(join(d,audio),wav);
  return {picture:{file:image,sha256:sha(readFileSync(p)),rate:'24/1',encoding:'full-rgb'},sound:{file:audio,sha256:sha(wav)}};
}
function receipt(d,base,candidate,variant){
  const clip=(id,source,from,to)=>({id,source,outputFrames:to-from,pins:[{at:0,frame:from},{at:to-from,frame:to}]});
  const e=buildReviewPress({plan:{format:'auteur.review-press/1',revision:'edition-'+variant,rate:'24/1',transfer:'srgb',fadeMs:0,turnover:{
    format:'auteur.editorial-turnover/1',name:'Desk sign',globalStartFrame:135,placeholders:true,edit:{fps:24,sources:{orig:{fps:24,frames:N},change:{fps:24,frames:N}},
      segments:[clip('open','orig',0,3),clip('retake','change',3,5),clip('tail','orig',5,N)]}}},sources:{orig:base,change:candidate}},
    (name,max)=>{const a=readFileSync(join(d,name));assert.ok(a.length<=max);return a;});
  const file=variant+'.tar';writeFileSync(join(d,file),e.data);
  return {file,archiveSha256:sha(e.data),packageKey:e.report.packageKey};
}
function cli(d,x,which,name){
  const spec=join(d,'scope.json'),path=join(d,name);writeFileSync(spec,JSON.stringify(x));
  return {path,r:exec(process.execPath,['tools/check/check-edition-guard.mjs','--spec',spec,which,path],undefined,'utf8')};
}
test('exact scopes are immutable, retain full signed clock and cannot overlap or authorize terminal audio padding',()=>{
  const x=spec(),q=plan(x);assert.equal(q.state,'planned');assert.equal(q.filesRead,false);assert.equal(q.approval,null);
  assert.deepEqual(q.clock,{globalStartFrame:135,rate:'24/1',frames:N,sampleRate:48000,contentSamples:20000,containerSamples:20000});
  q.raster[0]=1;x.picture[0].rect[0]=4;assert.deepEqual(engine.local(q).m.picture[0].rect,[9,17,14,20]);
  x.picture.push({id:'extra',from:4,to:5,rect:[9,17,15,20]});assert.throws(()=>plan(x),/same pixel/);
  const a=spec();a.sound.push({id:'extra',from:7218,to:7219,channels:['right']});assert.throws(()=>plan(a),/same channel sample/);
  const b={...spec(),rate:'30000/1001',frames:6,sound:[]};const n=plan(b).clock;
  assert.equal(n.contentSamples,9610);assert.equal(n.containerSamples,9610);
  const c={...spec(),rate:'30000/1001',frames:7,sound:[{id:'tail',from:11211,to:11212,channels:['left']}]};
  assert.throws(()=>plan(c),/bounded nonempty/);
  const d=spec();d.baseline.file='../outside.tar';assert.throws(()=>plan(d),/bounded relative/);
});
test('both reopened edits can be locally valid while a pixel and the other channel in the very same authorized frame/sample are refused',{timeout:420000},t=>{
  if(!['ffmpeg','ffprobe'].every(b=>exec(b,['-version']).status===0))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-edition-guard-actual-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const orig=bind(d,'original'),edit=bind(d,'retake'),bad=bind(d,'neighbor',true);
  const x=spec(),base=receipt(d,orig,orig,'baseline'),candidate=receipt(d,orig,edit,'candidate'),outside=receipt(d,orig,bad,'outside');
  const s={...x,baseline:base,candidate},good=cli(d,s,'--out','ok.json'),a=JSON.parse(ok(good.r));
  assert.equal(a.state,'verified-scoped-edition');assert.equal(a.picture.changedPixels,30);assert.equal(a.sound.changedChannelSamples,2);
  assert.deepEqual(a.picture.changedFrames.map(k=>[k.frame,k.editorialFrame]),[[3,138],[4,139]]);
  assert.equal(a.picture.unauthorizedOwnerFrames,0);assert.equal(a.captionBytesPreserved,true);assert.equal(a.approval,null);
  assert.deepEqual(JSON.parse(ok(cli(d,s,'--verify','ok.json').r)),a);
  const short=cli(d,{...s,picture:[{...s.picture[0],rect:[9,17,15,20],minChangedPixels:31}]},'--out','insufficient-actual-change.json');
  assert.equal(short.r.status,2,short.r.stderr+short.r.stdout);
  assert.ok(JSON.parse(short.r.stdout).violations.some(v=>v.kind==='expected-change-not-demonstrated'&&v.id==='desk'));
  assert.ok(!existsSync(short.path));

  const fail=cli(d,{...s,candidate:outside},'--out','must-refuse.json'),z=JSON.parse(fail.r.stdout);
  assert.equal(fail.r.status,2,fail.r.stderr+fail.r.stdout);
  assert.equal(z.picture.unauthorizedPixels,1);assert.equal(z.sound.unauthorizedChannelSamples,1);
  assert.ok(z.violations.some(v=>v.frame===4&&v.editorialFrame===139&&v.x===14&&v.y===18));
  assert.ok(z.violations.some(v=>v.sample===7217&&v.channel==='left'));
  assert.ok(!existsSync(fail.path));
  const strict=cli(d,{...s,globalStartFrame:136},'--out','wrong-time.json');
  assert.equal(strict.r.status,2);assert.equal(JSON.parse(strict.r.stdout).reason,'recipient_clock_raster_or_transfer_mismatch');
  assert.ok(!existsSync(strict.path));
  const badHash=cli(d,{...s,candidate:{...candidate,archiveSha256:h('f')}},'--out','stale.json');
  assert.equal(badHash.r.status,1);assert.match(badHash.r.stderr,/recipient expectation/);assert.ok(!existsSync(badHash.path));
});
test('real metadata-only MCP discovers recipient exact scope and does not request the game',{timeout:300000},async t=>{
  const n='offline-edition-guard-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='Compare our baseline and replacement review archives for the recipient and prove all pixels outside approved patches are unchanged.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/editionGuard\.plan/);
  const d=await call('help',{scope:'supplied',goal,sources:['paired-review-archives']});
  assert.equal(d._meta.requests,0);const v=JSON.parse(d.content[0].text);assert.equal(v.stages[0].route.method,'editionGuard.plan');
  assert.deepEqual(v.stages[0].route.missing,['approved-edition-scope']);assert.equal(v.filesRead,false);
  const r=await call('run',{code:'return editionGuard.plan('+JSON.stringify(spec())+');'});
  assert.equal(r._meta.requests,0);assert.ok(!r.isError,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
