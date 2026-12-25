// The capability card, built from the reference (api.mjs and the language modules), so it can never list a call that
// does not exist or miss one that does. card(): every call that acts on the running game, by name, in a few thousand
// characters: it goes out with the server's instructions, and clients cut those short. areaCard(id): one area with a
// line per call, for help("vehicles"). production(): the planning and review tools, for help("production").
import { API } from './api.mjs';
import { AREAS, areaOf, callsOf, isCore } from './areas.mjs';

// A reference entry as one line: what to call, and the first thing its summary says.
export function line(a) {
  // The first sentence: up to a full stop that ends one (a colon or a stop inside brackets does not).
  const text = String(a.brief || a.summary || '').replace(/^Offline(?: only)?[.:]\s*/i, '');
  let depth = 0, end = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === '.' && depth === 0 && (i + 1 === text.length || text[i + 1] === ' ')) { end = i; break; }
  }
  const first = text.slice(0, end);
  const what = first.length > 118 ? first.slice(0, 115).replace(/\s+\S*$/, '') + '...' : first;
  const more = callsOf(a).slice(1).map(c => c.split('.').slice(1).join('.'));
  return `  ${a.name}${more.length ? ` (+ ${more.slice(0, 4).join(', ')}${more.length > 4 ? ', ...' : ''})` : ''}: ${what}`;
}

// Entries as names: "law.{status setWanted clear} world.{scan fire}".
function names(entries) {
  const by = new Map();
  for (const a of entries) for (const call of callsOf(a)) {
    const [root, ...rest] = call.split('.');
    if (!by.has(root)) by.set(root, new Set());
    if (rest.length) by.get(root).add(rest.join('.'));
  }
  return [...by].map(([root, m]) => (m.size ? `${root}.{${[...m].join(' ')}}` : root)).join(' ');
}

export function card() {
  const out = AREAS.map(([id, title]) => `${title} [${id}]: ${names(API.filter(a => !a.dynamic && areaOf(a.name) === id && isCore(a.name)))}`);
  const kept = API.filter(a => a.dynamic);
  if (kept.length) out.push(`Defined on this machine: ${names(kept)}`);
  return out.join('\n');
}

// One area or one namespace ("law"), a line per call. null when there is no such thing.
export function areaCard(word) {
  const w = String(word).trim().toLowerCase();
  const area = AREAS.find(a => a[0] === w);
  const list = area ? API.filter(a => areaOf(a.name) === w && isCore(a.name)) : API.filter(a => a.name.split('.')[0].toLowerCase() === w);
  if (!list.length || (!area && list.length === 1)) return null;
  return `${area ? area[1] : list[0].name.split('.')[0]}: ${list.length} entries (help("name") prints one in full)\n${list.map(line).join('\n')}`;
}

export function production() {
  const by = new Map();
  for (const a of API) if (!isCore(a.name) && !a.dynamic) { const r = a.name.split('.')[0]; by.set(r, [...(by.get(r) || []), a]); }
  return `Planning, rehearsal and review tools for film-like productions: ${by.size} families, mostly offline (they compute on what you hand them; they do not act on the game). help("family") lists one, help("what you want to plan") finds the ones that fit.\n` +
    [...by].map(([r, l]) => `  ${r} (${l.length}): ${line(l[0]).split(': ').slice(1).join(': ')}`).join('\n');
}
