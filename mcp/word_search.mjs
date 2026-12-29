// Search over names made of words (GET_VEHICLE_DOOR_LOCK_STATUS) by the words somebody would use: each name is split
// into its words, plural and singular and the usual abbreviations are read as each other, and everyday words lead to
// the names that mean the same. What fits every word comes first; what fits only some comes after it and says which
// words it lacks, because an empty answer reads as "the game cannot do that".

import { keep, keptOf, keyFrom } from './knowledge/kept.mjs';

// Said for the same thing in names. The first list is of abbreviations, so any of a row may stand for any other.
const SAME = ('anim anims animation animations|veh vehs vehicle vehicles|ped peds person people|coord coords coordinate coordinates position pos|cam cams camera cameras|' +
  'num number count|obj object objects|rot rotation|vel velocity|dict dictionary|ptfx particle particles|txd texture|fov fieldofview|wep weapon weapons|temp temporary|curr current|prev previous|' +
  'max maximum|min minimum|colour colours color colors|tyre tyres tire tires|armour armor|grey gray|loco locomotion|param params parameter parameters|config configuration|sync synchronise synchronize|' +
  'cop cops police|heli helis helicopter helicopters|spawn create|centre center|licence license|dist distance|dir direction|init initialise initialize|behaviour behavior|mp multiplayer|sfx sound sounds').split('|').map(r => r.split(' '));
const same = new Map();
for (const row of SAME) for (const w of row) same.set(w, row);

// Words that say nothing about which thing is meant. A query of only these is searched as it is.
const STOP = new Set(('a an the to of in on at for with from by and or is are be do does did how what which when where my me i it its his her their them this that these those all any some into onto as so ' +
  'please can could want need would should game function native natives they he she we you us someone somebody something thing doing').split(' '));
// Verbs that fit half of all names: they help to order the answers, and a name without them lacks nothing.
const SOFT = new Set('get set make change turn put let use give show tell find check see has have was were go'.split(' '));

export const stem = w => {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(?:ch|sh|ss|x)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
};
// "opened", "opening" and "driving" as the verb they come from: every form that could be it.
const verbs = w => {
  const base = /^(.{3,})(?:ing|ed)$/.exec(w)?.[1];
  return base ? [base, base + 'e', ...(/([bdgmnprt])\1$/.test(base) ? [base.slice(0, -1)] : [])] : [];
};
export const tokens = text => String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// How much a match counts, by where the word stands and how it was matched.
const IN_NAME = 1, IN_OTHER_NAME = 0.9, EVERYDAY = 0.75, IN_CATEGORY = 0.45, IN_ABOUT = 0.35;
const AS_FORM = 0.95, AS_SAME = 0.9, AS_START = 0.7, AS_PART = 0.5;

// items: [{ name, other: [names], group, about, rank }]; rank 0 is the surest name, 9 the least sure.
// everyday: { group or "*": [["PART_OF_A_NAME ANOTHER", "words people say"], ...] }
// name: of the file it is kept in for the next program (knowledge/kept.mjs), for a list so long that it takes a while.
const LEVELS = [IN_NAME, IN_OTHER_NAME, EVERYDAY, IN_CATEGORY, IN_ABOUT];
export class WordSearch {
  constructor(items, everyday = {}, name = null) {
    this.items = items;
    this.known = new Map();
    const of = name && keyFrom(String(WordSearch), String(tokens), JSON.stringify([LEVELS, [...STOP], everyday, items.map(it => [it.name, it.other, it.group, it.about])]));
    const had = of && keptOf(name, { of });
    if (had) { Object.assign(this, had); return; }
    this.#build(items, everyday);
    if (of) keep(name, { post: this.post, nameWords: this.nameWords, size: this.size, joined: this.joined, sorted: this.sorted }, { of });
  }

