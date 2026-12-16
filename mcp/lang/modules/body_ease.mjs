// Make a C2 rehearsal pivot/yaw score from fixed marks, finite timing
// alternatives and explicit derivatives. It never schedules a game task.
import {isProxy} from 'node:util/types';

const tags=['performer easing','jerk limit','arrival timing','smooth marks','dwell','quintic rehearsal','pace control'];
const example='const p=bodyEase.plan({durationMs:3100,stepMs:100,\n'+
  ' marks:[{id:"start",pos:[0,0,1],window:[0,0]},\n'+
  ' {id:"pause",pos:[.9,0,1],window:[700,1600],preferMs:900,holdMs:200},\n'+
  ' {id:"end",pos:[1.8,0,1],window:[2800,3000]}],\n'+
  ' limits:{speedMps:2,accelMps2:6,jerkMps3:35}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeArrival:null,worldClearance:null};
export const api=[{
  name:'bodyEase.plan',tags,
  sig:'bodyEase.plan({durationMs,stepMs?,marks,limits?,maxDepth?,maxWork?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",chosen?,objectiveProven?,search,source,executed:false,runtimeArrival:null}',
  required:['state','search','source','runtimeArrival','worldClearance'],
  summary:'Offline. Choose a smooth authored world pivot/yaw path through timed marks and intentional stops. C2 quintic legs, ordered tangent options, conservative continuous bounds for speed, acceleration, jerk and optional chord deviation. No motion dispatch or runtime evidence. See docs/body-ease.md.',
  example:example+'\nreturn p',
},{
  name:'bodyEase.at',tags,
  sig:'bodyEase.at(originalPlan,atMs,side?)',
  returns:'{state:"modeled",atMs,pos,yawDeg,velocityMps,accelerationMps2,jerkMps3,yawRateDegPerS,source,executed:false,runtimeArrival:null}',
  required:['state','atMs','pos','runtimeArrival','worldClearance'],
  summary:'Offline. Scrub position, unwrapped yaw and authored derivative values at one time. At a join, left/right shows the one-sided jerk; pose, velocity and acceleration agree.',
  example:example+'\nreturn p.state==="planned"?bodyEase.at(p,p.chosen[1].atMs):p',
},{
  name:'bodyEase.curves',tags,
  sig:'bodyEase.curves(originalPlan,offset?,limit?)',
  returns:'{state:"modeled",format:"auteur.body-ease/1",segments,nextOffset,source,executed:false,runtimeArrival:null}',
  required:['state','segments','source','runtimeArrival'],
  summary:'Offline. Page authored quintic Bezier controls [x,y,z,yawDeg] with start/end milliseconds. Full five-degree time curves, not sampled gameplay keys.',
  example:example+'\nreturn p.state==="planned"?bodyEase.curves(p):p',
}];
export const checks=[{name:'bodyEase: move a too-early requested pause to a jerk-compatible time',
  code:example+'\nreturn p.state==="planned"&&p.chosen[1].atMs>900&&bodyEase.at(p,p.chosen[1].atMs).velocityMps.every(v=>v===0);'}];

