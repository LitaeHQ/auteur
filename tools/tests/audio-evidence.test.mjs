import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install } from '../../mcp/lang/modules/audio_evidence.mjs';

const {audioEvidence:{audit}}=install(new Proxy({GtaError:Error},{get(obj,k) {
  assert.equal(k,'GtaError'); // No scene, capture, files or other tools.
  return obj[k];
}})).globals;

function wave({rate=16000,channels=1,ms=800,regions=[],noise=0,chunk=false}={}) {
  const count=rate*ms/1000, stride=channels*2, extra=chunk?12:0;
  const b=Buffer.alloc(44+extra+count*stride);
  b.write('RIFF',0); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(channels,22);
  b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*stride,28); b.writeUInt16LE(stride,32); b.writeUInt16LE(16,34);
  if (chunk) { b.write('JUNK',36); b.writeUInt32LE(3,40); } // includes the pad byte
  b.write('data',36+extra); b.writeUInt32LE(count*stride,40+extra);
  for (let i=0;i<count;i++) {
    const t=i*1000/rate, row=regions.find(([a,z])=>t>=a && t<z);
    for (let c=0;c<channels;c++) {
      const magnitude=row?.[2]??noise;
      const sign=(i+c)%2?-1:1;
      b.writeInt16LE(magnitude===32768?(sign===1?32767:-32768):sign*magnitude,44+extra+i*stride+c*2);
    }
  }
  return b;
}
const pcm=o=>wave(o).toString('base64');
const intact=ms=>({fromProcessMs:ms,silenceFilledMs:0,lateTrimmedMs:0});
const event=(fromMs,toMs,minActiveMs=40)=>({id:'cue',expect:'activity',fromMs,toMs,minActiveMs});
const quiet=(fromMs,toMs)=>({id:'pause',expect:'quiet',fromMs,toMs});

test('measure sustained multichannel energy and quiet separately without phase cancellation or audio attribution',()=>{
  const wav=pcm({rate:48000,channels:2,regions:[[300,400,4096]],noise:32,chunk:true});
  const result=audit(wav,{windows:[event(280,440,80),quiet(480,600)],continuity:intact(800),baseline:{fromMs:40,toMs:180}});
  assert.equal(result.state,'sampled');
  assert.equal(result.source,'supplied');
  assert.equal(result.runtimeTrusted,false);
  assert.equal(result.semanticVerdict,null);
  assert.equal(result.executed,false);
  assert.deepEqual(result.format,{encoding:'pcm16',channels:2,sampleRate:48000,frames:38400,durationMs:800});
  assert.equal(result.baseline.state,'sampled');
  assert.equal(result.windows[0].definiteActiveMs,100);
  assert.ok(result.windows[0].definitePeakDb > -19);
  assert.equal(result.windows[1].reason,'encoded-peak-within-bound');
  const clipped=audit(pcm({regions:[[0,100,32768]]}),{windows:[event(0,200)]});
  assert.equal(clipped.clippedFrames,1600);
  assert.equal(clipped.peakDb,0);
  assert.equal(clipped.windows[0].state,'sampled'); // encoded effect, not clean audio
});

test('wrong-time bursts and padding preserve direct counterevidence without pretending silence',()=>{
  const wav=pcm({regions:[[500,560,2048]]}), windows=[event(200,340),quiet(460,620)];
  const actual=audit(wav,{windows,continuity:intact(800)});
  assert.equal(actual.state,'contradicted');
  assert.deepEqual(actual.windows.map(r=>r.state),['not-observed','contradicted']);
  const padded=audit(wav,{windows,continuity:{fromProcessMs:780,silenceFilledMs:20,lateTrimmedMs:0}});
  assert.equal(padded.state,'contradicted');
  assert.deepEqual(padded.windows.map(r=>r.state),['inconclusive','contradicted']);
  assert.equal(padded.continuity.state,'silence-filled');
  const noReport=audit(pcm({}),{windows:[quiet(40,400)]});
  assert.equal(noReport.windows[0].reason,'capture-coverage-or-continuity-unverified');
  const trimmed=audit(pcm({}),{windows:[event(100,300)],continuity:{...intact(800),lateTrimmedMs:10}});
  assert.equal(trimmed.windows[0].state,'inconclusive');
  assert.equal(trimmed.continuity.state,'trimmed');
  const interrupted=audit(wav,{ windows:[event(460,620)], baseline:{fromMs:30,toMs:140},continuity:{
    fromProcessMs:790,silenceFilledMs:10,lateTrimmedMs:0
  }});
  assert.equal(interrupted.baseline.state,'inconclusive');
  assert.equal(interrupted.windows[0].reason,'baseline-unverified');
});

