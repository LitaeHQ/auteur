// Plan the geometry of a slow fictional vehicle in a static drawn set.
// Never obtain a vehicle, send commands, find a game route, or infer actual handling.
const tags=['virtual vehicle blocking','parking mark','reverse','steering','staged vehicle','swept envelope','creative planning'];
const example='const s={stage:{center:[0,-2],half:[2,5]},vehicle:{wheelbaseM:2,widthM:1,frontM:.4,rearM:.5},start:{pos:[0,0],yawDeg:0},obstacles:{rail:{center:[1.35,-1],half:[.3,1]}}};';
export const api=[{
  name:'vehicleBlocking.plan',sig:'vehicleBlocking.plan({stage,obstacles={},vehicle,start,goal,clearanceM=.04,controls?,search?})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"authored-vehicle-model",steps?,final?,searched,exactGoalMarginM?,executed:false,visualConfirmed:null,runtimeTravel:null}',
  required:['state','source','visualConfirmed','runtimeTravel'],
  tags,example:example+'return vehicleBlocking.plan({...s,goal:{pos:[0,-3],yawDeg:0}})',
  summary:'Offline. Search an authored fictional vehicle model for a forward/reverse steering score between pose marks, checking the entire modeled rectangle through every straight or arc. Exact rear-axle integration; bounded quantized search, not proof no route exists. No game movement, traffic navigation, driving instructions, trailer or terrain. See docs/vehicle-blocking.md.',
},{
  name:'vehicleBlocking.review',sig:'vehicleBlocking.review({stage,obstacles={},vehicle,start,clearanceM=.04,moves:[{travelM,steerDeg}]})',
  returns:'{state:"planned"|"blocked"|"unresolved",source:"authored-vehicle-model",steps?,failure?,final?,executed:false,visualConfirmed:null,runtimeTravel:null}',
  required:['state','source','runtimeTravel'],
  tags,example:example+'return vehicleBlocking.review({...s,moves:[{travelM:-1,steerDeg:20}]})',
  summary:'Offline. Independently evaluate a supplied straight/arc score against a static authored stage and rectangular obstacles. Interior collisions and unproved narrow clearances stop the score. No game dispatch or safety verification.',
},{
  name:'vehicleBlocking.sample',sig:'vehicleBlocking.sample(originalPlan,[fraction,...])',
  returns:'{state:"modeled",frames:[{fraction,axle,center,yawDeg,gear}],executed:false,visualConfirmed:null,runtimeTravel:null}',
  required:['state','frames','runtimeTravel'],
  tags,example:example+'const r=vehicleBlocking.review({...s,moves:[{travelM:-1,steerDeg:20}]});return vehicleBlocking.sample(r,[0,.5,1])',
  summary:'Offline. Scrub an original successful plan/review by path-length fraction, not time. Separates rear axle and body center. Requires the exact result in the current invocation; no native, real pose, or speed prediction.',
}];

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const count=(a,lo,hi)=>Array.isArray(a)&&a.length>=lo&&a.length<=hi;
const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&[...a].every(x=>valid(x,lo,hi));
const eps=1e-9, rad=Math.PI/180, tau=2*Math.PI;
const flags={source:'authored-vehicle-model',executed:false,visualConfirmed:null,runtimeTravel:null};
const limits='Authored planar rectangle and exact constant-steer rear-axle curves only. No steering transition, acceleration, timing, handling, wheel slip, grade, live controls, physical safety or imagery.';
const sadd=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((r,n,i)=>r+n*b[i],0);
const norm=a=>Math.hypot(...a);
const wrap=a=>(a%tau+tau)%tau;
const absAngle=(a,b)=>Math.abs((b-a+3*Math.PI)%tau-Math.PI);
const axes=y=>({r:[Math.cos(y),Math.sin(y)],f:[-Math.sin(y),Math.cos(y)]});
const gear=s=>s<0?'reverse':'forward';

