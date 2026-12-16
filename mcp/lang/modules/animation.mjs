// Clip requests use the game's own task and read back the exact dictionary/clip pair.
import { callbackProblem } from '../callback-report.mjs';

export const api = [{
  name: 'anim.perform',
  sig: 'await anim.perform(ped, words, { attempts = 3, durationMs = 5500, checkMs = 350 } = {})',
  returns: '{ state, attempts, selected?, reason? }',
  tags: ['animate', 'animation', 'dance', 'gesture', 'emote', 'play', 'clip'],
  summary: 'Search for clips by words, try the best named matches and check again after checkMs. Stops on the first observed success. Reports every attempt. This checks playback, not how it looks. Use anim.play for an exact pair.',
  example: 'return await anim.perform(me, "hiphop headbobbing")',
}, {
  name: 'anim.play',
  sig: 'await anim.play(ped, dict, clip, { durationMs = 5500, blendIn = 0.125, blendOut = 0.125, rate = 1, phase = -1, flags = [1, 1, 32768] } = {}) | anim.playing(ped, dict, clip) | anim.stop(ped, dict, clip)',
  returns: 'envelope with value.playing, dict, clip and method evidence',
  tags: ['actor', 'animation', 'clip', 'scripted', 'dance', 'emote', 'playback'],
  summary: 'Stream a dictionary, play a named clip and check that exact pair on the actor. Names and 32-bit hashes work. Blends in seconds. A verified start does not prove a clip ran to completion. Use anim.sequence for several actors. If a clip cannot play, anim.resolve searches scenarios and scripts.callers("PLAY_ENTITY_SCRIPTED_ANIM") shows game examples.',
  example: 'return await anim.play(me, "gameplay@sports@pool@proto@outro", "outro_fwd_0")',
}, {
  name: 'anim.rehearse',
  sig: 'anim.rehearse({ actors, cues, duration, timeline? })',
  returns: '{ state: "planned", duration, dictionaries, batches: [{ at, cues }] }',
  required: ['state', 'duration', 'dictionaries', 'batches'],
  tags: ['actors', 'rehearsal', 'choreography', 'schedule', 'preflight', 'dry run', 'offline'],
  summary: 'Preview an anim.sequence cue sheet in seconds without running callbacks, loading assets, starting the timeline or touching the game. Use real actors or an array of unique role names before casting. Batches include checks and original zero-based cue indices. Rejects conflicting tasks and checks after a replacement on the same actor. This checks scheduling only, not timeline validity, asset availability or performance.',
  example: 'return anim.rehearse({ actors: ["host", "guest"], duration: 3, cues: ["host", "guest"].map(actor => ({ at: 0, actor, dict: "welcome", clip: "wave", checkAt: [0.5, 1] })) })',
}, {
  name: 'anim.sequence',
  sig: 'await anim.sequence({ actors, cues: [{ at, actor, dict, clip, checkAt? } | { at, actor, scenario, checkAt? } | { at, checkCamera: true } | { at, run }], duration, timeline? })',
  returns: '{ state, reason?, cues, skipped, cleanup }',
  tags: ['scene', 'animscene', 'direct', 'sequence', 'choreography', 'animation', 'actors', 'cutscene'],
  summary: 'Direct a cast by role. Preview with anim.rehearse. Preload clips, start an optional timeline (no sheet), then run simultaneous cues together. checkAt: one absolute second or an array of seconds checks the exact clip or scenario activity (not scenario identity). checkCamera reads timeline playback and rendering, not framing. JS timing is approximate; inspect kind, index, lateMs and result. A failed check or run(actors) returning false, {ok:false} or a direct negative or inconclusive verdict skips later batches. Report combined checks with a top-level ok. Finally stop the timeline and tasks. Use idle NPCs because stopping scenarios clears ped tasks. Callbacks own their side effects.',
  example: 'return await anim.sequence({ actors: { lead: me }, duration: 3, cues: [{ at: 0, actor: "lead", dict: "gameplay@sports@pool@proto@outro", clip: "outro_fwd_0" }, { at: 1, run: ({lead}) => lead.pos() }] })',
}];

