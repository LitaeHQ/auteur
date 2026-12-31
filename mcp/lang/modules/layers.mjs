// Animation layers on one ped: start a clip on the whole body or on part of it, read back every requested clip
// (playing, phase), measure which parts of the body moved, and stop one layer. This build has no TASK_PLAY_ANIM; clips
// start through the addon's PLAY_ENTITY_SCRIPTED_ANIM params block (type_01666BEF06C0E884). Readback uses
// IS_ENTITY_PLAYING_ANIM and GET_ENTITY_ANIM_CURRENT_TIME (dictionary and clip as 32-bit hashes) and the ped's own
// bone positions (spatial.points).
//
// What part of the body a clip drives is the block's bone filter (+0x1C) and word 2 of its flags, measured in the game
// on build 1794606036 (2026-12-18). A spawned ped played ambient@scenarios@stand@squats@male_a@average@stand_exit /
// exit_front, a clip that moves every part, and each bone's travel relative to the pelvis was read for 1.5 s, twice
// per case in alternating order:
//   flags [0, 1, 0], no filter            arms 0.5-0.7 m, head 0.23-0.26, legs 0.33-0.39, pelvis 0.26-0.36  whole body
//   + Hash("Upperbody_filter") 0x35B1D869 arms 0.6, head 0.13-0.14, legs 0.01, pelvis 0.01                 upper body
//   + 0x52768EF6 (name unknown)           arms 0.6, head 0.02, legs 0.01, pelvis 0.01                      arms only
//   + a name the game does not know       arms 0.5-0.8, head 0.2-0.3, legs 0.3-0.45, pelvis 0.3-0.4        whole body
//   flags [0, 1, 0x8000], no filter       arms 0.8, head 0.03, legs 0.01, pelvis 0.01                      arms only
// The two filter hashes are the ones this build's scripts write to f_1C (shared.cs and clublaunchparty.cs); the other
// GTA V filter names tried (RightArm_filter, BothArms_filter, Head_filter ...) are not known to the game and play the
// whole body, which is why a filter is never reported as applied without measuring. Word 0 of the flags: 0 plays once,
// 1 loops, 2 holds the last frame. rate is +0x14 and the start phase +0x10 (both read back through the clip's phase).
import { joaat } from '../../natives.mjs';
// A layer is a bone filter; `still` names the parts the ped's own motion keeps, `moves` the parts the clip must drive.
const LAYER = {
  full: { filter: 0, still: [], moves: ['arms'] },
  upper: { filter: 'Upperbody_filter', still: ['legs', 'pelvis'], moves: ['arms'] },
  arms: { filter: '0x52768EF6', still: ['legs', 'pelvis', 'head'], moves: ['arms'] },
  // Not a filter of the game: the clip is made again with that arm alone in it (part-clip.mjs), so the other hand keeps what it does.
  rightArm: { filter: '0x52768EF6', still: ['legs', 'pelvis', 'head', 'leftArm'], moves: ['rightArm'], cut: true },
  leftArm: { filter: '0x52768EF6', still: ['legs', 'pelvis', 'head', 'rightArm'], moves: ['leftArm'], cut: true },
};
const LAYERS = Object.keys(LAYER);
// Body parts as the bones spatial.points reads, each measured relative to the pelvis (the pelvis against the ped).
const PARTS = {
  arms: ['skel_l_hand', 'skel_r_hand', 'skel_l_upperarm', 'skel_r_upperarm'],
  leftArm: ['skel_l_hand', 'skel_l_upperarm'],
  rightArm: ['skel_r_hand', 'skel_r_upperarm'],
  head: ['skel_head'],
  legs: ['skel_l_foot', 'skel_r_foot', 'skel_l_calf', 'skel_r_calf'],
};
// A part "moved" from 0.08 m of travel; it "stayed" when it travelled at most 0.04 m, or under half of what the
// whole-body reference moved it. Idle breathing reads 0.00-0.02 m, a shift of weight up to 0.13 m (feet and head), and a
// filter the game does not take 80% of the reference or more.
const MOVED_M = 0.08, STILL_M = 0.04, STILL_RATIO = 0.5;
const hashOf = x => {
  if (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 0xffffffff) return x >>> 0;
  if (typeof x !== 'string' || !x.trim()) return null;
  if (/^0x/i.test(x)) return /^0x[\da-f]{1,8}$/i.test(x) ? Number(x) >>> 0 : null;
  return joaat(x);
};
const unwrap = x => x && typeof x === 'object' && 'value' in x ? x.value : x;
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export const api = [{
  name: 'anim.layer',
    knows: [{ name: "drivers grip the wheel", with: ['anim.play', 'Ped.pose', 'anim.load', 'film.take', 'Ped.getIn', 'Vehicle'], when: "drive|seat|'wheel hand|wave|'gesture; sit vehicle hand|wave|'gesture",
      say: 'While the engine runs, the hands of whoever sits in the driver\'s seat are held on the wheel, over any clip, pose or layer. With the engine off (car.engine(false)) they move freely: a clip on anim.layer(ped, dict, clip, { layer: "arms" }) moves both. In a car that has to run, do not seat them as the driver: ped.attachTo(car, { offset }) fixes them in the place of the seat while the car stands, and a seated clip (find("passenger gesture", { kind: "clip" })) moves them.' }],
    sig: 'await anim.layer(ped, dict, clip, { layer = "full" | "upper" | "arms" | "rightArm" | "leftArm", filter?, loop = false, hold = false, durationMs = 5500, blendIn = 0.125, blendOut = 0.125, rate, phase, flags: list, fields: any, checkMs = 250, confirm = false | true | { ms = 1200 } } = {})',
  returns: '{ state, layer, dict, clip, playing, phase, flags, filter, orders?: how many it took when the game ignored the first, effect?: { confirmed: true | false | null, measured, reference, stayed, moved, measuredTimes?, reason? }, reason?, cleanup() }',
  tags: ['animation', 'layer', 'upper body', 'partial body', 'arms', 'one arm', 'one hand', 'driver waves', 'wave while driving', 'hand off the wheel', 'gesture at the wheel', 'filter', 'bone mask', 'phase', 'rate', 'blend', 'clip', 'rig'],
  summary: 'Play a clip on the whole body or on part of it and read back that the pair plays and its phase (0..1) after checkMs. layer: "full" drives every bone; "upper" (Hash("Upperbody_filter"), as the game\'s scripts pass it) drives arms, spine and head while legs and pelvis stay with the ped\'s own motion; "arms" (the filter 0x52768EF6 of the game\'s club scripts) drives the arms only; "rightArm" and "leftArm" drive one arm, and the other hand stays with what it does: on the wheel, on a bag, round a glass. So a driver waves and has both hands on the wheel again after. filter: a name or hash overrides the layer\'s filter; a name the game does not know silently plays the whole body, so a custom filter is only "verified" with confirm. confirm: true first plays the clip on the whole body as a reference, then on the layer, measures how far each body part travelled both times (anim.motion) and judges the layer: effect.confirmed true (the parts the layer should leave alone stayed and the arms moved), false (they moved: state "failed"), which is only said when they did so three times in a row, because the player also shifts their legs with no clip playing (measuredTimes says how often it was measured), or null with the reason when it cannot be told, for example when the clip itself does not move the legs, the rig has no readable bones, or the clip ended first (state "partial"). Without confirm a partial layer answers "partial": playback alone cannot say which bones moved. loop repeats the clip until durationMs, though some clips end after one pass all the same (squats exit_front and pool outro_fwd_0 do, var04 and the dance loops do not), hold keeps its last frame; rate (0..10) scales playback and phase (0..1) is where it starts, both visible in the phase read back. flags: [a, b, c] sets the three flag words raw and fields: [{ offset, f32 | u32 | u8 }] any other field of the parameter block (0x10..0x8F) for what has no name yet. cleanup() stops the clip.',
  example: 'const r = await anim.layer(me, "ambient@scenarios@stand@squats@male_a@average@stand_exit", "exit_front", { layer: "upper", confirm: true }); await r.cleanup(); return [r.state, r.effect]',
}, {
  name: 'anim.layers',
  sig: 'await anim.layers(ped, [[dict, clip], ...])',
  returns: '[{ dict, clip, playing, phase, gameMs }]',
  tags: ['animation', 'layer', 'readback', 'phase', 'playing', 'clip'],
  summary: 'Read in one frame which of the given clips play on the ped and at what phase (IS_ENTITY_PLAYING_ANIM, GET_ENTITY_ANIM_CURRENT_TIME). gameMs is the game\'s own time in that frame, so two reads give the speed a clip really runs at: (phase2 - phase1) / (gameMs2 - gameMs1). The game cannot list unknown clips, so name the pairs to ask about.',
  example: 'return await anim.layers(me, [["gameplay@sports@pool@proto@outro", "outro_fwd_0"]])',
}, {
  name: 'anim.motion',
  sig: 'await anim.motion(ped, { ms = 1200, everyMs = 50 } = {})',
  returns: '{ state, how, samples, ms, parts: { arms, head, legs, pelvis }, bones: { name: metres }, moved: [part], reason? }',
  tags: ['animation', 'motion', 'bones', 'measure', 'moved', 'performing', 'pose', 'verify', 'partial body'],
  summary: 'Measure which parts of a ped\'s body move over ms: its bone positions are read in every frame of the game (from outside, every everyMs, where that cannot be done: how says which) and each part\'s largest travel is reported in metres: arms, head and legs relative to the pelvis (so walking or being carried does not count as a pose change) and the pelvis against the ped itself. moved lists the parts that travelled 0.08 m or more; a ped standing idle reads 0.00-0.02. Use it to tell whether an actor is really performing, and which part of it: a clip can report "playing" while the ped\'s own motion still owns its legs. A rig without these bones (most animals) answers state "unsupported" with the reason.',
  example: 'return await anim.motion(me, { ms: 800 })',
}, {
  name: 'anim.stopLayer',
  sig: 'await anim.stopLayer(ped, dict, clip)',
  returns: '{ state, playing, phase }',
  tags: ['animation', 'layer', 'stop', 'cleanup', 'clip'],
  summary: 'Stop one clip (STOP_ENTITY_ANIM through anim.stop) and read back that it no longer plays.',
  example: 'return await anim.stopLayer(me, "gameplay@sports@pool@proto@outro", "outro_fwd_0")',
}];

