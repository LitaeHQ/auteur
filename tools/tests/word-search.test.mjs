import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WordSearch } from '../../mcp/word_search.mjs';
import { NATIVE_WORDS } from '../../mcp/native_words.mjs';
import { Natives } from '../../mcp/natives.mjs';
import { saidWords, classNamed, notSold } from '../../mcp/knowledge/clothing_classes.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { NATIVES, CLOTHES, NOT_SOLD } from './plain-words.mjs';

const db = new Natives(); db.load(1794606036);
const facts = fs.existsSync(new URL('../../mcp/knowledge/data/facts.json', import.meta.url));
const host = new LanguageHost(), run = async code => { const r = await host.run(code, { timeoutMs: 100000 }); assert.ok(r.ok, r.error); return r; };

test('plain queries find the native that is meant among the first five', { skip: !db.list.length }, () => {
  assert.ok(NATIVES.length >= 60);
  const lost = NATIVES.filter(([q, want]) => !db.look(q, { limit: 5 }).some(h => [h.item.name, ...(h.item.also || [])].some(n => want.test(n)))).map(([q]) => q);
  assert.deepEqual(lost, []);
});

test('an exact name comes first, however it is written', { skip: !db.list.length }, () => {
  const step = Math.floor(db.list.length / 400), wrong = [];
  for (let i = 0; i < db.list.length; i += step) { const n = db.list[i]; if (n.name && !/^(0x|_0x)/.test(n.name) && db.look(n.name, { limit: 1 })[0]?.item.name !== n.name) wrong.push(n.name); }
  assert.deepEqual(wrong, []);
  assert.equal(db.look('setEntityHeading', { limit: 1 })[0].item.name, 'SET_ENTITY_HEADING');
});

test('what fits only in part comes after what fits, and says what it lacks', { skip: !db.list.length }, () => {
  const hits = db.look('entity heading zzgrumble', { limit: 5 });
  assert.ok(hits.length && hits.every(h => h.missing.includes('zzgrumble')));
  assert.deepEqual(db.index().unknown('entity heading zzgrumble'), ['zzgrumble']);
  const all = db.look('vehicle door', { limit: 40 }), first = all.findIndex(h => h.missing.length);
  assert.equal(all[0].missing.length, 0);
  if (first >= 0) assert.ok(all.slice(first).every(h => h.missing.length));
  assert.equal(db.search('entity heading zzgrumble', 5).length, 0);
});

test('a search takes a few milliseconds', { skip: !db.list.length }, () => {
  db.look('warm up');
  const t = process.cpuUsage(); for (const [q] of NATIVES) db.look(q, { limit: 15 });
  const used = process.cpuUsage(t);  // the processor's time: the clock also counts what else the computer does
  assert.ok((used.user + used.system) / 1000 / NATIVES.length < 15);  // about 1 ms here; the old one took 16
});

test('there are enough everyday words, and each clothing word means something', () => {
  const words = new Set(); const walk = v => { if (typeof v === 'string') v.split(/[;,]/).forEach(w => w.trim() && words.add(w.trim())); else Object.values(v).forEach(walk); };
  walk(NATIVE_WORDS);
  assert.ok(words.size >= 150, String(words.size));
  const said = saidWords();
  assert.ok(said.length >= 80);
  assert.deepEqual(said.filter(w => !classNamed(w)), []);
  assert.deepEqual(['tie-dye shirt', 'tied bandana', 'shirt'].filter(notSold), []);
  assert.equal(notSold('red bow tie').worn, 'bow tie');
});

test('plain words find the clothes that are meant', { skip: !facts }, async () => {
  const r = await run(`const o = {}; for (const q of ${JSON.stringify(CLOTHES.map(c => c[0]))}) o[q] = (await wardrobe.find(q, { limit: 3 })).map(x => [x.class, x.type, x.name, x.missing ?? null]); return o`);
  assert.deepEqual(CLOTHES.filter(([q, want]) => !r.value[q].length || r.value[q].some(x => x[3] || !x.slice(0, 3).some(t => want.test(t)))).map(([q]) => q), []);
});

test('what no shop sells is said, with the nearest and who wears one', { skip: !facts }, async () => {
  for (const q of NOT_SOLD) {
    const r = await run(`const f = await wardrobe.find(${JSON.stringify(q)}, { limit: 3 }); return [f.matched, f.map(x => x.missing)]`);
    assert.equal(r.value[0], 0); assert.ok(r.value[1].length && r.value[1].every(m => m.length), q);
    assert.ok(r.logs.some(l => /sell no/.test(l) && /spawn\.ped/.test(l)), q);
  }
});

test('native.find takes its limit both ways and names a word nobody knows', { skip: !db.list.length }, async () => {
  const r = await run('return [native.find("vehicle door", { limit: 3 }).length, native.find("vehicle door", 3).length, native.find("vehicle zzgrumble", 2)]');
  assert.deepEqual(r.value.slice(0, 2), [3, 3]);
  assert.deepEqual(r.value[2][0].missing, ['zzgrumble']);
  assert.ok(r.logs.some(l => l.includes('"zzgrumble"')));
});

test('the search itself: plural, partial words, and nothing for nothing', () => {
  const w = new WordSearch([{ name: 'OPEN_VEHICLE_DOOR' }, { name: 'CLOSE_GATES' }], {});
  const names = q => w.search(q, { partial: true }).map(h => h.item.name);
  assert.deepEqual(names('vehicles doors'), ['OPEN_VEHICLE_DOOR']);
  assert.deepEqual(names('gate'), ['CLOSE_GATES']);
  assert.deepEqual(names(''), []); assert.deepEqual(names('zzgrumble'), []);
});
