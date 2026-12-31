// What every option of every call takes, read from the reference: the signature an agent reads is also what is held
// against what it gives. `{ seconds = 5, way = "auto" | "live", at }` says that seconds is a number, that way is one of
// two words and that at is a place. The function's own parameter list adds what the signature leaves out. So a new call is
// guarded the moment it has an entry, and an entry that is wrong about its call shows in the first script that uses it.
//
// How a signature says it:
//   name = 5, = true, = "x", = [0, 0, 0]    the kind of value, and what it is when left out
//   name = "a" | "b"  or  name: "a" | "b"   one of these words. With `| ...` there are more
//   name: number | "word" | [x, y, z]       the kinds it takes, in the words of KINDS
//   name                                    what that name means in every call: NAMES
//   a | b                                   (among options) either of two options
// tools/check/check-options.mjs gives every option of every call wrong values and names those it cannot read a kind for.
import { types } from 'node:util';
import { API } from './api.mjs';
import { isCore } from './areas.mjs';
import { optionKeys, optionDefaults, closest } from './options.mjs';

// ---- the kinds ----
const NUMBER = { kind: 'number' }, COUNT = { kind: 'number', min: 0, whole: true }, SIZE = { kind: 'number', min: 0 }, BOOL = { kind: 'bool' }, TEXT = { kind: 'text' }, NAME = { kind: 'name' }, PLACE = { kind: 'place' }, THING = { kind: 'thing' },
  FN = { kind: 'function' }, ANY = { kind: 'any' }, NULL = { kind: 'null' }, OBJECT = { kind: 'object', fields: null, open: true }, LIST = { kind: 'list' }, NUMBERS = { kind: 'list', of: [NUMBER] }, XYZ = { kind: 'xyz' }, COLOUR = [NAME, NUMBERS, NUMBER];
const manyOf = kinds => [...kinds, { kind: 'list', of: kinds }];
const NAMES_LIST = manyOf([NAME, NUMBER]), WHO = [THING], THINGS = manyOf([THING]), WHERE = [PLACE, THING];
// Kinds in the words a signature uses for them.
const KINDS = {
  number: [NUMBER], seconds: [SIZE], ms: [SIZE], hour: [NUMBER], share: [{ kind: 'number', min: 0, max: 1 }], degrees: [NUMBER], deg: [NUMBER], metres: [NUMBER], count: [COUNT], text: [TEXT], words: [TEXT], string: [TEXT], name: [NAME], names: NAMES_LIST, file: [NAME], folder: [NAME], id: [NAME, NUMBER], hash: [NAME, NUMBER], model: [NAME, NUMBER], key: [NAME],
  true: [BOOL], false: [BOOL], null: [NULL], place: WHERE, point: WHERE, pos: WHERE, xyz: [XYZ], entity: WHO, ped: WHO, vehicle: WHO, thing: WHO, me: [THING, PLACE], peds: THINGS, entities: THINGS, vehicles: THINGS, function: [FN], fn: [FN, OBJECT],
  list: [LIST], object: [OBJECT], calls: [LIST], any: [ANY], value: [ANY], amount: [NUMBER], colour: COLOUR, color: COLOUR, condition: [OBJECT, LIST],
};
// What a name stands for in every call, so that a signature need not say it again. A name that means different things in
// different calls is not here: there the signature says which.
const NAMES = {};
const means = (kinds, words) => { for (const w of words.split(' ')) NAMES[w] = [].concat(kinds); };
means(SIZE, 'seconds radius duration timeout timeoutMs durationMs maxWidth maxMB fps distance distanceM radiusM withinM within minM maxM lengthM widthM heightM thicknessM sizeM spacing spacingM gapM lineM speedKmh atLeastKmh kmh hours dayMinutes maxSeconds leadMs megabits minDistance fade videoWidth videoFps wait waitMs settleMs every everyMs ms debounceMs forMs altitude');
means(COUNT, 'count limit max cols columns officers shots times frames maxChars line variant sheetFrames');
means(NUMBER, 'heading headingDeg fov height angleDeg startDeg elevationDeg ahead right up scale alpha rate phase speed pitch roll x y levelM waves people scenarioPeople traffic parked since strength amount bob toughness hour percent mass grip speedCap turnCap brakeForce handbrakeForce brakeBias steeringLock tractionBias lowSpeedTractionLoss upshift wheelMass estimatedTopSpeed accuracy_spread recoil_accuracy_max recoil_error_time recoil_recovery_rate');
means(BOOL, 'freeze loop hold keepPrevious collision visible frozen resetAlpha confirm stayUndressed flat soft held block audio overlay attach dryRun rehearse resume video cut open locked walkable alive human female male explain measure bold italic bindless checkCamera includeRoot instant siren exact storyMode replace liftIfGrounded');
means(NAME, 'name out save dir file folder id tag kind type model weapon clip dict owner shader param texture category voice key script method window exe start location crashLog section title style soundFrom as sort');
means(TEXT, 'text query words filter search summary code check example note');
means(NAMES_LIST, 'names tags has lacks weapons kinds categories models include');
means(WHERE, 'at pos near around center from to toward facing away behind lookAt');
means(WHO, 'ped vehicle entity subject passenger who driver parent child car');
means(THINGS, 'peds entities');
means(COLOUR, 'colour color');
means([XYZ], 'rot rotRad offset spin');
means([NAME, NUMBER], 'bone slot hash identityHash moduleHash');
means([{ kind: 'word', words: ['jpeg', 'png', 'jpg'] }], 'format');
means([{ kind: 'word', words: ['line', 'grid', 'circle', 'arc'] }], 'formation');
means([FN, OBJECT], 'fn');
means(FN, 'act run');
means([LIST], 'actors cues tracks members');
means([OBJECT], 'params inputs vars roles');

