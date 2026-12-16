// Join a creative brief to caller-authored evidence questions without
// replacing it with a narrower plan, or treating a fixture as game evidence.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import { planScene } from './plan.mjs';
import { install as blocking } from './blocking.mjs';
import { install as coverage } from './coverage.mjs';
import { install as tone } from './tone_match.mjs';

export const api = [{
  name: 'game.worksheet',
  sig: 'await game.worksheet(brief, { obligations = [], receipts = [], readOnly = false, requireUndo = false } = {})',
  returns: '{ planState, blockerCount, clauses, obligations, briefHash, unlinked?, runtimeTrusted?, source:"provided", gameActions:false, semanticVerdict:null, limits }',
  tags: ['offline', 'brief', 'constraints', 'requirements', 'evidence', 'rehearsal', 'blocker', 'worksheet'],
  summary: 'Keep exact obligation spans in the original prose brief and separately test caller-supplied geometry or tone hypotheses. Optional obligations: up to 12 {id,span:[start,end],check?:{method,args?}}. One span lies inside one plan review clause; use brief.slice(...span). See docs/scene-worksheet.md for the four supported pure checks. No proposed game actions or live claims, and original game.plan blockers never clear here. Optional witness:{role,spanMs,channel} names a proposed evidence question. Up to 16 unauthenticated receipts from another run can be indexed by the exact returned reference; keep dispatch, measurements, manual appearance, and separate sources/takes apart. Re-run with new fixture args after a miss.',
  example: 'return await game.worksheet("Arrange a curved row of florists with an open aisle; then show their labels are readable")',
}];

const digest = text => createHash('sha256').update(text, 'utf16le').digest('hex');
const dict = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const whole = Number.isSafeInteger;
const roleName = x => typeof x === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const timeSpan = x => Array.isArray(x) && x.length === 2 && x.every(n => whole(n) && n >= 0 && n <= 60000) && x[0] < x[1];
// Reviewed lookup names, not an ordered workflow. None may execute because
// a receipt claims success, and no effecting candidate appears here.
const channels = new Map([
  ['travel', ['journey.watch', 'continuity.analyse', 'composition.audit']],
  ['hold', ['continuity.analyse', 'composition.audit']],
  ['mark', ['setLayout.check', 'blocking.check']],
  ['framing', ['composition.audit', 'coverage.audit']],
  ['appearance', ['capture.observe']],
  ['cleanup', ['recovery.verify', 'game.handoff']],
]);
const sources = new Set(['provided','fixture','simulator','game']);
const kinds = new Set(['dispatch','measurement','manual']);
const verdicts = new Set(['supports','contradicts','unknown']);
const choices = new Map([
  ['blocking.plan', {arity:1, scope:'Supplied footprint circles and spacing only. Not a real arrangement or walkable aisle.'}],
  ['blocking.fit', {arity:2, scope:'Supplied shift/turn candidates against fixed circles only. Not proof of a usable set.'}],
  ['coverage.edit', {arity:1, scope:'Supplied boxes, views, declared cut/axis rules and samples only. Not visibility, gaze or playback.'}],
  ['capture.matchTones', {arity:3, scope:'Supplied regional 8-bit luma summaries and thresholds only. Not colour, identity or image authentication.'}],
]);

// The caller must pass data, not live wrappers, getters, toJSON, callbacks or
// dynamic methods. Bound copying and later analysis per call (all fixtures
// together). A plain-object copy with normal arrays works in the reused solvers.
function snapshot(value, need) {
  let nodes = 12000, chars = 90000;
  function copy(v, depth) {
    need(--nodes >= 0 && depth <= 16, 'fixture data too large or cyclic');
    if (v === null || typeof v === 'boolean' || Number.isFinite(v)) return v;
    if (typeof v === 'string') {
      need((chars -= v.length) >= 0, 'too much fixture text');
      return v;
    }
    need(typeof v === 'object' && v !== null && !isProxy(v), 'expected plain JSON data');
    const a = Array.isArray(v), proto = Object.getPrototypeOf(v);
    need(a || proto === null || !isProxy(proto) && Object.getPrototypeOf(proto) === null, 'expected a plain record');
    const keys = Reflect.ownKeys(v);
    if (a) need(keys.pop() === 'length' && keys.length === v.length && v.length <= 2048, 'expected a bounded dense array');
    const out = a ? [] : Object.create(null);
    for (const [i,k] of keys.entries()) {
      const field = Object.getOwnPropertyDescriptor(v,k);
      need(typeof k === 'string' && k.length <= 128 && (chars -= k.length) >= 0 &&
        (!a || k === String(i)) && field.enumerable && 'value' in field, 'expected enumerable data fields');
      out[k] = copy(field.value, depth + 1);
    }
    return out;
  }
  return copy(value, 0);
}

