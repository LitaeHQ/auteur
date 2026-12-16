// Ordered saved public surveys, not current game state or environmental geometry.
import {isProxy} from 'node:util/types';
import {createHash} from 'node:crypto';

const tags=['world survey','scene memory','coverage','loaded entities','identity','scope','read-only','offline'];
export const api=[{
  name:'surveyAtlas.build',
  sig:'surveyAtlas.build([worldSurvey,...])',
  returns:'{state,receivedAt,counts,duplicatePayloads,executed:false,visualConfirmed:null}',
  required:['state','receivedAt','counts','executed','visualConfirmed'],
  tags,
  summary:'Offline: index 1–12 ordered saved world.survey pages from one known session/build/runtime. Recompute identities and coverage bookkeeping rather than trusting list-derived joins. Quarantine handle changes and ledger aliases; unledgered sightings remain unlinked. This is supplied history, not a new game observation. See docs/survey-atlas.md.',
  example:'const atlas=surveyAtlas.build(savedSurveys); return atlas',
},{
  name:'surveyAtlas.area',
  sig:'surveyAtlas.area(original,[{id,pos,kinds?},...],{asOfMs?,ttlMs?}={})',
  returns:'{state,asOfMs,ttlMs,counts,rows,absenceProven:false,executed:false}',
  required:['state','asOfMs','ttlMs','rows','absenceProven','executed'],
  tags,
  summary:'Characterize the latest nominal 3D survey footprint at explicit points and kinds: reported complete within the sample, partial, aged, or unvisited. Never infer absence, clearance, readiness or present reality.',
  example:'const a=surveyAtlas.build(saved);return surveyAtlas.area(a,[{id:"entry",pos:[20,10,3],kinds:["object","vehicle"]}])',
},{
  name:'surveyAtlas.find',
  sig:'surveyAtlas.find(original,{near?,radiusM?,kind?,model?,id?,owner?,asOfMs?,ttlMs?,includeHistorical?,includeAmbiguous?,limit?}={})',
  returns:'{state,rows,omitted,withheld,absenceProven:false,executed:false}',
  required:['state','rows','omitted','withheld','absenceProven','executed'],
  tags,
  summary:'Find sampled entity positions with explicit identity and time conditions. Same handle/model alone is not treated as persistent identity. Withhold conflicted identities or old positions unless requested. Off-page samples do not imply removal; re-inspect any selected entity before acting.',
  example:'const a=surveyAtlas.build(saved);return surveyAtlas.find(a,{near:[20,10,3],radiusM:12,kind:"object"})',
},{
  name:'surveyAtlas.plan',
  sig:'surveyAtlas.plan(original,{points,centers,radius,asOfMs?,ttlMs?,maxSurveys?,limit?})',
  returns:'{state,suggested,remaining,absenceProven:false,executed:false}',
  required:['state','suggested','remaining','absenceProven','executed'],
  tags,
  summary:'Propose a short bounded list of read-only survey centers for stale/partial/unvisited point-kind combinations, choosing among user-supplied centers only. These are sample requests, not path or clearance plans and do not guarantee the loaded pool will cover anything.',
  example:'const a=surveyAtlas.build(saved);return surveyAtlas.plan(a,{points,centers,radius:20})',
}];

