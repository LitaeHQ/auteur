#!/usr/bin/env node
// Save revalidated native inputs and placeholder turnover, not footage.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/set_editorial.mjs';

const cap=3*1024*1024;
async function read(path){
  const before=await lstat(path);
  if(!before.isFile()||before.size>cap)throw Error('need a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>cap)throw Error('expected a bounded ordinary input file');
    const buf=Buffer.alloc(cap+1);let cursor=0;
    while(cursor<buf.length){
      const {bytesRead}=await f.read(buf,cursor,buf.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>cap)throw Error('input size changed or exceeds byte limit');
    return buf.toString('utf8',0,cursor);
  }finally{await f.close();}
}
const encode=x=>JSON.stringify(x,null,2)+'\n';
try{
  const args=process.argv.slice(2), [op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))
    throw Error('usage: node tools/export/export-set-editorial.mjs plan|check INPUT.json HANDOFF_FOLDER');
  const input=JSON.parse(await read(path)), impl=install({GtaError:Error}), S=impl.globals.setEditorial;
  const p=S.plan(input);
  if(p.state==='blocked'){console.log(JSON.stringify(p));process.exitCode=2;}
  else{
    const data=impl.bundle(p);
    if(op==='plan'){
      await mkdir(out);
      // The exact receipt is the last file. Never replace previous files.
      for(const [name,value] of Object.entries(data))await writeFile(join(out,name),encode(value),{flag:'wx'});
      console.log(JSON.stringify({...p,files:Object.keys(data)}));
    }else{
      if(!(await lstat(out)).isDirectory()||
        JSON.stringify((await readdir(out)).sort())!==JSON.stringify(Object.keys(data).sort()))throw Error('unexpected or missing editorial file');
      for(const [name,value] of Object.entries(data))
        if(await read(join(out,name))!==encode(value))throw Error('editorial file does not match replay: '+name);
      console.log(JSON.stringify({state:'checked',sha256:p.sha256,filesChecked:Object.keys(data).length,runtime:'blocked'}));
    }
  }
}catch(e){
  console.error('set editorial: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
