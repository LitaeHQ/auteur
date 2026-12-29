// What each ready-made Look of a ped model consists of, from data/looks-<build>.json (made by tools/data/look-parts.mjs
// out of the game's own files; nothing here is guessed). The link is exact: kitped_definitions.zmt lists, per model, the
// id the running game gives for a Look beside the id of the outfit in the kit files, and an outfit lists its pieces.
//
// Beside the kind of a piece the file has how it looks: colour, print, length and sleeves (garment_words.mjs has the words).
//
// The file is read on the first question, not when the server starts (2 MB, some 20 ms).
import fs from 'node:fs';
import { CLASSES, classNamed } from './clothing_classes.mjs';
import { MAIN, isColour, placeOf, qualifiers, say, sleevesOf } from './garment_words.mjs';
import { modelKey } from '../natives.mjs';

const DATA = new URL('data/', import.meta.url);
export const HOW_TO_GET = 'node tools/data/look-parts.mjs';
// What people wear that no shop files under a class: [everyday words, group].
export const EXTRA = {
  tie: [['necktie', 'bow tie or tie'], 'neckwear'], neckwear: [[], 'neckwear'], apron: [[], 'accessories'], badge: [['police badge'], 'insignia'], patches: [['patch'], 'insignia'], pin: [[], 'insignia'], 'name tag': [['nametag', 'tag'], 'insignia'],
  'belt gear': [['utility belt', 'duty belt'], 'accessories'], 'belt buckle': [['buckle'], 'accessories'], holster: [[], 'accessories'], suspenders: [['braces'], 'accessories'], 'hair accessory': [['hairband'], 'accessories'], towel: [[], 'accessories'],
  anklet: [['ankle bracelet'], 'jewellery'], 'body chain': [[], 'jewellery'], bandage: [['dressing', 'medical dressing'], 'accessories'], light: [['headlamp', 'head torch'], 'accessories'], camera: [['body camera'], 'accessories'],
};
// Everyday words the wardrobe files under a whole class, but which name one kind of piece here ("a coat" is no blazer).
const NARROW = /^(cap|coat|waistcoat|gilet|blouse|backpack|pendant|chain|choker|romper|playsuit|overalls|sunglasses|sweatshirt)$/;
// Words for pieces the files name otherwise.
const SAME = { shades: 'sunglasses', trainers: 'sneakers', 'baseball cap': 'cap', 'suit': 'suit jacket', 'sports jacket': 'blazer', 'flip flop': 'flip flops', 'high heels': 'heels', heel: 'heels', joggers: 'track pants', sweatpants: 'track pants', spectacles: 'specs', 'hi vis': 'hi-vis', 'safety vest': 'hi-vis vest', 'bulletproof vest': 'armour', headband: 'headband', 'lab coat': 'medical coat', raincoat: 'rain coat', 'hard hat': 'safety helmet', labcoat: 'medical coat', 'long sleeve': 'long sleeve', 'dress shirt': 'dress shirt' };
// The files name a coat's cut (trench, rain, medical, turnout) but not its length.
const LONG_COATS = ['trench coat', 'rain coat', 'medical coat'];

const plain = v => String(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const one = w => (w.length > 3 && !/ss$/.test(w) ? w.replace(/s$/, '') : w);
const toks = v => plain(v).split(' ').filter(Boolean).map(one);

let data;  // undefined: not read yet; null: not on this machine
export function lookParts(from) {
  if (from) { data = from.models instanceof Map ? from : prepare(from); return data; }
  if (data !== undefined) return data;
  data = null;
  try {
    const f = fs.readdirSync(DATA).filter(f => /^looks-\d+\.json$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6))).at(-1);
    if (f) data = prepare(JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')));
  } catch { /* half written or unreadable: the same as not here */ }
  return data;
}
function prepare(raw) {
  // A garment: [class, name, cut, words more]. Its words are what a question can name.
  const garments = raw.garments.map(([cls, name, cut = '', more = '']) => ({ class: cls, group: CLASSES[cls]?.group ?? EXTRA[cls]?.[1], name, cut, toks: new Set(toks(`${name} ${cut} ${more}`)) }));
  const models = new Map(Object.entries(raw.models)), D = { build: raw.build, garments, models, read: new Map(), colours: !!raw.pieces, shop: new Map(Object.entries(raw.shop ?? {})) };
  if (!raw.pieces) return D;  // a file from before the looks were in it
  // "~red": worked out, not what the files call it.
  D.looks = raw.looks.map(([colour = '', second, print, rgb, leg, sleeve, also]) => ({ ...(colour && { colour: colour.replace('~', ''), ...(colour[0] === '~' && { worked: true }) }), ...(second && { second }), ...(also && { also: also.split(' ') }), ...(print && { print }), ...(rgb && { rgb }), ...(leg !== undefined && leg !== '' && { leg }), ...(sleeve !== undefined && sleeve !== '' && { sleeve }) }));
  D.garments = raw.pieces.map(([g, l]) => ({ ...garments[g], ...D.looks[l] }));
  return D;
}
export const keyOf = model => (/^0x[0-9a-f]+$/i.test(model) ? BigInt(model) : modelKey(String(model))).toString(16).padStart(16, '0');

