// Animation layers on one ped: start a clip on a named layer, read back every requested clip (playing, phase) and stop
// one layer. This build has no TASK_PLAY_ANIM; clips start through the addon's PLAY_ENTITY_SCRIPTED_ANIM params block
// (type_01666BEF06C0E884), which takes three flag words, rate and phase. Readback uses IS_ENTITY_PLAYING_ANIM and
// GET_ENTITY_ANIM_CURRENT_TIME (dictionary and clip as 32-bit hashes).
// Layer bits: evidence from this build's decompiled scripts (mcp/knowledge/data/scripts-1794606036, searched 2026-12-16).
// The three words are args.f_38 / f_40 / f_48 (headerdata.cs func_173E7A sets them from separate parameters). Every
// literal use found:
//   f_38 (word 0): 0 (14 calls in one script), 1 (idle_e 0xFB6941C8, var04 0x774BF99E/0x05DFEEA1, dog sniff coastguardraid,
//                  tenebraeluxaftermath), 2 (tenebraeluxaftermath), 5 (nieauthored), 7 and 0x200000807
//   f_40 (word 1): 1 (idle_e, shared), 0x20009 (player "var04" gestures, dict 0xF72F8FF5), 0x44848
//   f_48 (word 2): 0, 32768 (idle_e, var04), 33280 = 32768|512 (player var04)
// No script ORs 16 (GTA V AF_UPPERBODY), 32 (AF_SECONDARY) or 256 (AF_ADDITIVE) into word 0, and no clip in these
// calls is labelled upper-body, so the mapping below stays the GTA V guess and is NOT confirmed for this build. The player
// gesture set [1, 0x20009, 32768|512] is the only candidate for a partial-body set (unconfirmed; pass it via flags).
// A non-full layer therefore reports at best "partial". flags: [a, b, c] overrides the words raw.
import { joaat } from '../../natives.mjs';
const LAYERS = ['full', 'upper', 'secondary', 'additive'];
const LAYER_BITS = { full: 0, upper: 16 | 32, secondary: 32, additive: 256 };
const BASE_FLAGS = [1, 1, 32768];
const hashOf = x => {
  if (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 0xffffffff) return x >>> 0;
  if (typeof x !== 'string' || !x.trim()) return null;
  if (/^0x/i.test(x)) return /^0x[\da-f]{1,8}$/i.test(x) ? Number(x) >>> 0 : null;
  return joaat(x);
};
const unwrap = x => x && typeof x === 'object' && 'value' in x ? x.value : x;

