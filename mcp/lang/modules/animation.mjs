// Clip requests use the game's own task and read back the exact dictionary/clip pair.
import { callbackProblem } from '../callback-report.mjs';
import { LIGHT, STOP, stem } from '../../knowledge/clips_words.mjs';

export const api = [{
  name: 'anim.clips', sig: 'anim.clips(wordsOrName, { limit = 20, clipsPerDict = 12 } = {})',
  returns: '{ available, dicts: [{ dict, clipCount, clips: [{ clip, duration, loops?, kind?, moves?, layer?, with? }] }], found?, exact?, close?: [{ ..., missing }], named?: [{ dict, state, note, ask }], reason? }',
  tags: ['animation', 'animations', 'clip', 'clips', 'dictionary', 'search animations', 'find an animation', 'which animations are there', 'animation of a person', 'how long is an animation', 'does it loop', 'upper body', 'two people', 'pose', 'gesture', 'emote', 'sit', 'sitting', 'lean', 'smoke', 'smoking', 'phone', 'piano', 'bar', 'dance', 'lie down', 'someone', 'person', 'wall', 'chair', 'available', 'length'],
  summary: 'Offline. Search every animation clip in the game\'s files by plain words ("sit at a bar", "play the piano"), by a dictionary\'s name or by a piece of one, best first. Of each clip: duration in seconds; loops (by its name: base, idle, loop); kind (person, face, animal, camera, object) and moves (the prop or vehicle that goes with it); layer (upper body, arms, head, additive), where the files tell; with (the clips of the others in the same moment). found is how many dictionaries fit when there are more than shown. When none has every word, dicts is empty and close has the nearest with the words they miss. named says of a dictionary without clips whether this build has it, and ask is the call that asks the running game. Play one with anim.play(ped, dict, clip).',
  example: 'const r = await anim.clips("lean on a wall", { limit: 5 }); return r.dicts.map(d => [d.dict, d.clips[0].clip, d.clips[0].duration, d.clips[0].loops])' }, {
  name: 'anim.pair',
    knows: [{ name: "handshakes: one height", when: 'handshake',
      say: 'The game\'s handshake is made for two men of one height (cs_cal and cs_brian_heder: verified). A man and a shorter woman do not grip, and the answer is "partial" with the gap: choose the two by height, or say so.' }],
    sig: 'await anim.pair(a, b, what: name | object = "handshake", { spacingM, durationMs, place = true, hold = true, tries = 4, withinM = 0.3, bone = "SKEL_R_Hand", picture = false } = {})',
  returns: '{ ok, state: "verified" | "partial" | "failed", reason?, value: { dict, clips: [forA, forB], spacingM, contact: { minM, atMs, heldMs, phase?, samples, longestGapMs, everyFrame, clipsApartMs, bodiesM: [atStart, atClosest], palmsM?, palmsOffM?: [along, across, up] }, bodyM, picture?: { handsM, subjects, warning?, error? }, actors, tried: [{ dict, clips, spacingM, state, contact?, reason? }] } }',
  required: ['state', 'value'],
  tags: ['handshake', 'shake hands', 'shaking hands', 'greet', 'greeting', 'hug', 'high five', 'fist bump', 'two peds', 'two people', 'pair', 'paired', 'together', 'duet', 'synced', 'contact', 'touch', 'animation', 'clip'],
  summary: 'Two people do one thing together (shake hands, hug, a greeting), in one call: finds the game\'s own two-person clip pair for the words (one dictionary holding ..._ped_00 and ..._ped_01), stands b in front of a at the distance the clips need, turns them to each other, starts both halves in the same frame and MEASURES whether their hands met: the distance between the two right-hand bones through the clip, the closest it got (minM), when (atMs) and for how long it stayed within withinM (heldMs). verified means both clips played, the hands stayed within withinM for half a second or more, and in a handshake the palms were together (0.1 m or less between the palm bones, height counted; at 0.12 m a picture shows a gap; palms that could not be measured are partial) (hands that only pass each other are partial). It waits for the whole clip, and until both stand still before it starts. contact.phase is the middle of the clasp in the clip (0..1): for a picture or a pose that stays, play both halves (value.clips) with anim.play(a, dict, clip, { phase, rate: 0, durationMs: 600000 }). It leaves out clip sets with a car or a prop in them. The clips are made for one spacing and the files do not say which, so it is found by trying: each clip pair at 1.25 m (spacingM fixes it), once more closer by the measured gap after a near miss, and the next clip pair after a wide one, up to tries attempts; every attempt is in tried. The hand bone is the wrist, so the palms are measured too: contact.palmsM is how far they were apart while the hands were together (0.06 to 0.08 m in a good grip) and palmsOffM in which direction [along the line between the two, across, up]; when they passed or missed each other by more than 3 cm along that line, the clips are played once more with the spacing put right and the better one counts. a keeps its place and b is moved, unless b is the player (place: false moves nobody and only turns them). Peds other than the player are held in place before every attempt (hold: false: told to stand still for 8 s instead). picture: true plays the clasp once more with the camera already standing on the side where their hands meet, and takes the picture in the middle of it. When a tall and a short one miss each other\'s palm in height the two change halves of the clip once (value.clips is [for a, for b]), which brings the hands nearer but seldom together, and what still misses is partial, with the centimetres in the reason. what: words ("handshake", "hug") or { dict, clips: [forA, forB] }. Spawn the two with spawn.ped(model, { at, hold: true }) or take two from world.peds(r, { human: true }).',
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
  sig: 'await anim.sequence({ actors: object | list, cues: [{ at, actor: name, dict, clip, checkAt?: number | [number] } | { at, actor: name, scenario: name, options?: object, checkAt?: number | [number] } | { at, checkCamera: true } | { at, run }], duration, timeline?: object })',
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
  // Which clip of a dictionary shows what was asked, less is better. A scene named after an action ("wave_over") also holds the
  // waiting before and the parts of other people in it; a clip that carries the word itself, or the body of a scenario
  // (ambient@scenarios@...@base), is the action.
  function likely(words, dict, clip, seated) {
    const stems = words.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w) && !LIGHT.has(w)).map(stem);
    const own = clip.toLowerCase().split(/[^a-z0-9]+/).map(stem), scenario = /^ambient@scenarios@/.test(dict);
    let n = 0;
    if (!scenario && stems.length && !stems.some(w => own.includes(w))) n += 4;
    if (!scenario && /(^|_)(idle|wait|enter|exit|trans|intro|outro)(_|$)/.test(clip) && !stems.includes('idle')) n += 6;
    if (!seated && /driver|passenger|in_vehicle/.test(clip + dict)) n += 5;
    if (!/sit/.test(words) && /@sitting|(^|_)sit(_|$)/.test(dict + '_' + clip)) n += 5;
    if (/^gameplay@gestures@/.test(dict)) n -= 1;  // made to be shown by anybody, anywhere
    return n;
  }
  async function perform(ped, words, { attempts = 3, durationMs = 5500, checkMs = 350 } = {}) {
    if (typeof words !== 'string' || !words.trim() || !Number.isInteger(attempts) || attempts < 1 || attempts > 8 ||
        !Number.isInteger(checkMs) || checkMs < 0 || checkMs >= durationMs)
      throw new GtaError('Provide search words, 1..8 attempts and checkMs from 0 to less than durationMs');
    const matches = await globals.anim.clips(words, { limit: 60, clipsPerDict: Math.max(attempts, 12) });
    const tried = [], seated = !!(await globals.native.IS_PED_IN_ANY_VEHICLE(await handleOf(ped), false).catch(() => 0));
    const candidates = matches.dicts.filter(d => !/^hash_/i.test(d.dict))
      .flatMap((d, order) => d.clips.filter(c => !c.kind || c.kind === 'person' || c.kind === 'unknown').map(({ clip, duration }, rank) => ({ dict: d.dict, clip, duration, order: likely(words, d.dict, clip, seated) + rank + order / 8 })))
      .filter(c => valid(c.clip) && (!c.duration || c.duration * 1000 > checkMs))
      .sort((a, b) => a.order - b.order);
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
    const open = [...results, ...cleanup].filter(({ kind, error, result }) => {
      if (error || result?.ok === false) return true;
      if (kind === 'run' && !result?.state) return false; // callbacks may return nothing
      // Letting go of a dictionary is only ever "dispatched": others may still hold it, so there is nothing to read back.
      if (kind === 'dictionary' && result?.state === 'dispatched') return false;
      return result?.state !== 'verified';
    }), partial = open.length > 0;
    const skipped = failure ? batches.flatMap(b => b.jobs.map(j => j.event)).slice(results.length) : [];
    return { state: failure ? 'failed' : partial ? 'partial' : 'completed',
      reason: failure ?? (partial ? 'not confirmed: ' + open.slice(0, 4).map(c => `${c.kind} ${c.label ?? c.actor ?? c.index ?? ''}`.trim() + ` (${c.error || c.result?.reason || c.result?.state || 'no answer'})`).join('; ') : undefined), cues: results, skipped, cleanup };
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
    // (the hands passed within 0.6 m) is tried again that much closer for as long as that brings them nearer, a wide miss
    // means this pair does not bring the hands together face to face, and the next pair is tried.
    const first = spacingM ?? 1.25, order = candidates.slice(0, 4);
    const mover = hb === hme ? a : b, anchor = mover === b ? a : b;
    // Before every attempt, not once: a clip that is cut off leaves a person without the task of standing still, and the
    // next clip then plays on the spot instead of carrying them along. Measured in the game on December 24: from 1.25 m the
    // greeting brings the two to 0.82 m in 3 of 3 after a hold, and in 0 of 7 after a clip that was stopped halfway.
    const standStill = async () => {
      for (const [p, h] of [[a, ha], [b, hb]]) if (h !== hme) await (hold ? p.hold() : globals.native.batch([['TASK_STAND_STILL', p, 8000]]));
    };
    const r2 = v => Math.round(v * 100) / 100;
    const between = async () => { const [p, q] = [await a.pos(), await b.pos()]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
    // The two bones and how far each clip is, read by the addon in every frame of the game (cam.trace): asked for from
    // outside, a busy game answers too seldom to tell a clasp of half a second from hands that pass. null where the
    // game cannot be watched so (the simulator).
    const handsEveryFrame = async (p, q, name, ms, c) => {
      try {
        const id = n => ({ joaat: String(n) }), hash = v => /^(0x[0-9a-f]+|\d+)$/i.test(String(v)) ? Number(v) : id(v);
        // The palm of a hand has a bone of its own (PH_R_Hand): the bone called the hand is the wrist.
        const palm = /^SKEL_([LR])_Hand$/i.exec(name), palmBone = palm && `PH_${palm[1].toUpperCase()}_Hand`;
        const [ip, iq, pp, pq] = (await globals.native.batch([name, ...(palmBone ? [palmBone] : [])].flatMap(n => [p, q].map(who => ['GET_ENTITY_BONE_INDEX_BY_NAME', who, id(n)])))).map(Number);
        if (!(ip >= 0 && iq >= 0)) return null;
        const palms = pp >= 0 && pq >= 0;
        const t = await globals.cam.trace({ seconds: Math.min(120, ms / 1000 + 2), read: [['GET_WORLD_POSITION_OF_ENTITY_BONE', p, ip], ['GET_WORLD_POSITION_OF_ENTITY_BONE', q, iq],
          ['GET_ENTITY_ANIM_CURRENT_TIME', p, hash(c.dict), hash(c.clips[0])], ['GET_ENTITY_ANIM_CURRENT_TIME', q, hash(c.dict), hash(c.clips[1])], ['GET_ENTITY_COORDS', p, false], ['GET_ENTITY_COORDS', q, false],
          ...(palms ? [['GET_WORLD_POSITION_OF_ENTITY_BONE', p, pp], ['GET_WORLD_POSITION_OF_ENTITY_BONE', q, pq]] : [])] });
        let over = null;
        return { stop: () => over ??= (async () => {
          const { rows } = await t.stop(), both = rows.filter(r => Array.isArray(r.read?.[0]) && Array.isArray(r.read?.[1]) && r.read[2] > 0 && r.read[3] > 0);
          const apart = both.map(r => (r.read[2] - r.read[3]) * (c.duration || 0) * 1000).sort((x, y) => x - y);
          // Time is the clip's own where its length is known: a touch is as long as the clip makes it, at any speed of the game.
          let turns = 0, before = -1;
          const clock = r => { if (!c.duration) return r.gameMs; if (r.read[2] < before - 0.5) turns++; before = r.read[2]; return (turns + r.read[2]) * c.duration * 1000; };
          const times = both.map(clock), minus = (u, v) => u.map((x, i) => x - v[i]);
          return { samples: both.map((r, k) => {
            const [hp, hq, , , cp, cq, wp, wq] = r.read, line = cp && cq ? [cq[0] - cp[0], cq[1] - cp[1]] : null, body = line && Math.hypot(...line);
            const one = { t: Math.round(times[k] - times[0]), d: Math.hypot(...minus(hq, hp)), body, phase: r.read[2] };
            if (!(body > 0.05)) return one;
            // From the one palm to the other, along the line between the two bodies, across it and up; and on which side
            // of that line the hands are.
            const u = line.map(x => x / body), across = v => v[1] * u[0] - v[0] * u[1];
            one.mid = [(cp[0] + cq[0]) / 2, (cp[1] + cq[1]) / 2]; one.line = u; one.side = across([(hp[0] + hq[0] - cp[0] - cq[0]) / 2, (hp[1] + hq[1] - cp[1] - cq[1]) / 2]);
            if (Array.isArray(wp) && Array.isArray(wq)) { const v = minus(wq, wp); one.palms = [v[0] * u[0] + v[1] * u[1], across(v), v[2]]; }
            return one;
          }), apartMs: apart.length && c.duration ? Math.round(apart[apart.length >> 1]) : null };
        })().catch(() => null) };
      } catch { return null; }
    };
    // The two turned to each other and standing so. Loose, also when they were held: the clips carry the two along.
    const faceEachOther = async turn => {
      const RAD = Math.PI / 180;
      const look = async () => {
        const [p, q, hp, hq] = [await a.pos(), await b.pos(), await a.heading(), await b.heading()];
        const to = (u, v) => Math.atan2(-(v[0] - u[0]), v[1] - u[1]) / RAD, off = (h, w) => Math.abs((((h - w) % 360) + 540) % 360 - 180);
        return { at: [p, q], off: [off(hp, to(p, q)), off(hq, to(q, p))] };
      };
      const t0 = Date.now();
      let was = null, now = null, calm = 0;
      while (Date.now() - t0 < 4000) {
        if (!was || turn && now.off.some(d => d > 2)) {
          await a.face(b, { freeze: false }); await b.face(a, { freeze: false });
          now = await look();
          calm = 0;
        }
        await sleep(200);
        was = now; now = await look();
        const still = now.at.every((q, i) => Math.hypot(q[0] - was.at[i][0], q[1] - was.at[i][1], q[2] - was.at[i][2]) < 0.02);
        // Twice in a row: someone who was walking or sitting, or was just moved here, takes a moment to stand.
        calm = still && (!turn || now.off.every(d => d <= 2)) ? calm + 1 : 0;
        if (calm >= 2) return { settledMs: Date.now() - t0, offDeg: now.off.map(d => Math.round(d * 10) / 10) };
      }
      return { settledMs: null, offDeg: now.off.map(d => Math.round(d * 10) / 10) };
    };
    // A handshake is palm to palm. For a hug or a bumped fist the hands being within reach is all that is asked.
    const grips = /hand_?shak|shak(e|ing)_?\s?hand/i.test([typeof what === 'string' ? what : '', ...candidates.map(c => c.dict)].join(' '));
    let done = null;
    const mean = list => list.reduce((m, v) => m + v, 0) / list.length;
    // The picture of a clasp. Where, when and on which side of the two their hands meet is known from the attempt before, so
    // the camera stands there before the clips begin, and the picture itself takes some 20 ms: a clasp is over in a second.
    const cameraFor = async clasp => {
      const [p, q] = [await a.pos(), await b.pos()], v = [q[0] - p[0], q[1] - p[1]], far = Math.hypot(...v) || 1, line = Math.atan2(-v[0], v[1]) * 180 / Math.PI;
      const from = far / 2 + (clasp.shift ?? 0), target = [p[0] + v[0] / far * from, p[1] + v[1] / far * from, (p[2] + q[2]) / 2];
      return await globals.cam.lookAt(target, { angleDeg: ((line + (clasp.side < 0 ? -90 : 90)) % 360 + 360) % 360, distance: 2.6, height: 0.35, fov: 45 });
    };
    const picturedAt = async (c, fraction) => {
      const id = n => ({ joaat: String(n) }), t0 = Date.now(), limit = (c.duration || 4.5) * 1000 + 1500;
      const phase = async () => Number((await globals.native.batch([['GET_ENTITY_ANIM_CURRENT_TIME', a, id(c.dict), id(c.clips[0])]]))[0]);
      try {
        let now = 0;
        while ((now = await phase()) < fraction) { if (Date.now() - t0 > limit) return { error: 'the clip did not reach the clasp' }; await sleep(15); }
        // The hands are read while the picture is taken, and nothing else is asked of it: they let go a moment later.
        const [im, ha1, hb1] = await Promise.all([globals.shot({ fresh: true, verdict: false }), a.bones([bone]), b.bones([bone])]), u = ha1.bones?.[0]?.pos, v = hb1.bones?.[0]?.pos;
        const heads = [a, b], at = await Promise.all(heads.map(x => x.pos()));
        const seen = await globals.native.batch(at.flatMap(q => [q, [q[0], q[1], q[2] + 0.75]]).map(q => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [q, { buf: 8 }, { buf: 8 }] })));
        const on = r => { const x = r?.bufs?.[0]?.floats?.[0], y = r?.bufs?.[1]?.floats?.[0]; return r?.value !== false && x >= 0 && x <= 1 && y >= 0 && y <= 1; };
        return { clip: [r2(now), r2(await phase())], handsM: u && v ? r2(Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])) : null, ...(im?.warning && { warning: im.warning }), subjects: heads.map((x, i) => ({ handle: x.handle, inFrame: on(seen[2 * i]) && on(seen[2 * i + 1]) })) };
      } catch (e) { return { error: String(e.message || e).slice(0, 160) }; }
    };
    const attempt = async (c, sp, forPicture = null) => {
      const row = { dict: c.dict, clips: c.clips, spacingM: sp, pair: c };
      if (!forPicture) tried.push(row);
      await standStill();
      if (place) {
        const [x, y, z] = await anchor.pos(), h = (await anchor.heading()) * Math.PI / 180;
        await mover.move([x - Math.sin(h) * sp, y + Math.cos(h) * sp, z]);
      } else row.spacingM = r2(await between());
      const stood = await faceEachOther(place);
      row.settledMs = stood.settledMs;
      if (stood.offDeg) row.offDeg = stood.offDeg;
      const load = await globals.anim.dictionary(c.dict, 'load');
      if (!load.value?.loaded) { row.state = load.state || 'failed'; row.reason = load.reason || 'the dictionary did not load'; return row; }
      let held = false;
      try {
        const ms = durationMs ?? Math.round((c.duration || 4.5) * 1000);
        if (forPicture && c.duration) held = await cameraFor(forPicture).then(() => true);
        const trace = await handsEveryFrame(a, b, bone, ms, c);
        const [ra, rb] = await Promise.all([action('play', a, c.dict, c.clips[0], { durationMs: ms }), action('play', b, c.dict, c.clips[1], { durationMs: ms })]);
        if (ra.value?.playing !== true || rb.value?.playing !== true) { await trace?.stop(); row.state = 'failed'; row.reason = ra.reason || rb.reason || 'the clips did not start'; return row; }
        const t0 = Date.now(), samples = [];
        const pictured = forPicture && c.duration ? picturedAt(c, forPicture.fraction) : null;
        let shown = !pictured; pictured?.then(() => { shown = true; });
        while (Date.now() - t0 < ms || !shown) {
          const [pa, pb] = await Promise.all([a.bones([bone]), b.bones([bone])]);
          const qa = pa.bones?.[0]?.pos, qb = pb.bones?.[0]?.pos;
          if (!qa || !qb) { row.reason = `no ${bone} bone on ${qa ? 'b' : 'a'}`; break; }
          const d = Math.hypot(qa[0] - qb[0], qa[1] - qb[1], qa[2] - qb[2]);
          samples.push({ t: Date.now() - t0, d });
          // Where the length of the clip is not known the picture is of the first moment the hands are together.
          if (forPicture && !pictured && !row.picture && d <= withinM) row.picture = globals.shot({ focus: [a, b] }).then(im => ({ ...(im?.warning && { warning: im.warning }), ...(im?.subjects && { subjects: im.subjects }) }), e => ({ error: String(e.message || e).slice(0, 160) }));
          await sleep(50);
        }
        // What the game itself did, frame by frame, when the addon could watch it; else what was seen from outside.
        const seen = await trace?.stop();
        if (seen?.samples.length >= 3) samples.splice(0, samples.length, ...seen.samples);
        const { held: heldMs, min, at, gapMs } = longestHold(samples, withinM);
        row.contact = { minM: samples.length ? r2(min) : null, atMs: at, heldMs, samples: samples.length, longestGapMs: gapMs, everyFrame: seen?.samples.length >= 3,
          ...(seen?.apartMs != null && { clipsApartMs: seen.apartMs }), ...(samples[0]?.body != null && { bodiesM: [samples[0].body, samples.reduce((m, q) => q.d < m.d ? q : m).body].map(r2) }) };
        // While the hands were together: how far the palms were apart, and in which direction.
        const near = samples.filter(q => q.d <= withinM), palms = near.filter(q => q.palms).map(q => q.palms);
        if (palms.length) {
          const lengths = palms.map(v => Math.hypot(...v)).sort((x, y) => x - y);
          Object.assign(row.contact, { palmsM: r2(lengths[lengths.length >> 1]), palmsOffM: [0, 1, 2].map(k => r2(mean(palms.map(v => v[k])))) });
        }
        if (near.length) row.clasp = { fraction: near[near.length >> 1].phase ?? 0, side: near[0].side === undefined ? 1 : mean(near.map(q => q.side ?? 0)), shift: near[0].mid && samples[0].mid ? (near[near.length >> 1].mid[0] - samples[0].mid[0]) * samples[0].line[0] + (near[near.length >> 1].mid[1] - samples[0].mid[1]) * samples[0].line[1] : 0 };
        if (row.clasp?.fraction) row.contact.phase = Math.round(1000 * row.clasp.fraction) / 1000;
        row.bodyM = r2(await between());
        if (pictured || row.picture) row.picture = await (pictured || row.picture);
        // A clasp lasts: half a second within reach. Hands that pass each other for a moment are a near miss.
        const verdict = claspVerdict(row.contact, { withinM, grips, everyFrame: row.contact.everyFrame });
        row.together = verdict.together; row.state = verdict.state;
        if (verdict.reason) row.reason ??= verdict.reason;
        if (forPicture) return row;
        if (row.together) done = !done || (row.contact.palmsM ?? 9) < (done.contact.palmsM ?? 9) ? row : done;
        else await Promise.all([action('stop', a, c.dict, c.clips[0]), action('stop', b, c.dict, c.clips[1])]).catch(() => {});
      } finally { if (held) await globals.cam.release().catch(() => {}); if (load.value?.waitedMs != null) await globals.anim.dictionary(c.dict, 'remove').catch(() => {}); }
      return row;
    };
    for (let i = 0; i < order.length && !done && tried.length < tries; i++) {
      let row = await attempt(order[i], first), miss = row.contact?.minM;
      while (!done && place && spacingM === undefined && miss != null && miss <= 0.6 && tried.length < tries) {
        // Within reach but not for long enough: a hand's breadth closer.
        row = await attempt(order[i], Math.min(2.5, Math.max(0.5, r2(row.spacingM - Math.max(0.08, miss - 0.1)))));
        if (!(row.contact?.minM < miss)) break;
        miss = row.contact.minM;
      }
    }
    // Two of different height: the two halves of a clip hold their hands at different heights, so the other way round the palms
    // can meet where they missed each other (a man and a shorter woman, December 24: 0.17 m apart, and 0.12 with the halves changed, which is still a gap one can see).
    const swapped = c => ({ ...c, clips: [c.clips[1], c.clips[0]] });
    if (done && done.state !== 'verified' && typeof what === 'string' && tried.length < tries && Math.abs(done.contact.palmsOffM?.[2]) > 0.08) await attempt(swapped(done.pair), first);
    // The hands were together: now the palms. How far they passed or missed each other along the line between the two is how
    // much the spacing is off; the same clips are played once more with that put right, and the better of the two counts.
    const along = done?.contact.palmsOffM?.[0];
    if (done && place && spacingM === undefined && Math.abs(along) > 0.03 && tried.length < tries) await attempt(done.pair, Math.min(2.5, Math.max(0.5, r2(done.spacingM - along))));
    if (done && picture) {
      const again = await attempt(done.pair, done.spacingM, done.clasp);
      done.picture = again.picture ?? { error: again.reason || 'the clasp was not seen when it was played again for the picture' };
    }
    for (const t of tried) { delete t.clasp; delete t.together; delete t.pair; }
    const good = done?.state === 'verified';
    const best = done || [...tried].filter(t => t.contact).sort((x, y) => (x.contact.minM ?? 9) - (y.contact.minM ?? 9))[0] || tried.at(-1);
    return { ok: good, state: good ? 'verified' : tried.some(t => t.contact) ? 'partial' : 'failed',
      ...(!good && { reason: (best?.reason || 'no attempt played') + (tried.length > 1 ? ` (best of ${tried.length} attempts)` : '') }),
      value: { dict: best?.dict, clips: best?.clips, spacingM: best?.spacingM, contact: best?.contact ?? null, bodyM: best?.bodyM ?? null, ...(best?.picture && { picture: best.picture }), actors: [ha, hb], tried } };
  }
  return { into: { anim: { play, playing, stop, perform, rehearse, sequence, pair } } };
}

