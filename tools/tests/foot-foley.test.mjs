import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as makeGait } from '../../mcp/lang/modules/gait_design.mjs';
import { install } from '../../mcp/lang/modules/foot_foley.mjs';
import { renderFoley } from '../post/render-foley.mjs';

const cfg={GtaError:Error};
const globals=makeGait(cfg).globals;
const foot=install({...cfg,globals}).globals.footFoley;
const ref={durationS:2,supports:{deck:{center:[0,0,0],half:[1,2]},tile:{center:[0,0,.05],half:[1,2]}},
  marks:{l0:{on:'deck',xy:[-.13,0]},r0:{on:'deck',xy:[.13,0]},
    l1:{on:'deck',xy:[-.13,.45]},r1:{on:'tile',xy:[.13,.64]}},
  start:{left:'l0',right:'r0'},
  steps:[{id:'one',landS:[.55,.8],choices:['l1']},{id:'two',landS:[1.15,1.4],choices:['r1']}]};
const create=(name,impactFrame=480,spanMs=230,offsetFrames=0,frames=14000)=>
  ({file:name+'.wav',frames,offsetFrames,impactFrame,spanMs});
const audio={sampleRate:24000,listener:[{atMs:0,pos:[0,-2,1.6]}],
  assets:{wood:create('wood'),stone:create('stone')},surfaces:{deck:['wood'],tile:['stone']}};
