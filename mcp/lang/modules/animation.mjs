// Clip requests use the game's own task and read back the exact dictionary/clip pair.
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
  name: 'anim.sequence',
  sig: 'await anim.sequence({ actors, cues: [{ at, actor, dict, clip, checkAt? } | { at, actor, scenario } | { at, run }], duration, timeline? })',
  returns: '{ state, cues, cleanup }',
  tags: ['scene', 'animscene', 'direct', 'sequence', 'choreography', 'animation', 'actors', 'cutscene'],
  summary: 'Direct a cast by role. Times in seconds. Preload clips, start an optional timeline, then run simultaneous cues together. checkAt checks that clip again at an absolute scene time. run(actors) can call any language feature, return false to abort. Finally stop the timeline and the requested clips and scenarios. Use idle NPCs because stopping scenarios clears ped tasks. Callbacks own their side effects. JS scheduling is approximate and reports lateness.',
  example: 'return await anim.sequence({ actors: { lead: me }, duration: 3, cues: [{ at: 0, actor: "lead", dict: "gameplay@sports@pool@proto@outro", clip: "outro_fwd_0" }, { at: 1, run: ({lead}) => lead.pos() }] })',
}];

export function install({ globals, req, handleOf, sleep, Ped, GtaError }) {
  const valid = x => typeof x === 'string' ? !!x.trim() && (!/^0x/i.test(x) || /^0x[\da-f]{1,8}$/i.test(x) && Number(x) > 0) :
    Number.isInteger(x) && x > 0 && x <= 0xffffffff;
  function validate(ped, dict, clip, { durationMs = 5500, blendIn = .125, blendOut = .125, rate, phase, flags }) {
    if (!(ped instanceof Ped) || !valid(dict) || !valid(clip)) throw new GtaError('Expected a ped, dictionary and clip name or nonzero hash');
    if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 600000 ||
        ![blendIn, blendOut].every(x => Number.isFinite(x) && x >= 0 && x <= 10))
      throw new GtaError('Use durationMs 1..600000 and blends 0..10 seconds');
    if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0 && rate <= 10)) throw new GtaError('rate must be 0..10');
    if (phase !== undefined && !(Number.isFinite(phase) && (phase === -1 || phase >= 0 && phase <= 1)))
      throw new GtaError('phase must be 0..1 (or -1 for the default)');
    if (flags !== undefined && !(Array.isArray(flags) && flags.length === 3 && flags.every(f => Number.isSafeInteger(f) && f >= 0)))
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
  async function sequence({ actors = {}, duration, cues, timeline }) {
    if (!Array.isArray(cues) || !cues.length || !Number.isFinite(duration) || duration <= 0 || duration > 600)
      throw new GtaError('Provide cues and a duration in seconds (0 < duration <= 600)');
    const batches = new Map(), dictionaries = new Set();
    for (const [index, cue] of cues.entries()) {
      const { at, actor, dict, clip, scenario, run } = cue;
      if (cue.checkAt !== undefined && (clip === undefined || !Number.isFinite(cue.checkAt) ||
          cue.checkAt <= at || cue.checkAt >= duration)) throw new GtaError('checkAt must be after the clip starts and before the scene ends');
      const ped = Object.hasOwn(actors, actor) ? actors[actor] : null;
      if (!Number.isFinite(at) || at < 0 || at >= duration ||
          [run !== undefined, scenario !== undefined, dict !== undefined || clip !== undefined].filter(Boolean).length !== 1)
        throw new GtaError('Cue ' + index + ' needs at in [0, duration) and one of run, scenario or dict + clip');
      if (run !== undefined) {
        if (typeof run !== 'function') throw new GtaError('Cue ' + index + ' needs a run function');
      } else {
        if (!(ped instanceof Ped)) throw new GtaError('Unknown ped role ' + actor);
        if (scenario !== undefined) {
          if (!valid(scenario)) throw new GtaError('Invalid scenario for ' + actor);
        } else {
          validate(ped, dict, clip, cue);
          dictionaries.add(dict);
        }
      }
      if (!batches.has(at)) batches.set(at, []);
      const batch = batches.get(at);
      if (!run && batch.some(c => !c.run && c.ped.handle === ped.handle))
        throw new GtaError('Two tasks for ' + actor + ' at ' + at + 's');
      batch.push({ ...cue, index, ped, probe: false });
      if (cue.checkAt !== undefined) {
        if (!batches.has(cue.checkAt)) batches.set(cue.checkAt, []);
        const checks = batches.get(cue.checkAt);
        if (checks.some(c => !c.run && c.ped.handle === ped.handle))
          throw new GtaError('Clip check conflicts with another task for ' + actor);
        checks.push({ index, actor, ped, dict, clip, probe: true });
      }
    }

    const results = [], cleanup = [], release = [], tasks = [];
    let track, failure;
    async function clean(label, fn) {
      try { cleanup.push({ label, result: await fn() }); }
      catch (e) { cleanup.push({ label, error: e?.message || String(e) }); }
    }
    try {
      for (const dict of dictionaries) {
        const load = await globals.anim.dictionary(dict, 'load');
        if (load.value?.waitedMs != null) release.push(dict);
        if (!load.value?.loaded) throw new GtaError(load.reason || 'Could not load ' + dict);
      }
      if (timeline) track = await globals.timeline.start({ ...timeline, duration });
      const start = performance.now();
      const wait = async at => {
        const left = start + at * 1000 - performance.now();
        if (left > 0) await sleep(Math.ceil(left));
      };
      for (const at of [...batches.keys()].sort((a, b) => a - b)) {
        await wait(at);
        const batch = await Promise.all(batches.get(at).map(async cue => {
          const { index, actor, ped, run, scenario, dict, clip } = cue;
          const row = { index, actor, at, lateMs: Math.max(0, Math.round(performance.now() - start - at * 1000)) };
          try {
            if (performance.now() - start >= duration * 1000) throw new GtaError('Scene duration exceeded');
            if (cue.probe) {
              row.result = await playing(ped, dict, clip);
              if (row.result.ok && !row.result.value.playing) row.error = actor + ' stopped playing ' + clip + ' before the check';
            } else if (run) {
              row.result = await run(actors);
              if (row.result === false) row.error = 'Callback returned false';
            } else {
              row.result = scenario !== undefined ? await ped.scenario(scenario, cue.options) :
                await action('play', ped, dict, clip, cue);
              if (row.result.ok || row.result.state === 'dispatched') tasks.push(cue);
            }
            if (row.result?.ok === false || ['failed', 'unsupported', 'refused', 'timed_out'].includes(row.result?.state))
              row.error = row.result.reason || row.result.state;
          } catch (e) { row.error = e?.message || String(e); }
          return row;
        }));
        results.push(...batch);
        const bad = batch.find(r => r.error);
        if (bad) throw new GtaError('Cue ' + bad.index + ': ' + bad.error);
      }
      await wait(duration);
    } catch (e) { failure = e?.message || String(e); }
    finally {
      if (track) await clean('timeline', () => track.stop());
      for (const { actor, ped, scenario, dict, clip } of tasks.reverse()) {
        await clean(actor, async () => {
          if (scenario === undefined) return stop(ped, dict, clip);
          await ped.stop();
          await sleep(50);
          const state = await ped.scenarioState();
          return state.value?.active || state.value?.hasTask ? { state: 'partial', reason: 'Scenario still active' } : state;
        });
      }
      for (const dict of release) await clean(dict, () => globals.anim.dictionary(dict, 'remove'));
    }
    const partial = [...results, ...cleanup].some(r => r.error || r.result?.ok === false ||
      (r.result?.state && r.result.state !== 'verified'));
    return { state: failure ? 'failed' : partial ? 'partial' : 'completed', reason: failure, cues: results, cleanup };
  }
  return { into: { anim: { play, playing, stop, perform, sequence } } };
}

export const checks = [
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