function atPose(p,s,k) {
  const turn=s*k;
  const h=turn/2;
  const sinch=Math.abs(h)<1e-7?1-h*h/6:Math.sin(h)/h;
  return {pos:sadd(p.pos,mul(axes(p.y+h).f,s*sinch)),y:wrap(p.y+turn)};
}
function onAxis(n,box) {
  return Math.abs(dot(n,box.r))*box.half[0]+Math.abs(dot(n,box.f))*box.half[1];
}
function gap(a,b) {
  const d=sub(a.pos,b.pos);
  return Math.max(...[a.r,a.f,b.r,b.f].map(n=>Math.abs(dot(n,d))-onAxis(n,a)-onAxis(n,b)));
}
function inside(a,b) {
  const d=sub(a.pos,b.pos);
  return Math.min(...[b.r,b.f].map((n,i)=>b.half[i]-Math.abs(dot(n,d))-onAxis(n,a)));
}
function heap() {
  const a=[],before=(x,y)=>x.rank<y.rank||x.rank===y.rank&&x.seq<y.seq;
  return {
    add(x) {let i=a.push(x)-1;
      while(i>0) {const j=(i-1)>>1;if(!before(x,a[j])) break;a[i]=a[j];i=j;}a[i]=x;},
    pop() {if(!a.length) return undefined;
      const best=a[0],x=a.pop();
      if(a.length){let i=0;
        while(2*i+1<a.length){let j=2*i+1;if(j+1<a.length&&before(a[j+1],a[j]))j++;
          if(!before(a[j],x))break;a[i]=a[j];i=j;}a[i]=x;}
      return best;},
  };
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x) throw new GtaError('vehicleBlocking: '+why);};
  function fields(x,allowed,label) {
    need(plain(x)&&Object.keys(x).every(k=>allowed.includes(k)),label+' has unexpected fields or is not an object');
  }
  function rectangle(r,label) {
    fields(r,['center','half','yawDeg'],label);
    const {center,half,yawDeg=0}=r;
    need(tuple(center,2,-1000,1000)&&tuple(half,2,.02,100)&&valid(yawDeg,-360,360),'invalid '+label+' rectangle');
    return {pos:[...center],half:[...half],...axes(yawDeg*rad)};
  }
  function pose(p,label) {
    const {pos,yawDeg}=p;
    need(tuple(pos,2,-1000,1000)&&valid(yawDeg,-360,360),'invalid '+label+' pose');
    return {pos:[...pos],y:wrap(yawDeg*rad)};
  }
  function setup(spec,extra) {
    fields(spec,['stage','obstacles','vehicle','start','clearanceM',...extra],'spec');
    const {stage,obstacles={},vehicle,start,clearanceM=.04}=spec;
    const floor=rectangle(stage,'stage');
    need(plain(obstacles),'obstacles needs a named map');
    const names=Object.keys(obstacles);
    need(names.length<=16&&names.every(named)&&new Set(names.map(x=>x.toLowerCase())).size===names.length,'choose up to 16 distinct obstacle names');
    const obs=names.sort().map(n=>[n,rectangle(obstacles[n],n)]);
    fields(vehicle,['wheelbaseM','widthM','frontM','rearM','maxSteerDeg'],'vehicle');
    const {wheelbaseM,widthM,frontM,rearM,maxSteerDeg=38}=vehicle;
    need(valid(wheelbaseM,.2,12)&&valid(widthM,.2,6)&&valid(frontM,0,6)&&valid(rearM,0,6)&&valid(maxSteerDeg,1,55),'invalid modeled vehicle dimensions or steer limit');
    need(valid(clearanceM,.005,2),'clearanceM must be between .005 and 2');
    fields(start,['pos','yawDeg'],'start');
    const q=pose(start,'start'),fp=wheelbaseM+frontM,back=rearM,half=[widthM/2,(fp+back)/2],offset=(fp-back)/2;
    const radius=Math.hypot(half[0],Math.max(fp,back));
    let checked=0;
    const center=p=>sadd(p.pos,mul(axes(p.y).f,offset));
    function status(p) {
      checked++;
      const h={pos:center(p),half,...axes(p.y)};
      let lo=inside(h,floor),against='stage-boundary';
      for(const [name,b] of obs) {
        const d=gap(h,b);
        if(d<lo){lo=d;against=name;}
      }
      return {margin:lo,against};
    }
    function sweep(p,s,k,maxChecks) {
      const rate=1+radius*Math.abs(k);
      function certify(a,b,depth) {
        if(checked>=maxChecks) return {why:'sweep-budget'};
        const f=(a+b)/2,{margin,against}=status(atPose(p,s*f,k));
        if(margin<=eps) return {why:'envelope-intersection',fraction:f,against,marginM:margin};
        const bound=margin-rate*Math.abs(s)*(b-a)/2;
        if(bound>=clearanceM) return {lo:bound};
        if(margin<clearanceM||depth>=12) return {why:'clearance-not-proved',fraction:f,against,marginM:margin};
        const l=certify(a,f,depth+1);
        if(l.why) return l;
        const r=certify(f,b,depth+1);
        return r.why?r:{lo:Math.min(l.lo,r.lo)};
      }
      return certify(0,1,0);
    }
    const curvature=a=>Math.tan(a*rad)/wheelbaseM;
    const asPose=p=>({axle:[...p.pos],center:center(p),yawDeg:p.y/rad});
    return {q,curvature,clearanceM,status,sweep,asPose,maxSteerDeg,get checked(){return checked;}};
  }

  function terminal(ctx,search) {
    const {margin,against}=ctx.status(ctx.q);
    if(margin<ctx.clearanceM) return {...flags,state:margin<=eps?'blocked':'unresolved',
      failure:{why:margin<=eps?'start-envelope-intersection':'start-clearance-not-proved',against,marginM:margin},
      ...(search?{searched:{cells:0,envelopes:ctx.checked}}:{}),limits};
    return null;
  }

  function output(ctx,path,extra={}) {
    const rows=path.map(({s,a,k,p,end,lo})=>({travelM:s,steerDeg:a,gear:gear(s),
      startAxle:[...p.pos],endAxle:[...end.pos],endYawDeg:end.y/rad,clearanceLowerBoundM:lo}));
    const total=path.reduce((r,n)=>r+Math.abs(n.s),0);
    const final=ctx.asPose(path.at(-1)?.end??ctx.q);
    const o={...flags,state:'planned',steps:rows,final,pathM:total,...extra,limits};
    originals.set(o,{asPose:ctx.asPose,path,total,initial:ctx.q});
    return o;
  }

  function review(spec) {
    const ctx=setup(spec,['moves']),{moves}=spec;
    need(count(moves,1,32),'review needs 1..32 authored moves');
    const moveset=[...moves].map(m=>{
      fields(m,['travelM','steerDeg'],'move');
      const {travelM,steerDeg}=m;
      need(valid(Math.abs(travelM),.025,8)&&Number.isFinite(travelM)&&valid(steerDeg,-ctx.maxSteerDeg,ctx.maxSteerDeg),
        'move travel must be nonzero 0.025..8 m and steering must stay within the modeled limit');
      return {s:travelM,a:steerDeg};
    });
    const first=terminal(ctx,false);
    if(first) return first;
    let p=ctx.q;
    const path=[];
    for(const [i,{s,a}] of moveset.entries()) {
      const k=ctx.curvature(a),swept=ctx.sweep(p,s,k,120000);
      if(swept.why) return {...flags,state:swept.why==='envelope-intersection'?'blocked':'unresolved',
        failure:{index:i,...swept},limits};
      const end=atPose(p,s,k);
      path.push({p,end,s,a,k,lo:swept.lo});p=end;
    }
    return output(ctx,path);
  }

  function plan(spec) {
    const ctx=setup(spec,['goal','controls','search']),{goal,controls={},search={}}=spec;
    fields(goal,['pos','yawDeg','posTolM','yawTolDeg'],'goal');
    const end=pose(goal,'goal'),{posTolM=.15,yawTolDeg=5}=goal;
    need(valid(posTolM,.02,2)&&valid(yawTolDeg,.5,30),'goal needs bounded position/yaw tolerances');
    fields(controls,['steerDeg','travelM','maxSegments'],'controls');
    const turn=Math.min(30,ctx.maxSteerDeg);
    const {steerDeg:angles=[-turn,0,turn],travelM:lengths=[-.75,.75],maxSegments=24}=controls;
    need(count(angles,1,7)&&angles.every(a=>valid(a,-ctx.maxSteerDeg,ctx.maxSteerDeg))&&new Set(angles).size===angles.length,
      'choose 1..7 distinct steer choices within the modeled limit');
    need(count(lengths,1,5)&&lengths.every(v=>Number.isFinite(v)&&valid(Math.abs(v),.15,3))&&new Set(lengths).size===lengths.length,
      'choose 1..5 distinct signed travel lengths with magnitudes 0.15..3 m');
    need(Number.isInteger(maxSegments)&&valid(maxSegments,1,32),'choose a maxSegments between 1 and 32');
    fields(search,['gridM','gridDeg','maxStates','maxChecks','reverseCost','switchCost'],'search');
    const {gridM=.18,gridDeg=8,maxStates=5000,maxChecks=250000,reverseCost=1.1,switchCost=.35}=search;
    need(valid(gridM,.04,1)&&valid(gridDeg,2,40)&&Number.isInteger(maxStates)&&valid(maxStates,1,12000)
      &&Number.isInteger(maxChecks)&&valid(maxChecks,50,500000)&&valid(reverseCost,1,4)&&valid(switchCost,0,10),'invalid bounded search settings');
    const first=terminal(ctx,true);
    if(first) return first;
    const goalMargin=ctx.status(end).margin, exactGoalMarginM=goalMargin;
    const controlsList=angles.flatMap(a=>lengths.map(s=>({a,s,k:ctx.curvature(a)})));
    const biggest=Math.max(...controlsList.map(n=>Math.abs(n.k)));
    const headings=Math.round(360/gridDeg);
    const metric=p=>({posM:norm(sub(p.pos,end.pos)),yawDeg:absAngle(p.y,end.y)/rad});
    const key=(p,dir)=>p.pos.map(n=>Math.round(n/gridM)).join('/')+'/'+(Math.round(p.y/tau*headings)%headings)+'/'+dir;
    function hint({posM,yawDeg}) {
      return Math.max(0,posM-posTolM,biggest>0?(yawDeg-yawTolDeg)*rad/biggest:0);
    }
    const queue=heap(),costs=new Map();
    const startKey=key(ctx.q,0);
    let seq=0,expanded=0,stopped=null;
    const initialError=metric(ctx.q);
    const seed={p:ctx.q,dir:0,cost:0,depth:0,k:startKey,seq:seq++,rank:hint(initialError),error:initialError};
    costs.set(startKey,0);
    queue.add(seed);
    let closest=seed;
    const rejected={};
    const searched=()=>({cells:expanded,envelopes:ctx.checked,rejected});
    for(;;) {
      const row=queue.pop();
      if(!row) break;
      if(row.cost>costs.get(row.k)+eps) continue;
      if(hint(row.error)<hint(closest.error)) closest=row;
      if(row.error.posM<=posTolM&&row.error.yawDeg<=yawTolDeg) {
        const path=[];
        for(let r=row;r.segment;r=r.prev) path.push(r.segment);
        return output(ctx,path.reverse(),{exactGoalMarginM,goalError:row.error,searched:searched()});
      }
      if(expanded>=maxStates){stopped='node-budget';break;}
      expanded++;
      if(row.depth===maxSegments) continue;
      for(const c of controlsList) {
        const dir=Math.sign(c.s), target=atPose(row.p,c.s,c.k),error=metric(target);
        const id=error.posM<=posTolM&&error.yawDeg<=yawTolDeg?'@goal/'+dir:key(target,dir);
        const cost=row.cost+Math.abs(c.s)*(dir===-1?reverseCost:1)+(row.dir!==0&&row.dir!==dir?switchCost:0);
        if(cost>=(costs.get(id)??Infinity)-eps) continue;
        const swept=ctx.sweep(row.p,c.s,c.k,maxChecks);
        if(swept.why) {
          rejected[swept.why]=(rejected[swept.why]??0)+1;
          if(swept.why==='sweep-budget'){stopped=swept.why;break;}
          continue;
        }
        costs.set(id,cost);
        queue.add({p:target,dir,cost,depth:row.depth+1,k:id,seq:seq++,rank:cost+hint(error),error,prev:row,
          segment:{...c,p:row.p,end:target,lo:swept.lo}});
      }
      if(stopped) break;
    }
    return {...flags,state:'unresolved',reason:stopped??'discretized-search-found-no-route',exactGoalMarginM,
      closest:closest.error,searched:searched(),limits};
  }

  function sample(result,at) {
    const u=originals.get(result);
    need(u,'sample requires an original successful plan/review in this invocation');
    need(count(at,1,8)&&[...at].every(f=>valid(f,0,1)),'sample needs 1..8 path fractions in 0..1');
    return {...flags,state:'modeled',frames:[...at].map(fraction=>{
      let p=u.initial, rem=u.total*fraction, dir='stationary';
      for(const x of u.path) {
        dir=gear(x.s);
        if(rem<=Math.abs(x.s)+eps) {p=atPose(x.p,Math.sign(x.s)*Math.min(rem,Math.abs(x.s)),x.k);break;}
        rem-=Math.abs(x.s);p=x.end;
      }
      return {fraction,...u.asPose(p),gear:dir};
    })};
  }
  return {globals:{vehicleBlocking:{plan,review,sample}}};
}
