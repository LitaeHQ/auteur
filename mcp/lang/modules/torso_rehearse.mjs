// Jointly rehearse an articulated fictional torso in a supplied stage plane.
import {isProxy} from 'node:util/types';
const tags=['spine posing','neck and chest','multilink torso','pose transition','pelvis anchor','capsule clearance','offline performance'];
const example='const p=torsoRehearse.plan({links:[{id:"low",lengthM:.3,turnsDeg:[0,-15,15]},{id:"chest",lengthM:.3,turnsDeg:[0,-15,15]},{id:"head",lengthM:.2,turnsDeg:[0,-15,15]}],beats:[{atS:0,pelvis:[0,0],headingDeg:90,targets:{head:{at:[0,.8],withinM:.024}}},{atS:1.5,pelvis:[.3,0],headingDeg:90,targets:{head:{at:[.53,.76],withinM:.055,headingDeg:75,headingWithinDeg:17}}}],boxes:{top:{min:[-.1,.89],max:[.8,1.1]}}});';
export const api=[
  {name:'torsoRehearse.plan',tags,sig:'torsoRehearse.plan({links,beats,plane={},boxes={},clearanceM=.015,maxBendDeg=130,baseRateDegPerS=120,budget=18000})',
    required:['state','search','executed'],returns:'{state,reason?,keys?,search,executed:false,visualConfirmed:null,runtimePose:null}',
    summary:'Offline. Fit the preferred pose sequence for an articulated fictional torso and neck over supplied pelvis beats, target marks and tilt cones. Certifies link-capsule clearance and turn rates throughout each transition. No actual bones, collisions, contact or game. See docs/torso-rehearse.md.',example:example+'\nreturn p;'},
  {name:'torsoRehearse.at',tags,sig:'torsoRehearse.at(originalPlan,atS)',required:['state','pose','executed'],
    returns:'{state,pose,atS,minimumPlanarClearanceM,executed:false,visualConfirmed:null,runtimePose:null}',
    summary:'Offline. Scrub modeled pelvis, local bend angles, joint locations and stage-plane headings on an original successful torso sequence.',example:example+'\nreturn p.state==="planned"?torsoRehearse.at(p,.75):p;'}
];
export const checks=[{name:'a virtual torso leans to a head mark without running into the scenic header',
  code:example+'\nconst a=torsoRehearse.at(p,1.5); return p.state==="planned" && a.minimumPlanarClearanceM>=.015 && a.pose.joints.length===3 && !p.executed;'}];

