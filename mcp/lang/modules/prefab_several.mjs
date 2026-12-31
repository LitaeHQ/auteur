// Several of the same thing laid out round, along or in rows, and a ramp a car can jump: what people ask for in one
// sentence and what otherwise takes sines, ground heights and a tilt worked out by hand.
import { turnOf } from '../../knowledge/fronts.mjs';
import { thingNamed } from '../../knowledge/thing_names.mjs';
const RAD = 180 / Math.PI, SHEET = { model: 'prop_am_steel_sheet_01a', wide: 2.74, long: 6.7 };
// A big solid one, so a wall takes few.
const CRATE = 'prop_am_crate_wood_18a';
const SHAPES = ['circle', 'line', 'grid'];

export const api = [
  { name: 'spawn.models', sig: 'spawn.models(thing, { count, shape = "circle" | "line" | "grid", around, radiusM, spacing, at, heading, pitch, roll, freeze = false, change: number | true } = {})', returns: '{ things: Entity[], count, model, shape, radiusM?, spacing?, missing, replaced?, state }', required: ['things', 'state'], changes: 'objects',
    tags: ['circle of', 'ring of', 'row of', 'line of', 'around my car', 'around me', 'surround', 'cones', 'traffic cones', 'barriers', 'fence off', 'cordon', 'several props', 'many objects', 'copies', 'grid of'],
    summary: 'Several of one thing, each on the ground: a circle round someone or something, a line or a grid. thing: a plain word ("traffic cone", "hay bale"), a model name, or a list to take turns with. circle: around (default the car the player sits in, else the player) and radiusM (default: just clear of it), their fronts outward. line and grid: at is the middle (default 8 m ahead), heading the way they face, spacing in metres. pitch and roll tilt each of them, in degrees; freeze: true holds them so, else they fall as they would. count: up to 100, by default as many as fit well. To change it later, from any script: change: true takes the last ones of that thing away and makes them anew where they stood, and what is not given stays as it was; change: 2 does so twice as wide. "verified": as many exist as were asked, at their places.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan", { inside: false }); return await spawn.models("traffic cone", { around: car, count: 12 })' },
  { name: 'prefab.ramp', sig: 'prefab.ramp({ heightM = 1.5, widthM = 2.7, at, heading, aheadM = 18, of: entity, change: number | true } = {})', returns: '{ ramp: Entity[], runUpM, landingM, heightM, lengthM, widthM, angleDeg, at, heading, state }', changes: 'objects',
    tags: ['ramp', 'jump', 'stunt', 'stunt ramp', 'jump ramp', 'ski jump', 'drive off', 'launch ramp', 'schans'],
    summary: 'A ramp to drive up and jump off, from solid steel sheets: heightM (0.3 to 12) is its far edge above the ground, and a higher ramp gets longer, so that it stays drivable. runUpM and landingM are how far it is clear before it (at most 40) and behind it (at most 60). By default it begins aheadM in front of the player\'s car (or the player, or `of`) and points the way that faces; at: its low edge, heading: the way one drives up. To change it later, from any script: change: true takes the last ramp away and builds it anew at the same place, and what is not given stays as it was; change: 2 makes it twice as high.',
    example: 'const r = await prefab.ramp({ heightM: 2 }); return r' },
  { name: 'prefab.wall', sig: 'prefab.wall({ of = "crate", toward, widthM = 5, heightM = 2, aheadM = 3, at, heading } = {})', returns: '{ wall: Entity[], widthM, heightM, pieces, solid, at, heading, state, reason? }', required: ['state'], changes: 'objects',
    tags: ['wall', 'wall of crates', 'barricade', 'cover', 'hide behind', 'between me and', 'block the road', 'pile of', 'stack of', 'barrier'],
    summary: 'A wall of one thing (a plain word or a model), piece beside piece and layer on layer, standing firm. toward: something it goes across the line to, aheadM away from the player, to hide behind; or at (its middle) and heading (the way through it). Without either it stands in front of the player. widthM and heightM are the least it measures.',
    example: 'const car = (await world.vehicles(60))[0]; return await prefab.wall({ of: "crate", toward: car })' },
];

