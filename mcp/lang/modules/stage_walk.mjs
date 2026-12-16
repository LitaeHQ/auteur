// Joint blocking over one authored, level fictional set. A clear draft is
// clear in this graph/disc model only; there are no engine operations.
import {isProxy} from 'node:util/types';

const tags=['ensemble blocking','crossing actors','wait on marks','staged walk','choreography','actor route','entrance','passing'];
const example='const p=stageWalk.plan({durationMs:4000,stepMs:250,gapM:.1,\n'+
  ' marks:{west:[-2,0],cross:[0,0],east:[2,0],south:[0,-2],north:[0,2]},\n'+
  ' links:[["west","cross"],["cross","east"],["south","cross"],["cross","north"]],\n'+
  ' cast:{usher:{from:"west",radiusM:.25,speedMps:2,beats:[{mark:"east",arriveMs:[0,3500]}]},\n'+
  '       guest:{from:"south",radiusM:.25,speedMps:2,beats:[{mark:"north",arriveMs:[0,3500]}]}}});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeArrival:null};
export const api=[{
  name:'stageWalk.plan',sig:'stageWalk.plan({marks,links,cast,durationMs,stepMs?,anchor?,obstacles?,gapM?,budget?})',tags,
  returns:'{state:"planned"|"blocked"|"inconclusive",source,cast?,search,reason?,conflict?,executed:false,runtimeArrival:null,visualConfirmed:null}',
  required:['state','source','search','runtimeArrival','visualConfirmed'],
  example:example+'\nreturn p',
  summary:'Offline. Block 2–4 performers on a supplied level set of linked marks with ordered timed beats, actor speeds and dwell. Jointly pick paths and waits, test swept disc separation at all times and retain final poses until curtain. Integer milliseconds, stage-local metres. Graph only, no map, engine or live movement. See docs/stage-walk.md.',
},{
  name:'stageWalk.at',sig:'stageWalk.at(originalPlan,atMs)',tags,
  returns:'{state:"modeled",source,poses:{role:{pos,kind,from,to}},executed:false,runtimeArrival:null,visualConfirmed:null}',
  required:['state','source','poses','runtimeArrival'],
  example:example+'\nreturn p.state==="planned"?stageWalk.at(p,1250):p',
  summary:'Offline. Scrub all world pivots in an original same-run level-stage blocking plan at one millisecond timestamp. Separate from game queries.',
},{
  name:'stageWalk.track',sig:'stageWalk.track(originalPlan,role)',tags,
  returns:'{state:"modeled",source,id,keys:[[atS,worldPos],...],limbCompatible,executed:false,runtimeArrival:null,visualConfirmed:null}',
  required:['state','id','keys','limbCompatible','runtimeArrival'],
  example:example+'\nreturn p.state==="planned"?stageWalk.track(p,"usher"):p',
  summary:'Offline. Export an authored world body track for one role with exact piecewise-linear timing (only identical stationary keys are condensed); use id and keys in limb.plan if limbCompatible. Seconds here, not milliseconds. Not an actor command or evidence.',
}];
export const checks=[{name:'stageWalk: two fictional performers take turns crossing',
  code:example+'\nreturn p.state==="planned"&&p.search.conflicts>0&&stageWalk.track(p,"usher").keys.length>=2;'}];

