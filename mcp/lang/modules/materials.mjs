// Runtime material inspection, per-instance shaderGroup cloning, constant editing, and GPU texture swapping
// (addon/src/engine/materials.cpp).
//
// Name table policy:
//   The 860 shader preset names and 76 parameter names from presets.spsdb are NOT tracked in git.
//   Generate mcp/knowledge/data/material-names.json on your machine with:
//     node tools/data/extract-material-names.mjs
//   When present, this module enriches every hash with its name and lets callers select shaders/params by name.
//   When absent, reading and explicit edits still work by 0xXXXXXXXX hash and core families (glass, emissive, ...). A colour
//   for a whole material needs the name: it tells car paint, labels and cloth from the rest. Without it that is refused.
import fs from 'node:fs';
import path from 'node:path';
import { noLostOptions } from '../given.mjs';
import { colourNamed } from '../colour_names.mjs';
import { fileURLToPath } from 'node:url';

const NAMES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'knowledge', 'data', 'material-names.json');
const EXTRACT_HINT = 'material name table not generated yet (showing hashes and core names only) — run: node tools/data/extract-material-names.mjs';

let _nameTable = null;
function loadNameTable() {
  if (_nameTable?.loaded) return _nameTable;  // made while Auteur runs: found at the next look
  const tbl = {
    loaded: false,
    shaders: Object.create(null),
    params: Object.create(null),
    shaderNameToHashes: Object.create(null),
    paramNameToHash: Object.create(null),
  };
  try {
    if (fs.existsSync(NAMES_PATH)) {
      const raw = JSON.parse(fs.readFileSync(NAMES_PATH, 'utf8'));
      if (raw && typeof raw.shaders === 'object') {
        for (const [h, nm] of Object.entries(raw.shaders)) {
          const key = h.toUpperCase();
          tbl.shaders[key] = nm;
          const low = String(nm).toLowerCase();
          (tbl.shaderNameToHashes[low] ||= []).push(key);
        }
      }
      if (raw && typeof raw.params === 'object') {
        for (const [h, nm] of Object.entries(raw.params)) {
          const key = h.toUpperCase();
          tbl.params[key] = nm;
          tbl.paramNameToHash[String(nm).toLowerCase()] = key;
        }
      }
      tbl.loaded = true;
    }
  } catch {
    // Fall back cleanly to hashes + core addon names
  }
  _nameTable = tbl;
  return tbl;
}

function classifyRole(name) {
  const s = String(name || '').toLowerCase();
  if (!s) return 'unknown';
  if (s.includes('glass') || s.includes('window')) return 'glass';
  if (s.includes('emissive')) return 'emissive';
  if (s.includes('decal')) return 'decal';
  if (s.includes('vehicle')) return 'vehicle';
  if (s.includes('ped') || s.includes('cloth') || s.includes('hair')) return 'ped';
  if (s.includes('water')) return 'water';
  if (s.includes('foliage') || s.includes('tree') || s.includes('grass')) return 'foliage';
  return 'surface';
}

const COLOURS = {
  pink: [1.0, 0.2, 0.7, 1.0],
  hotpink: [1.0, 0.08, 0.58, 1.0],
  magenta: [1.0, 0.0, 1.0, 1.0],
  red: [1.0, 0.05, 0.05, 1.0],
  orange: [1.0, 0.45, 0.0, 1.0],
  yellow: [1.0, 0.9, 0.05, 1.0],
  green: [0.05, 0.9, 0.2, 1.0],
  cyan: [0.0, 0.95, 1.0, 1.0],
  blue: [0.08, 0.35, 1.0, 1.0],
  purple: [0.6, 0.1, 1.0, 1.0],
  white: [1.0, 1.0, 1.0, 1.0],
  black: [0.02, 0.02, 0.02, 1.0],
  gold: [1.0, 0.8, 0.15, 1.0],
};

// Built-in solid-colour swatch props in GTA VI whose DiffuseTex can be swapped onto unlit standard / glass shaders.
// Spawned briefly out of sight, copied via grmShader::SetTexture (which AddRefs the external texture ref), then deleted.
const SWATCH_MODELS = {
  pink:    { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.2, 0.7] },
  hotpink: { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.08, 0.58] },
  magenta: { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.0, 1.0] },
  red:     { model: 'le_led_diode_02_red', rgb: [1.0, 0.05, 0.05] },
  orange:  { model: 'prop_am_cs_icecream_scoop_01a', rgb: [1.0, 0.45, 0.0] },
  yellow:  { model: 'le_led_diode_02_yellow', rgb: [1.0, 0.9, 0.05] },
  green:   { model: 'mint_ky35_hse1b_new_wall_green', rgb: [0.05, 0.9, 0.2] },
  cyan:    { model: 'mint_ky35_hse1b_new_wall_blue', rgb: [0.0, 0.95, 1.0] },
  blue:    { model: 'mint_ky35_hse1b_new_wall_blue', rgb: [0.08, 0.35, 1.0] },
  purple:  { model: 'prop_am_card_joh_blue_purple_01a', rgb: [0.6, 0.1, 1.0] },
  gold:    { model: 'prop_am_card_clbfut_badge_gold_01a', rgb: [1.0, 0.8, 0.15] },
  white:   { model: 'prop_am_cs_icecream_scoop_02a', rgb: [1.0, 1.0, 1.0] },
  black:   { model: 'le_screen_b_ocean_view_hotel_01', rgb: [0.02, 0.02, 0.02] },
};

export function parseColour(c, where, GtaError) {
  if (typeof c === 'string') {
    const key = c.toLowerCase().replace(/[\s_-]/g, '');
    if (Object.hasOwn(COLOURS, key)) return { rgba: COLOURS[key], name: key };
    const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
    if (m) {
      const hex = m[1];
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = m[2] ? parseInt(m[2], 16) / 255 : 1.0;
      return { rgba: [r, g, b, a], name: null };
    }
    const named = colourNamed(c); if (named) return { rgba: [...named.map(v => v / 255), 1], name: null };
    throw new GtaError(`${where}: unknown colour "${c}". Give a name (${Object.keys(COLOURS).join(', ')}, navy, dark green, light blue and the like), "#RRGGBB", or [r, g, b] / [r, g, b, a].`);
  }
  if (Array.isArray(c) && (c.length === 3 || c.length === 4) && c.every(Number.isFinite)) {
    const anyGt1 = c.slice(0, 3).some(x => x > 1);
    const scale = anyGt1 ? 1 / 255 : 1;
    const rgba = [c[0] * scale, c[1] * scale, c[2] * scale, c.length === 4 ? (anyGt1 && c[3] > 1 ? c[3] / 255 : c[3]) : 1.0];
    return { rgba, name: null };
  }
  throw new GtaError(`${where}: colour must be a colour name, "#RRGGBB", or [r, g, b] / [r, g, b, a], got ${JSON.stringify(c)}.`);
}

function pickSwatch(parsed) {
  if (parsed.name && SWATCH_MODELS[parsed.name]) {
    return { colorName: parsed.name, ...SWATCH_MODELS[parsed.name], exact: true };
  }
  const [r, g, b] = parsed.rgba;
  let best = null;
  let bestD = Infinity;
  for (const [k, s] of Object.entries(SWATCH_MODELS)) {
    const dr = r - s.rgb[0], dg = g - s.rgb[1], db = b - s.rgb[2];
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) { bestD = d; best = { colorName: k, ...s, exact: false }; }
  }
  return best;
}

// Where a shader keeps its colour, from the parameters in the game's effect databases (shaders.rpf) and from putting a flat
// colour in each slot of a live prop and looking which one shows.
//   base     the colour itself. Layered shaders have one for each layer and no "DiffuseTex".
//   overlay  dirt and wear laid over it: the same colour there, or it stays visible as stains.
//   factor   the palette a prop's tint and a vehicle's paint pick from; the colour is multiplied with it. It is one-dimensional
//            (a flat picture in it reads as black), so it takes the palette of WHITE_PALETTE, which is white all over.
export const COLOUR_SLOTS = {
  base: { '0xC8E8C282': 'DiffuseTex', '0x346394EA': 'layer 1', '0x7D4F12E2': 'layer 2', '0x1BFEA9D3': 'layer 3', '0x694D88E2': 'layer 4' },
  overlay: { '0x0DF47048': 'DiffuseTex2', '0x7485DAFB': 'DirtDiffuseTex' },
  factor: { '0x2C8D7182': 'TintPaletteTex' },
};
const WHITE_PALETTE = 'mint_art_canvas_03a';
// The layered paint of a car's parts mixes its colour from paint numbers and lists of its own, unless this value is 1: then
// from its textures, as every other layered material (seen on bonnets, exhausts, rims and a covered scooter; back at 0 the
// colour is gone). Its slot 0x2BB2EDE8 is a mask whose blue says how light the paint is: with the colour in it red came out black.
const OWN_TEXTURES = '0x5F88DAE9';
// Kinds that keep their colour where neither a value nor a texture reaches it: in the points of the model, in arrays of
// textures, in a list of cloths. A copy of the plain material of WHITE_PALETTE's prop takes their place on this one thing.
const REPLACED = /slod|uber|^ped_standard.*muv/, PLAIN = { base: ['0xC8E8C282'], overlay: [], factor: [] };
// Kinds that have a picture and never show a change to it: a card's foil, a hair clip (which draws nothing at all away from a
// head) and flowing water. They get that plain material too; own says where their picture is, for who wants it kept.
const HIDDEN = /^standard_(fluorescence_alpha|hair_accessory|alpha_water)$/;
// Fur is drawn with the model's own material, whatever this one thing has: a colour reaches every thing of its model or none.
const OF_THE_MODEL = /^standard_fur$/, FUR = 'fur is drawn with the material of its model: every thing of this model changes';
// A liquid is seen through: what it scatters back and what it swallows on a metre of the way, for red, green and blue. The
// game reads both from the model's own material, never from a copy (a copy replaced altogether changes nothing), so every
// thing of that model changes with it.
const LIQUID = { scatter: '0x2C64469D', extinction: '0x701C8911' }, LIQUID_DENSITY = 400;
const linear = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const NO_NAME = 'this machine has no list of material names yet, and without the name a car\'s paint or a label cannot be told from a plain surface: run node tools/data/extract-material-names.mjs once (it reads your own game files; docs/install.md)';
const EMISSIVE_RGB = '0X7AB0FD74';
// What multiplies the colour of a light: its picture, the two that move over it, and its tint palette. A green sign stays green
// under pink and a yellow tube turns red, until all of them are white. EmissiveTex says where and how bright the light is: with
// plain white in it a sign burns out to a white plane, so it stays, but for the one kind where it is itself coloured (the
// sphere of the UFO's sun): that one gets a plain grey. The see-through kind can have a tint in the points of the model.
const GLOW_GREY = { kind: 'standard_emissive_animated_3lyr', slot: '0x8E0D63EE', hex: '#808080' }, GLOW_INKED = 'standard_emissive_layer_alpha';
const GLOW_SLOTS = ['0xC8E8C282', '0xE5B043D3', '0x5737DCCA'];
const GLOW_PICTURE = `its picture multiplies the colour of the light`;
const slotKey = t => '0x' + String(t.paramHash).slice(2).toUpperCase();
const colourHex = rgba => '#' + rgba.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
// What can be done to one shader of entity.materials() to give it any colour: { via, base, overlay, factor } or { why }.
// set: values that have to be 1 for it. kind: what the entity is (entity.materials().kind; palette.mjs writes it on the shader as of).
export function colourPlan(s, named = loadNameTable().loaded, kind = s.of ?? null) {
  const of = kind => (s.textures || []).filter(t => t.bound && COLOUR_SLOTS[kind][slotKey(t)]).map(slotKey);
  const has = h => (s.params || []).some(p => [p.hash, p.semanticHash].some(x => String(x || '').toUpperCase() === h.toUpperCase()));
  const base = of('base'), glows = has(EMISSIVE_RGB), name = String(s.name || s.hash || '');
  if (/vehicle/.test(name) && kind === 'vehicle') return { via: null, why: 'the paint and trim of a vehicle are the game\'s own to change: use vehicle.paint(colour, { exact: true })' };
  // A lit material shows its emissive colour times its pictures, so those become white.
  if (glows) return { via: 'glow', base: (s.textures || []).filter(t => t.bound).map(slotKey).filter(k => GLOW_SLOTS.includes(k)), overlay: [], factor: of('factor'), ...(name === GLOW_GREY.kind ? { grey: GLOW_GREY.slot } : {}) };
  if (base.length && !s.name) return { via: null, why: named ? 'a material whose name is not known: what its textures do was never looked at' : NO_NAME };
  if (HIDDEN.test(name) && kind !== 'ped') return { via: 'replace', ...PLAIN, ...(base.length && !/water/.test(name) ? { own: base } : {}) };
  if (base.length) return { via: 'texture', base, overlay: of('overlay'), factor: of('factor'), ...(OF_THE_MODEL.test(name) ? { shared: true, tinted: FUR } : {}), ...(has(OWN_TEXTURES) ? { set: [OWN_TEXTURES] } : {}) };
  // Letters and plaques: their shapes are the texture, their colour is read from the palette.
  if (name === 'distance_map' && of('factor').length) return { via: 'palette', base: [], overlay: [], factor: of('factor') };
  if (name === 'water_bucket' && has(LIQUID.scatter) && has(LIQUID.extinction)) return { via: 'liquid', base: [], overlay: [], factor: [], shared: true };
  if (REPLACED.test(name) && kind !== 'ped') return { via: 'replace', ...PLAIN };
  return { via: null, why: name !== 'radar' && !(s.textures || []).length && !(s.params || []).length ? 'the shader has neither textures nor values'
    : /terrain/.test(name) ? 'its layers are arrays of textures: a single picture does not fit in the slot'
    : /muv/.test(name) ? 'woven cloth on a person: the game mixes its colours from a list of cloths, it has no texture of its own and its tintOverride changes nothing'
    : /cpv|vertex/.test(name) ? 'its colour is stored in the points of the model'
    : /^signs/.test(name) ? 'numbers that the game writes itself, in an ink stored in the points of the model: none of its values and textures changes it, and any other material draws a block in their place'
    : /distance_map/.test(name) ? 'letters without a palette of their own'
    : name === 'radar' ? 'an icon of the map: it has neither textures nor values in the world, and with another material in its place nothing is drawn'
    : /water/.test(name) ? 'water has no base colour' : 'none of its textures holds its colour' };
}

