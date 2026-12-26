#!/usr/bin/env node
// Portable offline vector export of an authored fictional finish.
import {readFile,stat,writeFile} from 'node:fs/promises';
import {install} from '../../mcp/lang/modules/surface_inlay.mjs';

try{
  const args=process.argv.slice(2);
  if(args.length!==2||!args[0].toLowerCase().endsWith('.json')||!args[1].toLowerCase().endsWith('.svg'))
    throw new Error('usage: node tools/export/export-surface-inlay.mjs brief.json new.svg');
  const [input,output]=args, info=await stat(input);
  if(!info.isFile()||info.size>1024*1024)throw new Error('expected a JSON file no larger than 1 MiB');
  const spec=JSON.parse(await readFile(input,'utf8'));
  const {surfaceInlay:s}=install({GtaError:Error}).globals;
  const p=s.plan(spec);
  if(p.state!=='planned')throw new Error('no SVG: '+p.state+' ('+p.reason+')');
  const out=s.svg(p);
  if(out.state!=='drafted')throw new Error('no SVG: '+out.reason);
  await writeFile(output,out.svg+'\n',{encoding:'utf8',flag:'wx'});
  console.log(JSON.stringify({state:'exported',phase:p.draft.phase,pieces:p.totals.pieces,visualConfirmed:null}));
}catch(error){
  console.error(error.message);
  process.exitCode=2;
}
