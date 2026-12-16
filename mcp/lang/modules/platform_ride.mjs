// Author a purely virtual level-stage transfer onto a moving scenic platform.
import {types} from 'node:util';

const example='const p=platformRide.plan({durationS:6,boardS:.8,exitS:.8,minRideS:1.2,departuresS:[0,1.5],leavesS:[3,4],joinReachM:1.2,stage:{from:[0,0,0],to:[2.5,0,0]},platform:{start:[-2,0,0],velocityMps:[1,0],yawDeg:0,spinDegPerS:18,halfM:[.8,.7],markM:[0,.2]}});';
const tags=['moving stage','turntable rider','boarding marker','timed dismount','moving coordinate frame','scenic platform','performance proxy','offline'];
export const api=[
  {name:'platformRide.plan',tags,sig:'platformRide.plan({durationS,boardS,exitS,minRideS,departuresS,leavesS,stage,platform,joinReachM=1.2,performer={},columns={}})',returns:'{state,reason?,schedule?,boundaries?,search,model,executed:false,visualConfirmed:null}',required:['state','search','executed'],
    summary:'Offline. Choose and rehearse a level fictional actor transfer onto a moving/turning platform, hold a deck-local mark, and dismount to a fixed mark. Checks continuous proxy clearance against supplied columns and authored speed/yaw limits, not walking, dynamic support or game behavior. See docs/platform-ride.md.',example:example+'\nreturn p;'},
  {name:'platformRide.at',tags,sig:'platformRide.at(originalPlan,atS)',returns:'{state,atS,phase,position,yawDeg,speedMps,yawRateDegPerS,platform,markLock,executed:false,visualConfirmed:null}',required:['state','phase','position','yawDeg','executed'],
    summary:'Offline. Scrub the authored actor and deck world poses, with the modeled deck lock active only between boarding completion and the dismount start.',example:example+'\nreturn p.state==="planned"?platformRide.at(p,2.5):p;'},
  {name:'platformRide.compare',tags,sig:'platformRide.compare(originalPlan,{samples,maxGapS=.25,positionM=.08,yawDeg=5})',returns:'{state,failedCount,missing,largestGapS,maxErrors,source,executed:false,visualConfirmed:null}',required:['state','failedCount','missing','executed'],
    summary:'Offline. Compare independent supplied actor and platform poses against a successful model. Audits the deck-local actor lock as well as both world tracks. Sparse evidence cannot pass; no provenance or live evidence is established.',example:example+'\nreturn p.state==="planned"?platformRide.compare(p,{samples:[]}):p;'}
];

