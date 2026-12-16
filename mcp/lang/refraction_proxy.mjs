// Finite refracted-interface depth proxy. The caller supplies the same pure transport as inverse trace.
import {crc32,deflateSync} from 'node:zlib';

const MAX_PATH=500,NEAR=.005,TIE=1e-7,DIVIDE=4;
const defaultColours=['#56b2f6','#ef9f51','#a4db8b','#de86c8','#f0ab67','#82dada','#ab9df7','#f88183'];
const classes=['near','far','tie','unoccupied','apertureEntry','apertureExit','edgeEntry','edgeExit',
  'tirEntry','tirExit','critical','away','pathClip'];
const diagnostic={unoccupied:[31,43,59],tie:[247,96,189],apertureEntry:[38,29,53],apertureExit:[54,31,49],
  edgeEntry:[111,91,57],edgeExit:[130,72,48],tirEntry:[55,48,111],tirExit:[80,46,124],
  critical:[134,87,55],away:[22,32,49],pathClip:[55,58,74]};
const shade=[.88,1,.77,.94,.71,.83];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const local=(B,v)=>B.axes.map(a=>dot(a,v));
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const colour=x=>[1,3,5].map(i=>parseInt(x.slice(i,i+2),16));

function build(B){
  return {...B,axes:[B.frame.right,B.frame.forward,B.frame.up],rgb:colour(B.colour??defaultColours[B.i%defaultColours.length])};
}
function hit(o,d,B,end){
  const O=local(B,sub(o,B.frame.pos)),D=local(B,d);
  let lo=-Infinity,hi=Infinity,front=0,back=0;
  for(let k=0;k<3;k++){
    const x=D[k];
    if(Math.abs(x)<1e-12){
      if(O[k]<B.min[k]||O[k]>B.max[k])return null;
      continue;
    }
    const a=(B.min[k]-O[k])/x,b=(B.max[k]-O[k])/x;
    const enter=x>0?a:b,exit=x>0?b:a;
    if(enter>lo){lo=enter;front=k*2+(x<0?1:0);}
    if(exit<hi){hi=exit;back=k*2+(x<0?0:1);}
    if(lo>hi)return null;
  }
  if(lo>=NEAR&&lo<end)return {index:B.i,t:lo,face:front,col:B.rgb};
  if(lo<NEAR&&hi>=NEAR&&hi<end)return {index:B.i,t:hi,face:back,col:B.rgb};
  return null;
}
function gather(o,d,boxes,end,stats){
  const hits=[];
  if(end>NEAR)for(const B of boxes){
    const x=hit(o,d,B,end);if(x){hits.push(x);stats[B.i][0]++;}
  }
  return hits;
}
function classifyFailure(r){
  if(r.reason==='aperture_miss')return r.limiting==='entry'?'apertureEntry':'apertureExit';
  if(r.reason==='near_aperture_edge')return r.limiting==='entry'?'edgeEntry':'edgeExit';
  if(r.reason==='total_internal_reflection')return r.stage==='entry'?'tirEntry':'tirExit';
  if(r.reason==='critical_or_grazing')return 'critical';
  if(r.reason==='backward_or_grazing_pixel_ray')return 'away';
  return 'unoccupied';
}
function png(w,h,rgb,label){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*3,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('tEXt',
    Buffer.from('Comment\x00'+label)),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const extend=(r,x,y)=>{
  r[0]=Math.min(r[0],x);r[1]=Math.min(r[1],y);
  r[2]=Math.max(r[2],x+1);r[3]=Math.max(r[3],y+1);
};

export function renderRefractionProxy({camera,boxes,width,height,compareMatched,focus,ray,makeImage,
  labels=compareMatched?['matched-index control','refracted']:['refracted'],
  imageLabel='AUTEUR OFFLINE REFRACTION PROXY ONLY; NOT GAME CAPTURE. Matched-index control first when present.'}){
  const model=boxes.map(build),near=model.filter(b=>b.medium==='near'),far=model.filter(b=>b.medium==='far');
  const order=labels,
    totalW=width*order.length+DIVIDE*(order.length-1),
    pixels=makeImage?Buffer.alloc(totalW*height*3,14):null,
    focusMap=new Map(focus.map((id,k)=>[model.find(b=>b.id===id).i,k])),empty=()=>[Infinity,Infinity,-Infinity,-Infinity],
    coords=(r)=>r[0]===Infinity?null:[r[0]/width,r[1]/height,r[2]/width,r[3]/height];
  function tile(k){
    const occlusion=model.map(()=>[0,0,0,0,0]),projected=focus.map(empty),visible=focus.map(empty),
      counts=Object.fromEntries(classes.map(c=>[c,0])),
      opticalPaths=Object.fromEntries([...classes.slice(3).filter(k=>k!=='unoccupied'),'transmitted'].map(c=>[c,0]));
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const sample=ray([(x+.5)*camera.w/width,(y+.5)*camera.h/height],compareMatched&&k===0),
        a=gather(sample.eye??camera.pos,sample.ray,near,Math.min(MAX_PATH,sample.preM),occlusion),
        b=sample.dir?gather(sample.exit,sample.dir,far,MAX_PATH-sample.depthAtExit,occlusion):[];
      for(const row of a)if(focusMap.has(row.index))extend(projected[focusMap.get(row.index)],x,y);
      for(const row of b)if(focusMap.has(row.index))extend(projected[focusMap.get(row.index)],x,y);
      const beyond=(sample.preM>=MAX_PATH&&sample.preM!==Infinity)||sample.depthAtExit>=MAX_PATH;
      const path=beyond?'pathClip':sample.dir?'transmitted':classifyFailure(sample);
      if(Object.hasOwn(opticalPaths,path))opticalPaths[path]++;
      const group=a.length?a:b,matched=a.length?'near':'far';
      let ink,status;
      if(group.length){
        let t=Infinity;
        for(const z of group)t=Math.min(t,z.t);
        const first=group.filter(z=>Math.abs(z.t-t)<=TIE);
        for(const hit of group)if(hit.t-t>TIE)occlusion[hit.index][3]++;
        if(a.length)for(const hit of b)occlusion[hit.index][2]++;
        if(first.length>1){
          first.forEach(z=>occlusion[z.index][4]++);status='tie';ink=diagnostic.tie;
        }else{
          const z=first[0];
          occlusion[z.index][1]++;status=matched;ink=z.col.map(v=>Math.round(v*shade[z.face]));
          if(focusMap.has(z.index))extend(visible[focusMap.get(z.index)],x,y);
        }
      }else{
        status=path==='transmitted'?'unoccupied':path;
        ink=diagnostic[status];
      }
      counts[status]++;
      if(pixels){
        const i=(y*totalW+x+k*(width+DIVIDE))*3;
        [pixels[i],pixels[i+1],pixels[i+2]]=ink;
      }
    }
    return {sampleClasses:counts,opticalPaths,stats:occlusion,focusProjected:projected.map(coords),focusVisible:visible.map(coords)};
  }
  const frames=order.map((_,k)=>tile(k));
  return {order,frames,palette:model.map(b=>({id:b.id,medium:b.medium,rgb:b.rgb})),diagnostic:structuredClone(diagnostic),
    viewport:{width,height,sourceWidth:camera.w,sourceHeight:camera.h,
      preserveAspect:width*camera.h===height*camera.w,
      stats:['projected','visible','hiddenByNearMedium','hiddenInSameMedium','tied']},
    sheet:{width:totalW,height},png:pixels&&png(totalW,height,pixels,imageLabel)};
}
