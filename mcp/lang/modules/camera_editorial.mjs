// End-to-end authored camera coverage, delivery crop, proxy audit and editorial handoff.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';
import {coverageTransitionIssue} from './coverage.mjs';

const tags=['camera editorial','offline first take','proxy review package','coverage compiler','multi-aspect delivery','timed animatic','draft turnover'];
const demo=`const p=cameraEditorial.plan({
  name:"Parcel reveal",fps:24,frames:48,
  boxes:{parcel:{pos:[0,0,1.3],min:[-.25,-.2,-.25],max:[.25,.2,.25]}},
  cameras:{wide:{pos:[0,-6,1.3],target:[0,0,1.3],fov:48}},
  beats:[{id:"reveal",atFrame:0,roles:["parcel"],cues:[{id:"look",frame:12}]}],
  formats:{wide:{raster:[192,108]},portrait:{raster:[99,176]}}
});`;
export const api=[
  {name:'cameraEditorial.plan',sig:'cameraEditorial.plan({name,fps,frames,boxes,motion?,cameras,beats,formats,axis?,masterMargin?,cutCost?})',
    returns:'{state:"planned"|"blocked",reason?,packageKey?,shots?,validation?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo+'return p',
    summary:'Offline. Select a whole authored camera edit; prove master and moving deliverable framing, test actual nearest-surface proxy pixels at every chosen integer output frame, and withhold unattainable coverage. See docs/camera-editorial.md.'},
  {name:'cameraEditorial.repair',sig:'cameraEditorial.repair(brief,{variants?,cuts?,minShotFrames?,frameCost?,maxTiles?})',
    returns:'{state:"unchanged"|"repair-planned"|"blocked",reason?,baseline,alternatives,changes?,repairKey?,packageKey?,plan,visualConfirmed:null}',
    required:['state','baseline','plan','visualConfirmed'],tags:[...tags,'camera repair','bounded reshoot','recut','minimum intervention'],
    example:demo.replace('const p=cameraEditorial.plan(', 'const brief=(')+
      'return cameraEditorial.repair(brief,{variants:{riser:{parent:"wide",offset:[0,0,.4],cost:12}}})',
    summary:'Offline. Search only authorized static camera corrections and native cut frames; keep authored subjects, cue clocks, delivery checks and screen direction intact. Independently validate the repaired edit and pass its original plan to handoff/preview.'},
  {name:'cameraEditorial.compareRepair',sig:'cameraEditorial.compareRepair(originalRepair,{beforeCamera,format,atFrame})',
    returns:'{state:"proxy_rendered"|"proxy_partial"|"blocked",repairKey,packageKey,before?,after?,artifact?,visualConfirmed:null}',
    required:['state','packageKey','repairKey','visualConfirmed'],tags:[...tags,'before after','camera repair','counterexample'],
    example:demo.replace('const p=cameraEditorial.plan(', 'const brief=(')+
      'const r=cameraEditorial.repair(brief,{}); return cameraEditorial.compareRepair(r,{beforeCamera:"wide",format:"wide",atFrame:12})',
    summary:'Offline. Render a named eligible original-camera hypothesis and the selected corrected edit at the same native event. Exact before/after raster pixel readback, not a pass made from a borrowed screenshot.'},
  {name:'cameraEditorial.reframeLocal',sig:'cameraEditorial.reframeLocal(original,{windows,maxTiles?})',
    returns:'{state:"planned"|"blocked",reason?,packageKey?,baselinePackageKey,localWindows?,visualConfirmed:null}',
    required:['state','baselinePackageKey','visualConfirmed'],tags:[...tags,'delivery crop finish','pinned crop authorization'],
    example:demo+'return cameraEditorial.reframeLocal(p,{windows:[{shot:"reveal",format:"portrait",keys:[{frame:0,deltaUV:[.01,0]},{frame:12,deltaUV:[0,0]}]}]})',
    summary:'Offline. Apply only explicit per-format source-UV crop offsets inside authorized native windows; hold the exact original path outside, do not move master or cuts, and recheck all continuous protected corners and actual proxy pixels before returning a fresh camera-edit receipt.'},
  {name:'cameraEditorial.handoff',sig:'cameraEditorial.handoff(original)',
    returns:'{format:"auteur.camera-editorial/1",packageKey,handoffKey,clock,formats,shots,edit,turnover,visualConfirmed:null}',
    required:['format','packageKey','edit','turnover','visualConfirmed'],tags,
    example:demo+'return cameraEditorial.handoff(p)',
    summary:'Offline. Produce portable same-source-clock edit metadata and explicitly missing-media editorial turnover. Does not link proxy images as footage or certify an actual cut.'},
  {name:'cameraEditorial.shot',sig:'cameraEditorial.shot(original,shotId)',
    returns:'{state:"planned",packageKey,id,atFrame,endFrame,camera,master,formats,visualConfirmed:null}',
    required:['state','id','formats','visualConfirmed'],tags,example:demo+'return cameraEditorial.shot(p,"reveal")',
    summary:'Offline. Retrieve a selected shot’s calibrated-by-author pinhole and exact continuous crop witnesses, with fixed-point UV and independent all-integer-frame synthetic visibility minima.'},
  {name:'cameraEditorial.frame',sig:'cameraEditorial.frame(original,atFrame,{format,side?})',
    returns:'{state:"modeled",view,poses,atFrame,shot,visualConfirmed:null}',
    required:['state','view','poses','visualConfirmed'],tags,example:demo+'return cameraEditorial.frame(p,12,{format:"portrait"})',
    summary:'Offline. Read the exact authored box positions and shifted virtual framing at an edit coordinate. At cuts choose incoming (default) or outgoing without blending.'},
  {name:'cameraEditorial.preview',sig:'cameraEditorial.preview(original,{format,fromFrame?,toFrame?,previewFps?,strip?})',
    returns:'{state:"proxy_rendered"|"proxy_partial"|"blocked",packageKey,format,image?,stripImage?,visualConfirmed:null}',
    required:['state','packageKey','format','visualConfirmed'],tags,example:demo+'return cameraEditorial.preview(p,{format:"portrait"})',
    summary:'Offline. Emit a real timed APNG and optional strip via Animatic from the same verified camera/box receipts and exact cut clock, never from handwritten screenshots.'}
];
const flags={source:'authored-camera-editorial-proxy',executed:false,visualConfirmed:null,worldClearance:null,mediaVerdict:null,
  limits:'Static supplied camera candidates, piecewise-linear box translations with fixed rotations, exact model framing, finite synthetic visibility at integer master frames. No real media, performance, continuous rendered visibility, clearance, capture, game or release approval.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,24}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,edge=1e-8,MAX_TILES=1000,MAX_REPAIR_GEOMETRY=960,MAX_REPAIR_PATHS=48,nano=n=>Math.round(n*1e9)||0,micro=n=>Math.round(n*1e6)||0,
  sub=(a,b)=>a.map((v,i)=>v-b[i]),mag=x=>Math.hypot(...x),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),
  cross=(a,b)=>a[0]*b[1]-a[1]*b[0],digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const inOrder=x=>x===null||typeof x!=='object'?x:Array.isArray(x)?x.map(inOrder):Object.fromEntries(Object.keys(x).sort().map(k=>[k,inOrder(x[k])]));
