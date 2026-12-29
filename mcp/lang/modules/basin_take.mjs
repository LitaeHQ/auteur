// Static authored pool geometry. No live water, flow physics, asset mining or game calls.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['virtual pool','water height','basin capacity','spill saddle','watertight OBJ','waterline','offline'];
const sample='const terrain={name:"pool",originMm:[0,0],stepMm:[1000,1000],seed:[1,1],heightsMm:[[800,800,800],[800,0,800],[800,800,800]]};const spec={terrain,clock:{num:24,den:1},shots:[{frame:0,volumeMl:0},{frame:24,volumeMl:5000,toleranceMl:500}]};';
export const api=[
  {name:'basinTake.measure',sig:'basinTake.measure(terrain,levelsMm)',tags,
    returns:'{state,spillAtMm,maxLevelMm,levels,executed:false,visualConfirmed:null}',
    summary:'Offline: compute exact volume in the connected depression at requested integer levels, the one-sided spill limit just above each, and reachability to the authored boundary. No inferred water transfer or real-world hydrology. See docs/basin-take.md.',
    example:sample+'return basinTake.measure(terrain,[0,100,200,600]);'},
  {name:'basinTake.plan',sig:'basinTake.plan({terrain,clock,shots,witnesses?})',tags,
    returns:'{state,reason?,shots?,witnesses?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: invert bounded volume targets into integer waterlines and output watertight editable liquid proxy meshes at named native frames. Refuse an outside leak, requested spill-jump volume, unsupported rounding, weak mesh topology or disagreed point. Frames are discrete; no flow between them.',
    example:sample+'const p=basinTake.plan(spec);return {state:p.state,shots:p.shots,manifest:p.manifest};'},
  {name:'basinTake.page',sig:'basinTake.page(original,{frame,offset=0,length=4608})',tags,
    returns:'{state,frame,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Read exact OBJ windows of a wet authored frame; concatenate decoded windows and verify the digest. For complete local files use tools/export/export-basin-take.mjs.',
    example:sample+'const p=basinTake.plan(spec);return basinTake.page(p,{frame:24,length:96});'},
  {name:'basinTake.check',sig:'basinTake.check(spec,manifest)',tags,
    returns:'{state,reason?,shots?,witnesses?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Independently rebuild the authored volume snapshots and compare the detached source, native frame clock and asset digests. No runtime or visual confirmation.',
    example:sample+'const p=basinTake.plan(spec);return basinTake.check(spec,p.manifest);'},
];

const E={source:'authored_heightfield_basin',executed:false,visualConfirmed:null,worldClearance:null,fluidDynamics:null};
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(x);
const lint=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
const lmax=100_000, xymax=1_000_000, vmax=1_000_000_000_000;
const hlim=v=>lint(v,-lmax,lmax);
const clean=x=>x===0?0:x;
const sha=b=>createHash('sha256').update(b).digest('hex');
const canon=x=>Array.isArray(x)?'['+x.map(canon).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
const B=BigInt,abs=a=>a<0n?-a:a;
function gcd(a,b){a=abs(a);b=abs(b);while(b)[a,b]=[b,a%b];return a;}
function fraction(num,den=1n){const k=gcd(num,den);return {n:num/k,d:den/k};}
const add=(a,b)=>{if(!a.n)return b;if(!b.n)return a;const g=gcd(a.d,b.d);return fraction(a.n*(b.d/g)+b.n*(a.d/g),a.d*(b.d/g));};
const diff=(a,b)=>add(a,{n:-b.n,d:b.d});
const cmp=(a,b)=>a.n*b.d-b.n*a.d;
const mag=a=>({n:abs(a.n),d:a.d});
const exact=a=>({num:a.n.toString(),den:a.d.toString()});
const zero=fraction(0n);
const area2=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);

