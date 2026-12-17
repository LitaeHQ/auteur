// Strict bounded opaque SDR image import for offline supplied-media pipelines.
import {createHash} from 'node:crypto';
import {decodeStill} from './modules/capture.mjs';
const PNG=Buffer.from('89504e470d0a1a0a','hex'),types=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
const sha=x=>createHash('sha256').update(x).digest('hex');
export function opaqueRGBA(px,n){
  const out=Buffer.alloc(4*n);
  for(let i=0;i<n;i++){px.copy(out,4*i,3*i,3*i+3);out[4*i+3]=255;}
  return out;
}
export function decodeSuppliedRGB(f,w,h,budget,need){
  need((f.png===undefined)!==(f.rgb8===undefined),'supply exactly one opaque PNG or RGB8 for a native frame');
  const raster=f.png??f.rgb8;
  need(typeof raster==='string'&&raster.length>0&&raster.length%4===0&&raster.length<=budget.left&&
    /^[A-Za-z0-9+/]+={0,2}$/.test(raster),'bad base64 or decoded footage request budget');
  budget.left-=raster.length;
  const source=Buffer.from(raster,'base64');
  need(source.toString('base64')===raster,'noncanonical input encoding');
  if(f.rgb8!==undefined){
    need(source.length===w*h*3,'raw RGB does not match the declared native raster');
    return {rgb:source,sourceSha256:sha(source)};
  }
  need(source.subarray(0,8).equals(PNG),'missing PNG signature');
  let i=8,count=0,srgb=false;
  while(i+12<=source.length){
    const l=source.readUInt32BE(i),stop=i+12+l,t=source.toString('ascii',i+4,i+8);
    need(++count<=2048&&stop<=source.length&&types.has(t),'unsupported PNG mode, color profile or chunk count');
    if(t==='sRGB'){need(!srgb&&l===1&&source[i+8]<=3,'invalid PNG sRGB chunk');srgb=true;}
    i=stop;
  }
  need(i===source.length,'trailing PNG bytes');
  let img;
  try {img=decodeStill({width:w,height:h,data:raster,bytes:source.length,mimeType:'image/png'},480);}
  catch(e){need(false,'cannot decode native opaque still: '+e.message);}
  const rgb=img.channels===3?img.px:Buffer.alloc(w*h*3);
  if(img.channels!==3)for(let k=0;k<w*h;k++)img.px.copy(rgb,3*k,4*k,4*k+3);
  return {rgb,sourceSha256:sha(source)};
}
