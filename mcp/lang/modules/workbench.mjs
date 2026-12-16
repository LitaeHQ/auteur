// Compose only reviewed, deterministic models. No lookup of user globals,
// extensions, arbitrary property paths, saved code, live tools or callbacks.
import { isProxy } from 'node:util/types';
import { install as edit } from './edit_time.mjs';
import { install as movement } from './motion_score.mjs';
import { install as sound } from './foley.mjs';
import { install as shake } from './handheld_design.mjs';
import { install as follow } from './tracking.mjs';
import { install as mechanics } from './rig.mjs';
import { install as shoot } from './rig_shot.mjs';

const ex = `const b = workbench.rehearse([
  {id:"cue",use:"editTime.sample",from:"cut",input:10},
  {id:"cut",use:"editTime.plan",input:{
    fps:24,sources:{wide:{fps:24,frames:25}},
    segments:[{id:"hold",source:"wide",outputFrames:6,holdFrame:3}]
  }}
]);`;
const tags = ['offline','discover','compose','dependencies','flow','rehearsal','repair','workbench','timing','retime','preview'];
export const api = [{
  name:'workbench.find', sig:'workbench.find(words = "")', tags,
  returns:'{matches, omitted, executed:false, ...}',
  summary:'Find compatible offline rehearsal nodes by keyword or exact method, including required upstream calls, input shape and time units. Empty query lists all reviewed nodes. Distinct from general help and game.plan. No candidates run.',
  example:'return workbench.find("foley.at")',
},{
  name:'workbench.rehearse', sig:'workbench.rehearse(nodes)', tags,
  returns:'{state:"modeled"|"partial"|"blocked", nodes, repair, frontier, evaluated, reused, executed:false, visualConfirmed:null, audioVerified:null}',
  required:['state','nodes','repair','evaluated','reused','executed'],
  summary:'Run a small graph of supplied offline models without code generation or game calls. Give 1–12 {id,use,from?,input?,clock?,source?} in any order. workbench.find lists the closed vocabulary. Scrub camera, rig, motion and Foley together with one editTime.sample clock and expected source instead of literal times. Invalid structure throws before execution; failed steps stop dependents only. Inspect with workbench.read, repair inputs with workbench.repair. No world, identity, footage or audio proof. See docs/workbench.md.',
  example:ex+'\nreturn b',
},{
  name:'workbench.repair', sig:'workbench.repair(original, inputs)', tags,
  returns:'{state:"modeled"|"partial"|"blocked", nodes, repair, frontier, evaluated, reused, executed:false, visualConfirmed:null, audioVerified:null}',
  required:['state','nodes','repair','evaluated','reused','executed'],
  summary:'Try replacements {nodeId:newInput} on the original workbench report in this run. Recomputes only those steps and all their descendants, including edit clock consumers. Whole input replacement, never a merge. Wiring or clock source changes require another rehearsal. Original and sibling drafts are preserved. No game or file changes.',
  example:ex+'\nreturn workbench.repair(b,{cue:2})',
},{
  name:'workbench.read', sig:'workbench.read(original, id)', tags,
  returns:'{id,use,state,report, ...}',
  required:['id','use','state','report'],
  summary:'Read a detached result or failure from the original workbench receipt in this run. Select fields before returning a large result. A copy is not a valid receipt for a downstream tool. Keep your own input JSON to rehearse again in another run.',
  example:ex+'\nreturn workbench.read(b,"cue")',
}];

export const checks=[{
  name:'repair a rejected cut coordinate without rebuilding an accepted edit',
  code:ex+'\nconst fixed=workbench.repair(b,{cue:2}); return workbench.find("editTime.sample").matches.length===1 && b.state==="partial" && fixed.reused[0]==="cut" && workbench.read(fixed,"cue").report.rows[0].sourceFrame===3 && !fixed.executed;',
}];

const meta = () => ({
  source:'offline-models', executed:false, visualConfirmed:null, audioVerified:null,
  limits:'Models on supplied data only. No game, media, identity, shared clock or continuous behaviour verified.',
});
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const key = x => typeof x === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x) &&
  x!=='prototype' && !Object.hasOwn(Object.prototype,x);
