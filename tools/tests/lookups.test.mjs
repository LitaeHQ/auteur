// What help says at once, so that nobody has to look it up again, and how the check with fresh agents counts.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { find, orient } from '../../mcp/lang/assist.mjs';
import { ruleOf } from '../../mcp/knowledge/everyday.mjs';
import { triggerText } from '../../mcp/knowledge/triggers.mjs';
import { WAYS, waysFor } from '../../mcp/knowledge/ways.mjs';
import { Natives } from '../../mcp/natives.mjs';
import { closed } from '../check/check-plain-goals.mjs';
import { score, shownAfter } from '../check/check-lookups.mjs';
import { ROUNDS } from '../check/lookup-requests.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // no setup is saved there: the user's own notes would answer too
before(() => K.ready());

test('every accepted answer in the lists is a call that exists', () => {
  for (const [ask, want] of Object.values(ROUNDS).flat()) assert.doesNotThrow(() => score(want, 'CALLS: help'), ask);
});

test('an answer is right with every step, in order, and when nothing possible is refused', () => {
  assert.ok(score('spawn.vehicle > Ped.drive', 'CALLS: spawn.vehicle, Ped.drive').ok);
  assert.ok(!score('spawn.vehicle > Ped.drive', 'CALLS: Ped.drive, spawn.vehicle').ok);
  assert.ok(score('spawn.vehicle + Ped.drive', 'CALLS: Ped.drive, spawn.vehicle').ok);
  assert.ok(!score('spawn.vehicle', 'CALLS: spawn.ped').ok);
  assert.ok(score('!', 'CAN\'T: there is no such thing').ok);
  assert.ok(!score('!', 'CALLS: spawn.ped').ok);
  assert.ok(!score('spawn.vehicle', 'CAN\'T: no').ok);
});

test('the check knows after how many lookups the calls had been shown', async () => {
  const goal = 'give me a pistol', answer = await orient(closed, goal);
  assert.equal(shownAfter('me.give', [{ tool: 'help', input: { goal }, answer }]), 1);
});

test('"every time X, do Y" is read as a rule and answered with the whole pattern', () => {
  const r = ruleOf('every time i crash, play a sad trombone');
  assert.match(r.when, /crash/); assert.match(r.then, /trombone/);
  assert.match(triggerText(r.when, r.then), /game\.(when|every)/);
  assert.equal(ruleOf('give me a pistol'), null);
});

test('several names, or several things, are answered in one lookup', async () => {
  const two = await orient(closed, 'Ped.follow, sound.play');
  assert.match(two, /^ped\.follow\(/m); assert.match(two, /^sound\.play\(/m); assert.doesNotMatch(two, /best first/);
  const guessed = await orient(closed, 'cam.follow, me.heal');
  assert.match(guessed, /There is no cam\.follow\. Closest: .*cam has: /); assert.match(guessed, /^me\.heal\(/m);
  const things = await find(closed, { query: 'flamingo; pistol' });
  assert.match(things, /^"flamingo":$/m); assert.match(things, /^"pistol":$/m); assert.match(things, /me\.give/);
});

test('a guess is called a guess, and every call is named with it', async () => {
  const text = await orient(closed, 'zorp the quibble');
  for (const call of ['me.{', 'wardrobe.{', 'game.{']) assert.ok(text.includes(call), call);
  assert.match(await orient(closed, '天空'), /in English|reads English/);
  assert.doesNotMatch(await orient(closed, 'give me a pistol'), /All calls by name/);
});

const natives = new Natives(), skip = !natives.load() && 'no native catalogue in this checkout';
test('what has no call of its own is said, and a native named for it exists', { skip }, () => {
  const gone = new Set(['DISPLAY_HUD', 'DISPLAY_RADAR', 'HIDE_HUD_AND_RADAR_THIS_FRAME']);  // named to say that this build lacks them
  assert.equal(waysFor('hide the minimap').length, 1);
  for (const w of WAYS) for (const n of w.say.match(/\b_?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) || []) assert.equal(natives.byName.has(n) || natives.byName.has(n.replace(/^_/, '')), !gone.has(n), `${w.name}: ${n}`);
});
