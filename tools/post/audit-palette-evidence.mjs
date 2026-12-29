#!/usr/bin/env node
// Review-only CLI. Explicit input files, no directory scan and no writes.
import { open } from 'node:fs/promises';
import { auditPaletteEvidence,IMAGE_ORDER } from '../lib/palette-evidence-audit.mjs';

async function read(path,max){
  const f=await open(path,'r');
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>max)throw Error('An input is not a regular file within its size limit');
    const data=Buffer.alloc(stat.size+1);
    let at=0;
    while(at<data.length){
      const {bytesRead}=await f.read(data,at,data.length-at,null);
      if(!bytesRead)break;
      at+=bytesRead;
    }
    const after=await f.stat();
    if(at!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw Error('An input changed during reading');
    return data.subarray(0,at);
  }finally{await f.close();}
}

try{
  const args=process.argv.slice(2);
  if(![2,5].includes(args.length))throw Error('usage: node tools/post/audit-palette-evidence.mjs FULL_SHA evidence.json [before.jpg applied.jpg restored.jpg]');
  const [revision,input,...jpg]=args;
  if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Supply the independently approved full SHA');
  let bundle;
  try { bundle=JSON.parse((await read(input,256*1024)).toString('utf8')); }
  catch{throw Error('Could not read the bounded palette evidence JSON');}
  const images=[];
  for(const [i,path] of jpg.entries()){
    try{images.push({stage:IMAGE_ORDER[i],bytes:await read(path,24*1024*1024)});}
    catch{throw Error('Could not read bounded JPEG input for '+IMAGE_ORDER[i]);}
  }
  const audit=auditPaletteEvidence(bundle,{revision,images});
  console.log(JSON.stringify(audit));
  if(!audit.consistent)process.exitCode=1;
}catch(e){
  console.error('Palette evidence audit: '+(e?.message??'invalid input'));
  process.exitCode=2;
}
