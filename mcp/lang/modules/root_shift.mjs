// Fit a fictional pelvis track to two supplied foot tracks and geometric support phases.
import {isProxy} from 'node:util/types';
const tags=['weight transfer','root track','planted feet','stance shift','footfall blocking','pelvis path','leg reach','offline gait'];
const example='const p=rootShift.plan({durationS:2,feet:{left:{keys:[[0,[-.17,0,0]],[.4,[-.17,0,0]],[.7,[-.17,.23,.09]],[1,[-.17,.46,0]],[2,[-.17,.46,0]]],plants:[[0,.4],[1,2]],offset:[-.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]},right:{keys:[[0,[.17,0,0]],[1.3,[.17,0,0]],[1.55,[.17,.23,.09]],[1.82,[.17,.46,0]],[2,[.17,.46,0]]],plants:[[0,1.3],[1.82,2]],offset:[.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]}},root:{heightsM:[.79,.84]}});';
export const api=[
  {name:'rootShift.plan',tags,sig:'rootShift.plan({durationS,feet,root={},budget=20000})',required:['state','search','executed'],
    returns:'{state,reason?,keysS?,objective?,search,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Generate and select a shared pelvis track between authored foot paths and support changes. Certifies modeled support, root speed and both knees’ continuous two-link reach and bend limits between knots. No actual balance, terrain, gait playback or game. See docs/root-shift.md.',example:example+'\nreturn p;'},
  {name:'rootShift.at',tags,sig:'rootShift.at(originalPlan,atS)',required:['state','root','feet','executed'],
    returns:'{state,root,feet,projectedComXY,supportMarginM,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Scrub the authored root, foot tip/knee models and current planted support phase.',example:example+'\nreturn p.state==="planned"?rootShift.at(p,.8):p;'},
  {name:'rootShift.track',tags,sig:'rootShift.track(originalPlan)',required:['state','bodyTrack','executed'],
    returns:'{state,bodyTrack,limbPlan?,limbCompatible,executed:false,runtimeContact:null,visualConfirmed:null}',
    summary:'Offline. Export the original modeled piecewise-linear body track and, when current public limits permit, a full limb.plan input for both continuous foot tips.',example:example+'\nreturn p.state==="planned"?rootShift.track(p):p;'}
];
export const checks=[{name:'a virtual pelvis transfers between planted shoes on one continuous track',
  code:example+'\nconst a=rootShift.at(p,.7),b=rootShift.at(p,1.55); return p.state==="planned" && a.feet.right.planted && b.feet.left.planted && !p.executed;'}];