  #build(items, everyday) {
    const post = new Map();
    const put = (w, i, level) => { const at = post.get(w) || post.set(w, new Map()).get(w); if ((at.get(i) || 0) < level) at.set(i, level); };
    this.nameWords = new Set();
    this.size = items.map((it, i) => {
      const own = tokens(it.name);
      for (const w of own) { put(w, i, IN_NAME); this.nameWords.add(w); }
      for (const o of it.other || []) for (const w of tokens(o)) { put(w, i, IN_OTHER_NAME); this.nameWords.add(w); }
      for (const w of tokens(it.group || '')) put(w, i, IN_CATEGORY);
      for (const w of tokens(it.about || '')) if (w.length > 2 && !STOP.has(w)) put(w, i, IN_ABOUT);
      return own.length;
    });
    // The items under each word of a name, before the everyday words come in: what the parts below are looked up in.
    const named = [...this.nameWords].sort().map(w => [w, [...post.get(w).keys()]]);
    this.joined = items.map(it => [it.name, ...(it.other || [])].map(n => '_' + tokens(n).join('_') + '_').join(' '));
    const starts = new Map(), starting = p => { if (!starts.has(p)) {
      const at = named.findIndex(([w]) => w >= p), out = [];
      for (let k = at; k >= 0 && k < named.length && named[k][0].startsWith(p); k++) for (const i of named[k][1]) out.push(i);
      starts.set(p, out);
    } return starts.get(p); };
    const inGroup = Map.groupBy(items.keys(), i => items[i].group);
    for (const [group, rows] of Object.entries(everyday)) for (const [parts, said] of rows) {
      const say = said.split(' ');
      for (const part of parts.toLowerCase().split(' ')) {
        // Only the items that hold the first word of the part have to be looked at.
        const all = part === '*', first = part.split('_')[0];
        const near = all ? inGroup.get(group) || [] : new Set(starting(first));
        for (const i of near) if ((group === '*' || items[i].group === group) && (all || this.joined[i].includes('_' + part))) for (const w of say) put(w, i, all ? IN_CATEGORY : EVERYDAY);
      }
    }
    this.post = post;
    this.sorted = [...post.keys()].sort();
  }

  // Every item one word of a query fits, and how well: Map(index -> 0..1).
  fits(w) {
    if (this.known.has(w)) return this.known.get(w);
    const out = new Map();
    const add = (token, share) => { for (const [i, level] of this.post.get(token) || []) if ((out.get(i) || 0) < level * share) out.set(i, level * share); };
    add(w, 1);
    for (const f of new Set([stem(w), w + 's', w + 'es', stem(w) + 's', ...verbs(w), ...(w.endsWith('y') ? [w.slice(0, -1) + 'ies'] : [])])) if (f !== w) add(f, AS_FORM);
    for (const f of same.get(w) || same.get(stem(w)) || []) if (f !== w) add(f, AS_SAME);
    if (w.length > 2) {
      let lo = 0, hi = this.sorted.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.sorted[m] < w) lo = m + 1; else hi = m; }
      for (; lo < this.sorted.length && this.sorted[lo].startsWith(w); lo++) add(this.sorted[lo], AS_START - 0.3 * (1 - w.length / this.sorted[lo].length));
    }
    if (w.length > 3) for (const t of this.nameWords) if (t.length > w.length && t.includes(w)) add(t, AS_PART);
    if (this.known.size > 5000) this.known.clear();
    this.known.set(w, out);
    return out;
  }

  // [{ item, missing: [words] }], best first. partial: false gives only what fits every word.
  search(query, { limit = 25, partial = true } = {}) {
    const said = [...new Set(tokens(query))], content = said.filter(w => !STOP.has(w)), words = content.length ? content : said;
    if (!words.length) return [];
    const N = this.items.length, hard = words.some(w => !SOFT.has(w));
    const list = words.map(w => { const at = this.fits(w); return { w, at, weight: Math.log(1 + N / (1 + at.size)) * (hard && SOFT.has(w) ? 0.3 : 1), soft: hard && SOFT.has(w) }; });
    const total = list.reduce((a, l) => a + l.weight, 0), phrase = '_' + said.join('_') + '_', short = '_' + words.join('_') + '_';
    const found = new Map();
    for (const l of list) for (const [i, share] of l.at) {
      const f = found.get(i) || found.set(i, { sum: 0, weak: false }).get(i);
      f.sum += l.weight * share;
      if (share <= IN_ABOUT && !l.soft) f.weak = true;
    }
    const rows = [];
    for (const [i, f] of found) {
      const missing = list.filter(l => !l.soft && !l.at.has(i)).map(l => l.w);
      if (missing.length && (!partial || missing.length === list.filter(l => !l.soft).length)) continue;
      const exact = this.joined[i].split(' ').includes(phrase) ? 1000 : 0;
      const together = this.joined[i].includes(phrase) || this.joined[i].includes(short) ? 8 : 0;
      rows.push({ i, missing, after: missing.length > 0 || (f.weak && !exact), score: exact + 100 * f.sum / total + together - 1.2 * (this.items[i].rank || 0) - Math.min(8, Math.max(0, this.size[i] - words.length)) });
    }
    // A word found only in the text about an item is a hint: such an item is ordered among those that lack a word.
    rows.sort((a, b) => a.after - b.after || b.score - a.score || a.i - b.i);
    // When something fits every word, what fits only some is noise, unless there is hardly anything else; and what
    // fits far worse than the best is noise always.
    const full = rows.filter(r => !r.missing.length).length, floor = Math.max(...rows.map(r => Math.min(r.score, 100))) * 0.5;
    return rows.filter(r => !r.missing.length || (full < 3 && r.score >= floor)).slice(0, limit).map(r => ({ item: this.items[r.i], missing: r.missing }));
  }

  // The words of a query that nothing here has.
  unknown(query) { return [...new Set(tokens(query))].filter(w => !STOP.has(w) && !SOFT.has(w) && !this.fits(w).size); }
}
