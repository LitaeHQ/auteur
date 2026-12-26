#!/usr/bin/env node
// Write a conformed editable Standard MIDI File, without opening picture or audio.
import { statSync,readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install as makeScore } from '../../mcp/lang/modules/score_sync.mjs';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';

export function exportScoreMidi(input) {
  const globals=makeEdit({GtaError:Error}).globals;
  const host=makeScore({GtaError:Error,globals});
  const api=host.globals.scoreSync;
  const p=input&&Object.hasOwn(input,'edit')?api.forEdit(globals.editTime.plan(input.edit),input.score):api.plan(input);
  if(p.state!=='planned')return {data:null,report:p};
  const data=host.binary(p);
  return {data,report:{...p,state:'encoded',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}};
}
function main(args) {
  if(args.length!==4||args[0]!=='--spec'||args[2]!=='--out')
    throw new Error('usage: node tools/export/export-score-midi.mjs --spec score.json --out score.mid');
  const f=statSync(args[1]),out=resolve(args[3]);
  if(!f.isFile()||f.size<1||f.size>256*1024||!/\.(mid|midi)$/i.test(out)) throw new Error('need bounded JSON spec and a .mid or .midi output');
  const x=exportScoreMidi(JSON.parse(readFileSync(args[1],'utf8')));
  if(x.data)writeFileSync(out,x.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try {main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
