// Rehearse a low-speed fictional scenic toss. No game, force or device model.
import {axesFromRotation,toLocal} from './spatial.mjs';

const ex=`const p=propToss.plan({
  start:[0,0,.7],catch:[1.175,0,.3560125],
  radiusM:.1,timesS:[.65],bounceMarks:[{near:[.8,0],withinM:.02}],
  bounce:{vertical:.65,horizontal:.75},
});`;
const tags=['soft prop toss','bounce blocking','catch mark','gravity arc','ball prop','fictional scenic motion','continuous sphere clearance','proxy'];
export const api=[{
  name:'propToss.plan',tags,
  sig:'propToss.plan({start,catch,radiusM,timesS,bounceMarks=[],bounce?,floorZ=0,gravity=9.81,maxSpeedMps=6,maxCatchSpeedMps=5,obstacles={},clearanceM=0.02})',
  returns:'{state:"planned"|"blocked",source:"provided",executed:false,search,events?,durationS?,visualConfirmed:null}',
  required:['state','executed','search','visualConfirmed'],
  summary:'Offline. Design an ordinary low-speed scenic prop arriving at a supplied catch point, with zero to two modeled bounces and optional bounce mark/time requirements. Check continuous spherical proxy clearance against supplied oriented boxes. No game, actual bounce physics, force or device behavior. See docs/prop-toss.md.',
  example:ex+'\nreturn p',
},{
  name:'propToss.at',tags,
  sig:'propToss.at(originalPlan,atS,{side="after"}={})',
  returns:'{state:"predicted",source:"provided",executed:false,atS,pos,velocityMps,segment,visualConfirmed:null}',
  required:['state','executed','pos','velocityMps','visualConfirmed'],
  summary:'Offline. Scrub the original modeled scenic toss. Use before versus after for the velocity on either side of an exact bounce. Points describe the proxy centre, never a measured trajectory.',
  example:ex+'\nreturn p.state==="planned"?propToss.at(p,p.events[0].atS):p',
}];
export const checks=[{name:'a soft scenic prop reaches its modeled bounce and catch',
  code:ex+'\nreturn p.state==="planned"&&Math.abs(p.events[0].atS-.4)<1e-6&&Math.abs(propToss.at(p,.65).pos[0]-1.175)<1e-6&&!p.executed'}];

