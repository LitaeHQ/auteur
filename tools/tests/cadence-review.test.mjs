import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {install} from '../../mcp/lang/modules/cadence_review.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';
import {readReviewBag} from '../post/read-review-bag.mjs';
import { sameData } from '../lib/same-data.mjs';

const engine=install({GtaError:Error}), native=engine.globals.cadenceReview;
const sha=x=>createHash('sha256').update(x).digest('hex');
const h='a'.repeat(64), w=92, height=62, R=[72,231,96];
function spec(){
  return {format:'auteur.cadence-review/1',title:'Lift card recovered cut',revision:'take-cad-01',
    pulldown:{format:'auteur.pulldown-desk/1',title:'Imported held cadence',source:{file:'archive.mov',sha256:h,mode:'held-frames',transfer:'srgb'},
      raster:[w,height],runs:[{id:'east',cycles:4,learnCycles:2},{id:'west',cycles:4,learnCycles:2}],
      witnesses:[{frame:12,sha256RGB:h},{frame:26,sha256RGB:h}]},
    pulldownProofSha256:h,from:5,to:75,witness:{title:'Exact delivery sample windows',track:{search:[7,7,64,55],rgb:R,tolerance:4,minPixels:35,maxPixels:80,maxRivalPermille:60},
      controls:[{id:'ref',rect:[69,10,87,56],minTexture:33,maxMeanDelta:0.1,maxChangedPermille:2}],
      windows:[{id:'empty',from:5,to:15,target:'absent'},{id:'base',from:20,to:30,target:'present',inside:[11,20,23,36]},
        {id:'moved',from:45,to:55,target:'present',inside:[38,13,51,28],relativeTo:'base',delta:[27,27,-7,-7]},
        {id:'clear',from:65,to:75,target:'absent'}]},
    sound:{file:'studio.wav',sha256:h,firstSample:213}};
}
function exec(k,a,input,enc=null){
  const r=spawnSync(k,a,{input,encoding:enc,timeout:300000,maxBuffer:40<<20,windowsHide:true});
  if(r.error)throw r.error;return r;
}
function cli(name,d,s,which,out){
  const p=join(d,name.replace('/','-')+'.json'),n=join(d,out);
  writeFileSync(p,JSON.stringify(s));return {p:n,r:exec(process.execPath,['tools/'+name+'.mjs','--spec',p,which,n],undefined,'utf8')};
}
function ok(r){assert.equal(r.status,0,String(r.stderr)+String(r.stdout).slice(0,1200));return r.stdout;}
function frames(){
  return Array.from({length:32},(_,i)=>{
    const b=Buffer.alloc(w*height*3),q=i<8||i>=26?null:i<18?[13,24]:[40,17];
    for(let y=0;y<height;y++)for(let x=0;x<w;x++){
      const fixed=x>=69&&x<87&&y>=10&&y<56;
      let c=fixed?((x+y)%2?[22,51,31]:[185,214,199]):[18+i%11,34+(x+i*3)%17,46+(i+y)%19];
      if(q&&x>=q[0]&&x<q[0]+7&&y>=q[1]&&y<q[1]+8)c=R;
      b.set(c,3*(y*w+x));
    }return b;
  });
}
function movie(d,raw,name,drift=false){
 const a=[0,0,1,1,1,2,2,3,3,3],b=[0,0,0,1,1,2,2,2,3,3],seq=[];
 for(let i=0;i<8;i++)for(const p of (i<4||drift&&i===7?b:a))seq.push(raw[i*4+p]);
 const p=join(d,name);
 ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+height,
 '-framerate','60000/1001','-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24','-threads','1','-video_track_timescale','60000','-f','mov',p],Buffer.concat(seq)));
 return sha(readFileSync(p));
}
function decoded(f,track){return ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',f,'-map',track==='v'?'0:v:0':'0:a:0',...(track==='v'?
 ['-fps_mode','passthrough','-pix_fmt','rgb24','-threads','1','-f','rawvideo']:['-f','s16le']),'pipe:1']));}
