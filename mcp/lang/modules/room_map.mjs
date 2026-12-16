// Orthogonal fictional set topology compiled from supplied footprint geometry.
// No survey reads, traffic control, real access claims or game actions.
import {isProxy} from 'node:util/types';

const tags=['scenic rooms','portal topology','door draft','set planning','occupancy','virtual route','offline'];
const demo='const s={floor:{min:[-4,-3],max:[4,3]},walls:{divider:{min:[-.1,-3],max:[.1,3],along:"y"}},portals:{short:{wall:"divider",span:[-1.6,-.6],heightM:1.6},tall:{wall:"divider",span:[.6,1.8],heightM:2.4}},marks:{apron:[-3,0],backstage:[3,0]}};const q={from:"apron",to:"backstage",envelope:{widthM:.6,lengthM:.45,heightM:1.9},offer:["short","tall"]};';
export const api=[
  {name:'roomMap.plan',sig:'roomMap.plan({floor,walls,portals?,marks?,anchor?})',tags,
    returns:'{state:"mapped",rooms,marks,portals,areaM2,executed:false,visualConfirmed:null}',
    summary:'Offline. Discover connected compartments of a supplied fictional set with all partitions closed. Use exact orthogonal cell topology rather than guessing from nearest props. Map authored openings to separate clear, masked, same-room or boundary spans. No real building, navigation, survey or game control.',
    example:demo+'return roomMap.plan(s);'},
  {name:'roomMap.route',sig:'roomMap.route(scene,{from,to,envelope,open?,offer?,maxScenarios?})',tags,
    returns:'{state:"planned"|"blocked"|"inconclusive",draft,path,worldPath,portals,additional,executed:false,visualConfirmed:null}',
    summary:'Offline. Find a plane route for a fixed-heading rectangular proxy, optionally opening the fewest offered fictional slots. Check whole padded footprint across walls and each leg; too short slots stay solid. Finite supplied geometry only, not real access.',
    example:demo+'return roomMap.route(s,q);'},
  {name:'roomMap.check',sig:'roomMap.check(scene,brief,{open,path})',tags,
    returns:'{state:"checked"|"blocked",reason,worldPath,portals,executed:false,visualConfirmed:null}',
    summary:'Offline. Independently validate a saved route and allowed opening list under current supplied scenery, checking every continuous padded leg and exact endpoints. No planning receipt or runtime claims.',
    example:demo+'const p=roomMap.route(s,q);return roomMap.check(s,q,p.draft);'},
];

