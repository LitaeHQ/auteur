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
};
const LAYERS = Object.keys(LAYER);
// Body parts as the bones spatial.points reads, each measured relative to the pelvis (the pelvis against the ped).
const PARTS = {
  arms: ['skel_l_hand', 'skel_r_hand', 'skel_l_upperarm', 'skel_r_upperarm'],
  head: ['skel_head'],
  legs: ['skel_l_foot', 'skel_r_foot', 'skel_l_calf', 'skel_r_calf'],
};
// A part "moved" from 0.08 m of travel; it "stayed" when it travelled at most 0.04 m, or under 30% of what the
// whole-body reference moved it. Idle breathing reads 0.00-0.02 m.
const MOVED_M = 0.08, STILL_M = 0.04, STILL_RATIO = 0.3;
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
  sig: 'await anim.layer(ped, dict, clip, { layer = "full" | "upper" | "arms", filter?, loop = false, hold = false, durationMs = 5500, blendIn = 0.125, blendOut = 0.125, rate, phase, flags, fields, checkMs = 250, confirm = false | true | { ms = 1200 } } = {})',
  returns: '{ state, layer, dict, clip, playing, phase, flags, filter, effect?: { confirmed: true | false | null, measured, reference, stayed, moved, reason? }, reason?, cleanup() }',
  tags: ['animation', 'layer', 'upper body', 'partial body', 'arms', 'filter', 'bone mask', 'phase', 'rate', 'blend', 'clip', 'rig'],
  summary: 'Play a clip on the whole body or on part of it and read back that the pair plays and its phase (0..1) after checkMs. layer: "full" drives every bone; "upper" (Hash("Upperbody_filter"), as the game\'s scripts pass it) drives arms, spine and head while legs and pelvis stay with the ped\'s own motion; "arms" (the filter 0x52768EF6 of the game\'s club scripts) drives the arms only. filter: a name or hash overrides the layer\'s filter; a name the game does not know silently plays the whole body, so a custom filter is only "verified" with confirm. confirm: true first plays the clip on the whole body as a reference, then on the layer, measures how far each body part travelled both times (anim.motion) and judges the layer: effect.confirmed true (the parts the layer should leave alone stayed and the arms moved), false (they moved: state "failed"), or null with the reason when it cannot be told, for example when the clip itself does not move the legs, the rig has no readable bones, or the clip ended first (state "partial"). Without confirm a partial layer answers "partial": playback alone cannot say which bones moved. loop repeats the clip until durationMs, hold keeps its last frame; rate (0..10) scales playback and phase (0..1) is where it starts, both visible in the phase read back. flags: [a, b, c] sets the three flag words raw and fields: [{ offset, f32 | u32 | u8 }] any other field of the parameter block (0x10..0x8F) for what has no name yet. cleanup() stops the clip.',
  example: 'const r = await anim.layer(me, "ambient@scenarios@stand@squats@male_a@average@stand_exit", "exit_front", { layer: "upper", confirm: true }); await r.cleanup(); return [r.state, r.effect]',
}, {
  name: 'anim.layers',
  sig: 'await anim.layers(ped, [[dict, clip], ...])',
  returns: '[{ dict, clip, playing, phase }]',
  tags: ['animation', 'layer', 'readback', 'phase', 'playing', 'clip'],
  summary: 'Read in one frame which of the given clips play on the ped and at what phase (IS_ENTITY_PLAYING_ANIM, GET_ENTITY_ANIM_CURRENT_TIME). The game cannot list unknown clips, so name the pairs to ask about.',
  example: 'return await anim.layers(me, [["gameplay@sports@pool@proto@outro", "outro_fwd_0"]])',
}, {
  name: 'anim.motion',
  sig: 'await anim.motion(ped, { ms = 1200, everyMs = 50 } = {})',
  returns: '{ state, samples, ms, parts: { arms, head, legs, pelvis }, bones: { name: metres }, moved: [part], reason? }',
  tags: ['animation', 'motion', 'bones', 'measure', 'moved', 'performing', 'pose', 'verify', 'partial body'],
  summary: 'Measure which parts of a ped\'s body move over ms: its bone positions are read every everyMs and each part\'s largest travel is reported in metres: arms, head and legs relative to the pelvis (so walking or being carried does not count as a pose change) and the pelvis against the ped itself. moved lists the parts that travelled 0.08 m or more; a ped standing idle reads 0.00-0.02. Use it to tell whether an actor is really performing, and which part of it: a clip can report "playing" while the ped\'s own motion still owns its legs. A rig without these bones (most animals) answers state "unsupported" with the reason.',
  example: 'return await anim.motion(me, { ms: 800 })',
}, {
  name: 'anim.stopLayer',
  sig: 'await anim.stopLayer(ped, dict, clip)',
  returns: '{ state, playing, phase }',
  tags: ['animation', 'layer', 'stop', 'cleanup', 'clip'],
  summary: 'Stop one clip (STOP_ENTITY_ANIM through anim.stop) and read back that it no longer plays.',
  example: 'return await anim.stopLayer(me, "gameplay@sports@pool@proto@outro", "outro_fwd_0")',
}];

