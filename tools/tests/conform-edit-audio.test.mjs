import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { encodeStereoPCM16, renderFoley } from '../post/render-foley.mjs';
import { decodeProxyAPNG, decodeStereoPCM16, muxProxyPreview } from '../post/mux-proxy-preview.mjs';
import { conformEditAudio as conform } from '../post/conform-edit-audio.mjs';
import { sameData } from '../lib/same-data.mjs';

const rate=24000;
const asset={file:'wide.wav'};
function stereo(frames,at,hz=rate) {
  const b=Buffer.alloc(4*frames);
  for(let n=0;n<frames;n++) {
    const [left,right]=at(n);
    b.writeInt16LE(left,4*n);
    b.writeInt16LE(right,4*n+2);
  }
  return encodeStereoPCM16(b,hz);
}
const read=(b,i)=>[b.readInt16LE(44+4*i),b.readInt16LE(46+4*i)];
function move(id,from,to,n=to-from,source='wide') {
  return {id,source,outputFrames:n,pins:[{at:0,frame:from},{at:n,frame:to}]};
}
function spec(segments,frames=24) {
  return {format:'auteur.audio-conform/1',sampleRate:rate,fadeMs:0,audio:{wide:{...asset}},
    edit:{fps:24,sources:{wide:{frames,fps:24}},segments}};
}

test('normal speed is sample-exact, with stereo polarity, file origin and reused handles',()=>{
  const wave=stereo(26000,n=>[n,-n]);
  const s=spec([move('a',0,24)]);
  s.audio.wide.firstSample=-2000;
  const {wav,report}=conform(s,()=>wave);
  sameData(wav.subarray(44),wave.subarray(44+4*2000));
  assert.deepEqual(report.peakAbsPCM,[25999,25999]);
  assert.equal(report.sha256,createHash('sha256').update(wav).digest('hex'));
  assert.equal(report.syncVerified,null);
  assert.equal(report.gameVerified,null);
  s.edit.segments=[move('a',9,14),move('b',14,17),move('c',9,14)];
  s.audio.wide.firstSample=9000;
  let loads=0;
  const reused=conform(s,()=>{loads++; return wave;});
  assert.equal(loads,1);
  assert.deepEqual(read(reused.wav,8000),[0,0]);
  assert.deepEqual(read(reused.wav,7999),[7999,-7999]);
  assert.ok(reused.wav.subarray(44,44+5000*4).equals(reused.wav.subarray(44+8000*4)));
});

test('one continuous flow retains sound at a joint, hard cuts and held pictures do not',()=>{
  const s=spec([move('a',0,4),{...move('b',4,8),join:'flow'},move('c',8,12),
    {id:'pause',source:'wide',outputFrames:1,holdFrame:12},move('d',12,16)]);
  delete s.fadeMs;
  const {wav,report}=conform(s,()=>stereo(16000,()=>[10000,-9000]));
  assert.equal(report.audioRuns.length,3);
  assert.equal(report.audioRuns[0].fadeSamples,96);
  for(const n of [0,7999,8000,11999,12001,12500,12999,13000,16999]) assert.deepEqual(read(wav,n),[0,0]);
  for(const n of [96,3999,4000,8096,13100]) assert.deepEqual(read(wav,n),[10000,-9000]);
  assert.deepEqual(read(wav,48),[5000,-4500]);
  s.fromFrame=12;s.toFrame=13;s.audio={};
  const held=conform(s,()=>assert.fail('silent hold read a WAV'));
  assert.equal(held.report.frames,1000);
  assert.ok(held.wav.subarray(44).every(v=>v===0));
});

test('source cuts and fractional trim guards exclude even adjacent full-scale samples',()=>{
  const s=spec([move('a',1,3,4),move('b',3,4,2)]);
  s.edit.sources.wide.cuts=[3];s.sampleRate=44100;
  const first=Math.ceil(44100/24),cut=Math.ceil(44100*3/24),end=Math.ceil(44100*4/24);
  const a=stereo(end+200,n=>n<first||n>=end?[30000,30000]:n<cut?[7000,0]:[0,-3000],44100);
  const {wav,report}=conform(s,()=>a);
  const split=Math.round(Math.round(4/24*50000)*44100/50000);
  assert.deepEqual(report.audioRuns.map(x=>[x.fileBegin,x.fileEnd]),[[first,cut],[cut,end]]);
  assert.equal(report.audioRuns[1].begin,split);
  for(let i=0;i<report.frames;i++) {
    const pair=read(wav,i);
    assert.ok(i<split?pair[0]===7000&&pair[1]===0:pair[0]===0&&pair[1]===-3000);
  }
  s.edit.segments=[move('crossed',1,4,4)];
  const blocked=conform(s,()=>assert.fail('read media before validating edit'));
  assert.equal(blocked.report.state,'blocked');
  assert.match(blocked.report.reason,/source cut/);
  assert.equal(blocked.wav,null);
});

