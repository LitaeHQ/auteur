// An authored virtual thick ribbon with conservative guide and exact native mesh checks.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['scenic spline','3D ribbon','Bezier sweep','transported frame','UV strip','continuous keepout','editable OBJ','offline'];
const sample='const s={name:"ribbon",profile:[[-.12,-.04],[.12,-.04],[.12,.04],[-.12,.04]],up:[0,0,1],segments:[{id:"arc",controls:[[0,0,1],[.5,0,1],[.9,.25,1.15],[1.3,.55,1.3]],roll:[0,40]}],keepOut:[{id:"floor",min:[-1,-1,0],max:[2,2,.75]}]};';
export const api=[
  {name:'splineRibbon.plan',sig:'splineRibbon.plan(spec)',tags,
    returns:'{state,reason?,rings?,mesh?,lengthBoundsM?,keepOut?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: sweep a convex thick scenic ribbon along tangent-continuous 3D cubic guides, with transported frames and authored roll. Conservatively check supplied keep-out boxes between endpoints and independently reject native triangle self-intersections. Editable metric UV OBJ. See docs/spline-ribbon.md.',
    example:sample+'const p=splineRibbon.plan(s);return {state:p.state,rings:p.rings,length:p.lengthBoundsM,keepOut:p.keepOut};'},
  {name:'splineRibbon.ring',sig:'splineRibbon.ring(original,index)',tags,
    returns:'{state,index,centerM,tangent,uAxis,vAxis,rollDeg,segment,t,executed:false,visualConfirmed:null}',
    summary:'Read modeled cross-section orientation and station of a selected native swept ring, not an observed scene pose.',
    example:sample+'return splineRibbon.ring(splineRibbon.plan(s),4);'},
  {name:'splineRibbon.page',sig:'splineRibbon.page(original,{offset=0,length=4608}?)',tags,
    returns:'{state,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Page exact edited UV OBJ bytes. Use tools/export/export-spline-ribbon.mjs for the entire mesh plus a detached ring trace.',
    example:sample+'return splineRibbon.page(splineRibbon.plan(s),{length:128});'},
  {name:'splineRibbon.check',sig:'splineRibbon.check(spec,manifest)',tags,
    returns:'{state,reason?,mesh?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild authored clearance tests, exact native triangle audit and detached asset receipts. Does not certify a real material/structure or live game scene.',
    example:sample+'const p=splineRibbon.plan(s);const v=splineRibbon.check(s,p.manifest);return {state:v.state,mesh:v.mesh};'},
];

