// Route one look-at camera in caller-supplied geometry. A path through an
// authored proxy set is not clearance or visibility in the running game.
import {axesFromRotation,obbCorners,toLocal,toWorld} from './spatial.mjs';

const ex='const subject={min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[0,8,2],rot:[0,0,0]}}; '+
  'const barrier={min:[-1,-1,-1],max:[1,1,1],frame:{pos:[0,-4,2],rot:[0,0,0]}}; '+
  'const shot=camRoute.plan({start:[-5,-4,2],end:[5,-4,2],aim:[0,8,2],boxes:{subject},blockers:[barrier],heights:[2]}); ';
export const api=[{
  name:'camRoute.plan',
  sig:'camRoute.plan({start,end,aim,boxes,blockers=[],via=[],heights?,sightPoints?,lenses?,radiusM?,standOffM?,speedMps?,maxTurnDegSec?,maxDurationS?,fps?,aspect?,margin?,minHeight?,maxHeight?,edgeBudget?})',
  returns:'{state,source:"supplied",sequence?,route?,direct,nodes,edges,executed:false,visibility:null,worldClearance:null}',
  required:['state','direct','executed','visibility','worldClearance'],
  tags:['camera route','dolly detour','occlusion probe','watch points','keep-out','world proxy','camera composition'],
  summary:'Offline. Route an aimed camera from start to end around supplied upright oriented boxes. Try authored via points and offset blocker corners at explicit heights. Check each whole travel segment, swept lines to fixed sight points, and sampled framing at a single lens. Return a reviewed linear camera draft or a bounded reason. Camera-only geometry: no map, clearance, visible mesh, path execution or permission. See docs/camera-route.md.',
  example:ex+'return shot',
},{
  name:'camRoute.frame',sig:'camRoute.frame(shot,at)',
  returns:'{state,at,view,subjects?,executed:false,visibility:null}',
  required:['state','executed','visibility'],
  tags:['camera route','dolly scrub','detour','framing'],
  summary:'Offline. Scrub a planned original camRoute result through dolly.frame in the same script. Returns predicted look-at pose and unclipped static subject boxes at that second, never game state or pixels.',
  example:ex+'return camRoute.frame(shot,1)',
}];

const deg=180/Math.PI,eps=1e-8, maxCoord=1e5;
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&number(n,a,b);
const vec=(x,lim=maxCoord)=>Array.isArray(x)&&x.length===3&&Array.from(x).every(v=>number(v,-lim,lim));
const nameOf=n=>typeof n==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(n)&&!(n in Object.prototype);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const norm=p=>Math.hypot(...p);
const unit=(n)=>Math.min(1,Math.max(0,n));
const clean=n=>+n.toFixed(5);
const common={source:'supplied',executed:false,visibility:null,worldClearance:null,semanticVerdict:null};
const limits='Authored boxes and generated/provided waypoints only. Exact segment and declared sight fan exclusions, sampled box framing. No continuous image, visibility, camera lease, world clearance or smoothing proof.';
const nearest=(a,b)=>{
  const d=sub(b,a), n=dot(d,d);
  return n>0?unit(-dot(a,d)/n):0;
};

function segmentHit(a,b,block,radius) {
  const x=toLocal(block.frame,a),y=toLocal(block.frame,b);
  let lo=0, hi=1;
  for(let i=0;i<3;i++){
    const d=y[i]-x[i], l=block.min[i]-radius-eps, h=block.max[i]+radius+eps;
    if(Math.abs(d)<1e-12){if(x[i]<l||x[i]>h)return null;continue;}
    const r=(l-x[i])/d,s=(h-x[i])/d;
    lo=Math.max(lo,Math.min(r,s));hi=Math.min(hi,Math.max(r,s));
    if(lo>hi)return null;
  }
  return lo;
}
// The union of sight segments from a linear camera move to one fixed point
// is a triangle, even if it degenerates to a line. Clip it by all six OBB planes.
function fanHit(a,b,p,block) {
  let poly=[a,b,p].map(q=>toLocal(block.frame,q));
  for(let i=0;i<3;i++)for(const [v,side] of [[block.min[i]-eps,1],[block.max[i]+eps,-1]]) {
    if(!poly.length)return false;
    const prev=poly;poly=[];
    let x=prev.at(-1),d=(x[i]-v)*side;
    for(const y of prev) {
      const e=(y[i]-v)*side;
      if((d>=0)!==(e>=0))poly.push(mix(x,y,d/(d-e)));
      if(e>=0)poly.push(y);
      x=y;d=e;
    }
  }
  return poly.length>0;
}

