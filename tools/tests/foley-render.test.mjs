import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { install as makeFoley } from '../../mcp/lang/modules/foley.mjs';
import { parseMonoPCM16,renderFoley } from '../post/render-foley.mjs';
import { sameData } from '../lib/same-data.mjs';

const rate=24000;
const point=pos=>[{atMs:0,pos}];
const cue=(sound,fromMs,toMs,more={})=>({sound,fromMs,toMs,...more});
const defaultSpec={
  format:'auteur.foley-asset-mix/1',sampleRate:rate,assets:{tap:{file:'tap.wav'}},
  scene:{durationMs:200,listener:point([0,0,1]),sources:[
    {id:'left',path:point([-1,0,1]),cues:[cue('tap',20,120,{offsetFrames:7,attackMs:20,releaseMs:20})]},
  ]},
};
function source(frames,at=(i)=>i%2===0?12000:-12000,fs=rate,channels=1) {
  const b=Buffer.alloc(44+frames*channels*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);
  b.writeUInt32LE(fs,24);b.writeUInt32LE(fs*channels*2,28);b.writeUInt16LE(channels*2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(frames*channels*2,40);
  for(let i=0;i<frames*channels;i++) b.writeInt16LE(at(i),44+2*i);
  return b;
}
const stereo=(wav,i)=>[wav.readInt16LE(44+4*i),wav.readInt16LE(46+4*i)];
const read=(map)=>x=>{assert.ok(Object.hasOwn(map,x));return map[x];};

test('audible preview writes exact sample-aligned mono slice, linear fades, hard pan and silence',()=>{
  const r=renderFoley(defaultSpec,read({'tap.wav':source(3000)}));
  assert.equal(r.report.state,'rendered');
  assert.equal(r.report.audioVerified,undefined); // sample verification is not a game-audio claim
  assert.equal(r.report.audibilityVerified,null);
  assert.equal(r.report.measured[0].frames,2400);
  assert.equal(r.report.measured[0].offsetFrames,7);
  assert.equal(r.wav.readUInt16LE(22),2);
  assert.equal(r.wav.readUInt32LE(24),rate);
  assert.equal(r.wav.readUInt32LE(40),4800*4);
  assert.deepEqual(stereo(r.wav,479),[0,0]);
  assert.deepEqual(stereo(r.wav,480),[0,0]);
  assert.deepEqual(stereo(r.wav,720),[-6000,0]);
  assert.deepEqual(stereo(r.wav,961),[12000,0]);
  assert.deepEqual(stereo(r.wav,2640),[-6000,0]);
  assert.deepEqual(stereo(r.wav,2880),[0,0]);
  assert.match(r.report.sha256,/^[a-f0-9]{64}$/);
});

test('measure exact source slice before optimizing trim instead of trusting unrelated file peaks',()=>{
  const a=source(5000,i=>i<1000?30000:(i%2?10000:-10000));
  const spec={...defaultSpec,scene:{...defaultSpec.scene,peakCeilingDb:-15,sources:[
    {id:'held',path:point([-1,0,1]),maxTrimDb:12,cues:[cue('tap',0,100,{offsetFrames:1250})]},
  ]}};
  const r=renderFoley(spec,read({'tap.wav':a}));
  assert.equal(r.report.state,'rendered');
  assert.equal(r.report.measured[0].peakDb,-10.309);
  assert.equal(r.report.summary.trim.held,6);
  assert.ok(r.report.summary.peakDb[0]<-16);
  assert.equal(r.report.summary.peakDb[1],null);
});

test('screen-edge uncertainty does not downmix as if a wall were proved',()=>{
  const known={id:'screen',a:[-1,1],b:[1,1],z:[0,2],lossDb:24};
  const uncertain={...known,a:[0,1]};
  const s={...defaultSpec,scene:{...defaultSpec.scene,sources:[
    {id:'centre',path:point([0,2,1]),cues:[cue('tap',0,100)]},
  ]}};
  const a=renderFoley({...s,scene:{...s.scene,screens:[known]}},read({'tap.wav':source(2500,()=>16000)}));
  const b=renderFoley({...s,scene:{...s.scene,screens:[uncertain]}},read({'tap.wav':source(2500,()=>16000)}));
  assert.equal(a.report.state,'rendered');assert.equal(b.report.state,'rendered');
  assert.deepEqual(stereo(a.wav,0),[357,357]);
  assert.deepEqual(stereo(b.wav,0),[5657,5657]);
  assert.equal(a.report.summary.uncertainScreenSourceSamples,0);
  assert.equal(b.report.summary.uncertainScreenSourceSamples,2400);
});

test('measured samples block a peak or quiet violation hidden between modeled grid checks',()=>{
  const crossing=[{atMs:0,pos:[-5,.5,1]},{atMs:1000,pos:[15,.5,1]}];
  const base={...defaultSpec,scene:{...defaultSpec.scene,durationMs:1000,stepMs:500,peakCeilingDb:-8,
    sources:[{id:'passing',path:crossing,cues:[cue('tap',0,1000)]}]}};
  const bytes=read({'tap.wav':source(rate,()=>26000)});
  const loud=renderFoley(base,bytes);
  assert.equal(loud.report.state,'blocked');
  assert.equal(loud.report.stage,'rendered_samples');
  assert.equal(loud.report.failure.why,'peak_ceiling');
  assert.ok(loud.report.failure.atMs>100&&loud.report.failure.atMs<350);
  assert.equal(loud.wav,undefined);
  const hush=renderFoley({...base,scene:{...base.scene,peakCeilingDb:-.5,quiet:[{fromMs:0,toMs:450,maxPeakDb:-8}]}},bytes);
  assert.equal(hush.report.state,'blocked');assert.equal(hush.report.failure.why,'quiet_peak');
  assert.equal(hush.wav,undefined);
});

test('bad WAV format, silent/cutoff slices and escaping asset declarations produce no audio',()=>{
  assert.throws(()=>parseMonoPCM16(source(100,undefined,48000),rate),/mono PCM16/);
  assert.throws(()=>parseMonoPCM16(source(100,undefined,rate,2),rate),/mono PCM16/);
  assert.throws(()=>parseMonoPCM16(source(100).subarray(0,-2),rate),/RIFF/);
  assert.throws(()=>renderFoley(defaultSpec,read({'tap.wav':source(2300)})),/shorter/);
  assert.throws(()=>renderFoley(defaultSpec,read({'tap.wav':source(3000,()=>0)})),/silent/);
  assert.throws(()=>renderFoley({...defaultSpec,assets:{tap:{file:'../outside.wav'}}},()=>{throw Error('must not load');}),/simple filename/);
});

test('CLI makes a real exclusive local WAV and refuses to replace it',()=>{
  const dir=mkdtempSync(join(tmpdir(),'foley-render-')), config=join(dir,'spec.json'), wav=join(dir,'draft.wav');
  const cli=fileURLToPath(new URL('../post/render-foley.mjs',import.meta.url));
  try {
    writeFileSync(config,JSON.stringify(defaultSpec));
    writeFileSync(join(dir,'tap.wav'),source(3000));
    const args=[cli,'--spec',config,'--out',wav];
    const p=spawnSync(process.execPath,args,{encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);assert.ok(existsSync(wav));
    const first=readFileSync(wav);
    assert.deepEqual(stereo(first,961),[12000,0]);
    assert.equal(JSON.parse(p.stdout).state,'rendered');
    const over=spawnSync(process.execPath,args,{encoding:'utf8'});
    assert.equal(over.status,1);
    assert.match(over.stderr,/EEXIST/);
    sameData(readFileSync(wav),first);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('original Foley model exposes raw gains, not input-source peak amplitudes',()=>{
  const f=makeFoley({GtaError:Error}).globals.foley;
  const p=f.plan({durationMs:100,listener:point([0,0,1]),
    sources:[{id:'hit',path:point([1,0,1]),cues:[{fromMs:0,toMs:100,bodyDb:-40,peakDb:-26}]}]});
  assert.equal(p.state,'planned');
  assert.deepEqual(f.gains(p,20).sources,[{id:'hit',left:0,right:1,screenUncertain:false}]);
  assert.throws(()=>f.gains({...p},20),/original successful/);
});

test('real disconnected MCP discovers trusted Foley gains with zero game or playback requests',{timeout:300000},async()=>{
  const n='foley-coeff-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try{
    assert.match((await client.call('help',{goal:'foley.gains'})).content[0].text,/raw mono/);
    const r=await client.call('run',{code:`
      const p=foley.plan({durationMs:100,listener:[{atMs:0,pos:[0,0,1]}],
        sources:[{id:"hit",path:[{atMs:0,pos:[0,2,1]}],cues:[{fromMs:0,toMs:100,bodyDb:-40,peakDb:-26}]}]});
      const f=foley.gains(p,20),s=f.sources[0];
      return [p.state,s.left===s.right,s.left>.35&&s.left<.36,f.audioVerified];`});
    const message=r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned",true,true,null\]/);
  }finally {client.close();}
});
