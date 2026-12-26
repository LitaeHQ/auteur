#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install} from '../../mcp/lang/modules/lens_turnover.mjs';
import {install as makeLens} from '../../mcp/lang/modules/lens_warp.mjs';
import {axesFromRotation,toLocal} from '../../mcp/lang/modules/spatial.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {encodeSdrProofRgba} from '../../mcp/lang/modules/caption_desk.mjs';
import {decodeSuppliedRGB,opaqueRGBA} from '../../mcp/lang/supplied-raster.mjs';
import {markerComponents} from '../../mcp/lang/marker-components.mjs';
import {createFloat32Scanlines} from '../post/float32-openexr.mjs';
import {decodeReviewJSON} from '../post/read-review-bag.mjs';

const tool=install({GtaError:Error}),lens=makeLens({GtaError:Error}),warp=lens.globals.lensWarp;
const sha=b=>createHash('sha256').update(b).digest('hex'),bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('lens turnover: '+why);},same=(a,b)=>witnessDigest(a)===witnessDigest(b);
const rad=Math.PI/180,clean=n=>Object.is(n,-0)?0:n,
  reportNum=n=>clean(Number(n.toFixed(7))),dist=(a,b)=>Math.hypot(...a.map((x,j)=>x-b[j]));
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b)),srgb=Array.from({length:256},(_,i)=>(i/=255)<=.04045?i/12.92:((i+.055)/1.055)**2.4);
const encode8=v=>clamp(Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055)),0,255);

function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function localPath(root,name){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit input must stay inside the local spec directory without symlinks');
  return actual;
}
function requireSquarePng(b){
  let i=8,found=false;
  while(i+12<=b.length){
    const len=b.readUInt32BE(i),end=i+12+len;
    if(end>b.length)break; // shared decoder will refuse malformed chunks
    if(b.toString('ascii',i+4,i+8)==='pHYs'){
      need(!found&&len===9&&b.readUInt32BE(i+8)>0&&b.readUInt32BE(i+8)===b.readUInt32BE(i+12)&&b[i+16]<=1,
        'optical source must declare equal horizontal and vertical sample density');
      found=true;
    }
    i=end;
  }
}
function encode(w,h,b){return encodeSdrProofRgba(w,h,opaqueRGBA(b,w*h));}
const inSensor=(xy,w,h,pad=1.5)=>xy[0]>=pad&&xy[0]<=w-pad&&xy[1]>=pad&&xy[1]<=h-pad;
function ideal(view,center,item){
  const [x,y,z]=toLocal({...axesFromRotation(view.rotDeg),pos:view.pos},item.world);
  if(y<.08||y>500)return null;
  const f=view.size[1]/(2*Math.tan(view.fov*rad/2));
  const xy=[center[0]+x*f/y,center[1]-z*f/y];
  return inSensor(xy,...view.size)?xy:null;
}
function sector(xy,center){
  if(Math.abs(xy[0]-center[0])<1.5||Math.abs(xy[1]-center[1])<1.5)return null;
  return +(xy[0]>=center[0])+2*+(xy[1]>=center[1]);
}
function samples(x,w,h,footage){
  const X=clamp(x.sx-.5,0,w-1),Y=clamp(x.sy-.5,0,h-1),a=Math.floor(X),b=Math.floor(Y),u=X-a,v=Y-b,
    p=3*(b*w+a),q=3*(b*w+Math.min(w-1,a+1)),r=3*(Math.min(h-1,b+1)*w+a),s=3*(Math.min(h-1,b+1)*w+Math.min(w-1,a+1));
  return [0,1,2].map(j=>encode8((srgb[footage[p+j]]*(1-u)+srgb[footage[q+j]]*u)*(1-v)
    +(srgb[footage[r+j]]*(1-u)+srgb[footage[s+j]]*u)*v));
}
function makeMap(model,view,mode,support){
  const [w,h]=view.size,center=view.opticalCenter.map((v,j)=>v*view.size[j]),unit=Math.hypot(w,h)/2,
    inv=lens.pixelSampler(model,view,mode),{data,offsets,scanlineStart}=createFloat32Scanlines(w,h,['R','G','B'],{
      comments:'Auteur measured '+mode+'; R,G: source lower-left edge UV; B: 1 within measured radius, .5 modeled only, 0 invalid',
    }),sampleIndex=mode==='undistort'?new Float32Array(w*h*2):null,mask=mode==='undistort'?Buffer.alloc(w*h*3):null;
  const count={witnessed:0,modeledOnly:0,invalid:0};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const q=inv.at(x+.5,y+.5),i=scanlineStart(y)+4*x,j=y*w+x,
      coordinate=mode==='undistort'?[x+.5,y+.5]:[q.sx,q.sy],radius=q.b===0?Infinity:dist(coordinate,center)/unit,
      confidence=q.b===0?0:radius<=support+1e-10?1:.5;
    count[confidence===1?'witnessed':confidence===.5?'modeledOnly':'invalid']++;
    // Use the actually serialized Float32 UV to create the delivered RGB. A
    // rectified plate therefore replays from the EXR map rather than hidden doubles.
    const u=Math.fround(q.u),v=Math.fround(q.v);
    data.writeFloatLE(u,i+offsets.R);data.writeFloatLE(v,i+offsets.G);data.writeFloatLE(confidence,i+offsets.B);
    if(sampleIndex){
      sampleIndex[2*j]=confidence?u:-2;sampleIndex[2*j+1]=confidence?v:-2;
      const gray=confidence===1?255:confidence===.5?128:0;
      mask.fill(gray,3*j,3*j+3);
    }
  }
  return {data,count,sampleIndex,mask};
}
function applyMap(map,plate,w,h){
  const out=Buffer.alloc(w*h*3);
  for(let i=0;i<w*h;i++){
    const u=map.sampleIndex[2*i],v=map.sampleIndex[2*i+1];
    if(u!==-2)out.set(samples({sx:u*w,sy:(1-v)*h},w,h,plate),i*3);
  }
  return out;
}

