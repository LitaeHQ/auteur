#!/usr/bin/env node
// Export inputs for existing offline review tools, never captures or archives.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/set_retake.mjs';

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
const files={comparison:'comparison.json',screenReceipt:'screen-manifest.json',selection:'selection.json',
  brief:'card.json',firstTake:'first-take.json',handoff:'retake.json'};
try{
  const args=process.argv.slice(2), [op,path,out,choice]=args;
  if(op==='review'?args.length!==2:op==='plan'?args.length!==4:op==='check'?args.length!==3:true)
    throw Error('usage: node tools/export/export-set-retake.mjs review INPUT.json | plan INPUT.json NEW_FOLDER CHOICE | check INPUT.json FOLDER');
  const input=JSON.parse(await read(path)), impl=install({GtaError:Error}), S=impl.globals.setRetake;
  if(op==='review'){
    const p=S.plan(input);
    console.log(JSON.stringify(p));
    if(p.state!=='choices-ready')process.exitCode=2;
  }else if(op==='plan'){
    const p=S.plan(input);
    if(p.state!=='choices-ready'){
      console.log(JSON.stringify(p));process.exitCode=2;
    }else{
      const data=impl.bundle(p,choice);
      await mkdir(out);
      for(const [key,name] of Object.entries(files))await writeFile(join(out,name),encode(data[key]),{flag:'wx'});
      console.log(JSON.stringify({state:'exported-offline-review-inputs',choice,view:data.handoff.view,
        sha256:data.handoff.sha256,runtime:'blocked'}));
    }
  }else{
    if(!(await lstat(out)).isDirectory()||
      JSON.stringify((await readdir(out)).sort())!==JSON.stringify(Object.values(files).sort()))throw Error('unexpected or missing retake handoff file');
    const h=JSON.parse(await read(join(out,files.handoff))), p=S.plan(input);
    if(p.state!=='choices-ready'){
      console.log(JSON.stringify(p));process.exitCode=2;
    }else{
      const data=impl.bundle(p,h.choice);
      for(const [k,name] of Object.entries(files))
        if(await read(join(out,name))!==encode(data[k]))throw Error('retake input does not match replay: '+name);
      console.log(JSON.stringify({state:'checked',choice:h.choice,view:h.view,sha256:h.sha256,runtime:'blocked'}));
    }
  }
}catch(e){
  console.error('set retake: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
