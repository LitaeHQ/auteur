// Plan a bulky upright prop through an authored 3D set, without dispatching it.
const example=`const spec={
  anchor:{origin:[0,0,0]}, prop:{min:[-1,-.28,0],max:[1,.28,1]},
  marks:{start:{at:[0,-3,0]},door:{at:[0,0,0],turn:false},finish:{at:[0,3,0]}},
  links:[["start","door"],["door","finish"]],
  yaws:[0,90,180,270],
  start:{mark:"start",yawDeg:0},end:{mark:"finish",yawDeg:0},
  obstacles:{
    left:{space:"stage",pos:[-1.6,0,0],box:{min:[-1,-.2,0],max:[1,.2,3]}},
    right:{space:"stage",pos:[1.6,0,0],box:{min:[-1,-.2,0],max:[1,.2,3]}},
  },
};`;
const tags=['prop maneuver','narrow doorway','bulky scenery','turn through doorway','overhead clearance','spatial','cast blocking','3D set'];
export const api=[{
  name:'maneuver.plan',tags,
  sig:'maneuver.plan({anchor,prop,marks,links,yaws,start,end,obstacles={},clearanceM=0.03,speedMps=1,turnDegSec=60,turnBudget=2400})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"provided",executed:false,durationS?,search,blocked?,worldClearance:null,visualConfirmed:null}',
  required:['state','executed','search','worldClearance','visualConfirmed'],
  summary:'Offline. Search an authored 3D graph for a rigid upright prop path with separate straight translations and in-place turns. Exact parameter-interval checks for translating supplied boxes; adaptive conservative arc enclosures for turns. Yaw alternatives may fit a narrow door. No map, support, actor, dispatch or visual inference. See docs/prop-maneuver.md.',
  example:example+'\nreturn maneuver.plan(spec)',
},{
  name:'maneuver.legs',tags,
  sig:'maneuver.legs(plan,{start=0,limit=8}={})',
  returns:'{state:"planned",source:"provided",executed:false,total,start,legs}',
  required:['state','executed','total','legs'],
  summary:'Offline. Page the verified translation/turn segments from the original maneuver plan in this script. Times and orientations are the explicit authored motion model, not footage or a native task.',
  example:example+'\nreturn maneuver.legs(maneuver.plan(spec))',
},{
  name:'maneuver.at',tags,
  sig:'maneuver.at(plan,atS)',
  returns:'{state:"predicted",source:"provided",executed:false,atS,leg,prop,worldClearance:null,visualConfirmed:null}',
  required:['state','executed','prop','visualConfirmed'],
  summary:'Offline. Scrub the original maneuver model at a time. Returns the prop pose, local extents and order-2 rotDeg for other tools, e.g. playblast. No game or capture commands.',
  example:example+'\nconst p=maneuver.plan(spec); return maneuver.at(p,p.durationS/2)',
}];
export const checks=[{name:'a wide prop turns edge-on and traverses a narrow opening',
  code:example+'\nconst p=maneuver.plan(spec); return p.state==="planned" && maneuver.legs(p).legs.some(row=>row.kind==="turn") && !p.executed'}];

const rad=Math.PI/180, eps=1e-8;
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-cap,cap));
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const label=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s)&&!(s in Object.prototype)&&s!=='then';
const axes=y=>[[Math.cos(y*rad),Math.sin(y*rad),0],[-Math.sin(y*rad),Math.cos(y*rad),0],[0,0,1]];
const yaw=y=>(y%360+360)%360;
const dot=(a,b)=>a.reduce((z,v,i)=>z+v*b[i],0);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const delta=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(v,c)=>v.map(x=>x*c);
const rotate=(f,v)=>add(add(mul(f[0],v[0]),mul(f[1],v[1])),mul(f[2],v[2]));
const round=n=>Math.round(n*1e8)/1e8||0;
const outVec=v=>v.map(round);
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Clearance applies only to supplied upright boxes. Tested axis separation is a conservative lower bound on 3D distance.',
  'Translations are straight at fixed yaw, turns are in place, and the graph is caller-supplied. No terrain, support, animation, optics, or actual game movement was checked.',
];
function solid(box,pos,y) {
  const basis=axes(y), local=box.min.map((v,i)=>(v+box.max[i])/2);
  return {basis,c:add(pos,rotate(basis,local)),half:box.min.map((v,i)=>(box.max[i]-v)/2)};
}
const projections=(a,b)=>[...a.basis,...b.basis.slice(0,2)];
const radius=(p,u)=>p.basis.reduce((s,v,i)=>s+Math.abs(dot(v,u))*p.half[i],0);
const axisGap=(a,b,u)=>Math.abs(dot(delta(a.c,b.c),u))-radius(a,u)-radius(b,u);
const gap=(a,b)=>Math.max(...projections(a,b).map(u=>axisGap(a,b,u)));
function hitInterval(a,b,v,m) {
  let lo=0,hi=1;
  for(const u of projections(a,b)) {
    const initial=dot(delta(a.c,b.c),u), velocity=dot(v,u);
    const bound=radius(a,u)+radius(b,u)+m+eps;
    if(velocity===0) {
      if(Math.abs(initial)>bound) return null;
      continue;
    }
    const p=(-bound-initial)/velocity,q=(bound-initial)/velocity;
    lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q));
    if(lo>hi) return null;
  }
  return [lo,hi];
}

