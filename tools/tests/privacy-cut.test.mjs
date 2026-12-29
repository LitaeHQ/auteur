import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api } from '../../mcp/lang/modules/privacy_cut.mjs';
import { movColor } from '../post/review-press.mjs';

const ready=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const w=110,h=70,N=18,n=w*h,size=n*3,rate='24000/1001';
const headers=['-hide_banner','-v','error','-nostdin'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const canary='SYNTHETIC_ANCILLARY_REVIEW_TOKEN_NO_SHARE';
const required=(f,x,y)=>f>=2&&f<16&&x>=17+f&&x<28+f&&y>=20&&y<=24;
const protectedPixel=(x,y)=>x>=76&&x<93&&y>=12&&y<=18;
const covered=(f,x,y)=>f>=2&&f<16&&x>=13+f&&x<33+f&&y>=16&&y<31;
function run(c,args,input,budget=24<<20){
  const r=spawnSync(c,args,{input,encoding:null,maxBuffer:budget,timeout:300000});
  if(r.error)throw r.error;
  assert.equal(r.status,0,String(r.stderr.length?r.stderr:r.stdout));return r.stdout;
}
function picture(){
  const b=Buffer.alloc(N*size);
  for(let f=0;f<N;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*(f*n+y*w+x);
    b[i]=(7*x+4*y+f*9)%256;b[i+1]=(11*x+2*y+f*13)%256;b[i+2]=(2*x+13*y+17*f)%256;
    if(required(f,x,y)){b[i]=249;b[i+1]=211;b[i+2]=(x+3*f)%2?247:232;}
  }
  return b;
}
function mask(variant){
  const b=Buffer.alloc(N*size);
  for(let f=0;f<N;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*(f*n+y*w+x);
    if(required(f,x,y))b[i]=255;
    if(protectedPixel(x,y))b[i+1]=255;
    if(f===9&&y===25){
      if(variant==='escape'&&x===45)b[i]=255;
      if(variant==='border'&&x===40)b[i]=255;
      if(variant==='protected'&&x===30)b[i+1]=255;
      if(variant==='uncertain'&&x===48)b[i+2]=255;
    }
  }
  return b;
}
function movie(dir,name,raw,extras=false,annotate=false){
  const p=join(dir,name);
  run('ffmpeg',[...headers,'-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-r',rate,'-i','pipe:0',
    ...(extras?['-f','lavfi','-i','sine=frequency=349:sample_rate=48000:duration=1','-map','0:v:0','-map','1:a:0','-c:a','pcm_s16le',
      '-metadata','comment='+canary]:['-map','0:v:0','-an']),
    '-c:v','png','-pix_fmt','rgb24','-threads:v','1','-video_track_timescale','24000',
    ...(annotate?['-color_range','pc','-color_primaries','bt709','-colorspace','rgb','-color_trc','iec61966-2-1','-movflags','+write_colr']:[]),
    '-f','mov',p],raw);
  if(annotate)movColor(p,'srgb');
  return {file:name,sha256:sha(readFileSync(p))};
}
function fixture(root,variant){
  const raw=picture();
  const spec={format:'auteur.privacy-cut/1',title:'Private editorial token guard',clock:{rate,frames:N},raster:[w,h],transfer:'srgb',
    source:movie(root,'source.mov',raw,true),witness:movie(root,'proof-mask.mov',mask(variant)),borderPx:2,fillCode:24,maxRedactionPct:12,
    tracks:[{id:'motionBadge',fromFrame:2,toFrame:16,keys:[{frame:2,rect:[15,16,35,31]},{frame:15,rect:[28,16,48,31]}]}]};
  return {spec,raw};
}
function cli(dir,s,out,mode='--out'){
  const p=join(dir,'spec.json');writeFileSync(p,JSON.stringify(s));
  const q=spawnSync(process.execPath,['tools/post/privacy-cut.mjs','--spec',p,mode,out],{encoding:'utf8',timeout:300000,maxBuffer:5<<20});
  if(q.error)throw q.error;return q;
}
function reopen(p){return run('ffmpeg',[...headers,'-i',p,'-map','0:v:0','-fps_mode','passthrough',
  '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);}
function rejection(dir,s,p,reason,verify=false){
  const q=cli(dir,s,p,verify?'--verify':'--out');
  assert.equal(q.status,2,q.stderr||q.stdout);
  const a=JSON.parse(q.stdout);assert.equal(a.reason,reason);assert.equal(a.output,null);
  if(!verify)assert.equal(existsSync(p),false);
  return a;
}
test('actual moving redaction is independently reopened as exact opaque pixels, unchanged elsewhere, with no inherited audio or data', {skip:!ready},t=>{
  const dir=mkdtempSync(join(tmpdir(),'privacy-cut-real-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {spec,raw}=fixture(dir),out=join(dir,'ready'),q=cli(dir,spec,out);
  assert.equal(q.status,0,q.stderr||q.stdout);
  assert.deepEqual(readdirSync(out).sort(),['for-review','keep-local-proof.json']);
  assert.deepEqual(readdirSync(join(out,'for-review')),['silent-redacted.mov']);
  const p=join(out,'for-review','silent-redacted.mov'),r=JSON.parse(readFileSync(join(out,'keep-local-proof.json'),'utf8'));
  const opened=reopen(p),file=readFileSync(p);
  assert.equal(opened.length,N*size);
  assert.equal(r.output.sha256,sha(file));assert.equal(r.output.bytes,file.length);
  const source=readFileSync(join(dir,'source.mov'));
  assert.ok(source.includes(Buffer.from(canary)),'fixture really contains private ancillary metadata');
  assert.ok(!file.includes(Buffer.from(canary)));
  const v=JSON.parse(run('ffprobe',['-v','error','-show_streams','-show_chapters','-show_format','-of','json',p]));
  assert.deepEqual(v.streams.map(s=>s.codec_type),['video']);assert.equal(v.streams[0].codec_name,'png');
  assert.equal(v.streams[0].avg_frame_rate,rate);assert.equal(v.streams[0].duration_ts,1001*N);
  assert.equal(v.format.tags.comment,undefined);assert.deepEqual(v.chapters,[]);
  const actualMasks=[];
  for(let f=0;f<N;f++){
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=3*(f*n+y*w+x),owns=covered(f,x,y);
      for(let k=0;k<3;k++)assert.equal(opened[i+k],owns?24:raw[i+k],'external native RGB reopen differs');
    }
    const a=opened.subarray(f*size,(f+1)*size);
    assert.equal(r.checks.frameEvidence[f].sha256RGB,sha(a));
    actualMasks.push(r.checks.frameEvidence[f].requiredWitnessPixels);
  }
  assert.ok(actualMasks[0]===0&&actualMasks[2]===55&&actualMasks[15]===55&&actualMasks[16]===0);
  assert.deepEqual(r.droppedSourceStreamTypes,['audio']);assert.ok(r.checks.unchangedOutsideMask);
  assert.equal(r.unmarkedSensitiveContentVerified,null);assert.equal(r.gameVerified,null);
  const seen=cli(dir,spec,p,'--verify');assert.equal(seen.status,0,seen.stderr||seen.stdout);
  assert.equal(JSON.parse(seen.stdout).output.sha256,r.output.sha256);
  assert.equal(cli(dir,spec,out).status,1,'confirmed export cannot be overwritten');
});

test('one withheld interior picture frame invalidates a plausible endpoint track; margin and protected-control conflicts also stay unexported',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'privacy-cut-interior-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec}=fixture(dir),out=join(dir,'blocked');
    spec.witness=movie(dir,'right-frame-9-outside.mov',mask('escape'));
    const a=rejection(dir,spec,out,'required-pixel-escapes-opaque-track');
    assert.deepEqual(a.details,{frame:9,pixel:[45,25]});
    spec.witness=movie(dir,'covered-but-near-edge.mov',mask('border'));
    const b=rejection(dir,spec,out,'covered-witness-pixel-lacks-required-border');
    assert.deepEqual(b.details,{frame:9,pixel:[40,25]});
    spec.witness=movie(dir,'protected-action-crossing.mov',mask('protected'));
    rejection(dir,spec,out,'opaque-track-covers-protected-pixel');
    spec.witness=movie(dir,'unresolved-mask.mov',mask('uncertain'));
    rejection(dir,spec,out,'spatial-witness-marks-unresolved-content');
  });

test('same-clock MOV retaining one private pixel, an extra audio stream or invisible noncanonical data is refused on receiver verification',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'privacy-cut-receive-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec,raw}=fixture(dir),out=join(dir,'accepted'),ok=cli(dir,spec,out);
    assert.equal(ok.status,0,ok.stderr||ok.stdout);
    const p=join(out,'for-review','silent-redacted.mov'),reopened=reopen(p),d=Buffer.from(reopened);
    const f=9,x=28,y=22,i=3*(f*n+y*w+x);
    raw.copy(d,i,i,i+3);
    const altered=movie(dir,'one-pixel-reappears.mov',d,false,true);
    const fail=rejection(dir,spec,join(dir,altered.file),'delivered-picture-has-nonopaque-fill-or-residual-source-pixels',true);
    assert.deepEqual(fail.details,{frame:9,pixel:[28,22]});

    const audio=movie(dir,'picture-right-but-sound-remains.mov',reopened,true,true);
    assert.equal(sha(reopen(join(dir,audio.file))),sha(reopened));
    rejection(dir,spec,join(dir,audio.file),'received-movie-has-extra-streams-metadata-or-does-not-use-the-opaque-profile',true);

    const data=Buffer.alloc(8+20);
    data.writeUInt32BE(data.length);data.write('free',4);data.write('INVISIBLE_BAGGAGE',8);
    const hidden=join(dir,'visible-correct-extra-box.mov');
    writeFileSync(hidden,Buffer.concat([readFileSync(p),data]));
    assert.equal(sha(reopen(hidden)),sha(reopened),'ordinary reader opens exactly the same visible pixels');
    rejection(dir,spec,hidden,'received-movie-is-not-canonical-even-though-visible-picture-matches',true);
  });

test('fresh public MCP offers only the exact intended redaction schedule, making no privacy or game claim',t=>{
  const dir=mkdtempSync(join(tmpdir(),'privacy-cut-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const code=api[0].example.replace('return privacyCut.plan','const a=privacyCut.plan')+
    'return [a.state,a.tracks[0].span,a.policy.borderPx,a.policy.retainAudio,a.filesRead,a.verified,a.gameVerified];';
  const pipe='privacy-cut-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const result=JSON.parse(r.stdout);
  assert.equal(!!result.isError,false,JSON.stringify(result));assert.equal(result._meta.requests,0);
  assert.match(result.content[0].text,/=> \["planned",\[4,19\],2,false,false,null,null\]/);
});