export function install({ E, globals, req, handleOf, Ped, GtaError, sleep, s }) {
  async function layers(ped, pairs) {
    if (!(ped instanceof Ped) || !Array.isArray(pairs) || !pairs.length || !pairs.every(p => Array.isArray(p) && p.length === 2))
      throw new GtaError('Expected a ped and a list of [dict, clip] pairs');
    const hashes = pairs.map(([d, c]) => [hashOf(d), hashOf(c)]);
    if (hashes.some(([d, c]) => !d || !c)) throw new GtaError('Each pair needs a dictionary and clip name or a 32-bit hash (0x + 1..8 hex digits)');
    const calls = [...hashes.flatMap(([d, c]) => [['IS_ENTITY_PLAYING_ANIM', ped, d, c, 1], ['GET_ENTITY_ANIM_CURRENT_TIME', ped, d, c]]), ['GET_GAME_TIMER']];
    const r = (await globals.native.batch(calls)).map(unwrap);
    return pairs.map(([dict, clip], i) => {
      const playing = r[2 * i] === true || r[2 * i] === 1;
      return { dict, clip, playing, phase: playing && Number.isFinite(r[2 * i + 1]) ? Math.round(r[2 * i + 1] * 1e4) / 1e4 : null, gameMs: r.at(-1) };
    });
  }
  async function stopLayer(ped, dict, clip) {
    const stopped = await globals.anim.stop(ped, dict, clip);
    let read;
    try { [read] = await layers(ped, [[dict, clip]]); }
    catch (e) { return { state: 'failed', stop: stopped.state, playing: null, phase: null, reason: e?.message || String(e) }; }
    const state = stopped.state !== 'verified' && stopped.state !== 'partial' ? stopped.state : read.playing ? 'failed' : 'verified';
    return { state, stop: stopped.state, playing: read.playing, phase: read.phase, ...(stopped.reason && { reason: stopped.reason }) };
  }
  // The bones in the ped's own frame, in every frame of the game: the addon reads them there (cam.trace). Asked for one at a
  // time from outside, a busy game answers so seldom that a clip of a second is over after two readings.
  async function everyFrame(ped, ms) {
    const { spatial, cam, native } = globals, names = [...new Set(['skel_pelvis', ...Object.values(PARTS).flat()])];
    const index = (await native.batch(names.map(n => ['GET_ENTITY_BONE_INDEX_BY_NAME', ped, joaat(n)]))).map(unwrap);
    const have = names.map((n, i) => [n, index[i]]).filter(([, i]) => Number.isInteger(i) && i >= 0);
    if (have[0]?.[0] !== 'skel_pelvis' || have.length < 5) return null;
    const t = await cam.trace({ seconds: ms / 1000, read: [['GET_ENTITY_COORDS', ped, false], ['GET_ENTITY_ROTATION', ped, 2], ...have.map(([, i]) => ['GET_WORLD_POSITION_OF_ENTITY_BONE', ped, i])] });
    await sleep(ms + 30);
    let r = await t.rows();
    for (let i = 0; i < 40 && r.running; i++) { await sleep(50); r = await t.rows(); }  // the game's time may run slower than ours
    const whole = r.rows.filter(row => Array.isArray(row.read) && row.read.length === have.length + 2 && row.read.every(Array.isArray));
    if (whole.length < 3) return null;
    return whole.map(row => {
      const [pos, rot, ...at] = row.read, frame = { pos, ...spatial.axesFromRotation(s?.h?.simulator ? rot : rot.map(v => v * 180 / Math.PI)) };
      return Object.fromEntries(have.map(([n], i) => [n, spatial.toLocal(frame, at[i])]));
    });
  }
  // The largest travel of each body part over ms, from the ped's bones in its own frame.
  async function motion(ped, { ms = 1200, everyMs = 50 } = {}) {
    if (!(ped instanceof Ped)) throw new GtaError('anim.motion needs a ped');
    if (!Number.isInteger(ms) || ms < 100 || ms > 30000 || !Number.isInteger(everyMs) || everyMs < 0 || everyMs > 1000)
      throw new GtaError('ms must be 100..30000 and everyMs 0..1000');
    const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const t0 = Date.now();
    let first, samples = 0, pelvis = 0;
    const travel = Object.create(null);
    const seen = await everyFrame(ped, ms).catch(() => null), how = seen ? 'every frame' : 'polled';
    for (;;) {
      let local;
      try { local = seen ? seen[samples] : (await globals.spatial.points(ped)).local; }
      catch (e) { return { state: 'failed', samples, ms: Date.now() - t0, reason: e?.message || String(e) }; }
      const root = local?.skel_pelvis;
      const have = [...new Set(Object.values(PARTS).flat())].filter(k => local?.[k]);
      if (!root || have.length < 4) return { state: 'unsupported', samples, ms: Date.now() - t0, reason: 'This rig has no readable pelvis, hand and foot bones (spatial.points lists what it has), so its motion cannot be measured' };
      const rel = Object.fromEntries(have.map(k => [k, local[k].map((v, i) => v - root[i])]));
      first ??= { rel, root };
      pelvis = Math.max(pelvis, d3(root, first.root));
      for (const k of have) if (first.rel[k]) travel[k] = Math.max(travel[k] || 0, d3(rel[k], first.rel[k]));
      samples++;
      if (seen) { if (samples < seen.length) continue; break; }
      if (Date.now() - t0 >= ms) break;
      if (everyMs) await sleep(everyMs);
    }
    const parts = Object.fromEntries(Object.entries(PARTS).map(([part, bones]) => [part, round(Math.max(0, ...bones.map(k => travel[k] || 0)))]));
    parts.pelvis = round(pelvis);
    return { state: samples >= 3 ? 'verified' : 'partial', how, samples, ms: Date.now() - t0, parts,
      bones: Object.fromEntries(Object.entries(travel).map(([k, v]) => [k, round(v)])),
      moved: Object.keys(parts).filter(k => parts[k] >= MOVED_M), ...(samples < 3 && { reason: 'Fewer than three samples: raise ms' }) };
  }
  // Did the layer do what it says? reference is the same clip on the whole body, measured the same way.
  const judge = (spec, reference, measured, custom) => {
    const out = { confirmed: null, measured: measured.parts, reference: reference.parts, stayed: [], moved: measured.moved };
    const stayed = part => measured.parts[part] <= Math.max(STILL_M, STILL_RATIO * reference.parts[part]);
    const candidates = custom ? Object.keys(reference.parts) : spec.still;
    const told = candidates.filter(part => reference.parts[part] >= MOVED_M);
    out.stayed = told.filter(stayed);
    if (custom) {
      if (!told.length) return { ...out, reason: 'The whole-body reference moved no part 0.08 m: this clip cannot show what a filter leaves out' };
      if (!out.stayed.length) return { ...out, confirmed: false, reason: 'Every part the clip moves on the whole body also moved with this filter: the game does not know the filter (an unknown name plays the whole body)' };
      return { ...out, confirmed: true };
    }
    if (!spec.still.length) {
      const drove = Object.keys(measured.parts).filter(part => measured.parts[part] >= MOVED_M);
      return drove.length ? { ...out, confirmed: true } : { ...out, reason: 'No body part travelled 0.08 m while the clip played: the pose change, if any, is too small to measure' };
    }
    const untold = spec.still.filter(part => !told.includes(part));
    const broke = told.filter(part => !stayed(part));
    if (broke.length) return { ...out, confirmed: false, reason: `The ${broke.join(' and ')} moved with the layer (${broke.map(part => measured.parts[part] + ' m').join(', ')}) as on the whole body` };
    if (spec.moves.some(part => measured.parts[part] < MOVED_M)) return { ...out, reason: `The ${spec.moves.join(' and ')} did not travel 0.08 m with the layer, so the clip may not have played on them` };
    if (untold.length) return { ...out, reason: `On the whole body this clip moves the ${untold.join(' and ')} only ${untold.map(part => reference.parts[part] + ' m').join(', ')}: it cannot show that the layer leaves ${untold.length > 1 ? 'them' : 'it'} alone. Confirm with a clip that moves ${untold.length > 1 ? 'them' : 'it'}` };
    return { ...out, confirmed: true };
  };
  async function layer(ped, dict, clip, { layer = 'full', filter, loop = false, hold = false, durationMs = 5500, blendIn = .125, blendOut = .125,
    rate, phase, flags, fields, checkMs = 250, confirm = false } = {}) {
    if (!LAYERS.includes(layer)) throw new GtaError('layer must be one of ' + LAYERS.join(', ') + ' (filter: takes any other filter name or hash)');
    if (!Number.isInteger(checkMs) || checkMs < 0 || checkMs > 5000) throw new GtaError('checkMs must be 0..5000');
    if (!loop && Number.isInteger(durationMs) && checkMs >= durationMs) throw new GtaError('checkMs must be less than durationMs');
    if (!hashOf(dict) || !hashOf(clip)) throw new GtaError('Expected a dictionary and clip name or a 32-bit hash');
    if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0 && rate <= 10)) throw new GtaError('rate must be 0..10');
    if (phase !== undefined && !(Number.isFinite(phase) && phase >= 0 && phase <= 1)) throw new GtaError('phase must be 0..1');
    if (flags !== undefined && !(Array.isArray(flags) && flags.length === 3 && flags.every(f => Number.isInteger(f) && f >= 0)))
      throw new GtaError('flags must be three non-negative integers');
    if (filter !== undefined && filter !== 0 && !hashOf(filter)) throw new GtaError('filter must be a filter name, a 32-bit hash, or 0 for the whole body');
    if (loop && hold) throw new GtaError('loop and hold exclude each other');
    const measureMs = confirm && typeof confirm === 'object' ? confirm.ms ?? 1200 : 1200;
    if (confirm && (!Number.isInteger(measureMs) || measureMs < 300 || measureMs > 10000)) throw new GtaError('confirm.ms must be 300..10000');
    const spec = LAYER[layer];
    if (spec.cut && filter !== undefined) throw new GtaError(`anim.layer: ${layer} has a filter of its own, so leave filter out`);
    if (spec.cut) ({ dict, clip } = await E.oneArm(dict, clip, layer));
    const custom = filter !== undefined;
    const used = custom ? filter : spec.filter;
    const words = flags ?? [loop ? 1 : hold ? 2 : 0, 1, 0];
    const cleanup = () => stopLayer(ped, dict, clip);
    const base = { layer, dict, clip, playing: false, phase: null, flags: words, filter: used === 0 ? 0 : '0x' + hashOf(used).toString(16).toUpperCase().padStart(8, '0'), cleanup };
    // Three waits of three seconds: a game that is busy streaming the street has been seen to need more than one.
    let load = await globals.anim.dictionary(dict, 'load');
    for (let i = 0; i < 2 && load.state === 'timed_out'; i++) load = await globals.anim.dictionary(dict, 'load');
    if (!load.value?.loaded) return { ...base, state: load.state === 'verified' ? 'failed' : load.state, reason: load.reason || 'Dictionary did not load' };
    let orders = 0;
    const start = async (f, w) => {
      const go = async () => await req('anim.play', { ped: await handleOf(ped), dict, clip, action: 'play', durationMs: loop ? 600000 : durationMs,
        blendIn, blendOut, flags: w, ...(rate !== undefined && { rate }), ...(phase !== undefined && { phase }),
        ...(f !== 0 && { filter: f }), ...(fields !== undefined && { fields }) });
      let r = await go(); orders = 1;
      // The game lets go of clips nobody plays, also between two of these orders: asking again cures that. Now and then a person
      // takes no clip at all for some seconds (3 of 40 checks on 2026-12-24, cause unknown); a second order has helped once,
      // and three were not enough three times. A clip that cannot play fails all three too.
      while (!r.value?.playing && orders < 3 && /load the dictionary|did not start/.test(r.reason ?? '')) {
        await globals.anim.dictionary(dict, 'load');
        r = await go(); orders++;
      }
      return r;
    };
    let started, effect, reference;
    try {
      if (confirm && (custom ? used !== 0 : spec.still.length > 0)) {
        // The reference: the same clip on the whole body, measured, stopped, and the ped given time to settle.
        const ref = await start(0, words);
        if (ref.value?.playing) reference = await motion(ped, { ms: measureMs });
        await stopLayer(ped, dict, clip).catch(() => {});
        await sleep(Math.max(400, Math.round((blendOut + .2) * 1000)));
        if (!reference || reference.state !== 'verified')
          effect = { confirmed: null, reason: reference?.reason || ref.reason || 'The whole-body reference did not start, so there is nothing to compare the layer with' };
      }
      started = await start(used, words);
      if (!started.value?.playing) return { ...base, state: started.state === 'verified' ? 'failed' : started.state, reason: started.reason || 'Did not start', ...(orders > 1 && { orders }), ...(effect && { effect }) };
      if (confirm && !effect) {
        const measured = await motion(ped, { ms: measureMs });
        if (measured.state !== 'verified') effect = { confirmed: null, reason: measured.reason };
        else effect = judge(spec, reference ?? { parts: { arms: 0, head: 0, legs: 0, pelvis: 0 } }, measured, custom && used !== 0);
        // The player also moves on their own: with no clip playing at all, their legs travelled 0.58 m and their pelvis 0.42 m in
        // some of the windows (measured on 2026-12-24). A filter that lets the body through does so each time the clip plays, so
        // "it moved the legs" is only said when it did so three times in a row; measured is the last time.
        let times = 1;
        while (effect.confirmed === false && times < 3) {
          await stopLayer(ped, dict, clip).catch(() => {});
          await sleep(Math.max(700, Math.round((blendOut + .2) * 1000)));
          started = await start(used, words);
          const again = started.value?.playing ? await motion(ped, { ms: measureMs }) : null;
          if (again?.state !== 'verified') break;
          effect = judge(spec, reference ?? { parts: { arms: 0, head: 0, legs: 0, pelvis: 0 } }, again, custom && used !== 0);
          times++;
        }
        if (times > 1) effect.measuredTimes = times;
      } else if (checkMs) await sleep(checkMs);
    } finally { if (load.value?.waitedMs != null) await globals.anim.dictionary(dict, 'remove'); }
    const [read] = await layers(ped, [[dict, clip]]);
    // The start was verified by the addon; a clip gone at the check most likely ended at its own length (or durationMs).
    const partial = custom ? used !== 0 : spec.still.length > 0;
    const unmeasured = partial && !confirm;
    const ended = !read.playing && !confirm;
    const state = effect?.confirmed === false ? 'failed'
      : ended || started.state === 'partial' || unmeasured || (confirm && effect?.confirmed !== true) ? 'partial' : 'verified';
    const reason = [started.state === 'partial' && started.reason, ended && 'Started, but ended before checkMs',
      unmeasured && `Playback alone cannot show that the ${custom ? 'filter' : layer + ' layer'} left the rest of the body alone: pass confirm: true to measure it`,
      effect?.confirmed !== true && effect?.reason].filter(Boolean).join('; ');
    return { ...base, state, playing: read.playing, phase: read.phase, sent: started.value, ...(orders > 1 && { orders }), ...(effect && { effect }), ...(reason && { reason }) };
  }
  return { into: { anim: { layer, layers, stopLayer, motion } } };
}

