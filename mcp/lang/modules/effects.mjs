// The game's particle effects by a word or by name: smoke, sparks, steam, fireworks, falling banknotes, a portal.
//
// The addon starts, times and removes them (addon/src/engine/effects.cpp); the names come out of the game's own files
// (mcp/knowledge/effects.mjs). They are pictures in the air: nothing burns, breaks or is hurt. For what does, there is
// world.fire and world.explode.
import { effectOf, effects, findEffects, EFFECT_WORDS } from '../../knowledge/effects.mjs';
import { nearestOf } from '../options.mjs';
import { joaat } from '../../natives.mjs';
import { oneOrAll, noLostOptions } from '../given.mjs';
import { parseColour } from './materials.mjs';

const WORDS = Object.keys(EFFECT_WORDS);
export const api = [
  { name: 'fx.play',
    knows: [{ name: "thin effects vanish at dusk",
      say: 'Thin effects need light behind the eye of the camera: falling banknotes are small by day and not to be seen at dusk.' }],
    sig: 'fx.play(effect, { at, on: entity, bone, offset, scale = 1, seconds = 6, every, colour, alpha, rot } = {})', in: ['game'], required: ['state'], changes: 'the air, until the effect is over',
    returns: '{ fx, effect, kind: "lasting" | "burst", at | entity, seconds, playing, state }',
    tags: ['effect', 'effects', 'particles', 'particle effect', 'ptfx', 'vfx', 'special effects', 'fx', 'smoke', 'sparks', 'steam', 'fog machine', 'fireworks', 'confetti', 'money rain', 'make it rain money', 'dust', 'splash', 'blood splatter', 'portal', 'magic', 'explosion without damage', 'embers', 'snow', 'leaves', 'butterflies', 'fireflies', 'smoking', 'flames'],
    summary: 'Play one of the game\'s 2,800 particle effects in the air: they are only pictures, nothing burns or is hurt (for that: world.fire, world.explode). effect: a word (' + WORDS.filter(w => !/ /.test(w)).join(', ') + ', "black smoke", "poison gas", "fog machine", "firework fountain", "cash burst", "big explosion"...), or a name from fx.list. at: a point or entity (4 m ahead of the player); or on: an entity it stays with, at a bone ("Head") or offset [right, forward, up]. It plays for seconds, then ends (seconds: 0 goes on until fx.stop). A "burst" is over by itself: it comes again every so often until seconds are over (every: 1; once with seconds: 0), and the game does not say whether it was made, so its state is "dispatched": look with shot(). colour tints some of them.',
    example: 'const p = await me.pos(); return await fx.play("fireworks", { at: [p[0], p[1] + 25, p[2]], seconds: 8 })' },
  { name: 'fx.stop', sig: 'fx.stop(fx | "all", { now = false } = {})  |  fx.playing()', in: ['game'], returns: '{ stopped, over?, state } | [{ fx, effect, kind, at | entity, forS, seconds, playing }]', tags: ['stop the smoke', 'end the effect', 'effects', 'particles', 'which effects'],
    summary: 'End one effect (the answer of fx.play, or its number), or all of them ("all", or no argument). What is in the air fades out in its own time; now: true takes that away at once too. over: true says it had ended by itself. fx.playing() lists what is on.', example: 'const f = await fx.play("smoke", { seconds: 0 }); await sleep(3000); return await fx.stop(f)' },
  { name: 'fx.list', sig: 'fx.list(words?, { max = 30 } = {})', in: ['game', 'offline'], returns: '[{ effect: "asset/name", kind?, word? }]', tags: ['which effects are there', 'find an effect', 'particles', 'ptfx names', 'effect names'],
    summary: 'The game\'s particle effects whose names hold the words ("steam", "blood drip", "engine fire"); without words, what fx.play knows by a plain word. Any name works in fx.play.', example: 'return fx.list("water splash")' },
];

