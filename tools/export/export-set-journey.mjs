#!/usr/bin/env node
// Save or replay a supplied-only authored placement; never connects to an addon.
import {open,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/set_journey.mjs';

const cap=768*1024;
async function input(path){
  const f=await open(path,'r');
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>cap)throw Error('expected a regular JSON file up to 768 KiB');
    const data=Buffer.alloc(cap+1);let cursor=0;
    while(cursor<data.length){
      const {bytesRead}=await f.read(data,cursor,data.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>cap)throw Error('input exceeds 768 KiB');
    return JSON.parse(data.toString('utf8',0,cursor));
  }finally{await f.close();}
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const errorText=e=>e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff';
try{
  const args=process.argv.slice(2);
  if(args.length!==3||!['plan','check'].includes(args[0]))
    throw Error('usage: node tools/export/export-set-journey.mjs plan brief.json new-folder | check brief.json placement.json');
  const [operation,briefPath,out]=args, brief=await input(briefPath);
  const api=install({GtaError:Error}), tools=api.globals.setJourney;
  if(operation==='check'){
    const review=tools.check(brief,await input(out));
    console.log(JSON.stringify(review));if(review.state!=='checked')process.exitCode=2;
  }else{
    const p=tools.plan(brief);
    if(p.state!=='planned'){
      console.log(JSON.stringify(p));process.exitCode=2;
    }else{
      const payload=tools.handoff(p), checked=tools.check(brief,payload);
      if(checked.state!=='checked')throw Error('internal placement replay did not pass');
      const placement=json(payload), proxy=api.binary(p);
      const manifest={format:'auteur.set-placement-files/1',placementSha256:payload.sha256,briefSha256:payload.briefSha256,
        runtime:'blocked',visualConfirmed:null,worldClearance:null,
        files:[{name:'placement.json',bytes:placement.length,sha256:sha(placement)},
          {name:'proxy.glb',bytes:proxy.length,sha256:sha(proxy)}]};
      // The directory must be new. Manifest last: an incomplete write
      // does not leave a completed-looking package or remove user files.
      await mkdir(out);
      await writeFile(join(out,'placement.json'),placement,{flag:'wx'});
      await writeFile(join(out,'proxy.glb'),proxy,{flag:'wx'});
      await writeFile(join(out,'manifest.json'),json(manifest),{flag:'wx'});
      console.log(JSON.stringify({state:'exported',sha256:payload.sha256,repair:payload.repair.id,files:manifest.files,
        replay:checked.state,runtime:'blocked'}));
    }
  }
}catch(e){
  console.error('set journey: '+errorText(e));process.exitCode=2;
}