// A model's Looks in the files' order: [{ id, parts: [garment], whole }] or null when the files list none.
// whole: one mesh holds the entire person, so the files do not say what is on it.
export function looksOf(model) {
  const D = lookParts(), key = D && keyOf(model), line = D?.models.get(key);
  if (line === undefined || line === null) return null;
  if (!D.read.has(key)) D.read.set(key, line.split(' ').map(x => {
    const id = '0x' + x.slice(0, 8), rest = x.slice(8);
    return rest === '*' ? { id, parts: [], whole: true } : { id, parts: (rest ? rest.split('.') : []).map(g => D.garments[parseInt(g, 36)]) };
  }));
  return D.read.get(key);
}
// { hat: 'cap', shoes: 'sneakers' }
export function wearsOf(look) {
  const out = {};
  for (const g of look.parts) { const said = lookParts()?.colours ? say(g) : g.cut ? `${g.name} (${g.cut})` : g.name; if (!out[g.class]) out[g.class] = said; else if (!out[g.class].includes(said)) out[g.class] += ', ' + said; }
  return out;
}
// The same as records: [{ class, name, colour, colourFrom, second, print, rgb, hem, sleeves, says }].
const record = g => ({ class: g.class, name: g.name, colour: g.colour ?? null, ...(g.colour && { colourFrom: g.worked ? 'worked out from its RGB' : "the game's own word for it" }), ...(g.also && { orCalled: g.also }), ...(g.second && { second: g.second }), print: g.print ?? null, ...(g.rgb && { rgb: g.rgb }),
  ...(placeOf(g) && { hem: placeOf(g) }), ...(sleevesOf(g) && { sleeves: sleevesOf(g) }), says: say(g) });
export const piecesOf = look => look.parts.map(record);
// How a piece of the shops' catalogue looks, by its id: { colour, print, rgb, hem, sleeves, ... } or null.
export function shopLook(id, cls) {
  const D = lookParts(), i = D?.shop.get(String(id).replace(/^0x/i, '').toUpperCase().padStart(8, '0'));
  return i === undefined ? null : { ...D.looks[i], class: cls };
}

