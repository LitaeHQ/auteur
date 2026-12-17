// Pair two authored theatrical hand markers without changing the original actor rigs or timing.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';
import {axesFromRotation} from './spatial.mjs';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['duet choreography','paired greeting','rehearsed contact','two actor pose repair','offline staging'];
const ex='const p=duetContact.plan(stagedEnsemble,{guide:originalGuideAudition,guest:originalGuestAudition},authoredGreeting); ';
export const api=[
  {name:'duetContact.plan',tags,sig:'duetContact.plan(originalEnsemble,{actor:originalAudition,...},{range,editRange,hold,clear,actors,options,limits?})',
    required:['state','reason','executed'],returns:'{state,reason,chosen,clock,attempts,verification,sha256,executed:false}',
    summary:'Offline. Refit a greeting between two independently staged performers, using only explicitly released local controls and shared meeting markers; verify held, approach and release phases. See docs/duet-contact.md.',example:ex+'return p;'},
  {name:'duetContact.frame',tags,sig:'duetContact.frame(originalDuet,{frame,attempt?})',
    required:['state','executed'],returns:'{state,frame,clock,roles,gapM,oppositionErrorDeg,breaches,frameSha256,executed:false}',
    summary:'Offline. Inspect both original and revised world palm markers, unchanged body witnesses and exact failed or accepted pose hashes.',
    example:ex+'return duetContact.frame(p,{frame:p.clock.firstFrame,attempt:0});'},
  {name:'duetContact.review',tags,sig:'duetContact.review(originalDuet,{frames,attempt?,proxy,reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,tiles,duetSha256,executed:false}',
    summary:'Offline. Reuse fixed-view Playblast for an authored pair of proxy performers. Negative evidence always remains explicitly labeled.',
    example:ex+'if(p.state!=="rehearsed")return p; return duetContact.review(p,{frames:[p.clock.firstFrame],proxy:comparisonView});'},
  {name:'duetContact.handoff',tags,sig:'duetContact.handoff(originalDuet,{actor,fromIndex=0,limit=4})',
    required:['state','executed'],returns:'{state,actor,duetSha256,clock,take,meeting,verification,executed:false}',
    summary:'Offline. Return exact accepted replacement pose keys for one performer in the fully verified duet. No live actor/controller or actual touch claim.',
    example:ex+'if(p.state!=="rehearsed")return p; return duetContact.handoff(p,{actor:"guide"});'}
];
const R=Math.PI/180,E=1e-8,proofE=2e-6,I=[0,0,0,1];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h;
const ids=x=>Object.keys(x).sort(),uniq=x=>[...new Set(x)],round=x=>Math.round(x*1e8)/1e8||0,rv=x=>x.map(round);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const norm=x=>Math.hypot(...x),unit=x=>mul(x,1/norm(x)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scope=()=>({source:'supplied-offline-duet-contact',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,
  betweenFrames:null,inheritedStoryAuthority:false});
const conj=q=>[-q[0],-q[1],-q[2],q[3]],mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
const qDist=(a,b)=>Math.min(norm(sub(unit(a),unit(b))),norm(add(unit(a),unit(b))));
const qAngle=(a,b)=>4*Math.asin(Math.min(1,qDist(a,b)*.5))/R;
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
const angle=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/R;
function slerp(a,b,u){
  let x=unit(a),y=unit(b),d=dot(x,y);
  if(d<0){d=-d;y=mul(y,-1);}
  if(d>1-1e-9)return unit(mix(x,y,u));
  const w=Math.acos(Math.max(-1,Math.min(1,d))),s=Math.sin(w);
  return x.map((k,i)=>(k*Math.sin((1-u)*w)+y[i]*Math.sin(u*w))/s);
}
function byTime(keys,s){
  const n=keys.findIndex(x=>x.atS>=s-E);
  if(n<0)return [keys.at(-1),keys.at(-1),0];
  const a=keys[n];if(n===0||Math.abs(a.atS-s)<E)return [a,a,0];
  const b=keys[n-1];return [b,a,(s-b.atS)/(a.atS-b.atS)];
}
function keyAt(keys,s,names,exportS){
  const [a,b,u]=byTime(keys,s);
  return {atS:exportS,root:mix(a.root,b.root,u),rotations:Object.fromEntries(names.map(k=>
    [k,u===0?(a.rotations?.[k]??I):slerp(a.rotations?.[k]??I,b.rotations?.[k]??I,u)]))};
}
function euler(q,fail){
  const rr=turn(q,[1,0,0]),f=turn(q,[0,1,0]),u=turn(q,[0,0,1]);
  const pitch=Math.asin(Math.max(-1,Math.min(1,f[2]))),pole=Math.hypot(f[0],f[1])<1e-8;
  const a=[pitch/R,pole?0:Math.atan2(-rr[2],u[2])/R,(pole?Math.atan2(rr[1],rr[0]):Math.atan2(-f[0],f[1]))/R];
  const b=axesFromRotation(a);
  if(norm(sub(b.right,rr))>proofE||norm(sub(b.forward,f))>proofE||norm(sub(b.up,u))>proofE)fail('proxy orientation cannot reconstruct recorded pose');
  return a;
}
function point(j,o){return {position:add(j.position,turn(j.quatXYZW,o.offset)),normal:unit(turn(j.quatXYZW,o.normal))};}
function center(o,f){
  const i=o.center.findIndex(x=>x[0]>=f);if(o.center[i][0]===f)return o.center[i][1];
  const [b,B]=o.center[i],[a,A]=o.center[i-1];return mix(A,B,(f-a)/(b-a));
}
export function install({globals,s,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('duetContact: '+why);};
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
  function fields(x,keys,label){need(obj(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function tpl(v,N,lo,hi,label){need(Array.isArray(v)&&v.length===N&&v.every(q=>within(q,lo,hi)),'invalid '+label);return v;}
  function dir(v,label){
    const c=tpl(v,3,-2,2,label);need(norm(c)>.01,'nonzero '+label);return unit(c);
  }
  function bounds(v,lo,hi,label){
    need(Array.isArray(v)&&v.length===2,'exact frame pair needed for '+label);
    const from=int(v[0],lo,hi-1,label+' start'),to=int(v[1],from+1,hi,label+' end');return [from,to];
  }
  function parse(raw,H){
    const q=clone(raw),c=H.clock,available=H.clipMap.map(x=>x.id);
    fields(q,['range','editRange','hold','clear','actors','options','limits'],'duet brief');
    const range=bounds(q.range??[c.firstFrame,c.endFrame],c.firstFrame,c.endFrame,'range'),[first,end]=range;
    need(within(end-first,6,24),'choose 6–24 exact shared frames');
    const [ef,et]=bounds(q.editRange,first+1,end-1,'edit window');
    const [hf,ht]=bounds(q.hold,ef,et,'held brace');
    need(ht-hf>=2,'duet hold needs at least two sampled exact frames');
    need(obj(q.actors)&&ids(q.actors).length===2&&ids(q.actors).every(k=>available.includes(k)),'choose two staged roles');
    const names=ids(q.actors),actors={};
    for(const a of names){
      const o=q.actors[a];fields(o,['root','hand','offset','normal','sign','controls','protect','previewJoints'],'actor');
      need(id(o.root)&&id(o.hand)&&o.root!==o.hand&&[-1,1].includes(o.sign),'actor needs known root, hand and opposite signed normal');
      const c0=H.clipMap.find(x=>x.id===a);
      need(first>=c0.sharedSpan[0]&&end<=c0.sharedSpan[1],'duet range must fit co-presence for both body clips');
      const ctr=o.controls;need(obj(ctr)&&within(ids(ctr).length,1,8)&&!Object.hasOwn(ctr,o.root),'explicit non-root released controls required');
      const controls=Object.fromEntries(ids(ctr).map(k=>{
        need(Array.isArray(ctr[k])&&within(ctr[k].length,1,3),'each released joint needs one to three axes');
        return [k,ctr[k].map(x=>{
          fields(x,['axis','minDeg','maxDeg','preferDeg'],'released axis');
          const minDeg=num(x.minDeg,-100,100,'released lower bound'),maxDeg=num(x.maxDeg,minDeg,100,'released upper bound');
          return {axis:dir(x.axis,'released axis'),minDeg,maxDeg,...(x.preferDeg===undefined?{}:{preferDeg:num(x.preferDeg,minDeg,maxDeg,'released preference')})};
        })];
      }));
      need(Object.values(controls).reduce((n,x)=>n+x.length,0)<=16,'released angular control budget exceeded');
      const gp=o.protect;
      need(Array.isArray(gp)&&within(gp.length,1,8),'name 1–8 body protection witnesses besides the locked root');
      const protect=gp.map(x=>{
        fields(x,['joint','positionM','angleDeg'],'body protection');
        need(id(x.joint)&&x.joint!==o.root,'known distinct body protection joint needed');
        return {joint:x.joint,positionM:num(x.positionM??.005,.0001,.1,'body guard position'),angleDeg:num(x.angleDeg??.5,.01,20,'body guard angle')};
      });
      need(uniq(protect.map(x=>x.joint)).length===protect.length,'repeat body protection joint');
      const preview=o.previewJoints??[];
      need(Array.isArray(preview)&&preview.length<=6&&preview.every(id),'choose up to six extra witnessed preview joints');
      actors[a]={root:o.root,hand:o.hand,offset:tpl(o.offset??[0,0,0],3,-2,2,'hand marker local offset'),
        normal:dir(o.normal??[1,0,0],'hand local normal'),sign:o.sign,controls,protect,preview,c0};
    }
    need(actors[names[0]].sign!==actors[names[1]].sign,'the two palms need opposite normal signs');
    need(Array.isArray(q.clear)&&within(q.clear.length,2,6),'supply clear approach and post-release windows');
    const clear=q.clear.map(x=>{
      fields(x,['fromFrame','endFrame','minGapM'],'separation window');
      const [from,to]=bounds([x.fromFrame,x.endFrame],first,end,'clear window');
      need(to<=ef||from>=et,'clear window must be outside the released edit window');
      return {from,to,min:num(x.minGapM??.12,.025,1.5,'specified hand withdrawal gap')};
    });
    need(clear.some(g=>g.to<=ef)&&clear.some(g=>g.from>=et),'declare at least one preceding and one following clear window');
    need(Array.isArray(q.options)&&within(q.options.length,1,3),'supply one to three authorized shared meeting tracks');
    const seen=[];
    const options=q.options.map(v=>{
      fields(v,['id','center','normal'],'meeting track');
      need(id(v.id)&&!seen.includes(v.id.toLowerCase()),'invalid or repeated meeting name');seen.push(v.id.toLowerCase());
      need(Array.isArray(v.center)&&within(v.center.length,2,16),'choose 2–16 meeting keys');
      const keys=v.center.map((x,i)=>{
        need(Array.isArray(x)&&x.length===2,'invalid meeting key');const f=int(x[0],hf,ht-1,'meeting key frame');
        need(!i||f>v.center[i-1][0],'meeting keys must increase');return [f,tpl(x[1],3,-250,250,'meeting point')];
      });
      need(keys[0][0]===hf&&keys.at(-1)[0]===ht-1,'meeting track must span the full authored hold');
      return {id:v.id,center:keys,normal:dir(v.normal,'authored meeting normal')};
    });
    const l=q.limits??{};fields(l,['fitPositionM','fitAngleDeg','gapM','maxPalmMoveM','maxPalmSpeedMps','repairKeys'],'duet limits');
    const limits={fitPositionM:num(l.fitPositionM??.012,.001,.1,'meeting tolerance'),fitAngleDeg:num(l.fitAngleDeg??4,.1,18,'palm orientation tolerance'),
      gapM:num(l.gapM??.018,.001,.12,'two-palm gap'),maxPalmMoveM:num(l.maxPalmMoveM??.32,.01,.6,'palm edit displacement'),
      maxPalmSpeedMps:num(l.maxPalmSpeedMps??4.5,.1,8,'sampled palm movement rate'),
      repairKeys:int(l.repairKeys??2,0,3,'additional corrective frames')};
    const [numF,den]=c.fps.split('/').map(Number);
    return {q,clock:{fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:0},first,end,ef,et,hf,ht,clear,actors,names,options,limits,numF,den};
  }
  const time=(m,n)=>(n-m.first)*m.den/m.numF;
  function bind(m,E,C,H,handles,ensemble){
    need(obj(handles)&&!isProxy(handles)&&!Object.getOwnPropertySymbols(handles).length,'use the original two StoryCasting handles');
    const d=Object.getOwnPropertyDescriptors(handles);need(ids(d).join(' ')===m.names.join(' '),'audition handles must match the duet roles');
    const A={};
    for(const k of m.names){
      const a=m.actors[k];need('value' in d[k],'audition handle cannot be an accessor');
      const p=d[k].value,proof=a.c0,h=C.handoff(p,{venue:proof.venue,limit:6});
      need(h.take===proof.take&&h.performance.sha256===proof.packageSha256&&h.recheckSha256===proof.recheckSha256,
        'audition package detached from the selected ensemble role: '+k);
      const keys=[...h.retargetedKeys.frames];let next=h.retargetedKeys.nextIndex;
      while(next!==null){const x=C.handoff(p,{venue:proof.venue,fromIndex:next,limit:6});keys.push(...x.retargetedKeys.frames);next=x.retargetedKeys.nextIndex;}
      need(keys.length===h.retargetedKeys.totalFrames,'incomplete exported source keys');
      const rig=h.retargetedKeys.rig,joints=uniq([a.root,a.hand,...a.protect.map(x=>x.joint),...a.preview]),names=ids(rig);
      need(uniq([...joints,...ids(a.controls)]).every(x=>Object.hasOwn(rig,x))&&rig[a.root].parent===null,'unknown recovered actor joint or root');
      const c=h.performance.clock,r0=proof.sourceSpan[0]-proof.sharedSpan[0],frames=[],originalKeyFrames=[];
      for(const src of keys){
        const f=c.firstFrame+Math.round((src.atS-c.sourceStartS)*c.num/c.den)-r0;
        if(f>=m.first&&f<m.end)originalKeyFrames.push(f);
      }
      for(let f=m.first;f<m.end;f++){
        const w=E.frame(ensemble,{frame:f}),u=w.actors[k],n=f+r0;
        need(u.phase==='active'&&n===u.sourceFrame&&u.packageSha256===proof.packageSha256,'original body clip phase disagreement');
        const src=C.motion(p,{take:proof.take,venue:proof.venue,frame:n,joints});
        need(src.state==='modeled'&&src.poseSha256===u.poseSha256&&src.replayPoseSha256===u.replayPoseSha256,
          'original body independently reconstructed pose disagreement');
        const t=c.sourceStartS+(n-c.firstFrame)*m.den/m.numF;
        frames.push({frame:f,poseSha256:src.poseSha256,ensembleFrameSha256:w.frameSha256,joints:src.joints,
          palm:point(src.joints[a.hand],a),key:keyAt(keys,t,names,time(m,f))});
      }
      A[k]={rig,joints,names,frames,originalKeyFrames,packageSha256:proof.packageSha256};
    }
    return A;
  }
  function previewSpec(m,k,A){
    // Needed only to use the established portable pose decoder. The
    // comparison is rendered jointly, using its own expressly authored proxy.
    return {roles:{body:{joint:m.actors[k].root,min:[-.08,-.06,-.09],max:[.08,.06,.09]}},
      view:{pos:[1,-3,2],target:[0,0,1],fov:48}};
  }
  function rebuild(m,A,K){
    const P=globals.performanceBridge,Z={};
    for(const k of m.names){
      const frames=K[k],p=P.plan({name:'Duet '+k,take:{rig:A[k].rig,frames},clock:m.clock,resample:'linear-slerp',guards:[],proxy:previewSpec(m,k,A)});
      need(p.state==='planned','cannot reconstruct an exact portable duet source key track');
      Z[k]={p,frames,read:Array.from({length:m.end-m.first},(_,i)=>P.frame(p,m.first+i,{joints:A[k].joints}))};
    }
    return Z;
  }
  function halfTurn(A,K){
    return Object.entries(K).some(([actor,frames])=>frames.some((x,i)=>i>0&&A[actor].names.some(k=>
      Math.abs(dot(unit(frames[i-1].rotations[k]??I),unit(x.rotations[k]??I)))<1e-9)));
  }
  function preflight(m,A,option){
    for(let f=m.hf;f<m.ht;f++)for(const k of m.names){
      const e=norm(sub(A[k].frames[f-m.first].palm.position,center(option,f)));
      if(e>m.limits.maxPalmMoveM+E)return {actor:k,frame:f,plannedDisplacementM:round(e),allowed:m.limits.maxPalmMoveM};
    }
    return null;
  }
  function solve(m,A,keys,option){
    const P=globals.posePins,X={};
    for(const k of m.names){
      const a=m.actors[k],g=A[k],rig=Object.fromEntries(g.names.map(x=>[x,{...g.rig[x],...(a.controls[x]?{axes:a.controls[x]}:{})}]));
      const f=keys[k].filter(x=>x>=m.hf&&x<m.ht),p=P.rehearse({rig,frames:f.map(n=>{
        const src=g.frames[n-m.first];
        return {...src.key,pins:[{id:'palm_center',joint:a.hand,offset:a.offset,position:center(option,n),
          localDirection:a.normal,toward:mul(option.normal,a.sign),positionM:m.limits.fitPositionM*.75,angleDeg:m.limits.fitAngleDeg*.75}]};
      }),iterations:62,starts:4,budget:1900});
      if(p.state!=='planned')return {why:'paired-kinematic-solve-refused',diagnostics:{actor:k,frames:p.frames.filter(x=>x.state!=='planned').slice(0,3),search:p.search}};
      let i=0,frames=[];
      do{const t=P.keys(p,{fromIndex:i,limit:5});frames.push(...t.frames);i=t.nextIndex;}while(i!==null);
      need(frames.length===f.length,'incomplete fitted key pages');
      const by=Object.fromEntries(f.map((n,i)=>[n,frames[i]]));
      X[k]=keys[k].map(n=>by[n]??g.frames[n-m.first].key);
    }
    return {keys:X};
  }
  function checks(m,A,Z,option){
    const all=[],failed=[],previousPalms={};
    let holdReads=0,clearReads=0,protectedReads=0;
    for(let f=m.first;f<m.end;f++){
      const index=f-m.first,R0={},breaches=[],holding=f>=m.hf&&f<m.ht,C=m.clear.filter(x=>f>=x.from&&f<x.to),
        location=holding?center(option,f):null,outside=f<m.ef||f>=m.et;
      for(const k of m.names){
        const a=m.actors[k],base=A[k].frames[index],v=Z[k].read[index],palm=point(v.joints[a.hand],a);
        const displacement=norm(sub(palm.position,base.palm.position)),
          speed=previousPalms[k]?norm(sub(previousPalms[k],palm.position))*m.numF/m.den:null,
          targetError=holding?norm(sub(palm.position,location)):null,headingError=holding?angle(palm.normal,mul(option.normal,a.sign)):null;
        previousPalms[k]=palm.position;
        const protect=[{joint:a.root,positionM:proofE,angleDeg:.002},...a.protect];
        for(const x of protect){
          protectedReads++;
          const x0=base.joints[x.joint],y=v.joints[x.joint],pos=norm(sub(x0.position,y.position)),ang=qAngle(x0.quatXYZW,y.quatXYZW);
          if(pos>x.positionM+E||ang>x.angleDeg+E)breaches.push({code:'protected-body-motion',actor:k,joint:x.joint,positionM:round(pos),angleDeg:round(ang),ratio:1e10});
        }
        const now=keyAt(Z[k].frames,time(m,f),A[k].names,time(m,f));
        for(const j of A[k].names)if(outside||!Object.hasOwn(a.controls,j)){
          const d=qDist(now.rotations[j],base.key.rotations[j]);
          if(d>proofE)breaches.push({code:'local-control-outside-release',actor:k,joint:j,ratio:1e10});
        }
        if(displacement>m.limits.maxPalmMoveM+E)breaches.push({code:'palm-move-exceeds-budget',actor:k,errorM:round(displacement),ratio:1e10});
        if(speed!==null&&f>=m.ef&&f<=m.et&&speed>m.limits.maxPalmSpeedMps+E)
          breaches.push({code:'palm-movement-rate-exceeds-budget',actor:k,speedMps:round(speed),limitMps:m.limits.maxPalmSpeedMps,ratio:1e10});
        if(holding){
          const ratio=Math.max(targetError/m.limits.fitPositionM,headingError/m.limits.fitAngleDeg);
          if(ratio>1+E)breaches.push({code:'palm-misses-shared-target',actor:k,positionM:round(targetError),angleDeg:round(headingError),ratio});
        }
        R0[k]={sourcePoseSha256:base.poseSha256,revisedPoseSha256:v.poseSha256,sourcePalm:rv(base.palm.position),palm:rv(palm.position),
          normal:rv(palm.normal),displacementM:round(displacement),speedMps:speed===null?null:round(speed),targetErrorM:targetError===null?null:round(targetError),
          normalErrorDeg:headingError===null?null:round(headingError),joints:v.joints};
      }
      const [a,b]=m.names.map(k=>R0[k]),gap=norm(sub(a.palm,b.palm)),opposition=angle(a.normal,mul(b.normal,-1));
      if(holding){
        holdReads++;
        if(gap>m.limits.gapM+E||opposition>2*m.limits.fitAngleDeg+E)
          breaches.push({code:'palms-not-paired',gapM:round(gap),oppositionErrorDeg:round(opposition),
            ratio:Math.max(gap/m.limits.gapM,opposition/(2*m.limits.fitAngleDeg))});
      }
      for(const c of C){
        clearReads++;
        if(gap<c.min-E)breaches.push({code:'approach-or-release-too-close',gapM:round(gap),requiredM:c.min,ratio:1e10});
      }
      const r={frame:f,clock:Z[m.names[0]].read[index].clock,roles:R0,gapM:round(gap),oppositionErrorDeg:round(opposition),
        held:holding,meeting:location,breaches:breaches.map(x=>({...x,ratio:round(x.ratio)}))};
      r.frameSha256=performanceDigest(r);all.push(r);
      for(const breach of breaches)failed.push({frame:f,...breach});
    }
    failed.sort((a,b)=>b.ratio-a.ratio||a.frame-b.frame);
    return {all,failed,verification:{exactFrames:all.length,holdReads,clearReads,protectedReads},
      proof:performanceDigest({frames:all.map(f=>f.frameSha256),packages:m.names.map(k=>Z[k].p.package.sha256)})};
  }
  function plan(ensemble,handles,raw){
    const E0=globals.ensembleCue,C=globals.storyCasting;
    need(E0?.handoff&&E0?.frame&&C?.handoff&&C?.motion&&globals.posePins?.rehearse&&globals.performanceBridge?.plan,'accepted ensemble, source auditions, PosePins and PerformanceBridge required');
    const H=E0.handoff(ensemble),m=parse(raw,H),A=bind(m,E0,C,H,handles,ensemble),attempts=[],records=[];
    let chosen=null;
    const base=Object.fromEntries(m.names.map(k=>[k,uniq([m.first,m.end-1,...A[k].originalKeyFrames]).sort((a,b)=>a-b)]));
    const baseline=Object.fromEntries(m.names.map(k=>[k,base[k].map(f=>A[k].frames[f-m.first].key)]));
    need(!halfTurn(A,baseline),'recovered body needs an explicit authored key splitting an ambiguous half-turn');
    const B=rebuild(m,A,baseline);
    // Verify that decoding portable local rotations gives the originally
    // accepted stage-world pose before trusting any editable channel.
    for(const k of m.names)for(const [i,w] of B[k].read.entries())for(const j of A[k].joints){
      const a=A[k].frames[i].joints[j],b=w.joints[j];
      need(norm(sub(a.position,b.position))<=proofE&&qDist(a.quatXYZW,b.quatXYZW)<=proofE,
        'restored original pose differs from accepted staged body');
    }
    function addAttempt(kind,o,r=null,Z=null,diagnostics=null,K=null){
      const q={index:attempts.length,kind,option:o.id,state:r&&r.failed.length===0?'rehearsed':'blocked',
        diagnostics,keys:K,proofSha256:r?.proof??null,failedReads:r?.failed.length??null,
        worst:r?.failed.slice(0,4).map(x=>({...x,ratio:round(x.ratio)}))??[]};
      attempts.push(q);records.push(Z?{r,Z,o}:null);return q;
    }
    for(const o of m.options){
      const b=checks(m,A,B,o),unfitted=addAttempt('original-staged-cast',o,b,B,null,base);
      if(unfitted.state==='rehearsed'){chosen=unfitted.index;break;}
      const outside=preflight(m,A,o);
      if(outside){addAttempt('meeting-not-authorized',o,null,null,{reason:'outside-local-edit-budget',...outside});continue;}
      const K=Object.fromEntries(m.names.map(k=>[k,uniq([...base[k],m.ef-1,m.et,m.hf,m.ht-1]).sort((a,b)=>a-b)]));
      for(let i=0;i<=m.limits.repairKeys;i++){
        if(m.names.some(k=>K[k].length>12)){addAttempt('key-budget',o,null,null,{reason:'more-than-twelve-actor-pose-keys'},K);break;}
        const solution=solve(m,A,K,o);
        if(!solution.keys){addAttempt('pair-refit-refused',o,null,null,solution.diagnostics,K);break;}
        if(halfTurn(A,solution.keys)){addAttempt('pair-refit-refused',o,null,null,{reason:'substitute-half-turn-needs-explicit-key'},K);break;}
        const Z=rebuild(m,A,solution.keys),r=checks(m,A,Z,o),
          x=addAttempt(i?'corrective-pair-key':'initial-pair-refit',o,r,Z,null,structuredClone(K));
        if(x.state==='rehearsed'){chosen=x.index;break;}
        if(i===m.limits.repairKeys||r.failed.some(x=>x.ratio>=1e10))break;
        const w=r.failed.find(x=>x.frame>=m.hf&&x.frame<m.ht&&m.names.some(k=>!K[k].includes(x.frame)));
        if(!w)break;
        for(const k of m.names)K[k]=uniq([...K[k],w.frame]).sort((a,b)=>a-b);
      }
      if(chosen!==null)break;
    }
    const record=chosen===null?null:records[chosen],receipt={format:'auteur.duet-contact/1',state:record?'rehearsed':'blocked',
      reason:record?null:'no-authorized-gesture-passed',ensembleSha256:H.ensembleSha256,clock:m.clock,chosen,attempts,
      verification:record?.r.verification??null,authoredSha256:performanceDigest(m.q),evidenceSha256:record?.r.proof??null,...scope()};
    receipt.sha256=performanceDigest(receipt);
    const p=structuredClone(receipt);plans.set(p,{m,A,receipt,records,record});return p;
  }
  function original(p){
    const z=plans.get(p);need(z,'use original duet in one invocation');return z;
  }
  function select(z,i){
    const n=int(i??z.receipt.chosen??0,0,z.records.length-1,'attempt index'),x=z.records[n];
    need(x,'attempt has no portable pose record');return {x,n};
  }
  function frame(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frame','attempt'],'world frame options');
    const {x,n}=select(z,o.attempt),f=int(o.frame,z.m.first,z.m.end-1,'frame'),r=x.r.all[f-z.m.first];
    return structuredClone({state:r.breaches.length?'blocked':'modeled',attempt:n,duetSha256:z.receipt.sha256,...r,...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','attempt','proxy','reviewFailed'],'review');
    const {x,n}=select(z,o.attempt),bad=x.r.failed.length>0;
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed flag must be boolean');
    need(!bad||o.reviewFailed===true,'failed gesture requires explicit reviewFailed approval');
    need(Array.isArray(o.frames)&&within(o.frames.length,1,6)&&o.frames.every((f,i)=>Number.isInteger(f)&&f>=z.m.first&&f<z.m.end&&(!i||f>o.frames[i-1])),
      'choose ordered distinct exact shared frames');
    fields(o.proxy,['view','roles','width','height','background'],'frozen proxy');
    const P=o.proxy;
    need(obj(P.roles)&&within(ids(P.roles).length,1,12),'choose 1–12 preview roles');
    const boxes={};
    for(const k of ids(P.roles)){
      const r=P.roles[k];fields(r,['actor','joint','min','max','colour'],'proxy box');
      need(z.m.names.includes(r.actor)&&z.A[r.actor].joints.includes(r.joint),'preview needs a witnessed actor joint');
      boxes[k]={pos:[0,0,0],min:r.min,max:r.max,...(r.colour===undefined?{}:{colour:r.colour})};
    }
    const rows=o.frames.map(f=>x.r.all[f-z.m.first]),frames=rows.map(f=>({atS:time(z.m,f.frame),poses:Object.fromEntries(ids(P.roles).map(k=>{
      const r=P.roles[k],q=f.roles[r.actor].joints[r.joint];return [k,{pos:q.position,rotDeg:euler(q.quatXYZW,fail)}];
    }))}));
    need(globals.playblast?.sheet&&Array.isArray(s?.images),'Playblast proxy renderer required');
    const r=globals.playblast.sheet({boxes,frames,view:P.view,width:P.width??192,height:P.height??108,background:P.background??'#202940'}),
      pic=s.images[r.image-1];
    need(pic?.via==='supplied-proxy','did not attach a scoped gesture preview');
    if(bad)pic.note='FAILED DUET ONLY. Supplied proxy, not game capture.';
    return {state:bad?'failed-duet-review':'rehearsed-duet-review',image:r.image,sheetSha256:createHash('sha256').update(Buffer.from(pic.data,'base64')).digest('hex'),
      duetSha256:z.receipt.sha256,attempt:n,tiles:rows.map((v,i)=>({frame:v.frame,frameSha256:v.frameSha256,xy:r.frames[i].tile})),...scope()};
  }
  function handoff(p,raw){
    const z=original(p),o=clone(raw);fields(o,['actor','fromIndex','limit'],'handoff options');
    need(z.record,'verify the whole paired gesture before handoff');
    const actor=o.actor;need(z.m.names.includes(actor),'choose a rehearsed actor');
    const x=z.record.Z[actor],start=int(o.fromIndex??0,0,x.frames.length-1,'first actor key'),
      count=int(o.limit??4,1,6,'actor key page'),frames=x.frames.slice(start,start+count);
    const r={format:'auteur.duet-contact-handoff/1',state:'authored',actor,duetSha256:z.receipt.sha256,ensembleSha256:z.receipt.ensembleSha256,
      clock:z.receipt.clock,meeting:z.record.o.id,verification:z.receipt.verification,performance:x.p.package,
      curveSha256:performanceDigest(x.frames),take:{state:'authored',rig:z.A[actor].rig,frames,totalFrames:x.frames.length,
        nextIndex:start+frames.length<x.frames.length?start+frames.length:null},...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{duetContact:{plan,frame,review,handoff}}};
}
