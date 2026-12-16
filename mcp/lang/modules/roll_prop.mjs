// Plan a textured fictional sphere's roll over a supplied plane, not engine physics.
import {isProxy} from 'node:util/types';
const tags=['rolling prop','surface contact','stripe reveal','sphere choreography','no-slip proxy','route orientation','offline'];
const example='const d=Math.PI/4; const p=rollProp.plan({radiusM:.5,marks:{start:[0,0],east:[d,0],north:[0,d],finish:[d,d]},links:[["start","east"],["east","finish"],["start","north"],["north","finish"]],from:"start",to:"finish",speedMps:1,stamp:{local:[0,0,1],toward:[0,1,0],withinDeg:2}});';
export const api=[
  {name:'rollProp.plan',tags,sig:'rollProp.plan({radiusM,surface={},marks,links,from,to,via=[],speedMps,startQuat?,stamp?,columns={},clearanceM=.02,maxLinks=10,budget=5000})',
    required:['state','search','executed'],returns:'{state,reason?,route?,durationS?,endStampErrorDeg?,search,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Choose the shortest authored route of a fictional rolling sphere so a material mark faces a requested direction at the end. Composes no-slip/no-twist kinematics in route order and checks exact swept circular clearance in the supplied plane. No simulation or game control. See docs/roll-prop.md.',example:example+'\nreturn p;'},
  {name:'rollProp.at',tags,sig:'rollProp.at(originalPlan,atS)',required:['state','centre','quatXYZW','executed'],
    returns:'{state,atS,centre,quatXYZW,planeContact,markDirection?,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Scrub the authored rolling sphere centre, calculated contact point, orientation and selected mark in world space.',example:example+'\nreturn p.state==="planned"?rollProp.at(p,p.durationS/2):p;'},
  {name:'rollProp.compare',tags,sig:'rollProp.compare(originalPlan,{samples,positionM=.035,angleDeg=5,maxGapS=.25})',
    required:['state','failures','executed'],returns:'{state,failures,missing,largestGapS,maxPositionM,maxAngleDeg,executed:false,runtimeContact:null}',
    summary:'Offline. Compare independently supplied position/quaternion rows to the authored sphere roll. A moving centre with a stalled orientation does not pass. Sparse rows remain inconclusive, and input evidence is unauthenticated.',example:example+'\nreturn p.state==="planned"?rollProp.compare(p,{samples:[]}):p;'}
];
export const checks=[{name:'a virtual rolling sphere chooses the route that exposes its painted mark',
  code:example+'\nconst a=rollProp.at(p,p.durationS); return p.state==="planned" && p.route[1]==="north" && a.markDirection[1]>.99 && !a.executed;'}];

