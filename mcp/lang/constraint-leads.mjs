// Look up evidence a caller could supply, not actions to take. At most
// eight fixed names can appear, so one separate game.contracts read suffices.
// Never pick a command from a brief, a recipe or a fuzzy help match.
const scope = {
  'setLayout.plan': 'Author named anchors, props and keep-outs with supplied model-local boxes. Tests static world geometry, not support, stock asset availability, screen placement or rendered appearance.',
  'setLayout.export': 'Recheck the original static spec and return plain prefab input. Check explicit estimate and omission choices; ready does not build, attach or verify geometry in the game.',
  'composition.plan': 'Supply the duration, numeric regions, role lanes, cadence budget and required overlap. Designs evidence windows, not a timeline, movement or guaranteed overlap.',
  'composition.audit': 'Use the original same-script plan and bounded, common-clock receipts. Full corner projections check supplied region geometry, not visible pixels or continuous synchronization.',
  'blocking.plan': 'Test named offsets and footprint radii. Supply the geometry; no cast is placed or checked.',
  'blocking.walkPlan': 'Describe one short straight leg with a named role and supplied actor origins. Returns a spec with blocked provider state, not a path, task or cast binding.',
  'blocking.walkCheck': 'Check same-script pose evidence or supplied rows for corridor, arrival and dwell. A sampled arrival does not establish a movement task, gait, exact arrival instant or permission to fire a cue.',
  'blocking.fit': 'Try rigid shifts and turns against fixed keep-out circles. No guarantee of a clear passage.',
  'coverage.edit': 'Plan cuts from supplied boxes, static views and beats. Set an axis for screen direction; projections are not visibility.',
  'coverage.audit': 'Compare the original same-script edit to timed camera samples on one clock. Not proof of rendered action.',
  'continuity.analyse': 'Check supplied or watched world-space pose intervals for travel, turns or relative drift. No pixels or evidence between samples.',
  'anim.rehearse': 'Test a timed cue sheet for conflicts. No playback or synchronization proof.',
  'capture.matchTones': 'Compare encoded luma in complete observation reports, not bare stills. No colour or identity verdict.',
  'scout.plan': 'Find candidate floor paths in supplied heights. No obstacle or walkability test.',
  'timeline.probe': 'Before playback, sample the authored camera path in the current loaded scene. Read path and view hit intervals separately. Not a swept-volume or moving-target guarantee.',
  'capture.observe': 'If you later collect evidence, match fresh images and camera readbacks on the take clock. Measure the subject in the pixels. Report unsampled intervals; stills cannot establish continuous visibility or framing.',
  'dolly.plan': 'Author a move with stationary boxes, key poses and a projected height band. Solves sampled lens and framing bounds only, not a fixed pixel position, moving cast, clearance or footage.',
};
const reasons = {
  'explicit-live-take': 'A disposable live take requires its own reviewed spec and clear-stage confirmation. A prose brief does not authorize or start it.',
  'static-set-authoring': 'The authored static arrangement or requested prefab export is unbound. Supply model-local geometry, anchors and clearance requirements; planning or exporting a spec does not build the set.',
  'walk-to-mark': 'Movement to an authored mark is unverified. No reviewed arbitrary-mark NPC task is offered. A coordinate write, authored scene or animation is not evidence that the actor walked there.',
  'arrival-dependency': 'The cue or action depends on arrival. Bind the subject and destination, define the arrival witness and stop on misses or unknown timing. A timed cue or a nearby endpoint is not an arrival gate.',
  'before-action': 'The brief gates an action on prior work. Supply the prerequisite and its pass/fail rule before that action.',
  'conditional-action': 'The condition and branch are unbound. Determine what should happen when the condition is false or unknown.',
  'camera-path-clearance': 'Camera clearance between keys is unverified. Distinguish travel collisions from blocked lines of sight.',
  'continuous-visibility': 'Continuous subject visibility is unverified. Poses, ray samples and isolated stills cannot establish whole-take visibility.',
  'simultaneous-action': 'The brief requires overlapping work. Design one bounded take with a shared clock, independent roles, intervals and a stop rule; serial steps cannot promise synchronization.',
  'screen-hold': 'A sustained screen-space hold is unverified. Specify the target region or size, tolerance and interval; a single framing check or a world-space pose does not establish it.',
  'pose-hold': 'A sustained subject pose or formation is unverified. Specify the subject or relative anchor, tolerances and interval; a stationary endpoint does not establish a hold.',
  'camera-hold': 'A sustained camera pose or lens hold is unverified. Check the actual camera readbacks on the take clock; subject pose alone cannot establish it.',
  'evidence-gaps': 'The requested report of missing evidence needs a timed record of what was actually checked. Do not assign times or causes from this draft.',
};
const normalize = text => text.toLowerCase().replace(/[-_]/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');

// Keep screen-space, subject-space and the camera's own pose separate.
// In particular, "fixed in frame" does not say the actor stands still.
function sustained(q, whole) {
  const overlap = /\b(?:while|during)\b/.test(q);
  const simultaneous = /\b(?:simultaneous\w*|at (?:the )?same time|in unison|in parallel|in lockstep)\b/.test(q);
  const hold = /\b(?:keep\w*|hold\w*|maintain\w*|retain\w*|preserv\w*|stay\w*|remain\w*|lock\w*|never let|don't let|do not let)\b/.test(q);
  const directional = /\b(?:(?:screen|frame|picture)(?:'s)? (?:far |upper |lower |top |bottom )?(?:left|right|top|bottom|middle|centre|center)|(?:left|right|upper|lower|top|bottom|middle|centre|center)(?: hand)?(?: (?:side|half|third|corner|edge|quadrant|strip|band))?(?: of| in) (?:the )?(?:frame|shot|picture|screen)|(?:left|right|above|below) of (?:the )?(?:centre|center) (?:on ?screen|in (?:the )?frame))\b/.test(q);
  const screen = directional || /\b(?:in (?:the )?frame|in (?:the )?shot|on ?screen|screen (?:position|size|left|right|coord\w*)|projected (?:height|size|width)|(?:edge|third|centre|center|part|region|area|side) of (?:the )?(?:frame|shot))\b/.test(q);
  const height = /\b(?:size|height|scale)\b/.test(q) && /\b(?:projected|on ?screen|in (?:the )?frame|in (?:the )?shot|framing)\b/.test(q);
  const frameTarget = /\b(?:fixed|locked|constant|same|unchanged|unchanging|steady|stable|static|motionless|cent(?:er|r)ed|(?:left|right|upper|lower) third|tolerance|pixel\w*)\b/.test(q);
  const cameraHold = /\b(?:(?:static|fixed|stationary|locked(?: off)?) (?:camera|view|viewpoint|lens)|(?:camera|cam|viewpoint|lens) (?:itself )?(?:(?:must |should )?(?:stay|remains?|kept|is|be) )?(?:fixed|locked(?: off)?|static|still|stationary)|(?:keep|hold|lock) (?:the )?(?:camera|cam|viewpoint|lens) (?:fixed|locked(?: off)?|static|still|stationary)|without mov(?:e|ing) (?:the )?camera)\b/.test(q);
  const worldDetail = /\b(?:world (?:space|pose|position|axes)|in place|on (?:\w+ ){0,2}(?:marks?|footprints?)|heading|yaw|formation|spacing|separation|relative offset)\b/.test(q);
  const position = /\b(?:pose|position|distance|offset|still|stationary|motionless|drift)\b/.test(q);
  const fixedPose = /\b(?:fixed|constant|same|unchanged|steady|still|stationary|motionless|in place|on (?:\w+ ){0,2}(?:marks?|footprints?)|no drift|positions?|spacing|formation|separation|offset|distance)\b/.test(q);
  const record = /\b(?:film\w*|record\w*|shoot\w*|roll (?:camera|footage|the (?:shot|take)))\b/.test(q);
  const cameraMove = /\b(?:dolly|crane shot|slider move|tracking shot|orbit\w*|pull back|push in|truck (?:left|right)|(?:move|slide|pan|sweep|swing|crane) (?:\w+ ){0,3}(?:the )?(?:camera|lens|view)|(?:camera|lens|view) (?:slides?|moves?|pans?|swings?|tracks?))\b/.test(q);
  const acting = /\b(?:choreograph\w*|animat\w*|cue\w*|perform(?:s|ed|ing)?|bow(?:s|ed|ing)?|danc(?:e[sd]?|ing)|pivot\w*|gestur\w*|walk\w*|run(?:s|ning)?|step(?:s|ped|ping)?|accelerat\w*|revolv\w*|jump\w*|cross\w*|turn\w*|wave\w*)\b/.test(q);

  const durationMatters = overlap || simultaneous || whole || record || cameraMove && hold;
  const still = /\b(?:stationary|motionless|not mov(?:e|ing))\b/.test(q);
  const screenHold = durationMatters && (hold || directional && still) &&
    screen && (frameTarget || height || directional || still);
  // A concurrent camera lock is not, on its own, evidence about a subject's pose.
  // Intrinsic stillness plus a distinct directional region may call for
  // both measurements. "Stationary on screen" alone is not world stillness.
  const intrinsicStill = still && !cameraHold &&
    !/\b(?:stationary|motionless) (?:on ?screen|in (?:the )?frame)\b/.test(q);
  const poseHold = durationMatters && (hold || directional && intrinsicStill) && fixedPose &&
    (worldDetail || position && (!screenHold && !cameraHold || directional && intrinsicStill));
  const cameraLocked = durationMatters && cameraHold;
  const twoKinds = cameraMove && acting || record && (cameraMove || acting);
  const overlappingWork = overlap && (screenHold || poseHold || cameraLocked || twoKinds) ||
    simultaneous && (screenHold || poseHold || cameraLocked || cameraMove || acting || record);
  const stationarySubject = /\b(?:stationary|static|motionless|fixed) (?:(?!(?:camera|lens|and|but|or|while|the|not)\b)\w+ ){0,2}(?:subject|object|prop|sculpture|statue|performer|actor|person|cast|figure|model|set piece)\b/.test(q) ||
    /\b(?:subject|prop|performer|actor|model|sculpture|statue) (?:is|stays|remains|stands) (?:stationary|static|motionless|still)\b/.test(q);
  return { overlappingWork, screenHold, poseHold, cameraLocked, directional, lensPlan: screenHold && height && cameraMove && stationarySubject };
}

// Detect the event, not an instruction to schedule a cue. There is no
// general walk task, and a vehicle's arrival isn't a footstep check.
function arrival(q) {
  const foot = /\b(?:on foot|walk(?:s|ed|ing)?|step(?:s|ped|ping)?|jog(?:s|ged|ging)?|stroll\w*|stride|striding|march\w*|trek\w*|run(?:s|ning)?)\b/.test(q);
  const mark = /\b(?:marks?|footprints?|chalk (?:lines?|x)|taped? (?:lines?|x)|painted (?:x|cross)|marked spots?|stage spots?|target (?:position|coordinates)|specified (?:spot|position|coordinates))\b/.test(q) ||
    /\bto\s+\[\s*(?:\d+(?:\.\d+)?\s*,\s*){2}\d+(?:\.\d+)?\s*\]/.test(q);
  const to = /\b(?:to|toward|towards|onto|between|across to|from)\b/.test(q);
  const walker = foot && mark && to;
  const destination = mark || /\b(?:positions?|locations?|destinations?|stops?|coordinates?|endpoints?|corners?|stages?|platforms?|finish lines?|doors?|tables?|depots?|pavilions?|entrances?|gates?|riser|set|waypoints?)\b/.test(q);
  const event = /\b(?:on|upon) (?:(?:their|his|her|its|the) )?arrival\b/.test(q) ||
    /\b(?:when|once|as soon as|after|until|only if|provided that) (?:[a-z']+ ){0,8}(?:arriv(?:e[sd]?|ing)|get(?:s|ting)? to|mak(?:e[sd]?|ing) it to|step(?:s|ped|ping)? (?:on|onto|into|up to)|settle(?:s|d)? (?:on|at|there)|come(?:s)? to a (?:full )?stop on|(?:stands?|is|are) on (?:\w+ ){0,3}(?:marks?|footprint|tape|chalk))\b/.test(q) ||
    destination && /\b(?:when|once|as soon as|after|until|only if|provided that|on|upon) (?:[a-z']+ ){0,8}reach(?:es|ed|ing)?\b/.test(q);
  const readOnly = /^(?:please )?(?:watch|observe|monitor|track|check|verify|review|tell me|report)\b/.test(q);
  // A read such as "watch the cab until it arrives" can end at a known event
  // without dispatching a separate action. A cue condition is not that read.
  const followup = /\b(?:cue\w*|then|wave\w*|wav(?:ed|ing)|bow\w*|salut\w*|nod\w*|gestur\w*|applaud\w*|(?:start|stop|trigger|begin|end|play|record|film|pan|cut|open|close|spawn|move) (?:\w+ ){0,3}\w+)\b/.test(q);
  const gate = event && (!readOnly || followup);
  const subject = /\b(?:actors?|cast|peds?|performers?|dancers?|singers?|stagehands?|host|guest|lead|extra|walker|courier|soloist)\b/.test(q);
  const vehicle = /\b(?:car|van|taxi|cab|bike|bicycle|vehicles?|truck|bus|boat|motorcycle|drives?|driving)\b/.test(q);
  return { walker, gate, vehicle, markedGate: gate && mark && !vehicle && (foot || subject) };
}

function staticAuthoring(q) {
  const propSet = /\b(?:scenery|props?|plinths?|pedestals?|backdrops?|partitions?|display cases?|set dressing|display stands?)\b/.test(q);
  const draft = /\b(?:plan\w*|design\w*|draft\w*|lay out|layout|mock up|sketch\w*|arrang\w*|map out|author\w*)\b/.test(q);
  const space = /\b(?:anchors?|floor plan|clearance|spacing|footprints?|model bounds|local boxes|placeholder\w*|keep outs?|keep (?:\w+ ){0,3}(?:path|aisle|lane) (?:clear|free|open))\b/.test(q);
  const named = /\b(?:set layout|static (?:set|scenery|props?)|anchored (?:set|layout|display))\b/.test(q);
  const noExport = /\b(?:without|never|avoid|do not|don't|no) (?:export\w*|generat\w* (?:a )?prefab)\b/.test(q);
  const exportSpec = !noExport && /\b(?:prefab (?:input|spec|specification)|(?:export|package) (?:\w+ ){0,4}(?:prefab|layout|arrangement))\b/.test(q);
  return { arrange: exportSpec || draft && (named || propSet && space), exportSpec };
}

// Small, conservative vocabulary for hard requirements. Does not recognize
// every prerequisite or resolve scope, timing, entities, predicates or branches.
const fullInterval = q => /\b(?:throughout|continuously|without interruption|all the way|at all times|(?:every|each) frame|entirely through|(?:whole|entire|full) (?:time|take|shot|move|route|clip|sequence|duration)|from (?:start|beginning) to (?:finish|end)|never (?:los[et]\w*|vanish\w*|disappear\w*|leav\w*))\b/.test(q);
export function compoundObligations(text) {
  const q = normalize(text);
  const codes = [];
  if (/\bstage\.motiontake\b/.test(q)) codes.push('explicit-live-take');
  if (staticAuthoring(q).arrange) codes.push('static-set-authoring');
  const { walker, gate: arrives } = arrival(q);
  if (walker) codes.push('walk-to-mark');
  if (arrives) codes.push('arrival-dependency');
  if (/\b(?:before|prior to|ahead of) (?:you |we |the |this |next )?(?:take|playback|start\w*|film\w*|record\w*|play\w*|shoot\w*|roll\w*|move\w*|begin\w*|stag\w*|apply\w*|chang\w*|spawn\w*|export\w*)\b/.test(q) ||
      /\b(?:once|after) (?:you |we )?(?:you've |we've |it is |it's )?(?:check\w*|verif\w*|confirm\w*|review\w*|test\w*|validat\w*)\b/.test(q) ||
      /\b(?:only (?:after|once)|not until|hold off\b.{0,80}\buntil)\b/.test(q) ||
      /\b(?:do not|don't|never)\b.{0,80}\buntil\b/.test(q))
    codes.push('before-action');

  const missing = /\b(?:evidence (?:is )?(?:missing|absent|incomplete|unreliable)|(?:missing|no|incomplete|unreliable) evidence|evidence gaps?|coverage gaps?|how much of (?:the )?(?:take|shot|footage) (?:was |you )?check\w*|gaps? in (?:the )?(?:evidence|footage|coverage)|unverifi\w*|unobserv\w*|uncertain\w*|unchecked|unsampled|(?:can't|cannot|couldn't|could not|couldn't yet|no way to) (?:verify|see|confirm|tell))\b/.test(q);
  const report = missing && /\b(?:report|tell (?:me|us)|point out|flag|label|list|mark|identify|log|note|state|document|show where)\b/.test(q);
  // A fallback to reporting uncertainty is not authority for another action.
  const gate = /\b(?:only if|unless|provided that)\b/.test(q) ||
    /\bonly (?:film|record|roll|move|start|spawn|run|apply|export)(?: [a-z]+){0,4} if\b/.test(q);
  if (gate || /^if\b/.test(q) && !report)
    codes.push('conditional-action');

  const camera = /\b(?:cameras?|lens|dolly|slider|tracking shot|crane shot)\b/.test(q);
  const world = /\b(?:props?|walls?|pillars?|posts?|columns?|railings?|ceilings?|facades?|buildings?|barriers?|scenery|geometry|obstacles?|collision|collisions|terrain|arches?|trees?|beams?|map)\b/.test(q);
  const move = /\b(?:paths?|slides?|moves?|motion|arcs?|routes?|tracks?|waypoints?|keys?|keyframes?|segments?|sweeps?|between|spline|curve|through|along|course|travel\w*)\b/.test(q);
  const collision = /\b(?:collis\w*|collid\w*|clearance|intersect\w*|scrap\w*|hit\w*|bump\w*|clip\w*|pass\w* through|run\w* into|clear(?:s|ing)? (?:of|the)|stay clear|obstacle\w*)\b/.test(q);
  const impact = /\b(?:collis\w*|collid\w*|scrap\w*|hit\w*|bump\w*|pass\w* through|run\w* into)\b/.test(q);
  if (camera && collision && (move || impact) && (world || !/\bclip\w*\b/.test(q)))
    codes.push('camera-path-clearance');

  const whole = fullInterval(q);
  const visible = /\b(?:visib\w*|unocclu\w*|in view|in frame|on screen|in (?:the )?shot|occlu\w*|obscur\w*|unobstruct\w*|leav\w* (?:the )?frame|out of (?:frame|view)|hidden|los[et]\w* sight|disappear\w*)\b/.test(q);
  const holdOnCamera = /\b(?:keep|stay|remain|hold|maintain|los[et]\w*|leav\w*|vanish\w*|disappear\w*)\b/.test(q) &&
    /\b(?:while|during) (?:the |we |you )?(?:film\w*|record\w*|shoot\w*|roll\w*|shot|take|move)\b/.test(q);
  if ((whole || holdOnCamera) && visible) codes.push('continuous-visibility');
  const { overlappingWork, screenHold, poseHold, cameraLocked } = sustained(q, whole);
  if (overlappingWork) codes.push('simultaneous-action');
  if (screenHold) codes.push('screen-hold');
  if (poseHold) codes.push('pose-hold');
  if (cameraLocked) codes.push('camera-hold');
  if (report) codes.push('evidence-gaps');
  return codes;
}

export const obligationBlocker = (code, clause) => 'Clause ' + clause + ': ' + reasons[code];

function related(text) {
  const q = normalize(text);
  const shape = /\b(?:arc|crescent|semicircle|ring|circle|triangle|diamond|grid|rows?|columns?|line(?! of (?:action|sight))|wedge|zigzag)\b/.test(q);
  const layout = /\b(?:blocking|(?:stage|actor|cast) marks?|staging|restage|layout|formation|footprints?|staggered)\b/.test(q) ||
    shape && /\b(?:form|forming|arrange|stand|sit|gather|line up|space|pose|stage|place|hold|position|spread|cluster)\b/.test(q);
  const space = /\b(?:keep outs?|exclusion zones?)\b/.test(q) ||
    /\b(?:lane|aisle|passage|walkway|gap|corridor|path|entrance|doorway)\b/.test(q) &&
    /\b(?:leave|preserve|clear|open|free|unobstructed|unblocked)\b/.test(q);
  const cut = /\b(?:screen direction|screen left|screen right|line of action|(?:eye ?line|camera|action) axis|180(?: degree|°)? rule|shot list|storyboard|reverse (?:shot|angle)|intercut|match cut|cut (?:to|from|between|back)|cutaways?)\b/.test(q) ||
    /\b(?:cuts?|shots?|views?|angles?|framing|camera)\b/.test(q) && /\b(?:axis|eyeline|overlap|continuity|compose|switch|alternate|transition|close up|beats?)\b/.test(q);
  const leads = [];
  if (layout || space) leads.push('blocking.plan');
  if (space || layout && /\b(?:shift|rotate|restage|fit|obstacles?|clearance)\b/.test(q)) leads.push('blocking.fit');
  if (cut) leads.push('coverage.edit', 'coverage.audit');
  if (/\b(?:pose samples?|trajectory|relative (?:motion|drift)|position drift)\b/.test(q) ||
      /\b(?:hold|maintain|keep|stay|remain)\b/.test(q) && /\b(?:formation|distance|spacing|apart|offset|stationary)\b/.test(q))
    leads.push('continuity.analyse');
  if (/\b(?:cues?|choreograph\w*|synchroni[sz]\w*|in unison|on (?:the )?beat)\b/.test(q)) leads.push('anim.rehearse');
  if (/\bluma\b/.test(q) || /\b(?:brightness|exposure|contrast|luminance)\b/.test(q) &&
      /\b(?:match|same|compare|choose|rank|closest|within|reference|drift)\b/.test(q)) leads.push('capture.matchTones');
  if (/\b(?:height ?map|height grid|floor grid|floor heights?|terrain heights?)\b/.test(q)) leads.push('scout.plan');
  return leads;
}

// Only decorate the finished plan. Missing or extra hints never affect
// blockers, dependencies, readiness probes, recovery or the selected steps.
export function withConstraintLeads(plan, brief, listed, hasContracts) {
  const seen = new Set();
  const candidates = plan.review.map(row => {
    const unmet = row.unmet ?? [];
    const primary = [];
    if (unmet.includes('camera-path-clearance')) primary.push('timeline.probe');
    const clause = brief.slice(...row.span);
    const saved = /\b(?:saved|provided|recorded|existing|previous) (?:evidence|clips?|footage|takes?|images?|frames?)\b/i.test(clause);
    const q = normalize(clause);
    const previous = plan.review[row.clause - 2];
    const { directional, lensPlan } = sustained(q, fullInterval(q));
    const { exportSpec } = staticAuthoring(q);
    if (unmet.includes('static-set-authoring')) {
      primary.push('setLayout.plan');
      if (exportSpec) primary.push('setLayout.export');
    }
    const holds = unmet.some(code => ['screen-hold','pose-hold','camera-hold'].includes(code));
    if (holds && (unmet.includes('simultaneous-action') || directional && unmet.includes('screen-hold')))
      primary.push('composition.plan','composition.audit');
    // A prior short leg is a candidate source, not a binding or proof that
    // this gate refers to the same subject. Don't point vehicles at foot checks.
    const { markedGate, vehicle } = arrival(q);
    if (unmet.includes('walk-to-mark') || markedGate ||
        unmet.includes('arrival-dependency') && !vehicle && previous?.unmet?.includes('walk-to-mark'))
      primary.push('blocking.walkPlan', 'blocking.walkCheck');
    if (!saved && unmet.includes('screen-hold') && lensPlan) primary.push('dolly.plan');
    if (!saved && unmet.some(code => ['continuous-visibility','screen-hold','camera-hold'].includes(code)))
      primary.push('capture.observe');
    if (unmet.includes('pose-hold')) primary.push('continuity.analyse');
    if (!unmet.includes('arrival-dependency') && unmet.includes('simultaneous-action') && /\b(?:cues?|choreograph\w*|in unison)\b/.test(q))
      primary.push('anim.rehearse');
    const secondary = related(clause).filter(name => {
      // Screen-left as a hold target is not automatically a continuity cut.
      if (directional && unmet.includes('screen-hold') && name.startsWith('coverage.') &&
          !/\b(?:cuts?|intercut|reverse angle|shot list|line of action|screen direction)\b/.test(q)) return false;
      // A scheduled cue cannot substitute for an event gate.
      if (name === 'anim.rehearse' && unmet.includes('arrival-dependency')) return false;
      // A keep-out circle on a stage is not a camera travel check.
      return name !== 'blocking.plan' && name !== 'blocking.fit' ||
        !unmet.some(code => ['camera-path-clearance','static-set-authoring'].includes(code));
    });
    return { primary, secondary };
  });
  // Protect evidence references from crowd-out by earlier, broad matches.
  const offer = name => {
    if (seen.size < 8 && listed(name) && !plan.steps.some(s => s.use === name)) seen.add(name);
  };
  for (const { primary } of candidates) primary.forEach(offer);
  for (const { secondary } of candidates) secondary.forEach(offer);
  if (!seen.size) return plan;
  const contractLeads = Object.fromEntries([...seen].map(name => [name, scope[name]]));
  const review = plan.review.map((row, i) => {
    const { primary, secondary } = candidates[i];
    const leads = [...new Set([...primary, ...secondary])].filter(n => seen.has(n));
    return leads.length ? { ...row, leads } : row;
  });
  const note = 'Review leads are partial references, not steps, support or resolved constraints. Some describe offline methods; others require a live read. ' +
    (hasContracts ? 'Pass the contractLeads keys to game.contracts separately.' : 'Check each name in help separately.');
  const result = { ...plan, review, contractLeads, limits: [...plan.limits, note] };
  // Drop only optional advice if it could clip any original refusal or cleanup.
  return JSON.stringify(result, null, 1).length <= 13500 ? result : plan;
}
