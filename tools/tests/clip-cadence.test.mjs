import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/clip_cadence.mjs';
import { auditClipCadence } from '../post/audit-clip-cadence.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/audit-clip-cadence.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.clipCadence;
const format='auteur.clip-cadence/1',near=(a,b,n)=>assert.ok(Math.abs(a-b)<n,a+' != '+b);
const trace=(i,code,control=20)=>({pts:i*1001,luma:Array(16).fill(code),control:Array(16).fill(control)});
function fixture(changes=20) {
  return {format,timeBase:{num:1,den:60000},nominalFps:{num:60000,den:1001},
    frames:Array.from({length:60},(_,i)=>trace(i,[10,210,30,190][Math.floor(i/2)%4])),
    windows:[{id:'walk',fromMs:0,toMs:985,minChangesPerSecond:changes,maxHoldMs:60,requireControl:true}],
    thresholds:{timingToleranceUs:0,maxTimingMissPercent:0}};
}

test('exact NTSC timing and sampled content changes are independent, even when the presentation rate is almost twice the luma-step rate',()=>{
  const q=p.audit(fixture());
  assert.equal(q.state,'within-bounds');
  assert.equal(q.presentation.nominalMissIntervals,0);
  near(q.presentation.averageHz,60000/1001,1e-6);
  assert.equal(q.windows[0].visibleChanges,29);
  assert.equal(q.windows[0].sampledExactRepeats,30);
  near(q.windows[0].thresholdedChangeHz,60000*29/(1001*59),1e-6);
  near(q.windows[0].longestContentHoldMs,1001*2/60,1e-6);
  assert.equal(q.engineFpsVerified,null);assert.equal(q.speedVerified,null);
  const a=p.audit(fixture(45));
  assert.equal(a.state,'outside-bounds');
  assert.deepEqual(a.failures,[{reason:'too-few-thresholded-luma-steps',window:'walk'}]);
});

test('exposes stationary hold budget, corrupt PTS, unavailable edge and unstable negative control without filling missing evidence',()=>{
  const x=fixture();x.frames[20].control.fill(100);
  const ctl=p.audit(x);
  assert.equal(ctl.windows[0].controlWorstMeanDelta,80);
  assert.ok(ctl.failures.some(f=>f.reason==='negative-control-luma-unstable'));
  const a=fixture();a.frames.splice(23,14);
  const gap=p.audit(a);
  assert.ok(gap.presentation.maxGapMs>249&&gap.presentation.maxGapMs<251);
  assert.equal(gap.presentation.nominalMissIntervals,1);
  assert.ok(gap.failures.some(f=>f.reason==='presentation-gap-budget'));
  a.frames[12].pts=a.frames[11].pts;assert.equal(p.audit(a).failures[0].reason,'duplicate-or-reversed-presentation-timestamp');
  const g=fixture();g.windows[0].toMs=1300;
  assert.ok(p.audit(g).failures.some(f=>f.reason==='unobserved-window-edge'));
  const s=fixture();s.frames.forEach(f=>f.luma.fill(100));
  const steady=p.audit(s);
  assert.equal(steady.windows[0].thresholdedChangeHz,0);
  assert.ok(steady.failures.some(f=>f.reason==='thresholded-content-hold-budget'));
  const no=fixture();no.frames.forEach(f=>delete f.control);
  assert.ok(p.audit(no).failures.some(f=>f.reason==='missing-required-control'));
});

test('slow subthreshold motion accumulates against the stable reference, and window boundaries are independent across a cut',()=>{
  const x={format,timeBase:{num:1,den:1000},nominalFps:50,
    windows:[
      {id:'a',fromMs:0,toMs:180,minChangesPerSecond:10,maxHoldMs:80},
      {id:'b',fromMs:200,toMs:380,minChangesPerSecond:10,maxHoldMs:80},
    ],frames:Array.from({length:20},(_,i)=>({pts:i*20,luma:Array(16).fill(i<10?40+i*2:120+(i-10)*2)}))};
  const r=p.audit(x);
  assert.equal(r.state,'within-bounds');
  assert.deepEqual(r.windows.map(w=>w.visibleChanges),[3,3]);
  assert.deepEqual(r.windows.map(w=>w.maxAdjacentLumaDelta),[2,2]);
  const bad={...x,frames:x.frames.slice()};let called=0;
  Object.defineProperty(bad.frames[0],'pts',{enumerable:true,get(){called++;return 0;}});
  assert.throws(()=>p.audit(bad),/plain own data/);assert.equal(called,0);
});

