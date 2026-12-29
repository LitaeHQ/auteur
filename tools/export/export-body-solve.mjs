#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chartOf,install} from '../../mcp/lang/modules/body_solve.mjs';
import {install as makeWitness} from '../../mcp/lang/modules/motion_witness.mjs';
import {witnessDigest} from '../../mcp/lang/modules/take_witness.mjs';
import {decodeReviewJSON} from '../post/read-review-bag.mjs';
import {reconstructMotionWitness} from './export-motion-witness.mjs';

const tool=install({GtaError:Error}),motion=makeWitness({GtaError:Error});
const sha=b=>createHash('sha256').update(b).digest('hex'),bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(v,why)=>{if(!v)throw Error('body solve: '+why);},same=(a,b)=>witnessDigest(a)===witnessDigest(b);
const radius=v=>Math.hypot(...v),add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
const mean=vs=>mul(vs.reduce(add,[0,0,0]),1/vs.length),unit=a=>mul(a,1/radius(a));
const reportNum=n=>Number(n.toFixed(7)),clean=n=>Object.is(n,-0)?0:n,toGltf=([x,y,z])=>[x,z,-y].map(Math.fround).map(clean);
const toWorld=([x,y,z])=>[x,-z,y].map(clean);
const lexical=(a,b)=>a<b?-1:a>b?1:0,idOrder=(a,b)=>lexical(a.id,b.id);

function localPath(root,name){
  const p=resolve(root,name),actual=realpathSync(p),r=relative(root,actual);
  need(p===actual&&r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'explicit input must stay inside the local spec directory without symlinks');
  return actual;
}
function file(p,max){const s=lstatSync(p);need(s.isFile()&&s.size>0&&s.size<=max,'need bounded regular file');
  const b=readFileSync(p);need(b.length===s.size,'input size changed');return b;}
function quoteSource(s,root){
  const spec=localPath(root,s.spec),body=file(spec,320<<10),p=localPath(root,s.folder);
  need(sha(body)===s.specSha256,'original motion specification does not match pinned bytes: '+s.id);
  need(lstatSync(p).isDirectory()&&same(readdirSync(p).sort(),['motion.glb','world-track.json']),s.id+' must be an exact Motion Witness folder');
  const old=file(join(p,'world-track.json'),4<<20),oldGlb=file(join(p,'motion.glb'),3<<20);
  need(sha(old)===s.receiptSha256,'original motion receipt does not match independently pinned bytes: '+s.id);
  const x=decodeReviewJSON(body),{cfg}=motion.local(motion.globals.motionWitness.plan(x));
  const result=reconstructMotionWitness(x,dirname(spec));
  if(result.blocked)return {blocked:{source:s.id,reason:'upstream_motion_witness_withheld',failures:result.blocked.failures.slice(0,20)}};
  const {report,movie}=result;
  need(old.equals(bytes(report))&&oldGlb.equals(movie),'original motion artifacts differ from actual source replay: '+s.id);
  const sourceLock={clock:report.clock,raster:cfg.imageSize,cameras:cfg.views.toSorted(idOrder),fixedControls:cfg.controls.toSorted(idOrder),
    ticks:report.frames.map(f=>({frame:f.frame,views:f.source.toSorted((a,b)=>a.view<b.view?-1:a.view>b.view?1:0),
      checkedFixed:f.fixed.toSorted((a,b)=>lexical(a.view+' '+a.marker,b.view+' '+b.marker))}))};
  return {cfg,report,sourceLock,receipt:{id:s.id,receiptSha256:s.receiptSha256,specSha256:s.specSha256,
    originalInputSha256:report.inputSha256,motionGLBSha256:report.editable.sha256}};
}

