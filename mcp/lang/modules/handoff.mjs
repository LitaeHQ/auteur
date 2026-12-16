// A handoff is an index of reported evidence, never authority to act on an old scene.
// Project only known data fields: no callbacks, raw errors, paths, media, identifiers or undo tokens.
import { isProxy } from 'node:util/types';

const methods = [
  'game.readiness', 'world.survey', 'world.changes', 'continuity.watch', 'continuity.analyse',
  'capture.observe', 'capture.colourChange', 'coverage.audit', 'blocking.check', 'blocking.take',
  'intent.expect', 'intent.correct', 'intent.undo', 'materials.palette', 'materials.undoPalette',
];

export const api = [{
  name:'game.handoff', sig:'game.handoff(records, { source, revision, verification } = {})',
  returns:'{ schema, source:"supplied", reportedSource, revision, records, tests, gaps, next, executed:false, currentState:null, cleanupConfirmed:null, semanticVerdict:null }',
  required:['schema','source','records','tests','gaps','next','executed','currentState','cleanupConfirmed','semanticVerdict'],
  tags:['handoff','briefing','evidence','next agent','previous take','unknowns','provenance','test history','results'],
  summary:'Offline. Brief another agent on one previous take. Give 1–8 ordered {method,result} pairs with original results of ' +
    methods.join(', ') + '. Optional source (game, simulator, fixture or provided), revision (Git hex) and tools/verify format 2 verification object. Keeps numeric inputs, problems, frame links and failed checks, not free text, media, handles or tokens. Return the card alone. No game calls, files, replay, visual judgement or present-state inference.',
  example:'const r = await game.readiness("world.survey"); return game.handoff([{method:"game.readiness",result:r}])',
}];

// Reports may come straight from the script VM. Use own data descriptors even for arrays.
const object = x => x !== null && typeof x === 'object' && !isProxy(x);
const record = x => object(x) && !Array.isArray(x);
const get = (x,k) => object(x) ? Object.getOwnPropertyDescriptor(x,k)?.value : undefined;
const fields = (x,...keys) => Object.fromEntries(keys.map(k => [k,get(x,k)]));
const length = a => object(a) && Array.isArray(a) ? a.length : null;
const list = (a,max) => length(a) !== null && a.length <= max ? Array.from({length:a.length},(_,i) => get(a,i)) : null;
const pick = (x,allowed) => allowed.includes(x) ? x : null;
const bool = x => typeof x === 'boolean' ? x : null;
const num = (x,lo=0,hi=Number.MAX_SAFE_INTEGER) => Number.isFinite(x) && x >= lo && x <= hi ? x : null;
const count = (x,lo=0,hi) => Number.isSafeInteger(x) ? num(x,lo,hi) : null;
const positive = x => count(x,1);
const hex = (x,n) => typeof x === 'string' && x.length === n && /^[a-f0-9]+$/.test(x);
const reported = r => pick(get(r,'source'), ['game','simulator','fixture','provided','unavailable']);
const region = x => {
  const box = list(x,4);
  return box?.length === 4 && box.every(n => num(n,0,1) !== null) && box[0]<box[2] && box[1]<box[3] ? box : null;
};

