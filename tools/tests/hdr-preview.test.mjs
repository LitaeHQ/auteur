import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { install } from '../../mcp/lang/modules/hdr_preview.mjs';
import { exportHdrPreview } from '../export/export-hdr-preview.mjs';

const api=install({GtaError:Error}).globals.hdrPreview;
const cli=fileURLToPath(new URL('../export/export-hdr-preview.mjs',import.meta.url));
const spec=()=>({format:'auteur.hdr-preview/1',peakNits:1000,diffuseNits:203,sdrDiffuseNits:72});
const near=(x,y,n)=>assert.ok(Math.abs(x-y)<n,x+' != '+y);
function pq(l) {
  if(!l)return 0;
  const p=(l*.0001)**.1593017578125;
  return Math.round(65535*((.8359375+18.8515625*p)/(1+18.6875*p))**78.84375);
}
const neutral=l=>[pq(l),pq(l),pq(l)];
const lin=c=>{const x=c/65535;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const l709=c=>100*(.21263900587151036*lin(c[0])+.715168678767756*lin(c[1])+.07219231536073371*lin(c[2]));

test('PQ black, HDR diffuse and peak are explicit; near-knee highlights stay ordered on a real 16-bit grid',()=>{
  const p=api.plan(spec()),steps=[0,5,50,100,202,203,204,300,500,700,990,1000];
  const r=api.swatches(p,steps.map(neutral));
  assert.equal(p.displayVerified,null);assert.equal(r.executed,false);
  assert.deepEqual(r.rows[0].outputCode16,[0,0,0]);
  near(r.rows[3].inputNits,100,.012);
  near(r.rows[3].outputNits,100*72/203,.007);
  near(r.rows[5].outputNits,72,.009);
  assert.ok(r.rows.at(-1).outputCode16[0]>=65534);
  assert.equal(r.rows.at(-1).abovePeak,false);
  assert.ok(r.rows.every((x,i)=>!i||x.outputCode16[0]>r.rows[i-1].outputCode16[0]));
  assert.ok(r.rows.every(x=>x.chromaScale===1&&new Set(x.outputCode16).size===1));
  assert.deepEqual(api.swatches(p,[neutral(1500)]).rows.map(x=>x.abovePeak),[true]);
});
test('gamut compression conserves luminance after quantization instead of clipping signed wide gamut channels',()=>{
  const p=api.plan(spec());
  const swatch=[[pq(750),0,0],[0,pq(750),0],[0,0,pq(750)],[pq(2000),0,0],[pq(120),pq(110),pq(115)]];
  const out=api.swatches(p,swatch).rows;
  assert.ok(out[0].chromaScale<.6&&out[1].chromaScale<.8&&out[2].chromaScale<.9);
  assert.equal(out[3].abovePeak,false); // color-component maxima are not luma peaks.
  assert.equal(out[4].chromaScale,1);
  for(const [i,row] of out.entries()){
    near(l709(row.outputCode16),row.outputNits,.002);
    assert.ok(row.outputCode16.every(x=>x>=0&&x<=65535));
    if(i<3)assert.equal(row.outputCode16.indexOf(Math.max(...row.outputCode16)),i);
  }
  p.anchors.diffuse[1]=0;
  assert.deepEqual(api.swatches(p,swatch).rows,out);
  assert.throws(()=>api.swatches({...p},swatch),/original/);
  assert.throws(()=>api.plan({...spec(),peakNits:300,diffuseNits:250,sdrDiffuseNits:45}),/concave shoulder/);
  assert.throws(()=>api.swatches(p,[[1,2,-1]]),/UINT16/);
});

function be(...n){const a=Buffer.alloc(4*n.length);n.forEach((v,i)=>a.writeUInt32BE(v,4*i));return a;}
const magic=Buffer.from('89504e470d0a1a0a','hex');
function chunk(k,bytes) {
  const b=Buffer.concat([Buffer.from(k,'ascii'),bytes]);
  let c=-1;
  for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^(-(c&1)&0xedb88320);}
  return Buffer.concat([be(bytes.length),b,be((~c)>>>0)]);
}
function pngFixture(w,h,samples,{tag=Buffer.of(9,16,0,1),extras=[],bit=16,trailing=Buffer.alloc(0)}={}) {
  const stride=w*6+1,rows=Buffer.alloc(stride*h),copy=Buffer.alloc(stride*h);
  samples.forEach((a,i)=>a.forEach((q,c)=>rows.writeUInt16BE(q,Math.floor(i/w)*stride+1+6*(i%w)+2*c)));
  for(let y=0;y<h;y++){
    const kind=y%5,pos=y*stride;copy[pos]=kind;
    for(let i=1;i<stride;i++){
      const left=i>6?rows[pos+i-6]:0,above=y?rows[pos+i-stride]:0,ul=i>6&&y?rows[pos+i-stride-6]:0;
      const t=left+above-ul;
      const pred=[0,left,above,Math.floor((left+above)/2),
        [left,above,ul].map((x,i)=>({x,i,n:Math.abs(t-x)})).sort((a,b)=>a.n-b.n||a.i-b.i)[0].x][kind];
      copy[pos+i]=rows[pos+i]-pred;
    }
  }
  const payload=Buffer.concat([deflateSync(copy),trailing]),n=Math.floor(payload.length/2);
  return Buffer.concat([magic,chunk('IHDR',Buffer.concat([be(w,h),Buffer.of(bit,2,0,0,0)])),
    ...(tag?[chunk('cICP',tag)]:[]),...extras,chunk('IDAT',payload.subarray(0,n)),chunk('IDAT',payload.subarray(n)),chunk('IEND',Buffer.alloc(0))]);
}
const lumas=[0,50,150,203,403,650,850,985];
const samples=(w,h)=>Array.from({length:w*h},(_,i)=>
  i%4===0?[pq(750),0,0]:i%4===1?[0,pq(981),pq(788)]:neutral(lumas[(i*3)%8]));
