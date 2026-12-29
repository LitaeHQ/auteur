import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { install as makeGrade } from '../../mcp/lang/modules/colour_grade.mjs';
import { exportGradeLut as bake } from '../export/export-sdr-lut.mjs';
import { sameData } from '../lib/same-data.mjs';

const cfg={GtaError:Error};
const bank=[[.2,.2,.2],[.4,.15,.1],[.15,.42,.18],[.11,.22,.52],[.42,.51,.39],[.31,.2,.36],[.12,.33,.41],[.30,.37,.45]];
const M=[[.72,.09,.04],[.02,.86,.04],[.08,.04,.68]];
const apply=(rgb,m)=>m.map(v=>v.reduce((sum,k,i)=>sum+k*rgb[i],0));
const lin=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const diagonal=scale=>scale.map((s,i)=>[0,1,2].map(j=>i===j?s:0));
function spec({matrix=M,guard=false,mode='matrix',transfer=guard?'srgb':'linear',tol=.5,options={}}={}) {
  const domain=guard?{min:[.025,.025,.025],max:[.9,.9,.9]}:{min:[0,0,0],max:[1,1,1]};
  const patches=bank.map((from,i)=>({id:'panel'+i,use:i<5?'fit':i<7?'holdout':'protect',from,to:apply(from,matrix)}));
  return {format:'auteur.grade-lut/1',fit:{encoding:'linear01',mode,domain,patches,fitTol8:tol,holdoutTol8:tol},
    options:{size:33,transfer,title:'Workshop Match',...options}};
}
function rows(text) {
  const a=text.trimEnd().split('\n');
  assert.match(a[1],/^TITLE "Workshop Match"$/);
  const n=Number(a[2].split(' ')[1]);
  assert.match(a[3],/^DOMAIN_MIN 0 0 0$/);
  assert.match(a[4],/^DOMAIN_MAX 1 1 1$/);
  const r=a.slice(5).map(x=>x.split(' ').map(Number));assert.equal(r.length,n**3);
  assert.ok(r.every(t=>t.length===3&&t.every(v=>Number.isFinite(v)&&v>=0&&v<=1)));
  return {n,r,at:(i,j,k)=>r[i+n*(j+n*k)]};
}
test('full-range linear .cube has red-fastest affine nodes and analytic interpolation bound',()=>{
  const {cube,report}=bake(spec()),a=rows(cube);
  assert.equal(report.state,'ready');
  assert.equal(report.calibrationMode,'matrix');
  assert.equal(report.visualConfirmed,null);
  assert.equal(report.mediaVerified,null);
  assert.equal(report.guarded,false);
  assert.equal(report.interpolation.kind,'exact-affine-up-to-node-rounding');
  assert.ok(report.interpolation.continuousMaxError8Bound<.00001);
  assert.equal(report.neutral.state,'nondecreasing');
  assert.deepEqual(a.at(0,0,0),[0,0,0]);
  assert.deepEqual(a.at(32,0,0),[.72,.02,.08]);
  assert.deepEqual(a.at(0,32,0),[.09,.86,.04]);
  assert.deepEqual(a.at(0,0,32),[.04,.04,.68]);
  assert.deepEqual(a.at(32,32,32),[.85,.92,.8]);
  assert.equal(report.witnesses.length,8);
  assert.equal(report.sha256,createHash('sha256').update(cube).digest('hex'));
});

test('guard leaves every node outside support identical and samples encoded interpolation',()=>{
  const packet=spec({matrix:diagonal([1.03,.96,1.02]),guard:true,mode:'balance'});
  const {cube,report}=bake(packet),a=rows(cube);
  assert.equal(report.state,'ready');
  assert.ok(report.support.min.every((x,i)=>x>=report.declared.min[i]));
  assert.ok(report.support.max.every((x,i)=>x<=report.declared.max[i]));
  assert.equal(report.interpolation.kind,'sampled');
  assert.ok(report.interpolation.samples>5000);
  assert.ok(report.interpolation.worstSamples.tetrahedral.error8>.1);
  assert.ok(report.interpolation.worstSamples.tetrahedral.error8<2);
  assert.ok(report.witnesses.every(x=>x.state==='within'));
  for(let b=0;b<a.n;b++) for(let g=0;g<a.n;g++) for(let r=0;r<a.n;r++) {
    const x=[r/32,g/32,b/32];
    if(x.some((s,i)=>s<=report.support.min[i]||s>=report.support.max[i])) assert.deepEqual(a.at(r,g,b),x);
  }
  assert.notDeepEqual(a.at(16,16,16),[.5,.5,.5]);
  packet.options.maxInterpolationError8=.1;
  const fine=bake(packet);
  assert.equal(fine.cube,null);
  assert.match(fine.report.reason,/interpolation exceeds/);
});

test('blocks analytical neutral-axis reversal, with explicit diagnostic-only override',()=>{
  const s=spec({matrix:diagonal([1.08,.96,1.04]),guard:true,mode:'balance',
    options:{guardFade8:12,maxInterpolationError8:4}});
  const a=bake(s);
  assert.equal(a.cube,null);
  assert.match(a.report.reason,/continuous neutral ramp reversal/);
  assert.ok(a.report.neutral.continuousDerivativeLowerBound.trilinear[0]<0);
  assert.ok(a.report.neutral.continuousDerivativeLowerBound.tetrahedral[0]>0);
  s.options.neutralPolicy='report';
  const b=bake(s);
  assert.equal(b.report.state,'ready');
  assert.equal(b.report.neutral.state,'reverses');
});