// The longest stretch of samples in a row within withinM. Nobody looked between two samples, so time counts only where
// they lie close together: after a gap (a game that stood still, a busy computer) the hold starts again from nothing.
export const HOLD_GAP_MS = 300;
export function longestHold(samples, withinM, maxGapMs = HOLD_GAP_MS) {
  let held = 0, from = null, min = Infinity, at = null, gapMs = 0, last = null;
  for (const q of samples) {
    const gap = last === null ? 0 : q.t - last;
    gapMs = Math.max(gapMs, gap); last = q.t;
    if (q.d < min) { min = q.d; at = q.t; }
    if (q.d > withinM) from = null;
    else if (from === null || gap > maxGapMs) from = q.t;
    else held = Math.max(held, q.t - from);
  }
  return { held, min, at, gapMs };
}

// What a measured contact is worth. A clasp lasts half a second within reach; in a grip the palms have to be together too, and
// palms nobody measured (the frames could not be watched, or a ped has no palm bone) are never taken for granted.
export const PALMS_M = 0.1;
export function claspVerdict(contact, { withinM = 0.3, grips = false, everyFrame = true } = {}) {
  const { minM, heldMs, samples, palmsM, palmsOffM } = contact, together = heldMs >= 500, measured = Number.isFinite(palmsM);
  if (together && (!grips || (measured && palmsM <= PALMS_M))) return { together, state: 'verified' };
  const up = Math.abs(palmsOffM?.[2]);
  const reason = !samples ? 'no bone positions were read'
    : together && !measured ? `the hands were within ${withinM} m for ${heldMs} ms, but the palms were not measured (${everyFrame ? 'no palm bone was read on one of the two' : 'the hands could not be watched frame by frame'}), and a grip needs them ${PALMS_M} m apart or less`
    : together ? `the hands were within ${withinM} m, but the palms stayed ${palmsM} m apart${Number.isFinite(up) ? ` (${up} m of it in height${up > 0.08 ? ': the two are not of one height, and the clips are made for people who are' : ''})` : ''}, and a grip needs ${PALMS_M} m or less`
    : minM <= withinM ? `the hands were within ${withinM} m for ${heldMs} ms only (a clasp holds 500 ms or more)` : `the hands came no closer than ${minM} m (within ${withinM} m is contact)`;
  return { together, state: 'partial', reason };
}

