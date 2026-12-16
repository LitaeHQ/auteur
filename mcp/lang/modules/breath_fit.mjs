// Model focus-dependent image scale and optical-center drift from declared matched marks.
import {isProxy} from 'node:util/types';

const tags=['focus breathing','lens calibration','focus rack','principal point','optical scale','camera compensation','overscan','stable framing'];
const demo=`const marks={
  a:[.2,.23],b:[.76,.21],c:[.22,.71],d:[.72,.69],
  e:[.46,.33],f:[.54,.74]
};
const observed=(scale,center)=>Object.fromEntries(Object.entries(marks).map(([k,p])=>
  [k,p.map((x,i)=>center[i]+scale*(x-.5))]));
const m=breathFit.calibrate({raster:[1920,1080],marks,holdout:["e","f"],knots:[
  {focusM:8,observed:observed(.94,[.48,.52])},
  {focusM:2,observed:observed(1.14,[.55,.47])}
],checks:[{focusM:3.2,observed:observed(1.04,[.515,.495])}],tolerancePx:1});
const p=breathFit.plan(m,{keys:[{atS:0,focusM:8},{atS:2,focusM:2}],
  camera:{pos:[0,-6,1.1],rotDeg:[0,0,0],fov:48}});
`;
const box='{parcel:{pos:[0,0,1.1],min:[-.85,-.08,-.7],max:[.85,.08,.7]}}';
export const api=[
  {name:'breathFit.calibrate',sig:'breathFit.calibrate({raster,marks,holdout,knots,checks,tolerancePx?})',
    returns:'{state:"calibrated"|"blocked",source,knots,checks,segments,maxErrorPx,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo.split('const p=')[0]+'return m',
    summary:'Offline. Fit one scale and principal point at each declared static-chart focus distance, using training marks only. Reject incompatible marks and independently check interpolation at unseen focus distances. See docs/breath-fit.md.'},
  {name:'breathFit.plan',sig:'breathFit.plan(originalCalibration,{keys,camera?,outputAspect?,anchor?,guardPx?,minGateArea?})',
    returns:'{state:"planned"|"blocked",source,gate?,segments?,gateArea?,visualConfirmed:null}',
    required:['state','source','visualConfirmed'],tags,example:demo+'return p',
    summary:'Offline. Find the largest common non-invented output gate supporting a continuous focus rack, including fractional-pixel guard and per-segment validation. Does not correct real footage or drive the lens.'},
  {name:'breathFit.frame',sig:'breathFit.frame(originalPlan,atS)',
    returns:'{state:"modeled",focusM,rawSourceRect,rawView?,stableView?,visualConfirmed:null}',
    required:['state','rawSourceRect','visualConfirmed'],tags,example:demo+'return breathFit.frame(p,1)',
    summary:'Offline. Scrub a modeled rack, getting the normalized raw source rectangle for fixed compensated framing and optional playblast-ready virtual views.'},
  {name:'breathFit.map',sig:'breathFit.map(originalPlan,atS,points,{direction="output-to-raw"}={})',
    returns:'{state:"modeled",direction,points:[{uv,inside}],visualConfirmed:null}',
    required:['state','points','visualConfirmed'],tags,example:demo+'return breathFit.map(p,1,[[0,0],[.5,.5],[1,1]])',
    summary:'Offline. Convert normalized output grid points into raw source coordinates (or invert), explicitly flagging mapped points outside the target grid.'},
  {name:'breathFit.preview',sig:'breathFit.preview(originalPlan,{boxes,width=256,height=144,focus=[],attach=true})',
    returns:'{state:"proxy_rendered",review,order,visualConfirmed:null}',required:['state','review','order','visualConfirmed'],tags,
    example:demo+'return breathFit.preview(p,{boxes:'+box+',focus:["parcel"]})',
    summary:'Offline. Compare raw and compensated endpoint views in one labelled solid-box PNG. Only for matching reference/output aspect; not actual media or game evidence.'}
];
const flags={source:'authored-focus-breathing',executed:false,visualConfirmed:null,runtimeLens:null,
  limits:'Ideal isotropic scale and principal-point drift interpolated in reciprocal focus distance; declared stationary mark correspondences only. No temporal/depth warp, distortion, real-pixel validation, lens control or game calls.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,epsilon=1e-10,clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const lrp=(x,y,t)=>x+(y-x)*t;
const inside=q=>q.every(u=>num(u,-epsilon,1+epsilon));
const predict=(model,xy)=>xy.map((x,i)=>model.center[i]+model.scale*(x-.5));
const inverse=(model,xy)=>xy.map((x,i)=>.5+(x-model.center[i])/model.scale);
const span=q=>[q[2]-q[0],q[3]-q[1]];
const pointAt=(direction,f,xy)=>direction==='output-to-raw'?predict(f,xy):inverse(f,xy);
function interpolate(a,b,d){
  const u=(d-a.d)/(b.d-a.d);
  return {d,scale:lrp(a.scale,b.scale,u),center:a.center.map((x,i)=>lrp(x,b.center[i],u))};
}
function atFocus(knots,d) {
  if(d<=knots[0].d)return knots[0];
  const i=knots.findIndex(q=>q.d>=d);
  if(i<0)return knots.at(-1);
  return interpolate(knots[i-1],knots[i],d);
}
function fit(ids,points,observed){
  const n=ids.length,mean=(map,i)=>ids.reduce((sum,k)=>sum+map[k][i],0)/n;
  const a=[mean(points,0),mean(points,1)],b=[mean(observed,0),mean(observed,1)];
  let ex=0,ey=0,xy=0,goal=0;
  for(const id of ids){
    const x=points[id][0]-a[0],y=points[id][1]-a[1];
    ex+=x*x;ey+=y*y;xy+=x*y;
    goal+=x*(observed[id][0]-b[0])+y*(observed[id][1]-b[1]);
  }
  const spread=(ex+ey-Math.hypot(ex-ey,2*xy))/(2*n);
  if(spread<.0016)return null;
  const scale=goal/(ex+ey);
  return {scale,center:b.map((x,i)=>x-scale*(a[i]-.5))};
}
function error(model,points,obs,ids,raster){
  return ids.reduce((max,k)=>{
    const q=predict(model,points[k]),distancePx=Math.hypot(...q.map((x,i)=>(x-obs[k][i])*raster[i]));
    return distancePx>max.px?{mark:k,px:distancePx}:max;
  },{mark:ids[0],px:0});
}
function screenRect(q,f,method){
  return [...pointAt(method,f,q.slice(0,2)),...pointAt(method,f,q.slice(2))];
}
function keyAt(keys,atS){
  const i=keys.findIndex(q=>q.atS>=atS);
  if(i<=0)return keys[i===0?0:keys.length-1].d;
  const a=keys[i-1],b=keys[i];
  return lrp(a.d,b.d,(atS-a.atS)/(b.atS-a.atS));
}
const representable=v=>v.opticalCenter.every(x=>num(x,0,1))&&num(v.fov,10,130);
function makeView(camera,lens,region){
  const extent=span(region),slope=Math.tan(camera.fov*rad/2);
  return {...camera,fov:2*Math.atan(slope*extent[1]/lens.scale)/rad,
    opticalCenter:lens.center.map((x,i)=>(x-region[i])/extent[i])};
}
const full=[0,0,1,1],ref={scale:1,center:[.5,.5]};

export function install({GtaError,globals}) {
  const calibrations=new WeakMap(),plans=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('breathFit: '+why);};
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
  function calibrate(input){
    const q=fields(input,['raster','marks','holdout','knots','checks','tolerancePx'],'calibrate');
    const raster=vector(q.raster,2,64,10000,'raster');
    need(raster.every(Number.isInteger)&&num(raster[0]/raster[1],.4,4),'raster needs integers and aspect .4..4');
    const marks=fields(q.marks,null,'reference marks'),names=Object.keys(marks).sort();
    need(num(names.length,5,24)&&names.every(nm)&&new Set(names.map(k=>k.toLowerCase())).size===names.length,'5..24 distinct simple mark IDs required');
    const points=Object.fromEntries(names.map(k=>[k,vector(marks[k],2,0,1,k+' reference mark')]));
    const withheld=list(q.holdout,2,names.length-3,'holdout');
    need(new Set(withheld).size===withheld.length&&withheld.every(k=>nm(k)&&Object.hasOwn(points,k)),'holdout must select distinct authored marks');
    const train=names.filter(k=>!withheld.includes(k)),tolerancePx=q.tolerancePx??2;
    need(num(tolerancePx,.02,30),'tolerancePx must be .02..30');
    function read(x,label){
      const o=fields(x,['focusM','observed'],label),hit=fields(o.observed,names,label+' observations');
      need(num(o.focusM,.15,1000),label+' focusM outside .15..1000 m');
      return {d:1/o.focusM,focusM:o.focusM,observed:Object.fromEntries(names.map(k=>
        [k,vector(hit[k],2,0,1,label+' observed '+k)]))};
    }
    const rows=list(q.knots,2,10,'knots').map((x,i)=>read(x,'knot '+i)).sort((a,b)=>a.d-b.d);
    const checks=list(q.checks,1,24,'checks').map((x,i)=>read(x,'check '+i)).sort((a,b)=>a.d-b.d);
    need(rows.every((r,i)=>i===0||r.d-rows[i-1].d>1e-6),'knots need distinct reciprocal focus distances');
    need(checks.every((r,i)=>i===0||r.d-checks[i-1].d>1e-6),'checks need distinct reciprocal focus distances');
    const model=[],knots=[],reported=[],segments=rows.slice(1).map((q,i)=>({
      betweenFocusM:[rows[i].focusM,q.focusM],checkedAtM:[],maxErrorPx:null
    }));
    for(const row of rows){
      const f=fit(train,points,row.observed);
      if(!f)return {...flags,state:'blocked',reason:'degenerate-training-chart',knots,checks:reported,segments,maxErrorPx:null};
      if(!num(f.scale,.4,2.5)||!f.center.every(x=>num(x,0,1)))return {...flags,state:'blocked',reason:'invalid-optical-model',
        focusM:row.focusM,knots,checks:reported,segments,maxErrorPx:null};
      model.push({...f,d:row.d});
      knots.push({focusM:row.focusM,...f,train:error(f,points,row.observed,train,raster),
        withheld:error(f,points,row.observed,withheld,raster)});
    }
    for(const row of checks){
      const b=rows.findIndex(r=>r.d>row.d+1e-6);
      need(b>=1&&row.d>rows[b-1].d+1e-6,'each check must lie strictly inside two adjacent knots');
      const f=interpolate(model[b-1],model[b],row.d),w=error(f,points,row.observed,names,raster),seg=segments[b-1];
      seg.checkedAtM.push(row.focusM);seg.maxErrorPx=Math.max(seg.maxErrorPx??0,w.px);
      reported.push({focusM:row.focusM,between:seg.betweenFocusM,worst:w});
    }
    const maxErrorPx=Math.max(...knots.flatMap(x=>[x.train.px,x.withheld.px]),...reported.map(x=>x.worst.px));
    const reason=maxErrorPx<=tolerancePx+epsilon?null:knots.some(x=>x.train.px>tolerancePx+epsilon)?'fit-residual':
      knots.some(x=>x.withheld.px>tolerancePx+epsilon)?'withheld-mark-residual':'interpolation-residual';
    const out=structuredClone({...flags,state:reason?'blocked':'calibrated',reason,knots,checks:reported,
      segments:segments.map(g=>({...g,state:g.checkedAtM.length?'checked-at-probes':'not-checked'})),maxErrorPx});
    if(!reason)calibrations.set(out,{raster,model,segments,maxErrorPx});
    return out;
  }
  function plan(original,input){
    const m=calibrations.get(original);need(m,'expected original calibrated model');
    const q=fields(input,['keys','camera','outputAspect','anchor','guardPx','minGateArea'],'plan');
    const keys=list(q.keys,2,32,'keys').map((v,i)=>{
      const x=fields(v,['atS','focusM'],'key '+i);
      need(num(x.atS,0,600)&&num(x.focusM,.15,1000),'invalid rack time or focus');
      return {atS:x.atS,d:1/x.focusM};
    });
    need(keys.every((x,i)=>i===0||x.atS-keys[i-1].atS>=.001),'rack keys must progress by at least 1 ms');
    const [w,h]=m.raster, referenceAspect=w/h, outputAspect=q.outputAspect??referenceAspect,
      anchor=vector(q.anchor??[.5,.5],2,0,1,'anchor'),guardPx=q.guardPx??1.5,minGateArea=q.minGateArea??.15;
    need(num(outputAspect,.4,4)&&num(guardPx,0,60)&&num(minGateArea,.01,1),'invalid output aspect, guardPx or minGateArea');
    const camera=q.camera===undefined?null:fields(q.camera,['pos','rotDeg','fov'],'camera');
    if(camera){
      camera.pos=vector(camera.pos,3,-10000,10000,'camera position');camera.rotDeg=vector(camera.rotDeg,3,-360,360,'camera rotation');
      need(num(camera.fov,10,130),'reference camera vertical fov must be 10..130°');
    }
    const lo=Math.min(...keys.map(k=>k.d)),hi=Math.max(...keys.map(k=>k.d)),minD=m.model[0].d,maxD=m.model.at(-1).d,
      focusRangeM=[1/hi,1/lo];
    if(lo<minD-epsilon||hi>maxD+epsilon)return {...flags,state:'blocked',reason:'focus-range',focusRangeM};
    const needed=m.segments.map((seg,i)=>({seg,a:m.model[i].d,b:m.model[i+1].d})).filter(x=>
      Math.min(hi,x.b)-Math.max(lo,x.a)>epsilon||lo===hi&&lo>x.a+epsilon&&lo<x.b-epsilon);
    const missing=needed.filter(x=>!x.seg.checkedAtM.length).map(x=>x.seg.betweenFocusM);
    if(missing.length)return {...flags,state:'blocked',reason:'unwitnessed-sweep',missing,focusRangeM};
    const intervals=[lo,hi,...m.model.map(q=>q.d).filter(d=>d>lo&&d<hi)],rawGuardPx=guardPx+m.maxErrorPx,guard=[rawGuardPx/w,rawGuardPx/h],
      support=[guard[0],guard[1],1-guard[0],1-guard[1]];
    if(support[0]>=support[2]||support[1]>=support[3])
      return {...flags,state:'blocked',reason:'guard-exhausted',rawGuardPx,focusRangeM};
    // At every interpolation segment an inverse edge is a ratio of two affine
    // functions with positive denominator. Its extrema are at the endpoints.
    const all=intervals.map(d=>screenRect(support,atFocus(m.model,d),'raw-to-output'));
    const common=full.map((n,i)=>i<2?Math.max(n,...all.map(a=>a[i])):Math.min(n,...all.map(a=>a[i])));
    const [cw,ch]=span(common),ratio=outputAspect/referenceAspect;
    if(cw<=0||ch<=0)return {...flags,state:'blocked',reason:'no-common-sensor-gate',common,focusRangeM};
    const size=[Math.min(cw,ch*ratio),Math.min(ch,cw/ratio)],
      center=anchor.map((a,i)=>clamp(a,common[i]+size[i]/2,common[i+2]-size[i]/2)),
      gate=[center[0]-size[0]/2,center[1]-size[1]/2,center[0]+size[0]/2,center[1]+size[1]/2],gateArea=size[0]*size[1];
    if(gateArea<minGateArea-epsilon)return {...flags,state:'blocked',reason:'insufficient-gate-area',gate,gateArea,focusRangeM};
    const out=structuredClone({...flags,state:'planned',focusRangeM,gate,gateArea,common,rawGuardPx,outputAspect,referenceAspect,
      segments:needed.map(k=>k.seg),maxObservedResidualPx:m.maxErrorPx});
    plans.set(out,{m,keys,camera,gate,outputAspect,referenceAspect});
    return out;
  }
  function original(p,t){
    const q=plans.get(p);need(q,'expected original planned rack');
    need(num(t,q.keys[0].atS,q.keys.at(-1).atS),'atS outside authored keys');
    return [q,atFocus(q.m.model,keyAt(q.keys,t))];
  }
  function frame(p,t){
    const [q,f]=original(p,t);
    const rawView=q.camera?makeView(q.camera,f,full):null,stableView=q.camera?makeView(q.camera,ref,q.gate):null;
    return structuredClone({...flags,state:'modeled',atS:t,focusM:1/f.d,scale:f.scale,rawCenter:f.center,
      rawSourceRect:screenRect(q.gate,f,'output-to-raw'),outputAspect:q.outputAspect,
      ...(q.camera?{rawView,stableView,playblastRepresentable:representable(rawView)&&representable(stableView)}:{})});
  }
  function map(p,t,points,options={}){
    const [q,f]=original(p,t),o=fields(options,['direction'],'map options'),direction=o.direction??'output-to-raw';
    need(direction==='output-to-raw'||direction==='raw-to-output','unknown map direction');
    const extent=span(q.gate);
    const rows=list(points,1,64,'map points').map(v=>{
      const x=vector(v,2,0,1,'point'),uv=direction==='output-to-raw'
        ?predict(f,x.map((a,i)=>q.gate[i]+a*extent[i]))
        :inverse(f,x).map((a,i)=>(a-q.gate[i])/extent[i]);
      return {uv,inside:inside(uv)};
    });
    return {...flags,state:'modeled',direction,points:rows};
  }
  function preview(p,options){
    const q=plans.get(p);need(q?.camera,'preview needs an original rack plan with a reference camera');
    const o=fields(options,['boxes','width','height','focus','attach'],'preview'),
      {boxes,width=256,height=144,focus=[],attach=true}=o;
    need(Number.isInteger(width)&&num(width,96,320)&&Number.isInteger(height)&&num(height,64,180),'invalid proxy viewport');
    need(Math.abs(width/height-q.referenceAspect)<epsilon&&Math.abs(q.outputAspect-q.referenceAspect)<epsilon,
      'comparison requires equal reference, output and viewport aspect; render frame views separately otherwise');
    const supplied=fields(boxes,null,'boxes'),ids=Object.keys(supplied);
    need(num(ids.length,1,12)&&ids.every(nm)&&typeof attach==='boolean','preview needs 1..12 named boxes and boolean attach');
    const normalized=Object.fromEntries(ids.map(k=>{
      const x=fields(supplied[k],['pos','min','max','rotDeg','colour'],k+' proxy box');
      const b={pos:vector(x.pos,3,-10000,10000,k+' pos'),min:vector(x.min,3,-100,100,k+' min'),
        max:vector(x.max,3,-100,100,k+' max'),rotDeg:vector(x.rotDeg??[0,0,0],3,-360,360,k+' rotDeg')};
      if(x.colour!==undefined){
        need(typeof x.colour==='string'&&/^#[a-f0-9]{6}$/i.test(x.colour),k+' colour must be #rrggbb'); b.colour=x.colour;
      }
      return [k,b];
    }));
    const seen=list(focus,0,4,'focus');
    need(new Set(seen).size===seen.length&&seen.every(k=>nm(k)&&Object.hasOwn(supplied,k)),'focus needs distinct authored box names');
    const order=['raw opening','stable opening','raw ending','stable ending'];
    const frames=[q.keys[0].atS,q.keys.at(-1).atS].flatMap(atS=>{
      const f=frame(p,atS);
      need(f.playblastRepresentable,
        'proxy renderer cannot represent this optical center or field of view');
      return [{atS,view:f.rawView},{atS,view:f.stableView}];
    });
    const review=globals.playblast.sheet({boxes:normalized,frames,width,height,columns:2,focus:seen,attach});
    return {...flags,state:'proxy_rendered',order,review};
  }
  return {globals:{breathFit:{calibrate,plan,frame,map,preview}}};
}
