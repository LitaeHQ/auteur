#!/usr/bin/env node
// Import explicitly selected local assets into the same disconnected MCP implementation.
import {constants, openSync, fstatSync, closeSync, readSync, realpathSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {install} from '../../mcp/lang/modules/moving_clean.mjs';

const sum=b=>createHash('sha256').update(b).digest('hex');
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const usage='Usage: node tools/post/restore-moving-clean.mjs --spec inputs.json --out NEW_LOCAL_OUTPUT_DIRECTORY';
function read(path,maximum){
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0));
  try{
    const before=fstatSync(fd);
    if(!before.isFile()||before.size<1||before.size>maximum)throw Error('not a bounded regular input file');
    const b=Buffer.alloc(before.size);
    let at=0;
    while(at<b.length){
      const n=readSync(fd,b,at,b.length-at,at);
      if(!n)throw Error('input ended while reading');
      at+=n;
    }
    const after=fstatSync(fd);
    if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('input changed while reading');
    return b;
  }finally{closeSync(fd);}
}
function main(){
  const args=process.argv.slice(2);
  if(args.length!==4||args[0]!=='--spec'||args[2]!=='--out'){console.error(usage);return 2;}
  const path=realpathSync(args[1]),root=dirname(path),q=JSON.parse(read(path,3*1024*1024).toString('utf8'));
  if(!plain(q)||!Array.isArray(q.sources)||q.sources.length>7)throw Error('need the documented moving camera input');
  let fileBudget=3*1024*1024;
  function local(value,label){
    if(typeof value!=='string'||value.length>240||!value||isAbsolute(value)||value.includes('\\')||value.includes(':')||
      value.split('/').some(s=>!s||s==='..'||s==='.'))throw Error(label+' must be a relative file inside the specification directory');
    const p=realpathSync(resolve(root,value)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error(label+' escapes the specification directory');
    const b=read(p,fileBudget);
    fileBudget-=b.length;
    return b.toString('base64');
  }
  function loadFields(v,aliases){
    if(!plain(v))throw Error('expected a structured raster record');
    const result={...v};
    for(const [pathKey,payload] of Object.entries(aliases))if(Object.hasOwn(result,pathKey)){
      if(Object.hasOwn(result,payload))throw Error('specify at most one of '+pathKey+' and '+payload);
      result[payload]=local(result[pathKey],pathKey);delete result[pathKey];
    }
    return result;
  }
  const {repair,...buildSpec}=q;
  buildSpec.attach=true;
  buildSpec.sources=q.sources.map(v=>loadFields(v,{pngFile:'png',depthFile:'depth16le',surfaceFile:'surface8',maskFile:'mask8'}));
  const workspace={images:[]},tool=install({GtaError:Error,s:workspace}).globals.movingClean,stage=tool.build(buildSpec);
  let delivery=null;
  if(repair!==undefined&&stage.state==='qualified'){
    const r=loadFields(repair,{maskFile:'mask8'}),t=loadFields(r.target,{pngFile:'png'});
    delivery=tool.deliver(stage,{...r,target:t,attach:true});
  }
  const output=resolve(args[3]),artifacts={};
  function bytes(label,index,sha256){
    if(!index)return;
    const body=Buffer.from(workspace.images[index-1].data,'base64');
    if(sum(body)!==sha256)throw Error('internal artifact/receipt mismatch');
    artifacts[label]={sha256,bytes:body.length,body};
  }
  bytes(stage.state==='qualified'?'clean-plate.png':'diagnostic-nonqualified.png',stage.images?.plate,stage.images?.plateSha256);
  bytes('evidence.png',stage.images?.evidence,stage.images?.evidenceSha256);
  bytes('selected-repair.png',delivery?.image,delivery?.imageSha256);
  const completed=stage.state==='qualified'&&!!stage.images?.plate&&(repair===undefined||delivery?.state==='rendered'&&!!delivery.image);
  mkdirSync(output); // refuse to replace or merge into any existing folder
  for(const [f,a] of Object.entries(artifacts))writeFileSync(join(output,f),a.body,{flag:'wx'});
  const report={state:completed?'delivered':'blocked',stage,delivery,artifacts:Object.fromEntries(Object.entries(artifacts)
    .map(([f,{sha256,bytes}])=>[f,{sha256,bytes}]))};
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({state:report.state,proofKey:stage.proofKey??null,reason:delivery?.reason??stage.reason??null,
    files:['report.json',...Object.keys(report.artifacts)]}));
  return completed?0:1;
}

try {process.exitCode=main();}
catch(e){console.error('moving clean: '+e.message);process.exitCode=2;}
