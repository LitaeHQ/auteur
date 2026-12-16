// Sample-bounded surface layout; no triangle is invented between measured patches.
import {isProxy} from 'node:util/types';

const tags=['surface patch','irregular support','walls','floor plane','surface mount','UV','ray','offline'];
export const api=[{
  name:'surfaceBoard.fit',
  sig:'surfaceBoard.fit({vertices,faces,witnesses,originVertex,outward,rightHint,fitTolM?,witnessTolM?,normalTolDeg?,minSpanM?,minWitnessInsetM?})',
  returns:'{state,frame,maxFitErrorM,faces,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','frame','faces','executed','visualConfirmed'],
  tags,
  summary:'Offline: fit one oriented plane to supplied 3D points and explicit nonoverlapping triangle patches. Require independent interior point+normal witnesses for each supported face, keeping missing/failed faces as holes. No geometry scanning, world collision, inferred connectivity or mounting permission. See docs/surface-board.md.',
  example:'return surfaceBoard.fit({vertices,faces,witnesses,originVertex:"A",outward:[0,-1,0],rightHint:[1,0,0]})',
},{
  name:'surfaceBoard.mount',
  sig:'surfaceBoard.mount(original,[{id,uv,sizeM,yawDeg?,standOffM?},...])',
  returns:'{state,patches,executed:false,visualConfirmed:null,worldClearance:null}',
  required:['state','patches','executed','visualConfirmed'],
  tags,
  summary:'Place authored rectangular UV footprints only if their full area lands on the witnessed triangle union. Report missing area explicitly and supply a reusable world-space frame only for supported mounts. Prediction is not physical support, clearance or attachment.',
  example:'const b=surfaceBoard.fit(spec);return surfaceBoard.mount(b,[{id:"sign",uv:[1,1],sizeM:[.7,.3],standOffM:.03}])',
},{
  name:'surfaceBoard.ray',
  sig:'surfaceBoard.ray(original,{from,to,frontOnly?})',
  returns:'{state,reason?,uv?,point?,distanceM?,faces?,executed:false,visualConfirmed:null}',
  required:['state','executed','visualConfirmed'],
  tags,
  summary:'Intersect a finite line segment with the supplied fitted plane, but only report a predicted hit from independently supported declared face(s). Outside, grazing, rear-side, or unwitnessed is not evidence that the game is clear.',
  example:'const b=surfaceBoard.fit(spec);return surfaceBoard.ray(b,{from:[1,-4,1],to:[1,4,1]})',
}];

const meta=()=>({source:'supplied-fit-and-interior-witness-samples',visualConfirmed:null,worldClearance:null,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='then';
const rad=Math.PI/180,eps=1e-10;
const round=n=>Number(n.toFixed(7));
const lower=n=>Math.floor(n*1e8)/1e8;
const upper=n=>Math.ceil(n*1e8)/1e8;
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const norm=a=>Math.hypot(...a);
const unit=a=>mul(a,1/norm(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const edge=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b))))/rad;