// Swatches are source models, not measured RGB. Several labels share one model.
export function describeSwatch(parsed) {
  const { model, colorName } = pickSwatch(parsed);
  return { model, label: colorName, labels: Object.keys(SWATCH_MODELS).filter(k => SWATCH_MODELS[k].model === model) };
}

function enrichInspectValue(v, onlyNamed) {
  const tbl = loadNameTable();
  if (Array.isArray(v.shaders)) {
    for (const s of v.shaders) {
      const shKey = typeof s.hash === 'string' ? s.hash.toUpperCase() : null;
      if (!s.name && shKey && tbl.shaders[shKey]) {
        s.name = tbl.shaders[shKey];
        s.role = classifyRole(s.name);
      }
      if (Array.isArray(s.textures)) {
        for (const t of s.textures) {
          const ph = typeof t.paramHash === 'string' ? t.paramHash.toUpperCase() : null;
          if (!t.paramName && ph && tbl.params[ph]) t.paramName = tbl.params[ph];
        }
      }
      if (Array.isArray(s.params)) {
        for (const p of s.params) {
          const ph = typeof p.hash === 'string' ? p.hash.toUpperCase() : null;
          const sh = typeof p.semanticHash === 'string' ? p.semanticHash.toUpperCase() : null;
          if (!p.name && ph && tbl.params[ph]) p.name = tbl.params[ph];
          else if (!p.name && sh && tbl.params[sh]) p.name = tbl.params[sh];
        }
        if (onlyNamed) s.params = s.params.filter(p => !!p.name);
      }
    }
  }
  if (!tbl.loaded) {
    v.warnings = [...(v.warnings || []), EXTRACT_HINT];
  }
  return v;
}

function enrichChangeList(list) {
  const tbl = loadNameTable();
  if (!tbl.loaded || !Array.isArray(list)) return;
  for (const c of list) {
    if (c.shaderHash && tbl.shaders[c.shaderHash.toUpperCase()] && /^0x/i.test(String(c.shader || ''))) {
      c.shader = tbl.shaders[c.shaderHash.toUpperCase()];
    }
    if (c.paramHash && tbl.params[c.paramHash.toUpperCase()] && /^0x/i.test(String(c.param || ''))) {
      c.param = tbl.params[c.paramHash.toUpperCase()];
    }
  }
}

export function matchShaderLocal(s, sel) {
  if (sel === undefined || sel === null) return true;
  if (Array.isArray(sel)) return sel.some(x => matchShaderLocal(s, x));
  if (typeof sel === 'number') return s.index === sel;
  if (typeof sel === 'string') {
    const q = sel.trim().toLowerCase();
    if (!q || q === 'all' || q === '*') return true;
    if (q.startsWith('0x')) return String(s.hash || '').toLowerCase() === q;
    if (q === String(s.role || '').toLowerCase()) return true;
    const nm = String(s.name || '').toLowerCase();
    if (nm && (nm === q || nm.includes(q))) return true;
  }
  return false;
}

function resolveParamArg(param) {
  if (typeof param !== 'string') return param;
  const q = param.trim().toLowerCase();
  if (q.startsWith('0x')) return param;
  const tbl = loadNameTable();
  if (tbl.loaded && tbl.paramNameToHash[q]) return tbl.paramNameToHash[q];
  return param;
}

function isEntityLike(x) {
  if (!x) return false;
  if (typeof x === 'object' && (typeof x.handle === 'string' || typeof x._handle === 'string' || typeof x.pos === 'function')) return true;
  if (typeof x === 'string' && /^\d+:0x[0-9a-f]+$/i.test(x.trim())) return true;
  return false;
}

export const api = [
  {
    name: 'Entity.materials',
    sig: 'entity.materials({ params = true, textures = true, onlyNamed = false } = {})',
    returns: '{ entity, kind, drawable, shaderGroup, sharedShaderGroup, clonedInstance, shaderCount, sharedModel, perInstance, shaders: [{ index, name, hash, role, textures, params }], woven?, elapsedUs, state }',
    tags: ['material', 'materials', 'shader', 'shaders', 'glass', 'window', 'texture', 'tintOverride', 'inspect', 'colour', 'color'],
    required: ['shaderCount', 'shaders'],
    summary: 'Reads the live shaders, texture bindings (including texObj/extRef and dimensions) and decoded constant parameters of an entity from its active grmShaderGroup (either its per-instance clone via GetClonedSg @ 0x05094FA0 or its shared drawable grmShaderGroup). Shader and parameter names come from mcp/knowledge/data/material-names.json (generate with `node tools/data/extract-material-names.mjs`); works by 0x hash and core families even without that file. Also reports perInstance capabilities (clonedShaderGroup, canCloneShaderGroup, hasTintEffect, tintIndex, hasMaterialOverrideComponent). On a person the list goes on over each body part and garment (piece: its number; lod: which of the game\'s three sets of that piece it is in); those shaders belong to that one person, so nothing is cloned for them. woven: the garments made of threads instead of a picture ({ piece, category: its hash as in ped.metaped(), table: what it is drawn with, coloured }).',
    example: 'const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); return m.shaders.map(s => ({ i: s.index, name: s.name, role: s.role }))',
  },
  {
    name: 'Entity.setMaterial',
    sig: 'entity.setMaterial({ shader, param, value: any, color, texture: name | entity | object, replace: name | entity | object, tint: number, scope = "auto", path = "auto" })',
    returns: '{ entity, asked?, colour?, route, perShader?: [{ shader, name, result: "exact" | "nearest" | "multiplied" | "left alone" | "not possible" | "failed", via?, slots?, why? }], path, scope, scopeNote, clonedInstance, changedCount, confirmed, changes, swatchModel?, state, reason? }',
    tags: ['material', 'shader', 'glass', 'window', 'pink', 'colour', 'color', 'recolour', 'texture', 'swap', 'instance', 'tint', 'glow', 'emissive', 'setMaterial', 'any colour', 'exact colour', 'rgb', 'hex', 'paint a prop', 'dye clothes', 'colour of a shirt', 'skin colour'],
    required: ['path', 'scope'],
    changes: 'clones the entity\'s grmShaderGroup per-instance (default) and changes a shader parameter or texture binding with 2-frame readback',
    summary: 'Changes a material colour, constant parameter, or texture binding on an entity and verifies it 2 frames later. For another colour with the grain, weave, holes and see-through glass kept, use entity.color("dark green"); color here is one flat colour. ' +
      'scope: "auto" (default — clones this entity\'s own grmShaderGroup via CloneForDh @ 0x00953A00 when supported so ONLY this instance changes, falling back to "shared" otherwise), "instance" (requires per-instance clone), or "shared" (modifies the model\'s shared grmShaderGroup, affecting every instance of that model). ' +
      'shader: index, role ("glass", "emissive", "surface", "all"), preset name substring ("standard_glass_breakable", "standard_emissive_layer"), 0x hash, or array of them. ' +
      'color (or colour): ANY colour: "#RRGGBB", [r, g, b] (0..255 or 0..1) or a name. Without shader every material of the entity takes it: props, building pieces, and on a person the skin, head, eyes, shoes and whatever else has a texture of its own (perShader and entity.materials() number them; piece says which one). Woven clothes (shaders with "muv" in the name: most shirts, jackets, skirts, trousers) are "not possible": put on another garment instead (wardrobe). perShader says for each shader what was done: result "exact" (via "texture": a texture of exactly that RGB, within 2 of 255, in the slot that holds its colour, one for each layer, also over its dirt, with a white palette in place of its own tint; via "emissive colour": the light\'s own RGB, with white in place of its picture and palette; to keep a sign\'s picture and only tint it: { shader, param: "0x7AB0FD74", value: [r, g, b] } with 0..1), "nearest" (vicerpf or the game files are missing: the closest of the game\'s plain props, swatchModel; the state is then "partial", asked is your colour and colour about the one that was bound), "left alone" (labels and stains over a surface, unless you name their shader: they fill to squares, and the result is "multiplied": the model\'s ink darkens them) or "not possible" with why (vehicles: use vehicle.paint; letters the game draws itself; distant stand-ins; materials without a known name: run node tools/data/extract-material-names.mjs once). How it looks still depends on light and gloss. A flat texture is solid: glass turns opaque and the holes of a fence, a decal or leaves are filled; pick the shaders if you want those left. ' +
      'Also: parts of cars that are props; distant stand-ins, large rubbish skips and woven bags or phone cases get a plain material of the colour in place of their own (via "plain material in its place": weave and relief go); letters of signs and plaques take it in their palette; a liquid takes it for every thing of its model (result "multiplied", scope "model_shared"). Not possible: numbers printed by the game (shader "signs"), icons of the map ("radar"), the paint of real vehicles (vehicle.paint). ' +
      'replace: { from: entityOrModelName, sourceShader? } puts another thing\'s material in the place of this one\'s. ' +
      'texture: { from: entityOrModelName, slot?: "DiffuseTex"|0|hash, sourceShader?, sourceSlot? } explicitly copies a texture binding from another entity or model (spawning and cleaning up a temporary source prop if a model name is given). texture: { gain: [r, g, b] } multiplies the material\'s own picture (0 to 64 each, in light; through its tint palette), and { gains: [[r, g, b], ...] } does it for each tint of that palette apart; texture: { pixels: { file, width, height, levels, format: "rgba8" | "bc7" }, slot? } puts in a picture of your own from a file of plain texels, powers of two from 4 to 4096. ' +
      'param + value: sets a named or hashed constant parameter via grmShader::SetVar @ 0x04F96890. ' +
      'tint: integer palette index (per-instance SET_OBJECT_TINT_INDEX). ' +
      'Cloned shaderGroups and shared overrides are released automatically on entity.restoreMaterials(), entity deletion (~fwDrawData), and addon shutdown; shared overrides, and changes to things the game placed, also when the client that set them last goes: then the game\'s own look returns, not a colour from before (what Auteur spawned keeps its look when the client goes). On a person every change is lost when the game builds the body anew: the camera comes much nearer or goes away (level of detail), or the clothes change. Set up the shot first, then colour. A prop of the game itself loses them when it streams out (the player goes far away); things you made keep them.',
    example: 'const c = await spawn.model("prop_am_con_crate_01a"); const r = await c.setMaterial({ color: "#3FA7D6" }); return r.perShader',
  },
  {
    name: 'Entity.restoreMaterials',
    sig: 'entity.restoreMaterials({ param } = {})',
    returns: '{ entity, restored, stale, failed, remaining, items, state }',
    tags: ['material', 'restore', 'reset', 'undo', 'shader'],
    changes: 'releases the entity\'s cloned grmShaderGroup (or restores saved shared overrides)',
    summary: 'Restores an entity\'s materials: if the entity has a per-instance cloned grmShaderGroup created by setMaterial, releases it via RemoveClonedSg (0x05238060) so the entity reverts immediately to the untouched shared model; also restores any shared-scope constant or texture overrides on its shaders. Pass { param } to restore a single parameter. A tint is not taken back: set the number it had again (setMaterial({ tint: 0 })). It takes back every change on this entity, whoever made it, and never one on another (a shared-scope change belongs to the model, so any copy gives it back). An entity that no longer exists is refused. When a client goes, only the changes it was the last to make are taken back.',
    example: 'const g = await spawn.model("prop_am_con_crate_01a"); await g.setPicture("#3FA7D6"); return await g.restoreMaterials()',
  },
  {
    name: 'materials',
    sig: 'materials.overrides()  |  materials.restoreAll()',
    returns: '{ count, clonedInstances, overrides }  |  { restored, stale, failed, remaining, items, state }',
    tags: ['material', 'materials', 'overrides', 'restore', 'reset', 'shader'],
    summary: 'Session-wide inspection and cleanup of active per-instance shaderGroup clones and shared-shader overrides. materials.overrides() lists every active clone and shared override; materials.restoreAll() releases and restores all of them immediately, those of other clients too: to undo your own work, restore the entities you changed.',
    example: 'log(await materials.overrides()); return await materials.restoreAll()',
  },
];

