import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api,install } from '../../mcp/lang/modules/film_lab_turnover.mjs';

const ffmpeg=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const w=67,h=43,size=w*h,sha=x=>createHash('sha256').update(x).digest('hex');
const args=['-hide_banner','-v','error','-nostdin'];
function call(c,argv,input){
  const r=spawnSync(c,argv,{input,encoding:null,maxBuffer:8<<20,timeout:300000});
  if(r.error)throw r.error;return r;
}
function run(c,argv,input){
  const r=call(c,argv,input);assert.equal(r.status,0,String(r.stderr||r.stdout));return r.stdout;
}
function color(seed,i,k){
  if(i<3)return [0,1023,531][(i+k)%3];
  return (seed*153+13*i+k*281+Math.floor(i/w)*(k+19))%1024;
}
function png(dir,name,seed,rep=false,extraBit=false){
  const p=join(dir,name),b=Buffer.alloc(size*6);
  for(let i=0;i<size;i++)for(let k=0;k<3;k++){
    const c=color(seed,i,k);let v=(c<<6)+(rep?c>>4:0);
    if(extraBit&&i===110&&k===1)v^=1;
    b.writeUInt16LE(v,(i*3+k)*2);
  }
  run('ffmpeg',[...args,'-f','rawvideo','-pix_fmt','rgb48le','-s',w+'x'+h,'-i','pipe:0',
    '-frames:v','1','-vf','setsar=1','-c:v','png','-pix_fmt','rgb48be','-threads:v','1',p],b);
  return {file:name,sha256:sha(readFileSync(p))};
}
function fixture(root,repeat=false){
  return {format:'auteur.film-lab/1',title:'Night arrival native color numbers',
    clock:repeat?{rate:'24000/1001',dropFrame:false}:{rate:'30000/1001',dropFrame:true},
    origin:repeat?'01:00:00:00':'00:00:59;29',raster:[w,h],packing:repeat?'bit-replicated-10':'left-justified-10',
    shots:[
      {id:'gate',startNumber:1001,head:1,tail:2,frames:Array.from({length:5},(_,i)=>png(root,'a-'+i+'.png',i+1,repeat))},
      {id:'room',startNumber:2030,head:2,tail:1,frames:Array.from({length:5},(_,i)=>png(root,'b-'+i+'.png',i+21,repeat))},
    ]};
}
function cli(dir,s,out,mode='--out'){
  const p=join(dir,'spec.json');writeFileSync(p,JSON.stringify(s));
  return call(process.execPath,['tools/post/film-lab-turnover.mjs','--spec',p,mode,out]);
}
const report=out=>JSON.parse(readFileSync(join(out,'film-lab-proof.json'),'utf8'));
function realDPX(p){
  return run('ffmpeg',[...args,'-f','dpx_pipe','-i',p,'-frames:v','1','-pix_fmt','gbrp10le','-threads:v','1','-f','rawvideo','pipe:1']);
}
function actualTC(p){
  const a=JSON.parse(run('ffprobe',['-v','error','-f','dpx_pipe','-show_frames','-show_entries','frame_tags=timecode','-of','json',p]));
  return a.frames[0].tags.timecode;
}
function no(r,reason){
  assert.equal(r.status,2,String(r.stderr.length?r.stderr:r.stdout));
  const o=JSON.parse(r.stdout);assert.equal(o.reason,reason);assert.equal(o.nativeTimeline,null);return o;
}
function inspectBytes(independent,seed){
  assert.equal(independent.length,6*size);
  for(let i=0;i<size;i++)for(let k=0;k<3;k++){
    assert.equal(independent.readUInt16LE(2*(size*[2,0,1][k]+i)),color(seed,i,k));
  }
}
function pythonOTIO(out){
  const script=String.raw`import json,os,sys,opentimelineio as otio
base=sys.argv[1]
t=otio.adapters.read_from_file(os.path.join(base,"cut.otio"))
assert len(t.tracks)==1 and t.tracks[0].kind=="Video"
r=[]
for clip in t.tracks[0]:
  ref=clip.media_reference
  assert isinstance(ref,otio.schema.ImageSequenceReference)
  assert ref.missing_frame_policy == otio.schema.ImageSequenceReference.MissingFramePolicy.error
  d=clip.source_range
  assert ref.available_range.start_time.value==0
  files=[ref.target_url_for_image_number(i) for i in range(ref.number_of_images_in_sequence())]
  assert all(os.path.isfile(os.path.join(base,p)) for p in files)
  visible=int(d.start_time.value),int(d.start_time.value+d.duration.value)
  r.append({"id":clip.name,"duration":int(d.duration.value),"owned":files[visible[0]:visible[1]],"all":files})
print(json.dumps({"tracks":r,"start":int(t.global_start_time.value), "rate":t.global_start_time.rate, "duration":int(t.duration().value)}))`;
  return JSON.parse(run('python',['-c',script,out]).toString());
}

