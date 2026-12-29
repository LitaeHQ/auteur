import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/witnessed_cut.mjs';
import {witnessTake} from '../post/witness-take.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';
import {readReviewBag} from '../post/read-review-bag.mjs';
const W=112,H=64,N=30,R=[235,145,37],hash=b=>createHash('sha256').update(b).digest('hex');
const can=cmd=>spawnSync(cmd,['-version'],{timeout:300000}).status===0;
function makeReview(file,sha256,profile,time){
  const {before,rest,shift,recovery}=time;
  return {format:'auteur.take-witness/1',title:'Witnessed belt test',clip:{file,sha256,size:[W,H]},
    controls:[{id:'floor-grid',rect:[84,8,105,58],minTexture:48,maxMeanDelta:4,maxChangedPermille:60}],
    track:{search:[7,7,75,56],rgb:R,tolerance:profile?28:4,minPixels:20,maxPixels:140,maxRivalPermille:60},
    windows:[{id:'before',from:before,to:before+2,target:'absent'},
      {id:'rest',from:rest,to:rest+2,target:'present',inside:[14,21,37,44]},
      {id:'shift',from:shift,to:shift+2,target:'present',inside:[42,15,62,43],relativeTo:'rest',delta:[27,31,-5,-3]},
      {id:'recovery',from:recovery,to:recovery+2,target:'absent'}]};
}
function pixels(i,time){
  const b=Buffer.alloc(W*H*3),x=i<time.rest||i>=time.recovery?null:i<time.shift?21:50,y=i<time.shift?29:25;
  for(let j=0;j<H;j++)for(let k=0;k<W;k++){
    const o=(j*W+k)*3,ref=k>=84&&k<105&&j>=8&&j<58;
    const ink=((j>>3)+(k>>3))%2===0?186:42;
    const c=(x!==null&&k>=x&&k<x+8&&j>=y&&j<y+9)?R:ref?[ink,ink,ink]:[24,32,55];
    b[o]=c[0];b[o+1]=c[1];b[o+2]=c[2];
  }
  return b;
}
const clipRange=(ntsc)=>ntsc?{s0:5,s1:25,before:5,rest:8,shift:13,recovery:22}:
  {s0:2,s1:26,before:2,rest:7,shift:14,recovery:23};
