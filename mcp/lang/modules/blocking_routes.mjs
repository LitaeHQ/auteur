// Plan a fictional cast's planar traffic. No task, entity, game or time access.
const tags=['ensemble staging','crossing','aisle','waiting','route planning','blocking','marks','departure'];
const example='return blocking.routeCast({origin:[0,0,1],durationTicks:30,marks:{left:[-2,0],right:[2,0],back:[0,-2],front:[0,2]},edges:[["left","right"],["back","front"]],roles:{lead:{from:"left",to:"right"},guest:{from:"back",to:"front",departTicks:[0,5,10]}}})';
export const api=[{
  name:'blocking.routeCast',
  sig:'blocking.routeCast({origin,headingDeg=0,tickS=0.25,durationTicks,marks,edges,roles,obstacles=[],clearanceM=0.1,observe?})',
  returns:'{state:"planned"|"blocked"|"unresolved",tickS,durationTicks,routes?,closest?,domains,search,executed:false,visualConfirmed:null}',
  required:['state','domains','search','executed'],
  tags,example,
  summary:'Offline. Choose paths through supplied local marks and stagger allowed departures for up to four actors/props. Checks expanded obstacle rectangles and continuous same-time planar distance between modeled circles, including stationary extras, before departure and after arrival. Authored routes do not execute or prove game navigation. Optional observe:{corridorM,radiusM} adds separately checked trail.plan specs. See docs/cast-routes.md.',
}];

const eps=1e-8, maxCandidates=1800, maxPathNodes=10000, maxSearch=50000;
const names=(o)=>Object.keys(o??{}).sort();
const name=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,31}$/i.test(s) && !(s in Object.prototype) && s!=='then';
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const bound=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
const tuple=(x,n,limit)=>Array.isArray(x) && x.length===n && [...x].every(v=>bound(v,-limit,limit));
const int=(n,lo,hi)=>Number.isInteger(n) && bound(n,lo,hi);
const diff=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const dist=(a,b)=>Math.hypot(...diff(a,b));
const clamp=(x,low,high)=>Math.max(low,Math.min(x,high));
const raw=(x)=>x.map(v=>Object.is(v,-0)?0:v);
const exactRound=n=>+n.toFixed(7);
const limits='Authored planar straight segments at piecewise constant speed, using supplied footprints and obstacles only. Not a game route, live permission, turn smoothing, gait, obstacle scan, terrain, collision/occlusion or appearance proof. No effects or cast binding.';

function touchesRect(a,b,box,pad) {
  // Inflated AABB conservatively overestimates swept circular footprint at corners.
  const dv=diff(b,a);
  let u0=0,u1=1;
  for (let i=0;i<2;i++) {
    const low=box.min[i]-pad-eps, high=box.max[i]+pad+eps;
    if (Math.abs(dv[i])<eps) {
      if (a[i]<low || a[i]>high) return false;
      continue;
    }
    const p=(low-a[i])/dv[i],q=(high-a[i])/dv[i];
    u0=Math.max(u0,Math.min(p,q)); u1=Math.min(u1,Math.max(p,q));
    if (u0>u1) return false;
  }
  return true;
}

function interp(p,t) {
  if (p.t0===p.t1) return p.a;
  const u=(t-p.t0)/(p.t1-p.t0);
  return [p.a[0]+u*(p.b[0]-p.a[0]),p.a[1]+u*(p.b[1]-p.a[1])];
}

function closest(P,Q) {
  // A pair's relative position is linear on each overlap. Minimise its
  // squared norm at either boundary or the unique stationary point.
  let i=0,j=0,best={dist2:Infinity,tick:0};
  while (i<P.length && j<Q.length) {
    const p=P[i],q=Q[j],start=Math.max(p.t0,q.t0),end=Math.min(p.t1,q.t1);
    if (start<=end) {
      const r=diff(interp(p,start),interp(q,start)),u=diff(diff(interp(p,end),interp(q,end)),r);
      const n=dot(u,u),alpha=n>0?clamp(-dot(r,u)/n,0,1):0;
      const at=r.map((v,k)=>v+alpha*u[k]),d2=dot(at,at);
      if (d2<best.dist2) best={dist2:d2,tick:start+alpha*(end-start)};
    }
    if (p.t1<=q.t1) i++;
    if (q.t1<=p.t1) j++;
  }
  return {distanceM:Math.sqrt(best.dist2),tick:best.tick};
}

