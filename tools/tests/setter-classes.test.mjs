// The list of what the language can set stays whole: every option of every changing call has one class, and every setting
// the game says back has a row that measures it. Whether those rows passed is the record's business, not this test's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DECISIONS } from '../data/setter-classes.mjs';

const AUDIT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'audit-setters.mjs');
// Every test gives the decisions it asks about; the audit reads the language once and judges them all (--classes a,b,c).
const asked = [];
const withDecisions = (name, text, look) => { asked.push(text); const at = asked.length - 1; test(name, () => look(answers()[at])); };
let found;
const answers = () => found ??= (() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-setters-'));
  try {
    const files = asked.map((text, i) => { const file = path.join(dir, `classes${i}.mjs`); fs.writeFileSync(file, `export const DECISIONS = ${JSON.stringify(text)};\n`); return file; });
    const r = spawnSync(process.execPath, [AUDIT, '--list', '--classes', files.join(',')], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 });
    const parts = r.stdout.split(/^-- set \d+: (\d+)\r?\n/m);
    assert.equal(parts.length, 2 * asked.length + 1, r.stdout.slice(-3000) + r.stderr);
    return asked.map((_, i) => ({ code: +parts[2 * i + 1], text: parts[2 * i] }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
})();
const lines = DECISIONS.trim().split('\n');

withDecisions('every option of a changing call has a class, and every setting with a getter has a row', DECISIONS, r => {
  assert.equal(r.code, 0, r.text);
});

const held = lines.findIndex(l => l.startsWith('story.holdSaves | G'));
withDecisions('an option without a class is named', lines.filter((_, i) => i !== held).join('\n'), r => {
  assert.ok(held >= 0, 'the line this test takes out');
  assert.equal(r.code, 1, r.text); assert.match(r.text, /no class: story\.holdSaves/);
});

const action = lines.findIndex(l => / \| A \$ : /.test(l)), call = lines[action]?.split(' | ')[0].split(' ')[0].replace('+', '');
withDecisions('a setting with a getter that nothing measures is named', lines.map((l, i) => (i === action ? l.replace(' | A $', ' | G $') : l)).join('\n'), r => {
  assert.ok(action >= 0, 'an action to call a setting');
  assert.equal(r.code, 1, r.text); assert.ok(r.text.includes(`a setting with a getter and no row: ${call}`), r.text);
});

withDecisions('a call that does not exist is named', DECISIONS.trim() + '\nEntity.noSuchCall | A $ : invented', r => {
  assert.equal(r.code, 1, r.text); assert.match(r.text, /no call that changes something: Entity\.noSuchCall/);
});

const unlisted = DECISIONS.replace(' +visible', '');
withDecisions('an option that a call takes by its own list of fields, and no signature tells, is named when it has no class', unlisted, r => {
  assert.notEqual(unlisted, DECISIONS);
  assert.equal(r.code, 1, r.text); assert.match(r.text, /no class: Assembly\.set visible/);
});

withDecisions('the classes add up to the number of units: none is counted twice', DECISIONS, r => {
  const n = /(\d+) units: (\d+) settings with a getter .*?\), (\d+) without, (\d+) actions .*?, (\d+) one-way, (\d+) change nothing/.exec(r.text);
  assert.ok(n, r.text); assert.equal(+n[1], n.slice(2).reduce((a, x) => a + +x, 0));
});

const looped = DECISIONS.replace('+freeze +resistKnockdown', '+freeze').replace('Ped.strip | G $ categories', 'Ped.strip | G $');
withDecisions('an option that a call goes through in a loop, and one read from a parameter called opts, are named when they have no class', looped, r => {
  assert.notEqual(looped, DECISIONS);
  assert.equal(r.code, 1, r.text); assert.match(r.text, /no class: Group\.hold resistKnockdown/); assert.match(r.text, /no class: Ped\.strip categories/);
});