async function fixture(dir,{ntsc=false,encoded=false,irregular=false}={}){
  const time=clipRange(ntsc),r=ntsc?'30000/1001':'24/1',clock=ntsc?30000:24000,rateNum=ntsc?30000:24,scale=ntsc?1001:1,profile=encoded?'bt709-limited':'full-rgb';
  const movie=(irregular?'irregular':'original')+'.'+(encoded?'mp4':'mov'),frames=Array.from({length:N},(_,i)=>pixels(i,time));
  const filter=[...(irregular?['setpts=PTS+floor(N/10)*4']:[]),...(encoded?['scale=out_color_matrix=bt709:in_range=pc:out_range=tv','format=yuv420p','setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709']:[])];
  const f=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24',
    '-video_size',`${W}x${H}`,'-framerate',r,'-i','pipe:0',...(filter.length?['-vf',filter.join(',')]:[]),
    '-fps_mode',irregular?'vfr':'passthrough','-c:v',encoded?'libx264':'png','-threads:v','1',
    ...(encoded?['-preset','veryfast','-crf','19','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv','-bsf:v','h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1','-movflags','write_colr']:['-pix_fmt','rgb24']),
    '-video_track_timescale',String(clock),'-f',encoded?'mp4':'mov',join(dir,movie)],{encoding:'utf8',input:Buffer.concat(frames),timeout:300000});
  assert.equal(f.status,0,f.stderr);
  const sound='clip.wav',pcm=Buffer.alloc(66000*4),origin=137;
  for(let i=0;i<pcm.length/4;i++){
    pcm.writeInt16LE((i*97+157)%14521-7300,4*i);pcm.writeInt16LE((i*113+31)%11467-5650,4*i+2);
  }
  const audio=encodeStereoPCM16(pcm,48000);writeFileSync(join(dir,sound),audio);
  const witness=makeReview(movie,hash(readFileSync(join(dir,movie))),encoded,time),proof=await witnessTake(witness,dir);
  assert.equal(proof.state,'sampled-witnesses-met',JSON.stringify(proof.windows.flatMap(w=>w.rows.filter(r=>!r.pass).map(r=>[r.frame,r.issues]))));
  return {frames,pcm,proof,time,args:{format:'auteur.witnessed-cut/1',title:'One witnessed native edit',revision:'same-clock-1',witness,witnessSha256:proof.sha256,
    from:time.s0,to:time.s1,rate:r,encoding:profile,transfer:encoded?'rec709':'srgb',sound:{file:sound,sha256:hash(audio),firstSample:origin}},
    wavRange:[time.s0*scale*48000/rateNum-origin,time.s1*scale*48000/rateNum-origin]};
}
function cli(d,input,mode='--out',out='deliver'){
  const config=join(d,'review.json');writeFileSync(config,JSON.stringify(input));
  return spawnSync(process.execPath,['tools/export/export-witnessed-cut.mjs','--spec',config,mode,join(d,out)],{encoding:'utf8',timeout:300000,maxBuffer:8<<20});
}
function decode(path,stream){
  const o=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',path,'-map',stream==='video'?'0:v:0':'0:a:0',
    ...(stream==='video'?['-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo']:['-f','s16le']),'pipe:1'],{timeout:300000,maxBuffer:12<<20});
  assert.equal(o.status,0,String(o.stderr));return o.stdout;
}
test('native witnesses produce independently reopened exact physical RGB and unresampled provided PCM', {timeout:420000},async t=>{
  if(!can('ffmpeg')||!can('ffprobe'))return t.skip('FFmpeg unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witnessed-cut-native-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  for(const [id,ntsc] of [['i24',false],['ntsc',true]]){
    const p=join(d,id);mkdirSync(p);
    const {args,frames,pcm,proof,wavRange}=await fixture(p,{ntsc}),ret=cli(p,args);
    assert.equal(ret.status,0,ret.stderr+ret.stdout);const result=JSON.parse(ret.stdout),dir=join(p,'deliver');
    assert.equal(result.state,'verified-witnessed-native-review');assert.equal(result.witnessSha256,proof.sha256);
    assert.equal(result.mediaVerified,true);assert.equal(result.gameVerified,null);assert.equal(result.capturedSync,null);
    assert.deepEqual(result.sourceWavSampleWindow,wavRange);assert.equal(result.witnessOwnerRows.length,8);
    assert.ok(result.witnessOwnerRows.every(q=>q.originalWitnessRgbSha256===q.reviewRgbSha256));
    const zip=readFileSync(join(dir,'review.tar')),bag=readReviewBag(zip,result.delivery.archiveSha256);
    const mov=join(p,'review.mov');writeFileSync(mov,bag.open('review.mov').bytes);
    assert.ok(Buffer.concat(frames.slice(args.from,args.to)).equals(decode(mov,'video')));
    assert.ok(pcm.subarray(4*wavRange[0],4*wavRange[1]).equals(decode(mov,'audio')));
    assert.equal(result.markers.filter(q=>q.markerState==='native-editorial-marker').length,ntsc?1:4);
    const replay=cli(p,args,'--verify');assert.equal(replay.status,0,replay.stderr+replay.stdout);
    assert.deepEqual(JSON.parse(replay.stdout),result);
    const overwritten=cli(p,args);assert.equal(overwritten.status,1);assert.match(overwritten.stderr,/fresh review directory/);
    writeFileSync(join(dir,'witnessed-cut.json'),'{}');const spoof=cli(p,args,'--verify');
    assert.equal(spoof.status,1);assert.match(spoof.stderr,/differs from independent replay/);
  }
});
test('supplied, explicitly tagged H.264 stays a decoded-frame owner proof, not an RGB capture claim', {timeout:300000},async t=>{
  if(!can('ffmpeg')||!can('ffprobe')||!spawnSync('ffmpeg',['-hide_banner','-encoders'],{encoding:'utf8'}).stdout.includes('libx264'))return t.skip('libx264 unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witnessed-cut-tagged-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const {args}=await fixture(d,{encoded:true}),ok=cli(d,args);
  assert.equal(ok.status,0,ok.stderr+ok.stdout);const report=JSON.parse(ok.stdout);
  assert.equal(report.state,'verified-witnessed-native-review');assert.ok(report.colorRelation.includes('declared-BT709-to-RGB'));
  assert.equal(report.opticalFocus,null);assert.equal(report.witnessOwnerRows.length,8);
});
test('stale proof, rescued partial trim and VFR source cannot produce a native review', {timeout:360000},async t=>{
  if(!can('ffmpeg')||!can('ffprobe'))return t.skip('FFmpeg unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witnessed-cut-refuse-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const {args}=await fixture(d);
  let bad=cli(d,{...args,witnessSha256:'0'.repeat(64)},'--out','stale');assert.equal(bad.status,1);assert.match(bad.stderr,/decoded witness receipt differs/);
  assert.ok(!existsSync(join(d,'stale')));
  bad=cli(d,{...args,to:24},'--out','clipped');assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).reason,'trim_would_remove_required_witness_frames');
  assert.ok(!existsSync(join(d,'clipped')));
  const short=encodeStereoPCM16(Buffer.alloc(3000*4),48000);writeFileSync(join(d,'short.wav'),short);
  bad=cli(d,{...args,sound:{file:'short.wav',sha256:hash(short),firstSample:0}},'--out','uncut-audio');
  assert.equal(bad.status,1);assert.match(bad.stderr,/does not cover the required whole-sample interval/);
  assert.ok(!existsSync(join(d,'uncut-audio')));
  const fractional=install({GtaError:Error}).globals.witnessedCut.plan({...args,rate:'30000/1001',from:1,to:25});
  assert.equal(fractional.reason,'native_trim_splits_pcm_sample');
  const v=await fixture(d,{irregular:true});assert.ok(v.proof.windows[2].rows[0].pts!==v.proof.windows[2].rows[0].frame*1000);bad=cli(d,v.args,'--out','vfr');
  assert.equal(bad.status,1,bad.stdout+bad.stderr);assert.match(bad.stderr,/frame rate|variable|irregular|source clock/i);
  assert.ok(!existsSync(join(d,'vfr')));
});
test('fresh public MCP exposes exact source ownership without byte access', {timeout:300000},async t=>{
  const n='offline-witnessed-cut-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const q={format:'auteur.witnessed-cut/1',title:'Local original',revision:'r1',witness:makeReview('original.mov','a'.repeat(64),false,clipRange(false)),
    witnessSha256:'b'.repeat(64),from:2,to:26,encoding:'full-rgb',transfer:'srgb',rate:'24/1',sound:{file:'source.wav',sha256:'c'.repeat(64)}};
  const find=await call('find',{kind:'api',query:'witnessed cut',limit:4});assert.match(find.content[0].text,/witnessedCut\.plan/);
  const help=await call('help',{goal:'Use my Take Witness report for a native trim with independently supplied audio.'});
  assert.match(help.content[0].text,/witnessedCut\.plan/);
  const r=await call('run',{code:'return witnessedCut.plan('+JSON.stringify(q)+');'});
  assert.equal(r._meta.requests,0);assert.equal(!!r.isError,false,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