// The planning tools have words of their own for what they are handed, and hold it against them themselves.
let planning = false;
const meant = name => (planning ? null : NAMES[name] ?? null);

// ---- reading a signature ----
const OPEN = { '(': ')', '[': ']', '{': '}' };
// The text cut at `sep` wherever that stands outside brackets and quotes.
export function cut(text, sep) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { const end = text.indexOf(c, i + 1); if (end > 0) i = end; continue; }
    if (OPEN[c]) depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === sep && !(sep === '=' && text[i + 1] === '>')) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map(s => s.trim());
}
const closes = (text, from) => {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '"') { const end = text.indexOf('"', i + 1); if (end > 0) i = end; continue; }
    if (OPEN[text[i]]) depth++;
    else if (')]}'.includes(text[i]) && !--depth) return i;
  }
  return -1;
};
// The kinds one alternative stands for, or null when its words say nothing. of: the name it belongs to.
function kindOf(text, of) {
  const t = text.trim();
  if (/^-?[\d.]+(?:\s*[/*]\s*[\d.]+)?$/.test(t)) return meant(of)?.every(k => k.kind === 'number') ? NAMES[of] : [NUMBER];
  if (/^"[^"]*"$/.test(t)) return [{ kind: 'word', words: [t.slice(1, -1)] }];
  if (t[0] === '[' && t.at(-1) === ']') {
    const inner = t.slice(1, -1).trim();
    if (!inner) return [LIST];
    const items = cut(inner, ',');
    if (/^x,\s*y(?:,\s*z\?)?$/.test(inner)) return [PLACE];
    if (items.length === 3 && (/^(?:x|0|dx)$/.test(items[0]) && /^(?:y|0|dy)$/.test(items[1]))) return [XYZ];
    if (items.every(i => /^-?[\d.]+$/.test(i) || /^(?:lo|hi|lowHz|highHz|r|g|b|u|v)$/.test(i))) return [{ ...NUMBERS, length: /^(?:region|box|longness|tallness|band)$/.test(of) || /^[a-z]/i.test(items[0]) ? items.length : undefined }];
    const each = items.filter(i => !i.startsWith('...')).map(i => (cut(i, '|').every(p => p[0] === '{') ? merged(cut(i, '|').map(p => fieldsOf(p.slice(1, -1), true))) : kindsOf(i, null)));
    return [{ kind: 'list', of: items.length === 1 && each[0]?.length ? each[0] : undefined }];
  }
  if (t[0] === '{' && t.at(-1) === '}') return [fieldsOf(t.slice(1, -1))];
  if (t === '...') return [{ kind: 'more' }];
  if (/^\w+$/.test(t)) return KINDS[t] ?? meant(t);
  return null;
}
// { at, clip } | { at, run }: one of several sets of options. Which of them go together the call says itself.
const merged = kinds => {
  const sets = kinds.filter(k => k.fields);
  if (sets.length < 2) return kinds;
  const all = { kind: 'object', fields: new Map(), open: sets.some(o => o.open) };
  for (const o of sets) for (const [n, t] of o.fields) all.fields.set(n, all.fields.has(n) ? both(all.fields.get(n), t) : t);
  return [...kinds.filter(k => !k.fields), all];
};
// A list whose steps are described says more than "a list".
const both = (a, b) => { if (!a || !b) return null; const all = [...new Set([...a, ...b])]; return all.some(k => k.kind === 'list' && k.of) ? all.filter(k => k !== LIST) : all; };
function kindsOf(text, of) {
  const out = [];
  for (const part of cut(text, '|')) { const k = kindOf(part, of); if (!k) return null; out.push(...k); }
  if (out.some(k => k.kind === 'more')) return out.filter(k => k.kind !== 'word' && k.kind !== 'more').concat(TEXT);
  const words = out.filter(k => k.kind === 'word');
  return merged(words.length ? [{ kind: 'word', words: words.flatMap(w => w.words) }, ...out.filter(k => k.kind !== 'word')] : out);
}
// Words in braces that stand for a name the caller chooses: { role: ped }, { control: value }.
const STANDS_FOR = /^(?:name|control|role|key|variable|bone|red|[\d.]+)$/;
function fieldsOf(inner, listed = false) {
  const fields = new Map();
  let open = false;
  for (const part of cut(inner, ',').filter(Boolean)) {
    if (part.startsWith('...')) { open = true; continue; }
    const m = /^([\w$.]+)(\??)\s*/.exec(part);
    if (!m) { open = true; continue; }
    const rest = part.slice(m[0].length);
    // `heading | toward`: either of two options.
    if (rest[0] === '|') { for (const p of cut(part, '|')) { const name = /^\w+/.exec(p)?.[0]; if (name) fields.set(name, listed && name === 'at' ? [SIZE, TEXT] : name === 'frame' ? [COUNT] : meant(name)); } continue; }
    if (STANDS_FOR.test(m[1]) && rest[0] === ':') { open = true; continue; }
    // In a list of steps, keys or cues `at` is the time of each, never a place.
    fields.set(m[1], listed && m[1] === 'at' ? [SIZE, TEXT] : one(m[1], rest));
  }
  // A planning tool says itself what else it was handed.
  return { kind: 'object', fields, open: open || planning };
}
// What stands behind a name: `= 5`, `: "a" | "b"`, `: number = 5`, or nothing.
function one(name, rest) {
  if (!rest) return meant(name);
  let said = rest.replace(/^[?\s]*/, ''), kinds = null;
  if (said[0] === ':') { const [type, ...by] = cut(said.slice(1), '='); kinds = kindsOf(type, name); said = by.length ? '=' + by.join('=') : ''; }
  if (said[0] === '=') {
    const value = said.slice(1).trim(), by = kindsOf(value, name);
    // One word by itself is what it is when left out; which others there are, the call says itself.
    if (!kinds) kinds = /^"[^"]*"$/.test(value) ? (meant(name)?.some(k => k.kind === 'word') ? meant(name) : [NAME]) : /^\{\s*\}$/.test(value) ? [OBJECT] : by;
    // What the name means everywhere says more (0 or more, a name as well), as long as this value is of that kind.
    const always = meant(name); if (always && !said.includes('|') && kinds?.every(k => always.some(a => a.kind === k.kind))) kinds = always;
  }
  return kinds ?? (/^\?\s*$/.test(rest) ? meant(name) : null);
}
// One argument: { kinds, object } where object is what it takes as options.
function argumentOf(text) {
  if (text.startsWith('...')) return { rest: true };
  if (text === '…') return { kinds: null };
  if (text[0] === '{') return { kinds: kindsOf(text.replace(/\}\s+and\s+\{/g, ',').replace(/\s*=\s*\{\s*\}\s*$/, '').replace(/\?$/, ''), null) };
  const m = /^([A-Za-z_$][\w$]*)(\??)\s*(?=[=:]|$)/.exec(text);
  // One text by itself in the place of an argument, find("red dress"), is an example of what goes there.
  const example = !m && cut(text, '|').filter(p => /^"[^"]*"$/.test(p)).length === 1 && /"[^"]*"/.exec(text)[0];
  if (example) text = cut(text, '|').map(p => (p === example ? 'text' : p)).join(' | ');
  return { name: m?.[1], kinds: m ? one(m[1], text.slice(m[0].length)) : kindsOf(text, null) };
}
const CLASS = { entity: 'Entity', ped: 'Ped', vehicle: 'Vehicle', group: 'Group', door: 'Door', rope: 'Rope', assembly: 'Assembly' };
const forms = new Map();  // the name of a call -> its forms, each a list of arguments
let unread = [];
function readAll() {
  for (const a of API) {
    if (a.dynamic) continue;
    planning = !isCore(a.name);
    const inClass = /^[A-Z]\w*$/.test(a.name) && Object.values(CLASS).includes(a.name);
    for (const m of a.sig.matchAll(/(?:^|[|\s(])(?:await\s+)?((?:[A-Za-z]\w*\.)*|\.)(\w+)\(/g)) {
      const from = m.index + m[0].length - 1, to = closes(a.sig, from);
      if (to < 0) continue;
      let depth = 0; for (let i = 0; i < from; i++) { if (OPEN[a.sig[i]]) depth++; else if (')]}'.includes(a.sig[i])) depth--; }
      if (depth) continue;  // a word with brackets inside the options of another call
      const path = m[1].split('.').filter(Boolean), owner = m[1] === '.' ? (inClass ? a.name : a.name.split('.')[0]) : CLASS[path[0]] && path.length === 1 ? CLASS[path[0]] : path.join('.');
      const key = [owner, m[2]].filter(Boolean).join('.'), inner = a.sig.slice(from + 1, to).trim();
      const args = inner ? cut(inner, ',').map(argumentOf) : [];
      (forms.get(key) ?? forms.set(key, []).get(key)).push({ args, core: isCore(a.name), entry: a.name });
    }
  }
}
// Calls that take what another one takes, or act on each of a group.
const LIKE = { 'film.take': ['film.take', 'film.shoot'], 'film.rehearse': ['film.take', 'film.shoot'], 'film.plan': ['film.take', 'film.shoot'], 'capture.show': ['capture.show', 'shot', 'capture.clip', 'capture.sheet'] };
const UP = { me: ['me', 'Ped', 'Entity'], Player: ['me', 'Ped', 'Entity'], Group: ['Group', 'Ped'], Ped: ['Ped', 'Entity'], Vehicle: ['Vehicle', 'Entity'] };
const read = new Map();
const add = (into, kinds) => { for (const k of kinds) if (!into.includes(k)) into.push(k); };
// What a call takes, argument by argument: { kinds: [...] or null, name, object } with all its forms put together.
export function takenBy(key, fn) {
  if (read.has(key)) return read.get(key);
  if (!forms.size) readAll();
  if (!forms.has(key) && /colour$/.test(key)) return takenBy(key.replace(/colour$/, 'color'), fn);  // spelled either way
  const [owner, ...what] = key.split('.'), names = what.length === 1 ? (UP[owner] ?? [owner]).map(o => `${o}.${what[0]}`) : [key];
  // An entry of its own says more than the line about it in the entry of its class.
  let found = names.flatMap(n => forms.get(n) ?? []);
  const own = found.filter(f => names.includes(f.entry)); if (own.length) found = own;
  if (LIKE[key]) found = LIKE[key].flatMap(n => forms.get(n) ?? []);
  const core = found.some(f => f.core), length = Math.max(0, ...found.map(f => f.args.length)), out = [];
  const listed = fn ? optionKeys(fn) : [], defaults = fn ? optionDefaults(fn) : [];
  for (let i = 0; i < Math.max(length, listed.length); i++) {
    const at = { kinds: [], name: undefined, object: null }; let known = true, any = false;
    for (const f of found) {
      if (f.args.slice(0, i + 1).some(x => x.rest)) { known = false; break; }
      const a = f.args[i]; if (!a) continue;
      any = true;
      at.name ??= a.name;
      if (!a.kinds) known = false;
      for (const k of a.kinds ?? []) {
        if (k.kind !== 'object' || !k.fields) { add(at.kinds, [k]); continue; }
        at.object ??= { kind: 'object', fields: new Map(), open: false };
        if (k.open) at.object.open = true;
        for (const [n, t] of k.fields) { const was = at.object.fields.get(n); at.object.fields.set(n, was === undefined ? t : both(was, t)); }
      }
    }
    if (listed[i]) {
      at.object ??= { kind: 'object', fields: new Map(), open: false, unsaid: true };
      at.object.open = false;  // the function takes these and no others
      for (const n of listed[i]) if (!at.object.fields.has(n)) { const d = defaults[i]?.[n]; at.object.fields.set(n, d === undefined || /^["'`a-zA-Z]/.test(d) && !/^(?:true|false)$/.test(d) ? (core && NAMES[n]) || null : /^(?:-?[\d.]+|true|false)$/.test(d) ? kindsOf(d, n) : null); }
      for (const n of [...at.object.fields.keys()]) if (!listed[i].includes(n)) at.object.fields.delete(n);
    }
    if (at.object) at.kinds.push(at.object);
    out.push({ ...at, kinds: any && known && at.kinds.length ? at.kinds : null });
  }
  const got = { core, args: out, known: found.length > 0 || owner === 'native' };
  read.set(key, got);
  return got;
}
export const callsRead = () => { if (!forms.size) readAll(); return forms; };

// ---- holding a value against it ----
// Reading a value must not run code of the script: a proxy is not looked into, and a getter not called.
const plain = v => v !== null && typeof v === 'object' && !types.isProxy(v) && !Array.isArray(v) && Object.prototype.toString.call(v) === '[object Object]' && (v.constructor === undefined || v.constructor.name === 'Object');
const isThing = v => v !== null && typeof v === 'object' && ((v.handle !== undefined && v.handle !== null) || Array.isArray(v.members) || (v.root !== undefined && v.root !== null) || HELD.some(k => typeof v[k] === 'string' || isThing(v[k])));
// { entity: car, bone: "door" }: somebody with more about them.
const HELD = ['entity', 'ped', 'vehicle'];
const heldNobody = v => plain(v) && HELD.some(k => k in v && (v[k] === undefined || v[k] === null));
const numeric = v => typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v));
const finite = v => typeof v === 'number' && Number.isFinite(v);
const isPlace = v => (Array.isArray(v) ? (v.length === 2 || v.length === 3) && v.every(n => finite(n) || numeric(n)) : v !== null && typeof v === 'object' && (finite(v.x) && finite(v.y) || Array.isArray(v.pos) && isPlace(v.pos)));
const ON = { true: true, on: true, yes: true, false: false, off: false, no: false };
// The value as this kind takes it, or undefined when it does not.
const AS = {
  any: v => (typeof v === 'function' ? undefined : v),
  number: (v, k) => { const n = numeric(v) ? Number(v) : v; return finite(n) && !(n < k.min) && !(n > k.max) && !(k.whole && !Number.isInteger(n)) ? n : undefined; },
  bool: v => (typeof v === 'boolean' ? v : v === 1 ? true : v === 0 || v === null ? false : typeof v === 'string' ? ON[v.toLowerCase()] : undefined),
  text: v => (typeof v === 'string' || finite(v) ? v : undefined),
  name: v => ((typeof v === 'string' && v.trim()) || finite(v) ? v : undefined),
  word: (v, k) => (typeof v !== 'string' ? undefined : k.words.find(w => w === v) ?? k.words.find(w => w.toLowerCase() === v.trim().toLowerCase())),
  null: v => (v === null ? v : undefined),
  thing: v => (isThing(v) || (typeof v === 'string' && v.trim()) ? v : undefined),
  place: v => (isThing(v) || isPlace(v) || (typeof v === 'string' && v.trim()) ? v : undefined),
  xyz: v => (Array.isArray(v) && v.length === 3 && isPlace(v) ? v : !Array.isArray(v) && isPlace(v) ? v : undefined),
  function: v => (typeof v === 'function' ? v : undefined),
  list: (v, k) => (!Array.isArray(v) || (k.length && v.length !== k.length) ? undefined : v),
  object: v => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : undefined),
};
const SAID = {
  any: () => 'any value', number: k => `a ${k.whole ? 'whole ' : ''}number${k.max !== undefined ? ` from ${k.min} to ${k.max}` : k.min === 0 ? ', 0 or more' : ''}`, bool: () => 'true or false', text: () => 'a text', name: () => 'a name', word: k => k.words.map(w => JSON.stringify(w)).join(' | '), null: () => 'null',
  thing: () => 'somebody or something of the game', place: () => 'a place ([x, y, z], an entity or a name)', xyz: () => 'three numbers [x, y, z]', function: () => 'a function', object: k => (k.fields?.size ? `options, { ${[...k.fields.keys()].slice(0, 6).join(', ')}${k.fields.size > 6 ? ', ...' : ''} }` : 'an object'),
  list: k => (k.of?.every(o => o.kind === 'number') ? `a list of ${k.length ? k.length + ' ' : ''}numbers` : 'a list'),
};
const said = kinds => [...new Set(kinds.map(k => SAID[k.kind](k)))].join(' or ');
class Wrong { constructor(text) { this.text = text; } }
// A number that is none is right nowhere, however deep it lies.
const notANumber = (v, path, depth = 0) => {
  if (typeof v === 'number' && !Number.isFinite(v)) return path;
  if (depth > 5 || v === null || typeof v !== 'object') return null;
  if (Array.isArray(v)) { for (let i = 0; i < v.length && i < 2000; i++) { const at = notANumber(v[i], `${path}[${i}]`, depth + 1); if (at) return at; } return null; }
  if (!plain(v)) return null;
  for (const k of Object.keys(v)) { const at = notANumber(Object.getOwnPropertyDescriptor(v, k).value, path ? `${path}.${k}` : k, depth + 1); if (at) return at; }
  return null;
};
// One value, taken by the first kind that fits. Gives the value as the call takes it.
function hold(kinds, v, path, ctx) {
  // One key or step by itself where a list of them goes.
  if (plain(v)) kinds = kinds.flatMap(k => (k.kind === 'list' && k.of?.some(o => o.fields) ? [k, ...k.of] : [k]));
  if (v === null && kinds.includes(NULL)) return v;
  for (const k of kinds) {
    let as = AS[k.kind](v, k);
    if (as === undefined) continue;
    if (k.kind === 'object' && k.fields && plain(v)) { if (kinds.some(o => o !== k && o.kind !== 'object' && AS[o.kind](v, o) !== undefined)) return v; as = options(k, v, path, ctx); }
    else if (k.kind === 'list' && k.of) as = same(v, v.map((x, i) => hold(k.of, x, `${path}[${i}]`, ctx)));
    if (as !== v && typeof v !== 'object') ctx.note(`${ctx.key}: ${path} was given as ${ctx.shown(v)} and taken as ${ctx.shown(as)}.`);
    return as;
  }
  if (v === null || heldNobody(v)) throw new Wrong(empty(path, kinds, ctx.shown(v)));
  throw new Wrong(`${path} is ${said(kinds)}, and it got ${ctx.shown(v)}.`);
}
// What was meant is lost: somebody who was never made, a place that was not found.
const empty = (path, kinds, got) => `${path} was given but empty (${got}): it is ${said(kinds)}. Leave it out, or give it a value.`;
const same = (was, now) => (now.every((x, i) => x === was[i]) ? was : now);
function options(k, v, path, ctx) {
  let out = v;
  for (const name of Object.keys(v)) {
    const at = path ? `${path}.${name}` : name, given = v[name], kinds = k.fields.get(name);
    if (!k.fields.has(name)) {
      if (k.open || given === undefined) continue;
      const takes = [...k.fields.keys()], meant = closest(name, takes);
      throw new Wrong(`it has no option "${at}"${meant ? `; here it is "${meant}"` : ''}. ${path ? `${path} takes` : 'It takes'} ${takes.join(', ') || 'no options'}. It got ${ctx.shown(given)}.`);
    }
    if (given === undefined) {
      // Left out it would mean the player, or here: what was meant is lost.
      if (kinds?.length && kinds.every(x => x.kind === 'place' || x.kind === 'thing')) throw new Wrong(empty(at, kinds, 'undefined'));
      ctx.note(`${ctx.key}: ${at} was given and is undefined, so it counts as left out.`);
      continue;
    }
    if (!kinds) continue;
    const as = hold(kinds, given, at, ctx);
    if (as !== given) { if (out === v) out = { ...v }; out[name] = as; }
  }
  return out;
}
// The arguments of a call as it takes them. Throws the words for what it cannot use (Err), before anything is done.
// ctx: { note(text), shown(value), Err }.
export function accept(fn, key, args, { note, shown, Err }) {
  if (!args.length) return args;
  const { args: taken, core, known } = takenBy(key, fn), ctx = { key, note, shown };
  try {
    if (core && known && key !== 'check' && key !== 'expect' && key !== 'log') for (let i = 0; i < args.length; i++) {
      const at = notANumber(args[i], ''); if (at === null) continue;
      throw new Wrong(`${at || taken[i]?.name || `argument ${i + 1}`} is not a number that can be used: it got NaN or Infinity, which comes of a value that was not there.`);
    }
    return same(args, args.map((v, i) => {
      const t = taken[i]; if (!t || v === undefined) return v;
      // A place where the options go, of a call that has the place among them.
      if (core && t.object?.fields.has('at') && Array.isArray(v) && isPlace(v) && !t.kinds?.some(k => k !== t.object)) { note(`${key}: the place ${shown(v)} was taken as { at }.`); return { at: v }; }
      if (t.object && plain(v) && (core || !t.object.unsaid)) { const as = options(t.object, v, '', ctx); return core ? as : v; }  // a planning tool judges the values themselves
      return core && t.kinds ? hold(t.kinds, v, t.name ?? `argument ${i + 1}`, ctx) : v;
    }));
  } catch (e) {
    if (!(e instanceof Wrong)) throw e;
    throw new Err(`${key}${/^it has/.test(e.text) ? e.text.slice(2) : `: ${e.text}`}`);
  }
}

// ---- the planning tools ----
// They hold what they are handed against rules of their own, and only they can. What they leave out is said here, for all of
// them: where in a long description the value lies that they refuse, and that something given as null counted as nothing.
const spot = (path, i) => (path.length ? path.map((p, n) => (typeof p === 'number' ? `[${p}]` : n ? `.${p}` : p)).join('') : `argument ${i + 1}`);
const sealed = a => a !== null && typeof a === 'object' && Object.isFrozen(a);  // what a call gave out, not what the script wrote
function* within(v, path = [], depth = 0) {
  yield [path, v];
  if (depth > 7 || v === null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (let i = 0; i < v.length && i < 500; i++) yield* within(v[i], [...path, i], depth + 1); return; }
  if (plain(v)) for (const k of Object.keys(v).slice(0, 200)) yield* within(Object.getOwnPropertyDescriptor(v, k).value, [...path, k], depth + 1);
}
// The first value that can be right nowhere, or that the signature gives another kind, in words; null when there is none.
function whereWrong(fn, key, args, ctx) {
  const taken = takenBy(key, fn).args; let empty = null;
  for (const [i, a] of args.entries()) {
    for (const [path, v] of within(a)) {
      if (typeof v === 'number' && !Number.isFinite(v)) return `${spot(path, i)} is ${v}, which is no number that can be used`;
      if (typeof v === 'function' && !sealed(a)) return `${spot(path, i)} is a function`;
      if ((v === null || v === undefined && path.length) && !sealed(a)) empty ??= `${spot(path, i)} is ${v}`;
    }
    const t = taken[i]?.object;
    if (!t || !plain(a)) continue;
    const stranger = Object.keys(a).find(k => !t.fields.has(k));
    if (stranger && t.fields.size) return `it knows no "${stranger}"; it takes ${[...t.fields.keys()].join(', ')}`;
    for (const [name, kinds] of t.fields) if (kinds && a[name] !== undefined) try { hold(kinds, a[name], name, { ...ctx, key, note() {} }); } catch (e) { if (e instanceof Wrong) return e.text.replace(/\.$/, ''); throw e; }
  }
  return empty;
}
// Something on the way to it is an answer of a call: it says how it went, or what nobody has seen yet.
const SAYS = /^(?:reason|state|status|visibility|clearance)$|(?:Confirmed|Verified|Verdict|Clearance)$/;
const answered = (a, path) => { for (const k of [null, ...path]) { if (k !== null) a = a?.[k]; if (a && typeof a === 'object' && !Array.isArray(a) && Object.keys(a).some(n => SAYS.test(n))) return true; } return false; };
// Makes the call of a planning tool. ctx: { note(text), shown(value), Err }.
export function judged(fn, key, args, make, ctx) {
  if (isCore(key) || !args.length) return make(args);
  const wrong = e => {
    if (!e || typeof e !== 'object') return e;
    let at = null; try { at = whereWrong(fn, key, args, ctx); } catch { /* the call's own words are enough */ }
    // Its own rules did not see it, and it fell over the value: the words are the engine's then, and not the call's.
    if ((e instanceof TypeError || e instanceof RangeError) && !String(e.message).startsWith(key.split('.')[0])) return new ctx.Err(`${key} cannot use what it was given: ${at ?? `something in it is of another kind than the call takes (${e.message})`}. help("${key}") shows how it is called.`, { cause: e });
    if (at && !/ is null$/.test(at) && !String(e.message).includes(at)) try { e.message = `${String(e.message).replace(/\.$/, '')} (${at}).`; } catch { /* a frozen error stays as it is */ }
    return e;
  };
  const told = v => {
    const at = [];
    // What another planning call answered says with null what nobody has seen yet (visualConfirmed: null), and a bone without a
    // parent is the root: those are values, and handing them on is what they are for.
    for (const [i, a] of args.entries()) if (!sealed(a)) for (const [path, x] of within(a)) if (x === null && path.at(-1) !== 'parent' && !answered(a, path)) at.push(spot(path, i));
    if (at.length) ctx.note(`${key}: ${at.slice(0, 3).join(', ')}${at.length > 3 ? ` and ${at.length - 3} more` : ''} ${at.length > 1 ? 'were' : 'was'} given as null, and counted as not given.`);
    return v;
  };
  let value;
  try { value = make(args); } catch (e) { throw wrong(e); }
  return value instanceof Promise ? value.then(told, e => { throw wrong(e); }) : told(value);
}
