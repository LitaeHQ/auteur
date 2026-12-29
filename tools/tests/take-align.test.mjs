import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { crc32,deflateSync } from 'node:zlib';
import { randomUUID,createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/take_align.mjs';

const cfg={GtaError:Error};
const engine=install(cfg),{takeAlign:a}=engine.globals;
const width=48,height=40,dx=2,dy=3;
const target=[17,14,32,28],control=[8,10,14,16],effect=[20,18,26,22];
const cli=fileURLToPath(new URL('../post/compare-take-stills.mjs',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
const inside=(r,x,y)=>x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];
function spec(refs=[[3,3],[40,4],[40,33],[5,34],[17,8],[35,22]],map=([x,y])=>[x+dx,y+dy]) {
  return {size:[width,height],target,controls:[control],anchors:refs.map((p,i)=>({id:'anchor'+i,ref:p,take:map(p),
    use:i<refs.length-2?'fit':'check'}))};
}
function stills(drift=false) {
  function frame(moved) {
    const b=Buffer.alloc(3*width*height);
    for(let v=0;v<height;v++) for(let u=0;u<width;u++) {
      const x=u-(moved?dx:0),y=v-(moved?dy:0),p=3*(v*width+u),l=40+Math.max(0,x)+Math.max(0,y);
      const change=moved&&(inside(effect,x,y)||drift&&inside(control,x,y))?55:0;
      b.set([l+change,l+4,l+8],p);
    }
    return b;
  }
  return [frame(false),frame(true)];
}
function chunk(kind,b) {
  const block=Buffer.concat([Buffer.from(kind),b]),head=Buffer.alloc(4),tail=Buffer.alloc(4);
  head.writeUInt32BE(b.length);tail.writeUInt32BE(crc32(block));
  return Buffer.concat([head,block,tail]);
}
function png(bytes,gamma=null) {
  const h=Buffer.alloc(13),row=width*3,scan=Buffer.alloc((row+1)*height),g=Buffer.alloc(4);
  h.writeUInt32BE(width,0);h.writeUInt32BE(height,4);h[8]=8;h[9]=2;
  for(let y=0;y<height;y++) bytes.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  if(gamma!==null) g.writeUInt32BE(gamma);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),
    ...gamma!==null?[chunk('gAMA',g)]:[],chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const frac=(r)=>((r[2]-r[0])*(r[3]-r[1]));
test('off-target similarity registration and held-out landmarks isolate the actual target code change',()=>{
  const p=a.plan(spec());assert.equal(p.state,'aligned');
  assert.deepEqual(p.transform,[[1,0,2],[0,1,3]]);
  assert.ok(p.holdout.every(x=>x.state==='within'&&x.residualPx<.000001));
  const [ref,candidate]=stills(),r=a.compare(p,ref.toString('base64'),candidate.toString('base64'));
  assert.equal(r.state,'compared');
  assert.equal(r.controls[0].changedPixels,0);
  assert.equal(r.target.changedPixels,24);
  assert.equal(r.target.supported,frac(target));
  assert.equal(r.changedFraction,24/frac(target));
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.liveVerified,null);
  assert.equal(r.rasterIdentical,false);
});

test('subpixel verification samples pixel centers bilinearly, not a rounded displacement',()=>{
  const ref=Buffer.alloc(width*height*3),take=Buffer.alloc(ref.length);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const n=3*(y*width+x),l=20+2*x+2*y;
    ref.set([l,l+4,l+8],n);take.set([l-2,l+2,l+6],n);
  }
  const p=a.plan(spec(undefined,([x,y])=>[x+.5,y+.5]));
  const x=engine.evaluate(p,ref,take);
  assert.equal(x.report.target.changedPixels,0);
  assert.equal(x.report.target.meanMaxChannelDelta8,0);
  assert.equal(x.report.controls[0].meanMaxChannelDelta8,0);
});
test('affine mode verifies held-out shearing independently; a false witness or mirrored plane blocks',()=>{
  const warp=([x,y])=>[1.12*x+.09*y+3,.03*x+.94*y+1];
  const b={...spec(undefined,warp),candidateSize:[64,50],mode:'affine'};
  const r=a.plan(b);assert.equal(r.state,'aligned');
  assert.deepEqual(r.transform,[[1.12,.09,3],[.03,.94,1]]);
  assert.equal(a.plan({...b,mode:'similarity',fitTolPx:.25}).state,'blocked');
  b.anchors.at(-1).take[1]+=.8;
  const fail=a.plan(b);
  assert.equal(fail.state,'blocked');
  assert.match(fail.reason,/independent holdout/);
  const mirror={...spec(undefined,([x,y])=>[47-x,y+1]),mode:'affine'};
  assert.match(a.plan(mirror).reason,/warp flips/);
  const line=spec([[3,4],[12,4],[28,4],[41,4],[18,8],[35,8]]);
  assert.match(a.plan(line).reason,/weak off-target anchor/);
});
test('unverified pixels never count as quiet; crossing a control gate withholds target and file',()=>{
  const x=spec([[3,3],[27,4],[27,34],[5,34],[12,12],[18,6]]);
  const [r,t]=stills(),p=a.plan({...x,minCoverage:.6}),p2=a.plan(x);
  assert.equal(p.state,'aligned');
  const q=engine.evaluate(p,r,t,true);
  assert.equal(q.report.state,'compared');
  assert.ok(q.report.target.unsupported>0);
  assert.equal(q.report.target.changedPixels,24);
  assert.ok(q.report.changedFraction>24/frac(target));
  assert.ok(Buffer.isBuffer(q.image));
  const no=engine.evaluate(p2,r,t,true);
  assert.equal(no.report.state,'blocked');
  assert.equal(no.image,null);
  assert.equal(no.report.target.changedPixels,undefined);
  const [r1,t1]=stills(true);
  const drift=engine.evaluate(a.plan(spec()),r1,t1,true);
  assert.equal(drift.report.state,'blocked');
  assert.match(drift.report.reason,/control drift/);
  assert.equal(drift.report.target,undefined);
  assert.equal(drift.image,null);
});
test('poses, controls and thresholds are private once planned; malformed data cannot forge a pass',()=>{
  const [ref,candidate]=stills(),p=a.plan(spec());
  assert.throws(()=>engine.evaluate({...p},ref,candidate),/original aligned/);
  p.transform[0][2]=77;p.hull.length=0;
  assert.equal(engine.evaluate(p,ref,candidate).report.target.changedPixels,24);
  const x=spec();x.anchors[0].ref=[25,20];
  assert.throws(()=>a.plan(x),/measured target/);
  assert.throws(()=>a.compare(p,'xyz',candidate.toString('base64')),/canonical/);
  let count=0;
  assert.throws(()=>a.plan({...spec(),get threshold8(){count++;return 10;}}),/own values/);
  assert.equal(count,0);
});
test('real CLI reads both PNGs and emits real heatmap pixels; rejects drift or mismatched colour tags',{timeout:300000},t=>{
  const ff=spawnSync('ffmpeg',['-version']);
  if(ff.error?.code==='ENOENT') return t.skip('FFmpeg not installed');
  assert.equal(ff.status,0,ff.stderr?.toString());
  const d=mkdtempSync(join(tmpdir(),'auteur-takes-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const q=join(d,'check.json'),output=join(d,'delta.png'),missing=join(d,'missing.png');
  const aFile=join(d,'reference.png'),bFile=join(d,'candidate.png'),[r,b]=stills();
  writeFileSync(q,JSON.stringify({format:'auteur.registered-stills/1',referenceFile:'reference.png',candidateFile:'candidate.png',alignment:spec()}));
  writeFileSync(aFile,png(r));writeFileSync(bFile,png(b));
  const go=out=>spawnSync(process.execPath,[cli,'--spec',q,'--out',out],{encoding:'utf8'});
  const p=go(output);assert.equal(p.status,0,p.stderr||p.stdout);
  const result=JSON.parse(p.stdout),heat=readFileSync(output);
  assert.equal(result.heatmapSha256,sha(heat));
  assert.equal(result.target.changedPixels,24);
  const raw=spawnSync('ffmpeg',['-v','error','-i',output,'-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1']);
  assert.equal(raw.status,0,raw.stderr?.toString());
  assert.equal(raw.stdout.length,frac(target)*3);
  assert.equal([...Array(frac(target)).keys()].filter(i=>raw.stdout[3*i]===255).length,24);
  const over=go(output);assert.equal(over.status,1);assert.match(over.stderr,/EEXIST/);
  assert.deepEqual(readFileSync(output),heat);
  writeFileSync(bFile,png(stills(true)[1]));
  const drift=go(missing);assert.equal(drift.status,2,drift.stderr);
  assert.match(JSON.parse(drift.stdout).reason,/control drift/);
  assert.equal(existsSync(missing),false);
  writeFileSync(bFile,png(b,45455));
  const enc=go(missing);assert.equal(enc.status,2,enc.stderr);
  assert.match(JSON.parse(enc.stdout).reason,/metadata does not match/);
  assert.equal(existsSync(missing),false);
});
test('real disconnected MCP gates registered pixel comparisons with zero game requests',{timeout:300000},async t=>{
  const id='auteur-registered-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'takeAlign.compare'});
  assert.match(h.content[0].text,/pixel codes/);
  const [one,two]=stills().map(b=>b.toString('base64'));
  const r=await client.call('run',{code: `
      const p=takeAlign.plan(${JSON.stringify(spec())});
      const r=takeAlign.compare(p,${JSON.stringify(one)},${JSON.stringify(two)});
      return [p.state,r.state,r.target.changedPixels,r.controls[0].changedPixels,r.semanticVerdict];`});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);
  assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["aligned","compared",24,0,null\]/);
});