const EPS=1e-9,raw=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b,int=(x,a,b)=>Number.isInteger(x)&&raw(x,a,b);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vector=(x,n,lo,hi)=>list(x,n,n)&&x.every(v=>raw(v,lo,hi));
const countNames=x=>new Set(x.map(s=>s.toLowerCase())).size;
const obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const lerp=(a,b,u)=>[a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])];
const local=(e,t)=>e.end===e.start?e.a:lerp(e.a,e.b,(t-e.start)/(e.end-e.start));
function same(a,b) { return a.every((v,i)=>v===b[i]); }
// L-infinity expansion of an AABB is conservative for a swept disc.
// A tangent to the expanded rectangle also blocks by policy.
function hitsBox(a,b,box,r) {
  let lo=0,hi=1;
  for(let i=0;i<2;i++) {
    const min=box.min[i]-r,max=box.max[i]+r,d=b[i]-a[i];
    if(d===0) {
      if(a[i]<min||a[i]>max)return false;
      continue;
    }
    const l=(min-a[i])/d,h=(max-a[i])/d;
    lo=Math.max(lo,Math.min(l,h)); hi=Math.min(hi,Math.max(l,h));
    if(lo>hi)return false;
  }
  return true;
}
function conflict(paths,actors,gapM) {
  let earliest;
  for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++) {
    const a=paths[i].moves,b=paths[j].moves;
    const minM=actors[i].radiusM+actors[j].radiusM+gapM;
    let x=0,y=0;
    while(x<a.length&&y<b.length) {
      const p=a[x],q=b[y],lo=Math.max(p.start,q.start),hi=Math.min(p.end,q.end);
      if(earliest&&lo>earliest.lo)break;
      if(lo<=hi) {
        const a0=local(p,lo),b0=local(q,lo),a1=local(p,hi),b1=local(q,hi);
        const dx=a0[0]-b0[0],dy=a0[1]-b0[1],vx=(a1[0]-b1[0])-dx,vy=(a1[1]-b1[1])-dy;
        const sq=vx*vx+vy*vy,u=sq?Math.min(1,Math.max(0,-(dx*vx+dy*vy)/sq)):0;
        const d=Math.hypot(dx+u*vx,dy+u*vy);
        if(d+EPS<minM&&(!earliest||lo<earliest.lo)){
          earliest={lo,hi,t:lo+u*(hi-lo),d,minM,i,j,p,q};
          break;
        }
      }
      if(p.end<=q.end)x++;
      if(q.end<=p.end)y++;
    }
  }
  return earliest;
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('stageWalk: '+why);};
  const fields=(x,keys,what)=>need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),what+' has unexpected fields or is not an object');
  const names=(x,min,max,what)=>{
    need(obj(x),what+' must be a named map');
    const ns=Object.keys(x);
    need(list(ns,min,max)&&ns.every(id)&&countNames(ns)===ns.length,what+' needs '+min+'..'+max+' distinct short names');
    return ns;
  };
  function snapshot(input) {
    let count=0;
    function copy(x,depth) {
      need(depth<12&&++count<=2200,'input too large or deeply nested');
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
    return copy(input,0);
  }
  function parse(spec) {
    fields(spec,['marks','links','cast','durationMs','stepMs','anchor','obstacles','gapM','budget'],'spec');
    const {marks,links,cast,durationMs,stepMs=250,anchor={},obstacles=[],gapM=.08,budget=128}=spec;
    need(int(stepMs,100,1000)&&int(durationMs,stepMs,30000)&&durationMs%stepMs===0&&durationMs/stepMs<=120,
      'choose a 100..1000 ms step and up to 120 whole steps in 30000 ms');
    need(int(budget,1,256)&&raw(gapM,0,3),'budget must be 1..256 and gapM 0..3');
    const ticks=durationMs/stepMs;
    fields(anchor,['origin','yawDeg'],'anchor');
    const {origin=[0,0,0],yawDeg=0}=anchor;
    need(vector(origin,3,-10000,10000)&&raw(yawDeg,-360,360),'invalid anchor XYZ or yaw degrees');
    const rad=yawDeg*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
    const world=([x,y])=>[origin[0]+c*x-s*y,origin[1]+s*x+c*y,origin[2]];
    const markIDs=names(marks,2,18,'marks');
    for(const k of markIDs)need(vector(marks[k],2,-250,250),k+' mark needs two level stage coordinates within 250 m');
    need(list(links,1,48),'need 1..48 directed links');
    const source=Object.fromEntries(markIDs.map(k=>[k,[]]));
    for(const row of links) {
      need(list(row,2,2)&&row.every(k=>markIDs.includes(k))&&row[0]!==row[1]&&!source[row[0]].includes(row[1]),
        'each directed link needs two distinct marks and may appear once');
      need(dist(marks[row[0]],marks[row[1]])>=.01,'connected marks must be at least .01 m apart');
      source[row[0]].push(row[1]);
    }
    need(list(obstacles,0,10),'use at most ten static obstacle rectangles');
    for(const box of obstacles) {
      fields(box,['min','max'],'obstacle');
      need(vector(box.min,2,-250,250)&&vector(box.max,2,-250,250)&&box.min.every((x,j)=>x<box.max[j]),'obstacles need ordered 2D stage min/max');
    }
    const roles=names(cast,2,4,'cast').sort();
    const actors=roles.map(role=>{
      const a=cast[role];
      fields(a,['from','beats','speedMps','radiusM'],role);
      const {from,beats,speedMps,radiusM}=a;
      need(markIDs.includes(from)&&list(beats,1,4)&&raw(speedMps,.1,8)&&raw(radiusM,.02,3),
        role+' needs a start mark, 1..4 ordered beats, speedMps .1..8 and radiusM .02..3');
      const rows=beats.map(b=>{
        fields(b,['mark','arriveMs','holdMs'],'beat');
        const {mark,arriveMs,holdMs=stepMs}=b;
        need(markIDs.includes(mark)&&list(arriveMs,2,2)&&int(holdMs,stepMs,durationMs)&&holdMs%stepMs===0&&
          int(arriveMs[0],0,durationMs)&&int(arriveMs[1],arriveMs[0],durationMs)&&arriveMs.every(v=>v%stepMs===0),
          'each beat needs a known mark and ordered grid-aligned arrival and dwell');
        return {mark,lo:arriveMs[0]/stepMs,hi:arriveMs[1]/stepMs,hold:holdMs/stepMs};
      });
      const clear=(m,n)=>!obstacles.some(box=>hitsBox(marks[m],marks[n],box,radiusM+gapM));
      const safe=new Set(markIDs.filter(m=>clear(m,m)));
      const outgoing=Object.fromEntries(markIDs.map(k=>[k,source[k].filter(j=>clear(k,j)).map(j=>{
        const legM=dist(marks[k],marks[j]);
        const n=Math.max(1,Math.ceil(legM*1000/(speedMps*stepMs)));
        return {to:j,ticks:n,legM};
      })]));
      return {role,from,rows,safe,outgoing,radiusM,speedMps};
    });
    return {durationMs,stepMs,ticks,gapM,budget,marks,actors,world};
  }

  function plan(input) {
    const model=parse(snapshot(input)),{marks,actors,ticks,stepMs,durationMs,gapM,budget}=model;
    const search={expanded:0,conflicts:0,singleSearches:0,budget};
    // Start and curtain positions cannot change under any schedule. A
    // contradiction there needs no branch search or timing hypothesis.
    for(const [kind,t,markOf] of [['start',0,a=>a.from],['curtain',durationMs,a=>a.rows.at(-1).mark]]) {
      for(let i=0;i<actors.length;i++)for(let j=i+1;j<actors.length;j++) {
        const a=actors[i],b=actors[j],m=markOf(a),n=markOf(b),d=dist(marks[m],marks[n]);
        if(d+EPS<a.radiusM+b.radiusM+gapM) return {...flags,state:'blocked',
          reason:'fixed-'+kind+'-conflict',conflict:{cast:[a.role,b.role],atMs:t,marks:[m,n],
            gapM:d-a.radiusM-b.radiusM,requiredGapM:gapM},search};
      }
    }
    const caches=actors.map(()=>new Map());
    const setKey=s=>[...s].sort().join(';');
    function single(i,denied) {
      const cache=caches[i],key=setKey(denied);
      if(cache.has(key))return cache.get(key);
      search.singleSearches++;
      const actor=actors[i],{rows,from,safe,outgoing}=actor;
      const frontier=Array.from({length:ticks+1},()=>new Map());
      if(safe.has(from))frontier[0].set(from+'/0',{m:from,k:0});
      let answer=null,furthest=0;
      const move=(kind,start,end,m,n,k,d=0)=>({kind,start,end,from:m,to:n,k,a:marks[m],b:marks[n],d,
        key:[kind,start,end,m,n].join('/')});
      searchOne:for(let t=0;t<=ticks;t++)for(const p of frontier[t].values()) {
        const {m,k}=p;
        furthest=Math.max(furthest,k);
        function add(kind,n,dt,next,d) {
          const end=t+dt;
          if(end>ticks)return;
          if(next<rows.length&&end>rows[next].hi)return;
          const e=move(kind,t,end,m,n,k,d),dest=frontier[end],nk=n+'/'+next;
          // All future actions depend only on tick, mark and beat index.
          if(!denied.has(e.key)&&!dest.has(nk))dest.set(nk,{m:n,k:next,prev:p,event:e});
        }
        if(k===rows.length) {
          const final=move('curtain',t,ticks,m,m,k);
          if(denied.has(final.key))continue;
          const moves=[final];
          for(let q=p;q.prev;q=q.prev)moves.push(q.event);
          moves.reverse();
          answer={moves,finishedTick:t};
          break searchOne;
        }
        const b=rows[k];
        if(m===b.mark&&t>=b.lo&&t<=b.hi)add('beat',m,b.hold,k+1,0);
        for(const e of outgoing[m])add('walk',e.to,e.ticks,k,e.legM);
        add('wait',m,1,k,0);
      }
      const result={answer,furthest};
      cache.set(key,result);
      return result;
    }

    const base=actors.map(()=>new Set()),paths=[];
    for(const [i,a] of actors.entries()) {
      const r=single(i,base[i]);
      if(!r.answer)return {...flags,state:'blocked',reason:'individual-beat-infeasible',
        actor:a.role,mark:a.rows[r.furthest]?.mark??a.from,search};
      paths.push(r.answer);
    }
    const cost=pp=>pp.reduce((s,p)=>s+p.finishedTick,0);
    const open=[{denied:base,paths,score:cost(paths),order:0}];
    const seen=new Set([base.map(setKey).join('|')]);
    let order=1,last=null,solved;
    while(open.length&&search.expanded<budget) {
      open.sort((a,b)=>a.score-b.score||a.order-b.order);
      const node=open.shift();
      search.expanded++;
      const q=conflict(node.paths,actors,gapM);
      if(!q){solved=node;break;}
      search.conflicts++;
      last={cast:[actors[q.i].role,actors[q.j].role],
        intervalMs:[q.lo*stepMs,q.hi*stepMs],atMs:q.t*stepMs,gapM:q.d-actors[q.i].radiusM-actors[q.j].radiusM,
        requiredGapM:gapM,events:[q.p,q.q].map(e=>({kind:e.kind,from:e.from,to:e.to}))};
      // Any solution must exclude at least one of the two conflicting
      // timed motions. Each child replans only the affected performer.
      for(const [i,e] of [[q.i,q.p],[q.j,q.q]]) {
        const denied=node.denied.slice();
        denied[i]=new Set([...denied[i],e.key]);
        const key=denied.map(setKey).join('|');
        if(seen.has(key))continue;
        seen.add(key);
        const r=single(i,denied[i]);
        if(!r.answer)continue;
        const paths=node.paths.slice();
        paths[i]=r.answer;
        open.push({denied,paths,score:cost(paths),order:order++});
      }
    }
    if(!solved)return {...flags,state:open.length?'inconclusive':'blocked',
      reason:open.length?'search-budget-exhausted':'no-compatible-combination',conflict:last,search};
    const cast=Object.fromEntries(solved.paths.map((p,i)=>[actors[i].role,{
      finishMs:p.finishedTick*stepMs,
      route:[actors[i].from,...p.moves.filter(e=>e.kind==='walk').map(e=>e.to)],
      beats:p.moves.filter(e=>e.kind==='beat').map(e=>({mark:e.from,arriveMs:e.start*stepMs,heldUntilMs:e.end*stepMs})),
      waitMs:p.moves.filter(e=>e.kind==='wait').length*stepMs,
      walkM:p.moves.reduce((d,e)=>d+e.d,0),
    }]));
    const out={...flags,state:'planned',durationMs,cast,search};
    originals.set(out,{model,paths:solved.paths});
    return out;
  }

  function original(p){
    const x=originals.get(p);
    need(x,'use the original successful stageWalk.plan in this run');
    return x;
  }
  function at(p,t) {
    const {model:{durationMs,stepMs,actors,world},paths}=original(p);
    need(int(t,0,durationMs),'atMs must be an integer within the shot');
    const tick=t/stepMs;
    const poses=Object.fromEntries(paths.map(({moves},i)=>{
      const e=moves.find(m=>m.end>tick)??moves.at(-1);
      return [actors[i].role,{pos:world(local(e,tick)),kind:e.kind,from:e.from,to:e.to}];
    }));
    return {...flags,state:'modeled',atMs:t,poses};
  }
  function track(p,id) {
    const {model:{stepMs,actors,world},paths}=original(p);
    const i=actors.findIndex(a=>a.role===id);
    need(i>=0,'track requires a planned role');
    const moves=paths[i].moves,points=[[0,moves[0].a]];
    for(const e of moves)if(e.end>points.at(-1)[0]) {
      // Remove only redundant interior keys of an exact stationary run.
      if(points.length>=2&&same(points.at(-2)[1],e.b)&&same(points.at(-1)[1],e.b))
        points.pop();
      points.push([e.end,e.b]);
    }
    return {...flags,state:'modeled',id,
      keys:points.map(([tick,xy])=>[tick*stepMs/1000,world(xy)]),limbCompatible:points.length<=12};
  }
  return {globals:{stageWalk:{plan,at,track}}};
}
