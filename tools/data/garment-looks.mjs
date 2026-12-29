// How each piece of clothing looks: its colour, its print and how long it is, worked out from the game's own files. Used by
// look-parts.mjs, which writes the answers beside the pieces of every Look and of the shops' catalogue.
//
//   colour   The RGB is the first colour of the cloth in the piece's style; for a piece without a style its tint, or the average
//            of its own picture. Its names are those of the samples nearest to it (SAMPLES); also = the other names of a colour
//            between two. The kit files tag nine pieces in ten with what the designers call it, and often with a second
//            colour. The tag is the name where it is one of the names of the RGB; it is loose or wrong for one piece in
//            eight (brown boots called purple), and then, or without a tag, the RGB names itself and named = false.
//   print    The game's own tag, and the pictures the style prints on the cloth (garment-prints.mjs). A mask in nearly the
//            colour of the cloth is not seen, and does not count. Stripes both ways are checks.
//   length   Measured on the mesh against the bones of the body it was made for. leg: where the hem is, 0 = the hip joint,
//            1 = the knee, 2 = the ankle, below 0 = above the hip; for footwear and hosiery where the shaft ends. sleeve: where the sleeve
//            ends, 0 = none, 1 = the elbow, 2 = the wrist. Both in steps of 0.05.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { VICERPF } from '../vicerpf-client.mjs';
import { joaat } from '../../mcp/natives.mjs';
import { labOf as lab } from '../../mcp/knowledge/clothing_classes.mjs';
import { kitItems, kitFades, stylesOf, palettesOf, meshPoints, pictureAverages } from '../lib/ped-files.mjs';
import { printOf } from './garment-prints.mjs';

const h = joaat, words = list => new Map(list.split(' ').map(w => [h(w) >>> 0, w]));
const TAG = { colour: 0xE60617AE, second: 0x38E3E488, print: 0x0D59B0CA };
const COLOURS = words('black white grey red orange yellow green teal blue navy purple pink brown beige khaki olive gold silver cream dark_blue');
COLOURS.set(0xF90074D1, 'multicoloured');  // by the pieces that have it: prints of many colours
const PRINTS = new Map([[h('striped') >>> 0, 'striped'], [0x17EA356C, 'patterned'], [0x738D85DD, 'logo'], [h('graphic') >>> 0, 'graphic']]);
// The parameters of a style, by what they were seen to do.
const CLOTH = 0xF574261B, WHOLE = 0x1C85BDF6, MASK = 0xD2B598E5, MASK_COLOUR = 0x587B7F6D, MASK_TURN = 0x3C72FD1C, PATTERN = 0xF4F6BFCC, PATTERN_COLOUR = 0xDC2F61DA;
// Cloth as people name it. A colour between two samples has both names ("navy" and "black"), the nearest first.
const SAMPLES = Object.entries({
  black: '#000000 #141414 #1f1f1f #26221f #1d232b #2b2b2b', grey: '#3a3a3a #555555 #737373 #8f8f8f #b0b0b0 #bdbdbd #5e6870 #6d6a64 #85888a',
  white: '#ffffff #ececea #f3efe6 #dfe5e8 #e0dfdc #d8ecea #c8c8c6', beige: '#f0e5d3 #e6d8bd #d8c8a8 #dad2c7 #c9b492 #cdb49d #bd9571 #e1bea0', khaki: '#b0a47c #a09068 #8a7f5a',
  brown: '#6c5d5a #2e2019 #3b2519 #422e23 #5a3a26 #795f48 #8b5a2b #84693b #a5713f #6b4a3a #7a6c52 #50392e #96704f', olive: '#5c6b35 #4a4b2c #616952 #7a7a45 #3c3f36 #6f6f55',
  green: '#70c263 #2e7d32 #1b5e20 #0f3d24 #45564e #9fd49a #00a651 #6f9a7c #b1d1ac #2f4a3a #2aa198 #60c8b0 #b5f03c', blue: '#1e5aa8 #3a6ea5 #77c5e5 #a3c4dc #5f82a8 #2b6cff #a3b9c8 #6d8596 #4a6078 #c3d9e8 #009bac #5abac8 #7fd6d0 #c9e6e4 #1a1a8c #302e8c',
  navy: '#0a2143 #182631 #25313d #1c2b3f #213043 #101840 #2a3a55', purple: '#5b2c83 #8e5bb5 #b9a0d0 #3d2347 #c9b8dd #6d4a78', pink: '#f4a6c0 #e75480 #ff69b4 #f3cfd6 #d98a9a #ecd3d1',
  red: '#c01010 #900000 #641c18 #d83030 #b34040 #5a1420 #a03a3a', orange: '#f07820 #fa5737 #ff9a40 #d8661f #c0540b #f4a25a', yellow: '#f0ff01 #f5d020 #d6b943 #f7e58a #ffcc00 #f4a738',
}).flatMap(([w, list]) => list.split(' ').map(x => [w, lab(x)]));
const fromSamples = l => { const best = new Map(); for (const [w, k] of SAMPLES) { const d = apart(l, k); if (d < (best.get(w) ?? Infinity)) best.set(w, d); } return best; };
export function namesOf(rgb) {
  const l = lab(rgb), order = [...fromSamples(l)].sort((x, y) => x[1] - y[1]);
  const near = order.filter(([, d]) => d <= order[0][1] + 6).slice(0, 3).map(x => x[0]);
  return l[0] < 10 && !near.includes('black') ? [...near.slice(0, 2), 'black'] : near;  // so dark that its hue is hardly seen
}
// What a tag may call what these names call otherwise.
const AKIN = { gold: ['yellow', 'khaki', 'brown', 'beige', 'orange'], silver: ['grey', 'white'], cream: ['beige', 'white'], blue: ['blue', 'navy'], green: ['green', 'olive'], khaki: ['khaki', 'beige'], beige: ['beige', 'khaki'] };
const NEAR = 20;  // so far in Lab a tag may be from the colour it names
const NO_PALETTE = new Set([0, 0xFCEF23E3]);

