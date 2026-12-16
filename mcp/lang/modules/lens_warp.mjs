// Fit a shared radial lens model against known camera geometry, not footage.
// Radius is measured from the supplied principal point in half-image diagonals.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal} from './spatial.mjs';

const tags=['lens calibration','barrel distortion','pincushion','radial','undistort','matched lens','optical warp','image marks'];
const example=`const view={pos:[0,0,0],rotDeg:[0,0,0],fov:90,size:[1000,1000]};
const rows=[[-4,-3],[5,-3],[-1,2],[-7,6],[3,4],[-6,0],[7,6],[-3,1]];
const marks=rows.map(([x,z],i)=>{
  const u=x*50,v=-z*50,r2=(u*u+v*v)/500000;
  const scale=1-.18*r2+.04*r2*r2;
  return {id:"m"+i,view:"stage",world:[x,10,z],
    pixel:[500+u*scale,500+v*scale],use:i<6?"fit":"check"};
});
const p=lensWarp.fit({views:{stage:view},marks,maxFitPx:.2,maxCheckPx:.2});`;
export const api=[{
  name:'lensWarp.fit',sig:'lensWarp.fit({views,marks,maxFitPx=.75,maxCheckPx=.75})',
  returns:'{state:"fitted"|"blocked",source:"supplied-lens-marks",model?,checks?,issues?,visualConfirmed:null,executed:false}',
  required:['state','source','visualConfirmed'],tags,example:example+'return p',
  summary:'Offline: fit the simplest radial lens model (none, one or two terms) against supplied 3D-to-pixel marks and known camera views with the same vertical field of view and aspect. Only training marks choose the model; independent edge marks can veto it, not silently choose another. Reject a noninvertible fitted sensor. No image, game, camera or measurement I/O. See docs/lens-warp.md.',
},{
  name:'lensWarp.project',sig:'lensWarp.project(originalFit,view,[world,...])',
  returns:'{state:"modeled",rows:[{state,ideal?,pixel?,inFrame?,radius?}],visualConfirmed:null,executed:false}',
  required:['state','rows','visualConfirmed'],tags,
  example:example+'return p.state==="fitted"?lensWarp.project(p,view,[[6,10,5]]):p',
  summary:'Offline: project supplied XYZ through that original fitted model in a new supplied view of the same vertical field of view and aspect. Emit ideal and distorted pixels, or an explicit unsupported depth/radius outcome.',
},{
  name:'lensWarp.rectify',sig:'lensWarp.rectify(originalFit,view,[[x,y],...])',
  returns:'{state:"modeled",rows:[{state,pixel,ideal?,inFrame?,radius?}],visualConfirmed:null,executed:false}',
  required:['state','rows','visualConfirmed'],tags,
  example:example+'return p.state==="fitted"?lensWarp.rectify(p,view,[marks[6].pixel]):p',
  summary:'Offline: turn distorted pixel marks back into ideal pixel coordinates using a bounded monotone inverse. Never reads or changes an image. Report points beyond the calibrated inverse domain instead of extrapolating.',
},{
  name:'lensWarp.sampleST',sig:'lensWarp.sampleST(originalFit,view,"undistort"|"redistort",[[x,y],...])',
  returns:'{state:"modeled",mode,rows:[{output,sourcePixel,uv,coverage,blue}],visualConfirmed:null,executed:false}',
  required:['state','rows','visualConfirmed'],tags:[...tags,'STMap','OpenEXR','compositing','pixel warp','VFX lens interchange'],
  example:example+'return p.state==="fitted"?lensWarp.sampleST(p,view,"undistort",[[500.5,500.5],[725.5,375.5]]):p',
  summary:'Offline: sample a calibrated destination-to-source STMap without reading an image. Undistort: ideal output samples distorted input. Redistort: distorted output samples ideal input. Explicitly mark out-of-source samples and unverified outer radii. See docs/lens-stmap.md for local 32-bit EXR export.',
}];

const flags={source:'supplied-lens-marks',visualConfirmed:null,executed:false,runtimeCamera:null,
  limits:'Radial-only model conditional on supplied camera poses, FOV, principal points, square pixels, aspect and correspondences. No image read, tangential distortion, optics certification, live footage or game camera change.'};