const EPS=1e-8,MAX_QUEUE=12000,MIN_SPAN=.0004,RAD=Math.PI/180;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const norm=([x,y])=>Math.hypot(x,y);
const sub=([x,y],[a,b])=>[x-a,y-b];
const add=([x,y],[a,b])=>[x+a,y+b];
const mul=([x,y],s)=>[x*s,y*s];
const spin=([x,y],r)=>[Math.cos(r)*x-Math.sin(r)*y,Math.sin(r)*x+Math.cos(r)*y];
const wrap=a=>((a+180)%360+360)%360-180;
const dotBox=(p,c)=>Math.hypot(...p.map((x,i)=>Math.max(c.min[i]-x,x-c.max[i],0)));
const rounded=x=>Math.round(x*1e8)/1e8||0;
const rv=v=>v.map(rounded);
const flags=(source='provided-model')=>({source,executed:false,gameContact:null,worldClearance:null,visualConfirmed:null});
const goodName=k=>/^[a-z][a-z0-9_-]{0,23}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const tuple=(v,n,min,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>number(x,min,max));
function platform(m,t) {
  const centre=add(m.center,mul(m.velocity,t));
  const yaw=m.yaw+m.spin*t;
  const offset=spin(m.mark,yaw*RAD);
  return {centre,yaw,mark:add(centre,offset),v:add(m.velocity,mul([-offset[1],offset[0]],m.spin*RAD))};
}
function weights(u) {
  return [u*u*u*(10+u*(-15+6*u)),30*u*u*(1-u)*(1-u)];
}
function world(m,phase,t) {
  const base=platform(m,t), movingYaw=base.yaw+m.markYaw;
  if(phase.kind==='ride')return {p:base.mark,v:base.v,yaw:movingYaw,turn:m.spin,base};
  if(phase.kind==='startWait'||phase.kind==='endWait')return {p:phase.fixed,v:[0,0],yaw:phase.fixedYaw,turn:0,base};
  const d=phase.end-phase.start, u=Math.max(0,Math.min(1,(t-phase.start)/d)), [u5,du5]=weights(u);
  const a=phase.kind==='board'?u5:1-u5, rate=(phase.kind==='board'?du5:-du5)/d;
  const offset=sub(base.mark,phase.fixed);
  return {p:add(phase.fixed,mul(offset,a)),v:add(mul(offset,rate),mul(base.v,a)),
    yaw:phase.fixedYaw+a*(movingYaw-phase.fixedYaw),turn:rate*(movingYaw-phase.fixedYaw)+a*m.spin,base};
}
function makePhases(m,boardStart,leave) {
  const complete=boardStart+m.boardS, off=leave+m.exitS;
  const yawNear=(y,t)=>{const a=m.yaw+m.spin*t+m.markYaw;return a+wrap(y-a);};
  const input={fixed:m.from,fixedYaw:yawNear(m.fromYaw,complete)}, output={fixed:m.to,fixedYaw:yawNear(m.toYaw,leave)};
  return [{kind:'startWait',start:0,end:boardStart,...input},{kind:'board',start:boardStart,end:complete,...input},
    {kind:'ride',start:complete,end:leave},{kind:'dismount',start:leave,end:off,...output},
    {kind:'endWait',start:off,end:m.duration,...output}];
}
function phaseAt(phases,t) {
  // At a boundary, use the next phase; at the curtain use the actual last phase, including zero-length end wait.
  return phases.find(q=>t<q.end)||phases.at(-1);
}
function derivativeBounds(m,phase) {
  if(phase.kind==='startWait'||phase.kind==='endWait')return [0,0];
  const w=Math.abs(m.spin*RAD), r=norm(m.mark), a=r*w*w;
  if(phase.kind==='ride')return [a,0];
  const d=phase.end-phase.start;
  const g=Math.max(norm(sub(platform(m,phase.start).centre,phase.fixed)),norm(sub(platform(m,phase.end).centre,phase.fixed)))+r;
  const y=Math.max(...[phase.start,phase.end].map(t=>Math.abs(m.yaw+m.spin*t+m.markYaw-phase.fixedYaw)));
  // sup(S')=1.875, sup |S''|=10/sqrt(3)<6 on [0,1].
  return [6*g/(d*d)+3.75*(norm(m.velocity)+r*w)/d+a,6*y/(d*d)+3.75*Math.abs(m.spin)/d];
}
function certify(m,phases,work) {
  for(const phase of phases) {
    const [maxAcc,maxYawAcc]=derivativeBounds(m,phase);
    const stack=[[phase.start,phase.end]];
    let undecided=null;
    const witness=(t)=>{
      const w=world(m,phase,t), speed=norm(w.v), turn=Math.abs(w.turn);
      if(speed>m.speed+EPS)return {reason:'root-speed',atS:rounded(t),value:rounded(speed),limit:m.speed};
      if(turn>m.turn+EPS)return {reason:'yaw-rate',atS:rounded(t),value:rounded(turn),limit:m.turn};
      const gaps=m.columns.map(c=>dotBox(w.p,c)-m.radius-m.gap);
      const bad=gaps.findIndex(g=>g < -EPS);
      if(bad>=0)return {reason:'column-intersection',column:m.columns[bad].id,atS:rounded(t),value:rounded(gaps[bad]),limit:0};
      return {speed,turn,gaps};
    };
    for(const t of new Set([phase.start,phase.end])) {
      const q=witness(t);
      if(q.reason)return {state:'blocked',phase:phase.kind,...q};
    }
    while(stack.length) {
      if(++work.spans>MAX_QUEUE)return {state:'inconclusive',phase:phase.kind,reason:'certification-budget'};
      const [a,b]=stack.pop(), t=(a+b)/2,h=(b-a)/2;
      const q=witness(t);
      if(q.reason)return {state:'blocked',phase:phase.kind,...q};
      const v=q.speed+h*maxAcc, r=q.turn+h*maxYawAcc;
      if(v<=m.speed+EPS&&r<=m.turn+EPS&&q.gaps.every(g=>g+EPS>=h*v))continue;
      if(b-a<MIN_SPAN){undecided={state:'inconclusive',phase:phase.kind,reason:'near-limit-between-samples',atS:rounded(t)};continue;}
      stack.push([t,b],[a,t]);
    }
    if(undecided)return undecided;
  }
  return {state:'planned'};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=msg=>{throw new GtaError('platformRide: '+msg);};
  // Cross-realm caller data becomes an inert, bounded tree, with no getters.
  function copy(v,b={n:6000},d=0) {
    if(--b.n<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||types.isProxy(v))fail('expected plain data');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    if(Array.isArray(v)) {
      if(!number(v.length,0,256)||Object.keys(desc).length!==v.length+1)fail('expected dense bounded array');
      return Array.from({length:v.length},(_,i)=>{if(!desc[i]||!('value' in desc[i]))fail('invalid array element');return copy(desc[i].value,b,d+1);});
    }
    if(Object.getPrototypeOf(v)!==null&&Object.getPrototypeOf(Object.getPrototypeOf(v))!==null)fail('expected record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)) {
      if(!goodName(k)||!('value' in q))fail('invalid field '+k);
      out[k]=copy(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!number(v,a,b))fail('invalid '+label);return v;}
  function vector(v,d,a,b,label){if(!tuple(v,d,a,b))fail('invalid '+label);return v;}
  function parse(raw) {
    const a=copy(raw);
    fields(a,['durationS','boardS','exitS','minRideS','departuresS','leavesS','stage','platform','joinReachM','performer','columns'],'spec');
    const {stage:s,platform:p,performer:f={},columns:c={}}=a;
    const duration=bounded(a.durationS,1,25,'durationS'), boardS=bounded(a.boardS,.15,4,'boardS'),
      exitS=bounded(a.exitS,.15,4,'exitS'),minRideS=bounded(a.minRideS,.15,20,'minRideS');
    const times=(v,label)=>{
      if(!Array.isArray(v)||v.length<1||v.length>12||v.some(x=>!number(x,0,duration))||new Set(v).size!==v.length)fail('invalid '+label);
      return v;
    };
    fields(s,['from','to','fromYawDeg','toYawDeg'],'stage');
    fields(p,['start','velocityMps','yawDeg','spinDegPerS','halfM','markM','markYawDeg'],'platform');
    fields(f,['radiusM','gapM','maxSpeedMps','maxTurnDegPerS'],'performer');
    const from=vector(s.from,3,-250,250,'stage from'),to=vector(s.to,3,-250,250,'stage to'),c0=vector(p.start,3,-250,250,'platform start');
    // Equal-height transfers are a deliberate scope boundary rather than a guessed floor change.
    if(Math.abs(from[2]-c0[2])>EPS||Math.abs(to[2]-c0[2])>EPS)fail('stage and deck must have the same supplied level');
    if(!plain(c)||Object.keys(c).length>12)fail('choose at most twelve columns');
    const columns=Object.entries(c).map(([id,q])=>{
      fields(q,['min','max'],'column '+id);
      const min=vector(q.min,2,-250,250,'column min'),max=vector(q.max,2,-250,250,'column max');
      if(min.some((x,i)=>x>=max[i]))fail('invalid column dimensions');
      return {id,min,max};
    });
    const half=vector(p.halfM,2,.12,12,'deck half size'), mark=vector(p.markM,2,-12,12,'deck mark'),
      radius=bounded(f.radiusM??.24,.05,1,'performer radius'), gap=bounded(f.gapM??.04,0,1,'gap');
    return {duration,boardS,exitS,minRideS,departures:times(a.departuresS,'departuresS'),leaves:times(a.leavesS,'leavesS'),
      joinReach:bounded(a.joinReachM??1.2,.08,4,'join reach'),from:from.slice(0,2),to:to.slice(0,2),z:c0[2],
      fromYaw:bounded(s.fromYawDeg??0,-360,360,'from yaw'),toYaw:bounded(s.toYawDeg??0,-360,360,'to yaw'),
      center:c0.slice(0,2),velocity:vector(p.velocityMps,2,-3,3,'deck translation'),yaw:bounded(p.yawDeg??0,-360,360,'deck yaw'),
      spin:bounded(p.spinDegPerS??0,-90,90,'deck spin'),half,mark,markYaw:bounded(p.markYawDeg??0,-360,360,'deck-local yaw'),
      radius,gap,speed:bounded(f.maxSpeedMps??3,.1,8,'root speed cap'),turn:bounded(f.maxTurnDegPerS??250,5,540,'yaw rate cap'),columns};
  }
  function atWithModel(m,phases,t) {
    const phase=phaseAt(phases,t),w=world(m,phase,t);
    return {state:'predicted',atS:rounded(t),phase:phase.kind,position:[...rv(w.p),m.z],yawDeg:rounded(wrap(w.yaw)),
      speedMps:rounded(norm(w.v)),velocityMps:[...rv(w.v),0],yawRateDegPerS:rounded(w.turn),
      platform:{position:[...rv(w.base.centre),m.z],yawDeg:rounded(wrap(w.base.yaw))},
      markLock:phase.kind==='ride'?{deckXY:rv(m.mark),deckYawDeg:rounded(wrap(m.markYaw)),physicalSupport:null}:null,...flags()};
  }
  function plan(raw) {
    const m=parse(raw), room=Math.min(...m.half.map((v,i)=>v-Math.abs(m.mark[i])-m.radius-m.gap));
    const work={spans:0}, search={candidates:0,certifiedRejects:0,unresolved:0,spans:0};
    const model={support:'authored deck lock only',deckEdgeMarginM:rounded(room),checkedColumns:m.columns.length};
    if(room<-EPS)return {state:'blocked',reason:'deck-mark-footprint-exceeds-deck',model,search,...flags()};
    const pairs=m.departures.flatMap(start=>m.leaves.map(leave=>({start,leave}))).sort((a,b)=>a.leave-b.leave||a.start-b.start);
    const reasons=[];
    for(const {start,leave} of pairs) {
      search.candidates++;
      const boardAt=start+m.boardS, offAt=leave+m.exitS;
      let report;
      if(leave-boardAt+EPS<m.minRideS||offAt>m.duration)report={state:'blocked',reason:'schedule-window'};
      else {
        const boardGap=norm(sub(platform(m,boardAt).mark,m.from)),exitGap=norm(sub(platform(m,leave).mark,m.to));
        if(boardGap>m.joinReach+EPS||exitGap>m.joinReach+EPS)
          report={state:'blocked',reason:'dock-distance',boardGapM:rounded(boardGap),exitGapM:rounded(exitGap),limitM:m.joinReach};
        else {
          const phases=makePhases(m,start,leave);
          report=certify(m,phases,work);
          if(report.state==='planned') {
            search.spans=Math.min(work.spans,MAX_QUEUE);
            const schedule={boardStartS:rounded(start),rideStartS:rounded(boardAt),dismountStartS:rounded(leave),
              endWaitStartS:rounded(offAt),durationS:m.duration,boardGapM:rounded(boardGap),exitGapM:rounded(exitGap)};
            const r={state:'planned',model,schedule,search,reasons,firstFeasibleBy:['earliest dismount start','earliest board start'],
              optimalAmongSuppliedTimes:search.unresolved===0,...flags()};
            plans.set(r,{m,phases});
            return r;
          }
        }
      }
      if(report.state==='blocked')search.certifiedRejects++;
      else search.unresolved++;
      if(reasons.length<6)reasons.push({boardStartS:start,dismountStartS:leave,...report});
      if(work.spans>MAX_QUEUE)break;
    }
    search.spans=Math.min(work.spans,MAX_QUEUE);
    return {state:search.unresolved?'inconclusive':'blocked',
      reason:search.unresolved?'certification-incomplete':'no-feasible-supplied-times',model,search,reasons,...flags()};
  }
  function get(p){const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');return v;}
  function at(p,t) {
    const {m,phases}=get(p);
    bounded(t,0,m.duration,'scrub time');
    return atWithModel(m,phases,t);
  }
  function compare(p,raw) {
    const {m,phases}=get(p), a=copy(raw);
    fields(a,['samples','maxGapS','positionM','yawDeg'],'comparison');
    const g=bounded(a.maxGapS??.25,.04,1,'max gap'), limit=bounded(a.positionM??.08,.005,.5,'position tolerance'),
      tol=bounded(a.yawDeg??5,.25,30,'yaw tolerance');
    if(!Array.isArray(a.samples)||a.samples.length>160)fail('choose up to 160 ordered supplied samples');
    let prior=-Infinity,largestGap=0, failedCount=0;
    const missing=[], failures=[], countByPhase={startWait:0,board:0,ride:0,dismount:0,endWait:0};
    const maxima={performerM:0,performerYawDeg:0,deckM:0,deckYawDeg:0,lockedRelativeM:null,lockedRelativeYawDeg:null};
    const ts=[];
    for(const row of a.samples) {
      fields(row,['atS','position','yawDeg','platform'],'sample');
      const t=bounded(row.atS,0,m.duration,'sample time');
      if(t<=prior)fail('sample times must be strictly increasing');
      if(Number.isFinite(prior))largestGap=Math.max(largestGap,t-prior);
      prior=t;ts.push(t);
      fields(row.platform,['position','yawDeg'],'sample platform');
      const p3=vector(row.position,3,-500,500,'sample performer position'),
        d3=vector(row.platform.position,3,-500,500,'sample deck position'),
        py=bounded(row.yawDeg,-360,360,'sample performer yaw'),dy=bounded(row.platform.yawDeg,-360,360,'sample deck yaw');
      const q=atWithModel(m,phases,t), e3=(u,v)=>Math.hypot(...u.map((x,i)=>x-v[i]));
      countByPhase[q.phase]++;
      const vals={performerM:e3(p3,q.position),performerYawDeg:Math.abs(wrap(py-q.yawDeg)),
        deckM:e3(d3,q.platform.position),deckYawDeg:Math.abs(wrap(dy-q.platform.yawDeg))};
      if(q.phase==='ride') {
        const local=spin(sub(p3,d3),-dy*RAD);
        vals.lockedRelativeM=Math.hypot(...sub(local,m.mark),p3[2]-d3[2]);
        vals.lockedRelativeYawDeg=Math.abs(wrap(py-dy-m.markYaw));
      }
      const wrong=[];
      for(const [k,error] of Object.entries(vals)) {
        maxima[k]=Math.max(maxima[k]??0,error);
        if(error>(k.endsWith('Deg')?tol:limit)+EPS)wrong.push(k);
      }
      if(wrong.length){failedCount++;if(failures.length<8)failures.push({atS:t,phase:q.phase,wrong});}
    }
    if(!ts.length)largestGap=m.duration;
    else largestGap=Math.max(largestGap,ts[0],m.duration-ts.at(-1));
    if(!ts.length||ts[0]>g/2+EPS||m.duration-ts.at(-1)>g/2+EPS)missing.push('curtain-brackets');
    if(largestGap>g+EPS)missing.push('sampling-gap');
    for(const q of phases) {
      const d=q.end-q.start;
      if(d>EPS&&['board','ride','dismount'].includes(q.kind)) {
        if(!ts.some(t=>t>q.start+EPS&&t<q.end-EPS))missing.push(q.kind+'-interior');
        if(!ts.some(t=>Math.abs(t-q.start)<=Math.min(g/2,d/4)+EPS)||!ts.some(t=>Math.abs(t-q.end)<=Math.min(g/2,d/4)+EPS))
          missing.push(q.kind+'-transition-brackets');
      }
    }
    return {state:failedCount?'mismatch':missing.length?'inconclusive':'sampled-model-match',failedCount,missing,failures,
      largestGapS:rounded(largestGap),maxErrors:Object.fromEntries(Object.entries(maxima).map(([k,v])=>[k,v===null?v:rounded(v)])),
      countByPhase,continuousObservation:null,...flags('supplied-unverified-samples')};
  }
  return {globals:{platformRide:{plan,at,compare}}};
}
