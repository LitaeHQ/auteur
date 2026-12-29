// Local lossless sRGB-code picture delivery. No arbitrary URLs, hardware, or source collection.
import {mkdtempSync,readFileSync,statSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {probeVideo} from '../post/conform-edit-picture.mjs';
const sum=b=>createHash('sha256').update(b).digest('hex');
function bounded(p){
  const n=statSync(p);
  if(!n.isFile()||n.size<1||n.size>32*1024*1024)throw Error('native movie exceeds local bound');
  return readFileSync(p);
}
export function encodeNativeRgbMov(buffers,handoff){
  if(!Array.isArray(buffers)||!buffers.length||buffers.length>64)throw Error('invalid native RGB frame count');
  const [ww,hh]=handoff.size;
  if(!Number.isInteger(ww)||!Number.isInteger(hh)||ww<1||hh<1||ww*hh>76800||
     !buffers.every(b=>Buffer.isBuffer(b)&&b.length===ww*hh*3))throw Error('invalid native RGB raster');
  const temp=mkdtempSync(join(tmpdir(),'auteur-native-rgb-review-'));
  try{
    const [w,h]=handoff.size,{num,den}=handoff.clock,file=join(temp,'insert.mov'),rgb=Buffer.concat(buffers);
    const call=(cmd,opts,maxBuffer=2**20,input)=>spawnSync(cmd,opts,{maxBuffer,input,timeout:300000,windowsHide:true});
    const encode=call('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe',
      '-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',num+'/'+den,'-i','pipe:0',
      '-map','0:v:0','-an','-sn','-dn','-c:v','png','-pix_fmt','rgb24','-threads','1',
      '-video_track_timescale',String(num),'-f','mov',file],2**20,rgb);
    if(encode.error||encode.status!==0)throw Error('cannot deliver source-rate RGB MOV: '+String(encode.error??encode.stderr).slice(0,320));
    const v=probeVideo(file,num/den,buffers.length,true,64);
    if(v.width!==w||v.height!==h||v.frames!==buffers.length||v.codec!=='png'||v.pixelFormat!=='rgb24'||
      BigInt(v.frameRate[0])*BigInt(den)!==BigInt(v.frameRate[1])*BigInt(num)||v.firstTimestamp!=='0')
      throw Error('MOV source raster, native clock, PNG/RGB encoding or count changed');
    const decode=call('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0',
      '-use_absolute_path','0','-noautorotate','-i',file,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
      '-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],rgb.length+8192);
    if(decode.error||decode.status!==0||!decode.stdout.equals(rgb))throw Error('independent movie decode differs from checked composite bytes');
    return {file:bounded(file),format:{...v,audio:false,retimed:false,exactDecodedRgbSha256:sum(rgb)}};
  }finally{rmSync(temp,{force:true,recursive:true});}
}
