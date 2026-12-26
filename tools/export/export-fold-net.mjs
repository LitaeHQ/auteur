#!/usr/bin/env node
import {constants} from 'node:fs';
import {lstat,mkdir,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/fold_net.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const name=a=>a.id+'.'+a.format;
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
  if(args.length!==3||!['plan','check'].includes(op))throw Error('usage: node tools/export/export-fold-net.mjs plan|check BRIEF.json FOLDER');
  if(op==='check'&&!(await lstat(out)).isDirectory())throw Error('expected an ordinary FoldNet folder');
  const s=await json(path),I=install({GtaError:Error}), U=I.globals.foldNet;
  const r=op==='plan'?U.plan(s):U.check(s,await json(join(out,'manifest.json')));
  if(r.state!=='authored'&&r.state!=='reproduced'){console.log(JSON.stringify(r));process.exitCode=2;}
  else if(op==='plan'){
    const blobs=r.manifest.assets.map(a=>{
      const b=I.foldNetAsset(r,a.id);
      if(b.length!==a.bytes||sha(b)!==a.sha256)throw Error('generated artifact mismatched manifest');
      return {a,b};
    });
    await mkdir(out);
    for(const {a,b} of blobs)await writeFile(join(out,name(a)),b,{flag:'wx'});
    await writeFile(join(out,'manifest.json'),JSON.stringify(r.manifest,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({...r,state:'exported'}));
  }else{
    const names=['manifest.json',...r.manifest.assets.map(name)].sort();
    if(JSON.stringify((await readdir(out)).sort())!==JSON.stringify(names))throw Error('unexpected or missing FoldNet files');
    for(const a of r.manifest.assets){
      const b=await read(join(out,name(a)));
      if(b.length!==a.bytes||sha(b)!==a.sha256)throw Error('artifact bytes do not match exact replay: '+a.id);
    }
    console.log(JSON.stringify({state:'reproduced',assetsChecked:r.manifest.assets.length,surface:r.surface,executed:false,visualConfirmed:null}));
  }
}catch(e){
  console.error('fold net: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
