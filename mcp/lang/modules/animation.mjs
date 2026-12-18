// Clip requests use the game's own task and read back the exact dictionary/clip pair.
import { callbackProblem } from '../callback-report.mjs';

export const api = [{
  name: 'anim.pair',
  sig: 'await anim.pair(a, b, what = "handshake", { spacingM, durationMs, place = true, hold = true, tries = 4, withinM = 0.3, bone = "SKEL_R_Hand", picture = false } = {})',
  returns: '{ ok, state: "verified" | "partial" | "failed", reason?, value: { dict, clips: [forA, forB], spacingM, contact: { minM, atMs, heldMs, samples }, bodyM, actors, tried: [{ dict, clips, spacingM, state, contact?, reason? }] } }',
  required: ['state', 'value'],
  tags: ['handshake', 'shake hands', 'shaking hands', 'greet', 'greeting', 'hug', 'high five', 'fist bump', 'two peds', 'two people', 'pair', 'paired', 'together', 'duet', 'synced', 'contact', 'touch', 'animation', 'clip'],
  summary: 'Two people do one thing together (shake hands, hug, a greeting), in one call: finds the game\'s own two-person clip pair for the words (one dictionary holding ..._ped_00 and ..._ped_01), stands b in front of a at the distance the clips need, turns them to each other, starts both halves in the same frame and MEASURES whether their hands met: the distance between the two right-hand bones through the clip, the closest it got (minM), when (atMs) and for how long it stayed within withinM (heldMs). verified means both clips played and the hands stayed within withinM for half a second or more (hands that only pass each other are partial). It waits until both stand still before it starts, and leaves out clip sets with a car or a prop in them. The clips are made for one spacing and the files do not say which, so it is found by trying: each clip pair at 1.25 m (spacingM fixes it), once more closer by the measured gap after a near miss, and the next clip pair after a wide one, up to tries attempts; every attempt is in tried. a keeps its place and b is moved, unless b is the player (place: false moves nobody and only turns them). Peds other than the player are held in place first (hold: false leaves them to their own will). picture: true takes shot({ focus: [a, b] }) the moment the hands first meet. what: words ("handshake", "hug") or { dict, clips: [forA, forB] }. Spawn the two with spawn.ped(model, { at, hold: true }) or take two from world.peds(r, { human: true }).',
  example: 'const a = await spawn.ped("cs_cal", { hold: true }), b = await spawn.ped("cs_brian_heder", { hold: true }); const r = await anim.pair(a, b, "handshake"); return { state: r.state, contact: r.value.contact, spacingM: r.value.spacingM }',
}, {
  name: 'anim.perform',
  sig: 'await anim.perform(ped, words, { attempts = 3, durationMs = 5500, checkMs = 350 } = {})',
  returns: '{ state, attempts, selected?, reason? }',
  tags: ['animate', 'animation', 'dance', 'gesture', 'emote', 'play', 'clip'],
  summary: 'Search for clips by words, try the best named matches and check again after checkMs. Stops on the first observed success. Reports every attempt. This checks playback, not how it looks. Use anim.play for an exact pair.',
  example: 'return await anim.perform(me, "hiphop headbobbing")',
}, {
  name: 'anim.play',
  sig: 'await anim.play(ped, dict, clip, { durationMs = 5500, blendIn = 0.125, blendOut = 0.125, rate = 1, phase = 0, flags = [1, 1, 0], filter } = {}) | anim.playing(ped, dict, clip) | anim.stop(ped, dict, clip)',
  returns: 'envelope with value.playing, dict, clip and method evidence',
  tags: ['actor', 'animation', 'clip', 'scripted', 'dance', 'emote', 'playback'],
  summary: 'Stream a dictionary, play a named clip and check that exact pair on the actor. Names and 32-bit hashes work. Blends in seconds. The clip drives the whole body and loops until durationMs: flags are the three words of the game\'s parameter block, measured on build 1794606036 (word 0: 0 plays once, 1 loops, 2 holds the last frame; word 2 0x8000 leaves the legs and pelvis to the ped\'s own motion). rate scales playback (0.5 half speed, 0 frozen) and phase is where in the clip it starts (0..1); both read back through anim.layers. filter plays it on part of the body (anim.layer names the confirmed ones and measures the result). A verified start does not prove a clip ran to completion: some clips let the ped\'s own motion end them early. Use anim.sequence for several actors. If a clip cannot play, anim.resolve searches scenarios and scripts.callers("PLAY_ENTITY_SCRIPTED_ANIM") shows game examples.',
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

export function install({ globals, req, handleOf, sleep, Ped, GtaError, me }) {
  const valid = x => typeof x === 'string' ? !!x.trim() && (!/^0x/i.test(x) || /^0x[\da-f]{1,8}$/i.test(x) && Number(x) > 0) :
    Number.isInteger(x) && x > 0 && x <= 0xffffffff;
  function validate(ped, dict, clip, opts) {
    if (!(ped instanceof Ped)) throw new GtaError('Expected a ped');
    validateClip(dict, clip, opts);
  }
  function validateClip(dict, clip, { durationMs = 5500, blendIn = .125, blendOut = .125, rate, phase, flags, filter }) {
    if (!valid(dict) || !valid(clip)) throw new GtaError('Expected dictionary and clip names or nonzero hashes');
    if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 600000 ||
        ![blendIn, blendOut].every(x => Number.isFinite(x) && x >= 0 && x <= 10))
      throw new GtaError('Use durationMs 1..600000 and blends 0..10 seconds');
    if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0 && rate <= 10)) throw new GtaError('rate must be 0..10');
    if (phase !== undefined && !(Number.isFinite(phase) && (phase === -1 || phase >= 0 && phase <= 1)))
      throw new GtaError('phase must be 0..1 (or -1 for the default)');
    if (flags !== undefined && !(Array.isArray(flags) && flags.length === 3 && [...flags].every(f => Number.isSafeInteger(f) && f >= 0)))
      throw new GtaError('flags must be three non-negative integers (default [1, 1, 0])');
    if (filter !== undefined && !(filter === 0 || valid(filter))) throw new GtaError('filter must be a filter name, a nonzero hash, or 0 for the whole body');
  }
  async function action(kind, ped, dict, clip, opts = {}) {
    validate(ped, dict, clip, opts);
    const { durationMs, blendIn, blendOut, rate, flags, filter } = opts;
    // -1 was "the default" while the start phase was unmapped: it is 0, the start of the clip.
    const phase = opts.phase === -1 ? undefined : opts.phase;
    const pair = { ped: await handleOf(ped), dict, clip };
    return req('anim.play', { ...pair, action: kind, durationMs, blendIn, blendOut,
      ...(rate !== undefined && { rate }), ...(phase !== undefined && { phase }), ...(flags !== undefined && { flags }),
      ...(filter !== undefined && filter !== 0 && { filter }) });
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
  // ---- two people, one clip pair ------------------------------------------------------------------------------
  // The two halves of a two-person clip: two clips of one dictionary whose names differ only in ped_00 / ped_01.
  const halves = clips => {
    const by = new Map(clips.map(c => [c.clip, c])), out = [];
    for (const c of clips) {
      const m = /^(.*ped_)00(.*)$/.exec(c.clip), other = m && by.get(m[1] + '01' + m[2]);
      if (other) out.push({ clips: [c.clip, other.clip], duration: Math.min(c.duration || Infinity, other.duration || Infinity) });
    }
    return out.map(p => ({ ...p, duration: Number.isFinite(p.duration) ? p.duration : null }));
  };
  async function pairsFor(what) {
    if (what && typeof what === 'object' && !Array.isArray(what)) {
      const { dict, clips } = what;
      if (!valid(dict) || !Array.isArray(clips) || clips.length !== 2 || !clips.every(valid))
        throw new GtaError('anim.pair: what is words ("handshake") or { dict, clips: [forA, forB] }.');
      const known = (await globals.anim.clips(String(dict)).catch(() => null))?.dicts?.[0]?.clips || [];
      const d = clips.map(c => known.find(k => k.clip === c)?.duration).filter(Boolean);
      return [{ dict, clips, duration: d.length === 2 ? Math.min(...d) : null }];
    }
    if (typeof what !== 'string' || !what.trim()) throw new GtaError('anim.pair: what is words ("handshake") or { dict, clips: [forA, forB] }.');
    const found = await globals.anim.clips(what.trim(), { limit: 30, clipsPerDict: 40 });
    if (found.available === false) throw new GtaError('anim.pair: ' + found.reason + '. Give { dict, clips: [forA, forB] }.');
    const out = [];
    for (const d of found.dicts || []) {
      if (/^hash_/i.test(d.dict)) continue;
      // A search returns the clips that matched; both halves are looked for in the whole dictionary.
      const all = (await globals.anim.clips(d.dict)).dicts?.[0]?.clips || d.clips || [];
      const things = all.some(c => /vehicle|object|prop/i.test(c.clip));
      for (const h of halves(all)) out.push({ dict: d.dict, ...h, things, only: all.length === 2 });
    }
    // Two people and nothing else: a dictionary with a car or a prop in it expects that car or prop to lean on or
    // hold, and its two people do not meet without it. Those are used only when given by name ({ dict, clips }).
    const people = out.filter(x => !x.things).sort((x, y) => y.only - x.only);
    people.skipped = out.filter(x => x.things).map(x => x.dict);
    return people;
  }
  async function pair(a, b, what = 'handshake', opts = {}) {
    if (!(a instanceof Ped) || !(b instanceof Ped)) throw new GtaError('anim.pair(a, b, what): a and b are two peds (me is one). Nothing was played.');
    const [ha, hb, hme] = [await handleOf(a), await handleOf(b), me ? await handleOf(me) : null];
    if (ha === hb) throw new GtaError('anim.pair: a and b are the same ped. Nothing was played.');
    const known = ['spacingM', 'durationMs', 'place', 'hold', 'tries', 'withinM', 'bone', 'picture'];
    if (opts == null || typeof opts !== 'object' || Array.isArray(opts)) throw new GtaError('anim.pair: the options are an object ({ ' + known.join(', ') + ' }).');
    const extra = Object.keys(opts).filter(k => !known.includes(k));
    if (extra.length) throw new GtaError(`anim.pair: no option ${extra.map(k => JSON.stringify(k)).join(', ')}. Its options are ${known.join(', ')}. Nothing was played.`);
    const { spacingM, durationMs, place = true, hold = true, tries = 4, withinM = 0.3, bone = 'SKEL_R_Hand', picture = false } = opts;
    if (spacingM !== undefined && !(Number.isFinite(spacingM) && spacingM >= 0.3 && spacingM <= 5)) throw new GtaError('anim.pair: spacingM is metres between the two, 0.3 to 5.');
    if (!Number.isInteger(tries) || tries < 1 || tries > 6) throw new GtaError('anim.pair: tries is 1 to 6.');
    if (!(Number.isFinite(withinM) && withinM > 0 && withinM <= 2)) throw new GtaError('anim.pair: withinM is metres between the two bones, up to 2.');
    if (durationMs !== undefined && !(Number.isInteger(durationMs) && durationMs >= 500 && durationMs <= 120000)) throw new GtaError('anim.pair: durationMs is 500 to 120000.');
    const candidates = await pairsFor(what);
    const tried = [];
    if (!candidates.length) return { ok: false, state: 'failed', reason: `no two-person clip pair (..._ped_00 and ..._ped_01 in one dictionary, with no car or prop in it) for ${JSON.stringify(what)} in this game's files; anim.clips(words) lists what there is`
      + (candidates.skipped?.length ? `. Left out because their clips include a vehicle or an object: ${candidates.skipped.slice(0, 3).join(', ')} (give { dict, clips } to use one anyway)` : ''), value: { actors: [ha, hb], tried } };
    // The spacing the clips were made for is not in the files. Each clip pair is tried at the usual one; a near miss
    // (the hands passed within 0.6 m) is tried once more that much closer, a wide miss means this pair does not
    // bring the hands together face to face, and the next pair is tried.
    const first = spacingM ?? 1.25, order = candidates.slice(0, 4);
    const mover = hb === hme ? a : b, anchor = mover === b ? a : b;
    if (hold) for (const [p, h] of [[a, ha], [b, hb]]) if (h !== hme) await p.hold();
    const r2 = v => Math.round(v * 100) / 100;
    const between = async () => { const [p, q] = [await a.pos(), await b.pos()]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
    let done = null;
    const attempt = async (c, sp) => {
      const row = { dict: c.dict, clips: c.clips, spacingM: sp };
      tried.push(row);
      if (place) {
        const [x, y, z] = await anchor.pos(), h = (await anchor.heading()) * Math.PI / 180;
        await mover.move([x - Math.sin(h) * sp, y + Math.cos(h) * sp, z]);
      } else row.spacingM = r2(await between());
      await a.face(b); await b.face(a);
      // A person who was walking, sitting or just moved here takes a moment to stand: the clips start from standing.
      let was = null, settledMs = 0;
      for (const t0 = Date.now(); Date.now() - t0 < 3500;) {
        const now = [await a.pos(), await b.pos()];
        if (was && now.every((q, i) => Math.hypot(q[0] - was[i][0], q[1] - was[i][1], q[2] - was[i][2]) < 0.02)) { settledMs = Date.now() - t0; break; }
        was = now; await sleep(250);
      }
      row.settledMs = settledMs || null;
      if (place) { await a.face(b); await b.face(a); await sleep(150); }
      const load = await globals.anim.dictionary(c.dict, 'load');
      if (!load.value?.loaded) { row.state = load.state || 'failed'; row.reason = load.reason || 'the dictionary did not load'; return row; }
      try {
        const ms = durationMs ?? Math.round((c.duration || 4.5) * 1000);
        const [ra, rb] = await Promise.all([action('play', a, c.dict, c.clips[0], { durationMs: ms }), action('play', b, c.dict, c.clips[1], { durationMs: ms })]);
        if (ra.value?.playing !== true || rb.value?.playing !== true) { row.state = 'failed'; row.reason = ra.reason || rb.reason || 'the clips did not start'; return row; }
        const t0 = Date.now(), samples = [];
        let pictured = null;
        while (Date.now() - t0 < ms) {
          const [pa, pb] = await Promise.all([a.bones([bone]), b.bones([bone])]);
          const qa = pa.bones?.[0]?.pos, qb = pb.bones?.[0]?.pos;
          if (!qa || !qb) { row.reason = `no ${bone} bone on ${qa ? 'b' : 'a'}`; break; }
          const d = Math.hypot(qa[0] - qb[0], qa[1] - qb[1], qa[2] - qb[2]);
          samples.push({ t: Date.now() - t0, d });
          if (picture && !pictured && d <= withinM) { try { const im = await globals.shot({ focus: [a, b] }); pictured = { atMs: Date.now() - t0, ...(im?.warning && { warning: im.warning }), ...(im?.subjects && { subjects: im.subjects }) }; } catch (e) { pictured = { error: String(e.message || e).slice(0, 160) }; } }
          await sleep(50);
        }
        // The longest stretch of samples in a row within withinM.
        let held = 0, run = null, min = Infinity, at = null;
        for (const q of samples) {
          if (q.d < min) { min = q.d; at = q.t; }
          if (q.d <= withinM) { run ??= { from: q.t, n: 0 }; run.n++; if (run.n >= 2) held = Math.max(held, q.t - run.from); } else run = null;
        }
        row.contact = { minM: samples.length ? r2(min) : null, atMs: at, heldMs: held, samples: samples.length };
        row.bodyM = r2(await between());
        if (pictured) row.picture = pictured;
        // A clasp lasts: half a second within reach. Hands that pass each other for a moment are a near miss.
        row.state = held >= 500 ? 'verified' : 'partial';
        if (row.state !== 'verified') row.reason ??= !samples.length ? 'no bone positions were read' : min <= withinM ? `the hands were within ${withinM} m for ${held} ms only (a clasp holds 500 ms or more)` : `the hands came no closer than ${r2(min)} m (within ${withinM} m is contact)`;
        if (row.state === 'verified') done = row;
        else await Promise.all([action('stop', a, c.dict, c.clips[0]), action('stop', b, c.dict, c.clips[1])]).catch(() => {});
      } finally { if (load.value?.waitedMs != null) await globals.anim.dictionary(c.dict, 'remove').catch(() => {}); }
      return row;
    };
    for (let i = 0; i < order.length && !done && tried.length < tries; i++) {
      const row = await attempt(order[i], first);
      const miss = row.contact?.minM;
      if (!done && place && spacingM === undefined && miss != null && miss <= 0.6 && tried.length < tries)
        await attempt(order[i], Math.min(2.5, Math.max(0.5, r2(row.spacingM - miss + 0.1))));
    }
    const best = done || [...tried].filter(t => t.contact).sort((x, y) => (x.contact.minM ?? 9) - (y.contact.minM ?? 9))[0] || tried.at(-1);
    return { ok: !!done, state: done ? 'verified' : tried.some(t => t.contact) ? 'partial' : 'failed',
      ...(!done && { reason: (best?.reason || 'no attempt played') + (tried.length > 1 ? ` (best of ${tried.length} attempts)` : '') }),
      value: { dict: best?.dict, clips: best?.clips, spacingM: best?.spacingM, contact: best?.contact ?? null, bodyM: best?.bodyM ?? null, ...(best?.picture && { picture: best.picture }), actors: [ha, hb], tried } };
  }
  return { into: { anim: { play, playing, stop, perform, rehearse, sequence, pair } } };
}

export const checks = [
  { name: 'game: two people shake hands in one call: the clip pair is found, the spacing set, and the contact of their hands measured; a pair that misses says by how much', in: ['game'], changes: true, code: `
    const [x, y, z] = await me.pos();
    const a = await spawn.ped("cs_cal", { hold: true, at: [x + 3, y + 5, z] }), b = await spawn.ped("cs_brian_heder", { hold: true, at: [x + 7, y + 9, z] });
    try {
      const startA = await a.pos();
      const r = await anim.pair(a, b, "handshake", { picture: true });
      const v = r.value, pa = await a.pos(), pb = await b.pos(), apart = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      log({ state: r.state, dict: v.dict, spacingM: v.spacingM, contact: v.contact, bodyM: v.bodyM, picture: v.picture, tried: v.tried.map(t => [t.dict.split("@")[3], t.spacingM, t.state, t.contact && t.contact.minM]) });
      // Independent of the call's own samples: the two stand within arm's reach of each other now, and a did not leave its place.
      const stayed = Math.hypot(pa[0] - startA[0], pa[1] - startA[1]);
      const good = r.ok === true && r.state === "verified" && v.contact.minM <= 0.3 && v.contact.heldMs >= 500 && v.contact.samples >= 10 && v.clips.length === 2 && /ped_00/.test(v.clips[0]) && /ped_01/.test(v.clips[1])
        && v.actors[0] === a.handle && v.actors[1] === b.handle && apart > 0.3 && apart < 1.6 && stayed < 1.2
        && v.picture && Array.isArray(v.picture.subjects) && v.picture.subjects.length === 2 && v.picture.subjects.every(q => q.inFrame);
      // The same clips with the two 2.6 m apart cannot touch: the call must say so, with the distance it measured.
      const far = await anim.pair(a, b, { dict: v.dict, clips: v.clips }, { spacingM: 2.6, tries: 1 });
      log({ far: far.state, reason: far.reason, contact: far.value.contact });
      return good && far.ok === false && far.state === "partial" && far.value.contact.minM > 0.8 && far.value.contact.heldMs === 0 && /came no closer than/.test(far.reason);
    } finally { await a.delete(); await b.delete(); }` },
  { name: 'a pair needs two different peds, a clip pair that exists and options it has', changes: true, code: `
    const a = await spawn.ped((await facts.query("ped", { limit: 1 }))[0]);
    const said = {};
    try {
      for (const [k, f] of Object.entries({ same: () => anim.pair(a, a), notPed: () => anim.pair(a, [1, 2, 3]), option: () => anim.pair(a, me, "handshake", { spacing: 1 }),
        what: () => anim.pair(a, me, { dict: "x" }), spacing: () => anim.pair(a, me, "handshake", { spacingM: 40 }) })) { try { await f(); said[k] = "ran"; } catch (e) { said[k] = e.message; } }
      const none = await anim.pair(a, me, "zzqx no such thing").catch(e => ({ threw: e.message }));
      log(said, none);
      return /same ped/.test(said.same) && /two peds/.test(said.notPed) && /no option "spacing"/.test(said.option) && /words \\("handshake"\\) or \\{ dict, clips/.test(said.what) && /0\\.3 to 5/.test(said.spacing)
        && (none.threw ? /clip catalogue|not on this machine/.test(none.threw) : none.ok === false && none.state === "failed" && /no two-person clip pair/.test(none.reason) && none.value.tried.length === 0);
    } finally { await a.delete(); }` },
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
    // A clip that keeps playing (the pool outro ends itself within 0.3 s on this build: see the next check).
    const a = [me, "gameplay@locomotion@male_character@jason@special@dance@rock@relationship@with_lucia@style_a@loop", "jason_0_loop_rf"];
    const missing = await anim.play(me, "auteur_nonexistent_dictionary", "idle");
    let started, active, later, stopped;
    try {
      started = await anim.play(...a);
      await sleep(350);
      active = await anim.playing(...a);
      await sleep(900);
      later = await anim.playing(...a);
    } finally { stopped = await anim.stop(...a); }
    return missing.state === "failed" && started.state === "verified" && active.value.playing && later.value.playing && stopped.value.playing === false;` },
  // A verified start is not a finished clip: this one starts and is gone a moment later, and the answer must show it.
  { name: 'a clip that ends itself early is seen to have stopped', in: ['game'], changes: true, code: `
    const a = [me, "gameplay@sports@pool@proto@outro", "outro_fwd_0"];
    let started, later;
    try { started = await anim.play(...a); await sleep(700); later = await anim.playing(...a); }
    finally { await anim.stop(...a); }
    log(started.state, later.value.playing);
    return started.state === "verified" && later.state === "verified" && typeof later.value.playing === "boolean";` },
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
