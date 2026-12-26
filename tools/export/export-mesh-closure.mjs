#!/usr/bin/env node
import {constants} from 'node:fs';
import {lstat,mkdir,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/mesh_closure.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
async function read(path,max=4_000_000){
  const before=await lstat(path);
  if(!before.isFile()||before.size>max)throw Error('expected a bounded ordinary input file');
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const st=await f.stat();
    if(!st.isFile()||st.size>max)throw Error('expected a bounded ordinary input file');
    const buf=Buffer.alloc(max+1);let cursor=0;
    while(cursor<buf.length){
      const {bytesRead}=await f.read(buf,cursor,buf.length-cursor,null);
      if(!bytesRead)break;cursor+=bytesRead;
    }
    if(cursor>max)throw Error('file exceeds byte limit');
    return buf.subarray(0,cursor);
  }finally{await f.close();}
}
const json=async path=>JSON.parse((await read(path,200_000)).toString('utf8'));
try{
  const args=process.argv.slice(2),[op,path,decision,out]=args;
  if(op==='scan'?args.length<2||args.length>3:args.length!==4||!['plan','check'].includes(op))throw Error('usage: scan SOURCE.obj [OPTIONS.json] | plan|check SOURCE.obj OPTIONS.json FOLDER');
  if(op==='check'&&(!(await lstat(out)).isDirectory()||JSON.stringify((await readdir(out)).sort())!=='["manifest.json","repaired.obj"]'))throw Error('unexpected or missing MeshClosure files');
  const obj=(await read(path,150_000)).toString('utf8'),options=decision?await json(decision):{};
  const I=install({GtaError:Error}), U=I.globals.meshClosure;
  const r=op==='scan'?U.scan(obj,{welds:options.welds??[]}):op==='plan'?U.plan(obj,options):U.check(obj,options,await json(join(out,'manifest.json')));
  if(op==='scan'||r.state!=='authored'&&r.state!=='reproduced'){
    console.log(JSON.stringify(r));if(r.state!=='scanned')process.exitCode=2;
  }else if(op==='plan'){
    const mesh=I.meshClosureObj(r);
    if(mesh.length!==r.manifest.objBytes||sha(mesh)!==r.manifest.objSha256)throw Error('generated native mesh mismatched manifest');
    await mkdir(out);
    await writeFile(join(out,'repaired.obj'),mesh,{flag:'wx'});
    await writeFile(join(out,'manifest.json'),JSON.stringify(r.manifest,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({...r,state:'exported'}));
  }else{
    const mesh=await read(join(out,'repaired.obj'));
    if(mesh.length!==r.manifest.objBytes||sha(mesh)!==r.manifest.objSha256)throw Error('OBJ bytes do not match exact replay');
    console.log(JSON.stringify({state:'reproduced',artifactsChecked:1,topology:r.topology,executed:false,visualConfirmed:null}));
  }
}catch(e){
  console.error('mesh closure: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
