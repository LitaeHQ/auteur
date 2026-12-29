import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api } from '../../mcp/lang/modules/frame_trace.mjs';
import { movColor } from '../post/review-press.mjs';

const ready=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0)&&
  spawnSync('python',['-c','import ctypes.util; import PIL; assert ctypes.util.find_library("zbar") and ctypes.util.find_library("qrencode")']).status===0;
const w=192,h=282,F=13,Rail=240,W=w+Rail,N=W*h*3,rate='30000/1001';
const headers=['-hide_banner','-v','error','-nostdin'];
const sha=b=>createHash('sha256').update(b).digest('hex');
function run(c,args,input,budget=24<<20){
  const r=spawnSync(c,args,{input,encoding:null,maxBuffer:budget,timeout:300000});
  if(r.error)throw r.error;
  assert.equal(r.status,0,String(r.stderr.length?r.stderr:r.stdout));return r.stdout;
}
function picture(){
  const raw=Buffer.alloc(w*h*3*F);
  for(let f=0;f<F;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*((f*h+y)*w+x);
    raw[i]=(17*f+3*x+2*y)%256;raw[i+1]=(11*f+12*x+3*y)%256;raw[i+2]=(43*f+5*x+13*y)%256;
  }
  return raw;
}
function movie(dir,name,raw,wide=false){
  const p=join(dir,name);
  run('ffmpeg',[...headers,'-f','rawvideo','-pix_fmt','rgb24','-s',(wide?W:w)+'x'+h,'-r',rate,'-i','pipe:0',
    '-map','0:v:0','-an','-c:v','png','-pix_fmt','rgb24','-threads:v','1','-video_track_timescale','30000','-movie_timescale','30000',
    '-color_range','pc','-color_primaries','bt709','-colorspace','rgb','-color_trc','iec61966-2-1','-movflags','+write_colr','-f','mov',p],raw);
  movColor(p,'srgb');
  return {file:name,sha256:sha(readFileSync(p)),path:p};
}
function fixture(root){
  const raw=picture(),source=movie(root,'source.mov',raw);
  return {raw,spec:{format:'auteur.frame-trace/1',title:'Night arrival native trace',reviewTag:'NIGHT-CUT-3',
    clock:{rate,dropFrame:true},origin:'00:00:59;25',frames:F,raster:[w,h],transfer:'srgb',source:{file:source.file,sha256:source.sha256}}};
}
function cli(args){
  const q=spawnSync(process.execPath,['tools/post/frame-trace.mjs',...args],{encoding:'utf8',timeout:300000,maxBuffer:5<<20});
  if(q.error)throw q.error;return q;
}
function invoke(dir,s,mode,out){
  const p=join(dir,'spec.json');writeFileSync(p,JSON.stringify(s));return cli(['--spec',p,mode,out]);
}
function reopen(p){
  return run('ffmpeg',[...headers,'-i',p,'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
}
function snapshot(dir,name,raw,jpeg=false){
  const p=join(dir,name);
  run('ffmpeg',[...headers,'-f','rawvideo','-pix_fmt','rgb24','-s',W+'x'+h,'-i','pipe:0','-frames:v','1',
    ...(jpeg?['-vf','scale=346:226:flags=lanczos','-q:v','5','-threads:v','1']:['-c:v','png','-threads:v','1']),'-update','1',p],raw);
  return p;
}
function scan(p,reg,sha){return cli(['--scan',p,'--registry',reg,'--sha256',sha]);}
function rejected(r,reason){
  assert.equal(r.status,2,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);assert.equal(a.reason,reason);assert.equal(a.output,null);return a;
}
test('real trace rail preserves all original picture pixels and native DF clock; resized JPEG reports address only through independent QR',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'frame-trace-ready-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec,raw}=fixture(dir),out=join(dir,'proof'),q=invoke(dir,spec,'--out',out);
    assert.equal(q.status,0,q.stderr||q.stdout);
    const p=join(out,'traced-dailies.mov'),reg=join(out,'frame-trace-registry.json'),
      a=JSON.parse(readFileSync(join(out,'frame-trace-proof.json'),'utf8')),D=JSON.parse(readFileSync(reg,'utf8')),
      rgb=reopen(p),file=readFileSync(p),regs=sha(readFileSync(reg));
    assert.deepEqual(a.clock,{rate,dropFrame:true,origin:'00:00:59;25',last:'00:01:00;09',frames:F});
    assert.equal(a.output.film.sha256,sha(file));assert.equal(a.output.registry.sha256,regs);
    assert.deepEqual(a.deliverableRaster,[W,h]);assert.equal(a.proof.independentQRFrames,F);
    assert.equal(rgb.length,F*N);
    const T=[];
    for(let f=0;f<F;f++){
      const rows=[];
      for(let y=0;y<h;y++){
        const i=(f*h+y)*W*3,base=(f*h+y)*w*3;
        assert.deepEqual(rgb.subarray(i,i+w*3),raw.subarray(base,base+w*3),'every original decoded row survives byte-for-byte');
        rows.push(rgb.subarray(i,i+w*3));
      }
      T.push(sha(Buffer.concat(rows)));
    }
    assert.deepEqual(T,D.frames.map(r=>r.rgbSHA256));
    assert.deepEqual(D.frames.slice(3,8).map(x=>x.timecode),['00:00:59;28','00:00:59;29','00:01:00;02','00:01:00;03','00:01:00;04']);
    const v=JSON.parse(run('ffprobe',['-v','error','-show_streams','-show_frames','-show_entries','stream=codec_name,avg_frame_rate,duration_ts:frame=pts,duration','-of','json',p]));
    assert.deepEqual(v.frames.map(f=>[f.pts,f.duration]),Array.from({length:F},(_,i)=>[1001*i,1001]));
    assert.deepEqual([v.streams[0].codec_name,v.streams[0].avg_frame_rate,v.streams[0].duration_ts],['png',rate,F*1001]);
    const f=7,jpeg=snapshot(dir,'resized-real-review.jpg',rgb.subarray(f*N,(f+1)*N),true),seen=scan(jpeg,reg,regs);
    assert.equal(seen.status,0,seen.stderr||seen.stdout);
    const a7=JSON.parse(seen.stdout);
    assert.equal(a7.status,'recognized-address-only');assert.equal(a7.frame,f);assert.equal(a7.timecode,'00:01:00;04');
    assert.equal(a7.expectedPictureSHA256,T[f]);assert.equal(a7.originalPictureVerified,null);
    assert.equal(a7.externalSignatureVerified,null);
    const proof=invoke(dir,spec,'--verify',p);
    assert.equal(proof.status,0,proof.stderr||proof.stdout);
    assert.equal(JSON.parse(proof.stdout).output.film.sha256,a.output.film.sha256);
    rejected(scan(jpeg,reg,'a'.repeat(64)),'supplied-registry-is-not-the-pinned-approved-bytes');
    const changedRegistry=join(dir,'same-key-different-transfer.json'),changed=Buffer.from(JSON.stringify({...D,transfer:'rec709'}));
    writeFileSync(changedRegistry,changed);
    rejected(scan(jpeg,changedRegistry,sha(changed)),'approved-address-registry-is-malformed');
    assert.equal(invoke(dir,spec,'--out',out).status,1,'confirmed export cannot be overwritten');
  });

test('same-clock playable movie with a truthful QR on false picture pixels, a swapped valid rail, or changed human line refuses full verification',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'frame-trace-refuse-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec}=fixture(dir),out=join(dir,'proof'),good=invoke(dir,spec,'--out',out);
    assert.equal(good.status,0,good.stderr||good.stdout);
    const p=join(out,'traced-dailies.mov'),registry=join(out,'frame-trace-registry.json'),s=sha(readFileSync(registry)),rgb=reopen(p),
      frame5=5, frame9=9;
    const fake=Buffer.from(rgb);
    const at=frame5*N+(45*W+70)*3;
    fake[at]^=191;fake[at+1]^=81;
    const other=movie(dir,'same-label-different-picture.mov',fake,true);
    const failure=rejected(invoke(dir,spec,'--verify',other.path),'labeled-frame-contains-different-original-picture-pixels');
    assert.equal(failure.details.frame,frame5);
    const still=snapshot(dir,'same-label-false-picture.jpg',fake.subarray(frame5*N,(frame5+1)*N),true),address=scan(still,registry,s);
    assert.equal(address.status,0,address.stderr||address.stdout);
    const a=JSON.parse(address.stdout);
    assert.equal(a.frame,frame5);assert.equal(a.originalPictureVerified,null);
    assert.equal(a.status,'recognized-address-only');

    const swapped=Buffer.from(rgb);
    for(let y=0;y<h;y++){
      const i=frame5*N+3*(y*W+w),j=frame9*N+3*(y*W+w),n=3*Rail;
      rgb.copy(swapped,i,j,j+n);rgb.copy(swapped,j,i,i+n);
    }
    const sw=movie(dir,'swapped-valid-qr-rails.mov',swapped,true);
    const b=rejected(invoke(dir,spec,'--verify',sw.path),'reopened-qr-address-is-missing-ambiguous-or-wrong-for-frame');
    assert.equal(b.details.frame,frame5);assert.equal(b.details.recognized,1);
    const human=Buffer.from(rgb);
    const j=frame9*N+3*(243*W+w+105);human.fill(255-human[j],j,j+3);
    const altered=movie(dir,'printed-line-changed.mov',human,true);
    const d=rejected(invoke(dir,spec,'--verify',altered.path),'visible-rail-including-human-address-differs-from-approved-render');
    assert.deepEqual(d.details.frames,[frame9]);
  });

test('MCP chooses only native addressing and a separate output rail; reading a code or image is not implied by planning',t=>{
  const dir=mkdtempSync(join(tmpdir(),'frame-trace-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const code=api[0].example.replace('return frameTrace.plan','const a=frameTrace.plan')+
    'return [a.state,a.clock.origin,a.nativePicture,a.deliverableRaster,a.filesRead,a.verified,a.gameVerified];';
  const pipe='frame-trace-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);assert.equal(!!a.isError,false,JSON.stringify(a));assert.equal(a._meta.requests,0);
  assert.match(a.content[0].text,/=> \["planned","01:00:00:00",\[640,360\],\[880,360\],false,null,null\]/);
});