// Horn's proper orthogonal solution. Decouple a deterministic symmetric
// eigensolve from landmark detection; the independent body witness
// never enters covariance. Largest *algebraic* eigenvalue, not magnitude.
function topEigen(A){
  const V=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>+(i===j)));
  for(let k=0;k<64;k++){
    let i=0,j=1;
    for(let p=0;p<4;p++)for(let q=p+1;q<4;q++)if(Math.abs(A[p][q])>Math.abs(A[i][j])){i=p;j=q;}
    if(Math.abs(A[i][j])<1e-14)break;
    const ang=.5*Math.atan2(2*A[i][j],A[j][j]-A[i][i]),c=Math.cos(ang),s=Math.sin(ang),
      ai=A[i][i],aj=A[j][j],aij=A[i][j];
    A[i][i]=c*c*ai-2*s*c*aij+s*s*aj; A[j][j]=s*s*ai+2*s*c*aij+c*c*aj; A[i][j]=A[j][i]=0;
    for(let q=0;q<4;q++){
      if(q!==i&&q!==j){const x=A[q][i],y=A[q][j];A[i][q]=A[q][i]=c*x-s*y;A[j][q]=A[q][j]=s*x+c*y;}
      const x=V[q][i],y=V[q][j];V[q][i]=c*x-s*y;V[q][j]=s*x+c*y;
    }
  }
  const i=[0,1,2,3].toSorted((a,b)=>A[b][b]-A[a][a])[0];
  return unit(V.map(v=>v[i]));
}
function rotate([x,y,z,w],p){
  const q=[x,y,z],t=mul(cross(q,p),2);
  return add(p,add(mul(t,w),cross(q,t)));
}
function solve(P,Q){
  const p=mean(P),q=mean(Q),S=[[0,0,0],[0,0,0],[0,0,0]];
  for(let k=0;k<P.length;k++){
    const a=sub(P[k],p),b=sub(Q[k],q);
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)S[i][j]+=a[i]*b[j];
  }
  const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=S,trace=xx+yy+zz,
    [w,x,y,z]=topEigen([[trace,yz-zy,zx-xz,xy-yx],[yz-zy,xx-yy-zz,xy+yx,zx+xz],
      [zx-xz,xy+yx,yy-xx-zz,yz+zy],[xy-yx,zx+xz,yz+zy,zz-xx-yy]]);
  const r=[x,y,z,w];
  return {r,t:sub(q,rotate(r,p))};
}
function signedQ([x,y,z,w],previous){
  let q=[x,z,-y,w].map(Math.fround).map(clean);
  if(previous?dot(previous,q)<0:q[3]<0)q=mul(q,-1).map(clean);
  return q;
}
function validKey(body,frame,measurements,prev){
  const fit=body.markers.filter(m=>m.role==='fit'),witnesses=body.markers.filter(m=>m.role==='withheld'),G=body.gates,
    sourceWorld=fit.map(m=>measurements.get(m.id).world),local=fit.map(m=>m.localM),
    pivot=chartOf(local,G.minAltitudeM,witnesses.map(m=>m.localM)),independent=witnesses[pivot.witness];
  function signedHeight(points,t){
    const [a,b,c]=pivot.fit.map(i=>points[i]),n=cross(sub(b,a),sub(c,a)),area=radius(n);
    return area>1e-10?dot(sub(t,a),n)/area:0;
  }
  const expectedHeight=signedHeight(local,independent.localM),
    observedHeight=signedHeight(sourceWorld,measurements.get(independent.id).world),
    chirality={fit:pivot.fit.map(i=>fit[i].id),withheld:independent.id,authoredHeightM:reportNum(expectedHeight),
      observedHeightM:reportNum(observedHeight),pass:Math.sign(observedHeight)===Math.sign(expectedHeight)&&Math.abs(observedHeight)>=G.minAltitudeM/2};
  if(!chartOf(sourceWorld,G.minAltitudeM))
    return {frame,state:'withheld',failures:[{reason:'measured_fit_chart_collapsed'}]};
  const predicted=solve(local,sourceWorld),rotation=signedQ(predicted.r,prev?.gltf?.rotation),translation=toGltf(predicted.t);
  const actualQ=unit(rotation),failures=[];
  if(!chirality.pass)failures.push({reason:'withheld_rigid_chirality_disagrees',...chirality});
  const marks=body.markers.map(m=>{
    const measured=measurements.get(m.id),observed=measured.world,
      predictedWorld=toWorld(add(translation,rotate(actualQ,toGltf(m.localM)))),
      error=radius(sub(predictedWorld,observed)),maximum=m.role==='fit'?G.fitErrorM:G.witnessErrorM,pass=error<=maximum;
    const result={id:m.id,role:m.role,source:measured.source,observedM:observed,
      predictedM:predictedWorld.map(reportNum),errorM:reportNum(error),maximumM:maximum,pass};
    if(!pass)failures.push({reason:m.role==='fit'?'rigid_fit_disagrees':'withheld_body_marker_disagrees',...result});
    return result;
  });
  let step=null;
  if(prev?.gltf){
    const shift=radius(sub(translation,prev.gltf.translation)),
      turn=2*Math.acos(Math.min(1,Math.abs(dot(actualQ,unit(prev.gltf.rotation)))))*180/Math.PI;
    step={translationM:reportNum(shift),rotationDeg:reportNum(turn)};
    if(shift>G.maxStepM||turn>G.maxStepDeg)failures.push({reason:'sampled_pose_step_exceeds_gate',...step,maximumM:G.maxStepM,maximumDeg:G.maxStepDeg});
  }
  return {frame,state:failures.length?'withheld':'witnessed-sampled-pose',gltf:{translation,rotation},marks,chirality,step,failures};
}
function glb(clock,bodies,proof){
  const times=Array.from({length:clock.frames},(_,i)=>Math.fround(i*clock.den/clock.num));
  need(times.every((v,i)=>Math.abs(v-i*clock.den/clock.num)<=1e-6&&(!i||v>times[i-1])),'editable exported time samples exceed native tick precision budget');
  const chunks=[],accessors=[],bufferViews=[],nodes=[],roots=[],channels=[],samplers=[];
  let at=0;
  function floats(values,type,aMin,aMax){
    const b=Buffer.alloc(values.length*4);values.forEach((v,i)=>b.writeFloatLE(v,i*4));
    const k=bufferViews.length,n=type==='SCALAR'?1:type==='VEC3'?3:4;
    bufferViews.push({buffer:0,byteOffset:at,byteLength:b.length});at+=b.length;chunks.push(b);
    const i=accessors.length;accessors.push({bufferView:k,componentType:5126,count:values.length/n,type,
      ...(aMin?{min:aMin,max:aMax}:{})});return i;
  }
  const clockIndex=floats(times,'SCALAR',[0],[times.at(-1)]);
  for(const [i,b] of bodies.entries()){
    const root=nodes.length,keys=proof[i].frames.map(k=>k.gltf),children=b.markers.map((_,j)=>root+1+j);
    nodes.push({name:b.id,...keys[0],children,extras:{role:'editable-rigid-proxy-parent',scaleFitted:false}});
    roots.push(root);
    for(const h of b.markers)nodes.push({name:b.id+'.'+h.id,translation:toGltf(h.localM),extras:{role:h.role}});
    for(const [path,type] of [['translation','VEC3'],['rotation','VEC4']]){
      const sampler=samplers.length,output=floats(keys.flatMap(k=>k[path]),type);
      samplers.push({input:clockIndex,output,interpolation:'STEP'});channels.push({sampler,target:{node:root,path}});
    }
  }
  const obj={asset:{version:'2.0',generator:'Auteur Body Solve Desk'},scene:0,scenes:[{nodes:roots}],
    nodes,animations:[{name:'Sampled native rigid marker poses',samplers,channels}],bufferViews,accessors,
    buffers:[{byteLength:at}],extras:{sourceClock:clock,coordinates:'glTF XYZ = authored X, Z, -Y',
      betweenKeys:'step visualization only; not observed',scaleFitted:false}};
  const raw=Buffer.from(JSON.stringify(obj)),json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),bin=Buffer.concat(chunks);
  const hdr=Buffer.alloc(12);hdr.write('glTF');hdr.writeUInt32LE(2,4);hdr.writeUInt32LE(28+json.length+bin.length,8);
  const chunk=(tag,body)=>{const a=Buffer.alloc(8);a.writeUInt32LE(body.length,0);a.write(tag,4,'latin1');return Buffer.concat([a,body]);};
  return Buffer.concat([hdr,chunk('JSON',json),chunk('BIN\0',bin)]);
}

