import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {install,witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {productionClauses} from '../../mcp/lang/production-leads.mjs';
const W=96,H=64,COLOR=[241,145,52];
const hash=b=>createHash('sha256').update(b).digest('hex');
const can=cmd=>spawnSync(cmd,['-version'],{timeout:300000}).status===0;
function plan(file='take.mov',sha256='a'.repeat(64)){
  return {format:'auteur.take-witness/1',title:'One selected conveyor segment',clip:{file,sha256,size:[W,H]},
    track:{search:[4,5,72,56],rgb:COLOR,tolerance:4,minPixels:20,maxPixels:100,maxRivalPermille:60},
    controls:[{id:'floor-card',rect:[76,8,94,58],minTexture:45,maxMeanDelta:1,maxChangedPermille:15}],
    windows:[{id:'before',from:0,to:3,target:'absent'},{id:'rest',from:5,to:8,target:'present',inside:[11,18,31,43]},
      {id:'shift',from:10,to:13,target:'present',inside:[40,18,57,43],relativeTo:'rest',delta:[27,31,-1,1]},
      {id:'rise',from:14,to:17,target:'present',inside:[40,6,57,30],relativeTo:'shift',delta:[-1,1,-13,-10]},
      {id:'return',from:20,to:23,target:'absent'}]};
}
function pixels(i,alter={}){
  const b=Buffer.alloc(W*H*3),x=i<5||i>=18?null:i<10?17:46,y=i<14?27:15;
  for(let j=0;j<H;j++)for(let k=0;k<W;k++){
    const offset=(j*W+k)*3,ref=k>=76&&k<94&&j>=8&&j<58;
    const reference=alter.flat?65:((j>>2)+(k>>2))%2===0?178:42;
    let c=ref?[reference,reference,reference]:[23,30,51];
    if(ref&&alter.drift===i)c=c.map(v=>v+25);
    if((x!==null&&k>=x&&k<x+8&&j>=y&&j<y+8)||(alter.double===i&&k>=57&&k<65&&j>=39&&j<47)||
       (alter.residue===i&&k>=20&&k<28&&j>=20&&j<28))c=COLOR;
    for(let d=0;d<3;d++)b[offset+d]=c[d];
  }
  return b;
}
function movie(dir,name,alter={}){
  const frames=Array.from({length:24},(_,i)=>pixels(i,alter)),file=join(dir,name);
  const r=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',`${W}x${H}`,
    '-framerate','24/1','-i','pipe:0','-vf','setpts=PTS+floor(N/10)*5','-fps_mode','vfr','-c:v','png','-pix_fmt','rgb24','-threads:v','1',
    '-video_track_timescale','24000','-f','mov',file],{encoding:'utf8',input:Buffer.concat(frames),timeout:300000});
  assert.equal(r.status,0,r.stderr);return {p:plan(name,hash(readFileSync(file))),frames};
}
function run(d,p,...args){
  const path=join(d,'witness.json');writeFileSync(path,JSON.stringify(p));
  return spawnSync(process.execPath,['tools/post/witness-take.mjs','--spec',path,...args],{encoding:'utf8',timeout:300000,maxBuffer:4<<20});
}
test('closed input binds source bytes, exact sampled windows, independent references and signed prior witness',()=>{
  const {globals:{takeWitness:tool},local}=install({GtaError:Error});
  const x=plan(),r=tool.plan(x);assert.equal(r.sampledFrames,15);assert.equal(r.verified,null);assert.equal(r.filesRead,false);
  r.clip.sha256='b'.repeat(64);x.track.rgb[0]=255;assert.equal(local(r).clip.sha256,'a'.repeat(64));assert.equal(local(r).track.rgb[0],241);
  const overlap=plan();overlap.controls[0].rect=[67,8,94,58];assert.throws(()=>tool.plan(overlap),/overlapping/);
  const unsafe=plan();unsafe.clip.file='../outside.mov';assert.throws(()=>tool.plan(unsafe),/bounded local/);
  const shifted=plan();shifted.windows[2].relativeTo='return';assert.throws(()=>tool.plan(shifted),/prior present/);
  const mutable=plan();Object.defineProperty(mutable.track,'rgb',{get(){throw new Error('not the input validation');}});
  assert.throws(()=>tool.plan(mutable),/plain own/);
});
test('actual VFR native video, three scoped poses and empty bookends produce exact independent frame witnesses',{timeout:300000},t=>{
  if(!can('ffmpeg')||!can('ffprobe'))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witness-take-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const {p,frames}=movie(d,'take.mov'),out=join(d,'proof.json'),r=run(d,p,'--out',out);
  assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);
  assert.equal(report.state,'sampled-witnesses-met');assert.equal(report.liveConfirmed,null);assert.equal(report.cleanupVerified,null);
  assert.deepEqual(report.timeBase,{num:1,den:24000});const count=spawnSync('ffprobe',['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=nb_read_frames','-of','csv=p=0',join(d,'take.mov')],{encoding:'utf8'});
  assert.equal(count.status,0,count.stderr);assert.equal(report.sourceFrames,Number(count.stdout.trim()));assert.ok(report.sourceFrames>=23);
  assert.deepEqual(report.windows.map(x=>x.rows[0].pts),[0,5000,15000,19000,30000]);
  assert.deepEqual(report.windows[2].rows.map(x=>x.actualDelta),[[29,29,0,0],[29,29,0,0],[29,29,0,0]]);
  assert.deepEqual(report.windows[3].rows[1].actualDelta,[0,0,-12,-12]);
  for(const w of report.windows)for(const row of w.rows){
    assert.equal(row.rgbSha256,hash(frames[row.frame]));assert.ok(row.controls[0].texture>45);assert.equal(row.controls[0].meanDelta,0);
  }
  const {sha256,...seal}=report;assert.equal(witnessDigest(seal),sha256);
  const replay=run(d,p,'--verify',out);assert.equal(replay.status,0,replay.stderr);assert.deepEqual(JSON.parse(replay.stdout),report);
  const duplicate=run(d,p,'--out',out);assert.equal(duplicate.status,1);assert.deepEqual(JSON.parse(readFileSync(out)),report);
});
test('lossy H.264 is measured as its decoded raster, not as the submitted raw generator or a capture claim',{timeout:300000},t=>{
  if(!can('ffmpeg')||!can('ffprobe'))return t.skip('FFmpeg tools unavailable');
  const enc=spawnSync('ffmpeg',['-hide_banner','-encoders'],{encoding:'utf8'});
  if(!enc.stdout.includes('libx264'))return t.skip('libx264 encoder unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witness-take-h264-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const frames=Array.from({length:24},(_,i)=>pixels(i)),movie=join(d,'capture-profile.mp4');
  const r=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24',
    '-video_size',`${W}x${H}`,'-framerate','30/1','-i','pipe:0','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',
    '-threads:v','1','-f','mp4',movie],{encoding:'utf8',input:Buffer.concat(frames),timeout:300000});
  assert.equal(r.status,0,r.stderr);
  const p=plan('capture-profile.mp4',hash(readFileSync(movie)));p.track.tolerance=28;p.controls[0].maxMeanDelta=3;
  const q=run(d,p);assert.equal(q.status,0,q.stderr+q.stdout);
  const a=JSON.parse(q.stdout);assert.equal(a.checkedFrames,15);assert.equal(a.opticalFocus,null);assert.equal(a.liveConfirmed,null);
  assert.notEqual(a.windows[2].rows[0].rgbSha256,hash(frames[10]));
  const shift=a.windows[2].rows[0].actualDelta;assert.ok(shift[0]>=27&&shift[1]<=31);
});
test('a hidden regression, rival colour patch, false clear frame or stale asset cannot write accepted evidence',{timeout:300000},t=>{
  if(!can('ffmpeg')||!can('ffprobe'))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-witness-refuse-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const {p}=movie(d,'misleading.mov',{drift:11,double:12,residue:21});const output=join(d,'must-not-exist.json');
  const r=run(d,p,'--out',output);assert.equal(r.status,2,r.stderr+r.stdout);assert.ok(!existsSync(output));
  const q=JSON.parse(r.stdout);
  assert.ok(q.windows[2].rows[1].issues.includes('fixed-reference-changed-or-unusable'));
  assert.ok(q.windows[2].rows[2].issues.includes('signature-ambiguous'));
  assert.ok(q.windows[3].rows.every(v=>v.issues.includes('earlier-movement-reference-failed')));
  assert.ok(q.windows[4].rows[1].issues.includes('signature-present-or-ambiguous'));assert.equal(q.state,'withheld');
  const stale=run(d,{...p,clip:{...p.clip,sha256:'0'.repeat(64)}},'--out',output);
  assert.equal(stale.status,1);assert.match(stale.stderr,/independently supplied SHA/);assert.ok(!existsSync(output));
  const flat=movie(d,'flat.mov',{flat:true});const f=run(d,flat.p,'--out',output);
  assert.equal(f.status,2);assert.ok(!existsSync(output));
  assert.ok(JSON.parse(f.stdout).windows[0].rows.every(v=>v.issues.includes('fixed-reference-changed-or-unusable')));
});
test('public disconnected use offers a clear plan and explicitly no media read',{timeout:300000},async t=>{
 const n='offline-take-witness-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
 process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
 const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
 const h=await call('help',{goal:'takeWitness.plan'});assert.match(h.content[0].text,/takeWitness\.plan/);
 const phrase=await call('help',{goal:'Audit a supplied original movie for visible prop movement and recovery while protecting my fixed reference card.'});
 assert.match(phrase.content[0].text,/takeWitness\.plan/);
 const r=await call('run',{code:'return takeWitness.plan('+JSON.stringify(plan())+');'}),s=r.content[0].text;
 assert.equal(r._meta.requests,0);assert.equal(!!r.isError,false,s);assert.match(s,/0 native call\(s\)/);assert.match(s,/"filesRead":\s*false/);
 await checkRecoveryDiscovery(call);
});