export function install({ globals, req, handleOf, sleep, Ped, GtaError }) {
  const valid = x => typeof x === 'string' ? !!x.trim() && (!/^0x/i.test(x) || /^0x[\da-f]{1,8}$/i.test(x) && Number(x) > 0) :
    Number.isInteger(x) && x > 0 && x <= 0xffffffff;
  function validate(ped, dict, clip, opts) {
    if (!(ped instanceof Ped)) throw new GtaError('Expected a ped');
    validateClip(dict, clip, opts);
  }
  function validateClip(dict, clip, { durationMs = 5500, blendIn = .125, blendOut = .125, rate, phase, flags }) {
    if (!valid(dict) || !valid(clip)) throw new GtaError('Expected dictionary and clip names or nonzero hashes');
    if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 600000 ||
        ![blendIn, blendOut].every(x => Number.isFinite(x) && x >= 0 && x <= 10))
      throw new GtaError('Use durationMs 1..600000 and blends 0..10 seconds');
    if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0 && rate <= 10)) throw new GtaError('rate must be 0..10');
    if (phase !== undefined && !(Number.isFinite(phase) && (phase === -1 || phase >= 0 && phase <= 1)))
      throw new GtaError('phase must be 0..1 (or -1 for the default)');
    if (flags !== undefined && !(Array.isArray(flags) && flags.length === 3 && [...flags].every(f => Number.isSafeInteger(f) && f >= 0)))
      throw new GtaError('flags must be three non-negative integers (default [1, 1, 32768])');
  }
  async function action(kind, ped, dict, clip, opts = {}) {
    validate(ped, dict, clip, opts);
    const { durationMs, blendIn, blendOut, rate, phase, flags } = opts;
    const pair = { ped: await handleOf(ped), dict, clip };
    return req('anim.play', { ...pair, action: kind, durationMs, blendIn, blendOut,
      ...(rate !== undefined && { rate }), ...(phase !== undefined && { phase }), ...(flags !== undefined && { flags }) });
  }
  const playing = (...args) => action('status', ...args);
  const stop = (...args) => action('stop', ...args);
  async function play(ped, dict, clip, opts = {}) {
    validate(ped, dict, clip, opts);
    const load = await globals.anim.dictionary(dict, 'load');
    try { return load.value?.loaded ? await action('play', ped, dict, clip, opts) : load; }
    finally { if (load.value?.waitedMs != null) await globals.anim.dictionary(dict, 'remove'); }
  }
  async function perform(ped, words, { attempts = 3, durationMs = 5500, checkMs = 350 } = {}) {
    if (typeof words !== 'string' || !words.trim() || !Number.isInteger(attempts) || attempts < 1 || attempts > 8 ||
        !Number.isInteger(checkMs) || checkMs < 0 || checkMs >= durationMs)
      throw new GtaError('Provide search words, 1..8 attempts and checkMs from 0 to less than durationMs');
    const matches = await globals.anim.clips(words, { limit: 20, clipsPerDict: attempts });
    const tried = [];
    const candidates = matches.dicts.filter(d => !/^hash_/i.test(d.dict))
      .flatMap(d => d.clips.map(({ clip, duration }, rank) => ({ dict: d.dict, clip, duration, rank })))
      .filter(c => valid(c.clip) && (!c.duration || c.duration * 1000 > checkMs))
      .sort((a, b) => a.rank - b.rank);
    for (const { dict, clip } of candidates.slice(0, attempts)) {
      const start = await play(ped, dict, clip, { durationMs });
      const row = { dict, clip, state: start.state, reason: start.reason };
      tried.push(row);
      if (['refused', 'unsupported'].includes(start.state)) break;
      if (!start.value?.playing) continue;
      if (checkMs) await sleep(checkMs);
      const read = await playing(ped, dict, clip);
      if (read.value?.playing) return { state: start.state, attempts: tried, selected: { dict, clip }, checkMs };
      row.state = 'failed';
      row.reason = read.reason || 'Playback ended before the checkpoint';
      if (!read.ok) break;
    }
    return { state: 'failed', attempts: tried, reason: matches.reason ||
      'No confirmed playback. Try fewer words, anim.resolve for scenarios or game.routes for script examples.' };
  }
  // One schedule for rehearsal and playback. Only the public event goes into a report;
  // never serialise actors, callback functions or their options.
  function schedule({ actors = {}, duration, cues, timeline } = {}, preview = false) {
    if (!Array.isArray(cues) || !cues.length || !Number.isFinite(duration) || duration <= 0 || duration > 600)
      throw new GtaError('Provide cues and a duration in seconds (0 < duration <= 600)');
    // Keep numeric cues over an array of peds working. A list of names is rehearsal-only.
    const uncast = Array.isArray(actors) && !actors.every(actor => actor instanceof Ped);
    const roles = preview && uncast ? new Set(actors) : null;
    if (roles && (roles.size !== actors.length || [...roles].some(r => typeof r !== 'string' || !r.trim())))
      throw new GtaError('Rehearsal needs distinct, nonempty role names');
    if (!actors || typeof actors !== 'object' || (uncast && !roles))
      throw new GtaError('Provide actors as a map of roles to peds');
    // timeline.start({ sheet }) waits for the shot to end and stops it before returning.
    if (timeline?.sheet) throw new GtaError('timeline.sheet finishes before actors can start. Omit sheet from anim.sequence');
    const events = [], dictionaries = new Set();
    for (const [index, cue] of cues.entries()) {
      if (!cue || typeof cue !== 'object') throw new GtaError('Invalid cue ' + index);
      const { at, actor, dict, clip, scenario, run, checkAt, checkCamera } = cue;
      if (!Number.isFinite(at) || at < 0 || at >= duration ||
          [run !== undefined, checkCamera !== undefined, scenario !== undefined, dict !== undefined || clip !== undefined].filter(Boolean).length !== 1)
        throw new GtaError('Cue ' + index + ' needs at in [0, duration) and one of run, checkCamera, scenario or dict + clip');
      if (run !== undefined || checkCamera !== undefined) {
        if (checkAt !== undefined) throw new GtaError('checkAt needs a clip or scenario');
        if (run !== undefined) {
          if (typeof run !== 'function') throw new GtaError('Cue ' + index + ' needs a run function');
          const event = { index, at, kind: 'run' };
          if (typeof actor === 'string' || Number.isInteger(actor)) event.actor = actor;
          events.push({ event, run });
        } else {
          if (checkCamera !== true || !Array.isArray(timeline?.tracks) || !timeline.tracks.some(t => t?.kind === 'camera'))
            throw new GtaError('Cue ' + index + ' needs checkCamera: true and a camera timeline track');
          events.push({ event: { index, at, kind: 'checkCamera' } });
        }
        continue;
      }

      const named = typeof actor === 'string' ? actor.trim() : Number.isInteger(actor);
      const ped = named && !roles && Object.hasOwn(actors, actor) ? actors[actor] : null;
      if (!(roles ? roles.has(actor) : ped instanceof Ped))
        throw new GtaError('Unknown ped role ' + actor);
      const isClip = scenario === undefined;
      if (isClip) {
        validateClip(dict, clip, cue);
        dictionaries.add(dict);
      } else {
        if (!valid(scenario)) throw new GtaError('Invalid scenario for ' + actor);
        if (cue.options && (Object.hasOwn(cue.options, 'ped') || Object.hasOwn(cue.options, 'scenario')))
          throw new GtaError('Scenario options cannot override the actor or scenario');
      }
      const event = { index, actor, at, ...(isClip ? { kind: 'clip', dict, clip } : { kind: 'scenario', scenario }) };
      const target = roles ? actor : ped.handle;
      const options = isClip ? { ...cue, flags: cue.flags?.slice() } : { ...cue.options };
      events.push({ event, target, ped, options });
      if (checkAt === undefined) continue;
      const checks = Array.isArray(checkAt) ? checkAt : [checkAt];
      if (!checks.length) throw new GtaError('checkAt needs at least one time');
      for (const time of checks) {
        if (!Number.isFinite(time) || time <= at || time >= duration)
          throw new GtaError('checkAt must be after the task starts and before the scene ends');
        events.push({ event: { ...event, at: time, kind: isClip ? 'checkClip' : 'checkScenario' }, target, ped });
      }
    }

    // Sort before checking: input can be out of order and two roles can alias one ped.
    const batches = [], current = new Map(), busy = new Set();
    for (const job of events.sort((a, b) => a.event.at - b.event.at)) {
      const { event: { index, actor, at, kind }, target } = job;
      if (batches.at(-1)?.at !== at) {
        batches.push({ at, jobs: [] });
        busy.clear();
      }
      if (kind !== 'run' && kind !== 'checkCamera') {
        if (busy.has(target)) throw new GtaError('Conflicting tasks or checks for ' + actor + ' at ' + at + 's');
        busy.add(target);
        if (kind === 'clip' || kind === 'scenario') current.set(target, index);
        else if (current.get(target) !== index)
          throw new GtaError('Cue ' + index + ' checks ' + actor + ' after replacement by cue ' + current.get(target));
      }
      batches.at(-1).jobs.push(job);
    }
    return { batches, dictionaries: [...dictionaries] };
  }
  function rehearse(scene) {
    const { batches, dictionaries } = schedule(scene, true);
    return { state: 'planned', duration: scene.duration, dictionaries,
      batches: batches.map(({ at, jobs }) => ({ at, cues: jobs.map(j => j.event) })) };
  }
  async function sequence({ actors = {}, duration, cues, timeline } = {}) {
    const { batches, dictionaries } = schedule({ actors, duration, cues, timeline });
    const results = [], cleanup = [], release = [], tasks = [];
    let track, failure;
    async function clean(info, fn, check) {
      const row = { ...info };
      try {
        row.result = await fn();
        const problem = check?.(row.result);
        if (problem) row.error = problem;
      } catch (e) { row.error = e?.message || String(e); }
      cleanup.push(row);
    }
    try {
      for (const dict of dictionaries) {
        const load = await globals.anim.dictionary(dict, 'load');
        if (load.value?.waitedMs != null) release.push(dict);
        if (load.ok === false || !load.value?.loaded) throw new GtaError(load.reason || 'Could not load ' + dict);
      }
      if (timeline) track = await globals.timeline.start({ ...timeline, duration });
      const start = performance.now();
      const wait = async at => {
        const left = start + at * 1000 - performance.now();
        if (left > 0) await sleep(Math.ceil(left));
      };
      for (const { at, jobs } of batches) {
        await wait(at);
        const batch = await Promise.all(jobs.map(async job => {
          const { event, ped, run, options } = job;
          const { actor, kind, scenario, dict, clip } = event;
          const row = { ...event, lateMs: Math.max(0, Math.round(performance.now() - start - at * 1000)) };
          try {
            if (performance.now() - start >= duration * 1000) throw new GtaError('Scene duration exceeded');
            if (kind === 'checkClip') {
              row.result = await playing(ped, dict, clip);
              if (row.result.value?.playing === false) row.error = actor + ' stopped playing ' + clip + ' before the check';
              else if (row.result.value?.playing !== true) row.error = 'No playback readback for ' + actor;
            } else if (kind === 'checkScenario') {
              row.result = await ped.scenarioState();
              if (row.result.value?.active !== true) row.error = actor + ' has no confirmed active scenario';
            } else if (kind === 'checkCamera') {
              row.result = await track.status();
              if (row.result.playback !== 'playing' || row.result.camera?.rendering !== true)
                row.error = 'Timeline camera is not confirmed rendering during playback';
            } else if (run) {
              row.result = await run(actors);
              const problem = callbackProblem(row.result);
              if (problem) row.error = row.result?.reason || row.result?.problems?.[0] ||
                (row.result === false ? 'Callback returned false' : 'Callback: ' + problem);
            } else {
              row.result = kind === 'scenario' ? await ped.scenario(scenario, options) :
                await action('play', ped, dict, clip, options);
              if (row.result.state === 'dispatched' || row.result.ok ||
                  (row.result.ok !== false && ['verified', 'partial'].includes(row.result.state))) tasks.push(job);
              if (kind === 'clip' && row.result.state === 'verified' && row.result.value?.playing !== true)
                row.error = actor + ' did not start playing ' + clip;
            }
            if (!run && (row.result?.ok === false || ['failed', 'unsupported', 'refused', 'timed_out'].includes(row.result?.state)))
              row.error = row.result.reason || row.result.problems?.[0] || row.error || row.result.state || 'Cue failed';
          } catch (e) { row.error = e?.message || String(e); }
          return row;
        }));
        results.push(...batch);
        const bad = batch.find(r => r.error);
        if (bad) throw new GtaError('Cue ' + bad.index + ' at ' + at + 's: ' + bad.error);
      }
      await wait(duration);
    } catch (e) { failure = e?.message || String(e); }
    finally {
      if (track) await clean({ label: 'timeline', kind: 'timeline' }, () => track.stop(),
        r => (r?.holding || !['completed', 'stopped'].includes(r?.playback)) && 'Timeline stop not confirmed');
      for (const { event, ped } of tasks.reverse()) {
        const { actor, scenario, dict, clip } = event;
        const info = { ...event, label: actor };
        if (scenario === undefined) {
          await clean(info, () => stop(ped, dict, clip),
            r => r?.value?.playing !== false && 'Clip stop not confirmed');
        } else {
          await clean(info, async () => {
            await ped.stop();
            await sleep(50);
            return ped.scenarioState();
          }, r => (r?.value?.active !== false || r.value.hasTask !== false) && 'Scenario stop not confirmed');
        }
      }
      for (const dict of release) await clean({ label: dict, kind: 'dictionary' }, () => globals.anim.dictionary(dict, 'remove'));
    }
    const partial = [...results, ...cleanup].some(({ kind, error, result }) => {
      if (error || result?.ok === false) return true;
      if (kind === 'run' && !result?.state) return false; // callbacks may return nothing
      return result?.state !== 'verified';
    });
    const skipped = failure ? batches.flatMap(b => b.jobs.map(j => j.event)).slice(results.length) : [];
    return { state: failure ? 'failed' : partial ? 'partial' : 'completed', reason: failure, cues: results, skipped, cleanup };
  }
  return { into: { anim: { play, playing, stop, perform, rehearse, sequence } } };
}

