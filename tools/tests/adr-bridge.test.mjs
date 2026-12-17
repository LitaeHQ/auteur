import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/adr_bridge.mjs';
import { encodeStereoPCM16 } from '../render-foley.mjs';
import { sha } from '../read-review-bag.mjs';

const cli=fileURLToPath(new URL('../adr-bridge.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const hz=48000,frames=72,total=frames*2000;
function command(binary,args,opts={}){
  const r=spawnSync(binary,args,{timeout:40000,maxBuffer:5<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function optional(c,a=['-version']){return spawnSync(c,a,{timeout:6000}).status===0;}
function mono(samples,pitch,markers){
  const b=Buffer.alloc(44+2*samples);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(hz,24);b.writeUInt32LE(hz*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(2*samples,40);
  for(let i=0;i<samples;i++){
    let amp=5300*Math.sin(2*Math.PI*pitch*i/hz);
    for(const [at,key] of markers){
      const offset=i-at;
      if(Math.abs(offset)<=210){
        const t=offset/hz,env=.5+.5*Math.cos(Math.PI*offset/210);
        // Distinct per-event chirp over a steady oscillator: avoids
        // pretending a neighboring periodic cycle is the same consonant.
        amp+=Math.sin(2*Math.PI*((2300+key*700)*t+350000*t*t))*env*10500;
      }
    }
    b.writeInt16LE(Math.round(amp),44+2*i);
  }
  return b;
}
function bed(force=false){
  const pc=Buffer.alloc(total*4);
  for(let i=0;i<total;i++){
    const t=i/hz;
    pc.writeInt16LE(force?32760:Math.round(1000*Math.sin(2*Math.PI*157*t)),4*i);
    pc.writeInt16LE(force?32760:Math.round(800*Math.cos(2*Math.PI*193*t)),4*i+2);
  }
  return encodeStereoPCM16(pc,hz);
}
function input(dir,otio=false){
  const bytes={a:mono(60000,440,[[12000,0],[42000,1]]),
    b:mono(24000,277,[[10000,2]]),bed:bed()};
  for(const [id,b] of Object.entries(bytes))writeFileSync(join(dir,id+'.wav'),b);
  const a=id=>({file:id+'.wav',sha256:sha(bytes[id])});
  return {format:'auteur.adr-bridge/1',title:'Replace the lines',requireOtio:otio,clock:{rate:'24/1',frames},
    bed:a('bed'),phrases:[
      {id:'hello',voice:a('a'),anchors:[{source:4000,at:12000},{source:28000,at:36000},{source:56000,at:70000}],
        witnesses:[{id:'early',source:12000,at:20000,maxErrorMs:4},
          {id:'stretched',source:42000,at:53000,maxErrorMs:16}],gainDb:-4,pan:-.15},
      {id:'reply',voice:a('b'),anchors:[{source:4000,at:90000},{source:24000,at:106000}],
        witnesses:[{id:'return',source:10000,at:94800,maxErrorMs:16}],gainDb:-6,pan:.2}
    ]};
}
function run(dir,spec,out){
  const path=join(dir,'dub.json');writeFileSync(path,json(spec));
  return spawnSync(process.execPath,[cli,'--spec',path,'--out',join(dir,out)],{encoding:'utf8',timeout:85000,maxBuffer:4<<20});
}
function raw(file){
  return command('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',file,'-map','0:a:0','-c:a','pcm_s16le','-f','s16le','pipe:1']);
}
function toneEstimate(samples,at,end,lo=320,hi=480){
  let best={f:null,p:-1};
  for(let f=lo;f<=hi;f++){
    let re=0,im=0;
    for(let i=at;i<end;i++){
      const n=i-at,t=2*Math.PI*f*n/hz,v=samples.readInt16LE(i*4)*(.5-.5*Math.cos(2*Math.PI*n/(end-at-1)));
      re+=v*Math.cos(t);im+=v*Math.sin(t);
    }
    const p=re*re+im*im;
    if(p>best.p)best={f,p};
  }
  return best.f;
}

test('actual ADR alternate retains original pitch through a changed span, lands held-out cues and preserves separate M&E',
  {timeout:100000},t=>{
  if(!optional('ffmpeg'))return t.skip('FFmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-adr-bridge-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const otio=optional(python(),['-c','import opentimelineio']);
  const spec=input(dir,otio),r=run(dir,spec,'dub');
  assert.equal(r.status,0,r.stdout+r.stderr);
  const p=JSON.parse(r.stdout),out=join(dir,'dub');
  assert.equal(p.state,'verified-alternate-dialogue');assert.equal(p.gameVerified,null);assert.equal(p.lipSyncVerified,null);
  assert.deepEqual([p.checks.heldOutVerified,p.checks.samplesExactBedOutsidePhrases],[3,total-(70000-12000)-(106000-90000)]);
  const w=p.phrases[0].heldOut,unchanged=w.find(x=>x.id==='early'),stretched=w.find(x=>x.id==='stretched');
  assert.equal(unchanged.foundSample,20000);
  assert.ok(Math.abs(stretched.foundSample-53000)<=16*48,JSON.stringify(stretched));
  assert.ok(stretched.similarity>.74&&stretched.ambiguityGap>.08,JSON.stringify(stretched));
  for(const a of p.artifactRefs)assert.equal(sha(readFileSync(join(out,a.path))),a.sha256);
  const line=raw(join(out,'dialogue.wav')),mixed=raw(join(out,'alternate.wav')),effects=raw(join(out,'m-and-e.wav'));
  assert.equal(line.length,total*4);assert.equal(sha(line),p.decodedDialoguePCMSha256);
  assert.equal(sha(mixed),p.decodedAlternatePCMSha256);
  for(let i=0;i<total;i++)for(let ch=0;ch<2;ch++){
    const at=i*4+ch*2,s=line.readInt16LE(at),e=effects.readInt16LE(at);
    assert.equal(mixed.readInt16LE(at)-s,e);
    if(i<12000||i>=70000&&i<90000||i>=106000)assert.equal(s,0);
  }
  const pitch=toneEstimate(line,57000,63000);
  assert.ok(pitch>=438&&pitch<=442,'WSOLA should retain 440Hz, not varispeed ~362Hz: '+pitch);
  const accelerated=toneEstimate(line,100000,104000,250,365);
  assert.ok(accelerated>=275&&accelerated<=279,'shortened phrase should retain 277Hz, not varispeed ~346Hz: '+accelerated);
  const tdoc=JSON.parse(readFileSync(join(out,'dialogue.otio')));
  const [a,b]=tdoc.tracks.children;
  assert.equal(a.children[0].media_references.DEFAULT_MEDIA.target_url,'m-and-e.wav');
  assert.deepEqual(b.children.map(x=>[x.name,x.source_range.duration.value]),
    [['Silence',12000],['hello',58000],['Silence',20000],['reply',16000],['Silence',38000]]);
  if(otio)assert.deepEqual(p.checks.openTimelineIO.links.map(x=>x.slice(1)),[[0,total],[12000,58000],[90000,16000]]);
  else t.diagnostic('Official OTIO unavailable; exact paths, clocks and actual audio still verified independently');
  const conflict=run(dir,spec,'dub');assert.equal(conflict.status,1);assert.match(conflict.stderr,/new local ADR directory/);
});
test('wrong holdout, periodic ambiguity, stale hashes or clipping withhold the alternate audio and native timeline',
  {timeout:100000},t=>{
  if(!optional('ffmpeg'))return t.skip('FFmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-adr-bridge-refuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=input(dir);
  const blocked=(s,reason,code=2)=>{
    const x=run(dir,s,'refused');assert.equal(x.status,code,x.stdout+x.stderr);assert.ok(!existsSync(join(dir,'refused')));
    if(code===2)assert.match(JSON.stringify(JSON.parse(x.stdout)),reason);
    else assert.match(x.stderr,reason);
  };
  const incorrect=structuredClone(spec);incorrect.phrases[0].witnesses[1].at+=1500;
  blocked(incorrect,/held-out-cue-outside|held-out-waveform-not-found|ambiguous-repeated/);
  const repeated=structuredClone(spec);repeated.phrases[0].witnesses[0].source=18000;repeated.phrases[0].witnesses[0].at=26000;
  blocked(repeated,/ambiguous-repeated-acoustic-cue/);
  const stale=structuredClone(spec);stale.phrases[0].voice.sha256='f'.repeat(64);
  blocked(stale,/known digest mismatch/,1);
  const hot=bed(true);writeFileSync(join(dir,'bed.wav'),hot);
  const overload=structuredClone(spec);overload.bed.sha256=sha(hot);
  blocked(overload,/alternate-mix-would-clip/);
});
test('real disconnected MCP scopes replacement dialogue, beat witnesses and exact output clock only',{timeout:30000},async t=>{
  const id='auteur-adr-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'adrBridge.plan'});assert.match(h.content[0].text,/pitch-preserving dialogue replacement/);
  const r=await client.call('run',{code:'const p=adrBridge.plan({format:"auteur.adr-bridge/1",title:"Night arrival dub",'+
    'clock:{rate:"24/1",frames:72},bed:{file:"music-effects.wav",sha256:"a".repeat(64)},phrases:[{id:"greeting",'+
    'voice:{file:"greeting.wav",sha256:"b".repeat(64)},anchors:[{source:4800,at:24000},{source:28800,at:52800}],'+
    'witnesses:[{id:"hard-consonant",source:14400,at:35520,maxErrorMs:10}],gainDb:-4}]});'+
    'return [p.state,p.clock.samples,p.phrases[0].heldOutWitnesses,p.filesRead,p.gameVerified];'});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",144000,1,false,null\]/);
});
