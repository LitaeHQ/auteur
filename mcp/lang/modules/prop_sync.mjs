// Plan shared space for supplied moving scenery. No dispatch or playback.
import {axesFromRotation,toWorld} from './spatial.mjs';

const ex=`const box={min:[-.4,-.4,-.3],max:[.4,.4,.3]};
const tracks={
  red:{box,starts:[0],keys:[{at:0,pos:[-3,0,1]},{at:6,pos:[3,0,1]}]},
  gold:{box,starts:[0,.5,1.5,2],keys:[{at:0,pos:[0,-3,1]},{at:6,pos:[0,3,1]}]},
};
const p=propSync.plan({tracks});`;
const tags=['moving scenery','concurrent prop timing','collision choreography','shared space','clearance','3D moving boxes','synchronized prop motion','proxy'];
export const api=[{
  name:'propSync.plan',tags,
  sig:'propSync.plan({tracks,obstacles={},clearanceM=0.03,deadlineS=40,rotationBudget=3500})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"provided",executed:false,search,starts?,durationS?,fastestProved?,visualConfirmed:null}',
  required:['state','executed','search','visualConfirmed'],
  summary:'Offline. Schedule complete authored 3D prop tracks over supplied start offsets. Check simultaneous translating oriented boxes throughout each interval, conservatively enclose full Euler rotation, preserve start and end homes as blockers, and retain exact poses for proxy inspection. No task, game or real collision/visibility claim. See docs/prop-sync.md.',
  example:ex+'\nreturn p',
},{
  name:'propSync.at',tags,
  sig:'propSync.at(originalPlan,atS)',
  returns:'{state:"predicted",source:"provided",executed:false,atS,boxes,phases,visualConfirmed:null}',
  required:['state','executed','boxes','phases','visualConfirmed'],
  summary:'Offline. Scrub all original planned prop tracks on the same take clock. Return exact modeled part poses for proxy playblast or separately authored camera work. No game motion or visibility evidence.',
  example:ex+'\nreturn p.state==="planned"?propSync.at(p,p.durationS/2):p',
}];
export const checks=[{name:'a perpendicular stage crossing waits exactly long enough to clear the model',
  code:ex+'\nreturn p.state==="planned"&&p.starts.gold===2&&p.durationS===8&&!p.executed'}];

const eps=1e-8, rad=Math.PI/180;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const tuple=(v,n,cap)=>Array.isArray(v)&&v.length===n&&[...v].every(q=>number(q,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>Math.round(n*1e8)/1e8||0;
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v);
const scale=(v,s)=>v.map(x=>s*x);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const signed=y=>((y+180)%360+360)%360-180;
const mix=(x,y,u)=>x.map((v,i)=>v+u*(y[i]-v));
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Clearance is a conservative separating-axis distance over supplied rigid boxes, no terrain, meshes, attachments or actual physics.',
  'Tracks linearly interpolate world pivots and shortest per-component order-2 Euler angles; holds remain occupied.',
  'Only supplied start offsets and this authored motion model are searched. A plan neither runs nor verifies a game or rendered take.',
];