test('an authored beat and a cubic ramp relocate an actual sound to the edit clock',()=>{
  const s=spec([move('a',0,18,24)]);
  s.edit.beats=[{id:'door',segment:'a',atFrame:12,sourceFrame:6}];
  const wave=stereo(18000,n=>[n,n===6000?12000:0]);
  const {wav,report}=conform(s,()=>wave);
  assert.equal(report.state,'conformed');
  assert.deepEqual(report.spans[0].anchors[1],{frame:12,out:12000,sourceFrame:6});
  assert.deepEqual(read(wav,12000),[6000,12000]);
  assert.equal(read(wav,6000)[1],0);
  const {editTime}=makeEdit({GtaError:Error}).globals;
  const p=editTime.plan(s.edit);
  const samples=editTime.sample(p,[3,6,9,15,18,21]).rows;
  for(const row of samples) {
    const left=read(wav,row.atFrame*1000)[0];
    assert.ok(Math.abs(left-row.sourceFrame*1000)<2);
  }
  assert.notEqual(read(wav,6000)[0],3000,'interior cubic timing was replaced with straight lines');
});

test('speeding up filters high frequencies instead of naive sample dropping',()=>{
  const s=spec([move('fast',0,24,12)]);
  const tone=(n,hz)=>Math.round(10000*Math.cos(2*Math.PI*hz*n/rate));
  const {wav}=conform(s,()=>stereo(24000,n=>[tone(n,1200),tone(n,9000)]));
  let low=0,high=0;
  for(let n=50;n<11950;n++) {
    const [a,b]=read(wav,n);low+=a*a;high+=b*b;
  }
  assert.ok(Math.sqrt(low/11900)>6500);
  assert.ok(Math.sqrt(high/11900)<100);
});

test('ringing beyond PCM range blocks the render, not a silently clipped pass',()=>{
  const s=spec([move('slow',0,4,8)]);
  const src=stereo(4000,n=>[n<2000?-31000:31000,0]);
  const failed=conform(s,()=>src);
  assert.equal(failed.report.state,'blocked');
  assert.equal(failed.wav,null);
  assert.match(failed.report.reason,/overflow/);
  assert.equal(failed.report.failure.channel,0);
  s.audio.wide.gainDb=-5;
  const ok=conform(s,()=>src);
  assert.equal(ok.report.state,'conformed');
  assert.ok(ok.report.peakAbsPCM[0]<30000);
});

test('invalid inputs never guess a missing take, shorten a trim, or pad a handle',()=>{
  const s=spec([move('a',0,12)]);
  const full=stereo(12000,n=>[n,-n]);
  assert.throws(()=>conform({...s,audio:{}},()=>full),/missing moving/);
  assert.throws(()=>conform({...s,sampleRate:48000},()=>full),/rate differs/);
  assert.throws(()=>conform({...s,audio:{wide:{file:'../outside.wav'}}},()=>full),/filename/);
  assert.throws(()=>conform({...s,fadeMs:null},()=>full),/fadeMs/);
  assert.throws(()=>conform({...s,toFrame:25},()=>full),/integer frame/);
  assert.throws(()=>conform(spec([move('a',0,180)],180),()=>full),/six seconds/);
  assert.throws(()=>conform({...s,audio:{wide:{...asset,firstSample:1}}},()=>full),/needs WAV/);
  assert.throws(()=>conform(s,()=>stereo(11999,()=>[1,1])),/needs WAV/);
  assert.throws(()=>conform(s,()=>Buffer.alloc(500)),/RIFF/);
});

function foley() {
  const b=Buffer.alloc(44+2*24000);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=0;i<24000;i++) b.writeInt16LE(Math.round(8000*Math.cos(Math.PI*i/40)),44+2*i);
  const r=renderFoley({format:'auteur.foley-asset-mix/1',sampleRate:24000,assets:{bell:{file:'bell.wav'}},
    scene:{durationMs:1000,listener:[{atMs:0,pos:[0,0,1]}],sources:[{id:'wanderer',
      path:[{atMs:0,pos:[-1,1,1]}],cues:[{sound:'bell',fromMs:0,toMs:1000}]}]}},()=>b);
  assert.equal(r.report.state,'rendered');
  return r.wav;
}

