#!/usr/bin/env node
// Compile exactly one authored set handoff and write through the existing GLB encoder.
import { open,writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { install as makeSetProxy } from '../../mcp/lang/modules/set_proxy.mjs';

async function readBrief(path) {
  const f=await open(path,'r');
  try {
    const stat=await f.stat(),cap=256*1024;
    if(!stat.isFile()||stat.size>cap)throw Error('brief must be a regular JSON file up to 256 KiB');
    const buf=Buffer.alloc(cap+1);
    let used=0;
    while(used<buf.length){
      const {bytesRead}=await f.read(buf,used,buf.length-used,null);
      if(!bytesRead)break;
      used+=bytesRead;
    }
    if(used>cap)throw Error('brief exceeds 256 KiB');
    return JSON.parse(buf.toString('utf8',0,used));
  } finally {await f.close();}
}

try{
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--spec'||args[2]!=='--out'||!/\.glb$/i.test(args[3]))
    throw Error('usage: node tools/export/export-set-proxy.mjs --spec set-brief.json --out new-reset.glb');
  const input=await readBrief(args[1]);
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['layout','options'].includes(k)))
    throw Error('brief needs {layout,options}');
  const host=makeSetProxy({GtaError:Error});
  const p=host.globals.setProxy.plan(input.layout,input.options);
  if(p.state!=='planned'){
    console.log(JSON.stringify(p));
    process.exitCode=1;
  } else {
    const bytes=host.binary(p);
    await writeFile(args[3],bytes,{flag:'wx'});
    console.log(JSON.stringify({...p,state:'encoded',sha256:createHash('sha256').update(bytes).digest('hex')}));
  }
}catch(e){
  console.error('set proxy export: '+(e?.code==='EEXIST'?'output already exists; choose a fresh GLB':e?.message??'invalid handoff'));
  process.exitCode=1;
}
