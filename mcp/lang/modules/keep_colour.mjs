// entity.color(): another colour on a thing, and it stays what it is. A crate keeps its planks, a fence its holes, a pane
// lets light through. Which way does that is worked out for each material by itself (keepPlan) and named in the answer:
//   multiplied   the material's own tint palette gets new values: what its picture has to be multiplied with for most of it to
//                be the asked colour. A palette of several tints keeps its light and dark ones, which is what the symbol of a
//                road sign is. The picture itself, its holes and its gloss are not touched. For a picture of one hue.
//   recoloured   a copy of the material's own picture with every point in the asked colour, as light or dark as it was. For
//                pictures of several hues, for layers that lie over each other, for things with dirt on them (that is a picture of its
//                own, and gets the same), and where there is no palette (glass, leaves).
//   light        its picture recoloured and its light made white, so that letters and tubes keep their shape and have the
//                colour by day too. Without a picture that can be read: the colour of its light.
//   plain        for the few kinds that never show a change to their picture (a card's foil): that picture, recoloured, on a
//                plain material in place of their own.
//   woven        the threads of a garment without a picture (addon/src/engine/woven.cpp), on this one person, and the pictures
//                of its print, recoloured.
// What none of these reaches goes to entity.setMaterial({ color }), which is solid, and the answer says so.
import { CLASSES, classNamed, classOfSlot } from '../../knowledge/clothing_classes.mjs';
import { noLostOptions } from '../given.mjs';
import { modelFiles } from '../model_files.mjs';
import { colourOf, levels, middleOf, reader, recolour, store, toLight } from '../own_texture.mjs';
import { requests } from '../scene_diff.mjs';
import { masks, ONE_HUE, shownOf, tintsOf, underTint, workOut } from '../shown_colour.mjs';
import { tintShares } from '../model_surface.mjs';
import { colourPlan, matchShaderLocal, parseColour } from './materials.mjs';

const PALETTE = '0x2C8D7182', LIGHT_COLOUR = '0x7AB0FD74', PLAIN_SLOT = '0xC8E8C282', LIGHT_PICTURE = '0x8E0D63EE', TINT_PLACES = '0x739E3D0D';
// A pane is nearly clear: its picture hardly shows, whatever its colour. This much of what one sees through it becomes its colour.
const PANE = 0.7;
// A stain, a tape or a painted word lets the wall through: a third of what it lets through is left, so that it has its own colour and
// not a mix with the wall's. Its soft edges stay soft.
const cover = data => { for (let i = 3; i < data.length; i += 4) data[i] = Math.round(255 * (1 - (1 - data[i] / 255) ** 3)); };
// Dirt is never darker than this against the thing: it is thick on some, and most of the thing is dirt then.
const DARKEST = 0.6;
// How much the shine of the dirt (two values) and of a stain covers the shine of what they lie on. White, and it lies over the colour: a wet
// dirty mattress came out brown and a red tape pink. At 0 the thing under it shines as it does by itself; nothing of the drawing goes.
const DIRT_SHINE = ['0x3BB5EB4C', '0x134D2C5C'], STAIN_SHINE = ['0x9DB47191'], STAIN_WHOLE = '0x0BC0CD58';  // the last: how much of the stain there is, 1 for all
const has = (s, hash) => (s.params || []).some(p => String(p.hash || '').toUpperCase() === hash.toUpperCase());
// Clear all over, like a pane, dust on a pane or a mirror's haze: its colour would not show. A cut-out has places that are whole.
export const isClear = ({ data }) => { let whole = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 255 * PANE) whole++; return whole < data.length / 4 * 0.02; };
// SEEN: a colour that less of a thing has than this is not there. SIGN: see plate below.
const UNDRAWN = 'the game draws no cloth for it now', SEEN = 0.01, SIGN = /roadsign/;
const isColoured = picture => { const { mean, spread, seen } = colourOf(picture), top = Math.max(...mean); return seen > 0 && (spread > ONE_HUE || Math.min(...mean) < top * 0.85); };
// A picture in the asked colour, ready for the game: made once for each picture and way.
const made = (key, name, make, how = '') => { const f = store(`${key} ${name} ${JSON.stringify(how)} 5`, () => levels(make())); return { file: f.file, width: f.width, height: f.height, levels: f.levels, format: f.format }; };
const slotKey = t => '0x' + String(t.paramHash).slice(2).toUpperCase();
const hexOf = rgba => '#' + rgba.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
const isLabel = s => /decal/.test(s.name || '');