const hex = bgr => '#' + [bgr & 255, (bgr >> 8) & 255, (bgr >> 16) & 255].map(v => v.toString(16).padStart(2, '0')).join('');
const mixed = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The two bodies' joints (metres, z up, about the middle of the pelvis; metaped_fragments.rpf, ambient_femalebody and ambient_malebody).
const BODY = {
  f: { hip: -0.093, knee: -0.510, ankle: -0.920, arm: [[0.157, 0.015, 0.376], [0.361, -0.013, 0.198], [0.516, -0.161, 0.046]] },
  m: { hip: -0.038, knee: -0.482, ankle: -0.902, arm: [[0.186, 0.038, 0.451], [0.410, 0.007, 0.255], [0.563, -0.139, 0.106]] },
};
const share = (list, p) => { const s = Float32Array.from(list).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
const step = v => Math.round(v * 20) / 20;
const legAt = (B, z) => (z > B.knee ? (B.hip - z) / (B.hip - B.knee) : 1 + (B.knee - z) / (B.knee - B.ankle));
export function measure(name, pieces) {
  const B = BODY[/_m[a-z]?\d_/.test(name) ? 'm' : 'f'], torso = [], arm = [], all = [];
  const bones = [[B.arm[0], B.arm[1]], [B.arm[1], B.arm[2]]].map(([u, v]) => { const d = v.map((x, i) => x - u[i]); return { u, d, dd: d.reduce((a, x) => a + x * x, 0) }; });
  for (const p of pieces) for (let i = 0; i < p.length; i += 3) {
    const x = Math.abs(p[i]), y = p[i + 1], z = p[i + 2];
    all.push(z);
    if (x < 0.26) torso.push(z);
    if (x <= 0.24) continue;
    let best = 0.16, t = null;
    bones.forEach(({ u, d, dd }, k) => {
      const s = Math.min(k ? 1.25 : 1, Math.max(0, ((x - u[0]) * d[0] + (y - u[1]) * d[1] + (z - u[2]) * d[2]) / dd));
      const r = Math.hypot(x - u[0] - s * d[0], y - u[1] - s * d[1], z - u[2] - s * d[2]);
      if (r < best) { best = r; t = k + s; }
    });
    if (t !== null) arm.push(t);
  }
  if (!torso.length) return null;
  let sleeve = arm.length > 12 ? Math.min(2, step(share(arm, 0.98))) : 0;
  // A cap sleeve ends before the arm does begin, and some bodies' arms hang lower: there the file's name says it.
  // On a dress or a pair of trousers those words are about the legs.
  if (!sleeve && !/dress|skirt|jumpsuit|playsuit|romper|fullbody|pants|shorts/.test(name) && /_(short|mid|long)_/.test(name)) sleeve = { short: 0.5, mid: 1.5, long: 2 }[/_(short|mid|long)_/.exec(name)[1]];
  return { leg: Math.min(2.2, step(legAt(B, share(torso, 0.007)))), top: step(legAt(B, share(all, 0.99))), sleeve };
}

// The parameters of one area of a style: the preset's own win over its material's.
function areaOf(styles, preset, area) {
  const p = styles.presets.get(preset), m = p && styles.materials.get(p.materials[area]), out = { c: new Map(), t: new Map(), f: new Map() };
  if (!p) return null;
  for (const kind of ['c', 't', 'f']) for (const [src, any] of [[m, true], [p, false]]) for (const [name, index, slot, value] of src?.[kind] ?? []) if (any || slot === area || slot === 255) out[kind].set(name * 256 + index, value);
  return out;
}
const at = (map, name, index) => map.get(name * 256 + index);

function printsOf(a) {
  const pattern = at(a.t, PATTERN, 0) ?? at(a.t, PATTERN, 255);
  if (pattern) return printOf(pattern)?.replace('none', 'plain');
  const base = lab(hex(at(a.c, CLOTH, 0) ?? 0)), seen = [];
  let strange = false;
  for (let i = 0; i < 8; i++) {
    const mask = at(a.t, MASK, i), word = printOf(mask), colour = at(a.c, MASK_COLOUR, i);
    if (!mask || colour === undefined || apart(lab(hex(colour)), base) < 9) continue;
    if (word) seen.push([word, at(a.f, MASK_TURN, i) ?? 0]); else strange = true;
  }
  const lines = seen.filter(s => s[0] === 'striped').map(s => s[1]);
  if (seen.some(s => s[0] === 'checked') || lines.some(x => lines.some(y => Math.abs(Math.abs(x - y) - Math.PI / 2) < 0.2))) return 'checked';
  return ['camouflage', 'floral', 'tropical', 'paisley', 'animal', 'logo', 'tie-dye', 'patterned', 'dotted', 'striped'].find(w => seen.some(s => s[0] === w)) ?? (strange ? undefined : 'plain');
}

// { items: Map id -> piece, of(id, variant) -> { colour, named, second, print, rgb } }
export function garments(kitBuffers, stylesFile, palettesFile, averages = new Map()) {
  const items = new Map(), styles = stylesOf(stylesFile), palettes = palettesOf(palettesFile), cache = new Map(), areasOf = new Map(), fades = new Map();
  for (const b of kitBuffers()) { for (const it of kitItems(b, id => items.has(id))) items.set(it.id, it); kitFades(b, fades); }
  const chain = id => { const c = []; for (let it = items.get(id); it && c.length < 9; it = items.get(it.parent)) c.push(it); return c; };
  const variantOf = (c, name) => c.map(it => it.variants.find(v => v.name === name) ?? it.variants[0]).filter(Boolean);
  const tagOf = (c, k) => c.find(it => it.tags.has(k))?.tags.get(k) ?? [], presetOf = c => c.find(it => it.preset)?.preset;
  const saidOf = c => { const w = COLOURS.get(tagOf(c, TAG.colour)[0]); return w === 'dark_blue' ? 'navy' : w; };
  const areas = preset => { if (preset && !areasOf.has(preset)) areasOf.set(preset, Array.from({ length: 8 }, (_, i) => areaOf(styles, preset, i)).filter(Boolean)); return areasOf.get(preset) ?? []; };
  // What the pieces of each style are called: a piece without a tag takes the name of its style.
  const votes = new Map();
  for (const id of items.keys()) { const c = chain(id), p = presetOf(c), w = p && saidOf(c); if (w) { const v = votes.get(p) ?? votes.set(p, new Map()).get(p); v.set(w, (v.get(w) || 0) + 1); } }
  for (const [p, v] of votes) votes.set(p, [...v].sort((a, b) => b[1] - a[1])[0][0]);
  const look = (id, variant, shoe, fade) => {
    const c = chain(id);
    if (!c.length) return null;
    const preset = presetOf(c), tinted = c.find(it => it.palette && !NO_PALETTE.has(it.palette)), own = areas(preset);
    const colours = own.flatMap(a => [0, 1, 2, 3].map(i => at(a.c, CLOTH, i))).filter(x => x !== undefined);
    if (own[0]) { const w = at(own[0].c, WHOLE, 0); if (w !== undefined) colours.push(w); }
    if (tinted) { const p = palettes.get(tinted.palette); if (p) colours.push(...tinted.tint.map(t => p[t]).filter(x => x !== undefined)); }
    const found = [...new Set(colours.map(hex))];
    if (!found.length) { const v = averages.get(variantOf(c, variant).find(x => x.picture)?.picture); if (v) found.push(hex(v)); }
    const tag = saidOf(c) ?? votes.get(preset);
    // The RGB is the first colour of the cloth of the first area, and the tag is its name when it is not far from it. Else,
    // of a shoe (its first area can be the sole) the next area that fits the tag is taken, and of cloth covered by a picture
    // the picture's own colour that does. A tag that fits none of them is about a logo, loose or a mistake (brown boots
    // called purple): then the cloth names itself.
    const printed = own[0] && (at(own[0].t, PATTERN, 0) ?? at(own[0].t, PATTERN, 255)) ? [0, 1, 2, 3, 4, 5].map(i => at(own[0].c, PATTERN_COLOUR, i)).filter(x => x !== undefined) : [];
    const cloths = own.map(a => at(a.c, CLOTH, 0)).filter(x => x !== undefined), mains = [...new Set([...(shoe ? cloths : cloths.slice(0, 1)), ...printed].map(hex))];
    const seen = mains.length ? mains : found.slice(0, 4), names = seen.map(namesOf), called = AKIN[tag] ?? [tag], free = tag === 'multicoloured' || !seen.length;
    const near0 = tag && !free && Math.min(...called.map(w => fromSamples(lab(seen[0])).get(w) ?? Infinity)) < NEAR;
    const fits = near0 ? 0 : tag ? names.findIndex(n => called.some(w => n.includes(w))) : -1;
    let rgb = seen[Math.max(0, fits)], near = names[Math.max(0, fits)] ?? [], name = free || fits >= 0 ? tag : near[0], also = free ? [] : near.filter(w => w !== name), worn = false;
    // Faded cloth goes from its first colour towards its second: black dress trousers that are grey on a driver.
    const pale = fade && !free && own.map(a => [at(a.c, CLOTH, 0), at(a.c, CLOTH, 1)]).find(([x, y]) => x !== undefined && y !== undefined && hex(x) === rgb)?.[1];
    if (pale !== undefined && pale) {
      rgb = mixed(rgb, hex(pale), fade); near = namesOf(rgb);
      if (fade > 0.5 && !near.some(w => called.includes(w))) { worn = true; name = near[0]; }  // half faded, black still reads as black
      also = near.filter(w => w !== name);
    }
    const second = COLOURS.get(tagOf(c, TAG.second)[0]), shown = own[0] ? printsOf(own[0]) : 'plain', told = PRINTS.get(tagOf(c, TAG.print)[0]);
    return { colour: name ?? null, named: !!tag && !worn && (free || fits >= 0), also: also.join(' ') || undefined, second: second === 'dark_blue' ? 'navy' : second !== name ? second : undefined, rgb,
      print: told === 'striped' ? (shown === 'checked' ? 'checked' : 'striped') : shown && shown !== 'plain' && shown !== 'patterned' ? shown : told ?? (own.length || tinted ? shown : undefined) };
  };
  const of = (id, variant, shoe = false, fade = 0) => { const k = `${id}/${variant}/${fade}`; if (!cache.has(k)) cache.set(k, look(id, variant, shoe, fade)); return cache.get(k); };
  // How faded an outfit wears a piece, in steps of 0.1.
  const fadeOf = (outfit, id) => { const m = fades.get(outfit); return m ? Math.round((m.get(chain(id).find(it => it.slot)?.slot) ?? 0) * 10) / 10 : 0; };
  return { items, of, fadeOf, drawable: id => variantOf(chain(id), h('base') >>> 0).find(v => v.drawable)?.drawable ?? null };
}

const run = args => new Promise((done, fail) => execFile(VICERPF, args, { windowsHide: true, maxBuffer: 1 << 26 }, (e, so, se) => (e ? fail(Error((se || e.message).trim().slice(-400))) : done(so))));
export const cat = (game, entry) => execFileSync(VICERPF, ['cat', path.join(game, entry)], { maxBuffer: 1 << 28, windowsHide: true });
export const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-looks-'));
// The average colour of every picture on the peds' pieces.
export const averagesOf = async game => {
  const dir = 'packs.rpf/packs/base/models/', out = new Map();
  await Promise.all('a b c cutscene_a_f cutscene_g_l cutscene_m_r cutscene_s_z d e f g h j l m n p player r s t u v w'.split(' ').map(a => new Promise(done => execFile(VICERPF, ['cat', path.join(game, `${dir}metaped_textures_${a}.zmt`)], { encoding: 'buffer', windowsHide: true, maxBuffer: 1 << 28 }, (e, so) => { if (!e) pictureAverages(so, out); done(); }))));
  return out;
};
// Every kit file, unpacked below dir -> a function that reads them one by one.
export async function kitFiles(game, dir) {
  const none = path.join(dir, 'none.txt');
  fs.writeFileSync(none, 'none\n');  // without names the entries need no list of a million
  await run(['extract', path.join(game, 'packs.rpf/packs/base/data/character_kits_streamed.rpf'), '-o', path.join(dir, 'kits'), '--names', none]);
  return function* () { for (const f of fs.readdirSync(path.join(dir, 'kits'), { recursive: true })) if (f.endsWith('.zkit')) yield fs.readFileSync(path.join(dir, 'kits', f)); };
}
// The measures of the named drawables, from their smallest meshes: Map name -> { leg, top, sleeve }.
export async function lengthsOf(game, dir, names) {
  const list = path.join(dir, 'names.txt'), out = new Map(), wanted = new Map(), archives = new Map();
  for (const n of names) {
    const c = n[3], a = n.startsWith('cs_') ? `cutscene_${c < 'g' ? 'a_f' : c < 'm' ? 'g_l' : c < 's' ? 'm_r' : 's_z'}` : n.startsWith('player') ? 'player' : n[0];
    (archives.get(a) ?? archives.set(a, []).get(a)).push(n);
    for (const e of ['+lo', '']) wanted.set(n + e, n);
  }
  fs.writeFileSync(list, [...wanted.keys()].join('\n') + '\n');
  const all = [...archives.keys()], problems = [];
  const next = async () => { for (let a; (a = all.shift());) await run(['extract', path.join(game, `packs.rpf/packs/base/models/metapeds_${a}.rpf`), '-p', '*+lo*', '-o', path.join(dir, 'mesh'), '--names', list]).catch(e => problems.push(`metapeds_${a}: ${e.message}`)); };
  await Promise.all(Array.from({ length: 6 }, next));
  const mesh = path.join(dir, 'mesh');
  for (const f of fs.existsSync(mesh) ? fs.readdirSync(mesh, { recursive: true }) : []) {
    if (!f.endsWith('.zdd')) continue;
    const name = wanted.get(path.basename(f, '.zdd')), m = name && measure(name, meshPoints(fs.readFileSync(path.join(mesh, f))));
    if (m) out.set(name, m);
  }
  return { lengths: out, problems };
}