export const checks = [
  { name: 'game: a clip found by plain words is in the game with the length the catalogue says, and a name that is not in this build is not', in: ['game'], changes: true, timeoutS: 90, code: `
    const found = await anim.clips("play the piano", { limit: 12 });
    const one = found.dicts.flatMap(d => d.clips.map(c => ({ dict: d.dict, ...c }))).find(c => c.kind === "person" && c.duration > 5);
    const missing = await anim.clips("gameplay@ai_combat@cop_m@longarm@base@crouch@hold@stance_lw");
    const [x, y, z] = await me.pos(), ped = await spawn.ped("cs_cal", { hold: true, at: [x + 3, y + 3, z] }), id = n => ({ joaat: n });
    try {
      const played = await anim.play(ped, one.dict, one.clip, { durationMs: 6000 });
      const read = async () => (await native.batch([["GET_ENTITY_ANIM_CURRENT_TIME", ped, id(one.dict), id(one.clip)], ["GET_GAME_TIMER"]])).map(Number);
      await sleep(200); const [p, t] = await read(); await sleep(2000); const [q, u] = await read();
      const seconds = (u - t) / 1000 / (q - p), has = async d => (await anim.dictionary(d, "status")).value.exists;
      log({ one, state: played.state, seconds, missing: missing.reason });
      return played.value.playing === true && Math.abs(seconds / one.duration - 1) < 0.05 && await has(one.dict) === true
        && missing.dicts.length === 0 && missing.named[0].state === "absent" && await has(missing.named[0].dict) === false;
    } finally { await ped.delete(); }` },
  { name: 'game: two people shake hands in one call: the clip pair is found, the spacing set, and the contact of their hands measured; a pair that misses says by how much', in: ['game'], changes: true, code: `
    const [x, y, z] = await me.pos();
    const a = await spawn.ped("cs_cal", { hold: true, at: [x + 3, y + 5, z] }), b = await spawn.ped("cs_brian_heder", { hold: true, at: [x + 7, y + 9, z] });
    try {
      const startA = await a.pos();
      const r = await anim.pair(a, b, "handshake", { picture: true });
      const v = r.value, pa = await a.pos(), pb = await b.pos(), apart = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      log({ state: r.state, dict: v.dict, spacingM: v.spacingM, contact: v.contact, bodyM: v.bodyM, picture: v.picture, tried: v.tried.map(t => [t.dict.split("@")[3], t.spacingM, t.state, t.contact && t.contact.minM, t.offDeg, t.contact && t.contact.bodiesM, t.contact && t.contact.clipsApartMs, t.settledMs]) });
      // Independent of the call's own samples: the two stand within arm's reach of each other now, and a did not leave its place.
      const stayed = Math.hypot(pa[0] - startA[0], pa[1] - startA[1]);
      const good = r.ok === true && r.state === "verified" && v.contact.minM <= 0.3 && v.contact.heldMs >= 500 && v.contact.everyFrame === true && v.contact.samples >= 40 && v.contact.longestGapMs < 300 && v.contact.palmsM <= 0.1 && v.clips.length === 2 && /ped_00/.test(v.clips[0]) && /ped_01/.test(v.clips[1])
        && v.actors[0] === a.handle && v.actors[1] === b.handle && apart > 0.3 && apart < 1.6 && stayed < 1.2
        && v.picture && v.picture.handsM <= 0.3 && Array.isArray(v.picture.subjects) && v.picture.subjects.length === 2 && v.picture.subjects.every(q => q.inFrame);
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
      const r = await anim.sequence({ actors: { lead: ped }, duration: 1.4, cues: [
        { at: 0, actor: "lead", scenario: "0xDFDDCBB6", options: { atPosition: true } },
        { at: 1.2, run: async () => (await ped.scenarioState()).value.active }] });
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
    return started.state === "verified" && later.state === "verified" && later.value.playing === false;` },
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