export function buildLensTurnover(input,root){
  root=realpathSync(root);
  const {m,r}=tool.local(tool.globals.lensTurnover.plan(input)),[w,h]=m.imageSize,
    center=m.opticalCenter.map((x,j)=>x*m.imageSize[j]),unit=Math.hypot(w,h)/2,G=m.gates;
  const base={format:'auteur.lens-turnover-report/1',title:r.title,inputSha256:r.inputSha256,imageSize:r.imageSize,transfer:r.transfer,scope:r.scope,
    geometry:{verticalFovDeg:m.verticalFovDeg,opticalCenter:m.opticalCenter,poseEstimated:false,tangentialVerified:null,gameVerified:null},artifacts:null};
  const failures=[],viewInputs={},sources=[],E=new Set(),cols={leftTop:0,rightTop:1,leftBottom:2,rightBottom:3},
    sampleBud={left:34<<20},decode=(b,budget)=>decodeSuppliedRGB({png:b.toString('base64')},w,h,budget,need).rgb;
  const blocked=(detail={})=>({blocked:{...base,...detail,state:'withheld',failures}});
  for(const [j,p] of m.plates.entries()){
    const b=file(localPath(root,p.file),5<<20);
    need(sha(b)===p.sha256,'pinned actual lens photograph digest differs: '+p.id);
    requireSquarePng(b);
    const rgb=decode(b,sampleBud),rgbSha=sha(rgb),view={pos:p.pos,rotDeg:p.rotDeg,fov:m.verticalFovDeg,size:m.imageSize,opticalCenter:m.opticalCenter},
      observed=markerComponents(rgb,p.marks,j,w,h,m.detector);
    if(E.has(rgbSha))failures.push({plate:p.id,reason:'duplicate_decoded_media_cannot_be_an_independent_view'});
    E.add(rgbSha);viewInputs[p.id]=view;
    const marks=p.marks.map(mark=>{
      const xy=ideal(view,center,mark),actual=observed.points[mark.id];
      if(!xy)failures.push({plate:p.id,mark:mark.id,reason:'ideal_mark_outside_native_sensor'});
      if(!actual)failures.push({plate:p.id,mark:mark.id,reason:'source_marker_missing_or_ambiguous',diagnostic:observed.diagnostic[mark.id]});
      return {...mark,ideal:xy,actual,diagnostic:observed.diagnostic[mark.id]};
    });
    const checkQuadrants=[0,0,0,0],calibrationQuadrants=[0,0,0,0];
    for(const mark of marks)if(mark.ideal){
      const k=sector(mark.ideal,center);
      if(k!==null)(mark.role==='check'?checkQuadrants:calibrationQuadrants)[k]=Math.max(
        (mark.role==='check'?checkQuadrants:calibrationQuadrants)[k],dist(mark.ideal,center)/unit);
    }
    const thresholds=p.role==='calibration'?[checkQuadrants,calibrationQuadrants]:[checkQuadrants];
    if(thresholds.some(q=>q.some(v=>v<G.minWitnessRadius)))
      failures.push({plate:p.id,reason:'edge_witnesses_do_not_span_all_quadrants',
        minimum:G.minWitnessRadius,checkQuadrants:checkQuadrants.map(reportNum),calibrationQuadrants:calibrationQuadrants.map(reportNum)});
    sources.push({id:p.id,role:p.role,rgb,view,marks,sourceSha256:p.sha256,decodedRgbSha256:rgbSha,checkQuadrants,calibrationQuadrants});
  }
  const suppliedRows=sources.map(({rgb,view,marks,...e})=>({...e,surveyedPose:{pos:view.pos,rotDeg:view.rotDeg}}));
  if(failures.length)return blocked({source:suppliedRows});

  // Only training plates can ever reach the model fit. Reserved point rows
  // are check-only and each physically separate test photo bypasses fit completely.
  const calibration=sources.filter(p=>p.role==='calibration'),
    fitInputs={views:Object.fromEntries(calibration.map(p=>[p.id,p.view])),
      marks:calibration.flatMap((p,i)=>p.marks.map((m,j)=>({id:'m'+i+'k'+j,view:p.id,world:m.world,pixel:m.actual,use:m.role}))),
      maxFitPx:G.fitPx,maxCheckPx:G.reservedPx};
  const model=warp.fit(fitInputs);
  if(model.state!=='fitted'){
    failures.push({reason:'radial_fit_or_reserved_mark_withheld',fit:model});
    return blocked({source:suppliedRows});
  }
  const support=Math.min(model.model.supportRadius,...sources.flatMap(p=>p.role==='calibration'?
    [...p.calibrationQuadrants,...p.checkQuadrants]:p.checkQuadrants));
  const before=[];
  for(const p of sources){
    const proj=warp.project(model,p.view,p.marks.map(m=>m.world)).rows;
    const rows=p.marks.map((r,j)=>{
      const v=proj[j],e=v.state==='modeled'&&v.inFrame?dist(v.pixel,r.actual):null,
        bound=p.role==='withheld'?G.externalPx:r.role==='fit'?G.fitPx:G.reservedPx;
      if(e===null||e>bound)failures.push({plate:p.id,mark:r.id,reason:p.role==='withheld'?
        'entirely_withheld_view_disagrees':'physical_calibration_plate_disagrees',errorPx:e===null?null:reportNum(e),maximumPx:bound});
      return {id:r.id,role:r.role,ideal:r.ideal.map(reportNum),actual:r.actual.map(reportNum),estimatedDistorted:v.pixel?.map(reportNum)??null,
        sourceDistortedResidualPx:e===null?null:reportNum(e),sourceToIdealErrorPx:reportNum(dist(r.actual,r.ideal)),sourcePixels:r.diagnostic.count};
    });
    before.push({plate:p.id,role:p.role,rows});
  }
  const locked={source:suppliedRows,calibration:{...model.model,
    supportRadius:support,supportRule:'min locked radial model support and minimum proven radius in each direction per view',
    quadrantOrder:Object.keys(cols),calibrationViews:calibration.map(p=>p.id),withheldViews:sources.filter(p=>p.role==='withheld').map(p=>p.id),
    fitMarks:fitInputs.marks.filter(x=>x.use==='fit').length,reservedMarks:model.checks.count}};
  if(failures.length)return blocked({...locked,measurements:before});
  const map=makeMap(model,sources[0].view,'undistort',support),
    inverse=makeMap(model,sources[0].view,'redistort',support),
    artifacts={'undistort.exr':map.data,'redistort.exr':inverse.data,'ideal-coverage.png':encode(w,h,map.mask)},outBudget={left:34<<20};
  const measurements=[];
  for(const [i,p] of sources.entries()){
    const file=p.id+'-rectified.png',pixels=applyMap(map,p.rgb,w,h);
    const png=encode(w,h,pixels),readBack=decode(png,outBudget),s=markerComponents(readBack,p.marks,i,w,h,m.detector);
    need(sha(readBack)===sha(pixels),'decoded delivered raster differs from exported PNG');
    const rows=before[i].rows.map((r,j)=>{
      const actual=s.points[r.id],e=actual?dist(actual,p.marks[j].ideal):null;
      if(e===null||e>G.rectifiedPx)failures.push({plate:p.id,mark:r.id,reason:'encoded_rectified_marker_failed',
        errorPx:e===null?null:reportNum(e),maximumPx:G.rectifiedPx,diagnostic:s.diagnostic[r.id]});
      return {...r,encodedPngMark:actual?.map(reportNum)??null,encodedToIdealErrorPx:e===null?null:reportNum(e)};
    });
    artifacts[file]=png;
    measurements.push({...before[i],rows,rectifiedRGBSha256:sha(readBack),file});
  }
  if(failures.length)return blocked({...locked,measurements});
  const report={...base,...locked,state:'verified-measured-lens-turnover',measurements,failures,
    stmap:{kind:'float32-exr',axes:'R/G lower-left source edge UV; B witnessed=1 modeled=0.5 invalid=0',direct:map.count,inverse:inverse.count,
      interpolation:'linear-light bilinear from encoded Float32 source UV to original native dimensions',invalidRGB:'black; see evidence mask'},
    artifacts:Object.fromEntries(Object.entries(artifacts).map(([name,b])=>[name,{sha256:sha(b),bytes:b.length}]))};
  return {report:{...report,sha256:witnessDigest(report)},artifacts};
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-lens-turnover.mjs --spec LENS.json --out NEW-directory | --verify EXISTING-directory');
  const cfg=resolve(args[1]),out=resolve(args[3]),mode=args[2],data=decodeReviewJSON(file(cfg,192<<10));
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new output directory required');
  const x=buildLensTurnover(data,dirname(cfg));
  if(x.blocked){process.exitCode=2;process.stdout.write(bytes(x.blocked));return;}
  const proof=bytes(x.report),all={...x.artifacts,'report.json':proof};
  if(mode==='--verify'){
    need(lstatSync(out).isDirectory()&&same(readdirSync(out).sort(),Object.keys(all).sort()),'existing turnover folder has unexpected assets');
    for(const [name,b] of Object.entries(all))
      need(file(join(out,name),6<<20).equals(b),'stored lens artifact differs from independent source replay: '+name);
  }else{
    mkdirSync(out,{mode:0o700});
    try{for(const [name,b] of Object.entries(all))writeFileSync(join(out,name),b,{mode:0o600,flag:'wx'});}
    catch(e){rmSync(out,{force:true,recursive:true});throw e;}
  }
  process.stdout.write(proof);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