export function install({ globals, req, handleOf, Ped, GtaError, sleep }) {
  async function layers(ped, pairs) {
    if (!(ped instanceof Ped) || !Array.isArray(pairs) || !pairs.length || !pairs.every(p => Array.isArray(p) && p.length === 2))
      throw new GtaError('Expected a ped and a list of [dict, clip] pairs');
    const hashes = pairs.map(([d, c]) => [hashOf(d), hashOf(c)]);
    if (hashes.some(([d, c]) => !d || !c)) throw new GtaError('Each pair needs a dictionary and clip name or a 32-bit hash (0x + 1..8 hex digits)');
    const calls = hashes.flatMap(([d, c]) => [['IS_ENTITY_PLAYING_ANIM', ped, d, c, 1], ['GET_ENTITY_ANIM_CURRENT_TIME', ped, d, c]]);
    const r = (await globals.native.batch(calls)).map(unwrap);
    return pairs.map(([dict, clip], i) => {
      const playing = r[2 * i] === true || r[2 * i] === 1;
      return { dict, clip, playing, phase: playing && Number.isFinite(r[2 * i + 1]) ? Math.round(r[2 * i + 1] * 1000) / 1000 : null };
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
  // The largest travel of each body part over ms, from the ped's bones in its own frame.
  async function motion(ped, { ms = 1200, everyMs = 50 } = {}) {
    if (!(ped instanceof Ped)) throw new GtaError('anim.motion needs a ped');
    if (!Number.isInteger(ms) || ms < 100 || ms > 30000 || !Number.isInteger(everyMs) || everyMs < 0 || everyMs > 1000)
      throw new GtaError('ms must be 100..30000 and everyMs 0..1000');
    const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const t0 = Date.now();
    let first, samples = 0, pelvis = 0;
    const travel = Object.create(null);
    for (;;) {
      let local;
      try { local = (await globals.spatial.points(ped)).local; }
      catch (e) { return { state: 'failed', samples, ms: Date.now() - t0, reason: e?.message || String(e) }; }
      const root = local?.skel_pelvis;
      const have = Object.values(PARTS).flat().filter(k => local?.[k]);
      if (!root || have.length < 4) return { state: 'unsupported', samples, ms: Date.now() - t0, reason: 'This rig has no readable pelvis, hand and foot bones (spatial.points lists what it has), so its motion cannot be measured' };
      const rel = Object.fromEntries(have.map(k => [k, local[k].map((v, i) => v - root[i])]));
      first ??= { rel, root };
      pelvis = Math.max(pelvis, d3(root, first.root));
      for (const k of have) if (first.rel[k]) travel[k] = Math.max(travel[k] || 0, d3(rel[k], first.rel[k]));
      samples++;
      if (Date.now() - t0 >= ms) break;
      if (everyMs) await sleep(everyMs);
    }
    const parts = Object.fromEntries(Object.entries(PARTS).map(([part, bones]) => [part, round(Math.max(0, ...bones.map(k => travel[k] || 0)))]));
    parts.pelvis = round(pelvis);
    return { state: samples >= 3 ? 'verified' : 'partial', samples, ms: Date.now() - t0, parts,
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
    const custom = filter !== undefined;
    const used = custom ? filter : spec.filter;
    const words = flags ?? [loop ? 1 : hold ? 2 : 0, 1, 0];
    const cleanup = () => stopLayer(ped, dict, clip);
    const base = { layer, dict, clip, playing: false, phase: null, flags: words, filter: used === 0 ? 0 : '0x' + hashOf(used).toString(16).toUpperCase().padStart(8, '0'), cleanup };
    const load = await globals.anim.dictionary(dict, 'load');
    if (!load.value?.loaded) return { ...base, state: load.state === 'verified' ? 'failed' : load.state, reason: load.reason || 'Dictionary did not load' };
    const start = async (f, w) => await req('anim.play', { ped: await handleOf(ped), dict, clip, action: 'play', durationMs: loop ? 600000 : durationMs,
      blendIn, blendOut, flags: w, ...(rate !== undefined && { rate }), ...(phase !== undefined && { phase }),
      ...(f !== 0 && { filter: f }), ...(fields !== undefined && { fields }) });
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
      if (!started.value?.playing) return { ...base, state: started.state === 'verified' ? 'failed' : started.state, reason: started.reason || 'Did not start', ...(effect && { effect }) };
      if (confirm && !effect) {
        const measured = await motion(ped, { ms: measureMs });
        if (measured.state !== 'verified') effect = { confirmed: null, reason: measured.reason };
        else effect = judge(spec, reference ?? { parts: { arms: 0, head: 0, legs: 0, pelvis: 0 } }, measured, custom && used !== 0);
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
    return { ...base, state, playing: read.playing, phase: read.phase, sent: started.value, ...(effect && { effect }), ...(reason && { reason }) };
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
    return /layer must be/.test(a) && /pairs/.test(b) && /exclude/.test(c) && typeof up.state === "string" &&
      up.flags.join() === "0,1,0" && up.filter === "0x35B1D869" && typeof up.cleanup === "function";` },
  // Each rig plays a clip that moves the whole body (a squat exit). The whole-body layer must move the legs; the upper
  // and arms layers must leave legs and pelvis where the ped's own motion has them while the arms follow the clip,
  // judged against a whole-body reference on the same ped; a filter name the game does not know must be reported as
  // not applied; rate and start phase must show in the phase read back. An animal has no such bones: it must say so.
  { name: 'whole-body, upper-body and arms layers are confirmed by measured bone motion per rig (male, female, player, animal)', in: ['game'], changes: true, code: `
    const d = "ambient@scenarios@stand@squats@male_a@average@stand_exit", c = "exit_front";
    const made = [], rigs = { player: me }, out = {};
    try {
      const female = await spawn.ped("cs_mandy"); made.push(female); rigs.female = female;
      const male = await spawn.ped("cs_cal"); made.push(male); rigs.male = male;
      out.sex = { female: await female.$.IS_PED_MALE(), male: await male.$.IS_PED_MALE() };
      const animal = (await world.peds(60, { human: false }))[0];
      if (animal) rigs.animal = animal;
      await sleep(1200);
      for (const [rig, ped] of Object.entries(rigs)) {
        const row = out[rig] = {};
        if (rig === "animal") {
          const m = await anim.motion(ped, { ms: 300 });
          const r = await anim.layer(ped, d, c, { layer: "upper", confirm: { ms: 600 } });
          await r.cleanup();
          row.motion = m.state; row.state = r.state; row.reason = r.reason; row.confirmed = r.effect?.confirmed ?? null;
          continue;
        }
        for (const layer of ["full", "upper", "arms"]) {
          const r = await anim.layer(ped, d, c, { layer, confirm: true });
          const stop = await r.cleanup();
          row[layer] = { state: r.state, confirmed: r.effect?.confirmed, parts: r.effect?.measured, ref: r.effect?.reference, stopped: !stop.playing, reason: r.reason };
          await sleep(700);
        }
        const unknown = await anim.layer(ped, d, c, { filter: "auteur_no_such_filter", confirm: true });
        await unknown.cleanup(); await sleep(700);
        row.unknown = { state: unknown.state, confirmed: unknown.effect?.confirmed };
      }
      // Rate and start phase, on the spawned ped: half rate advances about half as far, phase 0.5 starts past the middle.
      const g = ["0xF72F8FF5", "var04"], step = async opts => {
        const r = await anim.layer(female, ...g, { checkMs: 0, ...opts });
        const [a] = await anim.layers(female, [g]); await sleep(600); const [b] = await anim.layers(female, [g]);
        await r.cleanup(); await sleep(400);
        return [a.phase, b.phase];
      };
      const one = await step({}), half = await step({ rate: .5 }), mid = await step({ phase: .5 });
      out.rate = { one, half, mid };
      log(out);
      const human = k => out[k] && out[k].full.state === "verified" && out[k].full.parts.legs >= .08 &&
        out[k].upper.state === "verified" && out[k].upper.confirmed === true && out[k].upper.parts.legs < .3 * out[k].upper.ref.legs &&
        out[k].upper.ref.legs >= .08 && out[k].upper.parts.arms >= .08 && out[k].arms.parts.head < .3 * out[k].arms.ref.head &&
        out[k].arms.state === "verified" && out[k].arms.confirmed === true &&
        out[k].unknown.confirmed === false && out[k].unknown.state === "failed" &&
        ["full", "upper", "arms"].every(l => out[k][l].stopped);
      const rateOk = one[1] - one[0] > 0 && (half[1] - half[0]) < .7 * (one[1] - one[0]) && (half[1] - half[0]) > .3 * (one[1] - one[0]) && mid[0] >= .5;
      const animalOk = !out.animal || (out.animal.state !== "verified" && out.animal.confirmed !== true && typeof out.animal.reason === "string");
      return out.sex.female === false && out.sex.male === true && human("female") && human("player") && human("male") && rateOk && animalOk;
    } finally { for (const p of made) await p.delete().catch(() => {}); }` },
];