const meta=()=>({source:'supplied-world-survey-history',liveConfirmed:null,visualConfirmed:null,absenceProven:false,executed:false});
const kinds=['ped','object','vehicle'];
const kindGroups={all:kinds,peds:['ped'],objects:['object'],vehicles:['vehicle']};
const groups=Object.keys(kindGroups);
const plural={ped:'peds',object:'objects',vehicle:'vehicles'};
const owners=['auteur','user','ambient'];
const sources=['ledger','seats','nearby','pedPool','vehiclePool','objectPool'];
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const name=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const handle=x=>typeof x==='string'&&/^0x[\dA-F]{1,16}:0x[\dA-F]{1,16}$/.test(x)&&x!=='0x0:0x0';
const hash=x=>typeof x==='string'&&/^0x[\dA-F]{1,16}$/.test(x)&&x!=='0x0';
const ledger=x=>typeof x==='string'&&/^[a-z]{1,12}:\d{1,20}$/.test(x);
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const rnd=x=>Number(x.toFixed(5));
function rec(raw,keys,n,need,name) {
  need(raw!==null&&typeof raw==='object'&&!isProxy(raw)&&!Array.isArray(raw),'use a JSON '+name+' record');
  const p=Object.getPrototypeOf(raw);
  need(!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),
    'use plain objects for '+name);
  const a=Object.create(null),ks=Reflect.ownKeys(raw);
  need(ks.length<=n,'too many '+name+' fields');
  for(const k of ks){
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(typeof k==='string'&&keys.includes(k)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' field');
    a[k]=d.value;
  }
  return a;
}
function list(raw,min,max,need,name) {
  need(!isProxy(raw)&&Array.isArray(raw)&&int(raw.length,min,max),'invalid '+name+' length');
  const ks=Reflect.ownKeys(raw);
  need(ks.pop()==='length'&&ks.length===raw.length,'use dense '+name+' arrays');
  return ks.map((k,i)=>{
    const d=Object.getOwnPropertyDescriptor(raw,k);
    need(k===String(i)&&d.enumerable&&Object.hasOwn(d,'value'),'unexpected '+name+' element');
    return d.value;
  });
}
function vec(x,need,where) {
  const pos=list(x,3,3,need,where);need(pos.every(v=>num(v,-1e7,1e7)),'invalid '+where);return pos;
}
function entity(raw,need){
  const n=rec(raw,['handle','kind','model','pos','id','owner','headingDeg','speedKmh','attached','inAir','dead','isPlayer',
    'vehicle','driver','distanceM','localM','catalogueLabel','nearestShown'],20,need,'survey row');
  need(handle(n.handle)&&kinds.includes(n.kind)&&(n.model===null||hash(n.model))&&(n.id===undefined||ledger(n.id))&&
      (n.owner===undefined||owners.includes(n.owner)), 'invalid surveyed identity or kind');
  return {handle:n.handle,kind:n.kind,model:n.model,pos:vec(n.pos,need,'survey position'),id:n.id??null,owner:n.owner??null};
}
function sample(raw,need){
  const a=rec(raw,['schema','source','query','coverage','me','nearby','links','note'],8,need,'survey');
  need(a.schema==='auteur.survey/1','need auteur.survey/1 pages, not an extracted row list');
  const s=rec(a.source,['op','runtime','session','build','receivedAtMs'],5,need,'source');
  need(s.op==='world.discover'&&['simulator','game'].includes(s.runtime)&&typeof s.session==='string'&&/^[\da-f]{32}$/.test(s.session)&&
    int(s.build,1,1e9)&&int(s.receivedAtMs,0,Number.MAX_SAFE_INTEGER-1_000_000),'unusable survey session/build/clock provenance');
  const q=rec(a.query,['center','radius','requestedRadius','kinds','limit'],5,need,'query');
  need(num(q.radius,1,200)&&num(q.requestedRadius,1,200)&&groups.includes(q.kinds)&&int(q.limit,1,12),'invalid survey query');
  const c=rec(a.coverage,['engineComplete','complete','counts','discarded','omitted','sources','unavailable','clamped','engineTruncated','nearbyListsCapped'],
    10,need,'coverage');
  need(['engineComplete','complete','clamped','engineTruncated','nearbyListsCapped'].every(k=>typeof c[k]==='boolean')&&
    int(c.discarded,0,36)&&int(c.omitted,0,36),'invalid or missing coverage flags');
  const claimedSources=list(c.sources,0,6,need,'coverage sources'),unavailable=list(c.unavailable,0,6,need,'unavailable sources');
  need([...claimedSources,...unavailable].every(x=>sources.includes(x))&&new Set(claimedSources).size===claimedSources.length&&
    new Set(unavailable).size===unavailable.length,'unknown or repeated scope source');
  const me=entity(a.me,need),nearby=list(a.nearby,0,q.limit,need,'nearby').map(x=>entity(x,need)),all=[me,...nearby];
  const covered=kindGroups[q.kinds];
  need(me.kind==='ped'&&new Set(all.map(x=>x.handle)).size===all.length&&nearby.every(x=>covered.includes(x.kind)),
    'invalid survey player, duplicates or kinds');
  const f=rec(c.counts,covered.map(x=>plural[x]),3,need,'coverage counts'),center=vec(q.center,need,'query center');
  let fullCounts=true,missing=0;
  for(const k of covered){
    const counts=rec(f[plural[k]],['found','received','shown'],3,need,'count bucket');
    const {found,received,shown}=counts,reported=nearby.filter(a=>a.kind===k).length;
    need(shown===reported&&int(received,shown,q.limit)&&(found===null||int(found,received,1e7)),'coverage counts contradict listed rows');
    if(found===null||found!==received||received!==shown)fullCounts=false;
    missing+=received-shown;
  }
  need(missing===c.discarded+c.omitted,'coverage bookkeeping contradicts omitted/discarded rows');
  const reasons=[];
  if(!c.complete||!c.engineComplete)reasons.push('reported_incomplete');
  if(c.engineTruncated||c.nearbyListsCapped||c.clamped)reasons.push('engine_limited');
  if(!fullCounts||missing>0)reasons.push('list_limited');
  if(unavailable.length||!claimedSources.length)reasons.push('source_scope_limited');
  if(Math.abs(q.radius-q.requestedRadius)>1e-8||nearby.some(n=>dist(n.pos,center)>q.radius+.01))reasons.push('query_scope_mismatch');
  // Signature signals an identical supplied payload, not a replay verdict or an independent capture claim.
  const signature=createHash('sha256').update(JSON.stringify([center,q.radius,q.kinds,q.limit,
    reasons,[...claimedSources].sort(),[...unavailable].sort(),all.slice().sort((x,y)=>x.handle.localeCompare(y.handle))])).digest('hex');
  return {runtime:s.runtime,session:s.session,build:s.build,ms:s.receivedAtMs,center,radius:q.radius,covered,reasons,all,signature};
}
function stamp(page){return {receivedAtMs:page.ms,sampleLimit:page.reasons.length?'partial':'reported_complete_within_loaded_scope',
  ...(page.reasons.length?{reasons:[...page.reasons]}:{})};}
