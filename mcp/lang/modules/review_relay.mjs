// Relay original offline proxy opinions into native edit recipes. This never
// converts a contact sheet into footage or invalidates adjacent unrelated takes.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {reviewPressPlanningBlock} from './review_press.mjs';

const tags=['native review edit','first look','recheck scheduling','evidence freshness','editorial handoff','offline'];
export const api=[
  {name:'reviewRelay.schema',sig:'reviewRelay.schema()',returns:'{format,brief,workflow,limits,executed:false}',tags,
    summary:'Offline. Read the bounded First Look-to-editorial contract and how source revalidation affects clip and cut recipes.',
    example:'return reviewRelay.schema()'},
  {name:'reviewRelay.start',sig:'reviewRelay.start(brief,{group:originalFirstLook,...})',returns:'{state,clips,cuts,islands,next,executed:false}',tags,
    summary:'Offline. Bind original First Look evidence by source and exact clock to an immutable native review edit. Keep missing or withdrawn clips at their declared output addresses.',
    example:'return reviewRelay.start(nativeBrief,{hall:originalFirstLook})'},
  {name:'reviewRelay.refresh',sig:'reviewRelay.refresh(original,{group:descendantFirstLook,...})',returns:'{state,clips,cuts,islands,changes,next,executed:false}',tags,
    summary:'Offline. Renew one or more original First Look groups from genuine Docket descendants. Recheck all clips sharing those groups; invalidate only related recipes and adjacent edges. Identify unchanged proxy hashes separately from renewed placement evidence.',
    example:'const newLook=firstLook.follow(originalFirstLook,updatedDocket); return reviewRelay.refresh(originalRelay,{hall:newLook})'},
  {name:'reviewRelay.frame',sig:'reviewRelay.frame(original,atFrame)',returns:'{state,sourceId,sourceFrame,globalFrame,cutBefore,executed:false}',tags,
    summary:'Resolve one integer output address through the actual native edit mapping, even if its underlying proxy review is unbound or revoked. Unbound frames are holes, not evidence from a different shot.',
    example:'return reviewRelay.frame(originalRelay,0)'},
  {name:'reviewRelay.handoff',sig:'reviewRelay.handoff(original,{island?}={})',returns:'{state,reason?,artifact?,executed:false}',tags,
    summary:'Offline. Return exact current First Look-linked clip/cut recipes and a real native Editorial Turnover placeholder specification. Needs a wholly ready cut or one explicitly chosen contiguous ready island; no media binding or archive.',
    example:'return reviewRelay.handoff(originalRelay,{island:"island_1"})'},
  {name:'reviewRelay.finishPlan',sig:'reviewRelay.finishPlan(original,{revision,transfer,island?})',returns:'{state,reviewPress?,requiredSeparateMedia,executed:false}',tags,
    summary:'Offline. Pass a clock-eligible original editorial recipe to Review Press for frame/PCM planning. An exact window that is too short or otherwise ineligible stays editable without padding. Never offers a proxy PNG as native footage or sound.',
    example:'return reviewRelay.finishPlan(originalRelay,{revision:"round1",transfer:"srgb"})'},
  {name:'reviewRelay.wirePage',sig:'reviewRelay.wirePage(original,{island?,offset?,length?}={})',returns:'{state,offset,next,total,sha256,base64,executed:false}',tags,
    summary:'Offline. Carry exact sealed review recipe JSON bytes across invocations; no read, write, archive, or footage claim.',
    example:'return reviewRelay.wirePage(originalRelay,{offset:0,length:1024})'},
  {name:'reviewRelay.check',sig:'reviewRelay.check(brief,originalLooks,artifact)',returns:'{state,reason?,sha256?,executed:false}',tags,
    summary:'Recompute the native review recipe from the original author brief and current original First Look inputs, including exact scope links. A resealed edit or old packet after source withdrawal does not pass.',
    example:'const r=reviewRelay.start(nativeBrief,{hall:originalFirstLook}); const h=reviewRelay.handoff(r); return h.artifact?reviewRelay.check(nativeBrief,{hall:originalFirstLook},h.artifact):h'}
];

