// Geometric sag for a purely virtual scenic display cord between authored supports.
import {isProxy} from 'node:util/types';
const tags=['scenic line','cord sag','catenary','banner','clothesline','moving supports','continuous proxy clearance','offline stage'];
const example='const p=slackLine.plan({durationS:2,a:[[0,[-1,0,1.4]],[2,[-1,0,1.4]]],b:[[0,[1,0,1.4]],[2,[1,0,1.4]]],lengthsM:[2.8,2.2],floorZ:.45,boxes:{display:{min:[-.18,-.15,0],max:[.18,.15,.82]}}});';
export const api=[
  {name:'slackLine.plan',tags,sig:'slackLine.plan({durationS,a,b,lengthsM,floorZ?,boxes={},radiusM=.012,clearanceM=.02,budget=18000})',
    required:['state','search','executed'],returns:'{state,reason?,lengthM?,search,executed:false,visualConfirmed:null,worldClearance:null}',
    summary:'Offline. Choose a supplied virtual line length between moving support tracks, then check its modeled entire sagging curve against the supplied floor and expanded boxes continuously in time. No loads, tension calculations, real rigging, line animation or game control. See docs/slack-line.md.',example:example+'\nreturn p;'},
  {name:'slackLine.at',tags,sig:'slackLine.at(originalPlan,atS,{count=9}={})',
    required:['state','points','executed'],returns:'{state,points,lowest,geometry,executed:false,worldClearance:null,visualConfirmed:null}',
    summary:'Offline. Export equal-arc-length samples and the analytic lowest point of the selected virtual scenic line. Samples are for a downstream proxy; interpolation is not a new clearance certificate.',example:example+'\nreturn p.state==="planned"?slackLine.at(p,1):p;'}
];
export const checks=[{name:'a virtual scenic cord chooses the offered length that clears the display',
  code:example+'\nconst a=slackLine.at(p,1); return p.state==="planned" && p.lengthM===2.2 && a.lowest.position[2]>.85 && !a.executed;'}];

