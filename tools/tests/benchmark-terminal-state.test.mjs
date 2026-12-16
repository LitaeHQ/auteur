import test from 'node:test';
import assert from 'node:assert/strict';
import { trialOutcome } from '../bench/blind.mjs';

test('successful proxy checks cannot erase run or cleanup errors', () => {
  for (const requiresReview of [false, true]) {
    const task = { requiresReview };
    const proxy = { value: { pass: true } };
    assert.equal(trialOutcome(task, proxy, false, null, { agentEnded: 'no-result' }), 'agent-error');
    assert.equal(trialOutcome(task, proxy, false, null, { agentEnded: 'error' }), 'agent-error');
    assert.equal(trialOutcome(task, proxy, false, null, { agentEnded: 'success', cleanupError: 'reported failure' }), 'cleanup-error');
    assert.equal(trialOutcome(task, proxy, false, null, { agentEnded: 'success' }), requiresReview ? 'review' : 'pass');
  }
});
