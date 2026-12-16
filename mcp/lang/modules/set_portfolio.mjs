// Compare authored spatial packages and remeasure only supplied rows.
// No observation collection, game connection, build or visual claim.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {hex,modelKey} from '../../natives.mjs';
import {install as makeLocate} from './set_locate.mjs';
import {install as makeJourney} from './set_journey.mjs';
import {install as makeLayout} from './set_layout.mjs';
import {axesFromRotation,obbCorners} from './spatial.mjs';

const tags=['reusable set portfolio','scoped remeasurement','compare set variants','survey occupancy','exact handoff','offline'];
const demo='const box={min:[-.08,-.08,0],max:[.08,.08,.28]};const reference={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"ceramic",source:"model",box}},props:{west:{asset:"stock",anchor:"deck",offset:[-3,-2,0]},east:{asset:"stock",anchor:"deck",offset:[-1.6,-2,0]},north:{asset:"stock",anchor:"deck",offset:[-3,-1,0]},seal:{asset:"stock",anchor:"deck",offset:[-1.55,-.9,.2]}}};const extra={id:"extra",model:"other",box,pos:[8,8,0],yawDeg:0,scale:1};const survey={sample:"supplied",rows:[...Object.entries(reference.props).map(([id,q])=>({id,model:"ceramic",box,pos:q.offset,yawDeg:0,scale:1})),extra]};const layout={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"plinth",source:"model",box:{min:[-.2,-.25,0],max:[.2,.25,.8]}}},props:{stand:{asset:"stock",anchor:"deck",offset:[.3,1.8,0]}}};const author={layout,anchor:"deck"},space={floor:{min:[-4,-3],max:[4,3]},walls:{},fixedKeepOut:{}},travel={from:[-2,0],to:[2,0],envelope:{widthM:.5,lengthM:.5,heightM:1.75}};const b={location:{reference,brief:{anchor:"deck",fit:["west","east","north"],witness:["seal"]},survey},cases:{wide:{author,space,travel}}};';
export const api=[
  {name:'setPortfolio.plan',sig:'setPortfolio.plan({location,cases,policy?,witnessLimits?})',tags,
    returns:'{state:"compared"|"blocked"|"inconclusive",recommended,variants,scopes,reused,replayed,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Compare independently replayed SetJourney variants from one supplied motif survey. Retain all matching-model rows; elide unrelated occupancy only outside a case room plus its geometry clearance. Compare exact handoff/GLB checksums, route, repair and prefab policy.',
    example:demo+'return setPortfolio.plan(b);'},
  {name:'setPortfolio.stamp',sig:'setPortfolio.stamp(original,id)',tags,
    returns:'{id,sha256,priorSamples,source:"supplied-model",runtime:"blocked"}',
    summary:'Offline. Return the exact current revision digest and recorded supplied sample labels for one known occupant in an original comparison. This neither authenticates the row nor observes it anew.',
    example:demo+'const p=setPortfolio.plan(b);return setPortfolio.stamp(p,"extra");'},
  {name:'setPortfolio.remeasure',sig:'setPortfolio.remeasure(original,{batch,rows})',tags,
    returns:'{state:"compared"|"blocked"|"inconclusive",reused,replayed,deltas,accepted,variants,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Atomically verify known row digests and paired distinct supplied remeasurement stamps; revalidate the global motif and replay only cases whose certified scoped brief changed. Retains the exact old handoff and GLB for unchanged scopes. Supplied evidence is not live or authenticated.',
    example:demo+'const p=setPortfolio.plan(b);return setPortfolio.remeasure(p,{batch:"later",rows:[{id:"extra",expectSha256:setPortfolio.stamp(p,"extra").sha256,primary:{sample:"later-1",row:{...extra,pos:[7,7,0]}},witness:{sample:"later-2",row:{...extra,pos:[7.01,7,0]}}}]});'},
  {name:'setPortfolio.scope',sig:'setPortfolio.scope(original,caseId)',tags,
    returns:'{location,author,space,travel,repairs}',
    summary:'Offline. Extract only the exact retained source brief for one replayed case, for another agent to independently call setJourney.check. Excluded survey rows are not in this scoped source.',
    example:demo+'const p=setPortfolio.plan(b);return setPortfolio.scope(p,p.recommended);'},
  {name:'setPortfolio.handoff',sig:'setPortfolio.handoff(original,caseId)',tags,
    returns:'{format:"auteur.set-placement/1",layout,route,exports,evidence,sha256}',
    summary:'Offline. Retrieve one exact independently replayed SetJourney package from an original comparison. Ineligible policy cases may still have geometrically checked drafts, but no case has runtime authorization.',
    example:demo+'const p=setPortfolio.plan(b);return setPortfolio.handoff(p,p.recommended);'},
];