function projection(pos,model) {
  const [x,y,z]=sub(model.aim,pos),h=Math.hypot(x,y);
  if(h<.05)return {reason:'vertical-or-coincident-aim'};
  const camera={pos,...axesFromRotation([deg*Math.atan2(z,h),0,deg*Math.atan2(-x,y)])};
  let min=10,max=130,tightRole=null,smallRole=null;
  for(const {role,corners} of model.cast){
    let u=0,v=0,t=Infinity,b=-Infinity;
    for(const p of corners) {
      const [x1,y1,z1]=toLocal(camera,p);
      if(y1<.05)return {reason:'subject-behind-near-plane',role};
      const h1=x1/(2*y1*model.aspect),v1=z1/(2*y1);
      u=Math.max(u,Math.abs(h1));v=Math.max(v,Math.abs(v1));t=Math.min(t,v1);b=Math.max(b,v1);
    }
    const a=2*deg*Math.atan(Math.max(Math.max(u,v)/(.5-model.margin),(b-t)/model.maxHeight));
    const q=model.minHeight?2*deg*Math.atan((b-t)/model.minHeight):130;
    if(a>min){min=a;tightRole=role;}
    if(q<max){max=q;smallRole=role;}
  }
  return {min,max,tightRole,smallRole};
}
const lensFit=(p,f)=>!p.reason&&f>=p.min-eps&&f<=p.max+eps;
const issue=(p,f)=>p.reason?p:{reason:f<p.min?'lens-too-tight':'subject-too-small',
  role:f<p.min?p.tightRole:p.smallRole,fov:f,boundFov:clean(f<p.min?p.min:p.max)};
function angleBound(a,b,target) {
  const A=sub(target,a), B=sub(target,b), da=sub(B,A);
  const a2=A.slice(0,2),b2=B.slice(0,2),h=norm(mix(a2,b2,nearest(a2,b2)));
  if(h<.05)return null;
  const r=norm(mix(A,B,nearest(A,B)));
  // yaw derivative numerator is constant along a line. The gradient
  // magnitude for pitch is 1/r. Bounds hold for the full edge.
  const yaw=Math.abs(A[0]*da[1]-A[1]*da[0])/(h*h), pitch=norm(da)/r;
  return deg*Math.hypot(yaw,pitch);
}

