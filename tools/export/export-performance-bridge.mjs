#!/usr/bin/env node
// Local artifact delivery only. The pure bridge and existing encoders own all geometry and bytes.
import {mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install} from '../../mcp/lang/modules/performance_bridge.mjs';

const check=(ok,message)=>{if(!ok)throw Error('export performance: '+message);};
function readJSON(p) {
  const x=statSync(p);check(x.isFile()&&x.size>0&&x.size<=2*1024*1024,'input must be a bounded JSON file');
  return JSON.parse(readFileSync(p,'utf8'));
}

export function preparePerformanceArtifacts(spec,{cameraHandoff,performanceStartFrame,reviewFailed=false}={}) {
  const host=install({GtaError:Error}),bridge=host.globals.performanceBridge,plan=bridge.plan(spec);
  let binding;
  if(cameraHandoff!==undefined&&plan.state==='planned'){
    binding=bridge.bind(plan,cameraHandoff,performanceStartFrame===undefined?{}:{performanceStartFrame});
    if(binding.state!=='bound')return {state:'blocked',reason:binding.reason,package:plan.package,artifacts:[]};
  }
  return host.artifacts(plan,{reviewFailed,binding});
}
function main(args) {
  const flags=Object.create(null), allowed=new Set(['--spec','--out','--camera-handoff','--performance-start-frame','--review-failed']);
  for(let i=0;i<args.length;i++){
    const k=args[i];check(allowed.has(k)&&!Object.hasOwn(flags,k),'unknown or repeated option');
    if(k==='--review-failed')flags[k]=true;
    else {check(i+1<args.length&&!args[i+1].startsWith('--'),'missing option value');flags[k]=args[++i];}
  }
  check(flags['--spec']&&flags['--out'],'usage: node tools/export/export-performance-bridge.mjs --spec take.json --out NEW-directory [--camera-handoff camera.json --performance-start-frame N] [--review-failed]');
  check(flags['--performance-start-frame']===undefined||flags['--camera-handoff']&&/^\d+$/.test(flags['--performance-start-frame']),
    'frame offset needs an explicit camera handoff and integer');
  const spec=readJSON(flags['--spec']), cameraHandoff=flags['--camera-handoff']?readJSON(flags['--camera-handoff']):undefined,
    performanceStartFrame=flags['--performance-start-frame']===undefined?undefined:Number(flags['--performance-start-frame']),
    out=resolve(flags['--out']), a=preparePerformanceArtifacts(spec,{cameraHandoff,performanceStartFrame,reviewFailed:flags['--review-failed']===true});
  if(!a.manifest){process.stdout.write(JSON.stringify({state:a.state,reason:a.reason,package:a.package},null,2)+'\n');process.exitCode=2;return;}
  // Reserve a new directory; never overwrite existing user files. Write the
  // manifest last so an interrupted export never looks like a complete one.
  mkdirSync(out);
  const dirs=new Set([out]);
  for(const f of a.artifacts){
    check(/^(frames\/\d{6}\.png|performance\.bvh|review\.png|failed-review\.png)$/.test(f.path),'unexpected artifact path');
    const dest=join(out,f.path),dir=dirname(dest);
    if(!dirs.has(dir)){mkdirSync(dir);dirs.add(dir);}
    writeFileSync(dest,f.bytes,{flag:'wx'});
  }
  writeFileSync(join(out,'manifest.json'),JSON.stringify(a.manifest,null,2)+'\n',{flag:'wx'});
  process.stdout.write(JSON.stringify({state:a.state,sha256:a.manifest.sha256,files:a.manifest.files.map(f=>f.path)},null,2)+'\n');
  if(a.state==='failed-review')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
