#!/usr/bin/env node
// Compare local controlled RGB8 PNG stills and write only the diagnostic heatmap.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { install as makeAlign } from '../../mcp/lang/modules/take_align.mjs';

const max=8*1024*1024,sig=Buffer.from('89504e470d0a1a0a','hex');
const check=(ok,message)=>{if(!ok) throw new Error('compare stills: '+message);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const colors=new Set(['sRGB','gAMA','cHRM','iCCP','cICP','mDCV','cLLI']);
export function pngInfo(bytes,dim) {
  check(Buffer.isBuffer(bytes)&&bytes.length>=45&&bytes.length<=max&&bytes.subarray(0,8).equals(sig),'require a bounded still PNG');
  let i=8,header=false,ended=false,content=false;
  const tags={};
  while(i+12<=bytes.length) {
    const n=bytes.readUInt32BE(i),end=i+n+8,k=bytes.toString('ascii',i+4,i+8),p=bytes.subarray(i+8,end);
    check(end+4<=bytes.length&&crc32(bytes.subarray(i+4,end))===bytes.readUInt32BE(end),'invalid PNG chunk length or CRC');
    if(k==='IHDR') {
      check(!header&&i===8&&n===13&&p.readUInt32BE(0)===dim[0]&&p.readUInt32BE(4)===dim[1]&&
        p[8]===8&&p[9]===2&&p[10]===0&&p[11]===0&&p[12]===0,
        'require declared dimensions and an RGB8, non-interlaced still');
      header=true;
    } else if(k==='IDAT') content=true;
    else if(k==='IEND') {
      check(n===0&&end+4===bytes.length,'unexpected trailing PNG data');
      ended=true;
    } else {
      check(!['tRNS','acTL','fcTL','fdAT','eXIf'].includes(k),'alpha, animation and EXIF orientation are unsupported');
      if(colors.has(k)) {
        check(!content&&!Object.hasOwn(tags,k),'duplicate or misordered PNG colour metadata');
        tags[k]=sha(p);
      }
    }
    i=end+4;
  }
  check(header&&content&&ended,'incomplete supplied PNG');
  return Object.entries(tags).sort(([a],[b])=>a<b?-1:a>b?1:0);
}
function rgb(bytes,[w,h]) {
  const x=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','pipe','-f','png_pipe',
    '-noautorotate','-i','pipe:0','-map','0:v:0','-frames:v','1','-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],
  {input:bytes,maxBuffer:w*h*3+1024,timeout:300000,windowsHide:true});
  check(!x.error&&x.status===0&&x.stdout.length===w*h*3,
    'PNG decoder did not produce the declared RGB24 raster: '+String(x.error??x.stderr??'').trim().slice(0,600));
  return x.stdout;
}
function simple(s) {return typeof s==='string'&&s.length<=160&&s.split('/').every(p=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(p)&&!p.endsWith('.'))&&/\.png$/i.test(s);}
function inside(root,path) {
  const rel=relative(root,path);
  return rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel);
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/post/compare-take-stills.mjs --spec comparison.json --out delta.png');
  const spec=realpathSync(args[1]),root=dirname(spec),f=statSync(spec),out=resolve(args[3]);
  check(f.isFile()&&f.size>0&&f.size<=256*1024,'spec must be a bounded JSON file');
  check(/\.png$/i.test(out),'output needs .png extension');
  const d=JSON.parse(readFileSync(spec,'utf8'));
  check(d!==null&&typeof d==='object'&&Object.keys(d).every(k=>['format','referenceFile','candidateFile','alignment'].includes(k))&&
    d.format==='auteur.registered-stills/1'&&simple(d.referenceFile)&&simple(d.candidateFile),'use the authored spec and simple local PNG paths');
  const engine=makeAlign({GtaError:Error}),plan=engine.globals.takeAlign.plan(d.alignment);
  if(plan.state!=='aligned') {process.exitCode=2;return plan;}
  const paths=[d.referenceFile,d.candidateFile].map(x=>realpathSync(resolve(root,x)));
  check(paths[0]!==paths[1],'choose separately supplied local stills');
  const [a,b]=paths.map(x=>{
    const f=statSync(x);
    check(inside(root,x)&&f.isFile()&&f.size<=max,'source PNG must be a bounded file inside the spec directory');
    return readFileSync(x);
  });
  const aTag=pngInfo(a,plan.size),bTag=pngInfo(b,plan.candidateSize);
  if(JSON.stringify(aTag)!==JSON.stringify(bTag)) {
    process.exitCode=2;
    return {state:'blocked',reason:'supplied PNG colour metadata does not match',semanticVerdict:null};
  }
  const x=engine.evaluate(plan,rgb(a,plan.size),rgb(b,plan.candidateSize),true);
  const base={...x.report,registration:{transform:plan.transform,fit:plan.fit,holdout:plan.holdout},
    referenceSha256:sha(a),candidateSha256:sha(b),colourTagMatch:true};
  if(!x.image) {process.exitCode=2;return base;}
  writeFileSync(out,x.image,{flag:'wx'});
  return {...base,heatmapSha256:sha(x.image)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {process.stdout.write(JSON.stringify(main(process.argv.slice(2)),null,2)+'\n');}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
