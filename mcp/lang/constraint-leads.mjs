// Look up evidence a caller could supply, not actions to take. At most
// eight fixed names can appear, so one separate game.contracts read suffices.
// Never pick a command from a brief, a recipe or a fuzzy help match.
const scope = {
  'blocking.plan': 'Test named offsets and footprint radii. Supply the geometry; no cast is placed or checked.',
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
  const screen = /\b(?:in (?:the )?frame|in (?:the )?shot|on ?screen|screen (?:position|size|left|right|coord\w*)|projected (?:height|size|width)|(?:edge|third|centre|center|part|region|area|side) of (?:the )?(?:frame|shot))\b/.test(q);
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
  const screenHold = durationMatters && hold && screen && (frameTarget || height);
  // A concurrent camera lock is not, on its own, evidence about a subject's pose.
  const poseHold = durationMatters && hold && fixedPose &&
    (worldDetail || position && !screenHold && !cameraHold);
  const cameraLocked = durationMatters && cameraHold;
  const twoKinds = cameraMove && acting || record && (cameraMove || acting);
  const overlappingWork = overlap && (screenHold || poseHold || cameraLocked || twoKinds) ||
    simultaneous && (screenHold || poseHold || cameraLocked || cameraMove || acting || record);
  const stationarySubject = /\b(?:stationary|static|motionless|fixed) (?:(?!(?:camera|lens|and|but|or|while|the|not)\b)\w+ ){0,2}(?:subject|object|prop|sculpture|statue|performer|actor|person|cast|figure|model|set piece)\b/.test(q) ||
    /\b(?:subject|prop|performer|actor|model|sculpture|statue) (?:is|stays|remains|stands) (?:stationary|static|motionless|still)\b/.test(q);
  return { overlappingWork, screenHold, poseHold, cameraLocked, lensPlan: screenHold && height && cameraMove && stationarySubject };
}

// Small, conservative vocabulary for hard requirements. Does not recognize
// every prerequisite or resolve scope, timing, entities, predicates or branches.
const fullInterval = q => /\b(?:throughout|continuously|without interruption|all the way|at all times|(?:every|each) frame|entirely through|(?:whole|entire|full) (?:time|take|shot|move|route|clip|sequence|duration)|from (?:start|beginning) to (?:finish|end)|never (?:los[et]\w*|vanish\w*|disappear\w*|leav\w*))\b/.test(q);
export function compoundObligations(text) {
  const q = normalize(text);
  const codes = [];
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
    if (!saved && unmet.includes('screen-hold') && sustained(q, fullInterval(q)).lensPlan) primary.push('dolly.plan');
    if (!saved && unmet.some(code => ['continuous-visibility','screen-hold','camera-hold'].includes(code)))
      primary.push('capture.observe');
    if (unmet.includes('pose-hold')) primary.push('continuity.analyse');
    if (unmet.includes('simultaneous-action') && /\b(?:cues?|choreograph\w*|in unison)\b/.test(q))
      primary.push('anim.rehearse');
    const secondary = related(clause).filter(name =>
      // A keep-out circle on a stage is not a camera travel check.
      name !== 'blocking.plan' && name !== 'blocking.fit' || !unmet.includes('camera-path-clearance'));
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