export function buildBodySolve(input,root){
  root=realpathSync(root);
  const {m,r}=tool.local(tool.globals.bodySolve.plan(input)),sources=m.sources.map(s=>quoteSource(s,root));
  const base={format:'auteur.body-solve-receipt/1',inputSha256:r.inputSha256,title:r.title,clock:r.clock,scope:r.scope,
    observation:{sameNativePictureBytes:null,scaleFitted:false,physicalIdentity:null,continuousMotion:null,
      acquisitionSyncVerified:null,worldClearance:null,gameVerified:null},editable:null};
  const blocked=(failure,rest={})=>({blocked:{...base,...rest,state:'withheld',failures:failure}});
  for(const x of sources)if(x.blocked)return blocked([x.blocked]);
  for(const x of sources){
    if(!same(x.report.clock,m.clock))return blocked([{source:x.receipt.id,reason:'native_clock_differs_from_declared_window'}]);
    if(!same(x.sourceLock,sources[0].sourceLock))return blocked([{source:x.receipt.id,
      reason:'source_batches_do_not_witness_identical_frames_and_fixed_calibration'}]);
  }
  const tracks=new Map(),colors=[];
  for(const x of sources)for(const t of x.cfg.targets){
    const key=t.id.toLowerCase(),tol=x.cfg.detector.tolerance8;
    if(tracks.has(key)||colors.some(a=>Math.max(...a.rgb.map((v,j)=>Math.abs(v-t.rgb[j])))<=a.tol+tol))
      return blocked([{source:x.receipt.id,marker:t.id,reason:'same_named_or_color_signature_is_not_an_independent_marker'}]);
    tracks.set(key,{id:t.id,source:x.receipt.id,keys:x.report.nativeKeys[t.id]});colors.push({rgb:t.rgb,tol});
  }
  const validated={...base,observation:{...base.observation,sameNativePictureBytes:true},
    sourceFrameEvidenceSha256:witnessDigest(sources[0].sourceLock),
    originalMotionReceipts:sources.map(x=>x.receipt)};
  for(const b of m.bodies)for(const h of b.markers){
    const t=tracks.get(h.id.toLowerCase());
    if(t?.id!==h.id||t.keys.length!==m.clock.frames||t.keys.some((k,i)=>k.frame!==m.clock.firstFrame+i))
      return blocked([{body:b.id,marker:h.id,reason:'no_exact_original_marker_track_at_all_native_addresses'}],validated);
  }
  const bodies=[],failures=[];
  for(const b of m.bodies){
    const frames=[];
    for(let i=0;i<m.clock.frames;i++){
      const rows=new Map(b.markers.map(({id})=>{const t=tracks.get(id.toLowerCase());return [id,{source:t.source,...t.keys[i]}];}));
      const key=validKey(b,m.clock.firstFrame+i,rows,frames.at(-1));frames.push(key);
      failures.push(...key.failures.map(e=>({body:b.id,frame:key.frame,...e})));
    }
    bodies.push({id:b.id,markers:b.markers,gates:b.gates,frames});
  }
  if(failures.length)return blocked(failures,{...validated,bodies});
  const editable=glb(m.clock,m.bodies,bodies),receipt={...validated,state:'verified-sampled-rigid-poses',bodies,failures,
    editable:{file:'rig.glb',sha256:sha(editable),interpolation:'STEP',channels:['translation','rotation']}};
  return {report:{...receipt,sha256:witnessDigest(receipt)},editable};
}

