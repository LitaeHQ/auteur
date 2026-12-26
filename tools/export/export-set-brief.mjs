#!/usr/bin/env node
// Export only the editorial card and prose; the referenced review artifacts
// stay in the producer's SetScreen package and remain independently checkable.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {install,asMarkdown} from '../../mcp/lang/modules/set_brief.mjs';

const cap=2*1024*1024;
async function read(path){
  const before=await lstat(path);
  if(!before.isFile()||before.size>cap)throw Error('need a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>cap)throw Error('expected a bounded ordinary input file');
    const data=Buffer.alloc(cap+1);let cursor=0;
    while(cursor<data.length){
      const {bytesRead}=await f.read(data,cursor,data.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>cap)throw Error('input size changed or exceeds byte limit');
    return data.toString('utf8',0,cursor);
  }finally{await f.close();}
}
try{
  const args=process.argv.slice(2);
  if(args.length!==5||!['plan','check'].includes(args[0]))
    throw Error('usage: node tools/export/export-set-brief.mjs plan|check comparison.json screen-manifest.json selection.json card-folder');
  const [op,inPath,receiptPath,selectionPath,out]=args;
  const [comparison,manifest,selection]=await Promise.all([inPath,receiptPath,selectionPath].map(async p=>JSON.parse(await read(p))));
  const {setBrief:S}=install({GtaError:Error}).globals;
  if(op==='plan'){
    const p=S.plan(comparison,manifest,selection);
    if(p.state==='blocked'){console.log(JSON.stringify(p));process.exitCode=2;}
    else{
      const card=S.card(p);
      await mkdir(out);
      await writeFile(join(out,'handoff.md'),asMarkdown(card),{flag:'wx'});
      await writeFile(join(out,'card.json'),JSON.stringify(card,null,2)+'\n',{flag:'wx'});
      console.log(JSON.stringify(p));
    }
  }else{
    if(!(await lstat(out)).isDirectory()||JSON.stringify((await readdir(out)).sort())!=='["card.json","handoff.md"]')
      throw Error('expected only the editorial card and prose');
    const card=JSON.parse(await read(join(out,'card.json'))), result=S.check(comparison,manifest,selection,card);
    if(result.state!=='checked'){console.log(JSON.stringify(result));process.exitCode=2;}
    else{
      if(await read(join(out,'handoff.md'))!==asMarkdown(card))throw Error('handoff prose does not match the independently replayed card');
      console.log(JSON.stringify(result));
    }
  }
}catch(e){
  console.error('set brief: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
