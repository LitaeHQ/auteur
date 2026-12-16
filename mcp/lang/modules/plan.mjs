// Static planning, not an executor. Never infer effects from an absent "changes" field:
// the reference has grouped entries, overloaded getters/setters and user callbacks.
import { planFor } from '../../knowledge/intents.mjs';
import { compoundObligations, obligationBlocker, withConstraintLeads } from '../constraint-leads.mjs';
import { commandEntry, sceneRoutes } from '../scene-routes.mjs';
import { productionProfiles } from '../production-leads.mjs';

export const api = [{
  name: 'game.plan',
  sig: 'await game.plan(goalOrCalls, { readOnly = false, requireUndo = false } = {})',
  returns: '{ state: "draft" | "blocked", executed: false, source, review?, contractLeads?, blockers, preflight, steps, recheck, finally, limits }',
  tags: ['planner', 'ordered', 'workflow', 'dependencies', 'preconditions', 'explain', 'recovery', 'read only'],
  summary: 'Offline. Turn a short scene brief or 1–8 exact call names in order into a rehearsal plan. Prose gives leads only: compare every review span with the original brief, not just the steps. review[].unmet flags recognizable prerequisites, overlap, holds and evidence obligations, not a complete parse. Optional contractLeads point to partial checks even when blocked; inspect with game.contracts. Maps preconditions, evidence, scoped cleanup and missing dependencies; brackets a take and rechecks placement after motion. Optional inputSteps suggest prior results, not bindings. Position capture.start just before the action to film. readOnly rules out scene changes and recording; requireUndo rules out actions without scoped recovery. No code generated or executed, no sign of live support. A draft still needs argument, subject, timing and permission checks. See game.routes for wider discovery.',
  example: 'return await game.plan(["capture.start", "place.fit", "cam.orbit", "journey.watch"])',
}];