test('fails a preserved patch that the guard would alter and never accepts a clipped match',()=>{
  const s=spec({matrix:diagonal([1.02,.985,1.015]),guard:true,mode:'balance',tol:.2,
    options:{guardFade8:20}});
  s.fit.domain.max=[.6,.6,.6];
  const a=bake(s);
  assert.equal(a.cube,null);
  assert.match(a.report.reason,/would lose/);
  assert.ok(a.report.violations.length>=1);
  s.fit.domain.max=[1,1,1];
  const cl=bake(s);
  assert.equal(cl.cube,null);
  assert.equal(cl.report.reason,'domain-clips');
  assert.equal(cl.report.match.state,'unmatched');
});

test('both grade and LUT receipts are authentic; export never reads mutated headlines or executable options',()=>{
  const stack=makeGrade(cfg),g=stack.globals.grade,m=g.fit(spec().fit);
  let count=0;
  assert.throws(()=>g.lut({...m}),/original matched/);
  assert.throws(()=>g.lut(m,{get title(){count++;return 'surprise';}}),/invalid LUT options field/);
  assert.equal(count,0);
  const table=g.lut(m,spec({options:{size:17}}).options);
  assert.equal(table.state,'ready');
  const end=g.lutRows(table,{from:4911,count:8});
  assert.equal(end.total,4913);
  assert.equal(end.rows.length,2);
  assert.equal(end.next,null);
  const original=stack.cubeText(table);
  table.title='unbound';table.size=1;table.transfer='unbound';
  assert.equal(stack.cubeText(table),original);
  assert.throws(()=>g.lutRows({...table}),/original ready LUT/);
});

test('real CLI writes exactly once; FFmpeg reads asymmetric and out-of-support pixels with both interpolation modes',t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-grade-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../export/export-sdr-lut.mjs',import.meta.url));
  const specPath=join(dir,'grade.json'),dest=join(dir,'look.cube'),guard=join(dir,'guard.cube');
  const go=(s,out=dest)=>{
    writeFileSync(specPath,JSON.stringify(s));
    return spawnSync(process.execPath,[cli,'--spec',specPath,'--out',out],{encoding:'utf8'});
  };
  const b=spec({matrix:diagonal([1.03,.96,1.02]),guard:true,mode:'balance',options:{maxInterpolationError8:.1}});
  assert.equal(go(b).status,2);assert.equal(existsSync(dest),false);
  let x=go(spec());assert.equal(x.status,0,x.stderr);
  const data=readFileSync(dest);
  assert.equal(JSON.parse(x.stdout).bytes,data.length);
  x=go(spec());assert.equal(x.status,1);assert.match(x.stderr,/EEXIST/);sameData(readFileSync(dest),data);
  b.options.maxInterpolationError8=2;x=go(b,guard);assert.equal(x.status,0,x.stderr);

  const ff=spawnSync('ffmpeg',['-version']);
  if(ff.error?.code==='ENOENT') return t.diagnostic('FFmpeg unavailable; only native table checks ran');
  assert.equal(ff.status,0,ff.stderr?.toString());
  const samples=[[255,40,1],[9,255,42],[41,19,255],[45,128,203],[142,134,123],[20,110,150],[175,80,251],[240,240,240]];
  const input=Buffer.from(samples.flat());
  const ffRun=(file,m)=>spawnSync('ffmpeg',['-v','error','-f','rawvideo','-pix_fmt','rgb24','-video_size','4x2','-i','pipe:0',
    '-vf','lut3d=file='+file+':interp='+m,'-pix_fmt','rgb24','-threads','1','-frames:v','1','-f','rawvideo','pipe:1'],{cwd:dir,input});
  for(const mode of ['trilinear','tetrahedral']) {
    const y=ffRun('look.cube',mode);
    assert.equal(y.status,0,y.stderr?.toString());assert.equal(y.stdout.length,input.length);
    samples.forEach((v,i)=>apply(v,M).forEach((value,k)=>assert.ok(Math.abs(value-y.stdout[i*3+k])<=1)));
    const z=ffRun('guard.cube',mode);
    assert.equal(z.status,0,z.stderr?.toString());
    for(const i of [0,1,2,3,5,6,7]) for(let ch=0;ch<3;ch++) assert.ok(Math.abs(z.stdout[3*i+ch]-samples[i][ch])<=1);
    const expected=apply(samples[4].map(v=>lin(v/255)),diagonal([1.03,.96,1.02])).map(v=>255*srgb(v));
    expected.forEach((value,k)=>assert.ok(Math.abs(value-z.stdout[3*4+k])<1.6));
  }
});

test('public disconnected MCP bakes and inspects a private LUT with zero game requests',{timeout:300000},async t=>{
  const n='auteur-grade-lut-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'grade.lut'})).content[0].text,/Bake a normalized SDR/);
  const testSpec=spec({options:{size:17}});
  const result=await client.call('run',{code: `
    const s=${JSON.stringify(testSpec)}, m=grade.fit(s.fit), l=grade.lut(m,s.options);
    const q=grade.lutRows(l,{from:16,count:1});
    return [l.state,q.total,q.rows[0][0],l.visualConfirmed];`});
  const message=result.content.find(r=>r.type==='text').text;
  assert.equal(!!result.isError,false,message);
  assert.equal(result._meta.requests,0);
  assert.match(message,/=> \["ready",4913,0\.72,null\]/);
});
