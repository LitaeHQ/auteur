// Every option of every call says what it takes, and a wrong value for it is refused before the game is asked anything.
// A new option without a kind fails here: write one in the call's signature (how: the top of mcp/lang/accepts.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure } from '../check/check-options.mjs';

test('wrong values for every option of every call are refused', async () => {
  const { rows, calls, options } = await measure(), bad = rows.filter(r => r.bad);
  assert.ok(calls > 600 && options > 1800, `only ${calls} calls and ${options} options were looked at`);
  assert.equal(bad.length, 0, bad.slice(0, 5).map(r => `${r.call} ${r.at} (${r.how}): ${r.bad}`).join('\n'));
});