const read = (need, proof, before = [], verify = []) => ({ effect: 'read', need, proof, before, verify });
const offline = (need, proof) => ({ effect: 'offline', need, proof });
const moving = {
  effect: 'camera', before: ['cam.status'], verify: ['timeline.status', 'capture.observe'],
  need: 'Idle camera and timeline; bounded shot, probe first. Keep its handle.',
  proof: 'Inspect playback, held tracks and problems; sample the path during playback, not after stopping.',
  close: 'In this step’s finally stop the returned handle; inspect end state and camera release before the next step.',
};
const placement = {
  effect: 'placement', before: ['spatial.box'], verify: ['spatial.relation', 'shot'],
  need: 'Known parent, detached child, known starting pose and scale. Preserve result.undo or error.undo in this script.',
  proof: 'Compare attachment, separation and rotation against tolerance. Model boxes are not visible surfaces.',
  undo: 'place.undo', restore: 'Use same-script token. Check restored count, priorScale and every final pose; retain partial token.',
};
const trip = {
  before: ['journey.plan', 'Vehicle.driver'], verify: ['Entity.pos', 'Entity.speed'],
  need: 'Bind driver, car and stops. Start outside stop zones. Reserve time for dwell and cleanup.',
  proof: 'Require arrived, reached == total, ordered legs and final dwell. Report sampling gaps.',
};
const profiles = new Map(Object.entries({
  ...productionProfiles,
  'workbench.find': offline('Search the closed offline vocabulary by keyword or exact method.',
    'Inspect upstream names, feeds and units; a text match is not a usable model or proof of coverage.'),
  'workbench.rehearse': offline('Supply a typed graph of 1–12 models. No extensions or callbacks; match source timebases and expected labels.',
    'Check each node and frontier. Keep the original in this script. Modeled calculations are not live, audio or visual evidence.'),
  'workbench.repair': offline('Use an original report from this script and replace complete inputs by node ID. Rehearse again to change links.',
    'Inspect repair, skipped nodes, clock guards and reused branches. This forks a model, not an undo of a live action.'),
  'workbench.read': offline('Use the intended original rehearsal or repair receipt in this script and one node ID.',
    'Read the status before inspecting the detached report. A copied detail is not an upstream receipt.'),
  'scout.scan': read('Choose a loaded world XYZ centre. Check layers without visit or load. Bound the grid and optional route probes.',
    'Inspect coverage. For a path require route.state sampled, never an incomplete prefix. Patches are floor samples, not actor origins, walkability or sight lines.', ['world.surfaces']),
  'scout.plan': offline('Use heights with origin, stepM and maxStepM. Path endpoints are [column,row] indices.',
    'Supplied grid only. Check gaps and route state. A replay inherits no rays and can miss obstacles.'),
  'blocking.copy': read('Recheck distinct named entities. Choose an anchor role and conservative footprint radii.',
    'Require ok and spec; inspect plan.ok separately. One frame of offsets and yaw, not identity, gaze or movement.', ['Entity.inspect']),
  'blocking.plan': offline('Supply a spec: world origin, named stage offsets, radii and world keep-outs. Keep the input spec.',
    'Check ok, conflicts and minGapM. Returns computed marks, not a spec or evidence of terrain, placement or visibility.'),
  'blocking.walkPlan': offline('Supply a named role, level-set actor origins and explicit tolerances. Retain the supplied spec, not a task handle.',
    'Require explicit provider state. A blocked authoring result is not permission or ability to move the actor.'),
  'blocking.walkCheck': {
    ...offline('Use the explicit leg spec and original same-script watch or supplied pose rows. Check only one actor and leg.',
      'Require independently witnessed start, progress, arrival and dwell. Supplied samples are replay; no cue is gated or task confirmed.'),
    before: ['continuity.analyse','continuity.frames'],
  },
  'blocking.fit': offline('Use a spec and bounded local shifts and turns. Keep world obstacles fixed.',
    'Require ok and spec. The least conflicting failed plan is not usable. A fit moves no actors and tests only declared footprints.'),
  'blocking.check': read('Bind distinct existing entities to the spec by role. Choose position and heading tolerances.',
    'Inspect roles, measured gaps and problems. One frame cannot establish a hold, gaze or visibility.', ['blocking.plan', 'Entity.inspect']),
  'blocking.take': {
    effect: 'temporary cast', before: ['blocking.plan'], verify: ['blocking.check', 'shot', 'intent.journals'],
    need: 'New peds only. Confirm a clear loaded exterior, ped origins above ground and exact models. Use only a bounded, audited read callback.',
    proof: 'Inside the callback recheck marks and take a fresh picture without focus or save. Inspect check, result and picture separately; completed is not visual proof.',
    close: 'Do not reuse this cast after the callback. Check automatic cleanup.ok and cleanup.uncertain before proceeding. Reconcile untrusted receipts manually; never bulk delete.',
    undo: 'intent.undo', restore: 'Only retry a remaining undo token for this take on the same worker and session. Verify absence; never use all.',
    loss: 'Lost spawn receipts and arbitrary callback edits cannot be safely undone.',
  },
  'observations.open': offline('Before display, project the original result to plain JSON with counts, warnings and limits. Return one page alone.',
    'Check snapshot and pages. Cannot recover already clipped data. worldComplete stays null; packaging time is not capture time.'),
  'observations.page': offline('On the same worker follow next until null, or use snapshot for page one. Return one page alone.',
    'Require contiguous pages from one snapshot. On expiry restart from a new read; do not splice pages.'),
  'observations.read': offline('On the same worker pass snapshot, not next. Filter the detached copy before returning it.',
    'Historical input only. Preserve source limits; recheck current identities before acting. Not a live receipt or undo token.'),
  'continuity.watch': read('Recheck identities and bind distinct entities, not survey rows. Set bounded spacing. Keep the original result in this script.', 'Check source, sample count and gaps. Does not cause motion. Motion between samples is unknown.', [], ['continuity.analyse']),
  'continuity.analyse': offline('Use an original same-script watch result or supplied pose intervals. Define tolerances and require motion separately from formation.', 'Check source and each witness. Provided rows are replay only; neither pose nor timing proves visibility.'),
  'continuity.frames': read('Use the original same-script watch result, not a JSON copy. Select a bounded sample window.', 'Inspect interval bounds and missing samples. Copies replay as provided data.', ['continuity.watch']),
  'continuity.at': read('Use the original same-script watch result and a timestamp on the same host clock, not a survey receipt time.', 'Reject gap or outside. Even overlap does not establish a rendered pose.', ['continuity.watch']),
  'world.scan': read('Bound radius and counts.', 'Inspect coverage, warnings and truncation; missing is not absent.'),
  'world.survey': read('Bound radius and candidate count.', 'Inspect sources and relationships. Candidates do not establish visibility or absence.'),
  'world.select': offline('Use a full current or saved survey. Choose anchor handle and filters; side uses its heading, not the camera.', 'Sample only. Check coverage and recheck identity live before acting. A match is not permission.'),
  'world.changes': offline('Use two full surveys in receipt order from one known session and build.', 'Check ambiguous identities and sample turnover. Endpoint shifts do not prove a path, spawn or removal.'),
  'prefab.parts': offline('Choose dimensions and material.', 'Inspect errors and no-match. Catalog estimates are not streamed geometry.'),
  'practicalLayout.plan': offline('Supply the fixed look-at view at the actual capture size, separate stationary matte patch geometry, conservative fixture pivot bounds and keep-outs.',
    'Require planned and an eligible recommendation. Padded frame and pivot distances are geometric filters only, not light, exposure, visible placement, live clearance or control isolation.'),
  'practical.plan': offline('Supply the mark, nominated camera ID, non-grey RGB, disjoint target/control crops and settling time. A draft can use a synthetic ID; it does not bind or acquire a camera.',
    'Inspect normalized emitter RGB and off, colour, off command labels. No emitter readback, rendered evidence, loaded-site verification or approval to run a take.'),
  'game.lightPlan': offline('Pick named looks or times.', 'Validate each preset. A time is not a prediction of light.'),
  'anim.rehearse': offline('Name roles and time the cues.', 'Inspect timing conflicts and warnings. No playback evidence.'),
  'dolly.plan': offline('Supply stationary boxes and authored keys. Choose the permitted projected height band and camera/lens rates.',
    'Inspect blocked time/segment and sampled bounds. Does not choose new paths, move the camera, prove a pixel lock or cover moving subjects.'),
  'stage.motionPlan': offline('Supply a stage origin and yaw, one to three exact prop models with conservative pivot radii and one to six explicitly authored stage-local poses per beat.',
    'Inspect ok, conflicts and duration. Swept pivot circles do not test walls, floor support, streamed bounds, settled playback or visibility. Does not move, stage or read any object.'),
  'setLayout.rehearse': offline('Supply the intended static set spec for one to three modeled props plus its new anchor. Inspect the pinned draft and explicit scales.',
    'Execution remains blocked: losing a build reply can lose per-part creation receipts, and teardown can discard the retry record before individual absence is verified.'),
  'setLayout.auditTake': {
    ...offline('Keep the original same-script rehearsal. Supply the complete prior ledger including gone IDs, exact build receipt, independent staged rows and a later check of root and every part.',
      'Judge marks, supplied scope and individual absence separately. A sampled audit cannot authenticate runtime identities, infer visibility or authorize cleanup.'),
    before: ['setLayout.rehearse'],
  },
  'setLayout.plan': offline('Supply named anchors, unscaled model-local bounds, static props and keep-outs. Pick explicit clearances.',
    'Inspect every conflict count and provider limits. Geometry cannot confirm a model, actual collision, visual placement or physical support.'),
  'setLayout.rebase': offline('Retain the original layout spec. Choose the destination anchor, world origin and yaw. Explicitly replace any world-fixed keep-outs.',
    'Require plan.ok. Use the returned spec only for that destination; no object moved, and no loaded-set collision was checked.'),
  'setLayout.check': offline('Use the intended destination spec, independently bound object IDs/handles, same-session pose and model rows, and same-sample collision-top evidence for scale.',
    'Inspect firstMismatch, all supplied conflicts and every retained page. A loose or held-but-displaced group can fail absolute marks; supplied samples do not certify live identity, support or visibility.'),
  'setLayout.export': offline('Use the intended authored layout spec and select the root anchor. Decide intentionally whether estimates or placeholder omissions are allowed.',
    'Ready means a representable prefab input, not a build or a scene change. Review omitted parts and reasons.'),
  'composition.plan': offline('Supply role lanes, numeric regions, time spans and minimum overlaps for one proposed take.',
    'Inspect blocked reasons, active windows and sampling budget. This is an evidence design, not an action schedule or proof of rendering.'),
  'composition.audit': {
    ...offline('Use the original same-script plan and supplied, independently read receipts on the same host clock.',
      'Require mechanical witnesses within the declared overlap; preserve gaps and counterexamples. Review actual visuals separately.'),
    before: ['composition.plan'],
  },
  'coverage.edit': offline('Supply named boxes, static views and timed beats. Include any rehearsal cues. Keep the original planned edit in this script.',
    'Require planned, not blocked. Inspect cuts, roles and clearance. Projected boxes do not prove visibility or move the camera.'),
  'coverage.audit': {
    ...offline('Use the original same-script planned edit, one uninterrupted 1x clock and ordered capture.observe reports from that take. A JSON edit copy cannot be used.',
      'Require sampled, not inconclusive. Budget one image per cue time and at least one per beat, 12 total. Supplied camera samples do not prove action or visibility.'),
    before: ['coverage.edit'],
  },
  'capture.matchTones': offline('Supply one complete reference and 1–6 candidate observation reports. Match region, dimensions and HDR settings; set tolerances first.',
    'Require compared and pick !== null. Review worst drift across frames. Supplied encoded luma does not establish colour, identity or a fresh take.'),
  'journey.plan': offline('Use explicit XYZ stops offline.', 'Check zones, ordering and warnings. Not a road or arrival test.'),
  'journey.watch': { ...trip, effect: 'read' },
  'journey.drive': { ...trip, effect: 'driver task', loss: 'NPC only. Replaces its task; cannot restore route, position or previous task.' },
  'Entity.materials': read('Identify the exact instance.', 'Read shader roles and bindings. Inspect pixels separately for visible colour.'),
  'spatial.inShot': read('Identify subject and active view.', 'Check on-screen, bounds, occlusion and actual image separately.', [], ['shot']),
  'capture.observe': read('Stable pose and region; visible game window.', 'Require fresh non-repeated frames. Deltas alone cannot identify cause.', ['capture.status']),
  'intent.expect': read('Only audited read callbacks. Define tolerances before acting.', 'Check each result and missing readings; never infer unmeasured outcomes.'),
  'intent.journals': read('Identify this take’s own tokens.', 'Inventory only. No global revert; check each owned restoration separately.'),
  'capture.start': {
    effect: 'recording', before: ['capture.status'],
    need: 'One free helper; bound duration and size, check audio and overlay choices. Keep returned clip ID.',
    proof: 'Review saved file and decoded sheet after stopping, not just start acknowledgement.',
    undo: 'capture.stop', restore: 'Stop only this clip by ID. Inspect file.ok, frames, drops and repeats.',
    loss: 'Stopping leaves a file; it is not undo.',
  },
  'place.fit': placement, 'place.align': placement,
  'place.around': {
    ...placement, need: 'One existing detached part per face, known pose and scale. Keep same-script undo even for partial fits.',
    proof: 'Inspect all final face measurements, moved failures and attachments; compare fresh pictures.',
  },
  'place.snap': {
    ...placement, before: ['spatial.points'], need: 'Resolve named bone or world point and child baseline. Keep same-script undo.',
    proof: 'Compare attachment and posErrorM to requested point. Inspect the visible contact.',
  },
  'spawn.model': {
    effect: 'entity', need: 'Choose a known model, safe clear spawn point and a unique owned handle.',
    verify: ['Entity.exists', 'Entity.pos', 'shot'], proof: 'Recheck model, position and appearance; a handle alone is not visibility.',
    undo: 'Entity.delete', restore: 'After dependent cleanup, remove only the owned instance without force. Verify absence.',
  },
  'materials.palette': {
    effect: 'instance colour', before: ['Entity.materials', 'capture.observe'],
    need: 'Preview with apply:false; use clean distinct controls. Lock view, capture baseline and keep result token.',
    verify: ['Entity.materials', 'capture.observe', 'capture.colourChange'],
    proof: 'For apply:true check every edit, isolationConfirmed and untouched copy. Compare disjoint image regions at the same pose.',
    undo: 'materials.undoPalette', restore: 'Use result token. Check pending and original bindings, then compare fresh restored pixels in the baseline view.',
  },
  'Vehicle.windowTint': {
    effect: 'vehicle appearance', before: ['Vehicle.snapshot'], verify: ['Vehicle.customs', 'shot'],
    need: 'Preserve value.snapshot on the same vehicle. Choose a catalog tint.',
    proof: 'Compare landed slots and the visible colour; the closest tint may differ.',
    undo: 'Vehicle.restore', restore: 'Use the saved snapshot and compare all restored slots and parts.',
  },
  'me.enter': {
    effect: 'player seat', before: ['Entity.pos', 'Entity.heading'], verify: ['Vehicle.driver', 'Entity.pos', 'Entity.heading'],
    need: 'Start on foot; identify vehicle and free driver seat. Arrange actual motion independently.',
    proof: 'Confirm driver identity, compare positions and headings over the turn. Entry alone is not travel.',
    undo: 'me.leave', restore: 'If still in the same car, verify exit on foot.', loss: 'Leaving does not restore position or vehicle movement.',
  },
  'game.weather': {
    effect: 'weather', before: ['game.snapshot'], verify: ['game.weather'],
    need: 'Read stable weather and save snapshot before setting a named variant.',
    proof: 'Read back shown variant after transition.',
    undo: 'game.restore', restore: 'Restore only weather, compare the shown hash.',
    loss: 'Setting weather can clear overrides that cannot be reconstructed.',
  },
  'game.lightStudy': {
    effect: 'lighting', before: ['game.lightPlan', 'capture.status'], verify: ['game.clock', 'game.weather'],
    need: 'Fixed view, no custom callback. Omit weather throughout to preserve overrides.',
    proof: 'Review each bracketed take, freshness and actual pictures. Median brightness is not an aesthetic verdict.',
    close: 'Check the internal restore.state and independent clock/weather reads before continuing.',
    loss: 'Weather overrides may be lost; clock readings have finite precision.',
  },
  'cam.inspect': {
    effect: 'camera', before: ['cam.status', 'capture.status'],
    need: 'Stationary subjects, free camera. Check planOnly first, then request pictures:true.',
    proof: 'Inspect omitted subjects, clearance, framing and every picture. Projections are estimates.',
    close: 'Check released and camera status before proceeding.',
  },
  'cam.orbit': moving, 'cam.push': moving, 'cam.flyover': moving, 'cam.establish': moving,
  'timeline.probe': read('Supply an authored camera-only timeline and resolve its current follow/aim anchors; ask for the sampled path if needed.',
    'Inspect separate path and view hits with fromS and toS. Samples are not a swept volume; anchors can move after the probe. No playback.'),
  'timeline.start': { ...moving, before: ['cam.status', 'timeline.probe'], need: 'Only a bounded camera-only track, no cues or other effects. Probe first. Keep the handle.' },
  'anim.sequence': {
    effect: 'cast tasks', before: ['anim.resolve', 'anim.rehearse'],
    need: 'Idle cast. No custom callbacks. Set checkAt and plan timed pictures during cues.',
    proof: 'Check skipped, lateness and playback at each cue. Scenario activity does not prove identity.',
    close: 'Check cleanup for tasks and any timeline.', loss: 'Stopping may clear prior tasks.',
  },
  'anim.scene.play': {
    effect: 'cast tasks', before: ['anim.scene.recipe', 'anim.scene.planCast'],
    need: 'Resolve roles and origin. Require checkCast:true, wait:end and release:true.',
    proof: 'Inspect cast state, warnings, playback and pictures during beats. Bound roles alone do not prove interaction.',
    close: 'Confirm release and inspect moved actors.', loss: 'Release is not pose or task rollback.',
  },
  'anim.layer': {
    effect: 'cast tasks', before: ['anim.clips'], verify: ['anim.layers', 'capture.sheet'],
    need: 'Choose a known dict, clip and layer on an idle actor.',
    proof: 'Check exact pair, phase and pictures during playback; not just dispatch.',
    undo: 'anim.stopLayer', restore: 'Stop only this pair and read back playback.', loss: 'Prior tasks may not resume.',
  },
  'intent.correct': {
    effect: 'custom correction', before: ['intent.journal', 'intent.expect'], verify: ['intent.expect', 'shot'],
    need: 'Review every callback. Journal current values before each edit, bound attempts and use keepBest:true.',
    proof: 'Inspect every metric, rejected rounds and rollback failures. Stop on missing baseline.',
    undo: 'intent.undo', restore: 'Wait for pending writes. Undo only this journal and recheck original values.',
    loss: 'Callbacks can change unjournalled state.',
  },
}));

