#!/usr/bin/env node
// Package an authored APNG preview and a supplied stereo PCM WAV as an
// offline variable-frame-rate MOV. No playback, encoder or game dependency.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32,inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const timescale=50000;
const png=Buffer.from('89504e470d0a1a0a','hex');
const maxInput=8*1024*1024, limits='Supplied proxy pixels and PCM only. No actual footage, audible mix quality, captured synchronization, game runtime or target-player compatibility established.';
const format='auteur.proxy-mov/1';
const need=(ok,why)=>{if(!ok) throw new Error('mux proxy: '+why);};
const int=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;

export function decodeProxyAPNG(bytes) {
  need(Buffer.isBuffer(bytes)&&int(bytes.length,80,maxInput)&&bytes.subarray(0,8).equals(png),'proxy must be a bounded PNG');
  let w=0,h=0,announced=0,sequence=0,marked=false,ended=false,active=null;
  const compressed=[];
  for(let i=8;i<bytes.length;) {
    need(i+12<=bytes.length,'broken PNG chunk framing');
    const size=bytes.readUInt32BE(i),kind=bytes.toString('ascii',i+4,i+8),end=i+8+size;
    need(end+4<=bytes.length&&crc32(bytes.subarray(i+4,end))===bytes.readUInt32BE(end),'invalid PNG chunk length or CRC');
    const p=bytes.subarray(i+8,end);
    if(kind==='IHDR') {
      need(i===8&&size===13,'PNG requires its single initial header');
      w=p.readUInt32BE(0);h=p.readUInt32BE(4);
      need(int(w,96,264)&&int(h,64,180)&&p[8]===8&&p[9]===2&&p[10]===0&&p[11]===0&&p[12]===0,
        'require RGB8 noninterlaced authored proxy dimensions');
    } else if(kind==='tEXt') {
      need(!active&&!marked&&p.toString()==='Comment\x00AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE',
        'missing the supported authored proxy marker');
      marked=true;
    } else if(kind==='acTL') {
      need(w>0&&!announced&&!active&&size===8,'misordered or duplicate animation control');
      announced=p.readUInt32BE(0);
      need(int(announced,1,60)&&p.readUInt32BE(4)===1,'expected 1..60 authored frames and a single presentation');
    } else if(kind==='fcTL') {
      need(size===26&&announced>0&&marked&&(!active||active.parts.length>0)&&compressed.length<announced&&
        p.readUInt32BE(0)===sequence++,'bad APNG frame control or sequence');
      need(p.readUInt32BE(4)===w&&p.readUInt32BE(8)===h&&p.readUInt32BE(12)===0&&p.readUInt32BE(16)===0&&p[24]===0&&p[25]===0,
        'require an entire opaque proxy canvas per frame');
      const ticks=p.readUInt16BE(20);
      need(p.readUInt16BE(22)===timescale&&int(ticks,1,65535),'require positive Auteur 50 kHz frame delays');
      active={ticks,parts:[]};compressed.push(active);
    } else if(kind==='IDAT') {
      need(active&&compressed.length===1&&size>0,'PNG first-frame data is missing or out of order');
      active.parts.push(p);
    } else if(kind==='fdAT') {
      need(active&&compressed.length>1&&size>4&&p.readUInt32BE(0)===sequence++,'invalid later PNG frame data or sequence');
      active.parts.push(p.subarray(4));
    } else if(kind==='IEND') {
      need(size===0&&end+4===bytes.length,'unexpected trailing PNG data');
      ended=true;
    } else need(false,'unsupported PNG chunk '+kind);
    i=end+4;
  }
  need(ended&&marked&&announced===compressed.length&&announced>0&&active.parts.length>0,
    'complete authored animated proxy required, not the static contact strip');
  const durationTicks=compressed.reduce((a,x)=>a+x.ticks,0);
  need(int(durationTicks,1,6*timescale),'preview must have positive duration at most six seconds');
  const row=3*w+1,bound=row*h;
  const frames=compressed.map(c=>{
    const scan=inflateSync(Buffer.concat(c.parts),{maxOutputLength:bound});
    need(scan.length===bound,'invalid decoded proxy frame size');
    const rgb=Buffer.alloc(3*w*h);
    for(let y=0;y<h;y++) {
      need(scan[y*row]===0,'unexpected authored proxy PNG row filter');
      scan.copy(rgb,y*w*3,y*row+1,(y+1)*row);
    }
    return {ticks:c.ticks,rgb};
  });
  return {w,h,frames,durationTicks};
}