const eps=1e-8, metres=100000;
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const tuple=(v,n,cap)=>Array.isArray(v)&&v.length===n&&[...v].every(q=>number(q,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>Math.round(n*1e8)/1e8||0;
const outVec=v=>v.map(round);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v);
const scope=()=>({source:'provided',executed:false,worldClearance:null,visualConfirmed:null});
const limits=()=>[
  'Fictional spherical proxy, constant downward acceleration and declared velocity retention on one horizontal plane only.',
  'No spin, drag, mass, materials, actual collision/bounce, player action, force, live playback or imagery.',
  'Obstacle clearance is numerical over analytic segments of this supplied model, not sensed surroundings.',
];
const add=(a,b,scale=1)=>Array.from({length:Math.max(a.length,b.length)},(_,i)=>(a[i]??0)+scale*(b[i]??0));
function mult(a,b) {
  const c=Array(a.length+b.length-1).fill(0);
  for(const [i,x] of a.entries())for(const [j,y] of b.entries())c[i+j]+=x*y;
  return c;
}
const derivative=p=>p.slice(1).map((v,i)=>v*(i+1));
const at=(p,x)=>p.reduceRight((s,v)=>s*x+v,0);
function roots(input,lo,hi) {
  // Derivative roots split the finite interval into monotone pieces.
  // Checking the endpoints of those pieces also sees tangencies that do
  // not reverse sign. Degree is at most four in both callers.
  if(input.length<2)return [];
  const scale=Math.max(...input.map(Math.abs));
  if(!(scale>0))return [];
  const p=input.map(v=>v/scale);
  while(p.length>1&&Math.abs(p.at(-1))<2e-15) p.pop();
  if(p.length===1)return [];
  if(p.length===2) {
    const x=-p[0]/p[1];
    return x>=lo-1e-11&&x<=hi+1e-11?[Math.max(lo,Math.min(hi,x))]:[];
  }
  const knot=[lo,...roots(derivative(p),lo,hi),hi].sort((a,b)=>a-b).filter((x,i,a)=>i===0||x-a[i-1]>1e-12);
  const out=[];
  for(const x of knot) if(Math.abs(at(p,x))<2e-12) out.push(x);
  for(let i=1;i<knot.length;i++) {
    let a=knot[i-1],b=knot[i], f=at(p,a),g=at(p,b);
    if(!(f*g<0)) continue;
    for(let j=0;j<64&&b-a>1e-11;j++){
      const m=(a+b)/2,d=at(p,m);
      if(d===0){a=b=m;break;}
      if(f*d>0){a=m;f=d;}else{b=m;g=d;}
    }
    out.push((a+b)/2);
  }
  return out.sort((a,b)=>a-b).filter((x,i,a)=>i===0||x-a[i-1]>5e-9);
}
function segmentPoint(s,t,g) {
  return [s.pos[0]+s.velocity[0]*t,s.pos[1]+s.velocity[1]*t,
    s.pos[2]+s.velocity[2]*t-.5*g*t*t];
}
const segmentVelocity=(s,t,g)=>[s.velocity[0],s.velocity[1],s.velocity[2]-g*t];

function obstacleMinimum(s,o,g) {
  // Local coordinates are quadratic. Nearest-box features can change
  // only at a face crossing. In each resulting piece, squared
  // sphere-centre-to-box distance is an ordinary quartic.
  const a=toLocal(o.frame,s.pos);
  const [vx,vy,vz]=o.basis.map(b=>b.reduce((q,x,i)=>q+x*s.velocity[i],0));
  const local=a.map((v,i)=>[v,[vx,vy,vz][i],-.5*g*o.basis[i][2]]);
  const points=[0,s.dt];
  for(const [i,p] of local.entries())for(const wall of [o.min[i],o.max[i]])
    points.push(...roots(add(p,[-wall]),0,s.dt));
  points.sort((a,b)=>a-b);
  function d2(t) {
    return local.reduce((acc,p,i)=>{
      const v=at(p,t), gap=Math.max(o.min[i]-v,0,v-o.max[i]);
      return acc+gap*gap;
    },0);
  }
  let best={t:0,d2:d2(0)};
  function inspect(t){const d=d2(t);if(d<best.d2)best={t,d2:d};}
  inspect(s.dt);
  for(let i=1;i<points.length;i++){
    const t0=points[i-1],t1=points[i],mid=(t0+t1)/2;
    inspect(t0);inspect(t1);
    if(t1-t0<1e-11) continue;
    let distance=[0];
    for(const [j,p] of local.entries()){
      const x=at(p,mid), v=x<o.min[j]?add(p,[-o.min[j]]):x>o.max[j]?add(p,[-o.max[j]]):null;
      if(v) distance=add(distance,mult(v,v));
    }
    for(const t of roots(derivative(distance),t0,t1))inspect(t);
  }
  return {atS:s.fromS+best.t,distanceM:Math.sqrt(best.d2)};
}

export function install({GtaError}) {
  const models=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('prop toss: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function plan(input) {
    fields(input,['start','catch','radiusM','timesS','bounceMarks','bounce','floorZ','gravity','maxSpeedMps',
      'maxCatchSpeedMps','obstacles','clearanceM'],'spec');
    const {start,catch:target,radiusM,timesS,bounceMarks=[],bounce={},floorZ=0,gravity=9.81,maxSpeedMps=6,
      maxCatchSpeedMps=5,obstacles={},clearanceM=.02}=input;
    need(tuple(start,3,metres)&&tuple(target,3,metres)&&number(radiusM,.02,.5)&&number(floorZ,-metres,metres)&&
      number(gravity,4,14)&&number(maxSpeedMps,.4,8)&&number(maxCatchSpeedMps,.2,8)&&number(clearanceM,0,.5),
      'invalid geometry or low-speed scenic model settings');
    const floor=floorZ+radiusM, h0=start[2]-floor, h1=target[2]-floor;
    need(number(h0,.05,8)&&number(h1,.05,8)&&norm(sub(start,target).slice(0,2))<=12,
      'release and catch must be above the model floor, with up to 12 m horizontal separation');
    need(Array.isArray(timesS)&&timesS.length>=1&&timesS.length<=8&&[...timesS].every(x=>number(x,.15,3))&&
      new Set(timesS).size===timesS.length,'choose 1–8 distinct catch times from .15 to 3 s');
    fields(bounce,['vertical','horizontal'],'bounce coefficients');
    const {vertical:e=.65,horizontal:f=.8}=bounce;
    need(number(e,.2,.9)&&number(f,.2,1),'bounce retention outside the ordinary scenic model');
    need(Array.isArray(bounceMarks)&&bounceMarks.length<=2,'choose no more than two bounces');
    const marks=[...bounceMarks].map((m,i)=>{
      fields(m,['id','near','withinM','windowS'],'bounce mark');
      const {id='bounce'+(i+1),near,withinM=.15,windowS=[0,3]}=m;
      need(label(id)&&(near===undefined||tuple(near,2,metres))&&number(withinM,.001,2)&&
        tuple(windowS,2,3)&&windowS[0]>=0&&windowS[0]<windowS[1],'invalid optional bounce location/time bounds');
      return {id,near:near?[...near]:null,with:withinM,window:[...windowS]};
    });
    need(new Set(marks.map(m=>m.id)).size===marks.length,'duplicate bounce names');
    need(obj(obstacles)&&Object.keys(obstacles).length<=12&&Object.keys(obstacles).every(label),'choose up to twelve named obstacles');
    const boxes=Object.entries(obstacles).map(([id,o])=>{
      fields(o,['pos','rotDeg','box'],'obstacle');
      const {pos,rotDeg=[0,0,0],box}=o;
      fields(box,['min','max'],'obstacle box');
      need(tuple(pos,3,metres)&&tuple(rotDeg,3,360)&&tuple(box.min,3,50)&&tuple(box.max,3,50)&&
        box.min.every((v,i)=>box.max[i]-v>=.001),'invalid oriented obstacle');
      const f=axesFromRotation(rotDeg);
      return {id,min:[...box.min],max:[...box.max],frame:{pos:[...pos],...f},basis:[f.right,f.forward,f.up]};
    });

    const search={times:timesS.length,roots:0,constrained:0,obstacleChecks:0,candidates:[],examples:[]};
    const out=(state,extra)=>({...scope(),state,search,limits:limits(),...extra});
    let best=null;
    const g=gravity, n=marks.length;
    const W=[h0,0,g/2]; // t * magnitude of initial floor-impact speed
    const retaining=Array.from({length:Math.max(0,n-1)},(_,i)=>e**(i+1)).reduce((a,b)=>a+b,0);
    for(const T of [...timesS].sort((a,b)=>a-b)) {
      // t * time remaining from the final bounce to the catch.
      const R=add([0,T,-1],W,-2*retaining/g);
      const eq=add(add(mult(W,R).map(v=>v*e**n),mult(R,R),-.5*g),[0,0,-h1]);
      const first=n?roots(eq,.015,T):[null];
      const record={atS:T,roots:first.length,planned:0};
      search.candidates.push(record);
      search.roots+=first.length;
      const miss=(reason,detail={})=>{
        search.constrained++;
        if(search.examples.length<8) search.examples.push({catchS:T,reason,...detail});
      };
      for(const root of first) {
        const dts=[],init=n?(.5*g*root-h0/root):(h1-h0+.5*g*T*T)/T;
        const w=n?h0/root+.5*g*root:null;
        if(n) {
          dts.push(root);
          for(let i=1;i<n;i++) dts.push(2*w*e**i/g);
          const last=T-dts.reduce((x,y)=>x+y,0);
          if(last<.015||last>=2*w*e**n/g-eps){miss('bounce-order');continue;}
          dts.push(last);
        } else dts.push(T);
        const horizontalTime=dts.reduce((s,t,i)=>s+t*f**i,0);
        const horizontal=sub(target,start).slice(0,2).map(d=>d/horizontalTime);
        const segments=[],events=[];
        let arrived=[...start], fromS=0, reject=null, peak=0;
        for(const [i,dt] of dts.entries()){
          const s={fromS,dt,pos:[...arrived],velocity:[horizontal[0]*f**i,horizontal[1]*f**i,i?w*e**i:init]};
          segments.push(s);
          arrived=segmentPoint(s,dt,g);fromS+=dt;
          const ending=segmentVelocity(s,dt,g), speed=norm(ending);
          peak=Math.max(peak,norm(s.velocity),speed);
          if(i<n){
            const m=marks[i], xy=arrived.slice(0,2);
            if(Math.abs(arrived[2]-floor)>1e-6||ending[2]>=0){reject={reason:'bounce-not-on-floor',mark:m.id};break;}
            if(m.near&&norm(sub(xy,m.near))>m.with+eps||fromS<m.window[0]-eps||fromS>m.window[1]+eps) {
              reject={reason:'misses-bounce-mark',mark:m.id,atS:round(fromS),xy:outVec(xy)};break;
            }
            arrived[2]=floor;
            events.push({id:m.id,atS:round(fromS),pos:outVec(arrived),incomingMps:outVec(ending),
              outgoingMps:outVec([ending[0]*f,ending[1]*f,-ending[2]*e])});
          }else if(norm(sub(arrived,target))>1e-6||speed>maxCatchSpeedMps+eps) reject={reason:norm(sub(arrived,target))>1e-6?'catch-fit':'catch-speed'};
        }
        if(reject){miss(reject.reason,reject);continue;}
        if(peak>maxSpeedMps+eps){miss('prop-speed',{peakMps:round(peak)});continue;}
        let close=Infinity, obstacle=null;
        for(const s of segments) for(const b of boxes) {
          search.obstacleChecks++;
          const m=obstacleMinimum(s,b,g);
          if(m.distanceM<close){close=m.distanceM;obstacle={id:b.id,atS:round(m.atS),gapM:round(close-radiusM)};}
        }
        if(close<=radiusM+clearanceM+1e-7){miss('obstacle',obstacle);continue;}
        record.planned++;
        const p={T,segments,events,peak,obstacle};
        if(!best||p.peak<best.peak-eps||Math.abs(p.peak-best.peak)<=eps&&p.T<best.T) best=p;
      }
    }
    if(!best) return out('blocked',{blocked:{reason:'no-supplied-toss-fits'}});
    const result=out('planned',{durationS:best.T,radiusM,events:best.events,peakSpeedMps:round(best.peak),
      closestObstacle:best.obstacle,launchMps:outVec(best.segments[0].velocity)});
    models.set(result,{g,duration:best.T,segments:best.segments});
    return result;
  }

  function sample(original,atS,options={}) {
    const p=models.get(original);
    need(p,'use the original planned toss from this script');
    fields(options,['side'],'scrub settings');
    const {side='after'}=options;
    need(number(atS,0,p.duration)&&(side==='before'||side==='after'),'scrub time or impact side is invalid');
    let index=p.segments.findIndex(({fromS,dt})=>atS<=fromS+dt+eps);
    if(index<0)index=p.segments.length-1;
    const a=p.segments[index];
    if(side==='after'&&index+1<p.segments.length&&Math.abs(atS-a.fromS-a.dt)<=eps)index++;
    const s=p.segments[index],t=Math.min(s.dt,Math.max(0,atS-s.fromS));
    return {...scope(),state:'predicted',atS,side,segment:index,pos:outVec(segmentPoint(s,t,p.g)),velocityMps:outVec(segmentVelocity(s,t,p.g))};
  }
  return {globals:{propToss:{plan,at:sample}}};
}
