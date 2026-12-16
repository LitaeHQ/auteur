// Author an actor's planar route around independently moving scenic
// placeholders. No live actor state, motion, doors or route authority.
import {isProxy} from 'node:util/types';

const tags=['moving scenery','timed crossing','scenic opening','rehearsal marks','moving obstruction','virtual performer route'];
const example='const p=scenicCross.plan({durationMs:4000,stepMs:100,marks:{west:[-2,0],east:[2,0]},links:[["west","east"]],\n'+
  ' actor:{from:"west",radiusM:.22,speedsMps:[2],beats:[{mark:"east",arriveMs:[0,3600],holdMs:200}]},\n'+
  ' blockers:{screen:{half:[.25,.5],keys:[[0,[0,0]],[900,[0,0]],[1400,[0,2]],[4000,[0,2]]]}}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeArrival:null,worldClearance:null};
export const api=[{
  name:'scenicCross.plan',tags,
  sig:'scenicCross.plan({durationMs,stepMs?,marks,links,actor,blockers,origin?,gapM?,budget?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",schedule?,scheduleCount?,nextOffset?,route?,search,witness?,source,executed:false,worldClearance:null}',
  required:['state','search','source','worldClearance','runtimeArrival'],
  summary:'Offline. Route an authored disc performer through moving set scenery. Choose finite graph routes, waits and per-leg paces to hit timed held marks. Exact relative swept disc distance to translating fixed-yaw rectangular blockers, including waits and final hold. Not walkability, a simulator or runtime navigation. See docs/scenic-cross.md.',
  example:example+'\nreturn p',
},{
  name:'scenicCross.at',tags,
  sig:'scenicCross.at(originalPlan,atMs)',
  returns:'{state:"modeled",atMs,pos,phase,blockers,source,executed:false,worldClearance:null}',
  required:['state','atMs','pos','blockers','worldClearance'],
  summary:'Offline. Scrub the authored actor pivot and moving scenery centers at a time within their original selected model.',
  example:example+'\nreturn p.state==="planned"?scenicCross.at(p,1125):p',
},{
  name:'scenicCross.track',tags,
  sig:'scenicCross.track(originalPlan)',
  returns:'{state:"modeled",keys:[[atS,worldPos],...],limbCompatible,source,executed:false,worldClearance:null}',
  required:['state','keys','limbCompatible','worldClearance'],
  summary:'Offline. Export an exact piecewise-linear body track with seconds and world XYZ; says whether it fits the 12-key limb.plan budget without dropping bends.',
  example:example+'\nreturn p.state==="planned"?scenicCross.track(p):p',
},{
  name:'scenicCross.steps',tags,
  sig:'scenicCross.steps(originalPlan,offset?,limit?)',
  returns:'{state:"modeled",schedule,scheduleCount,nextOffset,source,executed:false,worldClearance:null}',
  required:['state','schedule','scheduleCount','worldClearance'],
  summary:'Offline. Page the original authored sequence of waiting, walking and held marks without truncating it. These are geometric movements, not dispatchable tasks.',
  example:example+'\nreturn p.state==="planned"?scenicCross.steps(p,0,8):p',
}];
export const checks=[{name:'scenicCross: wait for a moving screen before crossing a fictional gallery',
  code:example+'\nreturn p.state==="planned"&&p.waitMs>0&&scenicCross.at(p,4000).pos[0]===2;'}];

