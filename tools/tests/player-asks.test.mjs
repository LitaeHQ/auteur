// Requests the way players type them find the call that does it (mcp/knowledge/player_asks.mjs, half of it held back while the
// ranking was made), what the game cannot do is said, and every call is found by its own words, also one that landed today.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { ASKS } from '../../mcp/knowledge/asks.mjs';
import { rankApi } from '../../mcp/knowledge/api_search.mjs';
import { cannot, limitNames } from '../../mcp/knowledge/cannot.mjs';
import { ASKED, HELD, LOOKED } from '../../mcp/knowledge/player_asks.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { isCore } from '../../mcp/lang/areas.mjs';
import { orient } from '../../mcp/lang/assist.mjs';
import { callsIn, closed } from '../check/check-plain-goals.mjs';
import { MORE } from '../check/more-player-asks.mjs';
import { measureAsks } from '../check/check-player-asks.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // no setup is saved there: the user's own notes would answer too
before(() => K.ready());
const help = async q => callsIn(await orient(closed, q)).map(a => a.name);

test('three hundred requests, about half of them held back', () => {
  assert.equal(ASKED.length, 300);
  assert.equal(LOOKED.length + HELD.length, ASKED.length);
  assert.ok(HELD.length >= 140);
});
// Texting and calling on the phone in the game became possible on December 31: six requests that were to be refused now name the call.
// The floors are a little under what was reached on December 28: without the knowledge base's data a few read otherwise.
for (const [title, asks, least] of [['looked at', LOOKED, { first: 134, three: 142, five: 143, ordered: 11, saidNo: 7 }], ['held back', HELD, { first: 132, three: 145, five: 146, ordered: 9, saidNo: 8 }], ['written later', MORE, { first: 395, three: 478, five: 492, ordered: 14, saidNo: 28 }]])
  test(`the right call is among the first: ${title}`, async () => {
    const r = await measureAsks(asks);
    for (const k of Object.keys(least)) assert.ok(r[k] >= least[k], `${k} ${r[k]} of ${r.asks}, at least ${least[k]}`);
    assert.equal(r.wrongNo, 0, 'what can be done is not called impossible');
  });
// About 15 ms on an idle computer. The processor time of sixty, after the first answers have read the files: with other tests side by side the clock also counts the wait for a processor.
test('an answer is quick', async () => {
  for (const [ask] of LOOKED.slice(0, 20)) await orient(closed, ask);
  const from = process.cpuUsage();
  for (const [ask] of LOOKED.slice(20, 80)) await orient(closed, ask);
  const used = process.cpuUsage(from), each = (used.user + used.system) / 60000;
  assert.ok(each < 50, `${each.toFixed(0)} ms for one answer`);
});
test('a request of several steps gets their calls in the order they are needed', async () => {
  const calls = await help('a red car drives up, a man gets out and waves, film it');
  const at = ['spawn.vehicle', 'spawn.ped', 'Ped.getIn', 'anim.perform', 'capture.clip'].map(n => calls.indexOf(n));
  assert.ok(at.every(i => i >= 0 && i < 7), calls.join(', '));
  assert.ok(at[0] < at[2] && at[1] < at[2] && at[2] < at[3] && at[3] < at[4], calls.join(', '));
});
test('what the game cannot do is said, with what comes near', async () => {
  for (const ask of ['play gta online with my friends', 'make the car twice as big', 'run the game at double speed', 'max out my driving skill']) {
    const text = await orient(closed, ask);
    assert.match(text, /^Not possible: .+\nWhat comes near: /m, ask);
    assert.ok(cannot(ask).near.some(n => callsIn(text).some(a => a.name === n)), ask);
  }
  // Close to a limit, and possible.
  for (const ask of ['make the statue twice as big', 'a huge crowd', 'what time is it', 'give him a microphone', 'spawn a big truck', 'play the game music', 'how many people can i spawn'])
    assert.equal(cannot(ask), null, ask);
  assert.equal(new Set(limitNames).size, limitNames.length);
});
// A call lands with its tags and its text, before anybody writes in asks.mjs how it is asked for. When this fails for yours:
// give it tags that say what it does ("lock the door"), not only what it is about ("door"), and a first sentence in plain words.
test('every call is found by its own tags and by the first sentence of its text', () => {
  const lost = [];
  for (const a of API) {
    if (a.dynamic) continue;
    const place = q => { const i = rankApi(q, { limit: API.length, min: 0 }).findIndex(x => x.a === a); return i < 0 ? Infinity : i + 1; };
    const first = /^[\s\S]*?(?:[.:;(](?=\s|$)|$)/.exec(a.summary)[0].slice(0, 160), tags = place(a.tags.join(' '));
    // The planning tools are many and alike: they stand behind the others and are found among their own kind.
    if (isCore(a.name)) { if (tags > 8) lost.push(`${a.name}: number ${tags} for its tags "${a.tags.join(', ')}"`); if (place(first) > 10) lost.push(`${a.name}: number ${place(first)} for "${first}"`); }
    else if (tags > 12) lost.push(`${a.name}: number ${tags} for its tags "${a.tags.join(', ')}"`);
  }
  assert.deepEqual(lost, [], 'these calls are not found by what they say of themselves');
});
test('every way of asking in asks.mjs belongs to a call of the reference', () => {
  assert.deepEqual(Object.keys(ASKS).filter(k => !API.some(a => a.name === k)), []);
});