const rad=Math.PI/180,E=1e-8;
const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const tag=x=>typeof x==='string'&&/^[A-Za-z][\w-]{0,31}$/.test(x)&&!(x in Object.prototype)&&x!=='then';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$/.test(x);
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const vec=(x,k,cap)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,-cap,cap));
const norm=x=>Math.hypot(...x);
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const spin=([x,y,z=0],d)=>[x*Math.cos(d*rad)-y*Math.sin(d*rad),x*Math.sin(d*rad)+y*Math.cos(d*rad),z];
const wrap=x=>((x+180)%360+360)%360-180;
const d2=(a,b)=>norm(sub(a,b));
const sha=x=>createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const clone=x=>JSON.parse(JSON.stringify(x));
const status=(state,x={})=>({...evidence,state,...x});
const readable=x=>typeof x==='string'&&x.length<=128;
const model=x=>/^0x/i.test(x)?(/^0x[\da-f]{1,16}$/i.test(x)&&BigInt(x)!==0n?hex(x):null):
  (/^[\w-]{1,128}$/.test(x)?hex(modelKey(x)):null);

function copy(input,need){
  let limit=80000, chars=320000;
  function one(x,depth){
    need(--limit>0&&depth<=20,'bounded acyclic input required');
    if(x===null||typeof x==='boolean')return x;
    if(typeof x==='string'){need((chars-=x.length)>=0,'input text budget exceeded');return x;}
    if(typeof x==='number'){need(Number.isFinite(x),'finite input numbers required');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only plain JSON data');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    const keys=Reflect.ownKeys(x);
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=256,'dense bounded array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(!arr||k===String(i))&&d.enumerable&&'value' in d,'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return one(input,0);
}

function localFootprint(r,f){
  const axes=axesFromRotation([0,0,r.yawDeg]);
  const world=obbCorners({pos:r.pos,...axes},r.box.min.map(x=>x*r.scale),r.box.max.map(x=>x*r.scale));
  const xy=world.map(p=>spin(sub(p,f.at),-f.yawDeg));
  return {min:[0,1].map(k=>Math.min(...xy.map(p=>p[k]))),max:[0,1].map(k=>Math.max(...xy.map(p=>p[k])))};
}
const outside=(a,f,pad)=>[0,1].some(k=>a.min[k]>f.max[k]+pad+E||a.max[k]<f.min[k]-pad-E);
const gateKey=(v,p)=>[v.opened,v.repairTravelM,v.routeM,-(v.minGapM??0),p];
function rank(a,b){
  const d=a.findIndex((v,i)=>Math.abs(v-b[i])>E);
  return d<0?0:a[d]-b[d];
}

export function install({GtaError}){
  const locate=makeLocate({GtaError}).globals.setLocate;
  const lay=makeLayout({GtaError}).globals.setLayout;
  const J=makeJourney({GtaError}),journey=J.globals.setJourney;
  const originals=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('setPortfolio: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(k=>ks.includes(k)),'invalid '+label+' fields');
  function keys(o,min,max,label){
    const l=obj(o)?Object.keys(o):[];
    need(obj(o)&&finite(l.length,min,max)&&l.every(tag)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,label+' needs '+min+'–'+max+' distinct names');
    return l;
  }
  function context(input){
    const b=stable(copy(input,need));
    fields(b,['location','cases','policy','witnessLimits'],'brief');
    fields(b.location,['reference','brief','survey'],'location');
    const {requirePrefab=false,maxRouteM,minGapM}=b.policy??{};
    fields(b.policy??{},['requirePrefab','maxRouteM','minGapM'],'policy');
    need(typeof requirePrefab==='boolean'&&(maxRouteM===undefined||finite(maxRouteM,.02,3000))&&
      (minGapM===undefined||finite(minGapM,0,30)),'invalid eligibility requirements');
    fields(b.witnessLimits??{},['positionM','yawDeg','scale','boxM'],'witness limits');
    const {positionM=.035,yawDeg=3,scale=.025,boxM=.018}=b.witnessLimits??{};
    need(finite(positionM,.001,.2)&&finite(yawDeg,.1,15)&&finite(scale,.001,.1)&&finite(boxM,.001,.1),'invalid witness tolerances');
    const entries=keys(b.cases,1,6,'cases').map(id=>{
      const c=b.cases[id];fields(c,['author','space','travel','repairs','preference'],id);
      const {author,space,travel,repairs=[],preference=0}=c;
      need(obj(author)&&obj(author.layout)&&obj(space)&&obj(travel)&&Number.isInteger(preference)&&finite(preference,0,1000),id+' invalid workflow input or preference');
      const f=space.floor, gap=author.layout.clearanceM??0;
      need(obj(f)&&vec(f.min,2,500)&&vec(f.max,2,500)&&f.max.every((v,k)=>v-f.min[k]>=.006)&&
        finite(gap,0,30),id+' needs valid room floor and authored layout clearance');
      return {id,author,space,travel,repairs,preference,gap};
    });
    const read=b.location.survey;
    need(obj(read)&&Array.isArray(read.rows)&&read.rows.length<=64,'supply one bounded survey of at most 64 rows');
    return {b,entries,read,policy:{requirePrefab,maxRouteM,minGapM},tolerance:{positionM,yawDeg,scale,boxM}};
  }
  function motif(c){
    const {reference,brief}=c.b.location, p=locate.plan(reference,brief,c.read);
    if(p.state!=='matched')return {stop:status(p.state==='inconclusive'?'inconclusive':'blocked',
      {reason:'globalLocation-'+p.state,location:p,variants:[],recommended:null})};
    const m=lay.plan(reference).marks;
    const stock=new Set([...brief.fit,...brief.witness].map(k=>model(m[k].model)));
    return {p,stock};
  }
  function derive(c,f,q,witnesses){
    const retained=[], excluded=[];
    for(const row of c.read.rows){
      const inMotif=f.stock.has(model(row.model));
      const witness=witnesses.get(row.id), primary=localFootprint(row,f.p.match);
      const candidate=witness?localFootprint(witness,f.p.match):primary;
      const envelope={min:primary.min.map((x,k)=>Math.min(x,candidate.min[k])),
        max:primary.max.map((x,k)=>Math.max(x,candidate.max[k]))};
      const out=!inMotif&&outside(envelope,q.space.floor,q.gap);
      (out?excluded:retained).push(row);
    }
    const rows=retained.map(v=>v.id), excludedRows=excluded.map(v=>v.id);
    // The sample is a deterministic spatial subset identifier. A change to
    // unrelated rows or the global packet's display label must not force a
    // false geometry revision for every packaged case.
    const scopeDigest=fingerprint(retained);
    const survey={sample:'scoped-'+scopeDigest.slice(0,32),rows:retained};
    const brief={location:{...c.b.location,survey},author:q.author,space:q.space,travel:q.travel,repairs:q.repairs};
    return {brief,briefSha256:fingerprint(brief),rows,excludedRows,scopeDigest,
      premise:'retain every motif-model row and the envelope of supplied primary/latest witness footprints within floor plus authored placement clearance'};
  }
  function blocked(id,s,reason,data={}){
    return {summary:{id,state:s,reason,eligible:false,packageSha256:null,proxySha256:null,...data},data:null};
  }
  function rawVariant(c,q,scope){
    if(scope.rows.length>12)return blocked(q.id,'inconclusive','setJourneyScopeCapacity',{retainedRows:scope.rows.length,limit:12});
    const p=journey.plan(scope.brief);
    if(p.state!=='planned')return blocked(q.id,p.state,p.reason,{attempts:p.attempts??[]});
    const h=journey.handoff(p), r=journey.check(scope.brief,h);
    if(r.state!=='checked')return blocked(q.id,r.state,'failedIndependentReplay',{reasonDetail:r.reason});
    const geometry=lay.plan(h.layout), routeM=h.route.draft.path.slice(1).reduce((u,v,i)=>u+d2(v,h.route.draft.path[i]),0);
    const repairTravelM=Object.values(h.repair.moves).reduce((sum,p)=>sum+norm(p),0), preset=q.travel.open??[];
    const bytes=J.binary(p), minGapM=geometry.minGapM;
    const policyMiss=[];
    if(c.policy.requirePrefab&&h.exports.prefab.state!=='ready')policyMiss.push('prefab');
    if(c.policy.maxRouteM!==undefined&&routeM>c.policy.maxRouteM+E)policyMiss.push('routeLength');
    if(c.policy.minGapM!==undefined&&(minGapM===null||minGapM<c.policy.minGapM-E))policyMiss.push('modeledClearance');
    const summary={id:q.id,state:'planned',eligible:policyMiss.length===0,policyMiss,repair:h.repair.id,repairTravelM,
      opened:h.route.draft.open.filter(k=>!preset.includes(k)).length,routeM,minGapM,prefab:h.exports.prefab.state,
      packageSha256:h.sha256,proxySha256:sha(bytes),retainedRows:scope.rows.length};
    return {summary,data:{handoff:h,bytes}};
  }
  function variant(c,q,scope){
    try{return rawVariant(c,q,scope);}
    catch(error){
      if(error instanceof GtaError&&/^(?:setJourney|setLayout|roomMap|setLocate|setProxy|proxyGlb): /.test(error.message))
        return blocked(q.id,'blocked','invalidCase',{detail:error.message});
      throw error;
    }
  }
  function evaluate(c,previous,accepted,usedSamples,witnesses){
    const f=motif(c);
    // A changed global seed cannot be rescued by packaging an old winner.
    if(f.stop)return {...f.stop,accepted,surveySample:c.read.sample,reused:[],replayed:[]};
    const scopes={}, states={}, reused=[],replayed=[],deltas=[];
    for(const q of c.entries){
      const s=derive(c,f,q,witnesses), old=previous?.states[q.id];
      scopes[q.id]={rows:s.rows,excludedRows:s.excludedRows,scopeDigest:s.scopeDigest,premise:s.premise};
      if(old?.briefSha256===s.briefSha256){
        states[q.id]=old;reused.push(q.id);
      }else{
        const out=variant(c,q,s);
        states[q.id]={...out,briefSha256:s.briefSha256,source:s.brief};replayed.push(q.id);
      }
      const current=states[q.id].summary;
      if(old&&old!==states[q.id]){
        const before=old.summary;
        deltas.push({id:q.id,prior:before.state,current:current.state,
          priorRepair:before.repair??null,currentRepair:current.repair??null,
          exportChanged:before.packageSha256!==current.packageSha256,
          routeChangeM:before.routeM!==undefined&&current.routeM!==undefined?current.routeM-before.routeM:null,
          scopeAdded:s.rows.filter(v=>!previous.scopes[q.id].rows.includes(v)),
          scopeRemoved:previous.scopes[q.id].rows.filter(v=>!s.rows.includes(v))});
      }
    }
    const variants=Object.values(states).map(x=>x.summary);
    const willing=c.entries.map(q=>({v:states[q.id].summary,p:q.preference})).filter(x=>x.v.eligible);
    willing.sort((a,b)=>rank(gateKey(a.v,a.p),gateKey(b.v,b.p)));
    const unknown=variants.some(x=>x.state==='inconclusive');
    const p=clone(status(willing.length?'compared':unknown?'inconclusive':'blocked',
      {recommended:willing[0]?.v.id??null,selectionComplete:!unknown,variants,scopes,reused,replayed,deltas,accepted,
        surveySample:c.read.sample,surveySha256:fingerprint(c.read),matchedAnchor:{pos:f.p.match.at,yawDeg:f.p.match.yawDeg}}));
    originals.set(p,{c,scopes,states,usedSamples,witnesses});return p;
  }
  function original(p){
    const data=originals.get(p);
    need(!!data,'use an original assessed setPortfolio result in this invocation');
    return data;
  }
  function plan(input){
    const c=context(input), samples=new Map();
    for(const a of c.read.rows)if(obj(a)&&typeof a.id==='string')samples.set(a.id,[c.read.sample]);
    return evaluate(c,null,[],samples,new Map());
  }
  function stamp(p,id){
    const o=original(p), row=o.c.read.rows.find(v=>v.id===id);
    need(!!row,'unknown supplied survey row');
    return status('stamped',{id,sha256:fingerprint(row),priorSamples:[...o.usedSamples.get(id)]});
  }
  function row(input,labelName){
    fields(input,['id','model','box','pos','yawDeg','scale'],labelName);
    fields(input.box,['min','max'],labelName+' box');
    need(label(input.id)&&readable(input.model)&&model(input.model)!==null&&vec(input.pos,3,100000)&&
      finite(input.yawDeg,-100000,100000)&&finite(input.scale,.01,1.99)&&vec(input.box.min,3,500)&&vec(input.box.max,3,500)&&
      input.box.min.every((v,k)=>input.box.max[k]-v>=.001),'invalid '+labelName+' supplied row');
    return input;
  }
  function remeasure(p,input){
    const o=original(p), k=copy(input,need);
    fields(k,['batch','rows'],'replacement packet');
    const {batch,rows}=k;
    need(label(batch)&&batch!==o.c.read.sample&&Array.isArray(rows)&&finite(rows.length,1,12),'need a new batch label and 1–12 replacement pairs');
    const there=new Map(o.c.read.rows.map(x=>[x.id,x])), accepted=[], replacements=new Map(), samples=new Map(o.usedSamples), witnesses=new Map(o.witnesses);
    const fail=(reason,x)=>status('blocked',{reason,...x,accepted:[],reused:[],replayed:[],recommended:null});
    for(const q of rows){
      fields(q,['id','expectSha256','primary','witness'],'replacement');
      const {id,expectSha256,primary,witness}=q;
      need(label(id)&&there.has(id)&&!replacements.has(id)&&typeof expectSha256==='string'&&/^[a-f0-9]{64}$/.test(expectSha256),
        'replace a known row once and reference its exact prior SHA-256');
      const before=there.get(id);
      if(fingerprint(before)!==expectSha256)return fail('staleRow',{id});
      fields(primary,['sample','row'],'primary replacement');fields(witness,['sample','row'],'withheld replacement');
      const a=row(primary.row,'primary'),b=row(witness.row,'withheld');
      need(a.id===id&&b.id===id,'replacement and witness must carry the same declared row ID');
      const used=samples.get(id);
      if(!label(primary.sample)||!label(witness.sample)||primary.sample===witness.sample||
        used.includes(primary.sample)||used.includes(witness.sample)||primary.sample===batch||witness.sample===batch)
        return fail('reusedSample',{id});
      if(model(a.model)!==model(b.model)||model(a.model)!==model(before.model))return fail('inconsistentModel',{id});
      const errors={positionM:d2(a.pos,b.pos),yawDeg:Math.abs(wrap(a.yawDeg-b.yawDeg)),scale:Math.abs(a.scale-b.scale),
        boxM:Math.max(...['min','max'].flatMap(k=>a.box[k].map((v,i)=>Math.abs(v-b.box[k][i]))))};
      if(Object.entries(errors).some(([k,v])=>v>o.c.tolerance[k]+E))return fail('witnessDisagreement',{id,errors,tolerance:o.c.tolerance});
      samples.set(id,[...used,primary.sample,witness.sample,batch]);
      replacements.set(id,a);witnesses.set(id,b);
      accepted.push({id,primary:primary.sample,witness:witness.sample,before:expectSha256,after:fingerprint(a),errors});
    }
    const b={...o.c.b,location:{...o.c.b.location,survey:{sample:batch,rows:o.c.read.rows.map(q=>replacements.get(q.id)??q)}}};
    return evaluate(context(b),o,accepted,samples,witnesses);
  }
  function data(p,id){
    const a=original(p);
    need(typeof id==='string'&&own(a.states,id)&&a.states[id].data,'case has no checked portable handoff');
    return a.states[id].data;
  }
  const handoff=(p,id)=>clone(data(p,id).handoff);
  const scope=(p,id)=>{data(p,id);return clone(original(p).states[id].source);};
  const binary=(p,id)=>Buffer.from(data(p,id).bytes);
  return {globals:{setPortfolio:{plan,stamp,remeasure,scope,handoff}},binary};
}
