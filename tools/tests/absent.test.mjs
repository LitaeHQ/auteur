// Things the game does not have: said so, with the nearest that it has, and that one exists.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { find, orient } from '../../mcp/lang/assist.mjs';
import { THE_ABSENT, absent } from '../../mcp/knowledge/absent.mjs';
import { cannot } from '../../mcp/knowledge/cannot.mjs';
import { closed } from '../check/check-plain-goals.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // no setup is saved there: the user's own notes would answer too
before(() => K.ready());

test('everything named as the nearest is in the game\'s own lists', () => {
  const lists = Object.fromEntries(['vehicle', 'weapon', 'ped', 'object'].map(k => [k, new Set(K.all(k).flatMap(r => [r.id, r.model, r.name]).filter(Boolean).map(n => String(n).toLowerCase()))]));
  for (const t of THE_ABSENT) for (const n of t.near) if (t.kind !== 'clothing') assert.ok(lists[t.kind].has(n.toLowerCase()), `${t.kind} ${n}`);
});

test('what is called absent has no record of that name', () => {
  for (const [kind, said] of [['vehicle', 'lamborghini'], ['vehicle', 'oppressor'], ['vehicle', 'submarine'], ['weapon', 'katana'], ['weapon', 'flamethrower'], ['ped', 'penguin'], ['ped', 'dinosaur'], ['clothing', 'raincoat'], ['clothing', 'kimono']]) {
    assert.ok(absent(said), said);
    assert.equal(K.search(said, { kinds: [kind], limit: 1 }).filter(h => !h.partial).length, 0, said);
  }
});

test('the nearest is named first and the calls are those for it', async () => {
  const car = await orient(closed, 'spawn a lamborghini'), coat = await orient(closed, 'put lucia in a yellow raincoat');
  assert.match(car, /no "lamborghini"\. Nearest, ready to use: spawn\.vehicle\("tempesta"\)/);
  assert.match(coat, /no "raincoat".*wardrobe\.find\("windbreaker"\)/); assert.match(coat, /best first[^\n]*\n\s+await wardrobe\.wear\(/);
  assert.match(await orient(closed, 'a baby manatee in the pool'), /spawn\.ped\("crm_manatee_florida_m_00"\)/);
  assert.match(await find(closed, { query: 'katana' }), /^The game has no "katana"\. Nearest, ready to use: me\.give\("Machete"\)/);
});

test('words that only sound like one of them are left alone', () => {
  for (const ask of ['dodge the bullets', 'take a bow', 'the skyline at sunset', 'a t-shirt with a dragon', 'a sea lion statue', 'se llama Churro', 'a poster of a lion', 'make the sirens sound like ice cream van music', 'mustang', 'spawn a tank', 'a hammerhead shark']) assert.equal(absent(ask), null, ask);
});

test('what is possible is not refused, and what is not is', () => {
  for (const ask of ['what happens if i dont answer the phone', 'theres a dog by the gas station can he be my dog now', 'make a short movie of me and save it so i can send it to my mates', "make jason's beard grow out", 'when someone calls my phone pause the game', 'take me to vice city']) assert.equal(cannot(ask), null, ask);
  for (const ask of ['make me taller', 'record the last 30 seconds that was amazing', 'make the game smell like the ocean', 'let Jason visit the map from GTA V', 'can you phone my real mum']) assert.ok(cannot(ask), ask);
});
