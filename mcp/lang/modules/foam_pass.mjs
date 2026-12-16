// Plan a small, soft fictional rehearsal prop meeting an authored moving hand.
import {isProxy} from 'node:util/types';
const tags=['soft toy rehearsal','moving receive mark','foam prop exchange','hand velocity match','continuous arrival window','scenic arc','offline'];
const example='const p=foamPass.plan({durationS:1.6,sender:[[0,[0,0,1.2]],[1.6,[.16,0,1.2]]],receiver:[[0,[.65,.12,1.18]],[1.6,[.97,.12,1.18]]],releasesS:[.32,.42],catchS:[.8,1.1],preferCatchS:.937,flightS:[.32,.65]});';
export const api=[
  {name:'foamPass.plan',tags,sig:'foamPass.plan({durationS,sender,receiver,releasesS,catchS,preferCatchS?,flightS?,radiusM?,floorZ?,gravity?,releaseSide?,limits={},boxes={},budget=120})',
    required:['state','search','executed'],returns:'{state,reason?,releaseS?,catchS?,search,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Solve continuous timing windows for an ordinary low-speed virtual foam prop to meet a moving supplied receive point, respecting relative hand speeds, small stage span and complete proxy arc clearance. No actual throw, force, collision response, game or real contact. See docs/foam-pass.md.',example:example+'\nreturn p;'},
  {name:'foamPass.at',tags,sig:'foamPass.at(originalPlan,atS)',required:['state','centre','receiver','executed'],
    returns:'{state,centre,receiver,velocityMps,atS,executed:false,visualConfirmed:null,runtimeContact:null}',
    summary:'Offline. Scrub the authored virtual prop between its exact selected release and reception, with current receiver point and model velocity.',example:example+'\nreturn p.state==="planned"?foamPass.at(p,(p.releaseS+p.catchS)/2):p;'}
];
export const checks=[{name:'a virtual foam prop meets a moving receiving hand at a fractional cue time',
  code:example+'\nconst a=foamPass.at(p,p.catchS); return p.state==="planned" && Math.abs(p.catchS-.937)<.000001 && a.centre.every((v,i)=>v===a.receiver[i]) && !p.executed;'}];