export function install(ctx) {
  const { globals, call1, sleep, handleOf, point, me, GtaError, Entity, know, E } = ctx;
  const known = (o, list, what) => { const bad = Object.keys(o).filter(k => !list.includes(k)); if (bad.length) throw new GtaError(`${what}: unknown option ${bad.join(', ')}. It takes ${list.join(', ')}.`); };
  const number = (v, lo, hi, what) => { if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new GtaError(`${what}: ${lo} to ${hi}.`); return v; };
  const ahead = (p, h, m, side = 0) => { const a = h / RAD; return [p[0] - Math.sin(a) * m + Math.cos(a) * side, p[1] + Math.cos(a) * m + Math.sin(a) * side, p[2]]; };
  const floor = async p => { const g = await globals.world.ground([p[0], p[1], p[2] + 1.5]).catch(() => null); return typeof g?.z === 'number' && Math.abs(g.z - p[2]) < 25 ? g.z : null; };
  // The model a word means: its own name, an everyday word, else the best prop the search has.
  const modelOf = async what => {
    if (typeof what !== 'string' || !what.trim()) throw new GtaError('spawn.models(thing): a word or a model name.', { fix: 'return await spawn.models("traffic cone", { count: 10 })' });
    const meant = thingNamed(what); if (meant) return meant;
    if (/^0x[0-9a-f]+$/i.test(what) || /^[a-z0-9]+_[a-z0-9_]+$/i.test(what)) return what;
    const [r] = (await know())?.search(what, { kinds: 'object', limit: 1 }) ?? [];
    if (!r) throw new GtaError(`spawn.models: no prop is called "${what}".${await E.nearest('object', what)}`, { fix: 'return await facts.query("object", { query: "crate", limit: 10 })' });
    return r.model ?? r.name;
  };
  const make = async (model, p, heading, freeze, tilt) => {
    const e = await globals.spawn.model(model, { at: p, heading });
    try {
      const z = await floor(p), box = await globals.spatial.box(e).catch(() => null), low = box?.min?.[2] ?? 0;
      if (freeze) await e.freeze(true);
      if (z !== null) await e.setPos([p[0], p[1], z - low + 0.01], { exact: true });
      if (tilt) await ctx.turning.made(e, { ...tilt, hold: freeze }, 'spawn.models', ctx.log);
      return e;
    } catch (err) { await e.delete().catch(() => {}); throw err; }
  };
  // Left out, it is the player, in their car when they sit in one. Given and empty it is a mistake: somebody who was never made.
  const mine = async () => { const car = await me.vehicle(); return car ? car : me; };
  const named = (o, keys, what) => { for (const k of keys) if (k in o && (o[k] === undefined || o[k] === null)) throw new GtaError(`${what}: ${k} was given and is ${o[k]}. Leave it out for the player.`); };
  const base = async of => { const e = of === undefined ? await mine() : of; if (!(e instanceof Entity)) throw new GtaError('prefab.ramp({ of }): an entity, like me or a car.'); return { pos: await e.pos(), heading: await e.heading() }; };
  // What was made last, kept beside the scripts: "make it twice as high" is then one option and no search for the pieces.
  const CHANGE = 'true for the last one made, or a number: so many times as big';
  const lastOf = async (o, key, what, size) => {
    if (o.change === undefined || o.change === false) return null;
    if (o.change !== true && !(typeof o.change === 'number' && o.change >= 0.1 && o.change <= 10)) throw new GtaError(`${what}: change is ${CHANGE} (0.1 to 10).`);
    const was = await globals.state.get(key); if (!was) throw new GtaError(`${what}: nothing to change, none was made in this game yet.`, { fix: `return await ${what}` });
    const { change, ...given } = o, placed = ['at', 'around', 'of', 'heading', 'aheadM'].some(k => k in given && k !== 'heading');
    // Round a car that is gone it stays where the car was.
    const kept = Object.fromEntries(Object.entries(was.opts).filter(([k, v]) => v !== null && !(placed && ['at', 'around'].includes(k))));
    if (typeof change === 'number' && !(size in given)) kept[size] = +(was.size * change).toFixed(2);
    return { opts: { ...(!placed && !kept.around ? { at: was.at } : {}), ...kept, ...given }, things: was.things.filter(Boolean) };
  };
  const clear = async last => { let n = 0; for (const e of last?.things ?? []) if (await e.exists().catch(() => false)) { await e.delete().catch(() => {}); n++; } return n; };
  return { into: {
    spawn: {
      async models(thing, o = {}) {
        if (!o || typeof o !== 'object') throw new GtaError('spawn.models(thing, options): options is an object.', { fix: 'return await spawn.models("traffic cone", { count: 10 })' });
        known(o, ['count', 'shape', 'around', 'radiusM', 'spacing', 'at', 'heading', 'pitch', 'roll', 'freeze', 'change'], 'spawn.models'); named(o, ['around', 'at', 'heading'], 'spawn.models');
        const tilted = () => ctx.turning.read(Object.fromEntries(['pitch', 'roll'].filter(k => o[k] !== undefined).map(k => [k, o[k]])), 'spawn.models'); tilted();
        const models = []; for (const t of Array.isArray(thing) ? thing : [thing]) models.push(await modelOf(t));
        if (!models.length) throw new GtaError('spawn.models(thing): give at least one.');
        const key = `made:models:${models[0]}`, last = await lastOf(o, key, `spawn.models(${JSON.stringify(thing)})`, 'radiusM'); if (last) o = last.opts;
        const shape = o.shape ?? 'circle'; if (!SHAPES.includes(shape)) throw new GtaError(`spawn.models: shape is ${SHAPES.join(', ')}.`);
        let spots, centre, about = null, way, out = { shape }, count = o.count;
        if (count !== undefined && !(Number.isInteger(count) && count >= 1 && count <= 100)) throw new GtaError('spawn.models: count is 1 to 100.');
        if (shape === 'circle') {
          const mid = 'around' in o ? o.around : 'at' in o ? o.at : await mine(), c = await point(mid); centre = c; about = mid instanceof Entity ? mid : null;
          let r = o.radiusM; if (r !== undefined) number(r, 0.5, 200, 'spawn.models: radiusM');
          if (r === undefined) { const size = mid instanceof Entity ? (await globals.spatial.box(mid).catch(() => null))?.size : null; r = Math.max(2.5, size ? Math.hypot(size[0], size[1]) / 2 + 1.5 : 3); }
          count ??= Math.min(100, Math.max(8, Math.round(2 * Math.PI * r / 2)));
          spots = Array.from({ length: count }, (_, i) => { const h = i * 360 / count; return { p: ahead(c, h, r), h }; });
          out.radiusM = +r.toFixed(2);
        } else {
          const b = o.at === undefined ? await base(undefined) : null, h = o.heading ?? b?.heading ?? await me.heading(), c = o.at !== undefined ? await point(o.at) : ahead(b.pos, h, 8); centre = c; way = h; const gap = o.spacing === undefined ? 1.8 : number(o.spacing, 0.2, 50, 'spawn.models: spacing');
          count ??= shape === 'grid' ? 9 : 6; const cols = shape === 'grid' ? Math.ceil(Math.sqrt(count)) : count, rows = Math.ceil(count / cols);
          spots = Array.from({ length: count }, (_, i) => ({ p: ahead(c, h, (Math.floor(i / cols) - (rows - 1) / 2) * gap, (i % cols - (cols - 1) / 2) * gap), h }));
          out.spacing = gap;
        }
        const things = [], problems = [], replaced = await clear(last);
        for (let i = 0; i < spots.length; i += 8) {
          const some = await Promise.allSettled(spots.slice(i, i + 8).map((s, k) => make(models[(i + k) % models.length], s.p, (s.h - turnOf(models[(i + k) % models.length]) + 360) % 360, o.freeze === true, tilted())));
          for (const x of some) x.status === 'fulfilled' ? things.push(x.value) : problems.push(x.reason?.message ?? String(x.reason));
        }
        if (!things.length) throw new GtaError(`spawn.models: nothing was made: ${problems[0]}`);
        await globals.state.set(key, { at: centre, size: out.radiusM ?? out.spacing, opts: { shape, count, ...(o.freeze ? { freeze: true } : {}), ...(o.pitch ? { pitch: o.pitch } : {}), ...(o.roll ? { roll: o.roll } : {}), ...(about ? { around: about } : {}), ...(way !== undefined ? { heading: way, spacing: out.spacing } : { radiusM: out.radiusM }) }, things });
        await sleep(300);
        let there = 0; for (const e of things) { const p = await e.pos().catch(() => null); if (p && spots.some(s => Math.hypot(p[0] - s.p[0], p[1] - s.p[1]) < 0.6)) there++; }
        return { things, count: things.length, model: models.length === 1 ? models[0] : models, ...out, missing: spots.length - things.length, ...(last ? { replaced } : {}), ...(problems.length ? { reason: problems[0] } : {}), state: there === spots.length ? 'verified' : 'partial' };
      },
    },
    prefab: {
      async wall(o = {}) {
        if (!o || typeof o !== 'object') throw new GtaError('prefab.wall(options): options is an object.', { fix: 'return await prefab.wall({ of: "crate" })' });
        known(o, ['of', 'toward', 'widthM', 'heightM', 'aheadM', 'at', 'heading'], 'prefab.wall'); named(o, ['toward', 'at', 'heading'], 'prefab.wall');
        const W = number(o.widthM ?? 5, 0.5, 60, 'prefab.wall: widthM'), H = number(o.heightM ?? 2, 0.3, 15, 'prefab.wall: heightM'), away = number(o.aheadM ?? 3, 1, 100, 'prefab.wall: aheadM'), word = o.of ?? 'crate', model = /^(?:wood(?:en)? )?crates?$/i.test(word) ? CRATE : await modelOf(word);
        const b = await base(undefined), to = o.toward === undefined ? null : await point(o.toward), h = o.heading ?? (to ? ((-Math.atan2(to[0] - b.pos[0], to[1] - b.pos[1]) * RAD) % 360 + 360) % 360 : b.heading);
        const reach = to ? Math.min(away, Math.hypot(to[0] - b.pos[0], to[1] - b.pos[1]) / 2) : away, mid = o.at !== undefined ? await point(o.at) : ahead(b.pos, h, reach), wall = [];
        try {
          // The first piece tells the size of all: its broad side is put along the wall.
          const first = await globals.spawn.model(model, { at: mid, heading: h }); wall.push(first);
          const box = await globals.spatial.box(first), turn = box.size[1] > box.size[0] ? 90 : 0, w = Math.max(...box.size.slice(0, 2)), tall = box.size[2], low = box.min[2], cols = Math.ceil(W / w - 0.05), rows = Math.ceil(H / tall - 0.05);
          if (cols * rows > 120) throw new GtaError(`prefab.wall: that takes ${cols * rows} pieces of ${w.toFixed(2)} by ${tall.toFixed(2)} m, and 120 is the most. Take something bigger, or a smaller wall.`);
          // Out of the way while the floor is measured, or the middle of the wall stands on its own first piece.
          await first.freeze(true); await first.setPos([mid[0], mid[1], mid[2] + 40], { exact: true });
          const floors = await Promise.all(Array.from({ length: cols }, async (_, c) => { const p = ahead(mid, h, 0, (c - (cols - 1) / 2) * w); return [p[0], p[1], await floor(p) ?? mid[2]]; }));
          const spots = Array.from({ length: cols * rows }, (_, i) => { const f = floors[i % cols]; return [f[0], f[1], f[2] - low + Math.floor(i / cols) * tall]; });
          while (wall.length < spots.length) wall.push(...await Promise.all(spots.slice(wall.length, wall.length + 8).map(at => globals.spawn.model(model, { at, heading: (h + turn) % 360 }))));
          await Promise.all(wall.map(async (e, i) => { await e.freeze(true); await e.setPos(spots[i], { heading: (h + turn) % 360, exact: true }); }));
          await sleep(200);
          const solid = !!(await globals.world.raycast(ahead([spots[0][0], spots[0][1], floors[0][2] + tall / 2], h, -2.5), ahead([spots[0][0], spots[0][1], floors[0][2] + tall / 2], h, 2.5), { solid: true, ignore: me }).catch(() => null))?.hit, off = (await Promise.all(wall.map(async (e, i) => Math.hypot(...(await e.pos()).map((v, k) => v - spots[i][k]))))).filter(d => d > 0.15).length;
          return { wall, pieces: wall.length, model, widthM: +(cols * w).toFixed(1), heightM: +(rows * tall).toFixed(1), at: mid.map(v => +v.toFixed(1)), heading: Math.round(h), solid, state: off || !solid ? 'partial' : 'verified', ...(!solid ? { reason: (await globals.game.status().catch(() => null))?.simulator ? 'the simulator knows no bodies of things; in the game this same call looks whether a bullet meets the wall' : `${model} has no body: a bullet and a car go through it. Take another thing` } : off ? { reason: `${off} of ${wall.length} pieces are not in their place` } : {}) };
        } catch (e) { for (const x of wall) await x.delete().catch(() => {}); throw e; }
      },
      async ramp(o = {}) {
        if (!o || typeof o !== 'object') throw new GtaError('prefab.ramp(options): options is an object.', { fix: 'return await prefab.ramp({ heightM: 1.5 })' });
        known(o, ['heightM', 'widthM', 'at', 'heading', 'aheadM', 'of', 'change'], 'prefab.ramp'); named(o, ['of', 'at', 'heading'], 'prefab.ramp');
        const prev = await lastOf(o, 'made:ramp', 'prefab.ramp()', 'heightM'); if (prev) o = prev.opts;
        const H = number(o.heightM ?? 1.5, 0.3, 12, 'prefab.ramp: heightM'), W = number(o.widthM ?? SHEET.wide, 1, 20, 'prefab.ramp: widthM'), away = number(o.aheadM ?? 18, 3, 200, 'prefab.ramp: aheadM');
        const b = o.at === undefined || o.heading === undefined ? await base(o.of) : null, h = o.heading ?? b.heading, low = o.at !== undefined ? await point(o.at) : ahead(b.pos, h, away);
        const z = await floor(low) ?? low[2], rows = Math.max(1, Math.ceil(H / (SHEET.long * Math.sin(22 / RAD)))), L = rows * SHEET.long, tilt = Math.asin(H / L), flat = SHEET.long * Math.cos(tilt), across = Math.max(1, Math.round(W / SHEET.wide));
        const ramp = [], replaced = await clear(prev);
        try {
          for (let r = 0; r < rows; r++) for (let c = 0; c < across; c++) {
            const p = ahead([low[0], low[1], z], h, (r + 0.5) * flat, (c - (across - 1) / 2) * SHEET.wide); p[2] = z + (r + 0.5) * H / rows - 0.03;
            const e = await globals.spawn.model(SHEET.model, { at: p, heading: h }); ramp.push(e);
            await e.freeze(true); await e.setPos(p, { exact: true }); await call1('SET_ENTITY_ROTATION', e, [tilt, 0, h / RAD], 2, true);
          }
          await globals.state.set('made:ramp', { at: low, size: H, opts: { heightM: H, widthM: W, heading: h }, things: ramp });
          await sleep(200);
          // Read back from the sheets: how far the far edge stands above the near one.
          const first = await globals.spatial.axes(ramp[0]), last = await globals.spatial.axes(ramp.at(-1)), rise = last.toWorld([0, SHEET.long / 2, 0])[2] - first.toWorld([0, -SHEET.long / 2, 0])[2];
          // Room to come and to come down: the first thing the size of a car would meet.
          const at0 = [low[0], low[1], z], room = async (from, to, up) => { let m = Math.abs(to - from); for (const side of [-1, 0, 1]) { const a = ahead(at0, h, from, side), b = ahead(at0, h, to, side); a[2] = b[2] = z + up; const hit = await globals.world.raycast(a, b, { solid: true, ...(b0 instanceof Entity ? { ignore: b0 } : {}) }).catch(() => null); if (hit?.hit) m = Math.min(m, hit.distanceM ?? 0); } return Math.round(m); };
          const b0 = o.of instanceof Entity ? o.of : await me.vehicle().catch(() => null), [runUpM, landingM] = await Promise.all([room(-0.5, -40, 0.9), room(rows * flat + 0.5, rows * flat + 60, Math.max(1.2, H * 0.6))]);
          return { ramp, runUpM, landingM, heightM: +rise.toFixed(2), lengthM: +(rows * flat).toFixed(1), widthM: +(across * SHEET.wide).toFixed(1), angleDeg: +(tilt * RAD).toFixed(1), at: low.map((v, i) => +(i === 2 ? z : v).toFixed(1)), heading: Math.round(h), ...(prev ? { replaced } : {}), state: Math.abs(rise - H) < 0.15 ? 'verified' : 'partial' };
        } catch (e) { for (const x of ramp) await x.delete().catch(() => {}); throw e; }
      },
    },
  } };
}