function applies(pg,pos,kind){return pg.covered.includes(kind)&&dist(pos,pg.center)<=pg.radius+1e-8;}
function footprint(index,pos,kind,clock){
  for(let i=index.pages.length-1;i>=0;i--){
    const pg=index.pages[i];
    if(!applies(pg,pos,kind))continue;
    return {kind,status:clock.asOfMs-pg.ms>clock.ttlMs?'aged':pg.reasons.length?'sampled_partial':'sampled_reported_complete',...stamp(pg)};
  }
  return {kind,status:'not_sampled'};
}
function clock(index,q,need) {
  const {asOfMs=index.latest,ttlMs=3000}=q;
  need(int(asOfMs,index.latest,Number.MAX_SAFE_INTEGER)&&int(ttlMs,1,300000),'use asOfMs at/after the last supplied page and ttlMs 1–300000');
  return {asOfMs,ttlMs};
}
function points(raw,need){
  const ids=new Set();
  return list(raw,1,8,need,'points').map(v=>{
    const a=rec(v,['id','pos','kinds'],3,need,'point');
    need(name(a.id)&&!ids.has(a.id),'use distinct point IDs');ids.add(a.id);
    const ks=a.kinds===undefined?[...kinds]:list(a.kinds,1,3,need,'requested kinds');
    need(new Set(ks).size===ks.length&&ks.every(k=>kinds.includes(k)),'invalid or duplicate point kinds');
    return {id:a.id,pos:vec(a.pos,need,'point position'),kinds:ks};
  });
}
function states(){return {sampled_reported_complete:0,sampled_partial:0,aged:0,not_sampled:0};}
function index(pages) {
  const byHandle=new Map(),byId=new Map(),seen=new Map(),repeated=[];
  for(const [i,p] of pages.entries()){
    if(seen.has(p.signature))repeated.push({receivedAtMs:p.ms,samePayloadAsMs:seen.get(p.signature)});
    else seen.set(p.signature,p.ms);
    for(const n of p.all){
      const o={...n,ms:p.ms,page:i};
      if(!byHandle.has(n.handle))byHandle.set(n.handle,[]);
      byHandle.get(n.handle).push(o);
      if(!n.id)continue;
      if(!byId.has(n.id))byId.set(n.id,new Set());
      byId.get(n.id).add(n.handle);
    }
  }
  const tracks=[];
  for(const [h,rows] of byHandle){
    const mode=k=>new Set(rows.map(x=>x[k]).filter(x=>x!==null));
    const conflicts=[];
    if(mode('kind').size>1||mode('model').size>1||mode('id').size>1)conflicts.push('handle_identity_changed');
    if(rows.some(r=>r.id&&byId.get(r.id).size>1))conflicts.push('ledger_alias');
    const last=rows.at(-1),keyed=last.id&&last.model?rows.filter(q=>q.id===last.id&&q.kind===last.kind&&q.model===last.model):[];
    const distinct=new Set(keyed.map(q=>pages[q.page].signature)).size;
    const identity=conflicts.length?'ambiguous':distinct>=2?'repeated_ledger_handle':distinct===1?'single_ledger_sighting':'unlinked_handle';
    tracks.push({h,last,keyed:distinct,firstKeyed:keyed[0]?.ms??null,identity,conflicts});
  }
  return {pages,tracks,repeated,latest:pages.at(-1).ms};
}
function areaRows(i,p,C){
  return p.map(q=>({id:q.id,pos:[...q.pos],scope:q.kinds.map(k=>footprint(i,q.pos,k,C))}));
}

