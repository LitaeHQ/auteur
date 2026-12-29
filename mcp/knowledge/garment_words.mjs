// The words for how a piece of clothing looks: "red", "striped", "to the knee", "short-sleeved". qualifiers() takes them out
// of a phrase and gives a test for each; say() puts a piece's looks into words. The looks themselves are worked out by
// tools/data/garment-looks.mjs: colour, second colour, print, rgb, leg (0 hip, 1 knee, 2 ankle) and sleeve (1 elbow, 2 wrist).
import { colourWord, labOf } from './clothing_classes.mjs';

// What a word covers. The files call a dark blue navy and a grey-green olive; who asks for blue or green means those too.
const COLOURS = { black: ['black'], white: ['white'], grey: ['grey', 'silver'], gray: ['grey', 'silver'], red: ['red'], orange: ['orange'], yellow: ['yellow', 'gold'], green: ['green', 'olive'], blue: ['blue', 'navy'], navy: ['navy'], purple: ['purple'], violet: ['purple'], lilac: ['purple'], lavender: ['purple'],
  pink: ['pink'], magenta: ['pink'], fuchsia: ['pink'], brown: ['brown'], beige: ['beige', 'cream', 'khaki'], tan: ['beige', 'brown', 'khaki'], khaki: ['khaki'], olive: ['olive'], gold: ['gold'], golden: ['gold'], silver: ['silver'], cream: ['cream'], ivory: ['cream', 'white'],
  teal: [], turquoise: [], burgundy: ['red'], maroon: ['red'], crimson: ['red'] };
const DARK = new Set(['burgundy', 'maroon']), BY_RGB = new Set(['teal', 'turquoise']);  // no piece is called teal: its RGB says it
const PRINTS = [[/\b(?:pin)?strip(?:ed|es|y)\b/, 'striped', ['striped']], [/\b(?:checked|chequered|checkered|checks?|plaid|tartan|gingham)\b/, 'checked', ['checked']], [/\b(?:camouflaged?|camo)\b/, 'camouflage', ['camouflage']],
  [/\b(?:flower(?:s|y|ed)?(?: print| pattern)?|floral)\b/, 'floral', ['floral', 'tropical']], [/\b(?:hawaiian|tropical)\b/, 'tropical', ['tropical', 'floral']], [/\b(?:leopard|zebra|tiger|snake|animal|cow)(?: skin)? ?(?:print|pattern)|\bleopard\b/, 'animal print', ['animal']],
  [/\b(?:polka ?dot(?:s|ted)?|dotted|spotted)\b/, 'dotted', ['dotted']], [/\bpaisley\b/, 'paisley', ['paisley']], [/\btie ?dyed?\b/, 'tie-dye', ['tie-dye']], [/\b(?:branded|logos?)\b/, 'with a logo', ['logo']],
  [/\b(?:multicolou?red|multi ?colou?r|colou?rful|rainbow)\b/, 'colourful', null], [/\b(?:patterned|printed|print)\b/, 'patterned', undefined], [/\b(?:plain|solid(?: colou?r)?|unpatterned)\b/, 'plain', ['plain', 'logo']]];
const OUTER = new Set(['jacket', 'vest']), GOWN = new Set(['dress', 'skirt']), LEGS = new Set(['trousers', 'jumpsuit', 'bodysuit', 'underwear', 'costume']), FEET = new Set(['shoes', 'socks']);
const TOPS = new Set(['top', 'shirt', 'sweater', 'hoodie']), SLEEVED = new Set(['top', 'shirt', 'sweater', 'hoodie', 'jacket', 'dress', 'jumpsuit', 'bodysuit', 'costume']);
export const MAIN = new Set([...TOPS, ...OUTER, 'dress', 'skirt', 'trousers', 'shorts', 'jumpsuit', 'bodysuit', 'costume']);

