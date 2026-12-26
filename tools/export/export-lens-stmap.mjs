#!/usr/bin/env node
// Export an existing calibrated lens model as camera interchange, never an image warp.
import { readFileSync,statSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/lens_warp.mjs';
import { createFloat32Scanlines } from '../post/float32-openexr.mjs';

const must=(ok,why)=>{if(!ok)throw new Error('lens STMap: '+why);};
const format='auteur.lens-stmap/1';

export function exportLensSTMap(spec,mode) {
  must(spec&&typeof spec==='object'&&!Array.isArray(spec)&&Object.keys(spec).every(k=>['format','calibration','viewId'].includes(k))
    &&spec.format===format,'need format '+format+' with calibration and viewId');
  must(mode==='undistort'||mode==='redistort','choose undistort or redistort');
  const h=install({GtaError:Error}),result=h.globals.lensWarp.fit(spec.calibration);
  const scope={source:'supplied-lens-marks',mode,visualConfirmed:null,executed:false};
  if(result.state!=='fitted')return {data:null,report:{...scope,state:'blocked',reason:'calibration-not-fitted',fit:result}};
  const {viewId}=spec,views=spec.calibration.views;
  must(typeof viewId==='string'&&Object.hasOwn(views,viewId),'viewId must identify an original calibrated camera view');
  const sampler=h.pixelSampler(result,views[viewId],mode),[w,rows]=sampler.size;
  must(w<=4096&&rows<=4096&&w*rows<=8847360,'raster exceeds 4096 per side or 8,847,360 total texels');
  const {data,scanlineStart}=createFloat32Scanlines(w,rows,['B','G','R'],{
    comments:format+' '+mode+'; R,G: lower-left edge UV; B: 0 invalid, .5 beyond witness, 1 within witness radius'});
  const count={withinWitnessRadius:0,beyondWitnessRadius:0,outsideSampleCenters:0,outsideModel:0};
  for(let y=0;y<rows;y++) {
    const off=scanlineStart(y);
    for(let x=0;x<w;x++){
      const m=sampler.at(x+.5,y+.5),i=off+4*x;
      data.writeFloatLE(m.b,i);data.writeFloatLE(m.v,i+4*w);data.writeFloatLE(m.u,i+8*w);
      if(m.b===1)count.withinWitnessRadius++;
      else if(m.b===.5)count.beyondWitnessRadius++;
      else if(m.reason==='outside-model')count.outsideModel++;
      else count.outsideSampleCenters++;
    }
  }
  return {data,report:{...scope,state:'encoded',format:'openexr-float32-RGB',viewId,imageSize:[w,rows],
    sampleOrigin:'bottom-left-edge-uv',coverage:count,model:result.model,
    fitWithheldWorstPx:result.checks.maxPx,sha256:createHash('sha256').update(data).digest('hex'),
    bytes:data.length,limits:'Supplied optical model and coordinate data only. Outside measured radius is modeled, not independently witnessed. No picture read, rendered or changed.'}};
}
function main(args) {
  must(args.length===6&&args[0]==='--spec'&&args[2]==='--mode'&&args[4]==='--out',
    'usage: node tools/export/export-lens-stmap.mjs --spec lens.json --mode undistort|redistort --out map.exr');
  const f=statSync(args[1]),out=resolve(args[5]);
  must(f.isFile()&&f.size>=1&&f.size<=256*1024&&/\.exr$/i.test(out),'need bounded JSON spec and an .exr output');
  const x=exportLensSTMap(JSON.parse(readFileSync(args[1],'utf8')),args[3]);
  if(x.data)writeFileSync(out,x.data,{flag:'wx'});
  else process.exitCode=2;
  process.stdout.write(JSON.stringify(x.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
