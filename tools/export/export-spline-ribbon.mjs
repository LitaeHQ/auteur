#!/usr/bin/env node
import {constants} from 'node:fs';
import {lstat,mkdir,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/spline_ribbon.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const assets=[['obj','ribbon.obj','objBytes','objSha256'],['trace','trace.json','traceBytes','traceSha256']];
async function read(path,max=4_000_000){
  const before=await lstat(path);
  if(!before.isFile()||before.size>max)throw Error('expected a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const st=await f.stat();
    if(!st.isFile()||st.size>max)throw Error('expected a bounded ordinary input file');
    const buf=Buffer.alloc(max+1);let cursor=0;
    while(cursor<buf.length){
      const {bytesRead}=await f.read(buf,cursor,buf.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>max)throw Error('file exceeds byte limit');
    return buf.subarray(0,cursor);
  }finally{await f.close();}
}
const json=async path=>JSON.parse((await read(path,200_000)).toString('utf8'));
try{
  const args=process.argv.slice(2),[op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))throw Error('usage: node tools/export/export-spline-ribbon.mjs plan|check BRIEF.json FOLDER');
  if(op==='check'&&(!(await lstat(out)).isDirectory()||JSON.stringify((await readdir(out)).sort())!=='["manifest.json","ribbon.obj","trace.json"]'))throw Error('unexpected or missing SplineRibbon files');
  const s=await json(path),I=install({GtaError:Error}), U=I.globals.splineRibbon;
  const r=op==='plan'?U.plan(s):U.check(s,await json(join(out,'manifest.json')));
  if(r.state!=='authored'&&r.state!=='reproduced'){console.log(JSON.stringify(r));process.exitCode=2;}
  else if(op==='plan'){
    const blobs=assets.map(([id,name,count,digest])=>{
      const b=I.splineRibbonAsset(r,id);
      if(b.length!==r.manifest[count]||sha(b)!==r.manifest[digest])throw Error('generated asset mismatched manifest: '+name);
      return {name,b};
    });
    await mkdir(out);
    for(const {name,b} of blobs)await writeFile(join(out,name),b,{flag:'wx'});
    await writeFile(join(out,'manifest.json'),JSON.stringify(r.manifest,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({...r,state:'exported'}));
  }else{
    for(const [,name,count,digest] of assets){
      const b=await read(join(out,name));
      if(b.length!==r.manifest[count]||sha(b)!==r.manifest[digest])throw Error('artifact bytes do not match exact replay: '+name);
    }
    console.log(JSON.stringify({state:'reproduced',assetsChecked:2,mesh:r.mesh,executed:false,visualConfirmed:null}));
  }
}catch(e){
  console.error('spline ribbon: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