// What one word or phrase means here: { fits: Set of garments, meant } or { why }. The wardrobe's own words and groups come
// first; a phrase that names one kind of piece ("cowboy hat", "cargo pants") means that. Words for its looks ("long red
// coat", "short sleeves") narrow it: every one of them on the same piece. When no piece is all of that, fits is empty and
// near says which come nearest and what they miss.
export function meaning(phrase) {
  const D = lookParts(), q = D.colours ? qualifiers(phrase) : { asks: [] };
  if (!q.asks.length) return kindOf(phrase);
  // "in red" is any main piece of clothing in red; "short sleeves" any piece with those.
  const base = !q.rest || /^(?:clothes|clothing|outfit|something|everything)$/.test(q.rest) ? { fits: new Set(D.garments.filter(g => MAIN.has(g.class))), meant: 'at least half of the main pieces of clothing', most: q.asks.every(a => a.kind !== 'length') }
    : /^(?:over)?coat$/.test(one(q.rest)) && q.asks.some(a => a.word === 'long' || a.word.startsWith('to the ')) ? { fits: new Set(D.garments.filter(g => g.class === 'jacket' && !/robe/.test(g.name))), meant: 'any coat or jacket of that length' } : kindOf(q.rest);
  if (base.why) return base;
  const fits = new Set(), words = q.asks.map(a => a.word).join(', ');
  let unsure = 0;
  for (const g of base.fits) { const r = q.asks.map(a => a.ok(g)); if (r.every(x => x === true)) fits.add(g); else if (!r.includes(false)) unsure++; }
  const meant = `${base.meant}, ${words}${unsure ? ` (of ${unsure} pieces that is not known)` : ''}`;
  // sure: those whose first name is the colour asked. A blue that some call green comes after the greens.
  const sure = new Set([...fits].filter(g => !g.also || q.asks.every(a => a.kind !== 'colour' || a.ok({ ...g, also: undefined }))));
  if (fits.size) return { fits, sure, meant, ...(base.most && { most: true }) };
  const classes = new Set([...base.fits].map(g => g.class)), worth = { colour: 3, print: 2, length: 1 }, tall = q.asks.some(a => a.word === 'long') ? 1 : q.asks.some(a => a.word === 'short') ? -1 : 0;
  const scored = D.garments.filter(g => classes.has(g.class)).map(g => ({ g, s: (base.fits.has(g) ? 2 : 0) + q.asks.reduce((n, a) => n + (a.ok(g) ? worth[a.kind] : 0) + (a.kind === 'colour' && g.also && a.ok({ ...g, also: undefined }) !== true ? -0.5 : 0), 0) + tall * Math.min(1, Math.max(0, g.leg ?? 0)) })), best = Math.max(0, ...scored.map(x => x.s));
  const near = new Set(scored.filter(x => x.s === best).map(x => x.g)), some = [...near];
  return { fits, meant, unsure, near: { fits: near, says: [...new Set(some.map(say))].slice(0, 4).join('; '), missing: [...q.asks.filter(a => !some.some(g => a.ok(g))).map(a => a.word), ...(some.some(g => base.fits.has(g)) ? [] : [q.rest])] } };
}
function kindOf(phrase) {
  const D = lookParts(), p = plain(phrase).replace(/^(?:an?|the|any|some|pair of|kind of) /, '');
  const of = f => new Set(D.garments.filter(f));
  const told = (fits, meant) => ({ fits, meant });
  const words = w => { const t = toks(w); return t.length ? of(g => t.every(x => g.toks.has(x))) : new Set(); };
  const kinds = s => { const n = [...new Set([...s].map(g => g.name))]; return n.length > 8 ? `${n.slice(0, 8).join(', ')} and ${n.length - 8} more` : n.join(', '); };
  if (!p) return { why: 'an empty word names no piece' };
  const extra = Object.keys(EXTRA).find(k => k === p || one(k) === one(p) || EXTRA[k][0].includes(p));
  if (extra) return told(of(g => g.class === extra), `any ${extra}`);
  if (!D.colours && /^(?:long|full length) (?:over)?coats?$|^overcoats?$/.test(p)) return told(of(g => LONG_COATS.includes(g.name)), `${LONG_COATS.join(', ')} (the files name a coat's cut, not its length)`);
  const own = SAME[p] ?? SAME[one(p)] ?? p, cls = classNamed(own);
  if (cls?.class && (own === cls.class || one(own) === one(cls.class) || !NARROW.test(one(own)))) return told(of(g => g.class === cls.class), `any ${cls.class}`);
  if (cls?.group) return told(of(g => g.group === cls.group), `any of ${cls.group}`);
  const named = words(own);
  if (named.size) {
    // "jeans shorts" are shorts: where the word is the kind of some pieces, another class that only has it as a cut is out.
    const last = one(plain(own).split(' ').at(-1)), kind = new Set([...named].filter(g => one(plain(g.name).split(' ').at(-1)) === last).map(g => g.class));
    const fits = kind.size ? new Set([...named].filter(g => kind.has(g.class))) : named;
    return told(fits, kinds(fits));
  }
  if (cls?.class) return told(of(g => g.class === cls.class), `any ${cls.class}`);
  const rest = p.split(' ').filter(w => !COLOUR.test(w)).join(' ');
  if (rest !== p) return { why: `"${phrase}": the files say which piece a Look has, not its colour${rest ? `; ask for "${rest}" and look at the picture` : ''}` };
  return { why: `"${phrase}" is no piece the game's files name. Kinds: ${classes().join(', ')}; or a narrower name such as "cowboy hat", "suit jacket", "jeans", "sneakers"` };
}
const COLOUR = /^(black|white|gr[ae]y|red|orange|yellow|green|teal|blue|navy|purple|pink|brown|beige|dark|light|colou?r(?:ed|ful)?)$/;
export const classes = () => { const D = lookParts(); return D ? [...new Set(D.garments.map(g => g.class))].sort() : []; };