export function install(ctx) {
  const { req, handleOf, GtaError, me, globals } = ctx;

  const ask = async (name, params, opts) => {
    // A colour is many requests with things that are gone afterwards: scene.keep gets the whole call told instead (setMaterial).
    const r = await req(name, name === 'materials.set' ? { ...params, noted: false } : params, opts);
    if (r && (r.state === 'unsupported' || r.state === 'failed' || r.state === 'refused' || r.state === 'timed_out' || r.ok === false)) {
      throw new GtaError(`${name}: ${r.state || 'failed'}${r.reason ? ' - ' + r.reason : ''}`);
    }
    const v = r && r.value !== undefined ? r.value : {};
    return {
      ...v,
      ok: true,
      state: r.state,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.warnings && r.warnings.length ? { warnings: r.warnings } : {}),
    };
  };

  // The plain material on these shaders of one thing (entity.color puts their own picture on it).
  ctx.plainMaterial = (entity, shader) => withTempModel(WHITE_PALETTE, async tmp => ask('materials.set', { entity, shader, replace: { from: await handleOf(tmp) } }));
  const INNER = Symbol('setMaterial');
  const noteWhole = async (entity, spec) => {
    const told = v => (isEntityLike(v) ? v.handle ?? v.id : Array.isArray(v) ? v.map(told) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, told(x)])) : v);
    try { await req('scene.note', { entity: await handleOf(entity), req: { op: 'setMaterial', ...told(spec) } }); } catch { /* an addon from before it: only scene.back misses it */ }
  };

  const withTempModel = async (modelName, fn) => {
    const p = await me.pos();
    const tmp = await globals.spawn.model(modelName, { at: [p[0] + 4, p[1], p[2] - 8] });
    let result, failure;
    try {
      // What it holds is there when its textures read bound and the same three times in a row: a few frames, and 400 ms at most.
      for (let t0 = Date.now(), was = '', same = 0; same < 2 && Date.now() - t0 < 400;) {
        const tex = (await tmp.materials({ params: false }).catch(() => null))?.shaders?.flatMap(s => s.textures || []) ?? [];
        const now = tex.length && tex.every(t => t.bound) ? JSON.stringify(tex) : '';
        same = now && now === was ? same + 1 : 0; was = now;
      }
      result = await fn(tmp);
    } catch (e) { failure = e; }
    // A verified binding does not guarantee we cleaned up the temporary source.
    try {
      const removed = await tmp.delete();
      if (!removed?.deleted) throw new Error(removed?.reason || 'deletion not confirmed');
    } catch (e) {
      const problem = `temporary swatch ${tmp.handle}: ${e.message}`;
      if (failure) {
        const err = new GtaError(`${failure.message}; ${problem}`);
        err.temporarySource = tmp.handle;
        throw err;
      }
      return { ...result, state: 'partial', temporarySource: tmp.handle,
        warnings: [...(result.warnings || []), problem] };
    }
    if (failure) throw failure;
    return result;
  };

  // Gives the shaders one colour and says for each what was done: exact, nearest or not possible, and why. Null when there
  // is no shader to work on, so that the caller's own error names what the entity has.
  async function recolour(entity, shaders, parsed, spec, kind) {
    if (!shaders.length) return null;
    // Labels, stamps and stains lie over a surface as see-through pictures, printed in an ink the model's points hold. Filled
    // with one colour they become squares, most of them black, so they stay unless they are asked for or are all there is.
    const label = s => /decal/.test(s.name || ''), all = shaders.map(s => ({ s, ...colourPlan(s, undefined, kind) })), leave = spec.shader === undefined && all.some(p => p.via && !label(p.s));
    const plans = all.map(p => leave && p.via && label(p.s) ? { s: p.s, via: null, kept: true, why: 'a label or stain laid over the surface: name its shader to fill it, in this colour times its own ink' } : p), glowing = plans.filter(p => p.via === 'glow'), lettered = plans.filter(p => p.via === 'palette'), liquids = plans.filter(p => p.via === 'liquid'), replaced = plans.filter(p => p.via === 'replace');
    const base = { entity, ...(spec.scope !== undefined ? { scope: String(spec.scope) } : {}), ...(spec.path !== undefined ? { path: String(spec.path) } : {}) };
    const answers = [], warnings = [], hex = colourHex(parsed.rgba);
    const send = async body => { const v = await ask('materials.set', { ...base, ...body }); enrichChangeList(v.changes);
      // What was bound has to be the texture that was asked for: an answer that names another source confirms nothing.
      if (body.texture && v.source) for (const c of v.changes || []) if (c.askedTexObj !== v.source.texObj) c.confirmed = false;
      answers.push(v); return v; };
    if (glowing.length) await send({ shader: glowing.map(p => p.s.index), color: parsed.rgba });
    if (glowing.some(p => p.base.length || p.factor.length)) {
      const white = async (from, kind) => { for (const slot of new Set(glowing.flatMap(p => p[kind]))) { await send({ shader: glowing.filter(p => p[kind].includes(slot)).map(p => p.s.index), texture: { from, slot, sourceSlot: kind === 'factor' ? slot : '0xC8E8C282' } }); bound = true; } };
      let bound = false, why = 'no texture can be made here';
      if (ctx.flatColour) try {
        await ctx.flatColour('#FFFFFF', tmp => white(tmp.handle, 'base'));
        if (glowing.some(p => p.factor.length)) { const v = await withTempModel(WHITE_PALETTE, async tmp => { await white(await handleOf(tmp), 'factor'); return { state: 'verified' }; }); if (v.temporarySource) answers.push(v); }
        const grey = glowing.filter(p => p.grey).map(p => p.s.index); if (grey.length) await ctx.flatColour(GLOW_GREY.hex, tmp => send({ shader: grey, texture: { from: tmp.handle, slot: GLOW_GREY.slot, sourceSlot: '0xC8E8C282' } }));
        why = null;
      } catch (e) { if (bound) throw e; why = e.message; }
      for (const p of glowing) if (p.s.name === GLOW_INKED) p.tinted = 'see-through light: the points of the model can hold a tint that multiplies it (the ghost ship takes the colour purely, the flames of the UFO\'s sun stay blue): look at the picture';
      if (why) for (const p of glowing) p.tinted = `${GLOW_PICTURE}, and it could not be made white: ${why}`;
    }
    let nearest = null, source = null;
    // The addon says no where it cannot (the simulator, another build): those stay as they are, with its reason, and the rest goes on.
    const attempt = async (some, work) => { if (some.length) try { await work(some.map(p => p.s.index)); } catch (e) { for (const p of some) Object.assign(p, { via: null, why: e.message.replace(/^materials\.set: \w+ - /, '') }); } };
    await attempt(lettered, shader => send({ shader, texture: { palette: parsed.rgba.slice(0, 3), slot: lettered[0].factor[0] } }));
    if (spec.scope !== undefined && !/shared/.test(spec.scope)) for (const p of plans) if (p.tinted === FUR) Object.assign(p, { via: null, why: FUR + ', so leave scope out' });
    await attempt(liquids, async shader => {
      if (spec.scope !== undefined && !/shared/.test(spec.scope)) throw new Error('a liquid is drawn with the material of its model, whatever this one thing has: leave scope out, and every thing of the model changes');
      const rgb = parsed.rgba.slice(0, 3).map(linear);
      await send({ shader, param: LIQUID.scatter, value: rgb.map(v => v * LIQUID_DENSITY), scope: 'shared' });
      await send({ shader, param: LIQUID.extinction, value: [LIQUID_DENSITY, LIQUID_DENSITY, LIQUID_DENSITY], scope: 'shared' });
    });
    await attempt(replaced, shader => withTempModel(WHITE_PALETTE, async tmp => { await send({ shader, replace: { from: await handleOf(tmp) } }); return { state: 'verified' }; }));
    for (const value of new Set(plans.flatMap(p => p.via === 'texture' && p.set || []))) await attempt(plans.filter(p => p.set?.includes(value)), shader => send({ shader, param: value, value: 1 }));
    const textured = plans.filter(p => p.via === 'texture' || p.via === 'replace');
    if (textured.length) {
      // One bind for each slot name, for all the shaders that have it. The first makes the entity's own copy of its materials.
      const bind = async (from, kinds) => {
        const slots = new Map();
        for (const p of textured) for (const k of kinds) for (const slot of p[k]) (slots.get(slot) ?? slots.set(slot, []).get(slot)).push(p.s.index);
        for (const [slot, all] of slots) for (const shared of [false, true]) {
          const shader = all.filter(i => !!plans.find(p => p.s.index === i).shared === shared); if (!shader.length) continue;
          const v = await send({ shader, texture: { from, slot, sourceSlot: kinds[0] === 'factor' ? slot : '0xC8E8C282' }, ...(shared ? { scope: 'shared' } : {}) }); source ??= v.source ?? null;
        }
      };
      let exact = null;
      if (ctx.flatColour) try {
        // The plain prop for the factor is made while the game reads the colour, and bound after it, as before.
        const flat = ctx.flatColour(hex, tmp => bind(tmp.handle, ['base', 'overlay']));
        const both = await Promise.allSettled([flat, ...(textured.some(p => p.factor.length) ? [withTempModel(WHITE_PALETTE, async tmp => { await flat; await bind(await handleOf(tmp), ['factor']); return { state: 'verified' }; })] : [])]);
        const bad = both.find(x => x.status === 'rejected'); if (bad) throw bad.reason;
        if (both[1]?.value.temporarySource) answers.push(both[1].value);
        exact = true;
      } catch (e) { if (source) throw e; exact = e.message; }
      if (exact !== true) {
        // No tool or game files to make a texture with: the nearest of the game's own plain things.
        nearest = pickSwatch(parsed);
        const v = await withTempModel(nearest.model, async tmp => {
          await bind(await handleOf(tmp), ['base']);
          return { state: 'verified' };
        });
        if (v.temporarySource) answers.push(v);
        if (exact) warnings.push('no texture of the exact colour could be made: ' + exact);
        if (!nearest.exact) warnings.push(`unlit shader colour approximated using nearest swatch "${nearest.colorName}" (${nearest.model})`);
      }
    }
    const changes = answers.flatMap(v => v.changes || []), ok = i => { const mine = changes.filter(c => c.shaderIndex === i); return mine.length > 0 && mine.every(c => c.confirmed); };
    const perShader = plans.map(({ s, via, base: slots, overlay, factor, why, kept, tinted, grey }) => ({ shader: s.index, name: s.name || s.hash,
      ...(!via ? { result: kept ? 'left alone' : 'not possible', why } : { result: !ok(s.index) ? 'failed' : via === 'liquid' || tinted ? 'multiplied' : via !== 'palette' && via !== 'glow' && nearest ? 'nearest' : via === 'texture' && label(s) ? 'multiplied' : 'exact', ...(ok(s.index) && via === 'texture' && label(s) ? { why: 'a label or stain: the ink in the points of the model multiplies the colour, black ink leaves it black' } : {}), ...(ok(s.index) && tinted ? { why: tinted } : {}), ...(ok(s.index) && via === 'replace' ? { why: 'its own material holds no colour that can be set: a plain one of this colour stands in its place, without its weave, relief and wear' } : {}), ...(ok(s.index) && via === 'liquid' ? { why: 'a liquid: the light on it and what stands behind it show through the colour, and every thing of this model changes' } : {}), via: { liquid: 'what the liquid scatters', glow: 'emissive colour', palette: 'letters\' palette', replace: 'plain material in its place', texture: 'texture' }[via], slots: via === 'glow' ? [EMISSIVE_RGB.replace('X', 'x'), ...(tinted?.startsWith(GLOW_PICTURE) ? [] : [...slots, ...factor, ...(grey ? [grey] : [])])] : via === 'liquid' ? Object.values(LIQUID) : [...slots, ...(nearest ? [] : [...overlay, ...factor])] }) }));
    if (!answers.length) return { entity, ok: false, state: 'unsupported', path: 'none', scope: 'none', asked: hex, colour: null, route: 'none', confirmed: 0, changedCount: 0, changes: [], perShader, reason: `no shader of this selection takes a colour: ${perShader.map(p => `${p.name}: ${p.why}`).join('; ')}` };
    for (const v of answers) for (const w of v.warnings || []) if (!warnings.includes(w)) warnings.push(w);
    if (kind === 'ped' && plans.some(({ s, via }) => via && s.piece != null)) warnings.push('on a person this lasts until the game builds the body anew: when the camera comes much nearer or goes away, or the clothes change. Set up the shot first, then colour, and colour again after a change');
    // The addon's own counts: they must agree with the list of changes.
    const sum = k => answers.reduce((n, v) => n + (v[k] ?? 0), 0);
    const short = nearest && textured.length ? `not exactly ${hex}: the nearest of the game's plain props was bound, "${nearest.colorName}" (${nearest.model}), about ${colourHex(nearest.rgb)} by eye` : null;
    const last = answers.findLast(v => v.scope) ?? answers[0], left = perShader.filter(p => ['not possible', 'failed', 'multiplied'].includes(p.result)), temporary = answers.find(v => v.temporarySource)?.temporarySource;
    return { ...last, state: left.length || short || temporary || answers.some(v => v.state === 'partial') ? 'partial' : 'verified', writes: answers.some(v => v.state === 'partial') ? 'partial' : 'verified', asked: hex, colour: short ? colourHex(nearest.rgb) : hex, route: !textured.length ? glowing.length ? 'emissive_constant' : liquids.length ? 'liquid_colour' : 'palette_colour' : nearest ? 'texture_swatch' : 'texture_colour',
      changes, changedCount: sum('changedCount'), confirmed: sum('confirmed'), perShader, ...(source ? { source } : {}),
      ...(nearest && textured.length ? { swatchModel: nearest.model, swatchColor: nearest.colorName } : {}), ...(temporary ? { temporarySource: temporary } : {}), ...(warnings.length ? { warnings } : {}),
      ...(left.length || short ? { reason: [short, ...left.map(p => `${p.name} (shader ${p.shader}): ${p.why ?? 'read back differently'}`)].filter(Boolean).join('; ') } : {}) };
  }

  const materials = {
    async overrides() {
      const v = await ask('materials.overrides', {});
      enrichChangeList(v.overrides);
      return v;
    },
    async restoreAll() {
      const v = await ask('materials.restore', { all: true });
      enrichChangeList(v.items);
      return v;
    },
  };

  return {
    globals: { materials },
    into: {
      Entity: {
        async materials(opts = {}) {
          const tbl = loadNameTable();
          const wantOnlyNamed = !!opts.onlyNamed;
          const body = { entity: await handleOf(this) };
          if (opts.params !== undefined) body.params = !!opts.params;
          if (opts.textures !== undefined) body.textures = !!opts.textures;
          // When the full name table is loaded in JS, ask the addon for all params and filter after enriching names.
          if (wantOnlyNamed && !tbl.loaded) body.onlyNamed = true;
          const v = await ask('materials.inspect', body);
          // A person's woven clothes have no picture to read: which pieces those are, and the table each is drawn with (woven.cpp).
          const threads = v?.kind === 'ped' ? await req('woven.colour', { entity: body.entity }).catch(() => null) : null;
          const seen = enrichInspectValue(v, wantOnlyNamed && tbl.loaded);
          return threads?.state === 'verified' ? { ...seen, woven: threads.value.garments.map(g => ({ piece: g.garment, category: threads.value.drawn?.find(d => d.piece === g.garment)?.category, table: g.tableBefore, coloured: g.coloured })) } : seen;
        },

        async setMaterial(spec = {}, inner = null) {
          if (inner !== INNER) {
            const r = await this.setMaterial(spec, INNER);
            if (r.ok !== false) await noteWhole(this, spec);
            return r;
          }
          if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
            throw new GtaError('entity.setMaterial({ shader, param, value, color, texture, tint, scope, path }) expects an options object.');
          }
          const known = ['shader', 'param', 'value', 'color', 'colour', 'tint', 'texture', 'replace', 'scope', 'path', 'slot'];
          const unknown = Object.keys(spec).filter(k => !known.includes(k));
          if (unknown.length) {
            throw new GtaError(`entity.setMaterial: unknown field ${unknown.map(k => `"${k}"`).join(', ')}. Allowed: ${known.join(', ')}.`);
          }
          const entHandle = await handleOf(this);

          // 1. Per-instance tint palette index
          if (spec.tint !== undefined) {
            const v = await ask('materials.set', { entity: entHandle, tint: Number(spec.tint) });
            return { ...v, route: 'native_tint_index' };
          }

          // Inspect once so full material-names.json resolution works for shader selectors & colour routing
          const inspected = await this.materials({ params: true, textures: true });
          const matchedShaders = (inspected.shaders || []).filter(s => matchShaderLocal(s, spec.shader));
          const resolvedShader = spec.shader !== undefined
            ? (matchedShaders.length ? matchedShaders.map(s => s.index) : spec.shader)
            : undefined;

          // 1b. Another thing's material in the place of this one's: replace: { from, sourceShader?, sourcePasses? }
          if (spec.replace !== undefined) {
            const other = typeof spec.replace === 'string' || isEntityLike(spec.replace) ? { from: spec.replace } : spec.replace;
            if (!other?.from) throw new GtaError('entity.setMaterial: replace must be { from: entityOrModelName, sourceShader?, sourcePasses? }.');
            const run = async from => { const v = await ask('materials.set', { entity: entHandle, ...(resolvedShader !== undefined ? { shader: resolvedShader } : {}), replace: { ...other, from } }); enrichChangeList(v.changes); return { ...v, route: 'replaced' }; };
            return isEntityLike(other.from) ? run(await handleOf(other.from)) : withTempModel(String(other.from).trim(), async tmp => run(await handleOf(tmp)));
          }

          // 2. Explicit texture swap: texture: { from: entityOrModel, slot?, sourceShader?, sourceSlot? }
          if (spec.texture !== undefined) {
            const tspec = typeof spec.texture === 'string' || isEntityLike(spec.texture)
              ? { from: spec.texture }
              : spec.texture;
            if (tspec && typeof tspec === 'object' && !tspec.from && (tspec.gain || tspec.gains || tspec.pixels)) {
              const v = await ask('materials.set', { entity: entHandle, ...(resolvedShader !== undefined ? { shader: resolvedShader } : {}), ...(spec.scope !== undefined ? { scope: String(spec.scope) } : {}),
                texture: { ...(tspec.gain ? { gain: tspec.gain } : tspec.gains ? { gains: tspec.gains } : { pixels: tspec.pixels }), slot: resolveParamArg(tspec.slot ?? (tspec.pixels ? '0xC8E8C282' : '0x2C8D7182')) } });
              enrichChangeList(v.changes);
              return { ...v, route: tspec.pixels ? 'own_texture' : 'tint_multiplied' };
            }
            if (!tspec || typeof tspec !== 'object' || !tspec.from) {
              throw new GtaError('entity.setMaterial: texture must be { from: entityOrModelName, slot?, sourceShader?, sourceSlot? }.');
            }
            const runSwap = async (srcHandle, sourceModel) => {
              const texBody = { from: srcHandle };
              if (tspec.slot !== undefined) texBody.slot = resolveParamArg(tspec.slot);
              if (tspec.sourceShader !== undefined) texBody.sourceShader = tspec.sourceShader;
              if (tspec.sourceSlot !== undefined) texBody.sourceSlot = resolveParamArg(tspec.sourceSlot);
              const body = { entity: entHandle, texture: texBody };
              if (resolvedShader !== undefined) body.shader = resolvedShader;
              if (spec.scope !== undefined) body.scope = String(spec.scope);
              if (spec.path !== undefined) body.path = String(spec.path);
              const v = await ask('materials.set', body);
              enrichChangeList(v.changes);
              return { ...v, route: 'texture_swap', ...(sourceModel ? { sourceModel } : {}) };
            };
            if (isEntityLike(tspec.from)) {
              return await runSwap(await handleOf(tspec.from), null);
            }
            if (typeof tspec.from === 'string' && tspec.from.trim()) {
              const mName = tspec.from.trim();
              return await withTempModel(mName, async tmp => await runSwap(await handleOf(tmp), mName));
            }
            throw new GtaError('entity.setMaterial: texture.from must be an entity or a model name string.');
          }

          // 3. A colour without a named parameter: every material the selector takes, each by what its shader allows.
          const colRaw = spec.color !== undefined ? spec.color : spec.colour;
          const forceConstant = spec.param !== undefined || spec.path === 'constant' || spec.path === 'native';
          if (colRaw !== undefined && !forceConstant) {
            const done = await recolour(entHandle, matchedShaders, parseColour(colRaw, 'entity.setMaterial', GtaError), spec, inspected.kind);
            if (done) return done;
          }

          // 4. Direct constant parameter write (or fallback colour constant write)
          const body = { entity: entHandle };
          if (resolvedShader !== undefined) body.shader = resolvedShader;
          if (spec.param !== undefined) body.param = resolveParamArg(spec.param);
          if (spec.value !== undefined) body.value = spec.value;
          if (spec.scope !== undefined) body.scope = String(spec.scope);
          if (spec.path !== undefined && spec.path !== 'constant') body.path = String(spec.path);
          if (spec.slot !== undefined) body.slot = Number(spec.slot);
          if (colRaw !== undefined) body.color = parseColour(colRaw, 'entity.setMaterial', GtaError).rgba;
          const v = await ask('materials.set', body);
          enrichChangeList(v.changes);
          return { ...v, route: v.path === 'native_ecs_override' ? 'native_ecs_override' : 'constant_param' };
        },

        async restoreMaterials(opts = {}) {
          noLostOptions(opts, ['param'], 'entity.restoreMaterials', GtaError);
          const body = { entity: await handleOf(this) };
          if (opts && opts.param !== undefined) body.param = resolveParamArg(opts.param);
          // The threads of a person's clothes are not a material: entity.color() changed them another way (woven.cpp).
          const [v, woven] = await Promise.all([ask('materials.restore', body), opts?.param === undefined ? req('woven.colour', { entity: body.entity, restore: true }).catch(() => null) : null]);
          enrichChangeList(v.items);
          const garments = woven?.state === 'verified' ? woven.value?.garments?.length || 0 : 0;
          return garments ? { ...v, garments } : v;
        },
      },
    },
  };
}

