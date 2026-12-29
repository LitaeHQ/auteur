import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/binaural_preview.mjs';
import { renderBinauralPreview } from '../post/render-binaural-preview.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/render-binaural-preview.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.binauralPreview;
const near=(x,y,n=1e-6)=>assert.ok(Math.abs(x-y)<n,x+' != '+y);
function scene(){
  const raw=[
    [0,[4,4],[[.6,.1],[.6,.1]]],[45,[8,2],[[.4,.15],[.7,.1]]],[90,[12,1],[[.3,.15],[.8,.1]]],
    [135,[8,2],[[.4,.15],[.7,.1]]],[180,[4,4],[[.6,.1],[.6,.1]]],[225,[2,8],[[.7,.1],[.4,.15]]],
    [270,[1,12],[[.8,.1],[.3,.15]]],[315,[2,8],[[.7,.1],[.4,.15]]],[360,[4,4],[[.6,.1],[.6,.1]]],
  ];
  return {format:'auteur.binaural-preview/1',sampleRate:48000,durationMs:600,
    hrir:{id:'rehearsal',provenance:'authored',rows:raw,checks:[
      {row:[22.5,[6,3],[[.5,.125],[.65,.1]]],maxDelayErrorSamples:.1,maxTapError:.01},
      {row:[337.5,[3,6],[[.65,.1],[.5,.125]]],maxDelayErrorSamples:.1,maxTapError:.01},
    ]},
    listener:[[0,0,0,0],[600,0,0,0]],
    sources:[{id:'step',referenceM:Math.SQRT2,path:[[0,1,1],[100,1,1],[500,-1,1],[600,-1,1]]}]};
}
function waveform(frames,events,rate=48000){
  const b=Buffer.alloc(44+2*frames);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(2*rate,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(2*frames,40);
  for(const [sample,value] of events)b.writeInt16LE(value,44+2*sample);
  return b;
}
const mix=s=>({format:'auteur.binaural-render/1',scene:s,audio:{step:{file:'steps.wav'}}});
const read=(b,f,e)=>b.readInt16LE(44+4*f+2*e);

test('authored source motion and listener yaw produce opposite ear lags; minimum distance checks the entire segment',()=>{
  const s=scene(),q=p.plan(s);
  assert.equal(q.state,'planned');assert.equal(q.hrir.provenance,'authored');
  assert.equal(q.sources[0].closestM,1);assert.equal(q.sources[0].closestAtMs,300);
  const a=p.at(q,[0,300,550]).rows.map(x=>x.sources[0]);
  assert.deepEqual(a.map(s=>s.azimuthDeg),[45,0,315]);
  assert.deepEqual(a.map(s=>s.interauralDelaySamples),[6,0,-6]);
  near(a[1].amplitude,Math.SQRT2);
  assert.deepEqual(a[0].fir,[[.4,.15],[.7,.1]]);
  const yaw=scene();yaw.listener.at(-1)[3]=90;yaw.sources[0].path=[[0,1,1],[600,1,1]];
  assert.deepEqual(p.at(p.plan(yaw),[0,300,600]).rows.map(r=>r.sources[0].interauralDelaySamples),[6,0,-6]);
  const bad=scene();bad.sources[0].path=[[0,1,0],[600,-1,0]];
  const rejected=p.plan(bad);
  assert.equal(rejected.reason,'relative-source-clearance');
  assert.equal(rejected.sources[0].closestAtMs,300);
});

test('holdout fails closed; seam, slew and user-callback inputs cannot fake a passing HRIR receipt',()=>{
  const s=scene();s.hrir.checks[0].row[1][0]+=1;
  assert.equal(p.plan(s).reason,'held-out-ear-response-mismatch');
  const q=scene();q.hrir.rows[8][1][0]+=1;assert.throws(()=>p.plan(q),/0\/360 seam/);
  const t=scene();t.listener[1][3]=720;assert.throws(()=>p.plan(t),/yaw slew/);
  const z=scene(),ok=p.plan(z);z.hrir.rows[1][1][0]=77;ok.hrir.taps=2;
  assert.equal(p.at(ok,[0]).rows[0].sources[0].interauralDelaySamples,6);
  assert.throws(()=>p.at({...ok},[0]),/original successful/);
  let count=0;const bad=scene();
  Object.defineProperty(bad.hrir.rows[0][2][0],0,{get(){count++;return .6;},enumerable:true});
  assert.throws(()=>p.plan(bad),/plain own data/);assert.equal(count,0);
});

function fixed(delays,timing='picture-locked',d=1){
  const s=scene();
  s.durationMs=10; s.listener[1][0]=10;s.sources[0].path=[[0,0,d],[10,0,d]];s.sources[0].referenceM=d;
  s.hrir.rows=s.hrir.rows.map(row=>[row[0],delays,[[1],[1]]]);
  s.hrir.checks=s.hrir.checks.map(q=>({...q,row:[q.row[0],delays,[[1],[1]]]}));
  s.timing=timing;
  return s;
}
test('real FIR render keeps signed fractional-delay reconstruction, authored common propagation and tail beyond final emission',()=>{
  const click=waveform(1,[[0,8192]]),q=renderBinauralPreview(mix(fixed([.5,1.5])),()=>click);
  assert.equal(q.report.state,'rendered');assert.equal(q.report.latencyGuardSamples,1);
  assert.deepEqual([0,1,2,3,4].map(f=>read(q.data,f,0)),[-512,4608,4608,-512,0]);
  assert.deepEqual([0,1,2,3,4].map(f=>read(q.data,f,1)),[0,-512,4608,4608,-512]);
  const air=renderBinauralPreview(mix(fixed([0,0],'air',3.43)),()=>click);
  assert.equal(air.report.timing,'air');assert.equal(air.report.peaks[0].atSample,481);
  assert.equal(read(air.data,481,0),8192);
  assert.equal(air.report.tailFrames,2);
  assert.equal(read(air.data,480,0),0);
});

test('gain ceiling is a true write gate; clipped stereo is not quietly normalized or clamped',()=>{
  const s=fixed([0,0]);s.sources.push({...s.sources[0],id:'copy'});
  const c=mix(s);c.audio.copy={file:'steps.wav'};
  const a=renderBinauralPreview(c,()=>waveform(1,[[0,24576]]));
  assert.equal(a.data,null);assert.equal(a.report.stage,'mix');assert.equal(a.report.amplitude,1.5);
  assert.throws(()=>renderBinauralPreview(mix(fixed([0,0])),()=>waveform(1,[[0,8192]],44100)),/explicitly selected/);
  assert.throws(()=>renderBinauralPreview({...mix(s),audio:{step:{file:'steps.wav'},copy:{file:'../steps.wav'}}},()=>waveform(1,[[0,8192]])),/simple local mono/);
});

test('CLI makes real 48 kHz stereo; external FFmpeg recovers moving-ear timing reversal and full future filter tail',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-binaural-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const config=join(dir,'binaural.json'),src=join(dir,'steps.wav'),out=join(dir,'review.wav'),blocked=join(dir,'refused.wav');
  const run=o=>spawnSync(process.execPath,[cli,'--spec',config,'--out',o],{encoding:'utf8'});
  const s=scene(),bad=scene();bad.hrir.checks[0].row[1][0]+=2;
  const emission=[0,550*48,600*48-1];
  writeFileSync(src,waveform(600*48,emission.map(t=>[t,8192])));
  writeFileSync(config,JSON.stringify(mix(bad)));
  const no=run(blocked);assert.equal(no.status,2,no.stderr);assert.ok(!existsSync(blocked));
  writeFileSync(config,JSON.stringify(mix(s)));
  const res=run(out);assert.equal(res.status,0,res.stderr);
  const wav=readFileSync(out),receipt=JSON.parse(res.stdout);
  assert.equal(receipt.sha256,createHash('sha256').update(wav).digest('hex'));
  assert.equal(receipt.tailFrames,10);assert.ok(receipt.frames>600*48);
  assert.equal(run(out).status,1);sameData(readFileSync(out),wav);
  const n=spawnSync('ffmpeg',['-v','error','-i',out,'-f','s16le','-acodec','pcm_s16le','-'],{timeout:300000});
  if(n.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; WAV format and modeled delays/peaks already tested');
  assert.equal(n.status,0,String(n.stderr));assert.equal(n.stdout.length,4*receipt.frames);
  const at=(f,e)=>n.stdout.readInt16LE(4*f+2*e);
  assert.equal(at(3,1),Math.round(8192*.7));assert.equal(at(4,1),Math.round(8192*.1));
  assert.equal(at(9,0),Math.round(8192*.4));assert.equal(at(10,0),Math.round(8192*.15));
  assert.equal(at(emission[1]+3,0),at(3,1));assert.equal(at(emission[1]+9,1),at(9,0));
  assert.equal(at(emission[2]+10,1),at(10,0));
  assert.equal(at(2,1),0);assert.equal(at(emission[1]+2,0),0);
});

test('real disconnected MCP samples a moving listening perspective with zero game requests',{timeout:300000},async t=>{
  const id='auteur-binaural-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'binauralPreview.plan'})).content[0].text,/direction-indexed horizontal per-ear FIR/);
  const r=await client.call('run',{code:'const p=binauralPreview.plan('+JSON.stringify(scene())+'); const a=binauralPreview.at(p,[0,300,550]);'+
    'return [p.state,a.rows.map(x=>x.sources[0].interauralDelaySamples),a.hearingVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",\[6,0,-6\],null\]/);
});