function survey(r, ctx) {
  const {source,query,coverage,me,nearby} = fields(r,'source','query','coverage','me','nearby');
  const {session,runtime} = fields(source,'session','runtime');
  const nodes = list(nearby,12);
  const known = hex(session,32);
  if (known) ctx.sessions.add(session);
  const complete = bool(get(coverage,'complete'));
  const sample = nodes?.map(n => pick(get(n,'kind'),['ped','vehicle','object']));
  const kinds = pick(get(query,'kinds'),['all','peds','vehicles','objects']);
  const radius = num(get(query,'radius'),1,200), limit = count(get(query,'limit'),1,12);
  const receivedAtMs = positive(get(source,'receivedAtMs'));
  if (!known || !receivedAtMs || !sample || sample.includes(null) || !radius || !limit || !kinds ||
      get(r,'schema') !== 'auteur.survey/1' || get(source,'op') !== 'world.discover' || get(me,'kind') !== 'ped')
    ctx.gap('survey-incomplete');
  if (receivedAtMs && receivedAtMs <= ctx.lastSurvey) ctx.gap('survey-reused-or-unordered');
  if (receivedAtMs) ctx.lastSurvey = receivedAtMs;
  if (complete !== true || get(coverage,'engineComplete') !== true || get(coverage,'discarded') !== 0 ||
      get(coverage,'omitted') !== 0 || sample?.length > limit) ctx.gap('limited-survey');
  return { runtime:pick(runtime,['game','simulator']), build:positive(get(source,'build')), receivedAtMs,
    radius,limit,kinds,complete, playerDead:bool(get(me,'dead')), omitted:count(get(coverage,'omitted')),
    shown:sample ? Object.fromEntries(['ped','vehicle','object'].map(k => [k,sample.filter(x => x === k).length])) : null };
}

function continuity(r, analyse, ctx) {
  const state = pick(get(r,'state'),analyse ? ['observed','inconclusive','contradicted','not_observed'] : ['sampled','partial']);
  const sampled = count(get(r,'sampled')), requested = positive(get(r,'requested'));
  const out = { runtime:reported(r), state, sampled, requested, roles:length(get(r,'roles')),
    maxGapMs:positive(get(r,'maxGapMs')), gaps:length(get(r,'gaps')) };
  if (!sampled || sampled !== requested || out.gaps !== 0 || get(r,'reason') || !out.roles) ctx.gap('motion-sampling');
  if (!analyse) return out;
  const rules = list(get(r,'always'),12), beats = list(get(r,'sequence'),12);
  out.rules = rules?.length ?? null;
  out.beats = beats?.length ?? null;
  if (!rules || !beats || !(rules.length + beats.length)) ctx.gap('motion-rules-missing');
  const contradicted = rules?.findIndex(x => get(x,'state') === 'contradicted') ?? -1;
  const i = contradicted >= 0 ? contradicted : rules?.findIndex(x => get(x,'state') !== 'observed') ?? -1;
  const j = beats?.findIndex(x => get(x,'state') !== 'observed') ?? -1;
  if (i >= 0) {
    const rule = rules[i];
    out.firstProblem = { rule:i, metric:pick(get(rule,'metric'),['distanceM','driftM','twistDeg','travelM','turnDeg']),
      at:count(get(rule,'at')), value:num(get(rule,'value')), min:num(get(rule,'min')), max:num(get(rule,'max')) };
  }
  const witness = beats?.findIndex(b => get(b,'state') === 'observed') ?? -1;
  if (witness >= 0) {
    const beat = beats[witness], w = get(beat,'witness');
    out.firstWitness = {beat:witness,holdMs:count(get(beat,'holdMs')),from:count(get(w,'from')),to:count(get(w,'to'))};
    if (out.firstWitness.from === null || out.firstWitness.to === null || out.firstWitness.from > out.firstWitness.to ||
        out.firstWitness.to >= sampled) ctx.gap('motion-rules-missing');
  }
  if (j >= 0) out.firstMissingBeat = { beat:j, holdMs:count(get(beats[j],'holdMs')) };
  if (state !== 'observed' || i >= 0 || j >= 0) ctx.gap('motion-not-established');
  return out;
}

