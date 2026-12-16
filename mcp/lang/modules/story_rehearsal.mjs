// Bounded authored story re-rehearsal; edit only explicitly released LOCAL key channels.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['rehearsal repair','story performance','bounded retime','pose keys','portable','protected poses','offline'];
const example=`
const rig={root:{parent:null},heel:{parent:"root",offset:[0,0,-1]},pivot:{parent:"root"},signal:{parent:"pivot",offset:[.4,0,0]}};
const take=f=>({rig,frames:[0,f,8].map(n=>({atS:n/24,root:[0,0,1],rotations:{pivot:n?[0,0,Math.SQRT1_2,Math.SQRT1_2]:[0,0,0,1]}}))});
const marks={one:{point:[0,0,0]},two:{point:[2,0,0]},three:{point:[0,2,0]},held:{point:[2,2,0],check:true}};
const proxy=x=>({roles:{signal:{joint:"signal",min:[-.05,-.05,-.05],max:[.05,.05,.05]}},view:{pos:[x+1,-3,1.8],target:[x,0,1],fov:48}});
const sockets=x=>({heel:{keys:[[0,[x,0,0]],[8,[x,0,0]]]}});
const venue=(x,shift)=>({marks:Object.fromEntries(Object.entries(marks).map(([k,v])=>[k,[x+v.point[0],v.point[1],0]])),
  sockets:sockets(x),proxy:proxy(x),cueMarks:{signal:[x+shift,.4,1]}});
const p=storyRehearsal.repair({audition:{name:"Gallery signal",clock:{fps:"24/1",frames:9},marks,
  source:{sockets:sockets(0),proxy:proxy(0)},takes:{late:take(6),reference:take(7)},
  contacts:[{id:"planted",joint:"heel",socket:"heel"}],
  cues:[{id:"signal",joint:"signal",fromFrame:1,byFrame:5,holdFrames:2,positionM:.04}],
  venues:{left:venue(2,0),right:venue(4,.01)}},take:"late",
  phases:[{id:"raise",joints:["pivot"],fromFrame:0,anchorFrame:6,toFrame:8,shifts:[-2,-1]}],
  protect:[{id:"heel",joint:"heel",positionM:.001,angleDeg:.1}]});
`;
export const api=[
  {name:'storyRehearsal.repair',tags,sig:'storyRehearsal.repair({audition,take,phases,protect,minHeadroomFrames=0,maxHeadroomLossFrames=0,maxTrials=4})',
    required:['state','reason','executed'],returns:'{state,reason,baselineSha256,attempts,selectedAttempt,search,sha256,executed:false}',
    summary:'Offline. Retime only explicitly allowed local pose channels and exact authored windows, rerun StoryCasting on every original venue, preserve previously passing cue slack and independently checked world poses. See docs/story-rehearsal.md.',
    example:example+'return p;'},
  {name:'storyRehearsal.inspect',tags,sig:'storyRehearsal.inspect(originalRepair,{attempt?,venue,cue?,fromFrame?,limit?})',
    required:['state','executed'],returns:'{state,trial,comparison?,protection?,executed:false}',
    summary:'Offline. Review a prior failed/accepted trial or the baseline; show exact attempted retime, preserved or lost cues, protected-pose drift and paged story timing samples.',
    example:example+'return storyRehearsal.inspect(p,{venue:"right",cue:"signal",fromFrame:4});'},
  {name:'storyRehearsal.review',tags,sig:'storyRehearsal.review(originalRepair,{attempt?,venue,frames?,reviewRefused=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,retimeSha256,attempt,protectedAuthority:false,executed:false}',
    summary:'Offline. Render the ordinary StoryCasting proxy for one baseline/repair comparison. A timing, cue-regression or pose-refused variant always requires explicit negative inspection.',
    example:example+'return storyRehearsal.review(p,{attempt:"baseline",venue:"right",frames:[3,5,7],reviewRefused:true});'},
  {name:'storyRehearsal.handoff',tags,sig:'storyRehearsal.handoff(originalRepair,{venue,fromIndex?,limit?})',
    required:['state','executed'],returns:'{state,retimeSha256,applied,sourceKeys,selectedVenuePackage,executed:false}',
    summary:'Offline. Export verified source key pages and the corresponding accepted winner venue package only after the full rehearsal gate.',
    example:example+'if(p.state==="blocked")return p; return storyRehearsal.handoff(p,{venue:"right",limit:4});'}
];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const U=[0,0,0,1],epsilon=1e-8,proofE=2e-6;
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=x=>Math.hypot(...x);
const sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(x=>x*n),unit=x=>mul(x,1/norm(x));
const qdist=(a,b)=>Math.min(norm(sub(a,b)),norm(sub(a,mul(b,-1))));
const diff=(a,b)=>norm(sub(a,b)),mix=(a,b,v)=>a.map((q,i)=>q+(b[i]-q)*v);
const angle=(a,b)=>4*Math.asin(Math.min(1,qdist(unit(a),unit(b))/2))*180/Math.PI;
const round=n=>Math.round(n*1e8)/1e8||0;
const unique=x=>[...new Set(x)], cmp=(a,b)=>a<b?-1:a>b?1:0;
const scope=()=>({source:'supplied-offline-story-rehearsal',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null});
function slerp(a,b,v){
  let x=unit(a),y=unit(b),d=dot(x,y);
  if(d<0){d=-d;y=mul(y,-1);}
  if(d>1-1e-9)return unit(mix(x,y,v));
  const w=Math.acos(Math.max(-1,Math.min(1,d))),s=Math.sin(w);
  return x.map((k,i)=>(k*Math.sin((1-v)*w)+y[i]*Math.sin(v*w))/s);
}
function bracket(rows,f){
  const k=rows.findIndex(x=>x.frame>=f-epsilon);
  if(k>=0&&Math.abs(rows[k].frame-f)<epsilon)return [rows[k],rows[k],0];
  const a=rows[k-1],b=rows[k];return [a,b,(f-a.frame)/(b.frame-a.frame)];
}
function readLocal(rows,f,k){
  const [a,b,u]=bracket(rows,f),x=a.key.rotations?.[k]??U,y=b.key.rotations?.[k]??U;
  return u===0?[...x]:slerp(x,y,u);
}
function readRoot(rows,f){
  const [a,b,u]=bracket(rows,f);return mix(a.key.root,b.key.root,u);
}
const section=(f,a,b,c,A,B,C)=>f<=b?A+(f-a)*(B-A)/(b-a):B+(f-b)*(C-B)/(c-b);
function forward(k,a,d){return section(k,a.fromFrame,a.anchorFrame,a.toFrame,a.fromFrame,a.anchorFrame+d,a.toFrame);}
function reversed(k,a,d){return section(k,a.fromFrame,a.anchorFrame+d,a.toFrame,a.fromFrame,a.anchorFrame,a.toFrame);}
function code(a){return a.map(d=>String(d)).join(',');}
function variants(phases){
  let states=[[]];
  for(const p of phases)states=states.flatMap(a=>[0,...p.shifts].map(d=>[...a,d]));
  return states.filter(a=>a.some(d=>d!==0)).map(a=>({moves:a,cost:a.reduce((z,x)=>z+Math.abs(x),0)}))
    .sort((a,b)=>a.cost-b.cost||a.moves.filter(Boolean).length-b.moves.filter(Boolean).length||cmp(code(a.moves),code(b.moves)));
}
function warp(m,delta){
  const frames=new Set(m.keys.map(x=>x.frame)),active=new Map();
  for(let i=0;i<delta.moves.length;i++){
    const d=delta.moves[i];if(d===0)continue;
    const p=m.phases[i];
    for(const k of p.joints)active.set(k,{p,d});
    for(const k of m.keys.map(x=>x.frame).filter(f=>f>p.fromFrame&&f<p.toFrame)){
      const t=forward(k,p,d),nearest=Math.round(t);
      if(Math.abs(t-nearest)>epsilon)return {reason:'mapped-key-off-exact-frame',witness:{phase:p.id,sourceFrame:k,resultFrame:round(t)}};
      frames.add(nearest);
    }
    frames.add(p.fromFrame);frames.add(p.anchorFrame+d);frames.add(p.toFrame);
  }
  if(frames.size>12)return {reason:'authored-key-capacity',witness:{requiredKeys:frames.size,allowed:12}};
  const toTime=f=>m.sourceStart+(f-m.first)*m.den/m.num;
  const keys=[...frames].sort((a,b)=>a-b).map(f=>({frame:f,key:{atS:toTime(f),root:readRoot(m.keys,f),rotations:Object.fromEntries(m.joints.map(k=>{
    const a=active.get(k),q=a&&f>a.p.fromFrame&&f<a.p.toFrame?reversed(f,a.p,a.d):f;
    return [k,readLocal(m.keys,q,k)];
  }))}}));
  let frozenReads=0,maxFrozenPositionM=0,maxFrozenAngleDeg=0;
  for(let f=m.first;f<m.stop;f++){
    const drift=diff(readRoot(m.keys,f),readRoot(keys,f));maxFrozenPositionM=Math.max(drift,maxFrozenPositionM);
    if(drift>proofE)return {reason:'frozen-source-coordinate-drift',witness:{frame:f,rootDriftM:round(drift)}};
    for(const k of m.joints){
      const a=active.get(k);
      if(a&&f>a.p.fromFrame&&f<a.p.toFrame)continue;
      frozenReads++;
      const d=angle(readLocal(m.keys,f,k),readLocal(keys,f,k));maxFrozenAngleDeg=Math.max(maxFrozenAngleDeg,d);
      if(d>proofE)return {reason:'frozen-source-channel-drift',witness:{frame:f,joint:k,angleDeg:round(d)}};
    }
  }
  return {take:{rig:m.a.takes[m.take].rig,frames:keys.map(x=>x.key)},source:{frames:keys.map(x=>x.frame),
    frozenReads,frozenRootFrames:m.stop-m.first,maxFrozenPositionM:round(maxFrozenPositionM),maxFrozenAngleDeg:round(maxFrozenAngleDeg)}};
}
export function install({globals,s,GtaError}){
  const originals=new WeakMap();
  const fail=why=>{throw new GtaError('storyRehearsal: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:70000},d=0){
    need(--b.left>=0&&d<=17,'input too large');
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
  function fields(x,keys,label){need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function parse(raw){
    const q=clone(raw),a=q.audition;
    fields(q,['audition','take','phases','protect','minHeadroomFrames','maxHeadroomLossFrames','maxTrials'],'repair spec');
    need(obj(a)&&obj(a.clock)&&typeof a.clock.fps==='string'&&obj(a.takes)&&obj(a.venues)&&id(q.take)&&Object.hasOwn(a.takes,q.take),'supply original authored audition input and named take');
    const first=int(a.clock.firstFrame??0,0,100000,'first frame'),
      stop=first+int(a.clock.frames,3,64,'frame count'),sourceStart=num(a.clock.sourceStartS??0,0,118,'source first time');
    need(/^(24|25|30|50|60)\/1$|^(24000|30000|60000)\/1001$/.test(a.clock.fps),'choose an exact rational frame rate');
    const [numF,den]=a.clock.fps.split('/').map(Number),t=a.takes[q.take];
    need(obj(t)&&obj(t.rig)&&Array.isArray(t.frames)&&within(t.frames.length,2,12),'need complete take keys');
    const joints=Object.keys(t.rig).sort(),venues=Object.keys(a.venues).sort(),keys=t.frames.map(key=>{
      need(obj(key)&&within(key.atS,sourceStart-epsilon,120),'invalid authored key timestamp');
      const f=first+(key.atS-sourceStart)*numF/den,n=Math.round(f);
      need(Math.abs(f-n)<=2e-6&&n>=first&&n<stop,'author each source key on the exact audition clock');
      return {frame:n,key};
    });
    need(keys[0].frame===first&&keys.at(-1).frame===stop-1&&keys.every((x,i)=>i===0||x.frame>keys[i-1].frame),'source keys must cover the exact clock in order');
    need(Array.isArray(q.phases)&&within(q.phases.length,1,2),'supply one or two independently retimed channel groups');
    const released=new Set(),ids=[];
    const phases=q.phases.map(p=>{
      fields(p,['id','joints','fromFrame','anchorFrame','toFrame','shifts'],'retime phase');
      need(id(p.id)&&!ids.includes(p.id.toLowerCase()),'repeated or invalid phase name');
      ids.push(p.id.toLowerCase());
      need(Array.isArray(p.joints)&&within(p.joints.length,1,8)&&unique(p.joints).length===p.joints.length&&
        p.joints.every(j=>id(j)&&joints.includes(j)&&!released.has(j)),'release only known disjoint local joint channels');
      for(const j of p.joints)released.add(j);
      const from=int(p.fromFrame,first,stop-3,'phase start'),to=int(p.toFrame,from+2,stop-1,'phase held endpoint'),
        anchor=int(p.anchorFrame,from+1,to-1,'phase anchor');
      need(Array.isArray(p.shifts)&&within(p.shifts.length,1,5)&&unique(p.shifts).length===p.shifts.length&&
        p.shifts.every(d=>Number.isInteger(d)&&d!==0&&Math.abs(d)<=12&&anchor+d>from&&anchor+d<to),
      'choose at most five nonzero shifts keeping each anchor strictly within its fixed endpoints');
      return {id:p.id,joints:p.joints,fromFrame:from,toFrame:to,anchorFrame:anchor,shifts:[...p.shifts].sort((a,b)=>a-b)};
    });
    need(Array.isArray(q.protect)&&within(q.protect.length,1,8),'name 1–8 protected world-pose intervals');
    const names=[];
    const protect=q.protect.map(x=>{
      fields(x,['id','joint','fromFrame','endFrame','positionM','angleDeg'],'protected world-pose interval');
      need(id(x.id)&&!names.includes(x.id.toLowerCase())&&joints.includes(x.joint),'invalid protected identity');
      names.push(x.id.toLowerCase());
      const from=int(x.fromFrame??first,first,stop-1,'protected first frame'),
        end=int(x.endFrame??stop,from+1,stop,'protected exclusive end');
      return {id:x.id,joint:x.joint,from,end,positionM:num(x.positionM??.015,.0001,.15,'world position protection'),
        angleDeg:num(x.angleDeg??3,.01,25,'world angle protection')};
    });
    const maxTrials=int(q.maxTrials??4,1,6,'maximum trial count'),maxHeadroomLossFrames=int(q.maxHeadroomLossFrames??0,0,12,'maximum previous margin loss');
    need(maxTrials*venues.length*Object.keys(a.takes).length<=32,'repair trial by audition case work budget exceeded');
    return {a,first,stop,num:numF,den,sourceStart,keys,joints,venues,take:q.take,phases,protect,maxTrials,maxHeadroomLossFrames,
      minHeadroomFrames:int(q.minHeadroomFrames??0,0,24,'minimum final cue margin')};
  }
  function gather(m,p,C){
    return Object.fromEntries(m.venues.map(venue=>{
      const r=C.inspect(p,{take:m.take,venue}),samples=[];
      if(r.recheckFailureFrame!==null||r.decision.recheckSha256===null)return [venue,{r,samples,why:r.decision.reason??'missing-readback'}];
      for(let f=m.first;f<m.stop;f++){
        const joints=unique(m.protect.filter(w=>f>=w.from&&f<w.end).map(w=>w.joint)).sort();
        if(joints.length===0)continue;
        const x=C.motion(p,{take:m.take,venue,frame:f,joints});
        if(x.state!=='modeled')return [venue,{r,samples,why:x.reason,witnessFrame:f}];
        samples.push(x);
      }
      return [venue,{r,samples,why:null}];
    }));
  }
  function measure(m,orig,next){
    const map=new Map(next.samples.map(x=>[x.frame,x])),rows=[];
    for(const w of m.protect){
      let worst=null,severity=-1;
      for(const a of orig.samples)if(a.frame>=w.from&&a.frame<w.end){
        const b=map.get(a.frame),P=a.joints[w.joint],Q=b?.joints[w.joint];
        if(!Q)return {why:'protected-frame-not-observed',frame:a.frame,rows};
        const pos=diff(P.position,Q.position),deg=angle(P.quatXYZW,Q.quatXYZW),v=Math.max(pos/w.positionM,deg/w.angleDeg);
        if(v>severity){
          severity=v;worst={frame:a.frame,positionErrorM:round(pos),angleErrorDeg:round(deg),
            beforePoseSha256:a.poseSha256,afterPoseSha256:b.poseSha256};
        }
      }
      if(worst===null)return {why:'protected-interval-not-observed',rows};
      rows.push({guard:w.id,joint:w.joint,positionM:w.positionM,angleDeg:w.angleDeg,worst,checkedFrames:w.end-w.from,passed:severity<=1+epsilon});
    }
    return {why:rows.every(r=>r.passed)?null:'protected-world-pose-drift',rows};
  }
  function repair(raw){
    const C=globals.storyCasting;
    need(C?.audition&&C?.motion,'StoryCasting motion witness is required');
    const m=parse(raw),base=C.audition(m.a),plans=[],trials=[],queue=variants(m.phases);
    const pHash=performanceDigest({phases:m.phases,protect:m.protect,take:m.take,minHeadroomFrames:m.minHeadroomFrames,
      maxHeadroomLossFrames:m.maxHeadroomLossFrames,maxTrials:m.maxTrials});
    const hasCases=base.cases.filter(c=>c.take===m.take).length===m.venues.length;
    const original=hasCases?gather(m,base,C):null;
    const baseTake=m.a.takes[m.take],baseMargin=base.ranking.find(x=>x.take===m.take)?.minHeadroomFrames??null;
    const baselineReady=original&&m.venues.every(v=>!original[v].why);
    const overview=o=>o?m.venues.map(v=>({venue:v,state:o[v].r.state,why:o[v].why??o[v].r.decision.reason??null,
      cues:o[v].r.cues?Object.values(o[v].r.cues).map(x=>({id:x.id,passed:x.passed,headroomFrames:x.headroomFrames})):[]})):[];
    function finish(state,reason,selectedAttempt){
      const receipt={format:'auteur.story-rehearsal/1',state,reason,take:m.take,baselineSha256:base.sha256,
        baseline:overview(original),selectedAttempt,attempts:trials,limitsSha256:pHash,...scope(),
        search:{allowedCombinations:queue.length,attempted:trials.length,maxTrials:m.maxTrials,notTried:queue.length-trials.length}};
      receipt.sha256=performanceDigest(receipt);
      const p=structuredClone(receipt);originals.set(p,{m,base,original,receipt,plans,baseTake});return p;
    }
    if(!baselineReady)return finish('blocked',!hasCases?base.reason:'baseline-protected-motion-unavailable',null);
    if(base.selected===m.take&&baseMargin>=m.minHeadroomFrames)return finish('already-qualified',null,null);
    let selected=null;
    for(const delta of queue.slice(0,m.maxTrials)){
      const moves=m.phases.map((p,i)=>({phase:p.id,shiftFrames:delta.moves[i]})),attempt=trials.length;
      const w=warp(m,delta),q={attempt,moves,costFrames:delta.cost,state:'blocked',reason:w.reason??null,cueMarginFrames:null,
        sourceKeys:w.source??null,warpWitness:w.witness??null,scorecardSha256:null,venues:[],protectedSha256:null};
      if(!w.take){trials.push(q);plans.push(null);continue;}
      const next=C.audition({...m.a,takes:{...m.a.takes,[m.take]:w.take}}),rs=gather(m,next,C);
      q.scorecardSha256=next.sha256;
      const measurements={};
      const margin=next.ranking.find(x=>x.take===m.take)?.minHeadroomFrames??null;
      q.cueMarginFrames=margin;
      for(const row of overview(rs)){
        const v=row.venue,old=original[v].r.cues,now=rs[v].r.cues,regressed=[];
        for(const [k,x] of Object.entries(old??{}))if(x.passed&&(!now?.[k]?.passed||
          now[k].headroomFrames<x.headroomFrames-m.maxHeadroomLossFrames))regressed.push(k);
        const tested=rs[v].why?{why:rs[v].why,rows:[]}:measure(m,original[v],rs[v]);
        measurements[v]=tested;
        q.venues.push({venue:v,state:row.state,reason:row.why,failedCues:row.cues.filter(x=>!x.passed).map(x=>x.id),
          regressedCues:regressed,protection:tested.why});
      }
      q.protectedSha256=performanceDigest({baseline:base.sha256,candidate:next.sha256,measurements});
      q.reason=q.venues.some(v=>v.protection)?'world-protection-refused':
        q.venues.some(v=>v.regressedCues.length)?'previously-passing-story-cue-regressed':
        q.venues.some(v=>v.state!=='rechecked')?'not-all-venues-passed':
        margin<m.minHeadroomFrames?'cue-margin-not-met':
        next.selected!==m.take?'repaired-take-not-story-winner':null;
      if(!q.reason){q.state='qualified';selected=attempt;}
      plans.push({next,rs,measurements,take:w.take});trials.push(q);
      if(selected!==null)break; // cheapest admissible edit, no late hidden override
    }
    return finish(selected!==null?'repaired':'blocked',selected!==null?null:trials.length<queue.length?
      'repair-search-budget-exhausted':'no-authorized-retime-passed',selected);
  }
  function original(p){
    const z=originals.get(p);need(z,'use original story rehearsal in one invocation');return z;
  }
  function selected(z,raw){
    const k=raw??z.receipt.selectedAttempt??'baseline';
    if(k==='baseline')return {key:k,trial:null,recorded:z.base,protected:null};
    const i=int(k,0,z.receipt.attempts.length-1,'attempt index');
    return {key:i,trial:z.receipt.attempts[i],recorded:z.plans[i]?.next??null,protected:z.plans[i]?.measurements??null};
  }
  function inspect(p,raw){
    const z=original(p),o=clone(raw);fields(o,['attempt','venue','cue','fromFrame','limit'],'inspection options');
    const t=selected(z,o.attempt);
    need(z.m.venues.includes(o.venue),'choose a known venue');
    const params={venue:o.venue,take:z.m.take};
    for(const k of ['cue','fromFrame','limit'])if(o[k]!==undefined)params[k]=o[k];
    const comparison=t.recorded?.cases.some(x=>x.take===z.m.take&&x.venue===o.venue)?globals.storyCasting.inspect(t.recorded,params):null;
    return structuredClone({state:t.trial?.state??'baseline',attempt:t.key,trial:t.trial,
      comparison,protection:t.protected?.[o.venue]??null,retimeSha256:z.receipt.sha256,...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['attempt','venue','frames','reviewRefused'],'review options');
    need(o.reviewRefused===undefined||typeof o.reviewRefused==='boolean','reviewRefused must be boolean');
    const t=selected(z,o.attempt);
    need(t.recorded,'this attempt never generated modeled media');
    const refused=t.trial?t.trial.state!=='qualified':z.receipt.state!=='already-qualified';
    need(!refused||o.reviewRefused===true,'refused rehearsal needs explicit reviewRefused');
    const args={venue:o.venue,take:z.m.take,reviewRefused:refused};
    if(o.frames!==undefined)args.frames=o.frames;
    const x=globals.storyCasting.review(t.recorded,args);
    if(refused&&s?.images?.[x.image-1])s.images[x.image-1].note='REFUSED REHEARSAL ONLY. Supplied proxy, not game capture.';
    return {...x,state:refused?'refused-rehearsal-review':'qualified-rehearsal-review',attempt:t.key,
      storyMediaState:x.state,retimeSha256:z.receipt.sha256,protectedAuthority:false,...scope()};
  }
  function handoff(p,raw){
    const z=original(p),o=clone(raw);fields(o,['venue','fromIndex','limit','destinationFromIndex','destinationLimit'],'handoff options');
    need(['repaired','already-qualified'].includes(z.receipt.state),'no guarded rehearsal to hand off');
    const t=selected(z),src=t.trial?z.plans[t.key].take:z.baseTake;
    const from=int(o.fromIndex??0,0,src.frames.length-1,'first source key'),limit=int(o.limit??4,1,6,'source key page size'),
      frames=src.frames.slice(from,from+limit),next=from+frames.length;
    const opt={venue:o.venue};
    if(o.destinationFromIndex!==undefined)opt.fromIndex=o.destinationFromIndex;
    if(o.destinationLimit!==undefined)opt.limit=o.destinationLimit;
    const h=globals.storyCasting.handoff(t.recorded,opt);
    return structuredClone({state:'authored',take:z.m.take,retimeSha256:z.receipt.sha256,
      applied:t.trial?.moves??[],sourceKeys:{state:'authored',rig:src.rig,frames,totalFrames:src.frames.length,nextIndex:next<src.frames.length?next:null},
      selectedVenuePackage:h,...scope()});
  }
  return {globals:{storyRehearsal:{repair,inspect,review,handoff}}};
}