const E=1e-8,GAP=.0004;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0,rv=v=>v.map(round);
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u), add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const scope=()=>({source:'provided-virtual-foam-prop',executed:false,visualConfirmed:null,runtimeContact:null,worldClearance:null});
const P=(a,t)=>a.reduceRight((z,x)=>z*t+x,0), derivative=p=>p.slice(1).map((v,i)=>v*(i+1));
function pplus(a,b){return Array.from({length:Math.max(a.length,b.length)},(_,i)=>(a[i]??0)+(b[i]??0));}
function pmul(a,b){
  const c=Array(a.length+b.length-1).fill(0);
  for(const [i,x] of a.entries())for(const [j,y] of b.entries())c[i+j]+=x*y;
  return c;
}
function roots(raw,a,b) {
  const scale=Math.max(...raw.map(Math.abs));if(!(scale>0)||a===b)return [];
  const p=raw.map(x=>x/scale);while(p.length>1&&Math.abs(p.at(-1))<2e-15)p.pop();
  if(p.length===1)return [];
  if(p.length===2){
    const t=-p[0]/p[1];return t>=a-1e-11&&t<=b+1e-11?[clamp(t,a,b)]:[];
  }
  const spans=[a,...roots(derivative(p),a,b),b].sort((a,b)=>a-b).filter((x,i,z)=>i===0||x-z[i-1]>1e-12);
  const hits=[];
  for(const t of spans)if(Math.abs(P(p,t))<5e-13)hits.push(t);
  for(let i=1;i<spans.length;i++){
    let lo=spans[i-1],hi=spans[i],n=P(p,lo),m=P(p,hi);
    if(!(n*m<0))continue;
    for(let j=0;j<52;j++){
      const c=(lo+hi)/2,f=P(p,c);
      if(f===0){lo=c;hi=c;break;}
      if(f*n>0){lo=c;n=f;}else hi=c;
    }
    hits.push((lo+hi)/2);
  }
  return hits.sort((a,b)=>a-b).filter((x,i,z)=>i===0||x-z[i-1]>1e-10);
}
const pnorm=v=>v.reduce((z,p)=>pplus(z,pmul(p,p)),[0]);
function intervalIntersection(ps,lo,hi) {
  if(lo>hi)return [];
  const qs=ps.map(p=>{const s=Math.max(1,...p.map(Math.abs));return p.map(x=>x/s);});
  const knots=[lo,...qs.flatMap(p=>roots(p,lo,hi)),hi].sort((a,b)=>a-b).filter((x,i,z)=>i===0||x-z[i-1]>1e-10);
  const compatible=t=>qs.every(p=>P(p,t)<=2e-10), intervals=[];
  const put=(lo,hi)=>{
    const p=intervals.at(-1);
    if(p&&p[1]>=lo-1e-10){p[1]=Math.max(p[1],hi);return;}
    intervals.push([lo,hi]);
  };
  for(const [i,k] of knots.entries()){
    if(compatible(k))put(k,k);
    if(i+1<knots.length&&compatible((k+knots[i+1])/2))put(k,knots[i+1]);
  }
  return intervals;
}
function makePath(keys) {
  return keys.slice(1).map(([b,to],i)=>{
    const [a,from]=keys[i];
    return {a,b,from,to,v:mul(sub(to,from),1/(b-a))};
  });
}
function read(g,t,side='after'){
  const s=g.find(x=>side==='before'?x.b>=t:x.b>t)||g.at(-1);
  return {p:add(s.from,mul(s.v,t-s.a)),v:s.v};
}
function searchWindows(m){
  const found=[];let considered=0;
  for(const t of m.releases){
    const A=read(m.sender,t,m.side);
    if(m.floor!==null&&A.p[2]<m.floor+m.pad-E)continue;
    for(const [i,w] of m.receiver.entries()){
      const kinkAfter=m.receiver[i+1]&&norm(sub(w.v,m.receiver[i+1].v))>E;
      const kinkBefore=m.receiver[i-1]&&norm(sub(w.v,m.receiver[i-1].v))>E;
      const lo=Math.max(m.flight[0],m.catch[0]-t,w.a+(kinkBefore?GAP:0)-t),hi=Math.min(m.flight[1],m.catch[1]-t,w.b-(kinkAfter?GAP:0)-t);
      if(lo>hi)continue;considered++;
      const B=add(w.from,mul(w.v,t-w.a)),D=sub(B,A.p),g=m.gravity/2;
      // Multiply both sides of each velocity inequality by T^2
      // (T is positive). Every resulting expression is quartic at most.
      const speed=(v,l,direction)=>pplus(pnorm(D.map((v0,j)=>[v0,v[j],j===2?direction*g:0])),[0,0,-l*l]);
      const ps=[speed(w.v,m.speed,1),speed(w.v,m.speed,-1),speed(sub(w.v,A.v),m.send,1),speed([0,0,0],m.receive,-1),
        pplus(pnorm(D.map((x,j)=>[x,w.v[j]])),[-9])];
      if(m.floor!==null)ps.push([m.floor+m.pad-B[2],-w.v[2]]);
      for(const win of intervalIntersection(ps,lo,hi))found.push({t,A,w,B,D,lo:win[0],hi:win[1]});
    }
  }
  return {found,considered};
}
function ball(m,record,T){
  const H=[0,0,m.gravity*.5],receiver=add(record.B,mul(record.w.v,T)),
    v0=add(mul(record.D,1/T),add(record.w.v,mul(H,T))),v1=sub(v0,mul(H,2*T));
  return {t:record.t,T,sender:record.A.p,receiver,v0,v1,send:norm(sub(v0,record.A.v)),receive:norm(sub(v1,record.w.v)),
    recV:record.w.v,sendV:record.A.v};
}
function position(m,p,t){return add(add(p.sender,mul(p.v0,t)),[0,0,-.5*m.gravity*t*t]);}
function evaluateBox(m,p,b){
  const pol=p.sender.map((v,i)=>[v,p.v0[i],i===2?-.5*m.gravity:0]),ts=[0,p.T];
  for(const [i,x] of pol.entries())for(const wall of [b.min[i],b.max[i]])ts.push(...roots(pplus(x,[-wall]),0,p.T));
  ts.sort((a,b)=>a-b);
  function d2(t){
    const q=position(m,p,t);
    return q.reduce((z,x,i)=>z+Math.max(b.min[i]-x,x-b.max[i],0)**2,0);
  }
  let best=Infinity,at=0;
  function see(t){const s=d2(t);if(s<best){best=s;at=t;}}
  for(const t of ts)see(t);
  for(let i=1;i<ts.length;i++){
    const [lo,hi]=[ts[i-1],ts[i]];if(hi-lo<1e-10)continue;
    const c=position(m,p,(lo+hi)/2),p2=pnorm(pol.map((a,j)=>c[j]<b.min[j]?pplus(a,[-b.min[j]]):c[j]>b.max[j]?pplus(a,[-b.max[j]]):[0]));
    for(const t of roots(derivative(p2),lo,hi))see(t);
  }
  return {gap:Math.sqrt(best)-m.pad,at};
}
function check(m,record,T){
  const p=ball(m,record,T);
  // Recheck the time-window solution in the model's original units.
  if(norm(p.v0)>m.speed+E||norm(p.v1)>m.speed+E||p.send>m.send+E||p.receive>m.receive+E||norm(sub(p.receiver,p.sender))>3+E||
    m.floor!==null&&Math.min(p.receiver[2],p.sender[2])<m.floor+m.pad-E)return {reason:'numeric-window-edge'};
  for(const b of m.boxes) {
    const q=evaluateBox(m,p,b);
    if(q.gap<-E)return {reason:'arc-approaches-box',box:b.id,atS:round(p.t+q.at),modelMarginM:round(q.gap)};
  }
  return {p};
}
function timesToTry(m,windows) {
  const best=w=>clamp(m.prefer-w.t,w.lo,w.hi), cost=(w,T)=>Math.abs(w.t+T-m.prefer);
  const queue=windows.map((w,i)=>({w,T:best(w),i,lo:w.lo,hi:w.hi,order:0}));
  queue.sort((a,b)=>cost(a.w,a.T)-cost(b.w,b.T)||a.w.t-b.w.t);
  const min=queue.length?cost(queue[0].w,queue[0].T):Infinity;
  for(const task of queue)task.priority=cost(task.w,task.T);
  const selected=new Set(),reasons=[];
  let tested=0,distinctArcBoxes=0;
  while(queue.length&&tested<m.budget){
    const q=queue.shift(),key=q.i+':'+q.T.toFixed(10);
    let numerical=false;
    if(!selected.has(key)) {
      selected.add(key);tested++;
      const a=check(m,q.w,q.T);
      if(a.p)return {best:a.p,tested,reasons,distinctArcBoxes,preferredGapProven:q.priority<=min+E};
      if(a.reason==='arc-approaches-box')distinctArcBoxes++;
      if(a.reason==='numeric-window-edge')numerical=true;
      if(reasons.length<8)reasons.push({releaseS:q.w.t,catchS:round(q.w.t+q.T),...a});
    }
    if(q.hi-q.lo>.0015&&(m.boxes.length>0||numerical)){
      const c=(q.lo+q.hi)/2;
      for(const [lo,hi] of [[q.lo,c],[c,q.hi]]){
        const T=(lo+hi)/2;queue.push({...q,lo,hi,T,priority:cost(q.w,T),order:q.order+1});
      }
      queue.sort((a,b)=>a.order-b.order||a.priority-b.priority||a.w.t-b.w.t);
    }
  }
  return {best:null,tested,reasons,distinctArcBoxes};
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('foamPass: '+why);};
  function clone(v,b={left:3000},d=0) {
    if(--b.left<0||d>8)fail('input too large');
    if(v===null||typeof v==='number'||typeof v==='boolean')return v;
    if(typeof v==='string'&&v.length<=80)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>80||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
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
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!number(x,a,b)))fail('invalid '+label);return v;
  }
  function parse(raw){
    const q=clone(raw),{limits:l={},boxes:b={}}=q;
    fields(q,['durationS','sender','receiver','releasesS','catchS','preferCatchS','flightS','radiusM','floorZ','gravity','releaseSide','limits','boxes','budget'],'spec');
    fields(l,['maxSpeedMps','maxSendRelativeMps','maxReceiveRelativeMps','clearanceM'],'limits');
    const duration=bounded(q.durationS,.35,18,'durationS'),budget=bounded(q.budget??120,1,160,'budget');
    if(!Number.isInteger(budget))fail('budget must be integer');
    const catchWin=tuple(q.catchS,2,0,duration,'catch window'),flight=tuple(q.flightS??[.22,.85],2,.14,1.15,'flight interval');
    if(catchWin[0]>catchWin[1]||flight[0]>flight[1])fail('window order');
    const prefer=bounded(q.preferCatchS??(catchWin[0]+catchWin[1])/2,catchWin[0],catchWin[1],'preferred catch'),
      side=q.releaseSide??'before';
    if(side!=='before'&&side!=='after')fail('releaseSide must be before or after');
    function path(k,label){
      if(!Array.isArray(k)||k.length<2||k.length>12)fail('provide 2–12 '+label+' keys');
      let last=-1;
      const keys=k.map(r=>{
        if(!Array.isArray(r)||r.length!==2)fail('invalid '+label+' key');
        const t=bounded(r[0],0,duration,label+' key time');
        if(last>=0&&t-last<.006-E)fail('key times need 6 ms separation');last=t;
        return [t,tuple(r[1],3,-25,25,label+' point')];
      });
      if(keys[0][0]!==0||keys.at(-1)[0]!==duration)fail(label+' must cover whole shot');
      const p=makePath(keys);if(p.some(s=>norm(s.v)>4+E))fail('authored receiving/releasing hand speed outside gentle rehearsal');
      return p;
    }
    const releases=q.releasesS;
    if(!Array.isArray(releases)||releases.length<1||releases.length>12||releases.some(x=>!number(x,0,duration))||
      new Set(releases).size!==releases.length)fail('provide 1–12 distinct release times');
    if(!plain(b)||Object.keys(b).length>12)fail('provide up to 12 box obstacles');
    const boxes=Object.entries(b).map(([id,k])=>{
      fields(k,['min','max'],'box '+id);
      const min=tuple(k.min,3,-25,25,'box min'),max=tuple(k.max,3,-25,25,'box max');
      if(min.some((p,i)=>max[i]-p<.001))fail('box needs positive dimensions');return {id,min,max};
    });
    const radius=bounded(q.radiusM??.07,.03,.18,'soft prop radius');
    return {duration,budget,catch:catchWin,flight,prefer,side,releases,sender:path(q.sender,'sender'),receiver:path(q.receiver,'receiver'),boxes,
      radius,pad:radius+bounded(l.clearanceM??.02,0,.4,'clearance margin'),
      floor:q.floorZ===undefined||q.floorZ===null?null:bounded(q.floorZ,-25,25,'floor height'),
      gravity:bounded(q.gravity??8,5,11,'rehearsal gravity'),speed:bounded(l.maxSpeedMps??4.8,.3,5,'model prop speed'),
      send:bounded(l.maxSendRelativeMps??3.9,.25,4.2,'relative release speed'),
      receive:bounded(l.maxReceiveRelativeMps??3.2,.25,4.2,'relative receive speed')};
  }
  function plan(raw){
    const m=parse(raw),{found,considered}=searchWindows(m), search={releaseReceiverSpans:considered,kinematicWindows:found.length,arcsTested:0};
    const windows=found.slice(0,12).map(w=>({releaseS:w.t,catchS:[round(w.t+w.lo),round(w.t+w.hi)]}));
    if(!found.length)return {state:'blocked',reason:'no-kinematic-reception-window',search,windows,...scope()};
    const b=timesToTry(m,found);
    search.arcsTested=b.tested;search.obstructedArcs=b.distinctArcBoxes;
    if(!b.best)return {state:'inconclusive',reason:'no-certified-clear-arc-in-tested-windows',search,windows,reasons:b.reasons,...scope()};
    const p=b.best,r={state:'planned',releaseS:p.t,catchS:p.t+p.T,launchSpeedMps:round(norm(p.v0)),
      relativeSendMps:round(p.send),relativeReceiveMps:round(p.receive),preferredArrivalDistanceProven:b.preferredGapProven,
      search,windows,reasons:b.reasons,...scope()};
    plans.set(r,{m,p});return r;
  }
  function at(p,t){
    const v=plans.get(p);if(!v)fail('use the original successful result in one invocation');
    const {m,p:x}=v;bounded(t,x.t,x.t+x.T,'flight time');
    const dt=t-x.t,p1=position(m,x,dt);
    return {state:'predicted',atS:t,centre:rv(p1),receiver:rv(read(m.receiver,t,'before').p),
      velocityMps:rv(sub(x.v0,[0,0,m.gravity*dt])),radiusM:m.radius,...scope()};
  }
  return {globals:{foamPass:{plan,at}}};
}
