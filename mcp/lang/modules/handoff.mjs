// A handoff is an index of reported evidence, never authority to act on an old scene.
// Project only known data fields: no callbacks, raw errors, paths, media, identifiers or undo tokens.
import { isProxy } from 'node:util/types';

const methods = [
  'game.readiness', 'world.survey', 'world.changes', 'continuity.watch', 'continuity.analyse',
  'capture.observe', 'capture.colourChange', 'coverage.audit', 'blocking.check', 'blocking.take',
  'intent.expect', 'intent.correct', 'intent.undo', 'materials.palette', 'materials.undoPalette',
  'stage.motionTake', 'practical.take', 'blocking.walkCheck', 'setLayout.plan', 'setLayout.export', 'setLayout.check', 'setLayout.rehearse', 'setLayout.auditTake',
  'prefab.build', 'Assembly.delete', 'composition.audit',
];

export const api = [{
  name:'game.handoff', sig:'game.handoff(records, { source, revision, verification } = {})',
  returns:'{ schema, source:"supplied", reportedSource, revision, records, tests, gaps, next, executed:false, currentState:null, cleanupConfirmed:null, semanticVerdict:null }',
  required:['schema','source','records','tests','gaps','next','executed','currentState','cleanupConfirmed','semanticVerdict'],
  tags:['handoff','briefing','evidence','next agent','previous take','unknowns','provenance','test history','results'],
  summary:'Offline. Brief another agent on one previous take. Give 1–8 ordered {method,result} pairs with original results of ' +
    methods.join(', ') + '. Optional source (game, simulator, fixture or provided), revision (Git hex) and tools/check/verify format 2 verification object. Keeps numeric inputs, problems, frame links and failed checks, not free text, media, handles or tokens. Return the card alone. No game calls, files, replay, visual judgement or present-state inference.',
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

const keyList = (r,max) => {
  if (!record(r)) return null;
  const ks = Object.keys(r);
  return ks.length <= max ? ks : null;
};
function msPair(lo,hi) {
  return lo !== null && hi !== null && lo <= hi ? [lo,hi] : null;
}
function spanFields(x) {
  return msPair(num(get(x,'min')),num(get(x,'max')));
}
function relativeSpan(x) {
  const values = list(x,2);
  return values?.length === 2 ? msPair(...values.map(n => num(n,0,60000))) : null;
}

// A mark witness has an ordinal and errors, never the prop's role or coordinates.
function poseIssue(map) {
  const ks = keyList(map,3);
  const i = ks?.findIndex(k => get(get(map,k),'ok') !== true) ?? -1;
  if (i < 0) return null;
  const p = get(map,ks[i]);
  return {prop:i,posErrorM:num(get(p,'posErrorM')),yawErrorDeg:num(get(p,'yawErrorDeg'),0,180),
    levelErrorDeg:num(get(p,'levelErrorDeg'),0,180)};
}
function stageTake(r,ctx) {
  const {plan,beats,baseline,cleanup} = fields(r,'plan','beats','baseline','cleanup');
  const state = pick(get(r,'state'),['observed','failed']), ok = bool(get(r,'ok'));
  const props = keyList(get(plan,'models'),3)?.length ?? null;
  const planned = list(get(plan,'moves'),6)?.length ?? null;
  const reports = list(beats,6);
  const expected = planned === null ? [] : Array.from({length:planned},(_,i) => i+1);
  const firstMissing = expected.find(i => !reports?.some(b => get(b,'beat') === i)) ?? null;
  const bad = reports?.find(b => get(b,'ok') !== true || poseIssue(get(b,'poses')));
  const onMarks = bool(get(baseline,'ok')), startingPoseProblem = poseIssue(get(baseline,'poses'));
  const status = pick(get(cleanup,'status'),['not_started','no_changes','checked','incomplete']);
  const hasTimelineReceipt = typeof get(r,'timeline') === 'string';
  const restoreProblem = poseIssue(get(cleanup,'restoration'));
  const c = {status,ok:bool(get(cleanup,'ok')),timelineReceiptPresent:hasTimelineReceipt,
    timelineStopped:bool(get(cleanup,'timelineStopped')),baselineRestored:bool(get(cleanup,'baselineRestored')),
    removed:list(get(cleanup,'removed'),3)?.length ?? null,uncertain:length(get(cleanup,'uncertain')),
    cameraIdle:bool(get(cleanup,'cameraIdle')),restoreProblem};
  const removedAllReported = !!props && c.removed === props;
  if (c.ok !== true || status === null || status === 'not_started' || status === 'incomplete' ||
      c.uncertain !== 0 || restoreProblem ||
      (hasTimelineReceipt && (c.timelineStopped !== true || c.baselineRestored !== true || !removedAllReported)) ||
      (status === 'no_changes' && (c.removed !== 0 || hasTimelineReceipt || state === 'observed')) ||
      (status === 'checked' && (c.cameraIdle !== true || c.removed === null)))
    ctx.gap('cleanup-risk');
  if (state !== 'observed' || ok !== true || onMarks !== true || startingPoseProblem || !planned || !props ||
      !hasTimelineReceipt || firstMissing !== null || reports?.length !== planned || bad) ctx.gap('stage-motion-unconfirmed');
  return {runtime:reported(r),state,ok,props,plannedBeats:planned,reportedBeats:reports?.length ?? null,
    onStartingMarks:onMarks,startingPoseProblem,firstMissingBeat:firstMissing,
    firstFailedBeat:bad ? {beat:count(get(bad,'beat'),1,6),firstS:num(get(bad,'firstS'),0,15),lastS:num(get(bad,'lastS'),0,15),
      problem:poseIssue(get(bad,'poses'))} : null,cleanup:c};
}

function practicalTake(r,ctx) {
  const state = pick(get(r,'state'),['blocked','partial','measured']), ok = bool(get(r,'ok'));
  const chronology = ['off','colour','off'];
  const rawFrames = list(get(r,'frames'),3);
  const frames = rawFrames?.map(f => ({phase:pick(get(f,'phase'),['off','colour']),image:count(get(f,'image'),1,12),
    clockMs:num(get(f,'clockMs'))})) ?? null;
  const invalidPhase = frames?.findIndex((f,i) => f.phase !== chronology[i] || f.image === null || f.clockMs === null ||
    (i && (f.image <= frames[i-1].image || f.clockMs <= frames[i-1].clockMs))) ?? -1;
  const measure = get(r,'measurement'), raw = get(r,'cleanup'), stage = get(r,'stage');
  const positionRead = bool(get(stage,'positionRead'));
  const c = {ok:bool(get(raw,'ok')),state:pick(get(raw,'state'),['not-needed','uncertain','pending','unconfirmed','verified-absent']),
    scopedUndoPresent:typeof get(raw,'undo') === 'string'};
  if (c.ok !== true || c.scopedUndoPresent || (c.state === 'not-needed'
    ? state !== 'blocked' || frames?.length !== 0 || record(stage)
    : c.state !== 'verified-absent')) ctx.gap('cleanup-risk');
  const measurement = record(measure) ? {state:pick(get(measure,'state'),['partial','measured']),
    score:num(get(measure,'score'),-1,1),isolatedGain:bool(get(measure,'isolatedGain')),backToBaseline:bool(get(measure,'backToBaseline'))} : null;
  if (state !== 'measured' || ok !== true || positionRead !== true || frames?.length !== 3 || invalidPhase >= 0 ||
      measurement?.state !== 'measured' || measurement?.score === null || measurement?.isolatedGain !== true ||
      measurement?.backToBaseline !== true) ctx.gap('practical-light-unconfirmed');
  if (measurement && measurement.backToBaseline !== true) ctx.gap('pixel-return-unknown');
  return {runtime:reported(r),state,ok,positionRead,frames,firstMissingOrInvalidPhase:invalidPhase >= 0 ? invalidPhase
    : frames?.length === 3 ? null : frames?.length ?? 0,measurement,cleanup:c};
}

function arrival(r,ctx) {
  const state = pick(get(r,'state'),['observed','contradicted','not_observed','inconclusive']);
  const m = get(r,'measured'), w = get(r,'witnesses'), hold = get(w,'hold');
  const sampled = count(get(r,'sampled'),0,120), gaps = list(get(r,'gaps'),120)?.length ?? null;
  const index = k => sampled > 0 ? count(k,0,sampled-1) : null;
  const last = index(get(hold,'to')), start = index(get(hold,'from'));
  const dwell = record(hold) ? {from:start,to:last,spanMs:spanFields(get(hold,'spanMs'))} : null;
  const s = {start:index(get(w,'start')),progress:index(get(w,'progress')),invalid:index(get(w,'invalid')),hold:dwell};
  const provider = pick(get(get(r,'provider'),'state'),['unsupported']);
  const reason = pick(get(r,'reason'),['wrong_start','left_corridor','too_fast_for_walk','sampling_gap','incomplete_trace',
    'deadline_exceeded','no_sample_in_middle','not_on_final_mark','dwell_too_short','clock_bounds','sampled_arrival_and_dwell']);
  if (provider === 'unsupported') ctx.gap('arrival-provider-unavailable');
  if (state !== 'observed' || gaps !== 0 || s.invalid !== null || s.start !== 0 || s.progress === null ||
      !dwell?.spanMs || start === null || last !== sampled-1 || start <= s.progress)
    ctx.gap('arrival-unconfirmed');
  return {runtime:reported(r),state,reason,provider,sampled,gaps,witnesses:s,measured:{
    startErrorM:num(get(m,'startErrorM')),finalErrorM:num(get(m,'finalErrorM')),maxOffM:num(get(m,'maxOffM')),
    maxSpeedLowerBoundMps:num(get(m,'maxSpeedLowerBoundMps')),clockMs:spanFields(get(m,'clockMs'))}};
}

function setPlanOrExport(r,exporting,ctx) {
  const state = pick(get(r,'state'),exporting ? ['ready','blocked'] : ['planned','blocked']);
  const ok = bool(get(r,'ok')), estimates = list(get(r,'estimateNames'),32)?.length ?? null;
  const omissions = list(get(r,exporting?'omitted':'placeholders'),32)?.length ?? null;
  const props = exporting ? list(get(get(r,'spec'),'parts'),32)?.length ?? null : keyList(get(r,'marks'),32)?.length ?? null;
  ctx.gap('set-model-only');
  if (estimates > 0) ctx.gap('estimated-set-bounds');
  if (omissions > 0) ctx.gap(exporting?'set-props-omitted':'set-placeholders');
  if (ok !== true || state === null || state === 'blocked' || !props) ctx.gap('set-layout-blocked');
  if (exporting) return {state,ok,props,estimates,omitted:omissions,problems:length(get(r,'reasons'))};
  const conflict = get(get(r,'conflicts'),0), kind = pick(get(conflict,'kind'),['support','clearance']);
  const conflicts = count(get(r,'conflictCount'));
  if (conflicts !== 0) ctx.gap('set-layout-blocked');
  return {state,ok,props,estimates,placeholders:omissions,conflicts,truncated:bool(get(r,'conflictsTruncated')),
    firstConflict:kind === 'support' ? {kind,actualInsetM:num(get(conflict,'actualInsetM'),-1e6,1e6),
      requiredInsetM:num(get(conflict,'requiredInsetM'))} : kind === 'clearance' ? {kind,gapM:num(get(conflict,'gapM'),-1e6,1e6),
      shortM:num(get(conflict,'shortM'))} : null};
}

// setLayout.check counts checks across the full snapshot, but its roles are a page.
function setMarks(r,ctx) {
  const state = pick(get(r,'state'),['sampled','contradicted','inconclusive']);
  const evidenceSource = pick(get(r,'source'),['supplied']);
  const modeled = count(get(r,'modeled'),0,32);
  const mismatches = count(get(r,'mismatches'),0,160), uncertain = count(get(r,'uncertain'),0,160);
  const posedSolids = count(get(r,'posedSolids'),0,32);
  // At most 32 props (all pairs) and 24 keep-outs per prop.
  const comparedGaps = count(get(r,'comparedGaps'),0,1264);
  const observedConflicts = count(get(r,'observedConflictCount'),0,1264);
  const excludedPlaceholders = list(get(r,'excludedPlaceholders'),32)?.length ?? null;
  const roles = get(r,'roles'), keys = keyList(roles,16), next = get(r,'next');
  const end = next === null ? modeled : modeled === null ? null : count(next,1,modeled-1);
  const page = keys && end !== null && end >= keys.length && (keys.length > 0 || next === null)
    ? {start:end-keys.length,shown:keys.length,next} : null;
  const ordinal = k => {
    const i = page && typeof k === 'string' ? keys.indexOf(k) : -1;
    return i >= 0 ? page.start+i : null;
  };
  const problem = get(r,'firstMismatch'), role = get(problem,'role');
  const kind = pick(get(problem,'kind'),['identity','mark','scale','bounds','support']);
  const local = ordinal(role) === null ? null : get(roles,role);
  const errors = get(local,'errors'), contact = get(local,'contact');
  const firstMismatch = kind ? {kind,roleOrdinal:null} : null;
  if (firstMismatch && get(local,kind) === 'mismatch') {
    firstMismatch.roleOrdinal = ordinal(role);
    if (kind === 'mark') Object.assign(firstMismatch,{posErrorM:num(get(errors,'posErrorM')),
      yawErrorDeg:num(get(errors,'yawErrorDeg'),0,180),tiltErrorDeg:num(get(errors,'tiltErrorDeg'),0,180)});
    if (kind === 'bounds') firstMismatch.maxBoundsErrorM = num(get(errors,'maxBoundsErrorM'));
    if (kind === 'scale') firstMismatch.scaleError = num(get(errors,'scaleError'));
    if (kind === 'support') Object.assign(firstMismatch,{gapM:num(get(contact,'gapM'),-1e6,1e6),
      insetM:num(get(contact,'insetM'),-1e6,1e6)});
  }
  const conflict = get(list(get(r,'observedConflicts'),12),0);
  const firstClearanceConflict = record(conflict) ? {
    kind:typeof get(conflict,'keepOut') === 'string' ? 'keep-out' : 'prop-clearance',
    roleOrdinal:ordinal(get(conflict,'prop')),gapM:num(get(conflict,'gapM'),-1e6,1e6),shortM:num(get(conflict,'shortM')),
  } : null;
  if (state === 'contradicted' || mismatches > 0 || observedConflicts > 0) ctx.gap('set-check-contradicted');
  if (state === 'inconclusive' || uncertain > 0) ctx.gap('set-check-inconclusive');
  if (page && (page.start > 0 || page.next !== null)) ctx.gap('set-check-partial-detail');
  if (!state || !evidenceSource || !page || modeled === null || mismatches === null || uncertain === null ||
      posedSolids === null || posedSolids > modeled || comparedGaps === null || observedConflicts === null ||
      observedConflicts > comparedGaps || excludedPlaceholders === null || excludedPlaceholders+modeled > 32 ||
      (mismatches > 0 && !firstMismatch) || (observedConflicts > 0 && !firstClearanceConflict) ||
      (state === 'sampled' && (!modeled || posedSolids !== modeled || mismatches !== 0 || uncertain !== 0 ||
        observedConflicts !== 0 || get(r,'ok') !== true)))
    ctx.gap('set-check-report-incomplete');
  return {state,evidenceSource,modeled,posedSolids,mismatches,uncertain,excludedPlaceholders,comparedGaps,
    observedConflicts,page,firstMismatch,firstClearanceConflict};
}

const takeStates = ['sampled','contradicted','inconclusive'];
function setRehearsal(r,ctx) {
  const state = pick(get(r,'state'),['planned','blocked']);
  const plannedProps = list(get(get(r,'draft'),'parts'),3)?.length ?? null;
  const blockers = list(get(r,'blockers'),8)?.length ?? null;
  const reasons = list(get(r,'reasons'),64)?.length ?? null;
  const evidenceSource = pick(get(r,'source'),['supplied']);
  const execution = pick(get(r,'execution'),['blocked']);
  ctx.gap('set-take-execution-blocked');
  if (state !== 'planned') ctx.gap('set-rehearsal-blocked');
  if (!state || !evidenceSource || !execution || !blockers || reasons === null || (state === 'planned' && (!plannedProps || reasons > 0)))
    ctx.gap('set-rehearsal-report-incomplete');
  return {state,evidenceSource,execution,plannedProps,blockers,reasons};
}

const roleToken = v => typeof v === 'string' && v.length <= 32 && /^[A-Za-z][\w-]*$/.test(v);
function setAuditedTake(r,ctx) {
  const state = pick(get(r,'state'),takeStates), execution = pick(get(r,'execution'),['blocked']);
  const evidenceSource = pick(get(r,'source'),['supplied']);
  const scope = get(r,'scope'), scopeState = pick(get(scope,'state'),['sampled','unconfirmed']);
  const objectCount = scopeState === 'sampled' ? count(get(scope,'objects'),2,4) : null;
  const anchorState = pick(get(get(r,'anchor'),'state'),takeStates);
  const markState = pick(get(get(r,'marks'),'state'),takeStates);
  const settings = list(get(r,'settings'),3), roles = settings?.map(s => get(s,'role'));
  const settingsStates = settings?.map(s => pick(get(s,'state'),takeStates));
  const badSetting = settingsStates?.indexOf('contradicted') ?? -1;
  const firstSetting = badSetting >= 0 ? badSetting : settingsStates?.findIndex(s => s !== 'sampled') ?? -1;
  const cleanup = get(r,'cleanup'), rawRows = get(cleanup,'checked'), checked = list(rawRows,4);
  const cleanupState = pick(get(cleanup,'state'),takeStates);
  const allowed = ['absent','present','unknown'];
  const absence = checked?.map(x => pick(get(x,'state'),allowed));
  const rootRole = get(get(checked,0),'role');
  // The audit orders its root first, then the exact authored settings roles. Recheck that
  // correspondence in supplied output; never mistake an omitted root for a part or join takes.
  const scopeDetail = objectCount !== null && roles?.length === objectCount-1 &&
    roles.every(roleToken) && new Set(roles).size === roles.length && !settingsStates.includes(null);
  const cleanupDetail = scopeDetail && checked?.length === objectCount && !absence.includes(null) &&
    roleToken(rootRole) && !roles.includes(rootRole) && roles.every((n,i) => n === get(checked[i+1],'role'));
  const anchor = objectCount === null ? null : cleanupDetail ? absence[0] : 'unknown';
  const parts = cleanupDetail ? absence.slice(1) : null;
  const counts = objectCount === null ? null : {absent:parts?.filter(x=>x === 'absent').length ?? 0,
    present:parts?.filter(x=>x === 'present').length ?? 0,unknown:parts ? parts.filter(x=>x === 'unknown').length : objectCount-1};
  const firstRetained = parts?.indexOf('present') ?? -1;
  const firstUnknown = parts?.indexOf('unknown') ?? -1;
  const allAbsent = cleanupDetail && absence.every(x => x === 'absent');
  const anyPresent = cleanupDetail && absence.includes('present');
  const impliedCleanup = anyPresent ? 'contradicted' : allAbsent ? 'sampled' : 'inconclusive';
  // Withhold a positive cleanup status unless both the reported outcome and its scope agree.
  const projectedCleanup = anyPresent || cleanupState === 'contradicted' ? 'contradicted'
    : allAbsent && cleanupState === 'sampled' ? 'sampled' : 'inconclusive';
  ctx.gap('set-take-execution-blocked');
  if (objectCount === null || !scopeDetail) ctx.gap('set-take-scope-unconfirmed');
  if (anchorState !== 'sampled' || markState !== 'sampled' || firstSetting >= 0 || !scopeDetail)
    ctx.gap('set-take-staging-unconfirmed');
  if (!allAbsent || cleanupState !== 'sampled') ctx.gap('cleanup-risk');
  if (!state || !evidenceSource || !execution || !scopeState || (scopeState === 'sampled' && !scopeDetail) ||
      (scopeDetail && (!anchorState || !markState)) || (rawRows !== undefined && !cleanupDetail) ||
      cleanupState !== impliedCleanup ||
      (state === 'sampled' && (anchorState !== 'sampled' || markState !== 'sampled' || firstSetting >= 0 || !allAbsent)))
    ctx.gap('set-take-report-incomplete');
  return {state,evidenceSource,execution,scope:{state:scopeState,objectCount},
    staging:{anchorState,markState,firstSettingIssue:firstSetting >= 0 ? {part:firstSetting,state:settingsStates[firstSetting]} : null},
    cleanup:{state:projectedCleanup,...(cleanupState !== projectedCleanup && {reportedState:cleanupState}),
      detailAvailable:!!cleanupDetail,anchor,parts:counts,
      firstRetainedPart:firstRetained < 0 ? null : firstRetained,firstUnknownPart:firstUnknown < 0 ? null : firstUnknown}};
}

function materialized(r,ctx) {
  // prefab.build returns an Assembly. Its report is the actual readback, not its toJSON() branding.
  const available = get(r,'report');
  const report = record(available) ? available : r;
  const state = pick(get(report,'state'),['verified','partial']);
  const made = count(get(report,'made'),0,64), expected = count(get(report,'ofParts'),1,64);
  const parts = list(get(report,'parts'),64), settings = get(report,'settings'), attached = count(get(report,'attached'),0,63);
  const mismatch = count(get(settings,'mismatched')), noGetter = count(get(settings,'sentNoGetter'));
  const bad = parts?.findIndex((p,i) => {
    const at = get(p,'attach');
    return get(p,'exists') !== true || get(p,'made') !== true ||
      (i > 0 && (get(at,'attached') !== true || get(at,'toParent') !== true || get(at,'posOk') === false));
  }) ?? -1;
  // A build cannot settle whether it was later undone. Never join separate build/delete records by order.
  ctx.gap('assembly-cleanup-unlinked');
  if (state !== 'verified' || !expected || made !== expected || attached !== expected-1 || parts?.length !== expected ||
      mismatch !== 0 || noGetter !== 0 || bad >= 0) ctx.gap('materialized-set-unconfirmed');
  return {state,made,expected,attached,mismatch,noGetter,
    firstProblem:bad < 0 ? null : {part:bad,exists:bool(get(parts[bad],'exists')),
      posErrorM:num(get(get(parts[bad],'attach'),'posErrorM'))}};
}

const compositionStates = ['sampled','contradicted','inconclusive','not-observed','manual'];
const laneKinds = ['travel','hold','camera','frame','clearance','visual'];
function composition(r,ctx) {
  const state = pick(get(r,'state'),compositionStates.slice(0,4)), complete = bool(get(r,'complete'));
  const lanes = list(get(r,'lanes'),12), overlaps = list(get(r,'overlaps'),8);
  const bad = xs => xs?.find(x => get(x,'state') === 'contradicted') ??
    xs?.find(x => get(x,'state') === 'not-observed') ??
    xs?.find(x => !['sampled','manual'].includes(get(x,'state')));
  const laneState = l => pick(get(l,'state'),compositionStates);
  function details(l,next) {
    const p = get(l,'firstProblem');
    const reason = pick(get(p,'reason'),['outside-hold-radius','not-rendering','camera-lock-deviation',
      'projection-outside-region','reported-obstruction']);
    return {...next,kind:pick(get(l,'kind'),laneKinds),state:laneState(l),samples:count(get(l,'samples'),0,120),
      missingWindows:count(get(l,'missingWindows'),0,48),maxDisplacementM:num(get(l,'maxDisplacementM')),
      problem:reason ? {reason,spanMs:relativeSpan(get(p,'spanMs')),metres:num(get(p,'metres'))} : null};
  }
  const whole = bad(lanes), overlap = bad(overlaps), group = list(get(overlap,'lanes'),12), inOverlap = bad(group);
  const laneIdx = lanes?.findIndex(l => get(l,'id') === get(inOverlap,'id')) ?? -1;
  const manualLanes = list(get(r,'manualLanes'),12)?.length ?? null;
  if (state !== 'sampled' || !lanes?.length || !overlaps || whole || overlap || complete !== true)
    ctx.gap('composition-unconfirmed');
  if (overlap) ctx.gap('overlap-unconfirmed');
  if (manualLanes !== 0) ctx.gap('composition-manual-review');
  return {runtime:reported(r),state,complete,lanes:lanes?.length ?? null,manualLanes,overlaps:overlaps?.length ?? null,
    wholeLaneProblem:whole ? details(whole,{lane:lanes.indexOf(whole)}) : null,
    overlapProblem:overlap ? {overlap:overlaps.indexOf(overlap),state:laneState(overlap),spanMs:relativeSpan(get(overlap,'spanMs')),
      minimumPlannedMs:count(get(overlap,'minPlannedMs'),1,60000),lane:inOverlap ? details(inOverlap,{
        lane:group.indexOf(inOverlap),wholeLaneState:laneIdx >= 0 ? laneState(lanes[laneIdx]) : null}) : null} : null};
}

function project(method,r,ctx,row) {
  const state = get(r,'state'), ok = bool(get(r,'ok'));
  const tokenPresent = get(r,'undo') === null ? false : typeof get(r,'undo') === 'string' ? true : null;
  switch (method) {
    case 'stage.motionTake': return stageTake(r,ctx);
    case 'practical.take': return practicalTake(r,ctx);
    case 'blocking.walkCheck': return arrival(r,ctx);
    case 'setLayout.plan': case 'setLayout.export': return setPlanOrExport(r,method === 'setLayout.export',ctx);
    case 'setLayout.check': return setMarks(r,ctx);
    case 'setLayout.rehearse': return setRehearsal(r,ctx);
    case 'setLayout.auditTake': return setAuditedTake(r,ctx);
    case 'prefab.build': return materialized(r,ctx);
    case 'Assembly.delete': {
      const left = length(get(r,'left')), deleted = count(get(r,'deleted'));
      if (state !== 'verified' || ok !== true || left !== 0 || deleted === null) ctx.gap('cleanup-risk');
      return {state:pick(state,['verified','partial']),ok,left,deleted};
    }
    case 'composition.audit': return composition(r,ctx);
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

// tools/check/verify's entries are success-only credits. Count the checks themselves, and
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
  if (has('blocking.walk')) next.push({methods:['continuity.watch','blocking.walkCheck'],
    check:'Recheck arrival and dwell in an independent trace. Sampled positions cannot supply a missing walk provider.'});
  if (has('stage.')) next.push({methods:['timeline.status','Entity.inspect'],
    check:'Check the scoped timeline stop, starting pose and prop absence separately. Do not retake if any is unconfirmed.'});
  if (has('practical.')) next.push({methods:['cam.status','capture.observe','capture.colourChange'],
    check:'Check fixed-view off-colour-off evidence and the control patch. Binding or hue evidence does not establish visible illumination.'});
  if (has('setLayout.') || used.has('prefab.build') || used.has('Assembly.delete'))
    next.push({methods:['setLayout.plan','Entity.inspect'],check:'Recheck actual model bounds, attach readbacks and retained parts. A ready export is not a build; unrelated removal does not clear a build receipt.'});
  if (used.has('setLayout.check')) next.push({methods:['Entity.inspect','setLayout.check'],
    check:'Use the original authored marks and a new independent snapshot. A supplied match or timed hold cannot show the mark is current.'});
  if (used.has('setLayout.auditTake') || used.has('setLayout.rehearse'))
    next.push({methods:['setLayout.rehearse','setLayout.auditTake'],
      check:'Keep execution blocked. Keep the original receipt with its operator; require exact independent anchor and part absence, never an empty lookup or vanished assembly name.'});
  if (has('composition.')) next.push({methods:['composition.plan','composition.audit'],
    check:'Collect independent reads inside the overlap, not just elsewhere in the take. Review any visual lane separately.'});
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
