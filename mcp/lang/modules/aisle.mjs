// A passage for a rectangular envelope of CONSTANT heading. All numbers are
// supplied. No pathfinding request, world query, movement or spawn happens.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['aisle','passage','cart','floor','route','set layout','obstacles','clearance','offline'];
const sample='const s={anchors:{deck:{pos:[10,20,3],yawDeg:30}},assets:{rack:{source:"placeholder",box:{min:[-.25,-1.5,0],max:[.25,1.5,2]}}},props:{rack:{asset:"rack",anchor:"deck",offset:[0,0,0]}}}; const travel={anchor:"deck",floor:{min:[-4,-2],max:[4,2]},from:[-3,0],to:[3,0],widthM:.8,lengthM:.6,heightM:1.9}; ';
export const api=[
  {name:'aisle.plan',sig:'aisle.plan(layout,{anchor,floor:{min,max},from,to,widthM,lengthM,heightM,marginM=0.1})',tags,
    returns:'{ok,state,path,worldPath,distanceM,straightThrough,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: route a fixed-heading rectangular cart or cast envelope through a supplied setLayout. XY points in anchor metres on a flat stage. Check the whole swept footprint along every leg against scaled props, keep-outs and floor edges, not just waypoints. No movement or physical walkability verdict. See docs/aisle.md.',
    example:sample+'return aisle.plan(s,travel)'},
  {name:'aisle.check',sig:'aisle.check(layout,travel,path)',tags,
    returns:'{ok,state,failure,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: recheck an authored or previously planned XY polyline against a supplied setLayout and aisle.plan travel constraints. First failing leg with obstacle and clipped interval if present. No evidence of actual traversal.',
    example:sample+'return aisle.check(s,travel,[travel.from,travel.to])'},
  {name:'aisle.refit',sig:'aisle.refit(layout,travel,alternatives)',tags,
    returns:'{ok,state,spec,route,choice,moves,attempts,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: recover a blocked passage by trying 1–8 allowed scenery changes in ascending total root displacement. Each alternative maps one to four prop roots to anchor-local [dx,dy] offsets. Supported descendants co-move across frames. Recheck full layout, moved footprints and passage. Returns a plain setLayout spec, never a build or a motion plan for those edits.',
    example:sample+'return aisle.refit(s,travel,[{rack:[0,.3]},{rack:[0,.45]}])'},
];

