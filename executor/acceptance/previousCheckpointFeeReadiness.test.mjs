import assert from 'node:assert/strict';
import test from 'node:test';
import {FEE_ESCROW} from '../../amm/u124/client.mjs';
import {feeReadiness} from './previousCheckpointFeeReadiness.mjs';

test('opening needs both settlement grants and reserved recovery grants', () => {
  const caseInput = {sent: 4n, claimed: 4n, settled: 4n, settlementGrants: 2, recoveryGrants: 2};
  const required = 12n * FEE_ESCROW;
  assert.equal(feeReadiness({...caseInput, balance: required}).ready, true);
  const result = feeReadiness({...caseInput, balance: required - 1n});
  assert.equal(result.ready, false);
  assert.equal(result.shortfall, 1n);
});

test('pending and unsettled grants require reconciliation before opening', () => {
  const caseInput = {balance: 20n * FEE_ESCROW, sent: 4n, settlementGrants: 2, recoveryGrants: 2};
  for (const cursors of [{claimed: 3n, settled: 3n}, {claimed: 4n, settled: 3n}]) {
    const result = feeReadiness({...caseInput, ...cursors});
    assert.equal(result.ready, false);
    assert.equal(result.reason, 'reconcile-existing-sponsorship');
  }
});