const format='auteur.review-relay/1',packet='auteur.review-relay-handoff/1';
const limits='Authored review-only native frame ranges and finite First Look proxy witnesses. An editorial placeholder is not picture media, audio, decoded footage, synchrony, human approval, a physical camera check or a live game action.';
const meta=()=>({source:'authored-native-edit-and-scoped-first-look-receipts',executed:false,visualConfirmed:null,mediaVerified:null,
  audioVerified:null,liveConfirmed:null,gameVerified:null,humanReview:null,worldClearance:null,promoted:false});
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,27}$/.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const owns=(o,k)=>Object.hasOwn(o,k);
const stable=o=>Array.isArray(o)?o.map(stable):o!==null&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,stable(o[k])])):o;
const canonical=o=>JSON.stringify(stable(o));
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=o=>sha(canonical(o));
const gcd=(a,b)=>b?gcd(b,a%b):a;
function record(x,need,where){
  need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),'use a plain '+where+' record');
  const p=Object.getPrototypeOf(x);
  need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'unexpected '+where+' prototype');
  const keys=Reflect.ownKeys(x),y=Object.create(null);
  need(keys.length<=120,'too many '+where+' fields');
  for(const k of keys){
    const d=Object.getOwnPropertyDescriptor(x,k);
    need(typeof k==='string'&&k.length<=100&&d.enumerable&&owns(d,'value'),'unexpected '+where+' field or accessor');
    y[k]=d.value;
  }
  return y;
}
function data(x,need){
  let nodes=25000,chars=350000;
  function one(q,d){
    need(--nodes>=0&&d<=20,'JSON size or nesting exceeds budget');
    if(q===null||typeof q==='boolean'||Number.isFinite(q))return q;
    if(typeof q==='string'){chars-=q.length;need(chars>=0,'JSON text exceeds budget');return q;}
    if(!isProxy(q)&&Array.isArray(q)){
      const keys=Reflect.ownKeys(q);
      need(keys.pop()==='length'&&keys.length===q.length&&keys.length<=800,'use a dense bounded array');
      return keys.map((k,i)=>{
        const desc=Object.getOwnPropertyDescriptor(q,k);
        need(k===String(i)&&desc.enumerable&&owns(desc,'value'),'unexpected array entry or accessor');
        return one(desc.value,d+1);
      });
    }
    const y=record(q,need,'JSON');
    for(const k of Object.keys(y))y[k]=one(y[k],d+1);
    return y;
  }
  return one(x,0);
}
function fields(x,keys,required,need,where){
  need(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k))&&required.every(k=>owns(x,k)),
    'use '+where+' fields '+keys.join(', '));
  return x;
}
function parse(raw,need){
  const b=fields(data(raw,need),['format','title','rate','globalStartFrame','sources','clips'],['format','title','rate','sources','clips'],need,'author brief');
  b.globalStartFrame??=0;
  need(b.format===format&&typeof b.title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .,()_-]{0,47}$/.test(b.title)&&
    int(b.globalStartFrame,0,86_399_900),'wrong format, title or global edit start');
  const r=fields(b.rate,['num','den'],['num','den'],need,'edit rate');
  need(int(r.num,1,120000)&&int(r.den,1,2000)&&gcd(r.num,r.den)===1&&num(r.num/r.den,6,120),'use a reduced native ratio in 6–120 fps');
  const s=Object.keys(fields(b.sources,Object.keys(b.sources??{}),[],need,'sources'));
  need(int(s.length,1,8)&&s.every(id)&&new Set(s.map(k=>k.toLowerCase())).size===s.length,'use up to eight distinct named source slots');
  for(const x of Object.values(b.sources)){
    fields(x,['group','candidate','firstFrame','frames'],['group','candidate','firstFrame','frames'],need,'source');
    need(id(x.group)&&id(x.candidate)&&int(x.firstFrame,0,72000)&&int(x.frames,2,6),'source needs a First Look group, offered candidate and its complete consecutive sample window');
  }
  const clips=b.clips,names=new Set(),used=new Set();
  need(Array.isArray(clips)&&int(clips.length,1,12),'offer 1–12 ordered clips');
  for(const c of clips){
    fields(c,['id','source','from','to'],['id','source','from','to'],need,'clip');
    const x=b.sources[c.source];
    need(id(c.id)&&!names.has(c.id.toLowerCase())&&typeof c.source==='string'&&owns(b.sources,c.source)&&
      int(c.from,x.firstFrame,x.firstFrame+x.frames-1)&&int(c.to,c.from+1,x.firstFrame+x.frames),
      'clip must use a unique ID and a half-open range within its declared First Look window');
    names.add(c.id.toLowerCase());used.add(c.source);
  }
  need(used.size===s.length,'every declared source slot must appear in an authored clip');
  return b;
}

