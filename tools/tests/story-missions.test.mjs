// The list of the story's missions as the wiki writes it, and finding one of them by words. The text here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chaptersOf, rankMissions, titleKey } from '../../mcp/knowledge/story_missions.mjs';

const page = `A list.

==Chapter 1: Low Tide==

===Ada===

Image
Mission
Description

Slack Water
Ada wants her boat back from the marina.

Paper Round
Bring the papers to the printer.

===Ben===

Image
Mission
Description

Night Shift
Repair the pump.

==Chapter 2: High Tide==

===Ada===

Ebb
The last boat leaves.

==Side Missions==

===Strangers===

====Cleo====

Image
Mission
Description

First Errand
Second Errand
Cleo has lost three bicycles all over the town and wants them back before the weekend.
====Dov====

Third Errand

==References==
Nothing`;
const list = [...chaptersOf(page).values()].map((m, i) => ({ ...m, order: i, objectives: [], text: m.about || '' }));
const best = (q, n = 1) => rankMissions(q, list).slice(0, n).map(r => r.m.title);

test('chapters, givers and what happens come from the headings', () => {
  assert.deepEqual(list.map(m => [m.title, m.chapter, m.giver]), [['Slack Water', 1, 'Ada'], ['Paper Round', 1, 'Ada'], ['Night Shift', 1, 'Ben'], ['Ebb', 2, 'Ada'], ['First Errand', null, 'Cleo'], ['Second Errand', null, 'Cleo'], ['Third Errand', null, 'Dov']]);
  assert.equal(list[0].chapterName, 'Low Tide'); assert.match(list[0].about, /marina/); assert.equal(list[4].about, null); assert.match(list[5].about, /three bicycles/);
});
test('a mission is found by its title, by what happens in it and by who gives it', () => {
  assert.deepEqual(best('slack water'), ['Slack Water']); assert.equal(titleKey('Slack Water (mission)'), titleKey('slack water'));
  assert.deepEqual(best('the mission with the boat', 2).sort(), ['Ebb', 'Slack Water']);
  assert.deepEqual(best('the one where I have to fix something'), ['Night Shift']);
  assert.deepEqual(best('the mission from Ben'), ['Night Shift']); assert.deepEqual(best('lost bicycles'), ['Second Errand']);
  assert.deepEqual(best('submarine'), []);
});