test('CLI + disconnected MCP: Foley → cropped two-source conform → off-grid animatic MOV',{timeout:300000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'auteur-conform-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../post/conform-edit-audio.mjs',import.meta.url));
  const file=join(root,'edit.json'),out=join(root,'draft.wav'),movPath=join(root,'preview.mov');
  const go=()=>spawnSync(process.execPath,[cli,'--spec',file,'--out',out],{encoding:'utf8'});
  const s=spec([move('open',0,12,16),{id:'hold',source:'wide',outputFrames:3,holdFrame:12},move('last',0,12,12,'detail')]);
  s.edit.fps=24000/1001;
  s.fromFrame=2;s.toFrame=26;
  s.edit.sources.detail={fps:24,frames:24};
  s.audio.detail={file:'detail.wav'};
  writeFileSync(join(root,'wide.wav'),foley());
  writeFileSync(join(root,'detail.wav'),stereo(24000,()=>[-2000,3000]));
  writeFileSync(file,JSON.stringify({...s,edit:{...s.edit,sources:{...s.edit.sources,wide:{fps:24,frames:24,cuts:[6]}}}}));
  const fail=go(); assert.equal(fail.status,2,fail.stderr);
  assert.equal(JSON.parse(fail.stdout).state,'blocked');
  assert.equal(existsSync(out),false);
  writeFileSync(file,JSON.stringify(s));
  const ok=go();assert.equal(ok.status,0,ok.stderr);
  const summary=JSON.parse(ok.stdout),bytes=readFileSync(out),audio=decodeStereoPCM16(bytes);
  const again=go();assert.equal(again.status,1);assert.match(again.stderr,/EEXIST/);
  sameData(readFileSync(out),bytes);

  const box=colour=>({boxes:{bird:{min:[-.1,-.1,-.1],max:[.1,.1,.1],pos:[0,0,1],colour}},
    view:{pos:[0,-2,1],target:[0,0,1],fov:48}});
  const id='edit-audio-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(root,id);
  process.env.AUTEUR_DATA=join(root,'absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const scenes={wide:box('#ab8235'),detail:box('#3244dd')};
  const options={fps:8,width:96,height:64,fromFrame:s.fromFrame,toFrame:s.toFrame,strip:false};
  const r=await client.call('run',{code:`
    const edit=editTime.plan(${JSON.stringify(s.edit)});
    const proxy=animatic.render(edit,${JSON.stringify(scenes)},${JSON.stringify(options)});
    return [proxy.state,proxy.visualConfirmed];`});
  const message=r.content.find(c=>c.type==='text').text;
  assert.equal(!!r.isError,false,message);
  assert.equal(r._meta.requests,0);
  assert.match(message,/=> \["proxy_rendered",null\]/);
  const pictures=r.content.filter(c=>c.type==='image'&&c.mimeType==='image/png');
  assert.equal(pictures.length,1);
  const video=Buffer.from(pictures[0].data,'base64'),v=decodeProxyAPNG(video);
  let ticks=0;
  const boundaries=v.frames.map(f=>{ const n=Math.round(ticks*rate/50000);ticks+=f.ticks;return n; });
  assert.equal(summary.ticks,v.durationTicks);
  assert.equal(audio.frames,24024);
  for(const x of summary.spans) assert.ok(boundaries.includes(x.begin));
  const hold=summary.spans[1];
  assert.ok(audio.pcm.subarray(0,hold.begin*4).some(x=>x!==0));
  assert.ok(audio.pcm.subarray(hold.begin*4,hold.end*4).every(x=>x===0));
  assert.deepEqual(read(bytes,hold.end),[-2000,3000]);
  const result=muxProxyPreview(video,bytes);
  assert.equal(result.report.audio.frames,24024);
  assert.equal(result.report.audio.explicitTrim,false);
  writeFileSync(movPath,result.mov);
  const decoded=spawnSync('ffmpeg',['-v','error','-i',movPath,'-map','0:a:0','-f','s16le','pipe:1']);
  if(decoded.error?.code==='ENOENT') return t.diagnostic('ffmpeg not installed; mux bytes checked without an external decoder');
  assert.equal(decoded.status,0,decoded.stderr?.toString());
  sameData(decoded.stdout,audio.pcm);
});
