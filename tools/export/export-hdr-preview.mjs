#!/usr/bin/env node
// Convert one local, explicitly tagged 16-bit PQ RGB PNG into a tagged 16-bit sRGB still.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { deflateSync,inflateSync } from 'node:zlib';
import { install } from '../../mcp/lang/modules/hdr_preview.mjs';

const must=(ok,why)=>{if(!ok)throw new Error('HDR preview: '+why);};
const maxBytes=72*1024*1024,pngMagic=Buffer.from('89504e470d0a1a0a','hex'),pqTag=Buffer.of(9,16,0,1);
const capPixels=8847360;
const crcTable=Uint32Array.from({length:256},(_,c)=>{
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c>>>0;
});
function crc(b,start=0,end=b.length) {
  let c=0xffffffff;
  for(let i=start;i<end;i++)c=crcTable[(c^b[i])&255]^(c>>>8);
  return (c^0xffffffff)>>>0;
}
function u32(...n) {
  const b=Buffer.alloc(n.length*4);
  n.forEach((v,i)=>b.writeUInt32BE(v,i*4));return b;
}
function pack(name,data) {
  const body=Buffer.concat([Buffer.from(name,'ascii'),data]);
  return Buffer.concat([u32(data.length),body,u32(crc(body))]);
}
function paeth(a,b,c) {
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);
  return x<=y&&x<=z?a:y<=z?b:c;
}
function pngRead(data) {
  must(Buffer.isBuffer(data)&&data.length>=53&&data.length<=maxBytes&&data.subarray(0,8).equals(pngMagic),'need bounded PNG input');
  let i=8,w,h,tag=false,closing=false,done=false,seenChunks=0;
  const pixels=[];
  while(i<data.length){
    must(i+12<=data.length&&++seenChunks<=4096,'invalid PNG chunk envelope');
    const n=data.readUInt32BE(i),k=data.toString('latin1',i+4,i+8),p=i+8,q=p+n;
    must(q+4<=data.length&&/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(k),'invalid PNG chunk bounds/type');
    must(crc(data,i+4,q)===data.readUInt32BE(q),'PNG CRC mismatch in '+k);
    const v=data.subarray(p,q);
    if(k==='IHDR'){
      must(i===8&&n===13,'invalid IHDR order/size');
      w=v.readUInt32BE(0);h=v.readUInt32BE(4);
      must(w>=1&&h>=1&&w<=4096&&h<=4096&&w*h<=capPixels,'image dimensions exceed bounded preview scope');
      must(v[8]===16&&v[9]===2&&v[10]===0&&v[11]===0&&v[12]===0,'need opaque RGB, 16-bit, non-interlaced PNG');
    }else{
      must(w&&h,'missing IHDR');
      if(k!=='IDAT'&&pixels.length)closing=true;
      if(k==='cICP'){
        must(!tag&&!pixels.length&&v.equals(pqTag),'need exactly one full-range RGB BT.2100 PQ cICP tag (9,16,0,1) before IDAT');
        tag=true;
      }else if(k==='IDAT'){
        must(tag&&!closing,'full-range BT.2100 PQ tag must precede contiguous PNG data');
        pixels.push(v);
      }else if(k==='IEND'){
        must(n===0&&pixels.length>0&&q+4===data.length,'invalid IEND or trailing data');
        done=true;break;
      }else {
        must(k[0]===k[0].toLowerCase(),'unsupported critical PNG chunk '+k);
        must(!['acTL','fcTL','fdAT','tRNS','sRGB','iCCP','gAMA','cHRM','eXIf'].includes(k),
          'unexpected animation, transparency, orientation or alternate color encoding: '+k);
      }
    }
    i=q+4;
  }
  must(done&&tag,'missing complete tagged PQ image');
  const rowBytes=6*w,span=1+rowBytes,compressed=Buffer.concat(pixels),size=span*h;
  const {buffer:raw,engine}=inflateSync(compressed,{info:true,maxOutputLength:size});
  must(raw.length===size&&engine.bytesWritten===compressed.length,'invalid PNG scanline length or extra zlib data');
  for(let y=0;y<h;y++){
    const row=span*y,method=raw[row];
    must(method<=4,'invalid PNG filter');
    if(!method)continue;
    for(let i=1;i<span;i++){
      const left=i>6?raw[row+i-6]:0,above=y?raw[row+i-span]:0,across=i>6&&y?raw[row+i-span-6]:0;
      const predictor=method===1?left:method===2?above:method===3?(left+above)>>1:paeth(left,above,across);
      raw[row+i]=(raw[row+i]+predictor)&255;
    }
  }
  return {w,h,raw,span};
}
function pngWrite(w,h,bytes) {
  const span=1+6*w;
  for(let y=0;y<h;y++){
    const off=y*span;
    bytes[off]=1;
    for(let i=span-1;i>6;i--)bytes[off+i]=(bytes[off+i]-bytes[off+i-6])&255;
  }
  return Buffer.concat([pngMagic,pack('IHDR',Buffer.concat([u32(w,h),Buffer.of(16,2,0,0,0)])),
    pack('sRGB',Buffer.of(0)),pack('gAMA',u32(45455)),pack('cHRM',u32(31270,32900,64000,33000,30000,60000,15000,6000)),
    pack('IDAT',deflateSync(bytes,{level:4})),pack('IEND',Buffer.alloc(0))]);
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const round=(x,p=6)=>+x.toFixed(p)||0;
export function exportHdrPreview(input,spec) {
  const host=install({GtaError:Error}),plan=host.globals.hdrPreview.plan(spec),q=host.sampler(plan);
  const {w,h,raw,span}=pngRead(input),total=w*h;
  let peak=0,componentPeak=0,minChroma=1,compressed=0,above=0,sum=0;
  for(let y=0;y<h;y++)for(let i=span*y+1,start=i;i<start+6*w;i+=6){
    const p=q.pixel(raw.readUInt16BE(i),raw.readUInt16BE(i+2),raw.readUInt16BE(i+4));
    peak=Math.max(peak,p.y);componentPeak=Math.max(componentPeak,p.max);minChroma=Math.min(minChroma,p.a);
    if(p.y>q.aboveNits)above++;
    if(p.a<1-1e-10)compressed++;
    sum+=p.outY;
    raw.writeUInt16BE(p.r,i);raw.writeUInt16BE(p.g,i+2);raw.writeUInt16BE(p.b,i+4);
  }
  const percent=100*above/total,report={...plan,imageSize:[w,h],sha256Source:sha(input),
    report:{peakInputLumaNits:round(peak),peakInputComponentNits:round(componentPeak),targetMeanNits:round(100*sum/total),
      abovePeakPixels:above,abovePeakPercent:round(percent),compressedPixels:compressed,minChromaScale:round(minChroma)}};
  if(percent>q.maxAbovePeakPercent)return {data:null,report:{...report,state:'blocked',reason:'above-peak-budget-exceeded'}};
  const data=pngWrite(w,h,raw);
  return {data,report:{...report,state:'encoded',sha256:sha(data),bytes:data.length}};
}

function main(args) {
  must(args.length===6&&args[0]==='--in'&&args[2]==='--spec'&&args[4]==='--out',
    'usage: node tools/export/export-hdr-preview.mjs --in tagged-pq.png --spec preview.json --out sdr-preview.png');
  const src=statSync(args[1]),spec=statSync(args[3]),out=resolve(args[5]);
  must(src.isFile()&&src.size>0&&src.size<=maxBytes&&/\.png$/i.test(out),'need bounded input and a .png output');
  must(spec.isFile()&&spec.size>0&&spec.size<=65536,'need a bounded JSON specification');
  const x=exportHdrPreview(readFileSync(args[1]),JSON.parse(readFileSync(args[3],'utf8')));
  if(x.data)writeFileSync(out,x.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