export function install({GtaError}) {
  const cache=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('maneuver: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  function box(b,where) {
    fields(b,['min','max'],where);
    need(vector(b.min,50)&&vector(b.max,50)&&b.min.every((v,i)=>b.max[i]-v>=.001),'invalid local bounds for '+where);
    return {min:[...b.min],max:[...b.max]};
  }
  function plan(input) {
    fields(input,['anchor','prop','marks','links','yaws','start','end','obstacles','clearanceM','speedMps','turnDegSec','turnBudget'],'spec');
    const {anchor,marks,links,yaws,start,end,obstacles={},clearanceM=.03,speedMps=1,turnDegSec=60,turnBudget=2400}=input;
    need(number(clearanceM,0,3)&&number(speedMps,.05,30)&&number(turnDegSec,1,720)
      &&Number.isSafeInteger(turnBudget)&&number(turnBudget,1,8000),'invalid clearance, rate or turn budget');
    const prop=box(input.prop,'prop'), rMax=Math.hypot(...prop.min.slice(0,2).map((v,i)=>Math.max(Math.abs(v),Math.abs(prop.max[i]))));
    fields(anchor,['origin','yawDeg'],'anchor');
    const {origin,yawDeg=0}=anchor;
    need(vector(origin,100000)&&number(yawDeg,-360,360),'invalid anchor');
    const base=axes(yawDeg);
    const world=p=>add(origin,rotate(base,p));
    need(obj(marks)&&Object.keys(marks).length>=1&&Object.keys(marks).length<=12&&Object.keys(marks).every(label),'need 1–12 named marks');
    const points=Object.entries(marks).map(([id,row])=>{
      fields(row,['at','turn'],'mark '+id);
      need(vector(row.at,250)&&(row.turn===undefined||typeof row.turn==='boolean'),'invalid mark '+id);
      return {id,pos:world(row.at),turn:row.turn!==false};
    });
    const pointIds=points.map(p=>p.id);
    need(Array.isArray(yaws)&&yaws.length>=1&&yaws.length<=8&&[...yaws].every(y=>number(y,-360,360)),'need 1–8 yaw choices');
    const headings=[...new Set(yaws.map(yaw))].sort((a,b)=>a-b), n=headings.length;
    need(n===yaws.length,'yaw choices must remain distinct modulo 360°');
    const states=points.flatMap(({id,pos},pi)=>headings.map((localYaw,hi)=>({pi,hi,mark:id,pos,localYaw,heading:yaw(yawDeg+localYaw)})));
    const ref=(s,where)=>{
      fields(s,['mark','yawDeg'],where);
      need(pointIds.includes(s.mark)&&number(s.yawDeg,-360,360)&&headings.includes(yaw(s.yawDeg)),where+' must name a supplied mark and yaw');
      return pointIds.indexOf(s.mark)*n+headings.indexOf(yaw(s.yawDeg));
    };
    const source=ref(start,'start'), goal=ref(end,'end');
    need(source!==goal,'start and end must name different states');
    need(Array.isArray(links)&&links.length<=24,'maximum 24 distinct mark links');
    const seen=new Set(), connections=[...links].map(link=>{
      need(Array.isArray(link)&&link.length===2&&[...link].every(id=>pointIds.includes(id))&&link[0]!==link[1],'each link needs two different known marks');
      const [a,b]=link.map(id=>pointIds.indexOf(id)).sort((a,b)=>a-b), key=a+':'+b;
      need(!seen.has(key),'duplicate mark link');seen.add(key);
      const v=delta(points[b].pos,points[a].pos), d=Math.hypot(...v);
      need(number(d,.01,250),'linked marks need a 0.01–250 m separation');
      return {a,b,v,d};
    });
    need(obj(obstacles)&&Object.keys(obstacles).length<=16&&Object.keys(obstacles).every(label),'maximum 16 named obstacles');
    const blockers=Object.entries(obstacles).map(([id,row])=>{
      fields(row,['space','pos','yawDeg','box'],'obstacle '+id);
      const {space='world',pos,yawDeg:y=0}=row;
      need((space==='world'||space==='stage')&&vector(pos,100000)&&number(y,-360,360),'invalid obstacle '+id);
      return {id,body:solid(box(row.box,'obstacle box'),space==='stage'?world(pos):pos,space==='stage'?yawDeg+y:y)};
    });
    const search={states:states.length,blockedStates:0,translation:{clear:0,blocked:0},turn:{clear:0,blocked:0,unresolved:0,checks:0,budget:turnBudget},witnesses:[]};
    const out=(state,extra)=>({...scope(),state,search,limits:limits(),...extra});
    const occupy=(body,m)=>{
      const match=blockers.find(b=>gap(body,b.body)<=m+eps);
      return match?.id??null;
    };
    const bodies=states.map(s=>solid(prop,s.pos,s.heading)), contacts=bodies.map(b=>occupy(b,clearanceM));
    search.blockedStates=contacts.filter(Boolean).length;
    const firstOccupied=contacts.findIndex(Boolean);
    if(firstOccupied>=0) search.firstOccupied={mark:states[firstOccupied].mark,
      yawDeg:states[firstOccupied].localYaw,obstacle:contacts[firstOccupied]};
    if(contacts[source]||contacts[goal]) return out('blocked',{blocked:{
      reason:contacts[source]?'start-clearance':'end-clearance',obstacle:contacts[source]??contacts[goal],
    }});
    const graph=states.map(()=>[]);
    const witness=w=>{if(search.witnesses.length<6) search.witnesses.push(w);};
    function pair(a,b,duration,kind,signedTurn,status) {
      graph[a].push({to:b,duration,kind,signedTurn,status});
      graph[b].push({to:a,duration,kind,signedTurn:-signedTurn,status});
    }
    for(const {a,b,v,d} of connections) for(let h=0;h<n;h++) {
      const i=a*n+h,j=b*n+h;
      if(contacts[i]||contacts[j]) {search.translation.blocked++;continue;}
      let first=null;
      for(const obs of blockers) {
        const interval=hitInterval(bodies[i],obs.body,v,clearanceM);
        if(interval&&(!first||interval[0]<first.interval[0])) first={obstacle:obs.id,interval};
      }
      if(first) {
        search.translation.blocked++;
        witness({kind:'translation',from:points[a].id,to:points[b].id,yawDeg:headings[h],obstacle:first.obstacle,
          along:first.interval.map(round)});
      } else {
        search.translation.clear++;
        pair(i,j,d/speedMps,'translate',0,'clear');
      }
    }
    function turnCheck(s,degrees) {
      if(!blockers.length) return {state:'clear'};
      function span(a,b,depth) {
        if(search.turn.checks>=turnBudget) return {state:'unresolved',reason:'turn-budget',spanDeg:[a,b]};
        search.turn.checks++;
        const center=(a+b)/2, body=solid(prop,s.pos,s.heading+center);
        const exact=occupy(body,clearanceM);
        if(exact) return {state:'blocked',obstacle:exact,relativeDeg:center};
        // Every point of the body moves at most this far from its
        // corresponding point at the midpoint yaw of this interval.
        const pad=2*rMax*Math.sin((b-a)*rad/4);
        const conservative=occupy(body,clearanceM+pad);
        if(!conservative) return {state:'clear'};
        if(depth===9) return {state:'unresolved',reason:'turn-resolution',obstacle:conservative,spanDeg:[a,b]};
        const l=span(a,center,depth+1);
        if(l.state==='blocked') return l;
        const q=span(center,b,depth+1);
        if(q.state==='blocked') return q;
        return l.state==='unresolved'?l:q;
      }
      return span(0,degrees,0);
    }
    if(n>1) for(const [p,point] of points.entries()) if(point.turn) for(let h=0;h<n;h++) {
      const i=p*n+h,j=p*n+(h+1)%n, turn=yaw(headings[(h+1)%n]-headings[h]);
      if(contacts[i]||contacts[j]) {search.turn.blocked++;continue;}
      const status=turnCheck(states[i],turn);
      search.turn[status.state]++;
      if(status.state!=='clear') witness({kind:'turn',mark:point.id,yawDeg:headings[h],degrees:turn,...status});
      if(status.state!=='blocked') pair(i,j,turn/turnDegSec,'turn',turn,status.state);
    }

    function shortest(optimistic) {
      const costs=states.map(()=>Infinity), parents=states.map(()=>null), visited=states.map(()=>false);
      costs[source]=0;
      for(let t=0;t<states.length;t++) {
        let i=-1;
        for(let j=0;j<states.length;j++) if(!visited[j]&&Number.isFinite(costs[j])&&(i<0||costs[j]<costs[i])) i=j;
        if(i<0||i===goal) break;
        visited[i]=true;
        for(const e of graph[i]) {
          if(e.status==='unresolved'&&!optimistic) continue;
          const c=costs[i]+e.duration;
          if(c<costs[e.to]-eps){costs[e.to]=c;parents[e.to]={...e,from:i};}
        }
      }
      if(!Number.isFinite(costs[goal])) return null;
      const path=[];
      for(let i=goal;i!==source;) {const row=parents[i];path.unshift(row);i=row.from;}
      return {time:costs[goal],path};
    }
    const verified=shortest(false), possible=search.turn.unresolved?shortest(true):verified;
    if(!verified) return possible
      ?out('unresolved',{blocked:{reason:'turn-proof',possibleDurationS:round(possible.time)}})
      :out('blocked',{blocked:{reason:'no-clear-route'}});
    let clock=0;
    const route=verified.path.map(e=>{
      const fromS=clock;clock+=e.duration;
      return {...e,fromS,toS:clock,a:states[e.from],b:states[e.to]};
    });
    const report=out('planned',{durationS:round(clock),legCount:route.length,
      fastestProved:!possible||verified.time<=possible.time+eps});
    cache.set(report,{route,clock,prop});
    return report;
  }

  function legs(plan,options={}) {
    fields(options,['start','limit'],'paging');
    const {start=0,limit=8}=options;
    const p=cache.get(plan);
    need(p,'use the original planned maneuver from this script');
    need(Number.isSafeInteger(start)&&number(start,0,p.route.length)&&Number.isSafeInteger(limit)&&number(limit,1,12),'invalid route page');
    return {...scope(),state:'planned',total:p.route.length,start,legs:p.route.slice(start,start+limit).map(r=>({
      kind:r.kind,fromS:round(r.fromS),toS:round(r.toS),from:r.a.mark,to:r.b.mark,
      fromYawDeg:r.a.localYaw,toYawDeg:r.b.localYaw,...(r.kind==='turn'?{signedTurnDeg:r.signedTurn}:{}),
    }))};
  }

  function at(plan,atS) {
    const p=cache.get(plan);
    need(p,'use the original planned maneuver from this script');
    const reported=round(p.clock);
    need(number(atS,0,reported),'scrub time is outside the planned route');
    const t=atS===reported?p.clock:atS;
    const i=p.route.findIndex(r=>t<=r.toS+eps);
    const r=p.route[i], u=Math.min(1,Math.max(0,(t-r.fromS)/(r.toS-r.fromS)));
    const heading=round(yaw(r.a.heading+u*r.signedTurn));
    return {...scope(),state:'predicted',atS,leg:i,prop:{min:[...p.prop.min],max:[...p.prop.max],
      pos:outVec(add(r.a.pos,mul(delta(r.b.pos,r.a.pos),u))),rotDeg:[0,0,heading===360?0:heading]}};
  }
  return {globals:{maneuver:{plan,legs,at}}};
}