function unassigned(span, rows) {
  const ranges = [];
  let at = span[0];
  for (const [start, end] of rows.map(r => r.span).sort((a,b) => a[0]-b[0] || a[1]-b[1])) {
    if (start > at) ranges.push([at,start]);
    at = Math.max(at,end);
  }
  if (at < span[1]) ranges.push([at,span[1]]);
  return ranges;
}

// Summarize the result of an actual local solver, not a caller-declared
// boolean. Never export fixture bodies, method errors, role names or media.
function review(method, report) {
  switch (method) {
    case 'blocking.plan':
      return { state: report.ok ? 'within-model' : 'outside-model', conflicts: report.conflicts.length };
    case 'blocking.fit':
      return { state: report.ok ? 'within-model' : 'outside-model', tested: report.tested, feasible: report.feasible,
        conflicts: report.plan.conflicts.length };
    case 'coverage.edit':
      return report.state === 'planned' ? { state:'within-model', beats:report.beats.length, cuts:report.cuts.length,
        unknownClearance:report.beats.filter(b => b.clearance === null).length } : { state:'outside-model', beat:report.blocked.beat };
    case 'capture.matchTones':
      return { state:report.state !== 'compared' ? 'inconclusive' : report.pick === null ? 'outside-model' : 'within-model',
        pick:report.pick, candidates:report.candidates.length };
  }
}

// The receipt's author has already evaluated the source and reported a
// verdict. This function checks only bookkeeping. It never trusts a passing
// assertion, opens media, derives a verdict from summaries or combines takes.
function indexReceipts(work, receipts, fields, need) {
  const slots = new Map(work.flatMap(({row})=>row.witness ? [[row.witness.ref,row.witness]] : []));
  const unlinked = {reference:0,scope:0,kind:0};
  const groups = new Map();
  for (const r of receipts) {
    fields(r,['ref','source','take','role','spanMs','channel','kind','verdict'],'receipt');
    need(typeof r.ref==='string' && /^[a-f0-9]{64}$/.test(r.ref) &&
      sources.has(r.source) && roleName(r.take) && roleName(r.role) && timeSpan(r.spanMs) &&
      channels.has(r.channel) && kinds.has(r.kind) && verdicts.has(r.verdict),'invalid receipt');
    const slot = slots.get(r.ref);
    if (!slot) { unlinked.reference++; continue; }
    if (r.role!==slot.role || r.channel!==slot.channel ||
        r.spanMs[0]!==slot.spanMs[0] || r.spanMs[1]!==slot.spanMs[1]) { unlinked.scope++; continue; }
    if (r.kind!==slot.kind) { unlinked.kind++; continue; }
    const key = JSON.stringify([r.ref,r.source,r.take]);
    let group = groups.get(key);
    if (!group) {
      group = {slot,source:r.source,take:r.take,labels:new Set()};
      groups.set(key,group);
    }
    group.labels.add(r.verdict);
  }
  for (const {slot,source,take,labels} of groups.values()) {
    const verdicts = ['contradicts','unknown','supports'].filter(x=>labels.has(x));
    // Keep incompatible reports from the same labelled take visible.
    slot.reports.push({source,take,verdicts});
  }
  return unlinked;
}

class WorksheetInputError extends Error {}