const R=Math.PI/180,E=1e-8,DT=.00045;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const scope=()=>({source:'provided-kinematic-torso',executed:false,visualConfirmed:null,runtimePose:null,worldClearance:null});
const wrap=r=>((r+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
const world=(m,[x,y])=>add(m.origin,add(mul(m.U,x),mul(m.V,y)));
function boxDistance(p,b){return norm(p.map((x,i)=>Math.max(b.lo[i]-x,x-b.hi[i],0)));}
function capsuleDistance(a,b,o){
  const u=sub(b,a),spans=[0,1];
  for(let i=0;i<2;i++)if(u[i]!==0)for(const edge of [o.lo[i],o.hi[i]]){
    const t=(edge-a[i])/u[i];if(t>0&&t<1)spans.push(t);
  }
  spans.sort((a,b)=>a-b);
  let min=Math.min(...spans.map(t=>boxDistance(move(a,b,t),o)));
  for(let i=1;i<spans.length;i++){
    const s=spans[i-1],e=spans[i],mid=move(a,b,(s+e)/2);
    const v=[],c=[];
    for(const [j,x] of mid.entries()){
      if(x<o.lo[j]){v.push(-u[j]);c.push(o.lo[j]-a[j]);}
      else if(x>o.hi[j]){v.push(u[j]);c.push(a[j]-o.hi[j]);}
    }
    const den=dot(v,v);
    if(den)min=Math.min(min,boxDistance(move(a,b,clamp(-dot(v,c)/den,s,e)),o));
  }
  return min;
}
function forward(m,pelvis,heading,turns){
  let p=pelvis,theta=heading;const poses=[];
  for(const [i,l] of m.links.entries()){
    theta+=turns[i];
    const q=add(p,[l.length*Math.cos(theta),l.length*Math.sin(theta)]);
    poses.push({id:l.id,theta,a:p,b:q,bend:turns[i]});p=q;
  }
  return poses;
}
function clearances(m,poses) {
  return poses.map((p,i)=>{
    let gap=Infinity,name=null;
    for(const b of m.boxes) {
      const d=capsuleDistance(p.a,p.b,b)-m.links[i].radius;
      if(d<gap){gap=d;name=b.id;}
    }
    return {link:p.id,box:name,gap};
  });
}
function choices(m,beat){
  const out=[],rejections={bend:0,mark:0,heading:0,clearance:0};
  function next(turns,effort,sum){
    if(sum>m.maxBend+E){rejections.bend++;return;}
    if(turns.length<m.links.length){
      const l=m.links[turns.length];for(const d of l.turns)next([...turns,d],effort+Math.abs(d-l.prefer),sum+Math.abs(d));
      return;
    }
    const poses=forward(m,beat.root,beat.angle,turns);
    for(const [i,c] of beat.goals){
      if(c.point&&norm(sub(poses[i].b,c.point))>c.within+E){rejections.mark++;return;}
      if(c.heading!==null&&Math.abs(wrap(poses[i].theta-c.heading))>c.headingWithin+E){rejections.heading++;return;}
    }
    if(clearances(m,poses).some(p=>p.gap<m.clearance-E)){rejections.clearance++;return;}
    out.push({turns,effort});
  }
  next([],0,0);
  return {out,rejections};
}
function transition(m,before,after,from,to,work) {
  const dt=after.t-before.t,base=(after.angle-before.angle)/dt,rb=norm(sub(before.root,after.root))/dt;
  const local=sub(to.turns,from.turns).map(x=>x/dt);
  if(Math.abs(base)>m.baseRate+E)return {state:'blocked',reason:'pelvis-turn-rate'};
  if(local.some((v,i)=>Math.abs(v)>m.links[i].rate+E))return {state:'blocked',reason:'local-bend-rate'};
  if(!m.boxes.length)return {state:'planned'};
  let w=base,v=rb;
  const rate=m.links.map((l,i)=>{w+=local[i];v+=Math.abs(w)*l.length;return v;});
  let unresolved=null;
  const stack=[[before.t,after.t]];
  while(stack.length){
    if(++work.intervals>m.budget)return {state:'inconclusive',reason:'certification-budget'};
    const [a,b]=stack.pop(),mid=(a+b)/2,u=(mid-before.t)/dt,
      pose=forward(m,move(before.root,after.root,u),before.angle+(after.angle-before.angle)*u,move(from.turns,to.turns,u)),
      gaps=clearances(m,pose),hit=gaps.find(x=>x.gap<m.clearance-E);
    if(hit)return {state:'blocked',reason:'moving-link-clearance',atS:round(mid),link:hit.link,box:hit.box,gapM:round(hit.gap)};
    // A material point on each centreline is a convex interpolation of its
    // endpoints. The capsule distance can change no faster than their
    // maximum speed; the bound includes all ancestor angular motion.
    if(gaps.every((x,i)=>x.gap+E>=m.clearance+rate[i]*(b-a)/2))continue;
    if(b-a<DT){unresolved={state:'inconclusive',reason:'near-limit-between-samples',atS:round(mid)};continue;}
    stack.push([mid,b],[a,mid]);
  }
  return unresolved??{state:'planned'};
}
function solve(m){
  const choicesByBeat=m.beats.map(q=>choices(m,q)), work={intervals:0}, search={tested:0,inspectedIntervals:0,unresolved:0,
    poseCounts:choicesByBeat.map(q=>q.out.length),rejections:Object.create(null)};
  const missing=choicesByBeat.findIndex(q=>!q.out.length);
  if(missing>=0)return {state:'blocked',reason:'no-pose-at-beat',atS:m.beats[missing].t,rejection:choicesByBeat[missing].rejections,search};
  let active=choicesByBeat[0].out.map((x,i)=>({cost:x.effort,path:[i]}));
  const witnesses=Object.create(null);
  for(let i=1;i<m.beats.length;i++){
    const before=m.beats[i-1],after=m.beats[i],left=choicesByBeat[i-1].out,right=choicesByBeat[i].out,next=Array(right.length).fill(null);
    const interval=[before.t,after.t];
    outer: for(const [a,prev] of active.entries())if(prev)for(const [b,r] of right.entries()){
      const l=left[a],cost=prev.cost+r.effort+.35*sub(l.turns,r.turns).reduce((a,v)=>a+Math.abs(v),0);
      if(next[b]&&cost>=next[b].cost-E)continue;
      if(search.tested>=m.budget||work.intervals>m.budget){
        search.unresolved++;
        search.rejections['search-budget']=(search.rejections['search-budget']??0)+1;
        break outer;
      }
      search.tested++;
      const x=transition(m,before,after,l,r,work);
      search.inspectedIntervals=Math.min(work.intervals,m.budget);
      if(x.state!=='planned'){
        search.rejections[x.reason]=(search.rejections[x.reason]??0)+1;
        if(!Object.hasOwn(witnesses,x.reason))witnesses[x.reason]={interval,...x};
        if(x.state==='inconclusive')search.unresolved++;
        continue;
      }
      next[b]={cost,path:[...prev.path,b]};
    }
    if(!next.some(Boolean))return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'bounded-certification-incomplete':'no-compatible-pose-transition',interval,search,witnesses};
    active=next;
  }
  const best=active.filter(Boolean).sort((a,b)=>a.cost-b.cost)[0],
    track=best.path.map((j,i)=>({...m.beats[i],turns:choicesByBeat[i].out[j].turns}));
  return {state:'planned',track,cost:best.cost,search,witnesses};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('torsoRehearse: '+why);};
  function clone(v,b={left:3000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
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
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);return v;
  }
  function parse(raw){
    const q=clone(raw),{links:A,beats:B,plane:p={},boxes:bb={}}=q;
    fields(q,['links','beats','plane','boxes','clearanceM','maxBendDeg','baseRateDegPerS','budget'],'spec');
    fields(p,['origin','right','up'],'plane');
    const origin=tuple(p.origin??[0,0,0],3,-250,250,'origin'),
      u=tuple(p.right??[1,0,0],3,-2,2,'plane right'),v=tuple(p.up??[0,0,1],3,-2,2,'plane up');
    if(norm(u)<.01||norm(v)<.01)fail('nonzero plane directions required');
    const U=unit(u), rawV=sub(unit(v),mul(U,dot(unit(v),U)));if(norm(rawV)<.05)fail('plane directions must differ');
    if(!Array.isArray(A)||A.length<2||A.length>5||A.some(x=>!plain(x)||!id(x.id))||
      new Set(A.map(x=>x.id.toLowerCase())).size!==A.length)fail('provide 2–5 distinct links');
    const links=A.map(l=>{
      fields(l,['id','lengthM','turnsDeg','radiusM','preferredDeg','maxBendRateDegPerS'],'link '+l.id);
      if(!Array.isArray(l.turnsDeg)||l.turnsDeg.length<1||l.turnsDeg.length>6||l.turnsDeg.some(v=>!number(v,-100,100))||
        new Set(l.turnsDeg).size!==l.turnsDeg.length)fail('provide 1–6 distinct link bends');
      return {id:l.id,length:bounded(l.lengthM,.025,1.25,'link length'),radius:bounded(l.radiusM??.05,.006,.6,'link radius'),
        turns:l.turnsDeg.map(x=>x*R),prefer:bounded(l.preferredDeg??0,-100,100,'preferred bend')*R,
        rate:bounded(l.maxBendRateDegPerS??140,3,480,'local bend rate')*R};
    });
    if(links.reduce((a,l)=>a*l.turns.length,1)>850)fail('use at most 850 pose combinations per beat');
    if(!plain(bb)||Object.keys(bb).length>12)fail('use up to twelve named stage-plane boxes');
    const boxes=Object.entries(bb).map(([id,b])=>{
      fields(b,['min','max'],'box '+id);
      const lo=tuple(b.min,2,-30,30,'box minimum'),hi=tuple(b.max,2,-30,30,'box maximum');
      if(lo.some((x,i)=>hi[i]-x<.001))fail('box needs positive dimensions');return {id,lo,hi};
    });
    if(!Array.isArray(B)||B.length<2||B.length>10)fail('provide 2–10 beats');
    let prior=-1;
    const beats=B.map(b=>{
      fields(b,['atS','pelvis','headingDeg','targets'],'beat');
      const t=bounded(b.atS,0,25,'beat time');
      if(prior>=0&&t-prior<.02-E)fail('beats require .02 s separation');prior=t;
      const t0=b.targets??{};if(!plain(t0)||Object.keys(t0).length>5)fail('invalid target map');
      const goals=Object.entries(t0).map(([k,g])=>{
        const i=links.findIndex(x=>x.id===k);if(i<0)fail('unknown target link');
        fields(g,['at','withinM','headingDeg','headingWithinDeg'],'target '+k);
        if(g.at===undefined&&g.headingDeg===undefined)fail('target needs point or heading');
        return [i,{point:g.at===undefined?null:tuple(g.at,2,-30,30,'target point'),within:bounded(g.withinM??.035,.001,.8,'position band'),
          heading:g.headingDeg===undefined?null:bounded(g.headingDeg,-1440,1440,'target angle')*R,
          headingWithin:bounded(g.headingWithinDeg??10,.1,120,'heading cone')*R}];
      });
      return {t,root:tuple(b.pelvis,2,-30,30,'pelvis'),angle:bounded(b.headingDeg,-1440,1440,'pelvis heading')*R,goals};
    });
    if(beats[0].t!==0)fail('first beat must be at 0 s');
    const budget=bounded(q.budget??18000,1,55000,'budget');if(!Number.isInteger(budget))fail('budget must be integer');
    return {origin,U,V:unit(rawV),links,boxes,beats,budget,clearance:bounded(q.clearanceM??.015,0,.7,'clearance margin'),
      maxBend:bounded(q.maxBendDeg??130,1,420,'total absolute bend')*R,baseRate:bounded(q.baseRateDegPerS??120,1,720,'pelvis turn rate')*R};
  }
  function plan(raw){
    const m=parse(raw),r=solve(m);
    if(r.state!=='planned')return {...r,...scope()};
    const out={state:'planned',keys:r.track.map(s=>({atS:s.t,pelvis:rv(s.root),headingDeg:round(s.angle/R),
      turnsDeg:Object.fromEntries(m.links.map((l,i)=>[l.id,round(s.turns[i]/R)]))})),preferenceCost:round(r.cost),
      optimalAmongCertifiablePaths:r.search.unresolved===0,search:r.search,witnesses:r.witnesses,...scope()};
    plans.set(out,{m,track:r.track});return out;
  }
  function at(p,t){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,track}=v;bounded(t,0,track.at(-1).t,'time');
    const i=track.findIndex(k=>k.t>=t),a=track[i-1]??track[i],b=track[i],f=a.t===b.t?0:(t-a.t)/(b.t-a.t),
      root=move(a.root,b.root,f),angle=a.angle+(b.angle-a.angle)*f,turns=move(a.turns,b.turns,f),
      joints=forward(m,root,angle,turns),gaps=clearances(m,joints);
    return {state:'predicted',atS:t,pose:{pelvis:rv(world(m,root)),pelvisHeadingDeg:round(angle/R),
      joints:joints.map(q=>({id:q.id,position:rv(world(m,q.b)),planarPosition:rv(q.b),headingDeg:round(q.theta/R),bendDeg:round(q.bend/R)}))},
      minimumPlanarClearanceM:m.boxes.length?round(Math.min(...gaps.map(q=>q.gap))):null,...scope()};
  }
  return {globals:{torsoRehearse:{plan,at}}};
}