test('uncertain clip origin distinguishes proven from possible time placement',()=>{
  const wav=pcm({regions:[[200,260,4096]]}), w=event(10230,10310);
  const a=audit(wav,{windows:[w],alignment:{earliestMs:10000,latestMs:10050},continuity:intact(800)});
  assert.equal(a.windows[0].reason,'activity-window-edge-ambiguous');
  assert.equal(a.windows[0].definiteActiveMs,20);
  assert.equal(a.windows[0].possibleActiveMs,60);
  const b=audit(wav,{windows:[w],alignment:{earliestMs:10040,latestMs:10040},continuity:intact(800)});
  assert.equal(b.windows[0].state,'sampled');
  const c=audit(pcm({regions:[[200,240,4096]]}),{
    windows:[quiet(10240,10300)],alignment:{earliestMs:10000,latestMs:10030},continuity:intact(800)
  });
  assert.equal(c.windows[0].reason,'quiet-window-edge-ambiguous');
  const d=audit(wav,{windows:[event(10180,10330)],alignment:{earliestMs:10000,latestMs:10000},continuity:intact(900)});
  assert.equal(d.continuity.state,'duration-mismatch');
  assert.equal(d.windows[0].reason,'clocked-capture-duration-mismatch');
});

test('an uncertain baseline is an energy range, not a way to hide a possible cue',()=>{
  const wav=pcm({regions:[[200,220,8000],[400,480,2048]],noise:32});
  const result=audit(wav,{windows:[event(10390,10560)],baseline:{fromMs:10100,toMs:10210},
    alignment:{earliestMs:10000,latestMs:10050},continuity:intact(800)});
  assert.equal(result.baseline.state,'sampled');
  assert.equal(result.baseline.definiteBins,3);
  assert.equal(result.windows[0].reason,'baseline-threshold-or-window-ambiguous');
  assert.equal(result.windows[0].definiteActiveMs,0);
  assert.equal(result.windows[0].possibleActiveMs,80);
  assert.equal(result.windows[0].thresholdRangeDb[0],-40);
  assert.ok(result.windows[0].thresholdRangeDb[1]>-5);
});

test('an unchecked late window is not quiet, and two short separated hits are not a sustained cue',()=>{
  const short=audit(pcm({ms:220}),{windows:[quiet(160,280)],continuity:intact(220)});
  assert.equal(short.windows[0].covered,false);
  assert.equal(short.windows[0].state,'inconclusive');
  const hits=audit(pcm({regions:[[200,220,5000],[260,280,5000]]}),{windows:[event(180,300)],continuity:intact(800)});
  assert.equal(hits.windows[0].possibleActiveMs,20);
  assert.equal(hits.windows[0].state,'not-observed');
  const baseline=audit(pcm({noise:32768}),{windows:[event(200,280)],baseline:{fromMs:0,toMs:100},continuity:intact(800)});
  assert.equal(baseline.baseline.state,'no-headroom');
  assert.equal(baseline.windows[0].state,'inconclusive');
});

test('strictly reject compressed, truncated, ambiguous, lossy and unbounded inputs',()=>{
  const w={windows:[event(80,240)]};
  for (const bad of [null,'C:\\audio.wav',pcm({})+'\n',wave({}).subarray(0,70).toString('base64'),pcm({channels:3}),pcm({ms:20010})])
    assert.throws(()=>audit(bad,w),/audioEvidence:/);
  const badRate=wave({}); badRate.writeUInt32LE(123,28);
  assert.throws(()=>audit(badRate.toString('base64'),w),/frame layout/);
  const badFmt=wave({}); badFmt.writeUInt16LE(3,20);
  assert.throws(()=>audit(badFmt.toString('base64'),w),/PCM16/);
  const badData=wave({chunk:true}); badData.write('data',36);
  assert.throws(()=>audit(badData.toString('base64'),w),/one nonempty/);
  assert.throws(()=>audit(pcm({}),{...w,baseline:{fromMs:60,toMs:120}}),/cannot overlap/);
  assert.throws(()=>audit(pcm({}),{...w,continuity:{silenceFilledMs:0}}),/all three/);
  assert.throws(()=>audit(pcm({}),{...w,alignment:{earliestMs:99,latestMs:98}}),/alignment/);
  assert.throws(()=>audit(pcm({}),{windows:[event(40,200),event(220,280)]}),/unique/);
  assert.throws(()=>audit(pcm({}),{windows:new Array(1)}),/plain value/);
  let calls=0;
  assert.throws(()=>audit(pcm({}),{get windows(){calls++;return w.windows;}}),/plain value/);
  assert.equal(calls,0);
});

