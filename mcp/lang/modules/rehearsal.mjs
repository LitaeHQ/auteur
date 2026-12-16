// Simple temporal network for authoring a rehearsal, never controlling it.
import { isProxy } from 'node:util/types';

const maxMs=60000, maxPhases=16, maxRules=32;
const example='return rehearsal.solve({durationMs:5000,phases:[{id:"turn",lengthMs:[900,1200]},{id:"hold",lengthMs:[1000,1800],startMs:[750,1500]}],rules:[{id:"overlap",overlap:["turn","hold"],minMs:500}]})';
export const api=[{
  name:'rehearsal.solve', sig:'rehearsal.solve({durationMs, phases, rules = [], choose = "earliest"})',
  returns:'{state:"planned"|"blocked", source:"supplied", executed:false, phases, rules, conflict, limits}',
  tags:['rehearsal','cue timing','schedule','slack','overlap','overlapping action','delay','retime','duration','constraints'],
  summary:'Offline solve for flexible named phase durations, start/end windows, relative lags, simultaneous overlaps and containment guards. In milliseconds. Returns a jointly feasible earliest/latest assignment and marginal ranges, or a deletion-minimal irreconcilable set of the supplied requirements. No actions, cue dispatch, sync, game clock, identity, live feasibility or visibility inferred. See docs/rehearsal-timing.md.',
  example,
}];

const label=s=>typeof s==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(s);
const own=(o,k)=>Object.hasOwn(o,k);
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const int=(n,lo,hi)=>Number.isSafeInteger(n) && n>=lo && n<=hi;
const range=(v,lo,hi)=>Array.isArray(v) && v.length===2 && int(v[0],lo,hi) && int(v[1],v[0],hi);

function copyInput(input,need) {
  let left=2000;
  function copy(v,depth) {
    need(--left>=0 && depth<=8,'too much or cyclic input data');
    if (v===null || typeof v==='number' && Number.isFinite(v)) return v;
    if (typeof v==='string') { need(v.length<=80,'text fields are limited to 80 characters'); return v; }
    need(typeof v==='object' && v!==null && !isProxy(v),'expected plain data');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected a plain record');
    const keys=Reflect.ownKeys(v);
    if (arr) need(keys.pop()==='length' && keys.length===v.length && v.length<=maxRules,'expected a dense bounded array');
    const out=arr?[]:Object.create(null);
    for (const [i,key] of keys.entries()) {
      const field=Object.getOwnPropertyDescriptor(v,key);
      need(typeof key==='string' && key.length<=32 && (!arr || key===String(i)) &&
        field.enumerable && 'value' in field,'expected enumerable data fields');
      out[key]=copy(field.value,depth+1);
    }
    return out;
  }
  return copy(input,0);
}

// A directed bound u -> v of weight w means x_v - x_u <= w.
// All pairs closure gives tight time and duration bounds, not a local
// greedy assignment that may fail on a later join or shared event.
function closure(count,groups) {
  const d=Array.from({length:count},(_,i)=>Array.from({length:count},(_,j)=>i===j?0:Infinity));
  for (const {edges} of groups) for (const [u,v,w] of edges) d[u][v]=Math.min(d[u][v],w);
  for (let k=0;k<count;k++) {
    for (let i=0;i<count;i++) {
      if (!Number.isFinite(d[i][k])) continue;
      for (let j=0;j<count;j++) {
        const c=d[i][k]+d[k][j];
        if (c<d[i][j]) d[i][j]=c;
      }
    }
    if (d.some((row,i)=>row[i]<0)) return null;
  }
  return d;
}

const limits=[
  'Nominal timing in supplied milliseconds only. Does not schedule, synchronize or measure the game.',
  'Each range is marginal. Pick one returned assignment, or add constraints and solve again; do not combine independent endpoints.',
  'Specify real lead time, latency tolerance, read cadence and cleanup as separate requirements. Reserve time rather than starting an effect from this result.',
];
const envelope=()=>({source:'supplied',executed:false,limits:[...limits]});
const interval=(u,v,[lo,hi])=>[[u,v,hi],[v,u,-lo]];
const lower=(u,v,lo)=>[v,u,-lo]; // v - u >= lo
const neg=n=>n===0?0:-n;

