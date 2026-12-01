import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBudgetCap,
  checkRevisionLoop,
  estimateTokenCost,
  maskApiKey,
} from './Guardrails.js';

describe('TAC Governance Guardrails', () => {
  it('estimates token costs accurately per model tier', () => {
    const usage = estimateTokenCost('gemini-3.5-flash-lite', 10_000, 5_000);
    assert.equal(usage.totalTokens, 15_000);
    assert.equal(usage.estimatedCostUsd, 0.003);
  });

  it('blocks execution when project reaches budget cap', () => {
    const ok = checkBudgetCap(0.4, 2.0);
    assert.equal(ok.allowed, true);
    assert.equal(ok.percentUsed, 20);

    const blocked = checkBudgetCap(2.05, 2.0);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remainingUsd, 0);
    assert.equal(blocked.percentUsed, 100);

    const unlimited = checkBudgetCap(99.5, 0);
    assert.equal(unlimited.allowed, true);
    assert.equal(unlimited.percentUsed, 0);
  });

  it('triggers anti-loop escalation once max turns reached', () => {
    assert.equal(checkRevisionLoop(1, 2).shouldEscalate, false);
    assert.equal(checkRevisionLoop(2, 2).shouldEscalate, true);
    assert.equal(checkRevisionLoop(3, 2).remainingTurns, 0);
  });

  it('masks API keys without leaking middle characters', () => {
    const masked = maskApiKey('AQ.Ab8RN6SecretMiddleValue1234');
    assert.ok(masked.startsWith('AQ.Ab8'));
    assert.ok(masked.endsWith('1234'));
    assert.ok(!masked.includes('SecretMiddleValue'));
  });
});