// Attachment numbers restart on every script. Even identical bytes may be legitimate
// stationary pictures. Link a measurement only by the exact tuple, never by image alone.
function frameKey(f) {
  const {image,clockMs,sha256} = fields(f,'image','clockMs','sha256');
  return count(image,1,12) && num(clockMs) && hex(sha256,64) ? image + ':' + clockMs + ':' + sha256 : null;
}
function observation(r,ctx,row) {
  const {process,settings} = fields(r,'process','settings');
  const frames = list(get(r,'frames'),4) ?? [];
  const requested = count(get(r,'requested'),1,4);
  const maxAgeMs = count(get(settings,'maxAgeMs'),1,2000);
  const state = pick(get(r,'state'),['captured','partial']);
  const build = positive(get(process,'build')), pid = positive(get(process,'pid'));
  const complete = state === 'captured' && get(r,'via') === 'helper' && !get(r,'stopped') &&
    !!pid && !!build && requested === frames.length && get(r,'attached') === requested;
  if (!complete) ctx.gap('capture-incomplete');
  if (pid) ctx.pids.add(pid);
  let eligible = complete;
  const samples = frames.map((f,i) => {
    const image = count(get(f,'image'),1,12), index = positive(get(f,'index'));
    const clockMs = num(get(f,'clockMs')), request = num(get(f,'requestedMs')), receipt = num(get(f,'receivedMs'));
    const age = num(get(f,'ageMs')), key = frameKey(f);
    const prev = ctx.lastFrame;
    const ordered = !prev || (image > prev.image && index > prev.index && clockMs > prev.clockMs && request >= prev.receipt);
    if (!ordered) ctx.gap('frames-reused-or-unordered');
    const issues = length(get(f,'issues')), fresh = bool(get(f,'fresh'));
    const lag = receipt - clockMs;
    const timed = maxAgeMs && clockMs && request !== null && receipt !== null && age !== null &&
      request < clockMs && clockMs-request <= maxAgeMs && lag >= -0.1 && lag <= maxAgeMs &&
      age <= maxAgeMs && age <= lag + 0.2;
    if (!timed || !fresh || get(f,'repeated') === true || !index || !key || issues !== 0 ||
        get(f,'crop') !== 'client' || get(get(f,'delta'),'skipped')) {
      ctx.gap('unreliable-frame');
      eligible = false;
    }
    eligible &&= ordered;
    ctx.lastFrame = {image,index,clockMs,receipt};
    // colourChange consumes only the last still of each complete burst.
    if (key) ctx.links.set(key,eligible && i === frames.length-1 && !ctx.links.has(key) ? row : null);
    return {image,index,clockMs,fresh,issues};
  });
  return {state,build,requested,maxAgeMs,region:region(get(settings,'region')),frames:samples};
}

// Preserve integer inputs to the score rather than a rounded percentage that can
// change a threshold decision. This does not rejudge or authenticate the pixels.
function pixelCounts(pair,ctx) {
  function sample(c) {
    const pixels = count(get(c,'pixels'),16,960*720);
    const gained = count(get(c,'gained'),0,pixels), drifted = count(get(c,'drifted'),0,pixels);
    if (!pixels || gained === null || drifted === null || gained > drifted) {
      ctx.gap('pixel-counts-incomplete');
      return null;
    }
    return {pixels,gained,drifted};
  }
  return {target:sample(get(pair,'target')),control:sample(get(pair,'control'))};
}

function colour(r,ctx,row) {
  const state = pick(get(r,'state'),['partial','measured']);
  const settings = get(r,'settings'), frames = list(get(r,'frames'),3) ?? [];
  const issues = length(get(r,'issues'));
  const isolatedGain = bool(get(r,'isolatedGain')), backToBaseline = bool(get(r,'backToBaseline'));
  // Defer the join: a duplicate observation later in the input invalidates a unique link.
  const refs = [];
  ctx.joins.push(() => {
    for (const f of frames) {
      const match = ctx.links.get(frameKey(f));
      refs.push(Number.isInteger(match) && match < row ? match : null);
    }
    if (refs.length < 2 || refs.some((n,i) => n === null || (i && n <= refs[i-1])) ||
        length(get(r,'images')) !== refs.length || frames.some((f,i) => get(f,'image') !== get(get(r,'images'),i)))
      ctx.gap('colour-frames-unlinked');
  });
  if (state !== 'measured' || issues !== 0 || isolatedGain !== true) ctx.gap('colour-not-isolated');
  if (frames.length !== 3 || backToBaseline !== true) ctx.gap('pixel-return-unknown');
  const rgb = list(get(settings,'rgb'),3);
  const out = {state,issues,isolatedGain,backToBaseline,target:region(get(settings,'target')),control:region(get(settings,'control')),
    rgb:rgb?.length === 3 && rgb.every(x => num(x,0,1) !== null) ? rgb : null,
    minGain:count(get(settings,'minGain'),12,255), minFraction:num(get(settings,'minFraction'),0,1), maxDrift:num(get(settings,'maxDrift'),0,1),
    observationRows:refs};
  if (!out.rgb || !out.target || !out.control || !out.minGain || out.maxDrift === null || !(out.maxDrift < out.minFraction))
    ctx.gap('colour-inputs-incomplete');
  if (state === 'measured') {
    out.applied = pixelCounts(get(r,'applied'),ctx);
    if (frames.length === 3) out.restoration = pixelCounts(get(r,'restoration'),ctx);
  }
  return out;
}

