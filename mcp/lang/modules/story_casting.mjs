// Upstream authored performance selection, by transfer and independent story-cue readback.
import {isProxy} from 'node:util/types';
import {performanceDigest} from './performance_bridge.mjs';
const tags=['story performance','casting alternatives','contact transfer','beat deadline','rehearsal','offline','proxy evidence'];
export const api=[
  {name:'storyCasting.audition',tags,sig:'storyCasting.audition({name,clock,marks,source,contacts,cues,takes,venues,limits?})',
    required:['state','selected','executed'],returns:'{state,reason,selected,ranking,cases,registration,sha256,executed:false}',
    example:"return storyCasting.audition(authoredStoryBrief)",
    summary:'Offline. Audition alternative authored takes against the same protected contacts and timed story beats in independent modeled venues. Rebuild accepted transfers from exported pose keys before scoring; do not score partially passing takes. See docs/story-casting.md.'},
  {name:'storyCasting.inspect',tags,sig:'storyCasting.inspect(originalAudition,{take,venue,cue?,fromFrame?,limit=6})',
    required:['state','executed'],returns:'{state,decision,contacts,recheckSha256,cue?,samples?,nextFrame?,executed:false}',
    example:"const p=storyCasting.audition(authoredStoryBrief); return storyCasting.inspect(p,{take:takeId,venue:venueId,cue:cueId,limit:6})",
    summary:'Offline. Inspect one take/venue decision and delimit the exact-frame arrival/hold rows, including late arrivals or misses.'},
  {name:'storyCasting.review',tags,sig:'storyCasting.review(originalAudition,{take,venue,frames?,reviewRefused=false})',
    required:['state','executed'],returns:'{state,decision,image,sheetSha256,packageSha256,tiles,scorecardSha256,executed:false}',
    example:"const p=storyCasting.audition(authoredStoryBrief); return storyCasting.review(p,{take:takeId,venue:venueId,reviewRefused:true})",
    summary:'Offline. Render existing authored proxy evidence for one comparison. Every refused decision needs explicit negative-review opt-in, even when the underlying contact transfer passed.'},
  {name:'storyCasting.motion',tags,sig:'storyCasting.motion(originalAudition,{take,venue,frame,joints})',
    required:['state','executed'],returns:'{state,reason?,frame,poseSha256,replayPoseSha256,joints,executed:false}',
    summary:'Offline. Independently cross-check selected world joints in the original transfer and rehydrated pose keys. A missed story deadline remains a missed deadline even when this modeled comparison is available.',
    example:'const p=storyCasting.audition(authoredStoryBrief); if(!p.selected)return p; return storyCasting.motion(p,{take:p.selected,venue:venueId,frame:p.clock.firstFrame,joints:[jointId]});'},
  {name:'storyCasting.handoff',tags,sig:'storyCasting.handoff(originalAudition,{venue,fromIndex=0,limit=4})',
    required:['state','executed'],returns:'{state,take,venue,scorecardSha256,performance,marks,cues,recheckSha256,retargetedKeys,executed:false}',
    example:"const p=storyCasting.audition(authoredStoryBrief); if(!p.selected)return p; return storyCasting.handoff(p,{venue:venueId,fromIndex:0,limit:4})",
    summary:'Offline. Handoff an exact, rechecked winner venue package and paged pose keys only when the selected take passed every independent venue. Not a cut, rendered approval or release.'}
];
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const within=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const order=(a,b)=>a<b?-1:a>b?1:0;
const sort=(a)=>Object.keys(a).sort();
const round=x=>Math.round(x*1e8)/1e8||0;
const E=1e-8,proofE=2e-6,unique=x=>[...new Set(x)];
const samePose=(a,b)=>a&&b&&dist(a.position,b.position)<=proofE&&Math.min(dist(a.quatXYZW,b.quatXYZW),
  dist(a.quatXYZW,b.quatXYZW.map(q=>-q)))<=proofE;
