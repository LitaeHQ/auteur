// Every method a script can call is found by its name: the namespaces, what a thing inherits, the shorter ways, the other words
// for a call, and the methods of what a call gives back. The test walks the language by itself; nothing here is a list of calls.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as K from '../../mcp/knowledge/index.mjs';
import { ideas } from '../../mcp/knowledge/everyday.mjs';
import { recipeOf } from '../../mcp/knowledge/index.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { find, orient } from '../../mcp/lang/assist.mjs';
import { build, callables } from '../../mcp/lang/callables.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { handedOut } from '../../mcp/lang/handed.mjs';
import { closed } from '../check/check-plain-goals.mjs';
import { unknownOf, witness } from '../check/check-callables.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // no setup is saved there: the user's own notes would answer too
const engine = new Engine(), language = engine.language();
let list;
before(async () => { await K.ready(); list = await callables(engine); });
const ask = name => orient({ ...closed, language: () => language, callables: list }, name);

// What a script can write before "(": Entity.pos, me.setPos, world.blips.add.
function callable() {
  const out = new Set(), been = new Set();
  const into = (name, v, deep) => {
    if (!v || been.has(v) || deep > 4) return;
    been.add(v);
    for (const k of Object.keys(v)) { const x = v[k]; if (typeof x === 'function') out.add(`${name}.${k}`); if (x && (typeof x === 'object' || typeof x === 'function') && !Array.isArray(x)) into(`${name}.${k}`, x, deep + 1); }
  };
  for (const [name, v] of Object.entries(language.globals)) { if (name === 'me') continue; if (typeof v === 'function') out.add(name); if (name !== 'native') into(name, v, 0); }
  for (const [name, c] of Object.entries(language.classes)) for (let p = c.prototype; p && Object.hasOwn(p, 'constructor') && p !== Object.prototype; p = Object.getPrototypeOf(p))
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (k !== 'constructor' && typeof d.value === 'function') out.add(`${name === 'Player' ? 'me' : name}.${k}`);
  return [...out];
}

