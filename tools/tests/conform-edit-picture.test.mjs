import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exportEditorialOtio as turnover } from '../../mcp/lang/modules/turnover.mjs';
import { planPictureConform } from '../post/conform-edit-picture.mjs';
import { sameData } from '../lib/same-data.mjs';

const WIDTH=16,HEIGHT=16,SIZE=WIDTH*HEIGHT*3;
const path=fileURLToPath(new URL('../post/conform-edit-picture.mjs',import.meta.url));
function spec() {
  const sources={src:{fps:24,frames:40}};
  return {format:'auteur.picture-conform/1',frameRate:'24000/1001',segment:'slip',
    edit:{fps:24000/1001,sources,segments:[
      {id:'slip',source:'src',outputFrames:12,pins:[{at:0,frame:5},{at:12,frame:10}]},
      {id:'hold',source:'src',outputFrames:4,holdFrame:10},
    ],beats:[{id:'door',segment:'slip',atFrame:6,sourceFrame:7}]},
    source:{file:'source.mov',sourceFrame0:2}};
}
function original(indices) {
  const b=Buffer.alloc(SIZE*indices.length);
  for(const [i,n] of indices.entries()) for(let j=0;j<SIZE;j+=3) {
    b[i*SIZE+j]=n;
    b[i*SIZE+j+1]=(n*14+j)%256;
    b[i*SIZE+j+2]=(n*3+j)%256;
  }
  return b;
}
const ff=(args,m={})=>spawnSync('ffmpeg',['-hide_banner','-v','error',...args],{...m});
function knownFixture(file,{rate='24',clock='24000',time=null,withAudio=false}= {}) {
  const filters=time?['-vf',time]:[];
  const audio=withAudio?['-f','lavfi','-i','sine=frequency=440:sample_rate=24000:duration=1','-c:a','pcm_s16le']:[];
  const x=ff(['-f','rawvideo','-video_size',WIDTH+'x'+HEIGHT,'-pix_fmt','rgb24','-framerate',rate,
    '-i','pipe:0',...audio,...filters,'-fps_mode','passthrough','-c:v','png','-threads','1',
    '-video_track_timescale',clock,file],{input:original(Array.from({length:16},(_,i)=>i))});
  assert.equal(x.status,0,x.stderr?.toString());
}
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'auteur-picture-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'prepared'));
  const cli=(s,out='prepared/a.mov')=>{
    const f=join(dir,'spec.json');
    writeFileSync(f,JSON.stringify(s));
    return spawnSync(process.execPath,[path,'--spec',f,'--out',join(dir,out)],{encoding:'utf8',timeout:300000});
  };
  return {dir,cli};
}
function decoded(f) {
  const x=ff(['-i',f,'-map','0:v:0','-an','-vcodec','rawvideo','-pix_fmt','rgb24',
    '-threads','1','-fps_mode','passthrough','-f','rawvideo','pipe:1']);
  assert.equal(x.status,0,x.stderr?.toString());
  return x.stdout;
}
function hasFf(t) {
  for(const b of ['ffmpeg','ffprobe']) {
    const x=spawnSync(b,['-version']);
    if(x.error?.code==='ENOENT') {t.skip(b+' is not installed');return false;}
    assert.equal(x.status,0,x.stderr?.toString());
  }
  return true;
}

test('maps output grid to legal preceding source frames, excluding the next trim boundary',()=>{
  const s=spec(),p=planPictureConform(s);
  assert.equal(p.clip.mode,'retime');
  assert.equal(p.fileIndices.length,12);
  assert.equal(p.fileIndices[0],3);
  assert.equal(p.fileIndices[6],5);
  assert.equal(p.fileIndices.at(-1),7);
  assert.ok(p.fileIndices.every((v,i)=>!i||v>=p.fileIndices[i-1]));
  s.segment='hold';
  assert.deepEqual(planPictureConform(s).fileIndices,[8,8,8,8]);
  s.edit.sources.src.cuts=[8];
  assert.throws(()=>planPictureConform(s),/source cut/);
});
test('refuses mismatched output clock, native links, missing source and relative traversal',()=>{
  const s=spec();
  assert.throws(()=>planPictureConform({...s,frameRate:'24/1'}),/does not match/);
  assert.throws(()=>planPictureConform({...s,segment:'ghost'}),/existing hold or retime/);
  assert.throws(()=>planPictureConform({...s,source:{file:'../outside.mov'}}),/simple local/);
  assert.throws(()=>planPictureConform({...s,source:{file:'source.mov',sourceFrame0:6}}),/chosen frames/);
  s.segment='slip';s.frameRate='24/1';s.edit.fps=24;
  s.edit.segments[0].pins[1].frame=17;s.edit.beats=[];
  assert.throws(()=>planPictureConform(s),/native trims should stay editable/);
});
test('real CLI: source frames → off-grid ramp and freeze → exact PNG frames → turnover',{timeout:300000},t=>{
  if(!hasFf(t)) return;
  const {dir,cli}=setup(t),s=spec();
  knownFixture(join(dir,'source.mov'),{withAudio:true});
  const out=join(dir,'prepared/a.mov'),r=cli(s);
  assert.equal(r.status,0,r.stderr);
  const a=JSON.parse(r.stdout);
  assert.equal(a.frameRate,'24000/1001');
  assert.equal(a.output.frames,12);
  assert.equal(a.output.codec,'png');
  assert.equal(a.gameVerified,null);
  assert.equal(a.audio,false);
  sameData(decoded(out),original(a.sourceIndices));
  const meta=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','json',out],{encoding:'utf8'});
  assert.equal(meta.status,0,meta.stderr);
  assert.deepEqual(JSON.parse(meta.stdout).streams,[{codec_type:'video'}]);
  const before=readFileSync(out),retry=cli(s);
  assert.equal(retry.status,1,retry.stderr);
  assert.match(retry.stderr,/EEXIST/);
  sameData(readFileSync(out),before);
  s.segment='hold';
  const hold=cli(s,'prepared/hold.mov');
  assert.equal(hold.status,0,hold.stderr);
  const b=JSON.parse(hold.stdout);
  sameData(decoded(join(dir,'prepared/hold.mov')),original([8,8,8,8]));
  const {otio,report}=turnover({format:'auteur.editorial-turnover/1',name:'Prepared preview',edit:s.edit,
    conformed:{...a.conformed,...b.conformed}});
  assert.equal(report.state,'exported');
  assert.deepEqual(otio.tracks.children[0].children.map(x=>x.media_references.DEFAULT_MEDIA.target_url),
    ['prepared/a.mov','prepared/hold.mov']);
});
test('rejects a variable-frame-rate original instead of trusting average frame rate',{timeout:300000},t=>{
  if(!hasFf(t)) return;
  const {dir,cli}=setup(t),s=spec();
  knownFixture(join(dir,'source.mov'),{time:"setpts='PTS+gte(N,2)'"});
  const header=spawnSync('ffprobe',['-v','error','-select_streams','v','-of','json','-show_streams',join(dir,'source.mov')],
    {encoding:'utf8'});
  assert.equal(header.status,0,header.stderr);
  const a=JSON.parse(header.stdout).streams[0].avg_frame_rate.split('/').map(Number);
  s.edit.sources.src.fps=a[0]/a[1];
  const r=cli(s);
  assert.equal(r.status,1,r.stderr);
  assert.match(r.stderr,/variable, missing or irregular frame time/);
  assert.equal(existsSync(join(dir,'prepared/a.mov')),false);
});
