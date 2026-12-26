#!/usr/bin/env node
// Write a fixed-length authored marker skeleton as an editable BVH.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeBvh } from '../../mcp/lang/modules/marker_bvh.mjs';

const check=(ok,message)=>{if(!ok) throw new Error('export BVH: '+message);};
export function exportMarkerBvh(spec) {
  const host=makeBvh({GtaError:Error}),plan=host.globals.markerBvh.plan(spec);
  if(plan.state!=='planned') return {bvh:null,report:plan};
  const bvh=host.text(plan);
  return {bvh,report:{...plan,state:'encoded',sha256:createHash('sha256').update(bvh).digest('hex')}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-marker-bvh.mjs --spec markers.json --out performance.bvh');
  const f=statSync(args[1]),out=resolve(args[3]);
  check(f.isFile()&&f.size>0&&f.size<=1024*1024,'spec must be a bounded JSON file');
  check(/\.bvh$/i.test(out),'output needs .bvh extension');
  const x=exportMarkerBvh(JSON.parse(readFileSync(args[1],'utf8')));
  if(x.bvh) writeFileSync(out,x.bvh,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