// Where the hem of a piece is, in the words for it. A bathrobe is in the files' "jackets" and has its length too.
const LONG = { jacket: 0.6, vest: 0.6, dress: 1.25, skirt: 1.25, trousers: 1.7, jumpsuit: 1.7, bodysuit: 1.7, costume: 1.7, shorts: 0.75, top: 0.3, shirt: 0.3, sweater: 0.3, hoodie: 0.3 };
const SHORT = { jacket: 0.02, vest: 0.02, dress: 0.7, skirt: 0.7, trousers: 1.7, shorts: 0.5, jumpsuit: 1, bodysuit: 1, costume: 1, top: -0.25, shirt: -0.25, sweater: -0.25, hoodie: -0.25 };
export function placeOf(g) {
  const { leg } = g;
  if (leg === undefined || leg === null) return null;
  if (FEET.has(g.class)) return leg > 1.75 ? 'ankle' : leg > 1.3 ? 'calf' : leg > 0.75 ? 'knee' : 'thigh';
  return leg < -0.25 ? 'waist' : leg < (TOPS.has(g.class) ? 0.4 : 0.3) && !GOWN.has(g.class) && g.class !== 'shorts' ? 'hip' : leg < 0.7 ? 'thigh' : leg < 1.25 ? 'knee' : leg < 1.7 ? 'calf' : 'ankle';
}
export const sleevesOf = g => (!SLEEVED.has(g.class) || g.sleeve === undefined || g.sleeve === null ? null : g.sleeve === 0 ? 'none' : g.sleeve < 1.45 ? 'short' : g.sleeve < 1.7 ? 'three-quarter' : 'long');
const at = (...places) => g => { const p = placeOf(g); return p === null ? null : places.includes(p); };
const LENGTHS = [
  [/\bsleeveless\b|\b(?:without|no) sleeves\b/, 'sleeveless', g => sleevesOf(g) === null ? null : sleevesOf(g) === 'none'], [/\b(?:three quarter|3 4) sleeve(?:s|d)?\b/, 'three-quarter sleeves', g => sleevesOf(g) === null ? null : sleevesOf(g) === 'three-quarter'],
  [/\bshort sleeve(?:s|d)?\b/, 'short sleeves', g => sleevesOf(g) === null ? null : sleevesOf(g) === 'short'], [/\blong sleeve(?:s|d)?\b/, 'long sleeves', g => sleevesOf(g) === null ? null : sleevesOf(g) === 'long'],
  [/\b(?:over the knee|thigh high)\b/, 'over the knee', at('thigh')], [/\bknee (?:length|high|long)\b|\b(?:down )?to the knees?\b/, 'to the knee', at('knee')], [/\b(?:calf|midi) (?:length|high)\b|\bmidi\b|\b(?:down )?to the cal(?:f|ves)\b/, 'to the calf', at('calf', 'knee')],
  [/\b(?:ankle|full|floor) length\b|\bmaxi\b|\b(?:down )?to the (?:ankles?|floor|feet)\b/, 'to the ankle', at('ankle')], [/\bmini\b/, 'mini', g => (g.leg === undefined ? null : g.leg < 0.7)], [/\bhip length\b|\bto the hips?\b/, 'to the hip', at('hip', 'waist')],
  [/\bcropped\b/, 'cropped', g => (g.leg === undefined ? null : g.class === 'trousers' ? g.leg < 1.7 : g.leg < -0.25)],
  [/\blong\b/, 'long', g => (g.leg === undefined || !(g.class in LONG) ? null : g.leg >= LONG[g.class])], [/\bshort\b(?! pants)/, 'short', g => (g.leg === undefined || !(g.class in SHORT) ? null : g.leg < SHORT[g.class])],
];
const light = g => (g.rgb ? labOf(g.rgb)[0] : null);
const inColour = (g, word) => {
  if (BY_RGB.has(word)) return g.rgb ? colourWord(g.rgb) === 'teal' && !['grey', 'black', 'white'].includes(g.colour) : null;
  if (!g.colour) return null;
  return [g.colour, ...(g.also ?? [])].some(c => COLOURS[word].includes(c)) && (!DARK.has(word) || light(g) === null || light(g) < 38);
};
const COLOUR_RE = new RegExp(`\\b(?:(dark|light|pale|bright) )?(${Object.keys(COLOURS).join('|')})(?: colou?red)?\\b`);

