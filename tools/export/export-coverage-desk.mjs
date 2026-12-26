#!/usr/bin/env node
// Recompute whole native angle coverage and deliver checked lossless playable and editable source cuts.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createCoverageDesk} from '../../mcp/lang/modules/coverage_desk.mjs';
import {encodeNativeRgbMov} from '../lib/native-rgb-mov.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex'),pack=x=>JSON.stringify(x,null,2)+'\n';
const usage='Usage: node tools/export/export-coverage-desk.mjs --spec inputs.json --out NEW_DIR [--frame EDIT_FRAME]';
function read(path,maximum){
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0));
  try{
    const before=fstatSync(fd);
    if(!before.isFile()||before.size<1||before.size>maximum)throw Error('not a bounded regular input file');
    const b=Buffer.alloc(before.size);
    for(let i=0;i<b.length;){
      const n=readSync(fd,b,i,b.length-i,i);
      if(!n)throw Error('input ended while reading');
      i+=n;
    }
    const after=fstatSync(fd);
    if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('input changed while reading');
    return b;
  }finally{closeSync(fd);}
}
function parse(path){
  const root=dirname(path),q=JSON.parse(read(path,5*1024*1024).toString('utf8'));
  if(!Array.isArray(q.angles)||q.angles.length>6||!Array.isArray(q.witnesses)||q.witnesses.length>12)
    throw Error('expected bounded original source angles and independent cue stills');
  let budget=5*1024*1024;
  function local(value){
    if(typeof value!=='string'||value.length>180||!value.toLowerCase().endsWith('.png')||isAbsolute(value)||
      value.includes('\\')||value.includes(':')||value.split('/').some(z=>!z||z==='..'||z==='.'))
      throw Error('need an explicit regular PNG under the specification directory');
    const p=realpathSync(resolve(root,value)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('source resolves outside the specification directory');
    const b=read(p,budget);budget-=b.length;
    return b.toString('base64');
  }
  function png(row){
    const {pngFile,...a}=row;
    if(pngFile!==undefined){
      if(Object.hasOwn(a,'png')||Object.hasOwn(a,'rgb8'))throw Error('choose exactly one input representation for each original picture');
      a.png=local(pngFile);
    }
    return a;
  }
  q.angles=q.angles.map(a=>{
    if(!Array.isArray(a.frames)||a.frames.length>48)throw Error('expected bounded original pictures on angle');
    return {...a,frames:a.frames.map(png)};
  });
  q.witnesses=q.witnesses.map(a=>{
    const x=Object.entries(a.angles??{});
    if(x.length>6)throw Error('too many independent witnesses');
    return {...a,angles:Object.fromEntries(x.map(([k,v])=>[k,png(v)]))};
  });
  return q;
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const q=parse(realpathSync(args[1])),s={images:[]},tool=createCoverageDesk({GtaError:Error,s}),
    p=tool.api.plan(q),h=p.state==='checked'?tool.api.handoff(p):null,files={},media={};
  const want=args.length===6?Number(args[5]):p.clock?p.checks?.failedAt??q.witnesses[0].outputFrame:null,
    f=p.clock?tool.api.frame(p,want):null;
  if(f?.images)for(const [k,v] of Object.entries(f.images)){
    if(!v.image)continue;
    const b=Buffer.from(s.images[v.image-1].data,'base64');
    if(sum(b)!==v.sha256)throw Error('exact PNG receipt mismatch');
    files[k+'-review.png']=b;
  }
  if(h){
    const m=tool.media(p),requested={'native-coverage.mov':m.picture,...Object.fromEntries(Object.entries(m.angles).map(([k,b])=>['angle-'+k+'.mov',b]))};
    for(const [k,b] of Object.entries(requested)){
      const rendered=encodeNativeRgbMov(b,h);
      files[k]=rendered.file;media[k]=rendered.format;
    }
    files['coverage-timeline.otio']=pack(m.otio);
    files['native-coverage-addresses.json']=pack(h);
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:h?'delivered':'blocked',plan:p,diagnostic:f,media,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,editKey:p.editKey??null,reason:p.reason??null,files:[...Object.keys(files),'report.json']}).trim());
  return h?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=main();}
  catch(e){console.error('coverage desk: '+e.message);process.exitCode=2;}
}
