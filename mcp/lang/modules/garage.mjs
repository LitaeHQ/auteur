// Vehicle customisation in the game: what a vehicle can wear and changing it, each change read back from the game.
//
// GTA VI has no GTA V-style colour or mod setter: body paint, secondary and third colours, trim, window tint, wheels,
// liveries, plates and body parts are all mod items from the game's item database, each in a named slot. The addon
// (addon/src/engine/vehiclemods.cpp, provider engine.garage) lists a car's slots and the parts the game offers for each,
// reads every slot, fits and removes items the way the game's mod shop does and reads the slot back 0.4 s later, walks
// the game's paint catalogue (about 4,000 paints with their RGB), applies presets and takes and restores snapshots.
// This module turns colours (names, hex, RGB) into the nearest catalogue paint or tint, names slots and parts, and says
// for every visual property whether the game exposes it at all.
//
// Names come from Kerosene 0.13.1 (MIT; its data/vehicle_parts.txt and the Police & Service rows of data/vehicles.txt,
// generated from the game files of build 1.0.2.1). They are game data, so they are not in git: mcp/knowledge/garage_names.mjs
// makes mcp/knowledge/data/garage-names.txt from a local Kerosene clone (run on first use when the clone is there).
// Without it everything works by hash and answers say names are not installed. An install runs once per engine and
// is shared by scripts: nothing here keeps per-script state (the names are static data).
import fs from 'node:fs';
import path from 'node:path';
import { GARAGE_NAMES, HOW_TO_GET, buildGarageNames } from '../../knowledge/garage_names.mjs';

const hx = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
const num = h => (typeof h === 'number' ? h >>> 0 : parseInt(String(h).replace(/^0x/i, ''), 16) >>> 0);
const joaat = s => {
  let h = 0;
  for (const ch of String(s).toLowerCase()) { h = (h + ch.charCodeAt(0)) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; }
  h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0;
};

// ---- names ------------------------------------------------------------------------------------------------------
let NAMES = null;
function names() {
  if (NAMES) return NAMES;
  const slots = new Map(), parts = new Map(), kits = new Map(), versions = new Map(), presetName = new Map();
  let installed = false;
  try {
    if (!fs.existsSync(GARAGE_NAMES)) buildGarageNames();
    const txt = fs.readFileSync(GARAGE_NAMES, 'utf8');
    installed = true;
    for (const l of txt.split('\n')) {
      const p = l.split('|');
      if (p[0] === 'S' && p.length >= 4) slots.set(num(p[1]), { group: p[2], name: p[3] });
      else if (p[0] === 'P' && p.length >= 3) parts.set(num(p[1]), p[2]);
      else if (p[0] === 'K' && p.length >= 4) {
        const presets = (p[4] || '').split(',').filter(Boolean).map(num);
        if (!kits.has(p[1])) kits.set(p[1], []);
        kits.get(p[1]).push({ kit: num(p[2]), name: p[3], presets });
        presets.forEach((h, i) => { if (!presetName.has(h)) presetName.set(h, `${p[3]} ${i + 1}`); });
      } else if (p[0] === 'V' && p.length >= 3) {
        const kv = Object.fromEntries(p[2].split(';').map(x => x.split('=')));
        for (const h of (kv.presets || '').split(',').filter(Boolean).map(num)) presetName.set(h, kv.name);
        versions.set(p[1], kv.name);
      }
    }
  } catch { /* no data file: slots and parts go by hash */ }
  return (NAMES = { slots, parts, kits, versions, presetName, installed });
}
const slotName = h => names().slots.get(num(h))?.name || null;
const slotGroup = h => names().slots.get(num(h))?.group || 'Other';
const partName = h => names().parts.get(num(h)) || null;
const NAMES_MISSING = () => (names().installed ? null : `slot and part names are not installed (shown as hashes): ${HOW_TO_GET}`);

// The slots each visual property lives in (joaat of the names in the game's _common/modtypes).
const S = {
  primary: 0xFDB508CB, secondary: 0x96853611, secondaryAlt: 0x32A87BF6, third: 0x5A3D8325, trim: 0xD2D6ADDC,
  livery: 0x805D8F10, rims: 0x975AC445, rimColour: 0xE3BFB1AC, tyres: 0x90C4FF07,
  tintFront: 0x75139CD6, windscreen: 0x1466F110, tintRear: 0x312AAB15, rearWindscreen: 0x40C38113,
  tint1: 0xA008B82C, tint2: 0x8ECA95B0, tint3: 0xA6C3459D, tintFactory: 0x8FA5BFC6,
  headlightTint: 0x1EAD7C99, tailTint: 0x95786AEB, plateText: 0xA622A940, plateStyle: 0x5F2AC772, dirt: 0x18824E6B,
  interiorColour: 0x7E462AEC,
};
const TINT_SLOTS = [S.tintFront, S.windscreen, S.tintRear, S.rearWindscreen, S.tint1, S.tint2, S.tint3];
const LAYERS = { primary: S.primary, secondary: S.secondary, third: S.third, pearlescent: S.third, trim: S.trim };

// ---- colours ----------------------------------------------------------------------------------------------------
const CSS = {
  black: '000000', white: 'ffffff', red: 'ff0000', darkred: '8b0000', crimson: 'dc143c', maroon: '800000', orange: 'ffa500',
  darkorange: 'ff8c00', yellow: 'ffff00', gold: 'ffd700', lime: '00ff00', green: '008000', darkgreen: '006400', olive: '808000',
  teal: '008080', cyan: '00ffff', turquoise: '40e0d0', skyblue: '87ceeb', lightblue: 'add8e6', blue: '0000ff', navy: '000080',
  royalblue: '4169e1', indigo: '4b0082', purple: '800080', violet: 'ee82ee', magenta: 'ff00ff', fuchsia: 'ff00ff',
  pink: 'ffc0cb', lightpink: 'ffb6c1', hotpink: 'ff69b4', deeppink: 'ff1493', salmon: 'fa8072', coral: 'ff7f50',
  brown: 'a52a2a', chocolate: 'd2691e', tan: 'd2b48c', beige: 'f5f5dc', grey: '808080', gray: '808080', darkgrey: '404040',
  darkgray: '404040', lightgrey: 'd3d3d3', lightgray: 'd3d3d3', silver: 'c0c0c0', bronze: 'cd7f32', copper: 'b87333',
  mint: '98ff98', lavender: 'e6e6fa', burgundy: '800020', champagne: 'f7e7ce', mustard: 'ffdb58', khaki: 'c3b091',
};
const PALETTE = ['black', 'white', 'silver', 'grey', 'red', 'darkred', 'orange', 'yellow', 'gold', 'green', 'darkgreen', 'lime',
  'teal', 'cyan', 'skyblue', 'blue', 'navy', 'purple', 'pink', 'hotpink', 'brown', 'beige'];
const hexToRgb = s => { const x = parseInt(s, 16); return [(x >> 16) & 255, (x >> 8) & 255, x & 255]; };
const rgbToHex = c => '#' + c.map(v => v.toString(16).toUpperCase().padStart(2, '0')).join('');

