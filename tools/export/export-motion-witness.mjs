#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {install} from '../../mcp/lang/modules/motion_witness.mjs';
import {install as makeLandmarks} from '../../mcp/lang/modules/landmarks.mjs';
import {axesFromRotation} from '../../mcp/lang/modules/spatial.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {markerComponents} from '../../mcp/lang/marker-components.mjs';
import {decodeSuppliedRGB} from '../../mcp/lang/supplied-raster.mjs';
import {decodeReviewJSON} from '../post/read-review-bag.mjs';

const tool=install({GtaError:Error}),solve=makeLandmarks({GtaError:Error}).globals.landmarks.triangulate;
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('motion witness: '+why);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),rad=Math.PI/180;
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i])),dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),round=n=>+n.toFixed(7);
const glp=([x,y,z])=>[x,z,-y].map(Math.fround);
const wp=([x,y,z])=>[x,-z,y].map(v=>Object.is(v,-0)?0:v);
const min=n=>[0,1,2].map(j=>Math.min(...n.map(x=>x[j])));
const max=n=>[0,1,2].map(j=>Math.max(...n.map(x=>x[j])));
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function localSource(root,name,max){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit PNG must stay inside the local spec directory without symlinks');
  return file(actual,max);
}
function lens(c,size){
  const {right,forward,up}=axesFromRotation(c.rotDeg),f=size[1]/(2*Math.tan(c.fov*rad/2));
  return {right,forward,up,f,center:size.map(x=>x/2),pos:c.pos};
}
function project(l,world,actual,limit){
  if(!actual)return {actual:null,expected:null,errorPx:null,depthM:null};
  const d=world.map((x,i)=>x-l.pos[i]),z=dot(d,l.forward);
  if(z<.05||z>limit)return {actual,expected:null,errorPx:null,depthM:round(z)};
  const uv=[l.center[0]+l.f*dot(d,l.right)/z,l.center[1]-l.f*dot(d,l.up)/z];
  return {actual,expected:uv.map(round),errorPx:dist(uv,actual),depthM:round(z)};
}
function glb(ids,clock,tracks){
  const [a,b]=[clock.num,clock.den],times=Array.from({length:clock.frames},(_,i)=>Math.fround(i*b/a));
  need(times.every((v,i)=>Math.abs(v-i*b/a)<=1e-6&&(!i||v>times[i-1])),'editable exported time samples exceed native tick precision budget');
  const array=[],accessors=[],view=[];
  let at=0;
  function floats(values,type,aMin,aMax){
    const q=Buffer.alloc(values.length*4);values.forEach((v,i)=>q.writeFloatLE(v,i*4));
    const k=view.length;view.push({buffer:0,byteOffset:at,byteLength:q.length});at+=q.length;array.push(q);
    const i=accessors.length;accessors.push({bufferView:k,componentType:5126,count:values.length/(type==='SCALAR'?1:3),type,min:aMin,max:aMax});return i;
  }
  const clockIndex=floats(times,'SCALAR',[0],[times.at(-1)]),samplers=[],channels=[],nodes=[];
  for(const [i,id] of ids.entries()){
    const s=tracks[id].map(k=>k.gltf);
    const output=floats(s.flat(),'VEC3',min(s),max(s));
    nodes.push({name:id,translation:s[0],extras:{source:'authored-marker-label'}});
    samplers.push({input:clockIndex,output,interpolation:'STEP'});channels.push({sampler:i,target:{node:i,path:'translation'}});
  }
  const obj={asset:{version:'2.0',generator:'Auteur witnessed motion'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,
    animations:[{name:'Sampled native marker motion',samplers,channels}],bufferViews:view,accessors,buffers:[{byteLength:at}],extras:{
      sourceClock:{num:a,den:b,firstFrame:clock.firstFrame,frames:clock.frames},coordinates:'glTF XYZ = authored X, Z, -Y',betweenKeys:'step visualization only; not observed'}};
  const raw=Buffer.from(JSON.stringify(obj)),json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),bin=Buffer.concat(array);
  const hdr=Buffer.alloc(12);hdr.write('glTF');hdr.writeUInt32LE(2,4);hdr.writeUInt32LE(28+json.length+bin.length,8);
  const chunk=(tag,body)=>{const a=Buffer.alloc(8);a.writeUInt32LE(body.length,0);a.write(tag,4,'latin1');return Buffer.concat([a,body]);};
  return Buffer.concat([hdr,chunk('JSON',json),chunk('BIN\0',bin)]);
}
export function reconstructMotionWitness(input,root){
  root=realpathSync(root);
  const {cfg,r}=tool.local(tool.globals.motionWitness.plan(input)),[w,h]=cfg.imageSize,views=cfg.views,lenses=new Map(views.map(v=>[v.id,lens(v,cfg.imageSize)]));
  const training=views.filter(v=>v.role==='fit'),markers=[...cfg.controls,...cfg.targets],G=cfg.gates;
  const trainingViews=Object.fromEntries(training.map(({id,pos,rotDeg,fov})=>[id,{pos,rotDeg,fov,imageSize:cfg.imageSize}]));
  const tracks=Object.fromEntries(cfg.targets.map(({id})=>[id,[]])),failures=[],frames=[];
  const fail=(frame,why,detail)=>failures.push({frame,why,...detail});
  const budget={left:44<<20};
  for(const frame of cfg.frames){
    const observed={},rgbSeen=new Set(),source=[];
    for(const v of views){
      const input=frame.images[v.id],b=localSource(root,input.file,6<<20),digest=sha(b);
      need(digest===input.sha256,'pinned PNG digest differs in '+v.id+' at '+frame.frame);
      const {rgb}=decodeSuppliedRGB({png:b.toString('base64')},w,h,budget,need),rgbSha256=sha(rgb);
      if(rgbSeen.has(rgbSha256))fail(frame.frame,'same-decoded-image-cannot-be-an-independent-view',{view:v.id});
      rgbSeen.add(rgbSha256);
      observed[v.id]=markerComponents(rgb,markers,frame.frame,w,h,cfg.detector);
      source.push({view:v.id,role:v.role,pngSha256:digest,rgbSha256});
    }
    const fixed=[];
    for(const v of views)for(const m of cfg.controls){
      const O=observed[v.id],p=project(lenses.get(v.id),m.world,O.points[m.id],G.maxDepthM),
        pass=p.errorPx!==null&&p.errorPx<=G.fixedErrorPx;
      fixed.push({view:v.id,marker:m.id,pass,...p,diagnostic:O.diagnostic[m.id]});
      if(!pass)fail(frame.frame,'fixed-reference-contradiction',{view:v.id,marker:m.id});
    }
    const measured=[];
    for(const m of cfg.targets){
      const all=Object.fromEntries(views.map(v=>[v.id,observed[v.id].points[m.id]]));
      const missing=Object.entries(all).filter(([,p])=>!p).map(([v])=>({view:v,reason:observed[v].diagnostic[m.id].reason}));
      if(missing.length){
        fail(frame.frame,'missing-or-ambiguous-moving-marker',{marker:m.id,views:missing});
        measured.push({marker:m.id,state:'withheld',missing});continue;
      }
      const fitMarks=Object.fromEntries(training.map(v=>[v.id,all[v.id]]));
      const fit=solve({views:trainingViews,marks:{[m.id]:fitMarks},maxErrorPx:G.fitErrorPx,minBaselineM:G.minBaselineM,
        minAngleDeg:G.minAngleDeg,maxDepthM:G.maxDepthM,maxMPerPx:G.maxMPerPx,maxOutliers:0});
      const q=fit.rows[0];
      if(q.state!=='fitted'){
        fail(frame.frame,'fit-geometry-withheld',{marker:m.id,reason:q.reason});
        measured.push({marker:m.id,state:'withheld',fit:q});continue;
      }
      // Check the coordinates actually retained in the editable binary,
      // not a more flattering unquantized point or a fit including holdout.
      const gltf=glp(q.pos),world=wp(gltf);
      const reprojection=views.map(v=>{
        const p=project(lenses.get(v.id),world,all[v.id],G.maxDepthM),limit=v.role==='fit'?G.fitErrorPx:G.withheldErrorPx;
        const pass=p.errorPx!==null&&p.errorPx<=limit;
        if(!pass)fail(frame.frame,v.role==='withheld'?'withheld-camera-disagrees':'exported-fit-disagrees',{view:v.id,marker:m.id});
        return {view:v.id,role:v.role,...p,pass};
      });
      const pass=reprojection.every(v=>v.pass);
      measured.push({marker:m.id,state:pass?'sampled':'withheld',fitViews:training.map(v=>v.id),fitSensitivityMPerPx:q.linearizedMPerPx,
        fitParallaxDeg:q.angleDeg,frame:frame.frame,world,gltf,reprojection});
      if(pass){
        const prev=tracks[m.id].at(-1);
        if(prev&&prev.frame+1===frame.frame&&dist(prev.world,world)>m.maxStepM)
          fail(frame.frame,'sampled-displacement-contradicts-budget',{marker:m.id,distanceM:round(dist(prev.world,world)),maximumM:m.maxStepM});
        tracks[m.id].push({frame:frame.frame,world,gltf});
      }
    }
    frames.push({frame:frame.frame,source,fixed,measured});
  }
  for(const m of cfg.targets){
    const T=tracks[m.id];
    if(T.length!==r.clock.frames)continue;
    const spread=Math.max(...T.map(x=>dist(x.world,T[0].world)));
    if(spread<m.minTravelM)fail(r.clock.firstFrame,'required-sampled-movement-not-demonstrated',{marker:m.id,measuredM:round(spread),minimumM:m.minTravelM});
  }
  const fixed={format:'auteur.motion-witness-report/1',inputSha256:r.inputSha256,title:r.title,clock:r.clock,imageSize:cfg.imageSize,
    fixedAuthoredCameraViews:r.cameras,frames,scope:r.scope,acquisitionSyncVerified:null,entityIdentity:null,worldClearance:null,continuousMotion:null,gameVerified:null};
  if(failures.length)return {blocked:{...fixed,state:'withheld',failures,editable:null}};
  const movie=glb(r.markers,r.clock,tracks),report={...fixed,state:'verified-sampled-motion',failures,editable:{file:'motion.glb',sha256:sha(movie),
    coordinateMap:'glTF XYZ = authored X,Z,-Y',interpolation:'STEP',tracks:r.markers},nativeKeys:Object.fromEntries(r.markers.map(id=>[id,
      tracks[id].map(({frame,world})=>({frame,world}))]))};
  return {report:{...report,sha256:witnessDigest(report)},movie};
}
function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-motion-witness.mjs --spec track.json --out NEW-directory | --verify EXISTING-directory');
  const cfg=resolve(args[1]),out=resolve(args[3]),mode=args[2],data=decodeReviewJSON(file(cfg,320<<10));
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new output directory required');
  const x=reconstructMotionWitness(data,dirname(cfg));
  if(x.blocked){process.exitCode=2;process.stdout.write(bytes(x.blocked));return;}
  const proof=bytes(x.report);
  if(mode==='--verify'){
    need(lstatSync(out).isDirectory()&&same(readdirSync(out).sort(),['motion.glb','world-track.json']),'existing track folder has unexpected assets');
    need(file(join(out,'world-track.json'),4<<20).equals(proof)&&file(join(out,'motion.glb'),3<<20).equals(x.movie),
      'stored editable motion/receipt differs from independently replayed track');
  }else{
    mkdirSync(out,{mode:0o700});
    try{writeFileSync(join(out,'motion.glb'),x.movie,{mode:0o600,flag:'wx'});writeFileSync(join(out,'world-track.json'),proof,{mode:0o600,flag:'wx'});}
    catch(e){rmSync(out,{force:true,recursive:true});throw e;}
  }
  process.stdout.write(proof);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
