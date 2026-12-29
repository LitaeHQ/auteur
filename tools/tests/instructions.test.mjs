// What an agent reads first has to survive a client that cuts it, and has to name every call that acts on the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE, ESSENTIALS, ROOM, essentials, instructions } from '../../mcp/instructions.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { AREAS, areaOf, callsOf, isCore } from '../../mcp/lang/areas.mjs';
import { areaCard, card, production, shortCard } from '../../mcp/lang/card.mjs';

test('the first part stands on its own where the shortest clients cut: how to work, how to find, and every area', () => {
  const text = instructions();
  assert.ok(text.startsWith(essentials()));
  assert.ok(ESSENTIALS <= 2000);
  assert.ok(essentials().length <= ESSENTIALS - ROOM, 'essentials are ' + essentials().length + ' characters');
  for (const word of ['help(', 'find(', 'native.call', 'verified', 'until', 'await', 'entity(']) assert.ok(essentials().includes(word), word);
  for (const [id] of AREAS) assert.ok(essentials().includes(`[${id}]`), id);
  // What a client that cut the text further on had never shown: the screen, sound and the game itself.
  for (const word of ['shot', 'cam', 'timeline', 'capture', 'sound', 'hud', 'game.weather', 'story', 'scripts']) assert.ok(essentials().includes(word), word);
});
test('what fits in four thousand characters holds the rules that cost sessions and the calls used most of every area', () => {
  const text = instructions(), core = text.slice(0, CORE - ROOM);  // the room of the first part pushes the rest back
  assert.ok(CORE <= 4000);  // a client was seen to cut at 4,061
  assert.ok(core.includes(shortCard()), 'the calls used most end at ' + (text.indexOf(shortCard()) + shortCard().length));
  for (const [id, title] of AREAS) assert.ok(core.includes(`${title} [${id}]: `), id);
  for (const word of ['Believe the answers', 'Never spawn a replacement', 'help() names every call']) assert.ok(core.includes(word), word);
  assert.ok(text.length <= 7000, 'instructions are ' + text.length + ' characters');
});
test('a call is named in the instructions only when the reference has it', () => {
  const have = new Set(API.flatMap(callsOf)), roots = new Set(API.map(a => a.name.split('.')[0]));
  for (const [, root, list] of shortCard().matchAll(/([A-Za-z]\w*)\.\{([^}]+)\}/g)) for (const m of list.split(' ')) assert.ok(have.has(`${root}.${m}`), `${root}.${m}`);
  for (const [, name, root] of essentials().matchAll(/(?<![\w".])((\w+)\.\w+)(?=[,;\s(])/g)) if (roots.has(root) && root !== 'until') assert.ok(have.has(name) || API.some(a => a.sig.includes(name + '(')), name);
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