export function install({GtaError,E,s,globals}){
  const need=(x,why)=>{if(!x)throw new GtaError('reviewRelay: '+why);};
  const getTools=()=>{
    const L=globals?.firstLook,Edit=globals?.editTime,T=globals?.turnover,P=globals?.reviewPress;
    need(L?.lineage&&Edit?.boundaries&&T?.inspect,'FirstLook lineage, EditTime and Editorial Turnover are required');
    return {L,Edit,T,P};
  };
  const receipts=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function get(o){const x=receipts.get(o);need(x&&x.session===session(),'use the original Review Relay receipt from this script');return x.v;}
  function save(v){const detached=structuredClone(v.summary);receipts.set(detached,{session:session(),v});return detached;}
  function path(b,L,raw,prior=null){
    const groups=[...new Set(Object.values(b.sources).map(x=>x.group))];
    const supplied=record(raw,need,'First Look groups');
    need(Object.keys(supplied).every(k=>groups.includes(k))&&
      (prior?Object.keys(supplied).length>0:groups.every(k=>owns(supplied,k))),'register each declared original First Look group, or refresh named groups only');
    const refs={...prior?.refs,...supplied},lineage={};
    const roots=new Set();
    for(const k of groups){
      const x=L.lineage(refs[k]),base=x.docketBriefSha256;
      need(!roots.has(base),'use exactly one First Look group per authored Docket identity, including all its aliases');
      roots.add(base);lineage[k]=x;
      if(prior&&owns(supplied,k)){
        const old=prior.lineage[k];
        need(x.briefSha256===old.briefSha256&&base===old.docketBriefSha256&&x.ancestors.includes(old.docketRevisionSha256),
          'refresh requires a strict descendant of the registered same-brief First Look group '+k);
      }
    }
    return {refs,lineage};
  }
  function bind(L,b,x,key,lineage,refs){
    const p=lineage[x.group],base={id:key,group:x.group,candidate:x.candidate,docketRevisionSha256:p.docketRevisionSha256,
      clock:{num:b.rate.num,den:b.rate.den,firstFrame:x.firstFrame,end:x.firstFrame+x.frames}};
    need(p.candidateIds.includes(x.candidate),'source '+key+' is not an offered First Look candidate');
    const inspected=L.inspect(refs[x.group],x.candidate),h=L.handoff(refs[x.group],x.candidate);
    const issue=inspected.next??{kind:'restore_current_first_look_evidence',candidate:x.candidate};
    if(h.state!=='ready_for_offline_first_look')return {...base,state:'source_unready',reason:inspected.state,next:issue,
      lookSha256:null,scopeSeal:null,proxy:null};
    const A=h.artifact,F=A.firstTake,k=F.frameScope;
    // A picture accepted for a different authored clock/window is unusable,
    // even if its display time or number of frames happens to look similar.
    if(k.num!==b.rate.num||k.den!==b.rate.den||k.firstFrame!==x.firstFrame||k.exclusiveEnd!==x.firstFrame+x.frames)
      return {...base,state:'source_window_mismatch',reason:'reviewed_native_scope_does_not_match_declared_source',
        reviewed:{num:k.num,den:k.den,firstFrame:k.firstFrame,end:k.exclusiveEnd},next:{kind:'align_exact_reviewed_native_scope',source:key},
        lookSha256:null,scopeSeal:null,proxy:null};
    need(A.docket.revisionSha256===p.docketRevisionSha256&&A.candidateId===x.candidate,'stale same-script First Look handoff');
    const preview={frameScope:F.frameScope,specSha256:F.specSha256,attemptSha256:F.selected.attemptSha256,
      view:F.selected.choice,initialPngSha256:F.baseline.artifact.sha256,selectedPngSha256:F.selected.artifact.sha256};
    return {...base,state:'source_bound',reason:null,lookSha256:A.sha256,docketHandoffSha256:A.docket.sceneDocketHandoffSha256,
      scopeSeal:digest(A.docket.scope),proxy:{...preview,seal:digest(preview)},next:null};
  }
  function editSpec(b,cs){
    const fps=b.rate.num/b.rate.den;
    return {fps,sources:Object.fromEntries([...new Set(cs.map(v=>v.source))].map(s=>[s,{fps,frames:b.sources[s].frames}])),
      segments:cs.map((c,i)=>{
        const n=c.to-c.from,start=c.from-b.sources[c.source].firstFrame;
        return {id:c.id,source:c.source,join:i?'cut':'start',outputFrames:n,pins:[{at:0,frame:start,rate:1},{at:n,frame:start+n,rate:1}]};
      })};
  }
  function changesFor(prior,clips,cuts){
    if(!prior)return {clips:[],cuts:[]};
    const cs=clips.map(c=>{
      const o=prior.clips.find(x=>x.id===c.id),before=o.state==='ready',after=c.state==='ready';
      let kind=after?before?'retained':prior.lastGood[c.id]===c.proxySeal?
        'scope_restored_proxy_bytes_unchanged':'review_newly_bound':before?'review_revoked':'still_unready';
      if(before&&after&&c.proxySeal!==o.proxySeal)kind='new_proxy_revision_requires_review';
      else if(before&&after&&c.scopeSeal!==o.scopeSeal)kind='scope_revalidated_proxy_bytes_unchanged';
      return {id:c.id,kind,oldProxySeal:o.proxySeal,proxySeal:c.proxySeal,provenanceStampChanged:o.lookSha256!==c.lookSha256};
    });
    const map=new Map(cs.map(r=>[r.id,r]));
    const es=cuts.map(e=>{
      const o=prior.cuts.find(x=>x.id===e.id);
      if(e.state==='awaiting_related_clips')return {id:e.id,kind:o.state===e.state?'still_unready':'adjacent_review_revoked'};
      const neighbors=[map.get(e.from),map.get(e.into)];
      if(neighbors.some(a=>a.kind==='new_proxy_revision_requires_review'||a.kind==='review_newly_bound'))
        return {id:e.id,kind:'review_updated_neighbors'};
      if(neighbors.some(a=>a.kind==='scope_revalidated_proxy_bytes_unchanged'||a.kind==='scope_restored_proxy_bytes_unchanged'))
        return {id:e.id,kind:'refresh_scope_keep_cut_recipe'};
      return {id:e.id,kind:'retained'};
    });
    return {clips:cs,cuts:es};
  }
  function calc(b,raw,prior=null){
    const {L,Edit}=getTools(),p=path(b,L,raw,prior),sources={};
    for(const [k,x] of Object.entries(b.sources))sources[k]=bind(L,b,x,k,p.lineage,p.refs);
    const edit=editSpec(b,b.clips),plan=Edit.plan(edit);
    need(plan.state==='planned','cannot compile native edit frames');
    const rows=Edit.boundaries(plan).segments;
    const clips=b.clips.map((c,i)=>{
      const x=sources[c.source],r=rows[i],state=x.state==='source_bound'?'ready':'unbound';
      return {...c,state,atFrame:r.atFrame,endFrame:r.endFrame,globalStart:b.globalStartFrame+r.atFrame,globalEnd:b.globalStartFrame+r.endFrame,
        lookSha256:x.lookSha256,scopeSeal:x.scopeSeal,proxySeal:x.proxy?.seal??null,reason:x.reason};
    });
    const cuts=clips.slice(1).map((c,i)=>{
      const a=clips[i],state=a.state==='ready'&&c.state==='ready'?'neighbor_witnesses_ready':'awaiting_related_clips';
      return {id:'cut_'+(i+1),from:a.id,into:c.id,atFrame:c.atFrame,globalFrame:b.globalStartFrame+c.atFrame,state,cutAppearanceVerified:null};
    });
    const islands=[];let x=null;
    for(const c of clips){
      if(c.state==='unbound'){x=null;continue;}
      if(!x){x={id:'island_'+(islands.length+1),from:c.atFrame,to:c.endFrame,globalStart:c.globalStart,globalEnd:c.globalEnd,clips:[c.id]};islands.push(x);}
      else{x.to=c.endFrame;x.globalEnd=c.globalEnd;x.clips.push(c.id);}
    }
    const all=clips.every(c=>c.state==='ready');
    const changes=changesFor(prior,clips,cuts);
    const lastGood={...prior?.lastGood};
    for(const c of clips)if(c.state==='ready')lastGood[c.id]=c.proxySeal;
    const next=Object.values(sources).filter(x=>x.next).map(x=>({source:x.id,relatedClips:clips.filter(q=>q.source===x.id).map(q=>q.id),request:x.next}));
    const summary={state:all?'ready_for_proxy_review_edit':islands.length?'partial_proxy_review_edit':'unready',
      clock:{...b.rate,frames:plan.outputFrames,globalStartFrame:b.globalStartFrame},
      clips, cuts,islands,changes,next,limits,...meta()};
    return {...p,brief:b,sources,clips,cuts,islands,all,plan,summary,lastGood};
  }
  function prepared(v,island){
    const {T}=getTools();
    if(island===null&&!v.all)return null;
    const x=island===null?null:v.islands.find(i=>i.id===island);
    if(island!==null)need(x,'choose one named ready island from this exact revision');
    const clips=x?v.clips.filter(c=>x.clips.includes(c.id)):v.clips;
    if(!clips.length)return null;
    const start=clips[0].atFrame,end=clips.at(-1).endFrame;
    const e=editSpec(v.brief,clips),turnoverSpec={format:'auteur.editorial-turnover/1',name:v.brief.title+(x?' '+x.id:''),
      globalStartFrame:v.brief.globalStartFrame+start,placeholders:true,edit:e};
    const modeled=T.inspect(turnoverSpec);
    need(modeled.state==='draft'&&modeled.mediaVerified===null,'proxy-only turnover must remain a missing-media draft');
    return {clips,start,end,turnoverSpec,turnoverState:modeled.state,
      sourceProofs:Object.fromEntries([...new Set(clips.map(c=>c.source))].map(id=>[id,v.sources[id]])),
      cuts:v.cuts.filter(c=>c.atFrame>start&&c.atFrame<end)};
  }
  function seal(v,island){
    const p=prepared(v,island);
    if(!p)return null;
    const body={format:packet,state:'ready_for_proxy_review_edit',briefSha256:digest(v.brief),island,
      completeness:island===null?'whole_authored_edit':'ready_island_only',editWindow:[p.start,p.end],
      unboundOutside:v.clips.filter(c=>c.state==='unbound').map(c=>c.id),...p,limits,...meta()};
    return {...body,sha256:digest(body)};
  }
  function schema(){return {format,brief:{required:['format','title','rate','sources','clips'],optional:['globalStartFrame'],
    rate:'one exact reduced native {num,den} clock from 6–120 fps; no retiming, interpolation, stretching or invented frames',
    sources:'1–8 named {group,candidate,firstFrame,frames}; original First Look candidate and its exact complete authored sample window (2–6 frames)',
    clips:'1–12 ordered {id,source,from,to}; in-range half-open absolute First Look frame numbers. Preserve output addresses of unbound clips.',
    group:'one original First Look receipt per authored Docket identity; sources sharing that evidence may bind several candidates in a group',
    islands:'A wholly bound edit or explicitly chosen ready island may export an exact Draft Editorial Turnover placeholder. Only a supported Review Press rate and frame/segment window can get a media planning receipt; a one-frame island stays editable without padding.'},
    workflow:['reviewRelay.start','reviewRelay.frame','reviewRelay.refresh','reviewRelay.handoff','reviewRelay.finishPlan','reviewRelay.wirePage','reviewRelay.check'],limits,...meta()};}
  function start(B,looks){return save(calc(parse(B,need),looks));}
  function refresh(o,looks){const v=get(o);return save(calc(v.brief,looks,v));}
  function frame(o,n){
    const {Edit}=getTools(),v=get(o);
    need(int(n,0,v.plan.outputFrames-1),'choose an integer output frame within the original edit');
    const r=Edit.sample(v.plan,[n]).rows[0],slot=v.sources[r.source],f=slot.clock.firstFrame+Math.round(r.sourceFrame);
    need(Math.abs(r.sourceFrame-Math.round(r.sourceFrame))<=1e-8,'not a native integer frame');
    return {state:slot.state==='source_bound'?'mapped_scoped_proxy_witness':'mapped_unbound_address',sourceId:r.source,
      clip:r.segment,sourceFrame:f,atFrame:n,globalFrame:v.brief.globalStartFrame+n,proxySeal:slot.proxy?.seal??null,
      cutBefore:v.cuts.find(c=>c.atFrame===n)?.id??null,limits,...meta()};
  }
  function option(raw,keys){return fields(data(raw,need),keys,[],need,'options');}
  function handoff(o,raw={}){
    const v=get(o),{island=null}=option(raw,['island']),a=seal(v,island);
    return a?{state:'ready_for_proxy_review_edit',artifact:structuredClone(a),...meta()}:
      {state:'blocked',reason:'full_edit_has_unbound_clips_choose_a_ready_island_or_refresh_sources',...meta()};
  }
  function finishPlan(o,raw){
    const {P}=getTools(),v=get(o),{island=null,revision,transfer}=option(raw,['island','revision','transfer']);
    need(P?.plan&&id(revision)&&['rec709','srgb'].includes(transfer),'provide explicit Review Press revision and SDR transfer');
    const p=prepared(v,island);
    if(!p)return {state:'blocked',reason:'the full edit still has unbound clips',...meta()};
    const rate=v.brief.rate.num+'/'+v.brief.rate.den,frames=p.end-p.start,
      reason=reviewPressPlanningBlock(rate,frames,p.clips.length,Object.keys(p.sourceProofs).length);
    if(reason)return {state:'blocked',reason,reviewWindow:{rate,frames,globalStartFrame:p.turnoverSpec.globalStartFrame,
      globalEndFrame:p.turnoverSpec.globalStartFrame+frames},editableHandoffAvailable:true,requiredSeparateMedia:true,proxyIsNotSourceMedia:true,
      next:'Keep the exact placeholder with reviewRelay.handoff. Only a separate explicitly authored supported cut can get a Review Press plan; no padding or stretching.',...meta()};
    const b={format:'auteur.review-press/1',revision,rate,transfer,turnover:p.turnoverSpec},review=P.plan(b);
    return {state:'draft_requires_actual_picture_and_sound',relaySha256:seal(v,island).sha256,reviewPress:review,
      reviewPressInput:b,requiredSeparateMedia:true,proxyIsNotSourceMedia:true,limits,...meta()};
  }
  function wirePage(o,raw={}){
    const v=get(o),{island=null,offset=0,length=1536}=option(raw,['island','offset','length']),a=seal(v,island);
    if(!a)return {state:'blocked',reason:'full_edit_has_unbound_clips',...meta()};
    const buffer=Buffer.from(canonical(a),'utf8');
    need(int(offset,0,buffer.length)&&int(length,1,4096),'invalid wire page bounds');
    const fragment=buffer.subarray(offset,offset+length),next=offset+fragment.length;
    return {state:'encoded',offset,next:next<buffer.length?next:null,total:buffer.length,sha256:sha(buffer),base64:fragment.toString('base64'),...meta()};
  }
  function check(brief,looks,artifact){
    const v=calc(parse(brief,need),looks),a=data(artifact,need);
    if(!a||a.format!==packet||!(a.island===null||v.islands.some(x=>x.id===a.island)))
      return {state:'blocked',reason:'no_matching_current_edit_scope',...meta()};
    const p=seal(v,a.island);
    return p&&p.sha256===a.sha256&&canonical(p)===canonical(a)?{state:'checked',sha256:p.sha256,...meta()}:
      {state:'blocked',reason:p?'artifact_does_not_match_current_exact_recipe':'no_matching_current_edit_scope',...meta()};
  }
  return {globals:{reviewRelay:{schema,start,refresh,frame,handoff,finishPlan,wirePage,check}}};
}
