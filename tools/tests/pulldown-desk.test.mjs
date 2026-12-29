import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { install } from '../../mcp/lang/modules/pulldown_desk.mjs';

const bins=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const w=80,h=58,sz=w*h*3,row=w*3;
const hash=x=>createHash('sha256').update(x).digest('hex');
const args=['-hide_banner','-v','error','-nostdin'];
function exec(c,argv,input){
  const q=spawnSync(c,argv,{input,encoding:null,maxBuffer:40<<20,timeout:300000});
  assert.equal(q.status,0,String(q.error??q.stderr));return q.stdout;
}
function ref(i){
  // Known originals: thin fine-grain rows, a moving small colored patch, and large distinct scenery.
  const b=Buffer.alloc(sz);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const at=(y*w+x)*3;
    b[at]=(x*3+5*y+(y%2?7:13)+21*i)%256;
    b[at+1]=(6*x+(y%2?2:11)*y+17*i)%256;
    b[at+2]=(x*2+9*y+41*i)%256;
    if(x>=i%35+7&&x<i%35+15&&y>=22&&y<29){b[at]=231;b[at+1]=30;b[at+2]=72;}
  }
  return b;
}
function authorField(top,bottom){
  const b=Buffer.alloc(sz);
  for(let y=0;y<h;y++)(y%2?bottom:top).copy(b,y*row,y*row,(y+1)*row);
  return b;
}
const tff23=[[0,0],[1,1],[1,2],[2,3],[3,3]];
const bff32=[[0,0],[1,0],[2,1],[2,2],[3,3]];
const hold23=[0,0,1,1,1,2,2,3,3,3];
const hold32=[0,0,0,1,1,2,2,2,3,3];
function editInput(cycles,mode,change=()=>{}){
  const input=[],native=[];
  for(const [i,t] of cycles.entries()){
    const n=[0,1,2,3].map(k=>ref(i*4+k));
    native.push(...n);
    change(n,i);
    if(mode==='woven-fields')for(const [a,b] of t)input.push(authorField(n[a],n[b]));
    else for(const a of t) input.push(n[a]);
  }
  return {input:Buffer.concat(input),native:Buffer.concat(native)};
}
function movie(file,raw,mode,withAudio=false){
  const rate=mode==='woven-fields'?'30000':'60000';
  exec('ffmpeg',[...args,'-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-r',rate+'/1001','-i','pipe:0',
    ...(withAudio?['-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1','-map','0:v:0','-map','1:a:0','-c:a','pcm_s16le']:[]),
    '-c:v','png','-threads:v','1','-video_track_timescale',rate,'-f','mov',file],raw);
  return hash(readFileSync(file));
}
function manifest(mode,sha,runs,witnesses=[]){
  return {format:'auteur.pulldown-desk/1',title:'Harness hard cadence',source:{file:'source.mov',sha256:sha,mode,transfer:'srgb'},
    raster:[w,h],runs,witnesses};
}
const run=(id,cycles=4,learnCycles=2)=>({id,cycles,learnCycles});
function runCLI(dir,s,folder){
  const spec=join(dir,folder+'.json'),out=join(dir,folder);
  writeFileSync(spec,JSON.stringify(s));
  const q=spawnSync(process.execPath,['tools/post/pulldown-desk.mjs','--spec',spec,'--out',out],
    {encoding:'utf8',timeout:300000,maxBuffer:4<<20});
  if(q.error)throw q.error;
  return {q,out};
}
function receipt(out){
  const f=join(out,'pulldown-proof.json');
  return JSON.parse(readFileSync(f,'utf8'));
}
function reopened(p){return exec('ffmpeg',[...args,'-i',p,'-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);}
function assertOriginal(out,expected,frames){
  const p=join(out,'restored.mov'),opened=reopened(p);
  assert.equal(opened.length,frames*sz);assert.equal(hash(opened),hash(expected),'external decoder must recover every authored original byte');
  const q=JSON.parse(exec('ffprobe',['-v','error','-show_entries','stream=avg_frame_rate,time_base,duration_ts,nb_frames,pix_fmt,color_transfer:frame=pts,duration',
    '-show_streams','-show_frames','-of','json',p]).toString());
  assert.equal(q.streams.length,1);const s=q.streams[0];
  assert.deepEqual([s.avg_frame_rate,s.time_base,s.duration_ts,s.nb_frames,s.pix_fmt,s.color_transfer],
    ['24000/1001','1/24000',1001*frames,String(frames),'rgb24','iec61966-2-1']);
  assert.deepEqual(q.frames.map(f=>[f.pts,f.duration]),Array.from({length:frames},(_,i)=>[1001*i,1001]));
  const r=receipt(out);
  assert.equal(r.output.sha256,hash(readFileSync(p)));
  assert.equal(r.output.bytes,readFileSync(p).length);
  assert.deepEqual(r.lineage.map(l=>l.sha256RGB),q.frames.map((_,i)=>hash(opened.subarray(i*sz,(i+1)*sz))));
  return r;
}
function rejected(dir,s,name,reason){
  const {q,out}=runCLI(dir,s,name);
  assert.equal(q.status,2,q.stderr||q.stdout);
  const a=JSON.parse(q.stdout);assert.equal(a.reason,reason);
  assert.equal(a.output,null);assert.equal(existsSync(out),false);
  return a;
}

test('actual two-shot woven 29.97 becomes exact 23.976 with no discarded unique lines and a proved phase/field-order reset', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'pulldown-weave-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const kind='woven-fields',authored=editInput([...Array(4).fill(tff23),...Array(4).fill(bff32)],kind);
  const sha=movie(join(dir,'source.mov'),authored.input,kind);
  const pins=[10,31].map(f=>({frame:f,sha256RGB:hash(authored.native.subarray(f*sz,(f+1)*sz))}));
  const s=manifest(kind,sha,[run('wide'),run('close')],pins);
  const {q,out}=runCLI(dir,s,'restore');
  assert.equal(q.status,0,q.stderr||q.stdout);
  const r=assertOriginal(out,authored.native,32);
  assert.deepEqual(r.clock.duration,{numerator:32032,denominator:24000});
  assert.deepEqual(r.runs.map(x=>[x.pattern,x.fieldOrder,x.learn.source,x.heldOut.source,x.heldOut.repeatChecks]),
    [['2:3','top-first',[0,10],[10,20],4],['3:2','bottom-first',[20,30],[30,40],4]]);
  assert.deepEqual(r.lineage[2].owners,{top:3,bottom:2});
  assert.deepEqual(r.lineage[17].owners,{top:21,bottom:22});
  assert.equal(r.lineage.flatMap(l=>l.consumed).length,80);
  const protect=new Set(r.lineage.flatMap(l=>l.consumed.map(u=>u.sample+':'+u.field)));
  assert.equal(protect.size,80,'each actual input field is accounted for once');
  assert.equal(r.referenceComparisons.length,2);
  assert.equal(r.gameVerified,null);
  assert.equal(runCLI(dir,s,'restore').q.status,1,'confirmed output cannot be overwritten');

  const wrongRun={...s,runs:[run('misclassified',8,2)]};
  const refusal=rejected(dir,wrongRun,'unmarked-phase-reset','fixed-phase-failed-on-held-out-source');
  assert.equal(refusal.details.firstConflict.earlier,21);
  const wrongRef=structuredClone(s);wrongRef.witnesses[1].sha256RGB='a'.repeat(64);
  rejected(dir,wrongRef,'false-reference','withheld-reference-rgb-contradicts-restored-picture');
});

test('actual held-frame 59.94 recovers clean editorial pixels; phase change, dead hold, and attached audio are not silently conformed', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'pulldown-held-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const kind='held-frames',good=editInput(Array(4).fill(hold32),kind),p=join(dir,'source.mov');
  let s=manifest(kind,movie(p,good.input,kind),[run('show')]);
  const {q,out}=runCLI(dir,s,'restore');
  assert.equal(q.status,0,q.stderr||q.stdout);
  const r=assertOriginal(out,good.native,16);
  assert.deepEqual(r.runs.map(x=>[x.pattern,x.fieldOrder,x.heldOut.repeatChecks]),[['3:2',null,12]]);
  assert.deepEqual(r.lineage[2].owners,{whole:5});

  rmSync(p);
  const phase=editInput([hold32,hold32,hold23,hold23],kind);
  s=manifest(kind,movie(p,phase.input,kind),[run('changed')]);
  rejected(dir,s,'late-phase','fixed-phase-failed-on-held-out-source');

  rmSync(p);
  const frozen=editInput(Array(4).fill(hold32),kind,(n,i)=>{if(i>=2)n.fill(ref(0));});
  s=manifest(kind,movie(p,frozen.input,kind),[run('frozen')]);
  rejected(dir,s,'witness-missing','held-out-source-cannot-distinguish-fixed-phase');

  rmSync(p);
  s=manifest(kind,movie(p,good.input,kind,true),[run('sound')]);
  rejected(dir,s,'no-audio-drop','source-is-not-one-silent-picture-track');
  s.source.sha256='b'.repeat(64);
  rejected(dir,s,'source-is-stale','source-bytes-do-not-match-declared-identity');
});

test('held-out known original catches a parity tear even though repeat proof still succeeds', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'pulldown-parity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const kind='woven-fields',torn=editInput(Array(4).fill(tff23),kind,(n,i)=>{
    // A uses no repeated parity, so a corruption on one unique row cannot be settled by cadence alone.
    if(i===2)n[0][row+57]^=77;
  });
  const sha=movie(join(dir,'source.mov'),torn.input,kind);
  const implicit=runCLI(dir,manifest(kind,sha,[run('walk')]),'mechanical-only');
  assert.equal(implicit.q.status,0,implicit.q.stderr||implicit.q.stdout);
  const proven=receipt(implicit.out);
  assert.notEqual(proven.lineage[8].sha256RGB,hash(ref(8)));
  rejected(dir,manifest(kind,sha,[run('walk')],[{frame:8,sha256RGB:hash(ref(8))}]),
    'with-independent-pixels','withheld-reference-rgb-contradicts-restored-picture');
});

test('public disconnected MCP prepares exact clocks without reading a source or claiming media evidence',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pulldown-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=manifest('woven-fields','a'.repeat(64),[run('take0')]);
  const direct=install({GtaError:Error}).globals.pulldownDesk;
  assert.throws(()=>direct.plan({...spec,witnesses:[{frame:3,sha256RGB:'a'.repeat(64)}]}),/held-out portion/);
  assert.throws(()=>direct.plan({...spec,source:{...spec.source,file:'../x.mov'}}),/relative/);
  const probe="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const code='const p=pulldownDesk.plan('+JSON.stringify(spec)+');return [p.state,p.filesRead,p.verified,p.runs[0].picture,p.clock.picture.rate];';
  const pipe='pulldown-disconnected-'+process.pid;
  const p=spawnSync(process.execPath,['--input-type=module','-e',probe,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(p.status,0,p.stderr||p.stdout);
  const result=JSON.parse(p.stdout);
  assert.equal(result.isError??false,false,JSON.stringify(result));
  assert.equal(result._meta.requests,0);
  assert.match(result.content[0].text,/=> \["planned",false,null,\[0,16\],"24000\/1001"\]/);
});