// What to do with one shader of entity.materials(): { via: 'pictures' | 'light' | 'solid' | null, slots, palette, set?, why? }.
// slots: the pictures that hold its colour, each with the name it is stored under.
export function keepPlan(s, kind) {
  const p = colourPlan(s, undefined, kind);
  if (!p.via) return { via: null, why: p.why };
  const palette = (s.textures || []).some(t => t.bound && slotKey(t) === PALETTE);
  const slots = (p.own ?? p.base).map(slot => { const t = s.textures.find(t => t.bound && slotKey(t) === slot); return { slot, key: t?.key ?? null, ...(t?.overridden ? { swapped: true } : {}) }; });
  if (p.via === 'glow') return { via: 'light', slots, palette, ...glowing(s) };
  const places = palette && s.textures.find(t => t.bound && slotKey(t) === TINT_PLACES && t.key)?.key;
  if (p.own && slots.every(t => t.key)) return { via: 'pictures', slots, palette: false, plain: true };
  if (p.via !== 'texture') return { via: 'solid', slots: [], palette, why: { palette: 'letters: their shape is not in the colour', liquid: 'a liquid', replace: /water/.test(s.name || '') ? 'flowing water has no colour of its own, so a plain material takes its place' : 'its colour lies in the points of the model or in a list of cloths, so a plain material takes its place' }[p.via] };
  if (slots.some(t => !t.key)) return { via: 'solid', slots: [], palette, why: 'its picture lies in the model itself and cannot be read apart' };
  const over = (p.overlay ?? []).map(slot => { const t = s.textures.find(t => t.bound && slotKey(t) === slot); return { slot, key: t?.key ?? null }; }).filter(t => t.key);
  return { via: 'pictures', slots, palette, ...(places ? { places } : {}), ...(over.length ? { over } : {}), ...(p.set ? { set: p.set } : {}), ...(p.shared ? { shared: p.tinted } : {}) };
}
// The picture that says where a light shines and how strongly. It can have a colour of its own, and that one multiplies the light.
const glowing = s => { const t = (s.textures || []).find(t => t.bound && slotKey(t) === LIGHT_PICTURE); return t?.key ? { glow: { slot: slotKey(t), key: t.key } } : {}; };
// Which pictures of a printed garment hold the print's colours: from 0x810 a group of four numbers for each area of cloth, the
// colour first (woven.cpp, prints()). What stands before that is the weave. Each picture once.
export const printPictures = list => [...new Map((list || []).filter(p => p.at >= 0x810 && p.at % 16 === 0 && p.width > 4 && !/^0+$/.test(p.key)).map(p => [p.key, p])).values()];

// What is drawn on somebody (woven.colour's drawn: number, item, category) with the names metaped.components has for it.
export const drawnParts = (drawn, components) => drawn.map(d => ({ piece: d.piece, category: components.find(c => c.item === d.item && c.categoryHash === d.category)?.category ?? d.category }));
// Which pieces of them are meant.
// Without a part: everything that is clothing. "shirt" on somebody in a tank top means that top.
const NOT_WORN = new Set(['body', 'hair', 'cosmetics', 'tattoos']);
export function wornParts(components, part) {
  const worn = components.map((c, i) => { const cls = classOfSlot(c.category); return { piece: c.piece ?? i, class: cls, group: CLASSES[cls]?.group ?? 'body', slot: c.category }; });
  if (part === undefined) return worn.filter(w => !NOT_WORN.has(w.group) && w.slot !== 'teeth');  // teeth share their word with a grill
  const out = [];
  for (const one of [part].flat()) {
    if (Number.isInteger(one)) { out.push(...worn.filter(w => w.piece === one)); continue; }
    const kind = classNamed(one); if (!kind) return null;
    const group = kind.group ?? CLASSES[kind.class]?.group, exact = worn.filter(w => kind.class ? w.class === kind.class : w.group === group);
    out.push(...(exact.length ? exact : worn.filter(w => w.group === group && !NOT_WORN.has(group))));
  }
  return [...new Set(out)];
}