export function worksheet(brief, input, registry, GtaError = WorksheetInputError) {
  const need = (ok, why) => { if (!ok) throw new GtaError('game.worksheet: ' + why); };
  need(typeof brief === 'string' && brief.length <= 600 && !!brief.trim(), 'give an original prose brief of 1–600 characters');
  const spec = snapshot(input,need);
  const fields = (o, keys, label) => need(dict(o) && Object.keys(o).every(k => keys.includes(k)), 'invalid ' + label + ' fields');
  fields(spec,['obligations','receipts','readOnly','requireUndo'],'options');
  const {obligations=[],receipts=[],readOnly=false,requireUndo=false} = spec;
  need(typeof readOnly === 'boolean' && typeof requireUndo === 'boolean', 'plan flags must be booleans');
  need(Array.isArray(obligations) && obligations.length <= 12, 'at most 12 obligations');
  need(Array.isArray(receipts) && receipts.length <= 16, 'at most 16 receipts');
  const plan = planScene(brief,{readOnly,requireUndo},registry,GtaError);
  need(plan.source === 'heuristic' && plan.review?.length, 'need a prose brief within the planner’s clause limit');
  const clauses = plan.review.map(({clause,span,leads,unmet}) => ({clause,span,leads:leads ?? [],...(unmet && {unmet})}));
  const briefHash = digest(brief);

  // Exact reviewed bindings only. Create the pure readers without a bridge,
  // entity classes, ambient globals, timers, assets or writable state.
  // Never run an operation chosen by game.plan or by a heuristic.
  const staticListed = name => registry.some(entry => !entry.dynamic && entry.name === name);
  const {plan:layout,fit} = blocking({GtaError}).globals.blocking;
  const {edit} = coverage({GtaError}).globals.coverage;
  const {matchTones} = tone({GtaError}).into.capture;
  const checks = new Map([['blocking.plan',layout],['blocking.fit',fit],['coverage.edit',edit],['capture.matchTones',matchTones]]);
  const ids = new Set();
  const work = obligations.map(item => {
    fields(item,['id','span','check','witness'],'obligation');
    const {id,span,check,witness} = item;
    need(typeof id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(id) && !ids.has(id),'give distinct short lowercase ids');
    ids.add(id);
    need(Array.isArray(span) && span.length === 2 && span.every(whole) && span[0] < span[1], 'give a nonempty exact span');
    const clause = clauses.find(c => span[0] >= c.span[0] && span[1] <= c.span[1]);
    need(clause && !!brief.slice(...span).trim(), 'span must be inside one nonempty review clause');
    const row = {id,clause:clause.clause,span,obligation:'open'};
    if (witness !== undefined) {
      fields(witness,['role','spanMs','channel'],'witness');
      const {role,spanMs,channel} = witness;
      need(roleName(role) && timeSpan(spanMs) && channels.has(channel),
        'witness needs a role, increasing relative spanMs within 0..60000 and a reviewed channel');
      // Bind exact source text, policy, requirement identifier/span and evidence
      // question. Hash identifies that question, not a combination of reports.
      const ref = digest(JSON.stringify(['auteur.worksheet-witness/1',briefHash,readOnly,requireUndo,id,span,role,spanMs,channel]));
      row.witness = {ref,role,spanMs,channel,kind:channel==='appearance'?'manual':'measurement',
        consult:channels.get(channel).filter(staticListed),reports:[]};
    }
    if (check === undefined) return {row};
    fields(check,['method','args'],'check');
    const rule = choices.get(check.method);
    need(rule,'choose blocking.plan, blocking.fit, coverage.edit or capture.matchTones');
    need(!Object.hasOwn(check,'args') || Array.isArray(check.args) && check.args.length === rule.arity, 'wrong number of args for ' + check.method);
    row.check = {method:check.method,scope:rule.scope};
    return {row,args:check.args};
  });
  const unlinked = indexReceipts(work,receipts,fields,need);
  const withWitnesses = work.some(({row})=>row.witness) || receipts.length>0;
  const resultRows = work.map(({row,args}) => {
    if (!row.check) return {...row,review:'manual'};
    const {method} = row.check;
    if (!staticListed(method)) return {...row,review:'unavailable'};
    if (!args) return {...row,review:'needs-inputs'};
    try { return {...row,review:'supplied-model',reading:review(method,checks.get(method)(...args))}; }
    catch (e) {
      // Bad caller data does not swallow a programming/runtime failure.
      if (e?.constructor !== GtaError) throw e;
      return {...row,review:'invalid-inputs'};
    }
  });
  const result = {
    planState:plan.state, blockerCount:plan.blockers.length, briefHash,
    source:'provided', gameActions:false, semanticVerdict:null,
    ...(withWitnesses && {runtimeTrusted:false,unlinked}),
    clauses:clauses.map(c => ({...c,unassigned:unassigned(c.span,resultRows.filter(r => r.clause === c.clause))})),
    obligations:resultRows,
    limits:[
      'Ask game.plan with this same brief and flags for the original blockers. This worksheet never removes one, returns steps, or suggests a shorter executable brief.',
      'Unassigned ranges mean only that no caller tagged the text. Assigned ranges can still contain unchecked requirements. Every original obligation stays open.',
      'A supplied-model result applies only to its declared data and tolerances. It does not establish a real scene fact, readiness, permission, visual effect or safe cleanup.',
      'All indices are unchanged JavaScript string offsets. The hash identifies those code units, not evidence authenticity or confidentiality.',
      ...(withWitnesses ? [
        'Consult names are reference lookups, not an executable plan. Receipts match only the exact role, relative interval and channel; dispatch never counts as measurement or visual review.',
        'Reports are independent caller labels, not authenticated evidence. No pooling takes/sources, assessment of interval coverage, live or visual verdict, or authorized cleanup.',
      ] : []),
    ],
  };
  need(JSON.stringify(result,null,1).length <= 13000,'worksheet exceeds the response budget; return fewer tagged spans or receipts');
  return result;
}

export function install({GtaError}) {
  return {into:{game:{async worksheet(brief, options = {}) {
    const {API} = await import('../api.mjs');
    return worksheet(brief,options,API,GtaError);
  }}}};
}
