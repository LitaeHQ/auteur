// Plan a finite series of straight, level scenic shifts. Always supplied model
// geometry; no physics, game state, rollback execution or process control.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['set reset','set swap','scenery','parking','blocking','continuous clearance','reverse','offline'];
const sample='const s={anchors:{deck:{pos:[10,20,3],yawDeg:35}},assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},props:{hero:{asset:"rack",anchor:"deck",offset:[-1,0,0]},double:{asset:"rack",anchor:"deck",offset:[1,0,0]}}}; const b={anchor:"deck",targets:{hero:[1,0],double:[-1,0]},parking:{bay:[0,1.8]},floor:{min:[-2,-1],max:[2,2.5]}}; ';
export const api=[
  {name:'setSwap.plan',sig:'setSwap.plan(layout,{anchor,floor,targets,parking={},clearanceM?,maxStates=8192})',tags,
    returns:'{ok,state:"planned"|"infeasible"|"inconclusive",steps,reverse,spec,stats,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: find a minimum-count sequence of fixed-heading, level straight-line slides to reset a modeled set. Try alternate move orders and shared temporary parking. Move at most one support stack at a time; screen continuous passage and check the reverse. No commands or cleanup. See docs/set-swap.md.',
    example:sample+'return setSwap.plan(s,b)'},
  {name:'setSwap.check',sig:'setSwap.check(layout,brief,steps)',tags,
    returns:'{ok,state:"checked"|"blocked",first,positions,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: recheck ordered {role,from,to} shifts against a supplied set and exact own starting/target/parking marks. Checks whole sweeps, not just endpoints, and verifies all targets. Recheck a reverse against the destination layout and original target marks.',
    example:sample+'const p=setSwap.plan(s,b); return setSwap.check(s,b,p.steps)'},
];

const rad=Math.PI/180,EPS=1e-8,MAX_STEPS=128;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const own=(o,k)=>Object.hasOwn(o,k);
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=EPS;
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const nameOK=k=>typeof k==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then';
const inside=(p,{min,max},pad=0)=>p.every((v,i)=>v>=min[i]+pad-EPS&&v<=max[i]-pad+EPS);
const parts=(x,y)=>[x[0]-y[1],x[1]-y[0]];
const projection=(poly,axis)=>{
  const a=poly.map(p=>dot(p,axis));return [Math.min(...a),Math.max(...a)];
};

