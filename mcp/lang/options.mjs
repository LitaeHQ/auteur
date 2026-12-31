// Which options a function takes, read from its own parameter list: `async activity(where = me, { radius = 40 } = {})`
// takes radius as its second argument. An option it does not know would vanish without a word, so the language compares
// what a script passes with this and says so. A function that takes its options as one name (opts), or has a rest
// (...more), decides for itself: nothing is known about it here.

// The text between the parentheses that open at `from`, strings and nested brackets passed over.
function inside(text, from) {
  const close = { '(': ')', '[': ']', '{': '}' }, stack = [];
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 1; if (i < 1) return null; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) return null; continue; }
    if (close[c]) stack.push(close[c]);
    else if (c === stack.at(-1)) { stack.pop(); if (!stack.length) return text.slice(from + 1, i); }
  }
  return null;
}
// The same text cut at its top-level commas.
function parts(text) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++; }
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && !depth) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map(p => p.replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean);
}

const known = new WeakMap(), leading = new WeakMap(), players = new WeakMap(), empty = new WeakSet(), byDefault = new WeakMap(), alike = new WeakMap();
// For a function whose own list does not tell: it only passes its arguments on to another (like), or gathers the rest of its
// options under one name (these are all of them).
export const optionsLike = (fn, like) => { if (Array.isArray(like)) known.set(fn, [like]); else alike.set(fn, like); return fn; };
// What of one parameter is the player when it is left out: { arg } for `where = me`, { options } for `{ from = me, seconds }`.
const ME = /^(\w+)(?:\s*:\s*\w+)?\s*=\s*(?:ctx\.)?me$/;
const whoIsMe = p => (p[0] === '{' ? { options: parts(inside(p, 0) ?? '').map(f => ME.exec(f)?.[1]).filter(Boolean) } : { arg: ME.exec(p)?.[1] });
// One entry per parameter: the option names it takes, or null when the function's list does not tell.
export function optionKeys(fn) {
  if (known.has(fn)) return known.get(fn);
  let list = [];
  try {
    const text = Function.prototype.toString.call(alike.get(fn) ?? fn);
    const open = text.indexOf('('), arrow = text.indexOf('=>');
    // `x => ...` has no list; `[native code]` tells nothing.
    const params = open < 0 || (arrow >= 0 && arrow < open) || /\{\s*\[native code\]\s*\}\s*$/.test(text) ? null : inside(text, open);
    const all = params === null ? [] : parts(params), number = /^(\w+) = -?[\d.]+$/.exec(all[0] ?? '');
    if (params !== null && !all.length && !/\barguments\b/.test(text)) empty.add(fn);
    if (number) leading.set(fn, { name: number[1], more: all.length > 1 });
    players.set(fn, all.map(whoIsMe));
    byDefault.set(fn, all.map(p => (p[0] === '{' ? Object.fromEntries(parts(inside(p, 0) ?? '').map(f => /^(\w+)(?:\s*:\s*\w+)?\s*=\s*([\s\S]+)$/.exec(f)).filter(Boolean).map(m => [m[1], m[2].trim()])) : null)));
    list = all.map(p => {
      if (p[0] !== '{') return null;
      const fields = parts(inside(p, 0) ?? '...');
      return fields.some(f => f.startsWith('...')) ? null : fields.map(f => f.split(/[:=\s]/)[0].replace(/^['"]|['"]$/g, '')).filter(Boolean);
    });
  } catch { list = []; }
  known.set(fn, list);
  return list;
}

// The parameter list of a function as it is written, in one line.
export function paramsOf(fn) {
  const text = Function.prototype.toString.call(alike.get(fn) ?? fn), arrow = text.indexOf('=>'), open = text.indexOf('(');
  if (/\{\s*\[native code\]\s*\}\s*$/.test(text)) return '...';
  return arrow >= 0 && (open < 0 || arrow < open) ? text.slice(0, arrow).replace(/^async\s+/, '').trim() : parts(inside(text, open) ?? '...').join(', ').replace(/\s+/g, ' ');
}

// What each option is when it is left out, as the source writes it: one record per parameter, or null.
export const optionDefaults = fn => { optionKeys(fn); return byDefault.get(fn) ?? []; };
// Whether argument i is the number a call starts with (numberFirst reads it).
export const firstIsNumber = (fn, i) => { optionKeys(fn); return i === 0 && leading.has(fn); };
// Whether a function takes no arguments at all.
export const takesNothing = fn => { optionKeys(fn); return empty.has(fn); };

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]' && (v.constructor === undefined || v.constructor.name === 'Object');

// How far two words are apart, as letters to change: for "did you mean".
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const was = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = was; }
  }
  return row[b.length];
}
// Words that mean the same thing in one call and in another.
const SAME = [['at', 'pos', 'position', 'where', 'to', 'near', 'center', 'centre', 'coords'], ['radius', 'within', 'range', 'distance', 'withinM', 'distanceM'], ['count', 'n', 'amount', 'number', 'max', 'limit'],
  ['heading', 'headingDeg', 'angle', 'rotation', 'rot', 'direction', 'facing'], ['seconds', 'duration', 'durationMs', 'ms', 'time', 'for', 'timeout', 'wait'], ['color', 'colour', 'tint', 'rgb'],
  ['name', 'label', 'id', 'title'], ['speed', 'speedKmh', 'kmh', 'velocity'], ['size', 'scale', 'sizeM', 'heightM'], ['text', 'message', 'words', 'line'], ['model', 'what', 'kind', 'type'], ['loop', 'repeat'], ['target', 'subject', 'entity']];