// Of everything in a handoff but the key itself, in whatever order its fields come back from a file.
export const handoffKeyOf=({handoffKey:_,...rest})=>digest(inOrder(JSON.parse(JSON.stringify(rest))));
function worldPos(keys,t){
  if(keys.length===1)return keys[0].pos;
  const i=keys.findIndex(x=>x.frame>=t);
  if(i<=0)return keys[i===0?0:keys.length-1].pos;
  const a=keys[i-1],b=keys[i];
  return mix(a.pos,b.pos,(t-a.frame)/(b.frame-a.frame));
}
function poses(m,t){
  return Object.fromEntries(m.roles.map(id=>[id,{pos:worldPos(m.motion[id],t),rotDeg:m.boxes[id].rotDeg}]));
}
function corners(m,cam,roles,t){
  return Object.fromEntries(roles.map(id=>[id,m.cornerOffsets[id].map(l=>
    toLocal(cam.frame,l.map((x,i)=>x+worldPos(m.motion[id],t)[i])))]));
}
function projection(c,v){
  return [.5+v[0]*c.sx/v[1],.5-v[2]*c.sy/v[1]];
}
function rect(c,rows){
  const a=rows.map(k=>projection(c,k));
  return [Math.min(...a.map(x=>x[0])),Math.min(...a.map(x=>x[1])),
    Math.max(...a.map(x=>x[0])),Math.max(...a.map(x=>x[1]))];
}
const between=x=>num(x[1],.05,500);
function lesser(a,b,c){
  const t=a>0?-b/(2*a):0;
  let u=0,v=c;
  if(a+b+c<v){v=a+b+c;u=1;}
  if(t>0&&t<1&&((a*t+b)*t+c)<v){v=(a*t+b)*t+c;u=t;}
  return {value:v,u};
}
function continuous(cam,l,r,gate0,gate1,safe){
  let witness={value:Infinity};
  for(let i=0;i<l.length;i++)for(let axis=0;axis<2;axis++){
    const left=l[i],right=r[i],D=left[1],deltaD=right[1]-D,K=axis?-cam.sy:cam.sx,k=axis*2,
      X=left[k],dX=right[k]-X;
    for(const boundary of [0,1]){
      const j=axis+boundary*2,S=safe[j],a=gate0[axis]+S*(gate0[axis+2]-gate0[axis]),
        b=gate1[axis]+S*(gate1[axis+2]-gate1[axis]),h=b-a,z=boundary?-1:1;
      // (corner UV - box edge UV) * positive forward depth is quadratic.
      const q=lesser(-z*h*deltaD,z*((.5-a)*deltaD-h*D+K*dX),z*((.5-a)*D+K*X));
      if(q.value<witness.value)witness={...q,axis,side:boundary?'far':'near',corner:i};
    }
  }
  return witness;
}
function withWindow(old,atFrame,endFrame,motion,axis){
  const keys=[...new Set([atFrame,endFrame,...[...old.roles,...(axis??[])].flatMap(id=>motion[id].map(q=>q.frame)
    .filter(t=>t>atFrame&&t<endFrame))])].sort((a,b)=>a-b);
  return {...old,atFrame,endFrame,keys};
}
function axisSafe(m,cam,keys){
  if(!m.axis)return true;
  let sign=0;
  for(let i=1;i<keys.length;i++){
    const read=t=>m.axis.map(id=>worldPos(m.motion[id],t));
    const [a,b]=read(keys[i-1]),[A,B]=read(keys[i]),v=sub(b,a),w=sub(cam.view.pos,a),
      dv=sub(sub(B,A),v),dw=sub(sub(cam.view.pos,A),w);
    if(!sign)sign=Math.sign(cross(v,w));
    if(!sign)return false;
    const need=.05*Math.max(Math.hypot(v[0],v[1]),Math.hypot(B[0]-A[0],B[1]-A[1]));
    const min=lesser(sign*cross(dv,dw),sign*(cross(v,dw)+cross(dv,w)),sign*cross(v,w));
    if(min.value<=need+edge)return false;
  }
  return true;
}