export function install({globals,GtaError}) {
  const need=(ok,reason)=>{if (!ok) throw new GtaError('blocking.routeCast: '+reason);};
  const fields=(x,ks,label)=>need(object(x) && Object.keys(x).every(k=>ks.includes(k)), 'invalid '+label+' fields');
  function plan(input) {
    fields(input,['origin','headingDeg','tickS','durationTicks','marks','edges','roles','obstacles','clearanceM','observe'],'plan');
    const {origin,headingDeg=0,tickS=.25,durationTicks,marks,edges,roles,obstacles=[],clearanceM=.1,observe}=input;
    need(tuple(origin,3,20000)&&bound(headingDeg,-3600,3600),'supply bounded world origin XYZ and headingDeg');
    need(bound(tickS,.1,1)&&int(durationTicks,2,180),'use tickS 0.1..1 and integer durationTicks 2..180');
    need(bound(clearanceM,0,3),'clearanceM must be in 0..3');
    const markIds=names(marks), roleIds=names(roles);
    need(object(marks)&&int(markIds.length,2,12)&&markIds.every(id=>name(id)&&tuple(marks[id],2,100)),
      'supply 2..12 named local [right,forward] marks within ±100 m');
    need(object(roles)&&int(roleIds.length,1,4)&&roleIds.every(name),'supply 1..4 named roles');
    const graph=new Map(markIds.map(m=>[m,[]])), uniqueEdges=new Set();
    need(Array.isArray(edges)&&int(edges.length,1,24),'supply 1..24 undirected [mark,mark] edges');
    for (const edge of edges) {
      need(Array.isArray(edge)&&edge.length===2&&[...edge].every(m=>graph.has(m))&&edge[0]!==edge[1], 'each edge joins two different marks');
      const [a,b]=edge,length=dist(marks[a],marks[b]),key=[a,b].sort().join('/');
      need(length>=.2 && length<=100,'every edge must be 0.2..100 m long');
      need(!uniqueEdges.has(key),'an undirected edge may occur only once');
      uniqueEdges.add(key);
      graph.get(a).push({to:b,length});graph.get(b).push({to:a,length});
    }
    for (const adj of graph.values()) adj.sort((a,b)=>a.to<b.to?-1:1);
    need(Array.isArray(obstacles)&&obstacles.length<=12,'use at most 12 obstacle rectangles');
    for (const box of obstacles) {
      fields(box,['min','max'],'obstacle');
      need(tuple(box.min,2,120)&&tuple(box.max,2,120)&&box.min.every((v,i)=>v<box.max[i]),
        'obstacle min/max must enclose a positive local rectangle');
    }
    if (observe!==undefined) {
      fields(observe,['corridorM','radiusM'],'observe');
      need(bound(observe.corridorM,.05,5)&&bound(observe.radiusM,.05,observe.corridorM),
        'observe needs 0.05..5 m corridorM and 0.05..corridorM radiusM');
      need(typeof globals.trail?.plan==='function','trail planning is unavailable');
    }
    const actors=new Map(roleIds.map(id=>{
      const r=roles[id];
      fields(r,['from','to','via','radiusM','speedMps','departTicks','arriveBy','maxLegs','stay'],id+' role');
      if (Object.hasOwn(r,'stay')) {
        fields(r,['stay','radiusM'],id+' stationary role');
        const {stay,radiusM=.35}=r;
        need(graph.has(stay)&&bound(radiusM,.05,5),id+' stay needs a named mark and radiusM 0.05..5');
        return [id,{stay,radiusM}];
      }
      const {from,to,via=[],radiusM=.35,speedMps=1.5,departTicks=[0],arriveBy=durationTicks,maxLegs=5}=r;
      need(graph.has(from)&&graph.has(to)&&from!==to,id+' needs different from and to marks');
      need(Array.isArray(via)&&via.length<=3&&[...via].every(v=>graph.has(v))&&new Set([from,to,...via]).size===via.length+2,
        id+' via must list up to three distinct intermediate marks in order');
      need(bound(radiusM,.05,5)&&bound(speedMps,.2,8)&&int(maxLegs,1,5),id+' radiusM, speedMps or maxLegs outside bounds');
      need(int(arriveBy,1,durationTicks)&&Array.isArray(departTicks)&&int(departTicks.length,1,8)&&
        [...departTicks].every(t=>int(t,0,arriveBy-1))&&new Set(departTicks).size===departTicks.length,
        id+' needs distinct 0-based departTicks before arriveBy, with arriveBy within the take');
      return [id,{from,to,via,radiusM,speedMps,departTicks:[...departTicks].sort((a,b)=>a-b),arriveBy,maxLegs}];
    }));
    /* Geometry and conflicts use the local coordinates; one shared rigid yaw
       leaves all distances unchanged. Bounding the world export keeps it in
       the posted trail/world coordinate ranges. */
    const c=Math.cos(headingDeg*Math.PI/180),s=Math.sin(headingDeg*Math.PI/180);
    const world=id=>{
      const [x,y]=marks[id];
      return raw([origin[0]+x*c-y*s,origin[1]+x*s+y*c,origin[2]]);
    };
    const domains=Object.create(null), candidates=new Map();
    for (const [id,R] of actors) {
      const pad=R.radiusM+clearanceM;
      const rejectEdge=(a,b)=>obstacles.some(box=>touchesRect(marks[a],marks[b],box,pad));
      const forbidden=new Set([...uniqueEdges].filter(key=>rejectEdge(...key.split('/'))));
      const blockedMark=(R.stay ? [R.stay] : [R.from,...R.via,R.to]).find(m=>rejectEdge(m,m));
      const reason=blockedMark?'required_mark_hits_obstacle':null;
      const out=[], domain={count:0,pathNodes:0,complete:true,blockedEdges:forbidden.size,
        ...(blockedMark&&{reason,mark:blockedMark})};
      function visit(path,segTicks,travel,todo,lengthM) {
        if (!domain.complete) return;
        if (++domain.pathNodes>maxPathNodes) {domain.complete=false;return;}
        const here=path.at(-1), minDepart=R.departTicks[0];
        if (minDepart+travel>R.arriveBy) return;
        if (here===R.to) {
          if (todo!==R.via.length) return;
          for (const depart of R.departTicks) {
            if (depart+travel>R.arriveBy) break;
            if (out.length===maxCandidates) {domain.complete=false;return;}
            const start=marks[R.from], finish=marks[R.to];
            const segments=[{t0:0,t1:depart,a:start,b:start}], times=[depart];
            for (let i=0,t=depart;i<segTicks.length;i++) {
              const next=t+segTicks[i];
              segments.push({t0:t,t1:next,a:marks[path[i]],b:marks[path[i+1]]});
              times.push(next);
              t=next;
            }
            const arrive=depart+travel;
            segments.push({t0:arrive,t1:durationTicks,a:finish,b:finish});
            out.push({id,path,times,segments,lengthM,depart,arrive});
          }
          return;
        }
        if (path.length>R.maxLegs) return;
        for (const edge of graph.get(here)) {
          if (path.includes(edge.to) || forbidden.has([here,edge.to].sort().join('/'))) continue;
          const required=R.via.indexOf(edge.to);
          if (required!==-1 && required!==todo) continue;
          const ticks=Math.ceil(edge.length/(R.speedMps*tickS)); // never faster than cap
          visit([...path,edge.to],[...segTicks,ticks],travel+ticks,todo+(required===todo?1:0),lengthM+edge.length);
          if (!domain.complete) return;
        }
      }
      if (!reason && R.stay) {
        const pos=marks[R.stay];
        out.push({id,path:[R.stay],times:[0],segments:[{t0:0,t1:durationTicks,a:pos,b:pos}],
          lengthM:0,depart:0,arrive:0});
      } else if (!reason) visit([R.from],[],0,0,0);
      const lex=x=>x.path.join('/');
      out.sort((a,b)=>a.arrive-b.arrive||a.lengthM-b.lengthM||a.depart-b.depart||
        (lex(a)<lex(b)?-1:lex(a)>lex(b)?1:0));
      Object.assign(domain,{count:out.length,...(!out.length&&!reason&&
        {reason:domain.complete?'no_path_within_window':'candidate_budget'})});
      candidates.set(id,out);
      domains[id]=domain;
    }

    // Branch-and-bound across complete candidates. Earliest joint finish is
    // preferred, then shortest total distance, then earlier total departures.
    // First equal-scoring result is stable because roles and edges are sorted.
    const order=[...roleIds].sort((a,b)=>domains[a].count-domains[b].count || (a<b?-1:1));
    const remainingMinFinish=Array(order.length+1).fill(0);
    const remainingMinLength=[...remainingMinFinish],remainingMinDepart=[...remainingMinFinish];
    for (let i=order.length-1;i>=0;i--) {
      const cs=candidates.get(order[i]);
      remainingMinFinish[i]=Math.max(remainingMinFinish[i+1],cs[0]?.arrive??Infinity);
      remainingMinLength[i]=remainingMinLength[i+1]+cs.reduce((min,x)=>Math.min(min,x.lengthM),Infinity);
      remainingMinDepart[i]=remainingMinDepart[i+1]+cs.reduce((min,x)=>Math.min(min,x.depart),Infinity);
    }
    let visited=0,comparisons=0,overBudget=false,best=null,conflict=null;
    const picked=[];
    const worse=(a,b)=>a[0]>b[0]||(a[0]===b[0]&&(a[1]>b[1]+eps||
      (Math.abs(a[1]-b[1])<=eps&&a[2]>=b[2])));
    function assign(i,end,total,depart,near) {
      if (i===order.length) {best={picked:[...picked],score:[end,total,depart],near}; return;}
      if (best&&worse([Math.max(end,remainingMinFinish[i]),total+remainingMinLength[i],
        depart+remainingMinDepart[i]],best.score)) return;
      const id=order[i],R=actors.get(id);
      for (const x of candidates.get(id)) {
        if (++visited>maxSearch) {overBudget=true;return;}
        const score=[Math.max(end,x.arrive),total+x.lengthM,depart+x.depart];
        if (best&&score[0]>best.score[0]) break;
        if (best&&worse(score,best.score)) continue;
        let nextNear=near,blocked=false;
        for (const y of picked) {
          comparisons++;
          const m=closest(x.segments,y.segments),needed=R.radiusM+actors.get(y.id).radiusM+clearanceM;
          const pair={roles:[y.id,id],tick:m.tick,distanceM:m.distanceM,requiredM:needed,gapM:m.distanceM-needed};
          if (pair.gapM<=eps) {
            conflict??=pair;
            blocked=true;break;
          }
          if (!nextNear||pair.gapM<nextNear.gapM) nextNear=pair;
        }
        if (blocked) continue;
        if (i+1===order.length && best && worse(score,best.score)) continue;
        picked.push(x);
        assign(i+1,...score,nextNear);
        picked.pop();
        if (overBudget) return;
      }
    }
    const empty=roleIds.find(id=>!domains[id].count&&domains[id].complete);
    if (!empty && roleIds.every(id=>domains[id].count)) assign(0,0,0,0,null);
    const search={complete:!overBudget&&roleIds.every(id=>domains[id].complete),visited,comparisons,
      scope:'simple paths of at most the allowed legs, supplied departures only'};
    const base={source:'provided',executed:false,visualConfirmed:null,tickS,durationTicks,domains,search,limits};
    if (!best) return {...base,state:empty||search.complete?'blocked':'unresolved',
      reason:empty?domains[empty].reason:search.complete?'no_joint_clearance':'search_budget',
      ...(empty?{role:empty}:{}),...(conflict?{conflict}:{} )};

    const selected=new Map(best.picked.map(x=>[x.id,x]));
    const routes=Object.fromEntries(roleIds.map(id=>{
      const x=selected.get(id),R=actors.get(id);
      const keyframes=x.path.map((mark,i)=>({mark,tick:x.times[i],at:world(mark)}));
      let witness;
      if (observe&&R.stay) witness={state:'not_applicable',reason:'stationary mark has no trail'};
      else if (observe) {
        const {corridorM,radiusM}=observe;
        const p=globals.trail.plan({role:id,marks:keyframes.map(({mark,at})=>({id:mark,at})),
          corridorM,radiusM,holdM:Math.min(.12,radiusM),maxSpeedMps:R.speedMps});
        witness=p.state==='planned'?{state:p.state,spec:p.spec}:{state:'blocked',problems:p.problems.slice(0,4)};
      }
      return [id,{stationary:!!R.stay,departureTick:R.stay?null:x.depart,arrivalTick:R.stay?null:x.arrive,
        lengthM:exactRound(x.lengthM),radiusM:R.radiusM,keyframes,...(witness&&{witness})}];
    }));
    return {...base,state:'planned',routes,closest:best.near,finishTick:best.score[0],
      totalLengthM:exactRound(best.score[1]),hold:'Each role stays at its first mark before departure and its last through the take.'};
  }
  return {into:{blocking:{routeCast:plan}}};
}