export const checks = [
  { name: 'bad layer and pairs fail cleanly', in: ['sim'], code: `
    let a = '', b = '', c = '';
    try { await anim.layer(me, "d", "c", { layer: "torso" }); } catch (e) { a = e.message; }
    try { await anim.layers(me, []); } catch (e) { b = e.message; }
    try { await anim.layer(me, "d", "c", { loop: true, hold: true }); } catch (e) { c = e.message; }
    const up = await anim.layer(me, "d", "c", { layer: "upper" });
    const read = await anim.layers(me, [["d", "c"]]).catch(e => e.message);
    const stop = await anim.stopLayer(me, "d", "c").catch(e => e.message);
    log(read, stop, up.state, up.filter);
    return /layer is/.test(a) && /pairs/.test(b) && /exclude/.test(c) && typeof up.state === "string" &&
      up.flags.join() === "0,1,0" && up.filter === "0x35B1D869" && typeof up.cleanup === "function";` },
  // One check per rig, one per claim, each with its own numbers and its own control. The clip library is dropped first and
  // read as gone where nothing else holds it, so that every run also loads it.
  ...[['male', 'cs_cal'], ['female', 'cs_mandy'], ['player', null]].map(([rig, who]) => ({
    name: `game: ${rig} rig: the upper layer leaves legs and pelvis alone, the arms layer the head too, and a filter the game does not know is caught`, in: ['game'], changes: true, code: `
    const pair = ["ambient@scenarios@stand@squats@male_a@average@stand_exit", "exit_front"];
    // Each layer on somebody of its own, all at the same time; the player is one person and does them in turn.
    const [px, py, pz] = await me.pos(), cast = ${who ? `await Promise.all([-3, -1, 1, 3].map(d => spawn.ped("${who}", { hold: true, at: [px + d * 1.2, py + 5, pz], heading: 180 })))` : '[me]'}, ped = cast[0];
    try {
      const male = await ped.$.IS_PED_MALE(); await sleep(1000);
      await anim.dictionary(pair[0], "remove"); const fresh = (await anim.dictionary(pair[0], "status")).value.loaded === false;
      const got = {};
      const ask = async (ped, [name, opts]) => {
        const r = await anim.layer(ped, ...pair, { ...opts, confirm: true }), stop = await r.cleanup(); await sleep(600);
        got[name] = { state: r.state, confirmed: r.effect?.confirmed, m: r.effect?.measured, ref: r.effect?.reference, stopped: stop.playing === false, why: r.reason, times: r.effect?.measuredTimes ?? 1, orders: r.orders ?? 1 };
      }, asks = [["full", { layer: "full" }], ["upper", { layer: "upper" }], ["arms", { layer: "arms" }], ["unknown", { filter: "auteur_no_such_filter" }]];
      if (cast.length > 1) await Promise.all(asks.map((q, i) => ask(cast[i], q))); else for (const q of asks) await ask(ped, q);
      const line = p => p ? Object.values(p).join("/") : "none";
      log("${rig}", male ? "(male)" : "(female)", "library", fresh ? "freshly loaded" : "held by the game", "| metres arms/head/legs/pelvis: full", line(got.full.m), "| upper", line(got.upper.m), "of", line(got.upper.ref), "| arms", line(got.arms.m), "of", line(got.arms.ref), "| unknown filter", line(got.unknown.m), got.unknown.state, "| measured", Object.values(got).map(g => g.times).join("/"), "times, ordered", Object.values(got).map(g => g.orders).join("/"));
      const { full, upper, arms, unknown } = got;
      ${rig === 'player' ? '' : `await expect("the ped has the ${rig} rig", male === ${rig === 'male'});`}
      await expect("the whole-body clip moves the legs and the arms " + (full.why ?? ""), full.state === "verified" && full.m.legs >= 0.08 && full.m.arms >= 0.08);
      await expect("upper: the arms move, legs and pelvis stay " + (upper.why ?? ""), upper.state === "verified" && upper.m.arms >= 0.08 && upper.m.legs < 0.5 * upper.ref.legs && upper.m.pelvis < 0.5 * upper.ref.pelvis);
      await expect("arms: the arms move, legs, pelvis and head stay " + (arms.why ?? ""), arms.state === "verified" && arms.m.arms >= 0.08 && ["legs", "pelvis", "head"].every(k => arms.m[k] < 0.5 * arms.ref[k]));
      await expect("control: with a filter the game does not know the legs move and the call says so", unknown.state === "failed" && unknown.confirmed === false && unknown.m.legs >= 0.08 && unknown.times === 3);
      await expect("every clip stopped when asked", Object.values(got).every(g => g.stopped));
      return true;
    } finally { ${who ? 'await Promise.all(cast.map(p => p.delete().catch(() => {})));' : ''} }` })),
  { name: 'game: an animal asked for a human clip on part of its body is never called done, and the same call on a person is', in: ['game'], changes: true, code: `
    const pair = ["ambient@scenarios@stand@squats@male_a@average@stand_exit", "exit_front"], made = [], got = {};
    try {
      const dog = await spawn.ped("crm_dog_shepherdgerman_m_00", { hold: true }); made.push(dog); const person = await spawn.ped("cs_mandy", { hold: true }); made.push(person);
      await sleep(1000);
      for (const [who, ped] of Object.entries({ dog, person })) {
        await anim.dictionary(pair[0], "remove");
        const human = await ped.$.IS_PED_HUMAN(), bones = await anim.motion(ped, { ms: 300 }), r = await anim.layer(ped, ...pair, { layer: "upper", confirm: true }), stop = await r.cleanup();
        got[who] = { human, bones: bones.state, state: r.state, playing: r.playing, confirmed: r.effect?.confirmed ?? null, why: r.reason ?? null, orders: r.orders ?? 1, stopped: stop.playing === false };
      }
      log("animal", got.dog, "| person", got.person);
      await expect("the one is an animal, the other a person", got.dog.human === false && got.person.human === true);
      await expect("the animal's answer is not verified, confirms nothing and says why", got.dog.state !== "verified" && got.dog.confirmed !== true && typeof got.dog.why === "string" && got.dog.why.length > 20);
      await expect("control: the person's is verified", got.person.state === "verified" && got.person.confirmed === true);
      await expect("nothing is left playing on either", got.dog.stopped && got.person.stopped);
      return true;
    } finally { for (const e of made) await e.delete().catch(() => {}); }` },
  // The speed is read in the game's own time: phase and game timer of one frame against those of a later one, so neither a
  // slow frame nor the time a request takes counts.
  { name: 'game: rate is the speed a clip runs at: half, double and standing still against the plain one', in: ['game'], changes: true, code: `
    const g = ["0xF72F8FF5", "var04"]; const ped = await spawn.ped("cs_mandy", { hold: true });
    try {
      await sleep(800); await anim.dictionary(g[0], "remove"); const fresh = (await anim.dictionary(g[0], "status")).value.loaded === false;
      const speed = async rate => {
        const r = await anim.layer(ped, ...g, { rate, checkMs: 0 }), seen = [];
        for (let i = 0; i < 60 && (seen.length < 2 || seen.at(-1).gameMs - seen[0].gameMs < 450); i++) { const [a] = await anim.layers(ped, [g]); if (a.playing) seen.push(a); await sleep(25); }
        const stop = await r.cleanup(); await sleep(400); const a = seen[0], b = seen.at(-1);
        return { perS: seen.length > 1 ? +((b.phase - a.phase) / (b.gameMs - a.gameMs) * 1000).toFixed(4) : null, from: a?.phase, to: b?.phase, ms: b?.gameMs - a?.gameMs, orders: r.orders ?? 1, state: r.state, why: seen.length ? null : r.reason, stopped: stop.playing === false };
      };
      const stood = await ped.pos(), got = {}; for (const rate of [1, 0.5, 2, 0]) got[rate] = await speed(rate);
      // A clip that was gone at once: was the person pushed, by a car for one?
      const moved = +(await ped.distance(stood)).toFixed(2);
      const of = rate => +(got[rate].perS / got[1].perS).toFixed(3);
      log("library", fresh ? "freshly loaded" : "held by the game", "| phase per second at 1:", got[1].perS, "| against it: half", of(0.5), "double", of(2), "nought", of(0), "| they were moved", moved, "m |", got);
      await expect("the clip runs", got[1].perS > 0.05);
      await expect("rate 0.5 runs at half that speed, 2 at double, within a tenth", Math.abs(of(0.5) - 0.5) < 0.05 && Math.abs(of(2) - 2) < 0.2);
      await expect("control: at rate 0 the clip plays and its phase stands still", Math.abs(of(0)) < 0.02);
      await expect("each stopped when asked", Object.values(got).every(x => x.stopped));
      return true;
    } finally { await ped.delete(); }` },
  { name: 'game: phase is where a clip starts: 0, a quarter, half and three quarters, read back in its first frames', in: ['game'], changes: true, code: `
    const g = ["0xF72F8FF5", "var04"]; const ped = await spawn.ped("cs_cal", { hold: true });
    try {
      await sleep(800); await anim.dictionary(g[0], "remove"); const fresh = (await anim.dictionary(g[0], "status")).value.loaded === false, got = [];
      // At rate 0 the clip stays where it starts, so what is read is the start itself and not the start and some time after it.
      for (const [phase, rate] of [[0, 0], [0.25, 0], [0.5, 0], [0.75, 0], [0.5, 1]]) {
        const r = await anim.layer(ped, ...g, { phase, rate, checkMs: 120 }), [a] = await anim.layers(ped, [g]); await r.cleanup(); await sleep(350);
        got.push({ asked: phase, rate, read: a.phase, orders: r.orders ?? 1, why: a.playing ? null : r.reason });
      }
      log("library", fresh ? "freshly loaded" : "held by the game", "|", got.map(x => x.asked + " at rate " + x.rate + " -> " + x.read + (x.orders > 1 ? " (order " + x.orders + ")" : "") + (x.why ? " " + x.why : "")).join(", "));
      await expect("each start is read back within 0.02", got.slice(0, 4).every(x => x.read !== null && Math.abs(x.read - x.asked) < 0.02));
      await expect("control: a clip that runs has gone on from its start", got[4].read > 0.5 + 0.005);
      return true;
    } finally { await ped.delete(); }` },
  { name: 'game: a driver with the engine on waves with one hand, the other stays on the wheel, and the hand comes back', in: ['game'], changes: true, timeoutS: 60, code: `
    const car = await spawn.vehicle("tailgater", { inside: false, at: await me.spot({ ahead: 8 }) }), d = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"), out = {};
    const hands = async () => { const l = (await spatial.points(d, ["skel_l_hand", "skel_r_hand", "skel_pelvis"])).local; return ["skel_l_hand", "skel_r_hand"].map(k => l[k].map((v, i) => v - l.skel_pelvis[i])); };
    const cm = (a, b) => a.map((p, h) => Math.round(100 * Math.hypot(...p.map((v, i) => v - b[h][i]))));
    try {
      await car.put(d, "driver"); await native.SET_VEHICLE_ENGINE_ON(car, true, true, false); await sleep(7000); // A parked driver drops the right hand to the lap by themselves within that time.
      const w = await anim.load({ seconds: 3, bones: { rightUpperArm: [0, -80, 0], leftUpperArm: [0, -80, 0] } }, { as: "auteur_check_wave" });
      for (const [i, layer] of ["leftArm", "rightArm"].entries()) {
        const rest = await hands(), r = await anim.layer(d, w.dict, w.clip, { layer, durationMs: 2500 }); await sleep(900);
        const up = cm(await hands(), rest); log(layer, up); await r.cleanup(); await sleep(1500); const back = cm(await hands(), rest); log(layer, "after", back);
        out[layer] = { up, back }; await expect(layer + " waves and the other hand stays", up[i] > 25 && up[1 - i] < 12); await expect(layer + ": the hand that waved is back after", back[i] < 8);
      }
      log(out); return true;
    } finally { await anim.unload({ all: true }).catch(() => {}); await d.delete(); await car.delete(); }` },
  { name: 'game: stopLayer ends a clip on one person, and the same clip on another goes on', in: ['game'], changes: true, code: `
    const pair = ["0xF72F8FF5", "var04"]; const made = [];
    try {
      // Two people play the same looped clip; it is stopped on one of them. The other is the control. It has to be a clip that
      // goes on: many end after one pass, loop or not, and then the other stops by itself.
      const a = await spawn.ped("cs_mandy", { hold: true }), b = await spawn.ped("cs_mandy", { hold: true }); made.push(a, b); await sleep(800); await anim.dictionary(pair[0], "remove");
      const stood = [await a.pos(), await b.pos()], began = [];
      for (const e of [a, b]) { const r = await anim.layer(e, ...pair, { layer: "upper", loop: true, checkMs: 0 }); began.push([r.playing, r.orders ?? 1]); }
      await sleep(500); const read = async e => (await anim.layers(e, [pair]))[0], before = [await read(a), await read(b)];
      const stop = await anim.stopLayer(a, ...pair); await sleep(700);
      const after = [await read(a), await read(b)], [ma, mb] = await Promise.all([anim.motion(a, { ms: 1500 }), anim.motion(b, { ms: 1500 })]);
      const again = await anim.stopLayer(b, ...pair);
      log("began", began, "moved", +(await a.distance(stood[0])).toFixed(2), +(await b.distance(stood[1])).toFixed(2), "m | before", before.map(x => [x.playing, x.phase]), "| stop", stop.state, "| after", after.map(x => [x.playing, x.phase]), "| arms move", ma.parts?.arms, "m on the stopped one,", mb.parts?.arms, "m on the other");
      await expect("both played before", before.every(x => x.playing && x.phase !== null));
      await expect("the stopped one no longer plays and has no phase", stop.state === "verified" && !after[0].playing && after[0].phase === null);
      await expect("control: the other still plays", after[1].playing);
      await expect("the stopped one's arms are at rest while the other's still move", ma.parts.arms < 0.5 * mb.parts.arms && mb.parts.arms >= 0.08);
      await expect("the other stops too when asked", again.state === "verified");
      return true;
    } finally { for (const e of made) await e.delete().catch(() => {}); }` },
];
