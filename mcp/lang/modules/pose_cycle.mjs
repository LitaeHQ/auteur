// Offline recovery and rehearsal of a periodic upright multi-prop motion.
import {isProxy} from 'node:util/types';

const tags=['loop','seamless motion','cyclic motion','period recovery','repeated cue','animation loop','winding','closing pose'];
const ex=`const rows=Array.from({length:62},(_,i)=>{
 const t=i*100,a=t*Math.PI/1000;
 return {startMs:t,endMs:t+4,poses:{lantern:{pos:[Math.cos(a),Math.sin(a),1],rotDeg:[0,0,t*.18]}}};
});
const fit=poseCycle.fit({frames:rows,roles:["lantern"],holdoutStart:41,periodsMs:[1900,2000,2100]});
if(fit.state!=="fitted") return fit;
const placed=poseCycle.place(fit.score,{anchor:{origin:[10,9,0],headingDeg:90},timeScale:2,repeats:2});`;
export const api=[{
  name:'poseCycle.fit',tags,sig:'poseCycle.fit({frames,roles,holdoutStart,periodsMs,phases?,anchor?,limits?})',
  returns:'{state:"fitted"|"blocked"|"inconclusive",source,executed:false,summary,alternatives,score?,visualConfirmed:null}',
  required:['state','source','executed','summary','alternatives','visualConfirmed'],
  summary:'Offline. Test finite candidate periods against supplied ordered upright pose samples of up to four roles and withheld later repetitions. Periodic cubic pivot/yaw score checks sampled pose and secants, possible yaw winding, weak movement, competing nonharmonic periods and actual portable precision. Not an engine loop, prove-no-jump, or game motion verifier. See docs/pose-cycle.md.',
  example:ex+'\nreturn fit',
},{
  name:'poseCycle.place',tags,sig:'poseCycle.place(score,{anchor,timeScale?,repeats?,maxSpeedMps?,maxYawRateDegPerS?})',
  returns:'{state:"modeled"|"blocked",source,executed:false,periodMs,durationMs,seam,rates,visualConfirmed:null}',
  required:['state','source','executed','seam','rates'],
  summary:'Offline. Transfer a supplied periodic upright draft to another stage and tempo. Periodic world-pivot/yaw model closes pose and first derivative exactly; conservative continuous segment velocity bounds screen optional limits. No collision, physics, playback, interpolation of actual footage or game calls. Scrub with poseCycle.at.',
  example:ex+'\nreturn placed',
},{
  name:'poseCycle.at',tags,sig:'poseCycle.at(placement,atMs)',
  returns:'{state:"predicted",source,executed:false,atMs,phase,poses,rates,visualConfirmed:null}',
  required:['state','source','executed','poses','rates'],
  summary:'Offline. Scrub original same-script periodic placement at an authored time, including either side of the wrap. Yaw wraps for pose, derivatives are unwrapped rates. A blocked model can be examined but not dispatched.',
  example:ex+'\nreturn poseCycle.at(placed,4000)',
}];
export const checks=[{name:'a full lantern winding closes its exact modeled position and rate after transfer',
  code:ex+'\nreturn fit.summary.periodMs===2000 && placed.seam.positionM===0 && placed.seam.velocityMps===0 && placed.executed===false;',
}];

const eps=1e-8, format='auteur.pose-cycle/1';
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const len=a=>Math.hypot(...a);
const blend=(a,b,u)=>add(a,mul(sub(b,a),u));
const wrap=x=>((x+180)%360+360)%360-180;
const offset=(t,p)=>((t%p)+p)%p;
const round=(x,p=5)=>+x.toFixed(p)||0, wire=x=>round(x,3);
const common=()=>({source:'provided',executed:false,visualConfirmed:null,worldClearance:null,semanticVerdict:null});
const axes=['positionM','yawDeg','speedDeltaMps','yawRateDeltaDegPerS'];
function turn(p,deg) {
  const x=deg*Math.PI/180,c=Math.cos(x),s=Math.sin(x);
  return [c*p[0]-s*p[1],s*p[0]+c*p[1],p[2]];
}
function longitudinal(a,b){return len(sub(a.slice(0,3),b.slice(0,3)));}

