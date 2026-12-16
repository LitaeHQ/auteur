// Time-position an ensemble of independently selected authored performances.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {performanceDigest} from './performance_bridge.mjs';
import {axesFromRotation} from './spatial.mjs';
const tags=['ensemble blocking','dialogue reaction','causal story cue','cast timing','protected spacing','offline rehearsal'];
const example='const e=ensembleCue.plan({lead:leadAudition,reply:replyAudition},authoredEnsembleBrief); ';
export const api=[
  {name:'ensembleCue.plan',tags,sig:'ensembleCue.plan({actor:originalStoryCastingAudition,...},{name,clock,actors,beats,minSeparationM=.4,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,roles,selected,search,sha256,executed:false}',
    summary:'Offline. Place independently rechecked performance clips onto one authored stage timeline; search only allowed entrances, with partner facing, causal cue windows and sampled spacing. See docs/ensemble-cue.md.',example:example+'return e;'},
  {name:'ensembleCue.attempt',tags,sig:'ensembleCue.attempt(originalEnsemble,index)',
    required:['state','executed'],returns:'{state,index,starts,minimumSeparation,cues,witnesses,executed:false}',
    summary:'Offline. Inspect any attempted cast start vector, whether failed or selected. Differentiate temporal incompatibility, spacing failure and unavailable partner pose.',example:example+'return ensembleCue.attempt(e,0);'},
  {name:'ensembleCue.frame',tags,sig:'ensembleCue.frame(originalEnsemble,{frame,attempt?})',
    required:['state','executed'],returns:'{state,clock,actors,beats,spacing,frameSha256,executed:false}',
    summary:'Offline. Read the source-frame receipt for each cast role, simultaneous sampled separations and measured partner-facing tests at one exact shared frame.',example:example+'return ensembleCue.frame(e,{frame:12,attempt:0});'},
  {name:'ensembleCue.review',tags,sig:'ensembleCue.review(originalEnsemble,{frames,attempt?,proxy,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,tiles,ensembleSha256,executed:false}',
    summary:'Offline. Reuse proxy Playblast to show the co-present authored actor poses from one frozen supplied view. Negative comparisons must be explicit; no optical/camera or gameplay claim.',example:example+'if(e.state!=="staged")return e; return ensembleCue.review(e,{frames:[12,15],proxy:comparisonView});'},
  {name:'ensembleCue.handoff',tags,sig:'ensembleCue.handoff(originalEnsemble)',
    required:['state','executed'],returns:'{state,clipMap,beats,ensembleSha256,frameEvidenceSha256,executed:false}',
    summary:'Offline. Return only the fully checked exact clock, source clip intervals and chosen causal beat intervals for the staged ensemble. No edit, launch or release action.',example:example+'if(e.state!=="staged")return e; return ensembleCue.handoff(e);'}
];
const R=Math.PI/180,E=1e-8,proofE=2e-6,fpsSet=new Set(['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h,unique=x=>[...new Set(x)],keys=x=>Object.keys(x).sort();
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=x=>Math.hypot(...x);
const unit=x=>mul(x,1/norm(x)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const round=x=>Math.round(x*1e8)/1e8||0,sha=b=>createHash('sha256').update(b).digest('hex');
const scope=()=>({source:'supplied-offline-ensemble-cue',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null});
const conj=q=>[-q[0],-q[1],-q[2],q[3]];
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
function euler(q,fail){
  const rr=turn(q,[1,0,0]),f=turn(q,[0,1,0]),u=turn(q,[0,0,1]);
  const pitch=Math.asin(Math.max(-1,Math.min(1,f[2]))),pole=Math.hypot(f[0],f[1])<1e-8;
  const a=[pitch/R,pole?0:Math.atan2(-rr[2],u[2])/R,(pole?Math.atan2(rr[1],rr[0]):Math.atan2(-f[0],f[1]))/R];
  const b=axesFromRotation(a);
  if(norm(sub(b.right,rr))>proofE||norm(sub(b.forward,f))>proofE||norm(sub(b.up,u))>proofE)fail('proxy orientation does not reconstruct the selected world frame');
  return a;
}
function clockAt(m,n){
  return {frame:n,presentation:{timeNumerator:(n-m.first)*m.den,timeDenominator:m.num},
    editorial:{timeNumerator:n*m.den,timeDenominator:m.num}};
}
function sourceAt(m,A,start,f){
  const out={};
  for(const a of m.ids){
    const t=A[a],source=t.from+f-start[a],p=t.samples.get(source);
    out[a]=p?{phase:'active',actor:a,roleTake:t.take,sourceFrame:source,sourceClock:p.clock,packageSha256:t.packageSha256,
      poseSha256:p.poseSha256,replayPoseSha256:p.replayPoseSha256,joints:p.joints}:
      {phase:'absent',actor:a,roleTake:t.take,sourceFrame:null,joints:null};
  }
  return out;
}
function spacing(m,row,f){
  const out=[];
  for(const [i,a] of m.ids.entries())for(const b of m.ids.slice(i+1)){
    if(row[a].phase!=='active'||row[b].phase!=='active')continue;
    const P=row[a].joints[m.actors[a].root].position,Q=row[b].joints[m.actors[b].root].position,d=Math.hypot(P[0]-Q[0],P[1]-Q[1]);
    out.push({frame:f,a,b,distanceM:round(d),minimumM:m.minimum,passed:d+E>=m.minimum});
  }
  return out;
}
function estimate(m,c,row,f){
  const a=row[c.actor],b=row[c.partner],out={id:c.id,frame:f,eligible:false,reason:null,actor:c.actor,partner:c.partner,
    sourceFrames:[a.sourceFrame,b.sourceFrame],distanceM:null,actorAngleDeg:null,partnerAngleDeg:null};
  function block(why){return {...out,reason:why};}
  if(f<c.from||f>c.by)return block('outside-declared-beat-window');
  if(a.phase!=='active'||b.phase!=='active')return block('partner-not-co-present');
  if(c.actorSpan&&(a.sourceFrame<c.actorSpan[0]||a.sourceFrame>=c.actorSpan[1])||
    c.partnerSpan&&(b.sourceFrame<c.partnerSpan[0]||b.sourceFrame>=c.partnerSpan[1]))return block('outside-required-source-phase');
  const P=a.joints[m.actors[c.actor].aim],Q=b.joints[m.actors[c.partner].aim],v=sub(Q.position,P.position),d=norm(v);
  out.distanceM=round(d);
  if(d<E)return block('coincident-aim-points');
  if(c.look!==null){
    const u=turn(P.quatXYZW,m.actors[c.actor].forward);
    out.actorAngleDeg=round(Math.atan2(norm(cross(u,v)),dot(u,v))/R);
  }
  if(c.replyLook!==null){
    const u=turn(Q.quatXYZW,m.actors[c.partner].forward),w=mul(v,-1);
    out.partnerAngleDeg=round(Math.atan2(norm(cross(u,w)),dot(u,w))/R);
  }
  if(d<c.near-E||d>c.far+E)return block('partner-distance-outside-window');
  if(c.look!==null&&out.actorAngleDeg>c.look+E)return block('actor-not-facing-partner');
  if(c.replyLook!==null&&out.partnerAngleDeg>c.replyLook+E)return block('partner-not-facing-actor');
  return {...out,eligible:true};
}
function schedule(m,spots,budget){
  const chosen={},possible=(c,from,prior)=>{
    const end=from+c.hold-1;
    return c.after.every(a=>{
      const v=prior[a.id];if(!v)return true;
      const gap=from-v.endFrame-1;
      return gap>=a.min&&gap<=a.max;
    })&&end<=c.by;
  };
  let exhausted=false;
  function walk(i){
    if(i===m.beats.length)return true;
    const c=m.beats[i];
    for(const f of spots[c.id]){
      if(++budget.used>budget.limit){exhausted=true;return false;}
      if(!possible(c,f,chosen))continue;
      chosen[c.id]={id:c.id,fromFrame:f,endFrame:f+c.hold-1,headroomFrames:c.by-f-c.hold+1};
      const compatible=m.beats.slice(i+1).every(next=>spots[next.id].some(t=>possible(next,t,chosen)));
      if(compatible&&walk(i+1))return true;
      delete chosen[c.id];
      if(exhausted)return false;
    }
    return false;
  }
  const ok=walk(0);
  return {chosen:ok?Object.values(chosen):null,exhausted};
}
export function install({globals,s,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('ensembleCue: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:30000},d=0){
    need(--b.left>=0&&d<=12,'input too large');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'){need(Number.isFinite(v),'nonfinite authored number');return v;}
    if(typeof v==='string'&&v.length<=2048)return v;
    need(typeof v==='object'&&!isProxy(v),'input must be inert data');
    need(!Object.getOwnPropertySymbols(v).length,'symbol fields not allowed');
    const desc=Object.getOwnPropertyDescriptors(v);
    if(Array.isArray(v)){
      need(v.length<=256&&Object.keys(desc).length===v.length+1,'expected dense bounded array');
      return Array.from({length:v.length},(_,i)=>{need(desc[i]&&'value' in desc[i],'invalid array cell');return clone(desc[i].value,b,d+1);});
    }
    const p=Object.getPrototypeOf(v);
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain input');
    const out=Object.create(null);
    for(const [k,q] of Object.entries(desc)){need(id(k)&&'value' in q,'invalid field '+k);out[k]=clone(q.value,b,d+1);}
    return out;
  }
  function fields(x,ks,label){need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function tuple(x,n,lo,hi,label){need(Array.isArray(x)&&x.length===n&&x.every(q=>within(q,lo,hi)),'invalid '+label);return x;}
  function frameSpan(x,label){
    const y=tuple(x,2,0,100064,label);need(y.every(Number.isInteger)&&y[1]>y[0],'half-open integer '+label+' required');return y;
  }
  function parse(raw){
    const q=clone(raw),c=q.clock;
    fields(q,['name','clock','actors','beats','minSeparationM','limits'],'ensemble spec');
    need(typeof q.name==='string'&&within(q.name.length,1,56)&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name),'invalid ensemble name');
    fields(c,['fps','frames','firstFrame'],'shared clock');
    need(fpsSet.has(c.fps),'choose an exact rational frame rate');
    const first=int(c.firstFrame??0,0,100000,'first frame'),stop=first+int(c.frames,3,64,'frame count');
    const [numF,den]=c.fps.split('/').map(Number);
    need(obj(q.actors)&&within(Object.keys(q.actors).length,2,3),'choose two or three named ensemble actors');
    const ids=keys(q.actors);
    need(unique(ids.map(x=>x.toLowerCase())).length===ids.length,'case-folded actor IDs must be unique');
    const actors=Object.fromEntries(ids.map(a=>{
      const o=q.actors[a];fields(o,['venue','sourceSpan','starts','preferred','root','aim','forward','witnessJoints'],'actor '+a);
      need(id(o.venue)&&id(o.root)&&id(o.aim),'actor needs known venue, anchor and aiming joint names');
      const span=frameSpan(o.sourceSpan,'actor span'),len=int(span[1]-span[0],1,stop-first,'actor source frame count');
      need(Array.isArray(o.starts)&&within(o.starts.length,1,6)&&unique(o.starts).length===o.starts.length,'choose one to six explicit start frames');
      const starts=o.starts.map(f=>int(f,first,stop-len,'actor start')).sort((a,b)=>a-b);
      const preferred=o.preferred??starts[0];need(starts.includes(preferred),'preferred entrance must be an authorized entrance');
      const rawF=tuple(o.forward??[0,1,0],3,-2,2,'actor local heading');need(norm(rawF)>.01,'nonzero actor heading required');
      const witnessJoints=o.witnessJoints??[];
      need(Array.isArray(witnessJoints)&&witnessJoints.length<=8&&unique(witnessJoints).length===witnessJoints.length&&witnessJoints.every(id),
        'choose up to eight named extra preview joints');
      return [a,{venue:o.venue,root:o.root,aim:o.aim,span,len,starts,preferred,forward:unit(rawF),witnessJoints}];
    }));
    need(Array.isArray(q.beats)&&within(q.beats.length,1,8),'choose one to eight relation beats');
    const seen=[];
    const beats=q.beats.map(o=>{
      fields(o,['id','actor','partner','fromFrame','byFrame','holdFrames','distanceM','actorFacingDeg','partnerFacingDeg',
        'actorSourceSpan','partnerSourceSpan','after'],'relation beat');
      need(id(o.id)&&!seen.some(k=>k.toLowerCase()===o.id.toLowerCase())&&ids.includes(o.actor)&&ids.includes(o.partner)&&
        o.actor!==o.partner,'invalid beat identity or actor pair');
      const from=int(o.fromFrame,first,stop-1,'beat first frame'),by=int(o.byFrame,from,stop-1,'beat deadline'),
        hold=int(o.holdFrames??1,1,by-from+1,'beat contiguous hold');
      const [near,far]=tuple(o.distanceM??[.3,4],2,.01,30,'partner distance band');need(far>=near,'partner distance interval reversed');
      function source(v,a){
        if(v===undefined)return null;const p=frameSpan(v,'beat source phase');
        need(p[0]>=actors[a].span[0]&&p[1]<=actors[a].span[1],'beat source phase must lie in actor clip');
        return p;
      }
      const d=o.after??[];
      need(Array.isArray(d)&&d.length<=4,'invalid beat dependencies');
      const after=d.map(r=>{
        fields(r,['id','minGapFrames','maxGapFrames'],'beat dependency');
        need(seen.includes(r.id),'preceding named beat required');
        const min=int(r.minGapFrames??0,0,stop-first-1,'minimum frames strictly between beats'),
          max=int(r.maxGapFrames??stop-first-1,min,stop-first-1,'maximum frames strictly between beats');
        return {id:r.id,min,max};
      });
      need(unique(after.map(a=>a.id)).length===after.length,'duplicate beat dependency');
      seen.push(o.id);
      return {id:o.id,actor:o.actor,partner:o.partner,from,by,hold,near,far,
        look:o.actorFacingDeg===undefined?null:num(o.actorFacingDeg,.1,178,'actor facing tolerance'),
        replyLook:o.partnerFacingDeg===undefined?null:num(o.partnerFacingDeg,.1,178,'reply facing tolerance'),
        actorSpan:source(o.actorSourceSpan,o.actor),partnerSpan:source(o.partnerSourceSpan,o.partner),after};
    });
    const lim=q.limits??{};fields(lim,['startTrials','cueSearchNodes'],'search limits');
    return {name:q.name,raw:q,first,stop,clock:{fps:c.fps,frames:c.frames,firstFrame:first,endFrame:stop},num:numF,den,ids,actors,beats,
      minimum:num(q.minSeparationM??.4,.01,8,'shared XY spacing bound'),startTrials:int(lim.startTrials??128,1,216,'entrance trial limit'),
      cueSearchNodes:int(lim.cueSearchNodes??36000,50,100000,'cue search node limit')};
  }
  function bind(m,h){
    need(obj(h)&&!isProxy(h)&&!Object.getOwnPropertySymbols(h).length,'original StoryCasting actor handles required');
    const d=Object.getOwnPropertyDescriptors(h),C=globals.storyCasting,A={};
    need(keys(d).join(' ' )===m.ids.join(' '),'actor handles must match actor IDs exactly');
    for(const k of m.ids){
      need('value' in d[k],'actor audition handle cannot be an accessor');
      const a=m.actors[k],p=d[k].value,receipt=C.handoff(p,{venue:a.venue,limit:1}),
        c=receipt.performance.clock;
      need(receipt.state==='authored'&&c.fps===m.clock.fps,'every selected actor needs the same exact clock rate');
      need(a.span[0]>=c.firstFrame&&a.span[1]<=c.endFrame,'actor span must fit the independently accepted venue package');
      const selected=unique([a.root,a.aim,...a.witnessJoints]),samples=new Map();
      for(let f=a.span[0];f<a.span[1];f++){
        const w=C.motion(p,{take:receipt.take,venue:a.venue,frame:f,joints:selected});
        need(w.state==='modeled'&&w.comparisonState==='rechecked'&&w.frame===f&&w.recheckSha256===receipt.recheckSha256&&
          w.clock.editorial.timeNumerator===f*m.den&&w.clock.editorial.timeDenominator===m.num,
          'independently accepted source pose/time unavailable: '+k+' frame '+f);
        samples.set(f,w);
      }
      A[k]={take:receipt.take,venue:a.venue,packageSha256:receipt.performance.sha256,castingSha256:receipt.scorecardSha256,
        recheckSha256:receipt.recheckSha256,from:a.span[0],end:a.span[1],samples};
    }
    return A;
  }
  function options(m){
    let out=[{}];
    for(const a of m.ids)out=out.flatMap(o=>m.actors[a].starts.map(f=>({...o,[a]:f})));
    const cost=a=>m.ids.reduce((s,k)=>s+Math.abs(a[k]-m.actors[k].preferred),0);
    return out.map(starts=>({starts,costFrames:cost(starts)})).sort((a,b)=>a.costFrames-b.costFrames||
      (m.ids.map(k=>a.starts[k]-b.starts[k]).find(x=>x!==0)??0));
  }
  function trial(m,A,O,N,budget){
    const spots=Object.fromEntries(m.beats.map(b=>[b.id,[]])),runs={},blockers={},nearby={};
    let min=null,failed=null,overlapPairs=0;
    for(let f=m.first;f<m.stop;f++){
      const row=sourceAt(m,A,O.starts,f);
      for(const x of spacing(m,row,f)){
        overlapPairs++;
        if(min===null||x.distanceM<min.distanceM)min=x;
        if(!x.passed&&!failed)failed=x;
      }
      for(const c of m.beats){
        if(f<c.from||f>c.by)continue;
        const w=estimate(m,c,row,f);
        if(!w.eligible){runs[c.id]=0;
          blockers[c.id]??={};
          blockers[c.id][w.reason]=(blockers[c.id][w.reason]??0)+1;
          nearby[c.id]??=w;
          continue;
        }
        runs[c.id]=(runs[c.id]??0)+1;
        if(runs[c.id]>=c.hold)spots[c.id].push(f-c.hold+1);
      }
    }
    const r={index:N,starts:O.starts,costFrames:O.costFrames,state:'blocked',reason:null,minimumSeparation:min,firstSpacingFailure:failed,
      checkedPairFrames:overlapPairs,beats:null,cues:m.beats.map(c=>({id:c.id,eligibleStarts:spots[c.id].length,first:spots[c.id][0]??null,
        last:spots[c.id].at(-1)??null,blockedSamples:blockers[c.id]??{},firstRefusal:nearby[c.id]??null}))};
    if(failed){r.reason='protected-cast-spacing-refused';return r;}
    if(Object.values(spots).some(x=>x.length===0)){r.reason='no-eligible-sampled-beat-hold';return r;}
    const g=schedule(m,spots,budget);
    if(!g.chosen){r.reason=g.exhausted?'causal-search-budget-exhausted':'no-compatible-causal-holds';return r;}
    r.state='staged';r.beats=g.chosen;return r;
  }
  function frameData(m,A,k,f){
    const actors=sourceAt(m,A,k.starts,f),payload={clock:clockAt(m,f),actors,
      beats:m.beats.map(c=>estimate(m,c,actors,f)),spacing:spacing(m,actors,f)};
    return {state:'modeled',...payload,frameSha256:performanceDigest(payload),...scope()};
  }
  function plan(handles,raw){
    need(globals.storyCasting?.handoff&&globals.storyCasting?.motion,'StoryCasting motion witness is required');
    const m=parse(raw),A=bind(m,handles),O=options(m),T=[],budget={used:0,limit:m.cueSearchNodes};
    let selected=null;
    for(const opt of O.slice(0,m.startTrials)){
      const q=trial(m,A,opt,T.length,budget);T.push(q);
      if(q.state==='staged'){selected=q;break;}
      if(q.reason==='causal-search-budget-exhausted')break;
    }
    const reason=selected?null:budget.used>budget.limit?'causal-search-budget-exhausted':T.length<O.length?
      'entrance-search-budget-exhausted':'no-authorized-ensemble-schedule';
    const roles=m.ids.map(id=>({id,take:A[id].take,venue:A[id].venue,sourceSpan:[A[id].from,A[id].end],packageSha256:A[id].packageSha256,
      castingSha256:A[id].castingSha256,recheckSha256:A[id].recheckSha256}));
    const receipt={format:'auteur.ensemble-cue/1',name:m.name,state:selected?'staged':'blocked',reason,clock:m.clock,roles,
      selected:selected?{index:selected.index,starts:selected.starts,costFrames:selected.costFrames,beats:selected.beats,
        minimumSeparation:selected.minimumSeparation,checkedPairFrames:selected.checkedPairFrames}:null,
      frameEvidenceSha256:selected?performanceDigest(Array.from({length:m.stop-m.first},(_,i)=>frameData(m,A,selected,m.first+i).frameSha256)):null,
      trialSha256:performanceDigest(T),authoredSha256:performanceDigest(m.raw),
      search:{candidates:O.length,tested:T.length,notTried:O.length-T.length,cueNodes:Math.min(budget.used,budget.limit),cueNodeLimit:budget.limit},
      ...scope()};
    receipt.sha256=performanceDigest(receipt);
    const out=structuredClone(receipt);plans.set(out,{m,A,T,selected,receipt});return out;
  }
  function original(p){const z=plans.get(p);need(z,'use original ensemble in one invocation');return z;}
  function at(z,n){return z.T[int(n??z.selected?.index??0,0,z.T.length-1,'trial index')];}
  function attempt(p,n){const z=original(p),t=at(z,n);return structuredClone({...t,ensembleSha256:z.receipt.sha256,...scope()});}
  function frame(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frame','attempt'],'world frame options');
    const q=at(z,o.attempt),f=int(o.frame,z.m.first,z.m.stop-1,'shared frame');
    return {...frameData(z.m,z.A,q,f),attempt:q.index,ensembleSha256:z.receipt.sha256};
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','attempt','proxy','reviewFailed'],'proxy review');
    const q=at(z,o.attempt),bad=q.state!=='staged';
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    need(!bad||o.reviewFailed===true,'failed ensemble needs explicit reviewFailed');
    need(globals.playblast?.sheet&&Array.isArray(s?.images),'Playblast proxy renderer is required');
    need(Array.isArray(o.frames)&&within(o.frames.length,1,6)&&o.frames.every((f,i)=>Number.isInteger(f)&&f>=z.m.first&&f<z.m.stop&&
      (!i||f>o.frames[i-1])),'choose one to six ordered distinct shared frames');
    fields(o.proxy,['roles','view','width','height','background','focus'],'fixed proxy');
    const P=o.proxy;
    need(obj(P.roles)&&within(Object.keys(P.roles).length,1,12),'supply one to twelve fixed proxy boxes');
    const boxes={},roleMap={};
    for(const k of keys(P.roles)){
      const a=P.roles[k];fields(a,['actor','joint','min','max','colour'],'proxy box');
      need(z.m.ids.includes(a.actor)&&id(a.joint)&&z.A[a.actor].samples.get(z.A[a.actor].from)?.joints[a.joint],
        'proxy must use an explicitly witnessed actor joint');
      boxes[k]={min:a.min,max:a.max,pos:[0,0,0],...(a.colour===undefined?{}:{colour:a.colour})};roleMap[k]={actor:a.actor,joint:a.joint};
    }
    const data=o.frames.map(f=>frameData(z.m,z.A,q,f)),frames=data.map(f=>{
      const poses={};
      for(const [k,r] of Object.entries(roleMap)){
        const j=f.actors[r.actor].joints?.[r.joint];
        need(j,'proxy review does not invent an absent actor; pick co-present frames or smaller cast');
        poses[k]={pos:j.position,rotDeg:euler(j.quatXYZW,fail)};
      }
      const t=f.clock.presentation;return {atS:t.timeNumerator/t.timeDenominator,poses};
    });
    const sheet=globals.playblast.sheet({boxes,frames,view:P.view,width:P.width??192,height:P.height??108,
      background:P.background??'#202940',focus:P.focus??[]});
    const image=s.images[sheet.image-1];
    need(image?.via==='supplied-proxy'&&sheet.frames.length===data.length,'Playblast failed to attach exact proxy tiles');
    if(bad)image.note='FAILED ENSEMBLE COMPARISON ONLY. Supplied proxy, not game capture.';
    return {state:bad?'failed-ensemble-review':'staged-ensemble-review',image:sheet.image,sheetSha256:sha(Buffer.from(image.data,'base64')),
      ensembleSha256:z.receipt.sha256,attempt:q.index,proxySha256:performanceDigest(P),
      tiles:data.map((f,i)=>({frame:f.clock.frame,frameSha256:f.frameSha256,xy:sheet.frames[i].tile,
        sources:Object.fromEntries(unique(Object.values(roleMap).map(r=>r.actor)).sort().map(k=>[k,f.actors[k].poseSha256]))})),...scope()};
  }
  function handoff(p){
    const z=original(p);need(z.selected,'choose a fully staged ensemble before handoff');
    const r={format:'auteur.ensemble-blocking/1',state:'staged',ensembleSha256:z.receipt.sha256,clock:z.m.clock,
      clipMap:z.receipt.roles.map(r=>({...r,sharedSpan:[z.selected.starts[r.id],z.selected.starts[r.id]+z.m.actors[r.id].len]})),
      beats:z.selected.beats,frameEvidenceSha256:z.receipt.frameEvidenceSha256,...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{ensembleCue:{plan,attempt,frame,review,handoff}}};
}