function correctionCleanup(r,ctx) {
  const reportedRounds = get(r,'rounds'), rounds = list(reportedRounds,64);
  if (reportedRounds === undefined) return null;
  if (!rounds || rounds.some(round => length(get(round,'unrecorded')) === null)) {
    ctx.gap('cleanup-risk'); // Do not assume too many or unreadable rounds are clean.
    return null;
  }
  const out = {rounds:rounds.length,unrecorded:0,failedRollbacks:0,rollbackProblems:0};
  for (const round of rounds) {
    out.unrecorded += length(get(round,'unrecorded'));
    const rollback = get(round,'rollback');
    if (rollback === undefined) continue;
    const problems = length(get(rollback,'failed'));
    if (get(rollback,'ok') !== true || problems !== 0) out.failedRollbacks++;
    out.rollbackProblems += problems ?? 0;
  }
  if (out.unrecorded || out.failedRollbacks) ctx.gap('cleanup-risk');
  return out;
}

function project(method,r,ctx,row) {
  const state = get(r,'state'), ok = bool(get(r,'ok'));
  const tokenPresent = get(r,'undo') === null ? false : typeof get(r,'undo') === 'string' ? true : null;
  switch (method) {
    case 'game.readiness': {
      const evidence = get(r,'evidence');
      const issues = length(get(r,'issues'));
      const codes = list(get(r,'issues'),32)?.map(i => get(i,'code')) ?? [];
      const busy = ['camera-busy','work-in-flight','recording-busy'].filter(k => codes.includes(k));
      if (busy.length || get(evidence,'camera') === 'busy') ctx.gap('busy-at-readiness');
      if (state !== 'observed' || reported(r) !== 'game' || get(r,'phase') !== 'player-readable' ||
          issues !== 0 || get(r,'liveWorldObserved') !== true) ctx.gap('readiness-not-observed');
      return {runtime:reported(r),state:pick(state,['observed','rehearsal','partial','blocked','offline-plan']),
        phase:pick(get(r,'phase'),['not-probed','unreachable','silent','status-unconfirmed','status-only','player-readable','session-lost']),
        build:positive(get(get(evidence,'status'),'build')),camera:pick(get(evidence,'camera'),['busy','idle','unknown']),busy,issues};
    }
    case 'world.survey': return survey(r,ctx);
    case 'world.changes': {
      const out = {compared:count(get(r,'compared')),playerChanged:bool(get(r,'playerChanged'))};
      for (const k of ['changed','notResampled','newlySeen','ambiguous']) out[k] = length(get(r,k));
      if (!out.compared || out.ambiguous !== 0 || out.notResampled !== 0 || out.playerChanged !== false) ctx.gap('identity-uncertain');
      return out;
    }
    case 'continuity.watch': case 'continuity.analyse': return continuity(r,method === 'continuity.analyse',ctx);
    case 'capture.observe': return observation(r,ctx,row);
    case 'capture.colourChange': return colour(r,ctx,row);
    case 'coverage.audit': {
      const frames = list(get(r,'frames'),12), beats = list(get(r,'beats'),12);
      const scope = pick(get(r,'scope'),['whole','pass']);
      // At most 24 cue batches plus 11 beats without cues (one beat has those cues).
      const maxWindows = 35, scoped = scope === 'pass';
      const passCount = scoped ? count(get(r,'passCount'),1,maxWindows) : null;
      const passIndex = passCount === null ? null : count(get(r,'passIndex'),0,passCount-1);
      const evidence = get(r,'evidence');
      const minImages = count(get(evidence,'minImages'),1,scoped ? 12 : maxWindows);
      const maxImages = count(get(evidence,'maxImages'),1,12);
      const matchedWindows = minImages === null ? null : count(get(evidence,'matchedWindows'),0,minImages);
      const counts = minImages !== null && maxImages !== null && matchedWindows !== null
        ? {minImages,matchedWindows,maxImages} : null;
      const badFrames = frames?.filter(f => get(f,'issue') || !positive(get(f,'image'))).length ?? null;
      const missing = beats?.findIndex(b => !length(get(b,'images')) ||
        !list(get(b,'cues'),24)?.every(c => positive(get(c,'image')))) ?? -1;
      const firstMissingBeat = missing < 0 ? null : scoped ? count(get(beats[missing],'beat'),0,11) : missing;
      const expected = scoped ? 'pass_sampled' : 'sampled';
      if (scoped) ctx.gap('coverage-subset-only');
      if (state !== expected || !frames?.length || !beats?.length ||
          (scope === null && get(r,'scope') !== undefined) ||
          badFrames !== 0 || missing >= 0 || get(r,'complete') !== true ||
          (scoped && (passIndex === null || beats.some(b => count(get(b,'beat'),0,11) === null))) ||
          (scope !== null && (!counts || matchedWindows !== minImages || minImages > maxImages ||
            matchedWindows > frames.length || frames.length > maxImages)))
        ctx.gap('coverage-incomplete');
      return {runtime:reported(r),state:pick(state,[expected,'inconclusive']),scope,
        ...(scoped && {passIndex,passCount}),evidence:counts,frames:frames?.length ?? null,
        badFrames,beats:beats?.length ?? null,firstMissingBeat};
    }
    case 'blocking.check': case 'blocking.take': {
      const take = method === 'blocking.take', check = take ? get(r,'check') : r;
      const out = {state:pick(state,take ? ['completed','failed'] : ['verified','partial']),ok,
        onMarks:bool(get(check,'ok')), conflicts:length(get(check,'conflicts')), problems:length(get(check,'problems'))};
      if (!out.onMarks || out.conflicts !== 0 || out.problems !== 0 || ok !== true) ctx.gap('blocking-unconfirmed');
      if (take) {
        const c = get(r,'cleanup');
        out.cleanup = {ok:bool(get(c,'ok')),uncertain:bool(get(c,'uncertain')),failed:length(get(c,'failed')),tokenPresent};
        if (!out.cleanup.ok || out.cleanup.uncertain !== false || out.cleanup.failed !== 0 || tokenPresent !== false) ctx.gap('cleanup-risk');
      }
      return out;
    }
    case 'intent.expect': case 'intent.correct': {
      const out = {ok,passed:length(get(r,'passed')),failed:length(get(r,'failed'))};
      if (!ok || out.failed !== 0 || !out.passed) ctx.gap('checks-incomplete');
      if (method === 'intent.correct') Object.assign(out,{state:pick(state,['verified','partial']),
        attempts:count(get(r,'attempts')),bestAttempt:count(get(r,'bestAttempt')),tokenPresent,cleanup:correctionCleanup(r,ctx)});
      return out;
    }
    case 'intent.undo': {
      const failed = length(get(r,'failed'));
      if (!ok || failed !== 0 || !length(get(r,'undone'))) ctx.gap('cleanup-risk');
      return {ok,failed,undone:length(get(r,'undone')),checked:length(get(r,'checked'))};
    }
    case 'materials.palette': {
      const isolation = bool(get(r,'isolationConfirmed'));
      if (!ok || state !== 'verified' || !isolation || !length(get(r,'controls'))) ctx.gap('binding-isolation-unconfirmed');
      const temporarySourcePresent = !!get(r,'temporarySource');
      const rawRollback = get(r,'rollback');
      const rollback = rawRollback === undefined ? null : {ok:bool(get(rawRollback,'ok')),
        pending:length(get(rawRollback,'pending')),problems:length(get(rawRollback,'problems'))};
      if (temporarySourcePresent || (rollback && (rollback.ok !== true || rollback.pending !== 0 || rollback.problems !== 0)))
        ctx.gap('cleanup-risk');
      return {state:pick(state,['refused','planned','verified','partial','failed']),ok,edits:length(get(r,'edits')),
        controls:length(get(r,'controls')),isolation,problems:length(get(r,'problems')),tokenPresent,temporarySourcePresent,rollback};
    }
    case 'materials.undoPalette': {
      const pending = length(get(r,'pending')), problems = length(get(r,'problems'));
      if (!ok || state !== 'verified' || pending !== 0 || problems !== 0 || tokenPresent !== false) ctx.gap('cleanup-risk');
      return {state:pick(state,['verified','partial']),ok,pending,problems,restored:length(get(r,'restored')),tokenPresent};
    }
  }
}