export function solve(input,GtaError=Error) {
  const need=(ok,message)=>{ if (!ok) throw new GtaError('rehearsal.solve: '+message); };
  const fields=(x,allowed,what)=>need(record(x) && Object.keys(x).every(k=>allowed.includes(k)),'invalid '+what+' fields');
  const spec=copyInput(input,need);
  fields(spec,['durationMs','phases','rules','choose'],'spec');
  const {durationMs,phases,rules=[],choose='earliest'}=spec;
  need(int(durationMs,1,maxMs),'durationMs must be 1..60000');
  need(['earliest','latest'].includes(choose),'choose earliest or latest');
  need(Array.isArray(phases) && phases.length && phases.length<=maxPhases,'use 1–16 phases');
  need(Array.isArray(rules) && rules.length<=maxRules,'use up to 32 rules');
  const names=new Map(), horizon=[], groups=[{origin:'horizon',edges:horizon}];
  for (const [i,p] of phases.entries()) {
    fields(p,['id','lengthMs','startMs','endMs'],'phase');
    need(label(p.id) && !names.has(p.id),'give unique lowercase phase IDs');
    const s=i*2+1, e=s+1;
    names.set(p.id,{s,e});
    horizon.push(...interval(0,s,[0,durationMs]),...interval(0,e,[0,durationMs]));
    need(range(p.lengthMs,0,maxMs),'lengthMs must be a nonempty integer range within 0..60000');
    groups.push({origin:'phase',id:p.id,field:'lengthMs',edges:interval(s,e,p.lengthMs)});
    for (const [field,node] of [['startMs',s],['endMs',e]]) {
      if (!own(p,field)) continue;
      need(range(p[field],0,maxMs),field+' must be a nonempty integer range within 0..60000');
      groups.push({origin:'phase',id:p.id,field,edges:interval(0,node,p[field])});
    }
  }

  const ids=new Set();
  const endpoint=name=>{
    const m=typeof name==='string' && /^([a-z][a-z0-9-]{0,31})\.(start|end)$/.exec(name);
    need(m && names.has(m[1]),'endpoints must be an existing phase ID plus .start or .end');
    return names.get(m[1])[m[2]==='start'?'s':'e'];
  };
  const compiled=rules.map(r=>{
    need(record(r) && label(r.id) && !ids.has(r.id),'give unique lowercase rule IDs');
    ids.add(r.id);
    let edges, result;
    if (own(r,'overlap')) {
      fields(r,['id','overlap','minMs'],'overlap rule');
      need(Array.isArray(r.overlap) && r.overlap.length>=2 && r.overlap.length<=6 &&
        r.overlap.every(x=>typeof x==='string' && names.has(x)) && new Set(r.overlap).size===r.overlap.length &&
        int(r.minMs,1,maxMs),'overlap needs 2–6 distinct phases and minMs 1..60000');
      const nodes=r.overlap.map(id=>names.get(id));
      // Require EVERY end to be >= EVERY start + min. Checking only
      // some neighbours would silently miss an empty group intersection.
      edges=nodes.flatMap(a=>nodes.map(b=>lower(a.s,b.e,r.minMs)));
      result=t=>({overlapMs:Math.min(...nodes.map(n=>t[n.e]))-Math.max(...nodes.map(n=>t[n.s]))});
    } else if (own(r,'inside')) {
      fields(r,['id','inside','padMs'],'containment rule');
      need(Array.isArray(r.inside) && r.inside.length===2 && r.inside.every(x=>typeof x==='string' && names.has(x)) &&
        r.inside[0]!==r.inside[1] && Array.isArray(r.padMs) && r.padMs.length===2 &&
        r.padMs.every(x=>int(x,0,maxMs)),'inside needs [inner,outer] and padMs [before,after] within 0..60000');
      const [a,b]=r.inside.map(id=>names.get(id));
      edges=[lower(b.s,a.s,r.padMs[0]),lower(a.e,b.e,r.padMs[1])];
      result=t=>({paddingMs:[t[a.s]-t[b.s],t[b.e]-t[a.e]]});
    } else {
      fields(r,['id','from','to','gapMs'],'lag rule');
      const a=endpoint(r.from), b=endpoint(r.to);
      need(a!==b && range(r.gapMs,-maxMs,maxMs),'lag needs distinct endpoints and ordered integer gapMs in ±60000');
      edges=interval(a,b,r.gapMs);
      result=t=>({gapMs:t[b]-t[a]});
    }
    groups.push({origin:'rule',id:r.id,edges});
    return {id:r.id,result};
  });

  const count=1+2*phases.length, d=closure(count,groups);
  if (!d) {
    // Deletion-minimal by declaration, deterministic in input order. Not
    // necessarily the shortest conflict or the only way to fix the draft.
    let core=groups;
    for (const g of groups) {
      const subset=core.filter(x=>x!==g);
      if (!closure(count,subset)) core=subset;
    }
    return {...envelope(),state:'blocked',phases:[],rules:[],
      conflict:core.map(({edges,...ref})=>ref)};
  }
  const timeRange=(a,b)=>[neg(d[b][a]),d[a][b]];
  // Tightest lower bounds jointly satisfy every directed inequality; so do
  // all upper bounds (triangle inequality via zero). Mixing them need not.
  const times=d.map((_,i)=>choose==='earliest'?neg(d[i][0]):d[0][i]);
  return {...envelope(),state:'planned',choose,durationMs,phases:phases.map(({id})=>{
    const {s,e}=names.get(id);
    return {id,spanMs:[times[s],times[e]],startRangeMs:timeRange(0,s),endRangeMs:timeRange(0,e),lengthRangeMs:timeRange(s,e)};
  }),rules:compiled.map(({id,result})=>({id,...result(times)})),conflict:[]};
}

export function install({GtaError}) {
  return {globals:{rehearsal:{solve:input=>solve(input,GtaError)}}};
}
