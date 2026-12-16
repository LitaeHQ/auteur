// Blend two authored virtual gait phrases without allowing a declared
// planted sole to slide. No engine animation, skeleton or contact read.
import {isProxy} from 'node:util/types';

const tags=['gait transition','foot plant','walk splice','locomotion blend','stop walking','transfer stance','support continuity'];
const example='const pivot=(t,x,z=1)=>[t,[x,.14,z],0];\n'+
  'const before={durationMs:1200,body:[pivot(0,-.45),pivot(1200,.22)],\n'+
  ' left:{keys:[[0,[0,0,0],0],[1200,[0,0,0],0]],holds:[[0,1200]]},\n'+
  ' right:{keys:[[0,[-.45,.3,.06],0],[1200,[.4,.3,.08],0]],holds:[]}};\n'+
  'const A=k=>[k[0],[3-k[1][1],2+k[1][0],k[1][2]],k[2]+90];\n'+
  'const after={durationMs:1100,body:[pivot(0,-.16),pivot(1100,.4)].map(A),\n'+
  ' left:{keys:[[0,[0,0,0],0],[1100,[0,0,0],0]].map(A),holds:[[0,1100]]},\n'+
  ' right:{keys:[[0,[-.1,.3,.16],0],[1100,[.48,.3,0],0]].map(A),holds:[]}};\n'+
  'const p=gaitJoin.plan({before,after,joins:[{id:"settle",outMs:600,inMs:150,blendMs:450}]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeContact:null,worldBalance:null};
export const api=[{
  name:'gaitJoin.plan',tags,
  sig:'gaitJoin.plan({before,after,joins,maxRootDeltaM?,maxRootYawDeltaDeg?,maxFootSpeedMps?,maxBodySpeedMps?,maxDepth?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",picked?,registration?,overlap?,alternatives,source,executed:false,runtimeContact:null}',
  required:['state','alternatives','source','runtimeContact','worldBalance'],
  summary:'Offline. Splice supplied body/sole phrases by registering a shared planted foot, requiring identical modeled support through the overlap, and smoothly blending the body and airborne foot. Checks every whole piecewise span; no animation, actual balance, contact or collision. See docs/gait-join.md.',
  example:example+'\nreturn p',
},{
  name:'gaitJoin.at',tags,
  sig:'gaitJoin.at(originalPlan,atMs)',
  returns:'{state:"modeled",atMs,mode,body,feet,source,executed:false,runtimeContact:null}',
  required:['state','body','feet','runtimeContact'],
  summary:'Offline. Inspect body and sole points on the selected virtual splice. Planted means an authored stationary proxy, never measured foot contact.',
  example:example+'\nreturn p.state==="planned"?gaitJoin.at(p,825):p',
}];
export const checks=[{name:'gaitJoin: align a rotated phrase and preserve its planted sole through the blend',
  code:example+'\nconst a=gaitJoin.at(p,825);return p.state==="planned"&&a.feet.left.planted&&a.feet.left.pos.every(v=>Math.abs(v)<1e-8)&&a.mode==="blend";'}];

