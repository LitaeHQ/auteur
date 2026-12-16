// Plan articulated scenery from desired endpoint marks and measured model boxes, never game state.
import {rigGeometry} from './rig.mjs';

const ex=`const box={min:[-.1,-.1,-.1],max:[.1,.1,.1]};
const geometry={anchor:{origin:[0,0,0]},parts:{
  boom:{model:"boom_example",offset:[0,0,0],box,joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]}},
  head:{model:"head_example",parent:"boom",offset:[1,0,0],box,joint:{kind:"slider",axis:[1,0,0]}},
}};
const rigKeys=rig.solve({
  geometry, joints:{boom:{values:[0,30,90],maxSpeed:90},head:{values:[0,.5,1]}},
  marks:[
    {at:0,targets:[{part:"head",local:[0,0,0],pos:[1,0,0]}]},
    {at:2,targets:[{part:"head",local:[0,0,0],pos:[0,2,0]}]},
  ],
});`;
export const api=[{
  name:'rig.solve',tags:['inverse kinematics','prop rig','hinge','slider','puppet','mechanical blocking','socket','stage mark','prop rig authoring'],
  sig:'rig.solve({geometry,joints,marks,travelWeight=0.1,sweepBudget=6000})',
  returns:'{state:"planned"|"blocked"|"budget",source:"provided",executed:false,keys?,matches?,search,blocked?,worldClearance:null,visualConfirmed:null}',
  required:['state','executed','search','worldClearance','visualConfirmed'],
  summary:'Offline. Choose coordinated exact hinge/slider key states so prop-local points and optional directions reach supplied stage/world marks. Search the named finite candidate grid across the whole take, including rate limits, linear joint-space swept model collisions and the ordinary rig.plan sample budget. Return keys only after the same rig.plan also accepts them. No live motion, certification or imagery. See docs/rig-solver.md.',
  example:ex+'\nreturn rigKeys;',
}];
export const checks=[{name:'inverse keys make a child socket hit an authored mark in the ordinary rig',
  code:ex+'\nconst q=rig.plan({...geometry,keys:rigKeys.keys}); return rigKeys.state==="planned" && rig.at(q,2).parts.head.pos[1]===2 && !rigKeys.executed'}];

const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-cap,cap));
const norm=v=>Math.hypot(...v);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mul=(v,s)=>v.map(x=>x*s);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const spin=(f,v)=>add(mul(f.right,v[0]),add(mul(f.forward,v[1]),mul(f.up,v[2])));
const normalized=v=>mul(v,1/norm(v));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const round=v=>Math.round(v*1e6)/1e6 || 0;
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Exhaustive only over supplied finite joint states, candidate marks, rule limits and the fixed sampled sweep.',
  'Between keys joints interpolate linearly. Bounds test supplied parts versus static keep-outs only; no self-collision, dynamics or real-world clearance.',
  'Points are declared local sockets, not joints tracked in the game. A pose match does not establish contact, appearance, identity or motion.',
];

