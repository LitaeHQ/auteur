import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/wave_sync.mjs';
import { conformWaveSync } from '../post/conform-wave-sync.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/conform-wave-sync.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.waveSync;
const near=(a,b,t)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const rate=48000;
const rms=x=>Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length);
const want=253.4,drift=470;
const startMs=900,endMs=2100;
function wav(frames,channels,fn){
  const b=Buffer.alloc(44+frames*channels*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);b.writeUInt32LE(rate,24);
  b.writeUInt32LE(rate*2*channels,28);b.writeUInt16LE(2*channels,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=0;i<frames;i++)for(let ch=0;ch<channels;ch++) b.writeInt16LE(Math.round(32768*fn(i,ch)),44+2*(i*channels+ch));
  return b;
}
const frequencies=[157.317,261.19,437.715,612.121,715.257,919.513,1123.7,1489.31,
  1863.276,2387.321,2667.763,3141.53,3874.875,4209.513,5181.263,5941.78];
const speechLike=n=>.038*frequencies.reduce((s,f,i)=>s+Math.cos(2*Math.PI*f*n/rate+i*.73),0);
const isolated=n=>.21*Math.sin(2*Math.PI*479*n/rate)+.05*Math.cos(2*Math.PI*1351.5*n/rate+.35);
function files(){
  return new Map([['scratch.wav',wav(5*rate,1,speechLike)],['take.wav',wav(5*rate,2,(n,ch)=>{
    const x=(n-want)/(1+drift*1e-6);
    return ch===0 ? .73*speechLike(x)+.035 : isolated(x);
  })]]);
}
function plain(){
  return {format:'auteur.wave-sync/1',sampleRate:rate,marks:[24000,60000,96000,132000,168000].map((x,i)=>({
    id:'m'+i,role:i%2?'check':'fit',referenceSample:x,takeSample:want+(1+drift/1e6)*x,windowFrames:576,
  }))};
}
const spec=()=>({format:'auteur.wave-sync-render/1',referenceFile:'scratch.wav',takeFile:'take.wav',takeChannels:2,takeChannel:1,
  windows:[500,1250,2000,2750,3500,4250,4500].map((centerMs,i)=>({id:'m'+i,centerMs,lengthMs:18,role:i%2?'check':'fit'})),
  search:{searchRadiusMs:80,minCorrelation:.73,minPeakMargin:.08},render:{fromMs:startMs,toMs:endMs}});

test('fit estimates signed lag/drift only from training marks and verifies withheld clock across both halves',()=>{
  const s=plain(),a=p.fit(s);
  assert.equal(a.state,'fitted');
  near(a.offsetSamples,want,1e-7);assert.equal(a.driftPpm,470);
  assert.equal(a.maxCheckResidualSamples,0);assert.equal(a.mediaVerified,null);
  const c=p.sample(a,[90000]);near(c.rows[0].takeSample,want+90000*1.00047,1e-7);
  s.marks[1].takeSample+=8;
  const bad=p.fit(s);assert.equal(bad.reason,'held-out-residual-exceeds-bound');assert.equal(bad.failedMark,'m1');
  a.rate=1;near(p.sample(a,[90000]).rows[0].takeSample,c.rows[0].takeSample,1e-10);
  assert.throws(()=>p.sample({...a},[90000]),/original successful fit/);
  assert.throws(()=>p.sample(a,[160]),/outside the trained span/);
  const t=plain();t.marks[1].role='fit';assert.equal(p.fit(t).reason,'not-enough-training-and-check-marks');
  const q=plain();q.marks[0].windowFrames=4000;q.marks[1].referenceSample=26000;
  assert.throws(()=>p.fit(q),/overlap/);
});