const R=Math.PI/180, E=1e-8,MAX_HEAP=24000;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v)),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=(source='provided-rolling-sphere')=>({source,executed:false,visualConfirmed:null,runtimeContact:null,worldClearance:null});
function qmul(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
const conjugate=q=>[-q[0],-q[1],-q[2],q[3]];
const axisQ=(axis,theta)=>[...mul(axis,Math.sin(theta/2)),Math.cos(theta/2)];
const turned=(q,v)=>qmul(qmul(q,[...v,0]),conjugate(q)).slice(0,3);
function qdiff(a,b){const q=qmul(a,conjugate(b));return 2*Math.atan2(norm(q.slice(0,3)),Math.abs(q[3]));}
function angle(a,b){return Math.atan2(norm(cross(a,b)),dot(a,b));}
const world=(m,uv)=>add(m.origin,add(mul(m.U,uv[0]),mul(m.V,uv[1])));
const dBox=(x,b)=>norm(x.map((v,i)=>Math.max(b.min[i]-v,v-b.max[i],0)));
function boxPath(p,q,b){
  const ds=sub(q,p),ts=[0,1];
  for(let i=0;i<2;i++)if(ds[i]!==0)for(const edge of [b.min[i],b.max[i]]) {
    const t=(edge-p[i])/ds[i];if(t>0&&t<1)ts.push(t);
  }
  ts.sort((a,b)=>a-b);
  let min=Infinity,at=0;
  function see(t){const d=dBox(move(p,q,t),b);if(d<min){min=d;at=t;}}
  for(const t of ts)see(t);
  for(let i=1;i<ts.length;i++){
    const a=ts[i-1],z=ts[i],s=move(p,q,(a+z)/2);
    const coef=s.map((x,j)=>x<b.min[j]?[-ds[j],b.min[j]-p[j]]:x>b.max[j]?[ds[j],p[j]-b.max[j]]:[0,0]);
    const [v,w]=coef[0], [u,T]=coef[1], n=v*v+u*u;
    if(n>0)see(clamp(-(v*w+u*T)/n,a,z));
  }
  return {min,at};
}
function edges(m){
  const allowed=Array.from({length:m.names.length},()=>[]), rejected=[];
  for(const [a,b] of m.links){
    const from=m.marks[a],to=m.marks[b],length=norm(sub(from,to));
    const sweeps=m.columns.map(c=>({id:c.id,...boxPath(from,to,c)}));
    const hit=sweeps.find(r=>r.min<m.radius+m.clearance-E);
    if(hit){rejected.push({from:m.names[a],to:m.names[b],column:hit.id,fraction:round(hit.at),clearanceM:round(hit.min-m.radius)});continue;}
    const direction=unit(sub(world(m,to),world(m,from))), axis=unit(cross(m.N,direction));
    allowed[a].push({to:b,length,axis,directionUV:mul(sub(to,from),1/length)});
  }
  return {allowed,rejected};
}
class Heap{
  data=[];
  static before(a,b){return a.priority<b.priority||a.priority===b.priority&&a.order<b.order;}
  put(a) {
    const q=this.data;let i=q.length;q.push(a);
    while(i>0){
      const p=(i-1)>>1;if(!Heap.before(a,q[p]))break;
      q[i]=q[p];i=p;
    }
    q[i]=a;
  }
  take() {
    const q=this.data,p=q[0],x=q.pop();if(!q.length)return p;
    let i=0;
    for(;;){
      let j=2*i+1;if(j>=q.length)break;
      if(j+1<q.length&&Heap.before(q[j+1],q[j]))j++;
      if(!Heap.before(q[j],x))break;
      q[i]=q[j];i=j;
    }
    q[i]=x;return p;
  }
}
function find(m,allowed) {
  const n=m.names.length, shortest=allowed.map((row,i)=>{
    const d=Array(n).fill(Infinity);d[i]=0;for(const e of row)d[e.to]=e.length;return d;
  });
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)
    shortest[i][j]=Math.min(shortest[i][j],shortest[i][k]+shortest[k][j]);
  const remaining=(at,v)=>{
    let d=0;
    for(let i=v;i<m.via.length;i++){d+=shortest[at][m.via[i]];at=m.via[i];}
    return d+shortest[at][m.to];
  };
  const maxDistance=m.speed*m.maxTime, q=new Heap();
  let order=0,expanded=0,orientationRejects=0,closestRejected=null,budgetHit=false;
  const startVia=m.via[0]===m.from?1:0;
  const startH=remaining(m.from,startVia);
  if(startH<=maxDistance+E)q.put({at:m.from,via:startVia,priority:startH,order:order++,distance:0,turn:m.startQuat,route:[m.from],edges:[]});
  while(q.data.length&&expanded<m.budget&&!budgetHit){
    const n=q.take();expanded++;
    if(n.at===m.to&&n.edges.length>=m.minLinks&&n.via===m.via.length){
      const error=m.stamp?angle(turned(n.turn,m.stamp.local),m.stamp.toward):0;
      if(!m.stamp||error<=m.stamp.within+E)return {best:n,error,search:{expanded,remaining:q.data.length,orientationRejects,closestRejected}};
      orientationRejects++;
      closestRejected=Math.min(closestRejected??Infinity,error/R);
    }
    if(n.edges.length>=m.maxLinks)continue;
    for(const e of allowed[n.at]){
      const via=n.via+(m.via[n.via]===e.to?1:0),distance=n.distance+e.length,h=remaining(e.to,via);
      if(distance+h>maxDistance+E)continue;
      if(q.data.length>=MAX_HEAP){budgetHit=true;break;}
      const turn=unit(qmul(axisQ(e.axis,e.length/m.radius),n.turn));
      q.put({at:e.to,via,priority:distance+h,order:order++,distance,turn,route:[...n.route,e.to],edges:[...n.edges,e]});
    }
  }
  return {best:null,budgetHit:budgetHit||(q.data.length>0&&expanded>=m.budget),search:{expanded,remaining:q.data.length,orientationRejects,closestRejected}};
}
function timeline(m,r){
  let q=m.startQuat,d=0;
  return r.edges.map((e,i)=>{
    const s={a:r.route[i],b:e.to,axis:e.axis,d,start: d/m.speed,end:(d+e.length)/m.speed,len:e.length,q};
    d+=e.length;q=unit(qmul(axisQ(e.axis,e.length/m.radius),q));return s;
  });
}
function read(m,tr,t) {
  const span=tr.find(q=>q.end>t)||tr.at(-1),d=clamp((t-span.start)*m.speed,0,span.len);
  const position=move(m.marks[span.a],m.marks[span.b],d/span.len),point=world(m,position),
    q=unit(qmul(axisQ(span.axis,d/m.radius),span.q));
  return {q,point,centre:add(point,mul(m.N,m.radius)),edge:[m.names[span.a],m.names[span.b]],travel:span.d+d};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('rollProp: '+why);};
  function clone(v,b={left:7000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>256||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');
        return clone(desc[i].value,b,d+1);
      });
    }
    if(Object.getPrototypeOf(v)!==null&&Object.getPrototypeOf(Object.getPrototypeOf(v))!==null)fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);
      out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!number(v,a,b))fail('invalid '+label);return v;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);
    return v;
  }
  function quaternion(v,label){
    const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');
    return mul(q,1/n);
  }
  function direction(v,label){
    const d=tuple(v,3,-250,250,label);if(norm(d)<.01)fail('nonzero direction required');return unit(d);
  }
  function parse(raw){
    const q=clone(raw),{surface:s={},marks:a,columns:c={},via:r=[]}=q;
    fields(q,['radiusM','surface','marks','links','from','to','via','speedMps','startQuat','stamp','columns',
      'clearanceM','maxLinks','minLinks','maxDurationS','budget'],'spec');
    fields(s,['origin','normal','right'],'surface');
    const origin=tuple(s.origin??[0,0,0],3,-250,250,'surface origin'),N=direction(s.normal??[0,0,1],'surface normal'),
      rawU=direction(s.right??[1,0,0],'surface right'), perp=sub(rawU,mul(N,dot(N,rawU)));
    if(norm(perp)<.05)fail('surface right must be distinct from normal');
    const U=unit(perp),V=unit(cross(N,U)),names=plain(a)?Object.keys(a):[];
    if(names.length<2||names.length>18||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('provide 2–18 distinct marks');
    const marks=names.map(k=>tuple(a[k],2,-35,35,'planar mark '+k));
    function idx(x){if(!id(x)||!names.includes(x))fail('unknown mark');return names.indexOf(x);}
    if(!Array.isArray(q.links)||q.links.length<1||q.links.length>55)fail('provide 1–55 directed links');
    const seen=new Set(), links=q.links.map(l=>{
      if(!Array.isArray(l)||l.length!==2)fail('invalid link');
      const [a,b]=l.map(idx),len=norm(sub(marks[a],marks[b])), key=a+':'+b;
      if(seen.has(key)||len<.008||len>15)fail('directed links must be unique and .008–15 m');
      seen.add(key);return [a,b];
    });
    if(!Array.isArray(r)||r.length>5||r.some((x,i)=>i>0&&x===r[i-1]))fail('provide at most five consecutive-distinct via marks');
    if(!plain(c)||Object.keys(c).length>12)fail('provide up to 12 columns');
    const columns=Object.entries(c).map(([id,b])=>{
      fields(b,['min','max'],'column '+id);
      const min=tuple(b.min,2,-35,35,'column min'),max=tuple(b.max,2,-35,35,'column max');
      if(min.some((p,i)=>max[i]-p<.001))fail('invalid column dimensions');return {id,min,max};
    });
    let stamp=null;
    if(q.stamp!==undefined){
      fields(q.stamp,['local','toward','withinDeg'],'stamp');
      stamp={local:direction(q.stamp.local,'local mark direction'),toward:direction(q.stamp.toward,'world mark direction'),
        within:bounded(q.stamp.withinDeg??8,.1,90,'mark cone')*R};
    }
    const maxLinks=bounded(q.maxLinks??10,1,12,'maximum links'), budget=bounded(q.budget??5000,1,18000,'budget'),
      minLinks=bounded(q.minLinks??1,1,maxLinks,'minimum links');
    if(![maxLinks,minLinks,budget].every(Number.isInteger))fail('link and search limits must be integers');
    return {origin,U,V,N,names,marks,links,from:idx(q.from),to:idx(q.to),via:r.map(idx),columns,stamp,maxLinks,minLinks,budget,
      radius:bounded(q.radiusM,.025,1.5,'radius'),speed:bounded(q.speedMps,.08,4,'speed'),
      clearance:bounded(q.clearanceM??.02,0,.7,'clearance margin'),maxTime:bounded(q.maxDurationS??35,.1,60,'duration cap'),
      startQuat:quaternion(q.startQuat??[0,0,0,1],'startQuat')};
  }
  function plan(raw){
    const m=parse(raw),{allowed,rejected}=edges(m),a=find(m,allowed);
    const search={...a.search,nearestRejectedStampDeg:a.search.closestRejected===null?null:round(a.search.closestRejected),obstructedLinks:rejected.length};
    delete search.closestRejected;
    if(!a.best)return {state:a.budgetHit?'inconclusive':'blocked',
      reason:a.budgetHit?'search-budget':'no-authored-roll-satisfies',search,obstructions:rejected.slice(0,8),...scope()};
    const tr=timeline(m,a.best), duration=tr.at(-1).end;
    const r={state:'planned',route:a.best.route.map(i=>m.names[i]),durationS:duration,travelM:round(a.best.distance),
      cueTimesS:[0,...tr.map(s=>s.end)],endStampErrorDeg:m.stamp?round(a.error/R):null,search,obstructions:rejected.slice(0,8),...scope()};
    plans.set(r,{m,tr,duration});return r;
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');return v;}
  function at(p,t){
    const {m,tr,duration}=get(p);bounded(t,0,duration,'time');const x=read(m,tr,t);
    return {state:'predicted',atS:t,edge:x.edge,centre:rv(x.centre),planeContact:rv(x.point),quatXYZW:rv(x.q),travelM:round(x.travel),
      markDirection:m.stamp?rv(turned(x.q,m.stamp.local)):null,...scope()};
  }
  function compare(p,raw){
    const {m,tr,duration}=get(p),a=clone(raw);fields(a,['samples','positionM','angleDeg','maxGapS'],'comparison');
    if(!Array.isArray(a.samples)||a.samples.length>210)fail('choose up to 210 supplied samples');
    const eps=bounded(a.positionM??.035,.001,.7,'position band'), ang=bounded(a.angleDeg??5,.1,45,'orientation band'),
      gap=bounded(a.maxGapS??.25,.04,2,'maximum gap');
    const ts=[],failures=[],missing=[];let prior=-1,largest=0,bad=0,maxP=0,maxA=0;
    for(const s of a.samples){
      fields(s,['atS','centre','quatXYZW'],'sample');const t=bounded(s.atS,0,duration,'time');
      if(t<=prior)fail('sample times must be strictly increasing');
      const c=tuple(s.centre,3,-400,400,'sample centre'),q=quaternion(s.quatXYZW,'sample quat'),v=read(m,tr,t),
        eP=norm(sub(c,v.centre)), eA=qdiff(q,v.q)/R;
      maxP=Math.max(maxP,eP);maxA=Math.max(maxA,eA);largest=Math.max(largest,prior<0?t:t-prior);
      prior=t;ts.push(t);
      if(eP>eps+E||eA>ang+E){
        bad++;if(failures.length<8)failures.push({atS:t,centreErrorM:round(eP),angleErrorDeg:round(eA)});
      }
    }
    largest=Math.max(largest,prior<0?duration:duration-prior);
    if(!ts.length||ts[0]>gap/2+E||duration-ts.at(-1)>gap/2+E)missing.push('opening-and-finish');
    if(largest>gap+E)missing.push('coverage-gap');
    for(const [i,s] of tr.entries()){
      if(!ts.some(t=>t>s.start+E&&t<s.end-E))missing.push('leg-'+(i+1)+'-interior');
      if(i>0&&!ts.some(t=>Math.abs(t-s.start)<=Math.min(gap/2,(s.end-s.start)/3,(tr[i-1].end-tr[i-1].start)/3)+E))missing.push('leg-'+(i+1)+'-junction');
    }
    return {state:bad?'mismatch':missing.length?'inconclusive':'sampled-model-match',failures,failedCount:bad,missing,
      largestGapS:round(largest),maxPositionM:round(maxP),maxAngleDeg:round(maxA),continuousObservation:null,...scope('supplied-unverified-samples')};
  }
  return {globals:{rollProp:{plan,at,compare}}};
}