test('help finds every call of the language by its name', async () => {
  const names = callable(), lost = [];
  assert.ok(names.length > 1500, String(names.length));
  for (const n of names) {
    const said = await ask(n), first = said.split('\n')[0];
    if (/^There is no |^Now: /.test(said) || !new RegExp(`\\b${n.split('.').at(-1).replace(/\$/g, '\\$')}\\b`).test(said)) lost.push(`${n}: ${first.slice(0, 80)}`);
  }
  assert.deepEqual(lost, []);
});
test('and every method of what a call gives back', async () => {
  const lost = [];
  for (const t of list.things) for (const m of t.methods) for (const from of [...(t.kind ? [t.kind] : []), ...t.from]) if (!(await ask(`${from}.${m.name}`)).startsWith(m.sig.split('(')[0] + '(') && !(await ask(`${from}.${m.name}`)).includes(`${m.name}(`)) lost.push(`${from}.${m.name}`);
  assert.deepEqual(lost, []);
  for (const n of ['timeline.start.seek', 'cam.orbit.stop', 'anim.compose.unload', 'AnimScene.bind', 'Venue.fill', 'intent.journal.entries', 'spatial.axes.toWorld']) assert.ok(list.find(n)?.handed, n);
});
test('what calls really give back at run time is in the list', async () => {
  const seen = witness(engine);
  try {
    const r = await engine.run('const j = intent.journal("x"); return j.entries().length', { timeoutMs: 20000 });
    assert.ok(r.ok, r.error);
  } finally { delete engine.gave; }
  assert.ok(seen.size, 'nothing was seen');
  assert.deepEqual(unknownOf(seen, list), []);
  assert.deepEqual(unknownOf(new Map([['timeline.start', new Set(['rewind'])]]), list), ['timeline.start gives rewind()']);
});
test('a call that lands today is found without a word written for it', () => {
  class Kite { constructor() { this.up = true; } land(speed = 1) { return speed; } }
  const more = { ...language, globals: { ...language.globals, kites: { unfurl(where, { high = 3 } = {}) { return [where, high]; } } }, classes: { ...language.classes, Kite } }, now = build(more);
  assert.equal(now.find('kites.unfurl').sig, 'kites.unfurl(where, { high = 3 } = {})');
  assert.equal(now.find('Kite.land').sig, 'kite.land(speed = 1)');
  assert.equal(list.find('kites.unfurl'), null);
});
test('what a program hands out is read through helpers, variables, parameters and other calls', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-handed-')), 'x.mjs');
  const text = `
    const wrap = x => Object.assign(x, { extra() { return 1; } });
    function handle(id) { const h = { id, stop: async () => 1, go(n = 2) { return n; } }; h.late = () => 3; return h; }
    class Thing { constructor() { this.a = 1; } turn(by) { return by; } get size() { return 1; } }
    const said = async f => await f();
    const calls = {
      one: async () => { const r = handle(1); return wrap(r); },
      two: async () => await said(async () => { return [1, 2].map(n => new Thing(n)); }),
      three(x) { const { stop } = x; return { stop, plain: [1].map(k => ({ k })) }; },
      four: async () => ({ inner: (await globals.one()).id, text: 'return { fake() {} }' }),
      five: () => globals.one().then(r => r),
    };`;
  fs.writeFileSync(file, text);
  const calls = new Function('globals', text + '\nreturn calls;')({}), got = handedOut(new Map(Object.entries(calls)), [file]);
  const of = name => got.filter(t => t.from.includes(name)).flatMap(t => t.methods.map(m => m.sig)).sort();
  assert.deepEqual(of('one'), ['extra()', 'go(n = 2)', 'late()', 'stop()']);
  assert.deepEqual(of('two'), ['turn(by)']);
  assert.deepEqual(of('three'), []);  // what somebody else put in cannot be known
  assert.deepEqual(of('four'), []);
  assert.deepEqual(of('five'), of('one'));
  assert.deepEqual(got.unread, []);
  fs.rmSync(path.dirname(file), { recursive: true });
});
test('a shorter way, an inherited one, another word and a script\'s own name lead to the entry that tells of it', async () => {
  for (const [name, entry] of [['Entity.scale', 'Entity.appearance'], ['chair.scale', 'Entity.appearance'], ['me.setPos', 'Entity'], ['Vehicle.pos', 'Entity'], ['Entity.teleport', 'Entity'], ['wait', 'sleep'], ['getaway.paint', 'Vehicle.paint'], ['Group.mood', 'Ped.mood'], ['timeline.seek', 'timeline']])
    assert.equal(list.find(name)?.entry?.name.split(' ')[0], API.find(a => a.name === entry)?.name ?? entry, name);
  assert.match(await ask('Entity.scale'), /^entity\.scale\(n\).*Entity\.appearance/);
  assert.match(await find(closed, { query: 'Entity.scale' }), /^entity\.scale\(n\)/);
  assert.match(await ask('Entity.scale, chair.zorp, me.heal'), /There is no chair\.zorp\.[\s\S]*^me\.heal\(/m);
  assert.match(await ask('cam.follow'), /^There is no cam\.follow\./);
});
// Other things and other changes than the ones this was made with.
test('a thing with what it is to become asks for the change, not only for the thing', async () => {
  for (const [wish, call] of [['make a barrel tiny', 'Entity.appearance'], ['make a sofa twice as big', 'Entity.appearance'], ['make a ladder invisible', 'Entity.appearance'], ['make a bench smaller', 'Entity.appearance']]) {
    const w = recipeOf(wish);
    assert.ok(w?.calls.includes(call), `${wish}: ${w?.calls}`);
    const text = await find(closed, { query: wish });
    assert.ok(text.indexOf(call) >= 0 && (text.indexOf('[wiki]') < 0 || text.indexOf(call) < text.indexOf('[wiki]')), `${wish}: ${text.slice(0, 300)}`);
  }
  assert.match(recipeOf('make a ladder invisible').script, /visible: false/);
  assert.ok(!ideas('make a ladder').changes && !ideas('make a police car').changes && !ideas('make a car ramp').changes);
});
test('a word the script leaves out is said', () => {
  assert.match(recipeOf('make a wooden chair').unsure.join('\n'), /"wooden"/);
  assert.match(recipeOf('make a red chair').script, /\.color\("red"\)/);
  assert.deepEqual(recipeOf('spawn a chair').unsure, []);
});
