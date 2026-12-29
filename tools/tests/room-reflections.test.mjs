import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/room_sound.mjs';
import { renderRoomReflections } from '../post/render-room-reflections.mjs';

const {roomSound:model}=install({GtaError:Error}).globals;
const scene={listener:{pos:[0,0,1.2],forward:[0,1,0]},emitter:[0,4,1.2],dryDb:0,wetDb:0,
  walls:[{id:'right-wall',center:[3,2,1.2],u:[0,1,0],v:[0,0,1],size:[8,3],lossDb:0}]};
const rate=24000;
const core={format:'auteur.room-reflections/1',scene,sampleRate:rate,impulse:.5,peakCeilingDb:0};
const screen={id:'flat',min:[-.15,1.8,.8],max:[.15,2.2,1.5]};
const reflectionBlock={id:'stool',min:[1.3,.85,.8],max:[1.67,1.15,1.5]};
const pair=(wav,i)=>[wav.readInt16LE(44+4*i),wav.readInt16LE(46+4*i)];
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
function mono(values) {
  const b=Buffer.alloc(44+values.length*2);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(b.length-44,40);
  values.forEach((v,i)=>b.writeInt16LE(v,44+2*i));
  return b;
}

test('specular geometry uses the full broken path, direction of arrival and explicit origin',()=>{
  const p=model.plan(scene),[a,b]=p.paths;
  assert.equal(p.state,'planned');
  assert.equal(p.geometryVerified,null);
  assert.equal(a.id,'direct');
  assert.equal(a.lengthM,4);
  assert.equal(a.delayMs,0);
  assert.equal(a.pan,0);
  assert.equal(b.id,'right-wall');
  assert.deepEqual(b.point,[3,2,1.2]);
  close(b.lengthM,Math.sqrt(52));
  close(b.delayMs,(Math.sqrt(52)-4)*1e3/343);
  close(b.pan,3/Math.sqrt(13));
  close(Math.hypot(...b.gains),1/Math.sqrt(52));
  assert.ok(b.gains[1]>b.gains[0]);
  const e=model.plan({...scene,origin:'emission'});
  close(e.paths[0].delayMs,4e3/343);
  const turned=model.plan({...scene,listener:{pos:[0,0,1.2],forward:[0,-1,0]}});
  close(turned.paths[1].pan,-b.pan);
  close(turned.paths[1].gains[0],b.gains[1]);
});
test('screens direct and reflection legs independently, and respects finite wall edges',()=>{
  const screened=model.plan({...scene,occluders:[screen]});
  assert.deepEqual(screened.paths.map(x=>x.id),['right-wall']);
  assert.deepEqual(screened.excluded[0],{id:'direct',reason:'occluded',legs:[['flat']]});
  const leg=model.plan({...scene,occluders:[reflectionBlock]});
  assert.deepEqual(leg.paths.map(x=>x.id),['direct']);
  assert.deepEqual(leg.excluded[0].legs,[[],['stool']]);
  const outside=model.plan({...scene,walls:[{...scene.walls[0],center:[3,5,1.2],size:[2,3]}]});
  assert.equal(outside.excluded[0].reason,'outside_finite_wall');
  assert.throws(()=>model.plan({...scene,listener:{pos:[3,2,1.2],forward:[0,1,0]}}),/lies on an opaque wall/);
  const edge=model.plan({...scene,walls:[{...scene.walls[0],center:[3,2.99,1.2],size:[2,3]}]});
  assert.equal(edge.excluded[0].reason,'ambiguous_near_wall_edge');
  const opaque=model.plan({...scene,walls:[...scene.walls,{id:'divider',center:[1.5,1,1.2],
    u:[0,1,0],v:[0,0,1],size:[1,2],lossDb:0}]});
  assert.ok(opaque.excluded.some(x=>x.id==='right-wall'&&x.legs[1].includes('divider')));
});
test('duplicate reflectors do not turn one echo into twice the amplitude',()=>{
  const p=model.plan({...scene,walls:[...scene.walls,{...scene.walls[0],id:'copy'}]});
  assert.deepEqual(p.paths.map(x=>x.id),['direct']);
  assert.deepEqual(p.excluded.map(x=>[x.id,x.reason]),[
    ['copy','coincident_reflection_witness'],['right-wall','coincident_reflection_witness'],
  ]);
  assert.equal(model.plan({...scene,maxDelayMs:1}).excluded[0].reason,'after_delay_budget');
});
test('authentic room receipts keep exact delay and gain after displayed geometry is modified',()=>{
  const p=model.plan(scene),real=model.taps(p,rate);
  assert.throws(()=>model.taps({...p},rate),/original successful/);
  const r=real.taps[1];
  close(r.wholeFrame+r.fraction,(Math.sqrt(52)-4)*rate/343);
  p.paths[1].delayMs=999;p.paths[1].gains=[0,0];
  real.taps[1].gains[0]=0;
  assert.ok(model.taps(p,rate).taps[1].gains[0]>0);
  assert.throws(()=>model.plan({...scene,walls:[{...scene.walls[0],u:[0,0,1]}]}),/orthogonal/);
  assert.throws(()=>model.plan({...scene,listener:{...scene.listener,forward:[0,0,1]}}),/nonparallel/);
  assert.throws(()=>model.plan({...scene,occluders:[screen,{...screen}]}),/unique/);
});
test('actual WAV delivers the fractional early reflection only at its authorized samples',()=>{
  const room={...scene,occluders:[screen]};
  const {wav,report}=renderRoomReflections({...core,scene:room});
  assert.equal(report.state,'rendered');
  assert.equal(report.audibilityVerified,null);
  assert.equal(report.gameVerified,null);
  const t=report.taps[0],path=report.paths[0],k=t.wholeFrame;
  assert.equal(report.frames,k+2);
  assert.ok(wav.subarray(44,44+k*4).every(x=>x===0));
  assert.deepEqual(pair(wav,k),path.gains.map(x=>Math.round(x*.5*32768*(1-t.fraction))));
  assert.deepEqual(pair(wav,k+1),path.gains.map(x=>Math.round(x*.5*32768*t.fraction)));
});
test('one-pole damping colors only the specified reflection and has a finite auditable tail',()=>{
  const room={...scene,occluders:[screen],walls:[{...scene.walls[0],lowPassHz:2200}]};
  const {wav,report}=renderRoomReflections({...core,scene:room});
  const t=report.taps[0],a=Math.exp(-2*Math.PI*2200/24000),k=t.wholeFrame;
  assert.equal(t.tail,Math.ceil(Math.log(1e-5)/Math.log(a)));
  assert.equal(report.frames,k+t.tail+2);
  const first=report.paths[0].gains.map(g=>g*.5*(1-a)*32768);
  assert.deepEqual(pair(wav,k),first.map(v=>Math.round(v*(1-t.fraction))));
  assert.deepEqual(pair(wav,k+1),first.map(v=>Math.round(v*(t.fraction+a*(1-t.fraction)))));
  assert.deepEqual(pair(wav,report.frames-1),[0,0]);
});
test('does not insert a dry signal, silently clip or hide the missing source',()=>{
  const miss=renderRoomReflections({...core,scene:{...scene,occluders:[screen,reflectionBlock]}});
  assert.equal(miss.wav,null);
  assert.equal(miss.report.reason,'no admissible acoustic path');
  const loud=renderRoomReflections({...core,impulse:1,scene:{...scene,referenceM:10},peakCeilingDb:-20});
  assert.equal(loud.wav,null);
  assert.equal(loud.report.failure.sample,0);
  const safe=renderRoomReflections({...core,impulse:1,scene:{...scene,referenceM:10},inputGainDb:-24,peakCeilingDb:-20});
  assert.equal(safe.report.state,'rendered');
  assert.throws(()=>renderRoomReflections({...core,sourceFile:'move.wav'},()=>mono([1])),/either/);
  const {impulse,...base}=core;
  assert.throws(()=>renderRoomReflections({...base,sourceFile:'../outside.wav'},()=>mono([1])),/simple local/);
});