const E=1e-8, GUARD=1e-5, rad=Math.PI/180;
const offline={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const norm=x=>Math.hypot(...x);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dist=(a,b)=>norm(sub(a,b));
const add=(a,b)=>a.map((v,k)=>v+b[k]);
const mid=(a,b)=>a.map((v,k)=>(v+b[k])/2);
const status=(state,x={})=>({...offline,state,...x});
const max=(x,y)=>x.map((v,k)=>Math.max(v,y[k]));
const min=(x,y)=>x.map((v,k)=>Math.min(v,y[k]));
const inside=(r,p)=>p.every((v,k)=>v>=r.min[k]-E&&v<=r.max[k]+E);
const overlaps=(a,b)=>a.min.every((x,k)=>Math.max(x,b.min[k])<Math.min(a.max[k],b.max[k])-E);
const union=(a,b)=>({min:min(a.min,b.min),max:max(a.max,b.max)});
const same=(a,b)=>dist(a,b)<=E;

function copy(input,need){
  let limit=17000;
  function one(x,depth){
    need(--limit>0&&depth<=14,'bounded acyclic input required');
    if(x===null||['number','string','boolean','undefined'].includes(typeof x))return x;
    need(typeof x==='object'&&!isProxy(x),'expected only plain data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=256,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}
function sortedUnique(x){return [...new Set(x)].sort((a,b)=>a-b).filter((v,i,a)=>i===0||v-a[i-1]>E);}
function cells(floor,rects){
  const axes=[0,1].map(k=>sortedUnique([floor.min[k],floor.max[k],...rects.flatMap(r=>
    [r.min[k],r.max[k]].filter(v=>v>floor.min[k]+E&&v<floor.max[k]-E))]));
  const nx=axes[0].length-1, ny=axes[1].length-1, size=nx*ny;
  const free=new Uint8Array(size);
  const cell=i=>{
    const col=i%nx,row=(i-col)/nx;
    return {min:[axes[0][col],axes[1][row]],max:[axes[0][col+1],axes[1][row+1]]};
  };
  const centre=i=>{const r=cell(i);return mid(r.min,r.max);};
  for(let i=0;i<size;i++)if(!rects.some(r=>inside(r,centre(i))))free[i]=1;
  const adjacent=i=>{
    const c=i%nx, r=(i-c)/nx;
    return [c>0?i-1:-1,c<nx-1?i+1:-1,r>0?i-nx:-1,r<ny-1?i+nx:-1].filter(k=>k>=0&&free[k]);
  };
  const at=p=>{
    const slots=axes.map((a,k)=>a.slice(0,-1).flatMap((v,i)=>p[k]>=v-E&&p[k]<=a[i+1]+E?[i]:[]));
    return slots[1].flatMap(y=>slots[0].map(x=>y*nx+x)).filter(k=>free[k]);
  };
  return {cell,centre,adjacent,at,free,size,axes};
}
function contact(a,b,r){
  let enter=0,exit=1;
  for(let j=0;j<2;j++){
    const d=b[j]-a[j],lo=r.min[j],hi=r.max[j];
    if(Math.abs(d)<1e-14){
      if(a[j]<lo-E||a[j]>hi+E)return null;
    }else{
      const k=(lo-a[j])/d,l=(hi-a[j])/d;
      enter=Math.max(enter,Math.min(k,l));exit=Math.min(exit,Math.max(k,l));
      if(enter>exit+E)return null;
    }
  }
  return [enter,exit];
}
function routeShape(obstacles,start,end){
  return obstacles.map(x=>({wall:x.wall,span:contact(start,end,x)})).filter(x=>x.span)
    .sort((a,b)=>a.span[0]-b.span[0])[0]??null;
}
function regionMap(c){
  const grid=cells(c.floor,c.walls), assigned=new Int32Array(grid.size);
  const rooms=[];
  for(let i=0;i<grid.size;i++)if(grid.free[i]&&!assigned[i]){
    const room=rooms.length+1, q=[i];
    assigned[i]=room;
    let area=0, bounds=grid.cell(i);
    for(let n=0;n<q.length;n++){
      const here=q[n], cell=grid.cell(here);
      area+=(cell.max[0]-cell.min[0])*(cell.max[1]-cell.min[1]);
      bounds=union(bounds,cell);
      for(const to of grid.adjacent(here))if(!assigned[to]){
        assigned[to]=room;q.push(to);
      }
    }
    rooms.push({id:'room'+room,areaM2:area,bounds,cells:q.length,marks:[]});
  }
  const access=p=>{
    if(!inside(c.floor,p))return {room:null,state:'outside'};
    if(c.walls.some(r=>inside(r,p)))return {room:null,state:'solid'};
    const n=grid.at(p).map(i=>assigned[i]).find(Boolean);
    return n?{room:rooms[n-1].id,state:'free',n}:{room:null,state:'unknown'};
  };
  const marks=Object.fromEntries(Object.entries(c.marks).map(([k,p])=>{
    const a=access(p);
    if(a.n)rooms[a.n-1].marks.push(k);
    return [k,{pos:p,state:a.state,room:a.room}];
  }));
  function portal(p){
    const wall=c.wallById[p.wall],i=wall.along,j=1-i;
    const s=sortedUnique([p.lo,p.hi,...grid.axes[i].filter(v=>v>p.lo+E&&v<p.hi-E)]);
    const x0=grid.axes[j].filter(x=>x<wall.min[j]-E).at(-1);
    const x1=grid.axes[j].find(x=>x>wall.max[j]+E);
    const A=x0===undefined?wall.min[j]-.1:(x0+wall.min[j])/2;
    const B=x1===undefined?wall.max[j]+.1:(x1+wall.max[j])/2;
    const spans=[];
    for(const [k,h] of s.slice(1).entries()){
      const l=s[k], u=(l+h)/2, a=[],b=[];
      a[i]=u;b[i]=u;a[j]=A;b[j]=B;
      const obstruction=c.walls.find(r=>r.id!==p.wall&&contact(a,b,r)!==null);
      const left=access(a),right=access(b);
      const x=obstruction?{state:'masked',by:obstruction.id,rooms:[null,null]}:
        {state:!left.room||!right.room?'boundary':left.room===right.room?'sameRoom':'connects',rooms:[left.room,right.room]};
      const previous=spans.at(-1);
      if(previous&&previous.state===x.state&&previous.by===x.by&&previous.rooms.every((v,i)=>v===x.rooms[i])){
        previous.span[1]=h;
      }else spans.push({...x,span:[l,h]});
    }
    return {wall:p.wall,along:i===0?'x':'y',nominalWidthM:p.hi-p.lo,heightM:p.heightM,
      clearWidthM:spans.filter(x=>x.state==='connects'||x.state==='sameRoom').reduce((n,x)=>n+x.span[1]-x.span[0],0),spans};
  }
  return {rooms,marks,portals:Object.fromEntries(c.portals.map(p=>[p.id,portal(p)])),
    areaM2:rooms.reduce((s,u)=>s+u.areaM2,0)};
}
function cutGeometry(c,brief,opening){
  const half=brief.half, area={min:add(c.floor.min,half),max:sub(c.floor.max,half)};
  const openSet=new Set(opening), apertures=[], unusable=[];
  const obstacles=c.walls.flatMap(w=>{
    const slots=c.portals.filter(p=>p.wall===w.id&&openSet.has(p.id)).filter(p=>{
      if(p.heightM+E<brief.height){unusable.push({door:p.id,reason:'headroom',availableM:p.heightM,requiredM:brief.height});return false;}
      const rect={min:[...w.min],max:[...w.max]};rect.min[w.along]=p.lo;rect.max[w.along]=p.hi;
      apertures.push({id:p.id,...rect});return true;
    }).sort((a,b)=>a.lo-b.lo);
    if(!slots.length)return [{wall:w.id,min:sub(w.min,half),max:add(w.max,half)}];
    const cut=[];
    let cursor=w.min[w.along];
    function piece(end){
      if(end>cursor+E){
        const min=[...w.min],max=[...w.max];min[w.along]=cursor;max[w.along]=end;
        cut.push({wall:w.id,min:sub(min,half),max:add(max,half)});
      }
    }
    for(const p of slots){piece(p.lo);cursor=p.hi;}
    piece(w.max[w.along]);
    return cut;
  });
  return {area,obstacles,apertures,unusable};
}
function endpointFailure(scene,brief){
  if(scene.area.max.some((v,i)=>v<=scene.area.min[i]+E))return {reason:'envelopeTooWide'};
  for(const [which,p] of [['from',brief.from],['to',brief.to]]){
    if(!inside(scene.area,p))return {reason:'outsideSupportedFloor',which,pos:p};
    const wall=scene.obstacles.find(r=>inside(r,p));
    if(wall)return {reason:'occupiedEndpoint',which,pos:p,wall:wall.wall};
  }
  return null;
}
function verify(scene,brief,path){
  const failure=endpointFailure(scene,brief);
  if(failure)return failure;
  if(!same(path[0],brief.from)||!same(path.at(-1),brief.to))return {reason:'routeEndpoints'};
  const doors=[];
  for(const [i,a] of path.slice(0,-1).entries()){
    const b=path[i+1];
    if(!inside(scene.area,a)||!inside(scene.area,b))return {reason:'outsideSupportedFloor',leg:i};
    const hit=routeShape(scene.obstacles,a,b);
    if(hit)return {reason:'paddedWall',leg:i,...hit};
    const cross=scene.apertures.map(q=>({door:q.id,span:contact(a,b,q)})).filter(x=>x.span&&x.span[1]>x.span[0]+E)
      .sort((a,b)=>a.span[0]-b.span[0]);
    for(const q of cross)if(!doors.length||doors.at(-1).door!==q.door)doors.push({...q,leg:i});
  }
  return {doors,distanceM:path.slice(1).reduce((s,q,k)=>s+dist(q,path[k]),0)};
}
function pathFor(scene,brief){
  const failure=endpointFailure(scene,brief);
  if(failure)return {failure};
  if(!routeShape(scene.obstacles,brief.from,brief.to))return {path:[brief.from,brief.to],visited:0};
  const grid=cells(scene.area,scene.obstacles), head=grid.at(brief.from), targets=new Set(grid.at(brief.to));
  const parent=new Int32Array(grid.size).fill(-1), queue=[...head];
  for(const i of head)parent[i]=i;
  let found=-1;
  for(let j=0;j<queue.length;j++){
    const a=queue[j];
    if(targets.has(a)){found=a;break;}
    for(const i of grid.adjacent(a))if(parent[i]<0){parent[i]=a;queue.push(i);}
  }
  if(found<0)return {failure:{reason:'disconnectedFootprint'},visited:queue.length};
  const interior=[];
  for(let a=found;;a=parent[a]){
    interior.push(grid.centre(a));
    if(a===parent[a])break;
  }
  const raw=[brief.from,...interior.reverse(),brief.to], path=[raw[0]];
  for(let i=0;i<raw.length-1;){
    let j=raw.length-1;
    while(j>i&&routeShape(scene.obstacles,raw[i],raw[j]))j--;
    if(j===i)return {failure:{reason:'unprovedGridJoin'},unknown:true,visited:queue.length};
    path.push(raw[j]);i=j;
  }
  if(path.length>256)return {failure:{reason:'pathOutputBound'},unknown:true,visited:queue.length};
  return {path,visited:queue.length};
}

export function install({GtaError}){
  const need=(x,why)=>{if(!x)throw new GtaError('roomMap: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function model(input){
    const b=copy(input,need);
    fields(b,['floor','walls','portals','marks','anchor'],'scene');
    const {floor,walls,portals={},marks={},anchor={pos:[0,0,0]}}=b;
    fields(floor,['min','max'],'floor');fields(anchor,['pos','yawDeg'],'anchor');
    const {pos,yawDeg=0}=anchor;
    function rect(q,label,cap=500){
      need(vec(q.min,2,cap)&&vec(q.max,2,cap)&&q.max.every((v,i)=>v-q.min[i]>=.006),'invalid rectangle '+label);
    }
    need(vec(pos,3,100000)&&finite(yawDeg,-3600,3600),'invalid world anchor');
    rect(floor,'floor');
    const W=keys(walls,0,18,'walls').map(k=>{
      const r=walls[k];fields(r,['min','max','along'],k);rect(r,k);
      const {along}=r;
      need((along===undefined||along==='x'||along==='y')&&overlaps(r,floor),'wall '+k+' needs floor overlap and a valid optional along axis');
      return {id:k,min:r.min,max:r.max,along:along===undefined?undefined:along==='x'?0:1};
    });
    const wallById=Object.fromEntries(W.map(w=>[w.id,w]));
    const P=keys(portals,0,12,'portals').map(k=>{
      const r=portals[k];fields(r,['wall','span','heightM'],k);
      const {wall,span,heightM=2.2}=r, q=typeof wall==='string'?wallById[wall]:undefined;
      need(q&&q.along!==undefined&&vec(span,2,500)&&span[1]-span[0]>=.015&&
        span[0]>=q.min[q.along]-E&&span[1]<=q.max[q.along]+E&&finite(heightM,.02,30),'invalid wall axis, opening span or height for '+k);
      return {id:k,wall,lo:Math.max(span[0],q.min[q.along]),hi:Math.min(span[1],q.max[q.along]),heightM};
    });
    for(const [i,p] of P.entries())for(const q of P.slice(i+1))if(p.wall===q.wall)
      need(p.hi<q.lo-E||q.hi<p.lo-E,'same-wall portal slots overlap or touch: '+p.id+', '+q.id);
    for(const k of keys(marks,0,20,'marks'))need(vec(marks[k],2,500),'invalid mark '+k);
    const world=([x,y])=>[pos[0]+x*Math.cos(yawDeg*rad)-y*Math.sin(yawDeg*rad),pos[1]+x*Math.sin(yawDeg*rad)+y*Math.cos(yawDeg*rad),pos[2]];
    return {floor,walls:W,wallById,portalById:Object.fromEntries(P.map(p=>[p.id,p])),portals:P,marks,world};
  }
  function setup(c,input){
    const b=copy(input,need);
    fields(b,['from','to','envelope','open','offer','maxScenarios'],'route brief');
    const {from,to,envelope,open=[],offer=[],maxScenarios=64}=b;
    fields(envelope,['widthM','lengthM','heightM','padM'],'envelope');
    const {widthM,lengthM,heightM,padM=.05}=envelope;
    need([widthM,lengthM,heightM].every(x=>finite(x,.02,20))&&finite(padM,0,3)&&Number.isInteger(maxScenarios)&&finite(maxScenarios,1,128),'invalid envelope or scenario cap');
    function point(v,label){
      const p=typeof v==='string'&&own(c.marks,v)?c.marks[v]:v;
      need(vec(p,2,500),'invalid '+label+' local mark or coordinates');return p;
    }
    need(Array.isArray(open)&&open.length<=12&&Array.isArray(offer)&&offer.length<=8&&
      [...open,...offer].every(x=>typeof x==='string'&&own(c.portalById,x))&&new Set([...open,...offer]).size===open.length+offer.length,
      'choose distinct known open or offered slots');
    const A=point(from,'from'),B=point(to,'to');
    need(!same(A,B),'choose distinct route endpoints');
    const height=heightM+padM;
    const unavailable=[...open,...offer].filter(k=>c.portalById[k].heightM+E<height).map(k=>({door:k,reason:'headroom',availableM:c.portalById[k].heightM,requiredM:height}));
    return {from:A,to:B,half:[widthM/2+padM+GUARD,lengthM/2+padM+GUARD],height,open,offer,
      eligible:offer.filter(k=>!unavailable.some(x=>x.door===k)),unavailable,maxScenarios};
  }
  function* choose(names,count,from=0,prev=[]){
    if(!count){yield prev;return;}
    for(let i=from;i<=names.length-count;i++)yield* choose(names,count-1,i+1,[...prev,names[i]]);
  }
  function plan(scene){
    const c=model(scene);
    return status('mapped',regionMap(c));
  }
  function route(scene,brief){
    const c=model(scene), q=setup(c,brief), diagnostics=[];
    let tried=0, unsure=false;
    for(let n=0;n<=q.eligible.length;n++)for(const opt of choose(q.eligible,n)){
      if(tried>=q.maxScenarios)return status('inconclusive',{draft:null,reason:'scenarioBudget',tried,diagnostics,unusableOpenings:q.unavailable});
      tried++;
      const open=[...q.open,...opt], shape=cutGeometry(c,q,open), a=pathFor(shape,q);
      if(a.unknown)unsure=true;
      const v=a.path?verify(shape,q,a.path):a.failure;
      if(v.doors)return status('planned',{draft:{open,path:a.path},path:a.path,worldPath:a.path.map(c.world),portals:v.doors,distanceM:v.distanceM,
        additional:opt,minimalCertified:!unsure,tried,visited:a.visited,diagnostics,unusableOpenings:q.unavailable});
      if(a.path)unsure=true;
      if(diagnostics.length<8)diagnostics.push({open,visited:a.visited??0,...v});
    }
    return status(unsure?'inconclusive':'blocked',
      {draft:null,reason:unsure?'routeEnclosureUnproved':'noOfferedRoute',tried,diagnostics,unusableOpenings:q.unavailable});
  }
  function check(scene,brief,draft){
    const c=model(scene), q=setup(c,brief), d=copy(draft,need);
    fields(d,['open','path'],'draft');
    const {open,path}=d;
    need(Array.isArray(open)&&open.length<=12&&open.every(k=>q.open.includes(k)||q.offer.includes(k))&&new Set(open).size===open.length&&
      q.open.every(k=>open.includes(k)),'saved draft must use only authorized openings and retain the base opening set');
    need(Array.isArray(path)&&finite(path.length,2,256)&&path.every(p=>vec(p,2,500)),'saved draft needs 2–256 local path points');
    const shape=cutGeometry(c,q,open), v=verify(shape,q,path);
    if(!v.doors)return status('blocked',v);
    return status('checked',{portals:v.doors,distanceM:v.distanceM,worldPath:path.map(c.world),unusableOpenings:shape.unusable});
  }
  return {globals:{roomMap:{plan,route,check}}};
}
