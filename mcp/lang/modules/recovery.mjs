// A postmortem, not a plan executor. Combine bounded evidence from different
// instruments, preserve what was checked, and require a new read after rollback.
import { isNativeError, isProxy } from 'node:util/types';
import { isDeepStrictEqual as same } from 'node:util';
import { install as intents } from './correct.mjs';

const example = `const take = x => continuity.analyse([0,x].map((n,i) => ({
  startMs:100*i, endMs:100*i, poses:{lead:{pos:[n,0,0],rotDeg:[0,0,0]}}
})), {sequence:[{role:"lead",metric:"travelM",min:2}]});
const p = recovery.assess({move:{use:"continuity.analyse", report:take(1)}});`;
const common = {
  tags:['recovery','troubleshoot','failed','undo','retry','readback','evidence','rollback','revert'],
  returns:'{state, decision, next, remaining, stages, readings, source:"supplied", executed:false, semanticVerdict:null}',
  required:['state','decision','remaining','source','executed','semanticVerdict'],
};
export const api = [{
  ...common, name:'recovery.assess',
  sig:'recovery.assess(stages, {watch={}, journal?: object, budget=2}={})',
  summary:'Offline after a take. Pass 1–8 named {use,report} stages: continuity.analyse, blocking.check, blocking.take (declare callback method), sightlines.compare, capture.observe or capture.colourChange. Optional watch maps names to {before,now,target?,tol?}; omit target to protect a control. Only a scoped journal:{token,changes} matching intent.journals can suggest revert. Advice only: check missing evidence, retry a missed test, retain, revert or stop. Budget 0–3 follow-ups. No actions, game requests or visual judgement. See docs/recovery.md.',
  example: example+' return p',
},{
  ...common, name:'recovery.verify',
  sig:'recovery.verify(original, {reports?: object, readings?: any, undo?: object})',
  summary:'Offline. Use a check/retry result once in this script. Recheck ALL stages by name in reports (raw results) and ALL watch values in readings. On revert instead pass the exact intent.undo result in undo and every reread in readings. Compare against the private original criteria or baselines; missing evidence never passes. No undo is run. Supplied evidence cannot prove freshness, identity or unmeasured effects.',
  example: example+' return recovery.verify(p,{reports:{move:take(3)}})',
}];
export const checks = [{
  name:'recovery: distinguish an unwitnessed beat from a counterexample and evaluate the next take offline',
  code:example+' return p.state === "not_observed" && p.decision === "retry" && recovery.verify(p,{reports:{move:take(3)}}).decision === "retain"',
}];

const arr = Array.isArray;
const record = v => v !== null && typeof v === 'object' && !arr(v);
const num = Number.isFinite;
const positive = n => Number.isSafeInteger(n) && n > 0;
const empty = a => arr(a) && !a.length;
const nonempty = a => arr(a) && a.length > 0;
const clean = r => r.ok !== false && !r.reason && !r.error && !r.truncated;
const keys = o => Object.keys(o).sort();
const own = (o,k) => record(o) && !isProxy(o) ? Object.getOwnPropertyDescriptor(o,k)?.value : undefined;
const exceptionalCallback = Symbol('exceptional take callback');

// Reports may contain optional undefined fields from the actual methods. Never
// inspect getters or execute toJSON; snapshot only own, finite, bounded data.
function snapshot(input, need, takeResultAt) {
  let left = 30000, chars = 500000;
  function copy(v, depth, path, onException) {
    if (!onException && takeResultAt?.(path)) {
      let exceptional = false;
      const value = copy(v,depth,null,() => { exceptional = true; });
      return exceptional ? exceptionalCallback : value;
    }
    need(--left >= 0 && depth <= 20, 'evidence too large or cyclic');
    if (v == null || typeof v === 'boolean' || num(v)) return v;
    if (typeof v === 'string') { need((chars -= v.length) >= 0, 'too much text'); return v; }
    need(typeof v === 'object' && !isProxy(v), 'expected data, not code');
    // A native Error can occur inside an actual blocking.take callback result.
    // Drop that result as evidence; never read the exception's fields or stack.
    if (onException && isNativeError(v)) { onException(); return undefined; }
    const names = Reflect.ownKeys(v), a = arr(v), proto = Object.getPrototypeOf(v);
    if (a) need(names.pop() === 'length' && names.length === v.length, 'expected a dense array');
    else need(!proto || (!isProxy(proto) && Object.getPrototypeOf(proto) === null), 'expected a plain record');
    const out = a ? [] : Object.create(null);
    for (const [i,k] of names.entries()) {
      const field = Object.getOwnPropertyDescriptor(v,k);
      need(typeof k === 'string' && k.length <= 128 && (!a || k === String(i)) &&
        field.enumerable && 'value' in field, 'expected enumerable data fields');
      out[k] = copy(field.value,depth+1,takeResultAt && !onException ? [...path,k] : null,onException);
    }
    return out;
  }
  return copy(input,0,takeResultAt ? [] : null);
}

