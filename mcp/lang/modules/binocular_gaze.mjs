// Fit a fictional binocular head/eye rig to supplied sight targets.
import {isProxy} from 'node:util/types';
const tags=['binocular gaze','eye rig','head tracking','vergence','close-up','fixation','ocular rate','offline performance'];
const example='const p=binocularGaze.plan({durationS:2,head:[[0,[0,0,1.6]],[2,[0,0,1.6]]],target:[[0,[2,-1,1.8]],[1,[2,0,1.8]],[2,[2,1,1.8]]],neck:{yawsDeg:[-25,0,25],pitchesDeg:[0,8],maxRateDegPerS:[90,80]},eyes:{limitsDeg:[17,14],maxRateDegPerS:[100,100]}});';
export const api=[
  {name:'binocularGaze.plan',tags,sig:'binocularGaze.plan({durationS,head,target,neck,eyes={},budget=12000})',required:['state','search','executed'],
    returns:'{state,reason?,keys?,fit?,search,executed:false,visualConfirmed:null,runtimeGaze:null}',
    summary:'Offline. Allocate neck yaw/pitch and two distinct ocular rotations for a moving authored focus target. Verify forward geometry, ocular angles and rates, vergence, and neck rates continuously between supplied path knots. No acquired rig, animation, sight or live control. See docs/binocular-gaze.md.',example:example+'\nreturn p;'},
  {name:'binocularGaze.at',tags,sig:'binocularGaze.at(originalPlan,atS)',required:['state','head','left','right','executed'],
    returns:'{state,atS,head,target,left,right,vergenceDeg,executed:false,visualConfirmed:null,runtimeGaze:null}',
    summary:'Offline. Scrub the authored head rotations and both socket origins, world rays, eye angles and one-sided angular rates for a successful plan.',example:example+'\nreturn p.state==="planned"?binocularGaze.at(p,1):p;'}
];
export const checks=[{name:'both virtual eye rays track a target with parallax',
  code:example+'\nconst a=binocularGaze.at(p,1); return p.state==="planned" && a.vergenceDeg>0 && a.left.origin[1]!==a.right.origin[1] && !a.executed;'}];

