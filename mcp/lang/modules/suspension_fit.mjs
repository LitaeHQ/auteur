// Fit a fictional rolling chassis in a small-slope vertical suspension model.
import {isProxy} from 'node:util/types';
const tags=['virtual suspension','wheel stroke','rolling chassis','terrain following','underbody','pitch and roll','offline vehicle choreography'];
const example='const front=[[0,0],[1,.18],[2,.18]], rear=[[0,0],[1,0],[2,.18]]; const p=suspensionFit.plan({durationS:2,wheels:{fl:{xy:[.9,.55],radiusM:.28,strokeM:[.21,.29],ground:front},fr:{xy:[.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:front},rl:{xy:[-.9,.55],radiusM:.28,strokeM:[.21,.29],ground:rear},rr:{xy:[-.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:rear}},body:{pitchDeg:[0,6],rollDeg:[0],endHeightM:.71}});';
export const api=[
  {name:'suspensionFit.plan',tags,sig:'suspensionFit.plan({durationS,wheels,underbody={},body,budget=18000})',
    required:['state','search','executed'],returns:'{state,reason?,keys?,search,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Fit fictional chassis heave and pitch/roll slopes across four independently authored wheel-height traces. Keep every modeled suspension channel in range, check vertical/angular rates and underside point clearances continuously. No force model, real vehicle settings, engine, or live testing. See docs/suspension-fit.md.',example:example+'\nreturn p;'},
  {name:'suspensionFit.at',tags,sig:'suspensionFit.at(originalPlan,atS)',required:['state','body','wheels','executed'],
    returns:'{state,body,wheels,underbody,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Scrub modeled body datum/slopes, each wheel stroke and supplied underside clearance over time.',example:example+'\nreturn p.state==="planned"?suspensionFit.at(p,1):p;'}
];
export const checks=[{name:'a virtual rolling chassis follows an axle rise within all four stroke ranges',
  code:example+'\nconst a=suspensionFit.at(p,1); return p.state==="planned" && a.body.pitchDeg===6 && Object.values(a.wheels).every(w=>w.remainingStrokeM>=0) && !p.executed;'}];

