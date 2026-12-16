// Row timestamps for a bounded, fixed-orientation translating virtual camera.
import {isProxy} from 'node:util/types';
import {axesFromRotation,toLocal,toWorld} from './spatial.mjs';
import {renderRefractionProxy} from '../refraction_proxy.mjs';

const tags=['rolling shutter','scanline calibration','readout time','rolling skew','depth-aware correction','rolling camera','camera timing'];
const demo=`const design=scanFit.model({
  camera:{origin:[0,0,1.4],rotDeg:[0,0,0],velocityMps:[12,0,0],imageSize:[800,600],fov:64},
  rangeS:[-.2,.8],signedReadoutUs:42000,offsetUs:6500
});`;
export const api=[
  {name:'scanFit.model',sig:'scanFit.model({camera,rangeS,signedReadoutUs,offsetUs=0})',
    returns:'{state:"authored",readoutUs,offsetUs,direction,visualConfirmed:null}',
    required:['state','readoutUs','direction','visualConfirmed'],tags,example:demo+'return design',
    summary:'Offline. Declare a centered linear scan timing for a fixed-orientation virtual camera moving at constant known velocity. No camera, device or actual capture. See docs/scan-fit.md.'},
  {name:'scanFit.calibrate',sig:'scanFit.calibrate({camera,rangeS,training,holdout,maxReadoutMs?,maxOffsetMs?,tolerancePx?})',
    returns:'{state:"calibrated"|"blocked",reason?,readoutUs?,offsetUs?,fit?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:'return scanFit.calibrate({camera,rangeS:[-.2,.8],training,holdout})',
    summary:'Offline. Estimate clock offset and signed readout from known static 3D correspondences and known camera motion, measuring independent holdouts in pixel units.'},
  {name:'scanFit.predict',sig:'scanFit.predict(original,{frameS,world})',
    returns:'{state:"modeled"|"blocked",rollingPx?,globalPx?,rowTimeUs?,shiftPx?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return scanFit.predict(design,{frameS:.15,world:[2,6,2.4]})',
    summary:'Offline. Project a static 3D point at its self-consistent scanline time. Keeps global-center reference separate and refuses ambiguous scanline roots.'},
  {name:'scanFit.correct',sig:'scanFit.correct(original,{frameS,pixel,depthM})',
    returns:'{state:"mapped"|"off-frame"|"blocked",globalPx?,world?,rowTimeUs?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return scanFit.correct(design,{frameS:.15,pixel:[450,380],depthM:6})',
    summary:'Offline. Map one rolling pixel at declared optical-axis depth to the center-time virtual image using its original scanline. Corrects a static 3D point, not footage or an unknown depth.'},
  {name:'scanFit.preview',sig:'scanFit.preview(original,{frameS,boxes,raster?,focus?,attach?})',
    returns:'{state:"proxy_rendered"|"blocked",order?,review?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,example:demo+'return scanFit.preview(design,{frameS:.15,boxes})',
    summary:'Offline. Render a center-time control beside a depth-ordered rolling-scan proxy of the same static opaque boxes. No long exposure, blur, device or game evidence.'}
];
const flags={source:'authored-translating-readout',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal fixed-orientation pinhole and constant known translation, instantaneous row-center samples with static authored geometry. No sensor exposure integration, unknown depth, actual capture, lens or game evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,edge=1e-10,NEAR=.05,us=x=>Math.round(x*1e6)||0,mm=x=>x*.001;
const add=(a,b)=>a.map((n,i)=>n+b[i]),sub=(a,b)=>a.map((n,i)=>n-b[i]);
const mul=(a,n)=>a.map(x=>x*n),mag=x=>Math.hypot(...x),unit=x=>mul(x,1/mag(x));
const row=(m,p)=>p[1]/m.h-.5;
const centerTime=(m,t)=>t+m.offset;
const time=(m,t,y)=>centerTime(m,t)+m.readout*y;
const timeAllowed=(m,t)=>num(t,m.range[0]-edge,m.range[1]+edge);
const eye=(m,t)=>add(m.base.pos,mul(m.vel,t));
const loc=(m,t,p)=>sub(p,mul(m.velLocal,t));
const raw=(m,[x,d,z])=>d>=NEAR?[m.w/2+m.f*x/d,m.h/2-m.f*z/d]:null;
const inImage=(m,p)=>p!==null&&num(p[0],-edge,m.w+edge)&&num(p[1],-edge,m.h+edge);
const signed=(r)=>Math.abs(r)<.00025?'global-like':r>0?'top-to-bottom':'bottom-to-top';
function roots(a,b,c){
  const n=Math.max(Math.abs(a),Math.abs(b),Math.abs(c));
  if(n<1e-13)return null;
  const [A,B,C]=[a/n,b/n,c/n];
  if(Math.abs(A)<1e-15)return Math.abs(B)<1e-15?[]:[-C/B];
  const d=B*B-4*A*C;
  if(d<-(B*B+Math.abs(4*A*C))*1e-15)return [];
  const q=-(B+Math.sign(B||1)*Math.sqrt(Math.max(0,d)))/2;
  return q===0?[-B/(2*A)]:[q/A,C/q];
}
function predict(m,frameS,local){
  const mid=centerTime(m,frameS);
  // Claim the full image only when the declared trajectory brackets every row.
  if(!timeAllowed(m,mid-Math.abs(m.readout)*.5)||!timeAllowed(m,mid+Math.abs(m.readout)*.5))
    return {state:'blocked',reason:'unbracketed-frame'};
  const a=loc(m,mid,local),v=m.velLocal,s=m.readout,k=m.f/m.h;
  const root=roots(-v[1]*s,a[1]-k*v[2]*s,k*a[2]);
  if(!root)return {state:'blocked',reason:'ambiguous-scanline'};
  const solutions=[];
  for(const z of root){
    if(!num(z,-.5-edge,.5+edge)||solutions.some(x=>Math.abs(x.z-z)<1e-8))continue;
    const t=time(m,frameS,z),d=loc(m,t,local),px=raw(m,d);
    if(inImage(m,px)&&Math.abs(row(m,px)-z)<1e-8)solutions.push({z,px,t,d});
  }
  if(solutions.length!==1)return {state:'blocked',reason:solutions.length?'ambiguous-scanline':'outside-frame-or-behind'};
  const x=solutions[0],midPx=raw(m,a);
  return {state:'modeled',rollingPx:x.px,globalPx:midPx,depthM:x.d[1],rowTimeUs:us(x.t),
    shiftPx:midPx?sub(x.px,midPx):null};
}
function fit(m,rows){
  let den=0,B=0,C=0,E=0,F=0;
  let minRow=Infinity,maxRow=-Infinity;
  for(const a of rows){
    const R=row(m,a.pixel),k=[(a.pixel[0]-m.w/2)/m.f,(m.h/2-a.pixel[1])/m.f],D=loc(m,a.frameS,a.local);
    if(D[1]<NEAR)return {reason:'mark-behind-reference-camera'};
    for(let i=0;i<2;i++){
      const n=i*2,scale=m.f/D[1],v=(m.velLocal[n]-k[i]*m.velLocal[1])*scale,
        b=(D[n]-k[i]*D[1])*scale;
      den+=v*v;B+=R*v*v;C+=R*R*v*v;E+=v*b;F+=R*v*b;
    }
    minRow=Math.min(minRow,R+.5);maxRow=Math.max(maxRow,R+.5);
  }
  const observable=den>0?Math.sqrt(Math.max(0,C/den-(B/den)**2)):0;
  if(Math.sqrt(den/rows.length)<35||observable<.105||maxRow-minRow<.48)
    return {reason:'insufficient-time-observability',rowSpan:[minRow,maxRow],weightedRowSpread:observable};
  const readout=(F-B*E/den)/(C-B*B/den),offset=(E-B*readout)/den;
  return {offset,readout,weightedRowSpread:observable,rowSpan:[minRow,maxRow]};
}
function metrics(m,rows){
  const values=rows.map((x,i)=>{
    const t=time(m,x.frameS,row(m,x.pixel)),p=raw(m,loc(m,t,x.local)),self=predict(m,x.frameS,x.local);
    if(!timeAllowed(m,t)||!p||self.state!=='modeled')return {i,pixelError:null,reason:self.reason??'bad-fit-row'};
    return {i,pixelError:mag(sub(self.rollingPx,x.pixel)),conditionalErrorPx:mag(sub(p,x.pixel))};
  });
  const errors=values.filter(x=>x.pixelError!==null);
  return {count:rows.length,invalid:values.filter(x=>x.pixelError===null),
    worst:errors.reduce((a,b)=>!a||a.pixelError<b.pixelError?b:a,null),
    rmsPx:errors.length?Math.sqrt(errors.reduce((a,x)=>a+x.pixelError*x.pixelError,0)/errors.length):null};
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('scanFit: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  const xyz=(v,label)=>vector(v,3,-10000,10000,label);
  function camera(input,rangeS){
    const x=fields(input,['origin','rotDeg','velocityMps','imageSize','fov'],'camera'),
      pos=xyz(x.origin,'origin'),rot=vector(x.rotDeg,3,-360,360,'rotation'),
      vel=vector(x.velocityMps,3,-100,100,'velocityMps'),range=vector(rangeS,2,-120,120,'rangeS'),
      [w,h]=vector(x.imageSize,2,64,16000,'imageSize');
    need(Number.isInteger(w)&&Number.isInteger(h)&&num(w/h,.4,4)&&num(x.fov,10,130)&&range[0]<range[1],
      'invalid calibrated raster, fov or time range');
    const axes=axesFromRotation(rot),base={pos,...axes};
    return {base,rot,vel,velLocal:toLocal({pos:[0,0,0],...axes},vel),w,h,range,fov:x.fov,f:h/(2*Math.tan(x.fov*rad/2))};
  }
  function result(m,state,extra={}){
    const r=structuredClone({...flags,state,readoutUs:Math.abs(us(m.readout)),signedReadoutUs:us(m.readout),
      offsetUs:us(m.offset),direction:signed(m.readout),rangeS:m.range,...extra});
    saved.set(r,m);return r;
  }
  function model(input){
    const q=fields(input,['camera','rangeS','signedReadoutUs','offsetUs'],'model');
    const m=camera(q.camera,q.rangeS),{signedReadoutUs,offsetUs=0}=q;
    need(Number.isInteger(signedReadoutUs)&&num(signedReadoutUs,-150000,150000)&&Number.isInteger(offsetUs)&&
      num(offsetUs,-150000,150000),'timings must be integer microseconds within ±150 ms');
    return result({...m,readout:signedReadoutUs/1e6,offset:offsetUs/1e6},'authored');
  }
  function calibrate(input){
    const x=fields(input,['camera','rangeS','training','holdout','maxReadoutMs','maxOffsetMs','tolerancePx'],'calibrate'),
      m=camera(x.camera,x.rangeS),{maxReadoutMs=100,maxOffsetMs=100,tolerancePx=1}=x;
    need(num(maxReadoutMs,1,150)&&num(maxOffsetMs,1,150)&&num(tolerancePx,.02,30),'invalid calibration bounds');
    function observations(v,lo,lab){
      return list(v,lo,48,lab).map(r=>{
        const q=fields(r,['frameS','world','pixel'],lab+' mark'),
          world=xyz(q.world,lab+' world'),pixel=vector(q.pixel,2,0,16000,lab+' pixel');
        need(inImage(m,pixel)&&timeAllowed(m,q.frameS),lab+' mark outside sensor or authored clock range');
        return {world,local:toLocal(m.base,world),pixel,frameS:q.frameS};
      });
    }
    const a=observations(x.training,6,'training'),b=observations(x.holdout,4,'holdout');
    need(b.every(x=>a.every(y=>Math.abs(x.frameS-y.frameS)>.001||mag(sub(x.world,y.world))>.025)),
      'holdout must use new positions or frame times');
    const h=b.map(x=>row(m,x.pixel)+.5),heldSpan=[Math.min(...h),Math.max(...h)];
    if(heldSpan[0]>.30||heldSpan[1]<.70)return {...flags,state:'blocked',reason:'holdout-row-coverage',heldSpan};
    const q=fit(m,a);
    if(q.reason)return {...flags,state:'blocked',...q};
    if(Math.abs(q.offset)>mm(maxOffsetMs)||Math.abs(q.readout)>mm(maxReadoutMs))
      return {...flags,state:'blocked',reason:'calibration-outside-time-bounds',offsetUs:us(q.offset),signedReadoutUs:us(q.readout)};
    const f={...m,offset:q.offset,readout:q.readout},train=metrics(f,a),holdout=metrics(f,b),
      fitReport={training:train,holdout,trainingRowSpan:q.rowSpan,holdoutRowSpan:heldSpan,weightedRowSpread:q.weightedRowSpread};
    const reason=train.invalid.length||holdout.invalid.length?'scanline-model-lost-support':
      train.worst.pixelError>tolerancePx?'training-residual':holdout.worst.pixelError>tolerancePx?'holdout-residual':null;
    return reason?{...flags,state:'blocked',reason,fit:fitReport}:result(f,'calibrated',{fit:fitReport});
  }
  function original(p){
    const m=saved.get(p);need(m,'expected original rolling-readout model or accepted calibration');return m;
  }
  function point(p,options){
    const m=original(p),q=fields(options,['frameS','world'],'predict');
    need(num(q.frameS,-120,120),'invalid frameS');
    return {...flags,...predict(m,q.frameS,toLocal(m.base,xyz(q.world,'world point')))};
  }
  function correct(p,options){
    const m=original(p),q=fields(options,['frameS','pixel','depthM'],'correct'),px=vector(q.pixel,2,0,16000,'source pixel');
    need(num(q.frameS,-120,120)&&num(q.depthM,NEAR,500)&&inImage(m,px),'invalid frame, depth or source pixel');
    const t=time(m,q.frameS,row(m,px)),mid=centerTime(m,q.frameS);
    if(!timeAllowed(m,t)||!timeAllowed(m,mid))return {...flags,state:'blocked',reason:'unbracketed-row-or-center'};
    const a=[(px[0]-m.w/2)*q.depthM/m.f,q.depthM,(m.h/2-px[1])*q.depthM/m.f],
      world=toWorld({...m.base,pos:eye(m,t)},a),globalPx=raw(m,add(a,mul(m.velLocal,t-mid)));
    return {...flags,state:inImage(m,globalPx)?'mapped':'off-frame',world,globalPx,rowTimeUs:us(t),referenceTimeUs:us(mid),
      shiftPx:globalPx?sub(px,globalPx):null};
  }
  function preview(p,options){
    const m=original(p),x=fields(options,['frameS','boxes','raster','focus','attach'],'preview'),
      [width,height]=vector(x.raster??[192,144],2,48,320,'proxy viewport'),{frameS,attach=true}=x,mid=centerTime(m,frameS);
    need(num(frameS,-120,120)&&num(width,64,320)&&num(height,48,180)&&Number.isInteger(width)&&Number.isInteger(height)&&
      width*m.h===height*m.w&&typeof attach==='boolean','proxy viewport must match camera aspect');
    if(!timeAllowed(m,mid-Math.abs(m.readout)*.5)||!timeAllowed(m,mid+Math.abs(m.readout)*.5))
      return {...flags,state:'blocked',reason:'unbracketed-frame'};
    const raw=fields(x.boxes,null,'boxes'),ids=Object.keys(raw).sort(),focus=list(x.focus??ids.slice(0,4),0,4,'focus');
    need(num(ids.length,1,12)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length&&
      focus.every(k=>nm(k)&&Object.hasOwn(raw,k))&&new Set(focus).size===focus.length,'invalid proxy boxes or focus IDs');
    const boxes=ids.map((k,i)=>{
      const q=fields(raw[k],['pos','rotDeg','min','max','colour'],k+' proxy'),
        f={pos:xyz(q.pos,k+' pos'),...axesFromRotation(vector(q.rotDeg??[0,0,0],3,-360,360,k+' rotDeg'))},
        a=vector(q.min,3,-100,100,k+' min'),b=vector(q.max,3,-100,100,k+' max');
      need(a.every((l,j)=>b[j]-l>=.001)&&(q.colour===undefined||typeof q.colour==='string'&&/^#[a-f0-9]{6}$/i.test(q.colour)),k+' invalid proxy');
      return {id:k,i,frame:f,min:a,max:b,medium:'near',colour:q.colour};
    });
    const rr=renderRefractionProxy({camera:{w:m.w,h:m.h,pos:m.base.pos},boxes,width,height,compareMatched:true,focus,makeImage:attach,
      labels:['global center-time control','rolling scan'],imageLabel:'AUTEUR OFFLINE ROLLING SCAN PROXY ONLY; NOT GAME CAPTURE.',
      ray:(pixel,global)=>{
        const local=unit([(pixel[0]-m.w/2)/m.f,1,(m.h/2-pixel[1])/m.f]),
          d=toWorld({...m.base,pos:[0,0,0]},local),t=global?mid:time(m,frameS,row(m,pixel));
        return {eye:eye(m,t),ray:d,preM:Infinity};
      }});
    let image=null,issue=null;
    if(attach){
      need(Array.isArray(s?.images),'image attachment unavailable');
      const data=rr.png.toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else{
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE ROLLING SCAN PROXY ONLY, not game capture.'});
        image=s.images.length;
      }
    }
    const frames=rr.frames.map(f=>({counts:{owned:f.sampleClasses.near,tie:f.sampleClasses.tie,empty:f.sampleClasses.unoccupied},
      stats:f.stats.map(a=>[a[0],a[1],a[3],a[4]]),focusProjected:f.focusProjected,focusVisible:f.focusVisible}));
    return {...flags,state:'proxy_rendered',order:rr.order,review:{image,issue,frames,focus,palette:rr.palette,sheet:rr.sheet,
      viewport:{width,height},stats:['projected','visible','occluded','tied']},
      rowTimeUs:[us(time(m,frameS,.5/height-.5)),us(mid),us(time(m,frameS,.5-.5/height))]};
  }
  return {globals:{scanFit:{model,calibrate,predict:point,correct,preview}}};
}