test('CLI makes an exclusive stereo WAV from an actual mono sound without touching input',t=>{
  const root=mkdtempSync(join(tmpdir(),'auteur-room-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../post/render-room-reflections.mjs',import.meta.url));
  const spec=join(root,'room.json'),dest=join(root,'rehearsal.wav'),src=join(root,'bell.wav');
  const first=mono([0,13000,-4000,8000]),{impulse,...base}=core;
  writeFileSync(src,first);
  writeFileSync(spec,JSON.stringify({...base,peakCeilingDb:-60,sourceFile:'bell.wav'}));
  const go=()=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',dest],{encoding:'utf8'});
  assert.equal(go().status,2);assert.equal(existsSync(dest),false);
  writeFileSync(spec,JSON.stringify({...base,sourceFile:'bell.wav'}));
  const run=go(); assert.equal(run.status,0,run.stderr);
  const result=JSON.parse(run.stdout),mix=readFileSync(dest);
  assert.equal(result.inputFrames,4);
  assert.equal(result.source,'supplied-mono-pcm');
  assert.equal(mix.readUInt16LE(22),2);
  assert.equal(mix.readUInt32LE(24),rate);
  assert.deepEqual(pair(mix,1),[2298,2298]);
  assert.deepEqual(readFileSync(src),first);
  const over=go();assert.equal(over.status,1);assert.match(over.stderr,/EEXIST/);
  assert.deepEqual(readFileSync(dest),mix);
  const verify=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,channels,sample_rate',
    '-of','json',dest],{encoding:'utf8'});
  if(verify.error?.code==='ENOENT') return t.diagnostic('ffprobe not installed; raw PCM still checked');
  assert.equal(verify.status,0,verify.stderr);
  assert.deepEqual(JSON.parse(verify.stdout).streams,[{codec_name:'pcm_s16le',channels:2,sample_rate:String(rate)}]);
});

test('public disconnected MCP examines a reflected path and samples its arrival without game requests',{timeout:300000},async t=>{
  const id='auteur-room-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'roomSound.plan'})).content[0].text,/first-order early reflections/);
  const res=await client.call('run',{code: `
    const p=roomSound.plan(${JSON.stringify({...scene,occluders:[screen]})});
    const t=roomSound.taps(p,24000).taps[0];
    return [p.state,t.id,t.wholeFrame,t.gains[1]>t.gains[0],p.audibilityVerified];`});
  const msg=res.content.find(c=>c.type==='text').text;
  assert.equal(!!res.isError,false,msg);
  assert.equal(res._meta.requests,0);
  assert.match(msg,/=> \["planned","right-wall",224,true,null\]/);
});
