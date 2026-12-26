#!/usr/bin/env node
// Render an offline vector sheet from explicit JSON. Never overwrites files.
import { open,writeFile } from 'node:fs/promises';
import { install } from '../../mcp/lang/modules/stage_print.mjs';

async function readBrief(path) {
  const f=await open(path,'r');
  try {
    const stat=await f.stat(),cap=256*1024;
    if(!stat.isFile()||stat.size>cap)throw new Error('brief must be a regular JSON file up to 256 KiB');
    const buf=Buffer.alloc(cap+1);
    let used=0;
    while(used<buf.length){
      const {bytesRead}=await f.read(buf,used,buf.length-used,null);
      if(!bytesRead)break;
      used+=bytesRead;
    }
    if(used>cap)throw new Error('brief exceeds 256 KiB');
    return JSON.parse(buf.toString('utf8',0,used));
  } finally {await f.close();}
}

try {
  const [input,output,...extra]=process.argv.slice(2);
  if(!input||!output||extra.length||!/\.svg$/i.test(output))
    throw new Error('usage: node tools/post/stage-print.mjs brief.json new-sheet.svg');
  const brief=await readBrief(input);
  if(!brief||typeof brief!=='object'||Array.isArray(brief)||
    Object.keys(brief).some(k=>!['layout','options'].includes(k)))
    throw new Error('brief needs {layout,options}');
  const {stagePrint}=install({GtaError:Error}).globals;
  const {svg,...sheet}=stagePrint.render(brief.layout,{maxSvgBytes:200000,...brief.options});
  if(!svg)throw new Error('no complete SVG: '+(sheet.svgReason??sheet.reason??'unknown'));
  await writeFile(output,svg,{encoding:'utf8',flag:'wx',mode:0o644});
  console.log(JSON.stringify({state:sheet.state,plane:sheet.plane,surfaces:sheet.surfaces,layoutState:sheet.layoutState,
    svgBytes:sheet.svgBytes,visualConfirmed:sheet.visualConfirmed}));
} catch(e) {
  console.error('stagePrint: '+(e?.code==='EEXIST'?'output already exists; choose a new SVG path':e?.message??String(e)));
  process.exitCode=1;
}
