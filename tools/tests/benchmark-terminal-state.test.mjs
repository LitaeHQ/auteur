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

import path from 'node:path';
import { trialMcpConfig } from '../bench/blind.mjs';

test('blind trials isolate the recipe registry from the workstation and from one another', () => {
  const stateFor = (run, mode) => trialMcpConfig(path.join('temp', run), mode).mcpServers.auteur.env?.AUTEUR_DATA;
  assert.equal(stateFor('first'), path.join('temp', 'first', 'auteur-data'));
  assert.notEqual(stateFor('first'), stateFor('second'));
  assert.equal(stateFor('first', 'rehearsed'), undefined);
});