function raw(vary=false){
  const width=64,height=32,frames=60,image=Buffer.alloc(width*height*frames);
  for(let f=0;f<frames;f++)for(let y=0;y<height;y++)for(let x=0;x<width;x++)
    image[f*width*height+y*width+x]=x<32?[30,210,50,180][Math.floor(f/2)%4]:(vary&&f===15?150:85);
  return image;
}
function make(from,to,drop=false){
  return spawnSync('ffmpeg',['-hide_banner','-v','error','-y','-threads','1','-f','rawvideo','-pixel_format','gray',
    '-video_size','64x32','-framerate','60','-i',from,...(drop?['-vf','select=not(between(n\\,23\\,36))']:[]),
    '-fps_mode','passthrough','-threads','1','-c:v','ffv1',to],{encoding:'utf8',timeout:300000});
}
const localSpec=(rate=20)=>({format,nominalFps:60,motionRoi:[0,0,32,32],controlRoi:[32,0,32,32],
  windows:[{id:'motion',fromMs:0,toMs:980,minChangesPerSecond:rate,maxHoldMs:70,requireControl:true}]});

test('actual FFmpeg/FFprobe audit catches duplicate content, missing presentations and moving control in decoded video',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-cadence-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const src=join(dir,'input.gray'),ok=join(dir,'clip.mkv'),hold=join(dir,'lost-frames.mkv'),noisy=join(dir,'control-move.mkv');
  const spec=join(dir,'audit.json'),out=join(dir,'receipt.json'),other=join(dir,'failed.json');
  writeFileSync(src,raw());const a=make(src,ok);
  if(a.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; exact timestamps, sampled control and cadence math tested');
  assert.equal(a.status,0,a.stderr);
  const pr=spawnSync('ffprobe',['-version'],{encoding:'utf8'});
  if(pr.error?.code==='ENOENT')return t.diagnostic('FFprobe not installed; exact timestamps, sampled control and cadence math tested');
  const drop=make(src,hold,true);assert.equal(drop.status,0,drop.stderr);
  writeFileSync(src,raw(true));const ctrl=make(src,noisy);assert.equal(ctrl.status,0,ctrl.stderr);
  writeFileSync(spec,JSON.stringify(localSpec()));
  const run=(input,path)=>spawnSync(process.execPath,[cli,'--in',input,'--spec',spec,'--out',path],{encoding:'utf8',timeout:300000});
  const z=run(ok,out);assert.equal(z.status,0,z.stderr+z.stdout);
  const saved=readFileSync(out),r=JSON.parse(saved);
  assert.equal(r.state,'within-bounds');assert.equal(r.frames,60);assert.equal(r.windows[0].sampledExactRepeats,29);
  near(r.presentation.averageHz,60,.03);
  near(r.windows[0].thresholdedChangeHz,30,.05);
  assert.equal(r.sha256Source,createHash('sha256').update(readFileSync(ok)).digest('hex'));
  assert.equal(r.windows[0].controlWorstMeanDelta,0);
  assert.equal(run(ok,out).status,1);sameData(saved,readFileSync(out));
  writeFileSync(spec,JSON.stringify(localSpec(45)));
  const rejected=run(ok,other);assert.equal(rejected.status,2,rejected.stderr+rejected.stdout);
  assert.ok(existsSync(other));assert.match(rejected.stdout,/too-few-thresholded-luma-steps/);
  const hr=auditClipCadence(hold,localSpec());
  assert.equal(hr.frames,46);assert.ok(hr.presentation.maxGapMs>=250);
  assert.ok(hr.failures.some(f=>f.reason==='presentation-gap-budget'));
  const cr=auditClipCadence(noisy,localSpec());
  assert.ok(cr.windows[0].controlWorstMeanDelta>35);
  assert.ok(cr.failures.some(f=>f.reason==='negative-control-luma-unstable'));
  assert.throws(()=>auditClipCadence(ok,{...localSpec(),controlRoi:[16,0,32,32]}),/disjoint/);
});

test('real disconnected public workflow compares timestamps with supplied luma steps and makes no live gate assertion',{timeout:300000},async t=>{
  const id='auteur-clip-cadence-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'clipCadence.audit'})).content[0].text,/thresholded visual-change steps/);
  const c={format,timeBase:{num:1,den:1000},nominalFps:50,
    windows:[{id:'walk',fromMs:0,toMs:180,minChangesPerSecond:20,maxHoldMs:60}],
    frames:Array.from({length:10},(_,i)=>({pts:i*20,luma:Array(16).fill(30+Math.floor(i/2)*15)}))};
  const r=await client.call('run',{code:'const p=clipCadence.audit('+JSON.stringify(c)+');return [p.state,p.presentation.averageHz,p.windows[0].visibleChanges,p.speedVerified,p.engineFpsVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["within-bounds",50,4,null,null\]/);
});