function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&(keys?keys.includes(k):named(k))&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function vec(v,d,cap,need,name) {
  const x=list(v,d,d,need,name);need(x.every(u=>num(u,-cap,cap)),'unbounded '+name);return x;
}
function orient(v,need,name){
  const n=vec(v,3,100,need,name);need(norm(n)>1e-6,'invalid '+name);return unit(n);
}
function eig(A) {
  const V=[[1,0,0],[0,1,0],[0,0,1]];
  for(let n=0;n<40;n++){
    const [p,q]=[[0,1],[0,2],[1,2]].sort(([a,b],[c,d])=>Math.abs(A[c][d])-Math.abs(A[a][b]))[0];
    const aq=A[p][q];
    if(Math.abs(aq)<1e-16*Math.max(1,A[0][0],A[1][1],A[2][2]))break;
    const theta=.5*Math.atan2(2*aq,A[q][q]-A[p][p]),C=Math.cos(theta),S=Math.sin(theta),ap=A[p][p],ar=A[q][q];
    for(let k=0;k<3;k++){
      if(k!==p&&k!==q){
        const ap=A[p][k],aq=A[q][k];
        A[p][k]=A[k][p]=C*ap-S*aq;A[q][k]=A[k][q]=S*ap+C*aq;
      }
      const vp=V[k][p],vq=V[k][q];
      V[k][p]=C*vp-S*vq;V[k][q]=S*vp+C*vq;
    }
    A[p][p]=C*C*ap-2*C*S*aq+S*S*ar;A[q][q]=S*S*ap+2*C*S*aq+C*C*ar;A[p][q]=A[q][p]=0;
  }
  return [0,1,2].map(i=>({value:Math.max(A[i][i],0),axis:V.map(row=>row[i])})).sort((u,v)=>u.value-v.value);
}
function plane(points,originHint,outward,rightHint) {
  const seed=points[0],local=points.map(a=>sub(a,seed)),m=mul(local.reduce(add,[0,0,0]),1/local.length);
  const centered=local.map(q=>sub(q,m));
  const A=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>centered.reduce((n,x)=>n+x[i]*x[j],0)/points.length));
  const ev=eig(A),a=ev[0].axis,N=dot(a,outward)<0?mul(a,-1):a;
  const u0=sub(rightHint,mul(N,dot(rightHint,N)));
  const c=add(m,seed),O=sub(originHint,mul(N,dot(sub(originHint,c),N)));
  const U=norm(u0)<1e-5?null:unit(u0),V=U?cross(N,U):null;
  return {O,U,V,N,minorSpread:Math.sqrt(ev[1].value),fit:points.map(p=>Math.abs(dot(sub(p,O),N)))};
}
const frame=f=>({origin:f.O.map(round),right:f.U.map(round),upInPlane:f.V.map(round),normal:f.N.map(round)});
const uv=(p,f)=>{const a=sub(p,f.O);return [dot(a,f.U),dot(a,f.V)];};
const world=([x,y],z,f)=>add(f.O,add(mul(f.U,x),add(mul(f.V,y),mul(f.N,z))));
function area(poly){let n=0;for(let i=2;i<poly.length;i++)n+=edge(poly[0],poly[i-1],poly[i]);return n*.5;}
function intersect(poly,tri){
  let x=poly;
  for(let k=0;k<3;k++){
    const y=[],a=tri[k],b=tri[(k+1)%3];
    for(let j=0;j<x.length;j++){
      const p=x[j],q=x[(j+1)%x.length],x0=edge(a,b,p),y0=edge(a,b,q);
      const u=Math.abs(x0)<eps?0:x0,v=Math.abs(y0)<eps?0:y0;
      if(u>=0)y.push(p);
      if((u>=0)!==(v>=0))y.push(add(p,mul(sub(q,p),u/(u-v))));
    }
    x=y;
  }
  return x;
}
function inset(q,tri){
  return Math.min(...tri.map((a,i)=>{const b=tri[(i+1)%3];return edge(a,b,q)/norm(sub(b,a));}));
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('surfaceBoard: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function fit(raw){
    const q=rec(raw,['vertices','faces','witnesses','originVertex','outward','rightHint','fitTolM','witnessTolM','normalTolDeg','minSpanM','minWitnessInsetM'],
      11,need,'fit');
    const {fitTolM=.025,witnessTolM=.04,normalTolDeg=12,minSpanM=.12,minWitnessInsetM=.02}=q;
    need(num(fitTolM,.001,.12)&&num(witnessTolM,.001,.2)&&num(normalTolDeg,1,35)&&num(minSpanM,.03,2)&&
      num(minWitnessInsetM,.005,.4),'invalid surface evidence tolerances');
    const vertices=rec(q.vertices,null,32,need,'vertices'),ids=Object.keys(vertices);
    need(ids.length>=3&&named(q.originVertex)&&Object.hasOwn(vertices,q.originVertex),'supply valid vertices and an origin vertex');
    const pts=ids.map(k=>vec(vertices[k],3,100000,need,'fit vertex'));
    need(pts.every((a,i)=>norm(sub(a,pts[0]))<=1200&&pts.slice(0,i).every(b=>norm(sub(a,b))>=.004)),
      'fit vertices too spread out or indistinguishable');
    const points=Object.fromEntries(ids.map((k,i)=>[k,pts[i]])),outward=orient(q.outward,need,'outward hint'),
      rightHint=orient(q.rightHint,need,'right hint');
    const faces=rec(q.faces,null,20,need,'faces'),faceIds=Object.keys(faces);
    need(faceIds.length>=1,'supply an explicit face map');
    const touched=new Set();
    const rows=faceIds.map(k=>{
      const corners=list(faces[k],3,3,need,'face corners');
      need(new Set(corners).size===3&&corners.every(v=>named(v)&&Object.hasOwn(vertices,v)),'invalid or duplicate face vertex');
      corners.forEach(v=>touched.add(v));
      return {id:k,corners,witnesses:[]};
    });
    need(touched.size===ids.length,'unused fit vertices are not surface support');
    const seen=new Set(),witnesses=list(q.witnesses,0,32,need,'witnesses').map(raw=>{
      const w=rec(raw,['id','face','pos','normal'],4,need,'witness');
      need(named(w.id)&&!seen.has(w.id)&&named(w.face)&&Object.hasOwn(faces,w.face),'invalid face or duplicate witness ID');
      seen.add(w.id);
      return {id:w.id,face:w.face,pos:vec(w.pos,3,100000,need,'witness position'),normal:orient(w.normal,need,'witness normal')};
    });
    const F=plane(pts,points[q.originVertex],outward,rightHint),maxFit=Math.max(...F.fit),
      base={...meta(),maxFitErrorM:round(maxFit),spreadM:round(F.minorSpread)};
    if(F.minorSpread<minSpanM||maxFit>fitTolM||!F.U||angle(F.N,outward)>35)
      return {...base,state:'blocked',issues:[F.minorSpread<minSpanM?'indistinct_fit_extent':maxFit>fitTolM?'fit_disagrees':
        !F.U?'right_hint_parallel':'outward_hint_disagrees'],frame:null,faces:[]};
    const uvBy=Object.fromEntries(ids.map(k=>[k,uv(points[k],F)]));
    for(const row of rows){
      row.tri=row.corners.map(a=>uvBy[a]);
      if(area(row.tri)<0)row.tri.reverse();
    }
    const degenerate=rows.find(w=>area(w.tri)<.0001);
    if(degenerate)return {...base,state:'blocked',issues:['degenerate_declared_face'],face:degenerate.id,frame:null,faces:[]};
    let numericalOverlap=0;
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const overlap=area(intersect(rows[i].tri,rows[j].tri));
      if(overlap>1e-10)
        return {...base,state:'blocked',issues:['declared_faces_overlap'],overlap:[rows[i].id,rows[j].id],frame:null,faces:[]};
      numericalOverlap+=Math.max(0,overlap);
    }
    const mapped=Object.fromEntries(rows.map(q=>[q.id,q]));
    for(const w of witnesses){
      const f=mapped[w.face],xy=uv(w.pos,F),i=inset(xy,f.tri),gap=Math.abs(dot(sub(w.pos,F.O),F.N)),
        normalError=angle(w.normal,F.N);
      const bad=i<minWitnessInsetM?'witness_outside_interior':pts.some(v=>norm(sub(v,w.pos))<.01)?'reused_fit_sample':
        witnesses.some(v=>v!==w&&norm(sub(v.pos,w.pos))<.01)?'reused_witness_sample':
        gap>witnessTolM?'witness_height_disagrees':normalError>normalTolDeg?'witness_normal_disagrees':null;
      f.witnesses.push({id:w.id,insetM:round(i),heightErrorM:round(gap),normalErrorDeg:round(normalError),reason:bad});
    }
    const listings=rows.map(f=>{
      const why=!f.witnesses.length?'no_interior_witness':f.witnesses.find(q=>q.reason)?.reason??null;
      return {id:f.id,status:why?'unsupported':'witnessed',reason:why,areaM2:round(area(f.tri)),witnesses:f.witnesses};
    });
    const support=rows.filter((f,i)=>listings[i].status==='witnessed'),result={...base,state:!support.length?'blocked':
      support.length===rows.length?'fitted':'partial',issues:support.length?[]:['no_witnessed_faces'],
      frame:frame(F),faces:listings,supportedAreaM2:round(support.reduce((n,q)=>n+area(q.tri),0))};
    if(support.length)originals.set(result,{F,rows,support,numericalOverlap,session:session()});
    return result;
  }
  function model(p){
    const m=p&&originals.get(p);
    need(m&&m.session===session(),'use the original witnessed board from this script');return m;
  }
  function mount(p,raw){
    const m=model(p),ids=new Set();
    const patches=list(raw,1,6,need,'mounts').map(v=>{
      const a=rec(v,['id','uv','sizeM','yawDeg','standOffM'],5,need,'mount');
      const {id,yawDeg=0,standOffM=0}=a;
      need(named(id)&&!ids.has(id)&&num(yawDeg,-360,360)&&num(standOffM,0,5),'invalid mount label, yaw or stand-off');
      ids.add(id);
      const C=vec(a.uv,2,1200,need,'mount UV'),[W,H]=list(a.sizeM,2,2,need,'mount size');
      need(num(W,.02,60)&&num(H,.02,60),'mount dimensions must be 0.02–60 m');
      const c=Math.cos(yawDeg*rad),s=Math.sin(yawDeg*rad),
        corners=[[-W/2,-H/2],[W/2,-H/2],[W/2,H/2],[-W/2,H/2]].map(([x,y])=>add(C,[c*x-s*y,s*x+c*y]));
      const support=m.support.map(f=>({id:f.id,area:area(intersect(corners,f.tri))})).filter(q=>q.area>eps);
      const all=W*H,known=Math.max(0,Math.min(all,support.reduce((n,q)=>n+q.area,0)-m.numericalOverlap)),
        missing=Math.max(0,all-known),covered=missing<=Math.max(1e-8,all*1e-7);
      const report={id,state:covered?'planned':'unsupported',footprintM2:round(all),coveredM2:lower(known),
        missingM2:upper(missing),faces:support.map(q=>q.id)};
      if(!covered)return {...report,reason:'footprint_not_fully_witnessed'};
      const {F}=m,U=add(mul(F.U,c),mul(F.V,s)),V=add(mul(F.U,-s),mul(F.V,c));
      return {...report,frame:frame({O:world(C,standOffM,F),U,V,N:F.N}),corners:corners.map(uv=>world(uv,standOffM,F).map(round))};
    });
    const good=patches.filter(p=>p.state==='planned').length;
    return {...meta(),state:good===patches.length?'planned':good?'partial':'blocked',patches};
  }
  function ray(p,raw){
    const m=model(p),q=rec(raw,['from','to','frontOnly'],3,need,'ray segment'),
      a=vec(q.from,3,100000,need,'ray start'),b=vec(q.to,3,100000,need,'ray end'),d=sub(b,a),front=q.frontOnly??true;
    need(typeof front==='boolean'&&num(norm(d),.001,3000),'invalid finite ray or front-only flag');
    const v=dot(d,m.F.N),u=dot(sub(m.F.O,a),m.F.N);
    if(Math.abs(v)<eps)return {...meta(),state:'unknown',reason:'parallel_to_fitted_plane'};
    if(front&&v>=0)return {...meta(),state:'unknown',reason:'rear_side_of_fitted_plane'};
    const t=u/v;
    if(t<0||t>1)return {...meta(),state:'unknown',reason:'plane_outside_segment'};
    const hit=add(a,mul(d,t)),xy=uv(hit,m.F),faces=m.support.filter(f=>inset(xy,f.tri)>=-eps).map(f=>f.id);
    if(!faces.length)return {...meta(),state:'unknown',reason:m.rows.some(f=>inset(xy,f.tri)>=-eps)?
      'unwitnessed_patch':'outside_declared_surface',uv:xy.map(round)};
    return {...meta(),state:'predicted',point:hit.map(round),normal:m.F.N.map(round),uv:xy.map(round),
      distanceM:round(t*norm(d)),faces};
  }
  return {globals:{surfaceBoard:{fit,mount,ray}}};
}
