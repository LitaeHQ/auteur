// Continuous reach screen for shared fictional prop performance. Every
// hand remains assigned to one rigid prop grip throughout the take.
import {isProxy} from 'node:util/types';

const tags=['two handed prop','shared carry','tray performance','grip assignment','hold a sign','virtual reach','carried prop'];
const example='const arm=(offset,choices)=>({offset,pole:[0,0,1],lengthsM:[.46,.44],choices});\n'+
  'const human=(x,arms)=>({keys:[[0,[x,-.55,1],0],[1600,[x+.45,-.55,1],0]],arms});\n'+
  'const p=carryRig.plan({durationMs:1600,grips:{west:[-.34,0,0],east:[.34,0,0]},\n'+
  ' cast:{usher:human(-.34,{hand:arm([0,0,0],["east","west"])}),\n'+
  ' guest:human(.34,{hand:arm([0,0,0],["east"])})},\n'+
  ' paths:[{id:"lean",keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[60,0,30]]]},\n'+
  ' {id:"level",keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[0,0,42]]]}]});';
const flags={source:'provided',executed:false,visualConfirmed:null,runtimeGrip:null,worldClearance:null};
export const api=[{
  name:'carryRig.plan',tags,
  sig:'carryRig.plan({durationMs,grips,cast,paths,minHandGapM?,maxTiltDeg?,maxDepth?})',
  returns:'{state:"planned"|"blocked"|"inconclusive",picked?,assignment?,alternatives,source,executed:false,runtimeGrip:null,visualConfirmed:null}',
  required:['state','source','alternatives','runtimeGrip','worldClearance'],
  summary:'Offline. Choose distinct fixed grips on one moving prop for 2–4 virtual hands. Conservative continuous interval checks cover reach, bend pole and prop tilt including between keys. Stage geometry only, not a physical carry, collision or a runtime action. See docs/carry-rig.md.',
  example:example+'\nreturn p',
},{
  name:'carryRig.at',tags,
  sig:'carryRig.at(originalPlan,atMs)',
  returns:'{state:"modeled",atMs,prop,hands,source,executed:false,runtimeGrip:null,visualConfirmed:null}',
  required:['state','prop','hands','runtimeGrip'],
  summary:'Offline. Scrub prop orientation and modeled shoulder/elbow/tip points at one time on the original successful shared carry draft; no new observation.',
  example:example+'\nreturn p.state==="planned"?carryRig.at(p,800):p',
}];
export const checks=[{name:'carryRig: a tilted tray fails and both hands can carry the level alternative',
  code:example+'\nreturn p.state==="planned"&&p.picked==="level"&&carryRig.at(p,800).hands.length===2;'}];