const R=Math.PI/180,E=1e-8,MAX_RECORDS=7000;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0);
const scope=()=>({source:'provided-kinematic-suspension',executed:false,visualConfirmed:null,runtimeContact:null,worldClearance:null});
function reading(path,t){
  const i=path.findIndex(q=>q[0]>=t);if(path[i][0]===t)return path[i][1];
  const [tb,b]=path[i],[ta,a]=path[i-1];return a+(b-a)*((t-ta)/(tb-ta));
}
function heights(m,t,s){
  let lo=m.height[0], hi=m.height[1];
  if(t===0&&m.start!==null){lo=Math.max(lo,m.start);hi=Math.min(hi,m.start);}
  if(t===m.duration&&m.end!==null){lo=Math.max(lo,m.end);hi=Math.min(hi,m.end);}
  let wanted=0;
  for(const w of m.wheels){
    const base=reading(w.ground,t)+w.radius-dot(s,w.xy);
    lo=Math.max(lo,base+w.stroke[0]);hi=Math.min(hi,base+w.stroke[1]);wanted+=base+w.nominal;
  }
  for(const u of m.underside)lo=Math.max(lo,reading(u.ground,t)+u.drop+u.margin-dot(s,u.xy));
  if(lo>hi+E)return null;
  if(lo>hi){const middle=(lo+hi)/2;lo=middle;hi=middle;}
  return {lo,hi,want:clamp(wanted/m.wheels.length,lo,hi)};
}
function slopeRate(a,b,dt){
  const v=(a<=0&&b>=0)||(b<=0&&a>=0)?0:Math.min(Math.abs(a),Math.abs(b));
  return Math.abs(b-a)/dt/(1+v*v);
}
function stepHeight(m,k,a,b) {
  const x=m.ts[k-1],y=m.ts[k],dt=y-x;
  if(a.some((v,i)=>slopeRate(v,b[i],dt)>m.rate[i]+E))return {error:'angular-rate'};
  let lo=-dt*m.heaveRate,hi=dt*m.heaveRate;
  for(const w of m.wheels) {
    const delta=reading(w.ground,y)-reading(w.ground,x)-dot([b[0]-a[0],b[1]-a[1]],w.xy);
    lo=Math.max(lo,delta-w.rate*dt);hi=Math.min(hi,delta+w.rate*dt);
  }
  if(lo>hi+E)return {error:'stroke-rate'};
  if(lo>hi){const midpoint=(lo+hi)/2;lo=midpoint;hi=midpoint;}
  return {lo,hi};
}
function solve(m){
  const candidates=m.ts.map(t=>m.states.map((s,i)=>({s,i,range:heights(m,t,s)}))),
    search={knotPoses:candidates.map(v=>v.filter(c=>c.range).length),tested:0,dominated:0,peakIntervals:0,rejected:Object.create(null)};
  const missing=search.knotPoses.indexOf(0);
  if(missing>=0)return {state:'blocked',reason:'no-body-pose-at-knot',atS:m.ts[missing],search};
  let active=candidates[0].map(({i,range:r})=>r?[{lo:r.lo,hi:r.hi,s:i,k:0,prior:null}]:[]);
  for(let k=1;k<m.ts.length;k++){
    const layer=candidates[k],next=layer.map(()=>[]);let count=0;
    for(const to of layer)if(to.range)for(const [i,previous] of active.entries())if(previous.length){
      const step=stepHeight(m,k,m.states[i],to.s);
      if(step.error){search.rejected[step.error]=(search.rejected[step.error]??0)+1;continue;}
      for(const src of previous){
        if(search.tested>=m.budget||count>MAX_RECORDS)return {state:'inconclusive',reason:'reachable-interval-budget',withinS:[m.ts[k-1],m.ts[k]],search};
        search.tested++;
        let lo=Math.max(to.range.lo,src.lo+step.lo),hi=Math.min(to.range.hi,src.hi+step.hi);
        if(lo>hi+E){search.rejected['heave-continuity']=(search.rejected['heave-continuity']??0)+1;continue;}
        if(lo>hi){const midpoint=(lo+hi)/2;lo=midpoint;hi=midpoint;}
        const r=next[to.i];
        if(r.some(a=>a.lo<=lo&&a.hi>=hi)){search.dominated++;continue;}
        const left=r.filter(a=>!(lo<=a.lo&&hi>=a.hi)),dropped=r.length-left.length;
        search.dominated+=dropped;count+=1-dropped;
        left.push({lo,hi,s:to.i,k,prior:src,step});next[to.i]=left;
      }
    }
    active=next;search.peakIntervals=Math.max(search.peakIntervals,count);
    if(!count)return {state:'blocked',reason:'no-continuous-heave-through-knot',withinS:[m.ts[k-1],m.ts[k]],search};
  }
  let best=null,score=Infinity,heave;
  for(const group of active)for(const r of group){
    const h=clamp(candidates[r.k][r.s].range.want,r.lo,r.hi);
    const cost=Math.abs(h-candidates[r.k][r.s].range.want)+.01*Math.hypot(...m.states[r.s]);
    if(cost<score-E){score=cost;best=r;heave=h;}
  }
  const route=[];
  for(let r=best;r;r=r.prior){
    const base=candidates[r.k][r.s];route.push({t:m.ts[r.k],h:heave,s:base.s});
    if(r.prior){
      const lo=Math.max(r.prior.lo,heave-r.step.hi),hi=Math.min(r.prior.hi,heave-r.step.lo);
      if(lo>hi+E)return {state:'inconclusive',reason:'heave-backtrace-roundoff',search};
      heave=clamp(candidates[r.prior.k][r.prior.s].range.want,lo,hi);
    }
  }
  route.reverse();
  // Recheck the exported geometry and rates rather than relying on interval propagation alone.
  for(const [i,k] of route.entries()){
    const valid=heights(m,k.t,k.s);
    if(!valid||k.h<valid.lo-3*E||k.h>valid.hi+3*E)return {state:'inconclusive',reason:'height-recheck',search};
    if(i>0){
      const prev=route[i-1],step=stepHeight(m,i,prev.s,k.s);
      if(step.error||k.h-prev.h<step.lo-3*E||k.h-prev.h>step.hi+3*E)return {state:'inconclusive',reason:'rate-recheck',search};
    }
  }
  return {state:'planned',route,search};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('suspensionFit: '+why);};
  function clone(v,b={left:3000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>80||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');
        return clone(desc[i].value,b,d+1);
      });
    }
    if(Object.getPrototypeOf(v)!==null&&Object.getPrototypeOf(Object.getPrototypeOf(v))!==null)fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);
      out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!number(v,a,b))fail('invalid '+label);return v;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);
    return v;
  }
  function parse(raw){
    const q=clone(raw),{wheels:W,underbody:u={},body:b}=q;
    fields(q,['durationS','wheels','underbody','body','budget'],'spec');
    fields(b,['pitchDeg','rollDeg','heightM','startHeightM','endHeightM','maxHeaveRateMps','maxAngleRateDegPerS'],'body');
    const duration=bounded(q.durationS,.12,25,'durationS'),budget=bounded(q.budget??18000,1,55000,'budget');
    if(!Number.isInteger(budget))fail('budget must be integer');
    const start=b.startHeightM===undefined?null:bounded(b.startHeightM,-250,250,'start height'),
      end=b.endHeightM===undefined?null:bounded(b.endHeightM,-250,250,'end height'),
      height=tuple(b.heightM??[-250,250],2,-250,250,'height range');
    if(height[0]>height[1])fail('height range order');
    const grid=(v,label)=>{
      if(!Array.isArray(v)||v.length<1||v.length>7||v.some(x=>!number(x,-22,22))||new Set(v).size!==v.length)fail('invalid '+label+' choices');
      return v;
    };
    const states=grid(b.pitchDeg,'pitch').flatMap(p=>grid(b.rollDeg,'roll').map(r=>[Math.tan(p*R),Math.tan(r*R)]));
    if(states.length>30)fail('choose at most thirty pitch/roll pairs');
    if(!plain(W)||Object.keys(W).length!==4||!plain(u)||Object.keys(u).length>8)fail('provide four wheels and up to eight underside probes');
    const allTimes=new Set([0,duration]);
    function ground(g,where){
      if(!Array.isArray(g)||g.length<2||g.length>12)fail('provide 2–12 ground keys for '+where);
      let prior=-1;
      const out=g.map(v=>{
        if(!Array.isArray(v)||v.length!==2)fail('invalid ground key');
        const t=bounded(v[0],0,duration,'ground time'),z=bounded(v[1],-250,250,'ground height');
        if(prior>=0&&t-prior<.004-E)fail('individual clock needs 4 ms separation');prior=t;allTimes.add(t);
        return [t,z];
      });
      if(out[0][0]!==0||out.at(-1)[0]!==duration)fail('ground trace must cover the whole shot');
      return out;
    }
    const wheels=Object.entries(W).map(([id,w])=>{
      fields(w,['xy','radiusM','strokeM','nominalM','maxStrokeRateMps','ground'],'wheel '+id);
      const stroke=tuple(w.strokeM,2,-1,1,'stroke range'),xy=tuple(w.xy,2,-7,7,'wheel mount position');
      if(stroke[0]>stroke[1])fail('stroke range order');
      return {id,xy,stroke,nominal:bounded(w.nominalM??(stroke[0]+stroke[1])/2,stroke[0],stroke[1],'nominal stroke'),
        radius:bounded(w.radiusM,.05,1.8,'wheel radius'),rate:bounded(w.maxStrokeRateMps??1.5,.01,8,'stroke speed'),ground:ground(w.ground,id)};
    });
    if(new Set(wheels.map(w=>w.xy.map(round).join(','))).size!==4)fail('wheel mounts must be distinct');
    const i=wheels[0].xy,j=wheels[1].xy;
    if(!wheels.slice(2).some(w=>Math.abs((j[0]-i[0])*(w.xy[1]-i[1])-(j[1]-i[1])*(w.xy[0]-i[0]))>1e-7))fail('wheel mounts must span a plane footprint');
    const underside=Object.entries(u).map(([id,a])=>{
      fields(a,['xy','dropM','marginM','ground'],'probe '+id);
      return {id,xy:tuple(a.xy,2,-7,7,'underside position'),drop:bounded(a.dropM,0,2,'underside drop'),
        margin:bounded(a.marginM??.025,0,1.5,'underside margin'),ground:ground(a.ground,id)};
    });
    const ts=[...allTimes].sort((a,b)=>a-b);
    if(ts.length>22||ts.some((t,i)=>i>0&&t-ts[i-1]<.004-E))fail('use up to 22 shared ground knots, at least 4 ms apart');
    return {duration,budget,ts,states,wheels,underside,start,end,height,heaveRate:bounded(b.maxHeaveRateMps??1,.01,8,'heave rate'),
      rate:tuple(b.maxAngleRateDegPerS??[45,45],2,1,180,'pitch and roll rates').map(v=>v*R)};
  }
  function plan(raw){
    const m=parse(raw),r=solve(m);
    if(r.state!=='planned')return {...r,...scope()};
    const keys=r.route.map(k=>({atS:k.t,heightM:round(k.h),pitchSlope:round(k.s[0]),rollSlope:round(k.s[1]),
      pitchDeg:round(Math.atan(k.s[0])/R),rollDeg:round(Math.atan(k.s[1])/R)}));
    const out={state:'planned',keys,search:r.search,interpolation:'linear-height-and-slopes',...scope()};
    plans.set(out,{m,route:r.route});return out;
  }
  function at(p,t){
    const x=plans.get(p);if(!x)fail('use the original successful result in one invocation');
    const {m,route}=x;bounded(t,0,m.duration,'time');
    const i=route.findIndex(k=>k.t>=t),a=route[i-1]??route[i],b=route[i],u=b.t===a.t?0:(t-a.t)/(b.t-a.t),
      h=a.h+(b.h-a.h)*u,s=a.s.map((v,j)=>v+(b.s[j]-v)*u);
    const wheels=Object.fromEntries(m.wheels.map(w=>{
      const ground=reading(w.ground,t),z=h+dot(s,w.xy),e=z-ground-w.radius;
      return [w.id,{groundZ:round(ground),hubZ:round(ground+w.radius),mountZ:round(z),strokeM:round(e),
        remainingStrokeM:round(Math.min(e-w.stroke[0],w.stroke[1]-e))}];
    }));
    const underbody=Object.fromEntries(m.underside.map(u=>[u.id,{clearanceM:round(h+dot(s,u.xy)-u.drop-reading(u.ground,t)),requiredM:u.margin}]));
    return {state:'predicted',atS:t,body:{heightM:round(h),pitchSlope:round(s[0]),rollSlope:round(s[1]),
      pitchDeg:round(Math.atan(s[0])/R),rollDeg:round(Math.atan(s[1])/R)},wheels,underbody,...scope()};
  }
  return {globals:{suspensionFit:{plan,at}}};
}
