#!/usr/bin/env node
// Recompute an independently witnessed fixed-camera fill before issuing exact native lossless RGB.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createMotionFill} from '../../mcp/lang/modules/motion_fill.mjs';
import {encodeNativeRgbMov} from '../lib/native-rgb-mov.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex'),pack=x=>JSON.stringify(x,null,2)+'\n';
const usage='Usage: node tools/export/export-motion-fill.mjs --spec inputs.json --out NEW_DIR [--frame N]';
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
  if(!Array.isArray(q.layers)||q.layers.length>4||!Array.isArray(q.anchors)||q.anchors.length>12||
     !Array.isArray(q.witnesses)||q.witnesses.length>12)throw Error('expected bounded original visible templates, endpoints and independent frames');
  let budget=5*1024*1024;
  function local(value,suffix){
    if(typeof value!=='string'||value.length>180||!value.toLowerCase().endsWith(suffix)||isAbsolute(value)||
      value.includes('\\')||value.includes(':')||value.split('/').some(z=>!z||z==='..'||z==='.'))
      throw Error('need an explicit regular '+suffix+' inside the spec directory');
    const p=realpathSync(resolve(root,value)),r=relative(root,p);
    if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('source resolves outside the specification directory');
    const b=read(p,budget);budget-=b.length;
    return b.toString('base64');
  }
  function png(row){
    const {pngFile,...a}=row;
    if(pngFile!==undefined){
      if(Object.hasOwn(a,'png')||Object.hasOwn(a,'rgb8'))throw Error('choose exactly one input representation for each original picture');
      a.png=local(pngFile,'.png');
    }
    return a;
  }
  q.background=png(q.background);
  q.layers=q.layers.map(x=>{
    const {templateFile,...a}=x;
    if(templateFile!==undefined){
      if(Object.hasOwn(a,'template8'))throw Error('choose exactly one opaque template per layer');
      a.template8=local(templateFile,'.mask8');
    }
    return a;
  });
  q.anchors=q.anchors.map(x=>{
    const {maskFiles,...a}=png(x);
    if(maskFiles!==undefined){
      if(a.masks!==undefined||!maskFiles||Object.keys(maskFiles).length>4)throw Error('use explicit mask files or inline visible masks, not both');
      a.masks=Object.fromEntries(Object.entries(maskFiles).map(([k,v])=>[k,local(v,'.mask8')]));
    }
    return a;
  });
  q.witnesses=q.witnesses.map(png);
  return q;
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const q=parse(realpathSync(args[1])),s={images:[]},tool=createMotionFill({GtaError:Error,s}),
    p=tool.api.plan(q),h=p.state==='checked'?tool.api.handoff(p):null,files={};
  const want=args.length===6?Number(args[5]):p.clock?p.failedFrames?.[0]??p.clock.firstFrame+1:null,
    f=p.clock?tool.api.frame(p,want):null;
  if(f?.images)for(const [k,v] of Object.entries(f.images)){
    if(!v.image)continue;
    const b=Buffer.from(s.images[v.image-1].data,'base64');
    if(sum(b)!==v.sha256)throw Error('exact PNG receipt mismatch');
    files[k+'-review.png']=b;
  }
  let movie=null;
  if(h){
    const m=encodeNativeRgbMov(tool.picture(p),h);
    movie=m.format;files['witnessed-motion-fill.mov']=m.file;files['native-motion-addresses.json']=pack(h);
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:h?'delivered':'blocked',plan:p,diagnostic:f,movie,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,fillKey:p.fillKey??null,failedFrames:p.failedFrames??[],reason:p.reason??null,files:[...Object.keys(files),'report.json']}).trim());
  return h?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=main();}
  catch(e){console.error('motion fill: '+e.message);process.exitCode=2;}
}
