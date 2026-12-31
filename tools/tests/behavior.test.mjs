// How the game behaves by itself (mcp/knowledge/behavior.mjs): every fact stands once, names calls that exist, and comes along with help.
import assert from 'node:assert/strict';
import test from 'node:test';
import { API } from '../../mcp/lang/api.mjs';
import { facts, factsFor, factsOf, named, wrongCalls } from '../../mcp/knowledge/behavior.mjs';
import { FRESH, HELD_BACK, LAST, LOOKED_AT, WITHOUT } from '../../mcp/knowledge/behavior_asks.mjs';
import * as K from '../../mcp/knowledge/index.mjs';

test('each fact has a name of its own, is short enough to be read, and names calls that exist', () => {
  const all = facts();
  assert.equal(new Set(all.map(f => f.name)).size, all.length);
  assert.equal(new Set(all.map(f => f.say)).size, all.length);
  assert.deepEqual(wrongCalls(), []);
  for (const f of all) { assert.ok(f.name.length <= 60, f.name); assert.ok(f.say.length <= 620, f.name + ' is long: ' + f.say.length); }
  assert.ok(named([]).length <= 345, 'the line every answer ends with stays short');
});
test('help on one of its calls tells a fact too', () => {
  assert.ok(factsOf(API.find(a => a.name === 'world.explode')).some(f => f.calls[0] === 'Ped.calm'));
});
test('every request that was written down is about a fact there is', () => {
  const names = new Set(facts().map(f => f.name));
  for (const [q, name] of [...LOOKED_AT, ...HELD_BACK, ...FRESH, ...LAST]) assert.ok(names.has(name), `${q}: ${name}`);
});
test('the requests worked on get their fact in full, and requests that run into nothing get none', () => {
  const missed = [...LOOKED_AT, ...HELD_BACK, ...FRESH].filter(([q, name]) => !factsFor(q).some(f => f.name === name)).map(x => x[0]);
  assert.deepEqual(missed, []);
  assert.deepEqual(WITHOUT.filter(q => factsFor(q).length), []);
});
test('an answer holds the fact in full before the script, and names all others at its end', () => {
  const text = K.orient(LOOKED_AT[0][0]).text, f = facts().find(x => x.name === LOOKED_AT[0][1]);
  assert.ok(text.indexOf(f.say) >= 0 && text.indexOf(f.say) < text.search(/^(?:Script|Calls|Plan)/m));
  for (const o of facts()) if (o !== f && o.ways.length) assert.ok(text.includes(o.name), o.name);
});
