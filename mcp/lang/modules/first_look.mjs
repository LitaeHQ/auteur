// Connect checked offline staging evidence to the real FirstTake renderer.
// No in-game world query, camera dispatch, rewrite or new renderer.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['scene staging','first look','proxy review','evidence continuation','offline'];
export const api=[
  {name:'firstLook.schema',sig:'firstLook.schema()',returns:'{format,brief,workflow,limits,executed:false}',tags,
    summary:'Offline. Read the full First Look handoff contract and its evidence boundaries.',
    example:'return firstLook.schema()'},
  {name:'firstLook.plan',sig:'firstLook.plan(originalDocket,brief)',returns:'{state,chosen,candidates,next,docketRevisionSha256,executed:false}',tags,
    summary:'Offline. Rehearse exact grounded or exploratory set layouts from the original Scene Docket with real FirstTake. Only a scoped modeled placement and a passing, authorized proxy view can create a review handoff.',
    example:'const docket=sceneDocket.start(stageBrief,initialEvidence); return firstLook.plan(docket,shotBrief)'},
  {name:'firstLook.follow',sig:'firstLook.follow(original,updatedOriginalDocket)',returns:'{state,chosen,candidates,changes,docketRevisionSha256,executed:false}',tags,
    summary:'Offline. Re-read a descendant Scene Docket without changing who, what, or where the cameras can see. Keep original results and disclose when evidence, picture or eligibility changes.',
    example:'const look=firstLook.plan(docket,shotBrief); const newest=sceneDocket.advance(docket,addedEvidence); return firstLook.follow(look,newest)'},
  {name:'firstLook.inspect',sig:'firstLook.inspect(original,candidate,{attach=false}={})',returns:'{state,placement,firstTake,next,media?,executed:false}',tags,
    summary:'Offline. Inspect one authored candidate independently. Optionally attach the actual baseline and correction contact sheets, clearly scoped even if the placement is only exploratory.',
    example:'const look=firstLook.plan(docket,shotBrief); return firstLook.inspect(look,shotBrief.placements[0],{attach:true})'},
  {name:'firstLook.lineage',sig:'firstLook.lineage(original)',returns:'{state,briefSha256,docketBriefSha256,docketRevisionSha256,ancestors,candidateIds,executed:false}',tags,
    summary:'Offline. Read original same-script authored First Look and Docket lineage, even when no placement qualifies. Downstream review recipes can reject a copied, older or unrelated source.',
    example:'return firstLook.lineage(originalFirstLook)'},
  {name:'firstLook.handoff',sig:'firstLook.handoff(original,candidate?)',returns:'{state,reason?,artifact?,executed:false}',tags,
    summary:'Offline. Return exact authored FirstTake input, accepted attempt and scoped Scene Docket provenance only if both gates pass. This is not a game or visual release approval.',
    example:'const look=firstLook.plan(docket,shotBrief); return firstLook.handoff(look)'},
  {name:'firstLook.wirePage',sig:'firstLook.wirePage(original,candidate?,{offset?,length?}={})',returns:'{state,reason?,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Return the exact portable first-look JSON bytes to hand to another invocation rather than copying rounded displayed data.',
    example:'const look=firstLook.plan(docket,shotBrief); return firstLook.wirePage(look,look.chosen,{offset:0,length:1024})'},
  {name:'firstLook.check',sig:'firstLook.check(originalDocket,brief,artifact)',returns:'{state,reason?,artifactSha256?,executed:false}',tags,
    summary:'Offline. Independently rebuild the exact review handoff from the original Docket receipt and shot brief. Reject visibly plausible packets against a changed Docket revision or scope.',
    example:'const look=firstLook.plan(docket,shotBrief); const h=firstLook.handoff(look); return h.artifact?firstLook.check(docket,shotBrief,h.artifact):h'}
];