export const api = [
  { name: 'Entity.color', sig: 'entity.color(colour, { part: name, from, keep = "texture" | "weave" | "nothing", shader } = {})',
    returns: '{ entity, asked, state, perShader: [{ shader, name, piece?, result: "kept" | "solid" | "left alone" | "not possible" | "failed", via?, why? }], undo, reason? }', required: ['state', 'asked', 'perShader'],
    changes: 'this one entity\'s own copy of its materials; entity.restoreMaterials() puts them back (a vehicle: its paint)',
    tags: ['color', 'colour', 'recolour', 'recolor', 'dye', 'tint', 'paint', 'make it green', 'dark green', 'keep the texture', 'keep the wood grain', 'keep the weave', 'coloured glass', 'stained glass', 'neon colour', 'fence', 'dye clothes', 'shirt another colour', 'recolour a print', 'change one colour of a print', 'only the blue parts', 'keep the pattern', 'floral shirt in another colour', 'blue shirt', 'any colour', 'exact colour', 'rgb', 'hex'],
    summary: 'Give one thing another colour and leave it what it is: wood keeps its grain, cloth its weave, brick its joints, a fence its holes, a road sign its symbol, a printed shirt its print, glass stays see-through and a neon sign keeps its letters. colour: a name ("dark green", "navy", "light grey"), "#RRGGBB" or [r, g, b]. The right way is chosen for each material and named in perShader: result "kept" (via "its own picture, multiplied", "its own picture, recoloured" or "its light"), "solid" where the material holds no picture to keep (why says so), fur changes on every thing of its model, and why says so; "left alone" for labels and stains (name one with shader to colour it too), "not possible" with the reason. ' +
      'Most of the surface becomes the asked colour; what was lighter or darker stays lighter or darker, dirt too. from: only what has that colour now changes, and the rest stays: color("red", { part: "shirt", from: "blue" }) makes the blue of a print red (white, grey and black work too). It starts from the thing\'s own look each time, so the last from counts. keep: "nothing" gives one flat colour without texture, as entity.setMaterial({ color }) does. shader: only some materials, as in setMaterial (index, name, role). A real vehicle gets the exact colour on its body (vehicle.paint with exact). A person: their clothes, and nobody else\'s; part: "shirt", "shoes", ["jacket", "trousers"] for some of them (hair and beard too, when named). Folds, seams, weave and prints stay, with their light and dark; keep: "weave" takes a print off. The colour comes back by itself when the game builds the body anew, with scene.back, and with looks.save and looks.put. Needs the game\'s own files and vicerpf (docs/install.md); the first time for a material takes 1 to 3 s, the same again is instant.',
    example: 'const c = await spawn.model("prop_am_con_crate_01a"); return (await c.color("dark green")).perShader' },
];