const observed = reason => ({state:'observed',reason});
const unsure = reason => ({state:'inconclusive',reason});
const conflict = reason => ({state:'contradicted',reason});
const miss = reason => ({state:'not_observed',reason});
const stop = reason => ({...unsure(reason),stop:true});

function validRule(r,roles) {
  return r && roles.includes(r.role) && ['travelM','turnDeg','distanceM','driftM','twistDeg'].includes(r.metric) &&
    (num(r.min) || num(r.max)) && arr(r.range) && r.range.length === 2 && r.range.every(num) && r.range[0] <= r.range[1];
}
function motion(r) {
  if (!arr(r.always) || !arr(r.sequence)) return unsure('collect pose rules and witnesses');
  const violation = r.always.find(a => a?.state === 'contradicted');
  if (violation && Number.isInteger(violation.at) && violation.at >= 0 && violation.at < r.sampled && num(violation.value))
    return {...conflict('sampled invariant broken'),at:violation.at,value:violation.value};
  if (!clean(r) || !['provided','game','simulator'].includes(r.source) || !positive(r.sampled) || !nonempty(r.roles) ||
      r.sampled < 2 || r.requested !== r.sampled || !empty(r.gaps) ||
      !(r.always.length + r.sequence.length) || !r.always.every(a => a?.state === 'observed' && validRule(a,r.roles) &&
        a.range[0] >= (a.min ?? 0) && a.range[1] <= (a.max ?? Infinity)))
    return unsure('incomplete pose sample, gap or missing invariant');
  let last = -1;
  for (const [i,b] of r.sequence.entries()) {
    if (b?.state === 'not_observed' && r.state === 'not_observed') return {...miss('ordered beat not witnessed'),beat:i};
    const w = b?.witness;
    if (b?.state !== 'observed' || !nonempty(b.all) || !b.all.every(a => validRule(a,r.roles)) ||
        !Number.isInteger(b.holdMs) || b.holdMs < 0 || !Number.isInteger(w?.from) || !Number.isInteger(w.to) ||
        w.from <= last || w.from > w.to || w.to >= r.sampled || !num(w.spanMs?.min) || !(w.spanMs.min >= b.holdMs))
      return unsure('ordered timing is ambiguous or incomplete');
    last = w.to;
  }
  return r.state === 'observed' ? observed('sampled constraints held') : unsure('check pose report');
}

function marks(r) {
  if (nonempty(r.conflicts)) return conflict('measured clearance violated');
  const roles = record(r.roles) ? Object.values(r.roles) : [];
  const measured = a => num(a?.posErrorM) && num(a.headingErrorDeg) && !a.reason && a.faceErrorDeg !== null;
  if (roles.some(a => measured(a) && a.ok === false)) return conflict('measured pose outside tolerance');
  return clean(r) && r.ok === true && r.state === 'verified' && empty(r.problems) && empty(r.conflicts) &&
    roles.length && roles.every(a => measured(a) && a.ok === true && a.handle)
    ? observed('one pose sample') : unsure('reconfirm identities, marks and facing');
}

function sightlines(r) {
  if (!clean(r) || !['game','simulator'].includes(r.source) || r.state !== 'sampled' || !r.subject ||
      r.boundsStable !== true || !positive(r.rays) || !nonempty(r.views) || !arr(r.reviewOrder))
    return unsure('need stable sampled bounds and complete probes, not a box plan');
  if (r.views.some(v => !arr(v?.samples) || v.samples.some(p => !p || ['unknown','not-probed'].includes(p.result))))
    return unsure('unresolved line sample');
  if (!r.reviewOrder.length) return miss('no sampled candidate for review');
  const view = r.views[r.reviewOrder[0]];
  return view?.frame === 'inside' && view.index === r.reviewOrder[0] && r.rays >= (r.through ? 10 : 5) &&
    (view.clearance !== false || (r.through && view.expectedApproach === true)) &&
    view.samples.length === 5 && view.samples.every(p => r.through ? p.result === 'layer-only' && p.layer === 'ahead' : p.result === 'miss')
    ? {...observed('candidate for picture review only'),view:view.index} : unsure('shortlist lacks matching samples');
}