// has / lacks -> a test of one Look: true, false, or null (not known). undecided: why a word can not be decided at all.
export function filterOf({ has, lacks } = {}) {
  const list = v => phrases((v === undefined ? [] : [].concat(v)).flatMap(w => D?.colours ? joined(w).split(/\s*[,;]\s*|\s+and\s+/i) : String(w).split(/\s*[,;]\s*/)));
  const D = lookParts(), meant = {}, why = [], none = [], near = new Map(), most = new Set(), sure = new Map(), read = w => { const m = meaning(w); if (m.why) why.push(m.why); else meant[w] = m.meant; if (m.most) most.add(m.fits); if (m.sure) sure.set(m.fits, m.sure); if (m.near) { none.push({ word: w, nearest: m.near.says, missing: m.near.missing }); near.set(m.fits, m.near.fits); } return m.fits ?? new Set(); };
  const want = list(has).map(read), not = list(lacks).map(read);
  // "in black" is somebody with at least half of the clothes black, not with one black sock.
  const share = (look, s) => { const main = look.parts.filter(g => MAIN.has(g.class)); return main.length ? main.filter(g => s.has(g)).length / main.length : 0; };
  const holds = (look, need) => (look.whole ? null : need.every(s => (most.has(s) ? share(look, s) >= 0.5 : look.parts.some(g => s.has(g)))) && !not.some(s => look.parts.some(g => s.has(g))));
  // none: words of has that no piece in the files is all of. nearest: the same filter with the pieces that come nearest in their place.
  const much = look => want.reduce((n, s) => n * (most.has(s) ? (share(look, s) + share(look, sure.get(s) ?? s)) / 2 : !sure.has(s) || look.parts.some(g => sure.get(s).has(g)) ? 1 : 0.01), 1);
  const lost = none.filter(n => list(has).includes(n.word));
  return { meant, ...(lost.length && !why.length && { none: lost, nearest: { share: much, test: look => holds(look, want.map(s => near.get(s) ?? s)) } }), undecided: why.length ? why.join('. ') : null, asked: want.length + not.length,
    // How much of a fitting Look is what was asked, for the order of the answers.
    share: much,
    test: look => holds(look, want) };
}
// "black and white" is one colour of one piece, not two pieces.
const joined = v => String(v).replace(/\b([a-z]+) and ([a-z]+)\b/gi, (m, a, b) => (isColour(a) && isColour(b) ? `${a} & ${b}` : m));
// "striped shirt", "short sleeves" is one piece: words that name only looks belong to the piece before them.
function phrases(list) {
  const out = [];
  for (const w of list.map(x => x.trim()).filter(Boolean)) {
    const q = lookParts()?.colours && out.length ? qualifiers(w) : null;
    if (q?.asks.length && !q.rest && !qualifiers(out.at(-1)).asks.some(a => q.asks.some(b => a.kind === b.kind))) out[out.length - 1] += ` with ${w}`; else out.push(w);
  }
  return out;
}
// The Looks of a model that fit: [index], and how many are not known.
export function fitting(model, filter) {
  const all = looksOf(model), hits = [];
  if (!all) return { known: false, hits, of: 0, unknown: 0 };
  let unknown = 0;
  all.forEach((l, index) => { const t = filter.test(l); if (t) hits.push(index); else if (t === null) unknown++; });
  // The Look that has most of what was asked goes first: for "in black" the one with nothing else on.
  const much = i => filter.share?.(all[i]) ?? 1;
  if (hits.length > 1 && filter.share) hits.sort((a, b) => much(b) - much(a) || a - b);
  return { known: true, hits, of: all.length, unknown, share: hits.length / all.length * (hits.length ? much(hits[0]) : 0) };
}

