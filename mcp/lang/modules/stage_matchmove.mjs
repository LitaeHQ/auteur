// Source-derived virtual stage camera. No acquisition, original-footage claims, or game access.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {decodeStill} from './capture.mjs';
import {install as calibration} from './camera_calibration.mjs';
import {markerComponents} from '../marker-components.mjs';
import {axesFromRotation} from './spatial.mjs';
import {encodeDepthRGBA} from './depth_plate.mjs';

export const FORMAT='auteur.stage-matchmove/1';
const KIND='auteur.stage-matchmove-brief/1',TAG='AUTEUR OFFLINE SUPPLIED MARKER STAGE; NOT GAME CAPTURE.';
const tags=['stage matchmove','camera track','local camera solve','3D markers','withheld controls','glTF camera','offline'];
export const api=[
  {name:'stageMatchmove.plan',sig:'stageMatchmove.plan({format,imageSize,rate,frames,markers,prior,bounds?,detector?,limits?,pins?,expectedKey?})',
    returns:'{state,reason?,trackKey?,clock?,frames?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Offline. Measure real compact RGB fiducials from supplied native stills. Fit one fixed-lens camera per frame to noncoplanar known 3D marks; separate actual witness colors never enter calibration/selection. Lock the camera track, finite motion and export-precision reprojection, or refuse the entire editable track.',
    example:'return stageMatchmove.plan(spec)'},
  {name:'stageMatchmove.frame',sig:'stageMatchmove.frame(original,sourceFrame,{attach?})',
    returns:'{state,sourceFrame,fit?,guard?,witness?,images?,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Return the exact supplied RGB digest and per-marker observed/exported projection for one native frame, with separate decoded source/diagnostic PNGs. Works on failed frames; never promotes failure evidence to a camera handoff.',
    example:'const p=stageMatchmove.plan(spec); return stageMatchmove.frame(p,spec.frames[0].sourceFrame)'},
  {name:'stageMatchmove.handoff',sig:'stageMatchmove.handoff(original)',
    returns:'{state,format,trackKey,clock,viewport,keys,pins,executed:false,visualConfirmed:null}',
    required:['state','source','executed','visualConfirmed'],tags,
    summary:'Emit a verified fixed-lens glTF-ready track and named static placement pins in a documented world basis. Requires the original checked plan; no editable camera is emitted for incomplete or stale evidence.',
    example:'const p=stageMatchmove.plan(spec); return stageMatchmove.handoff(p)'},
];
const limit=4*1024*1024,outLimit=8*1024*1024,rad=Math.PI/180,
  num=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const hash=x=>createHash('sha256').update(x).digest('hex'),isHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const PNG=Buffer.from('89504e470d0a1a0a','hex'),types=new Set(['IHDR','IDAT','IEND','sRGB','pHYs','tEXt','zTXt','iTXt','tIME']);
const scope=()=>({format:FORMAT,source:'supplied-native-stage-marker-stills',executed:false,visualConfirmed:null,
  acquisitionVerified:null,worldGeometryConfirmed:null,worldClearance:null});
const R=(x,d=5)=>+x.toFixed(d)||0,F=Math.fround;
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d?.enumerable&&Object.hasOwn(d,'value');
const sum=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,j)=>a.map(x=>x*j);
const dot=(a,b)=>a.reduce((x,k,i)=>x+k*b[i],0),cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const gltf=([x,y,z])=>[x,z,-y];
const norm=v=>mul(v,1/Math.hypot(...v));
const quatDot=(a,b)=>Math.max(-1,Math.min(1,dot(a,b)));

