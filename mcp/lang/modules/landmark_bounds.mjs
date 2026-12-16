// Bounded 3D geometry from supplied calibrated 2D correspondences; no images or game calls.
import {isProxy} from 'node:util/types';
import {axesFromRotation} from './spatial.mjs';

const tags=['triangulation','world landmark','spatial understanding','pixel uncertainty','camera calibration','held-out view','offline'];
export const api=[{
  name:'landmarkBounds.solve',
  sig:'landmarkBounds.solve({views,marks,depthM?,minBaselineM?,minAngleDeg?,minWitnessAngleDeg?,maxSpanM?})',
  returns:'{state,marks:[{id,state,reason?,point?,box?,vertexCount?,witnesses?}],executed:false,visualConfirmed:null}',
  required:['state','marks','visualConfirmed','executed'],
  tags,
  summary:'Offline: intersect calibrated fit-image pixel rectangles into a complete convex 3D feasible region for each supplied named mark. Require metric viewpoint separation, reject depth-bound truncation and overwide regions, then require independent withheld cameras to contain the entire reprojection. No lookups, image analysis or game truth. See docs/landmark-bounds.md.',
  example:'return landmarkBounds.solve({views,marks:[{id:"sign",observations:[{view:"a",pixel:[300,180],errorPx:.8},{view:"b",pixel:[260,180],errorPx:.8},{view:"check",pixel:[280,190],errorPx:2,role:"witness"}]}]})',
},{
  name:'landmarkBounds.view',
  sig:'landmarkBounds.view(original,view,ids?)',
  returns:'{state,marks:[{id,status,pixelBounds?,depthM?,centerPx?}],executed:false,visualConfirmed:null}',
  required:['state','marks','visualConfirmed','executed'],
  tags,
  summary:'Project the entire witnessed uncertainty hull into a new calibrated camera. Keep subpixel bounds and whether it is wholly in frame; do not silently flatten it to the representative center. Does not account for occlusion.',
  example:'const measured=landmarkBounds.solve(spec); return landmarkBounds.view(measured,newCamera,["sign"])',
},{
  name:'landmarkBounds.vertices',
  sig:'landmarkBounds.vertices(original,markID,{offset?,limit?}={})',
  returns:'{state,mark,vertices,total,next,executed:false,visualConfirmed:null}',
  required:['state','mark','vertices','total','visualConfirmed','executed'],
  tags,
  summary:'Inspect bounded world-coordinate vertices of an original witnessed landmark. Use to carry uncertainty into spatial analysis instead of just pinning a center.',
  example:'const measured=landmarkBounds.solve(spec); return landmarkBounds.vertices(measured,"sign",{limit:12})',
}];

const meta=()=>({source:'supplied-calibrated-pixel-uncertainty',visualConfirmed:null,worldClearance:null,executed:false});
const num=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const int=(x,l,h)=>Number.isInteger(x)&&x>=l&&x<=h;
const isID=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const rad=Math.PI/180,planeTol=1e-8,vertexTol=2e-8,depthPad=1e-7;
const round=x=>Number(x.toFixed(7));
const lower=x=>Math.floor(x*1e7)/1e7, upper=x=>Math.ceil(x*1e7)/1e7;
const vsub=(a,b)=>a.map((x,i)=>x-b[i]);
const vadd=(a,b)=>a.map((x,i)=>x+b[i]);
const vmul=(a,k)=>a.map(x=>x*k);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>vmul(a,1/norm(a));
const angle=(a,b)=>Math.asin(Math.min(1,norm(cross(a,b))))/rad; // acute ray-line angle: 180° is also collinear.
const extent=(rows,n)=>[
  Array.from({length:n},(_,i)=>Math.min(...rows.map(p=>p[i]))),
  Array.from({length:n},(_,i)=>Math.max(...rows.map(p=>p[i]))),
];
const outward=([l,h])=>[l.map(lower),h.map(upper)];