export function install({GtaError,globals,s}) {
  const saved=new WeakMap(),sourceReceipts=new WeakMap(),repairSaved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('cameraEditorial: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(v,n,lo,hi,label){
    need(tuple(v,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(v);
  }
  function list(v,a,b,label){
    need(arr(v,a,b),label+' needs '+a+'..'+b+' entries');return copy(v);
  }
  function named(x,a,b,label){
    const y=fields(x,null,label),ids=Object.keys(y);
    need(num(ids.length,a,b)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+a+'..'+b+' distinct IDs');
    return Object.entries(y);
  }
  const xyz=(v,label)=>vector(v,3,-10000,10000,label);
  function makeCamera(id,pos,target,fov,aspect=1){
    const [dx,dy,dz]=sub(target,pos),flat=Math.hypot(dx,dy);
    need(pos.every(n=>num(n,-10000,10000))&&target.every(n=>num(n,-10000,10000))&&
      flat>1e-5&&num(fov,10,130),id+' needs a bounded nonvertical centered pinhole look-at and 10..130° vfov');
    const rotDeg=[Math.atan2(dz,flat)/rad,0,Math.atan2(-dx,dy)/rad],sy=1/(2*Math.tan(fov*rad/2));
    return {id,view:{pos,rotDeg,fov},target,frame:{pos,...axesFromRotation(rotDeg)},sy,sx:sy/aspect};
  }
  function config(input){
    const q=fields(input,['name','fps','frames','boxes','motion','cameras','beats','formats','axis','masterMargin','cutCost'],'plan');
    const {name,fps,frames,masterMargin=.035,cutCost=.15}=q;
    need(typeof name==='string'&&name.length>=1&&name.length<=72&&name===name.trim()&&!/[\x00-\x1f\x7f]/.test(name)&&
      Number.isInteger(fps)&&num(fps,12,60)&&Number.isInteger(frames)&&num(frames,2,240)&&
      num(masterMargin,.005,.35)&&num(cutCost,0,10),'invalid title, clock or coverage limits');
    const boxes=Object.fromEntries(named(q.boxes,1,12,'boxes').map(([id,y])=>{
      const x=fields(y,['pos','rotDeg','min','max','colour'],id+' box'),
        pos=xyz(x.pos,id+' pos'),rotDeg=vector(x.rotDeg??[0,0,0],3,-360,360,id+' rotation'),
        min=vector(x.min,3,-100,100,id+' min'),max=vector(x.max,3,-100,100,id+' max');
      need(min.every((v,i)=>max[i]-v>=.001)&&
        (x.colour===undefined||typeof x.colour==='string'&&/^#[a-f0-9]{6}$/i.test(x.colour)),id+' invalid extents or colour');
      return [id,{pos,rotDeg,min,max,...(x.colour===undefined?{}:{colour:x.colour})}];
    }));
    const roles=Object.keys(boxes),tracks=fields(q.motion??{},roles,'motion');
    const motion=Object.fromEntries(roles.map(id=>{
      if(!Object.hasOwn(tracks,id))return [id,[{frame:0,pos:boxes[id].pos}]];
      let last=-1;
      const keys=list(tracks[id],2,16,id+' motion keys').map((x,i)=>{
        const k=fields(x,['frame','pos'],id+' motion key');
        need(Number.isInteger(k.frame)&&num(k.frame,0,frames)&&(i===0?k.frame===0:k.frame>last),'motion keys must increase from frame zero');
        last=k.frame;return {frame:k.frame,pos:xyz(k.pos,id+' motion position')};
      });
      need(last===frames,id+' motion needs an authored terminal key at the exclusive frame end');
      return [id,keys];
    }));
    const cornerOffsets=Object.fromEntries(roles.map(k=>[k,obbCorners({pos:[0,0,0],...axesFromRotation(boxes[k].rotDeg)},boxes[k].min,boxes[k].max)]));
    const cameras=named(q.cameras,1,8,'cameras').map(([id,v])=>{
      const x=fields(v,['pos','target','fov'],id+' camera');
      return makeCamera(id,xyz(x.pos,id+' pos'),xyz(x.target,id+' target'),x.fov);
    });
    const formats=named(q.formats,1,3,'formats').map(([id,v])=>{
      const d=fields(v,['raster','safe','minVisible','minProjectedPx','maxPanUVPerS'],id+' format'),
        raster=vector(d.raster,2,64,240,id+' raster'),[w,h]=raster,safe=vector(d.safe??[.06,.06,.94,.94],4,0,1,id+' safe'),
        pan=vector(d.maxPanUVPerS??[.4,.4],2,0,4,id+' pan'),{minVisible=.65,minProjectedPx=12}=d;
      need(raster.every(Number.isInteger)&&num(w,96,240)&&num(h,64,180)&&w*h<=32400&&num(w/h,.4,4)&&
        safe[0]<safe[2]&&safe[1]<safe[3]&&num(minVisible,.05,1)&&Number.isInteger(minProjectedPx)&&num(minProjectedPx,1,8000),
        id+' invalid raster or coverage thresholds');
      return {id,raster,safe,pan,aspect:w/h,minVisible,minProjectedPx};
    });
    const aspect=formats[0].aspect;
    cameras.forEach(k=>{k.sx=k.sy/aspect;});
    const axis=q.axis===undefined?null:list(q.axis,2,2,'axis');
    if(axis)need(new Set(axis).size===2&&axis.every(k=>nm(k)&&Object.hasOwn(boxes,k)),'axis needs two distinct authored roles');
    const ids=new Set(),cueIds=new Set(),raw=list(q.beats,1,8,'beats');
    let last=-1;
    let beats=raw.map((v,i)=>{
      const b=fields(v,['id','atFrame','roles','cues','join','height','avoidCameras'], 'beat'),
        {id,atFrame,join='free',height=.60}=b,cast=list(b.roles,1,4,'beat roles'),avoid=list(b.avoidCameras??[],0,cameras.length,'avoid cameras');
      need(nm(id)&&!ids.has(id.toLowerCase())&&Number.isInteger(atFrame)&&num(atFrame,0,frames-1)&&(i?atFrame>last:atFrame===0)&&
        (join==='free'||i>0&&join==='cut')&&num(height,.03,1), 'invalid beat identity, frame or cut');
      ids.add(id.toLowerCase());last=atFrame;
      need(cast.every(k=>nm(k)&&Object.hasOwn(boxes,k))&&new Set(cast).size===cast.length&&
        avoid.every(v=>cameras.some(c=>c.id===v))&&new Set(avoid).size===avoid.length,'unknown/duplicate role or camera');
      const cues=list(b.cues??[],0,8,'cues').map(v=>{
        const c=fields(v,['id','frame'],'cue');
        need(nm(c.id)&&!cueIds.has(c.id.toLowerCase())&&Number.isInteger(c.frame)&&num(c.frame,atFrame,frames-1),'invalid cue or duplicate name');
        cueIds.add(c.id.toLowerCase());return c;
      });
      return {id,atFrame,roles:cast,avoid,join,height,cues};
    });
    need(cueIds.size<=16,'at most 16 editorial cue markers');
    beats=beats.map((v,i)=>{
      const b=withWindow(v,v.atFrame,beats[i+1]?.atFrame??frames,motion,axis);
      need(b.cues.every(k=>k.frame<b.endFrame),'cue falls outside its half-open authored beat');
      need(b.keys.length<=16,'beat has more than 16 authored camera/framing knots; split at a beat boundary');
      return b;
    });
    need(beats.reduce((n,k)=>n+k.keys.length,0)<=120,'coverage knot budget exceeds 120');
    return {name,fps,frames,roles,boxes,motion,cornerOffsets,cameras,formats,beats,axis,aspect,masterMargin,cutCost};
  }
  function viewAt(m,k,f,t){
    const atS=(t-k.beat.atFrame)/m.fps;
    return globals.reframeTrack.view(k.crops[f.id],atS,k.camera.view);
  }
  function candidate(m,b,c,index){
    const k={beat:b,camera:c,index,crops:{},proof:{},side:null,heightError:0};
    const refusal=(reason,extra={})=>({...k,fail:{reason,...extra}});
    if(b.avoid.includes(c.id))return refusal('excluded-by-brief');
    if(!axisSafe(m,c,b.keys))return refusal('axis-crosses-or-ambiguous');
    if(m.axis){
      const [a,z]=m.axis.map(id=>worldPos(m.motion[id],b.atFrame));
      k.side=Math.sign(cross(sub(z,a),sub(c.view.pos,a)));
    }
    const paths=b.keys.map(t=>corners(m,c,b.roles,t));
    for(let i=0;i<paths.length;i++)for(const role of b.roles){
      if(!paths[i][role].every(between))return refusal('master-depth',{frame:b.keys[i],role});
      const t=rect(c,paths[i][role]);
      k.heightError+=Math.abs(t[3]-t[1]-b.height)/(b.keys.length*b.roles.length);
      if(t.some((v,i)=>i<2?v<m.masterMargin-edge:v>1-m.masterMargin+edge))
        return refusal('master-safe-frame',{frame:b.keys[i],role});
    }
    for(const f of m.formats){
      const r=buildCrop(m,k,f,b.keys,paths);
      if(r.fail)return refusal(r.fail.reason,Object.fromEntries(Object.entries(r.fail).filter(([a])=>a!=='reason')));
      k.crops[f.id]=r.crop;k.proof[f.id]=r.proof;
    }
    return k;
  }
  function buildCrop(m,k,f,keys,paths,pins){
    const b=k.beat,c=k.camera,protect=Object.fromEntries(b.roles.map(r=>[r,f.safe]));
    const track={id:b.id,protect,keys:keys.map((t,i)=>({
      atS:(t-b.atFrame)/m.fps,boxes:Object.fromEntries(b.roles.map(r=>[r,rect(c,paths[i][r])])),
      ...(pins?{pin:pins[i]}:{})
    }))};
    const refusal=(reason,extra={})=>({fail:{reason,format:f.id,...extra}});
    const crop=globals.reframeTrack.plan({sourceAspect:m.aspect,outputAspect:f.aspect,maxPanUVPerS:f.pan,retained:[1],ease:'linear',shots:[track]});
    if(crop.state!=='planned')return refusal('crop-plan',{detail:crop.reason??null,witness:crop.attempts?.[0]?.witness??null});
    const v={...k,crops:{...k.crops,[f.id]:crop}},crops=keys.map(t=>viewAt(m,v,f,t));
    const not=crops.findIndex(p=>p.state!=='modeled');
    if(not>=0)return refusal('crop-view-unrepresentable',{frame:keys[not],detail:crops[not].reason});
    let worst=null;
    for(let j=1;j<keys.length;j++)for(const r of b.roles){
      const q=continuous(c,paths[j-1][r],paths[j][r],crops[j-1].rect,crops[j].rect,f.safe),t=keys[j-1]+q.u*(keys[j]-keys[j-1]);
      if(worst===null||q.value<worst.marginDepthM)worst={role:r,frame:t,marginDepthM:q.value,axis:q.axis,side:q.side};
    }
    if(worst.marginDepthM<-edge)return refusal('continuous-crop-margin',worst);
    return {crop,proof:{safeRegion:f.safe,normalizedUvScale:1e9,
      cropKeys:keys.map((frame,i)=>({frame,rectUvNano:crops[i].rect.map(nano)})),
      continuous:{method:'affine world corner vs moving crop; quadratic signed gate extrema',worst}}};
  }
  function screenSamples(m,k,times,quota,formats=m.formats){
    const report={};
    for(const f of formats){
      const rows={},b=k.beat;
      b.roles.forEach(r=>{rows[r]={minVisible:1,minProjectedPx:Infinity,minVisibleFrame:times[0],minProjectedFrame:times[0]};});
      for(let i=0;i<times.length;i+=6){
        const ts=times.slice(i,i+6);
        if(quota.used+ts.length>(quota.max??MAX_TILES))return {stop:'proxy-work-budget'};
        quota.used+=ts.length;
        let failure=null;
        const frames=ts.map(t=>{
          const v=viewAt(m,k,f,t);if(v.state!=='modeled')failure={reason:'sample-view-unrepresentable',frame:t,format:f.id};
          return {atS:t/m.fps,view:v.view,poses:poses(m,t)};
        });
        if(failure)return {failure};
        const raw=globals.playblast.sheet({boxes:m.boxes,frames,width:f.raster[0],height:f.raster[1],focus:b.roles,attach:false});
        const columns=new Map(raw.palette.map((p,j)=>[p[0],j]));
        for(const [j,z] of raw.frames.entries()){
          const t=ts[j];
          if(z.cameraInside.length)return {failure:{reason:'proxy-camera-inside',format:f.id,frame:t,role:z.cameraInside[0]}};
          for(const role of b.roles){
            const [projected,visible,hidden,tied]=z.stats[columns.get(role)],ratio=projected?visible/projected:0;
            if(projected<f.minProjectedPx||ratio+edge<f.minVisible)
              return {failure:{reason:projected<f.minProjectedPx?'proxy-too-small':'proxy-occluded-or-tied',
                format:f.id,frame:t,role,projected,visible,hidden,tied}};
            const r=rows[role];
            if(projected<r.minProjectedPx){r.minProjectedPx=projected;r.minProjectedFrame=t;}
            if(ratio<r.minVisible){r.minVisible=ratio;r.minVisibleFrame=t;}
          }
        }
      }
      report[f.id]={sampledFrames:times.length,firstFrame:times[0],lastFrame:times.at(-1),roles:rows};
    }
    return {report};
  }
  function dependencies(){
    need(globals.coverage?.edit&&globals.reframeTrack?.plan&&globals.playblast?.sheet&&globals.editTime?.plan,'camera/tool dependencies unavailable');
  }
  function coverageEdit(m,eligibility){
    return globals.coverage.edit({boxes:m.boxes,views:m.cameras.map(k=>({pos:k.view.pos,target:k.target,fov:k.view.fov})),
      aspect:m.aspect,duration:m.frames/m.fps,margin:m.masterMargin,cutCost:m.cutCost,
      ...(m.axis?{axis:m.axis}:{}),
      beats:m.beats.map((b,i)=>({at:b.atFrame/m.fps,roles:b.roles,height:b.height,join:b.join,
        poses:b.keys.map(t=>poses(m,t)),eligibleViews:eligibility[i]}))});
  }
  function plan(input) {
    dependencies();
    const m=config(input),quota={used:0};
    const base=()=>({...flags,state:'blocked',workTiles:quota.used,packageKey:null});
    const all=m.beats.map(b=>m.cameras.map((c,i)=>candidate(m,b,c,i)));
    const minGate=b=>[...new Set([b.atFrame,b.endFrame-1,Math.floor((b.atFrame+b.endFrame-1)/2),...b.cues.map(k=>k.frame)])].sort((a,b)=>a-b);
    for(const group of all)for(const k of group){
      if(k.fail)continue;
      const a=screenSamples(m,k,minGate(k.beat),quota);
      if(a.stop)return {...base(),reason:a.stop};
      if(a.failure)k.fail=a.failure;
    }
    const reject=()=>all.flatMap(g=>g.filter(k=>k.fail).map(k=>({shot:k.beat.id,camera:k.camera.id,...k.fail})));
    const blocked=(why,extra={})=>({...base(),reason:why,failures:reject(),...extra});
    let selected,choice;
    for(let tries=0;tries<=m.beats.length*m.cameras.length;tries++){
      const missing=all.find(g=>g.every(k=>k.fail));
      if(missing)return blocked('no-qualified-view',{shot:missing[0].beat.id});
      choice=coverageEdit(m,all.map(g=>g.filter(k=>!k.fail).map(k=>k.index)));
      if(choice.state!=='planned')return blocked('no-continuous-editorial-route',{coverage:choice.blocked});
      selected=choice.beats.map((p,i)=>all[i][p.view]);
      let failed=false;
      for(const k of selected){
        if(k.audit)continue;
        const b=k.beat,A=screenSamples(m,k,Array.from({length:b.endFrame-b.atFrame},(_,i)=>b.atFrame+i),quota);
        if(A.stop)return blocked(A.stop);
        if(A.failure){k.fail=A.failure;failed=true;break;}
        k.audit=A.report;
      }
      if(!failed)break;
    }
    if(!selected?.every(k=>k.audit&&!k.fail))return blocked('candidate-audit-exhausted');
    return finish(m,selected,quota,choice.cuts.length,reject());
  }
  function finish(m,selected,quota,cutCount,failures){
    const sources=Object.fromEntries(selected.map(k=>[k.beat.id,{fps:m.fps,frames:m.frames}]));
    const editorial={fps:m.fps,sources,segments:selected.map(({beat:b})=>({id:b.id,source:b.id,outputFrames:b.endFrame-b.atFrame,
      ...(b.atFrame?{join:'cut'}:{}),pins:[{at:0,frame:b.atFrame},{at:b.endFrame-b.atFrame,frame:b.endFrame}]})),
      beats:m.beats.flatMap(b=>b.cues.map(c=>({id:c.id,segment:b.id,atFrame:c.frame,sourceFrame:c.frame})))};
    const edit=globals.editTime.plan(editorial);
    if(edit.state!=='planned')return {...flags,state:'blocked',reason:'native-edit-time-refused',detail:edit.reason??null,workTiles:quota.used,packageKey:null,failures};
    const packShots=selected.map(k=>({id:k.beat.id,source:k.beat.id,atFrame:k.beat.atFrame,endFrame:k.beat.endFrame,camera:k.camera.id,
      roles:k.beat.roles,cues:k.beat.cues}));
    const formats=m.formats.map(k=>({id:k.id,raster:k.raster,aspect:k.aspect})),clock={fps:m.fps,frames:m.frames,sourceFrameZero:0};
    const portable={format:'auteur.camera-editorial/1',name:m.name,clock,formats,shots:packShots,edit:editorial,
      turnover:{format:'auteur.editorial-turnover/1',name:m.name,edit:editorial,placeholders:true}};
    const buildKey=digest({portable,authored:{boxes:m.boxes,motion:m.motion,cameras:m.cameras.map(k=>k.view)},
      proof:selected.map(k=>({proof:k.proof,audit:k.audit})),scoping:flags});
    const out=structuredClone({...flags,state:'planned',packageKey:buildKey,clock,formats,shots:packShots,failures,
      validation:{workTiles:quota.used,coverageEdits:cutCount,sampledEveryIntegerFrame:true,continuousGeometry:true}});
    saved.set(out,{m,edit,buildKey,portable,selected});
    return out;
  }
  function repair(input,options={}) {
    dependencies();
    const m=config(input),o=fields(options,['variants','cuts','minShotFrames','frameCost','maxTiles'],'repair'),
      {minShotFrames=1,frameCost=4,maxTiles=MAX_TILES}=o;
    need(Number.isInteger(minShotFrames)&&num(minShotFrames,1,24)&&Number.isInteger(frameCost)&&num(frameCost,1,1000)&&
      Number.isInteger(maxTiles)&&num(maxTiles,1,MAX_TILES),'invalid repair minimum hold, frame cost or raster budget');
    const originals=new Map(m.cameras.map(c=>[c.id,c])),seen=new Set(m.cameras.map(c=>c.id.toLowerCase())),
      beatIds=m.beats.map(k=>k.id),optionsByBeat=fields(o.cuts??{},beatIds.slice(1),'repair cut options');
    const variants=named(o.variants??{},0,16,'repair variants').map(([id,input])=>{
      const v=fields(input,['parent','offset','aim','fovDelta','cost','onlyBeats'],id+' variant'),base=originals.get(v.parent),
        right=base?.frame.right;
      need(base&&!seen.has(id.toLowerCase())&&Number.isInteger(v.cost)&&num(v.cost,1,1000),id+' needs a base camera, new ID and a positive integer cost');
      seen.add(id.toLowerCase());
      // An intervention is a discrete, caller-authorized new standing
      // camera, not an instruction to move the game or a physical rig.
      const offset=vector(v.offset??[0,0,0],3,-5,5,id+' right/plan-depth/height offset'),
        aim=vector(v.aim??[0,0,0],3,-5,5,id+' world aim delta'),fovDelta=v.fovDelta??0;
      const ids=list(v.onlyBeats??beatIds,1,beatIds.length,id+' onlyBeats');
      need(ids.every(k=>beatIds.includes(k))&&new Set(ids).size===ids.length&&num(fovDelta,-35,35)&&
        mag(offset)<=5&&mag(aim)<=5&&(mag(offset)+mag(aim)+Math.abs(fovDelta)>1e-8),id+' invalid or empty intervention');
      const [x,y,z]=offset,d=[-right[1],right[0],0],position=base.view.pos.map((v,i)=>v+x*right[i]+y*d[i]+(i===2?z:0)),
        target=base.target.map((v,i)=>v+aim[i]);
      const c=makeCamera(id,position,target,base.view.fov+fovDelta,m.aspect);
      return {...c,parent:base.id,cost:v.cost,onlyBeats:ids,offset,aim,fovDelta};
    });
    const boundaries=m.beats.map((b,i)=>{
      const x=optionsByBeat[b.id];
      if(x===undefined)return [b.atFrame];
      const frames=list(x,1,5,b.id+' cut frames');
      need(frames.every(n=>Number.isInteger(n)&&num(n,1,m.frames-1)&&Math.abs(n-b.atFrame)<=24)&&new Set(frames).size===frames.length,
        b.id+' requires distinct integer alternatives within 24 frames of its authored cut');
      return [...new Set([b.atFrame,...frames])].sort((a,b)=>a-b);
    }).concat([[m.frames]]);
    const cs=[...m.cameras.map(c=>({...c,parent:c.id,cost:0})),...variants];
    const quota={used:0,max:maxTiles},geometry=new Map(),reports={baseline:[],alternatives:[]},counts={baseline:{},alternatives:{}},
      counted={baseline:new Set(),alternatives:new Set()},work={geometryEvaluated:0,pathsAudited:0,blockedIntervals:0,transitionRefusals:0};
    const m0={format:'auteur.camera-repair/1',source:'authored-camera-repair-proxy',visualConfirmed:null,mediaVerdict:null,executed:false,
      rankedObjective:'minimum intervention + native cut-frame costs; then fewer moved cuts, fewer changed beat cameras, authored framing preference and deterministic iteration',
      limits:'Finite, explicitly authorized static variants and integer cut frames only. Exact model geometry and sampled opaque box raster. Not a game test, real media verdict, clearance assessment, or guarantee that no unlisted change works.'};
    const record=(phase,reason,fields)=>{
      const row={reason,...fields},key=JSON.stringify(row);
      if(counted[phase].has(key))return;
      counted[phase].add(key);
      counts[phase][reason]=(counts[phase][reason]??0)+1;
      const a=reports[phase];
      if(a.length<12&&!a.some(x=>x.reason===reason&&x.shot===row.shot&&x.camera===row.camera&&x.fromCamera===row.fromCamera))a.push(row);
    };
    const stats=()=>({...work,rasterTiles:quota.used,geometryLimit:MAX_REPAIR_GEOMETRY,rasterLimit:maxTiles});
    const snapshot={
      name:m.name,fps:m.fps,frames:m.frames,boxes:m.boxes,motion:m.motion,axis:m.axis,formats:m.formats,
      masterMargin:m.masterMargin,cutCost:m.cutCost,beats:m.beats.map(b=>({id:b.id,atFrame:b.atFrame,endFrame:b.endFrame,roles:b.roles,
        cues:b.cues,avoid:b.avoid,join:b.join,height:b.height})),cameras:m.cameras.map(c=>({id:c.id,view:c.view,target:c.target}))
    };
    const briefKey=digest(snapshot),authorityKey=digest({briefKey,boundaries,variants:variants.map(c=>({id:c.id,parent:c.parent,onlyBeats:c.onlyBeats,
      offset:c.offset,aim:c.aim,fovDelta:c.fovDelta,cost:c.cost})),minShotFrames,frameCost});
    const compare=(a,b)=>a.cost-b.cost||a.cuts-b.cuts||a.moves-b.moves||a.style-b.style;
    const window=(old,start,end)=>{
      if(end-start<minShotFrames||old.cues.some(k=>k.frame<start||k.frame>=end))return null;
      const b=withWindow(old,start,end,m.motion,m.axis);
      return b.keys.length<=16?b:null;
    };
    let stopped=null;
    function geometryAt(phase,b,cam) {
      const key=b.id+'/'+b.atFrame+'/'+b.endFrame+'/'+cam.id;
      let k=geometry.get(key);
      if(!k) {
        if(work.geometryEvaluated>=MAX_REPAIR_GEOMETRY){stopped='geometry-budget';return null;}
        work.geometryEvaluated++;
        k=candidate(m,b,cam,cs.indexOf(cam));
        geometry.set(key,k);
      }
      if(k.fail){
        const {reason,...data}=k.fail;
        record(phase,reason,{shot:b.id,camera:cam.id,atFrame:b.atFrame,endFrame:b.endFrame,...data});
        return null;
      }
      return k;
    }
    function route(phase){
      const adjusted=phase==='alternatives',grid=adjusted?boundaries:m.beats.map(b=>[b.atFrame]).concat([[m.frames]]);
      let paths=[{cost:0,cuts:0,moves:0,style:0,knots:0,endFrame:0,previous:null,step:null}];
      for(const [i,old] of m.beats.entries()){
        const next=new Map(),prefixes=new Map();
        for(const z of paths){
          if(!prefixes.has(z.endFrame))prefixes.set(z.endFrame,[]);
          prefixes.get(z.endFrame).push(z);
        }
        for(const [start,entries] of prefixes)for(const end of grid[i+1]){
          const b=window(old,start,end),cutFrames=Math.abs(start-old.atFrame);
          if(!b){work.blockedIntervals++;record(phase,'interval-cue-hold-or-knot-limit',{shot:old.id,atFrame:start,endFrame:end});continue;}
          for(const cam of adjusted?cs:cs.slice(0,m.cameras.length)){
            if(old.avoid.includes(cam.parent)||cam.onlyBeats&&!cam.onlyBeats.includes(old.id))continue;
            const k=geometryAt(phase,b,cam);
            if(stopped)return null;
            if(!k)continue;
            for(const z of entries){
              const prev=z.step,knots=z.knots+b.keys.length;
              if(knots>120){record(phase,'total-knot-limit',{shot:old.id,atFrame:start,endFrame:end});continue;}
              if(prev){
                const sameView=prev.camera.id===cam.id,
                  reject=coverageTransitionIssue(
                    {...prev.camera.frame,fov:prev.camera.view.fov},{...cam.frame,fov:cam.view.fov},
                    {sameView,previousSide:prev.side,side:k.side,join:b.join});
                if(reject){work.transitionRefusals++;record(phase,reject,{shot:old.id,fromCamera:prev.camera.id,camera:cam.id,atFrame:start,endFrame:end});continue;}
              }
              const path={cost:z.cost+cam.cost+frameCost*cutFrames,cuts:z.cuts+Number(cutFrames>0),moves:z.moves+Number(cam.cost>0),
                style:z.style+k.heightError+(prev&&prev.camera.id!==cam.id?m.cutCost:0),knots,endFrame:end,previous:z,step:k};
              // At this point camera and side, exclusive end, and consumed
              // knot budget capture everything future edges can see.
              const slot=cam.id+'/'+k.side+'/'+end+'/'+knots,oldPath=next.get(slot);
              if(!oldPath||compare(path,oldPath)<0)next.set(slot,path);
            }
          }
        }
        paths=[...next.values()];
        if(!paths.length){record(phase,'no-reachable-beat',{shot:old.id,atFrame:old.atFrame});return null;}
      }
      const best=paths.sort(compare)[0],steps=[];
      for(let x=best;x.step;x=x.previous)steps.push(x.step);
      return {...best,steps:steps.reverse()};
    }
    function audit(phase){
      for(let run=0;run<MAX_REPAIR_PATHS;run++){
        const z=route(phase);
        if(!z)return null;
        work.pathsAudited++;
        let failed=false;
        for(const k of z.steps){
          if(k.audit)continue;
          const b=k.beat,frames=Array.from({length:b.endFrame-b.atFrame},(_,i)=>b.atFrame+i);
          const A=screenSamples(m,k,frames,quota);
          if(A.stop){stopped='raster-budget';return null;}
          if(A.failure){
            k.fail=A.failure;failed=true;
            const {reason,...data}=k.fail;
            record(phase,reason,{shot:b.id,camera:k.camera.id,atFrame:b.atFrame,endFrame:b.endFrame,...data});
            break;
          }
          k.audit=A.report;
        }
        if(!failed)return z;
      }
      stopped='route-audit-budget';return null;
    }
    const before=audit('baseline'),baselineEstablished=!stopped,after=before||(!stopped?audit('alternatives'):null);
    const evidence=()=>({baseline:{state:before?'qualified':baselineEstablished?'blocked':'not-established',
      witness:reports.baseline,counts:counts.baseline},alternatives:{witness:reports.alternatives,counts:counts.alternatives},work:stats()});
    const blocked=(reason,extra={})=>({...m0,state:'blocked',reason,exhausted:!!stopped,briefKey,authorityKey,plan:null,packageKey:null,
      ...evidence(),...extra});
    if(!after)return blocked(stopped??'no-admissible-camera-repair');
    const selected=after.steps,used=[...new Map(selected.map(k=>[k.camera.id,k.camera])).values()],
      full={...m,cameras:used,beats:selected.map(k=>k.beat)},pinned=coverageEdit(full,full.beats.map(b=>
        [used.findIndex(c=>c.id===selected.find(k=>k.beat.id===b.id).camera.id)]));
    if(pinned.state!=='planned')return blocked('independent-coverage-refused',{coverage:pinned.blocked});
    const plan=finish(full,selected,quota,pinned.cuts.length,[]);
    if(plan.state!=='planned')return blocked(plan.reason,{detail:plan.detail});
    const moves=selected.flatMap(k=>{
      const cam=k.camera;
      return cam.cost?[{shot:k.beat.id,camera:cam.id,parent:cam.parent,offsetUm:cam.offset.map(micro),aimUm:cam.aim.map(micro),
        fovMicroDeg:micro(cam.fovDelta),cost:cam.cost}]:[];
    }),cuts=selected.flatMap((k,i)=>{
      const from=m.beats[i].atFrame,to=k.beat.atFrame;
      return from!==to?[{enter:k.beat.id,from,to,cost:Math.abs(to-from)*frameCost}]:[];
    });
    const clock={fps:m.fps,frames:m.frames,sourceFrameZero:0},
      accepted=selected.map(k=>({shot:k.beat.id,camera:k.camera.id,base:k.camera.parent,atFrame:k.beat.atFrame,
        endFrame:k.beat.endFrame,roles:k.beat.roles,cues:k.beat.cues}));
    const repairKey=digest({briefKey,authorityKey,packageKey:plan.packageKey,moves,cuts,clock});
    const result={...structuredClone({...m0,state:before?'unchanged':'repair-planned',exhausted:false,briefKey,authorityKey,
      repairKey,packageKey:plan.packageKey,clock,accepted,changes:{objective:after.cost,cutMoves:cuts.length,cameraChanges:moves.length,moves,cuts},
      ...evidence()}),plan};
    repairSaved.set(result,{m,plan,repairKey});
    return result;
  }

  function compareRepair(r,options){
    const R=repairSaved.get(r);need(R,'expected original verified camera repair');
    const o=fields(options,['beforeCamera','format','atFrame'],'repair comparison'),m=R.m,T=o.atFrame,
      f=m.formats.find(k=>k.id===o.format),cam=m.cameras.find(k=>k.id===o.beforeCamera),z=original(R.plan);
    need(f&&cam&&Number.isInteger(T)&&num(T,0,m.frames-1),'choose original camera, format and integer frame');
    const b=m.beats.find(k=>k.atFrame<=T&&T<k.endFrame),A=candidate(m,b,cam,m.cameras.indexOf(cam)),
      B=z.selected.find(k=>k.beat.atFrame<=T&&T<k.beat.endFrame);
    const common={...flags,source:'authored-camera-repair-comparison',repairKey:R.repairKey,packageKey:z.buildKey,
      atFrame:T,format:f.id,layout:['original-hypothesis','verified-repair']};
    // An invalid optical or excluded original is not an at-frame image.
    // In particular never fall back to another crop to draw a comparison.
    if(A.fail)return {...common,state:'blocked',reason:A.fail.reason,detail:A.fail};
    const views=[viewAt(m,A,f,T),viewAt(z.m,B,f,T)];
    if(views.some(k=>k.state!=='modeled'))return {...common,state:'blocked',reason:'unrepresentable-paired-view'};
    const scene=poses(m,T),q=globals.playblast.sheet({boxes:m.boxes,
      frames:views.map(k=>({atS:T/m.fps,view:k.view,poses:scene})),width:f.raster[0],height:f.raster[1],columns:2});
    const read=(k,i)=>{
      const p=q.frames[i],ids=[...new Set([...A.beat.roles,...B.beat.roles])];
      return {shot:k.beat.id,camera:k.camera.id,requiredRoles:k.beat.roles,tile:p.tile,inside:p.cameraInside,
        roles:Object.fromEntries(ids.map(id=>{
          const [projectedPx,visiblePx,occludedPx,tiedPx]=p.stats[q.palette.findIndex(k=>k[0]===id)],required=k.beat.roles.includes(id);
          return [id,{projectedPx,visiblePx,occludedPx,tiedPx,meetsGate:required?
            projectedPx>=f.minProjectedPx&&visiblePx/projectedPx+edge>=f.minVisible&&!p.cameraInside.length:null}];
        }))};
    };
    const data=Number.isInteger(q.image)?s?.images?.[q.image-1]?.data:null;
    return structuredClone({...common,state:typeof data==='string'?'proxy_rendered':'proxy_partial',issue:q.issue,
      before:read(A,0),after:read(B,1),
      artifact:typeof data==='string'?{kind:'camera-repair-pair',proxyOnly:true,image:q.image,sha256:createHash('sha256')
        .update(Buffer.from(data,'base64')).digest('hex')}:null});
  }

  function reframeLocal(p,input){
    const z=original(p),o=fields(input,['windows','maxTiles'],'local crop refinement'),{maxTiles=MAX_TILES}=o;
    need(Number.isInteger(maxTiles)&&num(maxTiles,1,MAX_TILES),'invalid local-raster budget');
    const m=z.m,groups=new Map(),quota={used:0,max:maxTiles},common={...flags,baselinePackageKey:z.buildKey};
    const nonzero=v=>v.some(x=>x!==0);
    for(const q of list(o.windows,1,4,'crop windows')){
      const x=fields(q,['shot','format','keys'],'crop window'),k=z.selected.find(k=>k.beat.id===x.shot),
        f=m.formats.find(k=>k.id===x.format);
      need(k&&f,'crop window requires an existing shot/format');
      const b=k.beat,keys=list(x.keys,2,4,'crop offset keys').map(v=>{
        const row=fields(v,['frame','deltaUV'],'crop offset key');
        need(Number.isInteger(row.frame)&&num(row.frame,b.atFrame,b.endFrame),'crop keys in the chosen native shot only');
        return {frame:row.frame,deltaUV:vector(row.deltaUV,2,-.25,.25,'source crop offset')};
      });
      const first=keys[0],last=keys.at(-1);
      need(keys.slice(1).every((v,i)=>v.frame>keys[i].frame)&&keys.some(v=>nonzero(v.deltaUV))&&
        (!nonzero(first.deltaUV)||first.frame===b.atFrame)&&(!nonzero(last.deltaUV)||last.frame===b.endFrame),
        'order localized nonzero crop keys and return to the original path at interior window boundaries');
      const key=b.id+'/'+f.id;
      if(!groups.has(key))groups.set(key,{k,f,windows:[]});
      const a=groups.get(key).windows;
      need(!a.some(q=>first.frame<=q.at(-1).frame&&q[0].frame<=last.frame),'crop windows on one shot and format must not overlap');
      a.push(keys);
    }
    const selected=[...z.selected],witnesses=[];
    const refuse=(why,details)=>({...common,state:'blocked',reason:why,packageKey:null,workTiles:quota.used,...details});
    function offsetAt(keys,frame){
      if(frame<keys[0].frame||frame>keys.at(-1).frame)return [0,0];
      const i=keys.findIndex(k=>k.frame>=frame);
      if(i===0)return keys[0].deltaUV;
      const a=keys[i-1],b=keys[i];
      return mix(a.deltaUV,b.deltaUV,(frame-a.frame)/(b.frame-a.frame));
    }
    for(const {k,f,windows} of groups.values()){
      const b=k.beat,key={shot:b.id,format:f.id};
      const idx=z.selected.indexOf(k),draft={...selected[idx],crops:{...selected[idx].crops},proof:{...selected[idx].proof},
        audit:{...selected[idx].audit}};
      const K=[...new Set([...k.proof[f.id].cropKeys.map(v=>v.frame),...b.keys,...windows.flatMap(w=>w.map(q=>q.frame))])].sort((a,b)=>a-b);
      if(K.length>16)return refuse('local-crop-knot-budget',{...key,needed:K.length});
      const pins=K.map(frame=>{
        const base=globals.reframeTrack.frame(k.crops[f.id],(frame-b.atFrame)/m.fps).center;
        const window=windows.find(w=>frame>=w[0].frame&&frame<=w.at(-1).frame),d=window?offsetAt(window,frame):[0,0];
        return base.map((x,i)=>x+d[i]);
      });
      const invalid=pins.findIndex(v=>v.some(q=>!num(q,0,1)));
      if(invalid>=0)return refuse('local-crop-center-outside-source',{...key,frame:K[invalid]});
      const r=buildCrop(m,draft,f,K,K.map(t=>corners(m,k.camera,b.roles,t)),pins);
      if(r.fail)return refuse(r.fail.reason,{...key,witness:r.fail});
      // Every original and correction knot is pinned; both paths are
      // affine between them. Equality outside the authorized windows
      // follows continuously, not just on the sampled image times.
      const pinError=r.crop.shots[0].keys.reduce((worst,row,i)=>Math.max(worst,...row.center.map((v,j)=>Math.abs(v-pins[i][j]))),0);
      if(pinError>1e-8)return refuse('local-crop-pin-recheck',{...key,pinError});
      draft.crops[f.id]=r.crop;draft.proof[f.id]=r.proof;
      const A=screenSamples(m,draft,Array.from({length:b.endFrame-b.atFrame},(_,i)=>b.atFrame+i),quota,[f]);
      if(A.stop)return refuse(A.stop,key);
      if(A.failure)return refuse(A.failure.reason,{...key,witness:A.failure});
      draft.audit[f.id]=A.report[f.id];
      witnesses.push({...key,fromFrame:b.atFrame,endFrame:b.endFrame,
        windows:windows.map(w=>w.map(q=>({frame:q.frame,deltaUvNano:q.deltaUV.map(nano)}))),
        exactPinsChecked:K.length,framesReaudited:A.report[f.id].sampledFrames});
      selected[idx]=draft;
    }
    const revised=finish(m,selected,quota,selected.filter((k,i)=>i>0&&k.camera.id!==selected[i-1].camera.id).length,[]);
    if(revised.state!=='planned')return refuse(revised.reason,{detail:revised.detail??null});
    return Object.assign(revised,common,{localWindows:structuredClone(witnesses),authorityScope:'source crop offsets only within declared windows'});
  }
  function original(p){
    const m=saved.get(p);need(m,'expected original verified camera-editorial plan');return m;
  }
  function handoff(p) {
    const z=original(p);
    const whole=structuredClone({...flags,...z.portable,packageKey:z.buildKey,
      proofScope:'Authored frame coordinates and conditional model proof only; editorial turnover contains missing media placeholders.'});
    // Whoever takes it in (reviewPress.fromCamera) sees by this whether anything in it was changed on the way.
    return {...whole,handoffKey:handoffKeyOf(whole)};
  }
  function shot(p,id) {
    const z=original(p),k=z.selected.find(k=>k.beat.id===id);need(k,'unknown selected shot');
    return structuredClone({...flags,state:'planned',packageKey:z.buildKey,id,
      camera:k.camera.id,atFrame:k.beat.atFrame,endFrame:k.beat.endFrame,cues:k.beat.cues,
      master:{posUm:k.camera.view.pos.map(micro),rotMicroDeg:k.camera.view.rotDeg.map(micro),fovMicroDeg:micro(k.camera.view.fov)},
      formats:Object.fromEntries(z.m.formats.map(f=>[f.id,{...k.proof[f.id],visibility:k.audit[f.id]}]))});
  }
  function resolved(z,k,f,t) {
    const q=viewAt(z.m,k,f,t);need(q.state==='modeled','crop cannot be represented by this proxy viewport');
    return structuredClone({...flags,state:'modeled',view:q.view,poses:poses(z.m,t),atFrame:t,
      shot:k.beat.id,format:f.id,rectUvNano:q.rect.map(nano)});
  }
  // An Animatic source receipt binds one shot + one format. Animatic uses
  // source seconds; the public full-plan API uses editorial frame units.
  function frame(p,t,options) {
    const source=sourceReceipts.get(p);
    if(source){
      const T=t*source.z.m.fps;need(num(T,source.k.beat.atFrame-edge,source.k.beat.endFrame+edge),'animatic source time left its shot');
      const frame=clampNear(T,source.k.beat.atFrame,source.k.beat.endFrame);
      return resolved(source.z,source.k,source.f,frame);
    }
    const z=original(p),o=fields(options,['format','side'],'frame'),
      f=z.m.formats.find(k=>k.id===o.format),side=o.side??'right';
    need(f&&num(t,0,z.m.frames)&&['left','right'].includes(side),'invalid format, frame coordinate or cut side');
    const k=side==='right'&&t!==z.m.frames?z.selected.find(k=>t>=k.beat.atFrame&&t<k.beat.endFrame):
      [...z.selected].reverse().find(k=>t>k.beat.atFrame&&t<=k.beat.endFrame)??z.selected[0];
    return resolved(z,k,f,t);
  }
  const clampNear=(x,a,b)=>Math.max(a,Math.min(x,b));
  function preview(p,options) {
    const z=original(p),o=fields(options,['format','fromFrame','toFrame','previewFps','strip'],'preview'),
      f=z.m.formats.find(k=>k.id===o.format),
      {fromFrame=0,toFrame=z.m.frames,strip=true}=o,defaultFps=Array.from({length:13},(_,i)=>16-i).find(n=>z.m.fps%n===0),
      fps=o.previewFps??defaultFps;
    need(f&&typeof strip==='boolean'&&Number.isInteger(fromFrame)&&Number.isInteger(toFrame)&&
      num(fromFrame,0,z.m.frames-1)&&num(toFrame,fromFrame+1,z.m.frames),'invalid format, trim or strip');
    if(!Number.isInteger(fps)||!num(fps,4,16)||z.m.fps%fps!==0)
      return {...flags,state:'blocked',reason:'preview-fps-must-divide-editorial-fps',packageKey:z.buildKey,format:f.id};
    if((toFrame-fromFrame)/z.m.fps>6)return {...flags,state:'blocked',reason:'preview-select-at-most-six-seconds',packageKey:z.buildKey,format:f.id};
    const bank=Object.fromEntries(z.selected.map(k=>{
      const token={};sourceReceipts.set(token,{z,k,f});
      return [k.beat.id,{boxes:z.m.boxes,camera:{kind:'cameraEditorial',plan:token}}];
    }));
    const r=globals.animatic.render(z.edit,bank,{fromFrame,toFrame,fps,width:f.raster[0],height:f.raster[1],strip,
      cueFrames:z.portable.edit.beats.map(k=>k.atFrame)});
    const artifacts=[];
    for(const [kind,image] of [['timed-apng',r.image],['static-strip',r.stripImage]]){
      const data=Number.isInteger(image)?s?.images?.[image-1]?.data:null;
      if(typeof data==='string')
        artifacts.push({kind,image,proxyOnly:true,sha256:createHash('sha256').update(Buffer.from(data,'base64')).digest('hex')});
    }
    return {...r,...flags,packageKey:z.buildKey,format:f.id,previewFps:fps,artifacts};
  }
  return {globals:{cameraEditorial:{plan,repair,compareRepair,reframeLocal,handoff,shot,frame,preview}}};
}