function impulse(rate,frames,impact,amp=18000) {
  const b=Buffer.alloc(44+frames*2);
  b.write('RIFF',0);b.writeUInt32LE(36+frames*2,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(frames*2,40);
  for(let i=0;i<frames;i++) b.writeInt16LE(i===impact?amp:100,44+2*i);
  return b;
}
const pcm=(wav,frame)=>Math.max(Math.abs(wav.readInt16LE(44+4*frame)),Math.abs(wav.readInt16LE(46+4*frame)));

test('read original chosen contact surface and preserve the landing anchor as a real PCM transient',()=>{
  const p=globals.gait.plan(ref);
  assert.equal(p.state,'planned',JSON.stringify(p.failure));
  const baseline=globals.gait.landings(p);
  assert.deepEqual(baseline.landings.map(x=>[x.side,x.on,x.atS]),[['left','deck',.6],['right','tile',1.2]]);
  p.steps.splice(0,2);p.durationS=126; // The public report never substitutes for the private authored score.
  const a=foot.plan(p,audio);
  assert.equal(a.state,'planned',JSON.stringify(a.failure));
  assert.equal(a.tracks,1);
  assert.deepEqual(a.events.map(x=>[x.sound,x.landingS,x.impactOutputFrame,x.alignmentErrorMs]),
    [['wood',.6,14400,0],['stone',1.2,28800,0]]);
  assert.equal(a.runtimeContact,null);
  assert.deepEqual(a.events.map(x=>x.fromMs),[580,1180]);
  assert.equal(a.renderSpec.scene.durationMs,2000);
  const clip=renderFoley(a.renderSpec,()=>impulse(24000,14000,480));
  assert.equal(clip.report.state,'rendered',JSON.stringify(clip.report.failure));
  for(const x of a.events) {
    const y=x.impactOutputFrame;
    assert.ok(pcm(clip.wav,y)>50*pcm(clip.wav,y-1));
    assert.ok(pcm(clip.wav,y)>50*pcm(clip.wav,y+1));
  }
  assert.throws(()=>foot.plan({...p},audio),/original successful gait/);
});

test('reject excessive clock error or a fade that covers the declared impact sample',()=>{
  const p=globals.gait.plan(ref);
  const spec={...audio,sampleRate:44100,assets:{wood:create('wood',503),stone:create('stone',503)}};
  const loose=foot.plan(p,spec);
  assert.equal(loose.state,'planned',JSON.stringify(loose.failure));
  assert.ok(Math.abs(loose.events[0].alignmentErrorMs)>.4&&Math.abs(loose.events[0].alignmentErrorMs)<.55);
  const strict=foot.plan(p,{...spec,impactTolMs:.05});
  assert.equal(strict.state,'blocked');
  assert.equal(strict.failure.reason,'no-complete-slice-aligns-with-landing');
  const muted=foot.plan(p,{...audio,surfaces:{deck:[{sound:'wood',attackMs:30}],tile:['stone']}});
  assert.equal(muted.state,'blocked');
  assert.equal(muted.failure.step,'one');
});

test('overlapping tails occupy separate spatial lanes, even when a later landing has earlier pre-roll',()=>{
  const p=globals.gait.plan(ref);
  const withPreroll={...audio,assets:{wood:create('wood'),stone:create('stone',19200,900,0,24000)}};
  const a=foot.plan(p,withPreroll);
  assert.equal(a.state,'planned',JSON.stringify(a.failure));
  assert.equal(a.tracks,2);
  assert.ok(a.events[1].fromMs<a.events[0].fromMs);
  assert.notEqual(a.events[0].emitter,a.events[1].emitter);
  assert.deepEqual(a.events.map(x=>x.toMs-x.fromMs),[230,900]);
  const limited=foot.plan(p,{...withPreroll,maxTracks:1});
  assert.equal(limited.state,'blocked');
  assert.equal(limited.failure.reason,'no-recording-and-track-assignment');
  assert.equal(limited.renderSpec,undefined);
});

test('contiguous clips cannot teleport one active emitter between different contact points',()=>{
  const p=globals.gait.plan(ref);
  const s={...audio,assets:{wood:create('wood',480,600,0,16000),stone:create('stone')}};
  const a=foot.plan(p,s);
  assert.equal(a.state,'planned');
  assert.equal(a.events[0].toMs,a.events[1].fromMs);
  assert.equal(a.tracks,2);
});

test('choice search avoids repeated impulses, handles side restrictions and respects the finite budget',()=>{
  const p=globals.gait.plan(ref);
  const s={...audio,surfaces:{deck:['wood',{sound:'stone',side:'right'}],
    tile:['wood',{sound:'stone',side:'right',cost:2}]}};
  const a=foot.plan(p,s);
  assert.equal(a.state,'planned');assert.equal(a.cost,2);
  assert.deepEqual(a.events.map(e=>e.sound),['wood','stone']);
  assert.ok(a.findings.repeat>=1&&a.findings.wrongSide>=1);
  const b=foot.plan(p,{...s,repeatGap:0});
  assert.deepEqual(b.events.map(e=>e.sound),['wood','wood']);
  const anticipatory=foot.plan(p,{...s,surfaces:{deck:['wood','stone'],tile:['wood']}});
  assert.equal(anticipatory.state,'planned');
  assert.deepEqual(anticipatory.events.map(e=>e.sound),['stone','wood']);
  const no=foot.plan(p,{...s,maxWork:1});
  assert.equal(no.state,'unresolved');assert.equal(no.renderSpec,undefined);
  assert.equal(foot.plan(p,{...s,surfaces:{deck:['wood']}}).failure.surface,'tile');
});

test('a changing listener remains on the output clock; never cut a tail just to fit the window',()=>{
  const p=globals.gait.plan(ref);
  const a=foot.plan(p,{...audio,listener:[{atMs:0,pos:[0,-2,1.6]},{atMs:2000,pos:[0,1,1.6],headingDeg:45}]});
  assert.equal(a.state,'planned');
  assert.equal(a.renderSpec.scene.listener.at(-1).atMs,2000);
  const tail=foot.plan(p,{...audio,assets:{...audio.assets,stone:create('stone',480,950,0,24000)}});
  assert.equal(tail.state,'blocked');
  assert.match(tail.failure.reason,/slice/);
  assert.throws(()=>foot.plan(p,{...audio,listener:[{atMs:0,pos:[0,-2,1.6]},{atMs:1750,pos:[0,1,1.6]}]}),/final key/);
  assert.throws(()=>foot.plan(p,{...audio,assets:{...audio.assets,wood:{...audio.assets.wood,file:'../wood.wav'}}}),/basename WAV/);
});

test('real disconnected MCP transfers genuine gait receipt to a ready renderer spec with no game or audio requests',{timeout:300000},async()=>{
  const n='foot-foley-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  try{
    assert.match((await client.call('help',{goal:'footFoley.plan'})).content[0].text,/impactTolMs/);
    const r=await client.call('run',{code:`
    const g=gait.plan(${JSON.stringify(ref)});
    const a=footFoley.plan(g,${JSON.stringify(audio)});
    return [g.state,a.state,a.events.map(x=>x.impactOutputFrame),
      a.renderSpec.format,a.renderSpec.scene.durationMs,a.runtimeContact,a.audioVerified];`});
    const message=r.content.find(c=>c.type==='text').text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["planned","planned",\[14400,28800\],"auteur.foley-asset-mix\/1",2000,null,null\]/);
  }finally{client.close();}
});
