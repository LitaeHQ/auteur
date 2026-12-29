#!/usr/bin/env node
// Portable editable virtual transfer only; no game, capture or media pipeline.
import {constants} from 'node:fs';
import {open,mkdir,writeFile,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/set_dress.mjs';

const cap=2*1024*1024;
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
    return buf.subarray(0,cursor);
  }finally{await f.close();}
}
const asJSON=async p=>JSON.parse((await read(p)).toString('utf8'));
const encode=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const sha=x=>createHash('sha256').update(x).digest('hex');
try{
  const args=process.argv.slice(2), [op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))throw Error('usage: node tools/export/export-set-dress.mjs plan|check INPUT.json HANDOFF_FOLDER');
  const {layout,brief}=await asJSON(path), impl=install({GtaError:Error}), S=impl.globals.setDress;
  if(op==='plan'){
    const p=S.plan(layout,brief);
    if(p.state!=='planned'){console.log(JSON.stringify(p));process.exitCode=2;}
    else{
      const data=S.handoff(p), media=impl.bytes(p);
      if(sha(media)!==data.glbSha256)throw Error('generated proxy hash mismatch');
      await mkdir(out);
      await writeFile(join(out,'dressing.glb'),media,{flag:'wx'});
      await writeFile(join(out,'dressed.layout.json'),encode(data.layout),{flag:'wx'});
      await writeFile(join(out,'handoff.json'),encode(data),{flag:'wx'});
      console.log(JSON.stringify({state:'exported-dressing',sha256:data.sha256,glbSha256:data.glbSha256,
        placements:data.placements.length,runtime:'blocked'}));
    }
  }else{
    if(!(await lstat(out)).isDirectory()||
      JSON.stringify((await readdir(out)).sort())!=='["dressed.layout.json","dressing.glb","handoff.json"]')
      throw Error('unexpected or missing transfer files');
    const h=await asJSON(join(out,'handoff.json')), p=S.check(layout,brief,h);
    if(p.state!=='checked'){console.log(JSON.stringify(p));process.exitCode=2;}
    else{
      if(!(await read(join(out,'dressed.layout.json'))).equals(encode(h.layout)))
        throw Error('destination layout does not match replay');
      if(sha(await read(join(out,'dressing.glb')))!==p.glbSha256)
        throw Error('proxy GLB does not match exact replay');
      console.log(JSON.stringify({...p,artifactsChecked:3}));
    }
  }
}catch(e){
  console.error('set dress: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