const R=Math.PI/180, E=1e-8;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const rot=([x,y,z],r)=>[Math.cos(r)*x-Math.sin(r)*y,Math.sin(r)*x+Math.cos(r)*y,z];
const cross2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const scope=()=>({source:'provided-kinematic-weight-shift',executed:false,visualConfirmed:null,runtimeContact:null,worldBalance:null});
const SIDES=['left','right'];
function read(keys,t){
  const i=keys.findIndex(q=>q[0]>=t);if(keys[i][0]===t)return keys[i][1];
  const [tb,b]=keys[i],[ta,a]=keys[i-1];
  return move(a,b,(t-ta)/(tb-ta));
}
function hull(points) {
  const clean=[...points].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const side=rows=>{
    const f=[];for(const p of rows){
      while(f.length>=2&&cross2(f.at(-2),f.at(-1),p)<=1e-13)f.pop();
      f.push(p);
    }
    return f.slice(0,-1);
  };
  return [...side(clean),...side([...clean].reverse())];
}
function edgesFrom(poly) {
  return poly.map((a,i)=>{
    const b=poly[(i+1)%poly.length], n=unit([a[1]-b[1],b[0]-a[0],0]);
    return {n,d:n[0]*a[0]+n[1]*a[1]};
  });
}
function sole(f,p) {
  const [u,v]=f.sole;
  return [-1,1].flatMap(a=>[-1,1].map(b=>add(p,rot([a*u,b*v,0],f.yaw)).slice(0,2)));
}
function margin(root,m,edges) {
  const p=add(root,m.com);
  return Math.min(...edges.map(e=>dot(e.n,p)-e.d));
}
function inspectSpan(l,a,b) {
  const d=sub(b,a),dd=dot(d,d), rr=dot(a,a), rd=dot(a,d),
    near=norm(move(a,b,dd?clamp(-rd/dd,0,1):0)),far=Math.max(norm(a),norm(b));
  if(far>l.high+2e-10)return 'reach';
  if(near<l.low-2e-10||near<1e-8)return 'fold';
  const ar=dot(a,l.pole),br=dot(d,l.pole),den=br*rd-ar*dd,crit=den?(ar*rd-br*rr)/den:-1;
  for(const t of crit>0&&crit<1?[0,1,crit]:[0,1]){
    const x=move(a,b,t);
    if(Math.abs(dot(x,l.pole))>norm(x)*(l.maxAlign+1e-11))return 'bend-pole';
  }
  return null;
}
function makeChoices(m,t,i,phases){
  const ft=m.feet.map(f=>read(f.keys,t)),avg=move(ft[0],ft[1],.5);
  const preferred=add(avg,[0,0,m.heights[0]]);
  const relevant=[phases[i-1],phases[i]].filter(Boolean).flatMap(p=>p.edges);
  const points=[],seen=new Set();let supportReject=0,limbReject=0;
  for(const base of [avg,...ft])for(const shift of m.shifts)for(const h of m.heights){
    const p=[base[0]+shift[0]-m.com[0],base[1]+shift[1]-m.com[1],avg[2]+h],
      hash=p.map(round).join(',');
    if(seen.has(hash))continue;
    seen.add(hash);
    if(margin(p,m,relevant)<m.margin-E){supportReject++;continue;}
    const relative=ft.map((v,i)=>sub(v,add(p,m.feet[i].hip)));
    if(m.feet.some((f,i)=>inspectSpan(f,relative[i],relative[i]))){limbReject++;continue;}
    points.push({p,relative,score:norm(sub(p,preferred))});
  }
  return {points,supportReject,limbReject};
}
function phases(m) {
  const p=[];
  for(let i=1;i<m.ts.length;i++){
    const a=m.ts[i-1],b=m.ts[i];
    const sides=m.feet.map((f,j)=>({f,j})).filter(({f})=>f.plants.some(([lo,hi])=>lo<=a&&b<=hi));
    if(!sides.length)return {why:'no-modeled-plant',withinS:[a,b]};
    const edges=edgesFrom(hull(sides.flatMap(({f})=>sole(f,read(f.keys,a)))));
    p.push({a,b,sides:sides.map(({j})=>j),edges});
  }
  return {p};
}
function solve(m,p){
  const knots=m.ts.map((t,i)=>makeChoices(m,t,i,p)), search={edgesTested:0,rootCandidates:knots.map(q=>q.points.length),rejections:Object.create(null)};
  function reject(k){search.rejections[k]=(search.rejections[k]??0)+1;}
  const empty=knots.findIndex(q=>!q.points.length);
  if(empty>=0){
    const c=knots[empty];
    return {state:'blocked',reason:'no-root-candidate-at-knot',atS:m.ts[empty],search,
      rejectedAtKnot:{support:c.supportReject,limbs:c.limbReject}};
  }
  let active=knots[0].points.map((a,i)=>({cost:a.score,path:[i]}));
  for(let i=1;i<knots.length;i++){
    const {a,b}=p[i-1],dt=b-a, before=knots[i-1].points, after=knots[i].points, next=Array(after.length).fill(null);
    for(const [j,l] of active.entries())if(l)for(const [k,r] of after.entries()){
      if(search.edgesTested>=m.budget)return {state:'inconclusive',reason:'search-budget',withinS:[a,b],search};
      search.edgesTested++;
      const x=before[j],travel=norm(sub(x.p,r.p));
      if(travel/dt>m.speed+E){reject('root-speed');continue;}
      let problem=null;
      for(let leg=0;leg<2;leg++){
        const why=inspectSpan(m.feet[leg],x.relative[leg],r.relative[leg]);
        if(why){problem=SIDES[leg]+':'+why;break;}
      }
      if(problem){reject(problem);continue;}
      const cost=l.cost+r.score+m.travelCost*travel;
      if(!next[k]||cost<next[k].cost-E)next[k]={cost,path:[...l.path,k]};
    }
    active=next;
    if(!active.some(Boolean))return {state:'blocked',reason:'no-continuous-candidate-edge',withinS:[a,b],search};
  }
  const b=active.filter(Boolean).sort((a,b)=>a.cost-b.cost)[0],
    track=b.path.map((j,i)=>[m.ts[i],knots[i].points[j].p]);
  return {state:'planned',track,cost:b.cost,search};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('rootShift: '+why);};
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
    const q=clone(raw),{feet:f,root:r={}}=q;
    fields(q,['durationS','feet','root','budget'],'spec');fields(f,SIDES,'feet');
    fields(r,['yawDeg','heightsM','shiftsM','comOffsetM','supportMarginM','maxSpeedMps','travelPenalty'],'root');
    const duration=bounded(q.durationS,.12,24,'durationS'),budget=bounded(q.budget??20000,1,50000,'budget'),
      yaw=bounded(r.yawDeg??0,-360,360,'root yaw')*R,heights=r.heightsM??[.84,.77,.91],shifts=r.shiftsM??[[0,0],[0,-.045],[0,.045]];
    if(!Number.isInteger(budget))fail('budget must be integer');
    if(!Array.isArray(heights)||heights.length<1||heights.length>4||new Set(heights).size!==heights.length||heights.some(x=>!number(x,.15,2.4)))
      fail('provide 1–4 preferred root heights above mean tip level');
    if(!Array.isArray(shifts)||shifts.length<1||shifts.length>6)fail('provide 1–6 root XY shifts');
    for(const x of shifts)tuple(x,2,-.55,.55,'root shift');
    const com=rot([...tuple(r.comOffsetM??[0,0],2,-.6,.6,'COM offset'),0],yaw);
    const feet=SIDES.map(side=>{
      const g=f[side];fields(g,['keys','plants','offset','pole','lengthsM','flexDeg','minPoleAngleDeg','soleHalfM','yawDeg'],side);
      if(!Array.isArray(g.keys)||g.keys.length<2||g.keys.length>12)fail('provide 2–12 '+side+' keys');
      let last=-1;
      const keys=g.keys.map(row=>{
        if(!Array.isArray(row)||row.length!==2)fail('invalid offset key shape');
        const t=bounded(row[0],0,duration,'foot key time');
        if(last>=0&&t-last<.004-E)fail('foot times require 4 ms separation');
        last=t;return [t,tuple(row[1],3,-250,250,'foot tip position')];
      });
      if(keys[0][0]!==0||keys.at(-1)[0]!==duration)fail('foot keys must span the shot');
      if(!Array.isArray(g.plants)||g.plants.length<1||g.plants.length>6)fail(side+' needs 1–6 plant phases');
      last=-1;
      const plants=g.plants.map(x=>{
        const [a,b]=tuple(x,2,0,duration,'plant phase');
        if(b-a<.02-E||a<last)fail('plant phases must be ordered and last at least .02 s');
        last=b;
        const base=read(keys,a),rest=[read(keys,b),...keys.filter(([t])=>a<t&&t<b).map(k=>k[1])];
        if(rest.some(p=>norm(sub(p,base))>E))fail('a planted '+side+' foot changes position');
        return [a,b];
      });
      const lengths=tuple(g.lengthsM,2,.03,2,'leg lengths'),offset=rot(tuple(g.offset,3,-2,2,'hip offset'),yaw),
        v=tuple(g.pole,3,-3,3,'bend pole'),flex=tuple(g.flexDeg??[5,155],2,.25,179.75,'flex range');
      if(norm(v)<1e-8||flex[0]>flex[1])fail('invalid two-link bend geometry');
      const poleAngle=bounded(g.minPoleAngleDeg??8,1,89,'minimum pole angle'),
        reach=a=>Math.hypot(lengths[0]-lengths[1],2*Math.sqrt(lengths[0]*lengths[1])*Math.cos(.5*a*R));
      return {keys,plants,sole:tuple(g.soleHalfM??[.085,.15],2,.025,.5,'sole half size'),yaw:bounded(g.yawDeg??0,-360,360,'sole yaw')*R,
        hip:offset,pole:rot(unit(v),yaw),lengths,flex,poleAngle,low:reach(flex[1]),high:reach(flex[0]),maxAlign:Math.cos(poleAngle*R)};
    });
    const ts=[...new Set(feet.flatMap(f=>[...f.keys.map(k=>k[0]),...f.plants.flat()]))].sort((a,b)=>a-b);
    if(ts.length>16||ts.some((t,i)=>i>0&&t-ts[i-1]<.004-E))fail('union of foot/plant times needs at most 16 keys, 4 ms apart');
    return {duration,budget,ts,feet,yaw,com,heights,shifts,margin:bounded(r.supportMarginM??.025,0,.4,'support inset margin'),
      speed:bounded(r.maxSpeedMps??2.6,.1,8,'root speed'),travelCost:bounded(r.travelPenalty??.25,0,8,'translation penalty')};
  }
  function plan(raw){
    const m=parse(raw),{p,why,withinS}=phases(m);
    if(!p)return {state:'blocked',reason:why,withinS,search:{edgesTested:0},...scope()};
    const q=solve(m,p);
    if(q.state!=='planned')return {...q,...scope()};
    const r={state:'planned',keysS:[...m.ts],objective:round(q.cost),search:q.search,supportPhases:p.map(v=>({fromS:v.a,toS:v.b,planted:v.sides.map(i=>SIDES[i])})),...scope()};
    plans.set(r,{m,p,track:q.track});return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');return v;}
  function at(p,t){
    const {m,p:phases,track}=get(p);bounded(t,0,m.duration,'time');
    const s=phases.find(x=>t<x.b)||phases.at(-1), root=read(track,t),feet={};
    for(const [i,l] of m.feet.entries()){
      const point=read(l.keys,t),hip=add(root,l.hip),d=sub(point,hip),length=norm(d),ax=unit(d);
      const bend=unit(sub(l.pole,mul(ax,dot(ax,l.pole)))),[a,b]=l.lengths;
      const along=(a*a-b*b+length*length)/(2*length), out=Math.sqrt(Math.max(0,a*a-along*along));
      feet[SIDES[i]]={tip:rv(point),hip:rv(hip),knee:rv(add(hip,add(mul(ax,along),mul(bend,out)))),
        planted:s.sides.includes(i),reachMarginM:round(Math.min(length-l.low,l.high-length))};
    }
    return {state:'predicted',atS:t,root:rv(root),feet,projectedComXY:rv(add(root,m.com).slice(0,2)),
      supportMarginM:round(margin(root,m,s.edges)),requiredSupportMarginM:m.margin,...scope()};
  }
  function track(p){
    const {m,track}=get(p),bodyTrack={id:'shiftRoot',keys:track.map(([t,v])=>[t,[...v]])};
    const compatible=track.length<=12&&m.feet.every(l=>l.keys.length<=8);
    const limbPlan=compatible?{durationS:m.duration,bodyTracks:[bodyTrack],limbs:Object.fromEntries(m.feet.map((l,i)=>[SIDES[i],{
      lengthsM:[...l.lengths],offset:[...l.hip],pole:[...l.pole],flexDeg:[...l.flex],minPoleAngleDeg:l.poleAngle,
      holds:[{id:'authoredTipTrack',fromS:0,toS:m.duration,target:{keys:l.keys.map(([t,v])=>[t,[...v]])}}]
    }]))}:null;
    return {state:'authored',bodyTrack,limbCompatible:compatible,limbPlan,...scope()};
  }
  return {globals:{rootShift:{plan,at,track}}};
}
