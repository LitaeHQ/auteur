// Plan a fictional assembly's exploded view through exact authored box paths.
// No load, fastening, attachment, or real-world assembly claim.
import {axesFromRotation,toWorld} from './spatial.mjs';

const ex=`const box=(min,max)=>({source:"placeholder",box:{min,max}});
const layout={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{base:box([-.8,-.8,0],[.8,.8,1]),top:box([-.3,-.25,0],[.3,.25,.35])},
  props:{plinth:{asset:"base",anchor:"deck",offset:[0,0,0]},
    crown:{asset:"top",anchor:"deck",offset:[0,0,0],on:"plinth"}},
};
const p=breakdown.plan({layout,anchor:"deck",moves:{
  plinth:[{park:[-3,0,0]}],crown:[{park:[3,0,1.3]}]
}});`;
const tags=['exploded assembly','assembly choreography','prop disassembly','moving scenery','stage','assembly order','set layout','proxy playblast'];
export const api=[{
  name:'breakdown.plan',tags,
  sig:'breakdown.plan({layout,anchor,moves,clearanceM=0.03,liftM=0.12,speedMps=1,turnDegSec=60,routeBudget=100,turnBudget=300})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"provided",executed:false,search,steps?,durationS?,fastestProved?,visualConfirmed:null}',
  required:['state','executed','search','visualConfirmed'],
  summary:'Offline. Plan a one-part-at-a-time exploded view of an authored setLayout. Honor modeled support dependencies, clear the support with a vertical-only release, route moved pieces around fixed and already parked pieces, and keep the exact order available for reversible geometric scrubbing. No attachment, physics, live build or visual claim. See docs/assembly-breakdown.md.',
  example:ex+'\nreturn p',
},{
  name:'breakdown.at',tags,
  sig:'breakdown.at(plan,atS,{reverse=false}={})',
  returns:'{state:"predicted",source:"provided",executed:false,atS,reverse,active,boxes,visualConfirmed:null}',
  required:['state','executed','boxes','visualConfirmed'],
  summary:'Offline. Scrub all upright box poses through an original breakdown plan, optionally in reverse for a previsualized assembly. Return proxy boxes for playblast or another geometry tool. No game motion or physical or rendered evidence.',
  example:ex+'\nreturn p.state==="planned"?breakdown.at(p,p.durationS/2):p',
}];
export const checks=[{name:'a supported cosmetic prop is removed first and returns to its exactly authored pose in reverse',
  code:ex+'\nreturn p.state==="planned"&&p.steps[0].part==="crown"&&breakdown.at(p,p.durationS,{reverse:true}).boxes.crown.pos[2]===1'}];

const eps=1e-8;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-cap,cap));
const norm=v=>Math.hypot(...v);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const yaw=v=>(v%360+360)%360;
const round=n=>Math.round(n*1e8)/1e8||0;
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'One upright supplied box moves at a time; other supplied obstacles stay fixed or at their chosen parks.',
  'A declared top support permits only one exactly upward geometric release (reverse is exactly downward contact). This is not mechanical attachment or load analysis.',
  'No physics, terrain support, seams, fasteners, game operation, or visual verification.',
];

