#!/usr/bin/env node
// Save an editable authored virtual skin and independently replay its proof.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/scenic_canopy.mjs';

const cap=8*1024*1024;
async function read(path,max=cap){
  const before=await lstat(path);
  if(!before.isFile()||before.size>max)throw Error('need a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>max)throw Error('expected a bounded ordinary input file');
    const buf=Buffer.alloc(max+1);let cursor=0;
    while(cursor<buf.length){
      const {bytesRead}=await f.read(buf,cursor,buf.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>max)throw Error('input size changed or exceeds byte limit');
    return buf.subarray(0,cursor);
  }finally{await f.close();}
}
const asJSON=async p=>JSON.parse((await read(p,512*1024)).toString('utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
try{
  const args=process.argv.slice(2), [op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))
    throw Error('usage: node tools/export/export-scenic-canopy.mjs plan|check BRIEF.json HANDOFF_FOLDER');
  const brief=await asJSON(path), impl=install({GtaError:Error}), S=impl.globals.scenicCanopy;
  if(op==='plan'){
    const p=S.plan(brief);
    if(p.state!=='planned'){console.log(JSON.stringify(p));process.exitCode=2;}
    else{
      const data=S.handoff(p), mesh=impl.bytes(p);
      if(sha(mesh)!==data.objSha256)throw Error('generated canopy OBJ hash mismatch');
      await mkdir(out);
      await writeFile(join(out,'canopy.obj'),mesh,{flag:'wx'});
      await writeFile(join(out,'handoff.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
      console.log(JSON.stringify({state:'exported-virtual-canopy',sha256:data.sha256,objSha256:data.objSha256,
        triangles:data.mesh.triangles,runtime:'blocked'}));
    }
  }else{
    if(!(await lstat(out)).isDirectory()||
      JSON.stringify((await readdir(out)).sort())!=='["canopy.obj","handoff.json"]')throw Error('unexpected or missing canopy files');
    const h=await asJSON(join(out,'handoff.json')), p=S.check(brief,h);
    if(p.state!=='checked'){console.log(JSON.stringify(p));process.exitCode=2;}
    else{
      if(sha(await read(join(out,'canopy.obj')))!==p.objSha256)throw Error('canopy OBJ does not match exact replay');
      console.log(JSON.stringify({...p,artifactsChecked:2}));
    }
  }
}catch(e){
  console.error('scenic canopy: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