function capture(r) {
  if (!clean(r) || r.via !== 'helper' || r.state !== 'captured' || r.stopped || !positive(r.requested) ||
      r.requested !== r.attached || r.requested !== r.frames?.length || !arr(r.frames))
    return unsure('obtain all requested helper frames');
  let clock = 0, index = 0;
  for (const f of r.frames) {
    if (f?.fresh !== true || f.repeated || !empty(f.issues) || f.delta?.skipped || !positive(f.image) ||
        !positive(f.index) || f.index <= index || !num(f.clockMs) || f.clockMs <= clock ||
        !num(f.requestedMs) || f.requestedMs >= f.clockMs || !num(f.receivedMs) || f.receivedMs < f.clockMs-0.1 ||
        !(f.receivedMs-f.clockMs <= r.settings?.maxAgeMs) || f.camera?.status !== 'verified' || f.crop !== 'client')
      return unsure('check capture timing, crop, camera and issues');
    clock = f.clockMs; index = f.index;
  }
  return {...observed('reported fresh frames, not their meaning'),clock};
}

function tint(r) {
  if (r.state !== 'measured' || !arr(r.issues)) return unsure('reacquire matched fixed-view observations');
  if (r.backToBaseline === false || (num(r.applied?.control?.driftFraction) &&
      r.applied.control.driftFraction > r.settings?.maxDrift))
    return {...conflict('control or restoration drifted'),stop:true};
  if (!clean(r) || r.issues.length || !num(r.score) || !num(r.settings?.minFraction) ||
      !num(r.applied?.control?.driftFraction) || !(r.applied.control.driftFraction <= r.settings.maxDrift) ||
      !(r.backToBaseline === null || r.backToBaseline === true))
    return unsure('incomplete target/control comparison');
  if (r.isolatedGain === false && r.score < r.settings.minFraction) return conflict('measured gain below threshold');
  return r.isolatedGain === true && r.score >= r.settings.minFraction
    ? observed('isolated pixel gain only') : unsure('check gain and threshold');
}

const readers = new Map([
  ['continuity.analyse',motion], ['blocking.check',marks], ['sightlines.compare',sightlines],
  ['capture.observe',capture], ['capture.colourChange',tint],
]);
function evaluate(use,r,callback) {
  if (!record(r)) return use === 'blocking.take' ? stop('no take cleanup record') : unsure('missing report');
  const negative = r.semanticVerdict === false || r.visualConfirmed === false;
  if (use !== 'blocking.take') {
    const result = readers.get(use)(r);
    return negative ? {...result,...conflict('explicit negative visual report')} : result;
  }
  // A retired cast cannot be measured again, nor can a clean teardown
  // establish what the callback did. Never extract undo from the envelope.
  if (r.cleanup?.ok !== true || r.cleanup.uncertain !== false || !empty(r.cleanup.failed) || r.undo !== null)
    return stop('reconcile take receipts and verify absence before another edit; no bulk cleanup');
  if (negative) return conflict('explicit negative visual report');
  if (r.result === exceptionalCallback)
    return stop('callback returned an exception; inspect the original take and assess a new one independently');
  const before = evaluate('blocking.check',r.check);
  if (before.state !== 'observed') return before;
  const inner = evaluate(callback,r.result);
  if (inner.state !== 'observed') return {...inner,callback};
  return clean(r) && r.ok === true && r.state === 'completed' && r.plan?.ok === true && record(r.plan.marks)
    ? {...inner,callback} : unsure('take did not complete cleanly');
}

// Keep comparable questions across retries. A newly staged cast may have
// different handles; an existing blocking.check cast may not.
function signature(use,r,callback) {
  if (!record(r)) return null;
  if (use === 'continuity.analyse') {
    const rule = a => a && [a.role,a.metric,a.relativeTo,a.min,a.max];
    if (arr(r.always) && arr(r.sequence)) return [r.source,r.roles,r.maxGapMs,r.always.map(rule),
      r.sequence.map(b => [b?.holdMs,arr(b?.all) && b.all.map(rule)])];
  }
  if (use === 'blocking.check' && record(r.roles)) return keys(r.roles).map(k => [k,r.roles[k]?.handle]);
  if (use === 'sightlines.compare' && r.subject) return [r.source,r.subject,r.through];
  if (use === 'capture.observe' && r.settings) return [r.process,r.requested,r.settings];
  if (use === 'capture.colourChange' && r.settings) return [r.settings,r.backToBaseline != null];
  if (use === 'blocking.take' && r.plan?.marks) return [r.plan.marks,
    callback === 'blocking.check' ? null : signature(callback,r.result)];
  return null;
}

