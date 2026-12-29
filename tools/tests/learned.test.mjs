// node --test tools/tests/learned.test.mjs
// A game that ended inside a native: the native is refused from then on, but not when it had come back many times before.
// Then the game was closed from outside, and it hit what happened to run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-learned-'));
process.env.AUTEUR_DATA = dir;
const { Learned, PROVEN } = await import('../../mcp/lang/learned.mjs');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const died = (native, at = '2026-01-01 10:00:00.000') => [{ build: '7', native, at }], same = id => id;

test('a native nobody knew that ended the game is refused', () => {
  const l = new Learned(7); l.ran('NEW');
  assert.deepEqual(l.takeJournal(died('NEW'), same), ['NEW']); assert.ok(l.isStopped('NEW'));
});
test('one that came back many times is not blamed for a game that was closed', () => {
  const l = new Learned(7); for (let i = 0; i < PROVEN; i++) l.ran('OFTEN');
  assert.deepEqual(l.takeJournal(died('OFTEN', '2026-01-01 11:00:00.000'), same), []); assert.equal(l.isStopped('OFTEN'), null); assert.deepEqual(l.cleared, ['OFTEN']);
});
test('one that also faulted is', () => {
  const l = new Learned(7); for (let i = 0; i < PROVEN; i++) l.ran('BAD'); l.faulted('BAD', 'access violation');
  assert.deepEqual(l.takeJournal(died('BAD', '2026-01-01 12:00:00.000'), same), ['BAD']);
});
test('a wrong blame from before is taken back, a right one stays', () => {
  fs.writeFileSync(path.join(dir, 'learned-8.json'), JSON.stringify({ game_build: '8', endingsRule: 2, ran: { OFTEN: 900, SELDOM: 3 }, faulted: {}, stopped: { OFTEN: { why: 'x' }, SELDOM: { why: 'x' } }, evidence: {}, journalSeen: '' }));
  const l = new Learned(8); assert.equal(l.isStopped('OFTEN'), null); assert.ok(l.isStopped('SELDOM')); assert.deepEqual(l.cleared, ['OFTEN']);
});