let shared = null, files = null;
export function install(ctx) {
  const { req, handleOf, GtaError } = ctx;
  async function pictures() {
    if (shared) return shared;
    const m = await import('../../../tools/vicerpf-client.mjs').catch(() => null);
    if (!m?.VICERPF_VERSION || !m.GAME) throw new GtaError('Reading a material\'s own picture needs vicerpf 0.11 or newer in tools/ext/vicerpf/ and the game\'s own files (docs/install.md).');
    files = modelFiles({ exe: m.VICERPF, game: m.GAME });
    return shared = reader({ exe: m.VICERPF, game: m.GAME });
  }
  // What each material of a thing shows of its picture and which tints it has, from its model's own file. Null when that
  // cannot be read: then its whole picture counts and it gets one tint. People and cars are put together from many models.
  async function surfaceOf(seen) {
    if (seen.kind === 'ped' || seen.kind === 'vehicle' || !seen.modelKey) return null;
    await pictures();
    const label = ctx.files?.modelName(seen.modelKey), name = label?.match(/\(([^)]+)\)$/)?.[1] ?? label ?? await files.nameOf(seen.modelKey).catch(() => null);
    return name ? files.surface(name).catch(() => null) : null;
  }
  const send = async (entity, body) => {
    const r = await req('materials.set', { entity, ...body, noted: false });  // scene.keep gets the whole call told instead
    if (!r || r.ok === false || ['unsupported', 'failed', 'refused', 'timed_out'].includes(r.state)) throw new Error(r?.reason || r?.state || 'no answer');
    return r;
  };

  async function color(entity, colour, opts = {}) {
    noLostOptions(opts, ['keep', 'part', 'shader', 'from'], 'entity.color', GtaError);
    const strange = Object.keys(opts).filter(k => !['keep', 'part', 'shader', 'from'].includes(k));
    if (strange.length) throw new GtaError(`entity.color has no option ${strange.join(', ')}. It takes { part, from, keep: "texture" | "weave" | "nothing", shader }.`);
    const { keep = 'texture', shader, part } = opts;
    if (!['texture', 'weave', 'nothing'].includes(keep)) throw new GtaError('entity.color: keep is "texture" (its print, grain, weave, holes and gloss stay), "weave" (clothes: the print goes) or "nothing" (one flat colour).');
    if (opts.from !== undefined && keep !== 'texture') throw new GtaError('entity.color: from changes one colour and leaves the rest, so it goes with keep: "texture" only.');
    const from = opts.from === undefined ? null : parseColour(opts.from, 'entity.color', GtaError).rgba.slice(0, 3);
    const rgba = parseColour(colour, 'entity.color', GtaError).rgba, asked = hexOf(rgba), rgb = rgba.slice(0, 3), handle = await handleOf(entity);
    const seen = await entity.materials(), undo = 'entity.restoreMaterials()';
    if (seen.kind === 'vehicle' && shader === undefined) {
      if (from) throw new GtaError('entity.color: from is for a print or a picture. A car has two paints: vehicle.paint({ primary, secondary }).');
      const r = await entity.paint(asked, { exact: true });
      return { entity: handle, asked, state: r.state, perShader: [{ shader: null, name: 'body paint', result: r.ok === false ? 'failed' : 'kept', via: 'the paint of its body, exactly this colour' }], undo: 'vehicle.paint(another colour), or game.restore(snapshot)', ...(r.reason ? { reason: r.reason } : {}) };
    }
    if (part !== undefined && seen.kind !== 'ped') throw new GtaError('entity.color: part is for what a person wears. For one material of a thing: shader (entity.materials() lists them).');
    const woven = [];
    let only = null;
    if (seen.kind === 'ped' && shader === undefined) {
      const comps = (await req('metaped.components', { ped: handle })).value?.components || [], look = await req('woven.colour', { entity: handle }).catch(() => null), drawn = look?.value?.drawn?.length ? drawnParts(look.value.drawn, comps) : comps, worn = wornParts(drawn, part);
      if (!worn) throw new GtaError(`entity.color: no part called ${JSON.stringify(part)}. Say what they wear: "shirt", "trousers", "shoes", "hat", "hair".`);
      if (!worn.length) throw new GtaError(`entity.color: this person wears ${part === undefined ? 'nothing that is clothing' : `no ${[part].flat().join(' or ')}`}. They have on: ${[...new Set(comps.map(c => classOfSlot(c.category)).filter(Boolean))].join(', ') || 'nothing'}.`);
      // The pictures of their prints first: what is not made yet takes a second, and they are not seen half done.
      const own = keep === 'texture' ? (await req('woven.colour', { entity: handle, garments: worn.map(w => w.piece), raw: true }).catch(() => null))?.value?.garments?.filter(g => g.printed) ?? [] : [], lost = new Map(), changed = new Map();
      const swaps = (await Promise.all([...new Map(own.flatMap(g => printPictures(g.pictures).map(p => [p.key, p]))).values()].slice(0, 12).map(async ({ key }) => {
        try {
          const picture = await (await pictures()).texture(key); if (!picture) throw new Error(`its print ${key} is in none of the game's stores`);
          const shown = shownOf(picture, null, { from }); changed.set(key, shown.part); if (from && shown.part < SEEN) return null;
          return { key, ...made(key, 'print', () => recolour(picture, rgb, { from }), [rgb, from]) };
        } catch (e) { lost.set(key, e.message); return null; }
      }))).filter(Boolean);
      const r = await req('woven.colour', { entity: handle, garments: worn.map(w => w.piece), colour: rgb.map(toLight), ...(from ? { from: from.map(toLight) } : {}), ...(swaps.length ? { pictures: swaps } : {}), ...(keep === 'weave' ? { keep } : {}) }).catch(e => ({ state: 'failed', reason: e.message }));  // state failed: none of them is woven
      for (const g of r?.value?.garments || []) {
        const print = own.find(o => o.garment === g.garment), of = printPictures(print?.pictures), bad = of.map(p => lost.get(p.key)).find(Boolean), some = of.some(p => changed.get(p.key) >= SEEN), row = { shader: null, name: worn.find(w => w.piece === g.garment)?.class || 'garment', piece: g.garment };
        if (!(g.colours > 0) && !(from && print)) { if (from && g.colours === 0 && own) woven.push({ ...row, result: 'not possible', why: `nothing of it is ${opts.from}` }); continue; }
        if (from && !g.colours && !some) woven.push({ ...row, result: 'not possible', why: `neither its print nor its threads are ${opts.from}` });
        else woven.push({ ...row, result: 'kept', via: g.print === 'recoloured' ? 'its print and its threads, on this person only' : 'its threads, on this person only', ...(g.print === 'gone' ? { why: 'its print is gone, as asked with keep: "weave"' } : bad ? { why: `its print kept its own colours: ${bad}` } : {}) });
      }
      only = new Set(worn.map(w => w.piece).filter(p => !woven.some(w => w.piece === p)));
      for (const w of worn) if (only.has(w.piece) && !seen.shaders.some(s => s.piece === w.piece && !/muv/.test(s.name || ''))) woven.push({ shader: null, name: w.class || w.slot || 'garment', piece: w.piece, result: 'not possible', why: r?.value?.garments?.some(g => g.garment === w.piece) ? 'its cloth holds no colours of its own' : UNDRAWN });
      if (keep === 'nothing' && !only.size && woven.length) return { entity: handle, asked, state: 'partial', perShader: woven, undo, reason: 'woven clothes have no flat colour: the weave stayed' };
    }
    const chosen = seen.shaders.filter(s => only ? only.has(s.piece) && !/muv/.test(s.name || '') : matchShaderLocal(s, shader));
    if (woven.length && !chosen.length) {
      const not = woven.filter(w => w.result !== 'kept' || w.why), lost = not.filter(w => w.result !== 'kept');
      return { entity: handle, asked, state: !not.length ? 'verified' : lost.length < woven.length ? 'partial' : 'unsupported', perShader: woven, undo, ...(not.length ? { reason: not.map(w => `${w.name}: ${w.why}`).join('; ') } : {}) };
    }
    if (!chosen.length) throw new GtaError(`entity.color: no material matches ${JSON.stringify(shader)}. It has: ${seen.shaders.map(s => `${s.index} ${s.name || s.hash}`).slice(0, 12).join(', ')}.`);
    if (keep === 'nothing') { const r = await entity.setMaterial({ color: asked, ...(shader !== undefined ? { shader: chosen.map(s => s.index) } : {}) }); return { ...r, asked, undo }; }

    const plans = chosen.map(s => ({ s, ...keepPlan(s, seen.kind) })), others = plans.some(p => p.via && !isLabel(p.s));
    for (const p of plans) if (p.via && shader === undefined && others && isLabel(p.s)) Object.assign(p, { via: null, kept: true, why: 'a label or stain laid over the surface: name its shader to colour it too' });
    const solid = new Map(), done = new Map(), none = new Set(), skin = await surfaceOf(seen);
    // What is done to one material: the pictures first, so that nothing is changed when one cannot be read.
    const work = async p => {
      const own = await pictures(), all = [];
      const read = async t => { const picture = await own.texture(t.key); if (!picture) throw new Error(`its picture ${t.key} is in none of the game's stores`); return { ...t, picture, pane: /glass/.test(p.s.name || '') || /alpha|haze/.test(p.s.name || '') && isClear(picture) }; };
      for (const t of p.slots) if (t.key) all.push(await read(t));
      return { rows: all, over: await Promise.all((p.over || []).map(read)).catch(() => []), glow: p.glow ? await read(p.glow).catch(() => null) : null, places: p.places && all.length === 1 ? await own.texture(p.places).catch(() => null) : null };
    };
    // One reading at a time for each picture, four at once.
    const ready = new Map(), queue = plans.filter(p => p.via === 'pictures' || p.via === 'light');
    await Promise.all(Array.from({ length: 4 }, async () => { for (let p; (p = queue.shift());) ready.set(p, await work(p).catch(e => ({ error: e.message }))); }));
    // The material in the model's file, when it is the same one: another in its place shows other pictures.
    const faceOf = p => { const f = skin?.[p.s.index]; return f && f.hash === parseInt(p.s.hash, 16) && f.parts.length ? f : null; };
    // A road sign's plate, symbol and edge are materials and tints of one picture: they are lighter or darker than each other, not each by itself.
    const signs = plans.filter(p => SIGN.test(p.s.name || '') && faceOf(p)).map(p => { const face = faceOf(p); return { size: face.parts.reduce((n, q) => n + q[1], 0), lights: shownOf(null, face).lights }; });
    const plate = signs.length ? middleOf(signs.flatMap(q => q.lights.map(([l, w]) => [l, w * q.size]))) : 0;

    for (const p of plans) {
      const r = ready.get(p); if (!r) continue;
      if (r.error) { if (p.via === 'light') r.rows = []; else { solid.set(p, r.error); continue; } }
      const at = { shader: p.s.index, ...(p.shared ? { scope: 'shared' } : {}) }, one = r.rows.length === 1 ? r.rows[0] : null, stain = isLabel(p.s); let face = faceOf(p);
      // The tint is only on some of it: a copy that has the tint in it, as it looks now, and no tint over it.
      if (one && face?.palette && r.places) { const [t] = tintShares(face).keys(), tint = tintsOf(face.palette)[t]; if (masks(r.places, tint)) { one.picture = underTint(one.picture, r.places, tint); one.tinted = tint; face = { ...face, palette: null }; } }
      const paint = (row, how = {}, to = rgb) => { const pixels = made(row.key, row.pane ? 'pane ' + PANE : stain ? 'cover' : row.tinted ? `under ${p.places} ${row.tinted}` : '', () => { const own = recolour(row.picture, to, how); if (stain) cover(own.data); if (row.pane) for (let i = 3; i < own.data.length; i += 4) own.data[i] = Math.max(own.data[i], Math.round(255 * PANE)); return own; }, [to, how]); return send(handle, { ...at, texture: { pixels, slot: p.plain ? PLAIN_SLOT : row.slot } }); };
      const tint = gains => gains && send(handle, { ...at, texture: { ...(gains.length > 1 ? { gains } : { gain: gains[0] }), slot: PALETTE } });
      // Tints alone: for pictures that each get the colour by themselves.
      const parts = () => { const shown = shownOf(null, face, {}); if (plate) shown.tint = plate; return workOut(shown, face, rgb, { alone: false }).gains; };
      try {
        const shown = one ? shownOf(one.picture, face, { from }) : null, seenPart = from ? one ? shown.part : Math.max(0, ...r.rows.map(q => shownOf(q.picture, null, { from }).part)) : 1;
        if (seenPart < SEEN) { none.add(p); continue; }
        if (p.plain) await ctx.plainMaterial(handle, p.s.index);
        for (const value of p.set || []) await send(handle, { ...at, param: value, value: 1 });
        if (!from && p.via === 'pictures') for (const value of [...(r.over.length ? DIRT_SHINE : []), ...(stain ? STAIN_SHINE : [])]) if (has(p.s, value)) await send(handle, { ...at, param: value, value: 0 });
        if (!from && stain && p.s.params?.some(q => String(q.hash).toUpperCase() === STAIN_WHOLE.toUpperCase() && q.value < 1)) await send(handle, { ...at, param: STAIN_WHOLE, value: 1 });
        if (p.via === 'light') {
          // The picture gets the colour and the light becomes white, so that the tube has it by day and when it is out as well.
          if (!from) await send(handle, { ...at, param: LIGHT_COLOUR, value: r.rows.length ? [1, 1, 1] : rgb });
          // Its colour is that of what shines, and the pictures that move over it are only light and dark.
          const lit = r.rows.find(q => q.slot === PLAIN_SLOT) ?? r.rows[0], seenLit = lit && !from ? shownOf(lit.picture, face, { light: true }) : null, how = seenLit ? workOut(seenLit, face, rgb, { alone: false, palette: p.palette }) : null;
          for (const row of r.rows) if (row === lit || from) await paint(row, how?.picture ?? { from }); else await paint(row, { ref: shownOf(row.picture, null, { light: true }).ref || 1, room: 1 }, [1, 1, 1]);
          // Where it shines has a colour of its own on some: the same light without it.
          if (!from && r.rows.length && r.glow && isColoured(r.glow.picture)) await paint({ ...r.glow, pane: false }, { ref: 1, room: 1 }, [1, 1, 1]);
          if (p.palette && !from) await tint(how?.gains ?? parts());
          done.set(p, 'its light');
          continue;
        }
        if (one && !SIGN.test(p.s.name || '')) {
          // A picture that was swapped before is not the one the tint was worked out for: it gets a new one. So does one under dirt.
          const how = workOut(shown, face, rgb, { from, palette: p.palette, alone: p.palette && !one.swapped && !one.pane && !one.tinted && !stain && !r.over.length });
          if (how.picture) await paint(one, one.pane ? { from } : how.picture, how.rgb ?? rgb);
          // Dirt lies on top in a picture of its own: as much darker than the thing as it was, in the colour of the thing.
          if (how.picture && !from) for (const row of r.over) { const own = shownOf(row.picture).ref; await paint(row, { ref: Math.max(own / 1.25, Math.min(own / DARKEST, how.picture.ref)), room: 1 }); }
          if (p.palette) await tint(how.gains);
          done.set(p, how.picture ? 'its own picture, recoloured' + (p.plain ? ', on a plain material' : '') : 'its own picture, multiplied');
          continue;
        }
        for (const row of [...r.rows, ...(from ? [] : r.over)]) await paint(row, { from });
        if (p.palette && !from) await tint(parts());
        done.set(p, 'its own picture, recoloured' + (p.plain ? ', on a plain material' : ''));
      } catch (e) { solid.set(p, e.message); }
    }
    for (const p of plans) if (p.via === 'solid') { if (from) none.add(p); else solid.set(p, p.why); }
    if (from) for (const p of [...solid.keys()]) { solid.delete(p); none.add(p); }
    const flatly = solid.size ? await entity.setMaterial({ color: asked, shader: [...solid.keys()].map(p => p.s.index) }).catch(e => ({ perShader: [], reason: e.message })) : null;
    const perShader = [...woven, ...plans.map(p => {
      const row = { shader: p.s.index, name: p.s.name || p.s.hash, ...(p.s.piece != null ? { piece: p.s.piece } : {}) };
      if (done.has(p)) return { ...row, result: 'kept', via: done.get(p), ...(p.shared ? { why: p.shared } : {}) };
      if (none.has(p)) return { ...row, result: 'left alone', why: p.via === 'solid' ? `it holds no picture to change one colour of: ${p.why}` : `nothing of it is ${opts.from}` };
      if (!solid.has(p)) return { ...row, result: p.kept ? 'left alone' : 'not possible', why: p.why };
      const f = flatly.perShader?.find(x => x.shader === p.s.index), ok = f && ['exact', 'multiplied', 'nearest'].includes(f.result);
      return { ...row, result: ok ? 'solid' : f?.result === 'not possible' ? 'not possible' : 'failed', ...(f?.via ? { via: f.via } : {}), why: [solid.get(p), f?.why ?? (ok ? null : flatly.reason)].filter(Boolean).join('; ') };
    })];
    const wide = perShader.filter(p => p.result === 'kept' && p.why), is = x => perShader.filter(p => p.result === x), took = is('kept').length + is('solid').length, bad = [...is('failed'), ...is('not possible')];
    return { entity: handle, asked, state: !took ? 'unsupported' : bad.length || is('solid').length || wide.length ? 'partial' : 'verified', perShader, undo,
      ...(bad.length || is('solid').length || wide.length ? { reason: [...bad, ...is('solid'), ...wide].map(p => `${p.name} (${p.shader}): ${p.result}, ${p.why}`).join('; ').slice(0, 900) } : {}) };
  }
  // What scene.back makes again: the call as a whole. A car's paint and a flat colour have readings and notes of their own.
  const noted = async (entity, colour, opts = {}) => {
    const r = await color(entity, colour, opts);
    if (r.state !== 'unsupported' && opts.keep !== 'nothing' && entity.kind !== 'vehicle') await req('scene.note', { entity: r.entity, req: { op: 'entity.color', color: colour, ...opts } }).catch(() => {});  // an addon from before it: only scene.back misses it
    return r;
  };
  // The colours somebody or something was given, and the same again on another or on new clothes. Clothes that went on just
  // now are not drawn yet, and cannot be dyed before that.
  ctx.dyes = {
    async of(handle) { const r = await req('scene.notes', { entities: [handle] }).catch(() => null); return requests(r?.value?.entities?.[0]?.notes ?? r?.entities?.[0]?.notes, 'look', () => null).filter(n => n.op === 'entity.color').map(({ op: _, entity: __, ...how }) => how); },
    async put(entity, { color: colour, ...opts }) {
      for (const until = Date.now() + 5000; ; await new Promise(go => setTimeout(go, 250))) {
        const r = await entity.color(colour, opts).catch(e => ({ state: 'failed', reason: e.message }));
        if (!(r.perShader || []).some(p => p.why === UNDRAWN) || Date.now() > until) return r;
      }
    },
  };
  return { into: { Entity: { async color(colour, opts) { return await noted(this, colour, opts); }, async colour(colour, opts) { return await noted(this, colour, opts); } } } };
}

