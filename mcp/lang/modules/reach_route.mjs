// Plan a fictional two-link reach around supplied scenic boxes. Continuous
// link-radius checking is only a model, not an engine arm or real safety.
import {isProxy} from 'node:util/types';

const tags=['reach path','arm clearance','move around scenery','elbow occlusion','hand marks','two link arm'];
const example='const p=reachRoute.plan({root:[0,0,1],pole:[0,0,1],lengthsM:[.6,.6],radiusM:[.025,.025],gapM:.01,\n'+
  ' marks:{start:[-.28,.6,1],inside:[0,.28,.9],end:[.28,.6,1]},\n'+
  ' links:[["start","end"],["start","inside"],["inside","end"]],from:"start",to:"end",\n'+
  ' obstacles:{screen:{min:[-.05,.39,1.17],max:[.05,.51,1.39]}}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeContact:null,worldClearance:null};
export const api=[{
  name:'reachRoute.plan',tags,
  sig:'reachRoute.plan({root,pole,lengthsM,radiusM,marks,links,from,to,obstacles,flexDeg?,minPoleDeg?,gapM?,maxHops?,maxDepth?,maxWork?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",route?,distanceM?,search,obstructions,source,executed:false,worldClearance:null}',
  required:['state','search','source','obstructions','worldClearance'],
  summary:'Offline. Search supplied hand-mark paths for one fixed two-link virtual arm. Check continuous reach and bend, plus conservative swept upper/forearm capsule clearance around modeled scenic boxes. No controller, map, actual collision or real injury claim. See docs/reach-route.md.',
  example:example+'\nreturn p',
},{
  name:'reachRoute.at',tags,
  sig:'reachRoute.at(originalPlan,distanceM)',
  returns:'{state:"modeled",distanceM,root,joint,tip,edge,source,executed:false,worldClearance:null}',
  required:['state','root','joint','tip','worldClearance'],
  summary:'Offline. Scrub the authored elbow and hand by tip path distance (metres), not time. No path speed, deadlines, actual limb or contact evidence.',
  example:example+'\nreturn p.state==="planned"?reachRoute.at(p,p.distanceM/2):p',
},{
  name:'reachRoute.edges',tags,
  sig:'reachRoute.edges(originalPlan,offset?,limit?)',
  returns:'{state:"modeled",evaluated,nextOffset,totalEdges,source,executed:false,worldClearance:null}',
  required:['state','evaluated','source','worldClearance'],
  summary:'Offline. Page geometric edge evaluations and ambiguity reasons from the original attempt, including a blocked attempt.',
  example:example+'\nreturn reachRoute.edges(p)',
}];
export const checks=[{name:'reachRoute: a fingertip-clear shortcut still hits the forearm, so use the inside hand mark',
  code:example+'\nreturn p.state==="planned"&&p.route.includes("inside")&&p.obstructions[0].part==="forearm";'}];

const EPS=1e-8,RAD=Math.PI/180,DEG=1/RAD;
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const lerp=(a,b,u)=>add(a,mul(sub(b,a),u));

function aabbDistance(a,b,box) {
  // Point-to-box distance squared is quadratic between face crossings;
  // minimize it exactly on every such interval of the arm segment.
  const d=sub(b,a),ts=[0,1];
  for(let i=0;i<3;i++)if(d[i])for(const x of [box.min[i],box.max[i]]) {
    const t=(x-a[i])/d[i];if(t>0&&t<1)ts.push(t);
  }
  ts.sort((x,y)=>x-y);
  let nearest=Infinity;
  for(let j=1;j<ts.length;j++){
    const lo=ts[j-1],hi=ts[j],m=lerp(a,b,(lo+hi)/2);
    let dot=0,vel=0;
    for(let i=0;i<3;i++)if(m[i]<box.min[i]||m[i]>box.max[i]){
      const q=a[i]-(m[i]<box.min[i]?box.min[i]:box.max[i]);
      dot+=q*d[i];vel+=d[i]*d[i];
    }
    const p=lerp(a,b,vel?clamp(-dot/vel,lo,hi):lo);
    const dist=Math.hypot(...p.map((x,i)=>Math.max(0,box.min[i]-x,x-box.max[i])));
    nearest=Math.min(nearest,dist);
  }
  return nearest;
}

