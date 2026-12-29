#!/usr/bin/env node
// Export checked comparative authored packages, optionally after one set of
// paired supplied remeasurements. Never probes or changes a game.
import {open,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/set_portfolio.mjs';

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
try{
  const args=process.argv.slice(2);
  if(args.length!==2&&args.length!==3)throw Error('usage: node tools/export/export-set-portfolio.mjs brief.json new-folder [remeasurements.json]');
  const [briefPath,out,revision]=args, brief=await input(briefPath);
  const api=install({GtaError:Error}), tools=api.globals.setPortfolio;
  const initial=tools.plan(brief);
  const p=revision&&initial.variants.length?tools.remeasure(initial,await input(revision)):initial;
  const selected=(p.variants??[]).filter(v=>v.state==='planned');
  if(!selected.length){console.log(JSON.stringify(p));process.exitCode=2;}
  else{
    const files=[];
    for(const v of selected){
      const packet=tools.handoff(p,v.id),proxy=api.binary(p,v.id);
      if(packet.sha256!==v.packageSha256||sha(proxy)!==v.proxySha256)throw Error('checked package did not match its own export record');
      files.push({name:v.id+'.brief.json',bytes:json(tools.scope(p,v.id))},{name:v.id+'.placement.json',bytes:json(packet)},{name:v.id+'.glb',bytes:proxy});
    }
    const manifest={format:'auteur.set-portfolio-files/1',recommended:p.recommended,comparison:p,
      rowStamps:brief.location.survey.rows.map(row=>tools.stamp(p,row.id)),
      runtime:'blocked',visualConfirmed:null,worldClearance:null,
      files:files.map(x=>({name:x.name,bytes:x.bytes.length,sha256:sha(x.bytes)}))};
    await mkdir(out);
    for(const f of files)await writeFile(join(out,f.name),f.bytes,{flag:'wx'});
    await writeFile(join(out,'manifest.json'),json(manifest),{flag:'wx'});
    console.log(JSON.stringify({state:'exported',recommended:p.recommended,reused:p.reused,replayed:p.replayed,
      files:manifest.files,runtime:'blocked'}));
  }
}catch(e){
  console.error('set portfolio: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