function record(raw,need,name,keys=null,max=32) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=max,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&(keys?keys.includes(k):isID(k))&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name){
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function vec(v,n,lim,need,name){
  const q=list(v,n,n,need,name);
  need(q.every(x=>num(x,-lim,lim)),'unbounded '+name);return q;
}
function camera(raw,need){
  const a=record(raw,need,'calibrated view',['pos','rotDeg','imageSize','fov','intrinsics']);
  const pos=vec(a.pos,3,100000,need,'view position'),rotDeg=vec(a.rotDeg,3,3600,need,'view rotation');
  const [w,h]=list(a.imageSize,2,2,need,'image size');
  need(int(w,16,16384)&&int(h,16,16384)&&(a.fov===undefined)!==(a.intrinsics===undefined),
    'use a 16–16384 pixel image and either vertical fov or intrinsics');
  let fx,fy,cx,cy;
  if(a.intrinsics!==undefined){
    [fx,fy,cx,cy]=list(a.intrinsics,4,4,need,'intrinsics');
    need(num(fx,5,100000)&&num(fy,5,100000)&&num(cx,-w,2*w)&&num(cy,-h,2*h),'invalid [fx,fy,cx,cy] calibration');
  }else{
    need(num(a.fov,8,145),'invalid vertical FOV');
    fx=fy=h/(2*Math.tan(a.fov*rad/2));cx=w/2;cy=h/2;
  }
  return {...axesFromRotation(rotDeg),pos,fx,fy,cx,cy,w,h};
}
function direction(v,[x,y]){
  return unit(vadd(v.forward,vadd(vmul(v.right,(x-v.cx)/v.fx),vmul(v.up,(v.cy-y)/v.fy))));
}
function plane(n,pos,offset=0){
  const q=unit(n);
  return {n:q,b:dot(q,pos)+offset/norm(n)};
}
function aperture(v,rect,nearFar){
  const [x0,y0,x1,y1]=rect;
  const [rn,rp,un,up]=[
    vadd(vmul(v.right,-1),vmul(v.forward,(x0-v.cx)/v.fx)),
    vadd(v.right,vmul(v.forward,(v.cx-x1)/v.fx)),
    vadd(v.up,vmul(v.forward,(y0-v.cy)/v.fy)),
    vadd(vmul(v.up,-1),vmul(v.forward,(v.cy-y1)/v.fy)),
  ];
  return [plane(rn,v.pos),plane(rp,v.pos),plane(un,v.pos),plane(up,v.pos),
    plane(vmul(v.forward,-1),v.pos,-nearFar[0]),plane(v.forward,v.pos,nearFar[1])];
}
function vertices(planes){
  const out=[];
  for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++)for(let k=j+1;k<planes.length;k++){
    const [a,b,c]=[planes[i],planes[j],planes[k]],bc=cross(b.n,c.n),det=dot(a.n,bc);
    if(Math.abs(det)<1e-12)continue;
    const p=vmul(vadd(vmul(bc,a.b),vadd(vmul(cross(c.n,a.n),b.b),vmul(cross(a.n,b.n),c.b))),1/det);
    if(p.every(Number.isFinite)&&planes.every(o=>dot(o.n,p)<=o.b+planeTol)&&!out.some(v=>norm(vsub(v,p))<vertexTol))out.push(p);
  }
  return out.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
}
function nonplanar(points) {
  if(points.length<4)return false;
  const displacements=points.map(q=>vsub(q,points[0]));
  const axis=displacements.reduce((a,b)=>norm(b)>norm(a)?b:a);
  const side=displacements.map(b=>cross(axis,b)).reduce((a,b)=>norm(b)>norm(a)?b:a);
  return norm(side)>1e-14&&displacements.some(b=>Math.abs(dot(unit(side),b))>2e-8);
}
function projection(v,points,center){
  const rows=points.map(q=>vsub(q,v.pos)),
    depth=rows.map(d=>dot(d,v.forward)),d=[Math.min(...depth),Math.max(...depth)];
  if(d[0]<=.02)return {status:d[1]<=.02?'behind_or_near':'crosses_near_plane',depthM:d.map(round)};
  const px=(q,z)=>[v.cx+v.fx*dot(q,v.right)/z,v.cy-v.fy*dot(q,v.up)/z];
  const [lo,hi]=extent(rows.map((q,i)=>px(q,depth[i])),2);
  const status=lo[0]>=0&&lo[1]>=0&&hi[0]<=v.w&&hi[1]<=v.h?'in_frame':
    hi[0]<0||hi[1]<0||lo[0]>v.w||lo[1]>v.h?'outside_frame':'edge_or_outside';
  const dC=vsub(center,v.pos),qC=px(dC,dot(dC,v.forward));
  return {status,pixelBounds:outward([lo,hi]),depthM:[lower(d[0]),upper(d[1])],centerPx:qC.map(round)};
}
const fmtRect=a=>[a.slice(0,2),a.slice(2)];

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('landmarkBounds: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function solve(raw){
    const q=record(raw,need,'scope',['views','marks','depthM','minBaselineM','minAngleDeg','minWitnessAngleDeg','maxSpanM']);
    const {minBaselineM=.15,minAngleDeg=1,minWitnessAngleDeg=.4,maxSpanM=.35}=q,
      depth=list(q.depthM??[.12,160],2,2,need,'axial depth range');
    need(num(depth[0],.05,100)&&num(depth[1],depth[0]+.1,2000)&&num(minBaselineM,.02,30)&&num(minAngleDeg,.1,45)&&
      num(minWitnessAngleDeg,.1,45)&&num(maxSpanM,.005,20),'invalid range, parallax or uncertainty guard');
    const inputs=record(q.views,need,'views',null,8),ids=Object.keys(inputs);
    need(ids.length>=3,'supply 3–8 calibrated views');
    const views=Object.fromEntries(ids.map(k=>[k,camera(inputs[k],need)])),marks=new Map(),seen=new Set();
    function solveOne(raw){
      const o=record(raw,need,'mark',['id','observations']);
      need(isID(o.id)&&!seen.has(o.id),'use distinct mark IDs');seen.add(o.id);
      const used=new Set();
      const obs=list(o.observations,3,7,need,'observations').map(v=>{
        const a=record(v,need,'observation',['view','pixel','errorPx','role']);
        need(isID(a.view)&&Object.hasOwn(views,a.view)&&!used.has(a.view)&&(a.role===undefined||a.role==='fit'||a.role==='witness'),
          'each mark needs distinct named calibrated views and explicit fit/witness roles');
        used.add(a.view);
        const c=views[a.view];
        const [x,y]=list(a.pixel,2,2,need,'pixel');
        const err=typeof a.errorPx==='number'?[a.errorPx,a.errorPx]:list(a.errorPx,2,2,need,'pixel bound');
        need(num(x,0,c.w)&&num(y,0,c.h)&&err.every(v=>num(v,.1,60)),'invalid mark pixel or bounded marking error');
        const [a0,a1]=err;
        return {id:a.view,cam:c,role:a.role??'fit',ray:direction(c,[x,y]),rect:[x-a0,y-a1,x+a0,y+a1]};
      });
      const fit=obs.filter(a=>a.role==='fit'),witness=obs.filter(a=>a.role==='witness');
      need(int(fit.length,2,5)&&int(witness.length,1,2),'use 2–5 fit and 1–2 withheld observations per mark');
      const report=(state,reason,rest={})=>({id:o.id,state,reason,...rest});
      let bestAngle=0,bestBase=0;
      for(let i=0;i<fit.length;i++)for(let j=i+1;j<fit.length;j++){
        const baseline=norm(vsub(fit[i].cam.pos,fit[j].cam.pos));
        if(baseline>=minBaselineM)bestAngle=Math.max(bestAngle,angle(fit[i].ray,fit[j].ray));
        bestBase=Math.max(bestBase,baseline);
      }
      const baseline={largestM:round(bestBase),parallaxDeg:round(bestAngle)};
      if(bestAngle<minAngleDeg)return report('inconclusive','insufficient_fit_parallax',{baseline});
      const origin=fit[0].cam.pos;
      const local=cam=>({...cam,pos:vsub(cam.pos,origin)});
      const planes=fit.flatMap(a=>aperture(local(a.cam),a.rect,depth));
      const vv=vertices(planes);
      if(!vv.length)return report('blocked','fit_pixel_cones_disjoint',{baseline});
      if(!nonplanar(vv))return report('inconclusive','degenerate_fit_volume',{baseline});
      for(const row of fit){
        const c=local(row.cam),zs=vv.map(v=>dot(vsub(v,c.pos),c.forward));
        if(Math.min(...zs)<depth[0]+depthPad||Math.max(...zs)>depth[1]-depthPad)
          return report('inconclusive','touches_depth_guard',{baseline,view:row.id});
      }
      const points=vv.map(v=>vadd(v,origin)),box=extent(points,3),
        center=vmul(vv.reduce(vadd,[0,0,0]),1/vv.length).map((v,j)=>v+origin[j]);
      const spans=vsub(box[1],box[0]);
      const modeled={baseline,box:outward(box),spanM:spans.map(upper),vertexCount:points.length};
      if(Math.max(...spans)>maxSpanM)return report('inconclusive','mark_uncertainty_too_wide',modeled);
      const checks=[];
      let contradict=false,inconclusive=false;
      for(const a of witness){
        const view=a.cam;
        const sep=fit.map(b=>norm(vsub(view.pos,b.cam.pos)));
        const sepMin=Math.min(...sep),delta=vsub(center,view.pos);
        const arc=norm(delta)>1e-9?Math.min(...fit.map(b=>angle(unit(delta),unit(vsub(center,b.cam.pos))))):0;
        if(sepMin<minBaselineM||arc<minWitnessAngleDeg){
          checks.push({view:a.id,status:'not_independent',baselineM:round(sepMin),parallaxDeg:round(arc)});
          inconclusive=true;continue;
        }
        const pr=projection(view,points,center);
        if(!pr.pixelBounds){checks.push({view:a.id,status:pr.status});inconclusive=true;continue;}
        const [lo,hi]=pr.pixelBounds,[L,H]=fmtRect(a.rect),fresh=1e-6;
        const separate=lo.some((v,i)=>v>H[i]+fresh||hi[i]<L[i]-fresh);
        const complete=lo.every((v,i)=>v>=L[i]-fresh&&hi[i]<=H[i]+fresh);
        const status=separate?'disagrees':pr.status!=='in_frame'?'witness_framing_uncertain':
          complete?'contains_entire_fit_hull':'only_partial_overlap';
        if(separate)contradict=true;
        else if(status!=='contains_entire_fit_hull')inconclusive=true;
        checks.push({view:a.id,status,pixelBounds:pr.pixelBounds,observedBounds:fmtRect(a.rect),baselineM:round(sepMin),parallaxDeg:round(arc)});
      }
      const withChecks={...modeled,witnesses:checks};
      if(contradict)return report('blocked','witness_disagrees',withChecks);
      if(inconclusive)return report('inconclusive','witness_not_confirming',withChecks);
      marks.set(o.id,{points,center});
      return report('bounded',null,{...withChecks,point:center.map(round)});
    }
    const rows=list(q.marks,1,6,need,'marks').map(solveOne),accepted=marks.size;
    const v={...meta(),state:accepted===rows.length?'bounded':accepted?'partial':
      rows.every(a=>a.state==='blocked')?'blocked':'inconclusive',accepted,marks:rows};
    if(accepted)originals.set(v,{session:session(),marks});
    return v;
  }
  function model(p){
    const m=p&&originals.get(p);
    need(m&&m.session===session(),'use the original witnessed solve from this script');return m;
  }
  function view(p,raw,ids){
    const m=model(p),c=camera(raw,need);
    const wanted=ids===undefined?[...m.marks.keys()]:list(ids,1,6,need,'mark selection');
    need(new Set(wanted).size===wanted.length&&wanted.every(k=>typeof k==='string'&&m.marks.has(k)),'only select witnessed marks once');
    return {...meta(),state:'predicted',marks:wanted.map(id=>{
      const a=m.marks.get(id);
      return {id,...projection(c,a.points,a.center)};
    })};
  }
  function readVertices(p,id,options={}){
    const m=model(p),a=m.marks.get(id);
    need(a,'unknown or not independently witnessed mark');
    const {offset=0,limit=12}=record(options,need,'page',['offset','limit']);
    need(int(offset,0,a.points.length)&&int(limit,1,24),'invalid vertex page');
    const rows=a.points.slice(offset,offset+limit).map(pt=>pt.map(round));
    return {...meta(),state:'reported',mark:id,vertices:rows,total:a.points.length,
      next:offset+rows.length<a.points.length?offset+rows.length:null};
  }
  return {globals:{landmarkBounds:{solve,view,vertices:readVertices}}};
}
