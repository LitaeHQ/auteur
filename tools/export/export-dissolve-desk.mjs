#!/usr/bin/env node
// Recompute an approved native overlap and write actual lossless sources, mix and linked OTIO.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,relative,isAbsolute,resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createDissolveDesk} from '../../mcp/lang/modules/dissolve_desk.mjs';
import {encodeNativeRgbMov} from '../lib/native-rgb-mov.mjs';

const sum=a=>createHash('sha256').update(a).digest('hex'),pack=x=>JSON.stringify(x,null,2)+'\n';
const usage='Usage: node tools/export/export-dissolve-desk.mjs --spec inputs.json --out NEW_DIR [--frame EDIT_FRAME]';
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
  let budget=5*1024*1024;
  for(const s of ['out','in']){
    if(!Array.isArray(q[s]?.frames)||q[s].frames.length>36)throw Error('a bounded native image sequence is required for '+s);
    q[s].frames=q[s].frames.map(x=>{
      if(!Object.hasOwn(x,'pngFile'))return x;
      const {pngFile,...f}=x;
      if(typeof pngFile!=='string'||pngFile.length>180||!pngFile.toLowerCase().endsWith('.png')||
        isAbsolute(pngFile)||pngFile.includes('\\')||pngFile.includes(':')||pngFile.split('/').some(z=>!z||z==='..'||z==='.')||
        Object.hasOwn(f,'png')||Object.hasOwn(f,'rgb8'))throw Error('need one explicit local regular PNG per native sample');
      const p=realpathSync(resolve(root,pngFile)),r=relative(root,p);
      if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))throw Error('PNG resolves outside the specification directory');
      const b=read(p,budget);budget-=b.length;
      return {...f,png:b.toString('base64')};
    });
  }
  return q;
}
function main(){
  const args=process.argv.slice(2);
  if(![4,6].includes(args.length)||args[0]!=='--spec'||args[2]!=='--out'||
    args.length===6&&(args[4]!=='--frame'||!/^\d{1,9}$/.test(args[5]))){console.error(usage);return 2;}
  const plan=parse(realpathSync(args[1])),s={images:[]},tool=createDissolveDesk({GtaError:Error,s}),
    p=tool.api.plan(plan),handoff=p.state==='checked'?tool.api.handoff(p):null;
  const want=args.length===6?Number(args[5]):p.clock?p.clock.firstFrame+plan.before+Math.floor(plan.overlap/2):null,
    f=p.clock?tool.api.frame(p,want):null,files={},media={};
  if(f?.images)for(const [k,v] of Object.entries(f.images)){
    if(!v.image)continue;
    const b=Buffer.from(s.images[v.image-1].data,'base64');
    if(sum(b)!==v.sha256)throw Error('exact PNG receipt mismatch');
    files[k+'-review.png']=b;
  }
  if(handoff){
    const t=tool.frames(p),settings={size:handoff.recipe.size,clock:handoff.clock},
      requested={'outgoing-handles.mov':t.out,'incoming-handles.mov':t.in,'baked-overlap.mov':t.mix,'checked-dissolve.mov':t.picture};
    for(const [k,b] of Object.entries(requested)){
      const out=encodeNativeRgbMov(b,settings);media[k]=out.format;files[k]=out.file;
    }
    files['dissolve.otio']=pack(t.otio);
    files['native-dissolve-map.json']=pack(handoff);
  }
  const artifacts=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,{sha256:sum(b),bytes:Buffer.byteLength(b)}])),
    out={state:handoff?'delivered':'blocked',plan:p,selectedFrame:f,media,artifacts};
  const dest=resolve(args[3]);
  mkdirSync(dest);
  for(const [k,v] of Object.entries(files))writeFileSync(join(dest,k),v,{flag:'wx'});
  writeFileSync(join(dest,'report.json'),pack(out),{flag:'wx'});
  console.log(pack({state:out.state,renderKey:p.renderKey??null,selected:p.selected??null,reason:p.reason??null,files:[...Object.keys(files),'report.json']}).trim());
  return handoff?0:1;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{process.exitCode=main();}
  catch(e){console.error('dissolve desk: '+e.message);process.exitCode=2;}
}
