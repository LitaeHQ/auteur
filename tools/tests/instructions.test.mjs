// What an agent reads first has to survive a client that cuts it, and has to name every call that acts on the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { essentials, instructions } from '../../mcp/instructions.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { AREAS, areaOf, callsOf, isCore } from '../../mcp/lang/areas.mjs';
import { areaCard, card, production } from '../../mcp/lang/card.mjs';

test('the essentials come first and fit in what the shortest clients keep', () => {
  const text = instructions();
  assert.ok(text.startsWith(essentials()));
  assert.ok(essentials().length <= 2000, 'essentials are ' + essentials().length + ' characters');
  assert.ok(text.length <= 12000, 'instructions are ' + text.length + ' characters');
  for (const word of ['help(', 'find(', 'native.call', 'verified', 'until']) assert.ok(essentials().includes(word), word);
});
test('every call that acts on the game is on the card, and the planning tools are one help away', () => {
  const text = card();
  for (const a of API.filter(x => isCore(x.name) && !x.dynamic)) for (const call of callsOf(a)) {
    const [root, ...rest] = call.split('.');
    assert.ok(text.includes(root) && (!rest.length || text.includes(rest.join('.'))), call);
  }
  const planned = production();
  for (const a of API) if (!isCore(a.name) && !a.dynamic) assert.ok(planned.includes('  ' + a.name.split('.')[0] + ' ('), a.name);
});
test('an area lists its calls with a line each; an unknown word is no area', () => {
  for (const [id] of AREAS) assert.ok(areaCard(id)?.split('\n').length > 2, id);
  assert.match(areaCard('law'), /law\.setWanted/);
  assert.equal(areaCard('nonexistentword'), null);
  assert.equal(areaOf('keyArt.plan'), 'production');
});