const within=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k);
const data=d=>d&&Object.hasOwn(d,'value');
const range=(x,lo,hi)=>!isProxy(x)&&Array.isArray(x)&&x.length>=lo&&x.length<=hi&&
  Array.from({length:x.length},(_,i)=>data(own(x,i))).every(Boolean);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const tuple=(x,n,lo,hi)=>range(x,n,n)&&copy(x).every(v=>within(v,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,edgeTol=1e-10;
const gain=(r2,[a,b])=>1+r2*(a+r2*b);
const scale=(v,c)=>v.map(x=>x*c);
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v);
const closeAspect=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(1,a,b);

function projectIdeal(view,world) {
  const [x,d,z]=toLocal(view,world);
  if(d<.05||d>500) return null;
  const n=scale([x,-z],view.idealScale/d),radius=norm(n);
  return {n,radius,pixel:add(view.center,scale(n,view.radiusPx))};
}
// A single safeguarded inverse is shared by lensWarp.rectify and both interchange surfaces.
function idealRadius(dist,p) {
  if(dist===0)return 0;
  if(dist>p.maxDistorted+edgeTol)return null;
  let lo=0,hi=p.domainRadius,r=Math.min(dist,hi);
  const a=p.k[0],b=p.k[1];
  if(a===0&&b===0)return r;
  for(let i=0;i<96;i++){
    const t=r*r,d=r*(1+t*(a+t*b))-dist;
    if(Math.abs(d)<1e-14)return r;
    if(d<0)lo=r;
    else hi=r;
    if(hi-lo<1e-13)return (lo+hi)/2;
    const next=r-d/(1+t*(3*a+t*5*b));
    // Interleave with bisection so a near-boundary Newton step cannot stall the proof.
    r=(i%2===0&&next>lo&&next<hi)?next:(lo+hi)/2;
  }
  return (lo+hi)/2;
}
function cameraPixel(v,p){return add(v.center,scale(p,v.radiusPx));}
function inFrame(v,p){return p.every((x,i)=>0<=x&&x<=v.size[i]);}

// A strictly increasing radial function has one inverse everywhere in its
// certified disk. The derivative is quadratic in r²; check its interior
// extremum and endpoints rather than sampling radii and hoping.
function slopes(radius,[a,b]) {
  const q=radius*radius,turn=-3*a/(10*b);
  const ts=turn>0&&turn<q?[0,turn,q]:[0,q];
  const d=ts.map(x=>1+x*(3*a+x*5*b));
  return {minSlope:Math.min(...d),maxSlope:Math.max(...d)};
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('lensWarp: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((proto===null||!isProxy(proto)&&Object.getPrototypeOf(proto)===null)&&
      keys.every(k=>typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),
      label+' needs own data fields and no unexpected keys');
    return Object.assign(Object.create(null),Object.fromEntries(keys.map(k=>[k,own(x,k).value])));
  }
  function world(p,label,lim=10000){need(tuple(p,3,-lim,lim),label+' needs 3 bounded coordinates');return copy(p);}
  function view(v,label) {
    v=fields(v,['pos','rotDeg','fov','size','opticalCenter'],label);
    const pos=world(v.pos,label+' pos'),rot=world(v.rotDeg,label+' rotation',360),
      {size:s,fov,opticalCenter:uv=[.5,.5]}=v;
    need(tuple(s,2,64,8192)&&copy(s).every(Number.isInteger)&&within(fov,10,130)&&tuple(uv,2,.25,.75),
      label+' needs size 64..8192, vertical fov 10..130°, opticalCenter .25..0.75 of image');
    const size=copy(s),radiusPx=norm(size)/2,center=copy(uv).map((v,i)=>v*size[i]);
    return {...axesFromRotation(rot),fov,pos,size,center,radiusPx,aspect:size[0]/size[1],
      idealScale:size[1]/(2*radiusPx*Math.tan(fov*rad/2)),
      outer:norm(center.map((v,i)=>Math.max(v,size[i]-v)))/radiusPx};
  }
  function readPixels(p,v,label) {
    need(tuple(p,2,0,8192),label+' needs 2 bounded coordinates');
    const q=copy(p);need(inFrame(v,q),label+' must lie inside the authored image');
    return q;
  }
  function fit(input) {
    input=fields(input,['views','marks','maxFitPx','maxCheckPx'],'fit');
    const {marks,maxFitPx=.75,maxCheckPx=.75}=input;
    need(within(maxFitPx,.001,20)&&within(maxCheckPx,.001,20),'pixel tolerances must be .001..20');
    const views=fields(input.views,null,'views');
    const ids=Object.keys(views).sort();
    need(range(ids,1,6)&&ids.every(nm)&&new Set(ids.map(x=>x.toLowerCase())).size===ids.length,'use 1..6 distinct simple view names');
    const V=Object.fromEntries(ids.map(r=>[r,view(views[r],r)]));
    const {aspect,fov}=V[ids[0]],domainRadius=Math.max(...ids.map(r=>V[r].outer));
    need(ids.every(r=>closeAspect(V[r].aspect,aspect)&&Math.abs(V[r].fov-fov)<=1e-8),
      'views must share the same aspect and vertical fov');
    need(range(marks,6,64),'need 6..64 fitting/check marks');
    const names=new Set(),rows=[];
    for(const m0 of copy(marks)) {
      const m=fields(m0,['id','view','world','pixel','use'],'mark');
      const {id,use,view:r}=m;
      need(nm(id)&&!names.has(id.toLowerCase()),'marks need distinct simple IDs');names.add(id.toLowerCase());
      need(ids.includes(r)&&(use==='fit'||use==='check'),id+' needs a supplied view and explicit fit/check use');
      const camera=V[r],obs=readPixels(m.pixel,camera,id+' pixel'),g=projectIdeal(camera,world(m.world,id+' world'));
      need(g&&g.radius<=domainRadius+edgeTol,id+' ideal mark is outside modeled depth or host sensor radius');
      need(!rows.some(n=>n.view===r&&(norm(sub(n.g.pixel,g.pixel))<.001||norm(sub(n.obs,obs))<.001)),
        id+' duplicates an ideal ray or measured pixel within the same view');
      rows.push({id,view:r,use,camera,g,obs,r2:g.radius*g.radius});
    }
    const train=rows.filter(m=>m.use==='fit'),check=rows.filter(m=>m.use==='check'),replies=[];
    const block=(issues,more={})=>({...flags,state:'blocked',issues,candidates:replies,...more});
    const coverage=ids.map(id=>{
      const a=train.filter(n=>n.view===id),b=check.filter(n=>n.view===id);
      return {id,fit:a.length,check:b.length,fitRadius:Math.max(0,...a.map(n=>n.g.radius)),
        checkRadius:Math.max(0,...b.map(n=>n.g.radius))};
    });
    const lack=coverage.find(v=>v.fit<3||v.check<2||v.fitRadius<.55||v.checkRadius<Math.max(.5,v.fitRadius*.75));
    if(train.length<4||lack) return block([{why:'insufficient-independent-edge-marks',view:lack?.id??null}],{coverage});
    let A=0,B=0,C=0,P=0,Q=0;
    for(const n of train) {
      const t=n.r2,d=sub(scale(sub(n.obs,n.camera.center),1/n.camera.radiusPx),n.g.n);
      const q=t*(n.g.n[0]*d[0]+n.g.n[1]*d[1]);
      A+=t*t*t;B+=t*t*t*t;C+=t*t*t*t*t;P+=q;Q+=t*q;
    }
    const det=A*C-B*B,rank=det/(A*C),radii=train.map(m=>m.g.radius);
    function errors(sample,k) {
      const all=sample.map(({id,g,obs,camera,r2,view})=>{
        const pixel=cameraPixel(camera,scale(g.n,gain(r2,k)));
        return {id,view,errorPx:norm(sub(pixel,obs)),pixel};
      }).sort((a,b)=>b.errorPx-a.errorPx||a.id.localeCompare(b.id));
      return {count:sample.length,maxPx:all[0].errorPx,worst:all[0].id,
        rmsPx:Math.sqrt(all.reduce((v,r)=>v+r.errorPx*r.errorPx,0)/sample.length),
        rows:all};
    }
    let chosen;
    for(const id of ['ideal','k1','k1k2']) {
      if(id==='k1k2'&&(rank<.002||Math.max(...radii)-Math.min(...radii)<.25||train.length<6)){
        replies.push({id,state:'refused',why:'two-term-radii-not-independent'});continue;
      }
      const k=id==='ideal'?[0,0]:id==='k1'?[P/A,0]:[(C*P-B*Q)/det,(A*Q-B*P)/det];
      const {minSlope,maxSlope}=slopes(domainRadius,k);
      if(!tuple(k,2,-2,2)||minSlope<.15||maxSlope>5) {
        replies.push({id,state:'refused',why:'noninvertible-or-unsupported-gain',minSlope,maxSlope});continue;
      }
      const {rows:ignored,...metrics}=errors(train,k);
      const pass=metrics.maxPx<=maxFitPx;
      replies.push({id,state:pass?'within-fit':'fit-residual',fit:metrics});
      if(pass) {chosen={id,k,invertibility:{minSlope,maxSlope}};break;}
    }
    if(!chosen) return block([{why:'no-admissible-model-fits-training-marks'}],{coverage});
    const {k,id,invertibility}=chosen,checks=errors(check,k);
    if(checks.maxPx>maxCheckPx)
      return block([{why:'withheld-pixel-mismatch',mark:checks.worst}],
        {selectedBeforeChecks:id,checks,coverage});
    const supportRadius=Math.min(...coverage.flatMap(v=>[v.fitRadius,v.checkRadius]));
    const model={id,k1:k[0],k2:k[1],domainRadius,supportRadius,aspect,fov,invertibility};
    const result={...flags,state:'fitted',model,coverage,candidates:replies,checks};
    saved.set(result,{k:[...k],domainRadius,supportRadius,aspect,fov,maxDistorted:domainRadius*gain(domainRadius**2,k)});
    return result;
  }

  function basis(original,v) {
    const p=saved.get(original);
    need(p,'requires the original fitted lensWarp.fit result from this invocation');
    const camera=view(v,'new view');
    need(closeAspect(camera.aspect,p.aspect)&&Math.abs(camera.fov-p.fov)<=1e-8,
      'view aspect or vertical fov differs from calibration');
    need(camera.outer<=p.domainRadius+edgeTol,'view has a larger optical radius than the calibrated domain');
    return {p,camera};
  }
  const support=(r,p)=>r<=p.supportRadius+edgeTol?'within-witness-radius':'beyond-witness-radius';
  function project(original,v,points) {
    const {p,camera}=basis(original,v);
    need(range(points,1,32),'project needs 1..32 world points');
    const rows=copy(points).map(w=>{
      const g=projectIdeal(camera,world(w,'project world'));
      if(!g||g.radius>p.domainRadius+edgeTol) return {state:'outside-model',reason:g?'radius':'depth'};
      const pixel=cameraPixel(camera,scale(g.n,gain(g.radius*g.radius,p.k)));
      return {state:'modeled',ideal:g.pixel,pixel,inFrame:inFrame(camera,pixel),radius:g.radius,radialCoverage:support(g.radius,p)};
    });
    return {...flags,state:'modeled',rows};
  }
  function rectify(original,v,pixels) {
    const {p,camera}=basis(original,v);
    need(range(pixels,1,32),'rectify needs 1..32 pixels');
    const rows=copy(pixels).map(v=>{
      const pixel=readPixels(v,camera,'rectify pixel'),off=sub(pixel,camera.center),dist=norm(off)/camera.radiusPx;
      const radius=idealRadius(dist,p);
      if(radius===null) return {state:'outside-model',pixel,reason:'distorted-radius'};
      const ideal=dist===0?[...camera.center]:add(camera.center,scale(off,radius/dist));
      return {state:'modeled',pixel,ideal,inFrame:inFrame(camera,ideal),radius,radialCoverage:support(radius,p)};
    });
    return {...flags,state:'modeled',rows};
  }
  function pixelSampler(original,v,mode) {
    const {p,camera}=basis(original,v);
    need(mode==='undistort'||mode==='redistort','choose undistort or redistort');
    const [w,h]=camera.size,[cx,cy]=camera.center,rpx=camera.radiusPx;
    // In image-edge coordinates a real sensor sample has its center in .5 .. width-.5.
    function at(x,y) {
      const dx=x-cx,dy=y-cy,dist=Math.hypot(dx,dy)/rpx;
      const r=mode==='undistort'?dist:idealRadius(dist,p);
      if(r===null||r>p.domainRadius+edgeTol)return {u:-1,v:-1,b:0,sx:null,sy:null,reason:'outside-model'};
      const multiplier=mode==='undistort'?gain(r*r,p.k):dist===0?1:r/dist;
      const sx=cx+dx*multiplier,sy=cy+dy*multiplier;
      const within=sx>=.5-edgeTol&&sx<=w-.5+edgeTol&&sy>=.5-edgeTol&&sy<=h-.5+edgeTol;
      return {u:sx/w,v:1-sy/h,b:within?(r<=p.supportRadius+edgeTol?1:.5):0,sx,sy,reason:within?null:'outside-sample-centers'};
    }
    return {size:[w,h],at,camera,mode};
  }
  function sampleST(original,v,mode,pixels) {
    const q=pixelSampler(original,v,mode);
    need(range(pixels,1,32),'sampleST needs 1..32 pixels');
    const rows=copy(pixels).map(value=>{
      const output=readPixels(value,q.camera,'sampleST pixel'),r=q.at(...output);
      return {output,sourcePixel:r.sx===null?null:[r.sx,r.sy],uv:r.sx===null?null:[r.u,r.v],
        blue:r.b,coverage:r.b===1?'within-witness-radius':r.b===.5?'beyond-witness-radius':r.reason};
    });
    return {...flags,state:'modeled',mode,rows};
  }
  return {globals:{lensWarp:{fit,project,rectify,sampleST}},pixelSampler};
}