export function install(ctx) {
  const { op, me, Entity, GtaError, point, handleOf } = ctx;
  const hex = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
  async function play(effect, { at, on, bone, offset, scale = 1, seconds, every, colour, alpha, rot } = {}) {
    if (typeof effect !== 'string' || !effect.trim()) throw new GtaError(`fx.play: the effect is a word (${WORDS.slice(0, 12).join(', ')}...) or a name from fx.list("words").`);
    const e = effectOf(effect);
    if (!e) {
      const near = findEffects(effect, { max: 3 }).map(x => x.name);
      throw new GtaError(`fx.play: no effect fits "${effect}".${nearestOf(effect, WORDS)} ${near.length ? `Close: ${near.join(', ')}.` : ''} Words it knows: ${WORDS.join(', ')}. More: fx.list("words").${effects().length ? '' : ' The names are not on this computer yet: node tools/data/extract-assets.mjs effects.'}`);
    }
    noLostOptions(arguments[1], ['at', 'on'], 'fx.play', GtaError);
    if (on === undefined && (bone !== undefined || offset !== undefined)) throw new GtaError(`fx.play: ${bone !== undefined ? 'bone' : 'offset'} goes with on: the entity it belongs to.`);
    if (at !== undefined && on !== undefined) throw new GtaError('fx.play: give at (it stays there) or on (it goes with the entity), not both.');
    if (seconds !== undefined && !(seconds >= 0 && seconds <= 3600)) throw new GtaError('fx.play: seconds is 0 to 3600 (0: until fx.stop).');
    if (!(scale > 0 && scale <= 50)) throw new GtaError('fx.play: scale is more than 0, at most 50.');
    const known = effects().find(x => x.asset === e.asset && x.name === e.name)?.kind;
    const body = { asset: hex(joaat(e.asset)), effect: hex(joaat(e.name)), name: e.name, scale };
    if (on !== undefined) {
      const thing = on instanceof Entity ? on : ctx.entity(on);
      body.entity = await handleOf(thing);
      if (offset !== undefined) body.offset = offset;
      if (bone !== undefined) { body.bone = typeof bone === 'number' ? bone : (await thing.bone(bone)).index; if (!(body.bone >= 0)) throw new GtaError(`fx.play: that entity has no bone "${bone}": entity.bones() lists them.`); }
    } else if (at === undefined) {
      const p = await me.pos(), h = (await me.heading()) * Math.PI / 180, q = [p[0] - 4 * Math.sin(h), p[1] + 4 * Math.cos(h)];
      const floor = await ctx.globals.world.ground([...q, p[2] + 0.5]).then(g => g?.z ?? g, () => null);
      body.at = [...q, (Number.isFinite(floor) && Math.abs(floor - p[2]) < 4 ? floor : p[2] - 0.95) + (e.up || 0)];
    } else { const p = await point(at); body.at = [p[0], p[1], p[2] + (at instanceof Entity || typeof at === 'string' ? (e.up || 0) : 0)]; }
    if (rot !== undefined) body.rot = rot;
    if (alpha !== undefined) body.alpha = alpha;
    if (colour !== undefined) body.colour = parseColour(colour, 'fx.play', GtaError).rgba.slice(0, 3);
    // A burst with seconds comes again until they are over; asked for with nothing else it plays for the usual time too.
    body.seconds = seconds ?? 6;
    if (known !== 'lasting' && seconds !== 0) body.every = every ?? e.every ?? 1;
    else if (every !== undefined) body.every = every;
    const v = await op('fx.start', body, { timeout: 12000 });
    if (v.kind === 'burst') v.state = 'dispatched';
    return { ...v, ...(e.by === 'search' ? { chosenFor: effect } : {}) };
  }
  const fx = {
    play,
    stop: async (...args) => {
      const which = oneOrAll(args, 'fx.stop', 'the answer of fx.play, its number (fx) or "all"', GtaError) ?? 'all', { now = false } = args[1] ?? {};
      if (which === 'all') return await op('fx.stop', { all: true, now });
      const id = typeof which === 'object' ? which.fx : Number(which);
      if (!Number.isInteger(id) || id < 1) throw new GtaError('fx.stop takes the answer of fx.play, its number (fx.playing() has them) or "all".');
      return await op('fx.stop', { fx: id, now });
    },
    playing: async () => (await op('fx.status', {})).effects,
    list: (words, { max = 30 } = {}) => {
      if (words === undefined) return WORDS.map(w => ({ word: w, effect: EFFECT_WORDS[w][0] }));
      return findEffects(words, { max }).map(e => ({ effect: `${e.asset}/${e.name}`, ...(e.kind ? { kind: e.kind } : {}) }));
    },
  };
  return { globals: { fx } };
}

