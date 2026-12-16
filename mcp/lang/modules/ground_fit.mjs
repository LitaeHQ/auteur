// Fit an authored level set to supplied single-layer floor triangles. No game read or build.
import {axesFromRotation,toWorld} from './spatial.mjs';

const ex=`const terrain={origin:[0,0],stepM:1,heights:[
  [0,0,0,0],[0,.1,.2,.3],[0,.1,.2,.3],[0,.1,.2,.3],
]};
const layout={anchors:{deck:{pos:[0,0,0]}},
  assets:{base:{model:"platform_example",source:"model",box:{min:[-.65,-.4,0],max:[.65,.4,.15]}}},
  props:{platform:{asset:"base",anchor:"deck",offset:[0,0,0]}},
};
const p=groundFit.plan({terrain,layout,anchor:"deck",worldKeepOut:{},
  candidates:[{xy:[1.5,1.5],yawDeg:0},{xy:[1.5,1.5],yawDeg:90}],
  feet:{
    left:{of:"platform",min:[-.58,-.06],max:[-.48,.06],maxShimM:.3},
    right:{of:"platform",min:[.48,-.06],max:[.58,.06],maxShimM:.3},
  },
});`;
const tags=['scout floor','uneven ground','fit level set','static terrain','footings','stage siting','terrain clearance','set layout','shims'];
export const api=[{
  name:'groundFit.plan',tags,
  sig:'groundFit.plan({terrain,layout,anchor,candidates,feet,worldKeepOut,bodyGapM=0.01,surfaceBandM=0.01,datumBandM?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",source:"provided",executed:false,candidates,pick?,footings?,visualConfirmed:null}',
  required:['state','executed','candidates','visualConfirmed'],
  summary:'Offline. Site a level supplied set over a single-layer scout-style floor grid. Clip whole prop footprints and designated footing patches against known interpolated triangles, solve one shared anchor altitude and required spacer ranges, and recheck absolute keep-outs via ordinary setLayout. Missing terrain cannot be bridged. No real floor/support/collision or visual claim. See docs/ground-fit.md.',
  example:ex+'\nreturn p',
},{
  name:'groundFit.layout',tags,
  sig:'groundFit.layout(originalPlan)',
  returns:'{state:"draft",source:"provided",executed:false,spec,visualConfirmed:null}',
  required:['state','executed','spec','visualConfirmed'],
  summary:'Offline. Return the ordinary rebased setLayout input from an original planned terrain fit. Does not fabricate or build shims. Any export is still an authored draft, not proof of actual support.',
  example:ex+'\nreturn p.state==="planned"?groundFit.layout(p):p',
}];
export const checks=[{name:'a level platform prefers the cross-slope orientation and retains a normal layout',
  code:ex+'\nreturn p.state==="planned"&&p.pick===1&&setLayout.plan(groundFit.layout(p).spec).ok&&!p.executed'}];