export const checks = [
  {
    name: 'entity.color refuses a colour it does not know and an option it does not have, and changes nothing',
    changes: true,
    in: ['sim'],
    code: 'const g = await spawn.model("ds_13_bglass02"); const said = []; for (const f of [() => g.color("no such colour"), () => g.color("red", { keeps: "texture" }), () => g.color("red", { keep: "gloss" }), () => g.color("red", { shader: "no such material" })]) said.push(await f().then(() => null, e => e.message)); const left = await materials.overrides(); await g.delete(); log(said); return said.every(Boolean) && /texture/.test(said[2]) && /It has: /.test(said[3]) && left.count === 0',
  },
  {
    name: 'game: a colour keeps the picture of a crate, one crate only, and goes back',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const [a, b] = await Promise.all([0, 3].map(x => spawn.model("prop_am_con_crate_01a", { at: [p[0] + 6, p[1] + x, p[2] + 1] }))); try { await a.freeze(true); await b.freeze(true); const of = async (e, slot) => (await e.materials({ params: false })).shaders.map(s => s.textures.filter(t => t.paramHash === slot).map(t => t.texObj)).flat().join(); const was = [await of(a, "0x2C8D7182"), await of(b, "0x2C8D7182")]; const r = await a.color("dark green"); const now = [await of(a, "0x2C8D7182"), await of(b, "0x2C8D7182")]; const undo = await a.restoreMaterials(); const back = await of(a, "0x2C8D7182"); log(r.state, r.perShader); return r.asked === "#006400" && r.perShader.some(s => s.result === "kept" && /its own picture/.test(s.via)) && now[0] !== was[0] && now[1] === was[1] && undo.state === "verified" && back === was[0]; } finally { await a.delete(); await b.delete(); }',
  },
  {
    name: 'game: a shirt is dyed on one person, not on their twin, and goes back',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const [a, b] = await Promise.all([0, 2].map(x => spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] + 5, p[1] + x, p[2]] }))); try { for (const e of [a, b]) { await e.wearLook(0); await e.freeze(true); } await sleep(1500); const tables = async e => (await e.materials({ params: false, textures: false })).woven.map(g => g.table); const was = [await tables(a), await tables(b)]; const r = await a.color("blue", { part: "shirt" }); const now = [await tables(a), await tables(b)]; const piece = r.perShader[0].piece; await a.restoreMaterials(); const back = await tables(a); log(r.state, r.perShader, was, now, back); return r.state === "verified" && now[0].filter((t, i) => t !== was[0][i]).length === 1 && String(now[1]) === String(was[1]) && String(back) === String(was[0]) && piece === 0; } finally { await a.delete(); await b.delete(); }',
  },
  {
    name: 'game: of somebody with paint and hair colours in their list, the printed shirt that is asked for is the one that is dyed',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(), a = await spawn.ped("cs_brian_heder", { at: [p[0] + 5, p[1], p[2]] }); try { await a.wearLook(0); await a.freeze(true); const read = async () => (await a.materials({ params: false, textures: false })).woven; await until(async () => (await read())?.length >= 3, { timeout: 8000 }); const was = await read(), r = await a.color("red", { part: "shirt" }), now = await read(), changed = now.filter((g, i) => g.table !== was[i].table); await a.restoreMaterials(); log(r.state, r.perShader, was, now); return r.state === "verified" && /print/.test(r.perShader[0].via) && r.perShader.length === 1 && r.perShader[0].name === "shirt" && changed.length === 1 && changed[0].piece === r.perShader[0].piece && changed[0].category === "0x1B3E549C"  /* shirts */; } finally { await a.delete(); }',
  },
  {
    name: 'game: leather boots and a hat keep the color when the game builds the body anew',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(), a = await spawn.ped("ie_rncow_m_00", { at: [p[0] + 5, p[1], p[2]] }); try { await a.wearLook(0); await a.freeze(true); await sleep(1500); const ours = async () => (await a.materials({ params: false })).shaders.filter(s => s.textures.some(t => t.overridden)).length; const r = await a.color("#C81E1E"), given = await ours(), worn = (await looks.worn(a)).pieces, watch = worn.find(x => /watch/i.test(x.category)) ?? worn.at(-1); await looks.takeOff(a, watch.item); const t = Date.now(); await sleep(150); let now = 0; while ((now = await ours()) < given && Date.now() - t < 3000) await sleep(100); await sleep(500); const later = await ours(), took = await a.restoreMaterials(), left = await ours(); log(r.state, { given, now, later, left }, took.state); return given >= 3 && now >= given && later >= given && left === 0; } finally { await a.delete(); }',
  },
  {
    name: 'game: from changes one color of a printed shirt, and says when the shirt has none of it',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(), a = await spawn.ped("cs_facetat", { at: [p[0] + 5, p[1], p[2]] }); try { await a.freeze(true); await sleep(1500); const r = await a.color("#2850C8", { part: "shirt", from: "red" }); await a.restoreMaterials(); const none = await a.color("red", { part: "shirt", from: "#8000FF" }); await a.restoreMaterials(); log(r.state, r.perShader, none.state, none.perShader); return r.state === "verified" && /print/.test(r.perShader[0].via) && none.state === "unsupported" && /neither its print/.test(none.perShader[0].why); } finally { await a.delete(); }',
  },
];
