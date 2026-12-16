// Transfer an authored contact rehearsal across two modeled sets, using existing solvers.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['reusable performance','set transfer','prop socket','pose repair','contact recipe','authored evidence','offline rehearsal'];
const example='const pose={rig:{root:{parent:null},hand:{parent:"root",offset:[.3,0,0]}},frames:[{atS:0,root:[0,0,1]},{atS:.5,root:[0,0,1]}]}, proxy={roles:{hand:{joint:"hand",min:[-.1,-.05,-.05],max:[.1,.05,.05]}},view:{pos:[1,-4,2],target:[0,0,1],fov:48}}; const p=setPerformance.plan({name:"Two proxy sets",clock:{fps:"24/1",frames:13},match:{marks:{one:{from:[0,0,0],to:[2,0,0]},two:{from:[3,0,0],to:[5,0,0]},three:{from:[0,2,0],to:[2,2,0]},held:{from:[3,2,0],to:[5,2,0],check:true}}},source:{take:pose,proxy,sockets:{handle:{keys:[[0,[.3,0,1]],[12,[.3,0,1]]]}}},destination:{proxy,sockets:{handle:{keys:[[0,[2.3,0,1]],[12,[2.3,0,1]]]}}},contacts:[{id:"seat",joint:"hand",socket:"handle"}]});';
export const api=[
  {name:'setPerformance.plan',tags,sig:'setPerformance.plan({name,clock,match,source,destination,contacts,maxRepairKeys=2,maxSocketDeltaM=.28,maxSocketTurnDeg=35})',
    required:['state','attempts','executed'],returns:'{state,reason?,registration?,sourcePackage?,destinationPackage?,attempts,repairKeys,executed:false,visualConfirmed:null}',
    summary:'Offline. Gate an authored contact take, register paired sets through StageMatch/held-out checks, transfer rig seeds and named socket targets, refit simultaneous contacts through PosePins, and independently recheck all destination frames with PerformanceBridge. Bounded corrective keys repair witnessed interpolation drift. No game, actual contacts or release authority. See docs/set-performance.md.',example:example+'\nreturn p;',
  },
  {name:'setPerformance.frame',tags,sig:'setPerformance.frame(originalTransfer,editorialFrame,{side="destination",attempt?,joints?}={})',
    required:['state','executed'],returns:'{state,frame,clock,guards,poseSha256,joints,executed:false,runtimeContact:null}',
    summary:'Offline. Inspect a frame of the original source or a selected destination attempt, including retained failed guard witnesses.',example:example+'\nreturn setPerformance.frame(p,6);',
  },
  {name:'setPerformance.review',tags,sig:'setPerformance.review(originalTransfer,{frames,side="destination",attempt?,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,packageSha256,transferSha256,tiles,executed:false,visualConfirmed:null}',
    summary:'Offline. Produce actual capture-free Playblast evidence from the source or a chosen destination attempt. Failed attempts require explicit negative review. No synthetic optical claim inherited from other tools.',example:example+'\nreturn setPerformance.review(p,{frames:[0,6,12]});',
  },
  {name:'setPerformance.handoff',tags,sig:'setPerformance.handoff(originalTransfer,{fromIndex=0,limit=4}={})',
    required:['state','executed'],returns:'{state,transferSha256,sourcePackage,destinationPackage,repairKeys,retargetedKeys,executed:false,visualConfirmed:null}',
    summary:'Offline. Return portable repaired PosePins-compatible keys and the independently checked PerformanceBridge package only for an accepted transfer. No release authorization or gameplay claim.',example:example+'\nreturn setPerformance.handoff(p);',
  }
];
export const checks=[{name:'a virtual contact recipe transfers to a translated set with held-out registration',
  code:example+'\nreturn p.state==="planned" && p.registration.checks[0].errorM===0 && p.destinationPackage.verification.failedGuards===0 && !p.executed;'}];

