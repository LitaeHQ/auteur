import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { install } from '../../mcp/lang/modules/program_master.mjs';
import { sameData } from '../lib/same-data.mjs';

const host=()=>install({GtaError:Error});
const fs=48000;
const cli=fileURLToPath(new URL('../post/master-program-wav.mjs',import.meta.url));
function monoSine(i,f=997) {return Math.sin(2*Math.PI*f*i/fs);}
function fixture(sec,f) {
  const n=Math.floor(sec*fs),x=Buffer.alloc(44+4*n);
  x.write('RIFF',0);x.writeUInt32LE(x.length-8,4);x.write('WAVEfmt ',8);
  x.writeUInt32LE(16,16);x.writeUInt16LE(1,20);x.writeUInt16LE(2,22);
  x.writeUInt32LE(fs,24);x.writeUInt32LE(fs*4,28);x.writeUInt16LE(4,32);x.writeUInt16LE(16,34);
  x.write('data',36);x.writeUInt32LE(4*n,40);
  for(let i=0;i<n;i++) {
    const [l,r]=f(i);
    x.writeInt16LE(Math.round(l*32768),44+4*i);x.writeInt16LE(Math.round(r*32768),46+4*i);
  }
  return x;
}
const tone=(seconds,amplitude,stereo=true)=>fixture(seconds,i=>{
  const x=amplitude*monoSine(i);
  return [x,stereo?-x:0];
});
const near=(a,b,t=.15)=>assert.ok(Math.abs(a-b)<t,a+' vs '+b);
const sha=x=>createHash('sha256').update(x).digest('hex');

test('reference sine uses stereo energy, independent channel polarity, and full 400ms blocks',()=>{
  const h=host(),m=h.measureBytes(tone(2.05,.1)),single=h.measureBytes(tone(2.05,.1,false));
  assert.equal(m.state,'measured');
  assert.equal(m.audibilityVerified,null);
  assert.equal(m.integratedLufs!==null,true);
  near(m.integratedLufs,-20,.02);
  near(m.integratedLufs-single.integratedLufs,10*Math.log10(2),.00001);
  assert.equal(m.gate.blocks,17);
  assert.equal(m.gate.unusedTailFrames,m.frames%4800);
  assert.equal(m.gate.relativeBlocks,m.gate.blocks);
  assert.equal(h.measureBytes(tone(.2,.1)).state,'too_short');
  assert.equal(h.measureBytes(tone(1,0)).state,'below_gate');
});

test('high-frequency intersample energy is measured even when no PCM sample hits full scale',()=>{
  const h=host(),source=fixture(1,i=>[Math.sin(Math.PI*i/2+Math.PI/4)*1.1,0]),m=h.measureBytes(source);
  assert.ok(m.samplePeakDbfs< -2);
  assert.ok(m.estimatedTruePeakDbtp>.3);
  assert.equal(m.fullScaleSampleCounts[0],0);
  assert.equal(m.peakOversampling,4);
  const imp=fixture(3,i=>{
    if(i>fs&&i<fs+28) return [Math.sin(Math.PI*i/2+Math.PI/4)*1.1,0];
    const y=.025*monoSine(i);return [y,y];
  });
  const a=h.measureBytes(imp),g=h.globals.programMaster.gain(a,{targetLufs:-18,ceilingDbtp:-1});
  assert.equal(g.state,'blocked');
  assert.match(g.reason,/no constant gain/);
  assert.equal(h.render(a,{targetLufs:-18}).wav,null);
});

test('relative gating drops quieter blocks without discarding them from the absolute report',()=>{
  const h=host(),b=fixture(4,i=>{
    const v=(i<2*fs?.1:.006)*monoSine(i);return [v,v];
  });
  const m=h.measureBytes(b);
  assert.equal(m.gate.blocks,37);
  assert.equal(m.gate.absoluteBlocks,37);
  assert.ok(m.gate.relativeBlocks<22);
  assert.ok(m.integratedLufs>-21&&m.integratedLufs< -20);
});

test('solves gain across absolute gate transitions and remeasures the quantized delivery',()=>{
  const h=host(),b=fixture(5,i=>{
    const a=i<2*fs?.00062:.00021,v=a*monoSine(i);return [v,-v];
  }),r=h.measureBytes(b);
  assert.equal(r.state,'measured');
  assert.ok(r.gate.absoluteBlocks<r.gate.blocks);
  const p=h.globals.programMaster.gain(r,{targetLufs:-52,toleranceLu:.6,maxBoostDb:25});
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.ok(p.candidateIntervals>1);
  assert.ok(Math.abs(p.gainDb-(-52-r.integratedLufs))>.5);
  const out=h.render(r,{targetLufs:-52,toleranceLu:.6,maxBoostDb:25});
  assert.equal(out.report.state,'rendered',JSON.stringify(out.report));
  near(out.report.output.integratedLufs,-52,.15);
  assert.ok(out.report.output.gate.absoluteBlocks>r.gate.absoluteBlocks);
  assert.equal(out.report.output.frames,r.frames);
});