export const checks = [
  { name: 'smoke is made, stays its time and goes; a burst comes again; all can be stopped', in: ['game'], changes: true, code: `
      const a = await fx.play("smoke", { seconds: 1.5 }), b = await fx.play("fireworks", { seconds: 0 }), c = await fx.play("sparks", { on: me, offset: [0, 0, 1.2], seconds: 0 });
      const on = await fx.playing(); await sleep(2200); const later = await fx.playing(); const s = await fx.stop("all", { now: true }); await sleep(300); const left = await fx.playing();
      await expect(JSON.stringify([a, b, c, on, later, s, left]), a.state === "verified" && a.kind === "lasting" && b.kind === "burst" && b.state === "dispatched" && c.entity && on.length === 3 && !later.find(f => f.fx === a.fx)?.playing && later.find(f => f.fx === c.fx).playing && s.stopped === 1 && !left.length); return true` },
  { name: 'black smoke shows in the picture and is gone at once with now: true', in: ['game'], changes: true, code: `
      const p = await me.pos(), at = [p[0], p[1] + 5, p[2] - 0.9], box = [0.3, 0.5, 0.7, 0.85], pics = {}, dir = (await capture.status()).outDir;
      await cam.lookAt([at[0], at[1], at[2] + 0.3], { distance: 3, height: 7 }); await cam.steady({ box }); // from above, and only the grass of it: a car can pass behind
      const pic = async n => { pics[n] = (await shot({ format: "png", maxWidth: 480, overlay: false, fresh: true, attach: false, save: dir + "/check-fx-" + n + ".png" })).saved; };
      let s; try { await pic("before"); const f = await fx.play("black smoke", { at, seconds: 0, scale: 2.5 }); await sleep(1800); await pic("during"); s = await fx.stop(f, { now: true }); await sleep(300); await pic("after"); } finally { await fx.stop("all", { now: true }); await cam.release(); }
      const d = vision.diff(pics.before, pics.during, box).fraction, e = vision.diff(pics.before, pics.after, box).fraction; log(d, e); await expect(JSON.stringify([d, e, s]), d > 0.05 && e < 0.01 && s.state === "verified" && s.stopped === 1); return true` },
  { name: 'game: a lost name stops no effect, one that is named stops only that one', in: ['game'], changes: true, code: `
      const a = await fx.play("smoke", { seconds: 0 }), b = await fx.play("smoke", { seconds: 0, offset: [2, 0, 0] });
      try {
        let refused = 0, lost; for (const x of [lost, null, 0, "", "smoke"]) try { await fx.stop(x); } catch { refused++; }
        const on = async () => (await fx.playing()).filter(f => f.playing).map(f => f.fx), all = await on(), s = await fx.stop(b), one = await on();
        await expect("five lost names are refused", refused === 5); await expect("both went on", all.includes(a.fx) && all.includes(b.fx));
        await expect("only the one named stopped", s.stopped === 1 && one.includes(a.fx) && !one.includes(b.fx)); return true;
      } finally { await fx.stop(a, { now: true }); await fx.stop(b, { now: true }).catch(() => {}); }` },
  { name: 'effects are found by words, and what is none is refused', in: ['game', 'offline'], code: `
      if (!fx.list("water splash", { max: 200 }).length) return { notApplicable: "the names of the game's effects are not on this computer: node tools/data/extract-assets.mjs effects reads them" };
      let n = 0; for (const f of [() => fx.play("qzxv nothing"), () => fx.play("smoke", { seconds: -1 }), () => fx.play("smoke", { at: [0, 0, 0], on: me }), () => fx.play("smoke", { scale: 0 })]) { try { await f(); } catch { n++; } }
      const l = fx.list("water splash"); await expect(JSON.stringify([n, l.length]), n === 4 && l.length > 5 && l[0].effect.includes("/") && fx.list().length > 40); return true` },
];
