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
  sig: 'await game.worksheet(brief, { obligations = [], readOnly = false, requireUndo = false } = {})',
  returns: '{ planState, blockerCount, clauses, obligations, briefHash, source:"provided", gameActions:false, semanticVerdict:null, limits }',
  tags: ['offline', 'brief', 'constraints', 'requirements', 'evidence', 'rehearsal', 'blocker', 'worksheet'],
  summary: 'Keep exact obligation spans in the original prose brief and separately test caller-supplied geometry or tone hypotheses. Optional obligations: up to 12 {id,span:[start,end],check?:{method,args?}}. One span lies inside one plan review clause; use brief.slice(...span). See docs/scene-worksheet.md for the four supported pure checks. No proposed game actions or live claims, and original game.plan blockers never clear here. Re-run with new fixture args after a miss.',
  example: 'return await game.worksheet("Arrange a curved row of florists with an open aisle; then show their labels are readable")',
}];

const digest = text => createHash('sha256').update(text, 'utf16le').digest('hex');
const dict = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const whole = Number.isSafeInteger;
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

class WorksheetInputError extends Error {}

export function worksheet(brief, input, registry, GtaError = WorksheetInputError) {
  const need = (ok, why) => { if (!ok) throw new GtaError('game.worksheet: ' + why); };
  need(typeof brief === 'string' && brief.length <= 600 && !!brief.trim(), 'give an original prose brief of 1–600 characters');
  const spec = snapshot(input,need);
  const fields = (o, keys, label) => need(dict(o) && Object.keys(o).every(k => keys.includes(k)), 'invalid ' + label + ' fields');
  fields(spec,['obligations','readOnly','requireUndo'],'options');
  const {obligations=[],readOnly=false,requireUndo=false} = spec;
  need(typeof readOnly === 'boolean' && typeof requireUndo === 'boolean', 'plan flags must be booleans');
  need(Array.isArray(obligations) && obligations.length <= 12, 'at most 12 obligations');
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
    fields(item,['id','span','check'],'obligation');
    const {id,span,check} = item;
    need(typeof id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(id) && !ids.has(id),'give distinct short lowercase ids');
    ids.add(id);
    need(Array.isArray(span) && span.length === 2 && span.every(whole) && span[0] < span[1], 'give a nonempty exact span');
    const clause = clauses.find(c => span[0] >= c.span[0] && span[1] <= c.span[1]);
    need(clause && !!brief.slice(...span).trim(), 'span must be inside one nonempty review clause');
    const row = {id,clause:clause.clause,span,obligation:'open'};
    if (check === undefined) return {row};
    fields(check,['method','args'],'check');
    const rule = choices.get(check.method);
    need(rule,'choose blocking.plan, blocking.fit, coverage.edit or capture.matchTones');
    need(!Object.hasOwn(check,'args') || Array.isArray(check.args) && check.args.length === rule.arity, 'wrong number of args for ' + check.method);
    row.check = {method:check.method,scope:rule.scope};
    return {row,args:check.args};
  });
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
  return {
    planState:plan.state, blockerCount:plan.blockers.length, briefHash,
    source:'provided', gameActions:false, semanticVerdict:null,
    clauses:clauses.map(c => ({...c,unassigned:unassigned(c.span,resultRows.filter(r => r.clause === c.clause))})),
    obligations:resultRows,
    limits:[
      'Ask game.plan with this same brief and flags for the original blockers. This worksheet never removes one, returns steps, or suggests a shorter executable brief.',
      'Unassigned ranges mean only that no caller tagged the text. Assigned ranges can still contain unchecked requirements. Every original obligation stays open.',
      'A supplied-model result applies only to its declared data and tolerances. It does not establish a real scene fact, readiness, permission, visual effect or safe cleanup.',
      'All indices are unchanged JavaScript string offsets. The hash identifies those code units, not evidence authenticity or confidentiality.',
    ],
  };
}

export function install({GtaError}) {
  return {into:{game:{async worksheet(brief, options = {}) {
    const {API} = await import('../api.mjs');
    return worksheet(brief,options,API,GtaError);
  }}}};
}
