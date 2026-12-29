#!/usr/bin/env node
// Export selectable or fixed physically-based looks on an offline Auteur GLB proxy.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/look_variants.mjs';

export function exportLookVariants(spec,variant) {
  const x=install({GtaError:Error}),g=x.globals.lookVariants,p=g.plan(spec),data=x.binary(p,variant);
  return {data,report:{...p,state:'encoded',format:'glTF2-GLB',mode:variant===undefined?'selectable':'fixed',
    selected:variant===undefined?null:g.inspect(p,variant),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}};
}
function main(args) {
  if(!(args.length===4||args.length===6&&args[4]==='--variant')||args[0]!=='--spec'||args[2]!=='--out')
    throw new Error('usage: node tools/export/export-look-variants.mjs --spec looks.json --out look-review.glb [--variant id]');
  const f=statSync(args[1]),out=resolve(args[3]);
  if(!f.isFile()||f.size<=0||f.size>256*1024||!out.toLowerCase().endsWith('.glb'))throw new Error('need bounded JSON and .glb output');
  const r=exportLookVariants(JSON.parse(readFileSync(args[1],'utf8')),args[5]);
  writeFileSync(out,r.data,{flag:'wx'});
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
