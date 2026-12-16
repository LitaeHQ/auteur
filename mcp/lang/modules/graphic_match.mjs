// In-camera graphic-match authoring from supplied geometry, not an image registrar or renderer.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal,toWorld} from './spatial.mjs';

const ex='const box={min:[-.8,-.08,-.55],max:[.8,.08,.55]};const marks={high:[0,-.08,.38],left:[-.6,-.08,-.3],right:[.6,-.08,-.3],seal:[.22,-.08,.1]};const camera={pos:[0,-5,1.4],target:[0,0,1.4],fov:48};const p=graphicMatch.plan({reference:{camera,box,marks,face:"back",pose:{pos:[0,0,1.4]}},replacement:{camera:{pos:[20,-5,1.4],target:[20,0,1.4],fov:48},asset:{model:"new_sign",source:"model",box},face:"back",marks,yaws:[0],scales:[1]},fit:["high","left","right"],withheld:["seal"]});return p;';
export const api=[{name:'graphicMatch.plan',sig:'graphicMatch.plan({reference, replacement, fit, withheld, aspect?, margin?, fitToleranceUV?, withheldToleranceUV?, maxBoxEdgeErrorUV?, minFaceCos?, keepOut?, clearanceM?})',
  returns:'{state:"planned"|"blocked",source:"supplied",spec,pose,fit,withheld,boxAlignment,proxies,diagnostics,visualVerdict:null,executed:false}',
  tags:['graphic match','match cut','director','transition','screen marks','forced perspective','framing','static props','camera','cut'],
  summary:'Offline. Design a graphic match cut between an existing authored prop pose and a second model in another fixed camera. Fit the replacement pivot to named marks on supplied model faces, then check withheld marks without retuning. Optional fixed floor, depth, colour-independent box alignment, and independent setLayout clearance. No camera movement, pixels, material or runtime observation. See docs/graphic-match.md.',example:ex,
}];