// A colour as a name ("hot pink"), "#RRGGBB", "RRGGBB", [r, g, b] or { r, g, b }. null: not a colour.
function parseColour(c) {
  if (Array.isArray(c) && c.length === 3 && c.every(v => Number.isFinite(v))) return { rgb: c.map(v => Math.max(0, Math.min(255, Math.round(v)))), from: 'rgb' };
  if (c && typeof c === 'object' && ['r', 'g', 'b'].every(k => Number.isFinite(c[k]))) return parseColour([c.r, c.g, c.b]);
  if (typeof c !== 'string') return null;
  const s = c.trim();
  if (/^#?[0-9a-f]{6}$/i.test(s)) return { rgb: hexToRgb(s.replace('#', '')), from: 'hex' };
  const key = s.toLowerCase().replace(/[\s_-]+/g, '').replace(/colou?r$/, '');
  if (CSS[key]) return { rgb: hexToRgb(CSS[key]), from: 'name', name: s.toLowerCase() };
  return null;
}
// How far apart two colours look: CIEDE2000 ΔE between sRGB colours (under 1 not visible, under 2.3 barely, under 10
// close). The game's paint RGB (_GET_PURCHASABLE_PAINT_RGB) is the shop swatch in 8-bit sRGB, the same space a
// "#RRGGBB" is in; on a car it is lit and has a finish, so a photo of the car never shows exactly that swatch.
function lab([r, g, b]) {
  const f = v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
function deltaE(c1, c2) {
  const [L1, a1, b1] = lab(c1), [L2, a2, b2] = lab(c2);
  const rad = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const ap1 = a1 * (1 + G), ap2 = a2 * (1 + G), Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hp = (b, a) => { if (!a && !b) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const h1 = hp(b1, ap1), h2 = hp(b2, ap2);
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = Cp1 * Cp2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * rad) / 2);
  const Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2;
  let hm = h1 + h2;
  if (Cp1 * Cp2 !== 0) hm = Math.abs(h1 - h2) <= 180 ? hm / 2 : hm < 360 ? (hm + 360) / 2 : (hm - 360) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const dTh = 30 * Math.exp(-(((hm - 275) / 25) ** 2)), Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T, Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}
const howFar = d => (d < 1 ? 'exact' : d < 2.3 ? 'indistinguishable' : d < 5 ? 'close' : d < 10 ? 'similar' : d < 20 ? 'noticeably different' : 'far off');
const round1 = x => Math.round(x * 10) / 10;

// Window tints. The coloured and darkness tints are items of two slots the game's mod shop draws from (window_tints and
// Factory Window Tint), which most cars do not list, so only the game's add fits them; the car's own tint slots hold
// numbered tints without colour data. The game gives tint items no colour value (the paint RGB native answers nothing,
// the tint index native -1), so a tint's colour and darkness are what its NAME says: "N% Black" is read as N% of light
// let through, the window-film convention (5% darkest; the darker "5% Black" against a lighter "70% Black" in pictures
// agrees, faintly), smokes and limo by their usual films, a colour name as that colour. This is a method, not data.
const TINT_SOURCES = { windowTints: 0x84FC20A8, factory: 0x8FA5BFC6 };
function tintColour(name) {
  if (!name) return null;
  const n = name.toLowerCase();
  if (/headlight|tail/.test(n)) return null;
  const glass = d => { const v = Math.round(235 * (1 - d)); return [v, v, v]; };
  if (/^no tint$|^none$/.test(n)) return { rgb: glass(0), darkness: 0 };
  const fb = /front (\d+)% back (\d+)%/.exec(n);
  if (fb) { const d = Math.round(100 - (Number(fb[1]) + Number(fb[2])) / 2) / 100; return { rgb: glass(d), darkness: d, split: { front: (100 - fb[1]) / 100, rear: (100 - fb[2]) / 100 } }; }
  const pct = /(\d+)%\s*(black|blue)/.exec(n);
  if (pct) {
    const d = Math.round(100 - Number(pct[1])) / 100;
    if (pct[2] === 'blue') { const v = 1 - d * 0.7; return { rgb: [Math.round(40 * v), Math.round(80 * v), Math.round(200 * v)], darkness: d, hue: 'blue' }; }
    return { rgb: glass(d), darkness: d };
  }
  const smoke = { 'light smoke': 0.5, 'medium smoke': 0.65, 'dark smoke': 0.8, 'deep smoke': 0.9, 'limo': 0.95, 'blackout': 0.98, 'murdered out': 0.98 };
  for (const [k, d] of Object.entries(smoke)) if (n.includes(k)) return { rgb: glass(d), darkness: d };
  for (const k of ['pink', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple'])
    if (new RegExp(`\\b${k}\\b`).test(n)) return { rgb: hexToRgb(CSS[k]), darkness: 0.3, hue: k };
  return null;
}

const VISUAL = [
  { prop: 'primary', slots: [S.primary], how: 'catalogue paint nearest to a colour (vehicle.paint)' },
  { prop: 'secondary', slots: [S.secondary, S.secondaryAlt], how: 'catalogue paint (vehicle.paint(c, { layer: "secondary" }))' },
  { prop: 'third', slots: [S.third], how: 'catalogue paint, the pearlescent / third layer' },
  { prop: 'trim', slots: [S.trim], how: 'a part the game lists for the Trim slot (vehicle.setColour("trim", c))' },
  { prop: 'windowTint', slots: TINT_SLOTS, how: 'the game\'s colour and darkness tints (window_tints, Factory Window Tint), fitted with the game\'s add (vehicle.windowTint); colour and darkness come from each tint\'s name' },
  { prop: 'wheels', slots: [S.rims, S.rimColour, S.tyres], how: 'rims, rim colourway and tyres (vehicle.wheels)' },
  { prop: 'livery', slots: [S.livery], how: 'livery / wrap items (vehicle.fit(item, { slot: "livery" }))' },
  { prop: 'headlightTint', slots: [S.headlightTint], how: 'headlight tint items (the "Pink Tint", "90% Black Tint"... items are these, not window tints)' },
  { prop: 'tailLightTint', slots: [S.tailTint], how: 'tail light tint items' },
  { prop: 'interiorColour', slots: [S.interiorColour], how: 'interior colourway items' },
  { prop: 'plateText', slots: [S.plateText], how: 'only the game\'s numbered plate-text items: free text has no setter in this build (only _RESET_VEHICLE_NUMBER_PLATE_TEXT exists)' },
  { prop: 'plateStyle', slots: [S.plateStyle], how: 'plate style items' },
];
const NOT_EXPOSED = {
  customRgb: 'no custom RGB paint: this build has no colour setter (the GTA V SET_VEHICLE_COLOURS / SET_VEHICLE_CUSTOM_*_COLOUR family is gone; GET_VEHICLE_COLOURS remains). A colour is matched to the nearest of the game\'s ~4,000 catalogue paints.',
  neon: 'no neon slot in the game\'s mod types; only SUPPRESS_NEONS_ON_VEHICLE (a switch) exists. Neon colour cannot be set.',
  lightColour: 'no headlight colour setter; headlight and tail light TINT are items where the vehicle lists those slots.',
  dirt: 'SET_VEHICLE_DIRT_LEVEL (0..15) exists but nothing reads it back (vehicle.dirt answers "dispatched").',
};

export const api = [
  { name: 'Vehicle.customs', sig: 'vehicle.customs({ parts = true, paints = "palette" | "all" | false } = {})',
    returns: '{ state, model, name, kit, slots: [{ slot, name, group, item, itemName, rgb?, parts: [{ item, name, rgb? }] }], paints: { primary|secondary|third: { slot, count, palette | list } }, tints: { options: [{ item, name, slot, darkness, nominal, hue?, split? }], current, unnamed, ownSlots: [{ slot, name, current, options, colourData }], note }, presets: [{ preset, name }], properties: { primary, secondary, third, trim, windowTint, wheels, livery, headlightTint, tailLightTint, interiorColour, plateText, plateStyle: { exposed, slots, how } }, notExposed: { customRgb, neon, lightColour, dirt }, fitted, warnings }',
    tags: ['vehicle', 'car', 'mods', 'customise', 'paint', 'colour', 'tint', 'windows', 'wheels', 'rims', 'parts', 'presets', 'livery', 'discover'],
    summary: 'Everything that can be changed on this vehicle, in one call, read from the game: every slot the game lists for it (by name and group, with the item in it now and the parts the game offers for it, named), the paint catalogue per paint layer (with paints: "palette" the nearest catalogue paint to 22 basic colours; "all" every paint with its colour), the game\'s window tints with the colour and darkness their names say (and the car\'s own numbered tint slots), the presets of its kit (named where known), and for each visual property whether the game exposes it at all on this vehicle. state "partial" names what could not be read. Its game requests go out together (about four, one round trip). The paint catalogue is read once per game session (a few frames the first time).',
    example: 'const car = await spawn.vehicle("lowline"); const c = await car.customs(); log(Object.keys(c.properties).filter(k => c.properties[k].exposed)); return c.tints' },
  { name: 'Vehicle.paint', sig: 'vehicle.paint(colour, { layer = "primary" | "secondary" | "third" | "trim" | "all" } = {})',
    returns: '{ ok, state, value: { path, asked, metric, layers: [{ layer, slot, item, name, rgb, deltaE, match, alternatives: [{ item, name, rgb, deltaE, match }], before, after, took }] }, warnings, reason? }',
    tags: ['vehicle', 'paint', 'colour', 'color', 'respray', 'pink', 'primary', 'secondary'], changes: 'vehicle',
    summary: 'Paint a vehicle a colour: a name ("hot pink", "navy"), "#RRGGBB" or [r, g, b]. This build has no custom-RGB paint, so the colour is matched to the nearest of the game\'s catalogue paints for that layer (value.path "nearest-catalogue-paint"; each layer says the paint\'s item, name, rgb (the shop swatch, sRGB), deltaE (CIEDE2000: under 1 invisible, under 5 close, 20+ far off), match in words, and alternatives: the next three nearest; a warning says when the catalogue has nothing close). The paint is fitted as the mod shop fits it (the paint in the slot off, the new one on) and the slot is read back 0.4 s later: state "verified" only when every layer holds the asked paint. "all" paints primary and secondary. A catalogue item hash ("0x...") is fitted as it is. vehicle.paint(0|1|2, "0x...") (layer index, item) is the old form.',
    example: 'const car = await spawn.vehicle("lowline"); const p = await car.paint("hot pink"); log(p.value.layers[0].name, p.value.layers[0].match); return p.state' },
  { name: 'Vehicle.windowTint', sig: 'vehicle.windowTint(colourOrDarkness)',
    returns: '{ ok, state, value: { asked, path, chosen: { item, name, slot, slotName, darkness, nominal, deltaE | darknessOff, match, took, method, note, landed: [{ slot, slotName, item, name }] }, alternatives: [3 next nearest], removed: [{ slot, slotName, item, name, took }] (for "none"), note }, warnings, reason? }',
    tags: ['vehicle', 'window', 'windows', 'tint', 'glass', 'pink', 'black', 'limo'], changes: 'vehicle',
    summary: 'Tint a vehicle\'s windows. The game\'s tints are items of its window_tints and Factory Window Tint slots: 5/10/20/30/40/50/60/70% Black, 50% Blue, Pink, Red, Orange, Yellow, Green, Cyan, Purple, Light/Medium/Dark/Deep Smoke, Limo, Blackout, Murdered Out, Front X% Back Y%. They have no colour value in the game, so a tint\'s colour and darkness are what its name says ("N% Black" = N% of light let through, so 5% is darkest). colourOrDarkness: a colour (name, "#RRGGBB", [r, g, b]: nearest tint by CIEDE2000 to what the names say), a darkness 0..1 (0 clear, 1 black), "N%" (as the game names its black tints), "limo", "none", or a tint item "0x...". Any tint fitted before is taken off, the new one put on with the game\'s add (most cars list none of these tints, the fit native refuses them), and checked 0.4 s later: the game puts a shop tint on as numbered tints in the car\'s own Window Tint 1/2/3 slots (chosen.landed), each read back in its slot. "none" empties those slots. value.chosen says what was fitted and how far it is from what was asked; alternatives the next three.',
    example: 'const car = await spawn.vehicle("lowline"); await car.paint("white"); const t = await car.windowTint("pink"); return t.value.chosen' },
  { name: 'Vehicle.setColour', sig: 'vehicle.setColour(slot, colour)', returns: 'as vehicle.fit',
    tags: ['vehicle', 'colour', 'trim', 'interior', 'rims', 'headlight'], changes: 'vehicle',
    summary: 'Put the part nearest to a colour in any slot whose parts have colours (trim, rim colourway, interior colourway, headlight tint...). slot: a slot name ("Trim", "Rim Colorway") or hash. Parts are compared by the RGB the game gives them, else by the colour their name says; value.choice says which part and how far off.',
    example: 'return await car.setColour("Trim", "gold")' },
  { name: 'Vehicle.fit', sig: 'vehicle.fit(part | [parts], { slot, any = true } = {})',
    returns: '{ ok, state, value: { fits: [{ slot, slotName, item, name, before, after, took, method, note? }], took, missed, unknown }, warnings, reason? }',
    tags: ['vehicle', 'mods', 'parts', 'fit', 'spoiler', 'bumper', 'livery', 'install'], changes: 'vehicle',
    summary: 'Fit parts: an item hash ("0x..."), a part name ("Carbon Spoiler", searched in the slot\'s parts, else the whole catalogue), "none" (empties the slot) or an index into the slot\'s parts (with slot). Fitted the mod shop\'s way (what is in the slot off, the new part on with the fit native) and read back 0.4 s later; a part the native refuses (not in the vehicle\'s kit) is tried once more with the game\'s own add (no kit check; any: false skips that), method says which took. state "verified" when every part is in its slot, "partial" / "refused" with each fit\'s note.',
    example: 'const c = await car.customs(); const s = c.slots.find(s => s.name === "Spoiler"); return await car.fit(s.parts[1].item)' },
  { name: 'Vehicle.removePart', sig: 'vehicle.removePart(partOrSlot)', returns: 'as vehicle.fit',
    tags: ['vehicle', 'mods', 'parts', 'remove'], changes: 'vehicle',
    summary: 'Take a part off (an item hash or name), or empty a slot (a slot name or hash). Read back 0.4 s later.',
    example: 'return await car.removePart("Spoiler")' },
  { name: 'Vehicle.wheels', sig: 'vehicle.wheels(rim, { colour } = {})', returns: 'as vehicle.fit',
    tags: ['vehicle', 'wheels', 'rims', 'tyres'], changes: 'vehicle',
    summary: 'Change the rims: a name, an index into the vehicle\'s rim list (customs().slots "Rims"), or an item hash; colour also sets the rim colourway when the vehicle lists one.',
    example: 'return await car.wheels(2)' },
  { name: 'Vehicle.parts', sig: 'vehicle.parts()', returns: '{ ok, state, value: { parts: [{ slot, slotName, item, name }], fitted, kit } }',
    tags: ['vehicle', 'mods', 'parts', 'read'],
    summary: 'The item in every slot of the vehicle now (value.parts, named) and every fitted part (value.fitted, hashes), read from the game. customs() is the fuller view.',
    example: 'return (await car.parts()).value.parts' },
  { name: 'Vehicle.presets', sig: 'vehicle.presets()', returns: '{ ok, state, value: { presets: [{ preset, name }], kit, versions } }',
    tags: ['vehicle', 'presets', 'police', 'taxi', 'kit'],
    summary: 'The presets of the vehicle\'s mod kit (_GET_POSSIBLE_PRESETS_FOR_VEHICLE), named where the game files name them, plus versions: the police / taxi / service presets of this model on other kits (a police car is the plain model with a police preset).',
    example: 'const p = await car.presets(); return await car.applyPreset(p.value.presets[0].preset)' },
  { name: 'Vehicle.applyPreset', sig: 'vehicle.applyPreset(preset)', returns: '{ ok, state, value: { preset, name, kitBefore, kitAfter, added, removed, bodyPutBack? } }',
    tags: ['vehicle', 'presets', 'police', 'kit'], changes: 'vehicle',
    summary: 'Apply a preset (hash or a name from presets()): its kit, parts and paint. Verified when the fitted parts or the kit changed (compared before and after, up to 1 s); a preset that would leave the body off (Police Stockade, Police Tempesta) has its body put back with the game\'s add. The game switches a kit only on a newly spawned vehicle: apply a version preset right after spawn.vehicle.',
    example: 'const car = await spawn.vehicle("lowline"); return await car.applyPreset((await car.presets()).value.versions[0].preset)' },
  { name: 'Vehicle.snapshot', sig: 'vehicle.snapshot()', returns: '{ ok, state, value: { snapshot, slots, parts } }',
    tags: ['vehicle', 'snapshot', 'save', 'restore'],
    summary: 'Read everything about the vehicle\'s look that can be read: every slot\'s item (paint, tint, wheels, parts) and every fitted part. Keep value.snapshot to restore later (the addon also keeps the last one per vehicle). Dirt has no getter and is not in it.',
    example: 'const s = await car.snapshot(); await car.paint("red"); return await car.restore(s.value.snapshot)' },
  { name: 'Vehicle.restore', sig: 'vehicle.restore(snapshot?)', returns: 'as vehicle.fit, plus removedLoose',
    tags: ['vehicle', 'snapshot', 'restore', 'undo'], changes: 'vehicle',
    summary: 'Put a vehicle back as a snapshot found it: every slot that differs, and parts outside the slots added or taken off; each read back 0.4 s later. Without an argument, the last snapshot taken of this vehicle.',
    example: 'return await car.restore()' },
  { name: 'Vehicle.dirt', sig: 'vehicle.dirt(level)', returns: '{ ok, state: "dispatched", value: { level } }',
    tags: ['vehicle', 'dirt', 'clean', 'dirty'], changes: 'vehicle',
    summary: 'Set how dirty a vehicle is: 0 clean .. 15 filthy (clamped, said). This build has no dirt getter, so it is "dispatched", never verified.',
    example: 'return await car.dirt(0)' },
  { name: 'garage.colour', sig: 'garage.colour(colour, { layer = "primary", limit = 5 } = {})',
    returns: '{ asked, path, nearest: [{ item, name, rgb, deltaE, match }] }', tags: ['vehicle', 'paint', 'colour', 'catalogue'],
    summary: 'The catalogue paints nearest to a colour for a paint layer, without painting anything: what vehicle.paint would pick and the next best. Reads the game\'s paint catalogue (once per session).',
    example: 'return await garage.colour("#FF69B4")' },
];

export function install(ctx) {
  const { req, handleOf, GtaError, files, E } = ctx;

  // An answer the addon gave: unsupported and failed are thrown with their reason, the rest returned as they are.
  const settle = (what, r) => {
    if (!r || typeof r !== 'object') throw new GtaError(`${what}: no answer from the game.`);
    if (r.state === 'unsupported' || r.state === 'failed')
      throw new GtaError(`${what}: ${r.state}: ${r.reason || 'no reason given'}${r.state === 'unsupported' ? ' (vehicle.customs() says what this vehicle and build expose)' : ''}`);
    return r;
  };
  const ask = async (what, op, params, timeout = 30000) => settle(what, await req(op, params, { timeout }));
  // A number is a hash only when it is large: small numbers are indexes (fit, wheels) or darkness (tint).
  const asHash = x => (typeof x === 'number' ? (Number.isInteger(x) && x > 0xFFFF ? hx(x) : null) : typeof x === 'string' && /^0x[0-9a-f]{1,8}$/i.test(x.trim()) ? hx(num(x)) : null);
  const named = (item, rgb) => ({ item, name: partName(item) || null, ...(rgb ? { rgb } : {}) });

  async function catalog(params, what) { return await ask(what, 'garage.catalog', params, 90000); }

  // A slot by name ("Spoiler", "Window Tint (Front)", "trim"), layer word, or hash.
  function slotOf(s) {
    if (s === undefined || s === null) return null;
    const h = asHash(s);
    if (h) return num(h);
    const k = String(s).toLowerCase().trim();
    if (LAYERS[k]) return LAYERS[k];
    if (k === 'rims' || k === 'wheels') return S.rims;
    if (k === 'livery' || k === 'wrap') return S.livery;
    for (const [hash, v] of names().slots) if (v.name.toLowerCase() === k) return hash;
    for (const [hash, v] of names().slots) if (v.name.toLowerCase().includes(k)) return hash;
    return joaat(k);
  }

  async function inspect(vehicle, { parts = true, partsLimit = 300 } = {}) {
    return await ask('vehicle.customs', 'garage.inspect', { vehicle: await handleOf(vehicle), parts, partsLimit });
  }

  // A part by name: the slot's parts first, then every named part.
  function findByName(nameStr, slotParts) {
    const k = String(nameStr).toLowerCase().trim();
    const pick = list => list.find(h => (partName(h) || '').toLowerCase() === k) || list.find(h => (partName(h) || '').toLowerCase().includes(k));
    const inSlot = slotParts ? pick(slotParts.map(num)) : null;
    if (inSlot) return inSlot;
    for (const [h, n] of names().parts) if (n.toLowerCase() === k) return h;
    return null;
  }

  const enrichFits = r => {
    for (const f of r.value?.fits || []) {
      if (f.slot) f.slotName = slotName(f.slot);
      if (f.item) f.name = partName(f.item);
      if (f.after && f.after !== 'unknown') f.afterName = partName(f.after);
    }
    return r;
  };
  const fitRaw = async (vehicle, fits, what, any = true) =>
    enrichFits(await ask(what, 'garage.fit', { vehicle: await handleOf(vehicle), fits, any }));

  // Every paint of these slots in one request: { slotHex: [{ item, rgb: "#RRGGBB", c: [r, g, b] }] }.
  async function paintsIn(slots, what) {
    const r = await catalog({ paintsIn: slots.map(hx) }, what);
    const out = {};
    for (const [slot, list] of Object.entries(r.value.paintsIn || {}))
      out[num(slot)] = list.map(x => { const [item, rgb] = x.split(':'); return { item, rgb, c: hexToRgb(rgb.slice(1)) }; });
    return { lists: out, catalogue: r };
  }
  // The paints of a list nearest to a colour by CIEDE2000, named, each with how far off it is.
  // When nothing in the list is close (the best is 10 or more off), the order among the near-ties is decided by how
  // much of the colour's strength a paint keeps: CIEDE2000 forgives a loss of chroma on vivid colours, so the paint
  // "nearest" to hot pink was a greyish mauve (14.3) ahead of the catalogue's vivid pink (14.9), and nobody asked
  // for pink means mauve. A quarter of the chroma lost is added to the distance for ranking; deltaE stays the real one.
  function rank(list, rgb, limit) {
    const all = (list || []).map(p => ({ p, d: deltaE(rgb, p.c) })).sort((x, y) => x.d - y.d);
    if (all.length && all[0].d >= 10) {
      const chroma = c => { const [, a, b] = lab(c); return Math.hypot(a, b); }, want = chroma(rgb);
      for (const x of all) x.s = x.d + 0.25 * Math.max(0, want - chroma(x.p.c));
      all.sort((x, y) => x.s - y.s);
    }
    return all.slice(0, limit)
      .map(({ p, d }) => ({ item: p.item, name: partName(p.item), rgb: p.rgb, deltaE: round1(d), match: howFar(d) }));
  }
  async function nearestPaint(slot, rgb, limit = 5) {
    const { lists, catalogue } = await paintsIn([slot], 'paint');
    return { list: rank(lists[slot], rgb, limit), catalogue };
  }

  async function paint(vehicle, colour, opts = {}) {
    // The old form: paint(layerIndex, itemHash).
    if (typeof colour === 'number' && colour >= 0 && colour <= 2 && Number.isInteger(colour) && typeof opts === 'string' && asHash(opts))
      return await fitRaw(vehicle, [{ item: opts, slot: hx([S.primary, S.secondary, S.third][colour]) }], 'vehicle.paint');
    const { layer = 'primary' } = opts || {};
    const layerList = layer === 'all' ? ['primary', 'secondary'] : [String(layer).toLowerCase()];
    for (const l of layerList) if (!LAYERS[l]) throw new GtaError(`vehicle.paint: layer "${layer}" is not one of primary, secondary, third, trim, all.`);
    const direct = asHash(colour);
    const parsed = direct ? null : parseColour(colour);
    if (!direct && !parsed) throw new GtaError(`vehicle.paint: "${colour}" is not a colour: use a name (${PALETTE.slice(0, 8).join(', ')}...), "#RRGGBB" or [r, g, b], or a catalogue paint "0x...".`);
    const plan = [], warnings = [];
    const paintLayers = layerList.filter(l => l !== 'trim');
    const want = [...new Set(paintLayers.flatMap(l => (LAYERS[l] === S.secondary ? [S.secondary, S.secondaryAlt] : [LAYERS[l]])))];
    const { lists } = !direct && want.length ? await paintsIn(want, 'vehicle.paint') : { lists: {} };
    for (const l of layerList) {
      const slot = LAYERS[l];
      if (direct) { plan.push({ layer: l, slot, item: direct }); continue; }
      if (l === 'trim') {
        const t = await chooseByColour(vehicle, slot, parsed.rgb, 'vehicle.paint');
        plan.push({ layer: l, slot, ...t });
        continue;
      }
      let used = slot, list = rank(lists[slot], parsed.rgb, 4);
      if (!list.length && slot === S.secondary) { used = S.secondaryAlt; list = rank(lists[used], parsed.rgb, 4); }
      if (!list.length) { warnings.push(`no catalogue paint for the ${l} layer`); continue; }
      plan.push({ layer: l, slot: used, ...list[0], alternatives: list.slice(1) });
    }
    if (!plan.length) throw new GtaError(`vehicle.paint: the game's catalogue has no paint for ${layerList.join(' / ')} (${warnings.join('; ')}).`);
    const r = await fitRaw(vehicle, plan.map(p => ({ item: p.item, slot: hx(p.slot) })), 'vehicle.paint');
    const fits = r.value.fits || [];
    const layers = plan.map((p, i) => ({ layer: p.layer, slot: hx(p.slot), item: p.item, name: p.name || partName(p.item), rgb: p.rgb || null,
      deltaE: p.deltaE ?? null, match: p.match || (direct ? 'as asked (an item)' : null), ...(p.alternatives ? { alternatives: p.alternatives } : {}),
      before: fits[i]?.before, after: fits[i]?.after, took: fits[i]?.took, method: fits[i]?.method, note: fits[i]?.note }));
    const path = direct ? 'catalogue-item' : layers.every(x => x.deltaE !== null && x.deltaE < 1) ? 'exact-catalogue-paint' : 'nearest-catalogue-paint';
    const far = layers.filter(x => x.deltaE !== null && x.deltaE >= 10);
    if (far.length) warnings.push(`the game's ${far.map(x => x.layer).join(' / ')} catalogue has nothing close to ${rgbToHex(parsed.rgb)}: the nearest is ${far.map(x => `${x.name || x.item} ${x.rgb} (ΔE ${x.deltaE})`).join(', ')}; alternatives lists the next ones`);
    if (NAMES_MISSING()) warnings.push(NAMES_MISSING());
    // The paint that was fitted is on the car: that much is verified. Whether it is the colour asked for is a
    // second question, and when the nearest paint is visibly another colour the answer is "partial": the user asked
    // for a colour, not for a catalogue item.
    const off = !direct && far.length > 0 && r.state === 'verified';
    return { ...r, ...(off ? { state: 'partial', reason: `fitted and read back, but the nearest catalogue paint is not the colour asked: ${far.map(x => `${x.layer} ${x.rgb} is ${x.match} from ${rgbToHex(parsed.rgb)} (ΔE ${x.deltaE})`).join('; ')}. alternatives lists the next nearest; vehicle.customs({ paints: "all" }) lists every paint` } : {}),
      value: { path, asked: direct || (parsed && rgbToHex(parsed.rgb)), askedAs: parsed?.name || colour, metric: direct ? undefined : 'CIEDE2000 against the catalogue swatch (sRGB)', layers, why: direct ? undefined : NOT_EXPOSED.customRgb }, warnings: [...(r.warnings || []), ...warnings] };
  }

  // The part of a slot nearest to a colour, by the RGB the game gives it, else by what its name says.
  async function chooseByColour(vehicle, slot, rgb, what) {
    const ins = await inspect(vehicle, { parts: true, partsLimit: 4096 });
    const s = (ins.value.slots || []).find(x => num(x.slot) === slot);
    if (!s || !s.parts || !s.parts.length) throw new GtaError(`${what}: this vehicle lists no parts for slot ${slotName(slot) || hx(slot)} (vehicle.customs() shows its slots).`);
    let best = null;
    for (const item of s.parts) {
      const c = s.partsRgb?.[item] ? { rgb: hexToRgb(s.partsRgb[item].slice(1)), by: 'game rgb' } : (() => { const t = tintColour(partName(item)); return t ? { rgb: t.rgb, by: 'name' } : null; })();
      if (!c) continue;
      const d = deltaE(rgb, c.rgb);
      if (!best || d < best.d) best = { item, d, rgb: rgbToHex(c.rgb), by: c.by };
    }
    if (!best) throw new GtaError(`${what}: none of the ${s.parts.length} parts of ${slotName(slot) || hx(slot)} has a colour the game or its name gives.`);
    return { item: best.item, name: partName(best.item), rgb: best.rgb, deltaE: Math.round(best.d * 10) / 10, match: howFar(best.d), colourFrom: best.by };
  }

  // The game's colour and darkness window tints, each with what its name says: [{ item, name, slot, rgb, darkness, hue? }].
  function tintOptions(itemsIn) {
    const out = [], unnamed = [];
    for (const [slot, list] of Object.entries(itemsIn || {}))
      for (const item of list) {
        const name = partName(item), t = tintColour(name);
        if (t) out.push({ item, name, slot: hx(num(slot)), ...t });
        else unnamed.push(item);
      }
    return { options: out, unnamed };
  }
  const TINT_NOTE = 'The game gives window tints no colour value (no paint RGB, tint index -1): a tint\'s colour and darkness are what its name says. "N% Black" is read as N% of light let through (5% darkest). A shop tint is put on with the game\'s add and lands as numbered tints in the car\'s own Window Tint slots (landed), which are read back.';

  async function tint(vehicle, want, { windows = 'all' } = {}) {
    const what = 'vehicle.windowTint';
    const warnings = [];
    if (windows !== 'all') warnings.push(`windows "${windows}": the game's coloured and darkness tints cover every window; only the "Front X% Back Y%" factory tints differ front to back`);
    const sources = Object.values(TINT_SOURCES);
    const [ins, cat] = await Promise.all([inspect(vehicle, { parts: false }), catalog({ itemsIn: sources.map(hx) }, what)]);
    const { options, unnamed } = tintOptions(cat.value.itemsIn);
    const all = new Set(Object.values(cat.value.itemsIn || {}).flat().map(num));
    // What the windows wear now: the numbered tints in the car's own tint slots (a shop tint lands there).
    const own = (ins.value.slots || []).filter(x => TINT_SLOTS.includes(num(x.slot)) && x.item && x.item !== 'unknown' && num(x.item) !== 0 && num(x.item) !== num(x.slot));
    if (!all.size) throw new GtaError(`${what}: unsupported: the game's catalogue has no items in its window tint slots (window_tints ${hx(TINT_SOURCES.windowTints)}, Factory Window Tint ${hx(TINT_SOURCES.factory)}).`);
    if (!options.length) throw new GtaError(`${what}: the game's ${all.size} window tints have no names here, so their colour and darkness are unknown: ${NAMES_MISSING() || 'no tint name says a colour'}. A tint item "0x..." still fits.`);
    const direct = asHash(want);
    let target = null, path, pick = null, ranked = [];
    const neutral = options.filter(o => !o.hue && !o.split);
    if (direct) {
      if (!all.has(num(direct))) throw new GtaError(`${what}: ${direct} is not one of the game's window tints (garage.items("${hx(TINT_SOURCES.windowTints)}") lists them).`);
      path = 'tint-item';
      const o = options.find(x => num(x.item) === num(direct));
      pick = o || { item: hx(num(direct)), name: partName(direct), slot: hx(Object.entries(cat.value.itemsIn).find(([, l]) => l.map(num).includes(num(direct)))[0]) };
    } else if (want === 'none' || want === false || want === 0 || /^\s*(none|no tint|clear)\s*$/i.test(String(want))) {
      path = 'none';
    } else {
      let dark = null;
      if (typeof want === 'number' && want >= 0 && want <= 1) dark = want;
      else if (typeof want === 'string' && /^\s*\d{1,3}\s*%\s*(black)?\s*$/i.test(want)) dark = (100 - Math.min(100, parseInt(want, 10))) / 100;
      else if (typeof want === 'string' && tintColour(want) && !tintColour(want).hue) dark = tintColour(want).darkness;
      if (dark !== null) {
        target = { darkness: dark }; path = 'nearest-darkness';
        ranked = neutral.map(o => ({ o, d: Math.abs(o.darkness - dark) * 100 })).sort((x, y) => x.d - y.d);
      } else {
        const p = parseColour(want);
        if (!p) throw new GtaError(`${what}: "${want}" is not a colour, a darkness 0..1, "N%" (light let through, as the game names its black tints), "limo", "none" or a tint item "0x...".`);
        target = { rgb: p.rgb }; path = 'nearest-tint-colour';
        ranked = options.map(o => ({ o, d: deltaE(p.rgb, o.rgb) })).sort((x, y) => x.d - y.d);
      }
      pick = ranked[0].o;
    }
    const describe = (o, d) => ({ item: o.item, name: o.name, slot: o.slot, slotName: num(o.slot) === TINT_SOURCES.factory ? 'Factory Window Tint' : 'window_tints',
      ...(o.darkness !== undefined ? { darkness: o.darkness } : {}), ...(o.rgb ? { nominal: rgbToHex(o.rgb) } : {}), ...(o.split ? { split: o.split } : {}),
      ...(d === undefined ? {} : target.darkness !== undefined ? { darknessOff: round1(d) / 100 } : { deltaE: round1(d), match: o.hue ? `by name (${o.name})` : howFar(d) }) });
    // A new tint replaces the numbered tints in those slots; "none" empties them.
    const fits = pick ? [{ item: pick.item, slot: pick.slot }] : own.map(x => ({ slot: x.slot }));
    if (!fits.length) return { ok: true, state: 'verified', value: { asked: want, path, chosen: null, removed: [], note: 'the windows wore no tint' }, warnings };
    const r = await fitRaw(vehicle, fits, what, true);
    const out = r.value.fits || [];
    const last = out[out.length - 1] || {};
    const chosen = pick ? { ...describe(pick, ranked[0]?.d), took: last.took, method: last.method, note: last.note,
      landed: (last.landed || []).map(l => ({ ...l, slotName: slotName(l.slot), name: partName(l.item) })) } : null;
    const removed = pick ? [] : out.map((f, i) => ({ slot: f.slot, slotName: slotName(f.slot), item: own[i] && own[i].item, name: own[i] && partName(own[i].item), took: f.took }));
    if (target?.rgb && ranked[0]) {
      const d = ranked[0].d;
      if (!pick.hue && d >= 10) warnings.push(`the game has no window tint coloured like ${rgbToHex(target.rgb)}: the nearest is ${pick.name} (ΔE ${round1(d)} to what its name says)`);
      else if (pick.hue) warnings.push(`${pick.name}: a tint the game names ${pick.hue}; its shade on the glass is the game's (it has no colour value). ΔE ${round1(d)} is to ${pick.hue} as CSS defines it`);
    }
    if (unnamed.length) warnings.push(`${unnamed.length} window tints have no colour in their name and were not considered`);
    return { ...r, value: { asked: want, path, chosen, alternatives: ranked.slice(1, 4).map(x => describe(x.o, x.d)), removed, note: TINT_NOTE }, warnings: [...(r.warnings || []), ...warnings] };
  }

  async function fitParts(vehicle, partSpec, { slot, any = true } = {}) {
    const list = Array.isArray(partSpec) ? partSpec : [partSpec];
    const s = slotOf(slot);
    let slotParts = null;
    const needList = list.some(p => !asHash(p) && p !== 'none');
    if (needList && s) {
      const ins = await inspect(vehicle, { parts: true, partsLimit: 4096 });
      slotParts = (ins.value.slots || []).find(x => num(x.slot) === s)?.parts || [];
    }
    const fits = [];
    for (const p of list) {
      if (p === 'none' || p === null) { if (!s) throw new GtaError('vehicle.fit("none") needs { slot }.'); fits.push({ slot: hx(s) }); continue; }
      let item = asHash(p);
      if (!item && Number.isInteger(p) && slotParts) item = slotParts[p] ?? null;
      if (!item && typeof p === 'string') item = findByName(p, slotParts) ? hx(findByName(p, slotParts)) : null;
      if (!item) throw new GtaError(`vehicle.fit: no part "${p}"${s ? ' in ' + (slotName(s) || hx(s)) : ''}${slotParts ? ' (it lists ' + slotParts.length + ': ' + slotParts.slice(0, 6).map(h => partName(h) || h).join(', ') + '...)' : ''}. vehicle.customs() lists every slot\'s parts.`);
      fits.push({ item, ...(s ? { slot: hx(s) } : {}) });
    }
    return await fitRaw(vehicle, fits, 'vehicle.fit', any);
  }

  async function removePart(vehicle, x) {
    const h = asHash(x);
    if (h) return await fitRaw(vehicle, [{ item: h, remove: true }], 'vehicle.removePart');
    const byName = findByName(x, null);
    if (byName) return await fitRaw(vehicle, [{ item: hx(byName), remove: true }], 'vehicle.removePart');
    return await fitRaw(vehicle, [{ slot: hx(slotOf(x)) }], 'vehicle.removePart');
  }

  async function modelName(vehicle) {
    try {
      const rec = files.modelRecord(await vehicle.model());
      return rec ? rec.model : null;
    } catch { return null; }
  }

  async function presets(vehicle, knownModel) {
    const [r, model] = await Promise.all([ask('vehicle.presets', 'vehicle.presets', { vehicle: await handleOf(vehicle) }),
      knownModel !== undefined ? knownModel : modelName(vehicle)]);
    const kits = model ? names().kits.get(model) || [] : [];
    const list = (r.value.presets || []).map(p => ({ preset: p, name: names().presetName.get(num(p)) || null }));
    const own = new Set(list.map(p => num(p.preset)));
    const versions = [];
    for (const k of kits) k.presets.forEach((p, i) => { if (!own.has(p)) versions.push({ preset: hx(p), name: names().presetName.get(p) || `${k.name} ${i + 1}`, kit: hx(k.kit) }); });
    return { ...r, value: { ...r.value, presets: list, versions, model } };
  }

  // Everything in one go: the requests are issued together (one round trip), not one after the other.
  async function customs(vehicle, { parts = true, paints = 'palette' } = {}) {
    const warnings = [];
    const layers = [['primary', S.primary], ['secondary', S.secondary], ['third', S.third]];
    const modelP = modelName(vehicle);
    const [ins, model, cat, pr] = await Promise.all([
      inspect(vehicle, { parts, partsLimit: 4096 }),
      modelP,
      catalog({ ...(paints ? { paintsIn: layers.map(l => hx(l[1])) } : {}), itemsIn: Object.values(TINT_SOURCES).map(hx) }, 'vehicle.customs')
        .catch(e => { warnings.push('catalogue: ' + e.message); return null; }),
      presets(vehicle, modelP).catch(e => { warnings.push('presets: ' + e.message); return null; }),
    ]);
    const v = ins.value;
    warnings.unshift(...(ins.warnings || []));
    let record = null;
    try { const K = await E.know(); record = K && model ? K.get('vehicle', model) : null; } catch { /* no knowledge base */ }
    const slots = (v.slots || []).map(s => ({
      slot: s.slot, name: slotName(s.slot) || null, group: slotGroup(s.slot), item: s.item, itemName: s.item && s.item !== 'unknown' ? partName(s.item) : null,
      ...(s.rgb ? { rgb: s.rgb } : {}), ...(s.listed === false ? { listed: false } : {}),
      ...(s.parts ? { parts: s.parts.map(p => named(p, s.partsRgb?.[p])), partsTotal: s.partsTotal } : {}),
    }));
    const has = new Set(slots.map(s => num(s.slot)));
    const tintOpts = cat ? tintOptions(cat.value.itemsIn) : { options: [], unnamed: [] };
    const fittedSet = new Set((v.fitted || []).map(num));
    const properties = {};
    for (const p of VISUAL) {
      const present = p.slots.filter(x => has.has(x));
      const exposed = present.length > 0 || ['primary', 'secondary', 'third'].includes(p.prop) || (p.prop === 'windowTint' && tintOpts.options.length > 0);
      properties[p.prop] = { exposed, slots: present.map(hx), how: p.how };
    }
    const tints = {
      note: TINT_NOTE,
      current: tintOpts.options.filter(o => fittedSet.has(num(o.item))).map(o => ({ item: o.item, name: o.name })),
      options: tintOpts.options.map(o => ({ item: o.item, name: o.name, slot: o.slot, darkness: o.darkness, nominal: rgbToHex(o.rgb), ...(o.hue ? { hue: o.hue } : {}), ...(o.split ? { split: o.split } : {}) })),
      unnamed: tintOpts.unnamed.length,
      ownSlots: slots.filter(s => TINT_SLOTS.includes(num(s.slot))).map(s => ({ slot: s.slot, name: s.name, current: s.itemName || s.item, options: (s.parts || []).length,
        colourData: (s.parts || []).some(p => tintColour(p.name)) })),
    };
    const paintInfo = {};
    if (paints && cat) {
      const per = cat.value.paintsIn || {};
      for (const [layer, slot] of layers) {
        const list = (per[hx(slot)] || []).map(x => { const [item, rgb] = x.split(':'); return { item, rgb, c: hexToRgb(rgb.slice(1)) }; });
        const info = { slot: hx(slot), count: list.length };
        if (paints === 'all') info.list = list.map(p => named(p.item, p.rgb));
        else if (list.length) {
          info.palette = {};
          for (const c of PALETTE) { const [best] = rank(list, hexToRgb(CSS[c]), 1); if (best) info.palette[c] = best; }
        }
        paintInfo[layer] = info;
      }
      if (cat.warnings?.length) warnings.push(...cat.warnings);
    }
    if (NAMES_MISSING()) warnings.push(NAMES_MISSING());
    return {
      state: ins.state, model, name: record?.name || model, class: record?.class || null, kit: v.kit,
      slots, paints: paintInfo, tints, presets: pr?.value.presets || [], versions: pr?.value.versions || [],
      properties, notExposed: NOT_EXPOSED, fitted: (v.fitted || []).map(h => named(h)), engine: v.engine, warnings,
    };
  }

  return {
    globals: {
      garage: {
        async colour(colour, { layer = 'primary', limit = 5 } = {}) {
          const p = parseColour(colour);
          if (!p) throw new GtaError(`garage.colour: "${colour}" is not a colour (a name, "#RRGGBB" or [r, g, b]).`);
          const slot = LAYERS[String(layer).toLowerCase()];
          if (!slot) throw new GtaError(`garage.colour: layer is primary, secondary or third, not "${layer}".`);
          const { list } = await nearestPaint(slot, p.rgb, limit);
          return { asked: rgbToHex(p.rgb), path: list[0] && list[0].deltaE < 1 ? 'exact-catalogue-paint' : 'nearest-catalogue-paint', nearest: list, why: NOT_EXPOSED.customRgb };
        },
        parseColour,
        // Every catalogue item of a slot (slot name or hash), named, with the colour the game gives it when it is a paint.
        async items(slot, { limit = 2000 } = {}) {
          const s = slotOf(slot);
          const r = await catalog({ itemsOf: hx(s), limit }, 'garage.items');
          return { slot: hx(s), slotName: slotName(s), total: r.value.listTotal, items: r.value.list.map(h => named(h)) };
        },
        // What the game says about one item: its slot, colour, and (research) its definition's bytes.
        async item(item, { bytes = 256 } = {}) {
          const h = asHash(item) || (typeof item === 'string' && findByName(item, null) ? hx(findByName(item, null)) : null);
          if (!h) throw new GtaError(`garage.item: "${item}" is not an item hash or a known part name.`);
          const r = await ask('garage.item', 'garage.item', { item: h, bytes });
          return { ...r.value, name: partName(h), slotName: r.value.slot ? slotName(r.value.slot) : null };
        },
      },
    },
    into: {
      Vehicle: {
        async customs(opts) { return await customs(this, opts); },
        async paint(colour, opts) { return await paint(this, colour, opts); },
        async windowTint(want, opts) { return await tint(this, want, opts); },
        async setColour(slot, colour) {
          const s = slotOf(slot);
          const p = parseColour(colour);
          if (!p) throw new GtaError(`vehicle.setColour: "${colour}" is not a colour.`);
          const c = await chooseByColour(this, s, p.rgb, 'vehicle.setColour');
          const r = await fitRaw(this, [{ item: c.item, slot: hx(s) }], 'vehicle.setColour');
          return { ...r, value: { ...r.value, choice: c } };
        },
        async fit(part, opts) { return await fitParts(this, part, opts); },
        async removePart(x) { return await removePart(this, x); },
        async wheels(rim, { colour } = {}) {
          const r = await fitParts(this, rim, { slot: S.rims });
          if (colour === undefined) return r;
          const p = parseColour(colour);
          if (!p) throw new GtaError(`vehicle.wheels: colour "${colour}" is not a colour.`);
          const c = await chooseByColour(this, S.rimColour, p.rgb, 'vehicle.wheels');
          const r2 = await fitRaw(this, [{ item: c.item, slot: hx(S.rimColour) }], 'vehicle.wheels');
          return { ...r, value: { ...r.value, colour: { ...r2.value, choice: c } }, state: r.state === 'verified' && r2.state === 'verified' ? 'verified' : 'partial' };
        },
        async parts() {
          const r = await inspect(this, { parts: false });
          const parts = (r.value.parts || []).map(p => ({ ...p, slotName: slotName(p.slot), name: partName(p.item) }));
          return { ...r, value: { ...r.value, parts, count: parts.length } };
        },
        async presets() { return await presets(this); },
        async applyPreset(preset) {
          let h = asHash(preset);
          if (!h && typeof preset === 'string') {
            const k = preset.toLowerCase();
            for (const [ph, n] of names().presetName) if (n.toLowerCase() === k) { h = hx(ph); break; }
          }
          if (!h) throw new GtaError(`vehicle.applyPreset: "${preset}" is not a preset hash or a known preset name (vehicle.presets() lists them).`);
          const r = await ask('vehicle.applyPreset', 'garage.applyPreset', { vehicle: await handleOf(this), preset: h }, 30000);
          return { ...r, value: { ...r.value, name: names().presetName.get(num(h)) || null } };
        },
        async snapshot() { return await ask('vehicle.snapshot', 'garage.snapshot', { vehicle: await handleOf(this) }); },
        async restore(snapshot) {
          return enrichFits(await ask('vehicle.restore', 'garage.restore', { vehicle: await handleOf(this), ...(snapshot && typeof snapshot === 'object' ? { snapshot } : {}) }));
        },
        async dirt(level) {
          if (!Number.isFinite(level)) throw new GtaError('vehicle.dirt(level): a number, 0 clean .. 15 filthy.');
          return await ask('vehicle.dirt', 'garage.dirt', { vehicle: await handleOf(this), level });
        },
      },
    },
  };
}

// ---- checks ------------------------------------------------------------------------------------------------------
// The simulated car (tools/sim/ext/w10.inc): white primary 0xC1000004, black secondary, No Tint 0x23EC9125 in Window
// Tint (Front), rims 0xD1000001; paints include hot pink 0xC1000002 (#F5379B) and light pink 0xC1000006; tints Pink
// 0x8019A39F, 90% Black 0x094B7189, Blue; spoilers 0xE1000001..3 listed, 0xE1000009 only in the catalogue (the fit
// native's kit check refuses it, the game's add takes it). Every change lands a frame later.
const SIM = 'const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true });';
export const checks = [
  { name: 'garage: customs lists slots, the game tints by name, paints and what is not exposed', in: ['sim'], changes: true,
    code: `${SIM} const c = await car.customs(); await car.delete(); const own = c.tints.ownSlots.find(x => x.name === "Window Tint (Front)"); log(c.state, c.slots.length, JSON.stringify(c.paints.primary && c.paints.primary.palette && c.paints.primary.palette.pink), c.tints.options.map(o => o.name + " " + o.darkness).join(","), JSON.stringify(own)); return c.slots.length >= 9 && own && own.colourData === false && c.tints.options.some(o => o.name === "Pink" && o.hue === "pink") && c.tints.options.some(o => o.name === "5% Black" && o.darkness === 0.95) && !c.tints.options.some(o => /Pink Tint/.test(o.name)) && c.paints.primary.count === 6 && c.paints.primary.palette.pink && c.properties.windowTint.exposed === true && c.properties.livery.exposed === false && /neon/i.test(c.notExposed.neon) && c.presets.length === 3` },
  { name: 'garage: paint by a colour name picks the nearest paint and reads it back', in: ['sim'], changes: true,
    code: `${SIM} const p = await car.paint("deep pink"); const back = (await car.parts()).value.parts.find(x => x.slot === "0xFDB508CB"); await car.delete(); const l = p.value.layers[0]; log(p.state, p.value.path, l.item, l.deltaE, l.match, back && back.item); return p.state === "verified" && p.value.path === "nearest-catalogue-paint" && l.item === "0xC1000002" && l.took === true && l.after === "0xC1000002" && back.item === "0xC1000002" && typeof l.deltaE === "number" && /custom RGB/.test(p.value.why)` },
  { name: 'garage: hex and secondary layer, and a non-colour is refused with the forms to use', in: ['sim'], changes: true,
    code: `${SIM} const p = await car.paint("#C81414", { layer: "secondary" }); let msg = ""; try { await car.paint("sparkly") } catch (e) { msg = e.message } await car.delete(); const l = p.value.layers[0]; log(p.state, l.item, l.match, msg); return p.state === "verified" && l.item === "0xC2000001" && l.match === "exact" && p.value.path === "exact-catalogue-paint" && /not a colour/.test(msg)` },
  { name: 'garage: pink windows, then a darkness, then none: fitted with the game add and verified by the fitted list', in: ['sim'], changes: true,
    code: `${SIM} const t = await car.windowTint("pink"); const t2 = await car.windowTint(0.9); const t3 = await car.windowTint("none"); const left = (await car.parts()).value.parts.filter(p => ["0xA008B82C", "0x8ECA95B0", "0xA6C3459D"].includes(p.slot)); await car.delete(); log(t.state, JSON.stringify(t.value.chosen), JSON.stringify(t.value.alternatives), t2.state, JSON.stringify(t2.value.chosen), t3.state, JSON.stringify(t3.value.removed), JSON.stringify(left)); return t.state === "verified" && t.value.chosen.name === "Pink" && t.value.chosen.method === "game-add" && t.value.chosen.took === true && t.value.chosen.landed.length === 3 && t.value.alternatives.length === 3 && t2.state === "verified" && t2.value.chosen.name === "10% Black" && t2.value.chosen.darknessOff === 0 && t2.value.chosen.landed.length === 3 && t3.state === "verified" && t3.value.removed.length >= 3 && t3.value.removed.every(x => x.took === true) && left.every(p => p.item === "0x00000000")` },
  { name: "garage: fit a listed part with the native, an unlisted one with the game's add, remove one", in: ['sim'], changes: true,
    code: `${SIM} const a = await car.fit("0xE1000002"); const b = await car.fit("0xE1000009"); const r = await car.removePart("0xE1000009"); await car.delete(); log(a.state, a.value.fits[0].method, b.state, b.value.fits[0].method, b.value.fits[0].note, r.state, r.value.fits[0].after); return a.state === "verified" && a.value.fits[0].method === "fit-native" && b.state === "verified" && b.value.fits[0].method === "game-add" && r.state === "verified" && r.value.fits[0].took === true` },
  { name: 'garage: presets named and applied, verified by the parts and kit changing', in: ['sim'], changes: true,
    code: `${SIM} const ps = await car.presets(); const a = await car.applyPreset("0x90000003"); await car.delete(); log(ps.value.presets.length, a.state, a.value.kitBefore, a.value.kitAfter, JSON.stringify(a.value.added)); return ps.value.presets.length === 3 && a.state === "verified" && a.value.kitBefore === "0xA547B790" && a.value.kitAfter === "0x5542604E" && a.value.added.includes("0xE1000003")` },
  { name: 'garage: snapshot and restore put paint, tint and parts back', in: ['sim'], changes: true,
    code: `${SIM} const s = await car.snapshot(); await car.paint("hot pink"); await car.windowTint("blue"); await car.fit("0xE1000009"); const r = await car.restore(s.value.snapshot); const after = await car.snapshot(); await car.delete(); const a = after.value.snapshot.slots, b = s.value.snapshot.slots; log(r.state, r.value.took, r.value.missed, JSON.stringify(r.value.removedLoose), JSON.stringify(a)); return r.state === "verified" && JSON.stringify(a) === JSON.stringify(b) && after.value.snapshot.parts.length === s.value.snapshot.parts.length` },
  { name: 'garage: dirt is dispatched and says there is no getter', in: ['sim'], changes: true,
    code: `${SIM} const d = await car.dirt(20); await car.delete(); log(d.state, d.reason, JSON.stringify(d.warnings)); return d.state === "dispatched" && d.value.level === 15 && /no dirt getter/.test(d.reason) && d.warnings.some(w => /clamped/.test(w))` },
  { name: 'garage: colour lookup, setColour and wheels work in the simulator', in: ['sim'], changes: true,
    code: `${SIM} const gc = await garage.colour("hot pink"); const sc = await car.setColour("0xFDB508CB", "deep pink"); const wh = await car.wheels("0xD1000002"); await car.delete(); log(gc.path, sc.state, wh.state); return gc.nearest.length > 0 && sc.state === "verified" && wh.state === "verified"` },

  // ---- in the game (the coordinator runs these; each logs what it read so the result says which assumption held) ----
  { name: 'game: garage reads a spawned car (routines, slot list, catalogue)', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
const c = await car.customs();
log("engine", JSON.stringify(c.engine), "state", c.state, "warnings", JSON.stringify(c.warnings));
log("slots", c.slots.length, "with parts", c.slots.filter(s => s.parts && s.parts.length).length, "fitted", c.fitted.length, "kit", c.kit);
log("paints", JSON.stringify(Object.fromEntries(Object.entries(c.paints).map(([k, v]) => [k, v.count]))), "pink", JSON.stringify(c.paints.primary && c.paints.primary.palette && c.paints.primary.palette.pink));
log("tints", c.tints.options.length, "named,", c.tints.unnamed, "unnamed; own slots", JSON.stringify(c.tints.ownSlots));
log("exposed", Object.keys(c.properties).filter(k => c.properties[k].exposed).join(","));
log("presets", JSON.stringify(c.presets), "versions", c.versions.length);
await car.delete();
return c.slots.length > 0 && c.paints.primary && c.paints.primary.count > 0` },
  { name: 'game: paint a spawned car a named colour and read it back', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
try {
const before = (await car.parts()).value.parts.find(p => p.slot === "0xFDB508CB");
log("primary before", JSON.stringify(before));
const p = await car.paint("hot pink");
log("state", p.state, "path", p.value.path, "layer", JSON.stringify(p.value.layers[0]), "reason", p.reason || "", "warnings", JSON.stringify(p.warnings));
const after = (await car.parts()).value.parts.find(x => x.slot === "0xFDB508CB");
log("primary after (independent read)", JSON.stringify(after));
const c2 = await car.paint("navy", { layer: "secondary" });
log("secondary", c2.state, JSON.stringify(c2.value.layers[0]));
await sleep(1500);
const layer = p.value.layers[0];
return layer.took === true && after?.item === layer.item && typeof layer.deltaE === "number"
  && p.state === (layer.deltaE >= 10 ? "partial" : "verified") && c2.state === "verified"
} finally { try { await car.delete(); } catch { /* already gone */ } }` },
  { name: 'game: tint the windows of a spawned car', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
const c = await car.customs({ paints: false });
log("tint options", c.tints.options.length, "unnamed", c.tints.unnamed, JSON.stringify(c.tints.options.map(o => o.name + " " + o.darkness)), "own slots", JSON.stringify(c.tints.ownSlots));
let t;
try { t = await car.windowTint("pink"); } catch (e) { log("tint threw:", e.message); await car.delete(); return false; }
log("pink", t.state, JSON.stringify(t.value.chosen), JSON.stringify(t.value.alternatives), JSON.stringify(t.warnings), t.reason || "");
const t2 = await car.windowTint(0.7);
log("darkness 0.7", t2.state, JSON.stringify(t2.value.chosen));
const t3 = await car.windowTint("none");
log("none", t3.state, JSON.stringify(t3.value.removed));
await car.delete();
return t.state === "verified" && t2.state === "verified" && t3.state === "verified"` },
  { name: 'game: fit and remove a part', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
try {
const c = await car.customs({ paints: false });
const s = c.slots.find(x => x.parts && x.parts.length > 1 && x.group === "Body") || c.slots.find(x => x.parts && x.parts.length > 1 && !/Paint/.test(x.group));
if (!s) { log("no body slot with 2+ parts", JSON.stringify(c.slots.map(x => [x.name, x.parts && x.parts.length]))); return false; }
const other = s.parts.find(p => p.item !== s.item);
log("slot", s.name, s.slot, "now", s.item, s.itemName, "fitting", JSON.stringify(other));
const f = await car.fit(other.item);
log("fit", f.state, JSON.stringify(f.value.fits), f.reason || "");
const r = await car.removePart(other.item);
log("remove", r.state, JSON.stringify(r.value.fits), r.reason || "");
const back = s.item && s.item !== "0x00000000" && s.item !== "unknown" ? await car.fit(s.item) : null;
log("original back", back && back.state);
return f.state === "verified" && r.state === "verified"
} finally { try { await car.delete(); } catch { /* already gone */ } }` },
  { name: 'game: apply a preset', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
let car2 = null;
try {
const ps = await car.presets();
log("presets", JSON.stringify(ps.value.presets), "kit", ps.value.kit, "versions", JSON.stringify(ps.value.versions.slice(0, 3)));
const pick = ps.value.presets.find(p => true);
const a = await car.applyPreset(pick.preset);
log("own-kit preset", a.state, JSON.stringify(a.value), a.reason || "");
const police = ps.value.versions.find(v => /police/i.test(v.name || ""));
let b = null;
if (police) { car2 = await spawn.vehicle("lowline", { inside: false, keepPrevious: true }); b = await car2.applyPreset(police.preset); log("police preset on a new car", b.state, JSON.stringify(b.value), b.reason || ""); }
return a.state === "verified" || (b && b.state === "verified")
} finally { for (const c of [car, car2]) { if (c) try { await c.delete(); } catch { /* already gone */ } } }` },
  { name: 'game: snapshot and restore', in: ['game'], changes: true,
    code: `const car = await spawn.vehicle("lowline", { inside: false });
try {
const s = await car.snapshot();
log("snapshot", s.state, s.value.slots, "slots", s.value.parts, "parts", JSON.stringify(s.warnings));
const p = await car.paint("lime");
log("painted", p.state);
let t = null; try { t = await car.windowTint("90% black"); } catch (e) { t = { state: "skipped: " + e.message } }
log("tinted", t.state);
const r = await car.restore(s.value.snapshot);
log("restore", r.state, "took", r.value.took, "missed", r.value.missed, "unknown", r.value.unknown, JSON.stringify(r.value.fits), JSON.stringify(r.value.removedLoose || []));
const after = await car.snapshot();
const a = after.value.snapshot.slots, b = s.value.snapshot.slots;
const diff = Object.keys(b).filter(k => a[k] !== b[k]);
log("slots differing after restore", JSON.stringify(diff.map(k => [k, b[k], a[k]])));
return r.state === "verified" && diff.length === 0
} finally { try { await car.delete(); } catch { /* already gone */ } }` },
];