const own = (o,k) => Object.hasOwn(o,k);

// Accept data, not behavior. Copy once for the graph, again when handing an input
// to an adapter. Nothing returned to a caller aliases a private intermediate.
function data(x, need) {
  let left=16000, chars=160000;
  function copy(v,depth) {
    need(--left>=0 && depth<=16,'input nesting, cycle or value budget exceeded');
    if(v===null || typeof v==='boolean' || Number.isFinite(v)) return v;
    if(typeof v==='string') {
      need(v.length<=2048 && (chars-=v.length)>=0,'text budget exceeded');
      return v;
    }
    need(typeof v==='object' && !isProxy(v),'use JSON data only');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || !proto || (!isProxy(proto) && Object.getPrototypeOf(proto)===null &&
      typeof Object.getOwnPropertyDescriptor(proto,'constructor')?.value==='function'),
      'use plain objects');
    const keys=Reflect.ownKeys(v);
    need(keys.length<=2048 && (!arr || keys.length===v.length+1),'invalid or oversized collection');
    const out=arr?[]:{};
    for(const k of keys) {
      if(arr && k==='length') continue;
      need(typeof k==='string' && k.length<=96 && (chars-=k.length)>=0 &&
        !['__proto__','constructor','prototype'].includes(k) &&
        (!arr || k===String(out.length)),'invalid JSON key or sparse array');
      const d=Object.getOwnPropertyDescriptor(v,k);
      need(d.enumerable && own(d,'value'),'no hidden or computed inputs');
      out[k]=copy(d.value,depth+1);
    }
    return out;
  }
  return copy(x,0);
}

function catalogue(g) {
  const ops=new Map();
  const add=(name,from,accept,input,words,call,time=null)=>
    ops.set(name,{name,from,accept,input,words,call,time});
  add('editTime.plan',null,'planned','spec','edit hold cut freeze time warp ramp retime clip',x=>g.editTime.plan(x));
  add('editTime.sample','editTime.plan','mapped','one output frame number','cue clock timing source frame scrub sample',
    (x,p)=>g.editTime.sample(p,[x]));
  add('motionScore.fit',null,'fitted','spec','pose actor role prop fit formation motion trace keyframe',x=>g.motionScore.fit(x));
  add('motionScore.place','motionScore.fit','modeled','placement options','restage retime anchor motion clearance',
    (x,p)=>g.motionScore.place(p.draft,x));
  add('motionScore.at','motionScore.place','predicted','atMs','pose actor role prop scrub motion',
    (x,p)=>g.motionScore.at(p,x),'ms');
  add('foley.plan',null,'planned','spec','audio sound stereo mix foley pan quiet dialogue',x=>g.foley.plan(x));
  add('foley.at','foley.plan','modeled','atMs','audio sound mix stereo pan scrub foley',
    (x,p)=>g.foley.at(p,x),'ms');
  add('foley.gains','foley.plan','modeled','atMs','audio sound stereo amplitude gain foley',
    (x,p)=>g.foley.gains(p,x),'ms');
  add('handheld.plan',null,'planned','spec','shake framing stabilization camera handheld',x=>g.handheld.plan(x));
  add('handheld.sample','handheld.plan','modeled','one time in seconds','shake camera scrub framing handheld',
    (x,p)=>g.handheld.sample(p,[x]),'s');
  add('tracking.plan',null,'planned','spec','camera lens pan follow track moving box',x=>g.tracking.plan(x));
  add('tracking.frame','tracking.plan','predicted','atS','camera lens pan follow track scrub',
    (x,p)=>g.tracking.frame(p,x),'s');
  add('rig.plan',null,'planned','spec','articulation hinge slider prop rig sweep joint',x=>g.rig.plan(x));
  add('rig.at','rig.plan','predicted','atS','articulation hinge prop rig scrub joint',
    (x,p)=>g.rig.at(p,x),'s');
  // rigShot.plan needs the reviewed INPUT spec, not the receipt. Guard the
  // upstream sweep separately before allowing its own camera calculation.
  add('rigShot.plan','rig.plan','planned','shot spec without rig','camera track articulated prop rig',
    (x,p,spec)=>g.rigShot.plan({...x,rig:spec}));
  add('rigShot.frame','rigShot.plan','predicted','atS','camera track articulated prop rig scrub',
    (x,p)=>g.rigShot.frame(p,x),'s');
  return ops;
}

