// Reconstruct/reuse supplied multi-subject pose traces. Never dispatch or authenticate.
import {isProxy} from 'node:util/types';

const tags=['motion score','reuse take','motion transfer','keyframe fitting','choreography','retiming','formation','relocate prop animation'];
const ex=`const rows=[0,.25,.5,.75,1].map((x,i)=>({startMs:i*100,endMs:i*100+10,poses:{
  cart:{pos:[x,0,1],rotDeg:[0,0,0]},sign:{pos:[x,1,1],rotDeg:[0,0,0]}
}}));
const fit=motionScore.fit({roles:[{id:"cart",radiusM:.25},{id:"sign",radiusM:.18}],frames:rows,anchor:{origin:[0,0,1]}});
const plan=motionScore.place(fit.draft,{anchor:{origin:[10,5,0],headingDeg:90},timeScale:2});`;
export const api=[{
  name:'motionScore.fit',tags,sig:'motionScore.fit({roles,frames,anchor,pins?,maxKeys?,limits?})',
  returns:'{state:"fitted"|"inconclusive"|"blocked",source,executed:false,summary,detail?,draft?}',
  required:['state','source','executed','summary'],
  summary:'Offline. Find the smallest shared set of synchronized keyframes modeling 2–64 supplied samples of up to four actor or prop roots in the named stage frame. Preserve individual position/orientation and pairwise formation at supplied sample midpoints, plus pinned rows. Detect inadequate timestamp gaps and ambiguous half-turns. Portable draft is non-executable. See docs/motion-score.md.',
  example:ex+'\nreturn fit',
},{
  name:'motionScore.place',tags,sig:'motionScore.place(draft, {anchor,timeScale?,clearanceM?,keepOut?,maxSpeedMps?,maxTurnDegPerS?})',
  returns:'{state:"modeled"|"blocked",source,executed:false,durationMs,maxSpeedMps,maxTurnDegPerS,clearance,firstConflict?,worldClearance:null}',
  required:['state','source','executed','durationMs','clearance'],
  summary:'Offline. Reposition a compact score with another yaw-and-origin stage frame and retime it without changing formation. Screen continuous model-linear pivot paths with explicit spherical bounds against declared keep-outs and each other; optionally enforce peak translation/turn rate. No actual clearance, movement, collision providers or execution. Scrub with motionScore.at.',
  example:ex+'\nreturn plan',
},{
  name:'motionScore.at',tags,sig:'motionScore.at(placement, atMs)',
  returns:'{state:"predicted",source,executed:false,atMs,poses,worldClearance:null,visualConfirmed:null}',
  required:['state','source','executed','atMs','poses'],
  summary:'Offline. Scrub the original same-script motionScore.place result (including a blocked placement) for supplied model world positions and order-2 XYZ orientations. Positions interpolate linearly; rotations use shortest arcs, not componentwise Euler. Never a dispatchable timeline or a game observation.',
  example:ex+'\nreturn motionScore.at(plan,400)',
}];
export const checks=[{name:'reuse a formation with a quarter-turn transfer and stretched timing',
  code:ex+'\nconst s=motionScore.at(plan,400); return fit.summary.keys===2 && plan.state==="modeled" && s.poses.cart.pos[0]===10 && s.poses.cart.pos[1]===5.5 && s.poses.sign.pos[0]===9;',
}];

