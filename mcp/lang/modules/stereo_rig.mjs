// Design parallel virtual stereo cameras. Only authored geometry; no game I/O.
import {axesFromRotation,obbCorners,toLocal,toWorld} from './spatial.mjs';

const tags=['stereoscopic','3d','parallax','dual eye','parallel camera','off-axis','picture depth','convergence'];
const example=`const p=stereoRig.plan({
  view:{pos:[0,0,1],rotDeg:[0,0,0],fov:48,aspect:16/9},
  subjects:{
    card:{min:[-.3,-.05,-.3],max:[.3,.05,.3],frame:{pos:[-.25,3,1],rot:[0,0,20]}},
    plinth:{min:[-.4,-.3,-.5],max:[.4,.3,.5],frame:{pos:[.3,9,1],rot:[0,0,0]}}
  },
  keys:[{atS:0},{atS:2,eye:[0,.3,0],shifts:{card:[.3,-.8,0]}}],
  baselineM:[.04,.24],convergenceM:[2,12],disparity:[-.012,.025]
});`;
export const api=[{
  name:'stereoRig.plan',sig:'stereoRig.plan({view,subjects,keys?,baselineM=[.04,.24],convergenceM=[.5,50],disparity,nearM=.05,farM=500})',
  returns:'{state:"planned"|"blocked",source:"modeled-parallel-stereo",choice?,issues?,executed:false,visualConfirmed:null}',
  required:['state','source','visualConfirmed'],tags,example:example+'return p',
  summary:'Offline. Fit the largest baseline for a parallel pair while every supplied moving point or oriented box meets authored signed disparity and both eyes stay within its screen bounds. Exact piecewise-linear translation envelope, no rushes, comfort claim, camera dispatch or game check. See docs/stereo-rig.md.',
},{
  name:'stereoRig.frame',sig:'stereoRig.frame(originalPlan,atS)',
  returns:'{state:"modeled",left,right,boxes,points,aspect,bounds,executed:false,visualConfirmed:null}',
  required:['state','left','right','bounds','visualConfirmed'],tags,example:example+'return p.state==="planned"?stereoRig.frame(p,1):p',
  summary:'Offline. Scrub the original stereo model at any time. Returns parallel left/right orientations with distinct world eyes and opposite optical center shifts, plus projected bounds and signed disparity in fractions of image width.',
},{
  name:'stereoRig.preview',sig:'stereoRig.preview(originalPlan,atS,{width=256,height=144,focus=[],attach=true}={})',
  returns:'{state:"proxy_rendered",review,eyeOrder,view:{left,right},visualConfirmed:null}',
  required:['state','review','eyeOrder','visualConfirmed'],tags,
  example:example+'return p.state==="planned"?stereoRig.preview(p,1,{focus:["card","plinth"]}):p',
  summary:'Offline. Attach one side-by-side PROXY sheet rendered with the distinct off-axis eyes, left then right, at an exact matching aspect. Only supplied opaque boxes are painted. No game, actual stereo optics, occlusion guarantee, user comfort, or live footage.',
}];

const flags={source:'modeled-parallel-stereo',visualConfirmed:null,runtimeCamera:null,executed:false,
  limits:'Authored parallel rectilinear views and linearly translated points or boxes. No game, clearance, occlusion, lens distortion, playback/display calibration or comfort evidence.'};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const range=(x,lo,hi)=>Array.isArray(x)&&x.length>=lo&&x.length<=hi;
const tuple=(x,n,lo,hi)=>range(x,n,n)&&[...x].every(v=>within(v,lo,hi));
const named=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
const map=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]));
const z=[0,0,0],full=[0,0,1,1],rad=Math.PI/180,numerical=1e-10;

// Let k=baseline/(2*tan(vfov/2)*aspect) and h=k/convergence.
// Disparity at depth d is k/d-h. Keep h in the intersection of all lines
// h >= m*k+c and h <= m*k+c. Every lower/upper pair gives a bound on k;
// none requires k>0, since all supplied disparity intervals contain zero.
function widest(lows,highs,kMax) {
  let k=kMax,limit=null;
  for(const a of lows) for(const b of highs) {
    const m=a.m-b.m;
    if(m>0) {
      const t=(b.c-a.c)/m;
      if(t<k){k=t;limit=[a.why,b.why];}
    }
  }
  return {k,limit};
}
function maxLine(rows,k) {
  let x=-Infinity,why;
  for(const r of rows) {
    const v=r.m*k+r.c;
    if(v>x){x=v;why=r.why;}
  }
  return [x,why];
}
function minLine(rows,k) {
  let x=Infinity,why;
  for(const r of rows) {
    const v=r.m*k+r.c;
    if(v<x){x=v;why=r.why;}
  }
  return [x,why];
}