const scope=()=>({source:'supplied-offline-story-audition',executed:false,visualConfirmed:null,runtimeContact:null,liveEvidence:null,betweenFrames:null});
const rates=new Set(['24/1','25/1','30/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
function inverse(t,v) {
  const d=v.map((q,i)=>q-t.toCentre[i]),a=t.yawDeg*Math.PI/180;
  return [d[0]*Math.cos(a)+d[1]*Math.sin(a),d[1]*Math.cos(a)-d[0]*Math.sin(a),d[2]].map((q,i)=>q+t.fromCentre[i]);
}
function at(keys,f) {
  const i=keys.findIndex(x=>x[0]>=f);if(keys[i][0]===f)return keys[i][1];
  const [tb,b]=keys[i],[ta,a]=keys[i-1];return a.map((v,j)=>v+(b[j]-v)*(f-ta)/(tb-ta));
}
export function install({globals,s,GtaError}){
  const originals=new WeakMap();
  const fail=why=>{throw new GtaError('storyCasting: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function clone(v,b={left:60000},d=0){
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
  function fields(x,keys,label){need(record(x)&&Object.keys(x).every(k=>keys.includes(k)),'unexpected '+label+' fields');}
  function int(x,lo,hi,label){need(Number.isInteger(x)&&within(x,lo,hi),'invalid '+label);return x;}
  function num(x,lo,hi,label){need(within(x,lo,hi),'invalid '+label);return x;}
  function point(p,label){need(Array.isArray(p)&&p.length===3&&p.every(q=>within(q,-250,250)),'invalid '+label);return p;}
  function named(x,a,b,label){need(record(x)&&within(Object.keys(x).length,a,b)&&unique(sort(x).map(k=>k.toLowerCase())).length===Object.keys(x).length,'invalid '+label);return sort(x);}
  function parse(raw){
    const q=clone(raw),{clock:c,source}=q;
    fields(q,['name','clock','marks','source','contacts','cues','takes','venues','limits'],'audition');
    need(typeof q.name==='string'&&q.name.length>=1&&q.name.length<=36&&q.name.trim()===q.name&&!/[\p{Cc}\p{Cs}]/u.test(q.name),'invalid story name');
    fields(c,['fps','frames','firstFrame','sourceStartS'],'clock');
    need(rates.has(c.fps),'choose an exact rational frame rate');
    const first=int(c.firstFrame??0,0,100000,'first frame'),n=int(c.frames,3,64,'frame count'),end=first+n;
    const clock={fps:c.fps,frames:n,firstFrame:first,sourceStartS:num(c.sourceStartS??0,0,118,'source first time')};
    const [numF,denF]=c.fps.split('/').map(Number);
    need(clock.sourceStartS+(n-1)*denF/numF<=120,'story clock exceeds authored range');
    const markIDs=named(q.marks,4,11,'named source landmarks');
    for(const k of markIDs){
      const o=q.marks[k];fields(o,['point','check'],'source landmark');
      point(o.point,'source landmark');
      need(o.check===undefined||typeof o.check==='boolean','check must be boolean');
    }
    need(markIDs.some(k=>q.marks[k].check===true),'reserve at least one held-out source landmark');
    fields(source,['sockets','proxy'],'fixed source');
    const socketIDs=named(source.sockets,1,8,'source contact sockets');
    need(Array.isArray(q.contacts)&&within(q.contacts.length,1,8)&&q.contacts.every(g=>record(g)&&socketIDs.includes(g.socket)&&id(g.joint)&&id(g.id)),'supply fixed named contact guards');
    need(unique(q.contacts.map(g=>g.id.toLowerCase())).length===q.contacts.length,'duplicate contact guard identity');
    function sockets(o){
      need(record(o)&&same(sort(o),socketIDs),'venue sockets must match fixed source identities');
      for(const k of socketIDs){
        const s=o[k];fields(s,['keys','toward'],'socket');
        need(Array.isArray(s.keys)&&within(s.keys.length,2,30),'invalid socket keys');
        for(const [i,row] of s.keys.entries()){
          need(Array.isArray(row)&&row.length===2,'invalid socket key');
          int(row[0],first,end-1,'socket frame');point(row[1],'socket position');
          if(i)need(row[0]>s.keys[i-1][0],'socket frames must increase');
        }
        need(s.keys[0][0]===first&&s.keys.at(-1)[0]===end-1,'socket must cover exact frame span');
        if(s.toward!==undefined)need(Array.isArray(s.toward)&&s.toward.length===3&&s.toward.every(x=>within(x,-2,2))&&Math.hypot(...s.toward)>=.01,'invalid socket facing');
      }
    }
    sockets(source.sockets);
    const takeIDs=named(q.takes,2,4,'authored alternatives'),venueIDs=named(q.venues,2,3,'target venues');
    need(takeIDs.length*venueIDs.length<=8,'maximum eight take/venue comparisons');
    const joints=[];
    for(const k of takeIDs){
      const x=q.takes[k];
      fields(x,['state','rig','frames','totalFrames','nextIndex','rotationConvention','betweenKeys',
        'source','executed','worldClearance','visualConfirmed','runtimeContact','rigBound','liveEvidence'],'authored take');
      need(record(x.rig)&&Array.isArray(x.frames)&&(x.nextIndex===undefined||x.nextIndex===null),
        'take needs complete authored rig and pose keys');
      joints.push(sort(x.rig));
    }
    need(joints.every(x=>same(x,joints[0])),'audition alternatives must expose the same joint identities');
    need(Array.isArray(q.cues)&&within(q.cues.length,1,8),'provide 1–8 ordered story cues');
    const known=[];
    const cues=q.cues.map(x=>{
      fields(x,['id','joint','fromFrame','byFrame','holdFrames','positionM','after'],'story cue');
      need(id(x.id)&&!known.some(k=>k.toLowerCase()===x.id.toLowerCase())&&joints[0].includes(x.joint),'unknown or duplicate story cue or joint');
      const from=int(x.fromFrame,first,end-1,'cue search start'),by=int(x.byFrame,from,end-1,'cue inclusive deadline'),
        hold=int(x.holdFrames??1,1,by-from+1,'whole cue hold'),positionM=num(x.positionM??.025,.001,.5,'story position tolerance'),
        after=x.after??[];
      need(Array.isArray(after)&&unique(after).length===after.length&&after.every(k=>known.includes(k)),'cue predecessors must name earlier declared cues');
      known.push(x.id);
      return {id:x.id,joint:x.joint,fromFrame:from,byFrame:by,holdFrames:hold,positionM,after};
    });
    const lim=q.limits??{};fields(lim,['maxRepairKeys','maxSocketDeltaM','maxSocketTurnDeg','rootAdjustmentM'],'shared limits');
    const limits={maxRepairKeys:int(lim.maxRepairKeys??1,0,2,'maximum repair keys'),
      maxSocketDeltaM:num(lim.maxSocketDeltaM??.24,.001,1,'maximum socket shift'),maxSocketTurnDeg:num(lim.maxSocketTurnDeg??25,.1,120,'maximum socket turn'),
      rootAdjustmentM:num(lim.rootAdjustmentM??0,0,.4,'root adjustment')};
    const targets={};
    for(const id of venueIDs){
      const v=q.venues[id];fields(v,['marks','rig','sockets','proxy','cueMarks'],'venue');
      need(record(v.marks)&&same(sort(v.marks),markIDs),'venue must supply every named source landmark counterpart');
      need(record(v.cueMarks)&&same(sort(v.cueMarks),[...known].sort()),'venue must spell out every independently authored story mark');
      const match={marks:Object.fromEntries(markIDs.map(k=>[k,{from:q.marks[k].point,to:point(v.marks[k],'venue landmark'),check:q.marks[k].check===true}]))};
      for(const k of known)point(v.cueMarks[k],'venue story mark');
      sockets(v.sockets);
      targets[id]={...v,match};
    }
    return {q,clock,end,numF,denF,takeIDs,venueIDs,targets,cues,limits,socketIDs};
  }
  function trackedDomains(m,v,r){
    // Invert registration before comparing cue/socket targets: renaming or rigidly
    // lifting the same test to another world origin is not independent evidence.
    const cues=m.cues.map(c=>inverse(r.transform,v.cueMarks[c.id]));
    const targets=m.q.contacts.flatMap(g=>{
      const a=v.sockets[g.socket],from=int(g.fromFrame??m.clock.firstFrame,m.clock.firstFrame,m.end-1,'contact start'),
        stop=int(g.endFrame??m.end,from+1,m.end,'contact end');
      return Array.from({length:stop-from},(_,i)=>inverse(r.transform,at(a.keys,i+from)));
    });
    return [...cues,...targets];
  }
  function auditableTransfer(m,v,t,dst){
    return {name:m.q.name+' '+performanceDigest({take:t,venue:dst}).slice(0,16),clock:m.clock,match:v.match,
      source:{take:m.q.takes[t],sockets:m.q.source.sockets,proxy:m.q.source.proxy},
      destination:{rig:v.rig??m.q.takes[t].rig,sockets:v.sockets,proxy:v.proxy},contacts:m.q.contacts,...m.limits};
  }
  function recheck(m,v,tr,input,tools){
    const keys=[];
    let page,next=0;
    do{
      page=tools.setPerformance.handoff(tr,{fromIndex:next,limit:6});
      if(page.transferSha256!==tr.sha256||page.destinationPackage.sha256!==tr.destinationPackage.sha256||page.retargetedKeys.frames.length===0)
        return {ok:false,why:'detached-handoff-pose-page'};
      keys.push(...page.retargetedKeys.frames);
      next=page.retargetedKeys.nextIndex;
      if(keys.length>12||next!==null&&next!==keys.length)return {ok:false,why:'incomplete-handoff-key-paging'};
    }while(next!==null);
    if(keys.length!==page.retargetedKeys.totalFrames)return {ok:false,why:'incomplete-handoff-key-paging'};
    const take={rig:page.retargetedKeys.rig,frames:keys},guards=m.q.contacts.map(g=>{
      const {socket,...x}=g;
      return {...x,track:v.sockets[socket].keys,...(g.localDirection!==undefined?{toward:v.sockets[socket].toward}:{})};
    });
    const replay=tools.performanceBridge.plan({name:input.name+' replay',take,clock:m.clock,resample:'linear-slerp',guards,proxy:v.proxy});
    if(replay.state!=='planned')return {ok:false,why:'rebuilt-performance-guard-refused'};
    const joints=unique([...m.cues.map(c=>c.joint),...guards.map(g=>g.joint)]);
    const samples=[],checks=[];
    const matchesGuard=(a,b)=>a.id===b.id&&a.joint===b.joint&&a.passed===true&&b.passed===true&&
      a.positionM===b.positionM&&a.angleDeg===b.angleDeg&&dist(a.position,b.position)<=proofE&&dist(a.goal,b.goal)<=proofE&&
      (a.angleErrorDeg===null?b.angleErrorDeg===null:b.angleErrorDeg!==null&&dist(a.toward,b.toward)<=proofE&&dist(a.direction,b.direction)<=proofE);
    for(let f=m.clock.firstFrame;f<m.end;f++){
      const a=tools.setPerformance.frame(tr,f,{joints}),b=tools.performanceBridge.frame(replay,f,{joints}),
        expect=[f*m.denF,(f-m.clock.firstFrame)*m.denF];
      const time=x=>x.frame===f&&x.clock.sourceS===m.clock.sourceStartS+(f-m.clock.firstFrame)*m.denF/m.numF&&
        x.clock.editorial.timeNumerator===expect[0]&&x.clock.editorial.timeDenominator===m.numF&&
        x.clock.presentation.timeNumerator===expect[1]&&x.clock.presentation.timeDenominator===m.numF;
      if(a.state!=='modeled'||b.state!=='modeled'||!time(a)||!time(b)||a.guards.length!==b.guards.length||
        !a.guards.every((x,i)=>matchesGuard(x,b.guards[i]))||!joints.every(k=>samePose(a.joints[k],b.joints[k])))
        return {ok:false,why:'restored-frame-witness-mismatch',frame:f};
      samples.push(b);
      checks.push({frame:f,poseSha256:a.poseSha256,replayPoseSha256:b.poseSha256,guardCount:b.guards.length});
    }
    if(replay.package.verification.checkedGuardFrames!==tr.destinationPackage.verification.checkedGuardFrames||
      checks.reduce((z,x)=>z+x.guardCount,0)!==replay.package.verification.checkedGuardFrames)return {ok:false,why:'rebuilt-guard-coverage-mismatch'};
    return {ok:true,samples,checks,take,replay,replayPackage:replay.package};
  }
  function grade(m,v,r){
    const out={},details={};
    for(const c of m.cues){
      const parent=c.after.map(id=>out[id]),available=parent.every(w=>w.passed);
      const start=Math.max(c.fromFrame,...parent.filter(x=>x.passed).map(x=>x.endFrame+1));
      const target=v.cueMarks[c.id],rows=[];
      let run=0,arrive=null,best=null,peak=0;
      for(let f=c.fromFrame;f<m.end;f++){
        const s=r.samples[f-m.clock.firstFrame],p=s.joints[c.joint].position,
          error=dist(p,target),inside=error<=c.positionM+E,eligible=available&&f>=start;
        const row={frame:f,within:inside,eligible,errorM:round(error),position:p,replayPoseSha256:s.poseSha256,poseSha256:r.checks[f-m.clock.firstFrame].poseSha256};
        rows.push(row);
        if(eligible){
          run=inside?run+1:0;peak=Math.max(peak,run);
          if(!best||row.errorM<best.errorM)best=row;
          if(run===c.holdFrames&&arrive===null)arrive={firstFrame:f-run+1,endFrame:f};
        }
      }
      const passed=arrive!==null&&arrive.endFrame<=c.byFrame;
      out[c.id]={id:c.id,joint:c.joint,passed,reason:passed?null:!available?'predecessor-cue-refused':arrive?'first-hold-after-deadline':'no-complete-sampled-hold',
        target,holdFrames:c.holdFrames,deadlineFrame:c.byFrame,firstFrame:arrive?.firstFrame??null,endFrame:arrive?.endFrame??null,
        headroomFrames:arrive?c.byFrame-arrive.endFrame:null,closestFrame:best?.frame??null,minErrorM:best?.errorM??null,maxRunFrames:peak};
      details[c.id]=rows;
    }
    return {out,details};
  }
  function audition(raw){
    const {setPerformance,stageMatch,performanceBridge}=globals;
    need(setPerformance?.plan&&stageMatch?.plan&&performanceBridge?.plan,'SetPerformance, StageMatch and PerformanceBridge are required');
    const m=parse(raw),map=new Map(),registrations={},domains=[];
    let reason=null;
    for(const venue of m.venueIDs){
      const v=m.targets[venue],r=stageMatch.plan(v.match);
      registrations[venue]={state:r.state,reason:r.reason??null,fit:r.fit??[],heldOut:r.checks??[]};
      if(r.state==='matched'){
        const points=trackedDomains(m,v,r),duplicate=domains.find(d=>d.points.every((p,i)=>dist(p,points[i])<=.001));
        if(duplicate){reason='venues-repeat-same-registered-targets';registrations[venue].repeats=duplicate.venue;}
        domains.push({venue,points});
      }
    }
    const cases=[];
    if(!reason)for(const take of m.takeIDs)for(const venue of m.venueIDs){
      const v=m.targets[venue],input=auditableTransfer(m,v,take,venue),tr=setPerformance.plan(input);
      const x={take,venue,state:'blocked',reason:tr.reason,transferSha256:tr.sha256,performanceSha256:tr.destinationPackage?.sha256??null,
        repairedFrames:tr.repairKeys,recheckSha256:null,failedCues:[]};
      let audit=null,story=null;
      if(tr.state==='planned'){
        audit=recheck(m,v,tr,input,globals);
        if(audit.ok){
          story=grade(m,v,audit);
          x.failedCues=Object.values(story.out).filter(c=>!c.passed).map(c=>c.id);
          x.state=x.failedCues.length?'blocked':'rechecked';
          x.reason=x.failedCues.length?'story-cue-refused':null;
          x.recheckSha256=performanceDigest({transfer:tr.sha256,replayPackage:audit.replayPackage.sha256,frames:audit.checks,cues:story.out,rows:story.details});
        }else x.reason=audit.why;
      }
      cases.push(x);map.set(take+':'+venue,{x,tr,audit,story,v});
    }
    const ranking=m.takeIDs.flatMap(take=>{
      const rows=m.venueIDs.map(v=>map.get(take+':'+v));
      if(rows.some(y=>y?.x.state!=='rechecked'))return [];
      return [{take,passingVenues:rows.length,minHeadroomFrames:Math.min(...rows.flatMap(y=>Object.values(y.story.out).map(w=>w.headroomFrames))),
        repairKeys:rows.reduce((z,y)=>z+y.x.repairedFrames.length,0)}];
    }).sort((a,b)=>b.minHeadroomFrames-a.minHeadroomFrames||a.repairKeys-b.repairKeys||order(a.take,b.take));
    const selected=ranking[0]?.take??null;
    const receipt={format:'auteur.story-casting/1',name:m.q.name,clock:m.clock,state:selected?'selected':'blocked',reason:reason??(selected?null:'no-take-passed-all-venues'),
      selected,ranking,cases,registration:registrations,rulesSha256:performanceDigest({contacts:m.q.contacts,cues:m.cues,limits:m.limits}),
      authoredSha256:performanceDigest(m.q),...scope()};
    receipt.sha256=performanceDigest(receipt);
    const out=structuredClone(receipt);originals.set(out,{m,map,receipt});return out;
  }
  function original(p){const z=originals.get(p);need(z,'use original story audition in one invocation');return z;}
  function cell(z,o){
    need(id(o.take)&&id(o.venue),'invalid take/venue comparison');
    const y=z.map.get(o.take+':'+o.venue);need(y&&y.x.take===o.take&&y.x.venue===o.venue,'unknown take/venue comparison');return y;
  }
  function inspect(p,raw){
    const z=original(p),o=clone(raw);fields(o,['take','venue','cue','fromFrame','limit'],'case inspection');
    const {x,tr,audit,story}=cell(z,o),limit=int(o.limit??6,1,12,'inspection page limit');
    const r={state:x.state,decision:x,contacts:{state:tr.state,reason:tr.reason,attempts:tr.attempts.map(t=>({state:t.state,failedGuards:t.failedGuards}))},
      rebuiltFrames:audit?.ok?audit.checks.length:0,recheckFailureFrame:audit?.frame??null,scorecardSha256:z.receipt.sha256,...scope()};
    if(o.cue===undefined){need(o.fromFrame===undefined,'cue name required for a frame page');return structuredClone({...r,cues:story?.out??null});}
    need(z.m.cues.some(x=>x.id===o.cue),'unknown story cue');
    if(!story)return structuredClone({...r,cue:null,samples:[],nextFrame:null});
    const rows=story.details[o.cue],from=int(o.fromFrame??rows[0].frame,rows[0].frame,z.m.end-1,'first sample frame');
    const samples=rows.slice(from-rows[0].frame,from-rows[0].frame+limit);
    return structuredClone({...r,cue:story.out[o.cue],samples,nextFrame:from+samples.length<z.m.end?from+samples.length:null});
  }
  function review(p,raw){
    const z=original(p),o=clone(raw);fields(o,['take','venue','frames','reviewRefused'],'comparison media');
    need(o.reviewRefused===undefined||typeof o.reviewRefused==='boolean','reviewRefused must be boolean');
    const {x,tr,story}=cell(z,o),blocked=x.state!=='rechecked';
    need(!blocked||o.reviewRefused===true,'refused comparison needs explicit reviewRefused');
    const side=tr.attempts.length?'destination':'source',cue=story?.out[x.failedCues[0]??z.m.cues[0].id];
    const suggested=cue?[cue.deadlineFrame,cue.endFrame??cue.closestFrame]:[tr.attempts.at(-1)?.witnesses[0]?.frame??z.m.clock.firstFrame];
    const frames=o.frames??unique(suggested.filter(Number.isInteger)).sort((a,b)=>a-b);
    const im=globals.setPerformance.review(tr,{side,frames,reviewFailed:blocked});
    if(blocked&&s?.images?.[im.image-1])
      s.images[im.image-1].note='REFUSED AUDITION COMPARISON ONLY. Supplied proxy, not game capture.';
    return {...im,state:blocked?'refused-comparison-review':'rechecked-comparison-review',
      decision:x.state,reason:x.reason,take:x.take,venue:x.venue,contactMediaState:im.state,
      scorecardSha256:z.receipt.sha256,recheckSha256:x.recheckSha256,...scope()};
  }
  function motion(p,raw){
    const z=original(p),o=clone(raw);fields(o,['take','venue','frame','joints'],'motion witness options');
    const {x,tr,audit}=cell(z,o),f=int(o.frame,z.m.clock.firstFrame,z.m.end-1,'frame');
    const refuse=reason=>({state:'blocked',reason,frame:f,scorecardSha256:z.receipt.sha256,...scope()});
    if(!audit?.ok)return refuse(x.reason??'transfer-has-no-independent-motion');
    need(Array.isArray(o.joints)&&within(o.joints.length,1,18)&&unique(o.joints).length===o.joints.length&&
      o.joints.every(k=>id(k)&&Object.hasOwn(audit.take.rig,k)),'choose known distinct world joints');
    const a=globals.setPerformance.frame(tr,f,{joints:o.joints}),b=globals.performanceBridge.frame(audit.replay,f,{joints:o.joints}),
      w=audit.checks[f-z.m.clock.firstFrame];
    if(a.state!=='modeled'||b.state!=='modeled'||a.frame!==f||b.frame!==f||
      performanceDigest(a.clock)!==performanceDigest(b.clock)||a.poseSha256!==w.poseSha256||b.poseSha256!==w.replayPoseSha256||
      !o.joints.every(k=>samePose(a.joints[k],b.joints[k])))return refuse('world-joint-replay-mismatch');
    return {state:'modeled',comparisonState:x.state,frame:f,clock:a.clock,joints:b.joints,poseSha256:a.poseSha256,
      replayPoseSha256:b.poseSha256,recheckSha256:x.recheckSha256,scorecardSha256:z.receipt.sha256,...scope()};
  }
  function handoff(p,raw){
    const z=original(p),o=clone(raw);fields(o,['venue','fromIndex','limit'],'winner handoff');
    need(z.receipt.selected,'no all-venue winner to hand off');
    const {x,tr,story,v}=cell(z,{take:z.receipt.selected,venue:o.venue});
    const paging={};if(o.fromIndex!==undefined)paging.fromIndex=o.fromIndex;if(o.limit!==undefined)paging.limit=o.limit;
    const h=globals.setPerformance.handoff(tr,paging);
    return structuredClone({state:'authored',take:x.take,venue:x.venue,scorecardSha256:z.receipt.sha256,
      transferSha256:tr.sha256,performance:h.destinationPackage,marks:v.cueMarks,cues:story.out,recheckSha256:x.recheckSha256,retargetedKeys:h.retargetedKeys,...scope()});
  }
  return {globals:{storyCasting:{audition,inspect,review,motion,handoff}}};
}