const R=Math.PI/180,E=1e-8,identity=[0,0,0,1];
const rates=new Set(['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const valid=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(k)&&!(k in Object.prototype)&&k!=='then';
const round=n=>Math.round(n*1e8)/1e8||0;
const move=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u),add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=v=>Math.hypot(...v),unit=v=>mul(v,1/norm(v));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-set-performance',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3];
  return [...add(add(mul(y,w),mul(x,v)),cross(x,y)),w*v-dot(x,y)];
}
function slerp(a,b,u) {
  let d=qm(conj(a),b);if(d[3]<0)d=mul(d,-1);
  const x=d.slice(0,3),n=norm(x);if(n<1e-14)return [...a];
  const w=Math.atan2(n,d[3])*u;return unit(qm(a,[...mul(x,Math.sin(w)/n),Math.cos(w)]));
}
const angle=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/R;
function read(path,f) {
  const i=path.findIndex(k=>k[0]>=f);if(path[i][0]===f)return path[i][1];
  const [tb,b]=path[i],[ta,a]=path[i-1];return move(a,b,(f-ta)/(tb-ta));
}
const atTime=(c,f)=>c.sourceStartS+(f-c.firstFrame)*c.den/c.num;
function xf(t){
  const yaw=t.yawDeg*R,co=Math.cos(yaw),si=Math.sin(yaw);
  const direction=([x,y,z])=>[x*co-y*si,x*si+y*co,z];
  const point=p=>add(t.toCentre,direction(sub(p,t.fromCentre)));
  return {direction,point,yaw:[0,0,Math.sin(yaw/2),Math.cos(yaw/2)]};
}
function bridge(m,side,frames){
  const dst=m[side];
  const guards=m.contacts.map(c=>({
    id:c.id,joint:c.joint,offset:c.offset,fromFrame:c.from,endFrame:c.to,
    track:dst.sockets[c.socket].keys,positionM:c.positionM,
    ...(c.oriented?{localDirection:c.localDirection,toward:dst.sockets[c.socket].toward,angleDeg:c.angleDeg}:{})
  }));
  return {name:m.name+(side==='source'?' source':' destination'),take:{rig:dst.cleanRig,frames},
    clock:{fps:m.clock.fps,frames:m.clock.frames,firstFrame:m.clock.firstFrame,sourceStartS:m.clock.sourceStartS},
    resample:'linear-slerp',guards,proxy:dst.proxy,...(dst.bvh?{bvh:dst.bvh}:{})};
}
function socketCheck(m,tr) {
  let maxPosition=0,maxDirection=0;
  const failures=[],roles=[];
  for(const key of Object.keys(m.source.sockets).sort()){
    const src=m.source.sockets[key],dst=m.destination.sockets[key],w=m.contacts.filter(c=>c.socket===key);
    let drift=0,turnError=null,witness=null;
    for(const c of w)for(let f=c.from;f<c.to;f++){
      const expected=tr.point(read(src.keys,f)),actual=read(dst.keys,f),d=norm(sub(actual,expected));
      if(d>drift){drift=d;witness={frame:f,expected:expected.map(round),actual:actual.map(round)};}
    }
    if(w.some(c=>c.oriented)&&src.toward&&dst.toward)turnError=angle(tr.direction(src.toward),dst.toward);
    maxDirection=Math.max(maxDirection,turnError??0);maxPosition=Math.max(maxPosition,drift);
    const r={socket:key,maxPositionM:round(drift),directionDeg:turnError===null?null:round(turnError),witness};
    roles.push(r);
    if(drift>m.maxDrift+E||turnError!==null&&turnError>m.maxTurn+E)failures.push(r);
  }
  return {roles,failures,maxPositionM:round(maxPosition),maxDirectionDeg:round(maxDirection)};
}
function seedTransform(m,tr) {
  const rootBind=m.source.cleanRig[m.root].restQuat, destBind=m.destination.cleanRig[m.root].restQuat;
  return m.source.take.frames.map(s=>({atS:s.atS,root:tr.point(s.root),
    rotations:{...s.rotations,[m.root]:unit(qm(conj(destBind),qm(tr.yaw,qm(rootBind,s.rotations[m.root]??identity))))}}));
}
function seedAt(seeds,t,names){
  const k=seeds.findIndex(s=>Math.abs(s.atS-t)<E);
  if(k>=0){const f=seeds[k];return {atS:t,root:[...f.root],rotations:{...f.rotations}};}
  const i=seeds.findIndex(s=>s.atS>t),a=seeds[i-1],b=seeds[i],u=(t-a.atS)/(b.atS-a.atS);
  return {atS:t,root:move(a.root,b.root,u),rotations:Object.fromEntries(names.map(k=>[k,slerp(a.rotations[k]??identity,b.rotations[k]??identity,u)]))};
}
function pinsAt(m,frame) {
  return m.contacts.filter(c=>frame>=c.from&&frame<c.to).map(c=>{
    const s=m.destination.sockets[c.socket];
    return {id:c.id,joint:c.joint,offset:c.offset,position:read(s.keys,frame),positionM:c.positionM,
      ...(c.oriented?{localDirection:c.localDirection,toward:s.toward,angleDeg:c.angleDeg}:{})};
  });
}
function refit(m,chosen,registered,warm,tools) {
  const frames=[],unbound=[];
  for(const n of [...chosen].sort((a,b)=>a-b)){
    const t=atTime(m.clock,n),f=seedAt(warm??registered,t,m.names),pins=pinsAt(m,n);
    if(!pins.length){unbound.push(f);continue;}
    const r0=seedAt(registered,t,m.names).root,delta=m.rootShift;
    if(delta>0){
      const lo=r0.map(v=>v-delta),hi=r0.map(v=>v+delta);
      f.root=f.root.map((v,i)=>Math.max(lo[i],Math.min(hi[i],v)));
      f.rootBounds={min:lo,max:hi};
    }else f.root=r0;
    frames.push({...f,pins});
  }
  if(!frames.length)return {state:'blocked',reason:'no-active-contact-key'};
  const p=tools.posePins.rehearse({rig:m.destination.rig,frames});
  if(p.state!=='planned')return {state:'blocked',reason:'destination-pose-refit-refused',diagnostics:p.frames,search:p.search};
  const fitted=[];
  for(let i=0;i<frames.length;i+=5)fitted.push(...tools.posePins.keys(p,{fromIndex:i,limit:5}).frames);
  return {state:'planned',frames:[...unbound,...fitted].sort((a,b)=>a.atS-b.atS),search:p.search};
}