export function decodeStereoPCM16(bytes) {
  need(Buffer.isBuffer(bytes)&&int(bytes.length,44,maxInput)&&bytes.toString('ascii',0,4)==='RIFF'&&
    bytes.toString('ascii',8,12)==='WAVE'&&bytes.readUInt32LE(4)===bytes.length-8,'require bounded exact RIFF/WAVE length');
  let fmt=null,pcm=null,i=12;
  for(;i+8<=bytes.length;) {
    const n=bytes.readUInt32LE(i+4),k=bytes.toString('ascii',i,i+4),end=i+8+n;
    need(end+(n&1)<=bytes.length,'invalid WAV chunk size');
    if(k==='fmt ') {
      need(fmt===null&&n===16,'require one classic PCM format block');
      fmt=bytes.subarray(i+8,end);
    }
    if(k==='data') {
      need(pcm===null&&n>0&&n%4===0,'require one stereo PCM payload');
      pcm=bytes.subarray(i+8,end);
    }
    i=end+(n&1);
  }
  need(i===bytes.length&&fmt&&pcm,'missing PCM format or samples');
  const rate=fmt.readUInt32LE(4);
  need(fmt.readUInt16LE(0)===1&&fmt.readUInt16LE(2)===2&&[24000,32000,44100,48000].includes(rate)&&
    fmt.readUInt32LE(8)===rate*4&&fmt.readUInt16LE(12)===4&&fmt.readUInt16LE(14)===16,
    'require stereo signed 16-bit PCM at 24000/32000/44100/48000 Hz');
  return {rate,pcm,frames:pcm.length/4};
}

function atom(type,...parts) {
  const size=parts.reduce((s,p)=>s+p.length,8),head=Buffer.alloc(8);
  head.writeUInt32BE(size);
  head.write(type,4,4,'ascii');
  return Buffer.concat([head,...parts],size);
}
function U(...ints) {
  const b=Buffer.alloc(ints.length*4);
  ints.forEach((v,i)=>b.writeUInt32BE(v,4*i));
  return b;
}
const ident=()=>U(0x10000,0,0,0,0x10000,0,0,0,0x40000000);
function movieHeader(durationTicks) {
  const b=Buffer.alloc(100);
  b.writeUInt32BE(timescale,12);b.writeUInt32BE(durationTicks,16);
  b.writeUInt32BE(0x10000,20);b.writeUInt16BE(0x100,24);
  ident().copy(b,36);b.writeUInt32BE(3,96);
  return atom('mvhd',b);
}
function trackHeader(id,dt,w,h,audio) {
  const b=Buffer.alloc(84);
  b.writeUInt32BE(7,0);b.writeUInt32BE(id,12);b.writeUInt32BE(dt,20);
  if(audio) b.writeUInt16BE(0x100,36);
  ident().copy(b,40);b.writeUInt32BE(w*65536,76);b.writeUInt32BE(h*65536,80);
  return atom('tkhd',b);
}
function mediaHeader(scale,dur) {
  const b=Buffer.alloc(24);
  b.writeUInt32BE(scale,12);b.writeUInt32BE(dur,16);
  return atom('mdhd',b);
}
function handler(kind,label) {
  const name=Buffer.from(label),b=Buffer.alloc(25+name.length);
  b.write('mhlr',4);b.write(kind,8);b[24]=name.length;name.copy(b,25);
  return atom('hdlr',b);
}
function imageEntry(w,h) {
  const b=Buffer.alloc(78),tag=Buffer.from('Proxy RGB');
  b.writeUInt16BE(1,6);b.writeUInt16BE(w,24);b.writeUInt16BE(h,26);
  b.writeUInt32BE(72*65536,28);b.writeUInt32BE(72*65536,32);
  b.writeUInt16BE(1,40);b[42]=tag.length;tag.copy(b,43);
  b.writeUInt16BE(24,74);b.writeInt16BE(-1,76);
  return atom('raw ',b);
}
function soundEntry(rate) {
  const b=Buffer.alloc(28);
  b.writeUInt16BE(1,6);b.writeUInt16BE(2,16);b.writeUInt16BE(16,18);
  b.writeUInt32BE(rate*65536,24);
  return atom('sowt',b);
}
function timing(durations) {
  const runs=[];
  for(const d of durations) {
    if(runs.at(-1)?.[1]===d) runs.at(-1)[0]++;
    else runs.push([1,d]);
  }
  return runs;
}
function sampleTable({entry,durations,sampleSize,sampleCount,chunkOffsets,chunkSamples}) {
  const runs=[];
  for(const [i,count] of chunkSamples.entries()) if(runs.at(-1)?.[1]!==count) runs.push([i+1,count,1]);
  return atom('stbl',
    atom('stsd',U(0,1),entry),
    atom('stts',U(0,durations.length,...durations.flat())),
    atom('stsc',U(0,runs.length,...runs.flat())),
    atom('stsz',U(0,sampleSize,sampleCount)),
    atom('stco',U(0,chunkOffsets.length,...chunkOffsets)));
}
const dinf=()=>atom('dinf',atom('dref',U(0,1),atom('url ',U(1))));
function track({id,w=0,h=0,time,durationTicks,dur,audio,...table}) {
  return atom('trak',trackHeader(id,durationTicks,w,h,audio),
    atom('mdia',mediaHeader(time,dur),handler(audio?'soun':'vide',audio?'Supplied PCM':'Offline Proxy'),
      atom('minf',audio?atom('smhd',U(0,0)):atom('vmhd',U(1,0,0)),dinf(),sampleTable(table))));
}

