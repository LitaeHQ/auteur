// The list of what the language can set stays whole: every option of every changing call has one class, and every setting
// the game says back has a row that measures it. Whether those rows passed is the record's business, not this test's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DECISIONS } from '../setter-classes.mjs';

const AUDIT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audit-setters.mjs');
const list = (...more) => { const r = spawnSync(process.execPath, [AUDIT, '--list', ...more], { encoding: 'utf8', windowsHide: true }); return { code: r.status, text: r.stdout + r.stderr }; };
const lines = DECISIONS.trim().split('\n');

// An audit takes two seconds, so there are two: of the list as it is, and of one with every mistake below in it.
const real = list(), without = lines.findIndex(l => l.startsWith('story.holdSaves | G')), action = lines.findIndex((l, i) => i !== without && / \| A \$ : /.test(l));
const TAKEN = [[' +visible', ''], ['+freeze +resistKnockdown', '+freeze'], ['Ped.strip | G $ categories', 'Ped.strip | G $']];
let spoiled = lines.map((l, i) => (i === action ? l.replace(' | A $', ' | G $') : l)).filter((_, i) => i !== without).join('\n') + '\nEntity.noSuchCall | A $ : invented';
for (const [was, is] of TAKEN) spoiled = spoiled.replace(was, is);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-setters-'));
let wrong;
try { fs.writeFileSync(path.join(dir, 'classes.mjs'), `export const DECISIONS = ${JSON.stringify(spoiled)};\n`); wrong = list('--classes', path.join(dir, 'classes.mjs')); } finally { fs.rmSync(dir, { recursive: true, force: true }); }

test('the mistakes are really made, and a list with mistakes is refused', () => {
  assert.ok(without >= 0 && action >= 0); for (const [was] of TAKEN) assert.ok(DECISIONS.includes(was), was);
  assert.equal(wrong.code, 1, wrong.text);
});

test('every option of a changing call has a class, and every setting with a getter has a row', () => {
  assert.equal(real.code, 0, real.text);
});

test('an option without a class is named', () => assert.match(wrong.text, /no class: story\.holdSaves/));

test('a setting with a getter that nothing measures is named', () => {
  const call = lines[action].split(' | ')[0].split(' ')[0].replace('+', '');
  assert.ok(wrong.text.includes(`a setting with a getter and no row: ${call}`), wrong.text);
});

test('a call that does not exist is named', () => assert.match(wrong.text, /no call that changes something: Entity\.noSuchCall/));

test('an option that a call takes by its own list of fields, and no signature tells, is named when it has no class', () => assert.match(wrong.text, /no class: Assembly\.set visible/));

test('the classes add up to the number of units: none is counted twice', () => {
  const n = /(\d+) units: (\d+) settings with a getter .*?\), (\d+) without, (\d+) actions .*?, (\d+) one-way, (\d+) change nothing/.exec(real.text);
  assert.ok(n, real.text); assert.equal(+n[1], n.slice(2).reduce((a, x) => a + +x, 0));
});

test('an option that a call goes through in a loop, and one read from a parameter called opts, are named when they have no class', () => {
  assert.match(wrong.text, /no class: Group\.hold resistKnockdown/); assert.match(wrong.text, /no class: Ped\.strip categories/);
});