// Internal curves [phase station][role][x,y,z,unwrapped yaw], with a
// per-role winding count giving yaw-only difference after one period.
function curves(knots,winding) {
  const p=knots.length;
  const get=(i,j)=>{
    const loop=Math.floor(i/p),v=knots[offset(i,p)][j];
    return [...v.slice(0,3),v[3]+360*loop*winding[j]];
  };
  return Array.from({length:p},(_,i)=>winding.map((_,j)=>{
    const a=get(i,j),b=get(i+1,j),va=mul(sub(b,get(i-1,j)),.5),vb=mul(sub(get(i+2,j),a),.5);
    // Bezier derivative control vectors bound the whole continuous segment,
    // including overshoot above either endpoint speed.
    return {a,b,va,vb,dm:sub(sub(mul(sub(b,a),3),va),vb)};
  }));
}
function cubic(q,u) {
  // Horner form preserves exactly the supplied seam endpoint data.
  if(u===0)return {v:q.a,d:q.va};
  if(u===1)return {v:q.b,d:q.vb};
  const u2=u*u,u3=u2*u,u0=1-u;
  const v=add(add(mul(q.a,2*u3-3*u2+1),mul(q.va,u3-2*u2+u)),
    add(mul(q.b,-2*u3+3*u2),mul(q.vb,u3-u2)));
  const d=add(add(mul(q.va,u0*u0),mul(q.dm,2*u0*u)),mul(q.vb,u2));
  return {v,d};
}
function atTime(data,time) {
  const whole=time/data.period, close=Math.round(whole);
  const loop=Math.abs(whole-close)<1e-10?close:Math.floor(whole);
  const phase=Math.abs(whole-close)<1e-10?0:whole-loop;
  const k=data.curve.length, s=phase*k,i=Math.min(k-1,Math.floor(s)),u=s-i;
  return {phase,loop,rows:data.curve[i].map(({a,b,va,vb,dm},j)=>{
    const q=cubic({a,b,va,vb,dm},u);
    return {v:[...q.v.slice(0,3),q.v[3]+360*loop*data.winding[j]],d:mul(q.d,1000*k/data.period)};
  })};
}
function getAt(rows,t) {
  const i=rows.findIndex(o=>o.t>=t);
  if(i<0)return null;
  if(i===0||rows[i].t===t)return rows[i].v;
  const a=rows[i-1],b=rows[i],u=(t-a.t)/(b.t-a.t);
  return a.v.map((p,j)=>blend(p,b.v[j],u));
}
function phaseGap(rows,p) {
  const a=rows.map(z=>offset(z.t,p)).sort((x,y)=>x-y);
  return Math.max(a[0]+p-a.at(-1),...a.slice(1).map((x,i)=>x-a[i]))/p;
}

