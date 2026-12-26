#!/usr/bin/env node
// Write one witnessed local OBJ, with no overwrite and no game access.
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {generateTerrainMesh} from '../../mcp/lang/modules/terrain_mesh.mjs';

const need=(ok,message)=>{if(!ok)throw new Error('export terrain mesh: '+message);};
export function exportTerrainMesh(input){
  const a=generateTerrainMesh(input,need);
  need(a.bytes,'mesh refused: '+a.report.reason);
  return a;
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-terrain-mesh.mjs --spec terrain.json --out terrain.obj');
  const stat=statSync(args[1]),out=resolve(args[3]);
  need(stat.isFile()&&stat.size>0&&stat.size<=256*1024,'spec must be a bounded JSON file');
  need(/\.obj$/i.test(out),'output must use .obj extension');
  const a=exportTerrainMesh(JSON.parse(readFileSync(args[1],'utf8')));
  writeFileSync(out,a.bytes,{flag:'wx'});
  process.stdout.write(JSON.stringify(a.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
