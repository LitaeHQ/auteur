// Rehearse measured cue dependencies and branch decisions. This does not execute reactions.
import {axesFromRotation} from './spatial.mjs';

const ex=`const p=cueGraph.plan({nodes:{
  arrival:{withinMs:[0,800],when:[{kind:"near",role:"cart",to:[2,0,0],maxM:.3}],edge:"rises",holdMs:80},
  amber:{after:["arrival"],race:"route",withinMs:[0,700],when:[{kind:"plane",role:"guest",at:[0,1,0],normal:[0,1,0]}],responseMs:[30,200]},
  blue:{after:["arrival"],race:"route",withinMs:[0,700],when:[{kind:"plane",role:"guest",at:[0,-1,0],normal:[0,-1,0]}],responseMs:[30,200]},
}});`;
const tags=['reactive cue','event trigger','conditional direction','branch','event graph','measured cue','independent timing','continuity'];
export const api=[{
  name:'cueGraph.plan',tags,
  sig:'cueGraph.plan({nodes,maxGapMs=240})',
  returns:'{state:"planned",source:"provided",executed:false,order,races,requiredRoles,visualConfirmed:null}',
  required:['state','executed','order','requiredRoles','visualConfirmed'],
  summary:'Offline. Author measured near/plane/facing predicates, rising edges, debounced dwell, dependencies, mutually exclusive races and optional response timing. Compile a bounded acyclic graph. No callbacks, commands, game connection or actual cue execution. See docs/reactive-cues.md.',
  example:ex+'\nreturn p',
},{
  name:'cueGraph.replay',tags,
  sig:'cueGraph.replay(plan,watchOrFrames,{clock:{startMs,endMs},receipts=[]})',
  returns:'{state:"checked"|"inconclusive"|"contradicted",source,phases,nodes,races,executed:false,visualConfirmed:null}',
  required:['state','source','nodes','races','executed','visualConfirmed'],
  summary:'Offline. Replay the original cue graph on supplied pose rows or an original continuity watch. Detect ordered sampled readiness with conservative host brackets, dwell and gap handling. Do not select ambiguous competing branches. Compare separate supplied response measurement windows and never treat dispatch acknowledgements as outcomes. No cue is executed.',
  example:ex+'\nreturn cueGraph.replay(p,[0,100,200,300,400,500,600,700,800,900].map((t,i)=>({startMs:t,endMs:t+4,poses:{cart:{pos:[i?2:0,0,0],rotDeg:[0,0,0]},guest:{pos:[0,i>=5?2:0,0],rotDeg:[0,0,0]}}})),{clock:{startMs:0,endMs:950},receipts:[{cue:"amber",kind:"measurement",atMs:[560,567]}]})',
}];
export const checks=[{name:'a measured arrival arms the right-only reaction without running a cue',
  code:api[1].example.replace('return cueGraph.replay','const r=cueGraph.replay')+
  '\nreturn r.nodes.amber.state==="triggered" && r.nodes.blue.state==="skipped" && r.nodes.amber.response.state==="timely" && !r.executed'}];

const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-cap,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const isMs=n=>number(n,0,Number.MAX_SAFE_INTEGER-120001);
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0);
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=v=>Math.hypot(...v);
const unit=v=>v.map(x=>x/norm(v));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const ANG=180/Math.PI;
const overlap=(a,b,l,h)=>a<h&&b>=l;
const round=n=>+n.toFixed(5);
const printed=v=>v.map(round);
const scope=()=>({executed:false,visualConfirmed:null});
const limits=()=>[
  'First detector witness in supplied reads, not a physical event timestamp. Samples do not show what happened between them.',
  'Receipts are separate caller-supplied measurements, not authenticated command, game, clock or capture evidence. No causal or visual verdict.',
];