const EPS=1e-9,RAD=Math.PI/180,DEG=1/RAD;
const n=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&n(x,lo,hi);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const list=(x,n,m)=>Array.isArray(x)&&x.length>=n&&x.length<=m;
const vec=(x,k,lo,hi)=>list(x,k,k)&&x.every(v=>n(v,lo,hi));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,d)=>a.map(v=>v*d);
const norm=a=>Math.hypot(...a),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),unit=a=>mul(a,1/norm(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const interp=(a,b,u)=>add(a,mul(sub(b,a),u));
function yaw([x,y,z],deg){const t=deg*RAD,c=Math.cos(t),s=Math.sin(t);return [c*x-s*y,s*x+c*y,z];}
function rotate([x,y,z],[pitch,roll,turn]) {
  const p=pitch*RAD,r=roll*RAD,c=Math.cos(p),s=Math.sin(p),d=Math.cos(r),e=Math.sin(r);
  const a=c*y-s*z,b=s*y+c*z; // local X, then Y, then world Z
  return yaw([d*x+e*b,a,d*b-e*x],turn);
}
function sample(keys,t) {
  const b=keys.findIndex(row=>row[0]>=t);
  if(keys[b][0]===t)return {pos:keys[b][1],rot:keys[b][2]};
  const [tb,pb,rb]=keys[b],[ta,pa,ra]=keys[b-1],u=(t-ta)/(tb-ta);
  return {pos:interp(pa,pb,u),rot:interp(ra,rb,u)};
}
function trajectoryDifference(a,b,from,to) {
  const ap=sample(a,from),aq=sample(a,to),bp=sample(b,from),bq=sample(b,to);
  // Per unit interval rather than per second. Vectors are exactly
  // affine between the partitions formed from both authored tracks.
  const rel=norm(sub(sub(aq.pos,ap.pos),sub(bq.pos,bp.pos)));
  const ar=sub(aq.rot,ap.rot).reduce((s,v)=>s+Math.abs(v)*RAD,0);
  const br=Math.abs(bq.rot[2]-bp.rot[2])*RAD;
  return {rel,ar,br};
}
function partitions(a,b) { return [...new Set(a.concat(b).map(k=>k[0]))].sort((x,y)=>x-y); }

export function install({GtaError}) {
  const originals=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('carryRig: '+why);};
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
    fields(input,['durationMs','grips','cast','paths','minHandGapM','maxTiltDeg','maxDepth'],'plan');
    const {durationMs,grips,cast,paths,minHandGapM=.08,maxTiltDeg=28,maxDepth=8}=input;
    need(whole(durationMs,100,30000)&&n(minHandGapM,.001,4)&&n(maxTiltDeg,0,85)&&whole(maxDepth,1,10),'invalid duration, hand gap, tilt, or precision cap');
    const g=names(grips,2,8,'grips');
    for(const k of g)need(vec(grips[k],3,-5,5),'grips need a fixed XYZ offset');
    function keys(rows,isProp) {
      need(list(rows,2,12),'a track needs 2..12 keys');
      let prev=-25;
      const result=rows.map(k=>{
        need(list(k,3,3)&&whole(k[0],prev+25,durationMs)&&vec(k[1],3,-250,250)&&
          (isProp?vec(k[2],3,-1080,1080):n(k[2],-1080,1080)),'keys need increasing integer ms, world XYZ and unwrapped degrees');
        prev=k[0];return [k[0],k[1],isProp?k[2]:[0,0,k[2]]];
      });
      need(result[0][0]===0&&prev===durationMs,'tracks must span both shot endpoints');
      return result;
    }
    const hands=names(cast,1,4,'cast').flatMap(actor=>{
      const a=cast[actor];
      fields(a,['keys','arms'],actor);
      const path=keys(a.keys,false);
      return names(a.arms,1,2,actor+' arms').map(hand=>{
        const h=a.arms[hand];
        fields(h,['offset','pole','lengthsM','choices','flexDeg','poleDeg'],hand);
        const {offset,pole,lengthsM,choices,flexDeg=[5,155],poleDeg=10}=h;
        need(vec(offset,3,-5,5)&&vec(pole,3,-10,10)&&norm(pole)>1e-6&&vec(lengthsM,2,.05,3)&&
          vec(flexDeg,2,.25,179.75)&&flexDeg[0]<=flexDeg[1]&&n(poleDeg,1,80),'invalid arm proportions, offset, bend pole, or flex bounds');
        need(list(choices,1,4)&&choices.every(k=>g.includes(k))&&new Set(choices).size===choices.length,
          actor+' '+hand+' needs 1..4 distinct declared grips');
        const [u,v]=lengthsM,reach=angle=>Math.hypot(u-v,2*Math.sqrt(u*v)*Math.cos(.5*angle*RAD));
        return {actor,hand,path,offset,pole:unit(pole),lengthsM,choices,range:[reach(flexDeg[1]),reach(flexDeg[0])],poleDeg};
      });
    });
    need(list(hands,2,4),'need 2..4 arms in the whole cast');
    const seen=new Set();
    need(list(paths,1,6),'choose 1..6 alternative prop tracks');
    const candidates=paths.map(p=>{
      fields(p,['id','keys'],'prop track');
      need(id(p.id)&&!seen.has(p.id.toLowerCase()),'prop tracks need distinct ids');
      seen.add(p.id.toLowerCase());
      return {id:p.id,keys:keys(p.keys,true)};
    });
    return {durationMs,grips,hands,paths:candidates,minHandGapM,maxTiltDeg,maxDepth};
  }

  const budgetMax=24000;
  function geometry(path,hand,grip,t) {
    const p=sample(path,t),a=sample(hand.path,t),turn=a.rot[2];
    const root=add(a.pos,yaw(hand.offset,turn)),tip=add(p.pos,rotate(grip,p.rot)),d=sub(tip,root),len=norm(d),pole=yaw(hand.pole,turn);
    return {root,tip,d,len,pole,cos:len>1e-12?Math.abs(dot(d,pole))/len:1};
  }

  function plan(input) {
    const {durationMs,grips,hands,paths,minHandGapM,maxTiltDeg,maxDepth}=parse(snapshot(input));
    let intervals=0;
    // Recursing on an indeterminate half is not the same as failing it.
    // Continue on the other half so a real counterexample isn't hidden.
    function certified(t0,t1,inspect,bounds,depth=0) {
      if(intervals>=budgetMax)return {state:'inconclusive',why:'interval-budget',spanMs:[t0,t1]};
      intervals++;
      const t=(t0+t1)/2,value=inspect(t);
      if(value.why)return {state:'blocked',atMs:t,...value};
      const bound=bounds(value,(t1-t0)/2);
      if(bound.ok)return {state:'compatible',margin:bound.margin};
      if(depth===maxDepth)return {state:'inconclusive',why:'precision-cap',spanMs:[t0,t1]};
      const a=certified(t0,t,inspect,bounds,depth+1);
      if(a.state==='blocked')return a;
      const b=certified(t,t1,inspect,bounds,depth+1);
      return b.state==='blocked'?b:a.state==='inconclusive'?a:b.state==='inconclusive'?b:
        {state:'compatible',margin:Math.min(a.margin,b.margin)};
    }

    function walkIntervals(grid,branch) {
      let unresolved,margin=Infinity;
      for(let i=1;i<grid.length;i++) {
        const a=grid[i-1],b=grid[i],r=branch(a,b);
        if(r.state==='blocked')return r;
        if(r.state==='inconclusive')unresolved??=r;
        else margin=Math.min(margin,r.margin);
      }
      return unresolved??{state:'compatible',margin};
    }
    function endpoints(a,b,inspect,bounds) {
      for(const t of [a,b]) {
        const q=inspect(t);
        if(q.why)return {state:'blocked',atMs:t,...q};
      }
      return certified(a,b,inspect,bounds);
    }

    function tiltCheck(path) {
      const inspect=t=>{
        const {rot}=sample(path,t),tilt=Math.acos(clamp(rotate([0,0,1],rot)[2],-1,1))*DEG;
        return tilt>maxTiltDeg+EPS?{why:'prop-tilt',actualDeg:tilt,limitDeg:maxTiltDeg}:{tilt};
      };
      return walkIntervals(path.map(k=>k[0]),(a,b)=>{
        const d=sub(sample(path,b).rot,sample(path,a).rot),rate=(Math.abs(d[0])+Math.abs(d[1]))/(b-a);
        return endpoints(a,b,inspect,({tilt},delta)=>({ok:tilt+rate*delta<=maxTiltDeg+EPS,margin:maxTiltDeg-tilt-rate*delta}));
      });
    }

    function handCheck(path,h,grip) {
      const [min,max]=h.range,pc=Math.cos(h.poleDeg*RAD);
      const inspect=t=>{
        const x=geometry(path,h,grip,t);
        if(x.len<min-EPS||x.len>max+EPS)return {why:'reach',actualM:x.len,rangeM:h.range.slice()};
        if(x.cos>pc+EPS)return {why:'bend-pole',actualDeg:Math.acos(clamp(x.cos,0,1))*DEG,limitDeg:h.poleDeg};
        return x;
      };
      return walkIntervals(partitions(path,h.path),(a,b)=>{
        const d=trajectoryDifference(path,h.path,a,b),speed=(d.rel+norm(grip)*d.ar+norm(h.offset)*d.br)/(b-a),poleRate=d.br/(b-a);
        return endpoints(a,b,inspect,({len,cos},delta)=>{
          // ||(d/||d||)'|| <= ||d'||/min||d||. The cosine product
          // changes by at most that rate plus the rotated pole rate.
          const lo=len-speed*delta,hi=len+speed*delta,m=Math.min(lo-min,max-hi);
          return {ok:m>=-EPS&&lo>0&&cos+(speed/lo+poleRate)*delta<=pc+EPS,margin:m};
        });
      });
    }

    function assignment(reports,allowUnknown) {
      let best;
      function visit(i,used,cost) {
        if(best&&cost>=best.cost)return;
        if(i===reports.length){best={cost,used};return;}
        for(const [rank,r] of reports[i].choices.entries()) {
          if(r.state==='blocked'||r.state==='inconclusive'&&!allowUnknown)continue;
          if(used.every(x=>x.grip!==r.grip&&norm(sub(grips[x.grip],grips[r.grip]))>=minHandGapM-EPS))
            visit(i+1,[...used,r],cost+rank);
        }
      }
      visit(0,[],0);
      return best;
    }

    function summarize(reports) {
      return reports.map(({actor,hand,choices})=>{
        const witness=choices.find(c=>c.state==='blocked')??choices.find(c=>c.state==='inconclusive');
        return {actor,hand,fits:choices.filter(c=>c.state==='compatible').map(c=>c.grip),
          uncertain:choices.filter(c=>c.state==='inconclusive').map(c=>c.grip),
          blocked:choices.filter(c=>c.state==='blocked').map(c=>c.grip),...(witness?{witness}:{})};
      });
    }
    const alternatives=[];
    let picked;
    for(const p of paths) {
      const q=tiltCheck(p.keys);
      const tilt=q.state==='compatible'?{state:q.state,certifiedTiltMarginDeg:q.margin}:q;
      if(tilt.state==='blocked'){alternatives.push({id:p.id,state:'blocked',tilt});continue;}
      const reports=hands.map(h=>({actor:h.actor,hand:h.hand,choices:h.choices.map(g=>({grip:g,...handCheck(p.keys,h,grips[g])}))}));
      const a=assignment(reports,false),possible=a??assignment(reports,true);
      if(!possible){alternatives.push({id:p.id,state:'blocked',why:'no-distinct-assignment',tilt,hands:summarize(reports)});continue;}
      if(!a||tilt.state!=='compatible'){alternatives.push({id:p.id,state:'inconclusive',why:'uncertified-interval',tilt,hands:summarize(reports)});continue;}
      const chosen=a.used.map((x,i)=>({actor:hands[i].actor,hand:hands[i].hand,grip:x.grip,certifiedReachMarginM:x.margin}));
      alternatives.push({id:p.id,state:'compatible',assignment:chosen.map(x=>({...x})),tilt});
      picked??={id:p.id,keys:p.keys,chosen,grips,hands,durationMs};
    }
    if(!picked)return {...flags,state:alternatives.some(x=>x.state==='inconclusive')?'inconclusive':'blocked',
      durationMs,alternatives,intervals};
    const out={...flags,state:'planned',durationMs,picked:picked.id,assignment:picked.chosen.map(x=>({...x})),alternatives,intervals};
    originals.set(out,picked);
    return out;
  }

  function at(p,t) {
    const q=originals.get(p);
    need(q,'use the original successful carryRig.plan in this run');
    need(n(t,0,q.durationMs),'atMs must lie in the authored take');
    const obj=sample(q.keys,t);
    const hands=q.chosen.map((s,i)=>{
      const h=q.hands[i],x=geometry(q.keys,h,q.grips[s.grip],t),dir=unit(x.d),
        [a,b]=h.lengthsM,d=x.len,k=(d*d+a*a-b*b)/(2*d),height=Math.sqrt(Math.max(0,a*a-k*k)),
        side=unit(sub(x.pole,mul(dir,dot(x.pole,dir)))),joint=add(x.root,add(mul(dir,k),mul(side,height)));
      return {actor:s.actor,hand:s.hand,grip:s.grip,root:x.root,joint,tip:x.tip};
    });
    return {...flags,state:'modeled',atMs:t,prop:{pos:obj.pos.slice(),rotDeg:obj.rot.slice()},hands};
  }
  return {globals:{carryRig:{plan,at}}};
}