const EPS=1e-8, NUM=1e-8, MAX_U=18;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v), dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const flags=()=>({source:'provided-virtual-catenary',executed:false,visualConfirmed:null,worldClearance:null,loadVerified:null});
const range=(...xs)=>[Math.min(...xs),Math.max(...xs)];
const plus=(u,v)=>[u[0]+v[0],u[1]+v[1]];
const mult=(u,v)=>range(u[0]*v[0],u[0]*v[1],u[1]*v[0],u[1]*v[1]);
const hypotBounds=(a,b)=>{
  const d=sub(b,a), den=dot(d,d), f=den?clamp(-dot(a,d)/den,0,1):0;
  return {lo:norm(move(a,b,f)),hi:Math.max(norm(a),norm(b)),f};
};
function sinhc(x) {
  if(Math.abs(x)<.001){const q=x*x;return 1+q/6+q*q/120;}
  return Math.sinh(x)/x;
}
function invert(ratio) {
  if(ratio<=1)return [0,0];
  let lo=0,hi=MAX_U;
  for(let i=0;i<42;i++){
    const m=(lo+hi)/2;
    if(sinhc(m)<ratio)lo=m;else hi=m;
  }
  return [lo,hi];
}
function read(path,t) {
  const i=path.findIndex(k=>k[0]>=t);
  if(path[i][0]===t)return path[i][1];
  const [tb,b]=path[i],[ta,a]=path[i-1];
  return move(a,b,(t-ta)/(tb-ta));
}
function endpoints(g,t){
  const u=(t-g.from)/g.dt;
  return [move(g.a0,g.a1,u),move(g.b0,g.b1,u)];
}
function constants(a,b,L){
  const p=sub(b,a),d=Math.hypot(p[0],p[1]),dz=p[2];
  const q=Math.sqrt(Math.max(0,(L-dz)*(L+dz))), U=invert(q/d);
  return {a,b,L,d,dz,u:(U[0]+U[1])/2,v:Math.atanh(clamp(dz/L,-1+1e-12,1-1e-12))};
}
function atFraction(c,f){
  if(f===0)return [...c.a];if(f===1)return [...c.b];
  const p=move(c.a,c.b,f),u=c.u;
  p[2]=c.a[2]+c.d*f*sinhc(u*f)*Math.sinh(c.v-u*(1-f));
  return p;
}
function arcLength(c,f) {
  return c.d*f*sinhc(c.u*f)*Math.cosh(c.v-c.u*(1-f));
}
function fromArc(c,s) {
  if(s===0||s===1)return s;
  let lo=0,hi=1;
  for(let i=0;i<39;i++){
    const t=(lo+hi)/2;
    if(arcLength(c,t)<s*c.L)lo=t;else hi=t;
  }
  return (lo+hi)/2;
}
function bound(g,t0,t1,f0,f1,L){
  const [a0,b0]=endpoints(g,t0),[a1,b1]=endpoints(g,t1),
    d0=sub(b0,a0),d1=sub(b1,a1), d=hypotBounds(d0.slice(0,2),d1.slice(0,2)),
    dz=range(d0[2],d1[2]), absDz=[Math.max(0,dz[0],-dz[1]),Math.max(Math.abs(dz[0]),Math.abs(dz[1]))];
  const qMin=Math.sqrt(Math.max(0,(L-absDz[1])*(L+absDz[1]))),
    qMax=Math.sqrt(Math.max(0,(L-absDz[0])*(L+absDz[0])));
  // z = az + d*f*sinhc(u*f)*sinh(v - u*(1-f)). Monotone subexpressions
  // plus interval products conservatively enclose all times AND line positions.
  const u=[invert(qMin/d.hi)[0],invert(qMax/d.lo)[1]];
  const v=dz.map(z=>Math.atanh(clamp(z/L,-1+1e-12,1-1e-12)));
  const term=[v[0]-u[1]*(1-f0),v[1]-u[0]*(1-f1)].map(Math.sinh);
  const pos=[d.lo*f0*sinhc(u[0]*f0),d.hi*f1*sinhc(u[1]*f1)], Z=plus(range(a0[2],a1[2]),mult(pos,term));
  const xy=[0,1].map(i=>range(...[move(a0,b0,f0),move(a0,b0,f1),move(a1,b1,f0),move(a1,b1,f1)].map(p=>p[i])));
  return [...xy,Z].map(([lo,hi])=>[lo-NUM*(1+Math.abs(lo)),hi+NUM*(1+Math.abs(hi))]);
}
function evaluate(m,L,work){
  for(const g of m.spans){
    const ea=sub(g.b0,g.a0),eb=sub(g.b1,g.a1), dh=hypotBounds(ea.slice(0,2),eb.slice(0,2));
    const da=norm(ea),db=norm(eb);
    if(Math.max(da,db)>L+1e-10)return {state:'blocked',reason:'length-below-support-span',atS:da>=db?g.from:g.to,supportSpanM:round(Math.max(da,db))};
    if(dh.lo<.06-EPS)return {state:'blocked',reason:'vertical-plane-not-resolved',atS:round(g.from+g.dt*dh.f),horizontalSpanM:round(dh.lo)};
  }
  let unresolved=null;
  for(const g of m.spans){
    const stack=[[g.from,g.to,0,1]];
    while(stack.length){
      if(++work.spans>m.budget)return {state:'inconclusive',reason:'certification-budget'};
      const [a,b,s,e]=stack.pop(), B=bound(g,a,b,s,e,L);
      const floor=m.floor!==null&&B[2][0]<m.floor+m.pad-EPS;
      const boxes=m.boxes.filter(box=>!B.some(([lo,hi],i)=>lo>box.max[i]+EPS||hi<box.min[i]-EPS));
      if(!floor&&!boxes.length)continue;
      const t=(a+b)/2,f=(s+e)/2,p=atFraction(constants(...endpoints(g,t),L),f);
      if(floor&&p[2]<m.floor+m.pad-EPS)
        return {state:'blocked',reason:'line-below-floor-clearance',atS:round(t),lineFraction:round(f),point:rv(p)};
      const hit=boxes.find(box=>p.every((x,i)=>x>box.min[i]+EPS&&x<box.max[i]-EPS));
      if(hit)return {state:'blocked',reason:'line-inside-expanded-box',box:hit.id,atS:round(t),lineFraction:round(f),point:rv(p)};
      // Static endpoint segments never benefit from dividing time.
      const speed=(norm(sub(g.a1,g.a0))+norm(sub(g.b1,g.b0)))/g.dt;
      const splitTime=speed>0&&b-a>=.0005, splitLine=e-s>=.00015;
      if(splitTime&&(!splitLine||speed*(b-a)>L*(e-s)*.4)){
        stack.push([t,b,s,e],[a,t,s,e]);
      }else if(splitLine){
        stack.push([a,b,f,e],[a,b,s,f]);
      }else{unresolved={state:'inconclusive',reason:'near-limit-between-samples',atS:round(t),lineFraction:round(f)};}
    }
  }
  return unresolved??{state:'planned'};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('slackLine: '+why);};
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
    const q=clone(raw),{a,b,lengthsM:L,boxes:b0={}}=q;
    fields(q,['durationS','a','b','lengthsM','floorZ','boxes','radiusM','clearanceM','budget'],'spec');
    const duration=bounded(q.durationS,.12,22,'durationS'), pad=bounded(q.radiusM??.012,.001,.22,'radius')+
      bounded(q.clearanceM??.02,0,.7,'clearance margin');
    function path(k,label){
      if(!Array.isArray(k)||k.length<2||k.length>10)fail('provide 2–10 '+label+' keys');
      let last=-1;
      const s=k.map(r=>{
        if(!Array.isArray(r)||r.length!==2)fail('invalid '+label+' key');
        const t=bounded(r[0],0,duration,label+' key time');
        if(last>=0&&t-last<.004-EPS)fail('key times need 4 ms separation');last=t;
        return [t,tuple(r[1],3,-250,250,label+' position')];
      });
      if(s[0][0]!==0||s.at(-1)[0]!==duration)fail(label+' must cover both shot boundaries');
      return s;
    }
    const A=path(a,'support a'),B=path(b,'support b'), ts=[...new Set([...A,...B].map(x=>x[0]))].sort((a,b)=>a-b);
    if(ts.length>14||ts.some((t,i)=>i>0&&t-ts[i-1]<.004-EPS))fail('use up to 14 union key times, 4 ms apart');
    const spans=ts.slice(1).map((t,i)=>({from:ts[i],to:t,dt:t-ts[i],a0:read(A,ts[i]),a1:read(A,t),b0:read(B,ts[i]),b1:read(B,t)}));
    if(!Array.isArray(L)||L.length<1||L.length>12||L.some(n=>!number(n,.07,18))||new Set(L).size!==L.length)fail('provide 1–12 distinct candidate lengths');
    const floor=q.floorZ===undefined||q.floorZ===null?null:bounded(q.floorZ,-250,250,'floorZ');
    if(!plain(b0)||Object.keys(b0).length>12)fail('use up to 12 box obstacles');
    const boxes=Object.entries(b0).map(([id,b])=>{
      fields(b,['min','max'],'box '+id);
      const lo=tuple(b.min,3,-250,250,'box min'),hi=tuple(b.max,3,-250,250,'box max');
      if(lo.some((x,i)=>hi[i]-x<.001))fail('box needs positive dimensions');
      return {id,min:lo.map(x=>x-pad),max:hi.map(x=>x+pad)};
    });
    const budget=bounded(q.budget??18000,1,40000,'budget');if(!Number.isInteger(budget))fail('budget must be integer');
    return {duration,pad,spans,L,floor,boxes,budget};
  }
  function plan(raw){
    const m=parse(raw),work={spans:0},search={tested:0,blocked:0,unresolved:0,rectangles:0},reasons=[];
    for(const L of m.L){
      search.tested++;
      const x=evaluate(m,L,work);search.rectangles=Math.min(work.spans,m.budget);
      if(x.state==='planned'){
        const r={state:'planned',lengthM:L,firstByProvidedOrder:search.unresolved===0,search,reasons,...flags()};
        plans.set(r,{m,L});return r;
      }
      if(x.state==='inconclusive')search.unresolved++;else search.blocked++;
      if(reasons.length<8)reasons.push({lengthM:L,...x});
      if(work.spans>m.budget)break;
    }
    return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-authored-length-passed',search,reasons,...flags()};
  }
  function at(p,t,raw={}){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,L}=v,o=clone(raw);fields(o,['count'],'scrub');
    bounded(t,0,m.duration,'time');
    const count=bounded(o.count??9,3,33,'sample count');if(!Number.isInteger(count))fail('sample count must be integer');
    const g=m.spans.find(x=>t<x.to)||m.spans.at(-1), c=constants(...endpoints(g,t),L);
    const f=c.u>1e-10?clamp(.5-c.v/(2*c.u),0,1):c.a[2]<c.b[2]?0:1;
    return {state:'predicted',atS:t,lengthM:L,lowest:{horizontalFraction:round(f),position:rv(atFraction(c,f))},
      points:Array.from({length:count},(_,i)=>rv(atFraction(c,fromArc(c,i/(count-1))))),
      geometry:{horizontalSpanM:round(c.d),heightDifferenceM:round(c.dz),slackM:round(L-norm(sub(c.a,c.b)))},...flags()};
  }
  return {globals:{slackLine:{plan,at}}};
}