const format='auteur.first-look/1',resultFormat='auteur.first-look-handoff/1';
const limitations='Finite authored opaque box proxy frames and scoped supplied staging only. No present world state, actual visibility, game geometry, motion, scene clearance, optical focus, footage, human approval or permission to build.';
const meta=()=>({source:'authored-proxy-pixels-and-supplied-scene-evidence',worldClearance:null,visualConfirmed:null,
  liveConfirmed:null,worldGeometryConfirmed:null,humanReview:null,betweenFrames:null,promoted:false,executed:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,27}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=o=>sha(canonical(o));
const owned=(o,k)=>Object.hasOwn(o,k);
function data(raw,need){
  let nodes=25000,chars=350000;
  function one(x,level){
    need(--nodes>=0&&level<=20,'JSON size or nesting exceeds budget');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){chars-=x.length;need(chars>=0,'JSON text exceeds budget');return x;}
    need(typeof x==='object'&&x!==null&&!isProxy(x),'use plain JSON only');
    const arr=Array.isArray(x),p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||p===null||(!isProxy(p)&&Object.getPrototypeOf(p)===null),'unexpected JSON prototype');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=800,'use a dense bounded array');
    else need(keys.length<=120,'too many object fields');
    const y=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=100&&(!arr||k===String(i))&&d.enumerable&&owned(d,'value'),
        'unexpected JSON key or accessor');
      y[k]=one(d.value,level+1);
    }
    return y;
  }
  return one(raw,0);
}
function fields(x,keys,required,need,label){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&required.every(k=>owned(x,k)),
    'use '+label+' fields '+keys.join(', '));
  return x;
}
function parse(input,need){
  const q=fields(data(input,need),['format','title','placements','clock','firstFrame','frames','views','initial','repairs','checks','worldBoxes','colours','size'],
    ['format','title','placements','clock','firstFrame','frames','views','initial','repairs','checks','worldBoxes'],need,'brief');
  need(q.format===format&&typeof q.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .,()_-]{0,46}$/.test(q.title),
    'invalid format or title (1–47 ASCII characters, starting with letter or digit)');
  need(Array.isArray(q.placements)&&int(q.placements.length,1,4)&&q.placements.every(id)&&new Set(q.placements).size===q.placements.length,
    'offer 1–4 different Scene Docket candidate IDs in priority order');
  q.size??=[128,80];q.colours??={};
  need(Array.isArray(q.size)&&q.size.length===2&&int(q.size[0],96,192)&&int(q.size[1],64,120)&&int(q.frames,2,6)&&int(q.firstFrame,0,72000),
    'use 2–6 consecutive sampled frames and a 96–192 × 64–120 viewport');
  fields(q.clock,['source','num','den'],['source','num','den'],need,'exact clock');
  const wc=Object.keys(fields(q.worldBoxes,Object.keys(q.worldBoxes??{}),[],need,'fixed authored world boxes'));
  need(wc.length>=1&&wc.length<=8&&wc.every(id)&&new Set(wc.map(x=>x.toLowerCase())).size===wc.length,
    'supply 1–8 distinct static authored box names, including a protected nonmoving control');
  need(Array.isArray(q.checks)&&int(q.checks.length,2,8)&&q.checks.every(c=>c&&id(c.role)&&int(c.from,q.firstFrame,q.firstFrame+q.frames-1)&&
    int(c.to,c.from+1,q.firstFrame+q.frames)),'use exact in-scope frame bounds for each check');
  for(let i=q.firstFrame;i<q.firstFrame+q.frames;i++)need(
    q.checks.some(c=>c.type==='control'&&wc.includes(c.role)&&c.from<=i&&i<c.to)&&
    q.checks.some(c=>c.type==='target'&&!wc.includes(c.role)&&c.from<=i&&i<c.to),
    'every sample needs a rebased staged target and a separate world-fixed control');
  const cs=Object.keys(fields(q.colours,Object.keys(q.colours??{}),[],need,'staged role colours'));
  need(cs.length<=12&&cs.every(v=>id(v)&&typeof q.colours[v]==='string'&&/^#[a-fA-F0-9]{6}$/.test(q.colours[v])),
    'colours must map authored staged roles to #RRGGBB');
  need(Array.isArray(q.repairs)&&q.repairs.length<=4,'offer at most four replacement views');
  return q;
}

