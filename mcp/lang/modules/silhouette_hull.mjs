// Conservative fictional envelope from supplied convex silhouette outlines.
// It cannot recover concavities, hidden surfaces, real geometry or identity.
const tags=['silhouette hull','multiple calibrated views','outer envelope','proxy footprint','offline','previsualization'];
const demo='const outline=[[444.444444,444.444444],[555.555556,444.444444],[555.555556,555.555556],[444.444444,555.555556]]; const s={bounds:{min:[-2,-2,-1],max:[2,2,3]},views:[{id:"front",role:"fit",pos:[0,-5,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:outline},{id:"right",role:"fit",pos:[5,0,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:outline},{id:"left",role:"check",pos:[-5,0,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:outline}]}; ';
export const api=[
  {name:'silhouetteHull.plan',sig:'silhouetteHull.plan({bounds,views,marginPx=0,minBaselineM=0.25,minAngleDeg=5,minCoverage=0.95,minIoU=0.6})',
    tags,returns:'{state:"screened"|"blocked"|"inconclusive",envelope,volumeM3,priorLimited,checks,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: intersect calibrated perspective silhouette cones inside a supplied virtual stage bound, then project the convex outer envelope into views withheld from fitting. Report area coverage, overreach and prior-limited faces. No images, matching vertices, game requests or reconstructed real mesh.',
    example:demo+'return silhouetteHull.plan(s)'},
  {name:'silhouetteHull.mesh',sig:'silhouetteHull.mesh(originalPlan,{start=0,limit=24}={})',
    tags,returns:'{state:"outer-envelope",vertices,triangles,next,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: inspect indexed outer-hull vertices and a page of outward triangular faces from an original in-session plan. This is the convex envelope, not detailed object geometry or a texture.',
    example:demo+'const p=silhouetteHull.plan(s); return silhouetteHull.mesh(p,{limit:6})'},
  {name:'silhouetteHull.box',sig:'silhouetteHull.box(originalPlan,{paddingM=0.02}={})',
    tags,returns:'{state:"placeholder",spec,priorLimited,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: make a setLayout placeholder from an independently screened hull. The untextured box reserves an authored shape estimate, not live collision or a model that can be spawned.',
    example:demo+'const p=silhouetteHull.plan(s); return silhouetteHull.box(p)'},
];

const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const rad=Math.PI/180,EPS=1e-8,UNIQUE=5e-7,MAX_VERTICES=192;
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const ident=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const norm=p=>Math.hypot(...p);
const unit=p=>mul(p,1/norm(p));
const c3=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const c2=(a,b)=>a[0]*b[1]-a[1]*b[0];
const edge=(p,a,b)=>c2(sub(b,a),sub(p,a));
const centre=p=>mul(p.reduce((a,b)=>add(a,b)),1/p.length);
const area=p=>Math.abs(p.reduce((n,a,i)=>n+c2(sub(a,p[0]),sub(p[(i+1)%p.length],p[0])),0))/2;
const faceArea=p=>p.length<3?0:p.slice(1,-1).reduce((n,a,i)=>n+norm(c3(sub(a,p[0]),sub(p[i+2],p[0])))/2,0);
const samePoint=(a,b)=>norm(sub(a,b))<=UNIQUE;

