#!/usr/bin/env node
// Turn an authored edit into OTIO references, never render or open the linked media.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportEditorialOtio } from '../../mcp/lang/modules/turnover.mjs';
export { exportEditorialOtio };

const check=(ok,why)=>{if(!ok) throw new Error('editorial turnover: '+why);};
function main(args) {
  check((args.length===2||args.length===4)&&args[0]==='--spec'&&(args.length===2||args[2]==='--out'),
    'usage: node tools/export/export-edit-otio.mjs --spec edit-turnover.json [--out cut.otio]');
  const f=statSync(args[1]);
  check(f.isFile()&&f.size>0&&f.size<=256*1024,'spec must be a bounded JSON file');
  const result=exportEditorialOtio(JSON.parse(readFileSync(args[1],'utf8')));
  if(args.length===4) {
    const out=resolve(args[3]);
    check(/\.otio$/i.test(out),'output needs .otio extension');
    if(result.otio) writeFileSync(out,JSON.stringify(result.otio,null,2)+'\n',{flag:'wx'});
  }
  process.stdout.write(JSON.stringify(result.report,null,2)+'\n');
  if(!result.otio) process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