export function install({GtaError,E}) {
  const need=(ok,why)=>{ if(!ok) throw new GtaError('workbench: '+why); };
  const globals={};
  for(const make of [edit,movement,sound,shake,follow,mechanics,shoot])
    Object.assign(globals,make({globals,GtaError}).globals);
  const ops=catalogue(globals);
  const books=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;

  function find(words='') {
    need(typeof words==='string' && words.length<=130,'search with a short phrase or exact operation');
    const q=words.trim().toLowerCase();
    const tokens=[...new Set(q.match(/[a-z0-9]+/g)??[])];
    const rows=[];
    for(const op of ops.values()) {
      const term=op.name.toLowerCase(), index=new Set((term.replace('.',' ')+' '+op.words).split(' '));
      const hits=tokens.filter(t=>index.has(t)).length;
      if(q && (/^[a-z]\w*\.\w+$/.test(q)?term!==q:!hits)) continue;
      const upstream=[];
      for(let name=op.from;name;name=ops.get(name).from) upstream.unshift(name);
      const feeds=[...ops.values()].filter(x=>x.from===op.name).map(x=>x.name);
      rows.push({use:op.name,upstream,feeds,input:op.input,optionalClock:op.time?'editTime.sample':null,hits});
    }
    rows.sort((a,b)=>b.hits-a.hits);
    return {...meta(),matches:rows.slice(0,16),omitted:Math.max(0,rows.length-16),
      guide:'Leads, not support. See help(use) for specs. from names the last upstream ID. A clock plus expected source replaces literal time, in the authored source timebase.'};
  }

  function order(nodes) {
    need(Array.isArray(nodes) && nodes.length>=1 && nodes.length<=12,'use 1–12 nodes');
    const byId=new Map(), sorted=[], visiting=new Set(), seen=new Set();
    for(const row of nodes) {
      need(record(row) && Object.keys(row).every(k=>['id','use','input','from','clock','source'].includes(k)) &&
        key(row.id) && !byId.has(row.id),'expected distinct short node IDs and known fields');
      const op=ops.get(row.use);
      need(op,'unknown model; see workbench.find()');
      need(op.from?key(row.from):!own(row,'from'),row.id+' needs '+(op.from?'from: '+op.from:'no from'));
      if(own(row,'clock')) {
        need(op.time && key(row.clock) && !own(row,'input') && typeof row.source==='string' &&
          row.source.length>0 && row.source.length<=64,row.id+' needs clock and expected source instead of time');
      } else {
        need(own(row,'input') && !own(row,'source'),row.id+' needs input');
        if(op.time || op.name==='editTime.sample') need(Number.isFinite(row.input),row.id+' needs a number');
        else need(record(row.input),row.id+' needs an input object');
      }
      if(op.name==='rigShot.plan') need(!own(row.input,'rig'),'rig comes from rig.plan only');
      byId.set(row.id,row);
    }
    function visit(id) {
      if(seen.has(id)) return;
      need(!visiting.has(id),'cyclic dependency');
      visiting.add(id);
      const n=byId.get(id);
      for(const [k,target] of [['from',ops.get(n.use).from],['clock','editTime.sample']]) if(own(n,k)) {
        need(byId.get(n[k])?.use===target,id+' needs '+target+' for '+k);
        visit(n[k]);
      }
      visiting.delete(id);
      seen.add(id);
      sorted.push(n);
    }
    for(const n of nodes) visit(n.id);
    return sorted;
  }

  function lookup(original) {
    const b=books.get(original);
    need(b && b.session===session(),'keep the original workbench report in this run');
    return b;
  }

  // The keyframe used for a prior-only source must stay before its cut.
  // Never apply output time to a source model, or silently switch scenes.
  function cue(n,op,clock) {
    const row=clock.report.rows[0];
    need(row.source===n.source,'clock '+n.clock+' mapped '+row.source+', expected '+n.source+
      '; check the cue or rebuild the source binding');
    const seconds=row.mode==='prior-only'?row.frames[0]/clock.fps:row.sourceS;
    return {value:seconds*(op.time==='ms'?1000:1),
      timing:{segment:row.segment,source:row.source,mode:row.mode,atS:seconds}};
  }

  function calculate(n,results) {
    const op=ops.get(n.use);
    const failed=[n.from,n.clock].filter(id=>id && results.get(id).state!=='modeled');
    if(failed.length) return {state:'skipped',waitingFor:failed,report:null};
    const parent=results.get(n.from);
    try {
      const {value,timing}=n.clock?cue(n,op,results.get(n.clock)):{value:structuredClone(n.input)};
      const report=op.call(value,parent?.report,op.name==='rigShot.plan'?structuredClone(parent.raw):undefined);
      const ok=report?.state===op.accept && !report.conflicts?.length && !report.checks?.violations?.length;
      const result={state:ok?'modeled':'blocked',report,timing};
      if(n.use==='rig.plan'||n.use==='editTime.plan') result.raw=n.input;
      if(n.use==='editTime.sample') result.fps=parent.raw.sources[report.rows[0].source].fps;
      if(!ok) result.reason=report.conflicts?.length?'sample conflicts':report.checks?.violations?.length?
        'sample violates a sound constraint':'inspect '+n.use+' result: '+report.state;
      return result;
    } catch(e) {
      return {state:'blocked',report:null,reason:String(e.message??'invalid model input').slice(0,180)};
    }
  }

  function evaluate(nodes,previous,dirty) {
    const sorted=order(nodes);
    const results=new Map(), rows=[], repair=[], evaluated=[], reused=[];
    for(const n of sorted) {
      if(!previous || dirty.has(n.from) || dirty.has(n.clock)) dirty.add(n.id);
      const value=dirty.has(n.id)?calculate(n,results):previous.results.get(n.id);
      results.set(n.id,value);
      if(!dirty.has(n.id)) reused.push(n.id);
      else if(value.state!=='skipped') evaluated.push(n.id);
      if(value.state==='blocked') repair.push(n.id);
      rows.push({id:n.id,use:n.use,state:value.state,modelState:value.report?.state??null,
        ...(value.reason?{reason:value.reason}:{}),...(value.waitingFor?{waitingFor:[...value.waitingFor]}:{}),
        ...(value.timing?{timing:{...value.timing}}:{})});
    }
    const state=!repair.length?'modeled':rows.some(r=>r.state==='modeled')?'partial':'blocked';
    // Trace missed deliverables to actual failures, not just the first
    // immediate blocker. Parallel failings can converge on a single sample.
    const frontier=repair.map(id=>{
      const affected=new Set([id]);
      for(const row of rows)
        if(row.waitingFor?.some(dep=>affected.has(dep))) affected.add(row.id);
      return {id,held:[...affected].slice(1)};
    });
    const book={...meta(),state,nodes:rows,repair,frontier,evaluated,reused};
    books.set(book,{session:session(),nodes,results});
    return book;
  }
  function rehearse(nodes) {return evaluate(data(nodes,need),null,new Set());}
  function repair(original,replacements) {
    const b=lookup(original), changes=data(replacements,need);
    need(record(changes) && Object.keys(changes).length,'give node IDs mapped to complete replacement inputs');
    const dirty=new Set(Object.keys(changes));
    for(const id of dirty) need(b.results.has(id),'unknown repair node');
    // A series of small repairs must not bypass the whole graph's limits.
    const updated=b.nodes.map(n=>dirty.has(n.id)?{...n,input:changes[n.id]}:n);
    return evaluate(data(updated,need),b,dirty);
  }
  function read(original,id) {
    const b=lookup(original);
    need(key(id) && b.results.has(id),'unknown node ID');
    const {state,report,reason,waitingFor,timing}=b.results.get(id);
    return {id,use:b.nodes.find(n=>n.id===id).use,state,report:structuredClone(report),
      ...(reason?{reason}:{}),...(waitingFor?{waitingFor:[...waitingFor]}:{}),
      ...(timing?{timing:{...timing}}:{}),...meta()};
  }
  return {globals:{workbench:{find,rehearse,repair,read}}};
}
