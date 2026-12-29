#!/usr/bin/env node
// Local explicit file bridge. The MCP methods themselves never read files.
import {closeSync,mkdirSync,openSync,readFileSync,rmdirSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {generateMatteLedger} from '../../mcp/lang/modules/matte_ledger.mjs';

const fail=message=>{throw Error(message);};
function run(argv){
  const flags=Object.create(null),keys=['--spec','--out','--expect'];
  for(let i=0;i<argv.length;i+=2){
    const key=argv[i],value=argv[i+1];
    if(!keys.includes(key)||Object.hasOwn(flags,key)||!value||value.startsWith('--'))fail('use --spec BRIEF.json --out NEW-DIRECTORY [--expect PROOF_SHA256]');
    flags[key]=value;
  }
  if(!flags['--spec']||!flags['--out']||flags['--expect']&&!/^[a-f0-9]{64}$/.test(flags['--expect']))fail('use --spec BRIEF.json --out NEW-DIRECTORY [--expect PROOF_SHA256]');
  const file=resolve(flags['--spec']),st=statSync(file),dir=resolve(flags['--out']);
  if(!st.isFile()||st.size>18*1024*1024)fail('spec must be a regular file no greater than 18 MiB');
  const spec=JSON.parse(readFileSync(file,'utf8'));
  const r=generateMatteLedger(spec);
  if(!r.artifact){
    console.log(JSON.stringify(r.report));process.exitCode=2;return;
  }
  if(flags['--expect']&&flags['--expect']!==r.artifact.sha256){
    console.log(JSON.stringify({state:'proof_digest_changed',expected:flags['--expect'],actual:r.artifact.sha256}));
    process.exitCode=2;return;
  }
  const created=[];
  mkdirSync(dir);
  function put(name,contents){
    const path=join(dir,name);
    const fd=openSync(path,'wx');
    created.push(path);
    try {writeFileSync(fd,contents);}
    finally {closeSync(fd);}
  }
  try{
    for(const f of r.files)put(f.name,f.bytes);
    put('matte-ledger.json',JSON.stringify(r.artifact,null,2)+'\n');
  }catch(e){
    for(const f of created){try{unlinkSync(f);}catch{}}
    try{rmdirSync(dir);}catch{}
    throw e;
  }
  console.log(JSON.stringify({state:'cryptomatte_ready',sha256:r.artifact.sha256,directory:dir,
    files:r.artifact.assets,byteReadback:r.artifact.proofs.map(x=>x.byteReadback),executed:false}));
}
try{run(process.argv.slice(2));}
catch(e){console.error('Matte Ledger exporter: '+e.message);process.exitCode=1;}
