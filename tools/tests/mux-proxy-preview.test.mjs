import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { install as makeAnimatic } from '../../mcp/lang/modules/animatic.mjs';
import { renderFoley } from '../post/render-foley.mjs';
import { decodeProxyAPNG,decodeStereoPCM16,muxProxyPreview } from '../post/mux-proxy-preview.mjs';

const cfg={GtaError:Error};
const globals=makeEdit(cfg).globals;
const scene={fps:24,sources:{wide:{fps:24,frames:25},detail:{fps:24,frames:25}},
  segments:[{id:'hold',source:'wide',outputFrames:13,holdFrame:6},
    {id:'detail',source:'detail',outputFrames:11,pins:[{at:0,frame:0},{at:11,frame:11}]}]};
const view={pos:[0,-6,1],target:[0,0,1],fov:48};
const box=colour=>({pos:[0,0,1],min:[-.4,-.4,-.4],max:[.4,.4,.4],colour});
const sources={wide:{boxes:{parcel:box('#ff8c28')},view},detail:{boxes:{parcel:box('#2450ff')},view}};
function proxy(opts={}) {
  const s={images:[]};
  const p=globals.editTime.plan(scene);
  const a=makeAnimatic({...cfg,globals,s}).globals.animatic.render(p,sources,{fps:8,width:96,height:64,...opts});
  assert.equal(a.state,'proxy_rendered');
  return s.images.map(x=>Buffer.from(x.data,'base64'));
}
function mono(rate,frames) {
  const b=Buffer.alloc(44+2*frames);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(2*frames,40);
  for(let i=0;i<frames;i++) b.writeInt16LE(Math.round(10000*Math.sin(i*Math.PI/44)),44+2*i);
  return b;
}
function audio(rate=24000,dur=1000) {
  const spec={format:'auteur.foley-asset-mix/1',sampleRate:rate,assets:{tap:{file:'tap.wav'}},
    scene:{durationMs:dur,listener:[{atMs:0,pos:[0,0,1]}],sources:[{id:'visitor',
      path:[{atMs:0,pos:[-1,1,1]}],cues:[{sound:'tap',fromMs:40,toMs:300,attackMs:15,releaseMs:30}]}]}};
  const result=renderFoley(spec,()=>mono(rate,Math.ceil(rate/3)));
  assert.equal(result.report.state,'rendered');
  return result.wav;
}

function readAtoms(bytes,start=0,end=bytes.length) {
  const out=[];
  let i=start;
  for (;i<end;) {
    assert.ok(i+8<=end);
    const n=bytes.readUInt32BE(i),k=bytes.toString('ascii',i+4,i+8),e=i+n;
    assert.ok(n>=8&&e<=end);
    out.push({type:k,start:i+8,end:e,data:bytes.subarray(i+8,e)});
    i=e;
  }
  assert.equal(i,end);
  return out;
}
function child(bytes,at,type) {
  const a=readAtoms(bytes,at.start,at.end).find(x=>x.type===type);
  assert.ok(a,type);
  return a;
}
function track(bytes,type) {
  const root=readAtoms(bytes),movie=root.find(x=>x.type==='moov');
  const tracks=readAtoms(bytes,movie.start,movie.end).filter(x=>x.type==='trak');
  const mdia=tracks.map(x=>child(bytes,x,'mdia')).find(m=>child(bytes,m,'hdlr').data.toString('ascii',8,12)===type);
  const table=child(bytes,child(bytes,mdia,'minf'),'stbl'),timing=child(bytes,table,'stts').data;
  const sizes=child(bytes,table,'stsz').data,offsets=child(bytes,table,'stco').data,chunk=child(bytes,table,'stsc').data;
  const times=[];
  for(let i=0;i<timing.readUInt32BE(4);i++) for(let j=0;j<timing.readUInt32BE(8+8*i);j++)
    times.push(timing.readUInt32BE(12+8*i));
  const size=sizes.readUInt32BE(4),count=sizes.readUInt32BE(8);
  const entries=Array.from({length:chunk.readUInt32BE(4)},(_,i)=>({first:chunk.readUInt32BE(8+12*i),n:chunk.readUInt32BE(12+12*i)}));
  const raw=Array.from({length:offsets.readUInt32BE(4)},(_,i)=>{
    const from=offsets.readUInt32BE(8+4*i),amount=entries.findLast(e=>e.first<=i+1).n;
    const mdat=root.find(x=>x.type==='mdat');
    assert.ok(from>=mdat.start&&from+size*amount<=mdat.end);
    return bytes.subarray(from,from+size*amount);
  });
  assert.equal(raw.reduce((s,x)=>s+x.length,0),size*count);
  return {times,raw,scale:child(bytes,mdia,'mdhd').data.readUInt32BE(12)};
}

