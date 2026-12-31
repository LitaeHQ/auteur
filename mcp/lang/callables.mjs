// Every method a script can call, by name, for help. The list is made from the language that scripts get: its namespaces, the
// classes of what stands in the world with what they inherit, two names for one function, and what calls hand out (handed.mjs).
// The reference (api.mjs) says what a call does; this says what there is, so help can never call something missing that works.
//
//   const list = await callables(engine)
//   list.find('chair.scale')  -> { name, sig, entry, how } or null.  entry: the reference entry that tells of it, or null
//   list.names                -> every name, for tools/tests/callables.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { API } from './api.mjs';
import { callsOf } from './areas.mjs';
import { handedOut } from './handed.mjs';
import { commandEntry } from './scene-routes.mjs';
import { GLOBALS, hereCalled } from './mistakes.mjs';
import { paramsOf } from './options.mjs';
import { keep, keptOf, keyFrom } from '../knowledge/kept.mjs';

const here = import.meta.dirname, isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const programs = () => ['modules', '.'].flatMap(d => fs.readdirSync(path.join(here, d)).filter(f => f.endsWith('.mjs')).sort().map(f => path.join(here, d, f)));
// What stands for a thing in a script is any name: car.paint, chair.scale. These are tried in this order.
const THINGS = ['Entity', 'Ped', 'Vehicle', 'Group', 'me', 'Door', 'Rope'];

// { name -> { name, fn, of, key, chain, value } } of the globals and classes of a language.
function walk({ globals, classes, behind }) {
  const all = new Map(), own = fn => behind.get(fn) ?? fn, seen = new Set();
  const put = (name, x) => all.set(name, { name, key: name.split('.').at(-1), of: name.split('.').slice(0, -1).join('.'), ...x });
  const members = (name, v) => {
    if (seen.has(v)) return;
    seen.add(v);
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(v))) {
      if (!('value' in d) || !/^[a-z_$]\w*$/i.test(k) || k === 'prototype') continue;
      if (typeof d.value === 'function') { put(`${name}.${k}`, { fn: own(d.value) }); members(`${name}.${k}`, own(d.value)); }
      else if (isPlain(d.value) && [Object.prototype, null].includes(baseOf(d.value))) members(`${name}.${k}`, d.value);
    }
  };
  // A namespace has a prototype that explains names that are not there (engine.mjs); under it is the ordinary one.
  const baseOf = v => { let p = Object.getPrototypeOf(v); while (p && p !== Object.prototype && !Object.hasOwn(p, 'constructor')) p = Object.getPrototypeOf(p); return p; };
  for (const [name, v] of Object.entries(globals)) {
    if (name === 'me' || Object.values(classes).includes(v)) continue;
    if (typeof v === 'function') put(name, { fn: own(v) });
    if (v && (typeof v === 'function' || typeof v === 'object')) members(name, typeof v === 'function' ? own(v) : v);
  }
  const chains = new Map();
  for (const [name, c] of Object.entries(classes)) {
    const called = name === 'Player' ? 'me' : name, chain = [];
    for (let p = c.prototype; p && Object.hasOwn(p, 'constructor') && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      const from = Object.entries(classes).find(([, x]) => x.prototype === p)?.[0] ?? name;
      chain.push(from === 'Player' ? 'me' : from);
      for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (k !== 'constructor' && !all.has(`${called}.${k}`)) put(`${called}.${k}`, { fn: typeof d.value === 'function' ? own(d.value) : null, value: typeof d.value !== 'function', chain });
    }
    chains.set(called, chain);
  }
  return { all, chains };
}