export const checks = [
  { name: 'rehearsal batches cast and camera checks without running callbacks', code: `
    let ran = false;
    const r = anim.rehearse({ duration: 2, actors: ["host", "guest"],
      timeline: { tracks: [{ name: "shot", kind: "camera", pos: [1,2,3] }] },
      cues: [{ at: 1, checkCamera: true }, { at: 0, run: () => ran = true },
        { at: 0, actor: "host", dict: "welcome", clip: "wave", checkAt: [1, .5] },
        { at: 0, actor: "guest", scenario: "wait", checkAt: 1 }] });
    return !ran && r.state === "planned" && r.batches.map(b => b.at).join() === "0,0.5,1" &&
      r.batches[2].cues.map(c => c.kind).join() === "checkCamera,checkClip,checkScenario";` },
  { name: 'a scene the simulator cannot play fails cleanly; an authored sequence cleans up its scenario', in: ['sim'], changes: true, code: `
    const managed = await anim.scene.play("auteur_test", { wait: "start" });
    const ped = await spawn.ped("cs_mandy");
    try {
      const r = await anim.sequence({ actors: { lead: ped }, duration: .4, cues: [
        { at: 0, actor: "lead", scenario: "0xDFDDCBB6", options: { atPosition: true } },
        { at: .2, run: async () => (await ped.scenarioState()).value.active }] });
      log(r.state, r.reason, r.cleanup);
      return managed.state === "failed" && typeof managed.reason === "string" &&
        r.cues[1]?.result === true && !(await ped.scenarioState()).value.active;
    } finally { await ped.delete(); }` },
  { name: 'word search selects a playing clip', in: ['game'], changes: true, code: `
    const r = await anim.perform(me, "hiphop headbobbing");
    if (!r.selected) return false;
    const stopped = await anim.stop(me, r.selected.dict, r.selected.clip);
    return r.state === "verified" && stopped.value.playing === false;` },
  { name: 'interruption fails the checkpoint and cleans up', in: ['game'], changes: true, code: `
    const dict = "gameplay@sports@pool@proto@outro", clip = "outro_fwd_0";
    const r = await anim.sequence({ actors: { lead: me }, duration: 2, cues: [
      { at: 0, actor: "lead", dict, clip, checkAt: 1 },
      { at: .25, run: () => anim.stop(me, dict, clip) }] });
    return r.state === "failed" && /stopped playing/.test(r.reason) &&
      r.cleanup.some(c => c.label === "lead" && c.result?.value?.playing === false);` },
  { name: 'preflight rejects bad roles before running cues', in: ['sim'], code: `
    let ran = false;
    try {
      await anim.sequence({ duration: 1, cues: [{ at: 0, run: () => ran = true },
        { at: .2, actor: "missing", dict: "test", clip: "idle" }] });
    } catch (e) { return !ran && /Unknown ped role/.test(e.message); }
    return false;` },
  { name: 'cue failure waits for peers and skips later cues', in: ['sim'], code: `
    const seen = [];
    const result = await anim.sequence({ duration: 1, cues: [
      { at: .3, run: () => seen.push("skipped") },
      { at: 0, run: async () => { await sleep(30); seen.push("done"); } },
      { at: 0, run: () => false }] });
    return result.state === "failed" && result.cues.length === 2 && seen.join() === "done";` },
  { name: 'named clip starts and stops and a missing dictionary fails', in: ['game'], changes: true, code: `
    const a = [me, "gameplay@sports@pool@proto@outro", "outro_fwd_0"];
    const missing = await anim.play(me, "auteur_nonexistent_dictionary", "idle");
    let started, active, stopped;
    try {
      started = await anim.play(...a);
      await sleep(350);
      active = await anim.playing(...a);
    } finally { stopped = await anim.stop(...a); }
    return missing.state === "failed" && started.state === "verified" && active.value.playing && stopped.value.playing === false;` },
  { name: 'two actors still playing at checkpoints then stopped with camera', in: ['game'], changes: true, code: `
    const partner = await spawn.ped("cs_mandy"), dict = "0xF72F8FF5", clip = "var04";
    try {
      await partner.hold();
      const result = await anim.sequence({ actors: { lead: me, partner }, duration: 1.55,
        timeline: { tracks: [{ name: "cam", kind: "camera", follow: me, aim: me,
          keys: [{ at: 0, pos: [0,-6,2] }, { at: 1.55, pos: [2,-6,2] }] }] },
        cues: ["lead","partner"].map(actor => ({ at: 0, actor, dict, clip, checkAt: .55 })) });
      log(result.state, result.reason, result.cues.map(c => [c.actor,c.at,c.lateMs,c.result?.value?.playing]));
      return result.cues.length === 4 && result.cues.every(c => c.result?.value?.playing && !c.error) &&
        result.cleanup.some(c => c.label === "timeline" && c.result?.state === "verified") &&
        !(await anim.playing(me,dict,clip)).value.playing && !(await anim.playing(partner,dict,clip)).value.playing;
    } finally { await partner.delete(); }` },
];
