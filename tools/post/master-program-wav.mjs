#!/usr/bin/env node
// Measure or gain-normalize one local stereo 48 kHz WAV, then remeasure output.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeMaster } from '../../mcp/lang/modules/program_master.mjs';

const check=(ok,message)=>{if(!ok) throw new Error('master programme: '+message);};
const max=8*1024*1024;
const hash=x=>createHash('sha256').update(x).digest('hex');
const options=new Map([
  ['--target-lufs','targetLufs'],['--ceiling-dbtp','ceilingDbtp'],['--margin-db','marginDb'],
  ['--tolerance-lu','toleranceLu'],['--max-boost-db','maxBoostDb'],['--max-cut-db','maxCutDb'],
]);
function main(args) {
  check((args[0]==='--measure'&&args.length===2)||(args[0]==='--master'&&args.length>=6&&args.length%2===0&&args[2]==='--out'),
    'usage: node tools/post/master-program-wav.mjs --measure mix.wav | --master mix.wav --out deliver.wav --target-lufs -23 [--ceiling-dbtp -1]');
  const f=statSync(args[1]);
  check(f.isFile()&&f.size>=48&&f.size<=max,'choose a bounded complete stereo WAV');
  const bytes=readFileSync(args[1]),m=makeMaster({GtaError:Error}),w=m.measureBytes(bytes);
  if(args[0]==='--measure') return {...w,inputSha256:hash(bytes)};
  const d={},out=resolve(args[3]);
  check(/\.wav$/i.test(out),'output needs .wav extension');
  for(let i=4;i<args.length;i+=2) {
    const k=options.get(args[i]),value=args[i+1];
    check(k&&!Object.hasOwn(d,k)&&value.trim()!==''&&Number.isFinite(Number(value)),'invalid or duplicate mastering flag');
    d[k]=Number(value);
  }
  const r=m.render(w,d);
  if(!r.wav) {process.exitCode=2;return {...r.report,inputSha256:hash(bytes)};}
  writeFileSync(out,r.wav,{flag:'wx'});
  return {...r.report,inputSha256:hash(bytes),outputSha256:hash(r.wav)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {process.stdout.write(JSON.stringify(main(process.argv.slice(2)),null,2)+'\n');}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
