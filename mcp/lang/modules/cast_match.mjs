// Plan a cast from supplied survey rows; never resolves handles or changes an entity.
import {axesFromRotation,toLocal} from './spatial.mjs';

const ex=`const spec={
  roles:{
    driver:{kind:"ped",near:[-3,2,1],radiusM:3},
    car:{kind:"vehicle",near:[-3,2,1],radiusM:3,models:["0xF"]},
    courier:{kind:"ped",near:[-2,1,1],radiusM:3},
  },
  relations:[{kind:"driver",roles:["driver","car"]},{kind:"distance",roles:["car","courier"],rangeM:[.5,4]}],
};`;
const tags=['cast roles','match marks','spatial casting','scene cast','identity','assign roles','world survey','driver witness'];
export const api=[{
  name:'castMatch.suggest',tags,
  sig:'castMatch.suggest(survey,{roles,relations=[],tieGap=0.1,visitBudget=90000})',
  returns:'{state:"candidate"|"ambiguous"|"provisional"|"blocked"|"inconclusive"|"budget",source:"provided",executed:false,search,options,proposed?,visualConfirmed:null}',
  required:['state','executed','search','options','visualConfirmed'],
  summary:'Offline. Assign distinct surveyed candidates to 1–6 authored roles together, under model, ledger owner and allowed mark constraints plus pairwise distance, local offset or corroborated driver. Distinguish near ties, missing evidence and limited survey coverage. Never resolves or owns the chosen handles. See docs/cast-match.md.',
  example:ex+'\nconst snapshot=await world.survey(); return castMatch.suggest(snapshot,spec)',
},{
  name:'castMatch.review',tags,
  sig:'castMatch.review(proposal,after,{maxAgeMs=5000}={})',
  returns:'{state:"consistent"|"contradicted"|"inconclusive",source:"provided",executed:false,roles,relations,visualConfirmed:null}',
  required:['state','executed','roles','relations','visualConfirmed'],
  summary:'Offline. Review original candidate/provisional cast proposal against a second supplied world survey from the same reported session, build and strictly later receipt time. Require exact retained handle, model and ledger ID; recheck conditions and ambiguity without recasting. Missing rows do not imply deletion. Does not grant runtime identity, permission or a visual verdict.',
  example:ex+'\nconst a=await world.survey(); const p=castMatch.suggest(a,spec); return castMatch.review(p,await world.survey())',
}];

const eps=1e-8, maxCoord=1e7, kinds=['ped','vehicle','object'], owners=['auteur','user','ambient'];
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const hash=x=>typeof x==='string'&&/^0x[\dA-F]{1,16}$/.test(x)&&BigInt(x)!==0n?BigInt(x).toString(16):null;
const hand=x=>typeof x==='string'&&/^0x[\dA-F]{1,16}:0x[\dA-F]{1,16}$/.test(x)?
  x.split(':').map(n=>BigInt(n).toString(16)).join(':'):null;
const link=x=>{const key=hand(x);return key==='0:0'?null:key;};
const led=x=>typeof x==='string'&&/^[a-z]{1,12}:\d{1,20}$/.test(x)?
  x.split(':').map((p,i)=>i?BigInt(p).toString():p).join(':'):null;
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const turn=(a,b)=>Math.abs((a-b+540)%360-180);
const round=v=>Math.round(v*1e6)/1e6||0;
const scope=()=>({source:'provided',executed:false,currentIdentityVerified:false,visualConfirmed:null});
const limits=()=>[
  'Ranking uses only supplied loaded-survey rows, poses and query reports; it is not permission, runtime identity or ownership.',
  'A missing row is not absence. Ambient entities without ledger IDs cannot receive a consistent review.',
  'No visibility, reachability, actual performance, full-seat information or mutation was observed.',
];

