#!/usr/bin/env node
// Export the validated authored Type C profile without taking a lighting measurement.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/photometry.mjs';

export function exportPhotometryIes(spec) {
  const x=install({GtaError:Error}),result=x.globals.photometry.profile(spec);
  if(result.state!=='modeled')return {data:null,report:result};
  const data=Buffer.from(x.text(result),'ascii');
  return {data,report:{...result,state:'encoded',format:'IESNA:LM-63-2002-Type-C',bytes:data.length,
    sha256:createHash('sha256').update(data).digest('hex')}};
}
function main(args) {
  if(args.length!==4||args[0]!=='--spec'||args[2]!=='--out')
    throw new Error('usage: node tools/export/export-photometry-ies.mjs --spec fixture.json --out fixture.ies');
  const f=statSync(args[1]),out=resolve(args[3]);
  if(!f.isFile()||f.size<1||f.size>256*1024||!out.toLowerCase().endsWith('.ies')) throw new Error('need bounded JSON spec and a .ies output');
  const x=exportPhotometryIes(JSON.parse(readFileSync(args[1],'utf8')));
  if(x.data)writeFileSync(out,x.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