export function install({globals,GtaError}) {
  const geo=rigGeometry(GtaError);
  const need=(ok,why)=>{if(!ok) throw new GtaError('rig solve: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  function solve(input) {
    fields(input,['geometry','joints','marks','travelWeight','sweepBudget'],'spec');
    const {geometry,joints,marks,travelWeight=.1,sweepBudget=6000}=input;
    need(number(travelWeight,0,10)&&Number.isSafeInteger(sweepBudget)&&number(sweepBudget,1,16000),'invalid travel weight or sweep budget');
    fields(geometry,['anchor','parts','keepOut','clearanceM','sweepHz'],'geometry (pass keys only to rig.plan)');
    const r=geo.geometry(geometry);
    fields(joints,r.moving,'joint choices');
    need(r.moving.every(id=>Object.hasOwn(joints,id)),'provide candidate values for every moving joint');
    let combinations=[{}];
    const rates={};
    for(const id of r.moving) {
      const row=joints[id], hinge=r.defs[id].joint.kind==='hinge', limit=hinge?360:5;
      fields(row,['values','maxSpeed'],'choices for '+id);
      const {values,maxSpeed}=row;
      need(Array.isArray(values)&&values.length>=1&&values.length<=16&&[...values].every(v=>number(v,-limit,limit))
        &&new Set(values).size===values.length,'invalid or duplicate joint choices for '+id);
      need(maxSpeed===undefined||number(maxSpeed,0,hinge?14400:200),'invalid maximum joint speed for '+id);
      need(combinations.length*values.length<=64,'candidate grid exceeds 64 joint states; narrow the choices');
      rates[id]=maxSpeed??Infinity;
      const ordered=[...values].sort((a,b)=>a-b);
      combinations=combinations.flatMap(row=>ordered.map(v=>({...row,[id]:v})));
    }
    need(Array.isArray(marks)&&marks.length>=2&&marks.length<=8,'need two to eight marks');
    const stations=[...marks].map((row,idx)=>{
      fields(row,['at','targets'],'mark');
      const {at,targets}=row;
      need(number(at,0,20)&&(idx===0?at===0:at-marks[idx-1].at>=.05-1e-9),'marks start at zero and advance by at least 0.05 s');
      need(Array.isArray(targets)&&targets.length>=1&&targets.length<=4,'need one to four targets at each mark');
      return {at,targets:[...targets].map(o=>{
        fields(o,['part','local','space','pos','tolM','aim'],'target');
        const {part,local,space='stage',pos,tolM=.05,aim}=o;
        need(typeof part==='string'&&Object.hasOwn(r.defs,part)&&vector(local,20)&&vector(pos,100000)
          &&(space==='stage'||space==='world')&&number(tolM,.001,5),'target needs a named part, exact local XYZ, stage/world XYZ and valid tolerance');
        const want=space==='stage'?add(r.root.pos,spin(r.root,pos)):[...pos];
        let direction=null;
        if(aim!==undefined) {
          fields(aim,['local','direction','tolDeg'],'target aim');
          const {local,direction:dir,tolDeg=5}=aim;
          need(vector(local,100)&&norm(local)>1e-8&&vector(dir,100)&&norm(dir)>1e-8&&number(tolDeg,.1,180),'invalid target aim vectors or angle tolerance');
          direction={local:normalized(local),want:normalized(space==='stage'?spin(r.root,dir):dir),tolDeg};
        }
        return {part,local:[...local],want,tolM,direction};
      })};
    });

    const search={jointStates:combinations.length,statesPerMark:[],evaluatedEdges:0,transitionSamples:0,pathUpdates:0,
      discarded:{speed:0,sweep:0,planSamples:0},exhausted:false};
    const out=(state,extra)=>({...scope(),state,search,limits:limits(),...extra});
    const fail=(reason,detail)=>{search.exhausted=true;return out('blocked',{blocked:{reason,...detail}});};
    const shapes=combinations.map(values=>geo.poses(r,values,0));
    const layers=stations.map(({at,targets})=>{
      let closest=null;
      const rows=shapes.flatMap((s,id)=>{
        const targetsAtPose=targets.map(({part,local,want,tolM,direction})=>{
          const f=s.states[part].frame, actual=add(f.pos,spin(f,local)), meters=norm(sub(actual,want));
          const angle=direction?Math.acos(clamp(dot(spin(f,direction.local),direction.want),-1,1))*180/Math.PI:null;
          const ok=meters<=tolM+1e-9&&(direction===null||angle<=direction.tolDeg+1e-8);
          return {ok,cost:meters/tolM+(direction?angle/direction.tolDeg:0),report:{part,
            world:actual.map(round),wantWorld:want.map(round),errorM:round(meters),aimErrorDeg:angle===null?null:round(angle)}};
        });
        const score=targetsAtPose.reduce((x,t)=>x+t.cost,0);
        const row={key:{at,values:combinations[id]},score,targets:targetsAtPose.map(t=>t.report)};
        if(s.conflicts.length||targetsAtPose.some(t=>!t.ok)) {
          if(!closest||score<closest.score) closest={...row,conflict:s.conflicts[0]?{...s.conflicts[0],atS:at}:null};
          return [];
        }
        return [row];
      });
      search.statesPerMark.push(rows.length);
      return {rows,closest};
    });

    // Dynamic programming is exact over the finite grid. Preserve the movement flag and a
    // cost-vs-sweep-sample Pareto front: cheapest-so-far can exceed rig.plan's whole-take limit.
    let prev=layers[0].rows.map(row=>({row,paths:[{cost:row.score,count:1,moved:false,prev:null,row}]}));
    if(!prev.length) return fail('mark',{mark:0,at:0,closest:layers[0].closest});
    for(let i=1;i<layers.length;i++) {
      const here=layers[i], next=[];
      let firstSweep=null;
      if(!here.rows.length) return fail('mark',{mark:i,at:stations[i].at,closest:here.closest});
      for(const row of here.rows) {
        const paths=[new Map(),new Map()];
        for(const earlier of prev) {
          const a=earlier.row.key, b=row.key, duration=b.at-a.at;
          search.evaluatedEdges++;
          let moved=false, speedOK=true, travel=0;
          for(const id of r.moving) {
            const delta=Math.abs(b.values[id]-a.values[id]);
            moved ||= delta>1e-8;
            speedOK &&= delta<=rates[id]*duration+1e-9;
            travel+=delta/(r.defs[id].joint.kind==='hinge'?8:.1);
          }
          if(!speedOK){search.discarded.speed++;continue;}
          const steps=geo.intervals(r,a,b);
          const starts=earlier.paths.filter(p=>p.count+steps<=160);
          if(!starts.length){search.discarded.planSamples++;continue;}
          // Endpoints are already known to meet every obstacle. Reuse the same
          // interior check, spacing and SAT as ordinary rig.plan.
          let conflict=null;
          for(let j=1;r.blockers.length&&j<steps;j++) {
            if(search.transitionSamples>=sweepBudget)
              return out('budget',{blocked:{reason:'search-samples',mark:i,from:a.values,to:b.values}});
            search.transitionSamples++;
            const at=a.at+duration*j/steps;
            const u=(at-a.at)/duration;
            conflict=geo.poses(r,geo.between(r,a,b,u),at).conflicts[0];
            if(conflict) break;
          }
          if(conflict){search.discarded.sweep++;firstSweep??={...conflict,from:a.values,to:b.values};continue;}
          for(const p of starts) {
            if(search.pathUpdates>=250000) return out('budget',{blocked:{reason:'search-paths',mark:i}});
            search.pathUpdates++;
            const cost=p.cost+row.score+travelWeight*travel, count=p.count+steps;
            const hasMoved=moved||p.moved, slot=paths[+hasMoved], existing=slot.get(count);
            if(!existing||cost<existing.cost) slot.set(count,{cost,count,moved:hasMoved,prev:p,row});
          }
        }
        const retained=paths.flatMap(slot=>{
          let bound=Infinity;
          return [...slot.values()].sort((a,b)=>a.count-b.count).filter(p=>{
            if(p.cost>=bound) return false;
            bound=p.cost;
            return true;
          });
        });
        if(retained.length) next.push({row,paths:retained});
      }
      if(!next.length) return fail('transition',{mark:i,at:stations[i].at,firstSweep});
      prev=next;
    }
    let best=null;
    for(const c of prev) for(const p of c.paths) if(p.moved&&(!best||p.cost<best.cost)) best=p;
    if(!best) return fail('no-motion',{mark:stations.length-1,at:stations.at(-1).at});
    const sequence=[];
    for(let p=best;p;p=p.prev) sequence.unshift(p.row);
    const keys=sequence.map(r=>r.key);
    const checked=globals.rig.plan({...geometry,keys});
    need(checked.state==='planned'&&checked.samples===best.count,'selected keys disagree with the ordinary rig sweep');
    search.exhausted=true;
    return out('planned',{keys,cost:round(best.cost),matches:sequence.map(row=>({at:row.key.at,targets:row.targets})),
      checked:{method:'rig.plan',samples:checked.samples,conflicts:checked.conflictCount}});
  }
  return {into:{rig:{solve}}};
}