function chunkTypes(data) {
  const fields={};for(let at=8;at<data.length;){
    const len=data.readUInt32BE(at),k=data.toString('ascii',at+4,at+8);
    fields[k]=data.subarray(at+8,at+8+len);at+=12+len;
  }return fields;
}

test('format and provenance gates reject HLG, unspecified or conflicting tags, animated frames, malformed CRC and 8-bit',()=>{
  const arr=samples(8,5);
  for(const opts of [{tag:null},{tag:Buffer.of(9,18,0,1)},{tag:Buffer.of(9,16,0,0)}]){
    assert.throws(()=>exportHdrPreview(pngFixture(8,5,arr,opts),spec()),/BT.2100 PQ/);
  }
  assert.throws(()=>exportHdrPreview(pngFixture(8,5,arr,{extras:[chunk('sRGB',Buffer.of(0))]}),spec()),/alternate color/);
  assert.throws(()=>exportHdrPreview(pngFixture(8,5,arr,{extras:[chunk('acTL',be(1,1))]}),spec()),/animation/);
  assert.throws(()=>exportHdrPreview(pngFixture(8,5,arr,{bit:8}),spec()),/16-bit/);
  assert.throws(()=>exportHdrPreview(pngFixture(8,5,arr,{trailing:Buffer.of(1,2,3)}),spec()),/extra zlib data/);
  const x=pngFixture(8,5,arr);x[42]^=1;
  assert.throws(()=>exportHdrPreview(x,spec()),/CRC/);
});

