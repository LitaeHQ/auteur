#!/usr/bin/env node
// Write one self-contained, editable offline proxy scene; no media or game access.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeProxy } from '../../mcp/lang/modules/proxy_glb.mjs';

const check=(ok,message)=>{if(!ok) throw new Error('export proxy scene: '+message);};
export function exportProxyGlb(input) {
  const host=makeProxy({GtaError:Error}),plan=host.globals.proxyGlb.plan(input);
  const bytes=host.binary(plan);
  return {bytes,report:{...plan,state:'encoded',sha256:createHash('sha256').update(bytes).digest('hex')}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-proxy-glb.mjs --spec proxy-scene.json --out proxy-scene.glb');
  const f=statSync(args[1]),out=resolve(args[3]);
  check(f.isFile()&&f.size>0&&f.size<=256*1024,'spec must be a bounded JSON file');
  check(/\.glb$/i.test(out),'output must use .glb extension');
  const x=exportProxyGlb(JSON.parse(readFileSync(args[1],'utf8')));
  writeFileSync(out,x.bytes,{flag:'wx'});
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