function unique(p){
  const out=[];
  for(const x of p)if(!out.some(y=>samePoint(x,y)))out.push(x);
  return out;
}
function clip(poly,fn,tolerance=0,touch){
  const out=[];
  if(!poly.length)return out;
  let a=poly.at(-1),d=fn(a);
  for(const b of poly){
    const e=fn(b);
    if((d>=-tolerance)!==(e>=-tolerance)){
      const f=Math.max(0,Math.min(1,d/(d-e)));
      const v=a.map((x,i)=>x+f*(b[i]-x));
      out.push(v);touch?.push(v);
    }
    if(e>=-tolerance)out.push(b);
    a=b;d=e;
  }
  return out;
}
function intersect(a,b){
  for(const [i,p] of b.entries()){
    if(!a.length)break;
    a=clip(a,q=>edge(q,p,b[(i+1)%b.length]));
  }
  return a;
}
function hull(points){
  function sideHull(list){
    const out=[];
    for(const p of list){
      while(out.length>=2&&edge(p,out.at(-2),out.at(-1))<=EPS)out.pop();
      out.push(p);
    }
    return out.slice(0,-1);
  }
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return sideHull(points).concat(sideHull(points.reverse()));
}
function boundsFaces({min:[a,b,c],max:[x,y,z]}){
  return [
    {owner:'xMin',prior:0,p:[[a,b,c],[a,y,c],[a,y,z],[a,b,z]]},
    {owner:'xMax',prior:1,p:[[x,b,c],[x,b,z],[x,y,z],[x,y,c]]},
    {owner:'yMin',prior:0,p:[[a,b,c],[a,b,z],[x,b,z],[x,b,c]]},
    {owner:'yMax',prior:1,p:[[a,y,c],[x,y,c],[x,y,z],[a,y,z]]},
    {owner:'zMin',prior:0,p:[[a,b,c],[x,b,c],[x,y,c],[a,y,c]]},
    {owner:'zMax',prior:1,p:[[a,b,z],[a,y,z],[x,y,z],[x,b,z]]},
  ];
}
function capFace(points,normal){
  const p=unique(points);
  if(p.length<3)return [];
  const c=centre(p),q=Math.abs(normal[0])<.7?[1,0,0]:[0,1,0];
  const u=unit(c3(normal,q)),v=c3(normal,u);
  return p.sort((a,b)=>{
    const x=sub(a,c),y=sub(b,c);
    return Math.atan2(dot(x,v),dot(x,u))-Math.atan2(dot(y,v),dot(y,u));
  });
}
function cut(faces,{origin,normal,owner,near=false}){
  const hits=[],kept=[];
  for(const f of faces){
    const p=unique(clip(f.p,v=>dot(normal,sub(v,origin)),EPS,hits));
    if(p.length>=3&&faceArea(p)>EPS)kept.push({...f,p});
  }
  const cap=capFace(hits,normal);
  if(cap.length>=3&&faceArea(cap)>EPS)kept.push({owner,p:cap,...(near?{near:true}:{})});
  return kept;
}