function record(v,allowed,need,where){
  need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),'use a JSON '+where+' record');
  const p=Object.getPrototypeOf(v),ks=Reflect.ownKeys(v),o=Object.create(null);
  need(!p||!isProxy(p)&&Object.getPrototypeOf(p)===null,'use a plain '+where+' record');
  need(ks.length<=allowed.length,'too many '+where+' fields');
  for(const k of ks){const d=own(v,k);need(typeof k==='string'&&allowed.includes(k)&&data(d),'unexpected '+where+' field');o[k]=d.value;}
  return o;
}
function list(v,lo,hi,need,where){
  need(!isProxy(v)&&Array.isArray(v)&&int(v.length,lo,hi),'invalid '+where+' length');
  const ks=Reflect.ownKeys(v);need(ks.pop()==='length'&&ks.length===v.length,'use dense '+where+' array');
  return ks.map((k,i)=>{const d=own(v,k);need(k===String(i)&&data(d),'unexpected '+where+' element');return d.value;});
}
function tuple(v,k,lo,hi,need,label,integers=false){
  const a=list(v,k,k,need,label);
  need(a.every(i=>(integers?int:num)(i,lo,hi)),'invalid '+label+' range');
  return a;
}
function rgba(px,n){
  const out=Buffer.alloc(4*n);
  for(let i=0;i<n;i++){px.copy(out,4*i,3*i,3*i+3);out[4*i+3]=255;}
  return out;
}
function decode(f,w,h,budget,need){
  need((f.png===undefined)!==(f.rgb8===undefined),'supply exactly one opaque PNG or RGB8 for a native frame');
  const raster=f.png??f.rgb8;
  need(typeof raster==='string'&&raster.length>0&&raster.length%4===0&&raster.length<=budget.left&&
    /^[A-Za-z0-9+/]+={0,2}$/.test(raster),'bad base64 or decoded footage request budget');
  budget.left-=raster.length;
  const source=Buffer.from(raster,'base64');
  need(source.toString('base64')===raster,'noncanonical input encoding');
  if(f.rgb8!==undefined){
    need(source.length===w*h*3,'raw RGB does not match the declared native raster');
    return {rgb:source,sourceSha256:hash(source)};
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
  return {rgb,sourceSha256:hash(source)};
}
function read(raw,need){
  const s=record(raw,['format','imageSize','rate','frames','markers','prior','bounds','detector','limits','pins','expectedKey'],need,'matchmove brief');
  need(s.format===KIND,'unsupported brief format');
  const [w,h]=tuple(s.imageSize,2,200,480,need,'native image size',true);
  need(w*h<=120000,'native marker raster too large');
  const [rn,rd]=tuple(s.rate,2,1,100000,need,'native rational rate',true);
  need(num(rn/rd,8,120),'native rational rate out of bounds');
  let a=rn,b=rd;
  while(b){[a,b]=[b,a%b];}
  const rate={num:rn/a,den:rd/a};
  const {pos,rotDeg,fov}=record(s.prior,['pos','rotDeg','fov'],need,'camera prior');
  const prior={pos:tuple(pos,3,-2500,2500,need,'prior eye'),rotDeg:tuple(rotDeg,3,-360,360,need,'prior orientation'),fov};
  // Existing calibration checks its three-decimal portable result. A fixed
  // lens must survive exactly; never accidentally quantize an alternate lens.
  need(num(fov,15,115)&&R(fov,3)===fov,'fixed lens must be supplied to at most .001 vertical degrees');
  const {positionM=2,angleDeg=12}=record(s.bounds??{},['positionM','angleDeg'],need,'search bounds');
  need(num(positionM,.05,12)&&num(angleDeg,.5,30),'search bounds outside local range');
  const bounds={positionM,angleDeg,fovDeg:0};
  const {tolerance8=8,minPixels=5,maxPixels=160,maxDiameter=18,minFill=.42}=
    record(s.detector??{},['tolerance8','minPixels','maxPixels','maxDiameter','minFill'],need,'marker detector');
  need(int(tolerance8,0,30)&&int(minPixels,3,200)&&int(maxPixels,minPixels,400)&&int(maxDiameter,2,27)&&num(minFill,.25,1),'invalid blob detector bounds');
  const detector={tolerance8,minPixels,maxPixels,maxDiameter,minFill};
  const {fitPx=1,guardPx=1.6,witnessPx=1.8,maxMPerPx=.75,maxDegPerPx=3.5,minFitFraction=.12,minDepthFraction=.03,
    maxDepthM=70,maxSpeedMps=5,maxTurnDegS=80,minWitnessSpanPx=24,minWitnessDepthM=.3}=
    record(s.limits??{},['fitPx','guardPx','witnessPx','maxMPerPx','maxDegPerPx','minFitFraction','minDepthFraction',
      'maxDepthM','maxSpeedMps','maxTurnDegS','minWitnessSpanPx','minWitnessDepthM'],need,'review gates');
  need(num(fitPx,.05,5)&&num(guardPx,.05,6)&&num(witnessPx,.05,6)&&num(maxMPerPx,.0001,2)&&num(maxDegPerPx,.001,8)&&
    num(minFitFraction,.05,.6)&&num(minDepthFraction,.005,.35)&&num(maxDepthM,1,200)&&num(maxSpeedMps,.02,35)&&
    num(maxTurnDegS,.2,260)&&num(minWitnessSpanPx,12,250)&&num(minWitnessDepthM,.1,10),'invalid review gates');
  const limits={fitPx,guardPx,witnessPx,maxMPerPx,maxDegPerPx,minFitFraction,minDepthFraction,maxDepthM,
    maxSpeedMps,maxTurnDegS,minWitnessSpanPx,minWitnessDepthM};
  const markers=list(s.markers,10,26,need,'stage marks').map(v=>{
    const f=record(v,['id','role','world','rgb'],need,'stage mark');
    need(id(f.id)&&['fit','guard','witness'].includes(f.role),'marks require a unique ID and an explicit evidence role');
    return {id:f.id,role:f.role,world:tuple(f.world,3,-2500,2500,need,'surveyed 3D mark'),rgb:tuple(f.rgb,3,0,255,need,'marker RGB signature',true)};
  });
  const roles=Object.fromEntries(['fit','guard','witness'].map(r=>[r,markers.filter(m=>m.role===r).length]));
  need(int(roles.fit,6,14)&&int(roles.guard,2,6)&&int(roles.witness,2,6),'supply 6–14 fitting, 2–6 guard and 2–6 strictly withheld witness marks');
  for(let i=0;i<markers.length;i++)for(let j=i+1;j<markers.length;j++){
    const a=markers[i],b=markers[j];
    need(a.id!==b.id&&Math.hypot(...sub(a.world,b.world))>=.01&&a.rgb.some((v,c)=>Math.abs(v-b.rgb[c])>2*tolerance8),
      'duplicate or overlapping marker names, positions or colors');
  }
  const pins=list(s.pins??[],0,12,need,'editable set pins').map(x=>{
    const a=record(x,['id','world'],need,'set pin');
    need(id(a.id)&&!markers.some(k=>k.id===a.id),'set pins must use distinct non-marker IDs');
    return {id:a.id,world:tuple(a.world,3,-2500,2500,need,'authored 3D pin')};
  });
  need(new Set(pins.map(x=>x.id)).size===pins.length,'unique pin IDs required');
  need(s.expectedKey===undefined||isHash(s.expectedKey),'invalid expected track digest');
  const budget={left:limit},seen=new Set();
  const frames=list(s.frames,2,32,need,'native frames').map((x,i)=>{
    const a=record(x,['sourceFrame','png','rgb8'],need,'native frame');
    need(int(a.sourceFrame,0,100000000),'need an exact integer native frame');
    const f=decode(a,w,h,budget,need),rgbSha256=hash(f.rgb);
    need(!seen.has(rgbSha256),'identical decoded stills cannot establish a second native camera observation');
    seen.add(rgbSha256);
    return {sourceFrame:a.sourceFrame,i,...f,rgbSha256};
  });
  const firstFrame=frames[0].sourceFrame;
  need(frames.every((x,i)=>x.sourceFrame===firstFrame+i),'supply every contiguous native frame in original order; no holes, trims or inferred frames');
  return {w,h,clock:{num:rate.num,den:rate.den,firstFrame,exclusiveEnd:firstFrame+frames.length,},
    frames,prior,bounds,detector,limits,markers,pins,expectedKey:s.expectedKey};
}

// Stage coordinates: +X right, +Y forward, +Z up. glTF: +Y up, camera looks -Z.
function encodePose(c){
  const {right,forward,up}=axesFromRotation(c.rotDeg),
    [C0,C1,C2]=[gltf(right),gltf(up),gltf(mul(forward,-1))];
  const [a,d,g]=C0,[b,e,h]=C1,[c2,f,i]=C2,tr=a+e+i;
  let q;
  if(tr>0){const s=2*Math.sqrt(tr+1);q=[(h-f)/s,(c2-g)/s,(d-b)/s,s/4];}
  else if(a>e&&a>i){const s=2*Math.sqrt(1+a-e-i);q=[s/4,(b+d)/s,(c2+g)/s,(h-f)/s];}
  else if(e>i){const s=2*Math.sqrt(1+e-a-i);q=[(b+d)/s,s/4,(f+h)/s,(c2-g)/s];}
  else {const s=2*Math.sqrt(1+i-a-e);q=[(c2+g)/s,(f+h)/s,s/4,(d-b)/s];}
  return {translation:gltf(c.pos).map(F),rotation:norm(q).map(F)};
}
function rotateQuat(v,q){
  const r=q.slice(0,3),t=mul(cross(r,v),2);
  return sum(v,sum(mul(t,q[3]),cross(r,t)));
}
function project(world,view,focal,p){
  const q=norm(view.rotation),local=rotateQuat(sub(gltf(world),view.translation),[-q[0],-q[1],-q[2],q[3]]);
  const d=-local[2];
  return num(d,.05,p.limits.maxDepthM)?{xy:[p.w/2+focal*local[0]/d,p.h/2-focal*local[1]/d],depthM:d}:null;
}
function reprojection(ms,map,view,config){
  const focal=config.h/(2*Math.tan(config.prior.fov*rad/2)),out=[];
  for(const m of ms){
    const a=map.points[m.id],calc=project(m.world,view,focal,config),
      error=a&&calc?Math.hypot(...sub(a,calc.xy)):Infinity;
    out.push({id:m.id,role:m.role,observed:a,predicted:calc?.xy.map(z=>R(z))??null,depthM:calc?R(calc.depthM):null,
      error:Number.isFinite(error)?R(error):null,raw:error});
  }
  return out;
}
function grade(m,role){
  const rows=m.filter(x=>x.role===role),worst=rows.reduce((a,b)=>!a||a.raw<b.raw?b:a,null);
  return {count:rows.length,worstPx:worst&&Number.isFinite(worst.raw)?R(worst.raw):null,worstId:worst?.id??null,
    checked:rows.filter(x=>Number.isFinite(x.raw)).length,raw:worst?.raw??Infinity};
}
function span(list){
  let span=0;
  for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++)span=Math.max(span,Math.hypot(...sub(list[i],list[j])));
  return span;
}
function solveFrame(f,q,calibrate){
  const track=markerComponents(f.rgb,q.markers,f.sourceFrame,q.w,q.h,q.detector),marks=q.markers.filter(m=>track.points[m.id]),
    failedIds=q.markers.filter(m=>!track.points[m.id]).map(m=>m.id),memo={...f,track,rows:[],view:null,camera:null};
  const refuse=(reason,extra={})=>({...memo,state:'blocked',reason,failedIds,...extra});
  // Fixed roles: a bad fit/guard may not be omitted, and the independently
  // withheld third group is not used to fit, start, disambiguate, or select.
  if(marks.filter(m=>m.role==='fit'||m.role==='guard').length!==q.markers.filter(m=>m.role!=='witness').length)
    return refuse('fit_or_guard_marker_missing');
  const inputs=marks.filter(m=>m.role!=='witness').map(m=>({
    id:m.id,world:m.world,pixel:track.points[m.id],role:m.role==='fit'?'fit':'check',
  }));
  let c;
  try {
    c=calibrate({imageSize:[q.w,q.h],prior:q.prior,bounds:q.bounds,marks:inputs,limits:{
      maxErrorPx:q.limits.fitPx,maxHoldoutPx:q.limits.guardPx,minFrameFraction:q.limits.minFitFraction,minDepthFraction:q.limits.minDepthFraction,
      maxDepthM:q.limits.maxDepthM,maxMPerPx:q.limits.maxMPerPx,maxDegPerPx:q.limits.maxDegPerPx,
    }});
  }catch(e){return refuse('camera_input_degenerate',{diagnostic:e.message});}
  if(c.state!=='calibrated')return refuse('camera_solver_refused',{diagnostic:c.reason,solveFitPx:c.fit?.worstPx??null,solveGuardPx:c.holdout?.worstPx??null});
  const view=encodePose(c.camera),rows=reprojection(q.markers,track,view,q),
    fit=grade(rows,'fit'),guard=grade(rows,'guard'),witness=grade(rows,'witness');
  const detail={...memo,view,camera:c.camera,fit,guard,witness,rows};
  const no=reason=>refuse(reason,detail);
  if(fit.raw>q.limits.fitPx||guard.raw>q.limits.guardPx)return no('float32_fit_or_guard_failed');
  if(witness.checked!==witness.count)return no('witness_marker_missing_or_unprojectable');
  const checked=rows.filter(m=>m.role==='witness'),
    witnessSpan=span(checked.map(m=>m.observed)),depths=checked.map(m=>m.depthM);
  if(witnessSpan<q.limits.minWitnessSpanPx||Math.max(...depths)-Math.min(...depths)<q.limits.minWitnessDepthM)
    return no('witness_spread_too_small');
  if(witness.raw>q.limits.witnessPx)return no('independent_witness_reprojection');
  return {...detail,state:'checked',reason:null,witnessSpan:R(witnessSpan)};
}
function publicGrade(g){if(!g)return null;const {raw,...rest}=g;return rest;}
function compact(x){return {sourceFrame:x.sourceFrame,state:x.state,reason:x.reason,
  fitPx:x.fit?.worstPx??x.solveFitPx??null,guardPx:x.guard?.worstPx??x.solveGuardPx??null,witnessPx:x.witness?.worstPx??null,
  ...(x.motion&&{motion:{...x.motion}})};}