const E={source:'authored_bezier_scenic_ribbon',executed:false,visualConfirmed:null,worldClearance:null};
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const within=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const int=(v,a,b)=>Number.isInteger(v)&&within(v,a,b);
const M=256,wire=1_000_000,pad=2e-6;
const clean=v=>v===0?0:v;
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),plus=(a,b)=>a.map((v,k)=>v+b[k]),minus=(a,b)=>a.map((v,k)=>v-b[k]),mul=(a,n)=>a.map(v=>v*n);
const cross=(a,b)=>a.map((_,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const length=a=>Math.hypot(...a), unit=a=>mul(a,1/length(a)),mid=(a,b)=>mul(plus(a,b),.5);
const bounded=(t,lo,hi)=>Math.max(lo,Math.min(hi,t));
const sha=b=>createHash('sha256').update(b).digest('hex');
const canon=x=>Array.isArray(x)?'['+x.map(canon).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
const num=m=>m.toFixed(6).replace(/\.?0+$/,'');
const area2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const cmpId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const same=(a,b)=>a.every((v,k)=>v===b[k]);

export function install({GtaError}){
  const keep=new WeakMap();
  const must=(v,s)=>{if(!v)throw new GtaError('splineRibbon: '+s);};
  const fail=(state,reason,rest={})=>({...E,state,reason,...rest});
  function record(v,allowed,kind){
    must(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))must(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,a,b,kind){
    must(Array.isArray(v)&&!isProxy(v)&&v.length>=a&&v.length<=b,kind+' requires '+a+'..'+b+' rows');
    return Array.from({length:v.length},(_,i)=>{const a=Object.getOwnPropertyDescriptor(v,String(i));must(a&&Object.hasOwn(a,'value'),kind+' must be dense');return a.value;});
  }
  function vec(v,n,lo,hi,kind){
    const a=list(v,n,n,kind);must(a.every(x=>within(x,lo,hi)),kind+' needs bounded finite values');return a.map(clean);
  }
  function read(s){
    record(s,['name','profile','up','segments','keepOut','chordTolM','maxStepM','maxRings','maxPairChecks'],'spec');
    must(id(s.name),'invalid name');
    const up=vec(s.up??[0,0,1],3,-1,1,'initial up');
    must(length(up)>1e-8,'initial up must be nonzero');
    let profile=list(s.profile,3,8,'profile').map(p=>vec(p,2,-2,2,'profile point'));
    if(profile.reduce((r,p,i)=>r+p[0]*profile[(i+1)%profile.length][1]-p[1]*profile[(i+1)%profile.length][0],0)<0)profile.reverse();
    for(let i=0;i<profile.length;i++){
      const n=(i+1)%profile.length;
      must(profile.every((p,j)=>j===i||j===n||area2(profile[i],profile[n],p)>1e-9)&&area2(profile[i],profile[n],[0,0])>1e-9,
        'profile must be strict convex and contain the center strictly inside');
    }
    const root=profile.reduce((a,p,i)=>p[0]<profile[a][0]||p[0]===profile[a][0]&&p[1]<profile[a][1]?i:a,0);
    profile=[...profile.slice(root),...profile.slice(0,root)];
    const segments=list(s.segments,1,8,'segments').map(p=>{
      record(p,['id','controls','roll'],'cubic');
      must(id(p.id),'invalid cubic id');
      const controls=list(p.controls,4,4,'cubic controls').map(v=>vec(v,3,-M,M,'3D control point'));
      must(length(minus(controls[1],controls[0]))>1e-6&&length(minus(controls[3],controls[2]))>1e-6,'both guide endpoint tangents must be nonzero');
      return {id:p.id,controls,roll:vec(p.roll??[0,0],2,-720,720,'roll degrees')};
    });
    must(new Set(segments.map(p=>p.id)).size===segments.length,'duplicate cubic id');
    const keepOut=list(s.keepOut??[],0,16,'keep-out boxes').map(v=>{
      record(v,['id','min','max','clearanceM'],'keep-out');
      const lo=vec(v.min,3,-M,M,'keep-out min'),hi=vec(v.max,3,-M,M,'keep-out max'),clearanceM=v.clearanceM??.02;
      must(id(v.id)&&lo.every((x,k)=>x<hi[k])&&within(clearanceM,0,3),'keep-out needs a positive box and bounded margin');
      return {id:v.id,min:lo,max:hi,clearanceM:clean(clearanceM)};
    }).sort(cmpId);
    must(new Set(keepOut.map(v=>v.id)).size===keepOut.length,'duplicate box id');
    const chordTolM=s.chordTolM??.001,maxStepM=s.maxStepM??.20,maxRings=s.maxRings??144,maxPairChecks=s.maxPairChecks??190000;
    must(within(chordTolM,0.00005,.02)&&within(maxStepM,.015,2)&&int(maxRings,4,256)&&int(maxPairChecks,32,400000),'invalid bounded tolerance, step, ring or pair budget');
    return {name:s.name,profile,up,segments,keepOut,chordTolM,maxStepM,maxRings,maxPairChecks};
  }

  function split(c){
    const a=mid(c[0],c[1]),b=mid(c[1],c[2]),d=mid(c[2],c[3]),m=mid(a,b),n=mid(b,d),p=mid(m,n);
    return [[c[0],a,m,p],[p,n,d,c[3]]];
  }
  function distSegment(x,a,b){
    const d=minus(b,a),dd=dot(d,d);
    return dd?length(minus(x,plus(a,mul(d,bounded(dot(minus(x,a),d)/dd,0,1))))):length(minus(x,a));
  }
  const pointBox=(p,b)=>Math.hypot(...p.map((x,k)=>Math.max(b.min[k]-x,x-b.max[k],0)));
  function segmentBox(a,b,Q){
    const d=minus(b,a),edges=[0,1];
    for(let k=0;k<3;k++)if(d[k]!==0)for(const y of [Q.min[k],Q.max[k]]){
      const t=(y-a[k])/d[k];if(t>0&&t<1)edges.push(t);
    }
    edges.sort((a,b)=>a-b);
    let best=Math.min(pointBox(a,Q),pointBox(b,Q));
    for(let i=1;i<edges.length;i++){
      const lo=edges[i-1],hi=edges[i],t=(lo+hi)/2;
      if(lo===hi)continue;
      let D=0,T=0;
      for(let k=0;k<3;k++){
        const p=a[k]+t*d[k],e=p<Q.min[k]?Q.min[k]:p>Q.max[k]?Q.max[k]:null;
        if(e!==null){D+=d[k]**2;T+=(a[k]-e)*d[k];}
      }
      const root=D?bounded(-T/D,lo,hi):t;
      best=Math.min(best,pointBox(plus(a,mul(d,root)),Q),pointBox(plus(a,mul(d,lo)),Q),pointBox(plus(a,mul(d,hi)),Q));
    }
    return best;
  }
  function derive(s){
    const radius=Math.max(...s.profile.map(p=>length(p))),leaves=[],bounds=new Map(s.keepOut.map(b=>[b.id,null]));
    let problem=null,minLen=0,maxLen=0,maxError=0;
    for(let i=1;i<s.segments.length;i++){
      const a=s.segments[i-1],b=s.segments[i],n=unit(minus(a.controls[3],a.controls[2])),q=unit(minus(b.controls[1],b.controls[0]));
      if(!same(a.controls[3],b.controls[0])||length(minus(n,q))>1e-9||a.roll[1]!==b.roll[0])
        return {state:'blocked',reason:'guide_join_not_continuous',between:[a.id,b.id]};
    }
    function visit(c,from,to,segment,depth){
      if(problem)return;
      const [a,b,d,f]=c,r=minus(f,a),chord=length(r);
      const envelope=Math.max(distSegment(b,a,f),distSegment(d,a,f));
      const [A,B]=split(c);
      // A cubic point is inside the convex hull of its controls. Distance to
      // the chord segment is convex, giving a conservative whole-curve bound.
      const checks=s.keepOut.map(box=>({box,margin:segmentBox(a,f,box)-envelope-radius-box.clearanceM-pad}));
      for(const row of checks)for(const [t,p] of [[from,a],[(from+to)/2,A[3]],[to,f]]){
        if(pointBox(p,row.box)<=row.box.clearanceM+1e-10){
          problem={state:'blocked',reason:'guide_enters_reserved_region',segment:segment.id,t,centerM:p,box:row.box.id};return;
        }
      }
      const controls=[minus(b,a),minus(d,b),minus(f,d)];
      const conic=chord>1e-7&&controls.every(p=>length(p)>1e-10&&dot(p,r)>=.99452*length(p)*chord);
      const need=checks.find(l=>l.margin<=0);
      if(need&&chord<=s.maxStepM/8&&envelope<=Math.min(s.chordTolM,.00025)){
        problem={state:'inconclusive',reason:'clearance_envelope_unproven',segment:segment.id,range:[from,to],box:need.box.id,lowerMarginM:need.margin};return;
      }
      if(!conic||chord>s.maxStepM||envelope>s.chordTolM||Math.abs(segment.roll[1]-segment.roll[0])*(to-from)>10||need){
        if(depth>=18){problem={state:'inconclusive',reason:'adaptive_subdivision_limit',segment:segment.id,range:[from,to]};return;}
        const t=(from+to)/2;
        visit(A,from,t,segment,depth+1);visit(B,t,to,segment,depth+1);return;
      }
      if(leaves.length+2>s.maxRings){problem={state:'inconclusive',reason:'ring_budget',limit:s.maxRings};return;}
      minLen+=chord;maxLen+=length(minus(b,a))+length(minus(d,b))+length(minus(f,d));
      maxError=Math.max(maxError,envelope);
      for(const {box,margin} of checks){const x=bounds.get(box.id);if(!x||margin<x.lowerMarginM)bounds.set(box.id,{id:box.id,clearanceM:box.clearanceM,lowerMarginM:margin,segment:segment.id,range:[from,to]});}
      leaves.push({segment,a,f,from,to,begin:unit(minus(b,a)),end:unit(minus(f,d)),len:chord});
    }
    for(const b of s.segments)visit(b.controls,0,1,b,0);
    if(problem)return problem;
    const start=leaves[0];
    const pins=[{centerM:start.a,tangent:start.begin,t:0,segment:start.segment.id,rollDeg:start.segment.roll[0],distanceM:0}];
    let l=0;
    for(const b of leaves){
      l+=b.len;
      pins.push({centerM:b.f,tangent:b.end,t:b.to,segment:b.segment.id,rollDeg:b.segment.roll[0]+b.to*(b.segment.roll[1]-b.segment.roll[0]),distanceM:l});
    }
    let N=cross(s.up,pins[0].tangent);
    if(length(N)<1e-7)return {state:'blocked',reason:'initial_up_parallel'};
    N=unit(N);
    let before=pins[0].tangent;
    const rings=[];
    for(const p of pins){
      const t=p.tangent,h=cross(before,t),d=dot(before,t);
      if(d<.95)return {state:'inconclusive',reason:'native_transport_turn_unproven',segment:p.segment,t:p.t};
      // Rodrigues/minimal tangent rotation without a world-up reset.
      const rotate=v=>plus(plus(v,cross(h,v)),mul(cross(h,cross(h,v)),1/(1+d)));
      const shifted=rotate(N);N=unit(minus(shifted,mul(t,dot(shifted,t))));
      const B0=cross(t,N),a=p.rollDeg*Math.PI/180;
      const U=plus(mul(N,Math.cos(a)),mul(B0,Math.sin(a))),V=cross(t,U);
      rings.push({...p,uAxis:U,vAxis:V});before=t;
    }
    return {rings,keepOut:[...bounds.values()],profileRadiusM:radius,lengthBoundsM:[minLen,maxLen],maxChordErrorM:maxError};
  }

  const B=BigInt,sg=x=>x<0n?-1n:x>0n?1n:0n;
  const bdot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0n);
  function hp(n,d=1n){return d<0n?{n:n.map(v=>-v),d:-d}:{n,d};}
  const hpEq=(p,q)=>p.n.every((x,k)=>x*q.d===q.n[k]*p.d);
  const tie=(p,q,a,b)=>hp(q.n.map((x,k)=>a*x-b*p.n[k]),a*q.d-b*p.d);
  const orient=(a,b,c,u,v)=>(b[u]-a[u])*(c[v]-a[v])-(b[v]-a[v])*(c[u]-a[u]);
  const bet=(x,a,b)=>a<=x&&x<=b||b<=x&&x<=a;
  function one(p,a,b,u,v){return orient(a,b,p,u,v)===0n&&bet(p[u],a[u],b[u])&&bet(p[v],a[v],b[v]);}
  function lineSection(p,q,C,plane){
    const {u,v}=plane, sign=sg(orient(...C,u,v));
    for(let i=0;i<3;i++){
      const a=C[i],b=C[(i+1)%3],evaluate=x=>sign*((b[u]-a[u])*(x.n[v]-a[v]*x.d)-(b[v]-a[v])*(x.n[u]-a[u]*x.d));
      const x=evaluate(p),y=evaluate(q);
      if(x<0n&&y<0n)return null;
      if(x<0n)p=y===0n?q:tie(p,q,x,y);
      else if(y<0n)q=x===0n?p:tie(p,q,x,y);
    }
    return [p,q];
  }
  function coplanar(C,O,{u,v}){
    let touches=false;
    for(const T of [C,O])for(let i=0;i<3;i++){
      const a=T[i],b=T[(i+1)%3],p=v0=>orient(a,b,v0,u,v);
      const ord=(x,y)=>Number(sg(x-y)),x=C.map(p).sort(ord),y=O.map(p).sort(ord);
      const hi=x[2]<y[2]?x[2]:y[2],lo=x[0]>y[0]?x[0]:y[0];
      if(hi<lo)return null;if(hi===lo)touches=true;
    }
    if(!touches)return {reason:'coplanar_overlapping_faces'};
    const pts=new Map();
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const a=C[i],b=C[(i+1)%3],c=O[j],d=O[(j+1)%3];
      for(const [p,x,y] of [[a,c,d],[b,c,d],[c,a,b],[d,a,b]])if(one(p,x,y,u,v))pts.set(p.join('/'),p);
    }
    const found=[...pts.values()].sort((a,b)=>Number(sg(a[u]-b[u])||sg(a[v]-b[v])));
    return found.length?{contact:[hp(found[0]),hp(found.at(-1))]}:{reason:'coplanar_contact_unresolved'};
  }
  function on3(p,a,b){
    return cross(minus(p.n,a.map(x=>x*p.d)),minus(b,a)).every(x=>x===0n)&&p.n.every((x,k)=>bet(x,a[k]*p.d,b[k]*p.d));
  }
  function intersects(a,b,points){
    const ps=b.p, raw=ps.map(p=>bdot(p,a.n)-a.d);
    if(raw.every(x=>x>0n)||raw.every(x=>x<0n))return null;
    let r;
    if(raw.every(x=>x===0n)){
      const c=coplanar(a.p,ps,a);
      if(c?.reason)return c.reason;r=c?.contact;
    }else{
      const es=[];
      for(let i=0;i<3;i++){
        const j=(i+1)%3,x=raw[i],y=raw[j];
        if(x===0n)es.push(hp(ps[i]));
        else if(x*y<0n)es.push(tie(hp(ps[i]),hp(ps[j]),x,y));
      }
      if(es.length)r=lineSection(es[0],es.at(-1),a.p,a);
    }
    if(!r)return null;
    const sameVertices=a.ids.filter(i=>b.ids.includes(i));
    if(hpEq(...r))return sameVertices.some(i=>hpEq(r[0],hp(points[i])))?null:'unshared_point';
    return sameVertices.length===2&&r.every(p=>on3(p,points[sameVertices[0]],points[sameVertices[1]]))?null:'unshared_crossing';
  }
  function faceBox(ids,points,index){
    const p=ids.map(i=>points[i]),n=cross(minus(p[1],p[0]),minus(p[2],p[0]));
    if(n.every(v=>v===0n))return null;
    const lo=[0,1,2].map(k=>p.reduce((r,x)=>x[k]<r?x[k]:r,p[0][k])),hi=[0,1,2].map(k=>p.reduce((r,x)=>x[k]>r?x[k]:r,p[0][k]));
    const i=n.reduce((r,x,j)=>((x<0n?-x:x)>(n[r]<0n?-n[r]:n[r]))?j:r,0);
    return {ids,p,n,d:bdot(n,p[0]),u:(i+1)%3,v:(i+2)%3,lo,hi,index};
  }
  function audit(raw,faces,s){
    const points=raw.map(p=>p.map(B));
    if(new Set(points.map(p=>p.join('/'))).size!==points.length)return {state:'blocked',reason:'native_vertex_alias'};
    const tris=faces.map((a,i)=>faceBox(a.v,points,i));
    const broken=tris.indexOf(null);if(broken>=0)return {state:'blocked',reason:'native_face_collapsed',triangle:broken};
    const sorted=tris.toSorted((a,b)=>Number(sg(a.lo[0]-b.lo[0]))||a.index-b.index);
    let pairChecks=0;
    for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length;j++){
      const a=sorted[i],b=sorted[j];
      if(b.lo[0]>a.hi[0])break;
      if(b.lo[1]>a.hi[1]||a.lo[1]>b.hi[1]||b.lo[2]>a.hi[2]||a.lo[2]>b.hi[2])continue;
      if(++pairChecks>s.maxPairChecks)return {state:'inconclusive',reason:'native_intersection_budget',limit:s.maxPairChecks};
      const hit=intersects(a,b,points);
      if(hit)return {state:'blocked',reason:'native_self_intersection',kind:hit,triangles:[a.index,b.index]};
    }
    let signed=0n;
    for(const a of tris){const [x,y,z]=a.p;signed+=bdot(x,cross(y,z));}
    if(signed<=0n)return {state:'blocked',reason:'native_mass_nonpositive'};
    const edges=new Map();
    for(const a of tris)for(let k=0;k<3;k++){
      const x=a.ids[k],y=a.ids[(k+1)%3],l=Math.min(x,y)+','+Math.max(x,y);
      const q=edges.get(l)??{n:0,s:0};q.n++;q.s+=x<y?1:-1;edges.set(l,q);
    }
    if([...edges.values()].some(e=>e.n!==2||e.s!==0))return {state:'blocked',reason:'native_mesh_not_oriented'};
    return {pairChecks,edges:edges.size,signedVolumeM3:Number(signed)/(6*wire**3)};
  }

  function mesh(s,r){
    const p=s.profile,N=p.length,M=r.rings.length,verts=[],uv=[],faces=[],P=[0];
    for(let i=0;i<N;i++)P.push(P[i]+length(minus(p[(i+1)%N],p[i])));
    const L=r.lengthBoundsM[0];
    r.rings.forEach(k=>{
      for(const [x,y] of p)verts.push(plus(k.centerM,plus(mul(k.uAxis,x),mul(k.vAxis,y))).map(v=>Math.round(v*wire)));
      for(const len of P)uv.push([len/P[N],k.distanceM/L]);
    });
    const F=(i,j)=>(i*N+j%N),T=(i,j)=>i*(N+1)+j;
    for(let i=0;i<M-1;i++)for(let j=0;j<N;j++){
      const a=F(i,j),b=F(i,j+1),c=F(i+1,j+1),d=F(i+1,j),aa=T(i,j),bb=T(i,j+1),cc=T(i+1,j+1),dd=T(i+1,j);
      faces.push({v:[a,b,c],uv:[aa,bb,cc],rings:[i,i+1]},{v:[a,c,d],uv:[aa,cc,dd],rings:[i,i+1]});
    }
    const xy=[0,1].map(k=>[Math.min(...p.map(q=>q[k])),Math.max(...p.map(q=>q[k]))]);
    for(const [at,flip] of [[0,true],[M-1,false]]){
      const offset=uv.length;
      for(const q of p)uv.push(q.map((v,k)=>(v-xy[k][0])/(xy[k][1]-xy[k][0])));
      for(let j=1;j<N-1;j++){
        const ids=flip?[0,j+1,j]:[0,j,j+1];
        faces.push({v:ids.map(i=>F(at,i)),uv:ids.map(i=>offset+i),rings:[at]});
      }
    }
    const proof=audit(verts,faces,s);
    if(proof.reason){
      const n=proof.triangles??(proof.triangle===undefined?[]:[proof.triangle]);
      return n.length?{...proof,guideSpans:n.map(i=>faces[i].rings.map(ring=>({ring,segment:r.rings[ring].segment,t:r.rings[ring].t,centerM:r.rings[ring].centerM})))}:proof;
    }
    const obj=Buffer.from(['# Auteur authored thick ribbon; metres +Z up','o '+s.name,'s off',
      ...verts.map(v=>'v '+v.map(n=>num(n/wire)).join(' ')),...uv.map(v=>'vt '+v.map(n=>n.toFixed(10)).join(' ')),
      ...faces.map(f=>'f '+f.v.map((v,i)=>(v+1)+'/'+(f.uv[i]+1)).join(' ')),''].join('\n'),'utf8');
    return {obj,stats:{vertices:verts.length,triangles:faces.length,uvCorners:uv.length,...proof}};
  }
  function plan(spec){
    const s=read(spec),r=derive(s);
    if(r.reason){const {state,reason,...rest}=r;return fail(state,reason,rest);}
    const m=mesh(s,r);
    if(m.reason){const {state,reason,...rest}=m;return fail(state,reason,rest);}
    const trace=Buffer.from(JSON.stringify({format:'auteur.spline-ribbon-trace/1',...r,mesh:m.stats,executed:false,visualConfirmed:null},null,2)+'\n');
    const manifest={format:'auteur.spline-ribbon/1',sourceSha256:sha(canon(s)),objSha256:sha(m.obj),objBytes:m.obj.length,traceSha256:sha(trace),traceBytes:trace.length};
    const p={...E,state:'authored',rings:r.rings.length,profileRadiusM:r.profileRadiusM,lengthBoundsM:r.lengthBoundsM,
      maxChordErrorM:r.maxChordErrorM,keepOut:r.keepOut,mesh:m.stats,manifest};
    keep.set(p,{r:r.rings,obj:m.obj,trace});
    return p;
  }
  function ring(p,i){
    const v=keep.get(p)?.r;must(v&&int(i,0,v.length-1),'expected accepted original and valid ring index');
    const n=v[i];
    return {...E,state:'ring',index:i,...n,centerM:[...n.centerM],tangent:[...n.tangent],uAxis:[...n.uAxis],vAxis:[...n.vAxis]};
  }
  function page(p,opts={}){
    record(opts,['offset','length'],'byte options');
    const a=keep.get(p)?.obj,{offset=0,length=4608}=opts;
    must(a&&int(offset,0,a.length)&&int(length,1,4608),'expected accepted original and bounded byte window');
    const d=a.subarray(offset,offset+length);
    return {...E,state:'page',offset,next:offset+d.length<a.length?offset+d.length:null,total:a.length,sha256:sha(a),base64:d.toString('base64')};
  }
  function check(spec,m){
    record(m,['format','sourceSha256','objSha256','objBytes','traceSha256','traceBytes'],'manifest');
    const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    must(m.format==='auteur.spline-ribbon/1'&&[m.sourceSha256,m.objSha256,m.traceSha256].every(hex)&&[m.objBytes,m.traceBytes].every(v=>int(v,1,4_000_000)),'invalid manifest');
    const p=plan(spec);
    if(p.state!=='authored')return p;
    if(canon(m)!==canon(p.manifest))return fail('blocked','manifest_mismatch',{sourceMatches:m.sourceSha256===p.manifest.sourceSha256});
    return {...p,state:'reproduced'};
  }
  return {globals:{splineRibbon:{plan,ring,page,check}},splineRibbonAsset:(p,id)=>{
    const a=keep.get(p),b=id==='obj'?a?.obj:id==='trace'?a?.trace:null;return b?Buffer.from(b):null;
  }};
}
