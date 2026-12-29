// help and find put the call that does it first, for goals in plain words over every area; the planning tools stand behind
// the calls that act on the game, and are still found by their own words. The goals were written before the ranking.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { HELD_BACK, LOOKED_AT, PLAIN } from '../../mcp/knowledge/plain_goals.mjs';
import { asksPlanning } from '../../mcp/knowledge/api_search.mjs';
import { orient } from '../../mcp/lang/assist.mjs';
import { isCore } from '../../mcp/lang/areas.mjs';
import { API } from '../../mcp/lang/api.mjs';
import { callsIn, closed, measure } from '../check/check-plain-goals.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // no setup is saved there: the user's own notes would answer too
before(() => K.ready());
const api = (q, limit = 5) => K.search(q, { kinds: 'api', limit, relax: true }).map(h => h.name);
const help = async q => callsIn(await orient(closed, q)).map(a => a.name);

test('at least sixty goals, a third of them held back', () => {
  assert.ok(PLAIN.length >= 60);
  assert.equal(HELD_BACK.length, Math.floor(PLAIN.length / 3));
  assert.equal(HELD_BACK.length + LOOKED_AT.length, PLAIN.length);
});
// The floors are what was reached on December 28, less one: without the knowledge base's data a few goals read otherwise.
for (const [title, goals, least] of [['looked at', LOOKED_AT, { help1: 34, help5: 40, find1: 29, find5: 37 }], ['held back', HELD_BACK, { help1: 15, help5: 18, find1: 17, find5: 20 }]])
  test(`the expected call is first or in the first five: ${title}`, async () => {
    const r = await measure(goals);
    for (const k of Object.keys(least)) assert.ok(r[k] >= least[k], `${k} ${r[k]} of ${r.goals}, at least ${least[k]}; missed: ${r.misses.filter(m => m.at < 0 || m.at > 4).map(m => m.goal).join('; ')}`);
  });
test('a planning tool that shares a word stands behind the calls that act on the game', async () => {
  for (const goal of ['quality profile', 'graphics quality', 'camera profile', 'make the plane do a barrel roll']) {
    assert.equal(asksPlanning(goal), false, goal);
    assert.ok(isCore(api(goal)[0]), goal + ': find gives ' + api(goal));
    if (goal !== 'graphics quality') assert.ok(isCore((await help(goal))[0]), goal + ': help gives ' + await help(goal));
  }
  // That one is the launcher's: help answers it from the saved setup, and names no planning tool either.
  assert.match(await orient(closed, 'graphics quality'), /setup\.(save|note)/);
});
test('planning tools are found by their exact name, by their family and by their own words', async () => {
  for (const [q, want] of [['photometry.profile', 'photometry.profile'], ['four bar linkage', 'fourBar.plan'], ['stereo depth map', 'stereoPlate.solve'], ['light falloff in lux', 'photometry.lux'], ['dolly zoom', 'dollyZoom.solve']])
    assert.ok(api(q).slice(0, 2).includes(want), q + ': ' + api(q));
  const text = await orient(closed, 'fold a box from a flat panel');  // asks for no planning: named beside the calls
  assert.match(text, /Offline planning tools with these words \[no game needed\]: .*foldNet/);
  assert.ok(api('fold a box from a flat panel', 12).some(n => n.startsWith('foldNet.')));
  for (const a of API) if (!isCore(a.name) && !a.dynamic) assert.equal(api(a.name)[0], a.name);
});
test('an answer says which calls need no game', async () => {
  assert.match(await orient(closed, 'four bar linkage'), /fourBar\.plan.*\[no game needed\]/);
  assert.match(await orient(closed, 'photometry.profile'), /\[no game needed\]/);
  assert.doesNotMatch(await orient(closed, 'me.goto'), /\[no game needed\]/);
});