export function install({GtaError}) {
  const placements=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('pose cycle: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');return d?.value;
  }
  function plain(o) {
    if(!o||typeof o!=='object'||Array.isArray(o)||isProxy(o))return false;
    const p=Object.getPrototypeOf(o);
    return p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null;
  }
  function record(o,names,where) {
    need(plain(o),'need a plain '+where+' record');
    const ks=Reflect.ownKeys(o);
    need(ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected '+where+' fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function vec(v,max,why) {
    const a=array(v,3,3,why);need(a.every(t=>n(t,-max,max)),why);return a;
  }
  function anchor(o) {
    const {origin,headingDeg=0}=record(o,['origin','headingDeg'],'anchor');
    need(n(headingDeg,-360,360),'anchor heading must be ±360°');
    return {p:vec(origin,1e5,'anchor needs bounded world XYZ'),yaw:headingDeg};
  }
  function rolesOf(o) {
    const r=array(o,1,4,'use 1..4 distinct named roles');
    need(r.every(id)&&new Set(r).size===r.length,'need distinct named roles');return r;
  }
  function read(o,roles,f) {
    const row=record(o,['startMs','endMs','poses'],'frame');
    need(n(row.startMs,0,Number.MAX_SAFE_INTEGER)&&n(row.endMs,row.startMs,Number.MAX_SAFE_INTEGER),'give finite ordered read brackets');
    need(row.poses===undefined||plain(row.poses),'frame poses must be an object or omitted for missing evidence');
    for(const k of Object.keys(row.poses??{}))need(roles.includes(k),`frame poses name "${k}", and the roles are ${roles.join(', ')}`);
    const samples=roles.map(name=>{
      const v=row.poses?value(row.poses,name):null;
      if(v==null)return null;
      const {pos,rotDeg}=record(v,['pos','rotDeg'],'pose');
      const p=turn(sub(vec(pos,1e5,'pose needs bounded world XYZ'),f.p),-f.yaw);
      const [x,y,z]=vec(rotDeg,3600,'pose needs order-2 XYZ degrees');
      need(p.every(v=>n(v,-1000,1000)),'poses must be within ±1000 m of their authored anchor');
      return {p,pitch:wrap(x),roll:wrap(y),yaw:wrap(z-f.yaw)};
    });
    return {start:row.startMs,end:row.endMs,samples};
  }

  function fit(raw) {
    const {frames,roles:r,periodsMs,holdoutStart,phases=12,anchor:f={origin:[0,0,0]},limits={}}=
      record(raw,['frames','roles','periodsMs','holdoutStart','phases','anchor','limits'],'fit input');
    const roles=rolesOf(r), src=anchor(f);
    const periods=array(periodsMs,1,16,'supply 1..16 distinct candidate periods');
    need(periods.every(x=>int(x,250,10000))&&new Set(periods).size===periods.length&&int(phases,6,18),
      'give unique 250–10000 ms periods and 6..18 modeled phase knots');
    const {positionM=.08,yawDeg=6,speedDeltaMps=.7,yawRateDeltaDegPerS=40,maxReadMs=65,maxGapMs=350,
      maxPhaseGap=.24,minMotionM=.1,minMotionDeg=15,maxTiltDeg=1,maxYawStepDeg=110,periodMergeMs=8}=
      record(limits,['positionM','yawDeg','speedDeltaMps','yawRateDeltaDegPerS','maxReadMs','maxGapMs',
        'maxPhaseGap','minMotionM','minMotionDeg','maxTiltDeg','maxYawStepDeg','periodMergeMs'],'fit limits');
    need(n(positionM,.001,8)&&n(yawDeg,.1,45)&&n(speedDeltaMps,.01,200)&&n(yawRateDeltaDegPerS,1,2000)&&
      n(maxReadMs,0,500)&&n(maxGapMs,20,1500)&&n(maxPhaseGap,.08,.32)&&n(minMotionM,.001,20)&&n(minMotionDeg,1,180)&&
      n(maxTiltDeg,0,5)&&n(maxYawStepDeg,5,170)&&int(periodMergeMs,0,40),'invalid periodic fit thresholds');
    const source=array(frames,18,120,'supply 18..120 pose rows').map(o=>read(o,roles,src));
    need(int(holdoutStart,12,source.length-6),'reserve at least six observations for checks and twelve for fit');
    const head=source.slice(0,holdoutStart),tail=source.slice(holdoutStart);
    const begin=source[0].start, shift=(source[0].end-begin)/2;
    const summary={rows:source.length,fitRows:head.length,holdoutRows:tail.length,roles:roles.length,phaseKnots:phases};
    const no=(state,reason,extras={})=>({...common(),state,reason,summary,alternatives:[],...extras});
    const rows=[];
    for(const [i,s] of source.entries()) {
      if(i)need(s.start>source[i-1].end,'read brackets must be ordered and non-overlapping');
      if(s.end-s.start>maxReadMs)return no('inconclusive','wide-read-bracket',{problemRow:i});
      if(i&&s.end-source[i-1].start>maxGapMs)return no('inconclusive','wide-sample-gap',{problemRow:i});
      const t=s.start-begin+(s.end-s.start)/2-shift;
      const poses=[];
      for(const [j,z] of s.samples.entries()) {
        if(z===null)return no('inconclusive','missing-role-read',{problemRow:i,roleIndex:j});
        if(Math.max(Math.abs(z.pitch),Math.abs(z.roll))>maxTiltDeg+eps)return no('inconclusive','non-upright-role',{problemRow:i,roleIndex:j});
        const dy=i?wrap(z.yaw-rows[i-1].v[j][3]):0;
        if(Math.abs(dy)>maxYawStepDeg+eps)return no('inconclusive','ambiguous-yaw-step',{problemRow:i,roleIndex:j});
        poses.push([...z.p,i?rows[i-1].v[j][3]+dy:z.yaw]);
      }
      rows.push({t,v:poses,index:i});
    }
    const a=rows.slice(0,holdoutStart), b=rows.slice(holdoutStart), caps=[positionM,yawDeg,speedDeltaMps,yawRateDeltaDegPerS];
    function check(input,data) {
      const maxima=[0,0,0,0];
      let prev=null,first=null;
      for(const row of input) {
        const predicted=atTime(data,row.t).rows.map(z=>z.v);
        for(let j=0;j<roles.length;j++) {
          const v=row.v[j], q=predicted[j];
          const metrics=[longitudinal(v,q),Math.abs(wrap(v[3]-q[3])),0,0];
          if(prev) {
            const dt=(row.t-prev.time)/1000,pv=sub(v,prev.actual[j]),qv=sub(q,prev.calculated[j]),dv=sub(pv,qv);
            metrics[2]=len(dv.slice(0,3))/dt;metrics[3]=Math.abs(dv[3])/dt;
          }
          for(let k=0;k<caps.length;k++) {
            maxima[k]=Math.max(maxima[k],metrics[k]);
            if(!first&&metrics[k]>caps[k]+eps)first={row:row.index,roleIndex:j,measure:axes[k],value:round(metrics[k]),limit:caps[k]};
          }
        }
        prev={time:row.t,actual:row.v,calculated:predicted};
      }
      return {peaks:Object.fromEntries(axes.map((k,i)=>[k,round(maxima[i])])),first,
        cost:maxima.reduce((s,v,i)=>s+v/caps[i],0)};
    }
    function evaluate(period) {
      const base={periodMs:period};
      function fail(reason,extra={},contradiction=false){return {summary:{...base,state:contradiction?'rejected':'inconclusive',reason,...extra}};}
      // Use only fitting data to create the score; holdout is stricter than
      // an endpoint comparison and must span a full, distinct time interval.
      if(a.at(-1).t<2*period||b.at(-1).t-b[0].t<period)return fail('insufficient-repeated-span');
      const repeated=a.filter(z=>z.t>=period);
      const fitPhaseGap=phaseGap(repeated,period),checkPhaseGap=phaseGap(b,period);
      if(Math.max(fitPhaseGap,checkPhaseGap)>maxPhaseGap+eps)
        return fail('insufficient-phase-coverage',{fitPhaseGap:round(fitPhaseGap),holdoutPhaseGap:round(checkPhaseGap)});
      const end=getAt(a,period), start=a[0].v;
      const winding=end.map((p,i)=>Math.round((p[3]-start[i][3])/360));
      if(winding.some(v=>Math.abs(v)>2))return fail('unsupported-winding');
      const closure=end.findIndex((v,i)=>longitudinal(v,start[i])>positionM+eps||
        Math.abs(v[3]-start[i][3]-360*winding[i])>yawDeg+eps);
      if(closure>=0)return fail('observed-seam-does-not-close',{roleIndex:closure,positionM:round(longitudinal(end[closure],start[closure])),
        yawDeg:round(Math.abs(wrap(end[closure][3]-start[closure][3])))},true);
      const raw=a.filter(z=>z.t<=period).map(z=>z.v).concat([end]);
      if(!raw.some(row=>row.some((p,i)=>longitudinal(p,start[i])>=minMotionM||Math.abs(p[3]-start[i][3])>=minMotionDeg)))
        return fail('insufficient-motion');
      const knots=Array.from({length:phases},(_,k)=>getAt(a,k*period/phases).map(v=>v.map(wire)));
      const portable=knots.every((q,i)=>q.every((p,j)=>{
        const next=i<knots.length-1?knots[i+1][j][3]:knots[0][j][3]+360*winding[j];
        return Math.abs(next-p[3])<180-eps&&n(p[3],-1440,1440);
      }));
      if(!portable)return fail('portable-angular-branch-or-domain');
      const d={period,winding,curve:curves(knots,winding)};
      const f=check(a,d),h=check(b,d);
      if(f.first||h.first)return fail(f.first?'fit-pose-or-secant-disagrees':'holdout-pose-or-secant-disagrees',
        {fit:f.peaks,holdout:h.peaks,firstMismatch:f.first??h.first},true);
      return {summary:{...base,state:'compatible',fit:f.peaks,holdout:h.peaks,fitPhaseGap:round(fitPhaseGap),
        holdoutPhaseGap:round(checkPhaseGap)},score:{format,roles,periodMs:period,winding,knots:knots.map(k=>k.flat())},cost:f.cost};
    }
    periods.sort((a,b)=>a-b);
    const tried=periods.map(evaluate), alternatives=tried.map(t=>t.summary), good=tried.filter(t=>t.score);
    if(!good.length) {
      const contradicted=alternatives.some(d=>d.state==='rejected');
      return no(contradicted?'blocked':'inconclusive',contradicted?'no-compatible-supplied-period':'insufficient-period-evidence',{alternatives});
    }
    const first=good[0].score.periodMs;
    const cluster=good.filter(z=>z.score.periodMs-first<=periodMergeMs).sort((a,b)=>a.cost-b.cost);
    const picked=cluster[0], p=picked.score.periodMs, distinct=good.filter(z=>{
      const q=z.score.periodMs;
      return q-first>periodMergeMs&&!cluster.some(v=>Math.abs(q-Math.round(q/v.score.periodMs)*v.score.periodMs)<=periodMergeMs);
    });
    if(distinct.length)return no('inconclusive','distinct-compatible-periods',{alternatives});
    return {...common(),state:'fitted',summary:{...summary,periodMs:p,
      harmonicPeriodsMs:good.filter(z=>z.score.periodMs-first>periodMergeMs).map(z=>z.score.periodMs),
      phaseEvidence:'supplied-centres-only'},score:picked.score,alternatives};
  }

  function fromScore(o) {
    const {format:tag,roles:r,periodMs,winding:w,knots:k}=record(o,['format','roles','periodMs','winding','knots'],'cycle score');
    need(tag===format&&int(periodMs,250,10000),'invalid portable cycle score or period');
    const roles=rolesOf(r), winding=array(w,roles.length,roles.length,'give one winding per role');
    need(winding.every(x=>int(x,-2,2)),'winding must be ±2 full turns');
    const knots=array(k,6,18,'give 6..18 cycle knots').map(o=>{
      const p=array(o,roles.length*4,roles.length*4,'each knot needs XYZ and unwrapped yaw for all roles');
      return roles.map((_,i)=>{
        const local=p.slice(i*4,i*4+4);
        need(local.slice(0,3).every(x=>n(x,-1000,1000))&&n(local[3],-1440,1440),'unbounded portable pose knot');
        return local;
      });
    });
    // Match the source witness branch guard: a portable score should not
    // manufacture unobserved rotations between phase knots.
    const next=(i,j)=>i<knots.length-1?knots[i+1][j][3]:knots[0][j][3]+360*winding[j];
    need(knots.every((q,i)=>q.every((p,j)=>Math.abs(next(i,j)-p[3])<180-eps)),'each angular knot interval must be shorter than a half-turn');
    return {roles,winding,knots,periodMs};
  }
  function place(score,options) {
    const s=fromScore(score);
    const {anchor:f,timeScale=1,repeats=1,maxSpeedMps,maxYawRateDegPerS}=
      record(options,['anchor','timeScale','repeats','maxSpeedMps','maxYawRateDegPerS'],'placement');
    const a=anchor(f);
    need(n(timeScale,.25,4)&&int(repeats,1,12)&&(maxSpeedMps===undefined||n(maxSpeedMps,.01,250))&&
      (maxYawRateDegPerS===undefined||n(maxYawRateDegPerS,.1,10000)),'invalid transfer tempo, repetition or rate limit');
    const period=wire(s.periodMs*timeScale),duration=wire(period*repeats);
    need(n(duration,1,120000),'transferred duration exceeds 120 s');
    const curve=curves(s.knots,s.winding), data={...s,period,curve,a,duration};
    let speed=0,yaw=0;
    for(const row of curve)for(const p of row)for(const d of [p.va,p.dm,p.vb]) {
      speed=Math.max(speed,len(d.slice(0,3))*1000*curve.length/period);
      yaw=Math.max(yaw,Math.abs(d[3])*1000*curve.length/period);
    }
    // Compare the actual cubic endpoint and start, removing only the
    // declared complete yaw turns. The seam claims the model and nothing else.
    let dp=0,da=0,dv=0,dw=0;
    for(const [j,c] of curve[0].entries()) {
      const head=cubic(c,0),tail=cubic(curve.at(-1)[j],1);
      dp=Math.max(dp,longitudinal(head.v,tail.v));da=Math.max(da,Math.abs(wrap(tail.v[3]-head.v[3])));
      dv=Math.max(dv,len(sub(head.d.slice(0,3),tail.d.slice(0,3)))*1000*curve.length/period);
      dw=Math.max(dw,Math.abs(head.d[3]-tail.d[3])*1000*curve.length/period);
    }
    const bad=(maxSpeedMps!==undefined&&speed>maxSpeedMps+eps?'modeled-speed-bound':
      maxYawRateDegPerS!==undefined&&yaw>maxYawRateDegPerS+eps?'modeled-yaw-rate-bound':null);
    const result={...common(),state:bad?'blocked':'modeled',periodMs:period,durationMs:duration,
      seam:{positionM:round(dp),yawDeg:round(da),velocityMps:round(dv),yawRateDegPerS:round(dw)},
      rates:{linearBoundMps:round(speed),yawBoundDegPerS:round(yaw),method:'cubic-derivative-control-hull'},
      ...(bad?{reason:bad}:{})};
    placements.set(result,data);return result;
  }

  function at(receipt,atMs) {
    const p=placements.get(receipt);
    need(p,'use the original placed cycle in the same script');
    need(n(atMs,0,p.duration),'scrub inside the placed cycle score');
    const x=atTime(p,atMs);
    const poses=Object.fromEntries(p.roles.map((id,j)=>{
      const v=x.rows[j].v;
      return [id,{pos:add(p.a.p,turn(v.slice(0,3),p.a.yaw)).map(z=>round(z)),rotDeg:[0,0,round(wrap(v[3]+p.a.yaw))]}];
    }));
    const rates=Object.fromEntries(p.roles.map((id,j)=>{
      const v=x.rows[j].d;
      return [id,{velocityMps:turn(v.slice(0,3),p.a.yaw).map(z=>round(z)),yawDegPerS:round(v[3])}];
    }));
    return {...common(),state:'predicted',atMs:round(atMs),phase:round(x.phase),loop:x.loop,poses,rates};
  }
  return {globals:{poseCycle:{fit,place,at}}};
}