export function install({globals,GtaError}) {
  const sheets=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('cue graph: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  const shortSpan=(v,hi)=>Array.isArray(v)&&v.length===2&&[...v].every(n=>Number.isSafeInteger(n)&&number(n,0,hi))&&v[1]>=v[0];

  function plan(input) {
    fields(input,['nodes','maxGapMs'],'spec');
    const {nodes,maxGapMs=240}=input;
    need(Number.isSafeInteger(maxGapMs)&&number(maxGapMs,20,2000),'maxGapMs must be an integer in 20–2000 ms');
    need(obj(nodes)&&Object.keys(nodes).length>=1&&Object.keys(nodes).length<=12&&Object.keys(nodes).every(label),'need 1–12 named cues');
    const names=Object.keys(nodes), required=new Set(), model={}, groups=new Map();
    function condition(row) {
      const kind=row?.kind;
      const keys={near:['kind','role','to','maxM','minM'],plane:['kind','role','at','normal','minM'],facing:['kind','role','to','maxDeg']};
      need(typeof kind==='string'&&Object.hasOwn(keys,kind),'condition kind needs near, plane or facing');
      fields(row,keys[kind],'condition');
      const {role,to}=row;
      need(label(role),'condition needs a named watch role');required.add(role);
      if(kind==='plane') {
        const {at,normal,minM=0}=row;
        need(vector(at,100000)&&vector(normal,100)&&norm(normal)>1e-8&&number(minM,-50,50),'invalid plane reference or signed distance');
        return {kind,role,at:[...at],normal:unit(normal),minM};
      }
      need(vector(to,100000)||label(to)&&to!==role,'near or facing needs a world XYZ point or another named role');
      if(typeof to==='string') required.add(to);
      const ref=typeof to==='string'?to:[...to];
      if(kind==='near'){
        const {minM=0,maxM}=row;
        need(number(minM,0,100)&&number(maxM,minM,100),'invalid near distance band');
        return {kind,role,to:ref,minM,maxM};
      }
      need(number(row.maxDeg,.1,180),'invalid facing-angle bound');
      return {kind,role,to:ref,maxDeg:row.maxDeg};
    }
    for(const id of names) {
      const row=nodes[id];
      fields(row,['after','race','withinMs','when','edge','holdMs','responseMs'],'cue '+id);
      const {after=[],race,withinMs,when,edge='level',holdMs=0,responseMs}=row;
      need(Array.isArray(after)&&after.length<=3&&[...after].every(x=>x!==id&&names.includes(x))
        &&new Set(after).size===after.length,'invalid dependencies for '+id);
      need(shortSpan(withinMs,60000)&&withinMs[0]<withinMs[1],'withinMs needs an increasing half-open 0–60000 ms window');
      need((edge==='level'||edge==='rises')&&Number.isSafeInteger(holdMs)&&number(holdMs,0,3000)
        &&holdMs<withinMs[1]-withinMs[0],'invalid edge or hold relative to its window');
      need(Array.isArray(when)&&when.length>=1&&when.length<=4,'need 1–4 conditions per cue');
      need(responseMs===undefined||shortSpan(responseMs,5000),'responseMs needs an inclusive 0–5000 ms pair');
      need(race===undefined||label(race),'invalid race name');
      const unit=race?'race:'+race:'cue:'+id;
      if(!groups.has(unit)) groups.set(unit,[]);
      groups.get(unit).push(id);
      model[id]={id,after:[...after].sort(),race,unit,withinMs:[...withinMs],when:[...when].map(condition),
        edge,holdMs,responseMs:responseMs===undefined?null:[...responseMs]};
    }
    need(required.size<=6,'continuity supports at most six roles');
    const graph=new Map();
    for(const [unit,ids] of groups) {
      const first=model[ids[0]], deps=first.after.map(id=>model[id].unit);
      if(first.race) need(ids.length>=2&&ids.length<=4&&ids.every(id=>
        model[id].after.join(',')===first.after.join(',')&&model[id].withinMs.join(',')===first.withinMs.join(',')),
        'race alternatives need the same parents and window, with 2–4 branches');
      need(!deps.includes(unit)&&new Set(deps).size===deps.length,'a cue cannot need itself or two branches of the same race');
      graph.set(unit,{ids,deps});
    }
    const visiting=new Set(), complete=new Set(), order=[];
    function visit(id) {
      if(complete.has(id)) return;
      need(!visiting.has(id),'dependency cycle through '+id);
      visiting.add(id);
      graph.get(id).deps.forEach(visit);
      visiting.delete(id);
      complete.add(id);
      order.push(id);
    }
    for(const id of graph.keys()) visit(id);
    const result={...scope(),state:'planned',source:'provided',order:order.flatMap(id=>[...graph.get(id).ids]),
      races:[...groups.entries()].filter(([id])=>id.startsWith('race:')).map(([id,ids])=>({name:id.slice(5),alternatives:[...ids]})),
      requiredRoles:[...required].sort(),limits:limits()};
    sheets.set(result,{order,graph,model,maxGapMs});
    return result;
  }

  function predicate(test,poses) {
    const p=poses[test.role];
    if(test.kind==='plane') return dot(diff(p.pos,test.at),test.normal)>=test.minM;
    const target=Array.isArray(test.to)?test.to:poses[test.to].pos, v=diff(target,p.pos);
    const meters=norm(v);
    if(test.kind==='near') return meters>=test.minM&&meters<=test.maxM;
    if(meters<1e-8) return null;
    const facing=axesFromRotation(p.rotDeg).forward, angle=Math.acos(clamp(dot(facing,unit(v)),-1,1))*ANG;
    return angle<=test.maxDeg;
  }

  function detector(spec,arm,rows,available,clock,maxGapMs) {
    const [lower,upper]=spec.withinMs;
    const early=arm[0]+lower,late=arm[1]+upper;
    const safeA=Math.max(clock.startMs,arm[1]+lower),safeB=Math.min(clock.endMs,arm[0]+upper);
    const looseA=Math.max(clock.startMs,early),looseB=Math.min(clock.endMs,late);
    const result=(state,extra)=>({state,...extra});
    if(looseA>=looseB||!rows.length) return result('uncertain',{reason:'take-outside-window',earliest:looseA});
    const missing=[...new Set(spec.when.flatMap(t=>[t.role,typeof t.to==='string'?t.to:null]).filter(n=>n&&!available.has(n)))];
    if(missing.length) return result('uncertain',{reason:'missing-roles',roles:missing,earliest:looseA});

    const possible=rows.map(({startMs,endMs})=>overlap(startMs,endMs,looseA,looseB));
    const certain=rows.map(({startMs,endMs})=>startMs>=safeA&&endMs<safeB);
    const passes=rows.map(({poses},i)=>{
      if(!possible[i]) return null;
      const statuses=spec.when.map(t=>predicate(t,poses));
      return statuses.includes(false)?false:statuses.includes(null)?null:true;
    });
    let unknown=null;
    const weak=(lo,hi,why,exclusive=false)=>{
      if(overlap(lo,hi,looseA,looseB)&&(!unknown||Math.max(lo,looseA)<unknown.at))
        unknown={at:Math.max(lo,looseA),why,exclusive:exclusive&&lo>=looseA};
    };
    if(rows[0].endMs-looseA>maxGapMs) weak(looseA,rows[0].endMs,'missing-opening');
    for(let i=0;i<rows.length;i++){
      const r=rows[i];
      if(r.endMs-r.startMs>maxGapMs) weak(r.startMs,r.endMs,'long-read');
      if(i&&r.endMs-rows[i-1].startMs>maxGapMs) weak(rows[i-1].endMs,r.endMs,'sampling-gap',true);
      if(possible[i]&&passes[i]===null) weak(r.startMs,r.endMs,'unknown-predicate');
    }
    if(late>clock.endMs||looseB-rows.at(-1).startMs>maxGapMs)
      weak(rows.at(-1).endMs,late,'missing-deadline',true);

    // Optimistic comparison overapproximates readiness when sample clocks or
    // dependency boundaries overlap; only an identical earliest lower-bound
    // witness can win. A run can't skip an intervening sampled false pose.
    function scan(strict) {
      const allowed=strict?certain:possible;
      let first=null, priorFalse=false, from=null;
      for(let i=0;i<rows.length;i++) {
        const row=rows[i], prev=rows[i-1];
        const gap=i>0&&(strict ? row.endMs-prev.startMs : row.startMs-prev.endMs)>maxGapMs;
        if(!allowed[i]||gap||row.endMs-row.startMs>maxGapMs) {
          first=null;priorFalse=false;from=null;
          if(!allowed[i]||row.endMs-row.startMs>maxGapMs) continue;
        }
        if(passes[i]===false) {first=null;priorFalse=true;from=i;continue;}
        if(passes[i]===null) {first=null;priorFalse=false;from=null;continue;}
        if(first===null) {
          if(spec.edge==='rises'&&!priorFalse) continue;
          first=i;
        }
        const begin=rows[first];
        const span=first===i?[0,0]:[row.startMs-begin.endMs,row.endMs-begin.startMs];
        if(span[strict?0:1]>=spec.holdMs) return {index:i,from:first,negative:spec.edge==='rises'?from:null,
          at:[row.startMs,row.endMs],dwellMs:span};
      }
      return null;
    }
    const maybe=scan(false), proof=scan(true);
    if(proof&&maybe?.index===proof.index&&(!unknown||unknown.at>proof.at[1]||unknown.exclusive&&unknown.at===proof.at[1]))
      return result('triggered',{index:proof.index,from:proof.from,negative:proof.negative,triggerMs:proof.at,
        dwellMs:proof.dwellMs,earliest:proof.at[0]});
    const bounds=maybe?.at[0]??Infinity, firstUnknown=Math.min(unknown?.at??Infinity,bounds);
    if(Number.isFinite(firstUnknown)) return result('uncertain',{
      reason:unknown&&unknown.at<=bounds?unknown.why:'clock-bounds',earliest:firstUnknown,
      earliestExclusive:unknown?.exclusive===true&&unknown.at<bounds,
      ...(maybe?{possibleMs:maybe.at}:{}),
    });
    const covered=possible.filter(Boolean).length;
    if(covered<2) return result('uncertain',{reason:'too-few-eligible-samples',earliest:looseA});
    return result('absent',{reason:'no-sampled-trigger'});
  }

  function replay(receipt,input,options) {
    const $=sheets.get(receipt);
    need($,'use the original cueGraph.plan in this script');
    fields(options,['clock','receipts'],'replay opts');
    const {clock,receipts=[]}=options;
    fields(clock,['startMs','endMs'],'take clock');
    need(isMs(clock.startMs)&&isMs(clock.endMs)&&number(clock.endMs-clock.startMs,.001,120000),'take clock must be an increasing interval up to two minutes');
    need(Array.isArray(receipts)&&receipts.length<=24,'maximum 24 supplied receipts');
    const ledger=new Map();
    for(const r of receipts) {
      fields(r,['cue','kind','atMs'],'receipt');
      need(Object.hasOwn($.model,r.cue)&&(r.kind==='measurement'||r.kind==='dispatch')
        &&Array.isArray(r.atMs)&&r.atMs.length===2&&[...r.atMs].every(isMs)
        &&r.atMs[1]>=r.atMs[0],'receipt needs a known cue, explicit evidence kind and host bracket');
      if(!ledger.has(r.cue)) ledger.set(r.cue,[]);
      ledger.get(r.cue).push({kind:r.kind,at:[...r.atMs]});
    }
    const C=globals.continuity, raw=Array.isArray(input), rows=raw?input:C.frames(input,{limit:120});
    const keys=Object.keys(rows[0]?.poses??{}), available=new Set(keys);
    const meta=keys.length?C.analyse(input,{always:[{role:keys[0],metric:'travelM',min:0}]}):
      raw?C.analyse(input,{always:[{role:'missing',metric:'travelM',min:0}]}):C.at(input,clock.startMs);
    const maxGapMs=Math.min($.maxGapMs,meta.maxGapMs??$.maxGapMs);
    const states={}, races=[];
    for(const unit of $.order) {
      const {ids}=$.graph.get(unit), first=$.model[ids[0]], parents=first.after.map(id=>states[id]);
      const inactive=parents.find(r=>r.state==='skipped'||r.state==='inactive'||r.state==='absent');
      if(inactive||parents.some(r=>r.state!=='triggered')) {
        for(const id of ids) states[id]={state:inactive?'inactive':'uncertain',reason:inactive?'prerequisite-not-taken':'prerequisite-unconfirmed'};
        if(first.race) races.push({name:first.race,state:inactive?'inactive':'uncertain',winner:null});
        continue;
      }
      const arm=parents.length?[Math.max(...parents.map(r=>r.triggerMs[0])),Math.max(...parents.map(r=>r.triggerMs[1]))]:
        [clock.startMs,clock.startMs];
      const replies=ids.map(id=>detector($.model[id],arm,rows,available,clock,maxGapMs));
      if(!first.race){states[ids[0]]=replies[0];continue;}
      const winner=replies.findIndex((r,i)=>r.state==='triggered'&&replies.every((other,j)=>
        i===j||other.state==='absent'||other.earliest>r.triggerMs[1]||other.earliestExclusive&&other.earliest===r.triggerMs[1]));
      if(winner>=0) {
        races.push({name:first.race,state:'resolved',winner:ids[winner]});
        for(const [i,id] of ids.entries()) states[id]=i===winner?replies[i]:{state:'skipped',reason:'other-branch-first'};
      } else {
        const absent=replies.every(r=>r.state==='absent');
        races.push({name:first.race,state:absent?'absent':'uncertain',winner:null});
        for(const [i,id] of ids.entries()) states[id]=absent?replies[i]:{state:'uncertain',reason:'race-not-ordered',
          ...(replies[i].triggerMs||replies[i].possibleMs?{possibleMs:replies[i].triggerMs??replies[i].possibleMs}:{}),
          ...(replies[i].reason?{alternative:replies[i].reason}:{}),
        };
      }
    }

    function response(id,n) {
      const all=ledger.get(id)??[], measured=all.filter(r=>r.kind==='measurement'), policy=$.model[id].responseMs;
      if(!all.length&&!policy) return {state:'not-requested'};
      const receiptSource='provided';
      const out=(state,extra={})=>({state,receiptSource,dispatchOnly:all.length>0&&measured.length===0,...extra});
      if(!measured.length) return n.state==='skipped'||n.state==='inactive'?out('not-applicable'):out('unconfirmed');
      if(measured.some(m=>m.at[0]<clock.startMs||m.at[1]>=clock.endMs)) return out('unconfirmed',{reason:'outside-take-clock'});
      if(n.state==='skipped'||n.state==='inactive') return out('unexpected',{sampleCount:measured.length});
      if(n.state!=='triggered'||!policy||measured.length!==1) return out('unconfirmed',{
        reason:measured.length!==1?'ambiguous-receipts':!policy?'no-response-policy':'no-confirmed-trigger',
      });
      const {at}=measured[0], interval=[at[0]-n.triggerMs[1],at[1]-n.triggerMs[0]];
      const state=interval[1]<policy[0]?'early':interval[0]>policy[1]?'late':
        interval[0]>=policy[0]&&interval[1]<=policy[1]?'timely':'unconfirmed';
      return out(state,{latencyMs:printed(interval),receiptMs:printed(at),allowedMs:[...policy]});
    }
    const nodes={};
    for(const [id,n] of Object.entries(states)) {
      const {earliest,earliestExclusive,triggerMs,possibleMs,dwellMs,...safe}=n;
      nodes[id]={...safe,...(triggerMs?{triggerMs:printed(triggerMs)}:{}),
        ...(possibleMs?{possibleMs:printed(possibleMs)}:{}),...(dwellMs?{dwellMs:printed(dwellMs)}:{}),
        response:response(id,n)};
    }
    const summary=Object.values(nodes);
    const contradicted=summary.some(n=>['unexpected','early','late'].includes(n.response.state));
    const incomplete=summary.some(n=>n.state==='uncertain'||n.response.state==='unconfirmed'&&
      (n.state==='triggered'||n.response.reason!==undefined));
    return {...scope(),state:contradicted?'contradicted':incomplete?'inconclusive':'checked',source:meta.source,
      phases:{sampled:rows.length,maxGapMs,scope:'sampled-readiness-and-separate-receipts'},nodes,races,limits:limits()};
  }

  return {globals:{cueGraph:{plan,replay}}};
}