export function install({globals,GtaError}) {
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('setPerformance: '+why);};
  function clone(v,b={left:30000},d=0) {
    if(--b.left<0||d>12)fail('input too large');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'){if(!Number.isFinite(v))fail('nonfinite authored number');return v;}
    if(typeof v==='string'&&v.length<=2048)return v;
    if(typeof v!=='object'||isProxy(v))fail('input must be inert data');
    if(Object.getOwnPropertySymbols(v).length)fail('symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      if(v.length>256||Object.keys(desc).length!==v.length+1)fail('expected bounded dense array');
      return Array.from({length:v.length},(_,i)=>{
        if(!desc[i]||!('value' in desc[i]))fail('invalid array element');return clone(desc[i].value,b,d+1);
      });
    }
    const proto=Object.getPrototypeOf(v);
    if(proto!==null&&(isProxy(proto)||Object.getPrototypeOf(proto)!==null))fail('expected plain record');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){
      if(!id(k)||!('value' in q))fail('invalid field '+k);out[k]=clone(q.value,b,d+1);
    }
    return out;
  }
  function fields(v,keys,label){if(!plain(v)||Object.keys(v).some(k=>!keys.includes(k)))fail('unexpected '+label+' fields');}
  function bounded(v,a,b,label){if(!valid(v,a,b))fail('invalid '+label);return v;}
  function integer(v,a,b,label){const x=bounded(v,a,b,label);if(!Number.isInteger(x))fail('integer '+label+' required');return x;}
  function tuple(v,d,a,b,label){
    if(!Array.isArray(v)||v.length!==d||v.some(x=>!valid(x,a,b)))fail('invalid '+label);return v;
  }
  function quat(v,label){const q=tuple(v,4,-1.01,1.01,label),n=norm(q);if(Math.abs(n-1)>.014)fail('provide a unit XYZW quaternion');return mul(q,1/n);}
  function direction(v,label){const d=tuple(v,3,-2,2,label);if(norm(d)<.01)fail('nonzero '+label+' required');return unit(d);}
  function parse(raw){
    const q=clone(raw),{clock:c,source:s,destination:d}=q;
    fields(q,['name','clock','match','source','destination','contacts','maxRepairKeys','maxSocketDeltaM','maxSocketTurnDeg','rootAdjustmentM'],'spec');
    if(typeof q.name!=='string'||q.name.trim()!==q.name||q.name.length<1||q.name.length>68||/[\p{Cc}\p{Cs}]/u.test(q.name))fail('invalid transfer name');
    fields(c,['fps','frames','firstFrame','sourceStartS'],'clock');
    fields(s,['take','sockets','proxy','bvh'],'source set');fields(d,['rig','sockets','proxy','bvh'],'destination set');
    if(!plain(s.take)||!plain(s.take.rig)||!Array.isArray(s.take.frames)||(s.take.state!==undefined&&s.take.state!=='authored')||
      s.take.totalFrames!==undefined&&s.take.totalFrames!==s.take.frames.length)fail('source needs all authored rig/pose pages');
    if(!rates.has(c.fps))fail('use an exact supported rational fp rate');
    const [num,den]=c.fps.split('/').map(Number),firstFrame=integer(c.firstFrame??0,0,100000,'first frame'),
      n=integer(c.frames,2,100,'frame count'),sourceStartS=bounded(c.sourceStartS??s.take.frames[0]?.atS,0,120,'source start');
    const clock={fps:c.fps,num,den,firstFrame,frames:n,endFrame:firstFrame+n,sourceStartS};
    const names=Object.keys(s.take.rig).sort();
    if(names.length<2||names.length>18||new Set(names.map(x=>x.toLowerCase())).size!==names.length)fail('use 2–18 stable rig joints');
    function rig(r,label){
      if(!plain(r)||Object.keys(r).length!==names.length||names.some(k=>!Object.hasOwn(r,k)))fail('incompatible '+label+' joint set');
      return Object.fromEntries(names.map(k=>{
        const j=r[k];fields(j,['parent','offset','restQuat','axes'],'joint '+k);
        if(j.parent!==null&&!names.includes(j.parent))fail('unknown parent');
        return [k,{parent:j.parent,offset:tuple(j.offset??[0,0,0],3,-4,4,'bind offset'),restQuat:quat(j.restQuat??identity,'neutral rotation'),
          ...(j.axes===undefined?{}:{axes:j.axes})}];
      }));
    }
    const sourceRig=rig(s.take.rig,'source'),destRig=rig(d.rig??s.take.rig,'destination');
    const clean=(r)=>Object.fromEntries(Object.entries(r).map(([k,{axes,...frame}])=>[k,frame]));
    const A=clean(sourceRig),D=clean(destRig);
    const roots=names.filter(k=>A[k].parent===null);if(roots.length!==1)fail('need one stable root');
    for(const k of names)if(A[k].parent!==D[k].parent||Math.abs(dot(A[k].restQuat,D[k].restQuat))<1-1e-9)
      fail('destination must preserve named topology and local bind axes; retarget bind axes separately');
    if(s.take.frames.length<2||s.take.frames.length>12)fail('provide 2–12 authored keys');
    let prior=-1;
    const sourceFrames=s.take.frames.map(f=>{
      fields(f,['atS','root','rotations'],'source key');
      const t=bounded(f.atS,sourceStartS,120,'key time'),
        n=firstFrame+(t-sourceStartS)*num/den,k=Math.round(n);
      if(Math.abs(k-n)>2e-6||k<firstFrame||k>=clock.endFrame||k<=prior)fail('source keys must align to unique exact frames in the declared span');
      prior=k;const rr=f.rotations??{};
      if(!plain(rr)||Object.keys(rr).some(x=>!names.includes(x)))fail('unknown local rotation joint');
      return {atS:atTime(clock,k),root:tuple(f.root,3,-250,250,'base root'),rotations:Object.fromEntries(Object.entries(rr).map(([k,v])=>[k,quat(v,'base rotation')]))};
    });
    if(sourceFrames[0].atS!==sourceStartS||Math.abs(sourceFrames.at(-1).atS-atTime(clock,clock.endFrame-1))>E)
      fail('source keys must cover first and last image exactly');
    function sockets(raw,label){
      if(!plain(raw)||Object.keys(raw).length<1||Object.keys(raw).length>12)fail('invalid '+label+' sockets');
      return Object.fromEntries(Object.entries(raw).map(([k,o])=>{
        fields(o,['keys','toward'],'socket '+k);
        if(!Array.isArray(o.keys)||o.keys.length<2||o.keys.length>30)fail('one socket needs 2–30 exact-frame positions');
        let prior=-1;
        const keys=o.keys.map(s=>{
          if(!Array.isArray(s)||s.length!==2)fail('invalid socket key');
          const f=integer(s[0],firstFrame,clock.endFrame-1,'socket frame');if(f<=prior)fail('socket beats must increase');
          prior=f;return [f,tuple(s[1],3,-250,250,'socket position')];
        });
        if(keys[0][0]!==firstFrame||keys.at(-1)[0]!==clock.endFrame-1)fail('socket must cover the whole frame span');
        return [k,{keys,toward:o.toward===undefined?null:direction(o.toward,'socket facing')}];
      }));
    }
    const S=sockets(s.sockets,'source'),T=sockets(d.sockets,'destination');
    if(Object.keys(S).length!==Object.keys(T).length||Object.keys(S).some(k=>!Object.hasOwn(T,k)))fail('socket identities must match exactly across sets');
    if(!Array.isArray(q.contacts)||q.contacts.length<1||q.contacts.length>12||q.contacts.some(x=>!plain(x)||!id(x.id))||
      new Set(q.contacts.map(x=>x.id.toLowerCase())).size!==q.contacts.length)fail('provide 1–12 distinct contact recipes');
    const contacts=q.contacts.map(o=>{
      fields(o,['id','joint','socket','offset','fromFrame','endFrame','positionM','localDirection','angleDeg'],'contact '+o.id);
      if(!names.includes(o.joint)||!Object.hasOwn(S,o.socket))fail('contact must name known joint and socket role');
      const from=integer(o.fromFrame??firstFrame,firstFrame,clock.endFrame-1,'contact start'),
        to=integer(o.endFrame??clock.endFrame,from+1,clock.endFrame,'contact end'),oriented=o.localDirection!==undefined;
      if(oriented&&(!S[o.socket].toward||!T[o.socket].toward))fail('oriented contact needs explicit facing in both sets');
      return {id:o.id,joint:o.joint,socket:o.socket,offset:tuple(o.offset??[0,0,0],3,-4,4,'contact offset'),from,to,
        positionM:bounded(o.positionM??.025,.001,.4,'contact position guard'),
        localDirection:oriented?direction(o.localDirection,'contact local direction'):null,oriented,
        angleDeg:bounded(o.angleDeg??4,.1,65,'contact angle guard')};
    });
    return {name:q.name,clock,names,root:roots[0],contacts,match:q.match,
      source:{take:{rig:A,frames:sourceFrames},cleanRig:A,proxy:s.proxy,bvh:s.bvh,sockets:S},
      destination:{rig:destRig,cleanRig:D,proxy:d.proxy,bvh:d.bvh,sockets:T},
      repair:integer(q.maxRepairKeys??2,0,4,'maximum corrective keys'),
      maxDrift:bounded(q.maxSocketDeltaM??.28,.001,1.5,'socket shift limit'),maxTurn:bounded(q.maxSocketTurnDeg??35,.1,120,'socket turn limit'),
      rootShift:bounded(q.rootAdjustmentM??0,0,.4,'destination root adjustment')};
  }
  function plan(raw){
    if(!globals.stageMatch?.plan||!globals.posePins?.rehearse||!globals.performanceBridge?.plan)fail('StageMatch, PosePins and PerformanceBridge are required');
    const m=parse(raw), P=globals.performanceBridge, source=P.plan(bridge(m,'source',m.source.take.frames));
    const attempts=[],destinations=[],repairs=[];
    let registration=null,sockets=null,accepted=null,lastKeys=null;
    function finish(reason,extra={}){
      const receipt={format:'auteur.set-performance/1',name:m.name,
        state:reason?'blocked':'planned',reason,clock:m.clock,sourcePackage:source.package,destinationPackage:accepted?.package??null,
        registration:registration?{state:registration.state,transform:registration.transform??null,fit:registration.fit??[],
          checks:registration.checks??[],reason:registration.reason??null}:null,
        sockets,recipeSha256:performanceDigest({contacts:m.contacts,sourceSockets:m.source.sockets,destinationSockets:m.destination.sockets}),
        attempts,repairKeys:repairs,extra,...scope()};
      receipt.sha256=performanceDigest(receipt);
      const out=structuredClone(receipt);
      plans.set(out,{m,source,destinations,accepted,lastKeys,receipt});return out;
    }
    if(source.state!=='planned')return finish('source-performance-guard-failed',{reason:source.reason,witnesses:source.failedGuards});
    registration=globals.stageMatch.plan(m.match);
    if(registration.state!=='matched')return finish('stage-registration-refused');
    const tr=xf(registration.transform);sockets=socketCheck(m,tr);
    if(sockets.failures.length)return finish('destination-socket-mismatch');
    const seeds=seedTransform(m,tr);
    function record(kind,keys,frame=null){
      const result=P.plan(bridge(m,'destination',keys));destinations.push(result);
      attempts.push({index:destinations.length-1,kind,state:result.state,reason:result.reason,
        packageSha256:result.package.sha256,failedGuards:result.package.verification.failedGuards,witnesses:result.failedGuards.slice(0,4),insertedFrame:frame});
      return result;
    }
    let previous=record('registered-seed',seeds);
    if(previous.state==='planned'){accepted=previous;lastKeys=seeds;return finish(null);}
    if(previous.reason!=='protected-frame-witnesses-failed')return finish('destination-artifact-input-refused');
    const seedFrames=seeds.map(s=>m.clock.firstFrame+Math.round((s.atS-m.clock.sourceStartS)*m.clock.num/m.clock.den));
    const chosen=new Set([...seedFrames,...m.contacts.flatMap(c=>[c.from,c.to-1])]);
    if(chosen.size>12)return finish('initial-contact-keys-exceed-refit-capacity');
    let warm=null;
    for(let i=0;i<=m.repair;i++){
      const fitted=refit(m,chosen,seeds,warm,globals);
      if(fitted.state!=='planned')return finish('destination-contact-refit-refused',{diagnostics:fitted.diagnostics??[],reason:fitted.reason});
      warm=fitted.frames;
      previous=record(i===0?'retargeted-key-contacts':'mid-frame-correction',warm,i===0?null:repairs.at(-1));
      if(previous.state==='planned'){accepted=previous;lastKeys=warm;return finish(null);}
      if(previous.reason!=='protected-frame-witnesses-failed')return finish('destination-artifact-input-refused');
      if(i===m.repair)break;
      let worst=null,severity=-1;
      for(let f=m.clock.firstFrame;f<m.clock.endFrame;f++){
        if(chosen.has(f))continue;
        for(const g of P.frame(previous,f,{joints:[m.root]}).guards)if(!g.passed){
          const limit=Math.max(g.positionErrorM===null?0:g.positionErrorM/g.positionM,g.angleErrorDeg===null?0:g.angleErrorDeg/g.angleDeg);
          if(limit>severity+E){severity=limit;worst=g;}
        }
      }
      if(!worst)return finish('existing-key-guard-unresolved');
      if(chosen.size>=12)return finish('corrective-key-capacity');
      repairs.push(worst.frame);chosen.add(worst.frame);
    }
    return finish('bounded-corrective-rehearsal-incomplete');
  }
  function original(p){const v=plans.get(p);if(!v)fail('use the original set-performance transfer in one invocation');return v;}
  function selection(z,o){
    if(o.side!==undefined&&!['source','destination'].includes(o.side))fail('unknown set side');
    if(o.side==='source'){if(o.attempt!==undefined)fail('attempt selection applies to destination');return z.source;}
    if(!z.destinations.length)fail('no destination attempt exists');
    const i=integer(o.attempt??z.destinations.length-1,0,z.destinations.length-1,'attempt index');
    return z.destinations[i];
  }
  function frame(p,n,raw={}){
    const z=original(p),o=clone(raw);fields(o,['side','attempt','joints'],'inspect');
    return {...globals.performanceBridge.frame(selection(z,o),n,o.joints===undefined?{}:{joints:o.joints}),transferSha256:z.receipt.sha256};
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','side','attempt','reviewFailed'],'review');
    const out=globals.performanceBridge.sheet(selection(z,o),{frames:o.frames,reviewFailed:o.reviewFailed??false});
    return {...out,transferSha256:z.receipt.sha256,side:o.side??'destination',attempt:o.side==='source'?null:o.attempt??z.destinations.length-1};
  }
  function handoff(p,raw={}){
    const z=original(p),o=clone(raw);if(!z.accepted)fail('finish the destination transfer before handoff');
    fields(o,['fromIndex','limit'],'handoff paging');
    const from=integer(o.fromIndex??0,0,z.lastKeys.length-1,'fromIndex'),limit=integer(o.limit??4,1,6,'limit'),
      frames=z.lastKeys.slice(from,from+limit);
    return structuredClone({state:'authored',transferSha256:z.receipt.sha256,
      sourcePackage:z.source.package,destinationPackage:z.accepted.package,repairKeys:z.receipt.repairKeys,
      retargetedKeys:{state:'authored',rig:z.m.destination.cleanRig,frames,totalFrames:z.lastKeys.length,
        nextIndex:from+frames.length<z.lastKeys.length?from+frames.length:null},...scope()});
  }
  return {globals:{setPerformance:{plan,frame,review,handoff}}};
}