export function closest(word, list) {
  const w = word.toLowerCase();
  const same = SAME.find(g => g.some(x => x.toLowerCase() === w));
  return list.find(k => k.toLowerCase() === w) ?? (same && list.find(k => same.includes(k))) ??
    ((w.length >= 3 && list.find(k => k.toLowerCase().startsWith(w) || (k.length >= 3 && w.startsWith(k.toLowerCase())))) ||
    list.map(k => [distance(w, k.toLowerCase()), k]).filter(([d, k]) => d <= Math.max(1, Math.floor(Math.min(w.length, k.length) / 3))).sort((a, b) => a[0] - b[0])[0]?.[1]) ?? null;
}
// The names a word that nobody has comes nearest to, as the end of an error: ' Nearest: "chassis".', or nothing at all.
export function nearestOf(word, names, most = 3) {
  const w = String(word).toLowerCase().trim(), plain = s => s.replace(/[\s_-]+/g, '');
  if (w.length < 2 || /^0x/.test(w)) return '';
  const best = new Map();
  for (const n of names) {
    const k = String(n ?? '').toLowerCase(); if (!k || Math.abs(k.length - w.length) > Math.max(2, w.length / 2) && !k.includes(w)) continue;
    const d = plain(k) === plain(w) ? 0 : k.includes(w) && w.length >= 4 ? 1 : distance(w, k);
    if (d <= Math.max(1, Math.floor(w.length / 3)) && !(best.get(String(n)) <= d)) best.set(String(n), d);
  }
  const near = [...best].sort((a, b) => a[1] - b[1]).slice(0, most).map(([n]) => `"${n}"`);
  return near.length ? ` Nearest: ${near.join(', ')}.` : '';
}
// Somebody who is given but is undefined or null, where leaving them out means the player: the name of that argument or
// option, or null. JavaScript takes `undefined` for "left out", so a person who was never made became the player.
export function lostPerson(fn, args) {
  if (!args.length) return null;
  optionKeys(fn);
  const list = players.get(fn) || [];
  for (let i = 0; i < args.length && i < list.length; i++) {
    if (list[i].arg && (args[i] === undefined || args[i] === null)) return list[i].arg;
    if (list[i].options && plain(args[i])) for (const o of list[i].options) if (o in args[i] && (args[i][o] === undefined || args[i][o] === null)) return o;
  }
  return null;
}
// Options passed that the function does not take: [{ name, meant, takes }], empty when all is well.
export function strangers(fn, args) {
  if (!args.length) return [];
  const list = optionKeys(fn), out = [];
  for (let i = 0; i < args.length && i < list.length; i++) {
    if (!list[i] || !plain(args[i])) continue;
    for (const name of Object.keys(args[i])) if (!list[i].includes(name) && args[i][name] !== undefined) out.push({ name, meant: closest(name, list[i]), takes: list[i] });
  }
  return out;
}
// A text where a call takes options: destructured, it gives nothing at all, and spread it becomes its letters. Where one
// option is plainly what a text would be, it is taken as that one: facts.find("bench", "object"), world.scan("peds").
// Anything else is told to `wrong`.
export function textForOptions(fn, args, wrong) {
  if (!args.some(a => typeof a === 'string')) return args;
  const list = optionKeys(fn);
  return args.map((a, i) => {
    if (typeof a !== 'string' || !list[i]) return a;
    const as = (i ? ['kind', 'kinds'] : ['query', 'words', 'name', 'text', 'kind', 'kinds']).find(k => list[i].includes(k));
    if (as) return { [as]: a };
    // shot("car.png"): the name of a file is where the result goes.
    const into = /^[^\n]*\.(?:png|jpe?g|mp4|wav)$/i.test(a) && ['save', 'out'].find(k => list[i].includes(k));
    if (into) return { [into]: a };
    wrong(i, a, list[i]);
    return a;
  });
}
// A call that starts with a number (`peds(radius = 60, o = {})`) is as often written with that number among its options:
// world.peds({ radius: 30 }) means world.peds(30). Gives the arguments as the function takes them. Anything else that is
// not a number there would compare false with everything, which reads as "no limit": `wrong` is told.
export function numberFirst(fn, args, wrong) {
  const first = args[0];
  if (first === undefined || typeof first === 'number') return args;
  optionKeys(fn);
  const lead = leading.get(fn);
  if (!lead) return args;
  if (plain(first) && args.length < 3) {
    const { [lead.name]: n, ...rest } = first, options = { ...rest, ...args[1] };
    if (n !== undefined && typeof n !== 'number') wrong(lead.name, JSON.stringify(n));
    if (lead.more || !Object.keys(options).length) return lead.more ? [n, options] : [n];
    wrong(lead.name, `the options ${Object.keys(options).join(', ')}, which it does not take`);
  }
  if (typeof first === 'string' && first.trim() && Number.isFinite(Number(first))) return [Number(first), ...args.slice(1)];
  wrong(lead.name, first === null ? 'null' : Array.isArray(first) ? 'a list' : typeof first === 'object' ? `a ${first.constructor?.name ?? 'thing'}` : JSON.stringify(first) ?? typeof first);
  return args;
}
