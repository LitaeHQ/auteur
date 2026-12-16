// Invert several simultaneous delivery crops into one translating camera.
// Optical axis, lens and relative moves are fixed per try; the eye is not.
import {axesFromRotation,obbCorners,toLocal,toWorld} from './spatial.mjs';

const tags=['reframe','open gate','multi aspect','portrait crop','title safe','camera placement','overscan','vertical video'];
const example=`const p=frameFit.plan({aspect:16/9,
  subjects:{card:{min:[-.45,-.05,-.3],max:[.45,.05,.3],frame:{pos:[1,6,1],rot:[0,0,15]}}},
  stations:[{id:"floor",pos:[0,0,1],rotDeg:[0,0,0],halfM:[2,1,1],lenses:[25,45]}],
  formats:{wide:{aspect:16/9,targets:{card:[.3,.25,.7,.75]}},
           reel:{aspect:9/16,targets:{card:[.12,.15,.88,.85]}}},
  keys:[{atS:0},{atS:2,eye:[.3,0,0],shifts:{card:[.7,0,0]}}],reserveM:.2});`;
export const api=[{
  name:'frameFit.plan',sig:'frameFit.plan({aspect,subjects,formats,stations,keys?,reserveM=0,depthM=[.05,500]})',
  returns:'{state:"planned"|"blocked",source:"modeled-delivery-crops",choice?,attempts,executed:false,visualConfirmed:null}',
  required:['state','source','attempts','visualConfirmed'],tags,example:example+'return p',
  summary:'Offline. Solve one master camera position and lens to keep moving groups inside several crops at once. Choose the widest eye translation reserve inside declared stations; expose incompatible edges instead of silently cutting a role. Fixed camera orientation, linear world translations, posed box or point subjects. No collision, visibility or game claim. See docs/frame-fit.md.',
},{
  name:'frameFit.frame',sig:'frameFit.frame(originalPlan,atS,eyeOffset=[0,0,0])',
  returns:'{state:"modeled",view,aspect,boxes,points,formats,atS,executed:false,visualConfirmed:null}',
  required:['state','view','formats','visualConfirmed'],tags,example:example+'return p.state==="planned"?frameFit.frame(p,1):p',
  summary:'Offline. Scrub that original plan at any time and optional reserve-bounded XYZ camera drift. Return master and per-crop geometric bounds plus playblast-compatible boxes and centered views. Off-center crops have no substitute centered view. Not measured pixels or runtime camera control.',
}];

