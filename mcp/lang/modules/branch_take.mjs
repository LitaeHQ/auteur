// Assemble alternate authored performances which can return to one shared master.
import {isProxy} from 'node:util/types';
import {performanceDigest as digest} from './performance_bridge.mjs';
const tags=['alternate takes','character direction','in-place splice','acting cue','offline authored performance'];
const example='const p=branchTake.plan(masterAudition,{left:leftAudition,right:rightAudition},authoredBranchBrief); ';
export const api=[
  {name:'branchTake.plan',tags,sig:'branchTake.plan(originalMaster,{branch:audition,...},{name,venue,clock,range,edit,channels,protect,watch,branches,proxy,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,branches,selected,verification,sha256,executed:false}',
    summary:'Offline. Splice two or three accepted authored alternate takes into one master interval, only changing released local channels. Choose phase and ramp lengths from an approved list, requiring a distinct act and a clean return for each branch. See docs/branch-take.md.',example:example+'return p;'},
  {name:'branchTake.inspect',tags,sig:'branchTake.inspect(originalBranchPlan,{branch,trial?})',
    required:['state','executed'],returns:'{state,entry,exit,counts,witnesses,verification,executed:false}',
    summary:'Offline. Read any permitted splice trial, including an incompatible rig, missed callback, broken seam, protected landmark drift, or cross-branch confusion.',example:example+'return branchTake.inspect(p,{branch:"left",trial:0});'},
  {name:'branchTake.frame',tags,sig:'branchTake.frame(originalBranchPlan,{frame,branch?,trial?,joints})',
    required:['state','executed'],returns:'{state,clock,weight,sourceFrame,joints,breaches,frameSha256,executed:false}',
    summary:'Offline. Read source phase and independently reconstructed world pose at an exact editorial frame. Omit branch to inspect the shared master.',example:example+'return branchTake.frame(p,{branch:"left",frame:9,joints:["heel","cuff"]});'},
  {name:'branchTake.review',tags,sig:'branchTake.review(originalBranchPlan,{frames,branch?,trial?,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,tiles,branchPlanSha256,executed:false}',
    summary:'Offline. Attach a same-view authored proxy strip for the master, a verified alternate, or an explicitly labelled refused trial. No game visuals, clock capture or narrative inference.',example:example+'return branchTake.review(p,{branch:"left",frames:[3,9,16]});'},
  {name:'branchTake.handoff',tags,sig:'branchTake.handoff(originalBranchPlan,{branch,fromIndex?,limit?})',
    required:['state','executed'],returns:'{state,take,clock,splice,choiceSha256,keysSha256,sha256,executed:false}',
    summary:'Offline. Page exact portable local keys for one alternate only after the complete branch set passes, including exact outside-splice identity and different witnessed callbacks. Join pages; no in-game or edit action.',example:example+'if(p.state!=="rehearsed")return p; return branchTake.handoff(p,{branch:"right",limit:3});'},
];
const E=1e-8,identity=[0,0,0,1],rates=new Set(['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const own=(x,k)=>Object.hasOwn(x,k),id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then',
  obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),keys=x=>Object.keys(x).sort(),distinct=x=>new Set(x.map(v=>v.toLowerCase())).size===x.length;
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),
  dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),norm=x=>Math.hypot(...x),clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),
  mix=(a,b,u)=>add(a,mul(sub(b,a),u)),unit=x=>mul(x,1/norm(x)),N=x=>Math.round(x*1e8)/1e8||0;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
  conj=x=>[-x[0],-x[1],-x[2],x[3]];