test('maps whole original delivered sample ranges into exact native and signed PCM clocks without reading input',()=>{
  const x=spec(),q=native.plan(x);
  assert.equal(q.state,'planned');assert.deepEqual(q.source.range,[5,75]);assert.deepEqual(q.native.range,[2,30]);
  assert.deepEqual(q.windows.map(w=>w.native),[[2,6],[8,12],[18,22],[26,30]]);
  assert.deepEqual(q.wavWindow,[3791,59847]);assert.equal(q.filesRead,false);assert.equal(q.mediaVerified,null);
  const orig=structuredClone(spec()), keep=native.plan(orig);orig.witness.track.rgb[0]=255;keep.native.range[0]=77;
  assert.deepEqual(engine.local(keep).example.track.rgb,R);assert.deepEqual(engine.local(keep).r.native.range,[2,30]);
  assert.equal(native.plan({...x,from:6}).reason,'source_boundary_splits_native_clock');
  assert.equal(native.plan({...x,to:70}).reason,'trim_would_remove_required_witness_frames');
  x.witness.windows[1].from=21;assert.equal(native.plan(x).reason,'witness_boundary_splits_native_clock');
  const a=spec();a.pulldown.witnesses.pop();assert.equal(native.plan(a).reason,'retained_run_lacks_withheld_rgb_anchor');
  const b=spec();b.pulldown.source.mode='woven-fields';b.from=5;b.to=35;b.witness.windows=b.witness.windows.map((win,i)=>({...win,from:[5,10,20,30][i],to:[10,15,25,35][i]}));
  b.pulldown.witnesses=[{frame:12,sha256RGB:h},{frame:26,sha256RGB:h}];
  const r=native.plan(b);assert.equal(r.state,'planned');assert.equal(r.source.unit,'woven-sample');assert.deepEqual(r.native.range,[4,28]);
});
test('replays a two-run supplied decode into exact edit/audio; refuses drift, stale proof, and a tampered receiver independently',{timeout:420000},t=>{
  if(!['ffmpeg','ffprobe'].every(b=>exec(b,['-version']).status===0))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-cadence-review-case-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const q=spec(),v=frames();q.pulldown.source.sha256=movie(d,v,'archive.mov');
  for(const a of q.pulldown.witnesses)a.sha256RGB=sha(v[a.frame]);
  const p=cli('post/pulldown-desk',d,q.pulldown,'--out','cadence');
  ok(p.r);q.pulldownProofSha256=sha(readFileSync(join(p.p,'pulldown-proof.json')));
  const pcm=Buffer.alloc(66000*4);
  for(let i=0;i<pcm.length/4;i++){pcm.writeInt16LE((i*71)%17117-8558,4*i);pcm.writeInt16LE((i*129)%19003-9501,4*i+2);}
  const wav=encodeStereoPCM16(pcm,48000);writeFileSync(join(d,q.sound.file),wav);q.sound.sha256=sha(wav);
  const a=cli('export/export-cadence-review',d,q,'--out','review'),r=JSON.parse(ok(a.r));
  assert.equal(r.state,'verified-recovered-native-review');assert.equal(r.gameVerified,null);assert.equal(r.approval,null);
  assert.deepEqual(r.tracks,{pictureFrames:28,stereoSamples:56056});assert.deepEqual(r.wavWindow,[3791,59847]);
  assert.deepEqual(r.nativeRows.map(k=>[k.reviewFrame,k.frame,k.sha256RGB]),v.slice(2,30).map((b,i)=>[i,i+2,sha(b)]));
  assert.ok(r.nativeRows.every(k=>k.consumed.every(x=>x.sample>=5&&x.sample<75)));
  const archive=readFileSync(join(a.p,'review.tar')),bag=readReviewBag(archive,r.archiveSha256),op=join(d,'check.mov');
  writeFileSync(op,bag.open('review.mov').bytes);
  sameData(decoded(op,'v'),Buffer.concat(v.slice(2,30)));
  sameData(decoded(op,'a'),pcm.subarray(4*3791,4*59847));
  const read=cli('export/export-cadence-review',d,q,'--verify','review');assert.deepEqual(JSON.parse(ok(read.r)),r);
  const stale=cli('export/export-cadence-review',d,{...q,pulldownProofSha256:'c'.repeat(64)},'--out','refused');
  assert.notEqual(stale.r.status,0);assert.match(stale.r.stderr,/trusted exact receipt/);assert.ok(!existsSync(stale.p));
  const bad={...q,pulldown:{...q.pulldown,source:{...q.pulldown.source,file:'drift.mov',sha256:movie(d,v,'drift.mov',true)}}};
  const refuse=cli('export/export-cadence-review',d,bad,'--out','late-phase-refused');
  assert.equal(refuse.r.status,2,refuse.r.stderr+refuse.r.stdout);assert.equal(JSON.parse(refuse.r.stdout).cadence.reason,'fixed-phase-failed-on-held-out-source');assert.ok(!existsSync(refuse.p));
  const forged=structuredClone(r);forged.nativeRows[0].consumed[0].sample++;
  writeFileSync(join(a.p,'cadence-review.json'),JSON.stringify(forged,null,2)+'\n');
  const mismatch=cli('export/export-cadence-review',d,q,'--verify','review');assert.equal(mismatch.r.status,1);assert.match(mismatch.r.stderr,/stored cadence receipts differ/);
});
test('plain supplied-language help distinguishes archival source ranges from native capture through public disconnected MCP',{timeout:300000},async t=>{
  const n='offline-cadence-review-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='Keep our original delivery sample addresses after 3:2 pulldown for a witnessed editable cut, not another capture.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/cadenceReview\.plan/);
  const d=await call('help',{scope:'supplied',goal,sources:['hard-cadence-movie','trusted-pulldown-recipe','native-stereo-wav']});
  assert.equal(d._meta.requests,0);const r=JSON.parse(d.content[0].text);assert.equal(r.stages[0].route.method,'cadenceReview.plan');
  assert.deepEqual(r.stages[0].route.missing,['fixed-reference-regions']);assert.equal(r.gameContacted,false);
  const q=await call('run',{code:'return cadenceReview.plan('+JSON.stringify(spec())+');'});
  assert.equal(q._meta.requests,0);assert.ok(!q.isError,q.content[0].text);assert.match(q.content[0].text,/"filesRead":\s*false/);
});