export function install({globals,GtaError}) {
  const proposals=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('cast match: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function compile(input) {
    fields(input,['roles','relations','tieGap','visitBudget'],'spec');
    const {roles,relations=[],tieGap=.1,visitBudget=90000}=input;
    need(obj(roles)&&Object.keys(roles).length>=1&&Object.keys(roles).length<=6&&Object.keys(roles).every(label),'need 1–6 named cast roles');
    need(number(tieGap,0,2)&&Number.isSafeInteger(visitBudget)&&number(visitBudget,1,200000),'invalid tie gap or search budget');
    const roleDefs={};
    for(const [id,r] of Object.entries(roles)) {
      fields(r,['kind','near','radiusM','owners','models','ledgerId','requiresLedger','aliveOnly','heading'],'role '+id);
      const {kind,near,radiusM,owners:allowed=['auteur'],models,ledgerId,requiresLedger=true,aliveOnly=kind==='ped',heading}=r;
      need(kinds.includes(kind)&&vector(near,maxCoord)&&number(radiusM,.05,60),'role needs an entity kind, world mark and radius');
      need(Array.isArray(allowed)&&allowed.length>=1&&[...allowed].every(v=>owners.includes(v))&&new Set(allowed).size===allowed.length,
        'owners need a distinct list from auteur/user/ambient');
      need(models===undefined||Array.isArray(models)&&models.length>=1&&models.length<=8&&[...models].every(hash)
        &&new Set(models.map(hash)).size===models.length,'models need 1–8 distinct exact nonzero hashes');
      need(ledgerId===undefined||!!led(ledgerId),'invalid exact ledger ID');
      need(typeof requiresLedger==='boolean'&&typeof aliveOnly==='boolean'&&(kind==='ped'||!aliveOnly),'invalid ledger or ped-alive option');
      if(heading!==undefined) {
        fields(heading,['deg','tolDeg'],'heading');
        need(number(heading.deg,0,360)&&number(heading.tolDeg,1,180),'invalid expected heading or tolerance');
      }
      roleDefs[id]={kind,near:[...near],radiusM,owners:[...allowed],models:models?.map(hash)??null,
        ledgerId:ledgerId===undefined?null:led(ledgerId),requiresLedger,aliveOnly,heading:heading?{...heading}:null};
    }
    need(Array.isArray(relations)&&relations.length<=10,'maximum 10 pair relations');
    const pairDefs=[...relations].map((r,i)=>{
      const keys={distance:['rangeM'],offset:['offsetM','tolM'],driver:[]}, kind=r?.kind;
      need(typeof kind==='string'&&Object.hasOwn(keys,kind),'relation kind must be distance, offset or driver');
      fields(r,['kind','roles',...keys[kind]],'relation '+i);
      need(Array.isArray(r.roles)&&r.roles.length===2&&[...r.roles].every(id=>Object.hasOwn(roleDefs,id))
        &&r.roles[0]!==r.roles[1],'each relation needs two distinct cast roles');
      const [a,b]=r.roles;
      if(kind==='driver') need(roleDefs[a].kind==='ped'&&roleDefs[b].kind==='vehicle','driver relation must be [ped role, vehicle role]');
      if(kind==='distance') need(Array.isArray(r.rangeM)&&r.rangeM.length===2&&[...r.rangeM].every(x=>number(x,0,120))
        &&r.rangeM[1]>=r.rangeM[0],'invalid pair distance band');
      if(kind==='offset') need(vector(r.offsetM,60)&&number(r.tolM,.01,20),'invalid local offset or tolerance');
      return {kind,a,b,index:i,...(kind==='distance'?{range:[...r.rangeM]}:kind==='offset'?{offset:[...r.offsetM],tol:r.tolM}:{})};
    });
    return {roles:roleDefs,relations:pairDefs,tieGap,visitBudget};
  }

  function index(snapshot,spec) {
    // Reuse the canonical survey validation and do not consume its cached links.
    globals.world.select(snapshot);
    const all=[snapshot.me,...snapshot.nearby];
    const by=new Map(), idCounts=new Map(), driverRows=new Map();
    for(const row of all) {
      const key=hand(row.handle), id=led(row.id), model=hash(row.model);
      need(key&&key!=='0:0'&&!by.has(key),'ambiguous numeric handles in supplied survey');
      const node={key,id,kind:row.kind,model,modelLabel:model?row.model:null,handle:row.handle,
        ledgerLabel:id?row.id:null,owner:owners.includes(row.owner)?row.owner:null,
        heading:row.headingDeg??null,pos:[...row.pos],player:row===snapshot.me||row.isPlayer===true,
        dead:typeof row.dead==='boolean'?row.dead:null,vehicle:link(row.vehicle),driver:link(row.driver)};
      by.set(key,node);
      if(id) idCounts.set(id,(idCounts.get(id)??0)+1);
      if(node.driver) driverRows.set(node.driver,(driverRows.get(node.driver)??0)+1);
    }
    for(const n of by.values()) n.clashingLedger=n.id!==null&&idCounts.get(n.id)>1;

    const fullArea={};
    const query=snapshot.query, c=snapshot.coverage;
    for(const [id,r] of Object.entries(spec.roles)) {
      const field=r.kind+'s', count=c?.counts?.[field];
      const shown=[...by.values()].filter(n=>n.key!==hand(snapshot.me.handle)&&n.kind===r.kind).length;
      const report=c?.complete===true&&c.engineComplete===true&&c.discarded===0&&c.omitted===0&&
        count?.found===shown&&count?.received===shown&&count?.shown===shown;
      const area=vector(query?.center,maxCoord)&&number(query?.radius,1,200)&&
        (query.kinds==='all'||query.kinds===field)&&dist(query.center,r.near)+r.radiusM<=query.radius+eps;
      fullArea[id]=!!(report&&area);
    }
    const s=snapshot.source;
    return {by,driverRows,fullArea,scope:{runtime:s.runtime,session:s.session,build:s.build,receivedAtMs:s.receivedAtMs}};
  }

  function role(r,n) {
    const bad=[],unknown=[];
    const d=dist(r.near,n.pos);
    if(n.player) bad.push('player-excluded');
    if(r.kind!==n.kind) bad.push('kind');
    if(d>r.radiusM+eps) bad.push('outside-mark');
    if(n.owner===null) unknown.push('owner-unreported');
    else if(!r.owners.includes(n.owner)) bad.push('owner');
    if(n.model===null) unknown.push('model-unreported');
    else if(r.models&&!r.models.includes(n.model)) bad.push('model');
    if(n.clashingLedger) unknown.push('ledger-aliased');
    if(r.requiresLedger||r.ledgerId!==null) {
      if(n.id===null) unknown.push('ledger-unreported');
      else if(r.ledgerId&&n.id!==r.ledgerId) bad.push('ledger');
    }
    if(r.aliveOnly) {
      if(n.dead===null) unknown.push('life-unreported');
      else if(n.dead) bad.push('dead');
    }
    let headingError=null;
    if(r.heading) {
      if(n.heading===null) unknown.push('heading-unreported');
      else {
        headingError=turn(n.heading,r.heading.deg);
        if(headingError>r.heading.tolDeg+eps) bad.push('heading');
      }
    }
    return {bad,unknown,d,headingError,
      cost:d/r.radiusM+(headingError===null?0:.25*headingError/r.heading.tolDeg)};
  }

  function pair(r,a,b,index) {
    if(r.kind==='driver') {
      if((a.vehicle&&a.vehicle!==b.key)||(b.driver&&b.driver!==a.key)||(index.driverRows.get(a.key)??0)>1)
        return {state:'contradicts',reason:'driver-reports-conflict'};
      if(a.vehicle===b.key&&b.driver===a.key) return {state:'supports',reason:'two-driver-reports'};
      return {state:'unknown',reason:'driver-not-corroborated'};
    }
    if(r.kind==='distance') {
      const d=dist(a.pos,b.pos);
      return {state:d>=r.range[0]-eps&&d<=r.range[1]+eps?'supports':'contradicts',distanceM:round(d)};
    }
    if(a.heading===null) return {state:'unknown',reason:'reference-heading-unreported'};
    const offset=toLocal({pos:a.pos,...axesFromRotation([0,0,a.heading])},b.pos);
    const d=dist(offset,r.offset);
    return {state:d<=r.tol+eps?'supports':'contradicts',errorM:round(d),localM:offset.map(round)};
  }

  function candidate(n,m) {
    return {handle:n.handle,kind:n.kind,model:n.modelLabel,ledgerId:n.ledgerLabel,owner:n.owner,
      markErrorM:round(m.d),headingErrorDeg:m.headingError===null?null:round(m.headingError)};
  }

  function solve(data,spec) {
    const ids=Object.keys(spec.roles), options={}, search={visited:0,prunedByScore:0,definiteSolutions:0,
      possibleSolutions:0,completed:true,competitiveUnknown:false};
    const domains=Object.fromEntries(ids.map(id=>{
      const rows=[...data.by.values()].map(n=>({n,m:role(spec.roles[id],n)})).filter(({m})=>!m.bad.length)
        .sort((a,b)=>a.m.cost-b.m.cost||a.n.key.localeCompare(b.n.key));
      options[id]={shown:rows.length,withMissingFacts:rows.filter(x=>x.m.unknown.length).length,alternatives:[],covered:data.fullArea[id]};
      return [id,rows];
    }));
    const order=[...ids].sort((a,b)=>domains[a].length-domains[b].length);
    const remaining=Array(order.length+1).fill(0);
    for(let i=order.length-1;i>=0;i--) remaining[i]=remaining[i+1]+(domains[order[i]][0]?.m.cost??Infinity);
    const assignment={}, used=new Set(), marks=Object.fromEntries(ids.map(id=>[id,new Map()]));
    let best=null, cheapestUnknown=Infinity;
    function descend(depth,cost,unknown) {
      if(cost+remaining[depth]>(best?.cost??Infinity)+spec.tieGap+eps){search.prunedByScore++;return;}
      if(depth===order.length) {
        if(unknown){search.possibleSolutions++;cheapestUnknown=Math.min(cheapestUnknown,cost);return;}
        search.definiteSolutions++;
        if(!best||cost<best.cost) best={cost,rows:{...assignment}};
        for(const [id,x] of Object.entries(assignment)) {
          const earlier=marks[id].get(x.n.key);
          if(!earlier||cost<earlier.cost) marks[id].set(x.n.key,{cost,...x});
        }
        return;
      }
      const id=order[depth];
      for(const row of domains[id]) {
        if(!search.completed) break;
        if(search.visited>=spec.visitBudget){search.completed=false;break;}
        search.visited++;
        if(used.has(row.n.key)) continue;
        assignment[id]=row;used.add(row.n.key);
        let rejected=false, may=unknown||row.m.unknown.length>0;
        for(const r of spec.relations) {
          if((r.a!==id&&r.b!==id)||!assignment[r.a]||!assignment[r.b]) continue;
          const p=pair(r,assignment[r.a].n,assignment[r.b].n,data);
          if(p.state==='contradicts'){rejected=true;break;}
          may ||= p.state==='unknown';
        }
        if(!rejected) descend(depth+1,cost+row.m.cost,may);
        delete assignment[id];used.delete(row.n.key);
      }
    }
    descend(0,0,false);
    const covered=ids.every(id=>data.fullArea[id]);
    const base=state=>({...scope(),state,reportedRuntime:data.scope.runtime,search,options,coverageCompleteForMarks:covered,limits:limits()});
    if(!search.completed) return {report:base('budget'),best:null};
    if(!best) return {report:base(cheapestUnknown<Infinity||!covered?'inconclusive':'blocked'),best:null};
    search.competitiveUnknown=cheapestUnknown<=best.cost+spec.tieGap+eps;
    let ambiguous=false;
    for(const id of ids) {
      const near=[...marks[id].values()].filter(option=>option.cost<=best.cost+spec.tieGap+eps)
        .sort((a,b)=>a.cost-b.cost||a.n.key.localeCompare(b.n.key));
      ambiguous ||= near.length>1;
      options[id].alternativeCount=near.length;
      options[id].alternatives=near.slice(0,3).map(x=>({...candidate(x.n,x.m),totalCost:round(x.cost)}));
    }
    const state=ambiguous?'ambiguous':!covered||search.competitiveUnknown?'provisional':'candidate';
    const report={...base(state),cost:round(best.cost)};
    if(!ambiguous) report.proposed=Object.fromEntries(ids.map(id=>[id,candidate(best.rows[id].n,best.rows[id].m)]));
    return {report,best:ambiguous?null:best};
  }

  function suggest(snapshot,input) {
    const spec=compile(input), data=index(snapshot,spec), out=solve(data,spec);
    if(out.best) proposals.set(out.report,{spec,before:data.scope,rows:out.best.rows});
    return out.report;
  }

  function review(proposal,after,options={}) {
    const p=proposals.get(proposal);
    need(p,'use the original unique candidate or provisional proposal; do not bind ambiguous or incomplete searches');
    fields(options,['maxAgeMs'],'review options');
    const {maxAgeMs=5000}=options;
    need(Number.isSafeInteger(maxAgeMs)&&number(maxAgeMs,100,30000),'maxAgeMs must be 100–30000 ms');
    const current=index(after,p.spec), b=p.before, a=current.scope, roles={}, relations=[];
    const out=(state,extra)=>({...scope(),state,reportedRuntime:a.runtime,roles,relations,limits:limits(),...extra});
    if(typeof b.session!=='string'||!/^[a-f\d]{32}$/.test(b.session)||b.session!==a.session||b.runtime!==a.runtime||
      !['game','simulator'].includes(a.runtime)||!Number.isSafeInteger(b.build)||a.build!==b.build)
      return out('inconclusive',{reason:'different-or-unknown-reported-session'});
    if(!Number.isSafeInteger(b.receivedAtMs)||b.receivedAtMs<0||!Number.isSafeInteger(a.receivedAtMs)||
      a.receivedAtMs<=b.receivedAtMs||a.receivedAtMs-b.receivedAtMs>maxAgeMs)
      return out('inconclusive',{reason:'stale-or-unordered-survey'});
    const surviving={};
    for(const [id,x] of Object.entries(p.rows)) {
      const n=current.by.get(x.n.key);
      if(!n){roles[id]={state:'unknown',reason:'not-resampled'};continue;}
      const knownMismatch=n.kind!==x.n.kind||(n.model&&x.n.model&&n.model!==x.n.model)||(n.id&&x.n.id&&n.id!==x.n.id);
      if(knownMismatch){roles[id]={state:'contradicts',reason:'reported-identity-changed'};continue;}
      const r=role(p.spec.roles[id],n);
      if(r.bad.length){roles[id]={state:'contradicts',reason:r.bad[0]};continue;}
      if(!n.id||!x.n.id||n.clashingLedger||x.n.clashingLedger||!n.model||!x.n.model||r.unknown.length){
        roles[id]={state:'unknown',reason:r.unknown[0]??'missing-stable-identity'};continue;
      }
      roles[id]={state:'supports',...candidate(n,r)};
      surviving[id]=n;
    }
    for(const r of p.spec.relations) {
      const a=surviving[r.a], b=surviving[r.b];
      const result=a&&b?pair(r,a,b,current):{state:'unknown',reason:'unmatched-pair-member'};
      relations.push({kind:r.kind,roles:[r.a,r.b],...result});
    }
    const all=[...Object.values(roles),...relations];
    if(all.some(r=>r.state==='contradicts')) return out('contradicted',{reason:'counterexample-to-proposed-cast'});
    if(all.some(r=>r.state==='unknown')) return out('inconclusive',{reason:'cast-not-reconfirmed'});
    const next=solve(current,p.spec);
    const changed=next.best&&Object.keys(p.rows).some(id=>p.rows[id].n.key!==next.best.rows[id].n.key);
    if(next.report.state!=='candidate'||changed)
      return out('inconclusive',{reason:changed?'ranking-changed':'after-sample-not-unique',afterRank:next.report.state});
    return out('consistent',{elapsedMs:a.receivedAtMs-b.receivedAtMs});
  }
  return {globals:{castMatch:{suggest,review}}};
}