const E=1e-8, near=.05, D=Math.PI/180;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const n=(x,l,h)=>Number.isFinite(x)&&l<=x&&x<=h;
const v=(x,k,cap=1e5)=>Array.isArray(x)&&x.length===k&&x.every(y=>n(y,-cap,cap));
const id=x=>typeof x==='string'&&/^[a-zA-Z][\w-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const sub=(a,b)=>a.map((x,k)=>x-b[k]);
const mul=(a,s)=>a.map(x=>x*s);
const norm=a=>Math.hypot(...a);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const areas=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const faces={left:[0,-1],right:[0,1],back:[1,-1],front:[1,1],bottom:[2,-1],top:[2,1]};

function copy(v,need) {
  let left=2800;
  function read(x,k) {
    need(--left>0&&k<=9,'bounded acyclic data required');
    if (typeof x==='number'||typeof x==='string')return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only plain data');
    const ar=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(ar||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(ar)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=32,'expected a dense bounded array');
    const r=ar?[]:Object.create(null);
    for(const [i,key] of keys.entries()) {
      const p=Object.getOwnPropertyDescriptor(x,key);
      need(typeof key==='string'&&key.length<=32&&(!ar||key===String(i))&&p.enumerable&&'value' in p,
        'expected own enumerable data, not getters');r[key]=read(p.value,k+1);
    }
    return r;
  }
  return read(v,0);
}

const project=([x,y,z],c)=>[.5+x/(2*c.tx*y),.5-z/(2*c.ty*y)];
function rect(ps){
  const x=ps.map(p=>p[0]),y=ps.map(p=>p[1]);
  return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
}
function boxScreen(box,scale,frame,c) {
  const q=obbCorners(frame,mul(box.min,scale),mul(box.max,scale)).map(p=>toLocal(c,p));
  if(q.some(p=>p[1]<=near||p[1]>500))return null;
  return rect(q.map(p=>project(p,c)));
}
function cosineOfFace(box,face,scale,frame,camera) {
  const [k,sign]=face,p=box.min.map((x,j)=>scale*(x+box.max[j])/2);
  p[k]=scale*(sign<0?box.min[k]:box.max[k]);
  const vec=sub(toLocal(frame,camera.pos),p);
  return sign*vec[k]/norm(vec);
}

// A supplied screen position gives two linear collinearity equations in the
// unknown replacement pivot, in camera coordinates. Eliminate the horizontal
// and vertical offsets, then solve one scalar depth. Optional floor replaces
// the vertical intercept with an exact function of depth, since roll is zero.
function fitCentre(e,depth,c,fixedZ) {
  const rx=e.map(r=>r.rx),ry=e.map(r=>r.ry), ax=e.map(r=>r.x),az=e.map(r=>r.z);
  const mx=mean(rx), mz=mean(ry), bx=mean(ax),bz=mean(az);
  const cx=rx.map(x=>x-mx),dx=ax.map(x=>x-bx);
  const yz=fixedZ===undefined?ry.map(y=>y-mz):ry.map(y=>y+c.forward[2]/c.up[2]);
  const wy=fixedZ===undefined?az.map(z=>bz-z):az.map(z=>(fixedZ-c.pos[2])/c.up[2]-z);
  const vv=dot(cx,cx)+dot(yz,yz);
  if(!(vv>E)) return null;
  const d=clamp((-dot(cx,dx)+dot(yz,wy))/vv,...depth);
  const z=fixedZ===undefined?bz+mz*d:(fixedZ-c.pos[2]-c.forward[2]*d)/c.up[2];
  return [bx+mx*d,d,z];
}

export function install({GtaError,globals}) {
  function plan(input) {
    const need=(x,why)=>{if(!x)throw new GtaError('graphicMatch.plan: '+why);};
    const fields=(o,ks,where)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
    const box=b=>{fields(b,['min','max'],'box');need(v(b.min,3,100)&&v(b.max,3,100)&&b.min.every((x,k)=>b.max[k]-x>=.005),'invalid unscaled box');return b;};
    const s=copy(input,need);
    fields(s,['reference','replacement','fit','withheld','aspect','margin','fitToleranceUV','withheldToleranceUV','maxBoxEdgeErrorUV','minFaceCos','keepOut','clearanceM'],'plan');
    const {reference,replacement,fit,withheld,aspect=16/9,margin=.04,fitToleranceUV=.012,withheldToleranceUV=.018,
      maxBoxEdgeErrorUV,minFaceCos=.12,keepOut={},clearanceM=.02}=s;
    need(n(aspect,.25,4)&&n(margin,0,.24)&&n(fitToleranceUV,.0001,.15)&&n(withheldToleranceUV,.0001,.15)&&
      (maxBoxEdgeErrorUV===undefined||n(maxBoxEdgeErrorUV,.0001,.5))&&n(minFaceCos,.025,1)&&n(clearanceM,0,5),'invalid matching, clearance or framing limits');
    need(typeof globals.setLayout?.plan==='function','missing setLayout planner');
    fields(reference,['camera','box','pose','face','marks'],'reference');
    fields(replacement,['camera','asset','face','marks','yaws','scales','depthM','floorZ','preferredScale'],'replacement');
    const ra=box(reference.box);fields(reference.pose,['pos','yawDeg','scale'],'reference pose');
    const {pos,yawDeg:rYaw=0,scale:rScale=1}=reference.pose;
    need(v(pos,3)&&n(rYaw,-360,360)&&n(rScale,.01,1.99),'invalid reference model pose');
    const ef={pos,...axesFromRotation([0,0,rYaw])};
    const {asset,yaws=[0,45,90,135,180,-135,-90,-45],scales=[.65,.85,1,1.2,1.45],depthM=[.25,100],floorZ,preferredScale=1}=replacement;
    fields(asset,['model','source','box'],'asset');const rb=box(asset.box);
    need(typeof asset.model==='string'&&/^[\w-]{1,128}$/.test(asset.model)&&(!/^0x/i.test(asset.model)||/^0x[\da-f]{6,16}$/i.test(asset.model)&&BigInt(asset.model)!==0n)&&['model','estimate'].includes(asset.source),'replacement needs explicit model label/hash and geometry source');
    need(Array.isArray(yaws)&&n(yaws.length,1,24)&&yaws.every(x=>n(x,-360,360))&&new Set(yaws.map(x=>(x%360+360)%360)).size===yaws.length&&
      Array.isArray(scales)&&n(scales.length,1,8)&&scales.every(x=>n(x,.01,1.99))&&new Set(scales).size===scales.length&&
      v(depthM,2,500)&&n(depthM[0],near,depthM[1])&&(floorZ===undefined||n(floorZ,-1e5,1e5))&&n(preferredScale,.01,1.99),'invalid replacement yaw, scale, depth, floor or preference');
    need(Array.isArray(fit)&&n(fit.length,3,8)&&Array.isArray(withheld)&&n(withheld.length,1,4),'need 3–8 fitting labels and 1–4 withheld labels');
    const names=fit.concat(withheld);
    need(names.every(id)&&new Set(names.map(x=>x.toLowerCase())).size===names.length,'fitting and withheld labels must be distinct');
    for(const [r,b] of [[reference,ra],[replacement,rb]]) {
      need(typeof r.face==='string'&&Object.hasOwn(faces,r.face),'expected an explicit artwork face');
      fields(r.marks,names,'marks');need(names.every(k=>Object.hasOwn(r.marks,k)),'both sides need every named artwork mark');
      const [k,sign]=faces[r.face], side=sign<0?b.min[k]:b.max[k];
      const marks=names.map(j=>r.marks[j]);
      need(marks.every(x=>v(x,3,100)&&x.every((p,i)=>n(p,b.min[i]-E,b.max[i]+E))&&Math.abs(x[k]-side)<=E),
        'marks must be inside supported box bounds and on the declared face');
      need(marks.every((x,i)=>marks.slice(0,i).every(y=>norm(sub(x,y))>.00001)), 'fitting and withheld marks must not alias the same point');
    }
    const keys=Object.keys(keepOut);
    need(obj(keepOut)&&keys.length<=12&&keys.every(id)&&new Set(keys.map(k=>k.toLowerCase())).size===keys.length,'invalid world keep-out names/count');
    for(const k of keys) {const b=keepOut[k];fields(b,['pos','yawDeg','box'],'keep-out');need(v(b.pos,3)&&n(b.yawDeg??0,-360,360),'expected world keep-out pose');box(b.box);}
    function camera(o) {
      fields(o,['pos','target','fov'],'camera');need(v(o.pos,3)&&v(o.target,3)&&n(o.fov,10,130),'invalid camera');
      const [x,y,z]=sub(o.target,o.pos),h=Math.hypot(x,y), pitch=Math.atan2(z,h)/D;
      need(h>E&&Math.abs(pitch)<85,'camera aim cannot be coincident, vertical or within five degrees of vertical');
      const ty=Math.tan(o.fov*D/2);
      return {pos:o.pos,ty,tx:ty*aspect,...axesFromRotation([pitch,0,Math.atan2(-x,y)/D])};
    }
    const ca=camera(reference.camera), cb=camera(replacement.camera);
    const diagnostics={tried:0,layoutChecks:0,trainEligible:0,reasons:{},examples:[],controlPolicy:'fitting marks choose the candidate; withheld marks can only block it'};
    function reject(why,details) {
      diagnostics.reasons[why]=(diagnostics.reasons[why]??0)+1;
      if(!diagnostics.examples.some(p=>p.why===why))diagnostics.examples.push({why,...details});
    }
    const common={source:'supplied',executed:false,visualVerdict:null,worldClearance:null,diagnostics,
      limits:['Frozen pinhole cameras and supplied upright model faces only. No actual view, logo, material, silhouette, comparable exposure or edit verified.',
        'Only bounded listed yaws/scales and model clearance volumes are checked. Geometrically matching marks can still look different.',
        'A withheld mark is not a measured image or independent capture. It can disprove a modeled correspondence but cannot certify footage.']};
    const blocked=(reason,extra={})=>({...common,state:'blocked',reason,spec:null,pose:null,fit:null,withheld:null,boxAlignment:null,proxies:null,...extra});
    const raRect=boxScreen(ra,rScale,ef,ca);
    const framed=uv=>uv&&uv[0]>=margin&&uv[1]>=margin&&uv[2]<=1-margin&&uv[3]<=1-margin;
    if(!framed(raRect)||!(cosineOfFace(ra,faces[reference.face],rScale,ef,ca)>=minFaceCos))
      return blocked('reference box leaves the safe frame or the declared face turns away');
    const origin=Object.fromEntries(names.map(k=>[k,project(toLocal(ca,toWorld(ef,mul(reference.marks[k],rScale))),ca)]));
    let triangle=null;
    for(const [i,a] of fit.entries())for(let j=i+1;j<fit.length;j++)for(let k=j+1;k<fit.length;k++) {
      const ids=[a,fit[j],fit[k]], area=areas(...ids.map(x=>origin[x]));
      if(!triangle||Math.abs(area)>Math.abs(triangle.area))triangle={ids,area};
    }
    if(Math.abs(triangle.area)<.002)return blocked('fitting marks are too close or collinear to identify a face orientation');
    let best=null, nearest=null;
    for(const yawDeg of yaws)for(const scale of scales) {
      diagnostics.tried++;
      const basis={pos:[0,0,0],...axesFromRotation([0,0,yawDeg])};
      const deltaFrame={...cb,pos:[0,0,0]};
      const rotated=Object.fromEntries(names.map(k=>[k,toLocal(deltaFrame,toWorld(basis,mul(replacement.marks[k],scale)))]));
      const eq=fit.map(k=>{
        const [u,v]=origin[k], rx=(2*u-1)*cb.tx, ry=(1-2*v)*cb.ty, [x,d,z]=rotated[k];
        return {rx,ry,x:rx*d-x,z:ry*d-z};
      });
      const zs=obbCorners(basis,mul(rb.min,scale),mul(rb.max,scale)).map(w=>toLocal(deltaFrame,w)[1]);
      const depth=[Math.max(depthM[0],near+E-Math.min(...zs)),Math.min(depthM[1],500-Math.max(...zs))];
      if(depth[0]>depth[1]){reject('depth',{yawDeg,scale});continue;}
      const local=fitCentre(eq,depth,cb,floorZ===undefined?undefined:floorZ-scale*rb.min[2]);
      if(!local){reject('conditioning',{yawDeg,scale});continue;}
      const pos=toWorld(cb,local), frame={...basis,pos};
      if(!v(pos,3)){reject('worldBounds',{yawDeg,scale});continue;}
      if(!(cosineOfFace(rb,faces[replacement.face],scale,frame,cb)>=minFaceCos)){reject('face',{yawDeg,scale});continue;}
      const boxRect=boxScreen(rb,scale,frame,cb);
      if(!framed(boxRect)){reject('frame',{yawDeg,scale});continue;}
      const measure=k=>{
        const targetUV=project(toLocal(cb,toWorld(frame,mul(replacement.marks[k],scale))),cb);
        return {id:k,referenceUV:origin[k],targetUV,errorUV:norm(sub(targetUV,origin[k]))};
      };
      const train=fit.map(measure), hand=areas(...triangle.ids.map(k=>train.find(x=>x.id===k).targetUV));
      if(Math.sign(hand)!==Math.sign(triangle.area)||Math.abs(hand)<.001){reject('handedness',{yawDeg,scale});continue;}
      const errors=train.map(p=>p.errorUV), worst=Math.max(...errors), rms=Math.sqrt(mean(errors.map(e=>e*e)));
      if(!nearest||worst<nearest.worst)nearest={yawDeg,scale,worst};
      if(worst>fitToleranceUV+E){reject('fit',{yawDeg,scale,worstUV:worst});continue;}
      const edgeErrorUV=Math.max(...sub(boxRect,raRect).map(Math.abs));
      if(maxBoxEdgeErrorUV!==undefined&&edgeErrorUV>maxBoxEdgeErrorUV+E){reject('boxAlignment',{yawDeg,scale,worstUV:edgeErrorUV});continue;}
      const spec={anchors:{matchStage:{pos,yawDeg}},assets:{model:asset},props:{replacement:{asset:'model',anchor:'matchStage',offset:[0,0,0],scale}},keepOut,clearanceM};
      diagnostics.layoutChecks++;
      const layout=globals.setLayout.plan(spec);
      if(!layout.ok){reject('keepOut',{yawDeg,scale,conflict:layout.conflicts[0]});continue;}
      diagnostics.trainEligible++;
      const cost=[worst,rms,Math.abs(scale-preferredScale),Math.abs(yawDeg)];
      if(!best||cost.some((x,i)=>x<best.cost[i]-E&&cost.slice(0,i).every((j,k)=>Math.abs(j-best.cost[k])<=E)))
        best={cost,worst,rms,pos,yawDeg,scale,local,boxRect,edgeErrorUV,spec,measure,train};
    }
    if(!best)return blocked('no candidate fits the supplied marks, framing and set constraints',{closestFit:nearest});
    const controls=withheld.map(best.measure), worstCheck=Math.max(...controls.map(p=>p.errorUV));
    if(worstCheck>withheldToleranceUV+E) return blocked('withheld mark disproves the selected fit; no alternate was chosen using it',{
      selectedTraining:{yawDeg:best.yawDeg,scale:best.scale,worstUV:best.worst},fit:best.train,withheld:controls,
    });
    const proxy=(box,pos,yawDeg,scale)=>({pos,rotDeg:[0,0,yawDeg],min:mul(box.min,scale),max:mul(box.max,scale)});
    return {...common,state:'planned',spec:best.spec,pose:{pos:best.pos,yawDeg:best.yawDeg,scale:best.scale,depthM:best.local[1],bottomZ:best.pos[2]+rb.min[2]*best.scale},
      fit:best.train,withheld:controls,worstFitUV:best.worst,rmsFitUV:best.rms,worstWithheldUV:worstCheck,
      boxAlignment:{reference:raRect,replacement:best.boxRect,maxEdgeErrorUV:best.edgeErrorUV},
      proxies:{reference:proxy(ra,pos,rYaw,rScale),replacement:proxy(rb,best.pos,best.yawDeg,best.scale)}};
  }
  return {globals:{graphicMatch:{plan}}};
}