const limit = 8;
// Suggest candidate inputs, never bindings. A caller can also supply existing data.
const observations = new Map([
  ['world.select', ['world.survey', 1]], ['world.changes', ['world.survey', 2]],
  ['continuity.analyse', ['continuity.watch', 1]], ['continuity.frames', ['continuity.watch', 1]],
  ['continuity.at', ['continuity.watch', 1]],
  ['scout.plan', ['scout.scan', 1]],
  ['coverage.edit', ['anim.rehearse', 1]],
  ['practical.plan', ['practicalLayout.plan', 1]],
  ['setLayout.auditTake', ['setLayout.rehearse', 1]],
  ['composition.audit', ['composition.plan', 1]],
  ['blocking.walkCheck', ['blocking.walkPlan', 1]],
]);
const reports = new Set([
  'scout.scan', 'scout.plan', 'world.survey', 'world.select', 'world.changes',
  'continuity.frames', 'continuity.analyse', 'blocking.plan', 'blocking.fit', 'blocking.copy', 'blocking.check',
  'coverage.edit', 'coverage.audit', 'capture.matchTones',
]);
function inputs(use, steps) {
  if (use === 'workbench.read' || use === 'workbench.repair')
    return steps.filter(s => s.use === 'workbench.rehearse' || s.use === 'workbench.repair').slice(-1);
  if (use === 'observations.open') {
    // Suggest projecting the immediately preceding report, never a live wrapper or handle.
    const last = steps.at(-1);
    return reports.has(last?.use) ? [last] : [];
  }
  if (use === 'observations.page' || use === 'observations.read')
    return steps.filter(s => s.use === 'observations.open' || s.use === 'observations.page').slice(-1);
  if (use === 'coverage.audit') {
    const edit = steps.findLast(s => s.use === 'coverage.edit');
    // A prior take's observations must not silently follow a changed shot list.
    return edit ? [edit, ...steps.slice(edit.id).filter(s => s.use === 'capture.observe')] : [];
  }
  if (use === 'capture.matchTones') {
    // A lightStudy's compact frames lack full observation metadata.
    const shots = steps.filter(s => s.use === 'capture.observe');
    return shots.length >= 2 ? shots : [];
  }
  if (['setLayout.rebase','setLayout.export','setLayout.check','setLayout.rehearse'].includes(use)) {
    // An export is a prefab input, not a set-layout spec. A plain plan
    // produces marks, not a spec, and may refer to a different arrangement.
    const latest = steps.findLast(s => s.use === 'setLayout.rebase' || s.use === 'setLayout.plan');
    return latest?.use === 'setLayout.rebase' ? [latest] : [];
  }
  if (['blocking.plan', 'blocking.fit', 'blocking.check', 'blocking.take'].includes(use)) {
    // Only copy and successful fit expose a spec. A new plan supersedes older
    // layouts and a temporary cast cannot escape its callback.
    const last = steps.findLast(s => s.use.startsWith('blocking.') && s.use !== 'blocking.check');
    return last?.use === 'blocking.fit' || (last?.use === 'blocking.copy' && use !== 'blocking.take') ? [last] : [];
  }
  const [producer, count] = observations.get(use) ?? [];
  if (!producer) return [];
  const matches = steps.filter(s => s.use === producer).slice(-count);
  return matches.length === count ? matches : [];
}
// A floor patch or a survey row is context, not an input of the right type.
function handoff(use, steps) {
  if (['blocking.plan', 'blocking.fit', 'blocking.take'].includes(use)) {
    const site = steps.findLast(s => s.use === 'scout.scan' || s.use === 'scout.plan');
    if (site) return ' If using step ' + site.id + ', convert floor Z to actor origins. Recheck every destination live before staging; a patch does not guarantee clearance.';
  }
  if (use === 'blocking.copy' || use === 'blocking.check') {
    const source = steps.findLast(s => s.use === 'world.survey' || s.use === 'world.select');
    if (source) return ' For candidates from step ' + source.id + ', resolve and inspect current entities by handle, not survey rows.';
  }
  if (['setLayout.rebase','setLayout.export','setLayout.check','setLayout.rehearse'].includes(use)) {
    const source = inputs(use, steps)[0];
    if (source) return ' If step ' + source.id + ' is the intended destination, require its plan.ok and use its .spec, not its marks or a prefab export.';
  }
  if (use === 'practical.plan') {
    const source = inputs(use, steps)[0];
    if (source) return ' If the same view and patches are intended and step ' + source.id +
      ' is planned, use only its recommendation.takeArguments and supply the camera ID separately. There is no live binding or Story Mode confirmation in that result.';
  }
  if (use === 'stage.motionPlan') {
    const layout = steps.findLast(s => s.use === 'setLayout.rebase' || s.use === 'setLayout.plan');
    if (layout) return ' If the same stage is intended, step ' + layout.id +
      (layout.use === 'setLayout.rebase' ? '’s plan.anchors' : '’s anchors') +
      ' can give origin and heading only. Author an independent score and world keep-out circles; layout boxes, prefab props and readbacks are not the motion input.';
  }
  if (use === 'coverage.edit') {
    const layout = steps.findLast(s => s.use === 'setLayout.rebase' || s.use === 'setLayout.plan');
    if (layout) return ' For the same intended set, use step ' + layout.id +
      (layout.use === 'setLayout.rebase' ? '’s plan.marks[role].box' : '’s marks[role].box') +
      ' as supplied geometry only. Do not scale it twice; author views and beats separately.';
  }
  return '';
}
const singleCall = /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/;
const negative = /\b(?:without|never|avoid|do not|don['’]t|not|no|read[- ]only)\b/i;

// Keep the exact source available to the caller without echoing arbitrary text.
// Each range indexes the original JS string, not a normalized router query.
function clauseSpans(brief) {
  const spans = [];
  let at = 0;
  // Plain sentence and newline boundaries, not an English parser. Leave
  // punctuation in its span, and don't split decimals or common titles.
  const breaks = /(;|\b(?:and then|then)\b|(?<=[.!?])(?<!\b(?:mr|mrs|ms|dr|prof|st|vs|e\.g|i\.e)\.)\s+|\r?\n+|(?<=,)\s+(?=(?:but |and )?(?:before|after|only if|unless|provided that)\b))/i;
  for (const [i, part] of brief.split(breaks).entries()) {
    if (i % 2 === 0 && part.trim())
      spans.push([at + part.length - part.trimStart().length, at + part.trimEnd().length]);
    at += part.length;
  }
  return spans;
}

// A geometry/brightness lead cannot discharge a visual requirement. These
// narrow refusals never add actions, guess colours or extract tolerances.
function visualLimits(s) {
  const gaps = [];
  if (/\b(?:readable|legible|readability|legibility)\b/i.test(s))
    gaps.push('Framing cannot establish text legibility. Read the actual lettering in fresh pictures.');
  if (/\b(?:same|exact|matching|identical|unchanged) (?:exact )?(?:colou?r|hue|shade|tint)\b/i.test(s))
    gaps.push('Matching brightness does not establish colour. Check the original region and colour independently.');
  if (/\b(?:reference|saved|existing|supplied|recorded|stored) (?:takes?|stills?|shots?|images?|pictures?|frames?|captures?)\b/i.test(s) &&
      /\b(?:compare|match|rank|review|analyse|analyze|pick|choose)\b/i.test(s))
    gaps.push('Review supplied evidence separately. A comparison does not request new capture or lighting changes.');
  if (/\bluma\b/i.test(s) && /\d/.test(s))
    gaps.push('No luma tolerance was bound. For complete observation reports, review capture.matchTones with explicit metrics.');
  return gaps;
}

// Disallow unreviewed and dynamic commands even if their names resolve in help.
export function planScene(input, options, registry, ErrorType = Error) {
  const fail = why => { throw new ErrorType('game.plan: ' + why); };
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k => !['readOnly', 'requireUndo'].includes(k) || typeof options[k] !== 'boolean'))
    fail('options are readOnly and requireUndo (booleans)');
  const { readOnly = false, requireUndo = false } = { ...options };
  const blockers = [], steps = [], recheck = [], cleanup = [], review = [];
  const explicit = Array.isArray(input) || typeof input === 'string' && singleCall.test(input.trim());
  let names;
  if (explicit) {
    names = Array.isArray(input) ? input : [input.trim()];
    if (!names.length || names.length > limit || Array.from(names).some(n => typeof n !== 'string' || n.length > 64 || !singleCall.test(n)))
      fail('use 1–8 exact dotted call names without arguments');
  } else {
    if (typeof input !== 'string' || !input.trim() || input.length > 600) fail('use a brief of 1–600 characters or a call list');
    names = [];
    // Resolve each beat independently: "orbit, then push in" otherwise picks just the first camera.
    const clauses = clauseSpans(input);
    const routable = [];
    if (clauses.length > limit) blockers.push('Split this brief into fewer clauses.');
    else clauses.forEach((span, i) => {
      const s = input.slice(...span);
      const unmet = compoundObligations(s, review.at(-1));
      review.push({ clause: i+1, span, ...(unmet.length && { unmet }) });
      for (const code of unmet) blockers.push(obligationBlocker(code, i+1));
      for (const gap of visualLimits(s)) blockers.push('Clause ' + (i+1) + ': ' + gap);
      // Do not recover actions from an evidence requirement. "Before filming"
      // is a gate, not a second instruction to open the recorder.
      if (unmet.length) return;
      routable.push(s);
      const { paths, gaps } = sceneRoutes(s, planFor(s), registry);
      for (const gap of gaps) if (!gap.includes('excluded by the request')) blockers.push(gap);
      if (!paths.length && !gaps.some(g => g.includes('excluded by the request'))) blockers.push('Clause ' + (i + 1) + ' has no independent route. Check help and provide an explicit call list.');
      // Film this beat and what follows; don't record earlier setup by mistake.
      if (paths.some(p => p.use === 'capture.start')) names.push('capture.start');
      for (const { use } of paths) if (use !== 'capture.start') names.push(use);
    });
    if (!names.length && !review.some(r => r.unmet)) blockers.push('No reviewed scene route. Try game.routes or supply exact call names.');
    if (names.length > limit) blockers.push('Split this brief into at most eight calls per take.');
    // The discovery router cannot establish the scope of exclusions or simultaneous actions.
    if (routable.some(s => negative.test(s)) && names.some(n => !['offline', 'read'].includes(profiles.get(n)?.effect)))
      blockers.push('Ambiguous exclusion: pass only the intended actions as an explicit list.');
    if (routable.some(s => /\b(?:while|simultaneous\w*|at the same time|during)\b/i.test(s)) &&
        names.filter(n => n !== 'capture.start').length > 1)
      blockers.push('Serial steps cannot promise synchronization. Resolve overlapping actions in a separate timed design.');
    if (/\b(?:restore|undo|reset) (?:everything|all)\b/i.test(input) && names.some(n => profiles.get(n)?.loss))
      blockers.push('Cannot promise full restoration for this request. Replan with requireUndo:true and explicit calls.');
  }

  const has = n => !!commandEntry(registry, n);
  const survey = has('world.survey') ? 'world.survey' : 'world.scan';
  const preflight = new Set();
  for (const [i, use] of names.slice(0, limit).entries()) {
    const p = profiles.get(use);
    const id = i + 1;
    if (!p) { blockers.push('Action ' + id + ': no reviewed contract. Check game.routes and help separately.'); continue; }
    if (use === 'capture.start' && names.indexOf(use) !== i) blockers.push('One recording per plan. Split multiple takes.');
    const mutates = !['offline', 'read'].includes(p.effect);
    if (readOnly && mutates) blockers.push(use + ': not read-only (' + p.effect + ').');
    if (requireUndo && mutates && (p.loss || !(p.undo || p.close))) blockers.push(use + ': ' + (p.loss || 'no scoped recovery.'));
    if (p.effect !== 'offline') {
      preflight.add('game.status');
      if (p.effect !== 'recording') preflight.add(survey);
    }
    const { before = [], verify = [], undo, restore, ...spec } = p;
    const required = new Set([use, ...before, ...verify, ...(undo ? [undo] : [])]);
    if (p.effect !== 'offline' && [...required].some(n => n.startsWith('capture.'))) preflight.add('capture.status');
    if (p.effect === 'placement' && use !== 'place.snap' &&
        names.slice(id).some(n => ['journey.drive', 'journey.watch', 'continuity.watch', 'me.enter', 'intent.correct'].includes(n))) {
      required.add('place.recheck');
      recheck.push({ for: id, use: 'place.recheck', proof: 'After motion, before undo: check each final pose and attachment; inspect fresh pictures separately.' });
    }
    const missing = [...required].filter(n => !has(n));
    if (missing.length) blockers.push('Action ' + id + ': missing ' + missing.join(', ') + '.');
    if (undo) {
      const row = { for: id, use: undo, restore };
      cleanup.push(row);
    }
    // Frames and timestamps must refer to the same take, not a fresh watch for each query.
    const candidates = inputs(use, steps);
    spec.need += handoff(use, steps);
    steps.push({ id, use, help: commandEntry(registry, use)?.name, ...spec,
      ...(candidates.length > 0 && { inputSteps: candidates.map(s => s.id) }),
      before: before.filter(n => !candidates.some(s => s.use === n)), verify: [...verify] });
  }
  for (const n of preflight) if (!has(n)) blockers.push('Missing preflight: ' + n + '.');
  // Stop recording before deferred recovery. Step-local cleanup already ran.
  cleanup.reverse();
  const clip = cleanup.findIndex(row => row.use === 'capture.stop');
  if (clip > 0) cleanup.unshift(...cleanup.splice(clip, 1));
  // Never return an actionable-looking prefix when dependencies are incomplete.
  const blocked = !!blockers.length;
  const result = {
    state: blocked ? 'blocked' : 'draft', executed: false, source: explicit ? 'explicit' : 'heuristic', blockers,
    ...(!explicit && { review }),
    preflight: blocked ? [] : [...preflight], steps: blocked ? [] : steps,
    recheck: blocked ? [] : recheck, finally: blocked ? [] : cleanup,
    limits: [
      'Advisory only. Check full intent, subjects, permissions and help for each call. No live support or outcome inferred.',
      ...(explicit ? [] : ['Recognized leads only. Compare brief.slice(...span) for every review entry with the steps. Constraints may be omitted. Resolve them before using an explicit list.']),
      ...(preflight.size ? ['Offline Story Mode only. One controller; verify build and subject identity. A survey is neither exhaustive nor visibility proof.'] : []),
      ...(steps.some(s => s.use.startsWith('observations.')) ? ['Freeze data before returning. Finish same-script checks and cleanup before paging across runs. Only the last four snapshots survive, for ten minutes on one worker.'] : []),
      'Serial steps. Stop on missing evidence. Close local handles before advancing. In finally unwind only acquired resources by step ID, even on failure. Report every partial restoration.',
    ],
  };
  if (!review.length) return result;
  const listed = n => commandEntry(registry, n)?.name === n;
  const reviewedLead = name => {
    const p = profiles.get(name);
    return p && ['offline', 'read'].includes(p.effect) && listed(name) &&
      (p.before ?? []).every(listed);
  };
  return withConstraintLeads(result, input, reviewedLead, listed('game.contracts'));
}

export function install({ GtaError }) {
  async function plan(input, options = {}) {
    // Import lazily because this module contributes to the same API.
    const { API } = await import('../api.mjs');
    return planScene(input, options, API, GtaError);
  }
  return { into: { game: { plan } } };
}
