// Geometric visibility through explicitly empty upright apertures. This makes
// no game request, image judgement, material/transmission assumption or action.
const tags=['aperture','doorway','window','distant subject','line of sight','occlusion','offline','camera planning'];
const demo='const b={target:{y:10,min:[-2,0],max:[2,2]},portals:[{id:"near",pos:[0,2,0],min:[-.8,.5],max:[.8,1.5]},{id:"far",pos:[0,6,0],min:[-.8,.5],max:[.8,1.5]}],views:[{id:"center",eye:[0,0,1]},{id:"side",eye:[1.5,0,1]}],details:{face:{min:[-.2,.9],max:[.2,1.2],minFraction:1}}}; ';
export const api=[
  {name:'portalShot.plan',sig:'portalShot.plan({frame?,target,portals,views,details={},blockers={},minFraction=0.1,edgeInsetM=0.02,maxFragments=64})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",recommended,views,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: rank camera marks through ordered finite upright openings. Project each aperture onto the subject plane, enforce physical crossing order, subtract supplied oriented box silhouettes and check required visible details. Geometry only; no camera is moved. See docs/portal-shot.md.',
    example:demo+'return portalShot.plan(b)'},
  {name:'portalShot.check',sig:'portalShot.check(spec,viewId)',tags,
    returns:'{state:"screened"|"blocked"|"inconclusive",fraction,details,fragments,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: inspect the remaining visible polygons of one modeled shot through apertures. Recheck a changed camera, frame, occluder or subject brief rather than reusing a stale report.',
    example:demo+'return portalShot.check(b,"center")'},
];

const rad=Math.PI/180,EPS=1e-8,NEAR=.02;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const dict=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const nameOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const side=(p,a,b)=>cross(sub(b,a),sub(p,a));
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const rect=({min,max})=>[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]];
const area=p=>Math.abs(p.reduce((a,x,i)=>a+cross(sub(x,p[0]),sub(p[(i+1)%p.length],p[0])),0))/2;
const total=ps=>ps.reduce((a,p)=>a+area(p),0);
const pieceOk=p=>p.length>=3&&area(p)>EPS;
function half(poly,f){
  const out=[];
  if(!poly.length)return out;
  let a=poly.at(-1),d=f(a);
  for(const b of poly){
    const e=f(b);
    if((d>=0)!==(e>=0)){
      const t=d/(d-e);
      out.push(a.map((x,i)=>x+t*(b[i]-x)));
    }
    if(e>=0)out.push(b);
    a=b;d=e;
  }
  return out;
}
function intersect(a,b){
  for(const [i,p] of b.entries()){
    if(!a.length)break;
    a=half(a,q=>side(q,p,b[(i+1)%b.length]));
  }
  return a;
}
function exclude(a,b){
  const out=[];
  for(const [i,p] of b.entries()){
    if(!pieceOk(a))break;
    const edge=q=>side(q,p,b[(i+1)%b.length]);
    const cut=half(a,q=>-edge(q));
    if(pieceOk(cut))out.push(cut);
    a=half(a,edge);
  }
  return out;
}
function hull(points){
  function sideHull(list){
    const out=[];
    for(const p of list){
      while(out.length>=2&&side(p,out.at(-2),out.at(-1))<=EPS)out.pop();
      out.push(p);
    }
    return out.slice(0,-1);
  }
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return sideHull(points).concat(sideHull(points.reverse()));
}
function project(p,eye,Y){
  const a=(Y-eye[1])/(p[1]-eye[1]);
  return [eye[0]+(p[0]-eye[0])*a,eye[2]+(p[2]-eye[2])*a];
}
function world(p,frame){
  return [...add(frame.pos,spin(p,frame.yawDeg)),frame.pos[2]+p[2]];
}
const fraction=(value,denom)=>Math.max(0,Math.min(1,value/denom));