const eps=1e-8, metres=100000;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const tuple=(v,n,cap)=>Array.isArray(v)&&v.length===n&&[...v].every(q=>number(q,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>Math.round(n*1e8)/1e8||0;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const turn=(a,b,p)=>cross(sub(b,a),sub(p,a));
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Single-layer triangular interpolation of a supplied grid, not a terrain query. Missing triangles remain unknown and unseen features can lie between samples.',
  'Only supplied upright box footprints, floor clearance and shim-height ranges are modeled. No materials, loads, stability, attachment, or physical support verdict.',
];
function area(poly) {
  let a=0;
  for(let i=2;i<poly.length;i++) a+=turn(poly[0],poly[i-1],poly[i]);
  return a/2;
}
function clip(poly,triangle) {
  let p=poly;
  for(let j=0;j<3;j++){
    const a=triangle[j],b=triangle[(j+1)%3], out=[];
    for(const [i,x] of p.entries()) {
      const y=p[(i+1)%p.length], dx=turn(a,b,x),dy=turn(a,b,y);
      if(dx>=0) out.push(x);
      if((dx<0)!==(dy<0)) {
        const f=dx/(dx-dy);
        out.push(x.map((v,k)=>v+f*(y[k]-v)));
      }
    }
    p=out;
  }
  return p;
}
function rectangle(pos,yaw,min,max) {
  const f={pos,...axesFromRotation([0,0,yaw])};
  return [[min[0],min[1],0],[max[0],min[1],0],[max[0],max[1],0],[min[0],max[1],0]]
    .map(v=>toWorld(f,v).slice(0,2));
}
function floorGrid({origin,stepM,heights}) {
  const rows=heights.length-1,cols=heights[0].length-1, T=[];
  for(let r=0;r<rows;r++){
    const row=[];
    for(let c=0;c<cols;c++){
      const x=c*stepM,y=r*stepM,p=[x,y],q=[x+stepM,y],s=[x,y+stepM],t=[x+stepM,y+stepM];
      const a=heights[r][c],b=heights[r][c+1],d=heights[r+1][c],e=heights[r+1][c+1];
      const first=[a,b,e].includes(null)?null:[(b-a)/stepM,(e-b)/stepM];
      const second=[a,d,e].includes(null)?null:[(e-d)/stepM,(d-a)/stepM];
      row.push([{xy:[p,q,t],floor:a,gradient:first},{xy:[p,t,s],floor:a,gradient:second}]);
    }
    T.push(row);
  }
  return {T,origin:[...origin],stepM,rows,cols};
}
function terrainRange(poly,g) {
  const p=poly.map(v=>sub(v,g.origin)), a=area(p);
  const x=p.map(v=>v[0]),y=p.map(v=>v[1]);
  if(p.some(v=>v[0]<-eps||v[0]>g.cols*g.stepM+eps||v[1]<-eps||v[1]>g.rows*g.stepM+eps))
    return {reason:'outside-grid'};
  const idx=(v,m)=>clamp(Math.floor(v/g.stepM),0,m-1);
  let min=Infinity,max=-Infinity,slope=0,covered=0,triangles=0,missing=null;
  for(let r=idx(Math.min(...y),g.rows);r<=idx(Math.max(...y),g.rows);r++){
    for(let c=idx(Math.min(...x),g.cols);c<=idx(Math.max(...x),g.cols);c++){
      for(const [i,t] of g.T[r][c].entries()){
        const piece=clip(p,t.xy);
        const n=area(piece);
        if(n<=1e-11) continue;
        if(!t.gradient){missing??=[c,r,i];continue;}
        covered+=n;triangles++;
        for(const v of piece) {
          const z=t.floor+dot(sub(v,t.xy[0]),t.gradient);
          min=Math.min(min,z);max=Math.max(max,z);
        }
        slope=Math.max(slope,Math.atan(norm(t.gradient))*180/Math.PI);
      }
    }
  }
  if(missing||!triangles||covered<a-1e-9) return {reason:'missing-terrain',...(missing?{triangle:missing}:{})};
  return {min,max,slope,triangles};
}
const norm=v=>Math.hypot(...v);
function gapXY(a,b) {
  let sep=-Infinity;
  for(const p of [a,b]) for(let i=0;i<2;i++) {
    const d=sub(p[(i+1)%p.length],p[i]), len=norm(d), axis=[d[1]/len,-d[0]/len];
    const u=a.map(v=>dot(sub(v,a[0]),axis)),w=b.map(v=>dot(sub(v,a[0]),axis));
    sep=Math.max(sep,Math.min(...u)-Math.max(...w),Math.min(...w)-Math.max(...u));
  }
  if(sep<=0) return sep;
  let gap=Infinity;
  for(const [p,q] of [[a,b],[b,a]]) for(const v of p) for(const [i,s] of q.entries()) {
    const d=sub(q[(i+1)%q.length],s), r=sub(v,s);
    const f=clamp(dot(r,d)/dot(d,d),0,1);
    gap=Math.min(gap,norm(r.map((u,j)=>u-f*d[j])));
  }
  return gap;
}
function forbiddenHeight(p,w,clearanceM) {
  const d=gapXY(p.xy,w.xy);
  if(d>=clearanceM-eps) return null;
  const vertical=Math.sqrt(Math.max(0,clearanceM**2-Math.max(0,d)**2));
  return {lo:w.bottom-vertical-p.top,hi:w.top+vertical-p.bottom,prop:p.id,keepOut:w.id};
}
const intervalHit=(t,x)=>t>x.lo+eps&&t<x.hi-eps;

export function install({globals,GtaError}) {
  const drafts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('ground fit: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function plan(input) {
    fields(input,['terrain','layout','anchor','candidates','feet','worldKeepOut','bodyGapM','surfaceBandM','datumBandM'],'spec');
    const {terrain,layout,anchor,candidates,feet,worldKeepOut,bodyGapM=.01,surfaceBandM=.01,datumBandM=[-metres,metres]}=input;
    need(number(bodyGapM,0,1)&&number(surfaceBandM,0,.2)&&tuple(datumBandM,2,metres)&&datumBandM[0]<=datumBandM[1],
      'invalid terrain margin, band or allowed deck elevation');
    fields(terrain,['origin','stepM','heights'],'terrain grid');
    const {origin,stepM,heights}=terrain;
    need(tuple(origin,2,metres)&&number(stepM,.25,3)&&Array.isArray(heights)&&number(heights.length,2,17)&&
      Array.isArray(heights[0])&&number(heights[0].length,2,17)&&[...heights].every(row=>
        Array.isArray(row)&&row.length===heights[0].length&&[...row].every(z=>z===null||number(z,-metres,metres))),
    'use a 2–17 cell rectangular scout-style grid in world metres');
    const g=floorGrid({origin,stepM,heights});
    const S=globals.setLayout, initial=S.plan(layout);
    need(typeof anchor==='string'&&Object.hasOwn(initial.anchors,anchor),'choose a known layout anchor');
    need(Object.keys(initial.marks).length<=12,'choose at most twelve scenery bounds');
    need(obj(worldKeepOut)&&Object.keys(worldKeepOut).length<=12&&Object.keys(worldKeepOut).every(label),
      'explicitly supply destination worldKeepOut for zero to twelve absolute obstacles');
    const keptNames=[...Object.entries(layout.keepOut??{}).filter(([,k])=>k.anchor!==undefined).map(([id])=>id),
      ...Object.keys(worldKeepOut)].map(id=>id.toLowerCase());
    need(keptNames.length<=24&&new Set(keptNames).size===keptNames.length,'destination obstacles duplicate a carried name or exceed layout bounds');
    const world=Object.entries(worldKeepOut).map(([id,k])=>{
      fields(k,['pos','yawDeg','box'],'absolute obstacle');
      const {pos,yawDeg=0,box}=k;
      fields(box,['min','max'],'obstacle box');
      need(tuple(pos,3,metres)&&number(yawDeg,-360,360)&&tuple(box.min,3,500)&&tuple(box.max,3,500)&&
        box.min.every((x,i)=>box.max[i]-x>=.001),'invalid obstacle bounds');
      return {id,xy:rectangle(pos,yawDeg,box.min,box.max),bottom:pos[2]+box.min[2],top:pos[2]+box.max[2]};
    });
    need(obj(feet)&&Object.keys(feet).length>=1&&Object.keys(feet).length<=16&&Object.keys(feet).every(label),
      'declare 1–16 designated ground foot patches');
    const foots=Object.entries(feet).map(([id,f])=>{
      fields(f,['of','min','max','minShimM','maxShimM','maxReliefM','maxSlopeDeg'],'foot');
      const {of,min,max,minShimM=0,maxShimM=.5,maxReliefM=.10,maxSlopeDeg=22}=f;
      need(typeof of==='string'&&Object.hasOwn(initial.marks,of)&&!initial.marks[of].on,'each foot must reference an unsupported layout prop');
      const b=initial.marks[of].box;
      need(tuple(min,2,1000)&&tuple(max,2,1000)&&min.every((x,i)=>max[i]-x>=.01&&x>=b.min[i]-eps&&max[i]<=b.max[i]+eps)&&
        number(minShimM,0,2)&&number(maxShimM,minShimM,3)&&number(maxReliefM,.001,.5)&&number(maxSlopeDeg,0,70),'invalid modeled foot patch or spacer constraints');
      return {id,of,min:[...min],max:[...max],minShimM,maxShimM,maxReliefM,maxSlopeDeg};
    });
    need(Array.isArray(candidates)&&candidates.length>=1&&candidates.length<=8,'choose 1–8 candidate poses');
    const requests=[...candidates].map(r=>{
      fields(r,['xy','yawDeg'],'candidate');
      need(tuple(r.xy,2,metres)&&number(r.yawDeg,-360,360),'candidate needs XY and world yaw degrees');
      return {xy:[...r.xy],yawDeg:r.yawDeg};
    });
    const output=[], viable=[];
    for(const [i,c] of requests.entries()) {
      const info={index:i,xy:c.xy,yawDeg:c.yawDeg};output.push(info);
      const mark=(state,reason,detail={})=>Object.assign(info,{state,reason,...detail});
      const draft=S.rebase(layout,{anchor,at:[...c.xy,0],yawDeg:c.yawDeg,worldKeepOut:{}});
      if(!draft.plan.ok){mark('blocked','intrinsic-layout',{conflict:draft.plan.conflicts[0]??null});continue;}
      const bodies=Object.entries(draft.plan.marks).map(([id,m])=>({
        id,xy:rectangle(m.pos,m.headingDeg,m.box.min,m.box.max),
        bottom:m.pos[2]+m.box.min[2],top:m.pos[2]+m.box.max[2],m,
      }));
      let lower=datumBandM[0],upper=datumBandM[1],minCause='datum-band',maxCause='datum-band';
      let trouble=false;
      for(const b of bodies) {
        const t=terrainRange(b.xy,g);
        if(t.reason){mark('inconclusive',t.reason,{prop:b.id,...(t.triangle?{triangle:t.triangle}:{})});trouble=true;break;}
        const min=t.max+surfaceBandM+bodyGapM-b.bottom;
        if(min>lower){lower=min;minCause='body:'+b.id;}
      }
      if(trouble) continue;
      const footing=[];
      for(const f of foots) {
        const b=bodies.find(q=>q.id===f.of), m=b.m;
        const t=terrainRange(rectangle(m.pos,m.headingDeg,f.min,f.max),g);
        if(t.reason){mark('inconclusive',t.reason,{foot:f.id,...(t.triangle?{triangle:t.triangle}:{})});trouble=true;break;}
        const floorLo=t.min-surfaceBandM, floorHi=t.max+surfaceBandM;
        if(floorHi-floorLo>f.maxReliefM+eps||t.slope>f.maxSlopeDeg+eps) {
          mark('blocked','foot-relief-or-slope',{foot:f.id,reliefM:round(floorHi-floorLo),slopeDeg:round(t.slope)});
          trouble=true;break;
        }
        const low=floorHi+f.minShimM-b.bottom, high=floorLo+f.maxShimM-b.bottom;
        if(low>lower){lower=low;minCause='foot:'+f.id;}
        if(high<upper){upper=high;maxCause='foot:'+f.id;}
        footing.push({id:f.id,of:f.of,floorLo,floorHi,slope:t.slope,bottom:b.bottom,triangles:t.triangles});
      }
      if(trouble) continue;
      const band=[lower,upper].map(round);
      if(lower>upper+eps){mark('blocked','incompatible-deck-band',{band,minCause,maxCause});continue;}
      const exclusions=bodies.flatMap(b=>world.map(k=>forbiddenHeight(b,k,draft.plan.clearanceM)).filter(Boolean));
      // Closed feasible band minus open collision intervals. Earliest feasible
      // value is either the lower bound or the upper boundary of an exclusion.
      const heights=[lower,...exclusions.map(e=>e.hi)].filter(z=>z>=lower-eps&&z<=upper+eps)
        .map(z=>Math.max(lower,z)).sort((a,b)=>a-b);
      let winner=null;
      for(const z of heights) {
        if(exclusions.some(e=>intervalHit(z,e))) continue;
        const out=S.rebase(layout,{anchor,at:[...c.xy,z],yawDeg:c.yawDeg,worldKeepOut});
        if(out.plan.ok){winner={z,spec:out.spec};break;}
      }
      if(!winner){mark('blocked','destination-obstacles',{band,firstExclusion:exclusions[0]?{
        prop:exclusions[0].prop,keepOut:exclusions[0].keepOut,between:[exclusions[0].lo,exclusions[0].hi].map(round)}:null});continue;}
      const support=footing.map(f=>{
        const under=winner.z+f.bottom;
        return {id:f.id,of:f.of,shimM:[under-f.floorHi,under-f.floorLo].map(round),floorM:[f.floorLo,f.floorHi].map(round),
          slopeDeg:round(f.slope),admittedTriangles:f.triangles};
      });
      const worst=Math.max(...footing.map(f=>winner.z+f.bottom-f.floorLo)),sum=footing.reduce((a,f)=>a+(winner.z+f.bottom-f.floorLo),0);
      mark('planned',null,{datumZ:round(winner.z),worstShimM:round(worst),band});
      viable.push({i,support,worst,sum,spec:winner.spec});
    }
    const complete=output.every(r=>r.state!=='inconclusive'), base={...scope(),complete,candidates:output,
      surfaceModel:'supplied-single-layer-grid-triangles',limits:limits()};
    if(!viable.length) return {...base,state:complete?'blocked':'inconclusive',pick:null};
    viable.sort((a,b)=>(Math.abs(a.worst-b.worst)>eps?a.worst-b.worst:Math.abs(a.sum-b.sum)>eps?a.sum-b.sum:a.i-b.i));
    const best=viable[0];
    const result={...base,state:'planned',pick:best.i,footings:best.support};
    drafts.set(result,best.spec);
    return result;
  }

  function layout(result) {
    const spec=drafts.get(result);
    need(spec,'use the original planned ground fit');
    return {...scope(),state:'draft',spec:structuredClone(spec)};
  }
  return {globals:{groundFit:{plan,layout}}};
}