const flags={source:'modeled-delivery-crops',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Supplied rectilinear camera and posed geometry. Linear translations only; no occlusion, lens distortion, path clearance or rendered evidence.'};
const zero=[0,0,0],rad=Math.PI/180;
const valid=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const tuple=(x,n,a,b)=>list(x,n,n)&&[...x].every(v=>valid(v,a,b));
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const map=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
const ordered=r=>r[0]<r[2]&&r[1]<r[3];

// At local forward coordinate y, each side of the safe rectangle puts a
// linear lower/upper bound on x (right) or z (up). Each corner's position
// relative to camera travel is linear in time, so only the most demanding
// corner at a key matters. Keep that witness to explain infeasibility.
function envelope(station,keys,roles,subjects,depthM) {
  const basis={pos:station.pos,...axesFromRotation(station.rotDeg)};
  const moves=keys.map(k=>toLocal({...basis,pos:zero},k.eye));
  const clouds=map(roles,r=>keys.flatMap((k,i)=>subjects[r].corners.map(p=>({
    p:sub(toLocal(basis,add(p,k.shifts[r])),moves[i]),atS:k.atS,
  }))));
  const bound=(fn,sign)=>{
    let best=-Infinity,atS;
    keys.forEach((k,i)=>{
      const v=fn(moves[i])*sign;
      if(v>best){best=v;atS=k.atS;}
    });
    return {value:sign*best,atS};
  };
  const walls=station.halfM.map((h,d)=>[1,-1].map(sign=>{
    const {value,atS}=bound(v=>-v[d],sign);
    return {c:value-sign*h,m:0,w:1,why:{edge:['right','forward','up'][d]+(sign===1?'-min':'-max'),atS}};
  }));
  // The entire station and all geometry are constrained at every instant.
  for(const role of roles) for(const [i,depth] of [[0,depthM[1]],[1,depthM[0]]]) {
    const sign=i===0?1:-1;
    for(const {p,atS} of clouds[role]) if(sign*(p[1]-depth-walls[1][i].c)>0)
      walls[1][i]={c:p[1]-depth,w:1,m:0,why:{edge:i===0?'far':'near',role,atS}};
  }
  return {walls,clouds,basis};
}

function planes({walls,clouds},aspect,formats,fov) {
  const ty=Math.tan(fov*rad/2),tx=ty*aspect;
  const [x,y,z]=walls.map(([a,b])=>[[a],[b]]);
  for(const {id,crop:[u,v,width,height],targets} of formats) {
    for(const [role,[l,t,r,b]] of Object.entries(targets)) {
      for(const [axis,d,i,edge,m] of [
        [x,0,0,'right',(2*(u+r*width)-1)*tx],
        [x,0,1,'left',(2*(u+l*width)-1)*tx],
        [z,2,0,'top',(1-2*(v+t*height))*ty],
        [z,2,1,'bottom',(1-2*(v+b*height))*ty],
      ]) {
        const sign=i===0?1:-1;
        let c=-Infinity,atS;
        for(const row of clouds[role]) {
          const value=sign*(row.p[d]-m*row.p[1]);
          if(value>c){c=value;atS=row.atS;}
        }
        axis[i].push({m,c:sign*c,w:Math.hypot(1,m),why:{edge,role,format:id,atS}});
      }
    }
  }
  return [x,y,z];
}

// For translation reserve r, erode each half-space by r times its normal
// length. Eliminate x and z analytically: every lower line must be below
// every upper line, giving a single interval in y, or an edge conflict.
function solve([x,[[back],[front]],z],required,cap) {
  const pairs=[];
  for(const [lows,highs] of [x,z]) for(const a of lows) for(const b of highs)
    pairs.push({m:a.m-b.m,c:b.c-a.c,w:a.w+b.w,why:[a.why,b.why]});
  function fit(r) {
    let lo=back.c+r,hi=front.c-r,left=[back.why],right=[front.why];
    for(const p of pairs) {
      const t=p.c-p.w*r;
      if(p.m===0) {
        if(t<0) return {conflict:p.why};
      } else if(p.m>0) {
        if(t/p.m<hi){hi=t/p.m;right=p.why;}
      } else if(t/p.m>lo){lo=t/p.m;left=p.why;}
    }
    if(lo>hi) return {conflict:left.concat(right)};
    const y=lo+(hi-lo)/2;
    const axis=([l,h])=>(Math.max(...l.map(p=>p.m*y+p.c+p.w*r))+
      Math.min(...h.map(p=>p.m*y+p.c-p.w*r)))/2;
    return {eye:[axis(x),y,axis(z)]};
  }
  const start=fit(required);
  if(start.conflict) return {state:'blocked',conflict:start.conflict};
  let lo=required,hi=cap,found=start;
  for(let i=0;i<48&&lo<hi;i++){
    const r=(lo+hi)/2,trial=fit(r);
    if(trial.conflict) hi=r;
    else {lo=r;found=trial;}
  }
  const [right,y,up]=found.eye;
  let min=Infinity,limit;
  function check(distance,why) {
    if(distance<min){min=distance;limit=why;}
  }
  check(y-back.c,back.why);check(front.c-y,front.why);
  for(const [axis,value] of [[x,right],[z,up]]) for(const [i,side] of axis.entries())
    for(const p of side) check((i===0?1:-1)*(value-p.m*y-p.c)/p.w,p.why);
  if(min<required-1e-9) return {state:'blocked',conflict:[limit],reason:'numeric-recheck'};
  return {state:'planned',eye:found.eye,reserveM:Math.max(required,Math.min(min,lo)-1e-9),limit};
}

export function install({GtaError}) {
  const saved=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('frameFit: '+why);};
  function fields(x,allowed,label) {
    need(obj(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function names(o,max,label) {
    need(obj(o),label+' needs a named map');
    const ns=Object.keys(o).sort();
    need(ns.length>=1&&ns.length<=max&&ns.every(named)&&new Set(ns.map(n=>n.toLowerCase())).size===ns.length,
      label+' needs 1..'+max+' distinct simple names');
    return ns;
  }
  function xyz(x,limit,label) {
    need(tuple(x,3,-limit,limit),label+' needs 3 bounded numbers');
    return [...x];
  }
  function plan(input) {
    fields(input,['aspect','subjects','formats','stations','keys','reserveM','depthM'],'plan');
    const {aspect,stations,keys=[{atS:0}],reserveM=0,depthM=[.05,500]}=input;
    need(valid(aspect,.4,4),'master aspect must be .4..4');
    need(valid(reserveM,0,100),'reserveM must be 0..100 m');
    need(tuple(depthM,2,.05,500)&&depthM[0]<depthM[1],'depthM must be [near,far] in .05..500 m');
    const roles=names(input.subjects,8,'subjects');
    const subjects=map(roles,r=>{
      const s=input.subjects[r];
      if(obj(s)&&Object.hasOwn(s,'pos')){
        fields(s,['pos'],r+' point');
        const pos=xyz(s.pos,10000,r+' point');
        return {pos,corners:[pos]};
      }
      fields(s,['min','max','frame'],r+' box');
      fields(s.frame,['pos','rot'],r+' box frame');
      const min=xyz(s.min,100,r+' min'),max=xyz(s.max,100,r+' max');
      need(min.every((v,i)=>max[i]-v>=.001),r+' box needs increasing min/max (at least .001 m apart)');
      const pos=xyz(s.frame.pos,10000,r+' pivot'),rotDeg=xyz(s.frame.rot,360,r+' rot');
      return {min,max,pos,rotDeg,corners:obbCorners({pos,...axesFromRotation(rotDeg)},min,max)};
    });
    const referenced=new Set();
    const formats=names(input.formats,4,'formats').map(id=>{
      const f=input.formats[id];
      fields(f,['aspect','anchor','targets'],id+' format');
      const {anchor=[.5,.5]}=f;
      need(valid(f.aspect,.4,4)&&tuple(anchor,2,0,1),id+' needs aspect .4..4 and normalized anchor');
      const w=Math.min(1,f.aspect/aspect),h=Math.min(1,aspect/f.aspect);
      const crop=[(1-w)*anchor[0],(1-h)*anchor[1],w,h];
      const targets=map(names(f.targets,8,id+' targets'),r=>{
        need(roles.includes(r),id+' unknown role '+r);
        const q=f.targets[r];
        need(tuple(q,4,0,1)&&ordered(q),id+'.'+r+' needs [left,top,right,bottom] inside this crop');
        referenced.add(r);
        return [...q];
      });
      return {id,aspect:f.aspect,crop,targets,centered:(w===1||anchor[0]===.5)&&(h===1||anchor[1]===.5)};
    });
    need(referenced.size===roles.length,'target every subject in at least one format');
    need(list(keys,1,16),'need 1..16 keys');
    let last=-1;
    const track=[...keys].map((k,i)=>{
      fields(k,['atS','eye','shifts'],'key');
      const {atS,eye=zero,shifts={}}=k;
      need(valid(atS,0,120)&&(i===0?atS===0:atS>last),'key times must start at zero and increase to at most 120s');
      last=atS;
      fields(shifts,roles,'key shifts');
      return {atS,eye:xyz(eye,200,'eye offset'),
        shifts:map(roles,r=>xyz(Object.hasOwn(shifts,r)?shifts[r]:zero,200,r+' shift'))};
    });
    need(list(stations,1,8),'need 1..8 stations');
    const attempts=[],ids=new Set();
    let best;
    for(const s of stations) {
      fields(s,['id','pos','rotDeg','halfM','lenses'],'station');
      const {id,lenses}=s;
      need(named(id)&&!ids.has(id.toLowerCase()),'stations need distinct simple IDs');
      ids.add(id.toLowerCase());
      need(tuple(s.halfM,3,0,100),id+' needs 3 half-extents in 0..100 m');
      const halfM=[...s.halfM],pos=xyz(s.pos,10000,id+' pos'),rotDeg=xyz(s.rotDeg,360,id+' rotDeg');
      need(list(lenses,1,8)&&[...lenses].every(n=>valid(n,10,130))&&new Set(lenses).size===lenses.length,
        id+' needs 1..8 distinct vertical FOVs in 10..130 degrees');
      need(attempts.length+lenses.length<=16,'at most 16 station/lens combinations');
      const e=envelope({halfM,pos,rotDeg},track,roles,subjects,depthM);
      for(const fov of lenses) {
        const {eye,...out}=solve(planes(e,aspect,formats,fov),reserveM,Math.min(...halfM));
        attempts.push({id,fov,...out});
        if(eye&&(!best||out.reserveM>best.reserveM+1e-9))
          best={id,fov,rotDeg,base:toWorld(e.basis,eye),reserveM:out.reserveM,limit:out.limit};
      }
    }
    const result={...flags,state:best?'planned':'blocked',requiredM:reserveM,durationS:last,attempts};
    if(best) {
      result.choice=structuredClone(best);
      saved.set(result,{best,track,roles,subjects,formats,aspect});
    }
    return result;
  }

  function frame(original,atS,eyeOffset=zero) {
    const p=saved.get(original);
    need(p,'frame needs the original successful frameFit.plan from this invocation');
    const {best,track,roles,subjects,formats,aspect}=p;
    const drift=xyz(eyeOffset,100,'eyeOffset');
    need(Math.hypot(...drift)<=best.reserveM*(1+4*Number.EPSILON),'eyeOffset exceeds translation reserve');
    need(valid(atS,0,track.at(-1).atS),'atS outside the planned time');
    const i=track.findIndex(k=>k.atS>=atS),a=track[Math.max(0,i-1)],b=track[i];
    const t=i===0?0:(atS-a.atS)/(b.atS-a.atS);
    const pos=add(add(best.base,mix(a.eye,b.eye,t)),drift);
    const basis={pos,...axesFromRotation(best.rotDeg)};
    const {fov}=best,ty=Math.tan(fov*rad/2);
    const view=()=>({pos:[...pos],rotDeg:[...best.rotDeg],fov});
    const boxes={},points={};
    const uv=map(roles,r=>{
      const s=subjects[r],move=mix(a.shifts[r],b.shifts[r],t);
      if(s.min) boxes[r]={pos:add(s.pos,move),min:[...s.min],max:[...s.max],rotDeg:[...s.rotDeg]};
      else points[r]=add(s.pos,move);
      return s.corners.map(c=>{
        const [x,y,z]=toLocal(basis,add(c,move));
        return [.5+x/(2*aspect*ty*y),.5-z/(2*ty*y)];
      });
    });
    const crops={};
    for(const {id,crop:[u,v,w,h],aspect:ratio,centered,targets} of formats) {
      const cfov=h===1?fov:2*Math.atan(ty*h)/rad;
      const bounds=map(Object.keys(targets),r=>{
        const xs=uv[r].map(pt=>(pt[0]-u)/w),ys=uv[r].map(pt=>(pt[1]-v)/h);
        return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
      });
      crops[id]={aspect:ratio,crop:[u,v,u+w,v+h],bounds,
        view:centered&&cfov>=10?{...view(),fov:cfov}:null};
    }
    return {...flags,state:'modeled',atS,view:view(),aspect,boxes,points,formats:crops};
  }
  return {globals:{frameFit:{plan,frame}}};
}
