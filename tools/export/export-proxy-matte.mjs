#!/usr/bin/env node
// Render one virtual box-only object-selection/depth frame, not real image mattes.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install,matteBits } from '../../mcp/lang/modules/proxy_matte.mjs';
import { createFloat32Scanlines } from '../post/float32-openexr.mjs';

const layer='CryptoObject',metaKey='cryptomatte/'+matteBits(layer).toString(16).padStart(8,'0').slice(0,7)+'/';
const check=(ok,msg)=>{if(!ok)throw new Error('export proxy matte: '+msg);};
const rankChannel=(i,name)=>layer+String(Math.floor(i/2)).padStart(2,'0')+'.'+name;
const bitsColor=bits=>[bits&255,(bits>>>8)&255,(bits>>>16)&255].map(x=>(x+32)/287);

export function exportProxyMatte(spec) {
  const x=install({GtaError:Error}),p=x.globals.proxyMatte.plan(spec);
  if(p.state!=='planned')return {data:null,report:p};
  const v=x.sampler(p),{width:w,height:h,ranks}=v;
  const pairs=Array.from({length:ranks},(_,i)=>[rankChannel(i,i%2===0?'R':'B'),rankChannel(i,i%2===0?'G':'A')]);
  const pass=['R','G','B','A','Z',...pairs.flat()];
  const {data,offsets,scanlineStart}=createFloat32Scanlines(w,h,pass,{
    [metaKey+'name']:layer,[metaKey+'hash']:'MurmurHash3_32',[metaKey+'conversion']:'uint32_to_float32',
    [metaKey+'manifest']:JSON.stringify(p.manifest),
    comments:'Authored OBB proxies only; RGBA is a false-color proxy preview and Z is nearest axial metres (0 for background).',
  });
  const colors=new Map(Object.values(p.manifest).map(s=>[parseInt(s,16),bitsColor(parseInt(s,16))]));
  const slots=pairs.map(a=>a.map(k=>offsets[k])),totals=new Map();
  let filled=0,mixed=0,background=0;
  for(let y=0;y<h;y++){
    const row=scanlineStart(y);
    for(let i=0;i<w;i++){
      const q=v.at(i,y),base=row+4*i;
      if(q.ambiguousSubpixels||q.overflow)return {data:null,report:{...p,state:'blocked',
        reason:q.ambiguousSubpixels?'unresolved-coplanar-subsample':'insufficient-cryptomatte-ranks',
        failure:{pixel:[i,y],ambiguousSubpixels:q.ambiguousSubpixels,requiredRanks:q.pairs.length}}};
      let cr=0,cg=0,cb=0,alp=0;
      for(const [rank,r] of q.pairs.entries()){
        const [a,b]=slots[rank],coverage=r.coverage;
        data.writeUInt32LE(r.bits,base+a);data.writeFloatLE(coverage,base+b);
        if(r.name!==null){
          totals.set(r.name,(totals.get(r.name)??0)+coverage);
          const c=colors.get(r.bits);
          alp+=coverage;cr+=c[0]*coverage;cg+=c[1]*coverage;cb+=c[2]*coverage;
        }
      }
      data.writeFloatLE(cr,base+offsets.R);data.writeFloatLE(cg,base+offsets.G);data.writeFloatLE(cb,base+offsets.B);
      data.writeFloatLE(alp,base+offsets.A);data.writeFloatLE(q.depthM??0,base+offsets.Z);
      if(alp>0)filled++;else background++;
      if(q.pairs.length>1)mixed++;
    }
  }
  return {data,report:{...p,state:'encoded',format:'openexr-float32-cryptomatte',matteLayer:layer,renderedPixels:w*h,
    filledPixels:filled,mixedPixels:mixed,backgroundPixels:background,coveragePixels:Object.fromEntries([...totals.entries()].sort()),
    depthUnits:'positive-camera-axis-metres-zero-for-unoccupied',sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length}};
}
function main(args) {
  check(args.length===4&&args[0]==='--spec'&&args[2]==='--out',
    'usage: node tools/export/export-proxy-matte.mjs --spec pass.json --out id-pass.exr');
  const f=statSync(args[1]),out=resolve(args[3]);
  check(f.isFile()&&f.size>0&&f.size<=256*1024&&out.toLowerCase().endsWith('.exr'),'need bounded JSON and OpenEXR output');
  const r=exportProxyMatte(JSON.parse(readFileSync(args[1],'utf8')));
  if(r.data)writeFileSync(out,r.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e) {process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