test('recorded broadband control recovers real fractional offset and clock drift, with both take channels preserved',()=>{
  const assets=files(),r=conformWaveSync(spec(),name=>assets.get(name));
  assert.equal(r.report.state,'conformed',JSON.stringify(r.report));
  near(r.report.fit.offsetSamples,want,.3);
  near(r.report.fit.driftPpm,drift,3);
  assert.ok(r.report.fit.maxCheckResidualSamples<.25);
  assert.equal(r.report.takeChannels,2);
  assert.equal(r.report.avSyncVerified,null);
  const within=r.report.renderedChecks.filter(q=>q.withinTolerance);
  assert.equal(within.length,1);assert.equal(within[0].id,'m1');assert.ok(Math.abs(within[0].residualSamples)<.2);
  assert.equal(r.report.renderedChecks.filter(q=>q.state==='outside-output-witness-span').length,2);
  assert.equal(r.data.readUInt16LE(22),2);
  const deviations=[[],[]];
  for(let i=0;i<r.report.frames;i+=11) {
    const n=startMs*48+i;
    deviations[0].push(r.data.readInt16LE(44+4*i)/32768-(.73*speechLike(n)+.035));
    deviations[1].push(r.data.readInt16LE(46+4*i)/32768-isolated(n));
  }
  assert.ok(rms(deviations[0])<.003,'reference-matched channel not aligned');
  assert.ok(rms(deviations[1])<.0007,'untouched second-channel timing not aligned');
  const bad=spec();bad.render.fromMs=200;
  assert.equal(conformWaveSync(bad,n=>assets.get(n)).report.reason,'requested-excerpt-outside-measured-fit-span');
  bad.render.fromMs=startMs;bad.render.peakCeilingDb=-24;
  assert.equal(conformWaveSync(bad,n=>assets.get(n)).report.reason,'aligned-audio-peak-ceiling-exceeded');
});

test('periodic overlap, inverted recording, and quiet reference windows cannot pass',()=>{
  const q=spec();q.takeChannels=1;
  q.search.priorOffsetMs=.1;
  const periodic=wav(5*rate,1,n=>.3*Math.sin(2*Math.PI*1000*n/rate));
  assert.equal(conformWaveSync(q,()=>periodic).report.reason,'ambiguous-alternative-waveform-peak');
  const a=new Float64Array(5*rate);let seed=29;
  for(let i=0;i<a.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[i]=.46*(seed/4294967296-.5);}
  const x=wav(5*rate,1,n=>a[n]),y=wav(5*rate,1,n=>-(a[n-140]??0));
  const inverted=conformWaveSync(q,n=>n==='scratch.wav'?x:y);
  assert.equal(inverted.report.reason,'opposite-polarity-evidence');
  const z=wav(5*rate,1,()=>0);
  assert.equal(conformWaveSync(q,()=>z).report.reason,'reference-window-too-quiet');
});

test('real CLI writes immutable aligned stereo WAV and external FFmpeg independently decodes exact rendered samples',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-wave-sync-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const assets=files();
  for(const [name,data] of assets)writeFileSync(join(dir,name),data);
  const config=join(dir,'sync.json'),out=join(dir,'aligned.wav'),refused=join(dir,'refused.wav');
  const run=o=>spawnSync(process.execPath,[cli,'--spec',config,'--out',o],{encoding:'utf8',timeout:300000});
  const bad=spec();bad.render.fromMs=100;
  writeFileSync(config,JSON.stringify(bad));
  const stopped=run(refused);assert.equal(stopped.status,2,stopped.stderr);assert.ok(!existsSync(refused));
  writeFileSync(config,JSON.stringify(spec()));
  const r=run(out);assert.equal(r.status,0,r.stderr+r.stdout);
  const data=readFileSync(out),receipt=JSON.parse(r.stdout);
  assert.equal(receipt.sha256,createHash('sha256').update(data).digest('hex'));
  assert.equal(receipt.referenceSha256,createHash('sha256').update(assets.get('scratch.wav')).digest('hex'));
  assert.equal(run(out).status,1);sameData(readFileSync(out),data);
  const dec=spawnSync('ffmpeg',['-v','error','-i',out,'-f','s16le','-acodec','pcm_s16le','-'],{timeout:300000});
  if(dec.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; measured matching, retained stereo and local CLI verified');
  assert.equal(dec.status,0,String(dec.stderr));sameData(dec.stdout,data.subarray(44));
  near(dec.stdout.readInt16LE(2)/32768,isolated(startMs*48),.0003);
});

test('real disconnected MCP exposes timing-map fit and sample with no game or audio requests',{timeout:300000},async t=>{
  const id='auteur-wave-sync-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'waveSync.fit'})).content[0].text,/independent training and withheld cue correspondences/);
  const r=await client.call('run',{code:'const p=waveSync.fit('+JSON.stringify(plain())+');const a=waveSync.sample(p,[90000]);'+
    'return [p.state,Math.round(p.offsetSamples),p.driftPpm,a.mediaVerified,p.gameVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["fitted",253,470,null,null\]/);
});