test('actual native DPX codes and 29.97 DF timecode survive external decode, and OTIO exposes only approved trims with real handles',
  {skip:!ffmpeg},t=>{
    const dir=mkdtempSync(join(tmpdir(),'film-lab-native-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=fixture(dir),out=join(dir,'deliver'),q=cli(dir,s,out);
    assert.equal(q.status,0,String(q.stderr.length?q.stderr:q.stdout));
    const r=report(out);
    assert.deepEqual(r.programme,{origin:'00:00:59;29',absoluteOrigin:1799,visibleFrames:4,handleFrames:6,deliveredFrames:10});
    assert.equal(r.verifiedNativeDPXFrames,10);assert.equal(r.gameVerified,null);assert.equal(r.interpretiveColorTransform,false);
    assert.deepEqual(r.shots.map(s=>s.visibleSourceRange),[[1,3],[2,4]]);
    const expected=[['00:00:59;28','00:00:59;29','00:01:00;02','00:01:00;03','00:01:00;04'],
      ['00:00:59;29','00:01:00;02','00:01:00;03','00:01:00;04','00:01:00;05']];
    for(const [k,s] of r.shots.entries())for(const [i,f] of s.frames.entries()){
      const p=join(out,f.file),b=readFileSync(p),pixels=realDPX(p);
      assert.equal(f.sha256,sha(b));assert.equal(f.nativeCodeSHA256,sha(pixels));assert.equal(f.filmFramePosition,i+1);
      const tc=actualTC(p);assert.equal(tc,expected[k][i]);
      inspectBytes(pixels,(k?21:1)+i);
      assert.equal(b.readUInt16BE(804),1);assert.equal(b.readUInt32BE(4),2048);
      assert.equal(b[801],0);assert.equal(b[802],0);
      assert.equal(b[2048+3]&3,0);
    }
    const proof=cli(dir,s,out,'--verify');assert.equal(proof.status,0,proof.stderr.toString()||proof.stdout.toString());
    assert.equal(JSON.parse(proof.stdout).nativeTimeline.sha256,r.nativeTimeline.sha256);
    assert.equal(cli(dir,s,out).status,1,'already produced result cannot be replaced');
    if(call('python',['-c','import opentimelineio']).status===0){
      const o=pythonOTIO(out);assert.equal(o.start,1799);assert.ok(Math.abs(o.rate-30000/1001)<1e-10);
      assert.equal(o.duration,4);
      assert.deepEqual(o.tracks.map(s=>s.owned),[['seq/gate/gate.001002.dpx','seq/gate/gate.001003.dpx'],
        ['seq/room/room.002032.dpx','seq/room/room.002033.dpx']]);
      assert.ok(o.tracks.every(s=>s.all.length===5&&s.duration===2),'head/tail material exists but is not in the visible programme');
    }else t.diagnostic('OpenTimelineIO Python is unavailable; CLI and native FFmpeg tests still executed');
  });

test('an externally readable DPX with wrong timecode, valid payload edits or altered cut trim is rejected on recipient reopen',
  {skip:!ffmpeg},t=>{
    const dir=mkdtempSync(join(tmpdir(),'film-lab-receive-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=fixture(dir,true),out=join(dir,'deliver'),q=cli(dir,s,out);
    assert.equal(q.status,0,String(q.stderr.length?q.stderr:q.stdout));
    const r=report(out),f=r.shots[1].frames[4],p=join(out,f.file),original=readFileSync(p),code=actualTC(p);
    const changed=Buffer.from(original);changed.writeUInt32BE(0x01000016,1920);writeFileSync(p,changed);
    assert.equal(actualTC(p),'01:00:00:16');
    assert.notEqual(code,actualTC(p));
    assert.equal(sha(realDPX(p)),f.nativeCodeSHA256,'image decoder still sees the same pixels');
    no(cli(dir,s,out,'--verify'),'dpx-reopened-shot-timecode-or-frame-position-disagrees');
    const changedRGB=Buffer.from(original);changedRGB[2048+52]^=4;writeFileSync(p,changedRGB);
    assert.equal(actualTC(p),code);assert.notEqual(sha(realDPX(p)),f.nativeCodeSHA256);
    no(cli(dir,s,out,'--verify'),'independent-dpx-pixels-differ-from-native-source-codes');
    const injected=Buffer.from(original);injected.write('Unexpected artist metadata',160);writeFileSync(p,injected);
    assert.equal(actualTC(p),code);assert.equal(sha(realDPX(p)),f.nativeCodeSHA256);
    no(cli(dir,s,out,'--verify'),'dpx-has-unapproved-header-metadata');
    writeFileSync(p,original);
    const ot=join(out,'cut.otio'),doc=JSON.parse(readFileSync(ot,'utf8'));
    doc.tracks.children[0].children[1].source_range.start_time.value=1;
    writeFileSync(ot,JSON.stringify(doc));
    no(cli(dir,s,out,'--verify'),'reopened-edit-shifts-ownership-trim-or-native-source-range');
  });
test('an unrepresentable low bit confined to a final tail handle blocks the whole lab delivery', {skip:!ffmpeg},t=>{
  const dir=mkdtempSync(join(tmpdir(),'film-lab-precision-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=fixture(dir),out=join(dir,'never-written');
  s.shots[1].frames[4]=png(dir,'extra-bit-accurately-pinned.png',25,false,true);
  const a=no(cli(dir,s,out),'native-source-code-is-not-exactly-representable-in-rgb10');
  assert.equal(a.details.role,'tail-handle');assert.equal(a.details.sequenceNumber,2034);
  assert.deepEqual(a.details.pixel,[110%w,Math.floor(110/w)]);
  assert.equal(a.details.channel,'G');
  assert.ok(!existsSync(out));assert.ok(!readdirSync(dir).some(f=>f.startsWith('.auteur-film-lab-')));
});
test('public disconnected lab plan offers visible cut versus exact source handles without reading pictures or the game',t=>{
  const dir=mkdtempSync(join(tmpdir(),'film-lab-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const code=api[0].example.replace('return filmLab.plan','const a=filmLab.plan')+
    'return [a.state,a.shots.map(s=>s.exposedMediaTrim),a.programme.visibleFrames,a.programme.handleFrames,a.filesRead,a.verified,a.gameVerified];';
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const pipe='film-lab-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);
  assert.equal(!!a.isError,false,JSON.stringify(a));assert.equal(a._meta.requests,0);
  assert.match(a.content[0].text,/=> \["planned",\[\[1,3\],\[1,3\]\],4,3,false,null,null\]/);
  const direct=install({GtaError:Error}).globals.filmLab;
  assert.throws(()=>direct.plan({format:'auteur.film-lab/1',url:'../cover.exr'}),/invalid manifest field/);
});