test('withholds output unless highlighted exceptions are explicitly within the allowed budget',()=>{
  const t=samples(8,5);t[0]=neutral(1700);
  const input=pngFixture(8,5,t),q=exportHdrPreview(input,spec());
  assert.equal(q.data,null);assert.equal(q.report.reason,'above-peak-budget-exceeded');
  assert.equal(q.report.report.abovePeakPixels,1);
  assert.equal(q.report.report.abovePeakPercent,2.5);
  assert.ok(q.report.report.peakInputLumaNits>1699);
  const q2=exportHdrPreview(input,{...spec(),maxAbovePeakPercent:2.5});
  assert.equal(q2.report.state,'encoded');
  assert.equal(q2.report.report.abovePeakPixels,1);
  assert.ok(q2.report.report.minChromaScale<.6);
  assert.equal(q2.report.sha256Source,createHash('sha256').update(input).digest('hex'));
});

test('CLI makes real 16-bit tagged SDR PNG with all five source row filters; external FFmpeg reads exact output codes',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-hdr-preview-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const src=join(dir,'hdr.png'),dst=join(dir,'sdr.png'),config=join(dir,'config.json'),failed=join(dir,'refused.png');
  const w=8,h=5,rows=samples(w,h);
  const run=o=>spawnSync(process.execPath,[cli,'--in',src,'--spec',config,'--out',o],{encoding:'utf8'});
  writeFileSync(config,JSON.stringify(spec()));
  const too=rows.slice();too[4]=neutral(1200);
  writeFileSync(src,pngFixture(w,h,too));
  const no=run(failed);assert.equal(no.status,2,no.stderr);assert.ok(!existsSync(failed));
  writeFileSync(src,pngFixture(w,h,rows));
  const ok=run(dst);assert.equal(ok.status,0,ok.stderr+ok.stdout);
  const out=readFileSync(dst),report=JSON.parse(ok.stdout);
  assert.equal(report.sha256,createHash('sha256').update(out).digest('hex'));
  const d=chunkTypes(out);
  assert.equal(d.IHDR[8],16);assert.equal(d.IHDR[9],2);assert.equal(d.sRGB[0],0);
  assert.deepEqual(d.gAMA,be(45455));assert.ok(d.cHRM&&!d.cICP);
  const retry=run(dst);assert.equal(retry.status,1,retry.stderr);assert.match(retry.stderr,/EEXIST/);
  assert.deepEqual(readFileSync(dst),out);
  const res=spawnSync('ffmpeg',['-v','error','-i',dst,'-frames:v','1','-pix_fmt','rgb48be','-f','rawvideo','-'],{timeout:300000});
  if(res.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; CLI, data header and color math tested');
  assert.equal(res.status,0,String(res.stderr));assert.equal(res.stdout.length,6*w*h);
  const p=api.plan(spec());
  const encoded=rows.flatMap((row,i)=>api.swatches(p,[row]).rows[0].outputCode16);
  encoded.forEach((v,i)=>assert.equal(res.stdout.readUInt16BE(2*i),v));
  const outside=spawnSync('ffprobe',['-v','error','-show_entries','stream=width,height,pix_fmt,color_transfer,color_primaries','-of','json',dst],{encoding:'utf8'});
  if(outside.error?.code!=='ENOENT'){
    assert.equal(outside.status,0,outside.stderr);
    const x=JSON.parse(outside.stdout).streams[0];assert.equal(x.pix_fmt,'rgb48be');
    assert.equal(x.color_transfer,'iec61966-2-1');
    assert.deepEqual([x.width,x.height],[w,h]);
  }
});

test('real disconnected MCP discovers HDR finishing, reports mapped swatch and uses no game requests',{timeout:300000},async t=>{
  const id='auteur-hdr-preview-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'hdrPreview.plan'})).content[0].text,/technical viewing transform/);
  const r=await client.call('run',{code:'const p=hdrPreview.plan('+JSON.stringify(spec())+');const v=hdrPreview.swatches(p,'+
    JSON.stringify([neutral(203)])+');return [p.state,v.state,Math.round(v.rows[0].outputNits),v.rows[0].abovePeak,v.displayVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned","modeled",72,false,null\]/);
});