// tools/verify's entries are success-only credits. Count the checks themselves, and
// only exact invocations (not method mentions). A failure does not locate a cause.
function history(v, used, ctx, fail) {
  if (v === undefined) { ctx.gap('no-check-history'); return null; }
  const checks = get(v,'checks'), build = positive(get(v,'game_build'));
  if (!build || get(v,'format') !== 2 || !record(checks)) fail('expected a format 2 verification report');
  const keys = Object.keys(checks);
  if (keys.length > 1024) fail('select at most 1024 verification checks');
  const rows = new Map();
  let unclassified = 0;
  for (const k of keys) {
    const {invoked,ok,where,at} = fields(get(checks,k),'invoked','ok','where','at');
    const names = list(invoked,512);
    if (!names || !names.every(n => typeof n === 'string') || bool(ok) === null || !['sim','game'].includes(where) ||
        typeof at !== 'string' || at.length !== 24 || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) {
      unclassified++;
      continue;
    }
    for (const method of new Set(names)) {
      if (!used.has(method)) continue;
      const key = method + ':' + where;
      if (!rows.has(key)) rows.set(key,{method,where,passed:0,failed:0,latest:null,lastFailure:null});
      const row = rows.get(key);
      row[ok ? 'passed' : 'failed']++;
      if (!row.latest || at > row.latest) row.latest = at;
      if (!ok) {
        ctx.gap('failed-check');
        if (!row.lastFailure || at > row.lastFailure) row.lastFailure = at;
      }
    }
  }
  if (unclassified) ctx.gap('unclassified-checks');
  if (ctx.builds.size && !ctx.builds.has(build)) ctx.gap('check-build-differs');
  const missing = [...used].filter(m => !rows.has(m + ':sim') && !rows.has(m + ':game'));
  if (missing.length) ctx.gap('no-matching-check');
  return {build,unclassified,missing,rows:[...rows.values()],revision:null};
}