function outputFrame(s,p,row,need){
  const {w,h}=p,base=rgba(row.rgb,w*h),over=Buffer.from(base),focal=h/(2*Math.tan(p.prior.fov*rad/2));
  function mark(x,y,color,filled=false){
    if(!x||!y)return;
    const px=Math.floor(x),py=Math.floor(y);
    for(let d=-3;d<=3;d++)for(const [a,b] of [[px+d,py],[px,py+d]]){
      if(a>=0&&a<w&&b>=0&&b<h&&(filled||Math.abs(d)>=2))over.set(color,(b*w+a)*4);
    }
  }
  // Cyan open crosses are checked camera projections. Magenta open crosses
  // are failed candidate projections. Gold placements are unproven set pins.
  for(const x of row.rows)if(x.predicted){
    mark(...x.predicted,x.raw>p.limits[x.role+'Px']?[249,38,172]:[77,247,247]);
  }
  if(row.view)for(const x of p.pins){const o=project(x.world,row.view,focal,p);if(o)mark(...o.xy,[255,209,77],true);}
  const files=[encodeDepthRGBA(w,h,base,TAG+' Actual supplied RGB re-encoded without alteration.'),
    encodeDepthRGBA(w,h,over,TAG+' Independent cue projections and authored 3D pins, not a render of scene geometry.')];
  const result={source:null,overlay:null,sourceSha256:hash(files[0]),overlaySha256:hash(files[1]),issue:null};
  need(Array.isArray(s?.images),'no image attachment sink');
  const encoded=files.map(x=>x.toString('base64')),total=[...s.images.map(x=>x.data),...encoded].reduce((a,b)=>a+(b?.length??0),0);
  if(total>outLimit||s.images.length+2>12)return {...result,issue:'attachment_budget'};
  for(let i=0;i<encoded.length;i++){
    s.images.push({data:encoded[i],mimeType:'image/png',via:'supplied-markers',note:i?'Observed marker diagnostic with projected crosses.':'Actual supplied uninterpreted native marker still.'});
    result[i?'overlay':'source']=s.images.length;
  }
  return result;
}
export function install({GtaError,s}){
  const need=(v,why)=>{if(!v)throw new GtaError('stageMatchmove: '+why);};
  const callback=calibration({GtaError}).into.cam.calibrateMarks,saved=new WeakMap();
  function plan(raw){
    const q=read(raw,need),frameRows=q.frames.map(f=>solveFrame(f,q,callback)),fps=q.clock.num/q.clock.den;
    let prev=null;
    for(const x of frameRows){
      if(x.state!=='checked'){prev=null;continue;}
      if(prev){
        if(quatDot(prev.view.rotation,x.view.rotation)<0)x.view.rotation=x.view.rotation.map(v=>-v);
        const speed=Math.hypot(...sub(x.view.translation,prev.view.translation))*fps,
          orientation=2*Math.acos(quatDot(norm(prev.view.rotation),norm(x.view.rotation)))/rad,
          turn=orientation*fps;
        x.motion={speedMps:R(speed),turnDegS:R(turn)};
        if(speed>q.limits.maxSpeedMps+1e-8||turn>q.limits.maxTurnDegS+1e-8){
          x.state='blocked';x.reason='discontinuous_native_camera';
        }
      }
      prev=x.state==='checked'?x:null;
    }
    const withoutBasis=x=>{const {translation,rotation}=x.view??{};return {sourceFrame:x.sourceFrame,
      sourceSha256:x.sourceSha256,rgbSha256:x.rgbSha256,translation:translation??null,rotation:rotation??null};};
    const keys=frameRows.map(withoutBasis),bad=frameRows.filter(x=>x.state!=='checked').map(x=>x.sourceFrame);
    const pins=q.pins.map(x=>({id:x.id,stageWorld:x.world,gltfTranslation:gltf(x.world)})),
      viewport={width:q.w,height:q.h,verticalFovDeg:q.prior.fov,nearM:.05,farM:q.limits.maxDepthM};
    const calibrationBytes=JSON.stringify({format:FORMAT,clock:q.clock,viewport,prior:q.prior,bounds:q.bounds,
      detector:q.detector,limits:q.limits,markers:q.markers,pins,keys,verdicts:frameRows.map(compact)});
    const trackKey=hash(calibrationBytes),state=bad.length?'blocked':'checked';
    if(q.expectedKey!==undefined&&q.expectedKey!==trackKey)return {...scope(),state:'blocked',reason:'track_key_mismatch',trackKey};
    const out={...scope(),state,reason:bad.length?'native_frames_failed':null,trackKey,clock:{...q.clock},viewport:{...viewport},failedFrames:bad,
      count:{checked:frameRows.length-bad.length,failed:bad.length},frames:frameRows.map(compact)};
    saved.set(out,{q,frameRows,keys,pins,viewport,trackKey,state});
    return out;
  }
  function frame(original,sourceFrame,options={}){
    const o=saved.get(original);need(o,'expected an original same-script matchmove plan with native evidence');
    const flags=record(options,['attach'],need,'diagnostic options'),{attach=true}=flags;
    need(int(sourceFrame,o.q.clock.firstFrame,o.q.clock.exclusiveEnd-1)&&typeof attach==='boolean','unavailable native frame or attach flag');
    const x=o.frameRows[sourceFrame-o.q.clock.firstFrame],out={...scope(),...compact(x),trackKey:o.trackKey,sourceSha256:x.sourceSha256,rgbSha256:x.rgbSha256,
      fit:publicGrade(x.fit),guard:publicGrade(x.guard),witness:publicGrade(x.witness),diagnostic:x.diagnostic??null,
      statuses:structuredClone(x.track.diagnostic),failedIds:[...(x.failedIds??[])],
      rows:x.rows.map(({raw,observed,predicted,...row})=>({...row,observed:observed?[...observed]:null,predicted:predicted?[...predicted]:null})),
      motion:x.motion?{...x.motion}:null,images:null};
    if(attach)out.images=outputFrame(s,o.q,x,need);
    return out;
  }
  function handoff(original){
    const o=saved.get(original);need(o,'expected an original same-script matchmove result');
    if(o.state!=='checked')return {...scope(),state:'blocked',reason:'all_native_frames_must_pass',trackKey:o.trackKey};
    return {...scope(),state:'verified',trackKey:o.trackKey,viewport:{...o.viewport},clock:{...o.q.clock},
      keys:o.keys.map(x=>({...x,translation:[...x.translation],rotation:[...x.rotation]})),
      pins:o.pins.map(x=>({...x,stageWorld:[...x.stageWorld],gltfTranslation:[...x.gltfTranslation]})),
      basis:'stage [X,Y,Z] -> glTF [X,Z,-Y]',interpolation:'linear glTF draft between independently checked native samples; not observed between frames'};
  }
  return {globals:{stageMatchmove:{plan,frame,handoff}}};
}