export function install({globals,GtaError}) {
  const receipts=new WeakMap();
  const fail=why=>{throw new GtaError('camRoute: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  const shape=(obj,keys,label)=>need(object(obj)&&Object.keys(obj).every(k=>keys.includes(k)),'invalid '+label+' fields');
  function box(b,block=false) {
    shape(b,['min','max','frame'],'box');shape(b.frame,['pos','rot'],'box frame');
    need(vec(b.min,1000)&&vec(b.max,1000)&&b.min.every((x,i)=>x<b.max[i])&&vec(b.frame.pos)&&vec(b.frame.rot,360),
      'expected local min/max and a world order-2 box frame');
    if(block)need(Math.abs(b.frame.rot[0])<eps&&Math.abs(b.frame.rot[1])<eps,'route blockers must be upright; give yaw only');
    const frame={pos:[...b.frame.pos],...axesFromRotation(b.frame.rot)};
    return {min:[...b.min],max:[...b.max],frame};
  }
  function plan(input) {
    shape(input,['start','end','aim','boxes','blockers','via','heights','sightPoints','lenses','radiusM','standOffM','speedMps',
      'maxTurnDegSec','maxDurationS','fps','aspect','margin','minHeight','maxHeight','edgeBudget'],'plan');
    const {start,end,aim,boxes,blockers=[],via=[],heights=[start?.[2]],sightPoints=[aim],lenses=[40,50,60],
      radiusM=.25,standOffM=.25,speedMps=3,maxTurnDegSec=80,maxDurationS=25,
      fps=16,aspect=16/9,margin=.05,minHeight=.08,maxHeight=.88,edgeBudget=90000}=input;
    need(vec(start)&&vec(end)&&vec(aim)&&norm(sub(start,end))>=.05,'give separate start/end and fixed aim in world metres');
    need(Array.isArray(blockers)&&int(blockers.length,0,4)&&Array.isArray(via)&&int(via.length,0,8)&&Array.from(via).every(x=>vec(x)),
      'supply at most 4 upright blockers and 8 explicit via points');
    need(Array.isArray(heights)&&int(heights.length,1,3)&&Array.from(heights).every(n=>number(n,-maxCoord,maxCoord)),
      'give 1–3 permitted elevations for generated corner waypoints');
    need(Array.isArray(sightPoints)&&int(sightPoints.length,1,5)&&Array.from(sightPoints).every(x=>vec(x)),
      'give 1–5 declared points for swept view checks');
    need(Array.isArray(lenses)&&int(lenses.length,1,5)&&Array.from(lenses).every(f=>number(f,10,130))&&new Set(lenses).size===lenses.length,
      'choose 1–5 distinct fixed vertical FOV candidates');
    need(number(radiusM,0,5)&&number(standOffM,.05,5)&&number(speedMps,.1,30)&&number(maxTurnDegSec,1,360)&&
      number(maxDurationS,.2,30)&&int(fps,4,30)&&number(aspect,.4,4)&&number(margin,0,.4)&&
      number(minHeight,0,1)&&number(maxHeight,.001,1)&&minHeight<=maxHeight&&int(edgeBudget,100,150000),
      'invalid path, framing, speed or graph budget');
    const roles=object(boxes)?Object.keys(boxes):[];
    need(int(roles.length,1,4)&&roles.every(nameOf),'supply 1–4 named stationary boxes');
    const cast=roles.map(role=>{
      const b=box(boxes[role]);return {role,corners:obbCorners(b.frame,b.min,b.max)};
    });
    const blocks=Array.from(blockers,b=>box(b,true));
    const model={aim:[...aim],cast,aspect,margin,minHeight,maxHeight};
    const nodes=[{pos:[...start],kind:'start'},{pos:[...end],kind:'end'}];
    function add(p,kind,blocker=null) {
      if(!vec(p)||nodes.some(x=>norm(sub(x.pos,p))<.005))return;
      nodes.push({pos:[...p],kind,...(blocker===null?{}:{blocker})});
    }
    for(const p of via)add(p,'via');
    const offset=radiusM+standOffM;
    for(const [i,b] of blocks.entries())for(const z of heights)
      for(const x of [b.min[0]-offset,b.max[0]+offset])for(const y of [b.min[1]-offset,b.max[1]+offset]){
        const p=toWorld(b.frame,[x,y,0]);p[2]=z;add(p,'corner',i);
      }
    const stats={tested:0,fit:0,samples:0,rejected:{}};
    const graph=nodes.map(()=>[]), selectedPose=nodes.map(n=>projection(n.pos,model));
    const seen=new Set(), absent=[];
    let direct=null,budgetHit=false;
    const rej=(i,j,detail)=>{
      stats.rejected[detail.reason]=(stats.rejected[detail.reason]??0)+1;
      if(i===0&&j===1)direct={state:'blocked',...detail};
    };
    function test(i,j) {
      const a=nodes[i].pos,b=nodes[j].pos;
      stats.tested++;
      const length=norm(sub(a,b));
      for(const [index,obstacle] of blocks.entries()){
        const hit=segmentHit(a,b,obstacle,radiusM);
        if(hit!==null){rej(i,j,{reason:'camera-path-blocker',blocker:index,fraction:clean(hit)});return;}
        const sightPoint=sightPoints.findIndex(p=>fanHit(a,b,p,obstacle));
        if(sightPoint>=0){rej(i,j,{reason:'sight-fan-blocker',blocker:index,sightPoint});return;}
      }
      const rate=angleBound(a,b,aim);
      if(rate===null){rej(i,j,{reason:'vertical-or-coincident-aim'});return;}
      const duration=Math.max(.15,length/speedMps,rate/maxTurnDegSec);
      if(duration>maxDurationS+eps){rej(i,j,{reason:'edge-exceeds-shot-time',seconds:clean(duration)});return;}
      let fit=lenses.filter(f=>lensFit(selectedPose[i],f)&&lensFit(selectedPose[j],f));
      if(!fit.length) {
        const problem=selectedPose[i].reason?selectedPose[i]:selectedPose[j].reason?selectedPose[j]:
          issue(selectedPose[lensFit(selectedPose[i],lenses[0])?j:i],lenses[0]);
        rej(i,j,{...problem,where:'endpoint'});return;
      }
      const n=Math.max(4,2*Math.ceil(duration*fps/2));
      if(stats.samples+n-1>edgeBudget){budgetHit=true;rej(i,j,{reason:'edge-sample-budget'});return;}
      for(let k=1;k<n;k++){
        stats.samples++;
        const p=projection(mix(a,b,k/n),model);
        const ok=fit.filter(f=>lensFit(p,f));
        if(!ok.length){rej(i,j,{...issue(p,fit[0]),fraction:clean(k/n)});return;}
        fit=ok;
      }
      stats.fit++;
      const e={duration,length,fit,n};
      graph[i].push({...e,to:j}); graph[j].push({...e,to:i});
      if(i===0&&j===1)direct={state:'sampled',lenses:fit,seconds:clean(duration)};
    }

    // Test the obvious path before considering detours. Then build a bounded
    // undirected waypoint graph; a camera segment's geometry is symmetric.
    test(0,1);
    for(let i=0;i<nodes.length&&!budgetHit;i++)for(let j=i+1;j<nodes.length&&!budgetHit;j++){
      if(i!==0||j!==1)test(i,j);
    }
    const head={...common,direct,nodes:nodes.length,edges:stats,budgetHit,limits};
    // Bounded-key dynamic programming, rather than picking the prettiest near corner.
    // The local route directions may change abruptly at a waypoint; no spline is inferred.
    function pick(fov) {
      let row=nodes.map((_,i)=>i===0?{node:0,time:0,previous:null,edge:null}:null);
      let winner=null;
      for(let step=1;step<=11;step++){
        const next=nodes.map(()=>null);
        for(const v of row)if(v&&v.node!==1)for(const e of graph[v.node]) {
          const key=[Math.min(v.node,e.to),Math.max(v.node,e.to),fov].join(':');
          if(e.to===0||!e.fit.includes(fov)||seen.has(key))continue;
          const time=v.time+e.duration;
          if(time>maxDurationS+eps)continue;
          if(!next[e.to]||time<next[e.to].time-eps)
            next[e.to]={node:e.to,time,previous:v,edge:e};
        }
        if(next[1]&&(!winner||next[1].time<winner.time-eps))winner=next[1];
        row=next;
      }
      if(!winner)return null;
      const path=[];for(let p=winner;p;p=p.previous)path.unshift(p);
      return {path,time:winner.time,fov};
    }
    for(let t=0;t<6;t++){
      const candidates=lenses.map(pick).filter(Boolean).sort((a,b)=>a.time-b.time||a.path.length-b.path.length);
      if(!candidates.length)break;
      const p=candidates[0];
      const keys=p.path.map(n=>({at:n.time,pos:nodes[n.node].pos,target:model.aim,fov:p.fov,ease:'linear'}));
      // Re-run the exact increasing timeline key differences through dolly's own
      // validated sampler. It also clips the actual pinned lens, not just intervals.
      const lens=globals.dolly.plan({boxes,keys,spline:false,fps,aspect,margin,minHeight,maxHeight,maxSpeedMps:speedMps+eps,
        maxTurnDegSec:maxTurnDegSec+eps,maxZoomDegSec:0});
      if(lens.state==='planned') {
        const out={...head,state:'planned',sequence:lens.sequence,route:p.path.map(x=>({...nodes[x.node],at:x.time})),
          fov:p.fov,sampledFrames:lens.samples,travelM:clean(p.path.slice(1).reduce((n,x)=>n+x.edge.length,0)),
          declaredSightPoints:sightPoints.length,finalChecks:absent};
        receipts.set(out,lens);return out;
      }
      const i=lens.blocked?.segment;
      absent.push({reason:lens.blocked?.reason??'final-dolly-refusal',at:lens.blocked?.at??null,fov:p.fov});
      if(!int(i,0,p.path.length-2))break;
      const a=p.path[i].node,b=p.path[i+1].node;
      seen.add([Math.min(a,b),Math.max(a,b),p.fov].join(':'));
    }
    return {...head,state:'blocked',reason:budgetHit?'edge-budget-incomplete':
      absent.length?'final-timeline-rejected':'no-route-in-tested-waypoint-graph',finalChecks:absent};
  }
  function frame(shot,at) {
    const p=receipts.get(shot);
    need(p,'use an original planned camRoute report from this script');
    return globals.dolly.frame(p,at);
  }
  return {globals:{camRoute:{plan,frame}}};
}
export const checks=[{name:'detour around a supplied prop without moving a camera',
  code:ex+'return shot.state==="planned" && shot.route.length>2 && shot.direct.state==="blocked" && !shot.executed && camRoute.frame(shot,1).visibility===null'}];