const EPS=1e-8,SOLE_TOL=1e-6,RAD=Math.PI/180,feet=['left','right'];
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const lerp=(a,b,u)=>add(a,mul(sub(b,a),u));
function yaw([x,y,z],deg){const t=deg*RAD,c=Math.cos(t),s=Math.sin(t);return [c*x-s*y,s*x+c*y,z];}
function sample(keys,t) {
  const b=keys.findIndex(row=>row[0]>=t);
  if(keys[b][0]===t)return {pos:keys[b][1],yawDeg:keys[b][2]};
  const [tb,pb,yb]=keys[b],[ta,pa,ya]=keys[b-1],u=(t-ta)/(tb-ta);
  return {pos:lerp(pa,pb,u),yawDeg:ya+(yb-ya)*u};
}
const smooth=u=>u*u*u*(10+u*(-15+6*u));
const dSmooth=u=>30*u*u*(1-u)*(1-u);
const planted=(phrase,foot,t)=>phrase[foot].holds.some(([a,b])=>a<=t&&(t<b||t===phrase.durationMs&&t===b));
function transform(q,pose){return {pos:add(yaw(pose.pos,q.yawDeg),q.translation),yawDeg:pose.yawDeg+q.yawDeg};}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('gaitJoin: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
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
    fields(input,['before','after','joins','maxRootDeltaM','maxRootYawDeltaDeg','maxFootSpeedMps','maxBodySpeedMps','maxDepth'],'plan');
    const {before,after,joins,maxRootDeltaM=.45,maxRootYawDeltaDeg=65,maxFootSpeedMps=5,maxBodySpeedMps=4,maxDepth=7}=input;
    need(n(maxRootDeltaM,0,5)&&n(maxRootYawDeltaDeg,0,180)&&n(maxFootSpeedMps,.1,20)&&n(maxBodySpeedMps,.1,20)&&
      whole(maxDepth,1,10)&&list(joins,1,12),'invalid overlap limits or candidate list');
    function phrase(q,name) {
      fields(q,['durationMs','body','left','right'],name+' phrase');
      const {durationMs}=q;
      need(whole(durationMs,100,15000),'each phrase needs a 100–15000 ms duration');
      function keys(rows) {
        need(list(rows,2,18),'pose track needs 2..18 keys');
        let prev=-20;
        for(const k of rows) {
          need(list(k,3,3)&&whole(k[0],prev+20,durationMs)&&vec(k[1],3,-250,250)&&n(k[2],-1080,1080),
            'pose keys need increasing integer ms, bounded XYZ and unwrapped yaw');
          prev=k[0];
        }
        need(rows[0][0]===0&&prev===durationMs,'pose keys must cover the whole phrase');
        return rows;
      }
      const body=keys(q.body),out={durationMs,body};
      for(const foot of feet) {
        const f=q[foot];fields(f,['keys','holds'],foot);
        const k=keys(f.keys),holds=f.holds;
        need(list(holds,0,8),'use at most eight support intervals per foot');
        let last=0;
        for(const row of holds) {
          need(list(row,2,2)&&whole(row[0],last,durationMs)&&whole(row[1],row[0]+30,durationMs),
            'support intervals must be ordered, disjoint and at least 30 ms');
          const [a,b]=row,at=sample(k,a),check=[b,...k.map(x=>x[0]).filter(t=>a<t&&t<b)];
          for(const t of check) {
            const h=sample(k,t);
            need(norm(sub(at.pos,h.pos))<=SOLE_TOL&&Math.abs(at.yawDeg-h.yawDeg)<=SOLE_TOL,
              name+' '+foot+' explicitly planted trajectory moves within its own interval');
          }
          last=b;
        }
        out[foot]={keys:k,holds};
      }
      return out;
    }
    const a=phrase(before,'outgoing'),b=phrase(after,'incoming'),seen=new Set();
    for(const j of joins) {
      fields(j,['id','outMs','inMs','blendMs'],'join');
      need(id(j.id)&&!seen.has(j.id.toLowerCase())&&whole(j.blendMs,60,5000)&&whole(j.outMs,0,a.durationMs-j.blendMs)&&
        whole(j.inMs,0,b.durationMs-j.blendMs),'join needs unique id and a complete overlap inside both source phrases');
      seen.add(j.id.toLowerCase());
    }
    return {a,b,joins,maxRootDeltaM,maxRootYawDeltaDeg,maxFootSpeedMps,maxBodySpeedMps,maxDepth};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{a,b,joins,maxRootDeltaM,maxRootYawDeltaDeg,maxFootSpeedMps,maxBodySpeedMps,maxDepth}=m;
    const alternatives=[];
    let picked,work=0,stopped=false;
    const budget=32000;
    function assess(j) {
      const {outMs,inMs,blendMs}=j;
      const events=q=>[...q.body.map(k=>k[0]),...feet.flatMap(f=>[
        ...q[f].keys.map(k=>k[0]),...q[f].holds.flat()])];
      const cuts=[...new Set([0,blendMs,...events(a).map(t=>t-outMs),...events(b).map(t=>t-inMs)])]
        .filter(t=>0<=t&&t<=blendMs).sort((a,b)=>a-b);
      const mid0=cuts[1]/2,f=feet.find(f=>planted(a,f,outMs+mid0)&&planted(b,f,inMs+mid0));
      if(!f)return {state:'blocked',why:'no-common-anchor-sole',intervalMs:[0,cuts[1]]};
      const P=sample(a[f].keys,outMs),Q=sample(b[f].keys,inMs),yawDeg=P.yawDeg-Q.yawDeg;
      const registration={anchor:f,yawDeg,translation:sub(P.pos,yaw(Q.pos,yawDeg))};
      const supported=[],hold=(label,t)=>label==='body'?null:planted(a,label,outMs+t);
      const source=(q,key,t)=>sample(key==='body'?q.body:q[key].keys,t);
      let rootDeltaM=0,rootYawDeltaDeg=0,unresolved;

      function speedGuard(x0,x1,y0,y1,t0,t1,foot) {
        const aV=mul(sub(x1,x0),1000/(t1-t0)),bV=mul(sub(y1,y0),1000/(t1-t0)),dv=sub(bV,aV);
        const dV=norm(dv),k=1000/blendMs,limit=foot==='body'?maxBodySpeedMps:maxFootSpeedMps;
        const velocity=t=>{
          const u=t/blendMs,s=(t-t0)/(t1-t0),d=sub(lerp(y0,y1,s),lerp(x0,x1,s));
          return add(lerp(aV,bV,smooth(u)),mul(d,k*dSmooth(u)));
        };
        function check(lo,hi,depth) {
          if(work>=budget){stopped=true;return {state:'inconclusive',why:'work-budget',intervalMs:[lo,hi],part:foot};}
          work++;
          const mid=(lo+hi)/2,t=[lo,mid,hi],speeds=t.map(x=>norm(velocity(x))),imax=speeds.indexOf(Math.max(...speeds));
          if(speeds[imax]>limit+EPS)return {state:'blocked',why:'blend-speed',part:foot,atMs:t[imax],
            actualMps:speeds[imax],limitMps:limit};
          const w=t.map(x=>smooth(x/blendMs)),d=t.map(x=>k*dSmooth(x/blendMs));
          const maxW=Math.max(w[1]-w[0],w[2]-w[1]),
            maxD=Math.max(Math.abs(d[0]-d[1]),Math.abs(d[2]-d[1]),
              lo<=blendMs/2&&hi>=blendMs/2?Math.abs(1.875*k-d[1]):0);
          const diff=t=>norm(sub(lerp(y0,y1,(t-t0)/(t1-t0)),lerp(x0,x1,(t-t0)/(t1-t0))));
          // Product rule around the center velocity. All difference and
          // velocity terms are bounded on this shared piecewise-linear span.
          const err=maxW*dV+maxD*Math.max(diff(lo),diff(hi))+d[1]*dV*(hi-lo)/2000;
          if(speeds[1]+err<=limit+EPS)return null;
          if(depth===maxDepth)return {state:'inconclusive',why:'speed-precision-cap',part:foot,intervalMs:[lo,hi]};
          const l=check(lo,mid,depth+1);
          if(l?.state==='blocked'||stopped)return l;
          const r=check(mid,hi,depth+1);
          return r?.state==='blocked'?r:l??r;
        }
        return check(t0,t1,0);
      }

      for(let i=1;i<cuts.length;i++) {
        const t0=cuts[i-1],t1=cuts[i],mid=(t0+t1)/2;
        const x=feet.filter(f=>hold(f,mid)),y=feet.filter(f=>planted(b,f,inMs+mid));
        if(x.length!==y.length||x.some((f,k)=>f!==y[k]))
          return {state:'blocked',why:'different-support-phase',intervalMs:[t0,t1],before:x,after:y};
        if(!x.length)return {state:'blocked',why:'unsupported-overlap',intervalMs:[t0,t1]};
        const prior=supported.at(-1);
        if(prior&&prior.feet.join('/')===x.join('/'))prior.toMs=t1;
        else supported.push({fromMs:t0,toMs:t1,feet:x});
        for(const part of ['body',...feet]) {
          const X=[source(a,part,outMs+t0),source(a,part,outMs+t1)],
            Y=[transform(registration,source(b,part,inMs+t0)),transform(registration,source(b,part,inMs+t1))];
          if(part==='body'||x.includes(part))for(let k=0;k<2;k++) {
            const d=norm(sub(X[k].pos,Y[k].pos)),turn=Math.abs(X[k].yawDeg-Y[k].yawDeg);
            if(part==='body') {
              rootDeltaM=Math.max(rootDeltaM,d);rootYawDeltaDeg=Math.max(rootYawDeltaDeg,turn);
              if(d>maxRootDeltaM+EPS||turn>maxRootYawDeltaDeg+EPS)return {state:'blocked',
                why:'root-disagreement',atMs:k?t1:t0,deltaM:d,deltaYawDeg:turn};
            } else if(d>SOLE_TOL||turn>SOLE_TOL)return {state:'blocked',
              why:'planted-sole-disagrees',foot:part,atMs:k?t1:t0,deltaM:d,deltaYawDeg:turn};
          }
          const bad=speedGuard(X[0].pos,X[1].pos,Y[0].pos,Y[1].pos,t0,t1,part);
          if(bad?.state==='blocked'||stopped)return bad;
          unresolved??=bad;
        }
      }
      return unresolved??{state:'compatible',registration,supported,rootDeltaM,rootYawDeltaDeg};
    }

    for(const j of joins) {
      const val=assess(j);
      if(val.state==='compatible')picked??={j,...val};
      alternatives.push({id:j.id,...val});
      if(stopped)break;
    }
    if(!picked)return {...flags,state:alternatives.some(r=>r.state==='inconclusive')?'inconclusive':'blocked',
      reason:stopped?'work-budget':'no-certified-overlap',alternatives,work};
    const {j,supported,registration}=picked,durationMs=j.outMs+b.durationMs-j.inMs;
    const out={...flags,state:'planned',picked:j.id,durationMs,overlap:[j.outMs,j.outMs+j.blendMs],
      registration:{...registration,translation:registration.translation.slice()},
      support:supported.map(x=>({...x,feet:x.feet.slice()})),alternatives:alternatives.map(x=>x.registration?
        {...x,registration:{...x.registration,translation:x.registration.translation.slice()},supported:x.supported.map(k=>({...k,feet:k.feet.slice()}))}:x),
      work,unexaminedJoins:joins.length-alternatives.length};
    originals.set(out,{m,picked,durationMs});
    return out;
  }

  function at(p,t) {
    const q=originals.get(p);
    need(q&&n(t,0,q.durationMs),'use the original successful gaitJoin.plan and a time inside the take');
    const {m:{a,b},picked:{j,registration}}=q,[from,to]=[j.outMs,j.outMs+j.blendMs];
    const part=t<from?'outgoing':t>=to?'incoming':'blend',clock=j.inMs+t-from,w=smooth(clamp((t-from)/j.blendMs,0,1));
    function pose(key) {
      const get=(q,t)=>sample(key==='body'?q.body:q[key].keys,t);
      if(part==='outgoing') {
        const x=get(a,t);
        return {...x,pos:x.pos.slice(),...(key==='body'?{}:{planted:planted(a,key,t)})};
      }
      const y=transform(registration,get(b,clock));
      if(part==='incoming')return {...y,...(key==='body'?{}:{planted:planted(b,key,clock)})};
      const x=get(a,t);
      return {pos:lerp(x.pos,y.pos,w),yawDeg:x.yawDeg+w*(y.yawDeg-x.yawDeg),
        ...(key==='body'?{}:{planted:planted(a,key,t)&&planted(b,key,clock)})};
    }
    return {...flags,state:'modeled',atMs:t,mode:part,body:pose('body'),feet:Object.fromEntries(feet.map(f=>[f,pose(f)]))};
  }
  return {globals:{gaitJoin:{plan,at}}};
}