export function build(language) {
  const { all, chains } = walk(language), lower = new Map([...all].map(([n, x]) => [n.toLowerCase(), x]).reverse());
  const calls = new Map([...all].filter(([, x]) => x.fn && (!x.chain || x.chain[0] === x.of && Object.hasOwn(language.classes[x.of === 'me' ? 'Player' : x.of].prototype, x.key))).map(([n, x]) => [n, x.fn]));
  const files = programs(), of = keyFrom(...files.map(f => fs.readFileSync(f)));
  // Names alone are kept: which text belongs to which call follows from the same files.
  const things = keptOf('handed', { of }) ?? keep('handed', [...handedOut(calls, files, [...chains.keys(), 'Player'])], { of });
  const twins = new Map();
  for (const [n, x] of all) if (x.fn) twins.set(x.fn, [...(twins.get(x.fn) || []), n]);
  const told = [...API].filter(a => !a.dynamic), says = (a, re) => re.test(`${a.sig}\n${a.returns}\n${a.summary}`);
  const listed = name => commandEntry(API, name) ?? null;

  // The entry that tells of a live call: under its own name, under the class it inherits it from, under another name of the
  // same function, or the entry of its family that speaks of it. A group's method that each member has is told of there.
  function entryOf(x) {
    const names = [x.name, ...(x.chain || []).map(c => `${c}.${x.key}`), ...(twins.get(x.fn) || [])];
    for (const n of names) { const a = listed(n); if (a && (a.name === n || callsOf(a).includes(n) || a.contract?.methods.includes(n))) return a; }
    const root = x.name.split('.')[0], call = new RegExp(`\\b${x.key}\\(`), full = new RegExp(`\\b${x.name.replace(/\W/g, '\\$&')}\\b`);
    const kin = told.filter(a => [root, ...(x.chain || [])].includes(a.name.split('.')[0]));
    const near = told.find(a => says(a, full)) ?? kin.find(a => says(a, call));
    if (near) return near;
    if (x.of === 'Group' && all.has('Ped.' + x.key)) return entryOf(all.get('Ped.' + x.key));
    for (const top of [x.of, ...(x.chain || [])]) for (let up = top; up; up = up.split('.').slice(0, -1).join('.')) { const a = told.find(t => t.name === up); if (a) return a; }
    return null;
  }
  const answer = x => {
    const entry = entryOf(x), owner = x.chain?.find(c => c !== x.of && Object.hasOwn(language.classes[c === 'me' ? 'Player' : c].prototype, x.key) && !Object.hasOwn(language.classes[x.of === 'me' ? 'Player' : x.of].prototype, x.key));
    const on = x.chain ? (x.of === 'me' ? 'me' : x.of.toLowerCase()) : x.of;
    return { name: x.name, sig: `${on ? on + '.' : ''}${x.key}${x.value ? '' : `(${paramsOf(x.fn)})`}`, entry, how: owner ? `it comes from ${owner}` : null, short: shortly(x.fn) };
  };
  // Of the calls that give it, the one that was meant (timeline.seek: timeline.start), else the nearest one with a text.
  const fromThing = (t, m, root) => ({ name: `${t.kind ?? t.from[0]}.${m.name}`, sig: m.sig, entry: listed(t.from.find(f => root && f.toLowerCase().split('.').includes(root)) ?? t.from.find(listed) ?? t.from[0]) ?? listed(t.kind ?? ''), how: `a method of what ${t.from.slice(0, 4).join(', ')} give${t.from.length > 1 ? '' : 's'}`, handed: true });
  const suits = (t, root) => t.kind?.toLowerCase() === root || t.from.some(f => f.toLowerCase() === root || f.toLowerCase().split('.').includes(root));

  function find(asked) {
    const name = String(asked).trim().replace(/^(?:return |await )+/, '').replace(/\([^()]*\)/g, '').replace(/\(.*$/, '').replace(/^globals\.|\.prototype(?=\.)/g, '');
    if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(name)) return null;
    const said = name.toLowerCase(), hit = all.get(name) ?? lower.get(said.replace(/^player\./, 'me.'));  // me.goto and me.goTo are two calls
    if (hit) return answer(hit);
    if (Object.hasOwn(GLOBALS, name)) { const x = all.get(GLOBALS[name]); return x ? { ...answer(x), how: `${name} is ${GLOBALS[name]} here` } : { name, sig: name, entry: listed(GLOBALS[name]), how: `${name} is ${GLOBALS[name]} here` }; }
    const cut = said.lastIndexOf('.'), root = said.slice(0, Math.max(cut, 0)), key = said.slice(cut + 1);
    if (!root) return null;
    const got = (list = things) => { for (const t of list) { const m = t.methods.find(m => m.name.toLowerCase() === key); if (m) return fromThing(t, m, root); } return null; };
    const own = got(things.filter(t => suits(t, root)));
    if (own) return own;
    // Another word for a call that is there works in a script, so it is an answer here.
    const place = THINGS.find(c => c.toLowerCase() === root) ?? (root === 'player' ? 'me' : Object.keys(language.globals).find(g => g.toLowerCase() === root));
    if (place) {
      const is = c => (c === 'me' ? 'Player' : c), names = [...all.values()].filter(x => x.of === place).map(x => x.key);
      const to = hereCalled((chains.get(place) ?? [place]).map(is), name.slice(cut + 1), names), x = to && (all.get(to) ?? all.get(`${place}.${to}`));
      return x ? { ...answer(x), how: `${name} is ${x.name} here` } : null;
    }
    // Any other word before the dot is a script's own name for a thing.
    if (root.includes('.')) return null;
    for (const c of THINGS) { const x = lower.get(`${c.toLowerCase()}.${key}`); if (x) return answer(x); }
    return got();
  }
  // A method's name alone (resetAlpha): everything that has it.
  const having = key => {
    const low = String(key).toLowerCase(), out = [], had = new Set();
    for (const x of all.values()) if (x.key.toLowerCase() === low && x.of && !(x.chain && x.chain[0] === x.of && had.has(x.fn)) && !had.has(x.fn)) { had.add(x.fn); out.push(answer(x)); }
    for (const t of things) for (const m of t.methods) if (m.name.toLowerCase() === low) out.push(fromThing(t, m));
    return out;
  };
  const names = [...all.keys(), ...things.flatMap(t => t.methods.flatMap(m => [...(t.kind ? [`${t.kind}.${m.name}`] : []), ...t.from.map(f => `${f}.${m.name}`)]))];
  return { find, having, names: [...new Set(names)], things, of: root => [...new Set([...all.values()].filter(x => x.of.toLowerCase() === String(root).toLowerCase() && !x.key.startsWith('_') && x.key !== 'toJSON').map(x => x.key))] };
}
// What a call that is only a line does, as it stands in the program: the truth about one nobody wrote a text for.
function shortly(fn) {
  const text = fn ? Function.prototype.toString.call(fn).replace(/\s+/g, ' ') : '';
  const body = /(?:=>|\)) ?\{ ?(.*?) ?\}$/.exec(text)?.[1] ?? /=> ?(.*)$/.exec(text)?.[1] ?? '';
  return body && body.length <= 140 && !/native code/.test(body) ? body : null;
}

let made = null;
export async function callables(engine) {
  if (engine?.language) return (engine.callables ??= build(engine.language()));
  // Without a language of its own at hand (a test, a tool): the one every script gets.
  return await (made ??= import('./engine.mjs').then(({ Engine }) => build(new Engine().language())));
}