export const checks = [
  { name: 'cones stand in a circle round a car, on the ground', in: ['game'], changes: true, code: 'const p = await me.pos(), car = await spawn.vehicle("bogan", { inside: false, at: [p[0] + 14, p[1] + 8, p[2]] }); let r; try { r = await spawn.models("traffic cone", { around: car, count: 10 }); const c = await car.pos(), d = []; for (const t of r.things) { const q = await t.pos(); d.push(Math.hypot(q[0] - c[0], q[1] - c[1])); } log(r.model, r.radiusM, d); return r.state === "verified" && r.count === 10 && Math.max(...d) - Math.min(...d) < 1; } finally { for (const t of r?.things ?? []) await t.delete(); await car.delete(); }' },
  { name: 'a ramp is as high as asked, and twice as high when asked again', in: ['game'], changes: true, code: 'const p = await me.pos(), at = [p[0] + 25, p[1] + 5, p[2]], hits = []; for (const heightM of [1.5, 3]) { const r = await prefab.ramp({ heightM, at, heading: 0 }); try { const last = await spatial.axes(r.ramp.at(-1)), top = last.toWorld([0, 3.2, 0]); await sleep(500); const hit = await world.raycast([top[0], top[1], top[2] + 4], [top[0], top[1], top[2] - 1.5], { ignore: me }); hits.push({ asked: heightM, heightM: r.heightM, state: r.state, solid: hit.hit && Math.abs(hit.pos[2] - top[2]) < 0.4 }); } finally { for (const e of r.ramp) await e.delete(); } } log(hits); return hits.every(h => h.state === "verified" && h.solid)' },
  { name: 'a circle and a ramp are changed in place: twice as big, the old one gone', in: ['game'], changes: true, timeoutS: 60, code: 'const at = await me.spot({ ahead: 14 }), all = []; try { const a = await spawn.models("traffic cone", { at, radiusM: 3, count: 8 }); all.push(...a.things); const b = await spawn.models("traffic cone", { change: 2, count: 12 }); all.push(...b.things); const gone = (await Promise.all(a.things.map(e => e.exists()))).every(x => !x), mid = await Promise.all(b.things.map(e => e.pos())), c = [0, 1].map(i => mid.reduce((n, p) => n + p[i], 0) / mid.length); const r = await prefab.ramp({ heightM: 1.2, at, heading: 0 }); all.push(...r.ramp); const s = await prefab.ramp({ change: 2 }); all.push(...s.ramp); log(a.radiusM, b.radiusM, b.count, b.replaced, gone, c, at, r, s); return b.state === "verified" && b.radiusM === 6 && b.count === 12 && b.replaced === 8 && gone && Math.hypot(c[0] - at[0], c[1] - at[1]) < 0.7 && s.state === "verified" && Math.abs(s.heightM - 2.4) < 0.2 && !(await r.ramp[0].exists()) && Math.hypot(r.at[0] - s.at[0], r.at[1] - s.at[1]) < 0.3; } finally { for (const e of all) if (await e.exists()) await e.delete(); } ' },
  { name: 'a wall of crates stands between the player and a car', in: ['game'], changes: true, timeoutS: 40, code: 'const car = await spawn.vehicle("bogan", { inside: false, at: await me.spot({ ahead: 20 }) }); let r; try { r = await prefab.wall({ of: "crate", toward: car }); const a = await me.pos(), b = await car.pos(), z = (await world.ground(me)).z + 0.7, rays = []; for (const right of [-1.8, -1.2, -0.7, 0.4, 0.9, 1.5, 2]) { const p = await world.spot([a[0], a[1], z], { toward: b, right }), q = await world.spot([a[0], a[1], z], { toward: b, right, ahead: 12 }), h = await world.raycast([p.pos[0], p.pos[1], z], [q.pos[0], q.pos[1], z], { ignore: me, solid: true }); rays.push(h.hit ? +h.distanceM.toFixed(1) : null); } log(r.widthM, r.heightM, r.pieces, r.state, rays, (await Promise.all(r.wall.map(e => e.pos()))).map(v => +(v[2] - z).toFixed(2))); return r.state === "verified" && r.heightM >= 1.9 && rays.every(m => m !== null && m < 5); } finally { for (const e of r?.wall ?? []) await e.delete().catch(() => {}); await car.delete().catch(() => {}); }' },
  { name: 'wrong shapes, counts and heights are refused before anything is made', changes: false, code: 'const say = async f => { try { await f(); return ""; } catch (e) { return e.message; } }; const a = await say(() => spawn.models("traffic cone", { shape: "heart" })), b = await say(() => spawn.models("traffic cone", { count: 1000 })), c = await say(() => prefab.ramp({ heightM: 90 })), d = await say(() => prefab.ramp({ tall: 2 })); log(a, b, c, d); return /circle/.test(a) && /1 to 100/.test(b) && /heightM/.test(c) && /no option/.test(d) && /around was given/.test(await say(() => spawn.models("traffic cone", { around: undefined })))' },
];