const vector = v => arr(v) && [2,3].includes(v.length) && v.every(num);
const compatible = (a,b) => vector(a) ? vector(b) && a.length === b.length :
  num(a) ? num(b) : ['boolean','string'].includes(typeof a) && typeof a === typeof b;
const matches = (a,b,tol) => vector(a) ? Math.hypot(...a.map((v,i)=>v-b[i])) <= tol :
  num(a) ? Math.abs(a-b) <= tol : a === b;
function read(watch,values,restore=false) {
  return Object.entries(watch).map(([id,{before,target,tol=0}]) => {
    const guard = target === undefined, value = values[id], known = compatible(before,value);
    return {id,guard,changed:known ? !matches(before,value,tol) : null,
      state:!known ? 'inconclusive' : matches(restore || guard ? before : target,value,tol) ? 'observed' : 'contradicted'};
  });
}
function verdict(rows) {
  return ['contradicted','inconclusive','not_observed'].find(state => rows.some(r => r.state === state)) ?? 'observed';
}
const advice = {
  'continuity.analyse':'Inspect the witness window; sample a new take with the same constraints and tighter spacing.',
  'blocking.check':'Reconfirm the same subjects and measured gaps; compare poses against the original marks.',
  'blocking.take':'Inspect the callback and receipts. Do not reuse retired actors; assess the next take independently.',
  'sightlines.compare':'Check stability and loading, then compare alternative angles for the same subject. Review actual frames separately.',
  'capture.observe':'Check the helper and image budget, then collect a later clean sample under the same settings.',
  'capture.colourChange':'Check the control, locked pose and timing; compare the same regions and thresholds again.',
};
const report = {source:'supplied',executed:false,semanticVerdict:null};