export function install({GtaError,E,s,globals}){
  const need=(x,msg)=>{if(!x)throw new GtaError('firstLook: '+msg);};
  const getTools=()=>{
    const D=globals?.sceneDocket,F=globals?.firstTake,S=globals?.setLayout;
    need(D?.lineage&&F?.archivePlan&&S?.plan,'Scene Docket lineage, FirstTake and SetLayout are required');
    return {D,F,S};
  };
  const saved=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function m(o){const x=saved.get(o);need(x&&x.session===session(),'use the original First Look result from this script');return x.manifest;}
  function save(manifest){const q=structuredClone(manifest.summary);saved.set(q,{manifest,session:session()});return q;}
  function accepted(F,spec,attach=false){
    const first=F.rehearse(spec,{attach});
    let options=[],selected=null;
    if(first.state==='accepted-for-offline-review')selected=first;
    else {
      options=F.options(first).options;
      // Preserve the author’s priority order; never substitute an undeclared camera.
      const good=spec.repairs.find(c=>options.some(x=>x.choice===c&&x.verdict==='accepted-for-offline-review'));
      if(good)selected=F.repair(first,good,{attach});
    }
    const before=F.inspect(first).rows,after=selected===null?[]:F.inspect(selected).rows;
    return {first,options,selected,before,after};
  }
  function stage(S,b,p,name){
    const lay=S.plan(p);
    need(lay.ok,'the grounded draft no longer passes SetLayout');
    const marks=Object.keys(lay.marks),occupied=new Set(Object.keys(b.worldBoxes).map(x=>x.toLowerCase()));
    need(marks.length+occupied.size<=12&&marks.every(r=>!occupied.has(r.toLowerCase())&&id(r)),
      'do not omit or alias authored stage roles; stage and fixed boxes must fit FirstTake’s 12-box budget');
    need(Object.keys(b.colours).every(k=>marks.includes(k)),'staged colour names must exist in the original grounded layout');
    const authored=Object.fromEntries(marks.map(k=>{
      const r=lay.marks[k],yaw=(r.headingDeg%360+360)%360,colour=b.colours[k]??({model:'#b39253',estimate:'#d48743',placeholder:'#888888'}[r.source]);
      return [k,{pos:r.pos,rotDeg:[0,0,yaw],min:r.box.min,max:r.box.max,colour}];
    }));
    const estimates=marks.filter(k=>lay.marks[k].source!=='model'),boxes={...b.worldBoxes,...authored};
    return {estimates,spec:{format:'auteur.first-take/1',title:b.title+' '+name,
      scene:{boxes,frames:Array.from({length:b.frames},(_,i)=>({frame:b.firstFrame+i}))},
      views:b.views,clock:b.clock,initial:b.initial,repairs:b.repairs,checks:b.checks,size:b.size}};
  }
  function calculation(original,b,prior=null){
    const {D,F,S}=getTools(),line=D.lineage(original);
    need(b.placements.every(k=>line.candidateIds.includes(k)),'only use declared candidates from this Docket');
    if(prior)need(prior.line.briefSha256===line.briefSha256&&line.ancestors.includes(prior.line.revisionSha256),
      'follow requires a strict descendant of the original evidence docket');
    const entries=[],cached=new Map(),fixedControlRoles=b.checks.filter(r=>r.type==='control'&&owned(b.worldBoxes,r.role)).map(r=>r.role);
    let work=0;
    for(const name of b.placements){
      const p=D.inspect(original,name),model=p.previewLayout,placement=p.state;
      const bound=D.handoff(original,name),docketHandoffSha256=bound.artifact?.sha256??null;
      // Keep the candidate's actual scope and exact acquisition request in
      // the public chain; a color/render success cannot rewrite either.
      const summary={id:name,placement,docketHandoffSha256,docketRevisionSha256:line.revisionSha256,
        state:placement==='authored_blocked'?'placement_authored_blocked':'needs_placement_evidence',
        next:p.next,view:null,firstFailure:null,attemptSha256:null,specSha256:null},entry={summary,
        prepared:null,optics:null,placement:{state:p.state,ground:p.ground,scope:p.scope},uncertainRoles:[]};
      if(model===null){entries.push(entry);continue;}
      const q=stage(S,b,model,name),section=q.spec,token=digest(section);
      const cost=Object.keys(section.scene.boxes).length*section.size[0]*section.size[1]*section.scene.frames.length*(1+section.repairs.length);
      work+=cost;need(work<=11000000,'total staged proxy ray budget exceeded; reduce frames, boxes, views or placement alternatives');
      const old=prior?.cached.get(token);
      const look=old??accepted(F,section);
      cached.set(token,look);
      const a=look.selected;
      entry.prepared=section;entry.optics=look;entry.uncertainRoles=q.estimates;
      summary.firstFailure=look.first.attempt.firstFailure;
      summary.view=a?.attempt.choice??null;
      summary.attemptSha256=a?.attempt.attemptSha256??null;
      summary.specSha256=look.first.specSha256;
      if(a&&docketHandoffSha256&&!q.estimates.length){
        summary.state='ready_for_offline_first_look';summary.next=null;
      }else if(a&&q.estimates.length){
        summary.state='authored_proxy_unverified';
        summary.next={kind:'tighten_authored_proxy_bounds',candidate:name,roles:q.estimates,
          note:'An estimate or placeholder is visible in the model. Replace with explicit model geometry in a new authored brief.'};
      }else if(a){
        summary.state='picture_supported_placement_exploratory';
      }else{
        summary.state='optical_review_blocked';
        summary.next={kind:'revise_offered_proxy_views',candidate:name,
          firstFailure:summary.firstFailure,offered:look.options.map(v=>({view:v.choice,reason:v.firstFailure?.reason??null,
            frame:v.firstFailure?.frame??null})),parallelPlacementEvidence:p.next??null,
          note:'The authored backdrops and cameras do not meet the hard target/control checks. Another saved survey alone cannot fix this proxy view.'};
      }
      entries.push(entry);
    }
    const chosen=entries.find(x=>x.summary.state==='ready_for_offline_first_look')?.summary.id??null;
    const rank={'picture_supported_placement_exploratory':0,'needs_placement_evidence':1,
      authored_proxy_unverified:2,optical_review_blocked:3,placement_authored_blocked:4};
    const next=entries.filter(x=>x.summary.next).sort((a,b)=>rank[a.summary.state]-rank[b.summary.state]).map(x=>x.summary.next);
    const changes=[];
    if(prior){
      for(const entry of entries){
        const prev=prior.entries.find(p=>p.summary.id===entry.summary.id).summary,now=entry.summary;
        if(prev.state!==now.state||prev.attemptSha256!==now.attemptSha256||prev.docketHandoffSha256!==now.docketHandoffSha256)
          changes.push({id:now.id,from:prev.state,to:now.state,previousAttempt:prev.attemptSha256,currentAttempt:now.attemptSha256,
            evidenceChanged:prev.docketHandoffSha256!==now.docketHandoffSha256,
            eligibilityRevoked:prev.state==='ready_for_offline_first_look'&&now.state!=='ready_for_offline_first_look'});
      }
    }
    const summary={state:chosen?'ready_for_offline_first_look':entries.some(x=>x.summary.state==='picture_supported_placement_exploratory')?
      'preview_only':'needs_evidence_or_authored_revision',chosen,docketRevisionSha256:line.revisionSha256,
      previousRevisionSha256:prior?.line.revisionSha256??null,candidates:entries.map(x=>x.summary),changes,next,
      fixedControlRoles,limits:limitations,...meta()};
    return {summary,entries,cached,line,brief:b};
  }
  function forEntry(v,key){
    const c=v.entries.find(x=>x.summary.id===key);
    need(c,'select one offered Docket candidate');
    return c;
  }
  function portable(v,key){
    if(key===null)return null;
    const x=forEntry(v,key);
    if(x.summary.state!=='ready_for_offline_first_look')return null;
    const {F}=getTools(),look=x.optics,outer=F.archivePlan(look.selected);
    need(outer.state==='ready-for-offline-draft-archive'&&outer.attemptSha256===x.summary.attemptSha256,
      'FirstTake did not seal the selected view');
    const a={format:resultFormat,state:'ready_for_offline_first_look',candidateId:key,
      docket:{briefSha256:v.line.briefSha256,revisionSha256:v.line.revisionSha256,ancestors:v.line.ancestors,
        sceneDocketHandoffSha256:x.summary.docketHandoffSha256,scope:x.placement.scope},
      firstTake:{spec:x.prepared,specSha256:look.first.specSha256,baseline:look.first.attempt,selected:look.selected.attempt,
        frameScope:look.first.clock,baselineRows:look.before,selectedRows:look.after,
        authorizedAlternatives:look.options,localProxyArchive:outer},
      fixedControlRoles:v.summary.fixedControlRoles,briefSha256:digest(v.brief),limits:limitations,...meta()};
    return {...a,sha256:digest(a)};
  }

  function schema(){return {format,brief:{required:['format','title','placements','clock','firstFrame','frames','views','initial','repairs','checks','worldBoxes'],
    optional:['size','colours'],placements:'1–4 original Scene Docket candidate IDs in author priority order; do not rank a preview as accepted',
    clock:'FirstTake reduced rational {source,num,den}; static role poses at 2–6 consecutive integer firstFrame onward samples',
    worldBoxes:'1–8 explicit fixed authored FirstTake box records including at least one declared control; no surveyed object, reserve or floor is promoted to an opaque blocker',
    views:'Exact FirstTake camera-view records in immutable world metres for all placements; no view-transform or motion inference',
    checks:'Exact FirstTake hard target/control checks: at least one rebased scenery target and one world-fixed control',
    viewport:'96–192 by 64–120 pixels, 12 total boxes, four replacement views and a bounded total ray budget',
    colours:'Optional #RRGGBB values keyed by staged role; unknown roles and model placeholders are not silently dropped'},
    workflow:['sceneDocket.start','firstLook.plan','firstLook.inspect','sceneDocket.advance','firstLook.follow','firstLook.handoff','firstLook.wirePage','firstLook.check'],
    limits:limitations,...meta()};}
  function plan(d,b){return save(calculation(d,parse(b,need)));}
  function follow(o,d){const v=m(o);return save(calculation(d,v.brief,v));}
  function lineage(o){
    const v=m(o);
    return {state:'scoped_offline_history',briefSha256:digest(v.brief),docketBriefSha256:v.line.briefSha256,
      docketRevisionSha256:v.line.revisionSha256,ancestors:[...v.line.ancestors],candidateIds:[...v.brief.placements],...meta()};
  }
  function inspect(o,key,opts={}){
    const v=m(o),x=forEntry(v,key),{attach=false}=fields(data(opts,need),['attach'],[],need,'inspection options');
    need(typeof attach==='boolean','attach must be Boolean');
    const {F}=getTools(),l=attach&&x.prepared?accepted(F,x.prepared,true):x.optics;
    if(l)need(l.first.attempt.attemptSha256===x.optics.first.attempt.attemptSha256&&
      (l.selected?.attempt.attemptSha256??null)===x.summary.attemptSha256,'original modeled views did not replay');
    return structuredClone({...x.summary,placementEvidence:x.placement,uncertainRoles:x.uncertainRoles,
      firstTake:l?{baseline:l.first.attempt,selected:l.selected?.attempt??null,baselineRows:l.before,selectedRows:l.after,
        options:l.options,media:{initial:l.first.media,selected:l.selected?.media??null}}:null,limits:limitations,...meta()});
  }
  function handoff(o,key=m(o).summary.chosen){
    const a=portable(m(o),key);
    return a?{state:'ready_for_offline_first_look',artifact:structuredClone(a),...meta()}:
      {state:'blocked',reason:'both_authored_proxy_and_scoped_placement_must_pass',...meta()};
  }
  function wirePage(o,key=m(o).summary.chosen,opts={}){
    const a=portable(m(o),key);
    if(!a)return {state:'blocked',reason:'both_authored_proxy_and_scoped_placement_must_pass',...meta()};
    const b=Buffer.from(canonical(a),'utf8'),{offset=0,length=1536}=fields(data(opts,need),['offset','length'],[],need,'wire options');
    need(int(offset,0,b.length)&&int(length,1,4096),'invalid wire page bounds');
    const piece=b.subarray(offset,offset+length),next=offset+piece.length;
    return {state:'encoded',offset,next:next<b.length?next:null,total:b.length,sha256:sha(b),base64:piece.toString('base64'),...meta()};
  }
  function check(d,b,artifact){
    const a=data(artifact,need),v=calculation(d,parse(b,need));
    const k=a?.candidateId,q=v.entries.some(x=>x.summary.id===k)?portable(v,k):null;
    if(!q||a.format!==resultFormat||a.sha256!==q.sha256||canonical(a)!==canonical(q))return {state:'blocked',
      reason:q?'artifact_does_not_match_exact_replay':'candidate_no_longer_ready_or_in_scope',...meta()};
    return {state:'checked',artifactSha256:q.sha256,docketRevisionSha256:q.docket.revisionSha256,...meta()};
  }
  return {globals:{firstLook:{schema,plan,follow,inspect,lineage,handoff,wirePage,check}}};
}