// When no Look has all of it: how many models have a Look with each word alone, so the word to give up is seen.
export function alone({ has = [], lacks = [] } = {}) {
  const D = lookParts(), out = {};
  const count = ask => { const f = filterOf(ask); let n = 0; for (const key of D.models.keys()) if (fitting('0x' + key, f).hits.length) n++; return n; };
  for (const w of [].concat(has)) out[w] = count({ has: w });
  for (const w of [].concat(lacks)) out[`without ${w}`] = count({ lacks: w });
  return out;
}

// A filter with a piece that nobody wears, in words.
export const notOne = f => f.none.map(n => `no Look of the game has "${n.word}"; nearest: ${n.nearest} (missing: ${n.missing.join(', ')}).`).join(' ').replace(/^n/, 'N');

// For facts.query('ped', { look }): the records with a Look that fits, each with which of its Looks do.
export function withLook(rows, look, note = () => {}) {
  if (!look || typeof look !== 'object' || Array.isArray(look)) throw Error('look is { has, lacks }: words for pieces, e.g. look: { has: ["hat", "tie"], lacks: "glasses" }.');
  const odd = Object.keys(look).filter(k => k !== 'has' && k !== 'lacks' || look[k] === undefined || look[k] === null);
  if (odd.length || !Object.keys(look).length) throw Error(`look takes has and lacks, with a word or a list each${odd.length ? `, not ${odd.map(k => `${k}: ${look[k]}`).join(', ')}` : ''}.`);
  if (!lookParts()) throw Error(`What each Look consists of is not on this machine: ${HOW_TO_GET} reads it out of the game's files.`);
  const f = filterOf(look);
  if (f.undecided) throw Error(f.undecided);
  const out = [];
  if (f.none) note(`NOTE: ${notOne(f)} The people given wear the nearest, and each says in "missing" what it is not.`);
  for (const r of rows) { const x = fitting(r.model || r.id, f.none ? f.nearest : f); if (x.hits.length) out.push({ ...r, fittingLooks: x.hits, fittingOf: x.of, fittingShare: x.share, ...(f.none && { missing: f.none.flatMap(n => n.missing) }) }); }
  return out;
}

// "a woman with a hat and a coat but without glasses" -> { has: ['hat', 'coat'], lacks: ['glasses'], rest: 'woman' }, or
// null when no piece of clothing stands in it. For find: only words behind with, without, wearing and the like count.
const SOMEBODY = /\b(looks?|outfits?|peds?|persons?|people|characters?|m[ae]n|wom[ae]n|guys?|lad(?:y|ies)|girls?|boys?|someone|somebody|who|civilians?|cops?|police(?:man|woman)?|officers?|workers?|guards?|tourists?|staff)\b/i;
export function askedLook(text, pedsOnly = false) {
  if (!/\b(with|without|wearing|wears|wear|dressed|in|has|have)\b/i.test(text) || !(pedsOnly || SOMEBODY.test(text)) || !lookParts()) return null;
  const has = [], lacks = [], rest = [];
  let mode = null;
  for (const bit of joined(text).toLowerCase().split(/\b(without|with(?! the name)|wearing|wears?|dressed in|in|has|have|no|not|but|and|or|nor)\b|,/)) {
    const w = (bit ?? '').trim();
    if (!w) continue;
    if (/^(without|no|not|nor)$/.test(w)) { mode = 'lacks'; continue; }
    if (/^(with|wearing|wears?|dressed in|in|has|have)$/.test(w)) { mode = 'has'; continue; }
    if (w === 'or') return null;  // either of two is a question for a script
    if (/^(but|and)$/.test(w)) continue;
    const phrase = w.replace(/^(?:an? |the |any |some |his |her |their )+/, '').replace(/[?.!]+$/, '').trim();
    if (/^(?:looks?|outfits?|clothes)$/.test(phrase)) continue;
    const m = mode && phrase ? meaning(phrase) : null;
    if (m?.fits?.size || m?.near) (mode === 'has' ? has : lacks).push(phrase); else rest.push(w);
  }
  return has.length + lacks.length ? { has: phrases(has), lacks: phrases(lacks), rest: rest.join(' ') } : null;
}