// "long red coat" -> { rest: 'coat', asks: [{ word, kind, ok(garment) -> true, false or null (not known) }] }
export function qualifiers(text) {
  let rest = ` ${String(text).toLowerCase().replace(/[^a-z0-9&]+/g, ' ')} `;
  const asks = [], take = (re, then) => { const m = re.exec(rest); if (!m) return false; rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length); then(m); return true; };
  // Colours first two at a time: "black & white" asks for both on the one piece.
  const pair = new RegExp(`${COLOUR_RE.source} ?& ?${COLOUR_RE.source}`);
  take(pair, m => asks.push({ word: `${m[2]} and ${m[4]}`, kind: 'colour', ok: g => { const has = w => inColour(g, w) || (g.second && COLOURS[w].includes(g.second)); return !g.colour ? null : has(m[2]) && has(m[4]) ? true : !g.second && g.print !== 'plain' && (inColour(g, m[2]) || inColour(g, m[4])) ? null : false; } }));
  take(COLOUR_RE, ([, shade, word]) => asks.push({ word: (shade ? shade + ' ' : '') + word, kind: 'colour', ok: g => {
    if (shade === 'dark' && word === 'blue' && g.colour === 'navy') return true;
    const c = inColour(g, word), l = light(g);
    return !c || !shade ? c : l === null ? null : shade === 'dark' ? l < 42 && !(word === 'blue' && g.colour === 'blue' && l > 35) : shade === 'bright' ? l > 45 : l > 58;
  } }));
  for (const [re, word, prints] of PRINTS) take(re, () => asks.push({ word, kind: 'print', ok: g => (!g.print ? null : prints === null ? g.colour === 'multicoloured' || ['tie-dye', 'tropical', 'floral', 'patterned'].includes(g.print) && (!!g.second || g.colour === 'multicoloured') : prints ? prints.includes(g.print) : !['plain', 'logo', 'graphic'].includes(g.print)) }));
  for (const [re, word, ok] of LENGTHS) take(re, () => asks.push({ word, kind: 'length', ok }));
  return { rest: rest.replace(/ (?:with|a|an|in|and|of|colou?r(?:ed)?|down|&)(?= )/g, ' ').replace(/\s+/g, ' ').trim(), asks };
}
export const isColour = w => String(w).toLowerCase() in COLOURS;

// "dark red striped shirt, long sleeves". Only what is remarkable for the kind of piece: every pair of jeans reaches the ankle.
export function say(g) {
  const place = placeOf(g), sleeves = sleevesOf(g), after = [];
  const colour = !g.colour ? '' : g.second && g.second !== g.colour ? `${g.colour} and ${g.second}` : g.colour;
  const print = !g.print || g.print === 'plain' ? '' : { animal: 'animal-print', logo: '', graphic: '', camouflage: 'camouflage' }[g.print] ?? g.print;
  let kind = g.name;
  if (GOWN.has(g.class) && place) after.push(place === 'thigh' ? 'short' : place === 'hip' || place === 'waist' ? 'very short' : `to the ${place}`);
  else if (g.class === 'shorts' && place) after.push(g.leg < 0.5 ? 'short' : place === 'thigh' ? 'to mid-thigh' : place === 'knee' ? 'to the knee' : 'to below the knee');
  else if (OUTER.has(g.class) && place && !['waist', 'hip'].includes(place)) after.push(place === 'thigh' ? 'to mid-thigh' : `to the ${place}`);
  else if (LEGS.has(g.class) && place && place !== 'ankle') after.push(`to the ${place === 'waist' ? 'hip' : place}`);
  else if (FEET.has(g.class) && place && place !== 'ankle') after.push(place === 'thigh' ? 'over the knee' : `to the ${place}`);
  else if (TOPS.has(g.class) && place === 'waist' && !/crop/.test(kind)) after.push('cropped');
  if (sleeves && !(sleeves === 'long' && (OUTER.has(g.class) || ['sweater', 'hoodie'].includes(g.class))) && !(sleeves === 'none' && ['vest', 'dress', 'jumpsuit', 'bodysuit'].includes(g.class)) && !new RegExp(sleeves === 'none' ? 'tank|tube|bra|halter|corset|bustier|sleeveless' : `${sleeves} sleeve`).test(kind)) after.push(sleeves === 'none' ? 'sleeveless' : `${sleeves} sleeves`);
  if (g.print === 'logo' || g.print === 'graphic') after.push(g.print === 'logo' ? 'with a logo' : 'with a picture or text');
  return [colour, print, kind].filter(Boolean).join(' ') + (after.length ? ` (${after.join(', ')})` : '');
}
