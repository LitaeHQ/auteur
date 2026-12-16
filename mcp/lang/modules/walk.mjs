// Plan and assess one fictional actor's short walk. No task provider is installed
// for arbitrary marks; this module never moves, spawns or releases anything.
const tags = ['actor blocking', 'walk to mark', 'on foot', 'dwell', 'staging', 'arrival'];
export const api = [{
  name: 'blocking.walkPlan', sig: 'blocking.walkPlan({role, from, to, radiusM=0.3, corridorM=0.55, holdM=0.12, dwellMs=400, timeoutMs=10000, maxGapMs=400})',
  returns: '{ state:"blocked", executed:false, source:"provided", provider, spec, geometry, limits, visualConfirmed:null }',
  required: ['state', 'executed', 'provider', 'spec'],
  tags,
  summary: 'Plan one short straight leg on a supplied level set between named actor origins. No reviewed arbitrary-mark NPC task provider is installed: this is a blocked authoring plan, not permission to move. Does not check a route or bind a cast member. Use the spec in blocking.walkCheck with observed or fixture pose samples.',
  example: 'return blocking.walkPlan({role:"lead", from:[0,0,1], to:[3,0,1]})',
}, {
  name: 'blocking.walkCheck', sig: 'blocking.walkCheck(spec, watchOrFrames)',
  returns: '{ state:"observed"|"contradicted"|"not_observed"|"inconclusive", source, executed:false, provider, sampled, gaps, witnesses, measured, visualConfirmed:null, reason? }',
  required: ['state', 'source', 'executed', 'witnesses'],
  tags,
  summary: 'Assess existing pose evidence for one leg: start on mark, progress through the middle without a too-fast jump or corridor violation, end on mark, and hold near the ending position. Host-clock bounds gate the dwell and deadline. Accepts an original same-script continuity.watch result or supplied rows; copies of a receipt cannot authenticate. Positions alone cannot prove walking, footing, clearance, task, ownership or appearance. No live requests.',
  example: 'const {spec} = blocking.walkPlan({role:"lead", from:[0,0,1], to:[3,0,1]}); return blocking.walkCheck(spec, [{"startMs":0,"endMs":20,"poses":{"lead":{"pos":[0,0,1],"rotDeg":[0,0,0]}}},{"startMs":250,"endMs":270,"poses":{"lead":{"pos":[0.5,0,1],"rotDeg":[0,0,0]}}}])',
}];

const keys = ['role','from','to','radiusM','corridorM','holdM','dwellMs','timeoutMs','maxGapMs'];
const provider = () => ({state:'unsupported', reason:'No reviewed arbitrary-mark NPC movement operation. No task was issued.'});
const limits = () => [
  'Straight segment between supplied actor origins; no terrain, collision, navmesh or cast binding was checked.',
  'Positions sample a take, not its path between reads, locomotion, gait, gaze or visibility. Time bounds are on the host clock.',
  'No mutation, ownership or cleanup inferred. A supported task would need separate authorization, verification and scoped cleanup.',
];
const maxSpeedMps = 3.5; // a plausibility screen, not proof of walking or a gait setting
const epsilon = 1e-8;
const xyz = v => Array.isArray(v) && v.length === 3 && Array.from(v).every(n => Number.isFinite(n) && Math.abs(n) <= 100000);
const delta = (a,b) => a.map((n,i) => n-b[i]);
const norm = v => Math.hypot(...v);
const dist = (a,b) => norm(delta(a,b));
const span = (a,b) => ({min:Math.max(0,b.startMs-a.endMs), max:a===b ? 0 : b.endMs-a.startMs});