// Measures a colour in the picture. Three far-apart colours go on one entity; beside it stand an untouched twin and two
// hung charts, a glossy and a matt one, with the same colours at five levels of light, in the same picture, under a cloudy noon sky. Light, haze and the
// game's tone curve act on the chart as on the entity, so a surface that has the colour lies on the line which that colour
// draws through its five levels, somewhere between the two charts. The first level is brighter than the colour itself, for a
// surface that catches more light than the charts do. Distances are in Lab, where 2 is just visible side by side.
const COLOUR_CHECK = models => `
const MODELS = ${JSON.stringify(models)}, COLOURS = ['#C81E1E', '#1E9646', '#2850C8'], NEAR = ['#C8641E', '#1E9696', '#6428C8'], LEVELS = [1.6, 1, 0.5, 0.22, 0.08];
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, enc = v => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), hexOf = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const lab = c => { const [r, g, b] = c.map(lin), f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116, x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
const away = (got, lines) => { const g = lab(got), [q, r] = lines.map(l => l.map(lab)); let best = 1e9; for (let m = 0; m <= 4; m++) { const p = q.map((c, i) => c.map((v, j) => v + (r[i][j] - v) * m / 4)); for (let i = 0; i + 1 < p.length; i++) for (let k = 0; k <= 20; k++) best = Math.min(best, Math.hypot(...p[i].map((v, j) => v + (p[i + 1][j] - v) * k / 20 - g[j]))); } return +best.toFixed(1); };
const med = a => a.toSorted((x, y) => x - y)[a.length >> 1];
const chart = COLOURS.flatMap(h => LEVELS.map(k => hexOf(rgbOf(h).map(v => enc(lin(v) * k)))));
const was = await game.weather(), clock = await game.clock(), p0 = await me.pos(), eye = [p0[0], p0[1], p0[2] + 32], dir = (await capture.status()).outDir;
let refs = [], white; const stamp = Date.now(), snap = async (n, attach = false) => await shot({ format: 'png', maxWidth: 1280, overlay: false, attach, fresh: true, save: dir + '/colour-' + stamp + '-' + n + '.png' });
try {
  // SUNNY: the light on a chart stays within 3% there (214 to 220 in 15 s). Under CLOUDS it follows every cloud (131 to 152),
  // and in dim light the sheen of the sky on a surface weighs more than its colour. Measured on December 24.
  await game.weather('SUNNY', { freeze: true }); await game.setClock(12, 0); await cam.set({ pos: eye, target: [eye[0], eye[1] + 10, eye[2]], fov: 50 });
  // Two charts of the same colours: how much sheen lies on a surface is its own, so what is measured lies between a glossy one
  // and a matt one. White in its SpecularTex takes the sheen off the second (black does nothing; measured).
  for (const up of [0.6, -0.6]) refs.push(await picture.hang({ chart, columns: LEVELS.length }, { at: [eye[0] - 2.2, eye[1] + 4, eye[2] + up], heading: 180, widthM: 1.8 }));
  white = await spawn.model('prop_am_con_crate_01a', { at: [eye[0], eye[1], eye[2] - 20] }); await white.freeze(true); await white.setPicture('#FFFFFF');
  const from = (await white.materials({ params: false })).shaders.findIndex(s => s.textures.some(t => t.paramHash === '0xC8E8C282')), own = (await refs[1].entity.materials({ params: false })).shaders, on = own.findIndex(s => s.textures.some(t => t.paramName === 'SpecularTex'));
  const matt = await refs[1].entity.setMaterial({ shader: on, texture: { from: white, slot: own[on].textures.find(t => t.paramName === 'SpecularTex').paramHash, sourceShader: from, sourceSlot: '0xC8E8C282' } }); await expect('the second chart has lost its sheen', matt.state === 'verified');
  // The exposure follows the new view for a few seconds; pictures from before that are not comparable.
  const calm = async () => { for (let was1 = null, i = 0; i < 10; i++) { const now = vision.tones(await snap('light'), [0, 0, 1, 1]).mean; if (was1 && Math.max(...now.map((v, k) => Math.abs(v - was1[k]))) < 1) break; was1 = now; await sleep(500); } };
  const bound = async e => (await e.materials({ params: false })).shaders.map(s => s.textures.map(t => t.texObj).join()).join(';');
  // tilt: a thing that lies flat is stood up, or the picture has a strip of it with the sky behind.
  for (const [name, view, limit, tilt] of MODELS) {
    let a, b; try {
      a = await spawn.model(name, { at: [eye[0], eye[1] + 12, eye[2]], heading: view }); b = await spawn.model(name, { at: [eye[0] + 20, eye[1] + 12, eye[2]], heading: view }); await a.freeze(true); await b.freeze(true); await a.setHeading(view); await b.setHeading(view); if (tilt) for (const e of [a, b]) await native.SET_ENTITY_ROTATION(e, [tilt * Math.PI / 180, 0, view * Math.PI / 180], 2, true);
      const B = await spatial.box(a), pa = await a.pos(), S = Math.max(B.size[0], B.size[1] * 0.6, B.size[2] * 1.3), D = Math.max(1.5, S * 2.4) + B.size[1] / 2, off = B.centre.map((v, i) => v - pa[i]);
      await a.setPos([eye[0] - 0.1 * S - off[0], eye[1] + D - off[1], eye[2] - off[2]]); await b.setPos([eye[0] + 1.15 * S - off[0], eye[1] + D - off[1], eye[2] - off[2]]); await sleep(1200);
      const [ia, ib, ic] = await spatial.inShot([a, b, refs[0].entity], { occlusion: false }), own0 = await bound(a), before = (await calm(), await snap(name + '-before')), pics = [], said = [];
      for (const h of COLOURS) { said.push(await a.setMaterial({ color: h })); await sleep(350); pics.push(await snap(name + '-' + h.slice(1), h === COLOURS[1])); }
      const near = []; if (name === MODELS[0][0]) for (const h of NEAR) { await a.setMaterial({ color: h }); await sleep(350); near.push(await snap(name + '-near-' + h.slice(1))); }
      const undo = await a.restoreMaterials(); await sleep(350); await calm(); const after = await snap(name + '-restored');
      const [x0, y0, x1, y1] = ia.screenBox, grid = []; for (let j = 0; j < 20; j++) for (let i = 0; i < 32; i++) grid.push([x0 + (x1 - x0) * i / 32, y0 + (y1 - y0) * j / 20, x0 + (x1 - x0) * (i + 1) / 32, y0 + (y1 - y0) * (j + 1) / 20]);
      const own = grid.map(q => vision.tones(before, q).mean), every = grid.map(q => pics.map(p => vision.tones(p, q).mean)), on = every.map((c, i) => c.some(v => Math.hypot(...v.map((x, k) => x - own[i][k])) > 25)), cells = every.filter((_, i) => on[i]), was0 = [0, 1, 2].map(i => med(own.filter((_, n) => on[n]).map(q => q[i])) ?? 0);
      const [cx0, cx1] = [0.5 - 3.1 / 4 / 1.658, 0.5 - 1.3 / 4 / 1.658], w = (cx1 - cx0) / LEVELS.length, hh = refs[0].heightM / 4 / 0.9326 / COLOURS.length, tops = [0.6, -0.6].map(up => 0.5 - (up + refs[0].heightM / 2) / 4 / 0.9326);
      const charts = p => COLOURS.map((_, k) => tops.map(y => LEVELS.map((_, i) => vision.tones(p, [cx0 + w * (i + 0.35), y + hh * (k + 0.35), cx0 + w * (i + 0.65), y + hh * (k + 0.65)]).mean))), lines = pics.map(charts);
      const got = COLOURS.map((_, k) => [0, 1, 2].map(i => med(cells.map(q => q[k][i])) ?? 0)), d = got.map((g, k) => COLOURS.map((_, j) => away(g, lines[k][j])));
      const off1 = near.map((p, k) => { const q = grid.filter((_, i) => on[i]).map(c => vision.tones(p, c).mean); return away([0, 1, 2].map(i => med(q.map(c => c[i]))), charts(p)[k]); });
      // The middle of the twin's box: at its edges traffic and clouds pass behind it.
      const [tx0, ty0, tx1, ty1] = ib.screenBox, inner = [tx0 + (tx1 - tx0) * 0.25, ty0 + (ty1 - ty0) * 0.25, tx1 - (tx1 - tx0) * 0.25, ty1 - (ty1 - ty0) * 0.25];
      const twin = pics.map(p => vision.diff(before, p, inner).fraction), still = (([x, y]) => y.map((v, k) => v - x[k]))([before, after].map(p => vision.tones(p, ib.screenBox).mean)), end = (c => [0, 1, 2].map(i => med(c.map(q => q[i])) ?? 0))(grid.filter((_, i) => on[i]).map(q => vision.tones(after, q).mean)).map((v, k) => Math.min(255, Math.max(0, v - still[k]))), apart = (x, y) => +Math.hypot(...lab(x).map((v, i) => v - lab(y)[i])).toFixed(1), back = [was0, ...got].map(c => apart(end, c)), same = await bound(a) === own0;
      log(JSON.stringify({ name, shaders: said[0].perShader?.map(s => s.name + ': ' + s.result), cells: cells.length, seen: got, awayFromRedGreenBlue: d, besideThem: off1, twin, back, still, same, charts: lines[0] }));
      await expect(name + ': every colour written and read back', said.every(r => r.perShader?.some(s => s.result === 'exact') && !r.perShader.some(s => s.result === 'failed')));
      await expect(name + ': a part of it changed in the picture', cells.length >= 40);
      await expect(name + ': each colour within ' + limit + ' of the same colour on the chart', d.every((x, k) => x[k] <= limit));
      if (off1.length) await expect(name + ': and ' + NEAR.join(', ') + ', the colours beside them, are not', off1.every(v => v > limit));
      await expect(name + ': and at least three times nearer to it than to the other two', d.every((x, k) => x.every((v, j) => j === k || v >= 3 * x[k])));
      await expect(name + ': its own colour was none of the three', COLOURS.every((_, j) => away(was0, lines[0][j]) > limit));
      await expect(name + ': the twin beside it did not change', twin.every(x => x < 0.03));
      await expect(name + ': restored, every texture is its own again', undo.state === 'verified' && same);
      // The clouds go on, so the light is not the same a minute later: what the untouched twin changed by is taken off, and
      // what is left is judged as the colours are. back: how far from its own look, and from each of the three colours.
      await expect(name + ': and it looks as before, within ' + limit + ', at least three times nearer to that than to any of the colours', back[0] <= limit && back.slice(1).every(v => v >= 3 * back[0]));
    } finally { for (const e of [a, b]) try { await e?.delete(); } catch {} }
  }
} finally { await cam.release().catch(() => {}); for (const e of [...refs.map(r => r.entity), white]) try { await e?.delete(); } catch {} await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); }
return true;`;