export function install({GtaError,E,s}) {
  const need=(x,msg)=>{if(!x)throw new GtaError('surveyAtlas: '+msg);};
  const originals=new WeakMap(),session=()=>E?.als?.getStore?.()??s;
  function build(raw){
    const pages=list(raw,1,12,need,'surveys').map(v=>sample(v,need)),p0=pages[0];
    need(pages.every((p,i)=>p.build===p0.build&&p.runtime===p0.runtime&&p.session===p0.session&&(!i||p.ms>pages[i-1].ms)),
      'supply strictly ordered pages from one known session, build and runtime');
    const i=index(pages),counts={pages:pages.length,completePages:pages.filter(q=>!q.reasons.length).length,
      repeatedLedger:i.tracks.filter(t=>t.identity==='repeated_ledger_handle').length,
      unlinkedHandles:i.tracks.filter(t=>t.identity==='unlinked_handle').length,
      ambiguousHandles:i.tracks.filter(t=>t.identity==='ambiguous').length,
      singleLedger:i.tracks.filter(t=>t.identity==='single_ledger_sighting').length};
    const report={...meta(),state:'indexed',reportedRuntime:p0.runtime,reportedBuild:p0.build,
      receivedAt:[p0.ms,i.latest],counts,duplicatePayloads:i.repeated.map(q=>({...q}))};
    originals.set(report,{...i,session:session()});return report;
  }
  function model(p){
    const i=p&&originals.get(p);
    need(i&&i.session===session(),'use the original atlas from this script');return i;
  }
  function area(p,raw,options={}){
    const i=model(p),q=rec(options,['asOfMs','ttlMs'],2,need,'area option'),C=clock(i,q,need),
      rows=areaRows(i,points(raw,need),C),counts=states();
    for(const row of rows)for(const kind of row.scope)counts[kind.status]++;
    return {...meta(),state:'described',...C,counts,rows};
  }
  function find(p,options={}){
    const i=model(p),q=rec(options,['near','radiusM','kind','model','id','owner','asOfMs','ttlMs','includeHistorical','includeAmbiguous','limit'],11,need,'find option'),
      C=clock(i,q,need),{kind,model:idModel,id,owner,limit=8,includeHistorical=false,includeAmbiguous=false}=q;
    need((kind===undefined||kinds.includes(kind))&&(idModel===undefined||hash(idModel))&&(id===undefined||ledger(id))&&
      (owner===undefined||owners.includes(owner))&&
      int(limit,1,12)&&typeof includeHistorical==='boolean'&&typeof includeAmbiguous==='boolean','invalid find filter');
    const near=q.near===undefined?null:vec(q.near,need,'find origin'),radius=q.radiusM??Infinity;
    need(q.radiusM===undefined||near&&num(radius,0,1e6),'radiusM needs a find origin and bounded nonnegative radius');
    const rows=[],withheld={ambiguous:0,historical:0};
    for(const t of i.tracks){
      const a=t.last,m=near?dist(near,a.pos):null;
      if(kind&&kind!==a.kind||idModel&&idModel!==a.model||id&&id!==a.id||owner&&owner!==a.owner||m!==null&&m>radius)continue;
      const later=i.pages.slice(a.page+1).reverse().find(p=>applies(p,a.pos,a.kind));
      const aged=C.asOfMs-a.ms>C.ttlMs;
      if(t.conflicts.length&&!includeAmbiguous){withheld.ambiguous++;continue;}
      if((aged||later)&&!includeHistorical){withheld.historical++;continue;}
      rows.push({handle:a.handle,id:a.id,kind:a.kind,model:a.model,owner:a.owner,position:[...a.pos],seenAtMs:a.ms,
        identity:t.identity,state:later?'not_resampled_in_later_scope':aged?'aged_sighting':'sampled_position',
        aged,ledgerSightings:t.keyed,firstLedgerSightingMs:t.firstKeyed,laterScope:later?stamp(later):null,
        ...(m===null?{}:{distanceM:rnd(m)}),...(t.conflicts.length?{conflicts:[...t.conflicts]}:{})});
    }
    rows.sort((a,b)=>(a.distanceM??0)-(b.distanceM??0)||b.seenAtMs-a.seenAtMs||a.handle.localeCompare(b.handle));
    return {...meta(),state:'listed',...C,rows:rows.slice(0,limit),omitted:Math.max(0,rows.length-limit),withheld,reinspectRequired:true};
  }
  function plan(p,raw){
    const i=model(p),q=rec(raw,['points','centers','radius','limit','maxSurveys','ttlMs','asOfMs'],7,need,'planning option'),
      C=clock(i,q,need),{radius,limit=8,maxSurveys=3}=q,requested=points(q.points,need),ids=new Set();
    need(num(radius,1,200)&&int(limit,1,12)&&int(maxSurveys,1,6),'invalid proposed radius, page limit or survey budget');
    const centers=list(q.centers,1,18,need,'candidate centers').map(v=>{
      const a=rec(v,['id','pos'],2,need,'survey center');
      need(name(a.id)&&!ids.has(a.id),'use distinct center IDs');ids.add(a.id);
      return {id:a.id,pos:vec(a.pos,need,'candidate center')};
    });
    let missing=areaRows(i,requested,C).flatMap(a=>a.scope.filter(k=>k.status!=='sampled_reported_complete')
      .map(k=>({point:a.id,pos:a.pos,kind:k.kind,reason:k.status})));
    const unmet=missing.length,chosen=[],visited=new Set();
    for(let n=0;n<maxSurveys&&missing.length;n++){
      const candidates=centers.filter(c=>!visited.has(c.id)).map(c=>{
        const entries=missing.map(m=>({m,d:dist(c.pos,m.pos)})).filter(a=>a.d<=radius+1e-8);
        return {...c,score:entries.length,distance:entries.reduce((k,a)=>k+a.d,0),entries:entries.map(q=>q.m)};
      }).filter(c=>c.score).sort((a,b)=>b.score-a.score||a.distance-b.distance||a.id.localeCompare(b.id));
      const best=candidates[0];if(!best)break;
      visited.add(best.id);
      const ks=[...new Set(best.entries.map(q=>q.kind))];
      chosen.push({centerId:best.id,query:{center:[...best.pos],radius,limit,kinds:ks.length===1?plural[ks[0]]:'all'},
        addresses:best.entries.map(({point,kind,reason})=>({point,kind,reason}))});
      const rm=new Set(best.entries);missing=missing.filter(x=>!rm.has(x));
    }
    return {...meta(),state:!unmet?'already_sampled':!chosen.length?'uncovered':missing.length?'partial_plan':'planned',
      ...C,suggested:chosen,remaining:missing.map(({point,kind,reason})=>({point,kind,reason})),nominalOnly:true};
  }
  return {globals:{surveyAtlas:{build,area,find,plan}}};
}