const EPS=1e-8,ZERO=[0,0,0,0];
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const lin=a=>a.slice(0,3),lerp=(a,b,u)=>add(a,mul(sub(b,a),u)),still=v=>v.every(x=>x===0);
function split(control,u=.5) {
  let q=control,lo=[q[0]],hi=[q.at(-1)];
  while(q.length>1) {
    q=q.slice(1).map((b,i)=>lerp(q[i],b,u));
    lo.push(q[0]);hi.unshift(q.at(-1));
  }
  return [lo,hi];
}
function value(control,u) {
  return u===0?control[0]:u===1?control.at(-1):split(control,u)[0].at(-1);
}
function derivative(c,durationS) {
  return c.slice(1).map((x,i)=>mul(sub(x,c[i]),(c.length-1)/durationS));
}
function distanceTo(a,b,p) {
  const d=sub(b,a),dd=dot(d,d),fraction=dd?Math.max(0,Math.min(1,dot(sub(p,a),d)/dd)):0;
  return norm(sub(p,lerp(a,b,fraction)));
}
function leg(a,b,v,w,t0,t1) {
  const dt=(t1-t0)/1000,p1=add(a,mul(v,dt/5)),p4=sub(b,mul(w,dt/5));
  const controls=[a,p1,sub(mul(p1,2),a),sub(mul(p4,2),b),p4,b];
  const v1=derivative(controls,dt),v2=derivative(v1,dt),v3=derivative(v2,dt);
  // These are analytic identities, but set exact authored endpoint
  // derivatives so tiny subtractive cancellation isn't reported as
  // a speed/acceleration jump at a mathematically identical join.
  v1[0]=v;v1[v1.length-1]=w;v2[0]=ZERO;v2[v2.length-1]=ZERO;
  return {t0,t1,controls,deriv:[v1,v2,v3]};
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('bodyEase: '+why);};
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
    fields(input,['durationMs','stepMs','marks','limits','maxDepth','maxWork'],'plan');
    const {durationMs,stepMs=100,marks,limits={},maxDepth=7,maxWork=32000}=input;
    need(whole(durationMs,150,30000)&&whole(stepMs,25,500)&&whole(maxDepth,1,10)&&whole(maxWork,1,80000)&&
      list(marks,2,12),'need a bounded horizon, timing step, proof limits and 2..12 marks');
    fields(limits,['speedMps','accelMps2','jerkMps3','yawRateDegPerS','yawAccelDegPerS2','yawJerkDegPerS3','chordDeviationM'],'limits');
    const {speedMps=3,accelMps2=8,jerkMps3=60,yawRateDegPerS=160,yawAccelDegPerS2=480,yawJerkDegPerS3=3800,chordDeviationM}=limits;
    need(n(speedMps,.1,30)&&n(accelMps2,.1,150)&&n(jerkMps3,1,5000)&&n(yawRateDegPerS,1,1440)&&n(yawAccelDegPerS2,1,3000)&&
      n(yawJerkDegPerS3,5,60000)&&(chordDeviationM===undefined||n(chordDeviationM,0,30)),'invalid physical-model constraint');
    const names=new Set();
    const rows=marks.map((r,i)=>{
      fields(r,['id','pos','yawDeg','window','holdMs','preferMs','tangents'],'mark');
      const {id:name,pos,yawDeg=0,window,holdMs=0,tangents=[ZERO]}=r;
      need(id(name)&&!names.has(name.toLowerCase())&&vec(pos,3,-250,250)&&n(yawDeg,-1080,1080)&&
        list(window,2,2)&&whole(window[0],0,durationMs)&&whole(window[1],window[0],durationMs)&&whole(holdMs,0,durationMs-window[1]),
        'mark needs distinct name, XYZ, yaw, and feasible start window and dwell');
      names.add(name.toLowerCase());
      if(i===0)need(window[0]===0&&window[1]===0,'the first mark must be pinned at time zero');
      need(list(tangents,1,4)&&tangents.every(v=>list(v,4,4)&&vec(v.slice(0,3),3,-30,30)&&n(v[3],-1440,1440)),
        'each tangent is [vx,vy,vz,yawRate]');
      if(i===0||i===marks.length-1||holdMs>0)need(tangents.length===1&&still(tangents[0]),
        'opening, ending and intentional dwell marks require one zero tangent');
      const [a,b]=window,preferred=r.preferMs??Math.round((a+b)/2),count=Math.ceil((b-a)/stepMs)+1;
      need(whole(preferred,a,b)&&count<=16,'preferMs must lie in the window and there may be at most sixteen starts');
      const options=Array.from({length:count},(_,i)=>Math.min(b,a+i*stepMs))
        .flatMap(atMs=>tangents.map((tangent,rank)=>({atMs,tangent,rank,error:Math.abs(atMs-preferred)})));
      return {id:name,pos:[...pos,yawDeg],holdMs,options};
    });
    return {durationMs,rows,maxDepth,maxWork,bounds:[[speedMps,yawRateDegPerS],[accelMps2,yawAccelDegPerS2],[jerkMps3,yawJerkDegPerS3]],
      chordDeviationM};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{durationMs,rows,maxDepth,maxWork,bounds,chordDeviationM}=m;
    const search={work:0,edges:0,uncertainEdges:0,maxWork};
    const labels=[['speed','yaw-rate'],['acceleration','yaw-acceleration'],['jerk','yaw-jerk']];
    const budget=Symbol('proof-budget');
    function spend(){if(search.work>=maxWork)throw budget;search.work++;}
    function prove(c) {
      const start=lin(c.controls[0]),end=lin(c.controls.at(-1));
      function visit(control,d,p,q,level) {
        spend();
        let proved=true;
        for(const [i,v] of d.entries()) {
          const [limit,angular]=bounds[i];
          for(const [u,t] of [[0,p],[.5,(p+q)/2],[1,q]]) {
            const x=value(v,u),s=norm(lin(x)),yaw=Math.abs(x[3]);
            if(s>limit+EPS||yaw>angular+EPS)return {state:'blocked',why:s>limit+EPS?labels[i][0]:labels[i][1],
              atMs:t,actual:s>limit+EPS?s:yaw,limit:s>limit+EPS?limit:angular};
          }
          if(v.some(x=>norm(lin(x))>limit+EPS||Math.abs(x[3])>angular+EPS))proved=false;
        }
        if(chordDeviationM!==undefined) {
          const gap=x=>distanceTo(start,end,lin(x));
          for(const [u,t] of [[0,p],[.5,(p+q)/2],[1,q]]) {
            const d=gap(value(control,u));
            if(d>chordDeviationM+EPS)return {state:'blocked',why:'chord-deviation',atMs:t,actual:d,limit:chordDeviationM};
          }
          if(control.some(x=>gap(x)>chordDeviationM+EPS))proved=false;
        }
        if(proved)return {state:'compatible'};
        if(level===maxDepth)return {state:'inconclusive',why:'precision-cap',spanMs:[p,q]};
        const mid=(p+q)/2,c1=split(control),dirs=d.map(x=>split(x));
        const l=visit(c1[0],dirs.map(x=>x[0]),p,mid,level+1);
        if(l.state==='blocked')return l;
        const r=visit(c1[1],dirs.map(x=>x[1]),mid,q,level+1);
        return r.state==='blocked'?r:l.state==='inconclusive'?l:r;
      }
      return visit(c.controls,c.deriv,c.t0,c.t1,0);
    }
    const edgeCache=rows.slice(1).map(()=>new Map()),cases=[];
    function edge(i,ai,bi) {
      const key=ai*64+bi,cache=edgeCache[i];
      if(cache.has(key))return cache.get(key);
      const a=rows[i],b=rows[i+1],A=a.options[ai],B=b.options[bi],from=A.atMs+a.holdMs,to=B.atMs;
      search.edges++;
      let val;
      if(to-from<25)val={state:'blocked',why:'branch-overlap',overlapMs:from-to};
      else {
        const c=leg(a.pos,b.pos,A.tangent,B.tangent,from,to);
        const cert=prove(c);
        val={...cert,curve:cert.state==='blocked'?null:c};
        if(val.state==='inconclusive')search.uncertainEdges++;
      }
      if(val.state!=='compatible'&&cases.length<12) {
        const {curve:_omit,...short}=val;
        cases.push({from:a.id,to:b.id,fromMs:from,toMs:to,...short});
      }
      cache.set(key,val);return val;
    }
    const better=(a,b)=>!b||a.error<b.error||a.error===b.error&&a.rank<b.rank;
    function solve(allowUncertain) {
      let frontier=rows[0].options.map((v,i)=>({i,prev:null,error:v.error,rank:v.rank}));
      for(const [j,row] of rows.slice(1).entries()) {
        const next=[];
        for(const [i,v] of row.options.entries()) {
          let best;
          for(const old of frontier) {
            spend();
            const p=edge(j,old.i,i);
            if(p.state==='blocked'||p.state==='inconclusive'&&!allowUncertain)continue;
            const candidate={i,prev:old,curve:p.curve,error:old.error+v.error,rank:old.rank+v.rank};
            if(better(candidate,best))best=candidate;
          }
          if(best)next.push(best);
        }
        frontier=next;
        if(!frontier.length)return null;
      }
      return frontier.reduce((a,b)=>better(b,a)?b:a);
    }

    try {
      const safe=solve(false),optimistic=search.uncertainEdges||!safe?solve(true):safe;
      if(!safe)return {...flags,state:optimistic?'inconclusive':'blocked',
        reason:optimistic?'unproven-curve-interval':'no-compatible-slate',witnesses:cases,search};
      const links=[];
      for(let x=safe;x;x=x.prev)links.push(x);
      links.reverse();
      const chosen=[],curves=[];
      for(const [i,x] of links.entries()) {
        const r=rows[i],o=r.options[x.i],tail=i===links.length-1?durationMs:o.atMs+r.holdMs;
        chosen.push({id:r.id,atMs:o.atMs,dwellUntilMs:tail,tangent:o.tangent.slice()});
        if(x.curve)curves.push(x.curve);
        if(tail>o.atMs)curves.push(leg(r.pos,r.pos,ZERO,ZERO,o.atMs,tail));
      }
      const out={...flags,state:'planned',durationMs,chosen,cost:{timingErrorMs:safe.error,tangentPenalty:safe.rank},
        objectiveProven:!better(optimistic,safe),search};
      originals.set(out,{durationMs,curves});
      return out;
    } catch(e) {
      if(e!==budget)throw e;
      return {...flags,state:'inconclusive',reason:'work-budget',search};
    }
  }

  function original(p) {
    const q=originals.get(p);
    need(q,'use the original successful bodyEase.plan in this run');
    return q;
  }
  function at(p,t,side) {
    const q=original(p),last=q.durationMs;
    need(n(t,0,last),'atMs must lie in the take');
    if(side===undefined)side=t===last?'left':'right';
    need(side==='left'&&t>0||side==='right'&&t<last,'select an existing left/right time limit');
    const c=q.curves.find(x=>side==='left'?x.t0<t&&t<=x.t1:x.t0<=t&&t<x.t1);
    const u=(t-c.t0)/(c.t1-c.t0),pos=value(c.controls,u),[v,a,j]=c.deriv.map(d=>value(d,u));
    return {...flags,state:'modeled',atMs:t,side,pos:lin(pos),yawDeg:pos[3],velocityMps:lin(v),
      accelerationMps2:lin(a),jerkMps3:lin(j),yawRateDegPerS:v[3],yawAccelDegPerS2:a[3],yawJerkDegPerS3:j[3]};
  }
  function curves(p,offset=0,limit=8) {
    const {curves}=original(p);
    need(whole(offset,0,curves.length)&&whole(limit,1,12),'invalid curve page');
    return {...flags,state:'modeled',format:'auteur.body-ease/1',
      segments:curves.slice(offset,offset+limit).map(c=>({fromMs:c.t0,toMs:c.t1,controls:c.controls.map(x=>x.slice())})),
      nextOffset:offset+limit<curves.length?offset+limit:null};
  }
  return {globals:{bodyEase:{plan,at,curves}}};
}