function multiply([u,v,w,s],[x,y,z,t]){
  return [s*x+u*t+v*z-w*y,s*y-u*z+v*t+w*x,s*z+u*y-v*x+w*t,s*t-u*x-v*y-w*z];
}
function move(q,p){const v=q.slice(0,3),t=mul(cross(v,p),2);return add(add(p,mul(t,q[3])),cross(v,t));}
function angle(a,b){
  const q=unit(multiply(conj(a),b));return 2*Math.atan2(norm(q.slice(0,3)),Math.abs(q[3]))*180/Math.PI;
}
function blend(a,b,t){
  if(t===0)return [...a];if(t===1)return [...b];
  let d=dot(a,b);if(d<0){d=-d;b=mul(b,-1);}
  if(d<1e-9)return null; // No unique shortest authored branch.
  if(d>1-1e-14)return unit(mix(a,b,t));
  const w=Math.acos(clamp(d,-1,1));
  return unit(add(mul(a,Math.sin((1-t)*w)),mul(b,Math.sin(t*w))));
}
function signedDelta(a,b){
  const d=unit(multiply(b,conj(a))),v=d.slice(0,3),l=norm(v);
  return l<1e-12?[0,0,0]:mul(v,(d[3]<0?-1:1)*2*Math.atan2(l,Math.abs(d[3]))*180/(Math.PI*l));
}
function independent(rig,k){
  const a={};
  function joint(n){
    if(own(a,n))return a[n];
    const v=rig[n],p=v.parent===null?null:joint(v.parent),q=unit(multiply(v.restQuat??identity,k.rotations[n]??identity));
    return a[n]={position:p?add(p.position,move(p.quatXYZW,v.offset)):k.root,
      quatXYZW:p?unit(multiply(p.quatXYZW,q)):q};
  }
  for(const n of keys(rig))joint(n);
  return a;
}
const smooth=t=>t*t*(3-2*t);
const scope=()=>({source:'supplied-offline-branch-take',executed:false,visualConfirmed:null,runtimeContinuity:null,betweenFrames:null});
function rigIdentity(r){
  return digest(Object.fromEntries(keys(r).map(k=>{
    const v=r[k];return [k,{parent:v.parent,offset:v.offset??[0,0,0],restQuat:v.restQuat??identity}];
  })));
}
function same(a,b){
  return norm(sub(a.position,b.position))<=4e-7&&angle(a.quatXYZW,b.quatXYZW)<=.00001;
}
function phase(frame,m,t){
  if(frame<m.inF||frame>=m.outF)return {sourceFrame:null,weight:0};
  const a=(frame-m.inF+1)/(t.enter+1),b=(m.outF-frame)/(t.leave+1);
  return {sourceFrame:t.start+frame-m.inF,weight:smooth(Math.min(1,a,b))};
}
function sample(keys,names,t){
  const i=keys.findIndex(x=>x.atS>=t-E);
  if(i<0||i===0&&Math.abs(keys[0].atS-t)>E)return null;
  const b=keys[i],a=keys[Math.max(0,i-1)],f=Math.abs(b.atS-t)<=E?1:(t-a.atS)/(b.atS-a.atS);
  const local=Object.fromEntries(names.map(k=>[k,blend(unit(a.rotations[k]??identity),unit(b.rotations[k]??identity),f)]));
  return Object.values(local).includes(null)?null:{atS:t,root:mix(a.root,b.root,f),rotations:local};
}
function hold(rows,n){
  let j=0;for(let i=0;i<rows.length;i++){j=rows[i].passed&&(!j||rows[i].frame===rows[i-1].frame+1)?j+1:rows[i].passed?1:0;
    if(j>=n)return {start:rows[i-n+1].frame,end:rows[i].frame+1};}
  return null;
}
export function install({globals,GtaError,s}){
  const plans=new WeakMap(),fail=x=>{throw new GtaError('branchTake: '+x);},need=(x,y)=>{if(!x)fail(y);};
  function clone(x,d=0,b={left:18000}){
    need(--b.left>=0&&d<=11,'brief exceeds inert data limits');
    if(x===null||typeof x==='boolean'||typeof x==='string'&&x.length<=1000||typeof x==='number'&&Number.isFinite(x))return x;
    need(typeof x==='object'&&!isProxy(x)&&!Object.getOwnPropertySymbols(x).length,'brief must be inert data');
    const desc=Object.getOwnPropertyDescriptors(x);
    if(Array.isArray(x)){
      need(x.length<=100&&Object.keys(desc).length===x.length+1,'dense bounded array required');
      return Array.from({length:x.length},(_,i)=>{need(desc[i]&&own(desc[i],'value'),'array getter or gap');return clone(desc[i].value,d+1,b);});
    }
    const p=Object.getPrototypeOf(x);need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'plain authored object required');
    const out=Object.create(null);
    for(const [k,v] of Object.entries(desc)){need(id(k)&&own(v,'value'),'non-data field '+k);out[k]=clone(v.value,d+1,b);}
    return out;
  }
  function fields(x,allowed,label){need(obj(x)&&keys(x).every(k=>allowed.includes(k)),'unexpected '+label+' fields');}
  function num(v,a,b,label){need(Number.isFinite(v)&&v>=a&&v<=b,'invalid '+label);return v;}
  function int(v,a,b,label){need(Number.isInteger(v),'integer '+label+' required');return num(v,a,b,label);}
  function span(v,a,b,n,label){
    need(Array.isArray(v)&&v.length===2,'required '+label+' half-open span');
    const s=int(v[0],a,b-n,label),t=int(v[1],s+n,b,label);return [s,t];
  }
  const exact=(m,f)=>({frame:f,presentation:{timeNumerator:(f-m.first)*m.den,timeDenominator:m.num},
    editorial:{timeNumerator:f*m.den,timeDenominator:m.num}});
  const time=(m,f)=>(f-m.first)*m.den/m.num;
  function parse(raw){
    const q=clone(raw),{clock:c}=q;
    fields(q,['name','venue','clock','range','edit','channels','protect','watch','branches','proxy','limits'],'brief');
    need(typeof q.name==='string'&&q.name.length>=1&&q.name.length<=40&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name)&&id(q.venue),'named brief and venue required');
    fields(c,['fps'],'clock');need(rates.has(c.fps),'supported rational fps required');
    const [numF,den]=c.fps.split('/').map(Number),[first,end]=span(q.range,0,100000,8,'master');
    need(end-first<=32,'master excerpt must be at most 32 frames');
    const [inF,outF]=span(q.edit,first+2,end-2,4,'splice');
    need(obj(q.channels)&&keys(q.channels).length>=1&&keys(q.channels).length<=12&&distinct(keys(q.channels)),'release named local rotation channels');
    const channels=Object.fromEntries(keys(q.channels).map(k=>[k,num(q.channels[k],.1,170,'authorized local rotation change degrees')]));
    need(Array.isArray(q.protect)&&q.protect.length>=1&&q.protect.length<=10,'protect at least one world joint');
    const protect=q.protect.map(v=>{
      fields(v,['joint','positionM','angleDeg'],'protected joint');need(id(v.joint),'known protected joint name required');
      return {joint:v.joint,pos:num(v.positionM??.004,.00001,.2,'protected world position tolerance'),
        angle:num(v.angleDeg??.5,.001,35,'protected world orientation tolerance')};
    });
    need(distinct(protect.map(v=>v.joint)),'repeated protected joint');
    need(Array.isArray(q.watch)&&q.watch.length>=1&&q.watch.length<=10&&q.watch.every(id)&&distinct(q.watch),'watch one to ten unique joint names');
    need(obj(q.branches)&&keys(q.branches).length>=2&&keys(q.branches).length<=3&&distinct(keys(q.branches))&&!own(q.branches,'master'),
      'provide two or three named branches separate from master');
    const branches=Object.fromEntries(keys(q.branches).map(k=>{
      const v=q.branches[k];
      fields(v,['venue','trials','cue'],'branch '+k);
      need(id(v.venue),'branch venue required');
      need(Array.isArray(v.trials)&&v.trials.length>=1&&v.trials.length<=5,'authorize one to five phase/ramp trials per branch');
      const trials=v.trials.map(t=>{
        fields(t,['start','enter','leave'],'trial');
        const enter=int(t.enter,1,8,'blend in'),leave=int(t.leave,1,8,'blend out');
        need(enter+leave<outF-inF,'leave at least one fully alternate frame');
        return {start:int(t.start,0,100000,'alternate source start'),enter,leave};
      });
      need(new Set(trials.map(digest)).size===trials.length,'repeated authorized trial');
      const o=v.cue;fields(o,['joint','target','window','holdFrames','positionM','minMasterM'],'branch callback cue');
      need(id(o.joint)&&Array.isArray(o.target)&&o.target.length===3&&o.target.every(z=>Number.isFinite(z)&&Math.abs(z)<=250),'cue needs a world marker and known joint');
      const [from,to]=span(o.window,inF,outF,1,'expected callback');
      return [k,{venue:v.venue,trials,cue:{joint:o.joint,target:o.target,from,to,hold:int(o.holdFrames??2,1,to-from,'consecutive cue frames'),
        tolerance:num(o.positionM??.03,.001,.3,'cue marker position tolerance'),contrast:num(o.minMasterM??.08,.005,3,'minimum cue contrast from master')}}];
    }));
    const L=q.limits??{};fields(L,['maxRootDeltaM','maxSpeedMps','maxAngularDegS','seamSpeedMps','seamAngularDegS'],'release limits');
    const limits={root:num(L.maxRootDeltaM??0,0,1,'master root displacement'),speed:num(L.maxSpeedMps??5,.05,30,'sampled world speed'),
      turn:num(L.maxAngularDegS??360,1,2000,'sampled angular speed'),seamV:num(L.seamSpeedMps??1.25,.01,15,'seam velocity change'),
      seamW:num(L.seamAngularDegS??140,1,1200,'seam angular velocity change')};
    return {q,clock:{fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:0},first,end,inF,outF,num:numF,den,channels,protect,watch:q.watch,branches,limits};
  }
  function enterSource(p,venue){
    const C=globals.storyCasting,H=C.handoff(p,{venue,limit:6}),clock=H.performance.clock,frames=[...H.retargetedKeys.frames];
    let next=H.retargetedKeys.nextIndex;
    while(next!==null){const h=C.handoff(p,{venue,limit:6,fromIndex:next});
      need(h.performance.sha256===H.performance.sha256&&h.recheckSha256===H.recheckSha256,'source custody changed between key pages');
      frames.push(...h.retargetedKeys.frames);next=h.retargetedKeys.nextIndex;}
    need(H.state==='authored'&&frames.length===H.retargetedKeys.totalFrames,'independently accepted source required');
    const rig=H.retargetedKeys.rig,names=keys(rig);
    return {p,venue,rig,names,clock,keys:frames,take:H.take,scorecardSha256:H.scorecardSha256,recheckSha256:H.recheckSha256,performanceSha256:H.performance.sha256,reads:new Map()};
  }
  function readSource(A,f){
    if(A.reads.has(f))return A.reads.get(f);
    if(f<A.clock.firstFrame||f>=A.clock.endFrame)return null;
    const c=A.clock,S=sample(A.keys,A.names,c.sourceStartS+(f-c.firstFrame)*c.den/c.num);
    if(!S)return null;
    const local=independent(A.rig,S),proof=[];
    for(let i=0;i<A.names.length;i+=18){
      const ids=A.names.slice(i,i+18),v=globals.storyCasting.motion(A.p,{take:A.take,venue:A.venue,frame:f,joints:ids});
      if(v.state!=='modeled'||v.comparisonState!=='rechecked'||v.recheckSha256!==A.recheckSha256||
        v.clock.editorial.timeNumerator!==f*c.den||v.clock.editorial.timeDenominator!==c.num||!ids.every(k=>same(v.joints[k],local[k])))return null;
      proof.push(v.replayPoseSha256);
    }
    const x={...S,joints:local,poseSha256:proof[0]};A.reads.set(f,x);return x;
  }
  function bake(m,A,rows){
    const P=globals.performanceBridge,frames=rows.map(({frame,key})=>({...key,atS:time(m,frame)}));
    const h=P.plan({name:m.q.name,take:{rig:A.rig,frames},clock:m.clock,proxy:m.q.proxy,guards:[]});
    need(h.state==='planned','cannot reopen exact sampled authored keys');
    for(const row of rows){
      const {frame:f,key}=row,ind=independent(A.rig,key);
      row.joints=ind;
      for(let i=0;i<A.names.length;i+=18){
        const names=A.names.slice(i,i+18),x=P.frame(h,f,{joints:names});
        need(x.state==='modeled'&&x.frame===f&&x.clock.editorial.timeNumerator===f*m.den&&x.clock.editorial.timeDenominator===m.num&&
          names.every(k=>same(ind[k],x.joints[k])),'independent reconstructed splice disagrees at frame '+f);
        row.performancePoseSha256=x.poseSha256;
      }
    }
    return {frames,h,rows};
  }
  function cue(m,z,b,master,compareMaster){
    const stats=[];
    for(let f=b.from;f<b.to;f++){
      const i=f-m.first,R=z.rows[i],here=R.joints[b.joint].position,ref=master.rows[i].joints[b.joint].position;
      const err=norm(sub(here,b.target)),contrast=norm(sub(here,ref));
      // Require full alternate poses for the branch's own claimed hold.
      // Contrast audits ask whether *another* branch reaches that target even during a blend.
      stats.push({frame:f,positionM:N(err),masterDistanceM:N(contrast),weight:N(R.weight),
        passed:err<=b.tolerance+E&&(!compareMaster||contrast+E>=b.contrast&&R.weight===1)});
    }
    return {hold:hold(stats,b.hold),closest:[...stats].sort((a,b)=>a.positionM-b.positionM||a.frame-b.frame)[0],stats};
  }
  function evidence(m,A,B,world,keyline){
    const {rows}=world,P=m.protect,delta=m.num/m.den,l=m.limits,watch=m.watch,seams=[];
    let protectedReads=0,outsideReads=0,rateReads=0,seamReads=0;
    for(let i=0;i<rows.length;i++){
      const r=rows[i],b=B.rows[i],f=r.frame,pre=rows[i-1],prevB=B.rows[i-1],out=f<m.inF||f>=m.outF;
      const breach=(code,joint,measured,allowed)=>r.breaches.push({code,joint,frame:f,measured:N(measured),allowed});
      for(const [k,lim] of Object.entries(m.channels)){
        const e=angle(r.key.rotations[k],b.key.rotations[k]);if(e>lim+E)breach('channel-local-rotation-limit',k,e,lim);
      }
      const root=norm(sub(r.key.root,b.key.root));if(root>l.root+E)breach('root-displacement-limit',null,root,l.root);
      for(const g of P){
        const a=r.joints[g.joint],w=b.joints[g.joint],p=norm(sub(a.position,w.position)),t=angle(a.quatXYZW,w.quatXYZW);protectedReads++;
        if(p>g.pos+E)breach('protected-world-position',g.joint,p,g.pos);
        if(t>g.angle+E)breach('protected-world-orientation',g.joint,t,g.angle);
      }
      if(out)for(const k of A.names){
        outsideReads++;if(!same(r.joints[k],b.joints[k]))breach('outside-splice-pose-changed',k,1,0);
      }
      if(!pre)continue;
      for(const k of watch){
        const a=pre.joints[k],w=r.joints[k],va=mul(sub(w.position,a.position),delta),
          aa=mul(signedDelta(a.quatXYZW,w.quatXYZW),delta);
        rateReads++;
        if(norm(va)>l.speed+E)breach('sampled-world-speed',k,norm(va),l.speed);
        if(norm(aa)>l.turn+E)breach('sampled-angular-speed',k,norm(aa),l.turn);
        if(f===m.inF||f===m.outF){
          const u=prevB.joints[k],v=b.joints[k],dp=norm(sub(va,mul(sub(v.position,u.position),delta))),
            da=norm(sub(aa,mul(signedDelta(u.quatXYZW,v.quatXYZW),delta)));
          seams.push({frame:f,joint:k,velocityDifferenceMps:N(dp),angularDifferenceDegS:N(da)});seamReads++;
          if(dp>l.seamV+E)breach('seam-velocity-break',k,dp,l.seamV);
          if(da>l.seamW+E)breach('seam-angular-break',k,da,l.seamW);
        }
      }
    }
    const call=cue(m,world,keyline,B,true);
    if(!call.hold)rows[call.closest.frame-m.first].breaches.push({frame:call.closest.frame,code:'distinct-callback-hold-missing',closest:call.closest});
    const counts={exactFrames:rows.length,protectedReads,outsideReads,rateReads,seamReads,independentWorldReads:rows.length*A.names.length};
    return {call,seams,counts,failures:rows.flatMap(r=>r.breaches)};
  }
  function trial(m,A,B,S,t,b,ix){
    const bare={trial:ix,input:t,entry:m.inF,exit:m.outF};
    function refuse(reason,frame=null){return {info:{...bare,state:'blocked',reason,frame}};}
    if(S.clock.fps!==m.clock.fps||rigIdentity(A.rig)!==rigIdentity(S.rig))return refuse('incompatible-authored-rig-or-clock');
    const rows=[];
    for(const r of B.rows){
      const f=r.frame,v=phase(f,m,t),old=r.key;
      if(!v.weight){rows.push({frame:f,...v,key:old,masterPoseSha256:r.inputPoseSha256,alternatePoseSha256:null,breaches:[]});continue;}
      const alt=readSource(S,v.sourceFrame);
      if(!alt)return refuse('alternate-frame-or-custody-unavailable',f);
      const rotations={...old.rotations};
      for(const k of keys(m.channels)){
        if(Math.abs(dot(old.rotations[k],alt.rotations[k]))<1e-9)return refuse('ambiguous-local-half-turn',f);
        rotations[k]=blend(old.rotations[k],alt.rotations[k],v.weight);
      }
      const root=m.limits.root===0?old.root:mix(old.root,alt.root,v.weight);
      rows.push({frame:f,...v,key:{root,rotations},masterPoseSha256:r.inputPoseSha256,alternatePoseSha256:alt.poseSha256,breaches:[]});
    }
    const z=bake(m,A,rows),audit=evidence(m,A,B,z,b.cue),ok=!audit.failures.length;
    return {z,audit,info:{...bare,state:ok?'candidate':'blocked',reason:ok?null:'splice-proof-failed',
      counts:audit.counts,call:audit.call.hold,witnesses:audit.failures.slice(0,10),failureCount:audit.failures.length}};
  }
  function plan(master,h,raw){
    const m=parse(raw),A=enterSource(master,m.q.venue),names=keys(m.branches),base=[];
    need(A.clock.fps===m.clock.fps,'master must use the exact authored fps');
    const j=[...keys(m.channels),...m.protect.map(x=>x.joint),...m.watch,...names.map(k=>m.branches[k].cue.joint)];
    need(j.every(k=>own(A.rig,k)),'all release, cue, and protected joints must exist in the master rig');
    for(let f=m.first;f<m.end;f++){
      const k=readSource(A,f);need(k,'master is missing an independently accepted exact frame '+f);
      base.push({frame:f,weight:0,sourceFrame:null,key:{root:k.root,rotations:k.rotations},
        inputPoseSha256:k.poseSha256,masterPoseSha256:k.poseSha256,alternatePoseSha256:null,breaches:[]});
    }
    const B=bake(m,A,base);
    need(obj(h)&&!isProxy(h)&&!Object.getOwnPropertySymbols(h).length,'original alternate audition handles required');
    const desc=Object.getOwnPropertyDescriptors(h);need(keys(desc).join(' ')===names.join(' '),'audition and branch IDs must match');
    const x={},sources={};
    for(const k of names){
      need(own(desc[k],'value'),'alternate handle accessor refused');
      const b=m.branches[k],S=enterSource(desc[k].value,b.venue);
      sources[k]={performanceSha256:S.performanceSha256,recheckSha256:S.recheckSha256,scorecardSha256:S.scorecardSha256,rigSha256:rigIdentity(S.rig)};
      x[k]=b.trials.map((t,i)=>trial(m,A,B,S,t,b,i));
    }
    const choice={},pairFailures=[],pairCache=new Map();let pairChecks=0;
    function confuse(actor,i,other){
      const k=actor+' '+i+' '+other;
      if(!pairCache.has(k))pairCache.set(k,cue(m,x[actor][i].z,m.branches[other].cue,B,false).hold);
      return pairCache.get(k);
    }
    function choose(i){
      if(i===names.length)return true;
      const n=names[i];
      for(const [t,p] of x[n].entries()){
        if(p.info.state!=='candidate')continue;
        let blocked=false;
        for(const [k,j] of Object.entries(choice))for(const [a,ix,b] of [[n,t,k],[k,j,n]]){
          const h=confuse(a,ix,b);pairChecks++;
          if(h){blocked=true;if(pairFailures.length<12)pairFailures.push({trial:ix,actor:a,confusedWith:b,window:h,code:'alternate-also-plays-rival-cue'});}
        }
        if(blocked)continue;
        choice[n]=t;if(choose(i+1))return true;delete choice[n];
      }
      return false;
    }
    const allIndividual=names.every(k=>x[k].some(t=>t.info.state==='candidate')),ok=allIndividual&&choose(0);
    const proofs=ok?Object.fromEntries(names.map(k=>{
      const a=x[k][choice[k]],r=a.z.rows;
      return [k,{keysSha256:digest(a.z.frames),performanceSha256:a.z.h.package.sha256,
        evidenceSha256:digest(r.map(v=>[v.frame,v.sourceFrame,v.weight,v.masterPoseSha256,v.alternatePoseSha256,v.performancePoseSha256])),
        counts:a.audit.counts}];
    })):null;
    const verification={allBranches:ok,mutuallyExclusiveAuthoredCues:ok,exclusivePairChecks:pairChecks,exactFrames:B.rows.length,
      outsidePoseUnchanged:ok,independentReconstruction:true,proofs,failedPairs:pairFailures};
    const receipt={format:'auteur.branch-take/1',state:ok?'rehearsed':'blocked',
      reason:ok?null:allIndividual?'no-mutually-distinct-branch-set':'no-passing-splice-for-at-least-one-branch',
      clock:{fps:m.clock.fps,firstFrame:m.first,endFrame:m.end},splice:[m.inF,m.outF],selected:ok?choice:null,
      branches:Object.fromEntries(names.map(k=>[k,x[k].map(({info:t})=>({trial:t.trial,state:t.state,reason:t.reason,call:t.call??null}))])),
      masterSha256:A.performanceSha256,authoredSha256:digest(m.q),sourcePackages:sources,verification,...scope()};
    receipt.sha256=digest(receipt);
    const p=structuredClone(receipt);plans.set(p,{m,A,B,x,receipt});return p;
  }
  function state(p){const z=plans.get(p);need(z,'keep original BranchTake handle in this invocation');return z;}
  function select(z,branch,i){
    if(branch===undefined){need(i===undefined,'master does not have trials');return {z:z.B,info:null};}
    need(id(branch)&&own(z.x,branch),'unknown branch');
    const ix=int(i??z.receipt.selected?.[branch]??0,0,z.x[branch].length-1,'trial index');
    return z.x[branch][ix];
  }
  function inspect(p,raw){
    const z=state(p),o=clone(raw);fields(o,['branch','trial'],'inspection');
    need(o.branch!==undefined,'choose a branch to inspect');
    const a=select(z,o.branch,o.trial);
    return structuredClone({...a.info,branch:o.branch,selected:z.receipt.selected?.[o.branch]===a.info.trial,
      verification:a.audit?{count:a.audit.counts,seams:[...a.audit.seams].sort((a,b)=>b.velocityDifferenceMps-a.velocityDifferenceMps).slice(0,12),
        callback:a.audit.call.stats.slice(0,12)}:null,branchPlanSha256:z.receipt.sha256,...scope()});
  }
  function frame(p,raw){
    const z=state(p),o=clone(raw);fields(o,['frame','branch','trial','joints'],'frame display');
    const a=select(z,o.branch,o.trial),f=int(o.frame,z.m.first,z.m.end-1,'frame');
    need(Array.isArray(o.joints)&&o.joints.length>=1&&o.joints.length<=16&&o.joints.every(k=>id(k)&&own(z.A.rig,k))&&distinct(o.joints),'choose one to sixteen known joints');
    if(!a.z)return {state:'blocked',reason:a.info.reason,clock:exact(z.m,f),...scope()};
    const r=a.z.rows[f-z.m.first],out={clock:exact(z.m,f),sourceFrame:r.sourceFrame,weight:N(r.weight),
      joints:Object.fromEntries(o.joints.map(k=>[k,r.joints[k]])),poseSha256:r.performancePoseSha256,masterPoseSha256:r.masterPoseSha256,
      alternatePoseSha256:r.alternatePoseSha256,breaches:r.breaches.slice(0,12)};
    return structuredClone({state:r.breaches.length?'blocked':'modeled',...out,frameSha256:digest(out),branchPlanSha256:z.receipt.sha256,...scope()});
  }
  function review(p,raw){
    const z=state(p),o=clone(raw);fields(o,['branch','trial','frames','reviewFailed'],'review');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    const a=select(z,o.branch,o.trial);
    need(a.z,'this refused trial has no preview geometry');
    const blocked=o.branch!==undefined&&(a.info.state!=='candidate'||z.receipt.selected?.[o.branch]!==a.info.trial);
    need(!blocked||o.reviewFailed===true,'nonselected review needs explicit reviewFailed approval');
    const v=globals.performanceBridge.sheet(a.z.h,{frames:o.frames});
    need(v.state==='proxy-reviewed'&&s.images[v.image-1]?.via==='supplied-proxy','scoped modeled sheet required');
    if(blocked)s.images[v.image-1].note='UNCLEARED ALTERNATE ONLY. Authored proxy, not game capture.';
    return {...v,state:blocked?'refused-branch-review':o.branch?'rehearsed-branch-review':'master-review',branch:o.branch??null,branchPlanSha256:z.receipt.sha256,...scope()};
  }
  function handoff(p,raw){
    const z=state(p),o=clone(raw);fields(o,['branch','fromIndex','limit'],'handoff');
    need(z.receipt.selected&&o.branch!==undefined,'all alternate choices must pass before handoff');
    const {info,z:Z}=select(z,o.branch),start=int(o.fromIndex??0,0,Z.frames.length-1,'key page start'),
      frames=Z.frames.slice(start,start+int(o.limit??3,1,6,'key page size'));
    const out={format:'auteur.branch-take-handoff/1',state:'authored',branch:o.branch,
      clock:z.m.clock,splice:[z.m.inF,z.m.outF],callback:info.call,choiceSha256:z.receipt.sha256,
      sourcePackage:z.receipt.sourcePackages[o.branch],performanceSha256:Z.h.package.sha256,evidenceSha256:z.receipt.verification.proofs[o.branch].evidenceSha256,keysSha256:digest(Z.frames),
      take:{state:'authored',rig:z.A.rig,frames,totalFrames:Z.frames.length,nextIndex:start+frames.length<Z.frames.length?start+frames.length:null},
      verification:info.counts,...scope()};
    return structuredClone({...out,sha256:digest(out)});
  }
  return {globals:{branchTake:{plan,inspect,frame,review,handoff}}};
}
