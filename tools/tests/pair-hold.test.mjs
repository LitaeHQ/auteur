import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { longestHold, HOLD_GAP_MS, claspVerdict } from '../../mcp/lang/modules/animation.mjs';

const at = (...rows) => rows.map(([t, d]) => ({ t, d }));
test('a clasp counts the time that was looked at, never the time between two distant samples', () => {
  const steady = longestHold(at([0, 0.9], [100, 0.2], [200, 0.1], [300, 0.2], [400, 0.25], [700, 0.2], [800, 0.9]), 0.3);
  assert.deepEqual(steady, { held: 600, min: 0.1, at: 200, gapMs: 300 });
  // Two touches 900 ms apart were 900 ms of holding before.
  assert.equal(longestHold(at([0, 0.2], [900, 0.2]), 0.3).held, 0);
  // Hands together on both sides of a gap: the longer side counts, not the sum and not the gap.
  const gap = longestHold(at([0, 0.2], [100, 0.2], [200, 0.2], [200 + HOLD_GAP_MS + 1, 0.2], [600, 0.2]), 0.3);
  assert.equal(gap.held, 200); assert.equal(gap.gapMs, HOLD_GAP_MS + 1);
  // One sample apart ends the hold; a single touch is none.
  assert.equal(longestHold(at([0, 0.2], [100, 0.2], [200, 0.5], [300, 0.2], [400, 0.2]), 0.3).held, 100);
  assert.equal(longestHold(at([0, 0.2]), 0.3).held, 0);
  assert.deepEqual(longestHold([], 0.3), { held: 0, min: Infinity, at: null, gapMs: 0 });
});

// The picture of the clasp was once taken in slow motion, and a client that died in between left the game at 5 % speed.
// The clasp is played again at full speed instead, so nothing in this file may touch the speed of time.
test('anim.pair and its picture never change the speed of time', () => {
  const text = readFileSync(new URL('../../mcp/lang/modules/animation.mjs', import.meta.url), 'utf8');
  assert.match(text, /done && picture/);
  assert.doesNotMatch(text, /TIME_SCALE|slowMotion/);
});

test('a handshake whose palms were not measured is partial, and says so', () => {
  const held = { minM: 0.06, heldMs: 1300, samples: 158 }, grip = (more, options) => claspVerdict({ ...held, ...more }, { grips: true, ...options });
  assert.deepEqual(grip({ palmsM: 0.06, palmsOffM: [0, 0.01, 0] }), { together: true, state: 'verified' });
  assert.equal(grip({ palmsM: 0.1, palmsOffM: [0, 0, 0.1] }).state, 'verified');
  const apart = grip({ palmsM: 0.17, palmsOffM: [0.01, 0.02, -0.16] });
  assert.equal(apart.state, 'partial'); assert.match(apart.reason, /palms stayed 0\.17 m apart \(0\.16 m of it in height: the two are not of one height/);
  // No palm bone, no frame trace, a number that is none.
  const bare = grip({}); assert.equal(bare.state, 'partial'); assert.match(bare.reason, /palms were not measured \(no palm bone/);
  assert.match(grip({}, { everyFrame: false }).reason, /palms were not measured \(the hands could not be watched/);
  assert.equal(grip({ palmsM: NaN, palmsOffM: [NaN, NaN, NaN] }).state, 'partial');
  // A hug asks for reach only; hands that pass or miss each other are partial with the numbers.
  assert.equal(claspVerdict(held, { grips: false }).state, 'verified');
  assert.match(claspVerdict({ minM: 0.2, heldMs: 200, samples: 90 }, { grips: true }).reason, /for 200 ms only/);
  assert.match(claspVerdict({ minM: 1.31, heldMs: 0, samples: 155 }, { grips: true }).reason, /came no closer than 1\.31 m/);
  assert.match(claspVerdict({ minM: null, heldMs: 0, samples: 0 }, { grips: true }).reason, /no bone positions/);
});