export function install({globals,GtaError}) {
  const fail = why => { throw new GtaError('blocking.walk: ' + why); };
  function bound(name, value, low, high, integer = false) {
    if (!(integer ? Number.isSafeInteger(value) : Number.isFinite(value)) || value < low || value > high)
      fail(name + ' must be in ' + low + '..' + high + (integer ? ' (integer)' : ''));
  }

  function compile(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(k => !keys.includes(k))) fail('use a role and two explicit origins; unknown plan field');
    const {role,from,to,radiusM=0.3,corridorM=0.55,holdM=0.12,dwellMs=400,timeoutMs=10000,maxGapMs=400} = input;
    if (typeof role !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/i.test(role) || role in Object.prototype)
      fail('use a named cast role, not a handle');
    if (!xyz(from) || !xyz(to)) fail('from and to need finite bounded world XYZ actor origins in metres');
    const axis = delta(to,from), legM = norm(axis), horizontalM = Math.hypot(axis[0],axis[1]);
    bound('horizontal leg length in metres',horizontalM,1,12);
    bound('absolute rise in metres',Math.abs(axis[2]),0,0.5);
    bound('radiusM',radiusM,0.1,0.75);
    if (2*radiusM >= legM) fail('start and arrival zones overlap or touch');
    bound('corridorM',corridorM,radiusM,1);
    bound('holdM',holdM,0.01,radiusM);
    bound('dwellMs',dwellMs,100,3000,true);
    bound('maxGapMs',maxGapMs,50,750,true);
    bound('timeoutMs',timeoutMs,1000,30000,true);
    if (timeoutMs < dwellMs + 1000*(legM-2*radiusM)/maxSpeedMps)
      fail('timeout cannot cover minimum travel and dwell');
    return { spec:{role,from:[...from],to:[...to],radiusM,corridorM,holdM,dwellMs,timeoutMs,maxGapMs},
      geometry:{legM,horizontalM,riseM:axis[2],maxSpeedMps}, axis };
  }

  function walkPlan(input) {
    const {spec,geometry} = compile(input);
    return {state:'blocked', executed:false, source:'provided', provider:provider(),
      spec, geometry, visualConfirmed:null, limits:limits()};
  }

  function walkCheck(input, takeOrFrames) {
    const {spec,geometry,axis} = compile(input);
    const {role,from,to,radiusM,corridorM,holdM,dwellMs,timeoutMs,maxGapMs} = spec;
    // The analyser owns shape/source validation. Never read a caller-set source
    // or fall back from an invalid watch receipt to trusting its fields.
    const C = globals.continuity;
    if (!C) fail('continuity evidence reader is unavailable');
    const meta = C.analyse(takeOrFrames,{always:[{role,metric:'distanceM',relativeTo:from,min:0}]});
    const rows = Array.isArray(takeOrFrames) ? takeOrFrames : C.frames(takeOrFrames,{limit:120});
    const gaps = new Set(meta.gaps);
    for (let i=0; i<rows.length; i++) {
      if (rows[i].endMs - (i ? rows[i-1].startMs : rows[i].startMs) > maxGapMs) gaps.add(i);
    }
    const len2 = geometry.legM ** 2;
    const points = rows.map(r => {
      const p = r.poses[role].pos;
      const x = delta(p,from), along = x.reduce((n,v,i) => n + v*axis[i], 0)/len2;
      return {p, along, distanceM:dist(p,to),
        offM:dist(p,from.map((n,i) => n + axis[i]*Math.min(1,Math.max(0,along))))};
    });
    const first = points[0], last = points.at(-1), clockMs = first ? span(rows[0],rows.at(-1)) : null;
    const hops = points.slice(1).map(({p},i) => 1000*dist(p,points[i].p)/span(rows[i],rows[i+1]).max);
    const witnesses = { start:null, progress:null, hold:null, invalid:null };
    const measured = {startErrorM:first ? dist(first.p,from) : null, finalErrorM:last?.distanceM ?? null,
      nearestM:first ? Math.min(...points.map(p => p.distanceM)) : null,
      maxOffM:first ? Math.max(...points.map(p => p.offM)) : null,
      maxSpeedLowerBoundMps:hops.length ? Math.max(...hops) : null, clockMs};
    const report = (state,reason) => ({state, reason, source:meta.source, executed:false, provider:provider(),
      sampled:meta.sampled, gaps:[...gaps].sort((a,b) => a-b), witnesses, measured, visualConfirmed:null });
    const contradiction = (index,reason) => {
      witnesses.invalid = index;
      return report('contradicted',reason);
    };
    if (first && measured.startErrorM > radiusM+epsilon) return contradiction(0,'wrong_start');
    if (first) witnesses.start = 0;
    for (let i=0; i<points.length; i++) {
      if (points[i].offM > corridorM+epsilon) return contradiction(i,'left_corridor');
      if (hops[i-1] > maxSpeedMps+epsilon) return contradiction(i,'too_fast_for_walk');
    }

    // Qualifying hold is a contiguous suffix: a visit followed by an exit
    // is not a take that ends on the mark. Test stability around the last
    // pose, not merely membership in a coarse arrival zone.
    let begin = points.length, dwell = null;
    for (let i=points.length-1; i>=0; i--) {
      if (points[i].distanceM > radiusM+epsilon || dist(points[i].p,last.p) > holdM+epsilon ||
          (i+1 < points.length && gaps.has(i+1))) break;
      begin = i;
    }
    if (begin < points.length) {
      dwell = span(rows[begin],rows.at(-1));
      witnesses.hold = { from:begin,to:points.length-1,spanMs:dwell };
    }
    const middle = points.findIndex(({along},i) => i>0 && i<begin && along>=0.25 && along<=0.75 &&
      along-first.along>=0.1);
    if (middle>=0) witnesses.progress = middle;

    if (meta.reason || gaps.size || meta.sampled < meta.requested || meta.sampled < 2)
      return report('inconclusive',meta.reason || (gaps.size ? 'sampling_gap' : 'incomplete_trace'));
    if (clockMs.min > timeoutMs) return report('not_observed','deadline_exceeded');
    if (middle < 0) return report('not_observed','no_sample_in_middle');
    if (!dwell) return report('not_observed','not_on_final_mark');
    if (dwell.max < dwellMs) return report('not_observed','dwell_too_short');
    if (dwell.min < dwellMs || clockMs.max > timeoutMs) return report('inconclusive','clock_bounds');
    return report('observed','sampled_arrival_and_dwell');
  }

  return {into:{blocking:{walkPlan,walkCheck}}};
}