export function install({GtaError}) {
  const need=(valid,message)=>{if(!valid)throw new GtaError('portalShot: '+message);};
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
  function box(o,n,what){
    const min=vec(o.min,n,500,what+' min'),max=vec(o.max,n,500,what+' max');
    need(min.every((v,i)=>max[i]-v>=.001),'degenerate '+what);
    return {min,max};
  }
  function names(o,max,what){
    need(dict(o),what+' needs a named map');
    const pairs=Object.entries(o),keys=pairs.map(([k])=>k.toLowerCase());
    need(pairs.length<=max&&new Set(keys).size===keys.length&&pairs.every(([k])=>nameOK(k)),
      what+' needs at most '+max+' distinct names');
    return pairs;
  }
  function list(o,min,max,what){
    need(Array.isArray(o)&&o.length>=min&&o.length<=max,what+' needs '+min+'–'+max+' entries');
    const ids=[...o].map(v=>v?.id);
    need(ids.every(nameOK)&&new Set(ids.map(x=>x.toLowerCase())).size===ids.length,what+' needs distinct IDs');
    return [...o];
  }
  function yaw(value,what){return num(value===undefined?0:value,-360,360,what+' yawDeg');}
  function parse(spec){
    fields(spec,['frame','target','portals','views','details','blockers','minFraction','edgeInsetM','maxFragments'],'brief');
    const {frame={pos:[0,0,0]},target,portals,views,details={},blockers={},minFraction=.1,edgeInsetM=.02,maxFragments=64}=spec;
    fields(frame,['pos','yawDeg'],'frame');
    const o={pos:vec(frame.pos,3,98500,'world frame'),yawDeg:yaw(frame.yawDeg,'frame')};
    fields(target,['y','min','max'],'target');
    const Y=num(target.y,-500,500,'target y'),T=box(target,2,'target rectangle');
    num(minFraction,.0001,1,'minFraction');num(edgeInsetM,0,5,'edgeInsetM');
    need(Number.isInteger(maxFragments)&&maxFragments>=1&&maxFragments<=128,'maxFragments must be an integer 1–128');
    const ordered=list(portals,1,8,'portals').map(p=>{
      fields(p,['id','pos','yawDeg','min','max'],p.id);
      const c=vec(p.pos,3,500,p.id+' pos'),a=yaw(p.yawDeg,p.id),b=box(p,2,p.id);
      const inset={min:b.min.map(v=>v+edgeInsetM),max:b.max.map(v=>v-edgeInsetM)};
      need(inset.min.every((v,i)=>inset.max[i]-v>=.001),p.id+' too small after edge inset');
      const corners=rect(inset).map(([x,z])=>[...add(c,spin([x,0],a)),c[2]+z]);
      return {id:p.id,c,corners,normal:spin([0,1],a)};
    });
    const eyes=list(views,1,24,'views').map(v=>{
      fields(v,['id','eye'],v.id);
      return {id:v.id,eye:vec(v.eye,3,500,v.id+' eye')};
    });
    const regions=names(details,8,'details').map(([id,d])=>{
      fields(d,['min','max','minFraction'],id);
      const b=box(d,2,id);
      need(b.min.every((v,i)=>v>=T.min[i]&&b.max[i]<=T.max[i]),id+' outside subject rectangle');
      const p=rect(b);
      return {id,p,area:area(p),min:num(d.minFraction===undefined?1:d.minFraction,.0001,1,id+' minFraction')};
    });
    const opaque=names(blockers,16,'blockers').map(([id,b])=>{
      fields(b,['pos','yawDeg','min','max'],id);
      const c=vec(b.pos,3,500,id+' pos'),a=yaw(b.yawDeg,id),bounds=box(b,3,id);
      const xy=rect(bounds).map(p=>add(c,spin(p,a)));
      return {id,xy,z:[c[2]+bounds.min[2],c[2]+bounds.max[2]],
        minY:Math.min(...xy.map(p=>p[1])),maxY:Math.max(...xy.map(p=>p[1]))};
    });
    return {o,Y,T,ordered,eyes,regions,opaque,minFraction,maxFragments};
  }

  function shot(q,{id,eye}){
    const centre=[(q.T.min[0]+q.T.max[0])/2,q.Y,(q.T.min[1]+q.T.max[1])/2];
    const output={...evidence,id,eyeWorld:world(eye,q.o),targetCentreWorld:world(centre,q.o),
      targetPlaneY:q.Y,apertures:[],occluders:[],orderTrimmedM2:0};
    const stop=(state,first)=>({...output,state,first,fraction:null,details:[],fragments:null});
    if(q.Y-eye[1]<=NEAR)return stop('blocked',{kind:'targetBehindOrNear'});
    let window=rect(q.T);
    const ratios=[];
    for(const p of q.ordered){
      if(p.corners.some(c=>c[1]-eye[1]<=NEAR||q.Y-c[1]<=NEAR))
        return stop('inconclusive',{kind:'apertureNotBetweenReferencePlanes',portal:p.id});
      const A=dot(p.normal,sub(p.c,eye));
      if(Math.abs(A)<=EPS)return stop('inconclusive',{kind:'eyeCoplanar',portal:p.id});
      const poly=hull(p.corners.map(c=>project(c,eye,q.Y)));
      if(!pieceOk(poly))return stop('blocked',{kind:'edgeOn',portal:p.id});
      window=intersect(window,poly);
      output.apertures.push({id:p.id,remainingM2:area(window)});
      if(!pieceOk(window))return stop('blocked',{kind:'apertureMiss',portal:p.id});
      ratios.push({id:p.id,value:([x])=>dot(p.normal,[x-eye[0],q.Y-eye[1]])/A});
    }
    for(const [i,r] of ratios.slice(1).entries()){
      // If point t is on the target plane, a ray crosses a portal at
      // lambda=A/D. Adjacent lambda ordering is the linear half-plane
      // D_previous/A_previous > D_next/A_next over the common window.
      const prev=ratios[i],before=area(window);
      window=half(window,p=>prev.value(p)-r.value(p)-EPS);
      output.orderTrimmedM2+=Math.max(0,before-area(window));
      if(!pieceOk(window))return stop('blocked',{kind:'crossingOrder',first:prev.id,next:r.id});
    }
    let fragments=[window];
    const targetArea=area(rect(q.T));
    for(const b of q.opaque){
      if(!fragments.length)break;
      if(b.maxY<=eye[1]+EPS||b.minY>=q.Y-EPS)continue;
      // Ignoring the tiny foreground region here can manufacture a view
      // where projection is singular. Report insufficient input instead.
      if(b.minY<=eye[1]+NEAR)return stop('inconclusive',{kind:'occluderCrossesNearPlane',occluder:b.id});
      const before=total(fragments);
      const clipped=half(b.xy,p=>q.Y-p[1]);
      if(!pieceOk(clipped))continue;
      const silhouette=hull(clipped.flatMap(p=>b.z.map(z=>project([...p,z],eye,q.Y))));
      if(!pieceOk(silhouette))continue;
      fragments=fragments.flatMap(p=>exclude(p,silhouette));
      const removedM2=Math.max(0,before-total(fragments));
      if(removedM2>EPS)output.occluders.push({id:b.id,removedM2});
      if(fragments.length>q.maxFragments)return stop('inconclusive',{kind:'fragmentLimit',occluder:b.id});
    }
    const visibleM2=total(fragments),cover=fraction(visibleM2,targetArea);
    const details=q.regions.map(r=>{
      const have=fraction(fragments.reduce((a,p)=>a+area(intersect(p,r.p)),0),r.area);
      return {id:r.id,fraction:have,required:r.min,met:have>=r.min-EPS};
    });
    const missed=details.find(r=>!r.met),ok=cover>=q.minFraction-EPS&&!missed;
    return {...output,state:ok?'screened':'blocked',
      first:ok?null:cover<q.minFraction-EPS?{kind:'targetCoverage',required:q.minFraction}:{kind:'detailCoverage',detail:missed.id},
      fraction:cover,visibleM2,targetAreaM2:targetArea,details,fragments};
  }

  return {globals:{portalShot:{
    check:(spec,id)=>{const q=parse(spec),v=q.eyes.find(v=>v.id===id);need(v,'unknown view ID');return shot(q,v);},
    plan:spec=>{
      const q=parse(spec),views=q.eyes.map(v=>shot(q,v));
      const ranked=views.filter(v=>v.state==='screened').sort((a,b)=>b.fraction-a.fraction);
      const recommendation=ranked[0];
      // Retain full geometry only once. The result remains usable below the
      // MCP text limit for the usual ranked shortlist.
      return {...evidence,state:recommendation?'planned':views.some(v=>v.state==='inconclusive')?'inconclusive':'blocked',
        recommended:recommendation?{id:recommendation.id,fraction:recommendation.fraction,eyeWorld:recommendation.eyeWorld,
          targetCentreWorld:recommendation.targetCentreWorld}:null,
        detail:recommendation??null,viewCount:views.length,
        views:views.map(v=>({id:v.id,state:v.state,fraction:v.fraction,first:v.first,
          detailMisses:v.details.filter(r=>!r.met).map(r=>r.id)}))};
    },
  }}};
}
