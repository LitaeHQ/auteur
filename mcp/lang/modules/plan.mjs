// Static planning, not an executor. Never infer effects from an absent "changes" field:
// the reference has grouped entries, overloaded getters/setters and user callbacks.
import { planFor } from '../../knowledge/intents.mjs';
import { commandEntry, sceneRoutes } from '../scene-routes.mjs';

export const api = [{
  name: 'game.plan',
  sig: 'await game.plan(goalOrCalls, { readOnly = false, requireUndo = false } = {})',
  returns: '{ state: "draft" | "blocked", executed: false, source, blockers, preflight, steps, recheck, finally, limits }',
  tags: ['planner', 'ordered', 'workflow', 'dependencies', 'preconditions', 'explain', 'recovery', 'read only'],
  summary: 'Offline. Turn a short scene brief or 1–8 exact call names in order into a rehearsal plan. Maps preconditions, evidence, scoped cleanup and missing dependencies; brackets a take and rechecks placement after motion. Optional inputSteps suggest prior survey or watch results to reuse, not bindings. Position capture.start just before the action to film. readOnly rules out scene changes and recording; requireUndo rules out actions without scoped recovery. No code generated or executed, no sign of live support. A draft still needs argument, subject, timing and permission checks. See game.routes for wider discovery.',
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
  'continuity.watch': read('Recheck identities and bind distinct entities, not survey rows. Set bounded spacing. Keep the original result in this script.', 'Check source, sample count and gaps. Does not cause motion. Motion between samples is unknown.', [], ['continuity.analyse']),
  'continuity.analyse': offline('Use an original same-script watch result or supplied pose intervals. Define tolerances and require motion separately from formation.', 'Check source and each witness. Provided rows are replay only; neither pose nor timing proves visibility.'),
  'continuity.frames': read('Use the original same-script watch result, not a JSON copy. Select a bounded sample window.', 'Inspect interval bounds and missing samples. Copies replay as provided data.', ['continuity.watch']),
  'continuity.at': read('Use the original same-script watch result and a timestamp on the same host clock, not a survey receipt time.', 'Reject gap or outside. Even overlap does not establish a rendered pose.', ['continuity.watch']),
  'world.scan': read('Bound radius and counts.', 'Inspect coverage, warnings and truncation; missing is not absent.'),
  'world.survey': read('Bound radius and candidate count.', 'Inspect sources and relationships. Candidates do not establish visibility or absence.'),
  'world.select': offline('Use a full current or saved survey. Choose anchor handle and filters; side uses its heading, not the camera.', 'Sample only. Check coverage and recheck identity live before acting. A match is not permission.'),
  'world.changes': offline('Use two full surveys in receipt order from one known session and build.', 'Check ambiguous identities and sample turnover. Endpoint shifts do not prove a path, spawn or removal.'),
  'prefab.parts': offline('Choose dimensions and material.', 'Inspect errors and no-match. Catalog estimates are not streamed geometry.'),
  'game.lightPlan': offline('Pick named looks or times.', 'Validate each preset. A time is not a prediction of light.'),
  'anim.rehearse': offline('Name roles and time the cues.', 'Inspect timing conflicts and warnings. No playback evidence.'),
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
// Suggest candidate receipts, not bindings. Saved surveys/frames can come from outside this plan.
const observations = new Map([
  ['world.select', ['world.survey', 1]], ['world.changes', ['world.survey', 2]],
  ['continuity.analyse', ['continuity.watch', 1]], ['continuity.frames', ['continuity.watch', 1]],
  ['continuity.at', ['continuity.watch', 1]],
]);
const singleCall = /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/;
const negative = /\b(?:without|never|avoid|do not|don['’]t|not|no|read[- ]only)\b/i;

// Disallow unreviewed and dynamic commands even if their names resolve in help.
export function planScene(input, options, registry, ErrorType = Error) {
  const fail = why => { throw new ErrorType('game.plan: ' + why); };
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      Object.keys(options).some(k => !['readOnly', 'requireUndo'].includes(k) || typeof options[k] !== 'boolean'))
    fail('options are readOnly and requireUndo (booleans)');
  const { readOnly = false, requireUndo = false } = { ...options };
  const blockers = [], steps = [], recheck = [], cleanup = [];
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
    const clauses = input.split(/\s*(?:;|\b(?:and then|then)\b)\s*/i).filter(Boolean);
    if (clauses.length > limit) blockers.push('Split this brief into fewer clauses.');
    else clauses.forEach((s, i) => {
      const { paths, gaps } = sceneRoutes(s, planFor(s), registry);
      for (const gap of gaps) if (!gap.includes('excluded by the request')) blockers.push(gap);
      if (!paths.length && !gaps.some(g => g.includes('excluded by the request'))) blockers.push('Clause ' + (i + 1) + ' has no independent route. Check help and provide an explicit call list.');
      // Film this beat and what follows; don't record earlier setup by mistake.
      if (paths.some(p => p.use === 'capture.start')) names.push('capture.start');
      for (const { use } of paths) if (use !== 'capture.start') names.push(use);
    });
    if (!names.length) blockers.push('No reviewed scene route. Try game.routes or supply exact call names.');
    if (names.length > limit) blockers.push('Split this brief into at most eight calls per take.');
    // The discovery router cannot establish the scope of exclusions or simultaneous actions.
    if (negative.test(input) && names.some(n => !['offline', 'read'].includes(profiles.get(n)?.effect)))
      blockers.push('Ambiguous exclusion: pass only the intended actions as an explicit list.');
    if (/\b(?:while|simultaneous\w*|at the same time|during)\b/i.test(input) &&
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
    if ([...required].some(n => n.startsWith('capture.'))) preflight.add('capture.status');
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
    const [producer, count] = observations.get(use) ?? [];
    const candidates = producer && steps.filter(s => s.use === producer).slice(-count).map(s => s.id);
    const reuse = !!candidates && candidates.length === count;
    steps.push({ id, use, help: commandEntry(registry, use)?.name, ...spec,
      ...(reuse && { inputSteps: candidates }), before: before.filter(n => !reuse || n !== producer), verify: [...verify] });
  }
  for (const n of preflight) if (!has(n)) blockers.push('Missing preflight: ' + n + '.');
  // Close the take before changing the scene back. Remaining resource owners unwind LIFO.
  cleanup.reverse();
  const clip = cleanup.findIndex(row => row.use === 'capture.stop');
  if (clip > 0) cleanup.unshift(...cleanup.splice(clip, 1));
  // Never return an actionable-looking prefix when dependencies are incomplete.
  const blocked = !!blockers.length;
  return {
    state: blocked ? 'blocked' : 'draft', executed: false, source: explicit ? 'explicit' : 'heuristic', blockers,
    preflight: blocked ? [] : [...preflight], steps: blocked ? [] : steps,
    recheck: blocked ? [] : recheck, finally: blocked ? [] : cleanup,
    limits: [
      'Advisory only. Check full intent, subjects, permissions and help for each call. No live support or outcome inferred.',
      ...(explicit ? [] : ['Heuristic order and coverage only. Review omissions and reorder with an explicit list.']),
      ...(preflight.size ? ['Offline Story Mode only. One controller; verify build and subject identity. A survey is neither exhaustive nor visibility proof.'] : []),
      'Serial steps. Stop on missing evidence. Close local handles before advancing. In finally unwind only acquired resources by step ID, even on failure. Report every partial restoration.',
    ],
  };
}

export function install({ GtaError }) {
  async function plan(input, options = {}) {
    // Import lazily because this module contributes to the same API.
    const { API } = await import('../api.mjs');
    return planScene(input, options, API, GtaError);
  }
  return { into: { game: { plan } } };
}