const rad=Math.PI/180, PAD=1e-5, EPS=1e-8, maxPoints=96;
const supplied={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const xy=(p,a)=>[p[0]*Math.cos(a)-p[1]*Math.sin(a),p[0]*Math.sin(a)+p[1]*Math.cos(a)];
const plus=(p,q)=>[p[0]+q[0],p[1]+q[1]];
const diff=(p,q)=>[p[0]-q[0],p[1]-q[1]];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const corners=([x0,y0],[x1,y1])=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
const inside=([x,y],{min,max})=>x>=min[0]-EPS&&x<=max[0]+EPS&&y>=min[1]-EPS&&y<=max[1]+EPS;
const dict=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const finite=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;

// The hull of all corner sums gives detour vertices of the Minkowski
// difference (the moving rectangle is centrally symmetric). Segment checks
// use the separating axes independently, never just edges of this hull.
function hull(points) {
  function chain(ps) {
    const out=[];
    for (const p of ps) {
      while(out.length>=2) {
        const a=out.at(-2),b=out.at(-1);
        if ((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0])) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0,-1);
  }
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return chain(points).concat(chain(points.reverse()));
}

function obstacle(id,base,angle,half) {
  const axes=[[1,0],[0,1],xy([1,0],angle),xy([0,1],angle)];
  const slabs=axes.map(axis=>{
    const proj=base.map(p=>dot(p,axis));
    const r=half[0]*Math.abs(axis[0])+half[1]*Math.abs(axis[1]);
    // Allow contact at planning vertices, well inside the numerical guard.
    return {axis,lo:Math.min(...proj)-r+EPS,hi:Math.max(...proj)+r-EPS};
  });
  const offsets=corners([-half[0],-half[1]],half);
  return {id,slabs,vertices:hull(base.flatMap(p=>offsets.map(q=>plus(p,q))))};
}

// Open intersection of the path with the forbidden centre region. Returns
// a fractional interval on the segment, including a stationary interior hit.
function crossing(a,b,{slabs}) {
  let enter=0,leave=1;
  for (const {axis,lo,hi} of slabs) {
    const x=dot(a,axis), y=dot(b,axis);
    if ((x<=lo&&y<=lo)||(x>=hi&&y>=hi)) return null;
    if (x===y) continue;
    const t0=(lo-x)/(y-x),t1=(hi-x)/(y-x);
    enter=Math.max(enter,Math.min(t0,t1));
    leave=Math.min(leave,Math.max(t0,t1));
    if (enter>=leave) return null;
  }
  return [enter,leave];
}
function first(blockers,a,b) {
  let best=null;
  for (const box of blockers) {
    const span=crossing(a,b,box);
    if (span&&(!best||span[0]<best.span[0])) best={kind:'obstacle',obstacle:box.id,span};
  }
  return best;
}

// Dijkstra over visible vertices, including floor corners and exact endpoints.
// This is a bounded candidate search, not a proof of disconnection.
function detour({from,to,bounds,blockers}) {
  const pts=[from,to];
  for (const point of [...corners(bounds.min,bounds.max),...blockers.flatMap(b=>b.vertices)]) {
    if (inside(point,bounds)&&!first(blockers,point,point)&&!pts.some(p=>dist(p,point)<EPS)) pts.push(point);
  }
  const done=pts.map(()=>false),cost=pts.map(()=>Infinity),prev=[];
  cost[0]=0;
  for (;;) {
    let v=-1;
    for (let i=0;i<pts.length;i++) if (!done[i]&&cost[i]<(v<0?Infinity:cost[v])) v=i;
    if (v===-1) return null;
    if (v===1) {
      const path=[];
      for (let i=v;i!==undefined;i=prev[i]) path.push(pts[i]);
      return path.reverse();
    }
    done[v]=true;
    for (let i=0;i<pts.length;i++) {
      if (done[i]) continue;
      const c=cost[v]+dist(pts[v],pts[i]);
      if (c>=cost[i]||blockers.some(b=>crossing(pts[v],pts[i],b))) continue;
      cost[i]=c;
      prev[i]=v;
    }
  }
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(v,msg)=>{if(!v) throw new GtaError('aisle: '+msg);};
  function fields(o,keys,what) {
    need(dict(o)&&Object.keys(o).every(k=>keys.includes(k)),what+' has unknown fields or is not an object');
  }
  function point(p,what,max=500) {
    need(Array.isArray(p)&&p.length===2&&[...p].every(n=>finite(n,-max,max)),what+' needs finite [x,y] metres within ±'+max);
    return [...p];
  }
  function parse(t) {
    fields(t,['anchor','floor','from','to','widthM','lengthM','heightM','marginM'],'travel');
    fields(t.floor,['min','max'],'floor');
    const min=point(t.floor.min,'floor.min'),max=point(t.floor.max,'floor.max');
    need(min.every((v,i)=>max[i]>v),'floor needs increasing dimensions');
    need(typeof t.anchor==='string','choose a layout anchor');
    const {widthM,lengthM,heightM,marginM=.1}=t;
    need([widthM,lengthM,heightM].every(n=>finite(n,.01,50)),'widthM, lengthM, heightM must be 0.01–50');
    need(finite(marginM,0,10),'marginM must be 0–10');
    const half=[widthM/2+marginM+PAD,lengthM/2+marginM+PAD];
    return {anchor:t.anchor,floor:{min,max},from:point(t.from,'from'),to:point(t.to,'to'),
      bounds:{min:plus(min,half),max:diff(max,half)},half,top:heightM+marginM+PAD};
  }

  function stage(spec,t,moved=[]) {
    const layout=setLayout.plan(spec);
    need(Object.hasOwn(layout.anchors,t.anchor),'unknown travel anchor '+t.anchor);
    const origin=layout.anchors[t.anchor], yaw=origin.yawDeg*rad;
    const blockers=[],outside=[];
    function add(id,pos,heading,box,mustFit=false) {
      const angle=heading*rad-yaw;
      const local=xy(diff(pos,origin.pos),-yaw);
      const base=corners(box.min,box.max).map(p=>plus(local,xy(p,angle)));
      if (mustFit&&base.some(p=>!inside(p,t.floor))) outside.push(id);
      const z=pos[2]-origin.pos[2];
      if (z+box.max[2]<=0 || z+box.min[2]>=t.top) return;
      blockers.push(obstacle(id,base,angle,t.half));
    }
    for (const [k,p] of Object.entries(layout.marks))
      add('prop:'+k,p.pos,p.headingDeg,p.box,moved.includes(k));
    for (const [k,p] of Object.entries(spec.keepOut??{})) {
      const a=p.anchor===undefined?null:layout.anchors[p.anchor];
      const pos=a?[...plus(a.pos,xy(p.offset,a.yawDeg*rad)),a.pos[2]+p.offset[2]]:p.pos;
      add('keepOut:'+k,pos,(a?.yawDeg??0)+(p.yawDeg??0),p.box);
    }
    const error=!layout.ok?{kind:'layout',conflict:layout.conflicts[0]}:
      outside.length?{kind:'offFloor',obstacle:outside[0]}:null;
    return {...t,layout,origin,yaw,blockers,error};
  }

  const refuse=(failure,state='blocked')=>({...supplied,ok:false,state,failure,path:null,worldPath:null});
  function verify(s,path,mode) {
    if (s.error) return refuse(s.error);
    let distanceM=0;
    for (let i=0;i<path.length;i++) {
      if (!inside(path[i],s.bounds)) return refuse({kind:'floor',point:i});
      if (i===0) continue;
      const hit=first(s.blockers,path[i-1],path[i]);
      if (hit) return refuse({...hit,leg:i-1});
      distanceM+=dist(path[i-1],path[i]);
    }
    const worldPath=path.map(p=>[...plus(s.origin.pos,xy(p,s.yaw)),s.origin.pos[2]]);
    return {...supplied,ok:true,state:mode,path,worldPath,distanceM,headingDeg:s.origin.yawDeg,
      straightThrough:path.length===2,guardM:PAD,estimates:s.layout.estimateNames,placeholders:s.layout.placeholders};
  }
  function route(s) {
    if (s.error) return refuse(s.error);
    for (const [i,p] of [s.from,s.to].entries()) {
      if (!inside(p,s.bounds)) return refuse({kind:'floor',endpoint:i?'to':'from'});
      const hit=first(s.blockers,p,p);
      if (hit) return refuse({...hit,endpoint:i?'to':'from'});
    }
    const straight=first(s.blockers,s.from,s.to);
    if (!straight) return verify(s,[s.from,s.to],'planned');
    const path=detour(s);
    if (!path||path.length>maxPoints) return refuse({kind:path?'pathLimit':'noCandidate',straight},'inconclusive');
    return {...verify(s,path,'planned'),directBlocker:straight};
  }
  function check(spec,travel,points) {
    const t=parse(travel);
    need(Array.isArray(points)&&points.length>=2&&points.length<=maxPoints,'path needs 2–'+maxPoints+' points');
    const path=[...points].map(p=>point(p,'path point'));
    need(dist(path[0],t.from)===0&&dist(path.at(-1),t.to)===0,'path must include the exact endpoints');
    return verify(stage(spec,t),path,'clear');
  }

  function refit(spec,travel,alternatives) {
    const t=parse(travel), start=stage(spec,t);
    need(Array.isArray(alternatives)&&alternatives.length>=1&&alternatives.length<=8,'supply 1–8 alternatives');
    const edits=[...alternatives].map((alt,i)=>{
      need(dict(alt)&&Object.keys(alt).length>=1&&Object.keys(alt).length<=4,'edit 1–4 named prop roots');
      const roots=Object.entries(alt).map(([name,value])=>{
        need(Object.hasOwn(spec.props,name)&&spec.props[name].on===undefined,'edit top-level prop roots only: '+name);
        const delta=point(value,name+' shift',50);
        need(Math.hypot(...delta)>0,'nonzero shifts only');
        return {name,delta};
      });
      return {choice:i,roots,shiftM:roots.reduce((n,r)=>n+Math.hypot(...r.delta),0)};
    }).sort((a,b)=>a.shiftM-b.shiftM||a.choice-b.choice);
    const attempts=[];
    const basis=setLayout.rebase(spec,{anchor:t.anchor,at:start.origin.pos,yawDeg:start.origin.yawDeg,
      worldKeepOut:Object.fromEntries(Object.entries(spec.keepOut??{}).filter(([,q])=>q.anchor===undefined))}).spec;
    for (const {choice,roots,shiftM} of [{choice:null,roots:[],shiftM:0},...edits]) {
      const draft={...basis,props:{...basis.props}}, moves=[];
      for (const [name,p] of Object.entries(basis.props)) {
        let root=name;
        while (basis.props[root].on!==undefined) root=basis.props[root].on;
        const change=roots.find(r=>r.name===root);
        if (!change) continue;
        const turn=start.yaw-start.layout.anchors[p.anchor].yawDeg*rad;
        const offset=[...plus(p.offset,xy(change.delta,turn)),p.offset[2]];
        draft.props[name]={...p,offset};
        moves.push({name,root,delta:change.delta});
      }
      const result=route(stage(draft,t,moves.map(m=>m.name)));
      attempts.push({choice,shiftM,state:result.state,...(!result.ok?{failure:result.failure}:{})});
      if (result.ok) return {...supplied,ok:true,state:choice===null?'unchanged':'refit',spec:draft,
        choice,shiftM,moves,route:result,attempts};
    }
    return {...supplied,ok:false,state:'inconclusive',spec:null,choice:null,moves:[],route:null,attempts};
  }
  return {globals:{aisle:{plan:(spec,travel)=>route(stage(spec,parse(travel))),check,refit}}};
}
