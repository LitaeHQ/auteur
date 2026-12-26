#!/usr/bin/env node
// Portable offline review. Exact expected artifact names are generated from
// authored case/view IDs; files referenced by a receipt are never followed.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,readdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/set_screen.mjs';

const cap=2*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const ensure=(x,why)=>{if(!x)throw Error(why);};
async function read(path,max=cap){
  const before=await lstat(path);
  ensure(before.isFile()&&before.size<=max,'expected a bounded regular input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat();
    ensure(stat.isFile()&&stat.size<=max,'expected a bounded regular input file');
    const data=Buffer.alloc(max+1);let cursor=0;
    while(cursor<data.length){
      const {bytesRead}=await f.read(data,cursor,data.length-cursor,null);
      if(!bytesRead)break;
      cursor+=bytesRead;
    }
    ensure(cursor<=max,'input changed or exceeds byte limit');
    return data.subarray(0,cursor);
  }finally{await f.close();}
}
const asJSON=async name=>JSON.parse((await read(name)).toString('utf8'));
try{
  const args=process.argv.slice(2);
  ensure(args.length===3&&['plan','check'].includes(args[0]),
    'usage: node tools/export/export-set-screen.mjs plan|check screen.json review-folder');
  const [op,inPath,out]=args, input=await asJSON(inPath), engine=install({GtaError:Error}), S=engine.globals.setScreen;
  if(op==='plan'){
    const p=S.plan(input);
    if(p.state==='blocked'){
      console.log(JSON.stringify(p));process.exitCode=2;
    }else{
      const h=S.handoff(p), files=engine.bytes(p);
      ensure(files.size===h.artifacts.length&&h.artifacts.every(({name,bytes,sha256})=>
        files.has(name)&&files.get(name).length===bytes&&sha(files.get(name))===sha256),'artifacts did not match generated receipt');
      await mkdir(out);
      for(const [name,b] of files)await writeFile(join(out,name),b,{flag:'wx'});
      // Last write only: no incomplete attempt looks like a finished review.
      await writeFile(join(out,'manifest.json'),JSON.stringify(h,null,2)+'\n',{flag:'wx'});
      console.log(JSON.stringify({state:p.state,commonView:p.commonView,sha256:h.sha256,artifacts:h.artifacts.length,
        runtime:'blocked',visualConfirmed:null}));
    }
  }else{
    ensure((await lstat(out)).isDirectory(),'expected an ordinary review directory');
    const h=await asJSON(join(out,'manifest.json')), replay=S.check(input,h);
    if(replay.state!=='checked'){
      console.log(JSON.stringify(replay));process.exitCode=2;
    }else{
      const expected=['manifest.json',...h.artifacts.map(x=>x.name)].sort();
      const names=(await readdir(out)).sort();
      ensure(expected.length===names.length&&expected.every((v,i)=>v===names[i]),'unexpected or missing review file');
      for(const {name,bytes,sha256} of h.artifacts){
        const b=await read(join(out,name),Math.min(cap,bytes));
        ensure(b.length===bytes&&sha(b)===sha256,'review artifact does not match replay: '+name);
      }
      console.log(JSON.stringify({...replay,artifactsChecked:h.artifacts.length}));
    }
  }
}catch(e){
  console.error('set screen: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
