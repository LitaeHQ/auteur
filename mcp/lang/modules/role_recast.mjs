// Semantic actor recasting across rigs, by portable accepted world poses, not bone identity.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['recast','substitute actor','pose retarget','different skeleton','persistent holds','offline rehearsal'];
const example='const p=roleRecast.plan(acceptedStoryAudition,{venue:"hall",rig:substituteRig,preview:substituteProxy,root:{sourceJoint:"hips",targetJoint:"base"},maps:[{id:"planted_sole",source:{joint:"heel"},target:{joint:"left_sole"},positionM:.013},{id:"hand_contact",source:{joint:"wrist",forward:[1,0,0]},target:{joint:"grip",forward:[0,1,0]},positionM:.015,angleDeg:4}],seed:{rotations:substituteStartRotations},repairKeys:2}); ';
export const api=[
  {name:'roleRecast.plan',tags,sig:'roleRecast.plan(originalStoryCastingAudition,{venue,rig,preview,root,maps,range?,seed?,repairKeys=2})',
    required:['state','reason','executed'],returns:'{state,reason,sourceTake,attempts,insertedKeys,destinationPackage,sha256,executed:false}',
    summary:'Offline. Recast an accepted authored actor performance onto a differently named and articulated rig, solving mapped poses and independently checking every exact output frame. See docs/role-recast.md.',example:example+'return p;'},
  {name:'roleRecast.frame',tags,sig:'roleRecast.frame(originalRecast,{frame,attempt?})',
    required:['state','executed'],returns:'{state,frame,clock,sourcePoseSha256,destinationPoseSha256,maps,root,executed:false}',
    summary:'Offline. Audit original semantic landmark versus reconstructed substitute point and heading. May inspect a failed attempt and its exact original frame.',example:example+'return roleRecast.frame(p,{frame:p.clock.firstFrame});'},
  {name:'roleRecast.review',tags,sig:'roleRecast.review(originalRecast,{frames,attempt?,side="target",reviewFailed=false})',
    required:['state','executed'],returns:'{state,image,sheetSha256,packageSha256,recastSha256,tiles,executed:false}',
    summary:'Offline. Reuse scoped proxy Playblast to show the original actor or target attempt; failed recasts remain explicitly negative even when the renderer itself succeeded.',example:example+'return roleRecast.review(p,{frames:[p.clock.firstFrame],side:"target",reviewFailed:p.state!=="recast"});'},
  {name:'roleRecast.handoff',tags,sig:'roleRecast.handoff(originalRecast,{fromIndex=0,limit=4})',
    required:['state','executed'],returns:'{state,recastSha256,sourceTake,performance,substituteKeys,evidenceSha256,executed:false}',
    summary:'Offline. Handoff the approved substitute topology, paged local rotation keys and verified exact frame package. No runtime skeleton binding or visual approval.',example:example+'if(p.state!=="recast")return p; return roleRecast.handoff(p,{limit:4});'}
];
const R=Math.PI/180,E=1e-8,proofE=2e-6,I=[0,0,0,1];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(a,l,h)=>Number.isFinite(a)&&a>=l&&a<=h,uniq=x=>[...new Set(x)],ids=x=>Object.keys(x).sort();
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,n)=>a.map(v=>v*n);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0),norm=x=>Math.hypot(...x);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=x=>mul(x,1/norm(x));
const conj=q=>[-q[0],-q[1],-q[2],q[3]],round=x=>Math.round(x*1e8)/1e8||0;
const ang=(a,b)=>Math.atan2(norm(cross(a,b)),dot(a,b))/R;
const qAng=(a,b)=>4*Math.asin(Math.min(1,Math.min(norm(sub(unit(a),unit(b))),norm(add(unit(a),unit(b))))*.5))/R;
const scope=()=>({source:'supplied-offline-role-recast',executed:false,visualConfirmed:null,runtimeContact:null,runtimeBinding:null,liveEvidence:null,betweenFrames:null});
function qm(a,b) {
  const x=a.slice(0,3),y=b.slice(0,3),w=a[3],v=b[3],c=cross(x,y);
  return [...c.map((d,i)=>d+y[i]*w+x[i]*v),w*v-dot(x,y)];
}
const turn=(q,v)=>qm(qm(unit(q),[...v,0]),conj(unit(q))).slice(0,3);
function form(x,p){
  return {position:add(x.position,turn(x.quatXYZW,p.offset)),toward:p.forward?unit(turn(x.quatXYZW,p.forward)):null};
}
function sampleTime(m,f){return m.clock.sourceStartS+(f-m.first)*m.den/m.num;}
function targetKeys(P,p){
  const frames=[];
  let next=0,total=null;
  do{
    const x=P.keys(p,{fromIndex:next,limit:5});
    total=x.totalFrames;frames.push(...x.frames);next=x.nextIndex;
  }while(next!==null);
  return total===frames.length?frames:null;
}
export function install({globals,s,GtaError}){
  const plans=new WeakMap();
  const fail=why=>{throw new GtaError('roleRecast: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:30000},d=0){
    need(--b.left>=0&&d<=14,'input too large');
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
  function q4(q,label){
    const x=tpl(q,4,-1.01,1.01,label);need(Math.abs(norm(x)-1)<.014,'unit quaternion required: '+label);return unit(x);
  }
  function dir(q,label){
    const x=tpl(q,3,-2,2,label);need(norm(x)>.01,'nonzero '+label);return unit(x);
  }
  function parse(q,h){
    const c=h.performance.clock;
    const range=q.range??[c.firstFrame,c.endFrame];
    need(Array.isArray(range)&&range.length===2,'range must be an exact half-open frame pair');
    const first=int(range[0],c.firstFrame,c.endFrame-2,'range start'),end=int(range[1],first+2,Math.min(c.endFrame,first+40),'range end');
    const clock={fps:c.fps,frames:end-first,firstFrame:first,sourceStartS:c.sourceStartS+(first-c.firstFrame)*c.den/c.num};
    const root=q.root;fields(root,['sourceJoint','targetJoint','adapterQuat','maxPositionM','maxOrientationDeg'],'root adapter');
    need(obj(q.rig)&&within(ids(q.rig).length,2,18)&&uniq(ids(q.rig).map(k=>k.toLowerCase())).length===ids(q.rig).length,
      'choose two to eighteen named substitute joints');
    const cleanRig={},controls={};let totalAxes=0;
    for(const k of ids(q.rig)){
      const j=q.rig[k];fields(j,['parent','offset','restQuat','axes'],'substitute joint');
      need(j.parent===null||id(j.parent)&&Object.hasOwn(q.rig,j.parent),'invalid substitute parent at '+k);
      need(j.parent===null||j.offset!==undefined,'substitute child requires a bind offset');
      const offset=tpl(j.offset??[0,0,0],3,-4,4,'bind offset'),restQuat=q4(j.restQuat??I,'bind rotation');
      if(j.axes!==undefined)need(Array.isArray(j.axes)&&j.axes.length<=3,'invalid substitute control axes');
      cleanRig[k]={parent:j.parent,offset,restQuat};
      const axes=j.axes?.map(x=>{
        fields(x,['axis','minDeg','maxDeg','preferDeg'],'substitute control');
        const minDeg=num(x.minDeg,-179,179,'control lower bound'),maxDeg=num(x.maxDeg,minDeg,179,'control upper bound');
        return {axis:dir(x.axis,'control axis'),minDeg,maxDeg,...(x.preferDeg===undefined?{}:{preferDeg:num(x.preferDeg,minDeg,maxDeg,'preferred control')})};
      });
      totalAxes+=axes?.length??0;
      controls[k]=axes===undefined?cleanRig[k]:{...cleanRig[k],axes};
    }
    need(totalAxes<=24,'substitute rig exceeds the control degree budget');
    const roots=ids(cleanRig).filter(k=>cleanRig[k].parent===null);
    need(roots.length===1&&roots[0]===root.targetJoint&&(controls[root.targetJoint].axes??[]).length===0,
      'targetJoint must name the one substitute root, without freely rotating solve axes');
    for(const j of ids(cleanRig)){
      const visited=new Set();let k=j;
      while(k!==null){need(!visited.has(k),'cyclic substitute rig');visited.add(k);k=cleanRig[k].parent;}
    }
    need(id(root.sourceJoint),'source root anchor joint required');
    const rootSpec={sourceJoint:root.sourceJoint,targetJoint:root.targetJoint,adapter:q4(root.adapterQuat??I,'root world-basis adapter'),
      positionM:num(root.maxPositionM??0,0,.25,'maximum root translation'),angleDeg:num(root.maxOrientationDeg??.5,.1,20,'root orientation tolerance'),
      neutral:cleanRig[root.targetJoint].restQuat};
    need(Array.isArray(q.maps)&&within(q.maps.length,1,8)&&q.maps.every(a=>obj(a)&&id(a.id))&&
      uniq(q.maps.map(x=>x.id.toLowerCase())).length===q.maps.length,'choose one to eight distinct semantic role maps');
    const point=(r,k)=>{
      fields(r,['joint','offset','forward'],k+' local point');
      need(id(r.joint),'named '+k+' joint required');
      return {joint:r.joint,offset:tpl(r.offset??[0,0,0],3,-2,2,'role local offset'),
        forward:r.forward===undefined?null:dir(r.forward,'pinned local heading')};
    };
    const maps=q.maps.map(o=>{
      fields(o,['id','source','target','fromFrame','endFrame','positionM','angleDeg'],'role map');
      const a=point(o.source,'source'),b=point(o.target,'substitute');
      need(Object.hasOwn(cleanRig,b.joint)&&Boolean(a.forward)===Boolean(b.forward),'role needs a known target joint and both heading vectors or none');
      const from=int(o.fromFrame??first,first,end-1,'role start'),to=int(o.endFrame??end,from+1,end,'role exclusive end');
      return {id:o.id,a,b,from,to,positionM:num(o.positionM??.025,.001,.20,'role translation limit'),
        angleDeg:num(o.angleDeg??4,.1,45,'role direction limit')};
    });
    const seed=q.seed??{};
    fields(seed,['rotations','frames','iterations','starts'],'seed');
    const r=seed.rotations??{};
    need(obj(r)&&ids(r).every(k=>k!==rootSpec.targetJoint&&Object.hasOwn(cleanRig,k)),'seed only known non-root local rotations');
    const rotations=Object.fromEntries(ids(r).map(k=>[k,q4(r[k],'seed rotation')]));
    const frames=seed.frames??[];
    need(Array.isArray(frames)&&frames.length<=10&&uniq(frames).length===frames.length,'choose up to ten distinct extra exact seed frames');
    frames.forEach(f=>int(f,first,end-1,'seed frame'));
    const keys=uniq([first,end-1,...frames,...maps.flatMap(p=>[p.from,p.to-1])]).sort((a,b)=>a-b);
    need(keys.length<=12,'root and role-phase boundaries consume more than 12 refit keys');
    const repairKeys=int(q.repairKeys??2,0,4,'bounded corrective key count'),iterations=int(seed.iterations??65,1,90,'iterations'),starts=int(seed.starts??4,1,5,'initial solver starts');
    return {q,clock,first,end,num:c.num,den:c.den,root:rootSpec,maps,cleanRig,controls,keys,rotations,preview:q.preview,repairKeys,iterations,starts};
  }
  function acquire(p,h,m){
    const C=globals.storyCasting,A=[];
    const joints=uniq([m.root.sourceJoint,...m.maps.map(a=>a.a.joint)]);
    for(let f=m.first;f<m.end;f++){
      const m0=C.motion(p,{take:h.take,venue:h.venue,frame:f,joints});
      need(m0.state==='modeled'&&m0.comparisonState==='rechecked'&&m0.frame===f&&m0.recheckSha256===h.recheckSha256&&
        m0.clock.editorial.timeNumerator===f*m.den&&m0.clock.editorial.timeDenominator===m.num,
        'unavailable independently reconstructed source pose at frame '+f);
      const r=m0.joints[m.root.sourceJoint],q=unit(qm(r.quatXYZW,m.root.adapter));
      const goals=Object.fromEntries(m.maps.filter(x=>f>=x.from&&f<x.to).map(x=>[x.id,form(m0.joints[x.a.joint],x.a)]));
      A.push({frame:f,poseSha256:m0.poseSha256,replayPoseSha256:m0.replayPoseSha256,root:{position:r.position,quat:q},goals});
    }
    return A;
  }
  function makeKeys(m,A,indices,solve){
    return indices.map(f=>{
      const a=A[f-m.first],base=a.root.position,rootRot=unit(qm(conj(m.root.neutral),a.root.quat)),atS=sampleTime(m,f),
        rotations={...m.rotations,[m.root.targetJoint]:rootRot};
      if(!solve)return {atS,root:base,rotations};
      const pins=m.maps.filter(x=>a.goals[x.id]).map(x=>{
        const w=a.goals[x.id];
        return {id:x.id,joint:x.b.joint,offset:x.b.offset,position:w.position,positionM:x.positionM,
          ...(w.toward?{localDirection:x.b.forward,toward:w.toward,angleDeg:x.angleDeg}:{})};
      });
      // Constant pose anchors when a source has no protected role in this frame.
      if(!pins.length)pins.push({id:'recast_root_anchor',joint:m.root.targetJoint,position:base,positionM:Math.max(.0001,m.root.positionM)});
      const d=m.root.positionM/Math.sqrt(3);
      return {atS,root:base,rotations,pins,
        ...(d>0?{rootBounds:{min:base.map(v=>Math.max(-250,v-d)),max:base.map(v=>Math.min(250,v+d))}}:{})};
    });
  }
  function guarded(m,A){
    return m.maps.map(x=>{
      const seq=A.filter(w=>w.goals[x.id]).map(w=>[w.frame,w.goals[x.id].position]);
      return {id:x.id,joint:x.b.joint,offset:x.b.offset,fromFrame:x.from,endFrame:x.to,positionM:x.positionM,
        ...(seq.length===1?{target:seq[0][1]}:{track:seq})};
    });
  }
  function replay(m,A,frames,name){
    // Independent export reconstruction. PerformanceBridge enforces the
    // positions; the dynamic heading test below is purposely not a static camera guard.
    const P=globals.performanceBridge,plan=P.plan({name,take:{rig:m.cleanRig,frames},clock:m.clock,resample:'linear-slerp',guards:guarded(m,A),proxy:m.preview});
    const names=uniq([m.root.targetJoint,...m.maps.map(x=>x.b.joint)]),checks=[],violations=[];
    for(const a of A){
      const f=P.frame(plan,a.frame,{joints:names});
      need(f.state==='modeled'&&f.frame===a.frame&&f.clock.editorial.timeNumerator===a.frame*m.den&&f.clock.editorial.timeDenominator===m.num,
        'substitute pose is not available on the exact source editorial frame');
      const r=f.joints[m.root.targetJoint],rootPosition=norm(sub(r.position,a.root.position)),rootAngle=qAng(r.quatXYZW,a.root.quat),
        rootRatio=Math.max(rootPosition/Math.max(proofE,m.root.positionM),rootAngle/m.root.angleDeg);
      const root={positionM:round(rootPosition),positionLimitM:m.root.positionM,angleDeg:round(rootAngle),angleLimitDeg:m.root.angleDeg,passed:rootRatio<=1+E};
      if(!root.passed)violations.push({id:'root',frame:a.frame,ratio:rootRatio,positionM:root.positionM,angleDeg:root.angleDeg});
      const maps=m.maps.filter(x=>a.goals[x.id]).map(x=>{
        const w=a.goals[x.id],d=form(f.joints[x.b.joint],x.b),p=norm(sub(w.position,d.position)),
          q=w.toward?ang(w.toward,d.toward):null,ratio=Math.max(p/x.positionM,(q??0)/x.angleDeg);
        const t={id:x.id,sourceJoint:x.a.joint,targetJoint:x.b.joint,source:w.position.map(round),target:d.position.map(round),
          sourceToward:w.toward?.map(round)??null,targetToward:d.toward?.map(round)??null,
          positionM:round(p),positionLimitM:x.positionM,angleDeg:q===null?null:round(q),angleLimitDeg:q===null?null:x.angleDeg,passed:ratio<=1+E};
        if(!t.passed)violations.push({id:x.id,frame:a.frame,ratio,positionM:t.positionM,angleDeg:t.angleDeg});
        return t;
      });
      // Same position inequalities exist in two outputs; discrepancy is
      // itself not a qualified substitute.
      if(f.guards.length!==maps.length||f.guards.some((g,i)=>g.id!==maps[i].id||
        Math.abs(g.positionErrorM-maps[i].positionM)>proofE))
        violations.push({id:'reconstructed-guard-mismatch',frame:a.frame,ratio:1e10,positionM:null,angleDeg:null});
      checks.push({frame:a.frame,clock:f.clock,sourcePoseSha256:a.poseSha256,sourceReplayPoseSha256:a.replayPoseSha256,
        destinationPoseSha256:f.poseSha256,root,maps});
    }
    const passed=violations.length===0&&plan.state==='planned',sorted=violations.sort((a,b)=>b.ratio-a.ratio||a.frame-b.frame);
    return {plan,checks,violations:sorted,passed,evidence:performanceDigest({source:A.map(x=>x.poseSha256),target:plan.package.sha256,checks})};
  }
  function plan(p,raw){
    const C=globals.storyCasting,P=globals.posePins;
    need(C?.handoff&&C?.motion&&P?.rehearse&&globals.performanceBridge?.plan,'StoryCasting, PosePins and PerformanceBridge are required');
    const q=clone(raw);fields(q,['venue','rig','preview','root','maps','range','seed','repairKeys'],'recast spec');
    need(id(q.venue),'choose an accepted audition venue');
    const h=C.handoff(p,{venue:q.venue,limit:1}),m=parse(q,h),A=acquire(p,h,m);
    const chosen=new Set(m.keys),inserted=[],attempts=[],records=[];
    const sourceTake={take:h.take,venue:h.venue,scorecardSha256:h.scorecardSha256,recheckSha256:h.recheckSha256,
      performanceSha256:h.performance.sha256};
    let accepted=null;
    const k=()=>[...chosen].sort((a,b)=>a-b);
    const summary=(r,kind,diagnostics=null)=>{
      const j={index:attempts.length,kind,state:r?.passed?'recast':'blocked',packageSha256:r?.plan.package.sha256??null,
        failedFrames:r?uniq(r.violations.map(x=>x.frame)).length:null,failedWitnesses:r?.violations.length??null,
        keyFrames:k(),evidenceSha256:r?.evidence??null,diagnostics,worst:r?.violations.slice(0,3).map(x=>({...x,ratio:round(x.ratio)}))??[]};
      attempts.push(j);records.push(r);
    };
    const title='Recast '+h.take;
    function finish(reason){
      const verification=accepted?{exactFrames:accepted.checks.length,worldRootReads:accepted.checks.length,
        semanticPositionReads:accepted.checks.reduce((n,x)=>n+x.maps.length,0),
        dynamicHeadingReads:accepted.checks.reduce((n,x)=>n+x.maps.filter(y=>y.angleDeg!==null).length,0)}:null;
      const receipt={format:'auteur.role-recast/1',state:reason?'blocked':'recast',reason,sourceTake,clock:m.clock,insertedKeys:inserted,attempts,
        destinationPackage:accepted?.plan.package??null,evidenceSha256:accepted?.evidence??null,verification,
        mappingSha256:performanceDigest({root:m.root,maps:m.maps,rig:m.controls}),...scope()};
      receipt.sha256=performanceDigest(receipt);
      const out=structuredClone(receipt);plans.set(out,{m,receipt,records,accepted,sourceAudition:p});return out;
    }
    function ambiguous(frames){
      return frames.some((x,i)=>i>0&&ids(m.cleanRig).some(k=>Math.abs(dot(unit(frames[i-1].rotations[k]??I),unit(x.rotations[k]??I)))<1e-9));
    }
    const baseline=makeKeys(m,A,k(),false);
    if(ambiguous(baseline)){summary(null,'unfitted-substitute',{reason:'half-turn-source-keys-need-explicit-seed-frame'});return finish('half-turn-source-keys-need-explicit-seed-frame');}
    const base=replay(m,A,baseline,title+' unfitted');base.frames=baseline;summary(base,'unfitted-substitute');
    if(base.passed){accepted=base;return finish(null);}
    for(let round=0;round<=m.repairKeys;round++){
      const solve=P.rehearse({rig:m.controls,frames:makeKeys(m,A,k(),true),iterations:m.iterations,starts:m.starts,budget:2400});
      if(solve.state!=='planned'){
        summary(null,'kinematic-refit',{frames:solve.frames.filter(x=>x.state!=='planned').slice(0,4),search:solve.search});
        return finish('substitute-kinematic-refit-refused');
      }
      const frames=targetKeys(P,solve);
      need(frames,'substitute exported inconsistent pose pages');
      if(ambiguous(frames)){
        summary(null,'kinematic-refit',{reason:'substitute-half-turn-needs-explicit-seed-frame'});
        return finish('substitute-half-turn-needs-explicit-seed-frame');
      }
      const result=replay(m,A,frames,title+(round?' repair '+round:' refit'));
      result.frames=frames;summary(result,round?'corrective-key-refit':'initial-key-refit');
      if(result.passed){accepted=result;return finish(null);}
      if(round===m.repairKeys)break;
      const worst=result.violations.find(x=>!chosen.has(x.frame));
      if(!worst)return finish('substitute-export-disagrees-at-fitted-keys');
      if(chosen.size>=12)return finish('substitute-corrective-key-capacity');
      inserted.push(worst.frame);chosen.add(worst.frame);
    }
    return finish('bounded-between-key-recast-incomplete');
  }
  function original(p){const z=plans.get(p);need(z,'use original RoleRecast in one invocation');return z;}
  function selected(z,index){
    const last=z.records.findLastIndex(r=>r!==null),i=int(index??last,0,z.records.length-1,'attempt index'),x=z.records[i];
    need(x,'attempt had no reconstructed substitute frames');
    return {i,x};
  }
  function frame(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frame','attempt'],'frame options');
    const {x,i}=selected(z,o.attempt),f=int(o.frame,z.m.first,z.m.end-1,'frame');
    return structuredClone({state:'modeled',attempt:i,recastSha256:z.receipt.sha256,...x.checks[f-z.m.first],...scope()});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['frames','attempt','side','reviewFailed'],'review options');
    need(o.side===undefined||o.side==='source'||o.side==='target','unknown review side');
    need(o.reviewFailed===undefined||typeof o.reviewFailed==='boolean','reviewFailed must be boolean');
    if(o.side==='source'){
      need(o.attempt===undefined,'target attempt does not apply to the source performance');
      const q=globals.storyCasting.review(z.sourceAudition,{take:z.receipt.sourceTake.take,venue:z.receipt.sourceTake.venue,frames:o.frames});
      return {...q,state:'source-recast-review',recastSha256:z.receipt.sha256,...scope()};
    }
    const {x,i}=selected(z,o.attempt);
    need(x.passed||o.reviewFailed===true,'failed substitute needs explicit reviewFailed approval');
    const im=globals.performanceBridge.sheet(x.plan,{frames:o.frames,reviewFailed:o.reviewFailed??false});
    if(!x.passed&&s?.images?.[im.image-1])s.images[im.image-1].note='FAILED SUBSTITUTE ONLY. Supplied proxy, not game capture.';
    return {...im,state:x.passed?'accepted-substitute-review':'failed-substitute-review',bridgeState:im.state,
      recastSha256:z.receipt.sha256,attempt:i,...scope()};
  }
  function handoff(p,raw={}){
    const z=original(p),o=clone(raw);fields(o,['fromIndex','limit'],'handoff options');
    need(z.accepted,'finish the rebuild and independent recast check before handoff');
    const keys=z.accepted.frames,from=int(o.fromIndex??0,0,keys.length-1,'first key'),
      count=int(o.limit??4,1,6,'key page size'),frames=keys.slice(from,from+count),next=from+frames.length;
    const r={format:'auteur.role-recast-handoff/1',state:'authored',recastSha256:z.receipt.sha256,sourceTake:z.receipt.sourceTake,
      performance:z.accepted.plan.package,evidenceSha256:z.accepted.evidence,verification:z.receipt.verification,
      substituteKeys:{state:'authored',rig:z.m.cleanRig,frames,totalFrames:keys.length,nextIndex:next<keys.length?next:null},...scope()};
    r.sha256=performanceDigest(r);return structuredClone(r);
  }
  return {globals:{roleRecast:{plan,frame,review,handoff}}};
}
