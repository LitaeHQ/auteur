#!/usr/bin/env node
import {constants} from 'node:fs';
import {mkdir,lstat,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/scenic_volume.mjs';

const cap=4_000_000;
const digest=b=>createHash('sha256').update(b).digest('hex');
const filename=a=>a.id==='mesh'?'mesh.obj':'section-'+a.id+'.svg';
async function read(path,max=cap){
  const before=await lstat(path);
  if(!before.isFile()||before.size>max)throw Error('need a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>max)throw Error('need a bounded ordinary input file');
    const buf=Buffer.alloc(max+1);
    let cursor=0;
    while(cursor<buf.length){
      const {bytesRead}=await f.read(buf,cursor,buf.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>max)throw Error('asset exceeds byte limit');
    return buf.subarray(0,cursor);
  }finally{await f.close();}
}
const json=async path=>JSON.parse((await read(path,200_000)).toString('utf8'));
try{
  const args=process.argv.slice(2),[op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))throw Error('usage: node tools/export/export-scenic-volume.mjs plan|check BRIEF.json FOLDER');
  if(op==='check'&&!(await lstat(out)).isDirectory())throw Error('expected an ordinary ScenicVolume output folder');
  const b=await json(path);
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['spec','witnesses'].includes(k)))throw Error('brief must contain spec and optional witnesses');
  const I=install({GtaError:Error}),U=I.globals.scenicVolume,options={witnesses:b.witnesses??[]};
  const r=op==='plan'?U.plan(b.spec,options):U.check(b.spec,await json(join(out,'manifest.json')),options);
  if(r.state!=='authored'&&r.state!=='reproduced'){console.log(JSON.stringify(r));process.exitCode=2;}
  else if(op==='plan'){
    const files=r.manifest.assets.map(a=>{
      const bytes=I.scenicVolumeAsset(r,a.id);
      if(bytes.length!==a.bytes||digest(bytes)!==a.sha256)throw Error('local asset mismatched generated manifest');
      return {name:filename(a),bytes};
    });
    await mkdir(out);
    for(const a of files)await writeFile(join(out,a.name),a.bytes,{flag:'wx'});
    await writeFile(join(out,'manifest.json'),JSON.stringify(r.manifest,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({state:'exported',manifest:r.manifest,mass:r.mass,voids:r.voids,sections:r.sections,witnessVerdict:r.witnessVerdict,executed:false,visualConfirmed:null}));
  }else{
    const expected=['manifest.json',...r.manifest.assets.map(filename)].sort();
    if(JSON.stringify((await readdir(out)).sort())!==JSON.stringify(expected))throw Error('unexpected or missing ScenicVolume files');
    for(const a of r.manifest.assets){
      const bytes=await read(join(out,filename(a)));
      if(bytes.length!==a.bytes||digest(bytes)!==a.sha256)throw Error('asset bytes do not match exact replay: '+a.id);
    }
    console.log(JSON.stringify({state:'reproduced',artifactsChecked:r.manifest.assets.length,witnessVerdict:r.witnessVerdict,executed:false,visualConfirmed:null}));
  }
}catch(e){
  console.error('scenic volume: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