export function install(ctx) {
  const {GtaError,s,E} = ctx, tickets = new WeakMap();
  const need = (condition,msg) => { if (!condition) throw new GtaError('recovery: '+msg); };
  function fields(o,allowed) {
    need(record(o) && keys(o).every(k => allowed.includes(k)), 'expected only '+allowed.join(', '));
  }
  function names(o,min,max) {
    need(record(o) && keys(o).length >= min && keys(o).length <= max &&
      keys(o).every(k => /^[a-z][\w-]{0,31}$/i.test(k) && !(k in Object.prototype) && k !== 'then'),
      'expected '+min+'..'+max+' named records');
  }
  // Same engine's private book, not a script-supplied list or a replaceable
  // global. Listing reads memory only. Never invoke a journal callback.
  const list = intents(ctx).globals.intent.journals;
  function active(journal) {
    return list().some(j => j.token === journal.token && same(j.changes,journal.changes));
  }
  function owner() {
    const h = s?.h;
    return [s?.controller,h?.pid,h?.instance,h?.game_build,!!h?.simulator];
  }
  function question(d, reports, values) {
    const {stages,watch,journal,budget,prior} = d;
    const readings = read(watch,values);
    const results = Object.entries(stages).map(([id,{use,callback}]) => {
      const r = reports[id], sig = signature(use,r,callback);
      let result = evaluate(use,r,callback);
      // A stale or retained cast receipt needs reconciliation, regardless of
      // how the candidate's callback evidence differs from the earlier take.
      if (sig && !(use === 'blocking.take' && result.stop)) {
        if (d.criteria[id] && !same(sig,d.criteria[id])) result = stop('different question, subject or source');
        else d.criteria[id] = sig;
      }
      if (result.clock !== undefined && result.clock <= (d.clocks[id] ?? 0)) result = unsure('old capture clock');
      if (result.clock !== undefined) d.clocks[id] = result.clock;
      const source = use === 'blocking.take' ? r?.result?.source : r?.source;
      return {id,use,...result,...(['game','simulator','provided','supplied'].includes(source) && {reportedSource:source})};
    });
    const all = [...results,...readings], state = verdict(all);
    const passed = all.filter(x => x.state === 'observed').map(x => x.id);
    const lost = prior.filter(id => !passed.includes(id)), gained = passed.filter(id => !prior.includes(id));
    const out = {...report,state,remaining:budget,stages:results,readings,...(d.followup && {lost,gained})};
    function advise(decision,why,focus) {
      if (['revert','check','retry'].includes(decision))
        tickets.set(out,{...d,prior:passed,decision,followup:true});
      const next = {why};
      if (focus) Object.assign(next,{id:focus.id,check:focus.use ?? 'readback'});
      if (decision === 'revert') next.check = 'intent.undo';
      return Object.assign(out,{decision,next});
    }
    const blocked = results.find(x => x.stop);
    if (blocked) return advise('stop',blocked.reason,blocked);
    if (journal && !active(journal)) return advise('stop','Journal is no longer open and unchanged. Reconcile first.');
    const failed = all.filter(x => x.state !== 'observed');
    if (!failed.length) return advise('retain','Only the supplied checks held. Review footage and finish any scoped cleanup.');
    const damage = failed.find(x => (x.guard || lost.includes(x.id)) && x.state === 'contradicted');
    const pending = failed.find(x => x.state === 'inconclusive');
    if (damage || !budget) {
      if (journal) return advise('revert','After writers settle, confirm scope and use only the recorded journal. Reread all baselines.');
      return advise('stop',damage ? 'Control drift or regression without a scoped journal. Reconcile before continuing.'
        : 'Observation budget spent. No scoped revert available.',damage ?? pending ?? failed[0]);
    }
    const focus = pending ?? failed[0];
    return advise(pending ? 'check' : 'retry',advice[focus.use] ??
      'Recheck the named measurement against its original baseline and target.',focus);
  }

  function assess(stages,options={}) {
    [stages,options] = snapshot([stages,options],need,p =>
      p.length === 4 && p[0] === '0' && p[2] === 'report' && p[3] === 'result' &&
      own(own(stages,p[1]),'use') === 'blocking.take');
    fields(options,['watch','journal','budget']);
    const {watch={},journal,budget=2} = options;
    names(stages,1,8); names(watch,0,12);
    need(Number.isInteger(budget) && budget >= 0 && budget <= 3,'budget must be 0..3');
    const reports = Object.create(null), values = Object.create(null);
    for (const [id,stage] of Object.entries(stages)) {
      fields(stage,['use','report','callback']);
      const {use,callback} = stage;
      need(use === 'blocking.take' ? readers.has(callback) : readers.has(use) && callback === undefined,
        'use a supported result; blocking.take needs a supported callback method');
      reports[id] = stage.report;
      delete stage.report;
    }
    for (const [id,row] of Object.entries(watch)) {
      fields(row,['before','now','target','tol']);
      const {before,now,target,tol=0} = row;
      need(!Object.hasOwn(stages,id) && compatible(before,before) && (target === undefined || compatible(before,target)) &&
        num(tol) && tol >= 0 && (tol === 0 || num(before) || vector(before)), 'distinct names and comparable baselines required');
      values[id] = now;
    }
    if (journal !== undefined) {
      fields(journal,['token','changes']);
      need(keys(watch).length && typeof journal.token === 'string' && journal.token.startsWith('undo:') &&
        nonempty(journal.changes) && journal.changes.every(x => typeof x === 'string' && x.length) && active(journal),
        'supply watched baselines and an exact nonempty open journal for this session');
    }
    return question({stages,watch,budget,journal,owner:owner(),prior:[],criteria:{},clocks:{}},reports,values);
  }

  function verify(original,options) {
    const d = tickets.get(original);
    need(d && owner().every((v,i) => v === d.owner[i]) && !s?.lost, 'use an unused check, retry or revert from this script and session');
    const reverting = d.decision === 'revert';
    const input = snapshot(options,need,reverting ? undefined : p =>
      p.length === 3 && p[0] === 'reports' && p[2] === 'result' && d.stages[p[1]]?.use === 'blocking.take');
    fields(input,reverting ? ['readings','undo'] : ['readings','reports']);
    const {readings={},reports={},undo} = input;
    fields(readings,keys(d.watch));
    fields(reports,keys(d.stages));
    tickets.delete(original);
    if (!reverting) return question({...d,budget:d.budget-1},reports,readings);

    const {journal:j} = d, h = E?.bridge?.hello;
    const session = !h || !s || h.pid === s.h?.pid && h.instance === s.h?.instance && h.game_build === s.h?.game_build && !!h.simulator === !!s.h?.simulator;
    const closed = session && !list().some(x => x.token === j.token);
    const replay = closed && undo?.token === j.token && undo.ok === true && clean(undo) && undo.state === undefined && empty(undo.failed) &&
      arr(undo.checked) && same(undo.undone,[...j.changes].reverse());
    const rows = read(d.watch,readings,true);
    const state = verdict(rows) === 'contradicted' ? 'baseline_missed' :
      replay && verdict(rows) === 'observed' ? 'baseline_matched' : 'unconfirmed';
    return {...report,state,decision:'stop',remaining:0,stages:[],readings:rows,replay,
      next:{why:state === 'baseline_matched' ? 'Only the supplied baselines matched. Inspect unmeasured effects separately.'
        : 'Reconcile the scoped journal and all original readbacks before any further changes.'}};
  }
  return {globals:{recovery:{assess,verify}}};
}