test('no forged programme receipts, accessors, or unsupported PCM',()=>{
  const h=host(),m=h.measureBytes(tone(.6,.05)),g=h.globals.programMaster;
  assert.throws(()=>g.gain({...m},{targetLufs:-23}),/original programme/);
  const trueLufs=m.integratedLufs;
  m.integratedLufs=-1;
  near(g.gain(m,{targetLufs:-23}).gainDb,-23-trueLufs,.001);
  let called=0;
  assert.throws(()=>g.gain(m,{get targetLufs(){called++;return -23;}}),/accessor/);
  assert.equal(called,0);
  const b=tone(.6,.1);b.writeUInt32LE(44100,24);b.writeUInt32LE(44100*4,28);
  assert.throws(()=>h.measureBytes(b),/48 kHz/);
  assert.throws(()=>g.measure('data:audio/wav;base64,'+b.toString('base64')),/canonical/);
});

test('real CLI writes a measured gain-only WAV; independent FFmpeg EBU R128 agrees',{timeout:300000},t=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-master-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const src=join(d,'source.wav'),out=join(d,'master.wav'),miss=join(d,'miss.wav');
  const bytes=fixture(3,i=>{const v=(i<2*fs?.18:.015)*monoSine(i);return [v,-v];});
  writeFileSync(src,bytes);
  const go=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  const bad=go(['--master',src,'--out',miss,'--target-lufs','-8','--ceiling-dbtp','-15']);
  assert.equal(bad.status,2,bad.stderr||bad.stdout);assert.equal(existsSync(miss),false);
  const result=go(['--master',src,'--out',out,'--target-lufs','-23']);
  assert.equal(result.status,0,result.stderr||result.stdout);
  const r=JSON.parse(result.stdout),outBytes=readFileSync(out);
  assert.equal(r.state,'rendered');
  near(r.output.integratedLufs,-23,.02);
  assert.equal(r.outputSha256,sha(outBytes));
  sameData(readFileSync(src),bytes);
  const amplified=10**(r.gainDb/20);
  for(const i of [0,1,77,999,7012,100340]) for(let ch=0;ch<2;ch++) {
    const j=44+i*4+ch*2;
    assert.equal(outBytes.readInt16LE(j),Math.round(bytes.readInt16LE(j)*amplified));
  }
  const retry=go(['--master',src,'--out',out,'--target-lufs','-23']);
  assert.equal(retry.status,1,retry.stderr);assert.match(retry.stderr,/EEXIST/);
  sameData(readFileSync(out),outBytes);
  const ff=spawnSync('ffmpeg',['-hide_banner','-nostats','-i',out,'-af','ebur128=peak=true:framelog=quiet','-f','null','-'],{encoding:'utf8'});
  if(ff.error?.code==='ENOENT') return t.diagnostic('FFmpeg unavailable; direct samples and programme checks passed');
  assert.equal(ff.status,0,ff.stderr);
  const measured=ff.stderr.slice(ff.stderr.lastIndexOf('Summary:'));
  const i=measured.match(/I:\s+(-?\d+\.\d+)\s+LUFS/);
  const peak=measured.match(/Peak:\s+(-?\d+\.\d+)\s+dBFS/);
  assert.ok(i&&peak,measured);
  near(Number(i[1]),r.output.integratedLufs,.12);
  near(Number(peak[1]),r.output.estimatedTruePeakDbtp,.2);
});

test('public disconnected MCP measures supplied stereo bytes and plans gain with no game requests',{timeout:300000},async t=>{
  const id='auteur-master-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'programMaster.gain'});
  assert.match(h.content[0].text,/absolute gating/);
  const media=tone(.4,.1).toString('base64');
  const r=await client.call('run',{code: `
      const p=programMaster.measure(${JSON.stringify(media)});
      const g=programMaster.gain(p,{targetLufs:-23});
      return [p.state,g.state,p.gate.blocks,Math.round(g.projectedLufs),g.gameVerified];`});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);
  assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["measured","planned",1,-23,null\]/);
});