const EPS=1e-9,RAD=Math.PI/180;
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const lerp=(a,b,u)=>[a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])];
const local=(p,center,cs,sn)=>{
  const x=p[0]-center[0],y=p[1]-center[1];return [cs*x+sn*y,-sn*x+cs*y];
};
function sample(keys,t) {
  const b=keys.findIndex(x=>x[0]>=t);
  if(keys[b][0]===t)return keys[b][1];
  const [tb,pb]=keys[b],[ta,pa]=keys[b-1];
  return lerp(pa,pb,(t-ta)/(tb-ta));
}
function minimum(a,b,half) {
  // Relative translation is a straight line. The point-to-AABB
  // distance squared is a quadratic between signed face crossings.
  const d=[b[0]-a[0],b[1]-a[1]],ts=[0,1];
  for(let j=0;j<2;j++) if(d[j])for(const x of [-half[j],half[j]]) {
    const u=(x-a[j])/d[j];
    if(u>0&&u<1)ts.push(u);
  }
  ts.sort((x,y)=>x-y);
  let min=Infinity,at=0;
  for(let j=1;j<ts.length;j++){
    const lo=ts[j-1],hi=ts[j],m=lerp(a,b,(lo+hi)/2);
    let dot=0,vel=0;
    for(let i=0;i<2;i++)if(Math.abs(m[i])>half[i]) {
      const q=a[i]-Math.sign(m[i])*half[i];
      dot+=q*d[i];vel+=d[i]*d[i];
    }
    const u=vel?Math.max(lo,Math.min(hi,-dot/vel)):lo,x=lerp(a,b,u);
    const dist=Math.hypot(Math.max(0,Math.abs(x[0])-half[0]),Math.max(0,Math.abs(x[1])-half[1]));
    if(dist<min){min=dist;at=u;}
  }
  return {distM:min,u:at};
}

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('scenicCross: '+why);};
  function fields(x,keys,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),
      what+' has unexpected fields or is not an object');
  }
  function names(x,min,max,what) {
    need(x!==null&&typeof x==='object'&&!Array.isArray(x),what+' must be a named map');
    const ns=Object.keys(x);
    need(list(ns,min,max)&&ns.every(id)&&new Set(ns.map(k=>k.toLowerCase())).size===ns.length,what+' needs distinct short names');
    return ns;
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
    fields(input,['durationMs','stepMs','marks','links','actor','blockers','origin','gapM','budget'],'plan');
    const {durationMs,stepMs=100,marks,links,actor,blockers,origin=[0,0,0],gapM=.08,budget=18000}=input;
    need(whole(stepMs,50,1000)&&whole(durationMs,stepMs*2,30000)&&durationMs%stepMs===0&&durationMs/stepMs<=120&&
      vec(origin,3,-250,250)&&n(gapM,0,3)&&whole(budget,1,36000),'invalid grid, world origin, gap or sweep budget');
    const namesM=names(marks,2,18,'marks');
    for(const k of namesM)need(vec(marks[k],2,-250,250),'marks need local level XY');
    need(list(links,1,48),'use 1..48 directed links');
    fields(actor,['from','radiusM','speedsMps','beats'],'actor');
    const {from,radiusM,speedsMps,beats}=actor;
    need(namesM.includes(from)&&n(radiusM,.02,3)&&list(speedsMps,1,4)&&speedsMps.every(v=>n(v,.1,8))&&
      new Set(speedsMps).size===speedsMps.length&&list(beats,1,5),'actor needs start, radius, 1..4 distinct paces and 1..5 timed checks');
    const outgoing=Object.fromEntries(namesM.map(k=>[k,[]])),seen=new Set();
    for(const k of links) {
      need(list(k,2,2)&&k.every(m=>namesM.includes(m))&&k[0]!==k[1],'link needs two distinct marks');
      const [a,b]=k,key=a+'/'+b,legM=distance(marks[a],marks[b]);
      need(!seen.has(key)&&legM>=.01,'link must be unique and span at least .01 m');
      seen.add(key);
      const paces=new Map();
      for(const [rank,s] of speedsMps.entries()) {
        const length=Math.ceil(1000*legM/(stepMs*s));
        if(!paces.has(length))paces.set(length,rank);
      }
      for(const [length,rank] of paces)outgoing[a].push({to:b,length,rank,legM});
    }
    const tick=t=>whole(t,0,durationMs)&&t%stepMs===0;
    const checks=beats.map(b=>{
      fields(b,['mark','arriveMs','holdMs'],'beat');
      const {mark,arriveMs,holdMs=stepMs}=b;
      need(namesM.includes(mark)&&list(arriveMs,2,2)&&arriveMs.every(tick)&&arriveMs[0]<=arriveMs[1]&&tick(holdMs)&&holdMs>=stepMs,
        'beat needs known mark, ordered grid-aligned window and positive grid-aligned hold');
      return {mark,lo:arriveMs[0]/stepMs,hi:arriveMs[1]/stepMs,hold:holdMs/stepMs};
    });
    const blocks=names(blockers,1,8,'moving blockers').map(k=>{
      const b=blockers[k];
      fields(b,['half','yawDeg','keys'],'blocker');
      const {half,yawDeg=0,keys}=b;
      need(vec(half,2,.02,30)&&n(yawDeg,-360,360)&&list(keys,2,14),'blocker needs positive rectangular halves, fixed yaw and 2..14 keys');
      let last=-20;
      for(const p of keys) {
        need(list(p,2,2)&&whole(p[0],last+20,durationMs)&&vec(p[1],2,-250,250),'blocker center keys need increasing ms and XY');
        last=p[0];
      }
      need(keys[0][0]===0&&last===durationMs,'blocker keys must cover both take endpoints');
      return {id:k,half,yawDeg,keys,cs:Math.cos(yawDeg*RAD),sn:Math.sin(yawDeg*RAD)};
    });
    return {durationMs,stepMs,marks,from,radiusM,outgoing,checks,blocks,origin,gapM,budget};
  }

  function plan(input) {
    const m=parse(snapshot(input)),{marks,from,radiusM,outgoing,checks,blocks,gapM,stepMs,durationMs,budget}=m;
    const horizon=durationMs/stepMs,R=radiusM+gapM,search={sweeps:0,expanded:0,budget};
    const safeCache=new Map(),layers=Array.from({length:horizon+1},()=>new Map()),overflow=Symbol('sweep budget');
    const rankBetter=(a,b)=>!b||a.rank<b.rank||a.rank===b.rank&&a.walkM<b.walkM-EPS;
    let witness,furthest=0;
    function check(event) {
      const {from:a,to:b,start,end}=event,hash=[a,b,start,end].join('/');
      const known=safeCache.get(hash);
      if(known!==undefined)return known;
      if(search.sweeps>=budget)throw overflow;
      search.sweeps++;
      const fromMs=start*stepMs,toMs=end*stepMs;
      const actor=t=>fromMs===toMs?marks[a]:lerp(marks[a],marks[b],(t-fromMs)/(toMs-fromMs));
      let min=Infinity,hit=null;
      for(const o of blocks) {
        const cuts=[fromMs,...o.keys.map(k=>k[0]).filter(t=>t>fromMs&&t<toMs),toMs];
        for(let i=1;i<cuts.length;i++) {
          const t0=cuts[i-1],t1=cuts[i];
          const p=local(actor(t0),sample(o.keys,t0),o.cs,o.sn),q=local(actor(t1),sample(o.keys,t1),o.cs,o.sn);
          const d=minimum(p,q,o.half);
          min=Math.min(min,d.distM);
          if(d.distM<R-EPS&&(!hit||d.distM<hit.clearanceM+radiusM))hit={blocker:o.id,atMs:t0+d.u*(t1-t0),
            clearanceM:d.distM-radiusM,requiredM:gapM,spanMs:[fromMs,toMs]};
        }
      }
      const result={ok:hit===null,marginM:min-radiusM,hit};
      safeCache.set(hash,result);
      return result;
    }
    const event=(kind,from,to,start,end,beat)=>({kind,from,to,start,end,beat});
    function tryMove(e) {
      const r=check(e);
      if(!r.ok) {
        witness={kind:e.kind,from:e.from,to:e.to,...r.hit};
        return null;
      }
      return {...e,minGapM:r.marginM};
    }
    if(!tryMove(event('start',from,from,0,0,0)))return {...flags,state:'blocked',reason:'fixed-start-conflict',witness,search};
    layers[0].set(from+'/0',{mark:from,k:0,rank:0,walkM:0});

    let best;
    try {
      for(let t=0;t<=horizon&&!best;t++) {
        for(const z of layers[t].values())if(z.k===checks.length) {
          search.expanded++;furthest=checks.length;
          const last=tryMove(event('curtain',z.mark,z.mark,t,horizon,z.k));
          if(last&&rankBetter(z,best))best={...z,last,finishMs:t*stepMs};
        }
        if(best)break;
        for(const z of layers[t].values()) {
          const {mark,k}=z,beat=checks[k];
          if(!beat)continue;
          search.expanded++;
          furthest=Math.max(furthest,k);
          function add(kind,to,length,next,rank,d) {
            const end=t+length;
            if(end>horizon||(next<checks.length&&end>checks[next].hi))return;
            const candidate={k:next,mark:to,rank:z.rank+rank,walkM:z.walkM+d,prev:z};
            const key=to+'/'+next,old=layers[end].get(key);
            if(!rankBetter(candidate,old))return;
            const movement=tryMove(event(kind,mark,to,t,end,k));
            if(movement)layers[end].set(key,{...candidate,movement});
          }
          if(mark===beat.mark&&t>=beat.lo&&t<=beat.hi)add('beat',mark,beat.hold,k+1,0,0);
          for(const e of outgoing[mark])add('walk',e.to,e.length,k,e.rank,e.legM);
          add('wait',mark,1,k,0,0);
        }
      }
    } catch(e) {
      if(e!==overflow)throw e;
      return {...flags,state:'inconclusive',reason:'sweep-budget',search};
    }
    if(!best)return {...flags,state:'blocked',reason:'no-compatible-schedule',beatsCompleted:furthest,...(witness?{witness}:{}),search};
    const schedule=[best.last];
    for(let z=best;z.prev;z=z.prev)schedule.push(z.movement);
    schedule.reverse();
    const compact=[];
    for(const e of schedule) {
      const last=compact.at(-1),{kind,from,to,start,end,minGapM}=e;
      if(kind==='wait'&&last?.kind==='wait'&&last.to===from) {
        last.toMs=end*stepMs;last.minGapM=Math.min(last.minGapM,minGapM);
      } else compact.push({kind,from,to,fromMs:start*stepMs,toMs:end*stepMs,minGapM});
    }
    const out={...flags,state:'planned',durationMs,finishMs:best.finishMs,walkM:best.walkM,
      waitMs:schedule.filter(e=>e.kind==='wait').length*stepMs,minimumGapM:Math.min(...schedule.map(e=>e.minGapM)),
      route:[from,...schedule.filter(e=>e.kind==='walk').map(e=>e.to)],
      schedule:compact.slice(0,16).map(x=>({...x})),scheduleCount:compact.length,nextOffset:compact.length>16?16:null,
      search};
    originals.set(out,{m,schedule,compact});
    return out;
  }

  function original(p){
    const q=originals.get(p);
    need(q,'use the original successful scenicCross.plan in this run');
    return q;
  }
  const world=(m,[x,y])=>[m.origin[0]+x,m.origin[1]+y,m.origin[2]];
  function at(p,t) {
    const {m,schedule}=original(p);
    need(n(t,0,m.durationMs),'atMs must lie in the authored take');
    const tick=t/m.stepMs,e=schedule.find(x=>tick<x.end)??schedule.at(-1),u=e.end===e.start?1:(tick-e.start)/(e.end-e.start);
    return {...flags,state:'modeled',atMs:t,pos:world(m,lerp(m.marks[e.from],m.marks[e.to],u)),phase:e.kind,
      blockers:m.blocks.map(b=>({id:b.id,center:world(m,sample(b.keys,t)),yawDeg:b.yawDeg}))};
  }
  function track(p) {
    const {m,schedule}=original(p),keys=[[0,world(m,m.marks[m.from])]];
    for(const e of schedule)if(e.end*m.stepMs/1000>keys.at(-1)[0]) {
      const k=e.end*m.stepMs/1000,xyz=world(m,m.marks[e.to]);
      if(keys.length>=2&&distance(keys.at(-2)[1],xyz)===0&&distance(keys.at(-1)[1],xyz)===0)keys.pop();
      keys.push([k,xyz]);
    }
    return {...flags,state:'modeled',keys,limbCompatible:keys.length<=12};
  }
  function steps(p,offset=0,limit=16) {
    const {compact}=original(p);
    need(whole(offset,0,compact.length)&&whole(limit,1,24),'invalid schedule page');
    return {...flags,state:'modeled',schedule:compact.slice(offset,offset+limit).map(x=>({...x})),
      scheduleCount:compact.length,nextOffset:offset+limit<compact.length?offset+limit:null};
  }
  return {globals:{scenicCross:{plan,at,track,steps}}};
}