function followups(used,gaps) {
  const has = prefix => [...used].some(n => n.startsWith(prefix));
  const next = [];
  if (gaps.has('cleanup-risk') || gaps.has('undo-recorded') || gaps.has('busy-at-readiness'))
    next.push({methods:['game.status','cam.status','capture.status'],check:'Stop before retrying. Original operator must reconcile ownership, undo and baseline in the original session.'});
  next.push({methods:['game.readiness','world.survey','Entity.inspect'],check:'Recheck the current session, survey scope and each subject. Old bindings do not transfer.'});
  if (has('materials.')) next.push({methods:['materials.overrides','Entity.materials'],check:'Check bindings again on target and untouched copies. Check actual appearance separately.'});
  if (has('blocking.') || has('continuity.')) next.push({methods:['blocking.check','continuity.watch','continuity.analyse'],
    check:'Repeat mark and movement checks with new subjects. Use observed timing gaps and first counterexample to refine sampling.'});
  if (has('coverage.')) next.push({methods:['coverage.audit'],check:'Use a new uninterrupted clock and that take’s own observations. Inspect any missed cut or cue.'});
  next.push({methods:['capture.status','capture.observe'],check:'Use new timed pictures. Review the intended action and unchanged controls in the actual footage.'});
  return next;
}

export function install({GtaError}) {
  const fail = why => { throw new GtaError('game.handoff: ' + why); };
  function handoff(records,options={}) {
    const input = list(records,8);
    if (!input?.length) fail('give 1–8 ordered {method,result} records from one take');
    if (!record(options) || Object.keys(options).some(k => !['source','revision','verification'].includes(k)))
      fail('options: source, revision, verification');
    const {source='provided',revision=null,verification} = fields(options,'source','revision','verification');
    if (!['game','simulator','fixture','provided'].includes(source)) fail('source: game, simulator, fixture or provided');
    if (revision !== null && (typeof revision !== 'string' || !/^[0-9a-f]{7,40}$/i.test(revision))) fail('revision: Git hex (7–40 digits)');
    const gaps = new Set(), used = new Set(), runtimes = new Set();
    const ctx = {gap:key => gaps.add(key),lastSurvey:0,sessions:new Set(),builds:new Set(),pids:new Set(),links:new Map(),joins:[]};
    if (source !== 'provided') runtimes.add(source);
    if (!revision) ctx.gap('revision-unknown');
    const rows = input.map((item,row) => {
      const {method,result} = fields(item,'method','result');
      if (!methods.includes(method) || !record(result)) fail('record ' + row + ': use a supported exact method and its result object');
      used.add(method);
      const data = project(method,result,ctx,row);
      if (data.build) ctx.builds.add(data.build);
      if (data.runtime && !['provided','unavailable'].includes(data.runtime)) runtimes.add(data.runtime);
      if (data.tokenPresent) ctx.gap('undo-recorded');
      if (data.state === null || data.ok === null || data.runtime === null || data.build === null)
        ctx.gap('report-incomplete');
      return {method,...data};
    });
    for (const join of ctx.joins) join();
    if (ctx.sessions.size > 1 || ctx.pids.size > 1 || ctx.builds.size > 1) ctx.gap('mixed-session-or-build');
    if (runtimes.size > 1) ctx.gap('mixed-sources');
    if (!runtimes.size) ctx.gap('runtime-unknown');
    if (runtimes.has('fixture') || runtimes.has('simulator')) ctx.gap('rehearsal-evidence');
    if (!ctx.lastFrame) ctx.gap('no-observation-frames');
    const tests = history(verification,used,ctx,fail);
    const card = {schema:'auteur.handoff/1',source:'supplied',reportedSource:source,revision,
      executed:false,currentState:null,cleanupConfirmed:null,semanticVerdict:null,
      records:rows,tests,gaps:[...gaps],next:followups(used,gaps),
      limits:'Unverified historical claims only. Gaps are not exhaustive. No common session, subject, execution, visual result or cleanup proved. Row links compare supplied metadata, not media. Tests can predate the declared revision.'};
    if (JSON.stringify(card,null,1).length > 12000) fail('card too large; send fewer records or checks, keeping related frames together');
    return card;
  }
  return {into:{game:{handoff}}};
}

export const checks = [{
  name:'handoff keeps a failed read without its private details',
  code:'const c = game.handoff([{method:"intent.expect",result:{ok:false,passed:[],failed:[{why:"private"}]}}],{source:"fixture"}); return c.records[0].failed === 1 && c.semanticVerdict === null && c.gaps.includes("checks-incomplete") && !JSON.stringify(c).includes("private");',
}];