function solid(box,pos,rot) {
  const basis=axesFromRotation(rot), axes=[basis.right,basis.forward,basis.up],
    pivot={pos,...basis}, center=box.min.map((x,i)=>(x+box.max[i])/2);
  return {axes,c:toWorld(pivot,center),half:box.min.map((x,i)=>(box.max[i]-x)/2)};
}
function axes(a,b) {
  const list=[...a.axes,...b.axes];
  for(const x of a.axes) for(const y of b.axes) {
    const v=cross(x,y), d=norm(v);
    if(d>1e-8) list.push(scale(v,1/d));
  }
  return list;
}
const range=(q,u)=>q.axes.reduce((p,v,i)=>p+Math.abs(dot(v,u))*q.half[i],0);
function gap(a,b) {
  const c=sub(a.c,b.c);
  return Math.max(...axes(a,b).map(u=>Math.abs(dot(c,u))-range(a,u)-range(b,u)));
}
function swept(a,b,relativeV,margin) {
  const start=sub(a.c,b.c);
  let min=0,max=1;
  for(const u of axes(a,b)) {
    const d=dot(start,u), v=dot(relativeV,u), extent=range(a,u)+range(b,u)+margin+eps;
    if(v===0){if(Math.abs(d)>extent)return null;continue;}
    const t=(-extent-d)/v,s=(extent-d)/v;
    min=Math.max(min,Math.min(t,s));
    max=Math.min(max,Math.max(t,s));
    if(min>max) return null;
  }
  return [min,max];
}
function pose(track,at,begins) {
  const t=at-begins, k=track.keys;
  if(t<=0||k.length===1)return k[0];
  if(t>=track.duration)return k.at(-1);
  const i=k.findIndex(v=>v.at>=t), a=k[i-1],b=k[i], u=(t-a.at)/(b.at-a.at);
  return {pos:mix(a.pos,b.pos,u),rotDeg:mix(a.rotDeg,b.rotDeg,u)};
}
const cornerRadius=box=>norm(box.min.map((v,i)=>Math.max(Math.abs(v),Math.abs(box.max[i]))));
function rotationPad(a,b,box) {
  const r=cornerRadius(box);
  return sub(a.rotDeg,b.rotDeg).reduce((d,deg)=>d+2*r*Math.sin(Math.abs(deg)*rad/4),0);
}