export function install({globals,GtaError}) {
  const proofs=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('assembly breakdown: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function plan(input) {
    fields(input,['layout','anchor','moves','clearanceM','liftM','speedMps','turnDegSec','routeBudget','turnBudget'],'spec');
    const {layout,anchor,moves,clearanceM=.03,liftM=.12,speedMps=1,turnDegSec=60,routeBudget=100,turnBudget=300}=input;
    need(number(clearanceM,.001,.3)&&number(liftM,Math.max(clearanceM+.005,.015),3)&&
      number(speedMps,.05,30)&&number(turnDegSec,1,720)&&Number.isSafeInteger(routeBudget)&&number(routeBudget,1,240)&&
      Number.isSafeInteger(turnBudget)&&number(turnBudget,1,1200),'invalid clearance, release height, rates or search budgets');
    const data=globals.setLayout.plan(layout);
    const search={routes:0,routeBudget,turnBudget,wins:0,pruned:0,unresolvedRoutes:0,readyParts:[],completed:true};
    const out=(state,extra)=>({...scope(),state,search,limits:limits(),...extra});
    if(!data.ok) return out('blocked',{blocked:{reason:'initial-layout',conflicts:data.conflicts}});
    need(obj(moves)&&Object.keys(moves).length>=1&&Object.keys(moves).length<=6&&
      Object.keys(moves).every(id=>Object.hasOwn(data.marks,id)),'choose 1–6 named layout props to move');
    const ids=Object.keys(moves), parts=Object.keys(data.marks);
    need(parts.length+(Object.keys(layout.keepOut??{}).length)<=17&&parts.length<=12,
      'choose at most 12 scenery boxes and 16 obstacles per moving part');
    need(typeof anchor==='string'&&Object.hasOwn(data.anchors,anchor),'choose a named layout anchor for route offsets');
    const f=data.anchors[anchor], base={pos:f.pos,...axesFromRotation([0,0,f.yawDeg])};
    const supportedBy={};
    const posed=Object.fromEntries(parts.map(id=>{
      const m=data.marks[id], {min,max}=m.box;
      need(vector(min,50)&&vector(max,50)&&min.every((n,i)=>max[i]-n>=.001),'layout box exceeds maneuver bounds for '+id);
      supportedBy[id]=m.on??null;
      return [id,{min:[...min],max:[...max],pos:[...m.pos],heading:m.headingDeg}];
    }));
    const fixedKeep=Object.entries(layout.keepOut??{}).map(([id,k])=>{
      const f=k.anchor===undefined?null:data.anchors[k.anchor], rot=k.yawDeg??0;
      const pos=f?toWorld({pos:f.pos,...axesFromRotation([0,0,f.yawDeg])},k.offset):k.pos;
      need(vector(pos,100000)&&vector(k.box.min,50)&&vector(k.box.max,50),'keep-out exceeds maneuver bounds for '+id);
      return {id,isPart:false,pos:[...pos],heading:yaw(rot+(f?.yawDeg??0)),min:[...k.box.min],max:[...k.box.max]};
    });
    const selections={};
    for(const id of ids) {
      need(Array.isArray(moves[id])&&moves[id].length>=1&&moves[id].length<=3,'choose 1–3 park routes per moved prop');
      selections[id]=[...moves[id]].map((m,index)=>{
        fields(m,['park','parkYawDeg','via','yawsDeg'],'route '+id);
        const {park,parkYawDeg,via=[],yawsDeg}=m;
        need(vector(park,180)&&(parkYawDeg===undefined||number(parkYawDeg,-360,360))&&
          Array.isArray(via)&&via.length<=4&&[...via].every(v=>vector(v,180)),'need a park and up to four local via marks');
        const a=posed[id], parkPos=toWorld(base,park), heading=parkYawDeg===undefined?a.heading:yaw(parkYawDeg+f.yawDeg);
        need(vector(parkPos,100000),'park is outside world coordinate bounds');
        const start=supportedBy[id]?[a.pos[0],a.pos[1],a.pos[2]+liftM]:a.pos;
        need(vector(start,100000),'released pose is outside the maneuver range');
        need(yawsDeg===undefined||Array.isArray(yawsDeg)&&yawsDeg.length<=6&&[...yawsDeg].every(y=>number(y,-360,360))
          &&new Set(yawsDeg.map(yaw)).size===yawsDeg.length,'supply up to six additional distinct stage-relative turn headings');
        const turns=yawsDeg===undefined?[90,180,270].map(y=>yaw(a.heading+y)):yawsDeg.map(y=>yaw(y+f.yawDeg));
        const path=[...via.map(v=>toWorld(base,v)),parkPos];
        need(path.every((v,i)=>vector(v,100000)&&vector(sub(v,start),250)&&
          number(norm(sub(v,i?path[i-1]:start)),.011,250)),'route marks must stay in maneuver range with distinct consecutive positions');
        return {index,path,turns,park:{...a,pos:parkPos,heading}};
      });
    }
    const children=Object.fromEntries(parts.map(k=>[k,parts.filter(id=>supportedBy[id]===k)]));
    for(const [id,p] of Object.entries(supportedBy)) if(p) {
      const child=posed[id], parent=posed[p];
      need(Math.abs(child.pos[2]+child.min[2]-parent.pos[2]-parent.max[2])<1e-6,
        'unconfirmed top support while planning '+id);
    }

    // The part starting on a support lifts vertically with fixed yaw.
    // The support is omitted only in that one monotonic-release check.
    // Every other solid remains checked while lifting, and the support
    // returns to the obstacle set for all subsequent maneuvers.
    const rejected=[];
    function remember(id,option,why,extra={}) {
      if(rejected.length<8) rejected.push({part:id,option,reason:why,...extra});
    }
    function route(id,choice,parks) {
      const start=posed[id], support=supportedBy[id];
      const other=parts.filter(n=>n!==id).map(n=>({id:n,isPart:true,...(parks[n]?.park??posed[n])}));
      other.push(...fixedKeep);
      function test(x,chain,head,exclude=null) {
        const obs=other.filter(o=>!(o.isPart&&o.id===exclude));
        const obstacles=Object.fromEntries(obs.map((o,i)=>['ob'+i,{space:'world',pos:o.pos,
          yawDeg:o.heading,box:{min:o.min,max:o.max}}]));
        const marks={start:{at:[0,0,0]}}, links=[];
        let last='start';
        for(const [i,p] of chain.entries()){
          const key='way'+i;
          marks[key]={at:sub(p,x)};
          links.push([last,key]);
          last=key;
        }
        const origins=[...new Set([yaw(start.heading),yaw(head),...(exclude===null?choice.turns:[])])];
        const args={anchor:{origin:x},prop:{min:start.min,max:start.max},marks,links,yaws:origins,
          start:{mark:'start',yawDeg:yaw(start.heading)},end:{mark:last,yawDeg:yaw(head)},
          obstacles,clearanceM,speedMps,turnDegSec,turnBudget};
        const verified=globals.maneuver.plan(args);
        return {verified,obstacles:obs};
      }
      function inspect(why,trial) {
        const p=trial.verified;
        if(p.state==='unresolved'||p.state==='planned'&&!p.fastestProved) search.unresolvedRoutes++;
        const blocker=p.blocked?.obstacle??p.search.witnesses?.[0]?.obstacle??p.search.firstOccupied?.obstacle;
        const hit=typeof blocker==='string'&&/^ob\d+$/.test(blocker)?trial.obstacles[+blocker.slice(2)]:null;
        if(p.state!=='planned') remember(id,choice.index,why,{stage:p.state,detail:p.blocked?.reason??null,
          obstacle:hit?.id??null,obstacleType:hit?(hit.isPart?'scenery':'keep-out'):null});
        return p;
      }
      let lift=null, prepared=start.pos;
      if(support&&!parks[support]) {
        prepared=[start.pos[0],start.pos[1],start.pos[2]+liftM];
        lift=inspect('support-release',test(start.pos,[prepared],start.heading,support));
        if(lift.state!=='planned') return null;
      }
      const main=inspect('travel',test(prepared,choice.path,choice.park.heading));
      if(main.state!=='planned') return null;
      return {id,choice,lift,main,total:(lift?.durationS??0)+main.durationS};
    }
    const minimum=new Map(), parks={};
    let best=null, halted=false;
    const externalChildren=Object.fromEntries(ids.map(id=>[id,children[id].filter(c=>!ids.includes(c))]));
    for(const [id,live] of Object.entries(externalChildren)) if(live.length>0)
      remember(id,null,'unmoved-supported-child',{children:live});
    search.readyParts=ids.filter(id=>children[id].length===0);

    function visit(cost,chosen) {
      if(best&&cost>=best.total-eps){search.pruned++;return;}
      if(chosen.length===ids.length){search.wins++;best={total:cost,chosen:[...chosen]};return;}
      const key=ids.map(id=>parks[id]?.index??'-').join(':');
      if(minimum.has(key)&&cost>=minimum.get(key)-eps){search.pruned++;return;}
      minimum.set(key,cost);
      for(const id of ids) {
        if(parks[id]||children[id].some(c=>!parks[c])) continue;
        for(const choice of selections[id]) {
          if(search.routes>=routeBudget){search.completed=false;halted=true;return;}
          search.routes++;
          const p=route(id,choice,parks);
          if(!p) continue;
          parks[id]=choice;chosen.push(p);
          visit(cost+p.total,chosen);
          chosen.pop();delete parks[id];
          if(halted) return;
        }
      }
    }
    visit(0,[]);
    if(!best) {
      const unresolved=!search.completed||search.unresolvedRoutes>0;
      return out(unresolved?'unresolved':'blocked',{blocked:{reason:!search.completed?'search-budget':
        unresolved?'maneuver-unresolved':'no-complete-breakdown',examples:rejected}});
    }
    let clock=0;
    const steps=best.chosen.map(s=>{
      const fromS=clock;clock+=s.total;
      return {...s,fromS,toS:clock};
    });
    const report=out('planned',{durationS:round(clock),fastestProved:search.completed&&!search.unresolvedRoutes,
      steps:steps.map(s=>({part:s.id,option:s.choice.index,fromS:round(s.fromS),toS:round(s.toS),
        releaseS:s.lift?.durationS??null,park:{pos:s.choice.park.pos.map(round),yawDeg:s.choice.park.heading}})),
      ...(rejected.length?{examples:rejected}:{}),
    });
    proofs.set(report,{posed,steps,clock});
    return report;
  }

  function at(receipt,atS,options={}) {
    const m=proofs.get(receipt);
    need(m,'use the original planned breakdown in this script');
    fields(options,['reverse'],'scrub settings');
    const {reverse=false}=options;
    const end=round(m.clock);
    need(typeof reverse==='boolean'&&number(atS,0,end),'scrub time is outside the planned span');
    const parameter=atS===end?m.clock:atS, t=reverse?m.clock-parameter:parameter;
    const boxes=Object.fromEntries(Object.entries(m.posed).map(([id,p])=>[id,{min:[...p.min],max:[...p.max],
      pos:p.pos.map(round),rotDeg:[0,0,p.heading]}]));
    let active=null,phase=null;
    for(const step of m.steps) {
      const box=boxes[step.id];
      if(t>=step.toS-eps) {
        box.pos=step.choice.park.pos.map(round);
        box.rotDeg[2]=step.choice.park.heading;
        continue;
      }
      if(t>=step.fromS) {
        const dt=t-step.fromS, release=step.lift?.durationS??0;
        const lifted=step.lift!==null&&dt<release;
        const path=lifted?step.lift:step.main;
        const now=lifted?dt:dt-release;
        const pose=globals.maneuver.at(path,Math.min(path.durationS,Math.max(0,now))).prop;
        box.pos=pose.pos;box.rotDeg=pose.rotDeg;
        active=step.id;
        phase=lifted?(reverse?'support-contact':'support-release'):'travel';
      }
      break;
    }
    return {...scope(),state:'predicted',atS,reverse,active,phase,boxes};
  }
  return {globals:{breakdown:{plan,at}}};
}