export const api = [{
  name: 'anim.layer',
  sig: 'await anim.layer(ped, dict, clip, { layer = "full", loop = false, durationMs = 5500, blendIn = 0.125, blendOut = 0.125, rate, phase, flags, checkMs = 250 } = {})',
  returns: '{ state, layer, dict, clip, playing, phase, flags, reason?, cleanup() }',
  tags: ['animation', 'layer', 'upper body', 'secondary', 'additive', 'phase', 'blend', 'clip', 'rig'],
  summary: 'Play a clip on a layer through PLAY_ENTITY_SCRIPTED_ANIM and read back whether that exact pair plays and its phase (0..1) after checkMs. layer full, upper (bits 16|32), secondary (32) or additive (256) is OR-ed into the first of the three flag words [1, 1, 32768] (GTA V AF_* values, not found in this build\'s scripts, so a non-full layer reports partial); flags: [a, b, c] sets them raw. rate (0..10) and start phase (0..1) go into the params block at start (no setter natives exist in this build, so they cannot change a running clip). loop plays for 600000 ms. Always call cleanup() or anim.stopLayer.',
  example: 'const r = await anim.layer(me, "gameplay@sports@pool@proto@outro", "outro_fwd_0"); await r.cleanup(); return r',
}, {
  name: 'anim.layers',
  sig: 'await anim.layers(ped, [[dict, clip], ...])',
  returns: '[{ dict, clip, playing, phase }]',
  tags: ['animation', 'layer', 'readback', 'phase', 'playing', 'clip'],
  summary: 'Read in one frame which of the given clips play on the ped and at what phase (IS_ENTITY_PLAYING_ANIM, GET_ENTITY_ANIM_CURRENT_TIME). The game cannot list unknown clips, so name the pairs to ask about.',
  example: 'return await anim.layers(me, [["gameplay@sports@pool@proto@outro", "outro_fwd_0"]])',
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
  async function layer(ped, dict, clip, { layer = 'full', loop = false, durationMs = 5500, blendIn = .125, blendOut = .125,
    rate, phase, flags, checkMs = 250 } = {}) {
    if (!LAYERS.includes(layer)) throw new GtaError('layer must be one of ' + LAYERS.join(', '));
    if (!Number.isInteger(checkMs) || checkMs < 0 || checkMs > 5000) throw new GtaError('checkMs must be 0..5000');
    if (!loop && Number.isInteger(durationMs) && checkMs >= durationMs) throw new GtaError('checkMs must be less than durationMs');
    if (!hashOf(dict) || !hashOf(clip)) throw new GtaError('Expected a dictionary and clip name or a 32-bit hash');
    if (rate !== undefined && !(Number.isFinite(rate) && rate >= 0 && rate <= 10)) throw new GtaError('rate must be 0..10');
    if (phase !== undefined && !(Number.isFinite(phase) && phase >= 0 && phase <= 1)) throw new GtaError('phase must be 0..1');
    if (flags !== undefined && !(Array.isArray(flags) && flags.length === 3 && flags.every(f => Number.isInteger(f) && f >= 0)))
      throw new GtaError('flags must be three non-negative integers');
    const words = flags ?? [BASE_FLAGS[0] | LAYER_BITS[layer], BASE_FLAGS[1], BASE_FLAGS[2]];
    const cleanup = () => stopLayer(ped, dict, clip);
    const base = { layer, dict, clip, playing: false, phase: null, flags: words, cleanup };
    const load = await globals.anim.dictionary(dict, 'load');
    if (!load.value?.loaded) return { ...base, state: load.state === 'verified' ? 'failed' : load.state, reason: load.reason || 'Dictionary did not load' };
    let start;
    try {
      start = await req('anim.play', { ped: await handleOf(ped), dict, clip, action: 'play', durationMs: loop ? 600000 : durationMs,
        blendIn, blendOut, flags: words, ...(rate !== undefined && { rate }), ...(phase !== undefined && { phase }) });
    } finally { if (load.value?.waitedMs != null) await globals.anim.dictionary(dict, 'remove'); }
    if (!start.value?.playing) return { ...base, state: start.state === 'verified' ? 'failed' : start.state, reason: start.reason || 'Did not start' };
    if (checkMs) await sleep(checkMs);
    const [read] = await layers(ped, [[dict, clip]]);
    // The start was verified by the addon; a clip gone at the check most likely ended at its own length (or durationMs).
    const guessed = layer !== 'full';
    const state = !read.playing || start.state === 'partial' || guessed ? 'partial' : 'verified';
    const reason = [start.state === 'partial' && start.reason, !read.playing && 'Started, but ended before checkMs',
      guessed && 'the ' + layer + ' layer is unverified because playback alone cannot confirm which bones moved']
      .filter(Boolean).join('; ');
    return { ...base, state, playing: read.playing, phase: read.phase, sent: start.value, ...(reason && { reason }) };
  }
  return { into: { anim: { layer, layers, stopLayer } } };
}

export const checks = [
  { name: 'bad layer and pairs fail cleanly', in: ['sim'], code: `
    let a = '', b = '';
    try { await anim.layer(me, "d", "c", { layer: "torso" }); } catch (e) { a = e.message; }
    try { await anim.layers(me, []); } catch (e) { b = e.message; }
    const up = await anim.layer(me, "d", "c", { layer: "upper" });
    const read = await anim.layers(me, [["d", "c"]]).catch(e => e.message);
    const stop = await anim.stopLayer(me, "d", "c").catch(e => e.message);
    log(read, stop);
    return /layer must be/.test(a) && /pairs/.test(b) && typeof up.state === "string" && up.flags[0] === 49 && typeof up.cleanup === "function";` },
  { name: 'clip plays with phase readback per rig (male, female, player, animal)', in: ['game'], changes: true, code: `
    const d = "gameplay@sports@pool@proto@outro", c = "outro_fwd_0", rigs = { player: me };
    for (const p of await world.peds({ radius: 40 })) {
      if (await p.$.GET_IS_ANIMAL()) { rigs.animal ??= p; continue; }
      const male = await p.$.IS_PED_MALE();
      if (male) rigs.male ??= p; else rigs.female ??= p;
    }
    const out = {};
    for (const [rig, ped] of Object.entries(rigs)) {
      const r = await anim.layer(ped, d, c);
      const stop = await r.cleanup();
      out[rig] = { state: r.state, playing: r.playing, phase: r.phase, stopped: !stop.playing };
    }
    log(out);
    // Observed 2026-12-16: male and female NPCs verified (phase 0..0.1 at 250 ms); the player verified at 0 ms but its
    // clip had ended by 250 ms; an animal (non-human rig) did not start this human clip.
    return ["male", "female"].some(k => out[k]?.state === "verified" && out[k].phase >= 0) && Object.values(out).every(r => r.stopped);` },
];