async function checkRecoveryDiscovery(call){
  const prompts=[
    'Use our original movie to verify the green gantry card visibly shifts left, lifts and returns clear, with fixed references.',
    'Check the attached video: that orange prop travels across the floor before it leaves the frame, and the stationary markers are the controls.',
    'Did the cart move in the delivered recording and disappear from view while the background stayed unchanged?',
  ];
  for(const goal of prompts){
    const r=await call('help',{goal}),s=r.content[0].text;
    assert.ok(!r.isError,s);assert.match(s,/^Offline production leads \(supplied input only; no game requests or execution\)/);
    assert.match(s,/takeWitness\.plan/);
    assert.doesNotMatch(s,/\bcapture\.(?:start|observe|stop)\b|\bintent\.expect\b|Now:/);
    const q=await call('run',{code:'const p=await game.routes('+JSON.stringify(goal)+',{mode:"commands"});return p.paths.map(x=>x.use);'});
    assert.equal(q._meta.requests,0);assert.match(q.content[0].text,/takeWitness\.plan/);
  }
  for(const goal of [
    'In Story Mode, move the prop, record a new movie with fixed references and clear the frame afterward.',
    'Use the saved movie to watch it shift and return clear against fixed markers, and then record a new take in the live game.',
    'How do I colour grade the original movie without making those fixed reference colours too saturated?',
    'Trim the delivered video for editorial: keep the original action and let the view go clear after the cut.',
  ]){
    const p=productionClauses(goal);
    // A genuinely mixed request may mention its supplied input as a
    // separate clause; the explicitly live clause must remain separate.
    if(goal.includes('and then'))assert.equal(p.at(-1)?.specs.length,0);
    else assert.ok(p.every(x=>x.specs.every(spec=>spec.use!=='takeWitness.plan')));
  }
}