export function install({GtaError,globals}) {
  const saved=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('stereoRig: '+why);};
  function fields(x,allowed,label) {
    need(obj(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function world(x,label,limit=10000) {
    need(tuple(x,3,-limit,limit),label+' needs 3 finite bounded numbers');
    return [...x];
  }
  function plan(input) {
    fields(input,['view','subjects','keys','baselineM','convergenceM','disparity','nearM','farM'],'plan');
    const {view,keys=[{atS:0}],baselineM=[.04,.24],convergenceM=[.5,50],disparity,nearM=.05,farM=500}=input;
    fields(view,['pos','rotDeg','fov','aspect'],'view');
    const {fov,aspect}=view,pos=world(view.pos,'view.pos'),rotDeg=world(view.rotDeg,'view.rotDeg',360);
    need(within(fov,10,130)&&within(aspect,.4,4),'need vertical fov 10..130° and aspect .4..4');
    const tan=Math.tan(fov*rad/2),wide=2*tan*aspect,basis={pos,...axesFromRotation(rotDeg)};
    need(tuple(baselineM,2,0,2)&&baselineM[0]<=baselineM[1]&&baselineM[1]>0,'baselineM must be ordered in 0..2, with a positive maximum');
    need(tuple(convergenceM,2,.05,500)&&convergenceM[0]<=convergenceM[1],'convergenceM must be ordered, in .05..500 m');
    need(tuple(disparity,2,-.25,.25)&&disparity[0]<=0&&disparity[1]>=0,
      'disparity is a signed interval within -.25..+.25 containing zero');
    need(within(nearM,.05,500)&&within(farM,.05,500)&&nearM<farM,'need ordered near/far within .05..500 m');
    need(obj(input.subjects),'subjects needs a named map');
    const roles=Object.keys(input.subjects).sort();
    need(range(roles,1,8)&&roles.every(named)&&new Set(roles.map(x=>x.toLowerCase())).size===roles.length,
      'use 1..8 distinct simple subject names');
    const subjects=map(roles,r=>{
      const s=input.subjects[r],point=obj(s)&&Object.hasOwn(s,'pos');
      fields(s,point?['pos','rect']:['min','max','frame','rect'],r+' geometry');
      const rect=s.rect??full;
      need(tuple(rect,4,0,1)&&rect[0]<rect[2]&&rect[1]<rect[3],r+' rect must be increasing normalized [left,top,right,bottom]');
      if(point) {
        const pos=world(s.pos,r+' point');
        return {pos,corners:[pos],rect:[...rect]};
      }
      fields(s.frame,['pos','rot'],r+' frame');
      const pos=world(s.frame.pos,r+' pivot'),rotDeg=world(s.frame.rot,r+' rotation',360),
        min=world(s.min,r+' min',100),max=world(s.max,r+' max',100);
      need(min.every((x,i)=>max[i]-x>=.001),r+' box min/max must be increasing by at least .001 m');
      return {min,max,pos,rotDeg,corners:obbCorners({pos,...axesFromRotation(rotDeg)},min,max),rect:[...rect]};
    });
    let last=-1;
    need(range(keys,1,12),'need 1..12 keys');
    const track=[...keys].map((row,i)=>{
      fields(row,['atS','eye','shifts'],'key');
      const {atS,eye=z,shifts={}}=row;
      need(within(atS,0,120)&&(i===0?atS===0:atS>last),'key times must start at zero and strictly increase to at most 120s');
      last=atS;
      fields(shifts,roles,'key shifts');
      return {atS,eye:world(eye,'eye offset',200),shifts:map(roles,r=>world(Object.hasOwn(shifts,r)?shifts[r]:z,r+' shift',200))};
    });
    const hy=2*tan,lows=[{m:1/convergenceM[1],c:0,why:{edge:'convergence-far'}}],
      highs=[{m:1/convergenceM[0],c:0,why:{edge:'convergence-near'}},
        {m:0,c:1,why:{edge:'optical-center'}}];
    const blocked=(issues,more={})=>({...flags,state:'blocked',issues,maxBaselineM:null,...more});
    for(const k of track) for(const r of roles) {
      const {rect:[l,t,rgt,bot],corners}=subjects[r];
      for(const [corner,pt] of corners.entries()) {
        const [x,d,y]=toLocal(basis,sub(add(pt,k.shifts[r]),k.eye));
        const w={role:r,corner,atS:k.atS};
        if(d<nearM||d>farM) return blocked([{...w,edge:d<nearM?'near':'far',depthM:d}]);
        const u=.5+x/(wide*d),v=.5-y/(hy*d),margin=Math.min(u-l,rgt-u);
        if(margin<0||v<t||v>bot)
          return blocked([{...w,edge:margin<0?(u<l?'left':'right'):(v<t?'top':'bottom'),uv:[u,v]}]);
        const f=2*margin,lo=Math.max(disparity[0],-f),hi=Math.min(disparity[1],f);
        const edge=u-l<rgt-u?'left':'right';
        lows.push({m:1/d,c:-hi,why:{...w,edge:hi===f?edge:'positive-disparity'}});
        highs.push({m:1/d,c:-lo,why:{...w,edge:lo===-f?edge:'negative-disparity'}});
      }
    }
    const {k,limit}=widest(lows,highs,baselineM[1]/wide),allowed=k*wide;
    if(allowed<baselineM[0]-numerical)
      return blocked(limit??[{edge:'baseline'}],{maxBaselineM:allowed,requiredBaselineM:baselineM[0]});
    const [h0]=maxLine(lows,k),[h1]=minLine(highs,k);
    if(h0>h1+numerical) return blocked([{edge:'numeric'}],{maxBaselineM:allowed});
    const h=Math.max(0,Math.min(1,(h0+h1)/2)),d=h===0?(convergenceM[0]+convergenceM[1])/2:k/h;
    const choice={baselineM:allowed,convergenceM:d,opticalCenters:{left:[.5-h/2,.5],right:[.5+h/2,.5]},
      limit:limit??[{edge:'baseline-max'}]};
    const result={...flags,state:'planned',durationS:last,choice:structuredClone(choice)};
    saved.set(result,{pos,rotDeg,fov,aspect,basis,tan,track,roles,subjects,choice});
    return result;
  }

  function frame(original,atS) {
    const q=saved.get(original);
    need(q,'frame needs the original successful stereoRig.plan from this invocation');
    const {pos,rotDeg,fov,aspect,basis,tan,track,roles,subjects,choice}=q;
    need(within(atS,0,track.at(-1).atS),'atS outside the planned time');
    const j=track.findIndex(k=>k.atS>=atS),a=track[Math.max(0,j-1)],b=track[j],t=j===0?0:(atS-a.atS)/(b.atS-a.atS);
    const eye=mix(a.eye,b.eye,t);
    const view=(name,sign)=>({pos:add(toWorld(basis,[sign*choice.baselineM/2,0,0]),eye),
      rotDeg:[...rotDeg],fov,opticalCenter:[...choice.opticalCenters[name]]});
    const left=view('left',-1),right=view('right',1),boxes={},points={};
    const uv=(v,p)=>{
      const [x,d,z]=toLocal({...basis,pos:v.pos},p);
      return [v.opticalCenter[0]+x/(2*d*tan*aspect),v.opticalCenter[1]-z/(2*d*tan)];
    };
    const envelope=(pairs)=>{
      const x=pairs.map(p=>p[0]),y=pairs.map(p=>p[1]);
      return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
    };
    const bounds=map(roles,r=>{
      const s=subjects[r],move=mix(a.shifts[r],b.shifts[r],t);
      if(s.min) boxes[r]={pos:add(s.pos,move),min:[...s.min],max:[...s.max],rotDeg:[...s.rotDeg]};
      else points[r]=add(s.pos,move);
      const pointsAt=s.corners.map(p=>add(p,move)),L=pointsAt.map(p=>uv(left,p)),R=pointsAt.map(p=>uv(right,p));
      const d=L.map((v,i)=>v[0]-R[i][0]);
      return {left:envelope(L),right:envelope(R),disparity:[Math.min(...d),Math.max(...d)]};
    });
    return {...flags,state:'modeled',left,right,boxes,points,aspect,bounds,atS};
  }

  function preview(plan,atS,opts={}) {
    fields(opts,['width','height','focus','attach'],'preview options');
    const {width=256,height=144,focus=[],attach=true}=opts;
    const f=frame(plan,atS);
    need(Number.isInteger(width)&&Number.isInteger(height)&&Math.abs(width/height-f.aspect)<1e-9,
      'preview width and height must match authored aspect exactly');
    need(Object.keys(f.boxes).length>0,'preview needs at least one box; points do not render');
    need(typeof globals?.playblast?.sheet==='function','proxy renderer is unavailable');
    const review=globals.playblast.sheet({boxes:f.boxes,frames:[{atS,view:f.left},{atS,view:f.right}],
      width,height,focus,attach,columns:2});
    return {...flags,state:'proxy_rendered',review,eyeOrder:['left','right'],view:{left:f.left,right:f.right}};
  }
  return {globals:{stereoRig:{plan,frame,preview}}};
}