function main(args){
  need(args.length===4&&args[0]==='--spec'&&['--out','--verify'].includes(args[2]),
    'usage: node tools/export/export-body-solve.mjs --spec RIG.json --out NEW-directory | --verify EXISTING-directory');
  const cfg=resolve(args[1]),out=resolve(args[3]),mode=args[2],data=decodeReviewJSON(file(cfg,144<<10));
  if(mode==='--out')need(!lstatSync(out,{throwIfNoEntry:false}),'new output directory required');
  const x=buildBodySolve(data,dirname(cfg));
  if(x.blocked){process.exitCode=2;process.stdout.write(bytes(x.blocked));return;}
  const proof=bytes(x.report);
  if(mode==='--verify'){
    need(lstatSync(out).isDirectory()&&same(readdirSync(out).sort(),['rig-proof.json','rig.glb']),'existing rig folder has unexpected assets');
    need(file(join(out,'rig-proof.json'),4<<20).equals(proof)&&file(join(out,'rig.glb'),2<<20).equals(x.editable),
      'stored editable motion/receipt differs from independently replayed rig');
  }else{
    mkdirSync(out,{mode:0o700});
    try{writeFileSync(join(out,'rig.glb'),x.editable,{mode:0o600,flag:'wx'});writeFileSync(join(out,'rig-proof.json'),proof,{mode:0o600,flag:'wx'});}
    catch(e){rmSync(out,{force:true,recursive:true});throw e;}
  }
  process.stdout.write(proof);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
