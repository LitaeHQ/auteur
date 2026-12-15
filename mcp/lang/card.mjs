// The capability card: the whole language on one screen, built from the reference (api.mjs and the language
// modules), so it can never list a call that does not exist or miss one that does. It goes out with the server's
// instructions: an agent that has read it knows what there is to reach for before it asks for help.
import { API } from './api.mjs';

// A reference entry as one line: what to call, and the first thing its summary says.
function line(a) {
  // The first sentence: up to a full stop that ends one (a colon or a stop inside brackets does not).
  const text = String(a.brief || a.summary || '');
  let depth = 0, end = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === '.' && depth === 0 && (i + 1 === text.length || text[i + 1] === ' ')) { end = i; break; }
  }
  const first = text.slice(0, end);
  const what = first.length > 118 ? first.slice(0, 115).replace(/\s+\S*$/, '') + '...' : first;
  const calls = [...new Set([a.name, ...((a.contract && a.contract.methods) || [])])].filter(m => m !== a.name && m.startsWith(a.name.split('.')[0] + '.') || m === a.name);
  const shown = calls.length > 1 ? `${a.name} (+ ${calls.slice(1, 5).map(c => c.split('.').pop()).join(', ')}${calls.length > 5 ? ', ...' : ''})` : a.name;
  return `  ${shown}: ${what}`;
}

const GROUPS = [
  ['The player', a => /^me(\.|$)/.test(a.name)],
  ['Anything by handle, id or name', a => /^(entity|Entity|Ped|Vehicle|state)$/.test(a.name) || /^(Entity|Ped|Vehicle)\./.test(a.name)],
  ['Creating and composing', a => /^(spawn\.|prefab|Assembly|Group$|scene$|looks$|metaped$|wardrobe\.)/.test(a.name)],
  ['Seeing the world', a => /^world\./.test(a.name)],
  ['Camera, time and capture', a => /^(cam|timeline|controller|capture|shot|anim)(\.|$)/.test(a.name)],
  ['The game itself', a => /^(game\.|native|scripts|hooks|trace|mem$|ext$|ext\.)/.test(a.name)],
  ['What is known', a => /^(facts|wiki)\./.test(a.name)],
  ['A script\'s own flow', a => /^(sleep|until|cond|log|check)$/.test(a.name)],
];

export function capabilityCard() {
  const left = new Set(API.filter(a => !a.dynamic));
  const parts = [];
  for (const [title, test] of GROUPS) {
    const mine = [...left].filter(test);
    if (!mine.length) continue;
    mine.forEach(a => left.delete(a));
    parts.push(`${title}\n${mine.map(line).join('\n')}`);
  }
  if (left.size) parts.push(`More\n${[...left].map(line).join('\n')}`);
  const defined = API.filter(a => a.dynamic);
  if (defined.length) parts.push(`Defined on this machine (ext.*)\n${defined.map(line).join('\n')}`);
  return parts.join('\n');
}