const R=Math.PI/180, E=1e-8, TIME=.0003;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=a=>Math.hypot(...a);
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>add(a,mul(sub(b,a),u));
const flags=()=>({source:'provided-binocular-rig',executed:false,visualConfirmed:null,runtimeGaze:null,worldVisibility:null});
const rz=([x,y,z],r)=>[Math.cos(r)*x-Math.sin(r)*y,Math.sin(r)*x+Math.cos(r)*y,z];
// Positive pitch points local forward (+X) upward.
const rp=([x,y,z],r)=>[Math.cos(r)*x-Math.sin(r)*z,y,Math.sin(r)*x+Math.cos(r)*z];
function read(path,t) {
  const i=path.findIndex(k=>k[0]>=t);
  if(path[i][0]===t)return path[i][1];
  const [tb,b]=path[i],[ta,a]=path[i-1];
  return move(a,b,(t-ta)/(tb-ta));
}
function sample(m,g,a,b,t) {
  const u=(t-g.from)/g.dt,h=move(g.ha,g.hb,u),target=move(g.ta,g.tb,u), angles=move(a,b,u);
  const [y,p]=angles,[yd,pd]=mul(sub(b,a),1/g.dt);
  const d=sub(target,h),z0=rz(d,-y),v0=add(rz(g.relativeVelocity,-y),mul([z0[1],-z0[0],0],yd));
  const local=rp(z0,-p), v=add(rp(v0,-p),mul([local[2],0,-local[0]],pd));
  const sockets=m.sockets.map(s=>{
    const q=sub(local,s),[x,y0,z]=q,[dx,dy,dz]=v,rho=Math.hypot(x,y0),d2=dot(q,q), metres=Math.sqrt(d2);
    const yaw=Math.atan2(y0,x), pitch=Math.atan2(z,rho);
    const rate=rho>1e-12&&d2>1e-24?[(x*dy-y0*dx)/(rho*rho),
      (rho*dz-z*(x*dx+y0*dy)/rho)/d2]:[Infinity,Infinity];
    return {q,angles:[yaw,pitch],rate,rho,metres,world:add(h,rz(rp(s,p),y))};
  });
  return {h,target,angles,v,sockets,vergence:sockets[1].angles[0]-sockets[0].angles[0]};
}
function edge(m,g,a,b,work) {
  const w=sub(b,a).map(v=>Math.abs(v)/g.dt);
  if(w.some((r,i)=>r>m.headRate[i]+E))return {state:'blocked',reason:'neck-rate'};
  const wSum=w[0]+w[1],V0=norm(g.relativeVelocity),X=Math.max(norm(sub(g.ta,g.ha)),norm(sub(g.tb,g.hb)));
  const A=2*wSum*V0+wSum*wSum*X;
  function verify(t) {
    const q=sample(m,g,a,b,t);
    for(const [i,s] of q.sockets.entries()) {
      if(s.q[0]<m.forward-E)return {state:'blocked',reason:'target-not-front',eye:i,atS:round(t)};
      if(s.metres<m.minTarget-E)return {state:'blocked',reason:'target-too-close',eye:i,atS:round(t)};
      if(s.angles.some((a,i)=>Math.abs(a)>m.limits[i]+E))return {state:'blocked',reason:'eye-angle',eye:i,atS:round(t)};
      if(s.rate.some((a,i)=>Math.abs(a)>m.eyeRate[i]+E))return {state:'blocked',reason:'eye-rate',eye:i,atS:round(t)};
    }
    if(q.vergence>m.vergence+E)return {state:'blocked',reason:'vergence',atS:round(t)};
    return {q};
  }
  for(const t of [g.from,g.to]){const v=verify(t);if(!v.q)return v;}
  const stack=[[g.from,g.to]];let uncertain=null;
  while(stack.length) {
    if(++work.spans>m.budget)return {state:'inconclusive',reason:'certification-budget'};
    const [x,y]=stack.pop(),dt=(y-x)/2,t=(x+y)/2,r=verify(t);
    if(!r.q)return r;
    const V=norm(r.q.v)+dt*A;let ok=true,angleBudgets=[];
    for(const s of r.q.sockets){
      // Head-local target acceleration bounds follow from the product of two fixed-rate rotations.
      // Rotation of both sockets cancels in local differential; their offsets are constant.
      const rho=s.rho-dt*V,L=s.metres-dt*V;
      if(rho<=0||L<=0||s.q[0]-dt*V<m.forward-E||L<m.minTarget-E){ok=false;break;}
      const yaw2=A/rho+3*V*V/(rho*rho);
      const pitch2=(2*A+V*V/rho)/L+3*V*V/(L*L);
      const upper=[Math.abs(s.rate[0])+dt*yaw2,Math.abs(s.rate[1])+dt*pitch2];
      if(upper.some((v,i)=>v>m.eyeRate[i]+E||Math.abs(s.angles[i])+dt*v>m.limits[i]+E)){ok=false;break;}
      angleBudgets.push(upper[0]);
    }
    if(ok&&r.q.vergence+dt*(angleBudgets[0]+angleBudgets[1])<=m.vergence+E)continue;
    if(y-x<TIME){uncertain={state:'inconclusive',reason:'near-limit-between-samples',atS:round(t)};continue;}
    stack.push([t,y],[x,t]);
  }
  return uncertain??{state:'planned'};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('binocularGaze: '+why);};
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
    const q=clone(raw),{neck:n,eyes:e={}}=q;
    fields(q,['durationS','head','target','neck','eyes','budget'],'spec');
    fields(n,['yawsDeg','pitchesDeg','maxRateDegPerS'],'neck');
    fields(e,['separationM','socketForwardM','socketHeightM','limitsDeg','maxRateDegPerS','maxVergenceDeg','minTargetM','minForwardM'],'eyes');
    const duration=bounded(q.durationS,.12,20,'durationS'),budget=bounded(q.budget??12000,1,32000,'budget');
    if(!Number.isInteger(budget))fail('budget must be integer');
    function path(k,label){
      if(!Array.isArray(k)||k.length<2||k.length>10)fail('provide 2–10 '+label+' keys');
      let last=-1;
      const s=k.map(r=>{
        if(!Array.isArray(r)||r.length!==2)fail('invalid '+label+' key');
        const t=bounded(r[0],0,duration,label+' key time');
        if(last>=0&&t-last<.004-E)fail('key times need 4 ms separation');last=t;
        return [t,tuple(r[1],3,-250,250,label+' position')];
      });
      if(s[0][0]!==0||s.at(-1)[0]!==duration)fail(label+' must cover both shot boundaries');
      return s;
    }
    const a=path(q.head,'head'), b=path(q.target,'target');
    const ts=[...new Set([...a,...b].map(r=>r[0]))].sort((a,b)=>a-b);
    if(ts.length>12||ts.some((v,i)=>i>0&&v-ts[i-1]<.004-E))fail('union of head and target keys needs at most 12 times, 4 ms apart');
    const g=ts.slice(1).map((t,i)=>{
      const ta=read(b,ts[i]),tb=read(b,t),ha=read(a,ts[i]),hb=read(a,t),dt=t-ts[i];
      return {from:ts[i],to:t,dt,ta,tb,ha,hb,relativeVelocity:mul(sub(sub(tb,hb),sub(ta,ha)),1/dt)};
    });
    function grid(v,lo,hi,label) {
      if(!Array.isArray(v)||v.length<1||v.length>7||new Set(v).size!==v.length||v.some(x=>!number(x,lo,hi)))
        fail('provide 1–7 distinct allowed '+label+' headings');
      return v;
    }
    const states=grid(n.yawsDeg,-165,165,'neck yaw').flatMap(y=>grid(n.pitchesDeg,-65,65,'neck pitch').map(p=>[y*R,p*R]));
    if(states.length>28)fail('choose at most 28 yaw/pitch pairs');
    const sep=bounded(e.separationM??.064,.02,.22,'socket separation')/2,
      x=bounded(e.socketForwardM??.075,0,.25,'socket forward'),z=bounded(e.socketHeightM??.045,-.2,.25,'socket height');
    return {duration,budget,ts,g,states,sockets:[[x,sep,z],[x,-sep,z]],
      headRate:tuple(n.maxRateDegPerS??[100,80],2,5,540,'neck rates').map(v=>v*R),
      limits:tuple(e.limitsDeg??[22,18],2,1,70,'eye angular limits').map(v=>v*R),
      eyeRate:tuple(e.maxRateDegPerS??[120,100],2,5,720,'eye angular rates').map(v=>v*R),
      vergence:bounded(e.maxVergenceDeg??24,1,90,'maximum vergence')*R,
      minTarget:bounded(e.minTargetM??.14,.02,3,'minimum target distance'),forward:bounded(e.minForwardM??.035,.005,1,'minimum forward projection')};
  }
  function plan(raw){
    const m=parse(raw),work={spans:0},search={tested:0,blocked:0,unresolved:0,spans:0};
    const reasons=Object.create(null), witnesses=Object.create(null), n=m.states.length;
    const effort=(g,a,b,t)=>{
      const s=sample(m,g,a,b,t);
      return s.sockets.reduce((v,r)=>v+norm(r.angles),0);
    };
    let active=Array.from({length:n},(_,i)=>({cost:0,path:[i]})), frontier=0;
    for(const [i,g] of m.g.entries()){
      const next=Array(n).fill(null);
      for(const [a,prior] of active.entries())if(prior)for(let b=0;b<n;b++) {
        if(work.spans>m.budget)break;
        search.tested++;
        const left=m.states[a],right=m.states[b],q=edge(m,g,left,right,work);
        if(q.state!=='planned'){
          if(q.state==='blocked')search.blocked++;else search.unresolved++;
          reasons[q.reason]=(reasons[q.reason]??0)+1;
          if(!Object.hasOwn(witnesses,q.reason))witnesses[q.reason]={intervalS:[g.from,g.to],
            atS:q.atS??null,eye:q.eye===undefined?null:q.eye===0?'left':'right'};
          continue;
        }
        // Positive preference for centred eyes and smaller neck moves.
        const cost=prior.cost+g.dt*(effort(g,left,right,g.from)+effort(g,left,right,g.to))/2+.15*norm(sub(right,left));
        if(!next[b]||cost<next[b].cost-E)next[b]={cost,path:[...prior.path,b]};
      }
      active=next;frontier=i+1;if(!active.some(Boolean))break;
    }
    search.spans=Math.min(work.spans,m.budget);
    const best=active.filter(Boolean).sort((a,b)=>a.cost-b.cost)[0];
    if(!best||frontier!==m.g.length)return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-compatible-head-sequence',frontierS:m.ts[frontier],search,reasons,witnesses,...flags()};
    const angles=best.path.map(i=>m.states[i]);
    const r={state:'planned',keys:m.ts.map((atS,i)=>({atS,yawDeg:round(angles[i][0]/R),pitchDeg:round(angles[i][1]/R)})),
      fit:{authoredCost:round(best.cost),optimalAmongSuppliedGrid:search.unresolved===0},search,reasons,witnesses,...flags()};
    plans.set(r,{m,angles});return r;
  }
  function at(p,t){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,angles}=v;
    bounded(t,0,m.duration,'scrub time');
    const hit=m.g.findIndex(g=>g.to>t),i=hit<0?m.g.length-1:hit,s=sample(m,m.g[i],angles[i],angles[i+1],t);
    function eye(o){
      return {origin:rv(o.world),ray:rv(mul(sub(s.target,o.world),1/o.metres)),
        yawDeg:round(o.angles[0]/R),pitchDeg:round(o.angles[1]/R),
        yawDegPerS:round(o.rate[0]/R),pitchDegPerS:round(o.rate[1]/R)};
    }
    return {state:'predicted',atS:t,head:{origin:rv(s.h),yawDeg:round(s.angles[0]/R),pitchDeg:round(s.angles[1]/R)},
      target:rv(s.target),left:eye(s.sockets[0]),right:eye(s.sockets[1]),vergenceDeg:round(s.vergence/R),...flags()};
  }
  return {globals:{binocularGaze:{plan,at}}};
}