export function install({GtaError}){
  const originals=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('basinTake: '+msg);};
  const no=(reason,rest={})=>({...E,state:'blocked',reason,...rest});
  function record(v,allowed,kind){
    need(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))need(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,lo,hi,kind){
    need(Array.isArray(v)&&!isProxy(v)&&v.length>=lo&&v.length<=hi,kind+' requires '+lo+'..'+hi+' rows');
    return Array.from({length:v.length},(_,i)=>{const a=Object.getOwnPropertyDescriptor(v,String(i));need(a&&Object.hasOwn(a,'value'),kind+' must be dense');return a.value;});
  }
  function pair(v,lo,hi,kind){
    const a=list(v,2,2,kind);
    need(a.every(x=>lint(x,lo,hi)),kind+' needs bounded integers');
    return a.map(clean);
  }
  function terrain(t){
    record(t,['name','originMm','stepMm','seed','heightsMm','diagonal','freeboardMm'],'terrain');
    need(id(t.name),'terrain name must be a short ASCII identifier');
    const originMm=pair(t.originMm,-xymax,xymax,'originMm'),stepMm=pair(t.stepMm,20,20000,'stepMm');
    const diagonal=t.diagonal??'sw_ne',freeboardMm=t.freeboardMm??1;
    need(['sw_ne','se_nw'].includes(diagonal)&&lint(freeboardMm,0,lmax),'invalid diagonal or integer freeboard');
    const heightsMm=list(t.heightsMm,3,17,'heightfield rows').map((r,j)=>{
      const a=list(r,3,17,'height row '+j);need(a.every(hlim),'heights must be exact integer millimetres');return a.map(clean);
    });
    const nr=heightsMm.length,nc=heightsMm[0].length;
    need(heightsMm.every(r=>r.length===nc),'heightfield must be rectangular');
    need(lint(originMm[0]+(nc-1)*stepMm[0],-xymax,xymax)&&lint(originMm[1]+(nr-1)*stepMm[1],-xymax,xymax),'authored grid must remain inside the coordinate bound');
    const seed=pair(t.seed,1,16,'seed');
    need(seed[0]<nc-1&&seed[1]<nr-1,'seed is an interior [column,row] vertex');
    const floor=heightsMm[seed[1]][seed[0]];
    need(heightsMm.every(r=>r.every(z=>z>=floor)),'pick a lowest interior vertex to seed the basin');
    return {name:t.name,originMm,stepMm,seed,heightsMm,diagonal,freeboardMm};
  }
  function read(spec){
    record(spec,['terrain','clock','shots','witnesses'],'spec');
    const t=terrain(spec.terrain),c=spec.clock;
    record(c,['num','den'],'native clock');
    need(lint(c.num,1,240000)&&lint(c.den,1,10000)&&c.num/c.den>=1&&c.num/c.den<=240,'native clock must be an explicit 1..240 frame/s rational');
    const d=Number(gcd(B(c.num),B(c.den))),clock={num:c.num/d,den:c.den/d,sourceFrameZero:0};
    const shots=list(spec.shots,1,12,'shots').map(s=>{
      record(s,['frame','volumeMl','toleranceMl'],'shot');
      const toleranceMl=s.toleranceMl??0;
      need(lint(s.frame,0,10_000_000)&&lint(s.volumeMl,0,vmax)&&lint(toleranceMl,0,vmax),'shot frame, volumeMl and toleranceMl must be bounded integers');
      return {frame:clean(s.frame),volumeMl:clean(s.volumeMl),toleranceMl:clean(toleranceMl)};
    });
    need(shots.every((s,i)=>i===0||shots[i-1].frame<s.frame),'shot frames must be strictly increasing');
    const witnesses=list(spec.witnesses??[],0,18,'witnesses').map(s=>{
      record(s,['id','frame','xyMm','expect','minDepthMm'],'witness');
      need(id(s.id)&&shots.some(q=>q.frame===s.frame)&&['wet','dry'].includes(s.expect),'witness must name an authored frame and expect wet/dry');
      const minDepthMm=s.minDepthMm??0;need(lint(minDepthMm,0,lmax)&&(s.expect==='wet'||minDepthMm===0),'only wet witnesses can have a positive minDepthMm');
      const xyMm=pair(s.xyMm,-xymax,xymax,'witness point');
      need(xyMm.every((m,k)=>m>=t.originMm[k]&&m<=t.originMm[k]+t.stepMm[k]*((k===0?t.heightsMm[0].length:t.heightsMm.length)-1)),
        'witness must be within authored terrain');
      return {id:s.id,frame:clean(s.frame),xyMm,expect:s.expect,minDepthMm:clean(minDepthMm)};
    }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    need(new Set(witnesses.map(w=>w.id)).size===witnesses.length,'duplicate witness id');
    return {terrain:t,clock,shots,witnesses};
  }
  function triangleVolume(h,[a,b,c],twiceArea){
    if(h<=a)return zero;
    const H=B(h),A=B(a),C=B(c),D=B(b),double=twiceArea;
    if(h>=c)return fraction(double*(3n*H-A-D-C),6n);
    if(h<=b)return fraction(double*(H-A)**3n,6n*(D-A)*(C-A));
    const denom=(C-A)*(C-D);
    return fraction(double*((3n*H-A-D-C)*denom+(C-H)**3n),6n*denom);
  }
  function basin(t){
    const ny=t.heightsMm.length,nx=t.heightsMm[0].length,verts=[],tri=[],graph=Array.from({length:nx*ny},()=>new Set());
    const address=(i,j)=>j*nx+i, before=new Map(),after=new Map();
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)verts.push({i,j,x:t.originMm[0]+i*t.stepMm[0],y:t.originMm[1]+j*t.stepMm[1],z:t.heightsMm[j][i],id:address(i,j),boundary:i===0||j===0||i===nx-1||j===ny-1});
    function face(ids){
      const v=ids.map(i=>verts[i]);
      for(let i=0;i<3;i++){const a=ids[i],b=ids[(i+1)%3];graph[a].add(b);graph[b].add(a);}
      tri.push({v,z:v.map(x=>x.z).sort((a,b)=>a-b)});
    }
    for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
      const a=address(i,j),b=address(i+1,j),c=address(i+1,j+1),d=address(i,j+1);
      if(t.diagonal==='sw_ne'){face([a,b,c]);face([a,c,d]);}else{face([a,b,d]);face([b,c,d]);}
    }
    const start=address(...t.seed),floor=verts[start].z;
    function reach(h,inclusive){
      const mask=new Uint8Array(verts.length),queue=[];
      const wet=i=>inclusive?verts[i].z<=h:verts[i].z<h;
      if(wet(start)){queue.push(start);mask[start]=1;}
      let outside=false;
      for(let k=0;k<queue.length;k++){
        const i=queue[k];if(verts[i].boundary)outside=true;
        for(const n of graph[i])if(!mask[n]&&wet(n)){mask[n]=1;queue.push(n);}
      }
      return {mask,outside};
    }
    const levels=[...new Set(verts.map(v=>v.z))].sort((a,b)=>a-b);
    let lo=0,hi=levels.length-1;
    while(lo<hi){const at=Math.floor((lo+hi)/2);if(reach(levels[at],true).outside)hi=at;else lo=at+1;}
    const spillAtMm=levels[lo],maxLevelMm=spillAtMm-t.freeboardMm,twiceArea=B(t.stepMm[0])*B(t.stepMm[1]);
    function snapshot(h,inclusive=false){
      const cache=inclusive?after:before;
      if(cache.has(h))return cache.get(h);
      const {mask,outside}=reach(h,inclusive),faces=tri.filter(t=>t.v.some(v=>mask[v.id]));
      let volume=zero;
      for(const f of faces)volume=add(volume,triangleVolume(h,f.z,twiceArea));
      const r={h,mask,outside,faces,volume};
      cache.set(h,r);return r;
    }
    function ground(x,y){
      const i=Math.min(nx-2,Math.floor((x-t.originMm[0])/t.stepMm[0])),j=Math.min(ny-2,Math.floor((y-t.originMm[1])/t.stepMm[1]));
      const f=2*(j*(nx-1)+i),p={x,y};
      for(const t0 of tri.slice(f,f+2)){
        const [a,b,c]=t0.v,l=[area2(b,c,p),area2(c,a,p),area2(a,b,p)];
        if(l.every(x=>x>=0))return {tri:t0,z:fraction(l.reduce((s,n,k)=>s+B(n)*B(t0.v[k].z),0n),twiceArea)};
      }
      throw new GtaError('basinTake: point did not fall in the authored grid');
    }
    return {t,floor,spillAtMm,maxLevelMm,snapshot,ground};
  }

  function verify(b,row){
    const ground=b.ground(...row.xyMm);
    return (snap)=>{
      const d=diff(fraction(B(snap.h)),ground.z);
      const wet=d.n>0n&&ground.tri.v.some(p=>snap.mask[p.id]);
      const measured=wet?'wet':'dry';
      return {...row,measured,depthMm:exact(wet?d:zero),groundMm:exact(ground.z),
        agrees:measured===row.expect&&(!wet||cmp(d,fraction(B(row.minDepthMm)))>=0n)};
    };
  }
  function dec(v){return (v/1000).toFixed(12).replace(/\.?0+$/,'');}
  function mesh(b,s){
    const v=[],idx=new Map(),faces=[];
    const vertex=(k,p)=>{if(!idx.has(k)){idx.set(k,v.length);v.push(p);}return idx.get(k);};
    for(const f of s.faces){
      const clipped=[];
      for(let i=0;i<3;i++){
        const a=f.v[i],q=f.v[(i+1)%3];
        if(a.z<s.h)clipped.push({p:[a.x,a.y,a.z],k:'p'+a.id});
        if((a.z<s.h)===(q.z<s.h))continue;
        if(a.z===s.h||q.z===s.h){const z=a.z===s.h?a:q;clipped.push({p:[z.x,z.y,s.h],k:'s'+z.id});}
        else {
          const [l,h]=a.id<q.id?[a,q]:[q,a],t=(s.h-l.z)/(h.z-l.z);
          clipped.push({p:[l.x+t*(h.x-l.x),l.y+t*(h.y-l.y),s.h],k:'e'+l.id+'-'+h.id});
        }
      }
      const ring=clipped.filter((p,i)=>p.k!==clipped[(i+clipped.length-1)%clipped.length].k);
      if(ring.length<3)continue;
      const top=ring.map(p=>vertex(p.p[2]===s.h?p.k:'w'+p.k,[p.p[0],p.p[1],s.h]));
      const base=ring.map(p=>vertex(p.k,p.p));
      for(let i=1;i<top.length-1;i++){faces.push([top[0],top[i],top[i+1]],[base[0],base[i+1],base[i]]);}
    }
    const edges=new Map(),fans=v.map(()=>new Map());
    for(const f of faces)for(let j=0;j<3;j++){
      const a=f[j],d=f[(j+1)%3],p=f[(j+2)%3],k=Math.min(a,d)+','+Math.max(a,d);
      const e=edges.get(k)??{n:0,sign:0,a,d};
      e.n++;e.sign+=a<d?1:-1;edges.set(k,e);fans[a].set(p,d);
    }
    for(const e of edges.values())if(e.n!==2||e.sign!==0)return {reason:'shore_not_manifold',edgeMm:[v[e.a],v[e.d]],incidentFaces:e.n};
    for(let i=0;i<fans.length;i++){
      const fan=fans[i],start=fan.keys().next().value;let n=start,count=0;
      do{n=fan.get(n);count++;}while(n!==undefined&&n!==start&&count<=fan.size);
      if(n!==start||count!==fan.size)return {reason:'shore_not_manifold',pointMm:v[i],incidentFaces:fan.size};
    }
    if(!faces.length)return {reason:'empty_wet_boundary'};
    const payload=Buffer.from(['# Auteur authored water volume proxy; metres, +Z up','o '+b.t.name,'s off',
      ...v.map(p=>'v '+p.map(dec).join(' ')),...faces.map(f=>'f '+f.map(i=>i+1).join(' ')),''].join('\n'),'utf8');
    return {payload,mesh:{vertices:v.length,triangles:faces.length,edges:edges.size}};
  }

  function measure(raw,levelsMm){
    const b=basin(terrain(raw)),levels=list(levelsMm,1,24,'query levels');
    need(levels.every(hlim),'query levels must be exact integer millimetres');
    return {...E,state:'measured',floorMm:b.floor,spillAtMm:b.spillAtMm,maxLevelMm:b.maxLevelMm,
      levels:levels.map(z=>{const h=clean(z),pre=b.snapshot(h),post=b.snapshot(h,true);
        return {levelMm:h,volumeMm3:exact(pre.volume),aboveLimit:h>b.maxLevelMm,openBoundary:pre.outside,
          interpretation:pre.outside?'clipped_grid_only':'contained_geometry',
          justAbove:{volumeMm3:exact(post.volume),opensBoundary:post.outside,addsVolume:cmp(post.volume,pre.volume)>0n}};
      })};
  }
  function solve(b,shot){
    const demand=fraction(B(shot.volumeMl)*1000n),tolerance=fraction(B(shot.toleranceMl)*1000n);
    if(!demand.n)return {snap:b.snapshot(b.floor),delta:zero};
    if(b.maxLevelMm<=b.floor)return {reason:'no_contained_headroom',spillAtMm:b.spillAtMm,maxLevelMm:b.maxLevelMm};
    const cap=b.snapshot(b.maxLevelMm);
    if(cmp(demand,cap.volume)>0n)return {reason:'exceeds_contained_capacity',spillAtMm:b.spillAtMm,maxLevelMm:b.maxLevelMm,capacityMm3:exact(cap.volume)};
    let lo=b.floor,hi=b.maxLevelMm;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(cmp(b.snapshot(mid).volume,demand)<0n)lo=mid+1;else hi=mid;}
    const a=b.snapshot(lo-1),c=b.snapshot(lo),right=b.snapshot(lo-1,true);
    if(cmp(demand,a.volume)>0n&&cmp(demand,right.volume)<0n)return {reason:'spill_transfer_required',saddleMm:lo-1,beforeMm3:exact(a.volume),justAboveMm3:exact(right.volume)};
    const da=diff(a.volume,demand),dc=diff(c.volume,demand);
    const [snap,delta]=cmp(mag(da),mag(dc))<=0n?[a,da]:[c,dc];
    if(cmp(mag(delta),tolerance)>0n)return {reason:'millimetre_volume_tolerance',closestLevelMm:snap.h,closestVolumeMm3:exact(snap.volume),deltaMm3:exact(delta)};
    return {snap,delta};
  }

  function plan(spec){
    const r=read(spec),b=basin(r.terrain),assets=new Map(),shots=[],queries=[];
    for(const f of r.shots){
      const v=solve(b,f);
      if(v.reason)return no(v.reason,{frame:f.frame,targetMl:f.volumeMl,details:v});
      const ss=v.snap;
      queries.push(...r.witnesses.filter(w=>w.frame===f.frame).map(w=>verify(b,w)(ss)));
      const info={...f,levelMm:ss.h,volumeMm3:exact(ss.volume),deltaMm3:exact(v.delta),state:ss.volume.n===0n?'dry':'wet',terrainTriangles:ss.faces.length};
      if(ss.volume.n){
        const m=mesh(b,ss);
        if(m.reason)return no(m.reason,{frame:f.frame,levelMm:ss.h,details:m});
        assets.set(f.frame,m.payload);
        info.mesh=m.mesh;
      }
      shots.push(info);
    }
    const details={clock:r.clock,betweenFrames:'not_modeled',spillAtMm:b.spillAtMm,maxLevelMm:b.maxLevelMm,shots,witnesses:queries,witnessVerdict:queries.length?'agrees':'not_supplied'};
    if(queries.some(w=>!w.agrees))return no('witness_disagrees',{...details,witnessVerdict:'disagrees'});
    const manifest={format:'auteur.basin-take/1',sourceSha256:sha(canon(r)),clock:r.clock,frames:shots.map(f=>{
      const a=assets.get(f.frame);
      return {frame:f.frame,levelMm:f.levelMm,asset:a?{sha256:sha(a),bytes:a.length}:null};
    })};
    const p={...E,state:'authored',...details,manifest};
    originals.set(p,assets);
    return p;
  }
  function page(original,opts){
    record(opts,['frame','offset','length'],'byte options');
    const {frame,offset=0,length=4608}=opts;
    const a=originals.get(original)?.get(frame);
    need(a&&lint(offset,0,a.length)&&lint(length,1,4608),'expected original wet frame and valid OBJ window');
    const data=a.subarray(offset,offset+length);
    return {...E,state:'page',frame,offset,next:offset+data.length<a.length?offset+data.length:null,total:a.length,sha256:sha(a),base64:data.toString('base64')};
  }
  function check(spec,m){
    record(m,['format','sourceSha256','clock','frames'],'manifest');
    const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    need(m.format==='auteur.basin-take/1'&&hex(m.sourceSha256),'invalid manifest source pin');
    record(m.clock,['num','den','sourceFrameZero'],'manifest clock');
    need(lint(m.clock.num,1,240000)&&lint(m.clock.den,1,10000)&&m.clock.sourceFrameZero===0,'invalid manifest clock');
    const frames=list(m.frames,1,12,'manifest frames').map(f=>{
      record(f,['frame','levelMm','asset'],'manifest frame');
      need(lint(f.frame,0,10000000)&&hlim(f.levelMm),'invalid manifest frame');
      if(f.asset!==null){
        record(f.asset,['sha256','bytes'],'manifest mesh asset');
        need(hex(f.asset.sha256)&&lint(f.asset.bytes,1,4_000_000),'invalid manifest asset');
      }
      return {frame:f.frame,levelMm:f.levelMm,asset:f.asset===null?null:{sha256:f.asset.sha256,bytes:f.asset.bytes}};
    });
    const pins={format:m.format,sourceSha256:m.sourceSha256,clock:{num:m.clock.num,den:m.clock.den,sourceFrameZero:0},frames};
    const r=plan(spec);
    if(r.state!=='authored')return r;
    if(canon(r.manifest)!==canon(pins))return no('manifest_mismatch',{sourceMatches:r.manifest.sourceSha256===m.sourceSha256});
    return {...r,state:'reproduced'};
  }
  return {globals:{basinTake:{measure,plan,page,check}},basinTakeObj:(p,f)=>originals.get(p)?.has(f)?Buffer.from(originals.get(p).get(f)):null};
}