const format='auteur.motion-score/1', rad=Math.PI/180, epsilon=1e-8, maxOrientArc=179;
const num=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const whole=(n,lo,hi)=>Number.isInteger(n)&&num(n,lo,hi);
const id=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), len=a=>Math.hypot(...a);
const clamp=(x,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,x));
const round=x=>+(x.toFixed(6))||0, out=x=>x.map(round);
const wire=x=>+(x.toFixed(3))||0;
const lerp=(a,b,f)=>add(a,mul(sub(b,a),f));
const norm=a=>mul(a,1/len(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// Quaternions [x,y,z,w] in GTA rotation order 2 = Rz Rx Ry.
const qmul=(a,b)=>{
  const u=a.slice(0,3),v=b.slice(0,3),w=add(add(mul(v,a[3]),mul(u,b[3])),cross(u,v));
  return [...w,a[3]*b[3]-dot(u,v)];
};
const qinv=q=>[-q[0],-q[1],-q[2],q[3]];
const axisQ=(angle,axis)=>Array.from({length:4},(_,i)=>i===axis?Math.sin(angle*rad/2):i===3?Math.cos(angle*rad/2):0);
const eulerQ=([x,y,z])=>norm(qmul(axisQ(z,2),qmul(axisQ(x,0),axisQ(y,1))));
const linearQuatLimit=.999999;
const qangle=(a,b)=>2*Math.acos(clamp(Math.abs(dot(a,b)),0,1))/rad;
function peakTurn(a,b) {
  const d=clamp(Math.abs(dot(a,b)),0,1), ang=Math.acos(d);
  // Spherical interpolation has constant angular rate. The tiny-angle
  // normalized linear fallback has its largest rate at the midpoint.
  return (d>linearQuatLimit?4*Math.tan(ang/2):2*ang)/rad;
}
function slerp(a,b,f) {
  let d=dot(a,b);
  if(d<0){d=-d;b=mul(b,-1);}
  if(d>linearQuatLimit) return norm(lerp(a,b,f));
  const ang=Math.acos(clamp(d)), n=Math.sin(ang);
  return norm(add(mul(a,Math.sin((1-f)*ang)/n),mul(b,Math.sin(f*ang)/n)));
}
function turn(q,p) {
  const x=q.slice(0,3), v=mul(cross(x,p),2);
  return add(p,add(mul(v,q[3]),cross(x,v)));
}
function angles(q) {
  const [a,b,c]=[[1,0,0],[0,1,0],[0,0,1]].map(v=>turn(q,v));
  const pole=Math.hypot(b[0],b[1])<1e-8;
  return [Math.atan2(b[2],Math.hypot(b[0],b[1]))/rad,
    pole?0:Math.atan2(-a[2],c[2])/rad,(pole?Math.atan2(a[1],a[0]):Math.atan2(-b[0],b[1]))/rad];
}
const lerpPose=(a,b,f)=>({p:lerp(a.p,b.p,f),q:slerp(a.q,b.q,f)});
const projected=(a,b)=>{const d=sub(b,a), l=dot(d,d), f=l>0?clamp(-dot(a,d)/l,0,1):0;return {f,distance:len(lerp(a,b,f))};};
const common=()=>({source:'provided',executed:false,visualConfirmed:null,worldClearance:null,semanticVerdict:null});
const metricNames=['positionM','rotationDeg','formationM','formationDeg'];

export function install({GtaError}) {
  const placements=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('motion score: '+why);};
  function value(o,key) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(!d||Object.hasOwn(d,'value'),'plain value fields required');
    return d?.value;
  }
  function plain(o) {
    if(o===null||typeof o!=='object'||Array.isArray(o)||isProxy(o)) return false;
    const p=Object.getPrototypeOf(o);
    return p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null;
  }
  function record(o,names,where) {
    need(plain(o),'need a plain '+where+' record');
    const keys=Reflect.ownKeys(o);
    need(keys.every(k=>typeof k==='string'&&names.includes(k)),'unexpected '+where+' fields');
    return Object.fromEntries(keys.map(k=>[k,value(o,k)]));
  }
  function array(o,lo,hi,why) {
    need(Array.isArray(o)&&!isProxy(o)&&whole(o.length,lo,hi),why);
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function xyz(v,limit,why) {
    const p=array(v,3,3,why);
    need(p.every(x=>num(x,-limit,limit)),why);return p;
  }
  function anchor(o) {
    const {origin,headingDeg=0}=record(o,['origin','headingDeg'],'anchor');
    need(num(headingDeg,-360,360),'anchor heading must be ±360°');
    const q=axisQ(headingDeg,2);
    return {p:xyz(origin,1e6,'anchor origin must be bounded world XYZ'),q,inv:qinv(q)};
  }
  function rolesOf(o) {
    const ids=new Set();
    return array(o,1,4,'use one to four role definitions').map(v=>{
      const {id:name,radiusM}=record(v,['id','radiusM'],'role');
      need(id(name)&&!ids.has(name)&&num(radiusM,.01,10),'each role needs a unique short ID and conservative 0.01–10 m pivot radius');
      ids.add(name);return {id:name,radiusM};
    });
  }
  function read(o,roles,f) {
    const s=record(o,['startMs','endMs','poses'],'frame');
    need(num(s.startMs,0,Number.MAX_SAFE_INTEGER)&&num(s.endMs,s.startMs,Number.MAX_SAFE_INTEGER),'give a finite ordered read bracket');
    need(s.poses===undefined||plain(s.poses),'frame poses must be an object or omitted for missing evidence');
    for(const k of Object.keys(s.poses??{}))need(roles.some(r=>r.id===k),`frame poses name "${k}", and the roles are ${roles.map(r=>r.id).join(', ')}`);
    const poses=roles.map(({id})=>{
      const p=s.poses?value(s.poses,id):null;
      if(p==null) return null;
      const d=record(p,['pos','rotDeg'],'pose'), at=xyz(d.pos,1e6,'pose requires bounded world XYZ');
      const loc=turn(f.inv,sub(at,f.p));
      need(loc.every(x=>num(x,-1000,1000)),'source poses must be within ±1000 m of their stage anchor');
      return {p:loc,q:norm(qmul(f.inv,eulerQ(xyz(d.rotDeg,3600,'pose requires bounded rotation degrees'))))};
    });
    return {start:s.startMs,end:s.endMs,poses};
  }
  function observe(actual,plan) {
    const m=[0,0,0,0];
    const relative=(a,b)=>qmul(qinv(a.q),b.q);
    for(let i=0;i<actual.length;i++) {
      m[0]=Math.max(m[0],len(sub(actual[i].p,plan[i].p)));
      m[1]=Math.max(m[1],qangle(actual[i].q,plan[i].q));
      for(let j=0;j<i;j++) {
        m[2]=Math.max(m[2],len(sub(sub(actual[i].p,actual[j].p),sub(plan[i].p,plan[j].p))));
        m[3]=Math.max(m[3],qangle(relative(actual[j],actual[i]),relative(plan[j],plan[i])));
      }
    }
    return m;
  }
  function fit(input) {
    const {roles:r,frames,pins:p=[],anchor:f,maxKeys=12,limits={}}=record(input,['roles','frames','pins','anchor','maxKeys','limits'],'fit input');
    const roles=rolesOf(r), src=anchor(f);
    need(whole(maxKeys,2,12),'maxKeys must be 2..12');
    const {positionM=.08,rotationDeg=5,formationM=.08,formationDeg=6,maxGapMs=500,maxReadMs=80}=
      record(limits,['positionM','rotationDeg','formationM','formationDeg','maxGapMs','maxReadMs'],'fit limits');
    need(num(positionM,.001,5)&&num(formationM,.001,5)&&num(rotationDeg,.1,90)&&num(formationDeg,.1,90)&&
      num(maxGapMs,20,1500)&&num(maxReadMs,0,500),'invalid fit limits');
    const caps=[positionM,rotationDeg,formationM,formationDeg];
    const rows=array(frames,2,64,'give 2..64 pose rows').map(o=>read(o,roles,src));
    const last=rows.length-1, pins=array(p,0,10,'pin at most ten row indices');
    need(pins.every(i=>whole(i,0,last))&&new Set(pins).size===pins.length,'pins must be unique input row indices');
    pins.sort((x,y)=>x-y);
    const origin=rows[0].start, offset=(d)=>d.start-origin+(d.end-d.start)/2, first=offset(rows[0]);
    const times=rows.map(d=>wire(offset(d)-first)), durationMs=times[last];
    need(num(durationMs,1,30000)&&rows.every((d,i)=>!i||d.start>rows[i-1].end&&times[i]-times[i-1]>=1),
      'read brackets must be ordered with at least 1 ms between centres and total span at most 30 s');
    const summary={rows:rows.length,roles:roles.length,pins:pins.length,durationMs:round(durationMs),
      largestReadMs:round(Math.max(...rows.map(d=>d.end-d.start))),
      largestBracketMs:round(Math.max(...rows.slice(1).map((d,i)=>d.end-rows[i].start)))};
    function incomplete(reason,index,roleIndex) {
      return {...common(),state:'inconclusive',summary,detail:{reason,index,...(roleIndex===undefined?{}:{roleIndex})}};
    }
    for(let i=0;i<rows.length;i++) {
      const row=rows[i], miss=row.poses.indexOf(null);
      if(miss>=0) return incomplete('missing-pose',i,miss);
      if(row.end-row.start>maxReadMs) return incomplete('wide-read-bracket',i);
      if(i&&row.end-rows[i-1].start>maxGapMs) return incomplete('wide-sample-gap',i);
      if(i) {
        const half=row.poses.findIndex((s,j)=>qangle(s.q,rows[i-1].poses[j].q)>=maxOrientArc);
        if(half>=0) return incomplete('ambiguous-half-turn',i,half);
      }
    }
    // MCP's public JSON has millimetre/millidegree numeric precision.
    // Fit these actual portable values, including their key-row discrepancies,
    // rather than modelling a full-precision draft users cannot copy.
    const wireValues=rows.map(row=>row.poses.map(({p,q})=>[...p.map(wire),...angles(q).map(wire)]));
    const keyPoses=wireValues.map(row=>row.map(v=>({p:v.slice(0,3),q:eulerQ(v.slice(3))})));
    const endpoint=rows.map((row,i)=>observe(row.poses,keyPoses[i]));
    const possible=rows.map(()=>[]), prev=[null];
    // Legal edges depend only on their endpoints and the intervening supplied
    // midpoint samples. A shortest path minimizes the number of shared keys.
    for(let j=1;j<=last;j++) {
      let best=null;
      for(let i=0;i<j;i++) {
        if(pins.some(k=>k>i&&k<j)||keyPoses[i].some((s,k)=>qangle(s.q,keyPoses[j][k].q)>=maxOrientArc)) continue;
        const max=endpoint[i].map((n,h)=>Math.max(n,endpoint[j][h]));
        if(max.some((n,h)=>n>caps[h]+epsilon)) continue;
        let ok=true;
        for(let k=i+1;k<j;k++) {
          const t=(times[k]-times[i])/(times[j]-times[i]);
          const predict=keyPoses[i].map((s,h)=>lerpPose(s,keyPoses[j][h],t));
          if(observe(rows[k].poses,predict).some((n,h)=>{max[h]=Math.max(max[h],n);return n>caps[h]+epsilon;})) {ok=false;break;}
        }
        if(!ok) continue;
        possible[i][j]=max;
        const prior=i===0?{count:1,cost:0}:prev[i];
        if(!prior) continue;
        const count=prior.count+1,cost=prior.cost+max.reduce((z,n,h)=>z+n/caps[h],0);
        if(!best||count<best.count||count===best.count&&cost<best.cost-epsilon) best={count,cost,i};
      }
      prev[j]=best;
    }
    const best=prev[last];
    if(!best||best.count>maxKeys)
      return {...common(),state:'blocked',summary:{...summary,minKeys:best?.count??null,maxKeys},detail:{reason:best?'key-budget':'no-representable-keys'}};
    const keys=[last];
    while(keys[0]>0) keys.unshift(prev[keys[0]].i);
    const errs=metricNames.map((_,k)=>Math.max(0,...keys.slice(1).map((j,i)=>possible[keys[i]][j][k])));
    const draft={format,roles,keys:keys.map(index=>({
      atMs:times[index],values:wireValues[index],
    }))};
    return {...common(),state:'fitted',summary:{...summary,keys:keys.length,maxErrors:Object.fromEntries(metricNames.map((k,i)=>[k,round(errs[i])]))},
      keyRows:keys,draft};
  }

  function score(o) {
    const d=record(o,['format','roles','keys'],'draft');
    need(d.format===format,'need a motion-score/1 draft');
    const roles=rolesOf(d.roles);
    let last=-1;
    const keys=array(d.keys,2,12,'give 2..12 keys').map((raw,i)=>{
      const {atMs,values}=record(raw,['atMs','values'],'key');
      need(num(atMs,0,30000)&&(i===0?atMs===0:atMs-last>=.999999),'keys must start at zero and be ordered at least 1 ms apart');
      last=atMs;
      return {t:atMs,poses:array(values,roles.length,roles.length,'each key needs every role').map(row=>{
        const a=array(row,6,6,'key values are XYZ and three rotation degrees');
        need(a.slice(0,3).every(n=>num(n,-1000.000001,1000.000001))&&a.slice(3).every(n=>num(n,-360,360)),'key pose out of stage bounds');
        return {p:a.slice(0,3),q:eulerQ(a.slice(3))};
      })};
    });
    need(keys.every((k,i)=>!i||k.poses.every((p,j)=>qangle(keys[i-1].poses[j].q,p.q)<maxOrientArc)),
      'draft needs explicit intermediate keys before a 179° or greater orientation change');
    return {roles,keys};
  }
  function place(draft,options) {
    const {roles,keys}=score(draft);
    const {anchor:f,timeScale=1,clearanceM=.03,keepOut:o=[],maxSpeedMps,maxTurnDegPerS}=
      record(options,['anchor','timeScale','clearanceM','keepOut','maxSpeedMps','maxTurnDegPerS'],'placement');
    const placed=anchor(f);
    const durationMs=wire(keys.at(-1).t*timeScale);
    need(num(timeScale,.25,4)&&num(durationMs,1,60000)&&num(clearanceM,0,2)&&
      (maxSpeedMps===undefined||num(maxSpeedMps,.01,1000))&&(maxTurnDegPerS===undefined||num(maxTurnDegPerS,.1,100000)),'invalid transfer limits');
    const names=new Set();
    const keepOut=array(o,0,12,'up to twelve keep-out spheres').map(raw=>{
      const {id:n,space,pos,radiusM}=record(raw,['id','space','pos','radiusM'],'keep-out');
      need(id(n)&&!names.has(n)&&num(radiusM,.01,30)&&(space==='world'||space==='stage'),'each keep-out needs unique ID, stage/world space and radius .01–30 m');
      names.add(n);
      const p=xyz(pos,1e6,'keep-out needs a bounded XYZ centre');
      return {id:n,radiusM,p:space==='stage'?add(placed.p,turn(placed.q,p)):p};
    });
    const k=keys.map(({t,poses})=>({t:wire(t*timeScale),poses:poses.map(({p,q})=>({p:add(placed.p,turn(placed.q,p)),q:norm(qmul(placed.q,q))}))}));
    let maxSpeed=0,maxTurn=0,minGap=Infinity,firstConflict=null,checked=0;
    for(let j=1;j<k.length;j++) {
      const a=k[j-1],b=k[j],secs=(b.t-a.t)/1000;
      function conflict(r) {
        if(!firstConflict||r.atMs<firstConflict.atMs) firstConflict=r;
      }
      for(let i=0;i<roles.length;i++) {
        const s=a.poses[i],t=b.poses[i],role=roles[i];
        const speed=len(sub(t.p,s.p))/secs, angular=peakTurn(s.q,t.q)/secs;
        maxSpeed=Math.max(maxSpeed,speed);maxTurn=Math.max(maxTurn,angular);
        if(maxSpeedMps!==undefined&&speed>maxSpeedMps+epsilon)
          conflict({kind:'speed',leg:j-1,atMs:a.t,role:role.id,speedMps:round(speed)});
        if(maxTurnDegPerS!==undefined&&angular>maxTurnDegPerS+epsilon)
          conflict({kind:'turn-speed',leg:j-1,atMs:a.t,role:role.id,turnDegPerS:round(angular)});
        function gap(from,to,radius,other,kind) {
          const p=projected(from,to), clearance=p.distance-radius;
          checked++;minGap=Math.min(minGap,clearance);
          if(clearance<clearanceM-epsilon)
            conflict({kind,leg:j-1,atMs:a.t+(b.t-a.t)*p.f,role:role.id,other,clearanceM:round(clearance)});
        }
        for(const z of keepOut) gap(sub(s.p,z.p),sub(t.p,z.p),role.radiusM+z.radiusM,z.id,'keep-out');
        for(let h=i+1;h<roles.length;h++)
          gap(sub(s.p,a.poses[h].p),sub(t.p,b.poses[h].p),role.radiusM+roles[h].radiusM,roles[h].id,'role-overlap');
      }
    }
    const result={...common(),state:firstConflict?'blocked':'modeled',durationMs,
      maxSpeedMps:round(maxSpeed),maxTurnDegPerS:round(maxTurn),
      clearance:{model:'continuous-linear-pivot-spheres',checks:checked,minGapM:checked?round(minGap):null,requiredM:clearanceM},
      ...(firstConflict?{firstConflict:{...firstConflict,atMs:round(firstConflict.atMs)}}:{})};
    placements.set(result,{roles,keys:k,durationMs});
    return result;
  }

  function at(receipt,atMs) {
    const p=placements.get(receipt);
    need(p,'use the original placement in this script');
    need(num(atMs,0,p.durationMs),'time must be inside the placed score');
    const i=p.keys.findIndex((k,j)=>j>0&&k.t>=atMs);
    const a=p.keys[i-1],b=p.keys[i],f=(atMs-a.t)/(b.t-a.t);
    const poses=Object.fromEntries(p.roles.map(({id},j)=>{
      const {p,q}=lerpPose(a.poses[j],b.poses[j],f);
      return [id,{pos:out(p),rotDeg:out(angles(q))}];
    }));
    return {...common(),state:'predicted',atMs:round(atMs),poses};
  }
  return {globals:{motionScore:{fit,place,at}}};
}
