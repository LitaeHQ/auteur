// Look up evidence a caller could supply, not actions to take. At most
// eight fixed names can appear, so one separate game.contracts read suffices.
// Never pick a command from a brief, a recipe or a fuzzy help match.
const scope = {
  'practicalLayout.plan': 'Supply the fixed view and actual capture size, two independent matte patches, bulb pivot bounds and keep-outs. Candidate regions and lamp marks are supplied geometry, not an illumination or exposure prediction.',
  'practical.plan': 'Validate a proposed mark, explicitly supplied camera ID, non-grey RGB and disjoint target/control crops for off, colour, off commands. Syntax only: no emitter readback, site check, camera lease, light measurement or take.',
  'stage.motionPlan': 'Author named props, stage-local poses and beat times at a supplied origin and heading. Sweeps declared horizontal pivot circles only; no wall, floor, map, streamed model, playback or visibility verification.',
  'setLayout.rehearse': 'Pin an offline candidate for one to three new modeled parts and its own anchor. Execution stays blocked: lost build receipts cannot be reconstructed per part and teardown may lose its retry record.',
  'setLayout.auditTake': 'Use the original same-script rehearsal, complete prior ledger including gone IDs, exact build receipt, independent staged reads and later absence for root and every part. Supplied agreement is not a live verdict or cleanup authority.',
  'setLayout.plan': 'Author named anchors, props and keep-outs with supplied model-local boxes. Tests static world geometry, not support, stock asset availability, screen placement or rendered appearance.',
  'setLayout.rebase': 'Supply the existing layout spec, named anchor, new origin and yaw. Replace destination world-fixed keep-outs explicitly; the returned spec is proposed geometry, not an observed set or a move.',
  'setLayout.check': 'Compare the intended absolute marks against independently bound object rows and same-sample scale evidence. Unknown or displaced props remain unconfirmed or contradicted; supplied geometry is not live or visible proof.',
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
  'practical-layout': 'A usable lamp mark and framing are unverified. Choose a conservative fixture envelope and fixed capture view; off-frame geometry cannot establish illumination or absence of bloom.',
  'practical-site': 'For any later practical test, confirm a clear loaded site at in-game night (21:00–04:59), stable weather, an unchanged capture window and the same leased camera. Do not silently change clock or weather.',
  'practical-regions': 'Bind two separate stationary matte target and control regions at the actual capture size. Keep the fixture, bloom, sky, moving objects and overlays out of both samples.',
  'practical-control': 'An untouched control must be measured, not inferred from distance. Compare both patches and the final baseline from one fixed view; a new test requires fresh images.',
  'practical-lamp-state': 'The off, colour and off phases describe commands, not measured emitter states. The fixture has no emitter getter; require fresh comparisons and a return to baseline before interpreting a change.',
  'practical-appearance': 'The intended appearance needs independent visual review of original media. Pixel change does not establish a light source, exact colour, locked exposure or shadow shape.',
  'practical-limits': 'The reviewed fixture cannot direct a beam, set power or falloff, prescribe shadows, read back emitter colour or satisfy a daylight lamp test. Keep that requirement separate.',
  'explicit-live-take': 'A disposable live take requires its own reviewed spec and clear-stage confirmation. A prose brief does not authorize or start it.',
  'prop-motion-score': 'The staged prop motion is unbound. Specify an origin, heading, named models, stage-local poses and timing. A circle sweep is not map clearance, playback, visible motion or permission to move existing props.',
  'owned-set-rehearsal': 'This owned set can be rehearsed as data only. Execution remains blocked because an interrupted build can lose per-part receipts and teardown can lose the retry record.',
  'owned-set-receipts': 'The requested staged marks and cleanup need independent evidence. Preserve the complete prior ledger, exact build identities, staged readbacks and separate later absence of the root and every part; do not infer ownership or deletion from a name.',
  'set-transfer': 'The destination arrangement is unbound. Specify the source spec, destination anchor pose and world keep-outs. A rotated layout is supplied geometry, not a move or a clearance read.',
  'set-mark-evidence': 'The requested absolute destination marks are unverified. Compare independently bound props with the intended layout, not their opening poses or an export acknowledgement.',
  'framing-window': 'The time-qualified framing is unverified. Bind the target region and the event or interval on the take clock. Endpoints or an unrelated projection do not cover the window.',
  'appearance-window': 'The requested appearance in the time window needs manual review of the actual images or clip. Geometry, opacity guesses and timing alone cannot establish what appeared.',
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

const practicalObligations = ['practical-layout','practical-site','practical-regions','practical-control',
  'practical-lamp-state','practical-appearance','practical-limits'];
export const hasPracticalContext = row => row?.unmet?.some(code => practicalObligations.includes(code)) === true;

function practicalIntent(q, precedingPractical = false) {
  const known = /\b(?:practical (?:lamps?|light(?:s|ing)?|fixtures?|bulbs?|lanterns?)|hanging bulbs?|prop (?:lights?|lamps?|bulbs?))\b/.test(q);
  const object = known || /\b(?:lamps?|bulbs?|lanterns?)\b/.test(q);
  const draft = /\b(?:plan\w*|design\w*|rehears\w*|place\w*|position\w*|choose|pick|lay out|set up|stage|test\w*|experiment\w*)\b/.test(q);
  const view = /\b(?:fixed|locked(?: off)?|static|held|same|unchanged|stationary) (?:camera|view|frame|shot|lens)|\b(?:keep|lock|hold) (?:the )?(?:camera|view|frame|lens)\b/.test(q);
  const outside = /\b(?:off (?:camera|screen|frame)|offscreen|outside (?:the )?(?:frame|shot|picture|view)|out of (?:the )?(?:frame|shot|picture|view)|(?:bulb|fixture) envelope)\b/.test(q);
  const regions = /\b(?:rois?|matte (?:patch|surface|wall|panel|tile)s?|(?:target|receiving|sampling|sample|screen|analysis) (?:patch|region|area|crop|surface|panel|rectangle)s?|(?:two|separate|disjoint) (?:matte )?(?:patches|regions|crops)|capture (?:size|dimensions)|pixel measurements?)\b/.test(q);
  const control = /\b(?:control (?:patch|region|area|surface|panel|crop|roi|wall|side|tile)s?|untouched (?:control|surface|patch|panel|area|side|tile)|independent control|comparison patch|negative control|(?:the|a) control (?:stays|remains|changes|is)|unchanged (?:control|patch|area))\b/.test(q);
  const measure = /\b(?:compare|measure\w*|sample\w*|pixel\w*|control|baseline|verify|check|confirm|evidence|before and after|record)\b/.test(q);
  const cameraToggle = /\b(?:toggle\w*|switch\w*|turn\w*) (?:the |a |our |my )?(?:camera|lens|view) (?:on|off)\b/.test(q);
  const commands = /\boff[\s/→–,]+(?:on|colou?r|[a-z]{3,15})(?:[\s/→–,]+(?:and|back|to))?[\s/→–,]+off\b/.test(q) ||
    !cameraToggle && /\b(?:toggle\w*|switch\w*|turn\w*) (?:\w+ ){0,5}(?:on|off)\b/.test(q) ||
    /\b(?:unlit baseline|return to (?:the )?baseline|restore (?:the )?baseline|reset (?:the )?(?:lamp|emitter|bulb))\b/.test(q) ||
    precedingPractical &&
      /^(?:(?:compare|measure|sample|capture|set|start|end) (?:it )?)?(?:on|off|colou?r)(?:[,.!?]|$)/.test(q);
  const phase = commands || /\b(?:lamp state|fixture state|emitter (?:state|status|readback|colou?r))\b/.test(q);
  const site = /\b(?:night(?: time)?|midnight|stable weather|loaded (?:site|set|scene)|story mode|(?:do not|don't|never|without) chang\w* (?:the )?(?:time|clock|weather))\b/.test(q) || view;
  const appearance = /\b(?:illuminat\w*|light(?:ing|s)? (?:falls?|spill|cast|effect|reach)|lits?|lit (?:wall|surface|target|patch)|spill\w*|shadow\w*|glare|bloom|exposure|what (?:actually )?(?:lit|illuminat\w*)|what caused|(?:look|looks|appears|actually|visible) (?:brighter|colou?red|lit|bright|magenta|red|blue|violet)|(?:brightness|colou?r|hue) (?:change|gain|shift))\b/.test(q);
  const unsupported = /\b(?:aimable|aim (?:the |a )?(?:beam|spotlight|light)|(?:focus|shape|direct) (?:the |a )?beam|beam (?:width|angle|control)|spotlight|falloff|set (?:the )?power|(?:exact|sharp(?:ly edged)?|shaped|hard edged|crisp) shadows?|(?:read|verify|confirm) (?:the )?(?:actual )?emitter (?:colou?r|state)|daylight|midday|noon|during the day)\b/.test(q);
  const saved = /\b(?:review|compare|analyse|analyze|inspect|rank|verify)\b/.test(q) &&
    /\b(?:saved|provided|recorded|archived|existing|previous) (?:stills?|pictures?|images?|footage|frames?|takes?|captures?|evidence)\b/.test(q);
  const layout = !saved && (object && (outside && (draft || measure || view) || known && draft) ||
    precedingPractical && (outside || regions && view) && draft);
  const relevant = object && (layout || phase || regions || control || appearance && (known || measure) || unsupported && (known || draft || /\b(?:make|set|change|shape|direct|cast)\b/.test(q))) ||
    precedingPractical && (layout || phase || regions || control || site || appearance || unsupported);
  return {
    active: relevant, layout, phase, regions, control, site,
    appearance, unsupported, saved,
    spec: relevant && !saved && (layout || commands || regions || control || known && draft),
  };
}

const setObligations = ['static-set-authoring','set-transfer','set-mark-evidence'];
export const hasSetContext = row => row?.unmet?.some(code => setObligations.includes(code)) === true;

function staticAuthoring(q, precedingSet = false) {
  const propSet = /\b(?:scenery|props?|plinths?|pedestals?|backdrops?|partitions?|display cases?|set dressing|display stands?)\b/.test(q);
  const draft = /\b(?:plan\w*|design\w*|draft\w*|lay out|layout|mock up|sketch\w*|arrang\w*|map out|author\w*)\b/.test(q);
  const space = /\b(?:anchors?|floor plan|clearance|spacing|footprints?|model bounds|local boxes|placeholder\w*|keep outs?|keep (?:\w+ ){0,3}(?:path|aisle|lane) (?:clear|free|open))\b/.test(q);
  const named = /\b(?:set layout|static (?:set|scenery|props?)|anchored (?:set|layout|display))\b/.test(q);
  const arrangement = named || /\b(?:layouts?|arrangements?|prefabs?|(?:the |this |whole |entire |same |existing )set|(?:static|same|existing|saved|whole|entire) display)\b/.test(q);
  const relocate = /\b(?:rebas\w*|relocat\w*|transfer\w*|transplant\w*|reus\w*|recreat\w*|restag\w*|rotat\w*|reorient\w*|turn(?:s|ed|ing)?|carry (?:it|the set|the layout) over|move (?:it|the (?:set|layout|arrangement)))\b/.test(q);
  const newSite = /\b(?:another|different|new|next|second|destination) (?:stage|set|site|hall|gallery|booth|pad|studio|spot|floor|venue|anchor)\b/.test(q);
  const propTransfer = /\b(?:same|existing|entire|all|original|saved|whole) (?:\w+ ){0,3}(?:props?|set|arrangement|layout|display)\b/.test(q);
  const spin = /\b(?:rotat\w*|yaw|reorient\w*|rebas\w*|(?:quarter|half) turn|around (?:the )?anchor)\b/.test(q);
  const actor = /\b(?:actors?|peds?|performers?|dancers?|singers?|host|guest)\b/.test(q);
  const cameraOnly = /\b(?:rotat\w*|turn\w*|mov\w*|reorient\w*) (?:the |a |our |my )?(?:camera|lens|view)\b/.test(q) &&
    !/\b(?:rebas\w*|transferr?\w*|relocat\w*|reus\w*)\b/.test(q);
  const transfer = !cameraOnly && (!actor || propSet || named) && relocate &&
    (arrangement || (propSet || propTransfer || precedingSet) && (newSite || spin));
  const noExport = /\b(?:without|never|avoid|do not|don't|no) (?:export\w*|generat\w* (?:a )?prefab)\b/.test(q);
  const exportSpec = !noExport && (
    /\b(?:prefab (?:input|spec|specification)|(?:export|package) (?:\w+ ){0,4}(?:prefab|layout|arrangement))\b/.test(q) ||
    precedingSet && /\b(?:export|package) (?:it|(?:(?:the|that|this|revised|transferred|rebased|resulting) ){1,3}(?:result|spec|data|set))\b/.test(q));
  const inspect = /\b(?:check\w*|verif\w*|confirm\w*|compare\w*|measure\w*|audit\w*|recheck\w*|readback\w*|read back)\b/.test(q);
  const absolute = /\b(?:marks?|pivots?|poses?|positions?|scales?|bounds|footprints?|support contact|top contact|clearance)\b/.test(q);
  const evidence = /\b(?:actual|independent|observ\w*|measured|readbacks?|read back|placed|placed set|installed|land\w*|against|on (?:\w+ ){0,2}marks?|destination|rebased|intended|original|authored|recorded|settled)\b/.test(q);
  const readback = inspect && absolute && evidence && (propSet || arrangement || precedingSet && !actor);
  const design = draft && !readback && (named || propSet && space);
  return { arrange: exportSpec || design && !transfer, exportSpec, transfer, readback };
}

// The score is a separate, stage-local prop contract, not a way to move
// the objects in a static layout or issue movement to the camera or cast.
const propNoun = '(?:props?|scenery|panels?|signboards?|signs?|backdrops?|curtains?|partitions?|cutouts?|plinths?|pedestals?|displays?|screens?|set pieces?|puppets?)';
const propVerb = '(?:slid(?:e[sd]?|ing)|swivell?(?:s|ed|ing)?|rotat(?:e[sd]?|ing)|turn(?:s|ed|ing)?|lift(?:s|ed|ing)?|rais(?:e[sd]?|ing)|lower(?:s|ed|ing)?|swing(?:s|ing)?|ris(?:e[sn]?|ing)|mov(?:e[sd]?|ing))';
const propObject = new RegExp('\\b' + propVerb + ' (?:(?!(?:camera|lens|view|actor|cast|driver|player|vehicle)\\b)[a-z]+ ){0,3}' + propNoun + '\\b');
const movingSubject = new RegExp('\\b' + propNoun + ' (?:(?:to|then|also|must|should|will|can) )?' + propVerb + '\\b');
const propChoreography = new RegExp('\\b(?:animate|choreograph|keyframe|score) (?:[a-z]+ ){0,3}' + propNoun + '\\b');
function stageScore(q) {
  const shape = /\b(?:scores?|beats?|timed|keyframes?|choreograph\w*|stage local|temporary (?:stage|set)|move time|hold time|trajectory|sweep)\b/.test(q);
  const localMove = /\b(?:slide|sliding|swivel\w*|lift\w*|rise|rises|rising|raise|raises|raising|lower\w*|swing\w*)\b/.test(q);
  return /\bstage\.motionplan\b/.test(q) || !/\bstage\.motiontake\b/.test(q) &&
    (propChoreography.test(q) || (shape || localMove) && (propObject.test(q) || movingSubject.test(q)));
}

function ownedSetReview(q, previous) {
  const fromScope = previous?.unmet?.some(x => ['owned-set-rehearsal','owned-set-receipts'].includes(x));
  const owned = /\b(?:owned|disposable|temporary|trial|isolated) (?:static )?(?:sets?|layouts?|props?|assembl(?:y|ies)|prefabs?|scenery)\b/.test(q);
  const parts = /\b(?:assembly|prefab|static set|static props|root and (?:every |each )?part|owned scope|set builder|staged prop)\b/.test(q);
  const draft = /\b(?:rehears\w*|dry run|preflight|draft\w*|plan\w*|inspect\w*|prepare\w*)\b/.test(q);
  const audit = /\b(?:audit\w*|reconcil\w*|verif\w*|review\w*|check\w*|inspect\w*)\b/.test(q);
  const creation = /\b(?:build receipts?|prior ledger|whole ledger|object identities|whole scope|creation receipts?)\b/.test(q);
  const scope = creation || /\b(?:readbacks?|staged read|scope)\b/.test(q);
  const cleanup = /\b(?:cleanup|teardown|after remov\w*|absence|absent|disappear\w*|gone|left behind)\b/.test(q);
  const fullAudit = creation || cleanup ||
    fromScope && /\b(?:audit\w*|reconcil\w*)\b/.test(q) && (scope || /\breceipts?\b/.test(q));
  return {
    rehearsal: /\bsetlayout\.rehearse\b/.test(q) ||
      draft && (owned || parts && scope && cleanup) && (!stageScore(q) || parts),
    receipts: /\bsetlayout\.audittake\b/.test(q) ||
      audit && fullAudit && (owned || parts || fromScope || hasSetContext(previous)),
  };
}

function qualifiedFraming(q, directional) {
  const event = /\b(?:while|during|when|as soon as|the moment|until)\b/.test(q) ||
    /\b(?:as|after|before|once) (?:[a-z']+ ){0,5}(?:pass\w*|cross\w*|enter\w*|exits?|arriv\w*|reaches?|depart\w*|turns?|rolls?|moves?|stops?|begins?|fires?|cut|cue|move|beat|take)\b/.test(q) ||
    /\b(?:between (?:the )?(?:cues|beats|cuts|shots)|(?:at|on) (?:the )?(?:cue|cut|beat|moment|opening|end of (?:the )?take)|(?:at|from|between) \d+(?:\.\d+)?\s*(?:s|sec|seconds?|ms)\b)/.test(q);
  const frameCue = /\b(?:frame\w*|show\w*|compos\w*|refram\w*|crop\w*|check\w*|verif\w*|confirm\w*|appear\w*|place\w*|position\w*)\b/.test(q) ||
    /\b(?:in (?:the )?shot|in (?:the )?frame|on ?screen|projected (?:height|size|width)|(?:edge|third|centre|center) of (?:the )?(?:frame|shot))\b/.test(q);
  const picture = /\b(?:frame|shot|on ?screen|projected|crop|picture|composition|viewfinder)\b/.test(q);
  const appearance = /\b(?:actually visible|visibly|visible|appears?|appearance|can (?:you |we )?see|readable|legible|unobscur\w*|uncropped|unobstruct\w*|hidden|occlu\w*|look(?:s|ed) clear)\b/.test(q);
  return { frame: event && frameCue && (directional || picture), appearance: event && appearance };
}

// Small, conservative vocabulary for hard requirements. Does not recognize
// every prerequisite or resolve scope, timing, entities, predicates or branches.
const fullInterval = q => /\b(?:throughout|continuously|without interruption|all the way|at all times|(?:every|each) frame|entirely through|(?:whole|entire|full) (?:time|take|shot|move|route|clip|sequence|duration)|from (?:start|beginning) to (?:finish|end)|never (?:los[et]\w*|vanish\w*|disappear\w*|leav\w*))\b/.test(q);
export function compoundObligations(text, previous = undefined) {
  const q = normalize(text);
  const codes = [];
  if (/\b(?:stage\.motiontake|practical\.take)\b/.test(q)) codes.push('explicit-live-take');
  const lamp = practicalIntent(q, hasPracticalContext(previous));
  if (lamp.active) {
    if (lamp.layout) codes.push('practical-layout');
    if (!lamp.saved && (lamp.site || lamp.phase || lamp.spec)) codes.push('practical-site');
    if (lamp.layout || lamp.regions || lamp.control || lamp.phase) codes.push('practical-regions');
    if (lamp.control) codes.push('practical-control');
    if (lamp.phase) codes.push('practical-lamp-state');
    if (lamp.appearance || lamp.saved) codes.push('practical-appearance');
    if (lamp.unsupported) codes.push('practical-limits');
  }
  if (stageScore(q)) codes.push('prop-motion-score');
  const owned = ownedSetReview(q, previous);
  if (owned.rehearsal) codes.push('owned-set-rehearsal');
  if (owned.receipts) codes.push('owned-set-receipts');
  const { arrange, transfer, readback } = staticAuthoring(q, hasSetContext(previous));
  if (arrange) codes.push('static-set-authoring');
  if (transfer) codes.push('set-transfer');
  if (readback) codes.push('set-mark-evidence');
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
  const continuous = (whole || holdOnCamera) && visible;
  if (continuous) codes.push('continuous-visibility');
  const { overlappingWork, screenHold, poseHold, cameraLocked, directional } = sustained(q, whole);
  const timing = qualifiedFraming(q, directional);
  if (timing.frame && !screenHold && !continuous && (!cameraLocked || directional)) codes.push('framing-window');
  if (timing.appearance && !continuous) codes.push('appearance-window');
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
    const lamp = practicalIntent(q, hasPracticalContext(previous));
    if (unmet.includes('practical-layout')) primary.push('practicalLayout.plan');
    if (hasPracticalContext(row) && lamp.spec) primary.push('practical.plan');
    if (unmet.includes('prop-motion-score')) primary.push('stage.motionPlan');
    if (unmet.includes('owned-set-rehearsal') || unmet.includes('owned-set-receipts'))
      primary.push('setLayout.rehearse');
    if (unmet.includes('owned-set-receipts')) primary.push('setLayout.auditTake');
    const { directional, lensPlan } = sustained(q, fullInterval(q));
    const { exportSpec } = staticAuthoring(q, hasSetContext(previous));
    const transferred = unmet.includes('set-transfer');
    if (transferred) primary.push('setLayout.rebase');
    if (unmet.includes('static-set-authoring')) {
      // A rebase emits a revised spec; export checks that spec independently.
      if (!transferred && !previous?.unmet?.includes('set-transfer')) primary.push('setLayout.plan');
      if (exportSpec) primary.push('setLayout.export');
    }
    if (unmet.includes('set-mark-evidence')) primary.push('setLayout.check');
    const timedView = unmet.some(code => ['framing-window','appearance-window'].includes(code));
    const holds = unmet.some(code => ['screen-hold','pose-hold','camera-hold'].includes(code));
    if (timedView || holds && (unmet.includes('simultaneous-action') || directional && unmet.includes('screen-hold')))
      primary.push('composition.plan','composition.audit');
    // A prior short leg is a candidate source, not a binding or proof that
    // this gate refers to the same subject. Don't point vehicles at foot checks.
    const { markedGate, vehicle } = arrival(q);
    if (unmet.includes('walk-to-mark') || markedGate ||
        unmet.includes('arrival-dependency') && !vehicle && previous?.unmet?.includes('walk-to-mark'))
      primary.push('blocking.walkPlan', 'blocking.walkCheck');
    if (!saved && unmet.includes('screen-hold') && lensPlan) primary.push('dolly.plan');
    if (!saved && unmet.some(code => ['continuous-visibility','screen-hold','camera-hold','appearance-window'].includes(code)))
      primary.push('capture.observe');
    if (unmet.includes('pose-hold')) primary.push('continuity.analyse');
    const propOnly = unmet.includes('prop-motion-score') && !/\b(?:actors?|cast|peds?|performers?|dancers?|singers?)\b/.test(q);
    if (!propOnly && !unmet.includes('arrival-dependency') && unmet.includes('simultaneous-action') && /\b(?:cues?|choreograph\w*|in unison)\b/.test(q))
      primary.push('anim.rehearse');
    const secondary = related(clause).filter(name => {
      // Screen-left as a hold target is not automatically a continuity cut.
      if (directional && (unmet.includes('screen-hold') || timedView) && name.startsWith('coverage.') &&
          !/\b(?:cuts?|intercut|reverse angle|shot list|line of action|screen direction)\b/.test(q)) return false;
      // A scheduled cue cannot substitute for an event gate.
      if (name === 'anim.rehearse' && (propOnly || unmet.includes('arrival-dependency'))) return false;
      // A keep-out circle on a stage is not a camera travel check.
      return name !== 'blocking.plan' && name !== 'blocking.fit' ||
        !hasSetContext(row) && !unmet.includes('camera-path-clearance');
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
