#!/usr/bin/env node
import {constants} from 'node:fs';
import {lstat,mkdir,open,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/basin_take.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const name=f=>'water-'+f.frame+'.obj';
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
  const args=process.argv.slice(2),[op,path,out]=args;
  if(args.length!==3||!['plan','check'].includes(op))throw Error('usage: node tools/export/export-basin-take.mjs plan|check BRIEF.json FOLDER');
  if(op==='check'&&!(await lstat(out)).isDirectory())throw Error('expected an ordinary BasinTake folder');
  const brief=await json(path),I=install({GtaError:Error}), U=I.globals.basinTake;
  const r=op==='plan'?U.plan(brief):U.check(brief,await json(join(out,'manifest.json')));
  if(r.state!=='authored'&&r.state!=='reproduced'){console.log(JSON.stringify(r));process.exitCode=2;}
  else {
    const wet=r.manifest.frames.filter(f=>f.asset!==null);
    if(op==='plan'){
      const blobs=wet.map(f=>{
        const mesh=I.basinTakeObj(r,f.frame);
        if(mesh.length!==f.asset.bytes||sha(mesh)!==f.asset.sha256)throw Error('generated OBJ mismatched manifest');
        return {f,mesh};
      });
      await mkdir(out);
      for(const {f,mesh} of blobs)await writeFile(join(out,name(f)),mesh,{flag:'wx'});
      await writeFile(join(out,'manifest.json'),JSON.stringify(r.manifest,null,2)+'\n',{flag:'wx'});
      console.log(JSON.stringify({...r,state:'exported'}));
    }else{
      const names=['manifest.json',...wet.map(name)].sort();
      if(JSON.stringify((await readdir(out)).sort())!==JSON.stringify(names))throw Error('unexpected or missing BasinTake files');
      for(const f of wet){
        const mesh=await read(join(out,name(f)));
        if(mesh.length!==f.asset.bytes||sha(mesh)!==f.asset.sha256)throw Error('OBJ bytes do not match exact replay at frame '+f.frame);
      }
      console.log(JSON.stringify({state:'reproduced',framesChecked:r.shots.length,assetsChecked:wet.length,witnessVerdict:r.witnessVerdict,executed:false,visualConfirmed:null}));
    }
  }
}catch(e){
  console.error('basin take: '+(e?.code==='EEXIST'?'destination already exists; choose a fresh path':e?.message??'invalid handoff'));
  process.exitCode=2;
}
