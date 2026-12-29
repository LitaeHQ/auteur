import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api,install } from '../../mcp/lang/modules/grain_continuity.mjs';

const bins=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const w=144,h=80,T=24,sz=w*h*3,F=w*h,rate='24000/1001';
const levels=[36,95,156,217],strength=[2.6,4.7,3.8,2.2],coefs=[.36,.25,.28];
const proofBox=[8,10,124,60],controls=[[0,0,8,6],[130,74,8,6]];
const args=['-hide_banner','-v','error','-nostdin'];
const sha=x=>createHash('sha256').update(x).digest('hex');
function run(c,args,input){
  const q=spawnSync(c,args,{input,encoding:null,maxBuffer:40<<20,timeout:300000});
  assert.equal(q.status,0,String(q.error??q.stderr));return q.stdout;
}
function movie(dir,name,raw){
  const p=join(dir,name);
  run('ffmpeg',[...args,'-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-r',rate,'-i','pipe:0',
    '-c:v','png','-threads:v','1','-video_track_timescale','24000','-f','mov',p],raw);
  return {file:name,sha256:sha(readFileSync(p))};
}
function reopen(p){return run('ffmpeg',[...args,'-i',p,'-fps_mode','passthrough','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);}
const b=x=>Math.floor(x/36);
function scene(target=false,saturated=false){
  const out=Buffer.alloc(T*sz);
  for(let f=0;f<T;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=f*sz+(y*w+x)*3,band=b(x);
    const l=levels[band]+((x+1+2*y+f)%9)-4;
    if(target&&saturated&&band===3){
      out[i]=255;out[i+1]=l-9;out[i+2]=l-25;
    }else if(target){
      out[i]=l+9;out[i+1]=l-1;out[i+2]=l-17;
    }else {
      out[i]=l;out[i+1]=l;out[i+2]=l;
    }
  }
  return out;
}
function referenceSamples(){
  // Independent reference generator: a normalized finite convolution over seeded triangular white noise.
  // This is not the renderer's infinite recursive Gaussian implementation.
  const pad=4,W=w+pad,H=h+pad,L=T+pad,area=W*H,total=L*area;
  let u=0xE2B1D027;
  function U(){u^=u<<13;u^=u>>>17;u^=u<<5;return ((u>>>0)+.5)/4294967296;}
  const raw=Float32Array.from({length:total},()=>Math.sqrt(6)*(U()+U()-1));
  const taps=coefs.map(r=>{
    const a=Array.from({length:5},(_,i)=>r**i),norm=Math.sqrt(a.reduce((s,x)=>s+x*x,0));
    return a.map(x=>x/norm);
  });
  const result=[];
  let prior=raw;
  for(const [o,step] of [1,W,area].entries()){
    const out=new Float32Array(total),k=taps[o];
    for(let i=4*step;i<total;i++)out[i]=k.reduce((a,x,j)=>a+x*prior[i-j*step],0);
    prior=out;
  }
  for(let f=0;f<T;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    result.push(Math.round(strength[b(x)]*prior[(f+pad)*area+(y+pad)*W+x+pad]));
  }
  return result;
}
const fixedReference=referenceSamples();
function exposed(clean,variant){
  const a=Buffer.from(clean);
  for(let t=0;t<T;t++)for(let p=0;p<F;p++){
    const i=3*(t*F+p),different=t>=12&&variant==='frozen',d=fixedReference[(different?12:t)*F+p];
    a[i]+=d+(t>=12&&variant==='chromatic'?3:0);
    a[i+1]+=d;a[i+2]+=d;
  }
  return a;
}
function fixture(root,variant,targetSaturated=false){
  const c=scene(),t=scene(true,targetSaturated),g=exposed(c,variant);
  const win=(a,b)=>({span:[a,b],box:proofBox});
  const spec={format:'auteur.grain-continuity/1',title:'Night edit grain bridge',rate,raster:[w,h],transfer:'srgb',levels,seed:0x411B72A9,
    reference:{clean:movie(root,'clean.mov',c),grain:movie(root,'grain.mov',g),frames:T},
    learn:win(0,12),heldOut:win(12,24),
    target:{clean:movie(root,'target.mov',t),frames:T,cuts:[0,12],protect:controls,check:win(0,T)}};
  return {spec,c,t,g};
}
function cli(dir,s,name){
  const j=join(dir,name+'.json'),out=join(dir,name);
  writeFileSync(j,JSON.stringify(s));
  const q=spawnSync(process.execPath,['tools/post/grain-continuity.mjs','--spec',j,'--out',out],
    {encoding:'utf8',timeout:300000,maxBuffer:4<<20});
  if(q.error)throw q.error;return {q,out};
}
function metric(image,clean,band,span){
  // Test-only calculation from independently opened bytes, ignoring the implementation's evidence.
  const [a,z]=span;
  let n=0,s=0,ss=0,xy=0,xx=0,yy=0;
  for(let f=a;f<z;f++)for(let y=10;y<66;y++)for(let x=band*36+8;x<band*36+28;x++){
    const i=(f*F+y*w+x)*3,j=i-sz,d=image[i]-clean[i];
    n++;s+=d;ss+=d*d;
    if(f>a&&f!==12){const p=image[j]-clean[j];xy+=p*d;xx+=d*d;yy+=p*p;}
  }
  return {avg:s/n,rms:Math.sqrt(ss/n-(s/n)**2),lag:xy/Math.sqrt(xx*yy)};
}
function rejected(dir,s,name,reason){
  const {q,out}=cli(dir,s,name);assert.equal(q.status,2,q.stderr||q.stdout);
  const qj=JSON.parse(q.stdout);assert.equal(qj.reason,reason);
  assert.equal(qj.output,null);assert.ok(!existsSync(out));return qj;
}
test('real grain transfer passes independent lossless decoded clocks, nonuniform tone strength, frame motion, and untouched controls', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'grain-continuity-pass-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {spec,t:clean}=fixture(dir),{q,out}=cli(dir,spec,'finished');
  assert.equal(q.status,0,q.stderr||q.stdout);
  const p=join(out,'grained.mov'),report=JSON.parse(readFileSync(join(out,'grain-proof.json'),'utf8'));
  const samples=reopen(p);
  assert.equal(samples.length,T*sz);
  const meta=JSON.parse(run('ffprobe',['-v','error','-show_entries','stream=avg_frame_rate,time_base,duration_ts,pix_fmt,color_transfer:frame=pts,duration',
    '-show_streams','-show_frames','-of','json',p]));
  assert.deepEqual(meta.frames.map(f=>[f.pts,f.duration]),Array.from({length:T},(_,i)=>[1001*i,1001]));
  const st=meta.streams[0];assert.deepEqual([st.avg_frame_rate,st.time_base,st.duration_ts,st.pix_fmt,st.color_transfer],
    ['24000/1001','1/24000',1001*T,'rgb24','iec61966-2-1']);
  assert.ok(report.proof.protectedPixels>=T*2*48);assert.equal(report.proof.verifiedChannelDifferences,true);
  for(const [x,y,a,b] of controls)for(let f=0;f<T;f++)for(let row=y;row<y+b;row++){
    const i=f*sz+3*(row*w+x);
    assert.deepEqual(samples.subarray(i,i+a*3),clean.subarray(i,i+a*3));
  }
  for(let k=0;k<levels.length;k++){
    const actual=metric(samples,clean,k,[0,T]);
    assert.ok(Math.abs(actual.rms-strength[k])<.28,JSON.stringify(actual));
    assert.ok(Math.abs(actual.lag-coefs[2])<.085&&Math.abs(actual.avg)<.15,JSON.stringify(actual));
  }
  const fhs=Array.from({length:T},(_,i)=>sha(samples.subarray(i*sz,(i+1)*sz)));
  assert.equal(report.output.sha256,sha(readFileSync(p)));
  assert.equal(report.output.frameListSha256,sha(Buffer.from(fhs.join('\n')+'\n')));
  assert.equal(report.proof.heldOut.observed.length,4);assert.equal(report.gameVerified,null);
  assert.equal(report.visualQualityVerified,null);
  const rerun=cli(dir,spec,'repeat');
  assert.equal(rerun.q.status,0,rerun.q.stderr||rerun.q.stdout);
  assert.equal(sha(reopen(join(rerun.out,'grained.mov'))),sha(samples),'same seed must regenerate exact decoded target frames');
  assert.equal(cli(dir,spec,'finished').q.status,1);
});

test('same-RMS grain becoming frozen in the held-out reference refuses finishing output', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'grain-continuity-freeze-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {spec}=fixture(dir,'frozen'),A=reopen(join(dir,'clean.mov')),B=reopen(join(dir,'grain.mov'));
  for(let k=0;k<levels.length;k++){
    const learn=metric(B,A,k,[0,12]),held=metric(B,A,k,[12,T]);
    assert.ok(Math.abs(learn.rms-held.rms)<.2,JSON.stringify({learn,held}));
    assert.ok(held.lag>.995&&learn.lag<.40,JSON.stringify({learn,held}));
  }
  const fail=rejected(dir,spec,'forbidden','held-out-reference-spatial-or-temporal-grain-disagrees');
  assert.equal(fail.details.lag,'t1');assert.ok(fail.details.band.correlations.t1>.99);
});

test('held-out grade contamination, target channel clipping, and undeclared bytes cannot become measured grain', {skip:!bins},t=>{
  const dir=mkdtempSync(join(tmpdir(),'grain-continuity-reject-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=fixture(dir,'chromatic').spec;
  // Late RGB contamination changes the mean of the luma residual by about 0.64 codes.
  rejected(dir,a,'not-chroma','held-out-reference-not-bounded-zero-mean-noise');
  for(const m of [a.reference.clean,a.reference.grain,a.target.clean])rmSync(join(dir,m.file));
  const b=fixture(dir,null,true).spec;
  rejected(dir,b,'no-clipped-target','target-channel-headroom-would-alter-grain');
  b.reference.clean.sha256='f'.repeat(64);
  rejected(dir,b,'foreign-plate','source-digest-mismatch');
});

test('a fresh public MCP plan gives explicit learning vs withheld samples, never reading pictures or touching a game',t=>{
  const dir=mkdtempSync(join(tmpdir(),'grain-continuity-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const direct=install({GtaError:Error}).globals.grainContinuity;
  const code=api[0].example.replace('return grainContinuity.plan','const a=grainContinuity.plan')+
    'return [a.state,a.learn.span,a.heldOut.span,a.lumaLevels,a.filesRead,a.verified,a.gameVerified];';
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const pipe='grain-continuity-disconnected-'+process.pid;
  const q=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(q.status,0,q.stderr||q.stdout);
  const r=JSON.parse(q.stdout);assert.equal(!!r.isError,false,JSON.stringify(r));assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",\[0,12\],\[12,24\],\[30,96,158,220\],false,null,null\]/);
  assert.throws(()=>direct.plan({format:'auteur.grain-continuity/1',raster:[128,80],source:'../secret.mov'}),/invalid manifest field/);
});