export function install({GtaError}) {
  const receipts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('prop sync: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  function box(b,where) {
    fields(b,['min','max'],where);
    need(tuple(b.min,3,50)&&tuple(b.max,3,50)&&b.min.every((x,i)=>b.max[i]-x>=.001),'invalid model-local box for '+where);
    return {min:[...b.min],max:[...b.max]};
  }
  function plan(input) {
    fields(input,['tracks','obstacles','clearanceM','deadlineS','rotationBudget'],'spec');
    const {tracks,obstacles={},clearanceM=.03,deadlineS=40,rotationBudget=3500}=input;
    need(obj(tracks)&&number(Object.keys(tracks).length,2,5)&&Object.keys(tracks).every(label),'choose 2–5 named moving props');
    need(obj(obstacles)&&Object.keys(obstacles).length<=8&&Object.keys(obstacles).every(label),'choose at most eight named static boxes');
    need(number(clearanceM,0,3)&&number(deadlineS,.1,40)&&Number.isSafeInteger(rotationBudget)&&number(rotationBudget,1,16000),
      'invalid deadline, clearance or rotation budget');
    const ids=Object.keys(tracks);
    need(Object.keys(obstacles).every(id=>!ids.includes(id)),'static obstacle names must differ from moving props');
    let combinations=1;
    const scores=Object.fromEntries(ids.map(id=>{
      const t=tracks[id];
      fields(t,['box','starts','keys'],'track '+id);
      const {starts=[0],keys}=t;
      const b=box(t.box,'track box');
      need(Array.isArray(starts)&&starts.length>=1&&starts.length<=6&&[...starts].every(d=>number(d,0,20))&&
        new Set(starts).size===starts.length,'need 1–6 distinct start offsets within 0–20 s');
      combinations*=starts.length;
      need(combinations<=4096,'too many joint start choices; narrow one or more tracks');
      need(Array.isArray(keys)&&keys.length>=2&&keys.length<=10,'need 2–10 pose keys');
      let last=null,moved=false;
      const path=[...keys].map(k=>{
        fields(k,['at','pos','rotDeg'],'pose key');
        const {at,pos,rotDeg=[0,0,0]}=k;
        need(number(at,0,20)&&(last?at-last.at>=.025-eps:at===0)&&tuple(pos,3,100000)&&tuple(rotDeg,3,360),
          'keys start at zero and increase at least 0.025 s, with world XYZ and order-2 rotations');
        const lifted=last?rotDeg.map((r,j)=>last.rotDeg[j]+signed(r-last.rotDeg[j])):[...rotDeg];
        if(last&&(norm(sub(pos,last.pos))>eps||norm(sub(lifted,last.rotDeg))>eps)) moved=true;
        return (last={at,pos:[...pos],rotDeg:lifted});
      });
      need(moved,'track '+id+' must move or rotate');
      return [id,{id,box:b,keys:path,duration:path.at(-1).at,starts:[...starts].sort((a,b)=>a-b)}];
    }));
    const fixed=Object.entries(obstacles).map(([id,o])=>{
      fields(o,['box','pos','rotDeg'],'obstacle');
      const {pos,rotDeg=[0,0,0]}=o;
      need(tuple(pos,3,100000)&&tuple(rotDeg,3,360),'obstacles need world pose');
      return {id,box:box(o.box,'obstacle box'),keys:[{at:0,pos:[...pos],rotDeg:[...rotDeg]}],duration:0};
    });
    const search={pairChecks:0,translationIntervals:0,rotationEnclosures:0,rotationSplits:0,rotationBudget,unresolvedPairs:0,
      schedules:0,optimisticSchedules:0,deadlineExcluded:0,firstWitnesses:[]};
    const out=(state,extra)=>({...scope(),state,search,limits:limits(),...extra});

    function collision(a,b,step,x,y,kind,interval) {
      return {state:'blocked',kind,roles:[a.id,b.id],pair:step,atS:round(x),untilS:round(y),
        ...(interval?{clearanceBandS:interval.map(round)}:{})};
    }

    function compare(a,beginA,b,beginB,step) {
      search.pairChecks++;
      const end=Math.max(beginA+a.duration,beginB+b.duration);
      const times=[...new Set([0,end,...a.keys.map(k=>k.at+beginA),...b.keys.map(k=>k.at+beginB)])].sort((x,y)=>x-y);
      const owners=(t)=>[pose(a,t,beginA),pose(b,t,beginB)];
      const real=(q,b)=>solid(b,q.pos,q.rotDeg);
      const actual=(p,q)=>gap(real(p,a.box),real(q,b.box))<=clearanceM+eps;
      function check(lo,hi,depth) {
        const [p0,q0]=owners(lo), [p1,q1]=owners(hi);
        const relativeV=sub(sub(p1.pos,p0.pos),sub(q1.pos,q0.pos));
        const pad=rotationPad(p0,p1,a.box)+rotationPad(q0,q1,b.box);
        if(pad===0) {
          search.translationIntervals++;
          const hit=swept(real(p0,a.box),real(q0,b.box),relativeV,clearanceM);
          if(!hit) return {state:'clear'};
          return collision(a,b,step,lo,hi,'translation-band',hit.map(u=>lo+u*(hi-lo)));
        }
        // Direct endpoint counterexamples remain valuable even when no
        // subdivision budget remains.
        if(actual(p0,q0)) return collision(a,b,step,lo,lo,'rotating-pose');
        if(actual(p1,q1)) return collision(a,b,step,hi,hi,'rotating-pose');
        search.rotationEnclosures++;
        const t=(lo+hi)/2, [p,q]=owners(t);
        if(actual(p,q)) return collision(a,b,step,t,t,'rotating-pose');
        const envelope=swept(solid(a.box,p0.pos,p.rotDeg),solid(b.box,q0.pos,q.rotDeg),relativeV,clearanceM+pad);
        if(!envelope) return {state:'clear'};
        if(depth>=10) return {state:'unresolved',kind:'rotation-resolution',pair:step,roles:[a.id,b.id],atS:round(lo),untilS:round(hi)};
        if(search.rotationSplits>=rotationBudget)
          return {state:'unresolved',kind:'rotation-budget',pair:step,roles:[a.id,b.id],atS:round(lo),untilS:round(hi)};
        search.rotationSplits++;
        const l=check(lo,t,depth+1);
        if(l.state==='blocked') return l;
        const r=check(t,hi,depth+1);
        if(r.state==='blocked') return r;
        return l.state==='unresolved'?l:r;
      }
      let unknown=null;
      for(let i=1;i<times.length;i++){
        const result=check(times[i-1],times[i],0);
        if(result.state==='blocked') return result;
        if(result.state==='unresolved') unknown??=result;
      }
      return unknown??{state:'clear'};
    }
    function note(result,starts) {
      if(result.state==='unresolved') search.unresolvedPairs++;
      if(result.state!=='clear'&&search.firstWitnesses.length<8)
        search.firstWitnesses.push({...result,...(starts?{relativeStarts:starts}:{})});
      return result.state;
    }

    const environment={};
    for(const a of Object.values(scores)){
      const aResult=[];
      for(const b of fixed){
        const result=note(compare(a,0,b,0,'static-obstacle'),null);
        aResult.push(result);
        if(result==='blocked') break;
      }
      environment[a.id]=aResult.includes('blocked')?'blocked':aResult.includes('unresolved')?'unresolved':'clear';
    }

    const tables=new Map(), optionCounts={};
    for(const id of ids){
      const t=scores[id], old=t.starts.length;
      t.starts=t.starts.filter(s=>s+t.duration<=deadlineS+eps);
      search.deadlineExcluded+=old-t.starts.length;
      optionCounts[id]=t.starts.length;
    }
    if(Object.values(environment).includes('blocked')||Object.values(optionCounts).some(n=>n===0))
      return out('blocked',{optionCounts,blocked:{reason:Object.values(environment).includes('blocked')?'fixed-obstacle':'deadline'}});

    const starts={},order=[...ids].sort((a,b)=>scores[a].starts.length-scores[b].starts.length);
    let best=null,possible=null;
    const improve=(a,b)=>!b||a.duration<b.duration-eps||Math.abs(a.duration-b.duration)<=eps&&a.delay<b.delay-eps;
    function reach(i,duration,delay,unclear){
      if(i===order.length){
        const assignment={starts:{...starts},duration,delay};
        if(unclear){
          search.optimisticSchedules++;
          if(improve(assignment,possible)) possible=assignment;
        }else{
          search.schedules++;
          if(improve(assignment,best)) best=assignment;
        }
        return;
      }
      const id=order[i], a=scores[id];
      for(const at of a.starts){
        let may=unclear||environment[id]==='unresolved', impossible=false;
        for(const [prior,then] of Object.entries(starts)){
          // Before/after holds occupy both tracks. Leading and trailing both-
          // stationary time cannot change the comparison, so cache by relative phase.
          const phase=at-then,key=JSON.stringify([id,prior,phase]);
          if(!tables.has(key)){
            const x=Math.max(0,phase), y=Math.max(0,-phase);
            tables.set(key,note(compare(a,x,scores[prior],y,'moving-pair'),{[id]:x,[prior]:y}));
          }
          const c=tables.get(key);
          if(c==='blocked'){impossible=true;break;}
          may ||= c==='unresolved';
        }
        if(impossible) continue;
        starts[id]=at;
        reach(i+1,Math.max(duration,at+a.duration),delay+at,may);
        delete starts[id];
      }
    }
    reach(0,0,0,false);
    if(!best) return out(possible?'unresolved':'blocked',{optionCounts,
      blocked:{reason:possible?'rotation-proof':'no-compatible-starts',...(possible?{possibleDurationS:round(possible.duration)}:{})},
    });
    const result=out('planned',{optionCounts,starts:{...best.starts},durationS:round(best.duration),
      fastestProved:!possible||!improve(possible,best)});
    receipts.set(result,{scores,starts:best.starts,duration:best.duration});
    return result;
  }

  function at(original,atS){
    const p=receipts.get(original);
    need(p,'use the original planned prop sync in this script');
    const end=round(p.duration);
    need(number(atS,0,end),'scrub time is outside the plan');
    const t=atS===end?p.duration:atS, phases={},boxes={};
    for(const id of Object.keys(p.scores)){
      const m=p.scores[id], from=p.starts[id], frame=pose(m,t,from);
      phases[id]=t<from?'waiting':t>=from+m.duration?'parked':'moving';
      boxes[id]={min:[...m.box.min],max:[...m.box.max],pos:frame.pos.map(round),rotDeg:frame.rotDeg.map(signed).map(round)};
    }
    return {...scope(),state:'predicted',atS,boxes,phases};
  }
  return {globals:{propSync:{plan,at}}};
}