test('transform the actual proxy and mixed audio with exact off-grid times, freeze pixels and unchanged PCM',()=>{
  const [video]=proxy(),wav=audio(),r=muxProxyPreview(video,wav);
  const V=track(r.mov,'vide'),A=track(r.mov,'soun');
  assert.equal(r.report.state,'muxed');
  assert.equal(V.scale,50000);assert.equal(A.scale,24000);
  assert.equal(V.times.reduce((s,v)=>s+v,0),50000);
  const orig=decodeProxyAPNG(video);
  assert.deepEqual(V.times,orig.frames.map(f=>f.ticks));
  assert.equal(V.times.slice(0,5).reduce((s,v)=>s+v,0),27083);
  for(const [i,p] of V.raw.entries()) assert.ok(p.equals(orig.frames[i].rgb));
  assert.ok(V.raw[0].equals(V.raw[1])); // held picture was not re-rendered or morphed
  assert.ok(!V.raw[4].equals(V.raw[5])); // full replacement at the authored cut
  assert.ok(Buffer.concat(A.raw).equals(decodeStereoPCM16(wav).pcm));
  assert.equal(A.times.length,24000);
  assert.equal(r.report.audio.endDifferenceSamples,0);
  assert.equal(r.report.gameVerified,null);assert.equal(r.report.viewerVerified,null);
  assert.match(r.report.sha256,/^[a-f0-9]{64}$/);
});

test('reject mismatch by default, crop only by explicit sample index and report sub-sample clock rounding',()=>{
  const [v]=proxy({toFrame:13}),a=audio();
  assert.throws(()=>muxProxyPreview(v,a),/duration differs/);
  const r=muxProxyPreview(v,a,{audioStartFrame:500});
  assert.equal(r.report.video.ticks,27083);
  assert.equal(r.report.audio.startFrame,500);
  assert.equal(r.report.audio.frames,13000);
  assert.equal(r.report.audio.endDifferenceSamples,.16);
  assert.equal(r.report.audio.after,10500);
  const actual=Buffer.concat(track(r.mov,'soun').raw);
  const expected=decodeStereoPCM16(a).pcm.subarray(2000,54000);
  assert.ok(actual.equals(expected));
  assert.throws(()=>muxProxyPreview(v,a,{audioStartFrame:22999}),/not enough PCM/);
  assert.throws(()=>muxProxyPreview(v,a,{audioStartFrame:.5}),/whole source sample/);
  assert.throws(()=>muxProxyPreview(v,a,{allowSilence:true}),/unknown mux options/);
});

test('refuse still images, malformed payloads, mono audio and insufficient duration rather than approximating',()=>{
  const [animation]=proxy(),[,strip]=proxy({toFrame:1}),a=audio();
  assert.throws(()=>muxProxyPreview(strip,a),/out of order|animated proxy/);
  const corrupt=Buffer.from(animation);corrupt[52]^=1;
  assert.throws(()=>muxProxyPreview(corrupt,a),/CRC/);
  assert.throws(()=>muxProxyPreview(animation,mono(24000,24000)),/stereo signed/);
  assert.throws(()=>muxProxyPreview(animation,a.subarray(0,-1)),/exact RIFF/);
  assert.throws(()=>muxProxyPreview(animation,audio(24000,600)),/not enough PCM/);
});

test('CLI writes one offline compound preview exclusively; ffprobe can verify both tracks without playback',()=>{
  const dir=mkdtempSync(join(tmpdir(),'proxy-mov-'));
  const cli=fileURLToPath(new URL('../post/mux-proxy-preview.mjs',import.meta.url));
  const vp=join(dir,'a.png'),ap=join(dir,'f.wav'),dest=join(dir,'out.mov'),absent=join(dir,'fail.mov');
  try {
    writeFileSync(vp,proxy()[0]);writeFileSync(ap,audio());
    const args=[cli,'--video',vp,'--audio',ap,'--out',dest];
    const p=spawnSync(process.execPath,args,{encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);assert.ok(existsSync(dest));
    const stat=JSON.parse(p.stdout);
    assert.equal(stat.video.frames,9);
    const bytes=readFileSync(dest);
    const over=spawnSync(process.execPath,args,{encoding:'utf8'});
    assert.equal(over.status,1);assert.match(over.stderr,/EEXIST/);
    assert.ok(readFileSync(dest).equals(bytes));
    writeFileSync(ap,audio(24000,600));
    const bad=spawnSync(process.execPath,[...args.slice(0,-1),absent],{encoding:'utf8'});
    assert.equal(bad.status,1);assert.equal(existsSync(absent),false);
    const ff=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,time_base,nb_frames,duration',
      '-of','json',dest],{encoding:'utf8'});
    if(ff.error?.code!=='ENOENT') {
      assert.equal(ff.status,0,ff.stderr);
      const {streams}=JSON.parse(ff.stdout);
      assert.deepEqual(streams.map(s=>[s.codec_name,s.time_base,s.nb_frames,s.duration]),
        [['rawvideo','1/50000','9','1.000000'],['pcm_s16le','1/24000','24000','1.000000']]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