// Intersect the interval of t with all separating-axis slabs. Off-pivot
// box bounds are in their actual translated coordinates, not radius proxies.
function hit(moving,obstacle,from,to,at,clearance){
  const z=Math.max(moving.bottom-obstacle.top,obstacle.bottom-moving.top);
  if(z>=clearance-EPS)return null;
  let enter=0,leave=1;
  for(const axis of [...moving.axes,...obstacle.axes]){
    const a=projection(moving.poly,axis), b=projection(obstacle.poly,axis);
    // Expanding each rectangle by c/2 in its own local XY contains
    // dilation by a disc c/2, conservatively enforcing horizontal clearance.
    const extra=clearance/2*[...moving.axes,...obstacle.axes].reduce((n,u)=>n+Math.abs(dot(u,axis)),0);
    const [l,h]=parts(b,a),lo=l-extra+EPS,hi=h+extra-EPS;
    const x=dot(sub(from,at),axis),y=dot(sub(to,at),axis);
    if((x<=lo&&y<=lo)||(x>=hi&&y>=hi))return null;
    if(x===y)continue;
    const t0=(lo-x)/(y-x),t1=(hi-x)/(y-x);
    enter=Math.max(enter,Math.min(t0,t1));
    leave=Math.min(leave,Math.max(t0,t1));
    if(enter>=leave)return null;
  }
  return [enter,leave];
}
function solidsHit(a,b,from,to,at,clearance){
  let best=null;
  for(const p of a)for(const o of b){
    const interval=hit(p,o,from,to,at,clearance);
    if(interval&&(!best||interval[0]<best.interval[0]))best={kind:'sweep',prop:p.id,against:o.id,interval};
  }
  return best;
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('setSwap: '+message);};
  function fields(o,opts,what){
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function xy(v,what){
    need(Array.isArray(v)&&v.length===2,what+' needs a pair');
    return [...v].map(x=>num(x,-500,500,what));
  }
  function named(o,min,max,what){
    need(dict(o),what+' needs a named map');
    const pairs=Object.entries(o),keys=pairs.map(([k])=>k.toLowerCase());
    need(pairs.length>=min&&pairs.length<=max&&new Set(keys).size===keys.length,
      what+' needs '+min+'–'+max+' distinct names (case-insensitive)');
    need(pairs.every(([k])=>nameOK(k)),'invalid '+what+' name');
    return pairs;
  }
  function stage(layout,brief){
    fields(brief,['anchor','floor','targets','parking','clearanceM','maxStates'],'brief');
    const {anchor,floor,targets,parking={},maxStates=8192}=brief;
    need(Number.isInteger(maxStates)&&maxStates>=1&&maxStates<=8192,'maxStates must be an integer 1–8192');
    fields(floor,['min','max'],'floor');
    const min=xy(floor.min,'floor min'),max=xy(floor.max,'floor max');
    need(min.every((v,i)=>max[i]-v>=.001),'increasing floor bounds required');
    const r=setLayout.plan(layout);
    const clearance=num(brief.clearanceM===undefined?r.clearanceM:brief.clearanceM,r.clearanceM,30,'clearanceM');
    need(typeof anchor==='string'&&own(r.anchors,anchor),'unknown frame');
    const o=r.anchors[anchor], toStage=p=>spin(sub(p,o.pos),-o.yawDeg);
    const bays=named(parking,0,4,'parking').map(([k,p])=>xy(p,k+' parking point'));
    need(!bays.some((a,i)=>bays.slice(i+1).some(b=>near(a,b))),'repeated parking position');
    const group={};
    const roots=named(targets,1,5,'targets').map(([k,value])=>{
      need(own(r.marks,k)&&r.marks[k].on===undefined,'target must be a named support root: '+k);
      const initial=xy(toStage(r.marks[k].pos),k+' initial point'), wanted=xy(value,k+' target');
      const available=[initial];
      function include(p){if(!available.some(x=>near(x,p)))available.push(p);}
      include(wanted);bays.forEach(include);
      const target=available.findIndex(x=>near(x,wanted));
      group[k]=[];
      return {id:k,initial,target,available,solids:group[k]};
    });
    const still=[];
    function solid(id,pos,heading,box,origin){
      const yaw=heading-o.yawDeg,pivot=sub(toStage(pos),origin);
      const {min,max}=box;
      return {id,bottom:pos[2]-o.pos[2]+min[2],top:pos[2]-o.pos[2]+max[2],
        axes:[spin([1,0],yaw),spin([0,1],yaw)],
        poly:[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]]
          .map(c=>add(pivot,spin(c,yaw)))};
    }
    for(const [id,p] of Object.entries(r.marks)){
      let root=id;
      while(r.marks[root].on!==undefined)root=r.marks[root].on;
      const moving=own(group,root);
      const b=solid('prop:'+id,p.pos,p.headingDeg,p.box,moving?toStage(r.marks[root].pos):[0,0]);
      b.name=id;
      if(moving)group[root].push(b);else still.push(b);
    }
    for(const [id,k] of Object.entries(layout.keepOut??{})){
      const a=k.anchor===undefined?null:r.anchors[k.anchor];
      const p=a?[...add(a.pos,spin(k.offset,a.yawDeg)),a.pos[2]+k.offset[2]]:k.pos;
      still.push(solid('keepOut:'+id,p,(a?.yawDeg??0)+(k.yawDeg??0),k.box,[0,0]));
    }
    return {r,anchor,o,roots,still,clearance,maxStates,floor:{min,max},layout};
  }
  const pointList=(q,state)=>Object.fromEntries(q.roots.map((p,i)=>[p.id,[...p.available[state[i]]]]));
  function floorHit(q,r,at){
    return r.solids.find(b=>b.poly.some(p=>!inside(add(p,at),q.floor,q.clearance/2)));
  }
  function editorBounds(q,r,at){
    const shift=sub(at,r.initial);
    return r.solids.find(b=>{
      const mark=q.r.marks[b.name],source=q.layout.props[b.name];
      const p=add(mark.pos,spin(shift,q.o.yawDeg));
      const d=add(source.offset,spin(shift,q.o.yawDeg-q.r.anchors[source.anchor].yawDeg));
      return [...p,...d].some(n=>Math.abs(n)>100000);
    });
  }
  function initialFailure(q){
    if(!q.r.ok)return {kind:'initialLayout',first:q.r.conflicts[0],count:q.r.conflictCount};
    for(const r of q.roots){
      const f=floorHit(q,r,r.initial);
      if(f)return {kind:'floor',role:r.id,prop:f.id,endpoint:'initial'};
    }
    return null;
  }
  function fixedHit(q,r,a,b){
    const f=floorHit(q,r,a)??floorHit(q,r,b);
    if(f)return {kind:'floor',role:r.id,prop:f.id};
    const out=editorBounds(q,r,a)??editorBounds(q,r,b);
    return out?{kind:'editorBounds',role:r.id,prop:out.id}:solidsHit(r.solids,q.still,a,b,[0,0],q.clearance);
  }
  function edge(q,state,i,j){
    const r=q.roots[i],from=r.available[state[i]],to=r.available[j];
    let best=fixedHit(q,r,from,to);
    if(best&&best.kind!=='sweep')return best;
    for(const [k,s] of q.roots.entries())if(k!==i){
      const h=solidsHit(r.solids,s.solids,from,to,s.available[state[k]],q.clearance);
      if(h&&(!best||h.interval[0]<best.interval[0]))best=h;
    }
    return best;
  }
  function replay(q,steps,initial,goal,starting=true){
    const state=[...initial];
    const fail=(first)=>({...evidence,ok:false,state:'blocked',first,positions:pointList(q,state)});
    if(starting){const f=initialFailure(q);if(f)return fail(f);}
    for(const [index,s] of steps.entries()){
      fields(s,['role','from','to'],'step '+index);
      const i=q.roots.findIndex(r=>r.id===s.role);
      need(i!==-1,'unknown moving role at step '+index);
      const r=q.roots[i],a=xy(s.from,'step from'),b=xy(s.to,'step to');
      if(!near(r.available[state[i]],a))return fail({kind:'staleFrom',index,role:r.id});
      const j=r.available.findIndex(p=>near(p,b));
      if(j===-1||j===state[i])return fail({kind:'endpoint',index,role:r.id});
      const h=edge(q,state,i,j);
      if(h)return fail({...h,index,role:r.id});
      state[i]=j;
    }
    const missing=q.roots.filter((r,i)=>state[i]!==goal[i]).map(r=>r.id);
    if(missing.length)return fail({kind:'target',roles:missing});
    return {...evidence,ok:true,state:'checked',positions:pointList(q,state)};
  }
  function change(q,goal){
    const worldKeepOut=Object.fromEntries(Object.entries(q.layout.keepOut??{}).filter(([,k])=>k.anchor===undefined));
    const s=setLayout.rebase(q.layout,{anchor:q.anchor,at:q.o.pos,yawDeg:q.o.yawDeg,worldKeepOut}).spec;
    for(const [i,r] of q.roots.entries()){
      const delta=sub(r.available[goal[i]],r.initial);
      for(const b of r.solids){
        const p=s.props[b.name],angle=q.o.yawDeg-q.r.anchors[p.anchor].yawDeg;
        const shift=spin(delta,angle);
        p.offset=[...add(p.offset,shift),p.offset[2]];
        const mark=q.r.marks[b.name];
        const worldPos=[...add(mark.pos,spin(delta,q.o.yawDeg)),mark.pos[2]];
        if(![...p.offset,...worldPos].every(d=>Math.abs(d)<=100000))return null;
      }
    }
    return s;
  }

  function plan(layout,brief){
    const q=stage(layout,brief),initial=q.roots.map(()=>0),goal=q.roots.map(r=>r.target);
    const key=s=>s.join(''),gkey=key(goal);
    const stats={expanded:0,seen:1,blockedEdges:0,exhaustive:true};
    const fail=(state,first)=>({...evidence,ok:false,state,first,spec:null,steps:null,reverse:null,stats});
    const invalid=initialFailure(q);
    if(invalid)return fail('infeasible',invalid);
    const queue=[initial],prev=new Map([[key(initial),null]]),solo=new Map(),pairs=new Map();
    let first=null;
    for(let n=0;n<queue.length&&!prev.has(gkey);n++){
      if(stats.expanded===q.maxStates){stats.exhaustive=false;break;}
      const here=queue[n],before=key(here);
      stats.expanded++;
      for(const [i,r] of q.roots.entries()){
        const a=here[i],from=r.available[a];
        for(let b=0;b<r.available.length;b++){
          if(a===b)continue;
          const next=[...here];next[i]=b;
          const after=key(next);
          if(prev.has(after))continue;
          const to=r.available[b],fixedKey=[i,a,b].join(',');
          if(!solo.has(fixedKey))solo.set(fixedKey,fixedHit(q,r,from,to));
          let problem=solo.get(fixedKey);
          if(!problem)for(const [k,s] of q.roots.entries())if(k!==i){
            const pairKey=[i,a,b,k,here[k]].join(',');
            if(!pairs.has(pairKey))pairs.set(pairKey,solidsHit(r.solids,s.solids,from,to,s.available[here[k]],q.clearance));
            problem=pairs.get(pairKey);
            if(problem)break;
          }
          if(problem){stats.blockedEdges++;first??={...problem,role:r.id};continue;}
          prev.set(after,{before,step:{role:r.id,from:[...from],to:[...to]}});
          stats.seen++;
          queue.push(next);
        }
      }
    }
    if(!prev.has(gkey))return fail(stats.exhaustive?'infeasible':'inconclusive',first??{kind:'noRoute'});
    const steps=[];
    for(let row=prev.get(gkey);row;row=prev.get(row.before))steps.push(row.step);
    steps.reverse();
    if(steps.length>MAX_STEPS)return fail('inconclusive',{kind:'stepLimit'});
    const reverse=[...steps].reverse().map(s=>({role:s.role,from:[...s.to],to:[...s.from]}));
    const checked=replay(q,steps,initial,goal),rollback=replay(q,reverse,goal,initial,false);
    if(!checked.ok||!rollback.ok)return fail('inconclusive',{kind:'recheck',forward:checked.first,reverse:rollback.first});
    const spec=change(q,goal);
    if(!spec)return fail('inconclusive',{kind:'outOfBounds'});
    const staticCheck=setLayout.plan(spec);
    if(!staticCheck.ok)return fail('inconclusive',{kind:'finalLayout',first:staticCheck.conflicts[0]});
    return {...evidence,ok:true,state:'planned',steps,reverse,spec,initial:pointList(q,initial),
      final:checked.positions,reverseChecked:true,stats};
  }
  function check(layout,brief,steps){
    const q=stage(layout,brief);
    need(Array.isArray(steps)&&steps.length<=MAX_STEPS,'steps needs 0–'+MAX_STEPS+' ordered moves');
    return replay(q,[...steps],q.roots.map(()=>0),q.roots.map(r=>r.target));
  }
  return {globals:{setSwap:{plan,check}}};
}