export function muxProxyPreview(video,wav,options={}) {
  need(options&&typeof options==='object'&&Object.keys(options).every(k=>k==='audioStartFrame'),'unknown mux options');
  const v=decodeProxyAPNG(video),a=decodeStereoPCM16(wav),explicit=Object.hasOwn(options,'audioStartFrame');
  const offset=explicit?options.audioStartFrame:0;
  need(int(offset,0,a.frames),'audioStartFrame needs a valid whole source sample frame');
  const exact=v.durationTicks*a.rate/timescale, count=Math.round(exact);
  need(count>0&&count+offset<=a.frames,'not enough PCM to fill the authored proxy interval; no silence was inserted');
  need(explicit||count===a.frames,'WAV duration differs from proxy interval; select an explicit audioStartFrame to trim');
  const ftyp=atom('ftyp',Buffer.from('qt  '),U(0),Buffer.from('qt  ')),pieces=[];
  const videoOffsets=[],audioOffsets=[],audioCounts=[];
  let file=ftyp.length+8,t=0,last=0;
  for(const x of v.frames) {
    videoOffsets.push(file);pieces.push(x.rgb);file+=x.rgb.length;
    t+=x.ticks;
    const split=Math.round(t*a.rate/timescale);
    if(split>last) {
      const samples=a.pcm.subarray(4*(offset+last),4*(offset+split));
      audioOffsets.push(file);audioCounts.push(split-last);pieces.push(samples);file+=samples.length;
    }
    last=split;
  }
  need(last===count&&audioCounts.length>0,'internal audio clock mismatch');
  const audioDurationTicks=Math.round(count*timescale/a.rate);
  const pictures=track({id:1,w:v.w,h:v.h,time:timescale,durationTicks:v.durationTicks,dur:v.durationTicks,audio:false,
    entry:imageEntry(v.w,v.h),durations:timing(v.frames.map(f=>f.ticks)),
    sampleSize:v.w*v.h*3,sampleCount:v.frames.length,chunkOffsets:videoOffsets,chunkSamples:v.frames.map(()=>1)});
  const sound=track({id:2,time:a.rate,durationTicks:audioDurationTicks,dur:count,audio:true,
    entry:soundEntry(a.rate),durations:[[count,1]],sampleSize:4,sampleCount:count,chunkOffsets:audioOffsets,chunkSamples:audioCounts});
  const moov=atom('moov',movieHeader(Math.max(v.durationTicks,audioDurationTicks)),pictures,sound);
  const mov=Buffer.concat([ftyp,atom('mdat',...pieces),moov]);
  const report={state:'muxed',format,source:'supplied-proxy-and-pcm',gameVerified:null,viewerVerified:null,
    video:{width:v.w,height:v.h,frames:v.frames.length,timebaseHz:timescale,ticks:v.durationTicks,
      encodedFrameDurations:v.frames.map(f=>f.ticks)},
    audio:{sampleRate:a.rate,channels:2,startFrame:offset,frames:count,before:offset,after:a.frames-offset-count,
      endDifferenceSamples:+(count-exact).toFixed(7),explicitTrim:explicit},
    bytes:mov.length,sha256:createHash('sha256').update(mov).digest('hex'),limits};
  return {mov,report};
}

function load(path) {
  const f=statSync(path);
  need(f.isFile()&&int(f.size,44,maxInput),'source must be a bounded regular file');
  return readFileSync(path);
}
function main(args) {
  need((args.length===6||args.length===8)&&args[0]==='--video'&&args[2]==='--audio'&&args[4]==='--out',
    'usage: node tools/post/mux-proxy-preview.mjs --video animatic.png --audio foley.wav --out draft.mov [--audio-start-frame 0]');
  const out=resolve(args[5]),opts={};
  need(/\.mov$/i.test(out),'output needs .mov extension');
  if(args.length===8) {
    need(args[6]==='--audio-start-frame'&&/^\d{1,8}$/.test(args[7]),'audio start must be an explicit nonnegative sample frame');
    opts.audioStartFrame=Number(args[7]);
  }
  const r=muxProxyPreview(load(args[1]),load(args[3]),opts);
  writeFileSync(out,r.mov,{flag:'wx'});
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