export function install({GtaError}) {
  const need=(valid,message)=>{if(!valid)throw new GtaError('silhouetteHull: '+message);};
  const plans=new WeakMap();
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function vec(v,n,cap,what){
    need(Array.isArray(v)&&v.length===n,what+' needs '+n+' coordinates');
    return [...v].map(x=>num(x,-cap,cap,what));
  }
  function parse(doc){
    fields(doc,['bounds','views','marginPx','minBaselineM','minAngleDeg','minCoverage','minIoU'],'brief');
    const {bounds,views,marginPx=0,minBaselineM=.25,minAngleDeg=5,minCoverage=.95,minIoU=.6}=doc;
    fields(bounds,['min','max'],'bounds');
    const min=vec(bounds.min,3,200,'bounds min'),max=vec(bounds.max,3,200,'bounds max');
    need(min.every((v,i)=>max[i]-v>=.01),'bounds needs a nondegenerate virtual stage volume');
    const opts={marginPx:num(marginPx,0,50,'marginPx'),minBaselineM:num(minBaselineM,.01,100,'minBaselineM'),
      minAngleDeg:num(minAngleDeg,.1,80,'minAngleDeg'),minCoverage:num(minCoverage,.5,1,'minCoverage'),minIoU:num(minIoU,.01,1,'minIoU')};
    need(Array.isArray(views)&&views.length>=3&&views.length<=8,'use 3–8 calibrated views with separate fit/check roles');
    const seen=new Set(),parsed=[...views].map(v=>{
      fields(v,['id','role','pos','target','up','fov','size','silhouette','nearM'],'view');
      need(ident(v.id)&&!seen.has(v.id.toLowerCase()),'view IDs must be unique');
      seen.add(v.id.toLowerCase());
      need(['fit','check'].includes(v.role),v.id+' role must be fit or check');
      const pos=vec(v.pos,3,200,v.id+' eye'),target=vec(v.target,3,200,v.id+' target'),up=vec(v.up===undefined?[0,0,1]:v.up,3,1,v.id+' up');
      const sight=sub(target,pos);
      need(norm(sight)>.02&&norm(up)>.01,v.id+' invalid aim');
      const forward=unit(sight),side=c3(forward,up);
      need(norm(side)>.01,v.id+' up and aim are parallel');
      const right=unit(side),vertical=c3(right,forward);
      const tan=Math.tan(num(v.fov,10,140,v.id+' vertical FOV')*rad/2);
      const scaled=vec(v.size,2,8192,v.id+' image size');
      need(scaled.every(x=>Number.isInteger(x)&&x>=32),v.id+' requires integer image dimensions 32–8192');
      const [W,H]=scaled,b=H/(2*tan),a=b; // square pixels; use vertical FOV
      const nearM=num(v.nearM===undefined?.04:v.nearM,.01,2,v.id+' nearM');
      need(Array.isArray(v.silhouette)&&v.silhouette.length>=3&&v.silhouette.length<=12,v.id+' needs 3–12 contour points');
      let poly=[...v.silhouette].map(p=>vec(p,2,8192,v.id+' pixel'));
      need(poly.every(p=>p[0]>=1&&p[0]<=W-1&&p[1]>=1&&p[1]<=H-1),v.id+' silhouette must not touch the frame boundary');
      if(edge(poly[2],poly[0],poly[1])<0)poly=poly.reverse();
      need(area(poly)>=1&&poly.every((x,i)=>{
        const y=poly[(i+1)%poly.length],z=poly[(i+2)%poly.length];
        return edge(z,x,y)>EPS&&poly.every(p=>edge(p,x,y)>=-EPS);
      }),v.id+' silhouette must be strictly convex and ordered');
      return {id:v.id,role:v.role,pos,forward,right,vertical,W,H,a,b,nearM,poly,area:area(poly)};
    });
    const fit=parsed.filter(v=>v.role==='fit'),check=parsed.filter(v=>v.role==='check');
    need(fit.length>=2&&check.length>=1,'need at least two fit views and one withheld check');
    return {bounds:{min,max},fit,check,...opts};
  }

  function constraints(v,margin){
    const out=[{owner:v.id,origin:add(v.pos,mul(v.forward,v.nearM)),normal:v.forward,near:true}];
    for(const [i,p] of v.poly.entries()){
      const q=v.poly[(i+1)%v.poly.length],d=sub(q,p),l=norm(d),n=[-d[1]/l,d[0]/l];
      const k=n[0]*(v.W/2-p[0])+n[1]*(v.H/2-p[1])+margin;
      const normal=unit(add(add(mul(v.right,n[0]*v.a),mul(v.vertical,-n[1]*v.b)),mul(v.forward,k)));
      out.push({origin:v.pos,normal,owner:v.id});
    }
    return out;
  }
  function examine(v,points,q){
    const nearestFitM=Math.min(...q.fit.map(f=>norm(sub(v.pos,f.pos))));
    if(nearestFitM<q.minBaselineM-EPS)
      return {id:v.id,state:'inconclusive',reason:'withheldReusesFitView',nearestFitM};
    const projected=[];
    for(const p of points){
      const offset=sub(p,v.pos),d=dot(offset,v.forward);
      if(d<v.nearM||!Number.isFinite(d))return {id:v.id,state:'inconclusive',reason:'withheldNearPlane'};
      projected.push([v.W/2+v.a*dot(offset,v.right)/d,v.H/2-v.b*dot(offset,v.vertical)/d]);
    }
    const p=hull(projected);
    if(p.length<3||area(p)<=EPS)return {id:v.id,state:'inconclusive',reason:'withheldEdgeOn'};
    const a=area(p),overlap=area(intersect(p,v.poly));
    const coverage=Math.min(1,overlap/v.area),iou=Math.min(1,overlap/(v.area+a-overlap));
    const inFrame=p.every(([x,y])=>x>=-EPS&&x<=v.W+EPS&&y>=-EPS&&y<=v.H+EPS);
    const ok=inFrame&&coverage>=q.minCoverage-EPS&&iou>=q.minIoU-EPS;
    return {id:v.id,state:ok?'checked':'contradicted',coverage,iou,nearestFitM,predictedAreaPx2:a,
      observedAreaPx2:v.area,inFrame,...(!ok?{reason:!inFrame?'withheldOffFrame':coverage<q.minCoverage-EPS?
        'withheldMissingSilhouette':'withheldOverreach'}:{})};
  }

  function plan(doc){
    const q=parse(doc);
    let faces=boundsFaces(q.bounds);
    const rows=[];
    const fail=(state,reason,extra={})=>({...evidence,state,reason,envelope:null,volumeM3:null,checks:[],fits:rows,...extra});
    for(const v of q.fit){
      for(const plane of constraints(v,q.marginPx)){
        faces=cut(faces,plane);
        if(!faces.length)return fail('blocked','inconsistentFit',{failedView:v.id});
      }
      const n=unique(faces.flatMap(f=>f.p)).length;
      rows.push({id:v.id,faces:faces.length,vertices:n});
      if(n>MAX_VERTICES)return fail('inconclusive','meshBudget');
      if(n<4)return fail('inconclusive','degenerateEnvelope');
    }
    const vertices=unique(faces.flatMap(f=>f.p)),middle=centre(vertices);
    let baseline=0,parallax=0,eligible=false;
    for(const [i,a] of q.fit.entries())for(const b of q.fit.slice(i+1)){
      const x=sub(a.pos,middle),y=sub(b.pos,middle);
      const span=norm(sub(a.pos,b.pos));
      if(norm(x)<.01||norm(y)<.01)continue;
      const angle=Math.atan2(norm(c3(x,y)),Math.abs(dot(x,y)))/rad;
      baseline=Math.max(baseline,span);parallax=Math.max(parallax,angle);
      if(span>=q.minBaselineM-EPS&&angle>=q.minAngleDeg-EPS)eligible=true;
    }
    if(!eligible)return fail('inconclusive','weakFitGeometry',{baselineM:baseline,parallaxDeg:parallax});
    const triangles=[];
    let volumeM3=0;
    for(const f of faces)for(let i=1;i<f.p.length-1;i++){
      const p=[f.p[0],f.p[i],f.p[i+1]],a=sub(p[0],middle),b=sub(p[1],middle),c=sub(p[2],middle);
      const sign=dot(a,c3(b,c));
      if(Math.abs(sign)<=EPS*EPS)continue;
      volumeM3+=Math.abs(sign)/6;
      if(sign<0)[p[1],p[2]]=[p[2],p[1]];
      const ix=p.map(point=>vertices.findIndex(x=>samePoint(x,point)));
      if(new Set(ix).size===3)triangles.push({i:ix,face:f.owner,
        ...(f.prior===undefined?{}:{prior:true}),...(f.near?{near:true}:{})});
    }
    if(volumeM3<=EPS||triangles.length<4)return fail('inconclusive','degenerateEnvelope');
    const envelope={min:[0,1,2].map(i=>Math.min(...vertices.map(v=>v[i]))),
      max:[0,1,2].map(i=>Math.max(...vertices.map(v=>v[i])))};
    const checks=q.check.map(v=>examine(v,vertices,q)),ok=checks.every(v=>v.state==='checked');
    const priorLimited=faces.filter(f=>f.prior!==undefined).map(f=>f.owner);
    const nearLimited=[...new Set(faces.filter(f=>f.near).map(f=>f.owner))];
    const state=ok?'screened':checks.some(v=>v.state==='contradicted')?'blocked':'inconclusive';
    const report={...evidence,state,reason:ok?null:'withheldView',envelope,volumeM3,priorLimited,nearLimited,
      baselineM:baseline,parallaxDeg:parallax,checks,fits:rows,vertexCount:vertices.length,triangleCount:triangles.length};
    plans.set(report,{vertices,triangles,envelope,priorLimited,nearLimited,state});
    return report;
  }

  function stored(o){const p=plans.get(o);need(p,'use an original in-session silhouette hull');return p;}
  function mesh(o,opts={}){
    const p=stored(o);fields(opts,['start','limit'],'mesh page');
    const {start=0,limit=24}=opts;
    need(Number.isInteger(start)&&start>=0&&Number.isInteger(limit)&&limit>=1&&limit<=64,'invalid mesh page');
    return {...evidence,state:'outer-envelope',screened:p.state==='screened',vertices:structuredClone(p.vertices),
      triangles:structuredClone(p.triangles.slice(start,start+limit)),next:start+limit<p.triangles.length?start+limit:null};
  }
  function box(o,opts={}){
    fields(opts,['paddingM'],'box options');
    const p=stored(o),pad=num(opts.paddingM===undefined?.02:opts.paddingM,0,2,'paddingM');
    need(p.state==='screened','withheld view did not screen the hull');
    const {min,max}=p.envelope;
    need(min.every((v,i)=>max[i]-v+2*pad>=.001),'draft box has degenerate local extent');
    const pos=min.map((v,i)=>(v+max[i])/2);
    return {...evidence,state:'placeholder',priorLimited:[...p.priorLimited],nearLimited:[...p.nearLimited],spec:{
      anchors:{hull:{pos}},
      assets:{envelope:{source:'placeholder',label:'Supplied convex silhouette envelope',
        box:{min:min.map((v,i)=>v-pos[i]-pad),max:max.map((v,i)=>v-pos[i]+pad)}}},
      props:{proxy:{asset:'envelope',anchor:'hull',offset:[0,0,0]}}}};
  }
  return {globals:{silhouetteHull:{plan,mesh,box}}};
}