function radius(a,b,pole) {
  const d=sub(b,a),rr=dot(a,a),rd=dot(a,d),dd=dot(d,d),t=dd>0?clamp(-rd/dd,0,1):0;
  let min=[norm(lerp(a,b,t)),t],max=norm(a)>=norm(b)?[norm(a),0]:[norm(b),1];
  if(min[0]<=1e-10)return {min,max,pole:[1,t]};
  // The maximum absolute dot of a normalized linear arm-tip vector
  // with the fixed pole has one possible interior critical point.
  const aP=dot(a,pole),dP=dot(d,pole),slope=dP*rd-aP*dd;
  const u=slope?(aP*rd-dP*rr)/slope:-1;
  let worst=[-1,0];
  for(const x of u>0&&u<1?[0,u,1]:[0,1]) {
    const q=lerp(a,b,x),h=Math.abs(dot(q,pole))/norm(q);
    if(h>worst[0])worst=[h,x];
  }
  return {min,max,pole:worst};
}

function elbow(m,tip) {
  const r=sub(tip,m.root),d=norm(r),dir=mul(r,1/d),p=sub(m.pole,mul(dir,dot(m.pole,dir))),side=unit(p);
  const x=(d*d+m.upper*m.upper-m.lower*m.lower)/(2*d),h=Math.sqrt(Math.max(0,m.upper*m.upper-x*x));
  return add(m.root,add(mul(dir,x),mul(side,h)));
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('reachRoute: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function names(x,min,max,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x),what+' must be a named map');
    const ns=Object.keys(x);
    need(list(ns,min,max)&&ns.every(id)&&new Set(ns.map(k=>k.toLowerCase())).size===ns.length,what+' needs distinct short names');
    return ns;
  }
  function snapshot(root) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=4600,'input too large or deeply nested');
      if(['number','string'].includes(typeof x))return x;
      need(x!==null&&typeof x==='object'&&!isProxy(x),'expected plain data');
      const arr=Array.isArray(x),keys=Reflect.ownKeys(x),out=arr?[]:Object.create(null);
      need(keys.length<=120&&(!arr||keys.length===x.length+1),'expected bounded dense data');
      for(const k of keys) {
        if(arr&&k==='length')continue;
        const d=Object.getOwnPropertyDescriptor(x,k);
        need(d.enumerable&&'value' in d&&typeof k==='string'&&(!arr||k===String(out.length)),'expected plain values');
        out[k]=copy(d.value,depth+1);
      }
      return out;
    }
    return copy(root,0);
  }

  function parse(input) {
    fields(input,['root','pole','lengthsM','radiusM','marks','links','from','to','obstacles','flexDeg','minPoleDeg','gapM','maxHops','maxDepth','maxWork'],'plan');
    const {root,pole,lengthsM,radiusM,marks,links,from,to,obstacles,flexDeg=[5,153],minPoleDeg=10,gapM=.03,
      maxHops=8,maxDepth=8,maxWork=20000}=input;
    need(vec(root,3,-250,250)&&vec(pole,3,-10,10)&&norm(pole)>1e-6&&vec(lengthsM,2,.05,3)&&vec(radiusM,2,.005,.5)&&
      vec(flexDeg,2,.25,179.75)&&flexDeg[0]<=flexDeg[1]&&n(minPoleDeg,1,80)&&n(gapM,0,1)&&whole(maxHops,1,12)&&
      whole(maxDepth,1,12)&&whole(maxWork,1,36000),'invalid root, pole, arm geometry or search limits');
    const M=names(marks,2,18,'marks');
    need(M.includes(from)&&M.includes(to)&&from!==to&&list(links,1,48),'need distinct start and goal marks and 1..48 links');
    for(const k of M)need(vec(marks[k],3,-250,250),'hand marks need world XYZ');
    const seen=new Set(),edges=links.map(pair=>{
      need(list(pair,2,2)&&pair.every(k=>M.includes(k))&&pair[0]!==pair[1],'link needs two distinct marks');
      const [a,b]=pair,key=a+'/'+b,len=norm(sub(marks[a],marks[b]));
      need(!seen.has(key)&&len>=.005,'links must be distinct and at least .005 m');
      seen.add(key);
      return {from:a,to:b,len};
    });
    const blocks=names(obstacles,0,10,'obstacles').map(k=>{
      const o=obstacles[k];fields(o,['min','max','yawDeg','origin'],'obstacle');
      const {min,max,yawDeg=0,origin=[0,0,0]}=o;
      need(vec(min,3,-250,250)&&vec(max,3,-250,250)&&min.every((v,i)=>v<max[i])&&n(yawDeg,-360,360)&&
        vec(origin,3,-250,250),'obstacle needs ordered local box bounds and optional world origin/yaw');
      const r=-yawDeg*RAD;
      const cs=Math.cos(r),sn=Math.sin(r),local=p=>{
        const [x,y,z]=sub(p,origin);return [cs*x-sn*y,sn*x+cs*y,z];
      };
      return {id:k,min,max,local,root:local(root)};
    });
    const [upper,lower]=lengthsM,reach=angle=>Math.hypot(upper-lower,2*Math.sqrt(upper*lower)*Math.cos(.5*angle*RAD));
    return {root,pole:unit(pole),upper,lower,radiusM,marks,edges,from,to,blocks,minPoleDeg,maxHops,maxDepth,maxWork,
      range:[reach(flexDeg[1]),reach(flexDeg[0])],gapM};
  }

  function edgeCheck(m,edge,budget) {
    const {root,pole,marks,blocks,upper,lower,gapM,radiusM,minPoleDeg,maxDepth}=m;
    const A=marks[edge.from],B=marks[edge.to],C=Math.cos(minPoleDeg*RAD),coeff=upper*upper-lower*lower;
    const clearance=(u,index,box)=>{
      const p=lerp(A,B,u),j=box.local(elbow(m,p));
      return aabbDistance(j,index===0?box.root:box.local(p),box)-radiusM[index];
    };
    function check(lo,hi,depth) {
      if(budget.work>=m.maxWork)return {state:'inconclusive',why:'work-budget',u:[lo,hi]};
      budget.work++;
      const a=lerp(A,B,lo),b=lerp(A,B,hi),z=(lo+hi)/2,dt=hi-lo,d=norm(sub(b,a));
      const r=radius(sub(a,root),sub(b,root),pole),[min,max]=m.range;
      if(r.min[0]<min-EPS||r.max[0]>max+EPS) {
        const [actualM,u]=r.min[0]<min-EPS?r.min:r.max;
        return {state:'blocked',why:'reach',u:lo+u*dt,actualM,rangeM:m.range.slice()};
      }
      if(r.pole[0]>C+EPS)return {state:'blocked',why:'bend-pole',u:lo+r.pole[1]*dt,
        minimumAngleDeg:Math.acos(clamp(r.pole[0],0,1))*DEG,requiredDeg:minPoleDeg};
      // Bound the derivatives of the analytic elbow E=x*u+h*n,
      // with x=(r²+a²-b²)/(2r), h=sqrt(a²-x²), u=normalized tip,
      // and n=normalized pole component perpendicular to u.
      const r0=r.min[0],r1=r.max[0],axis=d/r0;
      const project=r=>.5*(r+coeff/r);
      const x=Math.max(Math.abs(project(r0)),Math.abs(project(r1))),xp=(.5+.5*Math.abs(coeff)/r0**2)*d;
      const hmin=Math.sqrt(Math.max(0,upper*upper-x*x)),sin=Math.sqrt(Math.max(0,1-r.pole[0]**2));
      const move=hmin>0&&sin>0?xp+x*axis+upper*xp/hmin+2*upper*axis/sin:Infinity;
      let sufficient=true,minGapM=Infinity;
      for(const box of blocks)for(let k=0;k<2;k++) {
        const part=k===0?'upper':'forearm',shift=.5*(k===0?move:Math.max(move,d));
        for(const t of [lo,z,hi]) {
          const g=clearance(t,k,box);
          if(g<gapM-EPS)return {state:'blocked',why:'arm-box',part,obstacle:box.id,u:t,actualGapM:g,requiredGapM:gapM};
          if(t===z) {
            minGapM=Math.min(minGapM,g-shift);
            if(g-shift<gapM-EPS)sufficient=false;
          }
        }
      }
      if(sufficient)return {state:'compatible',minGapM:blocks.length?minGapM:null};
      if(depth===maxDepth)return {state:'inconclusive',why:'precision-cap',u:[lo,hi]};
      const p=check(lo,z,depth+1);
      if(p.state==='blocked'||p.why==='work-budget')return p;
      const q=check(z,hi,depth+1);
      return q.state==='blocked'||q.why==='work-budget'?q:p.state==='inconclusive'?p:q.state==='inconclusive'?q:
        {state:'compatible',minGapM:Math.min(p.minGapM,q.minGapM)};
    }
    return check(0,1,0);
  }

  function route(m,results,allowUncertain) {
    let frontier=new Map([[m.from,{route:[m.from],distanceM:0,minGapM:Infinity}]]);
    let best;
    const compare=(a,b)=>!b||a.distanceM<b.distanceM-EPS||Math.abs(a.distanceM-b.distanceM)<=EPS&&a.route.length<b.route.length;
    for(let i=0;i<m.maxHops;i++) {
      const next=new Map();
      for(const x of results) {
        const prev=frontier.get(x.from);
        if(!prev||x.state==='blocked'||x.state==='inconclusive'&&!allowUncertain)continue;
        const r={route:[...prev.route,x.to],distanceM:prev.distanceM+x.len,minGapM:Math.min(prev.minGapM,x.minGapM??Infinity)};
        if(compare(r,next.get(x.to)))next.set(x.to,r);
      }
      const found=next.get(m.to);
      if(found&&compare(found,best))best=found;
      frontier=next;
      if(!frontier.size)break;
    }
    return best;
  }

  function plan(input) {
    const m=parse(snapshot(input)),search={work:0,maxWork:m.maxWork,evaluatedEdges:0,unevaluatedEdges:0};
    const results=[];
    for(const edge of m.edges) {
      const x=edgeCheck(m,edge,search);
      results.push({...edge,...x});
      if(x.why==='work-budget')break;
    }
    search.evaluatedEdges=results.length;
    search.unevaluatedEdges=m.edges.length-results.length;
    const full=results.concat(m.edges.slice(results.length).map(x=>({...x,state:'inconclusive',why:'unevaluated'})));
    const safe=route(m,full,false),optimistic=route(m,full,true),obstructions=full.filter(x=>x.state==='blocked').slice(0,8);
    const out=safe?{...flags,state:'planned',route:safe.route.slice(),distanceM:safe.distanceM,
      minCertifiedGapM:Number.isFinite(safe.minGapM)?safe.minGapM:null,
      shortestProven:optimistic.distanceM>=safe.distanceM-EPS,search,obstructions:structuredClone(obstructions)}:
      {...flags,state:optimistic?'inconclusive':'blocked',reason:optimistic?'no-certified-path':'no-compatible-path',
        search,obstructions:structuredClone(obstructions)};
    originals.set(out,{m,safe,full});
    return out;
  }

  function at(p,t) {
    const q=originals.get(p);
    need(q?.safe&&n(t,0,q.safe.distanceM),'use the original successful route and a path distance within it');
    const {route}=q.safe,marks=q.m.marks;
    let d=t,a,b,len;
    for(let i=1;i<route.length;i++) {
      a=route[i-1];b=route[i];len=norm(sub(marks[b],marks[a]));
      if(d<=len||i===route.length-1)break;
      d-=len;
    }
    const tip=lerp(marks[a],marks[b],clamp(d/len,0,1));
    return {...flags,state:'modeled',distanceM:t,edge:[a,b],root:q.m.root.slice(),joint:elbow(q.m,tip),tip};
  }
  function edges(p,offset=0,limit=12) {
    const q=originals.get(p);
    need(q&&whole(offset,0,q.full.length)&&whole(limit,1,16),'use the original result and a valid page');
    return {...flags,state:'modeled',evaluated:structuredClone(q.full.slice(offset,offset+limit)),totalEdges:q.full.length,
      nextOffset:offset+limit<q.full.length?offset+limit:null};
  }
  return {globals:{reachRoute:{plan,at,edges}}};
}