test('sixteen separate windows return a bounded report without PCM',()=>{
  const ids=Array.from({length:16},(_,i)=>({...quiet(100+i*100,180+i*100),id:'event-'+i}));
  const r=audit(pcm({ms:2000}),{windows:ids,continuity:intact(2000)});
  assert.equal(r.state,'sampled');
  assert.equal(r.windows.length,16);
  assert.ok(JSON.stringify(r,null,1).length<14000);
  assert.equal(r.samples,undefined);
});

test('real disconnected MCP: inspect an expected cue, late energy, and padded silence with no audio capture', {timeout:300000}, async()=>{
  const name='auteur-audio-evidence-'+randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'audioEvidence.audit'});
    assert.match(help.content[0].text,/bounded supplied PCM16 WAV/);
    const wave=pcm({rate:48000,channels:2,ms:600,regions:[[200,280,3000]]});
    const response=await call('run',{code:[
      'const wave='+JSON.stringify(wave)+';',
      'const full={fromProcessMs:600,silenceFilledMs:0,lateTrimmedMs:0};',
      'const cues='+JSON.stringify([event(160,320),quiet(340,540)])+';',
      'const c=await game.contracts(["audioEvidence.audit"]);',
      'const a=audioEvidence.audit(wave,{windows:cues,continuity:full});',
      'const b=audioEvidence.audit(wave,{windows:'+JSON.stringify([event(40,160),quiet(180,300)])+',continuity:full});',
      'const d=audioEvidence.audit(wave,{windows:cues,continuity:{...full,fromProcessMs:580,silenceFilledMs:20}});',
      'return {names:c.available.map(x=>x.name),good:[a.state,a.source,a.semanticVerdict,a.executed],',
      '  wrong:b.windows.map(x=>x.state),padded:d.windows.map(x=>x.state)};',
    ].join('\n')});
    const msg=response.content.find(c=>c.type==='text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|UklGR/);
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{
      names:['audioEvidence.audit'],good:['sampled','supplied',null,false],
      wrong:['not-observed','contradicted'],padded:['sampled','inconclusive'],
    });
  } finally { close(); }
});

test('real disconnected cross-tool check: sampled speaking flags cannot move a late encoded sound into the turn', {timeout:300000}, async()=>{
  const name='auteur-audio-dialogue-'+randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close}=await import('../mcp-call.mjs?audio-dialogue');
  try {
    const wave=pcm({rate:16000,channels:2,ms:1100,regions:[[900,1000,3000]]});
    const response=await call('run',{code:[
      'const wave='+JSON.stringify(wave)+';',
      'const p=dialogue.plan({durationMs:1100,quietMs:120,turns:[{id:"greet",role:"guide",cue:"0x080AD4ED",voice:"jason",atMs:300,startByMs:500,endByMs:750}]});',
      'const t=p.turns[0], base=50000;',
      'const a=dialogue.audit(p,{clock:{startMs:base,endMs:base+1100},receipts:[{id:t.id,role:t.role,cue:t.cue,voice:t.voice,variant:t.variant,',
      '  startMs:base+330,endMs:base+420,accepted:true,before:false}],samples:Array.from({length:11},(_,i)=>({startMs:base+i*100,endMs:base+i*100+10,speaking:{guide:i===4||i===5}}))});',
      'const heard=a.turns[0].witnesses, tail=a.quietWindows.at(-1);',
      'const b=audioEvidence.audit(wave,{alignment:{earliestMs:base,latestMs:base},continuity:{fromProcessMs:1100,silenceFilledMs:0,lateTrimmedMs:0},',
      '  windows:[{id:"activity",expect:"activity",fromMs:heard.first.startMs,toMs:heard.last.endMs},',
      '           {id:"tail",expect:"quiet",fromMs:base+tail.fromMs,toMs:base+tail.toMs}]});',
      'return [a.state,a.audioVerdict,b.windows.map(x=>x.state),b.semanticVerdict,b.runtimeTrusted];',
    ].join('\n')});
    const msg=response.content.find(c=>c.type==='text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),
      ['sampled',null,['not-observed','contradicted'],null,false]);
  } finally { close(); }
});