export const checks = [
  {
    name: 'materials inspect decodes glass vs surface shaders, textures and parameters',
    changes: true,
    in: ['sim'],
    code: 'const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); const glass = m.shaders.find(s => s.role === "glass"); const surf = m.shaders.find(s => s.role === "surface"); const tintP = glass && glass.params.find(p => p.name === "tintOverride"); const diffT = glass && glass.textures.find(t => t.paramName === "DiffuseTex"); await g.delete(); log(m.shaderCount, glass && glass.name, tintP && tintP.value, diffT && diffT.texObj); return m.state === "verified" && m.shaderCount === 2 && m.perInstance.canCloneShaderGroup === true && !!glass && !!surf && glass.name === "standard_glass_breakable" && !!tintP && tintP.decoded === true && tintP.value.length === 4 && !!diffT && !!diffT.texObj',
  },
  {
    name: 'materials set clones per-instance by default so a second building piece stays untouched and restores cleanly',
    changes: true,
    in: ['sim'],
    code: 'const p = await me.pos(); const g1 = await spawn.model("ds_13_bglass02", { at: [p[0] + 4, p[1], p[2]] }); const g2 = await spawn.model("ds_13_bglass02", { at: [p[0] + 8, p[1], p[2]] }); const before1 = (await g1.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const before2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const set = await g1.setMaterial({ shader: "glass", color: "pink" }); const m1 = await g1.materials(); const m2 = await g2.materials(); const after1 = m1.shaders.find(s => s.role === "glass").textures[0].texObj; const after2 = m2.shaders.find(s => s.role === "glass").textures[0].texObj; const ov1 = await materials.overrides(); const rst = await g1.restoreMaterials(); const m1Rst = await g1.materials(); const rstTex1 = m1Rst.shaders.find(s => s.role === "glass").textures[0].texObj; const ov2 = await materials.overrides(); await g1.delete(); await g2.delete(); log(set.route, set.scope, set.swatchModel, before1, after1, after2, rstTex1); return set.state === "partial" && set.perShader.every(s => s.result === "nearest") && /nearest of the game/.test(set.reason) && set.route === "texture_swatch" && set.scope === "per_instance" && set.confirmed === 1 && m1.clonedInstance === true && m2.clonedInstance === false && after1 !== before1 && after2 === before2 && ov1.clonedInstances === 1 && rst.restored === 1 && m1Rst.clonedInstance === false && rstTex1 === before1 && ov2.count === 0',
  },
  {
    name: 'materials set supports explicit shared scope and explicit texture swap between entities',
    changes: true,
    in: ['sim'],
    code: 'const p = await me.pos(); const g1 = await spawn.model("ds_13_bglass02", { at: [p[0] + 4, p[1], p[2]] }); const g2 = await spawn.model("ds_13_bglass02", { at: [p[0] + 8, p[1], p[2]] }); const sw = await spawn.model("prop_am_coke_flamingo_01a", { at: [p[0] + 12, p[1], p[2]] }); const swTex = (await sw.materials()).shaders[0].textures[0].texObj; const sh = await g1.setMaterial({ shader: "glass", param: "Bumpiness", value: 3.5, scope: "shared" }); const g2Bump = (await g2.materials()).shaders.find(s => s.role === "glass").params.find(x => x.name === "Bumpiness").value; const rstSh = await g1.restoreMaterials(); const tx = await g1.setMaterial({ shader: "glass", texture: { from: sw, slot: "DiffuseTex" }, scope: "instance" }); const g1Tex = (await g1.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const g2Tex = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const rstTx = await materials.restoreAll(); await g1.delete(); await g2.delete(); await sw.delete(); log(sh.scope, g2Bump, tx.route, g1Tex === swTex, g2Tex !== swTex); return sh.state === "verified" && sh.scope === "model_shared" && Math.abs(g2Bump - 3.5) < 0.01 && rstSh.restored === 1 && tx.state === "verified" && tx.route === "texture_swap" && tx.scope === "per_instance" && g1Tex === swTex && g2Tex !== swTex && rstTx.restored === 1',
  },
  {
    name: 'materials set supports per-instance tint palette and float parameter edits',
    changes: true,
    in: ['sim'],
    code: 'const g = await spawn.model("ds_13_bglass02"); const t = await g.setMaterial({ tint: 3 }); const f = await g.setMaterial({ shader: "glass", param: "Bumpiness", value: 2.5 }); const m = await g.materials(); const bp = m.shaders.find(s => s.role === "glass").params.find(p => p.name === "Bumpiness"); const rst = await materials.restoreAll(); await g.delete(); log(t.scope, t.after, f.scope, bp.value, rst.restored); return t.state === "verified" && t.scope === "per_instance" && t.after === 3 && f.state === "verified" && f.scope === "per_instance" && Math.abs(bp.value - 2.5) < 0.01 && rst.restored === 1',
  },
  {
    name: 'materials inspect works on vehicles and peds',
    changes: true,
    in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const vm = await car.materials(); const pm = await me.materials(); await car.delete(); log(vm.shaders.map(s => s.name), pm.shaders.map(s => s.name)); return vm.state === "verified" && vm.shaders.some(s => s.role === "glass") && pm.state === "verified" && pm.shaderCount >= 1',
  },
  {
    name: 'materials set targets 0x7AB0FD74 emissive colour and emissiveMultiplier on emissive shaders',
    changes: true,
    in: ['sim'],
    code: '/* No texture can be made in the simulator: the answer has to say that the picture of the light still tints it. */ const n = await spawn.model("prop_am_sign_neon_bar_01a"); const c = await n.setMaterial({ shader: "emissive", color: "hotpink" }); const b = await n.setMaterial({ shader: "emissive", param: "emissiveMultiplier", value: 0 }); const m = await n.materials(); const es = m.shaders.find(s => s.role === "emissive"); const colP = es.params.find(p => p.hash === "0x7AB0FD74"); const multP = es.params.find(p => p.name === "emissiveMultiplier"); const rst = await n.restoreMaterials(); await n.delete(); log(c.route, c.scope, c.changes[0].paramHash, colP.value, multP.value, rst.restored); return c.state === "partial" && c.perShader.every(s => s.result === "multiplied" && /multiplies the colour of the light/.test(s.why)) && c.route === "emissive_constant" && c.scope === "per_instance" && c.changes[0].paramHash === "0x7AB0FD74" && Math.abs(colP.value[0] - 1.0) < 0.01 && Math.abs(colP.value[2] - 0.58) < 0.01 && b.state === "verified" && multP.value === 0 && rst.restored === 1',
  },
  {
    name: 'game: inspect live materials across glass building piece, vehicle and ped',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const h = await me.heading(); const rad = h * Math.PI / 180; const at = [p[0] - Math.sin(rad) * 8, p[1] + Math.cos(rad) * 8, p[2] - 0.5]; const g = await spawn.model("ds_13_bglass02", { at }); await g.freeze(true); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at: [at[0] + 6, at[1], at[2]] }); await car.freeze(true); const gm = await g.materials({ onlyNamed: true }); const vm = await car.materials({ onlyNamed: true }); const pm = await me.materials({ onlyNamed: true }); log(JSON.stringify({ glass: gm.shaders.map(s => [s.name, s.role, s.paramCount]), veh: vm.shaders.map(s => [s.name, s.role, s.paramCount]), ped: pm.shaders.map(s => [s.name, s.role, s.paramCount]), us: [gm.elapsedUs, vm.elapsedUs, pm.elapsedUs] })); await g.delete(); await car.delete(); return gm.state === "verified" && gm.shaders.some(s => s.role === "glass") && vm.state === "verified" && pm.state === "verified"',
  },
  {
    name: 'game: turn glass windows pink per-instance beside an untouched copy and restore',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const h = await me.heading(); const rad = h * Math.PI / 180; const fx = -Math.sin(rad), fy = Math.cos(rad); const rx = Math.cos(rad), ry = Math.sin(rad); const at1 = [p[0] + fx * 10 - rx * 2.5, p[1] + fy * 10 - ry * 2.5, p[2] - 0.5]; const at2 = [p[0] + fx * 10 + rx * 2.5, p[1] + fy * 10 + ry * 2.5, p[2] - 0.5]; const g1 = await spawn.model("ds_13_bglass02", { at: at1 }); const g2 = await spawn.model("ds_13_bglass02", { at: at2 }); await g1.freeze(true); await g2.freeze(true); const b2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const set = await g1.setMaterial({ shader: "glass", color: "pink" }); const a2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const rst = await g1.restoreMaterials(); await g1.delete(); await g2.delete(); log(JSON.stringify({ set: { state: set.state, route: set.route, scope: set.scope, confirmed: set.confirmed, swatchModel: set.swatchModel }, untouched: b2 === a2, rst: { state: rst.state, restored: rst.restored } })); return set.state === "verified" && set.confirmed >= 1 && set.scope === "per_instance" && b2 === a2 && rst.state === "verified" && rst.restored >= 1',
  },
  { name: 'colour in the picture: a plain and a layered material show three given RGBs, measured against two charts beside them', in: ['game'], changes: true, image: true, timeoutS: 110, code: COLOUR_CHECK([['prop_am_con_crate_01a', 0, 10], ['td_resi_wall_windows_a_3', 0, 10]]) },
  { name: 'colour in the picture: glass, concrete and a lit sign show three given RGBs, measured the same way', in: ['game'], changes: true, image: true, timeoutS: 110, code: COLOUR_CHECK([['ds_13_bglass02', 90, 10], ['prop_am_barrier_concrete_01a', 0, 10], ['prop_am_sign_neon_bar_01a', 0, 10]]) },
  // Four walls in one picture, so that all are compared in the same light: two get the colour, a copy of each stays as it is.
  { name: 'colour in the picture: the same on a wall with a tint of its own as on one without', in: ['game'], changes: true, image: true, timeoutS: 90, code: `const was = await game.weather(), clock = await game.clock(), p = await me.pos(), at = [p[0], p[1], p[2] + 32], stamp = Date.now(), dir = (await capture.status()).outDir;
const snap = async (n, attach = false) => await shot({ format: 'png', maxWidth: 1280, overlay: false, attach, fresh: true, save: dir + '/colour-' + stamp + '-' + n + '.png' });
// hue: how far two colours differ once both have the same, fixed amount of light.
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, enc = v => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), sum = c => c.map(lin).reduce((a, b) => a + b, 0);
const off = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i]))), hue = (x, y) => { const to = c => c.map(v => enc(lin(v) * 0.6 / sum(c))); return +off(to(x), to(y)).toFixed(1); }, W = [], P = [], bound = async e => (await e.materials({ params: false })).shaders.map(s => s.textures.map(t => t.texObj).join()).join(';');
try { await game.weather('OVERCAST', { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 }); let w = 0, h = 0, mid;
  for (const [i, tint] of [0, 4, 0, 4].entries()) { const e = await spawn.model('td_resi_wall_windows_a_3', { at }); W.push(e); await e.freeze(true); await e.tint(tint); const b = await spatial.box(e), q = await e.pos(); if (!i) { w = b.size[0] * 1.08; h = b.size[2]; mid = b.centre; } P.push([q[0] + mid[0] + (i - 1.5) * w - b.centre[0], q[1] + mid[1] - b.centre[1], q[2] + mid[2] - b.centre[2]]); await e.setPos(P[i]); }
  await cam.set({ pos: [mid[0], mid[1] - Math.max(2.2 * w / 0.737, h / 0.8), mid[2]], target: mid, fov: 45 }); await sleep(2000);
  const boxes = (await spatial.inShot(W, { occlusion: false })).map(i => { const [x0, y0, x1, y1] = i.screenBox, x = (x0 + x1) / 2, y = (y0 + y1) / 2; return [x - (x1 - x0) * 0.1, y - (y1 - y0) * 0.1, x + (x1 - x0) * 0.1, y + (y1 - y0) * 0.1]; }), see = f => boxes.map(b => vision.tones(f, b).mean);
  const had = await Promise.all(W.map(bound)), own = see(await snap('walls-own')), r = [await W[0].setMaterial({ color: '#1E9646' }), await W[1].setMaterial({ color: '#1E9646' })]; await sleep(500); const green = see(await snap('walls-green', true));
  // The two change places, so that each is seen in the light of both: the shine of a place differs, and no sum takes that out.
  await W[0].setPos(P[1]); await W[1].setPos(P[0]); await sleep(1000); const turned = see(await snap('walls-green-turned')); await W[0].setPos(P[0]); await W[1].setPos(P[1]); await sleep(500);
  const drift = [0, 1, 2].map(i => ((turned[2][i] - green[2][i]) + (turned[3][i] - green[3][i])) / 2), apart = [0, 1].map(k => +off(turned[k].map((v, i) => v - drift[i]), green[k]).toFixed(1));
  for (const e of W.slice(0, 2)) await e.restoreMaterials(); await sleep(500); const back = see(await snap('walls-back')), have = await Promise.all(W.map(bound)); const hues = { ownTints: hue(own[0], own[1]), copies: hue(own[2], own[3]), greens: hue(green[0], green[1]) }; log(JSON.stringify({ own, green, turned, apart, back, hues, states: r.map(x => x.state), slots: r[0].perShader[0].slots }));
  await expect('before: the two tints are different colours, on the copies too', hues.ownTints > 16 && hues.copies > 16);
  await expect('the same green on both in either place, within 8 of 255', Math.max(...apart) <= 8);
  await expect('it is green', [0, 1].every(k => green[k][1] > green[k][0] + 25 && green[k][1] > green[k][2] + 25));
  // As colours, not as light: a dark hour brings the raw numbers together. Eight runs: 41 to 84 from paint to copy, 0 to 1.4 from a copy to itself before.
  await expect('and not on the copies', [2, 3].every(k => hue(green[k], green[k - 2]) > 30 && hue(green[k], own[k]) < 5));
  await expect('every texture is its own again', had.every((x, i) => x === have[i]));
  // A wall at the end of the row stands darker than its copy, so each is compared with itself, less what its copy did meanwhile.
  await expect('each looks as before, within 8 of 255 beside its copy', [0, 1].every(k => off(back[k].map((v, i) => v - own[k][i]), back[k + 2].map((v, i) => v - own[k + 2][i])) <= 8));
} finally { for (const e of W) try { await e.delete(); } catch {} await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); }
return true;` },
  { name: 'colour on a person: the skin takes it, woven clothes say why not, the same person beside them stays', in: ['game'], changes: true, image: true, timeoutS: 60, code: `const was = await game.weather(), clock = await game.clock(), p = await me.pos(), at = [p[0], p[1], p[2] + 32], stamp = Date.now(), dir = (await capture.status()).outDir;
const snap = async (n, attach = false) => await shot({ format: 'png', maxWidth: 960, overlay: false, attach, fresh: true, save: dir + '/colour-' + stamp + '-' + n + '.png' });
let a, b; const M = 'a_f_m_aa_corporate_formal_mixed_high_00', at2 = [p[0], p[1], p[2]];
try { await game.weather('OVERCAST', { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 }); a = await spawn.ped(M, { hold: true, at: [at2[0], at2[1] + 4, at2[2]], heading: 180 }); b = await spawn.ped(M, { hold: true, at: [at2[0] + 1.2, at2[1] + 4, at2[2]], heading: 180 });
  await a.setPos([at[0], at[1] + 4, at[2]]); await b.setPos([at[0] + 1.2, at[1] + 4, at[2]]); await a.freeze(true); await b.freeze(true); const c = await a.pos(); await cam.set({ pos: [c[0] + 0.6, c[1] - 3, c[2] + 0.3], target: [c[0] + 0.6, c[1], c[2]], fov: 45 }); await sleep(1500);
  const [ia, ib] = await spatial.inShot([a, b], { occlusion: false }), worn = async e => new Map((await e.materials({ params: false })).shaders.flatMap(s => s.textures.map(t => [s.ptr + ' ' + t.paramHash, { t: t.texObj, n: s.name + ' piece ' + s.piece + ' lod ' + s.lod }]))), hers = await worn(b), before = await snap('person-0'), r = await a.setMaterial({ color: '#D020C0' }); await sleep(400); const f = await snap('person-1', true), now = await worn(b), leaked = [...now].filter(([k, v]) => hers.has(k) && hers.get(k).t !== v.t).map(([, v]) => v.n), his = await worn(a), shared = [...new Set([...his].filter(([k]) => now.has(k)).map(([, v]) => v.n))]; const undo = await a.restoreMaterials(); await sleep(400); const after = await snap('person-2');
  const pink = (x, i) => vision.colourIn(x, i.screenBox, '#D020C0').fraction; const out = { state: r.state, perShader: r.perShader.map(s => s.name + ': ' + s.result), before: pink(before, ia), coloured: pink(f, ia), twinBefore: pink(before, ib), twin: pink(f, ib), restored: pink(after, ia), undo: undo.state, leaked, shared }; log(JSON.stringify({ ...out, perShader: undefined })); log(out.perShader.join(', '));
  await expect('skin and head written and read back', r.perShader.some(s => /skin/.test(s.name) && s.result === 'exact') && r.perShader.some(s => /head/.test(s.name) && s.result === 'exact') && !r.perShader.some(s => s.result === 'failed'));
  await expect('woven clothes are not possible and say why', r.state === 'partial' && r.perShader.filter(s => /muv/.test(s.name)).every(s => s.result === 'not possible' && /woven/.test(s.why)));
  await expect('the answer says how long it lasts', r.warnings?.some(w => /builds the body anew/.test(w)));
  await expect('the colour is in the picture on this person', out.coloured > 0.02 && out.coloured > out.before + 0.02);
  await expect('and not on the other, whose own clothes may be pink', out.twin < out.twinBefore + 0.002);
  await expect('no material of the other has another texture now', now.size > 0 && leaked.length === 0);
  await expect('and gone after the restore', undo.state === 'verified' && out.restored < out.before + 0.002);
} finally { for (const x of [a, b]) try { await x?.delete(); } catch {} await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); }
return true;` },
  // A garment that was taken off frees its materials, and the next one may get the same address. A restore must then
  // leave the new garment alone: what it puts back belongs to the old one. The first round changes no clothes: there the restore
  // has to put everything back.
  { name: 'colour on a person: after a change of clothes a restore leaves the new garments as they came', in: ['game'], changes: true, timeoutS: 90, code: `const p = await me.pos(), base = (await materials.overrides()).overrides.length; let a, changed = 0, reused = 0, back = 0; const wrong = [], left = [], states = [];
const slots = async () => new Map((await a.materials({ params: false })).shaders.filter(s => s.piece != null).flatMap(s => s.textures.map(t => [s.ptr + ' ' + t.paramHash, { t: t.texObj, n: s.name }])));
try { a = await spawn.ped('a_f_x_aa_activewear_casual_mixed_mid_00', { hold: true, at: [p[0] + 2, p[1] + 3, p[2]] }); await sleep(1500);
  for (const wear of [null, { category: 'hat', colour: 'black' }, 'sneakers', { category: 'hat', colour: 'white' }, 'boots', 'sneakers']) {
    const first = await slots(), r = await a.setMaterial({ color: '#D020C0' }), ours = new Map(r.changes.map(c => [c.shaderPtr + ' ' + c.paramHash, c.afterTexObj]));
    if (wear) await wardrobe.wear(typeof wear === 'string' ? wear : { ...wear, ped: a }, ...(typeof wear === 'string' ? [{ ped: a }] : [])); await sleep(1500);
    const dressed = await slots(), u = await a.restoreMaterials(), end = await slots(); states.push(u.state);
    for (const [k, v] of dressed) { if (!first.has(k)) changed++; const mine = ours.has(k) && v.t === ours.get(k); if (ours.has(k) && !mine) reused++; const e = end.get(k); if (!e) continue;
      if (mine) { if (e.t === first.get(k).t) back++; else left.push(v.n + ' ' + k); } else if (e.t !== v.t) wrong.push(v.n + ' ' + k); }
    if (wear) { await wardrobe.dress(a); await sleep(600); } }
  const records = (await materials.overrides()).overrides.length - base; log(JSON.stringify({ changed, reused, back, wrong, left, states, records }));
  await expect('the clothes did change, or this proves nothing', changed > 0);
  await expect('without a change of clothes, and on whatever stayed, the own look is back', back > 0 && left.length === 0);
  await expect('no new garment was written to', wrong.length === 0);
  await expect('and nothing is left on the books', records === 0);
} finally { try { await a?.delete(); } catch {} }
return true;` },
  // On 24 December the game ended here: what is made where a coloured thing was deleted got the deleted one's list of materials.
  { name: 'colour and delete: fifty walls and fifty props, deleted 0, 1, 2 and 10 frames after they were coloured, each drawn with its own materials', in: ['game'], changes: true, timeoutS: 180, code: `const p = await me.pos(), at = [p[0], p[1], p[2] + 32], KINDS = ['td_resi_wall_windows_a_3', 'prop_am_con_crate_01a', 'mint_wall_glass_bk_sm_ent_02a', 'prop_am_cs_stripper_one_piece_01a'] /* the two walls have one class of draw data and the two props another: a thing can only get the place of its own class */, own = {}, seen = new Map(), open = new Set(), wrong = [], late = {}; let reused = 0, other = 0, coloured = 0;
const frame = async () => Number(await native.GET_FRAME_COUNT()), list = m => m.shaders.map(x => x.hash).join(), look = e => e.materials({ params: false });
const make = async (kind, i) => { const e = await spawn.model(kind, { at: [at[0] + (i % 4) * 5 - 7.5, at[1] + (i >> 2) * 4, at[2]] }); open.add(e); await e.freeze(true); return e; };
const drop = async e => { await e.delete(); open.delete(e); };
try { for (const k of KINDS) { const e = await make(k, 0); own[k] = list(await look(e)); await drop(e); }
  await cam.set({ pos: [at[0], at[1] - 14, at[2] + 2], target: [at[0], at[1] + 2, at[2] + 1], fov: 55 });
  for (const gap of [0, 1, 2, 10]) { late[gap] = [];
    for (let round = 0; round < 4; round++) await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(async i => {
      const kind = KINDS[(i + round) % 4], e = await make(kind, i), a = (await look(e)).drawHandler;
      if (seen.has(a)) { reused++; if (seen.get(a) !== kind) other++; } seen.set(a, kind);
      const r = await e.setMaterial({ color: i % 2 ? '#1E9646' : '#D020C0' }), f = await frame(), m = await look(e); if (r.changedCount > 0) coloured++;
      if (!m.clonedInstance || list(m) !== own[kind]) wrong.push([gap, round, kind, m.shaders.length]);
      if (round % 4 === 3) await e.restoreMaterials();  // given back, and deleted while it may still be in a picture
      if (!gap) { const again = e.setMaterial({ color: '#2040D0' }).catch(() => {}); await drop(e); await again; }  // both under way at once
      else { const from = round % 4 === 3 ? await frame() : f; while (await frame() < from + gap); await drop(e); }
      late[gap].push(await frame() - f); })); }
  await sleep(1500); const left = (await materials.overrides()).clonedInstances; log(JSON.stringify({ coloured, reused, other, wrong: wrong.slice(0, 5), left, framesFromColourToGone: Object.fromEntries(Object.entries(late).map(([k, v]) => [k, [Math.min(...v), Math.max(...v)]])) }));
  await expect('all of them took the colour', coloured === 128);
  await expect('new things stood where coloured ones had been deleted, other models among them', other >= 10);
  await expect('each had the materials of its own model', wrong.length === 0);
  await expect('and nothing is left on the books', !(Array.isArray(left) ? left.length : left));
} finally { for (const e of open) try { await e.delete(); } catch {} await cam.release().catch(() => {}); }
return true;` },
  // White things: near black all colours lie close together, and a dark thing's own colour is on every line of the chart.
  { name: 'colour in the picture: a distant stand-in, a car part, a skip and a woven shirt show three given RGBs, measured against the charts', in: ['game'], changes: true, image: true, timeoutS: 130, code: COLOUR_CHECK([['prop_am_wreck_vans_shifter_01a', 0, 10], ['prop_am_lift_cherrypicker_01a_batchlod', 0, 10], ['prop_am_dumpster_l_04c', 0, 10], ['prop_am_collect_tshirt_conecastle_01a', 0, 10, 90]]) },
  // Letters are too thin for the grid of the charts: what counts there is how much of the picture has the colour.
  { name: 'colour of letters and of a liquid, what stays impossible says why, and coloured things of the new kinds can be deleted at once', in: ['game'], changes: true, image: true, timeoutS: 110, code: `const was = await game.weather(), clock = await game.clock(), p = await me.pos(), at = [p[0], p[1], p[2] + 32], stamp = Date.now(), dir = (await capture.status()).outDir, open = new Set();
const snap = async (n, attach = false) => await shot({ format: 'png', maxWidth: 1280, overlay: false, attach, fresh: true, save: dir + '/colour-' + stamp + '-' + n + '.png' });
const make = async (n, x = 0) => { const e = await spawn.model(n, { at: [at[0] + x, at[1], at[2]] }); open.add(e); await e.freeze(true); return e; }, drop = async e => { await e.delete(); open.delete(e); };
const pair = async (n, off) => { const a = await make(n), b = await spatial.box(a), S = Math.max(...b.size, 0.1), t = await make(n, b.size[0] * 1.15), T = [b.centre[0] + b.size[0] * 0.57, b.centre[1], b.centre[2]]; await cam.set({ pos: T.map((v, i) => v + off[i] * S), target: T, fov: 45 }); await sleep(1200); const boxes = (await spatial.inShot([a, t], { occlusion: false })).map(i => i.screenBox); return { a, t, boxes }; };
const part = (f, box, h) => vision.colourIn(f, box, h).fraction, books = async () => (await materials.overrides()).overrides.length;
try { await game.weather('OVERCAST', { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 }); const none = await books();
  { const { a, t, boxes } = await pair('mint_am_memoriam_plaque_text_01a', [0, -2.2, 0]), own = await snap('letters'), rows = []; let r;
    for (const h of ['#C81E96', '#8214D2']) { r = await a.setMaterial({ color: h }); await sleep(400); const f = await snap('letters-' + h.slice(1), true); rows.push({ h, state: r.state, was: part(own, boxes[0], h), now: part(f, boxes[0], h), twinWas: part(own, boxes[1], h), twin: part(f, boxes[1], h) }); }
    await a.restoreMaterials(); await sleep(400); const back = await snap('letters-back'); log(JSON.stringify(rows), 'back', part(back, boxes[0], '#8214D2'), r.perShader);
    await expect('letters take each colour, and the same letters beside them do not', rows.every(x => x.state === 'verified' && x.now > x.was + 0.015 && x.twin < x.twinWas + 0.003));
    await expect('and have their own again', part(back, boxes[0], '#8214D2') < rows[1].was + 0.003); await drop(a); await drop(t); }
  { const { a, t, boxes } = await pair('prop_am_ld_sky_chamber_liquid_01a', [0, -2.4, 0.5]), h = '#C81E96', own = await snap('liquid'), r = await a.setMaterial({ color: h }); await sleep(500); const f = await snap('liquid-colour', true); await a.restoreMaterials(); await sleep(500); const g = await snap('liquid-back'), x = [own, f, g].map(i => boxes.map(b => part(i, b, h))); log(JSON.stringify(x), r.state, r.scope, r.reason);
    await expect('a liquid takes the colour, for its whole model, and says so', x[1].every(v => v > 0.3) && r.scope === 'model_shared' && r.state === 'partial' && /every thing of this model/.test(r.reason));
    await expect('and has its own again', x[0].every(v => v < 0.02) && x[2].every(v => v < 0.02)); await drop(a); await drop(t); }
  for (const [n, shader, why] of [['prop_am_con_crate_01a', 'signs', /ink stored in the points/], ['prop_am_ic_cr_arrow_1', 'radar', /icon of the map/]]) { const a = await make(n); await sleep(500); const r = await a.setMaterial({ shader, color: '#C81E96' }); log(n, r.state, r.reason); await expect(shader + ': refused with the reason, nothing changed', r.state === 'unsupported' && r.changedCount === 0 && why.test(r.reason) && await books() === none); await drop(a); }
  const KINDS = ['azure_4_batchlod', 'prop_am_con_bag_player_duffle_01a', 'prop_am_dumpster_l_02d', 'mint_am_memoriam_plaque_text_01a', 'prop_am_scrap_car_bonnet_01c', 'prop_am_smartphone_01a_case_01a'], own = {}, wrong = []; let coloured = 0;
  await cam.set({ pos: [at[0] + 6, at[1] - 14, at[2] + 3], target: [at[0] + 6, at[1], at[2]], fov: 60 }); const list = async e => (await e.materials({ params: false, textures: false })).shaders.map(s => s.hash).join();
  for (let round = 0; round < 4; round++) await Promise.all(KINDS.map(async (n, i) => { const e = await make(n, i * 2.5); await sleep(400); const l = await list(e); own[n] ??= l; if (own[n] !== l) wrong.push([round, n]); const r = await e.setMaterial({ color: round % 2 ? '#1E9646' : '#C81E96' }); if (r.confirmed > 0) coloured++; if (round === 3) await e.restoreMaterials(); await drop(e); }));
  await sleep(2500); const left = await books(); log(JSON.stringify({ coloured, wrong, left })); await expect('24 more, deleted right after they were coloured: each new one had the materials of its model, and nothing is left on the books', coloured === 24 && !wrong.length && left === none);
} finally { for (const e of open) try { await e.restoreMaterials(); await e.delete(); } catch {} await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); }
return true;` },
  {
    // Lights with a tint of their own: pink over yellow is red. Only the value of the light changed is the control, and has to
    // miss. Signs with a moving picture are no subject: they have pink frames themselves.
    name: 'game: a yellow neon bottle and a blue glowing ball shine in exactly the asked colour, beside untouched twins, and are restored',
    changes: true, image: true, timeoutS: 90,
    in: ['game'],
    code: `const was = await game.weather(), clock = await game.clock(), p = await me.pos(), c = [p[0], p[1], p[2] + 32], dir = (await capture.status()).outDir;
const snap = async (n, attach = false) => await shot({ format: 'png', maxWidth: 960, overlay: false, attach, fresh: true, save: dir + '/light-' + n + '.png' }), bound = async e => (await e.materials({ params: false })).shaders.map(s => s.textures.map(t => t.texObj).join()).join(';');
let a, b; try { await game.weather('OVERCAST', { freeze: true }); await game.setClock(23, 0); await cam.steady({ timeout: 10 }); await cam.set({ pos: [c[0], c[1] - 10, c[2]], target: c, fov: 50 });
  for (const n of ['prop_am_sign_neon_bar_01a', 'prop_am_ld_mission_ufo_nuclear_sun_01a']) try {
    a = await spawn.model(n, { at: c }); /* the ball is not drawn from further away */ const k = /sun/.test(n) ? 0.65 : 1, S = Math.max(...(await spatial.box(a)).size); b = await spawn.model(n, { at: [c[0] + 1.7 * k * S, c[1] + 1.1 * k * S, c[2]] }); await a.freeze(true); await b.freeze(true);
    const m = [0, 1, 2].map(i => ((c[i] + [c[0] + 1.7 * k * S, c[1] + 1.1 * k * S, c[2]][i]) / 2)); await cam.set({ pos: [m[0] + 1.8 * k * S, m[1] - 2.7 * k * S, m[2] + 0.9 * k * S], target: m, fov: 50 }); await sleep(1500);
    const [ia, ib] = await spatial.inShot([a, b], { occlusion: false }), own = await bound(a), glow = (await a.materials()).shaders.filter(s => /sun/.test(n) ? /emissive_animated/.test(s.name) : /emissive/.test(s.name)).map(s => s.index), of = (f, box, h) => vision.colourIn(f, box, h).fraction;
    for (const [h, rgb] of [['#C81E96', [0.784, 0.118, 0.588]], ['#C81E1E', [0.784, 0.118, 0.118]]].slice(0, /sun/.test(n) ? 2 : 1)) {
      const f0 = await snap(n + '-own'); await a.setMaterial({ shader: glow, param: '0x7AB0FD74', value: rgb }); await sleep(400); const f1 = await snap(n + '-tint'), r = await a.setMaterial({ shader: glow, color: h }); await sleep(400); const f2 = await snap(n + '-' + h.slice(1), true), u = await a.restoreMaterials(); await sleep(400); const f3 = await snap(n + '-back');
      const got = [f0, f1, f2, f3].map(f => of(f, ia.screenBox, h)), twin = [f0, f1, f2, f3].map(f => of(f, ib.screenBox, h)); log(n, h, JSON.stringify({ got, twin, results: r.perShader.map(s => s.result), slots: r.perShader[0].slots }));
      await expect(n + ' ' + h + ': every light says exact', r.perShader.length === glow.length && r.perShader.every(s => s.result === 'exact'));
      await expect(n + ' ' + h + ': it shines in that colour', got[2] > 0.1);
      await expect(n + ' ' + h + ': its own look and the colour of the light alone do not', got[0] < 0.02 && got[1] < got[2] / 4);
      await expect(n + ' ' + h + ': the twin never does', twin.every(v => v < 0.02));
      await expect(n + ' ' + h + ': restored', u.failed === 0 && got[3] < 0.02 && await bound(a) === own);
    }
  } finally { for (const e of [a, b]) try { await e?.delete(); } catch {} a = b = null; }
} finally { await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); } return true;`,
  },
];
